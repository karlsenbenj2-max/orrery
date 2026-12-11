'use strict';
// Talks to the running Orrery app over 127.0.0.1 using the per-run bridge token.
const fs = require('fs');
const path = require('path');
const os = require('os');
const http = require('http');

const ROOT = process.env.ORRERY_HOME || path.join(os.homedir(), 'OrreryVaults');
const { spawn } = require('child_process');

let isExe = false; try { isExe = require('node:sea').isSea(); } catch {}
let launched = false;
// Orrery isn't running: open it (the app window shows the PIN screen) and wait for it to come up.
async function launch() {
  if (launched) return false;
  launched = true;
  try { fs.unlinkSync(path.join(ROOT, '.bridge.json')); } catch {}
  // From source, start server.js with the same Node; the packaged engine starts its server with no arguments.
  const args = isExe ? [] : [path.join(__dirname, '..', 'server.js')];
  const child = spawn(process.execPath, args, { detached: true, stdio: 'ignore', windowsHide: true, env: { ...process.env, ORRERY_NO_OPEN: '' } });
  child.unref();
  for (let i = 0; i < 120; i++) { // first start after an update can be slow while Windows scans the exe
    await new Promise((r) => setTimeout(r, 500));
    if (fs.existsSync(path.join(ROOT, '.bridge.json'))) return true;
  }
  return false;
}
const NOT_RUNNING = 'Orrery is not running. Ask the user to open Orrery and unlock a vault with their PIN.';
const OPENED = 'Orrery was not running, so I opened it. Ask the user to unlock a vault with their PIN in the Orrery window, then try again.';

async function call(args) {
  const r = await once(args);
  if (r !== null) return r;
  return (await launch()) ? OPENED : NOT_RUNNING;
}

function once(args) {
  let cfg;
  try { cfg = JSON.parse(fs.readFileSync(path.join(ROOT, '.bridge.json'), 'utf8')); }
  catch { return Promise.resolve(null); }
  const data = Buffer.from(JSON.stringify(args));
  return new Promise((resolve) => {
    const req = http.request({ host: '127.0.0.1', port: cfg.port, path: '/bridge', method: 'POST',
      headers: { 'content-type': 'application/json', 'content-length': data.length, 'x-orrery-bridge': cfg.token, host: `127.0.0.1:${cfg.port}` } }, (res) => {
      const chunks = []; res.on('data', (c) => chunks.push(c)); res.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    });
    req.on('error', () => resolve(null));
    req.setTimeout(30000, () => { req.destroy(); resolve('Orrery timed out.'); });
    req.end(data);
  });
}

module.exports = { call };
