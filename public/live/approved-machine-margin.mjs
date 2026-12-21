// Call with canonical Admin-approved operatorData reports only. Never use pending requests.
const moneyRound = n => Number.isFinite(n) ? Math.round((n + Number.EPSILON) * 100) / 100 : null;
const field = v => typeof v === 'number' ? v : Number.NaN;
const withValue = (a,b,fn) => a == null || b == null ? null : moneyRound(fn(a,b));

export function approvedMachineMargin(C, raw = {}, fallbackMachine = '', {reference=false} = {}) {
  const job=C.normalizeJob(raw);
  const parts=C.asArray(raw.parts);
  const part=parts.length===1?parts[0]:null;
  const machine=job.workMachine||String(fallbackMachine||'').trim().toUpperCase();
  const verifiedMachine=!!machine&&String(part?.machine||'').trim().toUpperCase()===machine&&C.MACHINES.some(row=>row.code===machine);
  const side=Number.isInteger(part?.number)&&part.number>=1&&part.number<=10&&part.side==='SIDE-'+part.number?part.number:null;
  const scoped=verifiedMachine&&side!=null;
  const good=Number.isSafeInteger(raw.good)&&raw.good>=0?raw.good:null;
  const unitRate=scoped&&field(part.sideRate)>0?part.sideRate:null;
  const value=withValue(good,unitRate,(q,r)=>q*r);
  const trustedRate=['SERVER','ADMIN_APPROVAL'].includes(String(part?.rateCalculatedBy||'').toUpperCase());
  const min=field(part?.machineRateMin),max=field(part?.machineRateMax);
  const savedRate=scoped&&trustedRate&&min>0&&Number.isFinite(max)&&max>=min;
  const fallback=scoped&&reference&&part?.machineRateMin==null&&part?.machineRateMax==null?C.DEFAULT_MACHINE_RATES?.[machine]:null;
  const minRate=savedRate?min:fallback?.minPerMinute??null;
  const maxRate=savedRate?max:fallback?.maxPerMinute??null;
  const actualCycle=field(part?.cycleMinutes)>0?Number(part.cycleMinutes):null;
  const chargeableMinutes=job.activeMinutes>0&&Number.isFinite(job.runMinutes)?job.runMinutes:null;
  const costPerPieceMin=withValue(actualCycle,minRate,(m,r)=>m*r);
  const costPerPieceMax=withValue(actualCycle,maxRate,(m,r)=>m*r);
  const costMin=withValue(chargeableMinutes,minRate,(m,r)=>m*r);
  const costMax=withValue(chargeableMinutes,maxRate,(m,r)=>m*r);
  const contributionMin=withValue(value,costMax,(v,c)=>v-c);
  const contributionMax=withValue(value,costMin,(v,c)=>v-c);
  const profitMin=contributionMin,profitMax=contributionMax;
  const profitStatus=profitMin==null||profitMax==null?'NOT AVAILABLE':profitMin>0?'PROFIT':profitMax<0?'LOSS':profitMin===0&&profitMax===0?'BREAK-EVEN':'BORDERLINE';
  const profitPerPieceMin=withValue(actualCycle,maxRate,(m,r)=>unitRate==null?NaN:unitRate-m*r);
  const profitPerPieceMax=withValue(actualCycle,minRate,(m,r)=>unitRate==null?NaN:unitRate-m*r);
  const profitCycleLimit=unitRate!=null&&maxRate!=null?unitRate/maxRate:null;
  const lossCycleLimit=unitRate!=null&&minRate!=null?unitRate/minRate:null;
  const cycleRateStatus=actualCycle==null||profitCycleLimit==null||lossCycleLimit==null?'NOT AVAILABLE':
    minRate===maxRate&&Math.abs(actualCycle-profitCycleLimit)<1e-8?'BREAK-EVEN':
    actualCycle<=profitCycleLimit?'PROFIT':actualCycle>lossCycleLimit?'LOSS':'BORDERLINE';
  return {
    job:job.name,machine,side,good,rejected:Number.isSafeInteger(raw.rejected)&&raw.rejected>=0?raw.rejected:null,
    unitRate,value,chargeableMinutes,minRate,maxRate,
    ratePerSecondMin:minRate==null?null:moneyRound(minRate/60),ratePerSecondMax:maxRate==null?null:moneyRound(maxRate/60),
    costPerPieceMin,costPerPieceMax,profitPerPieceMin,profitPerPieceMax,costMin,costMax,contributionMin,contributionMax,
    marginMin:value>0&&contributionMin!=null?moneyRound(contributionMin*100/value):null,
    marginMax:value>0&&contributionMax!=null?moneyRound(contributionMax*100/value):null,
    profitMin,profitMax,profitStatus,actualCycle,profitCycleLimit,lossCycleLimit,cycleRateStatus,
    profitMarginMin:value>0&&profitMin!=null?moneyRound(profitMin*100/value):null,
    profitMarginMax:value>0&&profitMax!=null?moneyRound(profitMax*100/value):null,
    rateBasis:savedRate?String(part.rateCalculatedBy).toUpperCase():fallback?'STANDARD_SHIFT':null,
    costUnavailable:!scoped?'Machine / side split not recorded':minRate==null?'Saved machine rate unavailable':chargeableMinutes==null?'Running time unavailable':null
  };
}

