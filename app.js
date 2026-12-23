/**
 * ============================================================================
 * 國中會考英文多題型刷題網站 — 前端主程式（app.js）
 * ============================================================================
 * 架構特色：
 * - 純原生 JavaScript（無需編譯器，直接雙擊 index.html 或部署 GitHub Pages 皆可運行）
 * - 支援 Google Apps Script (GAS) 雲端題庫 API（零自訂標頭，避免 CORS preflight）
 * - 內建離線展示模式（自動載入 demo_data.js）與本地 JSON 貼上即時測試
 * - 支援 Web Speech API 英聽雙聲道音調區分與三段語速切換
 * - 以 localStorage 持久化儲存錯題本、知識點標籤篩選與進度備份匯出／匯入
 */

'use strict';

// ============================================================================
// 【請在此填入】Google Apps Script 部署後的網頁應用程式網址
// 範例：const GAS_API_URL = 'https://script.google.com/macros/s/AKfycb.../exec';
// 若維持空字串 ''，網站將自動進入「離線展示模式」載入 demo_data.js 範例題庫
// ============================================================================
const GAS_API_URL = 'https://script.google.com/macros/s/AKfycbyu0O9XOpE_KfGwOpdZzuSayx2_KUgdTvpa43K3P-PkDcCTfBiJIHSgZoFemJbkzmaY/exec';

// ============================================================================
// 常數設定
// ============================================================================
const STORAGE_KEY = 'cap_english_practice_store_v1';
const OPTION_LETTERS = ['A', 'B', 'C', 'D', 'E', 'F'];

const CATEGORY_META = {
  listening: { label: '英聽', icon: '🎧', badgeClass: 'badge-listening' },
  grammar: { label: '文法', icon: '📘', badgeClass: 'badge-grammar' },
  reading: { label: '閱讀', icon: '📖', badgeClass: 'badge-reading' }
};

const DIFFICULTY_LABELS = {
  basic: '基礎暖身',
  easy: '基礎暖身',
  standard: '會考標準',
  advanced: '進階挑戰',
  hard: '進階挑戰'
};

const SUBTYPE_LABELS = {
  dialogue: '言談理解',
  statement: '辨識句意',
  qa: '基本問答',
  short_talk: '短文聽解'
};

const TTS_SPEEDS = [
  { rate: 0.8, label: '0.8x 慢速精聽' },
  { rate: 0.95, label: '0.95x 會考標準' },
  { rate: 1.1, label: '1.1x 進階挑戰' }
];

// ============================================================================
// 全域應用程式狀態
// ============================================================================
const appState = {
  store: loadStore(),
  activeTab: 'listening', // 'listening' | 'grammar' | 'reading' | 'wrongbook'
  dataSource: 'offline',  // 'online' | 'offline' | 'error'
  packList: [],           // 題庫總清單（來自 GAS ?action=list 或 demo_data.js）
  packCache: {},          // 已載入的雲端題庫內容快取（key: fileId）
  isLoadingList: false,
  listErrorMessage: '',
  // 錯題本篩選狀態
  wrongFilterCategory: 'all',
  wrongSelectedTags: new Set(),
  expandedWrongUids: new Set(),
  // 測驗狀態
  quiz: null,
  resultReviewFilter: 'all' // 'all' | 'wrong'
};

// ============================================================================
// Web Speech API 英聽語音引擎（含行動裝置防呆與殘留音訊防護）
// ============================================================================
const ttsEngine = {
  supported: typeof window !== 'undefined' && 'speechSynthesis' in window && typeof SpeechSynthesisUtterance !== 'undefined',
  voices: [],
  token: 0,
  timerId: null,
  isPlaying: false,
  currentPlayKey: null,
  activeUtterances: [], // 保留參照避免部分瀏覽器 GC 回收導致 onend 未觸發

  init() {
    if (!this.supported) return;
    const loadVoices = () => {
      this.voices = window.speechSynthesis.getVoices() || [];
    };
    loadVoices();
    if (typeof window.speechSynthesis.onvoiceschanged !== 'undefined') {
      window.speechSynthesis.onvoiceschanged = loadVoices;
    }

    // 行動裝置與分頁切換防呆：離開或隱藏頁面時自動中斷殘留語音
    window.addEventListener('pagehide', () => this.stop());
    window.addEventListener('beforeunload', () => this.stop());
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) {
        this.stop();
      }
    });
  },

  /**
   * 挑選英文語音（盡量區分男聲與女聲，並搭配音調 pitch 強化辨識度）
   * @param {string} speaker - 'M' | 'W' | 'Q' | 'N'
   * @returns {{ voice: SpeechSynthesisVoice|null, pitch: number }}
   */
  pickVoiceProfile(speaker) {
    const code = String(speaker || 'N').trim().toUpperCase();
    const isMale = code === 'M' || code === 'MAN' || code === 'B' || code === 'BOY';
    const isFemale = code === 'W' || code === 'WOMAN' || code === 'G' || code === 'GIRL' || code === 'F';

    if (!this.voices.length && this.supported) {
      this.voices = window.speechSynthesis.getVoices() || [];
    }

    const enVoices = this.voices.filter((v) => /^en(-|_|$)/i.test(v.lang || ''));
    const usVoices = enVoices.filter((v) => /^en[-_]US/i.test(v.lang || ''));
    const pool = usVoices.length ? usVoices : enVoices;

    const malePattern = /\b(male|david|mark|guy|alex|daniel|george|james|ryan|christopher|andrew|roger|eric|steffan|brian|aaron|fred|oliver|arthur)\b/i;
    const femalePattern = /\b(female|zira|jenny|aria|samantha|karen|victoria|susan|hazel|linda|catherine|michelle|emma|ava|sonia|libby|moira|tessa|fiona|allison|kate|serena)\b/i;

    const maleVoice = pool.find((v) => malePattern.test(v.name)) || null;
    const femaleVoice = pool.find((v) => femalePattern.test(v.name) && v !== maleVoice) || null;
    const defaultVoice = pool[0] || null;
    const hasDistinctPair = Boolean(maleVoice && femaleVoice && maleVoice !== femaleVoice);

    if (isMale) {
      return {
        voice: maleVoice || defaultVoice,
        pitch: hasDistinctPair ? 0.94 : 0.82
      };
    }
    if (isFemale) {
      return {
        voice: femaleVoice || defaultVoice,
        pitch: hasDistinctPair ? 1.06 : 1.18
      };
    }
    return {
      voice: defaultVoice,
      pitch: 1.0
    };
  },

  /**
   * 立即停止所有語音與排程停頓計時器
   */
  stop(silent = false) {
    this.token += 1;
    if (this.timerId) {
      clearTimeout(this.timerId);
      this.timerId = null;
    }
    this.activeUtterances = [];
    this.isPlaying = false;
    this.currentPlayKey = null;

    if (this.supported) {
      try {
        window.speechSynthesis.cancel();
      } catch (_) {
        // 忽略瀏覽器偶發的 cancel 例外
      }
    }

    if (!silent) {
      updateAudioConsoleUi(false, '點擊「播放題目」開始聆聽');
    }
  },

  /**
   * 依序朗讀英聽題目的 script 對話陣列，對話結束停頓 0.8 秒後再朗讀 question
   * 必須由使用者點擊事件觸發（符合行動裝置防呆原則）
   */
  playListeningItem(item, itemIndex, playKey = null) {
    if (!this.supported) {
      showToast('此瀏覽器不支援 Web Speech API 語音朗讀，請更換 Chrome、Edge 或 Safari。');
      return;
    }

    const resolvedKey = playKey || `item_${item.id || itemIndex || 0}`;

    // 若點擊同一題的播放鈕則停止；若點擊另一題則直接切換播放新題
    if (this.isPlaying && this.currentPlayKey === resolvedKey) {
      this.stop();
      return;
    }

    const segments = [];
    const script = Array.isArray(item.script) ? item.script : [];
    script.forEach((line, idx) => {
      if (line && String(line.text || '').trim()) {
        const speakerCode = String(line.speaker || 'N').trim().toUpperCase();
        const speakerLabel = speakerCode === 'M' ? '男聲' : speakerCode === 'W' ? '女聲' : '旁白';
        segments.push({
          speaker: speakerCode,
          text: String(line.text).trim(),
          statusText: `朗讀中：對話 ${idx + 1} / ${script.length}（${speakerLabel}）`,
          pauseAfterMs: idx === script.length - 1 ? 800 : 320
        });
      }
    });

    if (item.question && String(item.question).trim()) {
      segments.push({
        speaker: 'Q',
        text: String(item.question).trim(),
        statusText: '朗讀中：題目問句',
        pauseAfterMs: 0
      });
    }

    if (!segments.length) {
      showToast('本題沒有可朗讀的語音文字內容。');
      return;
    }

    // 累加播放次數
    if (appState.quiz && typeof itemIndex === 'number') {
      appState.quiz.replayCounts[itemIndex] = (appState.quiz.replayCounts[itemIndex] || 0) + 1;
      const countEl = document.getElementById('audioReplayCount');
      if (countEl) {
        countEl.textContent = `本題已播放 ${appState.quiz.replayCounts[itemIndex]} 次`;
      }
    }

    // 清除任何殘留佇列後啟動新的播放階段
    const myToken = ++this.token;
    if (this.timerId) {
      clearTimeout(this.timerId);
      this.timerId = null;
    }
    this.activeUtterances = [];
    if (window.speechSynthesis.speaking || window.speechSynthesis.pending) {
      window.speechSynthesis.cancel();
    }

    this.isPlaying = true;
    this.currentPlayKey = resolvedKey;
    const rate = appState.store.settings.ttsRate || 0.95;

    const speakStep = (stepIdx) => {
      if (myToken !== this.token) return;
      if (stepIdx >= segments.length) {
        this.isPlaying = false;
        this.currentPlayKey = null;
        this.activeUtterances = [];
        updateAudioConsoleUi(false, '音訊播放完畢，可點擊再次重聽');
        return;
      }

      const seg = segments[stepIdx];
      updateAudioConsoleUi(true, seg.statusText);

      const utterance = new SpeechSynthesisUtterance(seg.text);
      const profile = this.pickVoiceProfile(seg.speaker);
      utterance.lang = (profile.voice && profile.voice.lang) || 'en-US';
      if (profile.voice) {
        utterance.voice = profile.voice;
      }
      utterance.rate = rate;
      utterance.pitch = profile.pitch;

      this.activeUtterances.push(utterance);

      const proceedNext = () => {
        if (myToken !== this.token) return;
        const hasMore = stepIdx + 1 < segments.length;
        if (hasMore && seg.pauseAfterMs > 0) {
          if (seg.pauseAfterMs >= 800) {
            updateAudioConsoleUi(true, '停頓 0.8 秒後朗讀題目問句...');
          }
          this.timerId = setTimeout(() => {
            this.timerId = null;
            speakStep(stepIdx + 1);
          }, seg.pauseAfterMs);
        } else {
          speakStep(stepIdx + 1);
        }
      };

      utterance.onend = proceedNext;
      utterance.onerror = (ev) => {
        if (myToken !== this.token) return;
        if (ev && (ev.error === 'canceled' || ev.error === 'interrupted')) return;
        this.isPlaying = false;
        this.currentPlayKey = null;
        updateAudioConsoleUi(false, '語音播放中斷，請再點一次重試');
      };

      try {
        window.speechSynthesis.speak(utterance);
      } catch (_) {
        this.isPlaying = false;
        this.currentPlayKey = null;
        updateAudioConsoleUi(false, '無法啟動瀏覽器語音播放');
      }
    };

    speakStep(0);
  },

  /**
   * 單句點讀（於逐字稿檢討時點擊單一句子即時重聽）
   */
  speakSingleLine(text, speaker = 'N') {
    if (!this.supported) {
      showToast('此瀏覽器不支援語音朗讀功能。');
      return;
    }
    const cleanText = String(text || '').trim();
    if (!cleanText) return;

    this.stop(true);
    const myToken = ++this.token;
    const utterance = new SpeechSynthesisUtterance(cleanText);
    const profile = this.pickVoiceProfile(speaker);
    utterance.lang = (profile.voice && profile.voice.lang) || 'en-US';
    if (profile.voice) {
      utterance.voice = profile.voice;
    }
    utterance.rate = appState.store.settings.ttsRate || 0.95;
    utterance.pitch = profile.pitch;
    this.isPlaying = true;
    this.activeUtterances = [utterance];

    utterance.onend = () => {
      if (myToken !== this.token) return;
      this.isPlaying = false;
      this.activeUtterances = [];
    };
    utterance.onerror = () => {
      if (myToken !== this.token) return;
      this.isPlaying = false;
      this.activeUtterances = [];
    };

    window.speechSynthesis.speak(utterance);
  }
};

function updateAudioConsoleUi(playing, statusText) {
  const playBtn = document.getElementById('btnPlayAudio');
  const waveEl = document.getElementById('audioWave');
  const statusEl = document.getElementById('audioStatusText');

  if (playBtn) {
    playBtn.classList.toggle('playing', playing);
    playBtn.innerHTML = playing ? '⏹ 停止播放' : '▶ 播放題目';
  }
  if (waveEl) {
    waveEl.classList.toggle('active', playing);
  }
  if (statusEl && statusText) {
    statusEl.textContent = statusText;
  }
}

