import { useEffect, useMemo, useRef, useState } from 'react';
import { catalogView } from '../catalog/browse.ts';
import { catalogLabels, qualified } from '../catalog/types.ts';
import type { Snapshot } from '../catalog/types.ts';
import { exportContext, previewContext, suggestedDependencies, MAX_CONTEXT_RECORDS } from './context.ts';
import type { ContextReview } from './context.ts';

export function ContextDialog({ snapshot, current, close, selection, onSelection }: {
  snapshot: Snapshot; current: () => Snapshot | undefined; close: () => void;
  selection: ReadonlySet<string>; onSelection: (selection: Set<string>) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const view = useMemo(() => catalogView(snapshot), [snapshot]);
  const [search, setSearch] = useState('');
  const selected = selection;
  const [omitted, setOmitted] = useState(new Set<string>());
  const [page, setPage] = useState(0);
  const [review, setReview] = useState<ContextReview>();
  const [approved, setApproved] = useState(false);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const stale = snapshot !== current();
  useEffect(() => { if (dialog.current && !dialog.current.open) dialog.current.showModal(); }, []);
  const suggestions = useMemo(() => suggestedDependencies(view, selected), [view, selected]);
  const term = search.trim().toLocaleLowerCase();
  const matches = useMemo(() => {
    const hits = term ? new Set(view.hits.filter(hit => hit.search.includes(term)).map(hit => hit.id)) : undefined;
    return [...view.entries].filter(([key]) => !view.conflicts.has(key) && (!hits || hits.has(key)));
  }, [view, term]);
  function toggle(set: ReadonlySet<string>, id: string) {
    const next = new Set(set);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setReview(undefined);
    setApproved(false);
    setMessage('');
    return next;
  }
  function preview() {
    setMessage('');
    setApproved(false);
    try {
      if (snapshot !== current()) throw new Error('Open context preparation again for the current revision.');
      setReview(previewContext(snapshot, selected, new Set(suggestions.additions.filter(key => !omitted.has(key))), view));
    } catch (error) { setMessage((error as Error).message); }
  }
  async function download() {
    if (!review || !approved || busy) return;
    setBusy(true);
    setMessage('');
    let url: string | undefined;
    const link = document.createElement('a');
    try {
      const active = current();
      if (!active) throw new Error('No active repository.');
      const text = await exportContext(active, review, approved);
      if (active !== current() || !dialog.current?.open) throw new Error('The repository or review changed.');
      url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
      link.href = url;
      link.download = `BODS_Reference_Context_r${active.revision}.json`;
      document.body.append(link);
      link.click();
      setMessage('Context download requested. Open the downloaded file to verify it.');
    } catch (error) { setMessage(error instanceof Error ? error.message : 'Download could not be started.'); }
    finally {
      link.remove();
      if (url) { const resource = url; setTimeout(() => URL.revokeObjectURL(resource), 30_000); }
      setBusy(false);
    }
  }
  return <dialog ref={dialog} className="review context-dialog" onCancel={close}>
    <h2>Prepare AI Context</h2>
    <p>{snapshot.profileLabel} · Revision {snapshot.revision} · {selected.size} selected</p>
    <p>Choose the approved metadata needed for this task. The package is downloaded locally for use in an authorized workflow.</p>
    {stale && <p role="alert">The active repository changed. Close this review and reopen it for the current revision.</p>}
    <label>Search approved objects and columns <input value={search} disabled={busy} onChange={e => { setSearch(e.target.value); setPage(0); }} /></label>
    <div className="context-results" aria-label="Approved definitions">
      {!matches.length && <p>No eligible definitions match this search.</p>}
      {matches.slice(page * 25, (page + 1) * 25).map(([key, { content }]) => <label key={key}>
        <input type="checkbox" checked={selected.has(key)} disabled={busy || !selected.has(key) && selected.size >= MAX_CONTEXT_RECORDS}
          onChange={() => onSelection(toggle(selected, key))} />
        {qualified(content)} <small>{catalogLabels[content.kind]}</small>
      </label>)}
    </div>
    {matches.length > 25 && <div className="catalog-pagination">
      <button className="tool-button" disabled={!page} onClick={() => setPage(page - 1)}>Previous definitions</button>
      <span>{page + 1} / {Math.ceil(matches.length / 25)}</span>
      <button className="tool-button" disabled={(page + 1) * 25 >= matches.length} onClick={() => setPage(page + 1)}>Next definitions</button>
    </div>}
    {!!selected.size && <details><summary>Selected definitions ({selected.size})</summary>
      <ul>{[...selected].map(key => <li key={key}>{view.entries.has(key) && qualified(view.entries.get(key)!.content)}
        <button className="tool-button" disabled={busy} onClick={() => onSelection(toggle(selected, key))}>Remove from context</button></li>)}</ul></details>}
    {!!suggestions.additions.length && <details open><summary>Suggested dependencies ({suggestions.additions.length})</summary>
      <div className="context-results">{suggestions.additions.map(key => <label key={key}>
        <input type="checkbox" checked={!omitted.has(key)} disabled={busy} onChange={() => setOmitted(toggle(omitted, key))} />
        {qualified(view.entries.get(key)!.content)}
      </label>)}</div>
    </details>}
    {suggestions.limited && <p>Dependency suggestions reached the package limit. Unincluded dependencies appear in the preview.</p>}
    <div className="catalog-pagination">
      <button className="button secondary" onClick={close}>Close context</button>
      <button className="button secondary" disabled={!selected.size || stale || busy} onClick={preview}>Preview Context JSON</button>
    </div>
    {review && <>
      <h3>Exact package preview · {review.bytes.toLocaleString()} bytes</h3>
      <pre className="expression context-json" aria-label="Exact context JSON" tabIndex={0}>{review.text}</pre>
      <label className="catalog-attest"><input type="checkbox" checked={approved} disabled={stale || busy} onChange={e => setApproved(e.target.checked)} />
        I approve this exact metadata for the intended use and any authorized transfer.</label>
      <button className="button primary" disabled={!approved || stale || busy} onClick={() => void download()}>Download Context JSON</button>
    </>}
    {message && <p role="status">{message}</p>}
  </dialog>;
}
