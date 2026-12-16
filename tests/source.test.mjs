import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { JSDOM } from 'jsdom';
import { indexDocument } from '../src/source/index.ts';
import { makeDiagram } from '../src/layout.ts';
import { scanSource } from '../src/source/positions.ts';
import { fromHost, fromPreview } from '../src/source/messages.ts';

globalThis.DOMParser = new JSDOM().window.DOMParser;
const sample = readFileSync(new URL('fixtures/reference-only.xml', import.meta.url), 'utf8');
const body = sample.slice(sample.indexOf('<DIDataflow'), sample.indexOf('</DIDataflow>') + '</DIDataflow>'.length);

test('UTF-16 structural ranges, comments, namespaces, CDATA, quoted > and empty tags', () => {
  const xml = '<DataIntegratorExport xmlns:p="urn:t">\r\n<!-- <DIJob/> -->\r\n<DIJob\r\n name="𠮷 &amp; >"><p:x><![CDATA[<tag/>]]></p:x></DIJob>\r\n<DIWorkflow name="W"/></DataIntegratorExport>';
  const index = indexDocument(xml, 'a', 3);
  const job = index.destination(xml.indexOf('𠮷'));
  const ref = index.range(job);
  assert.equal(xml.slice(ref.start, ref.openEnd), '<DIJob\r\n name="𠮷 &amp; >">');
  assert.equal(ref.end, xml.indexOf('</DIJob>') + 8);
  assert.equal(index.destination(xml.indexOf('<DIJob/>')), undefined);
  assert.equal(index.destination(ref.end), undefined);
  assert.deepEqual(index.destination(xml.indexOf('<tag/>')), job);
  assert.equal(index.destination(xml.indexOf('p:x')).id, job.id);
  const workflow = index.range(index.destination(xml.indexOf('<DIWorkflow')));
  assert.equal(xml.slice(workflow.start, workflow.end), '<DIWorkflow name="W"/>');
  assert.equal(workflow.version, 3);
  assert.equal(workflow.document, 'a');
  assert.equal(workflow.ordinal, 1);
  for (const bad of ['<!DOCTYPE test><test/>', '<a><b/></x>', '<a>', '<a/><b/>', '<a x="unterminated>']) {
    assert.throws(() => scanSource(bad, 'a', 1));
  }
});

test('same-named mappings are scoped to each flow and reindexed across edits and reordering', () => {
  const extra = body.replace('DF_CATALOG', 'SECOND');
  const xml = sample.replace(body, body + extra);
  const index = indexDocument(xml, 'a', 1);
  const projection = xml.indexOf('<DIExpression');
  const target = index.destination(projection);
  assert.deepEqual(index.destination(xml.indexOf('ui_mapping_text')), target);
  assert.deepEqual(index.destination(xml.indexOf('DISPLAY_NAME')), target);
  assert.equal(index.range(target).start, projection);
  assert.equal(index.range({ ...target, part: 'Metadata' }).start, xml.indexOf('<DIAttribute name='));
  const second = index.destination(xml.indexOf('DISPLAY_NAME', xml.indexOf('SECOND')));
  assert.notEqual(second.id, target.id);
  assert.equal(second.field, 0);
  const changed = xml.replace(body + extra, '\n\n' + extra + body);
  const next = indexDocument(changed, 'a', 4);
  const restored = next.restore(index.identity(target));
  assert.equal(next.range(restored).start, changed.indexOf('<DIExpression', changed.indexOf('<DIDataflow name="DF_CATALOG"')));
  assert.equal(next.range(restored).version, 4);
  assert.throws(() => indexDocument(xml.replace('</DIQuery>', ''), 'a', 2));
  const mismatch = indexDocument(xml.replace('<DIProjection>', '<DIProjection><DIExpression/>'), 'a', 3);
  assert.equal(mismatch.range(target), undefined);
  assert.equal(mismatch.destination(xml.indexOf('DISPLAY_NAME')).field, undefined);
});

test('steps, nested catches, workflow calls, node instances, table columns and clauses map to their own elements', () => {
  const index = indexDocument(sample, 'x', 1);
  for (const tag of ['DIJob','DICallStep','DIDataflow','DIDatabaseTableSource','DIQuery','DIDatabaseTableTarget','DITable','DIColumn']) {
    const start = sample.indexOf('<' + tag + (tag === 'DIQuery' ? '>' : ' '));
    assert.ok(start >= 0);
    assert.equal(index.range(index.destination(start)).start, start);
  }
  for (const [tag, part] of [['DIFrom','FROM'], ['DIWhere','WHERE'], ['DIOrderBys','ORDER BY']]) {
    const offset = sample.indexOf('<' + tag + '>');
    const dest = index.destination(offset);
    assert.equal(dest.part, part);
    assert.equal(index.range(dest).start, offset);
    assert.equal(index.range({ id: dest.id, part }).start, offset);
  }
  const xml = '<DataIntegratorExport><DIWorkflow name="W"><DISteps><DITryStep><DISteps><DICallStep calledObjectType="Workflow" name="missing"/></DISteps><DICatch><DISteps><DIScript/></DISteps></DICatch></DITryStep></DISteps></DIWorkflow></DataIntegratorExport>';
  const flow = indexDocument(xml, 'x', 2);
  for (const tag of ['DIWorkflow','DITryStep','DICallStep','DICatch','DIScript']) {
    const start = xml.indexOf('<' + tag);
    assert.equal(flow.range(flow.destination(start)).start, start);
  }
  assert.equal(flow.model.definitions[0].steps[0].steps[0].outcome.status, 'missing');
});

