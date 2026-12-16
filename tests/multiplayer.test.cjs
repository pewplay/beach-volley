// Automated multiplayer test (two simulated remote users, relay path).
// Run: node tests/multiplayer.test.cjs [--delay ms] [--jitter ms] [--duplicate 0..1] [--seed n]
// See tests/README.md.
// beach-volley online relay, finto Firebase semantica RTDB vera, diretto off.
// Due match completi (primo a 11, scarto 2) + rivincita doppio consenso (ospite
// accetta per primo) giocata fino in fondo. Match 1: ospite insegue la palla
// (colpi 'hit' ospite in relay), host parcheggiato a rete. Match 2: ruoli invertiti.
const { chromium } = require('playwright');
const fs = require('fs'), path = require('path'), http = require('http');
const root = path.join(__dirname, '..');
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.json': 'application/json' };
const server = http.createServer((req, res) => {
  let p = decodeURIComponent(req.url.split('?')[0]); if (p === '/') p = '/index.html';
  fs.readFile(path.join(root, p), (e, d) => { if (e) { res.writeHead(404); res.end(); } else { res.writeHead(200, { 'Content-Type': types[path.extname(p)] || 'text/plain' }); res.end(d); } });
});
const sleep = ms => new Promise(r => setTimeout(r, ms));
const logs = [];
let errCount = 0;
function logErr(s) { errCount++; if (logs.length < 25) logs.push(s); }
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

