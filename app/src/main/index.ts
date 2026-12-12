// Minus+ — Electron ana süreci
// Görevleri: pencereyi açmak, sistem tepsisinde yaşamak, öndeki programı ve boşta kalmayı
// izleyip arayüze bildirmek. Süre hesabı ve sunucu iletişimi arayüz (renderer) tarafında.

import { app, BrowserWindow, Tray, Menu, nativeImage, ipcMain, powerMonitor, shell, session, desktopCapturer, screen, systemPreferences } from 'electron'
import { join, parse } from 'path'
import { existsSync } from 'fs'
import { hostname } from 'os'
import { ForegroundWatcher } from './foreground'
import { setupUpdates } from './updater'

let win: BrowserWindow | null = null
let tray: Tray | null = null
let miniWin: BrowserWindow | null = null // görüntülü odanın küçük penceresi
let quitting = false
const watcher = new ForegroundWatcher()
const startHidden = process.argv.includes('--hidden') // Windows açılışında tepsiye gizli başla

// Aynı anda iki kopya çalışmasın; ikinci açılış var olan pencereyi öne getirsin
if (!app.requestSingleInstanceLock()) {
  app.quit()
} else {
  app.on('second-instance', () => showWindow())
}

function resource(name: string): string {
  // geliştirme: app/resources, paketlenmiş: uygulama içindeki resources klasörü
  const candidates = [join(__dirname, '../../resources', name), join(process.resourcesPath || '', name)]
  return candidates.find((p) => existsSync(p)) || candidates[0]
}

function preloadPath(): string {
  const base = join(__dirname, '../preload')
  for (const f of ['index.js', 'index.mjs', 'index.cjs']) {
    if (existsSync(join(base, f))) return join(base, f)
  }
  return join(base, 'index.js')
}

function createWindow(): void {
  win = new BrowserWindow({
    width: 460,
    height: 820,
    minWidth: 380,
    minHeight: 560,
    show: false,
    title: 'Minus+',
    backgroundColor: '#07080c',
    autoHideMenuBar: true,
    icon: resource('icon.png'),
    webPreferences: {
      preload: preloadPath(),
      contextIsolation: true,
      sandbox: false,
      backgroundThrottling: false // pencere gizliyken de sayaç ve takip çalışsın
    }
  })

  win.once('ready-to-show', () => { if (!startHidden) win?.show() })

  // Kapat (X) uygulamayı kapatmaz, tepsiye gizler. Gerçek çıkış tepsi menüsünden.
  win.on('close', (e) => {
    if (!quitting) {
      e.preventDefault()
      win?.hide()
    }
  })

  // Arayüzdeki dış bağlantılar sistem tarayıcısında açılsın. Tek istisna: görüntülü odanın küçük
  // penceresi (arayüz about:blank'i "minus-mini" adıyla açar ve içine kameraları kendisi çizer).
  win.webContents.setWindowOpenHandler(({ url, frameName }) => {
    if (url === 'about:blank' && frameName === 'minus-mini' && win) {
      const wa = screen.getDisplayMatching(win.getBounds()).workArea
      return {
        action: 'allow',
        overrideBrowserWindowOptions: {
          width: 320, height: 268, x: wa.x + wa.width - 336, y: wa.y + wa.height - 284,
          frame: false, alwaysOnTop: true, skipTaskbar: true, resizable: true, minimizable: false,
          maximizable: false, fullscreenable: false, backgroundColor: '#07080c', title: 'Minus+ odası',
          icon: resource('icon.png'),
          // Ana pencereyle AYNI olmalı: farklı olursa Electron pencereyi ayrı süreçte açar, window.open
          // null döner ve arayüz içine ne çizebilir ne de onu kapatabilir (siyah, kapanmayan pencere).
          webPreferences: { sandbox: false, contextIsolation: true }
        }
      }
    }
    if (/^https?:\/\//.test(url)) shell.openExternal(url)
    return { action: 'deny' }
  })
  win.webContents.on('did-create-window', (child) => {
    child.setAlwaysOnTop(true, 'floating')
    child.setVisibleOnAllWorkspaces(true)
    miniWin = child
    child.on('closed', () => { if (miniWin === child) miniWin = null })
  })

  // Pencere küçültülünce / tepsiye gizlenince arayüz küçük oda penceresini açar, geri gelince kapatır
  win.on('minimize', () => send('win', 'minimize'))
  win.on('hide', () => send('win', 'hide'))
  // Ana pencere geri gelince küçük pencere kalmasın (arayüz de kapatır; bu, ikinci güvence)
  const closeMini = () => { if (miniWin && !miniWin.isDestroyed()) miniWin.close() }
  win.on('restore', () => { send('win', 'restore'); closeMini() })
  win.on('show', () => { send('win', 'show'); closeMini() })
  win.on('closed', closeMini)

  const devUrl = process.env['ELECTRON_RENDERER_URL']
  if (devUrl) win.loadURL(devUrl)
  else win.loadFile(join(__dirname, '../renderer/index.html'))
}

function showWindow(): void {
  if (!win) return
  if (win.isMinimized()) win.restore()
  win.show()
  win.focus()
}

function createTray(): void {
  const img = nativeImage.createFromPath(resource('tray.png'))
  tray = new Tray(img.isEmpty() ? nativeImage.createEmpty() : img)
  tray.setToolTip('Minus+')
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: 'Minus+ göster', click: showWindow },
    { type: 'separator' },
    { label: 'Çıkış', click: () => { quitting = true; app.quit() } }
  ]))
  tray.on('click', showWindow)
}

