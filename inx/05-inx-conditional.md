[目次](../README.md) › [テンプレートの命令の読み残し：補間・スタイル・制御フロー・要素の命令を行で埋める](README.md) › 第 5 回 / 全 12 回

# @if と @switch の命令：ɵɵconditionalCreate と ɵɵconditional

> instructions/control\_flow.ts の前半：ɵɵconditionalCreate と ɵɵconditionalBranchCreate が分岐ごとの TView を作る方法、ɵɵconditional が選ばれた分岐の番号を比べてビューを差し替える手順、@if の別名（as）の文脈の渡し方、ハイドレーションとの関わり。

angular/angular · 読了 約 12 分 · 発展 · [サイトで読む（デモが動きます）](https://angular-deep-dive-cyan.vercel.app/chapter/inx-conditional)

---

この章で分かること：`@if`・`@else if`・`@else` と `@switch` が、作成のときに分岐の数だけ空の入れ物（LContainer）を並べ、更新のときに「いま見せる分岐の番号」を 1 つだけ `ɵɵconditional` に渡す形になっていることです。分岐を作る 2 つの命令の違い（印 `isControlFlowStart` と `isInControlFlow`）、`as` の別名が文脈（CONTEXT）として渡る道、同じ分岐のまま値が変わったときにビューが作り直されないことを、記録で確かめます。

読む対象は packages/core/src/render3/instructions/control\_flow.ts の前半です。`ɵɵconditional` の本体（control\_flow.ts:188〜244）と LContainer への出し入れは [ivy-lcontainer](../ivy/11-ivy-lcontainer.md) の 3〜4 節、分岐を三項演算子にするコンパイラの段は [compiler-control-flow-phases](../compiler/15-compiler-control-flow-phases.md) の 3 節で読みました。

1. [1. {{ }} の命令](01-inx-interpolation.md)
2. [2. 属性やプロパティの中の補間](02-inx-value-interpolation.md)
3. [3. スタイルとクラスの命令の入口](03-inx-styling-entry.md)
4. [4. スタイルの束縛の残り](04-inx-styling-maps.md)
5. **5. @if と @switch の命令**（この章）
6. [6. @for の命令](06-inx-repeater.md)
7. [7. 要素・ng-container・ng-template](07-inx-element-container-template.md)
8. [8. 要素とプロパティの検査](08-inx-element-validation.md)
9. [9. shared.ts と描画の入口](09-inx-shared-render.md)
10. [10. control の命令](10-inx-control.md)
11. [11. リスナーと小さな命令](11-inx-listener-misc.md)
12. [12. spec と issue](12-inx-tests-issues.md)

## 1. 作成：分岐の数だけ入れ物を並べる

`@if (n() === 1) { … } @else if (n() === 2) { … } @else { … }` は、デモの記録のとおり次の 2 行になります。

- `ɵɵconditionalCreate(0, Ch5If_Conditional_0_Template, 2, 0, "p")(1, …_1_Template, 2, 0, "p")(2, …_2_Template, 2, 0, "p")` — 作成（rf & 1） — *3 つの分岐の入れ物を 0・1・2 番に*
- `ɵɵconditional(ctx.n() === 1 ? 0 : ctx.n() === 2 ? 1 : 2)` — 更新（rf & 2） — *見せる分岐の番号だけを渡す*

📄 `angular/packages/core/src/render3/instructions/control_flow.ts` L56–73 （▶ の行: 57–61, 63, 65–67）

```ts
56 │ /**
57 ▶  * Creates an LContainer for an ng-template representing a root node
58 ▶  * of control flow (@if, @switch). We use this to explicitly set
59 ▶  * flags on the TNode created to identify which nodes are in control
60 ▶  * flow or starting control flow for hydration identification and
61 ▶  * cleanup timing.
62 │  *
63 ▶  * @param index The index of the container in the data array
64 │  * @param templateFn Inline template
65 ▶  * @param decls The number of nodes, local refs, and pipes for this template
66 ▶  * @param vars The number of bindings for this template
67 ▶  * @param tagName The name of the container element, if applicable
68 │  * @param attrsIndex Index of template attributes in the `consts` array.
69 │  * @param localRefs Index of the local references in the `consts` array.
70 │  * @param localRefExtractor A function which extracts local-refs values from the template.
71 │  *        Defaults to the current element associated with the local-ref.
72 │  * @codeGenApi
73 │  */
```

📄 `angular/packages/core/src/render3/instructions/control_flow.ts` L104–121 （▶ の行: 105–109）

```ts
104 │ /**
105 ▶  * Creates an LContainer for an ng-template representing a branch
106 ▶  * of control flow (@else, @case, @default). We use this to explicitly
107 ▶  * set flags on the TNode created to identify which nodes are in
108 ▶  * control flow or starting control flow for hydration identification
109 ▶  * and cleanup timing.
110 │  *
111 │  * @param index The index of the container in the data array
112 │  * @param templateFn Inline template
113 │  * @param decls The number of nodes, local refs, and pipes for this template
114 │  * @param vars The number of bindings for this template
115 │  * @param tagName The name of the container element, if applicable
116 │  * @param attrsIndex Index of template attributes in the `consts` array.
117 │  * @param localRefs Index of the local references in the `consts` array.
118 │  * @param localRefExtractor A function which extracts local-refs values from the template.
119 │  *        Defaults to the current element associated with the local-ref.
120 │  * @codeGenApi
121 │  */
```

📄 `angular/packages/core/src/render3/instructions/control_flow.ts` L122–144 （▶ の行: 122, 131–133, 143）

```ts
122 ▶ export function ɵɵconditionalBranchCreate(
123 │   index: number,
124 │   templateFn: ComponentTemplate<any> | null,
125 │   decls: number,
126 │   vars: number,
127 │   tagName?: string | null,
128 │   attrsIndex?: number | null,
129 │   localRefsIndex?: number | null,
130 │   localRefExtractor?: LocalRefExtractor,
131 ▶ ): typeof ɵɵconditionalBranchCreate {
132 ▶   performanceMarkFeature('NgControlFlow');
133 ▶   createControlFlowBranch(
134 │     index,
135 │     templateFn,
136 │     decls,
137 │     vars,
138 │     tagName,
139 │     attrsIndex,
140 │     localRefsIndex,
141 │     localRefExtractor,
142 │   );
143 ▶   return ɵɵconditionalBranchCreate;
144 │ }
```

1. **最初の分岐と、残りの分岐で命令が違う**

   最初の `@if`（`@switch` なら最初の `@case`）は `ɵɵconditionalCreate`、`@else if`・`@else`・残りの `@case`・`@default` は `ɵɵconditionalBranchCreate` です。どちらも戻り値の型が（control\_flow.ts:83 と 131 行目）`typeof ɵɵconditionalBranchCreate` で、143 行目で自分を返すので、コンパイラは `ɵɵconditionalCreate(…)(…)(…)` とつなげて書きます（chaining.ts の表の `[R3.conditionalCreate, R3.conditionalBranchCreate]`）。
2. **57〜61 行目：違いは TNode に立てる印だけ**

   どちらも `declareNoDirectiveHostTemplate`（instructions/template.ts、[第 7 回](07-inx-element-container-template.md)）で ng-template と同じ TNode と空の LContainer を作ります。違いは最後の印で、最初の分岐は `TNodeFlags.isControlFlowStart`（node.ts:181）、残りは `TNodeFlags.isInControlFlow`（node.ts:186）です。デモの記録の `flags=` で確かめられます。
3. **印を読むのはハイドレーションの後片付け**

   サーバーと違う分岐がブラウザで選ばれたとき、使われないサーバーの DOM を探して消す `removeStaleDehydratedBranch`（hydration/views.ts）が、TNode の `prev` を `isControlFlowStart` まで戻り、`next` を `isInControlFlow` が続くあいだ進みます（[hydration-containers](../platform/11-hydration-containers.md)）。2 つの命令は 2025-03-17 の 58e1d9e39aa（Jessica Janiuk「Add conditionalCreate instruction」、コミットの文は「ハイドレーションで見分けるために TNode に印を立てる」）で、それまでの `ɵɵtemplate` から分かれました。

📄 `angular/packages/core/src/render3/instructions/control_flow.ts` L146–176 （▶ の行: 147, 149, 163, 172）

```ts
146 │ /**
147 ▶  * Shared internal function to create a control flow branch (e.g. for @case, @else, @error).
148 │  */
149 ▶ export function createControlFlowBranch(
150 │   index: number,
151 │   templateFn: ComponentTemplate<any> | null,
152 │   decls: number,
153 │   vars: number,
154 │   tagName?: string | null,
155 │   attrsIndex?: number | null,
156 │   localRefsIndex?: number | null,
157 │   localRefExtractor?: LocalRefExtractor,
158 │ ) {
159 │   const lView = getLView();
160 │   const tView = getTView();
161 │   const attrs = getConstant<TAttributes>(tView.consts, attrsIndex);
162 │ 
163 ▶   declareNoDirectiveHostTemplate(
164 │     lView,
165 │     tView,
166 │     index,
167 │     templateFn,
168 │     decls,
169 │     vars,
170 │     tagName,
171 │     attrs,
172 ▶     TNodeFlags.isInControlFlow,
173 │     localRefsIndex,
174 │     localRefExtractor,
175 │   );
176 │ }
```

147 行目のコメントのとおり、`createControlFlowBranch` は `@case`・`@else` のほかに `@error` でも使われます。2026-03-17 の 54ed62d2405（`@boundary` の実行時の部品）で `ɵɵconditionalBranchCreate` の中身をここへ出し、instructions/boundary.ts が import しています（[err-boundary-runtime](../err/04-err-boundary-runtime.md)）。

## 2. 更新：番号だけを比べる

📄 `angular/packages/core/src/render3/instructions/control_flow.ts` L178–187 （▶ の行: 179–181, 183–185）

```ts
178 │ /**
179 ▶  * The conditional instruction represents the basic building block on the runtime side to support
180 ▶  * built-in "if" and "switch". On the high level this instruction is responsible for adding and
181 ▶  * removing views selected by a conditional expression.
182 │  *
183 ▶  * @param matchingTemplateIndex Index of a template TNode representing a conditional view to be
184 ▶  *     inserted; -1 represents a special case when there is no view to insert.
185 ▶  * @param contextValue Value that should be exposed as the context of the conditional.
186 │  * @codeGenApi
187 │  */
```

183〜184 行目のとおり、第 1 引数は「入れ物の番号」で、どの分岐も当たらなければ `-1` です。番号は 0 から数え直した分岐の順ではなく、テンプレートの中の slot の番号です。デモのように @if がテンプレートの先頭なら 0・1・2、前に要素とテキストがあれば 2・3 のようにずれます（コンパイラの期待出力 compiler-cli/test/compliance/…/r3\_view\_compiler\_control\_flow/else\_if\_with\_alias\_template.js の `ɵɵconditional(ctx.one ? 2 : … ? 3 : -1, …)`）。`@else` の無い `@if` と `@default` の無い `@switch` だけが -1 を渡します（デモの「@switch（@default なし）」は `… === "b" ? 1 : -1`）。比べるのはこの番号だけで（control\_flow.ts:201）、番号が変われば前の分岐のビューを外して壊し、新しい分岐のビューを作って入れます。デモの「@if / @else if / @else」で n を 1 → 2 → 3 → 1 と変えると、毎回 `removeLViewFromLContainer` → `destroyLView` → `createAndRenderEmbeddedLView` → `addLViewToLContainer` の順で、ビューは #1 → #2 → #3 → #4 と毎回新しくなります。1 に戻っても、最初のビュー #1 は使い回しません。

📄 `angular/packages/core/src/render3/instructions/control_flow.ts` L646–658 （▶ の行: 646–648, 651, 653–655, 658）

```ts
646 ▶ function getExistingLViewFromLContainer<T>(lContainer: LContainer, index: number): LView<T> {
647 ▶   const existingLView = getLViewFromLContainer<T>(lContainer, index);
648 ▶   ngDevMode && assertLView(existingLView);
649 │ 
650 │   return existingLView!;
651 ▶ }
652 │ 
653 ▶ export function getExistingTNode(tView: TView, index: number): TNode {
654 ▶   const tNode = getTNode(tView, index);
655 ▶   ngDevMode && assertTNode(tNode);
656 │ 
657 │   return tNode;
658 ▶ }
```

`ɵɵconditional` は分岐の TNode を `getExistingTNode`（control\_flow.ts:215）で、表示中のビューを `getLViewFromLContainer`（control\_flow.ts:239）で取ります。653〜658 行目は `getTNode` に開発モードの確かめを足しただけ、646〜651 行目は [第 6 回](06-inx-repeater.md)の `@for` が使う同じ形の読み出しです。

## 3. as の別名は CONTEXT で渡る

`@if (user(); as u)` の出力は `ɵɵconditional((tmp_0_0 = ctx.user()) ? 0 : -1, tmp_0_0)` で、第 2 引数に条件の値そのものを渡します。分岐の中のテンプレート関数は `ɵɵtextInterpolate(ctx.name)` で、ここの `ctx` がその値です。

1. **分岐が変わるとき：新しいビューの文脈として渡す**

   `createAndRenderEmbeddedLView(hostLView, templateTNode, contextValue, …)`（control\_flow.ts:222）の第 3 引数が、新しい LView の `CONTEXT`（8 番）になります。
2. **同じ分岐のまま値が変わるとき：文脈だけを差し替える**

   番号が同じなら control\_flow.ts:236〜242 で、表示中のビューの `lView[CONTEXT]` に新しい値を入れるだけです。デモの「@if (…; as u)」で `{name: 'B'}` にすると、`└` の行の CONTEXT が B に変わり、ビューは #5 のまま、続く `ɵɵtextInterpolate` の比較で文字だけが書き換わります。
3. **@else if の別名も同じ形**

   `@else if (value(); as alias)` は `ɵɵconditional(ctx.one ? 2 : (tmp = ctx.value()) ? 3 : -1, tmp)` になり、一時変数を第 2 引数に渡します（上の期待出力。最初の分岐が選ばれたときの文脈は undefined）。acceptance では `it('should expose expression value through alias on @else if')`（control\_flow\_if\_spec.ts:328）が確かめ、`@if` の別名がほかの分岐から見えないことは同 :64 です。

## 4. 同じ分岐ならビューは残る

デモの「同じ分岐のまま別の値（#72095）」は、`@if (sel(); as s) { <input [attr.aria-label]="s.title" /> }` の `sel` を `{id: 1}` から `{id: 2}` に変えたものです。番号は 0 のままなので、ビュー #14 と `<input>` は同じ要素のまま残り、`aria-label` だけが B になります。同じ要素なので、要素が持っている状態（input に打った文字など）も残ります。一度 null（-1）を通ってから `{id: 3}` にしたときだけ、ビュー #15 と別の input が作られます。

開いている issue #72095（2026-11-18、「@if の分岐にビューの同一性の鍵を」）は、まさにこの振る舞いについての提案です。「選んだクリップが A から B に変わったら新しいビューにしたい」という例で、今の実装は control\_flow.ts:201 で番号しか比べないので、値の同一性で作り直す手段はありません。提案の文は「`@for` の `track` と同じ考え方を 1 つの分岐に」と書いています（[第 6 回](06-inx-repeater.md)）。

## 5. デモ：番号と、作られた / 消されたビュー

> **🧪 記録：@angular/core 22.2.7 の dev ビルドで、ɵɵconditional とビューの出し入れを包んで数える**
>
> 手元の記録のスクリプト rec-ch5.mjs は、5 つのコンポーネントを dev ビルドし、`ɵɵconditionalCreate`・`ɵɵconditionalBranchCreate`・`declareNoDirectiveHostTemplate`・`ɵɵconditional`・`createAndRenderEmbeddedLView`・`addLViewToLContainer`・`removeLViewFromLContainer`・`destroyLView` を包みました。作られた LView には出てきた順に「ビュー#番号」を付け、`ɵɵconditional` を呼び終えた直後に、表示中のビューの `CONTEXT` を読んで `└` の行に出しています。DOM のコメントのノード（入れ物の印）は `<!---->` と表示しました。
>
> ▶ [このデモはサイトで動かせます](https://angular-deep-dive-cyan.vercel.app/chapter/inx-conditional)

- どの書き方でも、「値を変えずにもう一度検査」は `bindingUpdated` の false で終わり、ビューの出し入れはありません。
- 「n = 3 をもう一度」は記録が空です。signal の値が同じなのでビューが汚れず、`appRef.tick()` でもテンプレート関数が呼ばれません。
- 入れ物のコメントのノードは分岐の数だけ並び、見せている分岐のビューは、その分岐のコメントの前に入ります（「@if / @else if / @else」の DOM）。

📄 `記録のスクリプト rec-ch5.mjs`

```js
// 第 5 回の記録：@if と @switch で、ɵɵconditional が受け取る番号と、作られた / 消されたビュー
import {build, patch, run, templateOf} from './lib.mjs';
import {traceText, splitPasses, writeData} from './emit.mjs';

const names = [
  'ɵɵconditionalCreate', 'ɵɵconditionalBranchCreate', 'createControlFlowBranch', 'declareNoDirectiveHostTemplate',
  'ɵɵconditional', 'bindingUpdated', 'removeLViewFromLContainer', 'createAndRenderEmbeddedLView',
  'addLViewToLContainer', 'destroyLView', 'ɵɵtextInterpolate', 'ɵɵattribute', 'detectChangesInternal', 'checkNoChangesInternal',
];
const U = '@@undefined';
const COMPS = [
  ['Ch5If', '@if / @else if / @else', 'n', [['n = 2', 2], ['n = 3', 3], ['n = 3 をもう一度（signal は変わらず、検査も走らない）', 3], ['n = 1', 1]]],
  ['Ch5IfAlias', '@if (…; as u)', 'user', [["同じ分岐で {name: 'B'}", {name: 'B'}], ['null', null], ["{name: 'C'}", {name: 'C'}]]],
  ['Ch5Switch', '@switch と @default', 'k', [["'b'", 'b'], ["'z'", 'z'], ["'a'", 'a']]],
  ['Ch5SwitchNoDef', '@switch（@default なし）', 'k', [["'b'", 'b'], ["'z'", 'z'], ["'a'", 'a']]],
  ['Ch5Keep', '同じ分岐のまま別の値（#72095）', 'sel', [["{id: 2, title: 'B'}", {id: 2, title: 'B'}], ['null', null], ["{id: 3, title: 'C'}", {id: 3, title: 'C'}]]],
];
const js0 = build();
const js = patch(js0, names);
const out = await run(js, async (page) => {
  await page.evaluate(() => {
    let nextId = 1;
    globalThis.__ids = new WeakMap();
    const vid = (lv) => { if (!__ids.has(lv)) __ids.set(lv, 'ビュー#' + nextId++); return __ids.get(lv); };
    globalThis.__vid = vid;
    Object.assign(__fmtArgs, {
      ɵɵconditionalCreate: (a) => [String(a[0]), 'ƒ ' + (a[1]?.name ?? 'null'), String(a[2]), String(a[3]), __fmt(a[4])],
      ɵɵconditionalBranchCreate: (a) => [String(a[0]), 'ƒ ' + (a[1]?.name ?? 'null'), String(a[2]), String(a[3]), __fmt(a[4])],
      createControlFlowBranch: (a) => [String(a[0]), 'ƒ ' + (a[1]?.name ?? 'null'), String(a[2]), String(a[3]), __fmt(a[4])],
      declareNoDirectiveHostTemplate: (a) => ['lView', 'tView', String(a[2]), 'ƒ ' + (a[3]?.name ?? 'null'), String(a[4]), String(a[5]), __fmt(a[6]), __fmt(a[7]), 'flags=' + (a[8] === 256 ? 'isControlFlowStart' : a[8] === 512 ? 'isInControlFlow' : a[8])],
      ɵɵconditional: (a) => a.length > 1 ? [String(a[0]), __fmt(a[1])] : [String(a[0])],
      bindingUpdated: (a) => { globalThis.__lastBU = a[0]; return ['lView', String(a[1]), 'old=' + __fmt(a[0][a[1]]), 'new=' + __fmt(a[2])]; },
      removeLViewFromLContainer: (a) => ['LContainer（' + (a[0].length - 10) + ' 個）', String(a[1])],
      createAndRenderEmbeddedLView: (a) => ['lView', 'TNode#' + a[1].index + '（' + (a[1].tView?.template?.name ?? '') + '）', __fmt(a[2]), '…'],
      addLViewToLContainer: (a) => ['LContainer', __vid(a[1]), String(a[2]), 'addToDOM=' + a[3]],
      destroyLView: (a) => ['tView', __vid(a[1])],
      detectChangesInternal: () => ['lView'],
      checkNoChangesInternal: () => ['lView'],
    });
    globalThis.__fmtRet = {createAndRenderEmbeddedLView: (r) => __vid(r), removeLViewFromLContainer: (r) => (r ? __vid(r) : 'undefined')};
    globalThis.__post = {
      ɵɵconditional: (a) => {
        if (a[0] === -1 || !__lastBU) return;
        const cont = __lastBU[28 + a[0]];
        const v = cont && cont[10];
        return v ? `表示中の ${__vid(v)} の CONTEXT = ${__fmt(v[8])}` : undefined;
      },
    };
  });
  const res = [];
  for (const [comp, label, prop, vals] of COMPS) {
    const steps = await page.evaluate((comp, prop, vals, U) => {
      const d = window.__demo;
      const steps = [];
      let m;
      const html = () => m.host.innerHTML.replace(/ _ng\w+-\w+-c\d+=""/g, '').replace(/<!--[^>]*-->/g, '<!---->');
      let firstInput;
      const take = (label, f) => {
        __log.length = 0; __on = true;
        try { f(); } finally { __on = false; }
        const inp = m.host.querySelector('input');
        if (inp && !firstInput) firstInput = inp;
        steps.push({label, calls: __log.slice(), dom: html() + (inp ? (inp === firstInput ? '（input は最初と同じ要素）' : '（input は作り直された別の要素）') : '')});
      };
      take('初回（作成と最初の更新）', () => { m = d.mount(comp); d.appRef.tick(); });
      take('値を変えずにもう一度検査', () => { m.ref.changeDetectorRef.detectChanges(); });
      for (const [l, v] of vals) take(l, () => { m.ref.instance[prop].set(v === U ? undefined : v); d.appRef.tick(); });
      m.ref.destroy();
      return steps;
    }, comp, prop, vals, U);
    res.push({comp, label, template: templateOf(js0, comp), steps});
  }
  return {res};
});
const unesc = (s) => s.replace(/\\u0275/g, 'ɵ');
// 分岐のテンプレート関数（Ch5If_Conditional_0_Template など）も抜く
function subTemplates(comp) {
  const re = new RegExp(`\\nfunction ${comp}_(?:Conditional|Case)_\\d+_Template\\(rf, ctx\\) \\{[\\s\\S]*?\\n\\}`, 'g');
  return (js0.match(re) || []).map((s) => unesc(s.trim()));
}
for (const r of out.res) {
  console.log('==', r.comp, r.label);
  console.log(r.template);
  console.log(subTemplates(r.comp).join('\n'));
  for (const s of r.steps) {
    console.log('--', s.label, '| DOM:', s.dom);
    console.log(traceText(splitPasses(s.calls).first).replace(/^/gm, '  '));
  }
}
const SCENES = [];
for (const r of out.res) {
  r.steps.forEach((s, i) => {
    const {first, check} = splitPasses(s.calls);
    const cond = first.filter((c) => c.fn === 'ɵɵconditional');
    const blocks = [];
    if (i === 0) blocks.push({title: 'コンパイラが書いたテンプレート関数（dev ビルドの main.js から）', text: [r.template, ...subTemplates(r.comp)].join('\n\n')});
    blocks.push({title: '1 回目の検査で呼ばれた関数（字下げ = 呼び出しの深さ）', text: traceText(first) || '（呼ばれない）'});
    if (check.length) blocks.push({title: '開発モードの 2 回目の検査（checkNoChanges）', text: traceText(check)});
    SCENES.push({
      group: r.label,
      key: r.comp + '-' + i,
      label: s.label,
      metrics: [
        {label: 'ɵɵconditional が受け取った番号', value: cond.map((c) => c.args[0]).join(', ') || '—'},
        {label: '作ったビュー', value: first.filter((c) => c.fn === 'createAndRenderEmbeddedLView').map((c) => c.ret).join(', ') || 'なし'},
        {label: '外したビュー', value: `${first.filter((c) => c.fn === 'removeLViewFromLContainer').length} 回（中身があったのは ${first.filter((c) => c.fn === 'destroyLView').length} 回）`},
        {label: '描いた後', value: s.dom},
      ],
      blocks,
    });
  });
}
writeData('inx-conditional', '第 5 回の記録（手元の記録のスクリプト rec-ch5.mjs を @angular/core 22.2.7 の dev ビルドと headless Chrome で走らせた出力）', {SCENES}, {RECORD_SCRIPT: './rec-ch5.mjs'});

```

## テストと直し方

- packages/core/test/acceptance/control\_flow\_if\_spec.ts の `describe('control flow - if')`（:35）は、`it('should add and remove views based on conditions change')`（:36）・`it('should expose expression value in context')`（:49）・`it('should destroy all views if there is nothing to display')`（:197）などで、出し入れと別名を文字で確かめます。
- control\_flow\_switch\_spec.ts の `describe('control flow - switch')`（:22）は、`it('should show a template based on a matching case')`（:23）・`it('should support consecutive cases for the same block')`（:227）などです。
- 4 節の「同じ分岐ならビューと要素が残る」を、要素の同一性で確かめる spec はありません（:49 は文字だけ）。

📄 `ターミナル（8576f161ae4 の作業木で実行）`

```
git -C ../angular-fix worktree add <作業木> 8576f161ae4
cd <作業木> && pnpm install --frozen-lockfile --offline
pnpm bazel test //packages/core/test/acceptance:acceptance \
  --nocache_test_results --test_output=all \
  "--test_arg=--filter=^control flow - (if|switch) "
```

📄 `出力（抜粋）`

```
Ran 41 of 2693 specs
41 specs, 0 failures
//packages/core/test/acceptance:acceptance                  PASSED
（下の it を足した版は Ran 42 of 2694 specs / 42 specs, 0 failures。2026-12-05 に実行）
```

1. **足すなら：同じ分岐で新しい値を渡しても要素が同じ**

   control\_flow\_if\_spec.ts の `it('should destroy all views if there is nothing to display')` の前に次の it を足して作業木で走らせると、42 specs, 0 failures でした。#72095 のような変更を入れるときは、この it が「既定の振る舞い」を守る側になります。

📄 `control_flow_if_spec.ts に足した it（作業木で実行、本家には入っていない）`

```
it('should keep the rendered view when the condition stays truthy with a new value', async () => {
  @Component({
    template: '@if (item(); as it) {<input [attr.aria-label]="it.title">}',
  })
  class TestComponent {
    item = signal<{title: string} | null>({title: 'A'});
  }

  const fixture = TestBed.createComponent(TestComponent);
  await fixture.whenStable();
  const first = fixture.nativeElement.querySelector('input');
  expect(first.getAttribute('aria-label')).toBe('A');

  fixture.componentInstance.item.set({title: 'B'});
  await fixture.whenStable();
  const second = fixture.nativeElement.querySelector('input');
  // `ɵɵconditional` compares only the branch index, so the same view (and element) is reused.
  expect(second).toBe(first);
  expect(second.getAttribute('aria-label')).toBe('B');
});
```

## 聞かれそうな質問

**Q. @if が true から別の truthy な値に変わると、中のコンポーネントは作り直されますか。**

作り直されません。`ɵɵconditional` が比べるのは分岐の番号だけで（control\_flow.ts:201）、同じなら文脈を差し替えるだけです（:236〜242）。デモの「同じ分岐のまま別の値」で input が同じ要素のまま残ります。

**Q. @else の無い @if で条件が false のとき、何が渡りますか。**

`-1` です（control\_flow.ts:183〜184）。前の分岐のビューを外して壊し、何も作りません。

**Q. ɵɵconditionalCreate と ɵɵconditionalBranchCreate はなぜ分かれているのですか。**

TNode に立てる印を分けるためです。最初の分岐に `isControlFlowStart`、残りに `isInControlFlow` を立て（control\_flow.ts:97・172）、ハイドレーションで使われなかったサーバーの分岐を探す範囲の端にします。

**Q. as で受けた値は、どこに入っていますか。**

分岐のビューの LView の `CONTEXT`（8 番）です。分岐の中のテンプレート関数の `ctx` がそれで、`ctx.name` のように読みます。

**Q. 分岐を行き来すると、前のビューは取っておかれますか。**

取っておかれません。外したビューは `destroyLView` で壊され、戻ってきたときは新しく作られます（デモの n = 1 に戻す場面、ビュー #4）。

## 読み終えて

- @if と @switch は、作成で分岐の数だけの入れ物を並べ、更新で見せる番号を 1 つ渡すだけの形にコンパイルされる。
- 最初の分岐と残りの分岐は TNode の印だけが違い、その印はハイドレーションの後片付けが読む。
- ɵɵconditional は番号だけを比べる。同じ番号なら as の値を CONTEXT に入れ直し、ビューも要素も残る。
- 分岐を移るたびにビューは壊して作り直され、使い回されない。

---

← 前: [スタイルの束縛の残り：静的な値・ホストの束縛・residual](04-inx-styling-maps.md)  
次: [@for の命令：ɵɵrepeaterCreate・ɵɵrepeater と差分の取り方](06-inx-repeater.md) →
