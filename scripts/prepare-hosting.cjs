'use strict';

const fs = require('fs');
const path = require('path');

const root = process.cwd();
const out = path.join(root, 'public');
fs.mkdirSync(out, { recursive: true });

const webExtensions = new Set([
  '.html', '.css', '.js', '.mjs', '.png', '.jpg', '.jpeg',
  '.svg', '.webp', '.ico', '.woff', '.woff2', '.ttf'
]);

for (const entry of fs.readdirSync(root, { withFileTypes: true })) {
  if (!entry.isFile()) continue;
  const ext = path.extname(entry.name).toLowerCase();
  if (!webExtensions.has(ext)) continue;
  fs.copyFileSync(path.join(root, entry.name), path.join(out, entry.name));
}

for (const name of ['manifest.json', 'operator-manifest.json']) {
  const source = path.join(root, name);
  if (fs.existsSync(source)) {
    fs.copyFileSync(source, path.join(out, name));
  }
}

for (const name of ['erp', 'brand', 'live', 'assets']) {
  const source = path.join(root, name);
  if (!fs.existsSync(source)) continue;
  fs.cpSync(source, path.join(out, name), { recursive: true, force: true });
}

for (const required of ['index.html', 'admin.html']) {
  if (!fs.existsSync(path.join(out, required))) {
    throw new Error(`Missing required hosting file: public/${required}`);
  }
}

console.log('Firebase Hosting package prepared in public/');
