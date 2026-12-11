// Öndeki pencereyi VE ekranda görünen diğer pencereleri izler.
//
// Neden sadece öndeki pencere yetmiyor? Parçalı ekranda (ör. solda YouTube, sağda Eksi Saat ya da
// Word) kullanıcı sağdaki pencereye tıklayınca "öndeki" o olur ama soldaki video hâlâ oynuyordur.
// Bu yüzden pencereleri üstten alta (Z-sırası) tarayıp her birinin ekranda gerçekten görünüp
// görünmediğini hesaplıyoruz: pencerenin üzerine 6x6'lık bir nokta ızgarası koyup, kaç noktanın
// üstteki pencerelerle örtülmediğine bakıyoruz. En az %20'si açıkta kalan pencere "görünür" sayılır.
// Simge durumuna küçültülmüş ya da arkada tamamen kapanmış pencereler sayılmaz.
//
// Windows'ta yerel bir eklenti (C++ modülü) derlemek yerine, arka planda gizli bir PowerShell
// süreci çalıştırıyoruz; PowerShell, user32.dll / dwmapi.dll fonksiyonlarını C# üzerinden çağırıyor
// ve her değişiklikte bir JSON satırı yazıyor. Böylece kurulumda derleme aracı gerekmiyor.

import { spawn, ChildProcess } from 'child_process'
import { EventEmitter } from 'events'
import { JXA_SCRIPT, macWindow } from './macApps'

export interface WindowInfo {
  app: string    // işlem adı, .exe olmadan (ör. "chrome", "Code", "LeagueClient")
  title: string  // pencere başlığı (ör. "YouTube - Google Chrome")
  path: string   // programın dosya yolu (ör. "D:\\SteamLibrary\\steamapps\\common\\...") — oyun klasörü kuralı için
}

export interface Foreground extends WindowInfo {
  visible: WindowInfo[]  // ekranda görünen diğer pencereler (öndeki hariç), üstten alta
  perm?: boolean         // macOS: Ekran Kaydı izni var mı (yoksa pencere başlıkları okunamaz)
}

export const PS_SCRIPT = String.raw`
$ErrorActionPreference = 'SilentlyContinue'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
Add-Type -TypeDefinition @"
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Text;

public static class EksiFG {
  [StructLayout(LayoutKind.Sequential)]
  public struct RECT { public int Left; public int Top; public int Right; public int Bottom; }

  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr h);
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out RECT r);
  [DllImport("user32.dll")] public static extern IntPtr GetTopWindow(IntPtr h);
  [DllImport("user32.dll")] public static extern IntPtr GetWindow(IntPtr h, uint cmd);
  [DllImport("user32.dll")] public static extern int GetWindowLong(IntPtr h, int idx);
  [DllImport("user32.dll")] public static extern int GetSystemMetrics(int i);
  [DllImport("dwmapi.dll")] public static extern int DwmGetWindowAttribute(IntPtr h, int attr, out int val, int size);

  public static string Title(IntPtr h) {
    StringBuilder sb = new StringBuilder(512);
    GetWindowText(h, sb, 512);
    return sb.ToString();
  }

  public static uint Pid(IntPtr h) {
    uint pid = 0;
    GetWindowThreadProcessId(h, out pid);
    return pid;
  }

  // Ekranda en az %20'si görünen pencereler, üstten alta
  public static List<IntPtr> Visible() {
    List<IntPtr> result = new List<IntPtr>();
    List<RECT> above = new List<RECT>();
    int sx = GetSystemMetrics(76), sy = GetSystemMetrics(77);   // sanal ekranın sol-üst köşesi (çoklu monitör)
    int sw = GetSystemMetrics(78), sh = GetSystemMetrics(79);   // sanal ekranın genişlik-yüksekliği
    IntPtr h = GetTopWindow(IntPtr.Zero);
    int guard = 0;
    while (h != IntPtr.Zero && guard < 600) {
      guard++;
      if (IsWindowVisible(h) && !IsIconic(h)) {
        int cloaked = 0;
        DwmGetWindowAttribute(h, 14, out cloaked, 4);          // DWMWA_CLOAKED: başka masaüstünde / gizli UWP
        int ex = GetWindowLong(h, -20);                         // GWL_EXSTYLE
        bool tool = (ex & 0x80) != 0;                           // WS_EX_TOOLWINDOW (araç pencereleri)
        bool transparent = (ex & 0x20) != 0;                    // WS_EX_TRANSPARENT (tıklanamaz kaplamalar)
        RECT r;
        GetWindowRect(h, out r);
        int w = r.Right - r.Left, ht = r.Bottom - r.Top;
        if (cloaked == 0 && !tool && !transparent && w > 120 && ht > 120 && Title(h).Length > 0) {
          int total = 0, free = 0;
          for (int i = 0; i < 6; i++) {
            for (int j = 0; j < 6; j++) {
              int px = r.Left + w * (2 * i + 1) / 12;
              int py = r.Top + ht * (2 * j + 1) / 12;
              if (px < sx || py < sy || px >= sx + sw || py >= sy + sh) continue;   // ekran dışı nokta
              total++;
              bool covered = false;
              foreach (RECT a in above) {
                if (px >= a.Left && px < a.Right && py >= a.Top && py < a.Bottom) { covered = true; break; }
              }
              if (!covered) free++;
            }
          }
          if (total > 0 && free * 5 >= total) result.Add(h);
          above.Add(r);
        }
      }
      h = GetWindow(h, 2);                                      // GW_HWNDNEXT: bir alttaki pencere
    }
    return result;
  }
}
"@

$procs = @{}
function ProcInfo($procId) {
  if ($procs.ContainsKey($procId)) { return $procs[$procId] }
  $n = ''; $p = ''
  try { $gp = Get-Process -Id $procId; $n = $gp.ProcessName; $p = [string]$gp.Path } catch {}
  $info = @{ name = $n; path = $p }
  $procs[$procId] = $info
  return $info
}

$last = ''
$loops = 0
while ($true) {
  $loops++
  if ($loops % 300 -eq 0) { $procs = @{} }                      # 5 dk'da bir işlem önbelleğini temizle
  $fg = [EksiFG]::GetForegroundWindow()
  $fgInfo = ProcInfo ([EksiFG]::Pid($fg))
  $fgTitle = [EksiFG]::Title($fg)

  $vis = @()
  try {
    foreach ($h in [EksiFG]::Visible()) {
      if ($h -eq $fg) { continue }
      $pi = ProcInfo ([EksiFG]::Pid($h))
      $vis += @{ app = $pi.name; path = $pi.path; title = [EksiFG]::Title($h) }
      if ($vis.Count -ge 12) { break }
    }
  } catch {}

  $line = ConvertTo-Json -Compress -Depth 4 @{ app = $fgInfo.name; path = $fgInfo.path; title = $fgTitle; visible = @($vis) }
  if ($line -ne $last) {
    [Console]::Out.WriteLine($line)
    [Console]::Out.Flush()
    $last = $line
  }
  Start-Sleep -Milliseconds 1000
}
`

