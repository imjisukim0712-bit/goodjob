/*
 * 공고 분류 규칙 (장르 / 플랫폼 / 기획 직무 / 기타)
 *
 * - 태그는 parent로 계층을 이룬다. 상위 태그(예: 캐주얼)를 포함하면 하위 태그(방치형, 퍼즐 …)가 붙은 공고도 모두 포함된다.
 * - terms: 정규식 문자열 (대소문자 무시, 줄 단위 ^$ 가능). 공고의 제목/키워드/본문/대표게임/회사명에서 찾는다.
 * - genres / devices: 게임잡이 공고에 붙여 둔 장르·디바이스 값과 직접 연결한다.
 * - only: 특정 출처에서만 찾을 때 (예: 기획 외 직무는 제목에서만 판단).
 *
 * 근거마다 강도가 있다.
 *   3: 제목·키워드에 있음
 *   2: 본문(담당업무·자격요건)에 있음 / 게임잡 장르·디바이스로 하나만 선택됨   (직무 태그는 본문이 1)
 *   1: 대표게임·회사명·본문 속 회사소개에 있음 / 게임잡 장르·디바이스를 여러 개 선택함
 * 화면의 '매칭 범위'는 가장 강한 근거가 엄격(3) · 보통(2↑) · 넓게(1↑)인지로 거른다.
 * 정렬용 점수(score)는 출처별 최고 강도의 합이다.
 *
 * 분류 규칙만 고치면 다시 수집할 필요 없이 사이트에 바로 반영된다.
 */
