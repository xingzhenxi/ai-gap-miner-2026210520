'use strict';

/**
 * API 配置存储。
 * 文件位置：%APPDATA%/AI-Gap-Miner/config.json（不在项目目录）。
 * 对外只返回掩码，不返回 Key 明文；空值/掩码表示保留原 Key。
 */

const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { assertSafeBaseUrl, setActiveSecrets } = require('./security');

const PROVIDERS = new Set(['deepseek', 'qwen', 'kimi', 'custom']);
const DEFAULT_CONFIG = Object.freeze({
  provider: 'deepseek',
  baseUrl: 'https://api.deepseek.com/v1',
  model: 'deepseek-chat',
  apiKey: '',
  updated_at: null
});

function isMock() {
  return process.env.MOCK_LLM === '1';
}

function appDataRoot() {
  if (process.env.APPDATA) return process.env.APPDATA;
  if (process.platform === 'win32') {
    return path.join(os.homedir(), 'AppData', 'Roaming');
  }
  if (process.env.XDG_CONFIG_HOME) return process.env.XDG_CONFIG_HOME;
  return path.join(os.homedir(), '.config');
}

function configDir() {
  return path.join(appDataRoot(), 'AI-Gap-Miner');
}

function configPath() {
  return path.join(configDir(), 'config.json');
}

function ensureDir() {
  fs.mkdirSync(configDir(), { recursive: true });
}

function normalizeBaseUrl(input) {
  return String(input || '').trim().replace(/\/+$/, '').replace(/\/chat\/completions$/i, '');
}

function isValidProvider(provider) {
  return PROVIDERS.has(provider);
}

function readConfig() {
  try {
    const raw = fs.readFileSync(configPath(), 'utf8');
    const data = JSON.parse(raw);
    const cfg = {
      provider: isValidProvider(data.provider) ? data.provider : DEFAULT_CONFIG.provider,
      baseUrl: typeof data.baseUrl === 'string' ? data.baseUrl : DEFAULT_CONFIG.baseUrl,
      model: typeof data.model === 'string' ? data.model : DEFAULT_CONFIG.model,
      apiKey: typeof data.apiKey === 'string' ? data.apiKey : '',
      updated_at: typeof data.updated_at === 'string' ? data.updated_at : null
    };
    setActiveSecrets(cfg.apiKey);
    return cfg;
  } catch {
    return { ...DEFAULT_CONFIG };
  }
}

function maskKey(key) {
  if (!key) return '';
  if (key.length <= 8) return '****';
  return `${key.slice(0, 3)}****${key.slice(-4)}`;
}

function isMaskedValue(value) {
  return typeof value === 'string' && value.includes('****');
}

function writeConfig(config) {
  ensureDir();
  const target = configPath();
  const tmp = `${target}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(config, null, 2), { encoding: 'utf8', mode: 0o600 });
  fs.renameSync(tmp, target);
  try {
    fs.chmodSync(target, 0o600);
  } catch {
    /* Windows 下权限位不总是生效，忽略 */
  }
}

function publicConfig() {
  const cfg = readConfig();
  return {
    provider: cfg.provider,
    baseUrl: cfg.baseUrl,
    model: cfg.model,
    hasKey: Boolean(cfg.apiKey),
    apiKeyMasked: cfg.apiKey ? maskKey(cfg.apiKey) : '',
    updated_at: cfg.updated_at,
    mock: isMock(),
    configured: isMock() ? Boolean(cfg.baseUrl && cfg.model) : Boolean(cfg.baseUrl && cfg.model && cfg.apiKey),
    config_location: '%APPDATA%\\AI-Gap-Miner\\config.json'
  };
}

function isConfigured(cfg = readConfig()) {
  if (isMock()) return Boolean(cfg.baseUrl && cfg.model);
  return Boolean(cfg.baseUrl && cfg.model && cfg.apiKey);
}

/**
 * 保存配置。body.apiKey 为空、掩码或未提供时保留原 Key。
 */
async function saveConfig(body) {
  if (!body || typeof body !== 'object') {
    const err = new Error('配置内容为空。');
    err.code = 'E_CONFIG';
    throw err;
  }
  const current = readConfig();
  const provider = String(body.provider || current.provider || 'deepseek').trim();
  const model = String(body.model || '').trim();
  const baseUrl = normalizeBaseUrl(body.baseUrl || '');
  if (!isValidProvider(provider)) {
    const err = new Error('服务商不在支持列表中。');
    err.code = 'E_CONFIG';
    throw err;
  }
  if (!model) {
    const err = new Error('请填写模型名。');
    err.code = 'E_CONFIG';
    throw err;
  }
  if (!baseUrl) {
    const err = new Error('请填写 Base URL。');
    err.code = 'E_CONFIG';
    throw err;
  }
  const safeBaseUrl = await assertSafeBaseUrl(baseUrl, { skipDns: isMock() });

  const incomingKey = typeof body.apiKey === 'string' ? body.apiKey.trim() : '';
  let apiKey = current.apiKey;
  if (incomingKey && !isMaskedValue(incomingKey)) {
    apiKey = incomingKey;
  }
  if (!isMock() && !apiKey) {
    const err = new Error('请填写 API Key，或先保存过 Key。');
    err.code = 'E_CONFIG';
    throw err;
  }

  const next = {
    provider,
    baseUrl: safeBaseUrl,
    model,
    apiKey,
    updated_at: new Date().toISOString()
  };
  writeConfig(next);
  setActiveSecrets(next.apiKey);
  return publicConfig();
}

function clearKey() {
  const current = readConfig();
  writeConfig({ ...current, apiKey: '', updated_at: new Date().toISOString() });
  return publicConfig();
}

/**
 * 测试连接/发起请求时使用：body 中的值优先，Key 为空/掩码时使用已保存的 Key。
 * 该对象只在内存中使用，不写日志、不返回前端。
 */
async function mergeForRequest(body) {
  const current = readConfig();
  const provider = String(body.provider || current.provider || 'deepseek').trim();
  const model = String(body.model || current.model || '').trim();
  const baseUrl = normalizeBaseUrl(body.baseUrl || current.baseUrl || '');
  const incomingKey = typeof body.apiKey === 'string' ? body.apiKey.trim() : '';
  const apiKey = incomingKey && !isMaskedValue(incomingKey) ? incomingKey : current.apiKey;
  setActiveSecrets(apiKey);
  if (!isValidProvider(provider)) {
    const err = new Error('服务商不在支持列表中。');
    err.code = 'E_CONFIG';
    throw err;
  }
  if (!baseUrl || !model) {
    const err = new Error('Base URL 或模型名缺失。');
    err.code = 'E_CONFIG';
    throw err;
  }
  if (!isMock() && !apiKey) {
    const err = new Error('尚未配置 API Key。');
    err.code = 'E_CONFIG';
    throw err;
  }
  const safeBaseUrl = await assertSafeBaseUrl(baseUrl, { skipDns: isMock() });
  return { provider, baseUrl: safeBaseUrl, model, apiKey };
}

// 模块加载时预热脱敏集合，确保上传/启动早期日志也能覆盖已保存的 Key。
try {
  setActiveSecrets(readConfig().apiKey);
} catch {
  /* 忽略 */
}

module.exports = {
  isMock,
  configPath,
  configDir,
  readConfig,
  publicConfig,
  saveConfig,
  clearKey,
  mergeForRequest,
  isConfigured,
  maskKey,
  DEFAULT_CONFIG
};
