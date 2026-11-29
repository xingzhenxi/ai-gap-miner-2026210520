'use strict';
const fs = require('fs');
const path = require('path');
const { normalizeText } = require(path.join(__dirname, '..', '06-MVP', 'lib', 'pdf'));

const [resultPath, dataDir, taskId] = process.argv.slice(2);
if (!resultPath || !dataDir || !taskId) {
  console.error('usage: node tests/check-result.js <result.json> <dataDir> <taskId>');
  process.exit(2);
}
const r = JSON.parse(fs.readFileSync(resultPath, 'utf8'));
const passes = [];
const fails = [];
const check = (cond, msg) => { (cond ? passes : fails).push(msg); };
const gaps = r.gaps || [];
const topics = r.topics || [];
const evidence = r.evidence || [];
const negs = r.negative_evidence || [];
const papers = r.papers || [];
const evMap = new Map(evidence.map((e) => [e.id, e]));
const gapMap = new Map(gaps.map((g) => [g.id, g]));
const paperMap = new Map(papers.map((p) => [p.id, p]));
const qualified = topics.filter((t) => t.sufficiency === 'sufficient');

check(qualified.length >= 3 && qualified.length <= 5, `qualified topics ${qualified.length} in 3..5`);
check(topics.length <= 10, `topics total ${topics.length} <= 10`);
check(evidence.length > 0, `evidence count ${evidence.length} > 0`);
check(evidence.every((e) => e.verified === true), 'all evidence verified=true');
check(evidence.every((e) => Number.isInteger(e.char_start) && Number.isInteger(e.char_end) && e.char_end > e.char_start), 'char offsets integer and ordered');
check(evidence.every((e) => {
  const p = paperMap.get(e.paper_id);
  return p && p.status === 'parsed' && Number(e.page) >= 1 && Number(e.page) <= Number(p.pages);
}), 'evidence paper parsed and page in range');

let offsetOk = 0;
for (const e of evidence) {
  const tf = path.join(dataDir, 'tasks', taskId, 'text', `${e.paper_id}.json`);
  if (!fs.existsSync(tf)) continue;
  const t = JSON.parse(fs.readFileSync(tf, 'utf8'));
  const pg = (t.pages || []).find((p) => Number(p.page) === Number(e.page));
  if (!pg) continue;
  if (pg.normalized.slice(e.char_start, e.char_end) === normalizeText(e.quote)) offsetOk += 1;
}
check(offsetOk === evidence.length, `offsets match ${offsetOk}/${evidence.length}`);

const types = new Set(gaps.map((g) => g.type));
check(types.has('A') && types.has('B') && types.has('C'), `gap types ${Array.from(types).join(',')} include A/B/C`);
for (const g of gaps) {
  check(Array.isArray(g.evidence_ids) && g.evidence_ids.length >= 1, `gap ${g.id} has >=1 evidence`);
  check((g.evidence_ids || []).every((id) => evMap.has(id) && evMap.get(id).verified === true), `gap ${g.id} evidence ids resolve`);
  if (g.type === 'A') {
    check(g.provenance === 'explicit', `A ${g.id} provenance explicit`);
    check(['high', 'medium'].includes(g.confidence), `A ${g.id} confidence high/medium`);
  } else {
    check(g.provenance === 'inferred', `${g.type} ${g.id} provenance inferred`);
  }
  if (g.type === 'B') {
    check((g.evidence_ids || []).length >= 2, `B ${g.id} >=2 evidence`);
    const paperIds = new Set((g.evidence_ids || []).map((id) => evMap.get(id) && evMap.get(id).paper_id));
    check(paperIds.size >= 2, `B ${g.id} >=2 papers`);
    check(['medium', 'low'].includes(g.confidence), `B ${g.id} confidence medium/low`);
  }
  if (g.type === 'C') {
    check(['low', 'medium'].includes(g.confidence), `C ${g.id} confidence not high`);
    const n = negs.find((x) => x.id === g.negative_evidence_id);
    check(Boolean(n), `C ${g.id} negative evidence resolves`);
    if (n) {
      check((n.reviewed_paper_ids || []).length >= 5, `C ${g.id} reviewed >=5`);
      check((n.reviewed_paper_ids || []).every((id) => paperMap.has(id)), `C ${g.id} reviewed ids valid`);
      check(Boolean(n.scope && n.scope.trim()), `C ${g.id} scope non-empty`);
      check(Boolean(n.no_hit_summary && n.no_hit_summary.trim()), `C ${g.id} no_hit_summary non-empty`);
      check((n.closest_counterexample_evidence_ids || []).length >= 1, `C ${g.id} closest counterexample`);
      check((n.closest_counterexample_evidence_ids || []).every((id) => evMap.has(id)), `C ${g.id} closest resolves`);
    }
  }
}
for (const t of topics) {
  for (const k of ['title', 'research_question', 'variables_framework', 'method', 'data_availability', 'innovation', 'risks', 'alternatives']) {
    check(typeof t[k] === 'string' && t[k].trim(), `topic ${t.id} field ${k} non-empty`);
  }
  check(Array.isArray(t.evidence_ids) && t.evidence_ids.length >= 1, `topic ${t.id} >=1 evidence`);
  check((t.evidence_ids || []).every((id) => evMap.has(id)), `topic ${t.id} evidence ids resolve`);
  if (t.sufficiency === 'sufficient') check((t.evidence_ids || []).length >= 2, `topic ${t.id} sufficient >=2 evidence`);
  check(Array.isArray(t.gap_ids) && t.gap_ids.length >= 1 && t.gap_ids.every((id) => gapMap.has(id)), `topic ${t.id} gap_ids resolve`);
  check(t.field_provenance && ['method', 'data_availability', 'innovation', 'risks'].every((k) => ['explicit', 'inferred'].includes(t.field_provenance[k])), `topic ${t.id} provenance complete`);
  if (t.sufficiency === 'insufficient') check(Boolean(t.sufficiency_reason), `topic ${t.id} insufficient reason`);
}

console.log(`PASS ${passes.length}`);
for (const m of passes) console.log(`  PASS ${m}`);
if (fails.length) {
  console.log(`FAIL ${fails.length}`);
  for (const m of fails) console.log(`  FAIL ${m}`);
  process.exitCode = 1;
} else {
  console.log('RESULT: ALL PASS');
}
