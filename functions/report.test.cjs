const assert = require('node:assert/strict');
const { test } = require('node:test');
const { deadline, processReport } = require('./report.cjs');

test('A cutoff is 6 PM IST; B cutoff is next day 6 AM IST', () => {
  assert.equal(new Date(deadline('2026-12-04', 'A')).toISOString(), '2026-12-04T12:30:00.000Z');
  assert.equal(new Date(deadline('2026-12-04', 'B')).toISOString(), '2026-12-05T00:30:00.000Z');
  assert.equal(new Date(deadline('2026-12-31', 'B')).toISOString(), '2027-01-01T00:30:00.000Z');
});

test('terminal status writes do not trigger another report or touch the database', async () => {
  const opts = { uid:'operator', date:'2026-12-04' };
  for (const status of ['PROCESSING','PROCESSED','REJECTED','FAILED']) {
    assert.equal(await processReport(null, {...opts,eventRequest:{status}}), 'IGNORED');
  }
  assert.equal(await processReport(null, opts), 'IGNORED');
});
