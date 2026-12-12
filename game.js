// Beach Volley — PewPlay
// One-on-one beach volleyball seen from the side. Court 800×450 (ground at 400, net at 400).
// Against the computer, two players on one device or online with the PewPlay module.
// Plain script (no modules): works by opening index.html directly.
(function () {
  'use strict';

  const GAME_ID = 'beach-volley';
  const WW = 800, WH = 450, GROUND = 400, NETX = 400, NETTOP = 230, BR = 17, PR = 34, HEAD = 76;
  const GB = 620, GP = 1700, JUMP = 680, RUN = 310, TARGET = 11;
  const LEVELS = [
    { label: 'Easy', speed: 0.72, err: 50, react: 0.25 },
    { label: 'Normal', speed: 0.88, err: 22, react: 0.12 },
    { label: 'Hard', speed: 1, err: 8, react: 0.04 },
  ];
  const NET_HZ = 30;            // aggiornamenti al secondo via Firebase
  const NET_HZ_DIRECT = 60;     // con il collegamento diretto

  // colori fissi delle squadre (uguali nei due temi)
  const TEAM = [
    { shirt: '#2f6fd6', shorts: '#1f4f9e', skin: '#e8b48a', hair: '#3a2a1a' },
    { shirt: '#e0483a', shorts: '#a8302a', skin: '#a8683a', hair: '#1e1410' },
  ];
  const COL = {};
  const THEMES = {
    light: { sky: '#cfe8f6', cloud: '#ffffff', sun: '#ffd45a', sea: '#4fa9cf', foam: '#e8f6fb', sand: '#ecd5a2', line: '#d2b67e', post: '#4a4a58', tape: '#ffffff', mesh: 'rgba(40,40,60,.35)', shade: 'rgba(90,60,20,.16)', panel: '#ffffff', border: '#e2e1e8', text: '#161622', muted: '#5f5f73', ball: '#ffffff', ballLine: '#2a2a3a', btn: 'rgba(255,255,255,.9)' },
    dark: { sky: '#17223a', cloud: '#22304d', sun: '#e8e4d0', sea: '#1d4a66', foam: '#3d7592', sand: '#7d6a4a', line: '#68573a', post: '#c9c8d6', tape: '#e8e8ee', mesh: 'rgba(220,220,235,.35)', shade: 'rgba(0,0,0,.25)', panel: '#14141d', border: '#252532', text: '#f2f2f7', muted: '#a1a1b3', ball: '#ffffff', ballLine: '#2a2a3a', btn: 'rgba(20,20,29,.9)' },
  };
  function applyTheme() {
    const t = (window.PewPlayTheme && window.PewPlayTheme.get()) || 'dark';
    Object.assign(COL, THEMES[t] || THEMES.dark);
  }
  applyTheme();
  window.addEventListener('pewplay-theme', applyTheme);

  const store = {
    get(k, d) { try { const v = localStorage.getItem(GAME_ID + ':' + k); return v === null ? d : JSON.parse(v); } catch (e) { return d; } },
    set(k, v) { try { localStorage.setItem(GAME_ID + ':' + k, JSON.stringify(v)); } catch (e) { /* blocked */ } },
  };
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const rand = (a, b) => a + Math.random() * (b - a);
  const lerp = (a, b, t) => a + (b - a) * t;

  // ── DOM ───────────────────────────────────────────
  const $ = id => document.getElementById(id);
  const canvas = $('game');
  const ctx = canvas.getContext('2d');
  const overlay = $('overlay'), ovTitle = $('ov-title'), ovText = $('ov-text');
  const startEl = $('start'), recordEl = $('record');
  const ovPrimary = $('ov-primary'), ovSecondary = $('ov-secondary');
  const btnPause = $('btn-pause'), btnSound = $('btn-sound');
  const segBtns = Array.from(document.querySelectorAll('.seg-btn'));
  function paintLevel() { segBtns.forEach(b => b.setAttribute('aria-pressed', String(Number(b.dataset.level) === level))); }

  // ── state ─────────────────────────────────────────
  let W = 0, H = 0, dpr = 1;
  let view = { k: 1, ox: 0, oy: 0, flip: false };
  let mode = 'cpu';               // cpu | duo | online
  let level = clamp(store.get('level', 1) | 0, 0, 2);
  let soundOn = store.get('sound', true);
  let state = 'menu';             // menu | playing | paused | over
  let G = null, keys = {}, time = 0, ovActions = {};
  let showTouch = !!(window.matchMedia && window.matchMedia('(pointer: coarse)').matches);
  let buttons = [];               // pulsanti touch disegnati nel canvas
  const pointers = new Map();
  let room = null, net = null;

  // ── sound ─────────────────────────────────────────
  let actx = null;
  function audio() {
    if (!soundOn) return null;
    if (!actx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      try { actx = new AC(); } catch (e) { return null; }
    }
    if (actx.state === 'suspended') actx.resume();
    return actx;
  }
  function tone(f, dur, type, vol, delay) {
    const a = audio(); if (!a) return;
    const t = a.currentTime + (delay || 0);
    const o = a.createOscillator(), g = a.createGain();
    o.type = type || 'sine'; o.frequency.setValueAtTime(f, t);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol || 0.1, t + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(a.destination); o.start(t); o.stop(t + dur + 0.02);
  }
  function noise(dur, vol, freq) {
    const a = audio(); if (!a) return;
    const n = Math.max(1, Math.floor(a.sampleRate * dur));
    const buf = a.createBuffer(1, n, a.sampleRate), d = buf.getChannelData(0);
    for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / n);
    const s = a.createBufferSource(), f = a.createBiquadFilter(), g = a.createGain();
    s.buffer = buf; f.type = 'lowpass'; f.frequency.value = freq || 1200; g.gain.value = vol || 0.08;
    s.connect(f).connect(g).connect(a.destination); s.start();
  }
  const sfx = {
    hit(sp) { tone(320 + Math.min(400, sp * 0.3), 0.06, 'triangle', 0.12); noise(0.04, 0.06, 1600); },
    jump() { noise(0.06, 0.03, 900); },
    sand() { noise(0.15, 0.08, 300); },
    net() { noise(0.1, 0.04, 400); },
    point(good) { if (good) tone(880, 0.12, 'triangle', 0.1); else tone(260, 0.2, 'sawtooth', 0.06); },
    win() { [523, 659, 784, 1046].forEach((f, i) => tone(f, 0.25, 'triangle', 0.12, i * 0.1)); },
    lose() { [392, 330, 262].forEach((f, i) => tone(f, 0.3, 'sine', 0.1, i * 0.13)); },
    click() { tone(660, 0.04, 'sine', 0.05); },
  };

  // ── match ─────────────────────────────────────────
  function mkP(x, side) { return { x, y: GROUND, vx: 0, vy: 0, side, arms: 0, face: side ? -1 : 1, think: 0, tx: x, cool: 0 }; }
  function newGame() {
    G = { score: [0, 0], server: Math.random() < 0.5 ? 0 : 1, P: [mkP(200, 0), mkP(600, 1)], ball: null, touches: [0, 0], last: -1,
      st: 'serve', t: 0.9, msg: '', msgT: 0, rally: 0, longest: 0, over: false, sand: [], serveN: 0 };
    serve();
    say(sideName(G.server) === 'You' ? 'Your serve' : sideName(G.server) + ' serves', 1.2);
  }
  function serve() {
    const s = G.server, p = G.P[s];
    p.x = s ? 640 : 160; G.P[1 - s].x = s ? 200 : 600;
    for (const q of G.P) { q.y = GROUND; q.vy = 0; q.vx = 0; }
    G.ball = { x: p.x + (s ? -8 : 8), y: 120, vx: 0, vy: 0, rot: 0 };
    G.touches = [0, 0]; G.last = -1; G.st = 'serve'; G.t = 0.9; G.rally = 0; G.serveN++;
  }
  function mySide() { return mode === 'online' && net && !net.host ? 1 : 0; }
  function sideName(side) {
    if (mode === 'cpu') return side === 0 ? 'You' : 'CPU';
    if (mode === 'duo') return side === 0 ? 'Blue' : 'Red';
    return side === mySide() ? 'You' : 'Rival';
  }
  function say(t, d) { G.msg = t; G.msgT = d || 1.4; }
  function point(w, why) {
    if (G.st !== 'play' && G.st !== 'serve') return;
    G.score[w]++; G.server = w; G.st = 'point'; G.t = 1.6; G.longest = Math.max(G.longest, G.rally);
    const nm = sideName(w);
    say(why || (nm === 'You' ? 'Point!' : nm + (nm === 'CPU' || nm === 'Rival' ? ' scores' : ' point')));
    sfx.point(mode === 'duo' || w === mySide());
    if (G.score[w] >= TARGET && G.score[w] - G.score[1 - w] >= 2) { G.over = true; G.t = 1.4; }
  }

  // ── physics ───────────────────────────────────────
  function movePlayer(p, dir, jump, dt, speedK) {
    p.vx = dir * RUN * (speedK || 1);
    if (jump && p.y >= GROUND) { p.vy = -JUMP; sfx.jump(); kick(p.x); }
    p.vy += GP * dt; p.x += p.vx * dt; p.y += p.vy * dt;
    if (p.y >= GROUND) { if (p.vy > 300) kick(p.x); p.y = GROUND; p.vy = 0; }
    const lo = p.side ? NETX + 22 : 20, hi = p.side ? WW - 20 : NETX - 22;
    p.x = clamp(p.x, lo, hi);
    if (dir) p.face = dir;
    p.arms = Math.max(0, p.arms - dt * 4);
    p.cool -= dt;
  }
  function kick(x) { if (G) for (let k = 0; k < 6; k++) G.sand.push({ x: x + rand(-14, 14), y: GROUND, vx: rand(-60, 60), vy: rand(-160, -60), t: 0.5 }); }
  // pareti, soffitto aperto e rete (senza giocatori né sabbia): usata anche per la previsione
  function ballWalls(b, sound) {
    if (b.x < BR) { b.x = BR; b.vx = Math.abs(b.vx) * 0.8; }
    if (b.x > WW - BR) { b.x = WW - BR; b.vx = -Math.abs(b.vx) * 0.8; }
    if (b.y + BR > NETTOP && Math.abs(b.x - NETX) < BR + 4) {
      if (b.y < NETTOP + 6 && b.vy > 0) { b.vy = -Math.abs(b.vy) * 0.6; b.y = NETTOP - BR; b.vx *= 0.8; }
      else { b.x = NETX + Math.sign(b.x - NETX || 1) * (BR + 4); b.vx = -b.vx * 0.6; }
      if (sound) sfx.net();
    }
  }
  // rimbalzo della palla sulle braccia alzate (cerchio sopra la testa): restituisce la nuova palla o null
  function bounce(b, p) {
    const cx = p.x, cy = p.y - HEAD, dx = b.x - cx, dy = b.y - cy, d = Math.hypot(dx, dy);
    if (d >= BR + PR || d === 0 || p.cool > 0) return null;
    const nx = dx / d, ny = dy / d, rv = (b.vx - p.vx) * nx + (b.vy - p.vy) * ny;
    if (rv >= 0) return null;
    const q = { x: cx + nx * (BR + PR), y: cy + ny * (BR + PR), vx: b.vx - 1.9 * rv * nx + p.vx * 0.35, vy: b.vy - 1.9 * rv * ny + Math.min(0, p.vy) * 0.3, rot: b.rot || 0 };
    q.vy = Math.min(q.vy, -400);
    const toward = p.side ? -1 : 1;
    if (q.vx * toward < 60) q.vx += toward * 90;
    const sp = Math.hypot(q.vx, q.vy);
    if (sp > 640) { q.vx *= 640 / sp; q.vy *= 640 / sp; }
    return q;
  }
  function touched(side) {
    G.rally++;
    if (G.last === side) G.touches[side]++; else { G.touches[side] = 1; G.touches[1 - side] = 0; }
    G.last = side;
    const p = G.P[side]; p.arms = 1; p.cool = 0.12;
    if (G.st === 'serve') G.st = 'play';
    if (G.touches[side] > 3) point(1 - side, 'Four touches!');
  }
  function ballStep(dt) {
    const b = G.ball;
    b.vy += GB * dt; b.x += b.vx * dt; b.y += b.vy * dt; b.rot += b.vx * dt / BR;
    ballWalls(b, true);
    for (const p of G.P) {
      if (mode === 'online' && p.side === 1) continue;   // online: i colpi dell'ospite li decide l'ospite (evento 'hit')
      const q = bounce(b, p);
      if (q) { Object.assign(b, q); sfx.hit(Math.hypot(q.vx, q.vy)); touched(p.side); }
    }
    if (b.y + BR >= GROUND) {
      b.y = GROUND - BR;
      if (mode === 'online' && b.x > NETX && (G.st === 'play' || G.st === 'serve') && net && net.pending === null) {
        // palla nella metà dell'ospite: un suo colpo appena arrivato può ancora salvarla
        net.pending = 0.25; net.pendBall = { x: b.x, vx: b.vx, vy: b.vy };
        b.vx = 0; b.vy = 0;
        return;
      }
      landed(b);
    }
  }
  function landed(b) {
    const live = G.st === 'play' || G.st === 'serve';
    if (live || Math.abs(b.vy) > 120) { kick(b.x); sfx.sand(); }
    if (live) point(b.x < NETX ? 1 : 0);
    b.vy = Math.abs(b.vy) > 40 ? -Math.abs(b.vy) * 0.35 : 0; b.vx *= 0.5;
  }
  // dove la palla scende all'altezza utile (per il computer)
  function predict() {
    const b = { x: G.ball.x, y: G.ball.y, vx: G.ball.vx, vy: G.ball.vy };
    for (let k = 0; k < 300; k++) {
      const dt = 1 / 60; b.vy += GB * dt; b.x += b.vx * dt; b.y += b.vy * dt;
      if (b.x < BR) { b.x = BR; b.vx = -b.vx * 0.8; } if (b.x > WW - BR) { b.x = WW - BR; b.vx = -b.vx * 0.8; }
      if (b.vy > 0 && b.y > GROUND - 120) return b.x;
    }
    return b.x;
  }
  function ai(p, dt) {
    const L = LEVELS[level]; p.think -= dt;
    const b = G.ball, mine = p.side ? b.x > NETX : b.x < NETX;
    if (p.think <= 0) {
      p.think = L.react;
      const px = predict(), onMySide = p.side ? px > NETX : px < NETX;
      const behind = p.side ? 22 : -22;
      p.tx = onMySide ? px + behind + rand(-L.err, L.err) * 0.5 : (p.side ? 600 : 200);
      if (G.touches[p.side] >= 2) p.tx = px + behind * 1.6;
    }
    const dx = p.tx - p.x, dir = Math.abs(dx) < 6 ? 0 : Math.sign(dx);
    const jump = G.st !== 'point' && mine && b.y < GROUND - 140 && b.y > GROUND - 260 && Math.abs(b.x - p.x) < 50 && b.vy > -50;
    movePlayer(p, dir, jump, dt, L.speed);
  }

  // ── input ─────────────────────────────────────────
  const inp = [{ l: false, r: false, j: false }, { l: false, r: false, j: false }];
  function readInput() {
    for (const i of inp) { i.l = i.r = i.j = false; }
    const solo = mode !== 'duo', me = solo ? mySide() : 0;
    if (solo) {
      const a = inp[me];
      a.l = !!(keys.ArrowLeft || keys.KeyA); a.r = !!(keys.ArrowRight || keys.KeyD); a.j = !!(keys.ArrowUp || keys.KeyW || keys.Space);
    } else {
      inp[0].l = !!keys.KeyA; inp[0].r = !!keys.KeyD; inp[0].j = !!(keys.KeyW || keys.Space);
      inp[1].l = !!keys.ArrowLeft; inp[1].r = !!keys.ArrowRight; inp[1].j = !!(keys.ArrowUp || keys.Enter);
    }
    for (const pt of pointers.values()) for (const b of buttons) {
      if (pt.x >= b.x && pt.x <= b.x + b.w && pt.y >= b.y && pt.y <= b.y + b.h) inp[b.pl][b.k] = true;
    }
  }
  // direzione nel mondo: l'ospite online vede il campo specchiato
  function dirOf(i) { const d = (i.r ? 1 : 0) - (i.l ? 1 : 0); return view.flip ? -d : d; }

  // ── loop ──────────────────────────────────────────
  let last = performance.now();
  function frame(now) {
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    time += dt;
    if (G) {
      G.msgT -= dt;
      for (const s of G.sand) { s.t -= dt; s.x += s.vx * dt; s.y += s.vy * dt; s.vy += 900 * dt; }
      G.sand = G.sand.filter(s => s.t > 0);
    }
    if (state === 'playing' || (mode === 'online' && net && state !== 'menu')) update(Math.min(dt, 1 / 30));
    if (mode === 'online' && net) watchdog();
    draw();
    requestAnimationFrame(frame);
  }

  function update(dt) {
    readInput();
    if (mode === 'online' && !net.host) { guestUpdate(dt); return; }
    if (mode === 'online' && (state === 'over' || net.waiting)) { hostSend(dt); return; }
    const steps = 3, h = dt / steps;
    for (let k = 0; k < steps; k++) {
      movePlayer(G.P[0], dirOf(inp[0]), inp[0].j, h);
      if (mode === 'cpu') ai(G.P[1], h);
      else if (mode === 'duo') movePlayer(G.P[1], dirOf(inp[1]), inp[1].j, h);
      else followRemote(G.P[1], h);
      if (mode === 'online' && net.pending !== null) {
        net.pending -= h;
        if (net.pending <= 0) {
          net.pending = null;
          const b = G.ball; b.vx = net.pendBall.vx; b.vy = net.pendBall.vy;
          landed(b);
        }
        continue;
      }
      if (G.st === 'serve') { G.t -= h; if (G.t <= 0) ballStep(h); }
      else if (G.st === 'play') ballStep(h);
      else if (G.st === 'point') {
        G.t -= h; ballStep(h);
        if (G.t <= 0) {
          if (G.over) { G.st = 'done'; finish(G.score[0] > G.score[1] ? 0 : 1); break; }
          serve();
          const nm = sideName(G.server);
          say(nm === 'You' ? 'Your serve' : nm + ' serves', 1);
        }
      }
    }
    if (mode === 'online') hostSend(dt);
  }

  // ── online ────────────────────────────────────────
  // L'host (giocatore di sinistra) calcola palla e punti. L'ospite è il giocatore di destra ma vede il
  // campo specchiato (si vede a sinistra): muove il suo giocatore sul suo schermo, manda la posizione
  // e decide lui i propri colpi (evento 'hit' affidabile); la palla la prevede con la stessa fisica.
  const R = v => Math.round(v * 10) / 10;
  const STC = { serve: 0, play: 1, point: 2, done: 3 };
  function startOnline(r) {
    room = r;
    mode = 'online';
    net = {
      host: r.isHost, acc: 0, seq: 0, again: new Set(),
      last: null, recvAt: 0, pending: null, pendBall: null, local: null, lastHit: 0,
      view: { ball: { x: 160, y: 120, vx: 0, vy: 0, rot: 0 }, op: { x: 200, y: GROUND } },
      prevScore: [0, 0], serveN: -1, ended: false,
      lastSeen: performance.now(), waiting: false, mineSeq: 0,
      sentAt: {}, rtt: 0, peerSeq: 0, target: null, direct: !!r.direct, remote: null,
    };
    view.flip = !net.host;
    newGame();
    if (net.host) r.markPlaying();
    const onMine = d => {
      if (!net || !net.host || !d) return;
      if (typeof d.n === 'number') { if (d.n <= net.peerSeq) return; net.peerSeq = d.n; }
      if ([d.x, d.y].every(Number.isFinite)) { net.remote = { x: d.x, y: d.y, vx: d.vx || 0, vy: d.vy || 0, a: d.a || 0, f: d.f || -1 }; heard(); }
      if (typeof d.e === 'number') rttSample(d.e);
    };
    const onHit = d => {
      if (!net || !net.host || !d || state === 'over') return;
      if (G.st !== 'play' && G.st !== 'serve') return;
      if (![d.x, d.y, d.vx, d.vy].every(Number.isFinite)) return;
      const b = G.ball;
      if (Math.hypot(b.x - d.x, b.y - d.y) > 260) return;
      b.x = clamp(d.x, NETX + BR, WW - BR); b.y = Math.min(d.y, GROUND - BR); b.vx = d.vx; b.vy = d.vy;
      net.pending = null;
      sfx.hit(Math.hypot(d.vx, d.vy));
      touched(1);
    };
    r.on('players-data', all => { for (const uid in all) if (uid !== r.uid && all[uid]) onMine(all[uid]); });
    r.on('state', s => { if (net && !net.host && s) guestState(s); });
    r.on('direct-message', m => {
      if (!net || !m) return;
      if (m.k === 's' && !net.host && m.s) guestState(m.s);
      else if (m.k === 'm' && net.host) onMine(m.d);
      else if (m.k === 'hit' && net.host) onHit(m.d);
    });
    r.on('direct', open => { if (net) net.direct = open; });
    r.on('event', e => {
      if (!net) return;
      if (e.type === 'again' && net.host) {
        net.again.add(e.from);
        if (net.again.size >= 2) { net.again.clear(); newGame(); net.pending = null; state = 'playing'; hideOverlay(); }
      }
      if (e.type === 'hit' && !e.mine) onHit(e.d);
    });
    r.on('player-left', () => leftAlone('Your rival left the match.'));
    r.on('closed', ev => { if (ev && ev.reason !== 'left') leftAlone('The match was closed.'); });
    state = 'playing';
    hideOverlay();
  }
  function followRemote(p, dt) {
    const m = net.remote;
    if (!m) return;
    const k = Math.min(1, dt * 30);
    p.x += (clamp(m.x, NETX + 22, WW - 20) - p.x) * k;
    p.y += (Math.min(GROUND, m.y) - p.y) * k;
    p.vx = m.vx; p.vy = m.vy; p.arms = Math.max(p.arms, m.a); p.face = m.f;
    p.arms = Math.max(0, p.arms - dt * 4); p.cool -= dt;
  }
  function hostSend(dt) {
    net.acc += dt;
    if (net.acc < 1 / (net.direct ? NET_HZ_DIRECT : NET_HZ)) return;
    net.acc = 0;
    net.seq++;
    net.sentAt[net.seq % 128] = { n: net.seq, t: performance.now() };
    const b = G.ball, p = G.P[0];
    const moving = net.pending === null && !(G.st === 'serve' && G.t > 0);
    const st = {
      b: [R(b.x), R(b.y), R(b.vx), R(b.vy)],
      h: [R(p.x), R(p.y), R(p.vx), R(p.vy), R(p.arms), p.face],
      f: moving ? 1 : 0,
      g: STC[G.st] || 0,
      s: [G.score[0], G.score[1]],
      t: [G.touches[0], G.touches[1]], l: G.last, sv: G.server, v: G.serveN,
      o: state === 'over' ? (G.score[0] > G.score[1] ? 0 : 1) : -1,
      e: net.peerSeq, n: net.seq,
    };
    if (!room.sendDirect({ k: 's', s: st })) room.replaceState(st).catch(() => {});
    else if (net.seq % 30 === 0) room.replaceState(st).catch(() => {});
  }
  function rttSample(seq) {
    const rec = net.sentAt[seq % 128];
    if (!rec || rec.n !== seq || rec.used) return;
    rec.used = true;
    const ms = performance.now() - rec.t;
    if (ms > 0 && ms < 3000) net.rtt = net.rtt ? net.rtt * 0.85 + ms * 0.15 : ms;
  }
  // la palla senza giocatori (gravità, pareti, rete) per t secondi: previsione dell'ospite
  function advanceBall(p, t) {
    const q = { x: p.x, y: p.y, vx: p.vx, vy: p.vy };
    let left = t;
    while (left > 1e-4) {
      const h = Math.min(1 / 120, left); left -= h;
      q.vy += GB * h; q.x += q.vx * h; q.y += q.vy * h;
      ballWalls(q, false);
      if (q.y + BR >= GROUND) { q.y = GROUND - BR; q.vy = 0; q.vx *= 0.5; }
    }
    return q;
  }
  function guestState(s) {
    if (!s.b || !s.h || !s.s) return;
    if (net.last && typeof s.n === 'number' && s.n <= net.last.n && s.n > net.last.n - 1000) return;
    net.last = s; net.recvAt = performance.now();
    heard();
    if (typeof s.e === 'number') rttSample(s.e);
    const lead = Math.min(0.2, (net.rtt || 120) / 2000);
    net.target = advanceBall({ x: s.b[0], y: s.b[1], vx: s.b[2], vy: s.b[3] }, s.f ? lead : 0);
    G.score = [s.s[0], s.s[1]];
    G.touches = s.t || [0, 0]; G.last = typeof s.l === 'number' ? s.l : -1;
    G.st = ['serve', 'play', 'point', 'done'][s.g] || 'play';
    G.server = s.sv;
    const ps = net.prevScore;
    if (s.s[0] !== ps[0] || s.s[1] !== ps[1]) {
      const restart = s.s[0] + s.s[1] < ps[0] + ps[1];
      if (!restart) {
        const w = s.s[1] > ps[1] ? 1 : 0;
        say(w === 1 ? 'Point!' : 'Rival scores');
        sfx.point(w === 1);
        kick(net.target.x); sfx.sand();
      }
      net.prevScore = [s.s[0], s.s[1]];
      net.local = null;
    }
    if (s.v !== net.serveN) {
      // nuovo servizio: il mio giocatore torna al suo posto
      const fresh = net.serveN === -1 || s.s[0] + s.s[1] === 0;
      net.serveN = s.v;
      const p = G.P[1];
      p.x = s.sv === 1 ? 640 : 600; p.y = GROUND; p.vy = 0;
      net.local = null;
      net.view.ball = { x: s.b[0], y: s.b[1], vx: 0, vy: 0, rot: 0 };
      say(s.sv === 1 ? 'Your serve' : 'Rival serves', fresh ? 1.2 : 1);
    }
    if (s.o >= 0 && !net.ended) { net.ended = true; finish(s.o); }
    if (s.o < 0 && net.ended) { net.ended = false; state = 'playing'; hideOverlay(); }
  }
  function guestUpdate(dt) {
    const p = G.P[1];
    if (state !== 'over') movePlayer(p, dirOf(inp[1]), inp[1].j, dt);
    net.acc += dt;
    if (net.acc >= 1 / (net.direct ? NET_HZ_DIRECT : NET_HZ)) {
      net.acc = 0;
      net.mineSeq++;
      net.sentAt[net.mineSeq % 128] = { n: net.mineSeq, t: performance.now() };
      const mine = { x: R(p.x), y: R(p.y), vx: R(p.vx), vy: R(p.vy), a: R(p.arms), f: p.face, n: net.mineSeq, e: net.last ? net.last.n : 0 };
      if (!room.sendDirect({ k: 'm', d: mine }) || net.mineSeq % 30 === 0) room.setMine(mine).catch(() => {});
    }
    const s = net.last;
    if (!s) return;
    const v = net.view, now = performance.now();
    if (net.target && s.f) net.target = advanceBall(net.target, dt);
    const tgt = net.target || { x: s.b[0], y: s.b[1], vx: 0, vy: 0 };
    // il mio colpo: lo calcolo qui, lo mostro subito e lo mando all'host
    if (state === 'playing' && s.f && s.g <= 1 && now - net.lastHit > 150) {
      const cur = net.local || { x: v.ball.x, y: v.ball.y, vx: tgt.vx, vy: tgt.vy };
      const q = bounce(cur, p);
      if (q) {
        net.local = { x: q.x, y: q.y, vx: q.vx, vy: q.vy, t: 0 };
        net.target = { x: q.x, y: q.y, vx: q.vx, vy: q.vy };
        net.lastHit = now;
        p.arms = 1; p.cool = 0.15;
        sfx.hit(Math.hypot(q.vx, q.vy));
        const hit = { x: R(q.x), y: R(q.y), vx: R(q.vx), vy: R(q.vy) };
        if (!room.sendDirect({ k: 'hit', d: hit }, { reliable: true })) room.send('hit', hit).catch(() => {});
      }
    }
    const oldX = v.ball.x;
    if (net.local) {
      const L = net.local;
      L.t += dt;
      const n = advanceBall(L, dt); L.x = n.x; L.y = n.y; L.vx = n.vx; L.vy = n.vy;
      const confirmed = L.t > 0.08 && Math.hypot(tgt.x - L.x, tgt.y - L.y) < 60;
      if (confirmed || L.t > 0.4) net.local = null;
      v.ball.x = L.x; v.ball.y = L.y; v.ball.vx = L.vx; v.ball.vy = L.vy;
    } else if (Math.hypot(tgt.x - v.ball.x, tgt.y - v.ball.y) > 90) { v.ball.x = tgt.x; v.ball.y = tgt.y; v.ball.vx = tgt.vx; v.ball.vy = tgt.vy; }
    else {
      const kc = Math.min(1, dt * 28);
      v.ball.x += (tgt.x - v.ball.x) * kc; v.ball.y += (tgt.y - v.ball.y) * kc; v.ball.vx = tgt.vx; v.ball.vy = tgt.vy;
    }
    v.ball.rot = (v.ball.rot || 0) + (v.ball.x - oldX) / BR;
    G.ball = v.ball;
    // l'host (a sinistra nel mondo) estrapolato con la sua velocità
    const age = Math.min(0.15, (now - net.recvAt) / 1000 + (net.rtt || 120) / 2000);
    const o = G.P[0], km = Math.min(1, dt * 30);
    o.x += (clamp(s.h[0] + s.h[2] * age, 20, NETX - 22) - o.x) * km;
    o.y += (Math.min(GROUND, s.h[1] + s.h[3] * age) - o.y) * km;
    o.arms = s.h[4] || 0; o.face = s.h[5] || 1; o.vx = s.h[2];
  }
  // ── l'avversario non risponde più ─────────────────
  const WAIT_AFTER = 4000, GIVE_UP_AFTER = 15000;
  function heard() {
    if (!net) return;
    net.lastSeen = performance.now();
    if (net.waiting) {
      net.waiting = false;
      if (net.prevState === 'over') { if (net.resumeOver) net.resumeOver(); }
      else if (net.prevState === 'paused') { state = 'playing'; pause(); }
      else { state = 'playing'; hideOverlay(); }
    }
  }
  function watchdog() {
    const silent = performance.now() - net.lastSeen;
    if (silent > GIVE_UP_AFTER) { leftAlone('Your rival lost the connection or closed the game.'); return; }
    if (silent > WAIT_AFTER && !net.waiting) {
      net.waiting = true;
      net.prevState = state;
      const wasOver = state === 'over';
      const title = ovTitle.textContent, text = ovText.textContent, oa = ovActions, p1 = ovPrimary.textContent, p2 = ovSecondary.textContent;
      net.resumeOver = wasOver ? () => showActions(title, text, p1, oa.primary, p2, oa.secondary) : null;
      if (!wasOver) state = 'paused';
      showActions('Connection', 'Waiting for your rival…\nThe match ends if they do not come back.', 'Leave match', () => { leaveOnline(); openMenu(); }, null, null);
    }
  }
  function leftAlone(msg) {
    if (!net) return;
    const r = room;
    net = null; room = null; view.flip = false;
    if (r) r.leave().catch(() => {});
    state = 'over';
    mode = 'cpu';
    showActions('Match over', msg, 'Main menu', openMenu, null, null);
  }
  function leaveOnline() {
    const r = room;
    net = null; room = null; view.flip = false;
    if (r) r.leave().catch(() => {});
  }

  // ── view ──────────────────────────────────────────
  // margini dal bordo dello schermo: campo (rete, giocatori, riga della sabbia) ad almeno 16 px dai lati e
  // dal fondo; pulsanti a schermo a 24 px dai lati e 26 dal fondo, 14 px tra pulsanti e campo; punteggio
  // in alto a 24 px dai lati e 16 dall'alto (lontano dagli angoli arrotondati). In più la zona sicura.
  const EDGE = 16, CTRL_SIDE = 24, CTRL_BOTTOM = 26, GAP = 14, HEAD_X = 24, HEAD_Y = 16, BTN_W = 96;
  const FIELD_H = GROUND + 12;      // il campo finisce con la riga e le ombre sulla sabbia (sotto solo sabbia)
  let SAFE = { t: 0, r: 0, b: 0, l: 0 };
  function readSafe() {
    const d = document.createElement('div');
    d.style.cssText = 'position:fixed;left:0;top:0;visibility:hidden;pointer-events:none;padding:env(safe-area-inset-top) env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left)';
    document.body.appendChild(d);
    const cs = getComputedStyle(d);
    SAFE = { t: parseFloat(cs.paddingTop) || 0, r: parseFloat(cs.paddingRight) || 0, b: parseFloat(cs.paddingBottom) || 0, l: parseFloat(cs.paddingLeft) || 0 };
    d.remove();
  }
  function resize() {
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    W = window.innerWidth; H = window.innerHeight;
    canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
    readSafe();
  }
  let hudBox = null;
  // punteggio in alto: nella riga dei pulsanti pausa/audio se c'è posto, altrimenti sotto di loro
  function planHud() {
    const S = SAFE, x = S.l + HEAD_X;
    const inRow = W - S.l - S.r - HEAD_X * 2 - BTN_W - 12;
    ctx.font = '700 12px system-ui, sans-serif';
    const subW = Math.max(ctx.measureText('First to ' + TARGET + ', win by 2').width, ctx.measureText('Ping 999 ms · direct').width) + 30;
    if (inRow >= 210) {
      const w = Math.min(250, inRow), y = S.t + HEAD_Y;
      if (inRow >= w + 8 + subW) return { x, y, w, h: 44, sx: x + w + 8, sy: y + 11, sw: subW, bottom: y + 44 };
      return { x, y, w, h: 44, sx: x + (w - subW) / 2, sy: y + 48, sw: subW, bottom: y + 70 };
    }
    const w = Math.min(250, W - S.l - S.r - HEAD_X * 2), y = S.t + HEAD_Y + 44 + 8;
    return { x, y, w, h: 44, sx: x + (w - subW) / 2, sy: y + 48, sw: subW, bottom: y + 70 };
  }
  // prova le disposizioni possibili dei pulsanti (sotto il campo o ai lati) e tiene quella col campo più grande
  function layout() {
    const S = SAFE, portrait = H > W;
    const touch = showTouch && state !== 'menu';
    const duo = mode === 'duo';
    hudBox = planHud();
    const top = hudBox.bottom + 8, L = S.l + EDGE, R = W - S.r - EDGE, B = H - S.b - EDGE;
    const cL = S.l + CTRL_SIDE, cR = W - S.r - CTRL_SIDE, cB = H - S.b - CTRL_BOTTOM;
    const cands = [];
    const fit = (x0, y0, x1, y1) => Math.min((x1 - x0) / WW, (y1 - y0) / FIELD_H);
    const g = 8;
    if (!touch) cands.push({ area: [L, top, R, B], btns: [] });
    else if (!duo) {
      const pl = mySide();
      // sotto: ◀ ▶ a sinistra, salto a destra
      let bs = Math.round(clamp(Math.min(W, H) * 0.17, 56, 86)), y = cB - bs;
      cands.push({ bs, area: [L, top, R, y - GAP], btns: [{ pl, k: 'l', x: cL, y, w: bs, h: bs }, { pl, k: 'r', x: cL + bs + g, y, w: bs, h: bs }, { pl, k: 'j', x: cR - bs * 1.25, y, w: bs * 1.25, h: bs }] });
      // ai lati del campo (in orizzontale): ◀ ▶ in basso a sinistra, salto in basso a destra
      bs = Math.round(clamp(H * 0.17, 56, 80)); y = cB - bs;
      cands.push({ bs, area: [cL + 2 * bs + g + GAP, top, cR - bs * 1.25 - GAP, B], btns: [{ pl, k: 'l', x: cL, y, w: bs, h: bs }, { pl, k: 'r', x: cL + bs + g, y, w: bs, h: bs }, { pl, k: 'j', x: cR - bs * 1.25, y, w: bs * 1.25, h: bs }] });
    } else {
      // due giocatori: Blue (P1) a sinistra, Red (P2) a destra, mai uno sopra e uno sotto
      const row = (bs, y) => [0, 1].flatMap(pl => {
        const x0 = pl ? cR - 3 * bs - 2 * g : cL;
        return [{ pl, k: 'l', x: x0, y, w: bs, h: bs }, { pl, k: 'r', x: x0 + bs + g, y, w: bs, h: bs }, { pl, k: 'j', x: x0 + 2 * (bs + g), y, w: bs, h: bs }];
      });
      // salto sopra le frecce (gruppo più stretto)
      const stack = bs => [0, 1].flatMap(pl => {
        const gw = 2 * bs + g, x0 = pl ? cR - gw : cL, y = cB - bs, y2 = y - bs - g;
        return [{ pl, k: 'j', x: x0, y: y2, w: gw, h: bs }, { pl, k: 'l', x: x0, y, w: bs, h: bs }, { pl, k: 'r', x: x0 + bs + g, y, w: bs, h: bs }];
      });
      // tutti sotto, in una riga
      let bs = Math.floor(Math.min(76, (cR - cL - 20 - 4 * g) / 6));
      if (bs >= 44) cands.push({ bs, area: [L, top, R, cB - bs - GAP], btns: row(bs, cB - bs) });
      // tutti sotto, salto sopra le frecce
      bs = Math.floor(Math.min(76, (cR - cL - 20 - 2 * g) / 4));
      if (bs >= 44) cands.push({ bs, area: [L, top, R, cB - 2 * bs - g - GAP], btns: stack(bs) });
      // ai due lati del campo (in orizzontale), salto sopra le frecce
      bs = Math.round(clamp(H * 0.16, 48, 72));
      cands.push({ bs, area: [cL + 2 * bs + g + GAP, top, cR - 2 * bs - g - GAP, B], btns: stack(bs) });
    }
    let best = null, bk = 0;
    for (const c of cands) {
      const k = fit(...c.area);
      if (!best || k > bk * 1.01 || (k > bk * 0.99 && (c.bs || 0) > (best.bs || 0))) { best = c; bk = k; }
    }
    const [x0, y0, x1, y1] = best.area, k = Math.max(0.05, bk);
    view.k = k;
    view.ox = x0 + (x1 - x0 - WW * k) / 2;
    // in verticale il campo sta più vicino ai pulsanti (sopra resta cielo)
    view.oy = y0 + Math.max(0, (y1 - y0 - FIELD_H * k) * (portrait && touch ? 0.8 : portrait ? 0.45 : 0.5));
    view.area = best.area;
    buttons = best.btns;
  }
  function worldTransform() {
    const k = view.k;
    if (view.flip) ctx.setTransform(-k * dpr, 0, 0, k * dpr, (view.ox + WW * k) * dpr, view.oy * dpr);
    else ctx.setTransform(k * dpr, 0, 0, k * dpr, view.ox * dpr, view.oy * dpr);
  }
  function toScreen(x, y) { return { x: view.ox + (view.flip ? WW - x : x) * view.k, y: view.oy + y * view.k }; }

  // ── drawing ───────────────────────────────────────
  function disc(x, y, r, c) { ctx.fillStyle = c; ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill(); }
  function rr(x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
  }
  function scene() {
    const B = 4000;
    ctx.fillStyle = COL.sky; ctx.fillRect(-B, -B, WW + 2 * B, B + 300);
    disc(660, 80, 30, COL.sun);
    ctx.fillStyle = COL.cloud;
    for (const [x, y, s] of [[150, 70, 1], [420, 120, 0.8], [-120, 150, 0.9], [960, 110, 1]]) {
      ctx.beginPath(); ctx.ellipse(x, y, 46 * s, 14 * s, 0, 0, Math.PI * 2); ctx.ellipse(x + 22 * s, y - 9 * s, 26 * s, 12 * s, 0, 0, Math.PI * 2); ctx.fill();
    }
    ctx.fillStyle = COL.sea; ctx.fillRect(-B, 300, WW + 2 * B, GROUND - 300);
    ctx.fillStyle = COL.foam; ctx.fillRect(-B, GROUND - 22, WW + 2 * B, 5);
    ctx.fillStyle = COL.sand; ctx.fillRect(-B, GROUND - 16, WW + 2 * B, B);
    ctx.fillStyle = COL.line; ctx.fillRect(20, GROUND + 2, WW - 40, 3);
  }
  function drawNet() {
    ctx.fillStyle = COL.post; ctx.fillRect(NETX - 3, NETTOP - 16, 6, GROUND - NETTOP + 20);
    ctx.fillStyle = COL.mesh; ctx.fillRect(NETX - 5, NETTOP + 6, 10, 66);
    ctx.fillStyle = COL.tape; ctx.fillRect(NETX - 6, NETTOP - 2, 12, 8);
    ctx.fillStyle = '#e0483a'; ctx.fillRect(NETX - 2, NETTOP - 40, 4, 24);
  }
  function athlete(p) {
    const c = TEAM[p.side], air = p.y < GROUND - 1;
    const sh = Math.max(6, 26 * (1 - (GROUND - p.y) / 400));
    ctx.fillStyle = COL.shade; ctx.beginPath(); ctx.ellipse(p.x, GROUND + 3, sh, 5, 0, 0, Math.PI * 2); ctx.fill();
    ctx.save(); ctx.translate(p.x, p.y);
    const run = air ? 0 : Math.sin(time * 18) * (Math.abs(p.vx) > 10 ? 1 : 0);
    ctx.strokeStyle = c.skin; ctx.lineCap = 'round'; ctx.lineWidth = 9;
    ctx.beginPath(); ctx.moveTo(-6, -38); ctx.lineTo(-8 + run * 8, air ? -14 : 0); ctx.moveTo(6, -38); ctx.lineTo(8 - run * 8, air ? -18 : 0); ctx.stroke();
    ctx.fillStyle = c.shorts; rr(-13, -46, 26, 14, 4); ctx.fill();
    ctx.fillStyle = c.shirt; rr(-14, -76, 28, 32, 8); ctx.fill();
    const up = Math.max(p.arms, air ? 0.8 : 0.25);
    ctx.lineWidth = 7;
    for (const s of [-1, 1]) { ctx.beginPath(); ctx.moveTo(s * 11, -72); ctx.lineTo(s * lerp(20, 12, up), lerp(-50, -104, up)); ctx.stroke(); }
    disc(0, -88, 11, c.skin);
    ctx.fillStyle = c.hair; ctx.beginPath(); ctx.arc(0, -91, 11, Math.PI * 1.05, Math.PI * 1.95); ctx.fill();
    ctx.restore();
  }
  function drawBall(b) {
    const r = BR;
    const sh = Math.max(3, r * (1 - Math.max(0, GROUND - b.y) / 600));
    ctx.fillStyle = COL.shade; ctx.beginPath(); ctx.ellipse(b.x, GROUND + 3, sh, 4, 0, 0, Math.PI * 2); ctx.fill();
    if (b.y < -BR) {
      // fuori dallo schermo in alto: freccia
      ctx.fillStyle = COL.text; ctx.beginPath(); ctx.moveTo(b.x, 6); ctx.lineTo(b.x - 8, 20); ctx.lineTo(b.x + 8, 20); ctx.fill();
      return;
    }
    ctx.save(); ctx.translate(b.x, b.y); ctx.rotate(b.rot || 0);
    disc(0, 0, r, COL.ball);
    ctx.lineCap = 'round'; ctx.lineWidth = 4;
    ctx.strokeStyle = '#f2b632'; ctx.beginPath(); ctx.arc(0, -r * 1.5, r * 1.25, Math.PI * 0.3, Math.PI * 0.7); ctx.stroke();
    ctx.strokeStyle = '#2f6fd6'; ctx.beginPath(); ctx.arc(0, r * 1.5, r * 1.25, Math.PI * 1.3, Math.PI * 1.7); ctx.stroke();
    ctx.strokeStyle = COL.ballLine; ctx.lineWidth = 1.6; ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI * 2); ctx.stroke();
    ctx.restore();
  }

  function draw() {
    layout();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = COL.sky; ctx.fillRect(0, 0, W, H);
    worldTransform();
    scene();
    drawNet();
    if (G) {
      athlete(G.P[1]); athlete(G.P[0]);
      ctx.fillStyle = COL.line;
      for (const s of G.sand) { ctx.globalAlpha = Math.min(1, s.t * 2); ctx.fillRect(s.x, s.y, 3, 3); }
      ctx.globalAlpha = 1;
      // tocchi usati dalla squadra che ha la palla
      if (G.st === 'play' && G.last >= 0) {
        const cx = G.last ? 600 : 200;
        for (let i = 0; i < 3; i++) {
          const x = cx + (i - 1) * 18 * (view.flip ? -1 : 1);
          disc(x, 30, 6, i < G.touches[G.last] ? TEAM[G.last].shirt : COL.cloud);
          ctx.strokeStyle = COL.ballLine; ctx.lineWidth = 1; ctx.beginPath(); ctx.arc(x, 30, 6, 0, Math.PI * 2); ctx.stroke();
        }
      }
      drawBall(G.ball);
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (state !== 'menu' && G) { hud(); drawButtons(); }
  }
  function pill(x, y, w, h) {
    rr(x, y, w, h, h / 2); ctx.fillStyle = COL.panel; ctx.fill();
    ctx.strokeStyle = COL.border; ctx.lineWidth = 1; ctx.stroke();
  }
  function hud() {
    const left = view.flip ? 1 : 0, right = 1 - left;
    const { x, y, w, h, sx, sy, sw } = hudBox;
    pill(x, y, w, h);
    ctx.textBaseline = 'middle';
    disc(x + 18, y + h / 2, 6, TEAM[left].shirt);
    disc(x + w - 18, y + h / 2, 6, TEAM[right].shirt);
    ctx.fillStyle = COL.text;
    ctx.font = '700 13px system-ui, sans-serif';
    ctx.textAlign = 'left'; ctx.fillText(sideName(left), x + 30, y + h / 2);
    ctx.textAlign = 'right'; ctx.fillText(sideName(right), x + w - 30, y + h / 2);
    ctx.font = '900 20px system-ui, sans-serif'; ctx.textAlign = 'center';
    ctx.fillText(G.score[left] + ' – ' + G.score[right], x + w / 2, y + h / 2 + 1);
    // ping online o regola, accanto o sotto il punteggio
    ctx.font = '700 12px system-ui, sans-serif'; ctx.fillStyle = COL.muted;
    let sub = 'First to ' + TARGET + ', win by 2';
    const ping = mode === 'online' && net && net.rtt;
    if (ping) sub = 'Ping ' + Math.round(net.rtt) + ' ms' + (net.direct ? ' · direct' : '');
    const tw = ctx.measureText(sub).width + (ping ? 30 : 22);
    const px = sx + (sw - tw) / 2;
    pill(px, sy, tw, 22);
    if (ping) {
      const ms = Math.round(net.rtt);
      disc(px + 11, sy + 11, 4, ms <= 100 ? '#22a06b' : ms <= 200 ? '#d39b00' : '#e5484d');
    }
    ctx.fillStyle = COL.muted; ctx.fillText(sub, px + tw / 2 + (ping ? 4 : 0), sy + 11.5);
    // messaggio al centro del campo (non dello schermo)
    if (G.msgT > 0 && G.msg) {
      ctx.globalAlpha = clamp(G.msgT * 2, 0, 1);
      ctx.font = '800 20px system-ui, sans-serif';
      const cx = view.ox + WW * view.k / 2;
      const mw = ctx.measureText(G.msg).width + 40, my = view.oy + 150 * view.k;
      pill(cx - mw / 2, my - 20, mw, 40);
      ctx.fillStyle = COL.text; ctx.textAlign = 'center'; ctx.fillText(G.msg, cx, my + 1);
      ctx.globalAlpha = 1;
    }
  }
  function arrowIcon(cx, cy, s, kind) {
    ctx.beginPath();
    if (kind === 'l') { ctx.moveTo(cx - s, cy); ctx.lineTo(cx + s * 0.7, cy - s); ctx.lineTo(cx + s * 0.7, cy + s); }
    else if (kind === 'r') { ctx.moveTo(cx + s, cy); ctx.lineTo(cx - s * 0.7, cy - s); ctx.lineTo(cx - s * 0.7, cy + s); }
    else { ctx.moveTo(cx, cy - s); ctx.lineTo(cx - s, cy + s * 0.7); ctx.lineTo(cx + s, cy + s * 0.7); }
    ctx.closePath(); ctx.fill();
  }
  function drawButtons() {
    for (const b of buttons) {
      const on = state === 'playing' && inp[b.pl][b.k];
      const team = TEAM[b.pl].shirt;
      rr(b.x, b.y, b.w, b.h, 16);
      ctx.fillStyle = on ? team : COL.btn; ctx.fill();          // premuto: colore del giocatore
      ctx.lineWidth = 3; ctx.strokeStyle = mode === 'duo' ? team : COL.border; ctx.stroke();
      ctx.fillStyle = on ? '#ffffff' : COL.text;
      arrowIcon(b.x + b.w / 2, b.y + b.h / 2, Math.min(b.w, b.h) * 0.2, b.k);
      if (mode === 'duo' && b.k === 'j') {
        // numero del giocatore sul pulsante del salto (P1 blu a sinistra, P2 rosso a destra)
        disc(b.x + 15, b.y + 15, 10, TEAM[b.pl].shorts);
        ctx.fillStyle = '#ffffff'; ctx.font = '800 12px system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillText(String(b.pl + 1), b.x + 15, b.y + 15.5);
      }
    }
  }

  // ── flow & overlays ──────────────────────────────
  function startLocal(m, lv) {
    leaveOnline();
    mode = m;
    if (lv !== undefined) { level = lv; store.set('level', lv); }
    newGame();
    state = 'playing';
    hideOverlay();
  }
  function finish(who) {
    state = 'over';
    keys = {}; pointers.clear();
    const me = mySide();
    let title, text = G.score[me] + ' – ' + G.score[1 - me];
    if (mode === 'duo') text = 'Blue ' + G.score[0] + ' – ' + G.score[1] + ' Red';
    if (mode === 'cpu') {
      const st = store.get('stats-' + level, { w: 0, l: 0 });
      if (who === 0) st.w++; else st.l++;
      store.set('stats-' + level, st);
      title = who === 0 ? 'You win!' : 'The computer wins';
      text += '\nLongest rally: ' + G.longest + (G.longest === 1 ? ' hit' : ' hits') + '\n' + LEVELS[level].label + ': ' + st.w + ' wins · ' + st.l + ' losses';
    } else if (mode === 'duo') title = (who === 0 ? 'Blue' : 'Red') + ' wins!';
    else title = who === me ? 'You win!' : 'Your rival wins';
    if (who === me || mode === 'duo') sfx.win(); else sfx.lose();
    if (mode === 'online') {
      showActions(title, text, 'Rematch', () => {
        if (!room) return;
        room.send('again', null).catch(() => {});
        ovText.textContent = 'Waiting for your rival…';
      }, 'Leave', () => { leaveOnline(); openMenu(); });
    } else {
      showActions(title, text, 'Play again', () => startLocal(mode), 'Main menu', openMenu);
    }
  }
  function recordText() {
    const st = store.get('stats-' + level, { w: 0, l: 0 });
    return st.w + st.l ? LEVELS[level].label + ' record: ' + st.w + ' wins · ' + st.l + ' losses' : '';
  }
  function openMenu() {
    leaveOnline();
    state = 'menu';
    mode = 'cpu';
    newGame();
    G.msgT = 0;
    overlay.classList.add('hidden');
    startEl.classList.remove('hidden');
    startEl.scrollTop = 0;
    paintLevel();
    recordEl.textContent = recordText();
  }
  function showActions(title, text, primary, onPrimary, secondary, onSecondary) {
    ovTitle.textContent = title;
    ovText.textContent = text;
    ovPrimary.textContent = primary;
    ovSecondary.textContent = secondary || '';
    ovSecondary.classList.toggle('hidden', !secondary);
    ovActions = { primary: onPrimary, secondary: onSecondary };
    overlay.classList.remove('hidden');
  }
  function hideOverlay() { overlay.classList.add('hidden'); startEl.classList.add('hidden'); }
  function pause() {
    if (state !== 'playing') return;
    state = 'paused';
    keys = {}; pointers.clear();
    if (mode === 'online') {
      showActions('Online match', 'The match keeps running while this is open.', 'Back to the court', resume, 'Leave match', () => { leaveOnline(); openMenu(); });
    } else {
      const t = mode === 'duo' ? 'Blue ' + G.score[0] + ' – ' + G.score[1] + ' Red' : 'You ' + G.score[0] + ' – ' + G.score[1] + ' CPU';
      showActions('Paused', t, 'Resume', resume, 'Main menu', openMenu);
    }
  }
  function resume() {
    if (state !== 'paused') return;
    state = 'playing';
    last = performance.now();
    hideOverlay();
  }
  function setSound(on) {
    soundOn = on; store.set('sound', on);
    btnSound.setAttribute('aria-pressed', String(on));
    btnSound.setAttribute('aria-label', on ? 'Sound on' : 'Sound off');
  }

  // ── input events ──────────────────────────────────
  canvas.addEventListener('pointerdown', e => {
    audio();
    if (e.pointerType !== 'mouse' && !showTouch) { showTouch = true; }
    if (state !== 'playing') return;
    try { canvas.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  });
  canvas.addEventListener('pointermove', e => { if (pointers.has(e.pointerId)) pointers.set(e.pointerId, { x: e.clientX, y: e.clientY }); });
  const up = e => { pointers.delete(e.pointerId); };
  canvas.addEventListener('pointerup', up);
  canvas.addEventListener('pointercancel', up);
  canvas.addEventListener('contextmenu', e => e.preventDefault());

  const GAME_KEYS = ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Space', 'KeyA', 'KeyD', 'KeyW', 'Enter'];
  document.addEventListener('keydown', e => {
    if (document.querySelector('.ppl')) return; // lobby online aperta
    const onButton = e.target && e.target.tagName === 'BUTTON';
    if ((e.code === 'Escape' || e.code === 'KeyP') && !e.repeat) {
      e.preventDefault();
      if (state === 'playing') pause(); else if (state === 'paused') resume();
      return;
    }
    if (!startEl.classList.contains('hidden')) return; // schermata iniziale: tastiera ai pulsanti
    if (!overlay.classList.contains('hidden')) {
      if ((e.code === 'Enter' || e.code === 'Space') && !onButton) { e.preventDefault(); ovActions.primary && ovActions.primary(); }
      return;
    }
    if (GAME_KEYS.includes(e.code)) e.preventDefault();
    if (onButton) e.target.blur();
    keys[e.code] = true;
  });
  document.addEventListener('keyup', e => { keys[e.code] = false; });

  function press(btn, fn) { btn.addEventListener('click', e => { audio(); sfx.click(); btn.blur(); fn(e); }); }
  segBtns.forEach(b => press(b, () => { level = Number(b.dataset.level); store.set('level', level); paintLevel(); recordEl.textContent = recordText(); }));
  press($('btn-cpu'), () => startLocal('cpu', level));
  press($('btn-duo'), () => startLocal('duo'));
  press($('btn-online'), () => {
    if (!window.PewPlayLobby) return;
    window.PewPlayLobby.open({ game: GAME_ID, max: 2, title: 'Play online', gameTitle: 'Beach Volley', onReady: startOnline, onCancel: openMenu });
  });
  press(ovPrimary, () => ovActions.primary && ovActions.primary());
  press(ovSecondary, () => ovActions.secondary && ovActions.secondary());
  press(btnPause, () => { if (state === 'playing') pause(); else if (state === 'paused') resume(); });
  press(btnSound, () => setSound(!soundOn));
  for (const b of [btnPause, btnSound]) b.addEventListener('pointerdown', e => e.stopPropagation());

  let awayTimer = 0;
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      pause();
      if (room) awayTimer = setTimeout(() => {
        if (document.hidden && room) { leaveOnline(); state = 'over'; mode = 'cpu'; showActions('Match over', 'You were away too long and left the online match.', 'Main menu', openMenu, null, null); }
      }, GIVE_UP_AFTER);
    } else clearTimeout(awayTimer);
  });
  window.addEventListener('pagehide', () => leaveOnline());
  window.addEventListener('beforeunload', () => leaveOnline());
  window.addEventListener('resize', resize);

  // ── start ─────────────────────────────────────────
  setSound(soundOn);
  resize();
  openMenu();
  requestAnimationFrame(t => { last = t; frame(t); });
})();
