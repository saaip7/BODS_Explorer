import { definitionLabels, nodeLabels } from './bods/types.ts';
import type { Definition, Port, Step } from './bods/types.ts';
import type { Annotation, CaseDetail } from './bods/transformXml.ts';

export interface Point { x: number; y: number }
export interface GraphItem {
  id: string;
  label: string;
  type: string;
  tone: string;
  openId?: string;
  ports?: readonly Port[];
}
export interface Connector {
  id: string;
  source: string;
  target: string;
  branch?: 'Try' | 'Catch' | 'Member';
  outputId?: string;
  label?: string;
}
export interface Diagram {
  nodes: GraphItem[];
  edges: Connector[];
  vertical: boolean;
}

export const nodeSize = { width: 208, height: 64 };
export const portHeight = 22;
export const annotationSize = { width: 238, height: 106 };

export function graphNodeSize(item: GraphItem) {
  return { width: nodeSize.width, height: nodeSize.height + (item.ports?.length ?? 0) * portHeight };
}

export function makeDiagram(definition: Definition, definitions: ReadonlyMap<string, Definition>,
  inspection?: ReadonlyMap<string, { transform?: string; caseDetail?: CaseDetail }>): Diagram {
  if (definition.kind === 'dataflow') {
    const casePorts = new Map<string, string>();
    const nodes = definition.nodes.map(node => {
      const detail = inspection?.get(node.id);
      const ports = detail?.caseDetail?.branches.length ? node.outputs : undefined;
      for (const port of ports ?? []) casePorts.set(port.id, port.label);
      return { id: node.id, label: node.label, type: detail?.transform ?? nodeLabels[node.kind],
        tone: ports ? 'case' : detail?.transform === 'SQL' ? 'source' : node.kind, openId: node.id, ports };
    });
    return { nodes, edges: definition.edges.map(edge => ({ ...edge, label: casePorts.get(edge.outputId) })), vertical: false };
  }

  const nodes: GraphItem[] = [];
  const edges: Connector[] = [];
  const blocks: { steps: readonly Step[]; from?: string; kind?: Connector['branch']; separate?: boolean }[] = [{ steps: definition.steps }];
  const link = (source: string, target: string, branch?: Connector['branch']) =>
    edges.push({ id: `${source}:${target}`, source, target, branch });
  for (const block of blocks) {
    const first = block.steps[0];
    if (block.from && block.separate) for (const step of block.steps) {
      if (step.kind !== 'catch') link(block.from, step.id, 'Member');
    }
    else if (block.from && first && (first.kind !== 'unknown' || first.structure)) link(block.from, first.id, block.kind);
    let previous: Step | undefined;
    for (const step of block.steps) {
      if (step.kind === 'catch') {
        nodes.push({ id: step.id, label: 'Catch', type: 'Error branch', tone: 'catch', openId: inspection?.has(step.id) ? step.id : undefined });
        if (step.tryId) link(step.tryId, step.id, 'Catch');
        blocks.push({ steps: step.steps, from: step.id });
        continue;
      }
      if (!block.separate && previous?.block && previous.block === step.block && previous.kind !== 'unknown' && step.kind !== 'unknown') {
        link(previous.id, step.id);
      }
      previous = step;
      if (step.structure && 'label' in step) {
        nodes.push({ id: step.id, label: step.label, tone: 'try', openId: step.id,
          type: step.structure === 'parallel' ? 'Parallel block' : step.structure === 'conditional' ? 'Conditional block' : 'Branch' });
        blocks.push({ steps: step.nested ?? [], from: step.id, kind: 'Member', separate: step.structure !== 'branch' });
      } else if (step.kind === 'try') {
        nodes.push({ id: step.id, label: 'Try', type: 'Protected block', tone: 'try', openId: inspection?.has(step.id) ? step.id : undefined });
        blocks.push({ steps: step.steps, from: step.id, kind: 'Try' });
      } else if (step.kind === 'call') {
        const outcome = step.outcome;
        const target = outcome.status === 'resolved' ? definitions.get(outcome.targetId) : undefined;
        const kind = outcome.status === 'unsupported' ? 'Call' : definitionLabels[outcome.targetKind];
        nodes.push({ id: step.id, label: target?.label ?? step.label,
          type: target ? `${kind} call` : `${kind} · ${outcome.status}`, tone: target?.kind ?? 'unknown',
          openId: target?.id ?? (inspection?.has(step.id) ? step.id : undefined) });
      } else if ('label' in step) {
        nodes.push({ id: step.id, label: step.label, type: step.kind === 'script' ? 'Script' : 'Unsupported step', tone: step.kind,
          openId: inspection?.has(step.id) ? step.id : undefined });
      }
    }
  }
  return { nodes, edges, vertical: true };
}

