PRAGMA foreign_keys = ON;

-- v0.5.2：業務員自行註冊、管理員審核，以及全系統統一業務識別碼。
-- 舊帳號預設為 active；新註冊流程必須明確寫入 pending_email / pending_review，且 is_active=0。
ALTER TABLE users ADD COLUMN registration_status TEXT NOT NULL DEFAULT 'active'
  CHECK (registration_status IN ('active','pending_email','pending_review','rejected','suspended'));
ALTER TABLE users ADD COLUMN email_verified_at TEXT;
ALTER TABLE users ADD COLUMN approved_by TEXT REFERENCES users(id);
ALTER TABLE users ADD COLUMN approved_at TEXT;
ALTER TABLE users ADD COLUMN rejected_reason TEXT;
ALTER TABLE users ADD COLUMN business_code TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS idx_users_business_code_unique
  ON users(business_code) WHERE business_code IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_users_registration_status
  ON users(role, registration_status, created_at);

-- 一次性 Email 驗證／邀請 token 僅儲存雜湊；明文 token 只在寄信時短暫使用。
CREATE TABLE IF NOT EXISTS account_tokens (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  purpose TEXT NOT NULL CHECK (purpose IN ('verify_email','activate_invitation','reset_password')),
  token_hash TEXT NOT NULL UNIQUE,
  expires_at TEXT NOT NULL,
  used_at TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS idx_account_tokens_user_purpose
  ON account_tokens(user_id, purpose, expires_at);

-- 001 保留給管理員；第一位通過審核的業務員從 002 開始。
-- 此表只保存下一個可分配號碼；分配時必須在 D1 transaction/batch 中原子更新。
CREATE TABLE IF NOT EXISTS business_code_sequence (
  sequence_name TEXT PRIMARY KEY CHECK (sequence_name = 'global'),
  next_number INTEGER NOT NULL CHECK (next_number >= 2),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
INSERT OR IGNORE INTO business_code_sequence(sequence_name, next_number)
VALUES ('global', 2);

-- 管理員初始化完成時，必須建立 role='admin' 且 business_code='001' 的帳號。
-- 本 migration 不建立管理員、不設定密碼，也不開放登入或正式收件 API。
