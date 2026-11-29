'use strict';

/**
 * Test 角色 A09 关键动态用例（不是 Dev 的实现文件）：
 * - mock 模式 health/build_id/version、1 篇上传→分析→done、GET task、SSE 快照；
 * - 英文 fixture evidence.quote_zh 非空；
 * - slow stub 下 0.5s 停止 → partial、≤120s、stub /count 不再增加；
 * - 同一 AGM_DATA_DIR 第二实例 → E_INSTANCE，第一实例仍健康；
 * - 占用 AGM_PORT → E_PORT。
 *
 * 运行（项目根或 06-MVP 均可；需要 tests/stub-llm.js 与 06-MVP/tests/fixtures）：
 *   node tests/a09-dynamic.js
 *   cd 06-MVP && node ../tests/a09-dynamic.js
 *
 * 输出 PASS/FAIL 行；失败时退出码 1。脚本只监听 127.0.0.1 并使用临时目录。
 */

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const net = require('node:net');
const http = require('node:http');
const { spawn } = require('node:child_process');

const ROOT = path.join(__dirname, '..', '06-MVP');
const FIXTURES = path.join(ROOT, 'tests', 'fixtures');
const STUB = path.join(__dirname, 'stub-llm.js');
const BUILD_FILE = path.join(ROOT, 'build.json');

const results = [];
const tempDirs = [];

