package main

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"log"
	"os"
	"os/exec"
	"path/filepath"
	"strconv"
	"strings"
	"time"
)

var (
	errLowSpace = errors.New("REJECTED_LOW_SPACE")
	localTime   = time.FixedZone("Asia/Singapore", 8*60*60)
)

type agent struct{ cfg config }

type result struct {
	ID         string               `json:"id"`
	Batch      string               `json:"batchId"`
	Job        string               `json:"job"`
	Pinned     bool                 `json:"pinned,omitempty"`
	Status     string               `json:"status"`
	Started    time.Time            `json:"startedAt"`
	Finished   time.Time            `json:"finishedAt"`
	FreeBytes  int64                `json:"freeBytes"`
	UsedBytes  int64                `json:"usedBytes"`
	Snapshot   *snapshot            `json:"snapshot,omitempty"`
	Worlds     map[string]*snapshot `json:"worlds,omitempty"`
	Database   *discoveredDB        `json:"database,omitempty"`
	Metrics    map[string]int64     `json:"metrics,omitempty"`
	ColdSHA256 string               `json:"coldSha256,omitempty"`
	Error      string               `json:"error,omitempty"`
}

type snapshot struct {
	ID   string `json:"id"`
	Root struct {
		Object  string `json:"obj"`
		Summary struct {
			Size   int64 `json:"size"`
			Failed int64 `json:"numFailed"`
		} `json:"summ"`
	} `json:"rootEntry"`
	Incomplete string `json:"incomplete"`
}

func (a agent) admit(estimate, vssReserve int64) (free, used int64, err error) {
	volume := a.cfg.Root
	if a.cfg.Host == "linux" {
		volume = "/"
	}
	rootFree, err := freeBytes(volume)
	if err != nil {
		return 0, 0, err
	}
	free, err = freeBytes(a.cfg.Root)
	if err != nil {
		return 0, 0, err
	}
	used, err = directoryBytes(a.cfg.Root)
	if err != nil {
		return free, 0, err
	}
	if a.cfg.Host == "windows" && a.cfg.Cold != nil {
		estimate += 750_000_000
	}
	if !spaceAvailable(a.cfg.Host, rootFree, free, used, estimate, vssReserve) {
		return free, used, errLowSpace
	}
	if a.cfg.Host == "windows" {
		if free < 100*gib || used >= 140*gib {
			log.Printf("WINDOWS_BACKUP_SPACE_WARNING free=%d used=%d", free, used)
		}
	}
	return free, used, nil
}

func spaceAvailable(host string, rootFree, free, used, estimate, vssReserve int64) bool {
	if host == "windows" {
		return free >= estimate+vssReserve+20*gib+40*gib && used+estimate <= 180*gib
	}
	return rootFree >= 5*gib && free >= estimate && used+estimate <= gib
}

func command(ctx context.Context, binary string, args ...string) *exec.Cmd {
	c := exec.CommandContext(ctx, binary, args...)
	c.WaitDelay = 2 * time.Second
	prioritize(c)
	return c
}

func (a agent) kopia(ctx context.Context, args ...string) *exec.Cmd {
	c := command(ctx, a.cfg.Kopia, append([]string{
		"--config-file=" + filepath.Join(a.cfg.Root, "repository.config"),
		"--disable-file-logging",
	}, args...)...)
	c.Dir = a.cfg.Root
	c.Env = append(c.Environ(),
		"KOPIA_CACHE_DIRECTORY="+filepath.Join(a.cfg.Root, "cache"),
		"KOPIA_CHECK_FOR_UPDATES=false",
		"TEMP="+a.cfg.Root, "TMP="+a.cfg.Root, "TMPDIR="+a.cfg.Root)
	if a.cfg.kopiaPassword != "" {
		c.Env = append(c.Env, "KOPIA_PASSWORD="+a.cfg.kopiaPassword)
	}
	return c
}

