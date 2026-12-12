import { useEffect, useRef, useState } from 'react'
import { supabase } from '../supabase'
import { fmt, liveTotals, short, startOfToday } from '../time'
import type { Classified } from '../settings'
import type { SessionRow } from '../types'
import { videoVerdict, videoFailure, overrideVideo } from '../youtube'
import { Icon } from '../ui/Icon'

interface Props {
  userId: string
  session: SessionRow | null
  offset: number
  current: Classified
  busy: boolean
  error: string | null
  start: () => Promise<void>
  pause: (p: boolean) => Promise<void>
  end: () => Promise<SessionRow | null>
  reset: (scope: 'session' | 'today') => Promise<boolean>
}

type Done = Pick<SessionRow, 'id' | 'started_at' | 'ended_at' | 'study_ms' | 'distract_ms'>

export function Timer({ userId, session, offset, current, busy, error, start, pause, end, reset }: Props) {
  const [, force] = useState(0)
  const [history, setHistory] = useState<Done[]>([])
  const [confirmEnd, setConfirmEnd] = useState(false)
  const [resetOpen, setResetOpen] = useState(false)

  useEffect(() => { const t = setInterval(() => force((x) => x + 1), 1000); return () => clearInterval(t) }, [])

  async function loadHistory() {
    const since = new Date(Date.now() - 7 * 86400000).toISOString()
    const { data } = await supabase.from('sessions')
      .select('id,started_at,ended_at,study_ms,distract_ms')
      .eq('user_id', userId).not('ended_at', 'is', null).gte('started_at', since)
      .order('started_at', { ascending: false }).limit(60)
    setHistory((data as Done[]) || [])
  }
  useEffect(() => { loadHistory() }, [userId])

  const t = session ? liveTotals(session, offset) : { study: 0, distract: 0, net: 0, yt: 0, camera: 0 }
  const sod = startOfToday().getTime()
  const today = history.filter((h) => Date.parse(h.started_at) >= sod)
    .reduce((a, h) => a + Number(h.study_ms) - Number(h.distract_ms), 0) + (session ? t.net : 0)

  // Sunucunun birleşik kararı (başka cihazlar da dahil) ile bu bilgisayarın kararını ayrı göster
  let mode = 'off'
  let status = 'Oturum yok. Başlamak için Başlat\'a bas.'
  if (session) {
    if (session.paused) { mode = 'paused'; status = 'Moladasın, sayaç bekliyor.' }
    else if (session.mode === 'distract') {
      mode = 'distract'
      const here = current.activity === 'distract'
      status = `${session.mode_detail || 'Dikkat dağıtıcı'} açık, geri sayıyor!` + (here ? '' : ' (başka bir cihazda)')
    } else if (session.mode === 'idle') { mode = 'idle'; status = 'Bir süredir hareket yok, sayaç durdu.' }
    else if (session.mode_yt) { mode = 'study'; status = 'Ders videosu izliyorsun, ileri sayıyor.' }
    else { mode = 'study'; status = 'Çalışıyorsun, ileri sayıyor.' }
  }

  async function onEnd() {
    if (!confirmEnd) { setConfirmEnd(true); setTimeout(() => setConfirmEnd(false), 3000); return }
    setConfirmEnd(false)
    await end()
    loadHistory()
  }

  // Son oturum: açık olan, yoksa en son biten
  const last = session ? { study: t.study, distract: t.distract } : history[0]
    ? { study: Number(history[0].study_ms), distract: Number(history[0].distract_ms) } : null
  const todayParts = history.filter((h) => Date.parse(h.started_at) >= sod)
    .reduce((a, h) => ({ study: a.study + Number(h.study_ms), distract: a.distract + Number(h.distract_ms) }),
      session ? { study: t.study, distract: t.distract } : { study: 0, distract: 0 })

  async function doReset(scope: 'session' | 'today') {
    const ok = await reset(scope)
    if (ok) { setResetOpen(false); loadHistory() }
  }

  return (
    <div className={`timer mode-${mode}`}>
      <div className="status" role="status">{status}</div>
      <div className={`net ${t.net < 0 ? 'neg' : 'pos'}`} aria-label={`Net süre ${fmt(t.net)}`}>
        <span className="sign">{fmt(t.net).slice(0, 1)}</span>{fmt(t.net).slice(1)}
      </div>

      <div className="split">
        <div><span className="lbl">Çalışma</span><span className="pos">{fmt(t.study, false)}</span></div>
        <div className="minus" aria-hidden="true">−</div>
        <div><span className="lbl">Kayıp</span><span className="neg">{fmt(t.distract, false)}</span></div>
      </div>

      <div className="buttons">
        {!session && <button className="primary big" disabled={busy} onClick={start}><Icon name="play" />Başlat</button>}
        {session && (
          <button className={session.paused ? 'primary' : ''} disabled={busy} onClick={() => pause(!session.paused)}>
            <Icon name={session.paused ? 'play' : 'pause'} />{session.paused ? 'Devam et' : 'Mola ver'}
          </button>
        )}
        {session && (
          <button className={`danger ${confirmEnd ? 'armed' : ''}`} disabled={busy} onClick={onEnd}>
            <Icon name="stop" />{confirmEnd ? 'Emin misin?' : 'Bitir'}
          </button>
        )}
      </div>

      {(session || history.length > 0) && (
        <button className="link reset-link" onClick={() => setResetOpen(true)}>Süreyi sıfırla</button>
      )}
      {resetOpen && (
        <ResetDialog last={last} today={todayParts} busy={busy} error={error}
          onPick={doReset} onClose={() => setResetOpen(false)} />
      )}

      <div className="here">
        <span className="lbl">Bu bilgisayarda</span>
        <span className={`pill ${current.activity}`} title={current.reason || ''}>
          <i className="dot" aria-hidden="true" />
          {current.reason || 'Bir şey algılanmadı'}
        </span>
      </div>

      {current.youtube.slice(0, 2).map((v) => {
        const vd = videoVerdict(v)
        const fail = vd ? null : videoFailure(v)
        const cls = vd ? (vd.verdict === 'study' ? 'study' : 'fun') : fail && !fail.transient ? 'fun' : 'checking'
        return (
          <div key={v} className={`video ${cls}`}>
            <div className="vtitle" title={v}>{v}</div>
            <div className="vverdict">
              {fail?.transient ? `${fail.msg}. Sayaç duruyor, birazdan tekrar denenecek.`
                : fail ? `Kontrol edilemedi: ${fail.msg}. Ders sayılmıyor, 5 dk sonra tekrar denenecek.`
                : !vd ? 'Ders mi eğlence mi? Bakılıyor…'
                : `${vd.verdict === 'study' ? 'Ders sayılıyor' : 'Eğlence sayılıyor'}${vd.reason ? ': ' + vd.reason : ''}${vd.by === 'ai' ? ' (yapay zekâ)' : ''}`}
            </div>
            {fail && (
              <button className="small-btn" onClick={() => overrideVideo(v, 'study')}>Bu bir ders videosu</button>
            )}
            {vd && (
              <button className="small-btn" onClick={() => overrideVideo(v, vd.verdict === 'study' ? 'fun' : 'study')}>
                {vd.verdict === 'study' ? 'Yanlış: bu eğlence' : 'Yanlış: bu bir ders videosu'}
              </button>
            )}
          </div>
        )
      })}

      {error && <p className="error">{error}</p>}

      <section className="card week">
        <div className="week-head">
          <h3>Bu hafta</h3>
          <span className="lbl">Bugün <b className={today < 0 ? 'neg' : 'pos'}>{fmt(today)}</b></span>
        </div>
        <WeekChart history={history} live={session ? t : null} />
        <div className="legend">
          <span><i className="sw sw-study" />çalışma</span>
          <span><i className="sw sw-loss" />kayıp</span>
        </div>
      </section>

      <details className="card">
        <summary>Oturumlar</summary>
        <ul className="history">
          {history.length === 0 && <li className="muted">Henüz bitmiş oturum yok</li>}
          {history.slice(0, 20).map((h) => {
            const net = Number(h.study_ms) - Number(h.distract_ms)
            const d = new Date(h.started_at)
            return (
              <li key={h.id}>
                <span>{d.toLocaleDateString('tr-TR', { day: '2-digit', month: 'short' })} {d.toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' })}</span>
                <span className={net < 0 ? 'neg' : 'pos'}>{fmt(net)}</span>
              </li>
            )
          })}
        </ul>
      </details>
    </div>
  )
}

// Son 7 gün, defterde kalemle taranmış çubuklar: mavi tarama çalışma, kırmızı çapraz tarama kayıp.
// Ölçek en yoğun güne göre ayarlanır ama en az 4 saat kabul edilir (kısa günler şişmesin).
function WeekChart({ history, live }: { history: Done[]; live: { study: number; distract: number } | null }) {
  const today = startOfToday()
  const days = Array.from({ length: 7 }, (_, i) => {
    const from = new Date(today); from.setDate(today.getDate() - (6 - i))
    const to = new Date(from); to.setDate(from.getDate() + 1)
    let study = 0, loss = 0
    for (const h of history) {
      const at = Date.parse(h.started_at)
      if (at >= from.getTime() && at < to.getTime()) { study += Number(h.study_ms); loss += Number(h.distract_ms) }
    }
    if (i === 6 && live) { study += live.study; loss += live.distract }
    return { from, study, loss, isToday: i === 6 }
  })
  const max = Math.max(4 * 3600e3, ...days.map((d) => d.study + d.loss))

  return (
    <ul className="weekchart">
      {days.map((d) => {
        const net = d.study - d.loss
        const empty = d.study + d.loss === 0
        const name = d.from.toLocaleDateString('tr-TR', { weekday: 'short' })
        return (
          <li key={d.from.toISOString()} className={d.isToday ? 'today' : ''}>
            <span className="day">{d.isToday ? 'Bugün' : name}</span>
            <span className="track" role="img" aria-label={`${name}: çalışma ${short(d.study)}, kayıp ${short(d.loss)}`}>
              {d.study > 0 && <span className="bar study" style={{ width: `${(d.study / max) * 100}%` }} />}
              {d.loss > 0 && <span className="bar loss" style={{ width: `${(d.loss / max) * 100}%` }} />}
            </span>
            <span className={`val ${empty ? 'muted' : net < 0 ? 'neg' : 'pos'}`}>{empty ? '—' : (net > 0 ? '+' : '') + short(net)}</span>
          </li>
        )
      })}
    </ul>
  )
}

function ResetDialog({ last, today, busy, error, onPick, onClose }: {
  last: { study: number; distract: number } | null
  today: { study: number; distract: number }
  busy: boolean; error: string | null
  onPick: (scope: 'session' | 'today') => void
  onClose: () => void
}) {
  const first = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    first.current?.focus()
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', esc)
    return () => window.removeEventListener('keydown', esc)
  }, [onClose])
  const line = (v: { study: number; distract: number }) =>
    `Çalışma ${fmt(v.study, false)} ve kayıp ${fmt(v.distract, false)} silinir`
  return (
    <div className="dialog-back" onClick={onClose}>
      <div className="dialog card" role="dialog" aria-modal="true" aria-labelledby="reset-title" onClick={(e) => e.stopPropagation()}>
        <h3 id="reset-title">Neyi sıfırlamak istiyorsun?</h3>
        <p className="muted">Sayaç boşuna saydıysa kullan. Çalışma ve kayıp birlikte sıfırlanır, gruptakiler de yeni hâlini görür. Geri alınamaz.</p>
        <button ref={first} className="choice" disabled={busy || !last} onClick={() => onPick('session')}>
          <b>Son oturumu</b>
          <span>{last ? line(last) : 'Oturum yok'}</span>
        </button>
        <button className="choice" disabled={busy} onClick={() => onPick('today')}>
          <b>Bugünün tamamını</b>
          <span>{line(today)}</span>
        </button>
        {error && <p className="error">{error}</p>}
        <button className="link" onClick={onClose}>Vazgeç</button>
      </div>
    </div>
  )
}
