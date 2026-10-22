import { readFileSync, writeFileSync } from 'node:fs';
const lock = JSON.parse(readFileSync('package-lock.json', 'utf8'));
const rows = Object.entries(lock.packages).filter(([p,v]) => p.includes('node_modules/') && !v.link)
  .map(([path,p]) => ({ path, version:p.version, license:p.license ?? 'REVIEW REQUIRED', dev:!!p.dev }));
writeFileSync('docs/dependency-licenses.json', JSON.stringify(rows, null, 2) + '\n');
console.log('Wrote lockfile license inventory; metadata is not a legal review.');