test('extended control steps and Merge retain scoped source ranges and exact graph relationships', () => {
  const xml = readFileSync(new URL('fixtures/extended-viewer.xml', import.meta.url), 'utf8');
  const index = indexDocument(xml, 'extended', 4);
  const job = index.model.definitions.find(def => def.kind === 'job');
  const graph = makeDiagram(job, index.model.definitionsById, index.details);
  const id = label => graph.nodes.find(node => node.label === label).id;
  for (const [tag, label] of [['DIParallelStep', 'Parallel'], ['DIIfStep', 'If'], ['DIElse', 'DIElse'], ['DICatch', 'Catch']]) {
    const start = xml.indexOf('<' + tag + '>');
    const destination = index.destination(start);
    assert.equal(destination.id, id(label));
    assert.equal(index.range(destination).start, start);
  }
  const script = index.destination(xml.indexOf('UPDATE LAB.SCRIPT_REVIEW'));
  assert.equal(script.id, id('Else task'));
  assert.equal(index.owners.get(script.id), job.id);
  assert.equal(index.range(script).tag, 'DIScript');
  assert.match(index.details.get(script.id).script.source, /STATUS = \\'DONE\\'/);
  assert.ok(graph.edges.some(edge => edge.source === id('Parallel') && edge.target === id('If') && edge.branch === 'Member'));
  assert.ok(!graph.edges.some(edge => edge.source === id('Derived task') && edge.target === id('If')));
  const flow = index.model.definitions.find(def => def.kind === 'dataflow');
  const merge = flow.nodes.find(node => node.kind === 'merge');
  assert.equal(index.range({ id: merge.id }).start, xml.indexOf('<DITransformCall name="Merge"'));
  assert.deepEqual(merge.inputs.map(port => [port.label, port.status]), [['LEFT', 'resolved'], ['RIGHT', 'resolved']]);
  assert.deepEqual(index.details.get(merge.id).schemas, [{ label: 'MERGED', fields: [] }]);
  const pivot = index.destination(xml.indexOf('<DITransformCall name="Pivot"'));
  assert.equal(index.details.get(pivot.id).transform, 'Pivot');
  assert.ok(flow.edges.some(edge => edge.source === merge.id && edge.target === pivot.id));
});

test('bridge rejects malformed, foreign, out-of-bounds and stale messages', () => {
  const reveal = { type: 'reveal', origin: 'preview', document: 'a', version: 3, id: 0 };
  assert.ok(fromPreview(reveal, 'a', 3, 2));
  for (const update of [{ origin: 'editor' }, { document: 'b' }, { version: 1 }, { id: 2 }, { id: -1 }, { id: 0.5 }, { type: 'execute' }]) {
    assert.equal(fromPreview({ ...reveal, ...update }, 'a', 3, 2), false);
  }
  const select = { type: 'select', origin: 'editor', document: 'a', version: 3, offset: 1 };
  assert.ok(fromHost(select, 'a', 3, 2));
  for (const update of [{ version: 2 }, { document: 'b' }, { offset: -1 }, { offset: 3 }, { offset: '1' }]) {
    assert.equal(fromHost({ ...select, ...update }, 'a', 3, 2), false);
  }
});

