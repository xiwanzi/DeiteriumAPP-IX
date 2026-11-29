package dungeoneditor

import (
	"bytes"
	"encoding/json"
	"errors"
	"image"
	"image/color"
	"image/png"
	"log"
	"math"
	"sort"
	"sync"
)

const maxAtlasSide = 4096

type Atlas struct {
	mu sync.Mutex
	*clientResources
	key  string
	info AtlasInfo
	png  []byte
}

type AtlasInfo struct {
	TileSize int              `json:"tileSize"`
	Columns  int              `json:"columns"`
	Width    int              `json:"atlasWidth"`
	Height   int              `json:"atlasHeight"`
	Blocks   map[string]Faces `json:"blocks"`
}

type Faces struct {
	Top    int    `json:"top"`
	Bottom int    `json:"bottom"`
	Side   int    `json:"side"`
	Tint   string `json:"tint,omitempty"`
}

func OpenAtlas(paths []string) (*Atlas, error) {
	resources, err := openClientResources(paths)
	if err != nil {
		return nil, err
	}
	return &Atlas{clientResources: resources}, nil
}

func (a *Atlas) Build(hash string, scene json.RawMessage) (AtlasInfo, []byte, error) {
	if a == nil || len(a.resources) == 0 {
		return AtlasInfo{}, nil, ErrUnavailable
	}
	a.mu.Lock()
	defer a.mu.Unlock()
	if a.png != nil && hash == a.key {
		return a.info, a.png, nil
	}
	var snapshot struct {
		Sections []struct {
			Palette []string `json:"palette"`
		} `json:"sections"`
	}
	if err := json.Unmarshal(scene, &snapshot); err != nil {
		return AtlasInfo{}, nil, err
	}
	set := map[string]bool{}
	for _, part := range snapshot.Sections {
		for _, state := range part.Palette {
			set[state] = true
		}
	}
	if len(set) > 4096 {
		return AtlasInfo{}, nil, ErrInvalid
	}
	states := make([]string, 0, len(set))
	for state := range set {
		states = append(states, state)
	}
	sort.Strings(states)

	textures := []image.Image{missingTexture()}
	indices := map[string]int{}
	modelCache := map[string]map[string]string{}
	findTile := func(candidates ...string) int {
		for _, texture := range candidates {
			if texture == "" {
				continue
			}
			path := assetPath(texture, "textures", ".png")
			index, known := indices[path]
			if !known {
				if source := a.texture(path); source != nil {
					index = len(textures)
					textures = append(textures, source)
				}
				indices[path] = index
			}
			if index != 0 {
				return index
			}
		}
		return 0
	}

	info := AtlasInfo{TileSize: 16, Blocks: make(map[string]Faces, len(states))}
	missing := 0
	for _, state := range states {
		name, properties := parseBlockState(state)
		namespace, path := splitAssetID(name)
		if namespace == "minecraft" && (path == "air" || path == "cave_air" || path == "void_air") {
			info.Blocks[state] = Faces{}
			continue
		}
		model := a.blockModel(name, properties)
		if model == "" {
			model = namespace + ":block/" + path
		}
		value, cached := modelCache[model]
		if !cached {
			value = a.modelTextures(model)
			modelCache[model] = value
		}

		base := namespace + ":block/" + path
		var tint string
		switch namespace + ":" + path {
		case "minecraft:water":
			base = "minecraft:block/water_still"
			tint = "#3f76e4"
		case "minecraft:lava":
			base = "minecraft:block/lava_still"
		}
		side := findTile(modelTexture(value, "side", "north", "all", "particle", "end", "texture"),
			base+"_side", base, base+"_top")
		top := findTile(modelTexture(value, "top", "up", "all", "side", "particle", "end"), base+"_top")
		bottom := findTile(modelTexture(value, "bottom", "down", "all", "side", "particle", "end"), base+"_bottom")
		if side == 0 {
			side = top
		}
		if top == 0 {
			top = side
		}
		if bottom == 0 {
			bottom = top
		}
		if side == 0 {
			missing++
		}
		info.Blocks[state] = Faces{Top: top, Bottom: bottom, Side: side, Tint: tint}
	}

	for _, texture := range textures {
		bounds := texture.Bounds()
		for info.TileSize < max(bounds.Dx(), bounds.Dy()) {
			info.TileSize *= 2
		}
	}
	info.Columns = int(math.Ceil(math.Sqrt(float64(len(textures)))))
	info.Width = info.Columns * info.TileSize
	info.Height = ((len(textures) + info.Columns - 1) / info.Columns) * info.TileSize
	if info.Width > maxAtlasSide || info.Height > maxAtlasSide {
		return AtlasInfo{}, nil, errors.New("native block texture atlas is larger than 4096 pixels")
	}

	out := image.NewNRGBA(image.Rect(0, 0, info.Width, info.Height))
	for index, source := range textures {
		tile := info.TileSize
		x, y := index%info.Columns*tile, index/info.Columns*tile
		bounds := source.Bounds()
		for dy := range tile {
			for dx := range tile {
				out.Set(x+dx, y+dy, source.At(bounds.Min.X+dx*bounds.Dx()/tile, bounds.Min.Y+dy*bounds.Dy()/tile))
			}
		}
	}
	var buffer bytes.Buffer
	if err := png.Encode(&buffer, out); err != nil {
		return AtlasInfo{}, nil, err
	}
	log.Printf("built block atlas: %d states, %d native textures, %d unresolved states, %dx%d (tile %d)",
		len(states), len(textures)-1, missing, info.Width, info.Height, info.TileSize)
	a.key, a.info, a.png = hash, info, buffer.Bytes()
	return a.info, a.png, nil
}

func missingTexture() image.Image {
	tile := image.NewNRGBA(image.Rect(0, 0, 16, 16))
	for y := range 16 {
		for x := range 16 {
			shade := color.NRGBA{R: 30, G: 30, B: 30, A: 255}
			if (x/4+y/4)%2 == 1 {
				shade = color.NRGBA{R: 200, G: 40, B: 200, A: 255}
			}
			tile.SetNRGBA(x, y, shade)
		}
	}
	return tile
}
