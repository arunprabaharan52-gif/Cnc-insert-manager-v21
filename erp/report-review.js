(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./report-core.cjs'));
  else root.CNCReportReview = factory(root.CNCV37);
})(globalThis, function (core) {
'use strict';
const safeSegment = v => typeof v === 'string' && /^[^.#$\[\]/\x00-\x1f\x7f]{1,180}$/.test(v);
const dateKey = date => typeof date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(date) && core.validIsoDate(date);
class ReportError extends Error {}
const need = (condition, message) => { if (!condition) throw new ReportError(message); };
const read = async (root, path) => (await root.child(path).get()).val();

function deadline(date, shift) {
  // Business calendar: India. A ends the selected day; B ends the following morning.
  const start = Date.parse(date + 'T00:00:00+05:30');
  return start + (shift === 'A' ? 18 : 30) * 3600000;
}

async function prepareReport(root, uid, date, request) {
  need(request.ownerUid === uid && request.date === date, 'Report account or date does not match.');
  const profile = await read(root, `users/${uid}`);
  need(profile?.active === true && profile.role === 'operator' && profile.operatorCode &&
    request.operatorCode === profile.operatorCode && request.shift === profile.shift,
  'Operator approval, code, or shift changed. Sign in again or contact Admin.');
  const checked = core.validateDailyReport({ ...request, dailySalary: profile.dailySalary || 0 });
  need(checked.ok, checked.errors.join(' '));
  const batches = new Map();
  const quantities = new Map();
  for (const job of checked.value.jobs) {
    const label = `Job ${job.number}`;
    need(safeSegment(job.batchId), `${label}: select an assigned production batch.`);
    if (!batches.has(job.batchId)) {
      const raw = await read(root, `productionBatches/${job.batchId}`);
      need(raw?.batchId === job.batchId && raw.assignedOperatorUid === uid && raw.active !== false,
        `${label}: batch is not assigned to this operator.`);
      batches.set(job.batchId, core.normalizeProductionBatch(raw));
    }
    const batch = batches.get(job.batchId);
    need(batch.targetQty > 0, `${label}: Admin must set a PO quantity.`);
    job.companyId = batch.companyId; job.companyName = batch.companyName;
    job.jobMasterId = batch.jobMasterId; job.name = batch.jobName; job.partNo = batch.partNo;
    job.drawingNo = batch.drawingNo; job.drawingRevision = batch.drawingRevision;
    for (const part of job.parts) {
      const op = batch.operations.find(item => item.number === part.number);
      need(op && part.machine === op.machine && part.side === `SIDE-${op.number}`,
        `${label}: Part ${part.number} does not match the assigned side or machine.`);
      need(part.partNo.toUpperCase() === batch.partNo, `${label}: Part ${part.number} does not match the batch.`);
      part.partNo = batch.partNo;
      part.sideRate = op.customerRate;
      part.estimatedCycleMinutes = op.cycleMinutes;
      for (const field of ['machineRateMin','machineRateMax','estimatedCostMin','estimatedCostMax','rateStatus','rateCalculatedBy','cycleVarianceMinutes','cycleVariancePercent','cycleStatus']) delete part[field];
      if (part.screenCapture) {
        const capture = part.screenCapture;
        need(safeSegment(capture.captureId), `${label}: invalid screen confirmation.`);
        const result = await read(root, `screenOcrRequests/${uid}/${capture.captureId}`);
        need(result?.ownerUid === uid && result.reportDate === date && result.jobNumber === job.number &&
          result.partNumber === part.number && ['COMPLETE','NEEDS_REVIEW'].includes(result.status) &&
          result.storagePath === capture.storagePath &&
          result.storagePath?.startsWith(`cncManager/jobScreens/${uid}/`), `${label}: screen OCR has not been verified.`);
        part.screenCapture = { captureId: capture.captureId, storagePath: result.storagePath, status: result.status, confirmed: true };
      }
      const side = `${job.batchId}/${op.number}`;
      const quantity = (quantities.get(side) || 0) + job.actual;
      need(quantity <= batch.targetQty, `${label}: reported quantity exceeds the batch PO limit on Side ${op.number}.`);
      quantities.set(side, quantity);
    }
    for (const usage of job.insertUsages) {
      need(safeSegment(usage.issueId), `${label}: invalid insert link.`);
      const issue = await read(root, `operatorData/${uid}/issues/${usage.issueId}`);
      need(typeof issue?.sku === 'string' && issue.sku.toUpperCase() === usage.sku,
        `${label}: selected insert is not linked to this operator.`);
      Object.assign(usage, core.normalizeInsertUsage({ ...issue, issueId: usage.issueId, slot: usage.slot }));
    }
  }
  return { ...checked.value, ownerUid: uid, operatorName: core.text(profile.displayName,120),
    requestId: request.requestId, submittedAt: request.requestedAt, submittedLate: request.requestedAt > deadline(date, profile.shift) };
}

async function processReport(root, { uid, date, eventRequest }) {
  if (!safeSegment(uid) || !dateKey(date) || eventRequest?.status !== 'PENDING' ||
      typeof eventRequest.requestId !== 'string' || !eventRequest.requestId.length ||
      !Number.isFinite(eventRequest.requestedAt)) return 'IGNORED';
  const path = `reportRequests/${uid}/${date}`;
  const ref = root.child(path);
  const matches = current => current?.requestId === eventRequest.requestId && current?.requestedAt === eventRequest.requestedAt;
  // Keep this exact path subscribed until the claim commits. get() does not
  // keep the local transaction cache populated.
  let listener;
  let claimed;
  try {
    const observed = await new Promise((resolve, reject) => { listener = ref.on('value', resolve, reject); });
    if (!matches(observed.val()) || observed.val().status !== 'PENDING') return 'IGNORED';
    claimed = await ref.transaction(current => {
      if (!matches(current) || current.status !== 'PENDING') return;
      return { ...current, status: 'PROCESSING', processingStartedAt: Date.now() };
    }, undefined, false);
  } finally {
    if (listener) ref.off('value', listener);
  }
  if (!claimed.committed) return 'IGNORED';
  const request = claimed.snapshot.val();

  try {
    const report = { ...(await prepareReport(root, uid, date, request)), processedAt: Date.now() };
    const { dailySalary, ...operatorView } = report;
    await root.update({
      [`operatorData/${uid}/reports/${date}`]: report,
      [`operatorReportViews/${uid}/${date}`]: operatorView,
      [`${path}/status`]: 'PROCESSED',
      [`${path}/submittedLate`]: report.submittedLate,
      [`${path}/processedAt`]: report.processedAt,
      [`${path}/error`]: null
    });
    return 'PROCESSED';
  } catch (error) {
    const status = error instanceof ReportError ? 'REJECTED' : 'FAILED';
    let listener;
    try {
      await new Promise((resolve, reject) => { listener = ref.on('value', resolve, reject); });
      await ref.transaction(current => {
        if (!matches(current) || current.status !== 'PROCESSING') return;
        return { ...current, status, processedAt: Date.now(),
          error: status === 'REJECTED' ? error.message.slice(0, 500) : 'Could not save. Try again or contact Admin.' };
      }, undefined, false);
    } finally {
      if (listener) ref.off('value', listener);
    }
    if (status === 'FAILED') console.error('Report processing failed', error.code || error.name);
    return status;
  }
}

// This path uses the Admin's normal signed-in Firebase session. The rules
// atomically accept exactly one decision for the current pending request.
async function reviewReport(root, { uid, date, requestId, reviewerUid, timestamp }) {
  if (!safeSegment(uid) || !safeSegment(reviewerUid) || !safeSegment(requestId) || !dateKey(date)) throw new Error('Invalid review.');
  const path = `reportRequests/${uid}/${date}`;
  const request = await read(root, path);
  if (request?.status !== 'PENDING' || request.requestId !== requestId) return 'IGNORED';
  let report;
  try {
    report = await prepareReport(root, uid, date, request);
  } catch (error) {
    if (!(error instanceof ReportError)) throw error;
    await root.update({ [path]: { ...request, status: 'REJECTED', reviewedBy: reviewerUid,
      processedAt: timestamp, error: error.message.slice(0, 500) } });
    return 'REJECTED';
  }
  const finalized = { ...report, processedAt: timestamp, reviewedBy: reviewerUid };
  const { dailySalary, ...operatorView } = finalized;
  await root.update({
    [`operatorData/${uid}/reports/${date}`]: finalized,
    [`operatorReportViews/${uid}/${date}`]: operatorView,
    [path]: { ...request, status: 'PROCESSED', reviewedBy: reviewerUid, processedAt: timestamp,
      submittedLate: report.submittedLate, error: null }
  });
  return 'PROCESSED';
}
return { processReport, reviewReport, deadline };
});
