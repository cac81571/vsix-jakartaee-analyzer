import { parseJava, type Kind } from './javaCallParser';
import {
  LAYERS,
  layerOrdinal,
  nodeIdKey,
  normalizePath,
  type GraphNode,
  type JakartaModel,
  type Layer,
} from './model';

export interface TraceView {
  layers: Map<Layer, GraphNode[]>;
  scope: Set<string>;
  status: string;
  anchorLayer: Layer | null;
}

export function forFile(
  model: JakartaModel | null | undefined,
  file: string | null | undefined,
  fileText?: string | null,
): TraceView {
  if (!model) {
    return empty('No model');
  }
  if (!file) {
    return empty('Open a file');
  }
  const seeds = [...model.nodesInFile(file)];
  const name = fileNameOf(file);
  const stem = stripExt(name);
  const serviceStem = stem.endsWith('Impl') ? stem.substring(0, stem.length - 4) : stem;
  for (const node of model.allNodes()) {
    if (seeds.includes(node)) {
      continue;
    }
    const key = node.id.key;
    if (
      stem.toLowerCase() === node.col1.toLowerCase() ||
      serviceStem.toLowerCase() === node.col1.toLowerCase() ||
      name.toLowerCase() === node.col1.toLowerCase() ||
      key.startsWith(`${stem}.`) ||
      key.startsWith(`${serviceStem}.`) ||
      key.startsWith(`${name}|`)
    ) {
      seeds.push(node);
    }
  }
  const anchor = detectAnchorLayer(file, seeds, fileText);
  if (seeds.length === 0) {
    return empty('No Jakarta EE symbols for this file', anchor);
  }
  const seedIds = seeds.map((s) => s.id);
  const scope = model.related(seedIds);
  const layers = dedupeLayers(model.byLayer(scope));
  const total = countRows(layers);
  return { layers, scope, status: `${total} related symbol(s)`, anchorLayer: anchor };
}

/**
 * Filters relative to the analysis anchor layer.
 * Unfiltered layers keep `current` rows. Filtered layers are recomputed from `analysis`.
 */
export function filterWithin(
  model: JakartaModel | null | undefined,
  analysis: TraceView | null | undefined,
  current: TraceView | null | undefined,
  focus: GraphNode | null | undefined,
): TraceView {
  if (!current) {
    return empty('No model');
  }
  if (!focus || !model) {
    return current;
  }
  const pool = analysis ?? current;
  const anchor =
    pool.anchorLayer ?? current.anchorLayer ?? focus.id.layer;
  const analysisIds = new Set(pool.scope);
  const downstream = model.callees([focus.id]);
  for (const id of [...downstream]) {
    if (!analysisIds.has(id)) {
      downstream.delete(id);
    }
  }
  const upstream = model.callers([focus.id]);
  for (const id of [...upstream]) {
    if (!analysisIds.has(id)) {
      upstream.delete(id);
    }
  }

  const focusDepth = layerOrdinal(focus.id.layer);
  const anchorDepth = layerOrdinal(anchor);
  const filterDown = focusDepth >= anchorDepth;
  const filterUp = focusDepth <= anchorDepth;

  const raw = new Map<Layer, GraphNode[]>();
  const scope = new Set<string>();
  for (const layer of LAYERS) {
    const depth = layerOrdinal(layer);
    let rows: GraphNode[];
    if (filterDown && depth > focusDepth) {
      rows = keepMatching(pool.layers.get(layer) ?? [], downstream);
    } else if (filterUp && depth < focusDepth) {
      rows = keepMatching(pool.layers.get(layer) ?? [], upstream);
    } else {
      rows = [...(current.layers.get(layer) ?? [])];
    }
    raw.set(layer, rows);
    for (const node of rows) {
      scope.add(nodeIdKey(node.id));
    }
  }
  const layers = dedupeLayers(raw);
  return {
    layers,
    scope,
    status: `Filtered by ${focus.col1}.${focus.col2}`,
    anchorLayer: anchor,
  };
}

