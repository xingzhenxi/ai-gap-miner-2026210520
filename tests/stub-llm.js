'use strict';
const http = require('http');
const port = Number(process.env.STUB_PORT || 33123);
const mode = process.env.STUB_MODE || 'ok';
const key = process.env.STUB_KEY || '';
let chatCount = 0;

function send(res, status, payload, headers = {}) {
  const body = typeof payload === 'string' ? payload : JSON.stringify(payload);
  res.writeHead(status, { 'Content-Type': 'application/json', ...headers });
  res.end(body);
}
function userContent(body) {
  try {
    const input = JSON.parse(body);
    const msg = (input.messages || []).find((m) => m.role === 'user');
    return msg ? String(msg.content || '') : '';
  } catch {
    return '';
  }
}
function extractFrom(text) {
  let input;
  try { input = JSON.parse(text); } catch { return { fields: {} }; }
  const pages = Array.isArray(input.pages) ? input.pages : [];
  const fields = {};
  const first = (pages[0] && String(pages[0].text || '').split('\n').find((l) => l.trim().length >= 4)) || null;
  if (first) fields.title = { value: first, quote: first, page: pages[0].page, quote_zh: null };
  for (const page of pages) {
    for (const line of String(page.text || '').split('\n')) {
      const s = line.trim();
      if (!s) continue;
      if (/未来研究|Future research/i.test(s)) {
        fields.future_research = { value: s, quote: s, page: page.page, quote_zh: '该句提出未来研究方向。' };
        break;
      }
    }
  }
  return { fields };
}
function reply(content, usage = 100) {
  return { choices: [{ message: { content } }], usage: { total_tokens: usage } };
}

const server = http.createServer((req, res) => {
  const url = req.url || '';
  if (url === '/count') { send(res, 200, { count: chatCount }); return; }
  if (url.endsWith('/models')) {
    if (mode === 'auth') { send(res, 401, `invalid api key ${key}`); return; }
    if (mode === 'rate') { send(res, 429, 'rate limited'); return; }
    if (mode === 'hang') { return; }
    if (mode === 'models404') { send(res, 404, 'not found'); return; }
    send(res, 200, { data: [{ id: 'stub-model' }] });
    return;
  }
  if (url.endsWith('/chat/completions')) {
    let body = '';
    req.on('data', (d) => { body += d; });
    req.on('end', () => {
      chatCount += 1;
      const content = userContent(body);
      const out = JSON.stringify(extractFrom(content));
      if (mode === 'slow') {
        setTimeout(() => send(res, 200, reply(out)), 3000);
        return;
      }
      if (mode === 'auth') { send(res, 401, `invalid api key ${key}`); return; }
      if (mode === 'rate') { send(res, 429, 'rate limited'); return; }
      if (mode === 'server500') { send(res, 500, `server error ${key}`); return; }
      if (mode === 'invalid-always') { send(res, 200, reply('not a json')); return; }
      if (mode === 'invalid-then-valid') {
        send(res, 200, reply(chatCount === 1 ? 'not a json' : out));
        return;
      }
      if (mode === 'usage-high') { send(res, 200, reply(out, 2000000)); return; }
      if (mode === 'echo-key') {
        const auth = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '');
        const parsed = JSON.parse(out);
        if (parsed.fields && parsed.fields.title) parsed.fields.title.value = `KEY=${auth}`;
        send(res, 200, reply(JSON.stringify(parsed)));
        return;
      }
      send(res, 200, reply(out));
    });
    return;
  }
  send(res, 404, 'not found');
});
server.listen(port, '127.0.0.1', () => console.log(`stub ${mode} on 127.0.0.1:${port}`));
