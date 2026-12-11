// Eksi Saat — eklentinin her yerinde kullanılan ortak yardımcılar

export const DEFAULT_BLOCKLIST = [
  'tiktok.com', 'instagram.com', 'youtube.com', 'x.com', 'twitter.com',
  'facebook.com', 'reddit.com', 'twitch.tv', 'netflix.com', 'kick.com',
  '9gag.com', 'poki.com', 'crazygames.com', 'primevideo.com', 'disneyplus.com'
];

export const DEFAULT_SETTINGS = {
  blocklist: DEFAULT_BLOCKLIST,
  idleMinutes: 10,          // bu kadar dakika fare/klavye yoksa çalışma sayacı durur
  outsideChrome: 'study',   // Chrome dışındayken: 'study' (çalışma say) | 'pause' (durdur)
  username: '',
  groupCode: '',
  supabaseUrl: '',
  supabaseKey: '',
  shareSite: true,          // arkadaşlar hangi sitede vakit kaybettiğini görsün mü
  alarmEnabled: true,       // yasaklı siteye girince ses çal
  alarmSound: 'siren',      // 'siren' | 'beep' | 'bell'
  alarmVolume: 0.7,         // 0..1
  alarmRepeatMin: 2,        // yasaklı sitede kalınırsa kaç dakikada bir tekrar çalsın (0 = sadece girişte)
  notifyEnabled: true,      // Windows/macOS bildirimi de göster
  aiVideoCheck: true,       // YouTube videolarını ders/eğlence diye ayır
  studyChannels: []         // her zaman ders sayılan kanallar (kanal adı)
};

// YouTube'un kendi kategorileri: bunlar yapay zekâya sorulmadan karar verilir
export const STUDY_CATEGORIES = ['Education'];
export const FUN_CATEGORIES = ['Gaming', 'Music', 'Comedy', 'Sports', 'Film & Animation', 'Pets & Animals', 'Autos & Vehicles'];

/** YouTube izleme sayfasıysa video ID'sini döndürür. Shorts için {shorts:true}. Değilse null. */
export function youtubeVideo(url) {
  let u;
  try { u = new URL(url); } catch { return null; }
  const host = u.hostname.replace(/^www\.|^m\./, '');
  if (host === 'youtu.be') {
    const id = u.pathname.slice(1, 12);
    return /^[\w-]{11}$/.test(id) ? { id } : null;
  }
  if (host !== 'youtube.com') return null;
  if (u.pathname.startsWith('/shorts/')) return { shorts: true };
  let id = null;
  if (u.pathname === '/watch') id = u.searchParams.get('v');
  else if (u.pathname.startsWith('/live/') || u.pathname.startsWith('/embed/')) id = u.pathname.split('/')[2];
  return id && /^[\w-]{11}$/.test(id) ? { id } : null;
}

export const EMPTY_SESSION = {
  running: false,
  paused: false,
  startedAt: null,
  studyMs: 0,
  distractMs: 0,
  mode: 'off',      // 'study' | 'distract' | 'idle' | 'off'
  site: null,       // mode === 'distract' ise hangi yasaklı alan adı
  lastTick: null,
  lastAlarmAt: null,
  ytStudyMs: 0,     // çalışma süresinin YouTube ders videolarından gelen kısmı
  source: null,     // 'youtube' ise şu anki çalışma bir ders videosundan
  video: null       // { id, title, channel, verdict: 'study'|'fun'|'checking', reason, by }
};

// Bilgisayar uyku moduna girerse ya da Chrome kapanırsa aradaki boşluk sayılmasın
export const MAX_GAP_MS = 3 * 60 * 1000;

export function normalizeDomain(s) {
  s = String(s || '').trim().toLowerCase();
  if (!s) return '';
  s = s.replace(/^[a-z]+:\/\//, '').split('/')[0].split('?')[0];
  return s.replace(/^www\./, '');
}

/** URL yasaklı listedeyse eşleşen alan adını, değilse null döndürür. */
export function matchBlocked(url, blocklist) {
  let host;
  try {
    const u = new URL(url);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
    host = u.hostname.toLowerCase().replace(/^www\./, '');
  } catch {
    return null;
  }
  for (const d of blocklist) {
    if (d && (host === d || host.endsWith('.' + d))) return d;
  }
  return null;
}

/** Son kayıttan bu yana geçen süreyi de ekleyerek anlık toplamları hesaplar. */
export function liveTotals(s, now = Date.now()) {
  let study = s.studyMs || 0;
  let distract = s.distractMs || 0;
  let yt = s.ytStudyMs || 0;
  if (s.running && !s.paused && s.lastTick) {
    const dt = now - s.lastTick;
    if (dt > 0 && dt <= MAX_GAP_MS) {
      if (s.mode === 'study') { study += dt; if (s.source === 'youtube') yt += dt; }
      else if (s.mode === 'distract') distract += dt;
    }
  }
  return { study, distract, net: study - distract, yt };
}

/** 8130000 -> "+2:15:30", -2400000 -> "−0:40:00" */
export function fmt(ms, signed = true) {
  const total = Math.floor(Math.abs(ms) / 1000);
  const neg = ms < 0 && total > 0;
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const sec = total % 60;
  const str = `${h}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}`;
  if (!signed) return str;
  return (neg ? '−' : '+') + str;
}

/** Eklenti simgesinin üstündeki en fazla 4 karakterlik rozet yazısı */
export function badgeText(netMs) {
  const neg = netMs < 0;
  const mins = Math.floor(Math.abs(netMs) / 60000);
  if (mins < 60) return (neg ? '-' : '') + mins + 'm';
  const h = Math.floor(mins / 60);
  if (neg) return '-' + h + 'h';
  if (h < 10) return h + 'h' + String(mins % 60).padStart(2, '0');
  return h + 'h';
}

export function startOfToday(now = new Date()) {
  const d = new Date(now);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

export function supabaseHeaders(key) {
  const h = { apikey: key, 'Content-Type': 'application/json' };
  // Eski tip "anon" anahtarlar JWT'dir (eyJ... ile başlar); yeni "publishable" anahtarlar değildir.
  if (key.startsWith('eyJ')) h.Authorization = 'Bearer ' + key;
  return h;
}

export function syncEnabled(st) {
  return Boolean(st.supabaseUrl && st.supabaseKey && st.username && st.groupCode);
}
