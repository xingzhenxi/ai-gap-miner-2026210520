'use strict';

/**
 * Test 角色独立单元测试（不是 Dev 的实现文件）：
 * 覆盖 normalizeText / findQuoteInPage / 缺口与选题规则 / 排序 / 转义 / Key 脱敏。
 *
 * 运行（项目根或 06-MVP 均可）：
 *   node --test tests/unit.test.js
 *   cd 06-MVP && node --test ../tests/unit.test.js
 */

const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const LIB = path.join(__dirname, '..', '06-MVP', 'lib');
const pdf = require(path.join(LIB, 'pdf.js'));
const evidence = require(path.join(LIB, 'evidence.js'));
const security = require(path.join(LIB, 'security.js'));

function makeEvidence(id, paperId, verified = true) {
  return {
    id,
    paper_id: paperId,
    page: 1,
    quote: `quote-${id}`,
    verified
  };
}

function gapCtx(evidenceList, options = {}) {
  return {
    evidenceById: new Map(evidenceList.map((e) => [e.id, e])),
    validPaperIds: new Set(options.validPaperIds || evidenceList.map((e) => e.paper_id)),
    extractionPaperCount: options.extractionPaperCount == null ? 6 : options.extractionPaperCount
  };
}

function baseTopic(overrides = {}) {
  return {
    title: '候选选题',
    gap_ids: ['g1'],
    research_question: '研究问题？',
    variables_framework: '变量/框架',
    extraction_ids: ['x1'],
    method: '问卷 + 回归',
    data_availability: '可用',
    innovation: '创新点',
    risks: '风险',
    alternatives: '替代方案',
    evidence_ids: ['e1', 'e2'],
    field_provenance: {
      method: 'explicit',
      data_availability: 'inferred',
      innovation: 'inferred',
      risks: 'inferred'
    },
    sufficiency: 'sufficient',
    ...overrides
  };
}

function topicCtx(evidenceList, options = {}) {
  return {
    evidenceById: new Map(evidenceList.map((e) => [e.id, e])),
    gapIds: new Set(options.gapIds || ['g1']),
    extractionIds: new Set(options.extractionIds || ['x1']),
    paperToExtraction: new Map(options.paperToExtraction || [['p1', 'x1'], ['p2', 'x1']])
  };
}

function sortTopic(id, options = {}) {
  const n = options.n == null ? 2 : options.n;
  const explicit = options.explicit == null ? 1 : options.explicit;
  const keys = ['method', 'data_availability', 'innovation', 'risks'];
  const fieldProvenance = {};
  keys.forEach((key, index) => {
    fieldProvenance[key] = index < explicit ? 'explicit' : 'inferred';
  });
  return {
    id,
    title: id,
    gap_ids: [options.gap || 'g1'],
    evidence_ids: Array.from({ length: n }, (_, index) => `${id}-e${index}`),
    sufficiency: options.sufficient === false ? 'insufficient' : 'sufficient',
    data_score: options.data == null ? 3 : options.data,
    method_score: options.method == null ? 3 : options.method,
    field_provenance: fieldProvenance
  };
}

/* ---------------- normalizeText ---------------- */

test('normalizeText：空白、NFKC、全角标点、连字符与零宽字符', () => {
  assert.equal(pdf.normalizeText('  a\t b\n\nc  '), 'a b c');
  assert.equal(pdf.normalizeText('ＡＢＣ１２３'), 'ABC123');
  assert.equal(pdf.normalizeText('①'), '1');
  assert.equal(pdf.normalizeText('研究问题：数字化转型，是否成立？'), '研究问题:数字化转型,是否成立?');
  assert.equal(pdf.normalizeText('a—b…c'), 'a-b...c');
  assert.equal(pdf.normalizeText('“引号”'), '"引号"');
  assert.equal(pdf.normalizeText('well-\nbeing'), 'wellbeing');
  assert.equal(pdf.normalizeText('well- being'), 'wellbeing');
  assert.equal(pdf.normalizeText('well-being'), 'well-being');
  assert.equal(pdf.normalizeText('a­b​c'), 'abc');
  assert.equal(pdf.normalizeText('a b'), 'a b');
  assert.equal(pdf.normalizeText(null), '');
  assert.equal(pdf.normalizeText(undefined), '');
});

