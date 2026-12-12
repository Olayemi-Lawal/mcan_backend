ALTER TABLE users
  ADD COLUMN state_code VARCHAR(30) NULL AFTER member_id,
  ADD UNIQUE INDEX uq_users_state_code (state_code);
