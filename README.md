# 2026210520 邢振熙 · AI 缺口挖掘助手

面向工程管理/管理科学方向研究生的本地网页工具：输入 30–100 篇 PDF → 抽取带原句/页码的证据 → 识别 A/B/C 缺口 → 输出 3–5 个带证据的候选选题。

- 学号：2026210520
- 姓名：邢振熙
- 构建：build `20261129-1645` / version `0.1.1`
- GitHub 仓库：https://github.com/xingzhenxi/ai-gap-miner-2026210520
- 原型公网演示（GitHub Pages）：https://xingzhenxi.github.io/ai-gap-miner-2026210520/
- 验收状态：**Accept 建议「不通过」**（`06-MVP/验收报告.md` v0.2）；本仓库保留真实结论，不伪造通过。

## 目录

```text
├── 01-需求确认清单.md
├── 02-产品形态说明书.md
├── 03-竞品分析报告.md
├── 04-PRD（含所有版本）.md
├── 05-原型/                 # 可点击 HTML 原型、试用脚本、空白试用记录、截图
├── 06-MVP/                  # 可运行代码、README、启动.bat、测试报告、验收报告、fixtures
├── docs/                    # GitHub Pages 用的原型静态页
├── tests/                   # unit.test.js、a09-dynamic.js、stub-llm.js、check-result.js
├── 过程证据/                # dialog.md、CHANGELOG.md、测试/验收报告
└── 提交说明.md
```

## 运行 MVP

```bat
cd 06-MVP
npm install
启动.bat
```

或：

```bat
cd 06-MVP
npm install
node server.js
```

无 Key 演示：

```bat
cd 06-MVP
set MOCK_LLM=1
node server.js
```

浏览器打开 `http://127.0.0.1:<port>`。真实 DeepSeek Key 在工具配置页填写，不写入仓库。

## 测试

```bat
cd 06-MVP
npm test                         # 单元测试，15/15
node scripts/make-fixtures.js    # 生成 fixtures（含 encrypted.pdf）
node scripts/smoke.js            # 开发冒烟，mock 模式
node ../tests/a09-dynamic.js     # A09 动态，27/27
```

## 验收状态（摘要）

- `tests/report.md` v0.4：48 PASS、12 部分 PASS、0 FAIL、70 待验/未执行。
- `tests/acceptance.md` v0.2：Accept 建议**不通过**。
  - 已关闭：A09（P1/启动）、F04（`node --test`）、F05（加密 fixture）、F01/F02（Key 脱敏/排序）。
  - FAIL/待定：A05——缺 6–10 篇金标准。
  - 待验：A01–A04、A07——缺 30 篇真实 PDF、DeepSeek、计时/随机抽查、用户判断。
  - 部分：A06（边界完整矩阵）、A08（完整安全矩阵）。
  - 开放：F03（无文本层高亮；Q07 允许页码+原句兜底，但 F08「匹配则高亮」未实现）。
- 阶段五 `05-原型/试用记录.md` 仍为空白模板，未做真实同学试用/按反馈修改。

真实数据到位后，按 `提交说明.md` 第五节复验：30 篇 PDF、DeepSeek、6–10 篇金标准、A07 判断理由。

## 说明

- 未提交 `node_modules/`、`data/`、`config.json`、日志；首次运行需 `npm install`。
- 公开仓库包含学号/姓名（按用户要求用于课程提交）。
- 本项目版本管理以 `versions/` 快照 + `CHANGELOG.md` 为准；git 仅用于本次交付上传。
