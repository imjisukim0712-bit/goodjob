// 사이트 설정. 저장소를 옮기면 repo만 바꾸면 된다.
window.GOODJOB_CONFIG = {
  repo: 'imjisukim0712-bit/goodjob', // GitHub 저장소 (owner/name) — '지금 업데이트' 버튼이 이 저장소의 워크플로를 실행한다
  branch: 'main',
  workflow: 'update.yml', // .github/workflows/ 아래 파일 이름
  dataPath: 'site/data/jobs.json', // 저장소 안의 데이터 경로
  // 비밀번호 잠금·기록 동기화·업데이트 버튼을 처리하는 서버 (worker/ 폴더의 Cloudflare Worker). 비우면 잠금 없이 이 브라우저에만 저장
  syncApi: 'https://goodjob-sync.imjisukim0712.workers.dev',
};
