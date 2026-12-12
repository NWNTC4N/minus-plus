// Ana süreç ile arayüz arasındaki güvenli köprü.
// Arayüz (web sayfası) Node.js'e doğrudan erişemez; sadece burada izin verilen fonksiyonları
// window.eksi üzerinden çağırabilir.

import { contextBridge, ipcRenderer } from 'electron'

const api = {
  info: (): Promise<{ platform: string; hostname: string; version: string }> => ipcRenderer.invoke('app:info'),
  foreground: (): Promise<{
    app: string; title: string; path: string; visible: { app: string; title: string; path: string }[]
    selfApp: string; idleSec: number; locked: boolean
  }> => ipcRenderer.invoke('fg:get'),
  onForeground: (cb: (fg: { app: string; title: string }) => void): (() => void) => {
    const h = (_e: unknown, fg: { app: string; title: string }) => cb(fg)
    ipcRenderer.on('fg:change', h)
    return () => ipcRenderer.removeListener('fg:change', h)
  },
  onPower: (cb: (ev: string) => void): (() => void) => {
    const h = (_e: unknown, ev: string) => cb(ev)
    ipcRenderer.on('power', h)
    return () => ipcRenderer.removeListener('power', h)
  },
  setTrayTooltip: (text: string): void => ipcRenderer.send('tray:update', text),
  show: (): void => ipcRenderer.send('app:show'),
  getAutostart: (): Promise<boolean> => ipcRenderer.invoke('app:get-autostart'),
  setAutostart: (on: boolean): Promise<boolean> => ipcRenderer.invoke('app:set-autostart', on),
  permStatus: (): Promise<{ platform: string; screen: string; camera: string; microphone: string; windowTitles: boolean }> =>
    ipcRenderer.invoke('perm:status'),
  askPerm: (kind: 'camera' | 'microphone'): Promise<boolean> => ipcRenderer.invoke('perm:ask', kind),
  requestScreen: (): Promise<string> => ipcRenderer.invoke('perm:request-screen'),
  openPermSettings: (kind: 'screen' | 'camera' | 'microphone'): void => ipcRenderer.send('perm:open', kind),
  relaunch: (): void => ipcRenderer.send('app:relaunch'),
  onUpdate: (cb: (u: UpdateInfo) => void): (() => void) => {
    const h = (_e: unknown, u: UpdateInfo) => cb(u)
    ipcRenderer.on('update', h)
    return () => ipcRenderer.removeListener('update', h)
  },
  installUpdate: (): void => ipcRenderer.send('update:install'),
  minimize: (): void => ipcRenderer.send('app:minimize'),
  onWinState: (cb: (state: 'minimize' | 'hide' | 'restore' | 'show') => void): (() => void) => {
    const h = (_e: unknown, st: 'minimize' | 'hide' | 'restore' | 'show') => cb(st)
    ipcRenderer.on('win', h)
    return () => ipcRenderer.removeListener('win', h)
  },
  openUrl: (url: string): void => ipcRenderer.send('app:open-url', url)
}

/** ready: Windows'ta indirildi, yeniden başlatınca kurulur. available: macOS'ta yeni sürüm var, indirme sayfası açılır. */
export interface UpdateInfo { kind: 'ready' | 'available'; version: string; url?: string }

export type EksiApi = typeof api

contextBridge.exposeInMainWorld('eksi', api)
