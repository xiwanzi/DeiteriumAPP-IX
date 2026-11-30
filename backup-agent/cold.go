package main

import (
	"archive/tar"
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/url"
	"os"
	"path/filepath"
	"strings"
	"time"

	"filippo.io/age"
	"github.com/aws/aws-sdk-go-v2/aws"
	"github.com/aws/aws-sdk-go-v2/credentials"
	"github.com/aws/aws-sdk-go-v2/service/s3"
	"github.com/klauspost/compress/zstd"
)

const uploadRate = 3_000_000

type coldConfig struct {
	Endpoint    string `json:"endpoint"`
	Bucket      string `json:"bucket"`
	Region      string `json:"region"`
	PathStyle   bool   `json:"pathStyle"`
	Recipient   string `json:"recipient"`
	Credentials string `json:"credentialsFile"`
}

type coldEntry struct {
	Job, Batch, Name, Object string
	Bytes                    int64
}

func (c coldConfig) s3Client() (*s3.Client, error) {
	service, err := url.Parse(c.Endpoint)
	if err != nil || service.Scheme != "https" || service.Hostname() == "" ||
		service.User != nil || service.RawQuery != "" || service.Fragment != "" || service.Path != "" ||
		c.Bucket == "" || c.Region == "" || !filepath.IsAbs(c.Credentials) {
		return nil, errors.New("cold backup requires an HTTPS S3 endpoint, bucket, region and absolute credential file")
	}
	data, err := os.ReadFile(c.Credentials)
	if err != nil {
		return nil, errors.New("cannot read protected S3 credentials file")
	}
	var auth struct{ AccessKeyID, SecretAccessKey, SessionToken string }
	if err := json.Unmarshal(data, &auth); err != nil || auth.AccessKeyID == "" || auth.SecretAccessKey == "" {
		return nil, errors.New("invalid protected S3 credentials file")
	}
	return s3.New(s3.Options{
		Region: c.Region, BaseEndpoint: aws.String(c.Endpoint), UsePathStyle: c.PathStyle,
		Credentials:                credentials.NewStaticCredentialsProvider(auth.AccessKeyID, auth.SecretAccessKey, auth.SessionToken),
		RetryMaxAttempts:           1,
		RequestChecksumCalculation: aws.RequestChecksumCalculationWhenRequired,
	}), nil
}

func (a agent) coldSource(ctx context.Context, job, batch, entry string) (coldEntry, error) {
	rows, err := a.state(ctx, "SELECT report FROM backup_runs WHERE job="+sqlString(job)+
		" AND batch="+sqlString(batch)+" AND status='SUCCEEDED';")
	if err != nil {
		return coldEntry{}, err
	}
	var r result
	if json.Unmarshal(rows, &r) != nil || r.Snapshot == nil || r.Snapshot.Root.Object == "" || r.Snapshot.Root.Summary.Size <= 0 {
		return coldEntry{}, fmt.Errorf("missing successful %s snapshot for %s", job, batch)
	}
	return coldEntry{job, batch, entry, r.Snapshot.Root.Object, r.Snapshot.Root.Summary.Size}, nil
}

func (a agent) backupCold(ctx context.Context, r *result, rootLow bool) error {
	if a.cfg.Cold == nil {
		return errors.New("cold storage is disabled")
	}
	client, err := a.cfg.Cold.s3Client()
	if err != nil {
		return err
	}
	recipient, err := age.ParseX25519Recipient(a.cfg.Cold.Recipient)
	if err != nil {
		return errors.New("invalid offline recovery age recipient")
	}
	batch, err := time.ParseInLocation("b_20060102_150405", r.Batch, localTime)
	if err != nil || batch.Hour() != 5 || batch.Minute() != 0 || batch.Second() != 0 {
		return errors.New("cold batch must identify the 05:00 daily database batch")
	}
	entry := "business-mariadb.sql"
	dailyBudget, prefixBudget := int64(150_000_000), int64(850_000_000)
	if a.cfg.Host == "windows" {
		entry = "game-mysql.sql"
		dailyBudget, prefixBudget = 750_000_000, 4_100_000_000
	}
	var entries []coldEntry
	if !rootLow {
		db, err := a.coldSource(ctx, "db", r.Batch, entry)
		if err != nil {
			return err
		}
		entries = append(entries, db)
	}
	if a.cfg.Host == "windows" {
		for _, spec := range []struct {
			job, name string
			offset    time.Duration
		}{
			{"sqlite", "login-pvp.tar", 0}, {"config", "server-config.tar", -time.Hour},
		} {
			source, err := a.coldSource(ctx, spec.job, batchID(batch.Add(spec.offset)), spec.name)
			if err != nil {
				return err
			}
			entries = append(entries, source)
		}
	}

	// A single conditional PUT per host and day. Prefix allowance is split between hosts
	// so concurrent hosts cannot oversubscribe the combined budget.
	prefix := "backups/cold/" + a.cfg.Host + "/"
	bundle := "core.tar.zst.age"
	if a.cfg.Host == "linux" {
		bundle = "business-mariadb.sql.zst.age"
	}
	key := prefix + batch.Format("20060102-150405") + "-" + r.Batch + "/" + bundle
	bucket := aws.String(a.cfg.Cold.Bucket)
	list := s3.NewListObjectsV2Paginator(client, &s3.ListObjectsV2Input{Bucket: bucket, Prefix: aws.String(prefix)})
	var remoteBytes int64
	for list.HasMorePages() {
		page, err := list.NextPage(ctx)
		if err != nil {
			return fmt.Errorf("cannot establish remote S3 prefix usage: %w", err)
		}
		for _, object := range page.Contents {
			if aws.ToString(object.Key) == key {
				return errors.New("S3 cold batch already exists")
			}
			remoteBytes += aws.ToInt64(object.Size)
		}
	}
	dailyBudget = min(dailyBudget, prefixBudget-remoteBytes)
	if dailyBudget < mib {
		return errors.New("S3 prefix budget exhausted")
	}

	var body io.ReadSeeker
	if a.cfg.Host == "windows" {
		r.FreeBytes, r.UsedBytes, err = a.admit(dailyBudget, 0)
		if err != nil {
			return err
		}
		staging, err := os.MkdirTemp(a.cfg.Root, "cold-stage-")
		if err != nil {
			return err
		}
		defer os.RemoveAll(staging)
		file, err := os.OpenFile(filepath.Join(staging, "core.tar.zst.age"), os.O_CREATE|os.O_EXCL|os.O_RDWR, 0600)
		if err != nil {
			return err
		}
		defer file.Close()
		if err := a.writeColdBundle(ctx, &budgetWriter{file, dailyBudget}, r.Batch, entries, recipient); err != nil {
			return err
		}
		body = file
	} else {
		var buffer bytes.Buffer
		bounded := &budgetWriter{&buffer, dailyBudget}
		if err := a.writeLinuxCold(ctx, bounded, entries, recipient); err != nil {
			return err
		}
		body = bytes.NewReader(buffer.Bytes())
	}
	size, err := body.Seek(0, io.SeekEnd)
	if err != nil {
		return err
	}
	if _, err := body.Seek(0, io.SeekStart); err != nil {
		return err
	}
	hash := sha256.New()
	if _, err := io.Copy(hash, body); err != nil {
		return err
	}
	if _, err := body.Seek(0, io.SeekStart); err != nil {
		return err
	}
	r.Metrics = map[string]int64{"coldBytes": size, "s3ExistingBytes": remoteBytes}
	upload, cancel := context.WithTimeout(ctx, 30*time.Minute)
	defer cancel()
	_, err = client.PutObject(upload, &s3.PutObjectInput{
		Bucket: bucket, Key: aws.String(key), Body: &pacedReader{ctx: upload, body: body},
		ContentLength: aws.Int64(size), ContentType: aws.String("application/octet-stream"),
		IfNoneMatch: aws.String("*"),
	})
	if err != nil {
		return fmt.Errorf("S3_UPLOAD_BLOCKED: %w", err)
	}
	r.ColdSHA256 = hex.EncodeToString(hash.Sum(nil))
	return nil
}

