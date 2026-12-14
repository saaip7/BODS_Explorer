import { definitionLabels } from './types.ts';
import type { CallableKind, CallStep, Definition, DefinitionKind, Diagnostic, Inventory, Step, Workspace } from './types.ts';
import { definitionMetadata, metadataIndex, readFlow } from './resolve.ts';
import { children, displayName, displayTag, expressionPolicy, tag, uiName } from './xml.ts';
import type { Report } from './xml.ts';

const rootKinds = new Map<string, DefinitionKind>([
  ['DIJob', 'job'],
  ['DIWorkflow', 'workflow'],
  ['DIDataflow', 'dataflow'],
  ['DITable', 'table'],
  ['DIFlatFileDatastore', 'fileFormat'],
  ['DIDatabaseDatastore', 'datastore'],
  ['DIScriptFunction', 'scriptFunction'],
]);

const parserErrorNamespace = 'http://www.mozilla.org/newlayout/xml/parsererror.xml';
const supportedRoot = 'DataIntegratorExport';

type InputErrorCode = 'XML_ENCODING_UNSUPPORTED' | 'XML_DECLARATION_PROHIBITED' | 'XML_PARSE_ERROR' | 'XML_ROOT_UNSUPPORTED';

export class XmlInputError extends Error {
  readonly code: InputErrorCode;

  constructor(code: InputErrorCode, message: string) {
    super(message);
    this.code = code;
  }
}

