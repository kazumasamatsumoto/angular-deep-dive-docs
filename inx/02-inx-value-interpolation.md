[目次](../README.md) › [テンプレートの命令の読み残し：補間・スタイル・制御フロー・要素の命令を行で埋める](README.md) › 第 2 回 / 全 12 回

# 属性やプロパティの中の補間：ɵɵinterpolate

> instructions/value\_interpolation.ts：ɵɵinterpolate・ɵɵinterpolate1〜8・ɵɵinterpolateV が返す文字列か NO\_CHANGE を、ɵɵdomProperty・ɵɵproperty・ɵɵattribute・ɵɵclassMap がそのまま受け取る 2 段の形と、生の値と文字列を別の箱で比べる理由、{{x}} だけの補間を属性・style・class では畳む compiler の段（collapse\_singleton\_interpolations.ts）と null の扱いの違い、2025-05 に消えた …InterpolateN の命令。

angular/angular · 読了 約 11 分 · 発展 · [サイトで読む（デモが動きます）](https://angular-deep-dive-cyan.vercel.app/chapter/inx-value-interpolation)

---

この章で分かること：`title="a{{ x }}b"` のような属性やプロパティの中の補間が、`ɵɵinterpolate1("a", x, "b")` で文字列か `NO_CHANGE` を作り、それを `ɵɵdomProperty`・`ɵɵproperty`・`ɵɵattribute`・`ɵɵclassMap` にそのまま渡す「2 段の命令」になっていることです。1 段目は文字にする前の値を、2 段目はできた文字列を比べるので、同じ文字列になる変化では DOM に書きません。`{{ x }}` だけのときに属性と style ではこの 2 段が畳まれる理由と、その結果 null の扱いが変わることも読みます。

読む対象は packages/core/src/render3/instructions/value\_interpolation.ts と、コンパイラの phases/collapse\_singleton\_interpolations.ts です。下請けの `interpolation1`〜`8`・`interpolationV` は [第 1 回](01-inx-interpolation.md)で読みました。受け取る側の `ɵɵproperty` は [ivy-update-instructions](../ivy/10-ivy-update-instructions.md)、`ɵɵdomProperty`・`ɵɵattribute` は [第 8 回](08-inx-element-validation.md)です。

1. [1. {{ }} の命令](01-inx-interpolation.md)
2. **2. 属性やプロパティの中の補間**（この章）
3. [3. スタイルとクラスの命令の入口](03-inx-styling-entry.md)
4. [4. スタイルの束縛の残り](04-inx-styling-maps.md)
5. [5. @if と @switch の命令](05-inx-conditional.md)
6. [6. @for の命令](06-inx-repeater.md)
7. [7. 要素・ng-container・ng-template](07-inx-element-container-template.md)
8. [8. 要素とプロパティの検査](08-inx-element-validation.md)
9. [9. shared.ts と描画の入口](09-inx-shared-render.md)
10. [10. control の命令](10-inx-control.md)
11. [11. リスナーと小さな命令](11-inx-listener-misc.md)
12. [12. spec と issue](12-inx-tests-issues.md)

## 1. ɵɵinterpolate は「値を返す」命令

📄 `angular/packages/core/src/render3/instructions/value_interpolation.ts` L25–49 （▶ の行: 26, 29, 32–36, 47–48）

```ts
25 │ /**
26 ▶  * Interpolate a value with a single bound value and no prefixes or suffixes.
27 │  *
28 │  * @param v0 Value checked for change.
29 ▶  * @returns Interpolated string or NO_CHANGE if none of the bound values have changed.
30 │  * @codeGenApi
31 │  */
32 ▶ export function ɵɵinterpolate(v0: any): string | NO_CHANGE {
33 ▶   // Avoid calling into the `interpolate` functions since
34 ▶   // we know that we don't have a prefix or suffix.
35 ▶   return bindingUpdated(getLView(), nextBindingIndex(), v0) ? renderStringify(v0) : NO_CHANGE;
36 ▶ }
37 │ 
38 │ /**
39 │  * Interpolate a value with a single bound value.
40 │  *
41 │  * @param prefix Static value used for concatenation only.
42 │  * @param v0 Value checked for change.
43 │  * @param suffix Static value used for concatenation only.
44 │  * @returns Interpolated string or NO_CHANGE if none of the bound values have changed.
45 │  * @codeGenApi
46 │  */
47 ▶ export function ɵɵinterpolate1(prefix: string, v0: any, suffix = ''): string | NO_CHANGE {
48 ▶   return interpolation1(getLView(), prefix, v0, suffix);
49 │ }
```

1. **29 行目・32 行目：戻り値は文字列か NO\_CHANGE**

   [第 1 回](01-inx-interpolation.md)の `ɵɵtextInterpolate…` は自分で DOM に書き、自分を返しました。こちらは何にも書かず、作った文字列（または `NO_CHANGE`）を返すだけです。書くのは、この戻り値を引数に受け取る外側の命令です。コンパイラは `ɵɵdomProperty("title", ɵɵinterpolate1("a", ctx.x(), "b"))` の形に組みます（デモ）。
2. **35 行目：前後の文字が無いときは interpolation1 を通らない**

   33〜34 行目のコメントのとおり、`ɵɵinterpolate` は前後の文字が空と分かっているので、`'' + 文字 + ''` の結合をせずに `bindingUpdated` と `renderStringify` を直接呼びます。2025-05-22 の b0425ead3fd（「simplify single interpolations」）の 6 行の変更です。テキストの側の `ɵɵtextInterpolate` は今も `ɵɵtextInterpolate1('', v0)` を経由するので（text\_interpolation.ts:49）、ここは揃っていません。
3. **47〜48 行目：1 個以上は interpolation1〜8 に任せる**

   LView を `getLView()` で取って渡すだけです。番号の進め方も比べ方も [第 1 回](01-inx-interpolation.md)の表のとおりです。

📄 `angular/packages/core/src/render3/instructions/value_interpolation.ts` L51–70 （▶ の行: 62, 67–69）

```ts
51 │ /**
52 │  * Interpolate a value with two bound values.
53 │  *
54 │  * @param prefix Static value used for concatenation only.
55 │  * @param v0 Value checked for change.
56 │  * @param i0 Static value used for concatenation only.
57 │  * @param v1 Value checked for change.
58 │  * @param suffix Static value used for concatenation only.
59 │  * @returns Interpolated string or NO_CHANGE if none of the bound values have changed.
60 │  * @codeGenApi
61 │  */
62 ▶ export function ɵɵinterpolate2(
63 │   prefix: string,
64 │   v0: any,
65 │   i0: string,
66 │   v1: any,
67 ▶   suffix = '',
68 ▶ ): string | NO_CHANGE {
69 ▶   return interpolation2(getLView(), prefix, v0, i0, v1, suffix);
70 │ }
```

2〜8 個の版はみな 69 行目の 1 行です。67 行目の `suffix = ''` は、コンパイラが最後の空の文字を落とすこと（[第 1 回](01-inx-interpolation.md)の 1 節）に合わせた既定値です。

📄 `angular/packages/core/src/render3/instructions/value_interpolation.ts` L313–330 （▶ の行: 316–318, 322–323）

```ts
313 │     v7,
314 │     suffix,
315 │   );
316 ▶ }
317 ▶ 
318 ▶ /**
319 │  * Interpolate a value with nine or more bound values.
320 │  *
321 │  * @param values The collection of values and the strings in-between those values, beginning with
322 ▶  * a string prefix and ending with a string suffix.
323 ▶  * (e.g. `['prefix', value0, '-', value1, '-', value2, ..., value99, 'suffix']`)
324 │  * @returns Interpolated string or NO_CHANGE if none of the bound values have changed.
325 │  * @codeGenApi
326 │  */
327 │ export function ɵɵinterpolateV(values: unknown[]): string | NO_CHANGE {
328 │   return interpolationV(getLView(), values);
329 │ }
330 │ 
```

9 個以上は 323 行目で `interpolationV` です。316〜318 行目のコメントは「配列は suffix の文字で終わる」と書きますが、テキストの側と同じく、最後の文字が空なら配列は式で終わります（デモの「href に 9 個」の配列の最後は `ctx.x()`）。

## 2. 2 段で比べる：束縛の箱を 2 つ使う

外側の命令も自分の箱で `bindingUpdated` を呼びます。JavaScript は引数を先に評価するので、内側の `ɵɵinterpolate1` が先に番号を取り、外側の `ɵɵdomProperty` がその次の番号を取ります。コンパイラが数える箱の数（vars）も「プロパティ 1 + 式の個数」です。phases/var\_counting.ts は、プロパティでは `{{ x }}` だけのときも式の分を足し、その理由を「生の値と文字列の両方を覚えるため」と書いています（[compiler-slots-vars](../compiler/12-compiler-slots-vars.md)）。

![図](../assets/inx-value-interpolation-1.svg)

*title="a{{x}}b" の 2 つの箱。x が null から undefined に変わると、1 段目（生の値）は変わったと見るが、できた文字列は同じ "ab" なので 2 段目は false で、DOM に書かない*

1. **値が同じなら：1 段目が NO\_CHANGE、2 段目は比べずに false**

   `bindingUpdated` の頭の「渡された値が NO\_CHANGE なら false」（bindings.ts:48〜49、[ivy-update-instructions](../ivy/10-ivy-update-instructions.md) の 3 節）が受けます。2025-05-21 の 1650a8572a3（「handle NO\_CHANGE in bindingUpdated」）で assert から変えられた 4 行で、この変更があって初めて、どの命令にも補間の戻り値をそのまま渡せるようになりました。
2. **生の値が変わっても文字列が同じなら：2 段目で止まる**

   デモの `title="a{{x}}b"` で null → undefined、1 → "1" と変えると、1 段目は true、2 段目は `old="ab", new="ab"` で false になり、`setDomProperty` は呼ばれません。[第 1 回](01-inx-interpolation.md)のテキストの補間は箱が 1 つなので、同じ変化で書き直していました。
3. **文字列が変わったら：外側の命令のいつもの道**

   `ɵɵdomProperty` なら DOM のプロパティへ、`ɵɵproperty` ならディレクティブの入力か DOM へ（デモの「子の input に a{{x}}」で `writeToDirectiveInput` に文字列 `"a1"` が渡る）、`ɵɵattribute` なら `setElementAttribute` へ進みます。

## 3. {{ x }} だけのとき：畳む命令と畳まない命令

📄 `angular/packages/compiler/src/template/pipeline/src/phases/collapse_singleton_interpolations.ts` L12–40 （▶ の行: 13–14, 16–17, 19–20, 25–29, 32–36）

```ts
12 │ /**
13 ▶  * Attribute or style interpolations of the form `[attr.foo]="{{foo}}""` should be "collapsed"
14 ▶  * into a plain instruction, instead of an interpolated one.
15 │  *
16 ▶  * (We cannot do this for singleton property interpolations,
17 ▶  * because they need to stringify their expressions)
18 │  *
19 ▶  * The reification step is also capable of performing this transformation, but doing it early in the
20 ▶  * pipeline allows other phases to accurately know what instruction will be emitted.
21 │  */
22 │ export function collapseSingletonInterpolations(job: CompilationJob): void {
23 │   for (const unit of job.units) {
24 │     for (const op of unit.update) {
25 ▶       const eligibleOpKind =
26 ▶         op.kind === ir.OpKind.Attribute ||
27 ▶         op.kind === ir.OpKind.StyleProp ||
28 ▶         op.kind == ir.OpKind.StyleMap ||
29 ▶         op.kind === ir.OpKind.ClassMap;
30 │       if (
31 │         eligibleOpKind &&
32 ▶         op.expression instanceof ir.Interpolation &&
33 ▶         op.expression.strings.length === 2 &&
34 ▶         op.expression.strings.every((s) => s === '')
35 ▶       ) {
36 ▶         op.expression = op.expression.expressions[0];
37 │       }
38 │     }
39 │   }
40 │ }
```

コンパイラの `collapseSingletonInterpolations` は、前後の文字が両方とも空（33〜34 行目）の補間を、36 行目で中の式 1 つに置き換えます。対象は 26〜29 行目の 4 種類、属性・style の 1 つ・style のマップ・class のマップです。16〜17 行目のとおり、プロパティは「文字にしなければならない」ので対象外です。デモで並べると次のようになります。

| テンプレート | コンパイラの出力（デモの記録） | vars | x を null にしたとき |
| --- | --- | --- | --- |
| `title="{{x}}"` | `ɵɵdomProperty("title", ɵɵinterpolate(ctx.x()))` | 2 | `title=""` |
| `[title]="x"` | `ɵɵdomProperty("title", ctx.x())` | 1 | `title="null"` |
| `attr.aria-label="a{{x}}"` | `ɵɵattribute("aria-label", ɵɵinterpolate1("a", ctx.x()))` | 2 | `aria-label="a"` |
| `attr.aria-label="{{x}}"` | `ɵɵattribute("aria-label", ctx.x())` | 1 | **属性が消える** |
| `class="base {{x}}"` | `ɵɵclassMap(ɵɵinterpolate1("base ", ctx.x()))` | 3 | `class="base"` |
| `style.width.px="{{x}}"` | `ɵɵstyleProp("width", ctx.x(), "px")` | 2 | width が消える |

属性の場合、畳まれると `ɵɵattribute` が生の値を受け取り、null と undefined では `removeAttribute` に進みます（shared.ts の `setElementAttribute`、[第 8 回](08-inx-element-validation.md)）。前に 1 文字でもあれば `ɵɵinterpolate1` が null を空の文字にするので、属性は残ります。**「{{x}}」と「a{{x}}」で null の扱いが逆になる**のは、この 1 つの段のためです。style と class は 2 + 式の数の箱を使います（var\_counting.ts の StyleProp・ClassMap の分岐）。マップの束縛が 2 つ目の箱で何をするかは [第 3 回](03-inx-styling-entry.md)で読みます。

## 4. 3700 行が消えた：…InterpolateN から ɵɵinterpolateN へ

2025-05 まで、補間は受け取る命令ごとに専用の 10 本を持っていました（`ɵɵpropertyInterpolate1`〜`V`、`ɵɵattributeInterpolate…`、`ɵɵstylePropInterpolate…`、`ɵɵstyleMapInterpolate…`、`ɵɵclassMapInterpolate…`）。Kristiyan Kostadinov の 2 つの PR（#61557・#61639）がこれを「値を作る 10 本 + いつもの命令」に置き換えました。

- `a7be5069dda` — 2025-05-21 — *value\_interpolation.ts を足す（ɵɵinterpolate…）*
- `1650a8572a3` — 2025-05-21 — *bindingUpdated が NO\_CHANGE を受けたら false（assert をやめる）*
- `32ae4215269` / `02bd5f8d761` — 2025-05-21 — *属性の補間の命令を置き換えて消す（775 行減）*
- `2aaea80bfe6` / `73c81391d6b` / `e412fda7099` — 2025-05-22 — *stylePropInterpolate（754 行減）・styleMapInterpolate（608 行減）・classMapInterpolate（636 行減）*
- `b0425ead3fd` — 2025-05-22 — *ɵɵinterpolate を interpolation1 から切り離す（1 節）*
- `289ae50c569` — 2025-05-23 — *propertyInterpolate を property に（961 行減）*

消えた命令の多くは「bindingUpdated の前に interpolationN を呼ぶ」以外は受け取る命令と同じ中身だったので、2 段に分けると重複が無くなりました。代わりに箱が 1 つ増えます（プロパティの `{{x}}` で vars が 2）。

## 5. デモ：補間の場所ごとの命令と DOM

> **🧪 記録：@angular/core 22.2.7 の dev ビルドで、補間の命令と受け取る命令を包んで並べる**
>
> 手元の記録のスクリプト rec-ch2.mjs は、補間の場所を変えた 9 つのコンポーネントを dev ビルドし、`ɵɵinterpolate…`・`ɵɵdomProperty`・`ɵɵproperty`・`ɵɵattribute`・`ɵɵclassMap`・`ɵɵstyleProp`・`bindingUpdated` と、DOM や入力に書く下請け（`setDomProperty`・`setElementAttribute`・`writeToDirectiveInput`・`applyStyling`）を包んで headless Chrome で動かしました。値を `"B"`・null・undefined・数の 1・文字の "1" の順に変えています。要素に付く `_ngcontent` の属性とコメントのノードは表示から省きました。
>
> ▶ [このデモはサイトで動かせます](https://angular-deep-dive-cyan.vercel.app/chapter/inx-value-interpolation)

- ディレクティブを 1 つも import していないコンポーネントは「DOM だけ」の形でコンパイルされ、プロパティの束縛は `ɵɵproperty` ではなく `ɵɵdomProperty` になります（reify.ts の `reifyDomProperty`、入力を探す手間を省く版）。子のコンポーネントを import した「子の input に a{{x}}」だけが `ɵɵproperty` です。
- 「class="base {{x}}"」の初回は `class="A base"` の順に付きます。`ɵɵclassMap` が文字列を名前順の配列に直してから 1 つずつ足すからです（[domr-styling-maps](../domr/12-domr-styling-maps.md)）。
- 「href に 9 個」は `ɵɵinterpolateV` と `ɵɵsanitizeUrl` の組で、URL の検査は 2 段目の `setDomProperty` の中で文字列に対して 1 回だけ行われます。

📄 `記録のスクリプト rec-ch2.mjs`

```js
// 第 2 回の記録：属性・プロパティ・class・style の中の補間で、どの命令の組がどの順で呼ばれ、DOM に何が書かれるか
import {build, patch, run, templateOf} from './lib.mjs';
import {traceText, splitPasses, writeData} from './emit.mjs';

const I = ['', '1', '2', '3', '4', '5', '6', '7', '8', 'V'].map((n) => 'ɵɵinterpolate' + n);
const names = [
  ...I, 'ɵɵproperty', 'ɵɵdomProperty', 'ɵɵattribute', 'ɵɵclassMap', 'ɵɵstyleMap', 'ɵɵstyleProp',
  'bindingUpdated', 'setPropertyAndInputs', 'setDomProperty', 'setElementAttribute', 'writeToDirectiveInput',
  'applyStyling', 'ɵɵtextInterpolate1', 'detectChangesInternal', 'checkNoChangesInternal',
];
const js0 = build();
const js = patch(js0, names);
const COMPS = [
  ['Ch2Prop1', 'title="a{{x}}b"'],
  ['Ch2PropSingle', 'title="{{x}}"'],
  ['Ch2PropBound', '[title]="x"（比べる用）'],
  ['Ch2Attr1', 'attr.aria-label="a{{x}}"'],
  ['Ch2AttrSingle', 'attr.aria-label="{{x}}"'],
  ['Ch2Class', 'class="base {{x}}"'],
  ['Ch2StyleProp', 'style.width.px="{{x}}"'],
  ['Ch2Href', 'href に 9 個'],
  ['Ch2Input', '子の input に a{{x}}'],
];
const out = await run(js, async (page) => {
  await page.evaluate(() => {
    __fmtArgs.bindingUpdated = (a) => ['lView', String(a[1]), 'old=' + __fmt(a[0][a[1]]), 'new=' + __fmt(a[2])];
    const noLView = (skip) => (a) => a.map((x, i) => (skip.includes(i) ? (i === 0 ? 'tNode' : i === 1 ? 'lView' : 'renderer') : __fmt(x)));
    __fmtArgs.setPropertyAndInputs = __fmtArgs.setDomProperty = (a) => ['tNode', 'lView', __fmt(a[2]), __fmt(a[3]), 'renderer', __fmt(a[5])];
    __fmtArgs.setElementAttribute = (a) => ['renderer', __fmt(a[1]), __fmt(a[2]), __fmt(a[3]), __fmt(a[4]), __fmt(a[5]), __fmt(a[6])];
    __fmtArgs.writeToDirectiveInput = (a) => ['def', 'instance', __fmt(a[2]), __fmt(a[3])];
    __fmtArgs.applyStyling = (a) => ['renderer', __fmt(a[1]), __fmt(a[2]), __fmt(a[3]), __fmt(a[4])];
    __fmtArgs.detectChangesInternal = __fmtArgs.checkNoChangesInternal = () => ['lView'];
  });
  const res = [];
  for (const [comp, label] of COMPS) {
    const steps = await page.evaluate((comp) => {
      const d = window.__demo;
      const steps = [];
      let m;
      const html = () => m.host.innerHTML.replace(/ _ng\w+-\w+-c\d+=""/g, '').replace(/<!--[^>]*-->/g, '');
      const take = (label, f) => {
        __log.length = 0; __on = true;
        try { f(); } finally { __on = false; }
        steps.push({label, calls: __log.slice(), dom: html()});
      };
      take('初回', () => { m = d.mount(comp); d.appRef.tick(); });
      const inst = m.ref.instance;
      take('値を変えずにもう一度検査', () => { m.ref.changeDetectorRef.detectChanges(); });
      const vals = comp === 'Ch2StyleProp' ? [['20', 20], ['"20"', '20'], ['null', null]] : [['"B"', 'B'], ['null', null], ['undefined', undefined], ['数の 1', 1], ['文字の "1"', '1']];
      for (const [l, v] of vals) take(`x を ${l} に`, () => { inst.x.set(v); d.appRef.tick(); });
      m.ref.destroy();
      return steps;
    }, comp);
    res.push({comp, label, template: templateOf(js0, comp), steps});
  }
  return {res};
});
for (const r of out.res) {
  console.log('==', r.comp, r.label);
  console.log(r.template);
  for (const s of r.steps) {
    console.log('--', s.label, '| DOM:', s.dom);
    console.log(traceText(splitPasses(s.calls).first).replace(/^/gm, '  '));
  }
}
const SCENES = [];
for (const r of out.res) {
  r.steps.forEach((s, i) => {
    const {first, check} = splitPasses(s.calls);
    const bu = first.filter((c) => c.fn === 'bindingUpdated');
    const writes = first.filter((c) => ['setDomProperty', 'setElementAttribute', 'writeToDirectiveInput', 'applyStyling'].includes(c.fn));
    const blocks = [];
    if (i === 0) blocks.push({title: 'コンパイラが書いたテンプレート関数（dev ビルドの main.js から）', text: r.template});
    blocks.push({title: '1 回目の検査で呼ばれた命令と下請け（字下げ = 呼び出しの深さ）', text: traceText(first) || '（呼ばれない）'});
    if (check.length) blocks.push({title: '開発モードの 2 回目の検査（checkNoChanges）', text: traceText(check)});
    SCENES.push({
      group: r.label,
      key: r.comp + '-' + i,
      label: s.label,
      metrics: [
        {label: 'bindingUpdated（true / 全部）', value: `${bu.filter((c) => c.ret === 'true').length} / ${bu.length}`},
        {label: '補間の命令の戻り値', value: first.filter((c) => c.fn.startsWith('ɵɵinterpolate')).map((c) => c.ret).join(' / ') || '—'},
        {label: 'DOM・入力への書き込み', value: writes.map((c) => c.fn).join(', ') || 'なし'},
        {label: '書いた後の要素', value: s.dom},
      ],
      blocks,
    });
  });
}
writeData('inx-value-interpolation', '第 2 回の記録（手元の記録のスクリプト rec-ch2.mjs を @angular/core 22.2.7 の dev ビルドと headless Chrome で走らせた出力）', {SCENES}, {RECORD_SCRIPT: './rec-ch2.mjs'});

```

## テストと直し方

- プロパティは packages/core/test/acceptance/property\_interpolation\_spec.ts の `describe('property interpolation')`（:13）です。`it('should handle all flavors of interpolated properties')`（:14）が 0〜9 個を、`it('should handle interpolations with 10+ values')`（:160）が式で終わる 10 個を描きます。
- 属性は attributes\_spec.ts の `describe('attribute interpolation')`（:214）の `it('should handle all varieties of interpolation')`（:215）1 つで、`attr.title="{{ a }}"` の行（:229）は数の 1 を描くだけです。**null で属性が消えるか残るか（3 節）を確かめる spec はありません。**
- 2 段目で止まること（生の値が変わっても文字列が同じなら DOM に書かない）を数で確かめる spec もありません。

📄 `ターミナル（8576f161ae4 の作業木で実行）`

```
git -C ../angular-fix worktree add <作業木> 8576f161ae4
cd <作業木> && pnpm install --frozen-lockfile --offline
pnpm bazel test //packages/core/test/acceptance:acceptance \
  --nocache_test_results --test_output=all \
  "--test_arg=--filter=^(attribute interpolation|property interpolation) "
```

📄 `出力（抜粋）`

```
Ran 8 of 2693 specs
8 specs, 0 failures
//packages/core/test/acceptance:acceptance                  PASSED
（下の it を足して "^attribute interpolation " だけを走らせた版は Ran 2 of 2694 specs / 2 specs, 0 failures。2026-12-05 に実行）
```

1. **足すなら：「{{v}}」と「x{{v}}」の null**

   attributes\_spec.ts の `describe('attribute interpolation')` に次の it を足して作業木で走らせると、2 specs, 0 failures でした。いまの振る舞い（3 節）をそのまま固める spec で、どちらかを変えるときに落ちて知らせます。

📄 `attributes_spec.ts に足した it（作業木で実行、本家には入っていない）`

```
it('should treat null differently in single and prefixed attribute interpolations', () => {
  @Component({
    template: `<div attr.title="{{ v() }}"></div><span attr.title="x{{ v() }}"></span>`,
  })
  class App {
    v = signal<string | null>('a');
  }

  const fixture = TestBed.createComponent(App);
  fixture.detectChanges();
  const div = fixture.nativeElement.querySelector('div');
  const span = fixture.nativeElement.querySelector('span');
  expect(div.getAttribute('title')).toBe('a');
  expect(span.getAttribute('title')).toBe('xa');

  fixture.componentInstance.v.set(null);
  fixture.detectChanges();
  // `{{ v }}` is collapsed into `ɵɵattribute('title', v)`, so null removes the attribute.
  expect(div.hasAttribute('title')).toBe(false);
  // `x{{ v }}` goes through `ɵɵinterpolate1`, which stringifies null to ''.
  expect(span.getAttribute('title')).toBe('x');
});
```

1. **コメントを直すなら**

   value\_interpolation.ts の 316〜318 行目（「suffix で終わる」）です。[第 1 回](01-inx-interpolation.md)の text\_interpolation.ts:441〜443 と同じ直しになります。

## 聞かれそうな質問

**Q. title="{{ x }}" と \[title\]="x" は同じですか。**

違います。前者は `ɵɵinterpolate` が null・undefined を空の文字にしてから渡し（value\_interpolation.ts:35）、後者は生の値をそのまま DOM のプロパティに渡すので、null で `title="null"` になります（デモ）。箱の数も 2 と 1 です。

**Q. attr.x="{{ v }}" で v が null のとき、属性は空の文字になりますか。**

なりません。消えます。コンパイラが `ɵɵattribute("x", v)` に畳み（collapse\_singleton\_interpolations.ts:26・36）、`ɵɵattribute` は null を「属性を消す」と扱うからです。前後に文字があると畳まれず、空の文字になります。

**Q. 補間の結果が変わらないのに、命令はどこで止まりますか。**

2 か所です。式の値が全部同じなら 1 段目の `interpolationN` が `NO_CHANGE` を返し、外側の `bindingUpdated` が比べずに false を返します（bindings.ts:48〜49）。式は変わったが文字列が同じなら、外側の `bindingUpdated` が文字列を比べて false です。

**Q. ɵɵpropertyInterpolate1 はどこへ行きましたか。**

2025-05-23 の 289ae50c569 で消え、`ɵɵproperty(name, ɵɵinterpolate1(...))` に置き換わりました。属性・style・class の補間の命令も同じ週に消えています（4 節）。

**Q. 子のコンポーネントの input に a{{x}} を渡すと、input には何が入りますか。**

結合した文字列です。`ɵɵproperty("label", ɵɵinterpolate1("a", x))` になり、数の 1 を渡しても input は `"a1"` を受け取ります（デモの「子の input に a{{x}}」）。

## 読み終えて

- 属性やプロパティの中の補間は「ɵɵinterpolateN が文字列か NO\_CHANGE を返し、外側の命令がそれを受け取る」2 段の形。
- 箱は 2 つで、1 段目は生の値、2 段目は文字列を比べる。文字列が同じなら DOM に書かない。
- 前後の文字が無い補間は、属性・style・class では畳まれて生の値が渡る。属性では null で属性が消える。プロパティは畳まない。
- 2025-05 の置き換えで、受け取る命令ごとの …InterpolateN（合わせて約 3700 行）が消えた。

---

← 前: [{{ }} の命令：textInterpolate と interpolation1〜8](01-inx-interpolation.md)  
次: [スタイルとクラスの命令：ɵɵstyleProp・ɵɵclassProp・ɵɵstyleMap の入口](03-inx-styling-entry.md) →
