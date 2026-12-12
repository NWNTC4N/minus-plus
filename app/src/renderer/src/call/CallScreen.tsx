import { useEffect, useMemo, useRef, useState } from 'react'
import type { Call, Peer, Status } from './useCall'
import { MAX_PEOPLE } from './useCall'
import { fmt } from '../time'
import { Icon } from '../ui/Icon'
import { duration } from './MiniCall'

function statusText(s: Status): { text: string; cls: string } {
  if (s.mode === 'paused') return { text: 'Molada', cls: 'idle' }
  if (s.mode === 'distract') return { text: s.detail ? `${s.detail} açık` : 'Vakit kaybediyor', cls: 'distract' }
  if (s.mode === 'study') return { text: 'Çalışıyor', cls: 'study' }
  if (s.mode === 'idle') return { text: 'Masada değil', cls: 'idle' }
  return { text: 'Oturum yok', cls: 'off' }
}

// Ses gizli <audio> katmanından (CallAudio) çalar; kutulardaki videolar hep sessiz
function Video({ stream, mirror }: { stream: MediaStream | null; mirror?: boolean }) {
  const ref = useRef<HTMLVideoElement>(null)
  useEffect(() => {
    const v = ref.current
    if (!v) return
    if (v.srcObject !== stream) v.srcObject = stream
    if (stream) v.play().catch(() => {})
  }, [stream, stream?.getTracks().length])
  return <video ref={ref} autoPlay playsInline muted className={mirror ? 'mirror' : ''} />
}

function Tile({ name, stream, mic, cam, screen, status, me, conn }: {
  name: string; stream: MediaStream | null; mic: boolean; cam: boolean; screen: boolean
  status: Status; me?: boolean; conn?: Peer['conn']
}) {
  const st = statusText(status)
  const showVideo = !!stream && (cam || screen)
  const connecting = !me && conn !== 'connected'
  return (
    <figure className={`tile tile-${st.cls} ${screen ? 'is-screen' : ''}`}>
      {showVideo
        ? <Video stream={stream} mirror={me && !screen} />
        : <div className="tile-avatar" aria-hidden>{name.slice(0, 1).toUpperCase()}</div>}
      <figcaption>
        <span className="tile-name">{name}{me && ' (sen)'}</span>
        {!mic && <span className="tile-muted" title="Mikrofonu kapalı" aria-label="mikrofonu kapalı"><Icon name="micOff" size={14} /></span>}
      </figcaption>
      <div className={`tile-status ${st.cls}`}>
        <span className="dot" /> {st.text}
        {status.mode !== 'off' && <b className={status.net < 0 ? 'neg' : 'pos'}>{fmt(status.net)}</b>}
      </div>
      {connecting && <div className="tile-connecting">{conn === 'failed' ? 'Bağlantı kurulamadı' : 'Bağlanıyor…'}</div>}
    </figure>
  )
}

export function CallScreen({ call, myName, myStatus, onPopOut }: { call: Call; myName: string; myStatus: Status; onPopOut: () => void }) {
  const n = call.peers.length + 1
  const screenStream = useMemo(() => (call.screenTrack ? new MediaStream([call.screenTrack]) : null), [call.screenTrack])
  const myStream = call.screen && screenStream ? screenStream : call.local
  const [, tick] = useState(0)
  useEffect(() => { const t = setInterval(() => tick((x) => x + 1), 1000); return () => clearInterval(t) }, [])
  return (
    <div className="call">
      <div className="call-head">
        <div>
          <div className="group-name">{call.groupName}</div>
          <span className="muted small">Çalışma odası · {n}/{MAX_PEOPLE} kişi · <b className="call-time">{duration(Date.now() - call.joinedAt)}</b></span>
        </div>
        <span className="live-pill" title="Görüntün şu an bu odadaki arkadaşlarına gidiyor">
          <i /> Görüntün paylaşılıyor
        </span>
      </div>

      {call.net === 'reconnecting' && <p className="call-net" role="status">Bağlantı koptu, yeniden bağlanıyor… Odadan çıkmana gerek yok.</p>}

      <div className={`tiles n${Math.min(n, 6)}`}>
        <Tile me name={myName} stream={myStream} mic={call.mic} cam={call.cam} screen={call.screen} status={myStatus} />
        {call.peers.map((p) => (
          <Tile key={p.peerId} name={p.name} stream={p.stream} mic={p.mic} cam={p.cam} screen={p.screen} status={p.status} conn={p.conn} />
        ))}
      </div>

      {n === 1 && <p className="muted center-text">Odada şimdilik yalnızsın. Gruptakiler Gruplar sekmesinden katılabilir.</p>}
      {call.err && <p className="error">{call.err}</p>}

      <div className="call-bar">
        <button className={`key round ${call.mic ? 'on' : ''}`} onClick={call.toggleMic} aria-pressed={call.mic}
          aria-label={call.mic ? 'Mikrofonu kapat' : 'Mikrofonu aç'} title={call.mic ? 'Mikrofonu kapat' : 'Mikrofonu aç'}>
          <Icon name={call.mic ? 'mic' : 'micOff'} />
        </button>
        <button className={`key round ${call.cam ? 'on' : ''}`} onClick={call.toggleCam} aria-pressed={call.cam}
          aria-label={call.cam ? 'Kamerayı kapat' : 'Kamerayı aç'} title={call.cam ? 'Kamerayı kapat' : 'Kamerayı aç'}>
          <Icon name={call.cam ? 'camera' : 'cameraOff'} />
        </button>
        <button className={`key round ${call.screen ? 'on' : ''}`} onClick={call.toggleScreen} aria-pressed={call.screen}
          aria-label={call.screen ? 'Ekran paylaşımını durdur' : 'Ekranı paylaş'} title={call.screen ? 'Ekran paylaşımını durdur' : 'Ekranı paylaş'}>
          <Icon name="screen" />
        </button>
        <button className="key round on" onClick={onPopOut} aria-label="Küçük pencereye geç" title="Küçük pencereye geç (Minus+ küçülür, kameralar köşede kalır)">
          <Icon name="pip" />
        </button>
        <button className="key danger leave" onClick={call.leave}>
          <Icon name="phoneOff" /> Ayrıl
        </button>
      </div>
    </div>
  )
}
