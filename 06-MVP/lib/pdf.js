'use strict';

/**
 * PDF 文本解析：
 * - pdfjs-dist legacy build，逐页 getTextContent()；
 * - 保留 1-based 页码、原始文本与归一化文本；
 * - 简单双栏检测：先整页/跨栏内容，再左栏、右栏；
 * - 归一化用于证据子串匹配（页码不变）。
 */

const fs = require('node:fs');

let pdfjsPromise = null;

function loadPdfjs() {
  if (!pdfjsPromise) {
    pdfjsPromise = import('pdfjs-dist/legacy/build/pdf.mjs').catch(() => import('pdfjs-dist'));
  }
  return pdfjsPromise;
}

const PUNCT_MAP = {
  '、': ',',
  '。': '.',
  '，': ',',
  '；': ';',
  '：': ':',
  '！': '!',
  '？': '?',
  '（': '(',
  '）': ')',
  '【': '[',
  '】': ']',
  '《': '<',
  '》': '>',
  '〈': '<',
  '〉': '>',
  '「': '"',
  '」': '"',
  '『': '"',
  '』': '"',
  '‘': "'",
  '’': "'",
  '‚': "'",
  '‛': "'",
  '“': '"',
  '”': '"',
  '„': '"',
  '‟': '"',
  '‐': '-',
  '‑': '-',
  '‒': '-',
  '–': '-',
  '—': '-',
  '―': '-',
  '−': '-',
  '…': '...',
  '·': '.'
};

/**
 * 归一化：NFKC、去软连字符/零宽字符、合并行末连字符、统一引号/破折号/全角标点、折叠空白。
 * 证据 quote 与页面文本都走同一函数，因此归一化后的连续子串即为有效证据。
 */
function normalizeText(input) {
  if (input == null) return '';
  let s = String(input);
  s = s.normalize('NFKC');
  s = s.replace(/\p{Cf}/gu, '');
  s = s.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '');
  s = s.replace(/([\p{L}\p{N}])-\s*\n\s*([\p{L}])/gu, '$1$2');
  s = s.replace(/([\p{L}])-\s+([\p{L}])/gu, '$1$2');
  s = s.replace(
    /[、。，；：！？（）【】《》〈〉「」『』‘’‚‛“”„‟‐‑‒–—―−…·]/g,
    (ch) => PUNCT_MAP[ch] || ch
  );
  s = s.replace(/[　 \t\r\n\f\v]/g, ' ');
  s = s.replace(/\s+/g, ' ').trim();
  return s;
}

