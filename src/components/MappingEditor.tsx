import { createContext, useContext, useEffect, useRef, useState } from 'react';
import type { ExplorerModel, Workspace } from '../bods/types.ts';
import type { Change, FieldAddress, openMappingEditor } from '../bods/editor.ts';
import { fieldKey } from '../bods/editor.ts';
import type { VariableAddress, VariableChange } from '../bods/jobVariables.ts';

export const variableKey = (address: VariableAddress) => `variable/${address.job}/${address.index}`;

export function useMappingSession(editor?: Awaited<ReturnType<typeof openMappingEditor>>) {
  const [changes, setChanges] = useState<Change[]>([]);
  const [variableChanges, setVariableChanges] = useState<VariableChange[]>([]);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [preview, setPreview] = useState<ExplorerModel>();
  const [validatedWorkspace, setValidatedWorkspace] = useState<Workspace>();
  const [saved, setSaved] = useState('');
  const changeCount = changes.length + variableChanges.length;
  const draftCount = Object.keys(drafts).length;
  const active = Boolean(editor && (!editor.fileIssue || editor.previewOnly) && (editor.literals || changeCount || draftCount));
  const snapshot = JSON.stringify([changes, variableChanges]);
  const dirty = draftCount > 0 || (changeCount > 0 && saved !== snapshot);
  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ''; };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  function setDraft(key: string, value?: string) {
    setDrafts(current => {
      const next = { ...current };
      if (value === undefined) delete next[key];
      else next[key] = value;
      return next;
    });
  }
  const draft = (address: FieldAddress, value?: string) => setDraft(fieldKey(address), value);
  const variableDraft = (address: VariableAddress, value?: string) => setDraft(variableKey(address), value);
  function reset() {
    setPreview(undefined);
    setValidatedWorkspace(undefined);
    setChanges([]);
    setVariableChanges([]);
    setDrafts({});
    setSaved('');
  }
  function applyCandidate(candidate: ReturnType<Awaited<ReturnType<typeof openMappingEditor>>['apply']>) {
    const mappings = candidate.changes.filter(change => change.original !== change.replacement);
    const variables = candidate.variableChanges.filter(change => change.original !== change.replacement);
    const modified = mappings.length || variables.length;
    setPreview(modified ? candidate.model : undefined);
    setValidatedWorkspace(modified && 'workspace' in candidate ? candidate.workspace : undefined);
    setChanges(mappings);
    setVariableChanges(variables);
  }
  function validate(address: FieldAddress, replacement: string, apply: boolean) {
    if (!editor) throw new Error('Open an XML file to edit a mapping.');
    const others = changes.filter(c => fieldKey(c) !== fieldKey(address));
    const candidate = editor.apply([...others, { ...address, replacement }], variableChanges);
    if (apply) {
      applyCandidate(candidate);
      draft(address);
    }
  }
  function resetField(address: FieldAddress) {
    const next = changes.filter(c => fieldKey(c) !== fieldKey(address));
    applyCandidate(editor!.apply(next, variableChanges));
    draft(address);
  }
  function setVariable(address: VariableAddress, replacement: string) {
    if (!editor) return;
    const others = variableChanges.filter(change => variableKey(change) !== variableKey(address));
    applyCandidate(editor.apply(changes, [...others, { ...address, replacement }]));
    variableDraft(address);
  }
  function resetVariable(address: VariableAddress) {
    const others = variableChanges.filter(change => variableKey(change) !== variableKey(address));
    applyCandidate(editor!.apply(changes, others));
    variableDraft(address);
  }
  return { changes, variableChanges, changeCount, preview, validatedWorkspace, drafts, draftCount, dirty, editor, active, draft, validate, resetField, reset,
    variableDraft, setVariable, resetVariable, saved: () => setSaved(snapshot) };
}
export const MappingSession = createContext<ReturnType<typeof useMappingSession> | null>(null);
export const useMappings = () => useContext(MappingSession);