// ============================================================================
// localStorage 資料存取與預設結構
// ============================================================================
function createDefaultStore() {
  return {
    version: 1,
    wrongBook: {},
    packProgress: {},
    stats: {
      totalAnswered: 0,
      totalCorrect: 0
    },
    settings: {
      defaultMode: 'instant',
      ttsRate: 0.95,
      maskListeningQuestion: false,
      passageFontSize: 16,
      customGasUrl: ''
    }
  };
}

function loadStore() {
  const fallback = createDefaultStore();
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return fallback;

    return {
      version: 1,
      wrongBook: parsed.wrongBook && typeof parsed.wrongBook === 'object' ? parsed.wrongBook : {},
      packProgress: parsed.packProgress && typeof parsed.packProgress === 'object' ? parsed.packProgress : {},
      stats: {
        totalAnswered: Number(parsed.stats && parsed.stats.totalAnswered) || 0,
        totalCorrect: Number(parsed.stats && parsed.stats.totalCorrect) || 0
      },
      settings: {
        defaultMode: parsed.settings && parsed.settings.defaultMode === 'exam' ? 'exam' : 'instant',
        ttsRate: [0.8, 0.95, 1.1].includes(Number(parsed.settings && parsed.settings.ttsRate))
          ? Number(parsed.settings.ttsRate)
          : 0.95,
        maskListeningQuestion: Boolean(parsed.settings && parsed.settings.maskListeningQuestion),
        passageFontSize: Math.min(22, Math.max(14, Number(parsed.settings && parsed.settings.passageFontSize) || 16)),
        customGasUrl: typeof (parsed.settings && parsed.settings.customGasUrl) === 'string'
          ? parsed.settings.customGasUrl.trim()
          : ''
      }
    };
  } catch (_) {
    return fallback;
  }
}

function saveStore() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(appState.store));
  } catch (err) {
    showToast('無法寫入瀏覽器儲存空間（可能為無痕模式或空間不足）。');
  }
}

function getEffectiveGasUrl() {
  const custom = (appState.store.settings.customGasUrl || '').trim();
  if (custom) return custom;
  return (GAS_API_URL || '').trim();
}

// ============================================================================
// GAS 雲端 API 呼叫與題庫載入（不加自訂 Headers，避免 CORS preflight）
// ============================================================================
function buildGasUrl(baseUrl, params) {
  const sep = baseUrl.includes('?') ? '&' : '?';
  const query = Object.keys(params)
    .map((k) => `${encodeURIComponent(k)}=${encodeURIComponent(params[k])}`)
    .join('&');
  return `${baseUrl}${sep}${query}`;
}

async function fetchJsonFromGas(params) {
  const baseUrl = getEffectiveGasUrl();
  if (!baseUrl) {
    throw new Error('尚未設定 GAS_API_URL');
  }
  const url = buildGasUrl(baseUrl, params);
  // 嚴格遵守防踩雷規則：不加任何自訂 HTTP Headers，讓瀏覽器自動跟隨 GAS 302 轉址
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`HTTP 狀態碼錯誤：${response.status}`);
  }
  const data = await response.json();
  if (data && !Array.isArray(data) && data.error) {
    throw new Error(data.message || 'GAS API 回傳錯誤');
  }
  return data;
}

const PACK_LIST_CACHE_KEY = 'cap_english_pack_list_cache_v1';

function loadCachedPackList(gasUrl) {
  try {
    const raw = localStorage.getItem(PACK_LIST_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || parsed.gasUrl !== gasUrl || !Array.isArray(parsed.list) || parsed.list.length === 0) {
      return null;
    }
    return parsed.list;
  } catch (_) {
    return null;
  }
}

function saveCachedPackList(gasUrl, list) {
  try {
    localStorage.setItem(
      PACK_LIST_CACHE_KEY,
      JSON.stringify({ gasUrl, updatedAt: Date.now(), list })
    );
  } catch (_) {
    // 忽略儲存空間不足
  }
}

function mapCloudListEntries(list) {
  return list.map((entry) => ({
    fileId: String(entry.fileId || ''),
    packId: String(entry.packId || entry.fileId || ''),
    fileName: String(entry.fileName || ''),
    title: String(entry.title || entry.fileName || '未命名題庫'),
    category: normalizeCategory(entry.category),
    difficulty: String(entry.difficulty || 'standard'),
    itemCount: Number(entry.itemCount) || 0,
    questionCount: Number(entry.questionCount) || 0,
    updatedAt: entry.updatedAt || '',
    isDemo: false
  }));
}

/**
 * 載入首頁題庫總清單（支援本機秒開快取＋GAS manifest.json 極速增量同步）
 */
async function loadPackList(forceRefresh = false) {
  if (forceRefresh) {
    appState.packCache = {};
  }

  const gasUrl = getEffectiveGasUrl();
  if (!gasUrl) {
    useOfflineDemoPacks('尚未設定 GAS 雲端網址，目前已自動載入本地範例題庫（英聽、文法、閱讀各 2 題組），可直接體驗全部功能。');
    return;
  }

  // 非強制重新整理時，優先秒載瀏覽器本機快取清單，同時於背景靜默同步最新清單
  let renderedFromCache = false;
  if (!forceRefresh) {
    const cachedList = loadCachedPackList(gasUrl);
    if (cachedList) {
      appState.packList = mapCloudListEntries(cachedList);
      appState.dataSource = 'online';
      appState.isLoadingList = false;
      appState.listErrorMessage = '';
      renderedFromCache = true;
      updateSourceBadge('☁️ 同步最新題庫中...', 'online');
      hideSourceBanner();
      renderHome();
    }
  }

  if (!renderedFromCache) {
    appState.isLoadingList = true;
    appState.listErrorMessage = '';
    updateSourceBadge(forceRefresh ? '🔄 掃描雲端新題庫中...' : '載入雲端題庫中...', '');
    renderHomeContent();
  }

  try {
    const params = forceRefresh ? { action: 'list', refresh: '1' } : { action: 'list' };
    const list = await fetchJsonFromGas(params);
    if (!Array.isArray(list)) {
      throw new Error('回傳格式不是題庫陣列，請檢查 Code.gs 的 ?action=list 實作。');
    }

    appState.packList = mapCloudListEntries(list);
    saveCachedPackList(gasUrl, list);

    appState.dataSource = 'online';
    appState.isLoadingList = false;
    updateSourceBadge('☁️ 雲端題庫已連線', 'online');
    hideSourceBanner();
    renderHome();
  } catch (err) {
    appState.isLoadingList = false;
    if (renderedFromCache) {
      updateSourceBadge('☁️ 雲端題庫（本機快取）', 'online');
      showToast('背景同步失敗，目前顯示上次快取的題庫清單。');
      return;
    }
    appState.dataSource = 'error';
    appState.listErrorMessage = err && err.message ? err.message : '無法連線至 Google Apps Script API';
    updateSourceBadge('⚠️ 雲端連線異常', 'offline');
    showSourceBanner(
      `<strong>無法讀取雲端題庫：</strong>${escapeHtml(appState.listErrorMessage)}`,
      'warn',
      `<button type="button" class="btn btn-outline btn-sm" id="btnBannerRetry">重新嘗試</button>
       <button type="button" class="btn btn-primary btn-sm" id="btnBannerDemo">切換至離線範例題庫</button>`
    );
    const retryBtn = document.getElementById('btnBannerRetry');
    const demoBtn = document.getElementById('btnBannerDemo');
    if (retryBtn) retryBtn.addEventListener('click', () => loadPackList(true));
    if (demoBtn) {
      demoBtn.addEventListener('click', () => {
        useOfflineDemoPacks('已暫時切換至離線範例題庫，您仍可隨時點選「重新整理題庫」重新連線雲端。');
      });
    }
    renderHome();
  }
}

function useOfflineDemoPacks(reasonText) {
  const demoList = Array.isArray(window.DEMO_PACKS) ? window.DEMO_PACKS : [];
  appState.packList = demoList.map((pack) => ({
    fileId: pack.packId,
    packId: pack.packId,
    fileName: pack.fileName || `${pack.packId}.json`,
    title: pack.title,
    category: normalizeCategory(pack.category),
    difficulty: pack.difficulty || 'standard',
    itemCount: Array.isArray(pack.items) ? pack.items.length : 0,
    questionCount: countScorableInItems(pack.items || []),
    updatedAt: pack.updatedAt || '',
    isDemo: true,
    rawPack: pack
  }));

  appState.dataSource = 'offline';
  appState.isLoadingList = false;
  appState.listErrorMessage = '';
  updateSourceBadge('📦 離線展示模式', 'offline');
  showSourceBanner(
    `<span><strong>離線展示模式：</strong>${escapeHtml(reasonText)}</span>`,
    'info',
    `<button type="button" class="btn btn-outline btn-sm" id="btnBannerOpenBackup">設定 GAS 網址</button>
     <button type="button" class="btn btn-primary btn-sm" id="btnBannerOpenJson">貼上 JSON 測試</button>`
  );
  const b1 = document.getElementById('btnBannerOpenBackup');
  const b2 = document.getElementById('btnBannerOpenJson');
  if (b1) b1.addEventListener('click', openBackupModal);
  if (b2) b2.addEventListener('click', openJsonModal);

  renderHome();
}

function updateSourceBadge(text, stateClass) {
  const el = document.getElementById('sourceBadge');
  if (!el) return;
  el.textContent = text;
  el.className = 'status-pill' + (stateClass ? ` ${stateClass}` : '');
}

function showSourceBanner(messageHtml, tone, actionsHtml = '') {
  const banner = document.getElementById('sourceBanner');
  if (!banner) return;
  banner.className = `banner ${tone === 'warn' ? 'banner-warn' : 'banner-info'}`;
  banner.innerHTML = `
    <div>${messageHtml}</div>
    ${actionsHtml ? `<div class="banner-actions">${actionsHtml}</div>` : ''}
  `;
}

function hideSourceBanner() {
  const banner = document.getElementById('sourceBanner');
  if (banner) banner.classList.add('hidden');
}

// ============================================================================
// 通用題庫 JSON 驗證與標準化
// ============================================================================
function normalizeCategory(cat) {
  const lower = String(cat || '').trim().toLowerCase();
  if (lower === 'listening' || lower === 'grammar' || lower === 'reading') {
    return lower;
  }
  return 'grammar';
}

function countScorableInItems(items) {
  let count = 0;
  (items || []).forEach((item) => {
    if (item && item.type === 'reading' && Array.isArray(item.subQuestions)) {
      count += item.subQuestions.length;
    } else if (item) {
      count += 1;
    }
  });
  return count;
}

/**
 * 驗證並標準化題庫 JSON 物件
 * @param {any} raw - JSON.parse 後的物件
 * @param {Object} fallbackMeta - 缺漏欄位時的備用資訊
 * @returns {{ ok: boolean, pack?: Object, errors?: string[] }}
 */
