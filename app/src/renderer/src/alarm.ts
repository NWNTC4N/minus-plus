// Alarm sesleri ses dosyası olmadan, Web Audio ile anında üretilir (eklentidekiyle aynı).
let ctx: AudioContext | null = null

function tone(from: number, to: number, start: number, dur: number, vol: number, type: OscillatorType = 'square') {
  if (!ctx) return
  const o = ctx.createOscillator()
  const g = ctx.createGain()
  o.type = type
  o.frequency.setValueAtTime(from, start)
  if (to !== from) o.frequency.linearRampToValueAtTime(to, start + dur)
  g.gain.setValueAtTime(0.0001, start)
  g.gain.exponentialRampToValueAtTime(vol, start + 0.02)
  g.gain.setValueAtTime(vol, start + dur - 0.05)
  g.gain.exponentialRampToValueAtTime(0.0001, start + dur)
  o.connect(g).connect(ctx.destination)
  o.start(start)
  o.stop(start + dur + 0.02)
}

export function playAlarm(sound: string, volume: number): void {
  if (!ctx) ctx = new AudioContext()
  if (ctx.state === 'suspended') void ctx.resume()
  const v = Math.max(0.02, Math.min(1, volume)) * 0.5
  const t = ctx.currentTime + 0.05
  if (sound === 'beep') {
    for (let i = 0; i < 4; i++) tone(880, 880, t + i * 0.3, 0.18, v)
  } else if (sound === 'bell') {
    for (let i = 0; i < 2; i++) {
      tone(1320, 1320, t + i * 0.7, 0.6, v, 'sine')
      tone(660, 660, t + i * 0.7, 0.6, v * 0.6, 'sine')
    }
  } else {
    for (let i = 0; i < 3; i++) {
      tone(600, 1300, t + i * 0.9, 0.45, v, 'sawtooth')
      tone(1300, 600, t + i * 0.9 + 0.45, 0.45, v, 'sawtooth')
    }
  }
}

export function notify(title: string, body: string): void {
  try {
    const n = new Notification(title, { body, silent: true })
    n.onclick = () => window.eksi?.show()
  } catch { /* bildirim izni yok */ }
}
