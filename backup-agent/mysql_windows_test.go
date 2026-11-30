package main

import (
	"context"
	"fmt"
	"io"
	"net"
	"os"
	"os/exec"
	"path/filepath"
	"strconv"
	"strings"
	"testing"
	"time"
)

func TestMySQL8045ThreeSchemasRoundTrip(t *testing.T) {
	binaries := os.Getenv("DEIX_TEST_MYSQL_BIN")
	if binaries == "" {
		t.Skip("set DEIX_TEST_MYSQL_BIN to a portable MySQL 8.0.45 bin directory")
	}
	a := fixtureAgent(t)
	ctx, stop := context.WithTimeout(t.Context(), 90*time.Second)
	defer stop()
	origin := testMySQL(t, ctx, binaries)
	create := "CREATE DATABASE core_fixture; CREATE DATABASE mail_fixture; CREATE DATABASE sync_fixture; CREATE DATABASE coreprotect_fixture;"
	for _, v := range []string{"core_fixture.core_anchor", "mail_fixture.mail_anchor", "sync_fixture.sync_anchor", "sync_fixture.economy_anchor", "coreprotect_fixture.audit_anchor"} {
		create += "CREATE TABLE " + v + "(id INT PRIMARY KEY, label VARCHAR(64)) ENGINE=InnoDB; INSERT INTO " + v + " VALUES (1,'synthetic');"
	}
	if _, err := origin.query(ctx, create); err != nil {
		t.Fatal(err)
	}
	node := t.TempDir()
	for role, schema := range map[string]string{"core": "core_fixture", "mail": "mail_fixture", "sync": "sync_fixture", "xconomy": "sync_fixture"} {
		anchor := role + "_anchor"
		if role == "xconomy" {
			anchor = "economy_anchor"
		}
		name := role + ".yml"
		yaml := fmt.Sprintf("mysql:\n  host: 127.0.0.1\n  port: %d\n  database: %s\n", origin.Port, schema)
		if err := os.WriteFile(filepath.Join(node, name), []byte(yaml), 0600); err != nil {
			t.Fatal(err)
		}
		origin.Sources = append(origin.Sources, databaseSource{Role: role, Node: "amiya", File: name, HostPath: "mysql.host",
			PortPath: "mysql.port", SchemaPath: "mysql.database", Anchors: []string{anchor}})
	}
	a.cfg.Host = "windows"
	a.cfg.Database = origin
	a.cfg.Nodes = map[string]string{"amiya": node}
	discovered, err := a.cfg.discover(ctx)
	if err != nil || strings.Join(discovered.Schemas, ",") != "core_fixture,mail_fixture,sync_fixture" {
		t.Fatalf("discover: %+v %v", discovered, err)
	}
	r := result{ID: "db-b_20261130_050000", Batch: "b_20261130_050000"}
	const entry = "game-mysql.sql"
	s, err := a.archive(ctx, r, filepath.Join(a.cfg.Root, entry), entry, 4*mib, func(ctx context.Context, w io.Writer) error {
		c := command(ctx, origin.Dump, a.cfg.dumpArgs(discovered)...)
		c.Stdout = w
		return c.Run()
	})
	if err != nil {
		t.Fatal(err)
	}
	data, err := a.kopia(ctx, "show", s.Root.Object+"/"+entry).Output()
	if err != nil {
		t.Fatal(err)
	}
	if strings.Contains(string(data), "coreprotect") {
		t.Fatal("audit schema present in dump")
	}
	target := testMySQL(t, ctx, binaries)
	load := command(ctx, target.Client, target.commonArgs()...)
	load.Stdin = strings.NewReader(string(data))
	if output, err := load.CombinedOutput(); err != nil {
		t.Fatalf("isolated MySQL import: %s %v", output, err)
	}
	out, err := target.query(ctx, "SELECT (SELECT COUNT(*) FROM core_fixture.core_anchor)+(SELECT COUNT(*) FROM mail_fixture.mail_anchor)+(SELECT COUNT(*) FROM sync_fixture.sync_anchor)+(SELECT COUNT(*) FROM sync_fixture.economy_anchor);")
	if err != nil || strings.TrimSpace(out) != "4" {
		t.Fatalf("restored rows: %q %v", out, err)
	}
	if _, err := origin.query(ctx, "CREATE TABLE sync_fixture.unsupported(id INT) ENGINE=MyISAM;"); err != nil {
		t.Fatal(err)
	}
	if _, err := a.cfg.discover(ctx); err == nil {
		t.Fatal("accepted non-transactional table")
	}
}

func testMySQL(t *testing.T, ctx context.Context, binaries string) databaseConfig {
	t.Helper()
	bin := func(name string) string { return filepath.Join(binaries, name+".exe") }
	root := t.TempDir()
	options := filepath.Join(root, "client.cnf")
	if err := os.WriteFile(options, []byte("[client]\nuser=root\n"), 0600); err != nil {
		t.Fatal(err)
	}
	socket, err := net.Listen("tcp4", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	port := socket.Addr().(*net.TCPAddr).Port
	socket.Close()
	base := "--basedir=" + filepath.Dir(binaries)
	data := "--datadir=" + filepath.Join(root, "data")
	if out, err := command(ctx, bin("mysqld"), "--no-defaults", "--initialize-insecure", base, data).CombinedOutput(); err != nil {
		t.Fatalf("isolated MySQL initialization: %s %v", out, err)
	}
	server := exec.CommandContext(ctx, bin("mysqld"), "--no-defaults", base, data, "--port="+strconv.Itoa(port),
		"--bind-address=127.0.0.1", "--mysqlx=0", "--event-scheduler=OFF",
		"--innodb-buffer-pool-size=64M", "--innodb-redo-log-capacity=16M")
	if err := server.Start(); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		stop, cancel := context.WithTimeout(context.Background(), 4*time.Second)
		defer cancel()
		out := command(stop, bin("mysqladmin"), "--defaults-file="+options, "--host=127.0.0.1",
			"--port="+strconv.Itoa(port), "--protocol=TCP", "shutdown")
		if out.Run() != nil {
			_ = server.Process.Kill()
		}
		_ = server.Wait()
	})
	db := databaseConfig{Client: bin("mysql"), Dump: bin("mysqldump"), DefaultsFile: options, Host: "127.0.0.1", Port: port, Version: "8.0.45"}
	ready, cancel := context.WithTimeout(ctx, 20*time.Second)
	defer cancel()
	waitUntil(t, ready, func() bool { _, err := db.query(ready, "SELECT 1;"); return err == nil })
	return db
}
