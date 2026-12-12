import { AlertTriangle, FileCode2, FolderOpen, X } from 'lucide-react';
import { useRef, useState } from 'react';
import type { ChangeEvent } from 'react';
import { parseWorkspace, XmlInputError } from './bods/parse.ts';
import type { Workspace } from './bods/types.ts';
import { Viewer } from './components/Viewer.tsx';

interface OpenFile {
  filename: string;
  workspace: Workspace;
  revision: number;
}

function visibleFilename(name: string): string {
  return /^[\p{L}\p{M}\p{N}_. &'()-]+\.xml$/iu.test(name) ? name : 'Selected XML file';
}

export function App() {
  const [opened, setOpened] = useState<OpenFile | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const request = useRef(0);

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
      setOpened({ filename: visibleFilename(file.name), workspace: parseWorkspace(bytes), revision });
    } catch (failure) {
      if (request.current === revision) {
        setError(failure instanceof XmlInputError ? failure.message : 'The selected file could not be opened. Choose a readable local XML file and try again.');
      }
    } finally {
      if (request.current === revision) setLoading(false);
    }
  }

  function closeFile() {
    request.current++;
    setOpened(null);
    setError(null);
    setLoading(false);
  }

  const pickFile = () => inputRef.current?.click();
  return <div className="app">
    <header className="topbar">
      <div className="brand">
        <span className="brand-icon"><FileCode2 size={20} aria-hidden="true" /></span>
        <h1>BODS Explorer</h1><span className="version">v0.1.2</span>
      </div>
      <div className="toolbar">
        <input type="file" accept=".xml,application/xml,text/xml" aria-label="Select local XML" ref={inputRef} onChange={openFile} hidden />
        {loading && <span className="version" role="status">Opening XML…</span>}
        {opened && <button type="button" className="button secondary" onClick={closeFile}><X size={16} aria-hidden="true" /> Close file</button>}
        <button type="button" className="button primary" onClick={pickFile}><FolderOpen size={17} aria-hidden="true" /> Open XML</button>
      </div>
    </header>
    {error && <div role="alert" className="load-error"><AlertTriangle size={18} aria-hidden="true" /><div>{error}{opened && <span> The previous file is still open.</span>}</div></div>}
    {opened ? <Viewer key={opened.revision} filename={opened.filename} model={opened.workspace.model} /> : (
      <main className="start-view" aria-busy={loading}>
        <div className="empty-state">
          <span className="empty-icon"><FileCode2 size={30} aria-hidden="true" /></span>
          <h2>Open a BODS XML export</h2>
          <p>Inspect dataflow connections, Query mappings and table schemas from a local SAP Data Services export.</p>
          <button type="button" className="button primary" onClick={pickFile}><FolderOpen size={17} aria-hidden="true" /> Choose XML file</button>
        </div>
      </main>
    )}
  </div>;
}
