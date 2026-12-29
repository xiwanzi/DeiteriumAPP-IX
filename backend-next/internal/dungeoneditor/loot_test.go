package dungeoneditor

import (
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestLootProxyPreservesEditsAndProtectsAuthority(t *testing.T) {
	version := strings.Repeat("a", 64)
	edit := `{"version":"` + version + `","inherit":false,"rule":{"scope":{"template":"example","difficulty":"中等","post":"one","box":"alpha","point":""},"mode":"MERGE","entries":[]}}`
	calls := 0
	status := http.StatusOK
	upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, req *http.Request) {
		calls++
		if req.URL.Path != authorityPrefix+"/dungeons/example/loot" || req.Header.Get("Authorization") != "Bearer local-test" {
			t.Errorf("authority request %s", req.URL.Path)
		}
		data, _ := io.ReadAll(req.Body)
		if req.Method == http.MethodPut && string(data) != edit {
			t.Error("the request changed")
		}
		w.WriteHeader(status)
		_, _ = w.Write([]byte(`{"tiers":[]}`))
	}))
	defer upstream.Close()
	client, err := NewAuthorityClient(upstream.URL, "local-test", upstream.Client())
	if err != nil {
		t.Fatal(err)
	}
	mux := http.NewServeMux()
	runtime := &Runtime{Authority: client}
	runtime.Register(mux, func(w http.ResponseWriter, r *http.Request) (string, bool) {
		if r.Header.Get("X-Admin") == "" {
			w.WriteHeader(403)
			return "", false
		}
		return "admin", true
	})
	check := func(method, body, admin string, want int) {
		t.Helper()
		req := httptest.NewRequest(method, "/api/v1/admin/dungeon-editor/dungeons/example/loot", strings.NewReader(body))
		req.Header.Set("X-Admin", admin)
		result := httptest.NewRecorder()
		mux.ServeHTTP(result, req)
		if result.Code != want || result.Header().Get("Cache-Control") != "no-store" {
			t.Fatalf("status %d: %s", result.Code, result.Body)
		}
	}
	check("GET", "", "", 403)
	check("PUT", edit, "", 403)
	check("PUT", strings.Replace(edit, "example", "other", 1), "yes", 400)
	check("PUT", "{}", "yes", 400)
	check("PUT", strings.Repeat("x", 65537), "yes", 413)
	if calls != 0 {
		t.Fatal("unvalidated request reached server")
	}
	check("GET", "", "yes", 200)
	check("PUT", edit, "yes", 200)
	status = 409
	check("PUT", edit, "yes", 409)
	status = 400
	check("PUT", edit, "yes", 400)
	if calls != 4 {
		t.Fatalf("unexpected retries %d", calls)
	}
}
