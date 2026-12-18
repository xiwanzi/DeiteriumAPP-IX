-- One reusable invitation per squad. Only the captain receives this code.
-- Existing invitation records remain as historical receipts.
ALTER TABLE reservation_squads
 ADD COLUMN IF NOT EXISTS share_code CHAR(43) CHARACTER SET ascii COLLATE ascii_bin NULL,
 ADD UNIQUE KEY IF NOT EXISTS uq_squad_share_code (share_code);
