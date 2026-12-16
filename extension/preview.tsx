import { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { Viewer } from '../src/components/Viewer.tsx';
import { indexDocument, keyOf } from '../src/source/index.ts';
import type { Destination } from '../src/source/index.ts';
import { SourceNavigation } from '../src/source/navigation.tsx';
import { fromHost } from '../src/source/messages.ts';
import type { PreviewMessage } from '../src/source/messages.ts';
import '../src/styles.css';
import './preview.css';

declare function acquireVsCodeApi(): { postMessage: (message: PreviewMessage) => void };
const bridge = acquireVsCodeApi();
interface Snapshot {
  index: ReturnType<typeof indexDocument>;
  filename: string;
  version: number;
  document: string;
}

function Preview() {
  const [snapshot, setSnapshot] = useState<Snapshot>();
  const [cursor, setCursor] = useState<Destination>();
  const [selected, setSelected] = useState<Destination>();
  const [following, setFollowing] = useState(true);
  const [status, setStatus] = useState<'pending' | 'invalid' | 'valid'>('pending');
  const [control] = useState(() => ({
    document: undefined as string | undefined, version: -1, length: 0, offset: 0, valid: false,
    following: true, current: undefined as Snapshot | undefined, selected: undefined as Destination | undefined,
  }));

  function navigate(dest: Destination) {
    control.selected = dest;
    setSelected(dest);
    setCursor({ ...dest });
  }

  useEffect(() => {
    function receive(event: MessageEvent<unknown>) {
      const message = event.data;
      if (!fromHost(message, control.document, control.version, control.length)) return;
      const { document, version } = message;
      control.document = document;
      control.version = version;
      if (message.type === 'select') {
        control.offset = message.offset;
        if (!control.valid || !control.following) return;
        const dest = control.current?.index.destination(message.offset);
        if (dest && (!control.selected || keyOf(control.selected) !== keyOf(dest))) navigate(dest);
        return;
      }
      control.valid = false;
      if (message.type === 'pending') {
        setStatus('pending');
        return;
      }
      control.length = message.text.length;
      control.offset = message.offset;
      try {
        const index = indexDocument(message.text, document, version);
        const previous = control.selected && control.current?.index.identity(control.selected);
        const next = (control.following && index.destination(control.offset)) || index.restore(previous);
        control.current = { document, version, filename: message.filename, index };
        control.valid = true;
        setSnapshot(control.current);
        control.selected = next;
        setSelected(next);
        setCursor(next);
        setStatus('valid');
      } catch {
        setStatus('invalid');
      }
      bridge.postMessage({ origin: 'preview', type: 'status', document, version, valid: control.valid });
    }
    window.addEventListener('message', receive);
    bridge.postMessage({ origin: 'preview', type: 'ready' });
    return () => window.removeEventListener('message', receive);
  }, [control]);

  function reveal(dest: Destination) {
    const ref = snapshot?.index.range(dest);
    if (!control.valid || !snapshot || snapshot.version !== control.version) return;
    if (!ref) {
      control.selected = undefined;
      setSelected(undefined);
      bridge.postMessage({ origin: 'preview', type: 'clear', document: snapshot.document, version: snapshot.version });
      return;
    }
    if (ref.version !== control.version || ref.document !== control.document) return;
    control.selected = dest;
    setSelected(dest);
    bridge.postMessage({ origin: 'preview', type: 'reveal', document: ref.document, version: ref.version, id: ref.id });
  }
  const available = (dest: Destination) => status === 'valid' && !!snapshot?.index.range(dest);
  return <div className="app preview">
    <header className="sync-controls">
      <label><input type="checkbox" checked={following} onChange={event => {
        control.following = event.target.checked;
        setFollowing(control.following);
        const dest = snapshot?.index.destination(control.offset);
        if (control.following && control.valid && dest) navigate(dest);
      }} /> Follow Cursor</label>
      <button className="tool-button" disabled={!selected || !available(selected)} onClick={() => selected && reveal(selected)}>Reveal in XML</button>
    </header>
    {status !== 'valid' && <div role="status" className="sync-status">{status === 'pending' ? 'Updating preview…' :
      snapshot ? 'Invalid XML. Showing the last valid preview. Source navigation paused.' :
        'Cannot preview this XML. Check the DataIntegratorExport root, encoding and XML syntax.'}</div>}
    {snapshot && <SourceNavigation.Provider value={{ cursor, selected, available, reveal, owner: id => snapshot.index.owners.get(id) }}>
      <Viewer key={snapshot.version} filename={snapshot.filename} model={snapshot.index.model} details={snapshot.index.details}
        annotations={snapshot.index.annotations} variables={snapshot.index.variables} />
    </SourceNavigation.Provider>}
  </div>;
}
createRoot(document.getElementById('root')!).render(<Preview />);