function check(name, condition, detail = '') {
  const ok = Boolean(condition);
  let text = detail;
  if (detail && typeof detail !== 'string') {
    try {
      text = JSON.stringify(detail);
    } catch {
      text = String(detail);
    }
  }
  results.push({ name, ok });
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${ok || !text ? '' : ` :: ${text}`}`);
  return ok;
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function makeTemp(prefix) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `agm-a09-${prefix}-`));
  tempDirs.push(dir);
  return dir;
}

function getFreePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.unref();
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const port = server.address().port;
      server.close(() => resolve(port));
    });
  });
}

async function waitFor(fn, timeoutMs = 20000, intervalMs = 100) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const value = await fn();
      if (value) return value;
    } catch {
      /* 继续等待 */
    }
    await sleep(intervalMs);
  }
  throw new Error(`等待超时（${timeoutMs}ms）`);
}

function readUrl(dataDir) {
  try {
    return fs.readFileSync(path.join(dataDir, 'url.txt'), 'utf8').trim();
  } catch {
    return '';
  }
}

function readStartupError(dataDir) {
  try {
    return fs.readFileSync(path.join(dataDir, 'startup-error.txt'), 'utf8').trim();
  } catch {
    return '';
  }
}

async function waitForServer(dataDir, child, timeoutMs = 20000) {
  try {
    return await waitFor(() => readUrl(dataDir), timeoutMs);
  } catch {
    throw new Error(
      `服务未就绪：${readStartupError(dataDir) || (child && child.err) || (child && child.out) || '无 url.txt'}`
    );
  }
}

function spawnServer({ dataDir, port, mock, appData }) {
  const env = {
    ...process.env,
    AGM_DATA_DIR: dataDir,
    AGM_PORT: String(port),
    AGM_NO_BROWSER: '1',
    APPDATA: appData
  };
  if (mock) env.MOCK_LLM = '1';
  else delete env.MOCK_LLM;
  const child = spawn(process.execPath, ['server.js'], {
    cwd: ROOT,
    env,
    stdio: ['ignore', 'pipe', 'pipe']
  });
  child.out = '';
  child.err = '';
  child.stdout.on('data', (chunk) => { child.out += chunk.toString(); });
  child.stderr.on('data', (chunk) => { child.err += chunk.toString(); });
  return child;
}

function spawnStub({ port, mode, key }) {
  const child = spawn(process.execPath, [STUB], {
    cwd: ROOT,
    env: {
      ...process.env,
      STUB_PORT: String(port),
      STUB_MODE: mode,
      STUB_KEY: key || ''
    },
    stdio: ['ignore', 'pipe', 'pipe']
  });
  child.out = '';
  child.err = '';
  child.stdout.on('data', (chunk) => { child.out += chunk.toString(); });
  child.stderr.on('data', (chunk) => { child.err += chunk.toString(); });
  return child;
}

function waitExit(child, timeoutMs = 10000) {
  if (!child) return Promise.resolve({ code: null, signal: null, missing: true });
  if (child.exitCode !== null) return Promise.resolve({ code: child.exitCode, signal: child.signalCode });
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve({ timeout: true }), timeoutMs);
    child.once('exit', (code, signal) => {
      clearTimeout(timer);
      resolve({ code, signal });
    });
  });
}

async function kill(child) {
  if (!child || child.exitCode !== null) return;
  try {
    child.kill();
  } catch {
    /* 忽略 */
  }
  await sleep(500);
  if (child.exitCode === null) {
    try {
      child.kill('SIGKILL');
    } catch {
      /* 忽略 */
    }
  }
}

async function fetchJson(url, options) {
  const res = await fetch(url, options);
  const text = await res.text();
  let data = null;
  try {
    data = JSON.parse(text);
  } catch {
    data = { raw: text };
  }
  return { res, data, text };
}

async function getCsrf(base) {
  const res = await fetch(`${base}/`);
  const html = await res.text();
  const match = /<meta name="csrf-token" content="([^"]+)">/.exec(html);
  if (!match) throw new Error('首页没有 CSRF meta');
  return match[1];
}

async function createTask(base, csrf) {
  const { res, data } = await fetchJson(`${base}/api/tasks`, {
    method: 'POST',
    headers: { 'X-CSRF-Token': csrf }
  });
  if (res.status !== 201) throw new Error(`创建任务失败 HTTP ${res.status}: ${JSON.stringify(data)}`);
  return data.task.id;
}

async function upload(base, csrf, taskId, fixture) {
  const filePath = path.join(FIXTURES, fixture);
  if (!fs.existsSync(filePath)) throw new Error(`缺少 fixture: ${filePath}`);
  const form = new FormData();
  form.append('files', new Blob([fs.readFileSync(filePath)], { type: 'application/pdf' }), fixture);
  return fetchJson(`${base}/api/tasks/${taskId}/files`, {
    method: 'POST',
    headers: { 'X-CSRF-Token': csrf },
    body: form
  });
}

async function analyze(base, csrf, taskId) {
  return fetchJson(`${base}/api/tasks/${taskId}/analyze`, {
    method: 'POST',
    headers: { 'X-CSRF-Token': csrf }
  });
}

async function getTask(base, taskId) {
  const { res, data } = await fetchJson(`${base}/api/tasks/${taskId}`);
  if (res.status !== 200) throw new Error(`GET task HTTP ${res.status}: ${JSON.stringify(data)}`);
  return data;
}

async function waitTerminal(base, taskId, timeoutMs = 120000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const data = await getTask(base, taskId);
    if (data && data.task && ['done', 'partial', 'failed'].includes(data.task.status)) {
      return data;
    }
    await sleep(300);
  }
  throw new Error(`等待终态超时（${timeoutMs}ms）`);
}

async function stopTask(base, csrf, taskId) {
  return fetchJson(`${base}/api/tasks/${taskId}/stop`, {
    method: 'POST',
    headers: { 'X-CSRF-Token': csrf }
  });
}

async function saveConfig(base, csrf, config) {
  return fetchJson(`${base}/api/config`, {
    method: 'POST',
    headers: { 'X-CSRF-Token': csrf, 'Content-Type': 'application/json' },
    body: JSON.stringify(config)
  });
}

async function getStubCount(stubBase) {
  const { data } = await fetchJson(`${stubBase}/count`);
  return data.count;
}

async function sseSnapshot(base, taskId, timeoutMs = 5000) {
  const events = [];
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(`${base}/api/tasks/${taskId}/events`, { signal: controller.signal });
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      let index;
      while ((index = buffer.indexOf('\n\n')) >= 0) {
        const block = buffer.slice(0, index);
        buffer = buffer.slice(index + 2);
        let event = 'message';
        const dataLines = [];
        for (const line of block.split('\n')) {
          if (line.startsWith('event:')) event = line.slice(6).trim();
          else if (line.startsWith('data:')) dataLines.push(line.slice(5).trim());
        }
        if (!dataLines.length) continue;
        let data = null;
        try {
          data = JSON.parse(dataLines.join('\n'));
        } catch {
          data = null;
        }
        events.push({ event, data });
        if (events.some((e) => e.event === 'task') && events.some((e) => e.event === 'progress')) {
          return events;
        }
      }
    }
    return events;
  } catch {
    return events;
  } finally {
    clearTimeout(timer);
    try {
      controller.abort();
    } catch {
      /* 忽略 */
    }
  }
}

async function main() {
  if (!fs.existsSync(STUB)) throw new Error(`缺少 stub 脚本：${STUB}`);
  if (!fs.existsSync(BUILD_FILE)) throw new Error(`缺少 build.json：${BUILD_FILE}`);
  if (!fs.existsSync(FIXTURES)) throw new Error(`缺少 fixtures 目录：${FIXTURES}`);
  const build = JSON.parse(fs.readFileSync(BUILD_FILE, 'utf8'));

  let mockServer = null;
  let slowServer = null;
  let stub = null;
  let secondChild = null;
  let portChild = null;
  let blocker = null;

  try {
    /* ---------- 1. mock：health / 1 篇 / SSE 快照 / 英文 quote_zh ---------- */
    const mockData = makeTemp('mock-data');
    const mockApp = makeTemp('mock-appdata');
    const mockPort = await getFreePort();
    mockServer = spawnServer({ dataDir: mockData, port: mockPort, mock: true, appData: mockApp });
    const mockBase = await waitForServer(mockData, mockServer);
    const mockCsrf = await getCsrf(mockBase);

    const health = (await fetchJson(`${mockBase}/api/health`)).data;
    check('health.ok', health && health.ok === true, health);
    check('health.build_id', health && health.build_id === build.build_id, health);
    check('health.version', health && health.version === build.version, health);
    check('health.mock', health && health.mock === true, health);

    const mockTask = await createTask(mockBase, mockCsrf);
    const mockUp = await upload(mockBase, mockCsrf, mockTask, '02-english-contradiction.pdf');
    check(
      '上传 1 篇正常 fixture 解析成功',
      mockUp.res.status === 200 &&
        mockUp.data &&
        Array.isArray(mockUp.data.papers) &&
        mockUp.data.papers[0] &&
        mockUp.data.papers[0].status === 'parsed',
      mockUp.data
    );

    const mockAnalyze = await analyze(mockBase, mockCsrf, mockTask);
    check('analyze 返回 202', mockAnalyze.res.status === 202, mockAnalyze.data);
    const mockTerminal = await waitTerminal(mockBase, mockTask);
    check('1 篇分析 done', mockTerminal.task && mockTerminal.task.status === 'done', mockTerminal.task);
    check(
      '1 篇 counts total=1/parsed=1',
      mockTerminal.task &&
        mockTerminal.task.counts &&
        mockTerminal.task.counts.total === 1 &&
        mockTerminal.task.counts.parsed === 1,
      mockTerminal.task && mockTerminal.task.counts
    );

    const refreshed = await getTask(mockBase, mockTask);
    check('刷新 GET task 返回 done', refreshed.task && refreshed.task.status === 'done', refreshed.task);

    const sse = await sseSnapshot(mockBase, mockTask);
    check(
      '新建 SSE 连接收到 task 快照',
      sse.some((e) => e.event === 'task' && e.data && e.data.task && e.data.task.id === mockTask),
      sse
    );
    check('新建 SSE 连接收到 progress 快照', sse.some((e) => e.event === 'progress'), sse);

    const mockResult = (await fetchJson(`${mockBase}/api/tasks/${mockTask}/result`)).data;
    const englishEvidence = (mockResult.evidence || []).find(
      (e) => !/[㐀-鿿]/.test(String(e.quote || '')) && String(e.quote_zh || '').trim()
    );
    check('英文 fixture 至少 1 条 evidence.quote_zh 非空', Boolean(englishEvidence), {
      evidenceCount: (mockResult.evidence || []).length
    });

    /* ---------- 2. slow stub：停止 → partial，/count 不再增加 ---------- */
    const stubPort = await getFreePort();
    stub = spawnStub({ port: stubPort, mode: 'slow', key: 'testkey-1234567890' });
    const stubBase = `http://127.0.0.1:${stubPort}`;
    await waitFor(async () => {
      const res = await fetch(`${stubBase}/count`);
      return res.ok;
    }, 10000);

    const slowData = makeTemp('slow-data');
    const slowApp = makeTemp('slow-appdata');
    const slowPort = await getFreePort();
    slowServer = spawnServer({ dataDir: slowData, port: slowPort, mock: false, appData: slowApp });
    const slowBase = await waitForServer(slowData, slowServer);
    const slowCsrf = await getCsrf(slowBase);
    const saved = await saveConfig(slowBase, slowCsrf, {
      provider: 'custom',
      baseUrl: `${stubBase}/v1`,
      model: 'stub-model',
      apiKey: 'testkey-1234567890'
    });
    check(
      '保存本地 stub 配置',
      saved.res.status === 200 && saved.data && saved.data.ok === true &&
        saved.data.config && saved.data.config.configured === true,
      saved.data
    );

    const slowTask = await createTask(slowBase, slowCsrf);
    const slowUp = await upload(slowBase, slowCsrf, slowTask, '01-chinese-multipage.pdf');
    check(
      'slow 场景上传解析成功',
      slowUp.res.status === 200 &&
        slowUp.data && slowUp.data.papers && slowUp.data.papers[0] &&
        slowUp.data.papers[0].status === 'parsed',
      slowUp.data
    );
    const slowAnalyze = await analyze(slowBase, slowCsrf, slowTask);
    check('slow 场景 analyze 返回 202', slowAnalyze.res.status === 202, slowAnalyze.data);

    await sleep(500);
    const stopResponse = await stopTask(slowBase, slowCsrf, slowTask);
    check('停止请求返回 200', stopResponse.res.status === 200, stopResponse.data);
    const afterStop = await getTask(slowBase, slowTask);
    check(
      '停止后状态为 stopping/partial',
      (stopResponse.data && stopResponse.data.status === 'stopping') ||
        (afterStop.task && ['stopping', 'partial'].includes(afterStop.task.status)),
      { stop: stopResponse.data, task: afterStop.task }
    );

    const slowTerminal = await waitTerminal(slowBase, slowTask, 120000);
    check('停止后 ≤120s 内 partial', slowTerminal.task && slowTerminal.task.status === 'partial', slowTerminal.task);
    check(
      '停止后 error_message 含「停止」',
      slowTerminal.task && String(slowTerminal.task.error_message || '').includes('停止'),
      slowTerminal.task && slowTerminal.task.error_message
    );

    const countAfterStop = await getStubCount(stubBase);
    await sleep(1000);
    const countLater = await getStubCount(stubBase);
    check('停止后 stub /count 不再增加', countLater === countAfterStop, {
      countAfterStop,
      countLater
    });

    /* ---------- 3. 同一 AGM_DATA_DIR 第二实例 → E_INSTANCE ---------- */
    const secondPort = await getFreePort();
    secondChild = spawnServer({
      dataDir: mockData,
      port: secondPort,
      mock: true,
      appData: mockApp
    });
    const secondExit = await waitExit(secondChild, 10000);
    check('第二实例退出（未超时）', secondExit.timeout !== true, secondExit);
    check('第二实例退出码 0', secondExit.code === 0, secondExit);
    const instanceError = readStartupError(mockData);
    check('startup-error 含 E_INSTANCE', instanceError.includes('E_INSTANCE'), instanceError);
    const healthAfterSecond = (await fetchJson(`${mockBase}/api/health`)).data;
    check('第一实例 health 仍 200/ok', healthAfterSecond && healthAfterSecond.ok === true, healthAfterSecond);

    /* ---------- 4. 占用 AGM_PORT → E_PORT ---------- */
    const occupiedPort = await getFreePort();
    blocker = http.createServer((req, res) => res.end('blocked'));
    await new Promise((resolve, reject) => {
      blocker.once('error', reject);
      blocker.listen(occupiedPort, '127.0.0.1', resolve);
    });
    const portData = makeTemp('port-data');
    const portApp = makeTemp('port-appdata');
    portChild = spawnServer({
      dataDir: portData,
      port: occupiedPort,
      mock: true,
      appData: portApp
    });
    const portExit = await waitExit(portChild, 10000);
    check('占用端口时进程退出（未超时）', portExit.timeout !== true, portExit);
    check('占用端口时退出码 1', portExit.code === 1, portExit);
    const portError = readStartupError(portData);
    check('startup-error 含 E_PORT', portError.includes('E_PORT'), portError);
    await new Promise((resolve) => blocker.close(resolve));
    blocker = null;
  } catch (err) {
    check('a09-dynamic 执行完成', false, err && err.stack ? err.stack : String(err));
  } finally {
    await kill(secondChild);
    await kill(portChild);
    await kill(slowServer);
    await kill(stub);
    await kill(mockServer);
    if (blocker) {
      await new Promise((resolve) => blocker.close(resolve));
      blocker = null;
    }
    for (const dir of tempDirs) {
      try {
        fs.rmSync(dir, { recursive: true, force: true });
      } catch {
        /* 忽略清理失败 */
      }
    }
  }

  const failed = results.filter((item) => !item.ok);
  console.log(`\nA09 DYNAMIC: ${results.length - failed.length} passed, ${failed.length} failed`);
  if (failed.length) {
    console.log('FAILED:', failed.map((item) => item.name).join('; '));
  }
  process.exitCode = failed.length ? 1 : 0;
}

main().catch((err) => {
  console.error('A09 DYNAMIC ERROR:', err && err.stack ? err.stack : err);
  process.exitCode = 1;
});
