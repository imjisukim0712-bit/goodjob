/*
 * GoodJob 동기화 서버
 *
 * 사이트(GitHub Pages)에서 비밀번호로 로그인하면, 지원함·숨김·열어봄 표시, 프리셋, 내 태그,
 * 지금 보고 있는 필터, 화면 설정을 KV에 저장해 어느 기기에서든 같은 상태를 보게 한다. GitHub 토큰도 여기 보관해서
 * 어느 기기에서든 '지금 업데이트'(GitHub Actions 실행)를 할 수 있게 한다.
 *
 * POST /api/login            {password} → {token}
 * GET  /api/state            → {v, data, updatedAt}
 * POST /api/state/ops        {ops:[...]} → {v, data, updatedAt}
 * GET  /api/github-token     → {configured}
 * POST /api/github-token     {token}  (빈 문자열이면 삭제)
 * POST /api/update           → 수집 워크플로 실행
 * GET  /api/update/status?since=ISO → {run}
 * GET  /api/jobs             → 저장소의 최신 jobs.json (Pages 캐시를 거치지 않음)
 * GET  /api/jobinfo?ids=1,2  → 게임잡에서 내려간 공고의 제목·회사명 (지원 기록 이름 채우기용, 한 번에 20개)
 */

const MAP_KEYS = ['applied', 'hidden', 'opened'];
// 지원 기록 {공고 id: {d 지원일, s 상태, h [{s, d}] 진행 기록, m 메모, t 제목, c 회사}}: 공고마다 따로 저장해 기기끼리 덮어쓰지 않게
const RECORD_KEYS = ['apps'];
const LIST_KEYS = ['presets', 'custom'];
const OBJ_KEYS = ['view', 'prefs']; // 지금 보고 있는 필터·정렬·검색어 / 펼친 분류·한 번에 여는 개수
const MAX_STATE_BYTES = 2_000_000;
const MAX_FAILS = 10; // IP당 1시간에 허용하는 비밀번호 오류 횟수

const enc = new TextEncoder();

function json(body, status = 200, headers = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...headers },
  });
}

