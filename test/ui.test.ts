import { beforeEach, describe, expect, it, vi } from 'vitest';
import { SyncEngine } from '../src/engine';
import { Connection, Operation } from '../src/types';
import path from 'node:path';

const { status, executeCommand } = vi.hoisted(() => ({
  status: { show: vi.fn(), dispose: vi.fn() } as Record<string, unknown>,
  executeCommand: vi.fn().mockResolvedValue(undefined),
}));
vi.mock('vscode', () => ({
  window: { createStatusBarItem: () => status },
  commands: { executeCommand },
  StatusBarAlignment: { Left: 1 },
  TreeItemCollapsibleState: { None: 0, Collapsed: 1, Expanded: 2 },
  Uri: { file: (fsPath: string) => ({ scheme: 'file', fsPath }) },
  EventEmitter: class {
    event = () => {};
    fire() {}
    dispose() {}
  },
  ThemeColor: class {
    constructor(public id: string) {}
  },
  ThemeIcon: class {
    constructor(
      public id: string,
      public color?: unknown,
    ) {}
  },
  TreeItem: class {
    constructor(public label: string) {}
  },
}));
import { WorkspaceView } from '../src/ui';
import { ConnectionsView } from '../src/connection-view';
import { ActivityView } from '../src/activity-view';

describe('persistent conflict warning', () => {
  let view: WorkspaceView;
  beforeEach(() => {
    vi.clearAllMocks();
    view = new WorkspaceView();
    view.engine = {
      config: { name: 'APIS', protocol: 'ftp', autoUpload: true },
      paused: false,
      connection: { status: 'ONLINE' },
      store: { state: { files: {}, operations: [] } },
    } as unknown as SyncEngine;
  });
  it('shows persisted conflicts prominently even when there is no queued operation', () => {
    view.engine!.store.state.files['index.php'] = {
      baseline: null,
      state: 'CONFLICT',
    };
    view.update();
    expect(status.text).toBe('$(warning) APIS: 1 conflict · 0 queued');
    expect(status.backgroundColor).toEqual({
      id: 'statusBarItem.warningBackground',
    });
    expect(status.command).toBe('remoteSync.operations');
    expect(status.tooltip).toContain('index.php');
    expect(executeCommand).toHaveBeenCalledWith(
      'setContext',
      'remoteSync.hasConflicts',
      true,
    );
    const row = view.getChildren()[1];
    expect(row.label).toBe('Activity');
    expect(row.description).toContain('index.php');
    expect(row.command?.command).toBe('remoteSync.operations');
    expect(row.iconPath).toMatchObject({ id: 'warning' });
    // Repeated refreshes retain the warning without repeating notifications.
    view.update();
    expect(status.command).toBe('remoteSync.operations');
    expect(executeCommand).toHaveBeenCalledTimes(1);
  });
  it('counts multiple conflicts and clears the warning after the last resolution', () => {
    view.engine!.store.state.files.a = { baseline: null, state: 'CONFLICT' };
    view.engine!.store.state.files.b = { baseline: null, state: 'CONFLICT' };
    view.update();
    expect(status.text).toContain('2 conflicts');
    view.engine!.store.state.files.a.state = 'SYNCED';
    view.update();
    expect(status.text).toContain('1 conflict');
    view.engine!.store.state.files.b.state = 'SYNCED';
    view.update();
    expect(status.text).toBe('$(cloud) APIS: ONLINE · 0');
    expect(status.backgroundColor).toBeUndefined();
    expect(status.color).toBeUndefined();
    expect(status.command).toBe('remoteSync.operations');
    expect(view.getChildren()[1].label).toBe('Activity');
    expect(executeCommand).toHaveBeenLastCalledWith(
      'setContext',
      'remoteSync.hasConflicts',
      false,
    );
  });
  it('clears conflict actions when the connection is closed', () => {
    view.engine!.store.state.files.a = { baseline: null, state: 'CONFLICT' };
    view.update();
    view.engine = undefined;
    view.update();
    expect(status.backgroundColor).toBeUndefined();
    expect(status.command).toBe('workbench.view.extension.remoteSync');
    expect(view.getChildren()).toEqual([]);
    expect(executeCommand).toHaveBeenLastCalledWith(
      'setContext',
      'remoteSync.hasConflicts',
      false,
    );
  });
  it('names error files even when their failed operation is not present', () => {
    view.engine!.store.state.files['site/deleted.php'] = {
      baseline: null,
      state: 'ERROR',
    };
    view.update();
    expect(status.text).toContain('1 error');
    expect(status.tooltip).toContain('site/deleted.php');
    const row = view.getChildren()[1];
    expect(row.description).toContain('deleted.php');
    expect(row.description).toContain('1 errors');
    expect(row.iconPath).toMatchObject({ id: 'warning' });
    expect(row.command?.command).toBe('remoteSync.operations');
    view.engine!.store.state.files['site/deleted.php'].state = 'SYNCED';
    view.update();
    expect(status.backgroundColor).toBeUndefined();
  });
});

