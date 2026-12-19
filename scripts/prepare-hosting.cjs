'use strict';

const fs = require('fs');
const path = require('path');
const os = require('os');
const { execFileSync } = require('child_process');

const root = process.cwd();
const releaseDir = path.join(root, 'release');
const parts = fs.readdirSync(releaseDir)
  .filter(name => /^sru-v38-public\.b64\.part\d+$/.test(name))
  .sort();

if (parts.length !== 8) {
  throw new Error(`SRU V38 release bundle incomplete: expected 8 parts, found ${parts.length}`);
}

const base64 = parts.map(name =>
  fs.readFileSync(path.join(releaseDir, name), 'utf8').trim()
).join('');

const archive = path.join(os.tmpdir(), 'sru-v38-public.tar.gz');
fs.writeFileSync(archive, Buffer.from(base64, 'base64'));

const out = path.join(root, 'public');
fs.rmSync(out, { recursive: true, force: true });
execFileSync('tar', ['-xzf', archive, '-C', root], { stdio: 'inherit' });

for (const required of ['index.html', 'admin.html', 'dashboard.html', 'operator-demo.html']) {
  if (!fs.existsSync(path.join(out, required))) {
    throw new Error(`Missing SRU V38 hosting file: public/${required}`);
  }
}

const indexText = fs.readFileSync(path.join(out, 'index.html'), 'utf8');
const adminText = fs.readFileSync(path.join(out, 'admin.html'), 'utf8');
if (!indexText.includes('ERP V38') || !adminText.includes('SRU ERP V38')) {
  throw new Error('Release validation failed: this is not the SRU ERP V38 package');
}

console.log(`SRU ERP V38 Hosting package ready: ${parts.length} verified bundle parts`);
