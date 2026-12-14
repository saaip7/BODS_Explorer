import { useEffect, useRef, useState } from 'react';
import type { CaseDetail, ConditionTree, OutputSchema, SqlDetail } from '../bods/transformXml.ts';
import type { Field, FlowNode, InputPort, SafeText } from '../bods/types.ts';
import { CodeViewer } from './CodeViewer.tsx';
import { Fields, Properties } from './Inspectors.tsx';
import { useSource } from '../source/navigation.tsx';

interface ResolvedInput { port: InputPort; source?: FlowNode; fields: readonly Field[] }

export function InputSchemas({ inputs, open }: { inputs: readonly ResolvedInput[]; open: (id: string) => void }) {
  if (!inputs.length) return null;
  return <><h4>Upstream input schemas</h4>
    {inputs.map(({ port, source, fields }) => <details className="table-group" key={port.id} open>
      <summary>{port.label} · {port.status}</summary>
      {source && <button className="inline-link" onClick={() => open(source.id)}>Open {source.label}</button>}
      <Fields fields={fields} />
    </details>)}
  </>;
}

export function SchemaDeclarations({ schemas, sourceId }: { schemas: readonly OutputSchema[]; sourceId?: string }) {
  let offset = 0;
  return <><h4>Output schema declarations</h4>
    {!schemas.length && <p className="muted">No output schema is declared.</p>}
    {schemas.map((schema, i) => {
      const fieldOffset = offset;
      offset += schema.fields.length;
      return <details className="table-group" key={i} open>
        <summary>{schema.label} · {schema.fields.length ? 'Explicit declaration' : 'Declared without columns'}</summary>
        <Fields fields={schema.fields} sourceId={sourceId} fieldOffset={fieldOffset} />
      </details>;
    })}
  </>;
}

function Sections<T extends string>({ options, active, select }: { options: readonly T[]; active: T; select: (value: T) => void }) {
  return <div className="clause-tabs" aria-label="Inspector sections">
    {options.map(option => <button type="button" key={option} aria-pressed={option === active} onClick={() => select(option)}>{option}</button>)}
  </div>;
}

const sqlSections = ['SQL', 'Output Schema', 'Properties'] as const;
const caseSections = ['Conditions', 'Schema', 'Properties'] as const;

export function SqlInspector({ sql, schemas, sourceId }: { sql: SqlDetail; schemas: OutputSchema[]; sourceId?: string }) {
  const source = useSource();
  const cursor = source?.cursor;
  const [tab, setTab] = useState<typeof sqlSections[number]>('SQL');
  const [index, setIndex] = useState(0);
  useEffect(() => {
    if (!cursor || cursor.id !== sourceId) return;
    if (cursor.part === 'Column') setTab('Output Schema');
    if (cursor.part === 'SQL configuration' && cursor.entry !== undefined) {
      setTab('SQL');
      setIndex(cursor.entry);
    }
  }, [cursor, sourceId]);
  const config = sql.configurations[index];
  const configurationRange = sourceId ? { id: sourceId, part: 'SQL configuration', entry: index } as const : undefined;
  return <div className="transform-inspector sql-inspector">
    <p className="object-type">SQL transform · Read-only</p>
    <Sections options={sqlSections} active={tab} select={setTab} />
    {tab === 'SQL' && <>
      {sql.configurations.length > 1 && <label className="sql-configuration">SQL configuration
        <select value={index} onChange={event => setIndex(Number(event.target.value))}>
          {sql.configurations.map((item, i) => <option value={i} key={i}>{[`Configuration ${i + 1}`, item.databaseType, item.databaseVersion].filter(Boolean).join(' · ')}</option>)}
        </select>
      </label>}
      {source && configurationRange && source.available(configurationRange) && <button className="tool-button"
        onClick={() => source.reveal(configurationRange)}>Reveal SQL configuration</button>}
      {config?.statement.state === 'visible' && config.statement.text ? <CodeViewer key={index} text={config.statement.text} action="Copy SQL" label="Original SQL statement" sql />
        : <p className="muted">{config?.statement.state === 'protected' ? 'SQL statement withheld by the display policy.' : 'SQL statement unavailable for this configuration.'}</p>}
    </>}
    {tab === 'Output Schema' && <SchemaDeclarations schemas={schemas} sourceId={sourceId} />}
    {tab === 'Properties' && <>
      <Properties properties={sql.properties} />
      {sql.configurations.map((item, i) => <section key={i}><h4>Configuration {i + 1}</h4>
        <Properties properties={[
          { name: 'Database type', value: item.databaseType ?? 'Unavailable' },
          { name: 'Database version', value: item.databaseVersion ?? 'Unavailable' },
        ]} />
      </section>)}
    </>}
  </div>;
}

