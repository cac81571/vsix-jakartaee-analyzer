import * as path from 'path';
import * as vscode from 'vscode';
import { build, resolveProjectRoot } from './core/projectIndex';
import { forFile } from './core/trace';
import { JakartaEePanelState } from './jakartaeePanel';
import { JakartaEeTreeProvider, NodeItem } from './jakartaeeTreeProvider';

let analyzeGeneration = 0;

export function activate(context: vscode.ExtensionContext): void {
  const state = new JakartaEePanelState();
  const provider = new JakartaEeTreeProvider(state);

  const treeView = vscode.window.createTreeView('jakartaeeExplorer', {
    treeDataProvider: provider,
    showCollapseAll: true,
  });

  const statusBar = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 50);
  statusBar.command = 'jakartaee.analyzeActiveFile';
  statusBar.text = '$(search) JakartaEE';
  statusBar.tooltip = 'Analyze active file';
  statusBar.show();

  const syncStatus = (): void => {
    const status = state.getStatus();
    statusBar.text = `$(search) JakartaEE: ${status}`;
    treeView.message = status;
  };
  syncStatus();

  context.subscriptions.push(
    treeView,
    statusBar,
    vscode.commands.registerCommand('jakartaee.analyzeActiveFile', async () => {
      await analyzeActiveFile(state, provider, syncStatus);
    }),
    vscode.commands.registerCommand('jakartaee.clearFilter', () => {
      state.clearFilter();
      provider.refresh();
      syncStatus();
    }),
    vscode.commands.registerCommand('jakartaee.openNode', async (item?: NodeItem) => {
      if (item instanceof NodeItem) {
        await openNode(item.node);
      }
    }),
    vscode.commands.registerCommand('jakartaee.showSql', async (item?: NodeItem) => {
      const sql = sqlOf(item);
      if (!sql) {
        return;
      }
      const doc = await vscode.workspace.openTextDocument({ language: 'sql', content: `${sql}\n` });
      await vscode.window.showTextDocument(doc, {
        preview: true,
        viewColumn: vscode.ViewColumn.Beside,
      });
    }),
    vscode.commands.registerCommand('jakartaee.copySql', async (item?: NodeItem) => {
      const sql = sqlOf(item);
      if (!sql) {
        return;
      }
      await vscode.env.clipboard.writeText(sql);
      vscode.window.setStatusBarMessage('SQL copied', 2000);
    }),
    treeView.onDidChangeSelection((e) => {
      const item = e.selection[0] as NodeItem | undefined;
      if (item instanceof NodeItem) {
        state.selectNode(item.node.id);
        provider.refresh();
        syncStatus();
      }
    }),
  );
}

export function deactivate(): void {
  // no-op
}

async function analyzeActiveFile(
  state: JakartaEePanelState,
  provider: JakartaEeTreeProvider,
  syncStatus: () => void,
): Promise<void> {
  const editor = vscode.window.activeTextEditor;
  if (!editor) {
    state.setMessage('Open a file');
    provider.refresh();
    syncStatus();
    return;
  }
  const doc = editor.document;
  if (doc.uri.scheme !== 'file') {
    state.setMessage('Virtual documents cannot be analyzed');
    provider.refresh();
    syncStatus();
    return;
  }

  const filePath = doc.uri.fsPath;
  const fileLabel = path.basename(filePath);
  const generation = ++analyzeGeneration;
  const folders = (vscode.workspace.workspaceFolders ?? []).map((f) => f.uri.fsPath);

  await vscode.window.withProgress(
    {
      location: vscode.ProgressLocation.Notification,
      title: 'JakartaEE: analyzing…',
      cancellable: false,
    },
    async () => {
      try {
        const root = resolveProjectRoot(filePath, folders);
        if (!root) {
          if (generation === analyzeGeneration) {
            state.setMessage('Unable to resolve project root');
            provider.refresh();
            syncStatus();
          }
          return;
        }
        const model = build(root);
        if (generation !== analyzeGeneration) {
          return;
        }
        const view = forFile(model, filePath, doc.getText());
        state.setView(model, view, fileLabel);
        provider.refresh();
        syncStatus();
        await vscode.commands.executeCommand('jakartaeeExplorer.focus');
      } catch (err) {
        if (generation === analyzeGeneration) {
          const message = err instanceof Error ? err.message : String(err);
          state.setMessage(`Unable to analyze JakartaEE: ${message}`);
          provider.refresh();
          syncStatus();
        }
      }
    },
  );
}

function sqlOf(item?: NodeItem): string | undefined {
  if (!(item instanceof NodeItem)) {
    return undefined;
  }
  const sql = item.node.sql?.trim();
  return sql || undefined;
}

async function openNode(node: { location: { file: string | null; line: number } | null }): Promise<void> {
  if (!node.location?.file) {
    return;
  }
  const uri = vscode.Uri.file(node.location.file);
  const doc = await vscode.workspace.openTextDocument(uri);
  const editor = await vscode.window.showTextDocument(doc, { preview: true });
  const line = Math.max(0, node.location.line - 1);
  const pos = new vscode.Position(line, 0);
  editor.selection = new vscode.Selection(pos, pos);
  editor.revealRange(new vscode.Range(pos, pos), vscode.TextEditorRevealType.InCenter);
}
