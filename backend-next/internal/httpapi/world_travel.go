package httpapi

import (
	"bytes"
	"context"
	"crypto/md5"
	"encoding/base64"
	"encoding/json"
	"errors"
	"io"
	"log"
	"net/http"
	"sort"
	"strconv"
	"strings"
	"time"

	"github.com/aws/aws-sdk-go-v2/aws"
	"github.com/aws/aws-sdk-go-v2/service/s3"
	"github.com/xiwanzi/DeuteriumAPP/backend-next/internal/objectstorage"
	"github.com/xiwanzi/DeuteriumAPP/backend-next/internal/store"
)

func (s *Server) registerTravel(m *http.ServeMux) {
	for _, path := range []string{"mark", "catalog", "resolve"} {
		m.HandleFunc("POST /bridge/v1/travel/"+path, s.travelGame)
	}
	m.HandleFunc("PUT /api/v1/admin/travel/system/resource/image", s.travelResourceCover)
	m.HandleFunc("DELETE /api/v1/admin/travel/system/resource/image", s.travelResourceCover)
	for _, route := range []string{"GET /api/v1/admin/travel", "POST /api/v1/admin/travel/{id}", "PUT /api/v1/admin/travel/{id}/image"} {
		m.HandleFunc(route, s.travelAdmin)
	}
}
func travelFail(w http.ResponseWriter, r *http.Request, err error) {
	switch {
	case errors.Is(err, store.ErrTravelInvalid), errors.Is(err, objectstorage.ErrInvalidObject):
		failure(w, r, 400, "TRAVEL_INVALID", "请核对地点资料并上传有效实景图。")
	case errors.Is(err, store.ErrConflict):
		failure(w, r, 409, "TRAVEL_CHANGED", "地点已变更或编号重复，请刷新后核对。")
	case errors.Is(err, store.ErrTravelClosed):
		failure(w, r, 409, "TRAVEL_CLOSED", "地点已调整或暂停开放，请重新选择。")
	default:
		failure(w, r, 503, "TRAVEL_FAILED", "传送服务或图片存储暂不可用，请稍后刷新。")
	}
}
func travelKey(c *objectstorage.Client, hash string) string {
	return c.Config.Prefix + "world-travel/amiya/" + hash
}
func travelURL(ctx context.Context, c *objectstorage.Client, hash string) string {
	if c == nil || hash == "" {
		return ""
	}
	url, _, err := c.Download(ctx, travelKey(c, hash))
	if err != nil {
		return ""
	}
	return url
}
func (s *Server) travelList(w http.ResponseWriter, r *http.Request, admin bool, epoch string) {
	ctx := r.Context()
	list, err := s.Store.TravelPoints(ctx)
	if err != nil {
		travelFail(w, r, err)
		return
	}
	sort.SliceStable(list, func(i, j int) bool { return list[i].Order < list[j].Order })
	oss, _ := objectstorage.FromEnvironment()
	rows := make([]any, 0, len(list))
	for _, p := range list {
		if p.Removed || (!admin && !p.Visible(epoch)) {
			continue
		}
		link := travelURL(ctx, oss, p.Image)
		if admin {
			rows = append(rows, struct {
				store.TravelPoint
				URL     string `json:"url"`
				Caption string `json:"caption"`
			}{p, link, p.Caption()})
		} else {
			if link == "" {
				continue
			}
			rows = append(rows, map[string]any{"id": p.ID, "revision": p.Revision, "name": p.Name, "group": p.Group, "author": p.Author, "caption": p.Caption(), "state": p.State, "image": p.Image, "url": link})
		}
	}
	cover, err := s.Store.ResourceCover(ctx)
	if err != nil {
		travelFail(w, r, err)
		return
	}
	success(w, r, map[string]any{"items": rows, "storageReady": oss != nil,
		"resourceCover": map[string]any{"revision": cover.Revision, "image": cover.Image, "url": travelURL(ctx, oss, cover.Image)}})
}
func (s *Server) travelGame(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	token, got := strings.CutPrefix(r.Header.Get("Authorization"), "Bearer ")
	n, ok := s.Config.AuthenticateNode(r.Header.Get("X-Deuterium-Node-ID"), token)
	if !got || !ok || !strings.EqualFold(n.ID, "amiya") || r.Header.Get("Origin") != "" {
		failError(w, r, store.ErrUnauthorized)
		return
	}
	invalid := func() { travelFail(w, r, store.ErrTravelInvalid) }
	switch r.URL.Path {
	case "/bridge/v1/travel/mark":
		var in struct {
			ID       string          `json:"id"`
			Revision int64           `json:"revision"`
			Actor    string          `json:"actor"`
			Pose     json.RawMessage `json:"pose"`
		}
		if body(w, r, &in) != nil {
			invalid()
			return
		}
		var p store.TravelPose
		var fields map[string]*json.RawMessage
		if json.Unmarshal(in.Pose, &p) != nil || json.Unmarshal(in.Pose, &fields) != nil {
			invalid()
			return
		}
		for _, k := range []string{"dimension", "epoch", "x", "y", "z", "yaw", "pitch"} {
			if fields[k] == nil {
				invalid()
				return
			}
		}
		saved, err := s.Store.MarkTravel(r.Context(), store.TravelMark{ID: in.ID, Revision: in.Revision, Actor: in.Actor, Pose: p})
		if err != nil {
			travelFail(w, r, err)
			return
		}
		success(w, r, map[string]any{"id": saved.ID, "revision": saved.Revision})
	case "/bridge/v1/travel/catalog":
		var q struct {
			Warps []store.CMIMark `json:"warps"`
			Epoch string          `json:"epoch"`
		}
		if body(w, r, &q) != nil || q.Epoch == "" {
			invalid()
			return
		}
		if q.Warps != nil {
			if err := s.Store.SyncCMI(r.Context(), q.Epoch, q.Warps); err != nil {
				travelFail(w, r, err)
				return
			}
		}
		s.travelList(w, r, false, q.Epoch)
	case "/bridge/v1/travel/resolve":
		var q struct {
			ID       string `json:"id"`
			Epoch    string `json:"epoch"`
			Revision int64  `json:"revision"`
		}
		if body(w, r, &q) != nil || q.ID == "" || q.Revision < 1 || q.Epoch == "" {
			invalid()
			return
		}
		pose, err := s.Store.TravelTarget(r.Context(), q.ID, q.Epoch, q.Revision)
		if err != nil {
			travelFail(w, r, err)
			return
		}
		success(w, r, pose)
	}
}
func (s *Server) travelAdmin(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	who, err := s.admin(r, "platform.admin")
	if err != nil {
		failError(w, r, err)
		return
	}
	id := r.PathValue("id")
	var p store.TravelPoint
	switch r.Method {
	case "GET":
		s.travelList(w, r, true, "")
		return
	case "POST":
		var input struct {
			Revision int64 `json:"revision"`
			store.TravelLabels
		}
		if body(w, r, &input) != nil {
			travelFail(w, r, store.ErrTravelInvalid)
			return
		}
		p, err = s.Store.LabelTravel(r.Context(), id, input.Revision, who.ID, input.TravelLabels)
	case "PUT":
		rev, e := strconv.ParseInt(r.URL.Query().Get("revision"), 10, 64)
		if e != nil || rev <= 0 {
			travelFail(w, r, store.ErrTravelInvalid)
			return
		}
		var version int64
		if e = s.Store.DB.QueryRowContext(r.Context(), "SELECT revision FROM world_travel_points WHERE point_id=?", id).Scan(&version); e != nil || version != rev {
			travelFail(w, r, store.ErrConflict)
			return
		}
		r, cancel := travelUploadContext(w, r)
		defer cancel()
		var hash string
		hash, err = uploadTravelPhoto(w, r)
		if err == nil {
			p, err = s.Store.PhotoTravel(r.Context(), id, rev, who.ID, hash)
		}
	}
	if err != nil {
		travelFail(w, r, err)
		return
	}
	success(w, r, map[string]any{"id": p.ID, "revision": p.Revision, "state": p.State})
}
func (s *Server) travelResourceCover(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	who, err := s.admin(r, "platform.admin")
	if err != nil {
		failError(w, r, err)
		return
	}
	rev, err := strconv.ParseInt(r.URL.Query().Get("revision"), 10, 64)
	if err != nil || rev < 0 {
		travelFail(w, r, store.ErrTravelInvalid)
		return
	}
	current, err := s.Store.ResourceCover(r.Context())
	if err != nil {
		travelFail(w, r, err)
		return
	}
	if current.Revision != rev {
		travelFail(w, r, store.ErrConflict)
		return
	}
	hash := ""
	if r.Method == http.MethodPut {
		var cancel context.CancelFunc
		r, cancel = travelUploadContext(w, r)
		defer cancel()
		hash, err = uploadTravelPhoto(w, r)
		if err != nil {
			travelFail(w, r, err)
			return
		}
	}
	cover, err := s.Store.SetResourceCover(r.Context(), rev, who.ID, hash)
	if err != nil {
		travelFail(w, r, err)
		return
	}
	success(w, r, cover)
}

