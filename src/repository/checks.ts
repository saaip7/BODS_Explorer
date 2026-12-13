import type { Change } from '../bods/editor.ts';
import type { ClauseName, Definition, Field, FlowNode, Workspace } from '../bods/types.ts';
import { children, expressionPolicy, tag } from '../bods/xml.ts';
import { catalogLookup, referenceName } from '../catalog/browse.ts';
import { projectCatalog } from '../catalog/extract.ts';
import { canonical, safeName } from '../catalog/safety.ts';
import { identity, qualified } from '../catalog/types.ts';
import type { CatalogStep, Content, RecordEntry, Reference, Snapshot } from '../catalog/types.ts';

export const verdicts = ['invalid', 'conflicting', 'ambiguous', 'not registered', 'unverified', 'new', 'changed', 'matched'] as const;
export type Verdict = typeof verdicts[number];
export interface Location {
  definition: string;
  child?: string;
  field?: number;
  clause?: ClauseName;
}
export interface Issue {
  status: Verdict;
  title: string;
  detail: string;
  location: Location;
  dependency: string;
  record?: string;
}
export interface Overlay {
  fields: readonly Field[];
  record: string;
  provenance: string;
}
export interface CheckResult {
  issues: readonly Issue[];
  byObject: ReadonlyMap<string, readonly Issue[]>;
  overlays: ReadonlyMap<string, Overlay>;
  dependencyCount: number;
  occurrenceCount: number;
  limited: boolean;
}

const MAX_ISSUES = 150_000;
const boolean = (value: string | null) => value === null ? null : /^(?:1|true|yes)$/i.test(value);
const decimal = (value: string | null) => value !== null && /^\d{1,8}$/.test(value) ? Number(value) : undefined;

function directCompatibility(input: Field, output: Field, singleInput: boolean): { status: Verdict; detail: string } {
  const a = input.datatype?.toUpperCase();
  const b = output.datatype?.toUpperCase();
  if (!a || a !== b || !['INT', 'VARCHAR', 'DECIMAL', 'NUMERIC'].includes(a)) {
    return { status: 'unverified', detail: 'Data type conversion or compatibility is unverified.' };
  }
  if (a === 'VARCHAR') {
    const from = decimal(input.size), to = decimal(output.size);
    if (from && to && from > to) return { status: 'invalid', detail: 'The direct input column can exceed the declared output length.' };
    if (!from || !to) return { status: 'unverified', detail: 'A VARCHAR length is unavailable.' };
  }
  if (a === 'DECIMAL' || a === 'NUMERIC') {
    const p = decimal(input.precision), q = decimal(output.precision);
    const s = decimal(input.scale), t = decimal(output.scale);
    if (!p || !q || s === undefined || t === undefined || s > p || t > q) {
      return { status: 'unverified', detail: 'Precision or scale is unavailable or outside the supported range.' };
    }
    if (s > t || p - s > q - t) return { status: 'invalid', detail: 'The input precision or scale exceeds the output capacity.' };
  }
  const fromNull = boolean(input.nullable), toNull = boolean(output.nullable);
  if (!singleInput || fromNull === null || toNull === null) {
    return { status: 'unverified', detail: 'Direct mapping nullability cannot be established from the available declarations.' };
  }
  if (fromNull && !toNull) return { status: 'invalid', detail: 'The input permits NULL and the direct output is declared non-nullable.' };
  return { status: 'matched', detail: 'The evidenced direct mapping constraints are compatible.' };
}

function completeFields(record: RecordEntry) {
  const { content } = record;
  return content.coverage.fields === 'complete' && content.fields.length > 0
    && content.fields.every(f => !/\((?:withheld|unavailable)\)$/.test(f.name))
    && new Set(content.fields.map(f => f.name)).size === content.fields.length;
}

function changedGroups(a: Content, b: Content) {
  const groups = ['fields', 'properties', 'steps', 'nodes', 'edges', 'members', 'table', 'tag'] as const;
  return groups.filter(key => canonical(a[key]) !== canonical(b[key])).join(', ');
}

function describeChanges(working: Content, registered: Content): string {
  const previous = new Map(registered.fields.map(field => [field.name, field]));
  const current = new Set(working.fields.map(field => field.name));
  const changes = working.fields.flatMap(field => {
    const prior = previous.get(field.name);
    return !prior ? [`added ${field.name}`] : canonical(field) === canonical(prior) ? [] : [`updated ${field.name}`];
  });
  for (const field of registered.fields) if (!current.has(field.name)) changes.push(`missing from working XML: ${field.name}`);
  const summary = changes.slice(0, 5).join(', ') + (changes.length > 5 ? ` and ${changes.length - 5} more` : '');
  const graph = working.nodes.length !== registered.nodes.length || working.edges.length !== registered.edges.length
    ? ` Working graph has ${working.nodes.length} nodes and ${working.edges.length} edges. Reference has ${registered.nodes.length} nodes and ${registered.edges.length} edges.` : '';
  return (summary ? ` Field differences: ${summary}.` : '') + graph;
}