/* ---------------- findQuoteInPage ---------------- */

test('findQuoteInPage：连续子串、归一化后匹配、char offsets', () => {
  const normalizedPage = pdf.normalizeText('研究问题：是否成立？');
  const page = { page: 1, normalized: normalizedPage };
  const quote = '研究问题：是否成立？';
  const location = pdf.findQuoteInPage(page, quote);
  assert.ok(location);
  assert.deepEqual(location, { char_start: 0, char_end: normalizedPage.length });
  assert.equal(normalizedPage.slice(location.char_start, location.char_end), pdf.normalizeText(quote));

  const chinesePage = { page: 2, normalized: '数字化转型提升项目韧性' };
  const chineseLocation = pdf.findQuoteInPage(chinesePage, '数字化转型');
  assert.deepEqual(chineseLocation, { char_start: 0, char_end: 5 });
  assert.equal(chinesePage.normalized.slice(0, 5), '数字化转型');
});

test('findQuoteInPage：跨行连字符与找不到/空值返回 null', () => {
  const page = { page: 3, normalized: 'abcdef' };
  assert.deepEqual(pdf.findQuoteInPage(page, 'abc-\ndef'), { char_start: 0, char_end: 6 });
  assert.equal(pdf.findQuoteInPage({ normalized: 'abc' }, 'xyz'), null);
  assert.equal(pdf.findQuoteInPage({ normalized: 'abc' }, ''), null);
  assert.equal(pdf.findQuoteInPage(null, 'abc'), null);
  assert.equal(pdf.findQuoteInPage({ normalized: 'abc' }, null), null);
});

/* ---------------- validateGap ---------------- */

test('validateGap：A 类 1 条起、provenance=explicit、置信度限定', () => {
  const evidenceList = [makeEvidence('e1', 'p1')];
  const ctx = gapCtx(evidenceList, { extractionPaperCount: 1 });
  const raw = {
    type: 'A',
    title: '作者明示缺口',
    description: '说明',
    reasoning: '理由',
    evidence_ids: ['e1'],
    confidence: 'high'
  };
  const result = evidence.validateGap(raw, ctx);
  assert.ok(result);
  assert.equal(result.gap.type, 'A');
  assert.equal(result.gap.provenance, 'explicit');
  assert.equal(result.gap.confidence, 'high');
  assert.deepEqual(result.gap.evidence_ids, ['e1']);
  assert.deepEqual(result.gap.paper_ids, ['p1']);

  const low = evidence.validateGap({ ...raw, confidence: 'low' }, ctx);
  assert.equal(low.gap.confidence, 'medium');

  assert.equal(evidence.validateGap({ ...raw, evidence_ids: [] }, ctx), null);
  assert.equal(evidence.validateGap({ ...raw, evidence_ids: ['missing'] }, ctx), null);
  assert.equal(evidence.validateGap({ ...raw, title: '' }, ctx), null);
  assert.equal(evidence.validateGap({ ...raw, reasoning: '' }, ctx), null);
  assert.equal(evidence.validateGap({ ...raw, type: 'D' }, ctx), null);

  const unverified = gapCtx([makeEvidence('e1', 'p1', false)], { extractionPaperCount: 1 });
  assert.equal(evidence.validateGap(raw, unverified), null);
});

