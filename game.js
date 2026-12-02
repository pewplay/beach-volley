// ================================================================
//  BEACH VOLLEY — PewPlay
//  @bg #7ac8f0
//  @accent #f2b632
//  @files art.js
//  Pallavolo sulla spiaggia, uno contro uno con la CPU, vista di lato.
//  Ti sposti e salti: la palla rimbalza sulle braccia alzate con una
//  fisica vera. Al massimo tre tocchi per parte, punto a ogni azione.
// ================================================================
(function () {
  'use strict';
  const { clamp, sfx, store, lerp, rand } = PP;
  const A = PP.art;
  const GAME_ID = 'beach-volley';
  const WW = 800, WH = 450, GROUND = 400, NETX = 400, NETTOP = 230, BR = 17, PR = 34;
  const GB = 620, GP = 1700, JUMP = 680, RUN = 310;
  const TARGETS = [7, 11, 15];
  const LEVELS = [{ label: 'Easy', speed: 0.72, err: 50, react: 0.25 }, { label: 'Normal', speed: 0.88, err: 22, react: 0.12 }, { label: 'Hard', speed: 1, err: 8, react: 0.04 }];

  let target = 1, level = 1, frozen = false, auto = false;
  let G = null, geo = {};

  function newGame() {
    G = { score: [0, 0], server: 0, P: [mkP(200, 0), mkP(600, 1)], ball: null, touches: [0, 0], last: -1, state: 'serve', t: 0.8, msg: 'Your serve', msgT: 1.2, rally: 0, longest: 0, over: false, input: { l: false, r: false, j: false }, sand: [] };
    serve();
  }
  function mkP(x, side) { return { x, y: GROUND, vx: 0, vy: 0, side, arms: 0, face: side ? -1 : 1, think: 0, tx: x }; }
  function prep() { newGame(); }
  function start() { prep(); store.set('played', store.get('played', 0) + 1); }
  function serve() {
    const s = G.server, p = G.P[s];
    p.x = s ? 640 : 160; G.P[1 - s].x = s ? 200 : 600;
    G.ball = { x: p.x + (s ? -8 : 8), y: 120, vx: 0, vy: 0, spin: 0, rot: 0 };
    G.touches = [0, 0]; G.last = -1; G.state = 'serve'; G.t = 0.9; G.rally = 0; G.trail = [];
  }
  function say(t, c = '#fff', d = 1.4) { G.msg = t; G.msgT = d; G.msgCol = c; }
  function point(w, why) {
    if (G.state !== 'play' && G.state !== 'serve') return;
    G.score[w]++; G.server = w; G.state = 'point'; G.t = 1.6; G.longest = Math.max(G.longest, G.rally);
    say(why || (w === 0 ? 'Point!' : 'CPU scores'), w === 0 ? '#fff3a0' : '#ffd0c0');
    w === 0 ? sfx.tone(880, 0.12, 'triangle', 0.1) : sfx.tone(260, 0.2, 'sawtooth', 0.06);
    const T = TARGETS[target];
    if (G.score[w] >= T && G.score[w] - G.score[1 - w] >= 2) { G.over = true; G.t = 1.4; }
  }
  function finish() {
    const won = G.score[0] > G.score[1];
    if (won) store.set('wins', store.get('wins', 0) + 1);
    const lr = store.get('rally', 0); if (G.longest > lr) store.set('rally', G.longest);
    won ? sfx.win() : sfx.lose(); PP.game.overDelay = 300;
    PP.result({ title: won ? 'You win the match!' : 'The CPU takes the match', score: `${G.score[0]}–${G.score[1]}`, label: 'points', record: false, stats: [{ label: 'Longest rally', value: `${G.longest} hits` }, { label: 'Opponent', value: LEVELS[level].label }] });
  }

  // ── FISICA ──────────────────────────────────────
  function movePlayer(p, dir, jump, dt, speedK = 1) {
    p.vx = dir * RUN * speedK;
    if (jump && p.y >= GROUND) { p.vy = -JUMP; sfx.noise(0.06, 0.03, 900); kick(p.x); }
    p.vy += GP * dt; p.x += p.vx * dt; p.y += p.vy * dt;
    if (p.y >= GROUND) { if (p.vy > 300) kick(p.x); p.y = GROUND; p.vy = 0; }
    const lo = p.side ? NETX + 22 : 20, hi = p.side ? WW - 20 : NETX - 22; p.x = clamp(p.x, lo, hi);
    if (dir) p.face = dir;
    p.arms = Math.max(0, p.arms - dt * 4);
  }
  function kick(x) { for (let k = 0; k < 6; k++) G.sand.push({ x: x + rand(-14, 14), y: GROUND, vx: rand(-60, 60), vy: rand(-160, -60), t: 0.5 }); }
  function ballStep(dt) {
    const b = G.ball;
    b.vy += GB * dt; b.x += b.vx * dt; b.y += b.vy * dt; b.rot += b.vx * dt / BR;
    // pareti laterali e soffitto alto
    if (b.x < BR) { b.x = BR; b.vx = Math.abs(b.vx) * 0.8; } if (b.x > WW - BR) { b.x = WW - BR; b.vx = -Math.abs(b.vx) * 0.8; }
    // rete: palo verticale con il nastro in cima
    if (b.y + BR > NETTOP && Math.abs(b.x - NETX) < BR + 4) {
      if (b.y < NETTOP + 6 && b.vy > 0) { b.vy = -Math.abs(b.vy) * 0.6; b.y = NETTOP - BR; b.vx *= 0.8; }
      else { b.x = NETX + Math.sign(b.x - NETX || 1) * (BR + 4); b.vx = -b.vx * 0.6; }
      sfx.noise(0.1, 0.04, 400);
    }
    // giocatori: cerchio sopra la testa (braccia alzate)
    for (const p of G.P) {
      const cx = p.x, cy = p.y - 76, dx = b.x - cx, dy = b.y - cy, d = Math.hypot(dx, dy);
      if (d < BR + PR && (G.hitCool || 0) <= 0) {
        const nx = dx / d, ny = dy / d, rv = (b.vx - p.vx) * nx + (b.vy - p.vy) * ny;
        if (rv < 0) {
          // rimbalzo con un minimo di spinta verso l'alto e verso la rete
          b.x = cx + nx * (BR + PR); b.y = cy + ny * (BR + PR);
          b.vx -= 1.9 * rv * nx; b.vy -= 1.9 * rv * ny; b.vx += p.vx * 0.35; b.vy += Math.min(0, p.vy) * 0.3;
          b.vy = Math.min(b.vy, -400); const toward = p.side ? -1 : 1; if (b.vx * toward < 60) b.vx += toward * 90;
          const sp = Math.hypot(b.vx, b.vy); if (sp > 640) { b.vx *= 640 / sp; b.vy *= 640 / sp; }
          p.arms = 1; G.hitCool = 0.12; G.rally++;
          if (G.last === p.side) G.touches[p.side]++; else { G.touches[p.side] = 1; G.touches[1 - p.side] = 0; }
          G.last = p.side; sfx.tone(320 + Math.min(400, sp * 0.3), 0.06, 'triangle', 0.12); sfx.noise(0.04, 0.08, 1600);
          if (G.state === 'serve') G.state = 'play';
          if (G.touches[p.side] > 3) point(1 - p.side, p.side === 0 ? 'Four touches!' : 'CPU touched it four times');
        }
      }
    }
    G.hitCool = (G.hitCool || 0) - dt;
    if (b.y + BR >= GROUND) { b.y = GROUND - BR; kick(b.x); sfx.noise(0.15, 0.08, 300); point(b.x < NETX ? 1 : 0); b.vy = -b.vy * 0.35; b.vx *= 0.5; }
  }
  // traiettoria prevista: dove la palla scende all'altezza utile
  function predict(side) {
    const b = { ...G.ball }; let t = 0;
    for (let k = 0; k < 300; k++) {
      const dt = 1 / 60; b.vy += GB * dt; b.x += b.vx * dt; b.y += b.vy * dt; t += dt;
      if (b.x < BR) { b.x = BR; b.vx = -b.vx * 0.8; } if (b.x > WW - BR) { b.x = WW - BR; b.vx = -b.vx * 0.8; }
      if (b.vy > 0 && b.y > GROUND - 120) return { x: b.x, t };
    }
    return { x: b.x, t };
  }
  function ai(p, dt) {
    const L = LEVELS[auto && p.side === 0 ? 2 : level]; p.think -= dt;
    const b = G.ball, mine = p.side ? b.x > NETX : b.x < NETX;
    if (p.think <= 0) {
      p.think = L.react;
      const pr = predict(p.side), onMySide = p.side ? pr.x > NETX : pr.x < NETX;
      // si mette leggermente dietro la palla per spingerla verso la rete
      const behind = p.side ? 22 : -22;
      p.tx = onMySide ? pr.x + behind + rand(-L.err, L.err) * 0.5 : (p.side ? 600 : 200);
      if (G.touches[p.side] >= 2) p.tx = pr.x + behind * 1.6;
    }
    const dx = p.tx - p.x, dir = Math.abs(dx) < 6 ? 0 : Math.sign(dx);
    const jump = mine && b.y < GROUND - 140 && b.y > GROUND - 260 && Math.abs(b.x - p.x) < 50 && b.vy > -50;
    movePlayer(p, dir, jump, dt, L.speed);
  }

  function update(dt) {
    if (!G) return;
    G.msgT -= dt;
    for (const s of G.sand) { s.t -= dt; s.x += s.vx * dt; s.y += s.vy * dt; s.vy += 900 * dt; } G.sand = G.sand.filter(s => s.t > 0);
    if (frozen) return;
    dt = Math.min(dt, 1 / 30);
    const steps = 3, h = dt / steps;
    for (let k = 0; k < steps; k++) {
      if (auto) ai(G.P[0], h); else movePlayer(G.P[0], (G.input.r ? 1 : 0) - (G.input.l ? 1 : 0), G.input.j, h);
      ai(G.P[1], h);
      if (G.state === 'serve') { G.t -= h; if (G.t <= 0) ballStep(h); }
      else if (G.state === 'play') ballStep(h);
      else if (G.state === 'point') { G.t -= h; ballStep(h); if (G.t <= 0) { if (G.over) { G.state = 'done'; finish(); return; } serve(); say(G.server === 0 ? 'Your serve' : 'CPU serves', '#fff', 1); } }
    }
    G.trail.push([G.ball.x, G.ball.y]); if (G.trail.length > 8) G.trail.shift();
  }

  // ── DISEGNO ─────────────────────────────────────
  function layout() {
    const W = PP.W, H = PP.H, k = Math.min(W / WW, (H - 10) / WH * (H > W ? 0.7 : 1));
    geo = { W, H, k, ox: (W - WW * k) / 2, oy: H > W ? H * 0.12 : H - WH * k - 4 };
  }
  const T = (x, y) => ({ x: geo.ox + x * geo.k, y: geo.oy + y * geo.k });
  function scene(ctx, W, H) {
    A.drawSprite(ctx, `bvbg${Math.round(geo.k * 100)}`, 0, 0, W, H, (c, w, h) => {
      const g = T(0, GROUND).y, sea = T(0, 300).y;
      const sky = c.createLinearGradient(0, 0, 0, sea); sky.addColorStop(0, '#3a90d8'); sky.addColorStop(1, '#bfe6f8'); c.fillStyle = sky; c.fillRect(0, 0, w, h);
      c.fillStyle = '#fff8d0'; c.beginPath(); c.arc(w * 0.82, sea * 0.25, 34 * geo.k, 0, 7); c.fill(); A.glow(c, w * 0.82, sea * 0.25, 120 * geo.k, '#fff3b0', 0.5);
      const r = A.rng(4); for (let i = 0; i < 5; i++) { const x = r() * w, y = sea * (0.15 + r() * 0.4); c.fillStyle = 'rgba(255,255,255,.85)'; for (let k = 0; k < 5; k++) { c.beginPath(); c.ellipse(x + k * 26 * geo.k, y + Math.sin(k) * 5, 30 * geo.k, 12 * geo.k, 0, 0, 7); c.fill(); } }
      // isola lontana
      c.fillStyle = '#6a9ab0'; c.beginPath(); c.ellipse(w * 0.2, sea, w * 0.12, 26 * geo.k, 0, Math.PI, 0); c.fill();
      const sg = c.createLinearGradient(0, sea, 0, g); sg.addColorStop(0, '#2a88c0'); sg.addColorStop(1, '#5ac8d8'); c.fillStyle = sg; c.fillRect(0, sea, w, g - sea);
      for (let i = 0; i < 120; i++) { c.fillStyle = 'rgba(255,255,255,.45)'; const y = sea + r() * (g - sea); c.fillRect(r() * w, y, 10 + r() * 30 * (y - sea) / (g - sea + 1), 1.5); }
      // battigia e sabbia
      c.fillStyle = 'rgba(255,255,255,.7)'; c.beginPath(); c.moveTo(0, g - 18 * geo.k); for (let x = 0; x <= w; x += 10) c.lineTo(x, g - 18 * geo.k + Math.sin(x * 0.03) * 4); c.lineTo(w, g - 10 * geo.k); c.lineTo(0, g - 10 * geo.k); c.fill();
      const sd = c.createLinearGradient(0, g - 14 * geo.k, 0, h); sd.addColorStop(0, '#f2d8a0'); sd.addColorStop(1, '#d8b070'); c.fillStyle = sd; c.fillRect(0, g - 14 * geo.k, w, h);
      c.fillStyle = A.pat(c, 'sand', { color: '#e8c88a', scale: 0.5 }); c.globalAlpha = 0.7; c.fillRect(0, g - 14 * geo.k, w, h); c.globalAlpha = 1;
      // palma
      const px = T(40, 0).x, pb = g + 10;
      c.strokeStyle = '#8a6038'; c.lineWidth = 12 * geo.k; c.lineCap = 'round'; c.beginPath(); c.moveTo(px, pb); c.quadraticCurveTo(px + 30 * geo.k, pb - 160 * geo.k, px + 70 * geo.k, pb - 260 * geo.k); c.stroke();
      c.fillStyle = '#2a8a4a'; for (let i = 0; i < 7; i++) { c.save(); c.translate(px + 70 * geo.k, pb - 260 * geo.k); c.rotate(-2.6 + i * 0.75); c.beginPath(); c.ellipse(55 * geo.k, 0, 60 * geo.k, 12 * geo.k, 0.3, 0, 7); c.fill(); c.restore(); }
      // linee del campo
      c.strokeStyle = 'rgba(40,90,200,.7)'; c.lineWidth = 3 * geo.k; c.beginPath(); c.moveTo(T(20, GROUND).x, T(0, GROUND + 2).y); c.lineTo(T(WW - 20, GROUND).x, T(0, GROUND + 2).y); c.stroke();
    });
  }
  function net(ctx) {
    const a = T(NETX, NETTOP), b = T(NETX, GROUND), k = geo.k;
    ctx.fillStyle = '#5a5a62'; ctx.fillRect(a.x - 3 * k, a.y - 20 * k, 6 * k, b.y - a.y + 24 * k);
    ctx.strokeStyle = 'rgba(30,30,30,.55)'; ctx.lineWidth = 1;
    for (let y = a.y + 6 * k; y < a.y + 70 * k; y += 7 * k) { ctx.beginPath(); ctx.moveTo(a.x - 3 * k, y); ctx.lineTo(a.x + 3 * k, y); ctx.stroke(); }
    ctx.fillStyle = '#f2f2f2'; ctx.fillRect(a.x - 5 * k, a.y - 2 * k, 10 * k, 8 * k);
    ctx.fillStyle = '#e0383a'; ctx.fillRect(a.x - 2 * k, a.y - 40 * k, 4 * k, 38 * k);
  }
  function athlete(ctx, p, col, skin) {
    const k = geo.k, q = T(p.x, p.y), air = p.y < GROUND - 1, f = p.face;
    A.shadow(ctx, q.x, T(0, GROUND).y + 2, Math.max(4, 26 * k * (1 - (GROUND - p.y) / 400)), 6 * k, 0.35);
    ctx.save(); ctx.translate(q.x, q.y); ctx.scale(k, k);
    const run = air ? 0 : Math.sin(PP.time * 18) * (Math.abs(p.vx) > 10 ? 1 : 0);
    // gambe
    ctx.strokeStyle = skin; ctx.lineWidth = 9; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(-6, -38); ctx.lineTo(-8 + run * 8, air ? -14 : 0); ctx.moveTo(6, -38); ctx.lineTo(8 - run * 8, air ? -18 : 0); ctx.stroke();
    // pantaloncini e maglia
    ctx.fillStyle = A.shade(col, -0.3); ctx.beginPath(); ctx.roundRect(-13, -46, 26, 14, 4); ctx.fill();
    const g = ctx.createLinearGradient(-14, 0, 14, 0); g.addColorStop(0, A.shade(col, -0.15)); g.addColorStop(0.5, A.shade(col, 0.2)); g.addColorStop(1, A.shade(col, -0.25));
    ctx.fillStyle = g; ctx.beginPath(); ctx.roundRect(-14, -76, 28, 32, 8); ctx.fill();
    ctx.fillStyle = '#fff'; ctx.font = '900 12px sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(p.side ? '2' : '7', 0, -60);
    // braccia: in alto durante il colpo e il salto
    const up = Math.max(p.arms, air ? 0.8 : 0.25);
    ctx.strokeStyle = skin; ctx.lineWidth = 7;
    for (const s of [-1, 1]) { ctx.beginPath(); ctx.moveTo(s * 11, -72); ctx.lineTo(s * lerp(20, 12, up), lerp(-50, -104, up)); ctx.stroke(); }
    // testa
    ctx.fillStyle = skin; ctx.beginPath(); ctx.arc(0, -88, 11, 0, 7); ctx.fill();
    ctx.fillStyle = p.side ? '#2a1a10' : '#e8c060'; ctx.beginPath(); ctx.arc(0, -91, 11, Math.PI * 1.05, Math.PI * 1.95); ctx.fill();
    ctx.fillStyle = '#1a1a1a'; ctx.fillRect(f * 2 - 6, -90, 12, 3);
    ctx.restore();
  }
  function ballDraw(ctx) {
    const b = G.ball, q = T(b.x, b.y), r = BR * geo.k;
    G.trail.forEach(([x, y], i) => { const t = T(x, y); ctx.fillStyle = `rgba(255,255,255,${i / 30})`; ctx.beginPath(); ctx.arc(t.x, t.y, r * 0.8, 0, 7); ctx.fill(); });
    A.shadow(ctx, q.x, T(0, GROUND).y + 2, Math.max(2, r * (1 - Math.max(0, GROUND - b.y) / 600)), r * 0.3, 0.3);
    ctx.save(); ctx.translate(q.x, q.y); ctx.rotate(b.rot);
    ctx.fillStyle = '#f8f4e8'; ctx.beginPath(); ctx.arc(0, 0, r, 0, 7); ctx.fill();
    ctx.save(); ctx.beginPath(); ctx.arc(0, 0, r, 0, 7); ctx.clip();
    for (const [col, a] of [['#f2b632', 0], ['#2a6ad8', 2.1], ['#f2b632', 4.2]]) { ctx.fillStyle = col; ctx.beginPath(); ctx.ellipse(Math.cos(a) * r * 0.55, Math.sin(a) * r * 0.55, r * 0.75, r * 0.28, a + 1.3, 0, 7); ctx.fill(); }
    ctx.restore(); ctx.restore();
    const hl = ctx.createRadialGradient(q.x - r * 0.35, q.y - r * 0.4, 0, q.x, q.y, r); hl.addColorStop(0, 'rgba(255,255,255,.6)'); hl.addColorStop(0.5, 'rgba(255,255,255,0)'); hl.addColorStop(1, 'rgba(0,0,0,.25)'); ctx.fillStyle = hl; ctx.beginPath(); ctx.arc(q.x, q.y, r, 0, 7); ctx.fill();
    if (b.y < -BR) { const t = T(b.x, 8); ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.moveTo(t.x, t.y); ctx.lineTo(t.x - 6, t.y + 10); ctx.lineTo(t.x + 6, t.y + 10); ctx.fill(); }
  }
  function draw(ctx, W, H) {
    if (!G) prep();
    layout(); scene(ctx, W, H); net(ctx);
    athlete(ctx, G.P[1], '#e0383a', '#a8683a'); athlete(ctx, G.P[0], '#2a6ad8', '#e8b48a');
    for (const s of G.sand) { const q = T(s.x, s.y); ctx.fillStyle = `rgba(200,160,100,${s.t * 2})`; ctx.fillRect(q.x, q.y, 3, 3); }
    ballDraw(ctx);
    // tabellone
    A.panel(ctx, W / 2 - 90, 10, 180, 46, 12, '#1a2a4a', { depth: 3 });
    PP.text(`${G.score[0]}`, W / 2 - 50, 33, 26, '#7ab8ff', 'center', 900); PP.text(`${G.score[1]}`, W / 2 + 50, 33, 26, '#ff8a7a', 'center', 900); PP.text(`to ${TARGETS[target]}`, W / 2, 33, 11, 'rgba(255,255,255,.6)', 'center', 800);
    if (G.state === 'play' && G.last >= 0) PP.text(`${'●'.repeat(G.touches[G.last])}${'○'.repeat(Math.max(0, 3 - G.touches[G.last]))}`, T(G.last ? 600 : 200, 0).x, 72, 14, '#fff', 'center', 900);
    if (G.msgT > 0) { ctx.globalAlpha = clamp(G.msgT * 2, 0, 1); PP.text(G.msg, W / 2 + 2, H * 0.3 + 2, 32, 'rgba(0,0,0,.35)', 'center', 900); PP.text(G.msg, W / 2, H * 0.3, 32, G.msgCol, 'center', 900); ctx.globalAlpha = 1; }
    // comandi touch
    if (!auto) {
      const bs = Math.min(84, W * 0.16), y = H - bs - 14;
      G.btn = { l: { x: 14, y, w: bs, h: bs }, r: { x: 24 + bs, y, w: bs, h: bs }, j: { x: W - bs - 14, y, w: bs, h: bs } };
      for (const [k2, lab] of [['l', '◀'], ['r', '▶'], ['j', '▲']]) { const b = G.btn[k2], on = G.input[k2]; ctx.fillStyle = on ? 'rgba(255,255,255,.55)' : 'rgba(255,255,255,.25)'; ctx.beginPath(); ctx.roundRect(b.x, b.y, b.w, b.h, 18); ctx.fill(); ctx.strokeStyle = 'rgba(255,255,255,.6)'; ctx.lineWidth = 2; ctx.stroke(); PP.text(lab, b.x + b.w / 2, b.y + b.h / 2, bs * 0.4, '#1a2a4a', 'center', 900); }
    }
  }

  // ── INPUT ───────────────────────────────────────
  const held = new Map();
  function refresh() { G.input.l = G.input.r = G.input.j = false; for (const p of held.values()) for (const k of ['l', 'r', 'j']) if (A.hit(p, G.btn[k])) G.input[k] = true; if (G.keys) for (const k of ['l', 'r', 'j']) if (G.keys[k]) G.input[k] = true; }
  function pointerDown(p) { if (!G || auto || !G.btn) return; held.set(p.id, p); refresh(); }
  function pointerMove(p) { if (held.has(p.id)) { held.set(p.id, p); refresh(); } }
  function pointerUp(p) { held.delete(p.id); if (G) refresh(); }
  const KM = { ArrowLeft: 'l', KeyA: 'l', ArrowRight: 'r', KeyD: 'r', ArrowUp: 'j', KeyW: 'j', Space: 'j' };
  function keyDown(code) { if (!G || !KM[code]) return; G.keys = G.keys || {}; G.keys[KM[code]] = true; refresh(); }
  function keyUp(code) { if (!G || !KM[code]) return; G.keys = G.keys || {}; G.keys[KM[code]] = false; refresh(); }

  function demo(n) {
    start(); auto = true; frozen = false; G.score = [[0, 0], [4, 3], [8, 9], [10, 7]][n];
    for (let k = 0; k < [0, 140, 260, 200][n]; k++) update(1 / 60);
    G.msgT = 0; frozen = true;
  }
  function icon(c, S) {
    const sky = c.createLinearGradient(0, 0, 0, S); sky.addColorStop(0, '#3a90d8'); sky.addColorStop(0.65, '#bfe6f8'); sky.addColorStop(0.66, '#f2d8a0'); sky.addColorStop(1, '#d8b070'); c.fillStyle = sky; c.fillRect(0, 0, S, S);
    c.fillStyle = '#5a5a62'; c.fillRect(S * 0.48, S * 0.35, S * 0.04, S * 0.4); c.fillStyle = '#fff'; c.fillRect(S * 0.46, S * 0.35, S * 0.08, S * 0.03);
    const g2 = geo, G2 = G; geo = { k: S / 300, ox: 0, oy: 0 }; G = { ball: { x: 100, y: 90, rot: 0.5 }, trail: [] }; ballDraw(c); geo = g2; G = G2;
  }

  PP.run({
    id: GAME_ID,
    title: 'Beach Volley',
    intro: 'One on one beach volleyball under the summer sun.\nMove and jump to bump the ball over the net, three touches at most, and never let it hit the sand.',
    stats: () => [{ label: 'Wins', value: store.get('wins', 0), hi: true }, { label: 'Longest rally', value: store.get('rally', 0) }],
    choices: () => [
      { label: 'Match', style: 'cards', value: target, onChange: i => { target = i; PP.showMain(); }, options: [{ label: 'To 7', desc: 'A quick game' }, { label: 'To 11', desc: 'A standard game' }, { label: 'To 15', desc: 'A full beach set' }] },
      { label: 'Opponent', options: LEVELS.map(l => l.label), value: level, onChange: i => { level = i; PP.showMain(); }, descs: ['Slow on its feet', 'A solid player', 'Reads every ball'] },
    ],
    playLabel: 'Serve',
    pauseText: () => `${G.score[0]}–${G.score[1]}`,
    init() { target = store.get('target', 1); level = store.get('level', 1); },
    start() { auto = false; frozen = false; store.set('target', target); store.set('level', level); start(); },
    update, draw, pointerDown, pointerMove, pointerUp, keyDown, keyUp, demo, icon,
  });
})();
