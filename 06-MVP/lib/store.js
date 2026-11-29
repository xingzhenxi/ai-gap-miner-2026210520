'use strict';

/**
 * 任务与文件存储。
 * - 内存任务表 + data/tasks/<taskId>/ 落盘；
 * - 无数据库；
 * - 任务目录保留 7 天，服务启动时只清理本安装创建且无活动的目录。
 */

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { redactSecrets } = require('./security');

const DATA_DIR = process.env.AGM_DATA_DIR
  ? path.resolve(process.env.AGM_DATA_DIR)
  : path.join(__dirname, '..', 'data');
const TASKS_DIR = path.join(DATA_DIR, 'tasks');
const LOCK_FILE = path.join(DATA_DIR, '.instance.lock');
const URL_FILE = path.join(DATA_DIR, 'url.txt');
const STARTUP_ERROR_FILE = path.join(DATA_DIR, 'startup-error.txt');
const INSTALL_FILE = path.join(DATA_DIR, 'install.json');
const TASK_ID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PAPER_ID_RE = /^p\d+$/;

const tasks = new Map();

function ensureDataDirs() {
  fs.mkdirSync(TASKS_DIR, { recursive: true });
}

function pad(n) {
  return String(n).padStart(2, '0');
}

function localIso(date = new Date()) {
  const d = date instanceof Date ? date : new Date(date);
  const offset = -d.getTimezoneOffset();
  const sign = offset >= 0 ? '+' : '-';
  const abs = Math.abs(offset);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T` +
    `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}` +
    `${sign}${pad(Math.floor(abs / 60))}:${pad(abs % 60)}`;
}

function ensureInstallId() {
  ensureDataDirs();
  try {
    const data = JSON.parse(fs.readFileSync(INSTALL_FILE, 'utf8'));
    if (data && typeof data.install_id === 'string' && data.install_id) return data.install_id;
  } catch {
    /* 不存在或损坏，重建 */
  }
  const installId = crypto.randomUUID();
  writeJsonAtomic(INSTALL_FILE, { install_id: installId, created_at: localIso() });
  return installId;
}

function writeJsonAtomic(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(value, null, 2), 'utf8');
  fs.renameSync(tmp, file);
}

function readJsonSafe(file, fallback = null) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return fallback;
  }
}

function assertTaskId(taskId) {
  if (typeof taskId !== 'string' || !TASK_ID_RE.test(taskId)) {
    const err = new Error('任务 ID 不合法。');
    err.code = 'E_LIMIT';
    err.status = 400;
    throw err;
  }
  return taskId;
}

function taskDir(taskId) {
  assertTaskId(taskId);
  const dir = path.join(TASKS_DIR, taskId);
  const resolved = path.resolve(dir);
  if (!resolved.startsWith(path.resolve(TASKS_DIR) + path.sep)) {
    const err = new Error('任务路径不合法。');
    err.code = 'E_LIMIT';
    err.status = 400;
    throw err;
  }
  return resolved;
}

function papersDir(taskId) {
  return path.join(taskDir(taskId), 'papers');
}

function textDir(taskId) {
  return path.join(taskDir(taskId), 'text');
}

function paperPdfPath(taskId, paperId) {
  if (!PAPER_ID_RE.test(String(paperId))) {
    const err = new Error('文献 ID 不合法。');
    err.code = 'E_LIMIT';
    err.status = 400;
    throw err;
  }
  return path.join(papersDir(taskId), `${paperId}.pdf`);
}

function paperTextPath(taskId, paperId) {
  if (!PAPER_ID_RE.test(String(paperId))) {
    const err = new Error('文献 ID 不合法。');
    err.code = 'E_LIMIT';
    err.status = 400;
    throw err;
  }
  return path.join(textDir(taskId), `${paperId}.json`);
}

function initRuntime(task) {
  if (!task._rt) {
    task._rt = {
      evidenceSeq: 0,
      extractionSeq: 0,
      gapSeq: 0,
      topicSeq: 0,
      negativeSeq: 0,
      extractionFailures: [],
      submittedEvidence: 0,
      verifiedEvidence: 0,
      logs: [],
      warnings: []
    };
  }
  return task._rt;
}

function createTask(buildId) {
  ensureDataDirs();
  const now = new Date();
  const task = {
    id: crypto.randomUUID(),
    install_id: ensureInstallId(),
    build_id: buildId,
    created_at: localIso(now),
    status: 'created',
    phase: 'upload',
    counts: {
      total: 0,
      parsed: 0,
      parse_failed: 0,
      extract_failed: 0,
      extracted: 0
    },
    error_code: null,
    error_message: null,
    papers: [],
    _rt: null
  };
  initRuntime(task);
  fs.mkdirSync(papersDir(task.id), { recursive: true });
  fs.mkdirSync(textDir(task.id), { recursive: true });
  tasks.set(task.id, task);
  saveTask(task);
  return task;
}

function getTask(taskId) {
  if (typeof taskId !== 'string') return null;
  return tasks.get(taskId) || null;
}

function allTasks() {
  return Array.from(tasks.values());
}

function publicTask(task) {
  if (!task) return null;
  return {
    id: task.id,
    build_id: task.build_id,
    created_at: task.created_at,
    status: task.status,
    phase: task.phase,
    counts: { ...task.counts },
    error_code: task.error_code,
    error_message: task.error_message
  };
}

function publicPaper(paper) {
  return {
    id: paper.id,
    filename: paper.filename,
    size: paper.size,
    pages: paper.pages,
    status: paper.status,
    error_code: paper.error_code,
    error_message: paper.error_message,
    extract_status: paper.extract_status || null,
    extract_error_code: paper.extract_error_code || null,
    extract_error_message: paper.extract_error_message || null
  };
}

function publicPapers(task) {
  return task.papers.map(publicPaper);
}

function saveTask(task) {
  if (!task) return;
  const payload = {
    id: task.id,
    install_id: task.install_id,
    build_id: task.build_id,
    created_at: task.created_at,
    status: task.status,
    phase: task.phase,
    counts: { ...task.counts },
    error_code: task.error_code,
    error_message: task.error_message,
    papers: task.papers.map((p) => ({ ...p }))
  };
  writeJsonAtomic(path.join(taskDir(task.id), 'task.json'), payload);
}

function refreshCounts(task) {
  const counts = {
    total: task.papers.length,
    parsed: 0,
    parse_failed: 0,
    extract_failed: 0,
    extracted: 0
  };
  for (const paper of task.papers) {
    if (paper.status === 'parsed') counts.parsed += 1;
    if (paper.status === 'failed') counts.parse_failed += 1;
    if (paper.extract_status === 'failed') counts.extract_failed += 1;
    if (paper.extract_status === 'done') counts.extracted += 1;
  }
  task.counts = counts;
  return counts;
}

function nextPaperId(task) {
  let max = 0;
  for (const paper of task.papers) {
    const match = /^p(\d+)$/.exec(paper.id);
    if (match) max = Math.max(max, Number(match[1]));
  }
  return `p${max + 1}`;
}

function nextEvidenceId(task) {
  const rt = initRuntime(task);
  rt.evidenceSeq += 1;
  return `e${rt.evidenceSeq}`;
}

function nextExtractionId(task) {
  const rt = initRuntime(task);
  rt.extractionSeq += 1;
  return `x${rt.extractionSeq}`;
}

function nextGapId(task) {
  const rt = initRuntime(task);
  rt.gapSeq += 1;
  return `g${rt.gapSeq}`;
}

function nextTopicId(task) {
  const rt = initRuntime(task);
  rt.topicSeq += 1;
  return `tp${rt.topicSeq}`;
}

function nextNegativeId(task) {
  const rt = initRuntime(task);
  rt.negativeSeq += 1;
  return `n${rt.negativeSeq}`;
}

function saveText(taskId, paperId, pages) {
  const file = paperTextPath(taskId, paperId);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  writeJsonAtomic(file, { paper_id: paperId, pages });
}

function readText(taskId, paperId) {
  return readJsonSafe(paperTextPath(taskId, paperId), null);
}

function saveExtraction(task, extractions, evidence, stats) {
  writeJsonAtomic(path.join(taskDir(task.id), 'extraction.json'), {
    extractions,
    evidence,
    stats: stats || null
  });
}

function readExtraction(taskId) {
  return readJsonSafe(path.join(taskDir(taskId), 'extraction.json'), {
    extractions: [],
    evidence: [],
    stats: null
  });
}

function saveGaps(task, gaps, negativeEvidence) {
  writeJsonAtomic(path.join(taskDir(task.id), 'gaps.json'), {
    gaps,
    negative_evidence: negativeEvidence
  });
}

function readGaps(taskId) {
  return readJsonSafe(path.join(taskDir(taskId), 'gaps.json'), {
    gaps: [],
    negative_evidence: []
  });
}

function saveTopics(task, topics) {
  writeJsonAtomic(path.join(taskDir(task.id), 'topics.json'), { topics });
}

function readTopics(taskId) {
  const data = readJsonSafe(path.join(taskDir(taskId), 'topics.json'), { topics: [] });
  return Array.isArray(data.topics) ? data.topics : [];
}

function deletePaperFiles(taskId, paperId) {
  for (const file of [paperPdfPath(taskId, paperId), paperTextPath(taskId, paperId)]) {
    try {
      fs.unlinkSync(file);
    } catch {
      /* 文件不存在即可 */
    }
  }
}

function deleteTaskFiles(taskId) {
  const dir = taskDir(taskId);
  fs.rmSync(dir, { recursive: true, force: true });
}

function removeTask(taskId) {
  const task = getTask(taskId);
  if (task) tasks.delete(taskId);
  deleteTaskFiles(taskId);
}

function appendLog(task, message, meta = {}) {
  const rt = initRuntime(task);
  const parts = [`[${localIso()}]`];
  parts.push(`phase=${task.phase || '-'}`);
  if (meta.paperId) parts.push(`paper=${meta.paperId}`);
  if (meta.filename) parts.push(`file=${redactSecrets(meta.filename)}`);
  if (meta.code) parts.push(`code=${meta.code}`);
  parts.push(redactSecrets(String(message || '')).slice(0, 800));
  const line = parts.join(' ').replace(/[\r\n]+/g, ' ');
  rt.logs.push(line);
  if (rt.logs.length > 500) rt.logs.shift();
  try {
    fs.appendFileSync(path.join(taskDir(task.id), 'log.txt'), line + '\n', 'utf8');
  } catch {
    /* 日志失败不阻断主流程 */
  }
}

function readLog(taskId) {
  try {
    return fs.readFileSync(path.join(taskDir(taskId), 'log.txt'), 'utf8');
  } catch {
    return '';
  }
}

function cleanupOldTasks(installId, maxAgeMs = 7 * 24 * 60 * 60 * 1000) {
  ensureDataDirs();
  const now = Date.now();
  let removed = 0;
  for (const name of fs.readdirSync(TASKS_DIR)) {
    if (!TASK_ID_RE.test(name)) continue;
    const dir = path.join(TASKS_DIR, name);
    const data = readJsonSafe(path.join(dir, 'task.json'), null);
    if (!data) continue;
    if (data.install_id && data.install_id !== installId) continue;
    const active = ['parsing', 'extracting', 'comparing', 'generating', 'stopping'].includes(data.status);
    if (active) continue;
    const created = Date.parse(data.created_at);
    if (!Number.isFinite(created)) continue;
    if (now - created > maxAgeMs) {
      try {
        fs.rmSync(dir, { recursive: true, force: true });
        removed += 1;
      } catch {
        /* 忽略单目录清理失败 */
      }
    }
  }
  return removed;
}

/* ---------- 单实例锁与启动回传 ---------- */

function acquireInstanceLock() {
  ensureDataDirs();
  try {
    const fd = fs.openSync(LOCK_FILE, 'wx');
    fs.writeFileSync(fd, JSON.stringify({ pid: process.pid, started_at: localIso() }), 'utf8');
    fs.closeSync(fd);
    return { acquired: true };
  } catch (err) {
    if (err.code !== 'EEXIST') throw err;
    const lock = readJsonSafe(LOCK_FILE, null);
    const pid = lock && Number(lock.pid);
    if (pid && pid !== process.pid) {
      try {
        process.kill(pid, 0);
        return { acquired: false, pid, url: readRuntimeUrl() };
      } catch {
        /* 进程不存在，清理陈旧锁 */
      }
    }
    try {
      fs.unlinkSync(LOCK_FILE);
    } catch {
      /* 忽略 */
    }
    const fd = fs.openSync(LOCK_FILE, 'wx');
    fs.writeFileSync(fd, JSON.stringify({ pid: process.pid, started_at: localIso() }), 'utf8');
    fs.closeSync(fd);
    return { acquired: true };
  }
}

function releaseInstanceLock() {
  const lock = readJsonSafe(LOCK_FILE, null);
  if (lock && Number(lock.pid) === process.pid) {
    try {
      fs.unlinkSync(LOCK_FILE);
    } catch {
      /* 忽略 */
    }
  }
}

function writeRuntimeUrl(url) {
  ensureDataDirs();
  fs.writeFileSync(URL_FILE, url, 'utf8');
}

function readRuntimeUrl() {
  try {
    return fs.readFileSync(URL_FILE, 'utf8').trim();
  } catch {
    return '';
  }
}

function clearRuntimeUrl() {
  try {
    fs.unlinkSync(URL_FILE);
  } catch {
    /* 忽略 */
  }
}

function writeStartupError(code, message, extra = '') {
  ensureDataDirs();
  const text = `${code}|${message}${extra ? `|${extra}` : ''}`;
  try {
    fs.writeFileSync(STARTUP_ERROR_FILE, text, 'utf8');
  } catch {
    /* 忽略 */
  }
}

function clearStartupError() {
  try {
    fs.unlinkSync(STARTUP_ERROR_FILE);
  } catch {
    /* 忽略 */
  }
}

module.exports = {
  DATA_DIR,
  TASKS_DIR,
  lockFile: LOCK_FILE,
  urlFile: URL_FILE,
  startupErrorFile: STARTUP_ERROR_FILE,
  ensureDataDirs,
  ensureInstallId,
  localIso,
  taskDir,
  papersDir,
  textDir,
  paperPdfPath,
  paperTextPath,
  createTask,
  getTask,
  allTasks,
  publicTask,
  publicPaper,
  publicPapers,
  saveTask,
  refreshCounts,
  nextPaperId,
  nextEvidenceId,
  nextExtractionId,
  nextGapId,
  nextTopicId,
  nextNegativeId,
  saveText,
  readText,
  saveExtraction,
  readExtraction,
  saveGaps,
  readGaps,
  saveTopics,
  readTopics,
  deletePaperFiles,
  removeTask,
  appendLog,
  readLog,
  cleanupOldTasks,
  acquireInstanceLock,
  releaseInstanceLock,
  writeRuntimeUrl,
  readRuntimeUrl,
  clearRuntimeUrl,
  writeStartupError,
  clearStartupError,
  assertTaskId
};
