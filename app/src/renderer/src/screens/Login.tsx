import { useState } from 'react'
import { supabase, errText } from '../supabase'

// E-postaya gelen tek kullanımlık kodla giriş. Şifre yok; hesap ilk girişte otomatik açılır.
export function Login() {
  const [email, setEmail] = useState('')
  const [code, setCode] = useState('')
  const [step, setStep] = useState<'email' | 'code'>('email')
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<string | null>(null)

  async function sendCode() {
    if (!/^\S+@\S+\.\S+$/.test(email.trim())) { setMsg('Geçerli bir e-posta yaz.'); return }
    setBusy(true); setMsg(null)
    const { error } = await supabase.auth.signInWithOtp({ email: email.trim(), options: { shouldCreateUser: true } })
    setBusy(false)
    if (error) setMsg(errText(error))
    else setStep('code')
  }

  async function verify() {
    setBusy(true); setMsg(null)
    const { error } = await supabase.auth.verifyOtp({ email: email.trim(), token: code.trim(), type: 'email' })
    setBusy(false)
    if (error) setMsg(errText(error))
  }

  return (
    <div className="center">
      <div className="logo-big">Minus<span>+</span></div>
      <p className="tagline">Ders çalışırken ileri, dikkat dağıtıcılarda geri sayan kronometre.</p>
      <div className="sum" aria-label="Örnek: 3 saat ders eksi 5 saat TikTok eşittir eksi 2 saat">
        <span><b className="pos">+3 sa</b> ders</span>
        <span><b className="neg">−5 sa</b> TikTok</span>
        <span className="total">= <b className="neg">−2:00:00</b></span>
      </div>
      {step === 'email' ? (
        <form className="card" onSubmit={(e) => { e.preventDefault(); sendCode() }}>
          <label>E-posta
            <input type="email" autoFocus value={email} onChange={(e) => setEmail(e.target.value)} placeholder="ornek@mail.com" />
          </label>
          <button className="primary" disabled={busy}>{busy ? 'Gönderiliyor…' : 'Giriş kodu gönder'}</button>
          <p className="hint">Şifre yok: e-postana gelen kodu gireceksin. Hesabın yoksa otomatik açılır.</p>
        </form>
      ) : (
        <form className="card" onSubmit={(e) => { e.preventDefault(); verify() }}>
          <p className="muted"><b>{email}</b> adresine bir kod gönderdik.</p>
          <label>Kod
            <input autoFocus inputMode="numeric" value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))}
              placeholder="123456" maxLength={10} className="code-input" />
          </label>
          <button className="primary" disabled={busy || code.length < 6}>{busy ? 'Kontrol ediliyor…' : 'Giriş yap'}</button>
          <button type="button" className="link" onClick={() => { setStep('email'); setCode('') }}>E-postayı değiştir</button>
        </form>
      )}
      {msg && <p className="error">{msg}</p>}
    </div>
  )
}