function validateAndNormalizePack(raw, fallbackMeta = {}) {
  const errors = [];
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ok: false, errors: ['最外層必須是一個 JSON 物件（{ ... }）。'] };
  }
  if (!Array.isArray(raw.items) || raw.items.length === 0) {
    return { ok: false, errors: ['缺少 items 陣列，或 items 內沒有任何題目。'] };
  }

  const normalizedItems = [];

  raw.items.forEach((item, idx) => {
    const label = `第 ${idx + 1} 題`;
    if (!item || typeof item !== 'object') {
      errors.push(`${label} 必須是物件。`);
      return;
    }

    const type = String(item.type || '').trim().toLowerCase();
    const id = String(item.id || `Q${idx + 1}`).trim();
    const tags = Array.isArray(item.tags)
      ? item.tags.map((t) => String(t).trim()).filter(Boolean)
      : [];

    if (type === 'listening') {
      const script = Array.isArray(item.script)
        ? item.script
            .filter((s) => s && String(s.text || '').trim())
            .map((s) => ({
              speaker: String(s.speaker || 'N').trim().toUpperCase(),
              text: String(s.text).trim()
            }))
        : [];
      const question = String(item.question || '').trim();
      const options = Array.isArray(item.options) ? item.options.map((o) => String(o)) : [];
      const answer = Number(item.answer);

      if (!script.length && !question) {
        errors.push(`${label}（英聽）至少需提供 script 對話陣列或 question 題目文字。`);
      }
      if (options.length < 2) {
        errors.push(`${label}（英聽）的 options 至少需要 2 個選項。`);
      }
      if (!Number.isInteger(answer) || answer < 0 || answer >= options.length) {
        errors.push(`${label}（英聽）的 answer 必須是 0 到 ${Math.max(0, options.length - 1)} 之間的整數索引。`);
      }

      normalizedItems.push({
        id,
        type: 'listening',
        subType: String(item.subType || '').trim(),
        tags,
        script,
        question,
        options,
        answer,
        translation: String(item.translation || '').trim(),
        explanation: String(item.explanation || '').trim(),
        _wrongUid: item._wrongUid || null
      });
    } else if (type === 'grammar') {
      const stem = String(item.stem || item.question || '').trim();
      const options = Array.isArray(item.options) ? item.options.map((o) => String(o)) : [];
      const answer = Number(item.answer);

      if (!stem) {
        errors.push(`${label}（文法）缺少 stem 題幹文字。`);
      }
      if (options.length < 2) {
        errors.push(`${label}（文法）的 options 至少需要 2 個選項。`);
      }
      if (!Number.isInteger(answer) || answer < 0 || answer >= options.length) {
        errors.push(`${label}（文法）的 answer 必須是 0 到 ${Math.max(0, options.length - 1)} 之間的整數索引。`);
      }

      normalizedItems.push({
        id,
        type: 'grammar',
        tags,
        stem,
        options,
        answer,
        translation: String(item.translation || '').trim(),
        explanation: String(item.explanation || '').trim(),
        _wrongUid: item._wrongUid || null
      });
    } else if (type === 'reading') {
      let passage = [];
      if (Array.isArray(item.passage)) {
        passage = item.passage.map((p) => String(p).trim()).filter(Boolean);
      } else if (typeof item.passage === 'string' && item.passage.trim()) {
        passage = item.passage.split(/\n+/).map((p) => p.trim()).filter(Boolean);
      }

      if (!passage.length) {
        errors.push(`${label}（閱讀）缺少 passage 文章段落內容。`);
      }
      if (!Array.isArray(item.subQuestions) || item.subQuestions.length === 0) {
        errors.push(`${label}（閱讀）缺少 subQuestions 小題陣列。`);
      }

      const subQuestions = (Array.isArray(item.subQuestions) ? item.subQuestions : []).map((sq, sIdx) => {
        const subLabel = `${label} 第 ${sIdx + 1} 小題`;
        const sqOptions = Array.isArray(sq && sq.options) ? sq.options.map((o) => String(o)) : [];
        const sqAnswer = Number(sq && sq.answer);
        const sqQuestion = String((sq && sq.question) || '').trim();

        if (!sqQuestion) {
          errors.push(`${subLabel} 缺少 question 題目文字。`);
        }
        if (sqOptions.length < 2) {
          errors.push(`${subLabel} 的 options 至少需要 2 個選項。`);
        }
        if (!Number.isInteger(sqAnswer) || sqAnswer < 0 || sqAnswer >= sqOptions.length) {
          errors.push(`${subLabel} 的 answer 必須是合法的選項索引（0 ~ ${Math.max(0, sqOptions.length - 1)}）。`);
        }

        const subTags = Array.isArray(sq && sq.tags)
          ? sq.tags.map((t) => String(t).trim()).filter(Boolean)
          : [];

        return {
          id: String((sq && sq.id) || `${id}-${sIdx + 1}`).trim(),
          question: sqQuestion,
          options: sqOptions,
          answer: sqAnswer,
          explanation: String((sq && sq.explanation) || '').trim(),
          translation: String((sq && sq.translation) || '').trim(),
          tags: subTags,
          _wrongUid: (sq && sq._wrongUid) || null
        };
      });

      normalizedItems.push({
        id,
        type: 'reading',
        tags,
        passageTitle: String(item.passageTitle || '').trim(),
        passage,
        translation: Array.isArray(item.translation)
          ? item.translation.join('\n')
          : String(item.translation || '').trim(),
        subQuestions
      });
    } else {
      errors.push(`${label} 的 type「${item.type || '(空白)'}」不支援，僅接受 listening、grammar 或 reading。`);
    }
  });

  if (errors.length > 0) {
    return { ok: false, errors };
  }

  const firstType = normalizedItems[0] ? normalizedItems[0].type : 'grammar';
  const pack = {
    packId: String(raw.packId || fallbackMeta.fileId || `pack_${Date.now()}`).trim(),
    title: String(raw.title || fallbackMeta.title || '未命名題庫').trim(),
    category: normalizeCategory(raw.category || fallbackMeta.category || firstType),
    difficulty: String(raw.difficulty || fallbackMeta.difficulty || 'standard').trim(),
    items: normalizedItems
  };

  return { ok: true, pack };
}

// ============================================================================
// 視圖切換與首頁渲染
// ============================================================================
function showView(viewId) {
  ttsEngine.stop(true);
  ['viewHome', 'viewQuiz', 'viewResult'].forEach((id) => {
    const el = document.getElementById(id);
    if (el) el.classList.toggle('hidden', id !== viewId);
  });
  window.scrollTo({ top: 0, behavior: 'instant' });
}

function renderHome() {
  renderStatsStrip();
  renderModeSwitcher();
  renderCategoryTabs();
  renderHomeContent();
}

function renderStatsStrip() {
  const { totalAnswered, totalCorrect } = appState.store.stats;
  const wrongCount = Object.keys(appState.store.wrongBook).length;

  document.getElementById('statTotalAnswered').textContent = String(totalAnswered);
  document.getElementById('statAccuracy').textContent =
    totalAnswered > 0 ? `${Math.round((totalCorrect / totalAnswered) * 100)}%` : '--%';
  document.getElementById('statWrongCount').textContent = String(wrongCount);
}

function renderModeSwitcher() {
  const currentMode = appState.store.settings.defaultMode;
  document.querySelectorAll('.mode-option').forEach((btn) => {
    const active = btn.dataset.mode === currentMode;
    btn.classList.toggle('active', active);
    btn.setAttribute('aria-checked', String(active));
  });
}

function renderCategoryTabs() {
  const counts = { listening: 0, grammar: 0, reading: 0 };
  appState.packList.forEach((p) => {
    if (counts[p.category] !== undefined) counts[p.category] += 1;
  });

  document.getElementById('countListening').textContent = String(counts.listening);
  document.getElementById('countGrammar').textContent = String(counts.grammar);
  document.getElementById('countReading').textContent = String(counts.reading);
  document.getElementById('countWrongTab').textContent = String(Object.keys(appState.store.wrongBook).length);

  document.querySelectorAll('.tab-btn').forEach((btn) => {
    const active = btn.dataset.tab === appState.activeTab;
    btn.classList.toggle('active', active);
    btn.setAttribute('aria-selected', String(active));
  });
}

function renderHomeContent() {
  const packListSection = document.getElementById('packListSection');
  const wrongBookSection = document.getElementById('wrongBookSection');

  if (appState.activeTab === 'wrongbook') {
    packListSection.classList.add('hidden');
    wrongBookSection.classList.remove('hidden');
    renderWrongBookPanel();
  } else {
    wrongBookSection.classList.add('hidden');
    packListSection.classList.remove('hidden');
    renderPackGrid(appState.activeTab);
  }
}

function renderPackGrid(category) {
  const grid = document.getElementById('packGrid');
  if (!grid) return;

  if (appState.isLoadingList) {
    grid.innerHTML = '<div class="skeleton-card"></div><div class="skeleton-card"></div><div class="skeleton-card"></div>';
    return;
  }

  const filtered = appState.packList.filter((p) => p.category === category);
  const catMeta = CATEGORY_META[category] || CATEGORY_META.grammar;
  const defaultMode = appState.store.settings.defaultMode;
  const altMode = defaultMode === 'instant' ? 'exam' : 'instant';

  if (filtered.length === 0) {
    grid.innerHTML = `
      <div class="empty-state" style="grid-column: 1 / -1;">
        <div class="empty-state-icon">${catMeta.icon}</div>
        <h3>目前「${catMeta.label}」分類尚無題庫</h3>
        <p>${
          appState.dataSource === 'online'
            ? `只要將符合格式的 .json 題庫檔拖進 Google 雲端硬碟的 <code>${category}</code> 資料夾，再按重新整理即可自動出現。`
            : '您也可以使用右上角「貼上 JSON」功能直接試寫自訂題庫。'
        }</p>
        <button type="button" class="btn btn-outline btn-sm" id="btnEmptyOpenJson">📋 貼上 JSON 試寫</button>
      </div>
    `;
    const btn = document.getElementById('btnEmptyOpenJson');
    if (btn) btn.addEventListener('click', openJsonModal);
    return;
  }

  grid.innerHTML = filtered
    .map((pack) => {
      const prog =
        (pack.packId && appState.store.packProgress[pack.packId]) ||
        appState.store.packProgress[pack.fileId];
      const diffText = DIFFICULTY_LABELS[pack.difficulty] || pack.difficulty || '會考標準';
      const dateStr = formatShortDate(pack.updatedAt);
      const countLabel =
        pack.questionCount > 0
          ? pack.category === 'reading' && pack.itemCount > 0
            ? `${pack.itemCount} 題組（共 ${pack.questionCount} 小題）`
            : `共 ${pack.questionCount} 題`
          : '雲端 JSON 題庫';

      const progressHtml = prog
        ? `<span>最佳 <strong>${prog.bestRate}%</strong>・已練習 ${prog.attempts} 次</span><span>最近 ${prog.lastCorrect}/${prog.lastTotal} 題</span>`
        : `<span>尚未作答</span><span>準備開始挑戰</span>`;

      const primaryBtnText = defaultMode === 'instant' ? '⚡ 即時練習' : '📝 開始模考';
      const altBtnText = altMode === 'instant' ? '改用即時' : '改用模考';

      return `
        <article class="pack-card">
          <div class="pack-card-top">
            <span class="badge ${catMeta.badgeClass}">${catMeta.icon} ${catMeta.label}</span>
            <span class="badge badge-neutral">${escapeHtml(diffText)}</span>
          </div>
          <h2 class="pack-card-title">${escapeHtml(pack.title)}</h2>
          <div class="pack-meta">
            <span>📄 ${escapeHtml(countLabel)}</span>
            ${dateStr ? `<span>🕒 ${escapeHtml(dateStr)}</span>` : ''}
          </div>
          <div class="pack-progress-strip">${progressHtml}</div>
          <div class="pack-card-actions">
            <button type="button" class="btn btn-primary" data-launch-id="${escapeHtml(pack.fileId)}" data-launch-mode="${defaultMode}">
              ${primaryBtnText}
            </button>
            <button type="button" class="btn btn-outline btn-sm" data-launch-id="${escapeHtml(pack.fileId)}" data-launch-mode="${altMode}">
              ${altBtnText}
            </button>
          </div>
        </article>
      `;
    })
    .join('');

  grid.querySelectorAll('[data-launch-id]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const fileId = btn.dataset.launchId;
      const mode = btn.dataset.launchMode;
      launchPackByFileId(fileId, mode);
    });
  });
}

async function launchPackByFileId(fileId, mode) {
  const meta = appState.packList.find((p) => p.fileId === fileId);
  if (!meta) return;

  // 離線範例題庫直接啟動
  if (meta.isDemo && meta.rawPack) {
    const validated = validateAndNormalizePack(meta.rawPack, meta);
    if (!validated.ok) {
      showToast('範例題庫格式驗證失敗。');
      return;
    }
    startQuizSession(validated.pack, mode, 'demo');
    return;
  }

  // 雲端題庫：先查記憶體快取，否則呼叫 GAS ?action=get&fileId=...
  if (appState.packCache[fileId]) {
    startQuizSession(appState.packCache[fileId], mode, 'cloud');
    return;
  }

  showToast('正在載入題庫內容...');
  try {
    const rawPack = await fetchJsonFromGas({ action: 'get', fileId });
    const validated = validateAndNormalizePack(rawPack, meta);
    if (!validated.ok) {
      alert(`此雲端題庫 JSON 格式有誤：\n\n• ${validated.errors.join('\n• ')}`);
      return;
    }
    // 確保同一份雲端檔案對應穩定一致的進度紀錄鍵值
    if (!rawPack.packId) {
      validated.pack.packId = fileId;
    }
    appState.packCache[fileId] = validated.pack;
    startQuizSession(validated.pack, mode, 'cloud');
  } catch (err) {
    showToast(`載入題庫失敗：${err && err.message ? err.message : '網路錯誤'}`);
  }
}

// ============================================================================
// 錯題本管理（自動收錄、標籤篩選、只考錯題、手動移出）
// ============================================================================
function getWrongUid(packId, item, subQ = null) {
  if (subQ && subQ._wrongUid) return subQ._wrongUid;
  if (item && item._wrongUid) return item._wrongUid;
  if (item && item.type === 'reading' && subQ) {
    return `${packId}::${item.id}::${subQ.id}`;
  }
  return `${packId}::${item.id}`;
}

function recordWrongQuestion(pack, item, subQ, userAnswer) {
  const uid = getWrongUid(pack.packId, item, subQ);
  const existing = appState.store.wrongBook[uid];
  const mergedTags = uniqueStrings([...(item.tags || []), ...((subQ && subQ.tags) || [])]);

  let snapshot;
  if (item.type === 'reading' && subQ) {
    snapshot = {
      id: item.id,
      type: 'reading',
      tags: item.tags || [],
      passageTitle: item.passageTitle || '',
      passage: item.passage || [],
      translation: item.translation || '',
      subQuestion: {
        id: subQ.id,
        question: subQ.question,
        options: [...subQ.options],
        answer: subQ.answer,
        explanation: subQ.explanation || '',
        translation: subQ.translation || '',
        tags: subQ.tags || []
      }
    };
  } else {
    snapshot = JSON.parse(JSON.stringify(item));
    delete snapshot._wrongUid;
  }

  appState.store.wrongBook[uid] = {
    uid,
    packId: existing ? existing.packId : pack.packId,
    packTitle: existing ? existing.packTitle : pack.title,
    category: item.type,
    itemType: item.type,
    tags: mergedTags,
    wrongCount: existing ? existing.wrongCount + 1 : 1,
    lastWrongAt: new Date().toISOString(),
    lastUserAnswer: userAnswer,
    snapshot
  };

  saveStore();
}

function removeWrongQuestion(uid) {
  if (!uid || !appState.store.wrongBook[uid]) return false;
  delete appState.store.wrongBook[uid];
  saveStore();
  if (appState.quiz) {
    appState.quiz.removedWrongUids.add(uid);
  }
  renderStatsStrip();
  renderCategoryTabs();
  showToast('已將本題移出錯題本！');
  return true;
}

