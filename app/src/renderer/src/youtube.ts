// YouTube videosu ders mi eğlence mi?
//
// Maliyeti en aza indirmek için sıra:
//   1) Bu bilgisayardaki önbellek (aynı video adına bir daha sorulmaz)
//   2) 10 saniye kuralı: video 10 sn'den kısa süre ekrandaysa (videolar arasında gezinme) hiç sorulmaz
//   3) Sunucudaki "classify" fonksiyonu: ortak önbellek (başka bir kullanıcı sorduysa yapay zekâya gitmez)
//      ve kullanıcı başına günlük limit, en son Gemini
// Karar beklenirken sayaç durur (ileri de geri de saymaz); böylece hızlıca video değiştirerek
// hile yapmak da, haksız yere ceza yemek de olmaz.

import { supabase, errText } from './supabase'
import type { YouTubeResolver } from './settings'

const DWELL_MS = 10_000
const RETRY_AFTER_MS = 5 * 60_000      // kalıcı hata (fonksiyon yok, günlük limit...) sonrası
const BUSY_RETRY_MS = 30_000           // geçici hata (yapay zekâ yoğun, internet koptu) sonrası
const MAX_BUSY_TRIES = 3               // geçici hata bu kadar tekrarlarsa kalıcı say
const CACHE_KEY = 'eksi.yt.verdicts.v1'
const MAX_CACHE = 2000

interface Verdict { verdict: 'study' | 'fun'; reason: string; at: number; by: 'ai' | 'manual' }

let cache: Record<string, Verdict> = {}
try { cache = JSON.parse(localStorage.getItem(CACHE_KEY) || '{}') } catch { cache = {} }

const firstSeen = new Map<string, number>()        // video adı -> ekranda ilk görüldüğü an
const inflight = new Set<string>()
interface Failure { at: number; msg: string; transient: boolean; count: number }
const failures = new Map<string, Failure>()
let onChange: () => void = () => {}

function norm(title: string): string {
  return title.toLowerCase().replace(/\s+/g, ' ').trim()
}

function save(): void {
  const keys = Object.keys(cache)
  if (keys.length > MAX_CACHE) {
    keys.sort((a, b) => cache[a].at - cache[b].at).slice(0, keys.length - MAX_CACHE).forEach((k) => delete cache[k])
  }
  try { localStorage.setItem(CACHE_KEY, JSON.stringify(cache)) } catch { /* dolu */ }
}

async function ask(title: string): Promise<void> {
  const k = norm(title)
  inflight.add(k)
  try {
    const { data, error } = await supabase.functions.invoke('classify', { body: { title } })
    if (error) throw await functionError(error)
    if (!data || data.error) throw new Error(data?.error || 'Boş cevap')
    cache[k] = { verdict: data.verdict === 'study' ? 'study' : 'fun', reason: data.reason || '', at: Date.now(), by: 'ai' }
    failures.delete(k)
    save()
  } catch (e) {
    const fe = e instanceof FnError ? e : new FnError(errText(e), /internet|fetch|network/i.test(errText(e)))
    const prev = failures.get(k)
    const count = fe.transient && prev?.transient ? prev.count + 1 : 1
    failures.set(k, { at: Date.now(), msg: fe.message, transient: fe.transient && count < MAX_BUSY_TRIES, count })
  } finally {
    inflight.delete(k)
    onChange()
  }
}

class FnError extends Error {
  constructor(msg: string, public transient: boolean) { super(msg) }
}

// Supabase'in genel "non-2xx status code" mesajı yerine sunucunun gerçek cevabını çıkar.
// Geçici hatalar (sunucu yoğun, internet yok) ile kalıcı hataları ayırır.
async function functionError(error: unknown): Promise<FnError> {
  return new FnError(...(await describe(error)))
}

