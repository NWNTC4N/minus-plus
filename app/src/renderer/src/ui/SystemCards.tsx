// Sistemle ilgili kartlar: macOS izin rehberi ve güncelleme bildirimi.
import { useEffect, useState } from 'react'
import type { PermStatus, UpdateInfo } from '../types'

function MacPermissions() {
  const [st, setSt] = useState<PermStatus | null>(null)
  const [asked, setAsked] = useState(false)

  useEffect(() => {
    let alive = true
    const check = () => window.eksi.permStatus?.().then((s) => { if (alive) setSt(s) }).catch(() => {})
    check()
    const t = setInterval(check, 3000) // kullanıcı Sistem Ayarları'nda izni açınca kart kendiliğinden değişsin
    return () => { alive = false; clearInterval(t) }
  }, [])

  if (!st || st.platform !== 'darwin') return null
  const screenOk = st.screen === 'granted'
  const needRelaunch = screenOk && !st.windowTitles
  const camDenied = st.camera === 'denied'
  const micDenied = st.microphone === 'denied'
  if (screenOk && !needRelaunch && !camDenied && !micDenied) return null

  return (
    <div className="sys-card" role="region" aria-label="macOS izinleri">
      {!screenOk && (
        <>
          <b>Sayacın çalışması için bir izin gerekiyor</b>
          <p>
            Hangi program ya da sitenin açık olduğunu görebilmem için macOS'un <b>Ekran Kaydı</b> izni lazım.
            Ekranın kaydedilmez, hiçbir yere gönderilmez; sadece pencere başlıkları okunur.
          </p>
          <ol>
            <li>Aşağıdaki düğmeye bas, açılan pencerede <b>Sistem Ayarları'nı Aç</b>'ı seç.</li>
            <li>Listede <b>Minus+</b>'ı aç (yoksa <b>+</b> ile Uygulamalar klasöründen ekle).</li>
            <li>Mac "çık ve yeniden aç" derse kabul et; demezse buraya dönüp yeniden başlat.</li>
          </ol>
          <div className="inline">
            <button className="primary" onClick={async () => {
              await window.eksi.requestScreen()
              setAsked(true)
              window.eksi.openPermSettings('screen')
            }}>{asked ? 'Ayarları tekrar aç' : 'İzin ver'}</button>
            {asked && <button onClick={() => window.eksi.relaunch()}>Yeniden başlat</button>}
          </div>
        </>
      )}
      {needRelaunch && (
        <>
          <b>İzin verildi, son bir adım</b>
          <p>macOS bu izni uygulama yeniden açılınca etkinleştiriyor.</p>
          <button className="primary" onClick={() => window.eksi.relaunch()}>Yeniden başlat</button>
        </>
      )}
      {(camDenied || micDenied) && (
        <p className="sys-line">
          {camDenied && micDenied ? 'Kamera ve mikrofon' : camDenied ? 'Kamera' : 'Mikrofon'} izni kapalı.
          Kamera takibi ve görüntülü oda için{' '}
          <button className="link" onClick={() => window.eksi.openPermSettings(camDenied ? 'camera' : 'microphone')}>Sistem Ayarları'ndan aç</button>.
        </p>
      )}
    </div>
  )
}

function UpdateBanner() {
  const [u, setU] = useState<UpdateInfo | null>(null)
  useEffect(() => window.eksi.onUpdate?.(setU), [])
  if (!u) return null
  return (
    <div className="sys-card update" role="status">
      <span>{u.kind === 'ready' ? `Yeni sürüm hazır (v${u.version})` : `Yeni sürüm çıktı (v${u.version})`}</span>
      {u.kind === 'ready'
        ? <button className="primary" onClick={() => window.eksi.installUpdate()}>Yeniden başlat</button>
        : <button className="primary" onClick={() => u.url && window.eksi.openUrl(u.url)}>İndir</button>}
      <button className="link" onClick={() => setU(null)} aria-label="Kapat">Sonra</button>
    </div>
  )
}

export function SystemCards() {
  return (
    <>
      <UpdateBanner />
      <MacPermissions />
    </>
  )
}
