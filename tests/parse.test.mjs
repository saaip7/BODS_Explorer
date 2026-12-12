import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { JSDOM } from 'jsdom';
import { parseWorkspace, XmlInputError } from '../src/bods/parse.ts';

const dom = new JSDOM();
globalThis.DOMParser = dom.window.DOMParser;

const fixture = (name) => readFileSync(new URL(`fixtures/${name}.xml`, import.meta.url));
const encoded = (xml) => new TextEncoder().encode(xml);
const exportXml = (content) => `<DataIntegratorExport repositoryVersion="14.4.0.0000" productVersion="14.4.0.565">${content}</DataIntegratorExport>`;
const parse = (xml) => parseWorkspace(encoded(xml));

function expectInputError(bytes, code) {
  assert.throws(() => parseWorkspace(bytes), (error) =>
    error instanceof XmlInputError && error.code === code && !error.message.includes('WITHHELD'));
}

test('indexes only direct root definitions and direct DITransforms nodes', () => {
  const original = fixture('foundation');
  const { document, model, originalBytes } = parseWorkspace(original);
  assert.deepEqual(originalBytes, original);
  assert.equal(model.repositoryVersion, '14.4.0.0000');
  assert.equal(model.productVersion, '14.4.0.565');
  assert.deepEqual(model.inventory, {
    definitions: { job: 1, workflow: 0, dataflow: 1, table: 1, fileFormat: 1, datastore: 1, scriptFunction: 1, unknown: 1 },
    nodes: { query: 1, source: 1, fileSource: 0, databaseTarget: 1, fileTarget: 1, merge: 1, unknown: 2 },
    nodeCount: 7,
    queryFields: 1,
  });
  const [job, flow] = model.definitions;
  assert.equal(flow.label, 'DF_Démo & Review');
  assert.deepEqual(flow.nodes.map(({ label }) => label), [
    'QR_DEMO', 'TARGET_DEMO', 'SOURCE_DEMO', 'Merge', 'File target 5', 'DITransformCall', 'DIUnfamiliarTransform',
  ]);
  assert.deepEqual(job.steps[0].outcome, { status: 'resolved', targetKind: 'dataflow', targetId: flow.id });
  assert.deepEqual([...model.referencedIds], [flow.id]);
  assert.equal(document.getElementsByTagName('DIJob').length, 2);
  assert.equal(document.getElementsByTagName('DIQuery').length, 2);
  assert.equal(model.diagnostics.filter(({ code }) => code === 'NODE_UNSUPPORTED').length, 2);
  assert.equal(model.diagnostics.filter(({ code }) => code === 'DEFINITION_UNSUPPORTED').length, 1);
});

test('resolves exact calls, keeps shared definitions and reports cycle, missing and ambiguous references', () => {
  const { model } = parseWorkspace(fixture('calls'));
  const [job, workflow, cycleWorkflow, sameNamedFlow, flow, ...rest] = model.definitions;
  const [script, tryBranch, catchBranch, missing, ambiguous, unsupported, generic] = job.steps;

  assert.deepEqual(job.steps.map(({ kind }) => kind), ['script', 'try', 'catch', 'call', 'call', 'call', 'unknown']);
  assert.equal(script.label, 'SR_DEMO');
  assert.equal(tryBranch.steps[0].outcome.targetId, workflow.id);
  assert.equal(catchBranch.steps[0].outcome.targetId, flow.id);
  assert.equal(workflow.steps[0].outcome.targetId, flow.id);
  assert.notEqual(catchBranch.steps[0].id, workflow.steps[0].id);
  assert.equal(workflow.steps[1].outcome.targetId, cycleWorkflow.id);
  assert.equal(cycleWorkflow.steps[0].outcome.targetId, workflow.id);
  assert.equal(model.referencedIds.has(sameNamedFlow.id), false);
  assert.ok(rest.every(({ id }) => !model.referencedIds.has(id)));
  assert.equal(missing.outcome.status, 'missing');
  assert.equal(ambiguous.outcome.status, 'ambiguous');
  assert.equal(unsupported.outcome.status, 'unsupported');
  assert.equal(generic.label, 'DIUnfamiliarStep');
  assert.deepEqual(model.diagnostics.map(({ code }) => code).sort(), [
    'DEFINITION_DUPLICATE', 'OBJECT_CYCLE', 'OBJECT_REFERENCE_AMBIGUOUS',
    'OBJECT_REFERENCE_MISSING', 'OBJECT_REFERENCE_UNSUPPORTED', 'PROJECTION_ALIGNMENT_UNSUPPORTED', 'STEP_UNSUPPORTED',
  ]);
});

