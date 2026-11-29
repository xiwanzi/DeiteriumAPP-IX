CREATE TABLE IF NOT EXISTS social_friends_v2 (
  user_lo VARCHAR(40) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  user_hi VARCHAR(40) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  created_at DATETIME(6) NOT NULL,
  PRIMARY KEY (user_lo, user_hi),
  INDEX ix_social_friends_hi (user_hi, user_lo),
  CONSTRAINT fk_social_friends_lo FOREIGN KEY (user_lo) REFERENCES identities(id),
  CONSTRAINT fk_social_friends_hi FOREIGN KEY (user_hi) REFERENCES identities(id)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS social_friend_requests_v2 (
  request_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin PRIMARY KEY,
  from_user_id VARCHAR(40) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  to_user_id VARCHAR(40) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  message VARCHAR(80) NOT NULL DEFAULT '',
  status VARCHAR(16) CHARACTER SET ascii NOT NULL DEFAULT 'pending',
  created_at DATETIME(6) NOT NULL,
  updated_at DATETIME(6) NOT NULL,
  UNIQUE KEY uq_social_friend_request_pair (from_user_id, to_user_id),
  INDEX ix_social_friend_request_to (to_user_id, status, updated_at),
  INDEX ix_social_friend_request_from (from_user_id, status, updated_at),
  CONSTRAINT fk_social_friend_request_from FOREIGN KEY (from_user_id) REFERENCES identities(id),
  CONSTRAINT fk_social_friend_request_to FOREIGN KEY (to_user_id) REFERENCES identities(id)
) ENGINE=InnoDB;

INSERT IGNORE INTO social_friends_v2 (user_lo, user_hi, created_at)
SELECT user_lo, user_hi, updated_at FROM social_conversations_v2;
