import { useEffect, useRef, useState } from 'react';
import type { ChangeEvent } from 'react';
import { XmlInputError } from '../bods/parse.ts';
import { CatalogBrowser } from './CatalogBrowser.tsx';
import { extractCatalog } from './extract.ts';
import type { Extraction } from './extract.ts';
import { MAX_BATCH_BYTES, MAX_FILES, MAX_JSON_BYTES, MAX_XML_BYTES, safeName } from './safety.ts';
import { readSnapshot, serializeSnapshot } from './schema.ts';
import { canSelectVersion, clearCatalog, commitReview, newCatalog, prepareReview, removeDefinition } from './store.ts';
import type { Review } from './store.ts';
import type { Candidate, Snapshot } from './types.ts';
import { identity, qualified } from './types.ts';

type Pending =
  | { kind: 'new' }
  | { kind: 'open'; snapshot: Snapshot }
  | { kind: 'import' | 'merge'; review: Review; reports: readonly string[] };
const yieldToBrowser = () => new Promise<void>(resolve => setTimeout(resolve, 0));
const mib = (value: number) => (value / 1024 ** 2).toFixed(1);
const REVIEW_PAGE = 25;

export function Catalog({ state, onSnapshot, target }: {
  state?: Snapshot;
  onSnapshot: (snapshot: Snapshot) => void;
  target?: { id: string; sequence: number };
}) {
  const current = useRef<Snapshot | undefined>(undefined);
  const baseline = useRef<Snapshot | undefined>(undefined);
  const [requested, setRequested] = useState<number>();
  const [pending, setPending] = useState<Pending>();
  const [approved, setApproved] = useState(false);
  const [profileLabel, setProfileLabel] = useState('');
  const [choices, setChoices] = useState(new Map<string, string>());
  const [reviewPage, setReviewPage] = useState(0);
  const [progress, setProgress] = useState('');
  const [canCancel, setCanCancel] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const generation = useRef(0);
  const working = useRef(false);
  const xml = useRef<HTMLInputElement>(null);
  const json = useRef<HTMLInputElement>(null);
  const backup = useRef<HTMLInputElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const dirty = !!state && state !== baseline.current;
  const locked = !!pending || !!progress;
  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = true; };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);
  useEffect(() => {
    const element = dialog.current;
    if (pending && element && !element.open) element.showModal();
    if (!pending && element?.open) element.close();
  }, [pending]);

  function setSnapshot(snapshot: Snapshot, opened = false) {
    if (opened) { baseline.current = snapshot; setRequested(undefined); }
    current.current = snapshot;
    onSnapshot(snapshot);
  }
  function canReplace() {
    return current.current === baseline.current || !current.current ||
      window.confirm('Replace this profile? In-memory catalog changes will be discarded. Reopen a downloaded JSON to verify its contents first.');
  }
  function review(item: Pending) {
    setError('');
    setApproved(false);
    setChoices(new Map());
    setReviewPage(0);
    setPending(item);
  }
  async function run(message: string, action: (active: () => boolean) => Promise<void>, cancellable = false) {
    if (working.current) return;
    working.current = true;
    const id = ++generation.current;
    const active = () => generation.current === id;
    setError('');
    setNotice('');
    setProgress(message);
    setCanCancel(cancellable);
    try {
      await yieldToBrowser();
      if (active()) await action(active);
    } catch (failure) {
      if (active()) setError(failure instanceof Error ? failure.message : 'The catalog operation failed.');
    } finally {
      if (active()) {
        working.current = false;
        setProgress('');
        setCanCancel(false);
      }
    }
  }

  function cancelImport() {
    generation.current++;
    working.current = false;
    setProgress('');
    setCanCancel(false);
    setNotice('Import cancelled. The active catalog is unchanged.');
  }

  async function importXml(event: ChangeEvent<HTMLInputElement>) {
    const input = event.currentTarget;
    const selected = Array.from(input.files ?? []);
    input.value = '';
    const base = current.current;
    if (!selected.length || !base) return;
    await run('Reading XML exports…', async active => {
      if (selected.length > MAX_FILES || selected.some(file => file.size > MAX_XML_BYTES)
        || selected.reduce((size, file) => size + file.size, 0) > MAX_BATCH_BYTES) {
        throw new Error(`Select up to ${MAX_FILES} XML files, each under ${mib(MAX_XML_BYTES)} MiB and ${mib(MAX_BATCH_BYTES)} MiB combined.`);
      }
      const candidates: Candidate[] = [];
      const ambiguous = new Set<string>();
      const reports: string[] = [];
      for (const [index, file] of selected.entries()) {
        if (!active()) return;
        const importId = crypto.randomUUID();
        const sourceLabel = `XML source ${importId.slice(0, 8)}`;
        // Show safe selected basenames during review only. The snapshot keeps an opaque label.
        const basename = file.name.replace(/\.xml$/i, '');
        const label = safeName(basename) ? `${basename}.xml` : `Selected file ${index + 1}`;
        setProgress(`Reading XML ${index + 1} of ${selected.length}…`);
        await yieldToBrowser();
        if (!active()) return;
        let result: Extraction;
        try {
          if (!/\.xml$/i.test(file.name)) throw new Error('Select an XML export.');
          const bytes = new Uint8Array(await file.arrayBuffer());
          if (!active()) return;
          result = await extractCatalog(bytes, { importId, sourceLabel, importedAt: new Date().toISOString() });
        } catch (failure) {
          reports.push(`${label} · Rejected. ${failure instanceof XmlInputError ? failure.message : 'Unsupported, unreadable or beyond catalog limits.'}`);
          continue;
        }
        if (!active()) return;
        for (const entry of result.candidates) candidates.push(entry);
        for (const key of result.ambiguous) ambiguous.add(key);
        reports.push(`${label} · ${sourceLabel} · ${result.definitions} root records · ${result.references} reference occurrences · ${result.omitted} omitted identities · ${result.withheld} withheld items · ${result.unsupported} unsupported items`);
      }
      if (!active()) return;
      setProgress('Validating retained definitions…');
      await yieldToBrowser();
      if (!active()) return;
      const proposal = await prepareReview(base, candidates, ambiguous);
      if (active()) review({ kind: 'import', review: proposal, reports });
    }, true);
  }

  async function loadJson(event: ChangeEvent<HTMLInputElement>, merge: boolean) {
    const input = event.currentTarget;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    const base = current.current;
    await run('Validating catalog JSON…', async active => {
      if (file.size > MAX_JSON_BYTES) throw new Error(`Catalog JSON must be under ${mib(MAX_JSON_BYTES)} MiB.`);
      const snapshot = await readSnapshot(await file.text());
      if (!active()) return;
      if (merge && base) {
        const proposal = await prepareReview(base, [], new Set(), snapshot);
        if (active()) review({ kind: 'merge', review: proposal,
          reports: [`Backup revision ${snapshot.revision} · ${snapshot.records.length} definitions · ${snapshot.conflicts.length} conflicts`] });
      } else review({ kind: 'open', snapshot });
    });
  }

  async function apply() {
    const base = current.current;
    if (!pending || !approved) return;
    await run('Applying catalog review…', async () => {
      if (pending.kind === 'new') {
        if (!canReplace()) return;
        setSnapshot(newCatalog(profileLabel.trim()));
        setRequested(undefined);
        setNotice('Profile created.');
      } else if (pending.kind === 'open') {
        if (!canReplace()) return;
        setSnapshot(pending.snapshot, true);
        setNotice('Catalog reopened and validated.');
      } else if (base) {
        const next = await commitReview(base, pending.review, choices, approved);
        if (current.current !== base) throw new Error('The catalog changed during review. Start the review again.');
        setSnapshot(next);
        const skipped = pending.review.groups.filter(group => choices.get(group.key) === 'skip').length;
        const added = next.records.length - base.records.length;
        const previous = new Map(base.records.map(e => [identity(e.content), e.fingerprint]));
        const replaced = next.records.filter(e => {
          const old = previous.get(identity(e.content));
          return old && old !== e.fingerprint;
        }).length;
        const identical = pending.review.groups.filter(group => group.status === 'identical' && choices.get(group.key) !== 'skip').length;
        setNotice(`Review applied. ${added} added · ${replaced} replaced · ${identical} identical · ${skipped} skipped · ${next.conflicts.length} unresolved conflicts.`);
      }
      setPending(undefined);
    });
  }

  async function download(asBackup: boolean) {
    const base = current.current;
    if (!base) return;
    await run('Preparing catalog JSON…', async () => {
      const jsonText = await serializeSnapshot(base);
      const link = document.createElement('a');
      let url: string | undefined;
      try {
        url = URL.createObjectURL(new Blob([jsonText], { type: 'application/json' }));
        link.href = url;
        link.download = `BODS_Catalog_${base.profileId.slice(0, 8)}_r${base.revision}${asBackup ? '_backup' : ''}.json`;
        document.body.append(link);
        link.click();
        setRequested(base.revision);
        setNotice(`${asBackup ? 'Backup' : 'Catalog'} download requested. Reopen the downloaded JSON to verify persistence.`);
      } catch {
        throw new Error('The browser did not start the download. The catalog is still in memory.');
      } finally {
        link.remove();
        if (url) {
          const downloadedUrl = url;
          setTimeout(() => URL.revokeObjectURL(downloadedUrl), 30_000);
        }
      }
    });
  }

  async function remove(key?: string) {
    const base = current.current;
    if (!base) return;
    const detail = key ? 'Remove this object and its conflict records? Dependent definitions will be kept.'
      : `Clear ${base.profileLabel} (${base.records.length} definitions and ${base.conflicts.length} conflicts)? In-memory changes in this profile will be removed.`;
    if (!window.confirm(`${detail} Earlier downloads, backups and XML files remain on disk.`)) return;
    await run('Updating catalog…', async () => {
      const next = await (key ? removeDefinition(base, key) : clearCatalog(base));
      if (current.current !== base) throw new Error('The active profile changed during the operation.');
      setSnapshot(next);
      setNotice(key ? 'Object removed from the active profile.' : 'Active profile cleared.');
    });
  }

  const proposal = pending?.kind === 'import' || pending?.kind === 'merge' ? pending : undefined;
  const groups = proposal?.review.groups ?? [];
  const pageCount = Math.max(1, Math.ceil(groups.length / REVIEW_PAGE));
  const counts = new Map<string, number>();
  for (const group of groups) counts.set(group.status, (counts.get(group.status) ?? 0) + 1);
  return <section className="catalog-shell" aria-label="Metadata Catalog">
    <div className="catalog-toolbar">
      <button className="button secondary" disabled={locked} onClick={() => { setProfileLabel(''); review({ kind: 'new' }); }}>New Catalog</button>
      <button className="button secondary" disabled={locked} onClick={() => json.current?.click()}>Open Catalog JSON</button>
      <button className="button primary" disabled={locked || !state} onClick={() => xml.current?.click()}>Import Trusted XML</button>
      <button className="button secondary" disabled={locked || !state} onClick={() => void download(false)}>Save Catalog As JSON</button>
      <button className="button secondary" disabled={locked || !state} onClick={() => void download(true)}>Export Backup</button>
      <button className="button secondary" disabled={locked || !state} onClick={() => backup.current?.click()}>Restore / Merge Backup</button>
      <button className="button secondary" disabled={locked || !state || !state.records.length && !state.conflicts.length}
        onClick={() => void remove()}>Clear Profile</button>
      <input type="file" ref={xml} accept=".xml,application/xml,text/xml" aria-label="Select approved XML files" multiple hidden onChange={importXml} />
      <input type="file" ref={json} accept=".json,application/json" aria-label="Select catalog JSON" hidden onChange={event => void loadJson(event, false)} />
      <input type="file" ref={backup} accept=".json,application/json" aria-label="Select backup JSON" hidden onChange={event => void loadJson(event, true)} />
    </div>
    <div className="catalog-status">
      <strong>{state?.profileLabel ?? 'No catalog open'}</strong>
      {state && <span>Revision {state.revision} · {state.records.length} definitions · {state.conflicts.length} conflicts ·
        {dirty ? ' Changes in memory' : ' Reopened snapshot'}{requested !== undefined && ` · Export requested for revision ${requested} (disk save unverified)`}</span>}
    </div>
    {progress && !pending && <div className="catalog-banner" role="status">{progress} {canCancel &&
      <button className="tool-button" onClick={cancelImport}>Cancel Import</button>}</div>}
    {error && !pending && <p className="load-error" role="alert">{error}</p>}
    {notice && <p className="catalog-banner" role="status">{notice}</p>}
    {state ? <CatalogBrowser key={state.profileId} snapshot={state} locked={locked} remove={key => void remove(key)} target={target} /> :
      <main className="start-view"><div className="empty-state"><h2>Local Metadata Catalog</h2>
        <p>Create a profile for approved BODS metadata or reopen a previously saved catalog JSON.</p>
      </div></main>}
    {pending && <dialog className="review catalog-dialog" ref={dialog} onCancel={event => { event.preventDefault(); if (!progress) setPending(undefined); }}>
      {pending && <>
        <h2>{pending.kind === 'new' ? 'Create profile' : pending.kind === 'open' ? 'Approve catalog snapshot'
          : pending.kind === 'merge' ? 'Review backup merge' : 'Review trusted XML import'}</h2>
        {pending.kind === 'new' && <label>Approved profile label<input autoFocus value={profileLabel} maxLength={160}
          onChange={event => setProfileLabel(event.target.value)} placeholder="DEMO_DEV" /></label>}
        {pending.kind === 'open' && <p>{pending.snapshot.profileLabel} · Revision {pending.snapshot.revision} ·
          {' '}{pending.snapshot.records.length} definitions · {pending.snapshot.conflicts.length} conflicts</p>}
        {proposal && <>
          <p>Destination profile <strong>{proposal.review.base.profileLabel}</strong> · Revision {proposal.review.base.revision}</p>
          {proposal.kind === 'import' && <p>For new or revised working objects, import the approved export after authorized native BODS validation.</p>}
          <ul>{proposal.reports.map((report, i) => <li key={i}>{report}</li>)}</ul>
          <p>{[...counts].map(([status, count]) => `${count} ${status === 'identical' ? 'identical retained metadata' : status}`).join(' · ') || 'No eligible definitions.'}</p>
          <div className="catalog-review-scroll">
            {groups.slice(reviewPage * REVIEW_PAGE, (reviewPage + 1) * REVIEW_PAGE).map(group => <div className="catalog-review-row" key={group.key}>
              <details><summary>{group.current ? qualified(group.current.content) : group.candidates[0] ? qualified(group.candidates[0].content) : group.name}
                {' · '}{group.status}</summary>
                {group.current && <p>Current · {group.current.fingerprint.slice(0, 12)} · {group.current.content.fields.length} fields · {group.current.content.nodes.length} nodes</p>}
                {group.candidates.map(candidate => <div key={candidate.fingerprint}>
                  <p>Incoming · {candidate.fingerprint.slice(0, 12)} · {candidate.content.fields.length} fields · {candidate.content.nodes.length} nodes · {candidate.content.edges.length} edges</p>
                  {candidate.content.fields.length > 0 && <p>Columns · {candidate.content.fields.slice(0, 30).map(field => field.name).join(', ')}
                    {candidate.content.fields.length > 30 && ` · ${candidate.content.fields.length - 30} more`}</p>}
                  <p>{candidate.sources.map(source => source.sourceLabel).join(', ')} · Coverage {candidate.content.coverage.structure}</p>
                </div>)}
              </details>
              <label>Decision<select value={choices.get(group.key) ?? 'default'} disabled={!!progress}
                onChange={event => setChoices(new Map(choices).set(group.key, event.target.value))}>
                <option value="default">{group.status === 'new' ? 'Register' : group.status === 'identical' ? 'Keep and record source' : 'Leave unresolved'}</option>
                <option value="skip">Skip</option>
                {group.status !== 'ambiguous' && group.status !== 'identical' && <>{group.current && <option value="keep">Keep current and resolve conflict</option>}
                  {group.status !== 'new' && group.candidates.map(candidate => <option value={`use:${candidate.fingerprint}`} key={candidate.fingerprint}
                    disabled={!canSelectVersion(group.current?.content, candidate.content)}>Use incoming {candidate.fingerprint.slice(0, 12)}</option>)}</>}
              </select></label>
            </div>)}
          </div>
          {pageCount > 1 && <div className="catalog-pagination">
            <button className="tool-button" disabled={!reviewPage} onClick={() => setReviewPage(reviewPage - 1)}>Previous review page</button>
            <span>{reviewPage + 1} / {pageCount}</span>
            <button className="tool-button" disabled={reviewPage + 1 >= pageCount} onClick={() => setReviewPage(reviewPage + 1)}>Next review page</button>
          </div>}
        </>}
        <label className="catalog-attest"><input type="checkbox" checked={approved} disabled={!!progress}
          onChange={event => setApproved(event.target.checked)} />
          {pending.kind === 'new' ? 'This label is approved for local retention.' :
            'I confirm the approved origins, destination profile and authorization to retain this metadata locally.'}</label>
        {error && <p className="load-error" role="alert">{error}</p>}
        {progress && <p role="status">{progress}</p>}
        <div className="catalog-pagination">
          <button className="button secondary" disabled={!!progress} onClick={() => { setPending(undefined); setError(''); }}>Cancel</button>
          <button className="button primary" disabled={!approved || !!progress || !!proposal && !groups.length
            || pending.kind === 'new' && !profileLabel.trim()} onClick={() => void apply()}>
            {pending.kind === 'new' ? 'Create Catalog' : pending.kind === 'open' ? 'Open Approved Catalog' : 'Approve Selected Changes'}
          </button>
        </div>
      </>}
    </dialog>}
  </section>;
}
