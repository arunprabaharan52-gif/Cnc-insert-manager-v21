import {prepareGalleryImage,isGalleryImage} from './job-photo-input.mjs';
const k=/^[a-zA-Z0-9_-]{1,180}$/;
export const kinds=['PROGRAM','JAWS','SETUP','FINAL','DRAWING','VIDEO','TRIAL'];
export const normalized=value=>String(value??'').normalize('NFKC').toUpperCase().replace(/[^\p{L}\p{N}\p{M}]/gu,'');
export function matchesHistory(query,...values){
  const tokens=String(query??'').trim().split(/\s+/).map(normalized).filter(Boolean);
  const entries=values.map(normalized);
  return tokens.every(token=>entries.some(value=>value.includes(token)));
}
function str(value,max,required=false){
  const s=String(value??'').trim();if(s.length>max||(required&&!s))throw new Error('Check the required fields and text length.');return s;
}
export function mediaLink(value){
  if(!value)return '';
  let u;try{u=new URL(value);}catch{throw new Error('Enter a valid HTTPS file link.');}
  if(u.protocol!=='https:'||u.username||u.password||!(u.hostname==='drive.google.com'||u.hostname.endsWith('.sharepoint.com')))throw new Error('Use a restricted Google Drive or SharePoint file link.');
  return u.href;
}
const limits={PROGRAM:262144,PHOTO:393216,DRAWING:393216};
export function validateUpload(kind,file){
  if(!file||!file.size)return null;
  const name=String(file.name??'');
  if(!name.trim()||name.length>150||name==='.'||name==='..')throw new Error('Invalid original file name.');
  if(/[\/\\\x00-\x1f]/.test(name))throw new Error('Invalid file name.');
  const ext=name.toLowerCase().split('.').pop();
  const image=['jpg','jpeg','png','webp'].includes(ext), program=!name.includes('.')||['nc','cnc','tap','txt','min','mpf','spf','eia','pgm','pim','iso','gcode','cn','prg'].includes(ext);
  const group=kind==='PROGRAM'&&program?'PROGRAM':['JAWS','SETUP','FINAL'].includes(kind)&&image?'PHOTO':kind==='DRAWING'&&(image||ext==='pdf')?'DRAWING':'';
  if(!group)throw new Error('Select a CNC export, JPG/PNG/WebP, or drawing PDF in the matching category.');
  if(file.size>limits[group])throw new Error(group==='PROGRAM'?'Program must be 256 KB or smaller. Use a restricted link for larger files.':'File must be 384 KB or smaller. Compress the image or use a restricted link.');
  return {name,group};
}
export async function resizePhoto(kind,file){
  if(!file||!['JAWS','SETUP','FINAL'].includes(kind)||!isGalleryImage(file))return file;
  return prepareGalleryImage(file,{maxBytes:limits.PHOTO});
}
async function upload(file,info){
  if(!info)return null;
  const bytes=new Uint8Array(await file.arrayBuffer());
  let binary='';for(let i=0;i<bytes.length;i+=8192)binary+=String.fromCharCode(...bytes.subarray(i,i+8192));
  return {name:info.name,bytes:btoa(binary),group:info.group};
}
export function cycleSeconds(value){
  const s=String(value??'').trim();if(!s)return 0;
  if(!/^\d{1,3}:[0-5]\d$/.test(s))throw new Error('Use min:sec for cycle time, for example 3:30.');
  const [m,t]=s.split(':').map(Number);if(!(m||t))throw new Error('Enter a positive cycle time.');
  return m*60+t;
}
export function prepareArchive(raw,job,machines,uid,now,info){
  if(!job||!k.test(job.id))throw new Error('Select a saved PO / Job.');
  const kind=String(raw.kind),machine=String(raw.machine),side=Number(raw.side);
  if(!kinds.includes(kind)||!machines.includes(machine)||!Number.isInteger(side)||side<1||side>10)throw new Error('Select the category, machine and operation.');
  const link=mediaLink(str(raw.link,1500));
  if(link&&info)throw new Error('Choose either a local file or a restricted link.');
  if(link&&raw.restricted!=='on')throw new Error('Confirm that the link is restricted to authorized company accounts.');
  if(!link&&!info&&kind!=='TRIAL')throw new Error('Choose a file or enter a restricted link.');
  if(kind==='VIDEO'&&!link)throw new Error('Video needs a restricted company file link.');
  const base={
    jobId:job.id,kind,machine,side,revision:str(raw.revision,80,kind==='PROGRAM'),
    programNo:str(raw.programNo,60,kind==='PROGRAM'), verified:kind==='PROGRAM'&&raw.verified==='on',title:str(raw.title,120,true),
    change:str(raw.change,1500,true),reason:str(raw.reason,800),trial:str(raw.trial,1200),quality:str(raw.quality,600),
    cycleBefore:cycleSeconds(raw.cycleBefore),cycleAfter:cycleSeconds(raw.cycleAfter),
    link,fileName:info?.name||'',uid,createdAt:now
  };
  if(base.verified&&!base.quality)throw new Error('Record first-piece / QC evidence before marking a program verified.');
  return base;
}
const digest=async bytes=>[...new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))].map(n=>n.toString(16).padStart(2,'0')).join('');
export function archiveActions(ctx){
  const root=ctx.root;
  return {
    async list(jobId){
      if(!k.test(jobId))throw new Error('Invalid job.');
      const val=(await root.child('jobArchive').orderByChild('jobId').equalTo(jobId).once('value')).val()||{};
      return Object.entries(val).map(([id,row])=>({...row,id})).sort((a,b)=>b.createdAt-a.createdAt||b.id.localeCompare(a.id));
    },
    async saveSideSheets(sheets,job,machines){
      const rows=[];const patch={};const scopes=new Set();
      for(const raw of sheets){
        const scope=raw.side+'|'+raw.machine;
        if(scopes.has(scope))throw Error('Duplicate Side / Machine.');
        scopes.add(scope);
        const row=prepareArchive({...raw,kind:'TRIAL',title:'JOB_FILE_SIDE_V1'},job,machines,ctx.uid,ctx.now,null);
        const id=root.child('jobArchive').push().key;
        patch['jobArchive/'+id]=row;rows.push({id,...row});
      }
      if(rows.length)await root.update(patch);
      return rows.reverse();
    },
    async add(raw,job,machines,file){
      file=await resizePhoto(raw.kind,file);
      const info=validateUpload(raw.kind,file);
      const row=prepareArchive(raw,job,machines,ctx.uid,ctx.now,info);
      if(row.kind==='PROGRAM'&&info){
        if(row.change.includes('\nSHA256:'))throw Error('Use normal setup notes; the file fingerprint is added automatically.');
        row.change=str(row.change+'\nSHA256:'+await digest(await file.arrayBuffer()),1500,true);
      }
      const id=root.child('jobArchive').push().key;
      const contents=await upload(file,info);
      const data={['jobArchive/'+id]:row};
      if(contents)data['jobArchiveFiles/'+id]=contents;
      await root.update(data);
      return {id,...row};
    },
    async file(row){
      if(!k.test(row.id))throw new Error('Invalid file.');
      const f=(await root.child('jobArchiveFiles').child(row.id).once('value')).val();
      if(!f||f.name!==row.fileName)throw new Error('Could not find the saved file.');
      const bytes=Uint8Array.from(atob(f.bytes),c=>c.charCodeAt(0));
      const checksum=/\nSHA256:([a-f0-9]{64})$/.exec(row.change||'')?.[1];
      if(row.kind==='PROGRAM'&&checksum&&await digest(bytes)!==checksum)throw Error('The original Program file did not pass the integrity check. Do not use this copy.');
      return {bytes,name:f.name};
    },
    async preview(row){
      const f=await this.file(row);
      const formats={jpg:'jpeg',jpeg:'jpeg',png:'png',webp:'webp'};
      const format=formats[f.name.toLowerCase().split('.').pop()];
      if(!format)throw new Error('This file is not a previewable image.');
      return URL.createObjectURL(new Blob([f.bytes],{type:'image/'+format}));
    },
    async download(row){
      const f=await this.file(row);
      const url=URL.createObjectURL(new Blob([f.bytes],{type:'application/octet-stream'}));
      const a=document.createElement('a');a.href=url;a.download=f.name;document.body.append(a);a.click();a.remove();
      setTimeout(()=>URL.revokeObjectURL(url),15000);
    }
  };
}
