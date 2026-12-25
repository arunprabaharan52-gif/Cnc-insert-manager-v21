import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import path from 'node:path';
import {pathToFileURL} from 'node:url';

const checkout = process.argv[2];
if (!checkout) throw Error('Usage: node verify.mjs /path/to/patched-v38-checkout');
const live = path.resolve(checkout,'public/live');
const load = name => import(pathToFileURL(path.join(live,name)).href);
const {answerERP,assistantSpeech,mountERPAssistant} = await load('erp-assistant.mjs');
const {isOfficeWake} = await load('erp-office-answers.mjs');

const today = '2026-12-25';
const job = {machine:'CNC-2',name:'Test Job',target:150,actual:134,good:132,rejected:2};
const report = {date:today,name:'Fixture operator',shift:'A',jobs:[job]};
const insert = {name:'Test Insert',sku:'CNMG-TEST',remaining:39,unitRate:209,
  history:[{status:'OPEN',machine:'CNC-2',parts:[
    {edge:1,state:'Completed',total:130,start:200,end:330},
    {edge:2,state:'Running',total:null,start:330,end:null},
    {edge:3,state:'Unused',total:null,start:null,end:null}
  ]},{status:'CLOSED',machine:'CNC-2',parts:[{edge:1,state:'Completed',total:999}]},
  {status:'OPEN',machine:'CNC-3',parts:[{edge:1,state:'Running',total:null}]}]};
const model = {assistantApproved:[report,{...report,shift:'B',jobs:[{...job,good:80}]},
  {...report,pending:true,jobs:[{...job,good:999}]}],finalDashboard:{inserts:[insert]}};
const ask = question => answerERP(question,model,{today});

assert.equal(isOfficeWake('ஹலோ ஹேனாம்'),true);
assert.equal(isOfficeWake('Hello HENAAM AI'),true);
assert.equal(isOfficeWake('Hi Sri'),true);
const production = ask('ஹலோ ஹேனாம் இன்று CNC2 A ஷிப்ட் ப்ரொடக்ஷன் எவ்வளவு?').office;
assert.match(production.title,/Shift A/);
assert.match(production.lines.join(' '),/Actual 134.*Good 132.*Reject 2/);
assert.doesNotMatch(production.lines.join(' '),/999|Good 80/);
const answer = ask('CNC 2 Insert Edge Status');
assert.equal(answer.office.edgeGroups.length,1);
assert.deepEqual(answer.office.edgeGroups[0].edges.map(edge=>edge.state),['Completed','Running','Upcoming']);
assert.equal(answer.office.edgeGroups[0].edges[0].lifePieces,130);
assert.equal(answer.office.edgeGroups[0].edges[1].lifePieces,null);
assert.equal(answer.office.edgeGroups[0].edges[1].startCount,330);
assert.match(assistantSpeech(answer),/Edge 1 முடிந்தது, 130 பீஸ்.*Edge 2 ஓடுகிறது.*Edge 3 பயன்படுத்தவில்லை/);
assert.equal(ask('CNC 5 Insert Edge Status').office.edgeGroups.length,0);
assert.match(ask('நேற்று CNC 2 Insert Edge Status').hint,/தற்போதைய/);
assert.match(ask('இன்று Insert Stock எவ்வளவு?').office.lines.join(' '),/39 pcs/);

const css = await readFile(path.join(live,'approved-report-cards.css'),'utf8');
for (const [state, color] of [['completed','#b91c1c'],['running','#15803d'],['upcoming','#94a3b8']])
  assert.ok(css.match(new RegExp('data-edge-state="'+state+'"[^}]*'+color)));

class Element {
  constructor(tag){this.tagName=tag;this.children=[];this.dataset={};this.value='';}
  append(...nodes){this.children.push(...nodes);}
  replaceChildren(...nodes){this.children=nodes;}
  setAttribute(){}
  querySelector(selector){return new Element(selector);}
}
const doc={defaultView:{clearTimeout},createElement:tag=>new Element(tag),addEventListener(){}};
const hosts = new Element('div');
mountERPAssistant(doc,hosts,{allowed:()=>true,model:()=>model});
const details = hosts.children[0];
assert.match(details.children[0].textContent,/HENAAM AI/);
const sample = details.children.find(element=>element.tagName==='details')
  .children.find(element=>element.textContent==='CNC 2 Insert Edge Status');
sample.onclick();
const find = (element, tag) => element.tagName===tag?element:element.children.map(child=>find(child,tag)).find(Boolean);
assert.deepEqual(find(details,'ul').children.map(item=>item.dataset.edgeState),['completed','running','upcoming']);

const denied=new Element('div');
mountERPAssistant(doc,denied,{allowed:()=>false,model:()=>{throw Error('Unauthorized data access');}});
denied.children[0].children.find(element=>element.tagName==='details').children[1].onclick();
assert.equal(find(denied,'ul'),undefined);

console.log('HENAAM V38: wake aliases, approved shift totals, all 3 verified edge states, unknown counts, no stale history, stock and admin-only UI passed.');
