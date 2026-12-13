import { AlertTriangle, FileCode2, FolderOpen, X } from 'lucide-react';
import { useRef, useState } from 'react';
import type { ChangeEvent } from 'react';
import { parseWorkspace, XmlInputError } from './bods/parse.ts';
import type { Workspace } from './bods/types.ts';
import { openMappingEditor } from './bods/editor.ts';
import { MappingSession, ReviewChanges, useMappingSession } from './components/MappingEditor.tsx';
import { Viewer } from './components/Viewer.tsx';
import { Catalog } from './catalog/Catalog.tsx';

interface OpenFile {
  filename: string;
  workspace: Workspace;
  editor: Awaited<ReturnType<typeof openMappingEditor>>;
  revision: number;
}

function visibleFilename(name: string): string {
  return /^[\p{L}\p{M}\p{N}_. &'()-]+\.xml$/iu.test(name) ? name : 'Selected XML file';
}

export function App() {
  const [mode, setMode] = useState<'xml' | 'catalog'>('xml');
  const [opened, setOpened] = useState<OpenFile | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const request = useRef(0);
  const session = useMappingSession(opened?.editor);
  const dirty = useRef(false);
  dirty.current = session.dirty;
  const [review, setReview] = useState(false);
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
      setReview(false);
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
    setError(null);
    setLoading(false);
  }

  const pickFile = () => inputRef.current?.click();
  return <MappingSession.Provider value={session}><div className="app">
    <header className="topbar">
      <div className="brand">
        <span className="brand-icon"><FileCode2 size={20} aria-hidden="true" /></span>
        <h1>BODS Explorer</h1><span className="version">v0.2.0</span>
      </div>
      <div className="toolbar" hidden={mode !== 'xml'}>
        <input type="file" accept=".xml,application/xml,text/xml" aria-label="Select local XML" ref={inputRef} onChange={openFile} hidden />
        {loading && <span className="version" role="status">Opening XML…</span>}
        {opened && <>
          {session.active && <span className="version">{session.changes.length} modified fields · {session.draftCount} drafts</span>}
          {session.active && <button className="button secondary" disabled={!session.changes.length && !session.draftCount} onClick={() => {
            if (window.confirm('Reset all applied mappings and pending drafts?')) session.reset();
          }}>Reset All Changes</button>}
          {session.active && opened.editor.previewOnly && <button className="button secondary" disabled={session.draftCount > 0} onClick={() => setReview(true)}>Review Changes</button>}
          <button className="button secondary" title={opened.editor.fileIssue ?? (session.draftCount
            ? 'Apply or cancel pending drafts.' : session.active ? 'Review mappings before downloading.' : 'Choose Edit Mapping in a Query to begin.')}
            disabled={!!opened.editor.fileIssue || !session.active || session.draftCount > 0} onClick={() => setReview(true)}>Save As XML</button>
        </>}
        {opened && <button type="button" className="button secondary" onClick={closeFile}><X size={16} aria-hidden="true" /> Close file</button>}
        <button type="button" className="button primary" onClick={pickFile}><FolderOpen size={17} aria-hidden="true" /> Open XML</button>
      </div>
    </header>
    <nav className="workspace-tools product-modes" aria-label="Workspace mode">
      <button className="tool-button" aria-pressed={mode === 'xml'} onClick={() => setMode('xml')}>XML Explorer</button>
      <button className="tool-button" aria-pressed={mode === 'catalog'} onClick={() => setMode('catalog')}>Metadata Catalog</button>
    </nav>
    <div className="product-workspace" hidden={mode !== 'xml'}>
    {error && <div role="alert" className="load-error"><AlertTriangle size={18} aria-hidden="true" /><div>{error}{opened && <span> The previous file is still open.</span>}</div></div>}
    {opened ? <Viewer key={opened.revision} filename={opened.filename} model={session.preview ?? opened.workspace.model} /> : (
      <main className="start-view" aria-busy={loading}>
        <div className="empty-state">
          <span className="empty-icon"><FileCode2 size={30} aria-hidden="true" /></span>
          <h2>Open a BODS XML export</h2>
          <p>Inspect dataflow connections, Query mappings and table schemas from a local SAP Data Services export.</p>
          <button type="button" className="button primary" onClick={pickFile}><FolderOpen size={17} aria-hidden="true" /> Choose XML file</button>
        </div>
      </main>
    )}
    {review && opened && <ReviewChanges filename={opened.filename} close={() => setReview(false)} />}
    </div>
    <div className="product-workspace" hidden={mode !== 'catalog'}><MappingSession.Provider value={null}><Catalog /></MappingSession.Provider></div>
  </div></MappingSession.Provider>;
}
