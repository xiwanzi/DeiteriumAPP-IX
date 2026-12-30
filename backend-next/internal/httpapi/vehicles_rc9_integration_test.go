//go:build integration

package httpapi

import (
	"context"
	"github.com/xiwanzi/DeuteriumAPP/backend-next/internal/config"
	"github.com/xiwanzi/DeuteriumAPP/backend-next/internal/store"
	"os"
	"testing"
	"time"
)

func TestFleetRetirementAndCustody(t *testing.T) {
	f := newSocialFixtureV2(t)
	ctx := context.Background()
	if err := f.store.Grant(ctx, f.users["Alice"].ID, "platform.admin"); err != nil {
		t.Fatal(err)
	}
	const world = "f5b0e8c1-32db-4c52-89fe-ab7deef27f60"
	const id = "a1700000-1212-4242-8aee-000000000001"
	const version = "f0000000-aaaa-4e56-8ca0-000000000008"
	const req = "a1700000-1212-4242-8aee-000000000002"
	const retired = "a1700000-1212-4242-8aee-000000000003"
	const base = "/api/v1/admin/vehicles"
	const path = base + "/race/" + world + "/" + id
	v := store.Vehicle{ID: id, Version: version, Player: "Builder", Plate: "京A·66888", Model: "bmw_m4_g82:m4", Label: "M4", State: "unloaded"}
	x := func(in store.VehicleExchange, want int) {
		t.Helper()
		in.World = world
		jobs, err := f.store.ExchangeVehicles(ctx, "race", in)
		if want < 0 {
			if err == nil {
				t.Fatal("expected rejection")
			}
			return
		}
		if err != nil || len(jobs) != want {
			t.Fatal(err, len(jobs))
		}
	}
	post := func(op store.VehicleOperation, status int) {
		t.Helper()
		f.request(t, "Alice", "POST", path+"/operations", op, status)
	}
	list := func(state string, n int) {
		t.Helper()
		a := socialDataV2(f.request(t, "Alice", "GET", base+"?state="+state, nil, 200))["items"].([]any)
		if len(a) != n {
			t.Fatal(state, len(a))
		}
	}
	live := store.VehicleExchange{Cars: []store.Vehicle{v}}
	x(live, 0)
	f.request(t, "Bob", "GET", path+"/location", nil, 403)
	location := socialDataV2(f.request(t, "Alice", "GET", path+"/location", nil, 200))["item"].(map[string]any)
	if location["state"] != "unloaded" || location["id"] != id || location["history"] != nil || location["controls"] != nil {
		t.Fatal(location)
	}
	list("review", 1)
	list("unowned", 1)
	op := store.VehicleOperation{ID: req, Action: "archive", Version: version, Reason: "已核验销毁日志和存档"}
	post(op, 400)
	op.Verified = true
	op.ConfirmPlate = "错误车牌"
	post(op, 409)
	op.ConfirmPlate = v.Plate
	f.request(t, "Bob", "POST", path+"/operations", op, 403)
	post(op, 200)
	post(op, 200)
	x(live, 1)
	x(live, 0)
	old := v
	old.Version = retired
	old.State = "retired"
	ending := store.VehicleExchange{Cars: []store.Vehicle{old}, Receipts: []store.VehicleReceipt{{ID: req, OK: true, Message: "已注销"}}}
	x(ending, -1)
	ending.Events = []store.VehicleEvent{{ID: retired, Vehicle: id, Actor: "Lab", Kind: "retired", Note: "已核销", At: time.Now().UnixMilli()}}
	x(ending, 0)
	x(ending, 0)
	x(live, 0)
	list("", 0)
	list("unowned", 0)
	list("review", 0)
	list("retired", 1)
	detail, err := f.store.VehicleDetail(ctx, "race", world, id, 0)
	if err != nil || detail.State != "retired" || detail.Version != retired || len(detail.History) != 2 || detail.Pending != "" {
		t.Fatal("old data or duplicate receipt", detail, err)
	}
	op.ID = "f0000000-aaaa-4e56-8ca0-000000000009"
	op.Version = retired
	post(op, 409)
	v.State = "parked"
	v.Owner = f.users["Bob"].ServerUUID
	v.ID = "a1700000-1212-4242-8aee-000000000011"
	second := base + "/race/" + world + "/" + v.ID + "/operations"
	x(store.VehicleExchange{Cars: []store.Vehicle{old, v}, Events: ending.Events}, 0)
	list("", 1)
	op.Version = version
	op.Verified = false
	op.Action = "remove"
	f.request(t, "Alice", "POST", second, op, 409)
	op.Action = "transfer"
	op.Recipient = v.Owner
	f.request(t, "Alice", "POST", second, op, 409)
	op.Recipient = f.users["Carol"].ServerUUID
	f.request(t, "Alice", "POST", second, op, 200)
	x(store.VehicleExchange{}, 1)
	v.ID = "a1700000-1212-4242-8aee-000000000012"
	third := base + "/race/" + world + "/" + v.ID + "/operations"
	v.State = "stored"
	x(store.VehicleExchange{Cars: []store.Vehicle{v}}, 0)
	op = store.VehicleOperation{ID: "a1700000-1212-4242-8aee-000000000013", Version: version, Action: "dispose", Reason: "经车主核验，已完成资产回收", ConfirmPlate: v.Plate}
	f.request(t, "Alice", "POST", third, op, 400)
	op.ConfirmOwner = f.users["Carol"].ServerUUID
	op.Verified = true
	f.request(t, "Alice", "POST", third, op, 409)
	op.ConfirmOwner = v.Owner
	f.request(t, "Bob", "POST", third, op, 403)
	for _, forbidden := range []string{"unloaded", "busy", "missing"} {
		v.State = forbidden
		x(store.VehicleExchange{Cars: []store.Vehicle{v}}, 0)
		f.request(t, "Alice", "POST", third, op, 409)
	}
	v.State = "stored"
	x(store.VehicleExchange{Cars: []store.Vehicle{v}}, 0)
	f.request(t, "Alice", "POST", third, op, 200)
	f.request(t, "Alice", "POST", third, op, 200)
	x(store.VehicleExchange{}, 1)
	x(store.VehicleExchange{}, 0)
	v.ID = "a1700000-1212-4242-8aee-000000000022"
	fourth := base + "/race/" + world + "/" + v.ID + "/operations"
	op = store.VehicleOperation{ID: "a1700000-1212-4242-8aee-000000000023", Version: version, Action: "retire_stored", Reason: "核对无主入库车", ConfirmPlate: v.Plate, Verified: true}
	x(store.VehicleExchange{Cars: []store.Vehicle{v}}, 0)
	f.request(t, "Alice", "POST", fourth, op, 409)
	v.Owner = ""
	for _, state := range []string{"parked", "busy", "unloaded", "missing"} {
		v.State = state
		x(store.VehicleExchange{Cars: []store.Vehicle{v}}, 0)
		f.request(t, "Alice", "POST", fourth, op, 409)
	}
	v.State = "stored"
	x(store.VehicleExchange{Cars: []store.Vehicle{v}}, 0)
	op.Verified = false
	f.request(t, "Alice", "POST", fourth, op, 400)
	op.Verified = true
	op.ConfirmPlate = "错误车牌"
	f.request(t, "Alice", "POST", fourth, op, 409)
	op.ConfirmPlate = v.Plate
	f.request(t, "Bob", "POST", fourth, op, 403)
	f.request(t, "Alice", "POST", fourth, op, 200)
	f.request(t, "Alice", "POST", fourth, op, 200)
	x(store.VehicleExchange{}, 1)
	x(store.VehicleExchange{}, 0)
}