function ConditionNode({ tree }: { tree: ConditionTree }) {
  return <li>{tree.label}{!!tree.children.length && <ul>{tree.children.map((child, i) => <ConditionNode key={i} tree={child} />)}</ul>}</li>;
}

export function CaseInspector({ data, schemas, inputs, fallback, open, sourceId }: {
  data: CaseDetail; schemas: OutputSchema[]; inputs: ResolvedInput[]; fallback: SafeText[]; open: (id: string) => void; sourceId?: string;
}) {
  const source = useSource();
  const cursor = source?.cursor;
  const selection = source?.selected;
  const inspector = useRef<HTMLDivElement>(null);
  const [tab, setTab] = useState<typeof caseSections[number]>('Conditions');
  useEffect(() => {
    if (cursor?.id === sourceId && cursor?.part === 'Case branch') setTab('Conditions');
  }, [cursor, sourceId]);
  useEffect(() => {
    if (cursor?.id === sourceId && cursor?.part === 'Case branch' && tab === 'Conditions') {
      inspector.current?.querySelector('[data-highlighted="true"]')?.scrollIntoView?.({ block: 'nearest' });
    }
  }, [cursor, sourceId, tab]);
  const upstream = inputs.length === 1 && inputs[0]?.port.status === 'resolved' ? inputs[0].fields : [];
  const outputs = data.branches.map(branch => branch.output);
  const canDerive = !schemas.some(schema => schema.fields.length) && outputs.length > 0
    && outputs.every(Boolean) && new Set(outputs).size === outputs.length
    && upstream.length > 0 && new Set(upstream.map(field => field.name)).size === upstream.length
    && upstream.every(field => field.datatype && !/^Field \d+(?: \(unavailable\))?$/.test(field.name));
  return <div className="transform-inspector case-inspector" ref={inspector}>
    <p className="object-type">Case transform · Read-only</p>
    <Sections options={caseSections} active={tab} select={setTab} />
    {tab === 'Conditions' && <>
      {!data.branches.length && <p className="muted">No DISwitch branches are declared.</p>}
      {!data.branches.length && fallback.map((item, i) => item.state === 'visible' && <pre className="expression" key={i}>{item.text}</pre>)}
      {data.branches.map((branch, i) => {
        const dest = sourceId ? { id: sourceId, part: 'Case branch', entry: i } as const : undefined;
        const highlighted = selection?.id === sourceId && selection?.part === 'Case branch' && selection.entry === i;
        return <section className="case-branch" key={i} data-highlighted={highlighted || undefined}>
          <h4>{branch.label}{branch.isDefault === true && <span className="case-default">Default</span>}</h4>
          <p>Output view · {branch.output ?? 'Unavailable'}</p>
          {source && dest && source.available(dest) && <button className="tool-button" onClick={() => source.reveal(dest)}>Reveal branch in XML</button>}
          {branch.isDefault === null && <p className="muted">Default status unavailable.</p>}
          {branch.condition.state === 'visible' ? <pre className="expression">{branch.condition.text}</pre>
            : <p className="muted">{branch.condition.state === 'protected' ? 'Condition withheld.' : branch.multipleExpressions ? 'Multiple condition expressions are ambiguous.'
              : branch.isDefault === true ? 'No condition declared for the default branch.' : 'Condition text unavailable.'}</p>}
          {branch.tree && <details><summary>Structured expression</summary><ul><ConditionNode tree={branch.tree} /></ul></details>}
          {branch.discrepancy && <p className="callout">UI condition differs from the DISwitch expression.</p>}
          {(branch.discrepancy || branch.condition.state === 'missing') && branch.uiCondition.state === 'visible' && <details>
            <summary>UI condition text</summary><pre className="expression">{branch.uiCondition.text}</pre>
          </details>}
        </section>;
      })}
    </>}
    {tab === 'Schema' && <>
      <InputSchemas inputs={inputs} open={open} />
      <SchemaDeclarations schemas={schemas} />
      {canDerive && <><h4>Derived branch schema</h4>
        <p>These fields come from the resolved Case input and apply to each named output. The export declares no output columns.</p>
        <Fields fields={upstream} />
      </>}
    </>}
    {tab === 'Properties' && <Properties properties={data.properties} />}
  </div>;
}
