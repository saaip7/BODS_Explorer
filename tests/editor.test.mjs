import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';
import { openMappingEditor, openTrial, stageMappings } from '../src/bods/editor.ts';
import { parseWorkspace } from '../src/bods/parse.ts';

const dom = new JSDOM().window;
globalThis.DOMParser = dom.DOMParser;
globalThis.XMLSerializer = dom.XMLSerializer;
const bytes = readFileSync(new URL('fixtures/mapping-lab.xml', import.meta.url));
const parse = (text = bytes) => parseWorkspace(Buffer.from(text));
const alter = (from, to) => parse(bytes.toString().replace(from, to));
function edit(workspace, queryIndex, index, replacement) {
  const flow = workspace.model.definitions.find(f => f.kind === 'dataflow');
  return { flow: flow.id, query: flow.nodes[queryIndex].id, index, replacement };
}

test('trial export is bound to exact reviewed bytes, including no-op exports', async () => {
  const original = parse();
  const trial = await openTrial(original);
  assert.ok(trial);
  assert.deepEqual(Buffer.from(trial([]).workspace.originalBytes), bytes);
  assert.equal(await openTrial(alter('QR_FIRST', 'QR_OTHER')), null);
  for (const extra of [' ', '<DIDatabaseDatastore/>', '<Unknown password="synthetic"/>']) {
    assert.equal(await openTrial(alter('</DataIntegratorExport>', extra + '</DataIntegratorExport>')), null);
  }
});

test('the four distributed native-test candidates match independent single-field exports', async () => {
  const original = parse();
  const trial = await openTrial(original);
  for (const [name, index, value] of [
    ['column', 0, 'S.OTHER_ID'], ['zero', 0, '0'], ['empty', 1, "''"], ['null', 1, 'NULL'],
  ]) {
    const expected = readFileSync(new URL('fixtures/trial-' + name + '_modified.xml', import.meta.url));
    const result = trial([edit(original, 1, index, value)]);
    assert.deepEqual(Buffer.from(result.workspace.originalBytes), expected);
    assert.equal(await openTrial(parse(expected)), null);
  }
});

test('multiple scoped changes round-trip with unchanged topology, field metadata and unrelated expressions', () => {
  const original = parse();
  const before = original.document.cloneNode(true);
  const edits = [edit(original, 1, 0, 'S.OTHER_ID'), edit(original, 2, 1, 'S.ALT_LABEL')];
  const result = stageMappings(original, edits);
  const reopened = parse(result.workspace.originalBytes);
  assert.deepEqual(reopened.model.inventory, original.model.inventory);
  const [flow] = reopened.model.definitions;
  const old = original.model.definitions[0];
  assert.deepEqual(flow.edges, old.edges);
  assert.deepEqual(flow.nodes.map(n => n.fields), old.nodes.map(n => n.fields));
  assert.deepEqual(flow.nodes.slice(1).map(n => n.query.mappings.map(m => m.ui.text)), [['S.OTHER_ID','S.LABEL'], ['S.ID','S.ALT_LABEL']]);
  assert.deepEqual(result.changes.map(c => [c.queryName,c.fieldName]), [['QR_FIRST','ID'],['QR_SECOND','LABEL']]);
  assert.equal(original.document.isEqualNode(before), true);
  assert.deepEqual(Buffer.from(original.originalBytes), bytes);
});

test('all synthetic replacement forms have matching typed trees', async () => {
  const original = parse();
  const trial = await openTrial(original);
  for (const [index, value, expected] of [[0,'0','<CONSTANT value="0" datatype="INT"/>'],[1,"''",'<CONSTANT value="" datatype="VARCHAR" size="0"/>'],[0,'NULL','<CONSTANT_NULL/>'],[1,'S.ALT_LABEL','<COLUMN_REFERENCE qualifier1="S" column="ALT_LABEL"/>']]) {
    const {workspace} = trial([edit(original,1,index,value)]);
    const expr = workspace.document.querySelectorAll('DIExpression')[index];
    assert.equal(expr.getAttribute('expr'),value);
    assert.equal(new XMLSerializer().serializeToString(expr.firstElementChild), expected);
  }
});

