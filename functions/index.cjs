'use strict';
const { onValueWritten } = require('firebase-functions/v2/database');
const { processReport } = require('./report.cjs');

const instance = process.env.ERP_REPORT_DB_INSTANCE;
const region = process.env.ERP_REPORT_DB_REGION;
// No wildcard listener and no default live target: configure and verify both at release.
if (!instance || !region) throw new Error('Set ERP_REPORT_DB_INSTANCE and ERP_REPORT_DB_REGION before starting the report trigger.');
exports.processOperatorDailyReport = onValueWritten({
  ref: '/cncManager/reportRequests/{uid}/{date}',
  instance, region, maxInstances: 3, timeoutSeconds: 60
}, event => {
  const after = event.data.after;
  return processReport(after.ref.root.child('cncManager'), { ...event.params, eventRequest: after.val() });
});
