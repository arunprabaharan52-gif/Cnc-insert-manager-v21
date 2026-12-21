const machinePattern=/^(CNC-[1-5]|VMC-1|VTL-1)$/;
export function previousShift(date,shift) {
  if(!['A','B'].includes(shift)||!/^\d{4}-\d{2}-\d{2}$/.test(date))return null;
  const d=new Date(date+'T00:00:00Z');
  if(!Number.isFinite(d.valueOf())||d.toISOString().slice(0,10)!==date)return null;
  if(shift==='B')return {date,shift:'A'};
  d.setUTCDate(d.getUTCDate()-1);
  return {date:d.toISOString().slice(0,10),shift:'B'};
}
export function previousShiftPath(batch,side,machine,date,shift) {
  const prior=previousShift(date,shift);
  if(!prior||typeof batch!=='string'||!/^[^.#$\[\]/\x00-\x1f\x7f]{1,180}$/.test(batch)||
    !Number.isInteger(side)||side<1||side>10||!machinePattern.test(machine))return null;
  return {...prior,path:['shiftMachineTotals',batch,'side'+side,machine,prior.date,prior.shift].join('/')};
}
export function priorShiftText(prior,value,failed=false) {
  if(!prior)return '';
  const label='Previous shift '+prior.shift+' · '+prior.date;
  if(failed)return label+' · Could not load approved production.';
  if(!value||!(Number.isSafeInteger(value.entries)&&value.entries>0)||
    ![value.actual,value.good,value.rejected].every(n=>Number.isSafeInteger(n)&&n>=0)||
    value.actual!==value.good+value.rejected)return label+' · Previous Shift Report Pending';
  return label+' · '+value.actual+' produced · '+value.good+' good · '+value.rejected+' reject';
}

export function aggregatePreviousPerformance(records,quantity) {
  if(!records||typeof records!=='object'||!quantity)return null;
  const list=Object.values(records);
  if(!list.length||list.length>100)return null;
  const fields=['entries','actual','good','rejected','targetRows','targetMilli','valueRows','valuePaise'];
  const sum=Object.fromEntries(fields.map(f=>[f,0]));
  const names=new Set();
  const messages=new Set();
  for(const row of list){
    if(!row||typeof row.operatorName!=='string'||!row.operatorName.trim()||row.operatorName.length>100||
      !fields.every(f=>Number.isSafeInteger(row[f])&&row[f]>=0)||row.entries<1||row.entries>3||
      row.good+row.rejected!==row.actual||row.targetRows>row.entries||row.valueRows>row.entries)return null;
    for(const f of fields)sum[f]+=row[f];
    names.add(row.operatorName);
    if(typeof row.handoverMessage==='string'&&row.handoverMessage.trim()&&row.handoverMessage.length<=500)messages.add(row.handoverMessage.trim());
  }
  if(!fields.every(f=>Number.isSafeInteger(sum[f]))||
    !['entries','actual','good','rejected'].every(f=>sum[f]===quantity[f]))return null;
  return {
    names:[...names].sort(),
    target:sum.entries===sum.targetRows&&sum.targetMilli>0?sum.targetMilli/1000:null,
    performance:sum.entries===sum.targetRows&&sum.targetMilli>0?sum.good*100000/sum.targetMilli:null,
    value:sum.entries===sum.valueRows?sum.valuePaise/100:null,
    messages:[...messages]
  };
}

const labelNumber=(value,digits=1)=>new Intl.NumberFormat('en-IN',{maximumFractionDigits:digits}).format(value);
const rupees=new Intl.NumberFormat('en-IN',{style:'currency',currency:'INR',minimumFractionDigits:0,maximumFractionDigits:2});
export function priorShiftPerformanceText(prior,quantity,records,{targetQty,approvedQty,operator=false}={}){
  const base=priorShiftText(prior,quantity);
  const performance=aggregatePreviousPerformance(records,quantity);
  const lines=[base];
  if(performance){
    lines.push('Operated by: '+performance.names.join(', '));
    lines.push(performance.performance===null?'Shift performance: target not recorded':
      'Shift performance: '+labelNumber(performance.performance)+'% ('+quantity.good+' good / '+labelNumber(performance.target)+' target)');
    if(!operator)lines.push(performance.value===null?'Production value: customer rate not recorded':
      'Production value: '+rupees.format(performance.value));
    if(performance.messages.length)lines.push('Machine handover: '+performance.messages.join(' / '));
  }else if(quantity?.entries>0){
    lines.push(operator?'Operator and performance unavailable for this recorded shift.':'Operator, performance and value unavailable for this recorded shift.');
  }
  if(Number.isSafeInteger(targetQty)&&targetQty>0&&Number.isSafeInteger(approvedQty)&&approvedQty>=0&&approvedQty<=targetQty){
    lines.push('PO progress: '+labelNumber(approvedQty/targetQty*100)+'% ('+approvedQty+' / '+targetQty+') · '+(targetQty-approvedQty)+' remaining');
  }
  return lines.join('\n');
}
