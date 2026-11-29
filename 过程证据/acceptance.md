# 验收清单（tests/acceptance.md）

> Accept 角色只读复核结论；最终验收权归用户，本清单只是建议。
> 本清单为 build `20261129-1645` 复签版（v0.2），替代 v0.1。

## 0. 验收对象与依据

| 项 | 内容 |
| --- | --- |
| PRD | `04-PRD.md` v0.4，2026-11-29 14:23 用户终审，状态「已确认」 |
| MVP | `06-MVP` package v0.1.1；build_id `20261129-1645`（`06-MVP/build.json`）；README 标注 v0.1.1 / build `20261129-1645` |
| Test 报告 | `tests/report.md` v0.4，2026-11-29 16:52；第 8 节为 build `20261129-1645` 补项复验 |
| 验收依据 | PRD §9.1 A01–A09、§9.2 DoD、§9.4 验收协议；CLAUDE.md 纪律 3 |
| 验收角色 | Accept（只读）；未修改实现、测试、验收标准 |
| 结论性质 | 建议；最终由用户签字/确认 |

说明：`tests/report.md` 头部元数据仍写「06-MVP v0.1.0 / build `20261129-1600`」，与第 8 节、`CHANGELOG.md` v0.4 及 `build.json` 的 `20261129-1645` / 0.1.1 不一致。本清单以 `build.json` 与第 8 节为准；建议同步报告头部，避免证据链歧义。

判定口径：
- **PASS**：有可复核证据满足该项全部通过标准。
- **FAIL**：证据与标准不符，或 PRD §9.4 明文规定应记 FAIL/待定。
- **待验**：证据不足、真实数据未提供、依赖未满足；不得判 PASS。
- **部分 PASS（待验）**：已执行分支满足期望，但该项要求的完整矩阵/真实数据未闭合，按待验处理，不判 PASS。

---

## 1. A01–A09 逐条判定

