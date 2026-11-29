'use strict';

/**
 * OpenAI 兼容模型客户端 + 确定性 Mock。
 * - 默认 DeepSeek：https://api.deepseek.com/v1，deepseek-chat；
 * - 超时 120s，429/超时/5xx 重试 2 次（2s/8s 退避）；
 * - JSON 解析失败修复 1 次；
 * - 单任务 token 预算 500k（API 返回 usage，缺失时按字符估算）；
 * - 不记录、不回显 Authorization 或 Key。
 */

const { assertSafeBaseUrl, redactSecrets } = require('./security');
const { splitPageSentences } = require('./pdf');

const TOKEN_LIMIT = Number.isFinite(Number(process.env.AGM_TOKEN_LIMIT)) && Number(process.env.AGM_TOKEN_LIMIT) > 0
  ? Number(process.env.AGM_TOKEN_LIMIT)
  : 500000;

/**
 * 可选推理强度：只有显式设置 AGM_REASONING_EFFORT=low|medium|high 才发送，
 * 避免对不支持 reasoning_effort 的 provider/model 硬编码导致 400。
 */
function reasoningEffortFromEnv() {
  const value = String(process.env.AGM_REASONING_EFFORT || '').trim().toLowerCase();
  return ['low', 'medium', 'high'].includes(value) ? value : '';
}

class LLMError extends Error {
  constructor(code, message, options = {}) {
    super(message);
    this.name = 'LLMError';
    this.code = code;
    this.status = options.status || null;
    this.retryable = Boolean(options.retryable);
    this.retryAfterMs = options.retryAfterMs || 0;
    this.next = options.next || nextStepFor(code);
  }
}

function nextStepFor(code) {
  switch (code) {
    case 'E_API_AUTH':
      return '检查 API Key 是否正确、是否欠费或权限不足，然后重新测试连接。';
    case 'E_API_RATE':
      return '触发限流，请等待 1–2 分钟后重试，或降低并发/更换模型。';
    case 'E_API_TIMEOUT':
      return '检查网络与 API 服务状态；稍后重试。已完成结果会保留。';
    case 'E_CONFIG':
      return '检查服务商、Base URL 与模型名；远程 Base URL 必须使用 HTTPS。';
    case 'E_JSON_INVALID':
      return '模型返回的 JSON 不合法；可重试该篇，或更换模型。';
    case 'E_LIMIT':
      return '单任务 token 预算已用尽；已完成结果已保留，请缩小批次后重试。';
    default:
      return '';
  }
}

function estimateTokens(text) {
  const length = String(text || '').length;
  if (!length) return 0;
  return Math.ceil(length / 3);
}

function sleep(ms, signal) {
  return new Promise((resolve, reject) => {
    if (signal && signal.aborted) {
      const err = new Error('已停止');
      err.name = 'AbortError';
      reject(err);
      return;
    }
    const timer = setTimeout(resolve, ms);
    if (signal) {
      signal.addEventListener('abort', () => {
        clearTimeout(timer);
        const err = new Error('已停止');
        err.name = 'AbortError';
        reject(err);
      }, { once: true });
    }
  });
}

function parseJsonObject(text) {
  if (text == null) return null;
  let value = String(text).replace(/^﻿/, '').trim();
  if (!value) return null;
  const fence = value.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  if (fence) value = fence[1].trim();
  try {
    const parsed = JSON.parse(value);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : null;
  } catch {
    /* 继续尝试截取 */
  }
  const start = value.indexOf('{');
  const end = value.lastIndexOf('}');
  if (start >= 0 && end > start) {
    const candidate = value.slice(start, end + 1);
    try {
      const parsed = JSON.parse(candidate);
      return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : null;
    } catch {
      return null;
    }
  }
  return null;
}

function sanitizeErrorBody(text) {
  const value = redactSecrets(String(text || '').slice(0, 2000));
  return value.replace(/\s+/g, ' ').trim().slice(0, 300);
}

