/*
 * Hazme una foto — overlay para OBS
 * ----------------------------------
 * Streamer.bot (WebSocket) avisa del canje  ->  OBS (WebSocket) hace la captura
 * de la fuente de cámara  ->  animación en pantalla  ->  Discord (webhook).
 *
 * Configuración por URL. Los secretos van en el HASH (#...), que nunca sale del
 * navegador; el resto puede ir en ?query o en #hash indistintamente.
 */
'use strict';

/* ======================= Configuración ======================= */
const P = (() => {
  const q = new URLSearchParams(location.search);
  const h = new URLSearchParams(location.hash.slice(1));
  const cfg = window.FOTO_CONFIG || {};   // config.js local (cargador de OBS)
  const get = (k, d) => h.get(k) ?? q.get(k) ?? (cfg[k] != null ? String(cfg[k]) : d);
  const num = (k, d) => { const v = Number(get(k, d)); return Number.isFinite(v) ? v : d; };
  return {
    obsHost: get('obsHost', '127.0.0.1'),
    obsPort: get('obsPort', '4455'),
    obsPass: get('obsPass', ''),
    sbHost: get('sbHost', '127.0.0.1'),
    sbPort: get('sbPort', '8080'),
    sbPass: get('sbPass', ''),
    webhook: get('webhook', ''),
    source: get('source', 'CameraStack'),
    crop: get('crop', '0,0,0,0').split(',').map(Number).concat([0, 0, 0, 0]).slice(0, 4), // izq,arriba,der,abajo en px de la fuente
    rewards: get('reward', 'Hazme una foto').split('|').map(s => s.trim().toLowerCase()).filter(Boolean),
    countdown: Math.max(1, Math.min(10, num('countdown', 3))),
    hold: Math.max(2, num('hold', 6)),
    volume: Math.max(0, Math.min(1, num('volume', 0.6))),
    preview: get('preview', '1') !== '0',
    previewFps: Math.max(2, Math.min(30, num('previewFps', 10))),
    quality: Math.max(0.5, Math.min(1, num('quality', 0.92))),
    channel: get('channel', ''),
    title: get('title', '📸 ¡Foto del directo!'),
    refundAction: get('refundAction', ''),
    test: get('test') === '1',
    dry: get('dry') === '1',
    debug: get('debug') === '1',
  };
})();

/* ======================= Utilidades ======================= */
const $ = id => document.getElementById(id);
const sleep = ms => new Promise(r => setTimeout(r, ms));
const LOG = [];
function log(...a) {
  const line = `[${new Date().toLocaleTimeString()}] ` + a.map(x => (typeof x === 'string' ? x : JSON.stringify(x))).join(' ');
  console.log('[foto]', ...a);
  if (!P.debug) return;
  LOG.push(line); if (LOG.length > 14) LOG.shift();
  $('log').textContent = LOG.join('\n');
}
function dot(id, ok) { const el = $(id); if (el) el.className = ok ? 'ok' : 'bad'; }

async function sha256b64(text) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  let s = ''; for (const b of new Uint8Array(buf)) s += String.fromCharCode(b);
  return btoa(s);
}
const authHash = async (pass, salt, challenge) => sha256b64((await sha256b64(pass + salt)) + challenge);

function loadImage(src) {
  return new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error('imagen inválida')); i.src = src; });
}

/* Escala el escenario 1920x1080 al tamaño real de la browser source */
function fit() {
  const s = Math.min(innerWidth / 1920, innerHeight / 1080);
  $('stage').style.transform = `translate(${(innerWidth - 1920 * s) / 2}px, ${(innerHeight - 1080 * s) / 2}px) scale(${s})`;
}
addEventListener('resize', fit); fit();

