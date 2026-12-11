import * as vscode from 'vscode';
import path from 'node:path';
import { SyncEngine } from './engine';
import { terminal } from './types';

export class WorkspaceView
  implements
    vscode.TreeDataProvider<vscode.TreeItem>,
    vscode.FileDecorationProvider,
    vscode.Disposable
{
  private treeEmitter = new vscode.EventEmitter<void>();
  private decorationEmitter = new vscode.EventEmitter<
    vscode.Uri | vscode.Uri[] | undefined
  >();
  readonly onDidChangeTreeData = this.treeEmitter.event;
  readonly onDidChangeFileDecorations = this.decorationEmitter.event;
  private status = vscode.window.createStatusBarItem(
    vscode.StatusBarAlignment.Left,
    20,
  );
  engine?: SyncEngine;
  private hasConflicts?: boolean;
  constructor() {
    this.status.name = 'Remote Sync — connection and conflicts';
    this.status.command = 'remoteSync.operations';
    this.status.show();
  }
  update(): void {
    this.treeEmitter.fire();
    this.decorationEmitter.fire(undefined);
    const engine = this.engine;
    const pending =
      engine?.store.state?.operations.filter((o) => !terminal(o.state))
        .length ?? 0;
    const conflicts = this.conflicts();
    const warning = conflicts.length > 0;
    if (this.hasConflicts !== warning) {
      this.hasConflicts = warning;
      void vscode.commands.executeCommand(
        'setContext',
        'remoteSync.hasConflicts',
        warning,
      );
    }
    this.status.backgroundColor = warning
      ? new vscode.ThemeColor('statusBarItem.warningBackground')
      : undefined;
    this.status.color = warning
      ? new vscode.ThemeColor('statusBarItem.warningForeground')
      : undefined;
    this.status.text =
      engine && warning
        ? `$(warning) ${engine.config.name}: ${conflicts.length} conflict${conflicts.length === 1 ? '' : 's'} · ${pending} queued`
        : engine
          ? `$(cloud) ${engine.config.name}: ${engine.paused ? 'Paused' : engine.connection.status} · ${pending}`
          : '$(server) Remote Sync';
    this.status.command = warning
      ? 'remoteSync.resolve'
      : engine
        ? 'remoteSync.operations'
        : 'workbench.view.extension.remoteSync';
    this.status.tooltip = warning
      ? `Synchronization needs attention. Click to resolve conflicts.\n${conflicts.slice(0, 5).join('\n')}${conflicts.length > 5 ? '\n…' : ''}\nQueued uploads may be blocked until conflicts are resolved.`
      : 'Remote Sync Workspace — click for operations and diagnostics';
    this.status.accessibilityInformation = {
      label: this.status.text.replace(/\$\([^)]+\)/g, '').trim(),
    };
  }
  private conflicts(): string[] {
    return Object.entries(this.engine?.store.state?.files ?? {})
      .filter(([, file]) => file.state === 'CONFLICT')
      .map(([file]) => file);
  }
  getTreeItem(item: vscode.TreeItem): vscode.TreeItem {
    return item;
  }
  getChildren(): vscode.TreeItem[] {
    const engine = this.engine;
    if (!engine) return [];
    const state = engine.store.state;
    const operations = state?.operations ?? [];
    const conflicts = this.conflicts();
    return [
      [
        engine.config.name,
        `${engine.config.protocol.toUpperCase()} · ${engine.connection.status}`,
        'remoteSync.settings',
      ],
      [
        conflicts.length
          ? `${conflicts.length} conflict${conflicts.length === 1 ? '' : 's'} — click to resolve`
          : 'Activity',
        `${operations.filter((o) => !terminal(o.state)).length} queued · ${operations.filter((o) => o.state === 'FAILED' || o.state === 'UNCERTAIN').length} errors · ${Object.values(state?.files ?? {}).filter((r) => r.state === 'CONFLICT').length} conflicts`,
        conflicts.length ? 'remoteSync.resolve' : 'remoteSync.operations',
      ],
    ].map(([label, description, command]) => {
      const item = new vscode.TreeItem(label);
      item.description = description;
      item.command = { command, title: label };
      if (command === 'remoteSync.resolve')
        item.iconPath = new vscode.ThemeIcon(
          'warning',
          new vscode.ThemeColor('list.warningForeground'),
        );
      item.tooltip = `${label}: ${description}\nUploads: ${engine.paused ? 'Paused' : engine.config.autoUpload ? 'Automatic' : 'Manual'}\nLast sync: ${state?.lastSync ? new Date(state.lastSync).toLocaleString() : 'Not yet'}`;
      if (command === 'remoteSync.resolve')
        item.tooltip += `\nQueued uploads may be blocked. Click to choose a resolution.\n${conflicts.slice(0, 5).join('\n')}`;
      return item;
    });
  }
  provideFileDecoration(uri: vscode.Uri): vscode.FileDecoration | undefined {
    const engine = this.engine;
    if (
      !engine ||
      !vscode.workspace
        .getConfiguration('remoteSync')
        .get('showDecorations', true) ||
      uri.scheme !== 'file'
    )
      return;
    const rel = path
      .relative(engine.config.localRoot, uri.fsPath)
      .split(path.sep)
      .join('/');
    if (rel.startsWith('../') || path.isAbsolute(rel)) return;
    const lazy = engine.store.state?.directories[rel];
    if (lazy && lazy !== 'MATERIALIZED')
      return {
        badge: lazy === 'ERROR' ? '!' : '↓',
        tooltip: `${lazy}: use Remote Sync: Download Directory from the context menu`,
        color: new vscode.ThemeColor('descriptionForeground'),
      };
    const state =
      engine.transfers.get(rel) ?? engine.store.state?.files[rel]?.state;
    if (!state) return;
    if (state === 'SYNCED' && engine.connection.status === 'ONLINE') return;
    const states: Record<string, [string, string]> = {
      PENDING: ['↑', 'Pending upload'],
      UPLOADING: ['↑', 'Uploading; awaiting content verification'],
      DOWNLOADING: ['↓', 'Downloading'],
      ERROR: ['!', 'Error or uncertain remote state — inspect operations'],
      CONFLICT: ['C', 'Conflict: local / remote / baseline available'],
      REMOTE_ONLY: ['↓', 'Not downloaded'],
      OFFLINE: ['○', 'Offline'],
      SYNCED: ['○', 'Offline: last known baseline only'],
    };
    const [badge, tooltip] = states[state];
    return {
      badge,
      tooltip,
      color: new vscode.ThemeColor(
        state === 'CONFLICT' || state === 'ERROR'
          ? 'errorForeground'
          : 'descriptionForeground',
      ),
    };
  }
  dispose(): void {
    this.status.dispose();
    this.treeEmitter.dispose();
    this.decorationEmitter.dispose();
  }
}
