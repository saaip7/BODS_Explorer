import { useSource } from '../source/navigation.tsx';
import { fieldKey } from '../bods/editor.ts';
import { MappingEditor, useMappings } from './MappingEditor.tsx';
import { Copy, ExternalLink } from 'lucide-react';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { clauseNames, nodeLabels } from '../bods/types.ts';
import type { ClauseName, Definition, Field, FlowNode, Property, SafeText, Step } from '../bods/types.ts';

export function fieldType(field: Field): string {
  const type = field.datatype ?? 'Unknown';
  const quantity = field.precision ? [field.precision, field.scale].filter((part) => part !== null).join(', ') : field.size;
  return quantity === null ? type : `${type}(${quantity})`;
}

export function Fields({ fields, selected, select, sourceId, queryColumns, fieldOffset = 0 }: {
  sourceId?: string; queryColumns?: boolean; fields: readonly Field[]; selected?: number; select?: (field: number) => void; fieldOffset?: number;
}) {
  const source = useSource();
  const table = useRef<HTMLTableElement>(null);
  const selection = source?.selected;
  if (source && sourceId) {
    const part = queryColumns ? 'Mapping' : 'Column';
    if (selection?.id === sourceId && selection.field !== undefined) selected = selection.field - fieldOffset;
    select = field => source.reveal({ id: sourceId, part, field: field + fieldOffset });
  }
  useEffect(() => {
    if (source && selected !== undefined) table.current?.querySelector('tr[data-selected]')?.scrollIntoView?.({ block: 'nearest' });
  }, [source?.cursor, selected]);
  if (!fields.length) return <p className="muted">Column metadata is missing from this export.</p>;
  const variables = fields.some((field) => field.parameter);
  return <div className="table-scroll"><table ref={table} className="field-table">
    <thead><tr><th scope="col">Column</th><th scope="col">Data type</th><th scope="col">{variables ? 'Scope' : 'Nullable'}</th><th scope="col">Key</th></tr></thead>
    <tbody>{fields.map((field, index) => <tr key={index} data-selected={index === selected || undefined}
      onClick={source && select ? () => select(index) : undefined}>
      <th scope="row">{select ? <button className="field-select" aria-pressed={index === selected} onClick={event => {
        event.stopPropagation();
        select(index);
      }}>{field.name}</button> : field.name}</th>
      <td>{fieldType(field)}</td><td>{(variables ? field.parameter : field.nullable) ?? '—'}</td><td>{field.key ?? '—'}</td>
    </tr>)}</tbody>
  </table></div>;
}

export function Properties({ properties }: { properties: readonly Property[] }) {
  if (!properties.length) return <p className="muted">No displayable properties in this export.</p>;
  return <dl className="properties">{properties.map(({ name, value }, index) =>
    <div key={index}><dt>{name}</dt><dd>{value === '' ? <i>Empty</i> : value}</dd></div>)}</dl>;
}

function Output({ value }: { value: SafeText }) {
  switch (value.state) {
    case 'visible': return <pre className="expression" tabIndex={0}>{value.text === '' ? '(empty)' : value.text}</pre>;
    case 'protected': return <p className="muted">Expression withheld by the sensitive-data policy.</p>;
    case 'missing': return <p className="muted">Expression text is unavailable.</p>;
  }
}

export async function copy(text: string) {
  if (navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return;
    } catch {
      // Some file:// browser policies allow the legacy copy action.
    }
  }
  const box = document.createElement('textarea');
  box.className = 'clipboard-buffer';
  box.value = text;
  box.readOnly = true;
  const focused = document.activeElement;
  document.body.append(box);
  try {
    box.select();
    if (!document.execCommand('copy')) throw new Error('Copy failed');
  } finally {
    box.remove();
    if (focused instanceof HTMLElement) focused.focus();
  }
}

function exposedFields(node: FlowNode, definitions: ReadonlyMap<string, Definition>): readonly Field[] {
  if (node.fields.length) return node.fields;
  if (node.metadata?.targetId) return definitions.get(node.metadata.targetId)?.fields ?? [];
  return [];
}

