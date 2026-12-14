import { useState } from 'react';
import { copy } from './Inspectors.tsx';

const scriptToken = /(\$[\p{L}_][\p{L}\p{M}\p{N}_]*|\b(?:if|then|else|begin|end|while|return|and|or|not|null|true|false)\b|\b\d+(?:\.\d+)?\b|''|\b\w+(?=\s*\())/giu;
const sqlToken = /(--.*$|'(?:''|[^'])*'|\b(?:select|distinct|from|where|with|as|join|left|right|outer|inner|cross|on|case|when|then|else|end|group|by|order|having|union|all|and|or|not|is|null|in|like|asc|desc|exists|between|coalesce|cast|limit|offset|top)\b|\b\d+(?:\.\d+)?\b)/gi;

export function CodeViewer({ text, label, action, sql }: { text: string; label: string; action: string; sql?: boolean }) {
  const [status, setStatus] = useState('');
  const token = sql ? sqlToken : scriptToken;
  return <>
    <button className="tool-button" onClick={async () => {
      try { await copy(text); setStatus('Copied'); }
      catch { setStatus('Clipboard unavailable. Select and copy the visible text.'); }
    }}>{action}</button>
    {status && <span role="status"> {status}</span>}
    <pre className="script-code" tabIndex={0} aria-label={label}>
      {text.split(/\r\n|\r|\n/).map((line, i) => <span className="script-line" key={i}>
        <span className="script-number" aria-hidden="true">{i + 1}</span>
        <code>{line.split(token).map((part, j) => j % 2 ? <span className={sql && part.startsWith('--') ? 'sql-comment'
          : part.startsWith('$') || sql && part.startsWith("'") ? 'script-variable' : 'script-token'} key={j}>{part}</span> : part)}</code>
      </span>)}
    </pre>
  </>;
}
