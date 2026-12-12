import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { JSDOM } from 'jsdom';
import { parseWorkspace } from '../src/bods/parse.ts';
import { layoutDiagram, makeDiagram } from '../src/layout.ts';

globalThis.DOMParser = new JSDOM().window.DOMParser;
const xml = (body) => `<DataIntegratorExport repositoryVersion="14.4.0.0000" productVersion="14.4.0.565">${body}</DataIntegratorExport>`;
const parse = (body) => parseWorkspace(Buffer.from(xml(body))).model;
const sample = () => parseWorkspace(readFileSync(new URL('fixtures/viewer.xml', import.meta.url))).model;
const flowXml = (name, nodes) => `<DIDataflow name="${name}"><DITransforms>${nodes}</DITransforms></DIDataflow>`;
const texts = (entries) => entries.map(({ text }) => text.state === 'visible' ? text.text : text.state);
const findFlow = (model, name) => model.definitions.find((definition) => definition.kind === 'dataflow' && definition.label === name);

test('resolves exact ordered reference identities for file and database sources, Merge and both targets', () => {
  const model = sample();
  const flow = findFlow(model, 'DF_ORDERS');
  const [databaseTarget, fileTarget, query, merge, fileSource, source] = flow.nodes;
  assert.deepEqual(flow.edges.map(({ source, target }) => [source, target]), [
    [merge.id, databaseTarget.id], [merge.id, fileTarget.id],
    [source.id, query.id], [fileSource.id, query.id], [query.id, merge.id], [fileSource.id, merge.id],
  ]);
  assert.deepEqual(merge.inputs.map(({ label }) => label), ['QR_ORDERS', 'SRC_FILE']);
  assert.deepEqual(query.inputs.map(({ sourceId }) => sourceId), [source.id, fileSource.id]);
  assert.equal(fileTarget.metadata.targetId, fileSource.metadata.targetId);
  assert.equal(databaseTarget.metadata.owner, 'REPORTING');
  assert.equal(model.definitionsById.get(databaseTarget.metadata.targetId).fields[0].name, 'NET_AMOUNT');
  assert.equal(model.definitionsById.get(source.metadata.targetId).fields[0].key, 'Primary');
  assert.equal(model.definitionsById.get(source.metadata.targetId).fields[1].size, '40');
  assert.deepEqual(source.properties, [{ name: 'array_fetch_size', value: '250' }]);
  assert.equal(merge.fields.length, 0);
  assert.ok(model.diagnostics.some(({ code, nodeId }) => code === 'SCHEMA_UNAVAILABLE' && nodeId === merge.id));
  const layout = layoutDiagram(makeDiagram(flow, model.definitionsById));
  assert.equal(layout.hasCycle, false);
  for (const edge of flow.edges) assert.ok(layout.positions.get(edge.source).x < layout.positions.get(edge.target).x);
});

test('displays decoded projection, literal spacing, FROM, WHERE and sort text', () => {
  const { query } = findFlow(sample(), 'DF_ORDERS').nodes[2];
  assert.equal(query.paired, true);
  assert.deepEqual(query.fields.map(({ name }) => name), ['ORDER_ID', 'CUSTOMER_NAME', 'LABEL']);
  assert.deepEqual(query.mappings.map(({ projection }) => projection.text), [
    'SRC_ORDERS.ORDER_ID', 'rtrim_blanks(SRC_ORDERS.CUSTOMER_NAME)', "' A & B  '",
  ]);
  assert.ok(query.mappings.every(({ inconsistent }) => !inconsistent));
  assert.deepEqual(texts(query.clauses.FROM.entries), ['SRC_ORDERS', 'SRC_FILE']);
  assert.deepEqual(texts(query.clauses.WHERE.entries), ['SRC_ORDERS.ORDER_ID = SRC_FILE.ORDER_ID AND\nSRC_ORDERS.ORDER_ID > 0']);
  assert.equal(query.clauses['ORDER BY'].entries[0].direction, 'DESC');
  assert.equal(query.clauses['GROUP BY'].state, 'absent');
});

