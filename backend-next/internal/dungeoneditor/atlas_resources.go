package dungeoneditor

import (
	"archive/zip"
	"bytes"
	"encoding/json"
	"image"
	"image/png"
	"io"
	"strings"
)

func atlasResource(name string) bool {
	relative, ok := strings.CutPrefix(name, "assets/")
	if !ok {
		return false
	}
	_, path, _ := strings.Cut(relative, "/")
	switch {
	case strings.HasPrefix(path, "blockstates/"), strings.HasPrefix(path, "models/"):
		return strings.HasSuffix(path, ".json")
	case strings.HasPrefix(path, "textures/"):
		return strings.HasSuffix(path, ".png") || strings.HasSuffix(path, ".png.mcmeta")
	default:
		return false
	}
}

func splitAssetID(id string) (string, string) {
	namespace, path, ok := strings.Cut(id, ":")
	if !ok {
		return "minecraft", id
	}
	return namespace, path
}

func assetPath(id, group, extension string) string {
	namespace, path := splitAssetID(id)
	return "assets/" + namespace + "/" + group + "/" + path + extension
}

func (a *clientResources) resource(path string) []byte {
	if file := a.unpacked[path]; file != "" {
		return readLocalResource(file)
	}
	entry := a.resources[path]
	if entry == nil {
		return nil
	}
	return readArchiveEntry(entry)
}

func readArchiveEntry(entry *zip.File) []byte {
	const limit = resourceLimit
	if entry.UncompressedSize64 > limit {
		return nil
	}
	file, err := entry.Open()
	if err != nil {
		return nil
	}
	defer file.Close()
	data, err := io.ReadAll(io.LimitReader(file, limit+1))
	if err != nil || len(data) > limit {
		return nil
	}
	return data
}

func (a *clientResources) texture(path string) image.Image {
	data := a.resource(path)
	config, err := png.DecodeConfig(bytes.NewReader(data))
	if err != nil || config.Width > maxAtlasSide || config.Height > maxAtlasSide {
		return nil
	}
	decoded, err := png.Decode(bytes.NewReader(data))
	if err != nil {
		return nil
	}
	var metadata struct {
		Animation map[string]json.RawMessage `json:"animation"`
	}
	if json.Unmarshal(a.resource(path+".mcmeta"), &metadata) == nil && metadata.Animation != nil {
		bounds := decoded.Bounds()
		size := min(bounds.Dx(), bounds.Dy())
		if cropper, ok := decoded.(interface {
			SubImage(image.Rectangle) image.Image
		}); ok {
			return cropper.SubImage(image.Rectangle{Min: bounds.Min, Max: bounds.Min.Add(image.Pt(size, size))})
		}
	}
	return decoded
}
