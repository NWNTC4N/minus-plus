// Eksi Saat — arka plan (service worker)
// Mantık: her olayda (sekme değişti, pencere odağı değişti, boşta kalındı, 30 sn'lik alarm)
// geçen süreyi önceki moda (çalışma / kayıp) yazar, sonra yeni modu belirler.
// Böylece Chrome service worker'ı uyutsa bile süre kaybolmaz.
//
// Modlar: study (ileri sayar) · distract (geri sayar) · idle (durur)
//         checking (YouTube videosu yapay zekâya soruluyor, birkaç saniye durur)

import {
  DEFAULT_SETTINGS, EMPTY_SESSION, MAX_GAP_MS, STUDY_CATEGORIES, FUN_CATEGORIES,
  matchBlocked, youtubeVideo, liveTotals, badgeText, fmt, supabaseHeaders, syncEnabled
} from './lib.js';

// ---------- depolama ----------
async function load() {
  const r = await chrome.storage.local.get(['settings', 'session', 'history', 'syncStatus']);
  return {
    settings: { ...DEFAULT_SETTINGS, ...(r.settings || {}) },
    session: { ...EMPTY_SESSION, ...(r.session || {}) },
    history: r.history || [],
    syncStatus: r.syncStatus || null
  };
}

// Aynı anda gelen olaylar birbirinin kaydını ezmesin diye işleri sıraya koyuyoruz
let queue = Promise.resolve();
function serial(fn) {
  const p = queue.then(fn, fn);
  queue = p.catch(() => {});
  return p;
}
const schedule = () => serial(tick);

// =====================================================================
// YouTube videoları: ders mi eğlence mi?
// =====================================================================
// Karar sırası: 1) kullanıcının düzeltmesi / önbellek  2) ders kanalları listesi
// 3) YouTube'un kendi kategorisi  4) yapay zekâ (Supabase fonksiyonu -> Gemini)

async function getVerdicts() {
  const { verdicts } = await chrome.storage.local.get('verdicts');
  return verdicts || {};
}

async function saveVerdict(id, v) {
  const verdicts = await getVerdicts();
  verdicts[id] = { ...v, at: Date.now() };
  const ids = Object.keys(verdicts);
  if (ids.length > 1000) { // en eski kararları at
    ids.sort((a, b) => verdicts[a].at - verdicts[b].at).slice(0, ids.length - 1000).forEach((k) => delete verdicts[k]);
  }
  await chrome.storage.local.set({ verdicts });
}

const inflight = new Map();  // videoId -> devam eden sınıflandırma
const failures = new Map();  // videoId -> { at, reason } (5 dk sonra tekrar denenir)

function cleanTitle(t) {
  return String(t || '').replace(/^\(\d+\)\s*/, '').replace(/\s*-\s*YouTube$/, '').trim();
}

function withTimeout(p, ms) {
  return Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error('Zaman aşımı')), ms))]);
}

// Sayfadaki YouTube oynatıcısından videonun başlık, kanal, kategori, açıklama bilgisini okur
async function readVideoInfo(tabId, videoId) {
  for (let i = 0; i < 5; i++) {
    try {
      const [res] = await chrome.scripting.executeScript({
        target: { tabId },
        world: 'MAIN',
        func: () => {
          try {
            const p = document.getElementById('movie_player');
            const r = (p && typeof p.getPlayerResponse === 'function' && p.getPlayerResponse()) || window.ytInitialPlayerResponse;
            if (!r || !r.videoDetails) return null;
            const vd = r.videoDetails;
            const mf = (r.microformat && r.microformat.playerMicroformatRenderer) || {};
            return {
              videoId: vd.videoId, title: vd.title || '', channel: vd.author || '', channelId: vd.channelId || '',
              description: String(vd.shortDescription || '').slice(0, 1200),
              keywords: (vd.keywords || []).slice(0, 15), category: mf.category || ''
            };
          } catch (e) { return null; }
        }
      });
      const info = res && res.result;
      if (info && info.videoId === videoId) return info;
    } catch { /* sekme kapandı ya da henüz yüklenmedi */ }
    await new Promise((r) => setTimeout(r, 1000)); // YouTube sayfa içi geçişte bilgi geç güncellenebilir
  }
  return null;
}

