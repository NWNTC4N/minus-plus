import { useEffect, useRef, useState } from 'react'
import type { Session } from '@supabase/supabase-js'
import { supabase, errText } from './supabase'
import { useSettings, type CameraAttention } from './settings'
import { useCall, type Status as CallStatus } from './call/useCall'
import { CallScreen } from './call/CallScreen'
import { CallAudio, MiniCall } from './call/MiniCall'
import { SystemCards } from './ui/SystemCards'
import { useTracker } from './useTracker'
import { Login } from './screens/Login'
import { Username } from './screens/Username'
import { Timer } from './screens/Timer'
import { Groups } from './screens/Groups'
import { SettingsScreen } from './screens/SettingsScreen'
import { CameraScreen } from './screens/CameraScreen'
import { useCamera } from './vision/useCamera'
import { playAlarm, notify } from './alarm'
import { fmt, liveTotals } from './time'
import type { Profile, SessionRow } from './types'
import { Room } from './room/Room'
import { PageSwitch } from './room/PageSwitch'
import { setRoom, useRoom } from './room/roomStore'
import type { RoomMood } from './room/RoomScene'
import { Icon, type IconName } from './ui/Icon'

type Tab = 'timer' | 'groups' | 'camera' | 'settings'
const TABS: [Tab, string, IconName][] = [['timer', 'Sayaç', 'timer'], ['groups', 'Gruplar', 'users'], ['camera', 'Kamera', 'camera'], ['settings', 'Ayarlar', 'sliders']]

function moodOf(s: SessionRow | null): RoomMood {
  if (!s) return 'off'
  if (s.paused) return 'paused'
  return s.mode
}

// Sayaç sekmesinde değilken başlığın altında ince bir şerit: canlı net süre ve durum
function MiniNet({ session, offset, onOpen }: { session: SessionRow; offset: number; onOpen: () => void }) {
  const [, force] = useState(0)
  useEffect(() => { const t = setInterval(() => force((x) => x + 1), 1000); return () => clearInterval(t) }, [])
  const t = liveTotals(session, offset)
  const state = session.paused ? 'mola' : session.mode === 'distract' ? 'geri sayıyor' : session.mode === 'study' ? 'ileri sayıyor' : 'durdu'
  const cls = session.paused ? 'paused' : session.mode
  return (
    <button className={`mininet ${cls}`} onClick={onOpen} title="Sayaca dön">
      <i className="dot" aria-hidden="true" /><span>{state}</span><b>{fmt(t.net)}</b>
    </button>
  )
}

export function App() {
  const [auth, setAuth] = useState<Session | null | undefined>(undefined)

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => setAuth(data.session))
    const { data } = supabase.auth.onAuthStateChange((_e, s) => setAuth(s))
    return () => data.subscription.unsubscribe()
  }, [])

  const room = useRoom()
  useEffect(() => { if (!auth) setRoom({ view: 'intro', mood: 'off', cameraOn: false }) }, [auth])

  return (
    <>
      <Room view={room.view} mood={room.mood} cameraOn={room.cameraOn} />
      {auth === undefined ? <div className="center muted">Yükleniyor…</div>
        : !auth ? <Login />
        : <SignedIn key={auth.user.id} userId={auth.user.id} email={auth.user.email || ''} />}
    </>
  )
}

// Bu bilgisayarı kullanıcının cihazı olarak bir kez kaydeder, id'yi saklar.
// Aynı anda iki kez çağrılırsa (React geliştirme modu efektleri iki kez çalıştırır)
// tek bir kayıt isteği paylaşılır.
const registering = new Map<string, Promise<string>>()

function registerOnce(userId: string): Promise<string> {
  const key = `eksi.device.${userId}`
  const saved = localStorage.getItem(key)
  if (saved) return Promise.resolve(saved)
  let p = registering.get(userId)
  if (!p) {
    p = window.eksi.info().then(async (info) => {
      const kind = info.platform === 'win32' ? 'windows' : info.platform === 'darwin' ? 'macos' : 'linux'
      const { data, error } = await supabase.rpc('register_device', { p_kind: kind, p_name: info.hostname })
      if (error) throw error
      localStorage.setItem(key, data as string)
      return data as string
    }).finally(() => registering.delete(userId))
    registering.set(userId, p)
  }
  return p
}

