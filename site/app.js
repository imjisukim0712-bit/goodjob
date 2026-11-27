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
    hideExpired: true, hideApplied: false, showHidden: false, sort: 'reg', preset: '',
  };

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
  var marks = { applied: LS.get('applied', {}), hidden: LS.get('hidden', {}), opened: LS.get('opened', {}) };
  var customTags = LS.get('custom', []);
  var expanded = new Set(LS.get('expanded', ['casual']));
  var since = '';
  var updating = false;

  function normState(s) {
    var o = {};
    Object.keys(DEFAULT_STATE).forEach(function (k) {
      var v = s && s[k] !== undefined ? s[k] : DEFAULT_STATE[k];
      o[k] = Array.isArray(DEFAULT_STATE[k]) ? (Array.isArray(v) ? v.slice() : []) : v;
    });
    o.lvl = [1, 2, 3].indexOf(Number(o.lvl)) >= 0 ? Number(o.lvl) : 2;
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
    if (s.sort !== 'reg') p.set('sort', s.sort);
    return p.toString();
  }
  function commit() {
    LS.set('state', state);
    var h = stateToHash(state);
    history.replaceState(null, '', location.pathname + location.search + (h ? '#' + h : ''));
    render();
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
  function baseFilter(job) {
    if (!state.showHidden && marks.hidden[job.id]) return false;
    if (state.showHidden && !marks.hidden[job.id]) return false;
    if (state.hideApplied && marks.applied[job.id]) return false;
    if (state.hideExpired && job.deadlineDate && job.deadlineDate < todayStr()) return false;
    if (state.career !== '' && careerMin(job) > Number(state.career)) return false;
    if (state.edu !== '' && eduLevel(job) > Number(state.edu)) return false;
    if (state.reg !== '' && (!job.regDate || daysBetween(job.regDate, todayStr()) > Number(state.reg))) return false;
    if (state.regions.length && !regionsOf(job).some(function (r) { return state.regions.indexOf(r) >= 0; })) return false;
    if (state.employs.length && !employsOf(job).some(function (r) { return state.employs.indexOf(r) >= 0; })) return false;
    if (state.q) {
      var hay = (job.title + ' ' + job.company + ' ' + (job.keywords || []).join(' ') + ' ' + (job.games || []).join(' ')).toLowerCase();
      var ok = state.q.toLowerCase().split(/\s+/).filter(Boolean).every(function (w) { return hay.indexOf(w) >= 0; });
      if (!ok) return false;
    }
    return true;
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
      if (marks.applied[j.id]) cls.push('applied');
      if (marks.hidden[j.id]) cls.push('is-hidden');
      if (marks.opened[j.id]) cls.push('opened');
      html += '<div class="' + cls.join(' ') + '" data-id="' + j.id + '">' +
        '<input type="checkbox" data-sel="' + j.id + '" aria-label="선택"' + (selected.has(j.id) ? ' checked' : '') + '>' +
        '<div><a class="title" href="' + esc(j.url) + '" target="_blank" rel="noopener" data-open="' + j.id + '">' + esc(j.title) + '</a>' +
        (isNew(j) ? '<span class="badge new">NEW</span>' : '') +
        (marks.applied[j.id] ? '<span class="badge applied">지원함</span>' : '') +
        (marks.opened[j.id] && !marks.applied[j.id] ? '<span class="badge opened">열어봄</span>' : '') +
        '<div class="meta">' + esc(j.company) + ' · ' + esc((j.devices || []).filter(function (d) { return d !== '관련없음'; }).join(', ') || '-') +
        (isOtherDuty(j) ? ' · <span class="duty">' + esc(j.duties.join(', ')) + '</span>' : '') +
        (j.regDate ? ' · ' + esc(j.regDate.slice(5).replace('-', '/')) + ' 등록' : '') + ' · ' + esc(j.employ || '') + '</div>' +
        '<div class="tags">' + chips + '</div></div>' +
        '<div class="c"><span class="cell-label">경력</span>' + esc(j.career) + '</div>' +
        '<div class="c"><span class="cell-label">학력</span>' + esc(j.edu) + '</div>' +
        '<div class="c"><span class="cell-label">지역</span>' + esc(j.region) + '</div>' +
        '<div class="c"><span class="cell-label">마감</span><div>' + ddayHtml(j) + '</div></div>' +
        '<div class="c acts">' +
        '<button type="button" class="act' + (marks.applied[j.id] ? ' on' : '') + '" data-applied="' + j.id + '" title="지원함 표시">✓ 지원</button>' +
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
    renderList(r.res);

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
    $('#q').value = state.q;
    ['career', 'edu', 'reg', 'sort'].forEach(function (k) { $('#' + k).value = state[k]; });
    ['hideExpired', 'hideApplied', 'showHidden'].forEach(function (k) { $('#' + k).checked = !!state[k]; });

    var n = r.res.length, s = selected.size;
    $('#count').innerHTML = '<b>' + n + '</b>건' + (data.jobs.length ? ' <span class="op">/ 전체 ' + data.jobs.length + '</span>' : '') +
      (s ? '<span class="sel">선택 ' + s + '건</span>' : '');
    var target = s ? s : n;
    $('#btnOpen').textContent = '새 탭으로 열기 (' + target + ')';
    $('#btnExcel').textContent = '엑셀 다운로드 (' + target + ')';
    $('#btnMarkApplied').disabled = !s;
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
  function userPresets() { return LS.get('presets', []); }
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
    LS.set('presets', list);
    state.preset = name;
    commit();
    toast('저장했어요: ' + name);
  }
  function deletePreset() {
    var name = state.preset;
    if (!name || !confirm('‘' + name + '’ 프리셋을 삭제할까요?')) return;
    LS.set('presets', userPresets().filter(function (p) { return p.name !== name; }));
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
    ids.forEach(function (id) { marks.opened[id] = now; });
    LS.set('opened', marks.opened);
  }
  function openTabs() {
    var list = targets();
    if (!list.length) { toast('열 공고가 없어요'); return; }
    var batch = Number($('#batch').value) || 0;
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

  // ───────────────────────────────── 업데이트 (GitHub Actions 실행)
  function gh(path, opt) {
    opt = opt || {};
    var headers = Object.assign({
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      Authorization: 'Bearer ' + LS.get('token', ''),
    }, opt.headers || {});
    return fetch('https://api.github.com/repos/' + repo() + path, Object.assign({}, opt, { headers: headers }));
  }
  function actionsUrl() { return 'https://github.com/' + repo() + '/actions/workflows/' + (CFG.workflow || 'update.yml'); }

  async function runUpdate() {
    if (updating) return;
    if (!LS.get('token', '')) { openSettings(); toast('업데이트 버튼을 쓰려면 GitHub 토큰을 한 번 넣어 주세요', 4000); return; }
    updating = true;
    var btn = $('#btnUpdate');
    btn.disabled = true;
    var t0 = Date.now();
    var timer = setInterval(function () {
      var s = Math.round((Date.now() - t0) / 1000);
      renderStatus('수집 중… ' + Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0') + ' (보통 1~3분)');
    }, 1000);
    try {
      var wf = encodeURIComponent(CFG.workflow || 'update.yml');
      var r = await gh('/actions/workflows/' + wf + '/dispatches', {
        method: 'POST', body: JSON.stringify({ ref: CFG.branch || 'main' }),
      });
      if (r.status === 401 || r.status === 403) throw new Error('토큰 권한이 없어요 (Actions: Read and write 필요)');
      if (r.status === 404) throw new Error('저장소나 워크플로를 찾지 못했어요 (' + repo() + ')');
      if (!r.ok) throw new Error('실행 요청 실패 (' + r.status + ')');
      var runId = null;
      try { var body = await r.json(); runId = body && body.workflow_run_id; } catch (e) { /* 204: 본문 없음 */ }

      var run = null;
      for (var i = 0; i < 160; i++) {
        await sleep(i < 4 ? 3000 : 5000);
        if (runId) {
          run = await (await gh('/actions/runs/' + runId)).json();
        } else {
          var list = await (await gh('/actions/workflows/' + wf + '/runs?event=workflow_dispatch&per_page=5')).json();
          run = (list.workflow_runs || []).find(function (x) { return new Date(x.created_at).getTime() >= t0 - 60000; }) || null;
          if (run) runId = run.id;
        }
        if (run && run.status === 'completed') break;
      }
      if (!run || run.status !== 'completed') throw new Error('시간이 오래 걸려요. GitHub Actions 페이지에서 확인해 주세요');
      if (run.conclusion !== 'success') throw new Error('수집이 실패했어요 (' + run.conclusion + ')');
      await loadData(true);
      toast('업데이트 완료! 공고 ' + data.meta.count + '건' + (data.meta.newToday ? ', 새 공고 ' + data.meta.newToday + '건' : ''), 4000);
    } catch (e) {
      toast('업데이트 실패: ' + e.message, 6000);
      if (confirm('업데이트 실패: ' + e.message + '\n\nGitHub Actions 페이지를 열어 확인할까요?')) window.open(actionsUrl(), '_blank');
    } finally {
      clearInterval(timer);
      updating = false;
      btn.disabled = false;
      renderStatus();
    }
  }

  // ───────────────────────────────── 데이터 로드
  async function fetchJson(fresh) {
    if (fresh && LS.get('token', '') && repo()) {
      try {
        var r = await gh('/contents/' + (CFG.dataPath || 'site/data/jobs.json') + '?ref=' + encodeURIComponent(CFG.branch || 'main'), {
          headers: { Accept: 'application/vnd.github.raw+json' }, cache: 'no-store',
        });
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
    rebuildTaxonomy();
    renderStatus();
    render();
  }

  // ───────────────────────────────── 대화상자
  function openSettings() {
    $('#token').value = LS.get('token', '');
    $('#repoName1').textContent = repo() || '(저장소)';
    $('#actionsLink').href = actionsUrl();
    $('#dlgSettings').showModal();
  }
  function renderCustomList() {
    $('#customList').innerHTML = customTags.length ? customTags.map(function (c) {
      return '<li><span><b>' + esc(c.label) + '</b><br><small>' + esc(c.words.join(', ')) + '</small></span>' +
        '<button type="button" class="btn small ghost" data-delcustom="' + c.id + '">삭제</button></li>';
    }).join('') : '<li><small>아직 만든 태그가 없어요.</small></li>';
  }
  function deleteCustom(id) {
    customTags = customTags.filter(function (c) { return c.id !== id; });
    LS.set('custom', customTags);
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
        LS.set('expanded', Array.from(expanded));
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
          LS.set('expanded', Array.from(expanded));
        }
      } else if (exc) {
        state.inc = state.inc.filter(function (x) { return x !== exc; });
        toggleIn(state.exc, exc);
      } else return;
      state.preset = '';
      commit();
    });
    $('#summary').addEventListener('click', function (e) {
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
      if (t.id === 'selAll') {
        lastResult.res.forEach(function (j) { if (t.checked) selected.add(j.id); else selected.delete(j.id); });
        render();
        return;
      }
      if (t.dataset.sel) { if (t.checked) selected.add(t.dataset.sel); else selected.delete(t.dataset.sel); render(); return; }
      var b = t.closest('button, a');
      if (!b) return;
      if (b.dataset.open) { markOpened([b.dataset.open]); setTimeout(render, 50); return; }
      if (b.dataset.ev) { var id = b.dataset.ev; if (openedEvidence.has(id)) openedEvidence.delete(id); else openedEvidence.add(id); render(); return; }
      if (b.dataset.applied) {
        var a = b.dataset.applied;
        if (marks.applied[a]) delete marks.applied[a]; else marks.applied[a] = todayStr();
        LS.set('applied', marks.applied);
        render();
        return;
      }
      if (b.dataset.hide) {
        var h = b.dataset.hide;
        if (marks.hidden[h]) delete marks.hidden[h]; else marks.hidden[h] = todayStr();
        LS.set('hidden', marks.hidden);
        render();
      }
    });

    $('#btnOpen').addEventListener('click', openTabs);
    $('#btnExcel').addEventListener('click', exportExcel);
    $('#btnMarkApplied').addEventListener('click', function () {
      var now = todayStr();
      selected.forEach(function (id) { marks.applied[id] = now; });
      LS.set('applied', marks.applied);
      toast(selected.size + '건을 지원함으로 표시했어요');
      selected.clear();
      render();
    });
    $('#btnPopupHelpClose').addEventListener('click', function () { $('#popupHelp').classList.add('hidden'); });
    $('#btnUpdate').addEventListener('click', runUpdate);
    $('#btnSettings').addEventListener('click', openSettings);
    $('#btnTokenSave').addEventListener('click', function () {
      var v = $('#token').value.trim();
      LS.set('token', v);
      toast(v ? '토큰을 저장했어요. 이제 ‘지금 업데이트’를 누르면 바로 수집해요' : '토큰을 지웠어요');
    });
    $('#btnClearOpened').addEventListener('click', function () { marks.opened = {}; LS.set('opened', {}); render(); toast('‘열어봄’ 표시를 지웠어요'); });
    $('#btnClearApplied').addEventListener('click', function () {
      if (!confirm('지원함 표시를 모두 지울까요?')) return;
      marks.applied = {}; LS.set('applied', {}); render(); toast('지원함 표시를 지웠어요');
    });
    $('#btnClearHidden').addEventListener('click', function () { marks.hidden = {}; LS.set('hidden', {}); render(); toast('숨긴 공고를 되돌렸어요'); });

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
      customTags.push({ id: 'c' + Date.now().toString(36), label: label, words: words });
      LS.set('custom', customTags);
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
    window.addEventListener('hashchange', function () {
      var s = stateFromHash();
      if (s) { state = normState(Object.assign({}, DEFAULT_STATE, { sort: state.sort }, s)); render(); }
    });
  }

  // ───────────────────────────────── 시작
  // 주소(#…)에 조건이 있으면 그 링크의 조건을, 없으면 지난번 조건을 쓴다
  state = normState(Object.assign({}, DEFAULT_STATE, stateFromHash() || LS.get('state', {})));
  bind();
  loadData(false);
})();