async function classify(tabId, videoId, tabTitle, settings) {
  const info = (await readVideoInfo(tabId, videoId)) ||
    { title: cleanTitle(tabTitle), channel: '', category: '', description: '', keywords: [] };
  const base = { title: info.title, channel: info.channel };

  const ch = info.channel.toLowerCase();
  if (ch && settings.studyChannels.some((c) => c.toLowerCase() === ch)) {
    return { ...base, verdict: 'study', reason: 'Ders kanalları listende', by: 'list' };
  }
  if (STUDY_CATEGORIES.includes(info.category)) {
    return { ...base, verdict: 'study', reason: 'YouTube kategorisi: Eğitim', by: 'category' };
  }
  if (FUN_CATEGORIES.includes(info.category)) {
    return { ...base, verdict: 'fun', reason: `YouTube kategorisi: ${info.category}`, by: 'category' };
  }
  if (!settings.supabaseUrl || !settings.supabaseKey) {
    throw new Error('Yapay zekâ bağlı değil (Ayarlar → Supabase)');
  }
  if (!info.title) throw new Error('Video bilgisi okunamadı');

  const res = await fetch(settings.supabaseUrl.replace(/\/+$/, '') + '/functions/v1/classify-video', {
    method: 'POST',
    headers: supabaseHeaders(settings.supabaseKey),
    body: JSON.stringify({ videoId, ...info })
  });
  const out = await res.json().catch(() => ({}));
  if (!res.ok || out.error) throw new Error(out.error || `Fonksiyon hatası ${res.status}`);
  return { ...base, verdict: out.verdict === 'study' ? 'study' : 'fun', reason: out.reason || '', by: 'ai' };
}

function startClassify(tab, videoId, settings) {
  if (inflight.has(videoId)) return;
  const p = withTimeout(classify(tab.id, videoId, tab.title, settings), 25000)
    .then((v) => { failures.delete(videoId); return saveVerdict(videoId, v); })
    .catch((e) => { failures.set(videoId, { at: Date.now(), reason: String(e.message || e) }); })
    .finally(() => { inflight.delete(videoId); schedule(); });
  inflight.set(videoId, p);
}

// Bir sekmenin durumunu değerlendirir
function evalTab(tab, settings, verdicts) {
  if (!tab || !tab.url) return { kind: 'none' };
  const site = matchBlocked(tab.url, settings.blocklist);
  if (!site) return { kind: 'none' };

  const yv = settings.aiVideoCheck ? youtubeVideo(tab.url) : null;
  if (!yv || yv.shorts) return { kind: 'distract', site }; // Shorts her zaman eğlence

  const v = verdicts[yv.id];
  if (v) {
    const video = { id: yv.id, title: v.title || cleanTitle(tab.title), channel: v.channel || '', verdict: v.verdict, reason: v.reason, by: v.by };
    return v.verdict === 'study' ? { kind: 'study-video', video } : { kind: 'distract', site, video };
  }
  const f = failures.get(yv.id);
  if (f && Date.now() - f.at < 5 * 60000) {
    return { kind: 'distract', site, video: { id: yv.id, title: cleanTitle(tab.title), verdict: 'fun', reason: 'Kontrol edilemedi: ' + f.reason, by: 'error' } };
  }
  startClassify(tab, yv.id, settings);
  return { kind: 'checking', site, video: { id: yv.id, title: cleanTitle(tab.title), verdict: 'checking', reason: '', by: null } };
}

// ---------- kullanıcı şu an ne yapıyor? ----------
async function detectMode(settings) {
  const res = (mode, extra = {}) => ({ mode, site: null, source: null, video: null, ...extra });
  const verdicts = await getVerdicts();
  const idle = await chrome.idle.queryState(Math.max(15, Math.round(settings.idleMinutes * 60)));
  if (idle === 'locked') return res('idle');

  // 1) Arka planda sesi açık yasaklı bir sekme varsa (ör. başka sekmedeyken YouTube çalıyor)
  const audible = await chrome.tabs.query({ audible: true });
  for (const t of audible) {
    if (t.mutedInfo && t.mutedInfo.muted) continue;
    const st = evalTab(t, settings, verdicts);
    if (st.kind === 'distract') return res('distract', { site: st.site, video: st.video || null });
  }

  // 2) En son kullanılan Chrome penceresinin aktif sekmesi.
  // Pencerenin "odakta" olmasını şart koşmuyoruz: eklenti popup'ı açılınca, video izlerken
  // ya da Windows odağı başka yere verince Chrome "odakta değil" görünebiliyor.
  // Simge durumuna küçültülmüş pencere ise görünmediği için sayılmaz.
  let win = null;
  try { win = await chrome.windows.getLastFocused({ windowTypes: ['normal'] }); } catch { win = null; }

  let st = { kind: 'none' };
  let tab = null;
  if (win && win.state !== 'minimized') {
    [tab] = await chrome.tabs.query({ active: true, windowId: win.id });
    st = evalTab(tab, settings, verdicts);
  }

  // Yasaklı sitede video izlemek klavyeye dokunmadan da olur: boşta olsan bile geri sayar.
  if (st.kind === 'distract') return res('distract', { site: st.site, video: st.video || null });
  if (st.kind === 'checking') return res('checking', { site: st.site, video: st.video });
  if (st.kind === 'study-video') {
    // Ders videosu oynuyorsa klavyeye dokunmasan da çalışma sayılır; durdurulmuşsa ve boştaysan saymaz
    if (idle === 'idle' && !(tab && tab.audible)) return res('idle', { video: st.video });
    return res('study', { source: 'youtube', video: st.video });
  }
  if (idle === 'idle') return res('idle');
  if (!win || !win.focused) {
    // Chrome dışındaki bir uygulamadasın (Word, PDF okuyucu, IDE...). Eklenti bunu göremez.
    return settings.outsideChrome === 'pause' ? res('idle') : res('study');
  }
  return res('study');
}

