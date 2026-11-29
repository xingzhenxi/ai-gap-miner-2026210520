'use strict';

/**
 * 安全工具：Host/Origin 校验、CSRF、Base URL（SSRF）校验、脱敏、CSP。
 * 不记录、不回显任何 Key。
 */

const dns = require('node:dns').promises;
const net = require('node:net');
const crypto = require('node:crypto');

const LOCAL_HOSTNAMES = new Set(['127.0.0.1', 'localhost', '::1']);
const BLOCKED_HOSTNAMES = new Set([
  'metadata.google.internal',
  'metadata',
  'instance-data',
  'metadata.azure.internal'
]);

function stripBrackets(host) {
  if (typeof host !== 'string') return '';
  return host.replace(/^\[/, '').replace(/\]$/, '').toLowerCase();
}

function normalizeHostname(host) {
  return stripBrackets(String(host || '').trim()).replace(/\.$/, '');
}

function isLoopbackIp(ip) {
  const h = normalizeHostname(ip);
  return h === '::1' || h === '127.0.0.1';
}

function isPrivateIPv4(ip) {
  const parts = String(ip).split('.').map(Number);
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
    return true;
  }
  const [a, b] = parts;
  if (a === 0) return true;
  if (a === 10) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  if (a === 127) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 0) return true;
  if (a === 192 && b === 168) return true;
  if (a === 192 && b === 0 && parts[2] === 2) return true;
  if (a === 198 && (b === 18 || b === 19)) return true;
  if (a === 198 && b === 51 && parts[2] === 100) return true;
  if (a === 203 && b === 0 && parts[2] === 113) return true;
  if (a >= 224) return true;
  return false;
}

function isPrivateIPv6(ip) {
  let h = normalizeHostname(ip);
  if (!h) return true;
  if (h === '::1') return true;
  if (h === '::') return true;
  if (h.startsWith('::ffff:')) {
    const v4 = h.slice('::ffff:'.length);
    if (net.isIPv4(v4)) return isPrivateIPv4(v4);
    return true;
  }
  const compressed = h.replace(/^0+/, '');
  if (compressed.startsWith('fc') || compressed.startsWith('fd')) return true;
  if (compressed.startsWith('fe8') || compressed.startsWith('fe9') ||
      compressed.startsWith('fea') || compressed.startsWith('feb')) return true;
  if (compressed.startsWith('ff')) return true;
  if (compressed.startsWith('2001:db8')) return true;
  if (compressed.startsWith('2001:10') || compressed.startsWith('2001:2')) return true;
  return false;
}

function isPrivateIp(ip) {
  const family = net.isIP(ip);
  if (family === 4) return isPrivateIPv4(ip);
  if (family === 6) return isPrivateIPv6(ip);
  return true;
}

function assertLocalOrPublic(ip, originalHost) {
  const local = LOCAL_HOSTNAMES.has(normalizeHostname(originalHost)) && isLoopbackIp(ip);
  if (local) return;
  if (isPrivateIp(ip)) {
    const err = new Error('Base URL 指向内网或保留地址，已拒绝（防 SSRF）。');
    err.code = 'E_CONFIG';
    throw err;
  }
}

/**
 * 校验用户填写的 Base URL。
 * - 远程必须 HTTPS；http 仅允许 127.0.0.1 / localhost / ::1；
 * - 拒绝内网、保留、元数据地址（含 DNS 解析结果）；
 * - 拒绝带账号密码、query、fragment 的 URL。
 * 返回规范化后的 base URL（去掉末尾斜杠）。
 */
async function assertSafeBaseUrl(raw, options = {}) {
  const input = String(raw || '').trim();
  if (!input) {
    const err = new Error('Base URL 不能为空。');
    err.code = 'E_CONFIG';
    throw err;
  }
  let url;
  try {
    url = new URL(input);
  } catch {
    const err = new Error('Base URL 格式不正确，应以 https:// 开头。');
    err.code = 'E_CONFIG';
    throw err;
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') {
    const err = new Error('Base URL 只支持 https://；本机 http://127.0.0.1 或 http://localhost 例外。');
    err.code = 'E_CONFIG';
    throw err;
  }
  if (url.username || url.password) {
    const err = new Error('Base URL 不能包含账号或密码。');
    err.code = 'E_CONFIG';
    throw err;
  }
  if (url.search || url.hash) {
    const err = new Error('Base URL 不能包含查询参数或锚点。');
    err.code = 'E_CONFIG';
    throw err;
  }
  const host = normalizeHostname(url.hostname);
  if (!host) {
    const err = new Error('Base URL 缺少主机名。');
    err.code = 'E_CONFIG';
    throw err;
  }
  const localHost = LOCAL_HOSTNAMES.has(host);
  if (url.protocol === 'http:' && !localHost) {
    const err = new Error('远程 Base URL 必须使用 HTTPS；仅 http://127.0.0.1 或 http://localhost 允许 http。');
    err.code = 'E_CONFIG';
    throw err;
  }
  if (BLOCKED_HOSTNAMES.has(host) || host.endsWith('.local') || host.endsWith('.internal') ||
      host.endsWith('.localhost')) {
    const err = new Error('Base URL 指向内网或元数据地址，已拒绝（防 SSRF）。');
    err.code = 'E_CONFIG';
    throw err;
  }

  if (net.isIP(host)) {
    assertLocalOrPublic(host, host);
  } else if (!options.skipDns) {
    let records;
    try {
      records = await dns.lookup(host, { all: true, verbatim: true });
    } catch {
      const err = new Error('无法解析 Base URL 的主机名，请检查网络或域名。');
      err.code = 'E_CONFIG';
      throw err;
    }
    if (!Array.isArray(records) || records.length === 0) {
      const err = new Error('Base URL 的主机名没有可用地址。');
      err.code = 'E_CONFIG';
      throw err;
    }
    for (const record of records) {
      assertLocalOrPublic(record.address, host);
    }
  }

  let normalized = url.toString();
  normalized = normalized.replace(/\/+$/, '');
  normalized = normalized.replace(/\/chat\/completions$/i, '');
  return normalized;
}

