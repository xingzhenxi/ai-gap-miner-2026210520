> GitHub 仓库：https://github.com/xingzhenxi/ai-gap-miner-2026210520
> 原型演示：https://xingzhenxi.github.io/ai-gap-miner-2026210520/

# AI 缺口挖掘助手（MVP）

本地运行的网页工具：一次导入 1–100 篇文本型 PDF，逐页解析并逐篇抽取带原句与页码的研究信息，识别 A/B/C 三类研究缺口，生成 3–5 个带证据的候选选题。所有结论可回溯到 PDF 页码与原文。

- 版本：v0.1.1
- build_id：`20261129-1645`
- 运行方式：本机 Node.js 服务 + 浏览器；只监听 `127.0.0.1`
- 无遥测；PDF 文件本身不上传，只把抽取所需的文本片段发给用户配置的模型 API

## 1. 环境要求

- Windows 11
- Node.js **24 或更高版本**（本机已装；可在命令行运行 `node --version` 检查）
- Chrome 或 Edge 最近两个大版本
- 可访问所选模型 API 的网络（使用真实模型时）

## 2. 安装与启动

### 一键启动（推荐）

双击项目根目录的 **`启动.bat`**。脚本会：

1. 检查 Node.js 是否存在且主版本 ≥24；
2. 检查 `node_modules` 中的 `busboy`、`pdfjs-dist`，缺失时执行 `npm install`（需要网络）；
3. 检查是否已有实例在运行（读取 `data/url.txt` 并访问 `/api/health`）；已有实例则直接打开已有地址，不启动第二个；
4. 启动 `server.js`；服务从 3210 起寻找空闲端口，成功后写入 `data/url.txt` 并自动打开浏览器；
5. 启动失败时显示错误码与下一步，按任意键关闭窗口。

### 命令行启动

```bat
cd /d "C:\path\to\06-MVP"
npm install
node server.js
```

启动后控制台会打印 `http://127.0.0.1:<port>`，浏览器应自动打开；若未打开，手动访问该地址。

### Mock 模式（无 Key 开发/测试）

```bat
set MOCK_LLM=1
node server.js
```

Mock 模式使用确定性模拟模型，不向任何远程 API 发请求，不需要 Key；界面顶部会显示「Mock 模式」。Mock 结果是合成测试数据，不能当作真实文献结论。

## 3. 配置模型 API

首次打开默认进入「配置」页：

1. 选择服务商预设：DeepSeek（默认）、通义千问、Kimi、自定义（OpenAI 兼容）；
2. 确认 Base URL 与模型名。默认 DeepSeek：`https://api.deepseek.com/v1`、`deepseek-chat`；
3. 填写 API Key；
4. 点「测试连接」（20 秒超时），成功或失败都会显示 HTTP 状态/错误码与下一步；
5. 点「保存并进入文献选择」。

配置保存在 **`%APPDATA%\AI-Gap-Miner\config.json`**，不在项目目录内。界面只显示掩码（如 `sk-****abcd`）；再次保存时：

- Key 输入框留空或保留掩码 → 保留原 Key；
- 输入新 Key → 替换；
- 「清除 Key」→ 从本机配置移除。

安全限制：

- 远程 Base URL 必须使用 HTTPS；只有 `http://127.0.0.1` 与 `http://localhost` 允许 http；
- 拒绝内网、保留地址与常见元数据地址（防 SSRF）；
- 分析进行中不能修改配置或清除 Key。

## 4. 使用流程

1. 「文献」页选择或拖入 PDF（1–100 篇；单文件 ≤50 MB；单任务 ≤500 MB）；
2. 服务端立即逐页解析文本，清单显示文件名、大小、页数、解析状态；失败项标红并给出错误码，不阻断其他文献；
3. 点「开始分析」：解析 → 逐篇抽取（并发 3）→ 证据校验 → 跨文献比对 → 生成缺口与选题；
4. 进度页显示总进度、当前文献、完成/失败数与当前阶段；可点「停止分析」（保留已完成结果并标「未完成」，不提供续跑）；
5. 结果页三栏：
   - 左：A/B/C 缺口列表（A 作者明示、B 跨文献矛盾、C 空白与迁移）；
   - 中：候选选题卡片（合格选题每个 ≥2 条有效证据；证据不足项不计入）；
   - 右：证据列表、批次级负证据、PDF 阅读器与原句面板；
6. 点证据：右侧 iframe 打开 PDF 对应页（`#page=N`），下方始终显示页码、原句与中文解释；浏览器 PDF 渲染失败时页码与原句仍可核对；
7. 点「复制结果」复制完整 Markdown（含选题、缺口、证据、页码、负证据），不受左侧筛选影响。剪贴板失败时会弹出可全选文本域。

分析中刷新页面、SSE 断线后，可通过 URL 中的 `?task=<id>` 或 localStorage 恢复当前任务进度；SSE 自动重连，同时有轮询兜底。

## 5. 支持格式与限制

