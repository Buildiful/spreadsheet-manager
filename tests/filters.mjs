import assert from 'node:assert/strict';
import {makeFile,calculate,outputRows,individualTable,combinedTable} from '../js/engine.js';
import {parseDelimited,decode,openZip,csvBlob,zipBlob,xlsxBlob} from '../js/formats.js';
const make=(name,s)=>{const t=parseDelimited(s);return makeFile(name,t.headers,t.rows)};
assert.deepEqual(parseDelimited('\ufeffa,b\r\n"a,b","a""b\nline"\r\n1,\r\n').rows,[['a,b','a"b\nline'],['1','']]);
assert.throws(()=>parseDelimited('a,b\nx,y,z'));
const students=make('students','_id,student_name,student_id,__v\ns1,Mock Student,0001,0\ns2,Kept Student,0002,0');
const lessons=make('lessons','_id,students[0],students[1],teacher,content[0]._id,content[0].text,photo_urls[0]\nl1,s1,s2,t1,n1,Keep,example.jpg\nl2,s2,,t1,n2,Keep2,');
const reports=make('reports','_id,student,lesson,week_1_content.by_teacher,week_1_content.comment,week_2_content.comment,formula\nr1,s1,l1,t9,Secret,Keep,=2+2\nr2,s2,l1,t9,Secret,Keep,=2+2\nr3,s2,l2,t1,Keep,Keep,=2+2');
const summaries=make('summaries','_id,student,reports[0],reports[1],__v\nz1,s2,r1,r2,0\nz2,s1,r1,,0');
const fake=[students,lessons,reports,summaries];
students.rowRules=[{field:'student_name',operator:'equals',values:['mock student']}];
lessons.links=[{field:'students[]',action:'cell'}];
reports.links=[{field:'student',action:'row'},{field:'week_1_content.by_teacher',action:'section'}];
summaries.links=[{field:'student',action:'row'},{field:'reports[]',action:'cell'}];
const global=new Set(['_id','__v','photo_urls']);let audit=calculate(fake,global,new Set(['t9']));
assert.equal(audit.remainingCells,0);
assert.deepEqual([...outputRows(students)],[['student_name','student_id'],['Kept Student','0002']]);
assert.deepEqual([...outputRows(lessons)],[['students[0]','students[1]','teacher','content[0].text'],['','s2','t1','Keep'],['s2','','t1','Keep2']]);
assert.deepEqual([...outputRows(reports)][1],['s2','l1','','','Keep','=2+2']);
assert.deepEqual([...outputRows(summaries)][1],['s2','','r2']);
assert.equal(lessons.rows[0][1],'s1');
const combined=combinedTable(fake);assert.equal([...combined.rows()].length,7);
const b=await xlsxBlob(fake.map(individualTable));assert.ok(openZip(new Uint8Array(await b.arrayBuffer())).has('xl/worksheets/sheet4.xml'));
const cb=csvBlob(individualTable(reports));assert.ok((await cb.text()).includes("'=2+2"));
const z=await zipBlob([{name:'test.csv',data:cb}]);const zip=openZip(new Uint8Array(await z.arrayBuffer()));assert.equal(decode(await zip.get('test.csv').read()),await cb.text().then(s=>s));
console.log('Synthetic CSV / link / subsection / cascade / combined / XLSX tests passed');

