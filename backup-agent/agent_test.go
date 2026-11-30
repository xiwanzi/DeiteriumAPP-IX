package main

import (
	"archive/tar"
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"filippo.io/age"
	"github.com/klauspost/compress/zstd"
)

func TestBatchAndSchedule(t *testing.T) {
	at := time.Date(2026, 11, 29, 21, 0, 0, 0, time.UTC)
	if got := batchID(at); got != "b_20261130_050000" {
		t.Fatalf("batch = %s", got)
	}
	linux := agent{config{Host: "linux", Cold: &coldConfig{}}}
	windows := agent{config{Host: "windows", Cold: &coldConfig{}}}
	if jobs := linux.due(at); len(jobs) != 2 || jobs[0].job != "db" || jobs[1].job != "cold" {
		t.Fatalf("Linux jobs = %+v", jobs)
	}
	linux.cfg.LinuxStreamOnly = true
	if jobs := linux.due(at); len(jobs) != 1 || jobs[0].job != "cold" {
		t.Fatalf("Linux stream-only schedule = %+v", jobs)
	}
	if jobs := linux.due(at.Add(time.Hour)); len(jobs) != 0 {
		t.Fatalf("Linux stream-only scheduled a local backup: %+v", jobs)
	}
	jobs := windows.due(at.Add(15 * time.Minute))
	if len(jobs) != 1 || jobs[0].job != "cold" || batchID(jobs[0].at) != batchID(at) {
		t.Fatalf("Windows jobs = %+v", jobs)
	}
}

func TestBackendBudget(t *testing.T) {
	var sink bytes.Buffer
	w := budgetWriter{&sink, 5}
	if _, err := w.Write([]byte("1234")); err != nil {
		t.Fatal(err)
	}
	if n, err := w.Write([]byte("56")); n != 0 || err == nil || sink.String() != "1234" {
		t.Fatalf("oversized write returned %d, %v; sink %q", n, err, sink.String())
	}
}

func TestAdmissionLimits(t *testing.T) {
	if spaceAvailable("windows", 0, 76*gib-1, 0, gib, 15*gib) {
		t.Fatal("world job admitted without VSS reserve")
	}
	if spaceAvailable("windows", 0, 61*gib-1, 0, gib, 0) {
		t.Fatal("database job admitted below the volume floor")
	}
	if spaceAvailable("windows", 0, 100*gib, 179*gib+1, gib, 0) {
		t.Fatal("database job admitted over repository budget")
	}
	if !spaceAvailable("windows", 0, 76*gib, 179*gib, gib, 15*gib) {
		t.Fatal("world job rejected at exact budget")
	}
	if spaceAvailable("linux", 5*gib-1, 10*gib, 0, 16*mib, 0) {
		t.Fatal("Linux job admitted below root floor")
	}
	if !spaceAvailable("linux", 5*gib, 16*mib, gib-16*mib, 16*mib, 0) {
		t.Fatal("Linux job rejected at exact budget")
	}
}

func TestPluginSchemaReadsJDBCAndRejectsDrift(t *testing.T) {
	root := t.TempDir()
	conf := filepath.Join(root, "mail.yml")
	s := databaseSource{File: "mail.yml", HostPath: "storage.mysql.url", PortPath: "storage.mysql.url",
		SchemaPath: "storage.mysql.url", ModePath: "storage.type", Mode: "mysql"}
	db := databaseConfig{Host: "127.0.0.1", Port: 3306}
	write := func(host string) {
		t.Helper()
		if err := os.WriteFile(conf, []byte("storage:\n  type: mysql\n  mysql:\n    url: jdbc:mariadb://"+host+"/s_test\n"), 0600); err != nil {
			t.Fatal(err)
		}
	}
	write("127.0.0.1:3306")
	if name, err := pluginSchema(root, db, s); name != "s_test" || err != nil {
		t.Fatalf("schema: %q %v", name, err)
	}
	write("127.0.0.1:3307")
	if _, err := pluginSchema(root, db, s); err == nil {
		t.Fatal("accepted an unexpected port")
	}
}