test('uses original case and whitespace for resolution even when a label is withheld', () => {
  const { model } = parse(exportXml(`
    <DIJob name="JB"><DISteps>
      <DICallStep calledObjectType="Dataflow" name="DF "/>
      <DICallStep calledObjectType="Dataflow" name="https://example.invalid/WITHHELD_LABEL"/>
      <DICallStep calledObjectType="Dataflow" name=""/>
      <DICallStep calledObjectType="Dataflow"/>
    </DISteps></DIJob>
    <DIDataflow name="DF"/>
    <DIDataflow name="DF "/>
    <DIDataflow name="https://example.invalid/WITHHELD_LABEL"/>
    <DIDataflow name=""/>
  `));
  const [job, , whitespace, withheld] = model.definitions;
  assert.deepEqual(job.steps.map((step) => step.outcome.status), ['resolved', 'resolved', 'missing', 'missing']);
  assert.equal(job.steps[0].outcome.targetId, whitespace.id);
  assert.equal(job.steps[1].outcome.targetId, withheld.id);
  assert.equal(withheld.label, 'Dataflow 3');
  assert.doesNotMatch(JSON.stringify(model), /WITHHELD_LABEL/);
});

test('diagnoses cycles in standalone workflows and keeps empty Catch branches', () => {
  const { model } = parse(exportXml(`
    <DIWorkflow name="WF"><DISteps>
      <DITryStep><DISteps><DICallStep calledObjectType="Workflow" name="WF"/></DISteps><DICatch><DISteps/></DICatch></DITryStep>
    </DISteps></DIWorkflow>
  `));
  assert.equal(model.definitions[0].steps[0].steps[0].outcome.status, 'resolved');
  assert.deepEqual(model.definitions[0].steps[1].steps, []);
  assert.equal(model.diagnostics[0].code, 'OBJECT_CYCLE');
});

test('only passes allowed labels and numeric versions into the explorer model', () => {
  for (const name of ['foundation', 'calls']) {
    const { model, document } = parseWorkspace(fixture(name));
    const display = JSON.stringify({ ...model, definitionsById: [...model.definitionsById] });
    assert.ok(!/WITHHELD|https:\/\/|<script>/.test(display), 'sensitive strings stay outside the display model');
    assert.ok(document.documentElement.outerHTML.includes('WITHHELD'), 'the original DOM retains its data');
  }
  const { model } = parse(`<DataIntegratorExport repositoryVersion="WITHHELD_VERSION" productVersion="15.0.0"><DIJob name="&lt;script&gt;WITHHELD_MARKUP&lt;/script&gt;"/></DataIntegratorExport>`);
  assert.equal(model.repositoryVersion, null);
  assert.equal(model.productVersion, '15.0.0');
  assert.equal(model.definitions[0].label, 'Job 1');
  assert.equal(model.diagnostics[0].code, 'VERSION_UNTESTED');
});

test('accepts UTF-8 BOM, XML references and unqualified versions of evidenced tags', () => {
  const { model } = parse('\uFEFF<?xml version="1.0" encoding="utf-8"?>' +
    exportXml('<DIJob name="Cr&#232;me &amp; Δ"/><DIJob xmlns="urn:other" name="WITHHELD_NAMESPACED"/>'));
  assert.equal(model.definitions[0].label, 'Crème & Δ');
  assert.equal(model.inventory.definitions.job, 1);
  assert.equal(model.inventory.definitions.unknown, 1);
});

test('counts schema fields independently of mismatched or nested projections', () => {
  const { model } = parse(exportXml(`
    <DIDataflow name="DF"><DITransforms><DIQuery>
      <DISchema name="QR"><DIElement name="A"/><DIElement name="B"><DIElement name="NESTED"/></DIElement></DISchema>
      <DISelect><DIProjection><DIExpression expr="'A'"/></DIProjection></DISelect>
    </DIQuery></DITransforms></DIDataflow>
  `));
  assert.equal(model.inventory.nodeCount, 1);
  assert.equal(model.inventory.queryFields, 2);
});

test('rejects invalid UTF-8, UTF-16, and non-UTF-8 declarations', () => {
  expectInputError(Uint8Array.from([0xc3, 0x28]), 'XML_ENCODING_UNSUPPORTED');
  expectInputError(Buffer.from(exportXml(''), 'utf16le'), 'XML_ENCODING_UNSUPPORTED');
  expectInputError(encoded('<?xml version="1.0" encoding="latin1"?>' + exportXml('')), 'XML_ENCODING_UNSUPPORTED');
});

test('rejects DTD and entity declarations before parsing', () => {
  for (const declaration of [
    '<!DOCTYPE DataIntegratorExport SYSTEM "https://example.invalid/WITHHELD_DTD">',
    '<!DOCTYPE DataIntegratorExport [<!ENTITY injected SYSTEM "file:///WITHHELD">]>',
    '<!ENTITY injected "WITHHELD">',
  ]) {
    expectInputError(encoded(declaration + exportXml('')), 'XML_DECLARATION_PROHIBITED');
  }
});

