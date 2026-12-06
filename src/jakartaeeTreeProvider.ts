import * as vscode from 'vscode';
import { LAYERS, type GraphNode, type Layer } from './core/model';
import { JakartaEePanelState } from './jakartaeePanel';

const LAYER_LABEL: Record<Layer, string> = {
  XHTML: 'XHTML',
  BEAN: 'Bean',
  SERVICE: 'Service',
  DAO: 'DAO',
  TABLE: 'Table',
};

export class LayerItem extends vscode.TreeItem {
  constructor(
    public readonly layer: Layer,
    label: string,
    collapsible: vscode.TreeItemCollapsibleState,
  ) {
    super(label, collapsible);
    this.contextValue = 'jakartaeeLayer';
    this.iconPath = new vscode.ThemeIcon(iconForLayer(layer));
  }
}

export class NodeItem extends vscode.TreeItem {
  constructor(public readonly node: GraphNode) {
    const label = [node.col1, node.col2].filter((p) => p && p.trim() !== '').join('.');
    super(label || node.id.key, vscode.TreeItemCollapsibleState.None);
    this.description = node.col3 || undefined;
    this.contextValue = 'jakartaeeNode';
    this.tooltip = new vscode.MarkdownString(
      [
        `**${node.id.layer}** \`${node.id.key}\``,
        node.location?.file ? `${node.location.file}:${node.location.line}` : undefined,
        node.col3 ? `\`${node.col3}\`` : undefined,
      ]
        .filter(Boolean)
        .join('\n\n'),
    );
    this.iconPath = new vscode.ThemeIcon(iconForLayer(node.id.layer));
    if (node.location?.file) {
      this.resourceUri = vscode.Uri.file(node.location.file);
    }
  }
}

export type JakartaTreeElement = LayerItem | NodeItem;

export class JakartaEeTreeProvider implements vscode.TreeDataProvider<JakartaTreeElement> {
  private readonly _onDidChangeTreeData = new vscode.EventEmitter<
    JakartaTreeElement | undefined | null | void
  >();
  readonly onDidChangeTreeData = this._onDidChangeTreeData.event;

  constructor(private readonly state: JakartaEePanelState) {}

  refresh(): void {
    this._onDidChangeTreeData.fire();
  }

  getTreeItem(element: JakartaTreeElement): vscode.TreeItem {
    return element;
  }

  getChildren(element?: JakartaTreeElement): JakartaTreeElement[] {
    const snap = this.state.snapshot();
    if (!element) {
      return LAYERS.map((layer) => {
        const rows = snap.layers[layer] ?? [];
        const analyzed = snap.anchorLayer === layer ? ' ★ (analyzed)' : '';
        const label = `${LAYER_LABEL[layer]}${analyzed} (${rows.length})`;
        return new LayerItem(
          layer,
          label,
          rows.length > 0
            ? vscode.TreeItemCollapsibleState.Expanded
            : vscode.TreeItemCollapsibleState.None,
        );
      });
    }
    if (element instanceof LayerItem) {
      const rows = snap.layers[element.layer] ?? [];
      return rows.map(
        (n) =>
          new NodeItem({
            id: n.id,
            col1: n.col1,
            col2: n.col2,
            col3: n.col3,
            location: n.location,
          }),
      );
    }
    return [];
  }
}

function iconForLayer(layer: Layer): string {
  switch (layer) {
    case 'XHTML':
      return 'browser';
    case 'BEAN':
      return 'symbol-class';
    case 'SERVICE':
      return 'symbol-method';
    case 'DAO':
      return 'database';
    case 'TABLE':
      return 'table';
  }
}
