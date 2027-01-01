package dungeoneditor

import (
	"fmt"
	"image"
	"image/draw"
	"sort"
	"strings"
)

type ItemStack struct {
	ItemID    string `json:"itemId"`
	StackData string `json:"stackData"`
}

type ItemPreview struct {
	Name    string   `json:"name"`
	Variant string   `json:"variant,omitempty"`
	Icon    string   `json:"icon,omitempty"`
	Lines   []string `json:"lines"`
	Problem string   `json:"problem,omitempty"`
}

type ItemCategory struct {
	ID    string `json:"id"`
	Name  string `json:"name"`
	Group string `json:"group"`
}

type ItemResult struct {
	ItemStack
	Name    string      `json:"name"`
	Count   int         `json:"count"`
	Preview ItemPreview `json:"preview"`
}

type ItemPage struct {
	Items      []ItemResult   `json:"items"`
	Total      int            `json:"total"`
	Page       int            `json:"page"`
	Pages      int            `json:"pages"`
	Categories []ItemCategory `json:"categories"`
}

type catalogItem struct {
	stack   ItemStack
	name    string
	variant string
	search  string
	order   map[string]int
	texture string
}

type gunVariant struct {
	Name     string `json:"name"`
	Display  string `json:"display"`
	Data     string `json:"data"`
	Type     string `json:"type"`
	ItemType string `json:"item_type"`
	Hidden   bool   `json:"hidden"`
	Sort     int    `json:"sort"`
}

// ShopModel is a public model identifier, never a captured stack or an owned item.
type ShopModel struct {
	ItemID, Ref, Name, Icon string
}

func (c *ClientCatalog) ShopModels() []ShopModel {
	if c == nil {
		return nil
	}
	var out []ShopModel
	for _, row := range c.items {
		id := row.stack.ItemID
		if row.variant == "" || (id != "tacz:attachment" && id != "tacz:modern_kinetic_gun") {
			continue
		}
		icon := ""
		if catalogID.MatchString(row.texture) {
			ns, path, _ := strings.Cut(row.texture, ":")
			icon = ns + ":textures/" + path + ".png"
		}
		out = append(out, ShopModel{id, row.variant, row.name, icon})
	}
	return out
}

var taczTabs = []string{"other", "ammo", "scope", "muzzle", "stock", "grip", "extended_mag", "laser", "pistol", "sniper", "rifle", "shotgun", "smg", "rpg", "mg"}
var taczVariantItems = map[string]string{"guns": "tacz:modern_kinetic_gun", "ammo": "tacz:ammo", "attachments": "tacz:attachment"}
var taczVariantTags = map[string]string{"tacz:modern_kinetic_gun": "GunId", "tacz:ammo": "AmmoId", "tacz:attachment": "AttachmentId"}

func (c *ClientCatalog) loadItems(keys map[string]struct{}) error {
	body, err := catalogData.ReadFile("catalogdata/creative-tabs-1.21.1.txt")
	if err != nil {
		return err
	}
	tabs := make(map[string]map[string]int)
	categories := []ItemCategory{}
	seen := map[string]bool{}
	add := func(id, name, group string) {
		if seen[id] {
			return
		}
		seen[id] = true
		if name == "" {
			_, name = splitAssetID(id)
		}
		categories = append(categories, ItemCategory{id, name, group})
	}
	var tab string
	position := 0
	for _, line := range strings.Split(string(body), "\n") {
		line = strings.TrimSpace(line)
		if line == "" || strings.HasPrefix(line, "#") {
			continue
		}
		if name, ok := strings.CutPrefix(line, "["); ok && strings.HasSuffix(name, "]") {
			tab = strings.TrimSuffix(name, "]")
			position = 0
			add("minecraft:"+tab, c.translate("minecraft", "itemGroup."+tab), "vanilla")
			continue
		}
		if tab == "" {
			continue
		}
		for _, name := range strings.Fields(line) {
			if tabs[name] == nil {
				tabs[name] = map[string]int{}
			}
			tabs[name]["minecraft:"+tab] = position
			position++
		}
	}
	for _, tab := range taczTabs {
		key := "tacz.type." + tab + ".name"
		if tab == "other" || tab == "ammo" {
			key = "itemGroup.tab.tacz." + tab
		}
		add("tacz:"+tab, c.translate("tacz", key), "tacz")
	}

	items := []catalogItem{}
	for _, path := range sortedCatalogPaths(keys) {
		if id, ok := itemModelID(path); ok {
			if id == "minecraft:air" || taczVariantTags[id] != "" {
				continue
			}
			name := c.itemName(id)
			if name == "" {
				continue
			}
			namespace, key := splitAssetID(id)
			order := tabs[key]
			switch namespace {
			case "minecraft":
				if len(order) == 0 {
					add("minecraft:other", "其他原版物品", "vanilla")
					order = map[string]int{"minecraft:other": 0}
				}
			case "tacz":
				order = map[string]int{"tacz:other": 0}
			default:
				category := "mod:" + namespace
				add(category, namespace, "mods")
				order = map[string]int{category: 0}
			}
			item := catalogItem{stack: ItemStack{id, fmt.Sprintf("{id:%q,count:1}", id)}, name: name, order: order,
				search: strings.ToLower(name + " " + id)}
			items = append(items, item)
			continue
		}
		item, ok := c.loadGunVariant(path)
		if ok {
			items = append(items, item)
			c.variants[item.stack.ItemID+" "+item.variant] = item
		}
	}
	sort.SliceStable(items, func(i, j int) bool {
		if items[i].name != items[j].name {
			return items[i].name < items[j].name
		}
		return items[i].search < items[j].search
	})
	populated := map[string]bool{}
	for _, item := range items {
		for id := range item.order {
			populated[id] = true
		}
	}
	c.itemCategories = []ItemCategory{}
	for _, category := range categories {
		if populated[category.ID] {
			c.itemCategories = append(c.itemCategories, category)
		}
	}
	c.items = items
	return nil
}

