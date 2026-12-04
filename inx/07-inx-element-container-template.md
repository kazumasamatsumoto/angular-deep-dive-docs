[目次](../README.md) › [テンプレートの命令の読み残し：補間・スタイル・制御フロー・要素の命令を行で埋める](README.md) › 第 7 回 / 全 12 回

# 要素・ng-container・ng-template の命令の読み残し

> instructions/element.ts・element\_container.ts・template.ts・text.ts の未引用の部分：ɵɵelementContainerStart と End、照合を省く ɵɵdomElementContainerStart と ɵɵdomTemplate（コンパイラが DomOnly を選ぶ条件）、ɵɵtemplate と ɵɵdomTemplate の 2 つの宣言、ローカル参照の置き方、ɵɵelementEnd のクラスとスタイルの入力、コメントのノードの作り方、DOM だけの入れ子の ng-container で閉じる命令の連鎖が通常の命令になる食い違い。

angular/angular · 読了 約 12 分 · 発展 · [サイトで読む（デモが動きます）](https://angular-deep-dive-cyan.vercel.app/chapter/inx-element-container-template)

---

この章で分かること：`<ng-container>` を作る `ɵɵelementContainerStart` と、ディレクティブを持てない版の `ɵɵdomElementContainerStart`、`<ng-template>` を作る `ɵɵtemplate` と `ɵɵdomTemplate` が、どの関数でコメントのノードと LContainer を作り、どこで「ディレクティブがあるか」の道を分けるかを行で読みます。最後に、DOM だけの `<ng-container>` を入れ子にすると、閉じる命令の 2 回目に別の命令が動くことを記録で確かめます。

読む対象は packages/core/src/render3/instructions の element\_container.ts・element.ts の後半・template.ts・text.ts と、shared.ts の `saveResolvedLocalsInData` です。要素を作って挿す本体（`elementLikeStartShared` と `appendChild`）は[作成モードの命令の章](../ivy/09-ivy-create-instructions.md)、初回パスの照合（`directiveHostFirstCreatePass` と `domOnlyFirstCreatePass`）は[初回の作成パスの章](../ivy/08-ivy-first-create-pass.md)、`ɵɵtemplate` が碇を置いて LContainer を作る流れは[LContainer の章](../ivy/11-ivy-lcontainer.md)、ハイドレーションで既存の DOM を拾う道は[ハイドレーションの章](../platform/10-hydration-claim.md)で読みました。ここではその残りを埋めます。

1. [1. {{ }} の命令](01-inx-interpolation.md)
2. [2. 属性やプロパティの中の補間](02-inx-value-interpolation.md)
3. [3. スタイルとクラスの命令の入口](03-inx-styling-entry.md)
4. [4. スタイルの束縛の残り](04-inx-styling-maps.md)
5. [5. @if と @switch の命令](05-inx-conditional.md)
6. [6. @for の命令](06-inx-repeater.md)
7. **7. 要素・ng-container・ng-template**（この章）
8. [8. 要素とプロパティの検査](08-inx-element-validation.md)
9. [9. shared.ts と描画の入口](09-inx-shared-render.md)
10. [10. control の命令](10-inx-control.md)
11. [11. リスナーと小さな命令](11-inx-listener-misc.md)
12. [12. spec と issue](12-inx-tests-issues.md)

## 1. ng-container の命令：コメントを 1 つ作る

📄 `angular/packages/core/src/render3/instructions/element_container.ts` L45–59 （▶ の行: 46, 54–56）

```ts
45 │ /**
46 ▶  * Creates a logical container for other nodes (<ng-container>) backed by a comment node in the DOM.
47 │  * The instruction must later be followed by `elementContainerEnd()` call.
48 │  *
49 │  * @param index Index of the element in the LView array
50 │  * @param attrsIndex Index of the container attributes in the `consts` array.
51 │  * @param localRefsIndex Index of the container's local references in the `consts` array.
52 │  * @returns This function returns itself so that it may be chained.
53 │  *
54 ▶  * Even if this instruction accepts a set of attributes no actual attribute values are propagated to
55 ▶  * the DOM (as a comment node can't have attributes). Attributes are here only for directive
56 ▶  * matching purposes and setting initial inputs of directives.
57 │  *
58 │  * @codeGenApi
59 │  */
```

46 行目のとおり、`<ng-container>` は「DOM ではコメントのノードで表す論理的な入れ物」です。54〜56 行目、属性を受け取っても DOM には書きません（コメントは属性を持てない）。属性はディレクティブの照合と、ディレクティブの初期の入力のためだけにあります。

📄 `angular/packages/core/src/render3/instructions/element_container.ts` L60–96 （▶ の行: 70–71, 74–75, 81, 83, 85, 87–88, 91–92）

```ts
60 │ export function ɵɵelementContainerStart(
61 │   index: number,
62 │   attrsIndex?: number | null,
63 │   localRefsIndex?: number,
64 │ ): typeof ɵɵelementContainerStart {
65 │   const lView = getLView();
66 │   ngDevMode && assertTNodeCreationIndex(lView, index);
67 │ 
68 │   const tView = lView[TVIEW];
69 │   const adjustedIndex = index + HEADER_OFFSET;
70 ▶   const tNode = tView.firstCreatePass
71 ▶     ? directiveHostFirstCreatePass(
72 │         adjustedIndex,
73 │         lView,
74 ▶         TNodeType.ElementContainer,
75 ▶         'ng-container',
76 │         findDirectiveDefMatches,
77 │         getBindingsEnabled(),
78 │         attrsIndex,
79 │         localRefsIndex,
80 │       )
81 ▶     : (tView.data[adjustedIndex] as TElementContainerNode);
82 │ 
83 ▶   elementLikeStartShared(tNode, lView, index, 'ng-container', _locateOrCreateElementContainerNode);
84 │ 
85 ▶   if (isDirectiveHost(tNode)) {
86 │     const tView = lView[TVIEW];
87 ▶     createDirectivesInstances(tView, lView, tNode);
88 ▶     executeContentQueries(tView, tNode, lView);
89 │   }
90 │ 
91 ▶   if (localRefsIndex != null) {
92 ▶     saveResolvedLocalsInData(lView, tNode);
93 │   }
94 │ 
95 │   return ɵɵelementContainerStart;
96 │ }
```

1. **70〜81 行目：TNode を決める**

   初回パスなら `directiveHostFirstCreatePass` に種類 `TNodeType.ElementContainer` と名前 `'ng-container'` を渡し、TNode を作ってディレクティブを照合します。2 回目以降は `tView.data` から読むだけです。形は `ɵɵelementStart`（element.ts:102〜113）と同じです。
2. **83 行目：ノードを作って挿す**

   共通の `elementLikeStartShared` に、作り方の関数 `_locateOrCreateElementContainerNode` を渡します（次の引用）。要素の命令と違い、`validateElementIsKnown`（[次章](08-inx-element-validation.md)）も tracing の包み（element.ts:116〜127）もありません。
3. **85〜93 行目：ディレクティブとローカル参照**

   ディレクティブが付いていれば作り、コンテンツの query を走らせ、`#ref` があれば LView に置きます（6 節）。

📄 `angular/packages/core/src/render3/instructions/element_container.ts` L215–230 （▶ の行: 215, 222–223）

```ts
215 ▶ let _locateOrCreateElementContainerNode: typeof locateOrCreateElementContainerNode = (
216 │   tView: TView,
217 │   lView: LView,
218 │   tNode: TNode,
219 │   commentText: string,
220 │   index: number,
221 │ ) => {
222 ▶   lastNodeWasCreated(true);
223 ▶   return createCommentNode(lView[RENDERER], ngDevMode ? commentText : '');
224 │ };
225 │ 
226 │ /**
227 │  * Enables hydration code path (to lookup existing elements in DOM)
228 │  * in addition to the regular creation mode of comment nodes that
229 │  * represent <ng-container>'s anchor.
230 │  */
```

📄 `angular/packages/core/src/render3/instructions/shared.ts` L576–588 （▶ の行: 577, 582–588）

```ts
576 │ /** Shared code between instructions that indicate the start of an element. */
577 ▶ export function elementLikeStartShared(
578 │   tNode: TElementNode | TElementContainerNode,
579 │   lView: LView,
580 │   index: number,
581 │   name: string,
582 ▶   locateOrCreateNativeNode: (
583 ▶     tView: TView,
584 ▶     lView: LView,
585 ▶     tNode: TNode,
586 ▶     name: string,
587 ▶     index: number,
588 ▶   ) => RNode,
```

215 行目の `_locateOrCreateElementContainerNode` は `let` で、既定はクライアントだけの作り方です。223 行目、コメントの文字は**開発モードのときだけ**`'ng-container'` で、本番では空（`<!---->`）になります。ハイドレーションを有効にすると、element\_container.ts:271〜273 の `enableLocateOrCreateElementContainerNodeImpl` が既存の DOM を探す版に差し替えます（[ハイドレーションの章](../platform/10-hydration-claim.md)）。受け取る側の `elementLikeStartShared` は 582〜588 行目のとおり「ノードを返す関数」を引数に取るので、要素・コンテナ・テキストで同じ骨組みを使い回せます。

デモの「&lt;ng-container&gt;（ディレクティブなし）」の DOM は `text<!--ng-container-->` で、中身がコメントの**前**に入ります。親が ElementContainer のとき、子は親のコメントの前に挿されるからです（`getInsertInFrontOfRNodeWithNoI18n`、node\_manipulation.ts:609〜618。[作成モードの命令の章](../ivy/09-ivy-create-instructions.md)の 4 節）。

## 2. 閉じる命令と ɵɵelementContainer

📄 `angular/packages/core/src/render3/instructions/element_container.ts` L98–137 （▶ の行: 108, 110–111, 114, 134–135）

```ts
 98 │ /**
 99 │  * Mark the end of the <ng-container>.
100 │  * @returns This function returns itself so that it may be chained.
101 │  *
102 │  * @codeGenApi
103 │  */
104 │ export function ɵɵelementContainerEnd(): typeof ɵɵelementContainerEnd {
105 │   const tView = getTView();
106 │   const initialTNode = getCurrentTNode()!;
107 │   ngDevMode && assertDefined(initialTNode, 'No parent node to close.');
108 ▶   const currentTNode = elementLikeEndShared(initialTNode);
109 │ 
110 ▶   if (tView.firstCreatePass) {
111 ▶     directiveHostEndFirstCreatePass(tView, currentTNode);
112 │   }
113 │ 
114 ▶   ngDevMode && assertTNodeType(currentTNode, TNodeType.ElementContainer);
115 │   return ɵɵelementContainerEnd;
116 │ }
117 │ 
118 │ /**
119 │  * Creates an empty logical container using {@link elementContainerStart}
120 │  * and {@link elementContainerEnd}
121 │  *
122 │  * @param index Index of the element in the LView array
123 │  * @param attrsIndex Index of the container attributes in the `consts` array.
124 │  * @param localRefsIndex Index of the container's local references in the `consts` array.
125 │  * @returns This function returns itself so that it may be chained.
126 │  *
127 │  * @codeGenApi
128 │  */
129 │ export function ɵɵelementContainer(
130 │   index: number,
131 │   attrsIndex?: number | null,
132 │   localRefsIndex?: number,
133 │ ): typeof ɵɵelementContainer {
134 ▶   ɵɵelementContainerStart(index, attrsIndex, localRefsIndex);
135 ▶   ɵɵelementContainerEnd();
136 │   return ɵɵelementContainer;
137 │ }
```

108 行目の `elementLikeEndShared` が「いまの TNode」を親に戻し、110〜112 行目で初回パスなら `directiveHostEndFirstCreatePass` がライフサイクルのフックとコンテンツの query を締めます。`ɵɵelementEnd`（element.ts:163〜201）と比べると、`decreaseElementDepthCount`・スキップするハイドレーションの区間・クラスとスタイルの入力（4 節）がありません。要素の深さは `elementLikeStartShared` が要素のときだけ増やす（shared.ts:597〜607）ので、コンテナでは減らす必要がないのです。129〜137 行目の `ɵɵelementContainer` は、子を持たない `<ng-container />` のための Start と End の組です。

## 3. DOM だけの版：ɵɵdomElementContainerStart と End

📄 `angular/packages/core/src/render3/instructions/element_container.ts` L139–178 （▶ の行: 140–141, 160–161, 164, 171, 173–174）

```ts
139 │ /**
140 ▶  * Creates a DOM-only logical container for other nodes (<ng-container>) backed by a comment node
141 ▶  * in the DOM. The host node will *not* match any directives.
142 │  *
143 │  * @param index Index of the element in the LView array
144 │  * @param attrsIndex Index of the container attributes in the `consts` array.
145 │  * @param localRefsIndex Index of the container's local references in the `consts` array.
146 │  * @returns This function returns itself so that it may be chained.
147 │  *
148 │  * @codeGenApi
149 │  */
150 │ export function ɵɵdomElementContainerStart(
151 │   index: number,
152 │   attrsIndex?: number | null,
153 │   localRefsIndex?: number,
154 │ ): typeof ɵɵdomElementContainerStart {
155 │   const lView = getLView();
156 │   ngDevMode && assertTNodeCreationIndex(lView, index);
157 │ 
158 │   const tView = lView[TVIEW];
159 │   const adjustedIndex = index + HEADER_OFFSET;
160 ▶   const tNode = tView.firstCreatePass
161 ▶     ? domOnlyFirstCreatePass(
162 │         adjustedIndex,
163 │         tView,
164 ▶         TNodeType.ElementContainer,
165 │         'ng-container',
166 │         attrsIndex,
167 │         localRefsIndex,
168 │       )
169 │     : (tView.data[adjustedIndex] as TElementContainerNode);
170 │ 
171 ▶   elementLikeStartShared(tNode, lView, index, 'ng-container', _locateOrCreateElementContainerNode);
172 │ 
173 ▶   if (localRefsIndex != null) {
174 ▶     saveResolvedLocalsInData(lView, tNode);
175 │   }
176 │ 
177 │   return ɵɵdomElementContainerStart;
178 │ }
```

140〜141 行目、この版のホストは「どのディレクティブとも照合しない」。160〜168 行目は照合をしない `domOnlyFirstCreatePass`（view/elements.ts:80〜125）で、`#ref` の値をすべて -1（ネイティブのノード）にします。171 行目のノードの作り方は 1 節と同じ関数です。`createDirectivesInstances` と `executeContentQueries` は通りません。

どちらの命令を出すかは**コンパイラが決めます**。compiler/src/render3/view/compiler.ts:201〜204 で、standalone で、かつディレクティブの依存が無いコンポーネントだけを `TemplateCompilationMode.DomOnly` にし、reify の段（compiler/src/template/pipeline/src/phases/reify.ts:106〜125 など）で `ɵɵdom*` を選びます。デモの「&lt;ng-container mark&gt;」は imports に `Mark` があるので通常の命令、「ディレクティブなし」は DOM だけの命令になっています。導入は 7520cd141c4（2025-05-28、#61718）で、コミットの説明は「照合・インスタンス化・ライフサイクルのフックの管理・コンテンツの query を省くため」です。

📄 `angular/packages/core/src/render3/instructions/element_container.ts` L180–213 （▶ の行: 186, 189, 191, 210–211）

```ts
180 │ /**
181 │  * Mark the end of a directiveless <ng-container>.
182 │  * @returns This function returns itself so that it may be chained.
183 │  *
184 │  * @codeGenApi
185 │  */
186 ▶ export function ɵɵdomElementContainerEnd(): typeof ɵɵelementContainerEnd {
187 │   const initialTNode = getCurrentTNode()!;
188 │   ngDevMode && assertDefined(initialTNode, 'No parent node to close.');
189 ▶   const currentTNode = elementLikeEndShared(initialTNode);
190 │   ngDevMode && assertTNodeType(currentTNode, TNodeType.ElementContainer);
191 ▶   return ɵɵelementContainerEnd;
192 │ }
193 │ 
194 │ /**
195 │  * Creates an empty logical container using {@link domElementContainerStart}
196 │  * and {@link domElementContainerEnd}
197 │  *
198 │  * @param index Index of the element in the LView array
199 │  * @param attrsIndex Index of the container attributes in the `consts` array.
200 │  * @param localRefsIndex Index of the container's local references in the `consts` array.
201 │  * @returns This function returns itself so that it may be chained.
202 │  *
203 │  * @codeGenApi
204 │  */
205 │ export function ɵɵdomElementContainer(
206 │   index: number,
207 │   attrsIndex?: number | null,
208 │   localRefsIndex?: number,
209 │ ): typeof ɵɵdomElementContainer {
210 ▶   ɵɵdomElementContainerStart(index, attrsIndex, localRefsIndex);
211 ▶   ɵɵdomElementContainerEnd();
212 │   return ɵɵdomElementContainer;
213 │ }
```

閉じる命令は `elementLikeEndShared` だけで、`directiveHostEndFirstCreatePass` を呼びません。ところが **186 行目の戻り値の型と 191 行目の戻り値が `ɵɵelementContainerEnd`** です。ほかの `ɵɵdom*` の命令はすべて自分自身を返します（`ɵɵdomElementEnd` は element.ts:291、`ɵɵdomElementContainer` は 212 行目）。

命令が自分を返すのは、コンパイラが同じ命令を続けて呼ぶとき `ɵɵx(a)(b)` と**連鎖**させるためです（compiler/src/template/pipeline/src/phases/chaining.ts:14〜49 の表。`domElementContainerEnd` も 43 行目で連鎖できる命令に入っています）。デモの「入れ子の &lt;ng-container&gt;（DOM だけ）」は、生成コードが `ɵɵdomElementContainerEnd()()` で、記録では 1 回目が `ɵɵdomElementContainerEnd`、**2 回目が `ɵɵelementContainerEnd`** として動き、初回パスなので `directiveHostEndFirstCreatePass` を `directiveStart=-1` の TNode に対して呼んでいます。

> [!WARNING]
> **ハマりどころ**
>
> 記録の範囲では、見える害はありません。DOM だけの TNode は `directiveStart` と `directiveEnd` が -1 なので、`registerPostOrderHooks` のループは回らず、コンテンツの query のホストでもありません。2 回目以降の描画では `ɵɵelementContainerEnd` は assert しかしません。ただし「DOM だけの命令はディレクティブの処理を通らない」という 140〜141 行目の約束から外れた関数が動いています。新しい本家（74961c66242）でも同じ行のままです。

## 4. 要素の命令の残り：クラスとスタイルの入力、DOM だけの要素

📄 `angular/packages/core/src/render3/instructions/element.ts` L180–201 （▶ の行: 181–182, 186–187, 191–192, 196–197）

```ts
180 │ 
181 ▶   if (currentTNode.classesWithoutHost != null && hasClassInput(currentTNode)) {
182 ▶     setDirectiveInputsWhichShadowsStyling(
183 │       tView,
184 │       currentTNode,
185 │       getLView(),
186 ▶       currentTNode.classesWithoutHost,
187 ▶       true,
188 │     );
189 │   }
190 │ 
191 ▶   if (currentTNode.stylesWithoutHost != null && hasStyleInput(currentTNode)) {
192 ▶     setDirectiveInputsWhichShadowsStyling(
193 │       tView,
194 │       currentTNode,
195 │       getLView(),
196 ▶       currentTNode.stylesWithoutHost,
197 ▶       false,
198 │     );
199 │   }
200 │   return ɵɵelementEnd;
201 │ }
```

`ɵɵelementEnd` の後半です。181 行目、`classesWithoutHost`（テンプレートに書いた静的な class。ホストの束縛のものを除く）があり、かつ要素のどれかのディレクティブが `class` という名前の入力を持つと、182〜188 行目でその入力に値を書きます。191〜199 行目はスタイルで同じことをします。書く関数は次の引用です。

📄 `angular/packages/core/src/render3/instructions/property.ts` L53–68 （▶ の行: 55, 58, 65–66）

```ts
53 │ 
54 │ /**
55 ▶  * Given `<div style="..." my-dir>` and `MyDir` with `@Input('style')` we need to write to
56 │  * directive input.
57 │  */
58 ▶ export function setDirectiveInputsWhichShadowsStyling(
59 │   tView: TView,
60 │   tNode: TNode,
61 │   lView: LView,
62 │   value: any,
63 │   isClassBased: boolean,
64 │ ) {
65 ▶   // We support both 'class' and `className` hence the fallback.
66 ▶   setAllInputsForProperty(tNode, tView, lView, isClassBased ? 'class' : 'style', value);
67 │ }
68 │ 
```

55 行目の例のとおり、`<div style="..." my-dir>` で `MyDir` が `@Input('style')` を持つ場合のための関数で、66 行目で `setAllInputsForProperty` に `'class'` か `'style'` を渡すだけです。

デモの「class を input に持つディレクティブ」の記録では、`ɵɵelementEnd` のあとに `setDirectiveInputsWhichShadowsStyling`（`value="a b"`、`isClassBased=true`）、続いてディレクティブの setter が呼ばれています。DOM の `class="a b"` も残ります（静的な属性は `setupStaticAttributes` がすでに書いている）。この形は cda2530df5b（2020-03-05、#35889「ホストのクラスを @Input に戻さない」）で `classesWithoutHost` を使うようになりました。65 行目のコメントは「`'class'` と `className` の両方を扱う、だから fallback」ですが、66 行目は `'class'` しか渡しません（第 12 回の表に入れます）。

📄 `angular/packages/core/src/render3/instructions/element.ts` L260–292 （▶ の行: 261–262, 265–266, 282, 285, 289）

```ts
260 │ 
261 ▶   if (localRefsIndex != null) {
262 ▶     saveResolvedLocalsInData(lView, tNode);
263 │   }
264 │ 
265 ▶   if (ngDevMode && lView[TVIEW].firstCreatePass) {
266 ▶     validateElementIsKnown(lView, tNode);
267 │   }
268 │ 
269 │   return ɵɵdomElementStart;
270 │ }
271 │ 
272 │ /**
273 │  * Mark the end of the directiveless element.
274 │  * @returns This function returns itself so that it may be chained.
275 │  *
276 │  * @codeGenApi
277 │  */
278 │ export function ɵɵdomElementEnd(): typeof ɵɵdomElementEnd {
279 │   const initialTNode = getCurrentTNode()!;
280 │   ngDevMode && assertDefined(initialTNode, 'No parent node to close.');
281 │ 
282 ▶   const currentTNode = elementLikeEndShared(initialTNode);
283 │   ngDevMode && assertTNodeType(currentTNode, TNodeType.AnyRNode);
284 │ 
285 ▶   if (isSkipHydrationRootTNode(currentTNode)) {
286 │     leaveSkipHydrationBlock();
287 │   }
288 │ 
289 ▶   decreaseElementDepthCount();
290 │ 
291 │   return ɵɵdomElementEnd;
292 │ }
```

📄 `angular/packages/core/src/render3/instructions/element.ts` L294–315 （▶ の行: 311–312）

```ts
294 │ /**
295 │  * Creates an empty element using {@link domElementStart} and {@link domElementEnd}
296 │  *
297 │  * @param index Index of the element in the data array
298 │  * @param name Name of the DOM Node
299 │  * @param attrsIndex Index of the element's attributes in the `consts` array.
300 │  * @param localRefsIndex Index of the element's local references in the `consts` array.
301 │  * @returns This function returns itself so that it may be chained.
302 │  *
303 │  * @codeGenApi
304 │  */
305 │ export function ɵɵdomElement(
306 │   index: number,
307 │   name: string,
308 │   attrsIndex?: number | null,
309 │   localRefsIndex?: number,
310 │ ): typeof ɵɵdomElement {
311 ▶   ɵɵdomElementStart(index, name, attrsIndex, localRefsIndex);
312 ▶   ɵɵdomElementEnd();
313 │   return ɵɵdomElement;
314 │ }
315 │ 
```

`ɵɵdomElementStart` の後半です（前半は[初回の作成パスの章](../ivy/08-ivy-first-create-pass.md)の 7 節）。261〜263 行目でローカル参照を置き、265〜267 行目で開発モードかつ初回パスのときだけ知らない要素を調べます（[次章](08-inx-element-validation.md)）。DOM だけのコンテナには、この検査がありません。`ɵɵdomElementEnd` は 282 行目で親に戻り、285〜287 行目でハイドレーションをスキップする区間を閉じ、289 行目で要素の深さを減らします。`ɵɵelementEnd` にある `directiveHostEndFirstCreatePass` と 4 節前半の入力への書き込みはありません。

## 5. ng-template の 2 つの宣言

📄 `angular/packages/core/src/render3/instructions/template.ts` L55–64 （▶ の行: 55, 60–63）

```ts
55 ▶ function templateCreate(
56 │   tNode: TContainerNode,
57 │   declarationLView: LView,
58 │   declarationTView: TView,
59 │   index: number,
60 ▶   templateFn: ComponentTemplate<any> | null,
61 ▶   decls: number,
62 ▶   vars: number,
63 ▶   flags?: TNodeFlags,
64 │ ) {
```

`templateCreate` は、埋め込みビューの TView を作り（初回パス）、碇のコメントを作って LContainer を LView に置く共通部分です（本体の template.ts:65〜114 は[LContainer の章](../ivy/11-ivy-lcontainer.md)）。60〜62 行目の `templateFn`・`decls`・`vars` は、埋め込みビューのテンプレート関数と、そのビューの LView のマスの数です。この関数を呼ぶ「宣言」が 2 つあります。

📄 `angular/packages/core/src/render3/instructions/template.ts` L116–143 （▶ の行: 117, 128–129, 131）

```ts
116 │ /**
117 ▶  * Declares a new template that can have directives on its host node.
118 │  *
119 │  * @param declarationLView LView in which the template was declared.
120 │  * @param declarationTView TView in which the template wa declared.
121 │  * @param index The index of the container in the data array
122 │  * @param templateFn Inline template
123 │  * @param decls The number of nodes, local refs, and pipes for this template
124 │  * @param vars The number of bindings for this template
125 │  * @param tagName The name of the container element, if applicable
126 │  * @param attrsIndex Index of template attributes in the `consts` array.
127 │  * @param localRefs Index of the local references in the `consts` array.
128 ▶  * @param localRefExtractor A function which extracts local-refs values from the template.
129 ▶  *        Defaults to the current element associated with the local-ref.
130 │  */
131 ▶ function declareDirectiveHostTemplate(
132 │   declarationLView: LView,
133 │   declarationTView: TView,
134 │   index: number,
135 │   templateFn: ComponentTemplate<any> | null,
136 │   decls: number,
137 │   vars: number,
138 │   tagName?: string | null,
139 │   attrs?: TAttributes | null,
140 │   flags?: TNodeFlags,
141 │   localRefsIndex?: number | null,
142 │   localRefExtractor?: LocalRefExtractor,
143 │ ): TNode {
```

📄 `angular/packages/core/src/render3/instructions/template.ts` L177–199 （▶ の行: 178–179, 186）

```ts
177 │ 
178 ▶   if (localRefsIndex != null) {
179 ▶     saveResolvedLocalsInData(declarationLView, tNode, localRefExtractor);
180 │   }
181 │ 
182 │   return tNode;
183 │ }
184 │ 
185 │ /**
186 ▶  * Declares a new template that *cannot& have directives on its host node.
187 │  *
188 │  * @param declarationLView LView in which the template was declared.
189 │  * @param declarationTView TView in which the template wa declared.
190 │  * @param index The index of the container in the data array
191 │  * @param templateFn Inline template
192 │  * @param decls The number of nodes, local refs, and pipes for this template
193 │  * @param vars The number of bindings for this template
194 │  * @param tagName The name of the container element, if applicable
195 │  * @param attrsIndex Index of template attributes in the `consts` array.
196 │  * @param localRefs Index of the local references in the `consts` array.
197 │  * @param localRefExtractor A function which extracts local-refs values from the template.
198 │  *        Defaults to the current element associated with the local-ref.
199 │  */
```

📄 `angular/packages/core/src/render3/instructions/template.ts` L224–245 （▶ の行: 225–227, 229–231, 238, 240–241）

```ts
224 │ 
225 ▶     if (localRefsIndex != null) {
226 ▶       const refs = getConstant<string[]>(declarationTView.consts, localRefsIndex)!;
227 ▶       tNode.localNames = [];
228 │ 
229 ▶       for (let i = 0; i < refs.length; i += 2) {
230 ▶         // Always -1 since DOM-only instructions can only refer to the native node.
231 ▶         tNode.localNames.push(refs[i], -1);
232 │       }
233 │     }
234 │   } else {
235 │     tNode = declarationTView.data[adjustedIndex] as TContainerNode;
236 │   }
237 │ 
238 ▶   templateCreate(tNode, declarationLView, declarationTView, index, templateFn, decls, vars, flags);
239 │ 
240 ▶   if (localRefsIndex != null) {
241 ▶     saveResolvedLocalsInData(declarationLView, tNode, localRefExtractor);
242 │   }
243 │ 
244 │   return tNode;
245 │ }
```

|   | declareDirectiveHostTemplate（131 行目〜） | declareNoDirectiveHostTemplate（200 行目〜） |
| --- | --- | --- |
| 呼ぶ命令 | `ɵɵtemplate` | `ɵɵdomTemplate`、@if・@for・@defer・ɵɵprojection の既定の中身 |
| 初回パスの照合 | `resolveDirectives`（template.ts:157〜165） | しない |
| フックの登録 | `registerPostOrderHooks`（template.ts:167） | しない |
| ローカル参照の値 | 照合の結果（ディレクティブの番号か -1） | いつも -1（225〜233 行目） |
| ディレクティブを作る | `createDirectivesInstances`（template.ts:174〜176） | しない |

225〜233 行目は、96b0295f125（2025-06-16、#62096「DOM だけの命令でローカル参照が正しく動かなかった」）で足された部分です。照合しないので、`#tpl` の参照先は 230 行目のコメントのとおり「ネイティブのノード」を表す -1 に決め打ちします。`ɵɵtemplate` の場合も DOM だけの場合も、最後に 178〜180 行目・240〜242 行目で `saveResolvedLocalsInData` に `localRefExtractor` を渡します（6 節）。

コメントには小さな食い違いがあります。186 行目の `*cannot&` は強調の記号の閉じ忘れ、120・189 行目の「wa declared」は「was declared」、126・195 行目の `@param attrsIndex` は実際の引数名が `attrs`（139・208 行目）です。

📄 `angular/packages/core/src/render3/instructions/template.ts` L247–265 （▶ の行: 248, 250, 252, 261）

```ts
247 │ /**
248 ▶  * Creates an LContainer for an ng-template (dynamically-inserted view), e.g.
249 │  *
250 ▶  * <ng-template #foo>
251 │  *    <div></div>
252 ▶  * </ng-template>
253 │  *
254 │  * @param index The index of the container in the data array
255 │  * @param templateFn Inline template
256 │  * @param decls The number of nodes, local refs, and pipes for this template
257 │  * @param vars The number of bindings for this template
258 │  * @param tagName The name of the container element, if applicable
259 │  * @param attrsIndex Index of template attributes in the `consts` array.
260 │  * @param localRefs Index of the local references in the `consts` array.
261 ▶  * @param localRefExtractor A function which extracts local-refs values from the template.
262 │  *        Defaults to the current element associated with the local-ref.
263 │  *
264 │  * @codeGenApi
265 │  */
```

📄 `angular/packages/core/src/render3/instructions/template.ts` L310–343 （▶ の行: 310, 322–323, 332, 339）

```ts
310 ▶ export function ɵɵdomTemplate(
311 │   index: number,
312 │   templateFn: ComponentTemplate<any> | null,
313 │   decls: number,
314 │   vars: number,
315 │   tagName?: string | null,
316 │   attrsIndex?: number | null,
317 │   localRefsIndex?: number | null,
318 │   localRefExtractor?: LocalRefExtractor,
319 │ ): typeof ɵɵdomTemplate {
320 │   const lView = getLView();
321 │   const tView = getTView();
322 ▶   const attrs = getConstant<TAttributes>(tView.consts, attrsIndex);
323 ▶   declareNoDirectiveHostTemplate(
324 │     lView,
325 │     tView,
326 │     index,
327 │     templateFn,
328 │     decls,
329 │     vars,
330 │     tagName,
331 │     attrs,
332 ▶     undefined,
333 │     localRefsIndex,
334 │     localRefExtractor,
335 │   );
336 │   return ɵɵdomTemplate;
337 │ }
338 │ 
339 ▶ let _locateOrCreateContainerAnchor = createContainerAnchorImpl;
340 │ 
341 │ /**
342 │  * Regular creation mode for LContainers and their anchor (comment) nodes.
343 │  */
```

`ɵɵdomTemplate` は `ɵɵtemplate`（template.ts:266〜293）と同じ引数を受け、322 行目で `consts` から属性を引いて、323 行目で DOM だけの宣言を呼びます。332 行目の `flags` は `undefined`（制御フローの命令はここに `TNodeFlags` を渡します）。339 行目の `_locateOrCreateContainerAnchor` は、碇のコメントを作る関数の差し替え口です（既定は template.ts:344〜352 の `createContainerAnchorImpl`、開発モードの文字は `'container'`）。

## 6. ローカル参照を LView に置く：saveResolvedLocalsInData

📄 `angular/packages/core/src/render3/instructions/shared.ts` L128–152 （▶ の行: 135, 139, 141, 143–144, 148–149）

```ts
128 │ /**
129 │  * Takes a list of local names and indices and pushes the resolved local variable values
130 │  * to LView in the same order as they are loaded in the template with load().
131 │  */
132 │ export function saveResolvedLocalsInData(
133 │   viewData: LView,
134 │   tNode: TDirectiveHostNode,
135 ▶   localRefExtractor: LocalRefExtractor = getNativeByTNode,
136 │ ): void {
137 │   const localNames = tNode.localNames;
138 │   if (localNames !== null) {
139 ▶     let localIndex = tNode.index + 1;
140 │     for (let i = 0; i < localNames.length; i += 2) {
141 ▶       const index = localNames[i + 1] as number;
142 │       const value =
143 ▶         index === -1
144 ▶           ? localRefExtractor(
145 │               tNode as TElementNode | TContainerNode | TElementContainerNode,
146 │               viewData,
147 │             )
148 ▶           : viewData[index];
149 ▶       viewData[localIndex++] = value;
150 │     }
151 │   }
152 │ }
```

1. **139 行目：置く場所はノードのすぐ後ろ**

   `#tpl` の値は、ノードのマス（`tNode.index`）の次から順に置きます。コンパイラは `decls` にこの分のマスを数えています。
2. **143〜147 行目：-1 なら取り出し関数**

   -1 は「ノードそのもの」。取り出し関数の既定は 135 行目の `getNativeByTNode`（DOM のノード）で、`<ng-template #tpl>` ではコンパイラが `ɵɵtemplateRefExtractor` を渡すので `TemplateRef` になります。
3. **148 行目：それ以外はディレクティブのインスタンス**

   `#f="ngForm"` のように exportAs で選んだディレクティブの、LView の番号です。

![デモの「<ng-template #tpl>（DOM だけ）」を描画したあとの LView（HEADER_OFFSET から）。slot 0 の LContainer は碇のコメントを持ち、slot 1 に #tpl の TemplateRef が置かれる。DOM には碇のコメントと p だけが入る。](../assets/inx-element-container-template-1.svg)

*デモの「&lt;ng-template #tpl&gt;（DOM だけ）」を描画したあとの LView（HEADER\_OFFSET から）。slot 0 の LContainer は碇のコメントを持ち、slot 1 に #tpl の TemplateRef が置かれる。DOM には碇のコメントと p だけが入る。*

デモの「&lt;ng-template #tpl&gt;（DOM だけ）」では、`ɵɵdomTemplate(0, …, null, 0, ɵɵtemplateRefExtractor)` のあとに `localNames=["tpl",-1]`・`extractor=ɵɵtemplateRefExtractor` が記録され、LView の slot 0 が LContainer、slot 1 が TemplateRef です。

## 7. テキストの命令の残り

📄 `angular/packages/core/src/render3/instructions/text.ts` L55–65 （▶ の行: 56, 62–63）

```ts
55 │ 
56 ▶ let _locateOrCreateTextNode: typeof locateOrCreateTextNodeImpl = (
57 │   tView: TView,
58 │   lView: LView,
59 │   tNode: TNode,
60 │   value: string,
61 │ ) => {
62 ▶   lastNodeWasCreated(true);
63 ▶   return createTextNode(lView[RENDERER], value);
64 │ };
65 │ 
```

`ɵɵtext`（text.ts:34〜54）は[作成モードの命令の章](../ivy/09-ivy-create-instructions.md)で読みました。残りは作り方の差し替え口です。56 行目の既定は、62 行目で「新しく作った」と記録し、63 行目でレンダラーにテキストのノードを作らせます。ハイドレーションの版（text.ts:70〜92）は text.ts:94〜96 で差し替わります。要素・コンテナ・テンプレート・テキストの 4 つが、同じ「`let` の既定 + `enable…Impl` で差し替え」の形です。

なお、text.ts:43 は 2 回目以降の TNode を `as TElementNode` と書いていますが、ここで読むのはテキストの TNode です（型の注釈だけの食い違いで、動きは変わりません）。

## 8. デモ：作られたノードと LContainer を見る

> **🧪 記録：@angular/core 22.2.7 で、要素・ng-container・ng-template・テキストを描画したとき**
>
> 記録のスクリプト ch7.mjs が、場面ごとのコンポーネントを入れた dev ビルドを headless Chrome で開き、CDP のログポイントで命令と内部関数を記録しました。`renderView` の終わりで、そのビューの `tView.data`（TNode）と LView の中身を書き出しています。ページは記録を再生するだけです。
>
> ▶ [このデモはサイトで動かせます](https://angular-deep-dive-cyan.vercel.app/chapter/inx-element-container-template)

記録の前に、22.2.7 の `@angular/core`（fesm2022）と 8576f161ae4 のソースを、この章の関数ごとに比べました（TypeScript を JS に直し、空白と enum の数値を揃えて比較）。違ったのはハイドレーションの `locateOrCreateElementContainerNode` の末尾（22.2.7 には null のときの NG0502 の throw がある。クライアントだけの描画では通らない）だけでした。

📄 `記録のスクリプト ch7.mjs`

```js
// 第 7 回の記録：要素・ng-container・ng-template・テキストの作成の命令
import fs from 'node:fs';
import {record, scrub} from './lib.mjs';

const T = '__tnode(tNode)';
const probes = [
  {fn: 'ɵɵelementStart', expr: `__rec('ɵɵelementStart', {index, name})`},
  {fn: 'ɵɵdomElementStart', expr: `__rec('ɵɵdomElementStart', {index, name})`},
  {fn: 'ɵɵelementEnd', expr: `__rec('ɵɵelementEnd')`},
  {fn: 'ɵɵdomElementEnd', expr: `__rec('ɵɵdomElementEnd')`},
  {fn: 'ɵɵelementContainerStart', expr: `__rec('ɵɵelementContainerStart', {index})`},
  {fn: 'ɵɵdomElementContainerStart', expr: `__rec('ɵɵdomElementContainerStart', {index})`},
  {fn: 'ɵɵelementContainerEnd', expr: `__rec('ɵɵelementContainerEnd', {firstCreatePass: getTView().firstCreatePass})`},
  {fn: 'directiveHostEndFirstCreatePass', expr: `__rec('  directiveHostEndFirstCreatePass', {tNode: __tnode(tNode), directiveStart: tNode.directiveStart, directiveEnd: tNode.directiveEnd})`},
  {fn: 'ɵɵdomElementContainerEnd', expr: `__rec('ɵɵdomElementContainerEnd')`},
  {fn: 'ɵɵtemplate', expr: `__rec('ɵɵtemplate', {index, templateFn: __desc(templateFn), decls, vars, tagName})`},
  {fn: 'ɵɵdomTemplate', expr: `__rec('ɵɵdomTemplate', {index, templateFn: __desc(templateFn), decls, vars, tagName})`},
  {fn: 'elementLikeStartShared', at: 'return tNode;', expr: `__rec('  elementLikeStartShared', {tNode: ${T}, native: __desc(native), parent: __desc(native.parentNode)})`},
  {fn: 'templateCreate', at: 'populateDehydratedViewsInLContainer(lContainer', expr: `__rec('  templateCreate', {tNode: ${T}, anchor: __desc(comment), slot: __desc(declarationLView[index + 28]), embeddedTView: tNode.tView ? ['Root','Component','Embedded'][tNode.tView.type] : null})`},
  {fn: 'ɵɵtext', at: 'setCurrentTNode(tNode, false);', expr: `__rec('ɵɵtext', {index, value, tNode: ${T}, native: __desc(textNative)})`},
  {fn: 'saveResolvedLocalsInData', expr: `__rec('  saveResolvedLocalsInData', {localNames: JSON.stringify(tNode.localNames), extractor: localRefExtractor.name})`},
  {fn: 'createDirectivesInstances', expr: `__rec('  createDirectivesInstances', {tNode: ${T}})`},
  {fn: 'setDirectiveInputsWhichShadowsStyling', expr: `__rec('  setDirectiveInputsWhichShadowsStyling', {value, isClassBased})`},
  {fn: 'renderView', at: 'lView[FLAGS] &= -5;', expr: `__rec('renderView の終わり', __dumpView(tView, lView))`},
];
const scenes = [
  {key: 'e-div'}, {key: 'e-div-dir'}, {key: 'e-container'}, {key: 'e-container-dir'},
  {key: 'e-template'}, {key: 'e-template-outlet'}, {key: 'e-text'}, {key: 'e-class-input'}, {key: 'e-nested-container'},
];
const out = await record({dist: '../app/dist/app/browser', port: 8871, probes, scenes});
fs.writeFileSync('ch7.json', scrub(JSON.stringify(out, null, 1)));
for (const s of out) {
  console.log('==', s.key);
  for (const st of s.steps) { for (const l of st.log) console.log(JSON.stringify(l)); console.log('DOM', st.dom); console.log('console', JSON.stringify(st.console)); }
  for (const src of s.sources) console.log('--', src.name, '\n' + src.text);
}

```

📄 `共通部分 lib.mjs（第 8〜11 回も使う）`

```
// 記録の共通部分：dev ビルドの main.js を headless Chrome で開き、CDP のログポイント（止まらないブレークポイント）で
// 命令の呼び出しを記録する。
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import {createRequire} from 'node:module';
const require = createRequire(import.meta.url);
const puppeteer = require('~/angular-research/components/node_modules/.pnpm/puppeteer-core@25.10.0_bufferutil@4.1.0_utf-8-validate@6.0.6/node_modules/puppeteer-core');
const exe = '<chrome-headless-shell>';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export function serve(dir, port) {
  const types = {'.js': 'text/javascript', '.html': 'text/html', '.css': 'text/css', '.map': 'application/json'};
  const srv = http.createServer((req, res) => {
    let p = decodeURIComponent(req.url.split('?')[0].split('#')[0]);
    if (p === '/') p = '/index.html';
    const f = path.join(dir, p);
    if (!fs.existsSync(f)) { res.writeHead(404); res.end(); return; }
    res.writeHead(200, {'content-type': types[path.extname(f)] ?? 'application/octet-stream'});
    res.end(fs.readFileSync(f));
  });
  return new Promise((r) => srv.listen(port, '127.0.0.1', () => r(srv)));
}

// probe: {fn, at?, expr}
export function locate(text, probe) {
  const re = new RegExp('(?:function|  get|  [a-zA-Z_$]+\\() ?' + '');
  const esc = (x) => x.replaceAll('ɵ', '\\u0275');
  let start = text.indexOf(esc(probe.def ?? `function ${probe.fn}(`));
  if (start < 0) throw new Error('not found: ' + probe.fn);
  let pos;
  if (probe.at) {
    pos = text.indexOf(esc(probe.at), start);
    if (pos < 0) throw new Error('anchor not found: ' + probe.fn + ' ' + probe.at);
  } else {
    // 引数の括弧を閉じたあとの最初の { の次の文
    let d = 0, j = text.indexOf('(', start);
    for (; j < text.length; j++) { if (text[j] === '(') d++; else if (text[j] === ')') { d--; if (d === 0) break; } }
    const brace = text.indexOf('{', j);
    pos = brace + 1;
    while (/\s/.test(text[pos])) pos++;
  }
  const before = text.slice(0, pos);
  const line = before.split('\n').length - 1;
  const col = pos - before.lastIndexOf('\n') - 1;
  return {line, col};
}

export async function record({dist, port, probes, scenes, afterScene}) {
  const srv = await serve(dist, port);
  const text = fs.readFileSync(path.join(dist, 'main.js'), 'utf8');
  const all = [...probes, {fn: 'renderView', at: 'enterView(lView);', expr: `tView.type === 2 && (window.__srcs = window.__srcs || {}, window.__srcs[tView.template.name] = tView.template.toString())`}];
  const locs = all.map((p) => ({...p, ...locate(text, p)}));
  const browser = await puppeteer.launch({executablePath: exe, headless: 'shell', args: ['--no-sandbox']});
  const out = [];
  for (const sc of scenes) {
    const page = await browser.newPage();
    const cdp = await page.createCDPSession();
    await cdp.send('Debugger.enable');
    for (const l of locs) {
      const r = await cdp.send('Debugger.setBreakpointByUrl', {
        url: `http://127.0.0.1:${port}/main.js`, lineNumber: l.line, columnNumber: l.col,
        condition: `(${l.expr}, false)`,
      });
      if (!r.breakpointId) throw new Error('bp failed ' + l.fn);
    }
    const consoleLines = [];
    page.on('console', (m) => { if (!m.text().startsWith('NG0912') && ['error', 'warn', 'warning'].includes(m.type())) consoleLines.push({type: m.type(), text: m.text()}); });
    page.on('pageerror', (e) => consoleLines.push({type: 'pageerror', text: e.message}));
    await page.goto(`http://127.0.0.1:${port}/#${sc.key}`, {waitUntil: 'load'});
    await page.waitForFunction('window.__ready === true', {timeout: 15000});
    await sleep(300);
    const steps = [];
    const snap = async (label) => {
      const log = await page.evaluate(() => window.__log.splice(0));
      const dom = await page.evaluate(() => document.body.innerHTML.replace(/<script[\s\S]*?<\/script>/g, ''));
      const extra = afterScene ? await page.evaluate(afterScene) : null;
      steps.push({label, log, dom, console: consoleLines.splice(0), extra});
    };
    await snap('最初の描画');
    for (const a of sc.actions ?? []) {
      await page.evaluate((n) => window.__actions[n](), a);
      await sleep(300);
      await snap(a);
    }
    const sources = await page.evaluate(() => {
      const res = [];
      const seen = new Set();
      const visit = (t) => {
        if (!t || seen.has(t)) return; seen.add(t);
        const def = t.ɵcmp ?? t.ɵdir; if (!def) return;
        if (def.template) res.push({name: t.name + ' の template', text: def.template.toString()});
        if (def.hostBindings) res.push({name: t.name + ' の hostBindings', text: def.hostBindings.toString()});
        const deps = typeof def.dependencies === 'function' ? def.dependencies() : def.dependencies;
        for (const d of deps ?? []) visit(d);
        for (const d of def.directiveDefs ? (typeof def.directiveDefs === 'function' ? def.directiveDefs() : def.directiveDefs) : []) visit(d.type);
      };
      const e = window.__entry; if (e?.cmp) visit(e.cmp);
      for (const [k, v] of Object.entries(window.__srcs || {})) res.push({name: k + '（埋め込みビュー）', text: v});
      return res;
    });
    out.push({key: sc.key, steps, sources});
    await page.close();
  }
  await browser.close();
  srv.close();
  return out;
}