| 项 | 支持情况 |
| --- | --- |
| 文本型 PDF（可选中文本） | 支持，中英文均可 |
| 多页 PDF | 支持；页码从 1 开始 |
| 单栏/简单双栏 | 支持；双栏按「跨栏/标题 → 左栏 → 右栏」拼接 |
| 扫描件/图片型 PDF | 不支持，返回 `E_PDF_NO_TEXT`；请先 OCR |
| 加密 PDF | 不支持，返回 `E_PDF_ENCRYPTED`；请先解密 |
| 损坏/截断 PDF | 返回 `E_PDF_CORRUPT`，单篇失败不阻断整批 |
| CAJ | 不解析，返回 `E_CAJ`；请先转换为 PDF |
| 题录/摘要文件 | 不支持；MVP 只接收 PDF |
| 文件数 | 1–100；101 个会被阻止 |
| 文件大小 | 单文件 50 MB、单任务 500 MB（建议值） |

PDF 文本量过少（整篇归一化文本 <100 字符或可解析页 <10%）按 `E_PDF_NO_TEXT` 处理；部分页无文本不算整篇失败。

## 6. 证据与缺口口径

- 证据必须包含文献 ID、页码、原句、字段、校验状态、`char_start/char_end`、中文解释（英文证据）。
- 服务端将原句与页面文本做同规则归一化（NFKC、去软连字符/零宽字符、合并行末连字符、统一引号/破折号/全角标点、折叠空白），原句必须是该页归一化文本的**连续子串**；不通过则丢弃证据，字段标 `unverified`。
- A 类（作者明示）：1 篇起，`provenance=explicit`，必须附原句+页码，置信度中/高。
- B 类（跨文献矛盾）：至少 2 篇相反结论，`provenance=inferred`，必须附双方原句+页码，置信度中/低。
- C 类（空白与迁移）：至少 5 篇已审阅，必须附批次级负证据（审阅篇数、比对范围、未命中说明）与最接近反例原句+页码，`provenance=inferred`，置信度低/中，不得为高。
- 选题：0 条有效证据不输出；1 条输出但标「证据不足」且不计入 3–5 个合格选题；≥2 条为合格。合格选题不足 3 个时页面顶部提示「A01 不通过」。
- 本工具只基于本批文献判断缺口，不代表全网；建议在结论中保留这一限定。

## 7. 数据与隐私

- 服务只监听 `127.0.0.1`；校验 Host/Origin；写请求要求 CSRF token；CSP、HTML 转义。
- API Key 只保存在 `%APPDATA%\AI-Gap-Miner\config.json`；不出现在 URL、页面源码、日志、错误消息。
- 不发送 PDF 文件本身，只发送抽取所需的文本片段给用户配置的模型 API；无遥测。
- 任务目录：`06-MVP/data/tasks/<taskId>/`，保留 7 天供复核；服务启动时清理超过 7 天、非活动、属于本安装的目录。
  - `task.json`：任务状态、阶段、计数、错误码、文献清单
  - `papers/<paperId>.pdf`：原始 PDF
  - `text/<paperId>.json`：每页原始/归一化文本
  - `extraction.json`：逐篇抽取与证据
  - `gaps.json`：缺口与批次级负证据
  - `topics.json`：选题
  - `log.txt`：脱敏日志（不含 Key、不含全文）
- 「清空任务」删除当前任务目录；「清除 Key」从配置移除 Key。任务数据不跨任务复用，无数据库。
- 打包/拷贝交付时请排除 `data/`、`node_modules/` 与任何运行日志；API 配置不在项目目录（`%APPDATA%\AI-Gap-Miner\config.json`），不会随项目打包。

## 8. 常见错误

| 错误码 | 含义 | 处理 |
| --- | --- | --- |
| `E_NODE_MISSING` | 未安装 Node 或版本低于 24 | 安装 Node.js 24 后重试 |
| `E_NPM_INSTALL` | 依赖安装失败 | 检查网络；或离线复制 `node_modules` |
| `E_INSTANCE` | 已有实例在运行 | 使用提示的已有地址；不要重复启动 |
| `E_PORT` | 3210–3299 端口均被占用 | 关闭占用端口的程序，或重启电脑后重试 |
| `E_CONFIG` | 配置缺失/无效、Base URL 不合规 | 检查服务商、Base URL、模型名、Key；远程必须 HTTPS |
| `E_API_AUTH` | Key 无效/欠费/权限不足 | 检查 Key、余额与权限，重新测试连接 |
| `E_API_RATE` | 429 限流 | 等待 1–2 分钟后重试；已自动退避重试 2 次 |
| `E_API_TIMEOUT` | 超时/网络/服务异常 | 检查网络与 API 状态；已完成结果保留 |
| `E_PDF_ENCRYPTED` | PDF 加密 | 先解密 |
| `E_PDF_CORRUPT` | PDF 损坏/截断/不是 PDF | 更换文件 |
| `E_PDF_NO_TEXT` | 扫描件/无可提取文本 | 先 OCR 或换文本版 |
| `E_CAJ` | 上传了真实 .caj 文件 | 先转换为 PDF 再上传 |
| `E_JSON_INVALID` | 模型 JSON 非法/截断 | 已自动修复 1 次；仍失败则该篇/阶段失败，可重试或换模型 |
| `E_EVIDENCE_INVALID` | 原句找不到/页码不符 | 证据被丢弃，字段标不可靠；无需人工处理 |
| `E_GAP_EMPTY` | 0 条合格缺口 | 补充文献（至少 5 篇）后重试 |
| `E_TOPIC_SHORT` | 合格选题 <3 | 补充文献或调整文献范围；证据不足项不计入 |
| `E_LIMIT` | 文件数/大小超限、单任务 token 上限、并发任务限制 | 按提示缩小批次或等待当前任务结束 |
| `E_DISK` | 磁盘满/无写权限 | 清理磁盘或检查项目目录权限 |
| `E_PDFJS` | 浏览器 PDF 渲染失败 | 页码与原句面板仍然可用 |

