import type { ObjectDetail, ScriptDetail } from '../bods/inspection.ts';
import type { Definition, Field, FlowNode } from '../bods/types.ts';
import { Fields, Properties } from './Inspectors.tsx';
import { CodeViewer } from './CodeViewer.tsx';
import { CaseInspector, InputSchemas, SchemaDeclarations, SqlInspector } from './TransformInspectors.tsx';

function ScriptCode({ script }: { script: ScriptDetail }) {
  const hasSource = script.source !== null;
  const text = script.source ?? script.statements.map(item => `${item.kind} · ${item.text.state === 'visible' ? item.text.text : item.text.state === 'protected' ? 'Withheld' : 'Expression unavailable'}`).join('\n');
  const title = hasSource ? 'Original script text' : 'Derived statements';
  return <>
    <h3>{title}</h3>
    {!hasSource && <p className="muted">This export has no original script text. The view below is derived from supported structured statements.</p>}
    {text ? <CodeViewer text={text} label={title} action={hasSource ? 'Copy script' : 'Copy statements'} />
      : (hasSource || !script.statements.length) && <p className="muted">{hasSource ? 'The original script is empty.' : 'No supported statements available.'}</p>}
    {!!script.statements.length && <details><summary>Structured statements ({script.statements.length})</summary>
      <ol>{script.statements.map((item, i) => <li key={i}><strong>{item.kind}</strong>
        {item.text.state === 'visible' && <pre className="expression">{item.text.text}</pre>}
        {!!item.variables.length && <p>Variables · {item.variables.join(', ')}</p>}
        {!!item.functions.length && <p>Functions · {item.functions.join(', ')}</p>}
      </li>)}</ol>
    </details>}
    {script.returnType && <p>Return type · {script.returnType}</p>}
    {!!script.parameters.length && <><h3>Parameters</h3><Fields fields={script.parameters} /></>}
    {!!script.variables.length && <><h3>Declared variables</h3><Fields fields={script.variables} /></>}
  </>;
}

const topics = new Map([
  ['Pivot', 'Pivot configuration'],
  ['Case Operation', 'Case conditions and outputs'],
  ['Map Operation', 'Operation mapping configuration'],
  ['Table Comparison', 'Comparison configuration'],
  ['Key Generation', 'Key generation configuration'],
  ['Map CDC Operation', 'CDC operation mapping'],
  ['Merge', 'Merge inputs and output declarations'],
]);

export function ExtendedInspector({ data, allDetails, node, flow, definitions, open }: {
  data: ObjectDetail; allDetails?: ReadonlyMap<string, ObjectDetail>; node?: FlowNode; flow?: Definition;
  definitions: ReadonlyMap<string, Definition>; open: (id: string) => void;
}) {
  const inputs = node?.inputs.map(port => {
    const source = port.sourceId ? flow?.nodes.find(candidate => candidate.id === port.sourceId) : undefined;
    const metadata = source ? definitions.get(source.metadata?.targetId ?? '') : undefined;
    const edge = flow?.edges.find(item => item.inputId === port.id);
    const output = source ? source.outputs.find(p => p.id === edge?.outputId) : undefined;
    const schemas = source && output ? allDetails?.get(source.id)?.schemas.filter(schema => schema.label === output.label) : undefined;
    // Multiple ports must match an explicit schema for the resolved port.
    const fields = schemas?.length === 1 && schemas[0]!.fields.length ? schemas[0]!.fields
      : source && source.outputs.length === 1 ? (source.fields.length ? source.fields : metadata?.fields ?? []) : [];
    return { port, source, fields };
  }) ?? [];
  if (data.sql) return <SqlInspector key={node?.id} sourceId={node?.id} sql={data.sql} schemas={data.schemas} />;
  if (data.caseDetail) return <CaseInspector key={node?.id} sourceId={node?.id} data={data.caseDetail} schemas={data.schemas} inputs={inputs} fallback={data.conditions} open={open} />;
  const declared = data.schemas.some(schema => schema.fields.length);
  const candidate = inputs[0]?.fields ?? [];
  const equal = (a: readonly Field[], b: readonly Field[]) => JSON.stringify(a) === JSON.stringify(b);
  const shared = data.title === 'Merge' && !declared && inputs.length >= 2 && candidate.length > 0
    && new Set(candidate.map(field => field.name)).size === candidate.length
    && candidate.every(field => field.datatype && !/unavailable\)$/.test(field.name))
    && inputs.every(input => input.port.status === 'resolved' && equal(input.fields, candidate));
  const topic = topics.get(data.title);
  return <div className="extended-inspector">
    <p className="object-type">{data.tag} · Read-only</p>
    {data.script && <ScriptCode script={data.script} />}
    {data.tag === 'DIScriptFunction' && !data.script?.returnType && <p className="muted">Return datatype unavailable.</p>}
    {topic && <h3>{topic}</h3>}
    <InputSchemas inputs={inputs} open={open} />
    {(topic || data.schemas.length > 0) && <>
      <SchemaDeclarations schemas={data.schemas} />
      {shared && <><h4>Derived from matching input schemas</h4><p>Input columns agree. The actual Merge output schema is unavailable.</p><Fields fields={candidate} /></>}
    </>}
    {!!data.conditions.length && <><h4>Recorded expressions</h4>{data.conditions.map((value, i) => value.state === 'visible'
      ? <pre key={i} className="expression">{value.text}</pre> : <p key={i}>{value.state === 'protected' ? 'Expression withheld.' : 'Expression text unavailable.'}</p>)}</>}
    {!!data.properties.length && <><h4>Safe configuration</h4><Properties properties={data.properties} /></>}
    {!!data.withheld && <p className="muted">{data.withheld} configuration entries unavailable or withheld.</p>}
    {!!data.childTags.length && <p className="muted">XML sections · {data.childTags.join(', ')}</p>}
    {!data.script && !topic && !data.childTags.length && !data.properties.length && <p className="muted">No additional supported metadata is present.</p>}
  </div>;
}
