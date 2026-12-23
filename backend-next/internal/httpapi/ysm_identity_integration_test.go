//go:build integration

package httpapi

import (
	"context"
	"encoding/json"
	"net/http"
	"strings"
	"testing"

	"github.com/xiwanzi/DeuteriumAPP/backend-next/internal/identity"
	"github.com/xiwanzi/DeuteriumAPP/backend-next/internal/store"
)

func ysmLookup(t *testing.T, f *socialFixtureV2) func(string, string, int) map[string]any {
	t.Helper()
	return func(uuid, token string, want int) map[string]any {
		t.Helper()
		req, _ := http.NewRequest("GET", f.http.URL+"/internal/v1/ysm/identities/"+uuid, nil)
		req.Header.Set("Authorization", "Bearer "+token)
		response, err := f.http.Client().Do(req)
		if err != nil {
			t.Fatal(err)
		}
		defer response.Body.Close()
		if response.StatusCode != want {
			t.Fatalf("identity status %d want %d", response.StatusCode, want)
		}
		var body map[string]any
		if err = json.NewDecoder(response.Body).Decode(&body); err != nil {
			t.Fatal(err)
		}
		return body
	}
}

// The only external calls replaced here are profile resolution and mail delivery.
// Both registration steps use the same HTTP handlers as the public website.
func registerYSMProfile(t *testing.T, f *socialFixtureV2, name, profile string) {
	t.Helper()
	f.app.AdmissionResolver = func(_ context.Context, requested string) (store.AdmissionProfile, error) {
		return store.AdmissionProfile{UUID: profile, Name: requested}, nil
	}
	code := socialDataV2(f.request(t, "", "POST", "/api/v1/account/registration-code",
		map[string]string{"gameId": name, "email": "new-ysm@example.com"}, http.StatusOK))
	token := code["verificationToken"].(string)
	f.request(t, "", "POST", "/api/v1/account/register", map[string]string{
		"verificationToken": token, "code": registrationIssuedCode(t, f, token), "password": identity.Secret(),
	}, http.StatusOK)
}

func TestYSMRegistrationGrantsModelsWithoutCommunitySession(t *testing.T) {
	f := mailSupportFixture(t)
	secret := identity.Secret()
	f.app.Config.YSMIdentityTokenSHA256 = store.Digest([]byte(secret))
	lookup := ysmLookup(t, f)
	lookup(admissionTestUUID, secret, http.StatusForbidden)
	registerYSMProfile(t, f, "Rookie", admissionTestUUID)
	if _, err := f.store.DB.Exec("DELETE FROM identity_sessions"); err != nil {
		t.Fatal(err)
	}
	data := socialDataV2(lookup(admissionTestUUID, secret, http.StatusOK))
	if data["profileUuid"] != admissionTestUUID || data["administrator"] != false || data["modelAccess"] != true {
		t.Fatal("incorrect access for a new registration")
	}
	var unbound bool
	if err := f.store.DB.QueryRow("SELECT game_verified=FALSE AND server_uuid IS NULL FROM identities WHERE id=? AND profile_uuid=?",
		data["userId"], admissionTestUUID).Scan(&unbound); err != nil || !unbound {
		t.Fatal("registration unexpectedly created a game binding", err)
	}
}

