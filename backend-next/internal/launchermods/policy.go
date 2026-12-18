package launchermods

import (
	"archive/zip"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"regexp"
	"strings"

	"github.com/pelletier/go-toml/v2"
)

var errBadJar = errors.New("官方 JAR 格式无效")

type Mod struct {
	ID      string `toml:"modId" json:"id"`
	Version string `toml:"version" json:"version"`
}

var modID = regexp.MustCompile(`^[a-z][a-z0-9_.-]{0,127}$`)
var hexHash = regexp.MustCompile(`^[0-9a-f]{64}$`)

func readMods(reader io.ReaderAt, n int64) ([]Mod, error) {
	z, err := zip.NewReader(reader, n)
	if errors.Is(err, zip.ErrFormat) {
		return nil, errBadJar
	}
	if err != nil {
		return nil, err
	}
	read := func(name string) []byte {
		f, err := z.Open(name)
		if err != nil {
			return nil
		}
		defer f.Close()
		data, err := io.ReadAll(io.LimitReader(f, 1<<20+1))
		if err != nil || len(data) > 1<<20 {
			return nil
		}
		return data
	}
	var mods = []Mod{}
	implementation := ""
	for _, line := range strings.Split(string(read("META-INF/MANIFEST.MF")), "\n") {
		k, v, _ := strings.Cut(line, ":")
		if strings.EqualFold(k, "Implementation-Version") {
			implementation = strings.TrimSpace(v)
			break
		}
	}
	add := func(m Mod) {
		if !modID.MatchString(m.ID) {
			return
		}
		if m.Version == "${file.jarVersion}" {
			m.Version = implementation
		}
		if strings.Contains(m.Version, "${") || len(m.Version) > 128 {
			m.Version = ""
		}
		mods = append(mods, m)
	}
	for _, name := range []string{"META-INF/neoforge.mods.toml", "META-INF/mods.toml"} {
		var doc struct {
			Mods []Mod `toml:"mods"`
		}
		if toml.Unmarshal(read(name), &doc) == nil {
			for _, m := range doc.Mods {
				add(m)
			}
		}
		if len(mods) > 0 {
			return mods, nil
		}
	}
	var fabric Mod
	if json.Unmarshal(read("fabric.mod.json"), &fabric) == nil {
		add(fabric)
	}
	return mods, nil
}

type Rule struct {
	Action  string `json:"action"`
	Enabled bool   `json:"enabled"`
	ID      string `json:"modId"`
	Exact   string `json:"version"`
	Min     string `json:"minVersion"`
	Max     string `json:"maxVersion"`
	SHA     string `json:"sha256"`
	Reason  string `json:"reason"`
	Advice  string `json:"advice"`
}
type Hit struct {
	Rule  int    `json:"rule"`
	Path  string `json:"path"`
	Block bool   `json:"block"`
}

var numeric = regexp.MustCompile(`^[0-9]{1,9}(\.[0-9]{1,9}){0,7}$`)

func compare(x, y string) int {
	a, b := strings.Split(x, "."), strings.Split(y, ".")
	for i := 0; i < max(len(a), len(b)); i++ {
		left, right := "", ""
		if i < len(a) {
			left = strings.TrimLeft(a[i], "0")
		}
		if i < len(b) {
			right = strings.TrimLeft(b[i], "0")
		}
		if len(left) != len(right) {
			return len(left) - len(right)
		}
		if left != right {
			return strings.Compare(left, right)
		}
	}
	return 0
}
func (r Rule) valid() bool {
	if r.Action != "warn" && r.Action != "block" || strings.TrimSpace(r.Reason) == "" || len(r.Reason) > 1000 || len(r.Advice) > 1000 || r.Action == "warn" && strings.TrimSpace(r.Advice) == "" {
		return false
	}
	if r.ID != "" && !modID.MatchString(r.ID) || r.SHA != "" && !hexHash.MatchString(r.SHA) {
		return false
	}
	if r.ID == "" {
		return r.SHA != "" && r.Min == "" && r.Max == "" && r.Exact == ""
	}
	if r.Exact != "" {
		return len(r.Exact) <= 128 && r.Exact == strings.TrimSpace(r.Exact) && r.Min == "" && r.Max == ""
	}
	return (r.Min == "" || numeric.MatchString(r.Min)) && (r.Max == "" || numeric.MatchString(r.Max)) && (r.Min == "" || r.Max == "" || compare(r.Min, r.Max) < 0)
}
func (r Rule) mayMatch(f File) bool {
	if !r.Enabled || r.SHA != "" && r.SHA != f.SHA {
		return false
	}
	if r.ID == "" {
		return true
	}
	for _, mod := range f.Mods {
		if mod.ID != r.ID {
			continue
		}
		// Err on the side of protecting official files with unresolved versions.
		if mod.Version == "" {
			return true
		}
		if r.Exact != "" {
			if mod.Version == r.Exact {
				return true
			}
			continue
		}
		if !numeric.MatchString(mod.Version) || (r.Min == "" || compare(mod.Version, r.Min) >= 0) && (r.Max == "" || compare(mod.Version, r.Max) < 0) {
			return true
		}
	}
	return false
}
func Preview(m *Manifest, rules []Rule) (hits []Hit, blocked bool, err error) {
	if rules == nil || len(rules) > 200 {
		return nil, false, errors.New("规则数量无效，最多 200 条")
	}
	hits = []Hit{}
	for i, r := range rules {
		if !r.valid() {
			return nil, false, fmt.Errorf("第 %d 条规则无效，请检查 ID、版本、摘要和说明", i+1)
		}
		for _, f := range m.Files {
			if r.mayMatch(f) {
				block := r.Action == "block"
				hits = append(hits, Hit{i + 1, f.Path, block})
				blocked = blocked || block
			}
		}
	}
	return
}