function getFilteredWrongEntries() {
  const entries = Object.values(appState.store.wrongBook);
  const cat = appState.wrongFilterCategory;
  const selectedTags = appState.wrongSelectedTags;

  return entries
    .filter((entry) => {
      if (cat !== 'all' && entry.itemType !== cat) return false;
      if (selectedTags.size > 0) {
        const entryTags = entry.tags || [];
        // 包含任一已選知識點標籤即符合篩選條件，方便組合多個弱項一起重練
        return entryTags.some((t) => selectedTags.has(t));
      }
      return true;
    })
    .sort((a, b) => new Date(b.lastWrongAt || 0) - new Date(a.lastWrongAt || 0));
}

function renderWrongBookPanel() {
  const allEntries = Object.values(appState.store.wrongBook);

  // 更新題型篩選按鈕狀態
  document.querySelectorAll('#wrongCategoryFilters .chip').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.wrongCat === appState.wrongFilterCategory);
  });

  // 統計所有錯題中出現的知識點標籤（tags）
  const tagCounts = {};
  allEntries.forEach((entry) => {
    if (appState.wrongFilterCategory !== 'all' && entry.itemType !== appState.wrongFilterCategory) {
      return;
    }
    (entry.tags || []).forEach((tag) => {
      tagCounts[tag] = (tagCounts[tag] || 0) + 1;
    });
  });

  // 若切換分類後有不存在的已選標籤，順手移除
  Array.from(appState.wrongSelectedTags).forEach((t) => {
    if (!tagCounts[t]) appState.wrongSelectedTags.delete(t);
  });

  const tagChipsEl = document.getElementById('wrongTagChips');
  const clearTagBtn = document.getElementById('btnClearTagFilters');
  const sortedTags = Object.keys(tagCounts).sort((a, b) => tagCounts[b] - tagCounts[a]);

  clearTagBtn.classList.toggle('hidden', appState.wrongSelectedTags.size === 0);

  if (sortedTags.length === 0) {
    tagChipsEl.innerHTML = '<span class="helper-text">目前尚無可篩選的知識點標籤</span>';
  } else {
    tagChipsEl.innerHTML = sortedTags
      .map((tag) => {
        const active = appState.wrongSelectedTags.has(tag);
        return `
          <button type="button" class="chip ${active ? 'active' : ''}" data-tag-chip="${escapeHtml(tag)}">
            #${escapeHtml(tag)} (${tagCounts[tag]})
          </button>
        `;
      })
      .join('');

    tagChipsEl.querySelectorAll('[data-tag-chip]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const tag = btn.dataset.tagChip;
        if (appState.wrongSelectedTags.has(tag)) {
          appState.wrongSelectedTags.delete(tag);
        } else {
          appState.wrongSelectedTags.add(tag);
        }
        renderWrongBookPanel();
      });
    });
  }

  // 取得符合條件的錯題清單
  const filtered = getFilteredWrongEntries();
  const summaryText =
    appState.wrongSelectedTags.size > 0
      ? `符合篩選條件：${filtered.length} 題（包含任一已選標籤）`
      : `符合條件：${filtered.length} 題`;
  document.getElementById('wrongMatchSummary').textContent = summaryText;

  document.getElementById('btnPracticeWrongInstant').disabled = filtered.length === 0;
  document.getElementById('btnPracticeWrongExam').disabled = filtered.length === 0;

  const listEl = document.getElementById('wrongListContainer');
  if (allEntries.length === 0) {
    listEl.innerHTML = `
      <div class="empty-state">
        <div class="empty-state-icon">🎉</div>
        <h3>錯題本目前空空如也！</h3>
        <p>做題時若答錯題目，系統會自動幫您收錄到這裡，方便考前依會考知識點集中重練。</p>
      </div>
    `;
    return;
  }

  if (filtered.length === 0) {
    listEl.innerHTML = `
      <div class="empty-state">
        <div class="empty-state-icon">🔍</div>
        <h3>沒有符合目前篩選條件的錯題</h3>
        <p>請嘗試切換其他題型或清除標籤篩選。</p>
      </div>
    `;
    return;
  }

  listEl.innerHTML = filtered
    .map((entry) => {
      const catMeta = CATEGORY_META[entry.itemType] || CATEGORY_META.grammar;
      const snap = entry.snapshot;
      const isExpanded = appState.expandedWrongUids.has(entry.uid);

      let snippet = '';
      if (entry.itemType === 'listening') {
        snippet = snap.question || (snap.script && snap.script[0] && snap.script[0].text) || '英聽題目';
      } else if (entry.itemType === 'grammar') {
        snippet = snap.stem || '文法題目';
      } else if (entry.itemType === 'reading') {
        const titlePrefix = snap.passageTitle ? `【${snap.passageTitle}】` : '';
        snippet = `${titlePrefix}${(snap.subQuestion && snap.subQuestion.question) || ''}`;
      }

      const tagsHtml = (entry.tags || [])
        .map((t) => `<span class="tag-pill">#${escapeHtml(t)}</span>`)
        .join('');

      let detailHtml = '';
      if (isExpanded) {
        if (entry.itemType === 'listening') {
          const ansIdx = snap.answer;
          const ansText = snap.options ? `(${OPTION_LETTERS[ansIdx]}) ${snap.options[ansIdx]}` : '';
          detailHtml = `
            <div class="wrong-detail-box">
              <div><strong>正確答案：</strong>${escapeHtml(ansText)}</div>
              ${renderScriptBlockHtml(snap.script, entry.uid)}
              ${snap.translation ? `<div><strong>中文翻譯：</strong><div class="translation-text">${escapeHtml(snap.translation)}</div></div>` : ''}
              ${snap.explanation ? `<div><strong>詳解：</strong>${escapeHtml(snap.explanation)}</div>` : ''}
            </div>
          `;
        } else if (entry.itemType === 'grammar') {
          const ansIdx = snap.answer;
          const ansText = snap.options ? `(${OPTION_LETTERS[ansIdx]}) ${snap.options[ansIdx]}` : '';
          detailHtml = `
            <div class="wrong-detail-box">
              <div><strong>正確答案：</strong>${escapeHtml(ansText)}</div>
              ${snap.translation ? `<div><strong>中文翻譯：</strong>${escapeHtml(snap.translation)}</div>` : ''}
              ${snap.explanation ? `<div><strong>詳解：</strong>${escapeHtml(snap.explanation)}</div>` : ''}
            </div>
          `;
        } else if (entry.itemType === 'reading' && snap.subQuestion) {
          const sq = snap.subQuestion;
          const ansText = sq.options ? `(${OPTION_LETTERS[sq.answer]}) ${sq.options[sq.answer]}` : '';
          detailHtml = `
            <div class="wrong-detail-box">
              <div><strong>正確答案：</strong>${escapeHtml(ansText)}</div>
              <div><strong>文章節錄：</strong>${escapeHtml((snap.passage || []).join(' '))}</div>
              ${sq.explanation ? `<div><strong>詳解：</strong>${escapeHtml(sq.explanation)}</div>` : ''}
            </div>
          `;
        }
      }

      return `
        <article class="wrong-card">
          <div class="wrong-card-header">
            <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">
              <span class="badge ${catMeta.badgeClass}">${catMeta.icon} ${catMeta.label}</span>
              <span class="badge badge-danger">累計答錯 ${entry.wrongCount} 次</span>
              <span class="helper-text">${escapeHtml(entry.packTitle || '')}</span>
            </div>
            <button type="button" class="btn btn-ghost btn-sm" data-remove-wrong="${escapeHtml(entry.uid)}">
              ✕ 移出錯題本
            </button>
          </div>
          <div class="wrong-card-snippet">${escapeHtml(snippet)}</div>
          <div class="wrong-card-footer">
            <div class="tag-list">${tagsHtml}</div>
            <button type="button" class="btn-link" data-toggle-wrong-detail="${escapeHtml(entry.uid)}">
              ${isExpanded ? '收合詳解 ▲' : '檢視解答與詳解 ▼'}
            </button>
          </div>
          ${detailHtml}
        </article>
      `;
    })
    .join('');

  // 綁定錯題卡片事件
  listEl.querySelectorAll('[data-remove-wrong]').forEach((btn) => {
    btn.addEventListener('click', () => {
      removeWrongQuestion(btn.dataset.removeWrong);
      renderWrongBookPanel();
    });
  });

  listEl.querySelectorAll('[data-toggle-wrong-detail]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const uid = btn.dataset.toggleWrongDetail;
      if (appState.expandedWrongUids.has(uid)) {
        appState.expandedWrongUids.delete(uid);
      } else {
        appState.expandedWrongUids.add(uid);
      }
      renderWrongBookPanel();
    });
  });

  bindScriptLineReplayButtons(listEl);
}

/**
 * 將篩選後的錯題組裝成一份專屬重練試卷（閱讀題組會智慧合併同一篇文章的小題）
 */
function buildWrongPracticePack(entries) {
  const items = [];
  const readingGroupMap = {};

  entries.forEach((entry) => {
    const snap = JSON.parse(JSON.stringify(entry.snapshot));
    if (entry.itemType === 'reading' && snap.subQuestion) {
      const groupKey = `${entry.packId}::${snap.id}`;
      const sq = { ...snap.subQuestion, _wrongUid: entry.uid };
      if (!readingGroupMap[groupKey]) {
        const readingItem = {
          id: snap.id,
          type: 'reading',
          tags: snap.tags || [],
          passageTitle: snap.passageTitle || '',
          passage: snap.passage || [],
          translation: snap.translation || '',
          subQuestions: [sq]
        };
        readingGroupMap[groupKey] = readingItem;
        items.push(readingItem);
      } else {
        readingGroupMap[groupKey].subQuestions.push(sq);
      }
    } else {
      snap._wrongUid = entry.uid;
      items.push(snap);
    }
  });

  const tagNote =
    appState.wrongSelectedTags.size > 0
      ? `（${Array.from(appState.wrongSelectedTags).slice(0, 2).join('、')}${appState.wrongSelectedTags.size > 2 ? ' 等' : ''}）`
      : '';

  return {
    packId: `wrongbook_${Date.now()}`,
    title: `錯題本特訓${tagNote}`,
    category: items[0] ? items[0].type : 'grammar',
    difficulty: 'standard',
    items
  };
}

// ============================================================================
// 測驗作答引擎（即時核對模式 ＋ 全卷模考模式）
// ============================================================================
function getQuestionKey(itemIdx, subIdx = null) {
  return subIdx === null ? `i${itemIdx}` : `i${itemIdx}_s${subIdx}`;
}

function flattenScorableQuestions(pack) {
  const list = [];
  pack.items.forEach((item, itemIdx) => {
    if (item.type === 'reading') {
      item.subQuestions.forEach((sq, subIdx) => {
        list.push({
          key: getQuestionKey(itemIdx, subIdx),
          itemIdx,
          subIdx,
          item,
          subQ: sq,
          options: sq.options,
          answer: sq.answer,
          tags: uniqueStrings([...(item.tags || []), ...(sq.tags || [])]),
          wrongUid: getWrongUid(pack.packId, item, sq)
        });
      });
    } else {
      list.push({
        key: getQuestionKey(itemIdx, null),
        itemIdx,
        subIdx: null,
        item,
        subQ: null,
        options: item.options,
        answer: item.answer,
        tags: uniqueStrings(item.tags || []),
        wrongUid: getWrongUid(pack.packId, item, null)
      });
    }
  });
  return list;
}

function startQuizSession(pack, mode, sourceType) {
  stopQuizTimer();
  ttsEngine.stop(true);

  const flatQuestions = flattenScorableQuestions(pack);
  appState.quiz = {
    pack,
    mode,           // 'instant' | 'exam'
    sourceType,     // 'cloud' | 'demo' | 'wrongbook' | 'local-json'
    flatQuestions,
    currentIndex: 0,
    answers: {},    // { [questionKey]: optionIndex }
    gradedKeys: new Set(), // 即時模式下已記錄統計的題目 key
    removedWrongUids: new Set(),
    replayCounts: {},
    passageCollapsed: false,
    passageTranslationVisible: {},
    startedAt: Date.now(),
    elapsedSeconds: 0,
    timerId: null,
    submitted: false,
    progressSaved: false
  };

  if (mode === 'exam') {
    startQuizTimer();
  }

  showView('viewQuiz');
  renderQuizView();
}

function startQuizTimer() {
  stopQuizTimer();
  const timerEl = document.getElementById('quizTimer');
  if (timerEl) {
    timerEl.classList.remove('hidden');
    timerEl.textContent = '00:00';
  }
  appState.quiz.timerId = setInterval(() => {
    if (!appState.quiz || appState.quiz.submitted) return;
    appState.quiz.elapsedSeconds = Math.floor((Date.now() - appState.quiz.startedAt) / 1000);
    if (timerEl) {
      timerEl.textContent = formatDuration(appState.quiz.elapsedSeconds);
    }
  }, 1000);
}

function stopQuizTimer() {
  if (appState.quiz && appState.quiz.timerId) {
    clearInterval(appState.quiz.timerId);
    appState.quiz.timerId = null;
  }
}

