// İki elle "✌️✌️" (her elde işaret + orta parmak açık, yüzük + serçe kapalı) hareketini algılar.
// İki kaynak birlikte kullanılır:
//  1) MediaPipe Gesture Recognizer'ın hazır "Victory" sınıfı
//  2) Eklem noktalarından kendi kuralımız (model emin olamadığında yedek)

export interface P3 { x: number; y: number; z?: number }

// MediaPipe el noktalarının numaraları: 0 bilek, her parmak için MCP (kök) - PIP - DIP - TIP (uç)
const WRIST = 0
const FINGERS = {
  index: { pip: 6, tip: 8 },
  middle: { pip: 10, tip: 12 },
  ring: { pip: 14, tip: 16 },
  pinky: { pip: 18, tip: 20 }
}

function dist(a: P3, b: P3): number { return Math.hypot(a.x - b.x, a.y - b.y) }

/** Parmak açık mı? Ucu bilekten, orta ekleminden belirgin şekilde uzaksa açıktır. Elin dönüşünden bağımsız. */
function extended(h: P3[], f: { pip: number; tip: number }): boolean {
  return dist(h[WRIST], h[f.tip]) > dist(h[WRIST], h[f.pip]) * 1.15
}

/** Tek bir el "2" yapıyor mu? */
export function isTwo(landmarks: P3[], gesture?: { name: string; score: number }): boolean {
  if (gesture && gesture.name === 'Victory' && gesture.score >= 0.6) return true
  if (landmarks.length < 21) return false
  return extended(landmarks, FINGERS.index) && extended(landmarks, FINGERS.middle)
    && !extended(landmarks, FINGERS.ring) && !extended(landmarks, FINGERS.pinky)
}

/**
 * Hareketi bir "tetiğe" çevirir:
 *  - iki el birlikte holdMs boyunca "2" yapmalı (yanlışlıkla bir an görünmesi yetmez)
 *  - tetiklendikten sonra eller indirilmeden ikinci kez tetiklenmez (aç-kapa titremesi olmasın)
 *  - iki tetik arasında en az cooldownMs geçmeli
 * Elektronikteki histerezisli (Schmitt) tetikleyici gibi: bir kez geçince geri dönmesi için önce bırakılması gerekir.
 */
export class GestureTrigger {
  private since: number | null = null
  private armed = true
  private lastFire = -Infinity
  private releasedAt: number | null = null

  constructor(public holdMs = 800, public cooldownMs = 2500, public releaseMs = 400) {}

  /** Her ölçümde çağır. Tetik anında true döner. progress: 0..1, ekranda dolum çubuğu için. */
  update(both: boolean, t: number): { fired: boolean; progress: number } {
    if (!both) {
      this.since = null
      if (this.releasedAt === null) this.releasedAt = t
      if (!this.armed && t - this.releasedAt >= this.releaseMs) this.armed = true
      return { fired: false, progress: 0 }
    }
    this.releasedAt = null
    if (!this.armed) return { fired: false, progress: 1 }
    if (this.since === null) this.since = t
    const progress = Math.min(1, (t - this.since) / this.holdMs)
    if (progress >= 1 && t - this.lastFire >= this.cooldownMs) {
      this.armed = false
      this.lastFire = t
      this.since = null
      return { fired: true, progress: 1 }
    }
    return { fired: false, progress }
  }
}
