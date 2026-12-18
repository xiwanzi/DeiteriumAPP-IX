package httpapi

import (
	"bytes"
	"compress/gzip"
	"context"
	"crypto/ed25519"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log"
	"net/http"
	"os"
	"regexp"
	"slices"
	"strings"
	"time"

	"github.com/aws/aws-sdk-go-v2/aws"
	awsmiddleware "github.com/aws/aws-sdk-go-v2/aws/middleware"
	"github.com/aws/aws-sdk-go-v2/service/s3"
	"github.com/aws/smithy-go/middleware"
	smithyhttp "github.com/aws/smithy-go/transport/http"
	mods "github.com/xiwanzi/DeuteriumAPP/backend-next/internal/launchermods"
	"github.com/xiwanzi/DeuteriumAPP/backend-next/internal/store"
)

func (d *desktopRuntime) initModSigning() {
	raw, err := os.ReadFile(os.Getenv("DEUTERIUM_LAUNCHER_MOD_SEED_FILE"))
	seed, decodeErr := base64.StdEncoding.DecodeString(strings.TrimSpace(string(raw)))
	if err != nil || decodeErr != nil || len(seed) != ed25519.SeedSize {
		log.Print("未配置有效的模组签名密钥，暂停清单及规则发布")
		return
	}
	d.modKey = ed25519.NewKeyFromSeed(seed)
	d.optional = map[string]bool{}
	for _, v := range strings.Split(os.Getenv("DEUTERIUM_LAUNCHER_OPTIONAL_MODS"), ",") {
		if v = strings.TrimSpace(v); v != "" {
			d.optional[v] = true
		}
	}
}

func (d *desktopRuntime) modRange(remote bool) mods.ReadRange {
	return func(ctx context.Context, src mods.Source, n int64) (io.ReadCloser, error) {
		if !mods.ValidRange(src, n) {
			return nil, errors.New("模组下载范围无效")
		}
		span := fmt.Sprintf("%d-%d", src.Offset, src.Offset+n-1)
		header := "bytes=" + span
		var status int
		var content, encoding string
		var length int64
		var body io.ReadCloser
		if remote {
			obj, err := d.objects.GetObject(ctx, &s3.GetObjectInput{Bucket: &d.bucket, Key: &src.Archive, Range: &header})
			if err != nil {
				return nil, errors.New("OSS 读取范围失败")
			}
			body, length, content, encoding = obj.Body, aws.ToInt64(obj.ContentLength), aws.ToString(obj.ContentRange), aws.ToString(obj.ContentEncoding)
			status = modHTTPStatus(obj.ResultMetadata)
		} else {
			req, err := http.NewRequestWithContext(ctx, http.MethodGet, d.nativeURL+"/public/"+src.Archive, nil)
			if err != nil {
				return nil, err
			}
			req.Header.Set("Range", header)
			req.Header.Set("Accept-Encoding", "identity")
			res, err := d.client.Do(req)
			if err != nil {
				return nil, errors.New("读取 McPatch 归档失败")
			}
			body, status, length, content, encoding = res.Body, res.StatusCode, res.ContentLength, res.Header.Get("Content-Range"), res.Header.Get("Content-Encoding")
		}
		// Native McPatch omits the unit in Content-Range. OSS must use RFC syntax.
		if !remote && content == fmt.Sprintf("%s/%d", span, src.Total) {
			content = "bytes " + content
		}
		if status != 206 || length != n || content != fmt.Sprintf("bytes %s/%d", span, src.Total) || encoding != "" && encoding != "identity" {
			body.Close()
			return nil, errors.New("更新包未返回正确的 206 范围或长度")
		}
		return body, nil
	}
}

func modHTTPStatus(m middleware.Metadata) int {
	if r, ok := awsmiddleware.GetRawResponse(m).(*smithyhttp.Response); ok {
		return r.StatusCode
	}
	return 0
}

func (s *Server) modPrefix(ctx context.Context, entries []desktopIndexEntry) (*mods.Manifest, error) {
	p, err := s.Store.ModPolicy(ctx)
	if err != nil {
		return nil, err
	}
	raw, err := s.Store.DesktopPublishedIndex(ctx)
	if err != nil {
		return nil, err
	}
	var old []desktopIndexEntry
	if json.Unmarshal(raw, &old) != nil || len(old) > len(entries) || !slices.Equal(old, entries[:len(old)]) {
		return nil, errors.New("历史更新索引发生变化，无法增量发布")
	}
	if p.Digest == "" {
		return nil, nil
	}
	data, err := s.Store.ModManifest(ctx, p.Digest)
	var m mods.Manifest
	if err != nil || json.Unmarshal(data, &m) != nil || len(old) == 0 || len(m.Labels) != len(old) || m.Version != old[len(old)-1].Label {
		return nil, errors.New("已发布清单与索引不一致")
	}
	return &m, nil
}

