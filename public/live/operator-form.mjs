import {scopedJobInsert,isBoxReturn,isEdgeCarry} from './job-insert-scope.mjs?v=continue-edge1';
import {compactEdgeStrip} from './compact-edge-strip.mjs';
import {mountDraftTools,draftEntryMatches} from './operator-draft-v1.mjs';
import {mountMachineInsertPanel} from './machine-insert-panel.mjs';
import {targetForStandard,renderCurrentShiftSummary} from './current-shift-score.mjs';
import {approvedCardModel,renderApprovedCards} from './approved-report-cards.mjs?v=insert-review-edge1';
import {edgeDisplayRows,rotationReceipt} from './insert-edge-display.mjs?v=edge-receipt1';
import {insertPickRows,pickOptions} from './insert-quick-pick.mjs';
import {TOOL_POSITIONS,namedPosition,positionLabel} from './insert-positions.mjs';
import {workChoices,suggestedWork,progressText,fixedCycle,cycleInput,SCRAP_REASONS,scrapDelay} from './operator-quick-entry.mjs';
import {addTamilMic,assertConfirmedVoiceScope} from './tamil-dictation.mjs?v=voice-capture4';
import {addDelayReasonTools} from './operator-delay-reasons.mjs?v=delay-reasons1';
import {projectClose} from './job-auto-close.mjs';
import {entryMinutes,machineShiftMinutes,parseCycle,parseCycleSeconds,CYCLE_INPUT_HELP} from './operator-report.mjs?v=report-machine-side1';
const qs=(el,s)=>el.querySelector(s);
const qsa=(el,s)=>[...el.querySelectorAll(s)];
const values=o=>Array.isArray(o)?o.filter(Boolean):Object.values(o||{});
function field(card,name,selector='input,select'){
  const label=qsa(card,'label').find(l=>l.textContent.trim()===name);
  const el=label?.parentElement.querySelector(selector);
  if(!el) throw new Error('Approved V38 field not found: '+name);
  return el;
}
function setOptions(select, first, rows) {
  const doc=select.ownerDocument;
  const elements=[['',first],...rows].map(([value,label])=>{
    const option=doc.createElement('option'); option.value=String(value); option.textContent=String(label); return option;
  });
  select.replaceChildren(...elements);
}
function reportMessage(raw){
  const text=String(raw);
  const translations=[
    ['எதிர்பார்த்த அளவுக்கு முன் Edge மாற்றுவதற்கான காரணத்தை எழுதுங்க.','Enter the reason for changing the edge before its expected life.'],
    ['இந்த Edge-ன் Start Count மாறிவிட்டது. புதிய நிலையைப் பாருங்க.','The edge Start Count changed. Refresh the Insert status.'],
    ['Start / End Count சரிபாருங்க. End Count குறைவாக இருக்கக் கூடாது.','End Count must be at least the Start Count.'],
    ['நல்ல பீஸ் + Reject எண்ணிக்கை, End Count − Start Count உடன் பொருந்தணும்.','Good and rejected parts must add up to End Count minus Start Count.'],
    ['இந்த Edge-க்கு End Count அவசியம்.','Enter the End Count for this edge.'],
    ['Edge 1 Start Count: மிஷின் மானிட்டரில் உள்ள முழு எண்ணை கொடுங்க.','Enter Edge 1 Start Count as a whole number from the machine display.'],
    ['Edge ஏற்கெனவே மாறியிருக்கிறது. புதிய நிலையைப் பார்த்து மீண்டும் அனுப்புங்க.','This edge has already changed. Refresh and try again.'],
    ['Insert Start / End Count மற்றும் ஓடிய பீஸ் பொருந்தவில்லை.','Start/End Count does not match the reported quantity.'],
    ['அதே Insert-ன் வேறு Edge பதிவுகளில் கவுண்ட் ஒன்றுடன் ஒன்று மோதக் கூடாது.','Count ranges for different edges on the same Insert must not overlap.'],
  ];
  let result=text;
  for(const [a,b] of translations)result=result.replaceAll(a,b);
  return result;
}
const readCount=raw=>/^\d+$/.test(raw)&&Number(raw)<=2147483647?Number(raw):null;
const machineLabel=machine=>String(machine||'').replace('CNC-','CNC ').replace(/^(VMC|VTL)-1$/,'$1');
export const machineKey=machine=>{
  const compact=String(machine||'').trim().toUpperCase().replace(/[\s_]+/g,'-');
  const cnc=/^CNC-?(\d+)$/.exec(compact);
  if(cnc)return 'CNC-'+cnc[1];
  return /^(VMC|VTL)$/.test(compact)?compact+'-1':compact;
};
const sameMachine=(a,b)=>machineKey(a)===machineKey(b);
export async function mountOperatorForm({document,bridge,today,watch,machineStatus,shifts}) {
  const form=document.getElementById('reportForm'), editors=document.getElementById('jobEditors');
  const status=document.getElementById('reportStatus'), summary=document.getElementById('savedReportSummary');
  const submit=qs(form,'button[type=submit]');
  const state={busy:false,request:null,approved:null,savedCurrent:null,attempt:null};
  const edgeSaveNotice=document.createElement('p');
  edgeSaveNotice.setAttribute('role','status');edgeSaveNotice.className='report-hint';edgeSaveNotice.hidden=true;
  status.after(edgeSaveNotice);
  const date=document.getElementById('reportDate');
  const history=document.getElementById('myApprovedReportCards');
  const first=qs(editors,':scope > section');
  const initialTemplate=first.cloneNode(true);
  submit.disabled=true;
  const day=today();
  const {profile,assignments,issues:initialIssues=[],catalog=[],machines=[],machineRoutesDenied=false}=await bridge.operatorContext(day);
  let issues=initialIssues, issueTickets={}, returnTickets={};
  const stockPickRows=insertPickRows(catalog);
  date.value=day; date.defaultValue=day;
  document.getElementById('operatorIdentity').textContent=profile.displayName||profile.operatorCode;
  document.getElementById('operatorCodeLabel').textContent=profile.operatorCode+' · Shift '+profile.shift;
  document.getElementById('reportShift').value=profile.shift;
  document.getElementById('reportShift').disabled=true;
  document.getElementById('reportSalary').value=String(profile.dailySalary||0);
  addTamilMic(document.getElementById('reportNote'),{uiLanguage:'en',consentKey:profile.active===true?profile.uid:undefined,getScope:()=>date.value});
  const headerMachine=document.getElementById('reportMachine');
  const allowed=assignments.filter(b=>b.active!==false);
  const secondMachine=document.getElementById('secondMachine'),machineCount=document.getElementById('machineCount');
    let machineOptions=[];
  function refreshMachineOptions(){
    const prior=headerMachine.value;
    machineOptions=[...new Set([...machines,...allowed.flatMap(b=>values(b.operations).map(o=>o.machine)),
      ...issues.filter(i=>i.status==='OPEN').map(i=>i.machine)].filter(Boolean).map(machineKey))].map(m=>[m,machineLabel(m)]);
    setOptions(headerMachine,'Select primary machine',machineOptions);
    if(machineOptions.some(([m])=>m===prior))headerMachine.value=prior;
    else {
      const active=[...new Set(allowed.flatMap(b=>values(b.operations).map(o=>o.machine)))].filter(m=>machineOptions.some(([code])=>code===m));
      if(active.length===1)headerMachine.value=active[0];
    }
  }
  refreshMachineOptions();
  const chosen=()=>[headerMachine.value,...(machineCount.value==='2'?[secondMachine.value]:[])].filter(Boolean);
  const rebindJobs=[],noticeContexts=[];
  let syncInbox=()=>{};
  if(shifts?.inbox){
    const panel=document.createElement('details');panel.className='report-help shift-notice-inbox';
    const summary=document.createElement('summary');summary.textContent='Shift Notices';
    const controls=document.createElement('label');controls.textContent='Notice Machine';
    const picker=document.createElement('select');picker.setAttribute('aria-label','Notice machine');
    controls.append(picker);panel.append(summary,controls);editors.before(panel);
    const open=shifts.inbox(panel,profile.shift);
    picker.onchange=()=>syncInbox();
    syncInbox=()=>{
      const current=picker.value,machines=chosen();
      setOptions(picker,'Group notices only',machines.map(machine=>[machine,machineLabel(machine)]));
      picker.value=machines.includes(current)?current:machines[0]||'';
      const machine=picker.value||null,context=noticeContexts.map(read=>read()).find(row=>row?.machine===machine&&row.batchId);
      open(context||machine);
    };
  }
  function bindMachines(){
    const prior=secondMachine.value;
    setOptions(secondMachine,'Select second machine',machineOptions.filter(([m])=>m!==headerMachine.value));
    if(Array.from(secondMachine.options).some(o=>o.value===prior))secondMachine.value=prior;
    document.getElementById('secondMachineField').hidden=machineCount.value!=='2';
    syncInbox();
    for(const fn of rebindJobs)fn();
    if(rebindJobs.length)refreshTiming();
  }
  if(machineOptions.length===1)headerMachine.value=machineOptions[0][0];
  for(const el of [headerMachine,secondMachine,machineCount])el.addEventListener('change',bindMachines);
  bindMachines();
  const shiftTotals=document.getElementById('reportTotals');
  const shiftDetails=document.createElement('details'), shiftToggle=document.createElement('summary');
  shiftToggle.textContent='Machine Time Breakdown'; shiftDetails.className='report-help';
  const shiftDetail=document.createElement('div');
  shiftDetail.style.whiteSpace='pre-line';
  shiftDetails.hidden=true;
  shiftDetails.append(shiftToggle,shiftDetail); shiftTotals.after(shiftDetails);
  const clockFields=card=>{
    const v=aria=>qs(card,'[aria-label="'+aria+'"]').value;
    return {inTime:v('In time'),inPeriod:v('In period'),outTime:v('Out time'),outPeriod:v('Out period'),
      breakMinutes:field(card,'Break minutes').value,setupMinutes:field(card,'Setup minutes').value,scrapMinutes:qs(card,'[data-scrap-minutes]').value};
  };
  const hm=minutes=>Math.floor(minutes/60)+'h '+String(minutes%60).padStart(2,'0')+'m';
  const cycleUnit=card=>qs(card,'[data-cycle-unit]')?.value==='SECONDS'?'SECONDS':'MINUTES';
  const cycleEntry=(card,value=field(card,'Actual cycle (min:sec)').value)=>{
    const raw=String(value??'').trim();
    if(cycleUnit(card)!=='SECONDS'||!/^\d+(?:\.\d+)?$/.test(raw))return raw;
    const seconds=Number(raw);
    return seconds>0?cycleInput(Math.round(seconds)):raw;
  };
  const cycleDisplay=(card,seconds)=>cycleUnit(card)==='SECONDS'?String(Math.round(seconds)):cycleInput(seconds);
  function normalizeCycleField(el,card=el.closest('section')){
    const seconds=parseCycleSeconds(cycleEntry(card,el.value));
    if(Number.isFinite(seconds))el.value=cycleDisplay(card,seconds);
  }
  function refreshTiming(){
    const rows=[];
    let target=0, produced=0, comparable=0;
    for(const card of qsa(editors,':scope > section')){
      if(card.hidden)continue;
      const b=allowed.find(x=>x.batchId===field(card,'Job / Drawing').value);
      const op=card.selectedOperation?.()||values(b?.operations).find(o=>o.number===Number(field(card,'Machine / Side').value));
      const cells=qsa(card,'.summary-strip b');
      for(const cell of cells)cell.textContent='—';
      const formula=qs(card,'[data-target-formula]');
      if(!op){delete card.dataset.performancePercent;if(formula)formula.textContent='Target கணக்கு: Job / Side தேர்வு செய்ததும் காண்பிக்கப்படும்.';card.updateDelayTools?.({});continue;}
      const clock=clockFields(card);
      try{
        const timing=entryMinutes(clock);
        const stopped=Number(qs(card,'[data-stop-minutes]').value)||0;
        const actualField=field(card,'Actual cycle (min:sec)'), hint=actualField.parentElement.querySelector('small');
        const cycleSeconds=parseCycleSeconds(cycleEntry(card,actualField.value)), cycle=cycleSeconds/60;
        const standard=fixedCycle(op,date.value);
        const reference=standard||(cycleSeconds>0?cycleSeconds:0);
        actualField.setAttribute('aria-invalid',String(!!actualField.value.trim()&&!Number.isFinite(cycleSeconds)));
        const netMinutes=timing.targetRun;
        const rowTarget=targetForStandard(netMinutes*60,reference);
        if(formula)formula.textContent=reference>0?
          'Target கணக்கு: '+timing.elapsed+' min − Break '+timing.targetBreak+(timing.recordedBreak>60?' (60 min cap)':'')+
          ' − Setup '+timing.setup+' − Scrap '+timing.targetScrap+(timing.scrap>5?' (5 min cap)':'')+
          ' = Target time '+netMinutes+' min ÷ Cycle '+cycleInput(reference)+(standard?' (Standard)':' (Estimate)')+' = '+rowTarget+' pcs. Machine Stop target-ல் கழிக்கப்படாது.':
          'Target கணக்கு: Cycle Time பதிவு செய்ததும் Auto Target கணக்கிடப்படும்.';
        if(rowTarget===null)cells[1].textContent='Enter Cycle Time';
        const plan=Number(qs(card,'[data-plan-minutes]').value)||timing.elapsed-timing.recordedBreak;
        const gap=Math.max(0,plan-(timing.elapsed-timing.recordedBreak));
        const notice=qs(card,'[data-time-question]');
        const questions=[];
        if(gap>0)questions.push('திட்ட நேரத்திலிருந்து '+gap+' நிமிடம் குறைவு. ஏன்?');
        if(stopped>0)questions.push('Job ஓட்டத்தின் போது '+stopped+' நிமிடம் மிஷின் ஏன் நின்றது?');
        if(timing.setup>90)questions.push('Setup 90 நிமிடத்துக்கு மேல். ஏன்?');
        
        if(timing.scrap>5)questions.push('Scrap handling 5 நிமிடத்துக்கு மேல். ஏன்?');
        notice.textContent=questions.length?questions.join(' ')+' Operator Save தடுக்கப்படாது; Admin review-ல் காரணம் பதிவு செய்யப்படும்.':'';
        if(hint)hint.textContent=cycleSeconds>0?('பதியும் Cycle: '+Math.floor(cycleSeconds/60)+' நிமிடம் '+(cycleSeconds%60)+' விநாடி · ஏற்றி இறக்கும் நேரம் உட்பட.'):
          CYCLE_INPUT_HELP+' ஏற்றி இறக்கும் நேரமும் சேர்த்து அளக்கவும்.';
        const raw=qs(card,'[aria-label="Produced quantity"]').value;
        const actual=raw===''?null:Number(raw);
        const rejectValue=Number(qs(card,'[aria-label="Reject quantity"]').value);
        const lowOutput=Number.isSafeInteger(actual)&&actual>=0&&
          Number.isSafeInteger(rejectValue)&&rejectValue>=0&&rejectValue<=actual&&rowTarget>0&&actual-rejectValue<rowTarget;
        const tolerance=standard>0&&cycle>0?globalThis.CNCV37?.cyclePerformance?.(standard/60,cycle)?.status:null;
        const cycleDelay=tolerance==='WATCH'||tolerance==='IMPROVEMENT REQUIRED';
        const flags={reason:stopped>0||lowOutput||cycleDelay,breakdown:stopped>0,shortage:lowOutput,cycle:cycleDelay,
          timeGap:gap>0,setup:timing.setup>90,scrap:timing.scrap>5};
        card.updateDelayTools?.({...flags,action:Object.values(flags).some(Boolean)});
        cells[0].textContent=hm(Math.max(0,timing.run-stopped));
        if(Number.isFinite(rowTarget)){target+=rowTarget;cells[1].textContent=rowTarget+' pcs';}
        if(actual!=null&&Number.isSafeInteger(actual)&&actual>=0){
          produced+=actual;cells[2].textContent=actual+' pcs';
          if(rowTarget>0){
            const rejectRaw=qs(card,'[aria-label="Reject quantity"]').value;
            const rej=Number(rejectRaw);
            if(Number.isInteger(rej)&&rej>=0&&rej<=actual){const percent=(actual-rej)/rowTarget*100;comparable+=actual-rej;cells[3].textContent=percent.toFixed(1)+'%';card.dataset.performancePercent=String(percent);}
          }else cells[3].textContent=rowTarget===null?'—':'No comparable target';
        }
        rows.push({...clock,machine:op.machine,downtimeMinutes:stopped});
      }catch{delete card.dataset.performancePercent;card.updateDelayTools?.({});}
    }
    const all=machineShiftMinutes(rows,profile.shift);
    const cells=qsa(shiftTotals,'b');
    cells[0].textContent=profile.shift;
    cells[1].textContent=all.map(row=>machineLabel(row.machine)).join(' + ')||'—';
    cells[2].textContent=target?target.toFixed(1):'—';
    cells[3].textContent=rows.length?String(produced):'—';
    cells[4].textContent=target?(comparable/target*100).toFixed(1)+'%':'No target';
    shiftDetails.hidden=!all.length;
    shiftDetail.textContent=all.map(r=>r.overlap?machineLabel(r.machine)+' · Job times overlap.':
      machineLabel(r.machine)+' · '+r.jobCount+' Job · Run '+hm(r.runMinutes)+
      ' · Downtime '+hm(r.downtimeMinutes)+' · Setup '+hm(r.setupMinutes)+' · Recorded break '+hm(r.breakMinutes)+' · Job gap '+hm(r.gapMinutes)).join('\n');
  }
  function configure(card,index){
    let sharedMounts=[],mountRead=0;
    const visibleIssues=()=>[...issues,...sharedMounts.filter(m=>!issues.some(i=>i.issueId===m.issueId))];
    async function refreshMountedEdges(force=false){
      const seq=++mountRead;
      const b=selected(),op=selectedOperation();
      if(!force)sharedMounts=[];
      if(!b||!op||!bridge.mountedMachineEdges||usingManaged()||card.hidden)return;
      const scope=reportInsertScope;
      try{
        const mounts=await bridge.mountedMachineEdges({batchId:b.batchId,side:op.number,machine:op.machine});
        if(seq!==mountRead||scope!==reportInsertScope)return;
        sharedMounts=mounts;
        // Refresh a true owner view too, without replacing amounts or owner data.
        issues=issues.map(issue=>{
          const fresh=mounts.find(m=>m.issueId===issue.issueId&&m.currentEdgeNumber>=issue.currentEdgeNumber);
          if(!fresh)return issue;
          const {machineSharedMount,...publicFields}=fresh;
          return {...issue,...publicFields};
        });
        qsa(card,'[data-insert-slot]').forEach(row=>row.refreshInsertList());
      }catch(e){
        if(seq!==mountRead||scope!==reportInsertScope)return;
        if(force)throw e;
        edgeActionStatus.hidden=false;edgeActionStatus.textContent='மெஷின் Edge நிலையைப் படிக்க முடியவில்லை. Refresh Insert Status பயன்படுத்துங்க.';
      }
    }
    const job=field(card,'Job / Drawing'), side=field(card,'Machine / Side');
    const emergencyBox=document.createElement('div');emergencyBox.className='field-note';
    const emergencyLabel=document.createElement('label'),emergencyToggle=document.createElement('input');
    emergencyToggle.type='checkbox';emergencyToggle.dataset.emergencySide='';
    emergencyLabel.append(emergencyToggle,' Emergency / Unplanned Side');
    const emergencyReason=document.createElement('input');emergencyReason.type='text';emergencyReason.maxLength=200;
    emergencyReason.placeholder='Reason: urgent delivery / Side balance high';emergencyReason.dataset.emergencyReason='';emergencyReason.hidden=true;
    const emergencyHelp=document.createElement('small');emergencyHelp.textContent='இந்த மெஷினில் திட்டமிடாத Side-ஐ அவசரமாக ஓட்டலாம். எல்லா மெஷின் quantity-யும் ஒரே Side total-ல் சேரும்.';
    emergencyBox.append(emergencyLabel,emergencyReason,emergencyHelp);side.parentElement.after(emergencyBox);
    const heading=qs(card,'h3'), description=qs(card,'.page-title .muted'), badge=qs(card,'.page-title .pill');
    const drawingButton=document.createElement('button');drawingButton.type='button';drawingButton.textContent='📄 View Drawing';drawingButton.hidden=true;
    description.after(drawingButton);
    drawingButton.onclick=async()=>{
      const selectedBatch=selected();if(!selectedBatch)return;
      const popup=document.defaultView.open('','_blank');drawingButton.disabled=true;
      try{
        const file=await bridge.drawingDocument?.(selectedBatch.batchId);
        if(!file)throw Error('இந்த Job-க்கு Drawing attach செய்யப்படவில்லை. Admin-ஐ தொடர்பு கொள்ளவும்.');
        const raw=atob(file.bytes),bytes=Uint8Array.from(raw,c=>c.charCodeAt(0));
        const mime={pdf:'application/pdf',jpeg:'image/jpeg',png:'image/png',webp:'image/webp'}[file.type]||'application/octet-stream';
        const url=URL.createObjectURL(new Blob([bytes],{type:mime}));
        if(popup)popup.location.href=url;else location.href=url;
        setTimeout(()=>URL.revokeObjectURL(url),120000);
      }catch(error){popup?.close();description.textContent=error.message||'Drawing open failed.';}finally{drawingButton.disabled=false;}
    };
    const poBalance=qs(card,'[data-po-balance]');
    const handoverCard=document.createElement('section'),handoverHeading=document.createElement('strong');
    handoverCard.className='field-note previous-shift-card';
    handoverHeading.textContent='Previous Shift – Reference Only';
    const handover=document.createElement('p');
    handover.style.whiteSpace='pre-line';
    const handoverActions=document.createElement('div');handoverActions.className='actions';
    const listenHandover=document.createElement('button');listenHandover.type='button';listenHandover.textContent='🔊 Listen / கேள்';
    const handoverAck=document.createElement('label'),handoverCheck=document.createElement('input');handoverCheck.type='checkbox';
    handoverAck.append(handoverCheck,' படித்தேன் / கேட்டேன்');handoverActions.append(listenHandover,handoverAck);
    handoverCard.append(handoverHeading,handover,handoverActions);card.handoverCheck=handoverCheck;
    const entryHeading=document.createElement('h4');
    entryHeading.textContent='Current Shift Production Entry';
    handover.setAttribute('aria-live','polite');
    handoverCard.hidden=true;
    poBalance.after(handoverCard,entryHeading);
    let handoverVersion=0;
    listenHandover.onclick=()=>{if(!handover.textContent)return;document.defaultView.speechSynthesis?.cancel();const speech=new document.defaultView.SpeechSynthesisUtterance(handover.textContent);speech.lang='ta-IN';speech.onend=()=>{handoverCheck.checked=true;};document.defaultView.speechSynthesis?.speak(speech);};
    const live=document.createElement('details');
    live.className='report-help live-progress';live.hidden=true;live.open=false;live.dataset.liveStatusDetails='';
    const liveTitle=document.createElement('summary');liveTitle.textContent='Live Status · தேவைப்பட்டால் மட்டும்';live.append(liveTitle);
    let refreshLive=()=>{};
    if(machineStatus){
      const hint=document.createElement('small');hint.lang='ta';hint.textContent='இந்த Side-ல் இதுவரை ஓடிய நல்ல பீஸ்களின் மொத்த எண்ணை கொடுக்கவும். இது Status மட்டும்; Daily Report தனியாக Save செய்யவும்.';
      live.append(hint);
      const input=(title,type='number')=>{
        const l=document.createElement('label'),n=document.createElement('input');
        l.textContent=title;n.type=type;if(type==='number'){n.min='0';n.step='1';n.inputMode='numeric';}
        l.append(n);live.append(l);return n;
      };
      const cycle=input('Measured Cycle (min:sec)','text'),good=input('Cumulative Good Pieces'),setup=input('Remaining Setup (min)');
      cycle.placeholder='40 or 40:20';cycle.title=CYCLE_INPUT_HELP;cycle.inputMode='text';setup.value='0';
      let cycleEdited=false;
      cycle.addEventListener('input',()=>{cycleEdited=true;});
      cycle.addEventListener('blur',()=>normalizeCycleField(cycle));
      const buttons=document.createElement('div');buttons.className='actions';live.append(buttons);
      const control=document.createElement('div'),status=document.createElement('p');
      control.style.gridColumn='1 / -1';control.className='field-note';control.hidden=true;
      control.dataset.machineRunControl='';status.setAttribute('role','status');control.append(status,live);
      side.parentElement.after(control);
      card.machineRunNote=message=>{if(!control.hidden)status.textContent=message;};
      let seq=0,busy=false,lastKey='';
      const selectedKey=()=>job.value+'/'+side.value+'/'+(selectedOperation()?.machine||'');
      refreshLive=async()=>{
        const key=selectedKey();
        if(key===lastKey)return;lastKey=key;
        const order=++seq;
        if(selectedOperation()?.emergency){
          live.hidden=true;control.hidden=false;
          status.textContent='Emergency / Unplanned run · Daily Report Save செய்ததும் இந்த quantity அதே Side total-ல் சேரும்.';
          return;
        }
        live.hidden=!job.value||!side.value;control.hidden=live.hidden;
        if(live.hidden)return;
        status.textContent='Loading latest status…';good.value='';cycle.value='';cycleEdited=false;setup.value='0';
        try{
          const row=await machineStatus.read(job.value,Number(side.value),selectedOperation()?.machine);
          if(order!==seq)return;
          const op=selectedOperation();
          good.value=String(Math.max(row?.goodDone||0,op?.completedQty||0));
          const measured=row?.seconds||parseCycleSeconds(cycleEntry(card))||Math.round((op?.lastReportedCycle||op?.actualCycleMinutes||op?.cycleMinutes||0)*60);
          if(measured&&!cycleEdited)cycle.value=cycleDisplay(card,measured);
          setup.value=String(row?.setup||0);
          status.textContent=row?.stage==='REVIEW'?'Awaiting Admin verification.':row?(row.stage==='RUNNING'?'Running · ':'Paused · ')+row.goodDone+' good pcs.':'Job selected. வேலை ஆரம்பித்தால் Set Running அழுத்துங்க.';
        }catch(error){if(order===seq)status.textContent=error?.message||'Running நிலையைப் படிக்க முடியவில்லை.';}
      };
      const nextHint=document.createElement('div');live.append(nextHint);
      const showNext=async(entry,key)=>{
        nextHint.replaceChildren();
        if(!machineStatus.choose||!entry.machine)return;
        const batch=allowed.find(x=>x.batchId===entry.batchId);
        const route=batch?.operations?.findIndex(x=>x?.machine===entry.machine&&Number(x.number)===entry.side);
        try{
          const result=await machineStatus.choose(entry.machine,allowed,{batchId:entry.batchId,index:route});
          if(selectedKey()!==key||!result?.next||result.current)return;
          const next=result.next,button=document.createElement('button');
          button.type='button';button.textContent='Start Next · '+next.jobName+' · S'+next.side;
          nextHint.append(button);
          button.onclick=()=>{
            const add=qsa(card,'button').find(b=>b.textContent.includes('Add Job'));
            if(!add||add.disabled){nextHint.textContent='Next: '+next.jobName+' · Save this Daily Report before adding another Job.';return;}
            const n=editors.children.length;
            add.click();
            const fresh=editors.lastElementChild;
            if(editors.children.length>n&&fresh?.applyPlanningChoice){
              fresh.dataset.queueMachine=next.machine;
              fresh.syncPlanningRoutes?.();
              void fresh.applyPlanningChoice(next,true);
              fresh.scrollIntoView?.({block:'start'});
            }
          };
        }catch{/* A live run still saves if the optional queue cannot be read. */}
      };
      for(const [title,action] of [['Set Running','SELECT'],['Start Running / Update','RUN'],['Pause Side','PAUSE'],['Finish Side','REVIEW']]){
        const button=document.createElement('button');button.type='button';button.textContent=title;if(action==='RUN')button.className='edge-primary-action';if(action==='SELECT')live.before(button);else buttons.append(button);
        button.onclick=async()=>{
          if(action==='SELECT'){await card.activateSelectedRun?.();return;}
          if(busy)return;
          if(date.value!==today()){status.textContent='Live machine selection is only for today.';return;}
          const key=selectedKey();
          busy=true;qsa(buttons,'button').forEach(x=>x.disabled=true);
          status.textContent='Saving status…';
          try{
            const actual=cycleEntry(card);
            const seconds=parseCycleSeconds(cycleEntry(card,(cycleEdited&&cycle.value.trim())||(!cycleEdited&&actual)||cycle.value||actual));
            if(action==='RUN'&&!Number.isFinite(seconds))throw Error('Measured Cycle: '+CYCLE_INPUT_HELP);
            const entry={batchId:job.value,side:Number(side.value),machine:selectedOperation()?.machine,action,good:good.value===''?NaN:Number(good.value),
              seconds:Number.isFinite(seconds)?seconds:0,setup:Number(setup.value||0)};
            const saved=await machineStatus.save(entry);
            if(selectedKey()===key){
              nextHint.replaceChildren();
              status.textContent=(saved.stage==='RUNNING'?'Running':saved.stage==='PAUSED'?'Paused':'Awaiting Admin verification')+' · '+saved.goodDone+' good pcs.';
              if(saved.stage!=='RUNNING')void showNext(entry,key);
            }
          }catch(e){if(selectedKey()===key)status.textContent=/already running a Job/.test(e.message||'')?'வேறு Job இந்த மிஷினில் Running. முதலில் அந்த Job-ஐ Pause பண்ணுங்க. Daily Report-ஐ இப்பவே Save செய்யலாம்.':e.message||'Status could not be saved.';}
          finally{busy=false;qsa(buttons,'button').forEach(x=>x.disabled=false);}
        };
      }
      let selectionRequest=0, selectionQueue=Promise.resolve();
      card.activateSelectedRun=async(options={})=>{
        if(date.value!==today()||usingManaged()||!selectedOperation()||selectedOperation()?.emergency)return;
        const key=selectedKey(),request=++selectionRequest;
        ++seq;
        const actual=cycleEntry(card);
        const hintSeconds=parseCycleSeconds(cycleEntry(card,(cycleEdited&&cycle.value.trim())||actual||cycle.value));
        const entry={batchId:job.value,side:Number(side.value),machine:selectedOperation().machine,action:'SELECT',...options,
          ...(Number.isFinite(hintSeconds)?{cycleHint:hintSeconds}:{})};
        nextHint.replaceChildren();status.textContent='Saving selected Job…';
        try{
          const next=selectionQueue.then(()=>request===selectionRequest&&selectedKey()===key?machineStatus.save(entry):null);
          selectionQueue=next.catch(()=>null);
          const saved=await next;
          if(saved&&request===selectionRequest&&selectedKey()===key){good.value=String(saved.goodDone);if(!cycleEdited&&saved.seconds)cycle.value=cycleDisplay(card,saved.seconds);status.textContent='Running · '+saved.goodDone+' good pcs.';}
        }catch(e){if(request===selectionRequest&&selectedKey()===key)status.textContent=e.message||'Machine status not saved.';}
      };
    }
    const managedRun=document.createElement('div'), managedText=document.createElement('p');
    managedRun.className='actions';managedRun.hidden=true;
    managedText.setAttribute('role','status');managedRun.append(managedText);
    qs(card,'.form-grid').after(managedRun);
    function renderManagedRun(op){
      managedRun.hidden=!usingManaged()||typeof bridge.recordMachineAction!=='function'||!op;
      if(managedRun.hidden)return;
      live.hidden=true;
      const state=op.state;
      const transitions=state==='QUEUED'?[['SETUP','Start Setup']]:
        state==='SETUP'?[['START','Start Running']]:
        state==='RUNNING'?[['BREAK','Record Break'],['STOP','Stop Machine']]:
        ['BREAK','STOPPED','PAUSED'].includes(state)?[['RESUME','Resume Run']]:[];
      managedText.textContent='Machine status: '+state;
      for(const b of qsa(managedRun,'button'))b.remove();
      for(const [action,label] of transitions){
        const button=document.createElement('button');button.type='button';button.textContent=label;managedRun.append(button);
        button.onclick=async()=>{
          const selectedId=job.value; qsa(managedRun,'button').forEach(n=>n.disabled=true);
          const stateFor={SETUP:'SETUP',START:'RUNNING',RESUME:'RUNNING',BREAK:'BREAK',STOP:'STOPPED'};
          try{
            await bridge.recordMachineAction(date.value,selectedId,action);
            if(job.value===selectedId){op.state=stateFor[action];renderManagedRun(op);}
          }catch(e){managedText.textContent=e?.message||'Machine update not confirmed.';qsa(managedRun,'button').forEach(n=>n.disabled=false);}
        };
      }
    }
    const resetCounters=['Break minutes','Setup minutes','Actual cycle (min:sec)'];
    for(const label of resetCounters)field(card,label).value='';
    for(const aria of ['In time','Out time','Produced quantity','Reject quantity'])qs(card,'input[aria-label="'+aria+'"]').value='';
    for(const item of qsa(card,'.summary-strip b'))item.textContent='—';
    const targetDetails=document.createElement('details');
    targetDetails.className='report-help';
    const targetSummary=document.createElement('summary');
    targetSummary.textContent='Target கணக்கு';
    const targetFormula=document.createElement('p');
    targetFormula.className='field-note target-formula';
    targetFormula.dataset.targetFormula='';
    targetFormula.textContent='Job / Side தேர்வு செய்ததும் கணக்கு வரும்.';
    targetDetails.append(targetSummary,targetFormula);
    qs(card,'.summary-strip').after(targetDetails);
    heading.textContent='Job '+index; description.textContent='';
    badge.textContent='NOT SELECTED';
    const base=field(card,'Insert / Brand / Grade').closest('div.card');
    const clean=base.cloneNode(true);
    const insertGroup=document.createElement('details'),insertSummary=document.createElement('summary');
    insertGroup.className='report-help';
    insertSummary.textContent='Insert / Edge';insertGroup.append(insertSummary);
    const edgeOverview=document.createElement('section');
    edgeOverview.className='machine-edge-overview';edgeOverview.hidden=true;
    edgeOverview.setAttribute('aria-label','Current machine Insert edges');
    const oldInsertBox=document.createElement('details');
    oldInsertBox.className='report-help';oldInsertBox.hidden=true;
    oldInsertBox.setAttribute('aria-label','Previous Job Inserts / Pending Return');
    base.before(edgeOverview,oldInsertBox,insertGroup);insertGroup.append(base);
    // Enable the new panel only when the authenticated transaction bridge
    // provides reads, requests, rotations and atomic report integration.
    const managed=bridge.machineInserts;
    const usingManaged=()=>managed?.atomicReport===true&&(managed.supportsBatch?.(job.value)??true);
    const machineInsertHost=document.createElement('section');
    let panel;
    if(managed?.atomicReport===true){
      machineInsertHost.setAttribute('aria-label','Machine Insert Positions');
      insertGroup.before(machineInsertHost);
      panel=mountMachineInsertPanel(machineInsertHost,{service:managed,scope:()=>{
        const b=selected(),o=selectedOperation();
        return usingManaged()&&b&&o?{machine:o.machine,batchId:b.batchId,side:o.number,date:date.value}:null;
      }});
      card.managedInsertSelected=usingManaged;
      card.readMachineCounters=()=>usingManaged()?panel.reportCounters():{};
      machineInsertHost.hidden=true;
    }
    const redrawMachineEdges=()=>{
      const ids=cardMachines(),op=selectedOperation(),batch=selected();
      const machine=op?.machine||(ids.length===1?ids[0]:null);
      const open=op&&machine?visibleIssues().filter(i=>i.status==='OPEN'&&sameMachine(i.machine,machine)):[];
      const boxPending=id=>values(returnTickets).find(t=>t.issueId===id&&t.status==='PENDING'&&isBoxReturn(t));
      const carryPending=id=>values(returnTickets).find(t=>t.issueId===id&&t.status==='PENDING'&&isEdgeCarry(t));
      const active=open.filter(i=>scopedJobInsert(i,batch,op,allowed)&&!boxPending(i.issueId)&&!carryPending(i.issueId));
      const switched=open.filter(i=>!scopedJobInsert(i,batch,op,allowed)||boxPending(i.issueId)||carryPending(i.issueId));
      oldInsertBox.hidden=!switched.length;oldInsertBox.replaceChildren();
      if(switched.length){
        const summary=document.createElement('summary');
        const waiting=switched.filter(i=>boxPending(i.issueId)).length;
        summary.textContent='Previous / Unlinked Inserts · '+switched.length+' · Pending Return '+waiting;
        oldInsertBox.append(summary);
        for(const issue of switched){
          const row=document.createElement('p'),carry=carryPending(issue.issueId),ticket=boxPending(issue.issueId);
          const remaining=Number.isInteger(issue.edgesPerInsert)&&Number.isInteger(issue.currentEdgeNumber)?
            Math.max(0,issue.edgesPerInsert-issue.currentEdgeNumber):null;
          row.textContent=[issue.job||'Job link not recorded',issue.insertName||issue.sku,positionLabel(issue.toolPosition),
            remaining!=null?remaining+' unused edges':null,carry?'Continue Edge · Pending Admin':ticket?'Pending Admin Return':null].filter(Boolean).join(' · ');
          oldInsertBox.append(row);
          if(ticket||carry||scopedJobInsert(issue,batch,op,allowed)||typeof bridge.requestBoxReturn!=='function'||
            issue.verificationMethod!=='ADMIN_MANUAL'||issue.ownerUid!==profile.uid||issue.quantity!==1||issue.machineLifeManagedV1)continue;
          const action=document.createElement('button');action.type='button';action.textContent='தனி பாக்ஸில் வைத்தேன் · Return கேட்கவும்';
          action.onclick=async()=>{
            if(!document.defaultView.confirm('இந்த Insert-ஐ மிஷினிலிருந்து கழற்றி, பழைய Job பெயருடன் தனி பாக்ஸில் வைத்தீங்களா?'))return;
            const end=document.defaultView.prompt('கழட்டும்போது மிஷினில் இருந்த End Count (தெரியாவிட்டால் காலியாக விடுங்க):','');
            if(end===null)return;
            const note=document.defaultView.prompt('மீதி அளவு குறிப்பு (உதா: 3 inch; விருப்பம்):','');
            if(note===null)return;
            if(selected()?.batchId!==batch.batchId||selectedOperation()?.number!==op.number)return;
            action.disabled=true;
            try{
              const saved=await bridge.requestBoxReturn({date:date.value,batchId:batch.batchId,side:op.number,issueId:issue.issueId,physical:true,observedEndCount:end,remainingNote:note});
              returnTickets[saved.requestId]={requestId:saved.requestId,issueId:issue.issueId,status:'PENDING',boxReturnV1:true,action:'PART_USED_RETURN'};
              qsa(card,'[data-insert-slot]').forEach(slot=>slot.refreshInsertList?.());
              redrawMachineEdges();
            }catch(error){row.textContent=error.message;action.disabled=false;}
          };
          if(issue.reportBatch&&issue.reportSide&&namedPosition(issue.toolPosition)&&typeof bridge.requestContinueEdge==='function'){
            const keep=document.createElement('button');keep.type='button';keep.textContent='Continue Edge '+issue.currentEdgeNumber;
            keep.onclick=async()=>{
              const count=document.defaultView.prompt('அதே Insert / Edge பொருத்தியிருந்தால், Job மாறும்போது மெஷினில் உள்ள Count மட்டும் கொடுங்க:','');
              if(count===null||selected()?.batchId!==batch.batchId||selectedOperation()?.number!==op.number)return;
              keep.disabled=true;action.disabled=true;
              try{
                const saved=await bridge.requestContinueEdge({date:date.value,batchId:batch.batchId,side:op.number,issueId:issue.issueId,count,keepMounted:true});
                returnTickets[saved.requestId]={requestId:saved.requestId,issueId:issue.issueId,status:'PENDING',continueEdgeV1:true,action:'PART_USED_RETURN'};
                redrawMachineEdges();
              }catch(error){row.textContent=error.message;keep.disabled=false;action.disabled=false;}
            };
            oldInsertBox.append(keep);
          }
          oldInsertBox.append(action);
        }
      }
      edgeOverview.hidden=!op||!machine;edgeOverview.replaceChildren();
      if(!edgeOverview.hidden){
        const pending=values(issueTickets).filter(t=>t.status==='PENDING'&&scopedJobInsert(t,batch,op,allowed));
        if(pending.length){
          const hint=document.createElement('p');hint.textContent=pending.length+' புதிய Insert கோரிக்கை · Stock Issue உறுதி நிலுவை';edgeOverview.append(hint);
        }
        const request=document.createElement('button');request.type='button';request.className='edge-new-action';
        request.textContent='புதிய Insert கேட்கவும்';
        request.onclick=()=>{
          const slots=qsa(card,'[data-insert-slot]');
          let target=slots.find(x=>!field(x,'Insert / Brand / Grade').value&&x.dataset.issuePending!=='true');
          if(!target&&slots.length<6){addInsert.click();target=qsa(card,'[data-insert-slot]').at(-1);}
          insertGroup.open=true;
          if(target)target.openNewInsert();
          else{edgeActionStatus.hidden=false;edgeActionStatus.textContent='இந்த Job-ல் ஆறு Insert rows நிரம்பியிருக்கு.';}
        };
        if(switched.some(i=>!scopedJobInsert(i,batch,op,allowed)&&i.reportBatch&&i.reportSide&&
          i.verificationMethod==='ADMIN_MANUAL'&&i.ownerUid===profile.uid&&i.quantity===1&&namedPosition(i.toolPosition)&&
          !i.machineLifeManagedV1)&&typeof bridge.requestContinueEdge==='function'){
          const keep=document.createElement('button');keep.type='button';keep.className='edge-new-action';keep.textContent='Continue Edge';
          keep.onclick=()=>{oldInsertBox.open=true;oldInsertBox.querySelector('summary')?.focus();oldInsertBox.scrollIntoView?.({block:'nearest'});};
          edgeOverview.append(keep);
        }
        edgeOverview.append(request);
      }
      if(edgeOverview.hidden)return;
      const heading=document.createElement('strong');heading.textContent=machineLabel(machine)+' · இந்த Job Insert Edges';
      edgeOverview.append(heading);
      if(!active.length){const row=document.createElement('small');row.textContent='இந்த Job-க்கு Insert இன்னும் இணைக்கப்படவில்லை.';edgeOverview.append(row);}
      for(const issue of active){
        const title=document.createElement('strong');title.className='compact-insert-label';
        title.textContent=[positionLabel(issue.toolPosition),issue.insertName||issue.sku,issue.brand,issue.grade].filter(Boolean).join(' · ');
        const strip=compactEdgeStrip(document,edgeDisplayRows(issue).map(e=>({...e,lifePieces:e.total,startCount:e.start,endCount:e.end})));
        const row=document.createElement('section');row.className='compact-live-insert';
        const buttons=document.createElement('div');buttons.className='compact-live-actions';
        row.append(title,strip,buttons);edgeOverview.append(row);
        if(op&&issue.quantity===1&&issue.machineLifeManagedV1!==true){
          const action=document.createElement('button');action.type='button';action.className='edge-primary-action';
          const eligible=issue.verificationMethod==='ADMIN_MANUAL'&&(issue.ownerUid===profile.uid||issue.machineSharedMount===true);
          const edge=issue.currentEdgeNumber;
          action.textContent=eligible&&Number.isInteger(edge)&&edge>0&&edge<issue.edgesPerInsert?
            'Rotate Edge '+edge+' → '+(edge+1):'Edge Rotation';
          if(eligible&&Number.isInteger(edge)&&edge>0&&edge<issue.edgesPerInsert){
            action.onclick=()=>focusInsertAction(issue,'rotate');
            buttons.append(action);
          }else{
            const note=document.createElement('small');
            note.textContent=eligible&&edge===issue.edgesPerInsert?
              'கடைசி Edge. Insert மாற்ற / Return செய்ய Supervisor-ஐ அணுகுங்க.':
              'இந்த Insert-ஐ Rotate செய்ய அனுமதி உறுதியாகவில்லை. Supervisor-ஐ அணுகுங்க.';
            row.append(note);
          }
        }
        if(op&&issue.quantity===1&&!issue.machineSharedMount){
          const add=document.createElement('button');add.type='button';
          add.textContent='இந்த Job Report-ல் சேர்க்கவும்';
          add.onclick=()=>{
            focusInsertAction(issue,'report');
          };
          buttons.append(add);
        }
        if(!strip.children.length){
          const note=document.createElement('small');note.textContent='—';row.append(note);
        }
      }
    };
    const buttons=qsa(card,'button[type=button]');
    const addInsert=buttons.find(b=>b.textContent.includes('Add Insert'));
    const addJob=buttons.find(b=>b.textContent.includes('Add Job'));
    const edgeActionStatus=document.createElement('p');
    edgeActionStatus.setAttribute('role','status');edgeActionStatus.hidden=true;
    edgeOverview.after(edgeActionStatus);
    function focusInsertAction(issue,kind){
      if(!scopedJobInsert(issue,selected(),selectedOperation(),allowed))return;
      const slots=qsa(card,'[data-insert-slot]');
      const existing=slots.find(x=>field(x,'Insert / Brand / Grade').value===issue.issueId);
      let target=existing||slots.find(x=>!field(x,'Insert / Brand / Grade').value&&x.dataset.issuePending!=='true');
      if(!target&&slots.length<6){addInsert.click();target=qsa(card,'[data-insert-slot]').at(-1);}
      insertGroup.open=true;
      if(!target){
        edgeActionStatus.hidden=false;
        edgeActionStatus.textContent='இந்த Job-ல் ஆறு Insert rows நிரம்பியிருக்கு. இந்த Insert ஏற்கனவே பதிவு செய்த row-ஐத் திறங்க.';
        return;
      }
      edgeActionStatus.hidden=true;
      if(!existing)target.bindReportedInsert(issue.issueId);
      if(kind==='rotate')target.openInsertRotation();
      else {
        const start=qs(target,'[data-segment-start]');
        start.scrollIntoView?.({block:'center'});start.focus();
      }
    }
    card.dataset.entryClosed='false';
    const close=document.createElement('button');
    close.type='button';
    close.textContent='Job Close';
    close.setAttribute('aria-pressed','false');
    addJob.before(close);
    const info=document.createElement('span');
    info.className='muted';
    addJob.parentElement.after(info);
    const notes=document.createElement('details');notes.className='report-help';
    const toggle=document.createElement('summary');toggle.textContent='காரணம் / அடுத்த நடவடிக்கை (விருப்பம் · Admin பின்னர் சேர்க்கலாம்)';
    notes.append(toggle);
    const stopLabel=document.createElement('label'), stopInput=document.createElement('input');
    stopLabel.textContent='Downtime (min)';stopInput.type='number';stopInput.min='0';stopInput.step='1';stopInput.dataset.stopMinutes='';stopLabel.append(stopInput);notes.append(stopLabel);
    const numberField=(label,key)=>{
      const row=document.createElement('label'), input=document.createElement('input');
      row.textContent=label;input.type='number';input.min='0';input.step='1';input.setAttribute(key,'');row.append(input);notes.append(row);
    };
    numberField('Planned Job Time (min, excluding breaks)','data-plan-minutes');
    const scrapRow=document.createElement('div');scrapRow.className='quick-scrap';
    const scrapLabel=document.createElement('label'), scrapCheck=document.createElement('input');
    scrapCheck.type='checkbox';scrapCheck.dataset.scrapRemoved='';scrapLabel.append(scrapCheck,' Scrap Removal (5 min)');
    const scrapMore=document.createElement('details'), scrapTitle=document.createElement('summary');
    scrapTitle.textContent='Different time';scrapMore.hidden=true;scrapMore.append(scrapTitle);
    const scrapActual=document.createElement('input');scrapActual.type='number';scrapActual.min='1';scrapActual.step='1';
    scrapActual.inputMode='numeric';scrapActual.dataset.scrapActual='';scrapActual.value='5';
    const actualLabel=document.createElement('label');actualLabel.append('Actual scrap minutes',scrapActual);scrapMore.append(actualLabel);
    const scrapMinutes=document.createElement('input');scrapMinutes.type='hidden';scrapMinutes.dataset.scrapMinutes='';
    const scrapChoice=document.createElement('select');scrapChoice.dataset.scrapChoice='';
    setOptions(scrapChoice,'Select reason',SCRAP_REASONS.map(r=>[r,r]));
    scrapRow.append(scrapLabel,scrapMore,scrapMinutes);
    const question=document.createElement('p');question.setAttribute('data-time-question','');question.setAttribute('role','status');question.lang='ta';notes.append(question);
    for(const [key,label] of [['reason','Downtime / Low Output Reason'],['timeGap','Planned Time Gap Reason'],['setup','Setup Delay Reason'],['scrap','Scrap Handling Delay Reason'],['action','Corrective Action']]){
      const wrapper=document.createElement('label'),box=document.createElement('textarea');
      wrapper.textContent=label;box.maxLength=200;box.dataset.jobCostNote=key;box.rows=2;
      if(key==='scrap')wrapper.append(scrapChoice);
      wrapper.append(box);notes.append(wrapper);addTamilMic(box,{uiLanguage:'en',consentKey:profile.active===true?profile.uid:undefined,
        maxReasonLength:()=>key==='scrap'&&scrapChoice.value&&scrapChoice.value!=='Other'?200-(scrapChoice.value.length+3):200,getScope:()=>JSON.stringify([date.value,profile.shift,
        field(card,'Job / Drawing').value,field(card,'Machine / Side').value,key])});
      if(key==='scrap'){wrapper.hidden=true;wrapper.nextElementSibling.hidden=true;wrapper.nextElementSibling.dataset.scrapVoice='';}
    }
    info.after(notes);notes.before(scrapRow);
    card.updateDelayTools=addDelayReasonTools(notes);
    const syncScrap=()=>{
      scrapMore.hidden=!scrapCheck.checked;
      if(!scrapCheck.checked){scrapActual.value='5';scrapMore.open=false;}
      scrapMinutes.value=scrapCheck.checked?scrapActual.value:'0';
      const reasonWrap=qs(notes,'[data-job-cost-note="scrap"]').parentElement,over=Number(scrapMinutes.value)>5;
      reasonWrap.hidden=!over;qs(notes,'[data-scrap-voice]').hidden=!over;
      if(over)notes.open=true;
      refreshTiming();
    };
    scrapCheck.addEventListener('change',syncScrap);scrapActual.addEventListener('input',syncScrap);
    function markOpen(){
      card.dataset.entryClosed='false';
      delete card.dataset.closeTime;
      delete card.dataset.closeMachine;
      close.textContent='Job Close';
      close.setAttribute('aria-pressed','false');
    }
    function setSuggestedIn(next){
      const cards=qsa(editors,':scope > section'), previous=cards[cards.indexOf(next)-1];
      const op=next.selectedOperation?.();
      if(!previous?.dataset.closeTime||previous.dataset.closeMachine!==op?.machine)return;
      const input=qs(next,'[aria-label="In time"]');
      if(input.value.trim())return;
      const [h,m]=previous.dataset.closeTime.split(':').map(Number);
      input.value=String(h%12||12)+':'+String(m).padStart(2,'0');
      qs(next,'[aria-label="In period"]').value=h<12?'AM':'PM';
    }
    function decideClose(force){
      if(!selected()||!side.value){if(force)info.textContent='Select a Job and Side.';return;}
      const b=selected(), op=selectedOperation();
      const entryBalance=op.remainingQty??Math.max(0,b.targetQty-Number(op.completedQty||0));
      const actual=qs(card,'[aria-label="Produced quantity"]').value;
      if(actual===''){if(force)info.textContent='Enter Produced Quantity.';return;}
      const all=qsa(editors,':scope > section'), at=all.indexOf(card);
      const prior=all.slice(0,at).filter(x=>x.dataset.entryClosed==='true'&&field(x,'Job / Drawing').value===job.value&&
        field(x,'Machine / Side').value===side.value).reduce((n,x)=>n+Number(qs(x,'[aria-label="Produced quantity"]').value||0),0);
      let timing;
      try{timing=entryMinutes(clockFields(card));}catch{}
      const confirmedOut=timing?String(Math.floor(timing.outMinutes/60)).padStart(2,'0')+':'+String(timing.outMinutes%60).padStart(2,'0'):'';
      try{
        const result=projectClose({total:Number(b.targetQty),earlier:Number(b.targetQty)-entryBalance+prior,
          current:Number(actual),actualOut:confirmedOut,cycle:parseCycle(cycleEntry(card))});
        if(!timing){
          if(result.reached||force)info.textContent='Enter actual In and Out times to close this entry.';
          return;
        }
        if(!result.closed&&!force){info.textContent='Remaining: '+result.remaining+' pcs'+(result.estimatedMinutes==null?'': ' · approx. '+Math.ceil(result.estimatedMinutes)+' min at this cycle time.');return;}
        card.dataset.entryClosed='true';
        card.dataset.closeTime=confirmedOut;
        card.dataset.closeMachine=op.machine;
        close.textContent='Reopen Job';close.setAttribute('aria-pressed','true');
        info.textContent='Job entry closed · '+hm(timing.run)+' run. '+(result.closed?
          'PO quantity reached (pending Admin review).':'Remaining: '+result.remaining+' pcs to carry forward.');
        if(all[at+1])setSuggestedIn(all[at+1]);
      }catch(error){info.textContent=error.message;}
    }
    close.addEventListener('click',()=>{
      if(card.dataset.entryClosed==='true'){markOpen();info.textContent='';return;}
      decideClose(true);refreshTiming();
    });
    function setupInsert(block,slot){
      block.dataset.insertSlot=String(slot);
      qs(block,'h3').textContent='Insert '+slot+' of 6';
      const insert=field(block,'Insert / Brand / Grade'),edge=field(block,'Current edge');
      const count=field(block,'Quantity on this edge'), label=field(block,'Edge status');
      count.value=''; label.value=''; count.readOnly=true;
      label.parentElement.hidden=true;
      const edgeBoard=document.createElement('div');
      edgeBoard.className='quick-edge-compact';edgeBoard.setAttribute('aria-label','Insert edge status');
      edgeBoard.hidden=true;
      insert.parentElement.after(edgeBoard);
      const currentIssue=()=>visibleIssues().find(i=>i.issueId===insert.value);
      const edgeLimit=i=>i?.quantity===1&&Number.isSafeInteger(i.edgesPerInsert)?Math.min(24,i.edgesPerInsert):0;
      const edgeState=(i,n)=>edgeDisplayRows(i).find(row=>row.edge===n)?.state||'Upcoming';
      const drawEdgeBoard=()=>{
        const rows=edgeDisplayRows(currentIssue()).map(e=>({...e,lifePieces:e.total,startCount:e.start,endCount:e.end}));
        const hit=rows.find(e=>e.edge===Number(edge.value));
        if(hit&&count.value!==''){
          hit.reportPieces=Number(count.value);
          if(hit.lifePieces==null){hit.startCount=readCount(start.value);hit.endCount=readCount(end.value);}
        }
        edgeBoard.hidden=!rows.length;edgeBoard.replaceChildren(compactEdgeStrip(document,rows));
      };
      const countField=(parent,title,key)=>{
        const wrap=document.createElement('label'), box=document.createElement('input');
        wrap.textContent=title; box.type='text'; box.inputMode='numeric'; box.maxLength=10; box.autocomplete='off';
        box.setAttribute('aria-label',title); box.dataset[key]='';
        wrap.append(box); parent.append(wrap); return box;
      };
      const segment=document.createElement('div');segment.className='edge-counter-grid';segment.hidden=true;segment.dataset.edgeReportSegment='';
      count.parentElement.before(segment);
      const start=countField(segment,'Start Count','segmentStart'), end=countField(segment,'End Count','segmentEnd');
      const current=document.createElement('output');current.className='edge-count-result';segment.append(current);
      count.parentElement.hidden=true;
      const range=()=>[readCount(start.value),readCount(end.value)];
      const liveCount=()=>{
        const [a,b]=range(); count.value=a!=null&&b!=null&&b>=a?String(b-a):'';
        current.textContent=count.value!==''?count.value+' pcs':a!=null&&b!=null?'End Count < Start Count':'— pcs';
        drawEdgeBoard();
      };
      for(const box of [start,end])box.addEventListener('input',()=>{block.resetSkip?.();liveCount();});
      const mode=document.createElement('select'),modeLabel=document.createElement('label');
      modeLabel.textContent='Insert Action';modeLabel.append(mode);insert.parentElement.before(modeLabel);
      mode.dataset.insertMode='';
      setOptions(mode,'Select Insert mode',[['NEW','New Insert'],['ROTATE','Edge Rotation'],['CONTINUE','Continue Same Edge']]);
      mode.value='CONTINUE';
      modeLabel.hidden=true;
      const actionBar=document.createElement('div');actionBar.className='quick-insert-actions';
      actionBar.setAttribute('role','group');actionBar.setAttribute('aria-label','Insert Action');
      const choices=[['CONTINUE','Same Edge'],['ROTATE','Rotate Edge'],['NEW','New Insert']];
      let actionChosen=false;
      const actionButtons=choices.map(([value,name])=>{
        const key=document.createElement('button');key.type='button';key.textContent=name;key.dataset.insertAction=value;
        key.setAttribute('aria-pressed','false');
        key.onclick=()=>{
          actionChosen=true;
          mode.value=value;setMode(true);block.refreshInsertList();
          if(value==='ROTATE'){message.textContent='';focusRotationCount();}
        };actionBar.append(key);return key;
      });
      modeLabel.after(actionBar);
      const pickPanel=document.createElement('div');pickPanel.className='quick-insert-picks';pickPanel.hidden=true;
      pickPanel.setAttribute('aria-label','Issued inserts on this machine');actionBar.after(pickPanel);
      const confirmSame=document.createElement('button');confirmSame.type='button';confirmSame.textContent='Continue Same Edge';
      confirmSame.className='quick-confirm-same';confirmSame.hidden=true;pickPanel.after(confirmSame);
      const controls=document.createElement('details'),summary=document.createElement('summary');
      summary.textContent='Insert Details';controls.append(summary);
      block.append(controls);
      const message=document.createElement('p');message.setAttribute('role','status');block.append(message);
      block.markIncompleteInsert=()=>{message.textContent='இந்த Insert-ன் ஷிப்ட் கணக்கு Report-ல் சேர்க்கப்படவில்லை. Edge வரலாறு மாறாது.';};
      block.resetSkip=()=>{};
      const selector=(title,aria=title)=>{
        const label=document.createElement('label'),el=document.createElement('select');
        label.append(title,el);el.setAttribute('aria-label',aria);return [label,el];
      };
      const [familyLabel,family]=selector('Insert Type'),[sizeLabel,size]=selector('Size / Nose Radius'),
        [brandLabel,brand]=selector('Brand'),[typeLabel,type]=selector('Grade / Stock Item','Insert catalogue');
      setOptions(family,'Select type',pickOptions(stockPickRows,'model'));
      const location=document.createElement('output');location.className='quick-insert-location';location.setAttribute('aria-label','Stock location');
      const [searchLabel,searchResults]=selector('Matching stock items');
      const searchWrap=document.createElement('label'), searchBox=document.createElement('input');
      searchBox.type='search';searchBox.autocomplete='off';
      searchWrap.append('Search Insert Master by name, type, brand or grade',searchBox);
      const stockLabel=r=>[r.item.stockClass==='DEMO'?'DEMO TEST FIRST':null,r.item.demoCompany,r.item.name,r.brand,r.item.grade,Number.isSafeInteger(r.item.available)?r.item.available+' in stock':'Stock not confirmed'].filter(Boolean).join(' · ');
      const showMatches=()=>{
        const term=searchBox.value.trim().toLowerCase();
        searchLabel.hidden=!term;
        const clean=v=>String(v??'').toLowerCase().replace(/[^a-z0-9]/g,'');
        const shorthand=term.match(/^([a-z]+)[ .-]+(?:0[.])?([48])$/);
        const hits=stockPickRows.filter(r=>{
          if(shorthand){
            const [,model,radius]=shorthand;
            const sizeCode=String(r.size??'').trim().toLowerCase();
            return clean(r.model)===model&&(new RegExp('(?:^|[^0-9])0?\\.'+radius+'(?:$|[^0-9])').test(sizeCode)||
              new RegExp('^[0-9]{4}0'+radius+'(?:\\.0+)?$').test(sizeCode));
          }
          const fields=[r.item.sku,r.item.name,r.model,r.size,r.brand,r.item.grade];
          const normalized=clean(term);
          const tokens=term.split(/\s+/).map(clean).filter(Boolean);
          return normalized&&(fields.some(v=>clean(v).includes(normalized))||
            tokens.every(token=>fields.some(v=>clean(v).includes(token))));
        });
        setOptions(searchResults,hits.length?'Choose matching item':'No matching Insert',term?hits.slice(0,60).map(r=>[r.item.sku,stockLabel(r)]):[]);
      };
      searchLabel.hidden=true;
      searchBox.addEventListener('input',showMatches);
      searchResults.addEventListener('change',()=>{
        const row=stockPickRows.find(r=>r.item.sku===searchResults.value);
        if(!row)return;
        family.value=row.model.toUpperCase();fillSizes();size.value=row.size.toUpperCase();fillBrands();
        brand.value=row.brand.toUpperCase();fillStock();type.value=row.item.sku;showLocation();
      });
      function showLocation(){
        const row=stockPickRows.find(r=>r.item.sku===type.value);
        location.textContent=row?(row.item.stockClass==='DEMO'?'DEMO TEST FIRST · '+(row.item.demoCompany||'Demo supplier')+' · ':'')+(row.location||'Location not recorded. Ask Admin.')+' · '+(Number.isSafeInteger(row.item.available)?row.item.available+' in stock':'Stock not confirmed')+' · '+(row.item.edgesPerInsert||'—')+' usable edges':'';
      }
      function fillStock(){
        const rows=stockPickRows.filter(r=>r.model.toUpperCase()===family.value&&r.size.toUpperCase()===size.value&&r.brand.toUpperCase()===brand.value);
        setOptions(type,'Choose exact stock item',rows.map(r=>[r.item.sku,[r.item.stockClass==='DEMO'?'DEMO TEST FIRST':null,r.item.demoCompany,r.item.grade,r.item.sku,r.location].filter(Boolean).join(' · ')]));
        type.disabled=!brand.value;
        if(rows.length===1)type.value=rows[0].item.sku;
        typeLabel.hidden=rows.length<2;
        showLocation();
      }
      function fillBrands(){
        const rows=stockPickRows.filter(r=>r.model.toUpperCase()===family.value&&r.size.toUpperCase()===size.value);
        setOptions(brand,'Select brand',pickOptions(rows,'brand'));brand.disabled=!size.value;fillStock();
      }
      function fillSizes(){
        const rows=stockPickRows.filter(r=>r.model.toUpperCase()===family.value);
        setOptions(size,'Select size',pickOptions(rows,'size'));size.disabled=!family.value;fillBrands();
      }
      const manualPick=fn=>()=>{searchBox.value='';showMatches();fn();};
      family.addEventListener('change',manualPick(fillSizes));size.addEventListener('change',manualPick(fillBrands));
      brand.addEventListener('change',manualPick(fillStock));type.addEventListener('change',manualPick(showLocation));fillSizes();
      const newButton=document.createElement('button');newButton.type='button';newButton.textContent='Request New Insert';
      const newArea=document.createElement('div');newArea.className='edge-request-grid';
      const position=document.createElement('select'),positionWrap=document.createElement('label');
      position.setAttribute('aria-label','Tool Position');positionWrap.append('Tool Position',position);
      setOptions(position,'General / existing stock workflow',Object.entries(TOOL_POSITIONS));
      newArea.append(searchWrap,searchLabel,familyLabel,sizeLabel,brandLabel,typeLabel,location,positionWrap);
      const newStart=countField(newArea,'Edge 1 Start Count','newEdgeStart');
      const requestList=document.createElement('div');requestList.className='quick-insert-requests';requestList.setAttribute('aria-label','Insert request status');block.append(requestList);
      const newHint=document.createElement('small');newHint.className='report-hint';newHint.setAttribute('role','status');newArea.append(newHint);
      const showOld=document.createElement('button');showOld.type='button';showOld.hidden=true;
      showOld.textContent='பழைய Insert பார்க்கவும்';
      showOld.onclick=()=>{oldInsertBox.open=true;oldInsertBox.querySelector('summary')?.focus();oldInsertBox.scrollIntoView?.({block:'nearest'});};
      newArea.append(showOld,newButton);controls.append(newArea);
      const rotateArea=document.createElement('div'),metrics={};
      const activeLabel=document.createElement('p');activeLabel.className='active-edge-label';rotateArea.append(activeLabel);
      const rotationHint=document.createElement('small');rotationHint.lang='ta';rotationHint.className='report-hint';
      rotationHint.textContent='மெஷின் Counter; Shift Produced Quantity அல்ல.';
      const rotationCounters=document.createElement('div');rotationCounters.className='edge-counter-grid';rotateArea.append(rotationCounters);
      metrics.edgeEndCount=countField(rotationCounters,'End Count (current edge)','rotationEnd');
      metrics.edgeEndCount.parentElement.style.gridColumn='1 / -1';
      metrics.edgeStartCount=countField(rotationCounters,'Start Count (saved count missing)','rotationStart');
      metrics.edgeStartCount.parentElement.style.gridColumn='1 / -1';
      rotateArea.append(rotationHint);
      const nextCount=document.createElement('output');nextCount.className='edge-count-result';rotationCounters.append(nextCount);
      const optional=document.createElement('details'), optionalTitle=document.createElement('summary');
      optionalTitle.textContent='Optional: இந்த Edge-ன் Rejects & Cutting Time';optional.append(optionalTitle);
      const neededReason=document.createElement('label');neededReason.hidden=true;
      neededReason.textContent='இந்த Edge-ஐ சீக்கிரம் மாற்றும் காரணம்';
      const reasonBox=document.createElement('textarea');reasonBox.maxLength=200;neededReason.append(reasonBox);
      metrics.edgeChangeReason=reasonBox;
      rotateArea.append(neededReason,optional);
      for(const [k,name] of [['rejectedParts','Reject Pieces'],['cuttingMinutes','Cutting Time (min)']]){
        const wrap=document.createElement('label'), box=document.createElement('input');
        wrap.append(name,box);box.type='number';box.min='0';box.step=k==='cuttingMinutes'?'0.01':'1';
        optional.append(wrap);metrics[k]=box;
      }
      const rotationPreview=()=>{
        const a=readCount(metrics.edgeStartCount.value),b=readCount(metrics.edgeEndCount.value);
        const qty=a!=null&&b!=null&&b>=a?b-a:null;
        const i=visibleIssues().find(v=>v.issueId===insert.value);
        neededReason.hidden=qty==null||!i||qty-(readCount(metrics.rejectedParts.value)||0)>=Number(i.expectedPartsPerEdge||0);
        nextCount.textContent=qty==null?(a!=null&&b!=null?'End Count must be higher than Start Count.':''):
          'E'+(i?.currentEdgeNumber||'')+' · '+a+' → '+b+' · '+qty+' pcs | E'+((i?.currentEdgeNumber||0)+1)+' Start: '+b;
      };
      for(const k of ['edgeStartCount','edgeEndCount','rejectedParts'])metrics[k].addEventListener('input',rotationPreview);
      let rotationKey=null,rotationBusy=false,keepNewAfterRotation=false;
      const refreshRotation=()=>{
        const i=visibleIssues().find(v=>v.issueId===insert.value);
        const key=i?i.issueId+'/'+i.currentEdgeNumber:'';
        const canRotate=i?.status==='OPEN'&&i.currentEdgeNumber>=1&&i.currentEdgeNumber<i.edgesPerInsert;
        activeLabel.textContent=!i?'Select an issued Insert.':canRotate?'E'+i.currentEdgeNumber+' → E'+(i.currentEdgeNumber+1):
          i.status==='OPEN'?'Final edge. Ask Admin for return or replacement.':'This Insert is closed.';
        rotate.disabled=rotationBusy||!canRotate;
        rotate.textContent=canRotate?'Save → Edge '+(i.currentEdgeNumber+1)+' Start':'Save & Start Next Edge';
        if(key!==rotationKey){
          rotationKey=key;
          for(const key of ['edgeEndCount','rejectedParts','cuttingMinutes','edgeChangeReason'])metrics[key].value='';
          metrics.edgeStartCount.value=i?.currentEdgeStartCount??'';
          optional.open=false;rotateWithoutMetrics.hidden=true;
        }
        const startSaved=readCount(String(i?.currentEdgeStartCount??''));
        const hasStart=startSaved!=null;
        if(hasStart)metrics.edgeStartCount.value=String(startSaved);
        metrics.edgeStartCount.readOnly=hasStart;
        metrics.edgeStartCount.parentElement.hidden=!canRotate||hasStart;
        metrics.edgeEndCount.parentElement.hidden=!canRotate;
        rotationHint.hidden=!canRotate;
        if(canRotate&&!hasStart)activeLabel.textContent+=' · Saved Start Count இல்லை.';
        rotationPreview();
      };
      const reset=document.createElement('button');reset.type='button';reset.textContent='Refresh Insert Status';
      reset.onclick=async()=>{
        try{
          const current=await bridge.operatorContext(date.value);issues=current.issues;
          await refreshMountedEdges(true);
          qsa(editors,'[data-insert-slot]').forEach(x=>x.refreshInsertList());
          const saw=visibleIssues().some(i=>i.sourceRequestId===pendingNew||(pendingRotation&&i.issueId===pendingRotation.id&&i.currentEdgeNumber>pendingRotation.edge));
          if(block.dataset.issuePending==='true'&&!saw)message.textContent='Insert issue pending. Daily Report quantity can be saved now; Admin can issue it later.';
        }catch(e){message.textContent=reportMessage(e.message);}
      };
      const rotate=document.createElement('button');rotate.type='button';rotate.textContent='Save & Start Next Edge';
      const rotateWithoutMetrics=document.createElement('button');
      rotateWithoutMetrics.type='button';rotateWithoutMetrics.hidden=true;
      rotateWithoutMetrics.textContent='Optional அளவுகள் இல்லாமல் Edge மாற்று';
      rotate.className='edge-primary-action';rotateArea.append(rotate,rotateWithoutMetrics);controls.append(rotateArea,reset);
      const syncInsertCounters=()=>{
        const reportMode=mode.value==='CONTINUE';
        edge.parentElement.hidden=!reportMode||!insert.value;
        segment.hidden=!reportMode||!insert.value||!edge.value;
      };
      const focusRotationCount=()=>{
        if(mode.value!=='ROTATE'||rotateArea.hidden||rotate.disabled)return;
        const input=metrics.edgeStartCount.parentElement.hidden?metrics.edgeEndCount:metrics.edgeStartCount;
        input.scrollIntoView?.({block:'center'});input.focus();
      };
      const setMode=(open=false)=>{
        controls.hidden=!actionChosen||mode.value==='CONTINUE'||!mode.value;
        newArea.hidden=mode.value!=='NEW';rotateArea.hidden=mode.value!=='ROTATE'||!insert.value;
        for(const btn of actionButtons)btn.setAttribute('aria-pressed',String(actionChosen&&btn.dataset.insertAction===mode.value));
        syncInsertCounters();
        if(open&&!controls.hidden)controls.open=true;
      };
      mode.addEventListener('change',()=>{setMode();block.refreshInsertList();});setMode();
      const machineForCard=()=>selectedOperation()?.machine||(cardMachines().length===1?cardMachines()[0]:null);
      let pendingNew='',pendingRotation=null;
      block.bindReportedInsert=issueId=>{
        actionChosen=true;mode.value='CONTINUE';block.refreshInsertList();
        if(![...insert.options].some(o=>o.value===issueId))return;
        insert.value=issueId;displayEdges(false,currentIssue()?.currentEdgeNumber||0);block.refreshInsertList();
        message.textContent='இந்த ஷிப்ட் / Job-க்கான Edge பகுதி தெரிந்தால் மட்டும் Start / End Count கொடுங்க. மொத்த Edge Counter இங்கே வேண்டாம்.';
      };
      block.openNewInsert=()=>{
        actionChosen=true;mode.value='NEW';setMode(true);block.refreshInsertList();
        searchBox.scrollIntoView?.({block:'center'});searchBox.focus();
      };
      block.openInsertRotation=()=>{
        const issue=currentIssue();
        if(!issue||issue.status!=='OPEN'||(issue.ownerUid!==profile.uid&&!issue.machineSharedMount)||issue.verificationMethod!=='ADMIN_MANUAL')return;
        actionChosen=true;
        if(mode.value!=='ROTATE')keepNewAfterRotation=mode.value==='NEW';
        mode.value='ROTATE';setMode(true);refreshRotation();
        message.textContent='';focusRotationCount();
      };
      block.clearReportInsert=()=>{
        block.resetSkip();
        pendingNew='';pendingRotation=null;delete block.dataset.issuePending;
        insert.value='';mode.value='CONTINUE';actionChosen=false;message.textContent='';
        displayEdges(false);setMode();
      };
      confirmSame.onclick=()=>{
        const current=visibleIssues().find(i=>i.issueId===insert.value&&sameMachine(i.machine,machineForCard())&&i.status==='OPEN');
        if(!current)return;
        mode.value='CONTINUE';setMode();
        message.textContent='Continuing Edge '+current.currentEdgeNumber+' on '+machineLabel(current.machine)+' · stock unchanged.';
      };
      block.checkInsertRequest=()=>{
        const rejected=pendingNew&&issueTickets[pendingNew]?.status==='REJECTED'?issueTickets[pendingNew]:
          pendingRotation&&returnTickets[pendingRotation.requestId]?.status==='REJECTED'?returnTickets[pendingRotation.requestId]:null;
        if(!rejected)return;
        pendingNew='';pendingRotation=null;delete block.dataset.issuePending;
        block.refreshInsertList();
        message.textContent='Returned by Admin: '+(rejected.error||'Ask Admin for the reason.');
      };
      block.refreshInsertList=()=>{
        const prev=insert.value,machine=machineForCard();
        const machineIssues=visibleIssues().filter(i=>sameMachine(i.machine,machine));
        const available=machineIssues.filter(i=>scopedJobInsert(i,selected(),selectedOperation(),allowed)&&
          (i.status==='OPEN'||((i.issueId===prev||i.parkedForReuse||i.continuedTo)&&i.status==='CLOSED'&&i.issuedDate<=date.value&&date.value<=i.closedDate)))
          .sort((a,b)=>Number(b.status==='OPEN')-Number(a.status==='OPEN'));
        const requests=Object.values(issueTickets).filter(t=>t&&scopedJobInsert(t,selected(),selectedOperation(),allowed)&&
          (t.status==='PENDING'||t.issueId&&machineIssues.some(i=>i.issueId===t.issueId&&i.status==='OPEN')))
          .sort((a,b)=>Number(b.requestedAt||0)-Number(a.requestedAt||0)).slice(0,8);
        requestList.replaceChildren(...requests.map(t=>{
          const line=document.createElement('p'),issued=machineIssues.find(i=>i.issueId===t.issueId);
          line.textContent=[positionLabel(t.toolPosition),t.sku,t.status==='PENDING'?'Pending Admin issue · Daily Report not blocked':
            'Issued'+(issued?.currentEdgeNumber?' · Running E'+issued.currentEdgeNumber:'')].filter(Boolean).join(' · ');
          return line;
        }));
        requestList.hidden=slot!==1||!requests.length;
        setOptions(insert,machine?'Select issued Insert (optional)':'Choose Machine / Side first',available.map(i=>[i.issueId,
          [positionLabel(i.toolPosition),i.insertName||i.sku,i.brand,i.grade,i.currentEdgeNumber?'Running E'+i.currentEdgeNumber:'Closed'].filter(Boolean).join(' · ')]));
        if(Array.from(insert.options).some(o=>o.value===prev))insert.value=prev;
        else if(prev){edge.value='';count.value='';label.value='';}
        insert.parentElement.hidden=true;
        edge.parentElement.hidden=!insert.value;
        const picksVisible=actionChosen&&mode.value!=='NEW';
        pickPanel.hidden=!picksVisible;
        pickPanel.replaceChildren();
        if(picksVisible){
          if(!available.length)pickPanel.textContent=machine?'No active Insert on this machine.':'Select a machine first.';
          else for(const issue of available){
            const choice=document.createElement('button');choice.type='button';choice.dataset.issueChoice=issue.issueId;
            choice.textContent=[positionLabel(issue.toolPosition),issue.insertName||issue.sku,issue.brand,'Edge '+issue.currentEdgeNumber].filter(Boolean).join(' · ');
            choice.setAttribute('aria-pressed',String(insert.value===issue.issueId));
            choice.onclick=()=>{
              if(insert.value!==issue.issueId){
                insert.value=issue.issueId;
                insert.dispatchEvent(new document.defaultView.Event('change',{bubbles:true}));
              }else refreshRotation();
              for(const btn of pickPanel.querySelectorAll('button'))btn.setAttribute('aria-pressed',String(btn===choice));
              confirmSame.hidden=mode.value!=='CONTINUE';setMode();
              if(mode.value==='ROTATE'){message.textContent='';focusRotationCount();}
            };
            pickPanel.append(choice);
          }
        }
        confirmSame.hidden=!picksVisible||mode.value!=='CONTINUE'||!insert.value;
        setMode();
        const received=pendingNew&&issues.find(i=>i.sourceRequestId===pendingNew&&scopedJobInsert(i,selected(),selectedOperation(),allowed)&&i.status==='OPEN');
        const rotated=pendingRotation&&visibleIssues().find(i=>i.issueId===pendingRotation.id&&sameMachine(i.machine,machine)&&i.currentEdgeNumber===pendingRotation.edge+1);
        if(received||rotated){
          const preserve=rotated&&edge.value===String(pendingRotation.edge)&&(start.value!==''||end.value!=='');
          insert.value=(received||rotated).issueId;
          if(preserve){displayEdges(true);mode.value=keepNewAfterRotation&&edge.value==='1'?'NEW':'CONTINUE';message.textContent='Edge '+rotated.currentEdgeNumber+' is ready · Start Count: '+rotated.currentEdgeStartCount+'. Use Add Insert to log this job on the next edge.';}
          else{
            displayEdges(false,(received||rotated).currentEdgeNumber);
            mode.value=received?'NEW':'CONTINUE';
            message.textContent=received?'Insert issued. Edge 1 is running.':'Edge '+pendingRotation.edge+' saved. Edge '+rotated.currentEdgeNumber+' is now running · Start Count: '+rotated.currentEdgeStartCount+'.';
          }
          setMode();controls.open=false;refreshRotation();
          if(received)pendingNew='';else pendingRotation=null;delete block.dataset.issuePending;
        }else displayEdges(true);
        refreshRotation();syncInsertCounters();
        if(slot===1&&!usingManaged())redrawMachineEdges();
        const mounted=machineIssues.filter(i=>i.status==='OPEN'&&namedPosition(i.toolPosition)===position.value);
        const awaitingBox=i=>values(returnTickets).some(t=>t.issueId===i.issueId&&t.status==='PENDING'&&isBoxReturn(t));
        const open=mounted.some(i=>!awaitingBox(i));
        const waiting=requests.some(t=>t.status==='PENDING'&&namedPosition(t.toolPosition)===position.value)||Boolean(pendingNew);
        newButton.disabled=!machine||waiting||open;
        showOld.hidden=!open||oldInsertBox.hidden;
        newHint.textContent=!machine?'Choose Machine / Side first.':open?
          (positionLabel(position.value)||'Tool Position')+' இடத்தில் Insert ஏற்கெனவே பொருத்தப்பட்டுள்ளது. கழற்றி தனி பாக்ஸில் வைத்த பிறகு Return பதிவு செய்யுங்க.':
          waiting?'Admin issue pending. Continue production entry and save the Daily Report.':
          mounted.length?'புதிய Insert கோரிக்கை அனுப்பலாம். பழைய Box Return-ஐ Admin உறுதி செய்த பிறகுதான் புதியதை Issue செய்ய முடியும்.':
          'Stock changes only after Admin confirms the issue.';
      };
      position.addEventListener('change',()=>block.refreshInsertList());
      newButton.onclick=async()=>{
        if(insert.value&&count.value!==''){message.textContent='This row already has an Insert count. Use Add Insert for another item.';return;}
        newButton.disabled=true;
        try{
          if(!type.value)throw new Error('Choose an item from Insert Master.');
          if(stockPickRows.find(r=>r.item.sku===type.value)?.item.available===0)throw new Error('This Insert is out of stock.');
          if(!stockPickRows.find(r=>r.item.sku===type.value)?.location)throw new Error('Rack / Box is not recorded. Ask Admin to update Insert Master.');
          if(readCount(newStart.value)==null)throw new Error('Enter Edge 1 Start Count from the machine display.');
          const result=await bridge.requestNewInsert({date:date.value,batchId:job.value,side:Number(side.value),machine:machineForCard(),sku:type.value,edgeStartCount:newStart.value,toolPosition:position.value});
          pendingNew=result.requestId;block.dataset.issuePending='true';
          message.textContent='Request sent. Continue production entry and save the Daily Report; Admin can issue later.';
        }catch(e){message.textContent=reportMessage(e.message);}finally{block.refreshInsertList();}
      };
      async function saveRotation(skipMetrics=false){
        if(rotationBusy)return;
        rotationBusy=true;rotate.disabled=true;
        try{
          const a=readCount(metrics.edgeStartCount.value),b=readCount(metrics.edgeEndCount.value);
          if(a==null||b==null||b<=a)throw new Error('Enter an End Count higher than Start Count.');
          const rejects=metrics.rejectedParts.value,cutting=metrics.cuttingMinutes.value;
          const wrongReject=rejects!==''&&(readCount(rejects)==null||Number(rejects)>b-a);
          const wrongTime=cutting!==''&&(!Number.isFinite(Number(cutting))||Number(cutting)<0||Number(cutting)>1000000);
          if(!skipMetrics&&(wrongReject||wrongTime)){
            optional.open=true;rotateWithoutMetrics.hidden=false;
            message.textContent=wrongReject?'இந்த Edge-ன் மொத்தம் '+(b-a)+' pcs. Reject Pieces அதற்குள் இருக்கணும்; இது Produced Quantity அல்ல. சரி செய்யுங்க அல்லது Optional அளவுகள் இல்லாமல் Edge மாற்றுங்க.':
              'Cutting Time சரியில்லை. சரி செய்யுங்க அல்லது Optional அளவுகள் இல்லாமல் Edge மாற்றுங்க.';
            (wrongReject?metrics.rejectedParts:metrics.cuttingMinutes).focus();
            return;
          }
          const expected=Number(currentIssue()?.expectedPartsPerEdge||0);
          if(b-a-(skipMetrics?0:readCount(rejects)||0)<expected&&!metrics.edgeChangeReason.value.trim()){
            neededReason.hidden=false;metrics.edgeChangeReason.focus();
            throw new Error('Enter why the edge was changed early.');
          }
          rotateWithoutMetrics.hidden=true;
          const issueId=insert.value,machine=machineForCard(),scope=reportInsertScope,known=visibleIssues().find(i=>i.issueId===issueId);
          const result=await bridge.recordEdgeRotation({issueId,expectedEdge:known?.currentEdgeNumber,reportScope:{batchId:job.value,side:Number(side.value),date:date.value,machine},
            ...Object.fromEntries(Object.entries(metrics).map(([k,v])=>[k,skipMetrics&&['rejectedParts','cuttingMinutes'].includes(k)?'':v.value]))});
          const finished=rotationReceipt(result.issue,result.edge);
          const stillHere=reportInsertScope===scope&&insert.value===issueId&&sameMachine(machineForCard(),machine);
          if(stillHere)pendingRotation={id:issueId,edge:result.edge};
          if(result.issue.machineSharedMount)sharedMounts=sharedMounts.map(i=>i.issueId===result.issue.issueId?result.issue:i);
          else issues=issues.map(i=>i.issueId===result.issue.issueId?result.issue:i);
          qsa(editors,'[data-insert-slot]').forEach(x=>x.refreshInsertList());
          if(stillHere){
            edgeActionStatus.hidden=false;
            edgeActionStatus.textContent=(finished||'Edge rotation saved.')+(result.reportLinked===false?' · Job Report link இல்லை.':'');
          }
        }catch(e){message.textContent=reportMessage(e.message);}finally{
          rotationBusy=false;
          const i=visibleIssues().find(v=>v.issueId===insert.value);
          rotate.disabled=!i||i.status!=='OPEN'||i.currentEdgeNumber>=i.edgesPerInsert;
        }
      }
      rotate.onclick=()=>saveRotation(false);
      rotateWithoutMetrics.onclick=()=>saveRotation(true);
      for(const metric of [metrics.edgeEndCount,metrics.rejectedParts,metrics.cuttingMinutes])
        metric.addEventListener('input',()=>{rotateWithoutMetrics.hidden=true;});
      setOptions(insert,'No insert used',[]);
      setOptions(edge,'Select edge',[]);
      function displayEdges(keep=false,next=0){
        const old=edge.value;
        const i=currentIssue(),max=edgeLimit(i),state=n=>edgeState(i,n);
        setOptions(edge,'Select edge',Array.from({length:Math.max(0,max)},(_,j)=>[j+1,'Edge '+(j+1)+' · '+state(j+1)]));
        [...edge.options].forEach(o=>{if(o.value&&state(Number(o.value))==='Upcoming')o.disabled=true;});
        const nextValue=String(next||(keep?Number(old):0)||0);
        if(Array.from(edge.options).some(o=>o.value===nextValue&&!o.disabled))edge.value=nextValue;
        label.value=edge.value?'Edge '+edge.value+' · '+state(Number(edge.value)):max?'Issued · select used edge':i?'Individual edge not configured':'';
        edge.parentElement.hidden=!i;
        syncInsertCounters();
        if(!keep||old!==edge.value){start.value='';end.value='';}
        liveCount();
      }
      insert.addEventListener('change',()=>{
        block.resetSkip();
        const i=visibleIssues().find(v=>v.issueId===insert.value);
        displayEdges(false,i?.currentEdgeNumber||0);refreshRotation();
      });
      edge.addEventListener('change',()=>{
        block.resetSkip();
        const i=visibleIssues().find(v=>v.issueId===insert.value),n=Number(edge.value);
        label.value=n?edgeState(i,n):'';
        syncInsertCounters(); start.value='';end.value='';liveCount();
      });
    }
    setupInsert(base,1);
    addInsert.hidden=usingManaged();
    addInsert.disabled=usingManaged();
    addInsert.addEventListener('click',()=>{
      const n=qsa(card,'[data-insert-slot]').length;
      if(n>=6)return;
      const next=clean.cloneNode(true);
      insertGroup.append(next);insertGroup.open=true;
      setupInsert(next,n+1);next.refreshInsertList();
      if(n+1===6)addInsert.disabled=true;
    });
    addJob.addEventListener('click',()=>{
      const n=qsa(editors,':scope > section').length;
      if(n>=3)return;
      const next=initialTemplate.cloneNode(true); editors.append(next); configure(next,n+1);
      if(n===2)qsa(editors,'button').filter(b=>b.textContent.includes('Add Job')).forEach(b=>b.disabled=true);
    });
    function cardMachines(){
      if(card.dataset.queueMachine&&chosen().includes(card.dataset.queueMachine))return [card.dataset.queueMachine];
      if(machineCount.value==='2'&&index<=2)return [index===1?headerMachine.value:secondMachine.value].filter(Boolean);
      return chosen();
    }
    const emergencyMode=()=>emergencyToggle.checked;
    const actualEmergencyMachine=()=>cardMachines().length===1?cardMachines()[0]:'';
    const sideFinished=o=>Number(o?.remainingQty)===0||String(o?.state||'').toUpperCase()==='COMPLETE';
    const emergencyEligible=(batch,o)=>{
      if(!o||Number(o.remainingQty)<=0)return false;
      const prior=values(batch?.operations).filter(row=>Number(row.number)<Number(o.number));
      return Number(o.number)===1||Number(o.approvedQty)>0||prior.every(sideFinished);
    };
    const availableOperations=batch=>{
      if(!emergencyMode())return values(batch?.operations).filter(o=>cardMachines().some(m=>sameMachine(m,o.machine)));
      const machine=actualEmergencyMachine();
      if(!machine)return [];
      return values(batch?.operations).filter(o=>emergencyEligible(batch,o)).map((o,index)=>({...o,
        machine,plannedMachine:o.machine,emergency:true,routeIndex:index}));
    };
    const jobOptions=()=>allowed.filter(b=>availableOperations(b).length);
    let boundMachine='';
    function syncJobs(){
      card.hidden=card.dataset.dedicatedMachine==='second'&&machineCount.value!=='2';
      if(card.hidden)return;
      const machine=cardMachines().join('/'), previous=job.value, before=side.value;
      const auto=(!previous&&index<=Number(machineCount.value)&&machine&&machine!==boundMachine)?
        suggestedWork(workChoices(allowed,cardMachines())):null;
      boundMachine=machine;
      const options=jobOptions();
      const label=!machine?'Select a Machine first':options.length?'Select Job for this Machine':machineRoutesDenied?'Machine allocation could not load':'No Job allocated to this Machine';
      setOptions(job,label,options.map(b=>[b.batchId,[b.jobName,b.drawingNo,b.companyName].filter(Boolean).join(' · ')]));
      if(previous&&Array.from(job.options).some(o=>o.value===previous))job.value=previous;
      else if(auto)job.value=auto.batch.batchId;
      fillSides(before&&job.value===previous?before:String(auto?.op.number||''));
    }
    const selected=()=>allowed.find(b=>b.batchId===job.value);
    const selectedOperation=()=>availableOperations(selected()).find(o=>o.number===Number(side.value));
    card.selectedOperation=selectedOperation;
    const noticeContext=()=>{const batch=selected(),op=selectedOperation();return op?{machine:op.machine,batchId:batch?.batchId,jobName:batch?.jobName,side:Number(op.number),index:op.routeIndex??values(batch?.operations).indexOf(op)}:null;};
    noticeContexts.push(noticeContext);
    function fillSides(keep=''){
      const b=selected(), available=availableOperations(b);
      const operationName=n=>({5:'VMC Setting 1',6:'VMC Setting 2',7:'VMC Setting 3',8:'VTL Setting 1',9:'VTL Setting 2',10:'VTL Setting 3'}[Number(n)]||'Side '+n);
      setOptions(side,'Select required Operation',available.map(o=>[o.number,(o.emergency?'EMERGENCY · '+machineLabel(o.machine)+' · planned '+machineLabel(o.plannedMachine):machineLabel(o.machine))+' · '+operationName(o.number)]));
      if(keep&&Array.from(side.options).some(o=>o.value===keep))side.value=keep;
      else {
        const suggestion=b&&suggestedWork(workChoices([b],cardMachines()));
        if(suggestion)side.value=String(suggestion.op.number);
        else if(available.length===1)side.value=String(available[0].number);
      }
      heading.textContent='Job '+index+(cardMachines().length===1?' · '+machineLabel(cardMachines()[0]):'')+(b?' · '+b.jobName:'');
      description.textContent=b?[b.companyName,b.poNumber?'PO '+b.poNumber:'',b.drawingNo?'Drawing '+b.drawingNo+(b.drawingRevision?' Rev '+b.drawingRevision:''):'',b.partNo].filter(Boolean).join(' · '):'';
      drawingButton.hidden=!b||typeof bridge.drawingDocument!=='function';
      fillSide(Boolean(keep&&side.value===keep));
    }
    function syncCycle(keep=true){
      const op=selectedOperation();
      const target=field(card,'Actual cycle (min:sec)'), sec=fixedCycle(op,date.value);
      target.readOnly=false;
      if(!keep)target.value='';
      const previous=Number(op?.lastReportedCycle)||0;
      if(!keep&&!target.value&&previous>0)target.value=cycleDisplay(card,Math.round(previous*60));
      target.title=sec?'Enter the measured cycle. Approved reference: '+cycleInput(sec):
        previous>0?'Last submitted Cycle: '+cycleInput(Math.round(previous*60))+' (min:sec). You may correct it.':'Enter the first measured Cycle Time.';
    }
    let reportInsertScope=null;
    function fillSide(keep=false){
      const b=selected(), op=selectedOperation();
      const insertScope=JSON.stringify([date.value,b?.batchId,op?.machine,op?.number]);
      const scopeChanged=insertScope!==reportInsertScope;
      if(reportInsertScope!==null&&scopeChanged)
        qsa(card,'[data-insert-slot]').forEach(slot=>slot.clearReportInsert?.());
      if(scopeChanged){edgeActionStatus.hidden=true;edgeActionStatus.textContent='';}
      reportInsertScope=insertScope;
      if(scopeChanged)void refreshMountedEdges();
      syncCycle(keep);
      refreshLive();
      poBalance.hidden=!op;
      poBalance.textContent=op?(progressText(b,op)||'PO Balance: '+(op.remainingQty??Math.max(0,b.targetQty-Number(op.completedQty||0)))+' pcs'):'';
      if(scopeChanged){
      const version=++handoverVersion;
      handoverCheck.checked=false;card.dataset.handoverRequired='false';
      handoverCard.hidden=!op||!bridge.previousShiftText;
      handover.textContent='';
      if(!handoverCard.hidden){
        handover.textContent='Loading previous shift…';
        bridge.previousShiftText({batch:b.batchId,side:op.number,machine:op.machine,date:date.value,shift:profile.shift,targetQty:b.targetQty,approvedQty:op.approvedQty})
          .then(message=>{if(version===handoverVersion){handover.textContent=message||'Previous Shift Report Pending';card.dataset.handoverRequired=String(Boolean(message)&&!/pending|not found/i.test(message));handoverActions.hidden=card.dataset.handoverRequired!=='true';}},
            ()=>{if(version===handoverVersion)handover.textContent='Previous shift could not be loaded.';});
      }
      }
      badge.textContent=op?(op.emergency?'EMERGENCY · '+machineLabel(op.machine)+' · OP '+op.number:'OP '+op.number+' · '+String(op.state||'ASSIGNED')):'NOT SELECTED';
      const isManaged=usingManaged();
      machineInsertHost.hidden=!isManaged;
      insertGroup.hidden=isManaged;
      addInsert.hidden=isManaged;
      addInsert.disabled=isManaged||qsa(card,'[data-insert-slot]').length===6;
      if(isManaged){edgeOverview.hidden=true;oldInsertBox.hidden=true;const runControl=qs(card,'[data-machine-run-control]');if(runControl)runControl.hidden=true;}
      renderManagedRun(op);
      panel?.refresh();
      qsa(card,'[data-insert-slot]').forEach(b=>b.refreshInsertList());
      setSuggestedIn(card);
      card.syncShiftNotice?.();refreshTiming();
    }
    const hasReportNumbers=()=>Boolean(['Produced quantity','Reject quantity','Out time'].some(label=>Boolean(qs(card,'[aria-label="'+label+'"]')?.value))||
      qsa(card,'[data-segment-start],[data-segment-end]').some(input=>input.value));
    let machineChoice=0;
    card.syncPlanningRoutes=syncJobs;
    card.applyPlanningChoice=async(candidate,auto)=>{
      if(!candidate||date.value!==today()||hasReportNumbers()||!cardMachines().includes(candidate.machine))return;
      if(![...job.options].some(o=>o.value===candidate.batchId))return;
      job.value=candidate.batchId;fillSides(String(candidate.side));
      if(selectedOperation()?.machine!==candidate.machine||Number(side.value)!==candidate.side)return;
      const cycleField=field(card,'Actual cycle (min:sec)');
      if(!cycleField.value&&candidate.seconds>0)cycleField.value=cycleDisplay(card,candidate.seconds);
      if(auto)await card.activateSelectedRun?.({ifIdleOrSame:true,cycleHint:candidate.seconds||0});
      refreshTiming();
    };
    const relevantMachine=index===1?headerMachine:index===2?secondMachine:null;
    if(relevantMachine&&machineStatus?.choose)relevantMachine.addEventListener('change',async()=>{
      const selectedMachine=relevantMachine.value,request=++machineChoice;
      if(card.hidden||date.value!==today()||!selectedMachine||hasReportNumbers())return;
      const current=()=>request===machineChoice&&date.value===today()&&relevantMachine.value===selectedMachine&&!hasReportNumbers();
      try{
        const fresh=await bridge.operatorContext(date.value,{includeInserts:false});
        if(!current())return;
        if(!fresh.machineRoutesDenied){
          allowed.splice(0,allowed.length,...fresh.assignments.filter(batch=>batch.active!==false));
          syncJobs();
        }
        const plan=await machineStatus.choose(selectedMachine,allowed);
        if(!current())return;
        if(plan?.canAutoStart)await card.applyPlanningChoice(plan.current||plan.next,true);
        else if(plan?.block)card.machineRunNote?.(plan.block);
      }catch(error){if(current())card.machineRunNote?.('Job status could not load: '+(error?.message||'Use Set Running.'));}
    });
    const activate=()=>{++machineChoice;if(index<=Number(machineCount.value)&&date.value===today())void card.activateSelectedRun?.();};
    emergencyToggle.addEventListener('change',()=>{
      emergencyReason.hidden=!emergencyToggle.checked;
      if(!emergencyToggle.checked)emergencyReason.value='';
      syncJobs();syncInbox();refreshTiming();
    });
    job.addEventListener('change',()=>{fillSides();syncInbox();activate();});
    side.addEventListener('change',()=>{fillSide();syncInbox();activate();});
    date.addEventListener('change',()=>fillSide(true));
    const cycleUnitSelect=qs(card,'[data-cycle-unit]');
    const syncCycleUnit=()=>{
      const actual=field(card,'Actual cycle (min:sec)'),secondsMode=cycleUnit(card)==='SECONDS';
      actual.placeholder=secondsMode?'30 or 40':'1:30 or 2.5';
      const help=qs(card,'[data-cycle-unit-help]');
      if(help)help.textContent=secondsMode?'30 / 40 என்று seconds நேரடியாக கொடுக்கவும்.':'Normal jobs: Minutes; 1:30 = 1 minute 30 seconds.';
      refreshTiming();
    };
    cycleUnitSelect?.addEventListener('change',syncCycleUnit);syncCycleUnit();
    field(card,'Actual cycle (min:sec)').addEventListener('blur',e=>{normalizeCycleField(e.target,card);refreshTiming();});
    card.addEventListener('input',refreshTiming);
    card.addEventListener('change',event=>{
      if(event.target.matches('input,select')){
        if(card.dataset.entryClosed==='true'){markOpen();info.textContent='';}
        decideClose(false);
      }
      refreshTiming();
    });
    if(shifts?.compose){
      const panel=document.createElement('details');panel.className='report-help shift-notice-send';
      const title=document.createElement('summary');title.textContent='Next Shift · Send voice / note';panel.append(title);
      handoverCard.after(panel);
      card.syncShiftNotice=shifts.compose(panel,()=>{
        const batch=selected(),op=selectedOperation();
        if(date.value!==today())return {ownShift:profile.shift};
        return {ownShift:profile.shift,batchId:batch?.batchId,jobName:batch?.jobName,side:Number(op?.number),machine:op?.machine,index:values(batch?.operations).indexOf(op)};
      });
    }
    rebindJobs.push(syncJobs);syncJobs();syncInbox();
    return card;
  }
  configure(first,1);
  machineCount.addEventListener('change',()=>{
    if(machineCount.value==='2'&&qsa(editors,':scope > section').length===1){
      qsa(first,'button').find(b=>b.textContent.includes('Add Job'))?.click();
      const added=editors.lastElementChild;
      if(added&&added!==first){added.dataset.dedicatedMachine='second';added.classList.add('quick-card');}
    }
  });
  let issueStreamRevision=0;
  watch?.('operatorData/'+profile.uid+'/issues',async node=>{
    const revision=++issueStreamRevision;
    const refreshed=Object.entries(node||{}).map(([issueId,v])=>({...v,issueId})).filter(i=>i.sku&&(i.status==='OPEN'||(i.status==='CLOSED'&&i.issuedDate&&i.closedDate&&i.issuedDate<=date.value&&date.value<=i.closedDate)));
    try{
      const latest=await bridge.overlayIssues(refreshed);
      if(revision!==issueStreamRevision)return;
      issues=latest.map(row=>{
        const known=issues.find(i=>i.issueId===row.issueId);
        return known?.status==='OPEN'&&row.status==='OPEN'&&known.currentEdgeNumber>row.currentEdgeNumber?known:row;
      });
      refreshMachineOptions();bindMachines();
    }catch{/* A later refresh can resolve a temporary read error without losing the displayed edge. */}
  });
  watch?.('issueRequests/'+profile.uid,node=>{issueTickets=node||{};qsa(editors,'[data-insert-slot]').forEach(x=>{x.checkInsertRequest();x.refreshInsertList();});});
  watch?.('returnRequests/'+profile.uid,node=>{returnTickets=node||{};qsa(editors,'[data-insert-slot]').forEach(x=>{x.checkInsertRequest();x.refreshInsertList();});});
  refreshTiming();
  function makeJob(card,edgeNotes){
    if(card.hidden)return null;
    const jobId=field(card,'Job / Drawing').value;
    const side=Number(field(card,'Machine / Side').value);
    if(!jobId) return null;
    const b=allowed.find(x=>x.batchId===jobId), op=card.selectedOperation?.();
    if(!op) throw new Error('Select the Side worked for this job.');
    const emergencyReason=qs(card,'[data-emergency-reason]')?.value.trim()||'';
    if(op.emergency&&emergencyReason.length<3)throw new Error('Emergency Side காரணத்தை பதிவு செய்யவும்.');
    if(card.dataset.handoverRequired==='true'&&!card.handoverCheck?.checked)
      throw new Error('முந்தைய Shift machine message-ஐ படித்து அல்லது Listen செய்து “படித்தேன் / கேட்டேன்” தேர்வு செய்யவும்.');
    const v=aria=>qs(card,'[aria-label="'+aria+'"]').value;
    const note=document.getElementById('reportNote').value;
    const [shiftReason="",shiftAction=""]=note.split('|').map(x=>x.trim());
    const reason=qs(card,'[data-job-cost-note="reason"]').value.trim()||shiftReason;
    const action=qs(card,'[data-job-cost-note="action"]').value.trim()||shiftAction;
    if(reason.length>200||action.length>200)
      throw Error('The job reason and action each allow 200 characters. Enter a shorter job-specific reason/action; the Shift Note remains unchanged.');
    const insertUsages=(card.managedInsertSelected?.()?[]:qsa(card,'[data-insert-slot]')).flatMap(block=>{
      const issueId=field(block,'Insert / Brand / Grade').value;
      const issue=issues.find(x=>x.issueId===issueId);
      // Production quantity and the Daily Report must never wait for an Admin
      // insert issue. The issue can be linked after Admin hands it over.
      if(block.dataset.issuePending==='true')return [];
      if(!issue)return [];
      const omit=()=>{
        block.markIncompleteInsert();
        edgeNotes.push(machineLabel(op.machine)+' · Slot '+block.dataset.insertSlot);
        return [];
      };
      if(!scopedJobInsert(issue,b,op,allowed))return omit();
      const edge=field(block,'Current edge').value;
      const quantity=field(block,'Quantity on this edge').value;
      const edgeStartCount=readCount(qs(block,'[data-segment-start]').value),edgeEndCount=readCount(qs(block,'[data-segment-end]').value);
      if(!edge||quantity===''||edgeStartCount==null||edgeEndCount==null||edgeEndCount<edgeStartCount)return omit();
      if(issue.continuedTo&&Number(edge)===issue.changeover?.edge&&edgeEndCount>issue.changeover.endCount)return omit();
      if(issue.continuedFrom&&Number(edge)===issue.carryEdge&&Number.isSafeInteger(issue.carryStartCount)&&edgeStartCount<issue.carryStartCount)return omit();
      if(edgeEndCount===edgeStartCount)return [];
      const life=values(issue.lifeEvents).find(x=>x.edgeFrom===Number(edge)&&x.edgeTo===Number(edge)&&x.edgeStartCount!=null);
      const lifeStart=life?.edgeStartCount??(issue.currentEdgeNumber===Number(edge)?issue.currentEdgeStartCount:undefined);
      if(Number(edge)>Number(issue.currentEdgeNumber)||(lifeStart!=null&&edgeStartCount<lifeStart)||
        (life?.edgeEndCount!=null&&edgeEndCount>life.edgeEndCount))return omit();
      const useMode=qs(block,'[data-insert-mode]').value;
      if(!['NEW','ROTATE','CONTINUE'].includes(useMode)||(useMode==='NEW'&&Number(edge)!==1)||(useMode==='ROTATE'&&Number(edge)<=1))return omit();
      return [{slot:Number(block.dataset.insertSlot),issueId,sku:issue.sku,useMode,
        edgeNumber:Number(edge),edgeQuantity:Number(quantity),edgeStartCount,edgeEndCount}];
    });
    // Prefer per-job reasons; retain support for existing Shift notes.
    return {jobId,side,machine:op.machine,...(op.emergency?{emergency:true,plannedMachine:op.plannedMachine,emergencyReason}:{}),entryClosed:card.dataset.entryClosed==='true',inTime:v('In time'),inPeriod:v('In period'),
      outTime:v('Out time'),outPeriod:v('Out period'),breakMinutes:field(card,'Break minutes').value,
      setupMinutes:field(card,'Setup minutes').value,actualCycle:cycleEntry(card),actualCycleInputUnit:cycleUnit(card),
      produced:v('Produced quantity'),rejected:v('Reject quantity'),performanceReason:reason,correctiveAction:action,
      downtimeMinutes:qs(card,'[data-stop-minutes]').value,downtimeReason:reason,
      jobPlanMinutes:qs(card,'[data-plan-minutes]').value,timeGapReason:qs(card,'[data-job-cost-note="timeGap"]').value,
      setupDelayReason:qs(card,'[data-job-cost-note="setup"]').value,
      scrapMinutes:qs(card,'[data-scrap-minutes]').value,scrapReason:scrapDelay(
        qs(card,'[data-scrap-minutes]').value,qs(card,'[data-scrap-choice]').value,qs(card,'[data-job-cost-note="scrap"]').value),
      insertUsages};
  }
  let latestRequests=null,latestApproved=null,historyVersion=0,summaryVersion=0;
  const withEdges=rows=>bridge.ownReportEdges?.(rows)??Promise.resolve(rows);
  function renderOwn(target,reports,sequence,isCurrent,options={}){
    if(!globalThis.CNCV37)return;
    const draw=rows=>renderApprovedCards(target,rows.map(item=>approvedCardModel(globalThis.CNCV37,item,{operator:true})),options);
    draw(reports);
    if(bridge.ownReportEdges&&reports.length)withEdges(reports).then(rows=>{
      if(isCurrent(sequence))draw(rows);
    },()=>{
      if(isCurrent(sequence))draw(reports.map(r=>({...r,operatorEdgeReadPartial:true})));
    });
  }
  function reflect(){
    const p=state.request?.status==='PENDING'||state.request?.status==='PROCESSING';
    const rev=++summaryVersion;
    submit.disabled=state.busy||p||allowed.length===0;
    const current=state.approved?.requestId===state.request?.requestId&&state.request?.status==='PROCESSED'?state.approved:
      p&&state.request?.jobs?state.request:null;
    if(current&&globalThis.CNCV37){
      summary.hidden=false;
      renderOwn(summary,[current],rev,v=>v===summaryVersion);
      status.textContent=p?'Daily Report saved · Admin verification pending · Production can continue.':'Daily report approved and saved.';
    }else{
      summary.hidden=true;
      if(p&&state.savedCurrent?.date===date.value){
        renderCurrentShiftSummary(summary,state.savedCurrent);
        status.textContent='Daily Report saved · Admin verification pending · Production can continue.';
      }else if(p)status.textContent='Daily Report saved · Admin verification pending · Production can continue.';
      else if(state.request?.status==='REJECTED')status.textContent='Changes requested: '+(state.request.error||'Contact Admin.');
      else status.textContent=machineRoutesDenied?'Machine allocations could not load. Ask Admin to check access.':
        allowed.length?'Select the Side worked, then submit the report.':'No active Job allocation was found. Ask Admin to check Job Master → Edit Routing → Save Machine Allocation.';
    }
  }
  function renderHistory(){
    const rev=++historyVersion;
    if(!history||!globalThis.CNCV37)return;
    const reports=new Map(values(latestApproved).filter(item=>values(item.jobs).length).map(r=>[r.date,r]));
    for(const item of values(latestRequests))if(['PENDING','PROCESSING'].includes(item.status)&&values(item.jobs).length)reports.set(item.date,item);
    const rows=[...reports.values()].sort((a,b)=>String(b.date).localeCompare(String(a.date))).slice(0,30);
    renderOwn(history,rows,rev,v=>v===historyVersion,{limit:30,collapseOlder:true});
  }
  watch?.('operatorReportViews/'+profile.uid,value=>{
    latestApproved=value;renderHistory();refreshListeners();
  });
  const refreshDate=()=>{state.request=null;state.approved=null;edgeSaveNotice.hidden=true;edgeSaveNotice.textContent='';reflect();if(watch)refreshListeners();};
  function refreshListeners(){state.request=latestRequests?.[date.value]||null;state.approved=latestApproved?.[date.value]||null;reflect();}
  watch?.('reportRequests/'+profile.uid,value=>{latestRequests=value;renderHistory();refreshListeners();});
  date.addEventListener('change',refreshDate);
  const draftNote=document.getElementById('reportNote');
  const canonicalDraftRow=(card,slot)=>{
    if(card.hidden)return null;
    const job=field(card,'Job / Drawing').value;
    const b=allowed.find(x=>x.batchId===job);
    const side=Number(field(card,'Machine / Side').value);
    const op=card.selectedOperation?.();
    return op?{slot,job,po:String(b.poNumber??''),side,machine:op.machine}:null;
  };
  const draftControls=card=>[
    ...['In time','In period','Out time','Out period','Produced quantity','Reject quantity'].map(a=>qs(card,'[aria-label="'+a+'"]')),
    ...['Break minutes','Setup minutes','Actual cycle (min:sec)'].map(a=>field(card,a)),
    ...['data-stop-minutes','data-plan-minutes','data-scrap-actual','data-scrap-choice'].map(a=>qs(card,'['+a+']')),
    ...['reason','timeGap','setup','scrap','action'].map(a=>qs(card,'[data-job-cost-note="'+a+'"]'))
  ];
  const cardsForDraft=()=>qsa(editors,':scope > section');
  function getLocalDraft(){
    const rows=cardsForDraft().flatMap((card,slot)=>{
      const scope=canonicalDraftRow(card,slot);
      if(!scope)return [];
      return [{...scope,inputs:draftControls(card).map(el=>el.value),scrap:qs(card,'[data-scrap-removed]').checked}];
    });
    return {date:date.value,machinePlan:chosen(),rows,note:draftNote.value,...(/^[a-f0-9]{64}$/.test(state.attempt?.signature)?{attempt:state.attempt}:{})};
  }
  const localDraft=profile.active===true?await mountDraftTools({document,form,anchor:status,profile,getDraft:getLocalDraft,restore(saved){
    if(saved.date!==date.value||JSON.stringify(saved.machinePlan)!==JSON.stringify(chosen())||!Array.isArray(saved.rows)||!saved.rows.length||saved.rows.length>3)return false;
    const cards=cardsForDraft(), rows=saved.rows.map(row=>{
      const c=cards[row.slot];
      if(!c||!draftEntryMatches(row,canonicalDraftRow(c,row.slot)))return null;
      const controls=draftControls(c);
      if(!Array.isArray(row.inputs)||row.inputs.length!==controls.length||!row.inputs.every(v=>typeof v==='string'&&v.length<=500))return null;
      return {c,row,controls};
    });
    if(rows.includes(null))return false;
    for(const {c,row,controls} of rows){
      const scrap=qs(c,'[data-scrap-removed]');scrap.checked=row.scrap===true;
      controls.forEach((el,j)=>{el.value=row.inputs[j];});
      scrap.dispatchEvent(new document.defaultView.Event('change',{bubbles:true}));
    }
    draftNote.value=typeof saved.note==='string'?saved.note.slice(0,500):'';
    if(/^V38R_[\w-]+$/.test(saved.attempt?.requestId)&&/^[a-f0-9]{64}$/.test(saved.attempt?.signature))state.attempt=saved.attempt;
    refreshTiming();return true;
  }}):null;
  form.addEventListener('submit',async event=>{
    event.preventDefault();
    if(state.busy||submit.disabled)return;
    state.busy=true; submit.disabled=true; status.textContent='Saving…';
    try{
      for(const box of [document.getElementById('reportNote'),...qsa(editors,'section:not([hidden]) [data-job-cost-note]')])
        assertConfirmedVoiceScope(box);
      const edgeNotes=[];
      const machinePlan=chosen(),jobs=qsa(editors,':scope > section').map(card=>makeJob(card,edgeNotes)).filter(Boolean);
      if(machinePlan.length!==Number(machineCount.value)||jobs.length===0||machinePlan.some(m=>!jobs.some(job=>sameMachine(job.machine,m))))
        throw new Error('Enter a Job, Side, and times for each selected machine.');
      const machineCounterReadings={};
      for(const card of qsa(editors,':scope > section')){
        if(card.hidden||!card.managedInsertSelected?.())continue;
        const b=allowed.find(x=>x.batchId===field(card,'Job / Drawing').value);
        const op=card.selectedOperation?.();
        if(!op)continue;
        const entries=card.readMachineCounters();
        const map=machineCounterReadings[op.machine]??(machineCounterReadings[op.machine]={});
        for(const [id,count] of Object.entries(entries)){
          if(Object.hasOwn(map,id)&&map[id]!==count)throw Error('Use only one current reading for each FANUC counter.');
          map[id]=count;
        }
      }
      const draft={date:date.value,note:document.getElementById('reportNote').value,machinePlan,jobs,
        ...(bridge.machineInserts?.atomicReport===true?{machineCounterReadings}:{})};
      let signature=JSON.stringify(draft);
      if(localDraft?.enabled()){
        const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(signature));
        signature=Array.from(new Uint8Array(bytes),b=>b.toString(16).padStart(2,'0')).join('');
      }
      if(state.attempt?.signature!==signature)state.attempt={signature,requestId:'V38R_'+crypto.randomUUID()};
      if(localDraft?.enabled()){try{await localDraft.persist(getLocalDraft());}catch{/* Local backup must not stop a verified server save. */}}
      const r=await bridge.submit({...draft,requestId:state.attempt.requestId});
      if(!r?.requestId)throw Error('The server did not confirm this report.');
      const omitted=[...new Set([...edgeNotes,...(r.unlinkedInsertGroups||[])])];
      edgeSaveNotice.hidden=!omitted.length;
      edgeSaveNotice.textContent=omitted.length?'Production சேமிக்கப்பட்டது. Shift Report-க்கு உறுதியாகப் பொருந்தாத Insert கணக்கு மட்டும் இணைக்கப்படவில்லை ('+omitted.join(', ')+'). Edge வரலாறு மாறவில்லை.':'';
      // A local cleanup error cannot invalidate an already committed report.
      try{await localDraft?.saved();}catch{}
      state.savedCurrent=r.currentShift??null;
      const observed=latestRequests?.[r.report?.date];
      state.request=observed?.requestId===r.requestId&&['PROCESSED','REJECTED'].includes(observed.status)?observed:
        r.report??{requestId:r.requestId,status:r.status};
      if(r.report){latestRequests={...latestRequests,[r.report.date]:state.request};renderHistory();}
      reflect();
    }catch(error){
      status.textContent='Save failed – Retry: '+reportMessage(error.message||'Check connection.');
    }finally{
      state.busy=false; submit.disabled=['PENDING','PROCESSING'].includes(state.request?.status)||!allowed.length;
    }
  });
  reflect();
}
