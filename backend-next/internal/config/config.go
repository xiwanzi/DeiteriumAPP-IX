package config

import (
	"crypto/subtle"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"errors"
	"io"
	"net"
	"net/url"
	"os"
	"regexp"
	"strings"

	"github.com/xiwanzi/DeuteriumAPP/backend-next/internal/store"
)

var NodeID = regexp.MustCompile(`^[a-z][a-z0-9_-]{0,31}$`)

type Node struct {
	ID                   string `json:"id"`
	TokenSHA256          string `json:"tokenSha256"`
	VehicleTokenSHA256   string `json:"vehicleTokenSha256,omitempty"`
	Chat                 bool   `json:"chat"`
	ItemPrefix           string `json:"itemPrefix"`
	ClaimEnabled         bool   `json:"claimEnabled"`
	InventoryDomain      string `json:"inventoryDomain"`
	CompatibilityProfile string `json:"compatibilityProfile,omitempty"`
	MailCluster          string `json:"mailCluster,omitempty"`
	Economy              bool   `json:"economy,omitempty"`
}

type DungeonEditorConfig struct {
	DataDir              string   `json:"dataDir,omitempty"`
	ResourcesDir         string   `json:"resourcesDir,omitempty"`
	ResourceArchives     []string `json:"resourceArchives,omitempty"`
	AuthorityURL         string   `json:"authorityUrl,omitempty"`
	AuthorityNode        string   `json:"authorityNode,omitempty"`
	AuthorityCA          string   `json:"authorityCa,omitempty"`
	AuthorityTokenSHA256 string   `json:"authorityTokenSha256,omitempty"`
	AuthorityToken       string   `json:"-"`
}

type Config struct {
	BackupAgents                []BackupAgent       `json:"backupAgents,omitempty"`
	DungeonEditor               DungeonEditorConfig `json:"dungeonEditor,omitempty"`
	SupplyEditorTokenSHA256     string              `json:"supplyEditorTokenSha256,omitempty"`
	SupplyEditorNode            string      `json:"supplyEditorNode,omitempty"`
	ItemCatalogURL              string      `json:"itemCatalogUrl,omitempty"`
	ItemCatalogToken            string      `json:"-"`
	YSMIdentityTokenSHA256      string      `json:"ysmIdentityTokenSha256,omitempty"`
	YSMAdminURL                 string      `json:"ysmAdminUrl,omitempty"`
	YSMAdminOrigin              string      `json:"ysmAdminOrigin,omitempty"`
	Concurrency                 Concurrency `json:"concurrency,omitempty"`
	AdmissionApplicationURL     string      `json:"admissionApplicationUrl,omitempty"`
	AdmissionPublicOrigin       string      `json:"admissionPublicOrigin,omitempty"`
	AdmissionGatewayTokenSHA256 string      `json:"admissionGatewayTokenSha256,omitempty"`
	SMTPKey                     []byte      `json:"-"`
	DMEventToken                string      `json:"-"`
	Listen                      string      `json:"listen"`
	PublicOrigin                string      `json:"publicOrigin"`
	AdditionalPublicOrigins     []string    `json:"additionalPublicOrigins,omitempty"`
	Development                 bool        `json:"development"`
	SeedSupplySamples           bool        `json:"seedSupplySamples,omitempty"`
	StaticWebDir                string      `json:"staticWebDir,omitempty"`
	TrustedProxyCIDRs           []string    `json:"trustedProxyCidrs"`
	Nodes                       []Node      `json:"nodes"`
}

