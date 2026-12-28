//go:build integration

package httpapi

import (
	"bytes"
	"context"
	"encoding/json"
	"github.com/xiwanzi/DeuteriumAPP/backend-next/internal/config"
	"github.com/xiwanzi/DeuteriumAPP/backend-next/internal/store"
	"net/http"
	"strings"
	"sync"
	"testing"
)

func TestVehicleFleetPermissionsAuditAndReplay(t *testing.T) {
	f := newSocialFixtureV2(t)
	nodeToken := store.ID("vehicle-test-") + store.ID("local-")
	f.app.Config.Nodes = []config.Node{{ID: "race", VehicleTokenSHA256: store.Digest([]byte(nodeToken))}}
	const world = "f5b0e8c1-32db-4c52-89fe-ab7deef27f60"
	const id = "a1700000-1212-4242-8aee-000000000001"
	const req = "a1700000-1212-4242-8aee-000000000002"
	const base = "/api/v1/admin/vehicles"
	const path = base + "/race/" + world + "/" + id
	const version = "f0000000-aaaa-4e56-8ca0-000000000008"
	if err := f.store.Grant(context.Background(), f.users["Alice"].ID, "platform.admin"); err != nil {
		t.Fatal(err)
	}
	f.request(t, "Bob", "GET", base, nil, 403)
	f.request(t, "", "GET", base, nil, 401)
	exchange := func(token string, in store.VehicleExchange, want int) []any {
		t.Helper()
		data, _ := json.Marshal(in)
		r, _ := http.NewRequest("POST", f.http.URL+"/bridge/v1/vehicles/exchange", bytes.NewReader(data))
		r.Header.Set("Content-Type", "application/json")
		r.Header.Set("Authorization", "Bearer "+token)
		r.Header.Set("X-Deuterium-Node-ID", "race")
		res, e := f.http.Client().Do(r)
		if e != nil {
			t.Fatal(e)
		}
		defer res.Body.Close()
		var out map[string]any
		if e = json.NewDecoder(res.Body).Decode(&out); e != nil {
			t.Fatal(e)
		}
		if res.StatusCode != want {
			t.Fatalf("exchange %d %v", res.StatusCode, out)
		}
		if want != 200 {
			return nil
		}
		return socialDataV2(out)["jobs"].([]any)
	}
	catalog := strings.Repeat("a", 64)
	car := store.Vehicle{ID: id, Version: version, Owner: f.users["Bob"].ServerUUID, Player: "XIWANZI", Plate: "京A·66888", Model: "bmw_m4_g82:m4", Label: "宝马 M4", State: "parked", Dimension: "minecraft:overworld", X: 11, Y: 73, Z: -17, Catalog: catalog, Health: 100}
	in := store.VehicleExchange{World: world, Cars: []store.Vehicle{car}, Catalogs: []store.VehicleCatalog{{ID: catalog, Controls: []store.VehicleControl{{Key: "topSpeed", Label: "最高车速", Min: 5, Max: 600, Base: 290, Step: 1}}}}}
	exchange("incorrect", in, 401)
	exchange(nodeToken, in, 200)
	for _, term := range []string{"xiwan", "京a66888", "宝马", "m4", car.Owner} {
		items := socialDataV2(f.request(t, "Alice", "GET", base+"?q="+term, nil, 200))["items"].([]any)
		if len(items) != 1 || items[0].(map[string]any)["id"] != id {
			t.Fatal("search", term)
		}
	}
	f.request(t, "Bob", "GET", path, nil, 403)
	f.request(t, "Alice", "GET", path, nil, 200)
	op := store.VehicleOperation{ID: req, Version: version, Action: "tune", Reason: "同场竞速", Changes: map[string]float64{"topSpeed": 999}}
	f.request(t, "Bob", "POST", path+"/operations", op, 403)
	f.request(t, "Alice", "POST", path+"/operations", op, 400)
	op.Changes["topSpeed"] = 205
	f.request(t, "Alice", "POST", path+"/operations", op, 200)
	f.request(t, "Alice", "POST", path+"/operations", op, 200)
	op.Changes["topSpeed"] = 201
	f.request(t, "Alice", "POST", path+"/operations", op, 409)
	empty := store.VehicleExchange{World: world}
	jobs := exchange(nodeToken, empty, 200)
	if len(jobs) != 1 || jobs[0].(map[string]any)["owner"] != car.Owner || len(exchange(nodeToken, empty, 200)) != 0 {
		t.Fatal("duplicate/incorrect delivery")
	}
	other := store.VehicleOperation{ID: "a1700000-1212-4242-8aee-000000000003", Version: version, Action: "key", Reason: "失物补发"}
	f.request(t, "Alice", "POST", path+"/operations", other, 409)
	ack := store.VehicleExchange{World: world, Receipts: []store.VehicleReceipt{{ID: req, OK: true, Message: "完成"}}}
	exchange(nodeToken, ack, 200)
	exchange(nodeToken, ack, 200)
	result := socialDataV2(f.request(t, "Alice", "GET", path, nil, 200))["item"].(map[string]any)
	logs := result["history"].([]any)
	if len(logs) != 1 || logs[0].(map[string]any)["stage"] != "DONE" || result["pending"] != "" {
		t.Fatal(result)
	}
	car.State = "unloaded"
	in.Cars = []store.Vehicle{car}
	exchange(nodeToken, in, 200)
	wait := store.VehicleOperation{ID: "261f4255-05b9-4d5b-bb62-97a3a94a0008", Version: version, Action: "pack", Reason: "预约收车"}
	if socialDataV2(f.request(t, "Alice", "POST", path+"/operations", wait, 200))["stage"] != "WAIT_LOAD" {
		t.Fatal("not deferred")
	}
	if len(exchange(nodeToken, empty, 200)) != 0 {
		t.Fatal("loaded a chunk")
	}
	f.request(t, "Alice", "POST", path+"/review/"+wait.ID, map[string]string{"reason": "撤销预约"}, 200)
	wait.ID = "261f4255-05b9-4d5b-bb62-97a3a94a0009"
	f.request(t, "Alice", "POST", path+"/operations", wait, 200)
	car.State = "parked"
	car.Version = "261f4255-05b9-4d5b-bb62-97a3a94a0010"
	in.Cars = []store.Vehicle{car}
	load := exchange(nodeToken, in, 200)
	if len(load) != 1 || load[0].(map[string]any)["version"] != car.Version || load[0].(map[string]any)["owner"] != car.Owner {
		t.Fatal(load)
	}
	f.request(t, "Alice", "POST", path+"/review/"+wait.ID, map[string]string{"reason": "禁止提前核验"}, 409)
	if _, e := f.store.DB.Exec("UPDATE vehicle_activity SET changed_ms=changed_ms-91000 WHERE request_id=?", wait.ID); e != nil {
		t.Fatal(e)
	}
	f.request(t, "Alice", "POST", path+"/review/"+wait.ID, map[string]string{"reason": "已核对"}, 200)
	car.Version = version
	in.Cars = []store.Vehicle{car}
	exchange(nodeToken, in, 200)
	other.Version = id
	f.request(t, "Alice", "POST", path+"/operations", other, 409)
	other.Version = version
	var wg sync.WaitGroup
	codes := make(chan int, 2)
	for _, v := range []string{other.ID, "a1700000-1212-4242-8aee-000000000004"} {
		wg.Add(1)
		go func(rid string) {
			defer wg.Done()
			x := other
			x.ID = rid
			code, _, _ := f.call("Alice", "POST", path+"/operations", x)
			codes <- code
		}(v)
	}
	wg.Wait()
	close(codes)
	got := map[int]int{}
	for code := range codes {
		got[code]++
	}
	if got[200] != 1 || got[409] != 1 {
		t.Fatal(got)
	}
}
