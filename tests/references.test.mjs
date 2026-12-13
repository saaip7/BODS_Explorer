import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import { JSDOM } from 'jsdom';
import { parseWorkspace } from '../src/bods/parse.ts';
import { openMappingEditor } from '../src/bods/editor.ts';
import { indexDocument } from '../src/source/index.ts';

globalThis.DOMParser = new JSDOM().window.DOMParser;
const directory = process.env.BODS_REFERENCE_DIR;

function checkPrimaryMetadata(workspace, flows) {
  const root = workspace.document.documentElement;
  const definitions = workspace.model.definitions;
  const elementFor = definition => root.children[definitions.indexOf(definition)];
  const outputs = root.querySelectorAll('DIQuery > DISchema > DIElement');
  assert.equal(outputs.length, 1568);
  assert.ok(Array.from(outputs).every(field => !field.hasAttribute('nullable')));
  assert.equal(workspace.model.inventory.definitions.datastore, 0);
  let pairs = 0;
  let columns = 0;
  for (const flow of flows) {
    const transforms = elementFor(flow).querySelectorAll(':scope > DITransforms > *');
    for (const target of flow.nodes.filter(node => node.kind === 'databaseTarget')) {
      const table = workspace.model.definitionsById.get(target.metadata?.targetId);
      assert.equal(target.inputs.length, 1);
      const query = flow.nodes.find(node => node.id === target.inputs[0].sourceId);
      assert.ok(table && query?.query?.paired);
      const xml = transforms[flow.nodes.indexOf(query)];
      const fields = xml.querySelectorAll(':scope > DISchema > DIElement');
      const projections = xml.querySelectorAll(':scope > DISelect > DIProjection > DIExpression');
      const physical = elementFor(table).querySelectorAll(':scope > DIColumn');
      assert.equal(fields.length, physical.length);
      pairs++;
      for (const [index, column] of physical.entries()) {
        const field = fields[index];
        const mapping = column.querySelector('DIProperties > DIAttribute[name="ui_mapping_text"]')?.getAttribute('value');
        const ui = field.querySelector('DIAttributes > DIAttribute[name="ui_mapping_text"]')?.getAttribute('value');
        // Compare privately so test failures never print an identifier or expression.
        assert.ok(table.fields[index].nullable !== null);
        assert.ok(column.getAttribute('name') === field.getAttribute('name'));
        assert.ok(mapping && mapping === ui && ui === projections[index].getAttribute('expr'));
        columns++;
      }
    }
  }
  assert.equal(pairs, 12);
  assert.equal(columns, 644);
}

for (const [file, expected] of [
  ['CHARACTERISTICS_ALL.xml', [1, 0, 3, 29, 56, 48, 1568, 12, 4]],
  ['staging_bener.xml', [1, 1, 7, 7, 21, 14, 142, 14, 0]],
]) {
  test('authorized reference compatibility: ' + file, { skip: directory ? false : 'No authorized reference directory supplied' }, async () => {
    let bytes;
    try { bytes = await readFile(join(directory, file)); }
    catch { throw new Error('The selected reference file could not be read.'); }
    const workspace = parseWorkspace(bytes);
    const source = indexDocument(new TextDecoder().decode(bytes), 'local', 1);
    const editor = await openMappingEditor(workspace);
    assert.equal(editor.literals, false);
    const flows = workspace.model.definitions.filter(d => d.kind === 'dataflow');
    if (file === 'CHARACTERISTICS_ALL.xml') {
      checkPrimaryMetadata(workspace, flows);
      assert.match(editor.fileIssue, /protected configuration/);
      assert.equal(editor.previewOnly, true);
      assert.throws(() => editor.stage([]), /protected configuration/);
      const eligible = flows.flatMap(flow => flow.nodes.filter(n => n.query).flatMap(query =>
        query.fields.map((_, index) => ({ flow: flow.id, query: query.id, index }))
          .filter(address => !editor.fieldIssue(address))));
      assert.equal(eligible.length, 216);
      assert.equal(new Set(eligible.map(address => address.query)).size, 4);
    }
    const { definitions, nodes, queryFields, nodeCount } = workspace.model.inventory;
    assert.deepEqual([definitions.job, definitions.workflow, flows.length, nodes.query, nodeCount,
      flows.reduce((count, flow) => count + flow.edges.length, 0), queryFields, definitions.table, definitions.fileFormat], expected);
    for (const flow of flows) {
      const indexed = source.model.definitionsById.get(flow.id);
      assert.ok(indexed && indexed.nodes.length === flow.nodes.length);
      assert.deepEqual(indexed.edges, flow.edges);
      for (const node of flow.nodes) {
        const instance = source.range({ id: node.id });
        assert.ok(instance && source.destination(instance.start)?.id === node.id);
        if (!node.query) continue;
        for (const [field] of node.query.fields.entries()) {
          const destination = { id: node.id, field, part: 'Mapping' };
          const projection = source.range(destination);
          const ui = source.range({ ...destination, part: 'Metadata' });
          assert.ok(projection?.tag === 'DIExpression' && ui?.tag === 'DIAttribute');
          assert.deepEqual(source.destination(projection.start), destination);
          assert.deepEqual(source.destination(ui.start), destination);
        }
      }
      for (const edge of flow.edges) {
        const source = flow.nodes.find(n => n.id === edge.source)?.outputs.find(p => p.id === edge.outputId);
        const input = flow.nodes.find(n => n.id === edge.target)?.inputs.find(p => p.id === edge.inputId);
        assert.ok(source && input && input.sourceId === edge.source && input.label === source.label, 'Edge identity mismatch');
      }
      for (const { query } of flow.nodes.filter(n => n.query)) {
        assert.ok(query.paired && query.mappings.every(m => !m.inconsistent), 'Schema and projection mismatch');
      }
    }
  });
}