async function hmacHex(secret, msg) {
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign('HMAC', key, enc.encode(msg));
  return [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

function safeEqual(a, b) {
  a = String(a || '');
  b = String(b || '');
  let diff = a.length ^ b.length;
  for (let i = 0; i < Math.max(a.length, b.length); i++) diff |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  return diff === 0;
}

// 비밀번호나 SESSION_SECRET을 바꾸면 기존 로그인은 모두 풀린다
function sessionToken(env) {
  return hmacHex(env.SESSION_SECRET || 'unset', 'goodjob-session-v1:' + (env.APP_PASSWORD || ''));
}

function emptyState() {
  return { v: 0, updatedAt: null, data: { applied: {}, hidden: {}, opened: {}, apps: {}, presets: [], custom: [], view: null, prefs: {} } };
}

async function readState(env) {
  const s = await env.KV.get('state', 'json');
  if (!s) return emptyState();
  const base = emptyState();
  return { ...base, ...s, data: { ...base.data, ...(s.data || {}) } };
}

function cleanApp(v) {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return null;
  const str = (x, n) => String(x ?? '').slice(0, n);
  return {
    d: str(v.d, 10), s: str(v.s, 20), m: str(v.m, 2000), t: str(v.t, 200), c: str(v.c, 100),
    h: (Array.isArray(v.h) ? v.h : []).slice(-30).map((e) => ({ s: str(e && e.s, 20), d: str(e && e.d, 10) })),
  };
}

function applyOps(data, ops) {
  for (const o of ops) {
    if (!o || typeof o !== 'object') continue;
    if (RECORD_KEYS.includes(o.key)) {
      const m = (data[o.key] = data[o.key] || {});
      if (o.op === 'set' && o.id) { const v = cleanApp(o.value); if (v) m[String(o.id)] = v; }
      else if (o.op === 'del' && o.id) delete m[String(o.id)];
      else if (o.op === 'clear') data[o.key] = {};
    } else if (MAP_KEYS.includes(o.key)) {
      const m = data[o.key];
      if (o.op === 'set' && o.id) m[String(o.id)] = String(o.value ?? '1').slice(0, 40);
      else if (o.op === 'del' && o.id) delete m[String(o.id)];
      else if (o.op === 'clear') data[o.key] = {};
    } else if (LIST_KEYS.includes(o.key) && o.op === 'replace' && Array.isArray(o.value)) {
      data[o.key] = o.value.slice(0, 500);
    } else if (OBJ_KEYS.includes(o.key) && o.op === 'replace' && o.value && typeof o.value === 'object' && !Array.isArray(o.value)) {
      if (JSON.stringify(o.value).length < 20000) data[o.key] = o.value;
    }
  }
  return data;
}

function decodeEntities(s) {
  return s.replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
    .replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
}

// 마감된 공고도 게임잡 상세 페이지에 제목·회사명이 남아 있어 그걸 읽는다
async function jobInfo(id) {
  try {
    const r = await fetch(`https://www.gamejob.co.kr/Recruit/GI_Read/View?GI_No=${id}`, {
      headers: { 'User-Agent': 'Mozilla/5.0 (compatible; goodjob-sync)', 'Accept-Language': 'ko-KR,ko;q=0.9' },
    });
    if (!r.ok) return null;
    const html = await r.text();
    const pick = (k) => {
      const m = html.match(new RegExp('id="' + k + '" value="([^"]*)"'));
      return m ? decodeEntities(m[1]).trim() : '';
    };
    const t = pick('GI_Title'), c = pick('C_Name');
    return t || c ? { t: t.slice(0, 200), c: c.slice(0, 100) } : null;
  } catch {
    return null;
  }
}

// ───────────────────────── GitHub
async function gh(env, path, init = {}) {
  const token = await env.KV.get('gh_token');
  const headers = {
    Accept: 'application/vnd.github+json',
    'X-GitHub-Api-Version': '2022-11-28',
    'User-Agent': 'goodjob-sync',
    ...(init.headers || {}),
  };
  if (token) headers.Authorization = 'Bearer ' + token;
  return fetch(`https://api.github.com/repos/${env.GITHUB_REPO}${path}`, { ...init, headers });
}

// ───────────────────────── 라우팅
async function route(req, env, url) {
  const path = url.pathname.replace(/\/+$/, '');
  const ip = req.headers.get('CF-Connecting-IP') || 'unknown';

  if (path === '/api/login' && req.method === 'POST') {
    if (!env.APP_PASSWORD) return json({ error: 'server_not_configured' }, 500);
    const failKey = 'fail:' + ip;
    const fails = Number((await env.KV.get(failKey)) || 0);
    if (fails >= MAX_FAILS) return json({ error: 'too_many_attempts' }, 429);
    const body = await req.json().catch(() => ({}));
    if (!safeEqual(String(body.password || '').trim(), env.APP_PASSWORD)) {
      await env.KV.put(failKey, String(fails + 1), { expirationTtl: 3600 });
      await new Promise((r) => setTimeout(r, 400));
      return json({ error: 'wrong_password', left: MAX_FAILS - fails - 1 }, 401);
    }
    if (fails) await env.KV.delete(failKey);
    return json({ token: await sessionToken(env) });
  }

  // 이하 로그인 필요
  const auth = (req.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '');
  if (!auth || !env.APP_PASSWORD || !safeEqual(auth, await sessionToken(env))) return json({ error: 'unauthorized' }, 401);

  if (path === '/api/state' && req.method === 'GET') return json(await readState(env));

  if (path === '/api/state/ops' && req.method === 'POST') {
    const body = await req.json().catch(() => ({}));
    const ops = Array.isArray(body.ops) ? body.ops.slice(0, 2000) : [];
    const s = await readState(env);
    s.data = applyOps(s.data, ops);
    s.v += 1;
    s.updatedAt = new Date().toISOString();
    const text = JSON.stringify(s);
    if (text.length > MAX_STATE_BYTES) return json({ error: 'state_too_large' }, 413);
    await env.KV.put('state', text);
    return json(s);
  }

  if (path === '/api/github-token') {
    if (req.method === 'GET') return json({ configured: !!(await env.KV.get('gh_token')) });
    if (req.method === 'POST') {
      const body = await req.json().catch(() => ({}));
      const token = String(body.token || '').trim();
      if (!token) {
        await env.KV.delete('gh_token');
        return json({ configured: false });
      }
      // 저장 전에 권한 확인
      const r = await fetch(`https://api.github.com/repos/${env.GITHUB_REPO}/actions/workflows/${env.GITHUB_WORKFLOW}`, {
        headers: { Authorization: 'Bearer ' + token, Accept: 'application/vnd.github+json', 'User-Agent': 'goodjob-sync' },
      });
      if (!r.ok) return json({ error: 'token_check_failed', status: r.status }, 400);
      await env.KV.put('gh_token', token);
      return json({ configured: true });
    }
  }

  if (path === '/api/update' && req.method === 'POST') {
    if (!(await env.KV.get('gh_token'))) return json({ error: 'no_github_token' }, 409);
    const r = await gh(env, `/actions/workflows/${env.GITHUB_WORKFLOW}/dispatches`, {
      method: 'POST',
      body: JSON.stringify({ ref: env.GITHUB_BRANCH }),
      headers: { 'Content-Type': 'application/json' },
    });
    if (!r.ok) return json({ error: 'dispatch_failed', status: r.status, detail: (await r.text()).slice(0, 300) }, 502);
    let runId = null;
    try { runId = (await r.json()).workflow_run_id || null; } catch { /* 204 */ }
    return json({ ok: true, runId });
  }

  if (path === '/api/update/status' && req.method === 'GET') {
    const runId = url.searchParams.get('runId');
    if (runId) {
      const r = await gh(env, `/actions/runs/${encodeURIComponent(runId)}`);
      if (!r.ok) return json({ error: 'github_error', status: r.status }, 502);
      const x = await r.json();
      return json({ run: { id: x.id, status: x.status, conclusion: x.conclusion, html_url: x.html_url } });
    }
    const since = Date.parse(url.searchParams.get('since') || '') || 0;
    const r = await gh(env, `/actions/workflows/${env.GITHUB_WORKFLOW}/runs?event=workflow_dispatch&per_page=5`);
    if (!r.ok) return json({ error: 'github_error', status: r.status }, 502);
    const list = (await r.json()).workflow_runs || [];
    const x = list.find((w) => Date.parse(w.created_at) >= since - 60000);
    return json({ run: x ? { id: x.id, status: x.status, conclusion: x.conclusion, html_url: x.html_url } : null });
  }

  if (path === '/api/jobinfo' && req.method === 'GET') {
    const ids = (url.searchParams.get('ids') || '').split(',').filter((x) => /^\d{1,9}$/.test(x)).slice(0, 20);
    const info = {};
    await Promise.all(ids.map(async (id) => { const v = await jobInfo(id); if (v) info[id] = v; }));
    return json({ info });
  }

  if (path === '/api/jobs' && req.method === 'GET') {
    const r = await gh(env, `/contents/${env.DATA_PATH}?ref=${encodeURIComponent(env.GITHUB_BRANCH)}`, {
      headers: { Accept: 'application/vnd.github.raw+json' },
    });
    if (!r.ok) return json({ error: 'github_error', status: r.status }, 502);
    return new Response(r.body, { headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' } });
  }

  return json({ error: 'not_found' }, 404);
}

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    const origin = req.headers.get('Origin') || '';
    const allowed = String(env.ALLOWED_ORIGINS || '').split(',').map((s) => s.trim()).filter(Boolean);
    const cors = {
      'Access-Control-Allow-Origin': allowed.includes(origin) ? origin : allowed[0] || '*',
      'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, Authorization',
      'Access-Control-Max-Age': '86400',
      Vary: 'Origin',
    };
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
    let res;
    try {
      res = await route(req, env, url);
    } catch (e) {
      res = json({ error: 'server_error', message: String(e && e.message || e).slice(0, 200) }, 500);
    }
    const out = new Response(res.body, res);
    Object.entries(cors).forEach(([k, v]) => out.headers.set(k, v));
    return out;
  },
};
