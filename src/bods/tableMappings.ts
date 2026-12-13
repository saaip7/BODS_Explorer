import { attributes, children, schemaColumns } from './xml.ts';
import type { Definition, Workspace } from './types.ts';

interface Binding {
  table: Definition;
  mappings: Element[];
  onlyConsumer: boolean;
}

export type TableBindings = Map<string, Binding>;

function verify(ok: unknown): asserts ok {
  if (!ok) throw new Error('Table column mappings need one resolved Query writer with matching ordered fields and expressions.');
}

function mapping(column: Element, container: string) {
  const matches = attributes(column, container).filter(a => a.getAttribute('name') === 'ui_mapping_text');
  verify(matches.length === 1 && matches[0]?.hasAttribute('value') && !matches[0].hasChildNodes());
  return matches[0]!;
}

// Bind by resolved graph edges and full table identity. A table may also be read
// as a source elsewhere, but its persisted mapping belongs to its sole writer.
export function bindTables(workspace: Workspace, doc = workspace.document): TableBindings {
  const bindings: TableBindings = new Map();
  const remaining = new Set(doc.querySelectorAll('DITable DIAttribute[name="ui_mapping_text"]'));
  if (!remaining.size) return bindings;
  const definitions = workspace.model.definitions;
  const writers = definitions.flatMap(flow => flow.nodes.filter(n => n.kind === 'databaseTarget').map(target => ({ flow, target })));
  verify(writers.every(({ target }) => target.metadata?.status !== 'ambiguous'));
  for (const [ordinal, table] of definitions.entries()) {
    if (table.kind !== 'table') continue;
    const element = doc.documentElement.children[ordinal]!;
    if (!element.querySelector('DIAttribute[name="ui_mapping_text"]')) continue;
    const matches = writers.filter(({ target }) => target.metadata?.targetId === table.id);
    verify(matches.length === 1);
    const { flow, target } = matches[0]!;
    const input = target.inputs[0];
    verify(target.inputs.length === 1 && input?.status === 'resolved');
    const queryIndex = flow.nodes.findIndex(node => node.id === input.sourceId);
    const query = flow.nodes[queryIndex];
    verify(query?.query?.paired && !bindings.has(query.id));
    const flowElement = doc.documentElement.children[definitions.indexOf(flow)]!;
    const transform = children(flowElement, 'DITransforms').flatMap(group => Array.from(group.children))[queryIndex]!;
    const fields = schemaColumns(transform);
    const select = children(transform, 'DISelect')[0]!;
    const expressions = children(children(select, 'DIProjection')[0]!, 'DIExpression');
    const columns = children(element, 'DIColumn');
    verify(columns.length === fields.length && expressions.length === fields.length);
    const names = new Set<string>();
    const mappings = columns.map((column, i) => {
      const field = fields[i]!;
      const name = column.getAttribute('name');
      verify(name && !names.has(name) && field.getAttribute('name') === name);
      names.add(name);
      const entry = mapping(column, 'DIProperties');
      const value = entry.getAttribute('value');
      verify(value && value === mapping(field, 'DIAttributes').getAttribute('value')
        && value === expressions[i]!.getAttribute('expr'));
      verify(remaining.delete(entry));
      return entry;
    });
    const onlyConsumer = flow.edges.filter(edge => edge.source === query.id).length === 1;
    bindings.set(query.id, { table, mappings, onlyConsumer });
  }
  verify(!remaining.size);
  return bindings;
}
