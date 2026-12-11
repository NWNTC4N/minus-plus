import type { SessionRow } from './types'

export const MAX_GAP_MS = 180_000 // sunucudaki kuralın aynısı: 3 dk'dan uzun boşluk sayılmaz

/** 8130000 -> "+2:15:30", -2400000 -> "−0:40:00" */
export function fmt(ms: number, signed = true): string {
  const total = Math.floor(Math.abs(ms) / 1000)
  const neg = ms < 0 && total > 0
  const h = Math.floor(total / 3600)
  const m = Math.floor((total % 3600) / 60)
  const s = total % 60
  const str = `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
  return signed ? (neg ? '−' : '+') + str : str
}

/** Kısa gösterim: "1sa 05dk", "12dk" */
export function short(ms: number): string {
  const mins = Math.floor(Math.abs(ms) / 60000)
  const sign = ms < 0 && mins > 0 ? '−' : ''
  if (mins < 60) return `${sign}${mins}dk`
  return `${sign}${Math.floor(mins / 60)}sa ${String(mins % 60).padStart(2, '0')}dk`
}

/**
 * Sunucudan gelen oturum satırından anlık toplamları hesaplar.
 * offsetMs: bilgisayar saati ile sunucu saati arasındaki fark (Date.now() - sunucu zamanı).
 */
export function liveTotals(s: SessionRow, offsetMs: number, now = Date.now()) {
  let study = Number(s.study_ms)
  let distract = Number(s.distract_ms)
  let yt = Number(s.yt_study_ms)
  let camera = Number(s.camera_ms)
  if (!s.paused && !s.ended_at && s.last_tick) {
    const dt = now - offsetMs - Date.parse(s.last_tick)
    if (dt > 0 && dt <= MAX_GAP_MS) {
      if (s.mode === 'study') {
        study += dt
        if (s.mode_yt) yt += dt
        if (s.mode_camera) camera += dt
      } else if (s.mode === 'distract') distract += dt
    }
  }
  return { study, distract, net: study - distract, yt, camera }
}

export function startOfToday(): Date {
  const d = new Date()
  d.setHours(0, 0, 0, 0)
  return d
}

export function startOfWeek(): Date {
  const d = startOfToday()
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7)) // Pazartesi
  return d
}

export function ago(iso: string | null): string {
  if (!iso) return ''
  const m = Math.round((Date.now() - Date.parse(iso)) / 60000)
  if (m < 1) return 'az önce'
  if (m < 60) return `${m} dk önce`
  const h = Math.round(m / 60)
  return h < 24 ? `${h} sa önce` : `${Math.round(h / 24)} gün önce`
}