func uploadTravelPhoto(w http.ResponseWriter, r *http.Request) (string, error) {
	media := strings.ToLower(strings.TrimSpace(strings.Split(r.Header.Get("Content-Type"), ";")[0]))
	if media != "image/jpeg" && media != "image/png" && media != "image/webp" {
		return "", objectstorage.ErrInvalidObject
	}
	data, err := io.ReadAll(http.MaxBytesReader(w, r.Body, 8<<20))
	if err != nil {
		return "", objectstorage.ErrInvalidObject
	}
	size := int64(len(data))
	// The object store expects Content-MD5. SHA-256 is the content address.
	sum := md5.Sum(data)
	checksum := base64.StdEncoding.EncodeToString(sum[:])
	image, err := objectstorage.VerifyImage(data, media, checksum, size)
	if err != nil || image.Width > 4096 || image.Height > 4096 {
		return "", objectstorage.ErrInvalidObject
	}
	oss, err := objectstorage.FromEnvironment()
	if err != nil {
		return "", err
	}
	key := travelKey(oss, image.SHA256)
	var etag *string
	oneAttempt := func(o *s3.Options) { o.RetryMaxAttempts = 1 }
	err = travelObjectStep(r.Context(), "put", func(ctx context.Context) error {
		result, e := oss.S3.PutObject(ctx, &s3.PutObjectInput{
			Bucket: aws.String(oss.Config.Bucket), Key: aws.String(key), ContentType: aws.String(media),
			Body: bytes.NewReader(data), ContentMD5: aws.String(checksum), ContentLength: aws.Int64(size),
		}, oneAttempt)
		if e == nil {
			etag = result.ETag
		}
		return e
	})
	if err != nil {
		return "", err
	}
	// Read back exactly the bytes already validated by VerifyImage. Retry reads on
	// their own, without another PUT or an extra HEAD roundtrip.
	err = travelObjectStep(r.Context(), "verify", func(ctx context.Context) error {
		obj, e := oss.S3.GetObject(ctx, &s3.GetObjectInput{
			Bucket: aws.String(oss.Config.Bucket), Key: aws.String(key), IfMatch: etag,
		}, oneAttempt)
		if e != nil {
			return e
		}
		defer obj.Body.Close()
		got, e := io.ReadAll(io.LimitReader(obj.Body, size+1))
		if e != nil {
			return e
		}
		if !bytes.Equal(got, data) {
			return objectstorage.ErrUnavailable
		}
		return nil
	})
	if err != nil {
		return "", err
	}
	return image.SHA256, nil
}

