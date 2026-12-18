import {indexStructured,visit,scalarNodes,serialize,retainedScalars,containedSection,jsonFieldKey} from './structured.js?rev=20261218c';
// Filtering is performed on original values. Nothing in this module modifies source rows.
export const normalizePath = h => h.replace(/\[\d+\]/g,'[]');
export const segments = h => normalizePath(h).split('.').map(x=>x.replace(/\[\]/g,''));
export const leaf = h => segments(h).at(-1);
export function fields(headers, grouped=true){
  const map=new Map();headers.forEach((h,i)=>{const key=grouped?normalizePath(h):h+'\0'+i;let e=map.get(key);if(!e){e={key,label:grouped?normalizePath(h):h,indices:[]};map.set(key,e)}e.indices.push(i)});
  return [...map.values()];
}
export function sectionFields(headers){
  const map=new Map();headers.forEach((h,i)=>{const label=segments(h)[0];if(!map.has(label))map.set(label,{key:label,label,indices:[]});map.get(label).indices.push(i)});return [...map.values()];
}
export function makeFile(name,headers,rows,referenceOnly=false) {
  const structured=indexStructured(headers,rows,normalizePath);
  return {name,headers,rows,groups:fields(headers),exact:fields(headers,false),sections:sectionFields(headers),structured,
    excluded:new Set(),jsonExcluded:new Set(),rowRules:[],manual:new Set(),links:[],identity:headers.indexOf('_id'),referenceOnly,result:null};
}
export function fieldIndices(file,key){if(key==='*')return file.headers.map((_,i)=>i);return (file.groups.find(x=>x.key===key)||file.exact.find(x=>x.key===key))?.indices||[]}
export function nestedField(file,key){return file.structured.fields.find(x=>x.key===key)}
export function allFieldNames(files){return [...new Set(files.flatMap(f=>[...f.headers.flatMap(segments),...f.structured.names]))].sort((a,b)=>a.localeCompare(b))}
export function isGlobal(h,global){return segments(h).some(s=>global.has(s))}
export function nestedDisabled(f,g,global){
 return g.path.some(s=>s!==null&&global.has(s))||g.indices.every(i=>f.excluded.has(i)||isGlobal(f.headers[i],global))||
  g.path.slice(0,-1).some((_,i)=>f.jsonExcluded.has(jsonFieldKey(g.group,g.path.slice(0,i+1))));
}
const nonempty=x=>String(x??'').trim();
function resolve(file,key){
  // Flattened fields have precedence in the unusual case of a literal header matching an internal key.
  const flat=fieldIndices(file,key);return {indices:flat,nested:flat.length?null:nestedField(file,key),any:key==='*',key};
}
function rowMatcher(rule,file){
  const target=resolve(file,rule.field), vals=rule.values.map(x=>x.toLowerCase()),op=rule.operator,set=new Set(vals);
  const test=v=>{const s=String(v??'').toLowerCase();return op==='blank'?s.trim()==='':op==='notblank'?s.trim()!=='':op==='equals'?set.has(s.trim()):op==='starts'?vals.some(v=>s.startsWith(v)):vals.some(v=>s.includes(v))};
  return (row,i)=>{
    if(target.indices.some(j=>test(row[j])))return true;
    if(target.any||target.nested){
      for(const root of file.structured.cells.get(i)?.values()||[]){
        if(scalarNodes(root,target.any?null:target.key).some(n=>test(n.value)))return true;
      }
    }return false;
  };
}
function clearGroup(headers,i) {
  const h=headers[i],dot=h.lastIndexOf('.');if(dot<0)return [i];
  const base=h.slice(0,dot);return headers.reduce((a,k,j)=>{if(k===base||k.startsWith(base+'.')||k.startsWith(base+'['))a.push(j);return a},[]);
}
function matchLink(file,rule,row,i,ids){
  if(rule.indices.some(j=>ids.has(nonempty(row[j]))))return true;
  if(rule.nested)for(const root of file.structured.cells.get(i)?.values()||[])if(scalarNodes(root,rule.key).some(n=>ids.has(nonempty(n.value))))return true;
  return false;
}
const inc=(map,key,n=1)=>map.set(key,(map.get(key)||0)+n);
function tokenMatcher(ids){
  // Only identifier-like standalone tokens of at least eight characters, to avoid
  // treating short values as substrings of unrelated prose.
  const eligible=new Set([...ids].filter(x=>/^[A-Za-z0-9_-]{8,}$/.test(x)));
  return value=>{if(!eligible.size||value.length<8)return false;for(const m of value.matchAll(/[A-Za-z0-9_-]{8,}/g))if(eligible.has(m[0])&&nonempty(value)!==m[0])return true;return false};
}
function markerMatcher(global){
  // Detect selected field names written as quoted object keys in non-JSON text.
  const keyRE=/(?:^|[^\\])(["'])([^"'\r\n]+)\1\s*:/g;
  return value=>{if(!global.size||!value.includes(':')||(!value.includes('"')&&!value.includes("'")))return false;keyRE.lastIndex=0;for(const m of value.matchAll(keyRE))if(global.has(m[2]))return true;return false};
}
export function calculate(files,global,additional,cleanup={}){
  const ids=new Set([...additional].map(nonempty).filter(Boolean));
  const results=files.map(f=>{
    const dropped=new Set(f.manual),matchers=f.rowRules.map(r=>rowMatcher(r,f)),ruleDrops=new Set();
    if(matchers.length)f.rows.forEach((r,i)=>{if(matchers.some(m=>m(r,i))){dropped.add(i);ruleDrops.add(i)}});
    const linkRules=f.links.map(l=>({...l,...resolve(f,l.field)}));
    const columns=f.headers.map((_,i)=>i).filter(i=>!f.excluded.has(i)&&!isGlobal(f.headers[i],global));
    return {f,dropped,ruleDrops,linkDrops:new Set(),linkRules,columns,cleared:new Map(),transformed:new Map(),remaining:new Map(),embedded:new Map(),unparsed:new Map(),linkCandidates:new Map(),nestedCandidates:new Map(),clearedCount:0,jsonChanged:0};
  });
  function addID(r,i){
    const identity=r.f.identity;if(identity===-1)return false;
    const keys=typeof identity==='string'?[...r.f.structured.cells.get(i)?.values()||[]].flatMap(root=>scalarNodes(root,identity).map(n=>nonempty(n.value))):[nonempty(r.f.rows[i][identity])];
    let added=false;for(const key of keys)if(key&&!ids.has(key)){ids.add(key);added=true}return added;
  }
  results.forEach(r=>r.dropped.forEach(i=>addID(r,i)));
  let changed=true;
  while(changed){
    changed=false;
    for(const r of results){
      const rowRules=r.linkRules.filter(l=>l.action==='row');if(!rowRules.length||!ids.size)continue;
      r.f.rows.forEach((row,i)=>{if(r.dropped.has(i))return;if(rowRules.some(l=>matchLink(r.f,l,row,i,ids))){r.dropped.add(i);r.linkDrops.add(i);if(addID(r,i))changed=true}});
    }
  }
  const embeddedMatch=tokenMatcher(ids),markerMatch=markerMatcher(global);
  let remainingCells=0,clearedCells=0,embeddedCells=0,unparsedCells=0;
  for(const r of results){
    const f=r.f,rules=r.linkRules.filter(l=>l.action!=='row'),flatRules=rules.filter(l=>l.indices.length),nestedRules=rules.filter(l=>l.nested),groups=new Map(),exported=new Set(r.columns);
    f.rows.forEach((row,i)=>{
      if(r.dropped.has(i))return;
      const roots=f.structured.cells.get(i),invalid=f.structured.invalid.get(i);
      let clear,transformed;
      const clearCell=j=>{clear??=new Set();clear.add(j)};
      if(ids.size)for(const rule of flatRules)for(const ci of rule.indices){
        if(!ids.has(nonempty(row[ci])))continue;
        if(rule.action==='section'){if(!groups.has(ci))groups.set(ci,clearGroup(f.headers,ci));groups.get(ci).forEach(clearCell)}else clearCell(ci)
      }
      // Process structured cells even when there are no excluded IDs.
      if(roots)for(const [j,root] of roots){
        const removed=new Set();
        visit(root,node=>{
          if(node.prop!==null&&global.has(node.prop)||node.field&&f.jsonExcluded.has(node.field))removed.add(node);
          if(node.kind==='scalar'&&ids.has(nonempty(node.value))&&node.field)inc(r.nestedCandidates,node.field);
        });
        if(ids.size)for(const rule of nestedRules)for(const node of scalarNodes(root,rule.key)){
          if(ids.has(nonempty(node.value)))removed.add(rule.action==='section'?containedSection(node):node);
        }
        for(const node of retainedScalars(root,removed)){
          if((cleanup.exact&&ids.has(nonempty(node.value)))||(node.isString&&((cleanup.embedded&&embeddedMatch(node.value))||(cleanup.unparsed&&markerMatch(node.value)))))removed.add(node);
        }
        if(!exported.has(j)||clear?.has(j))continue;
        if(removed.size){const value=serialize(root,removed);if(value!==row[j]){transformed??=new Map();transformed.set(j,value);r.jsonChanged++}}
        for(const node of retainedScalars(root,removed)){
          if(ids.has(nonempty(node.value)))inc(r.remaining,j);
          else if(node.isString&&embeddedMatch(node.value))inc(r.embedded,j);
          if(node.isString&&markerMatch(node.value))inc(r.unparsed,j);
        }
      }
      // Exact matching and conservative residual checks on original flat text.
      for(let j=0;j<row.length;j++){
        const value=row[j];if(!value||roots?.has(j))continue;
        const isExact=ids.size&&ids.has(nonempty(value));
        if(isExact)inc(r.linkCandidates,j);
        if(!exported.has(j)||clear?.has(j))continue;
        const embedded=!isExact&&embeddedMatch(value);
        const unparsed=!!invalid?.has(j)||markerMatch(value);
        if((cleanup.exact&&isExact)||(cleanup.embedded&&embedded)||(cleanup.unparsed&&unparsed)){clearCell(j);continue}
        if(isExact)inc(r.remaining,j);
        if(embedded)inc(r.embedded,j);
        if(unparsed)inc(r.unparsed,j);
      }
      if(clear){r.cleared.set(i,clear);r.clearedCount+=r.columns.filter(j=>clear.has(j)&&row[j]!=='').length}
      if(transformed)r.transformed.set(i,transformed);
    });
    r.kept=f.rows.length-r.dropped.size;remainingCells += [...r.remaining.values()].reduce((a,b)=>a+b,0);embeddedCells += [...r.embedded.values()].reduce((a,b)=>a+b,0);unparsedCells += [...r.unparsed.values()].reduce((a,b)=>a+b,0);clearedCells+=r.clearedCount;
    f.result=r;
  }
  return {ids,remainingCells,clearedCells,embeddedCells,unparsedCells};
}
export function outRow(f,i,columns=f.result.columns){
 const clear=f.result.cleared.get(i),trans=f.result.transformed.get(i);return columns.map(j=>clear?.has(j)?'':trans?.has(j)?trans.get(j):f.rows[i][j]??'');
}
export function exportSelection(files,current,scope){return (scope==='current'?[current]:files).filter(f=>f&&!f.referenceOnly)}
export function* outputRows(f){if(f.referenceOnly)throw Error('Reference-only files cannot be exported.');yield f.result.columns.map(i=>f.headers[i]);for(let i=0;i<f.rows.length;i++)if(!f.result.dropped.has(i))yield outRow(f,i)}
function headerKeys(h){const seen=new Map();return h.map(s=>{const k=seen.get(s)||0;seen.set(s,k+1);return JSON.stringify([s,k])})}
export function combinedTable(files){
  files=exportSelection(files,null,'all');if(!files.length)throw Error('No exportable files.');
  const map=new Map(),lists=[];
  for(const f of files){const h=f.result.columns.map(i=>f.headers[i]);const keys=headerKeys(h);const idx=keys.map((k,i)=>{if(!map.has(k))map.set(k,{name:h[i],index:map.size});return map.get(k).index});lists.push({f,idx})}
  const headers=[...map.values()].map(x=>x.name);
  return {name:'Combined',rowCount:files.reduce((n,f)=>n+f.result.kept,0)+1,colCount:headers.length,*rows(){yield headers;for(const {f,idx} of lists)for(let i=0;i<f.rows.length;i++){if(f.result.dropped.has(i))continue;const row=Array(headers.length).fill('');outRow(f,i).forEach((v,j)=>{row[idx[j]]=v});yield row}}};
}
export function individualTable(f){if(f.referenceOnly)throw Error('Reference-only files cannot be exported.');return {name:f.name,rowCount:f.result.kept+1,colCount:f.result.columns.length,rows:()=>outputRows(f)}}