function incomplete(content: Content): boolean {
  return content.coverage.structure === 'unsupported' || content.coverage.expressions === 'withheld'
    || content.fields.some(field => /\((?:withheld|unavailable)\)$/.test(field.name))
    || content.nodes.some(node => node.kind === 'unknown' || node.inputs.some(p => p.status !== 'resolved'));
}

export function checkWorkspace(workspace: Workspace, repository: Snapshot, pending: readonly Change[] = []): CheckResult {
  const lookup = catalogLookup(repository);
  const { model, document } = workspace;
  const normalized = projectCatalog(workspace);
  const contents = new Map(normalized.contents.map(entry => [entry.id, entry.content]));
  const local = new Map<string, string[]>();
  for (const { id, content } of normalized.contents) {
    const key = identity(content);
    const matches = local.get(key) ?? [];
    matches.push(id);
    local.set(key, matches);
  }
  const issues: Issue[] = [];
  const byObject = new Map<string, Issue[]>();
  const overlays = new Map<string, Overlay>();
  const dependencies = new Set<string>();
  const show = expressionPolicy(document.documentElement);
  const name = (s: string | null | undefined) => safeName(s) && show(s).state === 'visible' ? s : null;
  let limited = false;
  let occurrenceCount = 0;
  function add(status: Verdict, title: string, detail: string, location: Location, dependency?: string, record?: string) {
    if (issues.length >= MAX_ISSUES) { limited = true; return; }
    if (dependency) {
      occurrenceCount++;
      dependencies.add(dependency);
    }
    const issue = { status, title, detail, location, dependency: dependency ?? '', record };
    issues.push(issue);
    for (const id of [location.definition, location.child]) if (id) {
      const list = byObject.get(id) ?? [];
      list.push(issue);
      byObject.set(id, list);
    }
  }
  function lookupRef(ref: Reference, loc: Location, label: string, localNote = '') {
    const result = lookup.resolve(ref);
    const key = canonical(ref);
    const title = `${label} · ${referenceName(ref)}`;
    if (result.status === 'available') {
      add('matched', title, 'Exact approved identity in this snapshot.' + localNote, loc, key, result.id);
      return result.id;
    }
    const id = 'id' in result ? result.id : undefined;
    if (result.status === 'missing') add('not registered', title,
      'No approved definition in this profile. Check the identity or import an approved export. If genuinely new, create and validate it in native BODS.' + localNote, loc, key);
    else if (result.status === 'unknown') add('unverified', title, 'A required qualifier or identity is unavailable or withheld.' + localNote, loc, key);
    else add(result.status === 'conflict' ? 'conflicting' : 'ambiguous', title, 'Review the colliding repository versions before using this reference.' + localNote, loc, key, id);
  }
  function metadata(node: FlowNode, xml: Element, loc: Location) {
    if (!node.metadata) return;
    const { name: tableName, owner, datastore, status } = node.metadata;
    const physical = node.kind === 'source' || node.kind === 'databaseTarget';
    const ref: Reference = physical ? { kind: 'table', name: name(tableName), owner: name(owner),
      datastore: name(datastore), databaseWithheld: !!xml.getAttribute('database') }
      : { kind: 'fileFormat', name: name(tableName) };
    if (ref.kind === 'table') lookupRef({ kind: 'datastore', name: ref.datastore }, loc, 'Datastore');
    if (status === 'ambiguous') {
      add('ambiguous', referenceName(ref), 'Multiple local definitions match this reference.', loc, canonical(ref));
      return;
    }
    const registered = lookupRef(ref, loc, physical ? 'Table' : 'File format',
      status === 'resolved' ? ' This working file also defines the object.' : '');
    if (!registered) return;
    const entry = lookup.entries.get(registered)!;
    const explicit = node.fields.length ? node.fields : model.definitionsById.get(node.metadata.targetId ?? '')?.fields ?? [];
    if (explicit.length) {
      const catalogFields = new Map(entry.content.fields.map(field => [field.name, field]));
      const differing = explicit.some(field => {
        const other = catalogFields.get(field.name);
        return !other ? completeFields(entry) :
          (['datatype', 'size', 'precision', 'scale', 'nullable'] as const).some(key => field[key] !== null && other[key] !== null
            && (key === 'nullable' ? boolean(field[key]) !== boolean(other[key]) : field[key]?.toUpperCase() !== other[key]?.toUpperCase()));
      });
      if (differing) add('changed', 'Local schema differs', 'Explicit working fields were preserved. Review the approved reference schema.', loc, undefined, registered);
    } else if (entry.content.fields.length && !entry.content.fields.some(field => /\((?:withheld|unavailable)\)$/.test(field.name))) {
      overlays.set(node.id, { fields: entry.content.fields, record: registered,
        provenance: [repository.profileLabel, `r${repository.revision}`, entry.sources.map(p => p.sourceLabel).join(', '),
          `${entry.content.coverage.fields} field coverage`].join(' · ') });
    }
  }

  function column(flow: Definition, node: FlowNode, loc: Location, alias: string, field: string, direct: boolean) {
    const title = `${alias}.${field}`;
    const key = canonical([flow.id, node.id, alias, field]);
    const ports = node.inputs.filter(port => port.label === alias);
    if (ports.length > 1 || ports[0]?.status === 'ambiguous') {
      add('ambiguous', title, 'The input alias or its upstream port is ambiguous within this Data Flow.', loc, key);
      return;
    }
    const port = ports[0];
    const source = port?.sourceId ? flow.nodes.find(n => n.id === port.sourceId) : undefined;
    if (!port || !source || source.id === node.id || source.kind === 'unknown' || source.outputs.length !== 1) {
      add(!port && node.query?.clauses.FROM.state === 'present' ? 'invalid' : 'unverified', title,
        !port ? 'This qualifier is absent from the supported local FROM scope.' : 'The upstream column scope cannot be established.', loc, key);
      return;
    }
    if (source.metadata?.status === 'ambiguous') {
      add('ambiguous', title, 'The upstream definition is ambiguous in this XML.', loc, key);
      return;
    }
    const localSchema = model.definitionsById.get(source.metadata?.targetId ?? '')?.fields ?? [];
    const overlay = overlays.get(source.id);
    const fields = source.fields.length ? source.fields : localSchema.length ? localSchema : overlay?.fields ?? [];
    const reference = !source.fields.length && !localSchema.length && overlay ? lookup.entries.get(overlay.record) : undefined;
    const record = reference && overlay?.record;
    const matches = fields.filter(f => f.name === field);
    if (matches.length !== 1) {
      const proved = reference ? completeFields(reference) : source.query?.paired && source.fields.length
        && source.fields.every(f => !/^Field \d+$/.test(f.name));
      add(matches.length ? 'ambiguous' : proved ? 'invalid' : 'unverified', title,
        matches.length ? 'Multiple columns share this name in the input schema.'
          : proved ? 'Column absent from the evidenced complete upstream schema.'
          : 'No such column in the available schema. Partial or unavailable coverage cannot establish absence.', loc, key, record);
      return;
    }
    add('matched', title,
      reference ? 'Column found in the scoped approved schema.' : 'Column found in the explicit upstream XML schema. This is a local check.', loc, key, record);
    const target = loc.field === undefined ? undefined : node.fields[loc.field];
    if (target && direct) {
      const result = directCompatibility(matches[0]!, target, node.inputs.length === 1);
      add(result.status, `Mapping constraints · ${name(target.name) ?? 'output field'}`, result.detail, loc, undefined, record);
    }
  }

  function checkExpression(expr: Element, flow: Definition, node: FlowNode, loc: Location) {
    if (!expr.children.length || expr.textContent?.trim()) {
      add('unverified', 'Expression structure unavailable', 'No supported structured expression is available. Text alone does not establish a reference.', loc);
      return;
    }
    const trees = Array.from(expr.children);
    const stack = trees.map(tree => ({ tree, depth: 0 }));
    const declared = expr.getAttribute('expr');
    if (declared && show(declared).state !== 'visible') {
      add('unverified', 'Expression withheld', 'Protected expression content was excluded from the checks.', loc);
      return;
    }
    let unsupported = false;
    if (loc.clause === 'WHERE') add('unverified', 'Predicate semantics', 'Supported structured operands are checked locally. Predicate behavior requires native validation.', loc);
    let visited = 0;
    while (stack.length) {
      const { tree, depth } = stack.pop()!;
      if (depth > 48 || ++visited > 5000) { unsupported = true; break; }
      const standalone = depth === 0 && trees.length === 1;
      const form = tag(tree);
      if (form === 'COLUMN_REFERENCE' && tree.children.length === 0
        && Array.from(tree.attributes).every(a => a.name === 'qualifier1' || a.name === 'column')) {
        const alias = name(tree.getAttribute('qualifier1')), field = name(tree.getAttribute('column'));
        if (alias && field) {
          if (standalone && declared?.trim() !== `${alias}.${field}`) {
            add('unverified', 'Expression text and tree differ', 'A direct reference check requires the text and structured reference to agree.', loc);
          } else column(flow, node, loc, alias, field, standalone);
        } else unsupported = true;
      } else if (loc.clause === 'WHERE' && form === 'LOGICAL_OP' && tree.attributes.length === 1 && tree.children.length === 2
        && /^(?:EQ|NE|AND|OR|GE|LE|GT)$/.test(tree.getAttribute('op') ?? '')) {
        for (const child of Array.from(tree.children).reverse()) stack.push({ tree: child, depth: depth + 1 });
      } else if (form === 'FUNCTION_CALL') {
        const label = name(tree.getAttribute('name'));
        const builtin = tree.getAttribute('type') === 'DI' && label === 'rtrim_blanks' && tree.children.length === 1
          && Array.from(tree.attributes).every(a => a.name === 'name' || a.name === 'type');
        if (builtin) {
          const child = tree.children[0]!;
          const alias = name(child.getAttribute('qualifier1')), field = name(child.getAttribute('column'));
          if (tag(child) === 'COLUMN_REFERENCE' && alias && field && !child.children.length
            && Array.from(child.attributes).every(a => a.name === 'qualifier1' || a.name === 'column')
            && (!standalone || declared?.trim() === `rtrim_blanks(${alias}.${field})`)) {
            column(flow, node, loc, alias, field, false);
            add('unverified', 'Built-in expression semantics', 'The column reference was checked. Function behavior and output compatibility require native validation.', loc);
          } else unsupported = true;
        } else {
          const key = canonical(['scriptFunction', label]);
          const conflict = label && lookup.conflicts.get(key);
          const possible = label && lookup.entries.has(key);
          add(conflict ? conflict.ambiguous ? 'ambiguous' : 'conflicting' : 'unverified', label ? `Function · ${label}` : 'Function identity unavailable',
            'The native function binding, signature or lookup syntax is unverified. A same-named registered function does not prove this call binds to it.',
            loc, canonical(['function occurrence', label]), possible || conflict ? key : undefined);
        }
      } else if (form === 'VARIABLE_REFERENCE') {
        add('unverified', 'Variable reference', 'Job and Workflow variable binding across Data Flow calls is unverified.', loc);
      } else if (loc.clause !== 'WHERE' || form !== 'CONSTANT' && form !== 'CONSTANT_NULL') unsupported = true;
    }
    if (unsupported) add('unverified', 'Unsupported expression structure', 'This check covers verified column forms only. Use native BODS to validate the remaining expression.', loc);
  }

  function checkSteps(steps: readonly CatalogStep[], def: Definition) {
    for (const step of steps) {
      const loc = { definition: def.id, child: `${def.id}-${step.id}` };
      if (step.kind === 'call' && step.reference) {
        const refs = step.reference.name ? local.get(canonical([step.reference.kind, step.reference.name])) ?? [] : [];
        if (refs.length > 1) add('ambiguous', 'Local call', 'Multiple local definitions match the typed call.', loc, canonical(step.reference));
        else lookupRef(step.reference, loc, 'Call', refs.length ? ' The call resolves locally. Deployment is a separate check.' : '');
      } else if (step.kind === 'try' || step.kind === 'catch') checkSteps(step.steps, def);
      else add('unverified', 'Control step coverage', 'The call identity or references inside the script/control step are unsupported or withheld.', loc);
    }
  }

  const pendingByQuery = new Map<string, Map<number, Change>>();
  const pendingFlows = new Set<string>();
  for (const edit of pending) {
    const map = pendingByQuery.get(edit.query) ?? new Map();
    map.set(edit.index, edit);
    pendingByQuery.set(edit.query, map);
    pendingFlows.add(edit.flow);
  }
  for (const [ordinal, def] of model.definitions.entries()) {
    const el = document.documentElement.children[ordinal]!;
    const loc = { definition: def.id };
    const content = contents.get(def.id);
    if (content) {
      const key = identity(content);
      const registered = lookup.entries.get(key);
      const conflict = lookup.conflicts.get(key);
      const title = qualified(content);
      if (normalized.ambiguous.has(key) || (local.get(key)?.length ?? 0) > 1 || conflict?.ambiguous)
        add('ambiguous', title, 'The definition identity has multiple or withheld candidates.', loc, undefined, registered || conflict ? key : undefined);
      else if (conflict) add('conflicting', title, 'Resolve the approved repository conflict before comparing this definition.', loc, undefined, key);
      else if (content.table && (!content.table.owner || !content.table.datastore || content.table.databaseWithheld))
        add('unverified', title, 'Complete table identity is unavailable for definition comparison.', loc);
      else if (!registered) add('new', title, 'Working definition is a candidate. Validate in native BODS before exporting it for approved registration.', loc);
      else {
        const differences = changedGroups(content, registered.content);
        if (pendingFlows.has(def.id)) add('unverified', title, 'An applied in-memory correction has no serialized XML for definition comparison.', loc, undefined, key);
        else if (differences) add('changed', title, `Retained definition differs in ${differences}.${describeChanges(content, registered.content)} Review coverage before registering a revision.`, loc, undefined, key);
        else if (incomplete(content) || canonical(content.coverage) !== canonical(registered.content.coverage))
          add('unverified', title, 'Retained content agrees. Differing coverage or withheld content prevents a complete comparison.', loc, undefined, key);
        else add('matched', title, 'Identical retained metadata under the approved identity. Coverage still applies.', loc, undefined, key);
      }
      if (content.table) lookupRef({ kind: 'datastore', name: content.table.datastore }, loc, 'Table datastore');
      for (const ref of content.members) lookupRef(ref, loc, 'Project job membership');
      checkSteps(content.steps, def);
    } else add('unverified', 'Definition identity unavailable', 'The object identity is unsupported, incomplete or withheld.', loc);
    const transforms = children(el, 'DITransforms').flatMap(block => Array.from(block.children));
    for (const [i, node] of def.nodes.entries()) metadata(node, transforms[i]!, { ...loc, child: node.id });
    for (const [i, node] of def.nodes.entries()) {
      const nodeLoc = { ...loc, child: node.id };
      if (node.kind === 'unknown') add('unverified', 'Unsupported transform', 'Additional dependencies may be present in this transform.', nodeLoc);
      if (!node.query) continue;
      const query = node.query;
      for (const input of node.inputs) if (input.status !== 'resolved') {
        const alias = name(input.label);
        add(input.status === 'ambiguous' ? 'ambiguous' : 'unverified', alias ? `Input · ${alias}` : 'Input identity withheld',
          'This port has no unique upstream connection within the working Data Flow.', { ...nodeLoc, clause: 'FROM' }, canonical([def.id, node.id, input.id]));
      }
      const selects = children(transforms[i]!, 'DISelect');
      for (const clause of ['FROM', 'SELECT', 'WHERE', 'GROUP BY', 'ORDER BY'] as const) {
        if (query.clauses[clause].state === 'unsupported') {
          add('unverified', `${clause} coverage`, 'This clause contains unsupported syntax.', { ...nodeLoc, clause });
        }
      }
      for (const [field, expr] of selects.flatMap(sel => children(sel, 'DIProjection'))
        .flatMap(proj => children(proj, 'DIExpression')).entries()) {
        const mappingLoc: Location = query.paired ? { ...nodeLoc, field } : { ...nodeLoc, clause: 'SELECT' };
        const edit = pendingByQuery.get(node.id)?.get(field);
        if (edit) {
          const [alias, col, extra] = edit.replacement.split('.');
          if (!extra && name(alias) && name(col)) column(def, node, mappingLoc, alias!, col!, true);
          else add('unverified', 'In-memory expression coverage', 'The replacement has no supported direct column reference to check.', mappingLoc);
        } else if (query.paired && query.mappings[field]?.inconsistent) {
          add('unverified', 'Mapping representations disagree', 'Resolve inconsistent UI and projection text before relying on the column check.', mappingLoc);
        } else checkExpression(expr, def, node, mappingLoc);
      }
      for (const select of selects) {
        for (const where of children(select, 'DIWhere')) for (const expr of children(where, 'DIExpression'))
          checkExpression(expr, def, node, { ...nodeLoc, clause: 'WHERE' });
        for (const group of children(select, 'DIOrderBys')) for (const item of children(group, 'DIOrderBy'))
          for (const expr of children(item, 'DIExpression')) checkExpression(expr, def, node, { ...nodeLoc, clause: 'ORDER BY' });
      }
    }
  }
  return { issues, byObject, overlays, dependencyCount: dependencies.size, occurrenceCount, limited };
}
