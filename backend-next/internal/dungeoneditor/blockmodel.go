package dungeoneditor

import (
	"encoding/json"
	"regexp"
	"sort"
	"strings"
)

var (
	snbtName  = regexp.MustCompile(`\bName["']?\s*:\s*(?:"([^"]+)"|'([^']+)'|([^,}\s]+))`)
	snbtProps = regexp.MustCompile(`\bProperties["']?\s*:\s*\{([^{}]*)\}`)
)

func parseBlockState(state string) (string, map[string]string) {
	state = strings.TrimSpace(state)
	if strings.HasPrefix(state, "{") {
		var name string
		if match := snbtName.FindStringSubmatch(state); match != nil {
			for _, value := range match[1:] {
				if value != "" {
					name = value
					break
				}
			}
		}
		if match := snbtProps.FindStringSubmatch(state); match != nil {
			return name, stateProperties(match[1])
		}
		return name, nil
	}
	if name, properties, hasProperties := strings.Cut(state, "["); hasProperties {
		return name, stateProperties(strings.TrimSuffix(properties, "]"))
	}
	return state, nil
}

func stateProperties(data string) map[string]string {
	out := make(map[string]string)
	for _, property := range strings.Split(data, ",") {
		key, value, ok := strings.Cut(property, "=")
		if !ok {
			key, value, ok = strings.Cut(property, ":")
		}
		if ok {
			out[strings.Trim(strings.TrimSpace(key), "\"'")] = strings.Trim(strings.TrimSpace(value), "\"'")
		}
	}
	return out
}

type blockStateFile struct {
	Variants  map[string]json.RawMessage `json:"variants"`
	Multipart []struct {
		Apply json.RawMessage `json:"apply"`
	} `json:"multipart"`
}

func (a *clientResources) blockModel(name string, properties map[string]string) string {
	var state blockStateFile
	if json.Unmarshal(a.resource(assetPath(name, "blockstates", ".json")), &state) != nil {
		return ""
	}

	// Property order in a palette entry is independent of its order in a variant selector.
	keys := make([]string, 0, len(state.Variants))
	for key := range state.Variants {
		keys = append(keys, key)
	}
	sort.Strings(keys)
	best, specificity, fallback := "", -1, ""
	for _, key := range keys {
		model := firstModel(state.Variants[key])
		if model == "" {
			continue
		}
		if fallback == "" {
			fallback = model
		}
		wanted := stateProperties(key)
		matches := true
		for property, value := range wanted {
			if properties[property] != value {
				matches = false
				break
			}
		}
		if matches && len(wanted) > specificity {
			best, specificity = model, len(wanted)
		}
	}
	if best != "" {
		return best
	}
	if fallback != "" {
		return fallback
	}
	for _, part := range state.Multipart {
		if model := firstModel(part.Apply); model != "" {
			return model
		}
	}
	return ""
}

type modelRef struct {
	Model string `json:"model"`
}

func firstModel(data json.RawMessage) string {
	if len(data) > 0 && data[0] == '[' {
		var alternatives []modelRef
		if json.Unmarshal(data, &alternatives) == nil {
			for _, alternative := range alternatives {
				if alternative.Model != "" {
					return alternative.Model
				}
			}
		}
		return ""
	}
	var model modelRef
	_ = json.Unmarshal(data, &model)
	return model.Model
}

func (a *clientResources) modelTextures(model string) map[string]string {
	textures := make(map[string]string)
	for range 24 {
		if model == "" {
			break
		}
		var layer struct {
			Parent   string            `json:"parent"`
			Textures map[string]string `json:"textures"`
		}
		if json.Unmarshal(a.resource(assetPath(model, "models", ".json")), &layer) != nil {
			break
		}
		for key, value := range layer.Textures {
			if _, exists := textures[key]; !exists {
				textures[key] = value
			}
		}
		model = layer.Parent
	}
	return textures
}

func modelTexture(textures map[string]string, keys ...string) string {
	for _, key := range keys {
		value := textures[key]
		for depth := 0; strings.HasPrefix(value, "#") && depth < 12; depth++ {
			value = textures[value[1:]]
		}
		if value != "" && !strings.HasPrefix(value, "#") {
			return value
		}
	}
	return ""
}
