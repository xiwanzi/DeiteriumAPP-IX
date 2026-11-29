package dungeoneditor

import (
	"bytes"
	"encoding/base64"
	"image/png"
	"os"
	"path/filepath"
	"regexp"
	"strings"
)

const maxPNG = 2 << 20

var hashPattern = regexp.MustCompile("^[a-f0-9]{64}$")

type Images struct{ dir string }

type Image struct {
	Hash   string `json:"contentHash"`
	Width  int    `json:"width"`
	Height int    `json:"height"`
	Size   int    `json:"byteSize"`
}

func NewImages(dir string) *Images { return &Images{dir: dir} }

func (s *Images) Put(value string) (Image, error) {
	value = strings.TrimPrefix(value, "data:image/png;base64,")
	if value == "" || len(value) > base64.StdEncoding.EncodedLen(maxPNG) {
		return Image{}, ErrInvalid
	}
	data, err := base64.StdEncoding.DecodeString(value)
	if err != nil || len(data) > maxPNG {
		return Image{}, ErrInvalid
	}
	info, err := png.DecodeConfig(bytes.NewReader(data))
	if err != nil || info.Width < 1 || info.Height < 1 || info.Width > 4096 || info.Height > 4096 || info.Width*info.Height > 8_388_608 {
		return Image{}, ErrInvalid
	}
	if _, err := png.Decode(bytes.NewReader(data)); err != nil {
		return Image{}, ErrInvalid
	}
	hash := Digest(data)
	if err := os.MkdirAll(s.dir, 0755); err != nil {
		return Image{}, err
	}
	file, err := os.CreateTemp(s.dir, "image-*.tmp")
	if err != nil {
		return Image{}, err
	}
	defer os.Remove(file.Name())
	_, writeErr := file.Write(data)
	closeErr := file.Close()
	if writeErr != nil {
		return Image{}, writeErr
	}
	if closeErr != nil {
		return Image{}, closeErr
	}
	if err := os.Rename(file.Name(), filepath.Join(s.dir, hash+".png")); err != nil {
		return Image{}, err
	}
	return Image{Hash: hash, Width: info.Width, Height: info.Height, Size: len(data)}, nil
}

func (s *Images) Read(hash string) ([]byte, error) {
	if !hashPattern.MatchString(hash) {
		return nil, ErrNotFound
	}
	data, err := os.ReadFile(filepath.Join(s.dir, hash+".png"))
	if os.IsNotExist(err) {
		return nil, ErrNotFound
	}
	return data, err
}
