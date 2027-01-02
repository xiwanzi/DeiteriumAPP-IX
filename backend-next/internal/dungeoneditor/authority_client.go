package dungeoneditor

import (
	"bytes"
	"context"
	"crypto/tls"
	"crypto/x509"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/url"
	"os"
	"strings"
	"time"
)

const authorityPrefix = "/api/pve/editor/v1"

type Authority interface {
	CurrentScene(context.Context, string) (SceneVersion, error)
	Review(context.Context, string, SceneVersion, json.RawMessage) (ReviewResult, error)
	Apply(context.Context, json.RawMessage) (Receipt, error)
}

type SceneSource interface {
	CurrentScene(context.Context, string) (SceneVersion, error)
	ReadScene(context.Context, string, SceneVersion) (SceneSnapshot, error)
}

type SceneSnapshot struct {
	SceneVersion
	Data    json.RawMessage `json:"scene"`
	Size    int             `json:"sizeBytes"`
	Updated int64           `json:"updatedAtEpochMillis"`
}

type AuthorityClient struct {
	root  string
	token string
	http  *http.Client
}

func NewAuthorityClient(root, token string, client *http.Client) (*AuthorityClient, error) {
	u, err := url.Parse(root)
	if err != nil || (u.Scheme != "https" && !(u.Scheme == "http" && (u.Hostname() == "localhost" || isLoopbackHost(u.Hostname())))) ||
		u.Host == "" || u.User != nil || u.RawQuery != "" || u.Fragment != "" ||
		(u.Path != "" && u.Path != "/") || strings.TrimSpace(token) == "" {
		return nil, fmt.Errorf("authority requires an HTTPS or loopback HTTP origin and token")
	}
	if client == nil {
		client = &http.Client{Timeout: 30 * time.Second}
	}
	connection := *client
	connection.CheckRedirect = func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }
	return &AuthorityClient{root: strings.TrimRight(root, "/") + authorityPrefix, token: token, http: &connection}, nil
}

func isLoopbackHost(host string) bool {
	ip := net.ParseIP(host)
	return ip != nil && ip.IsLoopback()
}

func NewAuthorityHTTPClient(caFile string) (*http.Client, error) {
	client := &http.Client{Timeout: 30 * time.Second}
	if strings.TrimSpace(caFile) == "" {
		return client, nil
	}
	pem, err := os.ReadFile(caFile)
	if err != nil {
		return nil, err
	}
	certs, err := x509.SystemCertPool()
	if err != nil {
		return nil, err
	}
	if !certs.AppendCertsFromPEM(pem) {
		return nil, errors.New("invalid authority CA")
	}
	transport := http.DefaultTransport.(*http.Transport).Clone()
	transport.TLSClientConfig = &tls.Config{MinVersion: tls.VersionTLS12, RootCAs: certs}
	client.Transport = transport
	return client, nil
}

func (c *AuthorityClient) request(ctx context.Context, method, path string, query url.Values, body []byte, limit int64) ([]byte, error) {
	requestURL := c.root + path
	if q := query.Encode(); q != "" {
		requestURL += "?" + q
	}
	req, err := http.NewRequestWithContext(ctx, method, requestURL, bytes.NewReader(body))
	if err != nil {
		return nil, err
	}
	req.Header.Set("Authorization", "Bearer "+c.token)
	if len(body) > 0 {
		req.Header.Set("Content-Type", "application/json")
	}
	response, err := c.http.Do(req)
	if err != nil {
		return nil, fmt.Errorf("%w: %w", ErrUnavailable, err)
	}
	defer response.Body.Close()
	switch response.StatusCode {
	case http.StatusNotFound:
		return nil, ErrNotFound
	case http.StatusConflict:
		return nil, ErrConflict
	case http.StatusBadRequest:
		if strings.HasSuffix(path, "/encounters") || strings.HasSuffix(path, "/loot/base") {
			var reason struct {
				Message string `json:"message"`
			}
			if json.NewDecoder(io.LimitReader(response.Body, 2048)).Decode(&reason) == nil && len(reason.Message) > 0 && len(reason.Message) <= 640 {
				return nil, fmt.Errorf("%w: %s", ErrInvalid, reason.Message)
			}
			return nil, fmt.Errorf("%w: 请检查副本参数、出生点数量和掉落范围", ErrInvalid)
		}
		if strings.HasSuffix(path, "/loot") {
			return nil, fmt.Errorf("%w: 请检查副本类型、已发布的箱池、物品、数量和概率", ErrInvalid)
		}
	}
	if response.StatusCode < 200 || response.StatusCode >= 300 {
		return nil, fmt.Errorf("%w: HTTP %d", ErrUnavailable, response.StatusCode)
	}
	data, err := io.ReadAll(io.LimitReader(response.Body, limit+1))
	if err != nil || int64(len(data)) > limit {
		return nil, fmt.Errorf("%w: invalid response size", ErrUnavailable)
	}
	return data, nil
}

