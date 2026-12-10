#!/usr/bin/env node
// Pixel comparison of two renderings of the animated voyage scene.
// Dependency-free: Node built-ins only (fetch, WebSocket, child_process, fs, zlib).
//
// Usage:
//   node scripts/voyageCompare.mjs [--a=<file|url>] [--b=<file|url>] [--cases=quick|full]
//                                  [--tolerance=N] [--level=L] [--maxdiff=M] [--save=<dir>]
//   --level=L    a pixel is different only if a channel differs by more than L (default 0)
//   --maxdiff=M  fail if any counted pixel differs by more than M (default 255)
//
// A page that contains phone chrome (.phone/.panel/.status/.ov/.sheet) has that chrome
// hidden and is clipped to the bounding rect of #sea. A page without chrome is clipped
// to the whole 372 x 826 viewport.

import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath, pathToFileURL } from 'node:url';

const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const W = 372;
const H = 826;
const CASE_TIMEOUT_MS = 30000;
const HERE = path.dirname(fileURLToPath(import.meta.url));
// The approved sample is kept outside the repository (it points at local font files). Pass --a=<path>, set
// VOYAGE_SAMPLE, or keep it at ../release/voyage-samples/live2.html next to this repository's folder.
const DEFAULT_A = process.env.VOYAGE_SAMPLE || path.resolve(HERE, '../../release/voyage-samples/live2.html');
const DEFAULT_B = path.resolve(HERE, '../src/voyage/scene.source.html');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const withTimeout = (p, ms, what) =>
  new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error(`timeout after ${ms} ms: ${what}`)), ms);
    p.then((v) => { clearTimeout(t); resolve(v); }, (e) => { clearTimeout(t); reject(e); });
  });

// ---------- arguments ----------
function parseArgs(argv) {
  const o = { a: DEFAULT_A, b: DEFAULT_B, cases: 'quick', tolerance: 0, level: 0, maxdiff: 255, save: null };
  for (const arg of argv) {
    const m = /^--([a-z]+)=(.*)$/.exec(arg);
    if (!m) throw new Error(`Unrecognised argument: ${arg}`);
    const [, k, v] = m;
    if (k === 'tolerance') o.tolerance = Number(v);
    else if (k === 'level') o.level = Number(v);
    else if (k === 'maxdiff') o.maxdiff = Number(v);
    else if (k in o) o[k] = v;
    else throw new Error(`Unknown option --${k}`);
  }
  if (!['quick', 'full'].includes(o.cases)) throw new Error('--cases must be quick or full');
  if (!Number.isFinite(o.tolerance) || o.tolerance < 0) throw new Error('--tolerance must be a number >= 0');
  return o;
}

function toUrl(s) {
  if (/^(https?|file):/i.test(s)) return s;
  const abs = path.resolve(s);
  if (!fs.existsSync(abs)) throw new Error(`Page not found: ${abs}`);
  return pathToFileURL(abs).href;
}

// ---------- cases ----------
function mk(o) {
  const d = { tier: 6, leaks: 2, paid: 0.4, gold: 0.7, state: 'calm', freeze: 5 };
  return { ...d, ...o };
}
function buildCases(kind) {
  if (kind === 'quick') {
    return [
      mk({ tier: 0, freeze: 1.8 }),
      mk({ tier: 3, state: 'choppy', freeze: 4.5 }),
      mk({ tier: 6 }),
      mk({ tier: 6, state: 'storm', freeze: 7 }),
      mk({ tier: 6, state: 'whirl', freeze: 10.6 }),
      mk({ tier: 6, state: 'night', leaks: 3, paid: 1 }),
      mk({ tier: 8, leaks: 0, gold: 1, freeze: 20 }),
      mk({ tier: 10, leaks: 1, gold: 0, paid: 0.8 }),
    ];
  }
  const c = [];
  for (let t = 0; t <= 10; t++) c.push(mk({ tier: t }));
  for (const s of ['calm', 'choppy', 'storm', 'whirl', 'night']) c.push(mk({ state: s }));
  for (const f of [1.8, 4.5, 7.0, 10.6, 20]) c.push(mk({ freeze: f }));
  for (const l of [0, 1, 2, 3]) c.push(mk({ leaks: l }));
  for (const g of [0, 0.25, 0.5, 0.75, 1]) c.push(mk({ gold: g }));
  for (const p of [0, 0.2, 0.4, 0.6, 0.8, 1]) c.push(mk({ paid: p }));
  return c;
}
const caseQuery = (c) =>
  `?tier=${c.tier}&leaks=${c.leaks}&paid=${c.paid}&gold=${c.gold}&state=${c.state}&freeze=${c.freeze}`;
