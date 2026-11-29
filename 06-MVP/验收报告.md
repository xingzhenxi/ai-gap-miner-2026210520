# 验收清单（tests/acceptance.md）

> Accept 角色只读复核结论；最终验收权归用户，本清单只是建议。
> 本清单为 build `20261129-2355` 复签版（v0.5），替代 v0.4。
> 状态：已通过（用户 2026-11-29 终裁）。

## 0. 验收对象与依据

| 项 | 内容 |
| --- | --- |
| PRD | `04-PRD.md` v0.5，2026-11-29 C05 变更后已确认（F04 增加 `literature_gap`）；Q07「页码+原句面板即通过」为已确认口径 |
| MVP | `06-MVP` package v0.1.2；build_id `20261129-2355`；README 同步 |
| Test 报告 | `tests/report.md` v0.6（§9 真实 30 篇、§10 build 2355 复跑、§11 条件闭合） |
| A05 金标准 | `tests/gold-standard.md` v0.2（用户确认；A6/B2/C1；§11.3 8 条抽样表） |
| 真实结果留档 | `tests/real-30/`（result/summary/task/extraction/gaps/topics） |
| 验收依据 | PRD §9.1 A01–A09、§9.2 DoD、§9.4；CLAUDE.md 纪律 3 |
| 验收角色 | Accept（只读）；最终由用户签字/确认 |

关键说明：真实 30 篇运行在 build 1645（C05 同代码）；build 2355 仅 build/version/README/server fallback 元数据变化，§10/§11 已在 2355 上复跑 smoke、`npm test`、A09、UI E2E 与 A01/A08 补充证据。

## 1. A01–A09 逐条判定

| 编号 | 验收项 | 判定 | 证据 | 口径/观察 |
| --- | --- | --- | --- | --- |
| A01 | 主线跑通 | **PASS** | 真实 30 篇 → 30/30 解析、30/30 抽取、4 合格选题、29 gaps、333 证据、747s；§11.1 真实 30 篇 UI 上传/解析 30/30、4 选题、无控制台错误；build 2355 smoke PASS | UI 30 为 MOCK_LLM 验证 UI 路径，真实抽取以 API 30 篇为准 |
| A02 | 证据可回溯 | **PASS** | 3 个选题各抽 1 条，`findQuoteInPage` 3/3：N28 p4/e154、N13 p2/e69、N12 p3/e271 | 随机方法/种子未单独记录，非阻断 |
| A03 | 规模与耗时 | **PASS** | 747s = 12.45 分钟 ≤30 分钟；含重试等待，不含上传/配置；本机 Windows 11/16GB/DeepSeek flash | CPU 核数/带宽未单独记录，结论稳健 |
| A04 | 解析成功率 | **PASS** | 30/30 parsed ≥27；`tests/real-30/summary.json` | 英文 10 篇仅 T02/T03 子集 |
| A05 | 输出完整与分类 | **PASS（用户同意的 8 条抽样口径）** | 金标准 v0.2（A6/B2/C1）；8 条 A5/B2/C1，7/8=87.5%；三类各 ≥1；无无证据缺口；C 负证据齐全 | **A/B 边界风险**：g7「未达成共识」标 A，金标准 G4/G5 标 B；g13/g15 同类风险；严格口径需修后复验，不写成无条件全正确 |
| A06 | 边界处理 | **PASS** | 扫描件 `E_PDF_NO_TEXT`；损坏/截断/空 `E_PDF_CORRUPT`；加密 `E_PDF_ENCRYPTED`；真实 `.caj` `E_CAJ`；CAJ 改名 `.pdf` `E_PDF_CORRUPT`；不崩溃 | — |
| A07 | 有用性 | **PASS（用户终裁）** | 用户选选题 1「工业机器人应用、超时工作与劳动者健康」；理由「数据可得」 | 不接受 AI 自评 |
| A08 | 数据边界 | **PASS** | CSRF/Origin/Host/CSP/路径穿越/文件名穿越/XSS；SEC-07/08 Key 0；§11.2 页面/JS/CSS/health/task/result 0 命中、server.log 0，仅本机 config 含 Key | 观察项已闭合 |
| A09 | P1/启动 | **PASS** | `a09-dynamic` 27/27；刷新/SSE、英文 quote_zh、停止 partial、E_INSTANCE、E_PORT；F13 复制成功 | F13/R-01、R-03 非阻断观察 |