test('rejects malformed XML and roots with the wrong name, case or namespace', () => {
  expectInputError(fixture('malformed'), 'XML_PARSE_ERROR');
  expectInputError(encoded(exportXml('') + '<trailing/>'), 'XML_PARSE_ERROR');
  expectInputError(encoded(exportXml('<DIJob name="&undeclared;"/>')), 'XML_PARSE_ERROR');
  for (const xml of ['<root/>', '<dataintegratorexport/>', '<DataIntegratorExport xmlns="urn:other"/>']) {
    expectInputError(encoded(xml), 'XML_ROOT_UNSUPPORTED');
  }
});

function repeat(count, render) {
  return Array.from({ length: count }, (_, index) => render(index)).join('');
}

function flowXml({ name, fieldCounts, sources, targets, fileTargets = 0, merges = 0 }) {
  const queries = fieldCounts.map((count, index) =>
    `<DIQuery><DISchema name="QR_${index}">${repeat(count, (field) => `<DIElement name="F_${field}"/>`)}</DISchema>
    <DISelect><DIFrom><DITableSpec name="SRC_${index % sources}"/></DIFrom></DISelect></DIQuery>`).join('');
  return `<DIDataflow name="${name}"><DITransforms>
    ${queries}
    ${repeat(targets, (index) => `<DIDatabaseTableTarget><DIInputView name="QR_${index}"/></DIDatabaseTableTarget>`)}
    ${repeat(fileTargets, () => '<DIFileTarget/>')}
    ${repeat(sources, (index) => `<DIDatabaseTableSource><DIOutputView name="SRC_${index}"/></DIDatabaseTableSource>`)}
    ${repeat(merges, () => '<DITransformCall name="Merge"/>')}
    </DITransforms></DIDataflow>`;
}

test('matches the documented primary inventory with generated synthetic definitions', () => {
  const flows = [
    { name: 'DF_A', fieldCounts: [...Array(12).fill(57), 52], sources: 2, targets: 4, merges: 1 },
    { name: 'DF_B', fieldCounts: Array(4).fill(57), sources: 4, targets: 4 },
    { name: 'DF_C', fieldCounts: [...Array(8).fill(47), ...Array(4).fill(57)], sources: 4, targets: 4, fileTargets: 4 },
  ];
  const calls = flows.map(({ name }) => `<DICallStep calledObjectType="Dataflow" name="${name}"/>`).join('');
  const { model } = parse(exportXml(`
    <DIJob name="JB"><DISteps>${calls}</DISteps></DIJob>
    ${flows.map(flowXml).join('')}
    ${repeat(12, (index) => `<DITable name="TABLE_${index}"/>`)}
    ${repeat(4, (index) => `<DIFlatFileDatastore name="FORMAT_${index}"/>`)}
  `));
  assert.deepEqual(model.inventory, {
    definitions: { job: 1, workflow: 0, dataflow: 3, table: 12, fileFormat: 4, datastore: 0, scriptFunction: 0, unknown: 0 },
    nodes: { query: 29, source: 10, fileSource: 0, databaseTarget: 12, fileTarget: 4, merge: 1, unknown: 0 },
    nodeCount: 56,
    queryFields: 1568,
  });
  assert.deepEqual(model.definitions.slice(1, 4).map(({ nodes }) => nodes.length), [20, 12, 24]);
  assert.equal(model.referencedIds.size, 3);
});

test('matches the documented secondary inventory with generated synthetic definitions', () => {
  const flows = Array.from({ length: 7 }, (_, index) =>
    ({ name: `DF_${index}`, fieldCounts: [index === 0 ? 22 : 20], sources: 1, targets: 1 }));
  const calls = flows.map(({ name }) => `<DICallStep calledObjectType="Dataflow" name="${name}"/>`).join('');
  const { model } = parse(exportXml(`
    <DIJob name="JB"><DISteps><DITryStep><DISteps><DICallStep calledObjectType="Workflow" name="WF"/></DISteps><DICatch/></DITryStep></DISteps></DIJob>
    <DIWorkflow name="WF"><DISteps>${calls}</DISteps></DIWorkflow>
    ${flows.map(flowXml).join('')}
    ${repeat(14, (index) => `<DITable name="TABLE_${index}"/>`)}
    <DIDatabaseDatastore/><DIDatabaseDatastore/>
  `));
  assert.deepEqual(model.inventory, {
    definitions: { job: 1, workflow: 1, dataflow: 7, table: 14, fileFormat: 0, datastore: 2, scriptFunction: 0, unknown: 0 },
    nodes: { query: 7, source: 7, fileSource: 0, databaseTarget: 7, fileTarget: 0, merge: 0, unknown: 0 },
    nodeCount: 21,
    queryFields: 142,
  });
  assert.equal(model.referencedIds.size, 8);
  let edges = 0;
  for (const flow of model.definitions.filter(({ kind }) => kind === 'dataflow')) {
    const [query, target, source] = flow.nodes;
    assert.deepEqual(flow.edges.map((edge) => [edge.source, edge.target]), [[source.id, query.id], [query.id, target.id]]);
    edges += flow.edges.length;
  }
  assert.equal(edges, 14);
});
