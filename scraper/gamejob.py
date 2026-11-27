#!/usr/bin/env python3
"""게임잡(gamejob.co.kr) 직종별 채용공고 수집기.

표준 라이브러리만 사용한다 (GitHub Actions에서 설치 없이 실행).

    python scraper/gamejob.py --out site/data/jobs.json --trigger manual

- 목록: 직종 '게임기획'(duty=9) 공고 전체를 한 번에 받는다 (pagesize=1000).
- 상세: 공고마다 상세 페이지 + 담당업무/자격조건 본문을 받는다.
  이전 jobs.json에 있던 공고는 REFRESH_DAYS 동안 상세를 다시 받지 않는다.
- 분류(장르/직무 태그)는 사이트(site/taxonomy.js)에서 브라우저가 한다.
  그래서 분류 규칙을 바꿔도 다시 수집할 필요가 없다.
"""
from __future__ import annotations

import argparse
import concurrent.futures as cf
import html
import json
import re
import sys
import time
import urllib.parse
import urllib.request
from datetime import datetime, timedelta, timezone
from pathlib import Path

BASE = "https://www.gamejob.co.kr"
KST = timezone(timedelta(hours=9))
UA = "Mozilla/5.0 (compatible; goodjob-bot/1.0; personal job-search helper)"

# 게임잡 직종 코드 (게임제작 > 게임기획 = 9). 이 직종은 공고 전체를 받는다.
DUTIES = {"9": "게임기획"}

# 다른 직종에서는 '제너럴리스트·AI 빌더' 성격의 공고만 제목으로 골라 받는다.
# (AI Product Builder, AI 프로덕트 엔지니어처럼 기획·개발을 함께 요구하는 포지션이 사업기획·게임AI 개발 등에 올라오기 때문)
# site/taxonomy.js의 'generalist' 태그와 맞춰 둘 것.
EXTRA_DUTIES = {
    "1": "게임개발(클라이언트)", "2": "게임개발(모바일)", "3": "게임AI 개발", "12": "플랫폼 개발",
    "15": "플랫폼 기획", "25": "사업기획(국내)", "26": "사업기획(해외)", "27": "전략기획",
}
EXTRA_TITLE_RE = re.compile(
    r"제너럴|generalist|올라운드|all-?round|빌더|builder"
    r"|(?<![a-z0-9])ai\s?-?(native|네이티브|활용|기반|first|퍼스트|product|프로덕트)"
    r"|(product|프로덕트)\s?(engineer|엔지니어|builder|빌더|owner|오너)"
    r"|(?<![a-z0-9])ai\s?(game|게임)\s?(director|디렉터|pd|기획|디자이너|designer|개발자|maker|메이커|크리에이터|creator)"
    r"|1인\s?(개발|기획|게임|제작)|바이브\s?코딩|vibe\s?-?cod|프로토타이퍼|prototyper",
    re.I,
)
# 연구직, 아트·QA·운영 직무는 'AI 활용'이 붙어 있어도 제외
EXTRA_EXCLUDE_RE = re.compile(
    r"research|연구|scientist|postdoc|박사후|(레벨|월드|맵)\s?빌더"
    r"|원화|일러스트|애니메이터|모델러|아티스트|artist|품질|(?<![a-z])qa(?![a-z])|운영",
    re.I,
)

REFRESH_DAYS = 7      # 이미 받은 공고의 상세를 다시 받는 주기
WORKERS = 4           # 동시 요청 수 (사이트 부담을 줄이려고 작게 둔다)
BODY_LIMIT = 6000     # 본문 텍스트 최대 길이 (분류용)


# ---------------------------------------------------------------- HTTP
def fetch(url: str, data: dict | None = None, retries: int = 3) -> str:
    body = urllib.parse.urlencode(data).encode() if data is not None else None
    headers = {"User-Agent": UA, "Accept-Language": "ko-KR,ko;q=0.9"}
    if data is not None:
        headers["X-Requested-With"] = "XMLHttpRequest"
        headers["Content-Type"] = "application/x-www-form-urlencoded; charset=UTF-8"
    last = None
    for attempt in range(retries):
        try:
            req = urllib.request.Request(url, data=body, headers=headers)
            with urllib.request.urlopen(req, timeout=30) as res:
                return res.read().decode("utf-8", errors="replace")
        except Exception as e:  # noqa: BLE001 - 네트워크 오류는 재시도
            last = e
            time.sleep(1.5 * (attempt + 1))
    raise RuntimeError(f"요청 실패: {url} ({last})")


