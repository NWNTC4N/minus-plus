// Kamera motoru: kamera akışı + modeller + karar döngüsü.
// Uygulamanın en üstünde (giriş yapılmış ekranda) yaşar; sekme değişse ya da pencere tepsiye
// gizlense de çalışmaya devam eder. Kamera sekmesi sadece bu motorun bir "görüntüleyicisi"dir.

import { useCallback, useEffect, useRef, useState } from 'react'
import {
  AttentionTracker, DEFAULT_CONFIG, STATE_LABELS, ema, headPose,
  type AttentionConfig, type AttentionState, type Baseline, type Sample, type Verdict
} from './attention'
import { loadModels, type Models } from './models'
import { PhoneFilter, DEFAULT_PHONE_FILTER, type Box, type Judged } from './phoneFilter'
import { GestureTrigger, isTwo, type P3 } from './gesture'
import { playAlarm, notify } from '../alarm'
import type { Settings } from '../settings'

const CFG_KEY = 'eksi.camera.cfg'
const BASE_KEY = 'eksi.camera.base'
const IGNORE_KEY = 'eksi.camera.ignore'
const FRAME_MS = 33          // ~30 kare/sn. requestAnimationFrame yerine zamanlayıcı: pencere gizliyken de çalışsın
const PHONE_EVERY_MS = 250   // telefon modeli: saniyede 4 kez
const HANDS_EVERY_MS = 100   // el modeli: saniyede 10 kez
const PHONE_REPEAT_MS = 8000 // telefon görünmeye devam ederse alarmı bu aralıkla tekrarla
const UI_EVERY_MS = 150      // ekrandaki sayıları saniyede ~7 kez yenile

function loadJson<T>(key: string, fallback: T): T {
  try { return { ...fallback, ...JSON.parse(localStorage.getItem(key) || '{}') } } catch { return fallback }
}
function loadFlag(key: string, def: boolean): boolean {
  const v = localStorage.getItem(key)
  return v === null ? def : v === '1'
}

export interface GestureLive { hands: number; twos: number; progress: number }
export interface Live { sample: Sample; verdict: Verdict; fps: number; boxes: Judged[]; gesture: GestureLive }
export interface LogItem { at: string; text: string; ok: boolean }

