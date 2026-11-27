# 작업 규칙

- 사용자에게 하는 답변은 한국어로만 쓴다.
- 작업은 항상 `main` 브랜치에서 하고 `main`에 바로 커밋·푸시한다 (별도 작업 브랜치·PR 만들지 않음).
- `site/data/jobs.json`은 GitHub Actions 봇이 매일 커밋한다. 푸시 전에 `git pull --rebase origin main`.

# 프로젝트 메모

- 게임잡 게임기획 공고 수집·분류 사이트. 구조와 설정은 README.md 참고.
- 분류 규칙: `site/taxonomy.js` (수정 후 `node tests/classify_report.js`로 건수·근거 확인).
- 수집기: `scraper/gamejob.py` (표준 라이브러리만 사용, 설치 없이 Actions에서 실행).