| 编号 | 验收项 | 判定 | 证据（Test 报告编号/主会话实测） | 未满足原因/下一步 |
| --- | --- | --- | --- | --- |
| A01 | 主线跑通 | **待验（部分可执行证据）** | `tests/report.md` §7.2 A-01：6 篇 Mock → done，topics=5，gaps=5；G-04/`check-result.js` ALL PASS；§8.3 build 1645 UI E2E：6 篇上传 6/6、5 个合格选题、无控制台错误；§7.3/§8.4 REAL-01 未执行 | 仅 6 篇合成 PDF + Mock；无 30 篇真实文本型 PDF 的 3–5 个合格选题计数，亦无真实数据下的全流程死链/空白按钮演示。下一步：用户提供 30 篇真实 PDF + DeepSeek，端到端实跑并计数。 |
| A02 | 证据可回溯 | **待验（部分可执行证据）** | §7.2 E-01：71 条证据页码/char offset 全部通过，`check-result.js` ALL PASS；§8.3 build 1645 smoke 71 条证据通过；G-03 证据可解析；§7.3/§8.4 REAL-02 未执行 | §9.4 要求从真实 PDF 证据中随机抽 3 条（覆盖 ≥2 个选题），记录随机方法、文献、页码、原句、核对结果；Mock 71 条不能替代真实抽样。下一步：30 篇实跑后随机抽 3 条回原文核对。 |
| A03 | 规模与耗时 | **待验** | §2.6 A-01 仅 6 篇 Mock 流程；§8.3 build 1645 smoke 未记录 30 篇计时；§7.3/§8.4 REAL-03 未执行 | 无 30 篇真实计时（点「开始分析」→结果页，4 核/8GB/20Mbps，含重试等待），无录屏/日志。下一步：真实 30 篇计时并记录机器、网络、API、build_id。 |
| A04 | 解析成功率 | **待验** | §7.2 A-01：6/6 parsed（Mock）；§8.3 smoke 使用合成 fixtures；§7.3/§8.4 U-05、REAL-04 未执行 | 分母须为 30 篇真实可选中文本 PDF，按 `task.json` 错误码统计 ≥27 篇；当前无真实 30 篇 task.json。下一步：真实样本统计错误码与页数。 |
| A05 | 输出完整与分类 | **FAIL（待定；按 §9.4 金标准缺失）** | §7.2 G-01–G-04：6 篇 Mock 上 A/B/C 各 ≥1、C 类负证据字段齐全、选题 8 字段/provenance 完整，`check-result.js` ALL PASS；§7.3/§8.4 G-08/REAL-05 未执行，6–10 篇金标准未提供 | §9.4 明文「金标准未提供则 A05 记 FAIL/待定」；无法验证真实分类准确率 ≥80%、三类各 ≥1、无无证据缺口。Mock 合成分类不等于金标准。下一步：用户/导师提供 6–10 篇标注，Test 对照后重判。 |
| A06 | 边界处理 | **部分 PASS（待验）** | §7.2 U-06：9 文件混合，6 parsed；scanned→E_PDF_NO_TEXT、corrupt→E_PDF_CORRUPT、CAJ→E_CAJ；最终 partial；U-13：encrypted→E_PDF_ENCRYPTED；A-04 PASS；§8.3 build 1645 复跑未扩展边界矩阵 | 真实 .caj 未提供（`tests/fixtures/fake-paper.caj` 仅 92 B 合成）；U-07（CAJ 改名 .pdf）、U-10（不支持/空文件）、截断样本未单独执行。下一步：补真实 .caj、改名 .pdf、截断/空文件用例。 |
| A07 | 有用性 | **待验** | 无用户判断记录；§7.3/§8.4 REAL-06 未执行；Test 报告标「待用户终裁」 | A07 要求用户从 3–5 个合格选题中至少选 1 个并记录理由，不接受 AI 自评。下一步：用户真实试用后填写理由并签字。 |
| A08 | 数据边界 | **部分 PASS（待验）** | §7.2 SEC-01（CSRF 无/错 token 403、正确 201）；§8.3 SEC-07（测试连接响应 Key 0 次，E_API_AUTH/401）；SEC-08（task.json/result/任务目录/server.log Key 0 次）；C-06（远程 http 拒绝）；S-21/F-01 残余已修：`server.js` 全部 15 处 `err.message` 出口均包 `security.redactSecrets`（Grep 复核 `server.js:76,209,325,354,357,377,390,423,556,623,660,710,1037,1080,1097-1098`）；静态 S-01–S-22 PASS | §9.4 要求的完整安全矩阵仍未闭合：SEC-02/03 仅测 evil Origin/Host，本站/空/null/端口不符未回填；SEC-04/05/09/10–15 未执行（CSP 动态、escapeHtml 单测、正常路径全量 Key 扫描、路径穿越、文件名穿越、XSS、提示词注入、仅本机监听、无遥测/打包排除）；H-02 JS/CSS/页面源码未全扫；C-08 仅 10.0.0.1；zip 未检查。下一步：补全 §9.4 安全矩阵后再判 PASS。 |
| A09 | P1 与启动 | **PASS（附 F13 观察项）** | §8.2：`node tests/a09-dynamic.js` → 27/27 PASS；覆盖 F11 英文 `quote_zh` 非空、F12 刷新 GET task + 新建 SSE 取得 task/progress 快照、F14 同 `AGM_DATA_DIR` 第二实例 `E_INSTANCE` 且首实例健康、占 `AGM_PORT` 得 `E_PORT`、F15 slow stub 0.5s 停止→stopping/partial、≤120s partial、error_message 含「停止」、stub `/count` 不再增加；F13 UI E2E 复制成功 + S-17 静态 Markdown 内容/转义；R-04 PASS | 无阻断项。观察项：F13 的 Markdown 内容完整性/转义/筛选无关性仍按 R-01 部分 PASS 保留；R-03 三栏/筛选/1366 抽屉仍部分待补。二者不否定 A09 五项已有可执行证据，但建议后续补验。 |

**A 线小结：** PASS 1（A09）；FAIL 1（A05 待定）；待验 5（A01–A04、A07）；部分 PASS 2（A06、A08）。**不得写成「A01–A09 全 PASS」**；A09/F04 的关闭不等于 A 线整体通过。

---

## 2. DoD 对照

