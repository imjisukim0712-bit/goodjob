/* 격자의 '비슷' 판단 기준: 기획 직무마다, 메카닉이 비슷해 한 장르 포트폴리오로 다른 장르에 지원해도 괜찮은 장르 묶음
 * - 같은 직무 안에서 같은 묶음에 든 장르끼리만 '비슷'. 직무가 다르면 비슷으로 치지 않는다
 * - 예) 레벨: MMORPG 와 오픈월드는 같은 묶음(3D 필드, 던전), BM: MMORPG 와 수집형은 다른 묶음(확률형 장비와 거래소, 가챠)
 * - FAMILY 직무(UI·UX, PM, 제너럴리스트, 연출, 데이터 분석)는 장르 영향이 작아 같은 상위 분류(캐주얼, RPG …) 안이면 비슷
 * 고칠 때는 묶음 이름과 장르 태그 id(site/taxonomy.js)만 바꾸면 된다 */
(function () {
  'use strict';
  var GROUPS = {
    system: [
      ['캐주얼 성장 루프 (유닛, 재화, 강화)', ['idle', 'growth', 'defense']],
      ['수집 육성 (캐릭터, 돌파, 가챠 연계)', ['collect', 'subculture', 'turnbased', 'card']],
      ['MMO 성장 (장비, 길드, 거래)', ['mmorpg']],
      ['액션, 오픈월드 성장과 제작', ['arpg', 'openworld', 'survival']],
      ['퍼즐 메타 진행', ['puzzle', 'merge']],
      ['캐주얼 코어 루프', ['hyper', 'arcade']],
      ['경영, 생활 루프', ['sng', 'tycoon', 'life', 'simulation']],
      ['슈팅 성장, 매치', ['shooter', 'battleroyale']],
    ],
    content: [
      ['캐주얼 기간 이벤트, 모드', ['idle', 'growth', 'defense', 'hyper', 'arcade']],
      ['퍼즐 이벤트, 레벨 팩', ['puzzle', 'merge']],
      ['수집형 스테이지, 이벤트', ['collect', 'subculture', 'turnbased', 'card']],
      ['필드, 던전, 레이드', ['mmorpg', 'arpg', 'openworld', 'survival']],
      ['매치 모드', ['shooter', 'battleroyale', 'moba']],
      ['경영, 생활 이벤트', ['sng', 'tycoon', 'life']],
    ],
    combat: [
      ['자동 전투 수치', ['idle', 'growth', 'defense']],
      ['수집형 파티 전투', ['collect', 'subculture', 'turnbased', 'card']],
      ['실시간 액션 PvE (보스 패턴, 몬스터)', ['arpg', 'openworld', 'mmorpg', 'roguelike', 'survival']],
      ['슈팅 전투', ['shooter', 'battleroyale', 'survival']],
      ['대전, AOS', ['fighting', 'moba']],
    ],
    level: [
      ['3D 필드, 던전', ['arpg', 'openworld', 'mmorpg', 'survival', 'roguelike']],
      ['슈팅 맵', ['shooter', 'battleroyale']],
      ['스테이지, 웨이브 구성', ['collect', 'subculture', 'turnbased', 'defense']],
      ['퍼즐 레벨', ['puzzle', 'merge']],
      ['캐주얼 스테이지', ['hyper', 'arcade', 'rhythm']],
    ],
    balance: [
      ['캐주얼 성장, 스테이지 수치', ['idle', 'growth', 'defense']],
      ['수집형 캐릭터 수치', ['collect', 'subculture', 'turnbased', 'card']],
      ['액션 RPG 수치', ['arpg', 'openworld', 'survival', 'roguelike']],
      ['MMO 클래스, 경제', ['mmorpg']],
      ['퍼즐 난이도', ['puzzle', 'merge', 'hyper']],
      ['경영 경제', ['sng', 'tycoon', 'life', 'simulation']],
    ],
    narrative: [
      ['캐릭터 중심 스토리', ['collect', 'subculture', 'turnbased', 'story']],
      ['월드 중심 스토리, 퀘스트', ['arpg', 'openworld', 'mmorpg', 'story']],
    ],
    bm: [
      ['캐주얼 패키지, 패스, 광고', ['idle', 'growth', 'defense']],
      ['광고 중심 BM', ['puzzle', 'merge', 'hyper', 'arcade']],
      ['가챠 BM', ['collect', 'subculture', 'turnbased', 'card']],
      ['MMO 확률형, 거래소', ['mmorpg']],
      ['스킨, 배틀패스', ['shooter', 'battleroyale', 'survival', 'moba']],
      ['경영, 생활 BM', ['sng', 'tycoon', 'life']],
      ['카지노', ['socialcasino', 'webboard']],
    ],
    live: [
      ['캐주얼 라이브', ['idle', 'growth', 'defense', 'puzzle', 'merge', 'hyper', 'arcade']],
      ['수집형 라이브', ['collect', 'subculture', 'turnbased', 'card']],
      ['MMO, 오픈월드 라이브', ['mmorpg', 'arpg', 'openworld']],
      ['경영, 생활 라이브', ['sng', 'tycoon', 'life']],
      ['슈팅 라이브', ['shooter', 'battleroyale', 'survival', 'moba']],
    ],
  };
  var FAMILY = ['uiux', 'pm', 'generalist', 'tech', 'analytics'];

  /** role 직무에서 장르 a 포트폴리오로 장르 b 에 지원해도 괜찮으면 묶음 이름, 아니면 null */
  function group(tax, role, a, b) {
    if (a === b) return null;
    if (FAMILY.indexOf(role) >= 0) {
      var ta = tax.byId[a], tb = tax.byId[b];
      if (ta && tb && ta.parent && ta.parent === tb.parent) return '같은 상위 분류 (' + tax.byId[ta.parent].label + ')';
      return null;
    }
    var list = GROUPS[role] || [];
    for (var i = 0; i < list.length; i++) {
      var ids = list[i][1];
      if (ids.indexOf(a) >= 0 && ids.indexOf(b) >= 0) return list[i][0];
    }
    return null;
  }

  window.GJ_SIMILAR = { GROUPS: GROUPS, FAMILY: FAMILY, group: group };
})();