func Load(path string) (Config, error) {
	var c Config
	f, err := os.Open(path)
	if err != nil {
		return c, err
	}
	defer f.Close()
	d := json.NewDecoder(io.LimitReader(f, 65537))
	d.DisallowUnknownFields()
	if err = d.Decode(&c); err != nil {
		return c, errors.New("invalid service configuration")
	}
	var extra any
	if d.Decode(&extra) != io.EOF {
		return c, errors.New("trailing service configuration")
	}
	if raw := os.Getenv("DEUTERIUM_SMTP_KEY"); raw != "" {
		c.SMTPKey, err = base64.StdEncoding.DecodeString(raw)
		if err != nil || len(c.SMTPKey) != 32 {
			return c, errors.New("DEUTERIUM_SMTP_KEY must be base64 encoding of 32 random bytes")
		}
	}
	c.DMEventToken = os.Getenv("DEUTERIUM_DM_EVENT_TOKEN")
	c.ItemCatalogToken = strings.TrimSpace(os.Getenv("DEUTERIUM_ITEM_CATALOG_TOKEN"))
	c.DungeonEditor.AuthorityToken = strings.TrimSpace(os.Getenv("DEUTERIUM_DUNGEON_AUTHORITY_TOKEN"))
	return c, c.Validate()
}