const caseLabel = (c) =>
  `tier=${c.tier} leaks=${c.leaks} paid=${c.paid} gold=${c.gold} state=${c.state} freeze=${c.freeze}`;

// ---------- PNG ----------
const CRC = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();
function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}
function encodePng(width, height, rgba) {
  const raw = Buffer.alloc((width * 4 + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (width * 4 + 1)] = 0;
    rgba.copy(raw, y * (width * 4 + 1) + 1, y * width * 4, (y + 1) * width * 4);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0); ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; ihdr[9] = 6; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0)),
  ]);
}
// Returns { width, height, data: RGBA Buffer }
function decodePng(buf) {
  const sig = [137, 80, 78, 71, 13, 10, 26, 10];
  for (let i = 0; i < 8; i++) if (buf[i] !== sig[i]) throw new Error('not a PNG');
  let pos = 8, width = 0, height = 0, depth = 0, ctype = 0, interlace = 0;
  const idat = [];
  while (pos < buf.length) {
    const len = buf.readUInt32BE(pos);
    const type = buf.toString('ascii', pos + 4, pos + 8);
    const data = buf.subarray(pos + 8, pos + 8 + len);
    if (type === 'IHDR') {
      width = data.readUInt32BE(0); height = data.readUInt32BE(4);
      depth = data[8]; ctype = data[9]; interlace = data[12];
    } else if (type === 'IDAT') idat.push(data);
    else if (type === 'IEND') break;
    pos += 12 + len;
  }
  if (depth !== 8 || (ctype !== 2 && ctype !== 6) || interlace !== 0) {
    throw new Error(`unsupported PNG (depth ${depth}, colour type ${ctype}, interlace ${interlace})`);
  }
  const bpp = ctype === 6 ? 4 : 3;
  const stride = width * bpp;
  const raw = zlib.inflateSync(Buffer.concat(idat));
  if (raw.length < (stride + 1) * height) throw new Error('PNG data truncated');
  const out = Buffer.alloc(stride * height);
  for (let y = 0; y < height; y++) {
    const f = raw[y * (stride + 1)];
    const src = y * (stride + 1) + 1;
    const dst = y * stride;
    for (let x = 0; x < stride; x++) {
      const a = x >= bpp ? out[dst + x - bpp] : 0;
      const b = y > 0 ? out[dst - stride + x] : 0;
      const c = x >= bpp && y > 0 ? out[dst - stride + x - bpp] : 0;
      let v = raw[src + x];
      if (f === 1) v += a;
      else if (f === 2) v += b;
      else if (f === 3) v += (a + b) >> 1;
      else if (f === 4) {
        const p = a + b - c;
        const pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
        v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
      } else if (f !== 0) throw new Error(`bad PNG filter ${f}`);
      out[dst + x] = v & 255;
    }
  }
  if (bpp === 4) return { width, height, data: out };
  const rgba = Buffer.alloc(width * height * 4);
  for (let i = 0, j = 0; i < out.length; i += 3, j += 4) {
    rgba[j] = out[i]; rgba[j + 1] = out[i + 1]; rgba[j + 2] = out[i + 2]; rgba[j + 3] = 255;
  }
  return { width, height, data: rgba };
}
// A pixel counts as different only when a channel differs by more than `level` (Chrome dithers gradients, so the same
// page drawn in two layouts differs by 1 to 3 levels in places). `peak` is the largest difference of any pixel.
function diffImages(A, B, level = 0) {
  if (A.width !== B.width || A.height !== B.height) {
    return { sizeMismatch: `${A.width}x${A.height} vs ${B.width}x${B.height}`, count: Infinity, max: 255, bbox: null };
  }
  let count = 0, max = 0, x0 = 1e9, y0 = 1e9, x1 = -1, y1 = -1;
  const n = A.width * A.height;
  for (let i = 0; i < n; i++) {
    const o = i * 4;
    let d = 0;
    for (let k = 0; k < 4; k++) {
      const e = Math.abs(A.data[o + k] - B.data[o + k]);
      if (e > d) d = e;
    }
    if (d > level) {
      count++; if (d > max) max = d;
      const x = i % A.width, y = (i / A.width) | 0;
      if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
    }
  }
  return { count, max, bbox: count ? [x0, y0, x1, y1] : null };
}

