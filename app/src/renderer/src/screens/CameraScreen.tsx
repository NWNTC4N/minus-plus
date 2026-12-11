// Kamera sekmesi: kamera motorunun (useCamera) canlı görüntüsü, ölçümleri ve ayarları.
// Motor uygulamanın üst katmanında çalışır; bu sekmeden çıkınca kamera kapanmaz.

import { useEffect, useRef } from 'react'
import { DEFAULT_CONFIG, STATE_LABELS, type AttentionConfig } from '../vision/attention'
import type { Camera } from '../vision/useCamera'

export function CameraScreen({ cam }: { cam: Camera }) {
  const videoRef = useRef<HTMLVideoElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const { running, loading, err, live, log, cfg, setCfg, base, calibrating, delegate } = cam

  // Önizlemeyi motora bağla (kamera açılınca/kapanınca yeniden), sekmeden çıkınca çöz
  useEffect(() => {
    cam.attachPreview(videoRef.current, canvasRef.current)
    return () => cam.attachPreview(null, null)
  }, [running, cam.attachPreview])

  const set = (k: keyof AttentionConfig) => (e: React.ChangeEvent<HTMLInputElement>) =>
    setCfg({ ...cfg, [k]: Number(e.target.value) })

  // Şu an ekranda görünen geçerli tespitleri "telefon değil" diye kalıcı olarak işaretle
  const visibleOk = (live?.boxes || []).filter((b) => b.why === 'ok' && b.s >= cfg.phoneScore * 0.5)
  function ignoreVisible() {
    cam.setIgnored([...cam.ignored, ...visibleOk.map(({ x, y, w, h }) => ({ x, y, w, h }))])
  }

  const v = live?.verdict
  const s = live?.sample
  const g = live?.gesture

  return (
    <div className="camera">
      <p className="hint">Görüntü sadece bu bilgisayarda işlenir; hiçbir yere gönderilmez ve kaydedilmez. Bu sekmeden çıksan da kamera açık kalır.</p>

      <div className={`cam-view ${running ? '' : 'off'}`}>
        <video ref={videoRef} muted playsInline />
        <canvas ref={canvasRef} />
        {!running && <div className="cam-off">{loading ? 'Kamera ve modeller açılıyor…' : 'Kamera kapalı'}</div>}
        {calibrating > 0 && <div className="cam-calib">Normal çalışma duruşunda kal… {calibrating}</div>}
        {g && g.progress > 0 && g.progress < 1 && <div className="cam-gesture"><div style={{ width: `${g.progress * 100}%` }} /></div>}
      </div>

      <div className="buttons">
        {!running
          ? <button className="primary" disabled={loading} onClick={cam.start}>Kamerayı aç</button>
          : <button onClick={cam.stop}>Kamerayı kapat</button>}
        <button disabled={!running || calibrating > 0} onClick={cam.calibrate}>Kalibre et</button>
      </div>
      {err && <p className="error">{err}</p>}

      <label className="check"><input type="checkbox" checked={cam.gestureOn} onChange={(e) => cam.setGestureOn(e.target.checked)} /> İki elle ✌️✌️ yapınca mola ↔ çalışma</label>
      <label className="check"><input type="checkbox" checked={cam.phoneAlert} onChange={(e) => cam.setPhoneAlert(e.target.checked)} /> Kamerada telefon görülünce hemen alarm çal</label>
      <label className="check"><input type="checkbox" checked={cam.staticOn} onChange={(e) => cam.setStaticOn(e.target.checked)} /> Hiç kıpırdamayan nesneleri yoksay (duvardaki tablo, raftaki kutu…)</label>
      {running && visibleOk.length > 0 && (
        <button className="small-btn" onClick={ignoreVisible}>Bu kutu telefon değil, burayı yoksay</button>
      )}
      {cam.ignored.length > 0 && (
        <p className="hint">{cam.ignored.length} yoksayılan bölge · <button className="link" onClick={() => cam.setIgnored([])}>temizle</button></p>
      )}

      {running && v && s && g && (
        <section className={`card cam-state st-${v.state}`}>
          <div className="cam-big">{STATE_LABELS[v.state]}</div>
          <Meter label="Yüz" value={s.face ? 'görünüyor' : `yok (${v.held.absent.toFixed(1)} sn)`} ratio={s.face ? 0 : v.held.absent / cfg.absentSec} />
          <Meter label="Sağ-sol (yaw)" value={`${v.dYaw.toFixed(0)}° / ±${cfg.yawLimit}°`} ratio={Math.abs(v.dYaw) / cfg.yawLimit} />
          <Meter label="Aşağı-yukarı (pitch)" value={`${v.dPitch.toFixed(0)}° / ±${cfg.pitchLimit}°`} ratio={Math.abs(v.dPitch) / cfg.pitchLimit} />
          <Meter label="Göz kapanma" value={`${(s.eye * 100).toFixed(0)}% / ${(cfg.eyeClosed * 100).toFixed(0)}%`} ratio={s.eye / cfg.eyeClosed} />
          <Meter label="Telefon" value={`${(s.phone * 100).toFixed(0)}% / ${(cfg.phoneScore * 100).toFixed(0)}%`} ratio={s.phone / cfg.phoneScore} />
          {cam.gestureOn && (
            <Meter label="Eller (✌️ yapan / görünen)" value={`${g.twos} / ${g.hands}`} ratio={g.progress} good />
          )}
          <p className="hint">
            {live.fps.toFixed(0)} FPS · {delegate === 'GPU' ? 'ekran kartı' : 'işlemci'} · kalibrasyon: yaw {base.yaw.toFixed(0)}°, pitch {base.pitch.toFixed(0)}°
          </p>
        </section>
      )}

      {log.length > 0 && (
        <section className="card">
          <h3>Son değişiklikler</h3>
          <ul className="winlist">
            {log.map((l, i) => <li key={i}><span className="mono">{l.at}</span><span className={l.ok ? 'pos' : 'neg'}>{l.text}</span></li>)}
          </ul>
        </section>
      )}

      <section className="card">
        <details>
          <summary>Eşikler (değiştir, sonucu canlı gör)</summary>
          <Slider label="Sağ-sol sınırı" unit="°" min={10} max={60} step={1} value={cfg.yawLimit} onChange={set('yawLimit')} />
          <Slider label="Aşağı-yukarı sınırı" unit="°" min={10} max={60} step={1} value={cfg.pitchLimit} onChange={set('pitchLimit')} />
          <Slider label="Göz kapalı eşiği" unit="" min={0.2} max={0.9} step={0.05} value={cfg.eyeClosed} onChange={set('eyeClosed')} />
          <Slider label="Telefon güven eşiği" unit="" min={0.2} max={0.9} step={0.05} value={cfg.phoneScore} onChange={set('phoneScore')} />
          <Slider label="Başka yere bakma süresi" unit=" sn" min={1} max={15} step={0.5} value={cfg.awaySec} onChange={set('awaySec')} />
          <Slider label="Telefon süresi" unit=" sn" min={0} max={5} step={0.1} value={cfg.phoneSec} onChange={set('phoneSec')} />
          <Slider label="Uyuklama süresi" unit=" sn" min={1} max={15} step={0.5} value={cfg.sleepSec} onChange={set('sleepSec')} />
          <Slider label="Masada değil süresi" unit=" sn" min={1} max={30} step={1} value={cfg.absentSec} onChange={set('absentSec')} />
          <button className="link" onClick={() => setCfg(DEFAULT_CONFIG)}>Varsayılanlara dön</button>
        </details>
      </section>
    </div>
  )
}

function Meter({ label, value, ratio, good }: { label: string; value: string; ratio: number; good?: boolean }) {
  const pct = Math.min(100, Math.max(0, ratio * 100))
  return (
    <div className="meter">
      <div className="meter-top"><span className="lbl">{label}</span><span className="mono">{value}</span></div>
      <div className="meter-bar"><div style={{ width: `${pct}%` }} className={good ? 'gesture' : ratio >= 1 ? 'over' : ''} /></div>
    </div>
  )
}

function Slider(p: { label: string; unit: string; min: number; max: number; step: number; value: number; onChange: (e: React.ChangeEvent<HTMLInputElement>) => void }) {
  return (
    <label>
      <span className="meter-top"><span>{p.label}</span><span className="mono">{p.value}{p.unit}</span></span>
      <input type="range" min={p.min} max={p.max} step={p.step} value={p.value} onChange={p.onChange} />
    </label>
  )
}