function accumulate(session, now) {
  if (session.running && !session.paused && session.lastTick) {
    const dt = now - session.lastTick;
    if (dt > 0 && dt <= MAX_GAP_MS) {
      if (session.mode === 'study') {
        session.studyMs += dt;
        if (session.source === 'youtube') session.ytStudyMs += dt;
      } else if (session.mode === 'distract') session.distractMs += dt;
    }
  }
  session.lastTick = now;
}

function applyDetection(session, d) {
  session.mode = d.mode;
  session.site = d.site;
  session.source = d.source;
  session.video = d.video;
}

async function tick() {
  const { settings, session } = await load();
  if (session.running && !session.paused) {
    const now = Date.now();
    accumulate(session, now);
    const d = await detectMode(settings);
    const prev = { mode: session.mode, site: session.site };
    const changed = d.mode !== session.mode || d.site !== session.site ||
      (d.video && d.video.id) !== (session.video && session.video.id);
    applyDetection(session, d);
    checkAlarm(settings, session, prev, now);
    await chrome.storage.local.set({ session });
    maybeSync(settings, session, changed);
  }
  updateBadge(session);
  return session;
}

// ---------- alarm ----------
// Yasaklı siteye girildiği anda (ya da başka bir yasaklı siteye geçildiğinde) çalar;
// sitede kalınırsa alarmRepeatMin dakikada bir tekrarlar.
// YouTube'da video önce "kontrol ediliyor" olur; eğlence çıkarsa alarm o an çalar.
function checkAlarm(settings, session, prev, now) {
  if (session.mode !== 'distract') return;
  const entered = prev.mode !== 'distract' || prev.site !== session.site;
  const repeatMs = settings.alarmRepeatMin * 60000;
  const repeatDue = repeatMs > 0 && session.lastAlarmAt && now - session.lastAlarmAt >= repeatMs;
  if (!entered && !repeatDue) return;
  session.lastAlarmAt = now;
  fireAlarm(settings, session).catch(() => {});
}

async function fireAlarm(settings, session) {
  if (settings.notifyEnabled) {
    const { net } = liveTotals(session);
    const what = session.video && session.video.title ? `"${session.video.title.slice(0, 60)}" ders sayılmadı. ` : '';
    chrome.notifications.create('eksi-saat-alarm', {
      type: 'basic',
      iconUrl: 'icons/icon128.png',
      title: `📱 ${session.site} açık: sayaç geri sayıyor!`,
      message: `${what}Şu anki net süren: ${fmt(net)}. Derse dön!`,
      priority: 2
    });
  }
  if (settings.alarmEnabled) await playSound(settings.alarmSound, settings.alarmVolume);
}

let creatingOffscreen = null;
async function ensureOffscreen() {
  const url = chrome.runtime.getURL('offscreen.html');
  const existing = await chrome.runtime.getContexts({ contextTypes: ['OFFSCREEN_DOCUMENT'], documentUrls: [url] });
  if (existing.length) return;
  if (!creatingOffscreen) {
    creatingOffscreen = chrome.offscreen.createDocument({
      url: 'offscreen.html',
      reasons: ['AUDIO_PLAYBACK'],
      justification: 'Yasaklı siteye girildiğinde alarm sesi çalmak için'
    }).finally(() => { creatingOffscreen = null; });
  }
  await creatingOffscreen;
}