// ---------- Chrome / CDP ----------
class Chrome {
  constructor() { this.proc = null; this.dir = null; this.port = 0; }
  async start() {
    if (!fs.existsSync(CHROME)) throw new Error(`Chrome not found at ${CHROME}`);
    this.dir = fs.mkdtempSync(path.join(os.tmpdir(), 'voyage-chrome-'));
    this.proc = spawn(CHROME, [
      '--headless=new', '--disable-gpu', '--remote-debugging-port=0',
      `--user-data-dir=${this.dir}`, '--hide-scrollbars', '--force-device-scale-factor=1',
      '--no-first-run', '--no-default-browser-check', '--allow-file-access-from-files',
      'about:blank',
    ], { stdio: 'ignore', windowsHide: true });
    this.proc.on('error', () => {});
    const f = path.join(this.dir, 'DevToolsActivePort');
    const t0 = Date.now();
    while (Date.now() - t0 < 20000) {
      if (this.proc.exitCode !== null) throw new Error('Chrome exited during startup');
      if (fs.existsSync(f)) {
        const port = Number(fs.readFileSync(f, 'utf8').split(/\r?\n/)[0]);
        if (port) { this.port = port; return; }
      }
      await sleep(100);
    }
    throw new Error('Chrome did not open its DevTools port within 20 s');
  }
  async newTarget() {
    const r = await fetch(`http://127.0.0.1:${this.port}/json/new?about:blank`, { method: 'PUT' });
    if (!r.ok) throw new Error(`could not open a tab (HTTP ${r.status})`);
    return r.json();
  }
  async closeTarget(id) {
    try { await fetch(`http://127.0.0.1:${this.port}/json/close/${id}`); } catch { /* ignore */ }
  }
  stop() {
    if (this.proc && this.proc.pid) {
      try { spawnSync('taskkill', ['/PID', String(this.proc.pid), '/T', '/F'], { stdio: 'ignore' }); } catch { /* ignore */ }
      try { this.proc.kill(); } catch { /* ignore */ }
    }
    if (this.dir) {
      for (let i = 0; i < 10; i++) {
        try { fs.rmSync(this.dir, { recursive: true, force: true }); break; } catch { /* locked, retry */ }
        Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 200);
      }
    }
  }
}

function openSession(wsUrl) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(wsUrl);
    let id = 0;
    const pending = new Map();
    const waiters = [];
    ws.addEventListener('message', (ev) => {
      const m = JSON.parse(ev.data);
      if (m.id && pending.has(m.id)) {
        const p = pending.get(m.id); pending.delete(m.id);
        m.error ? p.reject(new Error(`${m.error.message}`)) : p.resolve(m.result);
      } else if (m.method) {
        for (const w of [...waiters]) if (w.method === m.method) { waiters.splice(waiters.indexOf(w), 1); w.resolve(m.params); }
      }
    });
    ws.addEventListener('close', () => {
      for (const p of pending.values()) p.reject(new Error('DevTools connection closed'));
      pending.clear();
    });
    ws.addEventListener('error', () => reject(new Error('DevTools WebSocket error')));
    ws.addEventListener('open', () => resolve({
      send: (method, params = {}) => new Promise((res, rej) => {
        const i = ++id; pending.set(i, { resolve: res, reject: rej });
        ws.send(JSON.stringify({ id: i, method, params }));
      }),
      once: (method) => new Promise((res) => waiters.push({ method, resolve: res })),
      close: () => { try { ws.close(); } catch { /* ignore */ } },
    }));
  });
}

const HIDE_CSS = '.status,.ov,.sheet,.panel,.hint{display:none !important} .phone{position:fixed !important;left:0 !important;top:0 !important;margin:0 !important;width:372px !important;height:826px !important;border-radius:0 !important;border:0 !important;box-shadow:none !important;overflow:visible !important}';

