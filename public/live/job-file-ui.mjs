import {downloadJobPdf} from './job-file-pdf.mjs';
import {JOB_DOCUMENT_MAX,documentPhotoSide} from './job-documents.mjs?v=side-drawing1';
import {prepareGalleryImage,isGalleryImage,isJobDocPhotoCopy,preferredJobDoc} from './job-photo-input.mjs';
import {gaugeJobRegister,printableGaugeJob,printGaugeNode,gaugeDcDocument} from './gauge-job-register.mjs';
import {mountFinalJob,finalJobDetails,isFinalRecord} from './job-file-final.mjs?v=side-drawing1';
import {CAPTION_RECORD,captionRecord,captionText,captionOf,isCaption,namedPhotos,suggestedCaption,setupPhotoViewer} from './job-file-photos.mjs';
import {jobZip} from './job-file-zip.mjs';
import {matchesHistory,mediaLink} from './job-history.mjs';
import {readMachineScreenPhoto} from './po-pdf.mjs';
import {addTamilMic,assertConfirmedVoiceScope} from './tamil-dictation.mjs?v=job-save-pdf1';
import {PHOTOS,PROFILE,sideProfile,readSideProfile,routeChoices,photoTitle,SIDE_REGISTRATION,nextSide} from './job-file-profile.mjs?v=job-save-pdf1';
const mounted=new WeakMap();
const dateText=n=>Number.isFinite(n)&&n>0?new Intl.DateTimeFormat('en-IN',{dateStyle:'medium',timeZone:'Asia/Kolkata'}).format(n):'—';
const cycle=n=>n>0?Math.floor(Math.round(n*60)/60)+':'+String(Math.round(n*60)%60).padStart(2,'0'):'—';
const rupee=n=>n==null||n===''?'—':'₹'+Number(n).toLocaleString('en-IN');
const documentImages=Object.freeze({jpeg:'image/jpeg',png:'image/png',webp:'image/webp'});
const canViewDocument=row=>Object.hasOwn(documentImages,row?.type);
const docPhotos=(rows,kind,side)=>rows.filter(x=>x.kind===kind&&canViewDocument(x)&&documentPhotoSide(x)===side);
const primaryDocument=(rows,kind)=>preferredJobDoc(rows.filter(x=>documentPhotoSide(x)===1),kind)||rows.find(row=>row.kind===kind&&canViewDocument(row));
const isPhoto=row=>/\.(jpe?g|webp|png)$/i.test(row.fileName||'');
const sideRows=(rows,r)=>rows.filter(x=>x.side===r.number&&x.machine===r.machine);
const latestProfile=rows=>rows.map(readSideProfile).find(Boolean)||{};
const toolLabels=['Tool No.','Tool','Holder','Insert code','Brand','Grade','Tip radius'];
const toolMax=[12,45,50,45,35,25,14];
export function showJobFile({app,model,api,documents,uid,onGaugeMaster,jobId,focusPrint}){
 const old=mounted.get(app);
 if(old?.root.isConnected){old.model=model;old.renderList();old.refreshGauges?.();if(jobId)old.openById(jobId,focusPrint);return;}
 const d=app.ownerDocument,w=d.defaultView;
 const el=(tag,text='',cls='')=>{const n=d.createElement(tag);n.textContent=text;if(cls)n.className=cls;return n;};
 const button=(text,fn)=>{const b=el('button',text);b.type='button';b.onclick=fn;return b;};
 const note=(text='')=>{const n=el('p',text,'jf-note');n.setAttribute('role','status');return n;};
 const attachLink=(row,node)=>{
  let href;try{href=mediaLink(row.link);}catch{}
  if(href){const l=el('a','Open company file');l.href=href;l.target='_blank';l.rel='noopener noreferrer';node.append(l);}
 };
 function labelled(parent,label,options={}){
  const l=el('label',label),n=el(options.tag||'input');
  if(n.tagName==='INPUT')n.type=options.type||'text';
  if(options.max)n.maxLength=options.max;
  n.value=options.value??'';n.required=options.required===true;
  l.append(n);parent.append(l);return n;
 }
 function detail(titleText,open=false){
  const x=el('details','', 'jf-card');x.open=open;x.append(el('summary',titleText));return x;
 }
 function fileInput({accept='',capture=false}={}){
  const i=el('input');i.type='file';i.accept=accept;i.className='jf-capture-input';
  if(capture)i.setAttribute('capture','environment');
  return i;
 }
 const root=el('section','','jf-root');root.id='jf';
 const viewPhoto=setupPhotoViewer(d,row=>typeof row?.documentImage==='function'?row.documentImage():api.preview(row));
 const title=el('h2','Job File / ஜாப் கோப்பு');
 const search=el('input');search.type='search';search.maxLength=160;search.placeholder='Job பெயர் / PO / Drawing No.';search.setAttribute('aria-label','Job பெயர் / PO / Drawing No.');
 const results=el('div','','jf-index'), panel=el('div','','jf-panel');
 const index=detail('Search Job File',true);index.append(search,results);
 root.append(title,index,panel);app.replaceChildren(root);
 d.body.classList.add('jf-page');
 const state={root,model,renderList:()=>{},openById:(id,print)=>{
  const job=state.model.workOrders.find(x=>x.id===id);if(!job)return;
  if(selectedId===id){if(print)panel.querySelector('[data-job-file-print]')?.focus();return;}
  index.open=false;open(job,print);
 }};
 mounted.set(app,state);
 let selectedId='', lastOpenedId='', jobSequence=0,renderN=0, page=0, jobHasDraft=()=>false;
 const resultMatches=()=>state.model.workOrders.filter(j=>matchesHistory(search.value,j.jobName,j.drawingNo,j.poNumber,j.companyName,j.revision));
 function renderList(){
  const all=resultMatches(), rows=all.slice(page*25,page*25+25);
  results.replaceChildren(el('small',all.length+' Jobs'));
  for(const job of rows){
   const item=button('',()=>{if(selectedId&&jobHasDraft()&&!w.confirm('சேமிக்காத Job File மாற்றங்களை விட்டுவிட்டு வெளியேறலாமா?'))return;index.open=false;open(job);});
   item.className='jf-result';item.dataset.jobId=job.id;item.append(el('strong',job.jobName),el('small',[job.poNumber,job.drawingNo,job.revision,job.companyName].filter(Boolean).join(' · ')));
   item.setAttribute('aria-current',String(selectedId===job.id));results.append(item);
  }
  if(!all.length)results.append(el('p','பொருந்தும் Job இல்லை.'));
  if(page>0)results.append(button('Previous 25',()=>{page--;renderList();}));
  if((page+1)*25<all.length)results.append(button('Next 25',()=>{page++;renderList();}));
 }
 state.renderList=renderList;
 search.oninput=()=>{page=0;renderList();};
 renderList();if(jobId)state.openById(jobId,focusPrint);
 function backToList(){
  if(jobHasDraft()&&!w.confirm('சேமிக்காத மாற்றங்கள் உள்ளன. Job File பட்டியலுக்குத் திரும்பலாமா?'))return;
  ++jobSequence;++renderN;state.refreshGauges=null;
  selectedId='';jobHasDraft=()=>false;
  panel.replaceChildren();
  index.open=true;
  renderList();
  const previous=[...results.querySelectorAll('.jf-result')].find(b=>b.dataset.jobId===lastOpenedId);
  const focus=previous||search;
  focus.focus({preventScroll:true});
  focus.scrollIntoView?.({block:'nearest'});
 }
 async function open(job,focusPrint=false){
  const sequence=++jobSequence;selectedId=lastOpenedId=job.id;renderList();
  const machines=state.model.machines.map(m=>m.machine);
  let docs=[],records=[],renderFinal=()=>{},activeSheet=null,savingSheets=false;
  const drafts=new Map();
  jobHasDraft=()=>drafts.size>0||Boolean(panel.querySelector('[data-unsaved="yes"]'))||Boolean(activeSheet?.voicePending());
  const getRoutes=()=>routeChoices(job,records);
  const head=el('div','','jf-hero'), name=el('h3',job.jobName), meta=el('p',[job.companyName,'PO '+job.poNumber,'Drawing '+job.drawingNo,job.revision?'Rev '+job.revision:''].filter(Boolean).join(' · '));
  const totals=el('p');head.append(name,meta,totals);
  const messages=note('Loading Job File…'), docBox=el('div','','jf-docs'), tabs=el('nav','','jf-tabs'), content=el('div','','jf-side'),finalHost=el('div','','jf-final-host'),gaugeHost=el('div','','jf-gauge-host');
  const history=detail('Approved Production History');
  for(const run of (state.model.jobHistory||[]).filter(x=>x.poNumber===job.poNumber&&x.drawingNo===job.drawingNo).slice(0,30))
   history.append(el('p',[run.date,run.machine,...(run.sides||[]).map(x=>'Side '+x.number),run.good+' good',run.rejected+' reject',cycle(run.cycleSeconds/60)].join(' · ')));
  if(history.children.length===1)history.append(el('p','—'));
  function exportPrint(mode,control){
   if(jobHasDraft()){messages.textContent='Save Job File முதலில் அழுத்தவும். சேமித்த விவரங்கள் மட்டுமே PDF / Print-ல் வரும்.';return;}
   return printJob(job,docs,records,getRoutes(),control,messages,mode);
  }
  const pdf=button('Download PDF',()=>exportPrint('pdf',pdf));pdf.disabled=true;
  const pbtn=button('Print Job File',()=>exportPrint('print',pbtn));pbtn.disabled=true;pbtn.dataset.jobFilePrint='';
  const zbtn=button('Download Job File ZIP',()=>exportJob(job,docs,records,getRoutes(),zbtn,messages));zbtn.disabled=true;
  const bar=el('div','','jf-backbar');
  bar.append(button('← Job File பட்டியல்',backToList));
  head.append(pdf,pbtn,zbtn);
  const backEnd=button('← Job File பட்டியல்',backToList);
  backEnd.className='jf-back-end';
  const sideActions=el('div','','jf-side-actions');
  const saveDock=el('div','','jf-save-dock'),saveStatus=note();
  const finalSave=button('Save Job File',saveAllSheets);finalSave.disabled=true;
  saveDock.append(finalSave,saveStatus);
  panel.replaceChildren(bar,head,messages,docBox,gaugeHost,tabs,sideActions,content,history,finalHost,saveDock,backEnd);
  async function saveAllSheets(){
   if(savingSheets||sequence!==jobSequence)return;
   try{activeSheet?.assertVoice();}
   catch(e){saveStatus.textContent=e.message;return;}
   if(panel.querySelector('[data-unsaved="yes"]:not(.jf-profile)')){
    saveStatus.textContent='Program / photo / Punch பகுதியில் சேமிக்காத பதிவு உள்ளது. அந்தப் பகுதியிலேயே முதலில் சேமிக்கவும்.';return;
   }
   if(!drafts.size){saveStatus.textContent='Job File சேமிப்பில் உள்ளது. புதிய மாற்றம் இல்லை.';return;}
   savingSheets=true;finalSave.disabled=pdf.disabled=true;
   try{
    const batch=[...drafts.entries()].map(([key,item])=>{
     try{return {key,item,row:{side:item.side,machine:item.machine,change:sideProfile(item.data)}};}
     catch(e){throw Error('Side '+item.side+' · '+item.machine+': '+e.message);}
    });
    saveStatus.textContent='Job File சேமிக்கிறது…';
    const committed=await api.saveSideSheets(batch.map(x=>x.row),job,machines);
    records=[...committed,...records];
    for(const {key,item} of batch)if(drafts.get(key)===item)drafts.delete(key);
    if(sequence!==jobSequence)return;
    activeSheet?.update();
    saveStatus.textContent=drafts.size?'சேமித்தோம். பிறகு செய்த மாற்றங்கள் இன்னும் சேமிக்கப்படவில்லை.':'Job File சேமிக்கப்பட்டது.';
    messages.textContent='';
    try{await refresh();activeSheet?.update();}catch{/* the committed rows above remain available */}
   }catch(e){saveStatus.textContent='சேமிக்கவில்லை: '+e.message;}
   finally{savingSheets=false;finalSave.disabled=pdf.disabled=false;}
  }
  state.refreshGauges=()=>{
    if(sequence!==jobSequence||!gaugeHost.isConnected)return;
    const reg=gaugeJobRegister(job,state.model);
    const block=detail('Gauge · PO / Drawing · DC History',gaugeHost.querySelector('details')?.open??false);
    block.append(printableGaugeJob(d,job,reg,{includeHistory:false}));
    block.append(button('Print PO Gauge Sheet',()=>printGaugeNode(d,printableGaugeJob(d,job,reg))));
    if(onGaugeMaster)block.append(button('Open Gauge Master',()=>onGaugeMaster(job)));
    for(const movement of reg.events){
      const row=el('p',[movement.direction,movement.id,movement.date,movement.jobItems.map(x=>x.serial).join(', ')].join(' · '));
      if(movement.direction==='OUT')row.append(button('Print OUT DC',()=>printGaugeNode(d,gaugeDcDocument(d,movement))));
      block.append(row);
    }
    gaugeHost.replaceChildren(block);
  };
  state.refreshGauges();
  const refresh=async()=>{records=await api.list(job.id);};
  // Store only a few verified, private Blobs for this open Job File. The
  // thumbnail and the full viewer each own their own short-lived URL.
  const documentBlobs=new Map();
  const documentBlob=row=>{
   const id=row.kind+'/'+row.id;
   if(!canViewDocument(row))throw Error('இந்த கோப்பு photo preview அல்ல. Download பயன்படுத்தவும்.');
   if(!documentBlobs.has(id)){
    if(documentBlobs.size>=4)documentBlobs.delete(documentBlobs.keys().next().value);
    const pending=Promise.resolve().then(()=>documents.read(job.id,row)).then(bytes=>new w.Blob([bytes],{type:documentImages[row.type]}));
    documentBlobs.set(id,pending);
    pending.catch(()=>{if(documentBlobs.get(id)===pending)documentBlobs.delete(id);});
   }
   return documentBlobs.get(id);
  };
  function openDocumentImage(row,label,trigger){
   return viewPhoto({row:{documentImage:async()=>w.URL.createObjectURL(await documentBlob(row))},caption:row.name,label},trigger);
  }
  function documentTile(row,label){
   const fig=el('figure','','jf-photo-tile jf-document-tile');
   const thumb=button('',()=>openDocumentImage(row,label,thumb));
   thumb.className='jf-photo-thumb-button';
   thumb.setAttribute('aria-label',label+' · View photo');
   const img=el('img');img.alt=label+' · '+row.name;img.decoding='async';img.hidden=true;
   const state=note('படம் வருகிறது…');
   thumb.append(img);fig.append(thumb,el('figcaption',row.name),state);
   const fail=()=>{if(fig.isConnected){img.hidden=true;state.textContent='படத்தைத் திறக்க இங்கே அழுத்தவும்.';}};
   let loading=false;
   fig.loadPhoto=()=>{
    if(loading||!img.hidden||!fig.isConnected)return;
    loading=true;
    void documentBlob(row).then(blob=>{
     if(sequence!==jobSequence||!fig.isConnected){loading=false;return;}
     const url=w.URL.createObjectURL(blob);
     img.onload=()=>{w.URL.revokeObjectURL(url);loading=false;img.hidden=false;state.hidden=true;};
     img.onerror=()=>{w.URL.revokeObjectURL(url);loading=false;fail();};
     img.src=url;
    }).catch(()=>{loading=false;fail();});
   };
   queueMicrotask(fig.loadPhoto);
   return fig;
  }
  let drawingSlots=new Map(),sideDrawing=null,selectedDrawingSide=1,docSaving=false;
  function mountDrawing(){
   const slot=drawingSlots.get(selectedDrawingSide);
   if(!slot||!sideDrawing?.isConnected)return;
   sideDrawing.replaceChildren(slot);
   // A detached side may not have loaded its thumbnail. Load it after mounting.
   for(const fig of sideDrawing.querySelectorAll('.jf-document-tile'))fig.loadPhoto?.();
  }
  function renderDocs(){
   drawingSlots=new Map();
   const shownSides=new Set(getRoutes().map(x=>x.number));if(!shownSides.size)shownSides.add(1);
   const keptOpen=new Set([...docBox.querySelectorAll('[data-document-files][open]')].map(x=>x.dataset.documentFiles));
   docBox.replaceChildren();
   for(const [k,label] of [['drawing','01  Drawing'],['po','02  PO Copy']]){
    const block=el('div','','jf-card');
    const latest=primaryDocument(docs,k);
    const input=fileInput({accept:'.pdf,.png,.jpg,.jpeg,.webp'});
    const more=detail('Original / earlier files',keptOpen.has(k));more.dataset.documentFiles=k;
    const action=button(latest&&!isJobDocPhotoCopy(latest)?'Add original':'Save original',()=>input.click());
    const saved=note();
    let picked=null;
    const copy=button('Save as photo copy',()=>{if(picked)void saveFile(picked,1,true,saved);});copy.hidden=true;
    async function saveFile(file,side,makeCopy,status){
     if(docSaving)return;
     docSaving=true;
     const controls=[...panel.querySelectorAll('[data-doc-upload]')];
     controls.forEach(x=>x.disabled=true);
     status.textContent=makeCopy?'போட்டோ சேமிக்கிறது…':'Saving original…';
     try{
      const chosen=makeCopy?await prepareGalleryImage(file,{maxBytes:JOB_DOCUMENT_MAX,documentCopy:true,env:w}):file;
      if(sequence!==jobSequence)return;
      await documents.add(job.id,k,chosen,{photoSide:side});
      picked=null;copy.hidden=true;
      if(sequence!==jobSequence)return;
      status.textContent=makeCopy?'Side '+side+' · போட்டோ சேமிக்கப்பட்டது.':'Original file saved.';
      try{docs=await documents.list(job.id,{includeSidePhotos:true});if(sequence===jobSequence){renderDocs();messages.textContent=status.textContent;}}
      catch{status.textContent+=' Job File-ஐ மீண்டும் திறந்து பார்க்கவும்.';}
     }catch(e){status.textContent='Not saved: '+e.message;copy.hidden=!picked;}
     finally{docSaving=false;controls.forEach(x=>x.disabled=false);}
    }
    for(const b of [action,copy])b.dataset.docUpload='';
    input.onchange=()=>{
     const file=input.files?.[0];input.value='';if(!file||docSaving)return;
     picked=null;copy.hidden=true;
     if(file.size>JOB_DOCUMENT_MAX&&isGalleryImage(file)){
      picked=file;copy.hidden=false;
      saved.textContent='Original 2 MB-ஐ தாண்டுகிறது. Photo copy சேமிக்கலாம்.';return;
     }
     void saveFile(file,1,false,saved);
    };
    more.append(action,input,copy,saved);
    block.append(el('strong',label));
    const slots=el('div','','jf-doc-slots');
    const current=new Set();
    for(const side of (k==='drawing'?Array.from({length:10},(_,i)=>i+1):[1,2])){
     const slot=el('div','','jf-doc-slot'), image=docPhotos(docs,k,side)[0], imageLabel=label.slice(4).trim()+' · Side '+side;
     slot.dataset.photoSide=String(side);
     slot.append(el('strong',k==='drawing'?'Drawing · Side '+side:'Side '+side+(side===2?' (Optional)':'')));
     const photo=fileInput({accept:'.jpg,.jpeg,.png,.webp'}), camera=fileInput({accept:'.jpg,.jpeg,.png,.webp',capture:true}), actions=el('div','','jf-photo-actions');
     const status=note();
     const gallery=button('Gallery',()=>photo.click());gallery.dataset.docUpload='';
     const cameraButton=button('Camera',()=>camera.click());cameraButton.dataset.docUpload='';
     photo.setAttribute('aria-label',imageLabel+' Gallery');
     camera.setAttribute('aria-label',imageLabel+' Camera');
     const savePhotoCopy=input=>{const file=input.files?.[0];input.value='';if(file)void saveFile(file,side,true,status);};
     photo.onchange=()=>savePhotoCopy(photo);camera.onchange=()=>savePhotoCopy(camera);
     if(image){
      if(k==='po'||shownSides.has(side))current.add(image);
      slot.append(documentTile(image,imageLabel));
      actions.append(cameraButton,gallery,button('Download',()=>download(()=>documents.download(job.id,image),status)));
     }else actions.append(cameraButton,gallery);
     slot.append(actions,camera,photo,status);
     if(k==='drawing')drawingSlots.set(side,slot);else slots.append(slot);
    }
    if(k==='po')block.append(slots);
    else if(!getRoutes().length){
     block.append(drawingSlots.get(1));
     queueMicrotask(()=>drawingSlots.get(1)?.querySelector('.jf-document-tile')?.loadPhoto?.());
    }
    if(latest&&!current.has(latest)){
     more.append(el('small',latest.name));
     if(canViewDocument(latest)){
      const view=button('View original photo',()=>openDocumentImage(latest,label,view));more.append(view);
     }
     more.append(button('Download original',()=>download(()=>documents.download(job.id,latest),saved)));
    }
    for(const doc of docs.filter(x=>x.kind===k&&x!==latest&&!current.has(x))){
     const version=el('div','','jf-doc-version');
     if(canViewDocument(doc)){
      const label='Side '+documentPhotoSide(doc)+' · '+doc.name;
      const view=button('View · '+label,()=>openDocumentImage(doc,label,view));version.append(view);
     }
     version.append(button('Download · '+doc.name,()=>download(()=>documents.download(job.id,doc),saved)));
     more.append(version);
    }
    block.append(more);docBox.append(block);
   }
   mountDrawing();
  }
  const format=(focus=null)=>{
   const routes=getRoutes();
   const distinct=new Set(routes.map(r=>r.number));
   totals.textContent=job.quantity+' pcs · '+rupee(job.unitRate)+' / pc · '+distinct.size+' Sides';
   tabs.replaceChildren();sideActions.replaceChildren();
   const n=nextSide(routes);
   const addSide=button('+ Add Side',()=>openSideForm(n));
   addSide.disabled=n===null;addSide.dataset.addSide='';
   sideActions.append(addSide);
   if(!routes.length){
    content.textContent='இந்த Job-க்கு Side பதிவு இல்லை. + Add Side அழுத்தவும்.';
    return;
   }
   for(const r of routes){
    const b=button('Side '+r.number+' · '+r.machine,()=>{
     if(savingSheets)return;
     try{activeSheet?.assertVoice();}catch(e){saveStatus.textContent=e.message;return;}
     if(panel.querySelector('[data-unsaved="yes"]:not(.jf-profile)')&&!w.confirm('இந்தப் பகுதியில் சேமிக்காத மாற்றங்கள் உள்ளன. Side மாற்றலாமா?'))return;
     sideActions.querySelector('form')?.remove();
     selectSide(r);
    });
    b.dataset.route=r.number+'|'+r.machine;tabs.append(b);
   }
   selectSide(routes.find(r=>focus?.number===r.number&&focus?.machine===r.machine)??routes[0]);
  };
  function openSideForm(number){
   if(number===null||sideActions.querySelector('form'))return;
   if(panel.querySelector('[data-unsaved="yes"]')&&!w.confirm('Side Sheet-ல் சேமிக்காத மாற்றங்கள் உள்ளன. தொடரலாமா?'))return;
   const form=el('form','','jf-card jf-add-side-form');
   form.append(el('strong','Side '+number));
   const label=el('label','எந்த மெஷினில் ஓடியது?'), select=el('select');
   select.required=true;select.setAttribute('aria-label','Side '+number+' machine');
   select.append(new w.Option('Select Machine',''));
   for(const m of machines)if(!getRoutes().some(r=>r.number===number&&r.machine===m))select.append(new w.Option(m,m));
   label.append(select);form.append(label);
   const optionalCycle=labelled(form,'Cycle Time (min:sec) · optional',{max:6});
   optionalCycle.placeholder='2:40';
   form.dataset.unsaved='no';form.oninput=()=>{form.dataset.unsaved='yes';};
   const save=el('button','Save Side '+number);save.type='submit';
   const status=note();
   form.append(save,button('Cancel',()=>form.remove()),status);sideActions.append(form);
   select.focus();
   form.onsubmit=async e=>{
    e.preventDefault();if(save.disabled||!machines.includes(select.value))return;
    if(getRoutes().some(r=>r.number===number&&r.machine===select.value)){status.textContent='இந்த Side / Machine ஏற்கெனவே இருக்கு.';return;}
    save.disabled=true;const machine=select.value;status.textContent='Saving Side…';
    try{
     const saved=await api.add({kind:'TRIAL',title:SIDE_REGISTRATION,change:'Job File machine record only',machine,side:number,cycleAfter:optionalCycle.value},job,machines);
     if(sequence!==jobSequence||!root.isConnected)return;
     form.dataset.unsaved='no';
     if(saved?.id)records=[saved,...records];
     try{await refresh();}catch{
      if(!saved?.id){status.textContent='சேமிக்கப்பட்டது. Job File-ஐ மீண்டும் திறந்து பார்க்கவும்.';return;}
     }
     if(sequence!==jobSequence||!root.isConnected)return;
     renderDocs();format({number,machine});renderFinal();messages.textContent='Side '+number+' · '+machine+' saved.';
    }catch(err){status.textContent='Not saved: '+err.message;save.disabled=false;}
   };
  }
  async function download(fn,status){
   try{await fn();}catch(e){status.textContent=e.message;}
  }
  function selectSide(r){
   const stamp=++renderN, base={side:r.number,machine:r.machine};
   const rows=sideRows(records,r), scope=r.number+'|'+r.machine, seed=drafts.get(scope)?.data||latestProfile(rows);
   for(const b of tabs.children)b.setAttribute('aria-pressed',String(b.dataset.route===r.number+'|'+r.machine));
   content.replaceChildren(el('h3','Side '+r.number+' · '+r.machine),el('p','Cycle '+cycle(r.cycleMinutes)+' / pc · '+rupee(r.customerRate)+' / pc'));
   sideDrawing=el('div','','jf-side-drawing');selectedDrawingSide=r.number;
   content.append(sideDrawing);mountDrawing();
   if(machines.some(m=>!getRoutes().some(x=>x.number===r.number&&x.machine===m)))
     content.append(button('+ Machine for Side '+r.number,()=>openSideForm(r.number)));
   const requiresDrawing=()=>{if(!docs.some(x=>x.kind==='drawing'))throw Error('முதலில் Drawing சேமிக்கவும்.');};
   if(!docs.some(x=>x.kind==='drawing'))content.append(el('p','முதலில் மேலே உள்ள Drawing-ஐ சேமிக்கவும்.','jf-note'));
   const photoMount=el('div','','jf-photo-grid'), photoDrafts=new Map();
   function renderPhotos(){
    if(stamp!==renderN||sequence!==jobSequence)return;
    photoMount.replaceChildren();
    const curr=sideRows(records,r), profile=latestProfile(curr);
    for(const [tag,kind,label] of PHOTOS){
     const box=el('div','','jf-card'), related=curr.filter(x=>x.title===photoTitle(tag)&&x.fileName), machineScreen=tag==='MachineScreen';
     const msg=note();
     const camera=fileInput({accept:'image/*',capture:true}),pick=fileInput({accept:'image/*'});
     const cam=button('Camera',()=>camera.click()), file=button('Gallery',()=>pick.click());
     const naming=detail('படத்தின் பெயர் (Optional)');
     cam.setAttribute('aria-label',label+' Camera');file.setAttribute('aria-label',label+' Gallery');
     const caption=labelled(naming,'பெயர்',{max:120,value:photoDrafts.get(tag)??suggestedCaption(tag,profile,job)});
     caption.oninput=()=>photoDrafts.set(tag,caption.value);
     caption.placeholder=tag==='Insert'?'உதா: DESKAR · CNMG 0.8':tag==='Holder'?'உதா: SER1616':'பெயர் / எண்';
     let pending=null;
     let screenText=null;
     const commit=button('Save Photo',()=>{if(pending)savePhoto(pending);});commit.hidden=true;
     if(machineScreen){
      const screenLabel=el('label','OCR வாசித்த Screen / Alarm / Program text');
      screenText=el('textarea');screenText.maxLength=800;screenText.rows=6;
      screenText.placeholder='OCR முடிந்ததும் இங்கே வரும். படத்துடன் ஒப்பிட்டு திருத்தி உறுதி செய்யவும்.';
      screenText.setAttribute('aria-label','Machine screen OCR text');
      screenText.oninput=()=>{box.dataset.unsaved='yes';commit.hidden=false;};
      screenLabel.append(screenText);box.append(screenLabel);
     }
     async function savePhoto(chosen){
      cam.disabled=file.disabled=commit.disabled=caption.disabled=true;if(screenText)screenText.disabled=true;
      try{
       const name=captionText(caption.value.trim()||label);
       if(machineScreen&&!screenText.value.trim())throw Error('OCR text-ஐ படத்துடன் ஒப்பிட்டு உறுதி செய்யவும்.');
       msg.textContent='Uploading…';
       await api.add({...base,kind,title:photoTitle(tag),change:name,reason:machineScreen?screenText.value.trim():''},job,machines,chosen);
       pending=null;photoDrafts.delete(tag);box.dataset.unsaved='no';commit.hidden=true;msg.textContent='Saved.';
       try{await refresh();renderPhotos();}
       catch{msg.textContent='Photo saved. மீண்டும் Job File திறந்தால் படம் தெரியும்.';}
      }catch(e){msg.textContent='Not saved: '+e.message;}
      finally{cam.disabled=file.disabled=commit.disabled=caption.disabled=false;if(screenText)screenText.disabled=false;}
     }
     const chosen=async ev=>{
      const input=ev.currentTarget;if(!input.files?.[0])return;
      pending=input.files[0];box.dataset.unsaved='yes';input.value='';
      commit.hidden=false;
      if(!machineScreen){savePhoto(pending);return;}
      cam.disabled=file.disabled=commit.disabled=true;msg.textContent='Machine screen எழுத்தைப் படிக்கிறது…';
      try{
       screenText.value=await readMachineScreenPhoto(pending,stage=>{msg.textContent=stage;});
       msg.textContent='OCR முடிந்தது. படத்துடன் ஒப்பிட்டு திருத்தி “Save Photo” அழுத்தவும்.';
      }catch(e){screenText.value='';msg.textContent=e.message+' Manual-ஆக text எழுதி Save Photo அழுத்தலாம்.';}
      finally{cam.disabled=file.disabled=commit.disabled=false;}
     };
     camera.onchange=pick.onchange=chosen;
     box.prepend(el('strong',label));
     const actions=el('div','','jf-photo-actions');actions.append(cam,file);
     box.append(actions,camera,pick,commit,msg);
     const targeted=el('div','','jf-photo-thumbs');
     for(const photo of related.slice(0,1))targeted.append(photoTile(photo,curr,label,msg));
     box.append(targeted,naming);
     if(related.length>1){
      const all=detail('More photos · '+(related.length-1));
      all.ontoggle=()=>{if(!all.open||all.dataset.loaded)return;all.dataset.loaded='yes';
       const more=el('div','','jf-photo-thumbs');
       for(const photo of related.slice(1))more.append(photoTile(photo,curr,label,msg));
       all.append(more);
      };
      box.append(all);
     }
     photoMount.append(box);
    }
   }
   function photoTile(row,rows,label,msg,{rename=true}={}){
    const caption=captionOf(row,rows);
    const fig=el('figure','','jf-photo-tile');
    const enlarge=button('',()=>viewPhoto({row,caption,label},enlarge));enlarge.className='jf-photo-thumb-button';
    enlarge.setAttribute('aria-label','பெரிதாகப் பார்: '+caption);
    const img=el('img');img.alt=caption;img.decoding='async';
    const viewError=()=>{fig.dataset.imageError='yes';enlarge.append(el('span','View photo'));};
    const down=button('Download',()=>download(()=>api.download(row),msg));
    down.className='jf-download-photo';
    enlarge.append(img);fig.append(enlarge,el('figcaption',caption),down);
    if(row.reason&&row.title===photoTitle('MachineScreen')){
     const read=detail('OCR · Screen text');read.append(el('pre',row.reason));fig.append(read);
    }
    async function thumb(){
     try{
      const url=await api.preview(row);
      if(!fig.isConnected){URL.revokeObjectURL(url);return;}
      img.onload=()=>URL.revokeObjectURL(url);
      img.onerror=()=>{URL.revokeObjectURL(url);viewError();};
      img.src=url;
     }catch{viewError();}
    }
    if(w.IntersectionObserver){
      const observer=new w.IntersectionObserver(items=>{if(items.some(x=>x.isIntersecting)){observer.disconnect();thumb();}},{rootMargin:'120px'});
      observer.observe(fig);
    }else Promise.resolve().then(thumb);
    if(rename&&row.id){
     const edit=detail('பெயர் மாற்று');const input=labelled(edit,'படத்தின் பெயர்',{max:120,value:caption});const st=note();
     const save=button('Save name',async()=>{
      if(save.disabled)return;save.disabled=true;
      try{
       await api.add({...base,kind:'TRIAL',title:CAPTION_RECORD,change:captionRecord(row.id,input.value)},job,machines);
       await refresh();renderPhotos();
      }catch(e){st.textContent='Not saved: '+e.message;save.disabled=false;}
     });
     edit.append(save,st);fig.append(edit);
    }
    return fig;
   }
   const photoBlock=detail('03  Side Photos',true);photoBlock.append(photoMount);
   renderPhotos();
   const programs=detail('04  Original CNC Program',true),programList=el('div');
   function renderPrograms(){
    if(stamp!==renderN||sequence!==jobSequence)return;
    const versions=sideRows(records,r).filter(x=>x.kind==='PROGRAM');
    programList.replaceChildren();
    const seen=new Set();
    for(const v of versions){
     const x=el('div','','jf-program'),latest=v.verified&&!seen.has(v.programNo);
     if(v.verified)seen.add(v.programNo);
     const status=note(v.verified?(latest?'Verified':'Earlier verified revision'):'Draft · use செய்ய வேண்டாம்');
     x.append(el('strong',v.programNo+' · Rev '+v.revision),el('span',v.fileName||'Company link'),status);
     if(v.fileName)x.append(button('Download original',()=>download(()=>api.download(v),status)));
     attachLink(v,x);programList.append(x);
    }
   }
   const programForm=el('form','','jf-grid'),pn=labelled(programForm,'Program Number',{max:60,required:true}),rev=labelled(programForm,'Revision',{max:80,required:true});
   const qc=labelled(programForm,'First-piece / QC reference',{max:420});
   const verify=labelled(programForm,'Verified for this Side / Machine',{type:'checkbox'});
   const progPick=labelled(programForm,'Original file (≤256 KB)',{type:'file',required:true});
   const pSave=el('button','Save Original Program');pSave.type='submit';
   const pmsg=note();
   programForm.append(pSave,pmsg);
   programForm.addEventListener('input',()=>{programForm.dataset.unsaved='yes';});
   programForm.addEventListener('change',()=>{programForm.dataset.unsaved='yes';});
   programForm.onsubmit=async e=>{
    e.preventDefault();if(pSave.disabled)return;pSave.disabled=true;
    try{
     requiresDrawing();
     if(pn.value!==pn.value.trim())throw Error('Program Number-ல் ஆரம்பம் அல்லது கடைசி space வேண்டாம்.');
     await api.add({...base,kind:'PROGRAM',title:'Original CNC Program',programNo:pn.value,revision:rev.value,quality:qc.value,verified:verify.checked?'on':'',change:'Original Program File'},job,machines,progPick.files?.[0]);
     programForm.reset();programForm.dataset.unsaved='no';pmsg.textContent='Original Program saved. File name and contents are unchanged.';await refresh();renderPrograms();
    }catch(e){pmsg.textContent='Not saved: '+e.message;}finally{pSave.disabled=false;}
   };
   const programAdd=detail('Add Program revision');programAdd.append(programForm);
   programs.append(programList,programAdd);renderPrograms();
   const summary=detail('05  Tools · Gauge · Insert Trial · Voice',true);
   const sideRead=el('div','','jf-side-read');
   function renderRead(){
    const profile=latestProfile(sideRows(records,r));sideRead.replaceChildren();
    if(profile.gauge||profile.jaw||profile.fixture)sideRead.append(el('p',[profile.gauge?'Gauge '+profile.gauge:'',profile.jaw?'Jaw '+profile.jaw:'',profile.fixture?'Fixture '+profile.fixture:''].filter(Boolean).join(' · ')));
    for(const row of profile.tools||[])sideRead.append(el('p',row.filter(Boolean).join(' · ')));
    if(profile.programRef)sideRead.append(el('p','Program reference: '+profile.programRef+(profile.programRev?' · Rev '+profile.programRev:'')));
    if(profile.preferred)sideRead.append(el('p','Trial தேர்வு: '+profile.preferred+' · '+profile.evidence));
    if(profile.problem)sideRead.append(el('p','பிரச்சனை: '+profile.problem));
    if(profile.solution)sideRead.append(el('p','தீர்வு: '+profile.solution));
    if(!sideRead.children.length)sideRead.append(el('p','—'));
   }
   renderRead();summary.append(sideRead);
   const olderTrials=rows.filter(x=>readSideProfile(x)).slice(1);
   if(olderTrials.length){
    const past=detail('Earlier Side notes');
    for(const row of olderTrials){
     const q=readSideProfile(row);
     past.append(el('p',[dateText(row.createdAt),q.preferred,q.evidence,q.problem,q.solution].filter(Boolean).join(' · ')));
    }
    summary.append(past);
   }
   const edit=detail('Edit Side Details',drafts.has(scope)), tf=el('form','','jf-profile'), grid=el('div','','jf-grid');
   const field={};for(const [key,label,max] of [['programRef','Program Number (reference)',60],['programRev','Program Revision',40],['receivedDate','Material received date',10],['gauge','Gauge ID / Size',72],['jaw','Jaw ID',60],['fixture','Fixture ID',60],['preferred','Trial selected Insert / Brand',90],['evidence','Trial evidence (pcs / edge, finish)',160]])
    field[key]=labelled(grid,label,{type:key==='receivedDate'?'date':'text',max,value:seed[key]});
   tf.append(grid,el('strong','Tool / Holder / Insert'));
   const tc=el('div','','jf-tool-rows'), toolInputs=[];
   function addTool(row=[]){
    if(toolInputs.length>=8)return;
    const group=el('div','','jf-grid jf-tool-row');
    toolInputs.push(toolLabels.map((v,i)=>labelled(group,v,{max:toolMax[i],value:row[i]})));
    tc.append(group);
   }
   for(const row of seed.tools||[])addTool(row);
   if(!toolInputs.length)addTool();
   const add=button('+ Tool',()=>addTool());tf.append(tc,add);
   field.problem=labelled(tf,'செய்முறை / பயன்படுத்திய Tools / குறிப்பு',{tag:'textarea',max:700,value:seed.problem});
   addTamilMic(field.problem,{consentKey:uid,getScope:()=>sequence+'|'+r.machine+'|'+r.number,localOnly:true,jobFile:true});
   const mic=field.problem.closest('label')?.nextElementSibling;
   summary.append(button('🎙 செய்முறை / மைக்',()=>{edit.open=true;if(mic?.matches('details'))mic.open=true;field.problem.scrollIntoView?.({block:'nearest'});}));
   const transferMsg=note();
   tf.append(button('உரையிலிருந்து Tool பெயர் சேர்',()=>{
    try{assertConfirmedVoiceScope(field.problem);}
    catch(e){transferMsg.textContent=e.message;return;}
    const src=field.problem.value;
    const selection=src.slice(field.problem.selectionStart??0,field.problem.selectionEnd??0).trim();
    const names=(selection?[selection]:src.split(/\n/u).map(line=>/^\s*(?:tools?|டூல்)\s*[:：]\s*(.+)$/iu.exec(line)?.[1]?.trim()).filter(Boolean));
    if(!names.length){transferMsg.textContent='குறிப்பில் Tool பெயரைத் தேர்வு செய்யுங்கள், அல்லது “Tool: Boring bar” என ஒரு வரி எழுதுங்கள்.';return;}
    if(names.some(x=>x.length>toolMax[1])){transferMsg.textContent='Tool பெயரை மட்டும் தேர்வு செய்யுங்கள் (45 எழுத்துகள் வரை).';return;}
    let count=0;
    for(const name of [...new Set(names)]){
     if(toolInputs.some(row=>row[1].value.trim()===name))continue;
     let target=toolInputs.find(row=>!row.some(x=>x.value.trim()));
     if(!target&&toolInputs.length<8){addTool();target=toolInputs.at(-1);}
     if(!target)break;
     target[1].value=name;target[1].dispatchEvent(new w.Event('input',{bubbles:true}));count++;
    }
    transferMsg.textContent=count?'Tool பட்டியலில் சேர்த்தோம். சரிபார்த்து Save Job File அழுத்தவும்.':'புதிய Tool சேர்க்கவில்லை. ஏற்கெனவே உள்ளது அல்லது 8 வரிகளும் நிரம்பியுள்ளன.';
   }),transferMsg);
   field.solution=labelled(tf,'செய்த தீர்வு / அடுத்த முறை',{tag:'textarea',max:260,value:seed.solution});
   edit.append(tf);summary.append(edit);
   activeSheet={assertVoice:()=>assertConfirmedVoiceScope(field.problem),voicePending:()=>{
    try{assertConfirmedVoiceScope(field.problem);return false;}catch{return true;}
   },update:()=>{
    tf.dataset.unsaved=drafts.has(scope)?'yes':'no';renderRead();
   }};
   tf.dataset.unsaved=drafts.has(scope)?'yes':'no';
   tf.addEventListener('input',e=>{
    if(!Object.values(field).includes(e.target)&&!toolInputs.some(row=>row.includes(e.target)))return;
    const data=Object.fromEntries(Object.entries(field).map(([k,input])=>[k,input.value]));
    data.tools=toolInputs.map(inputs=>inputs.map(inp=>inp.value));
    drafts.set(scope,{...base,data});tf.dataset.unsaved='yes';saveStatus.textContent='சேமிக்காத Job File மாற்றங்கள் உள்ளன.';
   });
   tf.onsubmit=e=>{e.preventDefault();void saveAllSheets();};
   const older=rows.filter(x=>x.kind!=='PROGRAM'&&x.title!==PROFILE&&x.title!==SIDE_REGISTRATION&&!isCaption(x)&&!isFinalRecord(x)&&!PHOTOS.some(([tag])=>x.title===photoTitle(tag)));
   const legacy=detail('Earlier archive entries');
   for(const v of older){
    const card=el('div','','jf-card');card.append(el('strong',v.title),el('p',v.change));if(v.reason)card.append(el('p',v.reason));
    if(v.fileName)card.append(isPhoto(v)?photoTile(v,rows,v.title,messages,{rename:false}):button('Download '+v.fileName,()=>download(()=>api.download(v),messages)));
    attachLink(v,card);legacy.append(card);
   }
   content.append(photoBlock,programs,summary);if(older.length)content.append(legacy);
  }
  try{
   [docs,records]=await Promise.all([documents.list(job.id,{includeSidePhotos:true}),api.list(job.id)]);
   if(sequence!==jobSequence||!root.isConnected)return;
   messages.textContent='';
   renderDocs();format();
   renderFinal=mountFinalJob({host:finalHost,job,records:()=>records,routes:getRoutes,api,machines,refresh,viewPhoto,
      active:()=>sequence===jobSequence&&root.isConnected});
   finalSave.disabled=pdf.disabled=pbtn.disabled=zbtn.disabled=false;
   if(focusPrint){pbtn.focus({preventScroll:true});pbtn.scrollIntoView?.({block:'nearest'});}
  }catch(e){if(sequence===jobSequence)messages.textContent='Job File could not load: '+e.message;}
 }

 async function exportJob(job,docs,records,routes,control,status){
  control.disabled=true;status.textContent='Packing original files…';
  try{
   const entries=[],manifest={job:job.jobName,company:job.companyName,po:job.poNumber,drawing:job.drawingNo,
    drawingRevision:job.revision,quantity:job.quantity,unitRate:job.unitRate,sides:[]};
   for(const k of ['drawing','po']){
    const row=primaryDocument(docs,k);
    const folder=k==='drawing'?'Drawing':'PO';
    if(row)entries.push({name:folder+'/'+row.name,bytes:await documents.read(job.id,row)});
    for(const side of (k==='drawing'?Array.from({length:10},(_,i)=>i+1):[1,2]))
     for(const [i,x] of docPhotos(docs,k,side).filter(x=>x!==row&&isJobDocPhotoCopy(x)||documentPhotoSide(x)>1).entries())
      entries.push({name:folder+'/Side '+side+' photos/'+(i+1)+'/'+x.name,bytes:await documents.read(job.id,x)});
   }
   const gr=gaugeJobRegister(job,state.model);
   manifest.gauge={related:gr.related,needed:gr.needed.map(({matches,...r})=>({...r,matches:matches.map(g=>({serial:g.serial,gaugeNumber:g.gaugeNumber,availability:g.availability}))})),
    movements:gr.events.map(r=>({id:r.id,date:r.date,reference:r.reference,direction:r.direction,items:r.jobItems}))};
   for(const r of routes){
    const prefix='Side-'+r.number+'-'+r.machine;
    const rows=sideRows(records,r),profile=latestProfile(rows);const programs=[];
    for(const row of rows.filter(x=>x.kind==='PROGRAM'&&x.verified)){
     if(programs.some(p=>p.number===row.programNo))continue;
     let path='',link='';
     if(row.fileName){
      const f=await api.file(row);
      path=prefix+'/Program/'+String(programs.length+1)+'/'+f.name;
      entries.push({name:path,bytes:f.bytes});
     }else{try{link=mediaLink(row.link);}catch{}}
     programs.push({number:row.programNo,revision:row.revision,path,link});
    }
    const photos=[];
    for(const {tag,label,row,caption,ocrText} of namedPhotos(rows)){
     const f=await api.file(row);
     const path=prefix+'/Photos/'+tag+'/'+String(photos.length+1)+'/'+f.name;
     entries.push({name:path,bytes:f.bytes});photos.push({label,caption,path,...(ocrText?{ocrText}:{})});
    }
    manifest.sides.push({side:r.number,machine:r.machine,cycle:cycle(r.cycleMinutes),sideRate:r.customerRate,profile,programs,photos});
   }
   manifest.final=[];
   for(const item of finalJobDetails(job,records)){
    if(!item.photo&&item.text==null)continue;
    const photos=[];
    for(const [i,row] of item.photos.entries()){
     const f=await api.file(row),path='Final/'+item.key+'/'+(i+1)+'/'+f.name;
     entries.push({name:path,bytes:f.bytes});photos.push(path);
    }
    manifest.final.push({label:item.label,text:item.text,photos});
   }
   const txt=new TextEncoder();
   entries.push({name:'Job File.json',bytes:txt.encode(JSON.stringify(manifest,null,2))});
   entries.push({name:'READ FIRST.txt',bytes:txt.encode('This archive is not a CNC program. Extract it first. Use only the approved original file for the correct Side, machine and revision. Do not rename it or add an extension. Earlier revisions are retained in the ERP; this export contains the latest verified revision per program number. Restricted links still require company sign-in.')});
   const zip=jobZip(entries), url=URL.createObjectURL(zip),a=el('a');
   a.href=url;a.download='Job-File-'+String(job.poNumber||job.id).replace(/[^a-zA-Z0-9_-]/g,'-')+'.zip';
   d.body.append(a);a.click();a.remove();w.setTimeout(()=>URL.revokeObjectURL(url),20000);
   status.textContent='Job File ZIP ready.';
  }catch(e){status.textContent='ZIP not saved: '+e.message;}finally{control.disabled=false;}
 }
 async function printJob(job,docs,records,routes,control,status,mode='print'){
  control.disabled=true;status.textContent=mode==='pdf'?'PDF தயாராகிறது…':'Print தயாராகிறது…';
  const doc=el('div','','jf-print');
  const urls=[];
  try{
   doc.append(el('h1','Job File · '+job.jobName),el('p',[job.companyName,'PO '+job.poNumber,'Drawing '+job.drawingNo,job.revision?'Rev '+job.revision:'',job.quantity+' pcs',rupee(job.unitRate)+'/pc'].join(' · ')));
   for(const k of ['drawing','po']){
    const row=primaryDocument(docs,k);if(row)doc.append(el('p',(k==='drawing'?'Drawing: ':'PO: ')+row.name));
   }
   const docPhotoGrid=el('div','','jf-print-photos'),drawingPrint=new Map();
   for(const [kind,label] of [['drawing','Drawing'],['po','PO']])for(const side of (kind==='drawing'?Array.from({length:10},(_,i)=>i+1):[1,2])){
    const selected=docPhotos(docs,kind,side)[0];if(!selected)continue;
    const figure=el('figure'),caption=label+' · Side '+side;
    try{
     const bytes=await documents.read(job.id,selected), img=el('img');
     const url=w.URL.createObjectURL(new w.Blob([bytes],{type:documentImages[selected.type]}));urls.push(url);
     img.alt=caption;img.src=url;figure.append(img);if(img.decode)await img.decode();
    }catch{figure.append(el('small','Photo unavailable'));}
    figure.append(el('figcaption',caption));
    if(mode==='pdf'&&kind==='drawing'&&routes.some(x=>x.number===side))drawingPrint.set(side,figure);
    else docPhotoGrid.append(figure);
   }
   if(docPhotoGrid.childElementCount)doc.append(docPhotoGrid);
   const gaugeReg=gaugeJobRegister(job,state.model);
   if(gaugeReg.needed.length||gaugeReg.related.length||gaugeReg.events.length)doc.append(printableGaugeJob(d,job,gaugeReg));
   for(const r of routes){
    const section=el('section');const rows=sideRows(records,r),profile=latestProfile(rows);
    section.append(el('h2','Side '+r.number+' · '+r.machine),el('p','Cycle '+cycle(r.cycleMinutes)+' / pc · '+rupee(r.customerRate)+' / pc'));
    for(const [key,lab] of [['receivedDate','Material received'],['gauge','Gauge'],['jaw','Jaw'],['fixture','Fixture'],['programRef','Program reference'],['programRev','Program reference revision'],['preferred','Trial selected'],['evidence','Evidence'],['problem','செய்முறை / குறிப்பு'],['solution','Solution']])
     if(profile[key])section.append(el('p',lab+': '+profile[key]));
    for(const row of profile.tools||[])section.append(el('p','Tool: '+row.filter(Boolean).join(' · ')));
    const seen=new Set();
    for(const v of rows.filter(p=>p.kind==='PROGRAM'&&p.verified&&!seen.has(p.programNo))){if(seen.has(v.programNo))continue;seen.add(v.programNo);section.append(el('p','Verified Program: '+v.programNo+' · Rev '+v.revision+' · '+(v.fileName||'Company link')));}
    const grid=el('div','','jf-print-photos');
    if(drawingPrint.has(r.number)){grid.append(drawingPrint.get(r.number));drawingPrint.delete(r.number);}
    section.append(grid);doc.append(section);
    for(const {row,label,caption,ocrText} of namedPhotos(rows)){
     const figure=el('figure');grid.append(figure);
     try{
      const url=await api.preview(row);urls.push(url);const img=el('img');img.alt=caption;img.src=url;figure.append(img);
      if(img.decode)await img.decode();
     }catch{figure.append(el('small','Photo unavailable'));}
     figure.append(el('figcaption',label+' · '+caption));
     if(ocrText)figure.append(el('pre',ocrText));
    }
   }
   const finals=finalJobDetails(job,records).filter(item=>item.photo||item.text!=null);
   if(finals.length){
    const section=el('section');section.append(el('h2','Final · Punch / Packing'));
    for(const item of finals){
     const block=el('article','','jf-print-final');
     block.append(el('h3',item.label));
     if(item.photo){
      try{
       const url=await api.preview(item.photo);urls.push(url);const img=el('img');img.alt=item.label;img.src=url;block.append(img);
       if(img.decode)await img.decode();
      }catch{block.append(el('small','Photo unavailable'));}
     }
     if(item.text!=null)block.append(el('pre',item.text));
     section.append(block);
    }
    doc.append(section);
   }
   if(mode==='pdf'){
    try{await downloadJobPdf(doc,job);status.textContent='PDF பதிவிறக்கம் தொடங்கியது.';}
    finally{urls.forEach(url=>w.URL.revokeObjectURL(url));}
    return;
   }
   d.body.append(doc);
   const clean=()=>{doc.remove();urls.forEach(url=>URL.revokeObjectURL(url));};
   w.addEventListener('afterprint',clean,{once:true});
   w.setTimeout(clean,90000);
   w.print();status.textContent='';
  }catch(e){status.textContent=(mode==='pdf'?'PDF: ':'Print: ')+e.message;doc.remove();urls.forEach(url=>URL.revokeObjectURL(url));}
  finally{control.disabled=false;}
 }
}
