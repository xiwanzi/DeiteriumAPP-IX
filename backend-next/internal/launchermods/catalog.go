// Package launchermods projects McPatch metadata onto the top-level game mods.
// A file's identity and lifetime are independent of its current TAR location.
package launchermods

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"hash/crc64"
	"io"
	"os"
	"regexp"
	"slices"
	"strings"
)

type Index struct {
	Label    string `json:"label"`
	Filename string `json:"filename"`
	Offset   int64  `json:"offset"`
	Length   int64  `json:"length"`
}
type Source struct {
	Archive string `json:"archive"`
	Offset  int64  `json:"offset"`
	Total   int64  `json:"total"`
}
type Identity struct {
	Path  string `json:"path"`
	SHA   string `json:"sha256"`
	Since int    `json:"since"`
}
type Retired struct {
	Identity
	Until int `json:"until"` // exclusive
}
type File struct {
	Identity
	Size           int64 `json:"size"`
	invalidArchive bool  // Transient. Moves preserve it until the final active set is known.
	Required       bool  `json:"required"`
	Mods           []Mod `json:"mods"`
}
type Manifest struct {
	Schema  int               `json:"schema"`
	Version string            `json:"version"`
	Labels  []string          `json:"labels"`
	Files   []File            `json:"files"`
	Sources map[string]Source `json:"sources"`
	History []Retired         `json:"history"`
}
type Change struct {
	Operation, Path, From, To, Hash string
	Len                             int64
	Offset                          *int64
}
type metadata struct {
	Label   string
	Changes []Change
}
type ReadRange func(context.Context, Source, int64) (io.ReadCloser, error)

var labelPattern = regexp.MustCompile("^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$")
var filePattern = regexp.MustCompile("(?i)^mods/[^/\\\\:*?\"<>|\\x00-\\x1f]+[.]jar$")
var archivePattern = regexp.MustCompile(`^[A-Za-z0-9][A-Za-z0-9._+-]{0,139}\.tar$`)

func ValidRange(src Source, n int64) bool {
	return archivePattern.MatchString(src.Archive) && src.Offset >= 0 && n > 0 && n <= src.Total && src.Offset <= src.Total-n
}

// McPatch stores an array (several labels can share a metadata range).
func readMetadata(ctx context.Context, read ReadRange, entry Index, total int64) ([]metadata, error) {
	src := Source{entry.Filename, entry.Offset, total}
	if entry.Length > 32<<20 || !ValidRange(src, entry.Length) {
		return nil, errors.New("McPatch 元数据范围无效")
	}
	r, err := read(ctx, src, entry.Length)
	if err != nil {
		return nil, err
	}
	defer r.Close()
	buf, err := io.ReadAll(io.LimitReader(r, entry.Length+1))
	var metas []metadata
	if err != nil || int64(len(buf)) != entry.Length || json.Unmarshal(buf, &metas) != nil || len(metas) == 0 {
		return nil, errors.New("McPatch 元数据不完整")
	}
	return metas, nil
}

