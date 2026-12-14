# 沐川 v0.5.2 — 整理後部署包

## 專案結構

此 ZIP 解壓後，`wrangler.toml`、`src/`、`public/`、`migrations/`、`package.json` 都直接位於專案根目錄。上傳到 GitHub 時，請上傳這些內容本身，不要再包一層資料夾。

## Cloudflare 設定

- Worker name: `muchuan-nanshan`
- Root directory: `/`（留空或根目錄）
- Build command: 留空
- Deploy command: `npm run deploy`
- D1 binding: `DB`，資料庫 `muchuan-nanshan-db`
- 靜態資產目錄：`./public`，binding `ASSETS`

`wrangler.toml` 已填入目前提供的 D1 Database ID。若 Cloudflare 帳戶或資料庫已更換，需改成該帳戶實際 ID。

## D1 Migration（只對全新資料庫依序執行一次）

在 Cloudflare D1 Console 依序執行：

1. `migrations/0001_initial_schema.sql`
2. `migrations/0002_registration_and_business_codes.sql`
3. `migrations/0003_account_api.sql`

不要對已經執行過的資料庫重複執行 `ALTER TABLE` migration。先在 D1 Console 檢查表與欄位，避免重複新增欄位。

## Worker Secrets / Vars

初始化管理員前，先設定 Worker Secret：`ADMIN_INIT_SECRET`（自行產生長且隨機的值）。

Gmail 寄信需要設定 Secrets：`GOOGLE_CLIENT_ID`、`GOOGLE_CLIENT_SECRET`、`GOOGLE_REFRESH_TOKEN`，以及變數 `MAIL_FROM`。不要把任何 Secret 放進 GitHub。

如前端與 API 使用同一 Worker 網域，通常不需要設定 `ALLOWED_ORIGIN`；若拆成不同網域，需將其設為前端完整 Origin。

## 管理員初始化

Migration 完成並部署後，使用本機終端機或 API 工具向 `POST /api/admin/bootstrap` 傳送 JSON：

`{"secret":"你的 ADMIN_INIT_SECRET","name":"呂洋豪","email":"s0918338252@gmail.com","password":"自行設定至少 14 碼密碼"}`

只可成功初始化一次。不要把初始化密碼或 Secret 傳給任何人。初始化後以該 Email＋密碼登入。管理員業務識別碼為 001；核准業務員由 002 起。

## 目前功能界線與測試注意

本包包含帳號註冊、Email 驗證、登入、管理員核准／拒絕的 Worker API 初步實作及前端頁面。Gmail OAuth 必須自行設定才會寄出驗證信。

本包**不是完整正式報件系統**：案件建立／狀態流程、合作夥伴完整後台、R2 文件流程、正式保費及要保書產製等尚未完成或未整合。請只用虛構測試資料；正式保戶資料上線前須完成公司授權、資安與個資合規審查。
