// Uygulamanın kalbi: her saniye öndeki programa bakar, "çalışma / dikkat dağıtıcı / boşta"
// kararını verir, değiştiğinde (ve en az 20 sn'de bir) sunucuya heartbeat gönderir.
// Süreyi sunucu sayar; burada sadece sunucunun döndürdüğü oturumu saniye saniye akıtırız.

import { useCallback, useEffect, useRef, useState } from 'react'
import { supabase, errText } from './supabase'
import { applyCamera, classify, type CameraAttention, type Classified, type Settings } from './settings'
import { resolveYouTube, forgetExcept } from './youtube'
import { addUnknown } from './usage'
import { playAlarm, notify } from './alarm'
import { fmt, liveTotals, startOfToday } from './time'
import type { ForegroundInfo, SessionRow } from './types'

const HEARTBEAT_EVERY_MS = 20_000

export function useTracker(userId: string, deviceId: string | null, settings: Settings,
  cameraRef?: { current: () => CameraAttention | null }) {
  const [session, setSessionState] = useState<SessionRow | null>(null)
  const [fg, setFg] = useState<ForegroundInfo>({ app: '', title: '', visible: [], selfApp: '', idleSec: 0, locked: false })
  const [current, setCurrent] = useState<Classified>({ activity: 'idle', detail: null, reason: '', yt: false, youtube: [] })
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const sessionRef = useRef<SessionRow | null>(null)
  const offsetRef = useRef(0)           // bilgisayar saati - sunucu saati
  const settingsRef = useRef(settings)
  const lastSent = useRef({ activity: '', detail: '' as string | null, camera: false, at: 0 })
  const alarmRef = useRef({ lastActivity: '', lastDetail: '' as string | null, lastAt: 0 })
  const sending = useRef(false)
  settingsRef.current = settings

  const setSession = useCallback((s: SessionRow | null) => {
    if (s && s.id && !s.ended_at) {
      offsetRef.current = Date.now() - Date.parse(s.updated_at)
      sessionRef.current = s
      setSessionState(s)
    } else {
      sessionRef.current = null
      setSessionState(null)
    }
  }, [])

  // Açılışta: yarım kalmış (açık) bir oturum var mı?
  useEffect(() => {
    supabase.from('sessions').select('*').eq('user_id', userId).is('ended_at', null).maybeSingle()
      .then(({ data, error: e }) => {
        if (e) setError(errText(e))
        else setSession(data as SessionRow | null)
      })
  }, [userId, setSession])

  const heartbeat = useCallback(async (c: Classified, force = false) => {
    if (!deviceId || !sessionRef.current || sending.current) return
    const now = Date.now()
    const changed = c.activity !== lastSent.current.activity || c.detail !== lastSent.current.detail || !!c.camera !== lastSent.current.camera
    if (!force && !changed && now - lastSent.current.at < HEARTBEAT_EVERY_MS) return
    sending.current = true
    try {
      const { data, error: e } = await supabase.rpc('heartbeat', {
        p_device: deviceId, p_activity: c.activity, p_detail: c.detail, p_yt: c.yt, p_camera: !!c.camera
      })
      if (e) throw e
      lastSent.current = { activity: c.activity, detail: c.detail, camera: !!c.camera, at: now }
      setSession(data as SessionRow)
      setError(null)
    } catch (e) {
      const m = errText(e)
      if (m.includes('Bu cihaz sana ait değil')) {
        // Cihaz kaydı sunucuda silinmiş: bir sonraki açılışta yeniden kaydolsun
        localStorage.removeItem(`eksi.device.${userId}`)
        setError('Bu bilgisayarın cihaz kaydı bulunamadı. Uygulamayı yeniden başlat.')
      } else setError(m)
    } finally {
      sending.current = false
    }
  }, [deviceId, setSession, userId])

  // Her saniye: öndeki programı oku, karar ver, gerekirse bildir ve alarm çal
  useEffect(() => {
    let alive = true
    let tick = 0
    const loop = async () => {
      if (!alive) return
      let info: ForegroundInfo
      try {
        info = await window.eksi.foreground()
      } catch {
        info = { app: '', title: '', visible: [], selfApp: '', idleSec: 0, locked: false }
      }
      const st = settingsRef.current
      const c = applyCamera(classify(info, st, resolveYouTube), cameraRef?.current() ?? null)
      forgetExcept(c.youtube)
      setFg(info)
      setCurrent(c)
      await heartbeat(c)

      // Tanınmayan programda geçen süreyi not et (sadece oturum açıkken ve çalışırken)
      const sNow = sessionRef.current
      if (sNow && !sNow.paused && c.activity === 'study' && c.unknown) addUnknown(c.unknown.key, c.unknown.label)

      // Alarm: oturum açık ve molada değilken dikkat dağıtıcıya girince (ve tekrar aralığında)
      const s = sessionRef.current
      const a = alarmRef.current
      // Kamerada telefon: kamera motoru zaten anında alarm çalıyor, burada ikinci kez çalma
      if (s && !s.paused && c.activity === 'distract' && c.detail !== 'Telefon') {
        const entered = a.lastActivity !== 'distract' || a.lastDetail !== c.detail
        const repeatDue = st.alarmRepeatMin > 0 && Date.now() - a.lastAt >= st.alarmRepeatMin * 60000
        if (entered || repeatDue) {
          a.lastAt = Date.now()
          if (st.alarmEnabled) playAlarm(st.alarmSound, st.alarmVolume)
          if (st.notifyEnabled) {
            const t = liveTotals(s, offsetRef.current)
            notify(`${c.reason}: sayaç geri sayıyor!`, `Şu anki net süren: ${fmt(t.net)}. Derse dön!`)
          }
        }
      }
      a.lastActivity = c.activity
      a.lastDetail = c.detail

      // Tepsi simgesinin ipucu yazısı (5 sn'de bir)
      if (tick++ % 5 === 0) {
        if (s) {
          const t = liveTotals(s, offsetRef.current)
          const state = s.paused ? 'Mola' : s.mode === 'distract' ? 'Geri sayıyor' : s.mode === 'study' ? 'Çalışıyor' : 'Durdu'
          window.eksi.setTrayTooltip(`Minus+ · ${fmt(t.net)} · ${state}`)
        } else {
          window.eksi.setTrayTooltip('Minus+ · oturum yok')
        }
      }
      if (alive) setTimeout(loop, 1000)
    }
    loop()
    const offFg = window.eksi.onForeground(() => { /* değişiklik bir sonraki turda zaten yakalanır */ })
    return () => { alive = false; offFg() }
  }, [heartbeat])

  const call = useCallback(async (fn: string, args?: Record<string, unknown>) => {
    setBusy(true)
    try {
      const { data, error: e } = await supabase.rpc(fn, args)
      if (e) throw e
      setError(null)
      return data as SessionRow
    } catch (e) {
      setError(errText(e))
      return null
    } finally {
      setBusy(false)
    }
  }, [])

  const start = useCallback(async () => {
    const s = await call('start_session')
    if (s) {
      setSession(s)
      lastSent.current = { activity: '', detail: null, camera: false, at: 0 }
      alarmRef.current = { lastActivity: '', lastDetail: null, lastAt: 0 }
      await heartbeat(current, true)
    }
  }, [call, setSession, heartbeat, current])

  const pause = useCallback(async (paused: boolean) => {
    const s = await call('pause_session', { p_paused: paused })
    if (s) setSession(s)
    if (!paused) alarmRef.current = { lastActivity: '', lastDetail: null, lastAt: 0 }
  }, [call, setSession])

  const end = useCallback(async () => {
    const s = await call('end_session')
    if (s) setSession(null)
    return s
  }, [call, setSession])

  /** Son oturumu ya da bugünün tamamını sıfırla (çalışma ve kayıp birlikte). Başarılıysa true. */
  const reset = useCallback(async (scope: 'session' | 'today'): Promise<boolean> => {
    setBusy(true)
    try {
      const { data, error: e } = await supabase.rpc('reset_session', { p_scope: scope, p_from: startOfToday().toISOString() })
      if (e) throw e
      setError(null)
      setSession((data as SessionRow | null)?.id ? (data as SessionRow) : null)
      return true
    } catch (e) {
      // Ham hataya bak: errText "fonksiyon bulunamadı"yı genel "schema_v2 kurulu değil" mesajına çeviriyor
      const raw = `${(e as { message?: string })?.message || ''} ${(e as { code?: string })?.code || ''}`
      setError(/reset_session|could not find the function|PGRST202|42883/i.test(raw)
        ? 'Sıfırlama sunucuda henüz kurulu değil: Supabase SQL Editor\'da reset_session.sql çalıştırılmalı.' : errText(e))
      return false
    } finally {
      setBusy(false)
    }
  }, [setSession])

  return { session, offset: offsetRef.current, fg, current, error, busy, start, pause, end, reset }
}
