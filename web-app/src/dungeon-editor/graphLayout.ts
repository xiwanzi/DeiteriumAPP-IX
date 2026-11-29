export interface LayoutNode { id: string; kind?: string; width?: number; height?: number }
export interface PositionedNode extends LayoutNode { x: number; y: number }
export const nodeWidth = (node: LayoutNode) => node.kind === 'boundary' || node.id === '$start' || node.id === '$end' ? 146 : 236;
const dimension = (value: number | undefined, fallback: number) => Number.isFinite(value) && value! > 0 ? value! : fallback;
const width = (node: LayoutNode) => dimension(node.width, nodeWidth(node));
const height = (node: LayoutNode) => dimension(node.height, node.kind === 'boundary' || node.id.startsWith('$') ? 46 : 170);

/** Places measured cards in dependency columns; this never changes execution relationships. */
export function arrangeGraph(nodes: LayoutNode[], edges: { from: string; to: string }[]) {
  if (!nodes.length) return {};
  const ids = new Set(nodes.map(node => node.id));
  const outgoing = new Map(nodes.map(node => [node.id, new Set<string>()]));
  const indegree = new Map(nodes.map(node => [node.id, 0]));
  for (const edge of edges) {
    if (!ids.has(edge.from) || !ids.has(edge.to) || edge.from === edge.to || outgoing.get(edge.from)!.has(edge.to)) continue;
    outgoing.get(edge.from)!.add(edge.to);
    indegree.set(edge.to, indegree.get(edge.to)! + 1);
  }
  const depth = new Map<string, number>();
  const queue = nodes.filter(node => !indegree.get(node.id)).map(node => node.id);
  for (const id of queue) depth.set(id, id === '$start' ? 0 : 1);
  for (let i = 0; i < queue.length; i++) {
    const from = queue[i];
    for (const to of outgoing.get(from)!) {
      depth.set(to, Math.max(depth.get(to) || 0, (depth.get(from) || 0) + 1));
      indegree.set(to, indegree.get(to)! - 1);
      if (!indegree.get(to)) queue.push(to);
    }
  }
  depth.set('$start', 0);
  depth.set('$end', Math.max(1, ...nodes.filter(node => node.id !== '$end').map(node => depth.get(node.id) || 1)) + 1);
  const columns = new Map<number, LayoutNode[]>();
  for (const node of nodes) {
    const column = depth.get(node.id) ?? 1;
    columns.set(column, [...columns.get(column) || [], node]);
  }
  const gapX = 96, gapY = 54;
  const columnHeight = (column: LayoutNode[]) => column.reduce((total, node) => total + height(node), 0) + (column.length - 1) * gapY;
  const totalHeight = Math.max(...[...columns.values()].map(columnHeight));
  const positions: Record<string, { x: number; y: number }> = {};
  let x = 40;
  for (const [, column] of [...columns].sort(([a], [b]) => a - b)) {
    let y = 80 + (totalHeight - columnHeight(column)) / 2;
    for (const node of column) {
      positions[node.id] = { x: Math.round(x), y: Math.round(y) };
      y += height(node) + gapY;
    }
    x += Math.max(...column.map(width)) + gapX;
  }
  return positions;
}

export function countGraphOverlaps(nodes: PositionedNode[]): number {
  let result = 0;
  for (let i = 0; i < nodes.length; i++) for (let j = i + 1; j < nodes.length; j++) {
    const a = nodes[i], b = nodes[j];
    if (a.x < b.x + width(b) && a.x + width(a) > b.x && a.y < b.y + height(b) && a.y + height(a) > b.y) result++;
  }
  return result;
}