function renderQuizView() {
  const q = appState.quiz;
  if (!q) return;

  // 頂部標題與模式徽章
  const modeBadge = document.getElementById('quizModeBadge');
  if (q.sourceType === 'wrongbook') {
    modeBadge.textContent = q.mode === 'instant' ? '📌 錯題特訓・即時' : '📌 錯題特訓・模考';
    modeBadge.className = 'badge badge-danger';
  } else if (q.sourceType === 'local-json') {
    modeBadge.textContent = q.mode === 'instant' ? '📋 本地測試・即時' : '📋 本地測試・模考';
    modeBadge.className = 'badge badge-neutral';
  } else {
    modeBadge.textContent = q.mode === 'instant' ? '⚡ 即時核對' : '📝 全卷模考';
    modeBadge.className = 'badge';
  }

  document.getElementById('quizPackTitle').textContent = q.pack.title;
  document.getElementById('quizTimer').classList.toggle('hidden', q.mode !== 'exam');

  // 進度計算（以所有可作答小題計算進度條）
  const answeredCount = Object.keys(q.answers).length;
  const totalQ = q.flatQuestions.length;
  const pct = totalQ > 0 ? Math.round((answeredCount / totalQ) * 100) : 0;
  document.getElementById('quizProgressText').textContent = `已答 ${answeredCount} / ${totalQ} 題`;
  document.getElementById('quizProgressBar').style.width = `${pct}%`;

  // 題號快速跳轉列
  renderQuizNavPills();

  // 渲染當前題目
  const currentItem = q.pack.items[q.currentIndex];
  const stage = document.getElementById('quizStage');
  if (currentItem.type === 'listening') {
    stage.innerHTML = renderListeningItemHtml(currentItem, q.currentIndex);
    bindListeningEvents(currentItem, q.currentIndex);
  } else if (currentItem.type === 'grammar') {
    stage.innerHTML = renderGrammarItemHtml(currentItem, q.currentIndex);
    bindSingleItemOptionEvents(currentItem, q.currentIndex);
  } else if (currentItem.type === 'reading') {
    stage.innerHTML = renderReadingItemHtml(currentItem, q.currentIndex);
    bindReadingEvents(currentItem, q.currentIndex);
  }

  // 底部導覽按鈕
  const isFirst = q.currentIndex === 0;
  const isLast = q.currentIndex === q.pack.items.length - 1;
  const prevBtn = document.getElementById('btnPrevItem');
  const nextBtn = document.getElementById('btnNextItem');
  const submitBtn = document.getElementById('btnSubmitExam');

  prevBtn.disabled = isFirst;

  if (q.mode === 'exam') {
    submitBtn.classList.remove('hidden');
    if (isLast) {
      nextBtn.textContent = '交卷並查看成績 ✓';
      nextBtn.dataset.action = 'submit';
    } else {
      nextBtn.textContent = '下一題 →';
      nextBtn.dataset.action = 'next';
    }
  } else {
    submitBtn.classList.add('hidden');
    if (isLast) {
      nextBtn.textContent = '查看本回成績單 📊';
      nextBtn.dataset.action = 'finish-instant';
    } else {
      nextBtn.textContent = '下一題 →';
      nextBtn.dataset.action = 'next';
    }
  }
}

function renderQuizNavPills() {
  const q = appState.quiz;
  const container = document.getElementById('quizNavPills');
  if (!container || !q) return;

  container.innerHTML = q.pack.items
    .map((item, idx) => {
      const classes = ['nav-pill'];
      if (idx === q.currentIndex) classes.push('current');

      const relatedQs = q.flatQuestions.filter((fq) => fq.itemIdx === idx);
      const answeredQs = relatedQs.filter((fq) => q.answers[fq.key] !== undefined);

      if (answeredQs.length === relatedQs.length && relatedQs.length > 0) {
        if (q.mode === 'instant') {
          const allRight = relatedQs.every((fq) => q.answers[fq.key] === fq.answer);
          classes.push(allRight ? 'correct' : 'wrong');
        } else {
          classes.push('answered');
        }
      } else if (answeredQs.length > 0) {
        classes.push('answered');
      }

      const typePrefix = item.type === 'reading' ? `讀${idx + 1}` : `${idx + 1}`;
      return `<button type="button" class="${classes.join(' ')}" data-jump-idx="${idx}">${typePrefix}</button>`;
    })
    .join('');

  container.querySelectorAll('[data-jump-idx]').forEach((btn) => {
    btn.addEventListener('click', () => {
      goToItem(Number(btn.dataset.jumpIdx));
    });
  });
}

function goToItem(nextIndex) {
  const q = appState.quiz;
  if (!q) return;
  if (nextIndex < 0 || nextIndex >= q.pack.items.length) return;

  // 切換題目時務必停止任何殘留語音
  ttsEngine.stop(true);
  q.currentIndex = nextIndex;
  q.passageCollapsed = false;
  renderQuizView();
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

// ----------------------------------------------------------------------------
// 題型 1：英聽渲染與事件綁定
// ----------------------------------------------------------------------------
function renderListeningItemHtml(item, itemIdx) {
  const q = appState.quiz;
  const qKey = getQuestionKey(itemIdx, null);
  const userAns = q.answers[qKey];
  const isAnswered = userAns !== undefined;
  const showFeedback = q.mode === 'instant' && isAnswered;
  const maskQuestion = appState.store.settings.maskListeningQuestion && !showFeedback;
  const replayCount = q.replayCounts[itemIdx] || 0;
  const currentRate = appState.store.settings.ttsRate || 0.95;

  const subTypeText = item.subType ? SUBTYPE_LABELS[item.subType] || item.subType : '';

  const speedButtonsHtml = TTS_SPEEDS.map(
    (s) => `
      <button type="button" class="speed-btn ${currentRate === s.rate ? 'active' : ''}" data-tts-rate="${s.rate}">
        ${s.label}
      </button>
    `
  ).join('');

  const optionsHtml = renderOptionsHtml(item.options, userAns, item.answer, showFeedback, qKey);
  const feedbackHtml = showFeedback
    ? renderFeedbackPanelHtml({
        isCorrect: userAns === item.answer,
        correctAnswerIdx: item.answer,
        item,
        subQ: null,
        wrongUid: getWrongUid(q.pack.packId, item, null)
      })
    : '';

  return `
    <article class="question-card">
      <div class="question-header">
        <div class="question-header-left">
          <span class="badge badge-listening">🎧 英聽第 ${itemIdx + 1} 題</span>
          ${subTypeText ? `<span class="badge badge-neutral">${escapeHtml(subTypeText)}</span>` : ''}
        </div>
        <button type="button" class="btn-link" id="btnToggleMaskQ">
          ${appState.store.settings.maskListeningQuestion ? '👁️ 顯示英文問句' : '🙈 擬真遮蔽問句'}
        </button>
      </div>

      <div class="audio-console">
        <div class="audio-main-row">
          <button type="button" class="btn-audio-play" id="btnPlayAudio">
            ▶ 播放題目
          </button>
          <div class="audio-status-wrap">
            <div class="audio-status-line">
              <span class="wave-bars" id="audioWave" aria-hidden="true">
                <span></span><span></span><span></span><span></span>
              </span>
              <span id="audioStatusText">${
                ttsEngine.supported
                  ? '點擊「播放題目」開始聆聽（對話結束停頓 0.8 秒後唸問題）'
                  : '此瀏覽器不支援語音播放，請改用 Chrome／Edge／Safari'
              }</span>
            </div>
            <div class="audio-sub-info" id="audioReplayCount">
              ${replayCount > 0 ? `本題已播放 ${replayCount} 次` : '支援自動區分男聲（M）與女聲（W）音調'}
            </div>
          </div>
        </div>

        <div class="audio-controls-row">
          <div class="speed-group" role="group" aria-label="語音播放速度">
            <span class="speed-label">語速：</span>
            ${speedButtonsHtml}
          </div>
        </div>
      </div>

      ${
        item.question
          ? `<div class="listening-question-box">
              ${
                maskQuestion
                  ? '<span class="masked-question-hint">（擬真模式：英文問句已隱藏，請專注聆聽語音播報，作答後自動顯示）</span>'
                  : `Q: ${escapeHtml(item.question)}`
              }
            </div>`
          : ''
      }

      <div class="options-list">${optionsHtml}</div>
      ${feedbackHtml}
    </article>
  `;
}

function bindListeningEvents(item, itemIdx) {
  const stage = document.getElementById('quizStage');

  const playBtn = document.getElementById('btnPlayAudio');
  if (playBtn) {
    playBtn.addEventListener('click', () => {
      ttsEngine.playListeningItem(item, itemIdx);
    });
  }

  stage.querySelectorAll('[data-tts-rate]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const newRate = Number(btn.dataset.ttsRate);
      appState.store.settings.ttsRate = newRate;
      saveStore();
      if (ttsEngine.isPlaying) {
        ttsEngine.stop();
        showToast(`語速已切換為 ${newRate}x，請點擊播放以新語速重聽`);
      }
      stage.querySelectorAll('[data-tts-rate]').forEach((b) => {
        b.classList.toggle('active', Number(b.dataset.ttsRate) === newRate);
      });
    });
  });

  const maskBtn = document.getElementById('btnToggleMaskQ');
  if (maskBtn) {
    maskBtn.addEventListener('click', () => {
      appState.store.settings.maskListeningQuestion = !appState.store.settings.maskListeningQuestion;
      saveStore();
      renderQuizView();
    });
  }

  bindSingleItemOptionEvents(item, itemIdx);
  bindScriptLineReplayButtons(stage);
  bindWrongRemoveButtons(stage);
}

// ----------------------------------------------------------------------------
// 題型 2：文法渲染與事件綁定
// ----------------------------------------------------------------------------
function renderGrammarItemHtml(item, itemIdx) {
  const q = appState.quiz;
  const qKey = getQuestionKey(itemIdx, null);
  const userAns = q.answers[qKey];
  const isAnswered = userAns !== undefined;
  const showFeedback = q.mode === 'instant' && isAnswered;

  const formattedStem = formatGrammarStem(item.stem, item.options, userAns, item.answer, showFeedback);
  const optionsHtml = renderOptionsHtml(item.options, userAns, item.answer, showFeedback, qKey);
  const feedbackHtml = showFeedback
    ? renderFeedbackPanelHtml({
        isCorrect: userAns === item.answer,
        correctAnswerIdx: item.answer,
        item,
        subQ: null,
        wrongUid: getWrongUid(q.pack.packId, item, null)
      })
    : '';

  return `
    <article class="question-card">
      <div class="question-header">
        <div class="question-header-left">
          <span class="badge badge-grammar">📘 文法第 ${itemIdx + 1} 題</span>
        </div>
      </div>

      <div class="grammar-stem">${formattedStem}</div>
      <div class="options-list">${optionsHtml}</div>
      ${feedbackHtml}
    </article>
  `;
}

function formatGrammarStem(stem, options, userAns, correctAns, showFeedback) {
  const escaped = escapeHtml(stem || '');
  const chosenText = userAns !== undefined && options[userAns] ? escapeHtml(options[userAns]) : '______';
  let blankClass = 'stem-blank';
  if (showFeedback) {
    blankClass += userAns === correctAns ? ' correct' : ' wrong';
  }
  const blankRegex = /_{2,}/g;
  if (blankRegex.test(escaped)) {
    return escaped.replace(blankRegex, `<span class="${blankClass}">${chosenText}</span>`);
  }
  return escaped;
}

function bindSingleItemOptionEvents(item, itemIdx) {
  const stage = document.getElementById('quizStage');
  const qKey = getQuestionKey(itemIdx, null);

  stage.querySelectorAll(`[data-option-qkey="${qKey}"]`).forEach((btn) => {
    btn.addEventListener('click', () => {
      const optIdx = Number(btn.dataset.optionIdx);
      handleSelectAnswer(itemIdx, null, optIdx);
    });
  });

  bindWrongRemoveButtons(stage);
}

