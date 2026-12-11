import { beforeEach, describe, expect, it, vi } from 'vitest';
import { SyncEngine } from '../src/engine';

const { status, executeCommand } = vi.hoisted(() => ({
  status: { show: vi.fn(), dispose: vi.fn() } as Record<string, unknown>,
  executeCommand: vi.fn().mockResolvedValue(undefined),
}));
vi.mock('vscode', () => ({
  window: { createStatusBarItem: () => status },
  commands: { executeCommand },
  StatusBarAlignment: { Left: 1 },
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
    expect(status.command).toBe('remoteSync.resolve');
    expect(status.tooltip).toContain('index.php');
    expect(executeCommand).toHaveBeenCalledWith(
      'setContext',
      'remoteSync.hasConflicts',
      true,
    );
    const row = view.getChildren()[1];
    expect(row.label).toBe('1 conflict — click to resolve');
    expect(row.command?.command).toBe('remoteSync.resolve');
    expect(row.iconPath).toMatchObject({ id: 'warning' });
    // Repeated refreshes retain the warning without repeating notifications.
    view.update();
    expect(status.command).toBe('remoteSync.resolve');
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
});