func (a agent) archive(ctx context.Context, r result, source, entry string, estimate int64,
	produce func(context.Context, io.Writer) error) (*snapshot, error) {
	args := []string{"snapshot", "create", source, "--json", "--parallel=1", "--force-disable-actions",
		"--tags=batch:" + r.Batch + ",run:" + r.ID,
		"--upload-limit-mb=" + strconv.FormatInt(max(1, estimate/1_000_000), 10)}
	if entry != "" {
		args = append(args, "--stdin-file="+entry)
	}
	if r.Pinned {
		args = append(args, "--pin")
	}
	ctx, cancel := context.WithCancel(ctx)
	defer cancel()
	c := a.kopia(ctx, args...)
	var output bytes.Buffer
	c.Stdout = &output
	if produce != nil {
		reader, writer, err := os.Pipe()
		if err != nil {
			return nil, err
		}
		defer reader.Close()
		defer writer.Close()
		c.Stdin = reader
		if err = c.Start(); err != nil {
			return nil, err
		}
		reader.Close()
		producerErr := produce(ctx, &budgetWriter{writer, estimate})
		if producerErr != nil {
			cancel() // Never signal clean EOF for a failed producer.
			_ = c.Process.Kill()
		}
		writer.Close()
		waitErr := c.Wait()
		if producerErr != nil || waitErr != nil {
			return nil, fmt.Errorf("streamed Kopia snapshot failed: %w", errors.Join(producerErr, waitErr))
		}
	} else if err := c.Run(); err != nil {
		return nil, fmt.Errorf("Kopia snapshot failed: %w", err)
	}
	var saved snapshot
	if err := json.Unmarshal(output.Bytes(), &saved); err != nil {
		return nil, errors.New("unrecognized Kopia snapshot receipt")
	}
	if saved.ID == "" || saved.Root.Object == "" || saved.Root.Summary.Failed > 0 || saved.Incomplete != "" ||
		saved.Root.Summary.Size <= 0 {
		return nil, errors.New("Kopia returned an empty or incomplete snapshot")
	}
	return &saved, nil
}

type budgetWriter struct {
	writer io.Writer
	left   int64
}

func (w *budgetWriter) Write(p []byte) (int, error) {
	if int64(len(p)) > w.left {
		return 0, errors.New("stream exceeded the preflight write estimate")
	}
	n, err := w.writer.Write(p)
	w.left -= int64(n)
	return n, err
}

func (a agent) backup(ctx context.Context, r *result) (err error) {
	var estimate int64
	var perform func() (*snapshot, error)
	switch r.Job {
	case "db":
		d, err := a.cfg.discover(ctx)
		if err != nil {
			return err
		}
		r.Database = &d
		estimate = max(64*mib, d.Bytes*4)
		perform = func() (*snapshot, error) {
			entry := "game-mysql.sql"
			if a.cfg.Host == "linux" {
				entry = "business-mariadb.sql"
			}
			return a.archive(ctx, *r, filepath.Join(a.cfg.Root, entry), entry, estimate,
				func(ctx context.Context, w io.Writer) error {
					cmd := command(ctx, a.cfg.Database.Dump, a.cfg.dumpArgs(d)...)
					cmd.Env = append(cmd.Environ(), "TEMP="+a.cfg.Root, "TMP="+a.cfg.Root, "TMPDIR="+a.cfg.Root)
					cmd.Stdout = w
					if err := cmd.Run(); err != nil {
						return fmt.Errorf("database dump failed: %w", err)
					}
					return nil
				})
		}
	case "sqlite":
		world, err := levelDirectory(a.cfg.Nodes["login"])
		if err != nil {
			return fmt.Errorf("Login world: %w", err)
		}
		files := pvpSources(world)
		for _, f := range files {
			info, err := os.Stat(f.path)
			if err != nil || !info.Mode().IsRegular() {
				return fmt.Errorf("missing Login database %s", f.name)
			}
			estimate += info.Size() * 4
		}
		estimate = max(32*mib, estimate)
		perform = func() (*snapshot, error) {
			dir, err := os.MkdirTemp(a.cfg.Root, "sqlite-stage-")
			if err != nil {
				return nil, err
			}
			defer os.RemoveAll(dir)
			var copies []archiveFile
			for _, f := range files {
				target := filepath.Join(dir, f.name)
				if err := a.sqliteBackup(ctx, f.path, target); err != nil {
					return nil, err
				}
				copies = append(copies, archiveFile{f.name, target})
			}
			const entry = "login-pvp.tar"
			return a.archive(ctx, *r, filepath.Join(a.cfg.Root, entry), entry, estimate/2,
				func(ctx context.Context, w io.Writer) error { return tarFiles(ctx, w, copies) })
		}
	case "config":
		files, size, err := a.configFiles()
		if err != nil {
			return err
		}
		estimate = max(16*mib, size*2)
		perform = func() (*snapshot, error) {
			const entry = "server-config.tar"
			return a.archive(ctx, *r, filepath.Join(a.cfg.Root, entry), entry, estimate,
				func(ctx context.Context, w io.Writer) error { return tarFiles(ctx, w, files) })
		}
	case "cold":
		return a.backupCold(ctx, r, a.cfg.LinuxStreamOnly)
	case "world":
		return a.backupWorld(ctx, r)
	default:
		return errors.New("unknown backup job")
	}
	r.FreeBytes, r.UsedBytes, err = a.admit(estimate, 0)
	if err != nil {
		return err
	}
	r.Snapshot, err = perform()
	return err
}

func batchID(t time.Time) string {
	return "b_" + t.In(localTime).Format("20060102_150405")
}

func sqlString(s string) string { return "'" + strings.ReplaceAll(s, "'", "''") + "'" }

