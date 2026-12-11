// Eksi Saat — arkadaş skor tablosu
// Ayarlar link sonundaki #url=...&key=...&group=... kısmından ya da bu tarayıcıda kayıtlı bilgiden okunur.

(function () {
  const $ = (id) => document.getElementById(id);
  const STORE = 'eksisaat.board';
  const STALE_MS = 2 * 60 * 1000;
  let cfg = null;
  let live = [];
  let logs = [];
  let range = 'today';

  // ---------- yardımcılar ----------
  function fmt(ms, signed = true) {
    const total = Math.floor(Math.abs(ms) / 1000);
    const neg = ms < 0 && total > 0;
    const h = Math.floor(total / 3600);
    const m = Math.floor((total % 3600) / 60);
    const s = total % 60;
    const str = `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
    return signed ? (neg ? '−' : '+') + str : str;
  }
  function el(tag, cls, text) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text; // kullanıcı adları her zaman textContent ile: XSS'e kapalı
    return e;
  }
  function startOfToday() { const d = new Date(); d.setHours(0, 0, 0, 0); return d; }
  function startOfWeek() {
    const d = startOfToday();
    const day = (d.getDay() + 6) % 7; // Pazartesi = 0
    d.setDate(d.getDate() - day);
    return d;
  }
  function headers(key) {
    const h = { apikey: key };
    if (key.startsWith('eyJ')) h.Authorization = 'Bearer ' + key;
    return h;
  }
  function ago(ms) {
    const m = Math.round(ms / 60000);
    if (m < 60) return m + ' dk önce';
    const h = Math.round(m / 60);
    if (h < 24) return h + ' sa önce';
    return Math.round(h / 24) + ' gün önce';
  }

  // ---------- ayarlar ----------
  function readConfig() {
    const p = new URLSearchParams(location.hash.slice(1));
    if (p.get('demo') === '1') return { demo: true, group: 'demo-grup', me: 'umut' };
    const fromHash = { url: p.get('url') || '', key: p.get('key') || '', group: p.get('group') || '', me: p.get('me') || '' };
    if (fromHash.url && fromHash.key && fromHash.group) {
      try { localStorage.setItem(STORE, JSON.stringify(fromHash)); } catch {}
      return fromHash;
    }
    try {
      const saved = JSON.parse(localStorage.getItem(STORE) || 'null');
      if (saved && saved.url && saved.key && saved.group) return saved;
    } catch {}
    return null;
  }

  function shareLink() {
    const p = new URLSearchParams({ url: cfg.url, key: cfg.key, group: cfg.group });
    const base = location.href.split('#')[0];
    return base + '#' + p.toString();
  }

  // ---------- veri ----------
  async function q(path) {
    const res = await fetch(cfg.url.replace(/\/+$/, '') + '/rest/v1/' + path, { headers: headers(cfg.key) });
    if (!res.ok) throw new Error(`${res.status}: ${(await res.text()).slice(0, 160)}`);
    return res.json();
  }

  async function load() {
    if (cfg.demo) { demoData(); render(); return; }
    try {
      const g = encodeURIComponent(cfg.group);
      const since = encodeURIComponent(startOfWeek().toISOString());
      const [l, s] = await Promise.all([
        q(`live_status?group_code=eq.${g}&select=*`),
        q(`session_log?group_code=eq.${g}&ended_at=gte.${since}&select=username,ended_at,study_ms,distract_ms,net_ms,yt_study_ms&order=ended_at.desc&limit=2000`)
      ]);
      live = l; logs = s;
      $('err').textContent = '';
    } catch (e) {
      $('err').textContent = 'Veri alınamadı: ' + (e.message || e);
    }
    render();
  }

  // Son gönderimden bu yana geçen süreyi tahmin ederek saniye saniye akıt
  function liveView(r, now) {
    const age = now - Date.parse(r.updated_at);
    const active = r.mode !== 'off';
    const stale = active && age > STALE_MS;
    let study = Number(r.study_ms), distract = Number(r.distract_ms), yt = Number(r.yt_study_ms || 0);
    if (active && !stale && age > 0) {
      if (r.mode === 'study') { study += age; if (r.video_title) yt += age; }
      if (r.mode === 'distract') distract += age;
    }
    return { ...r, study, distract, yt, net: study - distract, stale, age, active };
  }

  // ---------- çizim ----------
  function render() {
    const now = Date.now();
    const views = live.map((r) => liveView(r, now));

    // Şu an kartları
    const order = { study: 0, distract: 1, idle: 2, paused: 3, off: 4 };
    views.sort((a, b) => (a.active === b.active ? 0 : a.active ? -1 : 1) || (b.net - a.net) || (order[a.mode] - order[b.mode]));
    const box = $('live');
    box.replaceChildren();
    if (!views.length) box.append(el('p', 'muted', 'Henüz kimse bağlanmadı. Eklentide bir oturum başlatınca burada görünecek.'));
    for (const v of views) {
      let cls = v.mode, st;
      if (v.stale) { cls = 'stale'; st = `⚠️ Bağlantı yok (${ago(v.age)})`; }
      else if (v.mode === 'study' && v.video_title) st = '🎬 ' + v.video_title;
      else if (v.mode === 'study') st = '📚 Çalışıyor';
      else if (v.mode === 'distract') st = v.site ? `📱 ${v.site} sitesinde` : '📱 Vakit kaybediyor';
      else if (v.mode === 'idle') st = '💤 Boşta';
      else if (v.mode === 'paused') st = '⏸ Molada';
      else st = `Oturum yok · son görülme ${ago(v.age)}`;
      const card = el('div', 'card ' + cls + (cfg.me && v.username === cfg.me ? ' me' : ''));
      const name = el('div', 'name');
      name.append(el('span', null, v.username));
      card.append(name);
      if (v.active) card.append(el('div', 'net ' + (v.net < 0 ? 'neg' : 'pos'), fmt(v.net)));
      const stEl = el('div', 'st', st);
      stEl.title = st;
      card.append(stEl);
      if (v.active && v.yt > 60000) card.append(el('div', 'yt', `🎬 YouTube'dan: ${fmt(v.yt, false)}`));
      box.append(card);
    }

    // Sıralama tablosu: biten oturumlar + devam eden oturum
    const from = (range === 'today' ? startOfToday() : startOfWeek()).getTime();
    const agg = new Map();
    const add = (u, study, distract, yt) => {
      const a = agg.get(u) || { study: 0, distract: 0, yt: 0 };
      a.study += study; a.distract += distract; a.yt += yt;
      agg.set(u, a);
    };
    for (const s of logs) if (Date.parse(s.ended_at) >= from) add(s.username, Number(s.study_ms), Number(s.distract_ms), Number(s.yt_study_ms || 0));
    for (const v of views) if (v.active) add(v.username, v.study, v.distract, v.yt);

    const rows = [...agg.entries()].map(([u, a]) => ({ u, ...a, net: a.study - a.distract })).sort((a, b) => b.net - a.net);
    const tb = $('rank');
    tb.replaceChildren();
    if (!rows.length) {
      const tr = el('tr'); const td = el('td', 'muted', 'Bu aralıkta kayıt yok.'); td.colSpan = 6; tr.append(td); tb.append(tr);
    }
    const medals = ['🥇', '🥈', '🥉'];
    rows.forEach((r, i) => {
      const tr = el('tr', cfg.me && r.u === cfg.me ? 'me' : null);
      tr.append(
        el('td', null, medals[i] || String(i + 1)),
        el('td', null, r.u),
        el('td', 'r net ' + (r.net < 0 ? 'neg' : 'pos'), fmt(r.net)),
        el('td', 'r', fmt(r.study, false)),
        el('td', 'r neg', fmt(r.distract, false)),
        el('td', 'r muted', r.yt > 0 ? fmt(r.yt, false) : '–')
      );
      tb.append(tr);
    });
    if (rows.length && rows[rows.length - 1].net < 0 && rows.length > 1) {
      tb.lastChild.children[0].textContent = '🫠';
    }
  }

  // ---------- demo ----------
  function demoData() {
    if (live.length) return; // demo verisi bir kez üretilir, sonra akar
    const now = Date.now();
    const iso = (ms) => new Date(ms).toISOString();
    const H = 3600000, M = 60000;
    live = [
      { username: 'umut', mode: 'study', study_ms: 2 * H + 14 * M, distract_ms: 21 * M, yt_study_ms: 35 * M, site: null, video_title: 'MIT 6.002 Circuits and Electronics, Lecture 4', updated_at: iso(now - 5000) },
      { username: 'ece', mode: 'study', study_ms: 3 * H + 2 * M, distract_ms: 48 * M, site: null, updated_at: iso(now - 9000) },
      { username: 'baran', mode: 'distract', study_ms: 1 * H + 5 * M, distract_ms: 2 * H + 40 * M, site: 'tiktok.com', updated_at: iso(now - 3000) },
      { username: 'zeynep', mode: 'paused', study_ms: 1 * H + 50 * M, distract_ms: 10 * M, site: null, updated_at: iso(now - 60000) },
      { username: 'kaan', mode: 'idle', study_ms: 40 * M, distract_ms: 5 * M, site: null, updated_at: iso(now - 20000) },
      { username: 'mert', mode: 'study', study_ms: 30 * M, distract_ms: 0, site: null, updated_at: iso(now - 9 * M) },
      { username: 'deniz', mode: 'off', study_ms: 0, distract_ms: 0, site: null, updated_at: iso(now - 3 * H) }
    ].map((r) => ({ ...r, net_ms: r.study_ms - r.distract_ms }));
    const day = 24 * H;
    logs = [
      ['deniz', 0.2, 4 * H, 30 * M], ['ece', 1, 3 * H, 1 * H], ['umut', 1, 2 * H, 2 * H + 30 * M],
      ['baran', 2, 1 * H, 3 * H], ['zeynep', 2, 5 * H, 20 * M], ['kaan', 3, 2 * H, 1 * H]
    ].map(([u, d, s, x]) => ({ username: u, ended_at: iso(now - d * day), study_ms: s, distract_ms: x, net_ms: s - x }));
  }

  // ---------- başlangıç ----------
  function showSetup(msg) {
    $('setup').hidden = false; $('board').hidden = true;
    $('copyLink').hidden = true; $('changeCfg').hidden = true;
    $('groupLine').textContent = '';
    $('setupErr').textContent = msg || '';
  }

  function start() {
    cfg = readConfig();
    live = []; logs = [];
    if (!cfg) { showSetup(); return; }
    $('setup').hidden = true; $('board').hidden = false;
    $('changeCfg').hidden = false;
    $('copyLink').hidden = !!cfg.demo;
    $('groupLine').textContent = cfg.demo ? 'Demo verisi: gerçek bir grup değil' : 'Grup: ' + cfg.group;
    load();
  }

  $('connect').addEventListener('click', () => {
    const url = $('cfgUrl').value.trim().replace(/\/+$/, '');
    const key = $('cfgKey').value.trim();
    const group = $('cfgGroup').value.trim().toLowerCase();
    if (!/^https:\/\/.+/.test(url) || !key || group.length < 3) { $('setupErr').textContent = 'Üç alanı da doldur (grup kodu en az 3 karakter).'; return; }
    location.hash = new URLSearchParams({ url, key, group }).toString();
  });
  $('demo').addEventListener('click', () => { location.hash = 'demo=1'; });
  $('changeCfg').addEventListener('click', () => {
    try { localStorage.removeItem(STORE); } catch {}
    history.replaceState(null, '', location.pathname + location.search);
    showSetup();
  });
  $('copyLink').addEventListener('click', async () => {
    try { await navigator.clipboard.writeText(shareLink()); $('copyLink').textContent = 'Kopyalandı ✓'; }
    catch { prompt('Bu linki arkadaşlarına gönder:', shareLink()); }
    setTimeout(() => ($('copyLink').textContent = '🔗 Linki kopyala'), 2000);
  });
  document.querySelectorAll('.tab').forEach((b) => b.addEventListener('click', () => {
    range = b.dataset.range;
    document.querySelectorAll('.tab').forEach((x) => x.classList.toggle('active', x === b));
    render();
  }));
  window.addEventListener('hashchange', start);

  start();
  setInterval(() => { if (cfg && !$('board').hidden) render(); }, 1000);
  setInterval(() => { if (cfg && !cfg.demo && !$('board').hidden) load(); }, 15000);
})();
