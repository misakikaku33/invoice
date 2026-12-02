// らくらく請求書:元ファイル(src/app.html)から、公開するページを書き出す。
//
//   node build.js          … 書き出す
//   node build.js --check  … 書き出さずに、公開するページが元ファイルと合っているかだけ確かめる
//   node build.js --selftest … このプログラムの「切り替えの印」の読み取りを自己点検する
//
// 公開するページは「1ページで完結するファイル」のまま。直すのは src/app.html で、
// index.html などは、このプログラムが書き出した結果(直接は直さない)。
//
// 版(バリアント)ごとに中身を変えたい所は、src/app.html に「切り替えの印」を書く。
// 印は、その行のどこか(HTML・CSS・JS のコメントの中)に書く。印のある行そのものは、
// 書き出すときに消える。
//
//   @@if <版の名前>     … ここから下は、その版にだけ入れる(名前はカンマ区切りで複数書ける)
//   @@else              … ここから下は、それ以外の版に入れる
//   @@endif             … 切り替えの終わり
//
//   例(HTML)   <!-- @@if misakikaku -->  …  <!-- @@else -->  …  <!-- @@endif -->
//   例(CSS/JS) /* @@if general */        …  /* @@endif */
//
// 行の途中だけを変えたいときは、@@{名前} と書くと、その版の値に置き換わる(下の VARIANTS の vars)。
'use strict';
const fs = require('fs');
const path = require('path');

const ROOT = __dirname;
const SOURCE = path.join(ROOT, 'src', 'app.html');

// 書き出す版の一覧。out は書き出し先、vars は @@{名前} の置き換え。
const VARIANTS = [
  { name: 'misakikaku', out: 'index.html', vars: {} },          // ミサキカク専用(今のアドレス)
  { name: 'general', out: 'general/index.html', vars: {} },     // 一般用(…/invoice/general/)
];

// 元ファイルの文字列から、1つの版の文字列を作る。
function render(source, variant) {
  const lines = source.split('\n');           // 行末の \r は各行に残したまま扱う(改行の形を変えない)
  const out = [];
  const stack = [];                            // 入れ子の @@if の状態 {keep, parentKeep, line}
  let keep = true;
  lines.forEach((line, i) => {
    // 印は、コメントの書き出し(<!-- か /* か //)のすぐ後ろにあるものだけを読む。
    // 本文の中にたまたま @@if と書いてあっても、印としては扱わない。
    const m = line.match(/(?:<!--|\/\*|\/\/)\s*@@(if|else|endif)\b([^\r\n]*)/);
    if (m) {
      const where = `src/app.html ${i + 1}行目`;
      if (m[1] === 'if') {
        const names = m[2].replace(/(-->|\*\/).*$/, '').split(',').map(s => s.trim()).filter(Boolean);
        if (!names.length) throw new Error(`${where}: @@if に版の名前がありません`);
        const known = VARIANT_NAMES;
        names.forEach(n => { if (!known.includes(n)) throw new Error(`${where}: 知らない版の名前です: ${n}`); });
        stack.push({ parentKeep: keep, matched: names.includes(variant.name), line: i + 1 });
        keep = keep && names.includes(variant.name);
      } else if (m[1] === 'else') {
        if (!stack.length) throw new Error(`${where}: @@if のない @@else です`);
        const top = stack[stack.length - 1];
        if (top.elseSeen) throw new Error(`${where}: @@else が2回あります`);
        top.elseSeen = true;
        keep = top.parentKeep && !top.matched;
      } else {
        if (!stack.length) throw new Error(`${where}: @@if のない @@endif です`);
        keep = stack.pop().parentKeep;
      }
      return;                                  // 印のある行は書き出さない
    }
    if (keep) out.push(line);
  });
  if (stack.length) throw new Error(`src/app.html ${stack[stack.length - 1].line}行目: @@if が閉じられていません(@@endif がない)`);
  return out.join('\n').replace(/@@\{([A-Za-z0-9_]+)\}/g, (all, key) => {
    if (!Object.prototype.hasOwnProperty.call(variant.vars, key)) throw new Error(`版「${variant.name}」に @@{${key}} の値がありません`);
    return variant.vars[key];
  });
}
let VARIANT_NAMES = VARIANTS.map(v => v.name);

function selftest() {
  const saved = VARIANT_NAMES;
  VARIANT_NAMES = ['a', 'b'];
  const src = ['1', '<!-- @@if a -->', 'A', '/* @@if b */', 'AB', '/* @@endif */', '<!-- @@else -->', 'notA @@{x}', '<!-- @@endif -->', '// @@if a, b', 'both', '// @@endif', 'end'].join('\r\n');
  const a = render(src, { name: 'a', vars: { x: 'X' } });
  const b = render(src, { name: 'b', vars: { x: 'X' } });
  const okA = a === ['1', 'A', 'both', 'end'].join('\r\n');
  const okB = b === ['1', 'notA X', 'both', 'end'].join('\r\n');
  let errs = 0;
  for (const bad of ['<!-- @@if a -->\nx', 'x\n<!-- @@endif -->', '<!-- @@if zzz -->\n<!-- @@endif -->', '<!-- @@if a -->\n<!-- @@else -->\n<!-- @@else -->\n<!-- @@endif -->']) {
    try { render(bad, { name: 'a', vars: {} }); } catch (e) { errs++; }
  }
  VARIANT_NAMES = saved;
  const ok = okA && okB && errs === 4;
  console.log(ok ? '自己点検 OK' : `自己点検 NG (a=${okA} b=${okB} 誤りの検出=${errs}/4)`);
  return ok;
}

function main() {
  const arg = process.argv[2];
  if (arg === '--selftest') { process.exit(selftest() ? 0 : 1); }
  const check = arg === '--check';
  const source = fs.readFileSync(SOURCE, 'utf8');
  let stale = 0;
  for (const v of VARIANTS) {
    const text = render(source, v);
    const file = path.join(ROOT, v.out);
    const current = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : null;
    if (current === text) { console.log(`${v.out}: 元ファイルと合っています`); continue; }
    if (check) { console.log(`${v.out}: 元ファイルと合っていません(node build.js で書き出してください)`); stale++; continue; }
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, text, 'utf8');
    console.log(`${v.out}: 書き出しました`);
  }
  if (stale) process.exit(1);
}
main();
