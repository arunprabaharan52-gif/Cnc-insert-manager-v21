(function(root){
"use strict";
const validation=typeof module!=="undefined"&&module.exports?require("./production-validation.js"):root.SRUProductionValidation;
function apply(job,event,actor){
 if(!actor||typeof actor.uid!=="string"||!actor.uid.trim()||!["operator","supervisor","admin"].includes(actor.role))throw Error("Authorized actor required");
 if(!event||typeof event.id!=="string"||!event.id.trim()||!Number.isSafeInteger(event.at)||event.at<=0)throw Error("Event ID and timestamp required");
 const history=job.history||[];
 const old=history.find(h=>h.id===event.id);
 if(old){if(old.side!==event.side||old.type!==event.type||old.qty!==(event.qty??null)||old.uid!==actor.uid)throw Error("Conflicting event ID");return job;}
 if(event.type==="verify"&&actor.role==="operator")throw Error("Supervisor verification required");
 validation.validate(job,event);
 const operations=job.operations.map(op=>({...op}));
 const op=operations[event.side-1];
 if(event.at<(op.lastEventAt||op.setupStartedAt||0))throw Error("Out of order timestamp");
 switch(event.type){
 case "setupStart":op.setupStartedAt=event.at;break;
 case "setupComplete":op.setupCompletedAt=event.at;op.actualSetupMinutes=(event.at-op.setupStartedAt)/60000;break;
 case "production":op.completedQty+=event.qty;break;
 case "verify":op.verified=true;op.verifiedAt=event.at;op.verifiedBy=actor.uid;break;
 }
 op.lastEventAt=event.at;
 return {...job,operations,history:[...history,{id:event.id,side:event.side,type:event.type,qty:event.qty??null,at:event.at,uid:actor.uid,role:actor.role}]};
}
const api=Object.freeze({apply});
if(typeof module!=="undefined"&&module.exports)module.exports=api;else root.SRUProductionEvents=api;
})(globalThis);
