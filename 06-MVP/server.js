'use strict';

/**
 * AI 缺口挖掘助手 — 本地服务
 * 仅监听 127.0.0.1；Node 内置 http；busboy 上传；pdfjs-dist 解析。
 */

const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');
const busboy = require('busboy');

const store = require('./lib/store');
const config = require('./lib/config');
const security = require('./lib/security');
const pdf = require('./lib/pdf');
const llm = require('./lib/llm');
const { runTask } = require('./lib/analyze');

const ROOT = __dirname;
const PUBLIC_DIR = path.join(ROOT, 'public');
const MAX_FILES = 100;
const MAX_FILE_BYTES = 50 * 1024 * 1024;
const MAX_TASK_BYTES = 500 * 1024 * 1024;
const JSON_BODY_LIMIT = 64 * 1024;

let build = { build_id: 'dev', version: '0.1.1' };
try {
  build = JSON.parse(fs.readFileSync(path.join(ROOT, 'build.json'), 'utf8'));
} catch {
  /* 使用默认 build */
}
const BUILD_ID = String(build.build_id || 'dev');
const VERSION = String(build.version || '0.1.1');
const CSRF_TOKEN = security.randomToken(32);
const CLIENT_INDEX_TEMPLATE = fs.readFileSync(path.join(PUBLIC_DIR, 'index.html'), 'utf8')
  .replace('__CSRF_TOKEN__', CSRF_TOKEN);

const sseClients = new Map();
let activeTaskId = null;
let actualPort = null;

function sendJson(res, status, payload) {
  if (res.writableEnded) return;
  const body = JSON.stringify(payload);
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Content-Length', Buffer.byteLength(body));
  res.end(body);
}

function sendError(res, status, code, message, next = '') {
  sendJson(res, status, {
    ok: false,
    error: {
      code: code || null,
      message: security.redactSecrets(message || '请求失败。'),
      next: security.redactSecrets(next || '')
    }
  });
}

function errorPayload(err) {
  const code = err && err.code ? err.code : null;
  let status = err && err.status ? err.status : null;
  if (!status) {
    if (code === 'E_DISK') status = 507;
    else if (['E_CONFIG', 'E_LIMIT', 'E_JSON_INVALID'].includes(code)) status = 400;
    else status = 500;
  }
  return {
    status,
    code,
    message: security.redactSecrets(err && err.message ? err.message : '服务内部错误。'),
    next: security.redactSecrets(err && err.next ? err.next : '')
  };
}

function readJsonBody(req, maxBytes = JSON_BODY_LIMIT) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > maxBytes) {
        const err = new Error('请求体过大。');
        err.code = 'E_LIMIT';
        err.status = 413;
        reject(err);
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (!chunks.length) {
        resolve({});
        return;
      }
      try {
        const parsed = JSON.parse(Buffer.concat(chunks).toString('utf8'));
        resolve(parsed && typeof parsed === 'object' ? parsed : {});
      } catch {
        const err = new Error('请求 JSON 不合法。');
        err.code = 'E_JSON_INVALID';
        err.status = 400;
        reject(err);
      }
    });
    req.on('error', (err) => reject(err));
  });
}

function broadcast(taskId, event, payload) {
  const clients = sseClients.get(taskId);
  if (!clients || clients.size === 0) return;
  const packet = `event: ${event}\ndata: ${JSON.stringify(payload)}\n\n`;
  for (const res of Array.from(clients)) {
    try {
      res.write(packet);
    } catch {
      clients.delete(res);
    }
  }
}

function closeSseForTask(taskId) {
  const clients = sseClients.get(taskId);
  if (!clients) return;
  for (const res of clients) {
    try {
      res.end();
    } catch {
      /* 忽略 */
    }
  }
  sseClients.delete(taskId);
}

function estimatePercent(task) {
  const c = task.counts;
  if (task.phase === 'parse') return c.total ? Math.min(10, (c.parsed / c.total) * 10) : 0;
  if (task.phase === 'extract') {
    const done = c.extracted + c.extract_failed;
    return Math.min(85, 10 + (c.parsed ? (done / c.parsed) * 75 : 0));
  }
  if (task.phase === 'compare') return 88;
  if (task.phase === 'generate') return 95;
  if (task.phase === 'done') return 100;
  return 0;
}

/* ---------------- 静态文件 ---------------- */

