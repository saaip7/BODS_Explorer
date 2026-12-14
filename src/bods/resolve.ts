import { queryInputs, readQuery } from './query.ts';
import type { ShowExpression } from './query.ts';
import { caseSwitches } from './transformXml.ts';
import { nodeLabels } from './types.ts';
import type { Definition, DefinitionKind, FlowEdge, FlowNode, InputPort, MetadataReference, NodeKind, Port } from './types.ts';
import { attributes, children, displayName, displayTag, isTableSetting, readFields, readProperties, schemaColumns, singleChildName, tag, uiName } from './xml.ts';
import type { Report } from './xml.ts';

interface Entry {
  id: string;
  kind: DefinitionKind;
  element: Element;
}

type Index = Map<string, Entry[]>;

function indexEntry(index: Index, key: string, entry: Entry) {
  const matches = index.get(key) ?? [];
  matches.push(entry);
  index.set(key, matches);
}

function identity(datastore: string | null, owner: string | null, table: string | null) {
  return JSON.stringify([datastore, owner, table]);
}

export function metadataIndex(entries: readonly Entry[]) {
  const tables: Index = new Map();
  const formats: Index = new Map();
  const datastores: Index = new Map();
  const byDatastore: Index = new Map();
  for (const entry of entries) {
    const { kind, element } = entry;
    const name = element.getAttribute('name');
    const datastore = element.getAttribute('datastore');
    if (kind === 'table' && name) indexEntry(tables, identity(datastore, element.getAttribute('owner'), name), entry);
    if (kind === 'table' && datastore) indexEntry(byDatastore, datastore, entry);
    if (kind === 'fileFormat' && name) indexEntry(formats, name, entry);
    if (kind === 'datastore' && name) indexEntry(datastores, name, entry);
  }
  return { tables, formats, datastores, byDatastore };
}

type MetadataIndex = ReturnType<typeof metadataIndex>;

export function definitionMetadata(entry: Entry, index: MetadataIndex, report: Report): Pick<Definition, 'fields' | 'properties' | 'owner' | 'datastore' | 'tableIds'> {
  const { element, kind, id } = entry;
  if (kind === 'table') {
    const columns = children(element, 'DIColumn');
    const keys = children(element, 'DIPrimaryKey').flatMap((key) => children(key, 'DIPrimaryKeyColumn'));
    const keyNames = new Set(keys.map((key) => key.getAttribute('name')));
    const fields = readFields(columns).map((field, ordinal) => ({
      ...field, key: keyNames.has(columns[ordinal]!.getAttribute('name')) ? 'Primary' : field.key,
    }));
    const properties = attributes(element, 'DIProperties').flatMap((attr) => {
      const name = attr.getAttribute('name');
      const value = attr.getAttribute('value') ?? '';
      return name && isTableSetting(name, value) ? [{ name, value }] : [];
    });
    for (const [ordinal, tableIndex] of children(element, 'DITableIndex').entries()) {
      const names = children(tableIndex, 'DIIndexColumn').map((column) => displayName(column.getAttribute('name')) ?? 'Protected column');
      if (names.length) properties.push({ name: `Index ${ordinal + 1}${tableIndex.getAttribute('unique') === 'true' ? ' (unique)' : ''}`, value: names.join(', ') });
    }
    return { fields, properties, owner: displayName(element.getAttribute('owner')), datastore: displayName(element.getAttribute('datastore')), tableIds: [] };
  }
  if (kind === 'datastore') {
    const name = element.getAttribute('name') ?? '';
    const matches = index.datastores.get(name);
    if (matches && matches.length > 1) report('DATASTORE_AMBIGUOUS', 'More than one datastore has this logical name. Tables cannot be uniquely assigned.', id);
    return { fields: [], properties: [], tableIds: matches?.length === 1 ? (index.byDatastore.get(name) ?? []).map((entry) => entry.id) : [] };
  }
  if (kind === 'fileFormat') return { fields: readFields(schemaColumns(element)), properties: readProperties(element), tableIds: [] };
  const fields = kind === 'job' || kind === 'workflow' || kind === 'scriptFunction'
    ? children(element, 'DIVariables').flatMap((block) => readFields(children(block, 'DIElement'))) : [];
  return { fields, properties: [], tableIds: [] };
}

