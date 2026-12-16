export const piPermissionModes = {
  strict: '请求批准',
  supervised: '按风险审批',
  'workspace-auto': '完全访问',
  'read-only': '只读',
};
export const piComposerModes = [
  { id: 'strict', detail: '浏览网站、写文件和执行操作时先询问。' },
  { id: 'supervised', detail: '可直接查阅公开网页和文件，修改或交互时询问。' },
  { id: 'workspace-auto', detail: '自动批准 Bot 工作区写入和后台浏览器操作。' },
];

export function piPermissionMode(store, workspace, botId) {
  const mode = store.setting(workspace, 'piPermission:' + botId);
  return Object.hasOwn(piPermissionModes, mode) ? mode : 'supervised';
}
