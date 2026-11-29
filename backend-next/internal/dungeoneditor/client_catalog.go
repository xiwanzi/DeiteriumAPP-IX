package dungeoneditor

import (
	"bytes"
	"compress/gzip"
	"embed"
	"encoding/json"
	"os"
	"path/filepath"
	"regexp"
	"sort"
	"strings"
	"sync"
)

//go:embed catalogdata/*
var catalogData embed.FS

var catalogID = regexp.MustCompile(`^[a-z0-9_.-]+:[a-z0-9_./-]+$`)
var languageIndexID = regexp.MustCompile(`^[A-Za-z0-9_-]+$`)
var languageHash = regexp.MustCompile(`^[a-f0-9]{40}$`)

type ClientCatalog struct {
	res            *clientResources
	languages      map[string]map[string]string
	items          []catalogItem
	itemCategories []ItemCategory
	variants       map[string]catalogItem
	entities       map[string]entityDefinition
	entityTextures map[string]string
	entityOrder    []string
	gunTags        []string
	attachmentTags map[string][]string
	iconCache      sync.Map
}

func OpenClientCatalog(atlas *Atlas, root string) (*ClientCatalog, error) {
	res := atlas.clientResources
	if err := res.indexTaCZ(root); err != nil {
		return nil, err
	}
	c := &ClientCatalog{
		res: res, languages: map[string]map[string]string{}, variants: map[string]catalogItem{},
		entities: map[string]entityDefinition{}, entityTextures: map[string]string{},
	}
	c.loadLanguages(root)
	keys := res.keys()
	if err := c.loadItems(keys); err != nil {
		return nil, err
	}
	if err := c.loadEntities(keys); err != nil {
		return nil, err
	}
	c.loadAttachmentTags(keys)
	return c, nil
}

func readEmbeddedCatalog(name string, dst any) error {
	body, err := catalogData.ReadFile("catalogdata/" + name)
	if err != nil {
		return err
	}
	r, err := gzip.NewReader(bytes.NewReader(body))
	if err != nil {
		return err
	}
	defer r.Close()
	return json.NewDecoder(r).Decode(dst)
}

func (c *ClientCatalog) loadLanguages(root string) {
	if root != "" {
		c.loadLauncherLanguages(root)
	}
	for key, layers := range c.res.languages {
		for _, entry := range layers {
			c.mergeLanguage(key, readArchiveEntry(entry))
		}
	}
	for key, path := range c.res.unpacked {
		if isLanguage(key) {
			c.mergeLanguage(key, readLocalResource(path))
		}
	}
}

func (c *ClientCatalog) loadLauncherLanguages(root string) {
	assets := filepath.Join(root, "assets")
	if p := filepath.Dir(root); filepath.Base(p) == "versions" {
		if _, err := os.Stat(assets); os.IsNotExist(err) {
			assets = filepath.Join(filepath.Dir(p), "assets")
		}
	}
	var meta struct {
		AssetIndex struct {
			ID string `json:"id"`
		} `json:"assetIndex"`
		Assets string `json:"assets"`
	}
	metadata := readLocalResource(filepath.Join(root, filepath.Base(root)+".json"))
	if decodeResource(metadata, &meta) != nil {
		return
	}
	indexID := meta.AssetIndex.ID
	if indexID == "" {
		indexID = meta.Assets
	}
	if !languageIndexID.MatchString(indexID) {
		return
	}
	var index struct {
		Objects map[string]struct {
			Hash string `json:"hash"`
		} `json:"objects"`
	}
	if decodeResource(readLocalResource(filepath.Join(assets, "indexes", indexID+".json")), &index) != nil {
		return
	}
	for _, locale := range []string{"en_us", "zh_cn"} {
		key := "minecraft/lang/" + locale + ".json"
		digest := index.Objects[key].Hash
		if languageHash.MatchString(digest) {
			c.mergeLanguage("assets/"+key, readLocalResource(filepath.Join(assets, "objects", digest[:2], digest)))
		}
	}
}

func (c *ClientCatalog) mergeLanguage(key string, data []byte) {
	var values map[string]json.RawMessage
	if decodeResource(data, &values) != nil {
		return
	}
	language := c.languages[key]
	if language == nil {
		language = make(map[string]string, len(values))
		c.languages[key] = language
	}
	for k, v := range values {
		var text string
		if json.Unmarshal(v, &text) == nil && text != "" {
			language[k] = text
		}
	}
}

func (c *ClientCatalog) translate(namespace, key string) string {
	for _, locale := range []string{"zh_cn", "en_us"} {
		for _, ns := range []string{namespace, "minecraft"} {
			if text := c.languages["assets/"+ns+"/lang/"+locale+".json"][key]; text != "" {
				return text
			}
		}
	}
	return ""
}

func itemModelID(path string) (string, bool) {
	tail, ok := strings.CutPrefix(path, "assets/")
	if !ok {
		return "", false
	}
	namespace, model, ok := strings.Cut(tail, "/models/item/")
	id := namespace + ":" + strings.TrimSuffix(model, ".json")
	return id, ok && strings.HasSuffix(model, ".json") && catalogID.MatchString(id)
}

func sortedCatalogPaths(keys map[string]struct{}) []string {
	paths := make([]string, 0, len(keys))
	for key := range keys {
		paths = append(paths, key)
	}
	sort.Strings(paths)
	return paths
}

func catalogWindow(count, requested, size int) (page, pages, start, end int) {
	pages = max(1, (count+size-1)/size)
	page = max(0, min(requested, pages-1))
	start = page * size
	return page, pages, start, min(count, start+size)
}

func cleanCatalogName(name string) string {
	var output strings.Builder
	skip := false
	for _, p := range name {
		if skip {
			skip = false
			continue
		}
		if p == '§' {
			skip = true
			continue
		}
		output.WriteRune(p)
	}
	return strings.TrimSpace(output.String())
}
