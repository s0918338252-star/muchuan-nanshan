// 資料表一律用 mc_ 開頭，可以和舊版資料表放在同一個 D1，不會互相影響。
// Worker 第一次收到請求時自動建立，不需要手動執行 SQL。
export const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS mc_users (id TEXT PRIMARY KEY, role TEXT NOT NULL CHECK (role IN ('admin','agent','client')), name TEXT NOT NULL,
    email TEXT NOT NULL UNIQUE COLLATE NOCASE, phone TEXT NOT NULL DEFAULT '', pw_hash TEXT NOT NULL, status TEXT NOT NULL CHECK (status IN ('pending','active','disabled','rejected')),
    business_code TEXT UNIQUE, created_at TEXT NOT NULL, last_login_at TEXT)`,
  `CREATE TABLE IF NOT EXISTS mc_sessions (token_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES mc_users(id), expires_at TEXT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS mc_cases (id TEXT PRIMARY KEY, case_no TEXT NOT NULL UNIQUE, case_date TEXT NOT NULL, product TEXT NOT NULL CHECK (product IN ('travel','vehicle')),
    agent_id TEXT NOT NULL REFERENCES mc_users(id), client_id TEXT REFERENCES mc_users(id), status TEXT NOT NULL, title TEXT NOT NULL, subtitle TEXT NOT NULL,
    start_date TEXT, end_date TEXT, people_count INTEGER NOT NULL, payload BLOB NOT NULL, policy_no TEXT, premium INTEGER, created_at TEXT NOT NULL, updated_at TEXT NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS mc_cases_agent ON mc_cases (agent_id, created_at)`,
  `CREATE INDEX IF NOT EXISTS mc_cases_client ON mc_cases (client_id, created_at)`,
  `CREATE INDEX IF NOT EXISTS mc_cases_date ON mc_cases (case_date)`,
  `CREATE TABLE IF NOT EXISTS mc_events (id INTEGER PRIMARY KEY AUTOINCREMENT, case_id TEXT NOT NULL REFERENCES mc_cases(id), actor_id TEXT NOT NULL REFERENCES mc_users(id),
    type TEXT NOT NULL, from_status TEXT, to_status TEXT, note TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS mc_events_case ON mc_events (case_id, id)`,
  `CREATE TABLE IF NOT EXISTS mc_files (id TEXT PRIMARY KEY, case_id TEXT NOT NULL REFERENCES mc_cases(id), name TEXT NOT NULL, size INTEGER NOT NULL, data BLOB NOT NULL, created_at TEXT NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS mc_files_case ON mc_files (case_id)`,
  `CREATE TABLE IF NOT EXISTS mc_tokens (token_hash TEXT PRIMARY KEY, kind TEXT NOT NULL, ref_id TEXT NOT NULL, attempts INTEGER NOT NULL DEFAULT 0, expires_at TEXT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS mc_attempts (key TEXT NOT NULL, at TEXT NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS mc_attempts_key ON mc_attempts (key, at)`,
  `CREATE TABLE IF NOT EXISTS mc_audit (id INTEGER PRIMARY KEY AUTOINCREMENT, actor_id TEXT, action TEXT NOT NULL, target TEXT NOT NULL, ip TEXT NOT NULL, at TEXT NOT NULL)`,
  // 保戶資料：每位公司夥伴各自一份。id_hash 是加了金鑰的雜湊，資料庫裡看不到身分證字號
  `CREATE TABLE IF NOT EXISTS mc_people (id TEXT PRIMARY KEY, agent_id TEXT NOT NULL REFERENCES mc_users(id), id_hash TEXT NOT NULL, payload BLOB NOT NULL, updated_at TEXT NOT NULL, UNIQUE (agent_id, id_hash))`,
  `CREATE INDEX IF NOT EXISTS mc_people_hash ON mc_people (id_hash, updated_at)`,
  // 沐川編號：完成案件時產生，NS＋年份＋序號，每年從 001 開始
  `CREATE TABLE IF NOT EXISTS mc_serials (case_id TEXT PRIMARY KEY REFERENCES mc_cases(id), year TEXT NOT NULL, n INTEGER NOT NULL, no TEXT NOT NULL UNIQUE, UNIQUE (year, n))`,
  // 要保書、保單等文件：加密後切成小段存放，避開 D1 單列 2 MB 的上限
  `CREATE TABLE IF NOT EXISTS mc_docs (id TEXT PRIMARY KEY, case_id TEXT NOT NULL REFERENCES mc_cases(id), uploader_id TEXT NOT NULL REFERENCES mc_users(id), kind TEXT NOT NULL, name TEXT NOT NULL, mime TEXT NOT NULL, size INTEGER NOT NULL, created_at TEXT NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS mc_docs_case ON mc_docs (case_id)`,
  `CREATE TABLE IF NOT EXISTS mc_doc_parts (doc_id TEXT NOT NULL, n INTEGER NOT NULL, data BLOB NOT NULL, PRIMARY KEY (doc_id, n))`,
  // 案件留言：partner_id 是留言當時的合作夥伴，改派後新的人看不到先前的對話
  `CREATE TABLE IF NOT EXISTS mc_messages (id TEXT PRIMARY KEY, case_id TEXT NOT NULL REFERENCES mc_cases(id), partner_id TEXT NOT NULL, user_id TEXT NOT NULL REFERENCES mc_users(id), body BLOB NOT NULL, created_at TEXT NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS mc_messages_case ON mc_messages (case_id, created_at)`,
  `CREATE TABLE IF NOT EXISTS mc_notices (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id TEXT NOT NULL REFERENCES mc_users(id), case_id TEXT, title TEXT NOT NULL, body TEXT NOT NULL, created_at TEXT NOT NULL, read_at TEXT)`,
  `CREATE INDEX IF NOT EXISTS mc_notices_user ON mc_notices (user_id, id)`,
  `CREATE TABLE IF NOT EXISTS mc_push (endpoint TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES mc_users(id), p256dh TEXT NOT NULL, auth TEXT NOT NULL, created_at TEXT NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS mc_push_user ON mc_push (user_id)`,
  `CREATE TABLE IF NOT EXISTS mc_config (key TEXT PRIMARY KEY, value BLOB NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS mc_cache (key TEXT PRIMARY KEY, value TEXT NOT NULL, fetched_at TEXT NOT NULL, expires_at TEXT NOT NULL)`,
  // 案件編號開頭由 MC 改為 NS（南山產物），重複執行沒有影響
  `UPDATE mc_cases SET case_no = 'NS' || substr(case_no, 3) WHERE case_no LIKE 'MC%'`,
];
