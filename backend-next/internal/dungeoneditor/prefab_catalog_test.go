package dungeoneditor

import (
	"context"
	"net/http"
	"net/http/httptest"
	"testing"
)

func TestPrefabCatalogUsesAuthenticatedGameAuthority(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, req *http.Request) {
		if req.URL.Path != authorityPrefix+"/catalog/prefabs" || req.Header.Get("Authorization") != "Bearer local-test" {
			t.Errorf("unexpected authority request %s", req.URL.Path)
		}
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte("{\"definitions\":{}}"))
	}))
	defer server.Close()
	client, err := NewAuthorityClient(server.URL, "local-test", server.Client())
	if err != nil {
		t.Fatal(err)
	}
	body, err := client.Catalog(context.Background(), http.MethodGet, "prefabs", nil, nil)
	if err != nil || string(body) != "{\"definitions\":{}}" {
		t.Fatalf("prefabs: %s %v", body, err)
	}
}
