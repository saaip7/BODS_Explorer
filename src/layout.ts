import { definitionLabels, nodeLabels } from './bods/types.ts';
import type { Definition, Step } from './bods/types.ts';

export interface Point { x: number; y: number }
export interface GraphItem {
  id: string;
  label: string;
  type: string;
  tone: string;
  openId?: string;
}
export interface Connector {
  id: string;
  source: string;
  target: string;
  branch?: 'Try' | 'Catch' | 'Member';
}
export interface Diagram {
  nodes: GraphItem[];
  edges: Connector[];
  vertical: boolean;
}

export const nodeSize = { width: 208, height: 64 };

export function makeDiagram(definition: Definition, definitions: ReadonlyMap<string, Definition>,
  inspection?: ReadonlyMap<string, { transform?: string }>): Diagram {
  if (definition.kind === 'dataflow') return {
    nodes: definition.nodes.map((node) => ({
      id: node.id, label: node.label, type: inspection?.get(node.id)?.transform ?? nodeLabels[node.kind], tone: node.kind, openId: node.id,
    })),
    edges: [...definition.edges],
    vertical: false,
  };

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
  const positions = new Map<string, Point>();
  for (const [rank, lane] of lanes) {
    for (const [offset, id] of lane.entries()) {
      const index = offset + (maxLane - lane.length) / 2;
      const point = diagram.vertical
        ? { x: index * (nodeSize.width + 50), y: rank * (nodeSize.height + 68) }
        : { x: rank * (nodeSize.width + 104), y: index * (nodeSize.height + 42) };
      positions.set(id, point);
    }
  }
  return { positions, hasCycle };
}
