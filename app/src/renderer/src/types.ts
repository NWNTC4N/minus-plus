export type Activity = 'study' | 'distract' | 'idle' | 'off'

export interface SessionRow {
  id: string
  user_id: string
  started_at: string
  ended_at: string | null
  paused: boolean
  mode: 'study' | 'distract' | 'idle'
  mode_yt: boolean
  mode_camera: boolean
  mode_detail: string | null
  last_tick: string | null
  study_ms: number
  distract_ms: number
  yt_study_ms: number
  camera_ms: number
  updated_at: string
}

export interface Profile {
  id: string
  username: string | null
  display_name: string | null
  share_detail: boolean
}

export interface Group {
  id: string
  name: string
  invite_code: string
  owner_id: string
}

export interface BoardRow {
  user_id: string
  username: string | null
  display_name: string | null
  study_ms: number
  distract_ms: number
  yt_study_ms: number
  camera_ms: number
  live_mode: 'study' | 'distract' | 'idle' | null
  live_detail: string | null
  live_paused: boolean | null
  live_updated_at: string | null
}

export interface WindowInfo {
  app: string
  title: string
  path?: string  // programın kurulu olduğu dosya yolu (oyun klasörü kuralı için)
}

export interface ForegroundInfo extends WindowInfo {
  visible: WindowInfo[]  // ekranda görünen diğer pencereler (öndeki hariç)
  selfApp: string        // Eksi Saat'in kendi işlem adı ("electron" ya da "Eksi Saat")
  idleSec: number
  locked: boolean
  perm?: boolean         // macOS: pencere başlıkları okunabiliyor mu (Ekran Kaydı izni)
}

export interface PermStatus { platform: string; screen: string; camera: string; microphone: string; windowTitles: boolean }
export interface UpdateInfo { kind: 'ready' | 'available'; version: string; url?: string }

declare global {
  interface Window {
    eksi: {
      info: () => Promise<{ platform: string; hostname: string; version: string }>
      foreground: () => Promise<ForegroundInfo>
      onForeground: (cb: (fg: { app: string; title: string }) => void) => () => void
      onPower: (cb: (ev: string) => void) => () => void
      setTrayTooltip: (text: string) => void
      show: () => void
      getAutostart: () => Promise<boolean>
      setAutostart: (on: boolean) => Promise<boolean>
      permStatus: () => Promise<PermStatus>
      askPerm: (kind: 'camera' | 'microphone') => Promise<boolean>
      requestScreen: () => Promise<string>
      openPermSettings: (kind: 'screen' | 'camera' | 'microphone') => void
      relaunch: () => void
      onUpdate: (cb: (u: UpdateInfo) => void) => () => void
      installUpdate: () => void
      minimize: () => void
      onWinState: (cb: (state: 'minimize' | 'hide' | 'restore' | 'show') => void) => () => void
      openUrl: (url: string) => void
    }
  }
}