export function QueryInspector({ node, flow, definitions, initialField, open }: {
  node: FlowNode;
  flow: Definition;
  definitions: ReadonlyMap<string, Definition>;
  initialField?: number;
  open: (id: string) => void;
}) {
  const [active, setActive] = useState<'Mapping' | ClauseName | 'Properties'>('Mapping');
  const [fieldIndex, setFieldIndex] = useState(initialField ?? 0);
  const [copyStatus, setCopyStatus] = useState('');
  const source = useSource();
  const cursor = source?.cursor;
  useLayoutEffect(() => {
    if (cursor?.id !== node.id || !cursor.part) return;
    const clause = clauseNames.find(name => name === cursor.part);
    if (clause) setActive(clause);
    else if (cursor.part === 'Column' || cursor.part === 'Metadata' || cursor.part === 'Mapping') setActive('Mapping');
    if (cursor.field !== undefined) setFieldIndex(cursor.field);
  }, [cursor, node.id]);
  const session = useMappings();
  const address = { flow: flow.id, query: node.id, index: fieldIndex };
  const editing = session?.drafts[fieldKey(address)] !== undefined;
  const query = node.query!;
  const field = query.fields[fieldIndex];
  const mapping = query.mappings[fieldIndex];
  const expression = mapping?.projection?.state === 'visible' ? mapping.projection
    : mapping?.projection?.state === 'protected' ? undefined : mapping?.ui;
  const clause = active !== 'Mapping' && active !== 'Properties' ? query.clauses[active] : undefined;
  const byId = new Map(flow.nodes.map((item) => [item.id, item]));
  return <div className="query-workspace">
    <div className="schema-pair">
      <section className="schema-pane" aria-label="Schema In">
        <h3 className="pane-heading">Schema In <span>{node.inputs.length}</span></h3>
        <div className="schema-body">
          {!node.inputs.length && <p className="muted">No input references in this Query.</p>}
          {node.inputs.map((input) => {
            const source = input.sourceId ? byId.get(input.sourceId) : undefined;
            return <details className="input-schema" key={input.id} open>
              <summary>{input.label}</summary>
              {source
                ? <><button className="inline-link" onClick={() => open(source.id)}>{source.label} <ExternalLink size={12} /></button>
                  <Fields fields={exposedFields(source, definitions)}
                    sourceId={source.fields.length ? source.id : source.metadata?.targetId} queryColumns={!!source.query} select={editing ? i => {
                    session?.draft(address, input.label + '.' + exposedFields(source, definitions)[i]!.name);
                  } : undefined} /></>
                : <p className="muted">{input.status === 'ambiguous' ? 'Ambiguous upstream output.' : 'Upstream output is missing.'}</p>}
            </details>;
          })}
        </div>
      </section>
      <section className="schema-pane" aria-label="Schema Out">
        <h3 className="pane-heading">Schema Out <span>{query.fields.length}</span></h3>
        <div className="schema-body">
          <Fields fields={query.fields.map((f,i) => session?.changes.some(c => c.query === node.id && c.index === i) ? { ...f, name: f.name + ' · modified' } : f)} selected={fieldIndex} select={(index) => { setFieldIndex(index); setActive('Mapping'); setCopyStatus('');
            source?.reveal({ id: node.id, field: index, part: 'Mapping' }); }} />
        </div>
      </section>
    </div>
    <section className="query-logic" aria-label="Query expressions">
      <div className="clause-tabs" aria-label="Query view">
        {(['Mapping', ...clauseNames, 'Properties'] as const).map((name) =>
          <button key={name} aria-pressed={name === active} onClick={() => { setActive(name); setCopyStatus('');
            if (name === 'Mapping') source?.reveal({ id: node.id, field: fieldIndex, part: name });
            else if (name !== 'Properties') source?.reveal({ id: node.id, part: name }); }}>{name}</button>)}
      </div>
      <div className="logic-body">
        {active === 'Properties' && <Properties properties={node.properties} />}
        {active === 'Mapping' && (mapping && field ? <>
          <div className="mapping-title"><strong>{field.name}</strong><span>{fieldType(field)}</span>
            {expression?.state === 'visible' && <button className="tool-button copy" onClick={async () => {
              try { await copy(expression.text); setCopyStatus('Copied'); }
              catch { setCopyStatus('Clipboard unavailable. Select and copy the expression text.'); }
            }}><Copy size={14} /> Copy expression</button>}
          </div>
          {source?.available({ id: node.id, field: fieldIndex, part: 'Metadata' }) &&
            <button className="tool-button" onClick={() => source.reveal({ id: node.id, field: fieldIndex, part: 'Metadata' })}>Reveal UI mapping</button>}
          {!source && <MappingEditor key={fieldKey(address)} address={address} original={expression?.state === 'visible' ? expression.text : undefined} />}
          {copyStatus && <p className="muted" role="status">{copyStatus}</p>}
          {!query.paired && <p className="callout">Schema and projection are shown independently. See SELECT for the original projection order.</p>}
          {mapping.inconsistent && <p className="callout">UI mapping and projection text disagree or contain duplicate UI entries.</p>}
          {mapping.projection && <><h4>Projection</h4><Output value={mapping.projection} /></>}
          {(!mapping.projection || mapping.inconsistent || mapping.projection.state === 'missing' || mapping.ui.state !== 'visible') &&
            <><h4>UI mapping</h4><Output value={mapping.ui} /></>}
        </> : <p className="muted">No output field is available.</p>)}
        {clause && <>
          {clause.state === 'absent' && <p className="muted">Not defined in XML.</p>}
          {clause.state === 'unsupported' && <p className="callout">This clause contains unsupported XML syntax.</p>}
          {clause.entries.length > 0 && <ol className="clause-entries">{clause.entries.map(({ text, direction }, index) =>
            <li key={index} data-highlighted={source?.selected?.id === node.id && source.selected.part === active && source.selected.entry === index || undefined}>
              {source && active !== 'Mapping' && active !== 'Properties' && (() => {
                const dest = active === 'SELECT' ? { id: node.id, field: index, part: 'Mapping' as const }
                  : { id: node.id, part: active, entry: index };
                return source.available(dest) && <button className="tool-button" onClick={() => source.reveal(dest)}>Reveal in XML</button>;
              })()}
              {direction && <strong className="sort-direction">{direction}</strong>}<Output value={text} /></li>)}</ol>}
          {active === 'FROM' && node.inputs.length > 1 && <p className="muted">See WHERE for predicates across inputs.</p>}
        </>}
      </div>
    </section>
  </div>;
}