function readUsage(body, promptText, completionText) {
  const usage = body && body.usage;
  if (usage && Number.isFinite(Number(usage.total_tokens))) {
    return Number(usage.total_tokens);
  }
  return estimateTokens(promptText) + estimateTokens(completionText);
}

function recordBudget(budget, tokens, onWarning) {
  if (!budget) return;
  budget.used += Math.max(0, tokens || 0);
  if (!budget.warned && budget.used >= budget.limit * 0.8) {
    budget.warned = true;
    if (typeof onWarning === 'function') {
      onWarning({
        code: 'E_LIMIT',
        message: `单任务 token 约 ${budget.used} / ${budget.limit}，已超过 80%。`,
        used: budget.used,
        limit: budget.limit
      });
    }
  }
  if (budget.used >= budget.limit) budget.exhausted = true;
}

function checkBudget(budget) {
  if (budget && budget.used >= budget.limit) {
    throw new LLMError('E_LIMIT', `单任务 token 上限 ${budget.limit} 已用尽。`);
  }
}

async function rawChat(config, messages, options) {
  const {
    maxTokens = 5000,
    temperature = 0.2,
    jsonMode = true,
    timeoutMs = 120000,
    signal,
    budget,
    onWarning
  } = options;
  checkBudget(budget);
  const baseUrl = await assertSafeBaseUrl(config.baseUrl);
  const reasoningEffort = reasoningEffortFromEnv();
  const promptText = messages.map((m) => m.content).join('\n');
  const controller = new AbortController();
  let timedOut = false;
  let externalAborted = false;
  const onExternalAbort = () => {
    externalAborted = true;
    controller.abort();
  };
  if (signal) {
    if (signal.aborted) {
      const err = new Error('已停止');
      err.name = 'AbortError';
      err.code = 'E_STOPPED';
      throw err;
    }
    signal.addEventListener('abort', onExternalAbort, { once: true });
  }
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);

  let response;
  let text = '';
  try {
    response = await fetch(`${baseUrl}/chat/completions`, {
      method: 'POST',
      redirect: 'error',
      signal: controller.signal,
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${config.apiKey || ''}`
      },
      body: JSON.stringify({
        model: config.model,
        messages,
        temperature,
        max_tokens: maxTokens,
        stream: false,
        ...(reasoningEffort ? { reasoning_effort: reasoningEffort } : {}),
        ...(jsonMode ? { response_format: { type: 'json_object' } } : {})
      })
    });
    text = await response.text();
  } catch (err) {
    if (externalAborted) {
      const stop = new Error('已停止');
      stop.name = 'AbortError';
      stop.code = 'E_STOPPED';
      throw stop;
    }
    if (timedOut) {
      throw new LLMError('E_API_TIMEOUT', `模型 API 超时（${Math.round(timeoutMs / 1000)} 秒）。`, {
        retryable: true
      });
    }
    throw new LLMError('E_API_TIMEOUT', `无法连接模型 API：${sanitizeErrorBody(err && err.message)}`, {
      retryable: true
    });
  } finally {
    clearTimeout(timer);
    if (signal) signal.removeEventListener('abort', onExternalAbort);
  }

  if (!response.ok) {
    const status = response.status;
    const detail = sanitizeErrorBody(text);
    if (status === 401 || status === 402 || status === 403) {
      throw new LLMError('E_API_AUTH', `API 鉴权失败（HTTP ${status}）：${detail || 'Key 无效或欠费'}`, {
        status
      });
    }
    if (status === 429) {
      const retryAfter = Number(response.headers.get('retry-after'));
      throw new LLMError('E_API_RATE', `API 限流（HTTP 429）：${detail || '请求过于频繁'}`, {
        status,
        retryable: true,
        retryAfterMs: Number.isFinite(retryAfter) ? retryAfter * 1000 : 0
      });
    }
    if (status === 408) {
      throw new LLMError('E_API_TIMEOUT', `API 请求超时（HTTP 408）。`, { status, retryable: true });
    }
    if (status >= 500) {
      throw new LLMError('E_API_TIMEOUT', `模型 API 服务异常（HTTP ${status}）：${detail}`, {
        status,
        retryable: true
      });
    }
    if (status === 400 && jsonMode && /response_format|json_object|json mode/i.test(detail)) {
      const err = new Error('response_format unsupported');
      err.code = 'E_RESPONSE_FORMAT';
      err.status = status;
      throw err;
    }
    throw new LLMError('E_CONFIG', `模型 API 返回 HTTP ${status}：${detail || '请求参数不被接受'}`, {
      status
    });
  }

  let body;
  try {
    body = JSON.parse(text);
  } catch {
    throw new LLMError('E_JSON_INVALID', '模型 API 响应不是合法 JSON。');
  }
  const message = body && body.choices && body.choices[0] && body.choices[0].message;
  let content = message && message.content;
  if (Array.isArray(content)) {
    content = content.map((part) => (typeof part === 'string' ? part : part && part.text) || '').join('');
  }
  if (typeof content !== 'string' || !content.trim()) {
    throw new LLMError('E_JSON_INVALID', '模型返回内容为空。');
  }
  const tokens = readUsage(body, promptText, content);
  recordBudget(budget, tokens, onWarning);
  return { content, usage: body.usage || null, tokens };
}

async function chatWithRetries(config, messages, options) {
  let attempt = 0;
  let useJsonMode = options.jsonMode !== false;
  let responseFormatFallback = false;
  while (attempt <= 2) {
    try {
      return await rawChat(config, messages, { ...options, jsonMode: useJsonMode });
    } catch (err) {
      if (err && err.code === 'E_RESPONSE_FORMAT' && !responseFormatFallback) {
        responseFormatFallback = true;
        useJsonMode = false;
        continue;
      }
      if (err && err.code === 'E_STOPPED') throw err;
      if (err && err.code === 'E_LIMIT') throw err;
      if (err && err.retryable && attempt < 2) {
        const wait = err.retryAfterMs && err.retryAfterMs > 0 ? err.retryAfterMs : (attempt === 0 ? 2000 : 8000);
        await sleep(wait, options.signal);
        attempt += 1;
        continue;
      }
      throw err;
    }
  }
  throw new LLMError('E_API_TIMEOUT', '模型 API 重试后仍失败。');
}

async function chatJson(options) {
  const { config, messages, budget, onWarning, signal } = options;
  if (!config || !config.baseUrl || !config.model) {
    throw new LLMError('E_CONFIG', '模型配置不完整。');
  }
  checkBudget(budget);
  const first = await chatWithRetries(config, messages, { ...options, signal });
  const parsed = parseJsonObject(first.content);
  if (parsed) return { data: parsed, usage: first.usage, tokens: first.tokens };

  checkBudget(budget);
  const repairMessages = [
    {
      role: 'system',
      content: '你是 JSON 修复器。把用户给出的内容修复为合法 JSON。只输出 JSON 对象本身，不要解释，不要添加原文没有的信息。'
    },
    {
      role: 'user',
      content: String(first.content).slice(0, 30000)
    }
  ];
  let repaired;
  try {
    repaired = await chatWithRetries(config, repairMessages, {
      ...options,
      jsonMode: false,
      temperature: 0,
      maxTokens: Math.min(options.maxTokens || 5000, 16000),
      signal
    });
  } catch (err) {
    if (err && ['E_STOPPED', 'E_API_AUTH', 'E_API_RATE', 'E_API_TIMEOUT', 'E_LIMIT', 'E_CONFIG'].includes(err.code)) {
      throw err;
    }
    throw new LLMError('E_JSON_INVALID', '模型返回的 JSON 不合法，自动修复失败。');
  }
  const fixed = parseJsonObject(repaired.content);
  if (!fixed) {
    throw new LLMError('E_JSON_INVALID', '模型返回的 JSON 经 1 次修复后仍不合法。');
  }
  return { data: fixed, usage: repaired.usage, tokens: first.tokens + repaired.tokens };
}

/* ---------------- 测试连接 ---------------- */

async function testConnection(config) {
  if (process.env.MOCK_LLM === '1') {
    return {
      ok: true,
      mock: true,
      message: 'MOCK_LLM=1：模拟连接成功，不需要真实 Key。',
      model: config.model || 'deepseek-chat'
    };
  }
  let baseUrl;
  try {
    baseUrl = await assertSafeBaseUrl(config.baseUrl);
  } catch (err) {
    return { ok: false, code: 'E_CONFIG', message: err.message, status: null, next: nextStepFor('E_CONFIG') };
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 20000);
  try {
    const res = await fetch(`${baseUrl}/models`, {
      method: 'GET',
      redirect: 'error',
      signal: controller.signal,
      headers: { Authorization: `Bearer ${config.apiKey || ''}` }
    });
    const text = await res.text().catch(() => '');
    if (res.status === 200) {
      return { ok: true, message: `连接成功：${config.model} 可用。`, status: 200, model: config.model };
    }
    if (res.status === 401 || res.status === 402 || res.status === 403) {
      return {
        ok: false, code: 'E_API_AUTH', status: res.status,
        message: `API 鉴权失败（HTTP ${res.status}）：${sanitizeErrorBody(text) || 'Key 无效或欠费'}`,
        next: nextStepFor('E_API_AUTH')
      };
    }
    if (res.status === 429) {
      return {
        ok: false, code: 'E_API_RATE', status: 429,
        message: `API 限流（HTTP 429）：${sanitizeErrorBody(text) || '请求过于频繁'}`,
        next: nextStepFor('E_API_RATE')
      };
    }
    if (res.status === 404 || res.status === 405) {
      // 有些 OpenAI 兼容服务不提供 /models，改用最小 chat 请求测试。
      const chat = await testChat(baseUrl, config);
      if (chat) return chat;
    }
    return {
      ok: false, code: 'E_CONFIG', status: res.status,
      message: `连接失败（HTTP ${res.status}）：${sanitizeErrorBody(text) || '请检查 Base URL 与模型名'}`,
      next: nextStepFor('E_CONFIG')
    };
  } catch (err) {
    if (controller.signal.aborted) {
      return {
        ok: false, code: 'E_API_TIMEOUT', status: null,
        message: '测试连接超时（20 秒）。', next: nextStepFor('E_API_TIMEOUT')
      };
    }
    return {
      ok: false, code: 'E_API_TIMEOUT', status: null,
      message: `无法连接：${sanitizeErrorBody(err && err.message)}`, next: nextStepFor('E_API_TIMEOUT')
    };
  } finally {
    clearTimeout(timer);
  }
}

async function testChat(baseUrl, config) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 20000);
  try {
    const res = await fetch(`${baseUrl}/chat/completions`, {
      method: 'POST',
      redirect: 'error',
      signal: controller.signal,
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${config.apiKey || ''}`
      },
      body: JSON.stringify({
        model: config.model,
        messages: [{ role: 'user', content: 'ping' }],
        max_tokens: 1,
        temperature: 0
      })
    });
    const text = await res.text().catch(() => '');
    if (res.ok) {
      return { ok: true, message: `连接成功：${config.model} 可用。`, status: res.status, model: config.model };
    }
    if (res.status === 401 || res.status === 402 || res.status === 403) {
      return {
        ok: false, code: 'E_API_AUTH', status: res.status,
        message: `API 鉴权失败（HTTP ${res.status}）：${sanitizeErrorBody(text)}`,
        next: nextStepFor('E_API_AUTH')
      };
    }
    return {
      ok: false, code: 'E_CONFIG', status: res.status,
      message: `测试请求失败（HTTP ${res.status}）：${sanitizeErrorBody(text)}`,
      next: nextStepFor('E_CONFIG')
    };
  } catch (err) {
    return {
      ok: false, code: 'E_API_TIMEOUT', status: null,
      message: `测试请求失败：${sanitizeErrorBody(err && err.message)}`,
      next: nextStepFor('E_API_TIMEOUT')
    };
  } finally {
    clearTimeout(timer);
  }
}

