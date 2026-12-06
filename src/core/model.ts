/** Call-graph model for Jakarta EE layers (XHTML → Bean → Service → DAO → Table). */

export type Layer = 'XHTML' | 'BEAN' | 'SERVICE' | 'DAO' | 'TABLE';
export type Crud = 'C' | 'R' | 'U' | 'D';

export const LAYERS: Layer[] = ['XHTML', 'BEAN', 'SERVICE', 'DAO', 'TABLE'];

export interface NodeId {
  layer: Layer;
  key: string;
}

export interface Location {
  file: string | null;
  line: number;
}

export interface GraphNode {
  id: NodeId;
  col1: string;
  col2: string;
  col3: string;
  location: Location | null;
  /** Full assembled SQL (MyBatis / annotation), when available. */
  sql?: string;
}

export interface Edge {
  from: NodeId;
  to: NodeId;
}

export function nodeIdKey(id: NodeId): string {
  return `${id.layer}\0${id.key}`;
}

export function nodeIdsEqual(a: NodeId, b: NodeId): boolean {
  return a.layer === b.layer && a.key === b.key;
}

export function location(file: string | null, line: number): Location {
  return { file, line: Math.max(1, line) };
}

export function graphNode(
  id: NodeId,
  col1: string | null | undefined,
  col2: string | null | undefined,
  col3: string | null | undefined,
  loc: Location | null,
  sql?: string | null,
): GraphNode {
  const node: GraphNode = {
    id,
    col1: col1 ?? '',
    col2: col2 ?? '',
    col3: col3 ?? '',
    location: loc,
  };
  if (sql != null && sql.trim() !== '') {
    node.sql = sql;
  }
  return node;
}

export function xhtmlId(fileName: string, bean: string, method: string, button: string | null | undefined): NodeId {
  return { layer: 'XHTML', key: `${fileName}|${bean}.${method}|${button ?? ''}` };
}

export function beanId(typeOrNamed: string, method: string): NodeId {
  return { layer: 'BEAN', key: `${typeOrNamed}.${method}` };
}

export function serviceId(type: string, method: string): NodeId {
  return { layer: 'SERVICE', key: `${type}.${method}` };
}

export function daoId(type: string, method: string): NodeId {
  return { layer: 'DAO', key: `${type}.${method}` };
}

export function tableId(table: string, crud: Crud): NodeId {
  return { layer: 'TABLE', key: `${table}|${crud}` };
}

function preferSql(
  previous: string | undefined,
  next: string | undefined,
): string | undefined {
  if (next && next.trim() !== '') {
    if (!previous || previous.trim() === '' || next.length >= previous.length) {
      return next;
    }
  }
  return previous && previous.trim() !== '' ? previous : next;
}

function preferMethodLabel(previous: string, next: string): string {
  if (!previous || previous.trim() === '') {
    return next ?? '';
  }
  if (!next || next.trim() === '') {
    return previous;
  }
  if (next.startsWith(`${previous}(`) || next.startsWith(`${previous} :`)) {
    return next;
  }
  if (previous.startsWith(`${next}(`) || previous.startsWith(`${next} :`)) {
    return previous;
  }
  return previous;
}

export class JakartaModel {
  private readonly nodes = new Map<string, GraphNode>();
  private readonly edgeList: Edge[] = [];
  private readonly aliases = new Map<string, NodeId>();

  put(node: GraphNode | null | undefined): void {
    if (!node) {
      return;
    }
    const key = nodeIdKey(node.id);
    const previous = this.nodes.get(key);
    if (!previous) {
      this.nodes.set(key, node);
      return;
    }
    const col2 = preferMethodLabel(previous.col2, node.col2);
    const col3 = previous.col3.trim() !== '' ? previous.col3 : node.col3;
    const sql = preferSql(previous.sql, node.sql);
    const loc =
      previous.location != null && previous.location.file != null
        ? previous.location
        : node.location;
    if (
      (previous.col3.trim() === '' && node.col3.trim() !== '') ||
      previous.location == null ||
      previous.location.file == null ||
      col2 !== previous.col2 ||
      (sql && sql !== previous.sql)
    ) {
      this.nodes.set(
        key,
        graphNode(node.id, previous.col1, col2, col3, loc ?? node.location, sql),
      );
      return;
    }
    if (node.col3.trim() !== '' && previous.col3.trim() === '') {
      this.nodes.set(
        key,
        graphNode(previous.id, previous.col1, col2, node.col3, loc, sql),
      );
    }
  }

  putForce(node: GraphNode | null | undefined): void {
    if (!node) {
      return;
    }
    const key = nodeIdKey(node.id);
    const previous = this.nodes.get(key);
    if (!previous) {
      this.nodes.set(key, node);
      return;
    }
    const col3 = node.col3.trim() !== '' ? node.col3 : previous.col3;
    const sql = preferSql(node.sql, previous.sql);
    this.nodes.set(
      key,
      graphNode(node.id, node.col1, node.col2, col3, node.location, sql),
    );
  }

