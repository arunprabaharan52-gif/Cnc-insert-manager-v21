// Accept the same editable Operator fields as the approved V38 screen.
// Assigned jobs, side targets, stock and quantities must be loaded by the
// authenticated backend, not trusted from the browser's copy of the form.
const dayPattern = /^\d{4}-\d{2}-\d{2}$/;
function requireValid(condition, reason) {
  if (!condition) throw new TypeError(reason);
}
function localClock(time, period) {
  const match = /^(0?[1-9]|1[0-2])(?:[.:]([0-5][0-9]))?$/.exec(String(time ?? '').trim());
  requireValid(match && (period === 'AM' || period === 'PM'), 'Select a valid In/Out time and AM/PM.');
  return (+match[1] % 12 + (period === 'PM' ? 12 : 0)) * 60 + +(match[2] || 0);
}
function quantity(raw, field, emptyValue) {
  if (raw == null || String(raw).trim() === '') {
    requireValid(emptyValue != null, field + ' is required.');
    return emptyValue;
  }
  const x = Number(raw);
  requireValid(Number.isSafeInteger(x) && x >= 0, field + ' must be a non-negative whole number.');
  return x;
}
function duration(from, to) {
  return (to - from + 1440) % 1440;
}
// Operator inputs are stopwatch values, not stored decimal-minute rates.
export const CYCLE_INPUT_HELP='40 = 40:00 · 40.2 = 40:20 · 90 = 90:00. Use m:ss or h:mm:ss.';
export function parseCycleSeconds(raw) {
  if (typeof raw !== 'string') return NaN;
  const value=raw.trim().normalize('NFKC').replace(/[௦-௯]/g,c=>String(c.charCodeAt(0)-0xbe6));
  const hms=/^(\d{1,2}):([0-5]\d):([0-5]\d)$/.exec(value);
  const clock=/^(\d{1,3})(?::([0-5]\d)|\.([0-5]\d?))?$/.exec(value);
  if(!hms&&!clock)return NaN;
  const seconds=hms?Number(hms[1])*3600+Number(hms[2])*60+Number(hms[3]):
    Number(clock[1])*60+Number((clock[2]||clock[3]||'00').padEnd(2,'0'));
  return seconds>0&&seconds<=59999?seconds:NaN;
}
export function parseCycle(raw) {
  return parseCycleSeconds(raw)/60;
}
export function entryMinutes(input) {
  const inMinutes=localClock(input.inTime,input.inPeriod), outMinutes=localClock(input.outTime,input.outPeriod);
  const elapsed=duration(inMinutes,outMinutes);
  requireValid(elapsed>0,'In and Out must be different.');
  const recordedBreak=quantity(input.breakMinutes,'Break',0);
  const setup=quantity(input.setupMinutes,'Setup',0);
  const scrap=quantity(input.scrapMinutes,'Scrap',0);
  requireValid(recordedBreak+setup+scrap<elapsed,'Recorded minutes leave no running time.');
  const targetBreak=Math.min(60,recordedBreak),targetScrap=Math.min(5,scrap);
  return {inMinutes,outMinutes,elapsed,recordedBreak,setup,scrap,
    run:elapsed-recordedBreak-setup-scrap,targetBreak,targetScrap,targetRun:Math.max(0,elapsed-targetBreak-setup-targetScrap)};
}

export function machineShiftMinutes(rows,shift) {
  const result=new Map();
  for(const row of rows){
    if(!row.machine)continue;
    const entry=entryMinutes(row);
    const start=entry.inMinutes+(shift==='B'&&entry.inMinutes<720?1440:0);
    const group=result.get(row.machine)||[];
    const stop=Math.max(0,Math.min(entry.run,Number(row.downtimeMinutes)||0));
    group.push({...entry,run:entry.run-stop,downtime:stop,start,end:start+entry.elapsed});
    result.set(row.machine,group);
  }
  return [...result].map(([machine,entries])=>{
    entries.sort((a,b)=>a.start-b.start);
    let end=entries[0].start,gapMinutes=0,overlap=false;
    for(const x of entries){
      if(x.start<end)overlap=true;
      gapMinutes+=Math.max(0,x.start-end);
      end=Math.max(end,x.end);
    }
    const sum=key=>entries.reduce((n,x)=>n+x[key],0);
    return {machine,jobCount:entries.length,overlap,gapMinutes,elapsedMinutes:end-entries[0].start,
      jobMinutes:sum('elapsed'),breakMinutes:sum('recordedBreak'),setupMinutes:sum('setup'),downtimeMinutes:sum('downtime'),runMinutes:sum('run')};
  });
}

