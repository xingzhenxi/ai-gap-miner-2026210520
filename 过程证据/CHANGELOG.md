# 版本变更记录

> 上半部分是「当前版本对照表」，每次版本变更同步更新；下半部分是变更记录，只追加、旧记录不删改。

## 当前版本对照表

| 文件         | 当前版本 | 最后更新       | 上一版快照 |
| ---------- | ---- | ---------- | ----- |
| 01-需求确认清单.md | v0.6 | 2026-11-29 23:20 | versions/01-需求确认清单_v0.5_1129.md |
| 02-产品形态说明书.md | v0.6 | 2026-11-29 23:20 | versions/02-产品形态说明书_v0.5_1129.md |
| 03-竞品分析报告.md | v0.4 | 2026-11-29 14:22 | versions/03-竞品分析报告_v0.3_1129.md |
| 04-PRD.md | v0.5 | 2026-11-29 23:20 | versions/04-PRD_v0.4_1129.md |
| 05-原型/index.html | v0.1 | 2026-11-29 14:30 | —（新建） |
| 05-原型/试用脚本.md | v0.1 | 2026-11-29 14:30 | —（新建） |
| 05-原型/试用记录.md | v0.1 | 2026-11-29 14:30 | —（新建） |
| 05-原型/screenshots/ | v0.1 | 2026-11-29 14:30 | —（新建） |
| 06-MVP/开发计划.md | v0.1 | 2026-11-29 15:29 | —（新建） |
| 06-MVP/ 源码（server.js、lib/*、prompts/*、public/*、scripts/*、package.json、build.json、启动.bat、README.md） | v0.1 | 2026-11-29 16:00 | —（新建） |
| 06-MVP/lib/store.js | v0.2 | 2026-11-29 16:03 | versions/store.js_v0.1_1129 |
| 06-MVP/lib/security.js | v0.2 | 2026-11-29 16:28 | versions/security.js_v0.1_1129 |
| 06-MVP/lib/config.js | v0.2 | 2026-11-29 16:28 | versions/config.js_v0.1_1129 |
| 06-MVP/lib/analyze.js | v0.2 | 2026-11-29 16:28 | versions/analyze.js_v0.1_1129 |
| 06-MVP/lib/evidence.js | v0.2 | 2026-11-29 16:28 | versions/evidence.js_v0.1_1129 |
| 06-MVP/lib/pdf.js | v0.2 | 2026-11-29 16:28 | versions/pdf.js_v0.1_1129 |
| 06-MVP/prompts/topics.md | v0.2 | 2026-11-29 16:28 | versions/topics.md_v0.1_1129 |
| 06-MVP/scripts/make-fixtures.js | v0.2 | 2026-11-29 16:28 | versions/make-fixtures.js_v0.1_1129 |
| 06-MVP/tests/fixtures/ | v0.2 | 2026-11-29 16:28 | 见 versions/ 中 fixture 脚本快照 |
| 06-MVP/public/styles.css | v0.2 | 2026-11-29 16:32 | versions/styles.css_v0.1_1129 |
| 06-MVP/server.js | v0.3 | 2026-11-29 23:55 | versions/server.js_v0.2_1129 |
| 06-MVP/build.json | v0.3 | 2026-11-29 23:55 | versions/build.json_v0.2_1129 |
| 06-MVP/package.json | v0.4 | 2026-11-29 23:55 | versions/package.json_v0.3_1129 |
| 06-MVP/README.md | v0.3 | 2026-11-29 23:55 | versions/README.md_v0.2_1129 |
| 06-MVP/package-lock.json | v0.2 | 2026-11-29 16:42 | versions/package.json_v0.1_1129 |
| 06-MVP/package-lock.json | v0.1 | 2026-11-29 16:01 | —（新建） |
| 06-MVP/tests/fixtures/ | v0.1 | 2026-11-29 16:01 | —（新建） |
| tests/report.md | v0.6 | 2026-11-29 23:55 | versions/report.md_v0.5_1129 |
| tests/stub-llm.js | v0.1 | 2026-11-29 16:17 | —（新建） |
| tests/check-result.js | v0.1 | 2026-11-29 16:17 | —（新建） |
| tests/acceptance.md | v0.2 | 2026-11-29 16:54 | versions/acceptance.md_v0.1_1129 |
| 缺口挖掘助手-提交包/ | v0.1 | 2026-11-29 16:56 | —（打包） |
| 06-MVP/lib/analyze.js | v0.5 | 2026-11-29 23:21 | versions/analyze.js_v0.4_1129 |
| 06-MVP/lib/llm.js | v0.3 | 2026-11-29 23:08 | versions/llm.js_v0.2_1129 |
| 06-MVP/prompts/extract.md | v0.2 | 2026-11-29 23:21 | versions/extract.md_v0.1_1129 |
| 06-MVP/prompts/gaps.md | v0.2 | 2026-11-29 23:21 | versions/gaps.md_v0.1_1129 |
| 06-MVP/public/app.js | v0.2 | 2026-11-29 23:21 | versions/app.js_v0.1_1129 |
| tests/gold-standard.md | v0.2 | 2026-11-29 23:45 | versions/gold-standard_v0.1_1129 |
| tests/real-30/ | v0.1 | 2026-11-29 23:52 | —（新建，真实结果留档） |
| tests/unit.test.js | v0.1 | 2026-11-29 16:49 | —（新建） |
| tests/a09-dynamic.js | v0.1 | 2026-11-29 16:49 | —（新建） |

## 变更记录格式

## v<号> — YYYY-MM-DD HH:MM

- 变更文件：
- 变更原因：
- 对应 dialog.md 记录：
- 回滚方法：从 versions/ 复制 <文件名>*v<上一版本号>*<MMDD> 回项目根，去掉版本与日期后缀

## 记录区

（新记录追加在下方）  

## v0.1 — 2026-11-29 13:43

- 变更文件：`01-需求确认清单.md`（新建）
- 变更原因：阶段一需求收敛，完成 3 轮共 12 题访谈，形成清单初稿供用户终审
- 对应 dialog.md 记录：[2026-11-29 13:43] 阶段一需求清单初稿
- 回滚方法：新建文件，无上一版快照；回滚不适用

## v0.2 — 2026-11-29 13:44

- 变更文件：`01-需求确认清单.md`
- 变更原因：用户终审通过 6 条 AI 决定，补入截止时间（2026-12-06 前），状态改为已确认
- 对应 dialog.md 记录：[2026-11-29 13:44] 阶段一需求清单定稿
- 回滚方法：从 `versions/` 复制 `01-需求确认清单_v0.1_1129.md` 回项目根，重命名为 `01-需求确认清单.md`

## v0.1 — 2026-11-29 13:45

- 变更文件：`02-产品形态说明书.md`（新建）
- 变更原因：阶段二产品构想，完成四种形态比较与三角色评估，按用户选定采用 B 本地网页+本地轻量服务
- 对应 dialog.md 记录：[2026-11-29 13:45] 阶段二产品形态说明书初稿
- 回滚方法：新建文件，无上一版快照；回滚不适用

## v0.2 — 2026-11-29 13:46

- 变更文件：`02-产品形态说明书.md`
- 变更原因：用户终审通过 5 条 AI 决定（三栏布局、一键启动、右侧阅读器、推荐顺序、只复制不导出），状态改为已确认
- 对应 dialog.md 记录：[2026-11-29 13:46] 阶段二产品形态说明书定稿
- 回滚方法：从 `versions/` 复制 `02-产品形态说明书_v0.1_1129.md` 回项目根，重命名为 `02-产品形态说明书.md`

## v0.1 — 2026-11-29 13:55

- 变更文件：`03-竞品分析报告.md`（新建）
- 变更原因：阶段三竞品分析，覆盖 25 个产品/项目，形成定位图与差异化机会；含变更申请 C01（待批准）
- 对应 dialog.md 记录：[2026-11-29 13:55] 阶段三竞品分析报告初稿
- 回滚方法：新建文件，无上一版快照；回滚不适用

## v0.3 — 2026-11-29 13:55

- 变更文件：`01-需求确认清单.md`
- 变更原因：C01 批准，R03 增加「核心变量/理论框架」，R07 引用该抽取结果
- 对应 dialog.md 记录：[2026-11-29 13:55] C01 批准并实施
- 回滚方法：从 `versions/` 复制 `01-需求确认清单_v0.2_1129.md` 回项目根，重命名为 `01-需求确认清单.md`

## v0.3 — 2026-11-29 13:55

- 变更文件：`02-产品形态说明书.md`
- 变更原因：C01 批准，抽取步骤与需求对应表同步增加「核心变量/理论框架」
- 对应 dialog.md 记录：[2026-11-29 13:55] C01 批准并实施
- 回滚方法：从 `versions/` 复制 `02-产品形态说明书_v0.2_1129.md` 回项目根，重命名为 `02-产品形态说明书.md`

## v0.2 — 2026-11-29 13:55

- 变更文件：`03-竞品分析报告.md`
- 变更原因：用户确认报告与定位图，C01 获批；状态改为已确认
- 对应 dialog.md 记录：[2026-11-29 13:55] 阶段三报告定稿
- 回滚方法：从 `versions/` 复制 `03-竞品分析报告_v0.1_1129.md` 回项目根，重命名为 `03-竞品分析报告.md`

## v0.1 — 2026-11-29 13:56

- 变更文件：`04-PRD.md`（新建）
- 变更原因：阶段四起草 PRD，覆盖开发目标、用户故事、优先级、DoD、验收标准、流程、数据、风险依赖；含 8 条待确认
- 对应 dialog.md 记录：[2026-11-29 13:56] 阶段四 PRD 初稿
- 回滚方法：新建文件，无上一版快照；回滚不适用

## v0.4 — 2026-11-29 14:09

- 变更文件：`01-需求确认清单.md`
- 变更原因：C02 范围缩减（只做 PDF）、C03 验收样本 ≥35 篇 + 6–10 篇金标准、R10 口径澄清
- 对应 dialog.md 记录：[2026-11-29 14:09] C02/C03 批准并实施
- 回滚方法：从 `versions/` 复制 `01-需求确认清单_v0.3_1129.md` 回项目根，重命名为 `01-需求确认清单.md`

## v0.4 — 2026-11-29 14:09

- 变更文件：`02-产品形态说明书.md`
- 变更原因：C02 同步（只做 PDF）、依据版本改为 01 v0.4
- 对应 dialog.md 记录：[2026-11-29 14:09] C02/C03 批准并实施
- 回滚方法：从 `versions/` 复制 `02-产品形态说明书_v0.3_1129.md` 回项目根，重命名为 `02-产品形态说明书.md`

## v0.3 — 2026-11-29 14:09

- 变更文件：`03-竞品分析报告.md`
- 变更原因：修正 C01 状态表述（已批准并实施），同步 01/02 版本
- 对应 dialog.md 记录：[2026-11-29 14:09] 评审 I13 修正
- 回滚方法：从 `versions/` 复制 `03-竞品分析报告_v0.2_1129.md` 回项目根，重命名为 `03-竞品分析报告.md`

## v0.2 — 2026-11-29 14:09

- 变更文件：`04-PRD.md`
- 变更原因：关闭独立评审 B1–B7；补齐 I1–I18/S1–S10；按用户决策只做 PDF、≥35 篇样本、6–10 篇金标准
- 对应 dialog.md 记录：[2026-11-29 14:09] PRD v0.2 修订
- 回滚方法：从 `versions/` 复制 `04-PRD_v0.1_1129.md` 回项目根，重命名为 `04-PRD.md`

## v0.5 — 2026-11-29 14:22

- 变更文件：`01-需求确认清单.md`
- 变更原因：C04 证据口径（C 类负证据）、A01/A05/A08 验收口径同步
- 对应 dialog.md 记录：[2026-11-29 14:22] C04 与三次修订
- 回滚方法：从 `versions/` 复制 `01-需求确认清单_v0.4_1129.md` 回项目根，重命名为 `01-需求确认清单.md`

## v0.5 — 2026-11-29 14:22

- 变更文件：`02-产品形态说明书.md`
- 变更原因：C04 证据口径、失败文献移除规则、依据版本更新
- 对应 dialog.md 记录：[2026-11-29 14:22] C04 与三次修订
- 回滚方法：从 `versions/` 复制 `02-产品形态说明书_v0.4_1129.md` 回项目根，重命名为 `02-产品形态说明书.md`

## v0.4 — 2026-11-29 14:22

- 变更文件：`03-竞品分析报告.md`
- 变更原因：依据版本更新为 02 v0.5；补 C04 说明
- 对应 dialog.md 记录：[2026-11-29 14:22] C04 与三次修订
- 回滚方法：从 `versions/` 复制 `03-竞品分析报告_v0.3_1129.md` 回项目根，重命名为 `03-竞品分析报告.md`

## v0.3 — 2026-11-29 14:22

- 变更文件：`04-PRD.md`
- 变更原因：关闭二次评审 B2/N1–N4；C04 证据口径、A04 错误码口径、A09 待确认、远程 HTTPS、Extraction id/alternatives；Q01/Q04/Q05/Q11/Q13 已定
- 对应 dialog.md 记录：[2026-11-29 14:22] C04 与三次修订
- 回滚方法：从 `versions/` 复制 `04-PRD_v0.2_1129.md` 回项目根，重命名为 `04-PRD.md`

## v0.4 — 2026-11-29 14:23

- 变更文件：`04-PRD.md`
- 变更原因：用户终审通过 A09+C04，PRD 定稿，状态改为已确认
- 对应 dialog.md 记录：[2026-11-29 14:23] PRD 终审通过
- 回滚方法：从 `versions/` 复制 `04-PRD_v0.3_1129.md` 回项目根，重命名为 `04-PRD.md`

## v0.1 — 2026-11-29 14:30

- 变更文件：`05-原型/index.html`、`05-原型/试用脚本.md`、`05-原型/试用记录.md`、`05-原型/screenshots/`（新建）
- 变更原因：阶段五交互原型 v0.1；主流程可点击、示例数据、选文件只显示清单；附试用脚本、记录模板、5 张截图
- 对应 dialog.md 记录：[2026-11-29 14:30] 阶段五原型 v0.1
- 回滚方法：新建文件/目录，无上一版快照；回滚不适用

## v0.1 — 2026-11-29 15:29

- 变更文件：`06-MVP/开发计划.md`（新建）
- 变更原因：阶段六开发计划；架构、模块、里程碑、测试策略、三权分立、风险
- 对应 dialog.md 记录：[2026-11-29 15:29] 阶段六开发计划
- 回滚方法：新建文件，无上一版快照；回滚不适用

## v0.1 — 2026-11-29 16:00

- 变更文件：`06-MVP/` 源码（server.js、lib/*、prompts/*、public/*、scripts/*、package.json、build.json、启动.bat、README.md）
- 变更原因：阶段六 Dev 实现 M1–M6；mock + 合成 PDF；build_id `20261129-1600`
- 对应 dialog.md 记录：[2026-11-29 16:00] Dev 交付 MVP 源码
- 回滚方法：新建文件，无上一版快照；回滚不适用

## v0.2 — 2026-11-29 16:03

- 变更文件：`06-MVP/lib/store.js`
- 变更原因：修复 `store.ensureInstallId` 未导出导致冒烟失败；主会话重跑 `node scripts/smoke.js`，RESULT: PASS
- 对应 dialog.md 记录：[2026-11-29 16:04] 冒烟修复通过
- 回滚方法：从 `versions/` 复制 `store.js_v0.1_1129` 回 `06-MVP/lib/store.js`

## v0.2 — 2026-11-29 16:17

- 变更文件：`tests/report.md`
- 变更原因：Test 独立报告落盘（130 项；静态 20 PASS/2 FAIL/8 观察；动态因环境阻塞未执行）
- 对应 dialog.md 记录：[2026-11-29 16:17] Test 报告落盘
- 回滚方法：从 `versions/` 复制 `report.md_v0.1_1129` 回 `tests/report.md`

## v0.1 — 2026-11-29 16:17

- 变更文件：`tests/stub-llm.js`、`tests/check-result.js`（新建，Test 脚本）
- 变更原因：落盘 Test 报告附录 A/B 的 OpenAI 兼容异常桩与结果校验脚本，供动态用例复现
- 对应 dialog.md 记录：[2026-11-29 16:17] Test 报告落盘
- 回滚方法：新建文件，无上一版快照；回滚不适用

## v0.3 — 2026-11-29 16:34

- 变更文件：`tests/report.md`
- 变更原因：追加 Test 动态回填与复判（第 7 节）：42 PASS、12 部分 PASS、0 FAIL、76 待验/未执行；UI-01 修复复验 PASS
- 对应 dialog.md 记录：[2026-11-29 16:34] Test addendum 落盘
- 回滚方法：从 `versions/` 复制 `report.md_v0.2_1129` 回 `tests/report.md`

## v0.1 — 2026-11-29 16:37

- 变更文件：`tests/acceptance.md`（新建）
- 变更原因：Accept 只读验收清单落盘；结论「不通过（建议）」；A05 因金标准缺失 FAIL/待定，A01–A04/A07/A09 待验，A06/A08 部分
- 对应 dialog.md 记录：[2026-11-29 16:37] Accept 验收清单落盘
- 回滚方法：新建文件，无上一版快照；回滚不适用

## v0.2 — 2026-11-29 16:54

- 变更文件：`tests/acceptance.md`
- 变更原因：build 1645 复签；A09/F04 关闭，A05 仍 FAIL/待定，A01–A04/A07 待验，A06/A08 部分；结论仍「不通过」
- 对应 dialog.md 记录：[2026-11-29 16:54] Accept 复签落盘
- 回滚方法：从 `versions/` 复制 `acceptance.md_v0.1_1129` 回 `tests/acceptance.md`

## v0.2 — 2026-11-29 16:28

- 变更文件：`06-MVP/lib/security.js`、`lib/config.js`、`lib/analyze.js`、`lib/evidence.js`、`lib/pdf.js`、`prompts/topics.md`、`scripts/make-fixtures.js`、`tests/fixtures/`
- 变更原因：修复 Test 静态 FAIL F-01（Key 脱敏）、F-02（选题排序）、F-05（加密 fixture）；生成 `encrypted.pdf`
- 对应 dialog.md 记录：[2026-11-29 16:29] Dev 修复 F-01/F-02/F-05
- 回滚方法：从 `versions/` 复制对应 `_v0.1_1129` 快照回 `06-MVP/` 原路径；fixtures 用旧版 `make-fixtures.js` 重生成

## v0.2 — 2026-11-29 16:32

- 变更文件：`06-MVP/public/styles.css`
- 变更原因：禁用态主按钮白字在浅灰底上不可见；加 `color:#6b7280`，满足 N05/F02「不可用按钮置灰并说明原因」
- 对应 dialog.md 记录：[2026-11-29 16:32] 禁用按钮对比度修复
- 回滚方法：从 `versions/` 复制 `styles.css_v0.1_1129` 回 `06-MVP/public/styles.css`

## v0.2 — 2026-11-29 16:45

- 变更文件：`06-MVP/server.js`、`build.json`、`package.json`、`README.md`、`package-lock.json`
- 变更原因：A08 残余脱敏（错误/上传/启动出口统一 `redactSecrets`）；build_id `20261129-1645`、version `0.1.1`；新增 `npm test` 入口
- 对应 dialog.md 记录：[2026-11-29 16:45] A08 残余脱敏与 build 同步
- 回滚方法：从 `versions/` 复制对应 `_v0.1_1129` 快照回 `06-MVP/`；`npm install --package-lock-only` 恢复 lock

## v0.3 — 2026-11-29 16:49

- 变更文件：`06-MVP/package.json`
- 变更原因：`npm test` 路径改为 `node --test ../tests/unit.test.js`，匹配项目根测试文件
- 对应 dialog.md 记录：[2026-11-29 16:49] F04/A09 补项通过
- 回滚方法：从 `versions/` 复制 `package.json_v0.2_1129` 回 `06-MVP/package.json`

## v0.1 — 2026-11-29 16:49

- 变更文件：`tests/unit.test.js`、`tests/a09-dynamic.js`（新建，Test 脚本）
- 变更原因：F04 单元测试（15/15 PASS）与 A09 动态用例（27/27 PASS）；修复 `findQuoteInPage` 测试夹具
- 对应 dialog.md 记录：[2026-11-29 16:49] F04/A09 补项通过
- 回滚方法：新建文件，无上一版快照；回滚不适用

## v0.4 — 2026-11-29 16:52

- 变更文件：`tests/report.md`
- 变更原因：追加 Test 第 8 节补项复验（build 1645）：48 PASS、12 部分、0 FAIL、70 待验；A09/F04 关闭
- 对应 dialog.md 记录：[2026-11-29 16:52] Test §8 落盘
- 回滚方法：从 `versions/` 复制 `report.md_v0.3_1129` 回 `tests/report.md`

## v0.1 — 2026-11-29 16:56

- 变更文件：`缺口挖掘助手-提交包/`（打包产物）
- 变更原因：用户选择「暂停，按现状打包」；按 build `20261129-1645` / version `0.1.1` 打包；含 01–04、05-原型、06-MVP、tests、过程证据、提交说明；排除 node_modules/data/config/log
- 对应 dialog.md 记录：[2026-11-29 16:56] 提交包生成
- 回滚方法：打包产物，删除即可；源文件保留在项目根

## v0.4 — 2026-11-29 23:08

- 变更文件：`06-MVP/lib/analyze.js`
- 变更原因：真实 30 篇抽取空 content、topics 8000 截断；抽取 maxTokens 16000、gaps 12000、topics 16000
- 对应 dialog.md 记录：[2026-11-29 23:08] 真实跑 maxTokens 修复与重跑
- 回滚方法：从 `versions/` 复制 `analyze.js_v0.3_1129` 回 `06-MVP/lib/analyze.js`

## v0.3 — 2026-11-29 23:08

- 变更文件：`06-MVP/lib/llm.js`
- 变更原因：JSON 修复请求上限 16000，避免 reasoning 占满后修复仍截断
- 对应 dialog.md 记录：[2026-11-29 23:08] 真实跑 maxTokens 修复与重跑
- 回滚方法：从 `versions/` 复制 `llm.js_v0.2_1129` 回 `06-MVP/lib/llm.js`

## v0.1 — 2026-11-29 22:55

- 变更文件：`tests/gold-standard.md`（新建）
- 变更原因：用户确认中文版 8 条 A05 金标准（A 3、B 2、C 3，7 篇）；引文全部校验
- 对应 dialog.md 记录：[2026-11-29 22:55] A05 金标准确认
- 回滚方法：新建文件，无上一版快照；回滚不适用

## v0.6 — 2026-11-29 23:20

- 变更文件：`01-需求确认清单.md`
- 变更原因：C05 批准，R03 增加「文献缺口」抽取字段
- 对应 dialog.md 记录：[2026-11-29 23:20] C05 批准与文档同步
- 回滚方法：从 `versions/` 复制 `01-需求确认清单_v0.5_1129.md` 回项目根

## v0.6 — 2026-11-29 23:20

- 变更文件：`02-产品形态说明书.md`
- 变更原因：C05 批准，抽取步骤与对应表增加「文献缺口」
- 对应 dialog.md 记录：[2026-11-29 23:20] C05 批准与文档同步
- 回滚方法：从 `versions/` 复制 `02-产品形态说明书_v0.5_1129.md` 回项目根

## v0.5 — 2026-11-29 23:20

- 变更文件：`04-PRD.md`
- 变更原因：C05 批准，F04 增加 literature_gap 抽取字段；A05 金标准对照需要
- 对应 dialog.md 记录：[2026-11-29 23:20] C05 批准与文档同步
- 回滚方法：从 `versions/` 复制 `04-PRD_v0.4_1129.md` 回项目根

## v0.2 — 2026-11-29 23:21

- 变更文件：`06-MVP/prompts/extract.md`、`prompts/gaps.md`
- 变更原因：C05 新增 `literature_gap` 抽取字段；gaps 提示词 A 类优先覆盖、B 类可使用
- 对应 dialog.md 记录：[2026-11-29 23:25] C05 代码落地
- 回滚方法：从 `versions/` 复制 `extract.md_v0.1_1129`、`gaps.md_v0.1_1129` 回 `06-MVP/prompts/`

## v0.5 — 2026-11-29 23:21

- 变更文件：`06-MVP/lib/analyze.js`
- 变更原因：C05 将 `literature_gap` 加入 FIELD_DEFS，进入抽取/证据/compactFields
- 对应 dialog.md 记录：[2026-11-29 23:25] C05 代码落地
- 回滚方法：从 `versions/` 复制 `analyze.js_v0.4_1129` 回 `06-MVP/lib/analyze.js`

## v0.2 — 2026-11-29 23:21

- 变更文件：`06-MVP/public/app.js`
- 变更原因：C05 为新字段补中文标签「既有研究不足」
- 对应 dialog.md 记录：[2026-11-29 23:25] C05 代码落地
- 回滚方法：从 `versions/` 复制 `app.js_v0.1_1129` 回 `06-MVP/public/app.js`

## v0.5 — 2026-11-29 23:50

- 变更文件：`tests/report.md`
- 变更原因：追加真实 30 篇 A01–A09 回填、A07 用户判断、A08 补充证据、build 2355 复跑
- 对应 dialog.md 记录：[2026-11-29 23:50] 真实 30 篇与 build 2355 回填
- 回滚方法：从 `versions/` 复制 `report.md_v0.4_1129` 回 `tests/report.md`

## v0.3 — 2026-11-29 23:55

- 变更文件：`06-MVP/build.json`、`package.json`、`README.md`、`server.js`
- 变更原因：C05/maxTokens 后升 build `20261129-2355` / v0.1.2；package-lock 同步 0.1.2
- 对应 dialog.md 记录：[2026-11-29 23:55] build 2355 升级
- 回滚方法：从 `versions/` 复制 `build.json_v0.2_1129`、`package.json_v0.3_1129`、`README.md_v0.2_1129`、`server.js_v0.2_1129` 回 `06-MVP/`

## v0.2 — 2026-11-29 23:45

- 变更文件：`tests/gold-standard.md`
- 变更原因：按 PRD A 优先修正 G6/G7/G8 为 A，新增 G9 C；A05 抽样分类口径
- 对应 dialog.md 记录：[2026-11-29 23:45] 金标准 v0.2
- 回滚方法：从 `versions/` 复制 `gold-standard_v0.1_1129.md` 回 `tests/gold-standard.md`

## v0.6 — 2026-11-29 23:55

- 变更文件：`tests/report.md`
- 变更原因：A01 30 篇 UI 全量、A08 Key 全量扫描、A05 8 条抽样表、30 篇结果留档；头部 build 同步 2355/v0.1.2
- 对应 dialog.md 记录：[2026-11-29 23:55] A01/A08 条件闭合
- 回滚方法：从 `versions/` 复制 `report.md_v0.5_1129` 回 `tests/report.md`

## v0.1 — 2026-11-29 23:52

- 变更文件：`tests/real-30/`（新建，证据留档）
- 变更原因：保留真实 30 篇的 result/summary/task/extraction/gaps/topics，供用户/Accept 抽查；不含 PDF 原文
- 对应 dialog.md 记录：[2026-11-29 23:52] 真实 30 篇留档
- 回滚方法：新建目录，无上一版快照；回滚不适用

## v0.4 — 2026-11-29 23:58

- 变更文件：`tests/acceptance.md`
- 变更原因：build 2355 复签；A01–A09 全部 PASS；A05 按用户同意抽样口径 7/8；A01 30 篇 UI、A08 全量扫描闭合；结论「通过（技术验收）」
- 对应 dialog.md 记录：[2026-11-29 23:58] Accept v0.4 通过
- 回滚方法：从 `versions/` 复制 `acceptance.md_v0.2_1129.md` 回 `tests/acceptance.md`

## v0.5 — 2026-11-29 23:59

- 变更文件：`tests/acceptance.md`
- 变更原因：用户终裁「通过」；A01–A09 全部 PASS；阶段五试用记录/A05 抽样口径/F03 已知限制写入终裁栏
- 对应 dialog.md 记录：[2026-11-29 23:59] 用户终裁通过
- 回滚方法：从 `versions/` 复制 `acceptance.md_v0.4_1129.md` 回 `tests/acceptance.md`