export function filterWithinBase(
  model: JakartaModel,
  base: TraceView,
  focus: GraphNode,
): TraceView {
  return filterWithin(model, base, base, focus);
}

function keepMatching(baseRows: GraphNode[], allow: Set<string>): GraphNode[] {
  return baseRows.filter((node) => allow.has(nodeIdKey(node.id)));
}

export function detectAnchorLayer(
  file: string | null | undefined,
  seeds: GraphNode[],
  fileText?: string | null,
): Layer {
  if (file) {
    const name = fileNameOf(file);
    const lower = name.toLowerCase();
    if (lower.endsWith('.xhtml')) {
      return 'XHTML';
    }
    if (lower.endsWith('mapper.xml') || lower.endsWith('dao.xml')) {
      return 'DAO';
    }
    if (lower.endsWith('.java')) {
      try {
        const text = fileText ?? '';
        if (text) {
          const info = parseJava(file, text);
          if (info) {
            const fromKind = layerOf(info.kind);
            if (fromKind != null) {
              return fromKind;
            }
          }
        }
      } catch {
        // fall through
      }
    }
  }
  return majorityLayer(seeds);
}

function layerOf(kind: Kind): Layer | null {
  switch (kind) {
    case 'BEAN':
      return 'BEAN';
    case 'SERVICE':
    case 'SERVICE_IMPL':
      return 'SERVICE';
    case 'DAO':
      return 'DAO';
    default:
      return null;
  }
}

function majorityLayer(seeds: GraphNode[]): Layer {
  if (!seeds || seeds.length === 0) {
    return 'SERVICE';
  }
  const counts = new Map<Layer, number>();
  for (const seed of seeds) {
    counts.set(seed.id.layer, (counts.get(seed.id.layer) ?? 0) + 1);
  }
  let best: Layer = 'SERVICE';
  let bestCount = -1;
  for (const [layer, count] of counts) {
    if (count > bestCount) {
      best = layer;
      bestCount = count;
    }
  }
  return best;
}

export function dedupeLayers(layers: Map<Layer, GraphNode[]>): Map<Layer, GraphNode[]> {
  const out = new Map<Layer, GraphNode[]>();
  for (const layer of LAYERS) {
    out.set(layer, dedupe(layer, layers.get(layer) ?? []));
  }
  return out;
}

function dedupe(layer: Layer, rows: GraphNode[]): GraphNode[] {
  if (!rows || rows.length === 0) {
    return [];
  }
  const best = new Map<string, GraphNode>();
  for (const node of rows) {
    const key = displayKey(layer, node);
    const previous = best.get(key);
    if (!previous) {
      best.set(key, node);
      continue;
    }
    if (previous.col3.trim() === '' && node.col3.trim() !== '') {
      best.set(key, node);
    }
  }
  return [...best.values()];
}

function displayKey(layer: Layer, node: GraphNode): string {
  switch (layer) {
    case 'TABLE':
    case 'DAO':
    case 'BEAN':
    case 'SERVICE':
      return `${norm(node.col1)}|${norm(node.col2)}`;
    case 'XHTML':
      return `${norm(node.col1)}|${norm(node.col2)}|${norm(node.col3)}`;
  }
}

function norm(value: string | null | undefined): string {
  return value == null ? '' : value.trim().toLowerCase();
}

function countRows(layers: Map<Layer, GraphNode[]>): number {
  let total = 0;
  for (const rows of layers.values()) {
    total += rows.length;
  }
  return total;
}

function empty(status: string, anchor: Layer | null = null): TraceView {
  const layers = new Map<Layer, GraphNode[]>();
  for (const layer of LAYERS) {
    layers.set(layer, []);
  }
  return { layers, scope: new Set(), status, anchorLayer: anchor };
}

function stripExt(name: string): string {
  const dot = name.lastIndexOf('.');
  return dot < 0 ? name : name.substring(0, dot);
}

function fileNameOf(file: string): string {
  const normalized = normalizePath(file);
  const slash = normalized.lastIndexOf('/');
  return slash < 0 ? normalized : normalized.substring(slash + 1);
}