func (c *ClientCatalog) itemName(id string) string {
	namespace, path := splitAssetID(id)
	key := namespace + "." + strings.ReplaceAll(path, "/", ".")
	return cleanCatalogName(firstText(c.translate(namespace, "item."+key), c.translate(namespace, "block."+key)))
}

func firstText(values ...string) string {
	for _, value := range values {
		if value != "" {
			return value
		}
	}
	return ""
}

func (c *ClientCatalog) loadGunVariant(path string) (catalogItem, bool) {
	rest, ok := strings.CutPrefix(path, "data/")
	if !ok {
		return catalogItem{}, false
	}
	namespace, tail, ok := strings.Cut(rest, "/index/")
	group, file, slash := strings.Cut(tail, "/")
	variant := namespace + ":" + strings.TrimSuffix(file, ".json")
	id := taczVariantItems[group]
	if !ok || !slash || id == "" || !strings.HasSuffix(file, ".json") || !catalogID.MatchString(variant) {
		return catalogItem{}, false
	}
	var index gunVariant
	if decodeResource(c.res.resource(path), &index) != nil || index.Hidden ||
		(group == "guns" && index.ItemType != "" && index.ItemType != "modern_kinetic") {
		return catalogItem{}, false
	}
	name := cleanCatalogName(firstText(c.translate(namespace, index.Name), index.Name, variant))
	tab := index.Type
	if group == "ammo" {
		tab = "ammo"
	}
	validTab := false
	for _, candidate := range taczTabs {
		if candidate == tab {
			validTab = true
			break
		}
	}
	if !validTab {
		tab = "other"
	}
	tag := fmt.Sprintf("%s:%q", taczVariantTags[id], variant)
	if group == "guns" {
		fireMode := "UNKNOWN"
		if catalogID.MatchString(index.Data) {
			var data struct {
				FireMode []string `json:"fire_mode"`
			}
			if decodeResource(c.res.resource(assetPathForData(index.Data, "data/guns")), &data) == nil && len(data.FireMode) > 0 {
				switch mode := strings.ToUpper(data.FireMode[0]); mode {
				case "AUTO", "SEMI", "BURST":
					fireMode = mode
				}
			}
		}
		tag += fmt.Sprintf(",GunCurrentAmmoCount:0,HasBulletInBarrel:0b,GunFireMode:%q", fireMode)
	}
	texture := ""
	if catalogID.MatchString(index.Display) {
		var display struct {
			Slot string `json:"slot"`
		}
		_ = decodeResource(c.res.resource(assetPath(index.Display, "display/"+group, ".json")), &display)
		texture = display.Slot
	}
	stack := ItemStack{id, fmt.Sprintf("{id:%q,count:1,components:{\"minecraft:custom_data\":{%s}}}", id, tag)}
	return catalogItem{stack: stack, name: name, variant: variant, order: map[string]int{"tacz:" + tab: index.Sort}, texture: texture,
		search: strings.ToLower(name + " " + id + " " + variant)}, true
}

