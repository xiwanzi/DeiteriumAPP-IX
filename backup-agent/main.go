package main

import (
	"context"
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"log"
	"os"
	"os/signal"
	"path/filepath"
	"sync"
	"syscall"
	"time"
)

func main() {
	if err := entry(os.Args[1:]); err != nil {
		log.Print(err)
		os.Exit(1)
	}
}

func entry(args []string) error {
	flags := flag.NewFlagSet("backup-agent", flag.ContinueOnError)
	configPath := flags.String("config", "", "path to agent JSON configuration")
	batch := flags.String("batch", "", "shared batch ID in Singapore local time")
	pin := flags.Bool("pin", false, "keep a manual configuration snapshot until explicitly unpinned")
	if err := flags.Parse(args); err != nil {
		return err
	}
	if *configPath == "" || flags.NArg() == 0 {
		return errors.New("usage: backup-agent -config PATH [-batch b_YYYYMMDD_HHMMSS] preflight|serve|runs|run JOB")
	}
	if *pin && (flags.Arg(0) != "run" || flags.Arg(1) != "config") {
		return errors.New("-pin is supported for a manual configuration backup")
	}
	cfg, err := loadConfig(*configPath)
	if err != nil {
		return err
	}
	if err := validateRoot(cfg.Root); err != nil {
		return err
	}
	a := agent{cfg}
	ctx, cancel := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer cancel()
	switch flags.Arg(0) {
	case "prepare-repository":
		if cfg.LinuxStreamOnly {
			return errors.New("stream-only backup does not use a local repository")
		}
		return a.prepareRepository(ctx)
	case "configure-repository":
		if cfg.LinuxStreamOnly {
			return errors.New("stream-only backup does not use a local repository")
		}
		return a.configureRepository(ctx)
	case "preflight":
		check, stop := context.WithTimeout(ctx, 30*time.Second)
		defer stop()
		d, err := cfg.discover(check)
		if err != nil {
			return err
		}
		var free, used int64
		if cfg.LinuxStreamOnly {
			free, err = freeBytes("/")
		} else {
			free, used, err = a.admit(max(64*mib, d.Bytes*4), 0)
		}
		if err != nil {
			return err
		}
		worlds := make(map[string]string)
		for _, node := range []string{"login", "amiya", "odyssey", "mek"} {
			if cfg.Nodes[node] != "" {
				worlds[node], err = levelDirectory(cfg.Nodes[node])
				if err != nil {
					return fmt.Errorf("%s: %w", node, err)
				}
			}
		}
		return json.NewEncoder(os.Stdout).Encode(map[string]any{
			"database": d, "freeBytes": free, "usedBytes": used, "worlds": worlds,
		})
	case "run":
		job := flags.Arg(1)
		if flags.NArg() != 2 || (job != "db" && job != "sqlite" && job != "config" && job != "cold" && job != "world") {
			return errors.New("run requires a backup job: db, sqlite, config, cold or world")
		}
		if cfg.Host == "linux" && job != "db" && job != "cold" {
			return errors.New("Linux only runs db and cold jobs")
		}
		if cfg.LinuxStreamOnly && job != "cold" {
			return errors.New("stream-only backup supports cold jobs only")
		}
		if *batch == "" {
			*batch = batchID(time.Now())
		}
		return a.run(ctx, job, *batch, *pin)
	case "runs":
		if _, err := os.Stat(filepath.Join(cfg.Root, "agent-state.db")); err != nil {
			return err
		}
		rows, err := a.state(ctx, "SELECT report FROM backup_runs ORDER BY id DESC LIMIT 250;")
		if err != nil {
			return err
		}
		_, err = os.Stdout.Write(rows)
		return err
	case "serve":
		return serviceMode(func(stop <-chan struct{}) error {
			ctx, cancel := context.WithCancel(context.Background())
			defer cancel()
			go func() {
				select {
				case <-stop:
					cancel()
				case <-ctx.Done():
				}
			}()
			return a.schedule(ctx)
		})
	}
	return errors.New("unknown command")
}

func consoleMode(run func(<-chan struct{}) error) error {
	ctx, cancel := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer cancel()
	return run(ctx.Done())
}

type dueJob struct {
	job string
	at  time.Time
}

func (a agent) schedule(ctx context.Context) error {
	ticker := time.NewTicker(10 * time.Second)
	defer ticker.Stop()
	last := make(map[string]string)
	var cold sync.WaitGroup
	defer cold.Wait()
	for {
		for _, due := range a.due(time.Now()) {
			if ctx.Err() != nil {
				return nil
			}
			batch := batchID(due.at)
			if last[due.job] != batch {
				last[due.job] = batch
				run := func() {
					if err := a.run(ctx, due.job, batch, false); err != nil {
						log.Print(err)
					}
				}
				if due.job == "cold" {
					cold.Go(run)
				} else {
					run()
				}
			}
		}
		select {
		case <-ctx.Done():
			return nil
		case <-ticker.C:
		}
	}
}

func (a agent) due(now time.Time) []dueJob {
	now = now.In(localTime)
	hour := now.Truncate(time.Hour)
	slot := now.Truncate(30 * time.Minute)
	var jobs []dueJob
	if !a.cfg.LinuxStreamOnly && now.Sub(hour) < 5*time.Minute {
		jobs = append(jobs, dueJob{"db", hour})
	}
	if a.cfg.Host == "windows" {
		if now.Sub(slot) < 5*time.Minute {
			jobs = append(jobs, dueJob{"sqlite", slot})
		}
		if now.Hour() == 4 && now.Minute() < 5 {
			jobs = append(jobs, dueJob{"config", hour})
		}
	}
	coldOffset := 0
	if a.cfg.Host == "windows" {
		coldOffset = 15
	}
	if a.cfg.Cold != nil && now.Hour() == 5 && now.Minute() >= coldOffset && now.Minute() < coldOffset+5 {
		jobs = append(jobs, dueJob{"cold", hour})
	}
	return jobs
}
