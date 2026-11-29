package dungeoneditor

import (
	"context"
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"sync"
	"time"
)

type SceneCache struct {
	dir      string
	source   SceneSource
	versions sync.Map
}

func NewSceneCache(dir string, source SceneSource) *SceneCache {
	return &SceneCache{dir: dir, source: source}
}

func (c *SceneCache) save(id string, scene SceneSnapshot) error {
	if !ValidID(id) {
		return ErrInvalid
	}
	if err := os.MkdirAll(c.dir, 0755); err != nil {
		return err
	}
	body, err := json.Marshal(scene)
	if err != nil {
		return err
	}
	file, err := os.CreateTemp(c.dir, "scene-*.tmp")
	if err != nil {
		return err
	}
	defer os.Remove(file.Name())
	_, err = file.Write(body)
	err = errors.Join(err, file.Close())
	if err != nil {
		return err
	}
	if err := os.Rename(file.Name(), c.path(id)); err != nil {
		return err
	}
	c.Remember(id, scene.SHA)
	return nil
}

func (c *SceneCache) path(id string) string {
	return filepath.Join(c.dir, Digest([]byte(id))+".json")
}

func (c *SceneCache) Import(id string, data json.RawMessage) error {
	if !json.Valid(data) || len(data) == 0 || data[0] != '{' {
		return ErrInvalid
	}
	return c.save(id, SceneSnapshot{
		SceneVersion: SceneVersion{SHA: Digest(data)},
		Data:         data,
		Size:         len(data),
		Updated:      time.Now().UnixMilli(),
	})
}

func (c *SceneCache) read(id string) (SceneSnapshot, error) {
	var scene SceneSnapshot
	body, err := os.ReadFile(c.path(id))
	if errors.Is(err, os.ErrNotExist) {
		return scene, ErrNotFound
	}
	if err != nil {
		return scene, err
	}
	err = json.Unmarshal(body, &scene)
	return scene, err
}

func (c *SceneCache) Remember(id, sha string) {
	if sha != "" {
		c.versions.Store(id, sha)
	}
}

func (c *SceneCache) CachedSHA(id string) string {
	if !ValidID(id) {
		return ""
	}
	if value, ok := c.versions.Load(id); ok {
		return value.(string)
	}
	cached, err := c.read(id)
	if err != nil {
		return ""
	}
	c.Remember(id, cached.SHA)
	return cached.SHA
}

func (c *SceneCache) Read(ctx context.Context, id string) (SceneSnapshot, error) {
	if !ValidID(id) {
		return SceneSnapshot{}, ErrInvalid
	}
	cached, cacheErr := c.read(id)
	if c.source == nil {
		return cached, cacheErr
	}
	version, err := c.source.CurrentScene(ctx, id)
	if err != nil {
		if cacheErr == nil && errors.Is(err, ErrUnavailable) {
			return cached, nil
		}
		return SceneSnapshot{}, err
	}
	if cacheErr == nil && cached.SceneVersion == version {
		return cached, nil
	}
	fresh, err := c.source.ReadScene(ctx, id, version)
	if err != nil {
		return SceneSnapshot{}, err
	}
	if err := c.save(id, fresh); err != nil {
		return SceneSnapshot{}, err
	}
	return fresh, nil
}
