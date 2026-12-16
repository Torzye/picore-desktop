import path from 'node:path';

// The vendored tools use these DSH service contracts. PiCore owns registration and approval.
export const defineTool = (tool) => tool;
export const FsTargetKey = (value) => value;
export const FsVersion = (value) => value;
export class FileSystem {}
export class HarnessError extends Error {
  constructor(message, code, options) {
    super(message, options);
    this.code = code;
  }
}
export class FsError extends HarnessError {}
export const TOOL_ABORTED = 'TOOL_ABORTED';
export const DSH_ENV_PREFIX = 'DSH_';
export const canonicalPath = (value) => path.resolve(value);
export const ESCALATION_TARGETS = [];
export function approveEscalation() {
  throw Error('工具提权由 PiCore 审批处理。');
}
export function validateEscalationArgs(permissions, justification) {
  if (permissions !== undefined || justification !== undefined) approveEscalation();
}
export const sandboxDenialMarker = (mode) => `[sandbox: file access denied under ${mode} mode]`;
export const escalationHintMarker = () => '';
export function parseExitStatus(text) {
  const marker = /(?:^|\n)\[exit code: (\d+)\]$/u.exec(text);
  return { body: marker ? text.slice(0, marker.index) : text, exitCode: marker ? Number(marker[1]) : 0 };
}
