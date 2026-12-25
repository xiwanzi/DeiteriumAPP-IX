package dungeoneditor

import (
	"crypto/sha256"
	"encoding/hex"
	"io"
	"math"
	"os"
	"sort"
	"strconv"
	"strings"
)

type EntityAttributes struct {
	Health        *float64 `json:"health"`
	Attack        *float64 `json:"attack"`
	Armor         *float64 `json:"armor"`
	MovementSpeed *float64 `json:"movementSpeed"`
}

type AnatomyPart struct {
	ID                  string  `json:"id"`
	Name                string  `json:"name"`
	Surface             string  `json:"surface"`
	Detachable          bool    `json:"detachable"`
	MeltdownOnBreak     bool    `json:"meltdownOnBreak"`
	Vital               bool    `json:"vital"`
	DefaultArmorLevel   int     `json:"defaultArmorLevel"`
	DefaultTransferRate float64 `json:"defaultTransferRate"`
	DefaultPartHp       float64 `json:"defaultPartHp"`
	DefaultFatal        bool    `json:"defaultFatal"`
	DefaultWeakPoint    bool    `json:"defaultWeakPoint"`
}

type EntityEntry struct {
	ID                 string            `json:"id"`
	Name               string            `json:"name"`
	Category           string            `json:"category"`
	Source             string            `json:"source"`
	Attributes         *EntityAttributes `json:"attributes"`
	Preview            string            `json:"preview,omitempty"`
	PreviewSource      string            `json:"previewSource,omitempty"`
	AnatomyParts       []AnatomyPart     `json:"anatomyParts,omitempty"`
	DefaultDamageTypes []string          `json:"defaultDamageTypes,omitempty"`
}

type EntityCategory struct {
	ID    string `json:"id"`
	Name  string `json:"name"`
	Count int    `json:"count"`
}

type EntityPage struct {
	Entries        []EntityEntry    `json:"entries"`
	Total          int              `json:"total"`
	Page           int              `json:"page"`
	Pages          int              `json:"pages"`
	ClientSnapshot bool             `json:"clientSnapshot"`
	Categories     []EntityCategory `json:"categories"`
}

type entityDefinition struct {
	EntityEntry
	faces   [][]float64
	texture string
	recipe  *mobRecipe
}

type mobRecipe struct {
	Category   string            `json:"category"`
	Texture    string            `json:"texture"`
	Size       [2]float64        `json:"size"`
	Rotation   [3]float64        `json:"rotation"`
	Parts      [][]float64       `json:"parts"`
	Boxes      [][]float64       `json:"boxes"`
	Attributes *EntityAttributes `json:"attributes"`
}