## 9. 费用说明

模型 API 费用由用户自行承担。工具不显示 token/费用；MVP 对单任务设置约 500k token 预算（80% 警告，100% 停止并保留已完成结果）。30 篇预算与耗时取决于所选模型、PDF 长度、限流与网络，PRD 目标为 30 篇 ≤30 分钟（本机、4 核/8GB/20Mbps、API 正常）。

## 10. 开发与自测

```bat
npm install
node scripts/make-fixtures.js
node scripts/smoke.js
```

- `scripts/make-fixtures.js` 生成 `tests/fixtures/`：
  - 6 篇可抽取文本的多页 PDF（中英文）；
  - `scanned-simulation.pdf`（无文本层）、`corrupt.pdf`（损坏）、`fake-paper.caj`；
  - pdfkit 支持加密时生成 `encrypted.pdf`；
  - `manifest.json` 记录语言与预期错误码。
- 中文 fixture 优先使用本机 `C:\Windows\Fonts\simhei.ttf` 等字体嵌入；找不到中文字体或 pdfkit 不可用时，脚本回退为英文占位内容，并在 `manifest.json` 的 `chinese_note` 中说明。此时中文解析能力仍需用真实中文 PDF 验证。
- `scripts/smoke.js` 用 `MOCK_LLM=1` + 临时数据目录启动服务，上传 fixture、分析、校验缺口/选题/证据页码与 char offsets、PDF 端点和 SSE。它用于开发冒烟，不是验收用例，也不替代 Test 角色的独立测试报告。

## 11. 已知限制

- **未做句级高亮**：右侧使用浏览器内置 PDF 阅读器 iframe 打开 `#page=N`，下方固定显示页码、原句与中文解释；满足「页码+原句兜底」，不做文本层查找高亮。
- **真实 DeepSeek Key 与 30 篇真实 PDF 未在本轮验证**：本轮使用 Mock 模式与合成 PDF 跑通主线；真实 API 的限流、耗时、证据通过率与 30 篇质量需用户接入后由 Test/Accept 验证。
- **中文 fixture 依赖本机字体**：无可用中文字体时回退英文占位（见上）。
- **加密 fixture 可选**：pdfkit 不支持加密时不会生成 `encrypted.pdf`，但真实加密 PDF 仍会返回 `E_PDF_ENCRYPTED`（已实现错误映射）。
- 复杂双栏、公式、表格、跨页句子可能影响抽取与证据校验；服务端会丢弃无法对应的证据，不会伪造。
- 服务重启后不恢复内存中的运行中任务；已完成结果保留在任务目录，但界面需重新创建/上传。刷新页面与 SSE 断线恢复已支持。
- 不做题录/摘要、CAJ 解析、OCR、公网、多用户、导出 Word/PDF、移动端、引文图谱、选题评分展示、任务续跑。

## 12. 目录说明

```text
06-MVP/
├── server.js              # 本地 HTTP 服务、路由、静态文件、SSE、上传
├── lib/
│   ├── security.js        # Host/Origin/CSRF/SSRF/CSP/脱敏
│   ├── config.js          # %APPDATA% 配置、掩码、保留/清除 Key
│   ├── store.js           # 任务内存 + data/tasks 落盘、单实例锁、清理
│   ├── pdf.js             # pdfjs-dist 逐页解析、归一化、证据子串
│   ├── llm.js             # OpenAI 兼容客户端、重试、JSON 修复、Mock
│   ├── evidence.js        # 缺口/选题/证据校验
│   └── analyze.js         # 解析→抽取→缺口→选题编排
├── prompts/               # extract / gaps / topics 提示词
├── public/                # 原生 HTML/CSS/JS（index/app/styles）
├── scripts/
│   ├── make-fixtures.js   # 合成 PDF
│   └── smoke.js           # 开发冒烟（Mock）
├── tests/fixtures/        # 合成样本 + manifest.json
├── data/                  # 运行时任务目录（自动创建，不提交）
├── package.json
├── package-lock.json      # npm install 生成
├── build.json
├── 启动.bat
└── README.md
```
