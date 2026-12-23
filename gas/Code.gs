/**
 * ============================================================================
 * 國中會考英文多題型刷題網站 — Google Apps Script (GAS) 題庫轉運站（極速清單版）
 * ============================================================================
 *
 * 【效能加速架構】
 * 1. 雲端清單檔（manifest.json）：存放於 CAP_English_Bank 根資料夾，記錄所有題庫檔頭資訊。
 * 2. 智慧增量比對：每次 ?action=list 僅掃描三個子資料夾的檔案中繼資料（檔名、ID、更新時間），
 *    未變動的檔案直接沿用 manifest.json，僅對「新增或修改過」的 .json 檔讀取內容並自動回寫清單！
 * 3. ScriptCache 記憶體快取（10 分鐘）：一般訪客開啟網站可在 1 秒內直接取得完整清單；
 *    前端點擊「重新整理題庫」時會附帶 ?refresh=1 強制略過快取並執行增量比對。
 *
 * 【支援的 API 端點】
 * - 取得題庫清單：GET <WebAppURL>?action=list（可選 &refresh=1 強制增量重建）
 * - 取得單一題庫：GET <WebAppURL>?action=get&fileId=<檔案ID>
 */

// ============================================================================
// 【請在此填入您的 Google 雲端硬碟根資料夾 ID】
// 取得方式：在瀏覽器開啟 CAP_English_Bank 資料夾，網址列中
// https://drive.google.com/drive/folders/【這一段就是資料夾ID】
// ============================================================================
const ROOT_FOLDER_ID = '1r7OHqGmI_-XCX-UbjV_XeZr_-hjtEYqN';

// 允許掃描的三個子資料夾名稱（對應前端：英聽、文法、閱讀）
const ALLOWED_CATEGORIES = ['listening', 'grammar', 'reading'];

// 儲存於根資料夾的題庫索引清單檔名與 ScriptCache 快取設定
const MANIFEST_FILE_NAME = 'manifest.json';
const LIST_CACHE_KEY = 'CAP_ENGLISH_PACK_LIST_V2';
const LIST_CACHE_TTL_SECONDS = 600; // 10 分鐘快取

/**
 * Web App 主要入口函式（處理所有 GET 請求）
 * @param {GoogleAppsScript.Events.DoGet} e - 請求參數物件
 * @returns {GoogleAppsScript.Content.TextOutput} JSON 格式回應
 */
function doGet(e) {
  try {
    if (!ROOT_FOLDER_ID || ROOT_FOLDER_ID === '填入雲端硬碟根資料夾ID') {
      return createJsonOutput_({
        error: true,
        message: '尚未設定 ROOT_FOLDER_ID，請於 gas/Code.gs 頂部填入雲端硬碟根資料夾 ID 後重新部署。'
      });
    }

    const params = (e && e.parameter) ? e.parameter : {};
    const action = String(params.action || 'list').trim().toLowerCase();

    if (action === 'list') {
      const forceRefresh = String(params.refresh || '').trim() === '1';
      return handleListAction_(forceRefresh);
    }

    if (action === 'get') {
      const fileId = String(params.fileId || '').trim();
      return handleGetAction_(fileId);
    }

    return createJsonOutput_({
      error: true,
      message: '不支援的 action 參數：' + action + '（僅支援 list 與 get）'
    });
  } catch (err) {
    return createJsonOutput_({
      error: true,
      message: '伺服器處理請求時發生錯誤：' + (err && err.message ? err.message : String(err))
    });
  }
}

/**
 * API 1：極速取得題庫清單（ScriptCache → manifest.json 增量比對 → 僅解析新檔／異動檔）
 * @param {boolean} forceRefresh - 是否略過記憶體快取強制比對雲端資料夾
 * @returns {GoogleAppsScript.Content.TextOutput}
 */
