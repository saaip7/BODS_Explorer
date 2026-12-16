import { parseWorkspace } from './parse.ts';
import { bindTables } from './tableMappings.ts';
import type { TableBindings } from './tableMappings.ts';
import { exportIssue } from './exportPolicy.ts';
import { planJobVariables } from './jobVariables.ts';
import type { VariableEdit } from './jobVariables.ts';
import { attributes, children } from './xml.ts';
import type { Definition, ExplorerModel, Field, FlowNode, Workspace } from './types.ts';

export interface FieldAddress { flow: string; query: string; index: number }
export interface Edit extends FieldAddress { replacement: string }
export interface Change extends Edit { flowName: string; queryName: string; fieldName: string; original: string; syncTable: boolean }
export const fieldKey = (a: FieldAddress) => [a.flow, a.query, a.index].join('/');

// Literal replacements are restricted to the reviewed synthetic input.
const trialDigest = '6a0c8b2f75c1c7b74298a551eb4aa5d8e8b54ed37a94c2aa2ed05840b4849dbd';

function requireValue(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

function locate(doc: Document, workspace: Workspace, address: FieldAddress, bindings: TableBindings) {
  const flows = workspace.model.definitions;
  const fi = flows.findIndex(f => f.id === address.flow);
  const flow = flows[fi];
  requireValue(flow?.kind === 'dataflow', 'Data Flow is unavailable.');
  const ni = flow.nodes.findIndex(n => n.id === address.query);
  const node = flow.nodes[ni];
  requireValue(node?.query?.paired, 'The output schema and projection cannot be paired by position.');
  requireValue(node.query.clauses.FROM.state === 'present', 'The Query needs a supported FROM reference.');
  const query = children(doc.documentElement.children[fi]!, 'DITransforms').flatMap(b => Array.from(b.children))[ni];
  requireValue(query?.tagName === 'DIQuery', 'Query identity is inconsistent.');
  const index = address.index;
  const output = node.query.fields[index];
  requireValue(output && node.query.fields.filter(f => f.name === output.name).length === 1, 'Output field is missing or ambiguous.');
  let field = output;
  const selected = node.query.mappings[index];
  requireValue(selected?.ui.state === 'visible' && selected.projection?.state === 'visible'
    && node.query.mappings.every(m => !m.inconsistent && m.ui.state !== 'missing' && m.projection?.state !== 'missing'),
    'This Query has missing or conflicting mapping text, or the selected mapping is protected.');
  const column = children(children(query, 'DISchema')[0]!, 'DIElement')[index]!;
  requireValue(column.getAttribute('name') === field.name, 'The output field identity is unavailable.');
  const ui = attributes(column).filter(a => a.getAttribute('name') === 'ui_mapping_text');
  const projection = children(children(query, 'DISelect')[0]!, 'DIProjection')[0]!;
  const expr = children(projection, 'DIExpression')[index]!;
  requireValue(ui.length === 1 && expr.children.length === 1 && !expr.textContent?.trim(),
    'The structured mapping is missing or ambiguous.');
  const binding = bindings.get(node.id);
  if (binding) {
    const physical = binding.table.fields[index]!;
    requireValue(physical.datatype?.toUpperCase() === field.datatype?.toUpperCase()
      && physical.size === field.size && physical.precision === field.precision && physical.scale === field.scale,
      'The Query and target column types or dimensions differ.');
    const acceptsNull = nullable(physical);
    if (field.nullable === null) {
      // Check against the sole known destination. Never write a guessed Query attribute.
      requireValue(binding.onlyConsumer && !column.getAttribute('nullable')?.trim(),
        'Nullability is unknown for one or more Query consumers.');
      field = physical;
    } else {
      requireValue(!nullable(field) || acceptsNull, 'The target rejects nullable Query outputs.');
    }
  }
  return { flow, node, field, ui: ui[0]!, expr, tree: expr.children[0]!, tableMapping: binding?.mappings[index] };
}

function nullable(field: Field) {
  requireValue(field.nullable !== null, 'Nullability is unknown. Include explicit column constraints or a unique matching destination schema.');
  return /^(true|yes|1)$/i.test(field.nullable);
}

function supportedType(field: Field) {
  const type = field.datatype?.toUpperCase();
  requireValue(type, 'The column datatype is missing.');
  requireValue(type === 'INT' || type === 'VARCHAR', 'Only INT and sized VARCHAR columns can be mapped.');
  requireValue(field.precision === null && field.scale === null, 'Precision or scale is unsupported.');
  requireValue(type === 'INT' ? field.size === null : /^[1-9]\d{0,7}$/.test(field.size ?? ''), 'Field length is unknown or unsupported.');
  nullable(field);
  return type;
}

function reference(workspace: Workspace, flow: Definition, node: FlowNode, field: Field, value: string) {
  const match = /^([A-Za-z_][A-Za-z0-9_]*)\.([A-Za-z_][A-Za-z0-9_]*)$/.exec(value);
  requireValue(match && match[0] === value, 'Use a direct column reference such as ALIAS.COLUMN.');
  const [, alias, name] = match;
  const ports = node.inputs.filter(p => p.label === alias);
  requireValue(ports.length === 1 && ports[0]!.status === 'resolved', 'Input alias is missing or ambiguous.');
  const source = flow.nodes.find(n => n.id === ports[0]!.sourceId);
  requireValue(source && source !== node && source.kind !== 'unknown' && source.outputs.length === 1,
    'Input schema cannot be resolved uniquely.');
  requireValue(node.inputs.length === 1 || field.nullable !== null && nullable(field),
    'Input nullability across multiple Query inputs is unverified.');
  const definition = workspace.model.definitionsById.get(source.metadata?.targetId ?? '');
  requireValue(source.metadata?.status !== 'ambiguous', 'Multiple definitions match the input source.');
  const fields = source.fields.length ? source.fields : definition?.fields;
  requireValue(fields?.length, 'Input columns are missing. Include the referenced table or file schema in the export.');
  const matches = fields.filter(f => f.name === name);
  requireValue(matches.length === 1, 'Input column is missing or ambiguous.');
  const input = matches[0]!;
  if (source.fields.length && definition?.fields.length) {
    const copies = definition.fields.filter(f => f.name === name);
    const copy = copies[0];
    requireValue(copies.length === 1 && copy && supportedType(copy) === supportedType(input)
      && copy.size === input.size && nullable(copy) === nullable(input), 'Source and definition metadata disagree.');
  }
  requireValue(supportedType(input) === supportedType(field) && Number(input.size) <= Number(field.size)
    && (!nullable(input) || nullable(field)), 'Input and output types, lengths or nullability are incompatible.');
  return { qualifier1: alias!, column: name! };
}

function buildTree(doc: Document, workspace: Workspace, target: ReturnType<typeof locate>, value: string) {
  const { flow, node, field } = target;
  const type = supportedType(field);
  let tag: string;
  let attrs: Record<string, string> = {};
  if (value === 'NULL') {
    requireValue(nullable(field), 'Output does not permit NULL.');
    tag = 'CONSTANT_NULL';
  } else if (value === '0') {
    requireValue(type === 'INT', 'Integer zero requires an INT output.');
    tag = 'CONSTANT';
    attrs = { value: '0', datatype: 'INT' };
  } else if (value === "''") {
    requireValue(type === 'VARCHAR', 'An empty string requires a VARCHAR output.');
    tag = 'CONSTANT';
    attrs = { value: '', datatype: 'VARCHAR', size: '0' };
  } else {
    attrs = reference(workspace, flow, node, field, value);
    tag = 'COLUMN_REFERENCE';
  }
  const tree = doc.createElement(tag);
  for (const [key, val] of Object.entries(attrs)) tree.setAttribute(key, val);
  return tree;
}

function editableTarget(doc: Document, original: Workspace, address: FieldAddress, bindings: TableBindings) {
  const target = locate(doc, original, address, bindings);
  const { ui, expr, tree } = target;
  const old = ui.getAttribute('value');
  requireValue(old !== null && expr.getAttribute('expr') === old, 'The UI and projection mapping text disagree.');
  if (tree.tagName === 'FUNCTION_CALL') {
    const ref = tree.firstElementChild;
    requireValue(tree.getAttribute('name') === 'rtrim_blanks' && tree.getAttribute('type') === 'DI'
      && tree.attributes.length === 2 && tree.children.length === 1 && ref?.tagName === 'COLUMN_REFERENCE'
      && Array.from(tree.childNodes).every(child => child === ref || child.nodeType === 3 && !child.nodeValue?.trim()),
      'Only a single rtrim_blanks call around a direct column can be removed.');
    const input = ref.getAttribute('qualifier1') + '.' + ref.getAttribute('column');
    requireValue(old === 'rtrim_blanks(' + input + ')' && supportedType(target.field) === 'VARCHAR'
      && buildTree(doc, original, target, input).isEqualNode(ref), 'Wrapper text, type or expression tree disagrees.');
  } else {
    requireValue(tree.tagName === 'COLUMN_REFERENCE', 'Choose a direct column or a simple rtrim_blanks mapping.');
    requireValue(buildTree(doc, original, target, old).isEqualNode(tree), 'Original expression tree and mapping text disagree.');
  }
  return { ...target, old };
}

function checkFile(doc: Document) {
  const problem = exportIssue(doc);
  if (problem) throw new Error(problem);
}

function plan(original: Workspace, edits: readonly Edit[], literals: boolean, bindings: TableBindings) {
  const seen = new Set<string>();
  return edits.map(edit => {
    requireValue(!seen.has(fieldKey(edit)), 'Duplicate field change.');
    seen.add(fieldKey(edit));
    const target = editableTarget(original.document, original, edit, bindings);
    const { field, flow, node, old, tableMapping } = target;
    const replacementTree = buildTree(original.document, original, target, edit.replacement);
    requireValue(literals || replacementTree.tagName === 'COLUMN_REFERENCE',
      'Choose a qualified input column. Literal replacements are limited to the synthetic trial.');
    return { ...edit, flowName: flow.label, queryName: node.label, fieldName: field.name,
      original: old, syncTable: Boolean(tableMapping) };
  });
}

function transact(original: Workspace, edits: readonly Edit[], literals: boolean, variableEdits: readonly VariableEdit[] = []) {
  checkFile(original.document);
  const beforeBindings = bindTables(original);
  const changes = plan(original, edits, literals, beforeBindings);
  const variableChanges = planJobVariables(original, variableEdits).map(item => item.change)
    .filter(change => change.replacement !== change.original);
  if (!changes.length && !variableChanges.length) return { workspace: original, changes, variableChanges };
  const doc = original.document.cloneNode(true) as Document;
  const bindings = bindTables(original, doc);
  for (const change of changes) {
    const target = locate(doc, original, change, bindings);
    const { ui, expr, tree, tableMapping } = target;
    expr.replaceChild(buildTree(doc, original, target, change.replacement), tree);
    expr.setAttribute('expr', change.replacement);
    ui.setAttribute('value', change.replacement);
    tableMapping?.setAttribute('value', change.replacement);
  }
  for (const { change, property } of planJobVariables(original, variableChanges, doc)) {
    property.setAttribute('value', "'" + change.replacement + "'");
  }

  const workspace = parseWorkspace(new TextEncoder().encode(new XMLSerializer().serializeToString(doc)));
  checkFile(workspace.document);
  const restored = workspace.document.cloneNode(true) as Document;
  const undo = variableChanges.map(change => ({ ...change, replacement: change.original }));
  for (const [index, { change, property }] of planJobVariables(workspace, undo, restored).entries()) {
    requireValue(change.original === variableChanges[index]!.replacement, 'Export failed job default verification.');
    property.setAttribute('value', "'" + change.replacement + "'");
  }
  const parsedBindings = bindTables(workspace, restored);
  for (const change of changes) {
    const parsed = locate(restored, workspace, change, parsedBindings);
    requireValue(parsed.ui.getAttribute('value') === change.replacement && parsed.expr.getAttribute('expr') === change.replacement
      && Boolean(parsed.tableMapping) === change.syncTable
      && parsed.tree.isEqualNode(buildTree(restored, workspace, parsed, change.replacement)), 'Export failed mapping verification.');
    const before = locate(original.document, original, change, beforeBindings);
    parsed.expr.replaceChild(restored.importNode(before.tree, true), parsed.tree);
    parsed.expr.setAttribute('expr', change.original);
    parsed.ui.setAttribute('value', change.original);
    parsed.tableMapping?.setAttribute('value', change.original);
  }
  requireValue(restored.isEqualNode(original.document), 'Export would change unrelated XML.');
  return { workspace, changes, variableChanges };
}

// Restricted inputs can preview a validated mapping using the display model alone.
function previewModel(model: ExplorerModel, changes: Change[]): ExplorerModel {
  const definitions = model.definitions.map(flow => {
    if (!changes.some(change => change.flow === flow.id)) return flow;
    const nodes = flow.nodes.map(node => {
      const edits = changes.filter(change => change.query === node.id);
      if (!node.query || !edits.length) return node;
      const { mappings, clauses } = node.query;
      const updated = [...mappings];
      const entries = [...clauses.SELECT.entries];
      for (const edit of edits) {
        const text = { state: 'visible' as const, text: edit.replacement };
        updated[edit.index] = { ui: text, projection: text, inconsistent: false };
        entries[edit.index] = { text };
      }
      const query = { ...node.query, mappings: updated, clauses: { ...clauses, SELECT: { ...clauses.SELECT, entries } } };
      return { ...node, query };
    });
    return { ...flow, nodes };
  });
  return { ...model, definitions, definitionsById: new Map(definitions.map(def => [def.id, def])) };
}

export async function openTrial(workspace: Workspace) {
  if (workspace.originalBytes.byteLength !== 2349 || !globalThis.crypto?.subtle) return null;
  let digest: ArrayBuffer;
  try {
    digest = await crypto.subtle.digest('SHA-256', new Uint8Array(workspace.originalBytes));
  } catch {
    // Browser policy may restrict hashing. The viewer still accepts the file.
    return null;
  }
  const hex = Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, '0')).join('');
  if (hex !== trialDigest) return null;
  return (edits: readonly Edit[]) => transact(workspace, edits, true);
}

