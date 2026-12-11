// Kamera ölçümlerinden "ders çalışıyor mu?" kararı veren saf mantık.
// Burada kamera, model ya da React yok: sadece sayılar girer, durum çıkar.
// Bu sayede eşikleri değiştirip ne olacağını kolayca deneyebiliriz.

/** Bir karede (frame) ölçülenler. */
export interface Sample {
  t: number          // ölçüm zamanı (ms, performance.now())
  face: boolean      // kamerada yüz var mı
  yaw: number        // kafanın sağa-sola dönme açısı (derece)
  pitch: number      // kafanın aşağı-yukarı eğilme açısı (derece)
  roll: number       // kafanın omuza doğru yatma açısı (derece)
  eye: number        // göz kapanma oranı, 0 = tam açık, 1 = tam kapalı (iki gözün ortalaması)
  phone: number      // telefon tespit güveni, 0 = yok, 1 = kesin var
}

/** Ayarlanabilir eşikler. Varsayılanlar başlangıç tahmini; kamerayla deneyerek oturtacağız. */
export interface AttentionConfig {
  yawLimit: number     // kalibrasyon açısından en fazla kaç derece sağa/sola dönülebilir
  pitchLimit: number   // kalibrasyon açısından en fazla kaç derece aşağı/yukarı eğilebilir
  eyeClosed: number    // göz kapanma oranı bunun üstündeyse "gözler kapalı" say
  phoneScore: number   // telefon güveni bunun üstündeyse "telefon var" say
  absentSec: number    // yüz bu kadar saniye görünmezse "masada değil"
  phoneSec: number     // telefon bu kadar saniye görünürse "telefonda"
  sleepSec: number     // gözler bu kadar saniye kapalıysa "uyukluyor"
  awaySec: number      // kafa bu kadar saniye sınır dışındaysa "başka yere bakıyor"
}

export const DEFAULT_CONFIG: AttentionConfig = {
  yawLimit: 30,
  pitchLimit: 35,
  eyeClosed: 0.55,
  phoneScore: 0.45,
  absentSec: 5,
  phoneSec: 0.4,      // telefon yüksek öncelikli: iki ardışık tespit yeter (tek karelik yanlış alarmı süzer)
  sleepSec: 4,
  awaySec: 4
}

/** Kalibrasyon: kullanıcının "normal çalışma" duruşundaki ortalama kafa açısı. */
export interface Baseline { yaw: number; pitch: number }

export type AttentionState = 'focused' | 'away' | 'phone' | 'sleep' | 'absent'

export const STATE_LABELS: Record<AttentionState, string> = {
  focused: 'Odaklı',
  away: 'Başka yere bakıyor',
  phone: 'Telefonda',
  sleep: 'Uyukluyor',
  absent: 'Masada değil'
}

/** Kararın gerekçesi: hangi koşul ne zamandır sürüyor. Ekranda göstermek için. */
export interface Verdict {
  state: AttentionState
  dYaw: number            // kalibrasyondan sapma (derece)
  dPitch: number
  held: Record<Exclude<AttentionState, 'focused'>, number> // her koşul kaç saniyedir sürüyor (0 = sürmüyor)
}

/**
 * Durum makinesi. Her karede update() çağrılır.
 * Bir koşulun anlık olarak doğru olması yetmez; ayarlanan süre boyunca kesintisiz sürmesi gerekir.
 * Örnek: Bir an yana bakmak "başka yere bakıyor" değildir; awaySec saniye boyunca bakmak öyledir.
 * Bu, elektronikteki "debounce" (kontak sıçramasını süzme) ile aynı fikir.
 */
export class AttentionTracker {
  private since: Partial<Record<Exclude<AttentionState, 'focused'>, number>> = {}

  constructor(public cfg: AttentionConfig, public base: Baseline = { yaw: 0, pitch: 0 }) {}

  reset(): void { this.since = {} }

  update(s: Sample): Verdict {
    const c = this.cfg
    const dYaw = s.face ? s.yaw - this.base.yaw : 0
    const dPitch = s.face ? s.pitch - this.base.pitch : 0

    // Anlık koşullar (bu karede doğru mu?)
    const now = {
      absent: !s.face,
      phone: s.phone >= c.phoneScore,
      sleep: s.face && s.eye >= c.eyeClosed,
      away: s.face && (Math.abs(dYaw) > c.yawLimit || Math.abs(dPitch) > c.pitchLimit)
    }

    // Her koşul için "ne zamandan beri doğru" zamanını tut; yanlış olunca sıfırla
    const held = { absent: 0, phone: 0, sleep: 0, away: 0 }
    for (const k of Object.keys(now) as (keyof typeof now)[]) {
      if (now[k]) {
        if (this.since[k] === undefined) this.since[k] = s.t
        held[k] = (s.t - this.since[k]!) / 1000
      } else {
        delete this.since[k]
      }
    }

    // Öncelik sırası: telefon > masada değil > uyku > başka yere bakma > odaklı
    // Telefon en üstte: telefona bakarken yüz kameradan çıksa bile karar "telefonda" olmalı.
    let state: AttentionState = 'focused'
    if (now.phone && held.phone >= c.phoneSec) state = 'phone'
    else if (now.absent && held.absent >= c.absentSec) state = 'absent'
    else if (now.sleep && held.sleep >= c.sleepSec) state = 'sleep'
    else if (now.away && held.away >= c.awaySec) state = 'away'

    return { state, dYaw, dPitch, held }
  }
}

/**
 * MediaPipe'ın verdiği 4x4 dönüşüm matrisinden kafa açılarını (derece) çıkarır.
 * Matris sütun öncelikli (column-major) saklanır: R[satır][sütun] = m[sütun*4 + satır].
 * Sol üstteki 3x3 kısım dönme (rotation) matrisidir; ondan Euler açıları hesaplanır.
 * İşaretler (sağ mı sol mu) kameraya göre ters çıkabilir; kalibrasyon farkı aldığı için
 * sınır kontrolünü etkilemez.
 */
export function headPose(m: number[]): { yaw: number; pitch: number; roll: number } {
  const deg = 180 / Math.PI
  const r20 = m[2], r21 = m[6], r22 = m[10], r10 = m[1], r00 = m[0]
  return {
    yaw: Math.asin(Math.max(-1, Math.min(1, -r20))) * deg,
    pitch: Math.atan2(r21, r22) * deg,
    roll: Math.atan2(r10, r00) * deg
  }
}

/** Gürültülü ölçümleri yumuşatmak için üstel ortalama (alçak geçiren filtre). a: 0..1, büyük = hızlı tepki. */
export function ema(prev: number | null, x: number, a = 0.35): number {
  return prev === null ? x : prev + a * (x - prev)
}
