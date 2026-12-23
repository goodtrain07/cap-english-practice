/**
 * ============================================================================
 * 國中會考英文多題型刷題網站 — Google Apps Script (GAS) 題庫轉運站
 * ============================================================================
 *
 * 【部署設定重點】
 * 1. 請先將下方的 ROOT_FOLDER_ID 換成您的 Google 雲端硬碟「CAP_English_Bank」資料夾 ID。
 * 2. 點選右上角「部署」→「新增部署」→ 類型選擇「網頁應用程式」。
 * 3. 執行身分選擇「我」、存取權選擇「所有人」。
 * 4. 首次部署需授權讀取 Google 雲端硬碟權限。
 * 5. 複製產出的網頁應用程式網址，貼到前端 app.js 的 GAS_API_URL。
 *
 * 【支援的 API 端點】
 * - 取得題庫清單：GET <WebAppURL>?action=list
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

/**
 * Web App 主要入口函式（處理所有 GET 請求）
 * @param {GoogleAppsScript.Events.DoGet} e - 請求參數物件
 * @returns {GoogleAppsScript.Content.TextOutput} JSON 格式回應
 */
function doGet(e) {
  try {
    // 檢查是否已設定根資料夾 ID
    if (!ROOT_FOLDER_ID || ROOT_FOLDER_ID === '填入雲端硬碟根資料夾ID') {
      return createJsonOutput_({
        error: true,
        message: '尚未設定 ROOT_FOLDER_ID，請於 gas/Code.gs 頂部填入雲端硬碟根資料夾 ID 後重新部署。'
      });
    }

    const params = (e && e.parameter) ? e.parameter : {};
    const action = String(params.action || 'list').trim().toLowerCase();

    if (action === 'list') {
      return handleListAction_();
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
 * API 1：掃描根資料夾底下的 listening、grammar、reading 三個子資料夾
 * 撈出所有 .json 題庫檔案並回傳清單陣列
 * @returns {GoogleAppsScript.Content.TextOutput}
 */
function handleListAction_() {
  const rootFolder = DriveApp.getFolderById(ROOT_FOLDER_ID);
  const subFolderMap = getCategorySubFolders_(rootFolder);
  const result = [];

  ALLOWED_CATEGORIES.forEach(function (category) {
    const folder = subFolderMap[category];
    if (!folder) {
      // 若尚未建立某個子資料夾則安全跳過，不影響其他分類
      return;
    }

    const files = folder.getFiles();
    while (files.hasNext()) {
      const file = files.next();
      if (file.isTrashed()) {
        continue;
      }

      const fileName = file.getName();
      // 僅處理 .json 副檔名的檔案
      if (!/\.json$/i.test(fileName)) {
        continue;
      }

      // 預設以去除副檔名的檔名作為標題
      let packId = file.getId();
      let title = fileName.replace(/\.json$/i, '');
      let difficulty = 'standard';
      let itemCount = 0;
      let questionCount = 0;

      // 嘗試解析 JSON 內容以讀取檔案內的標題與題數資訊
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
        // 若單一檔案 JSON 格式有誤，仍保留檔名於清單中，避免影響其他正常題庫
        Logger.log('解析題庫檔頭失敗（' + fileName + '）：' + parseErr.message);
      }

      result.push({
        fileId: file.getId(),
        packId: packId,
        fileName: fileName,
        title: title,
        category: category,
        difficulty: difficulty,
        itemCount: itemCount,
        questionCount: questionCount,
        updatedAt: file.getLastUpdated().toISOString()
      });
    }
  });

  // 依分類順序與檔名自然排序，讓前端顯示順序穩定一致
  result.sort(function (a, b) {
    const catDiff = ALLOWED_CATEGORIES.indexOf(a.category) - ALLOWED_CATEGORIES.indexOf(b.category);
    if (catDiff !== 0) {
      return catDiff;
    }
    return a.fileName.localeCompare(b.fileName, 'zh-Hant', { numeric: true });
  });

  return createJsonOutput_(result);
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

  // 驗證檔案是否為合法 JSON，避免前端收到語法錯誤的內容卻難以排查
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
 * 計算題庫的實際可作答小題總數（閱讀題組以 subQuestions 數量計算）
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
 * 【開發測試用函式】
 * 您可以在 Apps Script 編輯器上方選擇此函式並點選「執行」，
 * 以快速完成雲端硬碟授權並在執行紀錄查看 ?action=list 的回傳結果。
 */
function testListApi() {
  const output = doGet({ parameter: { action: 'list' } });
  Logger.log(output.getContent());
}
