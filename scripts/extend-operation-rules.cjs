#!/usr/bin/env node
'use strict';

const fs = require('node:fs');
const path = require('node:path');

const file = process.argv[2] || 'database.rules.json';
if (!fs.existsSync(file)) throw new Error(`Rules file not found: ${file}`);
const source = fs.readFileSync(file, 'utf8');
const rules = JSON.parse(source);
const backupDir = path.join(path.dirname(file), 'backups');
fs.mkdirSync(backupDir, { recursive: true });
const backup = path.join(backupDir, 'database.rules.before-ops10.json');
fs.writeFileSync(backup, source);

let changes = 0;
const operationScope = /(productionBatches|machineReportBatches|operatorAssignments|reportRequests|jobStatusRows|reportSideTotals|cycleBaselines|jobHistory|operations|parts)/;
function extend(value, keys) {
  if (Array.isArray(value)) return value.map((item, index) => extend(item, keys.concat(String(index))));
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, extend(item, keys.concat(key))]));
  }
  if (typeof value !== 'string' || !operationScope.test(keys.join('/'))) return value;
  let next = value
    .replaceAll('^SIDE-[1-4]$', '^SIDE-(10|[1-9])$')
    .replaceAll('^side[1-4]$', '^side(10|[1-9])$')
    .replaceAll('^[0-3]$', '^[0-9]$');
  // These numeric bounds are changed only inside operation/report-side rule branches.
  if (/(number|side|operation|index)/i.test(next)) {
    next = next.replace(/(\b(?:number|side|operation|index)\b[^&|]{0,160}?<=\s*)4\b/gi, (_, prefix) => prefix + '10');
    next = next.replace(/(\b(?:number|side|operation|index)\b[^&|]{0,160}?<\s*)5\b/gi, (_, prefix) => prefix + '11');
  }
  if (next !== value) changes++;
  return next;
}

const output = extend(rules, []);
if (!changes) throw new Error('No operation limits were found. Live rules were not changed.');
fs.writeFileSync(file, JSON.stringify(output, null, 2) + '\n');
console.log(`Prepared ${changes} operation-rule updates. Backup: ${backup}`);
