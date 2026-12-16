export const cliProviders = {
  codex: { name: 'Codex CLI', short: 'Codex', brand: 'openai', protocol: 'App Server' },
  claude: {
    name: 'Claude Code',
    short: 'Claude',
    brand: 'claude',
    protocol: 'Stream JSON',
    docs: 'https://code.claude.com/docs/en/cli-reference',
  },
  grok: {
    name: 'Grok Build',
    short: 'Grok',
    brand: 'x',
    protocol: 'ACP',
    docs: 'https://docs.x.ai/build/cli/headless-scripting',
  },
  antigravity: {
    name: 'Antigravity',
    short: 'Google',
    brand: 'googlegemini',
    protocol: 'ACP',
    docs: 'https://antigravity.google/docs/cli/acp/',
  },
  dsh: {
    name: 'DeepSeek Harness (DSH)',
    short: 'DSH',
    brand: 'deepseek',
    protocol: 'ACP',
    docs: 'https://deepseek-harness.github.io/deepseek-harness/en/reference/',
  },
  cursor: {
    name: 'Cursor CLI',
    short: 'Cursor',
    protocol: 'ACP',
    docs: 'https://cursor.com/docs/cli/acp',
  },
  kimi: {
    name: 'Kimi Code CLI',
    short: 'Kimi',
    protocol: 'Stream JSON / ACP',
    docs: 'https://moonshotai.github.io/kimi-code/en/reference/kimi-command.html',
  },
  'pi-agent': {
    name: 'Pi Agent CLI',
    short: 'Pi Agent',
    protocol: 'Pi RPC',
    docs: 'https://docs.pi.dev/latest/cli',
  },
};

export const isCliEngine = (engine) => Object.hasOwn(cliProviders, engine);
