# Eksi Saat — pencere algılama testi
# Çalıştırmak için PowerShell'de:  powershell -ExecutionPolicy Bypass -File .\tools\pencere-testi.ps1
# 10 kez, 2 saniyede bir öndeki pencereyi ve ekranda görünen diğer pencereleri yazar.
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
for ($k = 1; $k -le 10; $k++) {
  $fg = [EksiFG]::GetForegroundWindow()
  $p = (Get-Process -Id ([EksiFG]::Pid($fg)) -ErrorAction SilentlyContinue).ProcessName
  Write-Host "[$k] ÖNDE: $p | $([EksiFG]::Title($fg))" -ForegroundColor Green
  foreach ($h in [EksiFG]::Visible()) {
    if ($h -eq $fg) { continue }
    $n = (Get-Process -Id ([EksiFG]::Pid($h)) -ErrorAction SilentlyContinue).ProcessName
    Write-Host "     görünür: $n | $([EksiFG]::Title($h))"
  }
  Start-Sleep -Seconds 2
}
