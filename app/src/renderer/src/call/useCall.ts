// Minus+ — görüntülü çalışma odası (en fazla 6 kişi)
//
// Görüntü ve ses kişiler arasında DOĞRUDAN gider (WebRTC, eşten eşe, DTLS-SRTP ile şifreli).
// Supabase sadece iki şeyi taşır (kanal: "call:<grup id>", sadece grup üyeleri girebilir):
//   - presence: odada kim var, mikrofonu/kamerası açık mı, sayacı kaç, ne yapıyor
//   - broadcast "sig": bağlantı kurma mesajları (offer / answer / ice), her biri tek bir kişiye
// Herkes herkese bağlanır (mesh). Teklifi (offer) her zaman kimliği alfabetik olarak küçük olan taraf
// gönderir; böylece iki taraf aynı anda arayıp çakışmaz.

import { useCallback, useEffect, useRef, useState } from 'react'
import type { RealtimeChannel } from '@supabase/supabase-js'
import { supabase, errText } from '../supabase'

export const MAX_PEOPLE = 6
const VIDEO_BITRATE = 350_000      // kişi başı kamera: 6 kişilik mesh'te herkes 5 akış gönderir
const SCREEN_BITRATE = 1_200_000   // ekran paylaşımı yazı okunabilsin diye daha yüksek
const STATUS_EVERY_MS = 5000

export interface Status { mode: 'study' | 'distract' | 'idle' | 'paused' | 'off'; net: number; detail: string | null }

interface Meta {
  peerId: string; userId: string; name: string
  mic: boolean; cam: boolean; screen: boolean
  status: Status; at: number
}

export interface Peer extends Meta {
  stream: MediaStream | null
  conn: RTCPeerConnectionState | 'new'
}

type Signal =
  | { kind: 'offer' | 'answer'; sdp: RTCSessionDescriptionInit }
  | { kind: 'ice'; candidate: RTCIceCandidateInit }
  | { kind: 'restart' } // "bağlantımız koptu, baştan kur" (teklifi gönderen tarafa)

const HEAL_AFTER_MS = 12_000  // bu kadar süredir bağlanamamış kişiyle bağlantı baştan kurulur

// Kapanmakta olan kanallar. supabase-js aynı adlı kanalı kapanırken listeden "adına göre" siler;
// aynı odaya hemen yeniden girilirse yeni kanalı da silmesin diye önce eskisinin kapanması beklenir.
const closing = new Map<string, Promise<void>>()

/** Kanalı en fazla ~1,5 sn bekleyerek kapatır (internet yokken sunucudan cevap beklemeye takılmaz). */
function dropChannel(ch: RealtimeChannel): Promise<void> {
  const topic = ch.topic
  const p = (async () => {
    try { await ch.unsubscribe(1500) } catch { /* zaten kapalı */ }
    try { ch.teardown() } catch { /* */ }
    const rt = supabase.realtime as unknown as { channels: RealtimeChannel[] }
    if (rt.channels?.includes(ch)) rt.channels = rt.channels.filter((c) => c !== ch)
  })()
  closing.set(topic, p)
  p.finally(() => { if (closing.get(topic) === p) closing.delete(topic) })
  return p
}

function iceServers(): RTCIceServer[] {
  const list: RTCIceServer[] = [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] }]
  // İsteğe bağlı aktarma sunucusu (bazı okul/yurt ağlarında doğrudan bağlantı kurulamaz)
  try {
    const turn = JSON.parse(localStorage.getItem('minus.turn') || 'null')
    if (turn?.urls) list.push(turn)
  } catch { /* yok */ }
  return list
}