func (c *ClientCatalog) loadEntities(keys map[string]struct{}) error {
	var vanilla []struct {
		ID         string               `json:"id"`
		Name       string               `json:"name"`
		Category   string               `json:"category"`
		Attributes map[string][]float64 `json:"attributes"`
		Faces      [][]float64          `json:"faces"`
	}
	if err := readEmbeddedCatalog("vanilla-living-1.21.1.json.gz", &vanilla); err != nil {
		return err
	}
	aliases := map[string]string{}
	raw, err := catalogData.ReadFile("catalogdata/entity-textures.json")
	if err != nil {
		return err
	}
	if err := decodeResource(raw, &aliases); err != nil {
		return err
	}

	for path := range keys {
		key, ok := strings.CutPrefix(path, "assets/minecraft/textures/entity/")
		if ok && strings.HasSuffix(key, ".png") {
			relative := strings.TrimSuffix(key, ".png")
			name := relative[strings.LastIndex(relative, "/")+1:]
			old := c.entityTextures[name]
			if old == "" || len(relative) < len(old) || len(relative) == len(old) && relative < old {
				c.entityTextures[name] = relative
			}
		}
	}
	for _, mob := range vanilla {
		_, path := splitAssetID(mob.ID)
		base := func(name string) *float64 {
			if values := mob.Attributes[name]; len(values) > 0 && !math.IsNaN(values[0]) && !math.IsInf(values[0], 0) && values[0] >= 0 {
				return &values[0]
			}
			return nil
		}
		entry := EntityEntry{ID: mob.ID, Name: c.entityName(mob.ID, mob.Name), Category: mob.Category, Source: "vanilla",
			Attributes: &EntityAttributes{base("health"), base("attack"), base("armor"), base("movementSpeed")}}
		c.entities[mob.ID] = entityDefinition{EntityEntry: entry, faces: mob.Faces,
			texture: "minecraft:entity/" + firstText(aliases[path], c.entityTextures[path], path)}
	}
	var mods map[string]struct {
		Marker   string                `json:"marker"`
		SHA      string                `json:"sha256"`
		Entities map[string]*mobRecipe `json:"entities"`
	}
	if err := readEmbeddedCatalog("cataclysm-living-static.json.gz", &mods); err != nil {
		return err
	}
	for _, bundle := range mods {
		if !c.res.matchesMod(bundle.Marker, bundle.SHA) {
			continue
		}
		for id, recipe := range bundle.Entities {
			entity := EntityEntry{ID: id, Name: c.entityName(id, id), Category: recipe.Category, Source: "asset", Attributes: recipe.Attributes}
			c.entities[id] = entityDefinition{EntityEntry: entity, recipe: recipe, texture: recipe.Texture}
		}
	}
	if err := c.loadDeuteriumEntities(keys); err != nil {
		return err
	}
	for path := range keys {
		if !strings.HasSuffix(path, "_spawn_egg.json") {
			continue
		}
		item, ok := itemModelID(path)
		ns, _ := splitAssetID(item)
		if !ok || ns == "minecraft" {
			continue
		}
		id := strings.TrimSuffix(item, "_spawn_egg")
		if _, exists := c.entities[id]; !exists {
			c.entities[id] = entityDefinition{EntityEntry: EntityEntry{ID: id, Name: c.entityName(id, id), Source: "asset"}}
		}
	}
	for id := range c.entities {
		c.entityOrder = append(c.entityOrder, id)
	}
	sort.Slice(c.entityOrder, func(i, j int) bool {
		a, b := c.entities[c.entityOrder[i]], c.entities[c.entityOrder[j]]
		if a.Name == b.Name {
			return a.ID < b.ID
		}
		return a.Name < b.Name
	})
	return nil
}

func (r *clientResources) matchesMod(marker, want string) bool {
	if marker == "" || len(want) != 64 {
		return false
	}
	for _, archive := range r.archives {
		entry, err := archive.Open(marker)
		if err != nil {
			continue
		}
		entry.Close()
		file, err := os.Open(archive.path)
		if err != nil {
			continue
		}
		hash := sha256.New()
		_, err = io.Copy(hash, file)
		file.Close()
		if err == nil && hex.EncodeToString(hash.Sum(nil)) == want {
			return true
		}
	}
	return false
}

var deuteriumPartNames = map[string]string{
	"head":                 "头部",
	"chest":                "躯干",
	"abdomen":              "腹部",
	"left_arm":             "左臂",
	"right_arm":            "右臂",
	"left_leg":             "左腿",
	"right_leg":            "右腿",
	"backpack":             "散热背包",
	"left_shoulder_armor":  "左肩甲",
	"right_shoulder_armor": "右肩甲",
}

