package main

import (
	"context"
	"encoding/base64"
	"encoding/binary"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"regexp"
	"strconv"
	"strings"
	"time"
	"unicode/utf16"
)

type shadow struct {
	ID     string
	Device string
}

var (
	shadowID     = regexp.MustCompile("^[{][0-9a-fA-F-]{36}[}]$")
	shadowDevice = regexp.MustCompile(`^\\\\\?\\GLOBALROOT\\Device\\HarddiskVolumeShadowCopy[0-9]+$`)
)

func windowsPowerShell(ctx context.Context, script string) ([]byte, error) {
	u16 := utf16.Encode([]rune("$ErrorActionPreference = 'Stop'; " + script))
	data := make([]byte, 2*len(u16))
	for i, unit := range u16 {
		binary.LittleEndian.PutUint16(data[2*i:], unit)
	}
	exe := filepath.Join(os.Getenv("SystemRoot"), "System32", "WindowsPowerShell", "v1.0", "powershell.exe")
	return command(ctx, exe, "-NoLogo", "-NoProfile", "-NonInteractive", "-EncodedCommand",
		base64.StdEncoding.EncodeToString(data)).Output()
}

func (a agent) releaseShadow() error {
	file := filepath.Join(a.cfg.Root, "vss-owned.id")
	data, err := os.ReadFile(file)
	if errors.Is(err, os.ErrNotExist) {
		return nil
	}
	id := strings.TrimSpace(string(data))
	if err != nil || !shadowID.MatchString(id) {
		return errors.New("cannot validate owned VSS snapshot ID")
	}
	ctx, cancel := context.WithTimeout(context.Background(), time.Minute)
	defer cancel()
	script := "$copy = Get-CimInstance -ClassName Win32_ShadowCopy -Filter \"ID = '" + id + "'\"; " +
		"if ($null -ne $copy) { Remove-CimInstance -InputObject $copy }"
	if _, err := windowsPowerShell(ctx, script); err != nil {
		return fmt.Errorf("owned VSS cleanup failed: %w", err)
	}
	return os.Remove(file)
}

func (a agent) createShadow(ctx context.Context) (shadow, error) {
	var copy shadow
	journal := strings.ReplaceAll(filepath.Join(a.cfg.Root, "vss-owned.id"), "'", "''")
	script := "$r = Invoke-CimMethod -ClassName Win32_ShadowCopy -MethodName Create -Arguments " +
		"@{ Volume = 'E:\\'; Context = 'ClientAccessible' }; " +
		"if ($r.ReturnValue -ne 0) { throw ('VSS create status ' + $r.ReturnValue) }; " +
		"[IO.File]::WriteAllText('" + journal + "', $r.ShadowID); " +
		"$copy = Get-CimInstance -ClassName Win32_ShadowCopy -Filter (\"ID = '\" + $r.ShadowID + \"'\"); " +
		"@{ ID = $copy.ID; Device = $copy.DeviceObject } | ConvertTo-Json -Compress"
	out, err := windowsPowerShell(ctx, script)
	if err != nil {
		return copy, fmt.Errorf("VSS create failed: %w", err)
	}
	if err := json.Unmarshal(out, &copy); err != nil || !shadowID.MatchString(copy.ID) || !shadowDevice.MatchString(copy.Device) {
		return copy, errors.New("VSS did not return an accessible volume/device")
	}
	return copy, nil
}

type worldLease struct {
	node, dir string
}

func (l worldLease) publish(filename, contents string) error {
	tmp, err := os.CreateTemp(l.dir, "new-request-")
	if err != nil {
		return err
	}
	defer os.Remove(tmp.Name())
	_, writeErr := fmt.Fprintln(tmp, contents)
	if err := errors.Join(writeErr, tmp.Close()); err != nil {
		return err
	}
	return os.Rename(tmp.Name(), filepath.Join(l.dir, filename))
}

func (l worldLease) request() string { return filepath.Join(l.dir, "request") }

func (l worldLease) clearExpired() error {
	data, err := os.ReadFile(l.request())
	if !errors.Is(err, os.ErrNotExist) {
		_, cutoff, ok := strings.Cut(strings.TrimSpace(string(data)), " ")
		millis, parseErr := strconv.ParseInt(cutoff, 10, 64)
		if err != nil || !ok || parseErr != nil || time.Now().UnixMilli() < millis {
			return fmt.Errorf("%s has a pending or invalid world lease", l.node)
		}
		if err := os.Remove(l.request()); err != nil {
			return err
		}
	}
	err = os.Remove(filepath.Join(l.dir, "release"))
	if errors.Is(err, os.ErrNotExist) {
		return nil
	}
	return err
}

func (l worldLease) wait(ctx context.Context, id, want string) error {
	ticker := time.NewTicker(25 * time.Millisecond)
	defer ticker.Stop()
	for {
		raw, err := os.ReadFile(filepath.Join(l.dir, "reply"))
		if err == nil {
			key, state, ok := strings.Cut(strings.TrimSpace(string(raw)), " ")
			if ok && key == id {
				switch state {
				case want:
					return nil
				case "FAILED", "EXPIRED":
					return fmt.Errorf("%s world lease %s", l.node, strings.ToLower(state))
				}
			}
		} else if !errors.Is(err, os.ErrNotExist) {
			return err
		}
		select {
		case <-ctx.Done():
			return fmt.Errorf("%s missed %s ACK: %w", l.node, want, ctx.Err())
		case <-ticker.C:
		}
	}
}

