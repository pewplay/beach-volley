// Beach Volley — PewPlay
// One-on-one beach volleyball seen from the side. Court 800×450 (ground at 400, net at 400).
// Against the computer, two players on one device or online with the PewPlay module.
// Online in tempo reale (regola 4a): multiplayer/pewplay-net.js per n+t, età vera dei messaggi,
// invio 60/s diretto e 30/s via Firebase, ping e sonde; niente inseguimenti a costante fissa.
// Plain script (no modules): works by opening index.html directly.
// Zero-bar HUD (Tank Duel standard, adapted): mode panel top-left, big
// scoreboard top-centre with player colour bars and the first-to-11 rule,
// red fullscreen + pause/sound top-right (also in the menu), mini ping
// bottom-left online only. Panels barely rounded, never pills.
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
  const STEP = 1 / 120;         // fisica a passo fisso
  const REDUCED = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);

  // colori fissi delle squadre (uguali nei due temi)
  const TEAM = [
    { shirt: '#2f6fd6', shorts: '#1f4f9e', skin: '#e8b48a', hair: '#3a2a1a' },
    { shirt: '#e0483a', shorts: '#a8302a', skin: '#a8683a', hair: '#1e1410' },
  ];
  const COL = {};
  const THEMES = {
    light: { sky: '#a8d8f0', sky2: '#e3f4fb', sea2: '#2e8fb8', sand2: '#e0c184', cloud: '#ffffff', sun: '#ffd45a', sea: '#4fa9cf', foam: '#e8f6fb', sand: '#ecd5a2', line: '#d2b67e', post: '#4a4a58', tape: '#ffffff', mesh: 'rgba(40,40,60,.35)', shade: 'rgba(90,60,20,.16)', panel: '#ffffff', border: '#e2e1e8', text: '#161622', muted: '#5f5f73', ball: '#ffffff', ballLine: '#2a2a3a', btn: 'rgba(255,255,255,.9)' },
    dark: { sky: '#101d33', sky2: '#1d3350', sea2: '#123c55', sand2: '#66552f', cloud: '#22304d', sun: '#e8e4d0', sea: '#1d4a66', foam: '#3d7592', sand: '#7d6a4a', line: '#68573a', post: '#c9c8d6', tape: '#e8e8ee', mesh: 'rgba(220,220,235,.35)', shade: 'rgba(0,0,0,.25)', panel: '#14141d', border: '#252532', text: '#f2f2f7', muted: '#a1a1b3', ball: '#ffffff', ballLine: '#2a2a3a', btn: 'rgba(20,20,29,.9)' },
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
  const btnPause = $('btn-pause'), btnSound = $('btn-sound'), btnFs = $('btn-fullscreen');
  const hudMode = $('hud-mode'), hudModeName = $('hud-mode-name'), hudModeSub = $('hud-mode-sub');
  const scoreEl = $('scoreboard'), pingEl = $('ping'), pingMs = $('ping-ms');
  const sbNameL = $('sb-name-l'), sbNameR = $('sb-name-r'), sbScoreL = $('sb-score-l'), sbScoreR = $('sb-score-r');
  const sbServe = $('sb-serve'), sbTouchL = $('sb-touch-l').children, sbTouchR = $('sb-touch-r').children;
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
  const touchEl = $('touch-controls');
  const tcSets = Array.from(touchEl.querySelectorAll('.tc-set')).map(el => ({
    el, zone: el.querySelector('.tc-zone'), stick: el.querySelector('.tc-stick'),
    knob: el.querySelector('.tc-knob'), jumpBtn: el.querySelector('.tc-jump'),
    pointerId: null, cx: 0, cy: 0,
  }));
  // stato touch per giocatore: asse joystick -1..1 (proporzionale) + salto
  const touchState = [{ axis: 0, jump: false }, { axis: 0, jump: false }];
  function resetTouch() {
    for (const t of touchState) { t.axis = 0; t.jump = false; }
    for (const set of tcSets) { set.pointerId = null; set.stick.classList.remove('active'); set.jumpBtn.classList.remove('on'); }
  }
  function restStick(set) {
    // hint a riposo: joystick fantasma in basso, lato del giocatore
    const duo = mode === 'duo';
    const x = set === tcSets[0] ? (duo ? W * 0.135 : 84) : W * 0.865;
    set.cx = x; set.cy = H - 84;
    set.stick.style.left = set.cx + 'px'; set.stick.style.top = set.cy + 'px';
    set.knob.style.transform = 'translate(-50%,-50%)';
  }
  let room = null, net = null, link = null;   // link = PewPlayNet (multiplayer/pewplay-net.js)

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
    if (dir) p.face = Math.sign(dir);
    p.arms = Math.max(0, p.arms - dt * 4);
    p.cool -= dt;
  }
  function kick(x) { if (REDUCED) return; if (G) for (let k = 0; k < 6; k++) G.sand.push({ x: x + rand(-14, 14), y: GROUND, vx: rand(-60, 60), vy: rand(-160, -60), t: 0.5 }); }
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
  const inp = [{ l: false, r: false, j: false, axis: 0 }, { l: false, r: false, j: false, axis: 0 }];
  function readInput() {
    for (const i of inp) { i.l = i.r = i.j = false; i.axis = 0; }
    const solo = mode !== 'duo', me = solo ? mySide() : 0;
    if (solo) {
      const a = inp[me];
      a.l = !!(keys.ArrowLeft || keys.KeyA); a.r = !!(keys.ArrowRight || keys.KeyD); a.j = !!(keys.ArrowUp || keys.KeyW || keys.Space);
    } else {
      inp[0].l = !!keys.KeyA; inp[0].r = !!keys.KeyD; inp[0].j = !!(keys.KeyW || keys.Space);
      inp[1].l = !!keys.ArrowLeft; inp[1].r = !!keys.ArrowRight; inp[1].j = !!(keys.ArrowUp || keys.Enter);
    }
    for (let pl = 0; pl < 2; pl++) {
      if (touchState[pl].axis) inp[pl].axis = touchState[pl].axis;
      if (touchState[pl].jump) inp[pl].j = true;
    }
  }
  // direzione nel mondo: l'ospite online vede il campo specchiato
  function dirOf(i) { const d = (i.r ? 1 : 0) - (i.l ? 1 : 0) || i.axis || 0; return view.flip ? -d : d; }

  // ── loop ──────────────────────────────────────────
  // Input letto una volta per fotogramma (il proprio giocatore si muove nello stesso
  // fotogramma in cui il tasto/pulsante è premuto: velocità applicata subito, nessun
  // inseguimento), fisica a passo fisso 120/s con accumulatore, invio di rete col
  // ritmo di pewplay-net.js (non legato agli fps).
  let last = performance.now(), acc = 0;
  function frame(now) {
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    time += dt;
    if (G) {
      G.msgT -= dt;
      for (const s of G.sand) { s.t -= dt; s.x += s.vx * dt; s.y += s.vy * dt; s.vy += 900 * dt; }
      G.sand = G.sand.filter(s => s.t > 0);
    }
    if (state === 'playing' || (mode === 'online' && net && state !== 'menu')) {
      readInput();
      acc += dt;
      let n = 0;
      while (acc >= STEP && n < 8) { update(STEP); acc -= STEP; n++; }
      if (n >= 8) acc = 0;
    } else acc = 0;
    if (link) {
      link.frame(dt);
      const st = link.stats();
      if (net) { net.rtt = st.rtt; net.direct = st.direct; }
    }
    if (mode === 'online' && net) watchdog();
    draw();
    requestAnimationFrame(frame);
  }

  function update(dt) {
    if (mode === 'online' && !net.host) { guestUpdate(dt); return; }
    if (mode === 'online' && (state === 'over' || net.waiting)) return;
    movePlayer(G.P[0], dirOf(inp[0]), inp[0].j, dt);
    if (mode === 'cpu') ai(G.P[1], dt);
    else if (mode === 'duo') movePlayer(G.P[1], dirOf(inp[1]), inp[1].j, dt);
    else followRemote(G.P[1], dt);
    if (mode === 'online' && net.pending !== null) {
      net.pending -= dt;
      if (net.pending <= 0) {
        net.pending = null;
        const b = G.ball; b.vx = net.pendBall.vx; b.vy = net.pendBall.vy;
        landed(b);
      }
      return;
    }
    if (G.st === 'serve') { G.t -= dt; if (G.t <= 0) ballStep(dt); }
    else if (G.st === 'play') ballStep(dt);
    else if (G.st === 'point') {
      G.t -= dt; ballStep(dt);
      if (G.t <= 0) {
        if (G.over) { G.st = 'done'; finish(G.score[0] > G.score[1] ? 0 : 1); return; }
        serve();
        const nm = sideName(G.server);
        say(nm === 'You' ? 'Your serve' : nm + ' serves', 1);
      }
    }
  }

  // ── online ────────────────────────────────────────
  // L'host (giocatore di sinistra) calcola palla e punti. L'ospite è il giocatore di destra ma vede il
  // campo specchiato (si vede a sinistra): muove il suo giocatore sul suo schermo, manda la posizione
  // e decide lui i propri colpi (evento 'hit' affidabile); la palla la prevede con la stessa fisica.
  // Trasporto, numeri n, orari t, età vera, ping e sonde: multiplayer/pewplay-net.js.
  const R = v => Math.round(v * 10) / 10;
  const STC = { serve: 0, play: 1, point: 2, done: 3 };
  function startOnline(r) {
    room = r;
    mode = 'online';
    newGame();
    net = {
      host: r.isHost, againMe: false, againPeer: false,
      last: null, peer: null, target: null,
      view: { ball: { x: G.ball.x, y: G.ball.y, vx: 0, vy: 0, rot: 0 } },
      prevScore: [0, 0], serveN: -1, ended: false,
      pending: null, pendBall: null, localT: null, lastHit: 0, ballInit: false,
      waiting: false, prevState: null, resumeOver: null, rtt: 0, direct: !!r.direct,
    };
    view.flip = !net.host;
    if (net.host) r.markPlaying();
    link = window.PewPlayNet.create(r, {
      // host: palla, suo giocatore (posizione+velocità), punteggio, servizio, fine
      // ospite: suo giocatore in coordinate del mondo (posizione+velocità)
      getState: () => {
        if (!net.host) {
          const p = G.P[1];
          return { x: R(p.x), y: R(p.y), vx: R(p.vx), vy: R(p.vy), a: R(p.arms), f: p.face };
        }
        const b = G.ball, p = G.P[0];
        const moving = net.pending === null && !(G.st === 'serve' && G.t > 0);
        return {
          b: [R(b.x), R(b.y), R(b.vx), R(b.vy)],
          h: [R(p.x), R(p.y), R(p.vx), R(p.vy), R(p.arms), p.face],
          f: moving ? 1 : 0,
          g: STC[G.st] || 0,
          s: [G.score[0], G.score[1]],
          t: [G.touches[0], G.touches[1]], l: G.last, sv: G.server, v: G.serveN,
          o: state === 'over' ? (G.score[0] > G.score[1] ? 0 : 1) : -1,
        };
      },
      onState: (d, age) => { heard(); if (net.host) hostState(d, age); else guestState(d, age); },
      onEvent: (type, d, age) => {
        heard();
        if (type === 'hit' && net.host) onGuestHit(d, age);
        else if (type === 'again') { net.againPeer = true; checkRematch(); }
      },
    });
    // Sonde per tools/mp-test/lag-test.cjs (coordinate del mondo, uguali sui due schermi).
    // Niente 'meScreen': qui il comando è tastiera/pulsanti, non il puntatore.
    link.probe('ball', () => [G.ball.x, G.ball.y]);
    link.probe('p0', () => [G.P[0].x, G.P[0].y]);
    link.probe('p1', () => [G.P[1].x, G.P[1].y]);
    r.on('player-left', () => leftAlone('Your rival left the match.'));
    r.on('closed', ev => { if (ev && ev.reason !== 'left') leftAlone('The match was closed.'); });
    state = 'playing';
    hideOverlay();
  }
  function hostState(d, age) {
    if (!d || ![d.x, d.y].every(Number.isFinite)) return;
    net.peer = {
      x: clamp(d.x, NETX + 22, WW - 20), y: Math.min(GROUND, d.y),
      vx: Number.isFinite(d.vx) ? clamp(d.vx, -RUN, RUN) : 0,
      vy: Number.isFinite(d.vy) ? clamp(d.vy, -JUMP, 1200) : 0,
      a: d.a || 0, f: d.f || -1, age, at: performance.now(),
    };
  }
  // posizione dell'avversario: ultima ricevuta + velocità × età vera (tetto 100 ms),
  // con la gravità sulla y; nessuna interpolazione a costante fissa sopra
  function extrapPlayer(p, lo, hi) {
    const m = net.peer;
    const age = m.age + (performance.now() - m.at);
    const t = Math.min(age, 100) / 1000;
    p.x = clamp(link.extrapolate(m.x, m.vx, age, 100), lo, hi);
    const grav = (m.y < GROUND || m.vy < 0) ? 0.5 * GP * t * t : 0;
    p.y = clamp(m.y + m.vy * t + grav, GROUND - 220, GROUND);
    p.vx = m.vx; p.vy = m.vy; p.face = m.f;
  }
  function followRemote(p, dt) {
    if (!net.peer) return;
    extrapPlayer(p, NETX + 22, WW - 20);
    p.arms = Math.max(p.arms, net.peer.a);
    p.arms = Math.max(0, p.arms - dt * 4); p.cool -= dt;
  }
  // colpo dell'ospite (deciso da lui nel fotogramma del contatto): lo applico riportando
  // la palla avanti dell'età vera del messaggio, con la stessa fisica
  function onGuestHit(d, age) {
    if (!net || !net.host || !d || state === 'over') return;
    if (G.st !== 'play' && G.st !== 'serve') return;
    if (![d.x, d.y, d.vx, d.vy].every(Number.isFinite)) return;
    const b = G.ball;
    if (Math.hypot(b.x - d.x, b.y - d.y) > 260) return;
    const sp = Math.hypot(d.vx, d.vy), k = sp > 640 ? 640 / sp : 1;
    const q = advanceBall({ x: clamp(d.x, NETX + BR, WW - BR), y: Math.min(d.y, GROUND - BR), vx: d.vx * k, vy: d.vy * k },
      Math.min(age, 250) / 1000);
    b.x = q.x; b.y = q.y; b.vx = q.vx; b.vy = q.vy;
    net.pending = null;
    sfx.hit(Math.hypot(d.vx, d.vy));
    touched(1);
  }
  // la palla senza giocatori (gravità, pareti, rete, rimbalzo sulla sabbia): previsione dell'ospite
  function advanceInPlace(q, dt) {
    q.vy += GB * dt; q.x += q.vx * dt; q.y += q.vy * dt;
    ballWalls(q, false);
    if (q.y + BR >= GROUND) {
      q.y = GROUND - BR;
      q.vy = Math.abs(q.vy) > 40 ? -Math.abs(q.vy) * 0.35 : 0; q.vx *= 0.5;
    }
  }
  function advanceBall(p, t) {
    const q = { x: p.x, y: p.y, vx: p.vx, vy: p.vy };
    let left = t;
    while (left > 1e-4) {
      const h = Math.min(STEP, left); left -= h;
      advanceInPlace(q, h);
    }
    return q;
  }
  function guestState(s, age) {
    if (!s || !s.b || !s.h || !s.s) return;
    net.last = s;
    net.peer = {
      x: clamp(s.h[0], 20, NETX - 22), y: Math.min(GROUND, s.h[1]),
      vx: s.h[2] || 0, vy: s.h[3] || 0, a: s.h[4] || 0, f: s.h[5] || 1,
      age, at: performance.now(),
    };
    // palla dell'host portata avanti dell'età vera del messaggio, con la stessa fisica
    net.target = advanceBall({ x: s.b[0], y: s.b[1], vx: s.b[2], vy: s.b[3] }, s.f ? Math.min(age, 250) / 1000 : 0);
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
      net.localT = null;
    }
    if (s.v !== net.serveN) {
      // nuovo servizio: il mio giocatore torna al suo posto
      const fresh = net.serveN === -1 || s.s[0] + s.s[1] === 0;
      net.serveN = s.v;
      const p = G.P[1];
      p.x = s.sv === 1 ? 640 : 600; p.y = GROUND; p.vy = 0;
      net.localT = null;
      net.view.ball = { x: s.b[0], y: s.b[1], vx: 0, vy: 0, rot: 0 };
      net.ballInit = true;
      say(s.sv === 1 ? 'Your serve' : 'Rival serves', fresh ? 1.2 : 1);
    }
    if (s.o >= 0 && !net.ended) { net.ended = true; finish(s.o); }
    if (s.o < 0 && net.ended) {
      net.ended = false; net.againMe = false; net.againPeer = false;
      state = 'playing'; hideOverlay();
    }
  }
  // Ospite, a ogni passo fisso: il mio giocatore si muove subito col comando, la palla
  // gira in locale con la stessa fisica dell'host e viene corretta verso lo stato
  // portato avanti dell'età vera (net.correct ~80 ms, salto se errore > 90). Il mio
  // colpo lo decido qui e lo mando all'host come evento affidabile con n e t.
  function guestUpdate(dt) {
    const p = G.P[1];
    if (state !== 'over') movePlayer(p, dirOf(inp[1]), inp[1].j, dt);
    const s = net.last;
    if (!s) return;
    const v = net.view, b = v.ball, tgt = net.target, now = performance.now();
    if (s.f && tgt) advanceInPlace(tgt, dt);
    const oldX = b.x;
    if (!net.ballInit && tgt) { b.x = tgt.x; b.y = tgt.y; b.vx = tgt.vx; b.vy = tgt.vy; net.ballInit = true; }
    else if (!s.f && net.localT === null) {
      // servizio in attesa o punto in attesa di conferma: la palla sta dove dice l'host
      if (tgt) { b.x = tgt.x; b.y = tgt.y; b.vx = tgt.vx; b.vy = tgt.vy; }
    } else {
      advanceInPlace(b, dt);
      if (net.localT !== null) {
        // mio colpo previsto in locale: aspetto che l'host lo confermi prima di correggere
        net.localT += dt;
        const confirmed = net.localT > 0.08 && tgt && (tgt.vx * b.vx + tgt.vy * b.vy) > 0 && Math.hypot(tgt.x - b.x, tgt.y - b.y) < 60;
        if (confirmed || net.localT > 0.4) net.localT = null;
      }
      if (net.localT === null && tgt) {
        const err = Math.hypot(tgt.x - b.x, tgt.y - b.y);
        if (err > 90) { b.x = tgt.x; b.y = tgt.y; b.vx = tgt.vx; b.vy = tgt.vy; }
        else {
          link.correct(b, tgt, dt, 80, 90);
          const k = 1 - Math.exp(-dt * 1000 / 80);
          b.vx += (tgt.vx - b.vx) * k; b.vy += (tgt.vy - b.vy) * k;
        }
      }
    }
    // il mio colpo: calcolato qui, mostrato subito, mandato all'host
    if (state === 'playing' && s.f && s.g <= 1 && net.localT === null && now - net.lastHit > 150) {
      const q = bounce(b, p);
      if (q) {
        b.x = q.x; b.y = q.y; b.vx = q.vx; b.vy = q.vy;
        if (tgt) { tgt.x = q.x; tgt.y = q.y; tgt.vx = q.vx; tgt.vy = q.vy; }
        net.localT = 0;
        net.lastHit = now;
        p.arms = 1; p.cool = 0.15;
        sfx.hit(Math.hypot(q.vx, q.vy));
        link.event('hit', { x: R(q.x), y: R(q.y), vx: R(q.vx), vy: R(q.vy) });
      }
    }
    b.rot = (b.rot || 0) + (b.x - oldX) / BR;
    G.ball = b;
    // l'host (a sinistra nel mondo) estrapolato con la sua velocità
    if (net.peer) {
      const o = G.P[0];
      extrapPlayer(o, 20, NETX - 22);
      o.arms = net.peer.a;
    }
  }
  function requestRematch() {
    if (!link || !net) return;
    net.againMe = true;
    link.event('again', {});
    checkRematch();
  }
  function checkRematch() {
    if (!net || !net.host || !net.againMe || !net.againPeer) return;
    net.againMe = false; net.againPeer = false;
    newGame();
    net.pending = null; net.peer = null;
    state = 'playing';
    hideOverlay();
  }
  // ── l'avversario non risponde più ─────────────────
  const WAIT_AFTER = 4000, GIVE_UP_AFTER = 15000;
  function heard() {
    if (!net || !net.waiting) return;
    net.waiting = false;
    if (net.prevState === 'over') { if (net.resumeOver) net.resumeOver(); }
    else if (net.prevState === 'paused') { state = 'playing'; pause(); }
    else { state = 'playing'; hideOverlay(); }
  }
  function watchdog() {
    if (!link) return;
    const silent = link.silence();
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
    leaveOnline();
    state = 'over';
    mode = 'cpu';
    showActions('Match over', msg, 'Main menu', openMenu, null, null);
  }
  function leaveOnline() {
    const r = room;
    if (link) link.destroy();
    link = null; net = null; room = null; view.flip = false;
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
  // spazio in alto per scoreboard/modo/pulsanti: misurato dal DOM, mai sovrapposto al campo
  function hudTop() {
    if (state === 'menu' || !G) return SAFE.t + 76;
    const r = scoreEl.getBoundingClientRect();
    return Math.max(r.bottom, SAFE.t + 70) + 12;
  }
  // campo a tutta area sotto l'HUD: joystick flottante e JUMP sono overlay
  // semitrasparenti in basso (come Tank), non rubano spazio al campo.
  function layout() {
    const S = SAFE, portrait = H > W;
    const touch = showTouch && state !== 'menu';
    const top = hudTop(), L = S.l + EDGE, R = W - S.r - EDGE, B = H - S.b - EDGE;
    const k = Math.max(0.05, Math.min((R - L) / WW, (B - top) / FIELD_H));
    view.k = k;
    view.ox = L + (R - L - WW * k) / 2;
    // in verticale il campo sta più in alto: sotto restano joystick e JUMP
    view.oy = top + Math.max(0, (B - top - FIELD_H * k) * (portrait && touch ? 0.25 : portrait ? 0.45 : 0.5));
    view.area = [L, top, R, B];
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
    let gr = ctx.createLinearGradient(0, -160, 0, 300);
    gr.addColorStop(0, COL.sky); gr.addColorStop(1, COL.sky2);
    ctx.fillStyle = gr; ctx.fillRect(-B, -B, WW + 2 * B, B + 300);
    // sole con alone (luna pallida nel tema scuro)
    const glow = ctx.createRadialGradient(660, 78, 8, 660, 78, 86);
    glow.addColorStop(0, COL.sun); glow.addColorStop(0.38, COL.sun); glow.addColorStop(1, 'rgba(255,212,90,0)');
    ctx.globalAlpha = 0.55; ctx.fillStyle = glow; ctx.beginPath(); ctx.arc(660, 78, 86, 0, Math.PI * 2); ctx.fill(); ctx.globalAlpha = 1;
    disc(660, 78, 30, COL.sun);
    ctx.fillStyle = COL.cloud;
    for (const [x, y, sc] of [[150, 70, 1], [420, 118, 0.8], [-120, 150, 0.9], [960, 108, 1], [250, 160, 0.55]]) {
      ctx.beginPath(); ctx.ellipse(x, y, 46 * sc, 14 * sc, 0, 0, Math.PI * 2); ctx.ellipse(x + 22 * sc, y - 9 * sc, 26 * sc, 12 * sc, 0, 0, Math.PI * 2); ctx.fill();
    }
    // mare con gradiente, onde e una barchetta lontana
    gr = ctx.createLinearGradient(0, 300, 0, GROUND);
    gr.addColorStop(0, COL.sea2); gr.addColorStop(1, COL.sea);
    ctx.fillStyle = gr; ctx.fillRect(-B, 300, WW + 2 * B, GROUND - 300);
    ctx.strokeStyle = COL.foam; ctx.lineWidth = 2; ctx.globalAlpha = 0.5;
    for (let row = 0; row < 3; row++) {
      const y = 322 + row * 24, off = REDUCED ? 0 : Math.sin(time * 0.7 + row * 1.7) * 14;
      ctx.beginPath();
      for (let x = -80; x < WW + 80; x += 64) { ctx.moveTo(x + off + row * 22, y); ctx.quadraticCurveTo(x + off + row * 22 + 16, y - 5, x + off + row * 22 + 32, y); }
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
    const bx = 118 + (REDUCED ? 0 : Math.sin(time * 0.35) * 6), by = 336 + (REDUCED ? 0 : Math.sin(time * 0.9) * 2);
    ctx.fillStyle = '#ffffff'; ctx.beginPath(); ctx.moveTo(bx, by - 34); ctx.lineTo(bx, by - 4); ctx.lineTo(bx + 20, by - 4); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#e0483a'; ctx.beginPath(); ctx.moveTo(bx - 3, by - 26); ctx.lineTo(bx - 3, by - 4); ctx.lineTo(bx - 15, by - 4); ctx.closePath(); ctx.fill();
    ctx.fillStyle = COL.post; ctx.beginPath(); ctx.moveTo(bx - 18, by); ctx.lineTo(bx + 24, by); ctx.lineTo(bx + 16, by + 7); ctx.lineTo(bx - 10, by + 7); ctx.closePath(); ctx.fill();
    // schiuma sulla battigia e sabbia con gradiente e granelli
    ctx.fillStyle = COL.foam; ctx.fillRect(-B, GROUND - 24, WW + 2 * B, 6);
    gr = ctx.createLinearGradient(0, GROUND - 18, 0, GROUND + 130);
    gr.addColorStop(0, COL.sand); gr.addColorStop(1, COL.sand2);
    ctx.fillStyle = gr; ctx.fillRect(-B, GROUND - 18, WW + 2 * B, B);
    ctx.fillStyle = COL.line; ctx.globalAlpha = 0.55;
    for (let i = 0; i < 90; i++) {
      const x = ((i * 173) % 1240) - 220, y = GROUND + 8 + ((i * 61) % 86);
      ctx.fillRect(x, y, 3, 2);
    }
    ctx.globalAlpha = 1;
    // linee del campo sulla sabbia
    ctx.fillStyle = '#ffffff'; ctx.globalAlpha = 0.85;
    ctx.fillRect(20, GROUND + 2, WW - 40, 4);
    ctx.fillRect(20, GROUND + 2, 4, 16); ctx.fillRect(WW - 24, GROUND + 2, 4, 16);
    ctx.globalAlpha = 1;
  }
  function drawNet() {
    // rete vista di lato: maglie, nastro bianco, antenna rossa, palo con base
    ctx.fillStyle = COL.shade; ctx.beginPath(); ctx.ellipse(NETX, GROUND + 4, 22, 5, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = COL.post; ctx.fillRect(NETX - 3, NETTOP - 14, 6, GROUND - NETTOP + 18);
    ctx.fillRect(NETX - 13, GROUND + 1, 26, 5);
    ctx.strokeStyle = COL.mesh; ctx.lineWidth = 1.4;
    for (let x = -10; x <= 10; x += 5) { ctx.beginPath(); ctx.moveTo(NETX + x, NETTOP + 6); ctx.lineTo(NETX + x, NETTOP + 78); ctx.stroke(); }
    for (let y = NETTOP + 6; y <= NETTOP + 78; y += 9) { ctx.beginPath(); ctx.moveTo(NETX - 11, y); ctx.lineTo(NETX + 11, y); ctx.stroke(); }
    ctx.fillStyle = COL.tape; rr(NETX - 13, NETTOP - 3, 26, 9, 3); ctx.fill();
    ctx.fillStyle = '#e0483a'; ctx.fillRect(NETX - 2, NETTOP - 44, 4, 28);
    ctx.fillStyle = '#ffffff'; ctx.fillRect(NETX - 2, NETTOP - 30, 4, 7);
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
    ctx.fillStyle = '#ffffff';
    if (p.side === 0) ctx.fillRect(-14, -62, 28, 5);
    else for (let i = 0; i < 4; i++) ctx.fillRect(-13 + i * 7, -62, 4, 5);
    ctx.fillStyle = 'rgba(0,0,0,.14)'; rr(2, -76, 12, 32, 6); ctx.fill();
    const up = Math.max(p.arms, air ? 0.8 : 0.25);
    ctx.lineWidth = 7;
    for (const s of [-1, 1]) {
      const hx = s * lerp(20, 12, up), hy = lerp(-50, -104, up);
      ctx.beginPath(); ctx.moveTo(s * 11, -72); ctx.lineTo(hx, hy); ctx.stroke();
      disc(hx, hy, 4.5, c.skin);
    }
    disc(0, -88, 11, c.skin);
    ctx.fillStyle = c.hair; ctx.beginPath(); ctx.arc(0, -91, 11, Math.PI * 1.05, Math.PI * 1.95); ctx.fill();
    ctx.fillStyle = c.shirt; ctx.fillRect(-11, -96, 22, 5);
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
    syncHud();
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
      drawBall(G.ball);
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (state !== 'menu' && G) hudMsg();
  }
  // HUD nel DOM: modalità alto-sinistra, punteggio grande alto-centro,
  // ping mini basso-sinistra solo online. Niente pillole, niente chip.
  let hudCache = '';
  function syncHud() {
    const inGame = state !== 'menu' && !!G;
    hudMode.classList.toggle('hidden', !inGame);
    scoreEl.classList.toggle('hidden', !inGame);
    btnPause.classList.toggle('hidden', !inGame);
    const showTc = inGame && showTouch;
    touchEl.classList.toggle('hidden', !showTc);
    touchEl.classList.toggle('duo', mode === 'duo');
    touchEl.classList.toggle('solo', mode !== 'duo');
    if (showTc) for (const set of tcSets) if (set.pointerId === null) restStick(set);
    const ping = inGame && mode === 'online' && net && net.rtt;
    pingEl.classList.toggle('hidden', !ping);
    if (ping) {
      const ms = Math.round(net.rtt);
      pingMs.textContent = ms + ' ms';
      pingEl.className = ms <= 100 ? '' : ms <= 200 ? 'warn' : 'bad';
    }
    if (!inGame) { hudCache = ''; return; }
    const left = view.flip ? 1 : 0, right = 1 - left;
    const modeName = mode === 'cpu' ? 'vs Computer' : mode === 'duo' ? '2 Players' : 'Online';
    const modeSub = mode === 'cpu' ? LEVELS[level].label + ' · first to 11, win by 2'
      : mode === 'duo' ? 'Blue vs Red · first to 11, win by 2' : 'First to 11, win by 2';
    const key = [modeName, modeSub, sideName(left), sideName(right), G.score[left], G.score[right],
      G.server, G.st, G.last, G.touches[0], G.touches[1]].join('|');
    if (key === hudCache) return;
    hudCache = key;
    hudModeName.textContent = modeName;
    hudModeSub.textContent = modeSub;
    sbNameL.textContent = sideName(left);
    sbNameR.textContent = sideName(right);
    sbScoreL.textContent = G.score[left];
    sbScoreR.textContent = G.score[right];
    sbServe.textContent = G.st === 'serve' ? '● serve: ' + sideName(G.server) : '';
    for (let i = 0; i < 3; i++) {
      sbTouchL[i].className = G.last === left && i < G.touches[left] ? 'on' : '';
      sbTouchR[i].className = G.last === right && i < G.touches[right] ? 'on' : '';
    }
  }
  function hudMsg() {
    if (!(G.msgT > 0 && G.msg)) return;
    ctx.globalAlpha = clamp(G.msgT * 2, 0, 1);
    ctx.font = '800 21px system-ui, sans-serif';
    const cx = view.ox + WW * view.k / 2;
    const mw = ctx.measureText(G.msg).width + 44, my = view.oy + 132 * view.k;
    rr(cx - mw / 2, my - 21, mw, 42, 9);
    ctx.fillStyle = COL.panel; ctx.fill();
    ctx.strokeStyle = COL.border; ctx.lineWidth = 1; ctx.stroke();
    ctx.fillStyle = COL.text; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(G.msg, cx, my + 1);
    ctx.globalAlpha = 1;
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
    keys = {}; resetTouch();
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
        requestRematch();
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
    keys = {}; resetTouch();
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
  // joystick flottante: nasce dove appoggia il dito nella zona del giocatore,
  // trascinare sinistra/destra muove con velocità proporzionale, rilascio ferma.
  // JUMP è un pulsante tondo separato: multitouch joystick+JUMP insieme.
  function plOfSet(set) { return mode === 'duo' ? tcSets.indexOf(set) : mySide(); }
  for (const set of tcSets) {
    set.zone.addEventListener('pointerdown', e => {
      audio();
      if (e.pointerType !== 'mouse' && !showTouch) showTouch = true;
      if (state !== 'playing' || set.pointerId !== null) return;
      e.preventDefault();
      try { set.zone.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
      set.pointerId = e.pointerId;
      const R = 48;
      set.cx = clamp(e.clientX, R + 6, W - R - 6);
      set.cy = clamp(e.clientY, R + 6, H - R - 6);
      set.stick.style.left = set.cx + 'px'; set.stick.style.top = set.cy + 'px';
      set.stick.classList.add('active');
      set.knob.style.transform = 'translate(-50%,-50%)';
    });
    set.zone.addEventListener('pointermove', e => {
      if (e.pointerId !== set.pointerId) return;
      const dx = clamp(e.clientX - set.cx, -34, 34);
      set.knob.style.transform = 'translate(calc(-50% + ' + dx + 'px),-50%)';
      const a = dx / 34;
      touchState[plOfSet(set)].axis = Math.abs(a) < 0.12 ? 0 : a;
    });
    const endStick = e => {
      if (e.pointerId !== set.pointerId) return;
      set.pointerId = null;
      touchState[plOfSet(set)].axis = 0;
      set.stick.classList.remove('active');
      restStick(set);
    };
    set.zone.addEventListener('pointerup', endStick);
    set.zone.addEventListener('pointercancel', endStick);
    const jumpOn = e => {
      audio();
      if (e.pointerType !== 'mouse' && !showTouch) showTouch = true;
      if (state !== 'playing') return;
      e.preventDefault();
      try { set.jumpBtn.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
      touchState[plOfSet(set)].jump = true;
      set.jumpBtn.classList.add('on');
    };
    const jumpOff = () => { touchState[plOfSet(set)].jump = false; set.jumpBtn.classList.remove('on'); };
    set.jumpBtn.addEventListener('pointerdown', jumpOn);
    set.jumpBtn.addEventListener('pointerup', jumpOff);
    set.jumpBtn.addEventListener('pointercancel', jumpOff);
    set.jumpBtn.addEventListener('contextmenu', e => e.preventDefault());
  }
  canvas.addEventListener('pointerdown', e => {
    audio();
    if (e.pointerType !== 'mouse' && !showTouch) showTouch = true;
  });
  canvas.addEventListener('contextmenu', e => e.preventDefault());

  const GAME_KEYS = ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Space', 'KeyA', 'KeyD', 'KeyW', 'Enter'];
  document.addEventListener('keydown', e => {
    if (document.querySelector('.ppl')) return; // lobby online aperta
    const onButton = e.target && e.target.tagName === 'BUTTON';
    if ((e.code === 'Escape' || e.code === 'KeyP') && !e.repeat) {
      if (e.code === 'Escape' && fsElement()) return; // Esc esce dal fullscreen, niente pausa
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
  // ── fullscreen: pulsante rosso dentro il gioco, anche in menu ──
  // Safari iPhone non ha il fullscreen degli elementi: pulsante nascosto.
  // Se la richiesta viene rifiutata (iframe senza allowfullscreen) si nasconde.
  function fsElement() { return document.fullscreenElement || document.webkitFullscreenElement || null; }
  function fsSupported() {
    const el = document.documentElement;
    return !!((document.fullscreenEnabled || document.webkitFullscreenEnabled) &&
              (el.requestFullscreen || el.webkitRequestFullscreen));
  }
  function syncFs() { btnFs.setAttribute('aria-label', fsElement() ? 'Exit fullscreen' : 'Enter fullscreen'); }
  if (!fsSupported()) btnFs.classList.add('hidden');
  document.addEventListener('fullscreenchange', syncFs);
  document.addEventListener('webkitfullscreenchange', syncFs);
  press(btnFs, () => {
    try {
      let pr;
      if (fsElement()) pr = document.exitFullscreen ? document.exitFullscreen() : document.webkitExitFullscreen();
      else {
        const el = document.documentElement;
        pr = el.requestFullscreen ? el.requestFullscreen() : el.webkitRequestFullscreen();
      }
      if (pr && pr.catch) pr.catch(() => btnFs.classList.add('hidden'));
    } catch (err) { btnFs.classList.add('hidden'); }
  });
  press(btnPause, () => { if (state === 'playing') pause(); else if (state === 'paused') resume(); });
  press(btnSound, () => setSound(!soundOn));
  for (const b of [btnPause, btnSound, btnFs]) b.addEventListener('pointerdown', e => e.stopPropagation());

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
