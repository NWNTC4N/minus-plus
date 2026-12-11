import { useEffect, useRef, useState } from 'react'
import { RoomScene, type RoomMood, type RoomView } from './RoomScene'

// Pencerenin arkasını kaplayan 3B oda. Ekran kartı/WebGL yoksa düz bir gradyana düşer.
export function Room({ view, mood, cameraOn = false }: { view: RoomView; mood: RoomMood; cameraOn?: boolean }) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const sceneRef = useRef<RoomScene | null>(null)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    if (!canvasRef.current) return
    try {
      sceneRef.current = new RoomScene(canvasRef.current)
    } catch (e) {
      console.warn('3B oda açılamadı:', e)
      setFailed(true)
    }
    return () => { sceneRef.current?.dispose(); sceneRef.current = null }
  }, [])

  useEffect(() => { sceneRef.current?.setView(view) }, [view])
  useEffect(() => { sceneRef.current?.setMood(mood) }, [mood])
  useEffect(() => { sceneRef.current?.setCameraOn(cameraOn) }, [cameraOn])

  return (
    <div className={`room room-${mood} ${failed ? 'room-flat' : ''}`} aria-hidden="true">
      <canvas ref={canvasRef} />
      <div className="room-vignette" />
    </div>
  )
}