func (a agent) backupWorld(ctx context.Context, r *result) (err error) {
	if !a.cfg.World {
		return errors.New("isolated world capture is disabled")
	}
	var leases []worldLease
	var sources []archiveFile
	var estimate int64
	for _, node := range []string{"amiya", "odyssey", "mek"} {
		path, err := levelDirectory(a.cfg.Nodes[node])
		if err != nil {
			return fmt.Errorf("%s world: %w", node, err)
		}
		if !strings.EqualFold(filepath.VolumeName(path), "E:") {
			return fmt.Errorf("%s world must be on E:", node)
		}
		for _, suffix := range []string{"", "_nether", "_the_end"} {
			dir := path + suffix
			if _, err := os.Stat(dir); suffix != "" && errors.Is(err, os.ErrNotExist) {
				continue
			}
			real, err := filepath.EvalSymlinks(dir)
			if err != nil || real != filepath.Clean(dir) {
				return fmt.Errorf("%s has an unavailable or redirected dimension", node)
			}
			n, err := directoryBytes(dir)
			if err != nil || n <= 0 || n > 180*gib {
				return fmt.Errorf("%s has an unavailable or oversized world", node)
			}
			estimate += n
			sources = append(sources, archiveFile{node + suffix, dir})
			if node == "mek" {
				file, err := os.OpenFile(filepath.Join(dir, "session.lock"), os.O_RDWR, 0)
				if err != nil {
					return errors.New("cannot prove MEK is offline")
				}
				defer file.Close()
				if err := lockFile(file); err != nil {
					return errors.New("MEK session lock is held")
				}
			}
		}
		if node != "mek" {
			dir := filepath.Join(a.cfg.Root, "world-control", node)
			if real, err := filepath.EvalSymlinks(dir); err != nil || real != filepath.Clean(dir) {
				return fmt.Errorf("Core lease directory for %s is unavailable or redirected", node)
			}
			leases = append(leases, worldLease{node, dir})
		}
	}
	r.FreeBytes, r.UsedBytes, err = a.admit(estimate+64*mib, 15*gib)
	if err != nil {
		return err
	}

	n, err := a.captureWorlds(ctx, r, leases, sources, estimate+64*mib)
	if err == nil {
		r.Metrics = map[string]int64{"freezeMs": n.Milliseconds()}
	}
	return err
}

func (a agent) captureWorlds(ctx context.Context, r *result, leases []worldLease, sources []archiveFile, estimate int64) (elapsed time.Duration, err error) {
	view := filepath.Join(a.cfg.Root, "vss-view")
	if info, err := os.Lstat(view); err == nil {
		if info.Mode()&os.ModeSymlink == 0 {
			return 0, errors.New("VSS view path is not an owned symbolic link")
		}
		target, err := os.Readlink(view)
		if err != nil || !shadowDevice.MatchString(strings.TrimRight(target, "\\")) {
			return 0, errors.New("VSS view path is redirected")
		}
		if err := os.Remove(view); err != nil {
			return 0, err
		}
	} else if !errors.Is(err, os.ErrNotExist) {
		return 0, err
	}
	if err := a.releaseShadow(); err != nil {
		return 0, err
	}
	defer func() { err = errors.Join(err, a.releaseShadow()) }()

	start := time.Now()
	deadline := start.Add(15 * time.Second)
	leaseCtx, cancel := context.WithDeadline(ctx, deadline)
	defer cancel()
	for _, l := range leases {
		if err := l.clearExpired(); err != nil {
			return 0, err
		}
		if err := l.publish("request", fmt.Sprintf("%s %d", r.ID, deadline.UnixMilli())); err != nil {
			return 0, err
		}
		defer os.Remove(filepath.Join(l.dir, "release"))
		defer os.Remove(l.request())
	}
	for _, l := range leases {
		if err := l.wait(leaseCtx, r.ID, "FROZEN"); err != nil {
			return 0, err
		}
	}
	// Let the VSS helper journal a late shadow so it can be cleaned up.
	// The explicit deadline below prevents it from becoming a valid backup.
	vssCtx, stop := context.WithTimeout(ctx, 45*time.Second)
	copy, err := a.createShadow(vssCtx)
	stop()
	if err != nil {
		return 0, err
	}
	if leaseCtx.Err() != nil {
		return 0, errors.New("VSS returned outside the Core lease")
	}
	elapsed = time.Since(start)
	for _, l := range leases {
		if err := l.publish("release", r.ID); err != nil {
			return elapsed, err
		}
	}
	for _, l := range leases {
		if err := l.wait(leaseCtx, r.ID, "RELEASED"); err != nil {
			return elapsed, err
		}
	}
	if leaseCtx.Err() != nil {
		return elapsed, errors.New("world lease expired before verified release")
	}
	elapsed = time.Since(start)
	for _, l := range leases {
		if err := os.Remove(l.request()); err != nil {
			return elapsed, err
		}
	}
	if err := os.Symlink(copy.Device+"\\", view); err != nil {
		return elapsed, fmt.Errorf("cannot expose owned VSS: %w", err)
	}
	defer func() { err = errors.Join(err, os.Remove(view)) }()
	r.Worlds = make(map[string]*snapshot)
	for _, source := range sources {
		rel := strings.TrimLeft(strings.TrimPrefix(source.path, filepath.VolumeName(source.path)), "\\/")
		path := filepath.Join(view, rel)
		saved, err := a.archive(ctx, *r, path, "", estimate, nil)
		if err != nil {
			r.Worlds = nil
			return elapsed, fmt.Errorf("archive %s: %w", source.name, err)
		}
		r.Worlds[source.name] = saved
	}
	return elapsed, nil
}
