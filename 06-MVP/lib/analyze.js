'use strict';

/**
 * 分析编排：解析 → 逐篇抽取（并发 3）→ 证据校验 → 缺口 → 选题。
 * 单篇失败隔离；部分失败/停止 → partial，保留已完成结果；
 * 模型输出经 schema 与证据校验，不合格项丢弃并记录。
 */

const fs = require('node:fs');
const path = require('node:path');
const store = require('./store');
const security = require('./security');
const { parsePdf, normalizeText, findQuoteInPage } = require('./pdf');
const llm = require('./llm');
const { validateGap, validateTopic, sortAndTrimTopics } = require('./evidence');

const PROMPTS = {
  extract: fs.readFileSync(path.join(__dirname, '..', 'prompts', 'extract.md'), 'utf8'),
  gaps: fs.readFileSync(path.join(__dirname, '..', 'prompts', 'gaps.md'), 'utf8'),
  topics: fs.readFileSync(path.join(__dirname, '..', 'prompts', 'topics.md'), 'utf8')
};

const FIELD_DEFS = [
  'title',
  'authors',
  'year',
  'venue',
  'abstract',
  'literature_gap',
  'research_question',
  'core_variables_framework',
  'theory_method',
  'sample_data',
  'main_findings',
  'limitations',
  'future_research'
];

const EXTRACT_CONCURRENCY = 3;
const CHUNK_CHARS = 18000;
const MODEL_VALUE_CHARS = 180;
const MODEL_QUOTE_CHARS = 260;

function compactFields(fields) {
  const out = {};
  for (const [key, value] of Object.entries(fields || {})) {
    out[key] = {
      value: String(value && value.value != null ? value.value : '').slice(0, MODEL_VALUE_CHARS),
      evidence_ids: Array.isArray(value && value.evidence_ids) ? value.evidence_ids : [],
      status: value && value.status ? value.status : 'not_mentioned'
    };
  }
  return out;
}

function compactEvidence(evidence, options = {}) {
  const quoteChars = options.quoteChars || MODEL_QUOTE_CHARS;
  const includeZh = Boolean(options.includeZh);
  const zhChars = options.zhChars || 80;
  return {
    id: evidence.id,
    paper_id: evidence.paper_id,
    page: evidence.page,
    quote: String(evidence.quote || '').slice(0, quoteChars),
    ...(includeZh ? {
      quote_zh: evidence.quote_zh ? String(evidence.quote_zh).slice(0, zhChars) : null
    } : {}),
    field: evidence.field || null
  };
}

function chunkPages(pages, maxChars = CHUNK_CHARS) {
  const chunks = [];
  let current = [];
  let size = 0;
  for (const page of pages) {
    const text = String(page.raw || '');
    if (text.length > maxChars) {
      if (current.length) {
        chunks.push(current);
        current = [];
        size = 0;
      }
      for (let offset = 0; offset < text.length; offset += maxChars) {
        const part = text.slice(offset, offset + maxChars);
        chunks.push([{ page: page.page, raw: part, normalized: normalizeText(part) }]);
      }
      continue;
    }
    if (current.length && size + text.length > maxChars) {
      chunks.push(current);
      current = [];
      size = 0;
    }
    current.push(page);
    size += text.length;
  }
  if (current.length) chunks.push(current);
  return chunks.length ? chunks : [[]];
}

function errorMessageWithNext(err) {
  const message = err && err.message ? err.message : '分析失败。';
  return err && err.next ? `${message}；下一步：${err.next}` : message;
}

function normalizeFieldValue(value) {
  return String(value == null ? '' : value).replace(/\s+/g, ' ').trim();
}

function isEmptyMention(value) {
  const text = normalizeFieldValue(value);
  return !text || /^(未提及|未提到|not mentioned|not_mentioned|n\/a|none)$/i.test(text);
}

function asPageNumber(value) {
  const number = Number(value);
  return Number.isInteger(number) && number > 0 ? number : null;
}

