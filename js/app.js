import {makeFile,isGlobal,allFieldNames,nestedDisabled,calculate,exportSelection,outRow,individualTable,combinedTable} from './engine.js?rev=20261218c';
import {decode,parseDelimited,openZip,readXlsx,zipBlob,csvBlob,xlsxBlob,safeNames} from './formats.js?rev=20261218c';
const $=id=>document.getElementById(id), els=(sel)=>[...document.querySelectorAll(sel)];
const create=(tag,cls,text)=>{const e=document.createElement(tag);if(cls)e.className=cls;if(text!==undefined)e.textContent=text;return e};
const state={files:[],active:0,global:new Set(),additional:new Set(),cleanup:{exact:false,unparsed:false,embedded:false},tab:'fields',rowPage:0,colPage:0,busy:false,dirty:false,audit:null};
const active=()=>state.files[state.active];const fmt=n=>n.toLocaleString();const noun=(n,singular,plural=singular+'s')=>n===1?singular:plural;const qty=(n,singular,plural)=>fmt(n)+' '+noun(n,singular,plural);const frame=()=>new Promise(r=>setTimeout(r,0));
const status=(msg='',error=false)=>{$('status').textContent=msg;$('status').classList.toggle('error',error)};
const track=name=>window.BuildifulAnalytics?.track(name);
function options(select,list,prev=select.value){select.replaceChildren(...list.map(([val,label])=>{const o=create('option','',label);o.value=val;return o}));if(list.some(([v])=>v===prev))select.value=prev}
function cleanName(n){return n.replace(/\.(csv|tsv|xlsx)$/i,'')}
function filename(n){return n.split(/[\\/]/).at(-1)}
function fieldOptions(f,any=false){return [...(any?[['*','Any field']]:[]),...f.groups.map(g=>[g.key,g.label+(g.indices.length>1?' ('+g.indices.length+' columns)':'')]),...f.structured.fields.filter(g=>g.scalar).map(g=>[g.key,g.label+' (JSON)'])]}
function fieldText(f,key){return key==='*'?'Any field':f.groups.find(g=>g.key===key)?.label||f.structured.fields.find(g=>g.key===key)?.label||key}
function resetPreview(){state.rowPage=0;state.colPage=0}
function lock(busy){state.busy=busy;$('addFiles').disabled=busy;$('addReferences').disabled=busy;$('fileInput').disabled=busy;$('exportButton').disabled=busy||state.dirty||!state.files.length;for(const id of ['clearFiles','removeFile'])$(id).disabled=busy}
let timer;
function update(){
 state.dirty=true;$('exportButton').disabled=true;clearTimeout(timer);
 timer=setTimeout(()=>{try{state.audit=calculate(state.files,state.global,state.additional,state.cleanup);state.dirty=false;resetPreview();render();}catch(e){status('Could not apply filters: '+e.message,true)}},45)
}
function fullUpdate(){clearTimeout(timer);state.audit=calculate(state.files,state.global,state.additional,state.cleanup);state.dirty=false;resetPreview();render()}
function render(){
 $('workspace').hidden=!state.files.length;if(!state.files.length){$('fileList').replaceChildren();return}
 renderFiles();renderGlobal();renderCurrent();renderExport();
}
function renderFiles(){
 const root=$('fileList');root.replaceChildren();
 state.files.forEach((f,i)=>{
  const b=create('button','file-chip'+(f.referenceOnly?' reference-chip':''),f.name);b.type='button';b.title=f.name;b.setAttribute('aria-selected',String(i===state.active));b.append(create('span','',(f.referenceOnly?'Reference only · ':'')+fmt(f.result.kept)+' / '+qty(f.rows.length,'row')));b.disabled=state.busy;
  b.onclick=()=>{state.active=i;resetPreview();$('fieldSearch').value='';$('rowSearch').value='';render()};root.append(b)
 })
}
function renderGlobal(){
 const all=allFieldNames(state.files);
 options($('globalField'),[['','Select field name'],...all.map(n=>[n,n])]);
 const references=state.files.filter(f=>f.referenceOnly).length;
 $('globalCount').textContent=qty(state.files.length,'file')+(references?' · '+fmt(references)+' reference only':'');
 const root=$('globalRules');root.replaceChildren();
 for(const field of [...state.global].sort()){const chip=create('span','chip',field);const b=create('button','','×');b.type='button';b.setAttribute('aria-label','Restore '+field);b.onclick=()=>{state.global.delete(field);update()};chip.append(b);root.append(chip)}
}
function renderCurrent(){
 const f=active();if(!f)return;
 $('currentName').textContent=f.name;$('referenceOnly').checked=f.referenceOnly;
 $('currentStats').textContent=fmt(f.result.kept)+' of '+qty(f.rows.length,'row')+' · '+fmt(f.result.columns.length)+' of '+qty(f.headers.length,'column')+' · '+qty(f.result.clearedCount,'cleared cell')+(f.result.jsonChanged?' · '+qty(f.result.jsonChanged,'JSON cell')+' updated':'');
 els('[data-tab]').forEach(b=>{const yes=b.dataset.tab===state.tab;b.setAttribute('aria-selected',String(yes));b.setAttribute('aria-controls',b.dataset.tab+'Tab');$(b.dataset.tab+'Tab').hidden=!yes});
 if(state.tab==='fields')renderFields();
 if(state.tab==='rows')renderRows();
 if(state.tab==='links')renderLinks();
 if(state.tab==='preview')renderPreview();
}
function shownFields(){
 const f=active();const q=$('fieldSearch').value.trim().toLowerCase();const mode=$('groupFields').value;const groups=mode==='json'?f.structured.fields:mode==='section'?f.sections:mode==='array'?f.groups:f.exact;
 // A search can target the exact field or grouped path; use exact mode for a single index.
 return groups.filter(g=>g.label.toLowerCase().includes(q)||g.indices.some(i=>f.headers[i].toLowerCase().includes(q)));
}
function renderFields(){
 const f=active(),list=shownFields(),root=$('fieldList');root.replaceChildren();
 const frag=document.createDocumentFragment();
 for(const g of list){
   if($('groupFields').value==='json'){
     const disabled=nestedDisabled(f,g,state.global);
     const item=create('label','field-item'+(disabled?' global-off':''));
     const c=create('input');c.type='checkbox';c.checked=!disabled&&!f.jsonExcluded.has(g.key);c.disabled=disabled;
     c.onchange=()=>{if(c.checked)f.jsonExcluded.delete(g.key);else f.jsonExcluded.add(g.key);update()};
     const name=create('span','',g.label);name.title=g.label;
     item.append(c,name,create('span','field-meta',disabled?'Parent excluded':'JSON'));frag.append(item);continue;
   }
   const usable=g.indices.filter(i=>!isGlobal(f.headers[i],state.global));
   const included=usable.filter(i=>!f.excluded.has(i)).length;
   const item=create('label','field-item'+(!usable.length?' global-off':''));
   const c=create('input');c.type='checkbox';c.checked=included===g.indices.length;c.indeterminate=included>0&&included<g.indices.length;c.disabled=!usable.length;
   c.onchange=()=>{for(const i of usable){if(c.checked)f.excluded.delete(i);else f.excluded.add(i)}update()};
   const name=create('span','',g.label||'(blank header)');name.title=g.label;
   const meta=create('span','field-meta',!usable.length?'Global':g.indices.length>1?fmt(g.indices.length)+' cols':'');
   item.append(c,name,meta);frag.append(item)
 }root.append(frag);if(!list.length)root.append(create('p','hint',$('groupFields').value==='json'?'No matching structured JSON properties.':'No matching fields.'));
 $('fieldCount').textContent=fmt(list.length)+' shown · '+($('groupFields').value==='json'?qty(f.result.jsonChanged,'JSON cell')+' updated':qty(f.result.columns.length,'column')+' included');
}
function ruleItem(text,remove){
 const item=create('div','rule'),div=create('div','',text),b=create('button','ghost small','Remove');b.type='button';b.onclick=remove;item.append(div,b);return item
}
function renderRows(){
 const f=active();options($('rowField'),fieldOptions(f,true));const root=$('rowRules');root.replaceChildren();
 f.rowRules.forEach((r,i)=>root.append(ruleItem(fieldText(f,r.field)+' · '+({equals:'equals',contains:'contains',starts:'starts with',blank:'is blank',notblank:'is not blank'}[r.operator])+(r.values.length?' · '+r.values.join(' / '):''),()=>{f.rowRules.splice(i,1);update()})));
 if(!f.rowRules.length)root.append(create('p','hint','No row rules.'));
 $('rowValues').disabled=['blank','notblank'].includes($('rowOperator').value);
}
function renderLinks(){
 const f=active();
 options($('identityField'),[['-1','None'],...f.exact.map(g=>[String(g.indices[0]),g.label||'(blank header)']),...f.structured.fields.filter(g=>g.scalar).map(g=>[g.key,g.label+' (JSON)'])],String(f.identity));
 const candidates=[...f.groups.map(g=>({g,n:g.indices.reduce((sum,i)=>sum+(f.result.linkCandidates.get(i)||0),0)})),...f.structured.fields.filter(g=>g.scalar).map(g=>({g,n:f.result.nestedCandidates.get(g.key)||0}))].sort((a,b)=>b.n-a.n);
 options($('linkField'),candidates.map(({g,n})=>[g.key,g.label+(g.path?' (JSON)':'')+(n?' · '+qty(n,'ID match','ID matches'):!g.path&&g.indices.length>1?' ('+g.indices.length+' columns)':'')]));
 $('manualIds').value=[...state.additional].join('\n');
 const root=$('linkRules');root.replaceChildren();
 f.links.forEach((r,i)=>root.append(ruleItem(fieldText(f,r.field)+' → '+({row:'Exclude row',cell:'Clear value',section:'Clear subsection'}[r.action]),()=>{f.links.splice(i,1);update()})));
 if(!f.links.length)root.append(create('p','hint','No link rules for this file.'));
 const remain=[...f.result.remaining].map(([i,n])=>f.headers[i]+' ('+fmt(n)+')');
 $('linkStats').textContent=qty(state.audit.ids.size,'shared excluded ID')+' · '+qty(f.result.linkDrops.size,'linked row')+' excluded · '+qty(f.result.clearedCount,'cell')+' cleared.'+(remain.length?' Remaining exact ID matches in included columns: '+remain.slice(0,16).join(', ')+(remain.length>16?' + '+(remain.length-16)+' more.':'.'):' No exact ID matches remain in this file’s included values.')+ ([...f.result.embedded.values()].reduce((a,b)=>a+b,0)?' Some text contains excluded ID tokens.':'');
}
let cachedSearch={f:null,q:null,idx:null};
const ROW_PAGE=20,COL_PAGE=20;
function renderPreview(){
 const f=active(),mode=$('previewMode').value,output=mode==='output',query=$('rowSearch').value.toLowerCase().trim();
 let idx;
 if(query){if(cachedSearch.f!==f||cachedSearch.q!==query){cachedSearch={f,q:query,idx:f.rows.map((r,i)=>r.some(v=>v.toLowerCase().includes(query))?i:-1).filter(i=>i>=0)}}idx=cachedSearch.idx}
 else idx=f.rows.map((_,i)=>i);
 idx=idx.filter(i=>mode==='source'||(output?!f.result.dropped.has(i):f.result.dropped.has(i)));
 const cols=output?f.result.columns:f.headers.map((_,i)=>i);
 const pmax=Math.max(0,Math.ceil(idx.length/ROW_PAGE)-1),cmax=Math.max(0,Math.ceil(cols.length/COL_PAGE)-1);
 state.rowPage=Math.min(state.rowPage,pmax);state.colPage=Math.min(state.colPage,cmax);
 const rowStart=state.rowPage*ROW_PAGE,colStart=state.colPage*COL_PAGE,ridx=idx.slice(rowStart,rowStart+ROW_PAGE),cidx=cols.slice(colStart,colStart+COL_PAGE);
 $('previewNote').textContent=output?(f.referenceOnly?'Filtered reference data. This file will not be exported.':'Only exported columns and values are shown. Uncheck a row to exclude it.'):mode==='source'?'Original values — including hidden fields. Uncheck rows to exclude them.':'Original values of excluded rows. Rules must be removed to restore rule-excluded rows.';
 const table=$('previewTable');table.replaceChildren();const head=table.createTHead().insertRow();head.append(create('th','','Row'));
 for(const c of cidx){const th=create('th','',f.headers[c]||'(blank header)');th.title=f.headers[c];head.append(th)}
 const body=table.createTBody();
 for(const i of ridx){const tr=body.insertRow();if(f.result.dropped.has(i))tr.classList.add('excluded-row');const td=tr.insertCell(),label=create('label','row-control'),check=create('input');check.type='checkbox';check.checked=!f.manual.has(i)&&!f.result.dropped.has(i);const rule=f.result.ruleDrops.has(i)||f.result.linkDrops.has(i);check.disabled=rule;check.title=rule?'Excluded by a rule':'Keep this row';check.setAttribute('aria-label','Keep original row '+(i+2));check.onchange=()=>{if(check.checked)f.manual.delete(i);else f.manual.add(i);update()};label.append(check,create('span','',String(i+2)));td.append(label);
 const vals=output?outRow(f,i,cidx):cidx.map(j=>f.rows[i][j]);
 for(const v of vals){const cell=tr.insertCell();cell.textContent=v.length>300?v.slice(0,300)+'…':v;cell.title=v.length>300?'Long value — export to inspect full text':v}
 }
 $('pageLabel').textContent=idx.length?fmt(rowStart+1)+'–'+fmt(Math.min(rowStart+ROW_PAGE,idx.length))+' / '+fmt(idx.length):'0 rows';
 $('colLabel').textContent=cols.length?fmt(colStart+1)+'–'+fmt(Math.min(colStart+COL_PAGE,cols.length))+' / '+fmt(cols.length):'0 columns';
 $('prevPage').disabled=state.rowPage===0;$('nextPage').disabled=state.rowPage>=pmax;$('prevCols').disabled=state.colPage===0;$('nextCols').disabled=state.colPage>=cmax;
 $('resetManual').disabled=!f.manual.size;
}
function selectedFiles(){return exportSelection(state.files,active(),$('exportScope').value)}
function renderExport(){
 if(!state.files.length)return;
 const currentRef=active()?.referenceOnly,scope=$('exportScope');
 scope.options[0].disabled=!!currentRef;if(currentRef&&scope.value==='current')scope.value='all';
 const fs=selectedFiles(),rows=fs.reduce((n,f)=>n+f.result.kept,0),excluded=fs.reduce((n,f)=>n+f.result.dropped.size,0);
 const total=prop=>fs.reduce((n,f)=>n+[...f.result[prop].values()].reduce((a,b)=>a+b,0),0);
 const left=total('remaining'),embedded=total('embedded'),unparsed=total('unparsed');
 const refCount=state.files.filter(f=>f.referenceOnly).length;
 $('exportStats').textContent=qty(rows,'row')+' · '+fmt(excluded)+' excluded'+(refCount?' · '+qty(refCount,'reference file')+' omitted':'');
 const warnings=[];
 if(left)warnings.push(qty(left,'exact excluded ID match','exact excluded ID matches')+' '+noun(left,'remains','remain')+'. Review Linked data.');
 if(embedded)warnings.push(qty(embedded,'text value')+' '+noun(embedded,'contains','contain')+' excluded ID tokens.');
 if(unparsed)warnings.push(qty(unparsed,'value')+' '+noun(unparsed,'contains','contain')+' unparsed JSON-like or selected-field text.');
 $('reviewAlert').textContent=warnings.join(' ');
 const flagged=$('reviewFields');flagged.replaceChildren();$('reviewDetails').hidden=!warnings.length;
 for(const f of fs){
   const indices=new Set([...f.result.remaining.keys(),...f.result.embedded.keys(),...f.result.unparsed.keys()]);
   if(!indices.size)continue;
   const box=create('div','review-file');box.append(create('strong','',f.name));
   const ul=create('ul','');for(const j of indices){
     const parts=[];if(f.result.remaining.has(j))parts.push(fmt(f.result.remaining.get(j))+' exact ID');
     if(f.result.embedded.has(j))parts.push(fmt(f.result.embedded.get(j))+' embedded ID token');
     if(f.result.unparsed.has(j))parts.push(fmt(f.result.unparsed.get(j))+' unparsed structured text');
     ul.append(create('li','',(f.headers[j]||'(blank header)')+' — '+parts.join(', ')));
   }box.append(ul);flagged.append(box)
 }
 $('combineMode').disabled=fs.length<=1;
 const csv=$('exportFormat').value==='csv';$('safeCsvLabel').hidden=!csv;
 $('formatHint').textContent=csv?(fs.length>1&&$('combineMode').value==='separate'?'Multiple CSVs are downloaded together as a ZIP. ':'')+($('safeCsv').checked?'Formula-like text is prefixed with an apostrophe to protect spreadsheet readers.':'Values are exported as written; spreadsheet apps may interpret formula-like text.'):'Excel exports values as text, preserving identifiers and leading zeros. Multiple files become separate sheets unless combined.';
 $('exportButton').disabled=state.busy||state.dirty||!fs.length||fs.some(f=>!f.result.columns.length);
 if(!fs.length)$('formatHint').textContent='No exportable files. Add a regular file or turn off Reference only.';
 else if(fs.some(f=>!f.result.columns.length))$('formatHint').textContent='At least one selected file has no included columns. Include a column or change the export scope.';
}
async function importFiles(input,referenceOnly=false){
 if(state.busy||!input.length)return;lock(true);$('workspace').inert=true;let imported=0;const errors=[];
 try{
 for(const file of input){
  status('Reading '+file.name+'…');await frame();
  const pending=[];
  try{
   if(file.size>350*1024*1024)throw Error('File exceeds the 350 MB limit.');
   const bytes=new Uint8Array(await file.arrayBuffer());
   if(/\.zip$/i.test(file.name)){
    const archive=openZip(bytes);const entries=[...archive.values()].filter(e=>!e.name.startsWith('__MACOSX/')&&!filename(e.name).startsWith('.')&&/\.(csv|tsv)$/i.test(e.name));
    if(!entries.length)throw Error('No CSV or TSV files in archive.');
    for(const entry of entries){status('Reading '+filename(entry.name)+'…');await frame();try{const t=parseDelimited(decode(await entry.read()),/\.tsv$/i.test(entry.name)?'\t':undefined);pending.push(makeFile(cleanName(filename(entry.name)),t.headers,t.rows,referenceOnly))}catch(e){errors.push(filename(entry.name)+': '+e.message)}}
   }else if(/\.xlsx$/i.test(file.name)){
    for(const sheet of await readXlsx(bytes)){pending.push(makeFile(cleanName(file.name)+' – '+sheet.name,sheet.headers,sheet.rows,referenceOnly))}
   }else if(/\.(csv|tsv)$/i.test(file.name)){const t=parseDelimited(decode(bytes),/\.tsv$/i.test(file.name)?'\t':undefined);pending.push(makeFile(cleanName(file.name),t.headers,t.rows,referenceOnly))}
   else throw Error('Unsupported format. Use CSV, TSV, XLSX or a ZIP of CSV/TSV files.');
   state.files.push(...pending);imported+=pending.length;
  }catch(e){errors.push(file.name+': '+e.message)}
 }
 if(imported){state.active=state.files.length-imported;state.tab='fields';$('fieldSearch').value='';$('rowSearch').value='';fullUpdate();track('import_files')}
 }catch(e){
  state.dirty=true;errors.push('Could not finish import: '+e.message);
 }finally{
  $('workspace').inert=false;lock(false);$('fileInput').value='';
  try{render()}catch(e){state.dirty=true;$('exportButton').disabled=true;errors.push('Could not display imported data: '+e.message)}
  status((imported?qty(imported,referenceOnly?'reference spreadsheet':'spreadsheet')+' imported.'+(errors.length?' ':''):'')+errors.join(' · '),!!errors.length);
 }
}
function download(blob,name){const a=create('a');const url=URL.createObjectURL(blob);a.href=url;a.download=name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),60000)}
async function exportFiles(){
 if(state.busy||state.dirty)return;
 const fs=selectedFiles();if(!fs.length||fs.some(f=>!f.result.columns.length))return;
 if($('reviewAlert').textContent&&!confirm($('reviewAlert').textContent+'\n\nExport anyway?'))return;
 const combine=fs.length>1&&$('combineMode').value==='merge',tables=combine?[combinedTable(fs)]:fs.map(individualTable);
 lock(true);$('workspace').inert=true;status('Preparing filtered export…');await frame();
 // Editing remains disabled while files are written.
 try{
  let blob,name,format=$('exportFormat').value;
  if(format==='xlsx'){
   blob=await xlsxBlob(tables,(i,n)=>status('Preparing Excel sheet '+i+' of '+n+'…'));
   name=fs.length===1?safeNames([fs[0].name])[0]+'-filtered.xlsx':'spreadsheets-filtered.xlsx';
  }else{
   const names=safeNames(tables.map(t=>t.name)),safe=$('safeCsv').checked;
   if(tables.length===1){blob=csvBlob(tables[0],safe);name=names[0]+'-filtered.csv'}
   else{const parts=tables.map((t,i)=>({name:names[i]+'-filtered.csv',data:csvBlob(t,safe)}));blob=await zipBlob(parts);name='spreadsheets-filtered.zip'}
  }
  download(blob,name);track(format==='xlsx'?'export_xlsx':'export_csv');status('Export ready: '+name+'.');
 }catch(e){status('Export failed: '+e.message,true)}
 finally{$('workspace').inert=false;lock(false);renderExport()}
}
let referenceImport=false;
$('addFiles').onclick=()=>{referenceImport=false;$('fileInput').click()};
$('addReferences').onclick=()=>{referenceImport=true;$('fileInput').click()};
$('fileInput').onchange=e=>importFiles([...e.target.files],referenceImport);
const zone=$('importZone');for(const e of ['dragenter','dragover'])zone.addEventListener(e,ev=>{ev.preventDefault();zone.classList.add('drag')});zone.addEventListener('dragleave',()=>zone.classList.remove('drag'));zone.addEventListener('drop',ev=>{ev.preventDefault();zone.classList.remove('drag');importFiles([...ev.dataTransfer.files])});
$('clearFiles').onclick=()=>{if(confirm('Clear all imported files and filters?')){state.files=[];state.active=0;state.global.clear();state.additional.clear();state.cleanup={exact:false,unparsed:false,embedded:false};$('clearExact').checked=false;$('clearUnparsed').checked=false;$('clearEmbedded').checked=false;cachedSearch={};fullUpdate();status('Files cleared.')}};
$('removeFile').onclick=()=>{if(confirm('Remove '+active().name+' from this workspace?')){state.files.splice(state.active,1);state.active=Math.max(0,Math.min(state.active,state.files.length-1));cachedSearch={};fullUpdate()}};
$('referenceOnly').onchange=()=>{active().referenceOnly=$('referenceOnly').checked;render()};
$('clearExact').onchange=()=>{state.cleanup.exact=$('clearExact').checked;update()};
$('clearUnparsed').onchange=()=>{state.cleanup.unparsed=$('clearUnparsed').checked;update()};
$('clearEmbedded').onchange=()=>{state.cleanup.embedded=$('clearEmbedded').checked;update()};
$('addGlobalField').onclick=()=>{const v=$('globalField').value;if(v){state.global.add(v);update()}};
els('[data-tab]').forEach(b=>b.onclick=()=>{state.tab=b.dataset.tab;resetPreview();renderCurrent()});
$('fieldSearch').oninput=renderFields;$('groupFields').onchange=renderFields;
$('keepVisible').onclick=()=>{const f=active();shownFields().forEach(g=>$('groupFields').value==='json'?f.jsonExcluded.delete(g.key):g.indices.forEach(i=>f.excluded.delete(i)));update()};
$('excludeVisible').onclick=()=>{const f=active();shownFields().forEach(g=>$('groupFields').value==='json'?f.jsonExcluded.add(g.key):g.indices.forEach(i=>f.excluded.add(i)));update()};
$('rowOperator').onchange=()=>{$('rowValues').disabled=['blank','notblank'].includes($('rowOperator').value)};
$('rowRuleForm').onsubmit=e=>{e.preventDefault();const op=$('rowOperator').value,values=['blank','notblank'].includes(op)?[]:$('rowValues').value.split(/\r?\n/).map(v=>v.trim()).filter(Boolean);if(!values.length&&!['blank','notblank'].includes(op)){status('Enter at least one value to match.',true);return}active().rowRules.push({field:$('rowField').value,operator:op,values});$('rowValues').value='';status();update()};
$('identityField').onchange=()=>{const value=$('identityField').value;active().identity=value.startsWith('json:')?value:Number(value);update()};
$('linkRuleForm').onsubmit=e=>{e.preventDefault();const f=active(),field=$('linkField').value,action=$('linkAction').value;if(!f.links.some(l=>l.field===field&&l.action===action))f.links.push({field,action});update()};
$('applyIds').onclick=()=>{state.additional=new Set($('manualIds').value.split(/\r?\n/).map(s=>s.trim()).filter(Boolean));update()};
$('previewMode').onchange=()=>{resetPreview();renderPreview()};let searchTimer;$('rowSearch').oninput=()=>{clearTimeout(searchTimer);searchTimer=setTimeout(()=>{state.rowPage=0;renderPreview()},200)};
$('prevPage').onclick=()=>{state.rowPage--;renderPreview()};$('nextPage').onclick=()=>{state.rowPage++;renderPreview()};$('prevCols').onclick=()=>{state.colPage--;renderPreview()};$('nextCols').onclick=()=>{state.colPage++;renderPreview()};$('resetManual').onclick=()=>{active().manual.clear();update()};
for(const id of ['exportScope','exportFormat','combineMode','safeCsv'])$(id).onchange=renderExport;
$('exportButton').onclick=exportFiles;