function serveIndex(req, res) {
  const body = Buffer.from(CLIENT_INDEX_TEMPLATE, 'utf8');
  res.statusCode = 200;
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Content-Length', body.length);
  if (req.method === 'HEAD') res.end();
  else res.end(body);
}

function serveStatic(req, res, name, type) {
  let body;
  try {
    body = fs.readFileSync(path.join(PUBLIC_DIR, name));
  } catch {
    res.statusCode = 404;
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.end('Not Found');
    return;
  }
  res.statusCode = 200;
  res.setHeader('Content-Type', type);
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Content-Length', body.length);
  if (req.method === 'HEAD') res.end();
  else res.end(body);
}

/* ---------------- 上传解析 ---------------- */

async function parsePaperAfterUpload(task, paper) {
  if (!/\.pdf$/i.test(paper.filename) || paper.status !== 'pending') return;
  try {
    const parsed = await pdf.parsePdf(store.paperPdfPath(task.id, paper.id));
    store.saveText(task.id, paper.id, parsed.pages);
    paper.status = 'parsed';
    paper.pages = parsed.numPages;
    paper.error_code = null;
    paper.error_message = null;
    store.appendLog(task, `上传后解析成功：${parsed.numPages} 页`, {
      paperId: paper.id,
      filename: paper.filename
    });
    broadcast(task.id, 'paper', {
      paper_id: paper.id,
      filename: paper.filename,
      status: 'parsed',
      pages: parsed.numPages
    });
  } catch (err) {
    paper.status = 'failed';
    paper.error_code = err.code || 'E_PDF_CORRUPT';
    paper.error_message = security.redactSecrets(err.message || 'PDF 解析失败。');
    store.appendLog(task, `上传后解析失败：${paper.error_message}`, {
      paperId: paper.id,
      filename: paper.filename,
      code: paper.error_code
    });
    broadcast(task.id, 'paper', {
      paper_id: paper.id,
      filename: paper.filename,
      status: 'failed',
      error_code: paper.error_code,
      error_message: paper.error_message
    });
  }
  store.refreshCounts(task);
  store.saveTask(task);
}

function createPaperRecord(task, filename, size = 0) {
  return {
    id: store.nextPaperId(task),
    filename,
    size,
    pages: null,
    status: 'pending',
    error_code: null,
    error_message: null,
    extract_status: null,
    extract_error_code: null,
    extract_error_message: null
  };
}

