ALTER TABLE digital_ids
  ADD COLUMN state_code VARCHAR(30) NULL AFTER member_id,
  ADD COLUMN card_version INT UNSIGNED NOT NULL DEFAULT 1 AFTER card_pdf_public_id,
  ADD COLUMN preview_generated_at DATETIME NULL AFTER submitted_at,
  ADD COLUMN approved_at DATETIME NULL AFTER issued_at,
  ADD COLUMN rejected_at DATETIME NULL AFTER approved_by,
  ADD COLUMN revoked_at DATETIME NULL AFTER rejected_by,
  ADD INDEX idx_did_state_code (state_code),
  ADD INDEX idx_did_member_status (member_id, status, is_deleted);