| DoD 项 | 判定 | 证据/说明 |
| --- | --- | --- |
| P0 功能 F01–F10、F14 全部完成 | **待验（F08 偏差待裁）** | 静态 S-02–S-22 路由/逻辑存在；build 1645 smoke/UI 子集通过。F08「匹配则高亮」未实现（F03），且 56 项动态未执行。若用户书面接受 Q07 兜底，仍需补动态证据；否则 F08 需补齐。 |
| P1 功能 F11–F13、F15 完成（F15 可裁但需用户书面同意） | **PASS（附 F13 观察项）** | `tests/a09-dynamic.js` 27/27 PASS 覆盖 F11/F12/F14/F15；F13 复制成功有 UI E2E 证据且 S-17 静态内容/转义通过；F15 已动态验证停止 partial，无需裁剪。观察项：R-01 内容完整性、R-03 三栏/筛选/抽屉仍部分。 |
| A01–A09 全部 PASS，证据写入验收清单 | **FAIL** | A05 FAIL/待定；A01–A04/A07 待验；A06/A08 部分；仅 A09 PASS。本清单不能写「全部 PASS」。 |
| `tests/report.md` 由 Test 填写，含用例、命令、实际输出、PASS/FAIL、build_id | **PASS（文档要素；头部版本待同步）** | v0.4 含 130 项、命令、输出列、判定；第 8 节 build `20261129-1645`/0.1.1。头部仍写 v0.1.0/1600，建议同步，避免与第 8 节冲突。 |
| Accept 只读复核并签发验收清单 | **PASS（本清单；待落盘/签字）** | 本文件即 Accept 复签输出；主会话/用户落盘到 `tests/acceptance.md`。 |
| README 含安装、启动、配置、支持格式、限制、常见错误、费用 | **PASS** | S-19；`06-MVP/README.md` 已更新为 v0.1.1 / build `20261129-1645`，覆盖所需章节。 |
| 主流程无死链、无空白按钮、无控制台报错 | **待验** | build 1645 UI E2E 6 篇 Mock 无控制台错误、禁用按钮灰字可见；全状态/真实数据/所有页面未覆盖。 |
| 30 篇实跑一次，记录耗时、解析成功率、证据抽查 | **待验** | REAL-01–REAL-04 均未执行；Mock 6 篇/71 条证据不能替代。 |
| 版本快照、`CHANGELOG.md`、`dialog.md` 已更新 | **PASS** | `build.json`/`package.json`/`README.md` 已升 0.1.1 / build 1645；`versions/` 存在 `server.js_v0.1_1129`、`build.json_v0.1_1129`、`package.json_v0.2_1129`、`README.md_v0.1_1129`、`report.md_v0.3_1129` 等快照；CHANGELOG v0.4、dialog 至 16:52 已更新。 |
| 无范围外功能 | **PASS** | S-20 未发现范围外 API/功能；F03 属欠实现偏差，不是额外功能。 |

---

## 3. PRD 偏差处置：F03 与 F04

### F03 无文本层高亮（F08）

- 证据：`06-MVP/public/app.js:1206-1246` 始终以 iframe `#page=N` + 页码/原句面板展示，未做文本层查找高亮；`06-MVP/README.md` §11 已披露该已知限制。
- 对 A02：**不阻断**。Q07 已定「页码+原句面板即通过」，A02 的真实抽样仍待 REAL-02。
- 对 DoD：使 P0 F08 的「匹配则高亮」分支未实现，故「P0 全部完成」不能直接判 PASS。需二选一：用户书面接受该已知限制并记入 dialog/验收清单，或 Dev 补齐高亮后再验。

### F04 缺少 `node --test` 单元测试（PRD §8.10）——已关闭

- 证据：`06-MVP/package.json` 已加 `"test": "node --test ../tests/unit.test.js"`；`tests/unit.test.js` 含 15 个 `test(...)`；`npm test` 15/15 PASS。
- 覆盖：`normalizeText`、`findQuoteInPage` 连续子串/offset/跨行连字符、`validateGap` A/B/C、`validateTopic` 0/1/≥2 分级与字段、排序（sufficient/证据数/data_score/method_score/explicit）、`escapeHtml`、`redactSecrets`/`setActiveSecrets`、`redactDeep`。
- 复判：**F04 / S-24 关闭，不再作为 DoD 阻断项**。备注：单元套件由 Test 角色放在 `tests/`，未改实现或验收标准。

---

## 4. 过程证据

### 4.1 Test 报告（v0.4）

- `tests/report.md` v0.4，第 8 节补项复验（build `20261129-1645`）：48 PASS、12 部分 PASS、0 FAIL、70 待验/未执行。
  - 静态 30 项：24 PASS（S-01–S-22、S-24、S-25）；5 项开放（S-23/F-03、S-26、S-27、S-29、S-30）；S-28 关闭观察。
  - 动态 92 项：23 PASS（含新增 A-03、A-10、E-02、L-01、L-02）+ G-07 静态 PASS；12 部分 PASS；56 未执行；0 FAIL。
  - 真实数据 8 项：0 执行，全部待验。
