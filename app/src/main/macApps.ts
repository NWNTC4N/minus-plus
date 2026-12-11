// macOS'taki program adlarını Windows işlem adlarıyla aynı anahtarlara çevirir.
// Böylece katalog (hangi program ders, hangisi oyun) iki işletim sisteminde de aynı çalışır.
// Mac'te tarayıcı pencere başlığına tarayıcının adını eklemez ("Video - YouTube"), Windows ekler
// ("Video - YouTube - Google Chrome"). Kurallar Windows biçimine göre yazıldığı için başlığı da
// aynı biçime getiriyoruz.

const NAMES: Record<string, string> = {
  // tarayıcılar
  'google chrome': 'chrome', 'google chrome canary': 'chrome', 'chromium': 'chrome',
  'microsoft edge': 'msedge', 'firefox': 'firefox', 'firefox developer edition': 'firefox',
  'brave browser': 'brave', 'opera': 'opera', 'opera gx': 'opera_gx', 'vivaldi': 'vivaldi',
  'arc': 'arc', 'safari': 'safari', 'safari technology preview': 'safari', 'zen': 'zen',
  'zen browser': 'zen', 'yandex': 'yandex', 'orion': 'orion',
  // kod ve terminal
  'code': 'code', 'visual studio code': 'code', 'code - insiders': 'code - insiders', 'cursor': 'cursor',
  'terminal': 'terminal', 'iterm2': 'iterm2', 'warp': 'warp', 'xcode': 'xcode',
  'pycharm': 'pycharm64', 'pycharm ce': 'pycharm64', 'intellij idea': 'idea64', 'intellij idea ce': 'idea64',
  'clion': 'clion64', 'webstorm': 'webstorm64', 'goland': 'goland64', 'datagrip': 'datagrip64',
  'rider': 'rider64', 'android studio': 'studio64', 'sublime text': 'sublime_text', 'rstudio': 'rstudio',
  // ofis ve not
  'microsoft word': 'winword', 'microsoft excel': 'excel', 'microsoft powerpoint': 'powerpnt',
  'microsoft onenote': 'onenote', 'microsoft teams': 'teams', 'pages': 'pages', 'numbers': 'numbers',
  'keynote': 'keynote', 'preview': 'preview', 'önizleme': 'preview', 'notes': 'notes', 'notlar': 'notes',
  'goodnotes': 'goodnotes', 'notability': 'notability', 'obsidian': 'obsidian', 'notion': 'notion',
  'adobe acrobat reader': 'acrord32', 'adobe acrobat': 'acrobat', 'pdf expert': 'pdfexpert', 'skim': 'skim',
  'zotero': 'zotero', 'anki': 'anki',
  // mühendislik
  'ltspice': 'ltspice', 'kicad': 'kicad', 'eeschema': 'eeschema', 'pcbnew': 'pcbnew', 'fusion 360': 'fusion360',
  'autodesk fusion': 'fusion360', 'mathematica': 'mathematica', 'wolfram': 'wolframnb', 'geogebra': 'geogebra',
  'arduino ide': 'arduino ide', 'octave': 'octave',
  // oyun ve eğlence
  'steam': 'steam', 'steam helper': 'steamwebhelper', 'epic games launcher': 'epicgameslauncher',
  'battle.net': 'battle.net', 'league of legends': 'league of legends', 'leagueclient': 'leagueclient',
  'riot client': 'riotclientux', 'minecraft': 'minecraft', 'minecraft launcher': 'minecraftlauncher',
  'roblox': 'robloxplayerbeta', 'roblox player': 'robloxplayerbeta', 'tv': 'appletv', 'apple tv': 'appletv',
  'netflix': 'netflix', 'twitch': 'twitch', 'stremio': 'stremio',
  // mesajlaşma
  'discord': 'discord', 'whatsapp': 'whatsapp', 'telegram': 'telegram', 'signal': 'signal',
  'messenger': 'messenger', 'messages': 'messages', 'mesajlar': 'messages'
}

/** Tarayıcı adının Windows'taki başlık sonu karşılığı */
const BROWSER_SUFFIX: Record<string, string> = {
  chrome: 'Google Chrome', msedge: 'Microsoft Edge', firefox: 'Mozilla Firefox', brave: 'Brave',
  opera: 'Opera', opera_gx: 'Opera', vivaldi: 'Vivaldi', arc: 'Arc', safari: 'Safari', zen: 'Zen Browser',
  yandex: 'Yandex', orion: 'Orion'
}