test('annotations, SQL configurations, SQL columns and Case switches resolve to their scoped XML ranges', () => {
  const xml = readFileSync(new URL('fixtures/sql-case-viewer.xml', import.meta.url), 'utf8');
  const index = indexDocument(xml, 'transforms', 1);
  const [merge, routed] = index.model.definitions.filter(def => def.kind === 'dataflow');
  const annotation = index.destination(xml.indexOf('Keep all five inputs'));
  assert.equal(index.owners.get(annotation.id), merge.id);
  assert.equal(index.range(annotation).start, xml.indexOf('<DIAnnotation name="Review note"'));
  const sql = index.destination(xml.indexOf('PostgreSQL'));
  assert.deepEqual(sql, { id: merge.nodes[0].id, part: 'SQL configuration', entry: 1 });
  assert.equal(index.range(sql).start, xml.indexOf('<SQLText database_type="PostgreSQL"'));
  const columnStart = xml.indexOf('<DIElement name="FLAG"', xml.indexOf('<DISchema name="ONE"'));
  const column = index.destination(columnStart);
  assert.deepEqual(column, { id: sql.id, part: 'Column', field: 1 });
  assert.equal(index.range(column).start, columnStart);
  const branch = index.destination(xml.indexOf('COMPARE.SCORE &gt; 5', xml.indexOf('<DICase>')));
  assert.deepEqual(branch, { id: routed.nodes[1].id, part: 'Case branch', entry: 1 });
  assert.deepEqual(index.destination(xml.indexOf('name="Case_EXTEND" value=')), branch);
  assert.equal(index.range(branch).start, xml.indexOf('<DISwitch label="EXTEND"'));
  const moved = xml.replace('<DataIntegratorExport>', '<DataIntegratorExport>\r\n<!-- unsaved edit -->\r\n');
  const next = indexDocument(moved, 'transforms', 2);
  for (const [destination, opening] of [[annotation, '<DIAnnotation name="Review note"'], [sql, '<SQLText database_type="PostgreSQL"'], [branch, '<DISwitch label="EXTEND"']]) {
    const relocated = next.range(next.restore(index.identity(destination)));
    assert.equal(relocated.start, moved.indexOf(opening));
    assert.equal(relocated.version, 2);
  }
});

test('GROUP BY UI metadata is navigable without guessing the group expression grammar', () => {
  const unknown = sample.replace('<DISelect>', '<DISelect><CustomGroupingOption/>');
  const fallback = indexDocument(unknown, 'doc', 1);
  assert.equal(fallback.destination(unknown.indexOf('CustomGroupingOption')).part, 'SELECT');
  const xml = sample.replace('<DISelect>', '<DIUIOptions><DIAttribute name="ui_group_by_text" value="ITEM.SHORT_NAME"/></DIUIOptions><DISelect>');
  const index = indexDocument(xml, 'doc', 1);
  const destination = index.destination(xml.indexOf('ui_group_by_text'));
  assert.equal(destination.part, 'GROUP BY');
  assert.equal(index.range(destination).tag, 'DIAttribute');
  assert.equal(index.model.definitions[1].nodes[1].query.clauses['GROUP BY'].state, 'unsupported');
});

test('job defaults and declarations follow their own job scope and withhold protected values', () => {
  const global = name => `<DIElement name="${name}" paramType="GLOBAL" datatype="VARCHAR" size="3"/>`;
  const job = (name, value, extra = '') => `<DIJob name="${name}">
    <DIVariables>${global('$FLAG')}${global('$PASSWORD')}</DIVariables>
    <DIParameters><DIElement name="$COUNT" datatype="INT" paramType="IN"/></DIParameters>
    <DIAttributes><DIAttribute name="job_GV_$FLAG" value="'${value}'"/><DIAttribute name="job_GV_$PASSWORD" value="'XYZ'"/>${extra}</DIAttributes>
  </DIJob>`;
  const xml = '<DataIntegratorExport>' + job('ONE', 'ABC') + job('TWO', 'DEF')
    + job('THREE', 'GHI', '<DIAttribute name="job_GV_$FLAG" value="\'JKL\'"/>') + '</DataIntegratorExport>';
  const index = indexDocument(xml, 'variables', 1);
  const [one, two, three] = index.model.definitions;
  assert.equal(index.variables.get(one.id)[0].value, 'ABC');
  assert.equal(index.variables.get(two.id)[0].value, 'DEF');
  assert.equal(index.variables.get(three.id)[0].value, undefined);
  assert.equal(index.variables.get(one.id)[1].value, undefined);
  assert.equal(index.variables.get(one.id)[2].scope, 'IN');
  const value = index.destination(xml.indexOf("'DEF'"));
  assert.deepEqual(value, { id: two.id, part: 'Job default', field: 0 });
  const declaration = index.range({ ...value, part: 'Variable' });
  assert.equal(declaration.start, xml.indexOf('<DIElement name="$FLAG"', xml.indexOf('<DIJob name="TWO"')));
  assert.equal(index.range({ ...value, field: 1 }), undefined);
  const moved = xml.replace('<DIJob name="TWO"', '\r\n<DIJob name="TWO"');
  const next = indexDocument(moved, 'variables', 2);
  assert.equal(next.range(next.restore(index.identity(value))).start, index.range(value).start + 2);
});

test('the authorized primary export exposes six job defaults with corresponding XML ranges', {
  skip: !process.env.BODS_VARIABLE_REFERENCE_DIR,
}, () => {
  const xml = readFileSync(join(process.env.BODS_VARIABLE_REFERENCE_DIR, 'CHARACTERISTICS_ALL.xml'), 'utf8');
  const index = indexDocument(xml, 'primary', 1);
  const [id, variables] = [...index.variables][0];
  assert.equal(variables.length, 6);
  assert.ok(variables.every(({ scope, value }, field) => scope === 'GLOBAL' && value?.length === 3
    && index.range({ id, field, part: 'Variable' })?.tag === 'DIElement'
    && index.range({ id, field, part: 'Job default' })?.tag === 'DIAttribute'));
});
