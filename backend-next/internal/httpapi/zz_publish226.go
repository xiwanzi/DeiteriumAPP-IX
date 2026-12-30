package httpapi

import (
	"context"
	"crypto/ed25519"
	"encoding/hex"
	"encoding/json"
	"fmt"
	mods "github.com/xiwanzi/DeuteriumAPP/backend-next/internal/launchermods"
	"github.com/xiwanzi/DeuteriumAPP/backend-next/internal/store"
	"net/http"
	"os"
	"strconv"

	"time"
)

func guard211(ok bool, what string) {
	if !ok {
		fmt.Println("STOP", what)
		os.Exit(1)
	}
}
func RunSignedRelease() {
	ctx, cancel := context.WithTimeout(context.Background(), 31*time.Minute)
	defer cancel()

	guard211(len(os.Args) == 3, "mode and version")
	mode := os.Args[1]
	guard211(mode == "status" || mode == "plan" || mode == "publish", "unknown action")
	var base, target, prevDigest, finalDigest, oldIndex, index string
	var want, remove map[string]string
	var total, previousFiles, nextFiles int
	switch os.Args[2] {
	case "226":
 base = "0.0.225-dev"
 target = "0.0.226-dev"
 prevDigest = "89847a4446fdcb5ebcfcfdb81d2c59a875ec91780cb66d544326b2d4376daa35"
 finalDigest = "b3e09dacc2f8a0d945a571d6456ab974fa71fe21d4f73d8b5c12be4e3178f68b"
 oldIndex = "09e2bf4d2094f5187b07f45cad220c6de1222618a9e4905d6b1c8165ebbf57d8"
 index = "cd6fa202fe392119fe2e119554daf59064dce27107c88a1d8ec2836cc829a117"
 total = 241
 previousFiles = 231
 nextFiles = 232
 want = map[string]string{"mods/deuterium-chat-neoforge-1.21.1-0.2.4.jar":"56b7d87053eda0b80bee5093a1a81168d934e6c205a7bbfe1803746bb8f03d60","mods/deuterium-travel-ui-neoforge-1.21.1-0.6.0-rc.1.jar":"e93ebef3796354a06a0ad39e4d3891c746a8f8b4b61c8c64712490230eb23b6c"}
 remove = map[string]string{"mods/deuterium-chat-neoforge-1.21.1-0.2.3.jar":"74b6c36f7ef8f8c52735f58cb47ab6674e0b728c292095a7b319aa6b58f2ef10"}
default:
		guard211(false, "scope")
	}
	conn, e := store.Open(ctx, os.Getenv("DEUTERIUM_DSN"))
	guard211(e == nil, "db")
	defer conn.DB.Close()
	var actor string
	e = conn.DB.QueryRowContext(ctx, "SELECT i.id FROM identities i JOIN identity_permissions p ON p.user_id=i.id WHERE DATABASE()='deuterium_backend' AND lower(i.game_id)='xiwanzi' AND i.status='active' AND p.permission='platform.admin'").Scan(&actor)
	guard211(e == nil && actor != "", "release owner")
	latest, e := conn.LatestDesktopSync(ctx)

	guard211(e == nil && latest != nil, "check sync")
	policy, e := conn.ModPolicy(ctx)
	guard211(e == nil, "read published policy")
	published, e := conn.DesktopPublishedIndex(ctx)
	guard211(e == nil, "published index")
	fmt.Println("latest", latest.ID, latest.State, "policy", policy.Digest, "index", store.Digest(published))
	if mode == "status" {
		return
	}
	guard211(latest.State == "SUCCEEDED", "check last job before proceeding")
	guard211(policy.Digest == prevDigest && store.Digest(published) == oldIndex, "unexpected published base")
	os.Unsetenv("DEUTERIUM_LAUNCHER_SEED_FILE")
	s := &Server{Store: conn, ctx: ctx}
	s.initDesktopLauncher()
	d := s.desktop
	guard211(d != nil && len(d.modKey) == ed25519.PrivateKeySize, "config")
	d.syncMu.Lock()
	d.syncMu.Unlock()
	guard211(hex.EncodeToString(d.modKey.Public().(ed25519.PublicKey)) == "4ff685cfa02627a71fcd8d91beb7c72ad5ed4eb1f690e1c6cdd8a9d1dc6aaa73", "public key")
	raw, e := d.nativePublic(ctx, "index.json", http.MethodGet)

	guard211(e == nil && store.Digest(raw) == index, "native index")
	entries, e := parseDesktopIndex(raw)
	guard211(e == nil && len(entries) == total && entries[total-2].Label == base && entries[total-1].Label == target && entries[total-1].Filename == target+".tar", "scope")
	prev, e := s.modPrefix(ctx, entries)
	guard211(e == nil && prev != nil && len(prev.Labels) == total-1 && len(prev.Files) == previousFiles && prev.Version == base, "prefix")
	sizes := map[string]int64{}
	for _, src := range prev.Sources {
		sizes[src.Archive] = src.Total
	}
	for _, x := range entries {
		if sizes[x.Filename] == 0 {
			head, err := d.nativePublic(ctx, x.Filename, http.MethodHead)
			guard211(err == nil, "HEAD")
			sz, err := strconv.ParseInt(string(head), 10, 64)
			guard211(err == nil && sz > 0, "size")
			sizes[x.Filename] = sz
		}
	}
	m, e := mods.Build(ctx, entries, sizes, prev, d.modRange(false), d.optional)
	if e != nil {
		fmt.Println("manifest build failed")
	}

	guard211(e == nil && m.Version == target && len(m.Files) == nextFiles, "preview")
	guard211(mods.Verify(ctx, m, prev, d.modRange(false)) == nil, "verify")
	old := map[string]string{}
	for _, f := range prev.Files {
		old[f.Path] = f.SHA
	}
	expected := len(want)
	count := 0
	for _, f := range m.Files {
		if old[f.Path] == f.SHA {
			delete(old, f.Path)
			continue
		}
		guard211(f.Required && want[f.Path] == f.SHA && old[f.Path] == "", "out of scope replacement")
		count++
		delete(want, f.Path)
	}

	guard211(len(old) == len(remove) && count == expected && len(want) == 0, "file counts")
	for p, digest := range remove {
		guard211(old[p] == digest, "retired mod")
	}
	preview, err := json.Marshal(m)

	guard211(err == nil && store.Digest(preview) == finalDigest, "unexpected manifest")
	fmt.Println("verified", m.Version, "files", len(m.Files), "new", count, "manifest", finalDigest)
	if mode == "plan" {
		return
	}
	guard211(time.Now().UTC().Add(8*time.Hour).Format("20060102") == "20261229", "date")
	guard211(os.Getenv("IX_INDEX_SHA") == index, "reviewed plan")
	latest, e = conn.LatestDesktopSync(ctx)
	guard211(e == nil && latest != nil && latest.State == "SUCCEEDED", "concurrent sync")
	published, e = conn.DesktopPublishedIndex(ctx)
	guard211(e == nil && store.Digest(published) == oldIndex, "stale base")
	doc, e := conn.BeginDesktopSync(ctx, actor, "ix-travel-chat-"+os.Args[2]+"-"+index[:16])
	var run store.DesktopLauncherSync
	guard211(e == nil && json.Unmarshal(doc, &run) == nil && run.State == "RUNNING", "begin")
	fmt.Println("job", run.ID)
	s.runDesktopSync(run.ID)
	latest, e = conn.LatestDesktopSync(ctx)
	guard211(e == nil && latest != nil && latest.ID == run.ID && latest.State == "SUCCEEDED", "OSS sync status")
	pol, e := conn.ModPolicy(ctx)
	guard211(e == nil && pol.Digest == store.Digest(preview), "published manifest")
	fmt.Println("OSS and backend SUCCEEDED", pol.Digest)
}