# ---------------------------------------------------------------- 텍스트 유틸
TAG_RE = re.compile(r"<[^>]+>")
WS_RE = re.compile(r"\s+")


def text_of(fragment: str) -> str:
    fragment = re.sub(r"(?is)<(script|style)\b.*?</\1>", " ", fragment)
    fragment = re.sub(r"(?i)<br\s*/?>|</(p|div|li|tr|h\d)>", "\n", fragment)
    t = html.unescape(TAG_RE.sub(" ", fragment))
    lines = [WS_RE.sub(" ", ln).strip() for ln in t.split("\n")]
    return "\n".join(ln for ln in lines if ln)


def split_list(s: str | None) -> list[str]:
    if not s:
        return []
    return [x.strip() for x in re.split(r"[,，]", s) if x.strip() and x.strip() != "-"]


# ---------------------------------------------------------------- 목록
CAREER_RE = re.compile(r"경력|신입")
EDU_RE = re.compile(r"학력|졸|대학|석사|박사")
EMPLOY_RE = re.compile(r"정규|계약|인턴|프리랜서|아르바이트|교육생|병역|파견|위촉")
PLATFORM_RE = re.compile(r"게임|관련없음")
SIDO = "서울|경기|인천|부산|대구|대전|광주|울산|세종|강원|충북|충남|전북|전남|경북|경남|제주|전국|해외"
REGION_RE = re.compile(rf"(^|[\s,])({SIDO})([\s,>]|$)")


def parse_list(page: str) -> list[dict]:
    items = []
    for row in re.findall(r"<tr>(.*?)</tr>", page, re.S):
        m = re.search(r'GI_Read/View\?GI_No=(\d+)"[^>]*>\s*<strong>(.*?)</strong>', row, re.S)
        if not m:
            continue
        gi_no, title = m.group(1), text_of(m.group(2))
        co = re.search(r'<div class="company[^"]*">.*?<strong>(.*?)</strong>', row, re.S)
        info_html = re.search(r'<p class="info">(.*?)</p>', row, re.S)
        spans = [text_of(s) for s in re.findall(r"<span>(.*?)</span>", info_html.group(1), re.S)] if info_html else []
        item = {"id": gi_no, "title": title, "company": text_of(co.group(1)) if co else ""}
        for s in spans:  # 순서가 바뀌는 경우가 있어 패턴으로 구분한다
            if "career" not in item and CAREER_RE.search(s):
                item["career"] = s
            elif "edu" not in item and EDU_RE.search(s):
                item["edu"] = s
            elif "employ" not in item and EMPLOY_RE.search(s) and not PLATFORM_RE.search(s):
                item["employ"] = s
            elif "region" not in item and REGION_RE.search(s):
                item["region"] = s
            elif "platformShort" not in item and PLATFORM_RE.search(s):
                item["platformShort"] = s
        d = re.search(r'<span class="date">(.*?)</span>', row, re.S)
        item["deadline"] = text_of(d.group(1)) if d else ""
        items.append(item)
    return items


def fetch_list(duty: str) -> list[dict]:
    page = fetch(
        f"{BASE}/Recruit/_GI_Job_List/",
        {
            "condition[duty]": duty,
            "condition[menucode]": "duty",
            "page": "1",
            "pagesize": "1000",
            "order": "3",   # 등록일순
            "tabcode": "1",  # 전체
            "direct": "0",
        },
    )
    total = re.search(r'totalJobcnt">\((\d[\d,]*)\)', page)
    items = parse_list(page)
    if total:
        expected = int(total.group(1).replace(",", ""))
        print(f"[목록] duty={duty} 사이트 표기 {expected}건 / 파싱 {len(items)}건", file=sys.stderr)
    return items


