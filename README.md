# 2026210520 邢振熙 · AI 缺口挖掘助手

面向工程管理/管理科学方向研究生的本地网页工具：输入 30–100 篇 PDF → 抽取带原句/页码的证据 → 识别 A/B/C 缺口 → 输出 3–5 个带证据的候选选题。

- 学号：2026210520
- 姓名：邢振熙
- 构建：build `20261129-2355` / version `0.1.2`
- GitHub 仓库：https://github.com/xingzhenxi/ai-gap-miner-2026210520
- 原型公网演示（GitHub Pages）：https://xingzhenxi.github.io/ai-gap-miner-2026210520/
- 验收状态：**通过（PRD/MVP 技术验收）**（`06-MVP/验收报告.md` v0.5，用户 2026-11-29 终裁）；阶段五试用记录为过程项待补。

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

- `tests/report.md` v0.6：A01–A09 均有真实/实测证据；A05 抽样 7/8=87.5%；build 2355 复跑 smoke/unit/A09/UI。
- `tests/acceptance.md` v0.5：用户终裁**通过（PRD/MVP 技术验收）**。
  - A01–A09 全部 PASS；A05 按用户同意抽样口径 7/8=87.5%，A/B 边界风险记录在案。
  - A01 30 篇 UI + API；A08 全量 Key 扫描闭合；F03 按 Q07 已知限制；F04 关闭。
  - 阶段五 `05-原型/试用记录.md` 仍为空白模板：过程记录待补，不影响技术验收。
- 真实数据：30 篇中文 PDF，747 秒（12.45 分钟）；结果留档 `tests/real-30/`。

## 说明

- 未提交 `node_modules/`、`data/`、`config.json`、日志；首次运行需 `npm install`。
- 公开仓库包含学号/姓名（按用户要求用于课程提交）。
- 本项目版本管理以 `versions/` 快照 + `CHANGELOG.md` 为准；git 仅用于本次交付上传。
