'use strict';

/**
 * 开发冒烟脚本（不是验收用例）：
 * MOCK_LLM=1 + 合成 PDF → 上传 → 分析 → 结果 → 证据页码/offset → PDF 端点 → SSE。
 *
 * 用法：node scripts/make-fixtures.js && node scripts/smoke.js
 * 或：npm run smoke（若 fixtures 已生成）
 */

const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const net = require('node:net');
const { spawn } = require('node:child_process');

const ROOT = path.join(__dirname, '..');
const FIXTURES = path.join(ROOT, 'tests', 'fixtures');
const MANIFEST = path.join(FIXTURES, 'manifest.json');
const { normalizeText } = require('../lib/pdf');

const failures = [];
const notes = [];

function check(condition, message) {
  if (condition) {
    notes.push(`PASS ${message}`);
    return true;
  }
  failures.push(message);
  notes.push(`FAIL ${message}`);
  return false;
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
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

async function waitForFile(file, timeoutMs) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      if (fs.existsSync(file)) return true;
    } catch {
      /* 忽略 */
    }
    await sleep(100);
  }
  return false;
}

async function readJsonResponse(res) {
  const text = await res.text();
  try {
    return JSON.parse(text);
  } catch {
    return { raw: text };
  }
}

function parseSseBlock(block) {
  const lines = block.split('\n');
  let event = 'message';
  const dataLines = [];
  for (const line of lines) {
    if (line.startsWith('event:')) event = line.slice(6).trim();
    else if (line.startsWith('data:')) dataLines.push(line.slice(5).trim());
  }
  if (!dataLines.length) return null;
  let data = null;
  try {
    data = JSON.parse(dataLines.join('\n'));
  } catch {
    data = null;
  }
  return { event, data };
}

async function consumeSse(response, events, controller) {
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      let index;
      while ((index = buffer.indexOf('\n\n')) >= 0) {
        const block = buffer.slice(0, index);
        buffer = buffer.slice(index + 2);
        const parsed = parseSseBlock(block);
        if (parsed) events.push(parsed);
      }
    }
  } catch {
    /* abort 或断线 */
  } finally {
    try { controller.abort(); } catch { /* 忽略 */ }
  }
}

async function waitForSseEvent(events, name, timeoutMs) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (events.some((event) => event.event === name)) return true;
    await sleep(100);
  }
  return false;
}

async function waitForTerminal(baseUrl, taskId, timeoutMs) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const res = await fetch(`${baseUrl}/api/tasks/${taskId}`);
    const data = await readJsonResponse(res);
    if (data && data.task) {
      const status = data.task.status;
      if (['done', 'partial', 'failed'].includes(status)) {
        return { data, elapsedMs: Date.now() - start };
      }
    }
    await sleep(300);
  }
  throw new Error('分析等待超时（120 秒）');
}

