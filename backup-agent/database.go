package main

import (
	"context"
	"errors"
	"fmt"
	"io"
	"net"
	"net/url"
	"os"
	"path/filepath"
	"regexp"
	"sort"
	"strconv"
	"strings"

	"gopkg.in/yaml.v3"
)

type discoveredDB struct {
	Version string
	Schemas []string
	Bytes   int64
}

func (c config) discover(ctx context.Context) (discoveredDB, error) {
	db := c.Database
	bySchema := make(map[string][]string)
	roleSchemas := make(map[string]string)
	for _, source := range db.Sources {
		name := source.Schema
		if c.Host == "windows" {
			var err error
			name, err = pluginSchema(c.Nodes[source.Node], db, source)
			if err != nil {
				return discoveredDB{}, fmt.Errorf("%s/%s: %w", source.Node, source.Role, err)
			}
			if previous, exists := roleSchemas[source.Role]; exists && previous != name {
				return discoveredDB{}, fmt.Errorf("schema drift between nodes for %s", source.Role)
			}
			roleSchemas[source.Role] = name
		}
		if !sqlName.MatchString(name) || strings.HasPrefix(strings.ToLower(name), "coreprotect") {
			return discoveredDB{}, errors.New("discovered invalid or audit-only schema")
		}
		bySchema[name] = append(bySchema[name], source.Anchors...)
	}
	if c.Host == "windows" && (len(bySchema) != 3 || roleSchemas["sync"] != roleSchemas["xconomy"]) {
		return discoveredDB{}, errors.New("expected three game schemas with Sync and XConomy sharing one")
	}
	var result discoveredDB
	var names []string
	for name := range bySchema {
		result.Schemas = append(result.Schemas, name)
		names = append(names, "'"+name+"'")
	}
	sort.Strings(result.Schemas)
	data, err := db.query(ctx, "SELECT @@version, @@version_comment;")
	if err != nil {
		return discoveredDB{}, err
	}
	version, comment, found := strings.Cut(strings.TrimSpace(data), "\t")
	maria := strings.Contains(strings.ToLower(version+" "+comment), "mariadb")
	if !found || (version != db.Version && !strings.HasPrefix(version, db.Version+"-")) ||
		(c.Host == "windows" && (maria || !strings.Contains(strings.ToLower(comment), "mysql"))) ||
		(c.Host == "linux" && !maria) {
		return discoveredDB{}, errors.New("database product or version drift")
	}
	result.Version = version
	clientVersion, err := command(ctx, db.Dump, "--no-defaults", "--version").Output()
	flavor := strings.ToLower(string(clientVersion))
	wantVersion := regexp.MustCompile("(^|[ \t])" + regexp.QuoteMeta(db.Version) + "($|[- \t\r\n])")
	if err != nil || !wantVersion.MatchString(flavor) ||
		(c.Host == "windows" && (!strings.Contains(flavor, "mysqldump") || strings.Contains(flavor, "mariadb"))) ||
		(c.Host == "linux" && !strings.Contains(flavor, "mariadb")) {
		return discoveredDB{}, errors.New("dump client product or version drift")
	}
	rows, err := db.query(ctx, "SELECT TABLE_SCHEMA, TABLE_NAME, ENGINE, COALESCE(DATA_LENGTH,0)+COALESCE(INDEX_LENGTH,0) "+
		"FROM information_schema.TABLES WHERE TABLE_TYPE='BASE TABLE' AND TABLE_SCHEMA IN ("+strings.Join(names, ",")+");")
	if err != nil {
		return discoveredDB{}, err
	}
	tables := make(map[string]bool)
	for _, line := range strings.Split(strings.TrimSpace(rows), "\n") {
		fields := strings.Split(strings.TrimSuffix(line, "\r"), "\t")
		if len(fields) != 4 || !strings.EqualFold(fields[2], "InnoDB") {
			return discoveredDB{}, errors.New("missing SQL metadata or non-InnoDB target table")
		}
		bytes, err := strconv.ParseInt(fields[3], 10, 64)
		if err != nil || bytes < 0 || bytes > 1<<50 || result.Bytes > 1<<50 {
			return discoveredDB{}, errors.New("invalid database size metadata")
		}
		result.Bytes += bytes
		tables[fields[0]+"."+fields[1]] = true
	}
	for schema, anchors := range bySchema {
		for _, table := range anchors {
			if !tables[schema+"."+table] {
				return discoveredDB{}, fmt.Errorf("required anchor %s.%s not visible", schema, table)
			}
		}
	}
	return result, nil
}

