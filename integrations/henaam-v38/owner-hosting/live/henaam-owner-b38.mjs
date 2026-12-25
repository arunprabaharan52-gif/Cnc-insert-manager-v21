const format=new Intl.NumberFormat('en-IN',{maximumFractionDigits:2});
const number=(value,suffix='')=>Number.isFinite(value)?format.format(value)+suffix:'—';
const money=value=>Number.isFinite(value)?'₹'+format.format(value):'—';
function element(tag,text,cls){
  const node=document.createElement(tag);
  if(text!==undefined)node.textContent=text;
  if(cls)node.className=cls;
  return node;
}
function panel(title,...children){
  const section=element('section',undefined,'fd-panel');
  section.append(element('h2',title),...children);
  return section;
}
function tile(label,value,cls='fd-tile'){
  const card=element('div',undefined,cls);
  card.append(element('small',label),element('strong',value));
  return card;
}
function grid(cards,cls='fd-summary-grid'){
  const node=element('div',undefined,cls);node.append(...cards);return node;
}
function table(headers,rows){
  if(!rows.length)return element('p','No recorded details.','fd-caption');
  const scroll=element('div',undefined,'fd-scroll');
  const body=element('tbody'),head=element('thead'),node=element('table'),titles=element('tr');
  for(const label of headers){const cell=element('th',label);cell.scope='col';titles.append(cell);}
  head.append(titles);
  for(const values of rows){
    const row=element('tr');row.append(...values.map(value=>element('td',value??'—')));body.append(row);
  }
  node.append(head,body);scroll.append(node);return scroll;
}
function stock(inserts){
  const cards=[['Total Insert Stock','opening','blue'],['Today Used Insert','used','orange'],['Remaining Insert Stock','remaining','green']];
  return panel('Insert Stock',grid(cards.map(([label,key,color])=>{
    const values=inserts.amounts[key],card=tile(label,number(values.quantity,' Nos'),'fd-stock '+color);
    card.append(element('b',money(values.value)));return card;
  }),'fd-stock-grid'));
}
function chart(rows,period){
  const series=element('div',undefined,'fd-chart');
  const max=Math.max(1,...rows.flatMap(row=>[row.target,row.achieved]).filter(Number.isFinite));
  for(const row of rows){
    const pair=element('div'), chartRow=element('div',undefined,'fd-chart-row');
    for(const [key,label] of [['target','Target'],['achieved','Achieved']]){
      const bar=element('div',undefined,'fd-bar-line'), track=element('div',undefined,'fd-track');
      const fill=element('i',undefined,key);
      fill.style.width=Math.max(0,(row[key]??0)/max*100)+'%';track.append(fill);
      bar.append(track,element('small',label+' '+money(row[key])));pair.append(bar);
    }
    chartRow.append(element('b',row.date),pair);series.append(chartRow);
  }
  const group=element('div');
  group.append(element('h3',period+' · Target vs Achieved'),series);
  return group;
}
function performance(targets){
  const periods=element('div',undefined,'fd-switch owner-period');
  const area=element('div');
  for(const [name,key] of [['Daily','daily'],['Weekly','weekly'],['Monthly','monthly']]){
    const button=element('button',name);button.type='button';
    button.addEventListener('click',()=>{
      for(const item of periods.children)item.setAttribute('aria-pressed',String(item===button));
      const row=targets[key];
      area.replaceChildren(grid([
        tile('Target',money(row?.target)),tile('Achieved',money(row?.achieved)),
        tile('Balance',money(row?.balance)),tile('Achievement',number(row?.percentage,'%')),tile('Produced Qty',number(row?.pieces,' pcs'))
      ],'fd-summary-grid fd-performance-grid'));
      if(targets.trend?.[key]?.length)area.append(chart(targets.trend[key],name));
    });
    periods.append(button);
  }
  periods.firstElementChild.click();
  return panel('Production Performance',periods,area);
}
function machines(rows){
  const list=element('div',undefined,'fd-machines');
  for(const row of rows){
    const more=element('details'), summary=element('summary'), title=element('div',undefined,'fd-machine-title');
    title.append(element('b',row.machine.replace(/^CNC-/,'CNC ')),element('b',number(row.percentage,'%')));
    const track=element('div',undefined,'fd-track'),progress=element('i');
    progress.style.width=Math.min(100,Math.max(0,row.percentage??0))+'%';
    track.append(progress);summary.append(title,track);
    const status=row.state==='RUNNING'
      ?'RUNNING'+(row.planChanged?' · PLAN CHANGED':'')+(row.previousSideReview?' · PREVIOUS SIDE REVIEW':'')
      :row.state==='CHECK'?'CHECK MACHINE STATUS':row.state==='PLANNED'?'PLANNED · NOT STARTED':'IDLE';
    const current=row.currentJob||row.running;
    const side=(name,num)=>name?(name+(num==null?'':' · S'+num)):'—';
    const finish=row.state==='RUNNING'&&row.remainingQty===0?'Quantity reached · verify'
      :Number.isFinite(row.finishAt)?new Date(row.finishAt).toLocaleString('en-IN',{timeZone:'Asia/Kolkata',day:'2-digit',month:'short',hour:'numeric',minute:'2-digit'}):'—';
    const glance=element('div',undefined,'fd-job-glance-grid');
    for(const [label,text] of [['Status',status],['Current Job',side(current,row.side)],['Estimated finish if run continues',finish],['Next Job',side(row.nextJob,row.nextSide)]]){
      const cell=element('span');cell.append(element('small',label),element('b',text));glance.append(cell);
    }
    summary.append(glance);
    more.append(summary,grid([tile('Target',number(row.target,' pcs')),
      tile('Actual',number(row.achieved,' pcs')),tile('Balance',number(row.balance,' pcs')),
      tile('Remaining Job Quantity',number(row.remainingQty,' pcs'))],'fd-machine-details'));
    list.append(more);
  }
  return panel('Machine-wise Performance',list);
}
function inserts(items){
  const outer=element('details',undefined,'fd-panel fd-expand');
  outer.append(element('summary','Individual Insert Details'));
  const list=element('div',undefined,'fd-body');
  for(const item of items){
    const product=element('details',undefined,'fd-item');
    product.append(element('summary',[item.name,item.brand,item.grade,item.stockState].filter(Boolean).join(' · ')),
      grid([tile('Taken Today',number(item.todayTaken)),tile('Today Used',number(item.todayUsed)),tile('Remaining',number(item.remaining))]));
    for(const issue of item.issues){
      const detail=element('details',undefined,'fd-item');
      detail.append(element('summary',[issue.date,issue.machine,issue.job,issue.status].filter(Boolean).join(' · ')),
        tile('Verified completed-edge production',number(issue.pieces,' pcs')));
      const edges=element('ul',undefined,'edges');
      for(const edge of issue.edges){
        const badge=element('li','E'+edge.edge+' · '+edge.state+' · '+number(edge.pieces,' pcs'));
        badge.dataset.state=edge.state;edges.append(badge);
      }
      detail.append(edges);product.append(detail);
    }
    list.append(product);
  }
  outer.append(list);return outer;
}
export function dashboardPanels(data){
  const result=[];
  if(data.inserts){
    result.push(stock(data.inserts));
    const stockAlerts=data.inserts.alerts??[],edgeAlerts=data.inserts.edgeAlerts??[];
    if(data.inserts.alerts)result.push(panel('Alerts',
      stockAlerts.length?table(['State','Insert','Remaining','Alert Threshold'],
        stockAlerts.map(row=>[row.state,row.name,number(row.remaining),number(row.threshold)])):element('p','No stock alerts recorded.','fd-caption'),
      edgeAlerts.length?table(['Low Edge Life','Edge','Machine','Job','Actual','Expected'],
        edgeAlerts.map(row=>[row.name,number(row.edge),row.machine,row.job,number(row.actual),number(row.expected)])):element('p','No edge life alerts recorded.','fd-caption')));

  }
  if(data.targets)result.push(performance(data.targets),machines(data.targets.machines));
  if(data.reportSummary?.shifts){
    const cards=Object.entries(data.reportSummary.shifts).map(([key,row])=>{
      const card=element('div',undefined,'fd-shift');
      const ring=element('div',undefined,'fd-ring');ring.style.setProperty('--progress',Math.min(100,Math.max(0,row.percentage??0))*3.6+'deg');
      ring.append(element('b',number(row.percentage,'%')));
      card.append(ring,element('strong',key==='combined'?'Total A + B':'Shift '+key),grid([
        tile('Target',number(row.target,' pcs')),tile('Produced',number(row.produced,' pcs')),
        tile('Good',number(row.good,' pcs')),tile('Reject',number(row.reject,' pcs'))
      ]));return card;
    });
    result.push(panel('Today · Shift Production',grid(cards,'fd-shifts')));
  }
  if(data.targets?.status)result.push(panel("Today's Production Status",grid([
    tile('Running Jobs',number(data.targets.status.running)),tile('Pending Jobs',number(data.targets.status.pending)),
    tile('On Hold',number(data.targets.status.held)),tile('Verify Pending',number(data.targets.status.review))
  ])));
  if(data.reports){
    const results=table(['Operator','Shift','Machine','Job / Side','Target','Produced','Good','Reject','Achievement'],
      data.reports.map(r=>[r.operator,r.shift,r.machine,r.job+(r.side?' · Side '+r.side:''),number(r.target),number(r.actual),number(r.good),number(r.rejected),number(r.percentage,'%')]));
    const counters=data.reportSummary?grid([
      tile('Pending',number(data.reportSummary.pending)),tile('Approved reports for today',number(data.reportSummary.approved)),
      tile('Returned',number(data.reportSummary.returned))
    ]):element('div');
    result.push(panel('Daily Report Status',counters,element('h3','Today’s Approved Reports'),results));
  }
  if(data.inserts)result.push(panel("Today's Insert Performance",grid([
    tile('Inserts Taken',number(data.inserts.taken)),tile('Running Edges',number(data.inserts.running)),
    tile('Completed Edges',number(data.inserts.completed)),tile('Insert Rejection',number(data.inserts.rejected))
  ])),inserts(data.inserts.list));
  if(data.reportSummary?.incidents){
    const more=element('details',undefined,'fd-panel fd-expand');
    more.append(element('summary','Production loss & repeat incidents'),
      table(['Machine','Reason','Lost min','Occurrences'],data.reportSummary.incidents.map(row=>[
        row.machine,[row.reason,row.action].filter(Boolean).join(' · '),number(row.minutes),number(row.count)
      ])));
    result.push(more);
  }
  return result;
}
function action(label,run){
  const button=element('button',label);button.type='button';button.onclick=run;return button;
}
function fileView(job,request){
  const out=element('div');
  out.append(element('h3',job.name),element('p',[job.company,job.po&&'PO '+job.po,job.drawing&&'Drawing '+job.drawing,job.revision&&'Rev '+job.revision].filter(Boolean).join(' · ')),
    table(['Side','Machine','Quantity','Cycle','Program'],job.operations.map(row=>[row.side,row.machine,number(row.completedQty,' pcs'),number(row.cycleMinutes,' min'),row.program])));
  for(const sheet of job.sheets){
    const section=element('details',undefined,'fd-item');
    section.append(element('summary','Side '+sheet.side+' · '+sheet.machine+' · Saved Side Sheet'));
    for(const [key,label] of Object.entries({receivedDate:'Received',gauge:'Gauge',jaw:'Jaw',fixture:'Fixture',preferred:'Insert',programRef:'Program',programRev:'Revision',evidence:'Trial evidence',problem:'Problem',solution:'Solution'})){
      if(sheet[key])section.append(element('p',label+' · '+sheet[key]));
    }
    if(sheet.tools.length)section.append(table(['Tool No.','Tool','Holder','Insert code','Brand','Grade','Tip radius'],sheet.tools));
    out.append(section);
  }
  const photos=element('div',undefined,'owner-history-files');
  for(const file of job.files){
    const card=element('article'), preview=element('div');
    const label=file.caption||file.name;
    const image=['jpeg','png','webp'].includes(file.type);
    const open=action(image?'View photo':'Open saved file',async()=>{
      open.disabled=true;preview.textContent='Loading…';
      try{
        const result=(await request({jobId:job.id,photo:{id:file.id,source:file.source,kind:file.kind}})).file;
        if(image&&['image/jpeg','image/png','image/webp'].includes(result.mime)){
          const img=element('img');img.alt=label;img.src='data:'+result.mime+';base64,'+result.bytes;preview.replaceChildren(img);
        }else if(['application/pdf','application/octet-stream'].includes(result.mime)){
          const data=new Uint8Array(Array.from(atob(result.bytes),x=>x.charCodeAt(0)));
          const url=URL.createObjectURL(new Blob([data],{type:result.mime}));
          const link=element('a','Download '+result.name);link.href=url;link.download=result.name;
          link.onclick=()=>setTimeout(()=>URL.revokeObjectURL(url),30000);preview.replaceChildren(link);
        }else throw Error('Saved file type unavailable.');
      }catch(error){preview.textContent=error.message;}
      finally{open.disabled=false;}
    });
    card.append(element('strong',label),element('p',[file.kind,file.side&&'Side '+file.side,file.machine].filter(Boolean).join(' · ')),open,preview);photos.append(card);
  }
  out.append(panel('Saved Photos & Documents',photos.childElementCount?photos:element('p','No saved files.')));
  for(const row of job.records){
    const info=element('details',undefined,'fd-item');
    info.append(element('summary',[row.title,row.machine,row.side&&'Side '+row.side].filter(Boolean).join(' · ')));
    for(const value of [row.program&&'Program '+row.program,row.revision&&'Revision '+row.revision,row.notes,row.reason,row.trial,row.quality])
      if(value)info.append(element('p',value));
    if(row.link){const link=element('a','Open company file');link.href=row.link;link.target='_blank';link.rel='noopener noreferrer';info.append(link);}
    out.append(info);
  }
  return out;
}
export function jobHistoryPanel(records,request){
  const label=element('label','Search completed jobs'),filter=element('input'),results=element('div'), detail=element('div');
  filter.type='search';filter.placeholder='Job, PO, Company or Drawing No.';label.append(filter);
  let page=0,selection=0;
  const draw=()=>{
    const query=filter.value.trim().toLowerCase(), size=25;
    const jobs=(records??[]).filter(row=>[row.name,row.po,row.drawing,row.part,row.machine,row.company].some(v=>String(v??'').toLowerCase().includes(query)));
    results.replaceChildren();
    for(const job of jobs.slice(page*size,(page+1)*size)){
      const open=action(job.name,async()=>{
        const token=++selection;
        detail.textContent='Loading saved Job File…';
        try{const result=await request({jobId:job.id});if(token===selection)detail.replaceChildren(fileView(result.job,request));}
        catch(error){if(token===selection)detail.textContent=error.message;}
      });
      const row=element('article',undefined,'fd-item');
      row.append(open,element('p',[job.po,job.drawing,job.machine,job.status,job.date].filter(Boolean).join(' · ')));results.append(row);
    }
    if(!jobs.length)results.append(element('p','No completed jobs found.'));
    if(page>0)results.append(action('Previous',()=>{page--;draw();}));
    if((page+1)*size<jobs.length)results.append(action('Next',()=>{page++;draw();}));
  };
  filter.addEventListener('input',()=>{page=0;selection++;detail.replaceChildren();draw();});draw();
  return panel('Completed Job History',label,results,detail);
}