func TestIX9GameLink(t *testing.T) {
	endpoint := os.Getenv("IX9_BRIDGE_LAB")
	if endpoint == "" {
		t.Skip("requires the isolated NeoForge bridge9 probe")
	}
	token := os.Getenv("DEUTERIUM_VEHICLE_TOKEN")
	if len(token) < 32 {
		t.Fatal("temporary credential missing")
	}
	f := newSocialFixtureV2(t)
	f.app.Config.Nodes = []config.Node{{ID: "race", VehicleTokenSHA256: store.Digest([]byte(token))}}
	if e := f.store.Grant(context.Background(), f.users["Alice"].ID, "platform.admin"); e != nil {
		t.Fatal(e)
	}
	if e := os.WriteFile(endpoint, []byte(f.http.URL+"/bridge/v1/vehicles/exchange"), 0600); e != nil {
		t.Fatal(e)
	}
	defer os.Remove(endpoint)
	queued := false
	disposing := false
	deadline := time.Now().Add(110 * time.Second)
	for time.Now().Before(deadline) {
		time.Sleep(250 * time.Millisecond)
		current, e := f.store.Vehicles(context.Background(), "", "", 0)
		if e != nil {
			t.Fatal(e)
		}
		old, e := f.store.Vehicles(context.Background(), "", "retired", 0)
		if e != nil {
			t.Fatal(e)
		}
		if !queued && len(current) == 3 && len(old) == 1 {
			valid := true
			for _, r := range current {
				if (r.Owner == "" && r.State != "stored") || (r.Owner != "" && r.State != "parked") {
					valid = false
				}
			}
			if !valid {
				continue
			}
			for _, item := range current {
				op := store.VehicleOperation{Version: item.Version, Reason: "本机桥接联调"}
				if item.Owner == "" {
					op.Action = "retire_stored"
					op.Verified = true
					if item.State != "stored" {
						t.Fatal("unowned not stored:", item.State)
					}
					op.ConfirmPlate = item.Plate
					op.ID = "ac110000-1212-4242-8aee-000000000001"
				} else {
					op.Action = "pack"
					op.ID = "ac110000-1212-4242-8aee-000000000002"
					if item.X > 8 {
						op.ID = "ac110000-1212-4242-8aee-000000000003"
					}
				}
				f.request(t, "Alice", "POST", "/api/v1/admin/vehicles/race/"+item.World+"/"+item.ID+"/operations", op, 200)
			}
			t.Log("automatic archive received, requesting remote pack and removal")
			queued = true
		}
		if queued && !disposing && len(current) == 2 && len(old) == 2 && current[0].State == "stored" && current[1].State == "stored" && current[0].Pending == "" && current[1].Pending == "" {
			for _, item := range current {
				op := store.VehicleOperation{Version: item.Version, Action: "dispose", Reason: "清空确认路径及带货拒绝测试", Verified: true, ConfirmPlate: item.Plate, ConfirmOwner: item.Owner, ID: "ac110000-1212-4242-8aee-000000000004"}
				if item.X > 8 {
					op.ID = "ac110000-1212-4242-8aee-000000000005"
				}
				f.request(t, "Alice", "POST", "/api/v1/admin/vehicles/race/"+item.World+"/"+item.ID+"/operations", op, 200)
			}
			t.Log("verified two remote packs, checking empty vs loaded garage snapshots")
			disposing = true
		}
		if disposing && len(current) == 1 && len(old) == 3 && current[0].State == "stored" && current[0].Pending == "" {
			count, rejected := 0, 0
			for _, v := range append(current, old...) {
				d, e := f.store.VehicleDetail(context.Background(), v.Node, v.World, v.ID, 0)
				if e != nil {
					t.Fatal(e)
				}
				for _, entry := range d.History {
					if entry.Stage == "FAILED" && entry.Kind == "dispose" && v.ID == current[0].ID {
						rejected++
					}
					if entry.Stage == "DONE" {
						count++
					}
				}
			}
			if count != 4 || rejected != 1 {
				continue
			}
			t.Log("four DONE receipts, one expected refusal, protected cargo and three archived vehicles")
			if e := os.WriteFile(endpoint+".success", []byte("OK"), 0600); e != nil {
				t.Fatal(e)
			}
			for time.Now().Before(deadline) {
				if _, err := os.Stat(endpoint + ".drained"); err == nil {
					t.Log("game acknowledges empty outbox and released plates")
					return
				}
				time.Sleep(100 * time.Millisecond)
			}
			t.Fatal("game did not acknowledge the final reply")
		}
	}
	t.Fatal("missing game result")
}
