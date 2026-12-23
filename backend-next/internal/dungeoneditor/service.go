package dungeoneditor

import (
	"context"
	"crypto/rand"
	"database/sql"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"
	"os"
	"path/filepath"
	"sync"
	"time"
)

type Service struct {
	db             *sql.DB
	authority      Authority
	nodeID         string
	readImage      func(context.Context, string) ([]byte, error)
	publicationDir string
	deliverMu      sync.Mutex
}

func NewService(db *sql.DB, remote Authority, nodeID string, readImage func(context.Context, string) ([]byte, error), publicationDir string) *Service {
	return &Service{
		db:             db,
		authority:      remote,
		nodeID:         nodeID,
		readImage:      readImage,
		publicationDir: publicationDir,
	}
}

type rowScanner interface{ Scan(...any) error }

type rowQueryer interface {
	QueryRowContext(context.Context, string, ...any) *sql.Row
}

const draftFields = "id, display_name, provider, mode, draft_revision, published_revision, content, updated, source"
const revisionFields = "dungeon_id, revision, created, content_sha, OCTET_LENGTH(content), actor, note"

func scanDraft(source rowScanner) (Draft, error) {
	var d Draft
	var content []byte
	err := source.Scan(&d.ID, &d.DisplayName, &d.Provider, &d.Mode, &d.DraftRevision, &d.PublishedRevision, &content, &d.Updated, &d.Source)
	if errors.Is(err, sql.ErrNoRows) {
		return d, ErrNotFound
	}
	if err != nil {
		return d, err
	}
	d.Content, _, err = normalize(content)
	d.Size = len(d.Content)
	return d, err
}

func getDraft(ctx context.Context, db rowQueryer, id string, forUpdate bool) (Draft, error) {
	query := "SELECT " + draftFields + " FROM dungeon_editor_drafts WHERE id=?"
	if forUpdate {
		query += " FOR UPDATE"
	}
	return scanDraft(db.QueryRowContext(ctx, query, id))
}

func addHistory(ctx context.Context, tx *sql.Tx, draft Draft, note, actor string) error {
	if actor == "" {
		actor = draft.Source
	}
	_, err := tx.ExecContext(ctx, `INSERT INTO dungeon_editor_draft_history
		(dungeon_id, revision, display_name, content, note, actor, saved) VALUES (?,?,?,?,?,?,?)`,
		draft.ID, draft.DraftRevision, draft.DisplayName, []byte(draft.Content), trimNote(note), actor, draft.Updated)
	return err
}

func (s *Service) Seed(ctx context.Context, seed Seed, source string) (Summary, error) {
	if !ValidID(seed.ID) {
		return Summary{}, ErrInvalid
	}
	name, err := displayName(seed.DisplayName)
	if err != nil {
		return Summary{}, err
	}
	content, object, err := normalize(seed.Content)
	if err != nil {
		return Summary{}, err
	}
	if seed.Provider == "" {
		seed.Provider = "deuterium:default"
	}
	if !providerID.MatchString(seed.Provider) {
		return Summary{}, ErrInvalid
	}
	if seed.Mode == "" {
		if m, ok := object["orchestrationMode"].(string); ok && m != "" {
			seed.Mode = m
		} else {
			seed.Mode = "STAGE_ROUTES"
		}
	}
	if source == "" {
		source = "web-import"
	}
	draft := Draft{
		Summary: Summary{
			ID:            seed.ID,
			DisplayName:   name,
			Provider:      seed.Provider,
			Mode:          seed.Mode,
			DraftRevision: 1,
			Size:          len(content),
			Updated:       time.Now().UnixMilli(),
			Source:        source,
		},
		Content: content,
	}
	if !matchesDefinition(draft, object) {
		return Summary{}, ErrInvalid
	}
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return Summary{}, err
	}
	defer tx.Rollback()
	result, err := tx.ExecContext(ctx, `INSERT IGNORE INTO dungeon_editor_drafts
		(id, display_name, provider, mode, draft_revision, content, updated, source)
		VALUES (?,?,?,?,?,?,?,?)`,
		seed.ID, name, seed.Provider, seed.Mode, 1, []byte(content), draft.Updated, source)
	if err != nil {
		return Summary{}, err
	}
	inserted, err := result.RowsAffected()
	if err != nil {
		return Summary{}, err
	}
	if inserted == 0 {
		current, err := getDraft(ctx, tx, seed.ID, false)
		return current.Summary, err
	}
	if err := addHistory(ctx, tx, draft, "initial draft", source); err != nil {
		return Summary{}, err
	}
	return draft.Summary, tx.Commit()
}