function decodeXml(bytes: Uint8Array): string {
  const encodingError = () => new XmlInputError('XML_ENCODING_UNSUPPORTED', 'Open a UTF-8 XML export. UTF-8 files with or without a BOM are accepted.');
  let xml: string;
  try {
    xml = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    throw encodingError();
  }
  const declaration = /^<\?xml(?=\s)[\s\S]*?\?>/.exec(xml)?.[0] ?? '';
  const encoding = /\sencoding\s*=\s*(['"])([^'"]*)\1/.exec(declaration)?.[2];
  if (xml.includes('\0') || (encoding !== undefined && encoding.toLowerCase() !== 'utf-8')) {
    throw encodingError();
  }
  return xml;
}

function version(value: string | null): string | null {
  return value && /^\d{1,4}(?:\.\d{1,4}){2,3}$/.test(value) ? value : null;
}

export type CallIndex = Map<CallableKind, Map<string, string[]>>;
type RecordStep = (element: Element, id: string) => void;
export type ObserveStep = (step: Step, element: Element) => void;

export function readSteps(
  element: Element, definitionId: string, callIndex: CallIndex, calls: CallStep[], report: Report, observe?: ObserveStep,
): readonly Step[] {
  const steps: Step[] = [];
  const blocks = [{ owner: element, steps }];
  let ordinal = 0;
  let blockOrdinal = 0;
  for (const block of blocks) {
    for (const container of tag(block.owner) === 'DISteps' ? [block.owner] : children(block.owner, 'DISteps')) {
      const blockId = `${definitionId}-block-${++blockOrdinal}`;
      for (const step of container.children) {
        const id = `${definitionId}-step-${++ordinal}`;
        const before = block.steps.length;
        switch (tag(step)) {
          case 'DICallStep': {
            const call = { ...readCall(step, id, definitionId, callIndex, report), block: blockId };
            block.steps.push(call);
            calls.push(call);
            break;
          }
          case 'DIScript': {
            const actions = Array.from(step.children)
              .filter((action) => ['DIAssignmentStep', 'DIFunctionCallStep'].includes(tag(action)))
              .map((action) => tag(action) === 'DIAssignmentStep' ? 'Assignment' : 'Function call');
            block.steps.push({ id, kind: 'script', label: uiName(step) ?? 'Script', block: blockId, actions });
            break;
          }
          case 'DITryStep': {
            const trySteps: Step[] = [];
            block.steps.push({ id, kind: 'try', steps: trySteps, block: blockId });
            blocks.push({ owner: step, steps: trySteps });
            for (const [index, handler] of children(step, 'DICatch').entries()) {
              const catchSteps: Step[] = [];
              const caught: Step = { id: `${id}-catch-${index + 1}`, kind: 'catch', steps: catchSteps, tryId: id };
              block.steps.push(caught);
              observe?.(caught, handler);
              blocks.push({ owner: handler, steps: catchSteps });
            }
            break;
          }
          default:
            block.steps.push({ id, kind: 'unknown', label: displayTag(step, 'Unsupported step'), block: blockId });
            report('STEP_UNSUPPORTED', `Step ${ordinal} uses an unsupported control block or action.`, definitionId);
        }
        observe?.(block.steps[before]!, step);
      }
    }
  }
  return steps;
}

function readCall(element: Element, id: string, ownerId: string, callIndex: CallIndex, report: Report): CallStep {
  const type = element.getAttribute('calledObjectType');
  const targetKind = type === 'Workflow' ? 'workflow' : type === 'Dataflow' ? 'dataflow' : null;
  if (!targetKind) {
    report('OBJECT_REFERENCE_UNSUPPORTED', 'A call uses an unsupported object type.', ownerId);
    return { id, kind: 'call', label: 'Call', outcome: { status: 'unsupported' } };
  }

  const name = element.getAttribute('name');
  const label = displayName(name) ?? `${definitionLabels[targetKind]} call`;
  const candidates = name === null ? [] : callIndex.get(targetKind)?.get(name) ?? [];
  const targetId = candidates[0];
  if (candidates.length === 1 && targetId) {
    return { id, kind: 'call', label, outcome: { status: 'resolved', targetId, targetKind } };
  }
  if (candidates.length) {
    report('OBJECT_REFERENCE_AMBIGUOUS', 'A call matches multiple definitions of the same type and name.', ownerId);
    return { id, kind: 'call', label, outcome: { status: 'ambiguous', targetKind } };
  }
  report('OBJECT_REFERENCE_MISSING', 'A call has no matching definition of the same type and name.', ownerId);
  return { id, kind: 'call', label, outcome: { status: 'missing', targetKind } };
}

function reportCycles(callsByOwner: ReadonlyMap<string, CallStep[]>, report: Report): void {
  const active = new Set<string>();
  const visited = new Set<string>();
  for (const id of callsByOwner.keys()) {
    if (visited.has(id)) continue;
    const stack = [{ id, calls: (callsByOwner.get(id) ?? []).values() }];
    active.add(id);
    while (stack.length) {
      const frame = stack.at(-1)!;
      const next = frame.calls.next();
      if (next.done) {
        active.delete(frame.id);
        visited.add(frame.id);
        stack.pop();
        continue;
      }
      const { outcome } = next.value;
      if (outcome.status !== 'resolved') continue;
      if (active.has(outcome.targetId)) {
        report('OBJECT_CYCLE', 'A recursive call returns to a definition already on the current call path.', frame.id);
      } else if (!visited.has(outcome.targetId) && callsByOwner.has(outcome.targetId)) {
        const calls = callsByOwner.get(outcome.targetId)!;
        active.add(outcome.targetId);
        stack.push({ id: outcome.targetId, calls: calls.values() });
      }
    }
  }
}

export function parseWorkspace(originalBytes: Uint8Array, recordStep?: RecordStep): Workspace {
  const xml = decodeXml(originalBytes);
  if (/<!\s*(?:DOCTYPE|ENTITY)\b/i.test(xml)) {
    throw new XmlInputError('XML_DECLARATION_PROHIBITED', 'This file contains a prohibited DTD or entity declaration. Open a BODS XML export without DTD or entity declarations.');
  }
  const document = new DOMParser().parseFromString(xml, 'application/xml');
  if (!document.documentElement || document.getElementsByTagNameNS(parserErrorNamespace, 'parsererror').length) {
    throw new XmlInputError('XML_PARSE_ERROR', 'This file is malformed XML. Check it for XML syntax errors or export it again.');
  }
  const root = document.documentElement;
  if (tag(root) !== supportedRoot) {
    throw new XmlInputError('XML_ROOT_UNSUPPORTED', 'Expected a DataIntegratorExport root. Choose a SAP Data Services XML export.');
  }

  const diagnostics: Diagnostic[] = [];
  const report: Report = (code, message, definitionId, nodeId) => diagnostics.push({ code, message, definitionId, nodeId });
  const repositoryVersion = version(root.getAttribute('repositoryVersion'));
  const productVersion = version(root.getAttribute('productVersion'));
  if (repositoryVersion !== '14.4.0.0000' || (productVersion !== '14.4.0.565' && productVersion !== '14.4.0.165')) {
    report('VERSION_UNTESTED', 'This version combination is missing or outside the documented XML examples.');
  }

  const inventory: Inventory = {
    definitions: { job: 0, workflow: 0, dataflow: 0, table: 0, fileFormat: 0, datastore: 0, scriptFunction: 0, unknown: 0 },
    nodes: { query: 0, source: 0, fileSource: 0, databaseTarget: 0, fileTarget: 0, merge: 0, unknown: 0 },
    nodeCount: 0,
    queryFields: 0,
  };
  const callIndex: CallIndex = new Map([['workflow', new Map()], ['dataflow', new Map()]]);
  const rootEntries = Array.from(root.children, (element, index) => {
    const id = `definition-${index + 1}`;
    const kind = rootKinds.get(tag(element)) ?? 'unknown';
    const ordinal = ++inventory.definitions[kind];
    const fallback = `${definitionLabels[kind]} ${ordinal}`;
    const name = element.getAttribute('name');
    const label = kind === 'unknown' ? displayTag(element, fallback) : displayName(name) ?? fallback;
    if (kind === 'unknown') report('DEFINITION_UNSUPPORTED', 'The export includes an unsupported root definition.', id);
    if ((kind === 'workflow' || kind === 'dataflow') && name !== null && name !== '') {
      const byName = callIndex.get(kind)!;
      const matches = byName.get(name) ?? [];
      if (matches.length === 1) report('DEFINITION_DUPLICATE', 'Multiple definitions share the same type and name.', matches[0]);
      matches.push(id);
      byName.set(name, matches);
    }
    return { id, kind, label, element };
  });

  const callsByOwner = new Map<string, CallStep[]>();
  const referencedIds = new Set<string>();
  const metadata = metadataIndex(rootEntries);
  const show = expressionPolicy(root);
  const definitions: Definition[] = rootEntries.map((entry) => {
    const { id, kind, label, element } = entry;
    const calls: CallStep[] = [];
    const steps = kind === 'job' || kind === 'workflow' ? readSteps(element, id, callIndex, calls, report,
      recordStep && ((step, xml) => recordStep(xml, step.id))) : [];
    if (calls.length) callsByOwner.set(id, calls);
    for (const { outcome } of calls) {
      if (outcome.status === 'resolved') referencedIds.add(outcome.targetId);
    }
    const { nodes, edges } = kind === 'dataflow' ? readFlow(element, id, metadata, show, report) : { nodes: [], edges: [] };
    for (const node of nodes) {
      inventory.nodes[node.kind]++;
      inventory.nodeCount++;
      inventory.queryFields += node.queryFields ?? 0;
    }
    return { id, kind, label, steps, nodes, edges, ...definitionMetadata(entry, metadata, report) };
  });

  reportCycles(callsByOwner, report);
  const definitionsById = new Map(definitions.map((definition) => [definition.id, definition]));
  const model = { repositoryVersion, productVersion, definitions, definitionsById, referencedIds, inventory, diagnostics };
  return { originalBytes, document, model };
}
