import { liveTotals, fmt, startOfToday, syncEnabled } from './lib.js';

const $ = (id) => document.getElementById(id);
let state = null;
let stopArmed = false;
let stopTimer = null;

async function refresh() {
  const r = await chrome.runtime.sendMessage({ type: 'get' });
  if (r && !r.error) { state = r; render(); }
}

async function send(type) {
  const r = await chrome.runtime.sendMessage({ type });
  if (r && !r.error) { state = r; render(); }
}

function render() {
  if (!state) return;
  const s = state.session;
  const t = liveTotals(s);

  $('net').textContent = fmt(t.net);
  $('net').className = 'net ' + (t.net < 0 ? 'neg' : 'pos');
  $('study').textContent = fmt(t.study, false);
  $('distract').textContent = fmt(t.distract, false);

  let status, mode;
  if (!s.running) { status = 'Oturum yok. Çalışmaya başlarken Başlat\'a bas.'; mode = 'off'; }
  else if (s.paused) { status = '⏸ Mola: sayaç durdu'; mode = 'paused'; }
  else if (s.mode === 'distract') { status = `📱 ${s.site}: geri sayıyor!`; mode = 'distract'; }
  else if (s.mode === 'checking') { status = '🔍 YouTube videosu kontrol ediliyor…'; mode = 'checking'; }
  else if (s.mode === 'idle') { status = '💤 Boştasın: sayaç durdu'; mode = 'idle'; }
  else if (s.source === 'youtube') { status = '🎬 Ders videosu: ileri sayıyor'; mode = 'study'; }
  else { status = '📚 Çalışıyorsun: ileri sayıyor'; mode = 'study'; }
  $('statusLine').textContent = status;
  document.body.dataset.mode = mode;

  // YouTube video kutusu
  const v = s.running && !s.paused ? s.video : null;
  $('videoBox').hidden = !v;
  if (v) {
    const byText = v.by === 'ai' ? 'yapay zekâ' : ''; // diğer kaynaklar zaten gerekçede yazıyor
    $('videoTitle').textContent = '🎬 ' + (v.title || 'YouTube videosu');
    $('videoTitle').title = v.title || '';
    if (v.verdict === 'checking') {
      $('videoBox').className = 'video checking';
      $('videoVerdict').textContent = 'Ders mi eğlence mi? Bakılıyor…';
      $('videoFix').hidden = true;
    } else {
      const study = v.verdict === 'study';
      $('videoBox').className = 'video ' + (study ? 'study' : 'fun');
      $('videoVerdict').textContent = (study ? '📚 Ders sayılıyor' : '🎮 Eğlence sayılıyor') +
        (v.reason ? ` · ${v.reason}` : '') + (byText ? ` (${byText})` : '');
      $('videoFix').hidden = false;
      $('videoFix').textContent = study ? 'Yanlış: bu eğlence' : 'Yanlış: bu bir ders videosu';
      $('videoFix').onclick = async () => {
        const r = await chrome.runtime.sendMessage({ type: 'overrideVideo', id: v.id, title: v.title, verdict: study ? 'fun' : 'study' });
        if (r && !r.error) { state = r; render(); }
      };
    }
  }
  $('ytLine').hidden = !(s.running && t.yt > 0);
  $('ytLine').textContent = `Bu oturumda YouTube'dan sayılan çalışma: ${fmt(t.yt, false)}`;

  $('startBtn').hidden = s.running;
  $('pauseBtn').hidden = !s.running;
  $('stopBtn').hidden = !s.running;
  $('pauseBtn').textContent = s.paused ? 'Devam' : 'Mola';
  $('stopBtn').textContent = stopArmed ? 'Emin misin?' : 'Bitir';

  const sod = startOfToday();
  let today = state.history
    .filter((h) => h.endedAt >= sod)
    .reduce((a, h) => a + h.studyMs - h.distractMs, 0);
  if (s.running) today += t.net;
  $('today').textContent = fmt(today);

  const ul = $('history');
  ul.replaceChildren();
  const items = state.history.slice(0, 8);
  if (!items.length) {
    const li = document.createElement('li');
    li.textContent = 'Henüz bitmiş oturum yok';
    ul.append(li);
  }
  for (const h of items) {
    const li = document.createElement('li');
    const d = new Date(h.startedAt);
    const left = document.createElement('span');
    left.textContent = d.toLocaleDateString('tr-TR', { day: '2-digit', month: 'short' }) + ' ' +
      d.toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' });
    const right = document.createElement('span');
    const net = h.studyMs - h.distractMs;
    right.textContent = fmt(net);
    right.className = net < 0 ? 'neg' : 'pos';
    li.append(left, right);
    ul.append(li);
  }

  const st = state.settings;
  const line = $('syncLine');
  line.className = 'sync';
  if (!syncEnabled(st)) {
    line.textContent = 'Arkadaş tablosu kapalı. ⚙️ Ayarlar\'dan bağlanabilirsin.';
  } else if (state.syncStatus && !state.syncStatus.ok) {
    line.textContent = '⚠️ Senkron hatası: ' + state.syncStatus.msg;
    line.className = 'sync err';
  } else {
    line.textContent = `☁️ ${st.username} · grup: ${st.groupCode}`;
  }
}

$('startBtn').addEventListener('click', () => send('start'));
$('pauseBtn').addEventListener('click', () => send(state.session.paused ? 'resume' : 'pause'));
$('stopBtn').addEventListener('click', () => {
  if (!stopArmed) {
    stopArmed = true;
    render();
    clearTimeout(stopTimer);
    stopTimer = setTimeout(() => { stopArmed = false; render(); }, 3000);
    return;
  }
  stopArmed = false;
  clearTimeout(stopTimer);
  send('stop');
});
$('openOptions').addEventListener('click', () => chrome.runtime.openOptionsPage());
$('openBoard').addEventListener('click', () => {
  const st = state?.settings || {};
  let url = chrome.runtime.getURL('board/index.html');
  if (syncEnabled(st)) {
    const p = new URLSearchParams({ url: st.supabaseUrl, key: st.supabaseKey, group: st.groupCode, me: st.username });
    url += '#' + p.toString();
  }
  chrome.tabs.create({ url });
});

refresh();
setInterval(render, 1000);   // saniye saniye akan sayaç
setInterval(refresh, 5000);  // arka plandan güncel durumu çek
