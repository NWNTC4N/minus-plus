// Eksi Saat — dikkat dağıtıcı / çalışma kataloğu
//
// Katmanlı filtrenin 2. ve 3. katmanı: hazır liste ve akıllı kurallar.
// (1. katman kullanıcının kişisel listesi, 4. katman belirsiz içerik için yapay zekâ.)
// Bu liste uygulamayla birlikte gelir; ileride sunucudan güncellenebilir hale getirilecek.

export type Category = 'gaming' | 'social' | 'video' | 'shopping' | 'news' | 'messaging'

export const CATEGORY_LABELS: Record<Category, string> = {
  gaming: 'Oyunlar ve oyun platformları',
  social: 'Sosyal medya',
  video: 'Dizi, film, yayın',
  shopping: 'Alışveriş',
  news: 'Haber, spor, forum',
  messaging: 'Mesajlaşma (Discord, WhatsApp, Telegram)'
}

// Varsayılan olarak hangi kategoriler geri saydırır
export const DEFAULT_CATEGORIES: Record<Category, boolean> = {
  gaming: true, social: true, video: true, shopping: true, news: true,
  messaging: false // çalışma grupları Discord/WhatsApp kullanıyor; kullanıcı isterse açar
}

// ---------------------------------------------------------------------------
// Uygulamalar: işlem adı (küçük harf, .exe olmadan) -> kategori
// ---------------------------------------------------------------------------
const APP_LIST: Record<Category, string[]> = {
  gaming: [
    // platformlar
    'steam', 'steamwebhelper', 'epicgameslauncher', 'eadesktop', 'origin', 'battle.net', 'upc',
    'ubisoftconnect', 'goggalaxy', 'riotclientservices', 'riotclientux', 'xboxapp', 'gamebar',
    // popüler oyunlar (listede olmayanları kurulum klasörü kuralı yakalar)
    'leagueclient', 'leagueclientux', 'league of legends', 'valorant', 'valorant-win64-shipping', 'cs2',
    'csgo', 'dota2', 'robloxplayerbeta', 'minecraft', 'minecraftlauncher', 'minecraft.windows',
    'fortniteclient-win64-shipping', 'gta5', 'gta5_enhanced', 'playgtav', 'rdr2', 'rocketleague',
    'overwatch', 'eldenring', 'witcher3', 'cyberpunk2077', 'r5apex', 'tslgame', 'rainbowsix',
    'rainbowsix_vulkan', 'destiny2', 'warframe.x64', 'hearthstone', 'wow', 'diablo iv', 'genshinimpact',
    'yuanshen', 'starrail', 'zenlesszonezero', 'osu!', 'terraria', 'among us', 'fallguys_client',
    'deadbydaylight-win64-shipping', 'knightonline', 'metin2client', 'wolfteam', 'zula', 'pointblank',
    'marvel-win64-shipping', 'helldivers2', 'palworld-win64-shipping', 'baldursgate3', 'bg3', 'bg3_dx11',
    'stardew valley', 'hollow_knight', 'cities', 'eurotrucks2', 'fifa23', 'fc24', 'fc25', 'fc26'
  ],
  social: ['tiktok', 'instagram', 'facebook', 'snapchat', 'threads'],
  video: ['netflix', 'primevideo', 'disneyplus', 'twitch', 'popcorn-time', 'stremio', 'appletv'],
  shopping: [],
  news: [],
  messaging: ['discord', 'whatsapp', 'telegram', 'messenger', 'signal', 'messages']
}