// ----------------------------------------------------------------------------
// 題型 3：閱讀題組渲染與事件綁定（電腦左右分欄／手機上方文章可收合置頂）
// ----------------------------------------------------------------------------
function renderReadingItemHtml(item, itemIdx) {
  const q = appState.quiz;
  const fontSize = appState.store.settings.passageFontSize || 16;
  const isCollapsed = q.passageCollapsed;

  // 若在即時模式下已至少作答一小題，解鎖中文翻譯切換按鈕
  const answeredAnySub = item.subQuestions.some((_, sIdx) => q.answers[getQuestionKey(itemIdx, sIdx)] !== undefined);
  const canShowTranslation = q.mode === 'instant' && answeredAnySub && Boolean(item.translation);
  const translationOpen = Boolean(q.passageTranslationVisible[itemIdx]);

  const paragraphsHtml = (item.passage || [])
    .map((p) => `<p>${escapeHtml(p)}</p>`)
    .join('');

  const subQuestionsHtml = item.subQuestions
    .map((sq, subIdx) => {
      const qKey = getQuestionKey(itemIdx, subIdx);
      const userAns = q.answers[qKey];
      const isAnswered = userAns !== undefined;
      const showFeedback = q.mode === 'instant' && isAnswered;

      const optionsHtml = renderOptionsHtml(sq.options, userAns, sq.answer, showFeedback, qKey);
      const feedbackHtml = showFeedback
        ? renderFeedbackPanelHtml({
            isCorrect: userAns === sq.answer,
            correctAnswerIdx: sq.answer,
            item,
            subQ: sq,
            wrongUid: getWrongUid(q.pack.packId, item, sq)
          })
        : '';

      return `
        <article class="subq-card">
          <div class="question-header" style="margin-bottom:8px;">
            <span class="badge badge-reading">小題 ${subIdx + 1} / ${item.subQuestions.length}</span>
          </div>
          <h3 class="subq-title">${subIdx + 1}. ${escapeHtml(sq.question)}</h3>
          <div class="options-list">${optionsHtml}</div>
          ${feedbackHtml}
        </article>
      `;
    })
    .join('');

  return `
    <div class="reading-layout">
      <aside class="reading-passage-panel ${isCollapsed ? 'collapsed' : ''}" id="readingPassagePanel">
        <div class="passage-header">
          <div class="passage-header-title">
            <span class="badge badge-reading">📖 閱讀文章</span>
            <h2 class="passage-title-text">${escapeHtml(item.passageTitle || `閱讀題組 ${itemIdx + 1}`)}</h2>
          </div>
          <div class="passage-header-controls">
            <button type="button" class="btn btn-ghost btn-sm" id="btnFontDec" title="縮小文章字體" aria-label="縮小字體">A-</button>
            <button type="button" class="btn btn-ghost btn-sm" id="btnFontInc" title="放大文章字體" aria-label="放大字體">A+</button>
            <button type="button" class="btn btn-outline btn-sm btn-passage-toggle" id="btnTogglePassage">
              ${isCollapsed ? '展開文章 ▼' : '收合文章 ▲'}
            </button>
          </div>
        </div>
        <div class="passage-body" style="--passage-font-size: ${fontSize}px;">
          ${paragraphsHtml}
          ${
            canShowTranslation
              ? `<div style="margin-top:12px;">
                  <button type="button" class="btn-link" id="btnTogglePassageTrans">
                    ${translationOpen ? '隱藏文章中文翻譯 ▲' : '查看文章中文翻譯 ▼'}
                  </button>
                  ${
                    translationOpen
                      ? `<div class="passage-translation-box">${escapeHtml(item.translation)}</div>`
                      : ''
                  }
                </div>`
              : ''
          }
        </div>
      </aside>

      <div class="reading-questions-panel">
        ${subQuestionsHtml}
      </div>
    </div>
  `;
}

function bindReadingEvents(item, itemIdx) {
  const stage = document.getElementById('quizStage');

  const toggleBtn = document.getElementById('btnTogglePassage');
  if (toggleBtn) {
    toggleBtn.addEventListener('click', () => {
      appState.quiz.passageCollapsed = !appState.quiz.passageCollapsed;
      const panel = document.getElementById('readingPassagePanel');
      if (panel) panel.classList.toggle('collapsed', appState.quiz.passageCollapsed);
      toggleBtn.textContent = appState.quiz.passageCollapsed ? '展開文章 ▼' : '收合文章 ▲';
    });
  }

  const decBtn = document.getElementById('btnFontDec');
  const incBtn = document.getElementById('btnFontInc');
  if (decBtn) {
    decBtn.addEventListener('click', () => adjustPassageFont(-2));
  }
  if (incBtn) {
    incBtn.addEventListener('click', () => adjustPassageFont(2));
  }

  const transBtn = document.getElementById('btnTogglePassageTrans');
  if (transBtn) {
    transBtn.addEventListener('click', () => {
      appState.quiz.passageTranslationVisible[itemIdx] = !appState.quiz.passageTranslationVisible[itemIdx];
      renderQuizView();
    });
  }

  item.subQuestions.forEach((_, subIdx) => {
    const qKey = getQuestionKey(itemIdx, subIdx);
    stage.querySelectorAll(`[data-option-qkey="${qKey}"]`).forEach((btn) => {
      btn.addEventListener('click', () => {
        const optIdx = Number(btn.dataset.optionIdx);
        handleSelectAnswer(itemIdx, subIdx, optIdx);
      });
    });
  });

  bindWrongRemoveButtons(stage);
}

function adjustPassageFont(delta) {
  const next = Math.min(22, Math.max(14, (appState.store.settings.passageFontSize || 16) + delta));
  appState.store.settings.passageFontSize = next;
  saveStore();
  const body = document.querySelector('.passage-body');
  if (body) body.style.setProperty('--passage-font-size', `${next}px`);
}

// ----------------------------------------------------------------------------
// 選項與即時解析共用渲染元件
// ----------------------------------------------------------------------------
function renderOptionsHtml(options, userAns, correctAns, showFeedback, qKey) {
  return options
    .map((optText, idx) => {
      const classes = ['option-btn'];
      let mark = '';

      if (showFeedback) {
        if (idx === correctAns) {
          classes.push('correct');
          mark = '<span class="option-mark">✓ 正解</span>';
        } else if (idx === userAns) {
          classes.push('wrong');
          mark = '<span class="option-mark">✕ 你的作答</span>';
        }
      } else if (idx === userAns) {
        classes.push('selected');
        mark = '<span class="option-mark">已選</span>';
      }

      return `
        <button
          type="button"
          class="${classes.join(' ')}"
          data-option-qkey="${escapeHtml(qKey)}"
          data-option-idx="${idx}"
          ${showFeedback ? 'disabled' : ''}
        >
          <span class="option-letter">${OPTION_LETTERS[idx] || idx + 1}</span>
          <span class="option-text">${escapeHtml(optText)}</span>
          ${mark}
        </button>
      `;
    })
    .join('');
}

function renderScriptBlockHtml(script, prefixId) {
  if (!Array.isArray(script) || script.length === 0) return '';
  const lines = script
    .map((line, i) => {
      const sp = String(line.speaker || 'N').toUpperCase();
      const spLabel = sp === 'M' ? '男 M' : sp === 'W' ? '女 W' : sp;
      const spClass = sp === 'M' ? 'speaker-M' : sp === 'W' ? 'speaker-W' : 'speaker-N';
      return `
        <button
          type="button"
          class="script-line"
          data-speak-text="${escapeHtml(line.text)}"
          data-speak-speaker="${escapeHtml(sp)}"
          title="點擊單獨重聽這一句"
        >
          <span class="speaker-pill ${spClass}">${escapeHtml(spLabel)}</span>
          <span class="script-text">${escapeHtml(line.text)}</span>
          <span class="script-play-icon" aria-hidden="true">🔊</span>
        </button>
      `;
    })
    .join('');

  return `
    <div>
      <div class="feedback-section-title">英文逐字稿（點擊單句可重聽）</div>
      <div class="script-list" id="script_${escapeHtml(prefixId)}">${lines}</div>
    </div>
  `;
}

function renderFeedbackPanelHtml({ isCorrect, correctAnswerIdx, item, subQ, wrongUid }) {
  const correctLetter = OPTION_LETTERS[correctAnswerIdx] || String(correctAnswerIdx + 1);
  const tags = uniqueStrings([...(item.tags || []), ...((subQ && subQ.tags) || [])]);
  const explanation = (subQ && subQ.explanation) || item.explanation || '';
  const translation = subQ ? subQ.translation || '' : item.translation || '';

  const isInWrongBook = Boolean(wrongUid && appState.store.wrongBook[wrongUid]);
  const wasRemovedInSession = Boolean(appState.quiz && wrongUid && appState.quiz.removedWrongUids.has(wrongUid));

  let wrongBookActionHtml = '';
  if (isCorrect && isInWrongBook) {
    wrongBookActionHtml = `
      <button type="button" class="btn btn-success-soft btn-sm" data-manual-remove-wrong="${escapeHtml(wrongUid)}">
        ✓ 已掌握，移出錯題本
      </button>
    `;
  } else if (isCorrect && wasRemovedInSession) {
    wrongBookActionHtml = `<span class="badge badge-success">✓ 已移出錯題本</span>`;
  } else if (!isCorrect) {
    wrongBookActionHtml = `<span class="badge badge-danger">📌 已自動收錄至錯題本</span>`;
  }

  return `
    <div class="feedback-panel">
      <div class="feedback-banner ${isCorrect ? 'correct' : 'wrong'}">
        <span>${isCorrect ? '✅ 答對了！做得好！' : `❌ 答錯了，正確答案為 (${correctLetter})`}</span>
        <div>${wrongBookActionHtml}</div>
      </div>
      <div class="feedback-body">
        ${item.type === 'listening' ? renderScriptBlockHtml(item.script, item.id) : ''}
        ${
          translation
            ? `<div>
                <div class="feedback-section-title">中文翻譯</div>
                <div class="translation-text">${escapeHtml(translation)}</div>
              </div>`
            : ''
        }
        ${
          explanation
            ? `<div>
                <div class="feedback-section-title">會考解析</div>
                <div class="explanation-text">${escapeHtml(explanation)}</div>
              </div>`
            : ''
        }
        ${
          tags.length
            ? `<div>
                <div class="feedback-section-title">會考考點標籤</div>
                <div class="tag-list">${tags.map((t) => `<span class="tag-pill">#${escapeHtml(t)}</span>`).join('')}</div>
              </div>`
            : ''
        }
      </div>
    </div>
  `;
}

function bindScriptLineReplayButtons(container) {
  container.querySelectorAll('[data-speak-text]').forEach((btn) => {
    btn.addEventListener('click', () => {
      ttsEngine.speakSingleLine(btn.dataset.speakText, btn.dataset.speakSpeaker);
    });
  });
}

function bindWrongRemoveButtons(container) {
  container.querySelectorAll('[data-manual-remove-wrong]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const uid = btn.dataset.manualRemoveWrong;
      if (removeWrongQuestion(uid)) {
        btn.outerHTML = '<span class="badge badge-success">✓ 已移出錯題本</span>';
      }
    });
  });
}

// ----------------------------------------------------------------------------
// 作答處理與交卷結算
// ----------------------------------------------------------------------------
function handleSelectAnswer(itemIdx, subIdx, optIdx) {
  const q = appState.quiz;
  if (!q) return;

  const qKey = getQuestionKey(itemIdx, subIdx);

  // 即時模式一旦作答即鎖定該小題並立刻回饋
  if (q.mode === 'instant' && q.answers[qKey] !== undefined) {
    return;
  }

  q.answers[qKey] = optIdx;

  if (q.mode === 'instant' && !q.gradedKeys.has(qKey)) {
    q.gradedKeys.add(qKey);
    const item = q.pack.items[itemIdx];
    const subQ = subIdx !== null ? item.subQuestions[subIdx] : null;
    const correctAns = subQ ? subQ.answer : item.answer;
    const isCorrect = optIdx === correctAns;

    appState.store.stats.totalAnswered += 1;
    if (isCorrect) {
      appState.store.stats.totalCorrect += 1;
    } else {
      recordWrongQuestion(q.pack, item, subQ, optIdx);
    }
    saveStore();
  }

  renderQuizView();
}

function submitExam(skipUnansweredCheck = false) {
  const q = appState.quiz;
  if (!q) return;

  const totalQ = q.flatQuestions.length;
  const answeredCount = Object.keys(q.answers).length;
  const unansweredCount = totalQ - answeredCount;

  if (!skipUnansweredCheck && unansweredCount > 0) {
    const promptMsg =
      q.mode === 'exam'
        ? `您還有 ${unansweredCount} 題尚未作答，確定要現在交卷計分嗎？`
        : `您還有 ${unansweredCount} 題尚未作答，確定要先結算本回成績單嗎？`;
    const confirmed = window.confirm(promptMsg);
    if (!confirmed) return;
  }

  ttsEngine.stop(true);
  stopQuizTimer();
  q.elapsedSeconds = Math.floor((Date.now() - q.startedAt) / 1000);
  q.submitted = true;

  // 結算答對題數；全卷模考模式在此統一寫入學習統計與自動收錄錯題
  let wrongCount = 0;
  let savedToWrongBookCount = 0;
  let correctCount = 0;

  q.flatQuestions.forEach((fq) => {
    const userAns = q.answers[fq.key];
    const isCorrect = userAns === fq.answer;
    if (isCorrect) {
      correctCount += 1;
    } else {
      wrongCount += 1;
      if (q.mode === 'instant' && userAns !== undefined) {
        savedToWrongBookCount += 1;
      }
    }

    if (q.mode === 'exam' && !q.gradedKeys.has(fq.key)) {
      q.gradedKeys.add(fq.key);
      appState.store.stats.totalAnswered += 1;
      if (isCorrect) {
        appState.store.stats.totalCorrect += 1;
      } else {
        savedToWrongBookCount += 1;
        recordWrongQuestion(q.pack, fq.item, fq.subQ, userAns);
      }
    }
  });

  // 記錄該題庫作答進度（雲端或離線範例題庫皆記錄）
  if (!q.progressSaved && (q.sourceType === 'cloud' || q.sourceType === 'demo')) {
    q.progressSaved = true;
    const rate = totalQ > 0 ? Math.round((correctCount / totalQ) * 100) : 0;
    const prev = appState.store.packProgress[q.pack.packId];
    appState.store.packProgress[q.pack.packId] = {
      title: q.pack.title,
      category: q.pack.category,
      attempts: prev ? prev.attempts + 1 : 1,
      bestRate: prev ? Math.max(prev.bestRate, rate) : rate,
      lastRate: rate,
      lastCorrect: correctCount,
      lastTotal: totalQ,
      lastPlayedAt: new Date().toISOString()
    };
  }

  saveStore();
  appState.resultReviewFilter = 'all';
  showView('viewResult');
  renderResultView(correctCount, totalQ, wrongCount, savedToWrongBookCount);
}