func (s *Service) Draft(ctx context.Context, id string) (Draft, error) {
	return getDraft(ctx, s.db, id, false)
}

func (s *Service) List(ctx context.Context) ([]Summary, error) {
	rows, err := s.db.QueryContext(ctx, `SELECT id, display_name, provider, mode, draft_revision, published_revision,
		OCTET_LENGTH(content), updated, source FROM dungeon_editor_drafts ORDER BY updated DESC, id ASC`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	items := []Summary{}
	for rows.Next() {
		var d Summary
		if err := rows.Scan(&d.ID, &d.DisplayName, &d.Provider, &d.Mode, &d.DraftRevision, &d.PublishedRevision, &d.Size, &d.Updated, &d.Source); err != nil {
			return nil, err
		}
		items = append(items, d)
	}
	return items, rows.Err()
}

func (s *Service) SaveDraft(ctx context.Context, id, actor string, input SaveDraft) (Summary, error) {
	if input.ExpectedRevision == nil {
		return Summary{}, ErrInvalid
	}
	name, err := displayName(input.DisplayName)
	if err != nil {
		return Summary{}, err
	}
	content, object, err := normalize(input.Content)
	if err != nil {
		return Summary{}, err
	}
	if len(content) > 8<<20 {
		return Summary{}, fmt.Errorf("%w：草稿超过 8 MiB", ErrInvalid)
	}
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return Summary{}, err
	}
	defer tx.Rollback()
	draft, err := getDraft(ctx, tx, id, true)
	if err != nil {
		return Summary{}, err
	}
	if draft.DraftRevision != *input.ExpectedRevision {
		return Summary{}, ErrConflict
	}
	if !matchesDefinition(draft, object) {
		return Summary{}, ErrInvalid
	}
	if string(content) == string(draft.Content) && name == draft.DisplayName {
		return draft.Summary, nil
	}
	draft.DisplayName = name
	draft.DraftRevision++
	draft.Content = content
	draft.Size = len(content)
	draft.Updated = time.Now().UnixMilli()
	if actor == "" {
		actor = "web"
	}
	draft.Source = actor
	_, err = tx.ExecContext(ctx, `UPDATE dungeon_editor_drafts SET display_name=?, draft_revision=?, content=?, updated=?, source=? WHERE id=?`,
		name, draft.DraftRevision, []byte(content), draft.Updated, draft.Source, id)
	if err != nil {
		return Summary{}, err
	}
	if err = addHistory(ctx, tx, draft, input.Note, actor); err != nil {
		return Summary{}, err
	}
	return draft.Summary, tx.Commit()
}

func randomHex16() (string, error) {
	var raw [16]byte
	if _, err := rand.Read(raw[:]); err != nil {
		return "", err
	}
	return hex.EncodeToString(raw[:]), nil
}

func readReview(ctx context.Context, db rowQueryer, id, token string) (Review, int64, error) {
	var review Review
	var scene int64
	var body []byte
	err := db.QueryRowContext(ctx, "SELECT body, scene_revision FROM dungeon_editor_reviews WHERE dungeon_id=? AND id=?", id, token).Scan(&body, &scene)
	if errors.Is(err, sql.ErrNoRows) {
		return review, scene, ErrNotFound
	}
	if err != nil {
		return review, scene, err
	}
	err = json.Unmarshal(body, &review)
	return review, scene, err
}

func (s *Service) Review(ctx context.Context, id, token string) (Review, error) {
	review, _, err := readReview(ctx, s.db, id, token)
	return review, err
}