func assetPathForData(id, group string) string {
	namespace, path := splitAssetID(id)
	return "data/" + namespace + "/" + group + "/" + path + ".json"
}

func (c *ClientCatalog) Items(query, category string, requestedPage int) ItemPage {
	query = strings.ToLower(strings.TrimSpace(query))
	matched := make([]catalogItem, 0)
	for _, item := range c.items {
		_, inCategory := item.order[category]
		if (category == "" || inCategory) && strings.Contains(item.search, query) {
			matched = append(matched, item)
		}
	}
	if category != "" {
		sort.SliceStable(matched, func(i, j int) bool { return matched[i].order[category] < matched[j].order[category] })
	}
	page, pages, start, end := catalogWindow(len(matched), requestedPage, 45)
	out := ItemPage{Items: make([]ItemResult, 0, end-start), Total: len(matched), Page: page, Pages: pages, Categories: c.itemCategories}
	for _, item := range matched[start:end] {
		out.Items = append(out.Items, ItemResult{item.stack, item.name, 1, c.preview(item.stack.ItemID, item.name, item.variant, item.texture)})
	}
	return out
}

func (c *ClientCatalog) ItemPreviews(stacks []ItemStack) []ItemPreview {
	results := make([]ItemPreview, 0, len(stacks))
	for _, stack := range stacks {
		id := normalizeCatalogID(stack.ItemID)
		variant := ""
		if tag := taczVariantTags[id]; tag != "" {
			if _, part, ok := strings.Cut(stack.StackData, tag); ok {
				if _, value, ok := strings.Cut(part, ":"); ok {
					value = strings.TrimSpace(value)
					if len(value) > 1 && (value[0] == '"' || value[0] == '\'') {
						variant, _, _ = strings.Cut(value[1:], string(value[0]))
					}
				}
			}
		}
		if item, ok := c.variants[id+" "+variant]; ok {
			results = append(results, c.preview(id, item.name, item.variant, item.texture))
			continue
		}
		preview := c.preview(id, firstText(c.itemName(id), stack.ItemID), variant, "")
		if id == "" {
			preview.Problem = "物品 ID 无效"
		}
		results = append(results, preview)
	}
	return results
}

func normalizeCatalogID(id string) string {
	id = strings.TrimSpace(id)
	if !strings.Contains(id, ":") {
		id = "minecraft:" + id
	}
	if !catalogID.MatchString(id) {
		return ""
	}
	return id
}

func (c *ClientCatalog) preview(id, name, variant, texture string) ItemPreview {
	out := ItemPreview{Name: name, Variant: variant, Lines: []string{}}
	if id == "" {
		return out
	}
	key := "item " + id + " " + variant
	if old, ok := c.iconCache.Load(key); ok {
		out.Icon = old.(string)
		return out
	}
	if texture != "" {
		out.Icon = imageIcon(c.res.texture(assetPath(texture, "textures", ".png")))
	}
	if out.Icon == "" {
		out.Icon = c.itemIcon(id)
	}
	if out.Icon != "" {
		c.iconCache.Store(key, out.Icon)
	}
	return out
}

func (c *ClientCatalog) itemIcon(id string) string {
	ns, path := splitAssetID(id)
	textures := c.res.modelTextures(ns + ":item/" + path)
	sprite := image.NewNRGBA(image.Rect(0, 0, iconSide, iconSide))
	drawn := false
	for layer := range 5 {
		if ref := modelTexture(textures, fmt.Sprintf("layer%d", layer)); ref != "" {
			if img := c.res.texture(assetPath(ref, "textures", ".png")); img != nil {
				paintSprite(sprite, img, draw.Over)
				drawn = true
			}
		}
	}
	if drawn {
		return encodeIcon(sprite)
	}
	if texture := c.res.texture(assetPath(ns+":item/"+path, "textures", ".png")); texture != nil {
		return imageIcon(texture)
	}
	resolve := func(keys ...string) image.Image {
		if ref := modelTexture(textures, keys...); ref != "" {
			return c.res.texture(assetPath(ref, "textures", ".png"))
		}
		return nil
	}
	top := resolve("top", "up", "all", "end", "side", "particle", "texture")
	side := resolve("side", "east", "all", "particle", "texture")
	front := resolve("front", "south", "north", "side", "all", "particle", "texture")
	if top == nil {
		top = c.res.texture(assetPath(ns+":block/"+path, "textures", ".png"))
	}
	if side == nil {
		side = top
	}
	if front == nil {
		front = side
	}
	return cubeIcon(top, side, front)
}
