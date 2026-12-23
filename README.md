# 國中會考英文多題型刷題網站（方案 B）

採用 **「前端靜態網頁（GitHub Pages）＋ Google 雲端硬碟題庫 ＋ Google Apps Script (GAS) 轉運站」** 零後端維運架構，達成 **「只要將新的 `.json` 題庫檔拖進 Google 雲端硬碟資料夾，網站即自動新增題庫」** 的零程式碼擴充體驗。

---

## 一、核心功能特色

- **零程式碼雲端題庫擴充**：掃描 Google Drive `CAP_English_Bank` 底下的 `listening`、`grammar`、`reading` 三個子資料夾，自動更新前端題庫清單。
- **開箱即用離線展示模式**：尚未設定 GAS 網址時，自動載入本地 `demo_data.js`（含英聽、文法、閱讀範例各 2 題組），雙擊 `index.html` 即可直接體驗所有功能。
- **本地貼上 JSON 即時測試**：新產出題庫時免先上傳雲端硬碟，直接貼上 JSON 文字或選取本機 `.json` 檔即可試聽語音與試寫測驗。
- **雙測驗模式**：
  - **即時核對模式**：每答完一題立即顯示對錯、英文逐字稿（支援點擊單句重聽）、中文翻譯、會考解析與考點標籤。
  - **全卷模考模式**：附計時器與題號快速跳轉列，全卷作答完畢統一交卷，提供總分、答對率、知識點弱項分析與逐題檢討。
- **Web Speech API 英聽語音引擎**：
  - 支援 `0.8x`（慢速精聽）、`0.95x`（會考標準）、`1.1x`（進階挑戰）三段語速。
  - 依 `script` 逐句朗讀，自動區分 `M`（男聲／較低音調）與 `W`（女聲／較高音調），對話結束後自動停頓 `0.8` 秒再朗讀題目問句。
  - 行動裝置防呆：絕不自動播放，一律由使用者點擊觸發；切換題目、離開頁面或切至背景時自動停止殘留語音。
- **手機優先響應式設計**：閱讀題組於電腦版採「左文右題」固定捲動分欄，於手機版採「上方文章可收合／置頂、下方滑動答題」，並支援調整文章字體大小。
- **自動錯題本與進度備份（`localStorage`）**：
  - 答錯自動收錄至錯題本，支援依「題型」與「知識點標籤（`tags`）」篩選重練，答對後可手動移出錯題本。
  - 支援匯出／匯入 `.json` 進度備份檔，方便手機與電腦間換裝置同步紀錄。

---

## 二、專案檔案結構

```text
english/
├── index.html      # 前端主頁面（手機優先響應式介面與各視圖結構）
├── style.css       # 樣式表（電腦左右分欄／手機文章收合／聲波動畫）
├── app.js          # 前端主程式（GAS 串接、題型渲染、TTS 引擎、錯題本）
├── demo_data.js    # 離線展示用範例題庫（英聽、文法、閱讀各 2 題組）
├── gas/
│   └── Code.gs     # Google Apps Script 雲端題庫 API 轉運站程式碼
└── README.md       # 本部署與使用說明文件
```

---

## 三、本機快速體驗（免設定雲端）

1. 直接在檔案總管**雙擊開啟 `index.html`**（或使用 VS Code `Live Server` 套件開啟）。
2. 網站偵測到 `app.js` 的 `GAS_API_URL` 尚未填寫，會自動進入「離線展示模式」載入範例題庫。
3. 可直接測試英聽語音、文法填空、閱讀題組、即時／模考雙模式、錯題本標籤篩選，以及右上角的「貼上 JSON」與「備份／設定」功能。

---

## 四、正式上線部署步驟（完整 4 步驟）

### 步驟 1：建立 Google 雲端硬碟題庫資料夾