(async () => {
  await new Promise(r => server.listen(0, r));
  const url = 'http://127.0.0.1:' + server.address().port + '/index.html';
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1000, height: 700 }, reducedMotion: 'reduce' });
  const fake = fs.readFileSync(path.join(__dirname, 'fake-firebase.js'), 'utf8');
  await ctx.addInitScript(() => {
    delete window.RTCPeerConnection;
    try { localStorage.setItem('beach-volley:sound', 'false'); } catch (e) {}
  });
  const __arg=(n,d)=>{const i=process.argv.indexOf('--'+n);return i>=0?+process.argv[i+1]:d;};
  await ctx.addInitScript(o=>{window.__FAKE_FB__=o;},{delay:__arg('delay',0),jitter:__arg('jitter',0),duplicate:__arg('duplicate',0),seed:__arg('seed',12345)});
  await ctx.route('https://www.gstatic.com/firebasejs/**', r => r.fulfill({ status: 200, contentType: 'text/javascript', headers: { 'Access-Control-Allow-Origin': '*' }, body: fake }));
  async function mkPage(name) {
    const p = await ctx.newPage();
    p.on('console', m => { if ((m.type() === 'error' || m.type() === 'warning') && !/AudioContext/.test(m.text())) logErr(name + ' console.' + m.type() + ': ' + m.text()); });
    p.on('pageerror', e => logErr(name + ' PAGEERROR: ' + e.message + (e.stack ? ' | ' + e.stack.split('\n').slice(0, 3).join(' ') : '')));
    await p.goto(url);
    return p;
  }
  const host = await mkPage('HOST'), guest = await mkPage('GUEST');
  await sleep(500);
  await host.click('#btn-online');
  await host.waitForSelector('.ppl-btn.primary', { timeout: 20000 });
  await host.click('.ppl-btn.primary');
  await host.waitForSelector('.ppl-code', { timeout: 30000 });
  const code = (await host.$eval('.ppl-code', e => e.textContent)).trim();
  console.log('CODE', code);
  await guest.click('#btn-online');
  await guest.waitForSelector('.ppl-box .ppl-btn', { timeout: 20000 });
  const btns = await guest.$$('.ppl-box .ppl-btn');
  await btns[1].click();
  await guest.fill('.ppl-input', code);
  await guest.keyboard.press('Enter');
  await sleep(2500);

  const dom = p => p.evaluate(() => ({
    overlay: !document.getElementById('overlay').classList.contains('hidden'),
    title: document.getElementById('ov-title').textContent,
    text: document.getElementById('ov-text').textContent,
    primary: document.getElementById('ov-primary').textContent,
    stats: window.__pewplayNetStats ? window.__pewplayNetStats() : null,
    ball: window.__pewplayNetProbes.ball(),
    p0: window.__pewplayNetProbes.p0(),
    p1: window.__pewplayNetProbes.p1(),
  }));
  console.log('join HOST', JSON.stringify(await dom(host)));
  console.log('join GUEST', JSON.stringify(await dom(guest)));
  console.log('errors at join', errCount); logs.slice(0, 5).forEach(l => console.log(l));

  // tasti: host normale, ospite vede il campo specchiato (dirOf nega)
  const pressed = new Map();
  async function setKeys(page, flip, dir, jump) {
    const want = new Set();
    if (dir) want.add((dir > 0) !== flip ? 'ArrowRight' : 'ArrowLeft');
    if (jump) want.add('ArrowUp');
    const cur = pressed.get(page) || new Set();
    for (const k of cur) if (!want.has(k)) { await page.keyboard.up(k); cur.delete(k); }
    for (const k of want) if (!cur.has(k)) { await page.keyboard.down(k); cur.add(k); }
    pressed.set(page, cur);
  }
  // dove la palla scende a y=280 (come predict() del gioco), da velocità stimata
  function predictX(b, vx, vy) {
    let x = b[0], y = b[1];
    for (let k = 0; k < 300; k++) {
      const dt = 1 / 60; vy += 620 * dt; x += vx * dt; y += vy * dt;
      if (x < 17) { x = 17; vx = -vx * 0.8; } if (x > 783) { x = 783; vx = -vx * 0.8; }
      if (vy > 0 && y > 280) return x;
    }
    return x;
  }

  async function playMatch(label, chaser, timeoutMs) {
    const t0 = Date.now();
    let samples = 0, moved = 0, prevBall = null, prevT = Date.now(), vx = 0, vy = 0;
    while (Date.now() - t0 < timeoutMs) {
      const h = await dom(host);
      if (h.overlay && /win/.test(h.title)) {
        const g = await dom(guest);
        if (g.overlay && /win/.test(g.title)) {
          await setKeys(host, false, 0, false); await setKeys(guest, true, 0, false);
          console.log(label, 'finished in', ((Date.now() - t0) / 1000).toFixed(1), 's HOST', h.title, '|', h.text, '|', h.primary,
            ' GUEST', g.title, '|', g.text, '|', g.primary, 'samples', samples, 'ballMoved', moved, 'errors', errCount);
          return { h, g };
        }
      }
      samples++;
      const now = Date.now(), dt = Math.max(1, now - prevT) / 1000;
      if (prevBall) {
        const nvx = (h.ball[0] - prevBall[0]) / dt, nvy = (h.ball[1] - prevBall[1]) / dt;
        if (Math.abs(nvx) < 900 && Math.abs(nvy) < 1200) { vx = nvx; vy = nvy; }
        if (Math.hypot(h.ball[0] - prevBall[0], h.ball[1] - prevBall[1]) > 1) moved++;
      }
      prevBall = h.ball; prevT = now;
      const px = predictX(h.ball, vx, vy);
      // inseguitore: si mette dietro la palla (lato opposto alla rete), salta se vicina
      const chase = (side) => {
        const me = side === 0 ? h.p0 : h.p1;
        const onMine = side === 0 ? px < 400 : px > 400;
        const behind = side === 0 ? -22 : 22;
        let tx = onMine ? px + behind : (side === 0 ? 200 : 600);
        tx = side === 0 ? clamp(tx, 20, 378) : clamp(tx, 422, 780);
        const dir = Math.abs(tx - me[0]) < 6 ? 0 : Math.sign(tx - me[0]);
        const jump = onMine && h.ball[1] > 140 && h.ball[1] < 260 && Math.abs(h.ball[0] - me[0]) < 50 && vy > -50 && me[1] >= 399;
        return { dir, jump };
      };
      const park = (side) => {
        const me = side === 0 ? h.p0 : h.p1;
        const tx = side === 0 ? 378 : 422;
        return { dir: Math.abs(tx - me[0]) < 6 ? 0 : Math.sign(tx - me[0]), jump: false };
      };
      const cH = chaser === 0 ? chase(0) : park(0);
      const cG = chaser === 1 ? chase(1) : park(1);
      await setKeys(host, false, cH.dir, cH.jump);
      await setKeys(guest, true, cG.dir, cG.jump);
      if (samples % 400 === 0) console.log(label, 't', ((Date.now() - t0) / 1000).toFixed(0), 'ball', h.ball.map(v => Math.round(v)), 'p0', h.p0.map(v => Math.round(v)), 'p1', h.p1.map(v => Math.round(v)), 'errors', errCount);
      await sleep(40);
    }
    await setKeys(host, false, 0, false); await setKeys(guest, true, 0, false);
    console.log(label, 'TIMEOUT', JSON.stringify(await dom(host)), JSON.stringify(await dom(guest)));
    return null;
  }

  const end1 = await playMatch('match1', 1, 300000);

  let rematchStarted = false, end2 = null;
  if (end1) {
    await guest.click('#ov-primary');
    await sleep(900);
    const gWait = await dom(guest);
    console.log('rematch guest waiting:', gWait.overlay, '|', gWait.text);
    await host.click('#ov-primary');
    for (let i = 0; i < 50 && !rematchStarted; i++) {
      const h = await dom(host), g = await dom(guest);
      rematchStarted = !h.overlay && !g.overlay;
      if (!rematchStarted) await sleep(300);
    }
    console.log('rematch started:', rematchStarted, 'errors', errCount);
    if (rematchStarted) end2 = await playMatch('match2', 0, 300000);
  }

  const mirrored = e => {
    if (!e) return false;
    const hs = e.h.text.split('–').map(s => parseInt(s, 10));
    const gs = e.g.text.split('–').map(s => parseInt(s, 10));
    return hs.length === 2 && gs.length === 2 && hs[0] === gs[1] && hs[1] === gs[0]
      && Math.max(hs[0], hs[1]) >= 11 && Math.abs(hs[0] - hs[1]) >= 2;
  };
  const statsH = (await dom(host)).stats, statsG = (await dom(guest)).stats;
  console.log('stats HOST', JSON.stringify(statsH), 'GUEST', JSON.stringify(statsG));
  const ok = !!(end1 && end2 && rematchStarted && mirrored(end1) && mirrored(end2)
    && statsH && statsG && statsH.direct === false && statsG.direct === false);
  console.log('complete:', ok, 'mirrored1', mirrored(end1), 'mirrored2', mirrored(end2));
  console.log('ERRORS', errCount);
  logs.slice(0, 20).forEach(l => console.log(l));
  await browser.close();
  server.close();
  process.exit(ok && errCount === 0 ? 0 : 1);
})().catch(e => { console.error('FATAL', e); logs.slice(0, 20).forEach(l => console.log(l)); process.exit(2); });
