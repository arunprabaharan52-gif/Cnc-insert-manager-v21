(function(root){
"use strict";
function qualityRecord({jobId,reportType,inspector,measurements}){
 if(typeof jobId!=="string"||!jobId.trim()||typeof inspector!=="string"||!inspector.trim()||!["IR","ER","IRDR"].includes(reportType)||!Array.isArray(measurements)||!measurements.length)throw Error("Incomplete inspection");
 const rows=measurements.map(m=>{if(typeof m.characteristic!=="string"||!m.characteristic.trim()||![m.lower,m.upper,m.actual].every(Number.isFinite)||m.lower>m.upper)throw Error("Invalid measurement");return {...m,result:m.actual>=m.lower&&m.actual<=m.upper?"PASS":"FAIL"}});
 return {jobId,reportType,inspector,measurements:rows,result:rows.every(r=>r.result==="PASS")?"PASS":"FAIL",status:"draft",requiresHumanApproval:true};
}
function deliveryBalance({authorizedQty,acceptedQty,deliveredQty}){
 if(![authorizedQty,acceptedQty,deliveredQty].every(n=>Number.isSafeInteger(n)&&n>=0)||acceptedQty>authorizedQty||deliveredQty>acceptedQty)throw Error("Invalid delivery quantities");
 return {pendingProductionOrAcceptance:authorizedQty-acceptedQty,readyToDeliver:acceptedQty-deliveredQty,pendingDelivery:authorizedQty-deliveredQty};
}
function documentRecord({jobId,type,reference,revision}){
 if(!["PO","DRAWING","PIV","CALL_LETTER","IR","ER","IRDR"].includes(type)||[jobId,reference,revision].some(v=>typeof v!=="string"||!v.trim()))throw Error("Incomplete document reference");
 return {jobId,type,reference,revision,status:"pending-review"};
}
const api=Object.freeze({qualityRecord,deliveryBalance,documentRecord});if(typeof module!=="undefined"&&module.exports)module.exports=api;else root.SRUOfficeQuality=api;
})(globalThis);