# ---------------------------------------------------------------- 상세
def parse_detail(page: str) -> dict:
    def hidden(id_: str) -> str:
        m = re.search(rf'id="{id_}" value="([^"]*)"', page)
        return html.unescape(m.group(1)).strip() if m else ""

    fields = {}
    for k, v in re.findall(
        r'<dt class="recruit-data-title">(.*?)</dt>\s*<dd class="recruit-data-text">(.*?)</dd>', page, re.S
    ):
        k = text_of(k)
        if k not in fields:
            fields[k] = WS_RE.sub(" ", text_of(v)).strip()

    dates = re.findall(r'<p class="date">(\d{4}-\d{2}-\d{2})[^<]*?(등록|수정)</p>', page)
    reg = next((d for d, kind in dates if kind == "등록"), "")
    mod = next((d for d, kind in dates if kind == "수정"), "")
    salary = fields.get("급여", "").replace("연봉검색", "").strip()
    return {
        "parts": split_list(fields.get("모집분야") or hidden("GA_Part")),
        "keywords": split_list(fields.get("키워드")),
        "games": split_list(re.sub(r"\s*등$", "", fields.get("대표게임", ""))),
        "genres": split_list(hidden("GI_Game_Genre")),
        "devices": split_list(hidden("GI_Game_Divice")),
        "careerDetail": fields.get("경력", ""),
        "eduDetail": fields.get("학력", ""),
        "employDetail": fields.get("고용형태", ""),
        "position": fields.get("직급/직책", ""),
        "salary": salary,
        "deadlineDetail": fields.get("마감일", ""),
        "regDate": reg,
        "modDate": mod,
        "regionDetail": hidden("Want_Area_C").replace(">", " > "),
    }


def fetch_body(gi_no: str) -> str:
    parts = []
    for path in ("GI_Read_Comt_Ifrm", "GI_Read_GI_Comment_Ifrm"):
        try:
            t = text_of(fetch(f"{BASE}/Recruit/{path}?gno={gi_no}"))
        except RuntimeError:
            continue
        t = re.sub(r"^채용공고 상세페이지\s*", "", t).strip(" -\n")
        if t:
            parts.append(t)
    return "\n".join(parts)[:BODY_LIMIT]


def fetch_detail(gi_no: str) -> dict:
    d = parse_detail(fetch(f"{BASE}/Recruit/GI_Read/View?GI_No={gi_no}"))
    d["body"] = fetch_body(gi_no)
    return d


# ---------------------------------------------------------------- 날짜
def deadline_date(text: str, today: datetime) -> str | None:
    if "오늘" in text:
        return today.strftime("%Y-%m-%d")
    if "내일" in text:
        return (today + timedelta(days=1)).strftime("%Y-%m-%d")
    m = re.search(r"(\d{1,2})/(\d{1,2})", text)
    if not m:
        return None  # 상시 / 채용시 마감
    month, day = int(m.group(1)), int(m.group(2))
    year = today.year
    if month < today.month - 6:  # 12월에 보는 01/23 마감 → 다음 해
        year += 1
    elif month > today.month + 6:
        year -= 1
    try:
        return datetime(year, month, day).strftime("%Y-%m-%d")
    except ValueError:
        return None


