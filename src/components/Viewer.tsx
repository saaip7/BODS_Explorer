import { AlertTriangle, ArrowLeft, ChevronRight, FileCode2, PanelLeft, PanelRight, Search, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { definitionLabels, nodeLabels } from '../bods/types.ts';
import type { ReactNode } from 'react';
import type { ClauseName, Definition, ExplorerModel, FlowNode, Step } from '../bods/types.ts';
import { makeDiagram } from '../layout.ts';
import { FlowCanvas } from './FlowCanvas.tsx';
import type { CanvasMemory } from './FlowCanvas.tsx';
import { ExtendedInspector } from './ExtendedInspector.tsx';
import type { ObjectDetail } from '../bods/inspection.ts';
import type { Annotation } from '../bods/transformXml.ts';
import { DefinitionInspector, Fields, NodeInspector, QueryInspector, StepInspector } from './Inspectors.tsx';
import { useMappings } from './MappingEditor.tsx';
import { JobVariables } from './JobVariables.tsx';
import type { JobVariable } from '../bods/jobVariables.ts';
import { ObjectExplorer } from './ObjectExplorer.tsx';
import type { Selection } from './ObjectExplorer.tsx';
import { ReferenceIndicator, useReference } from '../repository/presentation.tsx';
import type { WorkingProject } from '../catalog/hierarchy.ts';

interface Tab { id: string; from?: string; field?: number; revision?: number; clause?: ClauseName }
interface SearchHit { id: string; label: string; context: string; field?: number }

function items(model: ExplorerModel, annotations?: ReadonlyMap<string, readonly Annotation[]>) {
  const nodes = new Map<string, { node: FlowNode; flow: Definition }>();
  const steps = new Map<string, { step: Step; flow: Definition }>();
  const notes = new Map<string, { annotation: Annotation; flow: Definition }>();
  const hits: SearchHit[] = [];
  for (const definition of model.definitions) {
    hits.push({ id: definition.id, label: definition.label, context: definitionLabels[definition.kind] });
    for (const node of definition.nodes) {
      nodes.set(node.id, { node, flow: definition });
      hits.push({ id: node.id, label: node.label, context: definition.label });
      node.query?.fields.forEach(({ name }, field) => hits.push({ id: node.id, label: name, context: node.label, field }));
    }
    for (const { name } of definition.fields) hits.push({ id: definition.id, label: name, context: definition.label });
    for (const annotation of annotations?.get(definition.id) ?? []) {
      notes.set(annotation.id, { annotation, flow: definition });
      hits.push({ id: annotation.id, label: annotation.label, context: definition.label });
    }
    const blocks = [definition.steps];
    for (const block of blocks) for (const step of block) {
      steps.set(step.id, { step, flow: definition });
      if (step.kind === 'try' || step.kind === 'catch') blocks.push(step.steps);
      if (step.nested) blocks.push(step.nested);
      if ('label' in step) hits.push({ id: step.id, label: step.label, context: definition.label });
    }
  }
  return { nodes, steps, notes, hits };
}

function AnnotationInspector({ annotation }: { annotation: Annotation }) {
  return <div className="annotation-inspector">
    <p className="object-type">Annotation · Read-only</p>
    <h3>{annotation.label}</h3>
    {annotation.text.state === 'visible' ? <p className="annotation-text">{annotation.text.text}</p>
      : <p className="muted">{annotation.text.state === 'protected' ? 'Annotation text withheld.' : 'Annotation text unavailable.'}</p>}
  </div>;
}

function ResizeHandle({ side, width, resize }: { side: 'left' | 'right'; width: number; resize: (width: number) => void }) {
  const start = useRef<{ x: number; width: number } | null>(null);
  const direction = side === 'left' ? 1 : -1;
  return <div className="resize-handle" role="separator" aria-orientation="vertical" aria-valuemin={side === 'left' ? 220 : 240} aria-valuemax={side === 'left' ? 440 : 420}
    aria-valuenow={width} aria-label={`Resize ${side === 'left' ? 'object explorer' : 'inspector'}`} tabIndex={0}
    onPointerDown={(event) => {
      if (event.button !== 0) return;
      start.current = { x: event.clientX, width };
      event.currentTarget.setPointerCapture?.(event.pointerId);
    }}
    onPointerMove={(event) => { if (start.current) resize(start.current.width + direction * (event.clientX - start.current.x)); }}
    onPointerUp={() => { start.current = null; }} onPointerCancel={() => { start.current = null; }}
    onKeyDown={(event) => {
      if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft') return;
      event.preventDefault();
      resize(width + (event.key === 'ArrowRight' ? 1 : -1) * direction * 16);
    }} />;
}

function SearchBox({ hits, open }: { hits: SearchHit[]; open: (id: string, field?: number) => void }) {
  const [term, setTerm] = useState('');
  const search = term.trim().toLocaleLowerCase();
  const matches = search ? hits.filter(({ label }) => label.toLocaleLowerCase().includes(search)) : [];
  const jump = ({ id, field }: SearchHit) => { open(id, field); setTerm(''); };
  return <div className="search-box">
    <Search size={15} aria-hidden="true" />
    <input aria-label="Search objects and fields" placeholder="Search objects and fields" value={term}
      onChange={(event) => setTerm(event.target.value)} onKeyDown={(event) => {
        if (event.key === 'Escape') setTerm('');
        if (event.key === 'Enter' && matches[0]) jump(matches[0]);
      }} />
    {term && <button className="icon-button" aria-label="Clear search" onClick={() => setTerm('')}><X size={14} /></button>}
    {search && <div className="search-results" aria-label="Search results">
      {!matches.length && <p className="muted">No matching objects or fields.</p>}
      {matches.slice(0, 40).map((hit, index) => <button key={index} onClick={() => jump(hit)}><strong>{hit.label}</strong><small>{hit.context}</small></button>)}
      {matches.length > 40 && <p className="muted">Showing 40 of {matches.length} matches. Refine the search to narrow results.</p>}
    </div>}
  </div>;
}

interface WorkspacePanels {
  repositoryTree: ReactNode;
  referenceTabs: readonly { key: string; label: string; path: string }[];
  activeReference?: string;
  referenceContent?: ReactNode;
  referenceInspector?: ReactNode;
  activateReference: (key: string) => void;
  closeReference: (key: string) => void;
  activateWorking: () => void;
  problems: ReactNode;
  openFile: () => void;
  workingOpen: boolean;
  workingRevision: number;
  dirty: boolean;
  projects: readonly WorkingProject[];
}
export function Viewer({ filename, model, panels, details, annotations, variables }: {
  filename: string; model: ExplorerModel; panels: WorkspacePanels; details?: ReadonlyMap<string, ObjectDetail>;
  annotations?: ReadonlyMap<string, readonly Annotation[]>;
  variables?: ReadonlyMap<string, readonly JobVariable[]>;
}) {
  const session = useMappings();
  const request = useReference()?.focus;
  const lastRequest = useRef<number>(0);
  const index = useMemo(() => items(model, annotations), [model, annotations]);
  const first = model.definitions.find(({ kind }) => kind === 'job') ?? model.definitions.find(({ kind }) => kind === 'workflow')
    ?? model.definitions.find(({ kind }) => kind === 'dataflow') ?? model.definitions.find(({ kind }) => kind === 'datastore') ?? model.definitions[0];
  const [tabs, setTabs] = useState<Tab[]>(first ? [{ id: first.id }] : []);
  const [active, setActive] = useState(first?.id ?? 'file');
  const [focused, setFocused] = useState<string>();
  const [treeKey, setTreeKey] = useState(first?.id ?? 'file');
  const [workingRevision, setWorkingRevision] = useState(panels.workingRevision);
  const [variablesOpen, setVariablesOpen] = useState<string>();
  const canvases = useRef(new Map<string, CanvasMemory>());
  const selections = useRef(new Map<string, string>());
  const queryViews = useRef(new Map<string, { field: number; clause: 'Mapping' | ClauseName | 'Properties' }>());
  if (workingRevision !== panels.workingRevision) {
    setWorkingRevision(panels.workingRevision);
    setTabs(first ? [{ id: first.id }] : []);
    setActive(first?.id ?? 'file');
    setTreeKey(first?.id ?? 'file');
    setFocused(undefined);
    setVariablesOpen(undefined);
    canvases.current.clear();
    selections.current.clear();
    queryViews.current.clear();
  }
  const [leftOpen, setLeftOpen] = useState(true);
  const [rightOpen, setRightOpen] = useState(() => !window.matchMedia?.('(max-width: 1160px)').matches);
  const [leftWidth, setLeftWidth] = useState(300);
  const [rightWidth, setRightWidth] = useState(300);
  const openSequence = useRef(0);

  const describe = (id: string) => {
    const project = panels.projects.find(item => item.id === id);
    if (project) return { label: project.name, type: 'Project' };
    const definition = model.definitionsById.get(id);
    const found = index.nodes.get(id);
    const step = index.steps.get(id);
    const note = index.notes.get(id);
    if (definition) return { label: definition.label, type: definitionLabels[definition.kind] };
    if (found) return { label: found.node.label, type: details?.get(id)?.transform ?? nodeLabels[found.node.kind] };
    if (step) return { label: details?.get(id)?.title ?? step.step.kind, type: step.step.kind === 'script' ? 'Script' : 'Control step' };
    if (note) return { label: note.annotation.label, type: 'Annotation' };
    return { label: filename, type: 'XML export' };
  };

  function activate(id: string) {
    panels.activateWorking();
    setActive(id);
    setTreeKey(id);
    setFocused(selections.current.get(id));
  }

  function open(id: string, field?: number, parent?: string, clause?: ClauseName) {
    if (id === 'file') { activate(id); return; }
    const from = parent ?? index.nodes.get(id)?.flow.id ?? index.steps.get(id)?.flow.id ?? index.notes.get(id)?.flow.id
      ?? (active !== id && active !== 'file' ? active : undefined);
    const revision = field === undefined && !clause ? undefined : ++openSequence.current;
    if (revision !== undefined) queryViews.current.delete(id);
    setTabs((current) => {
      const existing = current.find((tab) => tab.id === id);
      if (existing && revision === undefined) return current;
      return existing
        ? current.map((tab) => tab.id === id ? { ...tab, field, revision, clause } : tab)
        : [...current, { id, from, field, revision, clause }];
    });
    activate(id);
  }

  useEffect(() => {
    if (!request || request.sequence === lastRequest.current) return;
    lastRequest.current = request.sequence;
    if (request.child && index.nodes.has(request.child)) open(request.child, request.field, request.definition, request.clause);
    else if (model.definitionsById.has(request.definition)) {
      open(request.definition);
      if (request.child && index.steps.has(request.child)) {
        setVariablesOpen(undefined);
        setFocused(request.child);
        setRightOpen(true);
      }
    }
  });

  function dismiss(id: string) {
    const position = tabs.findIndex((tab) => tab.id === id);
    const rest = tabs.filter((tab) => tab.id !== id);
    canvases.current.delete(id);
    selections.current.delete(id);
    queryViews.current.delete(id);
    setTabs(rest);
    if (active === id) activate(rest[Math.min(position, rest.length - 1)]?.id ?? 'file');
  }

  function selectTree(entry: Selection) {
    if (!entry.itemId && entry.canOpen && entry.definitionId) { openTree(entry); return; }
    if (entry.itemId && entry.definitionId) {
      setVariablesOpen(undefined);
      if (entry.definitionId !== active) open(entry.definitionId);
      else panels.activateWorking();
      selections.current.set(entry.definitionId, entry.itemId);
    }
    setTreeKey(entry.key);
    setFocused(entry.itemId ?? entry.definitionId);
    if (entry.definitionId) setRightOpen(true);
  }

  function openTree(entry: Selection) {
    if (entry.key === 'file') open('file');
    else if (entry.canOpen && entry.definitionId) open(entry.itemId ?? entry.definitionId);
  }

  const descriptor = describe(active);
  const definition = model.definitionsById.get(active);
  const project = panels.projects.find(item => item.id === active);
  const nodeView = index.nodes.get(active);
  const stepView = index.steps.get(active);
  const annotationView = index.notes.get(active);
  const currentTab = tabs.find((tab) => tab.id === active);
  const parent = currentTab?.from;
  const definitionGraph = definition?.kind === 'job' || definition?.kind === 'workflow' || definition?.kind === 'dataflow' ? definition : undefined;
  const declarations = variables?.get(active);
  const showingVariables = !!declarations && variablesOpen === active;
  const diagram = useMemo(() => definitionGraph && makeDiagram(definitionGraph, model.definitionsById, details), [definitionGraph, model.definitionsById, details]);
  if (diagram && !canvases.current.has(active)) canvases.current.set(active, {});
  const selectedNode = focused ? index.nodes.get(focused)?.node : nodeView?.node;
  const selectedStep = focused ? index.steps.get(focused)?.step : stepView?.step;
  const selectedNote = focused ? index.notes.get(focused) : undefined;
  const activeDetail = details?.get(active);
  const focusedDetail = focused ? details?.get(focused) : activeDetail;
  const selectedDefinition = focused ? model.definitionsById.get(focused) : definition;
  const diagnosticOwner = focused
    ? index.nodes.get(focused)?.flow.id ?? index.steps.get(focused)?.flow.id ?? selectedNote?.flow.id ?? selectedDefinition?.id
    : nodeView?.flow.id ?? definition?.id;
  const warnings = diagnosticOwner ? model.diagnostics.filter((item) => item.definitionId === diagnosticOwner &&
    (!selectedNode || !item.nodeId || item.nodeId === selectedNode.id)) : model.diagnostics;
  const viewingRef = !!panels.activeReference;

  return <>
    <div className="workspace-tools">
      <button className="icon-button" aria-label={leftOpen ? 'Hide Object Explorer' : 'Show Object Explorer'} title="Toggle object explorer" onClick={() => setLeftOpen(!leftOpen)}><PanelLeft size={17} /></button>
      <button className="file-link" onClick={() => open('file')}><FileCode2 size={15} />{filename}</button>
      {panels.workingOpen && <SearchBox hits={index.hits} open={open} />}
      <button className="icon-button inspector-toggle" aria-label={rightOpen ? 'Hide Inspector' : 'Show Inspector'} title="Toggle inspector" onClick={() => setRightOpen(!rightOpen)}><PanelRight size={17} /></button>
    </div>
    <div className="viewer-grid unified-grid" style={{ gridTemplateColumns: `${leftOpen ? `minmax(0, min(${leftWidth}px, 29vw)) 5px ` : ''}minmax(0, 1fr)${rightOpen ? ` 5px minmax(0, min(${rightWidth}px, 28vw))` : ''}` }}>
      {leftOpen && <>
        <aside className="explorer-panel" aria-labelledby="explorer-title">
          <h2 id="explorer-title" className="pane-heading">Object Explorer</h2>
          <details className="workspace-root" open>
            <summary>Working XML{panels.dirty ? ' · Unsaved' : ''}</summary>
            <div className="tree-scroll working-tree-scroll">{panels.workingOpen
              ? <ObjectExplorer filename={filename} projects={panels.projects} model={model} selectedKey={treeKey} onSelect={selectTree} onOpen={openTree} />
              : <button className="tool-button" onClick={panels.openFile}>Choose XML file</button>}</div>
          </details>
          <details className="workspace-root reference-root" open>
            <summary>Reference repository</summary>
            <div className="tree-scroll repository-tree-scroll">{panels.repositoryTree}</div>
          </details>
        </aside>
        <ResizeHandle side="left" width={leftWidth} resize={(width) => setLeftWidth(Math.min(440, Math.max(220, width)))} />
      </>}
      <main className="main-panel">
        <nav className="tabs" aria-label="Open objects">
          {panels.workingOpen && <button className="tab-file" aria-current={!viewingRef && active === 'file' ? 'page' : undefined} onClick={() => activate('file')} title={filename}><FileCode2 size={16} /><span className="visually-hidden">Working XML</span></button>}
          {tabs.map(({ id }) => <div className="object-tab" key={id} data-active={!viewingRef && id === active}>
            <button aria-current={!viewingRef && id === active ? 'page' : undefined} title={`Working XML / ${filename} / ${describe(id).label}`} onClick={() => activate(id)}>
              <small>XML</small>{describe(id).label}{(session?.changes.some(c => c.query === id) || session?.variableChanges.some(c => c.job === id)) && ' · modified'}</button>
            <button className="tab-close" aria-label={`Close tab ${describe(id).label}`} onClick={() => dismiss(id)}><X size={14} /></button>
          </div>)}
          {panels.referenceTabs.map(tab => <div className="object-tab" key={tab.key} data-active={tab.key === panels.activeReference}>
            <button aria-current={tab.key === panels.activeReference ? 'page' : undefined} title={`Reference / ${tab.path}`}
              onClick={() => panels.activateReference(tab.key)}><small>REF</small>{tab.label}</button>
            <button className="tab-close" aria-label={`Close reference tab ${tab.label}`} onClick={() => panels.closeReference(tab.key)}><X size={14} /></button>
          </div>)}
        </nav>
        {viewingRef && panels.referenceContent}
        <div className="working-object" key={panels.workingRevision} hidden={viewingRef}>
        {!panels.workingOpen ? <div className="pane-empty"><h2>Open a BODS XML export</h2>
          <p>Choose an XML export or open an object from the reference repository.</p>
          <button className="button primary" onClick={panels.openFile}>Choose XML file</button></div> : <>
        <header className="object-header">
          <nav className="breadcrumbs" aria-label="Breadcrumb">
            {parent && <button className="icon-button" aria-label="Back to parent object" onClick={() => open(parent)}><ArrowLeft size={15} /></button>}
            <button onClick={() => activate('file')}>{filename}</button>
            {parent && <><ChevronRight size={13} /><button onClick={() => open(parent)}>{describe(parent).label}</button></>}
            {active !== 'file' && <><ChevronRight size={13} /><span>{descriptor.type}</span></>}
          </nav>
          <div className="object-heading"><h2>{descriptor.label}</h2>
            <ReferenceIndicator id={active} />
            {definitionGraph?.kind === 'dataflow' && <span>{definitionGraph.nodes.length} nodes · {definitionGraph.edges.length} edges</span>}
            {nodeView?.node.query && <span>{nodeView.node.query.fields.length} output fields</span>}
          </div>
        </header>
        {declarations && <div className="clause-tabs" aria-label="Job view">
          <button aria-pressed={!showingVariables} onClick={() => setVariablesOpen(undefined)}>Control Flow</button>
          <button aria-pressed={showingVariables} onClick={() => setVariablesOpen(active)}>Variables &amp; Parameters ({declarations.length})</button>
        </div>}
        {showingVariables && <JobVariables key={active} job={active} variables={declarations} />}
        {diagram && !showingVariables && <FlowCanvas key={active} diagram={diagram} memory={canvases.current.get(active)} selectedId={focused} annotations={annotations?.get(active)}
          select={(id) => { selections.current.set(active, id); setFocused(id); setRightOpen(true); }}
          open={(id) => open(id, undefined, active)} />}
        {nodeView?.node.query && <QueryInspector key={`${active}/${currentTab?.revision ?? 0}`} node={nodeView.node}
          flow={nodeView.flow} definitions={model.definitionsById}
          initialField={queryViews.current.get(active)?.field ?? currentTab?.field}
          initialClause={queryViews.current.get(active)?.clause ?? currentTab?.clause}
          onView={(field, clause) => queryViews.current.set(active, { field, clause })} open={(id) => open(id)} />}
        {nodeView && !nodeView.node.query && <div className="detail-content detail-scroll">
          {!activeDetail?.sql && !activeDetail?.caseDetail && <NodeInspector node={nodeView.node} definitions={model.definitionsById} open={(id) => open(id)} transform={activeDetail?.transform} />}
          {activeDetail && <ExtendedInspector data={activeDetail} allDetails={details} node={nodeView.node} flow={nodeView.flow} definitions={model.definitionsById} open={open} />}
        </div>}
        {stepView && <div className="detail-content detail-scroll">
          {!activeDetail?.script && <StepInspector step={stepView.step} open={open} extended={!!activeDetail} />}
          {activeDetail && <ExtendedInspector data={activeDetail} definitions={model.definitionsById} open={open} />}
        </div>}
        {annotationView && <div className="detail-content detail-scroll"><AnnotationInspector annotation={annotationView.annotation} /></div>}
        {project && <div className="detail-content detail-scroll"><h3>Member Jobs ({project.members.length})</h3>
          <ul className="definition-list">{project.members.map((member, i) => <li key={i}>{member.id
            ? <button className="inline-link" onClick={() => open(member.id!)}>{member.name}</button>
            : <span>{member.name}</span>}<small>{member.id ? 'Local definition' : member.ambiguous ? 'Ambiguous' : 'Reference only'}</small></li>)}</ul>
        </div>}
        {definition && !definitionGraph && !project && <div className="detail-scroll">
          {activeDetail?.script ? <div className="detail-content"><ExtendedInspector data={activeDetail} definitions={model.definitionsById} open={open} /></div>
            : <><DefinitionInspector definition={definition} definitions={model.definitionsById} open={(id) => open(id)} />
              {activeDetail && <div className="detail-content"><ExtendedInspector data={activeDetail} definitions={model.definitionsById} open={open} /></div>}</>}
        </div>}
        {active === 'file' && <div className="detail-content detail-scroll">
          <p className="muted">Repository {model.repositoryVersion ?? 'unknown'} · Product {model.productVersion ?? 'unknown'}</p>
          <h3>Export contents</h3>
          {!model.definitions.length && <p>No object definitions in this export.</p>}
          <ul className="definition-list">{model.definitions.map((entry) => <li key={entry.id}><button className="inline-link" onClick={() => open(entry.id)}>
            {entry.label}</button><small>{definitionLabels[entry.kind]}</small></li>)}</ul>
        </div>}
        </>}
        </div>
        {panels.problems}
      </main>
      {rightOpen && <>
        <ResizeHandle side="right" width={rightWidth} resize={(width) => setRightWidth(Math.min(420, Math.max(240, width)))} />
        <aside className="inspector-panel" aria-label="Object Inspector">
          <h2 className="pane-heading">Inspector</h2>
          {viewingRef && <div className="inspector-scroll">{panels.referenceInspector}</div>}
          <div className="inspector-scroll" hidden={viewingRef}>
            {selectedNote && <AnnotationInspector annotation={selectedNote.annotation} />}
            {selectedNode && !focusedDetail?.sql && !focusedDetail?.caseDetail && <NodeInspector node={selectedNode} definitions={model.definitionsById} open={(id) => open(id)} transform={focusedDetail?.transform} />}
            {selectedStep && <StepInspector step={selectedStep} open={(id) => open(id)} extended={!!focusedDetail} />}
            {focusedDetail && (selectedStep || selectedNode) && <>
              {focused && <button className="inline-link" onClick={() => open(focused)}>Open details</button>}
              <ExtendedInspector data={focusedDetail} allDetails={details} node={selectedNode} flow={focused ? index.nodes.get(focused)?.flow : nodeView?.flow}
                definitions={model.definitionsById} open={open} />
            </>}
            {selectedDefinition && <><p className="object-type">{definitionLabels[selectedDefinition.kind]}</p><h3 className="inspector-title">{selectedDefinition.label}</h3>
              {selectedDefinition.id !== active && <button className="inline-link" onClick={() => open(selectedDefinition.id)}>Open object</button>}
              {(selectedDefinition.kind === 'job' || selectedDefinition.kind === 'workflow') && <>
                <h4>Declared variables</h4>{selectedDefinition.fields.length
                  ? <Fields fields={selectedDefinition.fields} /> : <p className="muted">No variable declarations in this export.</p>}
              </>}
              {focused && selectedDefinition.id !== active && ['datastore', 'table', 'fileFormat', 'scriptFunction', 'unknown'].includes(selectedDefinition.kind)
                && <DefinitionInspector definition={selectedDefinition} definitions={model.definitionsById} open={(id) => open(id)} />}
            </>}
            {!selectedNode && !selectedStep && !selectedNote && !annotationView && !selectedDefinition && <p className="muted">Select an object to inspect it.</p>}
            {warnings.length > 0 && <details className="warning-list" open>
              <summary><AlertTriangle size={15} /> Warnings ({warnings.length})</summary>
              <ul>{warnings.map(({ code, message, definitionId, nodeId }, indexInList) =>
                <li key={indexInList}><small>{code}</small>{!diagnosticOwner && (nodeId || definitionId) && <strong>{describe(nodeId ?? definitionId!).label}</strong>}{message}</li>)}</ul>
            </details>}
          </div>
        </aside>
      </>}
    </div>
    <footer className="status-bar"><span title={session?.editor?.fileIssue}>Offline · {session?.editor?.previewOnly ? 'Preview only' : session?.active ? 'Experimental XML editor'
      : session?.editor?.fileIssue ? 'Read-only' : 'View mode'}</span><span>{descriptor.label}</span>
      <button onClick={() => setRightOpen(true)}>{warnings.length ? `${warnings.length} viewer warnings` : 'No viewer warnings'}</button>
    </footer>
  </>;
}