func (s *Service) StartReview(ctx context.Context, id string, input ReviewRequest) (Review, error) {
	if input.ExpectedRevision == nil {
		return Review{}, ErrInvalid
	}
	draft, err := s.Draft(ctx, id)
	if err != nil {
		return Review{}, err
	}
	if draft.DraftRevision != *input.ExpectedRevision {
		return Review{}, ErrConflict
	}
	content := input.Content
	if len(content) == 0 || string(content) == "null" {
		content = draft.Content
	}
	content, object, err := normalize(content)
	if err != nil {
		return Review{}, err
	}
	if !matchesDefinition(draft, object) {
		return Review{}, ErrInvalid
	}
	if len(content) > 8<<20 {
		return Review{}, fmt.Errorf("%w：草稿超过 8 MiB", ErrInvalid)
	}

	reviewID, err := randomHex16()
	if err != nil {
		return Review{}, err
	}
	review := Review{
		ID:            reviewID,
		DraftRevision: draft.DraftRevision,
		ContentSHA:    Digest(content),
		Targets:       []string{},
		Results:       make(map[string]ReviewResult),
	}
	var scene SceneVersion
	issues := localIssues(draft.Mode, object)
	if len(issues) > 0 {
		review.Targets = []string{"middleware"}
		review.Results["middleware"] = ReviewResult{Issues: issues}
	} else if s.authority != nil {
		scene, err = s.authority.CurrentScene(ctx, id)
		if err != nil {
			return Review{}, err
		}
		review.SceneSHA = scene.SHA
		result, err := s.authority.Review(ctx, id, scene, content)
		if err != nil {
			return Review{}, err
		}
		if result.Issues == nil {
			result.Issues = []Issue{}
		}
		review.Targets = []string{s.nodeID}
		review.Results[s.nodeID] = result
	}
	body, err := json.Marshal(review)
	if err != nil {
		return Review{}, err
	}
	_, err = s.db.ExecContext(ctx, "INSERT INTO dungeon_editor_reviews (id, dungeon_id, body, scene_revision, created) VALUES (?,?,?,?,?)",
		review.ID, id, body, scene.Revision, time.Now().UnixMilli())
	return review, err
}

func scanRevision(source rowScanner, includeContent bool) (Revision, error) {
	var item Revision
	var data []byte
	fields := []any{&item.DungeonID, &item.Revision, &item.Created, &item.SHA, &item.Size, &item.Actor, &item.Note}
	if includeContent {
		fields = append(fields, &data)
	}
	err := source.Scan(fields...)
	if errors.Is(err, sql.ErrNoRows) {
		return item, ErrNotFound
	}
	item.Content = data
	return item, err
}

func (s *Service) Revisions(ctx context.Context, id string) ([]RevisionInfo, error) {
	rows, err := s.db.QueryContext(ctx, "SELECT "+revisionFields+" FROM dungeon_editor_publications WHERE dungeon_id=? ORDER BY revision DESC", id)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	items := []RevisionInfo{}
	for rows.Next() {
		item, err := scanRevision(rows, false)
		if err != nil {
			return nil, err
		}
		items = append(items, item.RevisionInfo)
	}
	return items, rows.Err()
}

func (s *Service) Revision(ctx context.Context, id string, revision int64) (Revision, error) {
	return scanRevision(s.db.QueryRowContext(ctx, "SELECT "+revisionFields+", content FROM dungeon_editor_publications WHERE dungeon_id=? AND revision=?", id, revision), true)
}

func (s *Service) Applications(ctx context.Context, id string, revision int64) ([]Application, error) {
	rows, err := s.db.QueryContext(ctx, `SELECT revision, node_id, updated, receipt, state, attempts, retry_after, last_error
		FROM dungeon_editor_publications
		WHERE dungeon_id=? AND (?=0 OR revision=?) ORDER BY revision DESC`, id, revision, revision)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	items := []Application{}
	for rows.Next() {
		app := Application{DungeonID: id}
		var body []byte
		if err := rows.Scan(&app.Revision, &app.NodeID, &app.Updated, &body, &app.State, &app.Attempts, &app.RetryAfter, &app.Message); err != nil {
			return nil, err
		}
		if len(body) > 0 {
			if err := json.Unmarshal(body, &app.Receipt); err != nil {
				return nil, err
			}
		} else if app.Message == "" {
			app.Message = "已提交，等待权威节点应用"
		}
		items = append(items, app)
	}
	return items, rows.Err()
}