// ============================================================================
// 成績單與逐題檢討視圖渲染
// ============================================================================
function renderResultView(correctCount, totalQ, wrongCount, savedToWrongBookCount = wrongCount) {
  const q = appState.quiz;
  if (!q) return;

  const score = totalQ > 0 ? Math.round((correctCount / totalQ) * 100) : 0;
  const ring = document.getElementById('resultScoreRing');
  ring.style.setProperty('--score-pct', String(score));
  document.getElementById('resultScoreNumber').textContent = String(score);

  const modeBadge = document.getElementById('resultModeBadge');
  modeBadge.textContent = q.mode === 'exam' ? '📝 全卷模考成績單' : '⚡ 即時練習結算';
  modeBadge.className = score >= 80 ? 'badge badge-success' : score >= 60 ? 'badge' : 'badge badge-danger';

  document.getElementById('resultPackTitle').textContent = q.pack.title;
  document.getElementById('resultMetrics').textContent = `答對 ${correctCount} / ${totalQ} 題（答對率 ${score}%）・作答用時 ${formatDuration(q.elapsedSeconds)}`;

  const wrongNoteEl = document.getElementById('resultWrongNote');
  const retryWrongBtn = document.getElementById('btnRetryWrongOnly');
  if (savedToWrongBookCount > 0) {
    wrongNoteEl.textContent = `📌 本次共有 ${savedToWrongBookCount} 題已自動存入「錯題本」供考前複習。`;
    wrongNoteEl.classList.remove('hidden');
  } else {
    wrongNoteEl.classList.add('hidden');
  }
  retryWrongBtn.classList.toggle('hidden', wrongCount === 0);

  // 知識點標籤表現分析
  const tagStats = {};
  q.flatQuestions.forEach((fq) => {
    const isRight = q.answers[fq.key] === fq.answer;
    fq.tags.forEach((tag) => {
      if (!tagStats[tag]) tagStats[tag] = { total: 0, correct: 0 };
      tagStats[tag].total += 1;
      if (isRight) tagStats[tag].correct += 1;
    });
  });

  const tagSection = document.getElementById('resultTagSection');
  const tagGrid = document.getElementById('resultTagBreakdown');
  const tagNames = Object.keys(tagStats);

  if (tagNames.length > 0) {
    tagSection.classList.remove('hidden');
    tagNames.sort((a, b) => tagStats[a].correct / tagStats[a].total - tagStats[b].correct / tagStats[b].total);
    tagGrid.innerHTML = tagNames
      .map((tag) => {
        const st = tagStats[tag];
        const pct = Math.round((st.correct / st.total) * 100);
        const cls = pct === 100 ? 'good' : pct < 60 ? 'weak' : '';
        return `
          <div class="tag-stat-item">
            <div class="tag-stat-top">
              <span>#${escapeHtml(tag)}</span>
              <span>${st.correct}/${st.total} (${pct}%)</span>
            </div>
            <div class="tag-bar-track">
              <div class="tag-bar-fill ${cls}" style="width:${pct}%;"></div>
            </div>
          </div>
        `;
      })
      .join('');
  } else {
    tagSection.classList.add('hidden');
  }

  renderResultReviewList();
}

function renderResultReviewList() {
  const q = appState.quiz;
  if (!q) return;

  document.querySelectorAll('#resultReviewFilters .chip').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.reviewFilter === appState.resultReviewFilter);
  });

  const listEl = document.getElementById('resultReviewList');
  const filtered = q.flatQuestions.filter((fq) => {
    if (appState.resultReviewFilter === 'wrong') {
      return q.answers[fq.key] !== fq.answer;
    }
    return true;
  });

  if (filtered.length === 0) {
    listEl.innerHTML = `
      <div class="empty-state">
        <div class="empty-state-icon">🏆</div>
        <h3>太棒了！本回全部答對，沒有任何錯題！</h3>
      </div>
    `;
    return;
  }

  listEl.innerHTML = filtered
    .map((fq, idx) => {
      const userAns = q.answers[fq.key];
      const isCorrect = userAns === fq.answer;
      const catMeta = CATEGORY_META[fq.item.type] || CATEGORY_META.grammar;
      const userText =
        userAns !== undefined
          ? `(${OPTION_LETTERS[userAns]}) ${fq.options[userAns]}`
          : '（未作答）';
      const correctText = `(${OPTION_LETTERS[fq.answer]}) ${fq.options[fq.answer]}`;

      const isInWrongBook = Boolean(fq.wrongUid && appState.store.wrongBook[fq.wrongUid]);
      const manualRemoveHtml =
        isCorrect && isInWrongBook
          ? `<button type="button" class="btn btn-success-soft btn-sm" data-manual-remove-wrong="${escapeHtml(fq.wrongUid)}">✓ 已掌握，移出錯題本</button>`
          : '';

      let stemHtml = '';
      if (fq.item.type === 'listening') {
        stemHtml = `
          <div style="display:flex; align-items:center; justify-content:space-between; gap:8px; flex-wrap:wrap;">
            <strong>${fq.item.question ? escapeHtml(fq.item.question) : '英聽題目'}</strong>
            <button type="button" class="btn btn-outline btn-sm" data-review-play-idx="${fq.itemIdx}">🔊 重播完整音訊</button>
          </div>
          ${renderScriptBlockHtml(fq.item.script, `rev_${idx}`)}
        `;
      } else if (fq.item.type === 'grammar') {
        stemHtml = `<div class="grammar-stem" style="margin-bottom:0; padding:12px 14px; font-size:1rem;">${formatGrammarStem(
          fq.item.stem,
          fq.item.options,
          fq.answer,
          fq.answer,
          true
        )}</div>`;
      } else if (fq.item.type === 'reading') {
        stemHtml = `
          <details style="background:var(--surface-subtle); padding:10px 12px; border-radius:8px; border:1px solid var(--border);">
            <summary style="cursor:pointer; font-weight:700; font-size:0.9rem;">
              📖 展開閱讀原文：${escapeHtml(fq.item.passageTitle || '閱讀文章')}
            </summary>
            <div style="margin-top:8px; font-size:0.92rem; line-height:1.7;">
              ${(fq.item.passage || []).map((p) => `<p style="margin:0 0 8px;">${escapeHtml(p)}</p>`).join('')}
              ${fq.item.translation ? `<div class="passage-translation-box">${escapeHtml(fq.item.translation)}</div>` : ''}
            </div>
          </details>
          <div style="font-weight:700;">${escapeHtml(fq.subQ.question)}</div>
        `;
      }

      const explanation = (fq.subQ && fq.subQ.explanation) || fq.item.explanation || '';
      const translation = fq.subQ ? fq.subQ.translation || '' : fq.item.translation || '';

      return `
        <article class="review-card">
          <div class="review-card-top ${isCorrect ? 'correct' : 'wrong'}">
            <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">
              <span class="badge ${isCorrect ? 'badge-success' : 'badge-danger'}">${isCorrect ? '✅ 答對' : '❌ 答錯'}</span>
              <span class="badge ${catMeta.badgeClass}">${catMeta.icon} ${catMeta.label}</span>
              <span class="helper-text">題號 ${fq.item.id}${fq.subQ ? ` (${fq.subQ.id})` : ''}</span>
            </div>
            <div>${manualRemoveHtml}</div>
          </div>
          <div class="review-card-body">
            ${stemHtml}
            <div class="review-answer-compare">
              <span><strong>你的作答：</strong><span style="color:${isCorrect ? 'var(--success)' : 'var(--danger)'}; font-weight:700;">${escapeHtml(userText)}</span></span>
              <span><strong>正確答案：</strong><span style="color:var(--success); font-weight:700;">${escapeHtml(correctText)}</span></span>
            </div>
            ${
              translation
                ? `<div><div class="feedback-section-title">中文翻譯</div><div class="translation-text">${escapeHtml(translation)}</div></div>`
                : ''
            }
            ${
              explanation
                ? `<div><div class="feedback-section-title">會考解析</div><div class="explanation-text">${escapeHtml(explanation)}</div></div>`
                : ''
            }
            ${
              fq.tags.length
                ? `<div class="tag-list">${fq.tags.map((t) => `<span class="tag-pill">#${escapeHtml(t)}</span>`).join('')}</div>`
                : ''
            }
          </div>
        </article>
      `;
    })
    .join('');

  listEl.querySelectorAll('[data-review-play-idx]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const itemIdx = Number(btn.dataset.reviewPlayIdx);
      const item = q.pack.items[itemIdx];
      if (item) ttsEngine.playListeningItem(item, undefined, `review_${itemIdx}`);
    });
  });

  bindScriptLineReplayButtons(listEl);
  bindWrongRemoveButtons(listEl);
}

function retryWrongFromLastResult() {
  const q = appState.quiz;
  if (!q) return;

  const wrongKeys = new Set(
    q.flatQuestions.filter((fq) => q.answers[fq.key] !== fq.answer).map((fq) => fq.key)
  );
  if (wrongKeys.size === 0) return;

  const retryItems = [];
  q.pack.items.forEach((item, itemIdx) => {
    if (item.type === 'reading') {
      const failedSubs = item.subQuestions.filter((_, sIdx) => wrongKeys.has(getQuestionKey(itemIdx, sIdx)));
      if (failedSubs.length > 0) {
        retryItems.push({ ...JSON.parse(JSON.stringify(item)), subQuestions: JSON.parse(JSON.stringify(failedSubs)) });
      }
    } else if (wrongKeys.has(getQuestionKey(itemIdx, null))) {
      retryItems.push(JSON.parse(JSON.stringify(item)));
    }
  });

  const retryPack = {
    packId: q.pack.packId,
    title: `${q.pack.title}（錯題重練）`,
    category: q.pack.category,
    difficulty: q.pack.difficulty,
    items: retryItems
  };

  startQuizSession(retryPack, 'instant', 'wrongbook');
}

// ============================================================================
// 彈窗 1：本地貼上 JSON 測試
// ============================================================================
function openJsonModal() {
  document.getElementById('jsonErrorBox').classList.add('hidden');
  document.getElementById('modalJsonTest').classList.remove('hidden');
}

function closeModal(modalId) {
  const el = document.getElementById(modalId);
  if (el) el.classList.add('hidden');
}

function handleStartLocalJsonTest() {
  const textarea = document.getElementById('textareaJsonInput');
  const errorBox = document.getElementById('jsonErrorBox');
  const rawText = (textarea.value || '').trim().replace(/^\uFEFF/, '');

  if (!rawText) {
    errorBox.textContent = '請先貼上題庫 JSON 內容，或點擊「填入標準格式範例」。';
    errorBox.classList.remove('hidden');
    return;
  }

  let parsed;
  try {
    parsed = JSON.parse(rawText);
  } catch (err) {
    errorBox.textContent = `JSON 語法解析失敗：${err.message}`;
    errorBox.classList.remove('hidden');
    return;
  }

  const result = validateAndNormalizePack(parsed, { title: '本地 JSON 測試卷' });
  if (!result.ok) {
    errorBox.textContent = `題庫欄位格式檢查未通過：\n• ${result.errors.join('\n• ')}`;
    errorBox.classList.remove('hidden');
    return;
  }

  errorBox.classList.add('hidden');
  const modeRadio = document.querySelector('input[name="jsonTestMode"]:checked');
  const mode = modeRadio ? modeRadio.value : 'instant';

  closeModal('modalJsonTest');
  startQuizSession(result.pack, mode, 'local-json');
}

// ============================================================================
// 彈窗 2：進度備份／匯出／匯入 與 GAS 網址設定
// ============================================================================
function openBackupModal() {
  const wrongCount = Object.keys(appState.store.wrongBook).length;
  const packCount = Object.keys(appState.store.packProgress).length;
  document.getElementById('backupStatsSummary').textContent =
    `目前本機已儲存 ${wrongCount} 題錯題、${packCount} 份題庫作答紀錄，累積作答 ${appState.store.stats.totalAnswered} 題。`;

  const feedback = document.getElementById('backupFeedback');
  feedback.classList.add('hidden');

  const customUrl = appState.store.settings.customGasUrl || '';
  document.getElementById('inputCustomGasUrl').value = customUrl || GAS_API_URL || '';

  const statusEl = document.getElementById('gasUrlCurrentStatus');
  const clearBtn = document.getElementById('btnClearCustomGasUrl');
  if (customUrl) {
    statusEl.textContent = '目前使用瀏覽器暫存的自訂 GAS 網址。';
    clearBtn.classList.remove('hidden');
  } else if (GAS_API_URL) {
    statusEl.textContent = '目前使用 app.js 設定的正式 GAS_API_URL。';
    clearBtn.classList.add('hidden');
  } else {
    statusEl.textContent = '目前尚未設定 GAS 網址（離線展示模式）。';
    clearBtn.classList.add('hidden');
  }

  document.getElementById('modalBackup').classList.remove('hidden');
}

function handleExportProgress() {
  const payload = {
    app: 'CAP_English_Practice',
    exportedAt: new Date().toISOString(),
    data: appState.store
  };
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const dateTag = new Date().toISOString().slice(0, 10);
  const a = document.createElement('a');
  a.href = url;
  a.download = `cap-english-progress-${dateTag}.json`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);

  const fb = document.getElementById('backupFeedback');
  fb.className = 'alert-info';
  fb.textContent = `已匯出進度備份檔：cap-english-progress-${dateTag}.json`;
  fb.classList.remove('hidden');
}

