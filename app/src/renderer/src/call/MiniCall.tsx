// Görüntülü odanın küçük penceresi ve odanın sesi.
//
// Küçük pencere: ana pencere küçültülünce ya da tepsiye gizlenince ekranın köşesinde her zaman
// üstte duran küçük bir pencere açılır; sadece kameralar ve odada geçen süre görünür. Pencere
// window.open ile açılır ve aynı süreçte çalıştığı için içine React portal ile çizilir: kamera
// akışları (MediaStream) kopyalanmadan doğrudan gösterilir.
//
// Ses: arkadaşların sesi oda ekranından bağımsız, gizli <audio> öğelerinden çalar. Böylece başka
// sekmeye geçince ya da pencere küçültülünce ses kesilmez.

import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import type { Call, Peer } from './useCall'

export function duration(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000))
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60
  const mm = String(m).padStart(2, '0'), ss = String(sec).padStart(2, '0')
  return h > 0 ? `${h}:${mm}:${ss}` : `${mm}:${ss}`
}

function Audio({ stream }: { stream: MediaStream }) {
  const ref = useRef<HTMLAudioElement>(null)
  useEffect(() => {
    const a = ref.current
    if (!a) return
    if (a.srcObject !== stream) a.srcObject = stream
    a.play().catch(() => {})
  }, [stream, stream.getTracks().length])
  return <audio ref={ref} autoPlay />
}

/** Odadakilerin sesi: hangi sekmede olursan ol, pencere küçük de olsa çalar. */
export function CallAudio({ peers }: { peers: Peer[] }) {
  return (
    <div hidden aria-hidden="true">
      {peers.map((p) => p.stream && p.stream.getAudioTracks().length > 0 && <Audio key={p.peerId} stream={p.stream} />)}
    </div>
  )
}

const MINI_CSS = `
* { box-sizing: border-box; }
html, body { margin: 0; height: 100%; background: #07080c; color: #f1f2f6; overflow: hidden;
  font: 600 12px 'Bricolage Grotesque Variable', system-ui, sans-serif; user-select: none; }
.mini { display: flex; flex-direction: column; height: 100%; }
.bar { -webkit-app-region: drag; display: flex; align-items: center; gap: 7px; height: 30px; padding: 0 6px 0 10px;
  background: #10131c; border-bottom: 1px solid rgba(255,255,255,.08); }
.rec { width: 7px; height: 7px; border-radius: 50%; background: #ff5a68; box-shadow: 0 0 6px #ff5a68; }
.time { font-variant-numeric: tabular-nums; font-weight: 750; }
.name { color: #a6acbb; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; flex: 1; }
.bar button { -webkit-app-region: no-drag; border: 0; border-radius: 7px; height: 22px; padding: 0 8px; cursor: pointer;
  font: inherit; color: #1b1205; background: #ffb547; }
.bar button:focus-visible { outline: 2px solid #79a8ff; outline-offset: 1px; }
.grid { flex: 1; display: grid; gap: 4px; padding: 4px; }
.t { position: relative; overflow: hidden; border-radius: 8px; background: #151925; border: 2px solid transparent; min-height: 0; }
.t.distract { border-color: #ff5a68; }
.t.study { border-color: rgba(121,168,255,.5); }
.t video { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; }
.t video.mirror { transform: scaleX(-1); }
.t .av { position: absolute; inset: 0; display: grid; place-items: center; font-size: 26px; font-weight: 800; color: #ffb547; }
.t .lbl { position: absolute; left: 3px; bottom: 3px; padding: 1px 6px; border-radius: 6px; background: rgba(5,6,10,.75);
  max-width: calc(100% - 6px); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.net { padding: 3px 8px; background: #3a1820; color: #ffc2c8; text-align: center; }
`

function MiniVideo({ stream, mirror }: { stream: MediaStream; mirror?: boolean }) {
  const ref = useRef<HTMLVideoElement>(null)
  useEffect(() => {
    const v = ref.current
    if (!v) return
    if (v.srcObject !== stream) v.srcObject = stream
    v.play().catch(() => {})
  }, [stream, stream.getTracks().length])
  // Ses gizli <audio> katmanından çalar; burada sessiz
  return <video ref={ref} autoPlay playsInline muted className={mirror ? 'mirror' : ''} />
}

interface MiniTile { key: string; name: string; stream: MediaStream | null; video: boolean; mode: string; me?: boolean }

