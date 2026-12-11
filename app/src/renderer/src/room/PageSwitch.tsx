import { useEffect, useRef, useState, type ReactNode } from 'react'

// Sekme değişince eski sayfa derinliğe doğru savrulup kaybolur, yenisi kameranın döndüğü yönden gelir.
// Ayrılan sayfa aynı anahtarla tutulduğu için yeniden kurulmaz (sunucuya tekrar istek atmaz).
// Arka arkaya hızlı tıklamada önceki geçiş yerini yenisine bırakır; içerik animasyonun bitmesini beklemez.
interface Leaving { id: string; node: ReactNode; dir: number }

export function PageSwitch({ id, index, children }: { id: string; index: number; children: ReactNode }) {
  const [cur, setCur] = useState({ id, index, dir: 0 })
  const [leaving, setLeaving] = useState<Leaving | null>(null)
  const lastNode = useRef<ReactNode>(children)

  // Sekme değiştiyse geçişi render sırasında başlat (eski sayfa bir an bile kaldırılmasın)
  if (cur.id !== id) {
    const dir = index > cur.index ? 1 : -1
    setLeaving({ id: cur.id, node: lastNode.current, dir })
    setCur({ id, index, dir })
  }

  useEffect(() => { lastNode.current = children })
  useEffect(() => {
    if (!leaving) return
    const t = setTimeout(() => setLeaving(null), 420)
    return () => clearTimeout(t)
  }, [leaving])

  const enter = cur.dir === 0 ? 'page-first' : cur.dir > 0 ? 'from-right' : 'from-left'
  return (
    <div className="stage">
      {leaving && leaving.id !== id && (
        <div key={leaving.id} className={`page page-leave ${leaving.dir > 0 ? 'to-left' : 'to-right'}`} aria-hidden="true" inert>
          {leaving.node}
        </div>
      )}
      <div key={id} className={`page ${enter}`}>
        {children}
      </div>
    </div>
  )
}
