(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else { root.CNCV37 = api; root.CNCV36 = api; root.CNCV35 = api; root.CNCV34 = api; root.CNCV33 = api; root.CNCV32 = api; root.CNCV31 = api; }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const VERSION = '37.2';
  const ISSUE_MODES = Object.freeze(['ONE_PIECE', 'MULTI_PIECE']);
  const RETURN_ACTIONS = Object.freeze(['INDEX', 'REPLACE', 'PART_USED_RETURN', 'SCRAP_RETURN']);
  const EXCEPTION_CODES = Object.freeze(['FIRST_SETUP', 'BROKEN_PIECES', 'LOST', 'WRONG_ISSUE', 'TRIAL']);
  const ROUTES = Object.freeze(['NONE', 'CNC', 'VMC', 'VTL', 'CNC_VMC', 'CNC_VTL', 'VMC_VTL', 'CNC_VMC_VTL']);
  const JOB_STATUSES = Object.freeze(['WORK RUNNING', 'JOB COMPLETE']);
  const PART_SIDES = Object.freeze(Array.from({length:10},(_,i)=>`SIDE-${i+1}`));
  const MACHINES = Object.freeze([
    { code: 'CNC-1', name: 'CNC 1', type: 'CNC' },
    { code: 'CNC-2', name: 'CNC 2', type: 'CNC' },
    { code: 'CNC-3', name: 'CNC 3', type: 'CNC' },
    { code: 'CNC-4', name: 'CNC 4', type: 'CNC' },
    { code: 'CNC-5', name: 'CNC 5', type: 'CNC' },
    { code: 'VMC-1', name: 'VMC 1', type: 'VMC' },
    { code: 'VTL-1', name: 'VTL 1', type: 'VTL' }
  ]);
  // All-inclusive management rates, expressed exactly as rupees per 450 minutes.
  const SHIFT_COST_MINUTES = 450;
  const SHIFT_COST_EFFECTIVE_AT = Date.parse('2026-12-16T14:04:54Z');
  const SHIFT_COST_RUPEES = Object.freeze({
    'CNC-1': 3000, 'CNC-2': 3500, 'CNC-3': 2800, 'CNC-4': 3000,
    'CNC-5': 3000, 'VMC-1': 5000, 'VTL-1': 5000
  });
  const DEFAULT_MACHINE_RATES = Object.freeze(Object.fromEntries(Object.entries(SHIFT_COST_RUPEES)
    .map(([machine, gross]) => [machine, Object.freeze({machine, minPerMinute:gross/SHIFT_COST_MINUTES, maxPerMinute:gross/SHIFT_COST_MINUTES})])));
  const OPERATION_STATES = Object.freeze(['PENDING', 'RUNNING', 'COMPLETE']);
  const MAX_OPERATOR_MACHINES = 2;

  function asArray(value) {
    return Array.isArray(value) ? value.filter(Boolean) : Object.values(value || {}).filter(Boolean);
  }

  function objectValues(value) {
    return value && typeof value === 'object' ? Object.values(value).filter(Boolean) : [];
  }

  function text(value, max = 160) {
    return String(value == null ? '' : value).trim().slice(0, max);
  }

  function number(value, fallback = 0) {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : fallback;
  }

  function whole(value) {
    const parsed = Number(value);
    return Number.isInteger(parsed) && parsed >= 0;
  }

  function nowIso() {
    return new Date().toISOString();
  }

  function today(date = new Date()) {
    const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(date);
    const value = Object.fromEntries(parts.map(part => [part.type, part.value]));
    return `${value.year}-${value.month}-${value.day}`;
  }

  function validIsoDate(value) {
    const raw = text(value, 10); if (!/^\d{4}-\d{2}-\d{2}$/.test(raw)) return false;
    const [year, month, day] = raw.split('-').map(Number); const date = new Date(Date.UTC(year, month - 1, day));
    return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
  }

  function newId(prefix = 'EVT') {
    const random = globalThis.crypto && typeof globalThis.crypto.randomUUID === 'function'
      ? globalThis.crypto.randomUUID().replace(/-/g, '').slice(0, 16)
      : Math.random().toString(36).slice(2, 12) + Date.now().toString(36);
    return `${prefix}-${Date.now()}-${random}`;
  }

  function safeKey(value) {
    return text(value, 180).replace(/[.#$\/\[\]]/g, '_');
  }

  function escapeHtml(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, char => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    })[char]);
  }

  function money(value) {
    return `₹${number(value).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  }

  function normalizeMachineRate(raw = {}, machine = '') {
    return {
      machine: text(raw.machine || machine, 40).toUpperCase(),
      minPerMinute: Math.max(0, number(raw.minPerMinute)),
      maxPerMinute: Math.max(0, number(raw.maxPerMinute)),
      updatedAt: raw.updatedAt || ''
    };
  }

  function machineRateFor(rates = {}, machine = '') {
    const code = text(machine, 40).toUpperCase(); const fallback = DEFAULT_MACHINE_RATES[code] || { machine: code, minPerMinute: 0, maxPerMinute: 0 };
    const entry = rates?.[safeKey(code)] || rates?.[code];
    const configured = entry && (!DEFAULT_MACHINE_RATES[code] || Number(entry.updatedAt) >= SHIFT_COST_EFFECTIVE_AT) ? entry : null;
    return normalizeMachineRate(configured || fallback, code);
  }

  function validateMachineRates(rawRates = {}) {
    const value = {}; const errors = [];
    MACHINES.forEach(machine => {
      const explicit = rawRates?.[safeKey(machine.code)] || rawRates?.[machine.code];
      const rate = explicit ? normalizeMachineRate(explicit, machine.code) : machineRateFor({}, machine.code); const label = machine.name;
      if (explicit && (!Number.isFinite(Number(explicit.minPerMinute)) || !Number.isFinite(Number(explicit.maxPerMinute)))) errors.push(`${label}: valid per-minute rates are required.`);
      if (explicit && (Number(explicit.minPerMinute) < 0 || Number(explicit.maxPerMinute) < 0)) errors.push(`${label}: rates cannot be negative.`);
      if ((rate.minPerMinute === 0) !== (rate.maxPerMinute === 0)) errors.push(`${label}: set both minimum and maximum, or keep both zero.`);
      if (rate.maxPerMinute > 0 && rate.maxPerMinute < rate.minPerMinute) errors.push(`${label}: maximum rate cannot be below minimum rate.`);
      value[safeKey(machine.code)] = rate;
    });
    return { ok: errors.length === 0, errors, value };
  }

  function partRateAnalysis(raw = {}, machineRates) {
    const machine = text(raw.machine, 40).toUpperCase(); const cycleMinutes = Math.max(0, number(raw.cycleMinutes)); const sideRate = Math.max(0, number(raw.sideRate));
    const snapshotAvailable = machineRates == null && (text(raw.rateCalculatedBy, 20).toUpperCase() === 'SERVER' || number(raw.machineRateMin) > 0 || number(raw.machineRateMax) > 0);
    const rate = snapshotAvailable ? normalizeMachineRate({ machine, minPerMinute: raw.machineRateMin, maxPerMinute: raw.machineRateMax }, machine) : machineRateFor(machineRates || {}, machine);
    const configured = rate.minPerMinute > 0 && rate.maxPerMinute >= rate.minPerMinute;
    const estimatedCostMin = configured ? cycleMinutes * rate.minPerMinute : 0; const estimatedCostMax = configured ? cycleMinutes * rate.maxPerMinute : 0;
    let rateStatus = 'RATE NOT SET';
    if (configured && cycleMinutes <= 0) rateStatus = 'CYCLE NOT SET';
    else if (configured && sideRate <= 0) rateStatus = 'QUOTE NOT SET';
    else if (configured && rate.minPerMinute === rate.maxPerMinute && Math.abs(sideRate - estimatedCostMax) < 1e-8) rateStatus = 'BREAK-EVEN';
    else if (configured && sideRate >= estimatedCostMax) rateStatus = 'PROFIT';
    else if (configured && sideRate >= estimatedCostMin) rateStatus = 'BORDERLINE';
    else if (configured) rateStatus = 'NOT SUITABLE';
    return { sideRate, machineRateMin: rate.minPerMinute, machineRateMax: rate.maxPerMinute, estimatedCostMin, estimatedCostMax, estimatedProfitMin: sideRate - estimatedCostMax, estimatedProfitMax: sideRate - estimatedCostMin, rateStatus };
  }

  function cyclePerformance(estimatedValue, actualValue) {
    const estimatedCycleMinutes = Math.max(0, number(estimatedValue)); const actualCycleMinutes = Math.max(0, number(actualValue));
    if (!(estimatedCycleMinutes > 0) || !(actualCycleMinutes > 0)) return { estimatedCycleMinutes, actualCycleMinutes, varianceMinutes: 0, variancePercent: 0, status: 'NOT RECORDED', improvementRequired: false };
    const varianceMinutes = actualCycleMinutes - estimatedCycleMinutes; const variancePercent = varianceMinutes / estimatedCycleMinutes * 100;
    const status = variancePercent <= 0 ? 'BETTER' : variancePercent <= 5 ? 'ON TARGET' : variancePercent <= 15 ? 'WATCH' : 'IMPROVEMENT REQUIRED';
    return { estimatedCycleMinutes, actualCycleMinutes, varianceMinutes, variancePercent, status, improvementRequired: status === 'IMPROVEMENT REQUIRED' };
  }

  function jobPlanningEstimate(raw = {}, machineRates = {}, inserts = {}) {
    const quantity = Math.max(0, Math.trunc(number(raw.quantity))); const availableMinutesPerDay = Math.max(1, number(raw.availableMinutesPerDay, 480)); const efficiencyPercent = Math.min(100, Math.max(1, number(raw.efficiencyPercent, 85))); const efficiency = efficiencyPercent / 100;
    const missing = []; const findInsert = sku => inserts?.[safeKey(sku)] || inserts?.[sku] || objectValues(inserts).find(row => text(row?.sku, 80).toUpperCase() === sku);
    if (!(quantity > 0)) missing.push('Quantity');
    const operations = asArray(raw.operations).slice(0, 4).map((source, index) => {
      const operation = normalizeOperation(source, index); const setupMinutes = Math.max(0, number(source.setupMinutes)); const runMinutes = quantity * operation.cycleMinutes; const elapsedMinutes = setupMinutes + (runMinutes / efficiency); const plannedDays = elapsedMinutes / availableMinutesPerDay; const rate = machineRateFor(machineRates, operation.machine); const rateReady = rate.minPerMinute > 0 && rate.maxPerMinute >= rate.minPerMinute;
      const machineCostMin = rateReady ? (setupMinutes + runMinutes) * rate.minPerMinute : 0; const machineCostMax = rateReady ? (setupMinutes + runMinutes) * rate.maxPerMinute : 0;
      const insertSku = text(source.insertSku, 80).toUpperCase(); const insert = insertSku ? findInsert(insertSku) : null; const edgesPerInsert = insert ? Math.max(0, Math.trunc(number(insert.edgesPerInsert))) : 0; const expectedPartsPerEdge = insert ? Math.max(0, Math.trunc(number(insert.expectedPartsPerEdge))) : 0; const partsPerInsert = edgesPerInsert * expectedPartsPerEdge; const requiredInserts = insertSku && partsPerInsert > 0 ? Math.ceil(quantity / partsPerInsert) : 0; const insertCost = requiredInserts * Math.max(0, number(insert?.unitValue));
      const toolName = text(source.toolName, 120); const holderName = text(source.holderName, 120); const toolQuantity = Math.max(0, Math.trunc(number(source.toolQuantity))); const toolUnitCost = Math.max(0, number(source.toolUnitCost)); const toolCost = toolQuantity * toolUnitCost; const quoteValue = quantity * operation.customerRate; const rowMissing = [];
      if (!operation.machine) rowMissing.push('Machine'); if (!(operation.cycleMinutes > 0)) rowMissing.push('Cycle'); if (!rateReady) rowMissing.push('Machine rate'); if (insertSku && !insert) rowMissing.push('Insert master'); if (insertSku && insert && !(partsPerInsert > 0)) rowMissing.push('Insert edge-life target'); if (toolName && !(toolQuantity > 0)) rowMissing.push('Tool quantity'); if (toolQuantity > 0 && !toolName) rowMissing.push('Tool name'); if (toolQuantity > 0 && !(toolUnitCost > 0)) rowMissing.push('Tool cost'); if (!(operation.customerRate > 0)) rowMissing.push('Customer rate');
      rowMissing.forEach(label => missing.push(`Side ${operation.number}: ${label}`));
      return { ...operation, setupMinutes, toolName, holderName, toolQuantity, toolUnitCost, insertSku, insertName: text(insert?.name, 120), edgesPerInsert, expectedPartsPerEdge, partsPerInsert, requiredInserts, insertCost, runMinutes, elapsedMinutes, plannedDays, machineRateMin: rate.minPerMinute, machineRateMax: rate.maxPerMinute, machineCostMin, machineCostMax, toolCost, quoteValue, totalCostMin: machineCostMin, totalCostMax: machineCostMax, missing: rowMissing };
    });
    if (!operations.length) missing.push('At least one Side / operation');
    const totals = operations.reduce((sum, row) => { sum.setupMinutes += row.setupMinutes; sum.runMinutes += row.runMinutes; sum.elapsedMinutes += row.elapsedMinutes; sum.plannedDays += row.plannedDays; sum.machineCostMin += row.machineCostMin; sum.machineCostMax += row.machineCostMax; sum.insertCost += row.insertCost; sum.toolCost += row.toolCost; sum.quoteValue += row.quoteValue; return sum; }, { setupMinutes: 0, runMinutes: 0, elapsedMinutes: 0, plannedDays: 0, machineCostMin: 0, machineCostMax: 0, insertCost: 0, toolCost: 0, quoteValue: 0 });
    totals.totalCostMin = totals.machineCostMin; totals.totalCostMax = totals.machineCostMax; totals.marginMin = totals.quoteValue - totals.totalCostMax; totals.marginMax = totals.quoteValue - totals.totalCostMin;
    const uniqueMissing = [...new Set(missing)]; const costingMissing = uniqueMissing.filter(x => !/: (Insert master|Insert edge-life target|Tool quantity|Tool name|Tool cost)$/.test(x)); const decision = costingMissing.length ? 'NEEDS DATA' : Math.abs(totals.quoteValue-totals.totalCostMax)<1e-8 && totals.totalCostMin===totals.totalCostMax ? 'BREAK-EVEN' : totals.quoteValue >= totals.totalCostMax ? 'PROFIT' : totals.quoteValue >= totals.totalCostMin ? 'BORDERLINE' : 'NOT SUITABLE';
    return { quantity, availableMinutesPerDay, efficiencyPercent, operations, totals, missing: uniqueMissing, ready: uniqueMissing.length === 0, decision };
  }

  function normalizeOperation(raw = {}, index = 0) {
    const state = text(raw.state, 20).toUpperCase();
    const performance = cyclePerformance(raw.cycleMinutes, raw.actualCycleMinutes);
    const cycleInputUnit=raw.cycleInputUnit==='SECONDS'?'SECONDS':'MINUTES';
    const cycleMinutes=Math.max(0,number(raw.cycleMinutes));
    const entered=number(raw.cycleInputValue,cycleInputUnit==='SECONDS'?cycleMinutes*60:cycleMinutes);
    return { number: Number(raw.number) || index + 1, name: text(raw.name || `HEAD / SIDE ${index + 1}`, 80), machine: text(raw.machine, 40).toUpperCase(), cycleMinutes, cycleInputUnit, cycleInputValue:Math.max(0,entered), setupMinutes: Math.max(0, number(raw.setupMinutes)), rpm: Math.max(0, Math.trunc(number(raw.rpm))), programNo: text(raw.programNo, 80).toUpperCase(), customerRate: Math.max(0, number(raw.customerRate)), toolName: text(raw.toolName, 120), holderName: text(raw.holderName, 120), toolQuantity: Math.max(0, Math.trunc(number(raw.toolQuantity))), toolUnitCost: Math.max(0, number(raw.toolUnitCost)), insertSku: text(raw.insertSku, 80).toUpperCase(), state: OPERATION_STATES.includes(state) ? state : 'PENDING', operatorCode: text(raw.operatorCode, 80).toUpperCase(), operatorUid: text(raw.operatorUid, 180), startedAt: Math.max(0, number(raw.startedAt)), completedAt: Math.max(0, number(raw.completedAt)), completedQty: Math.max(0, Math.trunc(number(raw.completedQty))), actualCycleMinutes: performance.actualCycleMinutes, cycleVarianceMinutes: number(raw.cycleVarianceMinutes, performance.varianceMinutes), cycleVariancePercent: number(raw.cycleVariancePercent, performance.variancePercent), cycleStatus: text(raw.cycleStatus || performance.status, 40).toUpperCase() };
  }

  function normalizeProductionBatch(raw = {}) {
    const operationCount = Math.min(10, Math.max(1, Math.trunc(number(raw.operationCount, asArray(raw.operations).length || 1)))); const source = asArray(raw.operations); const operations = Array.from({ length: operationCount }, (_, index) => normalizeOperation(source[index] || { number: index + 1 }, index));
    return { batchId: text(raw.batchId, 180), estimateId: text(raw.estimateId, 180), companyId: text(raw.companyId, 180), companyName: text(raw.companyName, 120), jobMasterId: text(raw.jobMasterId, 180), jobName: text(raw.jobName, 120), partNo: text(raw.partNo, 100).toUpperCase(), poNumber: text(raw.poNumber, 100).toUpperCase(), drawingId: text(raw.drawingId, 180), drawingNo: text(raw.drawingNo, 100).toUpperCase(), drawingRevision: text(raw.drawingRevision, 40).toUpperCase(), drawingStoragePath: text(raw.drawingStoragePath, 500), machineDispatch: raw.machineDispatch === true, assignedOperatorUid: text(raw.assignedOperatorUid, 180), assignedOperatorCode: text(raw.assignedOperatorCode, 80).toUpperCase(), assignedOperatorName: text(raw.assignedOperatorName, 120), targetQty: Math.max(0, Math.trunc(number(raw.targetQty))), dueDate: text(raw.dueDate, 10), operationCount, operations, requireActualCycle: raw.requireActualCycle === true, inspectionComplete: raw.inspectionComplete === true, oilingComplete: raw.oilingComplete === true, packingComplete: raw.packingComplete === true, dispatchReady: raw.dispatchReady === true, hold: raw.hold === true, active: raw.active !== false, createdAt: raw.createdAt || '', updatedAt: raw.updatedAt || '' };
  }

  // Publish only the fields needed on Operator screens, not quote/rate or cost records.
  function operatorBatchView(raw) {
    const row = normalizeProductionBatch(raw);
    const keys = ['batchId','companyId','companyName','jobMasterId','jobName','partNo','poNumber','drawingNo','drawingRevision','drawingStoragePath','assignedOperatorUid','targetQty','dueDate','operationCount','requireActualCycle','inspectionComplete','oilingComplete','packingComplete','dispatchReady','hold','active','createdAt','updatedAt'];
    const opKeys = ['number','name','machine','cycleMinutes','cycleInputUnit','cycleInputValue','rpm','programNo','state','operatorUid','startedAt','completedAt','completedQty','actualCycleMinutes'];
    const pick = (input, fields) => Object.fromEntries(fields.map(key => [key, input[key]]));
    return { ...pick(row, keys), operations: row.operations.map(operation => pick(operation, opKeys)) };
  }

  // Safe projection for any active operator using the Daily Report. No prices,
  // employee identifiers or drawing storage paths are published here.
  function machineReportBatch(raw) {
    const row=normalizeProductionBatch(raw);
    if(!row.active||row.dispatchReady||!row.batchId||!row.targetQty||!row.operations.every(op=>MACHINES.some(m=>m.code===op.machine))) return null;
    const fields=['batchId','companyName','jobName','partNo','drawingNo','drawingRevision','targetQty','hold','active'];
    const sideFields=['number','machine','state','completedQty','cycleMinutes','rpm','actualCycleMinutes'];
    const pick=(x,keys)=>Object.fromEntries(keys.map(k=>[k,x[k]]));
    return {...pick(row,fields),machineDispatch:true,operations:row.operations.map(op=>pick(op,sideFields))};
  }

  function batchAssignmentUpdates(next, previousUid = '', patch = null) {
    const validKey = key => typeof key === 'string' && key && key.length <= 180 && !/[.#$\[\]/\x00-\x1f\x7f]/.test(key);
    const id = next?.batchId;
    const uid = next?.assignedOperatorUid;
    if (!validKey(id) || (uid && !validKey(uid)) || (previousUid && !validKey(previousUid))) throw new Error('Invalid batch or operator assignment.');
    const updates = {};
    const canonicalPath = `productionBatches/${id}`;
    if (patch) Object.entries(patch).forEach(([key, value]) => { updates[`${canonicalPath}/${key}`] = value; });
    else updates[canonicalPath] = next;
    if (next.machineDispatch === true) updates[`machineReportBatches/${id}`] = machineReportBatch(next);
    if (previousUid && previousUid !== uid) updates[`operatorAssignments/${previousUid}/${id}`] = null;
    if (uid) updates[`operatorAssignments/${uid}/${id}`] = operatorBatchView(next);
    return updates;
  }

  function productionBatchStatus(raw = {}) {
    const batch = normalizeProductionBatch(raw); const operations = batch.operations;
    if (batch.hold) return 'ON HOLD';
    if (batch.dispatchReady && operations.every(row => row.state === 'COMPLETE') && batch.inspectionComplete && batch.oilingComplete && batch.packingComplete) return 'DISPATCH READY';
    if (operations.every(row => row.state === 'COMPLETE')) return batch.inspectionComplete && batch.oilingComplete && batch.packingComplete ? 'FINAL PROCESS COMPLETE' : 'MACHINING COMPLETE';
    const running = operations.find(row => row.state === 'RUNNING'); if (running) return `HEAD ${running.number} RUNNING`;
    const completed = operations.filter(row => row.state === 'COMPLETE'); return completed.length ? `HEAD ${completed.at(-1).number} COMPLETE · HEAD ${completed.length + 1} PENDING` : 'PENDING';
  }

  function activeBatchOperation(raw = {}) {
    const batch = normalizeProductionBatch(raw);
    if (!batch.batchId || batch.active === false || batch.dispatchReady) return null;
    return batch.operations.find(operation => operation.state === 'RUNNING') || batch.operations.find(operation => operation.state === 'PENDING') || null;
  }

  function operatorMachineLoad(rawBatches = {}, operatorUid = '') {
    const uid = text(operatorUid, 180); const groups = new Map();
    asArray(rawBatches).map(normalizeProductionBatch).filter(batch => batch.active !== false && !batch.dispatchReady && (!uid || batch.assignedOperatorUid === uid)).forEach(batch => {
      const operation = activeBatchOperation(batch); if (!operation?.machine) return;
      const current = groups.get(operation.machine) || { machine: operation.machine, batchIds: [], jobs: [], targetCycles: [], running: false };
      current.batchIds.push(batch.batchId); current.jobs.push(`${batch.jobName || batch.partNo} · ${operation.name}`); current.targetCycles.push(operation.cycleMinutes); current.running = current.running || operation.state === 'RUNNING'; groups.set(operation.machine, current);
    });
    const machines = [...groups.values()].sort((a, b) => a.machine.localeCompare(b.machine)); const machineCodes = machines.map(row => row.machine); const machineCount = machineCodes.length;
    return { operatorUid: uid, machineCount, machineCodes, machines, maxMachines: MAX_OPERATOR_MACHINES, status: machineCount > MAX_OPERATOR_MACHINES ? 'OVERLOAD' : machineCount === 2 ? '2 MACHINES' : machineCount === 1 ? '1 MACHINE' : 'NO ACTIVE MACHINE' };
  }

  function validateOperatorMachineAssignment(rawBatches = {}, rawCandidate = {}, operatorUid = '') {
    const uid = text(operatorUid || rawCandidate.assignedOperatorUid, 180); const candidate = normalizeProductionBatch({ ...rawCandidate, assignedOperatorUid: uid });
    const existing = asArray(rawBatches).map(normalizeProductionBatch).filter(batch => batch.batchId !== candidate.batchId); const load = operatorMachineLoad([...existing, candidate], uid); const errors = [];
    if (!uid) errors.push('Operator is required.'); if (load.machineCount > MAX_OPERATOR_MACHINES) errors.push(`ஒரு operator-க்கு ஒரே நேரத்தில் அதிகபட்சம் ${MAX_OPERATOR_MACHINES} active machines மட்டும்.`);
    return { ok: errors.length === 0, errors, load };
  }

  function validateOperatorConcurrentStart(rawBatches = {}, batchIdValue = '', operationNumberValue = 0, operatorUid = '') {
    const uid = text(operatorUid, 180); const batchId = text(batchIdValue, 180); const operationNumber = Number(operationNumberValue); const batches = asArray(rawBatches).map(normalizeProductionBatch); const candidateBatch = batches.find(batch => batch.batchId === batchId); const candidate = candidateBatch?.operations?.[operationNumber - 1]; const errors = [];
    if (!candidateBatch || candidateBatch.assignedOperatorUid !== uid || !candidate) errors.push('Assigned batch / operation is invalid.');
    const running = [];
    batches.filter(batch => batch.active !== false && batch.assignedOperatorUid === uid).forEach(batch => batch.operations.filter(operation => operation.state === 'RUNNING').forEach(operation => running.push({ batchId: batch.batchId, operationNumber: operation.number, machine: operation.machine })));
    if (candidate && running.some(row => row.machine === candidate.machine && (row.batchId !== batchId || row.operationNumber !== operationNumber))) errors.push(`${candidate.machine} ஏற்கனவே இந்த operator-க்கு RUNNING நிலையில் உள்ளது.`);
    const machineCodes = [...new Set(running.map(row => row.machine).concat(candidate?.machine || '').filter(Boolean))]; if (machineCodes.length > MAX_OPERATOR_MACHINES) errors.push(`மூன்றாவது machine Start செய்ய முடியாது. அதிகபட்சம் ${MAX_OPERATOR_MACHINES} machines மட்டும்.`);
    return { ok: errors.length === 0, errors, machineCodes, machineCount: machineCodes.length, maxMachines: MAX_OPERATOR_MACHINES };
  }

  function transitionProductionBatch(raw, actionValue, operationNumberValue, actor = {}, at = Date.now()) {
    const batch = normalizeProductionBatch(raw); const action = text(actionValue, 20).toUpperCase(); const operationNumber = Number(operationNumberValue); const error = message => ({ ok: false, error: message, value: null });
    if (!batch.batchId || batch.active === false) return error('Production batch is missing or inactive'); if (batch.assignedOperatorUid && batch.assignedOperatorUid !== text(actor.uid, 180)) return error('This production batch is assigned to another operator'); if (batch.hold) return error('Batch is on hold'); if (!['START', 'COMPLETE'].includes(action) || !Number.isInteger(operationNumber)) return error('Batch action or Head / Side number is invalid');
    const index = operationNumber - 1; const operation = batch.operations[index]; if (!operation) return error('Head / Side number is invalid');
    if (action === 'START') {
      if (operation.state !== 'PENDING') return error(`Head ${operationNumber} is not pending`); if (!batch.operations.slice(0, index).every(row => row.state === 'COMPLETE')) return error('Previous Head / Side must be complete first'); if (batch.operations.some(row => row.state === 'RUNNING')) return error('Another Head / Side is already running'); operation.state = 'RUNNING'; operation.operatorCode = text(actor.operatorCode, 80).toUpperCase(); operation.operatorUid = text(actor.uid, 180); operation.startedAt = number(at);
    } else {
      const completedQty = Number(actor.completedQty); const actualCycleMinutes = number(actor.actualCycleMinutes); if (operation.state !== 'RUNNING') return error(`Head ${operationNumber} is not running`); if (operation.operatorUid && operation.operatorUid !== text(actor.uid, 180)) return error('Only the operator who started this Head / Side can complete it'); if (batch.requireActualCycle && (!Number.isInteger(completedQty) || completedQty < 1 || !(actualCycleMinutes > 0))) return error('Completed quantity and actual cycle minutes are required'); operation.state = 'COMPLETE'; operation.operatorCode = text(actor.operatorCode, 80).toUpperCase(); operation.operatorUid = text(actor.uid, 180); operation.completedAt = number(at); if (Number.isInteger(completedQty) && completedQty > 0) operation.completedQty = completedQty; if (actualCycleMinutes > 0) { const performance = cyclePerformance(operation.cycleMinutes, actualCycleMinutes); operation.actualCycleMinutes = performance.actualCycleMinutes; operation.cycleVarianceMinutes = performance.varianceMinutes; operation.cycleVariancePercent = performance.variancePercent; operation.cycleStatus = performance.status; }
    }
    const value = { ...(raw || {}), operations: batch.operations, operationCount: batch.operationCount, updatedAt: number(at), lastOperatorCode: text(actor.operatorCode, 80).toUpperCase(), lastOperatorUid: text(actor.uid, 180) }; value.status = productionBatchStatus(value); return { ok: true, error: '', value, operation: value.operations[index] };
  }

  function drawingSuggestions(textValue = '') {
    const source = text(textValue, 12000).replace(/\r/g, ''); const upper = source.toUpperCase();
    const operationNumbers = [...upper.matchAll(/(?:OP(?:ERATION)?|SETUP|SIDE|HEAD)\s*[-:#]?\s*([1-4])\b/g)].map(match => Number(match[1]));
    const ordinalHits = [/(?:FIRST|1ST)\s+(?:OP|OPERATION|SETUP|SIDE|HEAD)/, /(?:SECOND|2ND)\s+(?:OP|OPERATION|SETUP|SIDE|HEAD)/, /(?:THIRD|3RD)\s+(?:OP|OPERATION|SETUP|SIDE|HEAD)/, /(?:FOURTH|4TH)\s+(?:OP|OPERATION|SETUP|SIDE|HEAD)/].map((pattern, index) => pattern.test(upper) ? index + 1 : 0).filter(Boolean);
    const suggestedOperationCount = Math.min(10, Math.max(1, ...operationNumbers, ...ordinalHits)); const dimensions = []; const seen = new Set();
    const patterns = [/(?:Ø|⌀|DIA\.?\s*)\s*([0-9]+(?:\.[0-9]+)?)\s*(?:±|\+\/-)\s*([0-9]+(?:\.[0-9]+)?)/gi, /\b([0-9]+(?:\.[0-9]+)?)\s*(?:±|\+\/-)\s*([0-9]+(?:\.[0-9]+)?)/gi, /\b([0-9]+(?:\.[0-9]+)?)\s*\+\s*([0-9]+(?:\.[0-9]+)?)\s*\/\s*-\s*([0-9]+(?:\.[0-9]+)?)/gi];
    patterns.forEach((pattern, patternIndex) => { for (const match of upper.matchAll(pattern)) { const callout = match[0].replace(/\s+/g, ' '); const nominal = number(match[1]); const plus = number(match[2]); const minus = patternIndex === 2 ? number(match[3]) : plus; const key = `${nominal}|${plus}|${minus}`; if (seen.has(key) || dimensions.length >= 100) continue; seen.add(key); dimensions.push({ number: dimensions.length + 1, callout, nominal, upperTolerance: plus, lowerTolerance: -minus, source: 'OCR_SUGGESTION' }); } });
    const drawingNo = upper.match(/(?:DRAWING|DRG)\s*(?:NO|NUMBER|#)?\s*[:.-]?\s*([A-Z0-9][A-Z0-9._/-]{2,})/)?.[1] || ''; const revision = upper.match(/(?:REV(?:ISION)?)\s*[:.-]?\s*([A-Z0-9]{1,10})/)?.[1] || '';
    return { suggestedOperationCount, operationConfidence: operationNumbers.length || ordinalHits.length ? 'MEDIUM' : 'LOW', drawingNo, revision, dimensions, rawText: source };
  }

  function normalizeInsert(raw = {}) {
    const mode = ISSUE_MODES.includes(raw.issueMode) ? raw.issueMode : 'ONE_PIECE';
    return {
      sku: text(raw.sku || raw.code, 80).toUpperCase(),
      name: text(raw.name, 120),
      brand: text(raw.brand, 80),
      grade: text(raw.grade, 80),
      size: text(raw.size, 40),
      rackId: text(raw.rackId, 40).toUpperCase(),
      channelId: text(raw.channelId, 40).toUpperCase(),
      issueMode: mode,
      packSize: mode === 'ONE_PIECE' ? 1 : Math.max(1, number(raw.packSize, 1)),
      edgesPerInsert: Math.max(1, number(raw.edgesPerInsert, 1)),
      expectedPartsPerEdge: Math.max(0, number(raw.expectedPartsPerEdge != null ? raw.expectedPartsPerEdge : raw.expectedJobsPerEdge)),
      unitValue: Math.max(0, number(raw.unitValue != null ? raw.unitValue : raw.value)),
      reorderLevel: Math.max(0, number(raw.reorderLevel != null ? raw.reorderLevel : raw.min)),
      active: raw.active !== false,
      updatedAt: raw.updatedAt || nowIso()
    };
  }

  function validateInsert(raw) {
    const insert = normalizeInsert(raw);
    const errors = [];
    if (!insert.sku) errors.push('Full SKU / insert code is required.');
    if (!insert.name) errors.push('Insert name is required.');
    if (!insert.rackId) errors.push('Rack ID is required.');
    if (!insert.channelId) errors.push('Channel ID is required.');
    if (!ISSUE_MODES.includes(insert.issueMode)) errors.push('Issue mode is invalid.');
    if (!Number.isInteger(insert.packSize) || insert.packSize < 1) errors.push('Pack size must be a whole number.');
    if (!Number.isInteger(insert.edgesPerInsert) || insert.edgesPerInsert < 1) errors.push('Edges per insert must be a whole number.');
    if (!Number.isInteger(insert.expectedPartsPerEdge) || insert.expectedPartsPerEdge < 0) errors.push('Expected good parts per edge must be a whole number.');
    if (!Number.isInteger(insert.reorderLevel) || insert.reorderLevel < 0) errors.push('Reorder level must be a whole number.');
    return { ok: errors.length === 0, errors, value: insert };
  }

  function ledgerDeltaAt(ledger, sku, asOfDate = '9999-12-31') {
    const target = text(sku, 80).toUpperCase();
    return objectValues(ledger).reduce((total, row) => {
      if (!row || text(row.sku, 80).toUpperCase() !== target || row.status === 'VOID') return total;
      const effectiveDate = text(row.effectiveDate || row.date || String(row.createdAt || '').slice(0, 10), 10);
      if (effectiveDate && effectiveDate <= asOfDate) return total + number(row.delta);
      return total;
    }, 0);
  }

  function availableStock(inventory, ledger, sku, asOfDate) {
    const key = safeKey(text(sku, 80).toUpperCase());
    if (asOfDate) return ledgerDeltaAt(ledger, sku, asOfDate);
    return Math.max(0, number((inventory || {})[key]?.available));
  }

  function validMonthKey(value) {
    return /^\d{4}-(0[1-9]|1[0-2])$/.test(text(value, 7));
  }

  function monthKey(value = new Date()) {
    if (typeof value === 'string' && validMonthKey(value.slice(0, 7))) return value.slice(0, 7);
    const date = value instanceof Date ? value : new Date(value);
    if (Number.isNaN(date.getTime())) return monthKey(new Date());
    return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}`;
  }

  function monthKeysEnding(endValue, countValue = 12) {
    const end = validMonthKey(String(endValue || '').slice(0, 7)) ? String(endValue).slice(0, 7) : monthKey();
    const count = Math.min(60, Math.max(1, Math.trunc(number(countValue, 12)))); const [year, month] = end.split('-').map(Number);
    return Array.from({ length: count }, (_, index) => {
      const date = new Date(Date.UTC(year, month - count + index, 1));
      return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}`;
    });
  }

  function normalizeCompanyProfile(raw = {}) {
    return {
      companyName: text(raw.companyName, 120), legalName: text(raw.legalName, 160), gstin: text(raw.gstin, 20).toUpperCase(),
      contactPerson: text(raw.contactPerson, 120), phone: text(raw.phone, 30), email: text(raw.email, 160).toLowerCase(), address: text(raw.address, 500),
      establishedDate: validIsoDate(raw.establishedDate) ? text(raw.establishedDate, 10) : '', monthlyTargetRevenue: Math.max(0, number(raw.monthlyTargetRevenue)), updatedAt: raw.updatedAt || ''
    };
  }

  function normalizeMonthlyTurnover(raw = {}, key = '') {
    const month = validMonthKey(raw.month) ? text(raw.month, 7) : validMonthKey(key) ? text(key, 7) : '';
    return { month, turnover: Math.max(0, number(raw.turnover)), target: Math.max(0, number(raw.target)), note: text(raw.note, 200), updatedAt: raw.updatedAt || '' };
  }

  function issueBusinessDate(raw = {}) {
    const explicit = text(raw.issuedDate || raw.issuedAtIso, 30).slice(0, 10); if (validIsoDate(explicit)) return explicit;
    const stamp = number(raw.issuedAt); return stamp > 0 ? today(new Date(stamp)) : '';
  }

  function consumedIssueQuantity(raw = {}) {
    const issued = Math.max(0, number(raw.quantity));
    if (text(raw.status, 20).toUpperCase() === 'CLOSED' && raw.consumedQuantity != null) return Math.min(issued, Math.max(0, number(raw.consumedQuantity)));
    return issued;
  }

  function dashboardBusinessMetrics(raw = {}) {
    const date = validIsoDate(raw.date) ? text(raw.date, 10) : today(); const inserts = objectValues(raw.inserts); const allReports = asArray(raw.reports); const reports = allReports.filter(row => text(row.date, 10) === date); const issues = objectValues(raw.issues).filter(row => issueBusinessDate(row) === date); const operators = objectValues(raw.operators).filter(row => row.active !== false);
    let totalInsertQuantity = 0; let totalInsertValue = 0;
    inserts.forEach(insert => { const quantity = Math.max(0, availableStock(raw.inventory, raw.ledger, insert.sku, date)); totalInsertQuantity += quantity; totalInsertValue += quantity * Math.max(0, number(insert.unitValue)); });
    const usedInsertQuantity = issues.reduce((sum, row) => sum + consumedIssueQuantity(row), 0); const usedInsertValue = issues.reduce((sum, row) => sum + consumedIssueQuantity(row) * Math.max(0, number(row.unitValue)), 0);
    const production = reports.reduce((sum, report) => { const totals = reportTotals(report); sum.good += totals.good; sum.actual += totals.actual; sum.target += totals.target; sum.revenue += totals.todayRevenue; sum.costMax += totals.todayCostMax; sum.profitableJobs += totals.profitableJobs; sum.borderlineJobs += totals.borderlineJobs; sum.notSuitableJobs += totals.notSuitableJobs; sum.rateIncompleteJobs += totals.rateIncompleteJobs; return sum; }, { good: 0, actual: 0, target: 0, revenue: 0, costMax: 0, profitableJobs: 0, borderlineJobs: 0, notSuitableJobs: 0, rateIncompleteJobs: 0 });
    const shiftCode = row => text(row.shift, 10).toUpperCase();
    const operatorCode = row => text(row.code || row.operatorCode, 80).toUpperCase();
    const summarizeReports = rows => {
      const totals = rows.reduce((sum, report) => {
        const value = reportTotals(report);
        sum.target += value.target; sum.actual += value.actual; sum.comparableActual+=value.comparableActual;
        return sum;
      }, { target: 0, actual: 0, comparableActual:0 });
      return {
        ...totals, reports: rows.length,
        submittedOperators: new Set(rows.map(row => text(row.operatorCode, 80).toUpperCase()).filter(Boolean)).size,
        percentage: totals.target > 0 ? totals.comparableActual / totals.target * 100 : null
      };
    };
    const shifts = ['A', 'B'];
    const shiftPerformance = Object.fromEntries(shifts.map(shift => {
      const rows = reports.filter(row => shiftCode(row) === shift);
      const activeOperators = new Set(operators.filter(row => shiftCode(row) === shift).map(operatorCode).filter(Boolean)).size;
      return [shift, { shift, activeOperators, ...summarizeReports(rows) }];
    }));
    const combinedShiftPerformance = summarizeReports(reports.filter(row => shifts.includes(shiftCode(row))));
    const operatorGroups = new Map();
    const emptyOperator = (code, name = '', shift = '', active = false) => ({
      code, name, shift, active, target: 0, actual: 0, comparableActual:0, insertQuantity: 0, insertValue: 0, reports: 0, reportShifts: new Set()
    });
    operators.forEach(row => {
      const code = operatorCode(row);
      if (code) operatorGroups.set(code, emptyOperator(code, text(row.name || row.displayName, 120), shiftCode(row), true));
    });
    reports.forEach(report => {
      const code = text(report.operatorCode, 80).toUpperCase();
      if (!code) return;
      const current = operatorGroups.get(code) || emptyOperator(code);
      const totals = reportTotals(report);
      current.target += totals.target; current.actual += totals.actual; current.comparableActual+=totals.comparableActual; current.reports += 1;
      if (!current.name) current.name = text(report.operatorName, 120);
      if (shifts.includes(shiftCode(report))) current.reportShifts.add(shiftCode(report));
      operatorGroups.set(code, current);
    });
    issues.forEach(issue => {
      const code = text(issue.operatorCode, 80).toUpperCase();
      if (!code) return;
      const current = operatorGroups.get(code) || emptyOperator(code);
      const quantity = consumedIssueQuantity(issue);
      current.insertQuantity += quantity; current.insertValue += quantity * Math.max(0, number(issue.unitValue));
      operatorGroups.set(code, current);
    });
    const operatorPerformance = [...operatorGroups.values()].map(({ reportShifts, ...row }) => ({
      ...row, shift: row.reports ? shifts.filter(shift => reportShifts.has(shift)).join(' / ') : row.shift,
      percentage: row.target > 0 ? row.comparableActual / row.target * 100 : null
    })).sort((a, b) => (b.percentage ?? -1) - (a.percentage ?? -1) || a.code.localeCompare(b.code));
    const totalRevenue = allReports.reduce((sum, report) => sum + reportTotals(report).todayRevenue, 0);
    return { date, totalInsertQuantity, totalInsertValue, usedInsertQuantity, usedInsertValue, totalRevenue, activeOperatorCount: operators.length, reportCount: reports.length, production, shiftPerformance, combinedShiftPerformance, operatorPerformance };
  }

  function monthlyBusinessPerformance(rawReports = [], rawTurnover = {}, endValue = '', countValue = 12, fallbackTargetValue = 0) {
    const months = monthKeysEnding(endValue, countValue); const reports = asArray(rawReports); const fallbackTarget = Math.max(0, number(fallbackTargetValue));
    const manualByMonth = new Map(Object.entries(rawTurnover || {}).map(([key, row]) => { const normalized = normalizeMonthlyTurnover(row, key); return [normalized.month, { normalized, confirmed: Boolean(normalized.month && row && row.turnover !== '' && row.turnover != null) }]; }).filter(([key]) => key));
    const productionByMonth = new Map(); reports.forEach(report => { const key = text(report.date, 10).slice(0, 7); if (!validMonthKey(key)) return; productionByMonth.set(key, number(productionByMonth.get(key)) + reportTotals(report).todayRevenue); });
    const rows = months.map(key => { const manual = manualByMonth.get(key); const productionRevenue = Math.max(0, number(productionByMonth.get(key))); const confirmedTurnover = manual?.confirmed ? manual.normalized.turnover : null; const turnover = confirmedTurnover == null ? productionRevenue : confirmedTurnover; const target = manual?.normalized.target > 0 ? manual.normalized.target : fallbackTarget; const [year, month] = key.split('-').map(Number); const label = new Intl.DateTimeFormat('en-IN', { month: 'short', year: '2-digit', timeZone: 'UTC' }).format(new Date(Date.UTC(year, month - 1, 1))); return { month: key, label, productionRevenue, confirmedTurnover, turnover, target, note: manual?.normalized.note || '', source: confirmedTurnover == null ? 'PRODUCTION' : 'CONFIRMED', targetPercent: target > 0 ? turnover / target * 100 : 0, growthPercent: null }; });
    rows.forEach((row, index) => { if (!index) return; const previous = rows[index - 1].turnover; row.growthPercent = previous > 0 ? (row.turnover - previous) / previous * 100 : row.turnover > 0 ? null : 0; });
    const current = rows.at(-1) || null; const previous = rows.at(-2) || null; const lastSix = rows.slice(-6); const total = list => list.reduce((sum, row) => sum + row.turnover, 0);
    return { rows, current, previous, currentGrowthPercent: current?.growthPercent ?? null, sixMonthTotal: total(lastSix), sixMonthAverage: lastSix.length ? total(lastSix) / lastSix.length : 0, periodTotal: total(rows), periodAverage: rows.length ? total(rows) / rows.length : 0 };
  }

  function normalizeIssueRequest(raw = {}) {
    return {
      requestId: text(raw.requestId, 180),
      sku: text(raw.sku, 80).toUpperCase(),
      machine: text(raw.machine, 40).toUpperCase(),
      job: text(raw.job, 120),
      partNo: text(raw.partNo, 100),
      quantity: number(raw.quantity),
      ...(raw.edgeStartCount!=null?{edgeStartCount:counter(raw.edgeStartCount)}:{}),
      exceptionCode: text(raw.exceptionCode, 40).toUpperCase(),
      exceptionNote: text(raw.exceptionNote, 300),
      requestedAt: raw.requestedAt || nowIso()
    };
  }

  function counter(raw) {
    if (!/^[0-9]+$/.test(String(raw??'').trim())) return NaN;
    const n=Number(raw);
    return Number.isSafeInteger(n)&&n<=2147483647?n:NaN;
  }

  function validateIssueRequest(raw, insert, options = {}) {
    const request = normalizeIssueRequest(raw);
    const item = insert ? normalizeInsert(insert) : null;
    const errors = [];
    if (!request.requestId) errors.push('Request ID is missing.');
    if(request.edgeStartCount!=null&&!Number.isSafeInteger(request.edgeStartCount)) errors.push('Edge 1 Start Count: மிஷின் மானிட்டரில் உள்ள முழு எண்ணை கொடுங்க.');
    if (!item || !item.active) errors.push('Selected full SKU is missing or inactive.');
    if (!request.machine || !MACHINES.some(row => row.code === request.machine)) errors.push('Valid machine is required.');
    if (!request.job) errors.push('Job / component is required.');
    if (!request.partNo) errors.push('Part number is required.');
    if (!Number.isInteger(request.quantity) || request.quantity < 1) errors.push('Issue quantity must be a positive whole number.');
    if (item && item.issueMode === 'ONE_PIECE' && request.quantity !== 1) errors.push('One-piece SKU must dispense exactly one insert.');
    if (item && item.issueMode === 'MULTI_PIECE' && request.quantity > item.packSize) errors.push('Issue quantity exceeds the configured maximum.');
    if (request.exceptionCode && request.exceptionCode !== 'FIRST_SETUP') errors.push('Only FIRST SETUP is valid on a new issue request.');
    if (request.exceptionCode && !request.exceptionNote) errors.push('First setup note is required.');
    if (options.hasOpenIssue) errors.push('Previous insert must be resolved before a new issue.');
    if (item && Number.isFinite(options.available) && request.quantity > options.available) errors.push('Insufficient available stock.');
    return { ok: errors.length === 0, errors, value: request };
  }

  function normalizeReturnRequest(raw = {}) {
    return {
      requestId: text(raw.requestId, 180),
      issueId: text(raw.issueId, 180),
      action: text(raw.action, 40).toUpperCase(),
      ...(raw.fromEdge!=null?{fromEdge:Number(raw.fromEdge),edgeChangeReason:text(raw.edgeChangeReason,200)}:{}),
      ...(raw.edgeStartCount!=null||raw.edgeEndCount!=null?{edgeStartCount:counter(raw.edgeStartCount),edgeEndCount:counter(raw.edgeEndCount)}:{}),
      physicalReturnConfirmed: raw.physicalReturnConfirmed === true,
      exceptionCode: text(raw.exceptionCode, 40).toUpperCase(),
      exceptionNote: text(raw.exceptionNote, 300),
      unusedQty: number(raw.unusedQty),
      goodParts: number(raw.goodParts),
      rejectedParts: number(raw.rejectedParts),
      cuttingMinutes: number(raw.cuttingMinutes),
      edgesUsed: number(raw.edgesUsed, 1),
      requestedAt: raw.requestedAt || nowIso()
    };
  }

  function validateReturnRequest(raw, issue = {}) {
    const request = normalizeReturnRequest(raw);
    const errors = [];
    const issueQty = Math.max(1, Math.trunc(number(issue.quantity, 1)));
    const mode = ISSUE_MODES.includes(issue.issueMode) ? issue.issueMode : 'ONE_PIECE';
    if (!request.requestId || !request.issueId) errors.push('Return request and issue ID are required.');
    if (!RETURN_ACTIONS.includes(request.action)) errors.push('Return action is invalid.');
    if (!whole(request.goodParts) || !whole(request.rejectedParts)) errors.push('Part counts must be whole numbers.');
    if (!Number.isFinite(request.cuttingMinutes) || request.cuttingMinutes < 0) errors.push('Cutting minutes must be zero or higher.');
    if (!Number.isInteger(request.edgesUsed) || request.edgesUsed < 1) errors.push('Edges used must be a positive whole number.');
    if (request.action === 'INDEX' && request.edgesUsed !== 1) errors.push('INDEX must record exactly one completed edge.');
    if (!Number.isInteger(request.unusedQty) || request.unusedQty < 0 || request.unusedQty > issueQty) errors.push('Unused quantity cannot exceed issued quantity.');
    if (mode === 'ONE_PIECE' && request.unusedQty !== 0) errors.push('One-piece SKU cannot return usable stock.');
    if (request.action !== 'PART_USED_RETURN' && request.unusedQty !== 0) errors.push('Unused stock is allowed only for PART-USED RETURN.');
    if (request.unusedQty === issueQty && request.goodParts + request.rejectedParts > 0) errors.push('All issued pieces cannot be unused when produced parts are recorded.');
    if (request.action === 'INDEX' && (request.physicalReturnConfirmed || request.unusedQty > 0)) errors.push('INDEX keeps the same insert in the machine; do not record a physical/unused return.');
    if(request.fromEdge!=null){
      const edge=Number(issue.currentEdgeNumber);
      if(request.action!=='INDEX'||!whole(request.fromEdge)||request.fromEdge<1||request.fromEdge!==edge)
        errors.push('Edge ஏற்கெனவே மாறியிருக்கிறது. புதிய நிலையைப் பார்த்து மீண்டும் அனுப்புங்க.');
      if(Number(issue.expectedPartsPerEdge)>0&&request.goodParts<Number(issue.expectedPartsPerEdge)&&!request.edgeChangeReason)
        errors.push('எதிர்பார்த்த அளவுக்கு முன் Edge மாற்றுவதற்கான காரணத்தை எழுதுங்க.');
    }
    if(request.edgeStartCount!=null||request.edgeEndCount!=null){
      if(request.action!=='INDEX'||request.fromEdge==null||!Number.isSafeInteger(request.edgeStartCount)||
        !Number.isSafeInteger(request.edgeEndCount)||request.edgeEndCount<request.edgeStartCount)
        errors.push('Start / End Count சரிபாருங்க. End Count குறைவாக இருக்கக் கூடாது.');
      if(issue.currentEdgeStartCount!=null&&request.edgeStartCount!==issue.currentEdgeStartCount)
        errors.push('இந்த Edge-ன் Start Count மாறிவிட்டது. புதிய நிலையைப் பாருங்க.');
      if(request.goodParts+request.rejectedParts!==request.edgeEndCount-request.edgeStartCount)
        errors.push('நல்ல பீஸ் + Reject எண்ணிக்கை, End Count − Start Count உடன் பொருந்தணும்.');
    }else if(request.action==='INDEX'&&issue.currentEdgeStartCount!=null){
      errors.push('இந்த Edge-க்கு End Count அவசியம்.');
    }
    if (request.action === 'INDEX' && request.exceptionCode) errors.push('INDEX cannot use a return exception; keep the same insert and select the next edge.');
    const needsPhysical = request.action !== 'INDEX';
    if (needsPhysical && !request.physicalReturnConfirmed && !request.exceptionCode) errors.push('Physical old insert return or an approved exception is required.');
    if (request.exceptionCode && !EXCEPTION_CODES.includes(request.exceptionCode)) errors.push('Exception reason is invalid.');
    if (request.exceptionCode && !request.exceptionNote) errors.push('Exception note is required.');
    return {
      ok: errors.length === 0,
      errors,
      value: request,
      needsApproval: Boolean(request.exceptionCode)
    };
  }

  function lifeMetrics(raw = {}) {
    const good = Math.max(0, number(raw.goodParts));
    const rejected = Math.max(0, number(raw.rejectedParts));
    const minutes = Math.max(0, number(raw.cuttingMinutes));
    const edges = Math.max(1, number(raw.edgesUsed, 1));
    const quantity = Math.max(1, number(raw.quantity, 1));
    const consumedQuantity = Math.max(0, number(raw.consumedQuantity != null ? raw.consumedQuantity : quantity, quantity));
    const unitValue = Math.max(0, number(raw.unitValue));
    return {
      goodPartsPerEdge: good / edges,
      cuttingMinutesPerEdge: minutes / edges,
      totalPartsPerInsert: consumedQuantity > 0 ? (good + rejected) / consumedQuantity : 0,
      costPerGoodComponent: good > 0 && consumedQuantity > 0 ? (unitValue * consumedQuantity) / good : null
    };
  }

  function normalize12HourInput(value) {
    if (typeof value !== 'string') return null;
    const match = value.trim().match(/^(0?[1-9]|1[0-2])(?:[.:]([0-5][0-9]))?$/);
    return match ? `${match[1].padStart(2, '0')}:${match[2] || '00'}` : null;
  }

  function parse12HourTime(timeValue, periodValue) {
    const time = normalize12HourInput(timeValue);
    const period = typeof periodValue === 'string' ? periodValue.trim().toUpperCase() : '';
    if (!time || !['AM', 'PM'].includes(period)) return null;
    const hour = Number(time.slice(0, 2)) % 12 + (period === 'PM' ? 12 : 0);
    return hour * 60 + Number(time.slice(3));
  }

  function format12HourTime(timeValue, periodValue) {
    return parse12HourTime(timeValue, periodValue) == null ? '—' : `${normalize12HourInput(timeValue)} ${periodValue.trim().toUpperCase()}`;
  }

  function routeLabel(value) {
    const route = ROUTES.includes(value) ? value : 'NONE';
    return route === 'NONE' ? 'Not required' : route.replaceAll('_', ' → ');
  }

  function sideFields(raw = {}) {
    return [1, 2, 3, 4].map(side => {
      const route = text(raw[`side${side}Route`], 20).toUpperCase();
      return { side, route: ROUTES.includes(route) ? route : 'NONE', complete: raw[`side${side}Complete`] === true };
    });
  }

  function jobProcessStatus(raw = {}) {
    const required = sideFields(raw).filter(side => side.route !== 'NONE');
    return required.length > 0 && required.every(side => side.complete) ? 'JOB COMPLETE' : 'WORK RUNNING';
  }

  function jobSideSummary(raw = {}) {
    const configured = sideFields(raw).filter(side => side.route !== 'NONE');
    return configured.map(side => `S${side.side}: ${routeLabel(side.route)} ${side.complete ? '✓' : '…'}`).join(' | ') || 'No side routing';
  }

  function normalizePart(raw = {}, index = 0) {
    const side = text(raw.side, 12).toUpperCase();
    const capture = raw.screenCapture && typeof raw.screenCapture === 'object' ? raw.screenCapture : null;
    return {
      number: Number(raw.number) || index + 1,
      partNo: text(raw.partNo, 100).toUpperCase(),
      machine: text(raw.machine, 40).toUpperCase(),
      emergency: raw.emergency === true,
      plannedMachine: text(raw.plannedMachine, 40).toUpperCase(),
      emergencyReason: text(raw.emergencyReason, 200),
      side: PART_SIDES.includes(side) ? side : `SIDE-${Math.min(10, index + 1)}`,
      cycleMinutes: number(raw.cycleMinutes),
      estimatedCycleMinutes: Math.max(0, number(raw.estimatedCycleMinutes)),
      rpm: number(raw.rpm),
      programNo: text(raw.programNo, 80).toUpperCase(),
      sideRate: Math.max(0, number(raw.sideRate)),
      machineRateMin: Math.max(0, number(raw.machineRateMin)),
      machineRateMax: Math.max(0, number(raw.machineRateMax)),
      estimatedCostMin: Math.max(0, number(raw.estimatedCostMin)),
      estimatedCostMax: Math.max(0, number(raw.estimatedCostMax)),
      rateStatus: text(raw.rateStatus, 30).toUpperCase(),
      rateCalculatedBy: text(raw.rateCalculatedBy, 20).toUpperCase(),
      cycleVarianceMinutes: number(raw.cycleVarianceMinutes),
      cycleVariancePercent: number(raw.cycleVariancePercent),
      cycleStatus: text(raw.cycleStatus, 40).toUpperCase(),
      screenCapture: capture?.captureId ? {
        captureId: text(capture.captureId, 180),
        storagePath: text(capture.storagePath, 500),
        status: text(capture.status, 30).toUpperCase(),
        confirmed: capture.confirmed === true,
        extractedCycleMinutes: number(capture.extractedCycleMinutes),
        extractedRpm: number(capture.extractedRpm)
      } : null
    };
  }

  function normalizeInsertUsage(raw = {}, index = 0) {
    return {
      slot: Number(raw.slot) || index + 1,
      issueId: text(raw.issueId, 180),
      sku: text(raw.sku, 80).toUpperCase(),
      insertName: text(raw.insertName, 120),
      ...(raw.brand?{brand:text(raw.brand,80)}:{}), ...(raw.grade?{grade:text(raw.grade,80)}:{}),
      ...(raw.edgeStartCount!=null||raw.edgeEndCount!=null?{edgeStartCount:counter(raw.edgeStartCount),edgeEndCount:counter(raw.edgeEndCount)}:{}),
      machine: text(raw.machine, 40).toUpperCase(),
      job: text(raw.job, 120),
      partNo: text(raw.partNo, 100).toUpperCase(),
      status: text(raw.status, 30).toUpperCase(),
      issuedAt: number(raw.issuedAt),
      ...(['NEW','ROTATE','CONTINUE'].includes(raw.useMode)?{useMode:raw.useMode}:{}),
      ...(raw.edgeNumber!=null||raw.edgeQuantity!=null?{edgeNumber:Number(raw.edgeNumber),
        edgeQuantity:Number(raw.edgeQuantity)}:{})
    };
  }

  function jobMachineCycle(raw = {}, machine = '') {
    const job = normalizeJob(raw);
    const matching = job.parts.filter(part => !machine || part.machine === machine);
    const cycle = matching.reduce((sum, part) => sum + Math.max(0, number(part.cycleMinutes)), 0);
    return cycle > 0 ? cycle : Math.max(0, number(job.cycleMinutes));
  }

  function jobPartSummary(raw = {}, machineRates) {
    const job = normalizeJob(raw);
    return job.parts.map(part => { const rate = partRateAnalysis(part, machineRates); return `P${part.number}: ${part.partNo || '—'} · ${part.machine || '—'} · ${part.side} · ${number(part.cycleMinutes).toFixed(2)}m · ${Math.trunc(number(part.rpm))} RPM · Quote ${money(part.sideRate)} · Cost ${money(rate.estimatedCostMin)}–${money(rate.estimatedCostMax)} · ${rate.rateStatus}`; }).join(' | ') || `${job.partNo || '—'} · legacy part`;
  }

  function jobRateAnalysis(raw = {}, machineRates) {
    const job = normalizeJob(raw); const parts = job.parts.map(part => ({ ...part, ...partRateAnalysis(part, machineRates) }));
    const totals = parts.reduce((sum, part) => { sum.sideRate += part.sideRate; sum.estimatedCostMin += part.estimatedCostMin; sum.estimatedCostMax += part.estimatedCostMax; return sum; }, { sideRate: 0, estimatedCostMin: 0, estimatedCostMax: 0 });
    const statuses = parts.map(part => part.rateStatus); let rateStatus = 'PROFIT';
    if (statuses.includes('NOT SUITABLE')) rateStatus = 'NOT SUITABLE';
    else if (!parts.length || statuses.includes('RATE NOT SET')) rateStatus = 'RATE NOT SET';
    else if (statuses.includes('CYCLE NOT SET')) rateStatus = 'CYCLE NOT SET';
    else if (statuses.includes('QUOTE NOT SET')) rateStatus = 'QUOTE NOT SET';
    else if (statuses.includes('BORDERLINE')) rateStatus = 'BORDERLINE';
    else if (statuses.every(s => s === 'BREAK-EVEN')) rateStatus = 'BREAK-EVEN';
    return { ...totals, estimatedProfitMin: totals.sideRate - totals.estimatedCostMax, estimatedProfitMax: totals.sideRate - totals.estimatedCostMin, rateStatus, actual: job.actual, todayRevenue: job.actual * totals.sideRate, todayCostMin: job.actual * totals.estimatedCostMin, todayCostMax: job.actual * totals.estimatedCostMax };
  }

  function normalizeJob(raw = {}, index = 0) {
    const normalized = {
      number: Number(raw.number) || index + 1,
      batchId: text(raw.batchId, 180),
      companyId: text(raw.companyId, 180),
      companyName: text(raw.companyName, 120),
      jobMasterId: text(raw.jobMasterId, 180),
      name: text(raw.name || raw.job, 120),
      partNo: text(raw.partNo, 100),
      workMachine: text(raw.workMachine, 40).toUpperCase(),
      inTime: normalize12HourInput(raw.inTime) || '',
      inPeriod: typeof raw.inPeriod === 'string' ? raw.inPeriod.trim().toUpperCase() : '',
      outTime: normalize12HourInput(raw.outTime) || '',
      outPeriod: typeof raw.outPeriod === 'string' ? raw.outPeriod.trim().toUpperCase() : '',
      cycleMinutes: number(raw.cycleMinutes != null ? raw.cycleMinutes : raw.cycle),
      actual: number(raw.actual),
      good: number(raw.good),
      rejected: number(raw.rejected),
      coolantCount: number(raw.coolantCount),
      oilCount: number(raw.oilCount),
      activeMinutes: number(raw.activeMinutes != null ? raw.activeMinutes : number(raw.hours) * 60)
    };
    normalized.parts = asArray(raw.parts).map(normalizePart);
    if (!normalized.parts.length && normalized.partNo) normalized.parts = [normalizePart({ number: 1, partNo: normalized.partNo, machine: raw.machine, side: 'SIDE-1', cycleMinutes: normalized.cycleMinutes, rpm: raw.rpm, programNo: raw.programNo }, 0)];
    if (normalized.parts.length) {
      normalized.partNo = normalized.parts[0].partNo;
      normalized.cycleMinutes = normalized.parts[0].cycleMinutes;
      if (!normalized.workMachine) normalized.workMachine = normalized.parts[0].machine;
    }
    const rawInsertUsages = asArray(raw.insertUsages).map(normalizeInsertUsage).filter(row => row.issueId || row.sku);
    normalized.insertUsed = typeof raw.insertUsed === 'boolean' ? raw.insertUsed : rawInsertUsages.length > 0;
    normalized.insertUsages = rawInsertUsages;
    sideFields(raw).forEach(side => {
      normalized[`side${side.side}Route`] = side.route;
      normalized[`side${side.side}Complete`] = side.complete;
    });
    const start = parse12HourTime(normalized.inTime, normalized.inPeriod);
    const rawEnd = parse12HourTime(normalized.outTime, normalized.outPeriod);
    if (start != null && rawEnd != null && start !== rawEnd) {
      let end = rawEnd;
      while (end <= start) end += 1440;
      if (end - start < 1440) normalized.activeMinutes = end - start;
    }
    normalized.entryClosed = raw.entryClosed === true;
    normalized.recordedBreakMinutes = number(raw.recordedBreakMinutes);
    normalized.setupMinutes = number(raw.setupMinutes);
    normalized.scrapMinutes = number(raw.scrapMinutes);
    normalized.scrapReason = text(raw.scrapReason, 200);
    normalized.exceptionNotesV1 = raw.exceptionNotesV1 === true;
    if(raw.cycleObservedV1===true)normalized.cycleObservedV1=true;
    if(raw.standardGoodScoreV2===true)normalized.standardGoodScoreV2=true;
    if(raw.targetPolicyV3===true)normalized.targetPolicyV3=true;
    if(raw.netRunScoreV1===true){
      normalized.netRunScoreV1=true;
      normalized.jobPlanMinutes=number(raw.jobPlanMinutes);
      normalized.timeGapReason=text(raw.timeGapReason,200);
      normalized.setupDelayReason=text(raw.setupDelayReason,200);
      normalized.timeGapMinutes=Math.max(0,normalized.jobPlanMinutes-(normalized.activeMinutes-number(raw.recordedBreakMinutes)));
    }
    normalized.downtimeMinutes = number(raw.downtimeMinutes);
    normalized.downtimeReason = text(raw.downtimeReason, 200);
    normalized.performanceReason = text(raw.performanceReason, 200);
    normalized.correctiveAction = text(raw.correctiveAction, 200);
    normalized.actionOwner = text(raw.actionOwner, 100);
    normalized.actionDueDate = text(raw.actionDueDate, 10);
    // Keep downtime in the performance denominator: it must not disguise missed production.
    normalized.plannedRunMinutes = Math.max(0, normalized.activeMinutes - normalized.recordedBreakMinutes - normalized.setupMinutes - normalized.scrapMinutes);
    normalized.runMinutes = Math.max(0, normalized.plannedRunMinutes - normalized.downtimeMinutes);
    normalized.targetMinutes = normalized.standardGoodScoreV2 ? Math.max(0, normalized.activeMinutes - Math.min(60,normalized.recordedBreakMinutes) - normalized.setupMinutes - Math.min(5,normalized.scrapMinutes)) : normalized.runMinutes;
    normalized.status = jobProcessStatus(normalized);
    return normalized;
  }

  function workTimeline(rawJobs = []) {
    const jobs = asArray(rawJobs).map(normalizeJob);
    const intervals = [];
    const errors = [];
    let previousStart = null;
    jobs.forEach((job, index) => {
      const label = `Job ${job.number || index + 1}`;
      const startValue = parse12HourTime(job.inTime, job.inPeriod);
      const endValue = parse12HourTime(job.outTime, job.outPeriod);
      if (startValue == null || endValue == null) {
        errors.push(`${label}: valid 12-hour In and Out times are required.`);
        return;
      }
      if (startValue === endValue) {
        errors.push(`${label}: In and Out cannot be the same time.`);
        return;
      }
      let start = startValue;
      while (previousStart != null && start < previousStart) start += 1440;
      let end = endValue;
      while (end <= start) end += 1440;
      const duration = end - start;
      if (!(duration > 0 && duration < 1440)) {
        errors.push(`${label}: work interval must be less than 24 hours.`);
        return;
      }
      intervals.push({ number: job.number, start, end, duration, recordedBreakMinutes: job.recordedBreakMinutes });
      previousStart = start;
    });
    for (let left = 0; left < intervals.length; left += 1) for (let right = left + 1; right < intervals.length; right += 1) {
      const a = intervals[left]; const b = intervals[right]; if (Math.max(a.start, b.start) >= Math.min(a.end, b.end)) continue;
      const machineA = jobs[left]?.workMachine || jobs[left]?.parts?.[0]?.machine || ''; const machineB = jobs[right]?.workMachine || jobs[right]?.parts?.[0]?.machine || '';
      if (machineA && machineA === machineB) errors.push(`Job ${a.number} மற்றும் Job ${b.number}: ${machineA} நேரம் overlap ஆகிறது.`);
    }
    const points = [...new Set(intervals.flatMap(row => [row.start, row.end]))].sort((a, b) => a - b); for (let index = 0; index < points.length - 1; index += 1) { const start = points[index]; const end = points[index + 1]; if (end <= start) continue; const activeMachines = new Set(intervals.map((row, rowIndex) => row.start < end && row.end > start ? (jobs[rowIndex]?.workMachine || jobs[rowIndex]?.parts?.[0]?.machine || '') : '').filter(Boolean)); if (activeMachines.size > MAX_OPERATOR_MACHINES) errors.push(`ஒரே நேரத்தில் ${activeMachines.size} machines overlap ஆகிறது; அதிகபட்சம் ${MAX_OPERATOR_MACHINES} மட்டும்.`); }
    const merged = intervals.slice().sort((a, b) => a.start - b.start).reduce((list, row) => { const last = list.at(-1); if (!last || row.start > last.end) list.push({ start: row.start, end: row.end }); else last.end = Math.max(last.end, row.end); return list; }, []); const activeMinutes = merged.reduce((sum, row) => sum + row.end - row.start, 0); const gapMinutes = merged.slice(1).reduce((sum, row, index) => sum + row.start - merged[index].end, 0); const presenceMinutes = merged.length ? merged.at(-1).end - merged[0].start : 0;
    const recordedBreakMinutes = intervals.reduce((sum,row)=>sum+row.recordedBreakMinutes,0);
    // Within a single-machine report the recorded breaks are exact. For
    // concurrent machines no timestamps exist for start/end of each break,
    // so do not claim a break that might overlap work on the other machine.
    const pointsForBreak=[...new Set(intervals.flatMap(row=>[row.start,row.end]))].sort((a,b)=>a-b);
    const breakMinutes=intervals.reduce((total,row)=>{
      let shared=0;
      for(let i=0;i<pointsForBreak.length-1;i++){
        const from=pointsForBreak[i],to=pointsForBreak[i+1];
        if(from>=row.start&&to<=row.end&&intervals.some(other=>other!==row&&other.start<to&&other.end>from))shared+=to-from;
      }
      return total+Math.max(0,Math.min(row.duration,row.recordedBreakMinutes)-shared);
    },0);
    if (presenceMinutes > 1440) errors.push('Daily presence cannot exceed 24 hours; check Job order and AM/PM.');
    return {
      ok: errors.length === 0 && intervals.length === jobs.length && jobs.length > 0,
      errors,
      intervals,
      presenceMinutes,
      breakMinutes,
      gapMinutes,
      recordedBreakMinutes,
      netActiveMinutes: activeMinutes-breakMinutes
    };
  }

  function validateDailyReport(raw = {}) {
    const report = {
      date: text(raw.date, 10),
      operatorCode: text(raw.operatorCode, 80).toUpperCase(),
      machine: text(raw.machine, 40).toUpperCase(),
      shift: text(raw.shift, 1).toUpperCase(),
      jobs: asArray(raw.jobs).map(normalizeJob).filter(job => job.name || job.partNo || job.actual || job.activeMinutes),
      dailySalary: number(raw.dailySalary),
      note: text(raw.note, 500)
    };
    const errors = [];
    if (!validIsoDate(report.date)) errors.push('Valid report date is required.');
    if (!report.operatorCode) errors.push('Operator mapping is missing.');
    if (!MACHINES.some(row => row.code === report.machine)) errors.push('Valid machine is required.');
    if (!['A', 'B'].includes(report.shift)) errors.push('Shift must be A or B.');
    if (!report.jobs.length || report.jobs.length > 3) errors.push('One to three jobs are required.');
    if (new Set(report.jobs.map(job => job.number)).size !== report.jobs.length || report.jobs.some(job => ![1, 2, 3].includes(job.number))) errors.push('Job numbers must be unique 1–3.');
    if (!Number.isFinite(report.dailySalary) || report.dailySalary < 0) errors.push('Daily salary must be zero or higher.');
    report.jobs.forEach((job, index) => {
      const label = `Job ${job.number || index + 1}`;
      if (!job.name) errors.push(`${label}: name is required.`);
      if (!job.parts.length || job.parts.length > 4) errors.push(`${label}: one to four Part / Operation rows are required.`);
      if (new Set(job.parts.map(part => part.number)).size !== job.parts.length || job.parts.some(part => !Number.isInteger(part.number)||part.number<1||part.number>10)) errors.push(`${label}: Operation numbers must be unique 1–10.`);
      job.parts.forEach(part => {
        const partLabel = `${label} Part ${part.number}`;
        if (!part.partNo) errors.push(`${partLabel}: part number is required.`);
        if (!MACHINES.some(machine => machine.code === part.machine)) errors.push(`${partLabel}: CNC/VMC/VTL machine is required.`);
        if (!PART_SIDES.includes(part.side)) errors.push(`${partLabel}: Operation 1–10 is required.`);
        if (!(part.cycleMinutes > 0)) errors.push(`${partLabel}: cycle time must be greater than zero.`);
        if (!Number.isInteger(part.rpm) || part.rpm < (job.standardGoodScoreV2?0:1) || part.rpm > 100000) errors.push(`${partLabel}: RPM must be a whole number from 1 to 100000.`);
        if (!Number.isFinite(part.sideRate) || part.sideRate < 0) errors.push(`${partLabel}: customer side rate must be zero or higher.`);
        if (part.screenCapture && (!part.screenCapture.storagePath || !part.screenCapture.confirmed || !['COMPLETE', 'NEEDS_REVIEW'].includes(part.screenCapture.status))) errors.push(`${partLabel}: screen OCR values must be reviewed and confirmed.`);
      });
      if (!MACHINES.some(machine => machine.code === job.workMachine)) errors.push(`${label}: இன்று இயக்கிய primary machine தேவை.`);
      if (job.workMachine && !job.parts.some(part => part.machine === job.workMachine)) errors.push(`${label}: primary machine இந்த Job Part / Side-ல் இருக்க வேண்டும்.`);
      if (!whole(job.actual) || !whole(job.good) || !whole(job.rejected)) errors.push(`Job ${index + 1}: quantities must be whole numbers.`);
      if (!(job.activeMinutes > 0)) errors.push(`Job ${index + 1}: active minutes must be greater than zero.`);
      if (![job.recordedBreakMinutes, job.setupMinutes, job.scrapMinutes].every(whole))
        errors.push(`${label}: Break, Setup, Scrap minutes must be whole numbers, zero or more.`);
      if (job.recordedBreakMinutes + job.setupMinutes + job.scrapMinutes > job.activeMinutes)
        errors.push(`${label}: Break, Setup and Scrap cannot exceed the job time.`);
      if (!job.standardGoodScoreV2&&job.scrapMinutes > 10 && !job.scrapReason) errors.push(`${label}: Scrap handling over 10 minutes needs a reason.`);
      if(job.netRunScoreV1){
        if(!whole(job.jobPlanMinutes)||job.jobPlanMinutes<1||job.jobPlanMinutes>1440)errors.push(`${label}: திட்ட நேரம் செல்லாது.`);
        if(!job.standardGoodScoreV2&&job.timeGapMinutes>0&&(!job.timeGapReason||!job.correctiveAction))errors.push(`${label}: திட்ட நேரத்தில் குறைந்த நிமிடங்களுக்குக் காரணமும் நடவடிக்கையும் தேவை.`);
        if(!job.standardGoodScoreV2&&job.setupMinutes>90&&(!job.setupDelayReason||!job.correctiveAction))errors.push(`${label}: Setup தாமதக் காரணமும் நடவடிக்கையும் தேவை.`);
        if(!job.standardGoodScoreV2&&job.scrapMinutes>5&&(!job.scrapReason||!job.correctiveAction))errors.push(`${label}: Scrap தாமதக் காரணமும் நடவடிக்கையும் தேவை.`);
      }
      if (!whole(job.downtimeMinutes) || job.downtimeMinutes > job.plannedRunMinutes)
        errors.push(`${label}: Machine stop minutes must be between zero and the remaining job minutes.`);
      if (!job.standardGoodScoreV2&&job.downtimeMinutes > 0 && (!job.downtimeReason || (job.cycleObservedV1&&!job.correctiveAction)))
        errors.push(`${label}: Machine stop காரணம் தேவை.`);
      if (job.actionDueDate && !validIsoDate(job.actionDueDate))
        errors.push(`${label}: Corrective action due date is invalid.`);
      const performance = jobPerformance(job, report.machine);
      if (job.exceptionNotesV1 && performance.needsAction && ((!job.performanceReason && !job.downtimeReason && !job.timeGapReason && !job.setupDelayReason && !job.scrapReason) || !job.correctiveAction))
        errors.push(`${label}: ${(job.cycleObservedV1?performance.goodPercent:performance.percent).toFixed(1)}% — காரணமும் அடுத்த நடவடிக்கையும் தேவை.`);

      if (job.good + job.rejected !== job.actual) errors.push(`Job ${index + 1}: good + rejected must equal actual quantity.`);
      if (!whole(job.coolantCount) || !whole(job.oilCount)) errors.push(`Job ${index + 1}: coolant and oil counts must be whole numbers.`);
      if (!sideFields(job).some(side => side.route !== 'NONE')) errors.push(`Job ${index + 1}: configure at least one Side 1–4 routing process.`);
      if (job.insertUsed && (!job.insertUsages.length || job.insertUsages.length > 6)) errors.push(`${label}: select one to six issued inserts, or choose No insert used.`);
      if (!job.insertUsed && job.insertUsages.length) errors.push(`${label}: insert links are not allowed when No insert used is selected.`);
      if (job.insertUsages.some(row => !row.issueId)) errors.push(`${label}: every insert slot must link to an actual issue record.`);
      if (job.insertUsages.some(row=>(row.edgeNumber!=null||row.edgeQuantity!=null)&&
        (!Number.isSafeInteger(row.edgeNumber)||row.edgeNumber<1||!Number.isSafeInteger(row.edgeQuantity)||
        row.edgeQuantity<0||row.edgeQuantity>job.actual))) errors.push(`${label}: each recorded edge needs a valid edge number and a quantity between 0 and produced quantity.`);
      if(job.insertUsages.some(row=>(row.edgeStartCount!=null||row.edgeEndCount!=null)&&
        (!row.edgeNumber||!Number.isSafeInteger(row.edgeStartCount)||!Number.isSafeInteger(row.edgeEndCount)||
          row.edgeEndCount<row.edgeStartCount||row.edgeQuantity!==row.edgeEndCount-row.edgeStartCount)))
        errors.push(`${label}: Insert Start / End Count மற்றும் ஓடிய பீஸ் பொருந்தவில்லை.`);
      for(const id of new Set(job.insertUsages.map(row=>row.issueId))){
        const rows=job.insertUsages.filter(row=>row.issueId===id);
        if(rows.length>1){
          const ranges=[...rows].sort((a,b)=>a.edgeStartCount-b.edgeStartCount);
          if(rows.some(row=>row.edgeStartCount==null)||new Set(rows.map(row=>row.edgeNumber)).size!==rows.length||
            rows.reduce((n,row)=>n+row.edgeQuantity,0)>job.actual||
            ranges.some((row,i)=>i>0&&(row.edgeStartCount<ranges[i-1].edgeEndCount||row.edgeNumber<ranges[i-1].edgeNumber)))
            errors.push(`${label}: அதே Insert-ன் வேறு Edge பதிவுகளில் கவுண்ட் ஒன்றுடன் ஒன்று மோதக் கூடாது.`);
        }
      }
      if (job.insertUsages.some(row => !Number.isInteger(row.slot) || row.slot < 1 || row.slot > 6) || new Set(job.insertUsages.map(row => row.slot)).size !== job.insertUsages.length) errors.push(`${label}: insert slot numbers must be unique 1–6.`);
    });
    const timeline = workTimeline(report.jobs);
    if (!timeline.ok) errors.push(...timeline.errors);
    return { ok: errors.length === 0, errors, value: report };
  }

  function jobPerformance(raw, fallbackMachine = '') {
    const job = normalizeJob(raw);
    const machine=job.workMachine||fallbackMachine;
    const comparable=job.parts.filter(part=>!machine||part.machine===machine);
    const cycle=job.standardGoodScoreV2?(comparable.length===1?comparable[0].estimatedCycleMinutes:0):
      job.netRunScoreV1 ? jobMachineCycle(job,machine) : job.cycleObservedV1
      ?(comparable.length===1?comparable[0].estimatedCycleMinutes:0):jobMachineCycle(job,machine);
    const rawTarget=cycle>0?(job.standardGoodScoreV2?job.targetMinutes:job.netRunScoreV1?job.runMinutes:job.plannedRunMinutes)/cycle:0;
    const target=job.standardGoodScoreV2?Math.floor(rawTarget):rawTarget;
    const percent = target > 0 ? Math.round((job.actual / target) * 1000) / 10 : null;
    const goodPercent=target>0?Math.round((job.good/target)*1000)/10:null;
    const qualityScore=job.cycleObservedV1?goodPercent:percent;
    return { target, percent, goodPercent, needsAction:qualityScore!=null&&qualityScore<=90,
      tone:qualityScore==null?'muted':qualityScore<80?'badtxt':qualityScore<=90?'warn':'goodtxt' };
  }

  function reportTotals(report = {}) {
    const jobs = asArray(report.jobs).map(normalizeJob);
    const timeline = workTimeline(jobs);
    const totals = jobs.reduce((sum, job) => {
      const target = jobPerformance(job, report.machine).target;
      sum.target += target;
      if(target>0)sum.comparableActual+=job.actual;
      sum.actual += job.actual;
      sum.good += job.good;
      sum.rejected += job.rejected;
      sum.machineActiveMinutes += job.activeMinutes;
      sum.machineCuttingMinutes += job.runMinutes;
      sum.coolantCount += job.coolantCount;
      sum.oilCount += job.oilCount;
      sum.completedJobs += job.status === 'JOB COMPLETE' ? 1 : 0;
      sum.partOperations += job.parts.length;
      sum.linkedInserts += job.insertUsages.length;
      const rate = jobRateAnalysis(job, report.machineRates); sum.todayRevenue += rate.todayRevenue; sum.todayCostMin += rate.todayCostMin; sum.todayCostMax += rate.todayCostMax; sum.profitableJobs += rate.rateStatus === 'PROFIT' ? 1 : 0; sum.borderlineJobs += rate.rateStatus === 'BORDERLINE' ? 1 : 0; sum.notSuitableJobs += rate.rateStatus === 'NOT SUITABLE' ? 1 : 0; sum.rateIncompleteJobs += ['RATE NOT SET', 'CYCLE NOT SET', 'QUOTE NOT SET'].includes(rate.rateStatus) ? 1 : 0;
      return sum;
    }, { target: 0, actual: 0, comparableActual:0, good: 0, rejected: 0, netActiveMinutes: 0, machineActiveMinutes: 0, machineCuttingMinutes: 0, coolantCount: 0, oilCount: 0, completedJobs: 0, partOperations: 0, linkedInserts: 0, todayRevenue: 0, todayCostMin: 0, todayCostMax: 0, profitableJobs: 0, borderlineJobs: 0, notSuitableJobs: 0, rateIncompleteJobs: 0 });
    totals.netActiveMinutes = timeline.ok ? timeline.netActiveMinutes : totals.machineActiveMinutes;
    totals.activeMinutes = totals.netActiveMinutes;
    totals.presenceMinutes = timeline.ok ? timeline.presenceMinutes : totals.netActiveMinutes;
    totals.breakMinutes = timeline.ok ? timeline.breakMinutes : 0;
    totals.gapMinutes = timeline.ok ? timeline.gapMinutes : 0;
    totals.runningJobs = Math.max(0, jobs.length - totals.completedJobs);
    totals.dailySalary = Math.max(0, number(report.dailySalary));
    totals.labourCostPerGood = totals.good > 0 ? totals.dailySalary / totals.good : null;
    totals.estimatedMarginMin = totals.todayRevenue - totals.todayCostMax; totals.estimatedMarginMax = totals.todayRevenue - totals.todayCostMin;
    return totals;
  }

  function operatorReportPeriod(period, now = new Date()) {
    const end = today(now);
    const date = new Date(end + 'T00:00:00Z');
    if (period === 'thisMonth' || period === 'twoMonths') {
      date.setUTCDate(1);
      if (period === 'twoMonths') date.setUTCMonth(date.getUTCMonth() - 1);
    } else {
      const daysBack = period === 'lastSeven' ? 6 : (date.getUTCDay() + 6) % 7;
      date.setUTCDate(date.getUTCDate() - daysBack);
    }
    return { start: date.toISOString().slice(0, 10), end };
  }

  function operatorReportSummary(reports) {
    const total = { target: 0, actual: 0, good: 0, rejected: 0, comparable: 0, missingTargets: 0 };
    for (const report of reports) {
      for (const [index, raw] of asArray(report.jobs).entries()) {
        const job = normalizeJob(raw, index);
        const target = jobPerformance(job, report.machine).target;
        total.actual += job.actual;
        total.good += job.good;
        total.rejected += job.rejected;
        if (target > 0) {
          total.target += target;
          total.comparable += job.actual;
        } else {
          total.missingTargets += 1;
        }
      }
    }
    return { ...total, percent: total.target > 0 ? total.comparable * 100 / total.target : null };
  }

  function dailyJobBalance(raw, rates, fallbackMachine = '') {
    const job = normalizeJob(raw);
    const codes = [...new Set(job.parts.map(part => part.machine).filter(Boolean))];
    const machine = job.workMachine || fallbackMachine || codes[0] || '';
    const rate = machineRateFor(rates || {}, machine);
    // Rejected components are not valued as good output. Do not substitute a
    // guessed quote or allocate one reported duration across several machines.
    const value = job.parts.length && job.parts.every(part => part.sideRate > 0)
      ? job.good * job.parts.reduce((sum, part) => sum + part.sideRate, 0) : null;
    const machineCost = codes.length === 1 && codes[0] === machine &&
      job.activeMinutes > 0 && rate.minPerMinute > 0 && rate.maxPerMinute >= rate.minPerMinute
      ? job.runMinutes * rate.maxPerMinute : null;
    const rounded = v => Math.round((v + Number.EPSILON) * 100) / 100;
    const balance = value == null || machineCost == null ? null : rounded(value - machineCost);
    return { job: job.name, machine, good: job.good, rejected: job.rejected, minutes: job.activeMinutes,
      value: value == null ? null : rounded(value), machineCost: machineCost == null ? null : rounded(machineCost),
      balance, percent: balance == null || !value ? null : balance / value * 100 };
  }

  function shopFloorSummary(rawBatches) {
    const groups = new Map(MACHINES.map(machine => [machine.code, []]));
    for (const raw of objectValues(rawBatches || {})) {
      const batch = normalizeProductionBatch(raw);
      if (!batch.active || batch.dispatchReady || !batch.batchId) continue;
      const operation = activeBatchOperation(batch);
      if (!operation || !groups.has(operation.machine)) continue;
      const status = batch.hold ? 'ON HOLD' : operation.state === 'RUNNING' ? 'RUNNING' : 'PENDING';
      groups.get(operation.machine).push({ id: batch.batchId, job: batch.jobName, side: operation.number,
        status, remaining: Math.max(0, batch.targetQty - operation.completedQty) });
    }
    return [...groups].map(([machine, batches]) => ({ machine, batches: batches.sort((a, b) =>
      Number(b.status === 'RUNNING') - Number(a.status === 'RUNNING') || a.id.localeCompare(b.id)) }));
  }

  function parseVoiceCommand(transcript) {
    const replacements = [
      [/(^|[^\p{L}\p{N}])(one|ஒன்று|ஒன்னு|ஒன்)(?=$|[^\p{L}\p{N}])/giu, '1'],
      [/(^|[^\p{L}\p{N}])(two|இரண்டு|ரெண்டு|டூ)(?=$|[^\p{L}\p{N}])/giu, '2'],
      [/(^|[^\p{L}\p{N}])(three|மூன்று|மூணு|த்ரீ)(?=$|[^\p{L}\p{N}])/giu, '3'],
      [/(^|[^\p{L}\p{N}])(four|நான்கு|நாலு|ஃபோர்)(?=$|[^\p{L}\p{N}])/giu, '4'],
      [/(^|[^\p{L}\p{N}])(five|ஐந்து|அஞ்சு|ஃபைவ்)(?=$|[^\p{L}\p{N}])/giu, '5'],
      [/(^|[^\p{L}\p{N}])(six|ஆறு|சிக்ஸ்)(?=$|[^\p{L}\p{N}])/giu, '6']
    ];
    let source = text(transcript, 500).toLowerCase();
    replacements.forEach(([pattern, value]) => { source = source.replace(pattern, (_, prefix) => `${prefix}${value}`); });
    source = source.replace(/[,;]/g, ' ').replace(/\s+/g, ' ').trim();
    const numberAfter = pattern => { const match = source.match(pattern); return match ? Number(match[1]) : null; };
    const jobNumber = numberAfter(/(?:job|ஜாப்|வேலை)\s*[-:]?\s*([1-3])/iu);
    let partNumber = numberAfter(/(?:part|பார்ட்)\s*[-:]?\s*([1-4])/iu);
    let sideNumber = numberAfter(/(?:side|சைடு|operation|ஆபரேஷன்)\s*[-:]?\s*(10|[1-9])/iu);
    if (sideNumber == null) {
      if (/(?:first|ஃபர்ஸ்ட்|முதல்)\s*(?:side|சைடு)/iu.test(source)) sideNumber = 1;
      else if (/(?:second|செகண்ட்|இரண்டாவது|ரெண்டாவது)\s*(?:side|சைடு)/iu.test(source)) sideNumber = 2;
      else if (/(?:third|தேர்ட்|மூன்றாவது)\s*(?:side|சைடு)/iu.test(source)) sideNumber = 3;
      else if (/(?:fourth|ஃபோர்த்|நான்காவது)\s*(?:side|சைடு)/iu.test(source)) sideNumber = 4;
    }
    if (partNumber == null && sideNumber != null) partNumber = sideNumber;
    let machine = '';
    const cnc = source.match(/(?:cnc|சிஎன்சி|சி\s*என்\s*சி)\s*[-:]?\s*([1-5])/iu);
    if (cnc) machine = `CNC-${cnc[1]}`;
    else if (/(?:vmc|விஎம்சி|வி\s*எம்\s*சி)/iu.test(source)) machine = 'VMC-1';
    else if (/(?:vtl|விடிஎல்|விடிஎல்|விடிஎல்|வி\s*டி\s*எல்)/iu.test(source)) machine = 'VTL-1';
    const cycleMinutes = numberAfter(/(?:cycle(?:\s*time)?|சைக்கிள்(?:\s*டைம்)?)\s*[-:=]?\s*([0-9]+(?:\.[0-9]+)?)/iu);
    const rpm = numberAfter(/(?:rpm|ஆர்பிஎம்|ஆர்\s*பி\s*எம்)\s*[-:=]?\s*([0-9]{1,6})/iu);
    const sideRate = numberAfter(/(?:rate|ரேட்|ரேட்டு)\s*[-:=]?\s*(?:₹|rs\.?|ரூபாய்)?\s*([0-9]+(?:\.[0-9]+)?)/iu);
    const program = source.match(/(?:program(?:\s*(?:no|number))?|ப்ரோகிராம்(?:\s*நம்பர்)?)\s*[-:=]?\s*([a-z0-9._/-]+)/iu);
    const partNoMatch = source.match(/(?:part\s*(?:no|number)|பார்ட்\s*நம்பர்)\s*[-:=]?\s*([a-z0-9._/-]+)/iu);
    const fields = { jobNumber, partNumber: partNumber || 1, side: sideNumber ? `SIDE-${sideNumber}` : '', machine, cycleMinutes, rpm, sideRate, programNo: program?.[1]?.toUpperCase() || '', partNo: partNoMatch?.[1]?.toUpperCase() || '' };
    const changes = Object.entries(fields).filter(([key, value]) => !['jobNumber', 'partNumber'].includes(key) && value !== '' && value != null);
    return { ok: Boolean(jobNumber && changes.length), transcript: source, fields, error: !jobNumber ? 'Say Job 1, Job 2 or Job 3.' : !changes.length ? 'Say a machine, side, cycle time, RPM, rate, program or part number.' : '' };
  }

  function applyOperatorRotations(issue, ledger) {
    if(issue?.status!=='OPEN'||issue?.verificationMethod!=='ADMIN_MANUAL'||issue.quantity!==1||!ledger)return issue;
    let view=issue;
    for(let edge=issue.currentEdgeNumber;Number.isInteger(edge)&&edge>0&&edge<issue.edgesPerInsert;edge++){
      const saved=ledger[edge];
      if(saved?.edgeFrom!==edge)break;
      const event={...saved,action:'INDEX',edgeTo:edge,edgesUsed:1,nextEdgeStartCount:saved.edgeEndCount,recordedByOperator:true};
      const metrics={edgesUsed:edge,goodParts:(view.metrics?.goodParts||0)+(saved.goodParts??0),
        rejectedParts:(view.metrics?.rejectedParts||0)+(saved.rejectedParts??0),cuttingMinutes:(view.metrics?.cuttingMinutes||0)+(saved.cuttingMinutes??0),incompleteQuality:(view.metrics?.incompleteQuality||0)+(saved.goodParts==null?1:0),incompleteTime:(view.metrics?.incompleteTime||0)+(saved.cuttingMinutes==null?1:0)};
      view={...view,operatorRotationThrough:edge,currentEdgeNumber:edge+1,currentEdgeStartCount:saved.edgeEndCount,
        usedEdges:edge,metrics,lifeEvents:{...(view.lifeEvents||{}),['OP_'+edge]:event}};
    }
    return view;
  }

  function edgePerformanceRecords(issues = {}, inserts = {}) {
    const masterFor = sku => inserts[safeKey(text(sku, 80).toUpperCase())] || objectValues(inserts).find(row => row.sku === sku) || {};
    const records = [];
    objectValues(issues).forEach(issue => {
      const master = masterFor(issue.sku); const expected = Math.max(0, number(issue.expectedPartsPerEdge != null ? issue.expectedPartsPerEdge : master.expectedPartsPerEdge));
      objectValues(issue.lifeEvents).forEach((event, index) => {
        const metrics = event.metrics || event; const edges = Math.max(1, Math.trunc(number(metrics.edgesUsed, 1))); const good = Math.max(0, number(metrics.goodParts)); const goodPerEdge = good / edges;
        records.push({ issueId: issue.issueId || '', sku: issue.sku || '', insertName: issue.insertName || master.name || '', brand: issue.brand || master.brand || '', grade: issue.grade || master.grade || '', operatorCode: issue.operatorCode || '', machine: issue.machine || '', job: issue.job || '', partNo: issue.partNo || '', action: event.action || '', edgeChangeReason:text(event.edgeChangeReason,200), edgeStartCount:event.edgeStartCount,edgeEndCount:event.edgeEndCount, recordedByOperator:event.recordedByOperator===true, edgeFrom: number(event.edgeFrom, index + 1), edgeTo: number(event.edgeTo, number(event.edgeFrom, index + 1) + edges - 1), edgesUsed: edges, goodParts: metrics.goodParts==null?null:good, rejectedParts: metrics.rejectedParts==null?null:Math.max(0, number(metrics.rejectedParts)), cuttingMinutes: metrics.cuttingMinutes==null?null:Math.max(0, number(metrics.cuttingMinutes)), goodPerEdge, expectedPartsPerEdge: expected, quality: metrics.goodParts==null?'UNVERIFIED':expected <= 0 ? 'NOT SET' : goodPerEdge >= expected ? 'GOOD' : 'POOR', createdAt: event.createdAt || issue.closedAt || issue.updatedAt || 0 });
      });
    });
    return records;
  }

  function edgePerformanceSummary(records = []) {
    const groups = new Map();
    asArray(records).filter(row=>row.goodParts!=null).forEach(row => {
      const expected = Math.max(0, number(row.expectedPartsPerEdge));
      const key = [row.sku, row.machine, row.job, row.partNo, expected].map(value => String(value || '')).join('\u001f');
      const current = groups.get(key) || { sku: row.sku || '', insertName: row.insertName || '', brand: row.brand || '', grade: row.grade || '', machine: row.machine || '', job: row.job || '', partNo: row.partNo || '', expectedPartsPerEdge: expected, samples: 0, edges: 0, goodParts: 0, rejectedParts: 0, cuttingMinutes: 0, goodSamples: 0, poorSamples: 0, latestAt: 0 };
      current.samples += 1; current.edges += Math.max(1, number(row.edgesUsed, 1)); current.goodParts += Math.max(0, number(row.goodParts)); current.rejectedParts += Math.max(0, number(row.rejectedParts)); current.cuttingMinutes += Math.max(0, number(row.cuttingMinutes)); current.goodSamples += row.quality === 'GOOD' ? 1 : 0; current.poorSamples += row.quality === 'POOR' ? 1 : 0; current.latestAt = Math.max(current.latestAt, number(row.createdAt)); groups.set(key, current);
    });
    return [...groups.values()].map(row => {
      const averageGoodPerEdge = row.edges > 0 ? row.goodParts / row.edges : 0;
      const quality = row.expectedPartsPerEdge <= 0 ? 'NOT SET' : averageGoodPerEdge >= row.expectedPartsPerEdge ? 'GOOD' : 'POOR';
      return { ...row, averageGoodPerEdge, goodRate: row.samples > 0 ? row.goodSamples / row.samples * 100 : 0, quality, purchaseAction: quality === 'GOOD' ? 'CONTINUE' : quality === 'POOR' ? 'REVIEW' : 'SET TARGET' };
    });
  }

  const safeSegment = v => typeof v === 'string' && /^[^.#$\[\]/\x00-\x1f\x7f]{1,180}$/.test(v);
  const dateKey = date => typeof date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(date) && validIsoDate(date);
  class ReportError extends Error {}
  const need = (condition, message) => { if (!condition) throw new ReportError(message); };
  const reportRead = async (root, path) => (await root.child(path).get()).val();

  function reportDeadline(date, shift) {
    // Business calendar: India. A ends the selected day; B ends the following morning.
    const start = Date.parse(date + 'T00:00:00+05:30');
    return start + (shift === 'A' ? 18 : 30) * 3600000;
  }

  async function prepareReport(root, uid, date, request, captureIssue) {
    need(request.ownerUid === uid && request.date === date, 'Report account or date does not match.');
    const profile = await reportRead(root, `users/${uid}`);
    need(profile?.active === true && profile.role === 'operator' && profile.operatorCode &&
      request.operatorCode === profile.operatorCode && request.shift === profile.shift,
    'Operator approval, code, or shift changed. Sign in again or contact Admin.');
    const checked = validateDailyReport({ ...request, dailySalary: profile.dailySalary || 0 });
    need(checked.ok, checked.errors.join(' '));
    const batches = new Map();
    const quantities = new Map();
    const savedRateSettings = await reportRead(root, "settings/machineRates");
    for (const job of checked.value.jobs) {
      const label = `Job ${job.number}`;
      need(safeSegment(job.batchId), `${label}: select an assigned production batch.`);
      if (!batches.has(job.batchId)) {
        const raw = await reportRead(root, `productionBatches/${job.batchId}`);
        need(raw?.batchId === job.batchId && (raw.assignedOperatorUid === uid || (raw.machineDispatch === true && raw.active === true && !raw.dispatchReady)) && raw.active !== false,
          `${label}: job is not available for this Machine / Side.`);
        batches.set(job.batchId, normalizeProductionBatch(raw));
      }
      const batch = batches.get(job.batchId);
      need(batch.targetQty > 0, `${label}: Admin must set a PO quantity.`);
      job.companyId = batch.companyId; job.companyName = batch.companyName;
      job.jobMasterId = batch.jobMasterId; job.name = batch.jobName; job.partNo = batch.partNo;
      job.drawingNo = batch.drawingNo; job.drawingRevision = batch.drawingRevision;
      for (const part of job.parts) {
        const exactOp = batch.operations.find(item => item.number === part.number && item.machine === part.machine);
        const op = exactOp || (part.emergency===true?batch.operations.find(item => item.number === part.number && item.machine === part.plannedMachine):null);
        const emergency=part.emergency===true;
        need(op && part.side === `SIDE-${op.number}` && (exactOp ||
          emergency && part.plannedMachine === op.machine && MACHINES.some(machine=>machine.code===part.machine) && part.emergencyReason.length>=3),
          `${label}: Part ${part.number} does not match the assigned side or machine.`);
        need(part.partNo.toUpperCase() === batch.partNo, `${label}: Part ${part.number} does not match the batch.`);
        part.partNo = batch.partNo;
        part.sideRate = op.customerRate;
        if(job.cycleObservedV1){
          const base=await reportRead(root,'cycleBaselines/'+job.batchId+'/side'+op.number);
          const expected=base?.machine===op.machine&&base.effectiveDate<=date?number(base.seconds)/60:0;
          need(job.netRunScoreV1||Math.abs(part.estimatedCycleMinutes-expected)<0.000001,`${label}: Cycle இலக்கு மாறியது. பக்கத்தை Refresh செய்து மீண்டும் அனுப்புங்க.`);
          part.estimatedCycleMinutes=expected;
        }else part.estimatedCycleMinutes = op.cycleMinutes;
        for (const field of ['machineRateMin','machineRateMax','estimatedCostMin','estimatedCostMax','rateStatus','rateCalculatedBy','cycleVarianceMinutes','cycleVariancePercent','cycleStatus']) delete part[field];
        // Operator-provided fields above are discarded first. Only explicit
        // company settings at Admin approval may become a cost-rate snapshot.
        const savedRate = machineRateFor(savedRateSettings || {}, part.machine);
        const costMin = savedRate?.minPerMinute, costMax = savedRate?.maxPerMinute;
        if (Number.isFinite(costMin) && costMin > 0 && Number.isFinite(costMax) && costMax >= costMin) {
          part.machineRateMin = costMin; part.machineRateMax = costMax; part.rateCalculatedBy = 'ADMIN_APPROVAL';
        }
        if (part.screenCapture) {
          const capture = part.screenCapture;
          need(safeSegment(capture.captureId), `${label}: invalid screen confirmation.`);
          const result = await reportRead(root, `screenOcrRequests/${uid}/${capture.captureId}`);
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
      const snapshots=new Map();
      for (const usage of job.insertUsages) {
        need(safeSegment(usage.issueId), `${label}: invalid insert link.`);
        const baseIssue = await reportRead(root, `operatorData/${uid}/issues/${usage.issueId}`);
        const issue = baseIssue?.status==='OPEN'&&baseIssue.verificationMethod==='ADMIN_MANUAL'?
          applyOperatorRotations(baseIssue,await reportRead(root,`operatorRotations/${usage.issueId}`)):baseIssue;
        need(typeof issue?.sku === 'string' && issue.sku.toUpperCase() === usage.sku,
          `${label}: selected insert is not linked to this operator.`);
        if(issue.reportBatch!=null||issue.reportSide!=null)
          need(issue.reportBatch===job.batchId&&job.parts.length===1&&issue.reportSide===job.parts[0].number,
            `${label}: the selected Insert is assigned to a different Job / Side.`);

        const measured=usage.edgeNumber!=null?{edgeNumber:usage.edgeNumber,edgeQuantity:usage.edgeQuantity}:{};
        if(usage.edgeStartCount!=null){
          measured.edgeStartCount=usage.edgeStartCount; measured.edgeEndCount=usage.edgeEndCount;
          const life=objectValues(issue.lifeEvents).find(e=>e.edgeFrom===usage.edgeNumber&&e.edgeTo===usage.edgeNumber&&e.edgeStartCount!=null);
          const start=life?.edgeStartCount??(issue.currentEdgeNumber===usage.edgeNumber?issue.currentEdgeStartCount:undefined);
          need((start==null||usage.edgeStartCount>=start)&&(life?.edgeEndCount==null||usage.edgeEndCount<=life.edgeEndCount),
            `${label}: Report Count, உறுதி செய்த Edge Start / End Count-க்குள் இருக்க வேண்டும்.`);
        }
        if(usage.useMode){
          need(measured.edgeNumber!=null&&(usage.useMode!=='NEW'||measured.edgeNumber===1)&&(usage.useMode!=='ROTATE'||measured.edgeNumber>1),
            `${label}: தேர்வு செய்த Insert வகைக்கு Edge பொருந்தவில்லை.`);
          measured.useMode=usage.useMode;
        }
        if(measured.edgeNumber!=null){
          need(issue.machine===job.workMachine && (!dateKey(issue.issuedDate)||issue.issuedDate<=date) &&
            (issue.status==='OPEN'||(issue.status==='CLOSED'&&dateKey(issue.closedDate)&&date<=issue.closedDate)),
            `${label}: insert was not issued on this machine for the report day.`);
          const started=Math.max(issue.usedEdges||0,issue.currentEdgeNumber||0);
          need(issue.quantity===1 && Number.isSafeInteger(issue.edgesPerInsert) && measured.edgeNumber<=issue.edgesPerInsert &&
            measured.edgeNumber<=started,`${label}: choose a running or completed edge on the issued insert.`);
        }
        Object.assign(usage, normalizeInsertUsage({ ...issue, ...measured, issueId: usage.issueId, slot: usage.slot }));
        if(captureIssue&&!snapshots.has(usage.issueId))snapshots.set(usage.issueId,captureIssue(issue,usage));
      }
      if(snapshots.size)job.approvedInsertSnapshots=[...snapshots.values()];
    }
    return { ...checked.value, ownerUid: uid, operatorName: text(profile.displayName,120),
      requestId: request.requestId, submittedAt: request.requestedAt, submittedLate: request.requestedAt > reportDeadline(date, profile.shift) };
  }

  function approvedSideQuantities(report) {
    const quantities=new Map();
    for(const job of asArray(report?.jobs)) {
      const batch=job?.batchId;
      need(safeSegment(batch),'A saved report refers to an invalid batch.');
      need(Number.isSafeInteger(job.actual)&&job.actual>=0,'Invalid quantity in the saved report.');
      for(const part of asArray(job.parts)) {
        need(Number.isInteger(part.number)&&part.number>=1&&part.number<=10,'Invalid operation in the saved report.');
        const key=batch+'/side'+part.number;
        quantities.set(key,(quantities.get(key)||0)+job.actual);
      }
    }
    return quantities;
  }

  function approvedQuantityUpdates(report, previous) {
    const next=approvedSideQuantities(report), prior=approvedSideQuantities(previous), updates={};
    for(const key of new Set([...next.keys(),...prior.keys()])) {
      const delta=(next.get(key)||0)-(prior.get(key)||0);
      if(delta) updates['reportSideTotals/'+key]={'.sv':{increment:delta}};
    }
    return updates;
  }

  function shiftMachineGroups(report,includePerformance=false) {
    const groups = new Map();
    if (!dateKey(report?.date) || !['A','B'].includes(report?.shift)) return groups;
    for (const job of asArray(report.jobs)) {
      const parts = asArray(job.parts), part = parts[0];
      if (parts.length !== 1 || !safeSegment(job.batchId) || !Number.isInteger(part?.number) ||
          part.number < 1 || part.number > 4 || part.machine !== job.workMachine ||
          !MACHINES.some(m => m.code === part.machine) ||
          ![job.actual,job.good,job.rejected].every(n => Number.isSafeInteger(n) && n >= 0) ||
          job.good + job.rejected !== job.actual) continue;
      const key = ['shiftMachineTotals',job.batchId,'side'+part.number,part.machine,report.date,report.shift].join('/');
      const entry=groups.get(key)||{entries:0,actual:0,good:0,rejected:0};
      entry.entries++;
      for (const k of ['actual','good','rejected']) entry[k]+=job[k];
      if(includePerformance){
        const target=jobPerformance(job,part.machine).target;
        const scaled=Math.round(target*1000), value=Math.round(job.good*part.sideRate*100);
        const priced=Number.isFinite(part.sideRate)&&part.sideRate>0&&Number.isSafeInteger(value)&&value>=0;
        entry.targetMilli=(entry.targetMilli||0)+(Number.isSafeInteger(scaled)&&scaled>0?scaled:0);
        entry.targetRows=(entry.targetRows||0)+Number(Number.isSafeInteger(scaled)&&scaled>0);
        entry.valuePaise=(entry.valuePaise||0)+(priced?value:0);
        entry.valueRows=(entry.valueRows||0)+Number(priced);
        const message=text(job.performanceReason||report.note,500);
        if(message&&!entry.handoverMessage)entry.handoverMessage=message;
      }
      groups.set(key,entry);
    }
    return groups;
  }

  function shiftMachineUpdates(report,previous) {
    const next=shiftMachineGroups(report), prior=previous?.shiftTotalsV1===true?shiftMachineGroups(previous):new Map(), updates={};
    for (const key of new Set([...next.keys(),...prior.keys()])) {
      const fields=['entries','actual','good','rejected'];
      const deltas=fields.map(k => (next.get(key)?.[k]||0)-(prior.get(key)?.[k]||0));
      if(!deltas.some(Boolean)) continue;
      for (const [i,k] of fields.entries()) updates[key+'/'+k]={'.sv':{increment:deltas[i]}};
    }
    return updates;
  }

  function shiftPerformanceUpdates(report,previous) {
    const updates={};
    const next=shiftMachineGroups(report,true);
    const id=report.shiftSummaryKey;
    const path=(key,reportKey)=>key.replace(/^shiftMachineTotals\//,'shiftPerformanceV2/')+'/'+reportKey;
    if(safeSegment(previous?.shiftSummaryKey)){
      for(const key of shiftMachineGroups(previous).keys())updates[path(key,previous.shiftSummaryKey)]=null;
    }
    if(safeSegment(id)){
      const name=text(report.operatorName,100)||text(report.operatorCode,100)||'Operator not recorded';
      for(const [key,entry] of next)updates[path(key,id)]={...entry,operatorName:name};
    }
    return updates;
  }

  async function submitReportReview(root, {uid, date, requestId, reviewer, action, reason, reviewNote, timestamp, captureIssue, captureRotations, costSummary}) {
    need(safeSegment(uid) && dateKey(date) && safeSegment(requestId) && safeSegment(reviewer), 'Invalid report selection.');
    need(action === 'approve' || action === 'return', 'Select Approve or Return.');
    const ticket = `reportRequests/${uid}/${date}`;
    const request = await reportRead(root, ticket);
    need(request?.requestId === requestId && request.status === 'PENDING',
      'This report has changed or was already reviewed. Open the latest request.');
    const updates = {
      [`${ticket}/reviewedBy`]: reviewer, [`${ticket}/reviewedRequestId`]: requestId,
      [`${ticket}/processedAt`]: timestamp
    };
    if (action === 'return') {
      reason = text(reason, 300);
      need(reason, 'Enter the correction the operator needs to make.');
      updates[`${ticket}/status`] = 'REJECTED';
      updates[`${ticket}/error`] = reason;
    } else {
      const report = {...await prepareReport(root, uid, date, request, captureIssue), shiftTotalsV1:true};
      reviewNote=text(reviewNote,300);
      if(reviewNote){
        const [reviewReason,reviewAction='']=reviewNote.split('|').map(value=>text(value,200));
        for(const job of report.jobs){
          const score=jobPerformance(job,report.machine);
          if(score.goodPercent!=null&&score.goodPercent<100){
            if(!job.performanceReason)job.performanceReason=reviewReason;
            if(!job.correctiveAction)job.correctiveAction=reviewAction||'Admin reviewed for next planning';
          }
        }
      }
      // A multi-location update resolves increments on the server and applies
      // the PO limit to the same write as the approved report. No client-side
      // pre-read can let two reviewers each spend the same remaining quantity.
      const previous=await reportRead(root,`operatorData/${uid}/reports/${date}`);
      report.shiftSummaryKey=safeSegment(previous?.shiftSummaryKey)?previous.shiftSummaryKey:
        (typeof globalThis.crypto?.randomUUID==='function'?'SH_'+globalThis.crypto.randomUUID():newId('V38SH'));
      Object.assign(updates,approvedQuantityUpdates(report,previous),shiftMachineUpdates(report,previous),
        shiftPerformanceUpdates(report,previous));
      if(captureRotations)for(const job of report.jobs) {
        try {
          const receipts=await captureRotations(job,report);
          if(receipts.length)job.rotationReceipts=receipts;
        } catch {}
      }
      if(costSummary)for(const job of report.jobs)job.approvedCostSummary=costSummary(job,report.machine);
      const {dailySalary, shiftSummaryKey, ...view} = report;
      // Preserve operator history access, but keep company machine-cost rates
      // in the Admin canonical record rather than the employee projection.
      view.jobs = report.jobs.map(job => {
        const {approvedCostSummary, ...operatorJob}=job;
        return {...operatorJob, parts:job.parts.map(part=>{
        if (part.rateCalculatedBy !== 'ADMIN_APPROVAL') return part;
        const {machineRateMin, machineRateMax, estimatedCostMin, estimatedCostMax, rateCalculatedBy, sideRate, ...visible} = part;
        return visible;
      })};});
      updates[`operatorData/${uid}/reports/${date}`] = { ...report, processedAt: timestamp, reviewedBy: reviewer };
      updates[`operatorReportViews/${uid}/${date}`] = { ...view, processedAt: timestamp };
      updates[`${ticket}/status`] = 'PROCESSED';
      updates[`${ticket}/submittedLate`] = report.submittedLate;
    }
    try{await root.update(updates);}
    catch(error){
      if(action!=='approve'||!/permission[_ ]denied/i.test(error?.code||error?.message||''))throw error;
      // A conflict should explain the observed shortage, not turn every rules
      // rejection (such as role removal) into a misleading PO error.
      for(const [path,operation] of Object.entries(updates)){
        if(!path.startsWith('reportSideTotals/'))continue;
        const [,batch,side]=path.split('/');
        const before=await reportRead(root,path).catch(()=>null);
        const limit=await reportRead(root,`productionBatches/${batch}/targetQty`).catch(()=>null);
        if(Number.isSafeInteger(limit)&&(before||0)+operation['.sv'].increment>limit)
          throw new ReportError(`PO limit on Side ${side.slice(4)}: ${Math.max(0,limit-(before||0))} pieces remaining. Report is still pending.`);
      }
      throw error;
    }
  }

  function csvCell(value) {
    const string = String(value == null ? '' : value);
    const protectedValue = /^[=+\-@]/.test(string) ? `'${string}` : string;
    return `"${protectedValue.replace(/"/g, '""')}"`;
  }

  return Object.freeze({
    VERSION, ISSUE_MODES, RETURN_ACTIONS, EXCEPTION_CODES, ROUTES, JOB_STATUSES, PART_SIDES, MACHINES, DEFAULT_MACHINE_RATES, SHIFT_COST_EFFECTIVE_AT, OPERATION_STATES, MAX_OPERATOR_MACHINES,
    asArray, objectValues, text, number, whole, nowIso, today, validIsoDate, newId, safeKey,
    escapeHtml, money, normalizeMachineRate, machineRateFor, validateMachineRates, partRateAnalysis, cyclePerformance, jobPlanningEstimate, normalizeOperation, normalizeProductionBatch, operatorBatchView, machineReportBatch, batchAssignmentUpdates, productionBatchStatus, activeBatchOperation, operatorMachineLoad, validateOperatorMachineAssignment, validateOperatorConcurrentStart, transitionProductionBatch, drawingSuggestions, normalizeInsert, validateInsert, ledgerDeltaAt, availableStock, validMonthKey, monthKey, monthKeysEnding, normalizeCompanyProfile, normalizeMonthlyTurnover, issueBusinessDate, consumedIssueQuantity, dashboardBusinessMetrics, monthlyBusinessPerformance,
    normalizeIssueRequest, validateIssueRequest, normalizeReturnRequest,applyOperatorRotations,
    validateReturnRequest, lifeMetrics, parse12HourTime, format12HourTime, routeLabel,
    sideFields, jobProcessStatus, jobSideSummary, normalizePart, normalizeInsertUsage,
    normalizeJob, jobMachineCycle, jobPartSummary, jobRateAnalysis, workTimeline, validateDailyReport,
    reportTotals, jobPerformance, operatorReportPeriod, operatorReportSummary, dailyJobBalance, shopFloorSummary, parseVoiceCommand, edgePerformanceRecords, edgePerformanceSummary, csvCell, ReportError, safeSegment, dateKey, reportDeadline, prepareReport, approvedQuantityUpdates, shiftMachineGroups, shiftMachineUpdates, shiftPerformanceUpdates, submitReportReview
  });
});
