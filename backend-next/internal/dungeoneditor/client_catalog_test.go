package dungeoneditor

import (
	"bytes"
	"encoding/base64"
	"image/color"
	"image/png"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestClientCatalogUsesCreativeTabsAndNativePreviews(t *testing.T) {
	root := t.TempDir()
	client := filepath.Join(root, "client.jar")
	texture := atlasPNG(t, 16, 16, func(x, y int) color.NRGBA { return color.NRGBA{R: uint8(30 + x*8), G: uint8(y * 12), B: 100, A: 255} })
	skin := atlasPNG(t, 64, 64, func(x, y int) color.NRGBA { return color.NRGBA{R: uint8(x * 3), G: uint8(y * 3), B: 61, A: 255} })
	writeAtlasFixture(t, client, map[string][]byte{
		"assets/minecraft/lang/en_us.json":                               []byte(`{"block.minecraft.oak_log":"Oak Log"}`),
		"assets/minecraft/models/item/oak_log.json":                      []byte(`{"parent":"minecraft:block/oak_log"}`),
		"assets/minecraft/models/block/oak_log.json":                     []byte(`{"textures":{"side":"minecraft:block/oak_log","end":"minecraft:block/oak_log_top"}}`),
		"assets/minecraft/textures/block/oak_log.png":                    texture,
		"assets/minecraft/textures/block/oak_log_top.png":                texture,
		"assets/minecraft/textures/entity/zombie/husk.png":               skin,
		"assets/demo/models/item/friend_spawn_egg.json":                  []byte(`{}`),
		"assets/demo/lang/zh_cn.json":                                    []byte(`{"entity.demo.friend":"伙伴"}`),
		"data/demo/index/guns/example.json":                              []byte("{/* pack comment */\"name\":\"示例枪\", \"type\":\"rifle\", \"display\":\"demo:example\"}"),
		"assets/demo/display/guns/example.json":                          []byte(`{"slot":"demo:gun/example"}`),
		"assets/demo/textures/gun/example.png":                           texture,
		"data/addon/index/attachments/optic.json":                        []byte(`{"name":"外部瞄具","type":"scope"}`),
		"data/addon/index/attachments/internal.json":                     []byte(`{"name":"内部配件","hidden":true}`),
		"data/demo/tacz_tags/attachments/allow_attachments/example.json": []byte(`["#demo:optics"]`),
		"data/demo/tacz_tags/attachments/optics.json":                    []byte(`["demo:optic"]`),
	})
	hash := strings.Repeat("a", 40)
	for path, content := range map[string]string{
		filepath.Base(root) + ".json": `{"assetIndex":{"id":"17"}}`,
		"assets/indexes/17.json":      `{"objects":{"minecraft/lang/zh_cn.json":{"hash":"` + hash + `"}}}`,
		"assets/objects/aa/" + hash:   `{"block.minecraft.oak_log":"橡木原木","itemGroup.buildingBlocks":"建筑方块"}`,
	} {
		target := filepath.Join(root, filepath.FromSlash(path))
		if err := os.MkdirAll(filepath.Dir(target), 0755); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(target, []byte(content), 0644); err != nil {
			t.Fatal(err)
		}
	}
	atlas, err := OpenAtlas([]string{client})
	if err != nil {
		t.Fatal(err)
	}
	defer atlas.Close()
	catalog, err := OpenClientCatalog(atlas, root)
	if err != nil {
		t.Fatal(err)
	}

	items := catalog.Items("橡木", "minecraft:buildingBlocks", 0)
	if items.Total != 1 || items.Items[0].Name != "橡木原木" || len(items.Categories) == 0 || items.Categories[0].Name != "建筑方块" {
		t.Fatalf("unexpected item page: %+v", items)
	}
	verifyIcon(t, items.Items[0].Preview.Icon)
	entity, ok := catalog.Entity("minecraft:husk")
	if !ok || entity.Name != "尸壳" || entity.PreviewSource != "static" {
		t.Fatalf("unexpected entity: %+v", entity)
	}
	verifyIcon(t, entity.Preview)
	page := catalog.Entities("伙伴", "mods", "unknown", 0)
	if page.Total != 1 || page.Entries[0].ID != "demo:friend" {
		t.Fatalf("mod entity missing: %+v", page)
	}
	guns := catalog.Items("", "tacz:rifle", 0)
	if guns.Total != 1 || !strings.Contains(guns.Items[0].StackData, "GunId") {
		t.Fatalf("missing variant: %+v", guns)
	}
	verifyIcon(t, guns.Items[0].Preview.Icon)
	models := catalog.ShopModels()
	found := map[string]ShopModel{}
	for _, m := range models {
		found[m.Ref] = m
	}
	if len(models) != 2 || found["demo:example"].ItemID != "tacz:modern_kinetic_gun" ||
		found["demo:example"].Icon != "demo:textures/gun/example.png" ||
		found["addon:optic"].ItemID != "tacz:attachment" {
		t.Fatalf("unexpected shop models: %+v", models)
	}
	compatible := catalog.CompatibleGuns("demo:optic")
	if compatible.Total != 1 || compatible.Guns[0].Name != "示例枪" {
		t.Fatalf("compatibility: %+v", compatible)
	}

	// Verify bundled Deuterium-MMO-VFX entities load with static previews & anatomy parts
	hulk, ok := catalog.Entity("deuterium_mmo_vfx:automaton_hulk")
	if !ok || hulk.Name != "浩克重甲" || hulk.PreviewSource != "static" || len(hulk.AnatomyParts) < 8 {
		t.Fatalf("unexpected deuterium VFX entity: %+v", hulk)
	}
	verifyIcon(t, hulk.Preview)
	previews := 0
	for id, entry := range catalog.entities {
		if strings.HasPrefix(id, "deuterium_mmo_vfx:") && entry.PreviewSource == "static" {
			pixels, err := base64.StdEncoding.DecodeString(entry.Preview)
			if err != nil {
				t.Fatalf("%s: invalid raw base64: %v", id, err)
			}
			if _, err := png.Decode(bytes.NewReader(pixels)); err != nil {
				t.Fatalf("%s: invalid PNG: %v", id, err)
			}
			previews++
		}
	}
	if previews < 16 {
		t.Fatalf("expected at least 16 static machine previews, got %d", previews)
	}
	if len(hulk.DefaultDamageTypes) == 0 {
		t.Fatalf("expected defaultDamageTypes on automaton_hulk")
	}
	vfxPage := catalog.Entities("deuterium_mmo_vfx:", "mods", "monster", 0)
	if vfxPage.Total < 16 {
		t.Fatalf("expected 16 bundled deuterium_mmo_vfx entities, got %d", vfxPage.Total)
	}
}

func TestDynamicMachineRigMergesNewAnatomyParts(t *testing.T) {
	root := t.TempDir()
	client := filepath.Join(root, "client.jar")
	writeAtlasFixture(t, client, map[string][]byte{
		"data/deuterium_mmo_vfx/machine_rigs/cyborg_assault_walker.json": []byte(`{"bounds":{"HEAD":[0,0,0,1,1,1],"EXTRA_TURRET":[0,0,0,2,2,2]}}`),
	})
	atlas, err := OpenAtlas([]string{client})
	if err != nil {
		t.Fatal(err)
	}
	defer atlas.Close()
	catalog, err := OpenClientCatalog(atlas, root)
	if err != nil {
		t.Fatal(err)
	}
	walker, ok := catalog.Entity("deuterium_mmo_vfx:cyborg_assault_walker")
	if !ok {
		t.Fatalf("missing cyborg_assault_walker")
	}
	foundExtra := false
	for _, p := range walker.AnatomyParts {
		if p.ID == "extra_turret" {
			foundExtra = true
		}
	}
	if !foundExtra {
		t.Fatalf("expected dynamically merged part extra_turret, got %+v", walker.AnatomyParts)
	}
}

func verifyIcon(t *testing.T, data string) {
	t.Helper()
	pixels, err := base64.StdEncoding.DecodeString(data)
	if err != nil {
		t.Fatal(err)
	}
	image, err := png.Decode(bytes.NewReader(pixels))
	if err != nil {
		t.Fatal(err)
	}
	colors := map[color.RGBA]bool{}
	for y := image.Bounds().Min.Y; y < image.Bounds().Max.Y; y++ {
		for x := image.Bounds().Min.X; x < image.Bounds().Max.X; x++ {
			p := color.RGBAModel.Convert(image.At(x, y)).(color.RGBA)
			if p.A > 0 {
				colors[p] = true
			}
		}
	}
	if len(colors) <= 4 {
		t.Fatalf("preview lacks native texture pixels: got %d colors", len(colors))
	}
}