async function playSound(sound, volume) {
  await ensureOffscreen();
  const msg = { target: 'offscreen', type: 'play', sound, volume };
  try {
    await chrome.runtime.sendMessage(msg);
  } catch {
    // sayfa yeni açıldıysa dinleyici bir an geç hazır olabilir: bir kez daha dene
    await new Promise((r) => setTimeout(r, 150));
    await chrome.runtime.sendMessage(msg).catch(() => {});
  }
}

// ---------- rozet ----------
function updateBadge(s) {
  if (!s.running) {
    chrome.action.setBadgeText({ text: '' });
    chrome.action.setTitle({ title: 'Eksi Saat — oturum yok' });
    return;
  }
  const { net } = liveTotals(s);
  let color = net >= 0 ? '#16a34a' : '#d97706';
  if (s.paused || s.mode === 'idle') color = '#6b7280';
  if (s.mode === 'checking' && !s.paused) color = '#3b82f6';
  if (s.mode === 'distract' && !s.paused) color = '#dc2626';
  chrome.action.setBadgeText({ text: s.paused ? '||' : s.mode === 'checking' ? '?' : badgeText(net) });
  chrome.action.setBadgeBackgroundColor({ color });
  const title = s.paused ? 'Mola' : s.mode === 'distract' ? `${s.site} — geri sayıyor` :
    s.mode === 'checking' ? 'YouTube videosu kontrol ediliyor' :
    s.mode === 'idle' ? 'Boşta — sayaç durdu' :
    s.source === 'youtube' ? 'Ders videosu — ileri sayıyor' : 'Çalışıyorsun — ileri sayıyor';
  chrome.action.setTitle({ title: 'Eksi Saat — ' + title });
}

// ---------- Supabase senkronu ----------
let lastSyncAt = 0;

function maybeSync(settings, session, force) {
  if (!syncEnabled(settings)) return;
  if (!force && Date.now() - lastSyncAt < 25000) return;
  lastSyncAt = Date.now();
  pushLive(settings, session).catch(() => {});
}

async function sb(settings, path, init) {
  const url = settings.supabaseUrl.replace(/\/+$/, '') + '/rest/v1/' + path;
  try {
    const res = await fetch(url, {
      ...init,
      headers: { ...supabaseHeaders(settings.supabaseKey), ...(init.headers || {}) }
    });
    if (!res.ok) {
      const text = await res.text();
      await chrome.storage.local.set({ syncStatus: { ok: false, at: Date.now(), msg: `${res.status}: ${text.slice(0, 200)}` } });
      return false;
    }
    await chrome.storage.local.set({ syncStatus: { ok: true, at: Date.now() } });
    return true;
  } catch (e) {
    await chrome.storage.local.set({ syncStatus: { ok: false, at: Date.now(), msg: String(e.message || e) } });
    return false;
  }
}

function liveRow(settings, session) {
  const t = liveTotals(session);
  let mode = !session.running ? 'off' : session.paused ? 'paused' : session.mode;
  if (mode === 'checking') mode = 'idle'; // tabloda "kontrol" birkaç saniyelik bir ara durum
  const study = Math.round(t.study);
  const distract = Math.round(t.distract);
  const ytVideo = mode === 'study' && session.source === 'youtube' && session.video;
  return {
    group_code: settings.groupCode,
    username: settings.username,
    mode,
    study_ms: study,
    distract_ms: distract,
    net_ms: study - distract,
    yt_study_ms: Math.min(study, Math.round(t.yt)),
    site: settings.shareSite && mode === 'distract' ? session.site : null,
    video_title: settings.shareSite && ytVideo ? String(session.video.title || '').slice(0, 120) : null,
    session_started_at: session.startedAt ? new Date(session.startedAt).toISOString() : null,
    updated_at: new Date().toISOString()
  };
}

function pushLive(settings, session) {
  return sb(settings, 'live_status?on_conflict=group_code,username', {
    method: 'POST',
    headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
    body: JSON.stringify(liveRow(settings, session))
  });
}

function pushLog(settings, entry) {
  return sb(settings, 'session_log', {
    method: 'POST',
    headers: { Prefer: 'return=minimal' },
    body: JSON.stringify({
      group_code: settings.groupCode,
      username: settings.username,
      started_at: new Date(entry.startedAt).toISOString(),
      ended_at: new Date(entry.endedAt).toISOString(),
      study_ms: entry.studyMs,
      distract_ms: entry.distractMs,
      net_ms: entry.studyMs - entry.distractMs,
      yt_study_ms: Math.min(entry.studyMs, entry.ytStudyMs || 0)
    })
  });
}

