(function(root){
"use strict";
function receipt(x){
 for(const k of ["id","name","grade","brand"])if(typeof x[k]!=="string"||!x[k].trim())throw Error(k+" required");
 if(!["regular","sample"].includes(x.kind)||!Number.isSafeInteger(x.quantity)||x.quantity<1||!Number.isSafeInteger(x.edgeCount)||x.edgeCount<1||x.edgeCount>32)throw Error("Invalid insert receipt");
 if(x.kind==="sample"&&(typeof x.trialReference!=="string"||!x.trialReference.trim()))throw Error("Sample trial reference required");
 return {id:x.id,name:x.name,grade:x.grade,brand:x.brand,kind:x.kind,quantity:x.quantity,edgeCount:x.edgeCount,trialReference:x.kind==="sample"?x.trialReference:null};
}
function stockAlert(quantity){if(!Number.isSafeInteger(quantity)||quantity<0)throw Error("Invalid stock");return {quantity,threshold:5,low:quantity<5};}
function trialAnalysis(insert,history){
 if(insert.kind!=="sample"||!Array.isArray(history)||history.length!==insert.edgeCount)throw Error("Sample edge history required");
 const seen=new Set();
 const edges=history.map(e=>{if(!Number.isSafeInteger(e.number)||e.number<1||e.number>insert.edgeCount||seen.has(e.number)||!Number.isSafeInteger(e.quantity)||e.quantity<0||!Number.isFinite(e.minutes)||e.minutes<0)throw Error("Invalid edge evidence");seen.add(e.number);return {number:e.number,quantity:e.quantity,minutes:e.minutes,status:e.status,history:e.history||[]};});
 return {trialReference:insert.trialReference,brand:insert.brand,grade:insert.grade,name:insert.name,edges,totalPieces:edges.reduce((s,e)=>s+e.quantity,0)};
}
function issuePriority(receipts,trialReference){return receipts.filter(r=>r.quantity>0&&r.kind==="sample"&&r.trialReference===trialReference);}
const api=Object.freeze({receipt,stockAlert,trialAnalysis,issuePriority});if(typeof module!=="undefined"&&module.exports)module.exports=api;else root.SRUInsertMaster=api;
})(globalThis);