function MiniBody({ call, tiles, onBack }: { call: Call; tiles: MiniTile[]; onBack: () => void }) {
  const [, tick] = useState(0)
  useEffect(() => { const t = setInterval(() => tick((x) => x + 1), 1000); return () => clearInterval(t) }, [])
  const cols = tiles.length <= 1 ? 1 : tiles.length <= 4 ? 2 : 3
  return (
    <div className="mini">
      <div className="bar">
        <i className="rec" aria-hidden="true" />
        <span className="time" aria-label="Odada geçen süre">{duration(Date.now() - call.joinedAt)}</span>
        <span className="name">{call.groupName}</span>
        <button onClick={onBack} title="Minus+'a dön">Dön</button>
      </div>
      {call.net === 'reconnecting' && <div className="net">Bağlantı koptu, yeniden bağlanıyor…</div>}
      <div className="grid" style={{ gridTemplateColumns: `repeat(${cols}, 1fr)` }}>
        {tiles.map((t) => (
          <div key={t.key} className={`t ${t.mode}`}>
            {t.stream && t.video ? <MiniVideo stream={t.stream} mirror={t.me} /> : <div className="av">{t.name.slice(0, 1).toUpperCase()}</div>}
            <span className="lbl">{t.name}{t.me ? ' (sen)' : ''}</span>
          </div>
        ))}
      </div>
    </div>
  )
}

/**
 * Küçük oda penceresini yönetir. open=true iken pencereyi açar (bir kez), false olunca kapatır.
 * Kullanıcı pencereyi kendisi kapatırsa onClosed çağrılır.
 */
export function MiniCall({ call, open, myName, myMode, onBack, onClosed }: {
  call: Call; open: boolean; myName: string; myMode: string; onBack: () => void; onClosed: () => void
}) {
  const [host, setHost] = useState<HTMLElement | null>(null)
  const winRef = useRef<Window | null>(null)
  const closedCb = useRef(onClosed)
  closedCb.current = onClosed

  const n = call.peers.length + 1
  const cols = n <= 1 ? 1 : n <= 4 ? 2 : 3
  const rows = Math.ceil(n / cols)

  useEffect(() => {
    if (!open) return
    const w = window.open('about:blank', 'minus-mini', 'width=320,height=268')
    if (!w) { closedCb.current(); return }
    winRef.current = w
    const d = w.document
    d.title = 'Minus+ odası'
    const style = d.createElement('style')
    style.textContent = MINI_CSS
    d.head.appendChild(style)
    // Ana pencerenin yazı tipini de taşı (yüklü @font-face kuralları)
    document.querySelectorAll('style, link[rel="stylesheet"]').forEach((el) => {
      if (el.textContent?.includes('@font-face') || (el as HTMLLinkElement).href?.includes('bricolage')) d.head.appendChild(el.cloneNode(true))
    })
    const div = d.createElement('div')
    div.style.height = '100%'
    d.body.appendChild(div)
    setHost(div)
    const gone = () => { if (winRef.current === w) { winRef.current = null; setHost(null); closedCb.current() } }
    w.addEventListener('pagehide', gone)
    w.addEventListener('beforeunload', gone)
    return () => {
      w.removeEventListener('pagehide', gone)
      w.removeEventListener('beforeunload', gone)
      winRef.current = null
      setHost(null)
      w.close()
    }
  }, [open])

  // Kişi sayısına göre pencere boyutu (kutular 4:3)
  useEffect(() => {
    const w = winRef.current
    if (!w || !host) return
    const tileW = cols === 1 ? 300 : cols === 2 ? 156 : 112
    const width = cols * tileW + (cols + 1) * 4
    const height = Math.round(rows * tileW * 0.75) + (rows + 1) * 4 + 30 + (call.net === 'reconnecting' ? 22 : 0)
    // Çerçevesiz pencerede kenar payı 0'dır; yine de en fazla 40 px say (yanlış ölçümde dev pencere olmasın)
    const dx = Math.min(40, Math.max(0, w.outerWidth - w.innerWidth))
    const dy = Math.min(40, Math.max(0, w.outerHeight - w.innerHeight))
    try { w.resizeTo(width + dx, height + dy) } catch { /* */ }
  }, [host, cols, rows, call.net])

  const screenStream = useMemo(() => (call.screenTrack ? new MediaStream([call.screenTrack]) : null), [call.screenTrack])
  if (!host) return null
  const tiles: MiniTile[] = [
    { key: 'me', name: myName, stream: call.screen && screenStream ? screenStream : call.local, video: call.cam || call.screen, mode: myMode, me: !call.screen },
    ...call.peers.map((p) => ({ key: p.peerId, name: p.name, stream: p.stream, video: p.cam || p.screen, mode: p.status.mode }))
  ]
  return createPortal(<MiniBody call={call} tiles={tiles} onBack={onBack} />, host)
}