**A 线小结：A01–A09 全部 PASS。** A05 按用户同意抽样口径 7/8=87.5%，A/B 边界风险记录在案；A02/A03 文档观察、A09 的 F13/R-01 非阻断。

## 2. DoD 对照

| DoD 项 | 判定 | 说明 |
| --- | --- | --- |
| P0 F01–F10、F14 | **PASS** | 静态 S-02–S-22；build 2355 smoke/UI；真实 30 篇 A01–A05；F03 按 Q07 已知限制，不阻断 F08 |
| P1 F11–F13、F15 | **PASS** | A09 27/27；F13 UI 复制成功；F15 停止 partial 已验；R-01/R-03 非阻断观察 |
| A01–A09 全部 PASS | **PASS** | A01–A09 均 PASS；A05 按用户口径；A01 30 篇 UI+API；A08 全量扫描闭合 |
| Test 报告 | **PASS（文档要素）** | v0.6；130 项；§9/§10/§11 证据；报告第 8 行旧环境说明为非阻断观察 |
| Accept 只读复核 | **PASS** | 本清单 |
| README | **PASS** | v0.1.2/build 2355；安装/启动/配置/格式/限制/错误/费用 |
| 主流程无死链/空白按钮/控制台报错 | **PASS** | §11.1 30 篇 UI；§10 6 篇子集复制/iframe |
| 30 篇实跑 | **PASS** | 30/30 解析+抽取、4 选题、333 证据、747s；A02 3/3；A05 7/8 |
| 版本/CHANGELOG/dialog | **PASS** | build 2355 快照；CHANGELOG v0.6；dialog 至 23:55；tests/real-30 留档 |
| 无范围外功能 | **PASS** | C05 literature_gap 已批准；无范围外 API |

## 3. F03/F04 与关键边界

- **F03 无文本层高亮**：Q07 已确认「页码+原句面板即通过」；用户未要求高亮。记为已知限制，不阻断 F08/DoD；若后续要求字面高亮，F08 重开。
- **F04 单元测试**：`npm test` 15/15 PASS，S-24 关闭。
- **A05 A/B 边界**：g7（及 g13/g15 同类）「未达成共识/争论」标 A，金标准 G4/G5 标 B；按用户同意抽样口径 7/8 PASS；严格口径需修后复验。
- **A01 UI 30**：§11.1 真实 30 篇 PDF 经浏览器上传/解析 30/30、4 选题、无控制台错误；MOCK_LLM 仅验证 UI 路径。
- **A08 全量**：§11.2 页面/JS/CSS/health/task/result 与 server.log Key 0；仅本机 config 含 Key。
- **阶段五试用记录**：`05-原型/试用记录.md` 仍空白；作为过程记录待补，不计入 A01–A09/DoD，不改变技术验收结论。

## 4. 过程证据

- `tests/report.md` v0.6；`tests/real-30/` 六类 JSON；`tests/gold-standard.md` v0.2；`tests/unit.test.js`、`tests/a09-dynamic.js`、`tests/stub-llm.js`、`tests/check-result.js`。
- `dialog.md`、`CHANGELOG.md`、`versions/` 已记录 C05、build 2355、真实 30 篇、A05/A07/A08 补充。
- 残余：55 项动态/12 部分项未执行（回归/边缘覆盖，不改变本轮 A01–A09）；阶段五试用记录待补。

## 5. 结论

**通过（Accept 建议；PRD/MVP 技术验收）。**

一句话理由：A01–A09 在真实 30 篇、真实 UI、A05 用户同意抽样口径（7/8=87.5%）、A08 全量 Key 扫描与 build 2355 复跑证据下全部 PASS，DoD 各项闭合；F03 按 Q07 记为已知限制，F04 已关闭，阶段五试用记录作为过程记录待补，不影响 A01–A09/DoD 技术判定。

补充：A05 为「按用户同意的 8 条抽样口径」PASS，不是无条件全量正确；g7/g13/g15 的 A/B 边界风险已记录，严格口径需修后复验。阶段五真实试用记录建议在课程提交前补齐。

## 6. 用户终裁栏

| 项 | 内容 |
| --- | --- |
| 用户终裁 | ☑ 通过　□ 有条件通过　□ 不通过 |
| 条件/理由 | 阶段五试用记录为过程项待补；A05 按用户同意抽样口径 7/8=87.5%；F03 按 Q07 已知限制。 |
| 用户签字 | 用户（2026210520 邢振熙） |
| 日期 | 2026-11-29 |
| 备注 | 用户终裁：通过；Accept 建议通过（PRD/MVP 技术验收）。 |
