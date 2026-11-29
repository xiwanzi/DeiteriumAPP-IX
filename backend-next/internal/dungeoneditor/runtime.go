package dungeoneditor

import (
	"context"
	"crypto/sha256"
	"crypto/subtle"
	"database/sql"
	"encoding/hex"
	"errors"
	"fmt"
	"log/slog"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"time"
)

type Options struct {
	DataDir              string
	ResourcesDir         string
	ResourceArchives     []string
	AuthorityURL         string
	AuthorityNode        string
	AuthorityCA          string
	AuthorityToken       string
	AuthorityTokenSHA256 string
}

type Runtime struct {
	Service        *Service
	Scenes         *SceneCache
	Images         *Images
	Atlas          *Atlas
	Catalog        *ClientCatalog
	Authority      *AuthorityClient
	Events         *AuthorityEvents
	nodeID         string
	authorityHash  []byte
	cancel         context.CancelFunc
	workers        []<-chan struct{}
}

func Open(parent context.Context, db *sql.DB, opts Options) (*Runtime, error) {
	ctx, cancel := context.WithCancel(parent)
	dataDir := strings.TrimSpace(opts.DataDir)
	if dataDir == "" {
		dataDir = filepath.Join(os.TempDir(), "deuterium-dungeon-editor")
	}

	images := NewImages(filepath.Join(dataDir, "images"))
	var atlas *Atlas
	var catalog *ClientCatalog

	packs, err := DiscoverArchives(opts.ResourcesDir, opts.ResourceArchives)
	if err != nil {
		slog.Warn("dungeon editor resource discovery failed; running without client textures", "error", err)
	} else if len(packs) > 0 {
		atlas, err = OpenAtlas(packs)
		if err != nil {
			slog.Warn("dungeon editor atlas open failed; running without client textures", "error", err)
		} else {
			catalog, err = OpenClientCatalog(atlas, opts.ResourcesDir)
			if err != nil {
				slog.Warn("dungeon editor client catalog index failed; falling back to authority catalog", "error", err)
			}
		}
	}

	var remote *AuthorityClient
	var authAPI Authority
	var sceneSrc SceneSource
	var events *AuthorityEvents
	var authorityHash []byte

	if strings.TrimSpace(opts.AuthorityTokenSHA256) != "" {
		authorityHash, _ = hex.DecodeString(strings.ToLower(strings.TrimSpace(opts.AuthorityTokenSHA256)))
	}
	if len(authorityHash) == 0 && strings.TrimSpace(opts.AuthorityToken) != "" {
		sum := sha256.Sum256([]byte(opts.AuthorityToken))
		authorityHash = sum[:]
	}

	nodeID := strings.TrimSpace(opts.AuthorityNode)
	if origin := strings.TrimSpace(opts.AuthorityURL); origin != "" && strings.TrimSpace(opts.AuthorityToken) != "" {
		httpClient, err := NewAuthorityHTTPClient(opts.AuthorityCA)
		if err != nil {
			cancel()
			if atlas != nil {
				atlas.Close()
			}
			return nil, fmt.Errorf("dungeon editor authority TLS: %w", err)
		}
		remote, err = NewAuthorityClient(origin, opts.AuthorityToken, httpClient)
		if err != nil {
			cancel()
			if atlas != nil {
				atlas.Close()
			}
			return nil, fmt.Errorf("dungeon editor authority client: %w", err)
		}
		authAPI = remote
		sceneSrc = remote
		events = NewAuthorityEvents()
	} else if len(authorityHash) == sha256.Size && nodeID != "" {
		events = NewAuthorityEvents()
	}

	readImage := func(ctx context.Context, hash string) ([]byte, error) {
		data, err := images.Read(hash)
		if remote != nil && errors.Is(err, ErrNotFound) {
			return remote.Image(ctx, hash)
		}
		return data, err
	}

	svc := NewService(db, authAPI, nodeID, readImage, filepath.Join(dataDir, "publications"))
	scenes := NewSceneCache(filepath.Join(dataDir, "scenes"), sceneSrc)
	rt := &Runtime{
		Service:       svc,
		Scenes:        scenes,
		Images:        images,
		Atlas:         atlas,
		Catalog:       catalog,
		Authority:     remote,
		Events:        events,
		nodeID:        nodeID,
		authorityHash: authorityHash,
		cancel:        cancel,
	}

	if remote != nil {
		rt.workers = append(rt.workers, spawnWorker(func() {
			rt.syncTemplates(ctx)
		}))
		rt.workers = append(rt.workers, spawnWorker(func() {
			svc.RunDelivery(ctx)
		}))
	}
	return rt, nil
}

