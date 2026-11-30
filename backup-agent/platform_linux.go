package main

import (
	"context"
	"errors"
	"os"
	"os/exec"
	"path/filepath"

	"golang.org/x/sys/unix"
)

func (a agent) backupWorld(context.Context, *result) error {
	return errors.New("world VSS prototype requires Windows")
}

func freeBytes(path string) (int64, error) {
	var stats unix.Statfs_t
	err := unix.Statfs(path, &stats)
	return int64(stats.Bavail) * stats.Bsize, err
}

func validateRoot(path string) error {
	resolved, err := filepath.EvalSymlinks(path)
	if err != nil {
		return err
	}
	if filepath.Clean(path) != resolved || resolved == "/" {
		return errors.New("backup root must be a real subdirectory")
	}
	return nil
}

func lockFile(f *os.File) error {
	return unix.Flock(int(f.Fd()), unix.LOCK_EX|unix.LOCK_NB)
}

func prioritize(c *exec.Cmd) {}

func serviceMode(run func(<-chan struct{}) error) error {
	return consoleMode(run)
}