test('draws supported control order and separate Try/Catch without inventing a branch merge', () => {
  const model = sample();
  const job = model.definitions.find(({ kind }) => kind === 'job');
  const [prep, attempt, handler] = job.steps;
  const diagram = makeDiagram(job, model.definitionsById);
  assert.equal(diagram.vertical, true);
  assert.deepEqual(diagram.edges.map(({ source, target, branch }) => [source, target, branch]), [
    [prep.id, attempt.id, undefined], [attempt.id, handler.id, 'Catch'],
    [attempt.id, attempt.steps[0].id, 'Try'], [handler.id, handler.steps[0].id, undefined],
  ]);
  assert.deepEqual(prep.actions, ['Assignment']);
  assert.equal(job.fields[0].parameter, 'GLOBAL');
  const layout = layoutDiagram(diagram);
  assert.equal(layout.positions.size, 5);
  assert.ok(layout.positions.get(prep.id).y < layout.positions.get(attempt.id).y);
});

test('leaves missing and duplicate references unresolved and never resolves into another dataflow', () => {
  const source = (name) => `<DIDatabaseTableSource><DIOutputView name="${name}"/></DIDatabaseTableSource>`;
  const model = parse(flowXml('FIRST', `
      <DIFileTarget><DIInputView name="DUP"/><DIInputView name="ONLY_OTHER"/><DIInputView name="ok"/><DIInputView name="ok"/></DIFileTarget>
      ${source('ok')}${source('DUP')}${source('DUP')}
      <DIOther><DIInputView name="ok"/><DIOutputView name="DECLARED"/><DIExpression><DIOutputView name="NESTED"/></DIExpression></DIOther>
      <DIFileTarget><DIInputView name="DECLARED"/><DIInputView name="NESTED"/></DIFileTarget>`) + flowXml('SECOND', source('ONLY_OTHER')));
  const first = findFlow(model, 'FIRST');
  assert.deepEqual(first.nodes[0].inputs.map(({ status }) => status), ['ambiguous', 'missing', 'resolved', 'resolved']);
  assert.deepEqual(first.nodes[5].inputs.map(({ status }) => status), ['resolved', 'missing']);
  assert.equal(first.edges.length, 4);
  assert.equal(new Set(first.edges.map(({ inputId }) => inputId)).size, 4);
  assert.equal(model.diagnostics.filter(({ code }) => code === 'PORT_DUPLICATE').length, 1);
});

test('shows separate schema and projection for mismatches, flags differing UI text and unsupported clauses', () => {
  const mismatch = '<DIElement name="A"><DIAttributes><DIAttribute name="ui_mapping_text" value="SRC.A"/></DIAttributes></DIElement>';
  const countMismatch = `<DIQuery><DISchema name="FIRST">${mismatch}<DIElement name="B"/></DISchema>
    <DISelect><DIProjection><DIExpression expr="NULL"/></DIProjection></DISelect></DIQuery>`;
  const textMismatch = `<DIQuery><DISchema name="SECOND">${mismatch}</DISchema>
    <DISelect><DIProjection><DIExpression expr="lookup_ext(REF_TABLE, SRC.A)"><FUNCTION_CALL name="lookup_ext"><DITableSpec name="REF_TABLE"/></FUNCTION_CALL></DIExpression></DIProjection>
    <DIFrom><DIUnverifiedJoin><DITableSpec name="SRC"/></DIUnverifiedJoin></DIFrom>
    <DIGroupExample/></DISelect></DIQuery>`;
  const model = parse(flowXml('TEST_FLOW', countMismatch + textMismatch));
  const [first, second] = model.definitions[0].nodes;
  assert.equal(first.query.paired, false);
  assert.equal(first.query.mappings[0].projection, undefined);
  assert.deepEqual(texts(first.query.clauses.SELECT.entries), ['NULL']);
  assert.equal(second.query.paired, true);
  assert.equal(second.query.mappings[0].inconsistent, true);
  assert.equal(second.query.mappings[0].projection.text, 'lookup_ext(REF_TABLE, SRC.A)');
  assert.deepEqual(second.inputs.map(({ label }) => label), ['SRC']);
  assert.equal(second.query.clauses.FROM.state, 'unsupported');
  assert.equal(second.query.clauses['GROUP BY'].state, 'unsupported');
  assert.equal(second.query.clauses.WHERE.state, 'absent');
});

