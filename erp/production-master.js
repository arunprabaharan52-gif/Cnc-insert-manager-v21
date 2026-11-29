(function(root){
"use strict";
function draft({id,customer,poNumber,drawingNumber,drawingName,jobName,quantity,revision,operations,documents}){
 for(const [k,v] of Object.entries({id,customer,poNumber,drawingNumber,drawingName,jobName,revision}))if(typeof v!=="string"||!v.trim())throw Error(k+" required");
 if(!Number.isSafeInteger(quantity)||quantity<1||!Array.isArray(operations)||!operations.length)throw Error("Quantity and operations required");
 const ops=operations.map((o,i)=>{if(!["CNC","VMC","VTL","LATHE","DRILLING","MILLING","CUTTING"].includes(o.machineType)||typeof o.machine!=="string"||!o.machine.trim()||!Number.isFinite(o.cycleMinutes)||o.cycleMinutes<=0||!Number.isFinite(o.setupMinutes)||o.setupMinutes<0)throw Error("Invalid operation");return {...o,side:i+1,completedQty:0,setupCompletedAt:null};});
 if(!documents||!documents.po||!documents.drawing)throw Error("PO and drawing references required");
 return {id,customer,poNumber,drawingNumber,drawingName,jobName,revision,authorizedQty:quantity,operations:ops,documents,status:"pending-review"};
}
const api=Object.freeze({draft});if(typeof module!=="undefined"&&module.exports)module.exports=api;else root.SRUProductionMaster=api;
})(globalThis);
