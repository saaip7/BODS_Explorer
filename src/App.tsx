import { AlertTriangle, FileCode2, FolderOpen, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { ChangeEvent } from 'react';
import { parseWorkspace, XmlInputError } from './bods/parse.ts';
import type { ExplorerModel, Workspace } from './bods/types.ts';
import { openMappingEditor } from './bods/editor.ts';
import { MappingSession, ReviewChanges, useMappingSession } from './components/MappingEditor.tsx';
import { Viewer } from './components/Viewer.tsx';
import { inspectWorking } from './bods/inspection.ts';
import { Catalog } from './catalog/Catalog.tsx';
import type { Snapshot } from './catalog/types.ts';
import { catalogView } from './catalog/browse.ts';
import { buildHierarchy, readWorkingProjects, supportedTarget, tabKey, targetInfo } from './catalog/hierarchy.ts';
import type { Target } from './catalog/hierarchy.ts';
import { RepositoryTree } from './catalog/RepositoryTree.tsx';
import { RepositoryInspector, RepositoryObject } from './catalog/RepositoryObject.tsx';
import type { Section } from './catalog/RepositoryObject.tsx';
import { checkWorkspace } from './repository/checks.ts';
import type { CheckResult, Location } from './repository/checks.ts';
import { ContextDialog } from './repository/ContextDialog.tsx';
import { ReferenceIssues } from './repository/ReferenceIssues.tsx';
import { ReferencePresentation } from './repository/presentation.tsx';
import type { FocusRequest } from './repository/presentation.tsx';
import { MAX_CONTEXT_RECORDS } from './repository/context.ts';

interface OpenFile {
  filename: string;
  workspace: Workspace;
  editor: Awaited<ReturnType<typeof openMappingEditor>>;
  revision: number;
}
interface ReferenceTab { target: Target; key: string; section: Section; focused?: string }
const emptyModel: ExplorerModel = {
  definitions: [], definitionsById: new Map(), diagnostics: [], referencedIds: new Set(),
  productVersion: null, repositoryVersion: null,
  inventory: { definitions: { job: 0, workflow: 0, dataflow: 0, table: 0, fileFormat: 0, datastore: 0, scriptFunction: 0, unknown: 0 },
    nodes: { query: 0, source: 0, fileSource: 0, databaseTarget: 0, fileTarget: 0, merge: 0, unknown: 0 }, nodeCount: 0, queryFields: 0 },
};

function visibleFilename(name: string): string {
  return /^[\p{L}\p{M}\p{N}_. &'()-]+\.xml$/iu.test(name) ? name : 'Selected XML file';
}

export function App() {
  const [opened, setOpened] = useState<OpenFile | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const request = useRef(0);
  const session = useMappingSession(opened?.editor);
  const dirty = useRef(false);
  dirty.current = session.dirty;
  const [review, setReview] = useState(false);
  const [repository, setRepository] = useState<Snapshot>();
  const activeRepository = useRef<Snapshot | undefined>(undefined);
  const [context, setContext] = useState<Snapshot>();
  const [checksOpen, setChecksOpen] = useState(false);
  const [checkNonce, setCheckNonce] = useState(0);
  const [checks, setChecks] = useState<{ key: object; result?: CheckResult }>();
  const [focus, setFocus] = useState<FocusRequest>();
  const [refTabs, setRefTabs] = useState<ReferenceTab[]>([]);
  const [activeRef, setActiveRef] = useState<string>();
  const [reveal, setReveal] = useState<{ target: Target; sequence: number }>();
  const [contextSelection, setContextSelection] = useState(new Set<string>());
  const [managed, setManaged] = useState(false);
  const [contextNotice, setContextNotice] = useState('');
  const view = useMemo(() => repository && catalogView(repository), [repository]);
  const hierarchy = useMemo(() => view && buildHierarchy(view), [view]);
  const projects = useMemo(() => opened ? readWorkingProjects(opened.workspace) : [], [opened]);
  const inspection = useMemo(() => opened ? inspectWorking(opened.workspace, session.preview) : undefined, [opened, session.preview]);
  const sequence = useRef(0);
  const working = session.validatedWorkspace ?? opened?.workspace;
  const pendingChanges = !session.validatedWorkspace ? session.changes : undefined;
  const checkKey = useMemo(() => ({ working, repository, pendingChanges, checkNonce }), [working, repository, pendingChanges, checkNonce]);
  const result = checks?.key === checkKey ? checks.result : undefined;
  const reviewCount = useMemo(() => result?.issues.filter(issue => issue.status !== 'matched').length ?? 0, [result]);
  useEffect(() => {
    if (!checkKey.working || !checkKey.repository) return;
    const timer = setTimeout(() => {
      try { setChecks({ key: checkKey, result: checkWorkspace(checkKey.working!, checkKey.repository!, checkKey.pendingChanges) }); }
      catch { setChecks({ key: checkKey }); }
    }, 0);
    return () => clearTimeout(timer);
  }, [checkKey]);

  function setSnapshot(snapshot: Snapshot) {
    const changedProfile = activeRepository.current?.profileId !== snapshot.profileId;
    if (changedProfile) {
      setRefTabs([]);
      setActiveRef(undefined);
      setReveal(undefined);
      setContextSelection(new Set());
    } else {
      const next = catalogView(snapshot, false);
      const tabs = refTabs.filter(tab => tab.target.kind !== 'occurrence' && supportedTarget(next, tab.target) &&
        (tab.target.kind !== 'definition' || !tab.target.child ||
          view?.entries.get(tab.target.id)?.fingerprint === next.entries.get(tab.target.id)?.fingerprint))
        .map(tab => ({ ...tab, focused: undefined }));
      setRefTabs(tabs);
      if (!tabs.some(tab => tab.key === activeRef)) setActiveRef(undefined);
      setContextSelection(current => new Set([...current].filter(id => next.entries.has(id) && !next.conflicts.has(id))));
    }
    setContextNotice('');
    activeRepository.current = snapshot;
    setRepository(snapshot);
  }
  function openReference(target: Target, section?: Section) {
    if (!view) return;
    const key = tabKey(target);
    const focused = target.kind === 'definition' ? target.focus : undefined;
    setRefTabs(current => {
      const existing = current.find(tab => tab.key === key);
      if (existing) return !section && !focused && (target.kind !== 'definition' || target.field === undefined) ? current
        : current.map(tab => tab.key === key ? { ...tab, target, focused: focused ?? tab.focused, section: section ?? tab.section } : tab);
      const initial = target.kind === 'definition' && view.entries.get(target.id)?.content.kind === 'table' ? 'Columns' : 'Details';
      return [...current, { key, target, focused, section: section ?? initial }];
    });
    setActiveRef(key);
  }
  function showRecord(id: string) {
    if (view?.entries.has(id)) openReference({ kind: 'definition', id });
    else if (view?.conflicts.has(id)) openReference({ kind: 'conflict', id });
  }
  function closeReference(key: string) {
    const index = refTabs.findIndex(tab => tab.key === key);
    const remaining = refTabs.filter(tab => tab.key !== key);
    setRefTabs(remaining);
    if (activeRef === key) setActiveRef(remaining[Math.min(index, remaining.length - 1)]?.key);
  }
  function addContext(id: string) {
    if (!view?.entries.has(id) || view.conflicts.has(id)) return;
    if (contextSelection.has(id)) { setContextNotice('This definition is already selected for AI Context.'); return; }
    if (contextSelection.size >= MAX_CONTEXT_RECORDS) { setContextNotice('The AI Context selection reached its limit.'); return; }
    setContextSelection(current => new Set(current).add(id));
    setContextNotice('Approved definition added to AI Context.');
  }
  function showWorking(location: Location) {
    setFocus({ ...location, sequence: ++sequence.current });
    setChecksOpen(false);
    setActiveRef(undefined);
  }
  const canDiscard = () => !dirty.current || window.confirm('Discard unsaved mapping changes and drafts?');

  async function openFile(event: ChangeEvent<HTMLInputElement>) {
    const input = event.currentTarget;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    const revision = ++request.current;
    setLoading(true);
    setError(null);
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      if (request.current !== revision) return;
      const workspace = parseWorkspace(bytes);
      const editor = await openMappingEditor(workspace);
      if (request.current !== revision || !canDiscard()) return;
      session.reset();
      setFocus(undefined);
      setReview(false);
      setActiveRef(undefined);
      setOpened({ filename: visibleFilename(file.name), workspace, editor, revision });
    } catch (failure) {
      if (request.current === revision) {
        setError(failure instanceof XmlInputError ? failure.message : 'The selected file could not be opened. Choose a readable local XML file and try again.');
      }
    } finally {
      if (request.current === revision) setLoading(false);
    }
  }

  function closeFile() {
    if (!canDiscard()) return;
    session.reset();
    setReview(false);
    request.current++;
    setOpened(null);
    setFocus(undefined);
    setError(null);
    setLoading(false);
  }

  const pickFile = () => inputRef.current?.click();
  const tab = refTabs.find(item => item.key === activeRef);
  const checksLabel = !opened || !repository ? 'Reference checks not run' : result
    ? `${result.issues.length} check results · ${reviewCount} to review`
    : checks?.key === checkKey ? 'Checks unavailable for this document' : 'Checking references…';
  return <Catalog state={repository} onSnapshot={setSnapshot}>{commands => {
    const refProps = tab && repository && view && hierarchy ? {
      snapshot: repository, view, hierarchy, target: tab.target, section: tab.section, focused: tab.focused, open: openReference,
      importXml: commands.importXml,
      select: (child: string) => setRefTabs(current => current.map(t => t.key === tab.key ? { ...t, focused: child } : t)),
      setSection: (section: Section) => setRefTabs(current => current.map(t => t.key === tab.key ? { ...t, section } : t)),
    } : undefined;
    return <MappingSession.Provider value={session}><div className="app standalone integrated-workspace">
      <header className="topbar">
        <div className="brand">
          <span className="brand-icon"><FileCode2 size={18} aria-hidden="true" /></span>
          <div className="brand-title"><h1>BODS Explorer</h1>
            <div className="brand-meta"><span className="version">v0.2.4</span><span className="brand-credit">by ip</span></div>
          </div>
        </div>
        <div className="toolbar">
          <input type="file" accept=".xml,application/xml,text/xml" aria-label="Select local XML" ref={inputRef} onChange={openFile} hidden />
          <button className="button primary" onClick={pickFile}><FolderOpen size={15} aria-hidden="true" /> Open XML</button>
          <button className="button secondary" disabled={commands.locked} onClick={commands.open}>Open Repository</button>
          <button className="button secondary" disabled={commands.locked || !repository} onClick={commands.importXml}>Import Metadata</button>
          <button className="button secondary" disabled={commands.locked || !repository} onClick={commands.save}>Save Repository</button>
          <button className="button secondary" disabled={!repository?.records.length} onClick={() => { setContext(repository); setContextNotice(''); }}>
            Prepare AI Context{contextSelection.size ? ` (${contextSelection.size})` : ''}</button>
        </div>
      </header>
      <div className="repository-bar">
        {commands.status}
        {repository && <span>Snapshot {repository.updatedAt.slice(0, 10)} · Coverage varies</span>}
        <span role="status">{loading ? 'Opening XML…' : checksLabel}</span>
        <button className="tool-button" disabled={!repository || !opened} onClick={() => setCheckNonce(n => n + 1)}>Recheck</button>
        <div className="repository-manage">
          <button className="tool-button" aria-expanded={managed} onClick={() => setManaged(!managed)}>Manage Repository</button>
          {managed && <div className="manage-menu" aria-label="Repository maintenance">
            <button className="tool-button" disabled={commands.locked} onClick={() => { setManaged(false); commands.create(); }}>New Catalog</button>
            <button className="tool-button" disabled={commands.locked || !repository} onClick={() => { setManaged(false); commands.backup(); }}>Export Backup</button>
            <button className="tool-button" disabled={commands.locked || !repository} onClick={() => { setManaged(false); commands.restore(); }}>Restore / Merge Backup</button>
            <button className="tool-button" disabled={commands.locked || !repository || !repository.records.length && !repository.conflicts.length}
              onClick={() => { setManaged(false); commands.remove(); }}>Clear Profile</button>
          </div>}
        </div>
        {opened && !tab && <div className="working-actions">
          {session.active && <span>{session.changeCount} modified · {session.draftCount} drafts</span>}
          {session.active && <button className="tool-button" disabled={!session.changeCount && !session.draftCount} onClick={() => {
            if (window.confirm('Reset all applied changes and pending drafts?')) session.reset();
          }}>Reset All Changes</button>}
          {session.active && opened.editor.previewOnly && <button className="tool-button" disabled={session.draftCount > 0} onClick={() => setReview(true)}>Review Changes</button>}
          <button className="tool-button" title={opened.editor.fileIssue ?? 'Review mappings before downloading'}
            disabled={!!opened.editor.fileIssue || !session.active || session.draftCount > 0} onClick={() => setReview(true)}>Save As XML</button>
          <button className="tool-button" onClick={closeFile}><X size={14} aria-hidden="true" /> Close file</button>
        </div>}
      </div>
      {commands.feedback}
      {contextNotice && <p className="catalog-banner" role="status">{contextNotice}</p>}
      {error && <div role="alert" className="load-error"><AlertTriangle size={17} aria-hidden="true" /><div>{error}{opened && <span> The previous file is still open.</span>}</div></div>}
      <ReferencePresentation.Provider value={{ result, focus, openRecord: showRecord }}>
        <Viewer filename={opened?.filename ?? 'No working XML'} model={inspection?.model ?? emptyModel} details={inspection?.details}
          annotations={inspection?.annotations} variables={inspection?.variables} panels={{
          workingOpen: !!opened, workingRevision: opened?.revision ?? 0, dirty: session.dirty, openFile: pickFile, projects,
          activateWorking: () => setActiveRef(undefined), activeReference: tab?.key,
          activateReference: setActiveRef, closeReference,
          referenceTabs: view ? refTabs.map(item => ({ key: item.key, ...targetInfo(view, item.target) })) : [],
          repositoryTree: <RepositoryTree key={repository?.profileId ?? 'empty'} view={view} hierarchy={hierarchy}
            selected={tab?.target} reveal={reveal} open={openReference} add={addContext} create={commands.create} load={commands.open} />,
          referenceContent: refProps && <MappingSession.Provider value={null}><ReferencePresentation.Provider value={null}>
            <RepositoryObject key={tab?.key} {...refProps} />
          </ReferencePresentation.Provider></MappingSession.Provider>,
          referenceInspector: refProps && <MappingSession.Provider value={null}><ReferencePresentation.Provider value={null}>
            <RepositoryInspector {...refProps} add={addContext} reveal={target => setReveal({ target, sequence: ++sequence.current })}
              locked={commands.locked} remove={commands.remove} />
          </ReferencePresentation.Provider></MappingSession.Provider>,
          problems: <section className="problems-drawer" aria-label="Problems panel" data-expanded={checksOpen}>
            <header><button className="tool-button" aria-expanded={checksOpen} onClick={() => setChecksOpen(!checksOpen)}>
              Problems{result ? ` (${reviewCount})` : ''}</button>
              <small>{checksLabel}</small></header>
            {checksOpen && (result ? <ReferenceIssues result={result} open={showWorking} openRecord={showRecord}
              manage={commands.importXml} /> : <p className="pane-empty">{checksLabel}</p>)}
          </section>,
        }} />
      </ReferencePresentation.Provider>
      {review && opened && <ReviewChanges filename={opened.filename} close={() => setReview(false)} />}
      {context && <ContextDialog snapshot={context} current={() => activeRepository.current} close={() => setContext(undefined)}
        selection={contextSelection} onSelection={setContextSelection} />}
    </div></MappingSession.Provider>;
  }}</Catalog>;
}