// Build reuses an already verified prefix. Passing nil rebuilds all locations,
// including when importing a separately archived baseline.
func Build(ctx context.Context, idx []Index, sizes map[string]int64, prev *Manifest, read ReadRange, optional map[string]bool) (*Manifest, error) {
	if len(idx) == 0 {
		return nil, errors.New("空更新链")
	}
	m := &Manifest{Schema: 1, Version: idx[len(idx)-1].Label, Sources: map[string]Source{}, History: []Retired{}}
	active := map[string]File{}
	positions := map[string]int{}
	for i, e := range idx {
		if _, dup := positions[e.Label]; dup || !labelPattern.MatchString(e.Label) {
			return nil, errors.New("资源版本重复或无效")
		}
		m.Labels = append(m.Labels, e.Label)
		positions[e.Label] = i
	}
	start := 0
	if prev != nil {
		start = len(prev.Labels)
		if prev.Schema != 1 || start > len(idx) || !slices.Equal(prev.Labels, m.Labels[:start]) {
			return nil, errors.New("资源更新链与已发布版本不一致")
		}
		for _, f := range prev.Files {
			active[strings.ToLower(f.Path)] = f
		}
		for h, src := range prev.Sources {
			m.Sources[h] = src
		}
		m.History = append(m.History, prev.History...)
	}
	retire := func(key string, i int) {
		if old, ok := active[key]; ok {
			if old.Since < i {
				m.History = append(m.History, Retired{old.Identity, i})
			}
			delete(active, key)
		}
	}
	next := start
	for i := start; i < len(idx); i++ {
		if i < next {
			continue
		}
		entry := idx[i]
		total := sizes[entry.Filename]
		metas, err := readMetadata(ctx, read, entry, total)
		if err != nil {
			return nil, fmt.Errorf("%s：%w", entry.Label, err)
		}
		for _, meta := range metas {
			pos, exists := positions[meta.Label]
			if !exists || meta.Changes == nil || pos > next || idx[pos].Filename != entry.Filename {
				return nil, errors.New("更新包版本顺序或归属不符")
			}
			if pos < next {
				continue
			}
			for _, c := range meta.Changes {
				path := strings.ReplaceAll(c.Path, "\\", "/")
				key := strings.ToLower(path)
				switch c.Operation {
				case "delete-directory":
					if strings.TrimSuffix(key, "/") == "mods" {
						for k := range active {
							retire(k, pos)
						}
					}
				case "delete-file":
					retire(key, pos)
				case "move-file":
					from := strings.ToLower(strings.ReplaceAll(c.From, "\\", "/"))
					to := strings.ReplaceAll(c.To, "\\", "/")
					if !filePattern.MatchString(from) && !filePattern.MatchString(to) {
						continue
					}
					f, ok := active[from]
					if !ok || !filePattern.MatchString(to) {
						return nil, fmt.Errorf("模组移动来源无法确认：%s", c.From)
					}
					retire(from, pos)
					retire(strings.ToLower(to), pos)
					f.Path, f.Since = to, pos
					active[strings.ToLower(to)] = f
				case "update-file":
					if !filePattern.MatchString(path) {
						if strings.HasPrefix(key, "mods/") && strings.HasSuffix(key, ".jar") {
							return nil, fmt.Errorf("不支持的模组路径：%s", path)
						}
						continue
					}
					if c.Offset == nil || c.Len > 2<<30 {
						return nil, errors.New("模组文件范围无效")
					}
					src := Source{entry.Filename, *c.Offset, total}
					f, err := inspect(ctx, read, src, c.Len, c.Hash)
					if err != nil {
						return nil, fmt.Errorf("%s / %s：%w", meta.Label, path, err)
					}
					f.Path, f.Since = path, pos
					if old, ok := active[key]; ok && old.Path != path {
						return nil, fmt.Errorf("模组路径大小写冲突：%s", path)
					}
					retire(key, pos)
					active[key] = f
					m.Sources[f.SHA] = src
				case "create-directory":
				default:
					return nil, fmt.Errorf("未知的 McPatch 操作：%s", c.Operation)
				}
			}
			next++
		}
		if next <= i {
			return nil, errors.New("更新包缺少对应版本记录")
		}
	}
	if len(active) == 0 {
		return nil, errors.New("官方模组清单为空，请核对打包目录")
	}
	sources := map[string]Source{}
	for _, f := range active {
		if f.invalidArchive {
			return nil, fmt.Errorf("%s / %s：%w", m.Labels[f.Since], f.Path, errBadJar)
		}
		src := m.Sources[f.SHA]
		if !ValidRange(src, f.Size) || sizes[src.Archive] != src.Total {
			return nil, fmt.Errorf("来源失效：%s", f.Path)
		}
		sources[f.SHA] = src
		f.Required = !optional[f.SHA]
		for _, mod := range f.Mods {
			if optional[mod.ID] {
				f.Required = false
			}
		}
		m.Files = append(m.Files, f)
	}
	m.Sources = sources
	slices.SortFunc(m.Files, func(a, b File) int { return strings.Compare(a.Path, b.Path) })
	return m, nil
}

var xz = crc64.MakeTable(crc64.ECMA)
var sdlcTable = func() (table [256]uint16) {
	for i := range table {
		v := uint16(i)
		for range 8 {
			if v&1 != 0 {
				v = v>>1 ^ 0x8408
			} else {
				v >>= 1
			}
		}
		table[i] = v
	}
	return
}()

type sdlc uint16

func (c *sdlc) Write(p []byte) (int, error) {
	v := uint16(*c)
	for _, b := range p {
		v = v>>8 ^ sdlcTable[byte(v)^b]
	}
	*c = sdlc(v)
	return len(p), nil
}

// Stream one member to a temporary ReaderAt. Never hold a full archive in RAM.
func inspect(ctx context.Context, read ReadRange, src Source, n int64, expected string) (File, error) {
	var f File
	if !ValidRange(src, n) {
		return f, errors.New("模组超出更新包范围")
	}
	r, err := read(ctx, src, n)
	if err != nil {
		return f, err
	}
	defer r.Close()
	tmp, err := os.CreateTemp("", "ix-mod-*")
	if err != nil {
		return f, err
	}
	defer os.Remove(tmp.Name())
	defer tmp.Close()
	h := sha256.New()
	a, b := crc64.New(xz), sdlc(0xffff)
	count, err := io.Copy(io.MultiWriter(tmp, h, a, &b), io.LimitReader(r, n+1))
	if err != nil || count != n || fmt.Sprintf("%016x_%04x", a.Sum64(), ^uint16(b)) != expected {
		return f, errors.New("文件长度或 McPatch 校验值不符")
	}
	f.SHA, f.Size = hex.EncodeToString(h.Sum(nil)), n
	f.Mods, err = readMods(tmp, n)
	// A historic entry can be a broken JAR but still have a valid McPatch
	// identity. Keep its SHA for safe retirement. Never ignore a read or CRC failure.
	if errors.Is(err, errBadJar) {
		f.invalidArchive = true
		return f, nil
	}
	return f, err
}

// Only newly referenced active content needs an OSS range read.
func Verify(ctx context.Context, m, prev *Manifest, read ReadRange) error {
	checked := map[string]bool{}
	for _, f := range m.Files {
		src := m.Sources[f.SHA]
		if checked[f.SHA] || prev != nil && prev.Sources[f.SHA] == src {
			continue
		}
		r, err := read(ctx, src, f.Size)
		if err != nil {
			return fmt.Errorf("%s：%w", f.Path, err)
		}
		h := sha256.New()
		n, err := io.Copy(h, io.LimitReader(r, f.Size+1))
		r.Close()
		if err != nil || n != f.Size || hex.EncodeToString(h.Sum(nil)) != f.SHA {
			return fmt.Errorf("OSS 模组内容不一致：%s", f.Path)
		}
		checked[f.SHA] = true
	}
	return nil
}
