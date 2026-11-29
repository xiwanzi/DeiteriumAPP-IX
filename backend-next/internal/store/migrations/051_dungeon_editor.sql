CREATE TABLE IF NOT EXISTS dungeon_editor_drafts (
 id VARCHAR(96) NOT NULL PRIMARY KEY,
 display_name VARCHAR(128) NOT NULL,
 provider VARCHAR(64) NOT NULL,
 mode VARCHAR(32) NOT NULL,
 draft_revision BIGINT NOT NULL,
 published_revision BIGINT NOT NULL DEFAULT 0,
 content LONGBLOB NOT NULL,
 updated BIGINT NOT NULL,
 source VARCHAR(96) NOT NULL,
 INDEX idx_dungeon_editor_drafts_updated (updated)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS dungeon_editor_draft_history (
 dungeon_id VARCHAR(96) NOT NULL,
 revision BIGINT NOT NULL,
 display_name VARCHAR(128) NOT NULL,
 content LONGBLOB NOT NULL,
 note VARCHAR(512) NOT NULL,
 actor VARCHAR(96) NOT NULL,
 saved BIGINT NOT NULL,
 PRIMARY KEY (dungeon_id, revision),
 CONSTRAINT fk_dungeon_editor_history_draft FOREIGN KEY (dungeon_id) REFERENCES dungeon_editor_drafts(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS dungeon_editor_reviews (
 id CHAR(32) CHARACTER SET ascii COLLATE ascii_bin NOT NULL PRIMARY KEY,
 dungeon_id VARCHAR(96) NOT NULL,
 body LONGBLOB NOT NULL,
 scene_revision BIGINT NOT NULL,
 created BIGINT NOT NULL,
 INDEX idx_dungeon_editor_reviews_dungeon (dungeon_id, created),
 CONSTRAINT fk_dungeon_editor_reviews_draft FOREIGN KEY (dungeon_id) REFERENCES dungeon_editor_drafts(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS dungeon_editor_publications (
 dungeon_id VARCHAR(96) NOT NULL,
 revision BIGINT NOT NULL,
 review_id CHAR(32) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
 publication_id CHAR(32) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
 draft_revision BIGINT NOT NULL,
 created BIGINT NOT NULL,
 content_sha CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
 content LONGBLOB NOT NULL,
 actor VARCHAR(96) NOT NULL,
 note VARCHAR(512) NOT NULL,
 payload LONGBLOB NOT NULL,
 state VARCHAR(16) NOT NULL DEFAULT 'PENDING',
 receipt LONGBLOB NULL,
 node_id VARCHAR(96) NOT NULL,
 updated BIGINT NOT NULL,
 attempts INT NOT NULL DEFAULT 0,
 retry_after BIGINT NOT NULL DEFAULT 0,
 last_error VARCHAR(1024) NOT NULL DEFAULT '',
 PRIMARY KEY (dungeon_id, revision),
 UNIQUE KEY uq_dungeon_editor_pub_review (review_id),
 UNIQUE KEY uq_dungeon_editor_pub_id (publication_id),
 INDEX idx_dungeon_editor_pub_pending (state, retry_after, created),
 CONSTRAINT fk_dungeon_editor_pub_draft FOREIGN KEY (dungeon_id) REFERENCES dungeon_editor_drafts(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
