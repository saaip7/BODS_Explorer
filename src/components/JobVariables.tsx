import { useEffect, useRef, useState } from 'react';
import type { JobVariable } from '../bods/jobVariables.ts';
import { useSource } from '../source/navigation.tsx';
import { copy, fieldType } from './Inspectors.tsx';

export function JobVariables({ owner, variables }: { owner: string; variables: readonly JobVariable[] }) {
  const source = useSource();
  const selection = source?.selected;
  const selected = selection?.id === owner && (selection.part === 'Variable' || selection.part === 'Job default') ? selection.field : undefined;
  const table = useRef<HTMLTableElement>(null);
  const [status, setStatus] = useState('');
  useEffect(() => {
    if (selected !== undefined) table.current?.querySelector('tr[data-selected]')?.scrollIntoView?.({ block: 'nearest' });
  }, [source?.cursor, selected]);
  return <section className="detail-content detail-scroll job-variables" aria-label="Variables & Parameters">
    {variables.some(variable => variable.value !== undefined) && <p className="muted">The table shows job defaults from the export. Runtime values can differ.</p>}
    {status && <p role="status">{status}</p>}
    {!variables.length ? <p className="muted">This export contains no variable or parameter declarations for this object.</p>
      : <div className="table-scroll"><table className="field-table" ref={table}>
        <thead><tr>{['Name', 'Scope', 'Type', 'Job default', 'Actions'].map(label => <th key={label} scope="col">{label}</th>)}</tr></thead>
        <tbody>{variables.map(({ field, scope, value, issue }, index) => {
          const declaration = { id: owner, part: 'Variable', field: index } as const;
          const jobDefault = { id: owner, part: 'Job default', field: index } as const;
          return <tr key={index} data-selected={index === selected || undefined}>
            <th scope="row">{source?.available(declaration)
              ? <button className="field-select" onClick={() => source.reveal(declaration)}>{field.name}</button> : field.name}</th>
            <td>{scope}</td>
            <td>{fieldType(field)}</td>
            <td>{value === undefined ? <span className="muted">{issue}</span> : <code className="job-variable-value">{value === '' ? "''" : value}</code>}</td>
            <td><div className="job-variable-actions">
              {source?.available(jobDefault) && <button className="tool-button" onClick={() => source.reveal(jobDefault)}>Reveal default</button>}
              {value !== undefined && <button className="tool-button" onClick={async () => {
                try { await copy(value); setStatus('Copied'); }
                catch { setStatus('Clipboard unavailable. Select the displayed value to copy it.'); }
              }}>Copy value</button>}
            </div></td>
          </tr>;
        })}</tbody>
      </table></div>}
  </section>;
}