const reference = readFileSync(new URL('fixtures/reference-only.xml', import.meta.url), 'utf8');
const linked = readFileSync(new URL('fixtures/target-mappings.xml', import.meta.url), 'utf8');

test('omitted or blank Query nullability uses verified destination constraints and synchronizes both mappings', async () => {
  for (const data of [linked, linked.replace('name="CLEAN_NAME"', 'name="CLEAN_NAME" nullable=""')]) {
    const original = parse(data);
    const editor = await openMappingEditor(original);
    assert.equal(editor.fileIssue, undefined);
    const changes = [edit(original, 1, 0, 'ITEM.FULL_NAME'), edit(original, 1, 1, 'ITEM.SHORT_NAME')];
    const result = editor.stage(changes);
    assert.ok(result.changes.every(change => change.syncTable));
    const reopened = parse(result.workspace.originalBytes);
    const doc = reopened.document;
    const schema = doc.querySelectorAll('DIQuery > DISchema > DIElement');
    const projection = doc.querySelectorAll('DIProjection > DIExpression');
    const table = doc.querySelectorAll('DIColumn > DIProperties > DIAttribute');
    for (const [i, { replacement }] of changes.entries()) {
      assert.equal(schema[i].getAttribute('nullable'), original.document.querySelectorAll('DIElement')[i].getAttribute('nullable'));
      assert.equal(schema[i].querySelector('DIAttribute').getAttribute('value'), replacement);
      assert.equal(projection[i].getAttribute('expr'), replacement);
      assert.equal(projection[i].firstElementChild.tagName, 'COLUMN_REFERENCE');
      assert.equal(table[i].getAttribute('value'), replacement);
    }
    for (const tag of ['DIWhere', 'DIOrderBys', 'DIDatabaseTableTarget', 'DITable']) {
      assert.ok(doc.querySelector(tag).isEqualNode(original.document.querySelector(tag)));
    }
    const again = await openMappingEditor(reopened);
    assert.equal(again.fileIssue, undefined);
    assert.equal(again.fieldIssue(changes[1]), undefined);
    assert.ok(original.document.isEqualNode(parse(data).document));
  }
});

test('rejects ambiguous writers, stale metadata, mismatched types, uncertain consumers and unverified wrapper trees', async () => {
  const writer = linked.match(/<DIDatabaseTableTarget[\s\S]*?<\/DIDatabaseTableTarget>/)[0];
  for (const data of [
    linked.replace(writer, writer + writer),
    linked.replace('name="LISTING" owner', 'name="UNRELATED" owner'),
    linked.replace('<DIColumn name="DISPLAY_NAME"', '<DIColumn name="OTHER"'),
    linked.replace('<DIColumn name="CLEAN_NAME" datatype="VARCHAR" size="40"', '<DIColumn name="CLEAN_NAME" datatype="VARCHAR" size="20"'),
    linked.replace('<DIProperties><DIAttribute name="ui_mapping_text" value="ITEM.SHORT_NAME"', '<DIProperties><DIAttribute name="ui_mapping_text" value="ITEM.FULL_NAME"'),
    linked.replace(writer, writer + '<DIFileTarget formatName="OUT"><DIInputView name="QR_NAMES"/></DIFileTarget>'),
    linked.replace('type="DI"', 'type="OTHER"'),
    linked.replaceAll('rtrim_blanks', 'lookup'),
    linked.replace('</FUNCTION_CALL>', '<CONSTANT_NULL/></FUNCTION_CALL>'),
    linked.replace('<DIColumn name="CLEAN_NAME" datatype="VARCHAR" size="40" nullable="true"', '<DIColumn name="CLEAN_NAME" datatype="VARCHAR" size="40" nullable="false"'),
  ]) {
    const original = parse(data);
    const editor = await openMappingEditor(original);
    const change = edit(original, 1, 1, 'ITEM.FULL_NAME');
    assert.ok(editor.fileIssue || editor.fieldIssue(change));
    assert.throws(() => editor.stage([change]));
    assert.ok(original.document.isEqualNode(parse(data).document));
  }
});