export function groupBy<T>(items: readonly T[], label: (item: T) => string): Map<string, T[]> {
  const groups = new Map<string, T[]>();
  for (const item of items) {
    const key = label(item);
    const group = groups.get(key) ?? [];
    group.push(item);
    groups.set(key, group);
  }
  return groups;
}

export function DefinitionInspector({ definition, definitions, open }: {
  definition: Definition;
  definitions: ReadonlyMap<string, Definition>;
  open: (id: string) => void;
}) {
  if (definition.kind === 'datastore') {
    const tables = definition.tableIds.flatMap((id) => definitions.get(id) ?? []);
    const owners = groupBy(tables, (table) => table.owner ?? 'Owner unavailable');
    return <div className="detail-content">
      <Properties properties={[{ name: 'Connection configuration', value: 'Protected' }]} />
      <h3>Tables <span className="muted">({tables.length})</span></h3>
      {!tables.length && <p className="muted">No uniquely associated table definitions in this export.</p>}
      {[...owners].map(([owner, group]) => <details className="table-group" key={owner} open>
        <summary>{owner} <span>{group.length}</span></summary>
        <ul>{group.map((table) => <li key={table.id}><button className="inline-link" onDoubleClick={() => open(table.id)}
          onClick={() => open(table.id)}>{table.label}<ExternalLink size={13} /></button></li>)}</ul>
      </details>)}
    </div>;
  }
  if (definition.kind === 'unknown') return <p className="detail-content muted">No supported inspector is available for this XML definition.</p>;
  const kind = definition.kind;
  const identity = kind === 'table' ? [
    { name: 'Datastore', value: definition.datastore ?? 'Unavailable' },
    { name: 'Owner / schema', value: definition.owner ?? 'Unavailable' },
  ] : [];
  return <div className="detail-content">
    {identity.length > 0 && <Properties properties={identity} />}
    {kind === 'scriptFunction' && <p className="muted">Script body and argument values are protected.</p>}
    <h3>{kind === 'scriptFunction' ? 'Declared variables' : 'Columns'}</h3>
    <Fields fields={definition.fields} sourceId={definition.id} />
    <h3>Properties</h3><Properties properties={definition.properties} />
  </div>;
}