// ---------- popup'tan / ayarlardan gelen komutlar ----------
async function handle(msg) {
  const now = Date.now();
  if (msg.type === 'get') {
    await tick();
    return load();
  }

  if (msg.type === 'testAlarm') {
    // Ayarlar sayfasındaki "Sesi dene" butonu: formdaki (henüz kaydedilmemiş) değerlerle çalar
    await playSound(msg.sound, msg.volume);
    return { ok: true };
  }

  if (msg.type === 'overrideVideo' && msg.id) {
    // Popup'taki "Yanlış karar" butonu: bu video için kararı tersine çevirir
    const verdicts = await getVerdicts();
    const old = verdicts[msg.id] || {};
    await saveVerdict(msg.id, {
      title: old.title || msg.title || '', channel: old.channel || '',
      verdict: msg.verdict === 'study' ? 'study' : 'fun', reason: 'Elle düzeltildi', by: 'manual'
    });
    failures.delete(msg.id);
    await tick();
    return load();
  }

  if (msg.type === 'clearVerdicts') {
    await chrome.storage.local.set({ verdicts: {} });
    failures.clear();
    return { ok: true };
  }

  const { settings, session, history } = await load();

  if (msg.type === 'start' && !session.running) {
    const s = { ...EMPTY_SESSION, running: true, startedAt: now, lastTick: now };
    applyDetection(s, await detectMode(settings));
    checkAlarm(settings, s, { mode: 'off', site: null }, now);
    await chrome.storage.local.set({ session: s });
    updateBadge(s);
    maybeSync(settings, s, true);
  }

  if (msg.type === 'pause' && session.running && !session.paused) {
    accumulate(session, now);
    session.paused = true;
    await chrome.storage.local.set({ session });
    updateBadge(session);
    maybeSync(settings, session, true);
  }

  if (msg.type === 'resume' && session.running && session.paused) {
    session.paused = false;
    session.lastTick = now;
    applyDetection(session, await detectMode(settings));
    checkAlarm(settings, session, { mode: 'paused', site: null }, now);
    await chrome.storage.local.set({ session });
    updateBadge(session);
    maybeSync(settings, session, true);
  }

  if (msg.type === 'stop' && session.running) {
    accumulate(session, now);
    const entry = {
      startedAt: session.startedAt,
      endedAt: now,
      studyMs: Math.round(session.studyMs),
      distractMs: Math.round(session.distractMs),
      ytStudyMs: Math.round(session.ytStudyMs || 0)
    };
    const newHistory = [entry, ...history].slice(0, 200);
    const cleared = { ...EMPTY_SESSION };
    await chrome.storage.local.set({ session: cleared, history: newHistory });
    updateBadge(cleared);
    if (syncEnabled(settings)) {
      pushLog(settings, entry).catch(() => {});
      pushLive(settings, cleared).catch(() => {});
    }
  }

  return load();
}

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg && msg.target === 'offscreen') return false; // ses sayfasına giden mesajlar bizim değil
  serial(() => handle(msg)).then(sendResponse, (e) => sendResponse({ error: String(e) }));
  return true; // cevap asenkron gelecek
});

// ---------- olaylar ----------
chrome.tabs.onActivated.addListener(schedule);
chrome.tabs.onUpdated.addListener((_id, info, tab) => {
  if ((tab.active && (info.url || info.title)) || info.audible !== undefined || info.mutedInfo) schedule();
});
chrome.tabs.onRemoved.addListener(schedule);
chrome.windows.onRemoved.addListener(schedule);
chrome.windows.onFocusChanged.addListener(schedule);
chrome.idle.onStateChanged.addListener(schedule);
chrome.alarms.onAlarm.addListener((a) => { if (a.name === 'tick') schedule(); });

chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== 'local' || !changes.settings) return;
  const st = { ...DEFAULT_SETTINGS, ...(changes.settings.newValue || {}) };
  chrome.idle.setDetectionInterval(Math.max(15, Math.round(st.idleMinutes * 60)));
  lastSyncAt = 0;
  failures.clear(); // ayar değiştiyse (ör. Supabase bağlandı) başarısız videoları tekrar dene
  schedule();
});

async function init() {
  const { settings } = await load();
  await chrome.storage.local.set({ settings }); // varsayılanları ilk kurulumda yaz
  chrome.idle.setDetectionInterval(Math.max(15, Math.round(settings.idleMinutes * 60)));
  const existing = await chrome.alarms.get('tick');
  if (!existing) chrome.alarms.create('tick', { periodInMinutes: 0.5 });
  schedule();
}

chrome.runtime.onInstalled.addListener(init);
chrome.runtime.onStartup.addListener(init);