func (s *Service) Publish(ctx context.Context, id, actor string, input PublishRequest) (RevisionInfo, error) {
	if input.ExpectedRevision == nil || input.ReviewID == "" {
		return RevisionInfo{}, ErrReview
	}
	lookup := "SELECT " + revisionFields + " FROM dungeon_editor_publications WHERE dungeon_id=? AND review_id=? AND draft_revision=?"
	previous, err := scanRevision(s.db.QueryRowContext(ctx, lookup, id, input.ReviewID, *input.ExpectedRevision), false)
	if err == nil {
		return previous.RevisionInfo, nil
	}
	if !errors.Is(err, ErrNotFound) {
		return RevisionInfo{}, err
	}
	if s.authority == nil {
		return RevisionInfo{}, ErrUnavailable
	}

	draft, err := s.Draft(ctx, id)
	if err != nil {
		return RevisionInfo{}, err
	}
	review, sceneRevision, err := readReview(ctx, s.db, id, input.ReviewID)
	if errors.Is(err, ErrNotFound) {
		return RevisionInfo{}, ErrReview
	}
	if err != nil {
		return RevisionInfo{}, err
	}
	if draft.DraftRevision != *input.ExpectedRevision {
		return RevisionInfo{}, ErrConflict
	}
	if review.DraftRevision != draft.DraftRevision && review.DraftRevision != draft.DraftRevision-1 {
		return RevisionInfo{}, ErrReview
	}
	_, object, err := normalize(draft.Content)
	if err != nil {
		return RevisionInfo{}, err
	}
	if !matchesDefinition(draft, object) {
		return RevisionInfo{}, fmt.Errorf("%w：副本模式、单人策略或来源与模板不一致", ErrInvalid)
	}
	if issues := localIssues(draft.Mode, object); len(issues) > 0 {
		return RevisionInfo{}, fmt.Errorf("%w：%s", ErrInvalid, issues[0].Message)
	}
	if review.ContentSHA != Digest(draft.Content) || !review.passed() || review.Targets[0] != s.nodeID {
		return RevisionInfo{}, ErrReview
	}
	scene, err := s.authority.CurrentScene(ctx, id)
	if err != nil {
		return RevisionInfo{}, err
	}
	if scene.SHA != review.SceneSHA || scene.Revision != sceneRevision {
		return RevisionInfo{}, ErrConflict
	}

	images, err := s.publicationImages(ctx, draft.Content)
	if err != nil {
		return RevisionInfo{}, err
	}
	publicationID, err := randomHex16()
	if err != nil {
		return RevisionInfo{}, err
	}
	if actor == "" {
		actor = "web"
	}
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return RevisionInfo{}, err
	}
	defer tx.Rollback()
	previous, err = scanRevision(tx.QueryRowContext(ctx, lookup, id, input.ReviewID, *input.ExpectedRevision), false)
	if err == nil {
		return previous.RevisionInfo, nil
	}
	if !errors.Is(err, ErrNotFound) {
		return RevisionInfo{}, err
	}
	current, err := getDraft(ctx, tx, id, true)
	if err != nil {
		return RevisionInfo{}, err
	}
	if current.DraftRevision != draft.DraftRevision {
		return RevisionInfo{}, ErrConflict
	}
	info := RevisionInfo{
		DungeonID: id,
		Revision:  current.PublishedRevision + 1,
		Created:   time.Now().UnixMilli(),
		SHA:       review.ContentSHA,
		Size:      len(current.Content),
		Actor:     actor,
		Note:      trimNote(input.Note),
	}
	payload, err := json.Marshal(Publication{
		ID:            publicationID,
		DungeonID:     id,
		DisplayName:   current.DisplayName,
		Revision:      info.Revision,
		DraftRevision: current.DraftRevision,
		Scene:         scene,
		ContentSHA:    info.SHA,
		Content:       current.Content,
		Images:        images,
	})
	if err != nil {
		return RevisionInfo{}, err
	}
	if len(payload) > 64<<20 {
		return RevisionInfo{}, fmt.Errorf("%w：发布包超过 64 MiB", ErrInvalid)
	}
	_, err = tx.ExecContext(ctx, `INSERT INTO dungeon_editor_publications
		(dungeon_id, revision, review_id, publication_id, draft_revision, created, content_sha, content, actor, note, payload, node_id, updated)
		VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`,
		id, info.Revision, review.ID, publicationID, current.DraftRevision, info.Created,
		info.SHA, []byte(current.Content), info.Actor, info.Note, payload, s.nodeID, info.Created)
	if err != nil {
		return RevisionInfo{}, err
	}
	_, err = tx.ExecContext(ctx, "UPDATE dungeon_editor_drafts SET published_revision=? WHERE id=?", info.Revision, id)
	if err != nil {
		return RevisionInfo{}, err
	}
	return info, tx.Commit()
}