describe('operational sidebar and readable activity', () => {
  let engine: SyncEngine;
  let connections: ConnectionsView;
  let activity: ActivityView;
  let config: Connection;
  const operation = (
    state: Operation['state'],
    type: Operation['type'] = 'upload',
    file = 'pages/index.php',
  ): Operation => ({
    id: `${state}-${type}-${file}`,
    connectionId: 'test',
    type,
    path: file,
    state,
    timestamp: '2026-12-11T18:00:00Z',
    attempts: 1,
    baseline: null,
    localVersion: null,
  });
  beforeEach(() => {
    config = {
      id: 'test',
      name: 'APIS',
      protocol: 'ftp',
      host: 'example.test',
      port: 21,
      username: 'test',
      remoteRoot: '/site',
      localRoot: path.resolve('test-workspace'),
      autoUpload: true,
      remotePollingMinutes: 10,
      lazyLoading: true,
      excludes: [],
      timeout: 30000,
      retryAttempts: 3,
      confirmMassDelete: true,
      confirmRename: false,
    };
    engine = {
      config,
      paused: false,
      connection: { status: 'ONLINE' },
      store: { state: { files: {}, operations: [] } },
    } as unknown as SyncEngine;
    connections = new ConnectionsView(
      () => [config, { ...config, id: 'other', name: 'Other' }],
      () => engine,
    );
    activity = new ActivityView(() => engine, connections);
  });
  it('puts daily controls first and keeps connection details collapsed', () => {
    const root = connections.getChildren()[0];
    const children = connections.getChildren(root);
    expect(children.map((item) => item.label)).toEqual([
      'Sync Now',
      'Pause Upload',
      'No issues',
      'Last sync',
      'Tools',
      'Settings',
    ]);
    const settings = children.find((item) => item.label === 'Settings')!;
    expect(settings.collapsibleState).toBe(1);
    const server = connections
      .getChildren(settings)
      .find((item) => item.label === 'Server')!;
    expect(server.collapsibleState).toBe(1);
    expect(
      connections
        .getChildren(server)
        .some(
          (item) =>
            item.label === 'Host' && item.description === 'example.test',
        ),
    ).toBe(true);
    engine.paused = true;
    expect(connections.getChildren(root)[1].label).toBe('Resume Upload');
    const other = connections.getChildren()[1];
    expect(connections.getChildren(other).map((item) => item.label)).toEqual([
      'Connect / Open',
      'Settings',
    ]);
  });
  it('shows failed deletion files with a direct Keep Remote action even without a local file', () => {
    const op = operation('FAILED', 'delete', 'site/missing.php');
    op.error = 'Connection or filesystem operation failed';
    engine.store.state.operations.push(op);
    engine.store.state.files[op.path] = { baseline: null, state: 'ERROR' };
    const group = activity
      .getChildren()
      .find((item) => item.label === 'Needs attention')!;
    const files = activity.getChildren(group);
    expect(files).toHaveLength(1);
    expect(files[0].label).toBe('missing.php');
    expect(files[0].tooltip).toContain('site/missing.php');
    const actions = activity.getChildren(files[0]);
    expect(actions.map((item) => item.label)).toEqual([
      'File',
      'Keep Remote',
      'View File History',
    ]);
    expect(actions[0].description).toBe('site/missing.php');
    const keep = actions[1];
    expect(keep.command?.command).toBe('remoteSync.keepRemote');
    expect(keep.command?.arguments?.[0].fsPath).toBe(
      path.join(config.localRoot, 'site/missing.php'),
    );
  });
  it('shows conflicts without operations and offers actions for the correct file', () => {
    engine.store.state.files['one/index.php'] = {
      baseline: null,
      state: 'CONFLICT',
    };
    engine.store.state.files['two/index.php'] = {
      baseline: null,
      state: 'CONFLICT',
    };
    const group = activity.getChildren()[0];
    const files = activity.getChildren(group);
    expect(files).toHaveLength(2);
    expect(files[0].id).not.toBe(files[1].id);
    expect(files[1].tooltip).toContain('two/index.php');
    const actions = activity.getChildren(files[1]);
    expect(
      actions.find((item) => item.label === 'Keep Local & Upload')?.command
        ?.arguments?.[0].fsPath,
    ).toBe(path.join(config.localRoot, 'two/index.php'));
    expect(files[1].iconPath).toMatchObject({ id: 'warning' });
  });
  it('renders state icons, readable operation names, full paths and retained history', () => {
    const saved = operation('VERIFIED');
    const cancelled = operation('CANCELLED', 'delete', 'old.php');
    const conflict = operation('CONFLICT', 'upload', 'conflict.php');
    const queued = operation('PENDING', 'upload', 'queued.php');
    engine.store.state.operations.push(saved, cancelled, conflict, queued);
    const groups = activity.getChildren();
    expect(groups.map((item) => item.label)).toEqual([
      'Needs attention',
      'Queue',
      'Recent activity',
    ]);
    const history = activity.getChildren(groups[2]);
    expect(history[0].label).toBe('old.php');
    expect(history[0].iconPath).toMatchObject({ id: 'circle-slash' });
    expect(history[1].iconPath).toMatchObject({ id: 'pass' });
    expect(history[1].description).toContain('Upload · Verified');
    expect(
      activity.getChildren(history[1]).find((item) => item.label === 'File')
        ?.description,
    ).toBe('pages/index.php');
    const queue = activity.getChildren(groups[1]);
    expect(queue[0].iconPath).toMatchObject({ id: 'warning' });
    expect(queue[1].iconPath).toMatchObject({ id: 'clock' });
    conflict.state = 'VERIFIED';
    expect(
      activity.getChildren().some((item) => item.label === 'Needs attention'),
    ).toBe(false);
  });
  it('routes structural failures to their exact operation rather than file overwrite actions', () => {
    const op = operation('UNCERTAIN', 'rename', 'folder');
    op.destination = 'moved';
    engine.store.state.operations.push(op);
    engine.store.state.files['folder/index.php'] = {
      baseline: null,
      state: 'CONFLICT',
    };
    const files = activity.getChildren(activity.getChildren()[0]);
    expect(files).toHaveLength(1);
    expect(files[0].command?.command).toBe('remoteSync.recover');
    expect(files[0].command?.arguments?.[0].operationId).toBe(op.id);
  });
  it('keeps older events accessible without filling the sidebar all at once', () => {
    for (let i = 0; i < 105; i++)
      engine.store.state.operations.push(
        operation('VERIFIED', 'upload', `${i}.php`),
      );
    const group = activity.getChildren()[0];
    const initial = activity.getChildren(group);
    expect(initial).toHaveLength(101);
    expect(initial.at(-1)?.command?.command).toBe('remoteSync.moreActivity');
    activity.showMore();
    expect(activity.getChildren(group)).toHaveLength(105);
  });
});
