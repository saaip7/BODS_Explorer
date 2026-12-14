import { useState } from 'react';
import type { ObjectDetail, ScriptDetail } from '../bods/inspection.ts';
import type { Definition, Field, FlowNode } from '../bods/types.ts';
import { copy, Fields, Properties } from './Inspectors.tsx';

const token = /(\$[\p{L}_][\p{L}\p{M}\p{N}_]*|\b(?:if|then|else|begin|end|while|return|and|or|not|null|true|false)\b|\b\d+(?:\.\d+)?\b|''|\b\w+(?=\s*\())/giu;

function ScriptCode({ script }: { script: ScriptDetail }) {
  const [status, setStatus] = useState('');
  const hasSource = script.source !== null;
  const text = script.source ?? script.statements.map(item => `${item.kind} · ${item.text.state === 'visible' ? item.text.text : item.text.state === 'protected' ? 'Withheld' : 'Expression unavailable'}`).join('\n');
  const title = hasSource ? 'Original script text' : 'Derived statements';
  return <>
    <h3>{title}</h3>
    {!hasSource && <p className="muted">This export has no original script text. The view below is derived from supported structured statements.</p>}
    {text ? <>
      <button className="tool-button" onClick={async () => {
        try { await copy(text); setStatus('Copied'); }
        catch { setStatus('Clipboard unavailable. Select and copy the visible text.'); }
      }}>Copy {hasSource ? 'script' : 'statements'}</button>
      {status && <span role="status"> {status}</span>}
      <pre className="script-code" tabIndex={0} aria-label={title}>
        {text.split(/\r\n|\r|\n/).map((line, i) => <span className="script-line" key={i}>
          <span className="script-number" aria-hidden="true">{i + 1}</span>
          <code>{line.split(token).map((part, j) => j % 2 ? <span className={part.startsWith('$') ? 'script-variable' : 'script-token'} key={j}>{part}</span> : part)}</code>
        </span>)}
      </pre>
    </> : (hasSource || !script.statements.length) && <p className="muted">{hasSource ? 'The original script is empty.' : 'No supported statements available.'}</p>}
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
    const source = port.sourceId && flow?.nodes.find(candidate => candidate.id === port.sourceId);
    const metadata = source ? definitions.get(source.metadata?.targetId ?? '') : undefined;
    const edge = flow?.edges.find(item => item.inputId === port.id);
    const output = source ? source.outputs.find(p => p.id === edge?.outputId) : undefined;
    const schemas = source && output ? allDetails?.get(source.id)?.schemas.filter(schema => schema.label === output.label) : undefined;
    // Multiple ports must match an explicit schema for the resolved port.
    const fields = schemas?.length === 1 && schemas[0]!.fields.length ? schemas[0]!.fields
      : source && source.outputs.length === 1 ? (source.fields.length ? source.fields : metadata?.fields ?? []) : [];
    return { port, source, fields };
  }) ?? [];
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
    {!!inputs.length && <><h4>Upstream input schemas</h4>
      {inputs.map(({ port, source, fields }) => <details className="table-group" key={port.id} open>
        <summary>{port.label} · {port.status}</summary>
        {source && <button className="inline-link" onClick={() => open(source.id)}>Open {source.label}</button>}
        <Fields fields={fields} />
      </details>)}
    </>}
    {(topic || data.schemas.length > 0) && <>
      <h4>Output schema declarations</h4>
      {!data.schemas.length && <p className="muted">No output schema is declared.</p>}
      {data.schemas.map((schema, i) => <details className="table-group" key={i} open>
        <summary>{schema.label} · {schema.fields.length ? 'Explicit declaration' : 'Declared without columns'}</summary>
        <Fields fields={schema.fields} />
      </details>)}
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
