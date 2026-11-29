(function(root){
"use strict";
const edge=typeof module!=="undefined"&&module.exports?require("./edge-rotation.js"):root.SRUEdgeRotation;
function createInsert({id,sku,edgeCount}){
 if(typeof id!=="string"||!id.trim()||typeof sku!=="string"||!sku.trim())throw Error("Insert identity required");
 return {id,sku,edges:edge.create(edgeCount)};
}
function record(insert,event,actor){
 if(!actor||typeof actor.uid!=="string"||!actor.uid.trim())throw Error("Operator identity required");
 if(!event||!Number.isSafeInteger(event.at)||event.at<=0)throw Error("Timestamp required");
 if(event.type==="production"&&(!event.job||!event.machine||!Number.isFinite(event.durationMinutes)||event.durationMinutes<0))throw Error("Production evidence required");
 const edges=edge.apply(insert.edges,{...event,operator:actor.uid});
 return edges===insert.edges?insert:{...insert,edges};
}
function summary(insert){
 return {id:insert.id,sku:insert.sku,totalPieces:insert.edges.reduce((n,e)=>n+e.quantity,0),edges:insert.edges.map(e=>({number:e.number,status:e.status,quantity:e.quantity,minutes:e.history.filter(h=>h.type==="production").reduce((n,h)=>n+(h.durationMinutes||0),0),history:e.history.slice()}))};
}
const api=Object.freeze({createInsert,record,summary});if(typeof module!=="undefined"&&module.exports)module.exports=api;else root.SRUInsertHistory=api;
})(globalThis);
