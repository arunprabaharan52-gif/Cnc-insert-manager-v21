import test from 'node:test';
import assert from 'node:assert/strict';
import {productionRows} from '../public/live/production-follow-up.mjs';

const core={
  asArray(value){return Array.isArray(value)?value:Object.values(value||{});},
  normalizeProductionBatch(raw){
    return {...raw,operations:this.asArray(raw.operations),targetQty:Number(raw.targetQty||0)};
  }
};

test('Production Follow-up hides stale batches not linked to canonical work orders',()=>{
  const state={
    workOrders:{order1:{batchId:'BATCH_GOOD',routingState:'READY'}},
    productionBatches:{
      BATCH_GOOD:{batchId:'BATCH_GOOD',active:true,jobName:'PLUG-FLOW',companyName:'BHEL',poNumber:'8200597764',targetQty:6,operations:[{number:1,machine:'CNC-3',state:'PENDING'}]},
      BATCH_STALE:{batchId:'BATCH_STALE',active:true,jobName:'PLUG-FLOW',companyName:'BHEL',poNumber:'8200597764',targetQty:164,operations:[{number:1,machine:'CNC-3',state:'PENDING'}]},
      BATCH_STALE_NO_PO:{batchId:'BATCH_STALE_NO_PO',active:true,jobName:'PLUG-FLOW',companyName:'BHEL',poNumber:'',targetQty:164,operations:[{number:1,machine:'CNC-3',state:'PENDING'}]}
    }
  };
  const rows=productionRows(core,state,[]);
  assert.equal(rows.length,1);
  assert.equal(rows[0].id,'BATCH_GOOD');
  assert.equal(rows[0].qty,6);
});

test('Pending canonical work orders remain visible before allocation',()=>{
  const state={workOrders:{order2:{routingState:'PENDING',jobName:'BONNET',companyName:'BHEL',poNumber:'PO2',quantity:49}},productionBatches:{}};
  const rows=productionRows(core,state,[]);
  assert.equal(rows.length,1);
  assert.equal(rows[0].display,'Allocation Pending');
  assert.equal(rows[0].qty,49);
});