test('validateGap：B 类需 ≥2 条证据且 ≥2 篇，抽取篇数 <5 不输出', () => {
  const evidenceList = [makeEvidence('e1', 'p1'), makeEvidence('e2', 'p2')];
  const ctx = gapCtx(evidenceList, { extractionPaperCount: 5 });
  const raw = {
    type: 'B',
    title: '跨文献矛盾',
    description: '说明',
    reasoning: '理由',
    evidence_ids: ['e1', 'e2'],
    confidence: 'low'
  };
  const result = evidence.validateGap(raw, ctx);
  assert.ok(result);
  assert.equal(result.gap.type, 'B');
  assert.equal(result.gap.provenance, 'inferred');
  assert.equal(result.gap.confidence, 'low');
  assert.deepEqual(result.gap.paper_ids.sort(), ['p1', 'p2']);

  const high = evidence.validateGap({ ...raw, confidence: 'high' }, ctx);
  assert.equal(high.gap.confidence, 'medium');

  const samePaper = [makeEvidence('e1', 'p1'), makeEvidence('e3', 'p1')];
  assert.equal(evidence.validateGap(raw, gapCtx(samePaper, { extractionPaperCount: 5 })), null);
  assert.equal(evidence.validateGap(raw, gapCtx(evidenceList, { extractionPaperCount: 4 })), null);
  assert.equal(evidence.validateGap({ ...raw, evidence_ids: ['e1'] }, ctx), null);
});

test('validateGap：C 类负证据字段齐全、≥5 审阅、置信度不得 high', () => {
  const evidenceList = ['p1', 'p2', 'p3', 'p4', 'p5', 'p6']
    .map((paperId, index) => makeEvidence(`e${index + 1}`, paperId));
  const ctx = gapCtx(evidenceList, {
    extractionPaperCount: 6,
    validPaperIds: ['p1', 'p2', 'p3', 'p4', 'p5', 'p6']
  });
  const raw = {
    type: 'C',
    title: '空白与迁移',
    description: '说明',
    reasoning: '批次级负证据',
    evidence_ids: ['e1'],
    confidence: 'high',
    negative_evidence: {
      reviewed_paper_ids: ['p1', 'p2', 'p3', 'p4', 'p5'],
      scope: '字段:方法; 比对范围:...',
      no_hit_summary: '在 5 篇中未发现...',
      closest_counterexample_evidence_ids: ['e1']
    }
  };
  const result = evidence.validateGap(raw, ctx);
  assert.ok(result);
  assert.equal(result.gap.type, 'C');
  assert.equal(result.gap.provenance, 'inferred');
  assert.equal(result.gap.confidence, 'medium');
  assert.equal(result.gap.negative_evidence_id, null);
  assert.equal(result.negativeEvidence.id, null);
  assert.equal(result.negativeEvidence.reviewed_paper_ids.length, 5);
  assert.deepEqual(result.negativeEvidence.closest_counterexample_evidence_ids, ['e1']);
  assert.deepEqual(result.gap.evidence_ids, ['e1']);
  assert.ok(result.gap.paper_ids.includes('p1'));
  assert.ok(result.gap.paper_ids.includes('p5'));

  const fourReviewed = {
    ...raw,
    negative_evidence: { ...raw.negative_evidence, reviewed_paper_ids: ['p1', 'p2', 'p3', 'p4'] }
  };
  assert.equal(evidence.validateGap(fourReviewed, ctx), null);

  const badScope = { ...raw, negative_evidence: { ...raw.negative_evidence, scope: '' } };
  assert.equal(evidence.validateGap(badScope, ctx), null);
  const badNoHit = { ...raw, negative_evidence: { ...raw.negative_evidence, no_hit_summary: '' } };
  assert.equal(evidence.validateGap(badNoHit, ctx), null);
  const noClosest = { ...raw, negative_evidence: { ...raw.negative_evidence, closest_counterexample_evidence_ids: [] } };
  assert.equal(evidence.validateGap(noClosest, ctx), null);
  assert.equal(evidence.validateGap({ ...raw, negative_evidence: null }, ctx), null);

  const oneInvalid = {
    ...raw,
    negative_evidence: { ...raw.negative_evidence, reviewed_paper_ids: ['p1', 'p2', 'p3', 'p4', 'p9'] }
  };
  assert.equal(evidence.validateGap(oneInvalid, ctx), null);

  const oneInvalidPlusFive = {
    ...raw,
    negative_evidence: { ...raw.negative_evidence, reviewed_paper_ids: ['p1', 'p2', 'p3', 'p4', 'p5', 'p9'] }
  };
  const validFive = evidence.validateGap(oneInvalidPlusFive, ctx);
  assert.ok(validFive);
  assert.equal(validFive.negativeEvidence.reviewed_paper_ids.length, 5);
});

