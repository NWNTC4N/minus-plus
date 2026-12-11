// Güncellemeler.
//  Windows: electron-updater yeni sürümü GitHub Releases'tan arka planda indirir; arayüz
//           "Yeni sürüm hazır → Yeniden başlat" gösterir, basınca kurulur.
//  macOS:   Apple geliştirici imzası olmadan macOS kendini güncellemeye izin vermiyor. Bu yüzden
//           sadece yeni sürüm olup olmadığına bakıp "İndir" ile indirme sayfasını açıyoruz.
// Depo bilgisi (release.json) GitHub Actions'ta derlenirken yazılır; yerelde derlenen sürümde yoksa
// güncelleme denetimi yapılmaz.

import { app, ipcMain, shell } from 'electron'
import { existsSync, readFileSync } from 'fs'
import { join } from 'path'
import { autoUpdater } from 'electron-updater'

interface ReleaseInfo { repo: string; site?: string }
type Send = (channel: string, payload?: unknown) => void

const CHECK_EVERY_MS = 4 * 60 * 60 * 1000

function releaseInfo(): ReleaseInfo | null {
  const p = join(process.resourcesPath || '', 'release.json')
  if (!existsSync(p)) return null
  try {
    const j = JSON.parse(readFileSync(p, 'utf8'))
    return typeof j.repo === 'string' && /^[\w.-]+\/[\w.-]+$/.test(j.repo) ? j : null
  } catch { return null }
}

/** "0.10.2" > "0.9.9" gibi basit sürüm karşılaştırması */
export function newer(a: string, b: string): boolean {
  const pa = a.replace(/^v/, '').split(/[.-]/).map((x) => parseInt(x, 10) || 0)
  const pb = b.replace(/^v/, '').split(/[.-]/).map((x) => parseInt(x, 10) || 0)
  for (let i = 0; i < 3; i++) if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) > (pb[i] || 0)
  return false
}

export function setupUpdates(send: Send, beforeInstall: () => void): void {
  ipcMain.on('app:open-url', (_e, url: string) => { if (/^https:\/\//.test(String(url))) shell.openExternal(url) })
  ipcMain.on('update:install', () => { beforeInstall(); autoUpdater.quitAndInstall(true, true) })

  const info = releaseInfo()
  if (!app.isPackaged || !info) return
  const [owner, repo] = info.repo.split('/')

  if (process.platform === 'win32') {
    autoUpdater.setFeedURL({ provider: 'github', owner, repo })
    autoUpdater.autoDownload = true
    autoUpdater.autoInstallOnAppQuit = true // "Sonra" denirse bir sonraki kapanışta kurulur
    autoUpdater.on('update-downloaded', (u) => send('update', { kind: 'ready', version: u.version }))
    autoUpdater.on('error', () => { /* internet yok vb.: sonraki denemede */ })
    const check = () => autoUpdater.checkForUpdates().catch(() => {})
    setTimeout(check, 15_000)
    setInterval(check, CHECK_EVERY_MS)
    return
  }

  if (process.platform === 'darwin') {
    const check = async () => {
      try {
        const r = await fetch(`https://api.github.com/repos/${owner}/${repo}/releases/latest`, {
          headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'MinusPlus-Updater' }
        })
        if (!r.ok) return
        const j = await r.json() as { tag_name?: string; html_url?: string }
        if (j.tag_name && newer(j.tag_name, app.getVersion())) {
          send('update', { kind: 'available', version: j.tag_name.replace(/^v/, ''), url: info.site || j.html_url })
        }
      } catch { /* internet yok */ }
    }
    setTimeout(check, 15_000)
    setInterval(check, CHECK_EVERY_MS)
  }
}
