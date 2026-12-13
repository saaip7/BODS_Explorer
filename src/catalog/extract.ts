import { parseWorkspace } from '../bods/parse.ts';
import { queryInputs } from '../bods/query.ts';
import { children, expressionPolicy, isKnownSetting, isTableSetting, schemaColumns, tag } from '../bods/xml.ts';
import type { Clause, ClauseName, Field, SafeText, Step, Workspace } from '../bods/types.ts';
import { expressionColumns, fingerprint, MAX_RECORDS, MAX_XML_BYTES, safeName, safeTag } from './safety.ts';
import { identity } from './types.ts';
import type { Candidate, CatalogNode, CatalogStep, Content, CoverageInfo, Reference, Source } from './types.ts';

export interface Extraction {
  candidates: Candidate[];
  ambiguous: Set<string>;
  omitted: number;
  unsupported: number;
  withheld: number;
  definitions: number;
  references: number;
}

export function projectCatalog({ document, model }: Workspace) {
  if (model.definitions.length > MAX_RECORDS) throw new Error('The XML exceeds the definition limit.');
  const root = document.documentElement;
  const show = expressionPolicy(root);
  const safe = (s: string | null | undefined) => safeName(s) && show(s).state === 'visible';
  const name = (s: string | null | undefined) => safe(s) ? s! : null;
  const typeTag = (s: string) => safeTag(s) && show(s).state === 'visible' ? s : 'Unsupported';
  const contents: { id: string; content: Content }[] = [];
  const dbScopes = new Map<string, string | null>();
  const ambiguous = new Set<string>();
  let omitted = 0;
  let unsupported = 0;
  let withheld = 0;
  let references = 0;
  const fields = (list: readonly Field[], declarations: readonly Element[]) => list.map((f, i): Field => {
    const raw = declarations[i]?.getAttribute('name');
    const fieldName = name(raw);
    if (!fieldName) withheld++;
    return { name: fieldName ?? `Field ${i + 1} (${raw ? 'withheld' : 'unavailable'})`, datatype: name(f.datatype), size: f.size,
      precision: f.precision, scale: f.scale, nullable: f.nullable, key: f.key, parameter: name(f.parameter) };
  });
  const retain = (value: SafeText, isAllowed: (s: string) => boolean): SafeText => {
    if (value.state === 'visible' && isAllowed(value.text)) return { state: 'visible', text: value.text };
    if (value.state === 'missing') return { state: 'missing' };
    withheld++;
    return { state: 'protected' };
  };
  function steps(list: readonly Step[], el: Element, local: (id: string) => string, depth = 0): CatalogStep[] {
    if (depth > 14) throw new Error('The control structure exceeds the import depth limit.');
    const xml = children(el, 'DISteps').flatMap(block => Array.from(block.children).flatMap(step =>
      tag(step) === 'DITryStep' ? [step, ...children(step, 'DICatch')] : [step]));
    return list.map((step, i): CatalogStep => {
      const base = { id: local(step.id), block: step.block && local(step.block) };
      if (step.kind === 'call') {
        references++;
        return { ...base, kind: 'call', reference: step.outcome.status === 'unsupported' ? null : {
          kind: step.outcome.targetKind, name: name(xml[i]?.getAttribute('name')),
        } };
      }
      if (step.kind === 'try' || step.kind === 'catch') {
        return { ...base, kind: step.kind, tryId: step.tryId && local(step.tryId), steps: steps(step.steps, xml[i]!, local, depth + 1) };
      }
      if (step.kind === 'unknown') unsupported++;
      if (step.kind === 'script') withheld++;
      return { ...base, kind: step.kind, actions: 'actions' in step
        ? step.actions?.filter((a): a is 'Assignment' | 'Function call' => a === 'Assignment' || a === 'Function call') : undefined };
    });
  }
  for (const [index, definition] of model.definitions.entries()) {
    const el = root.children[index]!;
    const rawTag = tag(el);
    if (/Ref$/.test(rawTag)) { references++; omitted++; continue; }
    const logicalName = name(el.getAttribute('name'));
    if (!logicalName) { omitted++; continue; }
    const xmlTag = typeTag(rawTag);
    const kind = xmlTag === 'DIProject' ? 'project' : definition.kind;
    const local = (id: string) => id.slice(definition.id.length + 1);
    const declarations = kind === 'table' ? children(el, 'DIColumn') : kind === 'fileFormat' ? schemaColumns(el)
      : children(el, 'DIVariables').flatMap(block => children(block, 'DIElement'));
    const normalizedFields = fields(definition.fields, declarations);
    const table = kind === 'table' ? {
      datastore: name(definition.datastore), owner: name(definition.owner), databaseWithheld: !!el.getAttribute('database'),
    } : undefined;
    if (table?.databaseWithheld || kind === 'datastore' || kind === 'scriptFunction') withheld++;
    const nodeElements = children(el, 'DITransforms').flatMap(group => Array.from(group.children));
    const initialWithheld = withheld;
    const nodes = definition.nodes.map((node, i): CatalogNode => {
      const xml = nodeElements[i]!;
      const declarations = node.kind === 'query' || node.kind === 'merge' ? schemaColumns(xml)
        : children(xml, 'DIOutputView').flatMap(view => children(view, 'DIElement'));
      const normalizedFields = fields(node.fields, declarations);
      const query = node.query;
      const metadata = node.metadata;
      let reference: Reference | undefined;
      if (metadata) {
        references++;
        reference = node.kind === 'source' || node.kind === 'databaseTarget' ? {
          kind: 'table', name: name(metadata.name), owner: name(metadata.owner), datastore: name(metadata.datastore),
          databaseWithheld: !!xml.getAttribute('database'),
        } : { kind: 'fileFormat', name: name(metadata.name) };
        if (reference.kind === 'table' && reference.databaseWithheld) withheld++;
      }
      const aliases = new Set(queryInputs(xml).map(spec => name(spec.getAttribute('name'))));
      function verifiedExpression(s: string, predicate = false) {
        return expressionColumns(s, predicate)?.every(col => aliases.has(col.split('.')[0]!)) ?? false;
      }
      function queryData(q: NonNullable<typeof query>): NonNullable<CatalogNode['query']> {
        // Direct mappings require agreement between the parser's paired text and the scoped column reference tree.
        const projections = children(xml, 'DISelect').flatMap(select => children(select, 'DIProjection'))
          .flatMap(projection => children(projection, 'DIExpression'));
        const directMapping = (s: string, field: number): boolean => {
          const projection = projections[field];
          const child = projection?.children[0];
          const qualifier = child?.getAttribute('qualifier1');
          const column = child?.getAttribute('column');
          return q.paired && projection?.children.length === 1 && !!child && tag(child) === 'COLUMN_REFERENCE'
            && child.children.length === 0 && Array.from(child.attributes).every(a => a.name === 'column' || a.name === 'qualifier1')
            && !!qualifier && !!column && s.trim() === `${qualifier}.${column}` && verifiedExpression(s);
        };
        const mappings = q.mappings.map((m, field) => ({
          ui: retain(m.ui, s => !m.inconsistent && directMapping(s, field)),
          projection: m.projection && retain(m.projection, s => !m.inconsistent && directMapping(s, field)),
          inconsistent: m.inconsistent,
        }));
        const readClause = (clause: ClauseName): Clause => ({
          state: q.clauses[clause].state,
          entries: q.clauses[clause].entries.map((entry, field) => ({
            text: retain(entry.text, s => clause === 'FROM' ? safe(s) && aliases.has(s)
              : clause === 'SELECT' ? !q.mappings[field]?.inconsistent && directMapping(s, field)
              : clause === 'ORDER BY' ? verifiedExpression(s) : clause === 'WHERE' && verifiedExpression(s, true)),
            direction: entry.direction,
          })),
        });
        const clauses = {
          SELECT: readClause('SELECT'), FROM: readClause('FROM'), WHERE: readClause('WHERE'),
          'GROUP BY': readClause('GROUP BY'), 'ORDER BY': readClause('ORDER BY'),
        };
        return { paired: q.paired, mappings, clauses };
      }
      if (node.kind === 'unknown') unsupported++;
      return { id: local(node.id), kind: node.kind, label: name(node.label) ?? `Node ${i + 1} (withheld)`,
        tag: typeTag(node.tag), fields: normalizedFields, reference, query: query && queryData(query),
        inputs: node.inputs.map(p => ({ id: local(p.id), label: name(p.label) ?? 'Withheld input', status: p.status,
          sourceId: p.sourceId && local(p.sourceId) })),
        outputs: node.outputs.map(p => ({ id: local(p.id), label: name(p.label) ?? 'Withheld output' })),
        properties: node.properties.filter(p => isKnownSetting(p.name, p.value) && show(p.value).state === 'visible'),
      };
    });
    const isUnsupported = kind === 'unknown';
    if (isUnsupported) unsupported++;
    const control = steps(definition.steps, el, local);
    // Named membership is explicit in the export. It does not establish execution order.
    const members: Reference[] = kind === 'project' ? children(el, 'DIJobRef')
      .map(ref => ({ kind: 'job', name: name(ref.getAttribute('name')) })) : [];
    references += members.length + (table?.datastore ? 1 : 0);
    withheld += members.filter(member => !member.name).length;
    const columns = new Set(normalizedFields.map(field => field.name));
    const indexes = kind === 'table' ? children(el, 'DITableIndex').flatMap((index, i) => {
      const names = children(index, 'DIIndexColumn').map(col => name(col.getAttribute('name')));
      const value = names.join(', ');
      if (!names.length || value.length > 512 || names.some(column => !column || !columns.has(column))) {
        withheld++;
        return [];
      }
      return [{ name: `Index ${i + 1}${index.getAttribute('unique') === 'true' ? ' (unique)' : ''}`, value }];
    }) : [];
    const allFields = [...normalizedFields, ...nodes.flatMap(node => node.fields)];
    const flowPartial = nodes.some(node => node.kind === 'unknown' || node.inputs.some(port => port.status !== 'resolved') ||
      node.query && (!node.query.paired || Object.values(node.query.clauses).some(clause => clause.state === 'unsupported')));
    const coverage: CoverageInfo = {
      structure: isUnsupported ? 'unsupported' : kind === 'project'
        ? members.length && members.every(member => member.name) && members.length === el.children.length ? 'complete' : 'partial'
        : flowPartial || !nodes.length && !control.length ? 'partial' : 'complete',
      fields: allFields.length ? 'partial' : 'unknown',
      types: allFields.length ? allFields.every(f => f.datatype) ? 'complete' : 'partial' : 'unknown',
      keys: indexes.length || allFields.some(f => f.key !== null) ? 'partial' : 'unknown',
      nullability: allFields.length ? allFields.every(f => f.nullable !== null) ? 'complete' : 'partial' : 'unknown',
      expressions: nodes.some(node => node.query) ? withheld > initialWithheld ? 'withheld' : 'partial' : 'unknown',
    };
    const content: Content = { kind, name: logicalName, tag: xmlTag, table, fields: normalizedFields,
      properties: [...definition.properties.filter(p => (isKnownSetting(p.name, p.value) || isTableSetting(p.name, p.value))
        && show(p.value).state === 'visible'), ...indexes],
      steps: control, nodes, edges: definition.edges.map(e => ({
        id: local(e.id), source: local(e.source), target: local(e.target), outputId: local(e.outputId), inputId: local(e.inputId),
      })), members, coverage };
    if (table) {
      const key = identity(content);
      const rawDatabase = el.getAttribute('database') || null;
      if (dbScopes.has(key) && dbScopes.get(key) !== rawDatabase) ambiguous.add(key);
      dbScopes.set(key, rawDatabase);
    }
    contents.push({ id: definition.id, content });
  }
  return { contents, ambiguous, omitted, unsupported, withheld, definitions: model.definitions.length, references };
}

export async function extractCatalog(bytes: Uint8Array, source: Omit<Source, 'repositoryVersion' | 'productVersion'>): Promise<Extraction> {
  if (bytes.byteLength > MAX_XML_BYTES) throw new Error('The XML exceeds the import size limit.');
  const workspace = parseWorkspace(bytes);
  const { contents, ...summary } = projectCatalog(workspace);
  const sources = [{ ...source, repositoryVersion: workspace.model.repositoryVersion, productVersion: workspace.model.productVersion }];
  const candidates: Candidate[] = [];
  for (let i = 0; i < contents.length; i += 64) {
    candidates.push(...await Promise.all(contents.slice(i, i + 64).map(async ({ content }) => ({
      content, sources, fingerprint: await fingerprint(content),
    }))));
  }
  return { candidates, ...summary };
}