function send(channel: string, payload?: unknown): void {
  win?.webContents.send(channel, payload)
}

// Tek kopya: ikinci kez açılırsa (ör. başlangıçta açılmışken kısayola tıklanınca) var olan pencereyi göster
if (!app.requestSingleInstanceLock()) app.exit(0)
app.on('second-instance', () => showWindow())
// macOS: Dock simgesine tıklanınca pencereyi geri getir
app.on('activate', () => showWindow())

// macOS Sistem Ayarları → Gizlilik ve Güvenlik sayfaları
const MAC_PRIVACY: Record<string, string> = {
  screen: 'x-apple.systempreferences:com.apple.preference.security?Privacy_ScreenCapture',
  camera: 'x-apple.systempreferences:com.apple.preference.security?Privacy_Camera',
  microphone: 'x-apple.systempreferences:com.apple.preference.security?Privacy_Microphone'
}

app.whenReady().then(() => {
  // Görüntülü odada "Ekranı paylaş": Electron'da tarayıcıdaki seçim penceresi yok, pencerenin
  // bulunduğu ekranı paylaşırız. Sadece kullanıcı düğmeye basınca (getDisplayMedia) çağrılır.
  session.defaultSession.setDisplayMediaRequestHandler((_req, callback) => {
    desktopCapturer.getSources({ types: ['screen'] }).then((sources) => {
      const here = win ? screen.getDisplayMatching(win.getBounds()).id : screen.getPrimaryDisplay().id
      const pick = sources.find((s) => s.display_id === String(here)) || sources[0]
      if (pick) callback({ video: pick })
      else callback({})
    }).catch(() => callback({}))
  })

  app.setAppUserModelId('com.minusplus.app') // Windows bildirimlerinde doğru uygulama adı için (kurulumdaki appId ile aynı)

  // İzinler (macOS'ta anlamlı; Windows'ta hepsi "granted" döner)
  ipcMain.handle('perm:status', () => {
    const st = (k: 'screen' | 'camera' | 'microphone') =>
      process.platform === 'darwin' ? systemPreferences.getMediaAccessStatus(k) : 'granted'
    return { platform: process.platform, screen: st('screen'), camera: st('camera'), microphone: st('microphone'), windowTitles: watcher.current.perm !== false }
  })
  ipcMain.handle('perm:ask', async (_e, kind: 'camera' | 'microphone') => {
    if (process.platform !== 'darwin') return true
    return systemPreferences.askForMediaAccess(kind)
  })
  // Ekran Kaydı için macOS'ta "sor" diye bir API yok: ekran kaynaklarını istemek uygulamayı izin
  // listesine ekler ve ilk seferde sistemin izin penceresini açar.
  ipcMain.handle('perm:request-screen', async () => {
    try { await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: { width: 1, height: 1 } }) } catch { /* izin yok */ }
    return process.platform === 'darwin' ? systemPreferences.getMediaAccessStatus('screen') : 'granted'
  })
  ipcMain.on('perm:open', (_e, kind: string) => { if (MAC_PRIVACY[kind]) shell.openExternal(MAC_PRIVACY[kind]) })
  // macOS Ekran Kaydı izni ancak uygulama yeniden açılınca geçerli olur
  ipcMain.on('app:relaunch', () => { quitting = true; app.relaunch(); app.exit(0) })

  ipcMain.handle('app:info', () => ({
    platform: process.platform,
    hostname: hostname(),
    version: app.getVersion()
  }))

  // Arayüz her saniye sorar: öndeki program, ekranda görünen diğer pencereler,
  // kaç saniyedir fare/klavye kullanılmadı ve Eksi Saat'in kendi işlem adı
  const selfApp = parse(process.execPath).name // geliştirmede "electron", kurulu sürümde "Minus+"
  ipcMain.handle('fg:get', () => ({
    ...watcher.current,
    selfApp,
    idleSec: powerMonitor.getSystemIdleTime(),
    locked: powerMonitor.getSystemIdleState(1) === 'locked'
  }))

  ipcMain.on('tray:update', (_e, tooltip: string) => tray?.setToolTip(String(tooltip).slice(0, 120)))
  ipcMain.on('app:show', () => showWindow())
  ipcMain.on('app:minimize', () => win?.minimize())
  ipcMain.handle('app:get-autostart', () => app.getLoginItemSettings().openAtLogin)
  ipcMain.handle('app:set-autostart', (_e, on: boolean) => {
    app.setLoginItemSettings({ openAtLogin: Boolean(on), args: ['--hidden'] })
    return app.getLoginItemSettings().openAtLogin
  })

  createWindow()
  createTray()
  setupUpdates(send, () => { quitting = true; watcher.stop() })

  watcher.on('change', (fg) => send('fg:change', fg))
  watcher.start()

  // Uyku / kilit ekranı olaylarını arayüze ilet (oturum boşluğu doğru sayılsın)
  powerMonitor.on('suspend', () => send('power', 'suspend'))
  powerMonitor.on('resume', () => send('power', 'resume'))
  powerMonitor.on('lock-screen', () => send('power', 'lock'))
  powerMonitor.on('unlock-screen', () => send('power', 'unlock'))
})

app.on('before-quit', () => {
  quitting = true
  watcher.stop()
})

// Tüm pencereler kapansa da tepside yaşamaya devam et
app.on('window-all-closed', () => { /* bilerek boş */ })
