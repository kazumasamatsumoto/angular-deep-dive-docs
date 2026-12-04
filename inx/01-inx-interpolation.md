[目次](../README.md) › [テンプレートの命令の読み残し：補間・スタイル・制御フロー・要素の命令を行で埋める](README.md) › 第 1 回 / 全 12 回

# {{ }} の命令：textInterpolate と interpolation1〜8

> instructions/text\_interpolation.ts と interpolation.ts：ɵɵtextInterpolate・ɵɵtextInterpolate1〜8・ɵɵtextInterpolateV が bindingUpdated を何個ずつ調べるか、interpolation1〜8 と interpolationV が前と後ろの文字を足して NO\_CHANGE を返す条件、束縛のインデックスの進め方、引数の数で命令が分かれる理由。

angular/angular · 読了 約 12 分 · 発展 · [サイトで読む（デモが動きます）](https://angular-deep-dive-cyan.vercel.app/chapter/inx-interpolation)

---

この章で分かること：`{{ a }}-{{ b }}` のようなテキストの補間が、式の個数ごとに別の命令（`ɵɵtextInterpolate`・`ɵɵtextInterpolate1`〜`8`・`ɵɵtextInterpolateV`）になる理由と、それぞれが `bindingUpdated` を何回呼び、いつ `NO_CHANGE` を返して DOM に触らないかです。束縛の番号（bindingIndex）を 1 つずつ進めるか、まとめて進めるかの違いも読みます。

読む対象は packages/core/src/render3/instructions/text\_interpolation.ts と instructions/interpolation.ts（下請けの bindings.ts・util/stringify\_utils.ts も少し）です。1 個の場合（`ɵɵtextInterpolate` → `ɵɵtextInterpolate1` → `interpolation1`）と `bindingUpdated` の比べ方は [ivy-update-instructions](../ivy/10-ivy-update-instructions.md) の 3 節と 6 節で読んだので、この章は 2 個目から先です。

1. **1. {{ }} の命令**（この章）
2. [2. 属性やプロパティの中の補間](02-inx-value-interpolation.md)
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

## 1. 命令の名前は式の個数で決まる

📄 `angular/packages/core/src/render3/instructions/text_interpolation.ts` L28–47 （▶ の行: 31–33, 35–37, 39, 41–42, 44, 46–47）

````ts
28 │ /**
29 │  *
30 │  * Update text content with a lone bound value
31 ▶  *
32 ▶  * Used when a text node has 1 interpolated value in it, an no additional text
33 ▶  * surrounds that interpolated value:
34 │  *
35 ▶  * ```html
36 ▶  * <div>{{v0}}</div>
37 ▶  * ```
38 │  *
39 ▶  * Its compiled representation is:
40 │  *
41 ▶  * ```ts
42 ▶  * ɵɵtextInterpolate(v0);
43 │  * ```
44 ▶  * @returns itself, so that it may be chained.
45 │  * @see textInterpolateV
46 ▶  * @codeGenApi
47 ▶  */
````

32 行目のとおり、`ɵɵtextInterpolate` は「式が 1 つで、前後に文字が無い」ときだけの命令です。前後に文字があれば `ɵɵtextInterpolate1('prefix', v0, 'suffix')`、式が 2 つなら `ɵɵtextInterpolate2`、と式の個数が名前の数字になります。どれを選ぶかはコンパイラの仕事で、instruction.ts の `collateInterpolationArgs`（instruction.ts:993 で「式 1 つで前後が空」を見分ける）と `TEXT_INTERPOLATE_CONFIG` の `(n - 1) / 2`（instruction.ts:1070）が決めます。この流れは [compiler-reify-emit](../compiler/16-compiler-reify-emit.md) で読みました。

下のデモの記録で、実際にコンパイラが書いたテンプレート関数を見られます。`<p>{{ v[0]() }}</p>` は `ɵɵtextInterpolate(ctx.v[0]())`、式が 2 つで後ろに文字が無い `{{ a }}-{{ b }}` は `ɵɵtextInterpolate2("", a, "-", b)` で、最後の空の文字は渡りません（instruction.ts:1128 の `pop()`。2025-02 の c73520bb74f で入りました）。式が 9 個になると `ɵɵtextInterpolateV([...])` に変わり、引数が 1 つの配列になります。

## 2. ɵɵtextInterpolateN：どれも同じ 3 行

📄 `angular/packages/core/src/render3/instructions/text_interpolation.ts` L85–117 （▶ の行: 98, 100–102, 104, 109, 111–116）

````ts
 85 │ /**
 86 │  *
 87 │  * Update text content with 2 bound values surrounded by other text.
 88 │  *
 89 │  * Used when a text node has 2 interpolated values in it:
 90 │  *
 91 │  * ```html
 92 │  * <div>prefix{{v0}}-{{v1}}suffix</div>
 93 │  * ```
 94 │  *
 95 │  * Its compiled representation is:
 96 │  *
 97 │  * ```ts
 98 ▶  * ɵɵtextInterpolate2('prefix', v0, '-', v1, 'suffix');
 99 │  * ```
100 ▶  * @returns itself, so that it may be chained.
101 ▶  * @see textInterpolateV
102 ▶  * @codeGenApi
103 │  */
104 ▶ export function ɵɵtextInterpolate2(
105 │   prefix: string,
106 │   v0: any,
107 │   i0: string,
108 │   v1: any,
109 ▶   suffix?: string,
110 │ ): typeof ɵɵtextInterpolate2 {
111 ▶   const lView = getLView();
112 ▶   const interpolated = interpolation2(lView, prefix, v0, i0, v1, suffix);
113 ▶   if (interpolated !== NO_CHANGE) {
114 ▶     textBindingInternal(lView, getSelectedIndex(), interpolated as string);
115 ▶   }
116 ▶   return ɵɵtextInterpolate2;
117 │ }
````

1. **111 行目：今の LView を取る**

   LView は「このビューの値の箱」の配列です（[ivy-lview](../ivy/06-ivy-lview.md)）。命令は引数で LView を受け取らず、グローバルな状態（LFrame）から読みます。
2. **112 行目：文字列を作るのは interpolation2**

   前の値と比べて、どれか 1 つでも変わっていれば結合した文字列、全部同じなら `NO_CHANGE` を返します（3 節）。
3. **113〜114 行目：変わったときだけ DOM へ**

   `textBindingInternal`（text\_interpolation.ts:460）が、`getSelectedIndex()` の番号のテキストノードに `renderer.setValue` で書きます。番号を 114 行目で初めて読むのは、2019-08 の 6eb9c2fab0e（「値が変わらないときはグローバルな状態を読まない」）の変更です。それまでは関数の頭で読んでいました。
4. **109 行目・116 行目：suffix は省略でき、戻り値は自分**

   109 行目の `suffix?` は 1 節の `pop()` に合わせた形です。116 行目で自分自身を返すのは 100 行目のコメントのとおり「つなげて呼ぶ（chain）」ためですが、コンパイラのつなげる段（phases/chaining.ts:14〜50 の `CHAIN_COMPATIBILITY`）にテキストの補間の命令は入っていません。テキストの補間は 1 つごとに `ɵɵadvance` で選ぶノードが変わるので、つなげる相手がいないからです。戻り値は使われません。

📄 `angular/packages/core/src/render3/instructions/text_interpolation.ts` L396–422 （▶ の行: 397–398, 417–419, 421）

```ts
396 │ ): typeof ɵɵtextInterpolate8 {
397 ▶   const lView = getLView();
398 ▶   const interpolated = interpolation8(
399 │     lView,
400 │     prefix,
401 │     v0,
402 │     i0,
403 │     v1,
404 │     i1,
405 │     v2,
406 │     i2,
407 │     v3,
408 │     i3,
409 │     v4,
410 │     i4,
411 │     v5,
412 │     i5,
413 │     v6,
414 │     i6,
415 │     v7,
416 │     suffix,
417 ▶   );
418 ▶   if (interpolated !== NO_CHANGE) {
419 ▶     textBindingInternal(lView, getSelectedIndex(), interpolated as string);
420 │   }
421 ▶   return ɵɵtextInterpolate8;
422 │ }
```

8 個の版も中身は同じで、398〜417 行目で 17 個の引数を `interpolation8` にそのまま渡すだけです。1〜8 の 8 つの関数は、引数の並びのほかに違いがありません。

## 3. interpolation2〜8：bindingUpdated を組み合わせる

📄 `angular/packages/core/src/render3/instructions/interpolation.ts` L70–108 （▶ の行: 79, 81–83, 85, 100–103, 105, 107）

```ts
 70 │ /**
 71 │  * Creates an interpolation binding with 2 expressions.
 72 │  */
 73 │ export function interpolation2(
 74 │   lView: LView,
 75 │   prefix: string,
 76 │   v0: any,
 77 │   i0: string,
 78 │   v1: any,
 79 ▶   suffix = '',
 80 │ ): string | NO_CHANGE {
 81 ▶   const bindingIndex = getBindingIndex();
 82 ▶   const different = bindingUpdated2(lView, bindingIndex, v0, v1);
 83 ▶   incrementBindingIndex(2);
 84 │ 
 85 ▶   return different ? prefix + renderStringify(v0) + i0 + renderStringify(v1) + suffix : NO_CHANGE;
 86 │ }
 87 │ 
 88 │ /**
 89 │  * Creates an interpolation binding with 3 expressions.
 90 │  */
 91 │ export function interpolation3(
 92 │   lView: LView,
 93 │   prefix: string,
 94 │   v0: any,
 95 │   i0: string,
 96 │   v1: any,
 97 │   i1: string,
 98 │   v2: any,
 99 │   suffix = '',
100 ▶ ): string | NO_CHANGE {
101 ▶   const bindingIndex = getBindingIndex();
102 ▶   const different = bindingUpdated3(lView, bindingIndex, v0, v1, v2);
103 ▶   incrementBindingIndex(3);
104 │ 
105 ▶   return different
106 │     ? prefix + renderStringify(v0) + i0 + renderStringify(v1) + i1 + renderStringify(v2) + suffix
107 ▶     : NO_CHANGE;
108 │ }
```

📄 `angular/packages/core/src/render3/bindings.ts` L93–116 （▶ の行: 100–102, 109, 111–116）

```ts
 93 │ /** Updates 3 bindings if changed, then returns whether any was updated. */
 94 │ export function bindingUpdated3(
 95 │   lView: LView,
 96 │   bindingIndex: number,
 97 │   exp1: any,
 98 │   exp2: any,
 99 │   exp3: any,
100 ▶ ): boolean {
101 ▶   const different = bindingUpdated2(lView, bindingIndex, exp1, exp2);
102 ▶   return bindingUpdated(lView, bindingIndex + 2, exp3) || different;
103 │ }
104 │ 
105 │ /** Updates 4 bindings if changed, then returns whether any was updated. */
106 │ export function bindingUpdated4(
107 │   lView: LView,
108 │   bindingIndex: number,
109 ▶   exp1: any,
110 │   exp2: any,
111 ▶   exp3: any,
112 ▶   exp4: any,
113 ▶ ): boolean {
114 ▶   const different = bindingUpdated2(lView, bindingIndex, exp1, exp2);
115 ▶   return bindingUpdated2(lView, bindingIndex + 2, exp3, exp4) || different;
116 ▶ }
```

`interpolation2` は 81 行目で束縛の番号を読み、82 行目で `bindingUpdated2` に 2 つの値を比べさせ、83 行目で番号を 2 つ進めます。`bindingUpdated2` は「1 つ目を比べて覚え、2 つ目を `||` の左に置いて必ず呼ぶ」関数でした（[ivy-update-instructions](../ivy/10-ivy-update-instructions.md) の 3 節）。bindings.ts の 101〜102 行目・114〜115 行目も同じ形で、`bindingUpdated3` は「2 + 1」、`bindingUpdated4` は「2 + 2」です。どの段でも新しい呼び出しが `||` の左にあるので、**先の値が変わっていても、後ろの値の比較と保存は飛ばされません。**飛ばすと、後ろの箱に前回より古い値が残り、次の検査で「変わった」と誤って判定されるからです。

📄 `angular/packages/core/src/render3/instructions/interpolation.ts` L142–177 （▶ の行: 159–162, 164）

```ts
142 │ /**
143 │  * Creates an interpolation binding with 5 expressions.
144 │  */
145 │ export function interpolation5(
146 │   lView: LView,
147 │   prefix: string,
148 │   v0: any,
149 │   i0: string,
150 │   v1: any,
151 │   i1: string,
152 │   v2: any,
153 │   i2: string,
154 │   v3: any,
155 │   i3: string,
156 │   v4: any,
157 │   suffix = '',
158 │ ): string | NO_CHANGE {
159 ▶   const bindingIndex = getBindingIndex();
160 ▶   let different = bindingUpdated4(lView, bindingIndex, v0, v1, v2, v3);
161 ▶   different = bindingUpdated(lView, bindingIndex + 4, v4) || different;
162 ▶   incrementBindingIndex(5);
163 │ 
164 ▶   return different
165 │     ? prefix +
166 │         renderStringify(v0) +
167 │         i0 +
168 │         renderStringify(v1) +
169 │         i1 +
170 │         renderStringify(v2) +
171 │         i2 +
172 │         renderStringify(v3) +
173 │         i3 +
174 │         renderStringify(v4) +
175 │         suffix
176 │     : NO_CHANGE;
177 │ }
```

📄 `angular/packages/core/src/render3/instructions/interpolation.ts` L265–292 （▶ の行: 288–291）

```ts
265 │ /**
266 │  * Creates an interpolation binding with 8 expressions.
267 │  */
268 │ export function interpolation8(
269 │   lView: LView,
270 │   prefix: string,
271 │   v0: any,
272 │   i0: string,
273 │   v1: any,
274 │   i1: string,
275 │   v2: any,
276 │   i2: string,
277 │   v3: any,
278 │   i3: string,
279 │   v4: any,
280 │   i4: string,
281 │   v5: any,
282 │   i5: string,
283 │   v6: any,
284 │   i6: string,
285 │   v7: any,
286 │   suffix = '',
287 │ ): string | NO_CHANGE {
288 ▶   const bindingIndex = getBindingIndex();
289 ▶   let different = bindingUpdated4(lView, bindingIndex, v0, v1, v2, v3);
290 ▶   different = bindingUpdated4(lView, bindingIndex + 4, v4, v5, v6, v7) || different;
291 ▶   incrementBindingIndex(8);
292 │ 
```

| 関数 | 比べ方（行） | 番号の進め方 |
| --- | --- | --- |
| `interpolation1` | `bindingUpdated`（interpolation.ts:66） | `nextBindingIndex()` で 1 つ |
| `interpolation2` | `bindingUpdated2`（82） | `incrementBindingIndex(2)`（83） |
| `interpolation3` | `bindingUpdated3`（102） | 3（103） |
| `interpolation4` | `bindingUpdated4`（interpolation.ts:126） | 4（:127） |
| `interpolation5` | `bindingUpdated4` + `bindingUpdated`（160〜161） | 5（162） |
| `interpolation6` | `bindingUpdated4` + `bindingUpdated2`（interpolation.ts:199〜200） | 6（:201） |
| `interpolation7` | `bindingUpdated4` + `bindingUpdated3`（interpolation.ts:242〜243） | 7（:244） |
| `interpolation8` | `bindingUpdated4` × 2（289〜290） | 8（291） |

5〜8 個は「4 個の組 + 残り」です。161 行目・290 行目の番号は `bindingIndex + 4` と手で足していて、関数の中では lFrame の番号を動かしません。最後に 162 行目・291 行目でまとめて進めます。`incrementBindingIndex` は「今の番号を返してから count だけ足す」関数です（[ivy-lframe](../ivy/15-ivy-lframe.md)）。どの版も、比べる前に番号を読み、比べた後に式の数だけ進めるので、次の命令は必ず自分の次の箱から始まります。

![Ch1Two の LView（2 つの p と 2 つのテキスト、式は合わせて 3 つ）。28 番からが要素とテキストの箱（decls）、32 番からが束縛の箱（vars）。ɵɵtextInterpolate が 32 番を、ɵɵtextInterpolate2 が 33・34 番を使う](../assets/inx-interpolation-1.svg)

*Ch1Two の LView（2 つの p と 2 つのテキスト、式は合わせて 3 つ）。28 番からが要素とテキストの箱（decls）、32 番からが束縛の箱（vars）。ɵɵtextInterpolate が 32 番を、ɵɵtextInterpolate2 が 33・34 番を使う*

## 4. 9 個以上：interpolationV は配列を回す

📄 `angular/packages/core/src/render3/instructions/text_interpolation.ts` L424–455 （▶ の行: 425, 430, 436–438, 441–443, 448, 450–451）

````ts
424 │ /**
425 ▶  * Update text content with 9 or more bound values other surrounded by text.
426 │  *
427 │  * Used when the number of interpolated values exceeds 8.
428 │  *
429 │  * ```html
430 ▶  * <div>prefix{{v0}}-{{v1}}-{{v2}}-{{v3}}-{{v4}}-{{v5}}-{{v6}}-{{v7}}-{{v8}}-{{v9}}suffix</div>
431 │  * ```
432 │  *
433 │  * Its compiled representation is:
434 │  *
435 │  * ```ts
436 ▶  * ɵɵtextInterpolateV(
437 ▶  *  ['prefix', v0, '-', v1, '-', v2, '-', v3, '-', v4, '-', v5, '-', v6, '-', v7, '-', v9,
438 ▶  *  'suffix']);
439 │  * ```
440 │  *.
441 ▶  * @param values The collection of values and the strings in between those values, beginning with
442 ▶  * a string prefix and ending with a string suffix.
443 ▶  * (e.g. `['prefix', value0, '-', value1, '-', value2, ..., value99, 'suffix']`)
444 │  *
445 │  * @returns itself, so that it may be chained.
446 │  * @codeGenApi
447 │  */
448 ▶ export function ɵɵtextInterpolateV(values: any[]): typeof ɵɵtextInterpolateV {
449 │   const lView = getLView();
450 ▶   const interpolated = interpolationV(lView, values);
451 ▶   if (interpolated !== NO_CHANGE) {
452 │     textBindingInternal(lView, getSelectedIndex(), interpolated as string);
453 │   }
454 │   return ɵɵtextInterpolateV;
455 │ }
````

📄 `angular/packages/core/src/render3/instructions/interpolation.ts` L16–51 （▶ の行: 19–24, 29, 31–33, 35, 37, 39–41, 44–48）

```ts
16 │ /**
17 │  * Create interpolation bindings with a variable number of expressions.
18 │  *
19 ▶  * If there are 1 to 8 expressions `interpolation1()` to `interpolation8()` should be used instead.
20 ▶  * Those are faster because there is no need to create an array of expressions and iterate over it.
21 ▶  *
22 ▶  * `values`:
23 ▶  * - has static text at even indexes,
24 ▶  * - has evaluated expressions at odd indexes.
25 │  *
26 │  * Returns the concatenated string when any of the arguments changes, `NO_CHANGE` otherwise.
27 │  */
28 │ export function interpolationV(lView: LView, values: any[]): string | NO_CHANGE {
29 ▶   ngDevMode && assertLessThan(2, values.length, 'should have at least 3 values');
30 │   let isBindingUpdated = false;
31 ▶   let bindingIndex = getBindingIndex();
32 ▶ 
33 ▶   for (let i = 1; i < values.length; i += 2) {
34 │     // Check if bindings (odd indexes) have changed
35 ▶     isBindingUpdated = bindingUpdated(lView, bindingIndex++, values[i]) || isBindingUpdated;
36 │   }
37 ▶   setBindingIndex(bindingIndex);
38 │ 
39 ▶   if (!isBindingUpdated) {
40 ▶     return NO_CHANGE;
41 ▶   }
42 │ 
43 │   // Build the updated content
44 ▶   let content = values[0];
45 ▶   for (let i = 1; i < values.length; i += 2) {
46 ▶     // The condition is to prevent an out-of-bound read
47 ▶     content += renderStringify(values[i]) + (i + 1 !== values.length ? values[i + 1] : '');
48 ▶   }
49 │ 
50 │   return content;
51 │ }
```

1. **19〜20 行目：なぜ 1〜8 を別の関数にしたか**

   V の版は呼ぶ側で配列を 1 つ作り、ここで回します。1〜8 の版は配列を作らず、決まった数の引数で書き下してあるので速い、とコメントが理由を書いています。8 で切ったのは「4 個の組 × 2」まで（3 節）です。
2. **31〜37 行目：番号を手元の変数で進め、最後に 1 回だけ書き戻す**

   33 行目の `i` は 1・3・5… の奇数で、式だけを拾います。35 行目は `bindingUpdated(...) || isBindingUpdated` の順なので、ここでも全部の式が比べられ、保存されます。37 行目の `setBindingIndex` で、lFrame の番号を式の数だけ進めた位置にします。
3. **39〜41 行目：全部同じなら文字列を作らない**

   文字列の結合（44〜48 行目）は「どれかが変わった」ときだけです。1〜8 の版の三項演算子と同じ順番です。
4. **46〜47 行目：最後が式で終わる配列**

   1 節の `pop()` で、最後の文字が空なら配列の長さは偶数になり、最後の要素が式になります。47 行目の `i + 1 !== values.length` は、その最後の式の後ろを読みに行かないための条件で、c73520bb74f で足されました（同じ変更で「長さは奇数」の assert が消えています）。

コメントのほうは追いついていません。441〜443 行目は「配列は文字の prefix で始まり suffix で終わる」と書きますが、いまは式で終わることがあります。436〜438 行目の「compiled representation」の例は、430 行目のテンプレートの `v8` を飛ばして `v7, '-', v9` と書いています。425 行目の「other surrounded by text」も語順が崩れています。どれも動きには関わりません。

## 5. 値を文字にする：renderStringify

📄 `angular/packages/core/src/render3/util/stringify_utils.ts` L13–25 （▶ の行: 19–22, 24）

```ts
13 │ /**
14 │  * Used for stringify render output in Ivy.
15 │  * Important! This function is very performance-sensitive and we should
16 │  * be extra careful not to introduce megamorphic reads in it.
17 │  * Check `core/test/render3/perf/render_stringify` for benchmarks and alternate implementations.
18 │  */
19 ▶ export function renderStringify(value: unknown): string {
20 ▶   if (typeof value === 'string') return value;
21 ▶   if (value == null) return '';
22 ▶   // Use `String` so that it invokes the `toString` method of the value. Note that this
23 │   // appears to be faster than calling `value.toString` (see `render_stringify` benchmark).
24 ▶   return String(value);
25 │ }
```

20 行目で文字列はそのまま、21 行目で `null` と `undefined` は空の文字、24 行目でそれ以外は `String(value)` です。大事なのは順番で、**比べるのは文字にする前の値**です（interpolation.ts:66・82 などは `v0` をそのまま `bindingUpdated` に渡す）。そのため、デモの「2 つのテキスト」で `1` → `"1"`、`null` → `undefined` と変えると、画面の文字は同じなのに `bindingUpdated` は true になり、テキストノードに同じ文字が書き直されます。逆に `NaN` → `NaN` は `Object.is` が同じと見るので、書き直しません。

## 6. デモ：式の個数と bindingUpdated の回数

> **🧪 記録：@angular/core 22.2.7 の dev ビルドで、テキストの補間の命令を包んで数える**
>
> 手元の記録のスクリプト rec-ch1.mjs は、式の個数を変えた小さなコンポーネント（1・2・3・5・8・9 個と「2 つのテキスト」）を `ng build --configuration development` で組み、出力の main.js の `ɵɵtextInterpolate…`・`interpolation…`・`bindingUpdated…`・`textBindingInternal` を「引数と戻り値を書き留めてから本物を呼ぶ関数」に差し替えて、headless Chrome で動かしました。コンポーネントは値を変えずに検査する場面のために `ChangeDetectionStrategy.Eager` にしています。開発モードでは `appRef.tick()` の後に checkNoChanges の 2 回目の検査が走るので、それも分けて載せました。
>
> ▶ [このデモはサイトで動かせます](https://angular-deep-dive-cyan.vercel.app/chapter/inx-interpolation)

- 「値を変えずにもう一度検査」では、どの個数でも `bindingUpdated` は式の数だけ呼ばれ、全部 false、`interpolation…` は `NO_CHANGE`、テキストノードへの書き込みは 0 回です。
- 5 個で `v[0]` だけ変えると、`bindingUpdated4` の中の 4 回と、外の 1 回の合わせて 5 回が呼ばれ、true は 1 回です。8 個は 8 回、9 個（V）は入れ子なしで 9 回です。
- 束縛の番号は 30 から始まります。LView の頭（HEADER\_OFFSET）が 28 個、`<p>` とテキストの 2 個（decls: 2）の後ろだからです。テンプレート関数の上の `vars` は式の個数と同じです（[compiler-slots-vars](../compiler/12-compiler-slots-vars.md)）。
- 開発モードの 2 回目の検査は、同じ命令を同じ値で呼び直し、全部 false になることを確かめるだけです（[cd-check-no-changes](../cd/07-cd-check-no-changes.md)）。

📄 `記録のスクリプト rec-ch1.mjs`

```js
// 第 1 回の記録：{{ }} の個数ごとに、テンプレート関数・命令・bindingUpdated・DOM の書き込みを取る
import {writeFileSync} from 'node:fs';
import {build, patch, run, templateOf, clean} from './lib.mjs';

const N = ['1', '2', '3', '4', '5', '6', '7', '8', 'V'];
const names = [
  'ɵɵtextInterpolate', ...N.map((n) => 'ɵɵtextInterpolate' + n),
  ...N.map((n) => 'interpolation' + n),
  'bindingUpdated', 'bindingUpdated2', 'bindingUpdated3', 'bindingUpdated4',
  'textBindingInternal', 'detectChangesInternal', 'checkNoChangesInternal',
];
const js0 = build();
const js = patch(js0, names);
const COMPS = [
  ['Ch1N0', '{{ v0 }} だけ'],
  ['Ch1N1', '1 個（前後に文字）'],
  ['Ch1N2', '2 個'],
  ['Ch1N3', '3 個'],
  ['Ch1N5', '5 個'],
  ['Ch1N8', '8 個'],
  ['Ch1N9', '9 個'],
  ['Ch1Two', '2 つのテキスト（値の型）'],
];
const out = await run(js, async (page, consoleMsgs) => {
  await page.evaluate(() => {
    __fmtArgs.bindingUpdated = (a) => ['lView', String(a[1]), 'old=' + __fmt(a[0][a[1]]), 'new=' + __fmt(a[2])];
    const lv = (a) => ['lView', ...a.slice(1).map((x) => __fmt(x))];
    for (const n of ['1','2','3','4','5','6','7','8','V']) __fmtArgs['interpolation' + n] = lv;
    __fmtArgs.bindingUpdated2 = __fmtArgs.bindingUpdated3 = __fmtArgs.bindingUpdated4 = lv;
    __fmtArgs.detectChangesInternal = __fmtArgs.checkNoChangesInternal = (a) => ['lView'];
    __fmtArgs.textBindingInternal = (a) => ['lView', String(a[1]), __fmt(a[2])];
  });
  const res = [];
  for (const [comp, label] of COMPS) {
    const steps = await page.evaluate((comp) => {
      const d = window.__demo;
      const steps = [];
      const take = (label, f) => {
        __log.length = 0; __on = true;
        try { f(); } finally { __on = false; }
        steps.push({label, calls: __log.slice(), dom: m.host.innerText});
      };
      let m;
      take('初回（作成 → 最初の更新）', () => { m = d.mount(comp); d.appRef.tick(); });
      const inst = m.ref.instance;
      take('値を変えずにもう一度検査', () => { m.ref.changeDetectorRef.detectChanges(); });
      if (comp === 'Ch1Two') {
        take('v[0] を数の 1 に', () => { inst.v[0].set(1); d.appRef.tick(); });
        take('v[0] を文字の "1" に', () => { inst.v[0].set('1'); d.appRef.tick(); });
        take('v[0] を null に', () => { inst.v[0].set(null); d.appRef.tick(); });
        take('v[0] を undefined に', () => { inst.v[0].set(undefined); d.appRef.tick(); });
        take('v[2] を NaN に', () => { inst.v[2].set(NaN); d.appRef.tick(); });
        take('v[2] をもう一度 NaN に（検査を強制）', () => { inst.v[2].set(NaN); m.ref.changeDetectorRef.detectChanges(); });
      } else {
        take('v[0] だけ変える', () => { inst.v[0].set('A'); d.appRef.tick(); });
        const last = {Ch1N0: 0, Ch1N1: 0, Ch1N2: 1, Ch1N3: 2, Ch1N5: 4, Ch1N8: 7, Ch1N9: 8}[comp];
        if (last > 0) take(`v[${last}] だけ変える`, () => { inst.v[last].set('Z'); d.appRef.tick(); });
      }
      m.ref.destroy();
      return steps;
    }, comp);
    res.push({comp, label, template: templateOf(js0, comp), steps});
  }
  return {res, consoleMsgs};
});
writeFileSync('ch1.json', clean(JSON.stringify(out, null, 1)));
console.log(JSON.stringify(out.consoleMsgs));
for (const r of out.res) {
  console.log('==', r.comp, r.label);
  console.log(r.template);
  for (const s of r.steps) {
    console.log('--', s.label, '| DOM:', JSON.stringify(s.dom));
    for (const c of s.calls) console.log('  '.repeat(c.depth + 1) + c.fn + '(' + c.args.join(', ') + ') → ' + c.ret);
  }
}

// .data.ts に書き出す
import {traceText, splitPasses, writeData} from './emit.mjs';
const SCENES = [];
for (const r of out.res) {
  r.steps.forEach((s, i) => {
    const {first, check} = splitPasses(s.calls);
    const bu = first.filter((c) => c.fn === 'bindingUpdated');
    const interp = first.filter((c) => /^interpolation/.test(c.fn));
    const writes = first.filter((c) => c.fn === 'textBindingInternal');
    const blocks = [];
    if (i === 0) blocks.push({title: 'コンパイラが書いたテンプレート関数（dev ビルドの main.js から）', text: r.template});
    blocks.push({title: '1 回目の検査で呼ばれた命令と下請け（字下げ = 呼び出しの深さ）', text: traceText(first) || '（呼ばれない）'});
    if (check.length) blocks.push({title: '開発モードの 2 回目の検査（checkNoChanges）', text: traceText(check)});
    SCENES.push({
      group: r.label,
      key: r.comp + '-' + i,
      label: s.label,
      metrics: [
        {label: 'bindingUpdated の呼び出し', value: `${bu.length} 回（true ${bu.filter((c) => c.ret === 'true').length} 回）`},
        {label: 'interpolation の戻り値', value: interp.map((c) => c.ret).join(' / ') || '—'},
        {label: 'テキストノードへの書き込み', value: `${writes.length} 回`},
        {label: '要素の中の文字（innerText）', value: JSON.stringify(s.dom)},
      ],
      blocks,
    });
  });
}
writeData('inx-interpolation', '第 1 回の記録（手元の記録のスクリプト rec-ch1.mjs を @angular/core 22.2.7 の dev ビルドと headless Chrome で走らせた出力）', {SCENES}, {RECORD_SCRIPT: './rec-ch1.mjs'});

```

## テストと直し方

- 実行時の形は packages/core/test/acceptance/text\_spec.ts の `describe('text instructions')`（:13）が固めます。`it('should handle all flavors of interpolated text')`（:14）は 0〜9 個の補間を 1 回描いて文字を比べます。
- ただし、9 個の行（:18）は `…{{nine}}j` と後ろに文字があり、**式で終わる V の配列（4 節の 47 行目の条件）**は text\_spec では通りません。属性の側の `property_interpolation_spec.ts` の `it('should handle interpolations with 10+ values')`（:160）は式で終わる形を 1 回描きます。
- 「値が同じなら DOM に書かない」ことを数で確かめる spec は text\_spec にはありません。

📄 `ターミナル（8576f161ae4 の作業木で実行）`

```
git -C ../angular-fix worktree add <作業木> 8576f161ae4
cd <作業木> && pnpm install --frozen-lockfile --offline
pnpm bazel test //packages/core/test/acceptance:acceptance \
  --nocache_test_results --test_output=all \
  "--test_arg=--filter=^text instructions "
```

📄 `出力（抜粋）`

```
Ran 8 of 2693 specs
8 specs, 0 failures
//packages/core/test/acceptance:acceptance                  PASSED
（下の it を足した版は Ran 9 of 2694 specs / 9 specs, 0 failures。2026-12-05 に実行）
```

1. **足すなら：式で終わる 9 個以上の補間を、値を変えて 2 回描く**

   text\_spec.ts の末尾に次の it を足し、作業木で走らせると通りました（9 specs, 0 failures）。1 回目だけでなく、値を変えた 2 回目で 47 行目の道を通ります。

📄 `text_spec.ts に足した it（作業木で実行、本家には入っていない）`

```
it('should handle 9+ interpolations that end with an expression', () => {
  @Component({
    template: `<div>{{a}}{{a}}{{a}}{{a}}{{a}}{{a}}{{a}}{{a}}{{b()}}</div>`,
  })
  class App {
    a = 'x';
    b = signal('y');
  }

  const fixture = TestBed.createComponent(App);
  fixture.detectChanges();
  expect(fixture.nativeElement.textContent).toBe('xxxxxxxxy');

  fixture.componentInstance.b.set('z');
  fixture.detectChanges();
  expect(fixture.nativeElement.textContent).toBe('xxxxxxxxz');
});
```

1. **直すなら：コメントの 3 か所**

   text\_interpolation.ts の 425 行目・436〜438 行目・441〜443 行目と、interpolation.ts の 22〜24 行目（「奇数番目が式」は今も正しいが「最後は文字」とは限らない）です。振る舞いは変わらないので spec は要りません。

## 聞かれそうな質問

**Q. {{ a }} が 1 つ変わると、同じテキストの中のほかの式も比べ直されますか。**

はい。interpolation2〜8 は bindingUpdated2・3・4 で全部を比べ、新しい呼び出しを `||` の左に置いているので（bindings.ts:101〜102・114〜115、interpolation.ts:161・290）、1 つ目が変わっても残りも比べて保存します。デモの「v\[0\] だけ変える」で回数を確かめられます。

**Q. なぜ ɵɵtextInterpolate1〜8 と V に分かれているのですか。**

V は呼ぶたびに配列を作って回すので遅く、1〜8 は配列なしに書き下してあるからです（interpolation.ts:19〜20）。9 個以上だけが V（配列）を使います。

**Q. 値が変わらなかったとき、文字列は作られますか。**

作られません。比べた結果が false なら三項演算子の右側（interpolation.ts:85 など）や 39〜41 行目で `NO_CHANGE` を返し、結合も DOM への書き込みもしません。

**Q. null から undefined に変わると、DOM に書かれますか。**

書かれます。比べるのは文字にする前の値で、`Object.is(null, undefined)` は false だからです。どちらも renderStringify（stringify\_utils.ts:21）で空の文字になるので、同じ文字を書き直します（デモの「2 つのテキスト」）。

**Q. テキストの補間の命令はつなげて（chain して）呼ばれますか。**

呼ばれません。自分を返す形（text\_interpolation.ts:116 など）ですが、コンパイラのつなげる段の表（chaining.ts:14〜50）に入っていません。テキストごとに ɵɵadvance が挟まるからです。

## 読み終えて

- テキストの補間の命令は「interpolationN で文字列か NO\_CHANGE を作り、NO\_CHANGE でなければ選ばれたテキストノードに書く」の 3 行で、N は式の個数。
- interpolation2〜8 は bindingUpdated2・3・4 の組み合わせで、全部の式を必ず比べて保存し、最後に番号を式の数だけ進める。
- 9 個以上は interpolationV が配列を回す。最後の空の文字を落とす変更（c73520bb74f）に合わせて、式で終わる配列を読む条件がある。
- 比べるのは文字にする前の値なので、画面の文字が同じでも書き直すことがある。

---

← 前: [spec と issue を読む：translator と JIT 向けの変換を固めているもの](../trx/12-trx-tests-issues.md)  
次: [属性やプロパティの中の補間：ɵɵinterpolate](02-inx-value-interpolation.md) →