// "Kesin çalışma" sayılan programlar (tanınmayan listesinde gösterilmez)
const PRODUCTIVE_APPS = [
  // macOS
  'terminal', 'iterm2', 'warp', 'xcode', 'pages', 'numbers', 'keynote', 'preview', 'goodnotes', 'notability',
  'pdfexpert', 'skim', 'minus+',
  // kod ve terminal
  'code', 'code - insiders', 'cursor', 'devenv', 'rider64', 'idea64', 'pycharm64', 'clion64', 'webstorm64',
  'goland64', 'datagrip64', 'studio64', 'eclipse', 'notepad++', 'sublime_text', 'windowsterminal', 'wt',
  'cmd', 'powershell', 'pwsh', 'python', 'pythonw', 'jupyter-lab', 'rstudio', 'octave', 'octave-gui',
  // mühendislik ve elektronik
  'matlab', 'ltspice', 'xviix64', 'scad3', 'kicad', 'eeschema', 'pcbnew', 'pdsprog', 'isis', 'x2',
  'multisim', 'quartus', 'vivado', 'uv4', 'stm32cubeide', 'stm32cubemx', 'arduino ide', 'mplab_ide',
  'acad', 'sldworks', 'fusion360', 'mathematica', 'wolframnb', 'geogebra', 'spss', 'labview', 'logisim',
  'hspice', 'wv', 'simulink', 'comsol', 'ansysedt',
  // ofis, not, pdf
  'winword', 'excel', 'powerpnt', 'onenote', 'notion', 'obsidian', 'acrobat', 'acrord32', 'sumatrapdf',
  'foxitpdfreader', 'foxitreader', 'pdfxedit', 'drawboard pdf', 'xournalpp', 'okular', 'zotero',
  'mendeley desktop', 'texstudio', 'texmaker', 'anki', 'goodnotes', 'notability'
]

// ---------------------------------------------------------------------------
// Akıllı kural: kurulum klasörü. Listede olmayan oyunları da yakalar.
// ---------------------------------------------------------------------------
const GAME_PATHS = [
  '\\steamapps\\common\\', '\\epic games\\', '\\riot games\\', '\\gog galaxy\\games\\',
  '\\ubisoft game launcher\\games\\', '\\ea games\\', '\\electronic arts\\', '\\xboxgames\\',
  '\\roblox\\', '\\battle.net\\', '\\blizzard entertainment\\', '\\rockstar games\\', '\\minecraft'
]

// ---------------------------------------------------------------------------
// Tarayıcı pencere başlıkları: başlıkta geçen kalıp -> kategori
// ---------------------------------------------------------------------------
const TITLE_LIST: Record<Category, string[]> = {
  social: [
    'instagram', 'tiktok', 'facebook', ' / x', 'x.com', 'twitter', 'reddit', 'pinterest', 'tumblr',
    'snapchat', '9gag', 'ekşi sözlük', 'eksisozluk', 'threads', 'bluesky', 'onedio', 'uludağ sözlük'
  ],
  video: [
    'netflix', 'prime video', 'disney+', 'twitch', 'kick', 'blutv', 'exxen', 'gain', 'tabii', 'puhutv',
    'mubi', 'crunchyroll', 'dailymotion', 'dizibox', 'dizipal', 'hdfilm', 'filmizle', 'anime'
  ],
  gaming: ['poki', 'crazygames', 'agar.io', 'chess.com', 'lichess', 'steam community', 'steam store', 'friv', 'miniclip'],
  shopping: ['trendyol', 'hepsiburada', 'amazon', 'n11', 'temu', 'aliexpress', 'shein', 'sahibinden', 'dolap', 'çiçeksepeti', 'getir'],
  news: [
    'sporx', 'fotomaç', 'fanatik', 'ntvspor', 'transfermarkt', 'mackolik', 'sozcu', 'sözcü', 'hürriyet',
    'milliyet', 'habertürk', 'cnn türk', 'webtekno', 'shiftdelete', 'donanımhaber', 'technopat'
  ],
  messaging: ['whatsapp', 'telegram', 'discord', 'messenger']
}

const PRODUCTIVE_TITLES = [
  'overleaf', 'google docs', 'google dokümanlar', 'google sheets', 'google e-tablolar', 'google slides',
  'notion', 'github', 'gitlab', 'stack overflow', 'wikipedia', 'vikipedi', 'google scholar', 'google akademik',
  'khan academy', 'coursera', 'udemy', 'edx', 'moodle', 'canvas', 'chatgpt', 'claude', 'wolfram', 'desmos',
  'geogebra', 'opencourseware', 'arxiv', 'ieee', 'sciencedirect', 'researchgate', 'mdn web docs', 'w3schools',
  'leetcode', 'hackerrank', 'duolingo', 'quizlet', 'eksi saat', 'minus+'
]

export const BROWSERS = ['chrome', 'msedge', 'firefox', 'opera', 'opera_gx', 'brave', 'vivaldi', 'arc', 'yandex', 'zen', 'safari', 'orion']

// Hızlı arama için tablolar
const APP_CATEGORY = new Map<string, Category>()
for (const [cat, list] of Object.entries(APP_LIST) as [Category, string[]][]) for (const a of list) APP_CATEGORY.set(a, cat)
const PRODUCTIVE_SET = new Set(PRODUCTIVE_APPS)