func (a agent) writeLinuxCold(ctx context.Context, out io.Writer, entries []coldEntry, recipient age.Recipient) error {
	produce := func(w io.Writer) error {
		if len(entries) == 1 {
			entry := entries[0]
			cmd := a.kopia(ctx, "show", entry.Object+"/"+entry.Name)
			cmd.Stdout = w
			return cmd.Run()
		}
		db, err := a.cfg.discover(ctx)
		if err != nil {
			return err
		}
		cmd := command(ctx, a.cfg.Database.Dump, a.cfg.dumpArgs(db)...)
		cmd.Stdout = w
		return cmd.Run()
	}
	return encodeCold(out, recipient, produce)
}

func (a agent) writeColdBundle(ctx context.Context, out io.Writer, batch string, entries []coldEntry, recipient age.Recipient) error {
	return encodeCold(out, recipient, func(w io.Writer) error {
		return a.packCold(ctx, w, batch, entries)
	})
}

func encodeCold(out io.Writer, recipient age.Recipient, produce func(io.Writer) error) error {
	encrypted, err := age.Encrypt(out, recipient)
	if err != nil {
		return err
	}
	compressed, err := zstd.NewWriter(encrypted, zstd.WithEncoderConcurrency(1), zstd.WithEncoderLevel(zstd.SpeedFastest))
	if err != nil {
		_ = encrypted.Close()
		return err
	}
	err = produce(compressed)
	return errors.Join(err, compressed.Close(), encrypted.Close())
}

func (a agent) packCold(ctx context.Context, out io.Writer, batch string, entries []coldEntry) error {
	tw := tar.NewWriter(out)
	manifest, err := json.Marshal(map[string]any{"schemaVersion": 1, "host": a.cfg.Host, "batchId": batch, "assets": entries})
	if err == nil {
		err = tw.WriteHeader(&tar.Header{Name: "manifest.json", Mode: 0600, Size: int64(len(manifest))})
	}
	if err == nil {
		_, err = tw.Write(manifest)
	}
	for _, entry := range entries {
		if err != nil {
			break
		}
		err = tw.WriteHeader(&tar.Header{Name: entry.Name, Mode: 0600, Size: entry.Bytes})
		if err == nil {
			path := strings.Join([]string{entry.Object, entry.Name}, "/")
			cmd := a.kopia(ctx, "show", path)
			cmd.Stdout = tw
			err = cmd.Run()
		}
	}
	return errors.Join(err, tw.Close())
}

type pacedReader struct {
	ctx   context.Context
	body  io.ReadSeeker
	start time.Time
	read  int64
}

func (r *pacedReader) Seek(offset int64, whence int) (int64, error) {
	pos, err := r.body.Seek(offset, whence)
	if err == nil {
		r.start, r.read = time.Time{}, 0
	}
	return pos, err
}

func (r *pacedReader) Read(p []byte) (int, error) {
	if r.start.IsZero() {
		r.start = time.Now()
	}
	n, err := r.body.Read(p[:min(len(p), 64*1024)])
	r.read += int64(n)
	due := r.start.Add(time.Duration(r.read) * time.Second / uploadRate)
	timer := time.NewTimer(time.Until(due))
	defer timer.Stop()
	select {
	case <-r.ctx.Done():
		return 0, r.ctx.Err()
	case <-timer.C:
		return n, err
	}
}
