// Bu bilgisayara özel ayarlar (localStorage'da saklanır) ve katmanlı filtre:
//   1) kişisel liste  2) katalog  3) akıllı kurallar (oyun klasörü)  4) belirsiz içerik (YouTube -> yapay zekâ)
//   5) tanınmayan -> çalışma sayılır ama not edilir

import { useEffect, useState } from 'react'
import type { Activity, ForegroundInfo, WindowInfo } from './types'
import { BROWSERS, DEFAULT_CATEGORIES, lookup, unknownKey, youtubeTitle, type Category } from './catalog'

export interface Settings {
  categories: Record<Category, boolean>  // hangi kategoriler geri saydırır
  blockList: string[]   // her zaman yasak: program adı ya da başlıkta geçen kelime
  allowList: string[]   // her zaman çalışma: program adı ya da başlıkta geçen kelime
  youtubeAI: boolean    // YouTube videolarını yapay zekâyla ders / eğlence diye ayır
  idleMinutes: number
  alarmEnabled: boolean
  alarmSound: 'siren' | 'beep' | 'bell'
  alarmVolume: number
  alarmRepeatMin: number
  notifyEnabled: boolean
}

export const DEFAULT_SETTINGS: Settings = {
  categories: DEFAULT_CATEGORIES,
  blockList: [],
  allowList: [],
  youtubeAI: true,
  idleMinutes: 10,
  alarmEnabled: true,
  alarmSound: 'siren',
  alarmVolume: 0.7,
  alarmRepeatMin: 2,
  notifyEnabled: true
}

const KEY = 'eksi.settings.v2'
const OLD_KEY = 'eksi.settings.v1'

export function loadSettings(): Settings {
  try {
    const raw = localStorage.getItem(KEY)
    if (raw) {
      const s = JSON.parse(raw)
      return { ...DEFAULT_SETTINGS, ...s, categories: { ...DEFAULT_CATEGORIES, ...(s.categories || {}) } }
    }
    // v1'den taşı: kullanıcının eklediği programlar kişisel yasak listesine geçsin
    const old = JSON.parse(localStorage.getItem(OLD_KEY) || 'null')
    if (old) {
      const migrated = { ...DEFAULT_SETTINGS }
      for (const k of ['idleMinutes', 'alarmEnabled', 'alarmSound', 'alarmVolume', 'alarmRepeatMin', 'notifyEnabled'] as const) {
        if (old[k] !== undefined) (migrated as Record<string, unknown>)[k] = old[k]
      }
      const added = (old.blockedApps || []).filter((a: string) => !lookup(a, '', ''))
      migrated.blockList = added
      return migrated
    }
  } catch { /* bozuk ayar: varsayılana dön */ }
  return DEFAULT_SETTINGS
}

export function useSettings(): [Settings, (s: Settings) => void] {
  const [s, setS] = useState<Settings>(loadSettings)
  useEffect(() => {
    try { localStorage.setItem(KEY, JSON.stringify(s)) } catch { /* depolama dolu */ }
  }, [s])
  return [s, setS]
}

export function parseList(text: string): string[] {
  return [...new Set(text.split(/[\n,]+/).map((s) => s.trim().toLowerCase().replace(/\.exe$/, '')).filter(Boolean))]
}

// ---------------------------------------------------------------------------
// Tek bir pencerenin değerlendirilmesi
// ---------------------------------------------------------------------------
export type WindowVerdict =
  | { kind: 'distract'; detail: string; label: string }
  | { kind: 'study'; label: string; known: boolean; unknown?: { key: string; label: string } }
  | { kind: 'youtube'; video: string }  // video adı; boşsa ana sayfa/akış

function listMatch(list: string[], w: WindowInfo): string | null {
  const app = w.app.toLowerCase()
  const title = w.title.toLowerCase()
  for (const item of list) {
    if (item === app) return w.app
    // kelimeler sadece tarayıcı başlıklarında aranır (ör. "kick" kelimesi bir PDF adında geçmesin)
    if (item.length >= 3 && BROWSERS.includes(app) && title.includes(item)) return item
  }
  return null
}

export function judgeWindow(w: WindowInfo, st: Settings): WindowVerdict {
  // 1) kişisel liste: önce izin, sonra yasak
  const allow = listMatch(st.allowList, w)
  if (allow) return { kind: 'study', label: allow, known: true }
  const block = listMatch(st.blockList, w)
  if (block) return { kind: 'distract', detail: block, label: block }

  // 2-3) katalog ve oyun klasörü kuralı
  const hit = lookup(w.app, w.path || '', w.title)
  if (hit?.kind === 'youtube') {
    if (!st.youtubeAI) return st.categories.video ? { kind: 'distract', detail: 'youtube', label: 'YouTube' } : { kind: 'study', label: 'YouTube', known: true }
    return { kind: 'youtube', video: youtubeTitle(w.title) }
  }
  if (hit?.kind === 'distract-category' && hit.category) {
    if (st.categories[hit.category]) return { kind: 'distract', detail: hit.label, label: hit.label }
    return { kind: 'study', label: hit.label, known: true } // kategori kapalıysa serbest
  }
  if (hit?.kind === 'productive') return { kind: 'study', label: hit.label, known: true }

  // 5) tanınmayan: çalışma say, ama haftalık listede göster
  return { kind: 'study', label: w.app, known: false, unknown: w.app ? unknownKey(w.app, w.title) : undefined }
}

