package supply

import "strings"

// Only encoded bytes leave the editor. Existing published revisions keep their bindings.
const (
	MaxUploadBytes = 160 << 10
	MaxRailBytes   = 20 << 10
	MaxTitleBytes  = 64 << 10
)

var ModelKeys = []string{"printstream", "scarlet", "gilded-rain", "perfect-freeze", "tacz-ai_awp", "tacz-m249", "tacz-scar_h", "tacz-m1014", "tacz-ak47", "tacz-m4a1", "tacz-hk_mp5a5", "tacz-glock_17", "tacz-ump45", "tacz-sks_tactical"}

// Bundled artwork names are capabilities, not arbitrary resource paths supplied by a browser.
func BuiltinArtwork() map[string]string {
	out := map[string]string{
		"builtin-ticket":  "ticket.png",
		"builtin-hero-up": "pool-up.png", "builtin-hero-vector": "pool-up-vector.png", "builtin-hero-standard": "pool-standard-1.png",
		"builtin-rail-up": "rail-up.png", "builtin-rail-vector": "rail-up-vector.png", "builtin-rail-standard": "rail-standard-1.png",
	}
	for _, key := range ModelKeys {
		detailFile := "weapons/" + key + ".png"
		if key == "printstream" {
			detailFile = "detail/printstream.png"
		}
		out["builtin-detail-"+key] = detailFile
		folder := "fallback/"
		if strings.HasPrefix(key, "tacz-") {
			folder = "weapons/"
		}
		out["builtin-fallback-"+key] = folder + key + ".png"
	}
	return out
}

func (d Definition) AllArtwork() []string {
	seen := map[string]bool{}
	out := []string{}
	appendArt := func(a Artwork) {
		for _, id := range []string{a.Hero, a.Rail, a.TitleImage, a.Detail, a.Fallback} {
			if id != "" && !seen[id] {
				out = append(out, id)
				seen[id] = true
			}
		}
	}
	appendArt(d.Art)
	appendArt(Artwork{Detail: d.TicketArt})
	for _, reward := range d.Rewards {
		appendArt(reward.Art)
	}
	return out
}