export function macAppKey(name: string): string {
  const n = name.trim().toLowerCase()
  if (NAMES[n]) return NAMES[n]
  if (n.startsWith('matlab')) return 'matlab'      // "MATLAB_R2024a"
  return n
}

export function macWindow(name: string, title: string, path: string): { app: string; title: string; path: string } {
  const app = macAppKey(name)
  const suffix = BROWSER_SUFFIX[app]
  return { app, path, title: suffix && title ? `${title} - ${suffix}` : title }
}

// JXA (JavaScript for Automation): macOS'ta her bilgisayarda hazır gelen osascript ile çalışır,
// derleme gerektirmez. Windows'taki PowerShell betiğinin karşılığı: öndeki programı ve ekranda
// görünen pencereleri her saniye okur, değişince bir JSON satırı yazar.
// Pencere başlıklarını okumak için macOS "Ekran Kaydı" izni ister; izin yoksa başlıklar boş gelir
// ve "perm": false gönderilir. Uzun süre çalışan JXA döngüsünde bellek birikebildiği için betik
// 10 dakikada bir kendini kapatır, izleyici hemen yeniden başlatır.
export const JXA_SCRIPT = String.raw`
ObjC.import('Cocoa');
ObjC.import('CoreGraphics');
function out(s) {
  $.NSFileHandle.fileHandleWithStandardOutput.writeData($(s + '\n').dataUsingEncoding($.NSUTF8StringEncoding));
}
var ws = $.NSWorkspace.sharedWorkspace;
var paths = {};
function appPath(pid) {
  if (paths[pid] !== undefined) return paths[pid];
  var p = '';
  try { var ra = $.NSRunningApplication.runningApplicationWithProcessIdentifier(pid); if (ra && ra.bundleURL) p = ra.bundleURL.path.js; } catch (e) {}
  paths[pid] = p;
  return p;
}
var last = '';
var started = Date.now();
while (Date.now() - started < 600000) {
  var line = '';
  try {
    var front = ws.frontmostApplication;
    var fpid = front ? front.processIdentifier : -1;
    var fname = front ? ObjC.unwrap(front.localizedName) || '' : '';
    var perm = true;
    try { perm = !!$.CGPreflightScreenCaptureAccess(); } catch (e) {}
    var list = ObjC.deepUnwrap(ObjC.castRefToObject($.CGWindowListCopyWindowInfo(1 | 16, 0))) || [];
    var above = [];
    var vis = [];
    var ftitle = null;
    for (var i = 0; i < list.length && i < 400; i++) {
      var w = list[i];
      if (w.kCGWindowLayer !== 0 || w.kCGWindowAlpha === 0) continue;
      var b = w.kCGWindowBounds || {};
      var x = b.X || 0, y = b.Y || 0, ww = b.Width || 0, hh = b.Height || 0;
      if (ww <= 120 || hh <= 120) continue;
      var title = w.kCGWindowName || '';
      var owner = w.kCGWindowOwnerName || '';
      var pid = w.kCGWindowOwnerPID;
      if (pid === fpid && ftitle === null) ftitle = title;
      var total = 0, free = 0;
      for (var a = 0; a < 6; a++) for (var c = 0; c < 6; c++) {
        var px = x + ww * (2 * a + 1) / 12, py = y + hh * (2 * c + 1) / 12;
        total++;
        var covered = false;
        for (var k = 0; k < above.length; k++) {
          var r = above[k];
          if (px >= r[0] && px < r[0] + r[2] && py >= r[1] && py < r[1] + r[3]) { covered = true; break; }
        }
        if (!covered) free++;
      }
      above.push([x, y, ww, hh]);
      if (pid !== fpid && title && free * 5 >= total && vis.length < 12) vis.push({ name: owner, title: title, path: appPath(pid) });
    }
    line = JSON.stringify({ name: fname, title: ftitle || '', path: fpid > 0 ? appPath(fpid) : '', visible: vis, perm: perm });
  } catch (e) {
    line = JSON.stringify({ error: String(e) });
  }
  if (line !== last) { out(line); last = line; }
  delay(1);
}
`