function makeEmptyField() {
  return { value: '未提及', evidence_ids: [], status: 'not_mentioned', reason: null };
}

/**
 * 单篇抽取（不含全局 ID）。返回本地的 extraction + evidence（本地 ID）。
 */
async function extractOnePaper(task, paper, config, budget, signal, isMock, onWarning) {
  let text = store.readText(task.id, paper.id);
  if (!text || !Array.isArray(text.pages)) {
    const parsed = await parsePdf(store.paperPdfPath(task.id, paper.id));
    store.saveText(task.id, paper.id, parsed.pages);
    paper.pages = parsed.numPages;
    text = { pages: parsed.pages };
  }
  const pages = text.pages;
  const chunks = chunkPages(pages);
  const candidates = new Map();
  for (const field of FIELD_DEFS) candidates.set(field, []);
  const stats = { submitted: 0, verified: 0 };

  for (const chunk of chunks) {
    if (task._rt.stopRequested || (signal && signal.aborted)) {
      const err = new Error('已停止');
      err.code = 'E_STOPPED';
      throw err;
    }
    if (budget.exhausted) {
      throw new llm.LLMError('E_LIMIT', '单任务 token 预算已用尽，停止继续抽取。');
    }
    let data;
    if (isMock) {
      data = llm.mockExtract({ filename: paper.filename, pages: chunk });
    } else {
      const userInput = {
        filename: paper.filename,
        pages: chunk.map((page) => ({ page: page.page, text: page.raw }))
      };
      const result = await llm.chatJson({
        config,
        messages: [
          { role: 'system', content: PROMPTS.extract },
          { role: 'user', content: JSON.stringify(userInput) }
        ],
        maxTokens: 16000,
        temperature: 0.2,
        timeoutMs: 120000,
        signal,
        budget,
        onWarning
      });
      data = result.data;
    }
    const fields = data && data.fields && typeof data.fields === 'object' ? data.fields : {};
    for (const field of FIELD_DEFS) {
      const raw = fields[field];
      if (raw && typeof raw === 'object') candidates.get(field).push(raw);
    }
  }

  const fields = {};
  const evidence = [];
  let localSeq = 0;

  for (const field of FIELD_DEFS) {
    let chosen = null;
    let unverifiedReason = null;
    const list = candidates.get(field) || [];
    for (const raw of list) {
      // 先对模型输出脱敏；若 Key 混入 quote，后续证据校验会自然失败并丢弃该证据。
      const value = security.redactSecrets(normalizeFieldValue(raw.value));
      const quote = security.redactSecrets(normalizeFieldValue(raw.quote));
      const quoteZh = security.redactSecrets(normalizeFieldValue(raw.quote_zh));
      const pageNumber = asPageNumber(raw.page);
      if (!quote) {
        if (!isEmptyMention(value) && !unverifiedReason) {
          unverifiedReason = 'E_EVIDENCE_INVALID：模型未提供原句，字段不可靠。';
        }
        continue;
      }
      stats.submitted += 1;
      const pageObj = pageNumber ? pages.find((p) => p.page === pageNumber) : null;
      if (!pageObj) {
        unverifiedReason = unverifiedReason ||
          `E_EVIDENCE_INVALID：页码 ${pageNumber || '缺失'} 不在该文献页范围内。`;
        continue;
      }
      const location = findQuoteInPage(pageObj, quote.slice(0, 1000));
      if (!location) {
        unverifiedReason = unverifiedReason ||
          `E_EVIDENCE_INVALID：原句不是第 ${pageNumber} 页归一化文本的连续子串。`;
        continue;
      }
      localSeq += 1;
      const evidenceId = `le${localSeq}`;
      evidence.push({
        id: evidenceId,
        paper_id: paper.id,
        page: pageNumber,
        quote: quote.slice(0, 1000),
        quote_zh: quoteZh || null,
        field,
        verified: true,
        char_start: location.char_start,
        char_end: location.char_end
      });
      stats.verified += 1;
      chosen = {
        value: isEmptyMention(value) ? quote.slice(0, 1000) : value,
        evidence_ids: [evidenceId],
        status: 'found',
        reason: null
      };
      break;
    }
    if (chosen) {
      fields[field] = chosen;
    } else {
      const anyValue = list
        .map((raw) => security.redactSecrets(normalizeFieldValue(raw.value)))
        .find((v) => !isEmptyMention(v));
      if (unverifiedReason) {
        fields[field] = {
          value: anyValue || '未提及',
          evidence_ids: [],
          status: 'unverified',
          reason: unverifiedReason
        };
      } else {
        fields[field] = makeEmptyField();
      }
    }
  }

  return {
    extraction: { id: null, paper_id: paper.id, fields },
    evidence,
    stats
  };
}

