// A lossless JSON syntax tree: object entries (including duplicate keys), exact number
// tokens, and strings are preserved. Never evaluates scripts or mutates source text.
const ws=/[ \t\r\n]/;
function parse(text){
 let i=0,n=text.length;
 function space(){while(i<n&&ws.test(text[i]))i++}
 function string(){
   const start=i;if(text[i++]!=='"')throw Error('Expected string');
   while(i<n){const c=text[i++];if(c==='"'){const raw=text.slice(start,i);return {raw,value:JSON.parse(raw)}}if(c==='\\')i++}
   throw Error('Unclosed string');
 }
 function value(depth){
   if(depth>160)throw Error('JSON depth limit');
   space();const c=text[i],start=i;
   if(c==='{'){
     i++;space();const node={kind:'object',entries:[]};if(text[i]==='}'){i++;return node}
     while(i<n){space();const key=string();space();if(text[i++]!==':')throw Error('Expected colon');const child=value(depth+1);node.entries.push({key:key.value,rawKey:key.raw,node:child});space();if(text[i]==='}'){i++;return node}if(text[i++]!==',')throw Error('Expected comma')}
     throw Error('Unclosed object');
   }
   if(c==='['){
     i++;space();const node={kind:'array',items:[]};if(text[i]===']'){i++;return node}
     while(i<n){node.items.push(value(depth+1));space();if(text[i]===']'){i++;return node}if(text[i++]!==',')throw Error('Expected comma')}
     throw Error('Unclosed array');
   }
   if(c==='"'){const s=string();return {kind:'scalar',raw:s.raw,value:s.value,isString:true}}
   let end=i;while(end<n&&!/[\s,}\]]/.test(text[end]))end++;const token=text.slice(start,end);i=end;
   if(!/^(?:true|false|null|-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?)$/.test(token))throw Error('Invalid literal');
   return {kind:'scalar',raw:token,value:token==='null'?'':token,isString:false};
 }
 const root=value(0);space();if(i!==n||root.kind==='scalar')throw Error('Not a structured cell');return root;
}
export const jsonFieldKey=(group,path)=>'json:'+JSON.stringify([group,...path]);
const children=node=>node.kind==='object'?node.entries.map(e=>e.node):node.kind==='array'?node.items:[];
export function visit(node,fn){fn(node);if(node.kind==='object')for(const e of node.entries)visit(e.node,fn);else if(node.kind==='array')for(const child of node.items)visit(child,fn)}
const labelPath=path=>path.map(x=>x===null?'[]':'.'+x).join('').replace(/^\./,'');
export function indexStructured(headers,rows,normalizePath){
 const cells=new Map(),invalid=new Map(),fields=new Map(),names=new Set();
 function annotate(root,col){
   const group=normalizePath(headers[col]);
   function step(node,path,parent=null,prop=null){
     node.parent=parent;node.prop=prop;node.path=path;node.field=path.length?jsonFieldKey(group,path):null;
     if(prop!==null)names.add(prop);
     if(path.length){
       let field=fields.get(node.field);
       if(!field){field={key:node.field,label:group+' → '+labelPath(path),path,group,indices:new Set(),scalar:false};fields.set(node.field,field)}
       field.indices.add(col);if(node.kind==='scalar')field.scalar=true;
     }
     if(node.kind==='object')for(const e of node.entries)step(e.node,[...path,e.key],node,e.key);
     if(node.kind==='array')for(const child of node.items)step(child,[...path,null],node,null);
   }
   step(root,[]);
 }
 for(let i=0;i<rows.length;i++){
   const row=rows[i];
   for(let j=0;j<row.length;j++){
     const value=row[j];if(!value)continue;
     // Typical CSVs have mostly empty/text cells. Only candidate objects/arrays are parsed.
     const c=value[0];if(c!=='{'&&c!=='['&&(!ws.test(c)||!/^\s*[\[{]/.test(value)))continue;
     try{const root=parse(value);annotate(root,j);if(!cells.has(i))cells.set(i,new Map());cells.get(i).set(j,root)}
     catch{if(!invalid.has(i))invalid.set(i,new Set());invalid.get(i).add(j)}
   }
 }
 return {cells,invalid,fields:[...fields.values()].map(f=>({...f,indices:[...f.indices]})),names};
}
export function scalarNodes(root,key=null){const nodes=[];visit(root,n=>{if(n.kind==='scalar'&&(key===null||n.field===key))nodes.push(n)});return nodes}
export function serialize(root,removed){
 if(removed.has(root))return '';
 function write(node){
   if(node.kind==='scalar')return node.raw;
   if(node.kind==='array')return '['+node.items.filter(n=>!removed.has(n)).map(write).join(',')+']';
   return '{'+node.entries.filter(e=>!removed.has(e.node)).map(e=>e.rawKey+':'+write(e.node)).join(',')+'}';
 }
 return write(root);
}
export function retainedScalars(root,removed){
 const out=[];function step(n){if(removed.has(n))return;if(n.kind==='scalar')out.push(n);else for(const c of children(n))step(c)}step(root);return out;
}
export function containedSection(node){
 // When the scalar is itself an array member, clear that member, not the whole array.
 return node.parent?.kind==='object'?node.parent:node;
}
