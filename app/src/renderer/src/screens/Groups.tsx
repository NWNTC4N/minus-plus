import { useCallback, useEffect, useState } from 'react'
import { supabase, errText } from '../supabase'
import { ago, fmt, startOfToday, startOfWeek, MAX_GAP_MS } from '../time'
import type { BoardRow, Group } from '../types'
import { useRoomPeek, MAX_PEOPLE } from '../call/useCall'
import { Icon } from '../ui/Icon'

const STALE_MS = 120_000

export interface RoomEntry { inCall: string | null; joining: boolean; join: (groupId: string, name: string) => void }

export function Groups({ userId, room }: { userId: string; room?: RoomEntry }) {
  const [groups, setGroups] = useState<Group[]>([])
  const [sel, setSel] = useState<string | null>(null)
  const [newName, setNewName] = useState('')
  const [code, setCode] = useState('')
  const [msg, setMsg] = useState<string | null>(null)

  const load = useCallback(async () => {
    const { data, error } = await supabase.from('groups').select('id,name,invite_code,owner_id').order('created_at')
    if (error) { setMsg(errText(error)); return }
    const list = (data as Group[]) || []
    setGroups(list)
    setSel((cur) => (cur && list.some((g) => g.id === cur) ? cur : list[0]?.id || null))
  }, [])
  useEffect(() => { load() }, [load])

  async function create() {
    if (!newName.trim()) return
    const { data, error } = await supabase.rpc('create_group', { p_name: newName.trim() })
    if (error) { setMsg(errText(error)); return }
    setNewName(''); setMsg(null)
    await load(); setSel((data as Group).id)
  }

  async function join() {
    if (!code.trim()) return
    const { data, error } = await supabase.rpc('join_group', { p_code: code.trim() })
    if (error) { setMsg(errText(error)); return }
    setCode(''); setMsg(null)
    await load(); setSel((data as Group).id)
  }

  async function leave(g: Group) {
    if (!window.confirm(`"${g.name}" grubundan ayrılmak istiyor musun?`)) return
    const { error } = await supabase.rpc('leave_group', { p_group: g.id })
    if (error) setMsg(errText(error))
    load()
  }

  const group = groups.find((g) => g.id === sel) || null

  return (
    <div className="groups">
      {groups.length > 0 && (
        <div className="chips">
          {groups.map((g) => (
            <button key={g.id} className={`chip ${g.id === sel ? 'active' : ''}`} onClick={() => setSel(g.id)}>{g.name}</button>
          ))}
        </div>
      )}

      {group && <Board group={group} userId={userId} onLeave={() => leave(group)} room={room} />}

      {groups.length === 0 && (
        <div className="empty">
          <p className="empty-note">Burası henüz boş.</p>
          <p className="muted">Bir grup kur ve davet kodunu arkadaşlarına gönder, ya da birinin kodunu girip katıl. Herkesin net süresi burada canlı görünür.</p>
        </div>
      )}

      <details className="card row-forms" open={groups.length === 0}>
        <summary>{groups.length === 0 ? 'Başlamak için' : 'Yeni grup kur ya da katıl'}</summary>
        <form onSubmit={(e) => { e.preventDefault(); create() }}>
          <label>Yeni grup kur
            <div className="inline"><input value={newName} onChange={(e) => setNewName(e.target.value)} maxLength={40} placeholder="GTÜ EE final" /><button disabled={!newName.trim()}>Kur</button></div>
          </label>
        </form>
        <form onSubmit={(e) => { e.preventDefault(); join() }}>
          <label>Davet koduyla katıl
            <div className="inline"><input value={code} onChange={(e) => setCode(e.target.value)} maxLength={20} placeholder="a1b2c3d4e5" spellCheck={false} /><button disabled={!code.trim()}>Katıl</button></div>
          </label>
        </form>
      </details>
      {msg && <p className="error">{msg}</p>}
    </div>
  )
}

function RoomDoor({ group, room }: { group: Group; room: RoomEntry }) {
  const peek = useRoomPeek(group.id, !room.inCall && !room.joining)
  const full = peek.count >= MAX_PEOPLE
  return (
    <div className="room-door">
      <div className="room-door-text">
        <b>Çalışma odası</b>
        <span className="muted small">
          {peek.count === 0 ? 'Şu an kimse yok. İlk sen gir, gelenler seni görsün.'
            : `İçeride: ${peek.names.slice(0, 3).join(', ')}${peek.count > 3 ? ` +${peek.count - 3}` : ''}`}
        </span>
      </div>
      <button className="primary" disabled={room.joining || full} onClick={() => room.join(group.id, group.name)}>
        <Icon name="camera" /> {room.joining ? 'Bağlanıyor…' : full ? 'Oda dolu' : 'Odaya gir'}
      </button>
    </div>
  )
}

