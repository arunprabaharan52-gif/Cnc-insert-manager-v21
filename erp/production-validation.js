/* Shri Ram UK Industries — isolated ERP domain foundation.
 * Pure validation only; not connected to Firebase or existing UI.
 * Persist through an authorized atomic transaction before production use.
 */
(function(root){
"use strict";
function integer(n){return Number.isSafeInteger(n)&&n>=0;}
function validate(job, event){
 if(!job||!integer(job.authorizedQty)||job.authorizedQty===0||!Array.isArray(job.operations)||!job.operations.length) throw Error("Invalid job master");
 if(!event||!integer(event.side)||event.side<1||event.side>job.operations.length) throw Error("Invalid operation");
 const op=job.operations[event.side-1];
 if(!op||!integer(op.completedQty)||op.completedQty>job.authorizedQty) throw Error("Invalid operation quantity");
 const previous=job.operations[event.side-2];
 if(previous&&(!previous.verified||previous.completedQty!==job.authorizedQty)) throw Error("Previous side must be completed and verified");
 switch(event.type){
 case "setupStart":
 if(op.setupStartedAt!=null) throw Error("Setup already started");
 break;
 case "setupComplete":
 if(!Number.isFinite(op.setupStartedAt)||op.setupCompletedAt!=null||!Number.isFinite(event.at)||event.at<op.setupStartedAt) throw Error("Invalid setup completion");
 break;
 case "production":
 if(!Number.isFinite(op.setupCompletedAt)||op.verified) throw Error("Complete setup before production; verified operation is locked");
 if(!integer(event.qty)||event.qty===0||event.qty>job.authorizedQty-op.completedQty) throw Error("Authorized quantity exceeded or invalid");
 break;
 case "verify":
 if(!Number.isFinite(op.setupCompletedAt)||op.completedQty!==job.authorizedQty||op.verified) throw Error("Operation not ready for verification");
 break;
 default: throw Error("Unknown event");
 }
 return true;
}
const api=Object.freeze({validate});
if(typeof module!=="undefined"&&module.exports)module.exports=api;
else root.SRUProductionValidation=api;
})(typeof globalThis!=="undefined"?globalThis:this);