func (r *Runtime) Close() {
	if r == nil {
		return
	}
	if r.cancel != nil {
		r.cancel()
	}
	for _, done := range r.workers {
		<-done
	}
	if r.Atlas != nil {
		r.Atlas.Close()
	}
}

func (r *Runtime) VerifyAuthority(token, nodeID string) bool {
	if r == nil || len(r.authorityHash) != sha256.Size || r.nodeID == "" {
		return false
	}
	if len(token) < 8 || len(token) > 512 {
		return false
	}
	sum := sha256.Sum256([]byte(token))
	tokenOK := subtle.ConstantTimeCompare(r.authorityHash, sum[:]) == 1
	nodeOK := subtle.ConstantTimeCompare([]byte(r.nodeID), []byte(nodeID)) == 1
	return tokenOK && nodeOK
}

func (r *Runtime) syncTemplates(ctx context.Context) {
	ticker := time.NewTicker(15 * time.Second)
	defer ticker.Stop()
	for {
		syncCtx, cancel := context.WithTimeout(ctx, 20*time.Second)
		seeds, err := r.Authority.Templates(syncCtx)
		if err != nil && ctx.Err() == nil {
			slog.Warn("dungeon editor sync templates deferred", "node", r.nodeID, "error", err)
		}
		for _, seed := range seeds {
			if _, err := r.Service.Seed(syncCtx, seed, r.nodeID); err != nil {
				slog.Warn("dungeon editor seed failed", "dungeonId", seed.ID, "error", err)
				continue
			}
			r.Scenes.Remember(seed.ID, seed.Scene.SHA)
		}
		cancel()
		select {
		case <-ctx.Done():
			return
		case <-r.Events.Updates():
		case <-ticker.C:
		}
	}
}

func spawnWorker(fn func()) <-chan struct{} {
	done := make(chan struct{})
	go func() {
		defer close(done)
		fn()
	}()
	return done
}

func DiscoverArchives(resourcesDir string, explicit []string) ([]string, error) {
	if len(explicit) > 0 || strings.TrimSpace(resourcesDir) == "" {
		return explicit, nil
	}
	var paths []string
	seen := make(map[string]bool)
	for _, group := range []struct {
		directory string
		suffixes  []string
	}{
		{resourcesDir, []string{".jar", ".zip"}},
		{filepath.Join(resourcesDir, "mods"), []string{".jar"}},
		{filepath.Join(resourcesDir, "resourcepacks"), []string{".zip"}},
	} {
		entries, err := os.ReadDir(group.directory)
		if errors.Is(err, os.ErrNotExist) {
			continue
		}
		if err != nil {
			return nil, fmt.Errorf("read resources directory %q: %w", group.directory, err)
		}
		for _, entry := range entries {
			if entry.IsDir() || !slices.Contains(group.suffixes, strings.ToLower(filepath.Ext(entry.Name()))) {
				continue
			}
			p := filepath.Join(group.directory, entry.Name())
			resolved, err := filepath.EvalSymlinks(p)
			if errors.Is(err, os.ErrNotExist) {
				continue
			}
			if err != nil {
				return nil, fmt.Errorf("resolve resource archive %q: %w", p, err)
			}
			if !seen[resolved] {
				seen[resolved] = true
				paths = append(paths, p)
			}
		}
	}
	return paths, nil
}
