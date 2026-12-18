package launchermods

import (
	"archive/zip"
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"hash/crc64"
	"io"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"
)

func jarBytes(t *testing.T) []byte {
	var out bytes.Buffer
	z := zip.NewWriter(&out)
	w, _ := z.Create("META-INF/neoforge.mods.toml")
	fmt.Fprint(w, "[[mods]]\nmodId='demo'\nversion='${file.jarVersion}'\n[[mods]]\nmodId='second'\nversion='1.9'")
	w, _ = z.Create("META-INF/MANIFEST.MF")
	fmt.Fprint(w, "Implementation-Version: 1.10.0\r\n")
	if err := z.Close(); err != nil {
		t.Fatal(err)
	}
	return out.Bytes()
}
func TestIncrementalAndRearchive(t *testing.T) {
	ctx := context.Background()
	data := jarBytes(t)
	crc := sdlc(65535)
	crc.Write(data)
	sum := fmt.Sprintf("%016x_%04x", crc64.Checksum(data, xz), ^uint16(crc))
	start := int64(512)
	op := Change{Operation: "update-file", Path: "mods/a.jar", Offset: &start, Len: int64(len(data)), Hash: sum}
	archives := map[string][]byte{}
	sizes := map[string]int64{}
	pack := func(label string, changes ...Change) Index {
		meta, _ := json.Marshal([]metadata{{label, changes}})
		raw := append(make([]byte, start), data...)
		entry := Index{label, label + ".tar", int64(len(raw)), int64(len(meta))}
		archives[entry.Filename] = append(raw, meta...)
		sizes[entry.Filename] = int64(len(archives[entry.Filename]))
		return entry
	}
	reads := 0
	get := func(ctx context.Context, src Source, n int64) (io.ReadCloser, error) {
		reads++
		return io.NopCloser(bytes.NewReader(archives[src.Archive][src.Offset : src.Offset+n])), nil
	}
	first := pack("base", op)
	prev, err := Build(ctx, []Index{first}, sizes, nil, get, nil)
	if err != nil {
		t.Fatal(err)
	}
	if !slices.Equal(prev.Files[0].Mods, []Mod{{"demo", "1.10.0"}, {"second", "1.9"}}) {
		t.Fatal(prev.Files)
	}
	if err = Verify(ctx, prev, nil, get); err != nil {
		t.Fatal(err)
	}
	reads = 0
	second := pack("next", Change{Operation: "move-file", From: op.Path, To: "mods/b.jar"})
	m, err := Build(ctx, []Index{first, second}, sizes, prev, get, map[string]bool{"demo": true})
	if err != nil {
		t.Fatal(err)
	}
	if err = Verify(ctx, m, prev, get); err != nil || reads != 1 || m.Files[0].Required || len(m.History) != 1 || m.History[0].Until != 1 {
		t.Fatalf("incremental: %+v reads %d err %v", m, reads, err)
	}
	start = 2048
	op.Path = "mods/b.jar"
	next := pack("repacked", op)
	fresh, err := Build(ctx, []Index{next}, sizes, nil, get, nil)
	if err != nil || fresh.Files[0].SHA != m.Files[0].SHA || fresh.Sources[m.Files[0].SHA].Offset != 2048 {
		t.Fatal("rearchive", err)
	}
	archives[next.Filename][2048] ^= 1
	if Verify(ctx, fresh, nil, get) == nil {
		t.Fatal("bad OSS data")
	}
	if _, err := Build(ctx, []Index{next}, sizes, nil, get, nil); err == nil {
		t.Fatal("corrupted member")
	}
	last := pack("final", Change{Operation: "delete-file", Path: "mods/b.jar"})
	if _, err := Build(ctx, []Index{first, second, last}, sizes, m, get, nil); err == nil {
		t.Fatal("accidental empty release")
	}
}
func TestPolicyBounds(t *testing.T) {
	m := &Manifest{Files: []File{{Identity: Identity{SHA: strings.Repeat("a", 64)}, Mods: []Mod{{"demo", "1.10"}}}}}
	r := Rule{ID: "demo", Min: "1.9", Max: "1.11", Action: "block", Reason: "fixture", Enabled: true}
	for i, want := range []bool{true, false, false, false, true} {
		switch i {
		case 1:
			r.Max = "1.10.0"
		case 2:
			r.Max = ""
			r.Enabled = false
		case 3:
			r.Enabled = true
			r.SHA = strings.Repeat("b", 64)
		case 4:
			r.ID = ""
			r.Min = ""
			r.SHA = m.Files[0].SHA
		}
		if _, got, err := Preview(m, []Rule{r}); err != nil || got != want {
			t.Fatal(i, err, got)
		}
	}
	r.SHA = ""
	if _, _, err := Preview(m, []Rule{r}); err == nil {
		t.Fatal("unconstrained block accepted")
	}
}