function handleListAction_(forceRefresh) {
  const cache = CacheService.getScriptCache();

  // 第 1 層加速：命中記憶體快取直接秒回（免觸碰 Drive API）
  if (!forceRefresh) {
    const cachedJson = cache.get(LIST_CACHE_KEY);
    if (cachedJson) {
      return ContentService
        .createTextOutput(cachedJson)
        .setMimeType(ContentService.MimeType.JSON);
    }
  }

  const rootFolder = DriveApp.getFolderById(ROOT_FOLDER_ID);
  const subFolderMap = getCategorySubFolders_(rootFolder);

  // 第 2 層加速：讀取根資料夾內的 manifest.json 既有索引（僅 1 次檔案讀取）
  const manifestInfo = readManifest_(rootFolder);
  const manifestById = {};
  manifestInfo.items.forEach(function (entry) {
    if (entry && entry.fileId) {
      manifestById[entry.fileId] = entry;
    }
  });

  const result = [];
  let manifestChanged = !manifestInfo.file;
  const seenIds = {};

  ALLOWED_CATEGORIES.forEach(function (category) {
    const folder = subFolderMap[category];
    if (!folder) {
      return;
    }

    const files = folder.getFiles();
    while (files.hasNext()) {
      const file = files.next();
      if (file.isTrashed()) {
        continue;
      }

      const fileName = file.getName();
      if (!/\.json$/i.test(fileName)) {
        continue;
      }

      const fileId = file.getId();
      const updatedAt = file.getLastUpdated().toISOString();
      seenIds[fileId] = true;

      // 檢查 manifest.json 是否已有相同 fileId、檔名、分類與更新時間的紀錄
      const existing = manifestById[fileId];
      if (
        existing &&
        existing.updatedAt === updatedAt &&
        existing.fileName === fileName &&
        existing.category === category
      ) {
        result.push(existing);
        continue;
      }

      // 僅對「新增」或「修改過」的檔案讀取內容解析標頭
      manifestChanged = true;
      result.push(parseFileMetadata_(file, fileId, fileName, category, updatedAt));
    }
  });

  // 檢查是否有檔案已從資料夾移除（若數量不同即代表有刪除）
  if (Object.keys(seenIds).length !== Object.keys(manifestById).length) {
    manifestChanged = true;
  }

  // 依分類順序與檔名自然排序
  result.sort(function (a, b) {
    const catDiff = ALLOWED_CATEGORIES.indexOf(a.category) - ALLOWED_CATEGORIES.indexOf(b.category);
    if (catDiff !== 0) {
      return catDiff;
    }
    return a.fileName.localeCompare(b.fileName, 'zh-Hant', { numeric: true });
  });

  const jsonText = JSON.stringify(result);

  // 若清單有新增／修改／刪除，自動同步更新雲端 manifest.json
  if (manifestChanged) {
    writeManifest_(rootFolder, manifestInfo.file, jsonText);
  }

  // 寫入 10 分鐘記憶體快取（CacheService 單筆上限 100KB，加 try/catch 避免超限報錯）
  try {
    if (jsonText.length < 95000) {
      cache.put(LIST_CACHE_KEY, jsonText, LIST_CACHE_TTL_SECONDS);
    }
  } catch (cacheErr) {
    Logger.log('寫入 ScriptCache 略過：' + cacheErr.message);
  }

  return ContentService
    .createTextOutput(jsonText)
    .setMimeType(ContentService.MimeType.JSON);
}

/**
 * 解析單一新增或異動題庫檔案的標頭中繼資料
 */
function parseFileMetadata_(file, fileId, fileName, category, updatedAt) {
  let packId = fileId;
  let title = fileName.replace(/\.json$/i, '');
  let difficulty = 'standard';
  let itemCount = 0;
  let questionCount = 0;

  try {
    const rawText = stripBom_(file.getBlob().getDataAsString('UTF-8'));
    const parsed = JSON.parse(rawText);

    if (parsed && typeof parsed.packId === 'string' && parsed.packId.trim()) {
      packId = parsed.packId.trim();
    }
    if (parsed && typeof parsed.title === 'string' && parsed.title.trim()) {
      title = parsed.title.trim();
    }
    if (parsed && typeof parsed.difficulty === 'string' && parsed.difficulty.trim()) {
      difficulty = parsed.difficulty.trim();
    }
    if (parsed && Array.isArray(parsed.items)) {
      itemCount = parsed.items.length;
      questionCount = countTotalQuestions_(parsed.items);
    }
  } catch (parseErr) {
    Logger.log('解析題庫檔頭失敗（' + fileName + '）：' + parseErr.message);
  }

  return {
    fileId: fileId,
    packId: packId,
    fileName: fileName,
    title: title,
    category: category,
    difficulty: difficulty,
    itemCount: itemCount,
    questionCount: questionCount,
    updatedAt: updatedAt
  };
}

/**
 * 讀取根資料夾中的 manifest.json（若不存在則回傳空陣列）
 * @param {GoogleAppsScript.Drive.Folder} rootFolder
 * @returns {{ file: GoogleAppsScript.Drive.File|null, items: Array }}
 */
function readManifest_(rootFolder) {
  try {
    const files = rootFolder.getFilesByName(MANIFEST_FILE_NAME);
    while (files.hasNext()) {
      const f = files.next();
      if (f.isTrashed()) {
        continue;
      }
      const raw = stripBom_(f.getBlob().getDataAsString('UTF-8'));
      const parsed = JSON.parse(raw);
      return {
        file: f,
        items: Array.isArray(parsed) ? parsed : []
      };
    }
  } catch (err) {
    Logger.log('讀取 manifest.json 失敗，將重新建立：' + err.message);
  }
  return { file: null, items: [] };
}

/**
 * 將最新清單同步寫回根資料夾的 manifest.json
 * @param {GoogleAppsScript.Drive.Folder} rootFolder
 * @param {GoogleAppsScript.Drive.File|null} existingFile
 * @param {string} jsonText
 */
function writeManifest_(rootFolder, existingFile, jsonText) {
  try {
    if (existingFile) {
      existingFile.setContent(jsonText);
    } else {
      rootFolder.createFile(MANIFEST_FILE_NAME, jsonText, MimeType.PLAIN_TEXT);
    }
  } catch (err) {
    Logger.log('寫入 manifest.json 失敗：' + err.message);
  }
}

