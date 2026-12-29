package dungeoneditor

import (
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestEncounterAndLootTablesStayOnTheAuthenticatedMap(t *testing.T) {
	version := strings.Repeat("3", 64)
	prefix := `{"template":"test","version":"` + version + `",`
	scene := prefix + `"revision":7,"scenario":{"waves":[[{"enemy":"cha_soldier","count":2,"fire":{"accuracy":0.45}}]]}}`
	base := prefix + `"base":{"boxes":8}}`
	expected := ""
	calls, status := 0, 200
	dest := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		calls++
		if r.Header.Get("Authorization") != "Bearer test-only" || r.URL.Path != authorityPrefix+authorityDungeonPath("test")+expected {
			t.Errorf("unexpected authority request %s", r.URL.Path)
		}
		data, _ := io.ReadAll(r.Body)
		if r.Method == http.MethodPut && (expected == "/encounters" && string(data) != scene || expected == "/loot/base" && string(data) != base) {
			t.Error("wrong request")
		}
		w.WriteHeader(status)
		if status == 400 {
			_, _ = w.Write([]byte(`{"message":"出生点容量不足"}`))
			return
		}
		_, _ = w.Write([]byte(`{"ok":true}`))
	}))
	defer dest.Close()
	client, err := NewAuthorityClient(dest.URL, "test-only", dest.Client())
	if err != nil {
		t.Fatal(err)
	}
	mux := http.NewServeMux()
	(&Runtime{Authority: client}).Register(mux, func(w http.ResponseWriter, r *http.Request) (string, bool) {
		if r.Header.Get("X-Admin") == "" {
			w.WriteHeader(403)
			return "", false
		}
		return "operator", true
	})
	check := func(route, method, data string, admin bool, want int) {
		expected = route
		req := httptest.NewRequest(method, "/api/v1/admin/dungeon-editor/dungeons/test"+route, strings.NewReader(data))
		if admin {
			req.Header.Set("X-Admin", "1")
		}
		result := httptest.NewRecorder()
		mux.ServeHTTP(result, req)
		if result.Code != want || result.Header().Get("Cache-Control") != "no-store" {
			t.Errorf("%s %s => %d (%s)", method, route, result.Code, result.Body.String())
		}
		if status == 400 && !strings.Contains(result.Body.String(), "出生点容量不足") {
			t.Errorf("lost useful validation error: %s", result.Body.String())
		}
	}
	check("/encounters", "GET", "", false, 403)
	check("/encounters", "PUT", scene, false, 403)
	check("/loot/base", "PUT", base, false, 403)
	check("/encounters", "PUT", strings.Replace(scene, `"test"`, `"other"`, 1), true, 400)
	check("/encounters", "PUT", base, true, 400)
	check("/loot/base", "PUT", scene, true, 400)
	check("/encounters", "PUT", strings.Repeat("a", 524289), true, 413)
	if calls != 0 {
		t.Fatal("invalid request reached the authority")
	}
	check("/encounters", "GET", "", true, 200)
	check("/encounters", "PUT", scene, true, 200)
	check("/loot/base", "PUT", base, true, 200)
	status = 409
	check("/encounters", "PUT", scene, true, 409)
	status = 400
	check("/encounters", "PUT", scene, true, 400)
	if calls != 5 {
		t.Fatalf("request repeated, got %d calls", calls)
	}
}