func pluginSchema(node string, db databaseConfig, s databaseSource) (string, error) {
	root, err := os.OpenRoot(node)
	if err != nil {
		return "", err
	}
	defer root.Close()
	f, err := root.Open(s.File)
	if err != nil {
		return "", err
	}
	defer f.Close()
	var config map[string]any
	if err := yaml.NewDecoder(io.LimitReader(f, 1<<20)).Decode(&config); err != nil {
		return "", errors.New("failed to parse effective plugin configuration")
	}
	get := func(path string) string {
		var value any = config
		for _, key := range strings.Split(path, ".") {
			mapping, ok := value.(map[string]any)
			if !ok {
				return ""
			}
			value = mapping[key]
		}
		switch v := value.(type) {
		case string:
			return v
		case int:
			return strconv.Itoa(v)
		}
		return ""
	}
	if s.ModePath != "" && !strings.EqualFold(get(s.ModePath), s.Mode) {
		return "", errors.New("plugin database mode drift")
	}
	host := get(s.HostPath)
	if strings.HasPrefix(host, "jdbc:") && s.PortPath == s.HostPath && s.SchemaPath == s.HostPath {
		dsn, err := url.Parse(strings.TrimPrefix(host, "jdbc:"))
		if err != nil || (dsn.Scheme != "mysql" && dsn.Scheme != "mariadb") ||
			(dsn.Hostname() != db.Host && !strings.EqualFold(dsn.Hostname(), "localhost")) ||
			dsn.Port() != strconv.Itoa(db.Port) || dsn.User != nil {
			return "", errors.New("plugin JDBC endpoint drift")
		}
		return strings.TrimPrefix(dsn.Path, "/"), nil
	}
	port := get(s.PortPath)
	if address, embeddedPort, err := net.SplitHostPort(host); err == nil {
		host = address
		if port == "" {
			port = embeddedPort
		} else if port != embeddedPort {
			return "", errors.New("conflicting plugin database ports")
		}
	}
	if (host != db.Host && !strings.EqualFold(host, "localhost")) || port != strconv.Itoa(db.Port) {
		return "", errors.New("plugin database endpoint drift")
	}
	return get(s.SchemaPath), nil
}

func (db databaseConfig) commonArgs() []string {
	return []string{"--defaults-file=" + filepath.Clean(db.DefaultsFile), "--host=" + db.Host,
		"--port=" + strconv.Itoa(db.Port), "--protocol=TCP"}
}

func (db databaseConfig) query(ctx context.Context, query string) (string, error) {
	args := append(db.commonArgs(), "--batch", "--skip-column-names", "--execute="+query)
	data, err := command(ctx, db.Client, args...).Output()
	if err != nil {
		return "", fmt.Errorf("database metadata query failed: %w", err)
	}
	return string(data), nil
}

func (c config) dumpArgs(discovery discoveredDB) []string {
	args := append(c.Database.commonArgs(), "--single-transaction", "--quick", "--skip-lock-tables",
		"--routines", "--events", "--triggers", "--hex-blob", "--no-tablespaces")
	if c.Host == "windows" {
		args = append(args, "--set-gtid-purged=OFF")
	}
	return append(append(args, "--databases"), discovery.Schemas...)
}
