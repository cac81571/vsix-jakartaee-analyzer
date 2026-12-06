import {
  LAYERS,
  nodeIdKey,
  type GraphNode,
  type JakartaModel,
  type Layer,
  type NodeId,
} from './core/model';
import { filterWithin, type TraceView } from './core/trace';

export interface SerializedNode {
  id: NodeId;
  col1: string;
  col2: string;
  col3: string;
  location: { file: string | null; line: number } | null;
  sql?: string;
}

export interface PanelSnapshot {
  title: string;
  status: string;
  clearEnabled: boolean;
  anchorLayer: Layer | null;
  layers: Record<Layer, SerializedNode[]>;
  selections: Partial<Record<Layer, NodeId>>;
}

const EMPTY_LAYERS = (): Record<Layer, SerializedNode[]> => ({
  XHTML: [],
  BEAN: [],
  SERVICE: [],
  DAO: [],
  TABLE: [],
});

function serialize(node: GraphNode): SerializedNode {
  return {
    id: node.id,
    col1: node.col1,
    col2: node.col2,
    col3: node.col3,
    location: node.location
      ? { file: node.location.file, line: node.location.line }
      : null,
    sql: node.sql,
  };
}

/** Host-side state mirroring jcode JakartaEePanel. */
export class JakartaEePanelState {
  private model: JakartaModel | null = null;
  private baseView: TraceView | null = null;
  private shown: TraceView | null = null;
  private focus: GraphNode | null = null;
  private readonly layerSelections = new Map<Layer, GraphNode>();
  private title = 'JakartaEE';
  private status = 'Click Analyze to inspect the open file';
  private clearEnabled = false;

  getStatus(): string {
    return this.status;
  }

  snapshot(): PanelSnapshot {
    const layers = EMPTY_LAYERS();
    if (this.shown) {
      for (const layer of LAYERS) {
        layers[layer] = (this.shown.layers.get(layer) ?? []).map(serialize);
      }
    }
    const selections: Partial<Record<Layer, NodeId>> = {};
    for (const [layer, node] of this.layerSelections) {
      selections[layer] = node.id;
    }
    return {
      title: this.title,
      status: this.status,
      clearEnabled: this.clearEnabled,
      anchorLayer: this.shown?.anchorLayer ?? null,
      layers,
      selections,
    };
  }

  setMessage(message: string, title = 'JakartaEE'): void {
    this.model = null;
    this.baseView = null;
    this.shown = null;
    this.focus = null;
    this.layerSelections.clear();
    this.clearEnabled = false;
    this.title = title;
    this.status = message;
  }

  setView(model: JakartaModel, view: TraceView, fileLabel: string): void {
    this.model = model;
    this.focus = null;
    this.layerSelections.clear();
    this.clearEnabled = false;
    this.title = fileLabel || 'JakartaEE';
    this.baseView = view;
    this.shown = view;
    this.status = view.status || ' ';
  }

  selectNode(id: NodeId): PanelSnapshot {
    if (!this.model || !this.baseView || !this.shown) {
      return this.snapshot();
    }
    const node = this.model.get(id) ?? this.findInShown(id);
    if (!node) {
      return this.snapshot();
    }
    if (this.focus && nodeIdKey(this.focus.id) === nodeIdKey(node.id)) {
      return this.snapshot();
    }
    this.focus = node;
    this.layerSelections.set(node.id.layer, node);
    this.clearEnabled = true;
    this.shown = filterWithin(this.model, this.baseView, this.shown, node);
    this.pruneSelections();
    this.status = this.shown.status || ' ';
    return this.snapshot();
  }

  clearFilter(): PanelSnapshot {
    this.focus = null;
    this.layerSelections.clear();
    this.clearEnabled = false;
    this.shown = this.baseView;
    this.status = this.shown?.status || ' ';
    return this.snapshot();
  }

  resolveNode(id: NodeId): GraphNode | null {
    if (this.model) {
      const fromModel = this.model.get(id);
      if (fromModel) {
        return fromModel;
      }
    }
    return this.findInShown(id);
  }

  private findInShown(id: NodeId): GraphNode | null {
    if (!this.shown) {
      return null;
    }
    const rows = this.shown.layers.get(id.layer) ?? [];
    return rows.find((n) => nodeIdKey(n.id) === nodeIdKey(id)) ?? null;
  }

  private pruneSelections(): void {
    if (!this.shown) {
      this.layerSelections.clear();
      return;
    }
    for (const layer of LAYERS) {
      const selected = this.layerSelections.get(layer);
      if (!selected) {
        continue;
      }
      const rows = this.shown.layers.get(layer) ?? [];
      const stillThere = rows.some((n) => nodeIdKey(n.id) === nodeIdKey(selected.id));
      if (!stillThere) {
        this.layerSelections.delete(layer);
      }
    }
  }
}