function Board({ group, userId, onLeave, room }: { group: Group; userId: string; onLeave: () => void; room?: RoomEntry }) {
  const [range, setRange] = useState<'today' | 'week'>('today')
  const [rows, setRows] = useState<BoardRow[]>([])
  const [fetchedAt, setFetchedAt] = useState(Date.now())
  const [err, setErr] = useState<string | null>(null)
  const [copied, setCopied] = useState(false)
  const [, force] = useState(0)

  const load = useCallback(async () => {
    const from = (range === 'today' ? startOfToday() : startOfWeek()).toISOString()
    const { data, error } = await supabase.rpc('group_board', { p_group: group.id, p_from: from })
    if (error) { setErr(errText(error)); return }
    setRows((data as BoardRow[]) || []); setFetchedAt(Date.now()); setErr(null)
  }, [group.id, range])

  useEffect(() => { load(); const t = setInterval(load, 15000); return () => clearInterval(t) }, [load])
  useEffect(() => { const t = setInterval(() => force((x) => x + 1), 1000); return () => clearInterval(t) }, [])

  // Son veriden bu yana geçen süreyi canlı moda göre akıt
  const now = Date.now()
  const view = rows.map((r) => {
    const age = r.live_updated_at ? fetchedAt - Date.parse(r.live_updated_at) + (now - fetchedAt) : Infinity
    const active = r.live_mode !== null
    const stale = active && age > STALE_MS
    let study = Number(r.study_ms), distract = Number(r.distract_ms)
    const extra = now - fetchedAt
    if (active && !stale && !r.live_paused && extra > 0 && extra < MAX_GAP_MS) {
      if (r.live_mode === 'study') study += extra
      if (r.live_mode === 'distract') distract += extra
    }
    return { ...r, study, distract, net: study - distract, active, stale }
  }).sort((a, b) => b.net - a.net)
  const top = Math.max(3600e3, ...view.map((r) => Math.abs(r.net)))

  
  async function copyCode() {
    try { await navigator.clipboard.writeText(group.invite_code); setCopied(true); setTimeout(() => setCopied(false), 1500) } catch { /* izin yok */ }
  }

  return (
    <div className="board">
      <div className="board-head">
        <div>
          <div className="group-name">{group.name}</div>
          <button className="link invite" onClick={copyCode} title="Kodu kopyala">Davet kodu <code>{group.invite_code}</code> <span className="copied" aria-live="polite">{copied ? 'kopyalandı ✓' : 'kopyala'}</span></button>
        </div>
        <div className="tabs small">
          <button className={range === 'today' ? 'active' : ''} onClick={() => setRange('today')}>Bugün</button>
          <button className={range === 'week' ? 'active' : ''} onClick={() => setRange('week')}>Bu hafta</button>
        </div>
      </div>

      {room && <RoomDoor group={group} room={room} />}

      <ul className="members">
        {view.map((r, i) => {
          let st = 'Oturum yok'
          let cls = 'off'
          if (r.stale) { st = `Bağlantı yok (${ago(r.live_updated_at)})`; cls = 'stale' }
          else if (r.active && r.live_paused) { st = 'Molada'; cls = 'idle' }
          else if (r.live_mode === 'study') { st = 'Çalışıyor'; cls = 'study' }
          else if (r.live_mode === 'distract') { st = r.live_detail ? `${r.live_detail} açık` : 'Vakit kaybediyor'; cls = 'distract' }
          else if (r.live_mode === 'idle') { st = 'Boşta'; cls = 'idle' }
          return (
            <li key={r.user_id} className={`member ${cls} ${r.user_id === userId ? 'me' : ''}`}>
              <span className="rank">{i + 1}</span>
              <span className="who">
                <b>{r.username || r.display_name || '?'}{r.user_id === userId && <span className="you"> (sen)</span>}</b>
                <small><i className="dot" aria-hidden="true" />{st}</small>
                <span className="mini" aria-hidden="true">
                  <span className={`bar ${r.net < 0 ? 'loss' : 'study'}`} style={{ width: `${(Math.abs(r.net) / top) * 100}%` }} />
                </span>
              </span>
              <span className={`net ${r.net < 0 ? 'neg' : 'pos'}`}>{fmt(r.net)}</span>
            </li>
          )
        })}
      </ul>
      {err && <p className="error">{err}</p>}
      <div className="board-foot">
        <span className="lbl">{view.length} kişi · 15 sn'de bir yenilenir</span>
        <button className="link danger-text" onClick={onLeave}>Gruptan ayrıl</button>
      </div>
    </div>
  )
}