func TestSQLiteAndKopiaRoundTrip(t *testing.T) {
	a := fixtureAgent(t)
	ctx, cancel := context.WithTimeout(t.Context(), 45*time.Second)
	defer cancel()
	world := filepath.Join(a.cfg.Root, "node", "fixture-world")
	dbPath := filepath.Join(world, "deuteriumpvp")
	if err := os.MkdirAll(dbPath, 0700); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(filepath.Dir(world), "server.properties"), []byte("level-name=fixture-world\n"), 0600); err != nil {
		t.Fatal(err)
	}
	a.cfg.Nodes = map[string]string{"login": filepath.Dir(world)}
	resolved, err := levelDirectory(a.cfg.Nodes["login"])
	if err != nil || resolved != world {
		t.Fatalf("discovery: %q %v", resolved, err)
	}

	for index, file := range pvpSources(world) {
		open := command(ctx, a.cfg.SQLite, "-batch", "-bail", file.path)
		stdin, err := open.StdinPipe()
		if err != nil {
			t.Fatal(err)
		}
		if err := open.Start(); err != nil {
			t.Fatal(err)
		}
		defer func() {
			stdin.Close()
			_ = open.Wait()
		}()
		query := fmt.Sprintf("PRAGMA journal_mode=WAL;\nPRAGMA wal_autocheckpoint=0;\nCREATE TABLE records(id INTEGER PRIMARY KEY, name TEXT);\nINSERT INTO records VALUES (%d, 'synthetic');\n", index+1)
		if _, err := io.WriteString(stdin, query); err != nil {
			t.Fatal(err)
		}
		waitUntil(t, ctx, func() bool {
			f, err := os.Stat(file.path + "-wal")
			return err == nil && f.Size() > 1<<12
		})
	}
	// Admission itself is tested separately. This runs on a workstation with no E: volume.
	batch := "b_20261130_050000"
	r := result{ID: "sqlite-" + batch, Batch: batch}
	dir := t.TempDir()
	var copies []archiveFile
	for _, source := range pvpSources(world) {
		target := filepath.Join(dir, source.name)
		if err := a.sqliteBackup(ctx, source.path, target); err != nil {
			t.Fatal(err)
		}
		copies = append(copies, archiveFile{source.name, target})
	}
	snap, err := a.archive(ctx, r, filepath.Join(a.cfg.Root, "login-pvp.tar"), "login-pvp.tar", 4*mib,
		func(ctx context.Context, w io.Writer) error { return tarFiles(ctx, w, copies) })
	if err != nil {
		t.Fatal(err)
	}
	cold := coldEntry{"sqlite", batch, "login-pvp.tar", snap.Root.Object, snap.Root.Summary.Size}

	identity, err := age.GenerateX25519Identity()
	if err != nil {
		t.Fatal(err)
	}
	var body bytes.Buffer
	if err := a.writeColdBundle(ctx, &body, batch, []coldEntry{cold}, identity.Recipient()); err != nil {
		t.Fatal(err)
	}
	plain, err := age.Decrypt(&body, identity)
	if err != nil {
		t.Fatal(err)
	}
	zr, err := zstd.NewReader(plain)
	if err != nil {
		t.Fatal(err)
	}
	defer zr.Close()
	pack := tar.NewReader(zr)
	head, err := pack.Next()
	if err != nil || head.Name != "manifest.json" {
		t.Fatalf("bundle manifest: %v %v", head, err)
	}
	var manifest struct{ BatchID string }
	if err := json.NewDecoder(pack).Decode(&manifest); err != nil || manifest.BatchID != batch {
		t.Fatalf("bundle batch: %+v %v", manifest, err)
	}
	head, err = pack.Next()
	if err != nil || head.Name != cold.Name {
		t.Fatalf("bundle data: %v %v", head, err)
	}
	pvp := tar.NewReader(pack)
	for index, name := range pvpFiles {
		head, err := pvp.Next()
		if err != nil || head.Name != name {
			t.Fatalf("SQLite entry: %v %v", head, err)
		}
		restored := filepath.Join(t.TempDir(), name)
		data, err := io.ReadAll(pvp)
		if err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(restored, data, 0600); err != nil {
			t.Fatal(err)
		}
		output, err := command(ctx, a.cfg.SQLite, "-batch", "-bail", "-readonly", restored,
			"PRAGMA integrity_check; SELECT id, name FROM records;").Output()
		if err != nil || strings.ReplaceAll(strings.TrimSpace(string(output)), "\r\n", "\n") != fmt.Sprintf("ok\n%d|synthetic", index+1) {
			t.Fatalf("%s restore: %q %v", name, output, err)
		}
	}
}

func TestFailedProducerCannotPublishSnapshot(t *testing.T) {
	a := fixtureAgent(t)
	batch := "b_20261130_050000"
	r := result{ID: "db-" + batch, Batch: batch}
	errFixture := errors.New("synthetic dump process failure")
	_, err := a.archive(t.Context(), r, filepath.Join(a.cfg.Root, "failed.sql"), "failed.sql", 4*mib,
		func(ctx context.Context, w io.Writer) error {
			_, _ = io.WriteString(w, "part of a database dump\n")
			return errFixture
		})
	if !errors.Is(err, errFixture) {
		t.Fatalf("reported error: %v", err)
	}
	output, err := a.kopia(t.Context(), "snapshot", "list", "--json", "--all").Output()
	if err != nil {
		t.Fatal(err)
	}
	var saved []snapshot
	if err := json.Unmarshal(output, &saved); err != nil || len(saved) != 0 {
		t.Fatalf("invalid producer published a snapshot: %s %v", output, err)
	}
}

func fixtureAgent(t *testing.T) agent {
	t.Helper()
	kopia, sqlite := os.Getenv("DEIX_TEST_KOPIA"), os.Getenv("DEIX_TEST_SQLITE")
	if kopia == "" || sqlite == "" {
		t.Skip("set DEIX_TEST_KOPIA and DEIX_TEST_SQLITE to run with native tools")
	}
	t.Setenv("KOPIA_PASSWORD", "synthetic-fixture-only-password")
	a := agent{config{Root: t.TempDir(), Kopia: kopia, SQLite: sqlite}}
	out, err := a.kopia(t.Context(), "repository", "create", "filesystem", "--path="+filepath.Join(a.cfg.Root, "kopia-repo"),
		"--no-enable-actions", "--no-persist-credentials").CombinedOutput()
	if err != nil {
		t.Fatalf("Kopia setup: %s %v", out, err)
	}
	return a
}

func waitUntil(t *testing.T, ctx context.Context, accept func() bool) {
	t.Helper()
	timer := time.NewTicker(25 * time.Millisecond)
	defer timer.Stop()
	for !accept() {
		select {
		case <-ctx.Done():
			t.Fatal("timed out waiting for isolated fixture")
		case <-timer.C:
		}
	}
}