export function useCamera(settings: Settings, onTwoHands: () => void) {
  const [running, setRunning] = useState(false)
  const [loading, setLoading] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const [live, setLive] = useState<Live | null>(null)
  const [log, setLog] = useState<LogItem[]>([])
  const [cfg, setCfg] = useState<AttentionConfig>(() => loadJson(CFG_KEY, DEFAULT_CONFIG))
  const [base, setBase] = useState<Baseline>(() => loadJson(BASE_KEY, { yaw: 0, pitch: 0 }))
  const [calibrating, setCalibrating] = useState(0)
  const [delegate, setDelegate] = useState('')
  const [phoneAlert, setPhoneAlert] = useState(() => loadFlag('eksi.camera.phoneAlert', true))
  const [staticOn, setStaticOn] = useState(() => loadFlag('eksi.camera.staticFilter', true))
  const [gestureOn, setGestureOn] = useState(() => loadFlag('eksi.camera.gesture', true))
  const [ignored, setIgnored] = useState<Box[]>(() => { try { return JSON.parse(localStorage.getItem(IGNORE_KEY) || '[]') } catch { return [] } })

  // Döngünün her karede okuduğu değişkenler (React state değil; değişince yeniden çizim tetiklemesin)
  const L = useRef({
    timer: 0 as unknown as ReturnType<typeof setTimeout>,
    video: null as HTMLVideoElement | null, stream: null as MediaStream | null, models: null as Models | null,
    canvas: null as HTMLCanvasElement | null,
    tracker: new AttentionTracker(cfg, base),
    filter: new PhoneFilter({ ...DEFAULT_PHONE_FILTER, staticOn }, ignored),
    trigger: new GestureTrigger(),
    lastPhoneAt: 0, phoneScore: 0, phoneBoxes: [] as Judged[], phoneSeen: 0,
    lastHandsAt: 0, hands: [] as P3[][], handTwo: [] as boolean[], gesture: { hands: 0, twos: 0, progress: 0 } as GestureLive,
    yaw: null as number | null, pitch: null as number | null, roll: null as number | null, eye: null as number | null,
    lastUi: 0, frames: 0, fpsAt: 0, fps: 0, lastState: 'focused' as AttentionState, lastVerdictAt: 0,
    calib: null as { until: number; yaw: number[]; pitch: number[] } | null,
    phoneAlert, gestureOn, settings, onTwoHands, lastPhoneAlarm: 0
  }).current

  // Son değerleri döngüye ilet ve kaydet
  L.phoneAlert = phoneAlert; L.gestureOn = gestureOn; L.settings = settings; L.onTwoHands = onTwoHands
  useEffect(() => { localStorage.setItem(CFG_KEY, JSON.stringify(cfg)); L.tracker.cfg = cfg }, [cfg])
  useEffect(() => { localStorage.setItem(BASE_KEY, JSON.stringify(base)); L.tracker.base = base }, [base])
  useEffect(() => { localStorage.setItem(IGNORE_KEY, JSON.stringify(ignored)); L.filter.ignored = ignored }, [ignored])
  useEffect(() => { localStorage.setItem('eksi.camera.staticFilter', staticOn ? '1' : '0'); L.filter.cfg = { ...L.filter.cfg, staticOn } }, [staticOn])
  useEffect(() => { localStorage.setItem('eksi.camera.phoneAlert', phoneAlert ? '1' : '0') }, [phoneAlert])
  useEffect(() => { localStorage.setItem('eksi.camera.gesture', gestureOn ? '1' : '0') }, [gestureOn])

  const addLog = useCallback((text: string, ok: boolean) => {
    const at = new Date().toLocaleTimeString('tr-TR')
    setLog((old) => [{ at, text, ok }, ...old].slice(0, 10))
  }, [])

  const stop = useCallback(() => {
    clearTimeout(L.timer)
    L.stream?.getTracks().forEach((t) => t.stop())
    L.stream = null
    if (L.video) L.video.srcObject = null
    L.models = null
    setRunning(false)
    setLive(null)
  }, [L])

  // Uygulamadan çıkış yapılınca (hesaptan çıkış vb.) kamerayı kapat
  useEffect(() => () => stop(), [stop])

  function tick() {
    const v = L.video
    if (!L.models || !v || !L.stream) return
    const t = performance.now()

    if (v.readyState >= 2) {
      // 1) Yüz: her karede
      const fr = L.models.face.detectForVideo(v, t)
      const face = fr.faceLandmarks.length > 0
      if (face) {
        const m = fr.facialTransformationMatrixes[0]?.data
        if (m) {
          const p = headPose(m)
          L.yaw = ema(L.yaw, p.yaw); L.pitch = ema(L.pitch, p.pitch); L.roll = ema(L.roll, p.roll)
        }
        const bs = fr.faceBlendshapes[0]?.categories || []
        const get = (n: string) => bs.find((c) => c.categoryName === n)?.score ?? 0
        L.eye = ema(L.eye, (get('eyeBlinkLeft') + get('eyeBlinkRight')) / 2)
      }

      // 2) Telefon: belli aralıklarla
      if (t - L.lastPhoneAt >= PHONE_EVERY_MS) {
        L.lastPhoneAt = t
        const dr = L.models.phone.detectForVideo(v, t)
        const W = v.videoWidth || 1, H = v.videoHeight || 1
        const dets = dr.detections.map((d) => ({
          x: (d.boundingBox?.originX ?? 0) / W, y: (d.boundingBox?.originY ?? 0) / H,
          w: (d.boundingBox?.width ?? 0) / W, h: (d.boundingBox?.height ?? 0) / H,
          s: d.categories[0]?.score ?? 0
        }))
        L.phoneBoxes = L.filter.judge(dets, t, L.hands)
        L.phoneSeen = dets.some((d) => d.s >= L.tracker.cfg.phoneScore * 0.5) ? t : L.phoneSeen
        L.phoneScore = L.phoneBoxes.reduce((a, b) => (b.why === 'ok' ? Math.max(a, b.s) : a), 0)
      }

      // 3) Eller: "✌️✌️" hareketi için ve ekranda telefon adayı varken (elde mi, değil mi?)
      const needHands = L.gestureOn || t - L.phoneSeen < 2000
      if (needHands && t - L.lastHandsAt >= HANDS_EVERY_MS) {
        L.lastHandsAt = t
        const hr = L.models.hands.recognizeForVideo(v, t)
        L.hands = hr.landmarks
        L.handTwo = hr.landmarks.map((lm, i) => {
          const g = hr.gestures[i]?.[0]
          return isTwo(lm, g ? { name: g.categoryName, score: g.score } : undefined)
        })
        const twos = L.gestureOn ? L.handTwo.filter(Boolean).length : 0
        const { fired, progress } = L.trigger.update(twos >= 2, t)
        L.gesture = { hands: hr.landmarks.length, twos, progress }
        if (fired && L.gestureOn) L.onTwoHands()
      } else if (!needHands && L.hands.length) {
        L.hands = []; L.handTwo = []; L.gesture = { hands: 0, twos: 0, progress: 0 }
      }

      // 4) Dikkat kararı
      const sample: Sample = {
        t, face, yaw: L.yaw ?? 0, pitch: L.pitch ?? 0, roll: L.roll ?? 0, eye: face ? (L.eye ?? 0) : 0, phone: L.phoneScore
      }
      const verdict = L.tracker.update(sample)
      L.lastVerdictAt = t

      // 5) Kalibrasyon
      if (L.calib && face) { L.calib.yaw.push(sample.yaw); L.calib.pitch.push(sample.pitch) }
      if (L.calib && t >= L.calib.until) {
        const avg = (a: number[]) => a.reduce((x, y) => x + y, 0) / Math.max(1, a.length)
        if (L.calib.yaw.length > 5) setBase({ yaw: avg(L.calib.yaw), pitch: avg(L.calib.pitch) })
        else setErr('Kalibrasyon sırasında yüz görülemedi, tekrar dene.')
        L.calib = null; setCalibrating(0)
      }

      // 6) Telefon alarmı: "telefonda" olur olmaz, sürdükçe aralıklarla
      if (verdict.state === 'phone' && L.phoneAlert && t - L.lastPhoneAlarm >= (L.lastState === 'phone' ? PHONE_REPEAT_MS : 0)) {
        L.lastPhoneAlarm = t
        playAlarm(L.settings.alarmSound, L.settings.alarmVolume)
        notify('📵 Telefon görüldü', 'Telefonu bırak, derse dön.')
      }
      if (verdict.state !== 'phone') L.lastPhoneAlarm = 0

      // 7) Önizleme açıksa çiz
      if (L.canvas) draw(L.canvas, v, fr.faceLandmarks[0] || [], verdict.state)

      // 8) FPS, değişiklik kaydı, ekran güncellemesi
      L.frames++
      if (t - L.fpsAt >= 1000) { L.fps = L.frames * 1000 / (t - L.fpsAt); L.frames = 0; L.fpsAt = t }
      if (verdict.state !== L.lastState) {
        L.lastState = verdict.state
        addLog(STATE_LABELS[verdict.state], verdict.state === 'focused')
      }
      if (t - L.lastUi >= UI_EVERY_MS) {
        L.lastUi = t
        setLive({ sample, verdict, fps: L.fps, boxes: L.phoneBoxes, gesture: L.gesture })
        if (L.calib) setCalibrating(Math.max(1, Math.ceil((L.calib.until - t) / 1000)))
      }
    }
    L.timer = setTimeout(tick, Math.max(0, FRAME_MS - (performance.now() - t)))
  }

  function draw(c: HTMLCanvasElement, v: HTMLVideoElement, pts: P3[], state: AttentionState) {
    if (c.width !== v.videoWidth) { c.width = v.videoWidth; c.height = v.videoHeight }
    const g = c.getContext('2d')!
    g.clearRect(0, 0, c.width, c.height)
    // yüz noktaları
    g.fillStyle = state === 'focused' ? 'rgba(34,197,94,.8)' : 'rgba(239,68,68,.8)'
    for (let i = 0; i < pts.length; i += 3) g.fillRect(pts[i].x * c.width - 1, pts[i].y * c.height - 1, 2, 2)
    // el noktaları: "2" yapan el sarı, diğeri mavi
    L.hands.forEach((h, i) => {
      g.fillStyle = L.handTwo[i] ? '#f59e0b' : '#3b82f6'
      for (const p of h) { g.beginPath(); g.arc(p.x * c.width, p.y * c.height, 3, 0, 7); g.fill() }
    })
    // telefon kutuları
    g.lineWidth = 3
    g.font = 'bold 16px system-ui'
    for (const b of L.phoneBoxes) {
      if (b.s < L.tracker.cfg.phoneScore * 0.5) continue
      const x = b.x * c.width, y = b.y * c.height, w = b.w * c.width, h = b.h * c.height
      const ok = b.why === 'ok'
      const color = ok ? '#ef4444' : '#8b93a7'
      g.strokeStyle = color
      g.setLineDash(ok ? [] : [6, 5])
      g.strokeRect(x, y, w, h)
      g.setLineDash([])
      const text = ok ? `telefon ${(b.s * 100).toFixed(0)}%`
        : b.why === 'static' ? `sabit nesne ${(b.s * 100).toFixed(0)}%` : `yoksayıldı ${(b.s * 100).toFixed(0)}%`
      // görüntü aynalı gösterildiği için yazıyı ters çevirip okunur yap
      g.save(); g.scale(-1, 1); g.fillStyle = color
      g.fillText(text, -(x + w), y - 6); g.restore()
    }
  }

  const start = useCallback(async () => {
    if (L.stream) return
    setErr(null); setLoading(true)
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { width: 640, height: 480 }, audio: false })
      L.stream = stream
      if (!L.video) { L.video = document.createElement('video'); L.video.muted = true; L.video.playsInline = true }
      L.video.srcObject = stream
      await L.video.play()
      const models = await loadModels()
      L.models = models
      setDelegate(models.delegate)
      L.tracker.reset(); L.filter.reset()
      setRunning(true)
      tick()
    } catch (e) {
      stop()
      const msg = (e as Error)?.message || String(e)
      setErr(/Permission|NotAllowed/i.test(msg) ? 'Kamera izni verilmedi. Windows Ayarlar → Gizlilik → Kamera\'dan masaüstü uygulamalarına izin ver.'
        : /NotFound|Requested device not found/i.test(msg) ? 'Kamera bulunamadı.'
        : /NotReadable|Could not start/i.test(msg) ? 'Kamera başka bir program tarafından kullanılıyor olabilir.'
        : msg)
    } finally {
      setLoading(false)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [L, stop])

  /** Kamera sekmesi açılınca önizleme video ve çizim alanını bağlar; kapanınca çözer. */
  const attachPreview = useCallback((video: HTMLVideoElement | null, canvas: HTMLCanvasElement | null) => {
    L.canvas = canvas
    if (video) {
      video.srcObject = L.stream
      if (L.stream) video.play().catch(() => {})
    }
  }, [L])

  /** Sayacın her saniye okuduğu son dikkat kararı. Kamera kapalıysa ya da 5 sn'dir kare işlenmediyse null. */
  const attention = useCallback((): AttentionState | null => {
    if (!L.stream || performance.now() - L.lastVerdictAt > 5000) return null
    return L.lastState
  }, [L])

  const calibrate = useCallback(() => {
    L.calib = { until: performance.now() + 3000, yaw: [], pitch: [] }
    setCalibrating(3)
  }, [L])

  return {
    running, loading, err, live, log, addLog, cfg, setCfg, base, calibrating, delegate,
    phoneAlert, setPhoneAlert, staticOn, setStaticOn, gestureOn, setGestureOn, ignored, setIgnored,
    start, stop, calibrate, attachPreview, attention
  }
}

export type Camera = ReturnType<typeof useCamera>
