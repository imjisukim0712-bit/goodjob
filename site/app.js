/* GoodJob — 게임잡 게임기획 공고 분류·필터·일괄 열기·엑셀 */
(function () {
  'use strict';

  var T = window.GJ_TAXONOMY;
  var X = window.GJ_XLSX;
  var CFG = window.GOODJOB_CONFIG || {};
  var GROUP_ORDER = ['genre', 'platform', 'role', 'etc', 'custom'];
  var LVL_HINT = {
    3: '엄격: 공고 제목·키워드에 그 단어가 있는 공고만.',
    2: '보통: 제목·키워드 + 본문(담당업무·자격요건) + 게임잡 장르를 하나만 고른 공고.',
    1: '넓게: 대표게임·회사 소개·여러 장르를 고른 공고까지 (회사 단위 정보라 덜 정확해요).',
  };
  var BUILTIN_PRESETS = [
    { name: '예시: 방치형·키우기·디펜스 (운빨존많겜 제안서)', builtin: true,
      state: { inc: ['idle', 'growth', 'defense'], exc: ['nonplan'], lvl: 2 } },
    { name: '예시: 캐주얼 전체 − 퍼즐', builtin: true,
      state: { inc: ['casual'], exc: ['puzzle', 'nonplan'], lvl: 2 } },
    { name: '예시: 제너럴리스트·AI 빌더', builtin: true,
      state: { inc: ['generalist'], exc: ['nonplan'], lvl: 2 } },
  ];
  var DEFAULT_STATE = {
    inc: [], exc: [], lvl: 2, q: '', career: '', edu: '', reg: '', regions: [], employs: [],
    hideExpired: true, hideApplied: false, showHidden: false, only: '', sort: 'reg', preset: '', grid: false, appStatus: '',
  };
  // 모아보기: 목록 위 버튼으로 켜고, 한 번에 하나만 켜진다
  var ONLY_VIEWS = {
    fav: { label: '즐겨찾기', on: '★', off: '☆', mark: function (id) { return favs[id]; },
      empty: '아직 즐겨찾기한 공고가 없어요. 공고 제목 왼쪽의 <b>☆</b>를 누르면 여기에 모여요.' },
    applied: { label: '지원 현황', on: '✓', off: '✓', mark: function (id) { return marks.apps[id]; },
      empty: '아직 지원 기록이 없어요. 공고 오른쪽 <b>✓ 지원</b>을 누르면 여기에 쌓여요.' },
  };
  // 지원 진행 상태 (지원 기록의 s, 진행 기록 h의 s)
  var APP_STATUS = [
    { id: 'applied', label: '지원 완료', short: '지원' },
    { id: 'doc', label: '서류 합격', short: '서류합격' },
    { id: 'test', label: '과제·테스트', short: '과제' },
    { id: 'interview', label: '면접', short: '면접' },
    { id: 'offer', label: '최종 합격', short: '최종합격' },
    { id: 'rejected', label: '불합격', short: '불합격' },
    { id: 'withdrawn', label: '지원 철회', short: '철회' },
  ];
  var APP_BY = {};
  APP_STATUS.forEach(function (x) { APP_BY[x.id] = x; });
  var APP_DONE = { offer: 1, rejected: 1, withdrawn: 1 }; // 끝난 지원 (나머지는 '진행 중')

  // ───────────────────────────────── 유틸
  function $(sel, el) { return (el || document).querySelector(sel); }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  var LS = {
    get: function (k, d) { try { var v = localStorage.getItem('gj.' + k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
    set: function (k, v) { try { localStorage.setItem('gj.' + k, JSON.stringify(v)); } catch (e) { /* 저장 공간 없음 */ } },
  };
  // 날짜는 항상 한국 시간 기준
  var KST_FMT = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit' });
  var KST_LONG = new Intl.DateTimeFormat('ko-KR', {
    timeZone: 'Asia/Seoul', month: 'long', day: 'numeric', weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  });
  function todayStr(d) { return KST_FMT.format(d || new Date()); }
  function daysBetween(a, b) { return Math.round((new Date(b + 'T00:00:00') - new Date(a + 'T00:00:00')) / 86400000); }
  function sleep(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
  function toast(msg, ms) {
    var el = $('#toast');
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(toast._t);
    toast._t = setTimeout(function () { el.classList.remove('show'); }, ms || 2600);
  }
  function fmtDateTime(iso) {
    var d = new Date(iso);
    return isNaN(d) ? iso || '' : KST_LONG.format(d);
  }
  function ago(iso) {
    var m = Math.round((Date.now() - new Date(iso)) / 60000);
    if (m < 1) return '방금';
    if (m < 60) return m + '분 전';
    var h = Math.round(m / 60);
    if (h < 48) return h + '시간 전';
    return Math.round(h / 24) + '일 전';
  }
  function repo() {
    if (CFG.repo) return CFG.repo;
    var h = location.hostname;
    if (/\.github\.io$/.test(h)) return h.split('.')[0] + '/' + (location.pathname.split('/')[1] || h);
    return '';
  }

  // ───────────────────────────────── 공고 필드 해석
  var SIDO = ['서울', '경기', '인천', '부산', '대구', '대전', '광주', '울산', '세종', '강원', '충북', '충남', '전북', '전남', '경북', '경남', '제주', '전국', '해외'];
  function careerMin(job) {
    var s = job.career || job.careerDetail || '';
    if (!s || /무관|신입/.test(s)) return 0;
    var m = s.match(/(\d+)\s*년/);
    return m ? Number(m[1]) : 1;
  }
  function eduLevel(job) {
    var s = job.edu || job.eduDetail || '';
    if (!s || /무관/.test(s)) return 0;
    if (/박사/.test(s)) return 5;
    if (/석사/.test(s)) return 4;
    if (/초대졸|2,?3년|전문대/.test(s)) return 2;
    if (/대졸|대학교|4년/.test(s)) return 3;
    if (/고/.test(s)) return 1;
    return 0;
  }
  function regionsOf(job) {
    var out = [];
    String(job.region || '').split(',').forEach(function (part) {
      var head = part.split('>')[0].trim();
      SIDO.forEach(function (s) { if (head.indexOf(s) === 0 && out.indexOf(s) < 0) out.push(s); });
    });
    return out.length ? out : ['기타'];
  }
  function employsOf(job) {
    var out = [];
    String(job.employ || '').split(',').forEach(function (p) { p = p.trim(); if (p && out.indexOf(p) < 0) out.push(p); });
    return out;
  }

  // ───────────────────────────────── 상태
  var data = { meta: {}, jobs: [] };
  var tax = null;
  var state = null;
  var selected = new Set();
  var openedEvidence = new Set();
  // applied: 예전 '지원함' 표시(날짜만). 지금은 apps(지원 기록)로 옮겨 쓴다
  var marks = { applied: LS.get('applied', {}), hidden: LS.get('hidden', {}), opened: LS.get('opened', {}), apps: LS.get('apps', {}) };
  var jobIndex = {}; // 공고 id → 공고
  var customTags = LS.get('custom', []);
  var presetsList = LS.get('presets', []);
  var expanded = new Set(LS.get('expanded', ['casual']));
  var batchSize = LS.get('batch', '0');
  // 즐겨찾기 {공고 id: 추가한 날}. 동기화 서버를 다시 배포하지 않아도 되도록 서버가 이미 받는 'prefs'에 함께 저장한다
  var favs = LS.get('fav', {});
  // 내 포트폴리오 [{ id, title, g: {장르 태그: 'd'|'n'}, r: {직무 태그: 'd'|'n'} }]. d 직접 다룸, n 비슷해 지원 가능. favs 와 같이 'prefs'에 저장
  var portfolios = LS.get('portfolios', []);
  var keepLinkView = !!location.hash; // 링크(#…)로 열었으면 첫 동기화 때 서버의 필터 대신 링크의 필터를 쓴다
  var since = '';
  var updating = false;

  function normState(s) {
    var o = {};
    Object.keys(DEFAULT_STATE).forEach(function (k) {
      var v = s && s[k] !== undefined ? s[k] : DEFAULT_STATE[k];
      o[k] = Array.isArray(DEFAULT_STATE[k]) ? (Array.isArray(v) ? v.slice() : []) : v;
    });
    o.lvl = [1, 2, 3].indexOf(Number(o.lvl)) >= 0 ? Number(o.lvl) : 2;
    if (s && s.onlyFav && !s.only) o.only = 'fav'; // 예전에 저장된 보기
    if (!ONLY_VIEWS[o.only]) o.only = '';
    o.grid = !!o.grid;
    if (o.grid) o.only = '';
    if (['', 'active'].indexOf(o.appStatus) < 0 && !APP_BY[o.appStatus]) o.appStatus = '';
    return o;
  }
  function stateFromHash() {
    var h = location.hash.replace(/^#/, '');
    if (!h) return null;
    var p = new URLSearchParams(h), s = {};
    var list = function (k) { var v = p.get(k); return v ? v.split(',').filter(Boolean) : []; };
    s.inc = list('inc'); s.exc = list('exc'); s.regions = list('rg'); s.employs = list('em');
    if (p.has('lvl')) s.lvl = Number(p.get('lvl'));
    ['q', 'career', 'edu', 'reg', 'sort'].forEach(function (k) { if (p.has(k)) s[k] = p.get(k); });
    if (p.has('hx')) s.hideExpired = p.get('hx') === '1';
    if (p.has('ha')) s.hideApplied = p.get('ha') === '1';
    if (p.has('sh')) s.showHidden = p.get('sh') === '1';
    if (p.has('only')) s.only = p.get('only');
    if (p.has('grid')) s.grid = p.get('grid') === '1';
    else if (p.get('fv') === '1') s.only = 'fav'; // 예전 링크
    return s;
  }
  function stateToHash(s) {
    var p = new URLSearchParams();
    if (s.inc.length) p.set('inc', s.inc.join(','));
    if (s.exc.length) p.set('exc', s.exc.join(','));
    if (s.lvl !== 2) p.set('lvl', s.lvl);
    if (s.q) p.set('q', s.q);
    if (s.career !== '') p.set('career', s.career);
    if (s.edu !== '') p.set('edu', s.edu);
    if (s.reg !== '') p.set('reg', s.reg);
    if (s.regions.length) p.set('rg', s.regions.join(','));
    if (s.employs.length) p.set('em', s.employs.join(','));
    if (!s.hideExpired) p.set('hx', '0');
    if (s.hideApplied) p.set('ha', '1');
    if (s.showHidden) p.set('sh', '1');
    if (s.only) p.set('only', s.only);
    if (s.sort !== 'reg') p.set('sort', s.sort);
    if (s.grid) p.set('grid', '1');
    return p.toString();
  }
  function syncHash() {
    var h = stateToHash(state);
    history.replaceState(null, '', location.pathname + location.search + (h ? '#' + h : ''));
  }
  function commit() {
    LS.set('state', state);
    syncHash();
    if (API && started) change({ op: 'replace', key: 'view', value: viewSnapshot() });
    render();
  }

  // ───────────────────────────────── 동기화 서버 (로그인 · 기록 동기화)
  // 지원함·숨김·열어봄 표시, 프리셋, 내 태그는 서버(Cloudflare Worker)에 저장해 어느 기기에서든 같게 보인다.
  // 바꿀 때마다 '작업(op)'을 큐에 넣고 모아서 보낸다. 서버에 못 보낸 작업은 이 브라우저에 남아 있다가 다시 보낸다.
  var API = (CFG.syncApi || '').replace(/\/+$/, '');
  var syncQueue = LS.get('syncQueue', []);
  var syncTimer = null, syncBusy = false, started = false;

  function session() { return LS.get('session', ''); }
  async function api(path, opt) {
    opt = opt || {};
    var res = await fetch(API + path, Object.assign({}, opt, {
      headers: Object.assign({ 'Content-Type': 'application/json', Authorization: 'Bearer ' + session() }, opt.headers || {}),
      cache: 'no-store',
    }));
    if (res.status === 401) { lockApp('다시 로그인해 주세요'); throw new Error('로그인이 필요해요'); }
    return res;
  }
  function setSync(kind) {
    var el = $('#sync');
    if (!el) return;
    var t = { ok: ['☁ 동기화됨', '모든 기기에 저장됐어요'], pending: ['☁ 저장 중…', '서버에 저장하는 중'],
      error: ['⚠ 동기화 대기', '서버에 연결하지 못했어요. 이 브라우저에 보관했다가 다시 보내요'], local: ['', ''] }[kind];
    el.textContent = t[0];
    el.title = t[1];
    el.className = 'sync ' + kind;
  }
  function cacheLocal() {
    LS.set('applied', marks.applied);
    LS.set('hidden', marks.hidden);
    LS.set('opened', marks.opened);
    LS.set('apps', marks.apps);
    LS.set('presets', presetsList);
    LS.set('custom', customTags);
    LS.set('state', state);
    LS.set('expanded', Array.from(expanded));
    LS.set('batch', batchSize);
    LS.set('fav', favs);
    LS.set('portfolios', portfolios);
  }
  function applyOpLocal(o) {
    if (marks[o.key]) {
      if (o.op === 'set') marks[o.key][o.id] = o.value;
      else if (o.op === 'del') delete marks[o.key][o.id];
      else if (o.op === 'clear') marks[o.key] = {};
    } else if (o.op === 'replace' && o.key === 'presets') presetsList = o.value;
    else if (o.op === 'replace' && o.key === 'custom') customTags = o.value;
    else if (o.op === 'replace' && o.key === 'view') state = normState(o.value);
    else if (o.op === 'replace' && o.key === 'prefs') {
      expanded = new Set(o.value.expanded || []);
      batchSize = String(o.value.batch || '0');
      favs = Object.assign({}, o.value.fav || {});
      portfolios = (o.value.portfolios || []).slice();
    }
  }
  /** 기록을 바꾸는 유일한 통로: 화면에 바로 반영하고 서버에 보낼 작업으로 쌓는다 */
  function change(ops) {
    ops = [].concat(ops);
    ops.forEach(applyOpLocal);
    cacheLocal();
    if (!API) return;
    ops.forEach(function (o) {
      if (o.op === 'replace') syncQueue = syncQueue.filter(function (q) { return !(q.op === 'replace' && q.key === o.key); });
      syncQueue.push(o);
    });
    LS.set('syncQueue', syncQueue);
    setSync('pending');
    clearTimeout(syncTimer);
    syncTimer = setTimeout(flushSync, 600);
  }
  function viewSnapshot() { return JSON.parse(JSON.stringify(state)); }
  function savePrefs() { change({ op: 'replace', key: 'prefs', value: { expanded: Array.from(expanded), batch: batchSize, fav: favs, portfolios: portfolios } }); }
  function setFav(id, on) {
    favs = Object.assign({}, favs);
    if (on) favs[id] = todayStr(); else delete favs[id];
    savePrefs();
  }
  function setMark(kind, id, on) { change(on ? { op: 'set', key: kind, id: id, value: todayStr() } : { op: 'del', key: kind, id: id }); }
  function savePresetsList(list) { change({ op: 'replace', key: 'presets', value: list }); }
  function saveCustomTags(list) { change({ op: 'replace', key: 'custom', value: list }); }

  function applyServerState(s) {
    var d = (s && s.data) || {};
    var beforeCustom = JSON.stringify(customTags);
    marks.applied = d.applied || {};
    marks.hidden = d.hidden || {};
    marks.opened = d.opened || {};
    marks.apps = d.apps || {};
    presetsList = d.presets || [];
    customTags = d.custom || [];
    if (d.view && !keepLinkView) state = normState(d.view);
    if (d.prefs && d.prefs.expanded) expanded = new Set(d.prefs.expanded);
    if (d.prefs && d.prefs.batch != null) batchSize = String(d.prefs.batch);
    if (d.prefs) favs = Object.assign({}, d.prefs.fav || {});
    if (d.prefs && d.prefs.portfolios) portfolios = d.prefs.portfolios.slice();
    syncQueue.forEach(applyOpLocal); // 아직 못 보낸 변경은 다시 얹는다
    if (keepLinkView) {
      keepLinkView = false;
      change({ op: 'replace', key: 'view', value: viewSnapshot() });
    }
    maintainApps();
    cacheLocal();
    if (tax) {
      if (JSON.stringify(customTags) !== beforeCustom) rebuildTaxonomy();
      syncHash();
      render();
    }
  }
  async function flushSync(keepalive) {
    if (!API || syncBusy || !syncQueue.length || !session()) return;
    syncBusy = true;
    var ops = syncQueue.slice();
    var ok = false;
    try {
      var r = await api('/api/state/ops', { method: 'POST', body: JSON.stringify({ ops: ops }), keepalive: !!keepalive });
      if (!r.ok) throw new Error('HTTP ' + r.status);
      syncQueue = syncQueue.slice(ops.length);
      LS.set('syncQueue', syncQueue);
      applyServerState(await r.json());
      ok = true;
      setSync(syncQueue.length ? 'pending' : 'ok');
    } catch (e) {
      setSync('error');
      clearTimeout(syncTimer);
      syncTimer = setTimeout(flushSync, 15000);
    } finally {
      syncBusy = false;
    }
    if (ok && syncQueue.length) flushSync();
  }
  async function pullSync() {
    if (!API || !session()) return;
    if (syncQueue.length) return flushSync();
    try {
      var r = await api('/api/state');
      if (!r.ok) throw new Error('HTTP ' + r.status);
      applyServerState(await r.json());
      setSync('ok');
    } catch (e) { setSync('error'); }
  }
  // 처음 로그인한 브라우저: 동기화 전에 이 브라우저에만 있던 기록을 서버로 합친다
  async function firstSync() {
    try {
      var r = await api('/api/state');
      if (!r.ok) throw new Error('HTTP ' + r.status);
      var srv = await r.json(), d = srv.data, ops = [];
      ['applied', 'hidden', 'opened', 'apps'].forEach(function (k) {
        var srvMap = d[k] || {};
        Object.keys(marks[k]).forEach(function (id) { if (!(id in srvMap)) ops.push({ op: 'set', key: k, id: id, value: marks[k][id] }); });
      });
      var names = d.presets.map(function (x) { return x.name; });
      var morePresets = presetsList.filter(function (x) { return names.indexOf(x.name) < 0; });
      if (morePresets.length) ops.push({ op: 'replace', key: 'presets', value: d.presets.concat(morePresets) });
      var ids = d.custom.map(function (x) { return x.id; });
      var moreCustom = customTags.filter(function (x) { return ids.indexOf(x.id) < 0; });
      if (moreCustom.length) ops.push({ op: 'replace', key: 'custom', value: d.custom.concat(moreCustom) });
      var srvPf = (d.prefs && d.prefs.portfolios) || [];
      var pfIds = srvPf.map(function (x) { return x.id; });
      var morePf = portfolios.filter(function (x) { return pfIds.indexOf(x.id) < 0; });
      syncQueue = syncQueue.concat(ops);
      LS.set('syncQueue', syncQueue);
      LS.set('synced', true);
      if (morePf.length) { applyServerState(srv); portfolios = srvPf.concat(morePf); savePrefs(); render(); return; }
      applyServerState(srv);
      if (syncQueue.length) flushSync(); else setSync('ok');
    } catch (e) { setSync('error'); }
  }

  // ───────────────────────────────── 잠금 화면
  function lockApp(msg) {
    LS.set('session', '');
    document.body.classList.add('locked');
    $('#lockErr').textContent = msg || '';
    $('#pin').value = '';
    setTimeout(function () { $('#pin').focus(); }, 30);
  }
  async function login(pw) {
    var btn = $('#lockBtn');
    btn.disabled = true;
    $('#lockErr').textContent = '';
    try {
      var r = await fetch(API + '/api/login', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ password: pw }),
      });
      var b = await r.json().catch(function () { return {}; });
      if (r.status === 429) throw new Error('비밀번호를 너무 많이 틀렸어요. 1시간 뒤에 다시 해 주세요.');
      if (!r.ok || !b.token) throw new Error('비밀번호가 틀렸어요' + (b.left != null ? ' (남은 횟수 ' + b.left + '번)' : ''));
      LS.set('session', b.token);
      document.body.classList.remove('locked');
      if (!started) startApp(); else firstSync();
    } catch (e) {
      $('#lockErr').textContent = e.message === 'Failed to fetch' ? '서버에 연결하지 못했어요. 잠시 뒤 다시 해 주세요.' : e.message;
      $('#pin').select();
    } finally {
      btn.disabled = false;
    }
  }
  function startApp() {
    started = true;
    document.body.classList.remove('locked');
    loadData(false);
    if (!API) { setSync('local'); return; }
    if (!LS.get('synced', false)) firstSync(); else { setSync(syncQueue.length ? 'pending' : 'ok'); pullSync(); }
  }

  // ───────────────────────────────── 분류
  function rebuildTaxonomy() {
    tax = T.build(customTags);
    data.jobs.forEach(function (j) { j._c = T.classify(j, tax); });
    // 사라진 태그 id 정리
    state.inc = state.inc.filter(function (id) { return tax.byId[id]; });
    state.exc = state.exc.filter(function (id) { return tax.byId[id]; });
  }
  function hit(job, id) {
    var r = job._c[id];
    return r && r.max >= state.lvl ? r : null;
  }

  // ───────────────────────────────── 필터
  function textMatch(job) {
    if (!state.q) return true;
    var hay = (job.title + ' ' + job.company + ' ' + (job.keywords || []).join(' ') + ' ' + (job.games || []).join(' ')).toLowerCase();
    return state.q.toLowerCase().split(/\s+/).filter(Boolean).every(function (w) { return hay.indexOf(w) >= 0; });
  }
  // 모아보기(즐겨찾기·지원함)에서는 분류·조건 필터를 건너뛰고 해당 공고를 전부 보여준다 (검색어만 적용)
  function onlyFilter(job) { return !!ONLY_VIEWS[state.only].mark(job.id) && textMatch(job); }
  function baseFilter(job) {
    if (!state.showHidden && marks.hidden[job.id]) return false;
    if (state.showHidden && !marks.hidden[job.id]) return false;
    if (state.hideApplied && marks.apps[job.id]) return false;
    if (state.hideExpired && job.deadlineDate && job.deadlineDate < todayStr()) return false;
    if (state.career !== '' && careerMin(job) > Number(state.career)) return false;
    if (state.edu !== '' && eduLevel(job) > Number(state.edu)) return false;
    if (state.reg !== '' && (!job.regDate || daysBetween(job.regDate, todayStr()) > Number(state.reg))) return false;
    if (state.regions.length && !regionsOf(job).some(function (r) { return state.regions.indexOf(r) >= 0; })) return false;
    if (state.employs.length && !employsOf(job).some(function (r) { return state.employs.indexOf(r) >= 0; })) return false;
    return textMatch(job);
  }
  function tagFilter(job) {
    for (var i = 0; i < state.exc.length; i++) if (hit(job, state.exc[i])) return false;
    var byGroup = {};
    state.inc.forEach(function (id) { var g = tax.byId[id].group; (byGroup[g] = byGroup[g] || []).push(id); });
    return Object.keys(byGroup).every(function (g) {
      return byGroup[g].some(function (id) { return hit(job, id); });
    });
  }
  function matchScore(job) {
    var s = 0;
    state.inc.forEach(function (id) { var r = hit(job, id); if (r) s += r.score; });
    return s;
  }
  function sortJobs(list) {
    var key = state.sort;
    var cmp = {
      reg: function (a, b) { return (b.regDate || '').localeCompare(a.regDate || '') || Number(b.id) - Number(a.id); },
      deadline: function (a, b) { return (a.deadlineDate || '9999').localeCompare(b.deadlineDate || '9999') || cmp.reg(a, b); },
      match: function (a, b) { return matchScore(b) - matchScore(a) || cmp.reg(a, b); },
      company: function (a, b) { return a.company.localeCompare(b.company, 'ko') || cmp.reg(a, b); },
    };
    return list.sort(cmp[key] || cmp.reg);
  }
  function compute() {
    if (state.only) {
      var picked = data.jobs.filter(onlyFilter);
      return { base: picked, res: sortJobs(picked.slice()) };
    }
    var base = data.jobs.filter(baseFilter);
    var res = sortJobs(base.filter(tagFilter));
    return { base: base, res: res };
  }

  // ───────────────────────────────── 렌더링: 분류 트리
  function renderTree(base) {
    var counts = {};
    tax.tags.forEach(function (t) { counts[t.id] = 0; });
    base.forEach(function (j) { tax.tags.forEach(function (t) { if (hit(j, t.id)) counts[t.id]++; }); });
    var incSet = new Set(state.inc), excSet = new Set(state.exc);

    function row(t, isChild, impliedByParent) {
      var hasKids = t.children.length > 0;
      var open = expanded.has(t.id) || t.children.some(function (c) { return incSet.has(c.id) || excSet.has(c.id); });
      var cls = incSet.has(t.id) ? 'inc' : excSet.has(t.id) ? 'exc' : impliedByParent ? 'implied' : '';
      var h = '<div class="tag-row' + (isChild ? ' child' : '') + '">' +
        '<button type="button" class="tw' + (hasKids ? '' : ' leaf') + '" data-toggle="' + t.id + '" aria-label="하위 분류 펼치기">' + (open ? '▾' : '▸') + '</button>' +
        '<button type="button" class="tag ' + cls + (counts[t.id] ? '' : ' zero') + '" data-inc="' + t.id + '" aria-pressed="' + incSet.has(t.id) + '">' +
        '<span class="label">' + esc(t.label) + '</span><span class="n">' + counts[t.id] + '</span></button>' +
        '<button type="button" class="x' + (excSet.has(t.id) ? ' on' : '') + '" data-exc="' + t.id + '" title="' + esc(t.label) + ' 제외" aria-pressed="' + excSet.has(t.id) + '">−</button>' +
        (t.custom ? '<button type="button" class="link custom-del" data-delcustom="' + t.id + '" title="태그 삭제">삭제</button>' : '') +
        '</div>';
      if (hasKids) {
        h += '<div class="children' + (open ? '' : ' collapsed') + '">';
        t.children.forEach(function (c) { h += row(c, true, impliedByParent || incSet.has(t.id)); });
        h += '</div>';
      }
      return h;
    }

    var html = '';
    T.GROUPS.forEach(function (g) {
      var roots = tax.tags.filter(function (t) { return t.group === g.id && !t.parent; });
      if (!roots.length) return;
      html += '<div class="tag-group"><h3>' + esc(g.label) + '</h3>';
      roots.forEach(function (t) { html += row(t, false, false); });
      html += '</div>';
    });
    $('#tagTree').innerHTML = html;
  }

  // ───────────────────────────────── 렌더링: 칩(지역·고용형태)
  function renderChips(el, values, key, countFn) {
    var html = values.map(function (v) {
      var on = state[key].indexOf(v) >= 0;
      return '<button type="button" class="chip-btn' + (on ? ' on' : '') + '" data-chip="' + key + '" data-v="' + esc(v) + '">' +
        esc(v) + '<span class="n">' + countFn(v) + '</span></button>';
    }).join('');
    el.innerHTML = html;
  }

  // ───────────────────────────────── 렌더링: 요약
  function renderSummary() {
    var parts = [];
    if (state.only === 'applied') {
      $('#summary').innerHTML = '<span class="pill only-applied">✓ 지원 현황<button type="button" data-unonly aria-label="닫기">×</button></span> ' +
        '<span class="op">지원일과 진행 상태를 기록해요. 상태 배지나 <b>✎ 기록</b>을 눌러 서류·과제·면접·합불을 남기세요. 게임잡에서 내려간 공고도 기록은 남아요.</span>';
      return;
    }
    if (state.only) {
      var v = ONLY_VIEWS[state.only];
      var ids = new Set(data.jobs.map(function (j) { return j.id; }));
      var gone = Object.keys(state.only === 'fav' ? favs : marks.applied).filter(function (id) { return !ids.has(id); }).length;
      $('#summary').innerHTML = '<span class="pill only-' + state.only + '">' + v.on + ' ' + v.label + '만 보는 중' +
        '<button type="button" data-unonly aria-label="해제">×</button></span> ' +
        '<span class="op">분류·지원 조건은 잠시 꺼져요 (검색어만 적용). 마감·숨긴 공고도 함께 보여요.' +
        (gone ? ' 게임잡에서 내려가 목록에 없는 공고 ' + gone + '건은 보이지 않아요.' : '') + '</span>';
      return;
    }
    if (state.inc.length) {
      parts.push('<span class="op">포함</span>');
      state.inc.forEach(function (id) {
        parts.push('<span class="pill inc">' + esc(tax.byId[id].label) + '<button type="button" data-unset="inc:' + id + '" aria-label="해제">×</button></span>');
      });
    }
    if (state.exc.length) {
      parts.push('<span class="op">제외</span>');
      state.exc.forEach(function (id) {
        parts.push('<span class="pill exc">' + esc(tax.byId[id].label) + '<button type="button" data-unset="exc:' + id + '" aria-label="해제">×</button></span>');
      });
    }
    if (!parts.length) parts.push('<span class="op">분류를 고르지 않아 게임기획 공고 전체를 보여줘요. 왼쪽 분류에서 포함·제외할 장르를 골라 보세요.</span>');
    else parts.push('<span class="pill neutral">매칭: ' + { 3: '엄격', 2: '보통', 1: '넓게' }[state.lvl] + '</span>');
    $('#summary').innerHTML = parts.join(' ');
  }

  // ───────────────────────────────── 렌더링: 목록
  function chipsFor(job) {
    var out = [];
    tax.tags.forEach(function (t) {
      var r = hit(job, t.id);
      if (!r) return;
      // 하위 태그가 붙어 있으면 상위 태그는 생략 (예: '방치형'이 있으면 '캐주얼' 생략)
      if (t.children.some(function (c) { return hit(job, c.id); })) return;
      out.push({ t: t, r: r });
    });
    out.sort(function (a, b) { return GROUP_ORDER.indexOf(a.t.group) - GROUP_ORDER.indexOf(b.t.group); });
    return out;
  }
  function evidenceText(r) {
    var seen = {};
    return r.ev.filter(function (e) { var k = e.label + e.text; if (seen[k]) return false; seen[k] = 1; return true; })
      .map(function (e) { return e.label + ': ' + e.text; }).join('\n');
  }
  function ddayHtml(job) {
    if (!job.deadlineDate) return '<span class="dday none">' + esc(job.deadline || '-') + '</span>';
    var d = daysBetween(todayStr(), job.deadlineDate);
    if (d < 0) return '<span class="dday none">마감</span>';
    if (d === 0) return '<span class="dday soon">오늘 마감</span>';
    return '<span class="dday' + (d <= 3 ? ' soon' : '') + '">D-' + d + '</span><div class="meta">' + job.deadlineDate.slice(5).replace('-', '/') + '</div>';
  }
  // 게임기획이 아닌 직종에서 '제너럴리스트·AI 빌더'로 골라 온 공고
  function isOtherDuty(job) { return job.duties && job.duties.length && job.duties.indexOf('게임기획') < 0; }
  function isNew(job) {
    var up = (data.meta.updatedAt || '').slice(0, 10);
    return job.firstSeen && job.firstSeen === up && job.firstSeen > since;
  }

  function renderList(res) {
    if (!data.jobs.length) {
      $('#list').innerHTML = '<div class="empty">아직 수집된 공고가 없어요. 오른쪽 위 <b>지금 업데이트</b>를 눌러 주세요.</div>';
      return;
    }
    $('#list').classList.toggle('only-view', !!state.only);
    if (!res.length && state.only) {
      var v = ONLY_VIEWS[state.only];
      $('#list').innerHTML = '<div class="empty">' + (state.q ? '검색어에 맞는 ' + v.label + '가 없어요.' : v.empty) + '</div>';
      return;
    }
    if (!res.length) {
      $('#list').innerHTML = '<div class="empty">조건에 맞는 공고가 없어요. 매칭 범위를 <b>넓게</b>로 바꾸거나 조건을 줄여 보세요.</div>';
      return;
    }
    var allSel = res.every(function (j) { return selected.has(j.id); });
    var html = '<div class="thead"><input type="checkbox" id="selAll" aria-label="전체 선택"' + (allSel ? ' checked' : '') + '>' +
      '<div>공고</div><div>경력</div><div>학력</div><div>지역</div><div>마감</div><div></div></div>';
    res.forEach(function (j) {
      var chips = chipsFor(j).map(function (c) {
        return '<button type="button" class="tchip ' + c.t.group + (c.r.max < 2 ? ' weak' : '') + '" data-ev="' + j.id + '" title="' +
          esc(c.t.label + ' 근거\n' + evidenceText(c.r)) + '">' + esc(c.t.label) + '</button>';
      }).join('');
      var cls = ['job'];
      if (selected.has(j.id)) cls.push('selected');
      if (marks.apps[j.id]) cls.push('applied');
      if (marks.hidden[j.id]) cls.push('is-hidden');
      if (marks.opened[j.id]) cls.push('opened');
      html += '<div class="' + cls.join(' ') + '" data-id="' + j.id + '">' +
        '<input type="checkbox" data-sel="' + j.id + '" aria-label="선택"' + (selected.has(j.id) ? ' checked' : '') + '>' +
        '<div><button type="button" class="star' + (favs[j.id] ? ' on' : '') + '" data-fav="' + j.id + '" aria-pressed="' + !!favs[j.id] + '" title="' +
        (favs[j.id] ? '즐겨찾기 해제 (' + esc(favs[j.id]) + ' 추가)' : '즐겨찾기') + '">' + (favs[j.id] ? '★' : '☆') + '</button>' +
        '<a class="title" href="' + esc(j.url) + '" target="_blank" rel="noopener" data-open="' + j.id + '">' + esc(j.title) + '</a>' +
        (isNew(j) ? '<span class="badge new">NEW</span>' : '') +
        (marks.apps[j.id] ? appBadge(j.id, marks.apps[j.id]) : '') +
        (marks.opened[j.id] && !marks.apps[j.id] ? '<span class="badge opened">열어봄</span>' : '') +
        '<div class="meta">' + esc(j.company) + ' · ' + esc((j.devices || []).filter(function (d) { return d !== '관련없음'; }).join(', ') || '-') +
        (isOtherDuty(j) ? ' · <span class="duty">' + esc(j.duties.join(', ')) + '</span>' : '') +
        (j.regDate ? ' · ' + esc(j.regDate.slice(5).replace('-', '/')) + ' 등록' : '') + ' · ' + esc(j.employ || '') + '</div>' +
        '<div class="tags">' + chips + '</div></div>' +
        '<div class="c"><span class="cell-label">경력</span>' + esc(j.career) + '</div>' +
        '<div class="c"><span class="cell-label">학력</span>' + esc(j.edu) + '</div>' +
        '<div class="c"><span class="cell-label">지역</span>' + esc(j.region) + '</div>' +
        '<div class="c"><span class="cell-label">마감</span><div>' + ddayHtml(j) + '</div></div>' +
        '<div class="c acts">' +
        (marks.apps[j.id] ? '<button type="button" class="act on" data-app="' + j.id + '" title="지원일·진행 상태·메모 보기, 고치기">✎ 기록</button>'
          : '<button type="button" class="act" data-applied="' + j.id + '" title="오늘 날짜로 지원 기록">✓ 지원</button>') +
        '<button type="button" class="act" data-hide="' + j.id + '" title="' + (marks.hidden[j.id] ? '숨김 해제' : '이 공고 숨기기') + '">' + (marks.hidden[j.id] ? '복원' : '숨김') + '</button>' +
        '</div>';
      if (openedEvidence.has(j.id)) {
        html += '<div class="evidence">' + chipsFor(j).map(function (c) {
          return '<div><b>' + esc(c.t.label) + '</b> — ' + esc(evidenceText(c.r)).replace(/\n/g, ' / ') + '</div>';
        }).join('') + (j.keywords && j.keywords.length ? '<div><b>게임잡 키워드</b> — ' + esc(j.keywords.join(', ')) + '</div>' : '') +
          (j.games && j.games.length ? '<div><b>대표게임</b> — ' + esc(j.games.join(', ')) + '</div>' : '') +
          '<div><b>게임잡 장르</b> — ' + esc((j.genres || []).join(', ') || '-') + '</div></div>';
      }
      html += '</div>';
    });
    $('#list').innerHTML = html;
  }


  // ───────────────────────────────── 지원 기록 · 지원 현황
  function md(d) { return d ? String(d).slice(5).replace('-', '/') : ''; }
  function gjUrl(id) { return 'https://www.gamejob.co.kr/Recruit/GI_Read/View?GI_No=' + encodeURIComponent(id); }
  function appStatusOf(a) { return APP_BY[a.s] || APP_BY.applied; }
  function appStatusDate(a) { var h = a.h || []; return h.length ? h[h.length - 1].d : a.d; }
  function appBadge(id, a) {
    var st = appStatusOf(a);
    var tip = '지원 ' + a.d + ' · ' + st.label + ' ' + appStatusDate(a) + (a.m ? '\n' + a.m : '') + '\n눌러서 기록 보기·고치기';
    return '<button type="button" class="badge app st-' + st.id + '" data-app="' + esc(id) + '" title="' + esc(tip) + '">' +
      esc(st.label) + ' ' + esc(md(appStatusDate(a))) + '</button>';
  }
  function newApp(id) {
    var j = jobIndex[id] || {}, d = todayStr();
    return { d: d, s: 'applied', h: [{ s: 'applied', d: d }], m: '', t: j.title || '', c: j.company || '' };
  }
  function markAppliedNow(ids) {
    var ops = ids.filter(function (id) { return !marks.apps[id]; })
      .map(function (id) { return { op: 'set', key: 'apps', id: id, value: newApp(id) }; });
    if (ops.length) change(ops);
    return ops.length;
  }
  // 예전 '지원함' 표시(날짜만)를 지원 기록으로 옮기고, 제목·회사 사본이 빠진 기록을 채운다 (공고가 내려가도 이름이 남게)
  function maintainApps() {
    var ops = [];
    Object.keys(marks.applied || {}).forEach(function (id) {
      if (!marks.apps[id]) {
        var a = newApp(id), d = String(marks.applied[id] || '').slice(0, 10);
        if (/^\d{4}-\d{2}-\d{2}$/.test(d)) { a.d = d; a.h = [{ s: 'applied', d: d }]; }
        ops.push({ op: 'set', key: 'apps', id: id, value: a });
      }
      ops.push({ op: 'del', key: 'applied', id: id });
    });
    Object.keys(marks.apps).forEach(function (id) {
      var a = marks.apps[id], j = jobIndex[id];
      if (j && (!a.t || !a.c)) ops.push({ op: 'set', key: 'apps', id: id, value: Object.assign({}, a, { t: a.t || j.title, c: a.c || j.company }) });
    });
    if (ops.length) change(ops);
    if (data.jobs.length) fillGoneInfo();
  }
  // 게임잡에서 내려가 목록에 없는 공고는 서버가 게임잡 페이지에서 제목·회사명을 읽어 와 기록에 채운다
  var infoTried = new Set();
  async function fillGoneInfo() {
    if (!API || !session()) return;
    var ids = Object.keys(marks.apps).filter(function (id) {
      return !jobIndex[id] && !marks.apps[id].t && !infoTried.has(id) && /^\d+$/.test(id);
    }).slice(0, 20);
    if (!ids.length) return;
    ids.forEach(function (id) { infoTried.add(id); });
    try {
      var r = await api('/api/jobinfo?ids=' + ids.join(','));
      if (!r.ok) return;
      var info = (await r.json()).info || {};
      var ops = Object.keys(info).filter(function (id) { return marks.apps[id]; }).map(function (id) {
        var a = marks.apps[id];
        return { op: 'set', key: 'apps', id: id, value: Object.assign({}, a, { t: a.t || info[id].t, c: a.c || info[id].c }) };
      });
      if (ops.length) { change(ops); render(); }
    } catch (e) { /* 다음에 다시 */ }
  }
  function appsList() {
    var words = (state.q || '').toLowerCase().split(/\s+/).filter(Boolean);
    return Object.keys(marks.apps).map(function (id) {
      var a = marks.apps[id], j = jobIndex[id];
      return { id: id, a: a, j: j, title: (j && j.title) || a.t || ('공고 #' + id), company: (j && j.company) || a.c || '', url: (j && j.url) || gjUrl(id) };
    }).filter(function (x) {
      var hay = (x.title + ' ' + x.company + ' ' + (x.a.m || '')).toLowerCase();
      return words.every(function (w) { return hay.indexOf(w) >= 0; });
    });
  }
  function appInFilter(a) {
    if (!state.appStatus) return true;
    if (state.appStatus === 'active') return !APP_DONE[a.s];
    return a.s === state.appStatus;
  }
  function sortedApps(list) {
    return list.filter(function (x) { return appInFilter(x.a); }).sort(function (p, q) {
      return (q.a.d || '').localeCompare(p.a.d || '') || appStatusDate(q.a).localeCompare(appStatusDate(p.a));
    });
  }
  function appCounts(all) {
    var c = { '': all.length, active: 0 };
    all.forEach(function (x) { c[x.a.s] = (c[x.a.s] || 0) + 1; if (!APP_DONE[x.a.s]) c.active++; });
    return c;
  }
  function renderApps() {
    var all = appsList(), counts = appCounts(all), rows = sortedApps(all);
    var h = '<div class="app-filter">';
    [['', '전체'], ['active', '진행 중']].concat(APP_STATUS.map(function (x) { return [x.id, x.label]; })).forEach(function (p) {
      h += '<button type="button" class="st-filter' + (p[0] && p[0] !== 'active' ? ' st-' + p[0] : ' plain') + (state.appStatus === p[0] ? ' on' : '') +
        '" data-app-filter="' + p[0] + '" aria-pressed="' + (state.appStatus === p[0]) + '">' + esc(p[1]) + ' <span class="n">' + (counts[p[0]] || 0) + '</span></button>';
    });
    h += '</div>';
    if (!rows.length) {
      var msg = !Object.keys(marks.apps).length ? ONLY_VIEWS.applied.empty + ' 지원일과 서류·과제·면접·합불 결과를 기록할 수 있어요.'
        : state.q ? '검색어에 맞는 지원 기록이 없어요.' : '이 상태의 지원 기록이 없어요.';
      $('#list').innerHTML = '<div class="apps-view">' + h + '<div class="empty">' + msg + '</div></div>';
      return;
    }
    h += '<div class="app-head"><div>상태</div><div>공고</div><div>지원일</div><div>진행 기록</div><div></div></div>';
    rows.forEach(function (x) {
      var a = x.a, st = appStatusOf(a);
      var dplus = a.d ? daysBetween(a.d, todayStr()) : null;
      h += '<div class="app-row' + (APP_DONE[a.s] ? ' done' : '') + '">' +
        '<div><button type="button" class="badge app st-' + st.id + '" data-app="' + esc(x.id) + '" title="눌러서 기록 고치기">' + esc(st.label) + '</button></div>' +
        '<div class="app-main"><a class="title" href="' + esc(x.url) + '" target="_blank" rel="noopener">' + esc(x.title) + '</a>' +
        '<div class="meta">' + esc(x.company) + (x.j ? (x.j.deadlineDate ? ' · 마감 ' + esc(md(x.j.deadlineDate)) : '') : ' · <span class="gone">게임잡에서 내려감</span>') + '</div>' +
        (a.m ? '<div class="memo">' + esc(a.m) + '</div>' : '') + '</div>' +
        '<div class="c"><span class="cell-label">지원일</span>' + esc(md(a.d)) + (dplus != null && dplus >= 0 ? ' <span class="muted">D+' + dplus + '</span>' : '') + '</div>' +
        '<div class="c hist-line"><span class="cell-label">진행</span><span>' + (a.h || []).map(function (e) {
          return '<span class="hstep st-' + esc(e.s) + '">' + esc((APP_BY[e.s] || APP_BY.applied).short) + ' ' + esc(md(e.d)) + '</span>';
        }).join('<span class="arr">›</span>') + '</span></div>' +
        '<div class="c acts"><button type="button" class="act" data-app="' + esc(x.id) + '">✎ 기록</button></div></div>';
    });
    $('#list').classList.remove('only-view');
    $('#list').innerHTML = '<div class="apps-view">' + h + '</div>';
  }

  // 지원 기록 대화상자
  var appEditing = null; // { id, a, isNew }
  function openAppDialog(id) {
    var cur = marks.apps[id];
    var a = cur ? JSON.parse(JSON.stringify(cur)) : newApp(id);
    if (!a.h || !a.h.length) a.h = [{ s: 'applied', d: a.d }];
    appEditing = { id: id, a: a, isNew: !cur };
    var j = jobIndex[id];
    $('#appTitle').textContent = (j && j.title) || a.t || ('공고 #' + id);
    $('#appTitle').href = (j && j.url) || gjUrl(id);
    $('#appCompany').textContent = ((j && j.company) || a.c || '') + (j ? '' : ' · 게임잡에서 내려간 공고');
    $('#appDate').value = a.d;
    $('#appStatusDate').value = todayStr();
    $('#appMemo').value = a.m || '';
    $('#btnAppDelete').classList.toggle('hidden', appEditing.isNew);
    renderAppDialog();
    $('#dlgApp').showModal();
  }
  function renderAppDialog() {
    var a = appEditing.a;
    $('#appStatus').innerHTML = APP_STATUS.map(function (x) {
      return '<button type="button" class="st-chip st-' + x.id + (a.s === x.id ? ' on' : '') + '" data-st="' + x.id + '" aria-pressed="' + (a.s === x.id) + '">' +
        (a.s === x.id ? '● ' : '') + esc(x.label) + '</button>';
    }).join('');
    $('#appHistory').innerHTML = a.h.map(function (e, i) {
      return '<li><span class="badge st-' + esc(e.s) + '">' + esc((APP_BY[e.s] || APP_BY.applied).label) + '</span> ' + esc(e.d) +
        (i > 0 ? ' <button type="button" class="link" data-hist-del="' + i + '">지우기</button>' : '') + '</li>';
    }).join('');
  }
  // 진행 기록은 날짜순(같은 날은 누른 순서), 현재 상태는 가장 최근 단계
  function normHistory(a) {
    a.h = a.h.map(function (e, i) { return { e: e, i: i }; })
      .sort(function (x, y) { return (x.e.d || '').localeCompare(y.e.d || '') || x.i - y.i; })
      .map(function (x) { return x.e; });
    a.s = a.h.length ? a.h[a.h.length - 1].s : 'applied';
  }
  function setAppStatus(sid) {
    var a = appEditing.a;
    if (a.s === sid) return;
    var d = $('#appStatusDate').value || todayStr();
    if (sid === 'applied') a.h = [{ s: 'applied', d: a.d }]; // 처음 상태로 되돌리기
    else a.h.push({ s: sid, d: d });
    normHistory(a);
    renderAppDialog();
  }
  function saveAppDialog() {
    var a = appEditing.a, d = $('#appDate').value || todayStr();
    a.d = d;
    if (a.h[0] && a.h[0].s === 'applied') a.h[0].d = d;
    a.m = $('#appMemo').value.trim().slice(0, 2000);
    normHistory(a);
    var j = jobIndex[appEditing.id];
    if (j) { a.t = j.title; a.c = j.company; }
    change({ op: 'set', key: 'apps', id: appEditing.id, value: a });
    render();
    toast('지원 기록을 저장했어요: ' + appStatusOf(a).label);
  }

  function downloadXlsx(bytes, filename) {
    var blob = new Blob([bytes], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  }
  function exportApps() {
    var rows = sortedApps(appsList());
    if (!rows.length) { toast('내보낼 지원 기록이 없어요'); return; }
    var columns = [
      { header: '회사명', width: 22 }, { header: '공고제목', width: 50 }, { header: '지원일', width: 12 }, { header: '상태', width: 12 },
      { header: '상태 바뀐 날', width: 12 }, { header: '진행 기록', width: 46 }, { header: '메모', width: 40 }, { header: '게임잡 공고', width: 11 },
      { header: '링크', width: 11 },
    ];
    var data2 = rows.map(function (x) {
      var a = x.a;
      return [x.company, x.title, a.d, appStatusOf(a).label, appStatusDate(a),
        (a.h || []).map(function (e) { return (APP_BY[e.s] || APP_BY.applied).label + ' ' + e.d; }).join(' → '),
        a.m || '', x.j ? '게시 중' : '내려감', { text: '바로가기', url: x.url }];
    });
    downloadXlsx(X.build({ sheetName: '지원 현황', columns: columns, rows: data2 }), '게임잡_지원현황_' + todayStr().replace(/-/g, '') + '.xlsx');
    toast('지원 현황 ' + rows.length + '건 저장');
  }

  // ───────────────────────────────── 격자 보기: 장르 × 기획 직무 공고 수와 내 포트폴리오
  function gridRows() {
    var out = [];
    tax.tags.filter(function (t) { return t.group === 'genre' && !t.parent; }).forEach(function (root) {
      out.push({ t: root, root: true });
      root.children.forEach(function (c) { out.push({ t: c, root: false, parent: root }); });
    });
    return out;
  }
  // 격자 열 머리는 짧게 (가로 스크롤 없이 한 화면에 들어가게). 원래 이름은 마우스를 올리면 보인다
  var ROLE_SHORT = { generalist: '제너럴·AI', system: '시스템', content: '콘텐츠', combat: '전투', level: '레벨·월드', balance: '밸런스',
    narrative: '시나리오', bm: 'BM', live: '라이브', uiux: 'UI·UX', pm: 'PM·PD', tech: '연출·테크', analytics: '데이터' };
  function gridCols() { return tax.tags.filter(function (t) { return t.group === 'role'; }); }
  var SIM = window.GJ_SIMILAR;
  /** 포트폴리오에서 고른 하위 장르, 직무 (예전에 고른 상위 분류와 '비슷' 표시는 쓰지 않는다) */
  function pfPicked(p) {
    var g = Object.keys(p.g || {}).filter(function (id) { return p.g[id] === 'd' && tax.byId[id] && tax.byId[id].parent; });
    var r = Object.keys(p.r || {}).filter(function (id) { return p.r[id] === 'd' && tax.byId[id]; });
    return { g: g, r: r };
  }
  /** 칸 하나를 포트폴리오가 얼마나 덮는지: 2 직접(그 장르, 그 직무를 고름),
   *  1 비슷(그 직무를 골랐고, 고른 장르가 이 직무 기준으로 같은 묶음, site/similarity.js) */
  function cellCover(g, r) {
    var out = [];
    if (!g.parent) return out; // 상위 분류 행은 합계라 표시하지 않는다
    portfolios.forEach(function (p, i) {
      var k = pfPicked(p);
      if (k.r.indexOf(r.id) < 0) return;
      if (k.g.indexOf(g.id) >= 0) { out.push({ i: i, lv: 2, why: '직접' }); return; }
      for (var j = 0; j < k.g.length; j++) {
        var name = SIM.group(tax, r.id, k.g[j], g.id);
        if (name) { out.push({ i: i, lv: 1, why: '비슷, ' + tax.byId[k.g[j]].label + '와 같은 묶음 (' + name + ')' }); return; }
      }
    });
    return out;
  }
  function gridBase() {
    return data.jobs.filter(function (j) {
      if (!baseFilter(j)) return false;
      for (var i = 0; i < state.exc.length; i++) if (hit(j, state.exc[i])) return false;
      return true;
    });
  }
  function heatClass(n, max) {
    if (!n) return 'h0';
    var x = n / (max || 1);
    return x <= 0.1 ? 'h1' : x <= 0.25 ? 'h2' : x <= 0.5 ? 'h3' : x <= 0.75 ? 'h4' : 'h5';
  }
  function renderGrid() {
    var rows = gridRows(), cols = gridCols(), base = gridBase();
    var cnt = {}, rowTot = {}, colTot = {};
    base.forEach(function (j) {
      var rs = cols.filter(function (c) { return hit(j, c.id); });
      rows.forEach(function (row) {
        if (!hit(j, row.t.id)) return;
        rowTot[row.t.id] = (rowTot[row.t.id] || 0) + 1;
        rs.forEach(function (c) { var k = row.t.id + '|' + c.id; cnt[k] = (cnt[k] || 0) + 1; });
      });
      rs.forEach(function (c) { colTot[c.id] = (colTot[c.id] || 0) + 1; });
    });
    var max = 0, cells = [];
    rows.forEach(function (row) {
      cols.forEach(function (c) {
        var n = cnt[row.t.id + '|' + c.id] || 0;
        if (!row.root) { max = Math.max(max, n); if (n && !cellCover(row.t, c).length) cells.push({ g: row.t, r: c, n: n }); }
      });
    });
    cells.sort(function (a, b) { return b.n - a.n; });
    var gaps = cells.slice(0, 10);
    var gapSet = new Set(gaps.map(function (x) { return x.g.id + '|' + x.r.id; }));

    var h = '';
    if (gaps.length && portfolios.length) {
      h += '<div class="gap-list"><span class="pf-title">빈 곳 상위</span>';
      gaps.forEach(function (x) {
        h += '<button type="button" class="gap-chip" data-cell-g="' + x.g.id + '" data-cell-r="' + x.r.id + '">' + esc(x.g.label) + ' × ' + esc(x.r.label) + ' <b>' + x.n + '</b></button>';
      });
      h += '</div>';
    }
    h += '<div class="grid-scroll"><table class="dgrid"><colgroup><col class="c-genre"><col class="c-tot">' + cols.map(function () { return '<col>'; }).join('') + '</colgroup>' +
      '<thead><tr><th class="corner">장르 \\ 직무</th><th class="tot">전체</th>';
    cols.forEach(function (c) { h += '<th title="' + esc(c.label) + '"><button type="button" data-cell-r="' + c.id + '">' + esc(ROLE_SHORT[c.id] || c.label).replace(/·/g, '·<wbr>') + '</button></th>'; });
    h += '</tr></thead><tbody>';
    rows.forEach(function (row) {
      var g = row.t;
      h += '<tr class="' + (row.root ? 'root' : 'child') + '"><th><button type="button" data-cell-g="' + g.id + '">' + esc(g.label) + '</button></th>';
      h += '<td class="tot">' + (rowTot[g.id] || '') + '</td>';
      cols.forEach(function (c) {
        var n = cnt[g.id + '|' + c.id] || 0;
        var cov = cellCover(g, c);
        var best = cov.reduce(function (m, x) { return Math.max(m, x.lv); }, 0);
        var cls = heatClass(n, max) + (best === 2 ? ' cov-d' : best === 1 ? ' cov-n' : '') + (gapSet.has(g.id + '|' + c.id) ? ' gap' : '');
        var badges = cov.map(function (x) { return '<i class="' + (x.lv === 2 ? 'd' : 'n') + '">' + (x.i + 1) + '</i>'; }).join('');
        var tip = g.label + ' × ' + c.label + ' ' + n + '건' + cov.map(function (x) { return '\n' + (x.i + 1) + ' ' + portfolios[x.i].title + ': ' + x.why; }).join('');
        h += '<td class="' + cls + '" data-cell-g="' + g.id + '" data-cell-r="' + c.id + '" title="' + esc(tip) + '">' +
          (badges ? '<span class="pfb">' + badges + '</span>' : '') + '<span class="n">' + (n || '') + '</span></td>';
      });
      h += '</tr>';
    });
    h += '<tr class="sum"><th>전체</th><td class="tot">' + base.length + '</td>';
    cols.forEach(function (c) { h += '<td class="tot">' + (colTot[c.id] || '') + '</td>'; });
    h += '</tr></tbody></table></div>';
    h += '<div class="grid-legend"><span><i class="lg h2"></i><i class="lg h4"></i> 공고 수 (진할수록 많음)</span>' +
      '<span><i class="pfb-lg d">1</i> 포트폴리오가 직접 다룸</span><span><i class="pfb-lg n">1</i> 같은 직무에서 메카닉이 비슷한 장르</span>' +
      '<span><i class="lg gap"></i> 포트폴리오 없음, 공고 많은 순 10칸</span>' +
      '<span class="muted">지원 조건(경력, 지역 등), 제외한 분류, 매칭 범위가 그대로 적용돼요. 한 공고가 여러 장르, 직무에 걸리면 칸마다 셉니다. 칸에 마우스를 올리면 어느 포트폴리오가 왜 걸렸는지 나와요.</span></div>';
    h += simGuideHtml(cols);
    $('#list').classList.remove('only-view');
    $('#list').innerHTML = '<div class="grid-view">' + h + '</div>';
  }
  /** '비슷' 판단 기준표: 직무마다 장르 묶음 */
  function simGuideHtml(cols) {
    var h = '<details class="sim-guide"><summary>비슷 판단 기준 (직무마다 메카닉이 비슷한 장르 묶음)</summary><div class="sim-rows">';
    cols.forEach(function (c) {
      h += '<div class="sim-row"><div class="sim-role">' + esc(c.label) + '</div><div class="sim-groups">';
      if (SIM.FAMILY.indexOf(c.id) >= 0) h += '<span class="sim-g">같은 상위 분류(캐주얼, RPG, 전략·시뮬레이션 …) 안의 장르끼리</span>';
      else (SIM.GROUPS[c.id] || []).forEach(function (gr) {
        h += '<span class="sim-g"><b>' + esc(gr[0]) + '</b> ' + gr[1].map(function (id) { return tax.byId[id] ? esc(tax.byId[id].label) : ''; }).filter(Boolean).join(', ') + '</span>';
      });
      h += '</div></div>';
    });
    return h + '</div></details>';
  }
  /** 목록, 격자 어디서든 맨 위에 보이는 내 포트폴리오 줄 */
  function renderPfBar() {
    var h = '<span class="pf-title">내 포트폴리오</span>';
    portfolios.forEach(function (p, i) {
      h += '<button type="button" class="pf-chip" data-pf-edit="' + esc(p.id) + '" title="눌러서 고치기"><span class="pf-no">' + (i + 1) + '</span>' + esc(p.title) + '</button>';
    });
    h += '<button type="button" class="btn small primary" data-pf-add="1">+ 포트폴리오 추가</button>';
    if (!portfolios.length) h += '<span class="pf-empty">만든 포트폴리오의 제목과 장르, 직무를 넣으면 격자에서 지원 가능한 칸과 비어 있는 칸을 보여 줘요</span>';
    if (!state.grid) h += '<button type="button" class="link pf-grid-link" data-pf-grid="1">▦ 격자로 보기</button>';
    $('#pfBar').innerHTML = h;
  }
  function openCell(g, r) {
    var inc = [];
    if (g) inc.push(g);
    if (r) inc.push(r);
    state.inc = inc;
    state.grid = false;
    state.only = '';
    selected.clear();
    commit();
    window.scrollTo(0, 0);
  }

  // ───────────────────────────────── 포트폴리오 편집
  var pfEditing = null; // { id, title, g, r }
  function pfChipsHtml(group, map) {
    var h = '';
    var roots = tax.tags.filter(function (t) { return t.group === group && !t.parent; });
    roots.forEach(function (root) {
      var list = group === 'genre' ? root.children : [root];
      if (group === 'genre') {
        if (!list.length) return;
        h += '<div class="pf-group"><span class="pf-root">' + esc(root.label) + '</span>';
      }
      list.forEach(function (t) {
        var on = map[t.id] === 'd';
        h += '<button type="button" class="pf-tag' + (on ? ' d' : '') + '" aria-pressed="' + on + '" data-pf-tag="' + t.id +
          '" data-pf-kind="' + (group === 'genre' ? 'g' : 'r') + '">' + (on ? '✓ ' : '') + esc(t.label) + '</button>';
      });
      if (group === 'genre') h += '</div>';
    });
    return h;
  }
  function renderPfDialog() {
    $('#pfGenres').innerHTML = pfChipsHtml('genre', pfEditing.g);
    $('#pfRoles').innerHTML = pfChipsHtml('role', pfEditing.r);
    // 예전 방식(상위 분류 선택, '비슷' 표시)으로 고른 태그는 더 쓰지 않는다고 알려 주고, 저장하면 지운다
    var old = Object.keys(pfEditing.g).filter(function (id) { return pfEditing.g[id] !== 'd' || !tax.byId[id] || !tax.byId[id].parent; })
      .concat(Object.keys(pfEditing.r).filter(function (id) { return pfEditing.r[id] !== 'd'; }));
    $('#pfLegacy').innerHTML = old.length ? '예전에 고른 <b>' + old.map(function (id) { return esc(tax.byId[id] ? tax.byId[id].label : id); }).join(', ') +
      '</b>는 이제 쓰지 않아요 (상위 분류 전체, 장르 단위 비슷). 직접 다룬 하위 장르를 골라 주세요. 저장하면 지워져요.' : '';
    $('#pfLegacy').classList.toggle('hidden', !old.length);
    $('#btnPfDelete').classList.toggle('hidden', !portfolios.some(function (p) { return p.id === pfEditing.id; }));
  }
  function openPfDialog(id) {
    var p = portfolios.filter(function (x) { return x.id === id; })[0];
    pfEditing = p ? JSON.parse(JSON.stringify(p)) : { id: 'pf' + Date.now().toString(36), title: '', g: {}, r: {} };
    $('#pfTitle').value = pfEditing.title;
    renderPfDialog();
    $('#dlgPortfolio').showModal();
    setTimeout(function () { $('#pfTitle').focus(); }, 30);
  }
  function savePf() {
    var title = $('#pfTitle').value.trim();
    if (!title) { toast('포트폴리오 제목을 써 주세요'); return false; }
    var keep = pfPicked(pfEditing);
    if (!keep.g.length || !keep.r.length) { toast('장르와 기획 직무를 하나 이상 골라 주세요'); return false; }
    pfEditing.g = {}; keep.g.forEach(function (id) { pfEditing.g[id] = 'd'; });
    pfEditing.r = {}; keep.r.forEach(function (id) { pfEditing.r[id] = 'd'; });
    pfEditing.title = title.slice(0, 60);
    var list = portfolios.slice(), i = list.map(function (x) { return x.id; }).indexOf(pfEditing.id);
    if (i >= 0) list[i] = pfEditing; else list.push(pfEditing);
    portfolios = list;
    savePrefs();
    render();
    return true;
  }

  var lastResult = { base: [], res: [] };
  function render() {
    if (!tax) return;
    var r = compute();
    lastResult = r;
    // 보이지 않게 된 선택은 정리
    var visible = new Set(r.res.map(function (j) { return j.id; }));
    selected.forEach(function (id) { if (!visible.has(id)) selected.delete(id); });

    renderTree(r.base);
    renderSummary();
    var appsMode = !state.grid && state.only === 'applied';
    $('.main').classList.toggle('grid-mode', !!state.grid);
    $('.main').classList.toggle('apps-mode', appsMode);
    renderPfBar();
    if (state.grid) renderGrid(); else if (appsMode) renderApps(); else renderList(r.res);

    var allRegions = {}, allEmploys = {};
    data.jobs.forEach(function (j) {
      regionsOf(j).forEach(function (x) { allRegions[x] = (allRegions[x] || 0) + 1; });
      employsOf(j).forEach(function (x) { allEmploys[x] = (allEmploys[x] || 0) + 1; });
    });
    var byCount = function (obj) { return Object.keys(obj).sort(function (a, b) { return obj[b] - obj[a]; }); };
    renderChips($('#regionChips'), byCount(allRegions), 'regions', function (v) { return allRegions[v]; });
    renderChips($('#employChips'), byCount(allEmploys), 'employs', function (v) { return allEmploys[v]; });

    document.querySelectorAll('.seg button').forEach(function (b) {
      var on = Number(b.dataset.lvl) === state.lvl;
      b.classList.toggle('on', on);
      b.setAttribute('aria-checked', on);
    });
    $('#lvlHint').textContent = LVL_HINT[state.lvl];
    if (document.activeElement !== $('#q')) $('#q').value = state.q; // 입력 중이면 건드리지 않는다
    ['career', 'edu', 'reg', 'sort'].forEach(function (k) { $('#' + k).value = state[k]; });
    $('#batch').value = batchSize;
    ['hideExpired', 'hideApplied', 'showHidden'].forEach(function (k) { $('#' + k).checked = !!state[k]; });

    $('#btnGrid').classList.toggle('on', !!state.grid);
    $('#btnGrid').setAttribute('aria-pressed', !!state.grid);
    var n = r.res.length, s = selected.size;
    $('#count').innerHTML = '<b>' + n + '</b>건' + (data.jobs.length ? ' <span class="op">/ 전체 ' + data.jobs.length + '</span>' : '') +
      (s ? '<span class="sel">선택 ' + s + '건</span>' : '');
    var target = s ? s : n;
    $('#btnOpen').textContent = '새 탭으로 열기 (' + target + ')';
    $('#btnExcel').textContent = '엑셀 다운로드 (' + target + ')';
    $('#btnMarkApplied').disabled = !s;
    if (state.grid) $('#count').innerHTML = '<b>장르 × 기획 직무</b> <span class="op">칸을 누르면 그 공고만 목록으로 보여요</span>';
    if (appsMode) {
      var ac = appCounts(appsList());
      $('#count').innerHTML = '지원 <b>' + ac[''] + '</b>건 <span class="op">· 진행 중 ' + ac.active + ' · 최종 합격 ' + (ac.offer || 0) + ' · 불합격 ' + (ac.rejected || 0) + '</span>';
    }
    document.querySelectorAll('[data-only]').forEach(function (b) {
      var k = b.dataset.only, v = ONLY_VIEWS[k], on = state.only === k;
      var cnt = k === 'applied' ? Object.keys(marks.apps).length : data.jobs.filter(function (j) { return v.mark(j.id); }).length;
      b.innerHTML = (on ? v.on : v.off) + ' ' + b.dataset.label + ' <span class="n">' + cnt + '</span>';
      b.classList.toggle('on', on);
      b.setAttribute('aria-pressed', on);
    });
    renderPresets();
  }

  // ───────────────────────────────── 상단 상태 표시
  function renderStatus(extra) {
    var m = data.meta, el = $('#status');
    if (extra) { el.innerHTML = '<span class="running">' + esc(extra) + '</span>'; return; }
    if (!m.updatedAt) { el.textContent = '데이터 없음'; return; }
    var hours = (Date.now() - new Date(m.updatedAt)) / 3600000;
    var others = data.jobs.filter(isOtherDuty).length;
    el.innerHTML = '마지막 업데이트 <b>' + esc(fmtDateTime(m.updatedAt)) + '</b> (' + ago(m.updatedAt) + ', ' +
      (m.trigger === 'schedule' ? '매일 자동' : '수동') + ') · 게임기획 공고 <b>' + (m.count - others) + '</b>건' +
      (others ? ' + 다른 직종 제너럴·AI 빌더 <b>' + others + '</b>건' : '') +
      (m.newToday ? ' · 새 공고 <b>' + m.newToday + '</b>건' : '') +
      (hours > 27 ? ' <span class="stale">· 하루 넘게 업데이트가 없어요</span>' : '');
  }

  // ───────────────────────────────── 프리셋
  function userPresets() { return presetsList; }
  function renderPresets() {
    var sel = $('#presetSelect');
    var all = BUILTIN_PRESETS.concat(userPresets());
    var html = '<option value="">— 프리셋 선택 —</option>' + all.map(function (p) {
      return '<option value="' + esc(p.name) + '"' + (state.preset === p.name ? ' selected' : '') + '>' + esc(p.name) + '</option>';
    }).join('');
    if (sel.innerHTML !== html) sel.innerHTML = html;
    sel.value = state.preset || '';
    var cur = all.find(function (p) { return p.name === state.preset; });
    $('#btnPresetDelete').disabled = !cur || !!cur.builtin;
  }
  function applyPreset(name) {
    var p = BUILTIN_PRESETS.concat(userPresets()).find(function (x) { return x.name === name; });
    if (!p) { state.preset = ''; commit(); return; }
    var keep = { sort: state.sort };
    state = normState(Object.assign({}, DEFAULT_STATE, p.state, keep, { preset: name }));
    state.inc = state.inc.filter(function (id) { return tax.byId[id]; });
    state.exc = state.exc.filter(function (id) { return tax.byId[id]; });
    selected.clear();
    commit();
    toast('프리셋 적용: ' + name);
  }
  function savePreset() {
    var name = prompt('프리셋 이름 (예: 운빨존많겜 제안서 - 캐주얼 전체)', state.preset && state.preset.indexOf('예시') !== 0 ? state.preset : '');
    if (!name) return;
    name = name.trim().slice(0, 60);
    var list = userPresets().filter(function (p) { return p.name !== name; });
    var s = Object.assign({}, state);
    delete s.preset;
    list.push({ name: name, state: s });
    savePresetsList(list);
    state.preset = name;
    commit();
    toast('저장했어요: ' + name);
  }
  function deletePreset() {
    var name = state.preset;
    if (!name || !confirm('‘' + name + '’ 프리셋을 삭제할까요?')) return;
    savePresetsList(userPresets().filter(function (p) { return p.name !== name; }));
    state.preset = '';
    commit();
  }

  // ───────────────────────────────── 대상(선택 or 전체 결과)
  function targets() {
    var res = lastResult.res;
    return selected.size ? res.filter(function (j) { return selected.has(j.id); }) : res.slice();
  }

  // ───────────────────────────────── 새 탭으로 열기
  function markOpened(ids) {
    var now = todayStr();
    change(ids.map(function (id) { return { op: 'set', key: 'opened', id: id, value: now }; }));
  }
  function openTabs() {
    var list = targets();
    if (!list.length) { toast('열 공고가 없어요'); return; }
    var batch = Number(batchSize) || 0;
    var fresh = list.filter(function (j) { return !marks.opened[j.id]; });
    if (!fresh.length) {
      if (!confirm('모두 이미 열어본 공고예요. 처음부터 다시 열까요?')) return;
      fresh = list;
    }
    var go = batch ? fresh.slice(0, batch) : fresh;
    if (go.length > 10 && !confirm(go.length + '개의 탭을 엽니다. 계속할까요?\n\n탭이 일부만 열리면 주소창의 팝업 차단 아이콘에서 이 사이트를 ‘항상 허용’해 주세요.')) return;
    var blocked = 0, opened = [];
    go.forEach(function (j) {
      var w = window.open(j.url, '_blank');
      if (!w) { blocked++; return; }
      try { w.opener = null; } catch (e) { /* 무시 */ }
      opened.push(j.id);
    });
    markOpened(opened);
    $('#popupHelp').classList.toggle('hidden', !blocked);
    var left = fresh.length - opened.length;
    toast(opened.length + '개 열었어요' + (blocked ? ' · ' + blocked + '개는 팝업 차단됨' : '') + (left > 0 && batch ? ' · 남은 공고 ' + left + '개 (한 번 더 누르면 다음 묶음)' : ''), 4000);
    render();
  }

  // ───────────────────────────────── 엑셀
  function exportExcel() {
    var list = targets();
    if (!list.length) { toast('내보낼 공고가 없어요'); return; }
    var columns = [
      { header: '공고제목', width: 56 }, { header: '회사명', width: 22 }, { header: '학력', width: 13 }, { header: '경력', width: 12 },
      { header: '지역', width: 18 }, { header: '고용형태', width: 13 }, { header: '마감일', width: 12 }, { header: '분류', width: 34 },
      { header: '링크', width: 11 },
    ];
    var rows = list.map(function (j) {
      return [
        j.title, j.company, j.edu, j.career, j.region, j.employ,
        j.deadlineDate || j.deadline || '',
        chipsFor(j).map(function (c) { return c.t.label; }).join(', '),
        { text: '바로가기', url: j.url },
      ];
    });
    var bytes = X.build({ sheetName: '게임기획 공고', columns: columns, rows: rows });
    var blob = new Blob([bytes], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
    var name = (state.preset || (state.inc.map(function (id) { return tax.byId[id].label; }).join('+') || '전체'))
      .replace(/^예시:\s*/, '').replace(/[\\\/:*?"<>|]/g, ' ').slice(0, 40).trim();
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = '게임잡_게임기획_' + name + '_' + todayStr().replace(/-/g, '') + '.xlsx';
    document.body.appendChild(a);
    a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
    toast('엑셀 ' + list.length + '건 저장');
  }

  // ───────────────────────────────── 업데이트 (동기화 서버가 GitHub Actions 실행)
  function actionsUrl() { return 'https://github.com/' + repo() + '/actions/workflows/' + (CFG.workflow || 'update.yml'); }

  async function runUpdate() {
    if (updating) return;
    if (!API) { window.open(actionsUrl(), '_blank'); return; }
    updating = true;
    var btn = $('#btnUpdate');
    btn.disabled = true;
    var t0 = Date.now();
    var timer = setInterval(function () {
      var sec = Math.round((Date.now() - t0) / 1000);
      renderStatus('수집 중… ' + Math.floor(sec / 60) + ':' + String(sec % 60).padStart(2, '0') + ' (보통 1~3분)');
    }, 1000);
    var needToken = false;
    try {
      var r = await api('/api/update', { method: 'POST' });
      var b = await r.json().catch(function () { return {}; });
      if (r.status === 409) { needToken = true; throw new Error('GitHub 토큰이 아직 연결되지 않았어요'); }
      if (!r.ok) throw new Error(b.status === 401 || b.status === 403 ? '토큰 권한이 없어요 (Actions: Read and write 필요)' : '실행 요청 실패 (' + (b.status || r.status) + ')');
      var runId = b.runId || null, run = null;
      for (var i = 0; i < 160; i++) {
        await sleep(i < 4 ? 3000 : 5000);
        var q = runId ? '?runId=' + runId : '?since=' + encodeURIComponent(new Date(t0).toISOString());
        var sr = await api('/api/update/status' + q);
        if (!sr.ok) continue;
        run = (await sr.json()).run;
        if (run && !runId) runId = run.id;
        if (run && run.status === 'completed') break;
      }
      if (!run || run.status !== 'completed') throw new Error('시간이 오래 걸려요. GitHub Actions 페이지에서 확인해 주세요');
      if (run.conclusion !== 'success') throw new Error('수집이 실패했어요 (' + run.conclusion + ')');
      await loadData(true);
      toast('업데이트 완료! 공고 ' + data.meta.count + '건' + (data.meta.newToday ? ', 새 공고 ' + data.meta.newToday + '건' : ''), 4000);
    } catch (e) {
      if (needToken) { openSettings(); toast('설정에서 GitHub 토큰을 한 번 연결해 주세요. 그다음부터는 어느 기기에서든 업데이트할 수 있어요', 6000); }
      else {
        toast('업데이트 실패: ' + e.message, 6000);
        if (confirm('업데이트 실패: ' + e.message + '\n\nGitHub Actions 페이지를 열어 확인할까요?')) window.open(actionsUrl(), '_blank');
      }
    } finally {
      clearInterval(timer);
      updating = false;
      btn.disabled = false;
      renderStatus();
    }
  }

  // ───────────────────────────────── 데이터 로드
  async function fetchJson(fresh) {
    if (fresh && API && session()) {
      try {
        var r = await api('/api/jobs'); // Pages 캐시를 거치지 않은 최신 데이터
        if (r.ok) return await r.json();
      } catch (e) { /* 아래 방법으로 */ }
    }
    var res = await fetch('data/jobs.json?t=' + Date.now(), { cache: 'no-store' });
    if (!res.ok) throw new Error('data/jobs.json ' + res.status);
    return res.json();
  }
  async function loadData(fresh) {
    try {
      var d = await fetchJson(fresh);
      data = { meta: d.meta || {}, jobs: d.jobs || [] };
    } catch (e) {
      data = { meta: {}, jobs: [] };
      toast('데이터를 불러오지 못했어요: ' + e.message, 5000);
    }
    since = data.jobs.reduce(function (m, j) { return !m || (j.firstSeen && j.firstSeen < m) ? j.firstSeen : m; }, '');
    jobIndex = {};
    data.jobs.forEach(function (j) { jobIndex[j.id] = j; });
    maintainApps();
    rebuildTaxonomy();
    renderStatus();
    render();
  }

  // ───────────────────────────────── 대화상자
  function openSettings() {
    $('#token').value = '';
    $('#repoName1').textContent = repo() || '(저장소)';
    $('#actionsLink').href = actionsUrl();
    $('#tokenStatus').textContent = '확인 중…';
    $('#dlgSettings').showModal();
    if (!API) { $('#tokenStatus').textContent = '동기화 서버가 설정되지 않았어요'; return; }
    api('/api/github-token').then(function (r) { return r.json(); }).then(function (b) {
      $('#tokenStatus').innerHTML = b.configured ? '<b class="inc-text">✓ 연결됨</b> — 어느 기기에서든 ‘지금 업데이트’를 쓸 수 있어요. 바꾸려면 새 토큰을 넣으세요.'
        : '<b class="exc-text">연결 안 됨</b> — 아래 순서대로 토큰을 한 번만 넣어 주세요.';
    }).catch(function () { $('#tokenStatus').textContent = '서버에 연결하지 못했어요'; });
  }
  async function saveToken(v) {
    try {
      var r = await api('/api/github-token', { method: 'POST', body: JSON.stringify({ token: v }) });
      var b = await r.json().catch(function () { return {}; });
      if (!r.ok) throw new Error(b.status === 401 || b.status === 403 || b.status === 404 ? '토큰 권한을 확인해 주세요 (goodjob 저장소, Actions 읽기·쓰기)' : '저장 실패 (' + (b.status || r.status) + ')');
      toast(b.configured ? '토큰을 연결했어요. 이제 어느 기기에서든 ‘지금 업데이트’가 돼요' : '토큰 연결을 해제했어요', 4000);
    } catch (e) { toast(e.message, 5000); }
  }
  function renderCustomList() {
    $('#customList').innerHTML = customTags.length ? customTags.map(function (c) {
      return '<li><span><b>' + esc(c.label) + '</b><br><small>' + esc(c.words.join(', ')) + '</small></span>' +
        '<button type="button" class="btn small ghost" data-delcustom="' + c.id + '">삭제</button></li>';
    }).join('') : '<li><small>아직 만든 태그가 없어요.</small></li>';
  }
  function deleteCustom(id) {
    saveCustomTags(customTags.filter(function (c) { return c.id !== id; }));
    rebuildTaxonomy();
    renderCustomList();
    commit();
  }

  // ───────────────────────────────── 이벤트
  function toggleIn(arr, v) { var i = arr.indexOf(v); if (i >= 0) arr.splice(i, 1); else arr.push(v); }
  function bind() {
    $('#tagTree').addEventListener('click', function (e) {
      var b = e.target.closest('button');
      if (!b) return;
      if (b.dataset.toggle) {
        var id = b.dataset.toggle;
        if (expanded.has(id)) expanded.delete(id); else expanded.add(id);
        savePrefs();
        render();
        return;
      }
      if (b.dataset.delcustom) { if (confirm('이 태그를 삭제할까요?')) deleteCustom(b.dataset.delcustom); return; }
      var inc = b.dataset.inc, exc = b.dataset.exc;
      if (inc) {
        state.exc = state.exc.filter(function (x) { return x !== inc; });
        toggleIn(state.inc, inc);
        // 상위 분류를 포함하면 하위 분류를 펼쳐서 바로 뺄 수 있게
        if (state.inc.indexOf(inc) >= 0 && tax.byId[inc].children.length && !expanded.has(inc)) {
          expanded.add(inc);
          savePrefs();
        }
      } else if (exc) {
        state.inc = state.inc.filter(function (x) { return x !== exc; });
        toggleIn(state.exc, exc);
      } else return;
      state.preset = '';
      commit();
    });
    $('#summary').addEventListener('click', function (e) {
      if (e.target.closest('[data-unonly]')) { state.only = ''; commit(); return; }
      var b = e.target.closest('[data-unset]');
      if (!b) return;
      var p = b.dataset.unset.split(':');
      state[p[0]] = state[p[0]].filter(function (x) { return x !== p[1]; });
      state.preset = '';
      commit();
    });
    document.querySelectorAll('.seg button').forEach(function (b) {
      b.addEventListener('click', function () { state.lvl = Number(b.dataset.lvl); commit(); });
    });
    var qTimer;
    $('#q').addEventListener('input', function (e) {
      clearTimeout(qTimer);
      qTimer = setTimeout(function () { state.q = e.target.value.trim(); commit(); }, 200);
    });
    ['career', 'edu', 'reg', 'sort'].forEach(function (k) {
      $('#' + k).addEventListener('change', function (e) { state[k] = e.target.value; commit(); });
    });
    ['hideExpired', 'hideApplied', 'showHidden'].forEach(function (k) {
      $('#' + k).addEventListener('change', function (e) { state[k] = e.target.checked; commit(); });
    });
    document.querySelector('.sidebar').addEventListener('click', function (e) {
      var b = e.target.closest('[data-chip]');
      if (!b) return;
      toggleIn(state[b.dataset.chip], b.dataset.v);
      commit();
    });

    $('#list').addEventListener('click', function (e) {
      var t = e.target;
      if (state.grid) {
        var gb = t.closest('[data-cell-g], [data-cell-r]');
        if (!gb) return;
        openCell(gb.dataset.cellG, gb.dataset.cellR);
        return;
      }
      if (t.id === 'selAll') {
        lastResult.res.forEach(function (j) { if (t.checked) selected.add(j.id); else selected.delete(j.id); });
        render();
        return;
      }
      if (t.dataset.sel) { if (t.checked) selected.add(t.dataset.sel); else selected.delete(t.dataset.sel); render(); return; }
      var ab = t.closest('[data-app], [data-app-filter]');
      if (ab) {
        if (ab.hasAttribute('data-app-filter')) { state.appStatus = ab.dataset.appFilter; commit(); }
        else openAppDialog(ab.dataset.app);
        return;
      }
      var b = t.closest('button, a');
      if (!b) return;
      if (b.dataset.fav) {
        var f = b.dataset.fav, on = !favs[f];
        setFav(f, on);
        render();
        if (!on && state.only === 'fav') toast('즐겨찾기에서 뺐어요');
        return;
      }
      if (b.dataset.open) { markOpened([b.dataset.open]); setTimeout(render, 50); return; }
      if (b.dataset.ev) { var id = b.dataset.ev; if (openedEvidence.has(id)) openedEvidence.delete(id); else openedEvidence.add(id); render(); return; }
      if (b.dataset.applied) {
        markAppliedNow([b.dataset.applied]);
        render();
        toast('오늘 날짜로 지원 기록했어요. 지원일·서류·면접·합불은 초록 배지나 ✎ 기록을 눌러 남겨요', 4500);
        return;
      }
      if (b.dataset.hide) {
        var h = b.dataset.hide;
        setMark('hidden', h, !marks.hidden[h]);
        render();
      }
    });

    $('#batch').addEventListener('change', function (e) { batchSize = e.target.value; savePrefs(); });
    document.querySelectorAll('[data-only]').forEach(function (b) {
      b.addEventListener('click', function () {
        state.only = state.only === b.dataset.only ? '' : b.dataset.only;
        state.grid = false;
        selected.clear();
        commit();
        window.scrollTo(0, 0);
      });
    });
    $('#btnOpen').addEventListener('click', openTabs);
    $('#pfBar').addEventListener('click', function (e) {
      var b = e.target.closest('button');
      if (!b) return;
      if (b.dataset.pfAdd) openPfDialog(null);
      else if (b.dataset.pfEdit) openPfDialog(b.dataset.pfEdit);
      else if (b.dataset.pfGrid) { state.grid = true; state.only = ''; selected.clear(); commit(); }
    });
    $('#btnGrid').addEventListener('click', function () {
      state.grid = !state.grid;
      if (state.grid) state.only = '';
      selected.clear();
      commit();
    });
    $('#dlgPortfolio').addEventListener('click', function (e) {
      var b = e.target.closest('[data-pf-tag]');
      if (!b) return;
      var map = pfEditing[b.dataset.pfKind], id = b.dataset.pfTag;
      if (map[id] === 'd') delete map[id]; else map[id] = 'd'; // 누르면 켜고 끄기 ('비슷'은 격자가 직무별 기준으로 정한다)
      renderPfDialog();
    });
    $('#btnPfSave').addEventListener('click', function (e) { if (!savePf()) e.preventDefault(); else toast('포트폴리오를 저장했어요'); });
    $('#btnPfDelete').addEventListener('click', function () {
      if (!confirm('‘' + pfEditing.title + '’ 포트폴리오를 지울까요?')) return;
      portfolios = portfolios.filter(function (x) { return x.id !== pfEditing.id; });
      savePrefs();
      $('#dlgPortfolio').close();
      render();
    });
    $('#btnExcel').addEventListener('click', exportExcel);
    $('#btnMarkApplied').addEventListener('click', function () {
      var n = markAppliedNow(Array.from(selected));
      toast(n + '건을 오늘 날짜로 지원 기록했어요' + (n < selected.size ? ' (이미 기록된 ' + (selected.size - n) + '건 제외)' : ''));
      selected.clear();
      render();
    });
    $('#btnPopupHelpClose').addEventListener('click', function () { $('#popupHelp').classList.add('hidden'); });
    $('#btnUpdate').addEventListener('click', runUpdate);
    $('#btnSettings').addEventListener('click', openSettings);
    $('#btnTokenSave').addEventListener('click', function () {
      var v = $('#token').value.trim();
      if (v) saveToken(v);
    });
    $('#btnTokenRemove').addEventListener('click', function () {
      if (confirm('GitHub 토큰 연결을 해제할까요? (모든 기기에서 ‘지금 업데이트’가 꺼져요)')) saveToken('');
    });
    $('#btnLogout').addEventListener('click', function () { $('#dlgSettings').close(); lockApp('로그아웃했어요'); });
    $('#btnClearOpened').addEventListener('click', function () { change({ op: 'clear', key: 'opened' }); render(); toast('‘열어봄’ 표시를 지웠어요'); });
    $('#btnClearApplied').addEventListener('click', function () {
      if (!confirm('지원 기록(지원일·진행 상태·메모)을 모두 지울까요? 모든 기기에서 지워지고 되돌릴 수 없어요.')) return;
      change([{ op: 'clear', key: 'apps' }, { op: 'clear', key: 'applied' }]); render(); toast('지원 기록을 모두 지웠어요');
    });
    $('#btnAppsExcel').addEventListener('click', exportApps);
    $('#appDate').addEventListener('change', function (e) {
      var a = appEditing.a, d = e.target.value;
      if (!d) return;
      a.d = d;
      if (a.h[0] && a.h[0].s === 'applied') a.h[0].d = d; // 진행 기록 첫 줄도 같이
      normHistory(a);
      renderAppDialog();
    });
    $('#appStatus').addEventListener('click', function (e) {
      var b = e.target.closest('[data-st]');
      if (b) setAppStatus(b.dataset.st);
    });
    $('#appHistory').addEventListener('click', function (e) {
      var b = e.target.closest('[data-hist-del]');
      if (!b) return;
      var a = appEditing.a;
      a.h.splice(Number(b.dataset.histDel), 1);
      normHistory(a);
      renderAppDialog();
    });
    $('#btnAppSave').addEventListener('click', saveAppDialog);
    $('#btnAppDelete').addEventListener('click', function () {
      if (!confirm('이 공고의 지원 기록을 지울까요?')) return;
      change({ op: 'del', key: 'apps', id: appEditing.id });
      $('#dlgApp').close();
      render();
      toast('지원 기록을 지웠어요');
    });
    $('#btnClearHidden').addEventListener('click', function () { change({ op: 'clear', key: 'hidden' }); render(); toast('숨긴 공고를 되돌렸어요'); });

    $('#presetSelect').addEventListener('change', function (e) { applyPreset(e.target.value); });
    $('#btnPresetSave').addEventListener('click', savePreset);
    $('#btnPresetDelete').addEventListener('click', deletePreset);
    $('#btnReset').addEventListener('click', function () {
      state = normState(Object.assign({}, DEFAULT_STATE, { sort: state.sort }));
      selected.clear();
      commit();
    });
    $('#btnCopyLink').addEventListener('click', function () {
      var url = location.href;
      (navigator.clipboard ? navigator.clipboard.writeText(url) : Promise.reject()).then(
        function () { toast('지금 조건이 담긴 링크를 복사했어요'); },
        function () { prompt('이 주소를 복사하세요', url); });
    });
    $('#btnCustomTags').addEventListener('click', function () { renderCustomList(); $('#dlgCustom').showModal(); });
    $('#btnCustomAdd').addEventListener('click', function () {
      var label = $('#customLabel').value.trim();
      var words = $('#customWords').value.split(',').map(function (w) { return w.trim(); }).filter(Boolean);
      if (!label || !words.length) { toast('태그 이름과 단어를 넣어 주세요'); return; }
      saveCustomTags(customTags.concat([{ id: 'c' + Date.now().toString(36), label: label, words: words }]));
      $('#customLabel').value = '';
      $('#customWords').value = '';
      rebuildTaxonomy();
      renderCustomList();
      render();
      toast('‘' + label + '’ 태그를 만들었어요 (분류 > 내 태그)');
    });
    $('#customList').addEventListener('click', function (e) {
      var b = e.target.closest('[data-delcustom]');
      if (b) deleteCustom(b.dataset.delcustom);
    });
    $('#btnSidebar').addEventListener('click', function () {
      var sb = $('#sidebar'), open = !sb.classList.contains('open');
      sb.classList.toggle('open', open);
      this.setAttribute('aria-expanded', open);
      this.textContent = open ? '필터 닫기' : '필터 열기';
    });
    $('#lockForm').addEventListener('submit', function (e) {
      e.preventDefault();
      var pw = $('#pin').value.trim();
      if (pw) login(pw);
    });
    // 다른 기기에서 바꾼 기록을 탭으로 돌아올 때 받아 오고, 탭을 떠날 때 남은 변경을 보낸다
    document.addEventListener('visibilitychange', function () {
      if (!started || !session()) return;
      if (document.visibilityState === 'visible') pullSync();
      else flushSync(true);
    });
    window.addEventListener('hashchange', function () {
      var s = stateFromHash();
      if (s) { state = normState(Object.assign({}, DEFAULT_STATE, { sort: state.sort }, s)); commit(); }
    });
  }

  // ───────────────────────────────── 시작
  // 주소(#…)에 조건이 있으면 그 링크의 조건을, 없으면 지난번 조건을 쓴다
  state = normState(Object.assign({}, DEFAULT_STATE, stateFromHash() || LS.get('state', {})));
  bind();
  if (!API || session()) startApp(); // 동기화 서버가 없으면 이 브라우저에만 저장하는 모드
  else lockApp();
})();
