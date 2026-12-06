// 動画のリンクだけを Markdown に書き足す。サイトのビルドは要らない。
//
//   node tools/video-links.mjs [<サイトの場所>]     （既定は ../angular-deep-dive）
//
// サイトの src/app/data/chapters.json の video（YouTube の ID）を読み、
//   - 章のファイルの頭の行（リポジトリ · 読了 … の行）に「[▶ 動画で見る](…)」
//   - シリーズの README.md の章の行に「[▶ 動画](…)」、シリーズ自体の動画は「全 N 章」の行に「[▶ 動画で見る](…)」
// を付ける。すでに同じリンクがあれば何もしない。video が消えた章からはリンクを外す。
// 出力の形は tools/build.mjs と同じ（build.mjs で作り直しても差分が出ない）。
import fs from 'node:fs';
import path from 'node:path';

const outDir = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const siteDir = path.resolve(process.argv[2] ?? path.join(outDir, '../angular-deep-dive'));
const { series, chapters } = JSON.parse(fs.readFileSync(path.join(siteDir, 'src/app/data/chapters.json'), 'utf8'));
const url = (id) => `https://youtu.be/${id}`;
const LINK = / · \[▶ 動画で見る\]\([^)]*\)/;
const LINK_SHORT = / · \[▶ 動画\]\([^)]*\)/;
let changed = 0;

function update(file, edit) {
  const before = fs.readFileSync(file, 'utf8');
  const after = edit(before.split('\n')).join('\n');
  if (after !== before) { fs.writeFileSync(file, after); changed++; }
}

for (const s of series) {
  const dir = path.join(outDir, s.key);
  if (!fs.existsSync(dir)) { console.log(`フォルダが無い（まだ Markdown にしていないシリーズ）: ${s.key}`); continue; }
  const files = fs.readdirSync(dir);
  const list = chapters.filter((c) => c.series === s.key);
  const fileOf = new Map(list.map((c) => [c.slug, files.find((f) => f.replace(/^\d+-/, '') === `${c.slug}.md`)]));

  for (const c of list) {
    const f = fileOf.get(c.slug);
    if (!f) { console.log(`ファイルが無い: ${s.key}/${c.slug}`); continue; }
    update(path.join(dir, f), (lines) => {
      // 頭の行は「> 要約」の次の、最初の「---」より前にある空でない行
      const end = lines.indexOf('---');
      const q = lines.findIndex((l) => l.startsWith('> '));
      let i = -1;
      for (let k = q + 1; k < end; k++) if (lines[k].trim() && !lines[k].startsWith('>')) { i = k; break; }
      if (q < 0 || end < 0 || i < 0) throw new Error(`頭の行が見つからない: ${s.key}/${f}`);
      const base = lines[i].replace(LINK, '').replace(/^\[▶ 動画で見る\]\([^)]*\)$/, '');
      lines[i] = [base, c.video ? `[▶ 動画で見る](${url(c.video)})` : ''].filter(Boolean).join(' · ');
      return lines;
    });
  }

  update(path.join(dir, 'README.md'), (lines) => lines.map((l) => {
    const total = l.match(/^全 \d+ 章/);
    if (total) return total[0] + (s.video ? ` · [▶ 動画で見る](${url(s.video)})` : '');
    const m = l.match(/^(\d+\. \[.*\]\(([^)]+\.md)\))(?: · \[▶ 動画\]\([^)]*\))?(  )$/);
    if (!m) return l;
    const c = list.find((x) => fileOf.get(x.slug) === m[2]);
    return m[1] + (c?.video ? ` · [▶ 動画](${url(c.video)})` : '') + m[3];
  }));
}
console.log(`changed: ${changed}`);
