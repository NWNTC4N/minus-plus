import { DEFAULT_SETTINGS, DEFAULT_BLOCKLIST, normalizeDomain, supabaseHeaders } from './lib.js';

const $ = (id) => document.getElementById(id);

async function loadSettings() {
  const { settings } = await chrome.storage.local.get('settings');
  return { ...DEFAULT_SETTINGS, ...(settings || {}) };
}

function fill(st) {
  $('blocklist').value = st.blocklist.join('\n');
  $('idleMinutes').value = st.idleMinutes;
  $('outsideChrome').value = st.outsideChrome;
  $('username').value = st.username;
  $('groupCode').value = st.groupCode;
  $('supabaseUrl').value = st.supabaseUrl;
  $('supabaseKey').value = st.supabaseKey;
  $('shareSite').checked = st.shareSite;
  $('alarmEnabled').checked = st.alarmEnabled;
  $('alarmSound').value = st.alarmSound;
  $('alarmVolume').value = st.alarmVolume;
  $('alarmRepeatMin').value = String(st.alarmRepeatMin);
  $('notifyEnabled').checked = st.notifyEnabled;
  $('aiVideoCheck').checked = st.aiVideoCheck;
  $('studyChannels').value = (st.studyChannels || []).join('\n');
}

function read() {
  const list = [...new Set($('blocklist').value.split(/[\n,]+/).map(normalizeDomain).filter(Boolean))];
  const idle = Math.min(120, Math.max(1, Number($('idleMinutes').value) || DEFAULT_SETTINGS.idleMinutes));
  return {
    blocklist: list,
    idleMinutes: idle,
    outsideChrome: $('outsideChrome').value,
    username: $('username').value.trim().slice(0, 32),
    groupCode: $('groupCode').value.trim().toLowerCase().slice(0, 64),
    supabaseUrl: $('supabaseUrl').value.trim().replace(/\/+$/, ''),
    supabaseKey: $('supabaseKey').value.trim(),
    shareSite: $('shareSite').checked,
    alarmEnabled: $('alarmEnabled').checked,
    alarmSound: $('alarmSound').value,
    alarmVolume: Number($('alarmVolume').value),
    alarmRepeatMin: Number($('alarmRepeatMin').value),
    notifyEnabled: $('notifyEnabled').checked,
    aiVideoCheck: $('aiVideoCheck').checked,
    studyChannels: [...new Set($('studyChannels').value.split('\n').map((s) => s.trim()).filter(Boolean))].slice(0, 200)
  };
}

$('clearVerdicts').addEventListener('click', async () => {
  await chrome.runtime.sendMessage({ type: 'clearVerdicts' });
  $('clearResult').textContent = ' Sıfırlandı ✓';
  setTimeout(() => ($('clearResult').textContent = ''), 2000);
});

$('testAlarm').addEventListener('click', () => {
  chrome.runtime.sendMessage({ type: 'testAlarm', sound: $('alarmSound').value, volume: Number($('alarmVolume').value) });
});

$('save').addEventListener('click', async () => {
  const st = read();
  if (st.groupCode && st.groupCode.length < 3) {
    $('saved').textContent = 'Grup kodu en az 3 karakter olmalı.';
    $('saved').className = 'err';
    return;
  }
  await chrome.storage.local.set({ settings: st });
  fill(st);
  $('saved').textContent = 'Kaydedildi ✓';
  $('saved').className = '';
  setTimeout(() => ($('saved').textContent = ''), 2500);
});

$('resetList').addEventListener('click', () => {
  $('blocklist').value = DEFAULT_BLOCKLIST.join('\n');
});

$('test').addEventListener('click', async () => {
  const st = read();
  const out = $('testResult');
  out.className = 'hint';
  if (!st.supabaseUrl || !st.supabaseKey) { out.textContent = 'URL ve anahtarı gir.'; return; }
  out.textContent = 'Deneniyor…';
  try {
    const res = await fetch(st.supabaseUrl + '/rest/v1/live_status?select=username&limit=1', {
      headers: supabaseHeaders(st.supabaseKey)
    });
    if (res.ok) { out.textContent = 'Bağlantı çalışıyor ✓ (Kaydet\'e basmayı unutma)'; out.className = 'hint ok'; }
    else { out.textContent = `Hata ${res.status}: ${(await res.text()).slice(0, 160)}`; out.className = 'hint err'; }
  } catch (e) {
    out.textContent = 'Ulaşılamadı: ' + (e.message || e);
    out.className = 'hint err';
  }
});

loadSettings().then(fill);
