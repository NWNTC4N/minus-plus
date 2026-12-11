import { useEffect, useState } from 'react'
import { supabase, errText } from '../supabase'
import { judgeWindow, parseList, type Settings } from '../settings'
import { CATEGORY_LABELS, type Category } from '../catalog'
import { topUnknown, removeUnknown } from '../usage'
import { clearVideoCache } from '../youtube'
import { playAlarm } from '../alarm'
import type { ForegroundInfo, Profile, WindowInfo } from '../types'

interface Props {
  settings: Settings
  setSettings: (s: Settings) => void
  fg: ForegroundInfo
  profile: Profile
  setProfile: (p: Profile) => void
  email: string
}

function fmtMin(sec: number): string {
  const m = Math.round(sec / 60)
  return m < 60 ? `${m} dk` : `${Math.floor(m / 60)} sa ${m % 60} dk`
}

export function SettingsScreen({ settings, setSettings, fg, profile, setProfile, email }: Props) {
  const [blockText, setBlockText] = useState(settings.blockList.join('\n'))
  const [allowText, setAllowText] = useState(settings.allowList.join('\n'))
  const [autostart, setAutostart] = useState(false)
  const [saved, setSaved] = useState(false)
  const [msg, setMsg] = useState<string | null>(null)
  const [confirmDelete, setConfirmDelete] = useState('')
  const [unknown, setUnknown] = useState(topUnknown())
  const [cacheCleared, setCacheCleared] = useState(false)

  useEffect(() => { window.eksi.getAutostart().then(setAutostart).catch(() => {}) }, [])
  useEffect(() => { const t = setInterval(() => setUnknown(topUnknown()), 5000); return () => clearInterval(t) }, [])
  // Ayarlar başka yerden değişirse (ör. "Yasakla" düğmesi) metin kutuları da güncellensin
  useEffect(() => { setBlockText(settings.blockList.join('\n')); setAllowText(settings.allowList.join('\n')) }, [settings.blockList, settings.allowList])

  function update(patch: Partial<Settings>) { setSettings({ ...settings, ...patch }) }

  function saveLists() {
    update({ blockList: parseList(blockText), allowList: parseList(allowText) })
    setSaved(true); setTimeout(() => setSaved(false), 1500)
  }

  // Tanınmayan listesinden ya da ekrandaki pencerelerden tek tıkla karar
  function decide(item: string, to: 'block' | 'allow', unknownKey?: string) {
    const name = item.toLowerCase()
    const block = settings.blockList.filter((x) => x !== name)
    const allow = settings.allowList.filter((x) => x !== name)
    if (to === 'block') block.push(name); else allow.push(name)
    update({ blockList: block, allowList: allow })
    if (unknownKey) { removeUnknown(unknownKey); setUnknown(topUnknown()) }
  }

  async function toggleShare(v: boolean) {
    const { data, error } = await supabase.from('profiles').update({ share_detail: v }).eq('id', profile.id).select().single()
    if (error) setMsg(errText(error)); else setProfile(data as Profile)
  }

  async function deleteAccount() {
    const { error } = await supabase.rpc('delete_account')
    if (error) { setMsg(errText(error)); return }
    await supabase.auth.signOut()
  }

  const self = (fg.selfApp || '').toLowerCase()
  const onScreen: (WindowInfo & { front: boolean })[] = [
    { app: fg.app, title: fg.title, path: fg.path, front: true },
    ...(fg.visible || []).map((w) => ({ ...w, front: false }))
  ].filter((w) => w.app)

  return (
    <div className="settings">
      <section className="card">
        <h3>Şu an ekranda görünen programlar</h3>
        <p className="hint">Öndeki pencere (▶) ve ekranda en az %20'si görünen diğerleri, filtrenin onlara verdiği kararla.</p>
        <ul className="winlist">
          {onScreen.map((w, i) => {
            const isSelf = w.app.toLowerCase() === self
            const v = isSelf ? null : judgeWindow(w, settings)
            const tag = isSelf ? <span className="muted small">bu uygulama</span>
              : v?.kind === 'distract' ? <span className="neg small">dikkat dağıtıcı</span>
              : v?.kind === 'youtube' ? <span className="small pos">YouTube: yapay zekâ</span>
              : v?.kind === 'study' && v.known ? <span className="pos small">çalışma</span>
              : <span className="muted small">tanınmıyor</span>
            return (
              <li key={i}>
                <span className="mono">
                  {w.front ? '▶ ' : ''}<b>{w.app}</b> <span className="muted">{w.title ? `· ${w.title.slice(0, 46)}` : ''}</span>
                </span>
                {tag}
                {!isSelf && v?.kind !== 'distract' && v?.kind !== 'youtube' && (
                  <button className="small-btn" onClick={() => decide(w.app, 'block')}>Yasakla</button>
                )}
              </li>
            )
          })}
        </ul>
      </section>

      <section className="card">
        <h3>Neler geri saydırsın?</h3>
        <p className="hint">Hazır katalogda yüzlerce program ve site var. Oyunlar ayrıca kurulu oldukları klasörden (Steam, Epic, Riot…) tanınır, listede olmasalar bile.</p>
        {(Object.keys(CATEGORY_LABELS) as Category[]).map((c) => (
          <label key={c} className="check">
            <input type="checkbox" checked={settings.categories[c]}
              onChange={(e) => update({ categories: { ...settings.categories, [c]: e.target.checked } })} />
            {CATEGORY_LABELS[c]}
          </label>
        ))}
        <label className="check">
          <input type="checkbox" checked={settings.youtubeAI} onChange={(e) => update({ youtubeAI: e.target.checked })} />
          YouTube'da ders videolarını yapay zekâyla ayır (kapalıysa YouTube "Dizi, film, yayın" kategorisine göre davranır)
        </label>
        <button className="link" onClick={() => { clearVideoCache(); setCacheCleared(true); setTimeout(() => setCacheCleared(false), 1500) }}>
          {cacheCleared ? 'Video kararları sıfırlandı ✓' : 'Kaydedilmiş video kararlarını sıfırla'}
        </button>
      </section>

      <section className="card">
        <h3>Bu hafta tanınmayanlar</h3>
        <p className="hint">Katalogda olmayan programlar ve siteler şimdilik çalışma sayılıyor. Sen karar ver, bir daha sorulmasın.</p>
        {unknown.length === 0 ? <p className="muted small">Henüz yok (en az 1 dk kullanılanlar burada görünür).</p> : (
          <ul className="winlist">
            {unknown.map((u) => {
              const name = u.key.replace(/^(app|site):/, '')
              return (
                <li key={u.key}>
                  <span className="mono"><b>{u.label}</b> <span className="muted">· {fmtMin(u.sec)}</span></span>
                  <button className="small-btn" onClick={() => decide(name, 'allow', u.key)}>Ders</button>
                  <button className="small-btn danger" onClick={() => decide(name, 'block', u.key)}>Yasakla</button>
                </li>
              )
            })}
          </ul>
        )}
      </section>

      <section className="card">
        <h3>Kişisel listeler</h3>
        <p className="hint">Katalogdan önce gelir. Her satıra bir program adı (Görev Yöneticisi → Ayrıntılar, .exe olmadan) ya da tarayıcı başlığında geçen bir kelime yaz.</p>
        <label>Her zaman yasak
          <textarea rows={4} value={blockText} onChange={(e) => setBlockText(e.target.value)} spellCheck={false} placeholder={'spotify\nlinkedin'} />
        </label>
        <label>Her zaman çalışma
          <textarea rows={4} value={allowText} onChange={(e) => setAllowText(e.target.value)} spellCheck={false} placeholder={'discord\nmit opencourseware'} />
        </label>
        <button className="primary" onClick={saveLists}>{saved ? 'Kaydedildi ✓' : 'Listeleri kaydet'}</button>
      </section>

      <section className="card">
        <h3>Sayaç</h3>
        <label>Kaç dakika klavye/fare kullanılmazsa çalışma dursun?
          <input type="number" min={1} max={120} value={settings.idleMinutes}
            onChange={(e) => update({ idleMinutes: Math.min(120, Math.max(1, Number(e.target.value) || 10)) })} />
        </label>
        <p className="hint">Ders videosu oynarken klavyeye dokunmasan da sayaç durmaz.</p>
        <label className="check"><input type="checkbox" checked={autostart}
          onChange={async (e) => setAutostart(await window.eksi.setAutostart(e.target.checked))} /> Windows açılınca Minus+'ı başlat (tepside)</label>
      </section>

      <section className="card">
        <h3>Alarm</h3>
        <label className="check"><input type="checkbox" checked={settings.alarmEnabled} onChange={(e) => update({ alarmEnabled: e.target.checked })} /> Dikkat dağıtıcıya girince ses çal</label>
        <label>Ses
          <select value={settings.alarmSound} onChange={(e) => update({ alarmSound: e.target.value as Settings['alarmSound'] })}>
            <option value="siren">Siren</option><option value="beep">Bip bip</option><option value="bell">Zil</option>
          </select>
        </label>
        <label>Ses düzeyi <span className="mono">%{Math.round(settings.alarmVolume * 100)}</span><input type="range" min={0.05} max={1} step={0.05} value={settings.alarmVolume} onChange={(e) => update({ alarmVolume: Number(e.target.value) })} /></label>
        <label>Dikkat dağıtıcıda kalmaya devam edersen
          <select value={settings.alarmRepeatMin} onChange={(e) => update({ alarmRepeatMin: Number(e.target.value) })}>
            <option value={0}>Sadece girişte çal</option><option value={1}>Her 1 dk</option><option value={2}>Her 2 dk</option><option value={5}>Her 5 dk</option>
          </select>
        </label>
        <label className="check"><input type="checkbox" checked={settings.notifyEnabled} onChange={(e) => update({ notifyEnabled: e.target.checked })} /> Bildirim göster</label>
        <button className="with-icon" onClick={() => playAlarm(settings.alarmSound, settings.alarmVolume)}>
          <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M11 5 6 9H2v6h4l5 4V5z" /><path d="M15.5 8.5a5 5 0 0 1 0 7" /><path d="M19 5a10 10 0 0 1 0 14" /></svg>
          Sesi dene
        </button>
      </section>

      <section className="card">
        <h3>Gizlilik ve hesap</h3>
        <p className="muted">Giriş: <b>{email}</b> · kullanıcı adı: <b>{profile.username}</b></p>
        <label className="check"><input type="checkbox" checked={profile.share_detail} onChange={(e) => toggleShare(e.target.checked)} /> Grup arkadaşlarım hangi program/sitede ya da hangi ders videosunda olduğumu görebilsin</label>
        <p className="hint">YouTube kontrolü için sunucuya sadece video adı gider; hangi videoyu kimin izlediği kaydedilmez. Tanınmayan programlar listesi sadece bu bilgisayarda tutulur.</p>
        <div className="inline">
          <button onClick={() => supabase.auth.signOut()}>Çıkış yap</button>
        </div>
        <details>
          <summary className="danger-text">Hesabı sil</summary>
          <p className="hint">Bütün oturumların, grup üyeliklerin ve cihazların kalıcı olarak silinir. Onaylamak için <b>{profile.username}</b> yaz.</p>
          <div className="inline">
            <input value={confirmDelete} onChange={(e) => setConfirmDelete(e.target.value)} />
            <button className="danger" disabled={confirmDelete !== profile.username} onClick={deleteAccount}>Kalıcı olarak sil</button>
          </div>
        </details>
      </section>
      {msg && <p className="error">{msg}</p>}
    </div>
  )
}