export function useCall(userId: string, name: string, getStatus: () => Status) {
  const [groupId, setGroupId] = useState<string | null>(null)
  const [groupName, setGroupName] = useState('')
  const [joining, setJoining] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const [local, setLocal] = useState<MediaStream | null>(null)
  const [peers, setPeers] = useState<Peer[]>([])
  const [mic, setMic] = useState(false)
  const [cam, setCam] = useState(true)
  const [screen, setScreen] = useState(false)
  const [net, setNet] = useState<'ok' | 'reconnecting'>('ok')
  const [joinedAt, setJoinedAt] = useState(0)

  // Bağlantı döngüsünün okuduğu değişmeyen nesneler
  const R = useRef({
    peerId: '', channel: null as RealtimeChannel | null,
    pcs: new Map<string, RTCPeerConnection>(),
    pending: new Map<string, RTCIceCandidateInit[]>(),
    metas: new Map<string, Meta>(),
    streams: new Map<string, MediaStream>(),
    local: null as MediaStream | null, camTrack: null as MediaStreamTrack | null, screenTrack: null as MediaStreamTrack | null,
    mic: false, cam: true, screen: false, statusTimer: 0 as unknown as ReturnType<typeof setInterval>,
    born: new Map<string, number>(),     // bağlantının kurulmaya başladığı an
    okAt: new Map<string, number>(),     // en son "bağlı" görüldüğü an
    nudged: new Map<string, number>(),   // karşıya en son "baştan kur" denen an
    seen: new Map<string, number>(),     // kişinin odada ilk görüldüğü an
    getStatus
  }).current
  R.getStatus = getStatus

  const publish = useCallback(() => {
    const list: Peer[] = []
    for (const [pid, m] of R.metas) {
      if (pid === R.peerId) continue
      list.push({ ...m, stream: R.streams.get(pid) || null, conn: R.pcs.get(pid)?.connectionState || 'new' })
    }
    list.sort((a, b) => a.name.localeCompare(b.name))
    setPeers(list)
  }, [R])

  const send = useCallback((to: string, sig: Signal) => {
    R.channel?.send({ type: 'broadcast', event: 'sig', payload: { from: R.peerId, to, sig } })
  }, [R])

  const myMeta = useCallback((): Meta => ({
    peerId: R.peerId, userId, name, mic: R.mic, cam: R.cam, screen: R.screen, status: R.getStatus(), at: Date.now()
  }), [R, userId, name])

  const capBitrate = useCallback(async (pc: RTCPeerConnection) => {
    for (const s of pc.getSenders()) {
      if (s.track?.kind !== 'video') continue
      const p = s.getParameters()
      if (!p.encodings?.length) p.encodings = [{}]
      p.encodings[0].maxBitrate = R.screen ? SCREEN_BITRATE : VIDEO_BITRATE
      try { await s.setParameters(p) } catch { /* bazı durumlarda desteklenmez */ }
    }
  }, [R])

  const closePeer = useCallback((pid: string) => {
    R.pcs.get(pid)?.close()
    R.pcs.delete(pid); R.pending.delete(pid); R.streams.delete(pid); R.born.delete(pid); R.okAt.delete(pid)
  }, [R])

  const makePc = useCallback((pid: string): RTCPeerConnection => {
    let pc = R.pcs.get(pid)
    if (pc) return pc
    pc = new RTCPeerConnection({ iceServers: iceServers() })
    R.pcs.set(pid, pc)
    R.born.set(pid, Date.now())
    // Kendi ses ve görüntümüzü ekle (ekran paylaşılıyorsa görüntü yerine ekran)
    const ls = R.local
    if (ls) {
      for (const t of ls.getAudioTracks()) pc.addTrack(t, ls)
      const v = R.screen && R.screenTrack ? R.screenTrack : R.camTrack
      if (v) pc.addTrack(v, ls)
    }
    pc.onicecandidate = (e) => { if (e.candidate) send(pid, { kind: 'ice', candidate: e.candidate.toJSON() }) }
    pc.ontrack = (e) => {
      const s = R.streams.get(pid) || new MediaStream()
      if (!s.getTracks().includes(e.track)) s.addTrack(e.track)
      R.streams.set(pid, s)
      publish()
    }
    pc.onconnectionstatechange = () => {
      const st = pc!.connectionState
      if (st === 'connected') { R.okAt.set(pid, Date.now()); capBitrate(pc!) }
      // Kopma ve bekleyen bağlantılar heal() döngüsünde baştan kurulur
      publish()
    }
    return pc
  }, [R, send, publish, capBitrate])

  const call = useCallback(async (pid: string) => {
    const pc = makePc(pid)
    const offer = await pc.createOffer()
    await pc.setLocalDescription(offer)
    send(pid, { kind: 'offer', sdp: offer })
  }, [makePc, send])

  const onSignal = useCallback(async ({ from, to, sig }: { from: string; to: string; sig: Signal }) => {
    if (to !== R.peerId) return
    try {
      if (sig.kind === 'restart') {
        if (R.peerId < from) { closePeer(from); publish(); await call(from) }
        return
      }
      if (sig.kind === 'offer') {
        // Bağlı ve kararlı bir bağlantıya gelen teklif yeniden anlaşmadır; aksi hâlde eskiyi at, baştan kur
        const old = R.pcs.get(from)
        if (old && (old.connectionState !== 'connected' || old.signalingState !== 'stable')) closePeer(from)
        const pc = makePc(from)
        await pc.setRemoteDescription(sig.sdp)
        const answer = await pc.createAnswer()
        await pc.setLocalDescription(answer)
        send(from, { kind: 'answer', sdp: answer })
      } else if (sig.kind === 'answer') {
        const pc = R.pcs.get(from)
        if (pc && pc.signalingState === 'have-local-offer') await pc.setRemoteDescription(sig.sdp)
      } else if (sig.kind === 'ice') {
        const pc = R.pcs.get(from)
        if (!pc || !pc.remoteDescription) {
          // Uzak açıklama gelmeden önce gelen adaylar sıraya alınır
          R.pending.set(from, [...(R.pending.get(from) || []), sig.candidate])
          return
        }
        await pc.addIceCandidate(sig.candidate)
      }
      // Sıradaki adayları ekle
      const pc = R.pcs.get(from)
      const queue = R.pending.get(from)
      if (pc?.remoteDescription && queue?.length) {
        R.pending.delete(from)
        for (const c of queue) await pc.addIceCandidate(c).catch(() => {})
      }
    } catch (e) {
      console.warn('görüşme sinyali işlenemedi', e)
    }
  }, [R, makePc, send, closePeer, call, publish])

  /** Kopan ya da uzun süredir kurulamayan bağlantıları baştan kur (5 sn'de bir ve internet geri gelince). */
  const heal = useCallback(() => {
    if (!R.channel) return
    const now = Date.now()
    for (const pid of R.metas.keys()) {
      if (pid === R.peerId) continue
      const pc = R.pcs.get(pid)
      const st = pc?.connectionState
      if (st === 'connected') { R.okAt.set(pid, now); continue }
      const since = Math.max(R.born.get(pid) || 0, R.okAt.get(pid) || 0)
      const bad = st === 'failed' || st === 'closed' || (!!pc && now - since > HEAL_AFTER_MS) || (!pc && R.peerId < pid)
      if (!bad && pc) continue
      // Teklifi bekleyen taraf: kişi yeni geldiyse teklifin gelmesine fırsat ver
      if (!pc && R.peerId > pid && now - (R.seen.get(pid) || now) < HEAL_AFTER_MS) continue
      if (R.peerId < pid) {
        closePeer(pid)
        call(pid).catch(() => {})
      } else if (now - (R.nudged.get(pid) || 0) > HEAL_AFTER_MS) {
        // Teklifi karşı taraf gönderir; ona "baştan kur" de
        R.nudged.set(pid, now)
        send(pid, { kind: 'restart' })
      }
    }
    publish()
  }, [R, closePeer, call, send, publish])

  const onPresence = useCallback(() => {
    const ch = R.channel
    if (!ch) return
    const state = ch.presenceState<Meta>()
    const next = new Map<string, Meta>()
    for (const key of Object.keys(state)) {
      const m = state[key][0]
      if (m?.peerId) next.set(m.peerId, m)
    }
    // Ayrılanları kapat, yeni gelenlerin geliş anını not et
    for (const pid of R.pcs.keys()) if (!next.has(pid)) closePeer(pid)
    for (const pid of next.keys()) if (!R.seen.has(pid)) R.seen.set(pid, Date.now())
    for (const pid of R.seen.keys()) if (!next.has(pid)) { R.seen.delete(pid); R.nudged.delete(pid) }
    R.metas = next
    // Yeni gelenlere teklifi küçük kimlikli taraf gönderir
    for (const pid of next.keys()) {
      if (pid !== R.peerId && !R.pcs.has(pid) && R.peerId < pid) call(pid).catch(() => {})
    }
    publish()
  }, [R, closePeer, call, publish])

  // Odadan çık: ekran ANINDA boşalır; kanal arka planda (en fazla ~1,5 sn) kapanır
  const cleanup = useCallback(() => {
    clearInterval(R.statusTimer)
    for (const pid of [...R.pcs.keys()]) closePeer(pid)
    const ch = R.channel
    R.channel = null
    if (ch) dropChannel(ch)
    R.local?.getTracks().forEach((t) => t.stop())
    R.screenTrack?.stop()
    R.local = null; R.camTrack = null; R.screenTrack = null; R.screen = false
    R.metas = new Map(); R.streams = new Map()
    R.nudged = new Map(); R.seen = new Map()
    setLocal(null); setPeers([]); setScreen(false); setGroupId(null); setNet('ok'); setJoinedAt(0)
  }, [R, closePeer])

  const leave = useCallback(() => { cleanup() }, [cleanup])

  const join = useCallback(async (gid: string, gname: string) => {
    if (R.channel) cleanup()
    setJoining(true); setErr(null)
    try {
      // 1) Kamera ve mikrofon (kamera açılamazsa sadece sesle gir)
      let ls: MediaStream
      try {
        ls = await navigator.mediaDevices.getUserMedia({
          video: { width: { ideal: 640 }, height: { ideal: 360 }, frameRate: { ideal: 20, max: 24 } },
          audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true }
        })
      } catch {
        ls = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } })
      }
      R.local = ls
      R.camTrack = ls.getVideoTracks()[0] || null
      R.mic = false; R.cam = !!R.camTrack
      ls.getAudioTracks().forEach((t) => { t.enabled = false }) // mikrofon girişte kapalı
      setMic(false); setCam(R.cam); setLocal(ls)

      // 2) Taze bir giriş anahtarıyla kanala bağlan (bilgisayar saati yanlışsa eski anahtar reddedilir)
      await supabase.auth.refreshSession().catch(() => {})
      await supabase.realtime.setAuth()
      R.peerId = `${userId}:${crypto.randomUUID().slice(0, 8)}`
      // Aynı adla açık bir "bakış" kanalı varsa kapat: supabase-js aynı adlı kanalı tekrar kullanır
      for (const c of supabase.getChannels()) if (c.topic === `realtime:call:${gid}`) dropChannel(c)
      await closing.get(`realtime:call:${gid}`)
      const ch = supabase.channel(`call:${gid}`, { config: { private: true, presence: { key: R.peerId }, broadcast: { self: false } } })
      R.channel = ch
      ch.on('broadcast', { event: 'sig' }, ({ payload }) => onSignal(payload))
      ch.on('presence', { event: 'sync' }, onPresence)

      await new Promise<void>((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('Odaya bağlanılamadı (zaman aşımı).')), 12000)
        let first = true
        ch.subscribe((status, e) => {
          if (R.channel !== ch) return
          // Odaya girdikten sonraki olaylar: internet koptu / geri geldi (supabase-js kendisi yeniden bağlanır)
          if (!first) {
            if (status === 'SUBSCRIBED') { setNet('ok'); ch.track(myMeta()).catch(() => {}); heal() }
            else setNet('reconnecting')
            return
          }
          if (status === 'SUBSCRIBED') { first = false; clearTimeout(timer); resolve() }
          if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
            first = false
            clearTimeout(timer)
            reject(new Error(/unauthorized|policy|denied/i.test(e?.message || '')
              ? 'Odaya giriş izni yok. Sunucuda call_realtime.sql çalıştırılmış olmalı.'
              : e?.message || 'Odaya bağlanılamadı.'))
          }
        })
      })

      // 3) Doluluk kontrolü: presence'ın ilk hâli gelsin diye kısa bekle
      await new Promise((r) => setTimeout(r, 600))
      const others = Object.keys(ch.presenceState()).filter((k) => k !== R.peerId).length
      if (others >= MAX_PEOPLE) throw new Error(`Oda dolu (en fazla ${MAX_PEOPLE} kişi).`)

      await ch.track(myMeta())
      R.statusTimer = setInterval(() => { R.channel?.track(myMeta()).catch(() => {}); heal() }, STATUS_EVERY_MS)
      setGroupId(gid); setGroupName(gname); setJoinedAt(Date.now()); setNet('ok')
    } catch (e) {
      setErr(/NotAllowed|Permission/i.test(String(e)) ? 'Kamera/mikrofon izni verilmedi.' : errText(e))
      cleanup()
    } finally {
      setJoining(false)
    }
  }, [R, cleanup, onSignal, onPresence, myMeta, userId, heal])

  const toggleMic = useCallback(() => {
    R.mic = !R.mic
    R.local?.getAudioTracks().forEach((t) => { t.enabled = R.mic })
    setMic(R.mic); R.channel?.track(myMeta()).catch(() => {})
  }, [R, myMeta])

  const toggleCam = useCallback(() => {
    if (!R.camTrack) return
    R.cam = !R.cam
    R.camTrack.enabled = R.cam
    setCam(R.cam); R.channel?.track(myMeta()).catch(() => {})
  }, [R, myMeta])

  // Ekran paylaşımı: bağlantıyı yeniden kurmadan görüntü kaynağını değiştirir
  const replaceVideo = useCallback(async (track: MediaStreamTrack | null) => {
    for (const pc of R.pcs.values()) {
      const sender = pc.getSenders().find((s) => s.track?.kind === 'video' || (!s.track && s.dtmf === null))
      if (sender) await sender.replaceTrack(track).catch(() => {})
      capBitrate(pc)
    }
  }, [R, capBitrate])

  const stopScreen = useCallback(async () => {
    R.screenTrack?.stop(); R.screenTrack = null; R.screen = false
    await replaceVideo(R.camTrack)
    setScreen(false); R.channel?.track(myMeta()).catch(() => {})
  }, [R, replaceVideo, myMeta])

  const toggleScreen = useCallback(async () => {
    if (R.screen) { await stopScreen(); return }
    try {
      const ds = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: { ideal: 10, max: 15 } }, audio: false })
      const t = ds.getVideoTracks()[0]
      t.contentHint = 'detail'
      t.onended = () => { if (R.screenTrack === t) stopScreen() }
      R.screenTrack = t; R.screen = true
      await replaceVideo(t)
      setScreen(true); R.channel?.track(myMeta()).catch(() => {})
    } catch (e) {
      if (!/NotAllowed|AbortError/i.test(String(e))) setErr('Ekran paylaşılamadı: ' + errText(e))
    }
  }, [R, replaceVideo, stopScreen, myMeta])

  // Uygulama kapanırken ya da çıkış yapılırken odadan düzgünce ayrıl
  useEffect(() => {
    const bye = () => { R.channel?.untrack() }
    const online = () => { setTimeout(heal, 1500) } // internet geri geldi: beklemeden onar
    window.addEventListener('beforeunload', bye)
    window.addEventListener('online', online)
    return () => { window.removeEventListener('beforeunload', bye); window.removeEventListener('online', online); cleanup() }
  }, [R, cleanup, heal])

  return {
    groupId, groupName, joining, err, setErr, local, peers, mic, cam, screen, net, joinedAt,
    screenTrack: screen ? R.screenTrack : null,
    join, leave, toggleMic, toggleCam, toggleScreen
  }
}

export type Call = ReturnType<typeof useCall>

/** Gruplar ekranı için: bir grubun odasında şu an kaç kişi var (odaya girmeden, sadece bakar). */
export function useRoomPeek(groupId: string | null, enabled = true) {
  const [count, setCount] = useState(0)
  const [names, setNames] = useState<string[]>([])
  useEffect(() => {
    if (!groupId || !enabled) { setCount(0); setNames([]); return }
    let ch: RealtimeChannel | null = null
    let alive = true
    ;(async () => {
      await supabase.realtime.setAuth()
      if (!alive) return
      ch = supabase.channel(`call:${groupId}`, { config: { private: true } })
      ch.on('presence', { event: 'sync' }, () => {
        const st = ch!.presenceState<Meta>()
        const list = Object.values(st).map((v) => v[0]?.name).filter(Boolean) as string[]
        setCount(list.length); setNames(list)
      })
      ch.subscribe()
    })()
    return () => {
      alive = false
      // Odaya girilirken bu kanal zaten kapatılmış olabilir; o zaman dokunma (aynı adlı oda kanalını da silerdi)
      if (ch && supabase.getChannels().includes(ch)) dropChannel(ch)
    }
  }, [groupId, enabled])
  return { count, names }
}
