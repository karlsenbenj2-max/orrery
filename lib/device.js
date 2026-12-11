'use strict';
// Device secret: 32 random bytes protected by Windows DPAPI (CurrentUser).
// It is mixed into every vault key, so a copied OrreryVaults folder cannot be
// brute-forced offline: an attacker would also need this Windows account.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { execFileSync } = require('child_process');

let cached = null;

function ps(script, input) {
  return execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command',
    'Add-Type -AssemblyName System.Security; $i=[Console]::In.ReadToEnd().Trim(); ' + script], { input, encoding: 'utf8', windowsHide: true }).trim();
}
const protect = (b64) => ps("[Convert]::ToBase64String([Security.Cryptography.ProtectedData]::Protect([Convert]::FromBase64String($i),$null,'CurrentUser'))", b64);
const unprotect = (b64) => ps("[Convert]::ToBase64String([Security.Cryptography.ProtectedData]::Unprotect([Convert]::FromBase64String($i),$null,'CurrentUser'))", b64);

function deviceSecret(root) {
  if (cached) return cached;
  const file = path.join(root, '.device');
  if (process.platform !== 'win32') throw new Error('Orrery needs Windows (DPAPI) to protect PIN vaults');
  if (fs.existsSync(file)) {
    try { cached = Buffer.from(unprotect(fs.readFileSync(file, 'utf8')), 'base64'); }
    catch { throw new Error('This vault folder is bound to a different Windows account or PC'); }
  } else {
    const s = crypto.randomBytes(32);
    fs.mkdirSync(root, { recursive: true });
    fs.writeFileSync(file, protect(s.toString('base64')), { mode: 0o600 });
    cached = s;
  }
  if (cached.length !== 32) throw new Error('Device key is damaged');
  return cached;
}

module.exports = { deviceSecret };
