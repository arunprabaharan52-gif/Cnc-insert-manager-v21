'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

test('Admin loads exactly the shared validation code without CommonJS', () => {
  const browser = fs.readFileSync('erp/report-review.js', 'utf8');
  assert.equal(browser, fs.readFileSync('functions/report.cjs', 'utf8'));
  const context = vm.createContext({});
  vm.runInContext(fs.readFileSync('v31-core.js', 'utf8'), context);
  vm.runInContext(browser, context);
  assert.equal(typeof context.CNCReportReview.reviewReport, 'function');
  assert.match(fs.readFileSync('admin.html', 'utf8'), /report-review\.js[\s\S]+admin-app\.js/);
});
