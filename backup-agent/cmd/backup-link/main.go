package main

import (
	"bufio"
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"log"
	"net/http"
	"net/url"
	"os"
	"os/exec"
	"os/signal"
	"path/filepath"
	"regexp"
	"runtime"
	"strings"
	"syscall"
	"time"

	"github.com/coder/websocket"
)

type settings struct {
	Endpoint    string `json:"endpoint"`
	AgentID     string `json:"agentId"`
	TokenFile   string `json:"tokenFile"`
	LogFile     string `json:"logFile,omitempty"`
	Agent       string `json:"agent"`
	AgentConfig string `json:"agentConfig"`
}

type baseSettings struct {
	LinuxStreamOnly   bool   `json:"linuxStreamOnly"`
	Root              string `json:"root"`
	Kopia             string `json:"kopia"`
	KopiaPasswordFile string `json:"kopiaPasswordFile"`
}

type link struct {
	settings
	base     baseSettings
	token    string
	active   chan struct{}
	awaiting map[string]string
	seen     map[string]bool
}

type frame struct {
	Type      string          `json:"type"`
	RequestID string          `json:"requestId,omitempty"`
	SentAt    time.Time       `json:"sentAt"`
	Payload   json.RawMessage `json:"payload"`
}

type phaseOneRun struct {
	ID         string                       `json:"id"`
	Batch      string                       `json:"batchId"`
	Job        string                       `json:"job"`
	Status     string                       `json:"status"`
	Start      time.Time                    `json:"startedAt"`
	End        *time.Time                   `json:"finishedAt"`
	Free       int64                        `json:"freeBytes"`
	Used       int64                        `json:"usedBytes"`
	Snapshot   *phaseOneSnapshot            `json:"snapshot"`
	Worlds     map[string]*phaseOneSnapshot `json:"worlds"`
	Metrics    map[string]int64             `json:"metrics"`
	Database   json.RawMessage              `json:"database"`
	Error      string                       `json:"error"`
	ColdSHA256 string                       `json:"coldSha256"`
}

type phaseOneSnapshot struct {
	ID   string `json:"id"`
	Root struct {
		Summary struct {
			Size int64 `json:"size"`
		} `json:"summ"`
	} `json:"rootEntry"`
}

var identifier = regexp.MustCompile("^[a-z][a-z0-9_-]{0,39}$")
var batch = regexp.MustCompile("^b_[0-9]{8}_[0-9]{6}$")
var snapshotID = regexp.MustCompile("^[a-f0-9]{16,128}$")

func main() {
	file := flag.String("config", "", "backup link configuration")
	flag.Parse()
	l, err := load(*file)
	if err != nil {
		log.Fatal(err)
	}
	if l.LogFile != "" {
		f, err := os.OpenFile(l.LogFile, os.O_WRONLY|os.O_CREATE|os.O_APPEND, 0600)
		if err != nil {
			log.Fatal("cannot open backup link log")
		}
		defer f.Close()
		log.SetOutput(f)
	}
	if err := runBackupLink(l); err != nil {
		log.Fatal(err)
	}
}

func runLinkConsole(l *link) {
	ctx, cancel := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer cancel()
	l.run(ctx)
}

func (l *link) run(ctx context.Context) {
	for ctx.Err() == nil {
		if err := l.connect(ctx); err != nil && ctx.Err() == nil {
			log.Print("backup link disconnected; reconnecting")
		}
		select {
		case <-ctx.Done():
		case <-time.After(5 * time.Second):
		}
	}
}

func load(file string) (*link, error) {
	var c settings
	raw, err := os.ReadFile(file)
	if err != nil {
		return nil, err
	}
	if err = json.Unmarshal(raw, &c); err != nil {
		return nil, err
	}
	address, err := url.Parse(c.Endpoint)
	if err != nil || address.Scheme != "wss" || address.Hostname() == "" || address.User != nil ||
		address.RawQuery != "" || address.Fragment != "" || !identifier.MatchString(c.AgentID) {
		return nil, errors.New("backup link requires a WSS endpoint and valid agent ID")
	}
	for _, path := range []string{c.Agent, c.AgentConfig, c.TokenFile} {
		if !filepath.IsAbs(path) {
			return nil, errors.New("backup agent paths must be absolute")
		}
	}
	if c.LogFile != "" && !filepath.IsAbs(c.LogFile) {
		return nil, errors.New("backup link log path must be absolute")
	}
	secret, err := os.ReadFile(c.TokenFile)
	if err != nil {
		return nil, errors.New("cannot read backup link credential file")
	}
	token := strings.TrimSpace(string(secret))
	if len(token) < 24 || len(token) > 256 || strings.ContainsAny(token, "\x00\r\n\t ") {
		return nil, errors.New("invalid backup link credential")
	}
	raw, err = os.ReadFile(c.AgentConfig)
	var base baseSettings
	if err != nil || json.Unmarshal(raw, &base) != nil || !filepath.IsAbs(base.Root) ||
		((runtime.GOOS != "linux" || !base.LinuxStreamOnly) && !filepath.IsAbs(base.Kopia)) {
		return nil, errors.New("cannot read Phase 1 backup configuration")
	}
	return &link{settings: c, base: base, token: token, active: make(chan struct{}, 1)}, nil
}