export function normalizeOperatorReport(raw, {profile, assignments, scoreStandard=false}) {
  requireValid(profile?.active === true && profile.role === 'operator' && typeof profile.uid === 'string' && profile.uid.length, 'Active Operator login required.');
  requireValid(['A', 'B'].includes(profile.shift), 'Operator shift is missing.');
  const date=String(raw?.date ?? '');
  requireValid(dayPattern.test(date) && Number.isFinite(Date.parse(date)) && new Date(date).toISOString().slice(0,10) === date, 'Choose a valid report date.');
  requireValid(Array.isArray(raw.jobs) && raw.jobs.length >= 1 && raw.jobs.length <= 3, 'Enter one to three jobs.');
  const orderCounts = new Map(), intervals = [];
  const jobs = raw.jobs.map((input,index)=>{
    const label = 'Job ' + (index + 1);
    const job=assignments?.find(row=>row.id===input.jobId && row.ownerUid===profile.uid && row.active!==false);
    requireValid(job,label + ': select a job assigned to this Operator.');
    // The same Side can be allocated on more than one machine. Choosing
    // the first matching side rejects valid work on another assigned machine.
    const sideNumber=Number(input.side);
    const plannedSide=job.sides?.find(row=>row.number===sideNumber&&row.machine===input.machine);
    const emergencyReason=String(input.emergencyReason??'').trim();
    const emergencySide=input.emergency===true?job.sides?.find(row=>row.number===sideNumber):null;
    requireValid(input.emergency!==true||emergencyReason.length>=3&&emergencyReason.length<=200,
      label + ': Emergency காரணத்தை 3 முதல் 200 எழுத்துக்குள் பதிவு செய்யவும்.');
    const side=plannedSide||(emergencySide?{...emergencySide,machine:input.machine,plannedMachine:emergencySide.machine,emergency:true}:null);
    const pair=(input.machine||'Machine not selected')+' · Operation '+(Number.isInteger(sideNumber)&&sideNumber>=1&&sideNumber<=10?sideNumber:'not selected');
    requireValid(side,label + ': '+pair+' is not in the current allocation for this Job. Choose the allocated Machine / Side.');
    const start=localClock(input.inTime,input.inPeriod), end=localClock(input.outTime,input.outPeriod);
    const presence=duration(start,end);
    requireValid(presence>0,label + ': In and Out must be different.');
    const breakMinutes=quantity(input.breakMinutes,'Break',0);
    const setupMinutes=quantity(input.setupMinutes,'Setup',0);
    const compactReason=(text,field)=>{
      const value=String(text??'').trim();
      if(scoreStandard)requireValid(value.length<=200,label+': '+field+' exceeds the 200-character storage limit. Shorten it before saving.');
      return value.slice(0,200);
    };
    if(scoreStandard)compactReason(input.performanceReason,'Performance reason');
    const scrapMinutes=quantity(input.scrapMinutes,'Scrap',0);
    const scrapReason=compactReason(input.scrapReason,'Scrap reason');
    requireValid(breakMinutes+setupMinutes+scrapMinutes<presence,label + ': recorded minutes leave no running time.');
    const runMinutes=presence-breakMinutes-setupMinutes-scrapMinutes;
    const actualCycleSeconds=parseCycleSeconds(input.actualCycle), actualCycle=actualCycleSeconds/60, baselineCycle=Number(side.baselineCycle)||0;
    requireValid(Number.isFinite(actualCycle)&&actualCycle>0,label + ': Enter a valid Cycle Time. '+CYCLE_INPUT_HELP);
    const downtimeMinutes=quantity(input.downtimeMinutes,'Machine stop',0);
    const downtimeReason=compactReason(input.downtimeReason,'Downtime reason');
    const correctiveAction=compactReason(input.correctiveAction,'Corrective action');
    requireValid(downtimeMinutes<=runMinutes,label + ': Downtime cannot exceed job run time.');
    if(!scoreStandard)requireValid(!downtimeMinutes||(downtimeReason&&correctiveAction),label + ': Enter the downtime reason and corrective action.');
    // A genuine no-production shift is still a valid production record. The
    // screen already renders an empty Produced field as zero, so persist the
    // same value instead of showing zero and then rejecting the save.
    const produced=quantity(input.produced,'Produced',0);
    const rejected=quantity(input.rejected,'Rejected',0);
    requireValid(rejected<=produced,label + ': rejects exceed the produced quantity.');
    const remaining=side.remainingQty;
    requireValid(Number.isSafeInteger(remaining)&&remaining>=0,label + ': PO balance is unavailable.');
    const orderKey=JSON.stringify([job.id,side.number]);
    const sum=(orderCounts.get(orderKey)||0)+produced;
    requireValid(sum<=remaining,label + ': produced quantity exceeds the remaining PO quantity for this Side.');
    orderCounts.set(orderKey,sum);
    const jobPlanMinutes=quantity(input.jobPlanMinutes,'Planned job minutes',presence-breakMinutes);
    requireValid(jobPlanMinutes>0&&jobPlanMinutes<=1440,label + ': Enter a valid planned job duration.');
    const timeGapMinutes=Math.max(0,jobPlanMinutes-(presence-breakMinutes));
    const timeGapReason=compactReason(input.timeGapReason,'Time gap reason');
    const setupDelayReason=compactReason(input.setupDelayReason,'Setup delay reason');
    if(!scoreStandard){
      requireValid(!timeGapMinutes||(timeGapReason&&correctiveAction),label + ': Planned time gap: '+timeGapMinutes+' min. Enter the reason and corrective action.');
      requireValid(setupMinutes<=90||(setupDelayReason&&correctiveAction),label + ': Setup delay reason required.');
      requireValid(scrapMinutes<=5||(scrapReason&&correctiveAction),label + ': Scrap handling exceeded 5 minutes. Enter the reason and corrective action.');
    }
    // Factory target policy: only break (maximum 60 minutes), actual setup and
    // scrap handling (maximum 5 minutes) reduce the target. Machine stops and
    // later review reasons remain visible but never make the target easier.
    const targetMinutes=Math.max(0,presence-Math.min(60,breakMinutes)-setupMinutes-Math.min(5,scrapMinutes));
    // The first run cannot have an approved standard yet. Use the operator's
    // measured cycle as the provisional reference; later runs can use the
    // approved baseline without blocking the first Daily Report.
    const referenceSeconds=baselineCycle>0?Math.round(baselineCycle*60):actualCycleSeconds;
    const target=scoreStandard?Math.floor(targetMinutes*60/referenceSeconds):targetMinutes*60/actualCycleSeconds;
    // Night reports are anchored to noon so 03:00 sorts after 19:00.
    const anchor=profile.shift==='B'&&start<720?start+1440:start;
    intervals.push({start:anchor,end:anchor+presence,machine:side.machine});
    return {jobId:job.id,side:side.number,machine:side.machine,
      ...(side.emergency?{emergency:true,plannedMachine:side.plannedMachine,emergencyReason}:{}),
      presence,breakMinutes,setupMinutes,scrapMinutes,scrapReason,runMinutes,targetMinutes,baselineCycle,actualCycle,actualCycleSeconds,downtimeMinutes,downtimeReason,jobPlanMinutes,timeGapMinutes,timeGapReason,setupDelayReason,target,produced,rejected,good:produced-rejected,percent:target>0?Math.round((scoreStandard?produced-rejected:produced)/target*1000)/10:null,entryClosed:input.entryClosed===true};
  });
  if(raw.machinePlan!=null){
    const plan=raw.machinePlan, used=new Set(jobs.map(job=>job.machine));
    requireValid(Array.isArray(plan)&&plan.length>=1&&plan.length<=2&&new Set(plan).size===plan.length&&
      used.size===plan.length&&plan.every(m=>used.has(m)), 'Use the chosen 1 or 2 machines; record each selected machine.');
  }
  const events=intervals.flatMap(i=>[{time:i.start,change:1,machine:i.machine},{time:i.end,change:-1,machine:i.machine}]).sort((a,b)=>a.time-b.time||a.change-b.change);
  const machines=new Set();
  for(const event of events){
    if(event.change<0) machines.delete(event.machine);
    else {
      requireValid(!machines.has(event.machine),'Two jobs on the same machine cannot overlap.');
      machines.add(event.machine);
      requireValid(machines.size<=2,'No more than two concurrent machines.');
    }
  }
  return {date,ownerUid:profile.uid,shift:profile.shift,notes:String(raw.note??'').trim().slice(0,500),status:'PENDING',jobs};
}
