import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { JSDOM } from 'jsdom';
import { extractCatalog } from '../src/catalog/extract.ts';
import { catalogView } from '../src/catalog/browse.ts';
import { buildHierarchy, rowKey, supportedTarget } from '../src/catalog/hierarchy.ts';
import { readSnapshot, serializeSnapshot } from '../src/catalog/schema.ts';
import { commitReview, newCatalog, prepareReview, removeDefinition } from '../src/catalog/store.ts';
import { previewContext, suggestedDependencies } from '../src/repository/context.ts';

globalThis.DOMParser = new JSDOM().window.DOMParser;
const bytes = xml => new TextEncoder().encode('<DataIntegratorExport>' + xml + '</DataIntegratorExport>');
const extract = xml => extractCatalog(bytes(xml), {
  importId: randomUUID(), sourceLabel: 'Approved synthetic metadata', importedAt: '2026-12-13T00:00:00.000Z',
});
const approve = async (base, result, choices = new Map()) => commitReview(base,
  await prepareReview(base, result.candidates, result.ambiguous), choices, true);
const schema = '<DIColumn name="ID" datatype="INT" nullable="false"/><DIColumn name="AMOUNT" datatype="DECIMAL" precision="12" scale="2"/>' +
  '<DIColumn name="NOTE" datatype="VARCHAR" size="36" nullable="yes"/><DIPrimaryKey><DIPrimaryKeyColumn name="ID"/></DIPrimaryKey>' +
  '<DITableIndex name="PRIVATE_INDEX_MARKER" unique="true"><DIIndexColumn name="ID"/><DIIndexColumn name="AMOUNT"/></DITableIndex>';
const table = (name, owner, datastore = 'DS_DEMO') => `<DITable name="${name}" datastore="${datastore}" owner="${owner}">${schema}</DITable>`;
const flow = (name, owner, includeTarget = false) => `<DIDataflow name="${name}"><DITransforms>
  <DIDatabaseTableSource tableName="SAME" datastoreName="DS_DEMO" ownerName="${owner}"><DIOutputView name="SOURCE_A"/></DIDatabaseTableSource>
  ${includeTarget ? `<DIDatabaseTableTarget tableName="SAME" datastoreName="DS_DEMO" ownerName="${owner}"><DIInputView name="SOURCE_A"/></DIDatabaseTableTarget>` : ''}
  </DITransforms></DIDataflow>`;
const proj = '<DIProject name="P"><DIJobRef name="JB"/><DIJobRef name="ABSENT"/><DIJobRef name="WITHHELD_PASSWORD"/><DIJobRef/></DIProject>';
const call = (type, name) => `<DICallStep calledObjectType="${type}" name="${name}"/>`;
const workflow = (name, steps) => `<DIWorkflow name="${name}"><DISteps>${steps}</DISteps></DIWorkflow>`;
const job = (name, steps) => `<DIJob name="${name}"><DISteps>${steps}</DISteps></DIJob>`;

test('WS-02–05,12–14: nested scope, exact uses, Project names and schema v1 metadata survive roundtrip', async () => {
  const extraction = await extract('<DIDatabaseDatastore name="DS_DEMO" password="WITHHELD_PASSWORD"/>' +
    table('SAME','A') + table('SAME','B') + table('SAME','C') + table('ORPHAN','REF','DS_UNREGISTERED') +
    flow('DF_A','A',true) + flow('DF_A2','A') + flow('DF_B','B') + proj +
    job('JB',call('Workflow','WF')) + workflow('WF',call('Workflow','WF2') + call('Dataflow','DF_A')) +
    workflow('WF2',call('Workflow','WF')) + '<SDKTransform name="OTHER"/>');
  const initial = await approve(newCatalog('Synthetic DEV'), extraction);
  const json = await serializeSnapshot(initial);
  assert.doesNotMatch(json, /WITHHELD_PASSWORD|PRIVATE_INDEX_MARKER|DataIntegratorExport/);
  const snapshot = await readSnapshot(json);
  const view = catalogView(snapshot);
  const { groups, roots } = buildHierarchy(view);
  const exact = rowKey('table','DS_DEMO','A','SAME');
  const fields = view.entries.get(exact).content.fields;
  assert.deepEqual(fields.map(({ name, datatype, size, precision, scale, nullable, key }) => [name,datatype,size,precision,scale,nullable,key]),
    [['ID','INT',null,null,null,'false','Primary'],['AMOUNT','DECIMAL',null,'12','2',null,null],['NOTE','VARCHAR','36',null,null,'yes',null]]);
  assert.deepEqual(view.entries.get(exact).content.properties, [{ name: 'Index 1 (unique)', value: 'ID, AMOUNT' }]);
  assert.equal(roots[0].count, 1);
  assert.equal(groups.get('DS_DEMO').size, 3);
  assert.equal(groups.get('DS_DEMO').get('A').ids[0], exact);
  assert.equal(roots[0].children.find(row => row.label === 'DS_UNREGISTERED').note,'Reference only');
  const use = view.reverse.get(exact);
  assert.equal(use.length, 3);
  assert.equal(new Set(use.map(item => item.ownerId)).size, 2);
  assert.deepEqual(use.map(item => item.role).sort(), ['Source','Source','Target']);
  assert.equal(view.reverse.get(rowKey('table','DS_DEMO','B','SAME')).length,1);
  const member = view.links.get(rowKey('project','P'));
  assert.deepEqual(member.map(link => [link.reference.name,link.resolution.status]),
    [['JB','available'],['ABSENT','missing'],[null,'unknown'],[null,'unknown']]);
  assert.equal(view.reverse.get(rowKey('job','JB'))[0].role,'Project membership');
  assert.equal(view.reverse.get(rowKey('workflow','WF')).length,2);
  assert.equal(view.reverse.get(rowKey('dataflow','DF_A'))[0].role,'Call');
  const df = view.definitions.get(rowKey('dataflow','DF_A'));
  assert.equal(df.edges.length, 1);
  assert.equal(df.edges[0].source, df.nodes[0].id);
  assert.equal(df.edges[0].target, df.nodes[1].id);
  const selected = new Set([rowKey('project','P')]);
  const closure = suggestedDependencies(view,selected);
  assert.ok(closure.additions.includes(rowKey('job','JB')));
  assert.equal(closure.additions.filter(id => id === rowKey('workflow','WF')).length,1);
  const payload = JSON.parse(previewContext(snapshot,selected,new Set(closure.additions),view).text);
  assert.ok(payload.unresolvedReferences.some(ref => ref.name === 'ABSENT'));
  const pruned = catalogView(await removeDefinition(snapshot,exact));
  assert.equal(supportedTarget(pruned,{kind:'definition',id:exact}),false);
  assert.equal(pruned.reverse.has(exact),false);
  assert.equal(pruned.unresolved.get(exact).length,3);
});