func (l *link) connect(ctx context.Context) error {
	connect, cancel := context.WithTimeout(ctx, 10*time.Second)
	headers := http.Header{"Authorization": {"Bearer " + l.token}, "X-Deuterium-Agent-ID": {l.AgentID}}
	c, _, err := websocket.Dial(connect, l.Endpoint, &websocket.DialOptions{HTTPHeader: headers})
	cancel()
	if err != nil {
		return err
	}
	defer c.CloseNow()
	connection, stop := context.WithCancel(ctx)
	defer stop()
	c.SetReadLimit(32768)
	capabilities := []string{"agent.run.trigger", "agent.snapshot.pin"}
	if l.base.LinuxStreamOnly {
		capabilities = []string{}
	}
	if err = write(connection, c, "agent.hello", "", map[string]any{
		"protocolVersion": 1, "capabilities": capabilities,
	}); err != nil {
		return err
	}
	hello, err := read(connection, c)
	if err != nil || hello.Type != "agent.welcome" {
		return errors.New("invalid backup welcome")
	}
	l.awaiting, l.seen = map[string]string{}, map[string]bool{}
	tick := time.NewTicker(20 * time.Second)
	defer tick.Stop()
	wake := make(chan struct{}, 1)
	wake <- struct{}{}
	received := make(chan frame, 1)
	go func() {
		defer close(received)
		for {
			message, e := read(connection, c)
			if e != nil {
				return
			}
			select {
			case received <- message:
			case <-connection.Done():
				return
			}
		}
	}()
	for {
		select {
		case <-connection.Done():
			return connection.Err()
		case <-tick.C:
			select {
			case wake <- struct{}{}:
			default:
			}
		case <-wake:
			if err = l.report(connection, c); err != nil {
				return err
			}
		case message, ok := <-received:
			if !ok {
				return errors.New("backup control stream closed")
			}
			switch message.Type {
			case "agent.run.trigger", "agent.snapshot.pin":
				if !l.base.LinuxStreamOnly {
					l.command(connection, c, message, wake)
				}
			case "agent.run.report.result":
				record := l.awaiting[message.RequestID]
				var ack struct {
					Status string `json:"status"`
				}
				if json.Unmarshal(message.Payload, &ack) == nil && ack.Status == "committed" {
					l.seen[record] = true
				}
				delete(l.awaiting, message.RequestID)
			}
		}
	}
}

func read(ctx context.Context, c *websocket.Conn) (frame, error) {
	var out frame
	kind, data, err := c.Read(ctx)
	if err != nil {
		return out, err
	}
	if kind != websocket.MessageText {
		return out, errors.New("invalid backup frame")
	}
	err = json.Unmarshal(data, &out)
	return out, err
}

func write(ctx context.Context, c *websocket.Conn, kind, id string, payload any) error {
	raw, err := json.Marshal(payload)
	if err != nil {
		return err
	}
	message, err := json.Marshal(frame{Type: kind, RequestID: id, SentAt: time.Now().UTC(), Payload: raw})
	if err != nil {
		return err
	}
	timeout, cancel := context.WithTimeout(ctx, 5*time.Second)
	defer cancel()
	return c.Write(timeout, websocket.MessageText, message)
}

func (l *link) phaseOne(ctx context.Context, args ...string) ([]byte, error) {
	cmd := exec.CommandContext(ctx, l.Agent, append([]string{"-config", l.AgentConfig}, args...)...)
	cmd.WaitDelay = 2 * time.Second
	return cmd.Output()
}

type runCommand struct {
	ID    string `json:"runId"`
	Batch string `json:"batchId"`
	Asset string `json:"assetKey"`
	Pin   bool   `json:"pinned"`
}

