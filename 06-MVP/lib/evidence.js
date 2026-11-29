'use strict';

/**
 * 证据与输出校验：
 * - 证据只保留 verified=true 的记录；
 * - A/B 类缺口必须有至少一条本页可定位原句；B 类至少两篇文献；
 * - C 类必须有批次级负证据（≥5 篇已审阅、比对范围、未命中说明、最接近反例原句）；
 * - 选题 0 条证据不输出，1 条证据标 insuffucient，≥2 条为合格。
 */

function asString(value) {
  if (value == null) return '';
  return String(value).trim();
}

function unique(values) {
  return Array.from(new Set(values.filter((v) => v != null)));
}

function pickConfidence(type, raw) {
  const value = asString(raw).toLowerCase();
  if (type === 'A') {
    return value === 'high' ? 'high' : 'medium';
  }
  if (type === 'B') {
    return value === 'low' ? 'low' : 'medium';
  }
  if (type === 'C') {
    if (value === 'low') return 'low';
    return 'medium';
  }
  return 'low';
}

function evidenceObjects(ids, evidenceById) {
  const result = [];
  const seen = new Set();
  for (const id of Array.isArray(ids) ? ids : []) {
    const evidence = evidenceById.get(String(id));
    if (!evidence || evidence.verified !== true) continue;
    if (seen.has(evidence.id)) continue;
    seen.add(evidence.id);
    result.push(evidence);
  }
  return result;
}

/**
 * 校验并规范化一个缺口。返回 { gap, negativeEvidence } 或 null。
 * 不分配全局 ID（由调用方分配）。
 */
function validateGap(raw, ctx) {
  if (!raw || typeof raw !== 'object') return null;
  const type = asString(raw.type).toUpperCase();
  if (!['A', 'B', 'C'].includes(type)) return null;
  if (type !== 'A' && ctx.extractionPaperCount < 5) return null;

  const directEvidence = evidenceObjects(raw.evidence_ids, ctx.evidenceById);
  const directPaperIds = unique(directEvidence.map((e) => e.paper_id));

  const title = asString(raw.title);
  const description = asString(raw.description);
  const reasoning = asString(raw.reasoning);
  if (!title || !description || !reasoning) return null;

  let negativeEvidence = null;
  let allEvidence = directEvidence;

  if (type === 'A') {
    if (directEvidence.length < 1) return null;
  } else if (type === 'B') {
    if (directEvidence.length < 2 || directPaperIds.length < 2) return null;
  } else if (type === 'C') {
    const rawNeg = raw.negative_evidence || raw.negativeEvidence || null;
    if (!rawNeg || typeof rawNeg !== 'object') return null;
    const reviewed = unique((Array.isArray(rawNeg.reviewed_paper_ids) ? rawNeg.reviewed_paper_ids : [])
      .map((id) => asString(id))
      .filter((id) => ctx.validPaperIds.has(id)));
    if (reviewed.length < 5) return null;
    const scope = asString(rawNeg.scope);
    const noHit = asString(rawNeg.no_hit_summary);
    if (!scope || !noHit) return null;
    const closest = evidenceObjects(rawNeg.closest_counterexample_evidence_ids, ctx.evidenceById);
    if (!closest.length) return null;
    negativeEvidence = {
      id: null,
      reviewed_paper_ids: reviewed,
      scope,
      no_hit_summary: noHit,
      closest_counterexample_evidence_ids: closest.map((e) => e.id)
    };
    allEvidence = evidenceObjects(
      [...directEvidence.map((e) => e.id), ...closest.map((e) => e.id)],
      ctx.evidenceById
    );
  }

  if (!allEvidence.length) return null;
  const evidenceIds = allEvidence.map((e) => e.id);
  const paperIds = type === 'C'
    ? unique([...negativeEvidence.reviewed_paper_ids, ...allEvidence.map((e) => e.paper_id)])
    : unique(allEvidence.map((e) => e.paper_id));

  const gap = {
    id: null,
    type,
    title,
    description,
    paper_ids: paperIds,
    evidence_ids: evidenceIds,
    negative_evidence_id: null,
    reasoning,
    confidence: pickConfidence(type, raw.confidence),
    provenance: type === 'A' ? 'explicit' : 'inferred'
  };
  return { gap, negativeEvidence };
}

function evidenceCount(topic) {
  return Array.isArray(topic.evidence_ids) ? topic.evidence_ids.length : 0;
}

function explicitCount(topic) {
  const provenance = topic.field_provenance || {};
  return Object.values(provenance).filter((value) => value === 'explicit').length;
}

function normalizeScore(value) {
  if (value == null || value === '') return null;
  const number = Number(value);
  if (!Number.isFinite(number)) return null;
  return Math.max(1, Math.min(5, Math.round(number)));
}

