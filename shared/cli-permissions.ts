export const cliPermissionOptions = {
  dsh: ['default', 'read-only', 'workspace-write', 'danger-full-access'],
  codex: ['default', 'read-only', 'workspace-write'],
};

export function cliPermission(store, turn) {
  const mode = store.setting(turn.workspace, 'cliPermission:' + turn.bot_id, {})?.[turn.engine];
  return cliPermissionOptions[turn.engine]?.includes(mode) ? mode : 'default';
}

export function codexSandbox(mode, cwd) {
  return mode === 'workspace-write'
    ? {
        type: 'workspaceWrite',
        writableRoots: [cwd],
        networkAccess: false,
        excludeTmpdirEnvVar: true,
        excludeSlashTmp: true,
      }
    : { type: 'readOnly', networkAccess: false };
}