/* ---------------- validateTopic ---------------- */

test('validateTopic：0/1/≥2 证据分级与必填字段', () => {
  const evidenceList = [makeEvidence('e1', 'p1'), makeEvidence('e2', 'p2')];
  const ctx = topicCtx(evidenceList);

  const two = evidence.validateTopic(baseTopic(), ctx);
  assert.ok(two);
  assert.equal(two.sufficiency, 'sufficient');
  assert.equal(two.sufficiency_reason, null);
  assert.deepEqual(two.evidence_ids, ['e1', 'e2']);

  const one = evidence.validateTopic(baseTopic({ evidence_ids: ['e1'] }), ctx);
  assert.ok(one);
  assert.equal(one.sufficiency, 'insufficient');
  assert.ok(one.sufficiency_reason && one.sufficiency_reason.trim());

  assert.equal(evidence.validateTopic(baseTopic({ evidence_ids: [] }), ctx), null);
  assert.equal(evidence.validateTopic(baseTopic({ evidence_ids: ['missing'] }), ctx), null);
  assert.equal(evidence.validateTopic(baseTopic({ alternatives: '' }), ctx), null);
  assert.equal(evidence.validateTopic(baseTopic({ gap_ids: [] }), ctx), null);
  assert.equal(evidence.validateTopic(baseTopic({ gap_ids: ['bad-gap'] }), ctx), null);
});

test('validateTopic：extraction_ids 回退、field_provenance 与内部分数归一', () => {
  const evidenceList = [makeEvidence('e1', 'p1'), makeEvidence('e2', 'p2')];
  const ctx = topicCtx(evidenceList);
  const raw = baseTopic({
    extraction_ids: undefined,
    field_provenance: {
      method: 'EXPLICIT',
      data_availability: 'bogus',
      innovation: 'inferred'
    },
    data_score: '0',
    method_score: '10'
  });
  const topic = evidence.validateTopic(raw, ctx);
  assert.ok(topic);
  assert.deepEqual(topic.extraction_ids, ['x1']);
  assert.equal(topic.field_provenance.method, 'explicit');
  assert.equal(topic.field_provenance.data_availability, 'inferred');
  assert.equal(topic.field_provenance.innovation, 'inferred');
  assert.equal(topic.field_provenance.risks, 'inferred');
  assert.equal(topic.data_score, 1);
  assert.equal(topic.method_score, 5);

  const emptyMapCtx = topicCtx(evidenceList, { paperToExtraction: [] });
  assert.equal(evidence.validateTopic(baseTopic({ extraction_ids: undefined }), emptyMapCtx), null);

  const badScores = evidence.validateTopic(baseTopic({ data_score: 'abc', method_score: undefined }), ctx);
  assert.equal(badScores.data_score, null);
  assert.equal(badScores.method_score, null);

  const dedup = evidence.validateTopic(baseTopic({ evidence_ids: ['e1', 'e1', 'e2'] }), ctx);
  assert.deepEqual(dedup.evidence_ids, ['e1', 'e2']);

  const unverifiedCtx = topicCtx([makeEvidence('e1', 'p1', false)]);
  assert.equal(evidence.validateTopic(baseTopic({ evidence_ids: ['e1'] }), unverifiedCtx), null);
});

/* ---------------- compareTopics via sortAndTrimTopics ---------------- */

test('排序：sufficient 优先、证据数优先', () => {
  const sufficient = sortTopic('s', { sufficient: true, n: 2 });
  const insufficient = sortTopic('i', { sufficient: false, n: 9 });
  assert.deepEqual(evidence.sortAndTrimTopics([insufficient, sufficient]).map((t) => t.id), ['s', 'i']);

  const two = sortTopic('two', { n: 2 });
  const three = sortTopic('three', { n: 3 });
  assert.deepEqual(evidence.sortAndTrimTopics([two, three]).map((t) => t.id), ['three', 'two']);
});

