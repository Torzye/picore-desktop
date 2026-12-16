import { spawn } from 'node:child_process';

// The execution-state request belongs to this child thread. Closing stdin releases it.
const script = String.raw`
$ErrorActionPreference = 'Stop'
Add-Type -TypeDefinition 'using System; using System.Runtime.InteropServices; public static class PiCorePower { [DllImport("kernel32.dll")] public static extern uint SetThreadExecutionState(uint flags); }'
if ([PiCorePower]::SetThreadExecutionState([uint32]2147483649) -eq 0) { exit 1 }
[Console]::WriteLine('ready')
try { [void][Console]::In.ReadLine() } finally { [void][PiCorePower]::SetThreadExecutionState([uint32]2147483648) }
`;
export function createWakeController(store, update) {
  let processHandle,
    active = false,
    error = '';
  const supported = process.platform === 'win32';
  const desired = () => !!store.setting('local', 'routineWake', false);
  const status = () => ({ supported, enabled: desired(), active, error });
  const stop = () => {
    if (processHandle) processHandle.stdin.end();
    processHandle = undefined;
    active = false;
  };
  function sync() {
    if (
      !supported ||
      !desired() ||
      !store.get("SELECT id FROM routines WHERE workspace='local' AND enabled=1 LIMIT 1")
    ) {
      stop();
      return;
    }
    if (processHandle || error) return;
    const child = spawn(
      'powershell.exe',
      [
        '-NoLogo',
        '-NoProfile',
        '-NonInteractive',
        '-EncodedCommand',
        Buffer.from(script, 'utf16le').toString('base64'),
      ],
      { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] },
    );
    processHandle = child;
    child.stdin.on('error', () => {});
    child.stderr.resume();
    child.stdout.on('data', (chunk) => {
      if (processHandle === child && chunk.toString().includes('ready')) {
        active = true;
        update();
      }
    });
    const failed = () => {
      if (processHandle === child) {
        processHandle = undefined;
        active = false;
        error = '宿主未能启用保持唤醒';
        update();
      }
    };
    child.once('error', failed);
    child.once('exit', failed);
  }
  return {
    status,
    sync,
    close: stop,
    set(enabled) {
      store.setSetting('local', 'routineWake', enabled);
      error = '';
      sync();
    },
  };
}
