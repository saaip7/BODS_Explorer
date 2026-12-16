import { useState } from 'react';
import type { JobVariable, VariableAddress } from '../bods/jobVariables.ts';
import { copy, fieldType } from './Inspectors.tsx';
import { useMappings, variableKey } from './MappingEditor.tsx';

function VariableRow({ variable, address }: { variable: JobVariable; address: VariableAddress }) {
  const session = useMappings();
  const [status, setStatus] = useState('');
  const key = variableKey(address);
  const change = session?.variableChanges.find(item => variableKey(item) === key);
  const current = change?.replacement ?? variable.value;
  const draft = session?.drafts[key];
  const editable = current !== undefined && session?.editor && (!session.editor.fileIssue || session.editor.previewOnly);
  function apply() {
    if (draft === undefined || !session) return;
    try {
      session.setVariable(address, draft);
      setStatus('');
    } catch (error) {
      setStatus(error instanceof Error ? error.message : 'The default could not be applied.');
    }
  }
  return <tr>
    <th scope="row">{variable.field.name}</th>
    <td>{variable.scope}</td>
    <td>{fieldType(variable.field)}</td>
    <td>{current === undefined ? <span className="muted">{variable.issue}</span>
      : <><code className="job-variable-value">{current === '' ? "''" : current}</code>{change && <small> · {session?.editor?.previewOnly ? 'Preview' : 'Modified'}</small>}</>}</td>
    <td>
      <div className="job-variable-actions">
        {draft === undefined ? <>
          {editable && <button className="tool-button" onClick={() => { setStatus(''); session.variableDraft(address, current); }}>Edit default</button>}
          {current !== undefined && <button className="tool-button" onClick={async () => {
            try { await copy(current); setStatus('Copied'); }
            catch { setStatus('Clipboard unavailable. Select the displayed value to copy it.'); }
          }}>Copy value</button>}
          {change && <button className="tool-button" onClick={() => { session?.resetVariable(address); setStatus(''); }}>Reset default</button>}
        </> : <>
          <input aria-label={`New default for ${variable.field.name}`} value={draft}
            onChange={event => { session?.variableDraft(address, event.target.value); setStatus(''); }} />
          <button className="tool-button" onClick={apply}>{session?.editor?.previewOnly ? 'Apply preview' : 'Apply'}</button>
          <button className="tool-button" onClick={() => { session?.variableDraft(address); setStatus(''); }}>Cancel</button>
        </>}
      </div>
      {status && <p className="muted" role="status">{status}</p>}
    </td>
  </tr>;
}

export function JobVariables({ job, variables }: { job: string; variables: readonly JobVariable[] }) {
  const editor = useMappings()?.editor;
  const hasDefaults = variables.some(variable => variable.value !== undefined);
  return <section className="detail-content detail-scroll job-variables" aria-label="Variables & Parameters">
    {!variables.length && <p className="muted">This export contains no variable or parameter declarations for this object.</p>}
    {hasDefaults && <>
      <p className="muted">The table shows job defaults from the export. Runtime values can differ.</p>
      {editor?.fileIssue && <p className="callout">{editor.previewOnly ? 'Preview only. Copy updated values into Designer.' : 'Defaults are read-only for this file.'} {editor.fileIssue}</p>}
    </>}
    {!!variables.length && <div className="table-scroll"><table className="field-table">
      <thead><tr>{['Name', 'Scope', 'Type', 'Job default', 'Actions'].map(label => <th key={label} scope="col">{label}</th>)}</tr></thead>
      <tbody>{variables.map((variable, index) => <VariableRow key={index} variable={variable} address={{ job, index }} />)}</tbody>
    </table></div>}
  </section>;
}