function handleImportProgressFile(file) {
  if (!file) return;
  const fb = document.getElementById('backupFeedback');

  const reader = new FileReader();
  reader.onload = () => {
    try {
      const parsed = JSON.parse(String(reader.result || '').replace(/^\uFEFF/, ''));
      const incoming = parsed && parsed.data && typeof parsed.data === 'object' ? parsed.data : parsed;

      if (!incoming || typeof incoming !== 'object' || (!incoming.wrongBook && !incoming.packProgress && !incoming.stats)) {
        throw new Error('檔案內容不是有效的會考英文進度備份檔。');
      }

      const strategyEl = document.querySelector('input[name="importStrategy"]:checked');
      const strategy = strategyEl ? strategyEl.value : 'merge';

      if (strategy === 'replace') {
        const fresh = createDefaultStore();
        fresh.wrongBook = incoming.wrongBook || {};
        fresh.packProgress = incoming.packProgress || {};
        fresh.stats = {
          totalAnswered: Number(incoming.stats && incoming.stats.totalAnswered) || 0,
          totalCorrect: Number(incoming.stats && incoming.stats.totalCorrect) || 0
        };
        if (incoming.settings) {
          fresh.settings = { ...fresh.settings, ...incoming.settings };
        }
        appState.store = fresh;
      } else {
        // 安全合併模式：合併錯題本、取較佳的題庫成績、累加或取較大統計值
        const mergedWrong = { ...appState.store.wrongBook };
        Object.keys(incoming.wrongBook || {}).forEach((uid) => {
          const inc = incoming.wrongBook[uid];
          const cur = mergedWrong[uid];
          if (!cur) {
            mergedWrong[uid] = inc;
          } else {
            mergedWrong[uid] = {
              ...cur,
              ...inc,
              wrongCount: Math.max(cur.wrongCount || 1, inc.wrongCount || 1),
              lastWrongAt: (inc.lastWrongAt || '') > (cur.lastWrongAt || '') ? inc.lastWrongAt : cur.lastWrongAt
            };
          }
        });
        appState.store.wrongBook = mergedWrong;

        const mergedProg = { ...appState.store.packProgress };
        Object.keys(incoming.packProgress || {}).forEach((pid) => {
          const inc = incoming.packProgress[pid];
          const cur = mergedProg[pid];
          if (!cur) {
            mergedProg[pid] = inc;
          } else {
            mergedProg[pid] = {
              ...cur,
              ...inc,
              attempts: Math.max(cur.attempts || 0, inc.attempts || 0),
              bestRate: Math.max(cur.bestRate || 0, inc.bestRate || 0)
            };
          }
        });
        appState.store.packProgress = mergedProg;

        appState.store.stats.totalAnswered = Math.max(
          appState.store.stats.totalAnswered,
          Number(incoming.stats && incoming.stats.totalAnswered) || 0
        );
        appState.store.stats.totalCorrect = Math.max(
          appState.store.stats.totalCorrect,
          Number(incoming.stats && incoming.stats.totalCorrect) || 0
        );
      }

      saveStore();
      renderHome();
      openBackupModal();

      fb.className = 'alert-info';
      fb.textContent = strategy === 'replace' ? '已完成完全覆蓋還原！' : '已成功合併匯入學習紀錄與錯題本！';
      fb.classList.remove('hidden');
      showToast('進度檔匯入成功！');
    } catch (err) {
      fb.className = 'alert-error';
      fb.textContent = `匯入失敗：${err.message}`;
      fb.classList.remove('hidden');
    }
  };
  reader.readAsText(file, 'UTF-8');
}

// ============================================================================
// 工具函式
// ============================================================================
function escapeHtml(str) {
  return String(str === null || str === undefined ? '' : str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function uniqueStrings(arr) {
  return Array.from(new Set((arr || []).map((x) => String(x).trim()).filter(Boolean)));
}

function formatDuration(totalSeconds) {
  const sec = Math.max(0, Number(totalSeconds) || 0);
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function formatShortDate(isoStr) {
  if (!isoStr) return '';
  const d = new Date(isoStr);
  if (Number.isNaN(d.getTime())) return '';
  return `${d.getFullYear()}/${String(d.getMonth() + 1).padStart(2, '0')}/${String(d.getDate()).padStart(2, '0')}`;
}

function showToast(message) {
  const container = document.getElementById('toastContainer');
  if (!container) return;
  const el = document.createElement('div');
  el.className = 'toast';
  el.textContent = message;
  container.appendChild(el);
  setTimeout(() => {
    el.remove();
  }, 2600);
}

// ============================================================================
// 全域事件初始化
// ============================================================================
function bindGlobalEvents() {
  // 品牌標題返回首頁
  document.getElementById('btnBrandHome').addEventListener('click', () => {
    if (!document.getElementById('viewQuiz').classList.contains('hidden')) {
      handleExitQuiz();
    } else {
      showView('viewHome');
      renderHome();
    }
  });

  // 頂部操作鈕
  document.getElementById('btnOpenJsonModal').addEventListener('click', openJsonModal);
  document.getElementById('btnOpenBackupModal').addEventListener('click', openBackupModal);
  document.getElementById('btnRefreshList').addEventListener('click', () => {
    loadPackList(true);
    showToast('已重新整理題庫清單');
  });

  // 統計卡點擊直達錯題本
  document.getElementById('btnJumpWrongBook').addEventListener('click', () => {
    appState.activeTab = 'wrongbook';
    renderHome();
  });

  // 測驗模式切換
  document.querySelectorAll('.mode-option').forEach((btn) => {
    btn.addEventListener('click', () => {
      appState.store.settings.defaultMode = btn.dataset.mode;
      saveStore();
      renderHome();
    });
  });

  // 首頁分類分頁切換
  document.querySelectorAll('.tab-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      appState.activeTab = btn.dataset.tab;
      renderCategoryTabs();
      renderHomeContent();
    });
  });

  // 錯題本題型篩選與清除標籤
  document.querySelectorAll('#wrongCategoryFilters .chip').forEach((btn) => {
    btn.addEventListener('click', () => {
      appState.wrongFilterCategory = btn.dataset.wrongCat;
      renderWrongBookPanel();
    });
  });

  document.getElementById('btnClearTagFilters').addEventListener('click', () => {
    appState.wrongSelectedTags.clear();
    renderWrongBookPanel();
  });

  document.getElementById('btnPracticeWrongInstant').addEventListener('click', () => {
    const entries = getFilteredWrongEntries();
    if (!entries.length) return;
    startQuizSession(buildWrongPracticePack(entries), 'instant', 'wrongbook');
  });

  document.getElementById('btnPracticeWrongExam').addEventListener('click', () => {
    const entries = getFilteredWrongEntries();
    if (!entries.length) return;
    startQuizSession(buildWrongPracticePack(entries), 'exam', 'wrongbook');
  });

  // 測驗畫面操作鈕
  document.getElementById('btnExitQuiz').addEventListener('click', handleExitQuiz);

  document.getElementById('btnPrevItem').addEventListener('click', () => {
    if (appState.quiz) goToItem(appState.quiz.currentIndex - 1);
  });

  document.getElementById('btnNextItem').addEventListener('click', () => {
    const q = appState.quiz;
    if (!q) return;
    const action = document.getElementById('btnNextItem').dataset.action;
    if (action === 'submit' || action === 'finish-instant') {
      submitExam(false);
    } else {
      goToItem(q.currentIndex + 1);
    }
  });

  document.getElementById('btnSubmitExam').addEventListener('click', () => submitExam(false));

  // 成績單畫面按鈕
  document.getElementById('btnRetryPack').addEventListener('click', () => {
    if (!appState.quiz) return;
    startQuizSession(appState.quiz.pack, appState.quiz.mode, appState.quiz.sourceType);
  });

  document.getElementById('btnRetryWrongOnly').addEventListener('click', retryWrongFromLastResult);

  document.getElementById('btnResultToWrongBook').addEventListener('click', () => {
    appState.activeTab = 'wrongbook';
    showView('viewHome');
    renderHome();
  });

  document.getElementById('btnResultToHome').addEventListener('click', () => {
    showView('viewHome');
    renderHome();
  });

  document.querySelectorAll('#resultReviewFilters .chip').forEach((btn) => {
    btn.addEventListener('click', () => {
      appState.resultReviewFilter = btn.dataset.reviewFilter;
      renderResultReviewList();
    });
  });

  // 彈窗關閉事件（點擊 X 或背景遮罩）
  document.querySelectorAll('[data-close-modal]').forEach((btn) => {
    btn.addEventListener('click', () => closeModal(btn.dataset.closeModal));
  });

  document.querySelectorAll('.modal-backdrop').forEach((backdrop) => {
    backdrop.addEventListener('click', (e) => {
      if (e.target === backdrop) closeModal(backdrop.id);
    });
  });

  // 本地 JSON 測試彈窗事件
  document.getElementById('btnFillSampleJson').addEventListener('click', () => {
    if (window.SAMPLE_JSON_TEMPLATE) {
      document.getElementById('textareaJsonInput').value = JSON.stringify(window.SAMPLE_JSON_TEMPLATE, null, 2);
      document.getElementById('jsonErrorBox').classList.add('hidden');
    }
  });

  document.getElementById('btnClearJsonInput').addEventListener('click', () => {
    document.getElementById('textareaJsonInput').value = '';
    document.getElementById('jsonErrorBox').classList.add('hidden');
  });

  document.getElementById('inputLocalJsonFile').addEventListener('change', (e) => {
    const file = e.target.files && e.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      document.getElementById('textareaJsonInput').value = String(reader.result || '');
      document.getElementById('jsonErrorBox').classList.add('hidden');
      showToast(`已載入檔案：${file.name}`);
    };
    reader.readAsText(file, 'UTF-8');
    e.target.value = '';
  });

  document.getElementById('btnStartJsonTest').addEventListener('click', handleStartLocalJsonTest);

  // 備份／設定彈窗事件
  document.getElementById('btnExportProgress').addEventListener('click', handleExportProgress);

  document.getElementById('inputImportProgress').addEventListener('change', (e) => {
    const file = e.target.files && e.target.files[0];
    if (file) handleImportProgressFile(file);
    e.target.value = '';
  });

  document.getElementById('btnSaveGasUrl').addEventListener('click', () => {
    const val = (document.getElementById('inputCustomGasUrl').value || '').trim();
    if (val && !/^https?:\/\//i.test(val)) {
      showToast('請輸入以 https:// 開頭的有效 GAS 網頁應用程式網址');
      return;
    }
    appState.store.settings.customGasUrl = val;
    saveStore();
    closeModal('modalBackup');
    loadPackList(true);
  });

  document.getElementById('btnClearCustomGasUrl').addEventListener('click', () => {
    appState.store.settings.customGasUrl = '';
    saveStore();
    closeModal('modalBackup');
    loadPackList(true);
    showToast('已清除自訂 GAS 網址');
  });

  document.getElementById('btnResetAllData').addEventListener('click', () => {
    const ok = window.confirm('確定要清除此瀏覽器內所有的錯題本與題庫作答進度嗎？此動作無法復原。');
    if (!ok) return;
    const keepGasUrl = appState.store.settings.customGasUrl;
    appState.store = createDefaultStore();
    appState.store.settings.customGasUrl = keepGasUrl;
    saveStore();
    closeModal('modalBackup');
    renderHome();
    showToast('已清除本機所有學習進度');
  });

  // 鍵盤快捷鍵（電腦版刷題加速：左右方向鍵切題、1-4 / A-D 選答案、Escape 關彈窗）
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      closeModal('modalJsonTest');
      closeModal('modalBackup');
      return;
    }

    const activeTag = document.activeElement && document.activeElement.tagName;
    if (activeTag === 'INPUT' || activeTag === 'TEXTAREA') return;
    if (!document.getElementById('modalJsonTest').classList.contains('hidden')) return;
    if (!document.getElementById('modalBackup').classList.contains('hidden')) return;
    if (document.getElementById('viewQuiz').classList.contains('hidden') || !appState.quiz) return;

    const q = appState.quiz;
    const item = q.pack.items[q.currentIndex];

    if (e.key === 'ArrowLeft') {
      goToItem(q.currentIndex - 1);
    } else if (e.key === 'ArrowRight') {
      goToItem(q.currentIndex + 1);
    } else if (item && item.type !== 'reading') {
      const upper = e.key.toUpperCase();
      let idx = -1;
      if (/^[1-6]$/.test(e.key)) {
        idx = Number(e.key) - 1;
      } else if (OPTION_LETTERS.includes(upper)) {
        idx = OPTION_LETTERS.indexOf(upper);
      }
      if (idx >= 0 && idx < item.options.length) {
        handleSelectAnswer(q.currentIndex, null, idx);
      }
    }
  });
}

function handleExitQuiz() {
  const q = appState.quiz;
  if (q && q.mode === 'exam' && !q.submitted && Object.keys(q.answers).length > 0) {
    const ok = window.confirm('目前仍在全卷模考進行中，離開將不會儲存本次未交卷的作答，確定要返回首頁嗎？');
    if (!ok) return;
  }
  stopQuizTimer();
  ttsEngine.stop(true);
  showView('viewHome');
  renderHome();
}

// ============================================================================
// 應用程式啟動入口
// ============================================================================
document.addEventListener('DOMContentLoaded', () => {
  ttsEngine.init();
  bindGlobalEvents();
  renderHome();
  loadPackList(false);
});