test('protected settings allow model preview only and never reach XML serialization', async () => {
  const original = parse(linked.replace('<DIJob', '<DIFileTarget filename="synthetic"/><DIJob'));
  const editor = await openMappingEditor(original);
  assert.equal(editor.previewOnly, true);
  const change = edit(original, 1, 1, 'ITEM.FULL_NAME');
  const preview = editor.apply([change]);
  assert.equal(preview.workspace, undefined);
  const query = preview.model.definitionsById.get(change.flow).nodes[1].query;
  assert.equal(query.mappings[1].projection.text, change.replacement);
  assert.equal(query.clauses.SELECT.entries[1].text.text, change.replacement);
  assert.equal(original.model.definitionsById.get(change.flow).nodes[1].query.mappings[1].ui.text, 'rtrim_blanks(ITEM.SHORT_NAME)');
  assert.throws(() => editor.apply([{ ...change, replacement: 'NULL' }]));
  assert.throws(() => editor.stage([change]), /protected configuration/);
  assert.throws(() => stageMappings(original, []), /protected configuration/);
});

test('reference-only editing accepts reopened copies and preserves other clauses, whitespace and topology', async () => {
  const original = parse(reference);
  const editor = await openMappingEditor(original);
  assert.equal(editor.fileIssue, undefined);
  assert.equal(editor.literals, false);
  const change = edit(original, 1, 0, 'ITEM.FULL_NAME');
  assert.equal(editor.fieldIssue(change), undefined);
  assert.equal(editor.fieldIssue({ ...change, index: 1 }), undefined);
  for (const replacement of ["''", 'NULL', '0', 'ITEM.FULL_NAME + 1']) {
    assert.throws(() => editor.stage([{ ...change, replacement }]));
  }
  const reopened = parse(editor.stage([change]).workspace.originalBytes);
  const flow = reopened.model.definitions[1];
  const old = original.model.definitions[1];
  assert.deepEqual(flow.edges, old.edges);
  assert.deepEqual(flow.nodes[1].fields, old.nodes[1].fields);
  assert.equal(reopened.document.querySelector('DIDataflow').getAttribute('description'), '  A & "B"  ');
  assert.equal(flow.nodes[1].query.mappings[0].ui.text, 'ITEM.FULL_NAME');
  for (const selector of ['DIWhere', 'DIOrderBys', 'FUNCTION_CALL', 'DITable']) {
    assert.ok(reopened.document.querySelector(selector).isEqualNode(original.document.querySelector(selector)));
  }
  const again = await openMappingEditor(reopened);
  assert.equal(again.fieldIssue(change), undefined);
  assert.ok(again.stage([{ ...change, replacement: 'ITEM.SHORT_NAME' }]).workspace.document.isEqualNode(original.document));
});

test('a blocked file stays viewable and cannot be downloaded through either transaction path', async () => {
  for (const xml of [
    '<DIDatabaseDatastore/>', '<DSConfigurations/>', '<DIScript/>', '<Unknown/>',
    '<DIAttributes><DIAttribute name="connection_port" value="123"/></DIAttributes>',
    '<DIFileTarget filename="synthetic"/>', '<DIElement value="opaque"/>', '<DIQuery endpoint="private"/>',
    '<DITable><DIColumn><DIProperties><DIAttribute name="ui_mapping_text"/></DIProperties></DIColumn></DITable>',
    '<DIExpression expr="password=synthetic"/>', '<!-- secret=synthetic -->', '<?synthetic instruction?>',
    '<foreign:DIJob xmlns:foreign="urn:example"/>',
  ]) {
    const workspace = parse(reference.replace('</DataIntegratorExport>', xml + '</DataIntegratorExport>'));
    const editor = await openMappingEditor(workspace);
    assert.ok(editor.fileIssue);
    assert.doesNotMatch(editor.fileIssue, /private|opaque|synthetic/);
    assert.throws(() => editor.stage([]));
    assert.throws(() => editor.stage([edit(workspace, 1, 0, 'ITEM.FULL_NAME')]));
  }
});