// Read-only Admin preview. Never trust price/rate fields carried in a pending operator request.
export function pendingMachineMargin(C,raw,batch,settings){
  const parts=C.asArray(raw?.parts), p=parts.length===1?parts[0]:null;
  if(!p||!batch||batch.batchId!==raw.batchId||batch.active===false||raw.workMachine!==p.machine||p.side!=='SIDE-'+p.number||p.partNo!==batch.partNo)return null;
  const op=C.asArray(batch.operations).find(r=>r.number===p.number&&r.machine===p.machine);
  if(!op)return null;
  const rate=C.machineRateFor(settings||{},op.machine);
  const actualPart={...p,sideRate:Number(op.customerRate)||0,machineRateMin:rate.minPerMinute,machineRateMax:rate.maxPerMinute,rateCalculatedBy:'ADMIN_APPROVAL'};
  return {...approvedMachineMargin(C,{...raw,name:batch.jobName,parts:[actualPart]},op.machine),rateBasis:'ADMIN_PREVIEW'};
}
export function approvedProductionSummary(rows) {
  if(!rows.length)return {total:null,knownValue:null,missingRows:0};
  const known=rows.filter(r=>r.value!=null);
  const knownValue=known.length?moneyRound(known.reduce((sum,r)=>sum+r.value,0)):null;
  return {total:known.length===rows.length?knownValue:null,knownValue,missingRows:rows.length-known.length};
}

export function machineMarginLabel(C,row) {
  const money=v=>v==null?'Not available':C.money(v);
  const range=(a,b,fmt)=>a==null||b==null?'Not available':a===b?fmt(a):fmt(a)+' to '+fmt(b);
  const value=row.value==null?'Not available':row.good+' × '+money(row.unitRate)+' = '+money(row.value);
  const rate=range(row.minRate,row.maxRate,money);
  const time=row.actualCycle==null?'measured cycle not recorded':row.actualCycle+' min actual cycle';
  const profit=row.profitMin==null?'Not available':range(row.profitMin,row.profitMax,money);
  return [
    [row.machine,row.side==null?'Side not verified':'Side '+row.side].filter(Boolean).join(' · '),
    'Production value: '+value,
    'Cost / piece: '+range(row.costPerPieceMin,row.costPerPieceMax,money)+(row.costMin==null?' ('+row.costUnavailable+')':' ('+time+' × '+rate+'/min)'),
    'Profit / Loss per piece: '+range(row.profitPerPieceMin,row.profitPerPieceMax,money),
    'Total machine cost: '+range(row.costMin,row.costMax,money),
    'Estimated Profit / Loss: '+profit+' · '+row.profitStatus,
    'Profit margin: '+range(row.profitMarginMin,row.profitMarginMax,v=>v.toFixed(2)+'%'),
    'Cycle guide: Profit at/below '+(row.profitCycleLimit==null?'Not available':row.profitCycleLimit.toFixed(2)+' min')+
      ' · Loss above '+(row.lossCycleLimit==null?'Not available':row.lossCycleLimit.toFixed(2)+' min')+' · '+row.cycleRateStatus,
    'Total P/L = production value − (recorded running minutes × all-inclusive machine ₹/min). No separate deductions.'
  ].join('\n');
}
