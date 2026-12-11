import * as vscode from 'vscode';
import path from 'node:path';
import { SyncEngine } from './engine';
import { ConnectionItem, ConnectionsView } from './connection-view';
import { Operation, OperationState, terminal } from './types';

const operationNames: Record<Operation['type'], string> = {
  upload: 'Upload',
  delete: 'Delete file',
  mkdir: 'Create folder',
  rmdir: 'Delete folder',
  rename: 'Rename / move',
};
const states: Record<OperationState, [string, string, string]> = {
  PENDING: ['Queued', 'clock', 'descriptionForeground'],
  RUNNING: ['In progress', 'sync~spin', 'progressBar.background'],
  VERIFIED: ['Verified', 'pass', 'testing.iconPassed'],
  FAILED: ['Failed', 'error', 'errorForeground'],
  CONFLICT: ['Conflict', 'warning', 'list.warningForeground'],
  UNCERTAIN: ['Needs verification', 'warning', 'list.warningForeground'],
  CANCELLED: ['Cancelled', 'circle-slash', 'disabledForeground'],
};

export class ActivityView
  implements vscode.TreeDataProvider<ConnectionItem>, vscode.Disposable
{
  private emitter = new vscode.EventEmitter<void>();
  readonly onDidChangeTreeData = this.emitter.event;
  private historyLimit = 100;
  constructor(
    private active: () => SyncEngine | undefined,
    private connections: ConnectionsView,
  ) {}
  update(): void {
    this.emitter.fire();
  }
  showMore(): void {
    this.historyLimit += 100;
    this.update();
  }
  getTreeItem(item: ConnectionItem): ConnectionItem {
    return item;
  }
  private group(
    label: string,
    count: number,
    engine: SyncEngine,
  ): ConnectionItem {
    const item = new ConnectionItem(label, engine.config.id, label);
    item.id = `${engine.config.id}/activity/${label}`;
    item.description = String(count);
    item.collapsibleState = vscode.TreeItemCollapsibleState.Expanded;
    return item;
  }
  getChildren(parent?: ConnectionItem): ConnectionItem[] {
    const engine = this.active();
    if (!engine) return [];
    const operations = engine.store.state.operations;
    const attention = this.connections.getChildren(
      new ConnectionItem(
        'Needs attention',
        engine.config.id,
        'Needs attention',
      ),
    );
    const queue = operations.filter((op) => !terminal(op.state));
    const history = operations.filter((op) => terminal(op.state)).reverse();
    if (!parent)
      return [
        ...(attention.length
          ? [this.group('Needs attention', attention.length, engine)]
          : []),
        ...(queue.length ? [this.group('Queue', queue.length, engine)] : []),
        ...(history.length
          ? [this.group('Recent activity', history.length, engine)]
          : []),
        ...(!attention.length && !queue.length && !history.length
          ? [new ConnectionItem('No transfers yet')]
          : []),
      ];
    if (parent.connectionId !== engine.config.id) return [];
    if (parent.section === 'Needs attention') return attention;
    if (parent.section === 'File issue')
      return this.connections.getChildren(parent);
    if (parent.section === 'Queue')
      return queue.map((op) => this.operation(op, engine));
    if (parent.section === 'Recent activity') {
      const items = history
        .slice(0, this.historyLimit)
        .map((op) => this.operation(op, engine));
      if (history.length > this.historyLimit) {
        const more = new ConnectionItem(
          'Show older activity',
          engine.config.id,
        );
        more.command = {
          command: 'remoteSync.moreActivity',
          title: 'Show older activity',
        };
        more.description = `${history.length - this.historyLimit} more`;
        items.push(more);
      }
      return items;
    }
    if (parent.section !== 'Activity operation') return [];
    const op = operations.find((op) => op.id === parent.operationId);
    if (!op) return [];
    const detail = (label: string, description: string): ConnectionItem => {
      const item = new ConnectionItem(label, engine.config.id);
      item.description = description;
      item.tooltip = description;
      return item;
    };
    const items = [
      detail('File', op.path),
      detail('Operation', operationNames[op.type]),
      detail('Status', states[op.state][0]),
      detail('Time', new Date(op.timestamp).toLocaleString()),
    ];
    if (op.destination) items.push(detail('Destination', op.destination));
    if (op.error) {
      const reason = detail(
        terminal(op.state) ? 'Details' : 'Reason',
        op.error,
      );
      reason.iconPath = new vscode.ThemeIcon(
        terminal(op.state) ? 'info' : 'warning',
      );
      items.push(reason);
    }
    if (['upload', 'delete'].includes(op.type)) {
      if (!terminal(op.state) && !['PENDING', 'RUNNING'].includes(op.state))
        items.push(
          ...this.connections
            .getChildren(
              new ConnectionItem(
                '',
                engine.config.id,
                'File issue',
                op.path,
                op.id,
              ),
            )
            .filter(
              (item) =>
                item.label !== 'File' &&
                item.command?.command !== 'remoteSync.history',
            ),
        );
      const historyItem = new ConnectionItem(
        'View File History',
        engine.config.id,
      );
      historyItem.iconPath = new vscode.ThemeIcon('history');
      historyItem.command = {
        command: 'remoteSync.history',
        title: 'View File History',
        arguments: [
          vscode.Uri.file(path.join(engine.config.localRoot, op.path)),
        ],
      };
      items.push(historyItem);
    } else if (!terminal(op.state)) {
      const recover = new ConnectionItem(
        'Recover Operation',
        engine.config.id,
        undefined,
        undefined,
        op.id,
      );
      recover.command = {
        command: 'remoteSync.recover',
        title: 'Recover Operation',
        arguments: [recover],
      };
      recover.iconPath = new vscode.ThemeIcon('tools');
      items.push(recover);
    }
    return items;
  }
  private operation(op: Operation, engine: SyncEngine): ConnectionItem {
    const [label, icon, color] = states[op.state];
    const item = new ConnectionItem(
      path.posix.basename(op.path),
      engine.config.id,
      'Activity operation',
      op.path,
      op.id,
    );
    item.id = `${engine.config.id}/activity/operation/${op.id}`;
    item.collapsibleState = vscode.TreeItemCollapsibleState.Collapsed;
    item.description = `${new Date(op.timestamp).toLocaleTimeString()} · ${operationNames[op.type]} · ${label}`;
    item.tooltip = `${op.path}${op.destination ? ` → ${op.destination}` : ''}\n${operationNames[op.type]} · ${label}\n${new Date(op.timestamp).toLocaleString()}${op.error ? `\n${op.error}` : ''}`;
    item.iconPath = new vscode.ThemeIcon(icon, new vscode.ThemeColor(color));
    return item;
  }
  dispose(): void {
    this.emitter.dispose();
  }
}