function nodeKind(element: Element): NodeKind {
  switch (tag(element)) {
    case 'DIQuery': return 'query';
    case 'DIDatabaseTableSource': return 'source';
    case 'DIFileSource': return 'fileSource';
    case 'DIDatabaseTableTarget': return 'databaseTarget';
    case 'DIFileTarget': return 'fileTarget';
    case 'DITransformCall': return element.getAttribute('name') === 'Merge' ? 'merge' : 'unknown';
    default: return 'unknown';
  }
}

function reference(node: Element, kind: NodeKind, index: MetadataIndex): MetadataReference | undefined {
  if (kind === 'source' || kind === 'databaseTarget') {
    const table = node.getAttribute('tableName');
    const datastore = node.getAttribute('datastoreName');
    const owner = node.getAttribute('ownerName');
    const database = node.getAttribute('database');
    const matches = table && datastore && owner ? (index.tables.get(identity(datastore, owner, table)) ?? []).filter(
      ({ element }) => database === null || element.getAttribute('database') === database,
    ) : [];
    return { ...target(matches), name: displayName(table), owner: displayName(owner), datastore: displayName(datastore) };
  }
  if (kind === 'fileSource' || kind === 'fileTarget') {
    const name = node.getAttribute('formatName');
    return { ...target(name ? index.formats.get(name) ?? [] : []), name: displayName(name) };
  }
}

function target(matches: Entry[]): Pick<MetadataReference, 'status' | 'targetId'> {
  if (matches.length === 1) return { status: 'resolved', targetId: matches[0]!.id };
  return { status: matches.length ? 'ambiguous' : 'missing' };
}

function ports(elements: readonly Element[], id: string, direction: string, attribute = 'name') {
  return elements.map((element, index) => {
    const name = element.getAttribute(attribute);
    return { name, port: { id: `${id}-${direction}-${index + 1}`, label: displayName(name) ?? `${direction} ${index + 1}` } };
  });
}

export const transformNames = new Map([
  ['SQL', 'SQL'], ['Merge', 'Merge'], ['Pivot', 'Pivot'], ['Case_Operation', 'Case Operation'], ['Map_Operation', 'Map Operation'],
  ['Table_Comparison', 'Table Comparison'], ['Key_Generation', 'Key Generation'], ['Map_CDC_Operation', 'Map CDC Operation'],
]);

export function namedTransform(element: Element) {
  return tag(element) === 'DITransformCall' ? transformNames.get(element.getAttribute('name') ?? '') : undefined;
}