// A complete, authenticated body may outlive a closed browser tab. Bound the
// whole operation; PhotoTravel still checks revision in its transaction.
func travelUploadContext(w http.ResponseWriter, r *http.Request) (*http.Request, context.CancelFunc) {
	_ = http.NewResponseController(w).SetWriteDeadline(time.Now().Add(55 * time.Second))
	ctx, cancel := context.WithTimeout(context.WithoutCancel(r.Context()), 48*time.Second)
	return r.WithContext(ctx), cancel
}

// Only content-addressed object I/O is retried. Never replay a database write.
func travelObjectStep(ctx context.Context, stage string, do func(context.Context) error) error {
	for attempt, timeout := range []time.Duration{5 * time.Second, 7 * time.Second, 10 * time.Second} {
		if ctx.Err() != nil {
			break
		}
		child, cancel := context.WithTimeout(ctx, timeout)
		err := do(child)
		cancel()
		if err == nil {
			return nil
		}
		// Never log the signed URL, credentials or image contents.
		log.Printf("travel image %s attempt %d failed (%T)", stage, attempt+1, err)
		var status interface{ HTTPStatusCode() int }
		if errors.As(err, &status) {
			code := status.HTTPStatusCode()
			if code >= 400 && code < 500 && code != 408 && code != 429 && !(stage == "verify" && code == 404) {
				break
			}
		}
		if attempt < 2 {
			select {
			case <-ctx.Done():
				return objectstorage.ErrUnavailable
			case <-time.After(time.Duration(attempt+1) * 200 * time.Millisecond):
			}
		}
	}
	return objectstorage.ErrUnavailable
}
