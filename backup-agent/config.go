package main

import (
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"regexp"
	"runtime"
	"strings"
)

const (
	gib int64 = 1 << 30
	mib int64 = 1 << 20
)

var (
	safeID       = regexp.MustCompile("^[a-z][a-z0-9-]{0,39}$")
	sqlName      = regexp.MustCompile("^[A-Za-z0-9_]{1,64}$")
	batchPattern = regexp.MustCompile("^b_[0-9]{8}_[0-9]{6}$")
)

type config struct {
	Host              string `json:"host"`
	Root              string `json:"root"`
	SQLite            string `json:"sqlite"`
	Kopia             string `json:"kopia"`
	KopiaPasswordFile string `json:"kopiaPasswordFile"`
	kopiaPassword     string
	Database          databaseConfig    `json:"database"`
	Nodes             map[string]string `json:"nodes"`
	Artifacts         string            `json:"artifacts"`
	Cold              *coldConfig       `json:"cold"`
	World             bool              `json:"worldPrototype"`
	LinuxStreamOnly   bool              `json:"linuxStreamOnly,omitempty"`
}

type databaseConfig struct {
	Client       string           `json:"client"`
	Dump         string           `json:"dump"`
	DefaultsFile string           `json:"defaultsFile"`
	Host         string           `json:"host"`
	Port         int              `json:"port"`
	Version      string           `json:"version"`
	Sources      []databaseSource `json:"sources"`
}

type databaseSource struct {
	Role       string   `json:"role"`
	Schema     string   `json:"schema"`
	Anchors    []string `json:"anchors"`
	Node       string   `json:"node"`
	File       string   `json:"file"`
	HostPath   string   `json:"hostPath"`
	PortPath   string   `json:"portPath"`
	SchemaPath string   `json:"schemaPath"`
	ModePath   string   `json:"modePath"`
	Mode       string   `json:"mode"`
}

func loadConfig(path string) (config, error) {
	var c config
	f, err := os.Open(path)
	if err != nil {
		return c, err
	}
	defer f.Close()
	d := json.NewDecoder(io.LimitReader(f, 1<<20))
	d.DisallowUnknownFields()
	if err := d.Decode(&c); err != nil {
		return c, err
	}
	if err := d.Decode(new(any)); err != io.EOF {
		return c, errors.New("unexpected data after JSON configuration")
	}
	if c.Host != runtime.GOOS {
		return c, fmt.Errorf("configured host must match %s", runtime.GOOS)
	}
	if c.LinuxStreamOnly && (c.Host != "linux" || c.Cold == nil) {
		return c, errors.New("stream-only backup requires Linux and a cold storage configuration")
	}
	paths := []string{c.Root, c.SQLite, c.Database.Client, c.Database.Dump, c.Database.DefaultsFile}
	if !c.LinuxStreamOnly || c.Kopia != "" {
		paths = append(paths, c.Kopia)
	}
	for _, path := range paths {
		if !filepath.IsAbs(path) || strings.ContainsAny(path, "\r\n\"") {
			return c, errors.New("backup root, executable and option file paths must be absolute")
		}
	}
	if c.Artifacts != "" && !filepath.IsAbs(c.Artifacts) {
		return c, errors.New("artifacts manifest must be an absolute path")
	}
	if c.KopiaPasswordFile != "" {
		if !filepath.IsAbs(c.KopiaPasswordFile) {
			return c, errors.New("Kopia password file must be an absolute path")
		}
		secret, err := os.ReadFile(c.KopiaPasswordFile)
		if err != nil {
			return c, errors.New("protected Kopia password file is unavailable")
		}
		c.kopiaPassword = strings.TrimRight(string(secret), "\r\n")
		if c.kopiaPassword == "" || strings.ContainsAny(c.kopiaPassword, "\x00\r\n") {
			return c, errors.New("protected Kopia password file is invalid")
		}
	}
	if c.Database.Host != "127.0.0.1" || c.Database.Port < 1 || c.Database.Port > 65535 {
		return c, errors.New("backup database must be a configured loopback TCP instance")
	}
	if c.Host == "windows" && (c.Database.Port != 3306 || c.Database.Version != "8.0.45") {
		return c, errors.New("game database baseline is MySQL 8.0.45 on 127.0.0.1:3306")
	}
	if c.Host == "linux" && (c.Database.Version == "" || len(c.Database.Sources) != 1) {
		return c, errors.New("Linux requires an exact MariaDB version and one business schema")
	}
	seen := make(map[string]bool)
	for node, directory := range c.Nodes {
		switch node {
		case "velocity", "login", "amiya", "odyssey", "mek":
		default:
			return c, fmt.Errorf("unsupported backup node %q", node)
		}
		if !filepath.IsAbs(directory) {
			return c, fmt.Errorf("node %s requires an absolute directory", node)
		}
	}
	for _, s := range c.Database.Sources {
		if !safeID.MatchString(s.Role) || len(s.Anchors) == 0 {
			return c, errors.New("each database source requires a role and anchor tables")
		}
		for _, anchor := range s.Anchors {
			if !sqlName.MatchString(anchor) {
				return c, fmt.Errorf("invalid anchor for %s", s.Role)
			}
		}
		if c.Host == "windows" {
			if s.Schema != "" || c.Nodes[s.Node] == "" || !filepath.IsLocal(s.File) ||
				s.HostPath == "" || s.PortPath == "" || s.SchemaPath == "" ||
				(s.ModePath == "") != (s.Mode == "") {
				return c, fmt.Errorf("source %s must select an effective plugin configuration", s.Role)
			}
		} else if !sqlName.MatchString(s.Schema) {
			return c, errors.New("Linux business schema must be configured")
		}
		seen[s.Role] = true
	}
	if c.Host == "windows" {
		for _, role := range []string{"sync", "xconomy", "core", "mail"} {
			if !seen[role] {
				return c, fmt.Errorf("missing effective %s database source", role)
			}
		}
	}
	return c, nil
}