  alias(from: NodeId | null | undefined, to: NodeId | null | undefined): void {
    if (!from || !to || nodeIdsEqual(from, to)) {
      return;
    }
    this.aliases.set(nodeIdKey(from), to);
  }

  link(from: NodeId | null | undefined, to: NodeId | null | undefined): void {
    if (!from || !to || nodeIdsEqual(from, to)) {
      return;
    }
    this.edgeList.push({ from, to });
  }

  resolve(id: NodeId | null | undefined): NodeId | null {
    if (!id) {
      return null;
    }
    let cur = id;
    const seen = new Set<string>();
    while (this.aliases.has(nodeIdKey(cur)) && seen.add(nodeIdKey(cur))) {
      cur = this.aliases.get(nodeIdKey(cur))!;
    }
    return cur;
  }

  get(id: NodeId | null | undefined): GraphNode | null {
    const resolved = this.resolve(id);
    return resolved ? this.nodes.get(nodeIdKey(resolved)) ?? null : null;
  }

  allNodes(): GraphNode[] {
    return [...this.nodes.values()];
  }

  edges(): Edge[] {
    return [...this.edgeList];
  }

  nodesInFile(file: string | null | undefined): GraphNode[] {
    if (!file) {
      return [];
    }
    const abs = normalizePath(file);
    const out: GraphNode[] = [];
    for (const node of this.nodes.values()) {
      if (
        node.location?.file != null &&
        normalizePath(node.location.file) === abs
      ) {
        out.push(node);
      }
    }
    return out;
  }

  related(seeds: Iterable<NodeId> | null | undefined): Set<string> {
    const related = new Set<string>();
    if (!seeds) {
      return related;
    }
    const dirs = this.directedEdges();
    const start = this.seedList(seeds, related);
    walk(start, dirs.outgoing, related);
    walk(start, dirs.incoming, related);
    return related;
  }

  callees(seeds: Iterable<NodeId> | null | undefined): Set<string> {
    const related = new Set<string>();
    if (!seeds) {
      return related;
    }
    const dirs = this.directedEdges();
    const start = this.seedList(seeds, related);
    walk(start, dirs.outgoing, related);
    return related;
  }

  callers(seeds: Iterable<NodeId> | null | undefined): Set<string> {
    const related = new Set<string>();
    if (!seeds) {
      return related;
    }
    const dirs = this.directedEdges();
    const start = this.seedList(seeds, related);
    walk(start, dirs.incoming, related);
    return related;
  }

  byLayer(filter: Iterable<string> | null | undefined): Map<Layer, GraphNode[]> {
    const map = new Map<Layer, GraphNode[]>();
    for (const layer of LAYERS) {
      map.set(layer, []);
    }
    const allow = filter == null ? null : new Set(filter);
    for (const node of this.nodes.values()) {
      if (allow != null && !allow.has(nodeIdKey(node.id))) {
        continue;
      }
      map.get(node.id.layer)!.push(node);
    }
    return map;
  }

  private seedList(seeds: Iterable<NodeId>, related: Set<string>): NodeId[] {
    const start: NodeId[] = [];
    for (const seed of seeds) {
      const r = this.resolve(seed);
      if (r && related.add(nodeIdKey(r))) {
        start.push(r);
      }
    }
    return start;
  }

  private directedEdges(): {
    outgoing: Map<string, Set<string>>;
    incoming: Map<string, Set<string>>;
  } {
    const outgoing = new Map<string, Set<string>>();
    const incoming = new Map<string, Set<string>>();
    for (const edge of this.edgeList) {
      const from = this.resolve(edge.from);
      const to = this.resolve(edge.to);
      if (!from || !to || nodeIdsEqual(from, to)) {
        continue;
      }
      const fk = nodeIdKey(from);
      const tk = nodeIdKey(to);
      if (!outgoing.has(fk)) {
        outgoing.set(fk, new Set());
      }
      outgoing.get(fk)!.add(tk);
      if (!incoming.has(tk)) {
        incoming.set(tk, new Set());
      }
      incoming.get(tk)!.add(fk);
    }
    return { outgoing, incoming };
  }
}

function walk(
  seeds: NodeId[],
  adj: Map<string, Set<string>>,
  related: Set<string>,
): void {
  const queue = [...seeds];
  for (let i = 0; i < queue.length; i++) {
    const neighbors = adj.get(nodeIdKey(queue[i])) ?? new Set();
    for (const n of neighbors) {
      if (related.add(n)) {
        const [layer, key] = n.split('\0') as [Layer, string];
        queue.push({ layer, key });
      }
    }
  }
}

export function normalizePath(file: string): string {
  return file.replace(/\\/g, '/').replace(/\/+$/, '');
}

export function layerOrdinal(layer: Layer): number {
  return LAYERS.indexOf(layer);
}