func (s *Server) verifyRelease(ctx context.Context, index []byte, upload bool) (*mods.Manifest, error) {
	d := s.desktop
	if len(d.modKey) != ed25519.PrivateKeySize {
		return nil, errors.New("请先配置服务器模组签名密钥")
	}
	entries, err := parseDesktopIndex(index)
	if err != nil {
		return nil, err
	}
	previous, err := s.modPrefix(ctx, entries)
	if err != nil {
		return nil, err
	}
	sizes := map[string]int64{}
	// A new label must never mutate an old object's location.
	seen := map[string]int{}
	for i, e := range entries {
		if k, ok := seen[e.Filename]; ok && previous != nil && i >= len(previous.Labels) && k < len(previous.Labels) {
			return nil, errors.New("新增版本复用了已发布包名")
		}
		seen[e.Filename] = i
	}
	if upload {
		if _, err = d.native(ctx, "/api/task/upload", map[string]any{}, true); err != nil {
			return nil, err
		}
	}
	if err = d.verifySynced(ctx, index, sizes); err != nil {
		return nil, err
	}
	m, err := mods.Build(ctx, entries, sizes, previous, d.modRange(false), d.optional)
	if err != nil {
		return nil, err
	}
	if err = mods.Verify(ctx, m, previous, d.modRange(true)); err != nil {
		return nil, err
	}
	return m, nil
}

// Bootstrap reads only the already published index. No upload, sync run or
// change of resource label. Interrupted sync runs pass the same verification.
func (s *Server) restoreModPublication() {
	d := s.desktop
	defer d.syncMu.Unlock()
	ctx, cancel := context.WithTimeout(s.ctx, 30*time.Minute)
	defer cancel()
	latest, err := s.Store.LatestDesktopSync(ctx)
	if err != nil {
		return
	}
	if latest != nil && latest.State == "RUNNING" {
		s.finishRelease(ctx, latest.ID, false)
		return
	}
	if len(d.modKey) == 0 {
		return
	}
	p, err := s.Store.ModPolicy(ctx)
	if err != nil || p.Digest != "" {
		return
	}
	index, err := s.Store.DesktopPublishedIndex(ctx)
	if err != nil || bytes.Equal(index, []byte("[]")) {
		return
	}
	m, err := s.verifyRelease(ctx, index, false)
	if err == nil {
		err = s.Store.ImportModManifest(ctx, index, m)
	}
	if err != nil {
		log.Printf("已发布模组清单导入未完成：%s", d.redact(err.Error()))
	}
}

func (s *Server) finishRelease(ctx context.Context, id string, upload bool) {
	index, err := s.desktop.nativePublic(ctx, "index.json", http.MethodGet)
	var m *mods.Manifest
	if err == nil {
		m, err = s.verifyRelease(ctx, index, upload)
	}
	finish, cancel := context.WithTimeout(context.WithoutCancel(s.ctx), 15*time.Second)
	defer cancel()
	if err == nil {
		err = s.Store.FinishDesktopSync(finish, id, "SUCCEEDED", fmt.Sprintf("已核对 OSS 与 %d 个官方模组，清单及索引已同步发布。", len(m.Files)), index, m)
	}
	if err != nil {
		_ = s.Store.FinishDesktopSync(finish, id, "FAILED", s.desktop.redact(err.Error()), nil, nil)
	}
}

type modEnvelope struct {
	Payload   []byte `json:"payload"`
	Signature []byte `json:"signature"`
}

func (d *desktopRuntime) signMod(kind string, raw []byte) modEnvelope {
	return modEnvelope{raw, ed25519.Sign(d.modKey, append([]byte("DeuteriumIX/mods/v1/"+kind+"\x00"), raw...))}
}

// One immutable digest, bounded memory even if many releases are requested.
type signedSnapshot struct {
	digest          string
	raw, compressed []byte
}

func (s *Server) modSnapshot(ctx context.Context, digest string) (*signedSnapshot, error) {
	d := s.desktop
	if hit := d.modSnapshot.Load(); hit != nil && hit.digest == digest {
		return hit, nil
	}
	raw, err := s.Store.ModManifest(ctx, digest)
	if err != nil {
		return nil, err
	}
	encoded, err := json.Marshal(d.signMod("manifest", raw))
	if err != nil {
		return nil, err
	}
	var buf bytes.Buffer
	z := gzip.NewWriter(&buf)
	if _, err = z.Write(encoded); err != nil {
		return nil, err
	}
	if err = z.Close(); err != nil {
		return nil, err
	}
	entry := &signedSnapshot{digest, encoded, buf.Bytes()}
	d.modSnapshot.Store(entry)
	return entry, nil
}