func (s *Service) publicationImages(ctx context.Context, content json.RawMessage) (map[string][]byte, error) {
	var definitions struct {
		VisualAssets map[string]struct {
			ContentHash string `json:"contentHash"`
		} `json:"visualAssets"`
	}
	if err := json.Unmarshal(content, &definitions); err != nil {
		return nil, ErrInvalid
	}
	images := map[string][]byte{}
	totalBytes := 0
	for id, asset := range definitions.VisualAssets {
		if asset.ContentHash == "" {
			continue
		}
		if _, found := images[asset.ContentHash]; found {
			continue
		}
		if s.readImage == nil {
			return nil, fmt.Errorf("%w：缺少视觉资源 %s", ErrInvalid, id)
		}
		data, err := s.readImage(ctx, asset.ContentHash)
		if err != nil || Digest(data) != asset.ContentHash {
			return nil, fmt.Errorf("%w：缺少或损坏的视觉资源 %s", ErrInvalid, id)
		}
		totalBytes += len(data)
		if totalBytes > 40<<20 {
			return nil, fmt.Errorf("%w：发布图片超过 40 MiB", ErrInvalid)
		}
		images[asset.ContentHash] = data
	}
	return images, nil
}

func (s *Service) RunDelivery(ctx context.Context) {
	if s.authority == nil {
		return
	}
	ticker := time.NewTicker(time.Second)
	defer ticker.Stop()
	for {
		if err := s.DeliverOne(ctx); err != nil && ctx.Err() == nil {
			slog.Warn("dungeon publication delivery deferred", "error", err)
		}
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
		}
	}
}

func (s *Service) DeliverOne(ctx context.Context) error {
	if s.authority == nil {
		return nil
	}
	s.deliverMu.Lock()
	defer s.deliverMu.Unlock()

	var id string
	var body []byte
	var attempts int
	err := s.db.QueryRowContext(ctx, `SELECT p.publication_id, p.payload, p.attempts
		FROM dungeon_editor_publications p
		WHERE p.state='PENDING' AND p.retry_after<=?
		AND NOT EXISTS (
			SELECT 1 FROM dungeon_editor_publications older
			WHERE older.dungeon_id=p.dungeon_id AND older.state='PENDING' AND older.revision<p.revision
		)
		ORDER BY p.created ASC, p.revision ASC LIMIT 1`, time.Now().UnixMilli()).Scan(&id, &body, &attempts)
	if errors.Is(err, sql.ErrNoRows) {
		return nil
	}
	if err != nil {
		return err
	}
	retry := func(message string, failure error) error {
		now := time.Now()
		delay := time.Second << min(attempts, 6)
		_, dbErr := s.db.ExecContext(ctx, `UPDATE dungeon_editor_publications
			SET attempts=attempts+1, retry_after=?, updated=?, last_error=?
			WHERE publication_id=? AND state='PENDING'`,
			now.Add(delay).UnixMilli(), now.UnixMilli(), message, id)
		return errors.Join(failure, dbErr)
	}
	if err := s.writeArtifact(id, body); err != nil {
		return retry("发布文件写入失败，等待重试", err)
	}
	receipt, err := s.authority.Apply(ctx, body)
	if err != nil {
		return retry("暂未收到权威节点回执，等待重试", err)
	}
	if receipt.State != "APPLIED" && receipt.State != "REJECTED" {
		return retry("游戏回执无效，等待重试", errors.New("invalid authority receipt"))
	}
	if receipt.Issues == nil {
		receipt.Issues = []Issue{}
	}
	response, err := json.Marshal(receipt)
	if err != nil {
		return err
	}
	_, err = s.db.ExecContext(ctx, `UPDATE dungeon_editor_publications
		SET state=?, receipt=?, updated=?, retry_after=0, last_error=''
		WHERE publication_id=? AND state='PENDING'`,
		receipt.State, response, time.Now().UnixMilli(), id)
	return err
}

func (s *Service) writeArtifact(id string, body []byte) error {
	if s.publicationDir == "" {
		return nil
	}
	if err := os.MkdirAll(s.publicationDir, 0755); err != nil {
		return err
	}
	file, err := os.CreateTemp(s.publicationDir, "publication-*.tmp")
	if err != nil {
		return err
	}
	defer os.Remove(file.Name())
	_, writeErr := file.Write(body)
	syncErr := file.Sync()
	closeErr := file.Close()
	if err := errors.Join(writeErr, syncErr, closeErr); err != nil {
		return err
	}
	return os.Rename(file.Name(), filepath.Join(s.publicationDir, id+".json"))
}
