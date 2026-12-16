import { apiPresets } from '../shared/api-providers.ts';

const nonChat =
  /embedding|rerank|moderation|whisper|speech|transcri|realtime|(?:^|[-/])tts(?:-|$)|(?:^|[-/])image(?:-|$)|(?:^|[-/])audio(?:-|$)|(?:^|[-/])video(?:-|$)|dall-e|imagen|diffusion|pixtral-embed/i;

export async function discoverPreset(id, key) {
  const preset = apiPresets[id];
  const headers =
    id === 'anthropic'
      ? { 'x-api-key': key, 'anthropic-version': '2023-06-01' }
      : id === 'gemini'
        ? { 'x-goog-api-key': key }
        : { authorization: 'Bearer ' + key };
  const signal = AbortSignal.timeout(18000);
  async function request(url, body) {
    let response;
    try {
      response = await fetch(url, {
        headers: { ...headers, ...(body ? { 'content-type': 'application/json' } : {}) },
        redirect: 'error',
        signal,
        ...(body ? { method: 'POST', body: JSON.stringify(body) } : {}),
      });
    } catch {
      throw Error('无法连接厂商 API，请检查宿主网络后重试。');
    }
    if (!response.ok) {
      await response.body?.cancel();
      if ([401, 403].includes(response.status))
        throw Error('厂商拒绝了密钥，请检查 Key、区域和权限。');
      if ([402, 429].includes(response.status))
        throw Error('厂商额度不足或触发限流，请在厂商控制台检查。');
      throw Error('厂商 API 返回 HTTP ' + response.status);
    }
    let size = 0;
    const chunks = [];
    for await (const chunk of response.body) {
      size += chunk.length;
      if (size > 4_000_000) throw Error('厂商模型目录过大。');
      chunks.push(chunk);
    }
    try {
      return JSON.parse(Buffer.concat(chunks).toString('utf8'));
    } catch {
      throw Error('厂商 API 未返回有效数据。');
    }
  }
  if (preset.probe) {
    const result = await request(preset.baseUrl + '/chat/completions', {
      model: preset.probe,
      messages: [{ role: 'user', content: 'Reply OK.' }],
      max_tokens: 16,
    });
    if (!result.choices?.length) throw Error('厂商未确认模型可用，请检查账号额度和模型权限。');
    return { models: [preset.probe], limits: {} };
  }
  if (id === 'openrouter') {
    const identity = await request(preset.baseUrl + '/key');
    if (!identity.data || identity.data.disabled) throw Error('OpenRouter 密钥不可用。');
  }
  const url =
    id === 'gemini'
      ? 'https://generativelanguage.googleapis.com/v1beta/models?pageSize=100'
      : preset.baseUrl + '/models' + (id === 'anthropic' ? '?limit=100' : '');
  const result = await request(url);
  const entries =
    id === 'gemini'
      ? (result.models || [])
          .filter((row) => row.supportedGenerationMethods?.includes('generateContent'))
          .map((row) => ({
            id: row.name?.replace(/^models\//, ''),
            max_input_tokens: row.inputTokenLimit,
            max_output_tokens: row.outputTokenLimit,
          }))
      : result.data;
  if (!Array.isArray(entries)) throw Error('厂商未返回有效的模型目录。');
  const models = [
    ...new Set(
      entries
        .filter((row) => {
          const name = row?.id;
          const outputs = row?.architecture?.output_modalities;
          return (
            typeof name === 'string' &&
            name.length <= 200 &&
            !nonChat.test(name) &&
            row.active !== false &&
            row.status !== 'offline' &&
            (!outputs || outputs.includes('text')) &&
            (preset.models?.test(name) ?? true)
          );
        })
        .map((row) => row.id),
    ),
  ];
  if (!models.length) throw Error('此账号没有返回可用的对话模型。');
  const preferred = models.includes(preset.preferred)
    ? preset.preferred
    : (id === 'anthropic' ? models.find((model) => model.includes('sonnet')) : null) || models[0];
  const selected = [preferred, ...models.filter((model) => model !== preferred)].slice(0, 101);
  const limits = Object.fromEntries(selected.flatMap((model) => {
    const row = entries.find((entry) => entry?.id === model);
    const tokenCount = (value) => Number.isSafeInteger(value) && value > 0 ? value : undefined;
    const limit = {
      totalWindow: tokenCount(row?.top_provider?.context_length ?? row?.context_window ?? row?.context_length),
      maxInputTokens: tokenCount(row?.max_input_tokens),
      maxOutputTokens: tokenCount(row?.top_provider?.max_completion_tokens ?? row?.max_output_tokens),
    };
    return Object.values(limit).some(Boolean) ? [[model, limit]] : [];
  }));
  return { models: selected, limits };
}
