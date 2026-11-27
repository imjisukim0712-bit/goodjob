// 사이트 설정. 저장소를 옮기면 repo만 바꾸면 된다.
window.GOODJOB_CONFIG = {
  repo: 'imjisukim0712-bit/goodjob', // GitHub 저장소 (owner/name) — '지금 업데이트' 버튼이 이 저장소의 워크플로를 실행한다
  branch: 'main',
  workflow: 'update.yml', // .github/workflows/ 아래 파일 이름
  dataPath: 'site/data/jobs.json', // 저장소 안의 데이터 경로 (업데이트 직후 최신 데이터를 바로 읽을 때 사용)
};
