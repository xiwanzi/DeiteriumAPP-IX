package dungeoneditor

import (
	"archive/zip"
	"bytes"
	"encoding/json"
	"image"
	"image/color"
	"image/png"
	"os"
	"path/filepath"
	"testing"
)

func TestAtlasUsesClientModelsAndPackTexture(t *testing.T) {
	brown := color.NRGBA{R: 130, G: 80, B: 30, A: 255}
	red := color.NRGBA{R: 200, A: 255}
	blue := color.NRGBA{B: 190, A: 255}
	green := color.NRGBA{G: 170, A: 255}
	yellow := color.NRGBA{R: 250, G: 240, A: 255}
	base := filepath.Join(t.TempDir(), "version.jar")
	pack := filepath.Join(t.TempDir(), "resourcepack.zip")
	writeAtlasFixture(t, base, map[string][]byte{
		"assets/demo/blockstates/lamp.json":    []byte(`{"variants":{"axis=x,lit=false":{"model":"demo:block/plain"},"lit=true,axis=x":[{"model":"demo:block/lit"}]}}`),
		"assets/demo/models/block/lit.json":    []byte(`{"parent":"demo:block/casing","textures":{"cap":"demo:block/lamp_glow","wall":"demo:block/lamp_side"}}`),
		"assets/demo/models/block/casing.json": []byte(`{"textures":{"top":"#cap","bottom":"demo:block/lamp_bottom","north":"#wall"}}`),
		"assets/demo/models/block/plain.json":  []byte(`{"textures":{"all":"demo:block/lamp_bottom"}}`),
		"assets/demo/textures/block/lamp_glow.png": atlasPNG(t, 32, 32, func(x, _ int) color.NRGBA {
			if x == 0 {
				return red
			}
			return brown
		}),
		"assets/demo/textures/block/lamp_side.png":   atlasPNG(t, 16, 16, func(_, _ int) color.NRGBA { return red }),
		"assets/demo/textures/block/lamp_bottom.png": atlasPNG(t, 16, 16, func(_, _ int) color.NRGBA { return brown }),
		"assets/minecraft/textures/block/water_still.png": atlasPNG(t, 16, 64, func(_, y int) color.NRGBA {
			if y < 16 {
				return green
			}
			return yellow
		}),
		"assets/minecraft/textures/block/water_still.png.mcmeta": []byte(`{"animation":{}}`),
	})
	writeAtlasFixture(t, pack, map[string][]byte{
		"assets/demo/textures/block/lamp_side.png": atlasPNG(t, 16, 16, func(_, _ int) color.NRGBA { return blue }),
	})
	atlas, err := OpenAtlas([]string{base, pack})
	if err != nil {
		t.Fatal(err)
	}
	defer atlas.Close()

	const lit = `{Name:"demo:lamp",Properties:{lit:"true",axis:"x"}}`
	const plain = "demo:lamp[axis=x,lit=false]"
	const water = `{Name:"minecraft:water",Properties:{level:"0"}}`
	scene, err := json.Marshal(map[string]any{"sections": []map[string]any{{"palette": []string{lit, plain, water}}}})
	if err != nil {
		t.Fatal(err)
	}
	info, data, err := atlas.Build("scene", scene)
	if err != nil {
		t.Fatal(err)
	}
	if info.TileSize != 32 || len(info.Blocks) != 3 {
		t.Fatalf("native resolution or exact palette aliases missing: %+v", info)
	}
	image, err := png.Decode(bytes.NewReader(data))
	if err != nil {
		t.Fatal(err)
	}
	assertTile := func(tile, x, y int, want color.NRGBA) {
		t.Helper()
		if tile == 0 {
			t.Fatal("native texture resolved to missing tile")
		}
		got := color.NRGBAModel.Convert(image.At(tile%info.Columns*info.TileSize+x, tile/info.Columns*info.TileSize+y))
		if got != want {
			t.Fatalf("tile %d pixel (%d,%d): %v, want %v", tile, x, y, got, want)
		}
	}
	on := info.Blocks[lit]
	assertTile(on.Top, 0, 0, red)
	assertTile(on.Top, 1, 0, brown)
	assertTile(on.Bottom, 0, 0, brown)
	assertTile(on.Side, 0, 0, blue)
	assertTile(info.Blocks[plain].Side, 0, 0, brown)
	assertTile(info.Blocks[water].Side, 0, 31, green)
	if info.Blocks[water].Tint != "#3f76e4" {
		t.Fatal("water tint missing")
	}
}

func writeAtlasFixture(t *testing.T, path string, entries map[string][]byte) {
	t.Helper()
	file, err := os.Create(path)
	if err != nil {
		t.Fatal(err)
	}
	archive := zip.NewWriter(file)
	for path, content := range entries {
		entry, err := archive.Create(path)
		if err != nil {
			t.Fatal(err)
		}
		if _, err := entry.Write(content); err != nil {
			t.Fatal(err)
		}
	}
	if err := archive.Close(); err != nil {
		t.Fatal(err)
	}
	if err := file.Close(); err != nil {
		t.Fatal(err)
	}
}

func atlasPNG(t *testing.T, width, height int, sample func(x, y int) color.NRGBA) []byte {
	t.Helper()
	texture := image.NewNRGBA(image.Rect(0, 0, width, height))
	for y := range height {
		for x := range width {
			texture.SetNRGBA(x, y, sample(x, y))
		}
	}
	var out bytes.Buffer
	if err := png.Encode(&out, texture); err != nil {
		t.Fatal(err)
	}
	return out.Bytes()
}
