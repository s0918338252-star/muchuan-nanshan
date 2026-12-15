# 沐川｜南山產物報件系統 v0.5.4 診斷修正版

## 本版修正
- 整理為單一正確專案根目錄，移除 GitHub ZIP 內重複的巢狀舊專案，避免部署時選錯 Worker 原始碼。
- 新增 `/setup.html` 管理員首次初始化頁，不必再到 DevTools 貼程式碼。
- `/api/admin/bootstrap` 保留階段式診斷，並在初始化失敗時回傳不含密鑰／密碼的例外類型與訊息，便於精準定位 PBKDF2 雜湊失敗原因。
- 初始化成功後仍以資料庫旗標阻止第二次建立管理員。
- 保留既有 D1 schema 與業務審核流程；不會自動重跑或刪除資料庫 Migration。

## 這一版的用途
這是診斷版，不宣稱已修復 PBKDF2 根因。前一版只回報 `bootstrap-create-password-hash`，沒有回傳實際例外，因此無法負責任地猜測修法。部署本版後，再執行一次初始化，畫面會顯示具體錯誤類型；請只回傳錯誤訊息，不要回傳密鑰或密碼。

## Cloudflare 部署
1. 將本 ZIP 解壓縮，進入 `muchuan-nanshan-v0.5.3` 資料夾。
2. 用此資料夾內的檔案完整取代 GitHub `muchuan-nanshan` Repository 根目錄舊檔案；不要把整個資料夾再包一層上傳。
3. 確認 Repository 根目錄直接看得到 `wrangler.toml`、`src/`、`public/`、`migrations/`、`package.json`。
4. Cloudflare Workers & Pages → `muchuan-nanshan` → Deployments，等待最新部署顯示 Ready。
5. 確認 Worker 的 D1 binding 名稱是 `DB`，指向 `muchuan-nanshan-db`；確認 Secret 名稱是 `ADMIN_INIT_SECRET`。不要更改或貼出 Secret 值。
6. 開啟 `https://muchuan-nanshan.muchuan.workers.dev/api/admin/bootstrap/status`，確認資料表存在且 `adminCount` 為 0。
7. 開啟 `https://muchuan-nanshan.muchuan.workers.dev/setup.html`，輸入 `ADMIN_INIT_SECRET` 及自行設定的管理員密碼（至少 14 碼），建立管理員。
8. 成功後到 `/admin.html` 登入。管理員 Email 為 `s0918338252@gmail.com`，密碼就是初始化時設定的密碼。

## 注意
- 不要在公開聊天或截圖中分享 `ADMIN_INIT_SECRET` 或管理員密碼。
- 此修正版不會自動啟用 Gmail 寄信；Health 回傳 `mailConfigured:false` 代表 Email 驗證寄信尚未設定。管理員初始化不依賴 Gmail。
- 目前案件正式收件、保戶個資加密與 R2 文件流程仍需完成正式驗證後，才可投入真實保戶資料。