// Optional offline QA fixture: 187 unchanged JARs plus the original 203/204
// TAR files. No network, no game directory writes and no credentials.
func TestOffline204(t *testing.T) {
	dir := os.Getenv("IX_MOD_FIXTURE")
	if dir == "" {
		t.Skip("offline 204 fixture not supplied")
	}
	read := func(name string, v any) {
		raw, err := os.ReadFile(filepath.Join(dir, name))
		if err != nil {
			t.Fatal(err)
		}
		if err = json.Unmarshal(raw, v); err != nil {
			t.Fatal(err)
		}
	}
	var idx []Index
	var audit []struct {
		File   string
		Size   int64
		Passed bool
	}
	var sums map[string]string
	var locations struct{ Files map[string][]json.RawMessage }
	read("go-index.json", &idx)
	read("update-index.json", &audit)
	read("mods-204.json", &sums)
	read("official-ranges.json", &locations)
	sizes := map[string]int64{}
	for _, a := range audit {
		if a.Passed {
			sizes[a.File] = a.Size
		}
	}
	if len(idx) != 219 || idx[len(idx)-1].Label != "0.0.204-dev" {
		t.Fatal("unexpected release")
	}
	prev := &Manifest{Schema: 1, Sources: map[string]Source{}, Version: "0.0.202-dev"}
	for _, e := range idx[:len(idx)-2] {
		prev.Labels = append(prev.Labels, e.Label)
	}
	for path, values := range locations.Files {
		var src Source
		var n int64
		json.Unmarshal(values[0], &src.Archive)
		json.Unmarshal(values[1], &src.Offset)
		json.Unmarshal(values[2], &n)
		src.Total = sizes[src.Archive]
		if src.Archive == "0.0.204-dev.tar" {
			continue
		}
		file, err := os.Open(filepath.Join(dir, path))
		if err != nil {
			t.Fatal(err)
		}
		h := sha256.New()
		size, err := io.Copy(h, file)
		if err != nil || size != n {
			t.Fatal(path, err)
		}
		meta, err := readMods(file, n)
		file.Close()
		if err != nil {
			t.Fatal(path, err)
		}
		sha := hex.EncodeToString(h.Sum(nil))
		prev.Sources[sha] = src
		prev.Files = append(prev.Files, File{Identity: Identity{Path: path, SHA: sha}, Size: n, Required: true, Mods: meta})
	}
	get := func(ctx context.Context, src Source, n int64) (io.ReadCloser, error) {
		p, err := os.Open(filepath.Join(dir, src.Archive))
		if err != nil {
			return nil, err
		}
		return struct {
			io.Reader
			io.Closer
		}{io.NewSectionReader(p, src.Offset, n), p}, nil
	}
	for _, n := range []int{len(idx) - 1, len(idx)} {
		current, err := Build(t.Context(), idx[:n], sizes, prev, get, nil)
		if err != nil {
			t.Fatal(err)
		}
		if err = Verify(t.Context(), current, prev, get); err != nil {
			t.Fatal(err)
		}
		if len(current.Files) != 188 {
			t.Fatal(len(current.Files))
		}
		raw, _ := json.Marshal(current)
		if root := os.Getenv("IX_MOD_QA_OUTPUT"); root != "" {
			if err = os.WriteFile(filepath.Join(root, current.Version+".json"), raw, 0600); err != nil {
				t.Fatal(err)
			}
		}
		t.Log(current.Version, len(current.Files), len(raw))
		prev = current
	}
	unknown := 0
	for _, f := range prev.Files {
		if len(f.Mods) == 0 {
			unknown++
		}
		if sums[f.Path[5:]] != f.SHA {
			t.Fatal("SHA mismatch", f.Path)
		}
	}
	t.Log("all SHA-256 matched, without top-level ID", unknown)
}

// A broken container can be valid McPatch history, but never an active JAR.
func TestBrokenJarHistoryRequiresVerifiedRetirement(t *testing.T) {
	blocks := map[string][]byte{}
	sizes := map[string]int64{}
	path := "mods/legacy.jar"
	put := func(label string, data []byte) Index {
		offset := int64(512)
		b := sdlc(65535)
		b.Write(data)
		change := Change{Operation: "update-file", Path: path, Offset: &offset, Len: int64(len(data)),
			Hash: fmt.Sprintf("%016x_%04x", crc64.Checksum(data, xz), ^uint16(b))}
		metadataBytes, err := json.Marshal([]metadata{{Label: label, Changes: []Change{change}}})
		if err != nil {
			t.Fatal(err)
		}
		name := label + ".tar"
		raw := append(make([]byte, offset), data...)
		entry := Index{Label: label, Filename: name, Offset: int64(len(raw)), Length: int64(len(metadataBytes))}
		blocks[name] = append(raw, metadataBytes...)
		sizes[name] = int64(len(blocks[name]))
		return entry
	}
	read := func(ctx context.Context, s Source, n int64) (io.ReadCloser, error) {
		return io.NopCloser(bytes.NewReader(blocks[s.Archive][s.Offset : s.Offset+n])), nil
	}
	broken := []byte("archived truncated member")
	bad, good := put("old", broken), put("replacement", jarBytes(t))
	if _, err := Build(context.Background(), []Index{bad}, sizes, nil, read, nil); !errors.Is(err, errBadJar) {
		t.Fatalf("invalid live member: %v", err)
	}
	m, err := Build(context.Background(), []Index{bad, good}, sizes, nil, read, nil)
	if err != nil {
		t.Fatal(err)
	}
	if len(m.Files) != 1 || len(m.History) != 1 || m.History[0].SHA != fmt.Sprintf("%x", sha256.Sum256(broken)) || m.History[0].Until != 1 || m.Files[0].Since != 1 {
		t.Fatal("lost historic ownership")
	}
	blocks[bad.Filename][512] ^= 1
	if _, err = Build(context.Background(), []Index{bad, good}, sizes, nil, read, nil); err == nil {
		t.Fatal("corrupt checksum accepted")
	}
}
