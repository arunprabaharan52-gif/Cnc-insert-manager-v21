(function(root){
"use strict";
function createOfficeJob(input){
 const required=k=>{if(typeof input[k]!=="string"||!input[k].trim())throw Error(k+" required");return input[k].trim()};
 if(!Number.isSafeInteger(input.quantity)||input.quantity<1||!Number.isFinite(input.rate)||input.rate<0)throw Error("Invalid quantity or rate");
 const date=required("poDate");if(!/^\d{4}-\d{2}-\d{2}$/.test(date)||!Number.isFinite(Date.parse(date))||new Date(date).toISOString().slice(0,10)!==date)throw Error("Invalid PO date");
 return {id:required("id"),customer:required("customer"),poNumber:required("poNumber"),poDate:date,drawingNumber:required("drawingNumber"),revision:required("revision"),jobName:required("jobName"),authorizedQty:input.quantity,rate:input.rate,orderValue:Math.round(input.quantity*input.rate*100)/100,status:"draft"};
}
function callLetterData(jobs){
 if(!Array.isArray(jobs)||!jobs.length||jobs.some(j=>j.customer!==jobs[0].customer))throw Error("Select jobs for one customer");
 return {customer:jobs[0].customer,items:jobs.map(j=>({jobId:j.id,poNumber:j.poNumber,drawingNumber:j.drawingNumber,revision:j.revision,jobName:j.jobName,quantity:j.authorizedQty}))};
}
function gaugeStatus(dueDate,today){
 for(const d of [dueDate,today])if(typeof d!=="string"||!/^\d{4}-\d{2}-\d{2}$/.test(d)||!Number.isFinite(Date.parse(d))||new Date(d).toISOString().slice(0,10)!==d)throw Error("Invalid date");
 const days=(Date.parse(dueDate)-Date.parse(today))/86400000;
 return {days,status:days<0?"overdue":days<=7?"due-soon":"valid"};
}
const api=Object.freeze({createOfficeJob,callLetterData,gaugeStatus});if(typeof module!=="undefined"&&module.exports)module.exports=api;else root.SRUOfficeMaster=api;
})(globalThis);