/* ---------------- 确定性 Mock ---------------- */

const CJK_RE = /[㐀-鿿]/;

const FIELD_ZH = {
  title: '标题',
  authors: '作者',
  year: '年份',
  venue: '期刊/会议',
  abstract: '摘要',
  research_question: '研究问题',
  core_variables_framework: '核心变量/理论框架',
  theory_method: '理论/方法',
  sample_data: '样本/数据',
  main_findings: '主要结论',
  limitations: '局限性',
  future_research: '未来研究方向'
};

const QUOTE_ZH = {
  title: '该句为论文标题。',
  authors: '该句列出了作者信息。',
  year: '该句包含发表年份。',
  venue: '该句列出了期刊或会议信息。',
  abstract: '该句概述了论文摘要。',
  research_question: '该句陈述了研究问题。',
  core_variables_framework: '该句描述了核心变量或理论框架。',
  theory_method: '该句说明了研究方法。',
  sample_data: '该句描述了样本或数据来源。',
  main_findings: '该句报告了主要结论。',
  limitations: '该句指出了研究局限。',
  future_research: '该句提出了未来研究方向。'
};

function clip(value, max) {
  const text = String(value || '').replace(/\s+/g, ' ').trim();
  if (text.length <= max) return text;
  return `${text.slice(0, max - 1)}…`;
}

