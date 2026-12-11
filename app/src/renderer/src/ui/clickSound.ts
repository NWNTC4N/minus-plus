// Tuşlara basınca çok kısa, yumuşak bir mekanik "tık". Ses dosyası yok, WebAudio ile üretilir.
// Ayarlardan kapatılabilir (localStorage: minus.clicks = '0').
let ctx: AudioContext | null = null

export function clicksEnabled(): boolean { return localStorage.getItem('minus.clicks') !== '0' }
export function setClicksEnabled(on: boolean) { localStorage.setItem('minus.clicks', on ? '1' : '0') }

function tick(freq: number, dur: number, gain: number) {
  if (!clicksEnabled()) return
  try {
    ctx ??= new AudioContext()
    const t = ctx.currentTime
    const o = ctx.createOscillator()
    const g = ctx.createGain()
    o.type = 'triangle'
    o.frequency.setValueAtTime(freq, t)
    o.frequency.exponentialRampToValueAtTime(freq * 0.5, t + dur)
    g.gain.setValueAtTime(gain, t)
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur)
    o.connect(g).connect(ctx.destination)
    o.start(t); o.stop(t + dur + 0.01)
  } catch { /* ses açılamadıysa sessiz geç */ }
}

// Bütün butonlara tek yerden: basınca alçak "tık", bırakınca daha ince "tık"
export function installClickSounds() {
  const isKey = (e: Event) => {
    const b = (e.target as HTMLElement | null)?.closest?.('button')
    return !!b && !b.disabled && !b.classList.contains('link')
  }
  document.addEventListener('pointerdown', (e) => { if (isKey(e)) tick(190, 0.05, 0.05) }, true)
  document.addEventListener('pointerup', (e) => { if (isKey(e)) tick(320, 0.035, 0.03) }, true)
}