- build 1645 复跑证据：`node scripts/smoke.js` RESULT: PASS（71 条证据、A/B/C、C 负证据、合格选题、PDF Range、SSE）；SEC-07/08 Key 命中 0；Edge 无头 UI E2E 6/6、5 个合格选题、证据 iframe `#page=1`、无控制台错误；`npm test` 15/15；`node tests/a09-dynamic.js` 27/27。
- 证据质量备注：
  - 第 8 节动态结果由主会话复跑、Test 复判；仍不是 Test 在本会话独立执行全部动态用例。
  - `tests/report.md` 头部仍写 v0.1.0/build 1600，与第 8 节的 1645/0.1.1 不一致；本清单以 build.json 与第 8 节为准。
  - UI E2E 的 6 条缺口为 `[data-gap]` 选择器包含「全部」按钮，API `/result` 为 5 条，Test 已澄清非计数错误。

### 4.2 dialog / CHANGELOG / versions

- `dialog.md` 已记录：16:38 用户选择「先补可补项，准备真实数据」；16:45 A08 残余脱敏与 build 1645 同步；16:49 F04/A09 补项通过；16:52 Test §8 落盘。
- `CHANGELOG.md` 已记录 v0.2（server.js/build/package/README/lock，A08 残余脱敏 + build 1645）、v0.3（package.json test 路径）、v0.1（unit/a09 测试脚本）、v0.4（report.md 第 8 节）。
- `versions/` 已留快照：`server.js_v0.1_1129`、`build.json_v0.1_1129`、`package.json_v0.2_1129`、`README.md_v0.1_1129`、`report.md_v0.3_1129`，以及此前 01–04 与各 lib/prompts/styles 快照。
- 版本风险已较上轮缓解：build_id 已从 `20261129-1600` 升到 `20261129-1645`，version 0.1.1；但 Test 报告头部未同步，建议落盘验收清单前修正。

### 4.3 阶段五真实试用记录

- `05-原型/试用记录.md` 仍为空白模板：日期、专业/年级、记录员、任务完成情况、问题记录、访谈摘要、总体评价、修改计划、签字均为空；仅保留「P1（匿名）」。
- `dialog.md` 14:30 与 15:29 均标记「试用记录待补」；16:38 用户表示准备真实数据，但尚无真实同学试用与按反馈修改的记录。
- 按用户指示，此项作为过程证据单列，不计入 A01–A09；阶段五检查点「找了同学试用，留有记录；按反馈做了修改」仍未闭合。

---

## 5. 结论

**不通过（不建议当前签发通过）。**

一句话理由：A05 按 §9.4 因 6–10 篇金标准缺失记 FAIL/待定，A01–A04/A07 仍缺 30 篇真实 PDF、DeepSeek 与用户判断，A06/A08 仅部分，F03 仍开放；A09 与 F04 已关闭、build 1645 可执行子集 0 FAIL 是实质进展，但不足以签发 A01–A09 全部 PASS。

后续建议（复验前）：
1. 用户提供 ≥35 篇真实 PDF（≥10 篇英文）、DeepSeek Key、6–10 篇金标准、A07 判断理由。
2. 主会话/Test 补 30 篇实跑、A02 随机 3 条、A03 计时、A04 统计、A05 金标准对照、A06 真实 CAJ/改名/截断、A07 用户记录。
3. 补 A08 完整安全矩阵：SEC-02/03 全分支、SEC-04/05/09/10–15、H-02 JS/CSS/页面源码全扫、C-08 其余内网/元数据地址、zip 排除检查。
4. 处置 F03：用户书面接受 Q07 兜底或 Dev 补齐高亮；同步 `tests/report.md` 头部 build_id；补阶段五真实试用记录。
5. 复验后由 Accept 重签，用户终裁。

---

## 6. 用户终裁栏

| 项 | 内容 |
| --- | --- |
| 用户终裁 | □ 通过　□ 有条件通过　□ 不通过 |
| 条件/理由 |  |
| 用户签字 |  |
| 日期 |  |
| 备注 | Accept 建议：不通过；A09/F04 已关闭，A01–A05/A07 真实数据与 A06/A08 部分项待补。最终验收权归用户，本清单仅为建议。 |