function hasCJK(text) {
  return CJK_RE.test(String(text || ''));
}

function quoteZh(field, quote) {
  return hasCJK(quote) ? '' : (QUOTE_ZH[field] || '');
}

function rawLines(page) {
  return String(page && page.raw || '')
    .split('\n')
    .map((line) => line.replace(/\s+/g, ' ').trim())
    .filter(Boolean);
}

function pageHits(pages, pattern, options = {}) {
  const results = [];
  for (const page of pages) {
    const sentences = splitPageSentences(page);
    for (const sentence of sentences) {
      if (pattern.test(sentence)) {
        results.push({ page: page.page, sentence });
      }
    }
  }
  if (options.preferQuestion) {
    return results.find((r) => /[?？]/.test(r.sentence)) || results[0] || null;
  }
  return results[0] || null;
}

function firstLineHit(pages) {
  for (const page of pages) {
    for (const line of rawLines(page)) {
      if (line.length >= 4 && line.length <= 180) {
        return { page: page.page, sentence: line };
      }
    }
    break;
  }
  return null;
}

function mockExtract({ pages }) {
  const fields = {};
  const add = (field, hit) => {
    if (!hit || !hit.sentence) return;
    const quote = hit.sentence.trim().slice(0, 800);
    if (!quote) return;
    fields[field] = {
      value: quote,
      quote,
      page: hit.page,
      quote_zh: quoteZh(field, quote)
    };
  };

  add('title', firstLineHit(pages));
  add('authors', pageHits(pages, /作者|Authors?|by\s+[A-Z]/i));
  add('year', pageHits(pages, /(?:19|20)\d{2}/));
  add('venue', pageHits(pages, /期刊|学报|会议|Journal|Conference|Proceedings|Transactions/i));
  add('abstract', pageHits(pages, /^(?:摘要|Abstract)\s*[:：]?/i) ||
    pageHits(pages, /摘要|Abstract/i));
  add('research_question', pageHits(
    pages,
    /研究问题|本文研究|本研究|研究旨在|本文旨在|This study|This paper|research question|aims? to/i,
    { preferQuestion: true }
  ));
  add('core_variables_framework', pageHits(
    pages,
    /核心变量|理论框架|分析框架|变量|框架|模型|framework|variables?|theoretical|model/i
  ));
  add('theory_method', pageHits(
    pages,
    /研究方法|采用|问卷|回归|案例|访谈|实验|method|survey|regression|case stud|interview|experiment/i
  ));
  add('sample_data', pageHits(
    pages,
    /样本数据|样本|数据来源|调查数据|sample and data|survey data|data were|data was|panel data|interview data|respondents?/i
  ));
  add('main_findings', pageHits(
    pages,
    /研究结果|结果|结论|主要发现|findings|results?|conclusion|significant|positive|negative/i
  ));
  add('limitations', pageHits(pages, /局限|不足|limitation|shortcoming/i));
  add('future_research', pageHits(pages, /未来研究|未来|进一步|future research|future stud|further research/i));
  return { fields };
}

