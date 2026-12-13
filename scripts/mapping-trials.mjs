// Generate isolated synthetic cases from the same gated entry point as the HTML.
import { readFile, writeFile } from 'node:fs/promises';
import { JSDOM } from 'jsdom';
import { parseWorkspace } from '../src/bods/parse.ts';
import { openTrial } from '../src/bods/editor.ts';

const { window } = new JSDOM();
globalThis.DOMParser = window.DOMParser;
globalThis.XMLSerializer = window.XMLSerializer;
const folder = new URL('../tests/fixtures/', import.meta.url);
const input = parseWorkspace(await readFile(new URL('mapping-lab.xml', folder)));
const trial = await openTrial(input);
if (!trial) throw new Error('Trial input differs from the reviewed fixture.');
const flow = input.model.definitions.find(f => f.kind === 'dataflow');
const query = flow.nodes.find(n => n.kind === 'query');
for (const [name, index, replacement] of [
  ['column', 0, 'S.OTHER_ID'], ['zero', 0, '0'], ['empty', 1, "''"], ['null', 1, 'NULL'],
]) {
  const result = trial([{ flow: flow.id, query: query.id, index, replacement }]);
  await writeFile(new URL('trial-' + name + '_modified.xml', folder), result.workspace.originalBytes);
}
window.close();
