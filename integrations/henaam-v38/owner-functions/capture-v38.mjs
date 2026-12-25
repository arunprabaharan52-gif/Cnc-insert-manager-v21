import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';

const root=path.dirname(fileURLToPath(import.meta.url));
const dest=path.join(root,'v38-vendor');
const manifest=path.join(root,'v38-vendor.sha256.json');
const origin='https://sru-erp-v38.web.app';
const curl=promisify(execFile);
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
const capture=process.argv.includes('--capture');
const expected=capture?null:JSON.parse(await readFile(manifest,'utf8'));
const files=new Map();
let pending=['dashboard-data.mjs','dashboard-job-glance.mjs','spark-compatible-core.js'];
await mkdir(dest,{recursive:true});
while(pending.length){
  const current=[...new Set(pending)].filter(name=>!files.has(name));
  pending=[];
  const bytes=await Promise.all(current.map(async name=>{
    if(!/^[a-z0-9.-]+\.(mjs|js)$/.test(name))throw Error('Unexpected V38 dependency: '+name);
    const response=await curl('curl',['--fail','--silent','--show-error','--max-time','25',origin+'/live/'+name],{encoding:'buffer',maxBuffer:2_000_000});
    const fingerprint=hash(response.stdout);
    if(expected&&expected[name]!==fingerprint)throw Error('V38 source changed: '+name+'; review before publishing.');
    return [name,response.stdout,fingerprint];
  }));
  for(const [name,source,fingerprint] of bytes){
    files.set(name,fingerprint);
    await writeFile(path.join(dest,name),source);
    for(const specifier of source.toString('utf8').matchAll(/(?:from\s*|import\s*)['"]\.\/([^'"?]+)(?:\?[^'"]*)?['"]/g))
      pending.push(specifier[1]);
  }
}
if(expected&&Object.keys(expected).length!==files.size)throw Error('V38 dependency list changed.');
if(capture)await writeFile(manifest,JSON.stringify(Object.fromEntries([...files].sort()),null,2)+'\n');
console.log('Verified '+files.size+' SRU V38 dashboard source files.');