function useDevice(userId: string) {
  const [deviceId, setDeviceId] = useState<string | null>(null)
  const [err, setErr] = useState<string | null>(null)
  useEffect(() => {
    let alive = true
    let timer: ReturnType<typeof setTimeout> | undefined
    const attempt = () => {
      registerOnce(userId).then(
        (id) => { if (alive) { setDeviceId(id); setErr(null) } },
        (e) => {
          if (!alive) return
          setErr(errText(e))
          timer = setTimeout(attempt, 10_000) // internet yoksa ya da sunucu hazır değilse tekrar dene
        }
      )
    }
    attempt()
    return () => { alive = false; if (timer) clearTimeout(timer) }
  }, [userId])
  return { deviceId, deviceError: err }
}

function SignedIn({ userId, email }: { userId: string; email: string }) {
  const [profile, setProfile] = useState<Profile | null | undefined>(undefined)
  const [tab, setTab] = useState<Tab>('timer')
  const [settings, setSettings] = useSettings()
  const { deviceId, deviceError } = useDevice(userId)
  const cameraRef = useRef<() => CameraAttention | null>(() => null)
  const tracker = useTracker(userId, deviceId, settings, cameraRef)

  // Kamera motoru burada yaşar: sekme değişse ya da pencere gizlense de çalışır.
  // İki elle ✌️✌️ yapılınca mola ↔ çalışma arasında geçiş yapar.
  const trackerRef = useRef(tracker)
  trackerRef.current = tracker
  const cam = useCamera(settings, () => {
    const tr = trackerRef.current
    if (!tr.session) {
      cam.addLog('✌️✌️ görüldü ama açık oturum yok', false)
      return
    }
    const toPause = !tr.session.paused
    tr.pause(toPause)
    playAlarm('bell', settings.alarmVolume * 0.6)
    notify(toPause ? '⏸ Mola' : '▶ Çalışmaya devam', toPause ? 'Sayaç durdu. Dönünce yine ✌️✌️ yap.' : 'Sayaç yeniden çalışıyor.')
    cam.addLog(toPause ? '✌️✌️ → Mola' : '✌️✌️ → Çalışma', !toPause)
  })
  cameraRef.current = cam.attention

  // Görüntülü çalışma odası: odadakiler birbirinin sayacını ve durumunu da görür
  const myStatus = (): CallStatus => {
    const s = trackerRef.current.session
    if (!s) return { mode: 'off', net: 0, detail: null }
    const t = liveTotals(s, trackerRef.current.offset)
    return { mode: s.paused ? 'paused' : (s.mode as CallStatus['mode']), net: t.net, detail: trackerRef.current.current?.detail ?? null }
  }
  const call = useCall(userId, profile?.display_name || profile?.username || 'Ben', myStatus)

  // Küçük oda penceresi: odadayken ana pencere küçültülünce / tepsiye gizlenince açılır, geri gelince kapanır
  const [mini, setMini] = useState(false)
  useEffect(() => window.eksi.onWinState?.((st) => setMini(st === 'minimize' || st === 'hide')), [])
  useEffect(() => { if (!call.groupId) setMini(false) }, [call.groupId])

  // Odaya girince kameradaki dikkat takibi (telefon, masada mı) da açılsın: odadayken de sayaç
  // telefonu görsün. Takibi oda açtıysa odadan çıkınca kapanır; kullanıcı Kamera sekmesinden
  // kendisi açtıysa açık kalır.
  const camByCall = useRef(false)
  useEffect(() => {
    if (call.groupId && !cam.running && !cam.loading) {
      camByCall.current = true
      cam.start()
      cam.addLog('Çalışma odası: kamera takibi açıldı', true)
    } else if (!call.groupId && camByCall.current) {
      camByCall.current = false
      if (cam.running) cam.stop()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [call.groupId])

  // Odayı bu ekranın durumuna göre ayarla: sekme kameranın baktığı köşe, oturum odanın ışığı
  const ready = !!profile?.username
  const mood = moodOf(tracker.session)
  useEffect(() => {
    setRoom({ view: ready ? tab : 'intro', mood, cameraOn: cam.running })
  }, [ready, tab, mood, cam.running])

  // Profil yüklenemezse (internet yok, oturum sorunu) bunu "kullanıcı adı yok" sanma:
  // hatayı göster ve tekrar denet. null sadece sunucu "böyle bir profil yok" derse.
  const [profileErr, setProfileErr] = useState<string | null>(null)
  const [profileTry, setProfileTry] = useState(0)
  useEffect(() => {
    setProfileErr(null)
    supabase.from('profiles').select('id,username,display_name,share_detail').eq('id', userId).maybeSingle()
      .then(({ data, error }) => {
        if (error) setProfileErr(errText(error))
        else setProfile((data as Profile) || null)
      })
  }, [userId, profileTry])

  if (profileErr) {
    return (
      <div className="center">
        <div className="logo-big">Minus<span>+</span></div>
        <p className="error">Hesap bilgilerin yüklenemedi: {profileErr}</p>
        <div className="inline">
          <button className="primary" onClick={() => setProfileTry((x) => x + 1)}>Tekrar dene</button>
          <button onClick={() => supabase.auth.signOut()}>Çıkış yap</button>
        </div>
      </div>
    )
  }
  if (profile === undefined) return <div className="center muted">Yükleniyor…</div>
  if (!profile || !profile.username) {
    return <Username onDone={(p) => setProfile(p)} />
  }

  const idx = TABS.findIndex(([id]) => id === tab)
  return (
    <div className={`app mood-${mood}`}>
      <header>
        <span className="logo">Minus<span>+</span></span>
        {call.groupId && tab !== 'groups'
          ? <button className="mininet in-call" onClick={() => setTab('groups')}><i className="rec" /> Odadasın · {call.peers.length + 1} kişi</button>
          : tab !== 'timer' && tracker.session && <MiniNet session={tracker.session} offset={tracker.offset} onOpen={() => setTab('timer')} />}
      </header>
      <SystemCards />
      {deviceError && <p className="error floating">Cihaz kaydedilemedi: {deviceError}</p>}
      {call.err && !call.groupId && <p className="error floating" role="alert" onClick={() => call.setErr(null)}>{call.err}</p>}
      <main>
        <PageSwitch id={tab} index={idx}>
          {tab === 'timer' && <Timer userId={userId} {...tracker} />}
          {tab === 'groups' && (call.groupId
            ? <CallScreen call={call} myName={profile.display_name || profile.username} myStatus={myStatus()}
                onPopOut={() => { setMini(true); window.eksi.minimize?.() }} />
            : <Groups userId={userId} room={{ inCall: call.groupId, joining: call.joining, join: call.join }} />)}
          {tab === 'camera' && <CameraScreen cam={cam} />}
          {tab === 'settings' && (
            <SettingsScreen settings={settings} setSettings={setSettings} fg={tracker.fg}
              profile={profile} setProfile={setProfile} email={email} />
          )}
        </PageSwitch>
      </main>
      {call.groupId && <CallAudio peers={call.peers} />}
      {call.groupId && (
        <MiniCall call={call} open={mini} myName={profile.display_name || profile.username}
          myMode={moodOf(tracker.session) === 'study' ? 'study' : moodOf(tracker.session) === 'distract' ? 'distract' : ''}
          onBack={() => { setMini(false); window.eksi.show() }} onClosed={() => setMini(false)} />
      )}
      <nav className="dock" aria-label="Bölümler">
        {TABS.map(([id, label, icon]) => (
          <button key={id} className={`key ${tab === id ? 'active' : ''}`} aria-current={tab === id ? 'page' : undefined} onClick={() => setTab(id)}>
            <Icon name={icon} />
            <span>{label}</span>
            {id === 'camera' && cam.running && <i className="cam-dot" aria-label="kamera açık" />}
          </button>
        ))}
      </nav>
    </div>
  )
}
