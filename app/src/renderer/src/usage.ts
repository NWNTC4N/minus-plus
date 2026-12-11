// Tanınmayan programlar ve sitelerde geçen süre (haftalık). Ayarlarda "bunlar ne?" diye sorulur.
// Sadece bu bilgisayarda tutulur; sunucuya gitmez.

const KEY = 'eksi.unknown.v1'

interface Entry { label: string; sec: number }
type Store = { week: string; items: Record<string, Entry> }

function weekKey(d = new Date()): string {
  const m = new Date(d)
  m.setHours(0, 0, 0, 0)
  m.setDate(m.getDate() - ((m.getDay() + 6) % 7)) // Pazartesi
  return m.toISOString().slice(0, 10)
}

function load(): Store {
  try {
    const s = JSON.parse(localStorage.getItem(KEY) || 'null') as Store | null
    if (s && s.week === weekKey()) return s
  } catch { /* bozuk */ }
  return { week: weekKey(), items: {} }
}

let store = load()
let dirty = 0

/** Her saniye çağrılır: öndeki tanınmayan pencereye 1 sn ekle */
export function addUnknown(key: string, label: string, sec = 1): void {
  if (store.week !== weekKey()) store = { week: weekKey(), items: {} }
  const e = store.items[key] || { label, sec: 0 }
  e.sec += sec
  e.label = label
  store.items[key] = e
  if (++dirty >= 15) flush() // 15 sn'de bir kaydet
}

export function flush(): void {
  dirty = 0
  try { localStorage.setItem(KEY, JSON.stringify(store)) } catch { /* dolu */ }
}

/** En çok zaman geçirilen tanınmayanlar (en az 1 dk) */
export function topUnknown(n = 12): { key: string; label: string; sec: number }[] {
  return Object.entries(store.items)
    .map(([key, e]) => ({ key, ...e }))
    .filter((e) => e.sec >= 60)
    .sort((a, b) => b.sec - a.sec)
    .slice(0, n)
}

export function removeUnknown(key: string): void {
  delete store.items[key]
  flush()
}