async function main() {
  if (!fs.existsSync(MANIFEST)) {
    throw new Error('缺少 tests/fixtures/manifest.json；请先运行 node scripts/make-fixtures.js');
  }
  const manifest = JSON.parse(fs.readFileSync(MANIFEST, 'utf8'));
  const build = JSON.parse(fs.readFileSync(path.join(ROOT, 'build.json'), 'utf8'));
  const dataDir = path.join(os.tmpdir(), `ai-gap-miner-smoke-${process.pid}-${Date.now()}`);
  fs.mkdirSync(dataDir, { recursive: true });
  const port = await getFreePort();
  const baseUrl = `http://127.0.0.1:${port}`;
  const server = spawn(process.execPath, ['server.js'], {
    cwd: ROOT,
    env: {
      ...process.env,
      MOCK_LLM: '1',
      AGM_DATA_DIR: dataDir,
      AGM_PORT: String(port),
      AGM_NO_BROWSER: '1'
    },
    stdio: ['ignore', 'pipe', 'pipe']
  });
  let serverOut = '';
  let serverErr = '';
  server.stdout.on('data', (chunk) => { serverOut += chunk.toString(); });
  server.stderr.on('data', (chunk) => { serverErr += chunk.toString(); });

  let sseController = null;
  try {
    if (!await waitForFile(path.join(dataDir, 'url.txt'), 20000)) {
      const startupError = path.join(dataDir, 'startup-error.txt');
      const reason = fs.existsSync(startupError) ? fs.readFileSync(startupError, 'utf8') : '';
      throw new Error(`服务启动失败：${reason || serverErr || serverOut || '未产生 url.txt'}`);
    }

    const indexRes = await fetch(`${baseUrl}/`);
    const indexHtml = await indexRes.text();
    const csrfMatch = /<meta name="csrf-token" content="([^"]+)">/.exec(indexHtml);
    check(indexRes.status === 200, '首页返回 200');
    check(Boolean(csrfMatch && csrfMatch[1]), '首页包含 CSRF meta');
    check(!/sk-[A-Za-z0-9]{8,}/.test(indexHtml), '首页源码不含 Key');
    const csrf = csrfMatch ? csrfMatch[1] : '';

    const healthRes = await fetch(`${baseUrl}/api/health`);
    const health = await readJsonResponse(healthRes);
    check(health && health.ok === true && health.mock === true, 'health 正常且处于 mock 模式');
    check(health && health.build_id === build.build_id, `build_id 一致（${build.build_id}）`);

    const noCsrf = await fetch(`${baseUrl}/api/tasks`, { method: 'POST' });
    check(noCsrf.status === 403, '无 CSRF token 的写请求被拒绝（403）');

    const createRes = await fetch(`${baseUrl}/api/tasks`, {
      method: 'POST',
      headers: { 'X-CSRF-Token': csrf }
    });
    const created = await readJsonResponse(createRes);
    check(createRes.status === 201 && created.task && created.task.id, '创建任务成功');
    const taskId = created.task.id;

    const uploadFiles = manifest.files.filter((item) =>
      item.kind === 'text' || item.kind === 'scanned' || item.kind === 'corrupt' ||
      item.kind === 'encrypted' || item.kind === 'caj'
    );
    const form = new FormData();
    for (const item of uploadFiles) {
      const buffer = fs.readFileSync(path.join(FIXTURES, item.file));
      const type = item.file.endsWith('.caj') ? 'application/octet-stream' : 'application/pdf';
      form.append('files', new Blob([buffer], { type }), item.file);
    }
    const uploadRes = await fetch(`${baseUrl}/api/tasks/${taskId}/files`, {
      method: 'POST',
      headers: { 'X-CSRF-Token': csrf },
      body: form
    });
    const uploaded = await readJsonResponse(uploadRes);
    check(uploadRes.status === 200 && uploaded.ok === true, '上传接口返回 200');
    const papers = uploaded.papers || [];
    const parsed = papers.filter((p) => p.status === 'parsed');
    const failed = papers.filter((p) => p.status === 'failed');
    check(papers.length === uploadFiles.length, `上传文件数 ${papers.length}/${uploadFiles.length}`);
    check(parsed.length >= 5, `可解析文本 PDF ${parsed.length} 篇（需 ≥5 才生成 B/C）`);
    const codes = new Set(failed.map((p) => p.error_code));
    check(codes.has('E_PDF_NO_TEXT'), '扫描件返回 E_PDF_NO_TEXT');
    check(codes.has('E_PDF_CORRUPT'), '损坏 PDF 返回 E_PDF_CORRUPT');
    check(codes.has('E_CAJ'), 'CAJ 返回 E_CAJ');
    if (manifest.files.some((item) => item.kind === 'encrypted')) {
      check(codes.has('E_PDF_ENCRYPTED'), '加密 PDF 返回 E_PDF_ENCRYPTED');
    } else {
      notes.push('SKIP 加密 PDF fixture 不可用（pdfkit 不支持加密），未验证 E_PDF_ENCRYPTED');
    }

    const sseEvents = [];
    sseController = new AbortController();
    const sseRes = await fetch(`${baseUrl}/api/tasks/${taskId}/events`, { signal: sseController.signal });
    check(sseRes.status === 200, 'SSE 端点返回 200');
    consumeSse(sseRes, sseEvents, sseController);

    const analyzeRes = await fetch(`${baseUrl}/api/tasks/${taskId}/analyze`, {
      method: 'POST',
      headers: { 'X-CSRF-Token': csrf }
    });
    const analyzeBody = await readJsonResponse(analyzeRes);
    check(analyzeRes.status === 202 && analyzeBody.ok === true, '开始分析返回 202');

    const terminal = await waitForTerminal(baseUrl, taskId, 120000);
    const task = terminal.data.task;
    check(['done', 'partial'].includes(task.status), `分析结束状态为 ${task.status}（非 failed）`);
    check(task.counts.parsed === parsed.length, `task.json 解析成功数 ${task.counts.parsed} = 上传解析数 ${parsed.length}`);
    check(task.counts.extracted >= 5, `抽取成功 ${task.counts.extracted} 篇`);

    const resultRes = await fetch(`${baseUrl}/api/tasks/${taskId}/result`);
    const result = await readJsonResponse(resultRes);
    check(resultRes.status === 200 && result.ok === true, '结果接口返回 200');
    const gaps = result.gaps || [];
    const topics = result.topics || [];
    const evidence = result.evidence || [];
    const evidenceMap = new Map(evidence.map((e) => [e.id, e]));
    const paperMap = new Map((result.papers || []).map((p) => [p.id, p]));
    const typeSet = new Set(gaps.map((g) => g.type));
    check(typeSet.has('A'), '缺口包含 A 类');
    check(typeSet.has('B'), '缺口包含 B 类');
    check(typeSet.has('C'), '缺口包含 C 类');
    const cGaps = gaps.filter((g) => g.type === 'C');
    for (const gap of cGaps) {
      const neg = (result.negative_evidence || []).find((n) => n.id === gap.negative_evidence_id);
      check(Boolean(neg), `C 类缺口 ${gap.id} 有批次级负证据`);
      if (neg) {
        check((neg.reviewed_paper_ids || []).length >= 5, `C 类 ${gap.id} 审阅篇数 ≥5`);
        check(Boolean(neg.scope && neg.no_hit_summary), `C 类 ${gap.id} 有比对范围与未命中说明`);
        check((neg.closest_counterexample_evidence_ids || []).length >= 1, `C 类 ${gap.id} 有最接近反例`);
      }
    }
    const bGaps = gaps.filter((g) => g.type === 'B');
    for (const gap of bGaps) {
      check((gap.paper_ids || []).length >= 2 && (gap.evidence_ids || []).length >= 2, `B 类 ${gap.id} 有 ≥2 篇相反证据`);
    }
    for (const gap of gaps) {
      check((gap.evidence_ids || []).length >= 1, `缺口 ${gap.id} 有证据`);
    }

    const qualified = topics.filter((t) => t.sufficiency === 'sufficient');
    check(qualified.length >= 3, `合格选题 ${qualified.length} 个（目标 3–5）`);
    for (const topic of topics) {
      const required = ['title', 'research_question', 'variables_framework', 'method', 'data_availability', 'innovation', 'risks', 'alternatives'];
      check(required.every((key) => typeof topic[key] === 'string' && topic[key].trim()), `选题 ${topic.id} 规定字段无空项`);
      check(topic.field_provenance && ['method', 'data_availability', 'innovation', 'risks'].every((key) => ['explicit', 'inferred'].includes(topic.field_provenance[key])), `选题 ${topic.id} field_provenance 完整`);
      if (topic.sufficiency === 'sufficient') {
        check((topic.evidence_ids || []).length >= 2, `合格选题 ${topic.id} 证据 ≥2`);
      }
    }

    let offsetChecked = 0;
    for (const ev of evidence) {
      const paper = paperMap.get(ev.paper_id);
      check(ev.verified === true, `证据 ${ev.id} verified=true`);
      check(Boolean(paper), `证据 ${ev.id} 对应文献存在`);
      if (!paper) continue;
      check(Number(ev.page) >= 1 && Number(ev.page) <= Number(paper.pages), `证据 ${ev.id} 页码在文献页范围内`);
      const textFile = path.join(dataDir, 'tasks', taskId, 'text', `${ev.paper_id}.json`);
      let textData = null;
      try {
        textData = JSON.parse(fs.readFileSync(textFile, 'utf8'));
      } catch {
        check(false, `证据 ${ev.id} 文本缓存可读`);
        continue;
      }
      const page = (textData.pages || []).find((p) => Number(p.page) === Number(ev.page));
      const slice = page ? page.normalized.slice(ev.char_start, ev.char_end) : '';
      check(slice === normalizeText(ev.quote), `证据 ${ev.id} char offsets 与归一化原句一致`);
      offsetChecked += 1;
    }
    check(evidence.length > 0, `证据总数 ${evidence.length}`);
    check(offsetChecked === evidence.length, `全部 ${evidence.length} 条证据完成页码/offset 校验`);
    check(result.stats && result.stats.verified > 0, `证据统计：提交 ${result.stats && result.stats.submitted}，通过 ${result.stats && result.stats.verified}`);

    const sampleEvidence = evidence.find((ev) => paperMap.get(ev.paper_id) && paperMap.get(ev.paper_id).status === 'parsed');
    check(Boolean(sampleEvidence), '存在可打开 PDF 的证据');
    if (sampleEvidence) {
      const pdfRes = await fetch(`${baseUrl}/api/tasks/${taskId}/papers/${sampleEvidence.paper_id}/pdf`, {
        headers: { Range: 'bytes=0-3' }
      });
      const bytes = Buffer.from(await pdfRes.arrayBuffer());
      check(pdfRes.status === 206 || pdfRes.status === 200, `PDF 端点返回 ${pdfRes.status}`);
      check((pdfRes.headers.get('content-type') || '').includes('application/pdf'), 'PDF Content-Type 正确');
      check(bytes.toString('ascii').startsWith('%PDF'), 'PDF 内容以 %PDF 开头');
      notes.push(`INFO 证据 ${sampleEvidence.id} 打开 ${sampleEvidence.paper_id} 第 ${sampleEvidence.page} 页；Range=${pdfRes.status}`);
    }

    await waitForSseEvent(sseEvents, 'done', 5000);
    const eventNames = new Set(sseEvents.map((event) => event.event));
    check(eventNames.has('task') && eventNames.has('phase') && eventNames.has('progress'), 'SSE 收到 task/phase/progress');
    check(eventNames.has('paper'), 'SSE 收到 paper');
    check(eventNames.has('done'), 'SSE 收到 done');
    const doneEvent = sseEvents.find((event) => event.event === 'done');
    check(Boolean(doneEvent && doneEvent.data && ['done', 'partial'].includes(doneEvent.data.status)), 'SSE done 状态正常');

    console.log('===== AI 缺口挖掘助手 冒烟测试（MOCK_LLM=1） =====');
    console.log(`build_id: ${build.build_id}`);
    console.log(`服务地址: ${baseUrl}`);
    console.log(`上传: ${papers.length} 个文件，解析成功 ${parsed.length}，失败 ${failed.length}（${Array.from(codes).join(', ')}）`);
    console.log(`分析: status=${task.status}，用时约 ${terminal.elapsedMs}ms，extracted=${task.counts.extracted}，extract_failed=${task.counts.extract_failed}`);
    console.log(`缺口: 共 ${gaps.length} 条（A=${gaps.filter((g) => g.type === 'A').length}，B=${gaps.filter((g) => g.type === 'B').length}，C=${gaps.filter((g) => g.type === 'C').length}）`);
    console.log(`选题: 共 ${topics.length} 个，合格 ${qualified.length} 个，证据不足 ${topics.length - qualified.length} 个`);
    console.log(`证据: 共 ${evidence.length} 条，提交 ${result.stats && result.stats.submitted}，通过 ${result.stats && result.stats.verified}；页码/offset 校验 ${offsetChecked}/${evidence.length}`);
    console.log(`SSE: ${Array.from(eventNames).join(', ')}`);
    console.log('-----------------------------------------------');
    for (const note of notes) console.log(note);
    if (failures.length) {
      console.log(`RESULT: FAIL（${failures.length} 项）`);
      for (const failure of failures) console.log(`- ${failure}`);
      process.exitCode = 1;
    } else {
      console.log('RESULT: PASS');
    }
  } finally {
    if (sseController) {
      try { sseController.abort(); } catch { /* 忽略 */ }
    }
    try {
      server.kill();
    } catch {
      /* 忽略 */
    }
    await sleep(400);
    try {
      fs.rmSync(dataDir, { recursive: true, force: true });
    } catch {
      /* 忽略 */
    }
  }
}

main().catch((err) => {
  console.error(`SMOKE ERROR: ${err && err.stack || err}`);
  process.exitCode = 1;
});
