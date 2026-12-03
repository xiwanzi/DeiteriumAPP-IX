package httpapi

import "testing"

func TestLocalizePassItemName(t *testing.T) {
	cases := []struct {
		name     string
		raw      string
		itemID   string
		gunID    string
		snbt     string
		expected string
	}{
		{"vanilla diamond id", "minecraft:diamond", "minecraft:diamond", "", "", "钻石"},
		{"vanilla english name", "Diamond", "minecraft:diamond", "", "", "钻石"},
		{"weapon xp card", "item.deuterium_pve.weapon_xp_card_rare", "deuterium_pve:weapon_xp_card_rare", "", "", "高级武器经验卡"},
		{"new endfield material", "deuterium_materials:blue_iron_ore", "deuterium_materials:blue_iron_ore", "", "", "蓝铁矿"},
		{"new skill mastery", "Skill Mastery Material", "deuterium_materials:skill_mastery_material", "", "", "技能专精材料"},
		{"tacz gun via gunId", "tacz:modern_kinetic_gun", "tacz:modern_kinetic_gun", "cirno_ice:fn_evolys_cirno", "", "FN EVOLYS「琪露诺 · 完美冻结」"},
		{"tacz gun via snbt", "Modern Kinetic Gun", "tacz:modern_kinetic_gun", "", `{id:"tacz:modern_kinetic_gun",components:{"minecraft:custom_data":{GunId:"osprey:cronen_osprey"}}}`, "克罗南鱼鹰"},
		{"preserves custom chinese anvil name", "§6苍穹定制钻剑", "minecraft:diamond_sword", "", "", "苍穹定制钻剑"},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			got := localizePassItemName(tc.raw, tc.itemID, tc.gunID, tc.snbt)
			if got != tc.expected {
				t.Fatalf("localizePassItemName(%q,%q,%q) = %q, want %q", tc.raw, tc.itemID, tc.gunID, got, tc.expected)
			}
		})
	}
}
