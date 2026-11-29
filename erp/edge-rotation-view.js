(function(root){
"use strict";
const styles={unused:["#15803d","Unused"],active:["#facc15","In use"],partial:["#facc15","Partially used / available"],finished:["#b91c1c","Finished"]};
function render(container,edges){
 if(!container||!Array.isArray(edges))throw Error("Invalid edge view");
 const grid=document.createElement("div");
 grid.style.cssText="display:grid;grid-template-columns:repeat(auto-fit,minmax(105px,1fr));gap:10px";
 for(const edge of edges){
 const [color,label]=styles[edge.status]||["#64748b","Unknown"];
 const card=document.createElement("div");
 card.style.cssText="border:1px solid #cbd5e1;border-radius:12px;padding:12px;text-align:center;background:#fff;color:#17212b";
 const circle=document.createElement("div");
 circle.style.cssText="width:76px;height:76px;border-radius:50%;margin:0 auto 8px;display:grid;place-content:center;font-weight:bold;white-space:pre-line;background:"+color+";color:"+(color==="#facc15"?"#17212b":"#fff");
 circle.textContent="E"+edge.number+"\n"+edge.quantity+" Pcs";
 const status=document.createElement("div");status.textContent=label;
 card.append(circle,status);grid.append(card);
 }
 container.replaceChildren(grid);
}
root.SRUEdgeView=Object.freeze({render});
})(globalThis);