function fieldValue(extraction, field) {
  const item = extraction && extraction.fields && extraction.fields[field];
  if (!item || item.status !== 'found') return '';
  return String(item.value || '').trim();
}

function fieldEvidence(extraction, field, evidenceById) {
  const item = extraction && extraction.fields && extraction.fields[field];
  if (!item || !Array.isArray(item.evidence_ids)) return [];
  return item.evidence_ids.map((id) => evidenceById.get(id)).filter(Boolean);
}

function polarity(value) {
  const text = String(value || '').toLowerCase();
  if (/不显著|无显著|没有显著|负向|no significant|not significant|no effect|negative|decrease/i.test(text)) return 'negative';
  if (/显著|正向|提升|改善|positive|significantly|improve|enhance|increase/i.test(text)) return 'positive';
  return 'unknown';
}

function mockGaps({ extractions, evidence, paperCount }) {
  const evidenceById = new Map((evidence || []).map((e) => [e.id, e]));
  const gaps = [];

  // A 类：作者明示（未来研究/局限），最多 2 条
  const aCandidates = [];
  for (const extraction of extractions) {
    for (const field of ['future_research', 'limitations']) {
      const evs = fieldEvidence(extraction, field, evidenceById);
      if (!evs.length) continue;
      aCandidates.push({ extraction, field, evidence: evs[0] });
    }
  }
  const usedAPapers = new Set();
  for (const candidate of aCandidates) {
    if (gaps.filter((g) => g.type === 'A').length >= 2) break;
    if (usedAPapers.has(candidate.extraction.paper_id) &&
        aCandidates.filter((c) => !usedAPapers.has(c.extraction.paper_id)).length > 0) continue;
    const value = fieldValue(candidate.extraction, candidate.field);
    const label = candidate.field === 'future_research' ? '未来研究方向' : '局限性';
    gaps.push({
      type: 'A',
      title: `作者明示：${clip(value || candidate.evidence.quote, 48)}`,
      description: `作者在原文中明确写出${label}：${clip(candidate.evidence.quote, 180)}`,
      paper_ids: [candidate.extraction.paper_id],
      evidence_ids: candidate.evidence.evidence_ids ? candidate.evidence.evidence_ids : [candidate.evidence.id],
      negative_evidence: null,
      reasoning: `该缺口来自作者原文明示的${label}，原句可在第 ${candidate.evidence.page} 页定位，按 A 类（作者明示）输出。`,
      confidence: 'medium',
      provenance: 'explicit'
    });
    usedAPapers.add(candidate.extraction.paper_id);
  }

  // B 类：跨文献矛盾（结论方向相反），需至少 2 篇
  if (extractions.length >= 2) {
    let positive = null;
    let negative = null;
    for (const extraction of extractions) {
      const evs = fieldEvidence(extraction, 'main_findings', evidenceById);
      if (!evs.length) continue;
      const p = polarity(fieldValue(extraction, 'main_findings') || evs[0].quote);
      if (p === 'positive' && !positive) positive = { extraction, evidence: evs[0] };
      if (p === 'negative' && !negative && (!positive || positive.extraction.paper_id !== extraction.paper_id)) {
        negative = { extraction, evidence: evs[0] };
      }
    }
    if (positive && negative) {
      gaps.push({
        type: 'B',
        title: '跨文献矛盾：核心变量关系的结论方向不一致',
        description: `一篇文献报告正向/显著结果：「${clip(positive.evidence.quote, 120)}」；另一篇报告不显著/负向结果：「${clip(negative.evidence.quote, 120)}」。样本与测量口径不同，边界条件尚未澄清。`,
        paper_ids: [positive.extraction.paper_id, negative.extraction.paper_id],
        evidence_ids: [positive.evidence.id, negative.evidence.id],
        negative_evidence: null,
        reasoning: '两篇文献对同一类关系的结论方向相反，且样本、区域或测量口径不同，按 B 类（跨文献矛盾）输出。',
        confidence: 'medium',
        provenance: 'inferred'
      });
    }
  }

  // C 类：批次级负证据，需至少 5 篇成功抽取的文献
  if (paperCount >= 5 && extractions.length >= 5) {
    const reviewed = extractions.map((e) => e.paper_id);
    const methodHits = [];
    const dataHits = [];
    for (const extraction of extractions) {
      const methodEv = fieldEvidence(extraction, 'theory_method', evidenceById)[0];
      if (methodEv) methodHits.push({ extraction, evidence: methodEv });
      const dataEv = fieldEvidence(extraction, 'sample_data', evidenceById)[0];
      if (dataEv) dataHits.push({ extraction, evidence: dataEv });
    }
    const cDefs = [
      {
        hit: methodHits[0],
        scopeLabel: '字段:方法; 比对范围:方法类型与研究对象',
        titleWord: '方法迁移',
        noHit: (n, method, topic) => `在 ${n} 篇已审阅文献中，未发现同时采用「${method}」并针对「${topic}」的实证研究。`
      },
      {
        hit: dataHits[0],
        scopeLabel: '字段:样本/数据; 比对范围:样本类型与纵向设计',
        titleWord: '数据空白',
        noHit: (n, method, topic) => `在 ${n} 篇已审阅文献中，未发现以「${topic}」为对象、采用「${method}」进行纵向追踪的研究。`
      }
    ];
    for (const def of cDefs) {
      if (!def.hit) continue;
      const method = clip(fieldValue(def.hit.extraction, 'theory_method') || def.hit.evidence.quote, 30);
      const topic = clip(fieldValue(def.hit.extraction, 'core_variables_framework') ||
        fieldValue(def.hit.extraction, 'research_question') || def.hit.extraction.fields.title.value, 34);
      const reviewedUnique = Array.from(new Set(reviewed));
      gaps.push({
        type: 'C',
        title: `空白与${def.titleWord}：${clip(method, 24)}与${clip(topic, 24)}的组合`,
        description: `本批 ${reviewedUnique.length} 篇文献中未见同时覆盖「${method}」与「${topic}」的研究；最接近的是第 ${def.hit.evidence.page} 页的反例原句。该判断为 AI 推断，不代表全网。`,
        paper_ids: reviewedUnique,
        evidence_ids: [def.hit.evidence.id],
        negative_evidence: {
          reviewed_paper_ids: reviewedUnique,
          scope: `${def.scopeLabel}; 检索词:${clip(method, 24)} / ${clip(topic, 24)}`,
          no_hit_summary: def.noHit(reviewedUnique.length, method, topic),
          closest_counterexample_evidence_ids: [def.hit.evidence.id]
        },
        reasoning: `批次级负证据：审阅 ${reviewedUnique.length} 篇，按${def.scopeLabel}比对，未命中；附最接近反例原句与页码，按 C 类（AI 推断）输出。`,
        confidence: 'low',
        provenance: 'inferred'
      });
    }
  }

  return gaps;
}