function percentFor(task) {
  const c = task.counts;
  if (task.phase === 'parse') {
    return c.total ? Math.min(10, (c.parsed / c.total) * 10) : 0;
  }
  if (task.phase === 'extract') {
    const done = c.extracted + c.extract_failed;
    return Math.min(85, 10 + (c.parsed ? (done / c.parsed) * 75 : 0));
  }
  if (task.phase === 'compare') return 88;
  if (task.phase === 'generate') return 95;
  if (task.phase === 'done') return 100;
  return 0;
}

async function runTask(task, options) {
  const { config, emit, isMock, signal } = options;
  if (config && config.apiKey) security.setActiveSecrets(config.apiKey);
  const runtime = task._rt || (task._rt = {});
  runtime.warnings = runtime.warnings || [];
  const budget = { limit: llm.TOKEN_LIMIT, used: 0, warned: false, exhausted: false };
  let currentPaper = null;
  let finished = false;
  let extractions = [];
  let evidence = [];
  let stats = { submitted: 0, verified: 0 };
  let gaps = [];
  let negativeEvidence = [];
  let topics = [];

  if (!task._rt.abortController) {
    task._rt.abortController = new AbortController();
  }
  const signalRef = signal || task._rt.abortController.signal;

  const emitTask = () => emit('task', {
    task: store.publicTask(task),
    papers: store.publicPapers(task)
  });

  const emitProgress = () => emit('progress', {
    phase: task.phase,
    percent: Math.round(percentFor(task)),
    counts: { ...task.counts },
    current_paper: currentPaper
  });

  const log = (message, meta) => store.appendLog(task, message, meta || {});

  const saveAndEmit = () => {
    store.refreshCounts(task);
    store.saveTask(task);
    emitTask();
    emitProgress();
  };

  const setPhase = (phase, status) => {
    task.phase = phase;
    if (status) task.status = status;
    log(`阶段：${phase}`);
    emit('phase', { phase, status: task.status });
    saveAndEmit();
  };

  const checkStop = () => {
    if (runtime.stopRequested || (signalRef && signalRef.aborted)) {
      const err = new Error('用户停止分析');
      err.code = 'E_STOPPED';
      throw err;
    }
  };

  const finish = (status, code = null, message = null) => {
    if (finished) return;
    finished = true;
    task.status = status;
    if (status === 'done') task.phase = 'done';
    task.error_code = code || null;
    task.error_message = message ? security.redactSecrets(message) : null;
    runtime.running = false;
    store.refreshCounts(task);
    store.saveTask(task);
    log(`任务结束：${status}${code ? ` ${code}` : ''}${message ? ` ${message}` : ''}`);
    emit('task', { task: store.publicTask(task), papers: store.publicPapers(task) });
    emitProgress();
    emit('done', {
      status,
      counts: { ...task.counts },
      error_code: task.error_code,
      error_message: task.error_message
    });
  };

  const failureSummary = () => {
    const failed = task.papers.filter((p) => p.status === 'failed' || p.extract_status === 'failed');
    if (!failed.length) return { code: null, message: null, count: 0 };
    const first = failed[0];
    return {
      code: first.error_code || first.extract_error_code || null,
      message: `部分文献失败（${failed.length} 篇），结果基于成功文献。`,
      count: failed.length
    };
  };

  try {
    /* ---------- 1. 解析 ---------- */
    setPhase('parse', 'parsing');
    for (const paper of task.papers) {
      checkStop();
      const isPdf = /\.pdf$/i.test(paper.filename);
      if (!isPdf) {
        if (paper.status !== 'failed') {
          paper.status = 'failed';
          paper.error_code = paper.error_code || 'E_PDF_CORRUPT';
          paper.error_message = paper.error_message || '仅支持 PDF（文本型）。';
        }
        continue;
      }
      const hasText = Boolean(store.readText(task.id, paper.id));
      if (paper.status === 'parsed' && hasText) continue;
      if (paper.status === 'failed' && paper.error_code === 'E_LIMIT') continue;
      emit('paper', {
        paper_id: paper.id,
        filename: paper.filename,
        status: 'parsing'
      });
      try {
        const parsed = await parsePdf(store.paperPdfPath(task.id, paper.id));
        store.saveText(task.id, paper.id, parsed.pages);
        paper.status = 'parsed';
        paper.pages = parsed.numPages;
        paper.error_code = null;
        paper.error_message = null;
        log(`解析成功：${parsed.numPages} 页`, { paperId: paper.id, filename: paper.filename });
        emit('paper', {
          paper_id: paper.id,
          filename: paper.filename,
          status: 'parsed',
          pages: parsed.numPages
        });
      } catch (err) {
        paper.status = 'failed';
        paper.error_code = err.code || 'E_PDF_CORRUPT';
        paper.error_message = security.redactSecrets(err.message || 'PDF 解析失败。');
        log(`解析失败：${paper.error_message}`, {
          paperId: paper.id,
          filename: paper.filename,
          code: paper.error_code
        });
        emit('paper', {
          paper_id: paper.id,
          filename: paper.filename,
          status: 'failed',
          error_code: paper.error_code,
          error_message: paper.error_message
        });
        emit('error', {
          code: paper.error_code,
          message: `${paper.filename}：${paper.error_message}`,
          paper_id: paper.id
        });
      }
      saveAndEmit();
    }
    store.refreshCounts(task);
    if (task.counts.parsed === 0) {
      const first = task.papers.find((p) => p.error_code);
      finish('failed', first ? first.error_code : 'E_PDF_NO_TEXT',
        '全部文献解析失败：没有可用的文本型 PDF。请检查扫描件、损坏文件或加密文件。');
      return;
    }

    /* ---------- 2. 逐篇抽取（并发 3） ---------- */
    setPhase('extract', 'extracting');
    const queue = task.papers.filter((p) => p.status === 'parsed');
    const results = [];
    let cursor = 0;
    let fatal = null;

    const worker = async () => {
      while (true) {
        if (fatal) return;
        if (runtime.stopRequested || (signalRef && signalRef.aborted)) return;
        const index = cursor;
        cursor += 1;
        if (index >= queue.length) return;
        const paper = queue[index];
        currentPaper = paper.filename;
        emit('paper', {
          paper_id: paper.id,
          filename: paper.filename,
          status: 'extract_start'
        });
        emitProgress();
        try {
          const result = await extractOnePaper(
            task, paper, config, budget, signalRef, isMock,
            (warning) => emit('warning', warning)
          );
          paper.extract_status = 'done';
          paper.extract_error_code = null;
          paper.extract_error_message = null;
          results.push({ paper, ...result });
          log('抽取完成', { paperId: paper.id, filename: paper.filename });
          emit('paper', {
            paper_id: paper.id,
            filename: paper.filename,
            status: 'extracted',
            evidence_count: result.evidence.length
          });
        } catch (err) {
          if (err && (err.code === 'E_STOPPED' || err.name === 'AbortError')) {
            return;
          }
          paper.extract_status = 'failed';
          paper.extract_error_code = err.code || 'E_JSON_INVALID';
          paper.extract_error_message = security.redactSecrets(err.message || '抽取失败。');
          log(`抽取失败：${paper.extract_error_message}`, {
            paperId: paper.id,
            filename: paper.filename,
            code: paper.extract_error_code
          });
          emit('paper', {
            paper_id: paper.id,
            filename: paper.filename,
            status: 'extract_failed',
            error_code: paper.extract_error_code,
            error_message: paper.extract_error_message
          });
          emit('error', {
            code: paper.extract_error_code,
            message: `${paper.filename}：${paper.extract_error_message}`,
            paper_id: paper.id
          });
          if (err.code === 'E_API_AUTH' || err.code === 'E_LIMIT') {
            fatal = err;
          }
        }
        saveAndEmit();
      }
    };

    await Promise.all(Array.from({ length: EXTRACT_CONCURRENCY }, () => worker()));

    // 按文献顺序稳定分配全局 ID，保证 mock 结果确定性。
    results.sort((a, b) => {
      const na = Number(String(a.paper.id).replace('p', ''));
      const nb = Number(String(b.paper.id).replace('p', ''));
      return na - nb;
    });
    extractions = [];
    evidence = [];
    stats = { submitted: 0, verified: 0 };
    for (const result of results) {
      const idMap = new Map();
      for (const ev of result.evidence) {
        const newId = store.nextEvidenceId(task);
        idMap.set(ev.id, newId);
        evidence.push({ ...ev, id: newId });
      }
      const extraction = result.extraction;
      extraction.id = store.nextExtractionId(task);
      for (const field of FIELD_DEFS) {
        const item = extraction.fields[field];
        if (!item) continue;
        item.evidence_ids = (item.evidence_ids || []).map((id) => idMap.get(id)).filter(Boolean);
      }
      extractions.push(extraction);
      stats.submitted += result.stats.submitted;
      stats.verified += result.stats.verified;
    }
    runtime.submittedEvidence = (runtime.submittedEvidence || 0) + stats.submitted;
    runtime.verifiedEvidence = (runtime.verifiedEvidence || 0) + stats.verified;
    store.saveExtraction(task, extractions, evidence, stats);
    store.refreshCounts(task);

    if (runtime.stopRequested || (signalRef && signalRef.aborted)) {
      store.saveTask(task);
      finish('partial', null, '用户停止分析：已保留已完成文献的抽取结果；未生成缺口与选题。');
      return;
    }
    if (fatal) {
      store.saveTask(task);
      finish(extractions.length ? 'partial' : 'failed', fatal.code, errorMessageWithNext(fatal));
      return;
    }
    if (budget.exhausted) {
      store.saveTask(task);
      finish(extractions.length ? 'partial' : 'failed', 'E_LIMIT',
        '单任务 token 上限已用尽；已完成结果保留，未生成缺口与选题。');
      return;
    }
    if (!extractions.length) {
      const first = task.papers.find((p) => p.extract_error_code);
      finish('failed', first ? first.extract_error_code : 'E_JSON_INVALID',
        '全部文献抽取失败：请检查 API Key、模型服务或 JSON 输出。');
      return;
    }

    const extractionPaperCount = extractions.length;
    const paperById = new Map(task.papers.map((p) => [p.id, p]));

    /* ---------- 3. 缺口 ---------- */
    checkStop();
    setPhase('compare', 'comparing');
    const gapsInput = {
      extraction_paper_count: extractionPaperCount,
      papers: extractions.map((x) => ({
        paper_id: x.paper_id,
        filename: paperById.get(x.paper_id) ? paperById.get(x.paper_id).filename : x.paper_id,
        extraction_id: x.id,
        fields: compactFields(x.fields)
      })),
      evidence: evidence.map((e) => compactEvidence(e, { quoteChars: MODEL_QUOTE_CHARS }))
    };

    let rawGaps;
    if (isMock) {
      rawGaps = llm.mockGaps({
        extractions,
        evidence,
        paperCount: extractionPaperCount
      });
    } else {
      const result = await llm.chatJson({
        config,
        messages: [
          { role: 'system', content: PROMPTS.gaps },
          { role: 'user', content: JSON.stringify(gapsInput) }
        ],
        maxTokens: 12000,
        temperature: 0.2,
        timeoutMs: 120000,
        signal: signalRef,
        budget,
        onWarning: (warning) => emit('warning', warning)
      });
      rawGaps = result.data && Array.isArray(result.data.gaps) ? result.data.gaps : [];
    }
    rawGaps = security.redactDeep(rawGaps);

    const evidenceById = new Map(evidence.map((e) => [e.id, e]));
    const validPaperIds = new Set(extractions.map((x) => x.paper_id));
    const gapCtx = { evidenceById, validPaperIds, extractionPaperCount };
    const gapList = [];
    const negativeList = [];
    const seenGapTitles = new Set();
    let rejectedGaps = 0;
    const rawGapList = Array.isArray(rawGaps) ? rawGaps : [];
    for (const raw of rawGapList) {
      const validated = validateGap(raw, gapCtx);
      if (!validated) {
        rejectedGaps += 1;
        continue;
      }
      const key = `${validated.gap.type}|${validated.gap.title}`;
      if (seenGapTitles.has(key)) {
        rejectedGaps += 1;
        continue;
      }
      seenGapTitles.add(key);
      validated.gap.id = store.nextGapId(task);
      if (validated.negativeEvidence) {
        validated.negativeEvidence.id = store.nextNegativeId(task);
        validated.gap.negative_evidence_id = validated.negativeEvidence.id;
        negativeList.push(validated.negativeEvidence);
      }
      gapList.push(validated.gap);
    }
    gaps = gapList;
    negativeEvidence = negativeList;
    store.saveGaps(task, gaps, negativeEvidence);
    if (rejectedGaps > 0) {
      log(`缺口校验：丢弃 ${rejectedGaps} 条无有效证据/负证据或字段不全的结果`);
      emit('warning', {
        code: 'E_EVIDENCE_INVALID',
        message: `有 ${rejectedGaps} 条缺口因证据或字段不完整被丢弃。`
      });
    }
    emitProgress();

    if (!gaps.length) {
      store.saveTopics(task, []);
      const failures = failureSummary();
      finish(
        failures.count ? 'partial' : 'done',
        failures.code || 'E_GAP_EMPTY',
        failures.message || '本批文献未识别出足够缺口，未生成选题；建议补充文献后重试。'
      );
      return;
    }

    if (extractionPaperCount === 1) {
      store.saveTopics(task, []);
      const failures = failureSummary();
      finish(
        failures.count ? 'partial' : 'done',
        failures.code || 'E_TOPIC_SHORT',
        failures.message || '仅 1 篇文献，未生成选题；建议补充文献（至少 5 篇）后重试。'
      );
      return;
    }

    /* ---------- 4. 选题 ---------- */
    checkStop();
    setPhase('generate', 'generating');
    const topicsInput = {
      gaps,
      extractions: extractions.map((x) => ({ ...x, fields: compactFields(x.fields) })),
      evidence: evidence.map((e) => compactEvidence(e, { quoteChars: 180, includeZh: true, zhChars: 80 }))
    };
    let rawTopics;
    if (isMock) {
      rawTopics = llm.mockTopics({ gaps, extractions, evidence });
    } else {
      const result = await llm.chatJson({
        config,
        messages: [
          { role: 'system', content: PROMPTS.topics },
          { role: 'user', content: JSON.stringify(topicsInput) }
        ],
        maxTokens: 16000,
        temperature: 0.2,
        timeoutMs: 120000,
        signal: signalRef,
        budget,
        onWarning: (warning) => emit('warning', warning)
      });
      rawTopics = result.data && Array.isArray(result.data.topics) ? result.data.topics : [];
    }
    rawTopics = security.redactDeep(rawTopics);
    if (isMock && Array.isArray(rawTopics)) {
      const extractionById = new Map(extractions.map((x) => [x.id, x]));
      for (const rawTopic of rawTopics) {
        if (!rawTopic || typeof rawTopic !== 'object') continue;
        const source = (Array.isArray(rawTopic.extraction_ids) ? rawTopic.extraction_ids : [])
          .map((id) => extractionById.get(id))
          .find(Boolean);
        const sampleFound = Boolean(source && source.fields.sample_data &&
          source.fields.sample_data.status === 'found');
        const methodFound = Boolean(source && source.fields.theory_method &&
          source.fields.theory_method.status === 'found');
        if (rawTopic.data_score == null) rawTopic.data_score = sampleFound ? 4 : 2;
        if (rawTopic.method_score == null) rawTopic.method_score = methodFound ? 4 : 2;
      }
    }

    const paperToExtraction = new Map(extractions.map((x) => [x.paper_id, x.id]));
    const topicCtx = {
      evidenceById,
      gapIds: new Set(gaps.map((g) => g.id)),
      extractionIds: new Set(extractions.map((x) => x.id)),
      paperToExtraction
    };
    const topicList = [];
    let rejectedTopics = 0;
    for (const raw of Array.isArray(rawTopics) ? rawTopics : []) {
      const validated = validateTopic(raw, topicCtx);
      if (!validated) {
        rejectedTopics += 1;
        continue;
      }
      validated.id = store.nextTopicId(task);
      topicList.push(validated);
    }
    topics = sortAndTrimTopics(topicList).map((topic) => {
      const clean = { ...topic };
      delete clean.data_score;
      delete clean.method_score;
      return clean;
    });
    store.saveTopics(task, topics);
    if (rejectedTopics > 0) {
      log(`选题校验：丢弃 ${rejectedTopics} 条字段不全/证据无效的结果`);
      emit('warning', {
        code: 'E_EVIDENCE_INVALID',
        message: `有 ${rejectedTopics} 条选题因字段缺失或证据无效被丢弃。`
      });
    }

    const failures = failureSummary();
    const qualified = topics.filter((t) => t.sufficiency === 'sufficient').length;
    if (qualified < 3) {
      emit('warning', {
        code: 'E_TOPIC_SHORT',
        message: `A01 不通过：合格选题不足 3 个（当前 ${qualified} 个）。证据不足项不计入。`
      });
    }
    finish(
      failures.count ? 'partial' : 'done',
      failures.code || (qualified < 3 ? 'E_TOPIC_SHORT' : null),
      failures.message || (qualified < 3 ? `合格选题不足 3 个（当前 ${qualified} 个）。` : null)
    );
  } catch (err) {
    if (err && (err.code === 'E_STOPPED' || err.name === 'AbortError' || runtime.stopRequested)) {
      try {
        store.saveExtraction(task, extractions, evidence, stats);
      } catch {
        /* 忽略 */
      }
      finish('partial', null, '用户停止分析：已完成结果保留，任务未完成。');
      return;
    }
    const code = err && err.code && err.code !== 'E_STOPPED' ? err.code : null;
    const message = errorMessageWithNext(err);
    log(`分析异常：${code || 'NO_CODE'} ${message}`);
    try {
      store.saveExtraction(task, extractions, evidence, stats);
    } catch {
      /* 忽略 */
    }
    finish(extractions.length ? 'partial' : 'failed', code, message);
  }
}

module.exports = {
  runTask,
  chunkPages,
  FIELD_DEFS,
  EXTRACT_CONCURRENCY
};
