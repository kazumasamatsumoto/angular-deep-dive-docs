[目次](../README.md) › [テンプレートの命令の読み残し：補間・スタイル・制御フロー・要素の命令を行で埋める](README.md) › 第 11 回 / 全 12 回

# リスナーと小さな命令：listener・twoWay・arrowFunction・attachSourceLocations

> instructions/listener.ts・two\_way.ts・arrow\_function.ts・attach\_source\_locations.ts・di.ts・write\_to\_directive\_input.ts・queries.ts・component\_instance.ts・boundary.ts・i18n.ts の未引用の部分：ɵɵlistener と ɵɵdomListener の違い、\[(x)\] の命令、テンプレートの中のアロー関数、開発モードで要素にソースの位置を付ける命令、そのほかの小さな命令。

angular/angular · 読了 約 12 分 · 発展 · [サイトで読む（デモが動きます）](https://angular-deep-dive-cyan.vercel.app/chapter/inx-listener-misc)

---

この章で分かること：`ɵɵlistener` と `ɵɵdomListener` が何を省くか、`[(x)]` が 3 つの命令にどう分かれるか、テンプレートの中のアロー関数が**最初の 1 回だけ作られて使い回される**こと、開発のビルドで要素にソースの位置を付ける `ɵɵattachSourceLocations`、そして DI・入力・query・i18n の小さな命令の残りを、記録と並べて読みます。

読む対象は packages/core/src/render3/instructions の listener.ts・two\_way.ts・arrow\_function.ts・attach\_source\_locations.ts・di.ts・write\_to\_directive\_input.ts・queries.ts・component\_instance.ts・boundary.ts・i18n.ts の未引用の部分です。`listenerInternal` とイベントのあとの変更検知は[リスナーの経路の章](../zoneless/08-zoneless-listener-path.md)、`ɵɵtwoWayProperty` などの本体は[model と output の章](../signals/13-signals-model-output.md)、`writeToDirectiveInput` の後半は[signal の input の章](../signals/12-signals-input-compile.md)、query の命令は[query の更新の章](../qry/05-qry-refresh-timing.md)、境界の命令は[エラーの境界の章](../err/04-err-boundary-runtime.md)で読みました。

1. [1. {{ }} の命令](01-inx-interpolation.md)
2. [2. 属性やプロパティの中の補間](02-inx-value-interpolation.md)
3. [3. スタイルとクラスの命令の入口](03-inx-styling-entry.md)
4. [4. スタイルの束縛の残り](04-inx-styling-maps.md)
5. [5. @if と @switch の命令](05-inx-conditional.md)
6. [6. @for の命令](06-inx-repeater.md)
7. [7. 要素・ng-container・ng-template](07-inx-element-container-template.md)
8. [8. 要素とプロパティの検査](08-inx-element-validation.md)
9. [9. shared.ts と描画の入口](09-inx-shared-render.md)
10. [10. control の命令](10-inx-control.md)
11. **11. リスナーと小さな命令**（この章）
12. [12. spec と issue](12-inx-tests-issues.md)

## 1. ɵɵlistener と ɵɵdomListener

📄 `angular/packages/core/src/render3/instructions/listener.ts` L20–32 （▶ の行: 21, 23–24, 28–29）

```ts
20 │ /**
21 ▶  * Adds an event listener to the current node.
22 │  *
23 ▶  * If an output exists on one of the node's directives, it also subscribes to the output
24 ▶  * and saves the subscription for later cleanup.
25 │  *
26 │  * @param eventName Name of the event
27 │  * @param listenerFn The function to be called when event emits
28 ▶  * @param eventTargetResolver Function that returns global target information in case this listener
29 ▶  * should be attached to a global object like window, document or body
30 │  *
31 │  * @codeGenApi
32 │  */
```

📄 `angular/packages/core/src/render3/instructions/listener.ts` L86–121 （▶ の行: 88, 97, 104, 106–107, 115）

```ts
 86 │ 
 87 │ /**
 88 ▶  * Adds a listener for a DOM event on the current node.
 89 │  *
 90 │  * @param eventName Name of the event
 91 │  * @param listenerFn The function to be called when event emits
 92 │  * @param eventTargetResolver Function that returns global target information in case this listener
 93 │  * should be attached to a global object like window, document or body
 94 │  *
 95 │  * @codeGenApi
 96 │  */
 97 ▶ export function ɵɵdomListener(
 98 │   eventName: string,
 99 │   listenerFn: EventCallback,
100 │   eventTargetResolver?: GlobalTargetResolver,
101 │ ): typeof ɵɵdomListener {
102 │   const lView = getLView<{} | null>();
103 │   const tView = getTView();
104 ▶   const tNode = getCurrentTNode()!;
105 │ 
106 ▶   if (tNode.type & TNodeType.AnyRNode || eventTargetResolver) {
107 ▶     listenToDomEvent(
108 │       tNode,
109 │       tView,
110 │       lView,
111 │       eventTargetResolver,
112 │       lView[RENDERER],
113 │       eventName,
114 │       listenerFn,
115 ▶       wrapListener(tNode, lView, listenerFn),
116 │     );
117 │   }
118 │ 
119 │   return ɵɵdomListener;
120 │ }
121 │ 
```

`ɵɵlistener` の文書は 23〜24 行目で「ノードのディレクティブに同じ名前の output があれば、その購読もする」と言います。`ɵɵdomListener` は 88 行目のとおり DOM のイベントだけです。106 行目、ノードが要素（`AnyRNode`）か、`window:`・`document:` のような大域の相手（`eventTargetResolver`）があるときだけ `listenToDomEvent` を呼び、115 行目で `wrapListener` を通したリスナーを渡します。output を探す `listenerInternal`（listener.ts:122〜157）は通りません。

| デモの場面 | 生成された命令 | 記録した呼び出し |
| --- | --- | --- |
| (click)（DOM だけ） | `ɵɵdomListener("click", …)` | `listenToDomEvent` だけ |
| (click)（ディレクティブのある要素） | `ɵɵlistener("click", …)` | `listenToDomEvent` → `listenerInternal`（output は null） |
| 子コンポーネントの (ping) | `ɵɵlistener("ping", …)` | `listenToDomEvent('ping')`**と**`listenToOutput(_LChild, 'ping')` |
| (document:keydown) | `ɵɵdomListener("keydown", …, ɵɵresolveDocument)` | `listenToDomEvent`（相手は `ɵɵresolveDocument`） |

表の 3 段目のとおり、要素に付けた `(ping)` は、output の購読に加えて **DOM の 'ping' イベントのリスナーも付けます**。`listenerInternal` は要素なら必ず DOM に付け、そのあと output を探すからです。子のボタンを押すと、子の `click` → 親の `ping`（output から）→ 親の `click`（DOM の泡立ちで `<l-child>` に届いたもの）の順にリスナーが動きました。

## 2. ɵɵsyntheticHostListener：子のレンダラーで聞く

📄 `angular/packages/core/src/render3/instructions/listener.ts` L52–85 （▶ の行: 54, 59–61, 63–64, 81–83）

```ts
52 │ 
53 │ /**
54 ▶  * Registers a synthetic host listener (e.g. `(@foo.start)`) on a component or directive.
55 │  *
56 │  * This instruction is for compatibility purposes and is designed to ensure that a
57 │  * synthetic host listener (e.g. `@HostListener('@foo.start')`) properly gets rendered
58 │  * in the component's renderer. Normally all host listeners are evaluated with the
59 ▶  * parent component's renderer, but, in the case of animation @triggers, they need
60 ▶  * to be evaluated with the sub component's renderer (because that's where the
61 ▶  * animation triggers are defined).
62 │  *
63 ▶  * Do not use this instruction as a replacement for `listener`. This instruction
64 ▶  * only exists to ensure compatibility with the ViewEngine's host binding behavior.
65 │  *
66 │  * @param eventName Name of the event
67 │  * @param listenerFn The function to be called when event emits
68 │  * @param useCapture Whether or not to use capture in event listener
69 │  * @param eventTargetResolver Function that returns global target information in case this listener
70 │  * should be attached to a global object like window, document or body
71 │  *
72 │  * @codeGenApi
73 │  */
74 │ export function ɵɵsyntheticHostListener(
75 │   eventName: string,
76 │   listenerFn: EventCallback,
77 │ ): typeof ɵɵsyntheticHostListener {
78 │   const tNode = getCurrentTNode()!;
79 │   const lView = getLView<{} | null>();
80 │   const tView = getTView();
81 ▶   const currentDef = getCurrentDirectiveDef(tView.data);
82 ▶   const renderer = loadComponentRenderer(currentDef, tNode, lView);
83 ▶   listenerInternal(tView, lView, renderer, tNode, eventName, listenerFn);
84 │   return ɵɵsyntheticHostListener;
85 │ }
```

旧来のアニメーションのトリガーの `(@foo.start)` を、トリガーを定義した子コンポーネントのレンダラーで聞くための命令です（59〜61 行目）。81〜82 行目で `loadComponentRenderer`（[第 9 回](09-inx-shared-render.md)の 6 節）を引き、83 行目で `listenerInternal` に渡します。63〜64 行目は「`listener` の代わりに使うな。ViewEngine との互換のためだけ」です。68 行目の `@param useCapture` は引数にありません（75〜77 行目は 2 つだけ）。

## 3. \[(x)\]：3 つの命令に分かれる

📄 `angular/packages/core/src/render3/instructions/two_way.ts` L20–32 （▶ の行: 21, 23, 28–29）

```ts
20 │ /**
21 ▶  * Update a two-way bound property on a selected element.
22 │  *
23 ▶  * Operates on the element selected by index via the {@link select} instruction.
24 │  *
25 │  * @param propName Name of property.
26 │  * @param value New value to write.
27 │  * @param sanitizer An optional function used to sanitize the value.
28 ▶  * @returns This function returns itself so that it may be chained
29 ▶  * (e.g. `twoWayProperty('name', ctx.name)('title', ctx.title)`)
30 │  *
31 │  * @codeGenApi
32 │  */
```

`[(count)]="c"` は、作成モードの `ɵɵtwoWayListener("countChange", …)` と、更新モードの `ɵɵtwoWayProperty("count", ctx.c)`、リスナーの中の `ɵɵtwoWayBindingSet(ctx.c, $event) || (ctx.c = $event)` になります（デモの生成コード。本体は[model と output の章](../signals/13-signals-model-output.md)の 4 節）。

1. **signal を渡したとき**

   記録の最初の描画は `ɵɵtwoWayProperty(count, WritableSignal(5))`。子の + を押すと、子の click → 親の countChange のリスナー → `ɵɵtwoWayBindingSet(target=WritableSignal(5), value=6)` が signal に set して true を返し、続く更新で `ɵɵtwoWayProperty(count, WritableSignal(6))` です。親が signal を 100 にすると、リスナーは動かず `ɵɵtwoWayProperty` だけで子に届きます。
2. **普通のプロパティを渡したとき**

   `ɵɵtwoWayBindingSet(target=5, value=6)` は signal でないので false を返し、`|| (ctx.c = $event)` の右側が代入します。命令の列は同じで、違いは実行時の判定だけです。

## 4. テンプレートの中のアロー関数：ɵɵarrowFunction

📄 `angular/packages/core/src/render3/instructions/arrow_function.ts` L14–33 （▶ の行: 15, 17–18, 25, 28, 30–32）

```ts
14 │ /**
15 ▶  * Create, store and retrieve an arrow function that was defined in the template.
16 │  *
17 ▶  * @param slotOffset Offset from binding root to the reserved slot
18 ▶  * @param factory Function used to create new instances of the function.
19 │  * @param context Context that the template function is executing in.
20 │  *
21 │  * @codeGenApi
22 │  */
23 │ export function ɵɵarrowFunction<T>(
24 │   slotOffset: number,
25 ▶   factory: (context: T, view: LView) => (...args: unknown[]) => unknown,
26 │   context: T,
27 │ ) {
28 ▶   const bindingIndex = getBindingRoot() + slotOffset;
29 │   const lView = getLView();
30 ▶   return lView[bindingIndex] === NO_CHANGE
31 ▶     ? updateBinding(lView, bindingIndex, factory(context, lView))
32 ▶     : getBinding(lView, bindingIndex);
33 │ }
```

1. **28 行目：置き場所は束縛の根からのずれ**

   `[fn]="(a) => a + k()"` の生成コードは `ɵɵproperty("fn", ɵɵarrowFunction(1, arrowFn0, ctx))` で、`arrowFn0` はファイルの先頭の `(ctx, view) => (a) => a + ctx.k()` です（記録の `factorySrc`）。
2. **30〜31 行目：初回だけ作る**

   マスがまだ `NO_CHANGE`（LView の型紙の初期値）なら、`factory(context, lView)` で関数を作って `updateBinding` で置きます。記録は `firstTime=true` です。
3. **32 行目：2 回目からは同じ関数**

   「k を変える」を 2 回押しても `firstTime=false` で、子が受け取った関数は同じオブジェクト（`fnSame=true`）でした。それでも子の表示は 3 → 13 → 23 と変わります。関数が `ctx.k()` を**呼ばれたときに**読むからです。

つまり、アロー関数を子の入力に渡しても、2 回目からは `ɵɵproperty` の `bindingUpdated`（`Object.is`）が偽になり、子の入力には最初の 1 回しか書かれません。いまの形（factory を渡し、ビューごとのマスに置く）は 4cf1a922885（2026-01-09「アロー関数の置き場所を作り直す」）です。新しい本家の 1500458e0e9 は 27 行目の戻り値の型を `any` にしただけです。

## 5. 開発のビルドで要素にソースの位置を付ける

📄 `angular/packages/core/src/render3/instructions/attach_source_locations.ts` L16–47 （▶ の行: 17–18, 28, 33, 35–36, 38, 41–44）

```ts
16 │ /**
17 ▶  * Sets the location within the source template at which
18 ▶  * each element in the current view was defined.
19 │  *
20 │  * @param index Index at which the DOM node was created.
21 │  * @param templatePath Path to the template at which the node was defined.
22 │  * @param locations Element locations to which to attach the source location.
23 │  *
24 │  * @codeGenApi
25 │  */
26 │ export function ɵɵattachSourceLocations(
27 │   templatePath: string,
28 ▶   locations: [index: number, offset: number, line: number, column: number][],
29 │ ) {
30 │   const tView = getTView();
31 │   const lView = getLView();
32 │   const renderer = lView[RENDERER];
33 ▶   const attributeName = 'data-ng-source-location';
34 │ 
35 ▶   for (const [index, offset, line, column] of locations) {
36 ▶     const tNode = getTNode(tView, index + HEADER_OFFSET);
37 │     // The compiler shouldn't generate the instruction for non-element nodes, but assert just in case.
38 ▶     ngDevMode && assertTNodeType(tNode, TNodeType.Element);
39 │     const node = getNativeByIndex(index + HEADER_OFFSET, lView) as RElement;
40 │ 
41 ▶     // Set the attribute directly in the DOM so it doesn't participate in directive matching.
42 ▶     if (!node.hasAttribute(attributeName)) {
43 ▶       const attributeValue = `${templatePath}@o:${offset},l:${line},c:${column}`;
44 ▶       renderer.setAttribute(node, attributeName, attributeValue);
45 │     }
46 │   }
47 │ }
```

1. **出すのはコンパイラの選択**

   `enableTemplateSourceLocations`（compiler-cli の public\_options.ts:354）が真のときだけ、コンパイラの attach\_source\_locations の段（compiler/src/template/pipeline/src/phases/attach\_source\_locations.ts:16〜40）が、ビューごとに要素の `[slot, offset, line, column]` を集め、作成モードの最後に 1 回の命令を足します。22.2.7 の CLI はこの option を既定で立てないので、記録のビルドは tsconfig に足しました。
2. **35〜39 行目：番号から要素を引く**

   37 行目のコメントのとおりコンパイラは要素にしか出しませんが（attach\_source\_locations.ts の段は ElementStart と Element だけを集める）、38 行目で念のため assert します。
3. **41〜45 行目：属性で書く、すでにあれば書かない**

   41 行目のコメントのとおり、レンダラーで直接 DOM に書くので、ディレクティブの照合には加わりません。値は `テンプレートのパス@o:オフセット,l:行,c:列` で、行と列は 0 から数えます。

記録では、`<button data-ng-source-location="src/scenes/ch11.ts@o:1148,l:38,c:45">` のように、インラインのテンプレートなら .ts のファイルのパスが入りました（handler.ts:821〜825 で、テンプレートの URL が無ければコンポーネントのファイル）。@for の中の button は、行ごとのビューで同じ命令が動くので、2 つとも同じ値です。導入は 90896b858b4（2024-11-26、#58982）です。

## 6. DI と入力の小さな命令

📄 `angular/packages/core/src/render3/instructions/di.ts` L19–44 （▶ の行: 20, 22–23, 33, 39, 43–44）

````ts
19 │ /**
20 ▶  * Returns the value associated to the given token from the injectors.
21 │  *
22 ▶  * `directiveInject` is intended to be used for directive, component and pipe factories.
23 ▶  *  All other injection use `inject` which does not walk the node injector tree.
24 │  *
25 │  * Usage example (in factory function):
26 │  *
27 │  * ```ts
28 │  * class SomeDirective {
29 │  *   constructor(directive: DirectiveA) {}
30 │  *
31 │  *   static ɵdir = ɵɵdefineDirective({
32 │  *     type: SomeDirective,
33 ▶  *     factory: () => new SomeDirective(ɵɵdirectiveInject(DirectiveA))
34 │  *   });
35 │  * }
36 │  * ```
37 │  * @param token the type or token to inject
38 │  * @param flags Injection flags
39 ▶  * @returns the value from the injector or `null` when not found
40 │  *
41 │  * @codeGenApi
42 │  */
43 ▶ export function ɵɵdirectiveInject<T>(token: ProviderToken<T>): T;
44 ▶ export function ɵɵdirectiveInject<T>(token: ProviderToken<T>, flags: number): T;
````

📄 `angular/packages/core/src/render3/instructions/di.ts` L67–79 （▶ の行: 69, 72–73, 75–76）

```ts
67 │ 
68 │ /**
69 ▶  * Throws an error indicating that a factory function could not be generated by the compiler for a
70 │  * particular class.
71 │  *
72 ▶  * This instruction allows the actual error message to be optimized away when ngDevMode is turned
73 ▶  * off, saving bytes of generated code while still providing a good experience in dev mode.
74 │  *
75 ▶  * The name of the class is not mentioned here, but will be in the generated factory function name
76 ▶  * and thus in the stack trace.
77 │  *
78 │  * @codeGenApi
79 │  */
```

`ɵɵdirectiveInject` は、コンストラクタの引数で受け取る DI をファクトリ関数から呼ぶ命令です（22〜23 行目「directive・component・pipe のファクトリ用。ほかは inject を使う」）。本体（di.ts:45〜66）は[2 つのインジェクタの章](../standalone/08-standalone-providers-two-injectors.md)です。39 行目の「見つからなければ null」は、フラグに Optional があるときの話です。デモの「inject(ElementRef) のディレクティブ」では、`inject()` で書いても `ɵɵdirectiveInject(ElementRef)` が記録されました（ディレクティブを作る間は、render3/di.ts:773 で `inject` の実装がファクトリの `injectImpl`、つまりこの命令に差し替わる）。また、`output()` を持つ子コンポーネントの生成でも `ErrorHandler`（flags=8、Optional）と `DestroyRef` が引かれています。

`ɵɵinvalidFactory` は、DI できないコンストラクタのクラスにコンパイラが出すファクトリの中身です。72〜73 行目のとおり、文面は開発モードでだけ長く、本番では `'invalid'` です。

📄 `angular/packages/core/src/render3/instructions/write_to_directive_input.ts` L18–42 （▶ の行: 24, 26–27, 33–36, 38）

```ts
18 │ export function writeToDirectiveInput<T>(
19 │   def: DirectiveDef<T>,
20 │   instance: T,
21 │   publicName: string,
22 │   value: unknown,
23 │ ) {
24 ▶   const prevConsumer = setActiveConsumer(null);
25 │   try {
26 ▶     if (ngDevMode) {
27 ▶       if (!Object.hasOwn(def.inputs, publicName)) {
28 │         throw new Error(
29 │           `ASSERTION ERROR: Directive ${def.type.name} does not have an input with a public name of "${publicName}"`,
30 │         );
31 │       }
32 │ 
33 ▶       // Usually we resolve the directive instance using `LView[someIndex]` before writing to an
34 ▶       // input, however if the read happens to early, the `LView[someIndex]` might actually be a
35 ▶       // `NodeInjectorFactory`. Check for this specific case here since it can break in subtle ways.
36 ▶       if (instance instanceof NodeInjectorFactory) {
37 │         throw new Error(
38 ▶           `ASSERTION ERROR: Cannot write input to factory for type ${def.type.name}. Directive has not been created yet.`,
39 │         );
40 │       }
41 │     }
42 │ 
```

`writeToDirectiveInput` は入力に書くすべての道の出口です（呼ぶのは shared.ts の `setAllInputsForProperty` と `setDirectiveInput`、control.ts など）。24 行目で、いまの reactive consumer を外してから書きます（入力の setter の中の signal の読みを、テンプレートの依存に数えないため）。開発モードでは 27 行目で「その公開名の入力が無い」と、33〜36 行目で「LView のマスがまだ `NodeInjectorFactory`（ディレクティブが作られる前）」を assert します。後半（write\_to\_directive\_input.ts:43〜72）は[signal の input の章](../signals/12-signals-input-compile.md)です。

## 7. query・コンポーネントのインスタンス・境界・i18n の残り

📄 `angular/packages/core/src/render3/instructions/component_instance.ts` L13–24 （▶ の行: 14–16, 21）

```ts
13 │ /**
14 ▶  * Instruction that returns the component instance in which the current instruction is executing.
15 ▶  * This is a constant-time version of `nextContent` for the case where we know that we need the
16 ▶  * component instance specifically, rather than the context of a particular template.
17 │  *
18 │  * @codeGenApi
19 │  */
20 │ export function ɵɵcomponentInstance(): any {
21 ▶   const instance = getLView()[DECLARATION_COMPONENT_VIEW][CONTEXT];
22 │   ngDevMode && assertDefined(instance, 'Expected component instance to be defined');
23 │   return instance;
24 │ }
```

`ɵɵcomponentInstance` は、いまのビューを宣言したコンポーネントのインスタンスを、`ɵɵnextContext` を何段も呼ばずに 1 回で返します（21 行目、`DECLARATION_COMPONENT_VIEW` の `CONTEXT`）。15 行目の「nextContent」は「nextContext」の誤字です。デモの「@if の中の @for の track にメソッド」では、`track trackFn($index, x)` が `ɵɵrepeaterCreate(…, ɵɵcomponentInstance().trackFn, true)` になり、この命令が 1 回呼ばれました。ルートのビューの @for では `_forTrack0` という関数が作られ、この命令は呼ばれません（compiler/src/template/pipeline/src/phases/track\_fn\_optimization.ts:36〜52）。

📄 `angular/packages/core/src/render3/instructions/queries.ts` L62–71 （▶ の行: 63–64, 67–68）

```ts
62 │ 
63 ▶ /**
64 ▶  * Refreshes a query by combining matches from all active views and removing matches from deleted
65 │  * views.
66 │  *
67 ▶  * @returns `true` if a query got dirty during change detection or if this is a static query
68 ▶  * resolving in creation mode, `false` otherwise.
69 │  *
70 │  * @codeGenApi
71 │  */
```

📄 `angular/packages/core/src/render3/instructions/boundary.ts` L75–83 （▶ の行: 77–78, 80–82）

```ts
75 │ 
76 │ /**
77 ▶  * The boundary update instruction performs conditional view switching and attaches
78 ▶  * an ON_ERROR interceptor if it is rendering the primary block.
79 │  *
80 ▶  * TODO: This instruction shares a lot of view switching logic with `ɵɵconditional`.
81 ▶  * We should investigate extracting the common container management and view reconciliation
82 ▶  * logic into a shared utility function to reduce duplication.
83 │  */
```

📄 `angular/packages/core/src/render3/instructions/i18n.ts` L191–217 （▶ の行: 195, 199–202, 212, 216）

```ts
191 │ 
192 │ /**
193 │  * Handles message string post-processing for internationalization.
194 │  *
195 ▶  * Handles message string post-processing by transforming it from intermediate
196 │  * format (that might contain some markers that we need to replace) to the final
197 │  * form, consumable by i18nStart instruction. Post processing steps include:
198 │  *
199 ▶  * 1. Resolve all multi-value cases (like [�*1:1��#2:1�|�#4:1�|�5�])
200 ▶  * 2. Replace all ICU vars (like "VAR_PLURAL")
201 ▶  * 3. Replace all placeholders used inside ICUs in a form of {PLACEHOLDER}
202 ▶  * 4. Replace all ICU references with corresponding values (like �ICU_EXP_ICU_1�)
203 │  *    in case multiple ICUs have the same placeholder name
204 │  *
205 │  * @param message Raw translation string for post processing
206 │  * @param replacements Set of replacements that should be applied
207 │  *
208 │  * @returns Transformed string that can be consumed by i18nStart instruction
209 │  *
210 │  * @codeGenApi
211 │  */
212 ▶ export function ɵɵi18nPostprocess(
213 │   message: string,
214 │   replacements: {[key: string]: string | string[]} = {},
215 │ ): string {
216 ▶   return i18nPostprocess(message, replacements);
217 │ }
```

`ɵɵqueryRefresh` の文書（63〜68 行目）は「有効なビューの結果をまとめ、消えたビューの結果を外す。dirty になったか、作成モードの静的な query なら true」です（本体は[query の更新の章](../qry/05-qry-refresh-timing.md)）。`ɵɵboundaryUpdate` の 80〜82 行目の TODO は「`ɵɵconditional` とビューの切り替えの処理が重なっているので、共通にしたい」です（[第 5 回](05-inx-conditional.md)と[エラーの境界の章](../err/04-err-boundary-runtime.md)）。`ɵɵi18nPostprocess` は、翻訳の文字列の中間形（複数の値の候補・ICU の変数・ICU の中のプレースホルダー）を `i18nStart` が受け取れる形に直す関数の薄い包みです（216 行目、本体は render3/i18n/i18n\_postprocess.ts:43）。

## 8. デモ：生成された命令と動き

> **🧪 記録：@angular/core 22.2.7 で、リスナー・\[(x)\]・アロー関数・ソースの位置を動かしたとき**
>
> 記録のスクリプト ch11.mjs が、リスナーの命令、`listenToDomEvent`・`listenToOutput`、`ɵɵtwoWay*`、`ɵɵarrowFunction`、`ɵɵattachSourceLocations`、`ɵɵdirectiveInject`・`ɵɵcomponentInstance` にログポイントを置き、操作のあとのイベントの処理（`executeListenerWithErrorHandling`）も記録しました。「ソースの位置」の組だけ、別の設定でビルドしたものです。
>
> LFn は fn = input&lt;(a: number) =&gt; number&gt;() を持ち、{{ fn()(2) }} を表示する。「そのほか」の fnSame は、LFn が受け取った関数が前の段階と同じオブジェクトか。
>
> ▶ [このデモはサイトで動かせます](https://angular-deep-dive-cyan.vercel.app/chapter/inx-listener-misc)

📄 `記録のスクリプト ch11.mjs（共通部分は第 7 回の lib.mjs）`

```
// 第 11 回の記録：リスナー・[(x)]・テンプレートの中のアロー関数・ソースの位置・小さな命令
import fs from 'node:fs';
import {record, scrub} from './lib.mjs';

const probes = [
  {fn: 'ɵɵlistener', expr: `__rec('ɵɵlistener', {eventName, listenerFn: listenerFn.name, global: !!eventTargetResolver})`},
  {fn: 'ɵɵdomListener', expr: `__rec('ɵɵdomListener', {eventName, listenerFn: listenerFn.name, global: !!eventTargetResolver})`},
  {fn: 'listenerInternal', at: 'if (processOutputs) {', expr: `__rec('  listenerInternal', {eventName, tNode: __tnode(tNode).type + ' ' + tNode.value, processOutputs, outputs: JSON.stringify(tNode.outputs && tNode.outputs[eventName] || null)})`},
  {fn: 'listenToDomEvent', expr: `__rec('    listenToDomEvent', {eventName, target: eventTargetResolver ? eventTargetResolver.name : __desc(Array.isArray(lView[tNode.index]) ? lView[tNode.index][0] : lView[tNode.index])})`},
  {fn: 'listenToOutput', expr: `__rec('    listenToOutput', {directive: lView[1].data[directiveIndex].type.name, lookupName, eventName})`},
  {fn: 'ɵɵtwoWayProperty', expr: `__rec('ɵɵtwoWayProperty', {propName, value: typeof value === 'function' ? 'WritableSignal(' + value() + ')' : String(value)})`},
  {fn: 'ɵɵtwoWayBindingSet', expr: `__rec('ɵɵtwoWayBindingSet', {target: typeof target === 'function' ? 'WritableSignal(' + target() + ')' : String(target), value: String(value)})`},
  {fn: 'ɵɵtwoWayListener', expr: `__rec('ɵɵtwoWayListener', {eventName, listenerFn: listenerFn.name})`},
  {fn: 'ɵɵarrowFunction', at: 'return lView[bindingIndex] === NO_CHANGE', expr: `__rec('ɵɵarrowFunction', {slotOffset, bindingIndex: bindingIndex - 28, firstTime: lView[bindingIndex] === NO_CHANGE, factory: factory.name, factorySrc: factory.toString()})`},
  {fn: 'ɵɵattachSourceLocations', expr: `__rec('ɵɵattachSourceLocations', {templatePath, locations: JSON.stringify(locations)})`},
  {fn: 'ɵɵdirectiveInject', expr: `__rec('ɵɵdirectiveInject', {token: token && (token.name || token.toString()), flags})`},
  {fn: 'ɵɵcomponentInstance', expr: `__rec('ɵɵcomponentInstance')`},
  {fn: 'executeListenerWithErrorHandling', expr: `__rec('（イベント）executeListenerWithErrorHandling', {listener: listenerFn.name, event: e && e.type})`},
];
const after = () => ({fnSame: window.__fnCheck ? window.__fnCheck() : undefined});
const scenes = [
  {key: 'l-dom', actions: ['ボタンを押す']},
  {key: 'l-full', actions: ['ボタンを押す']},
  {key: 'l-output', actions: ['子のボタンを押す']},
  {key: 'l-global', actions: ['キーを押す']},
  {key: 'l-twoway-signal', actions: ['子の + を押す', '親の signal を変える']},
  {key: 'l-twoway-plain', actions: ['子の + を押す']},
  {key: 'l-arrow', actions: ['k を変える', 'k を変える']},
  {key: 'l-in-for', actions: ['2 つ目を押す']},
  {key: 'l-inject'},
  {key: 'l-track', actions: ['並びを変える']},
  {key: 'l-track-nested', actions: ['並びを変える']},
];
const out = await record({dist: '../app/dist/app/browser', port: 8875, probes, scenes, afterScene: after});
const out2 = await record({dist: '../app/dist-src/browser', port: 8876, probes, scenes: [{key: 'l-dom'}, {key: 'e-template-outlet'}, {key: 'l-in-for'}]});
for (const s of out2) s.key = 'src:' + s.key;
const all = [...out, ...out2];
fs.writeFileSync('ch11.json', scrub(JSON.stringify(all, null, 1)));
for (const s of all) {
  console.log('==', s.key);
  for (const st of s.steps) { console.log('#', st.label); for (const l of st.log) console.log(JSON.stringify(l)); console.log('DOM', st.dom.trim(), JSON.stringify(st.extra)); for (const c of st.console) console.log('CONSOLE', c.type, c.text.slice(0, 300)); }
  for (const src of s.sources) console.log('--', src.name, '\n' + src.text);
}

```

22.2.7 の bundle とソースの比較では、この章の関数（`ɵɵlistener`・`ɵɵdomListener`・`ɵɵtwoWay*`・`ɵɵarrowFunction`・`ɵɵattachSourceLocations`・`ɵɵcomponentInstance`・`writeToDirectiveInput` など）は、空白と enum の数値を揃えると同じでした。

## テストと直し方

- test/acceptance/listener\_spec.ts の `describe('event listeners')`（:30）が、リスナーの式（:36〜）・既定の動作の抑止（:277）・まとめ（:323）・ホストのリスナー（:736）を確かめます。
- test/acceptance/attach\_source\_locations\_spec.ts の `describe('attaching source locations')`（:26）は 3 つの it で、22〜23 行目のコメントのとおり「AOT でしか出ない」ので、命令を手で並べたテンプレート関数で試します。`it('should not overwrite a pre-existing data-ng-source-location attribute')`（:126）が 42 行目です。
- test/acceptance/integration\_spec.ts の `describe('arrow functions')`（:3688）に 12 の it があり、`it('should be able to pass arrow functions through as inputs')`（:3936）が入力に渡す場合です。ただし「変更検知をまたいで同じ関数が渡り続ける」ことを確かめる it はありません。

📄 `ターミナル（作業木で実行）`

```
cd <作業木>   # 8576f161ae4 から作った angular-fix の作業木
pnpm bazel test //packages/core/test/acceptance:acceptance \
  --nocache_test_results --test_output=all \
  '--test_arg=--filter=event listeners|attaching source locations|arrow functions'
```

📄 `出力（2026-12-05 に実行）`

```
Ran 48 of 2693 specs
48 specs, 0 failures
//packages/core/test/acceptance:acceptance                               PASSED in 1.6s
```

1. **アロー関数の同一性を固めるなら**

   integration\_spec.ts の :3936 の隣に、入力の setter で受け取った回数を数え、`detectChanges` を何回呼んでも 1 回のままで、関数の結果は最新の値になる、という it を足します。
2. **文書なら**

   listener.ts の 68 行目（`useCapture`）、component\_instance.ts の 15 行目（nextContent）です。spec は要りません。

## 聞かれそうな質問

**Q. (click) が ɵɵlistener になったり ɵɵdomListener になったりするのはなぜですか。**

コンポーネントにディレクティブの依存が無いとコンパイラが DOM だけの命令を出すからです（第 7 回）。ɵɵdomListener は output を探さず、要素か大域の相手のときだけ DOM に付けます（listener.ts:106〜117）。

**Q. 子コンポーネントの (ping) は、output と DOM のイベントのどちらを聞きますか。**

両方です。要素の上の ɵɵlistener は、まず DOM の 'ping' に付け、続いて同じ名前の output を購読します。記録では listenToDomEvent('ping') と listenToOutput(\_LChild, 'ping') の両方が呼ばれました。

**Q. テンプレートの中のアロー関数は、変更検知のたびに作り直されますか。**

作り直されません。ビューのマスが NO\_CHANGE のときだけ factory で作り、あとは同じものを返します（arrow\_function.ts:30〜32）。値は関数を呼んだときに読むので、古くはなりません。

**Q. data-ng-source-location はいつ付きますか。**

コンパイラの enableTemplateSourceLocations が真のときだけ、ビューの作成モードの最後に付きます。すでに属性がある要素には書きません（attach\_source\_locations.ts:42）。

**Q. \[(x)\] に signal と普通のプロパティを渡したとき、命令は違いますか。**

同じです。リスナーの中の ɵɵtwoWayBindingSet が実行時に signal かを見て、signal なら set して true、そうでなければ false を返し、生成コードの || の右側が代入します。

## 読み終えて

- リスナーの命令も、DOM だけの版は output と照合を省くだけで、DOM に付ける部分（listenToDomEvent と wrapListener）は共通です。
- 要素の上の (name) は、DOM のイベントと output の両方を聞きます。
- アロー関数はビューごとに 1 度だけ作られ、値は呼んだときに読まれます。
- ソースの位置・DI・query・i18n の小さな命令は、どれもコンパイラが出すかどうかを決め、実行時は薄い包みです。

---

← 前: [signal forms の control の命令：ɵɵcontrolCreate と ɵɵcontrol](10-inx-control.md)  
次: [spec と issue を読む：命令を固めているもの](12-inx-tests-issues.md) →