export function scrub(s) {
  return s.replace(/\/private\/var\/tmp\/[^\s'"`)]*/g, '<chrome-headless-shell>').replaceAll('~/angular-research', '~/angular-research').replace(/\/private\/tmp\/[^\s'"`)]*/g, '<work>').replace(/127\.0\.0\.1:\d+/g, 'localhost');
}

```

📄 `記録用アプリの main.ts（ログポイントから呼ぶ __rec と __dumpView）`

```
import '@angular/compiler';
import {ApplicationRef, provideZonelessChangeDetection} from '@angular/core';
import {bootstrapApplication} from '@angular/platform-browser';
import {SCENES} from './scenes/all';

// 記録用：ログポイントから呼ぶ関数
const log: any[] = [];
function desc(n: any): any {
  if (n == null) return String(n);
  if (Array.isArray(n)) return n[1] === true ? 'LContainer' : 'LView';
  if (typeof Node !== 'undefined' && n instanceof Node) {
    if (n.nodeType === 1) {
      const el = n as Element;
      const attrs = [...el.attributes].map((a) => a.value === '' ? a.name : `${a.name}="${a.value}"`).join(' ');
      return `<${el.tagName.toLowerCase()}${attrs ? ' ' + attrs : ''}>`;
    }
    if (n.nodeType === 8) return `<!--${(n as Comment).data}-->`;
    if (n.nodeType === 3) return `#text "${(n as Text).data}"`;
  }
  if (typeof n === 'function') return `fn ${n.name || '(anonymous)'}`;
  if (typeof n === 'object') return n.constructor?.name ?? 'object';
  return n;
}
(window as any).__desc = desc;
(window as any).__log = log;
(window as any).__rec = (name: string, data: any = {}) => {
  log.push({fn: name, ...data});
  return false;
};
const TYPES: Record<number, string> = {1: 'Text', 2: 'Element', 4: 'Container', 8: 'ElementContainer', 16: 'Projection', 32: 'Icu', 64: 'Placeholder', 128: 'LetDeclaration'};
(window as any).__tnode = (t: any) => t == null ? null : ({
  type: TYPES[t.type] ?? t.type,
  value: t.value,
  index: t.index - 28,
  directives: t.directiveEnd - t.directiveStart,
  flags: t.flags,
});
(window as any).__dumpView = (tView: any, lView: any) => {
  const slots: any[] = [];
  for (let i = 28; i < tView.bindingStartIndex; i++) {
    const t = tView.data[i];
    const isT = t && typeof t === 'object' && 'type' in t && 'index' in t;
    slots.push({slot: i - 28, tNode: isT ? (window as any).__tnode(t) : desc(t), lView: desc(lView[i])});
  }
  return {viewType: ['Root', 'Component', 'Embedded'][tView.type], template: tView.template?.name ?? null, schemas: tView.schemas === null ? null : tView.schemas.map((s: any) => s.name), slots};
};

const key = location.hash.slice(1);
const entry = SCENES[key];
(window as any).__scene = key;
(window as any).__entry = entry;
if (!entry) {
  console.log('NO SCENE ' + key);
} else {
  Promise.resolve(entry.boot ? entry.boot() : bootstrapApplication(entry.cmp!, {providers: [provideZonelessChangeDetection(), ...(entry.providers ?? [])]}))
    .then((ref: any) => {
      (window as any).__appRef = ref?.injector?.get?.(ApplicationRef) ?? ref;
      (window as any).__ready = true;
    })
    .catch((err) => {
      console.error(err);
      (window as any).__ready = true;
    });
}

```

## ここまでの呼び出し

- 👤 `EContainerDir_Template(1, ctx)` — コンパイラが出したテンプレート関数
  - `ɵɵelementContainerStart(0, 0)` — element\_container.ts:60 — *DOM だけなら ɵɵdomElementContainerStart（150）*
    - `directiveHostFirstCreatePass(…, ElementContainer, 'ng-container')` — view/elements.ts — *初回パスだけ*
    - `elementLikeStartShared(tNode, lView, 0, 'ng-container', _locateOrCreateElementContainerNode)` — shared.ts:577
      - `createCommentNode(renderer, 'ng-container')` — element\_container.ts:223 — *本番は空の文字*
    - `createDirectivesInstances` / `executeContentQueries` — element\_container.ts:85〜89
  - `ɵɵtext(1, 'text')` — text.ts:34 — *コメントの前に挿される*
  - `ɵɵelementContainerEnd()` — element\_container.ts:104
    - `directiveHostEndFirstCreatePass` — element\_container.ts:111 — *DOM だけの End は呼ばない。ただし連鎖の 2 回目は呼ぶ*

## テストと直し方

- test/acceptance/integration\_spec.ts の `describe('ng-container')`（:74）に 12 の it があり、`it('should render inside another ng-container')`（:216）が入れ子を確かめます。ただしこの spec のコンポーネントは `standalone: false` なので通常の命令で、DOM だけの命令の連鎖は通りません。`it('should not set any attributes')`（:412）が 54〜56 行目の約束です。
- test/acceptance/text\_spec.ts の `describe('text instructions')`（:13）、template\_ref\_spec.ts の `describe('TemplateRef')`（:21）がテキストと `#tpl` を固めます。
- compiler-cli/test/compliance の test\_cases に、`ɵɵdomElementContainerEnd` を含む期待値のファイルはありません（grep で 0 件）。

📄 `ターミナル（作業木で実行）`

```
cd <作業木>   # 8576f161ae4 から作った angular-fix の作業木
pnpm bazel test //packages/core/test/acceptance:acceptance \
  --nocache_test_results --test_output=all \
  '--test_arg=--filter=ng-container|text instructions|TemplateRef'
```

📄 `出力（2026-12-05 に実行）`

```
Ran 114 of 2693 specs
114 specs, 0 failures, 1 pending spec
//packages/core/test/acceptance:acceptance                               PASSED in 2.0s
```

1. **連鎖の戻り値なら**

   element\_container.ts の `ɵɵdomElementContainerEnd` の戻り値の型と 191 行目を `ɵɵdomElementContainerEnd` にします。spec は integration\_spec.ts の :216 の隣に、standalone で imports の無いコンポーネントに `<ng-container><ng-container>x</ng-container></ng-container>` を置く it を足し、compliance には DOM だけのモードで入れ子の ng-container を出したときの期待値（`ɵɵdomElementContainerEnd()()`）を足します。動きが変わらないので、戻り値を直接確かめるなら test/render3 の命令の spec で `ɵɵdomElementContainerEnd()` の戻り値を比べます。
2. **コメントなら**

   template.ts の 120・126・186・189・195 行目、property.ts の 65 行目、text.ts の 43 行目の注釈です。振る舞いは変わらないので spec は要りません。

## 聞かれそうな質問

**Q. &lt;ng-container&gt; は DOM に何を残しますか。**

コメントのノード 1 つです（element\_container.ts:223）。開発モードでは文字が `ng-container`、本番では空です。中の子はコメントの前に挿されます。

**Q. ɵɵelementContainerStart と ɵɵdomElementContainerStart は、誰がどう選びますか。**

コンパイラです。standalone でディレクティブの依存が無いコンポーネントは DomOnly のモードになり（compiler/src/render3/view/compiler.ts:201〜204）、DOM だけの命令が出ます。実行時にはどちらかを呼ぶだけで、DOM だけの版は照合もディレクティブの生成もしません（element\_container.ts:160〜171）。

**Q. &lt;ng-container&gt; に書いた属性はどこへ行きますか。**

TNode の属性として残り、ディレクティブの照合と初期の入力にだけ使われます（54〜56 行目）。コメントには書かれません。

**Q. #tpl の値はどこに置かれ、何が入りますか。**

ノードのマスの次（shared.ts:139）です。-1 なら取り出し関数の結果で、&lt;ng-template&gt; では ɵɵtemplateRefExtractor が TemplateRef を返します。DOM だけの命令では必ず -1 です（template.ts:225〜233）。

**Q. DOM だけの入れ子の &lt;ng-container&gt; で、閉じる命令は何が動きますか。**

生成コードは `ɵɵdomElementContainerEnd()()` で、1 回目が返す関数が `ɵɵelementContainerEnd` なので（element\_container.ts:191）、2 回目は通常の閉じる命令です。記録では初回パスで directiveHostEndFirstCreatePass が呼ばれましたが、見える害はありませんでした。

## 読み終えて

- ng-container・ng-template・テキストの命令は、どれも「TNode を決める → `let` の作り方の関数でノードを得る → 挿す」の同じ骨組みです。
- ディレクティブがあり得るかどうかはコンパイラが決め、実行時は `ɵɵdom*` の版が照合とディレクティブの処理を丸ごと省きます。
- ローカル参照は、ノードの後ろのマスに「ディレクティブか、取り出し関数の結果か」で置かれます。DOM だけの命令では常に後者です。
- `ɵɵdomElementContainerEnd` だけが自分ではなく通常の閉じる命令を返し、連鎖の 2 回目でそれが動きます。

---

← 前: [@for の命令：ɵɵrepeaterCreate・ɵɵrepeater と差分の取り方](06-inx-repeater.md)  
次: [知らない要素とプロパティの検査、DOM のプロパティの命令](08-inx-element-validation.md) →
