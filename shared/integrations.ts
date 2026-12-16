export const integrations = {
  github: { name: 'GitHub', description: '查看授权账号、仓库、文件和拉取请求', tools: [
    'GITHUB_SEARCH_REPOSITORIES', 'GITHUB_LIST_PULL_REQUESTS',
    'GITHUB_GET_THE_AUTHENTICATED_USER', 'GITHUB_LIST_REPOSITORIES_FOR_THE_AUTHENTICATED_USER',
    'GITHUB_GET_REPOSITORY_CONTENT',
  ] },
  googledrive: { name: 'Google Drive', description: '搜索云端文件', tools: ['GOOGLEDRIVE_FIND_FILE'] },
  googledocs: { name: 'Google Docs', description: '读取文档', tools: ['GOOGLEDOCS_GET_DOCUMENT_BY_ID'] },
  googlesheets: { name: 'Google Sheets', description: '读取电子表格', tools: ['GOOGLESHEETS_BATCH_GET'] },
  googlecalendar: { name: 'Google Calendar', description: '查看日程', tools: ['GOOGLECALENDAR_EVENTS_LIST'] },
  gmail: { name: 'Gmail', description: '查询邮件', tools: ['GMAIL_FETCH_EMAILS'] },
};

export const isIntegrationTool = (name) => Object.keys(integrations).some((app) => name.startsWith(`app_${app}_`));
export const isLocalControlTool = (name) => name.startsWith('local_browser_') || name.startsWith('local_desktop_');
export const isExternalTool = (name) =>
  name.startsWith('mcp_') || (name.startsWith('app_') && name !== 'app_create') || isLocalControlTool(name);
export const isHostedMcpTool = (name) => isIntegrationTool(name) || isLocalControlTool(name) || name === 'shared_skill_read';
export const supportsAppTools = (engine) => ['pi', 'codex', 'dsh', 'claude', 'cursor'].includes(engine);