func jobForAsset(asset string) string {
	if runtime.GOOS == "linux" {
		if asset == "db:linux-mariadb" {
			return "db"
		}
		return ""
	}
	switch asset {
	case "db:win-mysql80":
		return "db"
	case "world:amiya", "world:odyssey":
		return "world"
	case "sqlite:login-pvp":
		return "sqlite"
	case "config:windows":
		return "config"
	}
	return ""
}

func (l *link) command(ctx context.Context, c *websocket.Conn, message frame, wake chan struct{}) {
	if message.RequestID == "" {
		return
	}
	select {
	case l.active <- struct{}{}:
	default:
		_ = write(ctx, c, "agent.command.result", message.RequestID, map[string]any{"accepted": false})
		return
	}
	go func() {
		defer func() {
			<-l.active
			select {
			case wake <- struct{}{}:
			default:
			}
		}()
		accepted := false
		var data any
		if message.Type == "agent.run.trigger" {
			var spec runCommand
			if json.Unmarshal(message.Payload, &spec) == nil && identifier.MatchString(spec.ID) && batch.MatchString(spec.Batch) && jobForAsset(spec.Asset) != "" {
				err := l.saveRunCommand(spec)
				accepted = err == nil
				if err = write(ctx, c, "agent.command.result", message.RequestID, map[string]any{"accepted": accepted}); err != nil || !accepted {
					return
				}
				run, cancel := context.WithTimeout(context.WithoutCancel(ctx), 46*time.Minute)
				defer cancel()
				args := []string{"-batch", spec.Batch}
				if spec.Pin && jobForAsset(spec.Asset) == "config" {
					args = append(args, "-pin")
				}
				_, err = l.phaseOne(run, append(args, "run", jobForAsset(spec.Asset))...)
				if err != nil {
					log.Printf("Phase 1 backup %s did not confirm success", spec.ID)
				}
				return
			}
		} else {
			var spec struct {
				Snapshot string `json:"kopiaSnapshotId"`
				Pinned   *bool  `json:"pinned"`
			}
			if json.Unmarshal(message.Payload, &spec) == nil && spec.Pinned != nil && snapshotID.MatchString(spec.Snapshot) {
				err := l.pin(ctx, spec.Snapshot, *spec.Pinned)
				accepted = err == nil
				data = map[string]any{"kopiaSnapshotId": spec.Snapshot, "pinned": *spec.Pinned}
			}
		}
		_ = write(ctx, c, "agent.command.result", message.RequestID, map[string]any{"accepted": accepted, "data": data})
	}()
}

func (l *link) mappingPath(job, batchID string) string {
	return filepath.Join(l.base.Root, "bridge-jobs", job+"-"+batchID+".json")
}

func (l *link) saveRunCommand(spec runCommand) error {
	path := l.mappingPath(jobForAsset(spec.Asset), spec.Batch)
	if err := os.MkdirAll(filepath.Dir(path), 0700); err != nil {
		return err
	}
	file, err := os.OpenFile(path, os.O_WRONLY|os.O_CREATE|os.O_EXCL, 0600)
	if err != nil {
		return err
	}
	err = json.NewEncoder(file).Encode(spec)
	err = errors.Join(err, file.Sync(), file.Close())
	if err != nil {
		_ = os.Remove(path)
	}
	return err
}

func (l *link) pin(ctx context.Context, snapshot string, pin bool) error {
	mode := "--remove=deuterium-admin"
	if pin {
		mode = "--add=deuterium-admin"
	}
	cmd := exec.CommandContext(ctx, l.base.Kopia, "--config-file="+filepath.Join(l.base.Root, "repository.config"),
		"--disable-file-logging", "snapshot", "pin", mode, snapshot)
	if l.base.KopiaPasswordFile != "" {
		secret, err := os.ReadFile(l.base.KopiaPasswordFile)
		if err != nil {
			return err
		}
		cmd.Env = append(cmd.Environ(), "KOPIA_PASSWORD="+strings.TrimRight(string(secret), "\r\n"))
	}
	return cmd.Run()
}

