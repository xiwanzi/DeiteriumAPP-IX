package httpapi

import (
	_ "embed"
	"encoding/json"
	"regexp"
	"strings"
	"sync"
)

//go:embed pass_zh_names.json
var passZhNamesRaw []byte

type passZhDictionary struct {
	Items map[string]string `json:"items"`
	Guns  map[string]string `json:"guns"`
}

var (
	passZhOnce sync.Once
	passZhDict passZhDictionary
	passFmtRe  = regexp.MustCompile(`§[0-9a-fk-orA-FK-OR]`)
	passSnbtID = regexp.MustCompile(`(?:GunId|AmmoId|AttachmentId|MeleeWeaponId)\s*:\s*"([a-z0-9_.-]+:[a-z0-9_./-]+)"`)
)

func loadPassZhDict() *passZhDictionary {
	passZhOnce.Do(func() {
		_ = json.Unmarshal(passZhNamesRaw, &passZhDict)
		if passZhDict.Items == nil {
			passZhDict.Items = map[string]string{}
		}
		if passZhDict.Guns == nil {
			passZhDict.Guns = map[string]string{}
		}
	})
	return &passZhDict
}

func containsCJK(s string) bool {
	for _, r := range s {
		if (r >= 0x4E00 && r <= 0x9FFF) || (r >= 0x3400 && r <= 0x4DBF) {
			return true
		}
	}
	return false
}

func extractTaczSubID(snbt string) string {
	if snbt == "" {
		return ""
	}
	m := passSnbtID.FindStringSubmatch(snbt)
	if len(m) == 2 {
		return strings.ToLower(strings.TrimSpace(m[1]))
	}
	return ""
}

// localizePassItemName resolves real Simplified Chinese (zh_cn) display names for vanilla,
// modded, Deuterium MMO, Endfield material, and TaCZ items while keeping any existing
// custom Chinese item display names intact.
func localizePassItemName(rawName, itemID, gunID, templateSnbt string) string {
	cleanName := strings.TrimSpace(passFmtRe.ReplaceAllString(rawName, ""))
	if cleanName != "" && containsCJK(cleanName) {
		return cleanName
	}
	dict := loadPassZhDict()

	subID := strings.ToLower(strings.TrimSpace(gunID))
	if subID == "" {
		subID = extractTaczSubID(templateSnbt)
	}
	if subID != "" {
		if zh, ok := dict.Guns[subID]; ok && zh != "" {
			return zh
		}
	}

	normItem := strings.ToLower(strings.TrimSpace(itemID))
	if normItem != "" {
		if zh, ok := dict.Items[normItem]; ok && zh != "" {
			return zh
		}
	}

	// Fallback if rawName itself is a translation key like item.namespace.path
	if strings.HasPrefix(cleanName, "item.") || strings.HasPrefix(cleanName, "block.") {
		parts := strings.SplitN(cleanName, ".", 3)
		if len(parts) == 3 {
			if zh, ok := dict.Items[strings.ToLower(parts[1]+":"+parts[2])]; ok && zh != "" {
				return zh
			}
		}
	}

	if cleanName != "" {
		return cleanName
	}
	return normItem
}