/**
 * PRD F07 排序：证据充分度（sufficient 优先、证据数）→ 数据可得性 → 方法可行性。
 * data_score / method_score 为模型输出的内部 1–5 分，不展示；缺失时回退原有规则。
 */
function compareTopics(a, b) {
  const suff = (b.sufficiency === 'sufficient' ? 1 : 0) - (a.sufficiency === 'sufficient' ? 1 : 0);
  if (suff !== 0) return suff;
  const ev = evidenceCount(b) - evidenceCount(a);
  if (ev !== 0) return ev;
  const dataA = Number.isFinite(a.data_score) ? a.data_score : 0;
  const dataB = Number.isFinite(b.data_score) ? b.data_score : 0;
  if (dataA !== dataB) return dataB - dataA;
  const methodA = Number.isFinite(a.method_score) ? a.method_score : 0;
  const methodB = Number.isFinite(b.method_score) ? b.method_score : 0;
  if (methodA !== methodB) return methodB - methodA;
  const ex = explicitCount(b) - explicitCount(a);
  if (ex !== 0) return ex;
  const gapA = (a.gap_ids && a.gap_ids[0]) || '';
  const gapB = (b.gap_ids && b.gap_ids[0]) || '';
  if (gapA !== gapB) return String(gapA).localeCompare(String(gapB));
  return String(a.title).localeCompare(String(b.title), 'zh-CN');
}

/**
 * 校验并规范化一个选题。0 条有效证据返回 null（不输出）；
 * 1 条有效证据保留但标 insufficient；≥2 条为 sufficient。
 */
function validateTopic(raw, ctx) {
  if (!raw || typeof raw !== 'object') return null;
  const evidence = evidenceObjects(raw.evidence_ids, ctx.evidenceById);
  if (!evidence.length) return null;
  const evidenceIds = evidence.map((e) => e.id);

  const title = asString(raw.title);
  const researchQuestion = asString(raw.research_question);
  const variablesFramework = asString(raw.variables_framework);
  const method = asString(raw.method);
  const dataAvailability = asString(raw.data_availability);
  const innovation = asString(raw.innovation);
  const risks = asString(raw.risks);
  const alternatives = asString(raw.alternatives);
  if (!title || !researchQuestion || !variablesFramework || !method ||
      !dataAvailability || !innovation || !risks || !alternatives) {
    return null;
  }

  const gapIds = unique((Array.isArray(raw.gap_ids) ? raw.gap_ids : [])
    .map((id) => asString(id))
    .filter((id) => ctx.gapIds.has(id)));
  if (!gapIds.length) return null;

  let extractionIds = unique((Array.isArray(raw.extraction_ids) ? raw.extraction_ids : [])
    .map((id) => asString(id))
    .filter((id) => ctx.extractionIds.has(id)));
  if (!extractionIds.length) {
    extractionIds = unique(evidence.map((e) => ctx.paperToExtraction.get(e.paper_id)).filter(Boolean));
  }
  if (!extractionIds.length) return null;

  const provenanceRaw = raw.field_provenance && typeof raw.field_provenance === 'object'
    ? raw.field_provenance
    : {};
  const fieldProvenance = {};
  for (const key of ['method', 'data_availability', 'innovation', 'risks']) {
    const value = asString(provenanceRaw[key]).toLowerCase();
    fieldProvenance[key] = value === 'explicit' ? 'explicit' : 'inferred';
  }

  const sufficient = evidenceIds.length >= 2;
  return {
    id: null,
    title,
    gap_ids: gapIds,
    research_question: researchQuestion,
    variables_framework: variablesFramework,
    extraction_ids: extractionIds,
    method,
    data_availability: dataAvailability,
    innovation,
    risks,
    alternatives,
    evidence_ids: evidenceIds,
    field_provenance: fieldProvenance,
    sufficiency: sufficient ? 'sufficient' : 'insufficient',
    sufficiency_reason: sufficient ? null : '仅 1 条有效证据，未达到合格选题的 2 条证据线。',
    data_score: normalizeScore(raw.data_score),
    method_score: normalizeScore(raw.method_score)
  };
}

/** 合格选题最多保留 5 个；证据不足项附后，最多 5 个。 */
function sortAndTrimTopics(topics) {
  const qualified = topics.filter((t) => t.sufficiency === 'sufficient').sort(compareTopics).slice(0, 5);
  const insufficient = topics.filter((t) => t.sufficiency !== 'sufficient').sort(compareTopics).slice(0, 5);
  return [...qualified, ...insufficient];
}

module.exports = {
  validateGap,
  validateTopic,
  sortAndTrimTopics,
  asString,
  unique
};