function checkHostHeader(hostHeader, port) {
  if (typeof hostHeader !== 'string' || !hostHeader.trim()) return false;
  const value = hostHeader.trim().toLowerCase();
  const expected = [`127.0.0.1:${port}`, `localhost:${port}`];
  return expected.includes(value);
}

function checkOrigin(origin, port) {
  if (origin == null || origin === '') return true;
  const value = String(origin).trim().toLowerCase();
  return value === `http://127.0.0.1:${port}` || value === `http://localhost:${port}`;
}

function timingSafeEqualStr(a, b) {
  const left = Buffer.from(String(a || ''), 'utf8');
  const right = Buffer.from(String(b || ''), 'utf8');
  if (left.length !== right.length || left.length === 0) return false;
  return crypto.timingSafeEqual(left, right);
}

function randomToken(bytes = 32) {
  return crypto.randomBytes(bytes).toString('hex');
}

const ACTIVE_SECRETS = new Set();
const MAX_ACTIVE_SECRETS = 20;

/**
 * 让当前配置的 API Key 自动参与所有 redactSecrets 调用。
 * 只保存在进程内存中，不落盘；保留最近 20 个，便于旧任务/旧错误也脱敏。
 */
function setActiveSecrets(secrets) {
  const list = Array.isArray(secrets) ? secrets : [secrets];
  for (const secret of list) {
    if (typeof secret !== 'string' || secret.length < 4) continue;
    ACTIVE_SECRETS.add(secret);
    while (ACTIVE_SECRETS.size > MAX_ACTIVE_SECRETS) {
      const first = ACTIVE_SECRETS.values().next().value;
      ACTIVE_SECRETS.delete(first);
    }
  }
}

function getActiveSecrets() {
  return Array.from(ACTIVE_SECRETS);
}

function redactSecrets(text, extraSecrets = []) {
  let value = typeof text === 'string' ? text : String(text == null ? '' : text);
  value = value.replace(/(Bearer\s+)[A-Za-z0-9._~+/\-=]+/gi, '$1[REDACTED]');
  value = value.replace(/\bsk-[A-Za-z0-9._\-]{6,}\b/g, '[REDACTED_KEY]');
  value = value.replace(/\b(api[_-]?key\s*[=:]\s*)[^\s,;}]+/gi, '$1[REDACTED]');
  const extras = Array.isArray(extraSecrets) ? extraSecrets : [extraSecrets];
  const secrets = new Set([...getActiveSecrets(), ...extras]);
  for (const secret of secrets) {
    if (typeof secret === 'string' && secret.length >= 4) {
      value = value.split(secret).join('[REDACTED]');
    }
  }
  return value;
}

/** 递归脱敏字符串字段，用于模型输出与 API 响应/落盘前的兜底。 */
function redactDeep(value, depth = 0) {
  if (depth > 20) return value;
  if (typeof value === 'string') return redactSecrets(value);
  if (Array.isArray(value)) return value.map((item) => redactDeep(item, depth + 1));
  if (value && typeof value === 'object') {
    const out = {};
    for (const [key, item] of Object.entries(value)) {
      out[key] = redactDeep(item, depth + 1);
    }
    return out;
  }
  return value;
}

function setSecurityHeaders(res, options = {}) {
  const isPdf = Boolean(options.isPdf);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
  res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  if (isPdf) {
    res.setHeader('X-Frame-Options', 'SAMEORIGIN');
    res.setHeader('Content-Security-Policy', "frame-ancestors 'self'");
  } else {
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; " +
      "font-src 'self'; connect-src 'self'; frame-src 'self'; object-src 'none'; " +
      "base-uri 'self'; form-action 'self'; frame-ancestors 'none'"
    );
  }
}

function escapeHtml(value) {
  return String(value == null ? '' : value).replace(/[&<>"']/g, (ch) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
  }[ch]));
}

module.exports = {
  assertSafeBaseUrl,
  checkHostHeader,
  checkOrigin,
  timingSafeEqualStr,
  randomToken,
  redactSecrets,
  redactDeep,
  setActiveSecrets,
  getActiveSecrets,
  setSecurityHeaders,
  escapeHtml,
  isPrivateIp,
  normalizeHostname,
  isLoopbackIp
};
