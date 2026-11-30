package main

import (
	"context"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strconv"
)

func (a agent) prepareRepository(ctx context.Context) error {
	if _, _, err := a.admit(64*mib, 0); err != nil {
		return err
	}
	if _, err := os.Stat(filepath.Join(a.cfg.Root, "repository.config")); err == nil {
		return errors.New("repository already connected; use configure-repository to refresh retention")
	} else if !errors.Is(err, os.ErrNotExist) {
		return err
	}
	if a.cfg.kopiaPassword == "" && os.Getenv("KOPIA_PASSWORD") == "" {
		return errors.New("KOPIA_PASSWORD must be supplied to initialize the encrypted repository")
	}
	cmd := a.kopia(ctx, "repository", "create", "filesystem",
		"--path="+filepath.Join(a.cfg.Root, "kopia-repo"),
		"--cache-directory="+filepath.Join(a.cfg.Root, "cache"),
		"--metadata-cache-size-mb=32", "--content-cache-size-mb=64",
		"--no-enable-actions", "--no-persist-credentials")
	cmd.Stdout, cmd.Stderr = os.Stdout, os.Stderr
	if err := cmd.Run(); err != nil {
		return err
	}
	return a.configureRepository(ctx)
}

func (a agent) configureRepository(ctx context.Context) error {
	run := func(args ...string) error {
		cmd := a.kopia(ctx, args...)
		cmd.Stdout, cmd.Stderr = os.Stdout, os.Stderr
		return cmd.Run()
	}
	if err := run("maintenance", "set", "--enable-quick=false", "--enable-full=false"); err != nil {
		return err
	}
	if err := run("policy", "set", "--global", "--compression=s2-default",
		"--keep-annual=0", "--keep-monthly=0", "--keep-weekly=3", "--keep-daily=10",
		"--keep-hourly=0", "--keep-latest=6",
		"--add-ignore=*.log.gz", "--add-ignore=session.lock",
		"--add-ignore=logs/", "--add-ignore=crash-reports/", "--add-ignore=cache/"); err != nil {
		return err
	}
	policy := func(source string, latest, hourly, daily, weekly int) error {
		if err := run("policy", "set", filepath.Join(a.cfg.Root, source),
			"--keep-latest="+strconv.Itoa(latest), "--keep-hourly="+strconv.Itoa(hourly),
			"--keep-daily="+strconv.Itoa(daily), "--keep-weekly="+strconv.Itoa(weekly)); err != nil {
			return fmt.Errorf("retention for %s: %w", source, err)
		}
		return nil
	}
	if a.cfg.Host == "linux" {
		return policy("business-mariadb.sql", 0, 24, 7, 2)
	}
	if err := policy("game-mysql.sql", 0, 24, 14, 4); err != nil {
		return err
	}
	if err := policy("login-pvp.tar", 48*14, 0, 14, 0); err != nil {
		return err
	}
	return policy("server-config.tar", 0, 0, 30, 0)
}
