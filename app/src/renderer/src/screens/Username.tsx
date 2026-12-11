import { useState } from 'react'
import { supabase, errText } from '../supabase'
import type { Profile } from '../types'

export function Username({ onDone }: { onDone: (p: Profile) => void }) {
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<string | null>(null)
  const valid = /^[a-z0-9_]{3,20}$/.test(name)

  async function save() {
    setBusy(true); setMsg(null)
    const { data, error } = await supabase.rpc('set_username', { p_username: name })
    setBusy(false)
    if (error) setMsg(errText(error))
    else onDone(data as Profile)
  }

  return (
    <div className="center">
      <div className="logo-big plain">Hoş geldin!</div>
      <form className="card" onSubmit={(e) => { e.preventDefault(); if (valid) save() }}>
        <label>Kullanıcı adı seç
          <input autoFocus value={name} onChange={(e) => setName(e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, ''))}
            placeholder="umut" maxLength={20} />
        </label>
        <p className="hint">Arkadaşların seni gruplarda bu adla görecek. 3–20 karakter: küçük harf, rakam, alt çizgi.</p>
        <button className="primary" disabled={!valid || busy}>{busy ? 'Kaydediliyor…' : 'Devam'}</button>
      </form>
      {msg && <p className="error">{msg}</p>}
    </div>
  )
}