function mockTopics({ gaps, extractions, evidence }) {
  const evidenceById = new Map((evidence || []).map((e) => [e.id, e]));
  const extractionByPaper = new Map((extractions || []).map((x) => [x.paper_id, x]));
  const allEvidence = (evidence || []).slice().sort((a, b) => {
    const na = Number(String(a.id).replace('e', ''));
    const nb = Number(String(b.id).replace('e', ''));
    return na - nb;
  });
  const topics = [];
  const selectedGaps = gaps.slice(0, 5);
  for (const gap of selectedGaps) {
    const ids = new Set();
    for (const id of gap.evidence_ids || []) {
      if (evidenceById.has(id)) ids.add(id);
    }
    const gapPapers = new Set(gap.paper_ids || []);
    for (const ev of allEvidence) {
      if (ids.size >= 2) break;
      if (gapPapers.has(ev.paper_id)) ids.add(ev.id);
    }
    for (const ev of allEvidence) {
      if (ids.size >= 2) break;
      ids.add(ev.id);
    }
    const evidenceIds = Array.from(ids);
    const sourcePapers = Array.from(new Set(evidenceIds.map((id) => evidenceById.get(id).paper_id)));
    const sourceExtraction = sourcePapers.map((pid) => extractionByPaper.get(pid)).find(Boolean) || extractions[0];
    const extractionIds = sourcePapers.map((pid) => extractionByPaper.get(pid)).filter(Boolean).map((x) => x.id);
    const gapTitle = clip(gap.title.replace(/^作者明示：/, ''), 58);
    let title;
    if (gap.type === 'A') title = `回应作者明示：${gapTitle}`;
    else if (gap.type === 'B') title = `检验边界条件：${gapTitle}`;
    else title = `迁移与空白探索：${gapTitle}`;
    const rq = fieldValue(sourceExtraction, 'research_question');
    const variables = fieldValue(sourceExtraction, 'core_variables_framework');
    const method = fieldValue(sourceExtraction, 'theory_method');
    const data = fieldValue(sourceExtraction, 'sample_data');
    topics.push({
      title: clip(title, 90),
      gap_ids: [gap.id],
      research_question: rq
        ? `${clip(rq, 180)} 该问题在「${gapTitle}」情境下是否成立？`
        : `在「${gapTitle}」情境下，核心变量的作用机制与边界条件是什么？`,
      variables_framework: variables
        ? clip(variables, 220)
        : '以缺口涉及的核心构念为自变量，以研究结果为因变量，检验情境与方法的调节作用。',
      extraction_ids: extractionIds,
      method: method ? `在现有方法基础上：${clip(method, 160)}` : '系统综述 + 小样本实证（问卷或案例）。',
      data_availability: data
        ? `本批文献的数据来源：${clip(data, 160)}；可据此设计二次分析，并补充 1–2 个案例。`
        : '本批文献的数据来源可用于二次分析；建议补充 1–2 个案例访谈。',
      innovation: `把「${clip(gap.title, 46)}」转化为可检验的研究问题，并明确证据边界。`,
      risks: '样本可得性与测量一致性存在风险；跨文献变量口径可能不一致。',
      alternatives: '替代方案：先做小样本预研或案例比较，降低数据门槛。',
      evidence_ids: evidenceIds,
      field_provenance: {
        method: 'inferred',
        data_availability: 'inferred',
        innovation: 'inferred',
        risks: 'inferred'
      },
      sufficiency: evidenceIds.length >= 2 ? 'sufficient' : 'insufficient',
      sufficiency_reason: evidenceIds.length >= 2 ? null : '仅 1 条有效证据，未达到合格选题的 2 条证据线。'
    });
  }
  return topics;
}

module.exports = {
  LLMError,
  chatJson,
  testConnection,
  parseJsonObject,
  estimateTokens,
  mockExtract,
  mockGaps,
  mockTopics,
  nextStepFor,
  TOKEN_LIMIT
};