func (c Config) Validate() error {
	if err := c.validateBackupAgents(); err != nil {
		return err
	}
	if c.YSMIdentityTokenSHA256 != "" {
		v, err := hex.DecodeString(c.YSMIdentityTokenSHA256)
		if err != nil || len(v) != 32 {
			return errors.New("ysmIdentityTokenSha256 must be a SHA-256 digest")
		}
	}
	if c.DMEventToken != "" && (len(c.DMEventToken) < 32 || len(c.DMEventToken) > 256 || strings.ContainsAny(c.DMEventToken, " \r\n\t")) {
		return errors.New("DEUTERIUM_DM_EVENT_TOKEN must contain 32-256 non-whitespace bytes")
	}
	if err := c.ValidateYSM(); err != nil {
		return err
	}
	if err := c.Concurrency.Validate(); err != nil {
		return err
	}
	if c.AdmissionApplicationURL != "" {
		u, err := url.Parse(c.AdmissionApplicationURL)
		if err != nil || u.Host == "" || u.User != nil || u.RawQuery != "" || u.Fragment != "" || u.Scheme+"://"+u.Host != c.AdmissionPublicOrigin {
			return errors.New("admissionApplicationUrl must belong to admissionPublicOrigin")
		}
	}
	if c.AdmissionPublicOrigin != "" {
		origin, err := url.Parse(c.AdmissionPublicOrigin)
		if err != nil || origin.Host == "" || origin.User != nil || origin.Path != "" || origin.RawQuery != "" || origin.Fragment != "" || (origin.Scheme != "https" && !(c.Development && origin.Scheme == "http" && loopback(origin.Hostname()))) {
			return errors.New("admissionPublicOrigin must be an exact HTTPS origin")
		}
	}
	if c.AdmissionGatewayTokenSHA256 != "" {
		hash, err := hex.DecodeString(c.AdmissionGatewayTokenSHA256)
		if err != nil || len(hash) != 32 || c.AdmissionGatewayTokenSHA256 != strings.ToLower(c.AdmissionGatewayTokenSHA256) {
			return errors.New("invalid admission gateway credential hash")
		}
		for _, n := range c.Nodes {
			if n.TokenSHA256 == c.AdmissionGatewayTokenSHA256 {
				return errors.New("admission gateway requires a separate credential")
			}
		}
	}
	for _, origin := range c.PublicOrigins() {
		u, err := url.Parse(origin)
		if err != nil || u.Host == "" || u.User != nil || origin != u.Scheme+"://"+u.Host || strings.ContainsAny(u.Hostname(), "*?[]\\") {
			return errors.New("public origins must be exact origins without paths or wildcards")
		}
		if u.Scheme != "https" && (!c.Development || u.Scheme != "http" || !loopback(u.Hostname())) {
			return errors.New("HTTPS public origin required")
		}
	}
	host, _, err := net.SplitHostPort(c.Listen)
	if err != nil {
		return errors.New("listen must be host:port")
	}
	if c.Development && !loopback(host) {
		return errors.New("development listener must use loopback")
	}
	for _, cidr := range c.TrustedProxyCIDRs {
		_, network, err := net.ParseCIDR(cidr)
		if err != nil {
			return errors.New("invalid trusted proxy network")
		}
		ones, _ := network.Mask.Size()
		if ones == 0 {
			return errors.New("wildcard trusted proxy forbidden")
		}
	}
	seen := map[string]bool{}
	hashes := map[string]bool{}
	if len(c.Nodes) > 32 {
		return errors.New("too many core nodes")
	}
	economyNodes := 0
	for _, n := range c.Nodes {
		hash, err := hex.DecodeString(n.TokenSHA256)
		if !NodeID.MatchString(n.ID) || seen[n.ID] || err != nil || len(hash) != 32 || strings.ToLower(n.TokenSHA256) != n.TokenSHA256 || hashes[n.TokenSHA256] {
			return errors.New("invalid or duplicate core node credential")
		}
		if n.ItemPrefix != "" && !regexp.MustCompile(`^[a-z][a-z0-9_-]{0,31}:$`).MatchString(n.ItemPrefix) {
			return errors.New("invalid item namespace")
		}
		if !NodeID.MatchString(n.InventoryDomain) {
			return errors.New("inventoryDomain is required for each node")
		}
		if n.CompatibilityProfile != "" && !NodeID.MatchString(n.CompatibilityProfile) {
			return errors.New("invalid compatibility profile")
		}
		if n.MailCluster != "" && !NodeID.MatchString(n.MailCluster) {
			return errors.New("invalid mailbox cluster")
		}
		if n.Economy {
			economyNodes++
		}
		seen[n.ID] = true
		hashes[n.TokenSHA256] = true
		if key := n.VehicleTokenSHA256; key != "" {
			v, e := hex.DecodeString(key)
			if e != nil || len(v) != 32 || strings.ToLower(key) != key || hashes[key] || key == c.AdmissionGatewayTokenSHA256 || key == c.YSMIdentityTokenSHA256 || key == n.TokenSHA256 {
				return errors.New("invalid or reused vehicle node credential")
			}
			hashes[key] = true
		}
	}
	if economyNodes > 1 {
		return errors.New("only one Core economy authority is allowed")
	}
	if c.SupplyEditorNode != "" || c.SupplyEditorTokenSHA256 != "" {
		hash, err := hex.DecodeString(c.SupplyEditorTokenSHA256)
		if err != nil || len(hash) != 32 || strings.ToLower(c.SupplyEditorTokenSHA256) != c.SupplyEditorTokenSHA256 ||
			hashes[c.SupplyEditorTokenSHA256] || c.SupplyEditorTokenSHA256 == c.YSMIdentityTokenSHA256 ||
			c.SupplyEditorTokenSHA256 == c.AdmissionGatewayTokenSHA256 {
			return errors.New("supply editor requires a dedicated SHA-256 credential")
		}
		found := false
		for _, n := range c.Nodes {
			if n.ID == c.SupplyEditorNode && n.ItemPrefix != "" && n.ClaimEnabled {
				found = true
				break
			}
		}
		if !found {
			return errors.New("supply editor requires an item publishing and delivery node")
		}
	}
	if c.ItemCatalogURL != "" {
		u, err := url.Parse(c.ItemCatalogURL)
		if err != nil || u.Host == "" || u.User != nil || u.RawQuery != "" || u.Fragment != "" ||
			(u.Scheme != "https" && !(u.Scheme == "http" && loopback(u.Hostname()))) {
			return errors.New("itemCatalogUrl must use HTTPS or loopback HTTP")
		}
	}
	if err := c.validateDungeonEditor(hashes); err != nil {
		return err
	}
	return nil
}

var dungeonNodeID = regexp.MustCompile(`^[A-Za-z0-9][A-Za-z0-9_.:-]{0,95}$`)