/* ======================= Sonido (sintetizado, sin ficheros) ======================= */
let AC;
function ac() { AC = AC || new (window.AudioContext || window.webkitAudioContext)(); if (AC.state === 'suspended') AC.resume(); return AC; }
function beep(freq, dur = 0.14) {
  if (!P.volume) return;
  try {
    const a = ac(), t = a.currentTime, o = a.createOscillator(), g = a.createGain();
    o.type = 'sine'; o.frequency.value = freq;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(P.volume * 0.45, t + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(a.destination); o.start(t); o.stop(t + dur + 0.05);
  } catch (e) { log('audio', e.message); }
}
function shutter() {
  if (!P.volume) return;
  try {
    const a = ac(), t0 = a.currentTime;
    const len = Math.floor(a.sampleRate * 0.3), buf = a.createBuffer(1, len, a.sampleRate), d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    const click = (t, f, peak, decay) => {
      const s = a.createBufferSource(); s.buffer = buf;
      const bp = a.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = f; bp.Q.value = 0.9;
      const g = a.createGain();
      g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(P.volume * peak, t + 0.004);
      g.gain.exponentialRampToValueAtTime(0.0001, t + decay);
      s.connect(bp).connect(g).connect(a.destination); s.start(t); s.stop(t + decay + 0.02);
    };
    click(t0, 3200, 0.9, 0.06);          // espejo arriba
    click(t0 + 0.085, 2200, 0.75, 0.09); // cortinilla
    click(t0 + 0.11, 700, 0.35, 0.18);   // cuerpo
  } catch (e) { log('audio', e.message); }
}

/* ======================= Cliente OBS WebSocket v5 ======================= */
class OBS {
  constructor() { this.ws = null; this.ready = false; this.pending = new Map(); this.n = 0; this.srcW = 0; }
  connect() {
    let ws;
    try { ws = new WebSocket(`ws://${P.obsHost}:${P.obsPort}`); } catch (e) { log('OBS', e.message); return this.retry(); }
    this.ws = ws;
    ws.onmessage = async e => {
      const m = JSON.parse(e.data);
      if (m.op === 0) {                       // Hello
        const d = { rpcVersion: 1, eventSubscriptions: 0 };
        if (m.d.authentication) {
          if (!P.obsPass) log('OBS pide contraseña y no hay obsPass en la URL');
          d.authentication = await authHash(P.obsPass, m.d.authentication.salt, m.d.authentication.challenge);
        }
        ws.send(JSON.stringify({ op: 1, d }));
      } else if (m.op === 2) {                // Identified
        this.ready = true; dot('dotObs', true); log(`OBS conectado (rpc ${m.d.negotiatedRpcVersion})`);
      } else if (m.op === 7) {                // RequestResponse
        const p = this.pending.get(m.d.requestId); if (!p) return;
        this.pending.delete(m.d.requestId);
        const st = m.d.requestStatus || {};
        st.result ? p.res(m.d.responseData || {}) : p.rej(new Error(`OBS ${m.d.requestType}: ${st.code} ${st.comment || ''}`.trim()));
      }
    };
    ws.onclose = e => {
      const was = this.ready; this.ready = false; dot('dotObs', false);
      for (const p of this.pending.values()) p.rej(new Error('OBS desconectado'));
      this.pending.clear();
      if (e.code === 4009) log('OBS: contraseña incorrecta');
      else if (was) log(`OBS desconectado (${e.code})`);
      this.retry();
    };
  }
  retry() { clearTimeout(this.t); this.t = setTimeout(() => this.connect(), 3000); }
  call(requestType, requestData = {}, timeout = 10000) {
    return new Promise((res, rej) => {
      if (!this.ready) return rej(new Error('OBS no conectado'));
      const requestId = 'r' + (++this.n);
      const t = setTimeout(() => { this.pending.delete(requestId); rej(new Error(`OBS ${requestType}: timeout`)); }, timeout);
      this.pending.set(requestId, { res: v => { clearTimeout(t); res(v); }, rej: e => { clearTimeout(t); rej(e); } });
      this.ws.send(JSON.stringify({ op: 6, d: { requestType, requestId, requestData } }));
    });
  }
  async shot({ width, format = 'jpg', q = 80 } = {}) {
    const d = { sourceName: P.source, imageFormat: format };
    if (format !== 'png') d.imageCompressionQuality = q;
    if (width) d.imageWidth = Math.round(width);
    return loadImage((await this.call('GetSourceScreenshot', d)).imageData);
  }
  /* Ancho nativo de la fuente (para traducir el recorte a cualquier tamaño) */
  async nativeWidth() {
    if (!this.srcW) this.srcW = (await this.shot({ q: 5 })).naturalWidth;
    return this.srcW;
  }
}

/* Recorta según P.crop (px de la fuente nativa) y pinta en un canvas */
function cropTo(img, canvas, nativeW, outW) {
  const k = img.naturalWidth / nativeW;
  const [l, t, r, b] = P.crop.map(v => v * k);
  const sw = img.naturalWidth - l - r, sh = img.naturalHeight - t - b;
  const w = Math.round(outW || sw), h = Math.round(w * sh / sw);
  if (canvas.width !== w) canvas.width = w;
  if (canvas.height !== h) canvas.height = h;
  canvas.getContext('2d').drawImage(img, l, t, sw, sh, 0, 0, w, h);
  return { w, h };
}

/* ======================= Cliente Streamer.bot WebSocket ======================= */
class SB {
  constructor(onEvent) { this.onEvent = onEvent; this.ready = false; }
  connect() {
    let ws;
    try { ws = new WebSocket(`ws://${P.sbHost}:${P.sbPort}/`); } catch (e) { log('SB', e.message); return this.retry(); }
    this.ws = ws;
    ws.onmessage = async e => {
      let m; try { m = JSON.parse(e.data); } catch { return; }
      if (m.request === 'Hello') {
        if (m.authentication) {
          if (!P.sbPass) { log('Streamer.bot pide contraseña y no hay sbPass en la URL'); }
          const authentication = await authHash(P.sbPass, m.authentication.salt, m.authentication.challenge);
          this.send({ request: 'Authenticate', id: 'auth', authentication });
        } else this.subscribe();
        return;
      }
      if (m.id === 'auth') { m.status === 'ok' ? this.subscribe() : log('Streamer.bot: contraseña incorrecta', m.error || ''); return; }
      if (m.id === 'sub') {
        this.ready = m.status === 'ok'; dot('dotSb', this.ready);
        log(this.ready ? 'Streamer.bot conectado y suscrito a canjes' : 'Streamer.bot: fallo al suscribirse ' + (m.error || ''));
        return;
      }
      if (m.event && m.event.source === 'Twitch' && m.event.type === 'RewardRedemption') this.onEvent(m.data || {});
    };
    ws.onclose = () => {
      if (this.ready) log('Streamer.bot desconectado');
      this.ready = false; dot('dotSb', false); this.retry();
    };
  }
  retry() { clearTimeout(this.t); this.t = setTimeout(() => this.connect(), 3000); }
  send(o) { try { this.ws && this.ws.readyState === 1 && this.ws.send(JSON.stringify(o)); } catch (e) { log('SB send', e.message); } }
  subscribe() { this.send({ request: 'Subscribe', id: 'sub', events: { Twitch: ['RewardRedemption'] } }); }
  doAction(name, args) { this.send({ request: 'DoAction', id: 'act' + Date.now(), action: { name }, args }); }
}

/* ======================= Avatar de Twitch ======================= */
/* Dos servicios públicos sin clave en paralelo; gana el primero que responda. */
const AVATARS = new Map();
async function fetchAvatar(login) {
  if (!login) return '';
  if (AVATARS.has(login)) return AVATARS.get(login);
  const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 4000);
  const ok = url => { url = String(url || '').trim(); if (!/^https:\/\/static-cdn\.jtvnw\.net\//.test(url)) throw new Error('no avatar'); return url; };
  const enc = encodeURIComponent(login);
  try {
    const url = await Promise.any([
      fetch(`https://api.ivr.fi/v2/twitch/user?login=${enc}`, { signal: ctl.signal })
        .then(r => r.json()).then(j => ok((Array.isArray(j) ? j[0] : j)?.logo)),
      fetch(`https://decapi.me/twitch/avatar/${enc}`, { signal: ctl.signal })
        .then(r => r.text()).then(ok),
    ]);
    ctl.abort(); AVATARS.set(login, url); return url;
  } catch { return ''; } finally { clearTimeout(t); }
}
function initialsAvatar(name) {
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const g = c.getContext('2d'); g.fillStyle = '#9146ff'; g.fillRect(0, 0, 128, 128);
  g.fillStyle = '#fff'; g.font = '900 64px Inter, Segoe UI, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText((name || '?').slice(0, 1).toUpperCase(), 64, 68);
  return c.toDataURL();
}

/* ======================= Discord ======================= */
async function sendDiscord(job, blob) {
  const url = new URL(P.webhook);
  url.searchParams.set('wait', 'true');
  const desc = [`**${job.name}** ha canjeado *${job.rewardTitle}*`];
  if (job.input) desc.push(`> ${job.input.slice(0, 300)}`);
  const embed = {
    title: P.title,
    description: desc.join('\n'),
    color: 0x9146ff,
    image: { url: 'attachment://foto.jpg' },
    author: { name: job.name },
    footer: { text: P.channel ? `twitch.tv/${P.channel}` : 'Twitch' },
    timestamp: new Date().toISOString(),
  };
  if (P.channel) embed.url = `https://twitch.tv/${P.channel}`;
  if (job.avatar && job.avatar.startsWith('https://')) embed.author.icon_url = job.avatar;
  if (job.login) embed.author.url = `https://twitch.tv/${job.login}`;
  const payload = { allowed_mentions: { parse: [] }, embeds: [embed], attachments: [{ id: 0, filename: 'foto.jpg' }] };

  for (let attempt = 1; attempt <= 3; attempt++) {
    const fd = new FormData();
    fd.append('payload_json', JSON.stringify(payload));
    fd.append('files[0]', blob, 'foto.jpg');
    let r;
    try { r = await fetch(url, { method: 'POST', body: fd }); }
    catch (e) { log(`Discord red (intento ${attempt})`, e.message); await sleep(1500 * attempt); continue; }
    if (r.ok) return r.json().catch(() => ({}));
    if (r.status === 429) {
      const j = await r.json().catch(() => ({}));
      const wait = Math.min(15, Number(j.retry_after) || 2);
      log(`Discord rate limit, reintento en ${wait}s`); await sleep(wait * 1000); continue;
    }
    const txt = await r.text().catch(() => '');
    if (r.status >= 500) { log(`Discord ${r.status}, reintento`); await sleep(1500 * attempt); continue; }
    throw new Error(`Discord ${r.status} ${txt.slice(0, 160)}`);
  }
  throw new Error('Discord: sin respuesta tras 3 intentos');
}

/* ======================= Animación + flujo ======================= */
function chip(text, cls = '') {
  const c = $('chip'); c.textContent = text; c.className = 'on ' + cls;
}
function resetBooth() {
  $('booth').classList.add('hidden');
  for (const id of ['intro', 'polaroid', 'photo', 'caption', 'chip', 'count', 'hud', 'smile', 'num']) $(id).className = '';
  $('photo').removeAttribute('src');
  $('live').getContext('2d').clearRect(0, 0, $('live').width, $('live').height);
}
function setFrameAspect(w, h) {
  const H = 640, W = Math.round(H * w / h);
  document.documentElement.style.setProperty('--frame-h', H + 'px');
  document.documentElement.style.setProperty('--frame-w', Math.min(W, 1100) + 'px');
}
function countdownStep(n) {
  $('count').className = 'on';
  const num = $('num'); num.textContent = n;
  num.className = ''; void num.offsetWidth; num.className = 'pop';
  const ring = $('ring');
  ring.style.transition = 'none'; ring.style.strokeDashoffset = '0'; void ring.getBoundingClientRect();
  ring.style.transition = 'stroke-dashoffset 1s linear'; ring.style.strokeDashoffset = '339.3';
}
function smile() {
  $('count').className = 'gone';
  const s = $('smile'); s.textContent = '¡Sonríe! 📸'; s.className = ''; void s.offsetWidth; s.className = 'on';
}
/* Carga el avatar con tiempo límite para que no aparezca a medias */
async function preloadAvatar(login, name, ms = 2500) {
  const fallback = initialsAvatar(name);
  const work = (async () => {
    const url = await fetchAvatar(login);
    if (!url) return '';
    const img = new Image(); img.referrerPolicy = 'no-referrer'; img.src = url;
    await img.decode(); return url;
  })().catch(() => '');
  const url = await Promise.race([work, sleep(ms).then(() => '')]);
  return { url, src: url || fallback };
}

const obs = new OBS();
const sb = new SB(onRedemption);
const queue = [];
const seen = new Set();
let busy = false;

function onRedemption(d) {
  const r = d.reward || {};
  const title = String(r.title ?? d.title ?? d.rewardName ?? '').trim();
  const rid = String(r.id ?? d.rewardId ?? '').trim();
  if (!P.rewards.includes(title.toLowerCase()) && !P.rewards.includes(rid.toLowerCase())) return;
  const id = d.redemptionId || d.id || `${Date.now()}-${Math.random()}`;
  if (seen.has(id)) return; seen.add(id);
  const u = d.user || {};
  const job = {
    id,
    rewardId: rid,
    rewardTitle: title || 'Hazme una foto',
    name: u.name || d.user_name || d.userName || u.login || d.user_login || 'alguien',
    login: String(u.login || d.user_login || d.userLogin || u.name || '').toLowerCase(),
    input: d.userInput || d.user_input || '',
    isTest: !!d.isTest,
  };
  job.avatarP = preloadAvatar(job.login, job.name, 2500); // se precarga mientras espera en cola
  log(`Canje de ${job.name}${job.isTest ? ' (test)' : ''}`);
  queue.push(job); pump();
}

async function pump() {
  if (busy) return; busy = true;
  while (queue.length) {
    const job = queue.shift();
    try { await run(job); }
    catch (e) {
      log('ERROR', e.message);
      if (P.refundAction && !job.isTest && !job.refunded) {
        job.refunded = true;
        sb.doAction(P.refundAction, { redemptionId: job.id, rewardId: job.rewardId, user: job.name, reason: e.message });
        log(`Pedida devolución con la acción "${P.refundAction}"`);
      }
      await sleep(400); resetBooth();
    }
    await sleep(600);
  }
  busy = false;
}

async function run(job) {
  if (!obs.ready) throw new Error('OBS no conectado: no puedo hacer la foto');
  const avatarP = job.avatarP || preloadAvatar(job.login, job.name);
  const nativeW = await obs.nativeWidth();

  // Preparar tamaño del marco con un primer fotograma
  const first = await obs.shot({ width: 640, q: 60 });
  const { w, h } = cropTo(first, $('live'), nativeW, 600);
  setFrameAspect(w, h);

  // Entrada
  const av = await avatarP;
  job.avatar = av.url;
  $('avatar').src = av.src;
  $('userName').textContent = job.name;
  $('capName').textContent = '@' + job.name;
  $('capDate').textContent = new Date().toLocaleDateString('es-ES', { day: '2-digit', month: '2-digit', year: '2-digit' }).replace(/\//g, '·');
  $('booth').classList.remove('hidden');
  $('intro').className = 'in';
  $('polaroid').className = 'in';
  $('hud').className = '';

  // Visor en directo
  let live = P.preview;
  const loop = (async () => {
    const frameMs = 1000 / P.previewFps;
    while (live) {
      const t = performance.now();
      try { cropTo(await obs.shot({ width: 540 / Math.max(0.2, 1 - (P.crop[0] + P.crop[2]) / nativeW), q: 55 }), $('live'), nativeW, 600); }
      catch (e) { /* un fotograma perdido no importa */ }
      await sleep(Math.max(0, frameMs - (performance.now() - t)));
    }
  })();

  await sleep(1300);

  // Cuenta atrás
  for (let n = P.countdown; n >= 1; n--) {
    countdownStep(n); beep(n === 1 ? 1175 : 880);
    await sleep(1000);
  }
  smile(); beep(1568, 0.22);
  await sleep(500);

  // Captura a resolución completa
  const fullP = obs.shot({ format: 'png' });
  $('flash').className = ''; void $('flash').offsetWidth; $('flash').className = 'go';
  shutter();
  const full = await fullP;
  live = false; await loop;

  const out = document.createElement('canvas');
  cropTo(full, out, full.naturalWidth);
  const blob = await new Promise(res => out.toBlob(res, 'image/jpeg', P.quality));
  if (!blob) throw new Error('no se pudo codificar la foto');
  const objUrl = URL.createObjectURL(blob);
  $('photo').src = objUrl;
  await $('photo').decode().catch(() => {});

  // Revelado
  $('count').className = ''; $('smile').className = '';
  $('hud').className = 'off';
  $('photo').className = 'develop';
  $('polaroid').className = 'shot';
  $('caption').className = 'on';
  $('intro').className = 'out';
  log(`Foto ${out.width}x${out.height}, ${(blob.size / 1024).toFixed(0)} KB`);

  // Envío
  const send = (async () => {
    if (P.dry) { chip('🧪 Modo prueba: no se envía a Discord'); return; }
    if (!P.webhook) { chip('⚠️ Falta el webhook de Discord', 'err'); throw new Error('sin webhook'); }
    chip('Enviando a Discord…');
    await sendDiscord(job, blob);
    dot('dotDc', true);
    chip('✓ Publicada en Discord', 'ok'); log('Discord OK');
  })().catch(e => { dot('dotDc', false); chip('✗ No se pudo enviar a Discord', 'err'); throw e; });

  const holdP = sleep(P.hold * 1000);
  let sendErr = null;
  await Promise.all([holdP, send.catch(e => { sendErr = e; })]);

  // Salida
  $('chip').className = '';
  $('polaroid').className = 'out';
  await sleep(850);
  resetBooth();
  URL.revokeObjectURL(objUrl);
  if (sendErr) throw sendErr;
}

/* ======================= Arranque ======================= */
if (P.debug) $('debug').classList.remove('hidden');
log(`Fuente "${P.source}", recompensa(s): ${P.rewards.join(' | ')}${P.dry ? ' · MODO PRUEBA' : ''}`);
obs.connect();
sb.connect();

// Disparo manual para probar sin canjear: ?test=1 (una vez al cargar) o window.fotoTest()
window.fotoTest = (name = 'Serg4Cano') => onRedemption({
  redemptionId: 'test-' + Date.now(), isTest: true,
  reward: { title: P.rewards[0] || 'Hazme una foto', id: '' },
  user: { name, login: name.toLowerCase() }, userInput: '',
});
if (P.test) {
  const wait = setInterval(() => { if (obs.ready) { clearInterval(wait); setTimeout(() => window.fotoTest(), 800); } }, 300);
}
