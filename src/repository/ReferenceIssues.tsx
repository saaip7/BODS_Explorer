import { useMemo, useState } from 'react';
import { verdicts } from './checks.ts';
import type { CheckResult, Location, Verdict } from './checks.ts';

const PAGE = 40;
export function ReferenceIssues({ result, open, openRecord, manage }: {
  result: CheckResult; open: (location: Location) => void; openRecord: (key: string) => void; manage: () => void;
}) {
  const [filter, setFilter] = useState<Verdict | 'all'>('all');
  const [term, setTerm] = useState('');
  const [page, setPage] = useState(0);
  const counts = useMemo(() => {
    const summary = new Map<Verdict, number>();
    for (const issue of result.issues) summary.set(issue.status, (summary.get(issue.status) ?? 0) + 1);
    return summary;
  }, [result]);
  const matches = useMemo(() => result.issues.filter(issue => (filter === 'all' || issue.status === filter)
    && (issue.title + ' ' + issue.detail).toLocaleLowerCase().includes(term.trim().toLocaleLowerCase())), [result, filter, term]);
  const pages = Math.max(1, Math.ceil(matches.length / PAGE));
  const current = Math.min(page, pages - 1);
  const action = ['invalid', 'not registered', 'ambiguous', 'conflicting'].some(status => counts.has(status as Verdict));
  const review = result.limited || counts.has('unverified');
  const approval = counts.has('new') || counts.has('changed');
  return <section className="reference-issues" aria-label="Reference check results">
    <div className="reference-filters">
      <strong>{action ? 'Action required' : review ? 'Review required' : approval ? 'Pending native validation and approval'
        : counts.has('matched') ? 'Supported reference checks matched' : 'No supported checks'}</strong>
      <span>{result.dependencyCount} distinct scoped dependencies · {result.occurrenceCount} reference occurrences</span>
      <label>Status <select value={filter} onChange={e => { setFilter(e.target.value as typeof filter); setPage(0); }}>
        <option value="all">All results ({result.issues.length})</option>
        {verdicts.map(status => <option key={status}>{status}</option>)}
      </select></label>
      <label>Search results <input value={term} onChange={e => { setTerm(e.target.value); setPage(0); }} /></label>
    </div>
    {result.limited && <p className="callout">The result limit was reached. Unlisted checks must be reviewed separately.</p>}
    <div className="reference-totals">{verdicts.map(status => counts.has(status)
      ? <button key={status} className="reference-indicator" data-verdict={status} onClick={() => { setFilter(status); setPage(0); }}>
        {status} · {counts.get(status)}</button> : null)}</div>
    <ul>
      {matches.slice(current * PAGE, (current + 1) * PAGE).map((issue, index) => <li key={current * PAGE + index}>
        <span className="reference-indicator" data-verdict={issue.status}>{issue.status}</span>
        <div><strong>{issue.title}</strong><p>{issue.detail}</p></div>
        <div className="reference-actions">
          <button className="inline-link" onClick={() => open(issue.location)}>Open working object</button>
          {issue.record && <button className="inline-link" onClick={() => openRecord(issue.record!)}>Open reference record</button>}
          {(issue.status === 'not registered' || issue.status === 'new' || issue.status === 'changed' || issue.status === 'conflicting') &&
            <button className="inline-link" onClick={manage}>Import approved metadata</button>}
        </div>
      </li>)}
    </ul>
    {!matches.length && <p>No results match these filters.</p>}
    {pages > 1 && <div className="catalog-pagination">
      <button className="tool-button" disabled={!current} onClick={() => setPage(current - 1)}>Previous results</button>
      <span>{current + 1} / {pages}</span>
      <button className="tool-button" disabled={current + 1 >= pages} onClick={() => setPage(current + 1)}>Next results</button>
    </div>}
  </section>;
}