func TestYSMExistingVerifiedIdentityRolesAndRevocation(t *testing.T) {
	f := newSocialFixtureV2(t)
	ctx := context.Background()
	secret := strings.Repeat("service-", 6)
	f.app.Config.YSMIdentityTokenSHA256 = store.Digest([]byte(secret))
	lookup := ysmLookup(t, f)
	alice, bob, carol := f.users["Alice"], f.users["Bob"], f.users["Carol"]
	lookup(alice.ServerUUID, f.tokens["Alice"], 401)
	if err := f.store.Grant(ctx, alice.ID, "platform.admin"); err != nil {
		t.Fatal(err)
	}
	if err := f.store.Grant(ctx, carol.ID, "support.manage"); err != nil {
		t.Fatal(err)
	}
	for _, test := range []struct {
		user  store.User
		admin bool
	}{{alice, true}, {bob, false}, {carol, false}} {
		data := socialDataV2(lookup(test.user.ServerUUID, secret, 200))
		if data["userId"] != test.user.ID || data["modelAccess"] != true || data["administrator"] != test.admin {
			t.Fatal("wrong website identity projection", data)
		}
		for _, field := range []string{"email", "qq", "passwordHash", "token"} {
			if _, ok := data[field]; ok {
				t.Fatal("private account field exposed")
			}
		}
	}
	if _, err := f.store.DB.Exec("DELETE FROM identity_permissions WHERE user_id=? AND permission='platform.admin'", alice.ID); err != nil {
		t.Fatal(err)
	}
	if socialDataV2(lookup(alice.ServerUUID, secret, 200))["administrator"] != false {
		t.Fatal("stale admin role")
	}
	if _, err := f.store.DB.Exec("UPDATE identities SET game_verified=FALSE WHERE id=?", bob.ID); err != nil {
		t.Fatal(err)
	}
	lookup(bob.ServerUUID, secret, 403)
	// A normal website registration records the resolved profile, without a
	// community binding. Even a role granted to that account must stay private.
	if _, err := f.store.DB.Exec("UPDATE identities SET profile_uuid=?,server_uuid=NULL WHERE id=?", bob.ServerUUID, bob.ID); err != nil {
		t.Fatal(err)
	}
	if err := f.store.Grant(ctx, bob.ID, "platform.admin"); err != nil {
		t.Fatal(err)
	}
	if _, err := f.store.DB.Exec("DELETE FROM identity_sessions WHERE user_id=?", bob.ID); err != nil {
		t.Fatal(err)
	}
	lookup(bob.ServerUUID, f.tokens["Bob"], 401)
	projected := socialDataV2(lookup(bob.ServerUUID, secret, 200))
	if projected["userId"] != bob.ID || projected["profileUuid"] != bob.ServerUUID || projected["modelAccess"] != true || projected["administrator"] != false {
		t.Fatal("wrong registration-only projection", projected)
	}
	var unchanged bool
	if err := f.store.DB.QueryRow("SELECT game_verified=FALSE AND server_uuid IS NULL FROM identities WHERE id=?", bob.ID).Scan(&unchanged); err != nil || !unchanged {
		t.Fatal("model lookup modified the community binding", err)
	}
	for _, status := range []string{"locked", "disabled", "banned", "deleted"} {
		if _, err := f.store.DB.Exec("UPDATE identities SET status=? WHERE id=?", status, bob.ID); err != nil {
			t.Fatal(err)
		}
		lookup(bob.ServerUUID, secret, 403)
	}
	if _, err := f.store.DB.Exec("UPDATE identities SET status='active',profile_uuid=? WHERE id=?", alice.ServerUUID, bob.ID); err != nil {
		t.Fatal(err)
	}
	// Two accounts claiming the same UUID must never be disambiguated by name.
	lookup(alice.ServerUUID, secret, 403)
	if _, err := f.store.DB.Exec("UPDATE identities SET profile_uuid=NULL WHERE id=?", bob.ID); err != nil {
		t.Fatal(err)
	}
	lookup(bob.ServerUUID, secret, 403)
	if _, err := f.store.DB.Exec("UPDATE identities SET profile_uuid=? WHERE id=?", bob.ServerUUID, alice.ID); err != nil {
		t.Fatal(err)
	}
	lookup(alice.ServerUUID, secret, 403)
	lookup(bob.ServerUUID, secret, 403)
	if _, err := f.store.DB.Exec("UPDATE identities SET profile_uuid=server_uuid WHERE id=?", alice.ID); err != nil {
		t.Fatal(err)
	}
	lookup(alice.ServerUUID, secret, 200)
	if _, err := f.store.DB.Exec("UPDATE identities SET status='banned' WHERE id=?", carol.ID); err != nil {
		t.Fatal(err)
	}
	lookup(carol.ServerUUID, secret, 403)
	lookup("00000000-0000-0000-0000-000000000099", secret, 403)
	var count int
	if err := f.store.DB.QueryRow("SELECT COUNT(*) FROM identities").Scan(&count); err != nil || count != 3 {
		t.Fatal("lookup created or deleted accounts", count, err)
	}
}
