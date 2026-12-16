import { readFileSync } from 'node:fs';
import { executeInDirectory } from './coding-tools.ts';

try {
  const { name, args, callId } = JSON.parse(readFileSync(0, 'utf8'));
  const result = await executeInDirectory('/workspace', name, args, callId, new AbortController().signal);
  process.stdout.write(JSON.stringify({ result }));
} catch (error) {
  process.stdout.write(JSON.stringify({ error: error.message }));
}
