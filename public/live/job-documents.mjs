export const JOB_DOCUMENT_MAX=2*1024*1024;
const MAX=JOB_DOCUMENT_MAX;
export const ACCEPT='.pdf,.jpg,.jpeg,.png,.webp';
export const KINDS=['po','drawing'];
const sidePrefix=side=>'jf'+side+'_';
export const documentPhotoSide=row=>Number(/^jf([234])_/.exec(String(row?.id??''))?.[1]||1);
export const isSideTwoDocument=row=>documentPhotoSide(row)===2;
const idPattern=/^[a-zA-Z0-9_-]{1,180}$/;
const extType={pdf:'pdf',jpg:'jpeg',jpeg:'jpeg',png:'png',webp:'webp'};
const signature=(b,t)=>({
  pdf:()=>String.fromCharCode(...b.subarray(0,5))==='%PDF-',
  jpeg:()=>b[0]===255&&b[1]===216&&b[2]===255,
  png:()=>[137,80,78,71,13,10,26,10].every((v,i)=>b[i]===v),
  webp:()=>String.fromCharCode(...b.subarray(0,4))==='RIFF'&&String.fromCharCode(...b.subarray(8,12))==='WEBP'
})[t]?.();
function fileInfo(file){
  const name=String(file?.name||'');
  const type=extType[name.split('.').at(-1)?.toLowerCase()];
  if(!name.trim()||name.length>150||/[\/\\\x00-\x1f]/.test(name)||!type)throw Error('Choose a PDF, JPG, PNG or WebP file.');
  if(!Number.isInteger(file.size)||file.size<5||file.size>MAX)throw Error('Choose a nonempty file up to 2 MB.');
  return {name,type};
}
export async function canAttachJobDoc(file){
  const {type}=fileInfo(file);
  return Boolean(signature(new Uint8Array(await file.slice(0,12).arrayBuffer()),type));
}
export async function encodeJobDoc(file){
  const {name,type}=fileInfo(file);
  const bytes=new Uint8Array(await file.arrayBuffer());
  if(bytes.length!==file.size||!signature(bytes,type))throw Error('File content does not match its PDF or image format.');
  let b64='';for(let i=0;i<bytes.length;i+=12288)b64+=btoa(String.fromCharCode(...bytes.subarray(i,i+12288)));
  return {name,type,size:bytes.length,bytes:b64};
}
function key(id){if(typeof id!=='string'||!idPattern.test(id))throw Error('Choose a valid saved PO / Job.');return id;}
function kind(value){if(!KINDS.includes(value))throw Error('Choose PO or Drawing.');return value;}
export async function documentPatch({root,uid,now},jobId,files={},{photoSide=1}={}){
  key(jobId);
  if(!(Number.isInteger(photoSide)&&photoSide>=1&&photoSide<=10)||(photoSide>2&&files.po))throw Error('Choose a valid photo operation.');
  const pairs=await Promise.all(KINDS.filter(k=>files[k]).map(async k=>{
    const {bytes,...file}=await encodeJobDoc(files[k]);
    if(photoSide>1&&file.type==='pdf')throw Error('Side photos accept images only.');
    const pushed=key(root.child('jobDocIndex').push().key);
    const base=[jobId,k,key((photoSide>1?sidePrefix(photoSide):'')+pushed)].join('/');
    return {[('jobDocIndex/'+base)]:{...file,uid,createdAt:now},[('jobDocBytes/'+base)]:bytes};
  }));
  return Object.assign({},...pairs);
}
export function jobDocumentActions(ctx){
  const {root}=ctx;
  return {
    async add(jobId,k,file,options){await root.update(await documentPatch(ctx,key(jobId),{[kind(k)]:file},options));},
    async list(jobId,{includeSidePhotos=false}={}){
      const lists=await Promise.all(KINDS.map(async k=>{
        const index=root.child('jobDocIndex/'+key(jobId)+'/'+k).orderByKey();
        // Separate bounded indexes keep each side available without paging the others.
        const parts=[index.endAt('jf2').limitToLast(10).once('value')];
        if(includeSidePhotos)for(const side of (k==='drawing'?[2,3,4]:[2])){
          const prefix=sidePrefix(side);
          parts.push(index.startAt(prefix).endAt(prefix+'\uf8ff').limitToLast(10).once('value'));
        }
        const v=Object.assign({},...(await Promise.all(parts)).map(s=>s.val()));
        return Object.entries(v).sort(([a,x],[b,y])=>y.createdAt-x.createdAt||(a<b?1:a===b?0:-1)).map(([id,m])=>({...m,id,kind:k}));
      }));
      return lists.flat();
    },
    async read(jobId,row){
      const payload=(await root.child('jobDocBytes/'+key(jobId)+'/'+kind(row.kind)+'/'+key(row.id)).once('value')).val();
      if(typeof payload!=='string')throw Error('File was not found.');
      const bytes=Uint8Array.from(atob(payload),c=>c.charCodeAt(0));
      if(bytes.length!==row.size||!signature(bytes,row.type))throw Error('Saved file is invalid.');
      return bytes;
    },
    async download(jobId,row){
      const bytes=await this.read(jobId,row);
      const url=URL.createObjectURL(new Blob([bytes],{type:'application/octet-stream'}));
      const a=document.createElement('a');a.href=url;a.download=row.name;document.body.append(a);a.click();a.remove();
      setTimeout(()=>URL.revokeObjectURL(url),15000);
    }
  };
}