test('WS-13–14: old null membership remains null until approved reimport and explicit version decision', async () => {
  const next = await extract(proj);
  const older = await extract('<DIProject name="P"><DIJobRef/><DIJobRef/><DIJobRef/><DIJobRef/></DIProject>');
  const base = await approve(newCatalog('Legacy fixture'),older);
  const old = await readSnapshot(await serializeSnapshot(base));
  assert.deepEqual(old.records[0].content.members.map(member=>member.name),[null,null,null,null]);
  const proposed = await prepareReview(old,next.candidates);
  assert.equal(proposed.groups[0].status,'changed');
  const kept = await commitReview(old,proposed,new Map(),true);
  assert.equal(kept.conflicts.length,1);
  const updated = await commitReview(old,proposed,new Map([[rowKey('project','P'),'use:'+next.candidates[0].fingerprint]]),true);
  assert.equal(updated.records[0].content.members[0].name,'JB');
  assert.equal(old.records[0].content.members[0].name,null);
  const legacy = await readSnapshot(await readFile(new URL('fixtures/catalog-v1.json', import.meta.url),'utf8'));
  assert.equal(legacy.schemaVersion,1);
  assert.equal(buildHierarchy(catalogView(legacy)).roots[0].count,1);
});

test('WS-15: derive LIST-sized synthetic repository tree and direct reverse index without registering references', async t => {
  const start = performance.now();
  const datastoreXml = '<DIDatabaseDatastore name="DS_DEMO"/>' + Array.from({ length: 224 }, (_, i) => table('T_'+i,'A')).join('');
  const ds = await approve(newCatalog('Datastores'),await extract(datastoreXml));
  assert.equal(buildHierarchy(catalogView(ds)).groups.get('DS_DEMO').get('A').ids.length,224);
  const dfXml = Array.from({ length: 231 }, (_, i) => flow('DF_'+i,'A')).join('') +
    Array.from({ length: 520 }, (_, i) => table(i ? 'T_'+i : 'SAME','A')).join('') +
    Array.from({ length: 24 }, (_, i) => job('JB_'+i,call('Dataflow','DF_'+i))).join('') +
    [0,1].map(group => '<DIProject name="PJ_'+group+'">' + Array.from({length: group ? 10 : 11},(_,i) => '<DIJobRef name="JB_'+(group*11+i)+'"/>').join('')+'</DIProject>').join('');
  const second = await approve(newCatalog('Dataflows'),await extract(dfXml));
  const imported = performance.now();
  const view = catalogView(second);
  const hierarchy = buildHierarchy(view);
  const indexed = performance.now();
  const groups = Object.fromEntries(hierarchy.roots.map(row=>[row.label,row.count]));
  assert.deepEqual([groups.Projects,groups.Jobs,groups.Workflows,groups['Data Flows'],groups.Datastores],[2,24,0,231,0]);
  assert.equal(hierarchy.groups.get('DS_DEMO').get('A').ids.length,520);
  assert.equal([...view.occurrences.values()].filter(link => link.role === 'Project membership' && link.resolution.status === 'available').length,21);
  assert.equal(view.reverse.get(rowKey('table','DS_DEMO','A','SAME')).length,231);
  const hits = view.hits.filter(hit => hit.search.includes('t_419'));
  assert.equal(hits.filter(hit => hit.field === undefined).length,1);
  t.diagnostic(`LIST-sized synthetic pair: import ${Math.round(imported-start)} ms, tree/index ${Math.round(indexed-imported)} ms, scoped search ${(performance.now()-indexed).toFixed(1)} ms.`);
});