test('排序：证据数相同按 data_score → method_score → explicit 数', () => {
  const lowData = sortTopic('low-data', { n: 2, data: 2, method: 2 });
  const highData = sortTopic('high-data', { n: 2, data: 5, method: 2 });
  assert.deepEqual(evidence.sortAndTrimTopics([lowData, highData]).map((t) => t.id), ['high-data', 'low-data']);

  const lowMethod = sortTopic('low-method', { n: 2, data: 5, method: 3 });
  const highMethod = sortTopic('high-method', { n: 2, data: 5, method: 5 });
  assert.deepEqual(evidence.sortAndTrimTopics([lowMethod, highMethod]).map((t) => t.id), ['high-method', 'low-method']);

  const fewExplicit = sortTopic('few-explicit', { n: 2, data: 5, method: 5, explicit: 1 });
  const manyExplicit = sortTopic('many-explicit', { n: 2, data: 5, method: 5, explicit: 4 });
  assert.deepEqual(
    evidence.sortAndTrimTopics([fewExplicit, manyExplicit]).map((t) => t.id),
    ['many-explicit', 'few-explicit']
  );
});

test('排序：合格最多 5 个、不足最多 5 个', () => {
  const qualified = Array.from({ length: 7 }, (_, index) =>
    sortTopic(`q${index}`, { sufficient: true, n: index + 1 }));
  const insufficient = Array.from({ length: 7 }, (_, index) =>
    sortTopic(`i${index}`, { sufficient: false, n: index + 1 }));
  const sorted = evidence.sortAndTrimTopics([...insufficient, ...qualified]);
  assert.equal(sorted.length, 10);
  assert.ok(sorted.slice(0, 5).every((t) => t.sufficiency === 'sufficient'));
  assert.ok(sorted.slice(5).every((t) => t.sufficiency === 'insufficient'));
  assert.equal(sorted[0].evidence_ids.length, 7);
});

/* ---------------- escapeHtml / redactSecrets ---------------- */

test('escapeHtml：& < > " 单引号全部实体化', () => {
  assert.equal(
    security.escapeHtml('<img src=x onerror="alert(1)">'),
    '&lt;img src=x onerror=&quot;alert(1)&quot;&gt;'
  );
  assert.equal(security.escapeHtml("<>&\"'"), '&lt;&gt;&amp;&quot;&#39;');
  assert.equal(security.escapeHtml(null), '');
  assert.equal(security.escapeHtml(0), '0');
});

test('redactSecrets：默认模式脱敏', () => {
  assert.equal(security.redactSecrets('Bearer abc.def'), 'Bearer [REDACTED]');
  assert.equal(security.redactSecrets('sk-abcdef123456'), '[REDACTED_KEY]');
  assert.equal(security.redactSecrets('api_key=abc'), 'api_key=[REDACTED]');
});

test('redactSecrets：setActiveSecrets 覆盖自定义 Key 与 extraSecrets', () => {
  security.setActiveSecrets('testkey-1234567890');
  security.setActiveSecrets(['alpha-secret-1', 'beta-secret-2']);
  assert.equal(
    security.redactSecrets('invalid api key testkey-1234567890'),
    'invalid api key [REDACTED]'
  );
  assert.equal(
    security.redactSecrets('alpha-secret-1 and beta-secret-2'),
    '[REDACTED] and [REDACTED]'
  );
  assert.equal(security.redactSecrets('x custom-123 y', ['custom-123']), 'x [REDACTED] y');
  assert.equal(security.redactSecrets('abc'), 'abc');
  security.setActiveSecrets('abc');
  assert.equal(security.redactSecrets('abc'), 'abc');
});

test('redactDeep：递归脱敏字符串字段且不改数字', () => {
  const input = {
    a: 'testkey-1234567890',
    b: ['alpha-secret-1', 'keep'],
    c: 42,
    d: { e: 'beta-secret-2' }
  };
  const output = security.redactDeep(input);
  assert.deepEqual(output, {
    a: '[REDACTED]',
    b: ['[REDACTED]', 'keep'],
    c: 42,
    d: { e: '[REDACTED]' }
  });
});