async function handleUpload(req, res, task) {
  if (task.status !== 'created' || activeTaskId) {
    sendError(res, 409, 'E_LIMIT', '分析已开始或已结束，不能继续上传；请新建任务。');
    return;
  }
  let bb;
  try {
    bb = busboy({
      headers: req.headers,
      limits: {
        files: MAX_FILES,
        fileSize: MAX_FILE_BYTES,
        fields: 10,
        parts: MAX_FILES + 10
      },
      defParamCharset: 'utf8',
      preservePath: false
    });
  } catch {
    sendError(res, 400, 'E_LIMIT', '上传请求不是合法的 multipart/form-data。');
    return;
  }

  const pendingWrites = [];
  const accepted = [];
  const rejected = [];
  let existingBytes = task.papers.reduce((sum, p) => sum + (Number(p.size) || 0), 0);
  let diskError = null;

  bb.on('file', (_field, stream, info) => {
    let rawName = String(info.filename || 'paper.pdf');
    // 兼容 busboy 未按 UTF-8 解码文件名的旧行为；若解码失败则保留原值。
    if (/[À-ÿ]/.test(rawName)) {
      const decoded = Buffer.from(rawName, 'latin1').toString('utf8');
      if (!decoded.includes('�')) rawName = decoded;
    }
    const filename = path.basename(rawName)
      .replace(/[\r\n]/g, '_')
      .slice(0, 255) || 'paper.pdf';
    const ext = path.extname(filename).toLowerCase();

    if (task.papers.length >= MAX_FILES) {
      rejected.push({ filename, code: 'E_LIMIT', message: `单任务最多 ${MAX_FILES} 个文件。` });
      stream.resume();
      return;
    }

    if (ext === '.caj') {
      const paper = createPaperRecord(task, filename);
      paper.status = 'failed';
      paper.error_code = 'E_CAJ';
      paper.error_message = 'CAJ 文件需先转换为 PDF 再上传；本工具不直接解析 CAJ。';
      task.papers.push(paper);
      accepted.push(paper);
      stream.resume();
      return;
    }

    if (ext !== '.pdf') {
      const paper = createPaperRecord(task, filename);
      paper.status = 'failed';
      paper.error_code = 'E_PDF_CORRUPT';
      paper.error_message = '仅支持 .pdf 文件；该文件不是 PDF。';
      task.papers.push(paper);
      accepted.push(paper);
      stream.resume();
      return;
    }

    const paper = createPaperRecord(task, filename);
    task.papers.push(paper);
    accepted.push(paper);
    const finalPath = store.paperPdfPath(task.id, paper.id);
    const tmpPath = `${finalPath}.part`;
    let bytes = 0;
    let tooLarge = false;
    let streamEnded = false;
    let write;
    try {
      write = fs.createWriteStream(tmpPath, { flags: 'w' });
    } catch (err) {
      paper.status = 'failed';
      paper.error_code = 'E_DISK';
      paper.error_message = security.redactSecrets(`无法写入任务目录：${err.message}`);
      diskError = err;
      stream.resume();
      return;
    }

    stream.on('data', (chunk) => {
      bytes += chunk.length;
    });
    stream.on('limit', () => {
      tooLarge = true;
    });

    const promise = new Promise((resolve) => {
      const fail = (code, message) => {
        paper.status = 'failed';
        paper.error_code = code;
        paper.error_message = security.redactSecrets(message);
        paper.size = bytes;
        try {
          fs.unlinkSync(tmpPath);
        } catch {
          /* 忽略 */
        }
        resolve();
      };

      write.on('error', (err) => {
        diskError = err;
        fail('E_DISK', `写入失败：${security.redactSecrets(err.message)}`);
      });
      stream.on('error', (err) => {
        fail('E_PDF_CORRUPT', `上传流错误：${security.redactSecrets(err.message)}`);
      });
      write.on('finish', () => {
        if (streamEnded) return;
        streamEnded = true;
        if (tooLarge) {
          fail('E_LIMIT', `单文件超过 ${Math.round(MAX_FILE_BYTES / 1024 / 1024)} MB 上限。`);
          return;
        }
        if (existingBytes + bytes > MAX_TASK_BYTES) {
          fail('E_LIMIT', `单任务文件总大小超过 ${Math.round(MAX_TASK_BYTES / 1024 / 1024)} MB 上限。`);
          return;
        }
        try {
          fs.renameSync(tmpPath, finalPath);
          paper.size = bytes;
          existingBytes += bytes;
          resolve();
        } catch (err) {
          diskError = err;
          fail('E_DISK', `保存 PDF 失败：${security.redactSecrets(err.message)}`);
        }
      });
    });
    pendingWrites.push(promise);
    stream.pipe(write);
  });

  bb.on('filesLimit', () => {
    rejected.push({ filename: '（超出的文件）', code: 'E_LIMIT', message: `单次最多 ${MAX_FILES} 个文件。` });
  });
  bb.on('error', (err) => {
    if (!res.writableEnded) {
      sendError(res, 400, 'E_LIMIT', `上传解析失败：${security.redactSecrets(err.message)}`);
    }
  });
  bb.on('finish', async () => {
    try {
      await Promise.all(pendingWrites);
      for (const paper of accepted) {
        if (paper.status === 'pending' && /\.pdf$/i.test(paper.filename)) {
          await parsePaperAfterUpload(task, paper);
        }
      }
      store.refreshCounts(task);
      store.saveTask(task);
      const payload = {
        ok: true,
        task: store.publicTask(task),
        papers: store.publicPapers(task),
        uploaded: accepted.map(store.publicPaper),
        rejected
      };
      if (diskError) {
        sendJson(res, 507, {
          ok: false,
          error: { code: 'E_DISK', message: '磁盘写入失败，部分文件未保存。', next: '检查磁盘空间与目录权限。' },
          task: payload.task,
          papers: payload.papers,
          uploaded: payload.uploaded,
          rejected
        });
        return;
      }
      sendJson(res, 200, payload);
    } catch (err) {
      sendError(res, 500, 'E_DISK', `上传处理失败：${security.redactSecrets(err.message)}`);
    }
  });

  req.pipe(bb);
}

/* ---------------- 任务 API ---------------- */

function taskOr404(res, taskId) {
  const task = store.getTask(taskId);
  if (!task) {
    sendError(res, 404, null, '任务不存在或已清理。请重新创建任务。');
    return null;
  }
  return task;
}

function handleGetTask(res, task) {
  sendJson(res, 200, {
    ok: true,
    task: store.publicTask(task),
    papers: store.publicPapers(task)
  });
}