export function layoutDiagram(diagram: Diagram): { positions: Map<string, Point>; hasCycle: boolean } {
  const ranks = new Map(diagram.nodes.map((node) => [node.id, 0]));
  const degree = new Map(diagram.nodes.map((node) => [node.id, 0]));
  const outgoing = new Map<string, string[]>();
  for (const edge of diagram.edges) {
    degree.set(edge.target, (degree.get(edge.target) ?? 0) + 1);
    const targets = outgoing.get(edge.source) ?? [];
    targets.push(edge.target);
    outgoing.set(edge.source, targets);
  }
  const queue = diagram.nodes.filter(({ id }) => degree.get(id) === 0).map(({ id }) => id);
  for (const id of queue) {
    for (const target of outgoing.get(id) ?? []) {
      ranks.set(target, Math.max(ranks.get(target) ?? 0, (ranks.get(id) ?? 0) + 1));
      const remaining = (degree.get(target) ?? 0) - 1;
      degree.set(target, remaining);
      if (remaining === 0) queue.push(target);
    }
  }
  const hasCycle = queue.length < diagram.nodes.length;
  let fallbackRank = 0;
  for (const id of queue) fallbackRank = Math.max(fallbackRank, (ranks.get(id) ?? 0) + 1);
  const lanes = new Map<number, string[]>();
  for (const { id } of diagram.nodes) {
    const rank = degree.get(id) ? fallbackRank : ranks.get(id) ?? 0;
    const lane = lanes.get(rank) ?? [];
    lane.push(id);
    lanes.set(rank, lane);
  }
  let maxLane = 0;
  for (const lane of lanes.values()) maxLane = Math.max(maxLane, lane.length);
  const items = new Map(diagram.nodes.map(item => [item.id, item]));
  const heights = new Map([...lanes].map(([rank, lane]) => [rank, lane.reduce((height, id) => height + graphNodeSize(items.get(id)!).height + 42, -42)]));
  let maxHeight = 0;
  for (const height of heights.values()) maxHeight = Math.max(maxHeight, height);
  const positions = new Map<string, Point>();
  for (const [rank, lane] of lanes) {
    let y = (maxHeight - heights.get(rank)!) / 2;
    for (const [offset, id] of lane.entries()) {
      const index = offset + (maxLane - lane.length) / 2;
      const point = diagram.vertical
        ? { x: index * (nodeSize.width + 50), y: rank * (nodeSize.height + 68) }
        : { x: rank * (nodeSize.width + 104), y };
      positions.set(id, point);
      y += graphNodeSize(items.get(id)!).height + 42;
    }
  }
  return { positions, hasCycle };
}

export function layoutAnnotations(notes: readonly Annotation[], diagram: Diagram, positions: ReadonlyMap<string, Point>) {
  let startX = 0;
  let bottom = -32;
  for (const item of diagram.nodes) {
    const point = positions.get(item.id);
    if (!point) continue;
    startX = Math.min(startX, point.x);
    bottom = Math.max(bottom, point.y + graphNodeSize(item).height);
  }
  for (const note of notes) if (note.position) bottom = Math.max(bottom, note.position.y + annotationSize.height);
  let unpositioned = 0;
  return new Map(notes.map(note => {
    if (note.position) return [note.id, note.position];
    const index = unpositioned++;
    return [note.id, { x: startX + (index % 3) * (annotationSize.width + 24), y: bottom + 32 + Math.floor(index / 3) * (annotationSize.height + 20) }];
  }));
}
