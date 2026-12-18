// Dependency-free local CSV/TSV and ZIP / Open XML spreadsheet I/O.
const encoder=new TextEncoder(),decoder=new TextDecoder('utf-8',{fatal:true});
export function decode(bytes){if(bytes[0]===255&&bytes[1]===254)return new TextDecoder('utf-16le',{fatal:true}).decode(bytes);if(bytes[0]===254&&bytes[1]===255)return new TextDecoder('utf-16be',{fatal:true}).decode(bytes);return decoder.decode(bytes)}
function delimiter(text){let quoted=false,counts={',':0,';':0,'\t':0};for(let i=0;i<text.length;i++){const c=text[i];if(c==='"'){if(quoted&&text[i+1]==='"'){i++;continue}quoted=!quoted}else if(!quoted){if(c==='\n'||c==='\r')break;if(c in counts)counts[c]++}}return Object.keys(counts).sort((a,b)=>counts[b]-counts[a])[0]}
export function parseDelimited(text,sep){
  text=text.replace(/^\ufeff/,'');sep??=delimiter(text);
  let rows=[],row=[],pos=0,n=text.length;
  if(!n)throw Error('File is empty.');
  while(pos<n){
    let val='';
    if(text[pos]==='"'){
      pos++;let start=pos,closed=false;
      while(pos<n){const q=text.indexOf('"',pos);if(q<0)break;val+=text.slice(start,q);pos=q+1;if(text[pos]==='"'){val+='"';pos++;start=pos}else{closed=true;break}}
      if(!closed)throw Error('Unclosed quoted value.');
      if(pos<n&&text[pos]!==sep&&text[pos]!=='\r'&&text[pos]!=='\n')throw Error('Unexpected character after quoted value.');
    } else {
      let start=pos;while(pos<n&&text[pos]!==sep&&text[pos]!=='\r'&&text[pos]!=='\n'){if(text[pos]==='"')throw Error('Unexpected quote in unquoted value.');pos++}val=text.slice(start,pos);
    }
    row.push(val);
    if(pos===n){rows.push(row);row=[];break}
    let c=text[pos++];if(c===sep){if(pos===n){row.push('');rows.push(row);row=[]}continue}
    if(c==='\r'&&text[pos]==='\n')pos++;
    rows.push(row);row=[];
  }
  const headers=rows.shift();if(!headers?.length)throw Error('Missing header row.');
  // Completely blank physical lines are ignored; other irregular records fail closed.
  rows=rows.filter(r=>!(r.length===1&&r[0]===''&&headers.length>1));
  const mismatch=rows.findIndex(r=>r.length!==headers.length);
  if(mismatch>=0)throw Error('Record '+(mismatch+2)+' has a different field count from the header. Repair the source file before importing.');
  return {headers,rows};
}
function csvCell(v,safe){v=String(v??'');if(safe&&/^[\s\u0000-\u001f]*[=+\-@]/.test(v))v="'"+v;return /[",\r\n]/.test(v)?'"'+v.replace(/"/g,'""')+'"':v}
export function csvBlob(table,safe=true){const chunks=['\ufeff'];let buf='';for(const row of table.rows()){buf+=row.map(v=>csvCell(v,safe)).join(',')+'\r\n';if(buf.length>500000){chunks.push(buf);buf=''}}chunks.push(buf);return new Blob(chunks,{type:'text/csv;charset=utf-8'})}

const tableCRC=Uint32Array.from({length:256},(_,n)=>{for(let k=0;k<8;k++)n=n&1?0xedb88320^(n>>>1):n>>>1;return n>>>0});
function crc32(bytes){let c=0xffffffff;for(let i=0;i<bytes.length;i++)c=tableCRC[(c^bytes[i])&255]^(c>>>8);return (c^0xffffffff)>>>0}
const asBytes=async x=>typeof x==='string'?encoder.encode(x):x instanceof Uint8Array?x:new Uint8Array(await x.arrayBuffer());
function record(len){const b=new Uint8Array(len);const d=new DataView(b.buffer);return {b,u16:(i,x)=>d.setUint16(i,x,true),u32:(i,x)=>d.setUint32(i,x,true)}}
async function compress(bytes){try{if(typeof CompressionStream!=='undefined'){const stream=new Blob([bytes]).stream().pipeThrough(new CompressionStream('deflate-raw'));const packed=new Uint8Array(await new Response(stream).arrayBuffer());if(packed.length<bytes.length)return {packed,method:8}}}catch{}return {packed:bytes,method:0}}
export async function zipBlob(entries,type='application/zip'){
  let off=0;const chunks=[],directory=[];
  if(entries.length>65535)throw Error('Too many ZIP entries.');
  for(const entry of entries){
    const name=encoder.encode(entry.name),bytes=await asBytes(entry.data);const check=crc32(bytes);const {packed,method}=await compress(bytes);
    if(off+packed.length>0xffffffff)throw Error('Export exceeds ZIP size limit.');
    const l=record(30);l.u32(0,0x04034b50);l.u16(4,20);l.u16(6,0x800);l.u16(8,method);l.u16(12,33);l.u32(14,check);l.u32(18,packed.length);l.u32(22,bytes.length);l.u16(26,name.length);
    chunks.push(l.b,name,packed);
    const c=record(46);c.u32(0,0x02014b50);c.u16(4,20);c.u16(6,20);c.u16(8,0x800);c.u16(10,method);c.u16(14,33);c.u32(16,check);c.u32(20,packed.length);c.u32(24,bytes.length);c.u16(28,name.length);c.u32(42,off);directory.push(c.b,name);off+=30+name.length+packed.length;
  }
  const dirLen=directory.reduce((n,b)=>n+b.length,0),end=record(22);end.u32(0,0x06054b50);end.u16(8,entries.length);end.u16(10,entries.length);end.u32(12,dirLen);end.u32(16,off);
  return new Blob([...chunks,...directory,end.b],{type});
}
export function openZip(bytes){
  const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength),u16=i=>view.getUint16(i,true),u32=i=>view.getUint32(i,true);
  let end=-1;for(let i=bytes.length-22;i>=Math.max(0,bytes.length-65557);i--)if(u32(i)===0x06054b50&&i+22+u16(i+20)===bytes.length){end=i;break}
  if(end<0)throw Error('Invalid ZIP archive.');if(u16(end+4)||u16(end+6))throw Error('Multi-part ZIP archives are not supported.');
  let p=u32(end+16);const count=u16(end+10),items=new Map();let total=0;
  for(let i=0;i<count;i++){
    if(p+46>bytes.length||u32(p)!==0x02014b50)throw Error('Invalid ZIP directory.');
    const flags=u16(p+8),method=u16(p+10),crc=u32(p+16),compressed=u32(p+20),size=u32(p+24),nl=u16(p+28),el=u16(p+30),cl=u16(p+32),local=u32(p+42),name=decoder.decode(bytes.subarray(p+46,p+46+nl));p+=46+nl+el+cl;
    total+=size;if(total>350*1024*1024)throw Error('Archive exceeds the 350 MB unpacked limit.');
    if(flags&1)throw Error('Encrypted ZIP archives are not supported.');
    if(local+30>bytes.length||u32(local)!==0x04034b50)throw Error('Invalid ZIP entry.');
    const start=local+30+u16(local+26)+u16(local+28);if(start+compressed>bytes.length)throw Error('Truncated ZIP entry.');
    items.set(name,{name,size,async read(){
      let result=bytes.subarray(start,start+compressed);
      if(method===8){if(typeof DecompressionStream==='undefined')throw Error('This browser cannot decompress ZIP files. Extract files first.');result=new Uint8Array(await new Response(new Blob([result]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer())}
      else if(method!==0)throw Error('Unsupported ZIP compression.');
      if(result.length!==size||crc32(result)!==crc)throw Error('ZIP integrity check failed.');return result;
    }});
  }
  return items;
}
const xmlEscape=s=>String(s).replace(/_x[0-9a-fA-F]{4}_/g,m=>'_x005F_'+m.slice(1)).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g,c=>'_x'+c.charCodeAt(0).toString(16).padStart(4,'0').toUpperCase()+'_').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/\r/g,'&#13;');
const encCell=(v)=>xmlEscape(v);
const ns='http://schemas.openxmlformats.org/spreadsheetml/2006/main',relns='http://schemas.openxmlformats.org/officeDocument/2006/relationships',pkgns='http://schemas.openxmlformats.org/package/2006/relationships';
const declaration='<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
function letters(i){let s='';for(i++;i>0;i=Math.floor((i-1)/26))s=String.fromCharCode(65+(i-1)%26)+s;return s}
function uniqueNames(names,max=31,replace=/[\\/:*?\[\]]/g){const used=new Set();return names.map((n,i)=>{let base=n.replace(replace,'_').replace(/^'+|'+$/g,'').trim().slice(0,max)||'Sheet '+(i+1);let name=base,j=2;while(used.has(name.toLowerCase())){let tail=' ('+j+++')';name=base.slice(0,max-tail.length)+tail}used.add(name.toLowerCase());return name})}
export const safeNames=names=>uniqueNames(names,120,/[\\/:*?"<>|\u0000-\u001f]/g);
export async function xlsxBlob(tables,onProgress=()=>{}){
  const names=uniqueNames(tables.map(t=>t.name));const parts=[];
  parts.push({name:'[Content_Types].xml',data:declaration+'<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>'+tables.map((_,i)=>'<Override PartName="/xl/worksheets/sheet'+(i+1)+'.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>').join('')+'</Types>'});
  parts.push({name:'_rels/.rels',data:declaration+'<Relationships xmlns="'+pkgns+'"><Relationship Id="rId1" Type="'+relns+'/officeDocument" Target="xl/workbook.xml"/></Relationships>'});
  parts.push({name:'xl/workbook.xml',data:declaration+'<workbook xmlns="'+ns+'" xmlns:r="'+relns+'"><sheets>'+names.map((n,i)=>'<sheet name="'+xmlEscape(n)+'" sheetId="'+(i+1)+'" r:id="rId'+(i+1)+'"/>').join('')+'</sheets></workbook>'});
  parts.push({name:'xl/_rels/workbook.xml.rels',data:declaration+'<Relationships xmlns="'+pkgns+'">'+tables.map((_,i)=>'<Relationship Id="rId'+(i+1)+'" Type="'+relns+'/worksheet" Target="worksheets/sheet'+(i+1)+'.xml"/>').join('')+'</Relationships>'});
  for(let i=0;i<tables.length;i++){
    const t=tables[i];if(t.rowCount>1048576||t.colCount>16384)throw Error('Excel row or column limit exceeded. Export CSV instead.');
    if(!t.colCount)throw Error('No columns selected.');
    const prefix=Array.from({length:t.colCount},(_,j)=>letters(j));
    let chunks=[declaration+'<worksheet xmlns="'+ns+'"><dimension ref="A1:'+prefix.at(-1)+t.rowCount+'"/><sheetData>'],buf='',r=0;
    for(const row of t.rows()){
      r++;buf+='<row r="'+r+'">';for(let j=0;j<row.length;j++){const v=String(row[j]??'');if(v==='')continue;if(v.length>32767)throw Error('An Excel cell exceeds 32,767 characters. Export CSV instead.');buf+='<c r="'+prefix[j]+r+'" t="inlineStr"><is><t xml:space="preserve">'+encCell(v)+'</t></is></c>'}
      buf+='</row>';if(buf.length>700000){chunks.push(buf);buf=''}
    }
    chunks.push(buf,'</sheetData></worksheet>');parts.push({name:'xl/worksheets/sheet'+(i+1)+'.xml',data:new Blob(chunks)});onProgress(i+1,tables.length);await new Promise(r=>setTimeout(r,0));
  }
  return zipBlob(parts,'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
}
const xmlDoc=text=>{const doc=new DOMParser().parseFromString(text,'application/xml');if(doc.getElementsByTagName('parsererror').length)throw Error('Invalid Excel XML.');return doc};
const byTag=(node,tag)=>[...node.getElementsByTagNameNS('*',tag)];
function colIndex(ref){const m=ref.match(/^[A-Z]+/i);if(!m)return -1;let n=0;for(const c of m[0].toUpperCase())n=n*26+c.charCodeAt(0)-64;return n-1}
function unescapeExcel(s){return s.replace(/_x([0-9a-fA-F]{4})_/g,(_,h)=>String.fromCharCode(parseInt(h,16)))}
function pathJoin(base,target){if(target.startsWith('/'))return target.slice(1);const seg=base.split('/');for(const s of target.split('/'))if(s==='..')seg.pop();else if(s!=='.')seg.push(s);return seg.join('/')}
export async function readXlsx(bytes){
  const z=openZip(bytes),get=async p=>{const e=z.get(p);if(!e)throw Error('Missing Excel part: '+p);return xmlDoc(decode(await e.read()))};
  const wb=await get('xl/workbook.xml'),rel=await get('xl/_rels/workbook.xml.rels');
  const paths=new Map(byTag(rel,'Relationship').filter(e=>e.getAttribute('TargetMode')!=='External').map(e=>[e.getAttribute('Id'),pathJoin('xl',e.getAttribute('Target'))]));
  const shared=z.has('xl/sharedStrings.xml')?byTag(await get('xl/sharedStrings.xml'),'si').map(e=>unescapeExcel(byTag(e,'t').map(t=>t.textContent).join(''))):[];
  const output=[];
  for(const sh of byTag(wb,'sheet')){
    if(sh.getAttribute('state')&&sh.getAttribute('state')!=='visible')continue;
    const path=paths.get(sh.getAttributeNS(relns,'id')||sh.getAttribute('r:id'));if(!path)continue;
    const doc=await get(path);let rows=[],width=0,prior=0;
    for(const el of byTag(doc,'row')){
      const ri=Number(el.getAttribute('r'))||prior+1; if(ri>1048576)throw Error('Excel row limit exceeded.');
      if(!Number.isInteger(ri)||ri<=prior)throw Error('Invalid Excel row order.');
      if(ri-prior>100000)throw Error('Excel sheet has an excessive empty-row gap.');
      while(prior<ri-1){rows.push([]);prior++}const row=[];let j=0;
      for(const c of byTag(el,'c')){
        const ref=c.getAttribute('r'),ci=ref?colIndex(ref):j;if(ci<0||ci>=16384)throw Error('Excel column limit exceeded.');j=ci+1;
        const type=c.getAttribute('t'),raw=byTag(c,'v')[0]?.textContent??'';
        let value=type==='inlineStr'?unescapeExcel(byTag(c,'t').map(x=>x.textContent).join('')):type==='s'?(shared[Number(raw)]??''):type==='b'?(raw==='1'?'TRUE':'FALSE'):unescapeExcel(raw);
        row[ci]=value;width=Math.max(width,ci+1);
      }rows.push(row);prior=ri;
    }
    if(!width||!rows.length)continue;
    if(rows.length*width>20000000)throw Error('Excel sheet exceeds the 20 million cell limit.');
    rows=rows.map(r=>Array.from({length:width},(_,i)=>r[i]??''));
    output.push({name:sh.getAttribute('name'),headers:rows.shift(),rows});
  }
  if(!output.length)throw Error('No visible nonempty worksheets found.');return output;
}