function cleanRawText(text) {
  return String(text || '')
    .replace(/\u0000/g, '')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function buildLinesFromItems(items) {
  if (!items.length) return [];
  const sorted = items.slice().sort((a, b) => {
    if (Math.abs(a.y - b.y) > 1.5) return b.y - a.y;
    return a.x - b.x;
  });
  const groups = [];
  for (const item of sorted) {
    const height = item.height || 10;
    const tolerance = Math.max(2, height * 0.45);
    let group = null;
    for (let i = groups.length - 1; i >= 0; i -= 1) {
      if (Math.abs(groups[i].y - item.y) <= tolerance) {
        group = groups[i];
        break;
      }
      if (groups[i].y - item.y > tolerance * 3) break;
    }
    if (!group) {
      group = { y: item.y, items: [] };
      groups.push(group);
    }
    group.items.push(item);
  }
  groups.sort((a, b) => b.y - a.y);
  const lines = [];
  for (const group of groups) {
    const lineItems = group.items.slice().sort((a, b) => a.x - b.x);
    let text = '';
    let prevEnd = null;
    let prevHeight = 10;
    for (const item of lineItems) {
      if (prevEnd != null) {
        const gap = item.x - prevEnd;
        const needSpace = gap > Math.max(1.2, prevHeight * 0.18) &&
          !/\s$/.test(text) && !/^\s/.test(item.str);
        if (needSpace) text += ' ';
      }
      text += item.str;
      prevEnd = item.x + (Number.isFinite(item.width) ? item.width : 0);
      prevHeight = item.height || prevHeight;
    }
    const clean = text.replace(/\s+/g, ' ').trim();
    if (clean) {
      const x0 = Math.min(...lineItems.map((it) => it.x));
      const x1 = Math.max(...lineItems.map((it) => it.x + (it.width || 0)));
      lines.push({ text: clean, x0, x1, y: group.y });
    }
  }
  return lines;
}

function itemBox(item) {
  const x0 = item.transform[4];
  const y = item.transform[5];
  const height = Math.abs(item.transform[3]) || item.height || 10;
  const width = Number.isFinite(item.width) ? item.width : 0;
  return { x0, x1: x0 + width, y, height };
}

function pageTextFromContent(content, viewportWidth) {
  const items = [];
  for (const raw of content.items || []) {
    if (!raw || typeof raw.str !== 'string') continue;
    const str = raw.str.replace(/\u0000/g, '');
    if (!str.trim()) continue;
    const box = itemBox(raw);
    if (!Number.isFinite(box.x0) || !Number.isFinite(box.y)) continue;
    items.push({ str, x: box.x0, y: box.y, width: box.x1 - box.x0, height: box.height });
  }
  if (!items.length) return '';
  const lines = buildLinesFromItems(items);
  if (!lines.length) return '';

  const mid = viewportWidth / 2;
  const leftItems = items.filter((it) => it.x + it.width / 2 < mid - 4);
  const rightItems = items.filter((it) => it.x + it.width / 2 > mid + 4);
  const crossing = items.length - leftItems.length - rightItems.length;
  const twoColumns = leftItems.length >= 10 && rightItems.length >= 10 &&
    crossing <= Math.max(4, items.length * 0.08);

  if (!twoColumns) {
    return lines.map((line) => line.text).join('\n');
  }

  const spanning = [];
  const left = [];
  const right = [];
  for (const line of lines) {
    if (line.x1 <= mid + viewportWidth * 0.02) left.push(line);
    else if (line.x0 >= mid - viewportWidth * 0.02) right.push(line);
    else spanning.push(line);
  }
  const order = (arr) => arr.slice().sort((a, b) => b.y - a.y);
  return [...order(spanning), ...order(left), ...order(right)]
    .map((line) => line.text)
    .join('\n');
}

/**
 * 加密 PDF 判定：检查文件尾部 trailer 中的 /Encrypt 引用。
 * 即使 pdfjs 以其它错误拒绝，也优先按 E_PDF_ENCRYPTED 归类（A06）。
 */
function looksEncryptedPdf(data) {
  try {
    const buffer = Buffer.from(data.buffer, data.byteOffset, data.byteLength);
    const tail = buffer.subarray(Math.max(0, buffer.length - 131072)).toString('latin1');
    return /\/Encrypt\s+\d+\s+\d+\s+R/.test(tail) || /\/Encrypt\s*<</.test(tail);
  } catch {
    return false;
  }
}

function mapPdfError(err) {
  const name = String(err && err.name || '');
  const message = String(err && err.message || '');
  if (/password/i.test(name) || /password/i.test(message) || name === 'PasswordException') {
    return { code: 'E_PDF_ENCRYPTED', message: 'PDF 已加密，需先解密后再上传。' };
  }
  if (/InvalidPDF|FormatError|Invalid PDF|Missing PDF|bad XRef|stream/i.test(`${name} ${message}`)) {
    return { code: 'E_PDF_CORRUPT', message: 'PDF 文件损坏、截断或格式不合法；若文件实际为 CAJ，请先转换为 PDF。' };
  }
  return { code: 'E_PDF_CORRUPT', message: `PDF 解析失败：${message.slice(0, 120) || '未知原因'}` };
}

async function parsePdf(filePath) {
  const pdfjs = await loadPdfjs();
  let doc = null;
  let loadingTask = null;
  try {
    const data = new Uint8Array(fs.readFileSync(filePath));
    if (data.length === 0) {
      const err = new Error('文件为空。');
      err.code = 'E_PDF_CORRUPT';
      throw err;
    }
    if (looksEncryptedPdf(data)) {
      const err = new Error('PDF 已加密，需先解密后再上传。');
      err.code = 'E_PDF_ENCRYPTED';
      throw err;
    }
    loadingTask = pdfjs.getDocument({
      data,
      useSystemFonts: false,
      disableFontFace: true,
      isEvalSupported: false,
      useWorkerFetch: false,
      verbosity: 0
    });
    doc = await loadingTask.promise;
    if (!doc.numPages || doc.numPages < 1) {
      const err = new Error('PDF 没有可读取的页面。');
      err.code = 'E_PDF_CORRUPT';
      throw err;
    }
    const pages = [];
    let textChars = 0;
    let pagesWithText = 0;
    for (let pageNumber = 1; pageNumber <= doc.numPages; pageNumber += 1) {
      const page = await doc.getPage(pageNumber);
      const viewport = page.getViewport({ scale: 1 });
      const content = await page.getTextContent();
      const raw = cleanRawText(pageTextFromContent(content, viewport.width));
      const normalized = normalizeText(raw);
      if (normalized.length > 0) {
        pagesWithText += 1;
        textChars += normalized.length;
      }
      pages.push({ page: pageNumber, raw, normalized });
      page.cleanup();
    }
    if (textChars < 100 || pagesWithText / doc.numPages < 0.1) {
      const err = new Error('整篇可提取文本过少，可能是扫描件或图片型 PDF。');
      err.code = 'E_PDF_NO_TEXT';
      throw err;
    }
    return { pages, numPages: doc.numPages, textChars, pagesWithText };
  } catch (err) {
    if (err && err.code) throw err;
    const mapped = mapPdfError(err);
    const wrapped = new Error(mapped.message);
    wrapped.code = mapped.code;
    throw wrapped;
  } finally {
    try {
      if (doc) await doc.destroy();
      else if (loadingTask) await loadingTask.destroy();
    } catch {
      /* 清理失败忽略 */
    }
  }
}

/**
 * 校验 quote 是否为某页归一化文本的连续子串。
 * 返回 { char_start, char_end } 或 null。
 */
function findQuoteInPage(page, quote) {
  if (!page || typeof page.normalized !== 'string') return null;
  const normalizedQuote = normalizeText(quote);
  if (!normalizedQuote) return null;
  const index = page.normalized.indexOf(normalizedQuote);
  if (index < 0) return null;
  return { char_start: index, char_end: index + normalizedQuote.length };
}

/** 按行、句号拆分页面原始文本，供 mock 模式选取原句。 */
function splitPageSentences(page) {
  const result = [];
  const lines = String(page && page.raw || '').split('\n');
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    const parts = trimmed.split(/(?<=[。！？!?;；])\s*/).map((s) => s.trim()).filter(Boolean);
    for (const part of parts) {
      if (part.length >= 4 && part.length <= 800) result.push(part);
    }
  }
  return result;
}

module.exports = {
  parsePdf,
  normalizeText,
  findQuoteInPage,
  splitPageSentences,
  cleanRawText,
  loadPdfjs,
  looksEncryptedPdf
};
