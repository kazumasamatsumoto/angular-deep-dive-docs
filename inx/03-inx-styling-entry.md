[目次](../README.md) › [テンプレートの命令の読み残し：補間・スタイル・制御フロー・要素の命令を行で埋める](README.md) › 第 3 回 / 全 12 回

# スタイルとクラスの命令：ɵɵstyleProp・ɵɵclassProp・ɵɵstyleMap の入口

> instructions/styling.ts の前半：ɵɵstyleProp・ɵɵclassProp・ɵɵstyleMap・ɵɵclassMap が 1 つの束縛に使う LView と TData の 4 つの箱、最初の更新での登録（stylingFirstUpdatePass）、ホストの束縛が後に走って弱い側に入る順、@Input('class') に \[class\] が奪われる道、命令の頭のコメントに残る stylingApply と falsy の説明。

angular/angular · 読了 約 13 分 · 発展 · [サイトで読む（デモが動きます）](https://angular-deep-dive-cyan.vercel.app/chapter/inx-styling-entry)

---

この章で分かること：`[style.width.px]`・`[class.active]`・`[style]`・`[class]` の 4 つの命令が、初めての更新で優先順位のリストに自分を登録し、2 回目からは「前の値と同じか」だけを見る流れを、LView と TData の箱の中身の記録で確かめます。ホストの束縛がテンプレートより後に走るのに負ける理由、`@Input('class')` を持つディレクティブが `[class]` を奪う道、命令の頭のコメントに残った 2019 年の名前も読みます。

読む対象は packages/core/src/render3/instructions/styling.ts の前半と、styling/style\_binding\_list.ts の先頭のコメントです。`checkStylingProperty` の 1 行ずつは [domr-styling-apply](../domr/11-domr-styling-apply.md)、`checkStylingMap` と KeyValueArray は [domr-styling-maps](../domr/12-domr-styling-maps.md)、リストへの差し込み方は [domr-style-binding-list](../domr/10-domr-style-binding-list.md) で読んだので、この章は記録で「どの箱に何が入るか」を見ることに使います。

1. [1. {{ }} の命令](01-inx-interpolation.md)
2. [2. 属性やプロパティの中の補間](02-inx-value-interpolation.md)
3. **3. スタイルとクラスの命令の入口**（この章）
4. [4. スタイルの束縛の残り](04-inx-styling-maps.md)
5. [5. @if と @switch の命令](05-inx-conditional.md)
6. [6. @for の命令](06-inx-repeater.md)
7. [7. 要素・ng-container・ng-template](07-inx-element-container-template.md)
8. [8. 要素とプロパティの検査](08-inx-element-validation.md)
9. [9. shared.ts と描画の入口](09-inx-shared-render.md)
10. [10. control の命令](10-inx-control.md)
11. [11. リスナーと小さな命令](11-inx-listener-misc.md)
12. [12. spec と issue](12-inx-tests-issues.md)

## 1. 4 つの入口：コメントに残る 2019 年の命令

📄 `angular/packages/core/src/render3/instructions/styling.ts` L64–82 （▶ の行: 67–70, 72, 75–76, 78–79）

```ts
64 │ /**
65 │  * Update a style binding on an element with the provided value.
66 │  *
67 ▶  * If the style value is falsy then it will be removed from the element
68 ▶  * (or assigned a different value depending if there are any styles placed
69 ▶  * on the element with `styleMap` or any static styles that are
70 ▶  * present from when the element was created with `styling`).
71 │  *
72 ▶  * Note that the styling element is updated as part of `stylingApply`.
73 │  *
74 │  * @param prop A valid CSS property.
75 ▶  * @param value New value to write (`null` or an empty string to remove).
76 ▶  * @param suffix Optional suffix. Used with scalar values to add unit such as `px`.
77 │  *
78 ▶  * Note that this will apply the provided style value to the host element if this function is called
79 ▶  * within a host binding function.
80 │  *
81 │  * @codeGenApi
82 │  */
```

📄 `angular/packages/core/src/render3/instructions/styling.ts` L111–130 （▶ の行: 115, 120, 123–124）

```ts
111 │ 
112 │ /**
113 │  * Update style bindings using an object literal on an element.
114 │  *
115 ▶  * This instruction is meant to apply styling via the `[style]="exp"` template bindings.
116 │  * When styles are applied to the element they will then be updated with respect to
117 │  * any styles/classes set via `styleProp`. If any styles are set to falsy
118 │  * then they will be removed from the element.
119 │  *
120 ▶  * Note that the styling instruction will not be applied until `stylingApply` is called.
121 │  *
122 │  * @param styles A key/value style map of the styles that will be applied to the given element.
123 ▶  *        Any missing styles (that have already been applied to the element beforehand) will be
124 ▶  *        removed (unset) from the element's styling.
125 │  *
126 │  * Note that this will apply the provided styleMap value to the host element if this function
127 │  * is called within a host binding.
128 │  *
129 │  * @codeGenApi
130 │  */
```

📄 `angular/packages/core/src/render3/instructions/styling.ts` L151–169 （▶ の行: 155, 160–161, 165–166）

```ts
151 │ 
152 │ /**
153 │  * Update class bindings using an object literal or class-string on an element.
154 │  *
155 ▶  * This instruction is meant to apply styling via the `[class]="exp"` template bindings.
156 │  * When classes are applied to the element they will then be updated with
157 │  * respect to any styles/classes set via `classProp`. If any
158 │  * classes are set to falsy then they will be removed from the element.
159 │  *
160 ▶  * Note that the styling instruction will not be applied until `stylingApply` is called.
161 ▶  * Note that this will the provided classMap value to the host element if this function is called
162 │  * within a host binding.
163 │  *
164 │  * @param classes A key/value map or string of CSS classes that will be added to the
165 ▶  *        given element. Any missing classes (that have already been applied to the element
166 ▶  *        beforehand) will be removed (unset) from the element's list of CSS classes.
167 │  *
168 │  * @codeGenApi
169 │  */
```

1. **72 行目・120 行目・160 行目：stylingApply はもう無い**

   3 つのコメントは「値は `stylingApply` が呼ばれるまで書かれない」と言います。`ɵɵclassProp` のコメント（styling.ts:96〜97）も「作成ブロックの `styling` で枠を取っておくこと」と書きます。どちらの命令も 2019-09-09 の 4f414730480（「Removes the styling() and stylingApply() instructions」）で消え、それ以来、値は各命令の中で `applyStyling` まで進んで書かれます（デモの `applyStyling` は命令の呼び出しの中にある）。コメントは 2019-05-28 の 9c954ebc62a のまま残っています。161 行目は「this will the provided」と動詞も抜けています。
2. **67〜70 行目・75 行目：「falsy なら消す」は不正確**

   いまの実装で「値なし」として下の値に譲るのは `undefined` だけで、`null` と `false` は下の値があっても消します（`isStylingValuePresent`、[domr-styling-apply](../domr/11-domr-styling-apply.md) の 4 節）。数の `0` は falsy でも消さずに `"0px"` と書きます（デモの「4 つと静的な値を 1 つの要素に」の「0 に」）。デモの「テンプレートとホストの束縛」で undefined にするとホストの 50px に戻ります。
3. **戻り値：つなげられるのは prop の 2 つだけ**

   `ɵɵstyleProp`・`ɵɵclassProp` は自分を返し（styling.ts:89・109）、`ɵɵstyleMap`・`ɵɵclassMap` は `void` です（:133・:179）。コンパイラのつなげる段の表（chaining.ts:17・29）にも prop の 2 つだけがあり、デモの「つなげて呼ぶ形」は `ɵɵstyleProp("width", …)("height", …)` と `ɵɵclassProp("a", …)("b", …)` になります。マップは 1 要素に 1 つしか無いので、つなげる必要がありません。

## 2. 1 つの束縛に 4 つの箱

どの命令も `incrementBindingIndex(2)` で LView の箱を 2 つ取り（styling.ts:217・286）、同じ番号の TData の 2 マスも使います。デモの記録は、命令を呼び終えた直後の 4 つの中身を `└` の行に出しています。

| 箱 | \[style.width.px\] | \[style\] | \[class\]（入力に奪われたとき） |
| --- | --- | --- | --- |
| `lView[i]`（生の値） | `10` | `{color: "red", width: "10px"}` | `"a"` |
| `lView[i + 1]`（直した値） | `"10px"` | `["color", "red", "width", "10px"]` | `NO_CHANGE` のまま |
| `tData[i]`（名前） | `"width"` | `null`（マップ） | `["", false, "static", true]` |
| `tData[i + 1]`（つながり） | prev / next の番号と重複の印 | 同じ | 同じ |

比べるのはいつも `lView[i]` の生の値で、2 回目の検査で同じ値なら `bindingUpdated` が false を返し、残りの 3 つには触りません（記録の「値を変えずにもう一度検査」）。`lView[i + 1]` は、ほかの束縛が優先順位を調べに来たときに読む「直した値」です。prop では単位を付けた文字列（`normalizeSuffix`）、マップでは名前の順に並べた KeyValueArray です。

📄 `angular/packages/core/src/render3/instructions/styling.ts` L1016–1023 （▶ の行: 1018, 1020）

```ts
1016 │ 
1017 │ /**
1018 ▶  * Normalizes and/or adds a suffix to the value.
1019 │  *
1020 ▶  * If value is `null`/`undefined` no suffix is added
1021 │  * @param value
1022 │  * @param suffix
1023 │  */
```

📄 `angular/packages/core/src/render3/instructions/styling.ts` L258–278 （▶ の行: 259–265, 267）

```ts
258 │ 
259 ▶ function stringifyInvalidStylePropValue(value: unknown): string {
260 ▶   try {
261 ▶     return stringify(value);
262 ▶   } catch {
263 ▶     // Invalid values may have throwing accessors or conversion methods. A development diagnostic
264 ▶     // must not interrupt the binding update when the value cannot be represented in the warning.
265 ▶     return '[unstringifiable value]';
266 │   }
267 ▶ }
268 │ 
269 │ /**
270 │  * Common code between `ɵɵclassMap` and `ɵɵstyleMap`.
271 │  *
272 │  * @param keyValueArraySet (See `keyValueArraySet` in "util/array_utils") Gets passed in as a
273 │  *        function so that `style` can be processed. This is done for tree shaking purposes.
274 │  * @param stringParser Parser used to parse `value` if `string`. (Passed in as `style` and `class`
275 │  *        have different parsers.)
276 │  * @param value bound value from application
277 │  * @param isClassBased `true` if `class` change (`false` if `style`)
278 │  */
```

単位は 1020 行目のとおり null・undefined には付けません（本体は [domr-styling-apply](../domr/11-domr-styling-apply.md) の 2 節）。259〜267 行目の `stringifyInvalidStylePropValue` は、2026-07 の e43eb96341b で NG0318 の警告と一緒に入った関数で、警告の文を作るときに値の `toString` が例外を投げても更新を止めないための `try` です（263〜264 行目のコメント）。

## 3. 初めての更新で登録する

📄 `angular/packages/core/src/render3/instructions/styling.ts` L350–359 （▶ の行: 352–353, 356–357）

```ts
350 │ 
351 │ /**
352 ▶  * Collects the necessary information to insert the binding into a linked list of style bindings
353 ▶  * using `insertTStylingBinding`.
354 │  *
355 │  * @param tView `TView` where the binding linked list will be stored.
356 ▶  * @param tStylingKey Property/key of the binding.
357 ▶  * @param bindingIndex Index of binding associated with the `prop`
358 │  * @param isClassBased `true` if `class` change (`false` if `style`)
359 │  */
```

1. **作成ではなく、最初の「更新」で**

   `stylingFirstUpdatePass` は `tView.firstUpdatePass` のときだけ呼ばれます（styling.ts:218〜220）。作成の命令（`ɵɵdomElementStart`）の時点では束縛の番号が分からないので、更新の命令が初めて走るときに自分の番号で登録します。デモの「初回」ではどの命令も `stylingFirstUpdatePass` → `wrapInStaticStylingKey` → `insertTStylingBinding` の順に呼び、2 回目からは呼びません。
2. **tNode の styleBindings / classBindings が伸びる**

   「4 つと静的な値を 1 つの要素に」では、`[style]` の登録で `tNode.styleBindings` が prev 30 / next 30、`[style.width.px]` の登録で prev 30 / next 34 になります。prev がリストの先頭（低い優先順位）、next が末尾（高い優先順位）の番号です。同時に `[style]` の `tData[31]` の next が 0 から 34 に書き換わります（初回の記録と 2 回目の記録を見比べる）。
3. **静的な値は最初のテンプレートの命令が抱える**

   `style="color: blue"` は、最初に登録した `[style]` の名前の箱に `["", null, "color", "blue"]` として入ります（`wrapInStaticStylingKey`、[domr-styling-maps](../domr/12-domr-styling-maps.md) の 7 節）。[第 4 回](04-inx-styling-maps.md)で、ホストの束縛が来たときにこれを取り直す処理を読みます。

📄 `angular/packages/core/src/render3/styling/style_binding_list.ts` L28–50 （▶ の行: 30–33, 46–48）

````ts
28 │ /**
29 │  * NOTE: The word `styling` is used interchangeably as style or class styling.
30 ▶  *
31 ▶  * This file contains code to link styling instructions together so that they can be replayed in
32 ▶  * priority order. The file exists because Ivy styling instruction execution order does not match
33 ▶  * that of the priority order. The purpose of this code is to create a linked list so that the
34 │  * instructions can be traversed in priority order when computing the styles.
35 │  *
36 │  * Assume we are dealing with the following code:
37 │  * ```angular-ts
38 │  * @Component({
39 │  *   template: `
40 │  *     <my-cmp [style]=" {color: '#001'} "
41 │  *             [style.color]=" #002 "
42 │  *             dir-style-color-1
43 │  *             dir-style-color-2> `
44 │  * })
45 │  * class ExampleComponent {
46 ▶  *   static ngComp = ... {
47 ▶  *     ...
48 ▶  *     // Compiler ensures that `ɵɵstyleProp` is after `ɵɵstyleMap`
49 │  *     ɵɵstyleMap({color: '#001'});
50 │  *     ɵɵstyleProp('color', '#002');
````

31〜33 行目のとおり、このリストは「命令の実行の順と優先順位の順が違う」ために作られます。47 行目の「コンパイラは styleProp を styleMap の後ろに置く」は、デモの「4 つと静的な値を 1 つの要素に」で確かめられます。テンプレートに書いた順（`[style.width.px]`・`[class.active]`・`[style]`・`[class]`）に関係なく、出力は `ɵɵstyleMap`・`ɵɵclassMap`・`ɵɵstyleProp`・`ɵɵclassProp` の順です。同じ名前なら、後ろに登録された prop がマップに勝ちます。

## 4. ホストの束縛は後に走って、前に差し込まれる

📄 `angular/packages/core/src/render3/styling/style_binding_list.ts` L96–122 （▶ の行: 96–98, 102–105, 107–108, 110–111, 114, 120）

````ts
 96 ▶  *     // Compiler ensures that `ɵɵstyleProp` is after `ɵɵstyleMap`
 97 ▶  *     ɵɵstyleMap({color: '#003'});
 98 ▶  *     ɵɵstyleProp('color', '#004');
 99 │  *     ...
100 │  *   }
101 │  * }
102 ▶  * ```
103 ▶  *
104 ▶  * The Order of instruction execution is:
105 ▶  *
106 │  * NOTE: the comment binding location is for illustrative purposes only.
107 ▶  *
108 ▶  * ```ts
109 │  * // Template: (ExampleComponent)
110 ▶  *     ɵɵstyleMap({color: '#001'});   // Binding index: 10
111 ▶  *     ɵɵstyleProp('color', '#002');  // Binding index: 12
112 │  * // MyComponent
113 │  *     ɵɵstyleMap({color: '#003'});   // Binding index: 20
114 ▶  *     ɵɵstyleProp('color', '#004');  // Binding index: 22
115 │  * // Style1Directive
116 │  *     ɵɵstyleMap({color: '#005'});   // Binding index: 24
117 │  *     ɵɵstyleProp('color', '#006');  // Binding index: 26
118 │  * // Style2Directive
119 │  *     ɵɵstyleMap({color: '#007'});   // Binding index: 28
120 ▶  *     ɵɵstyleProp('color', '#008');  // Binding index: 30
121 │  * ```
122 │  *
````

コメントの例のとおり、テンプレートの束縛（番号 10・12）が先に走り、コンポーネントとディレクティブのホストの束縛（20 以降）が後に走ります。ホストの束縛は `refreshView` がテンプレート関数の後で実行し（[cd-refresh-view](../cd/03-cd-refresh-view.md)）、番号は `tView.expandoStartIndex` より後ろです（`isInHostBindings`、styling.ts:346〜349）。デモの「テンプレートとホストの束縛」を順に見ます。

1. **初回：テンプレートの 29 番が先に 10px を書く**

   テンプレートの `[style.width.px]` が番号 29 で登録され、`applyStyling` で `width: 10px` を書きます。名前の箱には子の `host: {style: 'width: 1px'}` の静的な値も入ります（`["", "width", "width", "1px"]`）。
2. **ホストの 41 番は isHost=true で先頭に入る**

   `insertTStylingBinding(..., 41, isHost=true, ...)` の後、41 番の `tData[42]` は prev 0 / next 29 で「後ろに重複」の印付きです。リストは 41 → 29 の順、つまりホストが低い優先順位です。
3. **ホストの 50px は書かれない**

   41 番の `updateStyling` は、後ろに重複があるので `findStylingValue(…, tNode, …, 29)` で上を探し、テンプレートの `"10px"` を見つけて何もしません。DOM は 10px のままです。
4. **テンプレートを undefined にすると 50px に戻る**

   29 番は「前に重複」の印があるので `findStylingValue(…, null, …, 29)` で下を探し、ホストの `"50px"` を書きます。null にした場合は下を探さずに消します（1 節の 2 つ目）。

## 5. @Input('class') に奪われる \[class\]

📄 `angular/packages/core/src/render3/instructions/styling.ts` L1040–1052 （▶ の行: 1044–1045, 1050–1051）

```ts
1040 │ 
1041 │ /**
1042 │  * Tests if the `TNode` has input shadow.
1043 │  *
1044 ▶  * An input shadow is when a directive steals (shadows) the input by using `@Input('style')` or
1045 ▶  * `@Input('class')` as input.
1046 │  *
1047 │  * @param tNode `TNode` which we would like to see if it has shadow.
1048 │  * @param isClassBased `true` if `class` (`false` if `style`)
1049 │  */
1050 ▶ export function hasStylingInputShadow(tNode: TNode, isClassBased: boolean) {
1051 ▶   return (tNode.flags & (isClassBased ? TNodeFlags.hasClassInput : TNodeFlags.hasStyleInput)) !== 0;
1052 │ }
```

📄 `angular/packages/core/src/render3/instructions/styling.ts` L296–305 （▶ の行: 296–299, 301, 303, 305）

```ts
296 ▶       if (ngDevMode) {
297 ▶         // verify that if we are shadowing then `TData` is appropriately marked so that we skip
298 ▶         // processing this binding in styling resolution.
299 ▶         const tStylingKey = tView.data[bindingIndex];
300 │         assertEqual(
301 ▶           Array.isArray(tStylingKey) ? tStylingKey[1] : tStylingKey,
302 │           false,
303 ▶           "Styling linked list shadow input should be marked as 'false'",
304 │         );
305 ▶       }
```

要素のディレクティブが `class` または `style` という名前の入力を持つと、ディレクティブを集めるときに `tNode.flags` に `hasClassInput`・`hasStyleInput` が立ちます（view/directives.ts の `setShadowStylingInputFlags`、[hdi-host-providers-bindings](../hdi/05-hdi-host-providers-bindings.md)）。1050〜1051 行目はその印を読むだけです。印があると、テンプレートの `[class]` は DOM に書かずに入力へ回ります。デモの「\[class\] を奪う input」の記録の順は次のとおりです。

- `setDirectiveInputsWhichShadowsStyling(…, "static", true)` — 作成の終わり — *静的な class="static" を先に入力へ（element.ts の要素の終わりの処理、[第 7 回](07-inx-element-container-template.md)）*
- `ɵɵclassMap("a")` — 更新
  - `wrapInStaticStylingKey(…, false, true) → ["", false, "static", true]` — 初回 — *名前を false にして、リストの中では何もしない束縛にする（styling.ts:377〜383）*
  - `setDirectiveInputsWhichShadowsStyling(…, "static a", true)` — *静的な部分を前に付けて入力へ（styling.ts:313〜324）*

296〜305 行目の開発モードの確かめは、この「名前を false にした」ことを読み返しています。DOM の `class` は `"static"` のまま変わらず、`lView[i + 1]` も `NO_CHANGE` のままです。DOM に何を書くかは入力を受けたディレクティブ（`NgClass` など）の仕事になります。

## 6. デモ：初回と 2 回目に何が起きるか

> **🧪 記録：@angular/core 22.2.7 の dev ビルドで、スタイルの命令と下請けを包み、箱の中身を書き出す**
>
> 手元の記録のスクリプト rec-ch3.mjs は、8 つのコンポーネントを dev ビルドし、4 つの命令・`checkStyling…`・`stylingFirstUpdatePass`・`insertTStylingBinding`・`updateStyling…`・`findStylingValue`・`applyStyling` を包みました。`checkStyling…` を呼び終えた直後に、その束縛の `lView[i]`・`lView[i + 1]`・`tData[i]`・`tData[i + 1]` を読み、`tData[i + 1]` は prev / next の番号と 2 つの重複の印に分けて表示しています（└ の行）。
>
> ▶ [このデモはサイトで動かせます](https://angular-deep-dive-cyan.vercel.app/chapter/inx-styling-entry)

- どの種類でも、「値を変えずにもう一度検査」は `bindingUpdated` の 1 回だけで終わります。登録（`insertTStylingBinding`）は初回の 1 回だけです。
- 「\[class\]」で `"a b"` → `["b", "c"]` にすると、`updateStylingMap` は名前の順に 1 回なめて、消える `a` と増える `c` の 2 回だけ `applyStyling` を呼びます。`b` には触りません。
- 「テンプレートとホストの束縛」で、初回の 29 番の名前の箱は `["", "width", "width", "1px"]` でしたが、2 回目には `"width"` だけになっています。ホストの束縛が登録されたときに静的な値を取り上げたためで、[第 4 回](04-inx-styling-maps.md)の `setTemplateHeadTStylingKey` です。

📄 `記録のスクリプト rec-ch3.mjs`

```js
// 第 3 回の記録：スタイルとクラスの 4 つの命令が、初回に何を登録し、2 回目以降に何を書くか
import {build, patch, run, templateOf} from './lib.mjs';
import {traceText, splitPasses, writeData} from './emit.mjs';

const names = [
  'ɵɵstyleProp', 'ɵɵclassProp', 'ɵɵstyleMap', 'ɵɵclassMap', 'checkStylingProperty', 'checkStylingMap',
  'stylingFirstUpdatePass', 'wrapInStaticStylingKey', 'insertTStylingBinding', 'bindingUpdated',
  'updateStyling', 'updateStylingMap', 'findStylingValue', 'applyStyling', 'setDirectiveInputsWhichShadowsStyling',
  'getLView', 'getTView', 'incrementBindingIndex', 'detectChangesInternal', 'checkNoChangesInternal',
];
const js0 = build();
const js = patch(js0, names);
const COMPS = [
  ['Ch3Width', '[style.width.px]', [['20', 20], ['undefined', undefined], ['null', null]]],
  ['Ch3Active', '[class.active]', [['false', false], ['undefined', undefined], ['true', true]]],
  ['Ch3StyleMap', '[style]', [["{color: 'red'}", {color: 'red'}], ["'color: green'", 'color: green'], ['null', null]]],
  ['Ch3ClassMap', '[class]', [["['b', 'c']", ['b', 'c']], ['{c: true, d: false}', {c: true, d: false}], ['null', null]]],
  ['Ch3All', '4 つと静的な値を 1 つの要素に', [['20', 20], ['0', 0]]],
  ['Ch3Host', 'テンプレートとホストの束縛', [['テンプレートを undefined', undefined], ['テンプレートを 30', 30], ['ホストを 60', 'host:60']]],
  ['Ch3Shadow', '[class] を奪う input', [["'b'", 'b'], ['null', null]]],
  ['Ch3Chain', 'つなげて呼ぶ形', []],
];
const out = await run(js, async (page) => {
  await page.evaluate(() => {
    const dec = (r) => typeof r === 'number'
      ? `prev ${(r >> 17) & 0x7fff} / next ${(r & 0x1fffc) >> 2}${r & 2 ? ' / 前に重複' : ''}${r & 1 ? ' / 後ろに重複' : ''}`
      : __fmt(r);
    globalThis.__dec = dec;
    globalThis.__last = {};
    globalThis.__silent = new Set(['getLView', 'getTView', 'incrementBindingIndex']);
    globalThis.__post = {
      getLView: (a, r) => { __last.lView = r; },
      getTView: (a, r) => { __last.tView = r; },
      incrementBindingIndex: (a, r) => { if (a[0] === 2) __last.bi = r; },
    };
    const snap = () => {
      const {lView, tView, bi} = __last;
      return [`lView[${bi}] = ${__fmt(lView[bi])}（生の値） / lView[${bi + 1}] = ${__fmt(lView[bi + 1])}（直した値）`,
        `tData[${bi}] = ${__fmt(tView.data[bi])}（名前） / tData[${bi + 1}] = ${dec(tView.data[bi + 1])}`];
    };
    __post.checkStylingProperty = __post.checkStylingMap = snap;
    __post.insertTStylingBinding = (a) => `tNode.${a[5] ? 'classBindings' : 'styleBindings'} = ${dec(a[1][a[5] ? 'classBindings' : 'styleBindings'])}`;
    Object.assign(__fmtArgs, {
      bindingUpdated: (a) => ['lView', String(a[1]), 'old=' + __fmt(a[0][a[1]]), 'new=' + __fmt(a[2])],
      checkStylingProperty: (a) => [__fmt(a[0]), __fmt(a[1]), __fmt(a[2]), String(a[3])],
      checkStylingMap: (a) => ['ƒ ' + a[0].name, 'ƒ ' + a[1].name, __fmt(a[2]), String(a[3])],
      stylingFirstUpdatePass: (a) => ['tView', __fmt(a[1]), String(a[2]), String(a[3])],
      wrapInStaticStylingKey: (a) => ['tData', 'tNode', __fmt(a[2]), String(a[3])],
      insertTStylingBinding: (a) => ['tData', 'tNode', __fmt(a[2]), String(a[3]), 'isHost=' + a[4], String(a[5])],
      updateStyling: (a) => ['tView', 'tNode', 'lView', 'renderer', __fmt(a[4]), __fmt(a[5]), String(a[6]), String(a[7])],
      updateStylingMap: (a) => ['tView', 'tNode', 'lView', 'renderer', __fmt(a[4]), __fmt(a[5]), String(a[6]), String(a[7])],
      findStylingValue: (a) => ['tData', a[1] ? 'tNode' : 'null', 'lView', __fmt(a[3]), String(a[4]), String(a[5])],
      applyStyling: (a) => ['renderer', String(a[1]), __fmt(a[2]), __fmt(a[3]), __fmt(a[4])],
      setDirectiveInputsWhichShadowsStyling: (a) => ['tView', 'tNode', 'lView', __fmt(a[3]), String(a[4])],
      detectChangesInternal: () => ['lView'],
      checkNoChangesInternal: () => ['lView'],
    });
  });
  const res = [];
  for (const [comp, label, vals] of COMPS) {
    const steps = await page.evaluate((comp, vals) => {
      const d = window.__demo;
      const steps = [];
      let m;
      const html = () => m.host.innerHTML.replace(/ _ng\w+-\w+-c\d+=""/g, '').replace(/<!--[^>]*-->/g, '');
      const take = (label, f) => {
        __log.length = 0; __on = true;
        try { f(); } finally { __on = false; }
        steps.push({label, calls: __log.slice(), dom: html()});
      };
      take('初回（初めての更新で登録）', () => { m = d.mount(comp); d.appRef.tick(); });
      const inst = m.ref.instance;
      if (comp === 'Ch3Chain') { m.ref.destroy(); return steps; }
      take('値を変えずにもう一度検査', () => { m.ref.changeDetectorRef.detectChanges(); });
      for (const [l, v] of vals) {
        take(`${l} に`, () => {
          if (typeof v === 'string' && v.startsWith('host:')) {
            const child = ng.getComponent(m.host.querySelector('ch3-hosted'));
            child.hw.set(+v.slice(5));
          } else inst.v.set(v === '@@undefined' ? undefined : v);
          d.appRef.tick();
        });
      }
      m.ref.destroy();
      return steps;
    }, comp, vals.map(([l, v]) => [l, v === undefined ? '@@undefined' : v]));
    res.push({comp, label, template: templateOf(js0, comp), steps});
  }
  // ホストの束縛の関数も載せる
  return {res};
});
const hostFn = js0.match(/hostBindings: function Ch3Hosted_HostBindings\(rf, ctx\) \{[\s\S]*?\n {2}\}/);
for (const r of out.res) {
  console.log('==', r.comp, r.label);
  console.log(r.template);
  for (const s of r.steps) {
    console.log('--', s.label, '| DOM:', s.dom);
    const {first} = splitPasses(s.calls);
    console.log(traceText(first).replace(/^/gm, '  '));
  }
}
const unesc = (s) => s.replace(/\\u0275/g, 'ɵ');
const SCENES = [];
for (const r of out.res) {
  r.steps.forEach((s, i) => {
    const {first, check} = splitPasses(s.calls);
    const writes = first.filter((c) => ['applyStyling', 'setDirectiveInputsWhichShadowsStyling'].includes(c.fn));
    const blocks = [];
    if (i === 0) {
      let t = r.template;
      if (r.comp === 'Ch3Host' && hostFn) t += '\n\n// 子の Ch3Hosted の host の束縛（hostBindings）\n' + unesc(hostFn[0].replace(/^hostBindings: /, ''));
      blocks.push({title: 'コンパイラが書いた関数（dev ビルドの main.js から）', text: t});
    }
    blocks.push({title: '1 回目の検査で呼ばれた命令と下請け（└ は呼び終えた後の箱の中身）', text: traceText(first) || '（呼ばれない）'});
    if (check.length) blocks.push({title: '開発モードの 2 回目の検査（checkNoChanges）', text: traceText(check)});
    SCENES.push({
      group: r.label,
      key: r.comp + '-' + i,
      label: s.label,
      metrics: [
        {label: '登録（insertTStylingBinding）', value: `${first.filter((c) => c.fn === 'insertTStylingBinding').length} 回`},
        {label: 'DOM への書き込み（applyStyling）', value: `${first.filter((c) => c.fn === 'applyStyling').length} 回`},
        {label: '入力へ（shadow）', value: `${first.filter((c) => c.fn === 'setDirectiveInputsWhichShadowsStyling').length} 回`},
        {label: '書いた後の要素', value: s.dom},
      ],
      blocks,
    });
  });
}
writeData('inx-styling-entry', '第 3 回の記録（手元の記録のスクリプト rec-ch3.mjs を @angular/core 22.2.7 の dev ビルドと headless Chrome で走らせた出力）', {SCENES}, {RECORD_SCRIPT: './rec-ch3.mjs'});

```

## テストと直し方

- 命令の単体は packages/core/test/render3/instructions/styling\_spec.ts の `describe('styling')`（:45）で、`it('should set style based on priority')`（:85）と `it('should set class based on priority')`（:110）が優先順位を、`describe('static')`（:226）が静的な値の抱え方を固めます。
- ホストの束縛との順は acceptance/styling\_spec.ts の `it('should prioritize host bindings for templates first, then directives and finally components')`（:3492）、入力に奪われる道は `it('should bind [class] as input to directive')`（:433）と `it('should not write to the native element if a directive shadows the class input')`（:992）です。

📄 `ターミナル（8576f161ae4 の作業木で実行）`

```
git -C ../angular-fix worktree add <作業木> 8576f161ae4
cd <作業木> && pnpm install --frozen-lockfile --offline
pnpm bazel test //packages/core/test/render3:render3 \
  --nocache_test_results --test_output=all \
  "--test_arg=--filter=^(styling|TNode styling linked list) "
pnpm bazel test //packages/core/test/acceptance:acceptance \
  --nocache_test_results --test_output=all "--test_arg=--filter=^styling "
```

📄 `出力（抜粋）`

```
//packages/core/test/render3:render3
Ran 37 of 574 specs
37 specs, 0 failures
//packages/core/test/acceptance:acceptance
Ran 117 of 2693 specs
117 specs, 0 failures
（2026-12-05 に実行。どちらも PASSED）
```

1. **コメントを直すなら**

   styling.ts の 67〜72 行目・75 行目・96〜97 行目・120 行目・160〜161 行目です。「stylingApply が呼ばれるまで書かれない」を「この命令の中で書く」に、「falsy なら消す」を「undefined なら下の値に戻し、null・false・空の文字なら消す」に直します。動きは変わらないので spec は要りません。
2. **NO\_CHANGE の確かめを 1 つにするなら**

   styling.ts:221 と :291 の `value !== NO_CHANGE &&` は、2025-05 の 1650a8572a3 で `bindingUpdated` 自身が NO\_CHANGE を false にするようになった後は重なっています（[第 2 回](02-inx-value-interpolation.md)）。ただし外すと `bindingUpdated` を 1 回余分に呼ぶことになるので、今の形のほうが速い、という読み方もできます。

## 聞かれそうな質問

**Q. \[style.width.px\] の束縛は、初回と 2 回目で何が違いますか。**

初回だけ `stylingFirstUpdatePass` が TData にリストを作ります（styling.ts:218〜220、352〜357 行目のコメント）。2 回目からは `bindingUpdated` で生の値を比べ、同じなら何もしません。

**Q. テンプレートとホストで同じ style を束縛すると、どちらが勝ちますか。**

テンプレートです。ホストの束縛は後に走りますが、リストの先頭（低い優先順位）に入ります（style\_binding\_list.ts:96〜122 の順と、デモの tData\[42\] の next 29）。テンプレートが undefined のときだけホストの値が書かれます。

**Q. ɵɵstyleMap をつなげて呼ばないのはなぜですか。**

戻り値が void だからです（styling.ts:133）。コンパイラのつなげる段の表にも styleProp と classProp しかありません。

**Q. ディレクティブが @Input() class を持つと、\[class\] はどうなりますか。**

DOM には書かれず、静的な class と連結した文字列がその入力に渡ります（styling.ts:295・1050〜1051、デモの "static a"）。

**Q. コメントにある stylingApply はどこにありますか。**

ありません。2019-09 の 4f414730480 で消えた命令で、コメント（styling.ts:72・120・160）だけが残っています。

## 読み終えて

- 4 つの命令は 1 つの束縛に LView の 2 マス（生の値・直した値）と TData の 2 マス（名前・つながり）を使う。
- リストへの登録は最初の更新で 1 回だけ。2 回目からは生の値の比較だけ。
- ホストの束縛は後に走るが、リストの先頭（弱い側）に入る。テンプレートが undefined のときだけ表に出る。
- class・style という名前の入力があると、\[class\]・\[style\] は DOM ではなく入力に回る。
- 命令の頭のコメントは 2019 年の stylingApply の時代のままで、falsy の説明も今の実装と合わない。

---

← 前: [属性やプロパティの中の補間：ɵɵinterpolate](02-inx-value-interpolation.md)  
次: [スタイルの束縛の残り：静的な値・ホストの束縛・residual](04-inx-styling-maps.md) →