func (c *ClientCatalog) loadDeuteriumEntities(keys map[string]struct{}) error {
	var catalog struct {
		SchemaVersion int    `json:"schemaVersion"`
		Namespace     string `json:"namespace"`
		Entities      []struct {
			ID                 string            `json:"id"`
			Name               string            `json:"name"`
			Category           string            `json:"category"`
			Attributes         *EntityAttributes `json:"attributes"`
			AnatomyParts       []AnatomyPart     `json:"anatomyParts"`
			DefaultDamageTypes []string          `json:"defaultDamageTypes"`
			Preview            string            `json:"preview"`
		} `json:"entities"`
	}
	if err := readEmbeddedCatalog("deuterium-entities-static.json.gz", &catalog); err != nil {
		return err
	}
	for _, mob := range catalog.Entities {
		// The picker adds the data URI prefix for all static previews.
		mob.Preview = strings.TrimPrefix(mob.Preview, "data:image/png;base64,")
		previewSource := ""
		if mob.Preview != "" {
			previewSource = "static"
		}
		category := firstText(mob.Category, "monster")
		entry := EntityEntry{
			ID:                 mob.ID,
			Name:               c.entityName(mob.ID, mob.Name),
			Category:           category,
			Source:             "asset",
			Attributes:         mob.Attributes,
			Preview:            mob.Preview,
			PreviewSource:      previewSource,
			AnatomyParts:       mob.AnatomyParts,
			DefaultDamageTypes: mob.DefaultDamageTypes,
		}
		c.entities[mob.ID] = entityDefinition{EntityEntry: entry}
	}
	// Dynamically merge any machine_rigs/*.json bounds mounted from client/server JARs.
	const rigPrefix = "data/deuterium_mmo_vfx/machine_rigs/"
	for path := range keys {
		if !strings.HasPrefix(path, rigPrefix) || !strings.HasSuffix(path, ".json") {
			continue
		}
		shortID := strings.TrimSuffix(strings.TrimPrefix(path, rigPrefix), ".json")
		if shortID == "" || strings.Contains(shortID, "/") {
			continue
		}
		var rig struct {
			Bounds map[string][]float64 `json:"bounds"`
		}
		if err := decodeResource(c.res.resource(path), &rig); err != nil || len(rig.Bounds) == 0 {
			continue
		}
		fullID := "deuterium_mmo_vfx:" + shortID
		def, exists := c.entities[fullID]
		if !exists {
			def = entityDefinition{EntityEntry: EntityEntry{
				ID:       fullID,
				Name:     c.entityName(fullID, shortID),
				Category: "monster",
				Source:   "asset",
			}}
		}
		seen := map[string]bool{}
		for _, part := range def.AnatomyParts {
			seen[part.ID] = true
		}
		var extra []string
		for rawName := range rig.Bounds {
			partID := strings.ToLower(strings.TrimSpace(rawName))
			if partID != "" && !seen[partID] {
				seen[partID] = true
				extra = append(extra, partID)
			}
		}
		sort.Strings(extra)
		for _, partID := range extra {
			name := deuteriumPartNames[partID]
			if name == "" {
				name = partID
			}
			surface := "metal"
			if partID == "head" || partID == "backpack" {
				surface = "weakspot"
			} else if strings.Contains(partID, "armor") {
				surface = "armor"
			}
			def.AnatomyParts = append(def.AnatomyParts, AnatomyPart{
				ID:                  partID,
				Name:                name,
				Surface:             surface,
				Detachable:          partID != "chest" && partID != "abdomen",
				MeltdownOnBreak:     partID == "backpack",
				Vital:               partID == "head" || partID == "chest",
				DefaultArmorLevel:   3,
				DefaultTransferRate: 1.0,
				DefaultPartHp:       100,
				DefaultFatal:        partID == "head",
				DefaultWeakPoint:    surface == "weakspot",
			})
		}
		c.entities[fullID] = def
	}
	return nil
}

func (c *ClientCatalog) entityName(id, fallback string) string {
	ns, path := splitAssetID(id)
	key := "entity." + ns + "." + strings.ReplaceAll(path, "/", ".")
	if name := c.languages["assets/"+ns+"/lang/zh_cn.json"][key]; name != "" {
		return name
	}
	return firstText(fallbackIfNamed(fallback, id), c.translate(ns, key), id)
}

