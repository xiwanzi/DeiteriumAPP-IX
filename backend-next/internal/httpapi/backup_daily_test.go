package httpapi

import (
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"testing"
	"time"
)

func TestDailyMailbox(t *testing.T) {
	d := t.TempDir()
	first := dailyRequest{ID: "job_01", Action: "full"}
	if err := writeDailyRequest(d, first); err != nil {
		t.Fatal(err)
	}
	if err := writeDailyRequest(d, dailyRequest{ID: "job_02", Action: "disable"}); !errors.Is(err, os.ErrExist) {
		t.Fatal("silently replaced outstanding request")
	}
	var saved dailyRequest
	if err := dailyRead(d, "request", &saved); err != nil || saved != first {
		t.Fatal("bad request", err)
	}
	if !errors.Is(writeDailyRequest("", first), os.ErrNotExist) {
		t.Fatal("disabled state")
	}
}
func TestDailyGuardExpires(t *testing.T) {
	d := t.TempDir()
	for _, c := range []struct {
		delta  int64
		active bool
	}{{1020, true}, {-1, false}, {30000, false}} {
		b, _ := json.Marshal(map[string]any{"id": "safe-batch", "until": time.Now().Unix() + c.delta})
		if err := os.WriteFile(filepath.Join(d, "gate.json"), b, 0600); err != nil {
			t.Fatal(err)
		}
		if (activeGate(d) != "") != c.active {
			t.Fatal(c)
		}
	}
	for _, path := range []string{"/bridge/v1/admission/check", "/api/v1/store/orders", "/api/v1/supply/draw", "/bridge/v1/supply/deliveries/claim", "/bridge/v1/supply/deliveries/begin", "/bridge/v1/shop/quota/spend", "/api/v1/admin/backups/players/restore"} {
		if !offlineForSave(path, "POST") || offlineForSave(path, "GET") {
			t.Fatal(path)
		}
	}
	for _, path := range []string{"/bridge/v1/supply/deliveries/finish", "/bridge/v1/supply/reveal-complete", "/bridge/v1/shop/monthly/ack"} {
		if offlineForSave(path, "POST") {
			t.Fatal("pending receipts must drain", path)
		}
	}
	if offlineForSave("/api/v1/admin/backups/daily", "POST") {
		t.Fatal("disabled recovery")
	}
}
