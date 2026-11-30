package main

import (
	"archive/tar"
	"bufio"
	"context"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"os"
	"path/filepath"
	"strings"
)

var pvpFiles = []string{"deuteriumpvp.sqlite", "confirmed-blueprint-draws.sqlite"}

func levelDirectory(node string) (string, error) {
	root, err := os.OpenRoot(node)
	if err != nil {
		return "", err
	}
	defer root.Close()
	f, err := root.Open("server.properties")
	if err != nil {
		return "", err
	}
	defer f.Close()
	lines := bufio.NewScanner(io.LimitReader(f, 1<<20))
	var level string
	for lines.Scan() {
		key, name, found := strings.Cut(strings.TrimSpace(lines.Text()), "=")
		if found && strings.TrimSpace(key) == "level-name" {
			level = strings.TrimSpace(name)
		}
	}
	if err := lines.Err(); err != nil {
		return "", err
	}
	if !filepath.IsLocal(level) || filepath.Base(level) != level || level == "." {
		return "", errors.New("missing or unsupported level-name")
	}
	path := filepath.Join(node, level)
	resolved, err := filepath.EvalSymlinks(path)
	if err != nil || filepath.Clean(path) != resolved {
		return "", errors.New("world must be a real directory inside the node")
	}
	info, err := os.Stat(path)
	if err != nil || !info.IsDir() {
		return "", errors.New("world directory unavailable")
	}
	return path, nil
}

func (a agent) sqliteBackup(ctx context.Context, source, target string) error {
	resolved, err := filepath.EvalSymlinks(source)
	if err != nil || resolved != filepath.Clean(source) {
		return errors.New("PVP SQLite source unavailable or redirected")
	}
	path := filepath.ToSlash(target)
	output, err := command(ctx, a.cfg.SQLite, "-batch", "-bail", "-readonly", source,
		".timeout 5000", ".backup \""+path+"\"").Output()
	if err != nil || len(output) != 0 {
		return fmt.Errorf("online SQLite backup failed for %s", filepath.Base(source))
	}
	output, err = command(ctx, a.cfg.SQLite, "-batch", "-bail", "-readonly", target, "PRAGMA integrity_check;").Output()
	if err != nil || strings.TrimSpace(string(output)) != "ok" {
		return fmt.Errorf("SQLite integrity check failed for %s", filepath.Base(source))
	}
	return nil
}

func pvpSources(world string) []archiveFile {
	files := make([]archiveFile, 0, len(pvpFiles))
	for _, name := range pvpFiles {
		files = append(files, archiveFile{name, filepath.Join(world, "deuteriumpvp", name)})
	}
	return files
}

type archiveFile struct {
	name string
	path string
}

func (a agent) configFiles() ([]archiveFile, int64, error) {
	var files []archiveFile
	var size int64
	if a.cfg.Artifacts == "" {
		return nil, 0, errors.New("L4 requires a versioned artifacts manifest")
	}
	info, err := os.Stat(a.cfg.Artifacts)
	if err != nil || !info.Mode().IsRegular() || info.Size() == 0 {
		return nil, 0, errors.New("artifacts manifest is missing or empty")
	}
	files = append(files, archiveFile{"components.lock.json", a.cfg.Artifacts})
	size += info.Size()
	for _, node := range []string{"velocity", "login", "amiya", "odyssey", "mek"} {
		root := a.cfg.Nodes[node]
		if root == "" {
			return nil, 0, fmt.Errorf("L4 requires %s configuration directory", node)
		}
		resolved, err := filepath.EvalSymlinks(root)
		if err != nil || resolved != filepath.Clean(root) {
			return nil, 0, fmt.Errorf("invalid L4 directory for %s", node)
		}
		main := "server.properties"
		if node == "velocity" {
			main = "velocity.toml"
		}
		info, err := os.Stat(filepath.Join(root, main))
		if err != nil || !info.Mode().IsRegular() {
			return nil, 0, fmt.Errorf("required configuration %s/%s unavailable", node, main)
		}
		files = append(files, archiveFile{filepath.Join(node, main), filepath.Join(root, main)})
		size += info.Size()
		for _, sub := range []string{"plugins", "config", "defaultconfigs"} {
			path := filepath.Join(root, sub)
			if _, err := os.Lstat(path); errors.Is(err, os.ErrNotExist) {
				continue
			}
			err := filepath.WalkDir(path, func(path string, d fs.DirEntry, err error) error {
				if err != nil {
					return err
				}
				if d.IsDir() {
					switch strings.ToLower(d.Name()) {
					case "cache", "logs", "crash-reports", "backups", "world", "data":
						return filepath.SkipDir
					}
					return nil
				}
				switch strings.ToLower(filepath.Ext(d.Name())) {
				case ".yml", ".yaml", ".toml", ".json", ".properties", ".conf", ".cfg":
				default:
					return nil
				}
				resolved, err := filepath.EvalSymlinks(path)
				if !d.Type().IsRegular() || err != nil || resolved != filepath.Clean(path) {
					return errors.New("L4 source contains a redirected configuration file")
				}
				info, err := d.Info()
				if err != nil {
					return err
				}
				if info.Size() > 32*mib {
					return errors.New("individual configuration file exceeds 32 MiB")
				}
				rel, err := filepath.Rel(root, path)
				if err != nil {
					return err
				}
				files = append(files, archiveFile{filepath.Join(node, rel), path})
				size += info.Size()
				return nil
			})
			if err != nil {
				return nil, 0, err
			}
		}
	}
	return files, size, nil
}

func tarFiles(ctx context.Context, writer io.Writer, files []archiveFile) error {
	tarWriter := tar.NewWriter(writer)
	for _, file := range files {
		if err := ctx.Err(); err != nil {
			return err
		}
		if err := addTarFile(tarWriter, file); err != nil {
			return err
		}
	}
	return tarWriter.Close()
}

func addTarFile(w *tar.Writer, file archiveFile) error {
	info, err := os.Lstat(file.path)
	if err != nil {
		return err
	}
	if !info.Mode().IsRegular() {
		return errors.New("archive source must be a regular file")
	}
	f, err := os.Open(file.path)
	if err != nil {
		return err
	}
	defer f.Close()
	header, err := tar.FileInfoHeader(info, "")
	if err != nil {
		return err
	}
	header.Name = filepath.ToSlash(file.name)
	header.Mode = 0600
	if err := w.WriteHeader(header); err != nil {
		return err
	}
	_, err = io.CopyN(w, f, info.Size())
	return err
}

func directoryBytes(root string) (int64, error) {
	var total int64
	err := filepath.WalkDir(root, func(path string, entry fs.DirEntry, walkErr error) error {
		if walkErr != nil {
			return walkErr
		}
		if entry.Type().IsRegular() {
			info, err := entry.Info()
			if err != nil {
				return err
			}
			total += info.Size()
		}
		return nil
	})
	return total, err
}
