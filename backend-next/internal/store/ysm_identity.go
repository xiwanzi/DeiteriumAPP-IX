package store

import "context"

// YSMIdentity is an authorization projection of the existing website account.
// Neither this query nor Cloud login creates or binds a website account.
type YSMIdentity struct {
	UserID        string `json:"userId"`
	ProfileUUID   string `json:"profileUuid"`
	ModelAccess   bool   `json:"modelAccess"`
	Administrator bool   `json:"administrator"`
}

func (s *Store) YSMIdentity(ctx context.Context, uuid string) (v YSMIdentity, err error) {
	// Cloud has already proved ownership of this official UUID. Website registration
	// is enough for models. Never promote a registration to a community binding or
	// project an admin role until both the game and the community have verified it.
	// The two UUID columns are individually unique, but can collide across old rows.
	err = s.DB.QueryRowContext(ctx, `SELECT i.id,COALESCE(i.profile_uuid,i.server_uuid),TRUE,
 i.game_verified AND EXISTS(SELECT 1 FROM identity_permissions p WHERE p.user_id=i.id AND p.permission='platform.admin')
 FROM identities i WHERE i.status='active' AND (
   (i.profile_uuid=? AND i.game_verified=FALSE AND i.server_uuid IS NULL)
   OR (i.server_uuid=? AND i.game_verified=TRUE AND (i.profile_uuid IS NULL OR i.profile_uuid=i.server_uuid))
 ) AND NOT EXISTS (
   SELECT 1 FROM identities other WHERE other.id<>i.id AND (other.profile_uuid=? OR other.server_uuid=?)
 )`, uuid, uuid, uuid, uuid).
		Scan(&v.UserID, &v.ProfileUUID, &v.ModelAccess, &v.Administrator)
	return
}
