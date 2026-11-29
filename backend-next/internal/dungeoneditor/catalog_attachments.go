package dungeoneditor

import "strings"

type GunIcon struct {
	Name string `json:"name"`
	Icon string `json:"icon,omitempty"`
}

type CompatibleGuns struct {
	Guns  []GunIcon `json:"guns"`
	Total int       `json:"total"`
}

func (c *ClientCatalog) loadAttachmentTags(keys map[string]struct{}) {
	c.attachmentTags = map[string][]string{}
	c.gunTags = []string{}
	for _, path := range sortedCatalogPaths(keys) {
		if !strings.Contains(path, "/tacz_tags/attachments/") {
			continue
		}
		add := func(body []byte) {
			var entries []string
			if decodeResource(body, &entries) == nil {
				c.attachmentTags[path] = append(c.attachmentTags[path], entries...)
			}
		}
		for _, entry := range c.res.attachmentTags[path] {
			add(readArchiveEntry(entry))
		}
		if file := c.res.unpacked[path]; file != "" {
			add(readLocalResource(file))
		}
		if strings.Contains(path, "/tacz_tags/attachments/allow_attachments/") {
			c.gunTags = append(c.gunTags, path)
		}
	}
}

func (c *ClientCatalog) attachmentMatches(path, wanted string, visited map[string]bool, depth int) bool {
	if depth > 32 || visited[path] {
		return false
	}
	visited[path] = true
	for _, value := range c.attachmentTags[path] {
		if tag, ok := strings.CutPrefix(value, "#"); ok {
			if catalogID.MatchString(tag) && c.attachmentMatches(assetPathForData(tag, "tacz_tags/attachments"), wanted, visited, depth+1) {
				return true
			}
		} else if value == wanted {
			return true
		}
	}
	return false
}

func (c *ClientCatalog) CompatibleGuns(attachment string) CompatibleGuns {
	out := CompatibleGuns{Guns: []GunIcon{}}
	if !catalogID.MatchString(attachment) {
		return out
	}
	for _, path := range c.gunTags {
		ns, file, _ := strings.Cut(strings.TrimPrefix(path, "data/"), "/tacz_tags/attachments/allow_attachments/")
		gun := ns + ":" + strings.TrimSuffix(file, ".json")
		item, ok := c.variants["tacz:modern_kinetic_gun "+gun]
		if !ok || !c.attachmentMatches(path, attachment, map[string]bool{}, 0) {
			continue
		}
		out.Total++
		if len(out.Guns) < 48 {
			preview := c.preview(item.stack.ItemID, item.name, item.variant, item.texture)
			out.Guns = append(out.Guns, GunIcon{Name: item.name, Icon: preview.Icon})
		}
	}
	return out
}
