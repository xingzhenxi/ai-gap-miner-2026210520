'use strict';

(() => {
  const CSRF = document.querySelector('meta[name="csrf-token"]').getAttribute('content');
  const TASK_STORAGE = 'agm_task_id';
  const RUNNING = new Set(['parsing', 'extracting', 'comparing', 'generating', 'stopping']);
  const TERMINAL = new Set(['done', 'partial', 'failed']);
  const FIELD_LABELS = {
    title: '标题',
    authors: '作者',
    year: '年份',
    venue: '期刊/会议',
    abstract: '摘要',
    literature_gap: '既有研究不足',
    research_question: '研究问题',
    core_variables_framework: '核心变量/理论框架',
    theory_method: '理论/方法',
    sample_data: '样本/数据',
    main_findings: '主要结论',
    limitations: '局限性',
    future_research: '未来研究方向'
  };
  const PRESETS = {
    deepseek: { baseUrl: 'https://api.deepseek.com/v1', model: 'deepseek-chat' },
    qwen: { baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1', model: 'qwen-plus' },
    kimi: { baseUrl: 'https://api.moonshot.cn/v1', model: 'moonshot-v1-8k' },
    custom: { baseUrl: '', model: '' }
  };

  const state = {
    health: null,
    config: null,
    task: null,
    papers: [],
    result: null,
    uploading: false,
    es: null,
    pollTimer: null,
    loadingResult: false,
    selectedGap: 'all',
    selectedType: 'all',
    selectedTopicId: null,
    selectedEvidenceId: null,
    logs: [],
    progressPercent: 0,
    currentPaper: null,
    sseState: ''
  };

  const $ = (selector, root = document) => root.querySelector(selector);
  const $$ = (selector, root = document) => Array.from(root.querySelectorAll(selector));

  function esc(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, (ch) => ({
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      '"': '&quot;',
      "'": '&#39;'
    }[ch]));
  }

  function fmtSize(bytes) {
    const n = Number(bytes);
    if (!Number.isFinite(n) || n <= 0) return '—';
    if (n < 1024 * 1024) return `${Math.round(n / 1024)} KB`;
    return `${(n / 1024 / 1024).toFixed(1)} MB`;
  }

  function fmtError(err) {
    const message = err && err.message ? err.message : '请求失败';
    const code = err && err.code ? `[${err.code}] ` : '';
    const next = err && err.next ? `；下一步：${err.next}` : '';
    return `${code}${message}${next}`;
  }

  async function api(path, options = {}) {
    const method = options.method || 'GET';
    const headers = { ...(options.headers || {}) };
    if (method !== 'GET' && method !== 'HEAD') headers['X-CSRF-Token'] = CSRF;
    let body;
    if (options.body !== undefined) {
      headers['Content-Type'] = 'application/json';
      body = JSON.stringify(options.body);
    }
    const response = await fetch(path, {
      method,
      headers,
      body,
      credentials: 'same-origin',
      redirect: 'error'
    });
    let data = null;
    try {
      data = await response.json();
    } catch {
      data = null;
    }
    if (!response.ok) {
      const err = new Error(data && data.error && data.error.message ? data.error.message : `HTTP ${response.status}`);
      err.code = data && data.error && data.error.code ? data.error.code : null;
      err.next = data && data.error && data.error.next ? data.error.next : '';
      err.status = response.status;
      throw err;
    }
    return data;
  }

  function toast(message, type = '') {
    const el = $('#toast');
    el.textContent = message;
    el.className = `toast show ${type}`;
    clearTimeout(toast._timer);
    toast._timer = setTimeout(() => { el.className = 'toast'; }, 3000);
  }

  function addLog(message) {
    state.logs.push(message);
    if (state.logs.length > 200) state.logs.shift();
    renderProgress();
  }

  function isNarrow() {
    return window.matchMedia('(max-width: 1365px)').matches;
  }

  function openDrawer() {
    if (!isNarrow()) return;
    const panel = $('#evidencePanel');
    if (!panel) return;
    panel.classList.add('drawer-open');
    $('#drawerBackdrop').hidden = false;
    document.body.classList.add('drawer-open');
  }

  function closeDrawer() {
    const panel = $('#evidencePanel');
    if (panel) panel.classList.remove('drawer-open');
    $('#drawerBackdrop').hidden = true;
    document.body.classList.remove('drawer-open');
  }

  function updateSteps(viewName) {
    const order = ['config', 'upload', 'progress', 'results'];
    const index = order.indexOf(viewName);
    $$('.step').forEach((step) => {
      const stepIndex = order.indexOf(step.dataset.step);
      step.classList.toggle('active', step.dataset.step === viewName);
      step.classList.toggle('done', stepIndex < index);
    });
    const uploadStep = $('.step[data-step="upload"]');
    const progressStep = $('.step[data-step="progress"]');
    const resultsStep = $('.step[data-step="results"]');
    if (uploadStep) {
      uploadStep.disabled = !(state.config && state.config.configured) && !state.task;
      uploadStep.title = uploadStep.disabled ? '先完成 API 配置' : '选择文献';
    }
    if (progressStep) {
      progressStep.disabled = !state.task || state.task.status === 'created';
      progressStep.title = progressStep.disabled ? '还没有开始分析' : '查看分析进度';
    }
    if (resultsStep) {
      resultsStep.disabled = !state.result;
      resultsStep.title = resultsStep.disabled ? '还没有结果' : '查看结果';
    }
  }

  function showView(name) {
    $$('.view').forEach((view) => view.classList.remove('active'));
    const target = $(`#view-${name}`);
    if (!target) return;
    target.classList.add('active');
    updateSteps(name);
    if (name !== 'results') closeDrawer();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function setTask(task, papers) {
    state.task = task || null;
    state.papers = Array.isArray(papers) ? papers : [];
    if (task) {
      try {
        localStorage.setItem(TASK_STORAGE, task.id);
      } catch {
        /* 隐私模式可能禁用 localStorage */
      }
      try {
        const url = new URL(window.location.href);
        url.searchParams.set('task', task.id);
        history.replaceState(null, '', `${url.pathname}${url.search}`);
      } catch {
        /* 忽略 */
      }
    }
    updateSteps(state.task && state.task.status !== 'created' ? 'progress' : 'upload');
  }

  function clearTaskRef() {
    try {
      localStorage.removeItem(TASK_STORAGE);
    } catch {
      /* 忽略 */
    }
    try {
      const url = new URL(window.location.href);
      url.searchParams.delete('task');
      history.replaceState(null, '', `${url.pathname}${url.search}`);
    } catch {
      /* 忽略 */
    }
  }

  function resetTaskState() {
    closeSse();
    stopPolling();
    state.task = null;
    state.papers = [];
    state.result = null;
    state.uploading = false;
    state.logs = [];
    state.progressPercent = 0;
    state.currentPaper = null;
    state.selectedGap = 'all';
    state.selectedType = 'all';
    state.selectedTopicId = null;
    state.selectedEvidenceId = null;
    state.sseState = '';
    clearTaskRef();
    closeDrawer();
  }

  /* ---------------- 配置 ---------------- */

  function setConfigStatus(message, type = '') {
    const el = $('#configStatus');
    el.textContent = message;
    el.className = `status-line ${type}`;
  }

  function renderConfig() {
    const cfg = state.config;
    const mock = Boolean(cfg && cfg.mock);
    $('#mockBanner').hidden = !mock;
    if (mock) {
      $('#mockBanner').textContent = 'MOCK_LLM=1：使用确定性模拟模型，不需要真实 Key；结果仅用于开发与测试。';
    }
    $('#mockBadge').hidden = !mock;
    if (mock) $('#mockBadge').textContent = 'Mock 模式';
    if (!cfg) {
      setConfigStatus('读取配置失败；请检查本地服务是否正常。', 'err');
      return;
    }
    $('#provider').value = cfg.provider || 'deepseek';
    $('#baseUrl').value = cfg.baseUrl || PRESETS.deepseek.baseUrl;
    $('#model').value = cfg.model || PRESETS.deepseek.model;
    $('#apiKey').value = '';
    $('#apiKey').placeholder = cfg.hasKey ? cfg.apiKeyMasked : 'sk-...';
    $('#keyState').textContent = cfg.hasKey
      ? `已保存 Key：${cfg.apiKeyMasked}（输入新 Key 才会替换；留空表示保留）`
      : '尚未保存 Key';
    $('#btnGoUpload').hidden = !cfg.configured;
    const running = state.task && RUNNING.has(state.task.status);
    for (const id of ['#provider', '#baseUrl', '#model', '#apiKey', '#btnTest', '#btnSaveConfig', '#btnClearKey']) {
      const el = $(id);
      if (el) el.disabled = Boolean(running);
    }
    if (cfg.configured) {
      setConfigStatus(`配置可用：${cfg.provider} · ${cfg.model}。可以进入文献选择。`, 'ok');
    } else {
      setConfigStatus('尚未完成配置。填写 Base URL、模型名与 Key 后点「测试连接」，或直接保存。');
    }
  }

  function readConfigForm() {
    return {
      provider: $('#provider').value,
      baseUrl: $('#baseUrl').value.trim(),
      model: $('#model').value.trim(),
      apiKey: $('#apiKey').value.trim()
    };
  }

  async function testConnection() {
    const body = readConfigForm();
    if (!body.baseUrl || !body.model) {
      setConfigStatus('E_CONFIG：请填写 Base URL 与模型名。', 'err');
      return;
    }
    if (!body.apiKey && !(state.config && state.config.hasKey) && !(state.config && state.config.mock)) {
      setConfigStatus('E_CONFIG：请填写 API Key，或先保存过 Key。', 'err');
      return;
    }
    const btn = $('#btnTest');
    btn.disabled = true;
    setConfigStatus('正在测试连接（最长 20 秒）…', 'busy');
    try {
      const data = await api('/api/config/test', { method: 'POST', body });
      const result = data.connection || {};
      if (result.ok) {
        setConfigStatus(`连接成功：${result.message || (result.model || body.model) + ' 可用'}`, 'ok');
        toast('连接成功', 'ok');
      } else {
        setConfigStatus(fmtError(result), 'err');
        toast('连接失败', 'err');
      }
    } catch (err) {
      setConfigStatus(fmtError(err), 'err');
    } finally {
      btn.disabled = false;
    }
  }

  async function saveConfig() {
    const body = readConfigForm();
    if (!body.baseUrl || !body.model) {
      setConfigStatus('E_CONFIG：请填写 Base URL 与模型名。', 'err');
      return;
    }
    if (!body.apiKey && !(state.config && state.config.hasKey) && !(state.config && state.config.mock)) {
      setConfigStatus('E_CONFIG：请填写 API Key，或先保存过 Key。', 'err');
      return;
    }
    const btn = $('#btnSaveConfig');
    btn.disabled = true;
    setConfigStatus('正在保存配置…', 'busy');
    try {
      const data = await api('/api/config', { method: 'POST', body });
      state.config = data.config;
      renderConfig();
      toast('配置已保存', 'ok');
      showView('upload');
      renderUpload();
    } catch (err) {
      setConfigStatus(fmtError(err), 'err');
    } finally {
      btn.disabled = false;
    }
  }

  async function clearKey() {
    if (!state.config || !state.config.hasKey) {
      setConfigStatus('当前没有已保存的 Key。');
      return;
    }
    if (!window.confirm('确定从本机配置中清除 API Key 吗？')) return;
    try {
      const data = await api('/api/config/clear', { method: 'POST' });
      state.config = data.config;
      renderConfig();
      setConfigStatus('Key 已清除。', 'ok');
      toast('Key 已清除', 'ok');
    } catch (err) {
      setConfigStatus(fmtError(err), 'err');
    }
  }

  /* ---------------- 文献 ---------------- */

  function pdfPapers() {
    return state.papers.filter((paper) => /\.pdf$/i.test(paper.filename));
  }

  function parsedPapers() {
    return pdfPapers().filter((paper) => paper.status === 'parsed');
  }

  function paperStatus(paper) {
    if (paper.status === 'failed') {
      const code = paper.error_code ? `${paper.error_code}：` : '';
      return { text: `${code}${paper.error_message || '解析失败'}`, cls: 'pill err' };
    }
    if (paper.status === 'pending') return { text: '待解析', cls: 'pill' };
    if (paper.extract_status === 'failed') {
      const code = paper.extract_error_code ? `${paper.extract_error_code}：` : '';
      return { text: `抽取失败 · ${code}${paper.extract_error_message || ''}`, cls: 'pill err' };
    }
    if (paper.extract_status === 'done') return { text: '已抽取', cls: 'pill ok' };
    return { text: '已解析', cls: 'pill ok' };
  }

  function duplicateNames() {
    const counts = new Map();
    for (const paper of state.papers) {
      counts.set(paper.filename, (counts.get(paper.filename) || 0) + 1);
    }
    return Array.from(counts.entries()).filter(([, count]) => count > 1).map(([name]) => name);
  }

  function renderUpload() {
    const body = $('#fileTableBody');
    const summary = $('#fileSummary');
    const canRemove = state.task && state.task.status === 'created' && !state.uploading;
    if (!state.papers.length) {
      body.innerHTML = '<tr><td colspan="5" class="table-empty">还没有文献。选择 PDF 或拖入文件。</td></tr>';
    } else {
      body.innerHTML = state.papers.map((paper) => {
        const status = paperStatus(paper);
        return `<tr>
          <td><div class="file-name" title="${esc(paper.filename)}">${esc(paper.filename)}</div></td>
          <td>${esc(fmtSize(paper.size))}</td>
          <td>${paper.pages ? esc(paper.pages) : '—'}</td>
          <td><span class="${status.cls}">${esc(status.text)}</span></td>
          <td>${canRemove ? `<button type="button" class="btn-sm ghost" data-remove="${esc(paper.id)}">移除</button>` : '<span class="hint">—</span>'}</td>
        </tr>`;
      }).join('');
    }

    const total = state.papers.length;
    const pdfs = pdfPapers().length;
    const parsed = parsedPapers().length;
    const failed = state.papers.filter((paper) => paper.status === 'failed').length;
    const caj = state.papers.filter((paper) => /\.caj$/i.test(paper.filename)).length;
    const dup = duplicateNames();
    summary.innerHTML = total
      ? `<span class="pill ok">共 ${total} 个文件</span>
         <span class="pill">PDF ${pdfs}</span>
         <span class="pill ${parsed ? 'ok' : 'warn'}">已解析 ${parsed}</span>
         <span class="pill ${failed ? 'err' : ''}">失败 ${failed}</span>
         ${caj ? `<span class="pill err">CAJ ${caj}</span>` : ''}
         ${dup.length ? `<span class="pill warn">同名文件 ${dup.length} 组（不去重）</span>` : ''}`
      : '<span class="pill">尚未选择文献</span>';

    $$('[data-remove]').forEach((button) => {
      button.addEventListener('click', () => removePaper(button.dataset.remove));
    });

    const start = $('#btnStart');
    const hint = $('#uploadHint');
    const configured = Boolean(state.config && state.config.configured);
    let disabled = false;
    let reason = '';
    if (state.uploading) {
      disabled = true;
      reason = '正在上传，请等待完成';
    } else if (!configured) {
      disabled = true;
      reason = '先配置 API';
    } else if (!state.task || state.task.status !== 'created') {
      disabled = true;
      reason = state.task ? '本次任务已开始；请重新开始或新建任务' : '选择文献后会自动创建任务';
    } else if (pdfs === 0) {
      disabled = true;
      reason = '至少选择 1 篇 PDF';
    } else if (parsed === 0) {
      disabled = true;
      reason = '没有可解析的文本型 PDF；请移除失败文件或更换文件';
    } else {
      reason = `将分析 ${parsed} 篇已解析 PDF${parsed < 3 ? '（不足 3 篇，可能无法生成 3 个合格选题）' : ''}`;
    }
    start.disabled = disabled;
    start.title = disabled ? reason : '开始分析';
    hint.textContent = reason;
    $('#btnClearTask').disabled = !state.task || state.uploading;
  }

  async function ensureTask() {
    if (state.task && state.task.status === 'created') return state.task;
    state.result = null;
    state.selectedGap = 'all';
    state.selectedType = 'all';
    state.selectedTopicId = null;
    state.selectedEvidenceId = null;
    const data = await api('/api/tasks', { method: 'POST' });
    setTask(data.task, data.papers);
    renderUpload();
    return state.task;
  }

  function addFiles(fileList) {
    const files = Array.from(fileList || []);
    if (!files.length) return;
    const accepted = [];
    const problems = [];
    for (const file of files) {
      if (state.papers.length + accepted.length >= 100) {
        problems.push('单任务最多 100 个文件');
        break;
      }
      const lower = file.name.toLowerCase();
      if (!lower.endsWith('.pdf') && !lower.endsWith('.caj')) {
        problems.push(`${file.name}：仅支持 PDF 或 CAJ`);
        continue;
      }
      if (file.size > 50 * 1024 * 1024) {
        problems.push(`${file.name}：超过单文件 50 MB 上限`);
        continue;
      }
      accepted.push(file);
    }
    if (problems.length) toast(problems.slice(0, 3).join('；'), 'err');
    if (accepted.length) uploadFiles(accepted);
  }

  async function uploadFiles(files) {
    let task;
    try {
      task = await ensureTask();
    } catch (err) {
      toast(fmtError(err), 'err');
      return;
    }
    state.uploading = true;
    renderUpload();
    const wrap = $('#uploadProgressWrap');
    const bar = $('#uploadProgress');
    const text = $('#uploadProgressText');
    wrap.hidden = false;
    bar.value = 0;
    text.textContent = `上传 ${files.length} 个文件…`;

    const form = new FormData();
    files.forEach((file) => form.append('files', file, file.name));
    const xhr = new XMLHttpRequest();
    xhr.open('POST', `/api/tasks/${encodeURIComponent(task.id)}/files`);
    xhr.setRequestHeader('X-CSRF-Token', CSRF);
    xhr.upload.onprogress = (event) => {
      if (!event.lengthComputable) return;
      const percent = Math.round((event.loaded / event.total) * 100);
      bar.value = percent;
      text.textContent = percent >= 100
        ? '上传完成，正在逐页解析 PDF…'
        : `上传中 ${percent}%（${fmtSize(event.loaded)} / ${fmtSize(event.total)}）`;
    };
    xhr.onerror = () => {
      state.uploading = false;
      wrap.hidden = true;
      renderUpload();
      toast('上传失败：网络错误', 'err');
    };
    xhr.onload = () => {
      state.uploading = false;
      wrap.hidden = true;
      let data = null;
      try {
        data = JSON.parse(xhr.responseText || '{}');
      } catch {
        data = null;
      }
      if (data && data.task) setTask(data.task, data.papers);
      renderUpload();
      if (xhr.status >= 200 && xhr.status < 300 && data && data.ok) {
        const uploaded = (data.uploaded || []).length;
        const failed = (data.uploaded || []).filter((p) => p.status === 'failed').length;
        const rejected = (data.rejected || []).length;
        if (rejected) toast(`已上传 ${uploaded} 个；${rejected} 个被拒绝`, 'err');
        else if (failed) toast(`已上传 ${uploaded} 个；其中 ${failed} 个解析失败`, 'err');
        else toast(`已上传 ${uploaded} 个文件`, 'ok');
      } else {
        const err = data && data.error ? data.error : { message: `HTTP ${xhr.status}` };
        toast(`上传未完成：${fmtError(err)}`, 'err');
      }
    };
    xhr.send(form);
  }

  async function removePaper(paperId) {
    if (!state.task) return;
    try {
      const data = await api(`/api/tasks/${encodeURIComponent(state.task.id)}/files/${encodeURIComponent(paperId)}`, { method: 'DELETE' });
      setTask(data.task, data.papers);
      renderUpload();
      toast('已移除', 'ok');
    } catch (err) {
      toast(fmtError(err), 'err');
    }
  }

  async function startAnalysis() {
    if (!state.task || state.task.status !== 'created') {
      toast('请先选择文献并创建任务', 'err');
      return;
    }
    if (!state.config || !state.config.configured) {
      toast('先配置 API', 'err');
      showView('config');
      return;
    }
    const parsed = parsedPapers().length;
    if (parsed === 0) {
      toast('没有可解析的文本型 PDF', 'err');
      return;
    }
    if (parsed < 3 && !window.confirm('当前不足 3 篇可解析 PDF，可能无法生成 3 个合格选题。仍要开始吗？')) {
      return;
    }
    const button = $('#btnStart');
    button.disabled = true;
    try {
      const data = await api(`/api/tasks/${encodeURIComponent(state.task.id)}/analyze`, { method: 'POST' });
      state.task = data.task;
      state.logs = ['任务已开始：正在解析与抽取…'];
      state.progressPercent = 0;
      state.currentPaper = null;
      state.sseState = '';
      showView('progress');
      renderProgress();
      connectSse();
      startPolling();
    } catch (err) {
      toast(fmtError(err), 'err');
      button.disabled = false;
    }
  }

  async function clearTask() {
    if (!state.task) {
      toast('当前没有任务');
      return;
    }
    if (state.task && RUNNING.has(state.task.status)) {
      toast('分析进行中，请先停止分析', 'err');
      return;
    }
    if (!window.confirm('清空本次任务的文件与结果？该操作不可撤销。')) return;
    try {
      await api(`/api/tasks/${encodeURIComponent(state.task.id)}`, { method: 'DELETE' });
    } catch (err) {
      toast(fmtError(err), 'err');
      return;
    }
    resetTaskState();
    if (state.config && state.config.configured) {
      showView('upload');
      renderUpload();
    } else {
      showView('config');
      renderConfig();
    }
    toast('任务已清空', 'ok');
  }

  /* ---------------- 进度 ---------------- */

  function renderProgress() {
    const task = state.task;
    if (!task) return;
    const counts = task.counts || {};
    const percent = Math.max(0, Math.min(100, Math.round(state.progressPercent || 0)));
    $('#progressBar').value = percent;
    $('#progressPercent').textContent = `${percent}%`;
    $('#statTotal').textContent = counts.total || 0;
    $('#statParsed').textContent = counts.parsed || 0;
    $('#statParseFailed').textContent = counts.parse_failed || 0;
    $('#statExtracted').textContent = counts.extracted || 0;
    $('#statExtractFailed').textContent = counts.extract_failed || 0;
    const order = ['parse', 'extract', 'compare', 'generate'];
    const phaseIndex = order.indexOf(task.phase);
    $$('#phaseSteps .phase').forEach((el) => {
      el.classList.toggle('active', el.dataset.phase === task.phase);
      el.classList.toggle('done', task.phase === 'done' || (phaseIndex >= 0 && order.indexOf(el.dataset.phase) < phaseIndex));
    });
    const subs = {
      parse: '逐页解析 PDF 文本与页码…',
      extract: '逐篇抽取研究信息，并校验原句与页码…',
      compare: '跨文献比对，识别 A/B/C 缺口…',
      generate: '生成 3–5 个候选选题…',
      done: '分析完成，正在加载结果…'
    };
    $('#progressSub').textContent = subs[task.phase] || (task.error_message || '处理中…');
    $('#currentPaper').textContent = state.currentPaper || task.error_message || '等待开始…';
    $('#progressLog').innerHTML = state.logs.slice(-12).map((line) => `<div>${esc(line)}</div>`).join('');
    $('#sseState').textContent = state.sseState;
    $('#btnStop').disabled = !RUNNING.has(task.status) || task.status === 'stopping';
  }

  function closeSse() {
    if (state.es) {
      state.es.close();
      state.es = null;
    }
  }

  function connectSse() {
    closeSse();
    if (!state.task) return;
    if (typeof EventSource === 'undefined') {
      state.sseState = '浏览器不支持 SSE，正在用轮询刷新进度。';
      startPolling();
      return;
    }
    const es = new EventSource(`/api/tasks/${encodeURIComponent(state.task.id)}/events`);
    state.es = es;
    es.onopen = () => {
      state.sseState = '已连接实时进度';
      renderProgress();
    };
    es.onerror = () => {
      state.sseState = 'SSE 连接中断，正在重连；进度也会自动轮询。';
      renderProgress();
    };
    es.addEventListener('task', (event) => {
      try {
        const data = JSON.parse(event.data);
        if (data.task) state.task = data.task;
        if (Array.isArray(data.papers)) state.papers = data.papers;
        renderProgress();
        if (state.task && TERMINAL.has(state.task.status) && !state.result && !state.loadingResult) {
          loadResultAndShow();
        }
      } catch {
        /* 忽略单条坏事件 */
      }
    });
    es.addEventListener('phase', (event) => {
      try {
        const data = JSON.parse(event.data);
        if (state.task) {
          state.task.phase = data.phase;
          if (data.status) state.task.status = data.status;
        }
        renderProgress();
      } catch {
        /* 忽略 */
      }
    });
    es.addEventListener('paper', (event) => {
      try {
        const data = JSON.parse(event.data);
        const labels = {
          parsing: '开始解析',
          parsed: `解析成功（${data.pages || '—'} 页）`,
          failed: `解析失败 ${data.error_code || ''}`,
          extract_start: '开始抽取',
          extracted: `抽取完成（证据 ${data.evidence_count || 0} 条）`,
          extract_failed: `抽取失败 ${data.error_code || ''}`
        };
        state.currentPaper = `${data.filename}：${labels[data.status] || data.status}`;
        addLog(`${data.filename}：${labels[data.status] || data.status}`);
      } catch {
        /* 忽略 */
      }
    });
    es.addEventListener('progress', (event) => {
      try {
        const data = JSON.parse(event.data);
        state.progressPercent = data.percent || 0;
        if (state.task && data.counts) state.task.counts = data.counts;
        if (data.current_paper) state.currentPaper = data.current_paper;
        renderProgress();
      } catch {
        /* 忽略 */
      }
    });
    es.addEventListener('warning', (event) => {
      try {
        const data = JSON.parse(event.data);
        addLog(`[警告 ${data.code || ''}] ${data.message || ''}`);
      } catch {
        /* 忽略 */
      }
    });
    es.addEventListener('error', (event) => {
      if (!event.data) return;
      try {
        const data = JSON.parse(event.data);
        addLog(`[错误 ${data.code || ''}] ${data.message || ''}`);
      } catch {
        /* 忽略 */
      }
    });
    es.addEventListener('done', (event) => {
      let data = null;
      try {
        data = JSON.parse(event.data);
      } catch {
        data = null;
      }
      if (data) addLog(`任务结束：${data.status}${data.error_code ? ` / ${data.error_code}` : ''}`);
      closeSse();
      stopPolling();
      loadResultAndShow();
    });
  }

  function stopPolling() {
    if (state.pollTimer) {
      clearInterval(state.pollTimer);
      state.pollTimer = null;
    }
  }

  function startPolling() {
    stopPolling();
    if (!state.task) return;
    state.pollTimer = setInterval(async () => {
      if (!state.task || state.loadingResult) return;
      try {
        const data = await api(`/api/tasks/${encodeURIComponent(state.task.id)}`);
        state.task = data.task;
        state.papers = data.papers;
        if (TERMINAL.has(data.task.status)) {
          stopPolling();
          await loadResultAndShow();
        } else if (state.task.status !== 'created') {
          renderProgress();
        }
      } catch (err) {
        if (err.status === 404) {
          stopPolling();
          closeSse();
          resetTaskState();
          showView(state.config && state.config.configured ? 'upload' : 'config');
          toast('任务不存在或已被清理', 'err');
        }
      }
    }, 3500);
  }

  async function stopAnalysis() {
    if (!state.task) return;
    if (!window.confirm('停止分析？已完成结果会保留并标记为「未完成」，不提供续跑。')) return;
    const button = $('#btnStop');
    button.disabled = true;
    try {
      await api(`/api/tasks/${encodeURIComponent(state.task.id)}/stop`, { method: 'POST' });
      addLog('已请求停止：等待当前请求结束，已完成结果会保留。');
      startPolling();
    } catch (err) {
      toast(fmtError(err), 'err');
      button.disabled = false;
    }
  }

  /* ---------------- 结果 ---------------- */

  async function loadResultAndShow() {
    if (!state.task || state.loadingResult) return;
    state.loadingResult = true;
    try {
      const data = await api(`/api/tasks/${encodeURIComponent(state.task.id)}/result`);
      state.result = data;
      state.task = data.task;
      state.papers = data.papers;
      const topics = data.topics || [];
      const first = topics.find((topic) => topic.sufficiency === 'sufficient') || topics[0] || null;
      state.selectedGap = 'all';
      state.selectedType = 'all';
      state.selectedTopicId = first ? first.id : null;
      state.selectedEvidenceId = null;
      closeSse();
      stopPolling();
      renderResults();
      showView('results');
    } catch (err) {
      toast(`加载结果失败：${fmtError(err)}`, 'err');
      if (state.task) {
        state.result = {
          task: state.task,
          papers: state.papers,
          extractions: [],
          evidence: [],
          negative_evidence: [],
          gaps: [],
          topics: [],
          stats: { submitted: 0, verified: 0 },
          warnings: [{ code: null, message: `加载结果失败：${err.message}` }]
        };
        renderResults();
        showView('results');
      }
    } finally {
      state.loadingResult = false;
    }
  }

  function gapById(id) {
    const gaps = state.result && state.result.gaps ? state.result.gaps : [];
    return gaps.find((gap) => gap.id === id) || null;
  }

  function evidenceById(id) {
    const evidence = state.result && state.result.evidence ? state.result.evidence : [];
    return evidence.find((item) => item.id === id) || null;
  }

  function paperById(id) {
    const papers = state.result && state.result.papers ? state.result.papers : state.papers;
    return papers.find((paper) => paper.id === id) || null;
  }

  function paperName(id) {
    const paper = paperById(id);
    return paper ? paper.filename : id;
  }

  function provenanceText(value) {
    return value === 'explicit' ? '作者明示' : 'AI 推断';
  }

  function confidenceText(value) {
    return { high: '高', medium: '中', low: '低' }[value] || value || '—';
  }

  function topicGapTitle(topic) {
    return (topic.gap_ids || []).map((id) => {
      const gap = gapById(id);
      return gap ? gap.title : id;
    }).join('；');
  }

  function topicsForGap() {
    const allTopics = state.result && state.result.topics ? state.result.topics : [];
    if (state.selectedGap !== 'all') {
      return allTopics.filter((topic) => (topic.gap_ids || []).includes(state.selectedGap));
    }
    if (state.selectedType !== 'all') {
      const gapIds = new Set(((state.result && state.result.gaps) || [])
        .filter((gap) => gap.type === state.selectedType)
        .map((gap) => gap.id));
      return allTopics.filter((topic) => (topic.gap_ids || []).some((id) => gapIds.has(id)));
    }
    return allTopics;
  }

  function renderBanners() {
    const container = $('#resultBanners');
    container.innerHTML = '';
    const result = state.result;
    if (!result) return;
    const task = result.task;
    const qualified = (result.topics || []).filter((topic) => topic.sufficiency === 'sufficient').length;
    const add = (cls, text) => {
      const div = document.createElement('div');
      div.className = `banner ${cls}`;
      div.textContent = text;
      container.appendChild(div);
    };

    if (task.status === 'failed') {
      add('err', `任务失败：${task.error_code ? `${task.error_code}：` : ''}${task.error_message || '未给出原因'}`);
    } else if (task.status === 'partial') {
      const stopped = Boolean(task.error_message && task.error_message.includes('停止'));
      add('warn', stopped
        ? `已停止（未完成）：${task.error_message}。已完成结果保留，不提供续跑。`
        : `部分完成：${task.error_message || '部分文献失败'}。已完成结果保留，失败项不计入合格选题。`);
    } else if (task.status === 'done') {
      if ((result.gaps || []).length === 0) {
        add('warn', '本批文献未识别出足够缺口，未生成选题；建议补充文献（至少 5 篇）后重试。');
      } else if (qualified >= 3) {
        add('ok', `分析完成：合格选题 ${qualified} 个（每个 ≥2 条有效证据）；结果基于本批文献，不代表全网。`);
      } else {
        add('warn', `A01 不通过：合格选题不足 3 个（当前 ${qualified} 个）。证据不足项不计入。`);
      }
    }

    for (const warning of result.warnings || []) {
      const text = `${warning.code ? `[${warning.code}] ` : ''}${warning.message || ''}`;
      if (!text) continue;
      if (text.includes('A01 不通过') && container.textContent.includes('A01 不通过')) continue;
      if (text.includes('本批文献未识别出足够缺口') && container.textContent.includes('未识别出足够缺口')) continue;
      add('warn', text);
    }

    const failedPapers = (result.papers || []).filter((paper) => paper.status === 'failed' || paper.extract_status === 'failed');
    if (failedPapers.length) {
      const text = failedPapers.map((paper) => {
        const code = paper.error_code || paper.extract_error_code || '失败';
        const message = paper.error_message || paper.extract_error_message || '';
        return `${paper.filename}（${code}${message ? `：${message}` : ''}）`;
      }).join('；');
      add('err', `失败文献 ${failedPapers.length} 篇：${text}`);
    }
  }

  function renderResults() {
    const result = state.result;
    if (!result) return;
    const task = result.task;
    const counts = task.counts || {};
    const qualified = (result.topics || []).filter((topic) => topic.sufficiency === 'sufficient').length;
    const insufficient = (result.topics || []).filter((topic) => topic.sufficiency !== 'sufficient').length;
    const stats = result.stats || {};
    const rate = stats.submitted ? Math.round((stats.verified / stats.submitted) * 100) : null;
    $('#resultMeta').textContent = `任务：${task.created_at || '—'} · 解析成功 ${counts.parsed || 0}/${counts.total || 0} · 抽取失败 ${counts.extract_failed || 0} · 合格选题 ${qualified} 个 · 证据不足 ${insufficient} 个` +
      (rate == null ? '' : ` · 证据校验通过率 ${rate}%`) + ` · build ${task.build_id || '—'}`;
    renderBanners();
    renderGaps();
    renderTopics();
    renderEvidencePanel();
  }

  function renderGaps() {
    const list = $('#gapList');
    const filter = $('#gapFilter');
    const gaps = (state.result && state.result.gaps) || [];
    if (!gaps.length) {
      if (filter) filter.innerHTML = '';
      $('#gapDetail').hidden = true;
      list.innerHTML = '<div class="evidence-empty">本批文献未识别出足够缺口。建议补充文献后重新分析。</div>';
      return;
    }
    const counts = { all: gaps.length, A: 0, B: 0, C: 0 };
    gaps.forEach((gap) => { counts[gap.type] = (counts[gap.type] || 0) + 1; });
    if (filter) {
      filter.innerHTML = [
        { key: 'all', label: '全部' },
        { key: 'A', label: 'A 作者明示' },
        { key: 'B', label: 'B 跨文献矛盾' },
        { key: 'C', label: 'C 空白/迁移' }
      ].map((item) => `<button type="button" class="filter-chip ${state.selectedType === item.key ? 'active' : ''}" data-type="${item.key}">
        ${esc(item.label)}<span class="n">${counts[item.key] || 0}</span>
      </button>`).join('');
      $$('[data-type]', filter).forEach((button) => {
        button.addEventListener('click', () => {
          state.selectedType = button.dataset.type;
          state.selectedGap = 'all';
          const topics = topicsForGap();
          const first = topics.find((topic) => topic.sufficiency === 'sufficient') || topics[0] || null;
          state.selectedTopicId = first ? first.id : null;
          state.selectedEvidenceId = null;
          renderGaps();
          renderTopics();
          renderEvidencePanel();
        });
      });
    }

    const visibleGaps = state.selectedType === 'all'
      ? gaps
      : gaps.filter((gap) => gap.type === state.selectedType);
    if (state.selectedGap !== 'all' && !visibleGaps.some((gap) => gap.id === state.selectedGap)) {
      state.selectedGap = 'all';
      state.selectedTopicId = null;
    }
    const topicsNow = topicsForGap();
    const allButton = `<button type="button" class="gap-item ${state.selectedGap === 'all' ? 'selected' : ''}" data-gap="all">
      <div class="gap-top"><span class="badge muted">全部</span><span class="gap-meta">当前筛选 ${visibleGaps.length} 条</span></div>
      <div class="gap-title">查看当前筛选下的选题（${topicsNow.length} 个）</div>
    </button>`;
    const items = visibleGaps.map((gap) => {
      const evCount = (gap.evidence_ids || []).length;
      const reviewed = gap.negative_evidence_id
        ? ((state.result.negative_evidence || []).find((n) => n.id === gap.negative_evidence_id) || {}).reviewed_paper_ids
        : null;
      const extra = gap.type === 'C' && reviewed ? `${evCount} 条反例 · 批次审阅 ${reviewed.length} 篇` : `${evCount} 条证据`;
      return `<button type="button" class="gap-item ${state.selectedGap === gap.id ? 'selected' : ''}" data-gap="${esc(gap.id)}">
        <div class="gap-top">
          <span class="badge ${esc(gap.type)}">${esc(gap.type)} 类</span>
          <span class="badge muted">${esc(provenanceText(gap.provenance))}</span>
          <span class="gap-meta">置信度 ${esc(confidenceText(gap.confidence))}</span>
        </div>
        <div class="gap-title">${esc(gap.title)}</div>
        <div class="gap-meta">${esc(extra)}</div>
      </button>`;
    }).join('');
    list.innerHTML = allButton + items;
    $$('[data-gap]', list).forEach((button) => {
      button.addEventListener('click', () => {
        state.selectedGap = button.dataset.gap;
        const topics = topicsForGap();
        const first = topics.find((topic) => topic.sufficiency === 'sufficient') || topics[0] || null;
        state.selectedTopicId = first ? first.id : null;
        state.selectedEvidenceId = null;
        renderGaps();
        renderTopics();
        renderEvidencePanel();
      });
    });
    renderGapDetail();
  }

  function renderGapDetail() {
    const box = $('#gapDetail');
    if (!box) return;
    const gaps = (state.result && state.result.gaps) || [];
    const gap = gaps.find((item) => item.id === state.selectedGap);
    if (!gap) {
      box.hidden = true;
      box.innerHTML = '';
      return;
    }
    const negative = gap.negative_evidence_id
      ? (state.result.negative_evidence || []).find((item) => item.id === gap.negative_evidence_id)
      : null;
    const paperNames = Array.from(new Set(gap.paper_ids || [])).map(paperName);
    const paperLine = paperNames.length
      ? `${paperNames.slice(0, 3).join('、')}${paperNames.length > 3 ? ` 等 ${paperNames.length} 篇` : ''}`
      : '—';
    box.hidden = false;
    box.innerHTML = `<div class="gap-top">
        <span class="badge ${esc(gap.type)}">${esc(gap.type)} 类</span>
        <span class="badge muted">${esc(provenanceText(gap.provenance))}</span>
        <span class="gap-meta">置信度 ${esc(confidenceText(gap.confidence))}</span>
      </div>
      <div class="gap-detail-title">${esc(gap.title)}</div>
      <div class="gap-detail-desc">${esc(gap.description)}</div>
      <div class="gap-detail-reason"><b>判断理由：</b>${esc(gap.reasoning)}</div>
      <div class="hint">涉及文献：${esc(paperLine)}</div>
      <div class="hint">证据 ${(gap.evidence_ids || []).length} 条${negative ? ` · 批次审阅 ${(negative.reviewed_paper_ids || []).length} 篇` : ''}</div>
      ${negative ? `<div class="negative-box">
        <div class="neg-line">比对范围：${esc(negative.scope)}</div>
        <div class="neg-line">未命中说明：${esc(negative.no_hit_summary)}</div>
      </div>` : ''}`;
  }

  function renderTopics() {
    const list = $('#topicList');
    const topics = topicsForGap();
    if (!topics.length) {
      list.innerHTML = '<div class="evidence-empty">该缺口暂无候选选题。换一个缺口，或查看全部。</div>';
      return;
    }
    list.innerHTML = topics.map((topic) => {
      const sufficient = topic.sufficiency === 'sufficient';
      const badge = sufficient
        ? '<span class="badge ok">合格</span>'
        : '<span class="badge warn">证据不足 · 不计入</span>';
      const gapTitle = topicGapTitle(topic);
      const provenance = topic.field_provenance || {};
      const provLine = ['method', 'data_availability', 'innovation', 'risks']
        .map((key) => `${key === 'data_availability' ? '数据' : key === 'method' ? '方法' : key === 'innovation' ? '创新' : '风险'}：${provenanceText(provenance[key])}`)
        .join(' · ');
      return `<article class="topic-card ${topic.id === state.selectedTopicId ? 'selected' : ''} ${sufficient ? '' : 'insufficient'}" data-topic="${esc(topic.id)}">
        <div class="topic-head">
          <h3 class="topic-title">${esc(topic.title)}</h3>
          ${badge}
        </div>
        <div class="topic-gap">对应缺口：${esc(gapTitle || '—')}</div>
        <div class="kv">
          <span class="k">研究问题</span><span>${esc(topic.research_question)}</span>
          <span class="k">变量/框架</span><span>${esc(topic.variables_framework)}</span>
          <span class="k">建议方法</span><span>${esc(topic.method)}</span>
          <span class="k">数据可得性</span><span>${esc(topic.data_availability)}</span>
          <span class="k">创新点</span><span>${esc(topic.innovation)}</span>
          <span class="k">风险</span><span>${esc(topic.risks)}</span>
          <span class="k">替代方案</span><span>${esc(topic.alternatives)}</span>
          <span class="k">引用抽取</span><span>${esc((topic.extraction_ids || []).join('、') || '—')}</span>
        </div>
        <div class="field-provenance">字段来源：${esc(provLine)}</div>
        ${sufficient ? '' : `<div class="hint topic-reason">${esc(topic.sufficiency_reason || '证据不足，不计入合格选题。')}</div>`}
        <div class="topic-foot">
          <span>证据 ${(topic.evidence_ids || []).length} 条</span>
          <span>点击查看证据 →</span>
        </div>
      </article>`;
    }).join('');
    $$('[data-topic]', list).forEach((card) => {
      card.addEventListener('click', () => {
        state.selectedTopicId = card.dataset.topic;
        state.selectedEvidenceId = null;
        renderTopics();
        renderEvidencePanel();
        if (isNarrow()) openDrawer();
      });
    });
  }

  function renderEvidencePanel() {
    const container = $('#evidencePanelBody');
    const topics = (state.result && state.result.topics) || [];
    const topic = topics.find((item) => item.id === state.selectedTopicId) || null;
    if (!topic) {
      container.innerHTML = '<div class="evidence-empty">从中间选择一个选题，再点证据查看原文。</div>';
      return;
    }
    const gaps = (topic.gap_ids || []).map(gapById).filter(Boolean);
    const evidenceIds = Array.from(new Set(topic.evidence_ids || []));
    const chips = evidenceIds.map((id) => {
      const evidence = evidenceById(id);
      if (!evidence) return '';
      return `<button type="button" class="evidence-chip ${state.selectedEvidenceId === id ? 'selected' : ''}" data-evidence="${esc(id)}">
        <span>${esc(evidence.quote)}</span>
        <span class="src">${esc(paperName(evidence.paper_id))} · 第 ${esc(evidence.page)} 页 · ${esc(FIELD_LABELS[evidence.field] || evidence.field)} · <span class="verified">已校验</span></span>
        ${evidence.quote_zh ? `<span class="quote-zh">中文解释：${esc(evidence.quote_zh)}</span>` : ''}
      </button>`;
    }).join('');

    const negativeBlocks = gaps.map((gap) => {
      if (gap.type !== 'C' || !gap.negative_evidence_id) return '';
      const negative = (state.result.negative_evidence || []).find((item) => item.id === gap.negative_evidence_id);
      if (!negative) return '';
      const counterEvidence = (negative.closest_counterexample_evidence_ids || []).map((id) => {
        const evidence = evidenceById(id);
        if (!evidence) return '';
        return `<button type="button" class="evidence-chip" data-evidence="${esc(id)}">
          <span>${esc(evidence.quote)}</span>
          <span class="src">最接近反例：${esc(paperName(evidence.paper_id))} · 第 ${esc(evidence.page)} 页 · <span class="verified">已校验</span></span>
        </button>`;
      }).join('');
      return `<div class="negative-box">
        <b>批次级负证据（C 类 · AI 推断）</b>
        <div class="neg-line">审阅篇数：${esc((negative.reviewed_paper_ids || []).length)} 篇</div>
        <div class="neg-line">比对范围：${esc(negative.scope)}</div>
        <div class="neg-line">未命中说明：${esc(negative.no_hit_summary)}</div>
        <div class="neg-line">最接近反例：</div>
        ${counterEvidence || '<div class="neg-line">—</div>'}
      </div>`;
    }).join('');

    container.innerHTML = `<div class="evidence-topic-title">${esc(topic.title)}</div>
      <div class="hint">${topic.sufficiency === 'sufficient' ? '合格选题' : '证据不足选题（不计入合格选题）'} · 点击证据打开 PDF 对应页</div>
      <div class="mt-sm">${chips || '<div class="evidence-empty">该选题没有可显示的证据。</div>'}</div>
      ${negativeBlocks}
      <div id="pdfViewer"></div>`;

    $$('[data-evidence]', container).forEach((button) => {
      button.addEventListener('click', () => openEvidence(button.dataset.evidence));
    });
    if (state.selectedEvidenceId && evidenceIds.includes(state.selectedEvidenceId)) {
      renderPdfViewer(state.selectedEvidenceId);
    } else {
      const viewer = $('#pdfViewer');
      if (viewer) viewer.innerHTML = '<div class="evidence-empty">点击上方证据，在右侧打开 PDF 对应页与原句面板。</div>';
    }
  }

  function renderPdfViewer(evidenceId) {
    const viewer = $('#pdfViewer');
    if (!viewer) return;
    const evidence = evidenceById(evidenceId);
    if (!evidence) {
      viewer.innerHTML = '<div class="evidence-empty">证据不存在。</div>';
      return;
    }
    const paper = paperById(evidence.paper_id);
    if (!paper) {
      viewer.innerHTML = '<div class="evidence-empty">找不到对应文献。</div>';
      return;
    }
    const page = Number(evidence.page) || 1;
    const hasPdf = paper.status !== 'failed';
    const taskId = state.task ? state.task.id : '';
    const pdfUrl = `/api/tasks/${encodeURIComponent(taskId)}/papers/${encodeURIComponent(paper.id)}/pdf#page=${page}&zoom=page-width`;
    viewer.innerHTML = `<div class="pdf-shell">
      <div class="pdf-toolbar">
        <span title="${esc(paper.filename)}">${esc(paper.filename)}</span>
        <span>第 ${esc(page)} 页 / 共 ${esc(paper.pages || '—')} 页</span>
        <a href="${esc(pdfUrl)}" target="_blank" rel="noopener">在新标签打开</a>
      </div>
      ${hasPdf ? `<iframe id="pdfFrame" class="pdf-frame" title="PDF 原文" src="${esc(pdfUrl)}"></iframe>` : ''}
      <div class="pdf-fallback">已在浏览器内置 PDF 阅读器中打开第 ${esc(page)} 页；若浏览器未跳转或无法渲染，请用下方页码与原句核对。${hasPdf ? '' : ' 该文献解析失败，没有可渲染的 PDF 文件。'}</div>
    </div>
    <div class="quote-panel">
      <div class="quote-label">原文（第 ${esc(page)} 页）</div>
      <div class="quote-text">${esc(evidence.quote)}</div>
      ${evidence.quote_zh ? `<div class="quote-zh"><b>中文解释：</b>${esc(evidence.quote_zh)}</div>` : ''}
      <div class="meta-line">文献：${esc(paper.filename)} · 字段：${esc(FIELD_LABELS[evidence.field] || evidence.field)} · 证据 ID：${esc(evidence.id)} · 校验：已通过（char ${esc(evidence.char_start)}–${esc(evidence.char_end)}）</div>
    </div>`;
    const frame = $('#pdfFrame');
    if (frame) {
      frame.addEventListener('error', () => {
        frame.hidden = true;
        const fallback = viewer.querySelector('.pdf-fallback');
        if (fallback) fallback.textContent = 'E_PDFJS：PDF 加载失败；页码与原句仍然可查看。请确认文件存在或改用新标签打开。';
      });
    }
  }

  function openEvidence(evidenceId) {
    const evidence = evidenceById(evidenceId);
    if (!evidence) return;
    const topic = ((state.result && state.result.topics) || []).find((item) => item.id === state.selectedTopicId);
    if (topic && !(topic.evidence_ids || []).includes(evidenceId)) {
      const gap = gapById((topic.gap_ids || [])[0]);
      const negative = gap && gap.negative_evidence_id
        ? (state.result.negative_evidence || []).find((item) => item.id === gap.negative_evidence_id)
        : null;
      const allowed = negative && (negative.closest_counterexample_evidence_ids || []).includes(evidenceId);
      if (!allowed) return;
    }
    state.selectedEvidenceId = evidenceId;
    $$('[data-evidence]').forEach((button) => {
      button.classList.toggle('selected', button.dataset.evidence === evidenceId);
    });
    renderPdfViewer(evidenceId);
    openDrawer();
    const viewer = $('#pdfViewer');
    if (viewer && !isNarrow()) viewer.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }

  /* ---------------- 复制 ---------------- */

  function md(value) {
    return String(value == null ? '' : value)
      .replace(/\|/g, '\\|')
      .replace(/`/g, '\\`')
      .replace(/\r?\n/g, ' ');
  }

  function buildMarkdown() {
    const result = state.result;
    if (!result) return '';
    const task = result.task;
    const counts = task.counts || {};
    const topics = result.topics || [];
    const qualified = topics.filter((topic) => topic.sufficiency === 'sufficient');
    const insufficient = topics.filter((topic) => topic.sufficiency !== 'sufficient');
    const evidenceMap = new Map((result.evidence || []).map((item) => [item.id, item]));
    const lines = [];
    lines.push('# AI 缺口挖掘助手 — 选题初筛结果', '');
    lines.push(`- 任务：${md(task.created_at || '')}（${(result.papers || []).length} 篇）`);
    lines.push(`- build_id：${md(task.build_id || '')}`);
    lines.push(`- 解析成功：${counts.parsed || 0} / ${counts.total || 0}；抽取失败：${counts.extract_failed || 0}；合格选题：${qualified.length} 个`);
    lines.push('- 说明：结果基于本批文献的 AI 初筛，不代表全网；证据均经页码与原句校验。', '');

    lines.push(`## 合格选题（${qualified.length} 个）`, '');
    qualified.forEach((topic, index) => {
      lines.push(`### ${index + 1}. ${md(topic.title)}`);
      lines.push(`- 对应缺口：${md(topicGapTitle(topic) || '—')}`);
      lines.push(`- 研究问题：${md(topic.research_question)}`);
      lines.push(`- 变量/框架：${md(topic.variables_framework)}`);
      lines.push(`- 建议方法：${md(topic.method)}`);
      lines.push(`- 数据可得性：${md(topic.data_availability)}`);
      lines.push(`- 创新点：${md(topic.innovation)}`);
      lines.push(`- 风险：${md(topic.risks)}`);
      lines.push(`- 替代方案：${md(topic.alternatives)}`);
      lines.push(`- 引用抽取：${md((topic.extraction_ids || []).join('、'))}`);
      lines.push('- 证据：');
      for (const id of topic.evidence_ids || []) {
        const evidence = evidenceMap.get(id);
        if (!evidence) continue;
        lines.push(`  - [${md(paperName(evidence.paper_id))} 第 ${evidence.page} 页 · ${md(FIELD_LABELS[evidence.field] || evidence.field)}] “${md(evidence.quote)}”`);
        if (evidence.quote_zh) lines.push(`    - 中文解释：${md(evidence.quote_zh)}`);
      }
      lines.push('');
    });

    if (insufficient.length) {
      lines.push(`## 证据不足（不计入合格选题，${insufficient.length} 个）`, '');
      insufficient.forEach((topic) => {
        lines.push(`- ${md(topic.title)}：${md(topic.sufficiency_reason || '证据不足')}`);
      });
      lines.push('');
    }

    lines.push('## 缺口清单', '');
    for (const gap of result.gaps || []) {
      lines.push(`- [${gap.type} 类 | ${provenanceText(gap.provenance)} | 置信度 ${confidenceText(gap.confidence)}] ${md(gap.title)}`);
      lines.push(`  - 说明：${md(gap.description)}`);
      lines.push(`  - 判断理由：${md(gap.reasoning)}`);
      for (const id of gap.evidence_ids || []) {
        const evidence = evidenceMap.get(id);
        if (!evidence) continue;
        lines.push(`  - 证据：[${md(paperName(evidence.paper_id))} 第 ${evidence.page} 页] “${md(evidence.quote)}”`);
      }
      if (gap.negative_evidence_id) {
        const negative = (result.negative_evidence || []).find((item) => item.id === gap.negative_evidence_id);
        if (negative) {
          lines.push(`  - 批次级负证据：审阅 ${(negative.reviewed_paper_ids || []).length} 篇；范围：${md(negative.scope)}；未命中：${md(negative.no_hit_summary)}`);
          for (const id of negative.closest_counterexample_evidence_ids || []) {
            const evidence = evidenceMap.get(id);
            if (evidence) lines.push(`    - 最接近反例：[${md(paperName(evidence.paper_id))} 第 ${evidence.page} 页] “${md(evidence.quote)}”`);
          }
        }
      }
    }
    lines.push('');
    lines.push('## 数据统计', '');
    lines.push(`- 解析成功：${counts.parsed || 0} / ${counts.total || 0}`);
    lines.push(`- 解析失败：${counts.parse_failed || 0}`);
    lines.push(`- 抽取失败：${counts.extract_failed || 0}`);
    lines.push(`- 证据校验：提交 ${result.stats && result.stats.submitted || 0} 条，通过 ${result.stats && result.stats.verified || 0} 条`);
    return lines.join('\n');
  }

  async function copyResults() {
    if (!state.result) {
      toast('还没有可复制的结果', 'err');
      return;
    }
    const text = buildMarkdown();
    try {
      await navigator.clipboard.writeText(text);
      toast('结果已复制（Markdown，含证据与页码）', 'ok');
    } catch {
      const dialog = $('#copyDialog');
      const textarea = $('#copyText');
      textarea.value = text;
      if (typeof dialog.showModal === 'function') {
        dialog.showModal();
        textarea.focus();
        textarea.select();
      } else {
        toast('复制失败，请手动全选文本', 'err');
      }
    }
  }

  /* ---------------- 导航与初始化 ---------------- */

  async function restoreTask(taskId) {
    try {
      const data = await api(`/api/tasks/${encodeURIComponent(taskId)}`);
      setTask(data.task, data.papers);
      if (RUNNING.has(data.task.status)) {
        showView('progress');
        renderProgress();
        connectSse();
        startPolling();
        return true;
      }
      if (TERMINAL.has(data.task.status)) {
        await loadResultAndShow();
        return true;
      }
      showView('upload');
      renderUpload();
      return true;
    } catch (err) {
      clearTaskRef();
      if (err.status === 404) {
        toast('上次任务不存在或已被清理，请重新开始。');
      } else {
        toast(`恢复任务失败：${fmtError(err)}`, 'err');
      }
      return false;
    }
  }

  function bindEvents() {
    $('#provider').addEventListener('change', (event) => {
      const preset = PRESETS[event.target.value] || PRESETS.custom;
      if (preset.baseUrl) $('#baseUrl').value = preset.baseUrl;
      if (preset.model) $('#model').value = preset.model;
    });
    $('#btnTest').addEventListener('click', testConnection);
    $('#btnSaveConfig').addEventListener('click', saveConfig);
    $('#btnClearKey').addEventListener('click', clearKey);
    $('#btnGoUpload').addEventListener('click', () => {
      showView('upload');
      renderUpload();
    });

    $('#btnChoose').addEventListener('click', () => $('#fileInput').click());
    $('#fileInput').addEventListener('change', (event) => {
      addFiles(event.target.files);
      event.target.value = '';
    });
    const dropzone = $('#dropzone');
    ['dragenter', 'dragover'].forEach((name) => {
      dropzone.addEventListener(name, (event) => {
        event.preventDefault();
        dropzone.classList.add('drag');
      });
    });
    ['dragleave', 'drop'].forEach((name) => {
      dropzone.addEventListener(name, (event) => {
        event.preventDefault();
        dropzone.classList.remove('drag');
      });
    });
    dropzone.addEventListener('drop', (event) => addFiles(event.dataTransfer.files));

    $('#btnStart').addEventListener('click', startAnalysis);
    $('#btnClearTask').addEventListener('click', clearTask);
    $('#btnBackConfig').addEventListener('click', () => {
      showView('config');
      renderConfig();
    });
    $('#btnStop').addEventListener('click', stopAnalysis);

    $('#btnHeaderSettings').addEventListener('click', () => {
      if (state.task && RUNNING.has(state.task.status)) {
        toast('分析中不能修改配置', 'err');
        return;
      }
      showView('config');
      renderConfig();
    });
    $('#btnHeaderClear').addEventListener('click', clearTask);

    $$('.step').forEach((step) => {
      step.addEventListener('click', () => {
        const target = step.dataset.step;
        if (state.uploading) {
          toast('正在上传，请稍候', 'err');
          return;
        }
        if (state.task && RUNNING.has(state.task.status) && target !== 'progress') {
          toast('分析中，请先停止或等待完成', 'err');
          return;
        }
        if (target === 'progress' && !state.task) {
          toast('还没有开始分析', 'err');
          return;
        }
        if (target === 'results' && !state.result) {
          toast('还没有结果，先完成一次分析', 'err');
          return;
        }
        if (target === 'upload' && !(state.config && state.config.configured) && !state.task) {
          toast('先配置 API', 'err');
          showView('config');
          return;
        }
        if (target === 'config') renderConfig();
        if (target === 'upload') renderUpload();
        if (target === 'progress') renderProgress();
        if (target === 'results') renderResults();
        showView(target);
      });
    });

    $('#btnCopy').addEventListener('click', copyResults);
    $('#btnRestart').addEventListener('click', async () => {
      if (state.task && RUNNING.has(state.task.status)) {
        toast('分析进行中，请先停止分析', 'err');
        return;
      }
      if (!window.confirm('重新开始将清空当前任务的文件与结果，确定吗？')) return;
      try {
        if (state.task) await api(`/api/tasks/${encodeURIComponent(state.task.id)}`, { method: 'DELETE' });
      } catch (err) {
        toast(fmtError(err), 'err');
        return;
      }
      resetTaskState();
      showView('upload');
      renderUpload();
      toast('已重置，可重新选择文献');
    });

    $('#btnCloseDrawer').addEventListener('click', closeDrawer);
    $('#drawerBackdrop').addEventListener('click', closeDrawer);
    document.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') closeDrawer();
    });
    window.addEventListener('resize', () => {
      if (!isNarrow()) closeDrawer();
    });
  }

  async function init() {
    bindEvents();
    try {
      state.health = await api('/api/health');
      $('#footerBuild').textContent = `build ${state.health.build_id || '—'} · v${state.health.version || '—'}`;
      if (state.health.mock) {
        $('#mockBadge').hidden = false;
        $('#mockBadge').textContent = 'Mock 模式';
      }
    } catch (err) {
      $('#footerBuild').textContent = 'build — · 本地服务不可用';
      toast(`无法连接本地服务：${err.message}`, 'err');
    }
    try {
      const data = await api('/api/config');
      state.config = data.config;
    } catch (err) {
      state.config = null;
      toast(`读取配置失败：${err.message}`, 'err');
    }
    renderConfig();

    const url = new URL(window.location.href);
    let storedTask = '';
    try {
      storedTask = localStorage.getItem(TASK_STORAGE) || '';
    } catch {
      storedTask = '';
    }
    const taskId = url.searchParams.get('task') || storedTask;
    if (taskId) {
      const restored = await restoreTask(taskId);
      if (restored) return;
    }
    if (state.config && state.config.configured) {
      showView('upload');
      renderUpload();
    } else {
      showView('config');
    }
  }

  init();
})();
