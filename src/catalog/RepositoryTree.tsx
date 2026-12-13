import { ChevronRight, CircleHelp, Database, FileCode2, Files, Folder, GitBranch, Layers3, Plus, Search, Table2, Workflow } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { KeyboardEvent } from 'react';
import type { CatalogView } from './browse.ts';
import { rowKey, tabKey, targetInfo } from './hierarchy.ts';
import type { Hierarchy, Target, TreeRow } from './hierarchy.ts';

const icons = { datastore: Database, schema: Folder, table: Table2, project: Folder, job: GitBranch, workflow: Workflow,
  dataflow: Workflow, query: Layers3, fileFormat: Files, scriptFunction: FileCode2, source: Database,
  databaseTarget: Table2, fileSource: Files, fileTarget: Files, unknown: CircleHelp };
const PAGE = 60;
const TOP = 'tree-root';
export function RepositoryTree({ view, hierarchy, selected, reveal, open, add, create, load }: {
  view?: CatalogView; hierarchy?: Hierarchy; selected?: Target; reveal?: { target: Target; sequence: number };
  open: (target: Target) => void; add: (id: string) => void; create: () => void; load: () => void;
}) {
  const [term, setTerm] = useState('');
  const [status, setStatus] = useState('all');
  const [page, setPage] = useState(0);
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set(['Datastores']));
  const [limits, setLimits] = useState(new Map<string, number>());
  const host = useRef<HTMLDivElement>(null);
  const lastReveal = useRef<number>(0);
  const path = (target: Target) => target.kind === 'definition' ? target.child ? rowKey('node', target.child) : rowKey('record', target.id)
    : target.kind === 'group' ? rowKey('group', target.datastore) : target.kind === 'schema' ? rowKey('schema', target.datastore, target.owner)
      : rowKey(target.kind, target.id);
  useEffect(() => {
    if (!reveal || !hierarchy || reveal.sequence === lastReveal.current) return;
    const key = path(reveal.target);
    const rows = hierarchy.paths.get(key);
    if (!rows) return;
    lastReveal.current = reveal.sequence;
    setExpanded(current => new Set([...current, ...rows.map(r => r.key)]));
    setLimits(previous => {
      const next = new Map(previous);
      rows.forEach(({ index }, i) => {
        const parent = i ? rows[i - 1]!.key : TOP;
        next.set(parent, Math.max(next.get(parent) ?? PAGE, index + 1));
      });
      return next;
    });
    setTerm('');
    setStatus('all');
    const timer = setTimeout(() => {
      const button = [...(host.current?.querySelectorAll<HTMLButtonElement>('[data-repo-row]') ?? [])]
        .find(el => el.dataset.repoRow === key);
      button?.focus();
      button?.scrollIntoView?.({ block: 'nearest' });
    }, 0);
    return () => clearTimeout(timer);
  }, [reveal, hierarchy]);
  const searchTerm = term.trim().toLocaleLowerCase();
  const matching = useMemo(() => {
    if (!view) return [];
    const result: { label: string; target: Target; context: string }[] = [];
    if (status === 'all' || status === 'registered') for (const hit of view.hits) {
      if (view.conflicts.has(hit.id) || !hit.search.includes(searchTerm)) continue;
      if (!searchTerm && (hit.child || hit.field !== undefined)) continue;
      const target: Target = { kind: 'definition', id: hit.id, child: hit.child, field: hit.field };
      result.push({ target, label: hit.label, context: hit.field === undefined ? targetInfo(view, target).path : hit.context });
    }
    if (status === 'all' || status === 'unresolved') for (const link of view.occurrences.values()) {
      if (link.resolution.status === 'available') continue;
      const target: Target = { kind: 'occurrence', id: link.id };
      const item = targetInfo(view, target);
      if (`${item.label} ${item.path} ${link.role}`.toLocaleLowerCase().includes(searchTerm))
        result.push({ target, label: item.label, context: `${link.role} · ${item.path} · ${link.resolution.status}` });
    }
    if (status === 'all' || status === 'conflict') for (const id of view.conflicts.keys()) {
      const target: Target = { kind: 'conflict', id };
      const item = targetInfo(view, target);
      if (`${item.label} ${item.path}`.toLocaleLowerCase().includes(searchTerm))
        result.push({ target, label: item.label, context: item.path });
    }
    return result;
  }, [searchTerm, status, view]);
  function toggle(key: string) {
    setExpanded(current => {
      const next = new Set(current);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }
  function navigate(event: KeyboardEvent<HTMLDivElement>) {
    if (!['ArrowUp','ArrowDown','ArrowLeft','ArrowRight'].includes(event.key)) return;
    const button = (event.target as HTMLElement).closest<HTMLButtonElement>('button[data-repo-row]');
    if (!button) return;
    event.preventDefault();
    if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
      const key = button.dataset.repoRow!;
      if (button.dataset.branch && expanded.has(key) !== (event.key === 'ArrowRight')) toggle(key);
      else if (event.key === 'ArrowLeft') button.closest('ul')?.parentElement?.querySelector<HTMLButtonElement>('button[data-repo-row]')?.focus();
    } else {
      const rows = Array.from(host.current?.querySelectorAll<HTMLButtonElement>('button[data-repo-row]') ?? []);
      rows[rows.indexOf(button) + (event.key === 'ArrowDown' ? 1 : -1)]?.focus();
    }
  }
  function renderRows(rows: readonly TreeRow[], parent = TOP) {
    const limit = limits.get(parent) ?? PAGE;
    return <ul className="repo-tree">{rows.slice(0, limit).map(row => {
      const Icon = icons[row.icon as keyof typeof icons] ?? Folder;
      const branch = !!row.children?.length;
      const openBranch = expanded.has(row.key);
      const isSelected = !!row.target && !!selected && tabKey(row.target) === tabKey(selected);
      const approvedId = row.target?.kind === 'definition' && !row.target.child && !view?.conflicts.has(row.target.id) ? row.target.id : undefined;
      return <li key={row.key}>
        <div className="repo-tree-line">
          {branch && row.target && <button className="tree-toggle"
            aria-label={`${openBranch ? 'Collapse' : 'Expand'} ${row.label}`} aria-expanded={openBranch}
            onClick={() => toggle(row.key)}><ChevronRight size={13} className={openBranch ? 'rotated' : ''} /></button>}
          <button className="tree-row" data-repo-row={row.key} data-branch={branch || undefined}
            aria-current={isSelected || undefined} aria-expanded={branch && !row.target ? openBranch : undefined}
            title={row.tooltip ?? row.label} onClick={() => row.target ? open(row.target) : toggle(row.key)}
            onDoubleClick={() => { if (branch && row.target && !openBranch) toggle(row.key); }}>
            {branch && !row.target && <ChevronRight size={13} className={openBranch ? 'rotated' : ''} />}
            <Icon className="repo-icon" size={15} aria-hidden="true" />
            <span className="tree-name">{row.label}</span>
            {row.note && <small className="repo-tree-note">{row.note}</small>}
            {row.count !== undefined && <small className="repo-count">{row.count}</small>}
          </button>
          {isSelected && approvedId && <button className="icon-button" aria-label={`Add ${row.label} to AI Context`}
            title="Add to AI Context" onClick={() => add(approvedId)}><Plus size={14} /></button>}
        </div>
        {branch && openBranch && renderRows(row.children!, row.key)}
      </li>;
    })}
    {limit < rows.length && <li><button className="tool-button" onClick={() => setLimits(current => new Map(current).set(parent, limit + PAGE))}>
      Show more · {rows.length - limit} remaining</button></li>}</ul>;
  }
  if (!view || !hierarchy) return <div className="pane-empty">
    <p>Open an approved repository or create a profile.</p>
    <button className="tool-button" onClick={load}>Open Repository JSON</button>
    <button className="tool-button" onClick={create}>Create Repository</button>
  </div>;
  const searchActive = !!searchTerm || status !== 'all';
  return <div className="repo-tree-host" ref={host} onKeyDown={navigate}>
    <div className="repo-search"><Search size={15} aria-hidden="true" />
      <input aria-label="Search repository" placeholder="Search objects and columns" value={term}
        onChange={e => { setTerm(e.target.value); setPage(0); }} onKeyDown={e => {
          if (e.key === 'Escape') { setTerm(''); setStatus('all'); }
          if (e.key === 'Enter' && matching[0]) open(matching[0].target);
        }} />
      {searchActive && <button className="tool-button" onClick={() => { setTerm(''); setStatus('all'); setPage(0); }}>Clear</button>}
    </div>
    <label className="repo-filter">Show <select value={status} onChange={e => { setStatus(e.target.value); setPage(0); }}>
      <option value="all">All objects</option><option value="registered">Registered</option>
      <option value="unresolved">References</option><option value="conflict">Conflicts</option>
    </select></label>
    {searchActive ? <>
      <p className="pane-empty">{matching.length} matches</p>
      <ul className="repo-tree catalog-results">{matching.slice(page * PAGE, (page + 1) * PAGE).map((hit, i) => <li key={i}>
        <button className="tree-row" title={hit.context} onClick={() => open(hit.target)}><strong>{hit.label}</strong><small>{hit.context}</small></button>
        {hit.target.kind === 'definition' && <button className="tool-button" onClick={() => { if (hit.target.kind === 'definition') add(hit.target.id); }}>Add to AI Context</button>}
      </li>)}</ul>
      <div className="catalog-pagination"><button className="tool-button" disabled={!page} onClick={() => setPage(page - 1)}>Previous</button>
        <button className="tool-button" disabled={(page + 1) * PAGE >= matching.length} onClick={() => setPage(page + 1)}>Next</button></div>
    </> : renderRows(hierarchy.roots)}
  </div>;
}
