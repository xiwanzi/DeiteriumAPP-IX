package dungeoneditor

import (
	"archive/zip"
	"bytes"
	"encoding/json"
	"errors"
	"io"
	"os"
	"path/filepath"
	"strings"
)

const bundledTaCZ = "assets/tacz/custom/tacz_default_gun/"
const resourceLimit = 8 << 20

type clientArchive struct {
	path string
	*zip.ReadCloser
}

type clientResources struct {
	archives       []clientArchive
	resources      map[string]*zip.File
	unpacked       map[string]string
	languages      map[string][]*zip.File
	attachmentTags map[string][]*zip.File
}

func openClientResources(paths []string) (*clientResources, error) {
	res := &clientResources{resources: make(map[string]*zip.File), unpacked: make(map[string]string), languages: make(map[string][]*zip.File), attachmentTags: make(map[string][]*zip.File)}
	for _, path := range paths {
		if err := res.indexArchive(path); err != nil {
			res.Close()
			return nil, err
		}
	}
	return res, nil
}

func (r *clientResources) indexArchive(path string) error {
	archive, err := zip.OpenReader(path)
	if err != nil {
		return err
	}
	r.archives = append(r.archives, clientArchive{path, archive})
	for _, entry := range archive.File {
		name := strings.TrimPrefix(entry.Name, bundledTaCZ)
		if entry.FileInfo().IsDir() || !catalogResource(name) {
			continue
		}
		delete(r.unpacked, name)
		r.resources[name] = entry
		if strings.Contains(name, "/tacz_tags/attachments/") {
			r.attachmentTags[name] = append(r.attachmentTags[name], entry)
		}
		if isLanguage(name) {
			r.languages[name] = append(r.languages[name], entry)
		}
	}
	return nil
}

func (r *clientResources) indexTaCZ(root string) error {
	if root == "" {
		return nil
	}
	root = filepath.Join(root, "tacz")
	packs, err := os.ReadDir(root)
	if errors.Is(err, os.ErrNotExist) {
		return nil
	}
	if err != nil {
		return err
	}
	for _, pack := range packs {
		path := filepath.Join(root, pack.Name())
		if pack.IsDir() {
			err = filepath.WalkDir(path, func(file string, entry os.DirEntry, failure error) error {
				if failure != nil {
					return failure
				}
				if !entry.Type().IsRegular() {
					return nil
				}
				relative, err := filepath.Rel(path, file)
				if err != nil {
					return err
				}
				if name := filepath.ToSlash(relative); catalogResource(name) {
					r.unpacked[name] = file
				}
				return nil
			})
		} else if strings.EqualFold(filepath.Ext(path), ".zip") {
			err = r.indexArchive(path)
		}
		if err != nil {
			return err
		}
	}
	return nil
}

func (r *clientResources) Close() error {
	var result error
	for _, archive := range r.archives {
		result = errors.Join(result, archive.Close())
	}
	return result
}

func isLanguage(path string) bool {
	return strings.HasPrefix(path, "assets/") && (strings.HasSuffix(path, "/lang/zh_cn.json") || strings.HasSuffix(path, "/lang/en_us.json"))
}

func catalogResource(path string) bool {
	if atlasResource(path) || isLanguage(path) {
		return true
	}
	if !strings.HasSuffix(path, ".json") {
		return false
	}
	if strings.HasPrefix(path, "assets/") {
		return strings.Contains(path, "/display/")
	}
	return strings.HasPrefix(path, "data/") && (strings.Contains(path, "/index/") || strings.Contains(path, "/data/guns/") || strings.Contains(path, "/tacz_tags/attachments/") || strings.Contains(path, "/machine_rigs/"))
}

func (r *clientResources) keys() map[string]struct{} {
	keys := make(map[string]struct{}, len(r.resources)+len(r.unpacked))
	for key := range r.resources {
		keys[key] = struct{}{}
	}
	for key := range r.unpacked {
		keys[key] = struct{}{}
	}
	return keys
}

func readLocalResource(path string) []byte {
	file, err := os.Open(path)
	if err != nil {
		return nil
	}
	defer file.Close()
	body, err := io.ReadAll(io.LimitReader(file, resourceLimit+1))
	if err != nil || len(body) > resourceLimit {
		return nil
	}
	return body
}

// decodeResource accepts the comments supported by the TaCZ resource loader.
func decodeResource(data []byte, dst any) error {
	if !json.Valid(data) && bytes.Contains(data, []byte("/")) {
		out := make([]byte, 0, len(data))
		quoted, escaped := false, false
		for i := 0; i < len(data); i++ {
			c := data[i]
			if quoted {
				out = append(out, c)
				if escaped {
					escaped = false
					continue
				}
				if c == '\\' {
					escaped = true
				}
				if c == '"' {
					quoted = false
				}
				continue
			}
			if c == '"' {
				quoted = true
			}
			if c == '/' && i+1 < len(data) {
				switch data[i+1] {
				case '/':
					for i+1 < len(data) && data[i+1] != '\n' {
						i++
					}
					out = append(out, ' ')
					continue
				case '*':
					end := bytes.Index(data[i+2:], []byte("*/"))
					if end < 0 {
						return errors.New("unterminated resource comment")
					}
					i += end + 3
					out = append(out, ' ')
					continue
				}
			}
			out = append(out, c)
		}
		data = out
	}
	return json.Unmarshal(data, dst)
}