(function (root) {
  'use strict';

  var GROUPS = [
    { id: 'genre', label: '장르' },
    { id: 'platform', label: '플랫폼' },
    { id: 'role', label: '기획 직무' },
    { id: 'etc', label: '기타' },
    { id: 'custom', label: '내 태그' },
  ];

  var NB = '(?<![a-z0-9])'; // 영문 단어 경계 (앞)
  var NA = '(?![a-z0-9])'; // 영문 단어 경계 (뒤)
  var CASUAL = '캐[주쥬]얼(?!\\s*(한|하게|복장|차림|웨어|룩|데이))';

  var TAGS = [
    // ───────────── 장르
    { id: 'casual', group: 'genre', label: '캐주얼', genres: ['Casual'],
      terms: [CASUAL, '(?<!business\\s?)casual'] },
    { id: 'idle', parent: 'casual', label: '방치형',
      terms: ['방치형', '방치\\s?(rpg|게임|장르|요소|성장|플레이)', NB + 'idle' + NA, '클리커', 'clicker', NB + 'afk' + NA] },
    { id: 'growth', parent: 'casual', label: '키우기',
      terms: ['키우기', '키우는\\s?게임', '육성\\s?시뮬'] },
    { id: 'defense', parent: 'casual', label: '디펜스',
      terms: ['디펜스', 'defen[cs]e', '운빨', '랜덤\\s?다이스', '타워\\s?디펜스'] },
    { id: 'puzzle', parent: 'casual', label: '퍼즐',
      bodyTerms: ['퍼즐\\s?(게임|장르|류|rpg|어드벤처)', '매치\\s?-?3', 'match\\s?-?3', '3\\s?매치', '쓰리\\s?매치', 'puzzle\\s?game'],
      terms: ['퍼즐', 'puzzle', '매치\\s?-?3', 'match\\s?-?3', '3\\s?매치', '쓰리\\s?매치', '애니팡', '프렌즈\\s?팝',
        '로얄\\s?매치', 'royal\\s?match', '캔디\\s?크러[시쉬]', '블록\\s?블라스트'] },
    { id: 'merge', parent: 'casual', label: '머지',
      terms: ['머지(?!\\s?않)', NB + 'merge' + NA] },
    { id: 'hyper', parent: 'casual', label: '하이퍼·하이브리드 캐주얼',
      terms: ['하이퍼\\s?' + CASUAL, 'hyper\\s?-?casual', '하이브리드\\s?' + CASUAL, 'hybrid\\s?-?casual', '하캐'] },
    { id: 'arcade', parent: 'casual', label: '아케이드·러너·파티', genres: ['Arcade'],
      bodyTerms: ['아케이드\\s?(게임|장르)', 'arcade\\s?game', '러너\\s?(게임|장르)', '파티\\s?게임', '쿠키런'],
      terms: ['아케이드', 'arcade', '러너', NB + 'runner' + NA, '파티\\s?게임', '쿠키런', NB + 'io\\s?게임'] },
    { id: 'rhythm', parent: 'casual', label: '리듬·음악',
      bodyTerms: ['리듬\\s?(게임|액션|장르)', 'rhythm\\s?game', '음악\\s?게임', '댄스\\s?게임', '디제이맥스', 'djmax'],
      terms: ['리듬', 'rhythm', '음악\\s?게임', '오디션', '댄스\\s?게임', '디제이맥스', 'djmax'] },
    { id: 'life', parent: 'casual', label: '꾸미기·힐링·라이프',
      bodyTerms: ['꾸미기', '드레스\\s?업', 'dress\\s?-?up', '코디\\s?게임', '패션\\s?게임', '라이프\\s?시뮬', '힐링\\s?(게임|장르)',
        '농장\\s?(게임|경영)', '카페\\s?(경영|게임)', 'cozy\\s?game'],
      terms: ['꾸미기', '인테리어', '드레스\\s?업', 'dress\\s?-?up', '코디\\s?(게임|기획)', '패션\\s?게임', '라이프\\s?(시뮬|스타일)',
        '힐링', '농장', '카페\\s?(경영|게임)', NB + 'cozy' + NA] },
    { id: 'boardgame', parent: 'casual', label: '보드게임',
      terms: ['보드\\s?게임', 'board\\s?game', '주사위\\s?게임', '부루마불'] },

    { id: 'rpg', group: 'genre', label: 'RPG', genres: ['RPG'],
      terms: ['rpg', '알피지', '롤플레잉', 'role\\s?-?playing'] },
    { id: 'mmorpg', parent: 'rpg', label: 'MMORPG',
      terms: [NB + 'mmo', '엠엠오'] },
    { id: 'collect', parent: 'rpg', label: '수집형',
      terms: ['수집형', '수집\\s?rpg', '가챠', 'gacha', '캐릭터\\s?수집'] },
    { id: 'subculture', parent: 'rpg', label: '서브컬처',
      terms: ['서브\\s?컬[처쳐]', 'sub\\s?-?culture', '미소녀', '애니\\s?풍', '미연시'] },
    { id: 'arpg', parent: 'rpg', label: '액션 RPG',
      terms: ['액션\\s?rpg', NB + 'arpg', '핵\\s?앤\\s?슬래시', 'hack\\s?(and|&|n)\\s?slash', '소울\\s?라이크', 'souls\\s?-?like'] },
    { id: 'turnbased', parent: 'rpg', label: '턴제·전략 RPG',
      terms: ['턴제', '턴\\s?방식', 'turn\\s?-?based', NB + 'srpg', '전략\\s?rpg'] },
    { id: 'openworld', parent: 'rpg', label: '오픈월드',
      terms: ['오픈\\s?월드', 'open\\s?-?world'] },

    { id: 'strategy', group: 'genre', label: '전략·시뮬레이션', terms: [] },
    { id: 'slg', parent: 'strategy', label: 'SLG·전략',
      terms: [NB + 'slg' + NA, '전략\\s?(게임|시뮬레이션|시뮬|장르)', NB + '4x' + NA, NB + 'rts' + NA, '실시간\\s?전략', '국가\\s?(전쟁|경영)',
        '삼국지', '워\\s?게임', 'war\\s?game'] },
    { id: 'card', parent: 'strategy', label: '카드·덱빌딩',
      terms: ['카드\\s?(게임|배틀)', '덱\\s?빌딩', 'deck\\s?-?build', NB + '[tc]cg' + NA] },
    { id: 'sng', parent: 'strategy', label: 'SNG', genres: ['SNG'],
      terms: [NB + 'sng' + NA, '소셜\\s?(네트워크\\s?)?게임'] },
    { id: 'tycoon', parent: 'strategy', label: '경영·타이쿤',
      terms: ['타이쿤', 'tycoon', '경영\\s?(시뮬|게임|장르)', '매니지먼트\\s?게임'] },
    { id: 'simulation', parent: 'strategy', label: '시뮬레이션', genres: ['Simulation'],
      terms: ['시뮬레이션\\s?(게임|장르)', '(육성|생활|연애|비행|드라이빙)\\s?시뮬', 'simulation\\s?game', NB + 'sim\\s?game'] },

    { id: 'action', group: 'genre', label: '액션·슈팅',
      terms: ['액션\\s?(게임|어드벤처|장르)', 'action\\s?-?(game|adventure)'] },
    { id: 'shooter', parent: 'action', label: 'FPS·TPS·슈팅', genres: ['Shooting'],
      terms: [NB + 'fps' + NA, NB + 'tps' + NA, '(?<!트러블\\s?)슈팅', '(?<!trouble\\s?)shoot(er|ing)', '건\\s?액션', '총기'] },
    { id: 'battleroyale', parent: 'action', label: '배틀로얄',
      terms: ['배틀\\s?로[얄열얠]', 'battle\\s?-?royale?', '배틀\\s?그라운드', 'battlegrounds', NB + 'pubg'] },
    { id: 'survival', parent: 'action', label: '서바이벌·익스트랙션',
      terms: ['익스트랙션', 'extraction\\s?(shooter|game)', '서바이벌', 'survival', '생존\\s?(게임|장르|액션|크래프트)', '크래프팅', 'crafting'] },
    { id: 'moba', parent: 'action', label: 'MOBA·AOS',
      terms: [NB + 'moba' + NA, NB + 'aos' + NA, '리그\\s?오브\\s?레전드', '도타'] },
    { id: 'fighting', parent: 'action', label: '대전·격투',
      terms: ['격투', '대전\\s?(액션|게임)', 'fighting\\s?game', '철권'] },
    { id: 'roguelike', parent: 'action', label: '로그라이크',
      terms: ['로그\\s?라이[크트]', 'rogue\\s?-?li(ke|te)', '뱀서', '뱀파이어\\s?서바이버', 'vampire\\s?survivors?', '탕탕\\s?특공대', '궁수의\\s?전설'] },

    { id: 'sports', group: 'genre', label: '스포츠·레이싱', terms: [] },
    { id: 'sport', parent: 'sports', label: '스포츠',
      terms: ['(?<![e이]-?\\s?)스포츠(?!\\s?(센터|카))', 'sports?\\s?game', '야구', '축구', '농구', '골프', '배구', '테니스', '풋볼',
        'football', 'baseball', 'soccer', NB + 'golf', NB + 'fifa' + NA] },
    { id: 'racing', parent: 'sports', label: '레이싱',
      terms: ['레이싱', 'racing', '카트\\s?라이더', 'kart\\s?rider', '드리프트'] },
    { id: 'fishing', parent: 'sports', label: '낚시',
      terms: ['낚시', 'fishing'] },

    { id: 'casino', group: 'genre', label: '카지노·웹보드', terms: [] },
    { id: 'socialcasino', parent: 'casino', label: '소셜카지노·슬롯',
      terms: ['카지노', 'casino', '슬롯\\s?(머신|게임)', 'slot\\s?(machine|game)'] },
    { id: 'webboard', parent: 'casino', label: '웹보드 (고스톱·포커)',
      terms: ['웹\\s?보드', '고스톱', '맞고', '섯다', '포커', 'poker', '홀덤', "hold'?em", '바둑', '마작', '윷놀이', '훌라'] },

    { id: 'story', group: 'genre', label: '스토리·어드벤처',
      terms: ['어드벤처', 'adventure', '비주얼\\s?노벨', 'visual\\s?novel', '인터랙티브\\s?(드라마|스토리|무비|픽션|노벨)', '미연시',
        '추리\\s?게임', '방탈출', '스토리\\s?게임', '선택지\\s?(게임|기반)'] },

    { id: 'newtech', group: 'genre', label: '메타버스·블록체인·XR', terms: [] },
    { id: 'metaverse', parent: 'newtech', label: '메타버스·UGC', genres: ['메타버스'],
      terms: ['메타버스', 'metaverse', '로블록스', 'roblox', '제페토', 'zepeto', NB + 'ugc' + NA] },
    { id: 'blockchain', parent: 'newtech', label: '블록체인·P2E', genres: ['블록체인'],
      terms: ['블록체인', 'blockchain', NB + 'p2e' + NA, NB + 'nft' + NA, NB + 'web3' + NA, '웹3'] },
    { id: 'xr', parent: 'newtech', label: 'VR·AR', genres: ['VR·AR'],
      terms: [NB + 'vr' + NA, NB + 'xr' + NA, NB + 'ar' + NA, '가상\\s?현실', '증강\\s?현실', '메타\\s?퀘스트'] },

    // ───────────── 플랫폼
    { id: 'mobile', group: 'platform', label: '모바일', devices: ['모바일게임'],
      terms: ['모바일', 'mobile', NB + 'ios' + NA, '안드로이드', 'android'] },
    { id: 'pc', group: 'platform', label: 'PC·온라인', devices: ['온라인PC게임'],
      terms: [NB + 'pc\\s?(게임|온라인|플랫폼|버전|mmo)', '온라인\\s?게임', '스팀', NB + 'steam' + NA] },
    { id: 'console', group: 'platform', label: '콘솔', devices: ['콘솔게임'],
      terms: ['콘솔', 'console', NB + 'ps[45]' + NA, '플레이\\s?스테이션', 'playstation', 'xbox', '엑스박스', '닌텐도', 'nintendo'] },
    { id: 'multiplatform', group: 'platform', label: '멀티·크로스플랫폼', devices: ['멀티플랫폼게임'],
      terms: ['멀티\\s?플랫폼', 'multi\\s?-?platform', '크로스\\s?플랫폼', 'cross\\s?-?platform'] },
    { id: 'web', group: 'platform', label: '웹·HTML5', devices: ['웹게임'],
      terms: ['웹\\s?게임', 'html5', '브라우저\\s?게임', '인스턴트\\s?게임'] },

    // ───────────── 기획 직무 (제목·키워드 위주, 본문은 1점)
    // 한 사람에게 기획·개발·AI 활용 등 여러 역량을 요구하는 포지션 (AI 네이티브 PD, AI 프로덕트 빌더, 제너럴 기획 등)
    // scraper/gamejob.py의 EXTRA_TITLE_RE와 맞춰 둘 것 (다른 직종에서 이 포지션만 골라 수집)
    { id: 'generalist', group: 'role', label: '제너럴리스트·AI 빌더',
      terms: ['제너럴', 'generalist', '올라운드', 'all\\s?-?round', '풀\\s?스택', 'full\\s?-?stack',
        '(?<!(레벨|월드|맵)\\s?)빌더', '(?<!(level|world|map)\\s?)builder',
        NB + 'ai\\s?-?(native|네이티브|활용|기반|first|퍼스트|product|프로덕트)',
        '(product|프로덕트)\\s?(engineer|엔지니어|builder|빌더|owner|오너)',
        NB + 'ai\\s?(game|게임)\\s?(director|디렉터|pd|기획|디자이너|designer|개발자|maker|메이커|크리에이터|creator)',
        '1인\\s?(개발|기획|게임|제작)', '바이브\\s?코딩', 'vibe\\s?-?cod', '프로토타이퍼', 'prototyper'],
      // 본문 근거는 직무 태그 규칙대로 1점(넓게에서만)
      bodyTerms: ['ai\\s?(코딩|coding)', '바이브\\s?코딩', 'vibe\\s?-?cod', NB + '(cursor|claude\\s?code|codex|copilot|windsurf)' + NA,
        '기획(부터|에서)\\s?.{0,12}(개발|구현|제작|출시)까지', '(직접|스스로)\\s?(구현|프로토타이핑|코딩)', '1인\\s?(개발|제작)',
        '제너럴리스트', 'generalist', NB + 'ai\\s?-?(native|네이티브)',
        '(ai|llm|생성형\\s?ai)\\s?(를\\s?|을\\s?)?(기반|활용)(으로|한|하여|해)?\\s?(게임\\s?)?(개발|제작|프로토타입|프로토타이핑|구현)',
        '프로토타입(을)?\\s?(직접\\s?)?(제작|구현|개발)'] },
    { id: 'system', group: 'role', label: '시스템 기획',
      terms: ['시스템\\s?(기획|디자인|디자이너|설계)', 'system\\s?design', '^시스템$'] },
    { id: 'content', group: 'role', label: '콘텐츠 기획',
      terms: ['[콘컨]텐[츠트]\\s?(기획|디자인|디자이너|설계)', 'contents?\\s?design', '^[콘컨]텐츠$'] },
    { id: 'combat', group: 'role', label: '전투 기획',
      terms: ['전투', 'combat', '스킬\\s?기획', '보스\\s?(기획|패턴)', '몬스터\\s?(기획|패턴)'] },
    { id: 'level', group: 'role', label: '레벨·월드 기획',
      terms: ['레벨\\s?(기획|디자인|디자이너)', 'level\\s?design', '맵\\s?(기획|디자인)', '월드\\s?(기획|디자인|디자이너)',
        'world\\s?(contents\\s?)?design', '필드\\s?기획', '던전\\s?기획', '^레벨$'] },
    { id: 'balance', group: 'role', label: '밸런스·수치 기획',
      terms: ['밸런[스싱]', 'balanc', '수치\\s?(기획|설계)', '데이터\\s?기획', '경제\\s?(기획|설계|시스템)', '재화\\s?(설계|밸런스)',
        '테이블\\s?(기획|설계)'] },
    { id: 'narrative', group: 'role', label: '시나리오·세계관',
      terms: ['시나리오', '내러티브', 'narrative', '세계관', '스토리\\s?(기획|작가|라이터)', '퀘스트', 'quest', '캐릭터\\s?설정',
        '^스토리$', '라이터', 'writer'] },
    { id: 'bm', group: 'role', label: 'BM·유료화',
      terms: [NB + 'bm' + NA, '유료화', '수익화', '비즈니스\\s?모델', '과금', '상품\\s?기획', 'monetiz', '패키지\\s?(기획|상품)', '인앱'] },
    { id: 'live', group: 'role', label: '라이브·이벤트 기획',
      terms: ['라이브\\s?(서비스|옵스|ops|운영|기획)', 'live\\s?-?ops', 'live\\s?service', '이벤트\\s?기획', '운영\\s?기획', '업데이트\\s?기획'] },
    { id: 'uiux', group: 'role', label: 'UI·UX 기획',
      terms: [NB + 'ui' + NA, NB + 'ux' + NA, '인터페이스\\s?기획'] },
    { id: 'pm', group: 'role', label: 'PM·PD·디렉터',
      terms: [NB + 'p[md]' + NA, '프로듀서', 'producer', '디렉터', 'director', '프로젝트\\s?(매니저|관리|매니징)', '일정\\s?관리'] },
    { id: 'tech', group: 'role', label: '연출·스크립트·테크니컬',
      terms: ['연출', '스크립트', 'script', '테크니컬', 'technical\\s?design', '블루프린트', 'blueprint', '툴\\s?기획', '컷신',
        'cutscene', '시네마틱'] },
    { id: 'analytics', group: 'role', label: '데이터 분석·지표',
      terms: ['데이터\\s?분석', '지표\\s?분석', '로그\\s?분석', 'analyst', 'analytics', 'a/?b\\s?테스트', '통계'] },

    // ───────────── 기타
    { id: 'nonplan', group: 'etc', label: '기획 외 직무 (QA·사운드·아트·마케팅·강사 등)', only: ['title'],
      terms: [NB + 'qa' + NA, '테스터', 'tester', '사운드', NB + 'sound', '마케터', '마케팅', 'marketing', '강사', '교육생', '부트캠프',
        '교육\\s?과정', '국비', '연수생', '프로그래머', 'programmer', '원화', '모델러', '애니메이터', '번역', '로컬라이[제징]', 'locali[sz]', NB + 'cs' + NA,
        '보이스', '성우', '영상', '아티스트', NB + 'artist', 'ui\\s?/?\\s?ux\\s?디자이너', 'ui\\s?디자이너', NB + 'gm' + NA,
        '운영\\s?(담당|매니저)', '클라이언트', '서버\\s?(개발|프로그래머)', NB + 'vfx' + NA, '이펙[트터]', NB + 'ta' + NA,
        '테크니컬\\s?아티스트', '스토리\\s?보더', '일러스트'] },
    { id: 'newbie', group: 'etc', label: '제목에 신입 명시', only: ['title'],
      terms: ['신입', '주니어', 'junior', '인턴', 'intern'] },
  ];

  // ───────────────────────────────── 매칭 엔진
  var SOURCES = {
    title: { label: '제목', weight: 3 },
    keywords: { label: '키워드', weight: 3 },
    body: { label: '본문', weight: 2 },
    intro: { label: '본문(회사소개)', weight: 1 },
    genre: { label: '게임잡 장르', weight: 2 },
    device: { label: '게임잡 디바이스', weight: 2 },
    games: { label: '대표게임', weight: 1 },
    company: { label: '회사명', weight: 1 },
  };
  var ROLE_WEIGHTS = { body: 1, intro: 0, games: 0, company: 0, genre: 0, device: 0 };
  var IGNORE_GENRES = { '기타': 1, '관련없음': 1 };

  function escapeRe(s) {
    return String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }

  function compileTag(tag) {
    var res = [];
    (tag.terms || []).forEach(function (t) {
      try { res.push(new RegExp(t, 'im')); } catch (e) { /* 지원하지 않는 정규식은 건너뜀 */ }
    });
    (tag.words || []).forEach(function (w) {
      w = String(w).trim();
      if (w) res.push(new RegExp(escapeRe(w).replace(/\s+/g, '\\s?'), 'im'));
    });
    return res;
  }

  /** 사용자가 만든 태그({id,label,words:[]})를 포함한 전체 태그 목록과 인덱스를 만든다. */
  function build(customTags) {
    var tags = TAGS.concat((customTags || []).map(function (c) {
      return { id: c.id, group: 'custom', label: c.label, words: c.words || [], custom: true };
    }));
    var byId = {};
    tags.forEach(function (t) {
      t.res = compileTag(t);
      t.bodyRes = t.bodyTerms ? compileTag({ terms: t.bodyTerms }) : t.res;
      t.children = [];
      byId[t.id] = t;
    });
    tags.forEach(function (t) {
      if (t.parent && byId[t.parent]) {
        byId[t.parent].children.push(t);
        t.group = byId[t.parent].group;
      }
    });
    return { groups: GROUPS, tags: tags, byId: byId, sources: SOURCES };
  }

  function snippet(text, m) {
    var i = m.index, s = Math.max(0, i - 18), e = Math.min(text.length, i + m[0].length + 18);
    return (s > 0 ? '…' : '') + text.slice(s, e).replace(/\s+/g, ' ') + (e < text.length ? '…' : '');
  }

  // 본문에서 복리후생 줄은 버리고, 회사 소개(대표작·출시작) 줄은 '본문(회사소개)' 1점으로 낮춘다.
  var PERK_LINE = /(복지|복리|휴가|건강\s?검진|마사지|안마|헬스|피트니스|식대|식비|간식|중식|석식|조식|유연\s?근무|재택|근무\s?시간|리프레[시쉬]|동호회|경조|포인트|사내\s?(카페|식당|어린이집)|라이프\s?스타일|출퇴근|통근|셔틀|연봉|인센티브|성과급|보험|대출|주차|도서\s?구입|자기\s?계발|어린이집|명절|생일|선물|기념품|휴게|수면실|업무\s?리듬|룸\s?운영)/;
  var INTRO_LINE = /(대표\s?(게임|작)|출시하였|출시했|출시한|서비스\s?중인|서비스하고|개발한\s|선보인|누적\s?(다운로드|매출)|회사\s?소개|기업\s?소개|저희는|우리는)/;

  function splitBody(body) {
    var main = [], intro = [];
    String(body || '').split('\n').forEach(function (ln) {
      if (PERK_LINE.test(ln)) return;
      (INTRO_LINE.test(ln) ? intro : main).push(ln);
    });
    return { main: main.join('\n'), intro: intro.join('\n') };
  }

  function sourcesOf(job) {
    var body = splitBody(job.body);
    var genres = (job.genres || []).filter(function (g) { return !IGNORE_GENRES[g]; });
    var devices = (job.devices || []).filter(function (g) { return !IGNORE_GENRES[g]; });
    return {
      title: job.title || '',
      keywords: (job.keywords || []).join('\n'),
      body: body.main,
      intro: body.intro,
      games: (job.games || []).join('\n'),
      company: job.company || '',
      genres: genres,
      devices: devices,
    };
  }

  /**
   * 공고 하나를 분류한다.
   * 반환: { tagId: { score, ev: [{src, label, text, w}] } }  (상위 태그 점수는 하위 태그 근거를 합쳐 계산)
   */
  function classify(job, tax) {
    var src = job._src || (job._src = sourcesOf(job));
    var direct = {};
    tax.tags.forEach(function (tag) {
      var isRole = tag.group === 'role';
      var ev = [];
      var textSources = tag.only || ['title', 'keywords', 'body', 'intro', 'games', 'company'];
      textSources.forEach(function (s) {
        var text = src[s];
        if (!text) return;
        var w = isRole && s in ROLE_WEIGHTS ? ROLE_WEIGHTS[s] : SOURCES[s].weight;
        if (!w) return;
        var res = s === 'body' || s === 'intro' ? tag.bodyRes : tag.res;
        for (var i = 0; i < res.length; i++) {
          var m = res[i].exec(text);
          if (m) {
            ev.push({ src: s, label: SOURCES[s].label, text: s === 'body' || s === 'intro' ? snippet(text, m) : m[0], w: w });
            break;
          }
        }
      });
      if (tag.genres && !tag.only) {
        tag.genres.forEach(function (g) {
          if (src.genres.indexOf(g) >= 0) {
            ev.push({ src: 'genre', label: SOURCES.genre.label, text: g, w: src.genres.length === 1 ? 2 : 1 });
          }
        });
      }
      if (tag.devices && !tag.only) {
        tag.devices.forEach(function (d) {
          if (src.devices.indexOf(d) >= 0) {
            ev.push({ src: 'device', label: SOURCES.device.label, text: d, w: src.devices.length === 1 ? 2 : 1 });
          }
        });
      }
      if (ev.length) direct[tag.id] = ev;
    });

    // 상위 태그: 자신 + 하위 태그 근거를 출처별 최고점으로 합산
    var out = {};
    function collect(tag) {
      var ev = (direct[tag.id] || []).slice();
      tag.children.forEach(function (c) {
        var r = collect(c);
        if (r) r.ev.forEach(function (e) { ev.push(e); });
      });
      if (!ev.length) return null;
      var best = {};
      ev.forEach(function (e) { if (!best[e.src] || best[e.src] < e.w) best[e.src] = e.w; });
      var score = 0, max = 0;
      Object.keys(best).forEach(function (k) { score += best[k]; if (best[k] > max) max = best[k]; });
      var r = { score: score, max: max, ev: ev, direct: !!direct[tag.id] };
      out[tag.id] = r;
      return r;
    }
    tax.tags.forEach(function (t) { if (!t.parent) collect(t); });
    return out;
  }

  var api = { GROUPS: GROUPS, TAGS: TAGS, SOURCES: SOURCES, build: build, classify: classify };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.GJ_TAXONOMY = api;
})(this);