func (l *link) report(ctx context.Context, c *websocket.Conn) error {
	probe, cancel := context.WithTimeout(ctx, 16*time.Second)
	defer cancel()
	raw, err := l.phaseOne(probe, "runs")
	rows := []phaseOneRun{}
	if err == nil {
		scan := bufio.NewScanner(bytes.NewReader(raw))
		scan.Buffer(make([]byte, 4096), 4<<20)
		for scan.Scan() {
			var row phaseOneRun
			if json.Unmarshal(scan.Bytes(), &row) == nil && batch.MatchString(row.Batch) {
				rows = append(rows, row)
			}
		}
	}
	total, free := diskUsage(l.base.Root)
	used, measureErr := backupUsage(l.base.Root)
	heartbeat := map[string]any{"osVersion": runtime.GOOS, "backupDrive": filepath.VolumeName(l.base.Root),
		"driveTotalBytes": total, "driveFreeBytes": free, "backupUsedBytes": used, "degraded": measureErr != nil}
	for _, row := range rows {
		if row.Job == "db" && len(row.Database) > 0 {
			heartbeat["discoveredManifest"] = row.Database
			break
		}
	}
	for _, row := range rows {
		if row.Job == "cold" && row.Status == "SUCCEEDED" && row.End != nil {
			heartbeat["s3LastSyncAt"], heartbeat["s3LastDayBytes"] = row.End, row.Metrics["coldBytes"]
			break
		}
	}
	if err = write(ctx, c, "agent.heartbeat", "", heartbeat); err != nil {
		return err
	}
	l.awaiting = map[string]string{}
	for _, row := range rows {
		if row.Status == "RUNNING" || row.End == nil {
			continue
		}
		if err = l.reportRun(ctx, c, row); err != nil {
			return err
		}
	}
	return nil
}

func (l *link) reportRun(ctx context.Context, c *websocket.Conn, row phaseOneRun) error {
	assets := map[string]*phaseOneSnapshot{}
	switch row.Job {
	case "db":
		asset := "db:win-mysql80"
		if runtime.GOOS == "linux" {
			asset = "db:linux-mariadb"
		}
		assets[asset] = row.Snapshot
	case "sqlite":
		assets["sqlite:login-pvp"] = row.Snapshot
	case "config":
		assets["config:windows"] = row.Snapshot
	case "world":
		assets["world:amiya"], assets["world:odyssey"] = row.Worlds["amiya"], row.Worlds["odyssey"]
	case "cold":
		assets["s3:"+runtime.GOOS] = nil
	default:
		return nil
	}
	var manual runCommand
	if raw, err := os.ReadFile(l.mappingPath(row.Job, row.Batch)); err == nil {
		_ = json.Unmarshal(raw, &manual)
	}
	for asset, snap := range assets {
		sum := sha256.Sum256([]byte(l.AgentID + "/" + row.ID + "/" + asset))
		id, source := "run_"+hex.EncodeToString(sum[:16]), "schedule"
		if manual.Asset == asset && identifier.MatchString(manual.ID) {
			id, source = manual.ID, "manual"
		}
		key := id + "/" + row.Status
		if l.seen[key] {
			continue
		}
		record := map[string]any{"runId": id, "batchId": row.Batch, "assetKey": asset, "triggerSource": source,
			"status": row.Status, "startedAt": row.Start, "finishedAt": row.End, "errorMessage": row.Error,
			"durationMs": row.End.Sub(row.Start).Milliseconds(), "freezeMs": row.Metrics["freezeMs"]}
		if snap != nil {
			if manual.ID == id && manual.Pin && row.Status == "SUCCEEDED" && row.Job != "config" {
				if err := l.pin(ctx, snap.ID, true); err != nil {
					record["status"], record["errorMessage"] = "FAILED", "backup completed but pin was not confirmed"
				}
			}
			record["kopiaSnapshotId"], record["logicalBytes"] = snap.ID, snap.Root.Summary.Size
		}
		if row.Job == "cold" && row.Status == "SUCCEEDED" {
			record["logicalBytes"], record["deltaBytes"], record["sha256"] = row.Metrics["coldBytes"], row.Metrics["coldBytes"], row.ColdSHA256
		}
		request := fmt.Sprintf("r_%d_%d", time.Now().UnixNano(), len(l.awaiting))
		if err := write(ctx, c, "agent.run.report", request, record); err != nil {
			return err
		}
		l.awaiting[request] = key
	}
	return nil
}

func backupUsage(root string) (int64, error) {
	var total int64
	err := filepath.WalkDir(root, func(path string, e os.DirEntry, err error) error {
		if err != nil {
			return err
		}
		if e.Type().IsRegular() {
			info, err := e.Info()
			if err != nil {
				return err
			}
			total += info.Size()
		}
		return nil
	})
	return total, err
}