test('known loader flags travel unchanged and unverified loader content blocks the file', async () => {
  const xml = reference.replace('</DIDatabaseTableTarget>', `
    <DIAttributes><DIAttribute name="ldr_configurations">
      <LDRConfigurations><LDRConfiguration>
        <loader_load_choice>append</loader_load_choice>
        <loader_auto_correct value="false"/>
      </LDRConfiguration></LDRConfigurations>
    </DIAttribute></DIAttributes></DIDatabaseTableTarget>`);
  const original = parse(xml);
  const {workspace} = stageMappings(original, [edit(original, 1, 0, 'ITEM.FULL_NAME')]);
  assert.ok(workspace.document.querySelector('LDRConfiguration').isEqualNode(original.document.querySelector('LDRConfiguration')));
  for (const unsafe of ['unknown', '<sql_text/>', '<loader_pre_load1/>']) {
    const blocked = await openMappingEditor(parse(xml.replace('append', unsafe)));
    assert.ok(blocked.fileIssue);
  }
});

test('field eligibility and apply use the same validation', async () => {
  for (const [from, to, reason] of [
    ['nullable="true"', '', /Nullability/],
    ['datatype="VARCHAR"', '', /datatype/],
    ['<DIProjection>', '<DIProjection><DIExpression/>', /cannot be paired/],
    ['value="ITEM.SHORT_NAME"', 'value="ITEM.FULL_NAME"', /conflicting/],
    ['column="SHORT_NAME"', 'column="FULL_NAME"', /disagree/],
    ['name="FULL_NAME"', 'name="SHORT_NAME"', /ambiguous/],
    ['tableName="ITEMS"', 'tableName="ABSENT"', /Input columns/],
  ]) {
    const workspace = parse(reference.replace(from, to));
    const editor = await openMappingEditor(workspace);
    const change = edit(workspace, 1, 0, 'ITEM.FULL_NAME');
    assert.equal(editor.fileIssue, undefined);
    assert.match(editor.fieldIssue(change), reason);
    assert.throws(() => editor.stage([change]), reason);
  }
});

test('missing, ambiguous, unknown and incompatible inputs and unsupported syntax reject the entire batch', () => {
  const original = parse();
  for (const value of ['S.MISSING','MISSING.ID','ID','S.LABEL',"''",'S.ID + 1','lookup(S.ID)', "rtrim_blanks(S.ID)", "1", "' A & B '"]) {
    assert.throws(() => stageMappings(original, [edit(original,2,1,'S.ALT_LABEL'), edit(original,1,0,value)]));
  }
  for (const workspace of [
    alter('name="OTHER_ID"', 'name="ID"'),
    alter('name="S"/></DIFileSource>', 'name="S"/><DIOutputView name="S"/></DIFileSource>'),
    alter('name="ID" datatype="INT" nullable="true"', 'name="ID" datatype="INT"'),
    alter('name="ID" datatype="INT" nullable="true"', 'name="ID" datatype="INT" nullable="false"'),
    alter('name="OTHER_ID" datatype="INT"', 'name="OTHER_ID" datatype="DECIMAL" precision="10" scale="0"'),
    alter('value="S.ID"', 'value="S.OTHER_ID"'),
    alter('qualifier1="S" column="ID"', 'qualifier1="S" column="OTHER_ID"'),
    alter('<DIProjection>', '<DIProjection><DIExpression/>'),
    alter('</DataIntegratorExport>', '<DITable><DIColumn><DIProperties><DIAttribute name="ui_mapping_text"/></DIProperties></DIColumn></DITable></DataIntegratorExport>'),
  ]) assert.throws(() => stageMappings(workspace, [edit(workspace,1,0,'S.OTHER_ID')]));
  const longer = alter('name="ALT_LABEL" datatype="VARCHAR" size="16"', 'name="ALT_LABEL" datatype="VARCHAR" size="30"');
  assert.throws(() => stageMappings(longer, [edit(longer,1,1,'S.ALT_LABEL')]));
});