export class ForegroundWatcher extends EventEmitter {
  current: Foreground = { app: '', title: '', path: '', visible: [] }
  private proc: ChildProcess | null = null
  private stopped = false
  private buffer = ''

  start(): void {
    this.stopped = false
    if (process.platform === 'darwin') { this.startMac(); return }
    if (process.platform !== 'win32') return // Linux desteklenmiyor
    // Uzun betiği güvenle geçirmek için UTF-16LE + base64 (-EncodedCommand)
    const encoded = Buffer.from(PS_SCRIPT, 'utf16le').toString('base64')
    this.proc = spawn('powershell.exe',
      ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', encoded],
      { windowsHide: true })

    this.proc.stdout?.setEncoding('utf8')
    this.proc.stdout?.on('data', (chunk: string) => {
      this.buffer += chunk
      let i: number
      while ((i = this.buffer.indexOf('\n')) >= 0) {
        const line = this.buffer.slice(0, i).trim()
        this.buffer = this.buffer.slice(i + 1)
        if (!line.startsWith('{')) continue
        try {
          const j = JSON.parse(line)
          // PowerShell tek elemanlı diziyi bazen nesneye çevirir; her durumda diziye dönüştür
          const vis = Array.isArray(j.visible) ? j.visible : j.visible ? [j.visible] : []
          this.current = {
            app: String(j.app || ''),
            title: String(j.title || ''),
            path: String(j.path || ''),
            visible: vis.map((v: { app?: string; title?: string; path?: string }) => ({
              app: String(v.app || ''), title: String(v.title || ''), path: String(v.path || '')
            }))
          }
          this.emit('change', this.current)
        } catch { /* yarım satır */ }
      }
    })
    this.proc.on('exit', () => {
      this.proc = null
      if (!this.stopped) setTimeout(() => this.start(), 3000) // çökerse yeniden başlat
    })
  }

  /** macOS: osascript (JXA) ile aynı işi yapar. Betik 10 dk'da bir kendini kapatır, hemen yeniden başlar. */
  private startMac(): void {
    this.proc = spawn('osascript', ['-l', 'JavaScript', '-e', JXA_SCRIPT])
    this.proc.stdout?.setEncoding('utf8')
    this.proc.stdout?.on('data', (chunk: string) => {
      this.buffer += chunk
      let i: number
      while ((i = this.buffer.indexOf('\n')) >= 0) {
        const line = this.buffer.slice(0, i).trim()
        this.buffer = this.buffer.slice(i + 1)
        if (!line.startsWith('{')) continue
        try {
          const j = JSON.parse(line)
          if (j.error) continue
          const front = macWindow(String(j.name || ''), String(j.title || ''), String(j.path || ''))
          const vis = Array.isArray(j.visible) ? j.visible : []
          this.current = {
            ...front,
            perm: j.perm !== false,
            visible: vis.map((v: { name?: string; title?: string; path?: string }) =>
              macWindow(String(v.name || ''), String(v.title || ''), String(v.path || '')))
          }
          this.emit('change', this.current)
        } catch { /* yarım satır */ }
      }
    })
    this.proc.stderr?.on('data', () => { /* osascript uyarıları */ })
    this.proc.on('exit', (code) => {
      this.proc = null
      this.buffer = ''
      if (!this.stopped) setTimeout(() => this.start(), code === 0 ? 100 : 3000)
    })
  }

  stop(): void {
    this.stopped = true
    this.proc?.kill()
    this.proc = null
  }
}
