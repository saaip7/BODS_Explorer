import { inspectWorking } from '../bods/inspection.ts';
import { readVariableBindings } from '../bods/jobVariables.ts';
import type { JobVariable } from '../bods/jobVariables.ts';
import { parseWorkspace } from '../bods/parse.ts';
import { annotationElements, caseSwitches, sqlConfigurationElements } from '../bods/transformXml.ts';
import type { ClauseName, Field } from '../bods/types.ts';
import { attributes, children, expressionPolicy, schemaColumns } from '../bods/xml.ts';
import { scanSource } from './positions.ts';
import type { SourceRef } from './positions.ts';

export interface Destination {
  id: string;
  field?: number;
  part?: ClauseName | 'Mapping' | 'Metadata' | 'Column' | 'Case branch' | 'SQL configuration' | 'Variable' | 'Job default';
  entry?: number;
}
export const keyOf = (dest: Destination) => JSON.stringify([dest.id, dest.field, dest.part, dest.entry]);

export function indexDocument(text: string, document: string, version: number) {
  const steps = new Map<Element, string>();
  const workspace = parseWorkspace(new TextEncoder().encode(text));
  const { document: dom } = workspace;
  const { refs, at } = scanSource(text, document, version);
  const elements = Array.from(dom.querySelectorAll('*'));
  const source = new Map<Element, SourceRef>();
  if (elements.length !== refs.length) throw new Error('XML index size mismatch.');
  for (const ref of refs) {
    const el = elements[ref.id]!;
    const parent = ref.parent < 0 ? dom : elements[ref.parent]!;
    if (el.tagName !== ref.tag || el !== parent.children[ref.ordinal]) throw new Error('XML index path mismatch.');
    source.set(el, ref);
  }
  const { model, details, annotations } = inspectWorking(workspace, (step, element) => steps.set(element, step.id));
  const variables = new Map<string, readonly JobVariable[]>();
  const showVariable = expressionPolicy(dom.documentElement);
  const visual = new Map<number, Destination>();
  const ranges = new Map<string, SourceRef>();
  const identities = new Map<string, string>();
  const unique = new Map<string, Destination | null>();
  const owners = new Map<string, string>();
  function link(element: Element, dest: Destination, identity?: string) {
    const ref = source.get(element)!;
    visual.set(ref.id, dest);
    const key = keyOf(dest);
    ranges.set(key, ref);
    if (identity) {
      identities.set(key, identity);
      unique.set(identity, unique.has(identity) ? null : dest);
    }
  }
  function columns(id: string, fields: readonly Field[], xml: Element[], scope?: string) {
    xml.forEach((element, field) => link(element, { id, field, part: 'Column' },
      scope && fields[field]?.name === element.getAttribute('name') ? JSON.stringify([scope, 'column', fields[field].name]) : undefined));
  }

  const scopes = model.definitions.map(def => JSON.stringify([def.kind, def.datastore, def.owner, def.label]));
  const duplicates = new Set<string>();
  const seen = new Set<string>();
  for (const name of scopes) {
    if (seen.has(name)) duplicates.add(name);
    seen.add(name);
  }
  model.definitions.forEach((def, ordinal) => {
    const xml = dom.documentElement.children[ordinal]!;
    const name = scopes[ordinal]!;
    const scope = !duplicates.has(name) && def.label === xml.getAttribute('name') ? name : undefined;
    link(xml, { id: def.id }, scope);
    if (def.kind === 'job' || def.kind === 'workflow') {
      const bindings = readVariableBindings(xml, showVariable);
      variables.set(def.id, bindings.map(binding => binding.variable));
      bindings.forEach(({ variable, declaration, property }, field) => {
        const stable = scope && variable.field.name === declaration.getAttribute('name')
          ? JSON.stringify([scope, 'variable', variable.field.name]) : undefined;
        link(declaration, { id: def.id, part: 'Variable', field }, stable);
        if (property) link(property, { id: def.id, part: 'Job default', field }, stable && stable + '/default');
      });
    }
    if (def.kind === 'table') columns(def.id, def.fields, children(xml, 'DIColumn'), scope);
    if (def.kind === 'fileFormat') columns(def.id, def.fields, schemaColumns(xml), scope);
    if (annotations.has(def.id)) annotationElements(xml).forEach((annotation, entry) => {
      const note = annotations.get(def.id)?.[entry];
      if (!note) return;
      owners.set(note.id, def.id);
      link(annotation, { id: note.id }, scope && note.label === annotation.getAttribute('name')
        ? JSON.stringify([scope, 'annotation', note.label]) : undefined);
    });
    const transforms = children(xml, 'DITransforms').flatMap(group => Array.from(group.children));
    def.nodes.forEach((node, position) => {
      const el = transforms[position]!;
      const { id, query } = node;
      const detail = details.get(id);
      owners.set(id, def.id);
      const nodeScope = scope && (node.kind !== 'unknown' || detail?.transform) &&
        def.nodes.filter(other => other.kind === node.kind && other.label === node.label).length === 1
        ? JSON.stringify([scope, node.kind, node.label, node.metadata?.datastore, node.metadata?.owner]) : undefined;
      link(el, { id }, nodeScope);
      if (!query) {
        const fields = detail?.sql ? children(el, 'DISchema').flatMap(schema => children(schema, 'DIElement'))
          : node.kind === 'merge' ? schemaColumns(el)
          : children(el, 'DIOutputView').flatMap(view => children(view, 'DIElement'));
        if (node.fields.length === fields.length) columns(id, node.fields, fields, nodeScope);
        if (detail?.sql) sqlConfigurationElements(el).forEach((element, entry) => {
          const config = detail.sql?.configurations[entry];
          link(element, { id, part: 'SQL configuration', entry }, nodeScope && config?.databaseType
            ? JSON.stringify([nodeScope, 'sql', config.databaseType, config.databaseVersion]) : undefined);
        });
        if (detail?.caseDetail) caseSwitches(el)?.forEach((element, entry) => {
          const branch = detail.caseDetail?.branches[entry];
          const dest = { id, part: 'Case branch', entry } as const;
          link(element, dest, nodeScope && branch?.output ? JSON.stringify([nodeScope, 'case', branch.output]) : undefined);
          // The UI may mirror the switch by its exact, unique local output name.
          const output = element.getAttribute('outputView');
          if (!output || detail.caseDetail?.branches.filter(item => item.output === output).length !== 1) return;
          const mirrors = attributes(el, 'DIUIOptions').filter(attr => attr.getAttribute('name') === output);
          if (mirrors.length === 1) visual.set(source.get(mirrors[0]!)!.id, dest);
        });
        return;
      }
      const selects = children(el, 'DISelect');
      if (selects.length !== 1) return;
      const select = selects[0]!;
      link(select, { id, part: 'SELECT' }, nodeScope && nodeScope + '/select');
      const groups = attributes(el, 'DIUIOptions').filter(attr =>
        attr.getAttribute('name') === 'ui_group_by_text' && attr.getAttribute('value')?.trim());
      if (groups.length === 1 && query.clauses['GROUP BY'].state === 'unsupported') {
        link(groups[0]!, { id, part: 'GROUP BY' });
      }
      const clauses = [['DIFrom', 'FROM'], ['DIWhere', 'WHERE'], ['DIOrderBys', 'ORDER BY']] as const;
      for (const [tag, part] of clauses) {
        const containers = children(select, tag);
        if (containers.length !== 1) continue;
        link(containers[0]!, { id, part });
        const items = containers.flatMap(container => children(container,
          part === 'FROM' ? 'DITableSpec' : part === 'ORDER BY' ? 'DIOrderBy' : 'DIExpression'));
        if (items.length === query.clauses[part].entries.length && query.clauses[part].state === 'present') {
          items.forEach((item, entry) => link(item, { id, part, entry }));
        }
      }
      if (!query.paired) return;
      const projections = children(children(select, 'DIProjection')[0]!, 'DIExpression');
      schemaColumns(el).forEach((column, field) => {
        const destination = { id, field, part: 'Mapping' } as const;
        visual.set(source.get(column)!.id, destination);
        const fieldName = query.fields[field]!.name;
        const stable = nodeScope && fieldName === column.getAttribute('name') ? JSON.stringify([nodeScope, 'mapping', fieldName]) : undefined;
        link(projections[field]!, destination, stable);
        const ui = attributes(column).filter(attr => attr.getAttribute('name') === 'ui_mapping_text');
        if (ui.length === 1) {
          ranges.set(keyOf({ ...destination, part: 'Metadata' }), source.get(ui[0]!)!);
          if (stable) identities.set(keyOf({ ...destination, part: 'Metadata' }), stable);
        }
      });
    });
  });
  for (const [element, id] of steps) {
    link(element, { id });
    let parent = source.get(element)!;
    while (parent.parent > 0) parent = refs[parent.parent]!;
    const def = model.definitions[parent.ordinal];
    if (def) owners.set(id, def.id);
  }

  function destination(offset: number) {
    let ref = at(offset);
    while (ref) {
      const result = visual.get(ref.id);
      if (result) return result;
      ref = refs[ref.parent];
    }
    return undefined;
  }
  function identity(dest: Destination) {
    const token = identities.get(keyOf(dest));
    return token && unique.get(token) ? token : undefined;
  }
  function restore(token?: string) {
    return token ? unique.get(token) ?? undefined : undefined;
  }
  return { model, details, annotations, variables, owners, destination, identity, restore, range: (dest: Destination) => ranges.get(keyOf(dest)) };
}
