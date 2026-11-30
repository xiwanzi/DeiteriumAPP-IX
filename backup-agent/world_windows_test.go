package main

import (
	"context"
	"os"
	"testing"
	"time"
)

func TestWorldLeaseRejectsStaleReplyAndEarlyExpiry(t *testing.T) {
	l := worldLease{"amiya", t.TempDir()}
	if err := l.publish("reply", "world-b_20261129_040000 FROZEN"); err != nil {
		t.Fatal(err)
	}
	ctx, cancel := context.WithTimeout(t.Context(), 60*time.Millisecond)
	defer cancel()
	const request = "world-b_20261130_040000"
	if err := l.wait(ctx, request, "FROZEN"); err == nil {
		t.Fatal("accepted a held-over ACK from a different run")
	}
	if err := os.Remove(l.dir + "/reply"); err != nil {
		t.Fatal(err)
	}
	if err := l.publish("reply", request+" EXPIRED"); err != nil {
		t.Fatal(err)
	}
	if err := l.wait(t.Context(), request, "RELEASED"); err == nil {
		t.Fatal("accepted a watchdog timeout as an explicit release")
	}
}