export function NodeInspector({ node, definitions, open, transform }: {
  node: FlowNode;
  definitions: ReadonlyMap<string, Definition>;
  open: (id: string) => void;
  transform?: string;
}) {
  const fields = exposedFields(node, definitions);
  const ref = node.metadata;
  const format = ref?.targetId && (node.kind === 'fileSource' || node.kind === 'fileTarget') ? definitions.get(ref.targetId) : undefined;
  return <>
    <p className="object-type">{transform ?? nodeLabels[node.kind]}</p><h3 className="inspector-title">{node.label}</h3>
    {node.kind === 'unknown' && !transform && <p className="callout">Unsupported transform <code>{node.tag}</code>.</p>}
    {ref && <>
      <Properties properties={[
        { name: node.kind === 'fileSource' || node.kind === 'fileTarget' ? 'File format' : 'Table', value: ref.name ?? 'Unavailable' },
        ...(ref.owner !== undefined ? [{ name: 'Owner / schema', value: ref.owner ?? 'Unavailable' }] : []),
        ...(ref.datastore !== undefined ? [{ name: 'Datastore', value: ref.datastore ?? 'Unavailable' }] : []),
        { name: 'Definition', value: ref.status === 'resolved' ? 'Included' : ref.status === 'missing' ? 'Missing from export' : 'Ambiguous' },
      ]} />
      {ref.targetId && <button className="inline-link" onClick={() => open(ref.targetId!)}>Open definition <ExternalLink size={13} /></button>}
    </>}
    {node.inputs.length > 0 && <><h4>Inputs</h4><ul className="ports">{node.inputs.map((input) => <li key={input.id}>
      <span>{input.label}</span><small>{input.status}</small></li>)}</ul></>}
    {node.outputs.length > 0 && <><h4>Outputs</h4><ul className="ports">{node.outputs.map((port) => <li key={port.id}>{port.label}</li>)}</ul></>}
    <h4>{node.kind === 'merge' || node.kind === 'query' ? 'Output schema' : 'Columns'}</h4>
    {node.kind === 'merge' && !fields.length ? <p className="muted">No output columns are explicitly declared for this Merge.</p> : <Fields fields={fields} sourceId={node.fields.length ? node.id : ref?.targetId} queryColumns={!!node.query} />}
    {node.kind === 'query' && <button className="inline-link" onClick={() => open(node.id)}>Open Query inspector <ExternalLink size={13} /></button>}
    <h4>Properties</h4><Properties properties={node.properties} />
    {!!format?.properties.length && <><h4>File format properties</h4><Properties properties={format.properties} /></>}
  </>;
}

export function StepInspector({ step, open, extended }: { step: Step; open: (id: string) => void; extended?: boolean }) {
  const source = useSource();
  if (step.kind === 'call') {
    const outcome = step.outcome;
    return <><h3 className="inspector-title">{step.label}</h3><p className="muted">Call · {outcome.status}</p>
      {outcome.status === 'resolved' && <button className="inline-link" onClick={() => open(outcome.targetId)}>{source ? 'Go to Definition' : 'Open definition'} <ExternalLink size={13} /></button>}</>;
  }
  if (step.structure && 'label' in step) return <>
    <h3 className="inspector-title">{step.label}</h3>
    <ul className="ports">{step.nested?.map(child => <li key={child.id}><button className="inline-link" onClick={() => open(child.id)}>
      {'label' in child ? child.label : child.kind}</button></li>)}</ul>
  </>;
  if (step.kind === 'try' || step.kind === 'catch') return <>
    <h3 className="inspector-title">{step.kind === 'try' ? 'Try branch' : 'Catch branch'}</h3>
    <ul className="ports">{step.steps.map((child) => <li key={child.id}>{extended
      ? <button className="inline-link" onClick={() => open(child.id)}>{'label' in child ? child.label : child.kind}</button>
      : 'label' in child ? child.label : child.kind}</li>)}</ul>
    {!step.steps.length && <p className="muted">No steps in this branch.</p>}
  </>;
  return <><h3 className="inspector-title">{'label' in step ? step.label : 'Step'}</h3>
    {!extended && (step.kind === 'script' ? <>
      <p className="muted">Script body and values are protected.</p>
      {step.actions?.length ? <ol>{step.actions.map((action, index) => <li key={index}>{action}</li>)}</ol> : null}
    </> : <p className="muted">Unsupported control step.</p>)}</>;
}