func (c *AuthorityClient) json(ctx context.Context, method, path string, query url.Values, body []byte, out any, limit int64) error {
	data, err := c.request(ctx, method, path, query, body, limit)
	if err != nil {
		return err
	}
	if err := json.Unmarshal(data, out); err != nil {
		return fmt.Errorf("%w: invalid JSON", ErrUnavailable)
	}
	return nil
}

func authorityDungeonPath(id string) string { return "/dungeons/" + url.PathEscape(id) }

func (c *AuthorityClient) Templates(ctx context.Context) ([]Seed, error) {
	var out struct {
		Dungeons []Seed `json:"dungeons"`
	}
	err := c.json(ctx, http.MethodGet, "/dungeons", nil, nil, &out, 32<<20)
	return out.Dungeons, err
}

func (c *AuthorityClient) CurrentScene(ctx context.Context, id string) (SceneVersion, error) {
	var version SceneVersion
	err := c.json(ctx, http.MethodGet, authorityDungeonPath(id)+"/scene/version", nil, nil, &version, 16<<10)
	if err == nil && (version.Revision < 0 || !validSHA256Hex(version.SHA)) {
		err = ErrUnavailable
	}
	return version, err
}

func (c *AuthorityClient) ReadScene(ctx context.Context, id string, version SceneVersion) (SceneSnapshot, error) {
	var out SceneSnapshot
	query := url.Values{"sha256": {version.SHA}}
	err := c.json(ctx, http.MethodGet, authorityDungeonPath(id)+"/scene", query, nil, &out, 96<<20)
	if err == nil && (out.SceneVersion != version || len(out.Data) == 0 || out.Data[0] != '{') {
		err = ErrConflict
	}
	return out, err
}

func (c *AuthorityClient) Review(ctx context.Context, id string, version SceneVersion, content json.RawMessage) (ReviewResult, error) {
	body, err := json.Marshal(struct {
		Scene   SceneVersion    `json:"scene"`
		Content json.RawMessage `json:"content"`
	}{version, content})
	if err != nil {
		return ReviewResult{}, err
	}
	var result ReviewResult
	err = c.json(ctx, http.MethodPost, authorityDungeonPath(id)+"/reviews", nil, body, &result, 1<<20)
	if err == nil && result.Issues == nil {
		err = ErrUnavailable
	}
	return result, err
}

func (c *AuthorityClient) Apply(ctx context.Context, payload json.RawMessage) (Receipt, error) {
	var receipt Receipt
	err := c.json(ctx, http.MethodPost, "/publications", nil, payload, &receipt, 1<<20)
	return receipt, err
}

func (c *AuthorityClient) Catalog(ctx context.Context, method, resource string, query url.Values, body []byte) ([]byte, error) {
	switch resource {
	case "prefabs", "entities", "entities/status", "entities/lookup", "entities/names", "item-catalog", "item-compatible-guns", "item-previews":
		return c.request(ctx, method, "/catalog/"+resource, query, body, 16<<20)
	default:
		return nil, ErrNotFound
	}
}

func (c *AuthorityClient) Healthy(ctx context.Context) bool {
	_, err := c.request(ctx, http.MethodGet, "/health", nil, nil, 16<<10)
	return err == nil
}

func (c *AuthorityClient) Dialogue(ctx context.Context, id string) ([]byte, error) {
	return c.request(ctx, http.MethodGet, authorityDungeonPath(id)+"/dialogue-library", nil, nil, 4<<20)
}

func (c *AuthorityClient) Image(ctx context.Context, hash string) ([]byte, error) {
	if !validSHA256Hex(hash) {
		return nil, ErrNotFound
	}
	data, err := c.request(ctx, http.MethodGet, "/images/"+hash, nil, nil, 2<<20)
	if err == nil && Digest(data) != hash {
		return nil, ErrUnavailable
	}
	return data, err
}

func validSHA256Hex(sha string) bool {
	if len(sha) != 64 {
		return false
	}
	for _, char := range sha {
		if (char < '0' || char > '9') && (char < 'a' || char > 'f') {
			return false
		}
	}
	return true
}