func (c Config) validateDungeonEditor(nodeHashes map[string]bool) error {
	de := c.DungeonEditor
	if de.AuthorityURL != "" {
		u, err := url.Parse(de.AuthorityURL)
		if err != nil || u.Host == "" || u.User != nil || u.RawQuery != "" || u.Fragment != "" ||
			(u.Path != "" && u.Path != "/") ||
			(u.Scheme != "https" && !(u.Scheme == "http" && (u.Hostname() == "localhost" || loopback(u.Hostname())))) {
			return errors.New("dungeonEditor.authorityUrl must use HTTPS or loopback HTTP")
		}
		if !dungeonNodeID.MatchString(de.AuthorityNode) {
			return errors.New("dungeonEditor.authorityNode is required when authorityUrl is set")
		}
	} else if de.AuthorityNode != "" && !dungeonNodeID.MatchString(de.AuthorityNode) {
		return errors.New("invalid dungeonEditor.authorityNode")
	}
	var tokenHash string
	if de.AuthorityTokenSHA256 != "" {
		raw, err := hex.DecodeString(de.AuthorityTokenSHA256)
		if err != nil || len(raw) != 32 || strings.ToLower(de.AuthorityTokenSHA256) != de.AuthorityTokenSHA256 {
			return errors.New("invalid dungeonEditor.authorityTokenSha256")
		}
		tokenHash = de.AuthorityTokenSHA256
	}
	if de.AuthorityToken != "" {
		if len(de.AuthorityToken) < 16 || len(de.AuthorityToken) > 512 || strings.ContainsAny(de.AuthorityToken, " \r\n\t") {
			return errors.New("DEUTERIUM_DUNGEON_AUTHORITY_TOKEN must contain 16-512 non-whitespace bytes")
		}
		digest := store.Digest([]byte(de.AuthorityToken))
		if tokenHash != "" && tokenHash != digest {
			return errors.New("DEUTERIUM_DUNGEON_AUTHORITY_TOKEN does not match dungeonEditor.authorityTokenSha256")
		}
		tokenHash = digest
	}
	if tokenHash != "" {
		if nodeHashes[tokenHash] || tokenHash == c.SupplyEditorTokenSHA256 ||
			tokenHash == c.YSMIdentityTokenSHA256 || tokenHash == c.AdmissionGatewayTokenSHA256 {
			return errors.New("dungeon editor authority requires a dedicated credential")
		}
	}
	return nil
}

// PublicOrigins preserves the canonical URL while allowing explicit migration aliases.
func (c Config) PublicOrigins() []string {
	return append([]string{c.PublicOrigin}, c.AdditionalPublicOrigins...)
}

func (c Config) AllowsPublicOrigin(origin string) bool {
	if origin == "" {
		return false
	}
	for _, allowed := range c.PublicOrigins() {
		if origin == allowed {
			return true
		}
	}
	return false
}

func (c Config) AdmissionURL() string {
	if c.AdmissionApplicationURL != "" {
		return c.AdmissionApplicationURL
	}
	return c.AdmissionPublicOrigin
}

func loopback(host string) bool { ip := net.ParseIP(host); return ip != nil && ip.IsLoopback() }

func (c Config) AuthenticateNode(id, token string) (Node, bool) {
	if len(token) < 32 || len(token) > 256 {
		return Node{}, false
	}
	hash := store.Digest([]byte(token))
	for _, n := range c.Nodes {
		if n.ID == id && subtle.ConstantTimeCompare([]byte(n.TokenSHA256), []byte(hash)) == 1 {
			return n, true
		}
	}
	return Node{}, false
}

func (c Config) ChatNodes() []string {
	ids := []string{}
	for _, n := range c.Nodes {
		if n.Chat {
			ids = append(ids, n.ID)
		}
	}
	return ids
}

func (c Config) HasNode(id string) bool {
	for _, n := range c.Nodes {
		if n.ID == id {
			return true
		}
	}
	return false
}

func (c Config) TrustedProxy(ip net.IP) bool {
	for _, cidr := range c.TrustedProxyCIDRs {
		_, n, err := net.ParseCIDR(cidr)
		if err == nil && n.Contains(ip) {
			return true
		}
	}
	return false
}