test('keeps credentials, connection settings, paths and script values outside the display model', () => {
  const model = sample();
  assert.ok(!JSON.stringify(model).includes('WITHHELD'));
  const configured = '<DIDatabaseDatastore name="DS_LOCAL"><DIAttributes><DIAttribute name="password" value="DUMMY_CREDENTIAL_VALUE"/></DIAttributes></DIDatabaseDatastore>';
  const projection = `<DIQuery><DISchema name="QR"><DIElement name="FIELD"/></DISchema><DISelect><DIProjection>
    <DIExpression expr="'DUMMY_CREDENTIAL_VALUE'"/>
    <DIExpression expr="'/WITHHELD_PATH'"/>
    </DIProjection></DISelect></DIQuery>`;
  const blocked = parse(configured + flowXml('F', projection));
  assert.deepEqual(texts(blocked.definitions[1].nodes[0].query.clauses.SELECT.entries), ['protected', 'protected']);
  assert.ok(!JSON.stringify(blocked).includes('DUMMY_CREDENTIAL_VALUE'));
});

test('associates 224 synthetic tables with a datastore and resolves only unique qualified table identities', () => {
  const tables = Array.from({ length: 224 }, (_, index) =>
    `<DITable name="TABLE_${index}" datastore="DS_224" owner="${index < 100 ? 'OWNER_A' : 'OWNER_B'}" database="DUMMY_DATABASE">
    <DIColumn name="ID" datatype="INT" nullable="false"/><DIPrimaryKey><DIPrimaryKeyColumn name="ID"/></DIPrimaryKey></DITable>`).join('');
  const model = parse('<DIDatabaseDatastore name="DS_224"/>' + tables);
  const [datastore] = model.definitions;
  assert.equal(datastore.label, 'DS_224');
  assert.equal(datastore.tableIds.length, 224);
  assert.equal(datastore.tableIds.filter((id) => model.definitionsById.get(id).owner === 'OWNER_A').length, 100);
  assert.equal(model.definitionsById.get(datastore.tableIds[223]).fields[0].key, 'Primary');

  const duplicates = parse('<DIDatabaseDatastore name="DS_224"/>' + tables
    + '<DITable name="TABLE_0" datastore="DS_224" owner="OWNER_A" database="OTHER_DATABASE"/>'
    + flowXml('F', '<DIDatabaseTableSource tableName="TABLE_0" datastoreName="DS_224" ownerName="OWNER_A"/>'
      + '<DIDatabaseTableSource tableName="TABLE_0" datastoreName="DS_224" ownerName="OWNER_A" database="DUMMY_DATABASE"/>'
      + '<DIDatabaseTableSource tableName="TABLE_0" datastoreName="DS_224" ownerName="OWNER_B"/>'));
  assert.deepEqual(findFlow(duplicates, 'F').nodes.map(({ metadata }) => metadata.status), ['ambiguous', 'resolved', 'missing']);
});

const indices = [1, 2, 3, 4];

