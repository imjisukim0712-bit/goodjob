// 분류 결과 점검용: node tests/classify_report.js [tagId ...]
const T = require('../site/taxonomy.js');
const data = require('../site/data/jobs.json');
const tax = T.build([]);
const jobs = data.jobs.map(j => ({ ...j, _c: T.classify(j, tax) }));
const only = process.argv.slice(2);
const pad = (s, n) => String(s).padEnd(n);
if (!only.length) {
  console.log(pad('tag', 34), '엄격 보통 넓게');
  for (const t of tax.tags) {
    const c = th => jobs.filter(j => j._c[t.id] && j._c[t.id].max >= th).length;
    console.log(pad((t.parent ? '  └ ' : '') + t.label, 34), pad(c(3), 4), pad(c(2), 4), c(1));
  }
} else {
  for (const id of only) {
    const th = Number(process.env.TH || 2);
    const hits = jobs.filter(j => j._c[id] && j._c[id].max >= th);
    console.log(`\n=== ${tax.byId[id].label} (${hits.length}건, ${th}점↑)`);
    for (const j of hits) {
      const r = j._c[id];
      console.log(`- [${r.score}] ${j.title} | ${j.company}`);
      console.log('     ' + r.ev.map(e => `${e.label}:${e.text}`).join(' / ').slice(0, 220));
    }
  }
}