# ---------------------------------------------------------------- 메인
def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", default="site/data/jobs.json")
    ap.add_argument("--trigger", default="manual", help="schedule | manual")
    ap.add_argument("--full", action="store_true", help="캐시 무시하고 상세 전부 다시 받기")
    args = ap.parse_args()

    out = Path(args.out)
    now = datetime.now(KST)
    today = now.strftime("%Y-%m-%d")

    old: dict[str, dict] = {}
    if out.exists() and not args.full:
        try:
            old = {j["id"]: j for j in json.loads(out.read_text("utf-8")).get("jobs", [])}
        except Exception as e:  # noqa: BLE001
            print(f"[경고] 이전 데이터 읽기 실패: {e}", file=sys.stderr)

    listed: dict[str, dict] = {}
    for code, name in DUTIES.items():
        for it in fetch_list(code):
            it.setdefault("duties", [])
            prev = listed.setdefault(it["id"], it)
            if name not in prev["duties"]:
                prev["duties"].append(name)
    if not listed:
        print("[오류] 목록이 비어 있습니다. 사이트 구조가 바뀌었을 수 있습니다.", file=sys.stderr)
        return 1
    extra = 0
    for code, name in EXTRA_DUTIES.items():
        try:
            items = fetch_list(code)
        except RuntimeError as e:
            print(f"[경고] {name} 목록 실패: {e}", file=sys.stderr)
            continue
        for it in items:
            if not EXTRA_TITLE_RE.search(it["title"]) or EXTRA_EXCLUDE_RE.search(it["title"]):
                continue
            it.setdefault("duties", [])
            prev = listed.setdefault(it["id"], it)
            if prev is it:
                extra += 1
            if name not in prev["duties"]:
                prev["duties"].append(name)
    print(f"[목록] 다른 직종에서 제너럴·AI 빌더 공고 {extra}건 추가", file=sys.stderr)

    refresh_before = (now - timedelta(days=REFRESH_DAYS)).strftime("%Y-%m-%d")
    need = [i for i in listed if i not in old or old[i].get("detailFetched", "") < refresh_before]
    print(f"[상세] 전체 {len(listed)}건 중 {len(need)}건 새로 받음", file=sys.stderr)

    details: dict[str, dict] = {}
    failed = 0
    with cf.ThreadPoolExecutor(WORKERS) as ex:
        futs = {ex.submit(fetch_detail, i): i for i in need}
        for n, fut in enumerate(cf.as_completed(futs), 1):
            gi = futs[fut]
            try:
                details[gi] = fut.result()
                details[gi]["detailFetched"] = today
            except Exception as e:  # noqa: BLE001
                failed += 1
                print(f"[경고] {gi} 상세 실패: {e}", file=sys.stderr)
            if n % 50 == 0:
                print(f"  ... {n}/{len(need)}", file=sys.stderr)

    jobs = []
    detail_keys = ("parts", "keywords", "games", "genres", "devices", "careerDetail", "eduDetail",
                   "employDetail", "position", "salary", "deadlineDetail", "regDate", "modDate",
                   "regionDetail", "body", "detailFetched")
    for gi, it in listed.items():
        prev = old.get(gi, {})
        d = details.get(gi) or {k: prev[k] for k in detail_keys if k in prev}
        job = {
            "id": gi,
            "url": f"{BASE}/Recruit/GI_Read/View?GI_No={gi}",
            "title": it["title"],
            "company": it["company"],
            "career": it.get("career") or d.get("careerDetail", ""),
            "edu": it.get("edu") or d.get("eduDetail", ""),
            "region": it.get("region") or d.get("regionDetail", ""),
            "employ": it.get("employ") or d.get("employDetail", ""),
            "deadline": it.get("deadline", ""),
            "deadlineDate": deadline_date(it.get("deadline", ""), now),
            "duties": it["duties"],
            "firstSeen": prev.get("firstSeen", today),
        }
        job.update(d)
        jobs.append(job)

    jobs.sort(key=lambda j: (j.get("regDate") or j["firstSeen"], int(j["id"])), reverse=True)
    # 오늘(KST) 처음 들어온 공고 수. 첫 수집일에는 그날 전부가 '처음'이라 이번 실행에서 새로 생긴 것만 센다.
    since = min((j.get("firstSeen", today) for j in old.values()), default=today)
    if since < today:
        new_today = sum(1 for j in jobs if j["firstSeen"] == today)
    else:
        new_today = sum(1 for gi in listed if old and gi not in old)
    meta = {
        "source": "게임잡",
        "duties": list(DUTIES.values()),
        "extraDuties": list(EXTRA_DUTIES.values()),
        "updatedAt": now.isoformat(timespec="seconds"),
        "trigger": args.trigger,
        "count": len(jobs),
        "newToday": new_today,
        "detailFailed": failed,
    }
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps({"meta": meta, "jobs": jobs}, ensure_ascii=False, separators=(",", ":")), "utf-8")
    print(f"[완료] {len(jobs)}건 저장 → {out} (신규 {meta['newToday']}, 실패 {failed})", file=sys.stderr)
    return 0 if failed < max(5, len(need) // 5) else 2


if __name__ == "__main__":
    sys.exit(main())