func (s *Server) publicMods(w http.ResponseWriter, r *http.Request) {
	d := s.desktop
	if d == nil || len(d.modKey) == 0 {
		failure(w, r, 503, "MOD_UNAVAILABLE", "模组服务暂不可用。")
		return
	}
	var envelope modEnvelope
	if r.PathValue("kind") == "policy" {
		p, err := s.Store.ModPolicy(r.Context())
		if err != nil || p.Digest == "" {
			failure(w, r, 503, "MOD_NOT_READY", "模组清单尚未就绪。")
			return
		}
		now := time.Now().UTC().Truncate(time.Minute)
		raw, _ := json.Marshal(struct {
			store.ModPolicy
			Issued  int64 `json:"issued"`
			Expires int64 `json:"expires"`
		}{p, now.Unix(), now.Add(24 * time.Hour).Unix()})
		envelope = d.signMod("policy", raw)
		w.Header().Set("Cache-Control", "no-store")
	} else {
		digest := r.PathValue("kind")
		if label := r.PathValue("label"); label != "" && len(label) <= 100 {
			digest, _ = s.Store.ModDigestByLabel(r.Context(), label)
		}
		if !modDigest.MatchString(digest) {
			http.NotFound(w, r)
			return
		}
		snapshot, err := s.modSnapshot(r.Context(), digest)
		if err != nil {
			failure(w, r, 404, "MOD_NOT_FOUND", "未找到对应版本清单。")
			return
		}
		w.Header().Set("Content-Type", "application/json")
		w.Header().Set("Cache-Control", "public, max-age=86400, immutable")
		w.Header().Add("Vary", "Accept-Encoding")
		for _, value := range strings.Split(r.Header.Get("Accept-Encoding"), ",") {
			if strings.EqualFold(strings.TrimSpace(value), "gzip") {
				w.Header().Set("Content-Encoding", "gzip")
				w.Write(snapshot.compressed)
				return
			}
		}
		w.Write(snapshot.raw)
		return
	}
	w.Header().Set("Content-Type", "application/json")
	_ = json.NewEncoder(w).Encode(envelope)
}

var modDigest = regexp.MustCompile("^[a-f0-9]{64}$")

func (s *Server) adminMods(w http.ResponseWriter, r *http.Request) {
	actor, err := s.admin(r, "platform.admin")
	if err != nil {
		failError(w, r, err)
		return
	}
	if s.desktop == nil || len(s.desktop.modKey) == 0 {
		failure(w, r, 503, "MOD_UNAVAILABLE", "服务器尚未配置清单签名。")
		return
	}
	p, err := s.Store.ModPolicy(r.Context())
	if err != nil || p.Digest == "" {
		failure(w, r, 503, "MOD_NOT_READY", "当前清单尚未就绪，请检查导入日志或同步状态。")
		return
	}
	data, err := s.Store.ModManifest(r.Context(), p.Digest)
	var m mods.Manifest
	if err != nil || json.Unmarshal(data, &m) != nil {
		failure(w, r, 503, "MOD_UNAVAILABLE", "无法读取官方清单。")
		return
	}
	if r.Method == http.MethodGet {
		history, err := s.Store.ModRevisions(r.Context())
		if err != nil {
			failError(w, r, err)
			return
		}
		v2Success(w, r, map[string]any{"policy": p, "history": history, "version": m.Version, "count": len(m.Files)})
		return
	}
	var in store.ModChange
	if err = socialBodyV2(w, r, &in, 512<<10); err != nil {
		socialFailureV2(w, r, err)
		return
	}
	if in.Restore != 0 {
		in.Rules, err = s.Store.ModRulesAt(r.Context(), in.Restore)
		if err != nil {
			failure(w, r, 400, "MOD_REVISION", "无法读取指定的规则版本。")
			return
		}
	}
	if r.Method == http.MethodPost {
		if p.Revision != in.ExpectedRevision || p.Digest != in.Digest {
			socialFailureV2(w, r, store.ErrSocialVersion)
			return
		}
		hits, blocked, err := mods.Preview(&m, in.Rules)
		if err != nil {
			failure(w, r, 400, "INVALID_RULE", err.Error())
			return
		}
		v2Success(w, r, map[string]any{"rules": in.Rules, "hits": hits, "blocked": blocked})
		return
	}
	result, err := s.Store.PublishModPolicy(r.Context(), actor.ID, in)
	if err != nil {
		socialFailureV2(w, r, err)
		return
	}
	v2Success(w, r, result)
}