async function capture(chrome, url) {
  const target = await chrome.newTarget();
  let s;
  try {
    s = await openSession(target.webSocketDebuggerUrl);
    await s.send('Page.enable');
    await s.send('Runtime.enable');
    await s.send('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: 1, mobile: false });
    const loaded = s.once('Page.loadEventFired');
    const nav = await s.send('Page.navigate', { url });
    if (nav.errorText) throw new Error(`navigation failed: ${nav.errorText} (${url})`);
    await loaded;
    for (let i = 0; i < 100; i++) {
      const r = await s.send('Runtime.evaluate', { expression: 'document.readyState', returnByValue: true });
      if (r.result.value === 'complete') break;
      await sleep(50);
    }
    await sleep(300);
    const ev = await s.send('Runtime.evaluate', {
      returnByValue: true,
      expression: `(() => {
        const chrome = !!document.querySelector('.status,.ov,.sheet,.panel,.hint');
        if (chrome) {
          const st = document.createElement('style'); st.textContent = ${JSON.stringify(HIDE_CSS)};
          document.head.appendChild(st);
        }
        const sea = document.getElementById('sea');
        const r = sea ? sea.getBoundingClientRect() : null;
        return { chrome, rect: r ? [r.left + scrollX, r.top + scrollY, r.width, r.height] : null,
                 err: window.__voyageErr || null };
      })()`,
    });
    const info = ev.result.value;
    let clip = { x: 0, y: 0, width: W, height: H, scale: 1 };
    if (info.chrome) {
      if (!info.rect) throw new Error('page has chrome but no #sea element');
      clip = { x: info.rect[0], y: info.rect[1], width: info.rect[2], height: info.rect[3], scale: 1 };
      await sleep(100);
    }
    const shot = await s.send('Page.captureScreenshot', { format: 'png', clip, captureBeyondViewport: true });
    return decodePngSafe(Buffer.from(shot.data, 'base64'));
  } finally {
    if (s) s.close();
    await chrome.closeTarget(target.id);
  }
}
function decodePngSafe(buf) { return { raw: buf, img: decodePng(buf) }; }

// ---------- main ----------
async function runCase(chrome, urlA, urlB, c, opts, qa, qb) {
  const q = caseQuery(c);
  const [ra, rb] = await withTimeout((async () => {
    const x = await capture(chrome, urlA + (qa || q));
    const y = await capture(chrome, urlB + (qb || q));
    return [x, y];
  })(), CASE_TIMEOUT_MS, 'case');
  const d = diffImages(ra.img, rb.img, opts.level);
  const pass = d.count <= opts.tolerance && (d.max || 0) <= opts.maxdiff;
  if (!pass && opts.save) {
    fs.mkdirSync(opts.save, { recursive: true });
  }
  return { d, pass, ra, rb };
}

export async function main(argv) {
  const opts = parseArgs(argv);
  const urlA = toUrl(opts.a);
  const urlB = toUrl(opts.b);
  const cases = buildCases(opts.cases);
  // Hidden test hook: --b is compared with a deliberately different parameter when VOYAGE_SELFTEST_DIFF is set.
  const chrome = new Chrome();
  let failed = 0;
  const onSig = () => { chrome.stop(); process.exit(130); };
  process.on('SIGINT', onSig);
  process.on('SIGTERM', onSig);
  try {
    console.log(`A: ${urlA}\nB: ${urlB}\ncases: ${opts.cases} (${cases.length}), tolerance: ${opts.tolerance}`);
    await chrome.start();
    let idx = 0;
    for (const c of cases) {
      idx++;
      const tag = `[${String(idx).padStart(2)}/${cases.length}] ${caseLabel(c)}`;
      const diffQuery = process.env.VOYAGE_SELFTEST_DIFF ? caseQuery({ ...c, tier: (c.tier + 1) % 11 }) : null;
      try {
        const r = await runCase(chrome, urlA, urlB, c, opts, null, idx === 3 ? diffQuery : null);
        if (r.pass) {
          console.log(`PASS ${tag}  diff=${r.d.count}`);
        } else {
          failed++;
          const bb = r.d.bbox ? ` bbox=${r.d.bbox.join(',')}` : '';
          console.log(`FAIL ${tag}  ${r.d.sizeMismatch ? 'size mismatch ' + r.d.sizeMismatch : `diff=${r.d.count} maxChannel=${r.d.max}${bb}`}`);
          if (opts.save) {
            fs.mkdirSync(opts.save, { recursive: true });
            fs.writeFileSync(path.join(opts.save, `case${idx}_a.png`), r.ra.raw);
            fs.writeFileSync(path.join(opts.save, `case${idx}_b.png`), r.rb.raw);
          }
        }
      } catch (e) {
        failed++;
        console.log(`FAIL ${tag}  ERROR: ${e.message}`);
      }
    }
  } catch (e) {
    console.error(`ERROR: ${e.message}`);
    failed = failed || 1;
  } finally {
    chrome.stop();
  }
  console.log(`SUMMARY: ${failed === 0 ? 'ALL PASS' : `${failed} FAILED`} (${opts.cases} set, tolerance ${opts.tolerance})`);
  return failed === 0 ? 0 : 1;
}

main(process.argv.slice(2)).then((code) => process.exit(code), (e) => {
  console.error(`ERROR: ${e.message}`);
  process.exit(2);
});
