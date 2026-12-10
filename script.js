/* Scrollytelling: Zelfde bank, andere wereld
   Vanilla JS: IntersectionObserver voor de scrollstappen, canvas voor de netwerken,
   Web Audio voor (optioneel) geluid. */
(() => {
  'use strict';

  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const lerp = (a, b, t) => a + (b - a) * t;
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const ease = t => t < .5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
  const pick = arr => arr[Math.floor(Math.random() * arr.length)];

  /* Lees data-v="phones pn:2 glitch" als { phones: true, pn: 2, glitch: true } */
  function parseV(el) {
    const o = {};
    (el.dataset.v || '').split(/\s+/).filter(Boolean).forEach(tok => {
      const [k, v] = tok.split(':');
      o[k] = v === undefined ? true : (isNaN(+v) ? v : +v);
    });
    return o;
  }

  function rng(seed) {
    return () => {
      seed |= 0; seed = seed + 0x6D2B79F5 | 0;
      let t = Math.imul(seed ^ seed >>> 15, 1 | seed);
      t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
      return ((t ^ t >>> 14) >>> 0) / 4294967296;
    };
  }

  /* =========================================================
     GELUID (Web Audio, geen bestanden nodig). Standaard uit.
     ========================================================= */
  const sound = {
    on: false, ctx: null, master: null,
    init() {
      if (this.ctx) return;
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      this.master.gain.value = 0.5;
      this.master.connect(this.ctx.destination);
    },
    tone(freq, dur, { type = 'sine', vol = 0.2, slide = 0, delay = 0 } = {}) {
      if (!this.on || !this.ctx) return;
      const t = this.ctx.currentTime + delay;
      const o = this.ctx.createOscillator(), g = this.ctx.createGain();
      o.type = type; o.frequency.setValueAtTime(freq, t);
      if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(20, freq + slide), t + dur);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(vol, t + 0.01);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      o.connect(g); g.connect(this.master);
      o.start(t); o.stop(t + dur + 0.02);
    },
    noise(dur, vol = 0.15) {
      if (!this.on || !this.ctx) return;
      const len = Math.floor(this.ctx.sampleRate * dur);
      const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const d = buf.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
      const src = this.ctx.createBufferSource(), g = this.ctx.createGain();
      g.gain.value = vol; src.buffer = buf; src.connect(g); g.connect(this.master); src.start();
    },
    ping(level = 0) { this.tone(880 + level * 120, 0.12, { vol: 0.12 }); this.tone(1320 + level * 160, 0.1, { vol: 0.08, delay: 0.06 }); },
    thud() { this.tone(140, 0.5, { type: 'sine', vol: 0.5, slide: -100 }); this.noise(0.25, 0.2); },
    glitch() { this.noise(0.12, 0.12); this.tone(220, 0.08, { type: 'square', vol: 0.05 }); },
    pop() { this.tone(520, 0.08, { type: 'triangle', vol: 0.18, slide: -300 }); },
    chime() { [523, 659, 784].forEach((f, i) => this.tone(f, 0.6, { vol: 0.12, delay: i * 0.09 })); },
    crack() { this.noise(0.6, 0.3); this.tone(90, 0.8, { vol: 0.4, slide: -60 }); },
  };
  const soundBtn = document.querySelector('.sound-btn');
  soundBtn.addEventListener('click', () => {
    sound.init();
    sound.on = !sound.on;
    if (sound.ctx && sound.ctx.state === 'suspended') sound.ctx.resume();
    soundBtn.setAttribute('aria-pressed', sound.on);
    soundBtn.textContent = sound.on ? '🔊 Geluid aan' : '🔇 Geluid uit';
    if (sound.on) sound.chime();
  });

  /* =========================================================
     SLAM: grote woorden over het scherm
     ========================================================= */
  const slamEl = document.querySelector('.slam');
  const slamText = slamEl.querySelector('span');
  let slamTimer = 0;
  function slam(text) {
    slamText.textContent = text;
    slamEl.classList.remove('is-on');
    void slamEl.offsetWidth; // herstart animatie
    slamEl.classList.add('is-on');
    sound.thud();
    if (!reduceMotion) {
      document.body.classList.add('shake');
      clearTimeout(slamTimer);
      slamTimer = setTimeout(() => document.body.classList.remove('shake'), 500);
    }
  }

  /* ---------- Canvas helpers ---------- */
  function setupCanvas(canvas) {
    const ctx = canvas.getContext('2d');
    const state = { w: 0, h: 0, ctx };
    const resize = () => {
      const r = canvas.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.round(r.width * dpr);
      canvas.height = Math.round(r.height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      state.w = r.width; state.h = r.height;
      state.onResize && state.onResize();
    };
    window.addEventListener('resize', resize);
    resize();
    return state;
  }
  function runWhenVisible(el, frame) {
    let on = false, raf = 0;
    const loop = (t) => { frame(t); if (on) raf = requestAnimationFrame(loop); };
    new IntersectionObserver(([e]) => {
      if (e.isIntersecting && !on) { on = true; raf = requestAnimationFrame(loop); }
      else if (!e.isIntersecting && on) { on = false; cancelAnimationFrame(raf); }
    }).observe(el);
  }

  /* =========================================================
     BLOK 1 — De casus
     ========================================================= */
  const casus = document.querySelector('.casus-stage');
  const feeds = { noor: casus.querySelector('[data-feed="noor"]'), daan: casus.querySelector('[data-feed="daan"]') };
  let chosen = null;
  let casusState = {};
  function showPosts(feed, n) {
    [...feed.children].forEach((p, i) => {
      p.style.transitionDelay = (i * 0.1) + 's';
      p.classList.toggle('is-visible', i < n);
    });
  }
  function casusHandler(o) {
    const wasGlitch = casusState.glitch;
    casusState = o;
    casus.classList.toggle('show-phones', !!o.phones);
    casus.classList.toggle('show-algo', !!o.algo);
    casus.classList.toggle('apart', !!o.apart);
    casus.classList.toggle('question', !!o.question);
    casus.classList.toggle('glitch', !!o.glitch);
    showPosts(feeds.noor, o.pn || 0);
    showPosts(feeds.daan, o.pd || 0);
    if (o.phones) sound.ping(o.glitch ? 3 : 0);
    if (o.glitch && !wasGlitch) sound.glitch();
  }
  document.querySelectorAll('[data-choose]').forEach(btn => {
    btn.addEventListener('click', () => {
      chosen = btn.dataset.choose;
      document.querySelectorAll('[data-choose]').forEach(b => b.classList.toggle('is-picked', b === btn));
      casus.classList.toggle('chosen-noor', chosen === 'noor');
      casus.classList.toggle('chosen-daan', chosen === 'daan');
      const done = document.querySelector('.choice__done');
      done.hidden = false;
      done.textContent = `Jij zit naast ${chosen === 'noor' ? 'Noor' : 'Daan'}. Scroll verder en kijk mee op het scherm.`;
      sound.pop();
    });
  });
  document.querySelector('.swap-btn').addEventListener('click', () => {
    const a = feeds.noor.innerHTML;
    feeds.noor.innerHTML = feeds.daan.innerHTML;
    feeds.daan.innerHTML = a;
    sound.glitch();
    showPosts(feeds.noor, 0); showPosts(feeds.daan, 0);
    requestAnimationFrame(() => requestAnimationFrame(() => {
      showPosts(feeds.noor, casusState.pn || 4); showPosts(feeds.daan, casusState.pd || 4);
    }));
  });

  /* =========================================================
     BLOK 2 — Technologie is niet neutraal
     ========================================================= */
  const lens = document.querySelector('.lens-stage');
  const lensCaption = lens.querySelector('.lens-caption');
  const tiles = [...lens.querySelectorAll('.tile')];
  let lastTile = 0;
  function lensHandler(o, el) {
    ['frame', 'village', 'phoneish'].forEach(k => lens.classList.toggle(k, !!o[k]));
    lens.classList.toggle('reserve-nature', o.reserve === 'nature');
    lens.classList.toggle('reserve-you', o.reserve === 'you');
    lens.classList.toggle('tinted', !!o.tint);
    lens.classList.toggle('glasses-on', !!o.glasses);
    lens.dataset.all = o.all ? '1' : '0';
    lensCaption.textContent = el.dataset.cap || '';
    const t = o.t || 0;
    tiles.forEach(x => {
      const n = +x.dataset.t;
      x.classList.toggle('is-on', n === t);
      x.classList.toggle('is-done', n < t);
    });
    if (t !== lastTile && t >= 1 && t <= 3) sound.pop();
    lastTile = t;
  }

  /* =========================================================
     HOOFDSTUK 2 — Hoe een algoritme kiest (funnel)
     ========================================================= */
  const funnelStage = document.querySelector('.funnel-stage');
  const fn = setupCanvas(funnelStage.querySelector('.funnel-canvas'));
  const FN = {};
  const FN_KEYS = ['cloud', 'box', 'editor', 'flow', 'chips', 'bias', 'money', 'question'];
  FN_KEYS.forEach(k => { FN[k] = 0; FN[k + 'T'] = 0; });
  let cloudItems = [], travelers = [], feedList = [], chipList = [];
  let lastSend = 0, lastChip = 0, fnMoney = 0;
  const CHIPS = ['👆 klik', '⏱ 14 sec', '❤️ like', '😡 boos', '↻ deelt', '⏱ 32 sec'];
  function fnLayout() {
    const { w, h } = fn;
    const horiz = w >= 640;
    const L = {};
    if (horiz) {
      L.cloud = { x: w * 0.06, y: h * 0.25, w: w * 0.3, h: h * 0.5 };
      L.box = { x: w * 0.5, y: h * 0.5, w: 150, h: 84 };
      L.phone = { x: w * 0.8, y: h * 0.5, w: 120, h: 230 };
    } else {
      L.cloud = { x: w * 0.08, y: h * 0.05, w: w * 0.84, h: h * 0.13 };
      L.box = { x: w * 0.5, y: h * 0.36, w: 150, h: 70 };
      L.phone = { x: w * 0.5, y: h * 0.585, w: 120, h: 140 };
    }
    L.horiz = horiz;
    return L;
  }
  let FL = fnLayout();
  function buildCloud() {
    FL = fnLayout();
    const r = rng(11);
    cloudItems = [];
    const n = FL.horiz ? 80 : 60;
    for (let i = 0; i < n; i++) {
      cloudItems.push({
        x: FL.cloud.x + r() * FL.cloud.w, y: FL.cloud.y + r() * FL.cloud.h,
        rage: r() < 0.3, ph: r() * Math.PI * 2,
      });
    }
    travelers = []; chipList = [];
  }
  fn.onResize = buildCloud;
  buildCloud();
  function funnelHandler(o) { FN_KEYS.forEach(k => { FN[k + 'T'] = o[k] ? 1 : 0; }); }

  function roundRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
  }
  let fnLast = 0;
  function drawFunnel(now) {
    const { ctx, w, h } = fn;
    // tijdsafhankelijk: even snel op 30 en op 144 fps
    const dt = fnLast ? clamp((now - fnLast) / 16.7, 0.2, 6) : 1;
    fnLast = now;
    FN_KEYS.forEach(k => { FN[k] = lerp(FN[k], FN[k + 'T'], Math.min(1, 0.06 * dt)); });
    ctx.clearRect(0, 0, w, h);
    const { cloud, box, phone } = FL;

    // 1. De wolk met berichten
    ctx.globalAlpha = FN.cloud;
    ctx.font = '700 11px Inter, sans-serif'; ctx.textAlign = 'left'; ctx.fillStyle = '#9a9ba3';
    ctx.fillText('MILJOENEN BERICHTEN', cloud.x, cloud.y - 14);
    cloudItems.forEach(c => {
      const wob = Math.sin(now / 900 + c.ph) * 3;
      ctx.fillStyle = c.rage ? 'rgba(255,77,77,.75)' : 'rgba(90,169,255,.65)';
      roundRect(ctx, c.x, c.y + wob, 16, 10, 3); ctx.fill();
    });
    ctx.globalAlpha = 1;

    // 2. Telefoon (jouw feed)
    if (FN.box > 0.02) {
      ctx.globalAlpha = FN.box;
      const px = phone.x - phone.w / 2, py = phone.y - phone.h / 2;
      ctx.strokeStyle = '#3a3e4a'; ctx.lineWidth = 2; roundRect(ctx, px, py, phone.w, phone.h, 18); ctx.stroke();
      ctx.fillStyle = '#9a9ba3'; ctx.font = '700 11px Inter, sans-serif'; ctx.textAlign = 'center';
      ctx.fillText('JOUW FEED', phone.x, py - 10);
      const slotH = FL.horiz ? 30 : 18, gap = 6;
      feedList.slice(0, FL.horiz ? 6 : 6).forEach((f, i) => {
        const y = py + 14 + i * (slotH + gap);
        if (y + slotH > py + phone.h - 8) return;
        ctx.fillStyle = f.rage ? 'rgba(255,77,77,.8)' : 'rgba(90,169,255,.7)';
        roundRect(ctx, px + 10, y, phone.w - 20, slotH, 6); ctx.fill();
        if (FL.horiz) {
          ctx.fillStyle = '#fff'; ctx.font = '700 10px Inter, sans-serif'; ctx.textAlign = 'left';
          ctx.fillText(f.rage ? '😡 SCHANDAAL' : '📊 feit', px + 16, y + 19);
        }
      });
      ctx.globalAlpha = 1;
    }

    // 3. Het algoritme (of vroeger: de redactie)
    if (FN.box > 0.02) {
      ctx.globalAlpha = FN.box;
      const bx = box.x - box.w / 2, by = box.y - box.h / 2;
      ctx.fillStyle = '#1d2029'; ctx.strokeStyle = '#f2c14e'; ctx.lineWidth = 2;
      roundRect(ctx, bx, by, box.w, box.h, 12); ctx.fill(); ctx.stroke();
      ctx.textAlign = 'center';
      ctx.globalAlpha = FN.box * FN.editor;
      ctx.fillStyle = '#ebe8e2'; ctx.font = '700 15px Inter, sans-serif';
      ctx.fillText('👤 REDACTIE', box.x, box.y + 2);
      ctx.fillStyle = '#9a9ba3'; ctx.font = '400 11px Inter, sans-serif';
      ctx.fillText('vroeger: mensen kozen', box.x, box.y + 20);
      ctx.globalAlpha = FN.box * (1 - FN.editor);
      ctx.fillStyle = '#f2c14e'; ctx.font = '700 15px Inter, sans-serif';
      ctx.fillText('⚙️ ALGORITME', box.x, box.y + 2);
      ctx.fillStyle = '#9a9ba3'; ctx.font = '400 11px Inter, sans-serif';
      ctx.fillText(FN.bias > 0.5 ? 'kiest wat je vasthoudt' : 'kiest voor jou', box.x, box.y + 20);
      ctx.globalAlpha = 1;
    }

    // 4. Berichten stromen door het algoritme
    if (FN.flow > 0.5 && now - lastSend > 420) {
      lastSend = now;
      const c = pick(cloudItems);
      travelers.push({ x: c.x, y: c.y, sx: c.x, sy: c.y, rage: c.rage, t: 0, stage: 0 });
    }
    const next = [];
    travelers.forEach(tr => {
      tr.t += 0.025 * dt;
      if (tr.stage === 0) {
        tr.x = lerp(tr.sx, box.x, ease(Math.min(tr.t, 1))); tr.y = lerp(tr.sy, box.y, ease(Math.min(tr.t, 1)));
        if (tr.t >= 1) {
          const pKeep = tr.rage ? 0.5 + 0.35 * FN.bias : 0.5 - 0.3 * FN.bias;
          tr.keep = Math.random() < pKeep; tr.stage = 1; tr.t = 0; tr.sx = tr.x; tr.sy = tr.y;
        }
      } else if (tr.keep) {
        const tx = phone.x, ty = phone.y - phone.h / 2 + 20;
        tr.x = lerp(tr.sx, tx, ease(Math.min(tr.t, 1))); tr.y = lerp(tr.sy, ty, ease(Math.min(tr.t, 1)));
        if (tr.t >= 1) { feedList.unshift({ rage: tr.rage }); feedList.length = Math.min(feedList.length, 8); sound.ping(tr.rage ? 2 : 0); return; }
      } else {
        tr.y += (2 + tr.t * 6) * dt; tr.x += (FL.horiz ? 0.5 : 1.2) * dt;
        if (tr.y > h + 20) return;
      }
      const alpha = (!tr.keep && tr.stage === 1) ? Math.max(0, 1 - tr.t) : 1;
      ctx.globalAlpha = alpha;
      ctx.fillStyle = tr.rage ? '#ff4d4d' : '#5aa9ff';
      roundRect(ctx, tr.x - 8, tr.y - 5, 16, 10, 3); ctx.fill();
      ctx.globalAlpha = 1;
      next.push(tr);
    });
    travelers = next;
    if (FN.flow > 0.5) {
      ctx.fillStyle = 'rgba(154,155,163,.8)'; ctx.font = '400 11px Inter, sans-serif'; ctx.textAlign = 'center';
      ctx.textAlign = FL.horiz ? 'right' : 'center';
      ctx.fillText('de rest zie je nooit ↓', FL.horiz ? box.x - 20 : box.x - 80, box.y + box.h / 2 + 26);
    }

    // 5. Data over jou gaat terug naar het algoritme
    if (FN.chips > 0.5 && now - lastChip > 900) {
      lastChip = now;
      chipList.push({ label: pick(CHIPS), t: 0 });
    }
    chipList = chipList.filter(cp => {
      cp.t += 0.012 * dt;
      if (cp.t >= 1) return false;
      const sx = phone.x, sy = phone.y + (FL.horiz ? phone.h / 2 + 18 : phone.h / 2 + 14);
      const ex = box.x, ey = box.y + box.h / 2 + 14;
      const x = lerp(sx, ex, ease(cp.t)), y = lerp(sy, ey, ease(cp.t)) + Math.sin(cp.t * Math.PI) * (FL.horiz ? 70 : 10);
      ctx.globalAlpha = Math.sin(cp.t * Math.PI) * FN.chips;
      ctx.font = '600 12px Inter, sans-serif'; ctx.textAlign = 'center';
      const tw = ctx.measureText(cp.label).width + 16;
      ctx.fillStyle = '#262a35'; roundRect(ctx, x - tw / 2, y - 11, tw, 22, 11); ctx.fill();
      ctx.strokeStyle = '#f2c14e'; ctx.lineWidth = 1; ctx.stroke();
      ctx.fillStyle = '#f2c14e'; ctx.fillText(cp.label, x, y + 4);
      ctx.globalAlpha = 1;
      return true;
    });
    if (FN.chips > 0.05) {
      ctx.globalAlpha = FN.chips;
      ctx.fillStyle = '#f2c14e'; ctx.font = '700 11px Inter, sans-serif'; ctx.textAlign = 'center';
      ctx.fillText('↩ jouw gedrag = data', (phone.x + box.x) / 2, FL.horiz ? phone.y + phone.h / 2 + 110 : phone.y + phone.h / 2 + 34);
      ctx.globalAlpha = 1;
    }

    // 6. Geld
    if (FN.money > 0.05) {
      fnMoney += 0.0123 * FN.money * dt;
      ctx.globalAlpha = FN.money;
      ctx.fillStyle = '#6fd3a5'; ctx.font = '700 20px Inter, sans-serif'; ctx.textAlign = 'center';
      ctx.fillText('€ ' + fnMoney.toFixed(2).replace('.', ','), box.x, box.y - box.h / 2 - (FL.horiz ? 22 : 14));
      ctx.globalAlpha = 1;
    }

    // 7. De vraag die het algoritme stelt
    if (FN.question > 0.05) {
      ctx.globalAlpha = FN.question;
      const qy = FL.horiz ? box.y - box.h / 2 - 110 : box.y - box.h / 2 - 70;
      ctx.textAlign = 'center';
      ctx.font = '400 15px Fraunces, serif'; ctx.fillStyle = '#9a9ba3';
      const q1 = 'Is dit waar?';
      ctx.fillText(q1, box.x, qy);
      const tw = ctx.measureText(q1).width;
      ctx.strokeStyle = '#ff4d4d'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(box.x - tw / 2 - 4, qy - 5); ctx.lineTo(box.x + tw / 2 + 4, qy - 5); ctx.stroke();
      ctx.font = '700 17px Fraunces, serif'; ctx.fillStyle = '#f2c14e';
      ctx.fillText('Houdt dit je vast? ✓', box.x, qy + 24);
      ctx.globalAlpha = 1;
    }
  }
  runWhenVisible(funnelStage, drawFunnel);

  /* =========================================================
     BLOK 3 — Amplificatie in de Space of Flows
     ========================================================= */
  const flowStage = document.querySelector('.flow-stage');
  const flow = setupCanvas(flowStage.querySelector('.flow-canvas'));
  const FS = { amp: 0, ampT: 0, places: 0, placesT: 0, binary: 0, binaryT: 0, labels: 0, labelsT: 0, flows: 0, flowsT: 0 };
  let fNodes = [], fEdges = [], adj = [], particles = [];
  const meters = { time: 0, money: 0 };
  const meterEls = { time: flowStage.querySelector('[data-meter="time"]'), money: flowStage.querySelector('[data-meter="money"]') };
  let lastPing = 0;

  function buildFlow() {
    const r = rng(7);
    const { w, h } = flow;
    const n = w < 700 ? 26 : 38;
    fNodes = [];
    for (let i = 0; i < n; i++) fNodes.push({ x: 40 + r() * (w - 80), y: h * 0.14 + r() * h * 0.56, out: r() < 0.22 });
    fEdges = []; adj = fNodes.map(() => []);
    fNodes.forEach((a, i) => {
      fNodes.map((b, j) => [j, (a.x - b.x) ** 2 + (a.y - b.y) ** 2]).filter(([j]) => j !== i)
        .sort((p, q) => p[1] - q[1]).slice(0, 3)
        .forEach(([j]) => { if (!adj[i].includes(j)) { adj[i].push(j); adj[j].push(i); fEdges.push([i, j]); } });
    });
    particles = [];
  }
  flow.onResize = buildFlow;
  buildFlow();

  function spawn(type, boost = 0) {
    const ok = fNodes.map((n, i) => i).filter(i => !fNodes[i].out || FS.binary < 0.5);
    const a = pick(ok), nb = adj[a];
    if (!nb || !nb.length) return;
    particles.push({ a, b: pick(nb), t: 0, type, boost, life: 0, gen: 0 });
  }
  function flowHandler(o) {
    FS.ampT = o.amp || 0; FS.placesT = o.places || 0; FS.binaryT = o.binary || 0;
    FS.labelsT = o.labels ? 1 : 0; FS.flowsT = o.flows ? 1 : 0;
    flowStage.classList.toggle('meters-on', !!o.meters);
    flowStage.classList.toggle('react-on', !!o.react);
  }
  flowStage.querySelectorAll('[data-react]').forEach(btn => {
    btn.addEventListener('click', () => {
      if (btn.dataset.react === 'rage') { for (let k = 0; k < 8; k++) spawn('rage', 7); sound.tone(180, 0.3, { type: 'sawtooth', vol: 0.1, slide: 200 }); }
      else { spawn('fact'); sound.tone(660, 0.15, { vol: 0.08 }); }
    });
  });

  function drawFlow(now) {
    const { ctx, w, h } = flow;
    for (const k of ['amp', 'places', 'binary', 'labels', 'flows']) FS[k] = lerp(FS[k], FS[k + 'T'], 0.04);
    const amp = FS.amp;
    ctx.clearRect(0, 0, w, h);

    // Notificatie-pings die sneller gaan naarmate de amplificatie stijgt
    if (amp > 0.2 && sound.on) {
      const interval = 1400 - amp * 1220;
      if (now - lastPing > interval) { lastPing = now; sound.ping(Math.round(amp * 4)); }
    }

    // Space of Places
    const baseY = h * 0.78;
    ctx.fillStyle = `rgba(120,125,140,${0.12 + FS.places * 0.35})`;
    const r = rng(3);
    for (let x = 20; x < w - 20; x += 46) { const bh = 14 + r() * 40; ctx.fillRect(x, baseY + 60 - bh, 32, bh); }
    ctx.fillRect(0, baseY + 60, w, 2);
    ctx.font = '700 11px Inter, sans-serif'; ctx.textAlign = 'left';
    ctx.fillStyle = `rgba(200,200,210,${0.25 + FS.places * 0.75})`;
    ctx.fillText('SPACE OF PLACES · de bank, de straat', 20, baseY + 82);
    ctx.fillStyle = `rgba(242,193,78,${0.3 + FS.flows * 0.7})`;
    ctx.fillText('SPACE OF FLOWS · de datastroom', 20, h * 0.09);
    if (FS.places > 0.05) {
      ctx.strokeStyle = `rgba(242,193,78,${FS.places * 0.18})`;
      ctx.setLineDash([3, 5]);
      fNodes.forEach((n, i) => { if (i % 3 === 0) { ctx.beginPath(); ctx.moveTo(n.x, n.y); ctx.lineTo(n.x, baseY + 40); ctx.stroke(); } });
      ctx.setLineDash([]);
    }

    fEdges.forEach(([i, j]) => {
      const a = fNodes[i], b = fNodes[j];
      const fade = (a.out || b.out) ? 1 - FS.binary * 0.85 : 1;
      ctx.strokeStyle = `rgba(90,110,150,${(0.35 + FS.flows * 0.2) * fade})`;
      ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
    });
    fNodes.forEach(n => {
      const fade = n.out ? 1 - FS.binary * 0.8 : 1;
      ctx.fillStyle = `rgba(200,210,230,${0.75 * fade})`;
      ctx.beginPath(); ctx.arc(n.x, n.y, 3, 0, Math.PI * 2); ctx.fill();
      if (n.out && FS.binary > 0.3) {
        ctx.strokeStyle = `rgba(255,77,77,${FS.binary * 0.6})`;
        ctx.beginPath(); ctx.moveTo(n.x - 6, n.y - 6); ctx.lineTo(n.x + 6, n.y + 6); ctx.moveTo(n.x + 6, n.y - 6); ctx.lineTo(n.x - 6, n.y + 6); ctx.stroke();
      }
    });

    const speedK = reduceMotion ? 0.4 : 1;
    if (particles.length < 260) {
      if (Math.random() < 0.18) spawn('fact');
      if (Math.random() < 0.06 + amp * 0.2) spawn('rage');
    }
    let biggest = null, calmest = null;
    const next = [];
    particles.forEach(p => {
      const rage = p.type === 'rage';
      p.t += (rage ? 0.008 * (1 + amp * 2.2) : 0.008 * (1 - amp * 0.55)) * speedK;
      p.life += 1;
      const a = fNodes[p.a], b = fNodes[p.b];
      const x = lerp(a.x, b.x, p.t);
      let y = lerp(a.y, b.y, p.t), size, alpha;
      if (rage) {
        size = 2.2 + amp * 5.5 + p.boost * (1 - Math.min(1, p.life / 240)) + Math.min(p.gen, 3) * amp;
        alpha = 0.95;
      } else {
        size = 2.4 * (1 - amp * 0.5);
        alpha = 0.9 - amp * 0.6;
        y += amp * Math.min(p.life, 400) * 0.35;
      }
      if (y > h * 0.92) return;
      ctx.fillStyle = rage ? `rgba(255,77,77,${alpha})` : `rgba(90,169,255,${alpha})`;
      if (rage && amp > 0.2) { ctx.shadowColor = 'rgba(255,77,77,.8)'; ctx.shadowBlur = 8 + amp * 10; }
      ctx.beginPath(); ctx.arc(x, y, size, 0, Math.PI * 2); ctx.fill();
      ctx.shadowBlur = 0;
      if (rage && (!biggest || size > biggest.s)) biggest = { x, y, s: size };
      if (!rage && (!calmest || p.life > calmest.l)) calmest = { x, y, l: p.life };
      if (p.t >= 1) {
        const nb = adj[p.b].filter(j => j !== p.a);
        if (!nb.length) return;
        if (!rage && p.life > 260 + (1 - amp) * 400) return;
        next.push({ ...p, a: p.b, b: pick(nb), t: 0, gen: p.gen + 1 });
        if (rage && Math.random() < amp * 0.55 && particles.length + next.length < 260) next.push({ ...p, a: p.b, b: pick(nb), t: 0, gen: p.gen + 1 });
        if (rage && p.life > 900) next.pop();
      } else next.push(p);
    });
    particles = next;

    if (FS.labels > 0.05) {
      ctx.textAlign = 'left';
      if (biggest) { ctx.font = '900 13px Inter, sans-serif'; ctx.fillStyle = `rgba(255,140,140,${FS.labels})`; ctx.fillText('SCHANDAAL!!', biggest.x + biggest.s + 6, biggest.y - 4); }
      if (calmest) { ctx.font = '400 11px Inter, sans-serif'; ctx.fillStyle = `rgba(90,169,255,${FS.labels * 0.6})`; ctx.fillText('telling verloopt normaal', calmest.x + 8, calmest.y + 4); }
    }
    if (flowStage.classList.contains('meters-on')) {
      const rc = particles.filter(p => p.type === 'rage').length;
      meters.time += rc * 0.004; meters.money += rc * 0.0009;
      meterEls.time.textContent = Math.floor(meters.time).toLocaleString('nl-NL') + ' min';
      meterEls.money.textContent = '€ ' + meters.money.toLocaleString('nl-NL', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    }
  }
  runWhenVisible(flowStage, drawFlow);

  /* =========================================================
     INTERMEZZO — Jouw feed (mini-game)
     ========================================================= */
  const POOL = [
    ['🌤️ Morgen zonnig, 18 graden', '📚 Bibliotheek langer open in het weekend', '🐶 Hond redt eend uit vijver'],
    ['📊 Peiling: partijen liggen dicht bij elkaar', '🗳️ Zo werkt het tellen van stemmen', '🎙️ Debat gemist? De samenvatting'],
    ['🤨 Waarom praat niemand hierover?', '😬 Kandidaat ontwijkt lastige vraag', '👀 Stembus stond even onbeheerd…'],
    ['😠 Politici lachen jou gewoon uit', '😡 "Ze nemen ons land af" · 400k views', '🤬 Bekijk dit voordat het verdwijnt'],
    ['🚨 STEMMEN GESTOLEN?!', '🚨 ZE LIEGEN TEGEN JE', '⚠️ MEDIA ZWIJGEN HIEROVER'],
    ['🔥 HET IS OORLOG. DELEN!!!', '🔥 VERRAAD. WORD WAKKER.', '💥 ALLES IS NEP. VERTROUW NIEMAND.'],
  ];
  const GAME_N = 8;
  const game = {
    feed: document.querySelector('.feed--game'),
    bar: document.querySelector('.heat__bar i'),
    count: document.querySelector('.feedgame__count'),
    countB: document.querySelector('.feedgame__count b'),
    result: document.querySelector('.feedgame__result'),
    verdict: document.querySelector('.feedgame__verdict'),
    phone: document.querySelector('.phone--game'),
    level: 0, n: 0, rage: 0, last: '',
  };
  function gameReset() {
    Object.assign(game, { level: 0, n: 0, rage: 0, last: '' });
    game.feed.innerHTML = '';
    game.result.hidden = true; game.count.hidden = false;
    gameUpdate(); gamePost();
  }
  function gameUpdate() {
    const pct = game.level / 5;
    game.bar.style.width = (pct * 100) + '%';
    game.phone.style.boxShadow = `0 0 ${20 + pct * 50}px rgba(255,77,77,${pct * 0.55})`;
    game.countB.textContent = Math.min(game.n + 1, GAME_N);
  }
  function gamePost() {
    const lvl = clamp(Math.floor(game.level), 0, 5);
    let text = pick(POOL[lvl]);
    if (text === game.last) text = POOL[lvl].find(t => t !== text);
    game.last = text;
    const li = document.createElement('li');
    li.className = `post post--l${lvl}`;
    li.innerHTML = `<b></b><div class="post__actions">
      <button type="button" data-r="like">👍 Like</button>
      <button type="button" data-r="rage">😡 Boos</button>
      <button type="button" data-r="skip">⏭ Scroll door</button></div>`;
    li.querySelector('b').textContent = text;
    game.feed.prepend(li);
    while (game.feed.children.length > 5) game.feed.lastElementChild.remove();
    sound.ping(lvl);
  }
  game.feed.addEventListener('click', e => {
    const btn = e.target.closest('button[data-r]');
    if (!btn || btn.disabled) return;
    const li = btn.closest('.post');
    if (li !== game.feed.firstElementChild) return;
    li.querySelectorAll('button').forEach(b => { b.disabled = true; b.classList.toggle('is-picked', b === btn); });
    const r = btn.dataset.r;
    game.level = clamp(game.level + (r === 'rage' ? 1.2 : r === 'like' ? 0.65 : 0.4), 0, 5);
    if (r === 'rage') game.rage++;
    game.n++;
    gameUpdate();
    if (game.n >= GAME_N) {
      const pct = Math.round(game.level / 5 * 100);
      game.count.hidden = true;
      game.result.hidden = false;
      game.verdict.textContent = `Je drukte ${game.rage}× op 😡. Toch is je feed nu ${pct}% feller.`;
      if (pct >= 60) sound.thud(); else sound.chime();
    } else setTimeout(gamePost, 380);
  });
  document.querySelector('.feedgame__again').addEventListener('click', gameReset);
  gameReset();

  /* =========================================================
     BLOK 4 + 5 — Netwerkkaart van de samenleving
     ========================================================= */
  const GROUP_COLORS = ['#5aa9ff', '#ff6b6b', '#f2c14e', '#6fd3a5', '#c58cff'];
  const ANCHORS = ['Wetenschap', 'Journalistiek', 'Rechtspraak', 'Verkiezingsuitslag'];

  class Society {
    constructor(canvas, initial) {
      this.canvas = canvas;
      this.c = setupCanvas(canvas);
      this.c.onResize = () => this.layout();
      this.p = { ...initial }; this.t = { ...initial };
      this.moles = new Set(); this.whack = false; this.hits = 0; this.spawned = 0;
      this.extra = [];
      this.build(); this.layout();
      canvas.addEventListener('click', e => this.onClick(e));
    }
    build() {
      const r = rng(42);
      this.nodes = [];
      for (let i = 0; i < 150; i++) {
        this.nodes.push({ g: i % 5, ha: r() * Math.PI * 2, hd: Math.sqrt(r()), jx: r() - .5, jy: r() - .5, flash: 0 });
      }
      const pos = this.nodes.map(n => [Math.cos(n.ha) * n.hd, Math.sin(n.ha) * n.hd]);
      this.edges = [];
      pos.forEach((p, i) => {
        pos.map((q, j) => [j, (p[0] - q[0]) ** 2 + (p[1] - q[1]) ** 2]).filter(([j]) => j > i)
          .sort((x, y) => x[1] - y[1]).slice(0, 3)
          .forEach(([j]) => this.edges.push([i, j, this.nodes[i].g !== this.nodes[j].g]));
      });
      this.bridges = [];
      for (let g = 0; g < 5; g++) for (let k = 0; k < 3; k++) {
        const a = this.nodes.findIndex((n, i) => n.g === g && i % 7 === k);
        const b = this.nodes.findIndex((n, i) => n.g === (g + 1 + k) % 5 && i % 11 === k);
        if (a >= 0 && b >= 0) this.bridges.push([a, b]);
      }
      this.noor = this.nodes.findIndex(n => n.g === 0);
      this.daan = this.nodes.findIndex(n => n.g === 1);
    }
    layout() {
      const { w, h } = this.c;
      this.cx = w / 2; this.cy = h * (w < 700 ? 0.42 : 0.5);
      this.R = Math.min(w, h) * (w < 700 ? 0.38 : 0.4);
    }
    set(target) { Object.assign(this.t, target); }
    setWhack(on) {
      if (on && !this.whack) {
        this.hits = 0;
        for (let k = 0; k < 3; k++) this.addMole();
        this.spawned = 0;
        this.onScore && this.onScore(0, 0);
      }
      if (!on) this.moles.clear();
      this.whack = on;
    }
    addMole() {
      const free = this.nodes.map((n, i) => i).filter(i => !this.moles.has(i));
      if (this.moles.size < 30) { this.moles.add(pick(free)); this.spawned++; }
    }
    addBridge() {
      let a, b, tries = 0;
      do { a = Math.floor(Math.random() * 150); b = Math.floor(Math.random() * 150); tries++; }
      while (this.nodes[a].g === this.nodes[b].g && tries < 50);
      this.extra.push({ a, b, k: 0 });
    }
    onClick(e) {
      if (!this.whack) return;
      const rect = this.canvas.getBoundingClientRect();
      const mx = e.clientX - rect.left, my = e.clientY - rect.top;
      let best = -1, bd = 22 * 22;
      this.moles.forEach(i => {
        const [x, y] = this.pos(this.nodes[i]);
        const d = (x - mx) ** 2 + (y - my) ** 2;
        if (d < bd) { bd = d; best = i; }
      });
      if (best < 0) return;
      this.moles.delete(best); this.hits++;
      this.nodes[best].flash = 1;
      this.addMole(); this.addMole();
      sound.pop();
      this.onScore && this.onScore(this.hits, this.spawned);
    }
    pos(n) {
      const { cx, cy, R } = this;
      const pull = ease(clamp(this.p.pull, 0, 1));
      const hx = cx + Math.cos(n.ha) * n.hd * R, hy = cy + Math.sin(n.ha) * n.hd * R;
      const ga = n.g / 5 * Math.PI * 2 - Math.PI / 2;
      const gx = cx + Math.cos(ga) * R * 0.72 + n.jx * R * 0.34;
      const gy = cy + Math.sin(ga) * R * 0.72 + n.jy * R * 0.34;
      return [lerp(hx, gx, pull), lerp(hy, gy, pull)];
    }
    anchorPos(k) {
      const a = k / 4 * Math.PI * 2 + Math.PI / 4;
      return [this.cx + Math.cos(a) * this.R * 0.3, this.cy + Math.sin(a) * this.R * 0.3];
    }
    draw(now) {
      const { ctx, w, h } = this.c;
      for (const k in this.t) this.p[k] = lerp(this.p[k], this.t[k], 0.035);
      const P = this.p;
      ctx.clearRect(0, 0, w, h);
      const pos = this.nodes.map(n => this.pos(n));

      if (P.dark > 0.02) {
        for (let g = 0; g < 5; g++) {
          const ga = g / 5 * Math.PI * 2 - Math.PI / 2;
          const x = this.cx + Math.cos(ga) * this.R * 0.72, y = this.cy + Math.sin(ga) * this.R * 0.72;
          const rad = this.R * 0.36;
          const grd = ctx.createRadialGradient(x, y, 0, x, y, rad);
          grd.addColorStop(0, `rgba(0,0,0,${0.55 * P.dark})`);
          grd.addColorStop(0.8, `rgba(0,0,0,${0.35 * P.dark})`);
          grd.addColorStop(1, 'rgba(0,0,0,0)');
          ctx.fillStyle = grd; ctx.beginPath(); ctx.arc(x, y, rad, 0, Math.PI * 2); ctx.fill();
          ctx.strokeStyle = `rgba(255,255,255,${0.1 * P.dark * P.pull})`;
          ctx.beginPath(); ctx.arc(x, y, rad * 0.82, 0, Math.PI * 2); ctx.stroke();
        }
      }
      if (P.anchors > 0.02) {
        ctx.lineWidth = 1;
        this.nodes.forEach((n, i) => {
          if (i % 4) return;
          const [ax, ay] = this.anchorPos(i % 16 / 4);
          ctx.strokeStyle = `rgba(242,193,78,${0.12 * P.anchors})`;
          ctx.beginPath(); ctx.moveTo(pos[i][0], pos[i][1]); ctx.lineTo(ax, ay); ctx.stroke();
        });
      }
      this.edges.forEach(([i, j, cross]) => {
        const al = cross ? 0.28 * P.cross : 0.3;
        if (al < 0.01) return;
        ctx.strokeStyle = cross ? `rgba(200,205,220,${al})` : `rgba(150,160,190,${al * (1 - P.dark * 0.3)})`;
        ctx.lineWidth = 1;
        const [x1, y1] = pos[i], [x2, y2] = pos[j];
        if (cross && P.cross < 0.6) {
          const k = 0.15 + P.cross * 0.5;
          ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(lerp(x1, x2, k), lerp(y1, y2, k)); ctx.stroke();
          ctx.beginPath(); ctx.moveTo(x2, y2); ctx.lineTo(lerp(x2, x1, k), lerp(y2, y1, k)); ctx.stroke();
        } else { ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke(); }
      });

      // bruggen (scroll + zelfgebouwd)
      const drawBridge = (i, j, k, color) => {
        const [x1, y1] = pos[i], [x2, y2] = pos[j];
        ctx.strokeStyle = color;
        ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(lerp(x1, x2, k), lerp(y1, y2, k)); ctx.stroke();
      };
      ctx.lineWidth = 2; ctx.shadowColor = 'rgba(111,211,165,.7)'; ctx.shadowBlur = 8;
      if (P.bridges > 0.02) this.bridges.forEach(([i, j]) => drawBridge(i, j, clamp(P.bridges * 1.2, 0, 1), `rgba(111,211,165,${0.85 * P.bridges})`));
      // zelfgebouwde bruggen: wit en dikker, zodat je ze herkent
      ctx.lineWidth = 3.5; ctx.shadowColor = 'rgba(255,255,255,.9)'; ctx.shadowBlur = 14;
      this.extra.forEach(b => { b.k = Math.min(1, b.k + 0.03); drawBridge(b.a, b.b, ease(b.k), '#ffffff'); });
      ctx.shadowBlur = 0; ctx.lineWidth = 1;

      this.nodes.forEach((n, i) => {
        const [x, y] = pos[i];
        if (P.flash > 0.05 && Math.random() < 0.004 * P.flash) n.flash = 1;
        n.flash *= 0.96;
        ctx.globalAlpha = 1 - P.dark * 0.45;
        ctx.fillStyle = GROUP_COLORS[n.g];
        ctx.beginPath(); ctx.arc(x, y, 3.2, 0, Math.PI * 2); ctx.fill();
        if (n.flash > 0.05) {
          ctx.globalAlpha = n.flash; ctx.strokeStyle = '#ff4d4d'; ctx.lineWidth = 2;
          ctx.beginPath(); ctx.arc(x, y, 6 + (1 - n.flash) * 14, 0, Math.PI * 2); ctx.stroke();
          ctx.lineWidth = 1;
        }
        ctx.globalAlpha = 1;
      });

      // mollen (nepberichten om weg te slaan)
      if (this.whack) {
        const pulse = 0.5 + 0.5 * Math.sin(now / 160);
        this.moles.forEach(i => {
          const [x, y] = pos[i];
          ctx.fillStyle = '#ff4d4d'; ctx.shadowColor = 'rgba(255,77,77,.9)'; ctx.shadowBlur = 14;
          ctx.beginPath(); ctx.arc(x, y, 6 + pulse * 3, 0, Math.PI * 2); ctx.fill();
          ctx.shadowBlur = 0;
        });
      }

      ANCHORS.forEach((name, k) => {
        const a = P.anchors;
        if (a < 0.02) return;
        const [x, y] = this.anchorPos(k);
        const glow = P.glow || 0;
        ctx.shadowColor = 'rgba(242,193,78,.8)'; ctx.shadowBlur = 10 + glow * 20;
        ctx.fillStyle = `rgba(242,193,78,${a})`;
        ctx.beginPath(); ctx.arc(x, y, 7 + glow * 3, 0, Math.PI * 2); ctx.fill();
        ctx.shadowBlur = 0;
        ctx.font = '600 11px Inter, sans-serif'; ctx.textAlign = 'center';
        ctx.fillStyle = `rgba(242,193,78,${a * 0.95})`;
        ctx.fillText(name, x, y + (k < 2 ? 22 : -14));
      });

      if (P.who > 0.05) {
        [[this.noor, 'Noor', 'noor'], [this.daan, 'Daan', 'daan']].forEach(([i, name, key]) => {
          const [x, y] = pos[i];
          ctx.globalAlpha = P.who;
          ctx.strokeStyle = chosen === key ? '#f2c14e' : '#fff'; ctx.lineWidth = 2;
          ctx.beginPath(); ctx.arc(x, y, 9, 0, Math.PI * 2); ctx.stroke();
          ctx.font = '700 13px Inter, sans-serif'; ctx.textAlign = 'center';
          ctx.fillStyle = chosen === key ? '#f2c14e' : '#fff';
          ctx.fillText(chosen === key ? `${name} · jouw kant` : name, x, y - 15);
          ctx.globalAlpha = 1; ctx.lineWidth = 1;
        });
      }
    }
  }

  const base = { pull: 0, cross: 1, anchors: 1, dark: 0, bridges: 0, flash: 0, glow: 0, who: 0 };
  const endState = { pull: 1, cross: 0, anchors: 0, dark: 1, bridges: 0, flash: 0, glow: 0, who: 0 };
  const NET = {
    base: { ...base },
    symptom: { ...base, flash: .9 },
    whack: { ...base, flash: .2 },
    process: { ...base, glow: 1 },
    invasive: { pull: .25, cross: .7, anchors: .45, dark: .1, flash: .3, glow: 0, who: 0, bridges: 0 },
    dw: { pull: .45, cross: .45, anchors: .35, dark: .3, flash: 1, glow: 0, who: 0, bridges: 0 },
    dw2: { pull: .55, cross: .35, anchors: .3, dark: .4, flash: .5, glow: 0, who: 0, bridges: 0 },
    trust: { pull: .7, cross: .2, anchors: .1, dark: .55, flash: .3, glow: 0, who: 0, bridges: 0 },
    trust2: { pull: .85, cross: .1, anchors: .03, dark: .75, flash: 0, glow: 0, who: 0, bridges: 0 },
    babel: { ...endState },
    who: { ...endState, who: 1 },
    h0: { ...endState, dark: .85 },
    h1: { ...endState, dark: .75, bridges: .2 },
    h2: { pull: .9, cross: .1, anchors: .1, dark: .45, bridges: .5, flash: 0, glow: 0, who: 0 },
    h3: { pull: .8, cross: .2, anchors: .85, dark: .3, bridges: .65, flash: 0, glow: .6, who: 0 },
    h4: { pull: .6, cross: .45, anchors: .9, dark: .05, bridges: .95, flash: 0, glow: 0, who: 0 },
    h5: { pull: .45, cross: .7, anchors: 1, dark: 0, bridges: 1, flash: 0, glow: .4, who: 1 },
  };

  const erosieStage = document.querySelector('#erosie .net-stage');
  const herstelStage = document.querySelector('#herstel .net-stage');
  const erosie = new Society(erosieStage.querySelector('canvas'), base);
  const herstel = new Society(herstelStage.querySelector('canvas'), endState);
  runWhenVisible(erosieStage, t => erosie.draw(t));
  runWhenVisible(herstelStage, t => herstel.draw(t));

  const whackEl = erosieStage.querySelector('.whack-count');
  erosie.onScore = (hits, spawned) => {
    const b = whackEl.querySelectorAll('b');
    b[0].textContent = hits; b[1].textContent = spawned;
  };

  const dwNum = erosieStage.querySelector('.dw-card__num');
  let dwAnimated = false;
  function animateCount() {
    if (dwAnimated) return; dwAnimated = true;
    const target = +dwNum.dataset.count, t0 = performance.now(), dur = reduceMotion ? 1 : 2200;
    let lastTick = 0;
    const tick = (t) => {
      const k = clamp((t - t0) / dur, 0, 1);
      dwNum.textContent = Math.round(target * ease(k)).toLocaleString('nl-NL');
      if (t - lastTick > 70 && k < 1) { lastTick = t; sound.tone(300 + k * 900, 0.04, { type: 'square', vol: 0.03 }); }
      if (k < 1) requestAnimationFrame(tick); else sound.thud();
    };
    requestAnimationFrame(tick);
  }
  let crackDone = false;
  function erosieHandler(o) {
    erosie.set(NET[o.net] || base);
    erosie.setWhack(!!o.whack);
    erosieStage.classList.toggle('whack-on', !!o.whack);
    erosieStage.classList.toggle('dw-on', !!o.dw);
    erosieStage.classList.toggle('crack-on', !!o.crack);
    if (o.dw) animateCount();
    if (o.crack && !crackDone) { crackDone = true; sound.crack(); }
    if (!o.crack) crackDone = false;
  }

  const buildBtn = document.querySelector('.build-btn');
  const buildCount = document.querySelector('.build-count');
  let built = 0;
  buildBtn.addEventListener('click', () => {
    herstel.addBridge(); built++;
    buildCount.textContent = built === 1 ? '1 brug gebouwd. Nog een?' : `${built} bruggen gebouwd.`;
    sound.chime();
  });
  function herstelHandler(o) {
    herstel.set(NET[o.net] || endState);
    const was = herstelStage.classList.contains('finale-on');
    herstelStage.classList.toggle('finale-on', !!o.finale);
    if (o.finale && !was) sound.chime();
  }

  /* =========================================================
     Scroll-motor
     ========================================================= */
  const handlers = { casus: casusHandler, algoritme: funnelHandler, neutraal: lensHandler, amplificatie: flowHandler, erosie: erosieHandler, herstel: herstelHandler };
  let lastY = scrollY, scrollingDown = true;
  document.querySelectorAll('.scrolly').forEach(sec => {
    const steps = [...sec.querySelectorAll('.step')];
    const handler = handlers[sec.id];
    let current = null;
    const io = new IntersectionObserver(entries => {
      entries.forEach(e => {
        if (!e.isIntersecting || e.target === current) return;
        current = e.target;
        steps.forEach(s => s.classList.toggle('is-active', s === current));
        handler && handler(parseV(current), current);
        // Slam alleen bij naar beneden scrollen
        // Eerst de tekst laten lezen, dan pas het grote woord
        if (current.dataset.slam && scrollingDown) {
          const el = current;
          setTimeout(() => { if (current === el) slam(el.dataset.slam); }, 1300);
        }
      });
    }, { rootMargin: '-45% 0px -45% 0px' });
    steps.forEach(s => io.observe(s));
    handler && handler(parseV(steps[0]), steps[0]);
  });

  const bar = document.querySelector('.progress__bar');
  const dots = [...document.querySelectorAll('.dots a')];
  const sections = dots.map(d => document.querySelector(d.getAttribute('href')));
  function onScroll() {
    const max = document.documentElement.scrollHeight - innerHeight;
    bar.style.width = (scrollY / max * 100) + '%';
    let idx = 0;
    sections.forEach((s, i) => { if (s.getBoundingClientRect().top < innerHeight * 0.5) idx = i; });
    dots.forEach((d, i) => d.classList.toggle('is-active', i === idx));
    if (scrollY !== lastY) scrollingDown = scrollY > lastY;
    lastY = scrollY;
  }
  addEventListener('scroll', onScroll, { passive: true });
  onScroll();
})();
