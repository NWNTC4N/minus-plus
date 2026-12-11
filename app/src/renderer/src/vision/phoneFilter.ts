// Telefon tespitlerindeki yanlış alarmları süzen filtreler.
// Sorun: model, arka plandaki tablo gibi dikdörtgen ve koyu nesneleri de bazen "telefon" sanıyor.
// İki çözüm:
//  1) Sabit nesne filtresi: Dizüstü kamerası yerinde durduğu için duvardaki tablo görüntüde
//     piksel piksel aynı yerde kalır. Elde tutulan telefon ise el titremesiyle sürekli biraz oynar.
//     Bir kutu birkaç saniye boyunca neredeyse hiç kıpırdamıyorsa onu "sabit nesne" sayıp yoksayarız.
//     Ama telefonu elini masaya dayayıp sabit tutan biri de "kıpırdamıyor" görünür. Bu yüzden
//     kutunun içinde ya da hemen yanında bir el varsa telefon ELDE demektir: asla sabit sayılmaz,
//     daha önce yanlışlıkla "sabit" öğrenildiyse o öğrenme de silinir.
//  2) Yoksayılan bölgeler: Kullanıcı "bu telefon değil" dediği kutuyu kalıcı olarak işaretler.
// Kutular 0..1 arasına normalize edilir (kameranın çözünürlüğünden bağımsız olsun diye).

export interface Box { x: number; y: number; w: number; h: number }
export interface Detection extends Box { s: number }
export type Why = 'ok' | 'static' | 'ignored'
export interface Judged extends Detection { why: Why }

/** İki kutunun örtüşme oranı (Intersection over Union): 1 = aynı kutu, 0 = hiç örtüşmüyor. */
export function iou(a: Box, b: Box): number {
  const x1 = Math.max(a.x, b.x), y1 = Math.max(a.y, b.y)
  const x2 = Math.min(a.x + a.w, b.x + b.w), y2 = Math.min(a.y + a.h, b.y + b.h)
  const inter = Math.max(0, x2 - x1) * Math.max(0, y2 - y1)
  const union = a.w * a.h + b.w * b.h - inter
  return union > 0 ? inter / union : 0
}

export interface PhoneFilterConfig {
  staticOn: boolean     // sabit nesne filtresi açık mı
  staticSec: number     // bu kadar saniye kıpırdamayan kutu sabit sayılır
  staticIou: number     // "kıpırdamadı" demek için gereken en düşük örtüşme (model gürültüsü yüzünden 1 olamaz)
  ignoreIou: number     // yoksayılan bölgeyle bu kadar örtüşen kutu yoksayılır
}

export interface Point { x: number; y: number }

/** Elin herhangi bir noktası, kenarlarından %25 büyütülmüş kutunun içinde mi? */
export function handHolds(box: Box, hands: Point[][]): boolean {
  const mx = box.w * 0.25, my = box.h * 0.25
  const x1 = box.x - mx, x2 = box.x + box.w + mx, y1 = box.y - my, y2 = box.y + box.h + my
  return hands.some((h) => h.some((p) => p.x >= x1 && p.x <= x2 && p.y >= y1 && p.y <= y2))
}

export const DEFAULT_PHONE_FILTER: PhoneFilterConfig = { staticOn: true, staticSec: 3, staticIou: 0.85, ignoreIou: 0.5 }

interface Track { hist: { t: number; box: Box }[]; lastSeen: number }

export class PhoneFilter {
  private tracks: Track[] = []
  /** Bu oturumda sabit olduğu anlaşılan kutular. Nesne bir an kaybolup geri gelse de hemen yoksayılır. */
  learned: Box[] = []

  constructor(public cfg: PhoneFilterConfig = DEFAULT_PHONE_FILTER, public ignored: Box[] = []) {}

  reset(): void { this.tracks = []; this.learned = [] }

  /**
   * Her telefon modeli çalıştığında çağrılır; her tespitin geçerli olup olmadığını döner.
   * hands: görüntüdeki ellerin noktaları (0..1). Elde tutulan telefon sabit sayılmaz.
   */
  judge(dets: Detection[], t: number, hands: Point[][] = []): Judged[] {
    const windowMs = this.cfg.staticSec * 1000
    // Uzun süre görülmeyen izleri unut (nesne kaybolduysa geçmişi sıfırlansın)
    this.tracks = this.tracks.filter((tr) => t - tr.lastSeen < 800)

    return dets.map((d) => {
      // 1) Kullanıcının yoksaydığı bir bölge mi?
      if (this.ignored.some((g) => iou(g, d) >= this.cfg.ignoreIou)) return { ...d, why: 'ignored' as Why }

      const held = handHolds(d, hands)
      if (held) {
        // Elde tutuluyor: bu bölge daha önce yanlışlıkla "sabit" öğrenildiyse unut
        this.learned = this.learned.filter((g) => iou(g, d) < this.cfg.ignoreIou)
      } else if (this.cfg.staticOn && this.learned.some((g) => iou(g, d) >= this.cfg.ignoreIou)) {
        return { ...d, why: 'static' as Why }
      }

      // 2) Bu tespiti önceki bir ize (track) bağla: son kutusuyla en çok örtüşen iz
      let best: Track | null = null, bestIou = 0.3
      for (const tr of this.tracks) {
        const o = iou(tr.hist[tr.hist.length - 1].box, d)
        if (o > bestIou) { best = tr; bestIou = o }
      }
      if (!best) { best = { hist: [], lastSeen: t }; this.tracks.push(best) }
      best.hist.push({ t, box: d })
      best.lastSeen = t
      best.hist = best.hist.filter((h) => t - h.t <= windowMs + 500)

      // 3) Pencerenin tamamı boyunca görülmüş ve hiç kıpırdamamışsa sabit nesnedir
      if (held) best.hist = [{ t, box: d }] // elde: hareketsizlik sayacını sıfırla
      if (this.cfg.staticOn && !held && best.hist.length >= 3 && t - best.hist[0].t >= windowMs) {
        const still = best.hist.every((h) => iou(h.box, d) >= this.cfg.staticIou)
        if (still) {
          this.learned.push({ x: d.x, y: d.y, w: d.w, h: d.h })
          return { ...d, why: 'static' as Why }
        }
      }
      return { ...d, why: 'ok' as Why }
    })
  }
}