func (a agent) state(ctx context.Context, query string) ([]byte, error) {
	return command(ctx, a.cfg.SQLite, "-batch", "-bail", filepath.Join(a.cfg.Root, "agent-state.db"),
		".timeout 2000", query).Output()
}

func (a agent) run(ctx context.Context, job, batch string, pin bool) (err error) {
	if !batchPattern.MatchString(batch) {
		return errors.New("invalid batch ID")
	}
	r := result{ID: job + "-" + batch, Batch: batch, Job: job, Pinned: pin, Status: "RUNNING", Started: time.Now().UTC()}
	if a.cfg.Host == "linux" {
		free, err := freeBytes("/")
		if err != nil {
			return err
		}
		if free < 5*gib {
			if job != "cold" {
				return errLowSpace
			}
			r.FreeBytes = free
			task, cancel := context.WithTimeout(ctx, 45*time.Minute)
			defer cancel()
			err = a.backupCold(task, &r, true)
			finishResult(&r, err)
			writeReport(r)
			return err
		}
	}
	lockName := "agent.lock"
	if job == "cold" {
		lockName = "cold.lock"
	}
	lock, err := os.OpenFile(filepath.Join(a.cfg.Root, lockName), os.O_CREATE|os.O_RDWR, 0600)
	if err != nil {
		return err
	}
	defer lock.Close()
	if err := lockFile(lock); err != nil {
		return fmt.Errorf("backup agent already running a task: %w", err)
	}

	stagePrefix := "sqlite-stage-"
	stale := "job <> 'cold'"
	if job == "cold" {
		stagePrefix = "cold-stage-"
		stale = "job = 'cold'"
	}
	if err := a.cleanStaging(stagePrefix); err != nil {
		return err
	}
	write := func(ctx context.Context) error {
		data, err := json.Marshal(r)
		if err != nil {
			return err
		}
		_, err = a.state(ctx, "UPDATE backup_runs SET report="+sqlString(string(data))+
			", status="+sqlString(r.Status)+" WHERE id="+sqlString(r.ID)+";")
		if err != nil {
			return fmt.Errorf("persist task %s: %w", r.ID, err)
		}
		return nil
	}
	old, err := a.state(ctx, "CREATE TABLE IF NOT EXISTS backup_runs(id TEXT PRIMARY KEY, job TEXT NOT NULL, "+
		"batch TEXT NOT NULL, status TEXT NOT NULL, report TEXT NOT NULL);"+
		"UPDATE backup_runs SET status='FAILED', report=json_set(report,'$.status','FAILED','$.error','Agent stopped before completing the task') WHERE status='RUNNING' AND "+stale+";"+
		"SELECT status FROM backup_runs WHERE id="+sqlString(r.ID)+";")
	if err != nil {
		return err
	}
	if len(old) > 0 {
		return fmt.Errorf("%s already recorded as %s", r.ID, strings.TrimSpace(string(old)))
	}
	initial, err := json.Marshal(r)
	if err != nil {
		return err
	}
	if _, err := a.state(ctx, "INSERT INTO backup_runs VALUES("+sqlString(r.ID)+","+sqlString(job)+","+
		sqlString(batch)+",'RUNNING',"+sqlString(string(initial))+");"); err != nil {
		return err
	}
	task, cancel := context.WithTimeout(ctx, 45*time.Minute)
	defer cancel()
	err = a.backup(task, &r)
	finishResult(&r, err)
	persist, stop := context.WithTimeout(context.Background(), 5*time.Second)
	defer stop()
	if writeErr := write(persist); writeErr != nil {
		return errors.Join(err, writeErr)
	}
	writeReport(r)
	return err
}

func finishResult(r *result, err error) {
	r.Finished = time.Now().UTC()
	r.Status = "SUCCEEDED"
	if err != nil {
		r.Status = "FAILED"
		r.Error = err.Error()
	}
	if errors.Is(err, errLowSpace) {
		r.Status = "REJECTED_LOW_SPACE"
	}
}

func writeReport(r result) {
	data, _ := json.Marshal(r)
	fmt.Println(string(data))
}

func (a agent) cleanStaging(prefix string) error {
	root, err := os.OpenRoot(a.cfg.Root)
	if err != nil {
		return err
	}
	defer root.Close()
	entries, err := fs.ReadDir(root.FS(), ".")
	if err != nil {
		return err
	}
	for _, entry := range entries {
		if !entry.IsDir() || !strings.HasPrefix(entry.Name(), prefix) {
			continue
		}
		suffix := strings.TrimPrefix(entry.Name(), prefix)
		if _, err := strconv.ParseUint(suffix, 10, 32); err == nil {
			if err := root.RemoveAll(entry.Name()); err != nil {
				return err
			}
		}
	}
	return nil
}
