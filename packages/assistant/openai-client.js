// Client for any server with an OpenAI-compatible /v1 API: vLLM, Ollama, LM Studio,
// llama.cpp, Hermes Agent... No DOM and no Node APIs besides fetch().

export class ModelError extends Error {
  /** @param {'config'|'network'|'http'|'output'} kind */
  constructor(kind, message) { super(message); this.kind = kind; }
}

/** "http://host:5050" and ".../v1/chat/completions" both become "http://host:5050/v1". Null when it is not a web address. */
export function cleanBaseUrl(raw) {
  let u;
  try { u = new URL(String(raw || '').trim()); } catch { return null; }
  if (!['http:', 'https:'].includes(u.protocol) || u.username || u.password) return null;
  const path = u.pathname.replace(/\/(chat\/completions|models)\/?$/, '').replace(/\/+$/, '');
  return u.origin + (path || '/v1');
}

/** Small models like to wrap JSON in fences or put their thoughts in front of it. */
export function extractJSON(text) {
  const s = String(text ?? '').replace(/<think>[\s\S]*?<\/think>/g, '').trim();
  for (const t of [s, s.slice(s.indexOf('{'), s.lastIndexOf('}') + 1)]) {
    try { const v = JSON.parse(t); if (v && typeof v === 'object') return v; } catch { /* try the next */ }
  }
  throw new ModelError('output', '模型的回覆不是約定的格式');
}

export function createClient({ baseUrl, model, apiKey, fetch: f = globalThis.fetch, timeout = 60000 }) {
  const base = cleanBaseUrl(baseUrl);

  async function call(path, body, ms = timeout) {
    if (!base) throw new ModelError('config', '還沒設定模型位址');
    let res, text;
    try {
      res = await f(base + path, {
        method: body ? 'POST' : 'GET', signal: AbortSignal.timeout(ms), redirect: 'error',
        headers: { ...(body && { 'Content-Type': 'application/json' }), ...(apiKey && { Authorization: `Bearer ${apiKey}` }) },
        body: body && JSON.stringify(body),
      });
      text = await res.text();
    } catch (e) {
      throw new ModelError('network', e?.name === 'TimeoutError' ? '模型太久沒有回應' : '連不上模型伺服器');
    }
    if (!res.ok) {
      const e = new ModelError('http', `模型伺服器回報錯誤（HTTP ${res.status}）`);
      e.status = res.status;
      throw e;
    }
    try { return JSON.parse(text); } catch { throw new ModelError('output', '模型伺服器的回覆不是 JSON'); }
  }

  const models = async () => ((await call('/models', null, 10000)).data || []).map(m => m.id).filter(id => typeof id === 'string');
  let first; // used when no model is chosen

  /** One question, one JSON answer that should match the schema. The caller still has to check it. */
  async function json({ system, user, schema }) {
    const name = model || (first ||= (await models())[0]);
    if (!name) throw new ModelError('config', '伺服器上沒有可用的模型');
    const body = { model: name, temperature: 0, max_tokens: 3000, messages: [{ role: 'system', content: system }, { role: 'user', content: user }] };
    const extras = {
      response_format: { type: 'json_schema', json_schema: { name: 'commands', strict: true, schema } },
      chat_template_kwargs: { enable_thinking: false }, // vLLM: answer at once
    };
    let r;
    try { r = await call('/chat/completions', { ...body, ...extras }); }
    catch (e) {
      if (e.status !== 400 && e.status !== 422) throw e;
      r = await call('/chat/completions', body); // a server that does not know the extras
    }
    const c = r.choices?.[0];
    if (c?.finish_reason === 'length') throw new ModelError('output', '內容太長，模型沒有說完');
    return extractJSON(c?.message?.content);
  }

  return { models, json };
}