function handleResult(res, task) {
  const extraction = store.readExtraction(task.id);
  const gapData = store.readGaps(task.id);
  const topics = store.readTopics(task.id);
  const extractions = Array.isArray(extraction.extractions) ? extraction.extractions : [];
  const evidence = Array.isArray(extraction.evidence) ? extraction.evidence : [];
  const gaps = Array.isArray(gapData.gaps) ? gapData.gaps : [];
  const negativeEvidence = Array.isArray(gapData.negative_evidence) ? gapData.negative_evidence : [];
  const qualified = topics.filter((t) => t.sufficiency === 'sufficient').length;

  const warnings = [];
  if (task.status === 'done' && extractions.length > 0 && gaps.length === 0) {
    warnings.push({
      code: 'E_GAP_EMPTY',
      message: '本批文献未识别出足够缺口，未生成选题；建议补充文献（至少 5 篇）后重试。'
    });
  }
  if (task.status !== 'failed' && gaps.length > 0 && qualified < 3) {
    warnings.push({
      code: 'E_TOPIC_SHORT',
      message: `A01 不通过：合格选题不足 3 个（当前 ${qualified} 个）。证据不足项不计入。`
    });
  }
  sendJson(res, 200, {
    ok: true,
    task: store.publicTask(task),
    papers: store.publicPapers(task),
    extractions,
    evidence,
    negative_evidence: negativeEvidence,
    gaps,
    topics,
    stats: extraction.stats || { submitted: 0, verified: 0 },
    warnings
  });
}

function handleEvents(req, res, task) {
  res.statusCode = 200;
  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders();
  if (!sseClients.has(task.id)) sseClients.set(task.id, new Set());
  sseClients.get(task.id).add(res);

  res.write('retry: 3000\n\n');
  res.write(`event: task\ndata: ${JSON.stringify({
    task: store.publicTask(task),
    papers: store.publicPapers(task)
  })}\n\n`);
  res.write(`event: progress\ndata: ${JSON.stringify({
    phase: task.phase,
    percent: Math.round(estimatePercent(task)),
    counts: { ...task.counts },
    current_paper: null
  })}\n\n`);

  const heartbeat = setInterval(() => {
    try {
      res.write(': ping\n\n');
    } catch {
      clearInterval(heartbeat);
    }
  }, 15000);

  const cleanup = () => {
    clearInterval(heartbeat);
    const clients = sseClients.get(task.id);
    if (clients) {
      clients.delete(res);
      if (!clients.size) sseClients.delete(task.id);
    }
  };
  req.on('close', cleanup);
  res.on('close', cleanup);
}

function parseRangeHeader(rangeHeader, size) {
  const match = /^bytes=(\d*)-(\d*)$/.exec(String(rangeHeader || '').trim());
  if (!match) return null;
  let start = match[1] === '' ? null : Number(match[1]);
  let end = match[2] === '' ? null : Number(match[2]);
  if (start == null && end == null) return null;
  if (start == null) {
    start = Math.max(0, size - end);
    end = size - 1;
  } else if (end == null) {
    end = size - 1;
  }
  if (!Number.isInteger(start) || !Number.isInteger(end) || start < 0 || end < start || start >= size) {
    return { invalid: true };
  }
  return { start, end: Math.min(end, size - 1) };
}

