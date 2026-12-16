import { isCliEngine } from '../../shared/cli-providers.ts';
import { runPi } from '../pi-driver.ts';
import { runCodex } from '../codex-driver.ts';
import { runExternalCli } from './external.ts';
import { withAppMcp } from '../app-mcp.ts';

export function runDriver(runtime, turn, signal) {
  if (turn.engine === 'pi') return runPi(runtime, turn, signal);
  if (turn.engine === 'codex') return withAppMcp(runtime, turn, signal,
    (apps) => runCodex(runtime, turn, signal, apps));
  if (isCliEngine(turn.engine)) return runExternalCli(runtime, turn, signal);
  throw Error('运行引擎无效');
}
