import test from 'node:test';
import assert from 'node:assert/strict';
import {jobFlow,productionRows} from '../public/live/production-follow-up.mjs';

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

test('Job flow shows the running side and mandatory finishing sequence',()=>{
  const state={
    workOrders:{order1:{batchId:'BATCH_GOOD',routingState:'READY'}},
    productionBatches:{BATCH_GOOD:{active:true,jobName:'FLOW',targetQty:10,operations:[
      {number:1,machine:'CNC-1',state:'COMPLETE'},{number:2,machine:'CNC-2',state:'PENDING'}
    ]}},
    productionFollowUp:{BATCH_GOOD:{0:{configured:true,punch:true,done:{}}}}
  };
  const [row]=productionRows(core,state,[{batchId:'BATCH_GOOD',routeIndex:1,machine:'CNC-2',liveRun:{startedAt:1}}]);
  assert.deepEqual(row.extras.map(x=>x.key),['clean','punch','qc','oil','packing']);
  const flow=jobFlow(row);
  assert.equal(flow.find(x=>x.key==='side-2').state,'active');
  assert.equal(flow.find(x=>x.key==='clean').state,'waiting');
  assert.equal(flow.at(-1).key,'dispatch');
});

test('Packing is the final required stage before Dispatch Ready',()=>{
  const state={
    workOrders:{order1:{batchId:'BATCH_GOOD',routingState:'READY'}},
    productionBatches:{BATCH_GOOD:{active:true,jobName:'FLOW',targetQty:10,operations:[{number:1,machine:'CNC-1',state:'COMPLETE'}]}},
    productionFollowUp:{BATCH_GOOD:{0:{configured:true,done:{clean:{at:1},qc:{at:2},oil:{at:3}}}}}
  };
  const [row]=productionRows(core,state,[]);
  assert.equal(row.next.key,'packing');
  assert.equal(row.ready,false);
  assert.equal(jobFlow(row).find(x=>x.key==='packing').state,'active');
});