test('matches all 48 primary reference roles and all 1,568 synthetic mapping values', () => {
  const source = (alias) => `<DIDatabaseTableSource><DIOutputView name="${alias}"/></DIDatabaseTableSource>`;
  const db = (name, input) => `<DIDatabaseTableTarget tableName="${name}"><DIInputView name="${input}"/></DIDatabaseTableTarget>`;
  const target = (name, input) => `<DIFileTarget formatName="${name}"><DIInputView name="${input}"/></DIFileTarget>`;
  const query = (name, inputs, count) => {
    const fields = Array.from({ length: count }, (_, i) => `FIELD_${i}`);
    const schema = fields.map((field) => `<DIElement name="${field}"><DIAttributes><DIAttribute name="ui_mapping_text" value="${inputs[0]}.${field}"/></DIAttributes></DIElement>`).join('');
    const projection = fields.map((field) => `<DIExpression expr="${inputs[0]}.${field}"/>`).join('');
    return `<DIQuery><DISchema name="${name}">${schema}</DISchema><DISelect><DIProjection>${projection}</DIProjection>
      ${inputs.map((input) => `<DIFrom><DITableSpec name="${input}"/></DIFrom>`).join('')}</DISelect></DIQuery>`;
  };
  const transform = [
    query('RANK_ROWS', ['SORT_ROWS'], 57), query('ATTR_RANK', ['ATTR_SORT'], 57), source('VALUES'), query('VALUES_KEYS', ['VALUES'], 57),
    query('ATTR_CURRENT', ['ATTR_RANK'], 57), query('ATTR_SORT', ['ATTR'], 57),
    query('VALUES_JOIN', ['ATTR_CURRENT', 'VALUES_KEYS'], 57), query('ATTR_CANDIDATE', ['ATTR_CURRENT'], 57),
    '<DITransformCall name="Merge"><DIInputView name="ATTR_CANDIDATE"/><DIInputView name="VALUES_JOIN"/><DISchema name="Merge"/></DITransformCall>',
    query('SORT_ROWS', ['Merge'], 57), query('TRANSFORMED', ['RANK_ROWS'], 52), source('ATTR'),
    ...indices.flatMap((n) => [db(`OUT_A${n}`, `Q_A${n}`), query(`Q_A${n}`, ['TRANSFORMED'], 57)]),
  ];
  const cleanse = indices.flatMap((n) => [db(`OUT_B${n}`, `Q_B${n}`), query(`Q_B${n}`, [`IN_B${n}`], 57), source(`IN_B${n}`)]);
  const preload = indices.flatMap((n) => [
    db(`OUT_C${n}`, `Q_C${n}`), target(`FORMAT_${n}`, `CSV_${n}`), query(`Q_C${n}`, [`BATCH_${n}`], 47),
    query(`CSV_${n}`, [`Q_C${n}`], 47), query(`BATCH_${n}`, [`IN_C${n}`], 57), source(`IN_C${n}`),
  ]);
  const model = parse(flowXml('A', transform.join('')) + flowXml('B', cleanse.join('')) + flowXml('C', preload.join('')));
  const expected = [
    [
      'ATTR>ATTR_SORT', 'ATTR_SORT>ATTR_RANK', 'ATTR_RANK>ATTR_CURRENT', 'VALUES>VALUES_KEYS',
      'ATTR_CURRENT>VALUES_JOIN', 'VALUES_KEYS>VALUES_JOIN', 'ATTR_CURRENT>ATTR_CANDIDATE',
      'ATTR_CANDIDATE>Merge', 'VALUES_JOIN>Merge', 'Merge>SORT_ROWS', 'SORT_ROWS>RANK_ROWS', 'RANK_ROWS>TRANSFORMED',
      ...indices.flatMap((n) => [`TRANSFORMED>Q_A${n}`, `Q_A${n}>OUT_A${n}`]),
    ],
    indices.flatMap((n) => [`IN_B${n}>Q_B${n}`, `Q_B${n}>OUT_B${n}`]),
    indices.flatMap((n) => [`IN_C${n}>BATCH_${n}`, `BATCH_${n}>Q_C${n}`, `Q_C${n}>OUT_C${n}`, `Q_C${n}>CSV_${n}`, `CSV_${n}>FORMAT_${n}`]),
  ];
  let verifiedFields = 0;
  model.definitions.forEach((flow, index) => {
    const names = new Map(flow.nodes.map(({ id, label }) => [id, label]));
    assert.deepEqual(flow.edges.map(({ source, target }) => `${names.get(source)}>${names.get(target)}`).sort(), expected[index].sort());
    for (const node of flow.nodes.filter(({ query }) => query)) {
      const upstream = flow.edges.find(({ inputId }) => inputId === node.inputs[0].id);
      for (const [ordinal, mapping] of node.query.mappings.entries()) {
        const name = node.query.fields[ordinal].name;
        assert.equal(mapping.projection.text, `${names.get(upstream.source)}.${name}`);
        assert.equal(mapping.ui.text, mapping.projection.text);
        verifiedFields++;
      }
    }
  });
  assert.deepEqual(model.definitions.map(({ nodes, edges }) => [nodes.length, edges.length]), [[20, 20], [12, 8], [24, 20]]);
  assert.equal(verifiedFields, 1568);
});