function servePdf(req, res, task, paperId) {
  const paper = task.papers.find((p) => p.id === paperId);
  if (!paper) {
    sendError(res, 404, null, '文献不存在。');
    return;
  }
  let filePath;
  try {
    filePath = store.paperPdfPath(task.id, paperId);
  } catch (err) {
    sendError(res, 400, 'E_LIMIT', security.redactSecrets(err.message));
    return;
  }
  let stat;
  try {
    stat = fs.statSync(filePath);
  } catch {
    sendError(res, 404, null, '该文献没有可用的 PDF 文件（可能解析失败或已被清理）。');
    return;
  }
  security.setSecurityHeaders(res, { isPdf: true });
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Accept-Ranges', 'bytes');
  res.setHeader('Cache-Control', 'private, no-store');
  const safeName = encodeURIComponent(paper.filename.replace(/[\r\n"]/g, '_'));
  res.setHeader('Content-Disposition', `inline; filename="paper.pdf"; filename*=UTF-8''${safeName}`);
  const range = parseRangeHeader(req.headers.range, stat.size);
  if (range && range.invalid) {
    res.statusCode = 416;
    res.setHeader('Content-Range', `bytes */${stat.size}`);
    res.end();
    return;
  }
  if (range) {
    res.statusCode = 206;
    res.setHeader('Content-Range', `bytes ${range.start}-${range.end}/${stat.size}`);
    res.setHeader('Content-Length', range.end - range.start + 1);
    const stream = fs.createReadStream(filePath, { start: range.start, end: range.end });
    stream.on('error', () => res.destroy());
    stream.pipe(res);
    return;
  }
  res.statusCode = 200;
  res.setHeader('Content-Length', stat.size);
  if (req.method === 'HEAD') {
    res.end();
    return;
  }
  const stream = fs.createReadStream(filePath);
  stream.on('error', () => res.destroy());
  stream.pipe(res);
}

async function handleAnalyze(req, res, task, cfgResult) {
  if (task.status !== 'created') {
    sendError(res, 409, 'E_LIMIT', '该任务已开始分析或已结束，请新建任务。');
    return;
  }
  if (activeTaskId) {
    sendError(res, 409, 'E_LIMIT', '已有分析任务在运行；请等待完成或先停止。');
    return;
  }
  if (!task.papers.some((p) => /\.pdf$/i.test(p.filename))) {
    sendError(res, 400, 'E_LIMIT', '至少需要 1 篇 PDF 才能开始分析。');
    return;
  }
  if (!config.isConfigured(cfgResult.cfg)) {
    sendError(res, 400, 'E_CONFIG', '尚未配置可用的 API；请先填写 Base URL、模型名与 Key。',
      '进入设置页完成配置并测试连接。');
    return;
  }

  let runtimeConfig = cfgResult.merged;
  if (!runtimeConfig) {
    try {
      runtimeConfig = await config.mergeForRequest({});
    } catch (err) {
      sendError(res, 400, err.code || 'E_CONFIG', security.redactSecrets(err.message),
        llm.nextStepFor(err.code));
      return;
    }
  }

  activeTaskId = task.id;
  task._rt.abortController = new AbortController();
  task._rt.stopRequested = false;
  task._rt.running = true;
  task.status = 'parsing';
  task.phase = 'parse';
  task.error_code = null;
  task.error_message = null;
  store.refreshCounts(task);
  store.saveTask(task);
  broadcast(task.id, 'task', {
    task: store.publicTask(task),
    papers: store.publicPapers(task)
  });
  sendJson(res, 202, {
    ok: true,
    task: store.publicTask(task)
  });

  setImmediate(() => {
    runTask(task, {
      config: runtimeConfig,
      isMock: config.isMock(),
      signal: task._rt.abortController.signal,
      emit: (event, payload) => broadcast(task.id, event, payload)
    })
      .catch((err) => {
        try {
          if (!['done', 'partial', 'failed'].includes(task.status)) {
            task.status = 'failed';
            task.error_code = err && err.code ? err.code : null;
            task.error_message = security.redactSecrets(err && err.message ? err.message : '分析失败。');
            store.saveTask(task);
            broadcast(task.id, 'done', {
              status: 'failed',
              counts: { ...task.counts },
              error_code: task.error_code,
              error_message: task.error_message
            });
          }
        } catch {
          /* 忽略 */
        }
      })
      .finally(() => {
        task._rt.running = false;
        if (activeTaskId === task.id) activeTaskId = null;
      });
  });
}

function handleStop(req, res, task) {
  if (activeTaskId !== task.id || !task._rt.running) {
    sendError(res, 409, 'E_CONFIG', '任务不在运行中，无需停止。');
    return;
  }
  task.status = 'stopping';
  task._rt.stopRequested = true;
  try {
    if (task._rt.abortController) task._rt.abortController.abort();
  } catch {
    /* 忽略 */
  }
  store.saveTask(task);
  broadcast(task.id, 'task', {
    task: store.publicTask(task),
    papers: store.publicPapers(task)
  });
  store.appendLog(task, '用户请求停止分析');
  sendJson(res, 200, { ok: true, status: 'stopping' });
}

function handleDeleteTask(res, task) {
  if (activeTaskId === task.id) {
    sendError(res, 409, 'E_LIMIT', '分析进行中，不能清空任务；请先停止分析。');
    return;
  }
  closeSseForTask(task.id);
  try {
    store.removeTask(task.id);
  } catch (err) {
    sendError(res, 507, 'E_DISK', security.redactSecrets(`清空任务失败：${err.message}`));
    return;
  }
  sendJson(res, 200, { ok: true });
}

function handleRemoveFile(res, task, paperId) {
  if (task.status !== 'created' || activeTaskId) {
    sendError(res, 409, 'E_LIMIT', '分析开始后不能移除文献；请新建任务。');
    return;
  }
  const index = task.papers.findIndex((p) => p.id === paperId);
  if (index < 0) {
    sendError(res, 404, null, '文献不存在。');
    return;
  }
  store.deletePaperFiles(task.id, paperId);
  task.papers.splice(index, 1);
  store.refreshCounts(task);
  store.saveTask(task);
  broadcast(task.id, 'task', {
    task: store.publicTask(task),
    papers: store.publicPapers(task)
  });
  sendJson(res, 200, {
    ok: true,
    task: store.publicTask(task),
    papers: store.publicPapers(task)
  });
}

/* ---------------- 路由 ---------------- */

async function handleApi(req, res, url) {
  const method = req.method;
  const pathname = url.pathname;

  if (pathname === '/api/health' && method === 'GET') {
    sendJson(res, 200, {
      ok: true,
      status: 'ok',
      name: 'AI 缺口挖掘助手',
      build_id: BUILD_ID,
      version: VERSION,
      mock: config.isMock(),
      time: store.localIso()
    });
    return;
  }

  if (pathname === '/api/config' && method === 'GET') {
    sendJson(res, 200, { ok: true, config: config.publicConfig() });
    return;
  }

  if (pathname === '/api/config' && method === 'POST') {
    if (activeTaskId) {
      sendError(res, 409, 'E_CONFIG', '分析进行中，不能修改 API 配置。');
      return;
    }
    const body = await readJsonBody(req);
    const saved = await config.saveConfig(body);
    sendJson(res, 200, { ok: true, config: saved });
    return;
  }

  if (pathname === '/api/config/test' && method === 'POST') {
    const body = await readJsonBody(req);
    const merged = await config.mergeForRequest(body);
    const result = await llm.testConnection(merged);
    sendJson(res, 200, { ok: true, connection: result });
    return;
  }

  if (pathname === '/api/config/clear' && method === 'POST') {
    if (activeTaskId) {
      sendError(res, 409, 'E_CONFIG', '分析进行中，不能清除 API Key。');
      return;
    }
    const cleared = config.clearKey();
    sendJson(res, 200, { ok: true, config: cleared });
    return;
  }

  if (pathname === '/api/tasks' && method === 'POST') {
    if (activeTaskId) {
      sendError(res, 409, 'E_LIMIT', '已有分析任务在运行；服务端一次只允许一个分析任务。');
      return;
    }
    const task = store.createTask(BUILD_ID);
    sendJson(res, 201, {
      ok: true,
      task: store.publicTask(task),
      papers: store.publicPapers(task)
    });
    return;
  }

  let match = /^\/api\/tasks\/([0-9a-f-]{36})$/i.exec(pathname);
  if (match && method === 'GET') {
    const task = taskOr404(res, match[1]);
    if (task) handleGetTask(res, task);
    return;
  }
  if (match && method === 'DELETE') {
    const task = taskOr404(res, match[1]);
    if (task) handleDeleteTask(res, task);
    return;
  }

  match = /^\/api\/tasks\/([0-9a-f-]{36})\/files$/i.exec(pathname);
  if (match && method === 'POST') {
    const task = taskOr404(res, match[1]);
    if (task) await handleUpload(req, res, task);
    return;
  }

  match = /^\/api\/tasks\/([0-9a-f-]{36})\/files\/(p\d+)$/i.exec(pathname);
  if (match && method === 'DELETE') {
    const task = taskOr404(res, match[1]);
    if (task) handleRemoveFile(res, task, match[2]);
    return;
  }

  match = /^\/api\/tasks\/([0-9a-f-]{36})\/analyze$/i.exec(pathname);
  if (match && method === 'POST') {
    const task = taskOr404(res, match[1]);
    if (!task) return;
    const cfg = config.readConfig();
    await handleAnalyze(req, res, task, { cfg, merged: null });
    return;
  }

  match = /^\/api\/tasks\/([0-9a-f-]{36})\/stop$/i.exec(pathname);
  if (match && method === 'POST') {
    const task = taskOr404(res, match[1]);
    if (task) handleStop(req, res, task);
    return;
  }

  match = /^\/api\/tasks\/([0-9a-f-]{36})\/events$/i.exec(pathname);
  if (match && method === 'GET') {
    const task = taskOr404(res, match[1]);
    if (task) handleEvents(req, res, task);
    return;
  }

  match = /^\/api\/tasks\/([0-9a-f-]{36})\/result$/i.exec(pathname);
  if (match && method === 'GET') {
    const task = taskOr404(res, match[1]);
    if (task) handleResult(res, task);
    return;
  }

  match = /^\/api\/tasks\/([0-9a-f-]{36})\/papers\/(p\d+)\/pdf$/i.exec(pathname);
  if (match && (method === 'GET' || method === 'HEAD')) {
    const task = taskOr404(res, match[1]);
    if (task) servePdf(req, res, task, match[2]);
    return;
  }

  sendError(res, 404, null, 'API 路径不存在。');
}

async function handleRequest(req, res) {
  const started = Date.now();
  security.setSecurityHeaders(res, { isPdf: false });
  res.on('finish', () => {
    const site = req.url ? req.url.split('?')[0] : '/';
    console.log(`${req.method} ${site} ${res.statusCode} ${Date.now() - started}ms`);
  });

  let url;
  try {
    url = new URL(req.url || '/', `http://127.0.0.1:${actualPort || 3210}`);
  } catch {
    sendError(res, 400, null, '请求 URL 不合法。');
    return;
  }

  if (!security.checkHostHeader(req.headers.host, actualPort)) {
    sendError(res, 403, null, 'Host 校验失败：只允许通过 127.0.0.1 或 localhost 访问。');
    return;
  }
  const isPdfRequest = /^\/api\/tasks\/[0-9a-f-]{36}\/papers\/p\d+\/pdf$/i.test(url.pathname);
  if (!isPdfRequest && !security.checkOrigin(req.headers.origin, actualPort)) {
    sendError(res, 403, null, 'Origin 校验失败：拒绝跨源请求。');
    return;
  }
  if (req.method === 'OPTIONS') {
    res.statusCode = 405;
    res.setHeader('Allow', 'GET, POST, DELETE');
    res.end();
    return;
  }
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    const token = req.headers['x-csrf-token'];
    if (!security.timingSafeEqualStr(token, CSRF_TOKEN)) {
      sendError(res, 403, null, 'CSRF 校验失败，请刷新页面后重试。');
      return;
    }
  }

  try {
    if (url.pathname.startsWith('/api/')) {
      await handleApi(req, res, url);
      return;
    }
    if (req.method === 'GET' || req.method === 'HEAD') {
      if (url.pathname === '/' || url.pathname === '/index.html') {
        serveIndex(req, res);
        return;
      }
      if (url.pathname === '/app.js') {
        serveStatic(req, res, 'app.js', 'application/javascript; charset=utf-8');
        return;
      }
      if (url.pathname === '/styles.css') {
        serveStatic(req, res, 'styles.css', 'text/css; charset=utf-8');
        return;
      }
      if (url.pathname === '/favicon.ico') {
        res.statusCode = 204;
        res.end();
        return;
      }
    }
    res.statusCode = 404;
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.end('Not Found');
  } catch (err) {
    const info = errorPayload(err);
    const safeMessage = security.redactSecrets(info.message);
    console.error(`[API_ERROR] ${req.method} ${url.pathname} ${info.code || 'NO_CODE'} ${safeMessage}`);
    if (!res.writableEnded) {
      sendError(res, info.status, info.code, safeMessage, info.next);
    }
  }
}

/* ---------------- 启动 ---------------- */

function listenOnPort(server, port) {
  return new Promise((resolve, reject) => {
    const onError = (err) => {
      server.removeListener('listening', onListening);
      reject(err);
    };
    const onListening = () => {
      server.removeListener('error', onError);
      resolve();
    };
    server.once('error', onError);
    server.once('listening', onListening);
    server.listen(port, '127.0.0.1');
  });
}

function openBrowser(url) {
  if (process.env.AGM_NO_BROWSER === '1') return;
  try {
    if (process.platform === 'win32') {
      const child = spawn('cmd.exe', ['/c', 'start', '', url], {
        detached: true,
        stdio: 'ignore',
        windowsHide: true
      });
      child.unref();
    } else if (process.platform === 'darwin') {
      const child = spawn('open', [url], { detached: true, stdio: 'ignore' });
      child.unref();
    } else {
      const child = spawn('xdg-open', [url], { detached: true, stdio: 'ignore' });
      child.unref();
    }
  } catch {
    /* 打开浏览器失败不阻断服务，用户可手动打开控制台地址 */
  }
}

let shuttingDown = false;
let ownsInstanceLock = false;

function cleanupRuntimeFiles() {
  if (!ownsInstanceLock) return;
  try {
    store.releaseInstanceLock();
  } catch {
    /* 忽略 */
  }
  try {
    store.clearRuntimeUrl();
  } catch {
    /* 忽略 */
  }
}

function shutdown(code) {
  if (shuttingDown) return;
  shuttingDown = true;
  cleanupRuntimeFiles();
  process.exit(code || 0);
}

async function main() {
  store.ensureDataDirs();
  store.clearStartupError();
  const installId = store.ensureInstallId();

  const lock = store.acquireInstanceLock();
  if (!lock.acquired) {
    const url = lock.url || '';
    const message = security.redactSecrets(url
      ? `已有实例在运行：${url}`
      : '已有实例在运行；请查看 data/url.txt 或关闭上一个服务窗口。');
    console.error(`[E_INSTANCE] ${message}`);
    store.writeStartupError('E_INSTANCE', message, url);
    process.exit(0);
  }
  ownsInstanceLock = true;

  const envPort = Number(process.env.AGM_PORT);
  const startPort = Number.isInteger(envPort) && envPort > 0 ? envPort : 3210;
  const endPort = Number.isInteger(envPort) && envPort > 0 ? envPort : 3299;
  const server = http.createServer((req, res) => {
    handleRequest(req, res).catch((err) => {
      if (!res.writableEnded) {
        sendError(res, 500, null, security.redactSecrets(err.message || '服务内部错误。'));
      }
    });
  });
  server.headersTimeout = 65000;
  server.requestTimeout = 0;
  server.keepAliveTimeout = 5000;

  let chosenPort = null;
  let lastError = null;
  for (let port = startPort; port <= endPort; port += 1) {
    try {
      await listenOnPort(server, port);
      chosenPort = port;
      break;
    } catch (err) {
      lastError = err;
      if (err.code !== 'EADDRINUSE' && err.code !== 'EACCES') break;
    }
  }
  if (!chosenPort) {
    const message = security.redactSecrets(lastError && lastError.code === 'EADDRINUSE'
      ? `端口 ${startPort}–${endPort} 均被占用；请关闭占用端口的程序后重试。`
      : `无法启动本地服务：${lastError ? lastError.message : '未知端口错误'}`);
    console.error(`[${lastError && lastError.code === 'EADDRINUSE' ? 'E_PORT' : 'E_DISK'}] ${message}`);
    store.writeStartupError(lastError && lastError.code === 'EADDRINUSE' ? 'E_PORT' : 'E_DISK', message);
    store.releaseInstanceLock();
    process.exit(1);
    return;
  }

  actualPort = chosenPort;
  const url = `http://127.0.0.1:${chosenPort}`;
  store.writeRuntimeUrl(url);
  console.log(`AI 缺口挖掘助手 ${BUILD_ID} 已启动：${url}${config.isMock() ? '（MOCK_LLM=1）' : ''}`);
  console.log('关闭本窗口或按 Ctrl+C 可停止服务。');
  openBrowser(url);

  setTimeout(() => {
    try {
      const removed = store.cleanupOldTasks(installId);
      if (removed > 0) console.log(`已清理 ${removed} 个超过 7 天的任务目录。`);
    } catch (err) {
      console.error(`[cleanup] ${security.redactSecrets(err.message)}`);
    }
  }, 1000);
}

process.on('SIGINT', () => shutdown(0));
process.on('SIGTERM', () => shutdown(0));
process.on('exit', cleanupRuntimeFiles);
process.on('uncaughtException', (err) => {
  console.error(`[uncaught] ${security.redactSecrets(err && err.stack || err)}`);
  shutdown(1);
});
process.on('unhandledRejection', (err) => {
  console.error(`[unhandled] ${security.redactSecrets(err && err.stack || err)}`);
});

main().catch((err) => {
  const safeStartupMessage = security.redactSecrets(err && err.message ? err.message : '启动失败');
  console.error(`[E_DISK] 启动失败：${security.redactSecrets(err && err.message || err)}`);
  store.writeStartupError(err && err.code === 'E_DISK' ? 'E_DISK' : 'E_DISK',
    safeStartupMessage);
  store.releaseInstanceLock();
  process.exit(1);
});