export interface CatalogHit {
  kind: 'distract-category' | 'productive' | 'youtube'
  category?: Category
  label: string
}

/** Program adı, kurulum yolu ve pencere başlığına bakarak katalogda eşleşme arar. */
export function lookup(app: string, path: string, title: string): CatalogHit | null {
  const a = app.toLowerCase()
  const p = path.toLowerCase().replace(/\//g, '\\') // macOS yolları: / → \ (kurallar Windows biçiminde)
  const t = title.toLowerCase()

  const cat = APP_CATEGORY.get(a)
  if (cat) return { kind: 'distract-category', category: cat, label: app }
  if (PRODUCTIVE_SET.has(a)) return { kind: 'productive', label: app }

  if (p && GAME_PATHS.some((g) => p.includes(g))) return { kind: 'distract-category', category: 'gaming', label: `${app} (oyun klasörü)` }

  if (BROWSERS.includes(a)) {
    // YouTube Music müziktir; çalışırken müzik dinlemek serbest
    if (t.includes('youtube music')) return { kind: 'productive', label: 'YouTube Music' }
    // " - YouTube" sonrası tarayıcıya göre değişir: " - Google Chrome", " ve 2 sayfa daha - Kişisel - Microsoft Edge"...
    if (/(^|\s-\s)youtube(\s|$)/.test(t)) return { kind: 'youtube', label: 'YouTube' }
    for (const [c, list] of Object.entries(TITLE_LIST) as [Category, string[]][]) {
      const hit = list.find((k) => titleHas(t, k))
      if (hit) return { kind: 'distract-category', category: c, label: hit.trim() }
    }
    const prod = PRODUCTIVE_TITLES.find((k) => titleHas(t, k))
    if (prod) return { kind: 'productive', label: prod }
  }
  return null
}

// Kısa kalıplarda ("kick", "gain", "tabii") yanlış eşleşmeyi önlemek için kelime sınırı ara
function titleHas(t: string, k: string): boolean {
  if (k.length >= 7 || /[^a-zçğıöşü0-9 ]/.test(k)) return t.includes(k)
  return new RegExp(`(^|[^a-zçğıöşü0-9])${k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}([^a-zçğıöşü0-9]|$)`).test(t)
}

/** YouTube pencere başlığından video adını çıkarır: "(3) Video Adı - YouTube - Google Chrome" -> "Video Adı" */
export function youtubeTitle(title: string): string {
  const t = title.replace(/^\(\d+\)\s*/, '')
  // Tarayıcılar sona farklı ekler koyar ("- Google Chrome", "- Kişisel - Microsoft Edge",
  // "ve 2 sayfa daha"...). En güvenlisi: son " - YouTube" kalıbından öncesini almak.
  // Not: toLowerCase() kullanmıyoruz; Türkçe "İ" küçülünce 2 karaktere dönüşüp konumları kaydırıyor.
  const matches = [...t.matchAll(/\s-\sYouTube/gi)]
  if (!matches.length) return '' // başlık "YouTube" ile başlıyorsa ana sayfa / akış: video yok
  return t.slice(0, matches[matches.length - 1].index).trim()
}

/** Tanınmayan bir pencere için kısa anahtar: program adı, tarayıcıdaysa site adı tahmini */
export function unknownKey(app: string, title: string): { key: string; label: string } {
  const a = app.toLowerCase()
  if (BROWSERS.includes(a)) {
    let parts = title.replace(/\s+(ve \d+ sayfa daha|and \d+ more pages?)/i, '')
      .split(/\s+[-–—|]\s+/).map((s) => s.trim()).filter(Boolean)
    // Edge sona profil adını da ekler: "Sayfa - Site - Kişisel - Microsoft Edge"
    if (a === 'msedge' && parts.length >= 3 && /edge$/i.test(parts[parts.length - 1])) parts = parts.slice(0, -1)
    // "Sayfa başlığı - Site adı - Google Chrome" -> "Site adı"
    // son parça tarayıcı adı (Edge'de profil adı); ondan önceki genelde site adı
    const site = parts.length >= 3 ? parts[parts.length - 2] : parts.length === 2 ? parts[0] : ''
    if (site) return { key: `site:${site.toLowerCase()}`, label: `${site} (tarayıcı)` }
  }
  return { key: `app:${a}`, label: app }
}
