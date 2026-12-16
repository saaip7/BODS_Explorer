import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import { JSDOM } from 'jsdom';
import { openMappingEditor } from '../src/bods/editor.ts';
import { exportIssue } from '../src/bods/exportPolicy.ts';
import { inspectWorking } from '../src/bods/inspection.ts';
import { parseWorkspace } from '../src/bods/parse.ts';

const { window } = new JSDOM();
globalThis.DOMParser = window.DOMParser;
globalThis.XMLSerializer = window.XMLSerializer;
const wrap = xml => parseWorkspace(Buffer.from(`<DataIntegratorExport>${xml}</DataIntegratorExport>`));
const declaration = name => `<DIElement name="${name}" paramType="GLOBAL" datatype="VARCHAR" size="3"/>`;
const property = (name, value) => `<DIAttribute name="job_GV_${name}" value="${value}"/>`;
const job = (name, value, extra = '') => `<DIJob name="${name}"><DIVariables>${declaration('$FLAG')}</DIVariables><DIAttributes>${property('$FLAG', value)}${extra}</DIAttributes></DIJob>`;

test('matches job defaults by an exact declared global in its owning job and lists explicit parameters', () => {
  const workspace = wrap(job('ONE', "'ABC'") + job('TWO', "'DEF'") + `<DIWorkflow name="W"><DIParameters>
    <DIElement name="$INPUT" paramType="IN" datatype="INT"/></DIParameters><DIVariables>${declaration('$FLAG')}</DIVariables></DIWorkflow>`);
  const [one, two, workflow] = inspectWorking(workspace).variables.values();
  assert.equal(one[0].value, 'ABC');
  assert.equal(two[0].value, 'DEF');
  assert.deepEqual(workflow.map(variable => [variable.field.name, variable.scope, variable.value]), [['$FLAG', 'GLOBAL', undefined], ['$INPUT', 'IN', undefined]]);
});

test('stages a supported default independently for each job, preserving exact bytes for no-op export', async () => {
  const workspace = wrap(job('ONE', "'ABC'") + job('TWO', "'A  '") + '<!-- preserve me -->');
  const editor = await openMappingEditor(workspace);
  assert.equal(editor.fileIssue, undefined);
  assert.deepEqual(editor.stage([]).workspace.originalBytes, workspace.originalBytes);
  assert.deepEqual(editor.stage([], [{ job: 'definition-1', index: 0, replacement: 'ABC' }]).workspace.originalBytes, workspace.originalBytes);
  const { workspace: output, variableChanges } = editor.stage([], [{ job: 'definition-2', index: 0, replacement: ' X ' }]);
  assert.deepEqual(variableChanges.map(change => [change.jobName, change.original, change.replacement]), [['TWO', 'A  ', ' X ']]);
  assert.deepEqual([...inspectWorking(output).variables.values()].map(([v]) => v.value), ['ABC', ' X ']);
  assert.deepEqual([...inspectWorking(workspace).variables.values()].map(([v]) => v.value), ['ABC', 'A  ']);
  assert.throws(() => editor.stage([], [{ job: 'definition-2', index: 0, replacement: 'LONG' }]), /at most 3/);
  assert.throws(() => editor.stage([], [{ job: 'definition-2', index: 0, replacement: "A'B" }]), /letters/);
});

test('blocks duplicate, unknown and protected defaults and retains the file-wide export gate', async () => {
  const dup = wrap(job('ONE', "'ABC'", property('$FLAG', "'DEF'")));
  assert.match(inspectWorking(dup).variables.get('definition-1')[0].issue, /ambiguous/);
  assert.ok(exportIssue(dup.document));
  const unknown = wrap(`<DIJob name="OTHER"><DIVariables>${declaration('$FLAG')}</DIVariables></DIJob>`);
  assert.match(inspectWorking(unknown).variables.get('definition-1')[0].issue, /No job default/);
  const sensitive = wrap(`<DIJob name="HIDDEN"><DIVariables>${declaration('$PASSWORD')}</DIVariables><DIAttributes>${property('$PASSWORD', "'XYZ'")}</DIAttributes></DIJob>`);
  assert.equal(inspectWorking(sensitive).variables.get('definition-1')[0].value, undefined);
  assert.ok(exportIssue(sensitive.document));
  const restricted = await openMappingEditor(wrap(job('ONE', "'ABC'") + '<DIDatabaseDatastore name="DS_RESTRICTED"/>'));
  assert.throws(() => restricted.stage([], [{ job: 'definition-1', index: 0, replacement: 'NEW' }]), /datastore connection/);
});

test('a job default and a Query replacement can be saved together and reopen with both changes', async () => {
  const fixture = await readFile(new URL('./fixtures/reference-only.xml', import.meta.url), 'utf8');
  const original = parseWorkspace(Buffer.from(fixture.replace('</DIJob>',
    `<DIVariables>${declaration('$FLAG')}</DIVariables><DIAttributes>${property('$FLAG', "'OLD'")}</DIAttributes></DIJob>`)));
  const [owner, flow] = original.model.definitions;
  const query = flow.nodes.find(node => node.query);
  const { workspace } = (await openMappingEditor(original)).stage([
    { flow: flow.id, query: query.id, index: 0, replacement: 'ITEM.FULL_NAME' },
  ], [{ job: owner.id, index: 0, replacement: 'NEW' }]);
  const result = inspectWorking(workspace);
  assert.equal(result.variables.get(owner.id)[0].value, 'NEW');
  assert.equal(result.model.definitionsById.get(flow.id).nodes.find(node => node.query).query.mappings[0].ui.text, 'ITEM.FULL_NAME');
});

test('the authorized main export has six explicit defaults and permits variable previews only', { skip: !process.env.BODS_VARIABLE_REFERENCE_DIR }, async () => {
  const workspace = parseWorkspace(await readFile(join(process.env.BODS_VARIABLE_REFERENCE_DIR, 'CHARACTERISTICS_ALL.xml')));
  const [jobId, declarations] = [...inspectWorking(workspace).variables][0];
  assert.equal(declarations.length, 6);
  assert.ok(declarations.every(variable => variable.scope === 'GLOBAL' && variable.field.size === '3' && variable.value?.length === 3));
  const editor = await openMappingEditor(workspace);
  assert.ok(editor.previewOnly);
  const edit = { job: jobId, index: 0, replacement: '999' };
  assert.equal(editor.apply([], [edit]).variableChanges[0].replacement, edit.replacement);
  assert.throws(() => editor.stage([], [edit]));
});