func fallbackIfNamed(fallback, id string) string {
	if fallback == id {
		return ""
	}
	return fallback
}

var entityGroups = []EntityCategory{
	{ID: "monster", Name: "敌对生物"}, {ID: "creature", Name: "陆生生物"}, {ID: "water", Name: "水生生物"},
	{ID: "ambient", Name: "环境生物"}, {ID: "misc", Name: "其他实体"}, {ID: "unknown", Name: "待分类"},
}

func entityGroup(category string) string {
	switch category {
	case "monster", "creature", "ambient", "misc":
		return category
	case "axolotls", "underground_water_creature", "water_creature", "water_ambient":
		return "water"
	default:
		return "unknown"
	}
}

func (c *ClientCatalog) Entities(query, source, category string, requested int) EntityPage {
	search := strings.ToLower(strings.TrimSpace(query))
	counts := map[string]int{}
	filtered := []entityDefinition{}
	for _, id := range c.entityOrder {
		mob := c.entities[id]
		if source != "" && (source == "vanilla") != strings.HasPrefix(id, "minecraft:") {
			continue
		}
		group := entityGroup(mob.Category)
		counts[group]++
		if (category == "" || category == group) && (strings.Contains(id, search) || strings.Contains(strings.ToLower(mob.Name), search)) {
			filtered = append(filtered, mob)
		}
	}
	page, pages, start, end := catalogWindow(len(filtered), requested, 24)
	result := EntityPage{Entries: make([]EntityEntry, 0, end-start), Total: len(filtered), Page: page, Pages: pages, Categories: []EntityCategory{}}
	for _, group := range entityGroups {
		group.Count = counts[group.ID]
		if group.Count > 0 {
			result.Categories = append(result.Categories, group)
		}
	}
	for _, mob := range filtered[start:end] {
		result.Entries = append(result.Entries, c.presentEntity(mob))
	}
	return result
}

func (c *ClientCatalog) Entity(id string) (EntityEntry, bool) {
	mob, ok := c.entities[normalizeCatalogID(id)]
	if !ok {
		return EntityEntry{}, false
	}
	return c.presentEntity(mob), true
}

func (c *ClientCatalog) EntityNames(ids []string) map[string]string {
	out := map[string]string{}
	for _, s := range ids {
		id := normalizeCatalogID(s)
		if id == "" {
			continue
		}
		name := firstText(c.entities[id].Name, c.entityName(id, id))
		if name != id {
			out[s] = name
		}
	}
	return out
}

func (c *ClientCatalog) EntityRevision() string { return "resources:" + strconv.Itoa(len(c.entities)) }

func (c *ClientCatalog) presentEntity(mob entityDefinition) EntityEntry {
	out := mob.EntityEntry
	if mob.texture == "" {
		if out.Preview != "" && out.PreviewSource == "" {
			out.PreviewSource = "static"
		}
		return out
	}
	key := "entity " + mob.ID
	if cached, ok := c.iconCache.Load(key); ok {
		out.Preview = cached.(string)
	} else {
		texture := c.res.texture(assetPath(mob.texture, "textures", ".png"))
		if texture != nil {
			var faces []iconFace
			if mob.recipe != nil {
				faces = mob.recipe.draw(texture)
			} else {
				for _, packed := range mob.faces {
					if len(packed) != 20 {
						continue
					}
					var points [4]iconPoint
					for i := range points {
						j := i * 5
						points[i] = rotateIcon(iconPoint{packed[j], packed[j+1], packed[j+2], packed[j+3] / 16, packed[j+4] / 16}, -28, 17)
					}
					if edgeIcon(points[0], points[1], points[2].x, points[2].y) < -1e-7 {
						faces = append(faces, iconFace{points, texture, .93})
					}
				}
			}
			out.Preview = renderIcon(faces)
		}
		c.iconCache.Store(key, out.Preview)
	}
	if out.Preview != "" {
		out.PreviewSource = "static"
	}
	return out
}