export function MappingEditor({ address, original }: { address: FieldAddress; original?: string }) {
  const session = useMappings();
  const [status, setStatus] = useState('');
  const [checkedValue, setCheckedValue] = useState<string>();
  if (!session?.editor) return null;
  const key = fieldKey(address);
  const current = session.changes.find(c => fieldKey(c) === key);
  const initial = current?.original ?? original;
  const value = session.drafts[key];
  const validate = (apply: boolean) => {
    if (value === undefined) return;
    setCheckedValue(value);
    try {
      session.validate(address, value, apply);
      setStatus(apply ? '' : session.editor?.previewOnly ? 'Column checks passed for preview only.' : 'Static validation passed. SAP validation is pending.');
    } catch (e) { setStatus(e instanceof Error ? e.message : 'Mapping validation failed.'); }
  };
  const { fileIssue, fieldIssue, literals, previewOnly } = session.editor;
  const problem = fieldIssue(address);
  return <section className="mapping-editor">
    {previewOnly && <p className="callout"><strong>Preview only. </strong>{fileIssue} Changes stay in memory. XML download is disabled.</p>}
    {value === undefined ? <>
      <button className="tool-button" disabled={!!fileIssue && !previewOnly || !!problem || !original}
        onClick={() => { setStatus(''); session.draft(address, current?.replacement ?? original); }}>Edit Mapping</button>
      {fileIssue && !previewOnly && <p className="callout"><strong>File read-only. </strong>{fileIssue}</p>}
      {problem && <p className="muted"><strong>Field read-only. </strong>{problem}</p>}
      {!fileIssue && !problem && !literals && <small>Experimental · Replace with a direct column. Validate the saved copy in SAP Designer.</small>}
      {current && <p>Original expression <code>{current.original}</code></p>}
    </> : <>
      <p>Original expression <code>{initial}</code></p>
      {initial?.startsWith('rtrim_blanks(') && <p className="callout">Choosing a direct column removes rtrim_blanks. Trailing spaces will be preserved.</p>}
      <label>Replacement expression<textarea value={value} onChange={e => { setStatus(''); session.draft(address, e.target.value); }} /></label>
      <small>Choose a column in Schema In or enter ALIAS.COLUMN.{literals && " This trial also accepts 0, '' and NULL."}</small>
      <div><button className="tool-button" onClick={() => validate(false)}>Validate</button>
      <button className="tool-button" onClick={() => validate(true)}>Apply</button>
      <button className="tool-button" onClick={() => { session.draft(address); setStatus(''); }}>Cancel</button></div>
    </>}
    {current && <button className="tool-button" onClick={() => { session.resetField(address); setStatus(''); }}>Reset Field</button>}
    {status && checkedValue === value && <p role="status">{status}</p>}
  </section>;
}

export function ReviewChanges({ filename, close }: { filename: string; close: () => void }) {
  const session = useMappings()!;
  const dialog = useRef<HTMLDialogElement>(null);
  const [error, setError] = useState('');
  const output = filename.replace(/\.xml$/i, '') + '_modified.xml';
  useEffect(() => { dialog.current?.showModal(); }, []);
  function save() {
    try {
      if (!session.active || !session.editor || session.editor.fileIssue || session.draftCount) throw new Error('Export is unavailable.');
      const result = session.editor.stage(session.changes, session.variableChanges);
      const blob = new Blob([new Uint8Array(result.workspace.originalBytes)], { type: 'application/xml' });
      const url = URL.createObjectURL(blob);
      try {
        const link = document.createElement('a');
        link.href = url; link.download = output;
        document.body.append(link);
        try { link.click(); } finally { link.remove(); }
      } finally { window.setTimeout(() => URL.revokeObjectURL(url), 30_000); }
      session.saved(); close();
    } catch (e) { setError(e instanceof Error ? e.message : 'XML export failed.'); }
  }
  return <dialog ref={dialog} onCancel={close} aria-labelledby="review-title" className="review">
    <h2 id="review-title">Review Changes</h2>
    {session.changes.length ? <table className="field-table"><thead><tr>{['Data Flow','Query','Field','Original','Replacement'].map(h => <th key={h}>{h}</th>)}</tr></thead>
    <tbody>{session.changes.map(c => <tr key={fieldKey(c)}>{[c.flowName,c.queryName,c.fieldName,c.original,c.replacement].map((x,i) => <td key={i}>{x}</td>)}</tr>)}</tbody></table> : null}
    {!!session.variableChanges.length && <table className="field-table"><thead><tr>{['Job', 'Global variable', 'Original default', 'Replacement'].map(h => <th key={h}>{h}</th>)}</tr></thead>
      <tbody>{session.variableChanges.map(c => <tr key={variableKey(c)}>{[c.jobName, c.variableName, c.original, c.replacement].map((value, i) => <td key={i}>{value || '(empty string)'}</td>)}</tr>)}</tbody></table>}
    {!session.changeCount && <p>No changes. The download preserves the original bytes.</p>}
    {session.editor?.previewOnly ? <>
      <p>Preview only. {session.editor.fileIssue}</p>
      <button className="tool-button" onClick={close}>Close review</button>
    </> : <>
      {session.changes.some(c => c.syncTable) && <p>Matching destination table mappings will be updated with the Query.</p>}
      <p>Experimental export · Static checks only. Import and validate the copy in an isolated SAP Designer repository.</p>
      <p>{output}</p>{error && <p role="alert">{error}</p>}
      <button className="tool-button" onClick={close}>Cancel</button> <button className="button primary" onClick={save}>Download XML</button>
    </>}
  </dialog>;
}