1. 前往 [Google 雲端硬碟](https://drive.google.com/)，建立一個根資料夾，命名為 `CAP_English_Bank`。
2. 點進 `CAP_English_Bank` 資料夾，在裡面建立三個**英文小寫**子資料夾：
   - `listening`（放英聽題庫 `.json`）
   - `grammar`（放文法題庫 `.json`）
   - `reading`（放閱讀題庫 `.json`）
3. 停留在 `CAP_English_Bank` 資料夾畫面，複製瀏覽器網址列 `folders/` 後面的那串英數字，這就是您的 **`ROOT_FOLDER_ID`**。
   - 範例網址：`https://drive.google.com/drive/folders/1AbCdEfGhIjKlMnOpQrStUvWxYz`
   - 則資料夾 ID 為：`1AbCdEfGhIjKlMnOpQrStUvWxYz`

---

### 步驟 2：貼上並部署 Google Apps Script（`Code.gs`）

1. 前往 [Google Apps Script](https://script.google.com/)，點擊左上角「**新專案**」（專案名稱可改為 `CAP_English_API`）。
2. 將編輯器內預設的 `function myFunction() {}` 全部刪除，完整貼上本專案 [gas/Code.gs](gas/Code.gs) 的所有程式碼。
3. 找到頂部設定處，將 `ROOT_FOLDER_ID` 換成步驟 1 複製的資料夾 ID：
   ```javascript
   const ROOT_FOLDER_ID = '貼上您的資料夾ID';
   ```
4. 按 `Ctrl + S` 儲存專案。
5. **（建議）先授權並測試**：
   - 在工具列函式下拉選單選擇 `testListApi`，點擊「**執行**」。
   - 依提示完成 Google 帳號授權（若出現「Google 尚未驗證這個應用程式」，點「進階」→「前往專案（不安全）」→「允許」）。
   - 確認下方執行紀錄印出 `[]` 或您已放入的題庫 JSON 清單即代表權限正常。
6. **部署為 Web App**：
   - 點擊右上角「**部署**」→「**新增部署**」。
   - 左側齒輪「選取類型」選擇「**網頁應用程式**」。
   - **執行身分**：選擇「**我**」。
   - **誰可以存取**：選擇「**所有人**」。
   - 點擊「**部署**」，複製產出的「**網頁應用程式網址**」（結尾通常為 `/exec`）。

> **重要提醒**：日後若修改過 `Code.gs`，必須點「部署」→「管理部署作業」→ 點選編輯圖示 → 版本選「**建立新版本**」再部署，修改才會生效。

---

### 步驟 3：填入 GAS 網址到前端 `app.js`

1. 開啟本專案的 [app.js](app.js)。
2. 找到檔案最上方的 `GAS_API_URL`，貼上步驟 2 複製的網頁應用程式網址：
   ```javascript
   const GAS_API_URL = 'https://script.google.com/macros/s/AKfycb.../exec';
   ```
3. 儲存檔案後重新開啟 `index.html`，右上角狀態顯示為「**☁️ 雲端題庫已連線**」即成功串接。

> **小技巧**：您也可以先不改程式碼，直接點擊網頁右上角「**備份／設定**」填入暫存 GAS 網址進行測試。

---

### 步驟 4：推上 GitHub Pages 公開使用

1. 在 [GitHub](https://github.com/) 建立一個新的公開儲存庫（Repository），例如 `cap-english-practice`。
2. 將本專案檔案（`index.html`、`style.css`、`app.js`、`demo_data.js`、`README.md`、`gas/Code.gs`）推送至 `main` 分支：
   ```bash
   git init
   git add .
   git commit -m "初始化國中會考英文刷題網站"
   git branch -M main
   git remote add origin https://github.com/您的帳號/cap-english-practice.git
   git push -u origin main
   ```
3. 進入該 GitHub 儲存庫的 **Settings** → 左側選單 **Pages**：
   - **Source** 選擇 `Deploy from a branch`。
   - **Branch** 選擇 `main`、資料夾選 `/ (root)`，點擊 **Save**。
4. 等待約 1～2 分鐘，即可透過 `https://您的帳號.github.io/cap-english-practice/` 在手機、平板與電腦上隨時刷題！

---

## 五、日後新增題庫方式與 JSON 格式規範

日後只要製作好 `.json` 檔案（請以 **UTF-8** 編碼儲存），直接拖進 Google 雲端硬碟 `CAP_English_Bank` 底下的 `listening`、`grammar` 或 `reading` 資料夾，重新整理網站即可自動顯示。

### 通用題庫 JSON 格式範例

```json
{
  "packId": "cap_listening_01",
  "title": "會考英聽模擬第 1 回",
  "category": "listening",
  "difficulty": "standard",
  "items": [
    {
      "id": "L001",
      "type": "listening",
      "subType": "dialogue",
      "tags": ["轉折詞", "時間推算"],
      "script": [
        { "speaker": "M", "text": "Are we still meeting at six?" },
        { "speaker": "W", "text": "Actually, I have to work late. Let's make it seven." }
      ],
      "question": "What time will they meet?",
      "options": ["At 6:00.", "At 7:00.", "At 8:00."],
      "answer": 1,
      "translation": "男：我們還是六點見嗎？\n女：其實我得加班，改七點吧。",
      "explanation": "聽到 Actually 要提高警覺，原本的六點是干擾選項，改期後的七點才是答案。"
    },
    {
      "id": "G001",
      "type": "grammar",
      "tags": ["現在完成式", "since/for"],
      "stem": "My brother ______ in Taipei since he graduated from college.",
      "options": ["lives", "lived", "has lived", "is living"],
      "answer": 2,
      "translation": "我哥哥自從大學畢業後就一直住在台北。",
      "explanation": "句尾有 since + 過去式子句，主要子句必用現在完成式。"
    },
    {
      "id": "R001",
      "type": "reading",
      "tags": ["閱讀題組", "海報公告"],
      "passageTitle": "Sunny Bookstore Weekend Sale",
      "passage": [
        "All comic books are 20% off this Saturday and Sunday.",
        "If you spend over NT$500, you will get a free tote bag."
      ],
      "translation": "陽光書店週末特賣\n本週六與週日所有漫畫書一律八折。\n消費滿 500 元贈送免費帆布袋。",
      "subQuestions": [
        {
          "id": "R001-1",
          "question": "When can people buy cheaper comic books?",
          "options": ["On Friday.", "On the weekend.", "Every day.", "Next Monday."],
          "answer": 1,
          "explanation": "文章第一句明確提到 this Saturday and Sunday。"
        }
      ]
    }
  ]
}
```

### 欄位注意事項

- `answer` 為**從 0 開始計算的選項索引**（`0` 代表 A、`1` 代表 B、`2` 代表 C、`3` 代表 D）。
- `packId` 建議每份題庫保持唯一（例如 `cap_grammar_01`、`cap_grammar_02`），以確保學習進度與錯題本歸類正確。
- 上傳雲端硬碟前，建議先使用網站右上角「**貼上 JSON**」功能進行格式驗證與語音試聽。

---

## 六、技術防踩雷說明

1. **GAS CORS 機制**：前端呼叫 GAS API 時未附加任何自訂 HTTP Headers，直接使用原生 `fetch(url)`，可自動跟隨 Google Apps Script 的 302 轉址並順利取得 JSON，不會觸發瀏覽器 CORS preflight 錯誤。
2. **雲端硬碟存取安全**：`gas/Code.gs` 在 `?action=get&fileId=...` 時會驗證檔案必須為 `.json` 且確實位於 `ROOT_FOLDER_ID` 底下的允許子資料夾內，避免暴露雲端硬碟中其他私人檔案。
3. **手機英聽播音**：iOS Safari 與 Android Chrome 禁止網頁自動播放語音，因此所有朗讀皆由使用者點擊播放鈕觸發，切題或離開頁面皆自動呼叫 `speechSynthesis.cancel()` 避免聲音重疊。
