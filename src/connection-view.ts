import * as vscode from 'vscode';
import path from 'node:path';
import { SyncEngine } from './engine';
import { Connection, Operation, terminal } from './types';

export class ConnectionItem extends vscode.TreeItem {
  constructor(
    label: string,
    readonly connectionId?: string,
    readonly section?: string,
    readonly filePath?: string,
    readonly operationId?: string,
  ) {
    super(label);
  }
}

export class ConnectionsView
  implements vscode.TreeDataProvider<ConnectionItem>, vscode.Disposable
{
  private emitter = new vscode.EventEmitter<void>();
  readonly onDidChangeTreeData = this.emitter.event;
  constructor(
    private configs: () => Connection[],
    private active: () => SyncEngine | undefined,
  ) {}
  update(): void {
    this.emitter.fire();
  }
  getTreeItem(item: ConnectionItem): ConnectionItem {
    return item;
  }
  private attention(engine: SyncEngine): ConnectionItem[] {
    const state = engine.store.state;
    const blocked = state.operations.filter(
      (op) => !terminal(op.state) && !['PENDING', 'RUNNING'].includes(op.state),
    );
    const structural = blocked.filter(
      (op) => !['upload', 'delete'].includes(op.type),
    );
    const files = new Set([
      ...Object.entries(state.files)
        .filter(([, file]) => ['CONFLICT', 'ERROR'].includes(file.state))
        .map(([file]) => file),
      ...blocked
        .filter((op) => ['upload', 'delete'].includes(op.type))
        .map((op) => op.path),
    ]);
    const items: ConnectionItem[] = [];
    for (const file of files) {
      if (
        structural.some((op) =>
          [op.path, op.destination].some(
            (target) =>
              target && (target === file || file.startsWith(`${target}/`)),
          ),
        )
      )
        continue;
      const op = blocked.find((op) => op.path === file);
      const item = new ConnectionItem(
        path.posix.basename(file),
        engine.config.id,
        'File issue',
        file,
        op?.id,
      );
      item.id = `${engine.config.id}/attention/${file}`;
      item.collapsibleState = vscode.TreeItemCollapsibleState.Expanded;
      item.contextValue =
        op?.type === 'delete'
          ? 'remoteSync.deletedIssueFile'
          : 'remoteSync.issueFile';
      item.description = `${op?.type === 'delete' ? 'Deletion' : 'File'} · ${op?.state.toLowerCase() ?? state.files[file]?.state.toLowerCase()}`;
      item.tooltip = `${file}\n${op?.error ?? 'Choose which version to keep.'}\nKeep Remote also restores files missing locally and cancels their pending deletion.`;
      item.iconPath = new vscode.ThemeIcon(
        'warning',
        new vscode.ThemeColor('list.warningForeground'),
      );
      item.command = {
        command: 'remoteSync.resolve',
        title: 'Choose resolution',
        arguments: [vscode.Uri.file(path.join(engine.config.localRoot, file))],
      };
      items.push(item);
    }
    for (const op of structural) {
      const item = new ConnectionItem(
        path.posix.basename(op.path),
        engine.config.id,
        'Structural issue',
        undefined,
        op.id,
      );
      item.id = `${engine.config.id}/attention/operation/${op.id}`;
      item.description = `${op.type} · ${op.state.toLowerCase()}`;
      item.iconPath = new vscode.ThemeIcon(
        'warning',
        new vscode.ThemeColor('list.warningForeground'),
      );
      item.tooltip = `${op.path}${op.destination ? ` → ${op.destination}` : ''}\n${op.error ?? 'Recover this operation before continuing.'}`;
      item.command = {
        command: 'remoteSync.recover',
        title: 'Recover operation',
        arguments: [item],
      };
      items.push(item);
    }
    return items;
  }
  getChildren(parent?: ConnectionItem): ConnectionItem[] {
    const engine = this.active();
    if (!parent)
      return this.configs().map((c) => {
        const current = engine?.config.id === c.id;
        const item = new ConnectionItem(c.name, c.id);
        item.id = c.id;
        item.collapsibleState = current
          ? vscode.TreeItemCollapsibleState.Expanded
          : vscode.TreeItemCollapsibleState.Collapsed;
        item.contextValue = 'remoteSync.connection';
        const issues = current ? this.attention(engine).length : 0;
        item.description = `${current ? engine.connection.status : 'Disconnected'}${current && engine.paused ? ' · Paused' : ''}${issues ? ` · ${issues} need attention` : ''}`;
        item.iconPath = new vscode.ThemeIcon(
          issues ? 'warning' : current ? 'plug' : 'server',
          issues ? new vscode.ThemeColor('list.warningForeground') : undefined,
        );
        item.tooltip = `${c.name}\n${c.protocol.toUpperCase()}://${c.host}:${c.port}${c.remoteRoot}\nLocal: ${c.localRoot}`;
        item.accessibilityInformation = {
          label: `${c.name}, ${item.description}`,
        };
        return item;
      });
    const c = this.configs().find((c) => c.id === parent.connectionId);
    if (!c) return [];
    const current = engine?.config.id === c.id ? engine : undefined;
    const row = (
      label: string,
      description: string,
      command?: string,
      icon?: string,
    ): ConnectionItem => {
      const item = new ConnectionItem(label, c.id);
      item.description = description;
      item.tooltip = `${label}: ${description}`;
      if (command)
        item.command = {
          command: `remoteSync.${command}`,
          title: label,
          arguments: [c.id],
        };
      if (icon) item.iconPath = new vscode.ThemeIcon(icon);
      return item;
    };
    const section = (
      label: string,
      expanded = false,
      description?: string,
    ): ConnectionItem => {
      const section = label;
      const item = new ConnectionItem(section, c.id, section);
      item.id = `${c.id}/${section}`;
      item.collapsibleState = expanded
        ? vscode.TreeItemCollapsibleState.Expanded
        : vscode.TreeItemCollapsibleState.Collapsed;
      item.description = description;
      return item;
    };
    if (!parent.section) {
      if (parent.contextValue !== 'remoteSync.connection') return [];
      if (!current)
        return [
          row('Connect / Open', 'Open local workspace', 'open', 'plug'),
          section('Settings'),
        ];
      const issues = this.attention(current);
      const queue = current.store.state.operations.filter(
        (op) => !terminal(op.state),
      );
      const attention = issues.length
        ? section('Needs attention', true, String(issues.length))
        : row(
            'No issues',
            'No conflicts or failed operations',
            undefined,
            'pass',
          );
      if (issues.length)
        attention.iconPath = new vscode.ThemeIcon(
          'warning',
          new vscode.ThemeColor('list.warningForeground'),
        );
      return [
        row('Sync Now', 'Check server and process queue', 'sync', 'sync'),
        row(
          current.paused ? 'Resume Upload' : 'Pause Upload',
          current.paused
            ? 'Paused'
            : c.autoUpload
              ? 'Automatic uploads'
              : 'Manual uploads',
          'pause',
          current.paused ? 'play' : 'debug-pause',
        ),
        attention,
        ...(queue.length
          ? [section('Queue', false, `${queue.length} operations`)]
          : []),
        row(
          'Last sync',
          current.store.state.lastSync
            ? new Date(current.store.state.lastSync).toLocaleString()
            : 'Not yet',
        ),
        section('Tools'),
        section('Settings'),
      ];
    }
    switch (parent.section) {
      case 'Needs attention':
        return current ? this.attention(current) : [];
      case 'File issue': {
        if (!current || !parent.filePath) return [];
        const uri = vscode.Uri.file(path.join(c.localRoot, parent.filePath));
        const deletion =
          current.store.state.operations.find(
            (op) => op.id === parent.operationId,
          )?.type === 'delete';
        const file = row('File', parent.filePath);
        const actions = [
          [
            'Keep Remote',
            'Restore locally; cancel local upload / deletion',
            'keepRemote',
            'cloud-download',
          ],
          ...(!deletion
            ? [
                [
                  'Keep Local & Upload',
                  'Replace remote with the local file',
                  'forceUpload',
                  'cloud-upload',
                ],
                [
                  'Compare Versions',
                  'Compare remote and saved local content',
                  'compare',
                  'diff',
                ],
              ]
            : []),
          [
            'View File History',
            'Restore or compare an earlier saved version',
            'history',
            'history',
          ],
        ];
        return [
          file,
          ...actions.map(([label, description, command, icon]) => {
            const item = row(label, description, command, icon);
            item.command!.arguments = [uri];
            return item;
          }),
        ];
      }
      case 'Queue':
        return current
          ? current.store.state.operations
              .filter((op) => !terminal(op.state))
              .map((op) => {
                const names: Record<Operation['type'], string> = {
                  upload: 'Upload',
                  delete: 'Delete file',
                  mkdir: 'Create folder',
                  rmdir: 'Delete folder',
                  rename: 'Rename / move',
                };
                const item = row(
                  path.posix.basename(op.path),
                  `${names[op.type]} · ${op.state.toLowerCase()}`,
                  'operations',
                  op.type === 'delete' || op.type === 'rmdir'
                    ? 'trash'
                    : 'cloud-upload',
                );
                item.id = `${c.id}/queue/${op.id}`;
                item.tooltip = `${op.path}${op.destination ? ` → ${op.destination}` : ''}\n${op.error ?? op.state}\nOperations are processed in order; an earlier blocked operation can stop this item.`;
                return item;
              })
          : [];
      case 'Settings':
        return [
          row('Edit Connection', 'Settings and credentials', 'edit', 'edit'),
          section('Server'),
          section('Local workspace'),
          section('Synchronization'),
          row('Test Connection', 'Verify server access', 'test', 'beaker'),
          row(
            'Delete Connection',
            'Keep local files and history',
            'remove',
            'trash',
          ),
        ];
      case 'Tools':
        return current
          ? [
              row(
                'Download Entire Project',
                'Materialize files for indexing',
                'entire',
                'cloud-download',
              ),
              row(
                'Retry Failed Operations',
                'Retry safe failures',
                'retry',
                'refresh',
              ),
              row(
                'Recover Blocked Operation',
                'Inspect structural operations',
                'recover',
                'tools',
              ),
              row(
                'Technical diagnostics (JSON)',
                'Advanced troubleshooting',
                'diagnostics',
                'list-unordered',
              ),
              row('Show log', 'Output channel', 'logs', 'output'),
            ]
          : [];
      case 'Server':
        return [
          row('Protocol', c.protocol.toUpperCase()),
          row('Host', c.host),
          row('Port', String(c.port)),
          row('Username', c.username),
          row('Remote root', c.remoteRoot),
          row(
            'Website URL',
            c.webBaseUrl || 'Not configured',
            'browserSettings',
            'globe',
          ),
          row(
            'Web document root',
            c.webRoot || 'Project root',
            'browserSettings',
          ),
          ...(c.protocol === 'sftp'
            ? [
                row(
                  'Authentication',
                  c.privateKeyPath ? 'SSH private key' : 'Password',
                ),
                row(
                  'Host key',
                  c.hostKey ? 'Pinned SHA-256 fingerprint' : 'Not configured',
                ),
              ]
            : []),
        ];
      case 'Local workspace':
        return [
          row('Directory', c.localRoot),
          row('Connection ID', c.id),
          row('History', 'Private local Git'),
          row('Lazy loading', c.lazyLoading ? 'Enabled' : 'Disabled'),
        ];
      case 'Synchronization':
        return [
          row('Auto upload', c.autoUpload ? 'Enabled' : 'Disabled'),
          row(
            'Remote polling',
            c.remotePollingMinutes
              ? `Every ${c.remotePollingMinutes} minutes`
              : 'Disabled',
          ),
          row('Excluded patterns', c.excludes.join(', ') || 'None'),
          row('Timeout', `${c.timeout / 1000} seconds`),
          row('Retries', String(c.retryAttempts)),
          row('Confirm rename', c.confirmRename ? 'Yes' : 'No'),
          row('Confirm deletion', c.confirmMassDelete ? 'Yes' : 'No'),
        ];
      default:
        return [];
    }
  }
  dispose(): void {
    this.emitter.dispose();
  }
}