async function describe(error: unknown): Promise<[string, boolean]> {
  const ctx = (error as { context?: Response })?.context
  if (ctx && typeof ctx.status === 'number') {
    let body = ''
    try { const j = await ctx.clone().json(); body = j?.error || j?.message || j?.msg || '' } catch {
      try { body = (await ctx.text()).slice(0, 120) } catch { /* boş */ }
    }
    if (ctx.status === 404) return [`"classify" fonksiyonu bulunamadı (Supabase'de tam bu adla yüklü mü?)`, false]
    if (ctx.status === 401) return [`yetki hatası 401${body ? ': ' + body : ''} (fonksiyonun JWT ayarına bak)`, false]
    if (ctx.status === 429 && /limit/i.test(body)) return [body, false] // günlük yapay zekâ limiti doldu
    if ([429, 500, 502, 503, 504].includes(ctx.status)) {
      // Eski sunucu sürümü Gemini'nin ham JSON hatasını döndürebilir; kısalt
      const busy = /503|UNAVAILABLE|high demand|yoğun/i.test(body)
      return [busy ? 'yapay zekâ şu an yoğun' : `sunucu ${ctx.status}${body ? ': ' + body.slice(0, 80) : ''}`, true]
    }
    return [`sunucu ${ctx.status}${body ? ': ' + body.slice(0, 80) : ''}`, false]
  }
  const m = errText(error)
  return [m, /internet|fetch|network/i.test(m)]
}

export const resolveYouTube: YouTubeResolver = (title) => {
  const k = norm(title)
  const c = cache[k]
  if (c) return { state: c.verdict, reason: c.reason }

  const f = failures.get(k)
  if (f && f.transient) {
    // Geçici sorun (yapay zekâ yoğun, internet yok): seni cezalandırma, sayacı durdur ve birazdan tekrar dene
    if (Date.now() - f.at < BUSY_RETRY_MS) {
      return { state: 'pending', reason: `⏳ ${f.msg}: ${Math.ceil((BUSY_RETRY_MS - (Date.now() - f.at)) / 1000)} sn sonra tekrar denenecek (sayaç duruyor)` }
    }
    if (!inflight.has(k)) void ask(title)
    return { state: 'pending', reason: '🔍 YouTube videosu tekrar kontrol ediliyor…' }
  }
  if (f && Date.now() - f.at < RETRY_AFTER_MS) {
    // Kalıcı sorun: güvenli taraf, ders sayma
    return { state: 'fun', reason: `⚠️ kontrol edilemedi: ${f.msg}` }
  }

  if (!firstSeen.has(k)) firstSeen.set(k, Date.now())
  const waited = Date.now() - (firstSeen.get(k) || Date.now())
  if (waited < DWELL_MS) {
    return { state: 'pending', reason: `🔍 YouTube videosu: ${Math.ceil((DWELL_MS - waited) / 1000)} sn sonra kontrol edilecek` }
  }
  if (!inflight.has(k)) void ask(title)
  return { state: 'pending', reason: '🔍 YouTube videosu kontrol ediliyor: ders mi?' }
}

/** Ekrandan kaybolan videoların sayaçlarını sıfırla (geri gelince 10 sn yeniden başlasın) */
export function forgetExcept(visibleTitles: string[]): void {
  const keep = new Set(visibleTitles.map(norm))
  for (const k of firstSeen.keys()) if (!keep.has(k)) firstSeen.delete(k)
}

/** Kullanıcının "yanlış karar" düzeltmesi */
export function overrideVideo(title: string, verdict: 'study' | 'fun'): void {
  cache[norm(title)] = { verdict, reason: 'Elle düzeltildi', at: Date.now(), by: 'manual' }
  failures.delete(norm(title))
  save()
  onChange()
}

export function videoVerdict(title: string): Verdict | null {
  return cache[norm(title)] || null
}

/** Son kontrol başarısız olduysa hata mesajı (5 dk sonra tekrar denenir) */
export function videoFailure(title: string): { msg: string; transient: boolean } | null {
  const f = failures.get(norm(title))
  return f && Date.now() - f.at < RETRY_AFTER_MS ? { msg: f.msg, transient: f.transient } : null
}

export function clearVideoCache(): void {
  cache = {}
  failures.clear()
  save()
}

export function setOnChange(fn: () => void): void { onChange = fn }