export function stageMappings(original: Workspace, edits: readonly Edit[]) {
  return transact(original, edits, false);
}

export async function openMappingEditor(workspace: Workspace) {
  let bindings: TableBindings = new Map();
  let bindingIssue: string | undefined;
  try {
    bindings = bindTables(workspace);
  } catch (failure) {
    bindingIssue = failure instanceof Error ? failure.message : 'Table mapping identity is uncertain.';
  }
  const fileIssue = bindingIssue ?? exportIssue(workspace.document);
  const trial = fileIssue ? null : await openTrial(workspace);
  const previewOnly = Boolean(fileIssue && !bindingIssue && bindings.size && !workspace.model.inventory.definitions.datastore);
  const stage = (edits: readonly Edit[], variables: readonly VariableEdit[] = []) => transact(workspace, edits, Boolean(trial), variables);
  function fieldIssue(address: FieldAddress) {
    try {
      editableTarget(workspace.document, workspace, address, bindings);
    } catch (failure) {
      return failure instanceof Error ? failure.message : 'Mapping details are unavailable.';
    }
  }
  function apply(edits: readonly Edit[], variables: readonly VariableEdit[] = []) {
    if (previewOnly) {
      const changes = plan(workspace, edits, false, bindings);
      const variableChanges = planJobVariables(workspace, variables).map(item => item.change);
      return { changes, variableChanges, model: previewModel(workspace.model, changes) };
    }
    const result = stage(edits, variables);
    return { changes: result.changes, variableChanges: result.variableChanges, model: result.workspace.model, workspace: result.workspace };
  }
  return { fileIssue, fieldIssue, literals: Boolean(trial), previewOnly, apply, stage };
}