export function readFlow(element: Element, flowId: string, metadata: MetadataIndex, show: ShowExpression, report: Report, inspect = false) {
  const elements = children(element, 'DITransforms').flatMap((block) => Array.from(block.children));
  const outputs = new Map<string, { nodeId: string; port: Port }[]>();
  const edges: FlowEdge[] = [];
  const entries = elements.map((node, ordinal) => {
    const id = `${flowId}-node-${ordinal + 1}`;
    const kind = nodeKind(node);
    const transform = inspect ? namedTransform(node) : undefined;
    const switches = transform === 'Case Operation' ? caseSwitches(node) : undefined;
    const explicitOutputs = children(node, 'DIOutputView');
    const declared = kind === 'query' || kind === 'merge' || transform === 'SQL' || (transform && !explicitOutputs.length) ? children(node, 'DISchema')
      : kind === 'source' || kind === 'fileSource' || kind === 'unknown' ? explicitOutputs : [];
    const nodeOutputs = switches ? ports(switches, id, 'Output', 'outputView') : ports(declared, id, 'Output');
    if (transform === 'SQL' || switches) for (const { port } of nodeOutputs) {
      if (show(port.label).state === 'protected') port.label = 'Protected output';
    }
    for (const { name, port } of nodeOutputs) {
      if (!name) {
        report('OUTPUT_UNNAMED', 'An output declaration has no reference name.', flowId, id);
        continue;
      }
      const matches = outputs.get(name) ?? [];
      if (matches.length === 1) report('PORT_DUPLICATE', 'Multiple output declarations share a local reference name.', flowId, matches[0]!.nodeId);
      matches.push({ nodeId: id, port });
      outputs.set(name, matches);
    }
    return { node, id, kind, nodeOutputs, transform };
  });

  const nodes: FlowNode[] = entries.map(({ node, id, kind, nodeOutputs, transform }, ordinal) => {
    const inputElements = kind === 'query' ? queryInputs(node)
      : kind === 'source' || kind === 'fileSource' ? [] : children(node, 'DIInputView');
    const inputs = ports(inputElements, id, 'Input').map(({ name, port }): InputPort => {
      const matches = name ? outputs.get(name) ?? [] : [];
      const match = matches[0];
      if (matches.length === 1 && match) {
        edges.push({ id: port.id, source: match.nodeId, target: id, outputId: match.port.id, inputId: port.id });
        return { ...port, status: 'resolved', sourceId: match.nodeId };
      }
      const ambiguous = matches.length > 1;
      report(ambiguous ? 'PORT_AMBIGUOUS' : 'PORT_MISSING', ambiguous
        ? 'An input matches multiple outputs in this dataflow.' : 'An input has no matching output in this dataflow.', flowId, id);
      return { ...port, status: ambiguous ? 'ambiguous' : 'missing' };
    });
    const referenceInfo = reference(node, kind, metadata);
    if (referenceInfo && referenceInfo.status !== 'resolved') report('SCHEMA_UNAVAILABLE', referenceInfo.status === 'missing'
      ? 'The referenced metadata definition is missing from this export.' : 'The qualified metadata reference matches multiple definitions.', flowId, id);
    const query = kind === 'query' ? readQuery(node, show, report, flowId, id) : undefined;
    const fields = query?.fields ?? (kind === 'merge' || transform === 'SQL' ? readFields(schemaColumns(node))
      : kind === 'source' || kind === 'fileSource'
        ? readFields(children(node, 'DIOutputView').flatMap((view) => children(view, 'DIElement'))) : []);
    if (kind === 'merge' && !fields.length) report('SCHEMA_UNAVAILABLE', 'Merge has no explicit output columns.', flowId, id);
    const xmlTag = displayTag(node, 'Unsupported transform');
    const sqlName = transform === 'SQL' ? uiName(node) ?? displayName(singleChildName(node, 'DISchema')) : null;
    const label = (sqlName && show(sqlName).state === 'visible' ? sqlName : undefined)
      ?? (kind === 'query' ? displayName(singleChildName(node, 'DISchema')) : undefined)
      ?? (kind === 'source' || kind === 'databaseTarget' ? referenceInfo?.name : undefined)
      ?? (kind === 'unknown' ? undefined : uiName(node))
      ?? referenceInfo?.name
      ?? (nodeOutputs.length === 1 && kind !== 'unknown' ? displayName(nodeOutputs[0]!.name) : undefined)
      ?? transform
      ?? (kind === 'merge' ? 'Merge' : kind === 'unknown' ? xmlTag : `${nodeLabels[kind]} ${ordinal + 1}`);
    if (kind === 'unknown' && !transform) report('NODE_UNSUPPORTED', `Node ${ordinal + 1} uses an unsupported transform.`, flowId, id);
    return { id, kind, label, tag: xmlTag, inputs, outputs: nodeOutputs.map(({ port }) => port),
      fields, queryFields: query?.fields.length, query, metadata: referenceInfo, properties: readProperties(node) };
  });
  return { nodes, edges };
}