// Reference-only collections and recursively structured cells.
const {exportSelection,allFieldNames}=await import('../js/engine.js');
const {jsonFieldKey}=await import('../js/structured.js');
const ref=makeFile('People',['_id','username','not_exported'],[['teacher_0001','mock_teacher','private'],['teacher_0002','real_teacher','private']],true);
ref.rowRules=[{field:'username',operator:'equals',values:['mock_teacher']}];
const j=makeFile('Data',['_id','payload','memo','broken'],[
 ['doc1','{"_id":"inner","internal_version":3,"rows":[{"teacher":"teacher_0001","secret":"remove","__v":0},{"teacher":"teacher_0002","name":"retain","__v":2,"big":900719925474099312345,"photo_urls":["remove.png"]}],"nested":{"_id":"nested","name":"keep"},"literal":"_id is a label","dup":1,"dup":2,"__proto__":{"safe":true}}','See teacher_0001 for details','{"_id": "incomplete"'],
 ['doc2',JSON.stringify({rows:[{teacher:'teacher_0002',name:'keep'}],ref:'teacher_0001',free:'Contact teacher_0001',unparsed:'Earlier "_id": bad'}),'ordinary text','not JSON'],
 ['doc3','[{"teacher":"teacher_0001","name":"removed"},{"teacher":"teacher_0002","name":"kept"}]','','']
]);
const both=[ref,j],g=new Set(['_id','__v','internal_version','photo_urls']);
assert.ok(allFieldNames(both).includes('photo_urls'));
assert.ok(j.structured.fields.some(f=>f.label==='payload → rows[].teacher'));
j.links=[
 {field:jsonFieldKey('payload',['rows',null,'teacher']),action:'section'},
 {field:jsonFieldKey('payload',[null,'teacher']),action:'section'},
 {field:jsonFieldKey('payload',['ref']),action:'cell'}
];
let aa=calculate(both,g,new Set());
assert.equal(aa.ids.size,1);assert.ok(aa.ids.has('teacher_0001'));assert.ok(!aa.ids.has('teacher_0002'));
assert.equal(j.result.remaining.size,0);assert.equal(j.result.embedded.get(2),1);assert.equal(j.result.embedded.get(1),1);
assert.equal(j.result.unparsed.get(3),1);assert.equal(j.result.unparsed.get(1),1);
const result=[...outputRows(j)];const parsed=JSON.parse(result[1][0]);
assert.equal(parsed.rows.length,1);assert.equal(parsed.rows[0].teacher,'teacher_0002');
assert.ok(!('_id' in parsed));assert.ok(!('_id' in parsed.nested));assert.ok(!('__v' in parsed.rows[0]));
assert.ok(!('photo_urls' in parsed.rows[0]));assert.ok(result[1][0].includes('900719925474099312345'));assert.ok(result[1][0].includes('"dup":1,"dup":2'));
assert.deepEqual(JSON.parse(result[3][0]),[{teacher:'teacher_0002',name:'kept'}]);
assert.equal(exportSelection(both,ref,'current').length,0);assert.deepEqual(exportSelection(both,null,'all'),[j]);
assert.throws(()=>individualTable(ref),/Reference-only/);assert.throws(()=>[...outputRows(ref)],/Reference-only/);
assert.equal([...combinedTable(both).rows()].length,4);assert.ok(![...combinedTable(both).rows()][0].includes('not_exported'));
j.jsonExcluded.add(jsonFieldKey('payload',['nested']));aa=calculate(both,g,new Set(),{unparsed:true,embedded:true});
let res=[...outputRows(j)];
assert.equal(res[1][1],'');assert.equal(res[1][2],'');assert.ok(!JSON.parse(res[1][0]).nested);
assert.equal(JSON.parse(res[2][0]).free,undefined);assert.equal(JSON.parse(res[2][0]).unparsed,undefined);
assert.equal(aa.embeddedCells,0);assert.equal(aa.unparsedCells,0);
assert.ok(j.rows[0][1].includes('"secret":"remove"'));assert.ok(j.rows[0][1].includes('"__v"'));
const testBook=await xlsxBlob([individualTable(j)]);const testArchive=openZip(new Uint8Array(await testBook.arrayBuffer()));
assert.ok(!testArchive.has('xl/worksheets/sheet2.xml'));const xml=decode(await testArchive.get('xl/worksheets/sheet1.xml').read());
assert.ok(!xml.includes('mock_teacher'));assert.ok(!xml.includes('teacher_0001'));assert.ok(!xml.includes('not_exported'));assert.ok(!xml.includes('photo_urls'));assert.ok(!xml.includes('internal_version'));

// Row/identity paths also support JSON scalars. Escaped property names must be detected.
const nr=makeFile('Nested identities',['info'],[['{"user":"test","id":"id_nested_123"}'],['{"user":"real","id":"id_nested_456"}']],true);
nr.identity=jsonFieldKey('info',['id']);nr.rowRules=[{field:jsonFieldKey('info',['user']),operator:'equals',values:['test']}];
const dest=makeFile('Nested links',['_id','payload'],[['x','{"items":[{"ref":"id_nested_123","ok":"x"}],"\\u005fid":"hidden","nested":{"__v":0}}'],['y','{"items":[{"ref":"id_nested_456"}]}']]);
dest.links=[{field:jsonFieldKey('payload',['items',null,'ref']),action:'row'}];
calculate([nr,dest],new Set(['_id','__v']),new Set());
assert.equal(dest.result.kept,1);assert.equal(dest.result.dropped.has(0),true);
console.log('Reference-only, recursive JSON, precise numeric preservation, reference cascades, and residual cleanup tests passed');

// Exact cleanup handles residual links without changing rows or touching unrelated IDs.
const rr=makeFile('Residual',['plain','data'],[['teacher_0001','{"ref":"teacher_0001","keep":"teacher_0002"}'],['teacher_0002','{"list":["teacher_0001","teacher_0002"]}']]);
let auditExact=calculate([ref,rr],new Set(),new Set(),{exact:true});
assert.equal([...outputRows(rr)][1][0],'');assert.deepEqual(JSON.parse([...outputRows(rr)][1][1]),{keep:'teacher_0002'});
assert.deepEqual(JSON.parse([...outputRows(rr)][2][1]),{list:['teacher_0002']});assert.equal(auditExact.remainingCells,0);assert.equal(rr.result.kept,2);
console.log('Exact residual cleanup passed');