// ---------------------------------------------------------------------------
// Bütün ekranın değerlendirilmesi
// ---------------------------------------------------------------------------
export interface Classified {
  activity: Activity
  detail: string | null        // sunucuya ve arkadaşlara giden kısa ayrıntı
  reason: string               // arayüzde gösterilen açıklama
  yt: boolean                  // çalışma bir YouTube ders videosundan mı
  youtube: string[]            // ekranda görünen ve karar bekleyen YouTube video adları
  unknown?: { key: string; label: string }  // öndeki pencere tanınmadıysa
  camera?: boolean             // çalışma kamerayla doğrulandı mı (yüz ekranda, telefon yok)
}

export type CameraAttention = 'focused' | 'away' | 'phone' | 'sleep' | 'absent'

/**
 * Kameranın kararını ekranın kararıyla birleştirir.
 *  - Kamerada telefon → ekranda ne açık olursa olsun geri sayar.
 *  - Masada değil / uyukluyor → çalışma durur (ekranda dikkat dağıtıcı açıksa o geçerli kalır).
 *  - Ekrana bakıyor ve çalışıyor → "kamerayla doğrulanmış" çalışma.
 *  - Başka yere bakıyor (away) → cezası yok: notlara/kitaba bakıyor olabilir.
 * Kamera kapalıysa (null) ekranın kararı aynen kalır.
 */
export function applyCamera(c: Classified, cam: CameraAttention | null): Classified {
  if (!cam) return c
  if (cam === 'phone') return { ...c, activity: 'distract', detail: 'Telefon', reason: 'Kamerada telefon görüldü', yt: false, camera: false }
  if (c.activity !== 'study') return c
  if (cam === 'absent') return { ...c, activity: 'idle', detail: null, reason: 'Masada değilsin (kamera)', yt: false, camera: false }
  if (cam === 'sleep') return { ...c, activity: 'idle', detail: null, reason: 'Gözlerin kapalı (kamera)', yt: false, camera: false }
  return { ...c, camera: cam === 'focused' }
}

export type YouTubeResolver = (video: string) => { state: 'study' | 'fun' | 'pending'; reason: string }

/**
 * Öndeki pencere, ekranda görünen diğer pencereler ve boşta kalma süresine bakarak karar verir.
 *  1) Ekran kilitliyse -> boşta
 *  2) Görünen herhangi bir pencere dikkat dağıtıcıysa (öndeki ya da parçalı ekranda yandaki) -> geri say
 *  3) YouTube videosu kontrol ediliyorsa (10 sn kuralı / yapay zekâ cevabı bekleniyor) -> kısa süre dur
 *  4) Klavye/fare uzun süredir kullanılmadıysa -> boşta (ders videosu oynuyorsa hariç)
 *  5) Diğer her durum -> çalışma
 * Eksi Saat'in kendi penceresi değerlendirilmez.
 */
export function classify(fg: ForegroundInfo, st: Settings, resolveYT: YouTubeResolver): Classified {
  const base = { yt: false, youtube: [] as string[] }
  if (fg.locked) return { ...base, activity: 'idle', detail: null, reason: 'Ekran kilitli' }

  const self = (fg.selfApp || '').toLowerCase()
  const isSelf = !!fg.app && fg.app.toLowerCase() === self
  const windows: (WindowInfo & { front: boolean })[] = []
  if (!isSelf && fg.app) windows.push({ app: fg.app, title: fg.title, path: fg.path, front: true })
  for (const w of fg.visible || []) if (w.app.toLowerCase() !== self) windows.push({ ...w, front: false })

  let pending: string | null = null
  let ytStudy: { video: string; front: boolean } | null = null
  let unknown: Classified['unknown']
  let frontLabel = isSelf ? 'Minus+' : fg.app || 'Çalışıyor'
  const youtube: string[] = []

  for (const w of windows) {
    const v = judgeWindow(w, st)
    if (v.kind === 'distract') {
      const where = w.front ? '' : 'Ekranda '
      return { ...base, activity: 'distract', detail: v.detail, reason: `${where}${v.label} açık` }
    }
    if (v.kind === 'youtube') {
      if (!v.video) return { ...base, activity: 'distract', detail: 'youtube', reason: `${w.front ? '' : 'Ekranda '}YouTube ana sayfası açık` }
      youtube.push(v.video)
      const r = resolveYT(v.video)
      if (r.state === 'fun') {
        // Yapay zekâ "eğlence" dediyse ya da kontrol edilemediyse (güvenli taraf: ders sayma) geri say
        const why = r.reason.startsWith('⚠️') ? `YouTube ${r.reason.replace('⚠️ ', '')}` : `YouTube: "${short(v.video)}" ders değil`
        return { ...base, youtube, activity: 'distract', detail: 'youtube', reason: why }
      }
      if (r.state === 'pending') pending = pending || r.reason
      if (r.state === 'study' && (!ytStudy || w.front)) ytStudy = { video: v.video, front: w.front }
    }
    if (v.kind === 'study' && w.front) {
      frontLabel = v.label
      if (!v.known) unknown = v.unknown
    }
  }

  if (pending) return { ...base, youtube, activity: 'idle', detail: null, reason: pending }

  const videoPlaying = !!ytStudy
  if (fg.idleSec >= st.idleMinutes * 60 && !videoPlaying) {
    return { ...base, youtube, activity: 'idle', detail: null, reason: `${st.idleMinutes} dk'dır klavye/fare kullanılmadı` }
  }
  if (ytStudy && (ytStudy.front || isSelf)) {
    return { yt: true, youtube, activity: 'study', detail: short(ytStudy.video, 100), reason: `🎬 Ders videosu: "${short(ytStudy.video)}"` }
  }
  return { ...base, youtube, activity: 'study', detail: null, reason: frontLabel, unknown }
}

function short(s: string, n = 40): string {
  return s.length > n ? s.slice(0, n - 1) + '…' : s
}