/**
 * API 2：依 fileId 讀取單一題庫 JSON 檔純文字內容
 * 內含安全檢查：僅允許讀取位於 ROOT_FOLDER_ID 允許子資料夾內的 .json 檔
 * @param {string} fileId - Google Drive 檔案 ID
 * @returns {GoogleAppsScript.Content.TextOutput}
 */
function handleGetAction_(fileId) {
  if (!fileId) {
    return createJsonOutput_({
      error: true,
      message: '缺少必要參數 fileId。'
    });
  }

  const rootFolder = DriveApp.getFolderById(ROOT_FOLDER_ID);
  const file = DriveApp.getFileById(fileId);

  if (file.isTrashed()) {
    return createJsonOutput_({
      error: true,
      message: '找不到指定的題庫檔案（檔案已被移至垃圾桶）。'
    });
  }

  if (!/\.json$/i.test(file.getName())) {
    return createJsonOutput_({
      error: true,
      message: '禁止存取非 JSON 格式檔案。'
    });
  }

  // 安全防護：確認該檔案確實位於授權的題庫子資料夾內，避免暴露雲端硬碟其他檔案
  if (!isFileInsideAllowedBank_(file, rootFolder)) {
    return createJsonOutput_({
      error: true,
      message: '存取遭拒：指定的檔案不屬於題庫資料夾範圍。'
    });
  }

  const content = stripBom_(file.getBlob().getDataAsString('UTF-8'));

  try {
    JSON.parse(content);
  } catch (parseErr) {
    return createJsonOutput_({
      error: true,
      message: '題庫檔案「' + file.getName() + '」的 JSON 格式有誤：' + parseErr.message
    });
  }

  return ContentService
    .createTextOutput(content)
    .setMimeType(ContentService.MimeType.JSON);
}

/**
 * 取得根資料夾底下符合 ALLOWED_CATEGORIES 名稱的子資料夾對應表（不分大小寫）
 * @param {GoogleAppsScript.Drive.Folder} rootFolder
 * @returns {Object<string, GoogleAppsScript.Drive.Folder>}
 */
function getCategorySubFolders_(rootFolder) {
  const map = {};
  const folders = rootFolder.getFolders();

  while (folders.hasNext()) {
    const folder = folders.next();
    if (folder.isTrashed()) {
      continue;
    }
    const lowerName = folder.getName().trim().toLowerCase();
    if (ALLOWED_CATEGORIES.indexOf(lowerName) !== -1 && !map[lowerName]) {
      map[lowerName] = folder;
    }
  }

  return map;
}

/**
 * 驗證指定檔案是否位於根資料夾的 listening / grammar / reading 子資料夾底下
 * @param {GoogleAppsScript.Drive.File} file
 * @param {GoogleAppsScript.Drive.Folder} rootFolder
 * @returns {boolean}
 */
function isFileInsideAllowedBank_(file, rootFolder) {
  const allowedFolderIds = {};
  const subFolderMap = getCategorySubFolders_(rootFolder);

  ALLOWED_CATEGORIES.forEach(function (category) {
    if (subFolderMap[category]) {
      allowedFolderIds[subFolderMap[category].getId()] = true;
    }
  });

  const parents = file.getParents();
  while (parents.hasNext()) {
    const parent = parents.next();
    if (allowedFolderIds[parent.getId()]) {
      return true;
    }
  }

  return false;
}

/**
 * 計算題庫的實際可作答小題總數（閱讀與克漏字題組以 subQuestions 數量計算）
 * @param {Array} items
 * @returns {number}
 */
function countTotalQuestions_(items) {
  let total = 0;
  items.forEach(function (item) {
    if (item && item.type === 'reading' && Array.isArray(item.subQuestions)) {
      total += item.subQuestions.length;
    } else if (item) {
      total += 1;
    }
  });
  return total;
}

/**
 * 移除 UTF-8 BOM 字元，避免以記事本儲存的 JSON 檔解析失敗
 * @param {string} text
 * @returns {string}
 */
function stripBom_(text) {
  return String(text || '').replace(/^\uFEFF/, '');
}

/**
 * 建立標準 JSON TextOutput 回應
 * @param {Object|Array} data
 * @returns {GoogleAppsScript.Content.TextOutput}
 */
function createJsonOutput_(data) {
  return ContentService
    .createTextOutput(JSON.stringify(data))
    .setMimeType(ContentService.MimeType.JSON);
}

/**
 * 【開發測試與手動重建清單函式】
 * 執行此函式會強制比對全部資料夾並重建 manifest.json 與快取，並於執行紀錄印出耗時與題庫數。
 */
function testListApi() {
  const start = Date.now();
  const output = doGet({ parameter: { action: 'list', refresh: '1' } });
  const list = JSON.parse(output.getContent());
  Logger.log('重建清單完成，共 ' + list.length + ' 份題庫，耗時 ' + (Date.now() - start) + ' ms');
}
