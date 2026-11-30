[目次](../README.md) › [マイグレーションの読み残し：standalone・制御フロー・inject・signal の移行を行で埋める](README.md) › 第 7 回 / 全 12 回

# inject() への移行の分析：analysis.ts と internal.ts

> inject-migration/analysis.ts・internal.ts：移すクラスを選ぶ走査（import 文と移す引数のデコレーターを数えない理由）、注入できない型の確かめ（boolean・true・false・null が当たらない穴）、引数ごとの「本体で使う・super で使う・別の引数を使う」の答え（super のコールバックの中を飛ばす 3ff48b64670 の行）、spec からしか使われない内部向けの 2 つの option が初期化子をまとめる・持ち上げる判断と、壊れる並び。

angular/angular · 読了 約 12 分 · 発展 · [サイトで読む（デモが動きます）](https://angular-deep-dive-cyan.vercel.app/chapter/migx-inject-analysis)

---

この章で分かること: `ng generate @angular/core:inject` が、書き換えを始める前に「このクラスを移すか」「この引数は super に渡しているか・本体で使っているか・別の引数を使っているか」を どの関数がどう答えているかです。その答えの穴で、`boolean` の引数が `inject(boolean)` になったり、super に渡すコールバックの中の引数が初期化の前に読まれたりすることを、本物の bundle を動かして確かめます。後半は、spec からしか使われない内部向けの option（internal.ts）を読みます。

読む対象は `packages/core/schematics/ng-generate/inject-migration/` の `analysis.ts`（467 行）と `internal.ts`（403 行）、それを使う `migration.ts` の `applyInternalOnlyChanges` です。移行の全体の筋（入口・対象のクラスの条件・引数 1 つの書き換え・`@Service`）は[inject() への移行の章](../mig/13-mig-inject.md)にあり、ここでは繰り返しません。書き換えの側の残りは[次の第 8 回](08-migx-inject-rewrite.md)です。

1. [1. standalone への移行の入口](01-migx-standalone-modes.md)
2. [2. 宣言を standalone にする](02-migx-to-standalone.md)
3. [3. 要らなくなった NgModule を消す](03-migx-prune-modules.md)
4. [4. bootstrapApplication に切り替える](04-migx-standalone-bootstrap.md)
5. [5. 制御フローへの移行の解析](05-migx-control-flow-parse.md)
6. [6. @if・@for・@switch を書く](06-migx-control-flow-blocks.md)
7. **7. inject() への移行の分析**（この章）
8. [8. inject() への移行の書き換え](08-migx-inject-rewrite.md)
9. [9. signal input への移行の内側](09-migx-signal-input-internals.md)
10. [10. ngClass と ngStyle](10-migx-ngclass-ngstyle.md)
11. [11. クエリと output の移行の残り](11-migx-queries-outputs.md)
12. [12. spec と issue](12-migx-tests-issues.md)

> [!TIP]
> **新卒エンジニアへ**
>
> **パラメータプロパティ**は、`constructor(private http: HttpClient)` のように引数に `private`・`readonly` などを付けて、同じ名前のプロパティも宣言する TypeScript の書き方です。この移行は、パラメータプロパティなら「プロパティを作る」、付いていなければ「ローカル変数で足りる」と分けて考えます。

## 1. option：外から渡せる 3 つと、内部向けの 2 つ

📄 `angular/packages/core/schematics/ng-generate/inject-migration/analysis.ts` L14–24 （▶ の行: 15, 17, 20, 23）

```ts
14 │ /** Options that can be used to configure the migration. */
15 ▶ export interface MigrationOptions {
16 │   /** Whether to generate code that keeps injectors backwards compatible. */
17 ▶   backwardsCompatibleConstructors?: boolean;
18 │ 
19 │   /** Whether to migrate abstract classes. */
20 ▶   migrateAbstractClasses?: boolean;
21 │ 
22 │   /** Whether to make the return type of `@Optinal()` parameters to be non-nullable. */
23 ▶   nonNullableOptional?: boolean;
24 │ 
```

📄 `angular/packages/core/schematics/ng-generate/inject-migration/analysis.ts` L25–64 （▶ の行: 26, 42, 45, 47–48, 63）

````ts
25 │   /**
26 ▶    * Internal-only option that determines whether the migration should try to move the
27 │    * initializers of class members from the constructor back into the member itself. E.g.
28 │    *
29 │    * ```
30 │    * // Before
31 │    * private foo;
32 │    *
33 │    * constructor(@Inject(BAR) private bar: Bar) {
34 │    *   this.foo = this.bar.getValue();
35 │    * }
36 │    *
37 │    * // After
38 │    * private bar = inject(BAR);
39 │    * private foo = this.bar.getValue();
40 │    * ```
41 │    */
42 ▶   _internalCombineMemberInitializers?: boolean;
43 │ 
44 │   /**
45 ▶    * Internal-only option that determines whether the migration should
46 │    * replace constructor parameter references with `this.param` property
47 ▶    * references. Only applies to references to readonly properties in
48 ▶    * initializers.
49 │    *
50 │    * ```
51 │    * // Before
52 │    * private foo;
53 │    *
54 │    * constructor(readonly service: Service) {
55 │    *   this.foo = service.getFoo();
56 │    * }
57 │    *
58 │    * // After
59 │    * readonly service = inject(Service);
60 │    * private foo = this.service.getFoo();
61 │    * ```
62 │    */
63 ▶   _internalReplaceParameterReferencesInInitializers?: boolean;
64 │ }
````

`MigrationOptions` は analysis.ts で宣言され、analysis・internal・migration の 3 つのファイルが同じ型を受け取ります。17・20・23 行目の 3 つは schema.json にもある option で、効き方は[inject() の章](../mig/13-mig-inject.md)の 1 節の表のとおりです（20 行目の `migrateAbstractClasses` だけがこの章の分析に効きます）。22 行目のコメントの「Optinal」は綴りの誤りで、正しくは Optional です。

42 行目と 63 行目の 2 つは名前が `_internal` で始まり、schema.json にありません。26 行目のコメントは「internal-only」と書いています。それでも schema.json に `additionalProperties: false` が無いので、`runSchematic('inject-migration', {_internalCombineMemberInitializers: true})` のように渡すと index.ts の `migrate` まで届きます（spec の `runInternalMigration` はこの渡し方です。この章の記録も同じ渡し方で録りました）。47・48 行目のとおり、63 行目の option は「readonly のプロパティへの参照」で、「初期化子の中」だけに効きます。

## 2. 走査の中の引数：数えない場所と、型を見ない確かめ

📄 `angular/packages/core/schematics/ng-generate/inject-migration/analysis.ts` L127–157 （▶ の行: 130–131, 134–135, 142–143, 146–147, 150–151, 153, 155）

```ts
127 │   sourceFile.forEachChild(function walk(node) {
128 │     // Skip import declarations since they can throw off the identifier
129 │     // could below and we don't care about them in this migration.
130 ▶     if (ts.isImportDeclaration(node)) {
131 ▶       return;
132 │     }
133 │ 
134 ▶     if (ts.isParameter(node)) {
135 ▶       const closestConstructor = closestNode(node, ts.isConstructorDeclaration);
136 │ 
137 │       // Visiting the same parameters that we're about to remove can throw off the reference
138 │       // counting logic below. If we run into an initializer, we always visit its initializer
139 │       // and optionally visit the modifiers/decorators if it's not due to be deleted. Note that
140 │       // here we technically aren't dealing with the the full list of classes, but the parent class
141 │       // will have been visited by the time we reach the parameters.
142 ▶       if (node.initializer) {
143 ▶         walk(node.initializer);
144 │       }
145 │ 
146 ▶       if (
147 ▶         closestConstructor === null ||
148 │         // This is meant to avoid the case where this is a
149 │         // parameter inside a function placed in a constructor.
150 ▶         !closestConstructor.parameters.includes(node) ||
151 ▶         !classes.some((c) => c.constructor === closestConstructor)
152 │       ) {
153 ▶         node.modifiers?.forEach(walk);
154 │       }
155 ▶       return;
156 │     }
157 │ 
```

`analyzeFile` の走査の前半（101〜126 行目）と、クラスを選ぶ分岐（179〜216 行目）は[inject() の章](../mig/13-mig-inject.md)の 2 節で読みました。その間にあるのがこの 127〜157 行目で、同じ走査の中で「@angular/core から import した `Inject` などの名前が、ほかで何回使われているか」を数えるときに、数えてはいけない場所を外しています。

1. **130 行目：import 文には降りない**

   `import {Inject} from '@angular/core'` の `Inject` を数えると、どの import も「使われている」ことになるからです（128 行目のコメントの「could」は count の誤り）。
2. **142・143 行目：引数の既定値には必ず降りる**

   既定値の中の `forwardRef` などは書き換えのあとも残るので、数に入れます。
3. **146〜154 行目：移すコンストラクタの引数のデコレーターには降りない**

   151 行目の `classes.some(…)` が「このコンストラクタは移すクラスのものか」です。クラスの宣言の分岐（[inject() の章](../mig/13-mig-inject.md)の 2 節の引用）が、クラスの中に降りる前に `classes` に積むので、引数に着いた時にはもう積まれています。移すコンストラクタの引数の `@Inject(…)` は消えるので数えず、そうでない引数（150 行目、コンストラクタの中の関数の引数など）なら 153 行目で modifiers（デコレーターを含む）に降ります。
4. **155 行目：引数の名前と型には降りない**

   どちらの分岐でも、引数の名前と型注釈は見ません。型注釈の中で `Inject` などの値の名前は出てこないので、数に影響しません。

📄 `angular/packages/core/schematics/ng-generate/inject-migration/analysis.ts` L193–198 （▶ の行: 193–195, 197–198）

```ts
193 ▶       const allParamsInjectable = !!constructorNode?.parameters.every((param) => {
194 ▶         if (!param.type || !UNINJECTABLE_TYPE_KINDS.has(param.type.kind)) {
195 ▶           return true;
196 │         }
197 ▶         return getAngularDecorators(localTypeChecker, ts.getDecorators(param) || []).some(
198 ▶           (dec) => dec.name === 'Inject' || dec.name === 'Attribute',
```

クラスを選ぶ条件のうち「引数が全部注入できそうか」は、194 行目で型注釈の `kind` が `UNINJECTABLE_TYPE_KINDS`（`TrueKeyword`・`FalseKeyword`・`NumberKeyword`・`StringKeyword`・`NullKeyword`・`VoidKeyword` の 6 つ。[inject() の章](../mig/13-mig-inject.md)の 2 節の引用）に入るかを見て、入っていれば 197・198 行目で `@Inject` か `@Attribute` があるときだけ許します。ところが、TypeScript の構文木では `x: true`・`x: false`・`x: null` の型注釈は `LiteralType` のノードで、`TrueKeyword` などはその中の `literal` の側の kind です（406・407 行目のコメントがこの事情を書いています。4 節の `isNullableType` が 412 行目で `literal` を見ているのはそのためです）。手元で 22.2.7 の TypeScript（6.0.3）に `function f(x: T){}` を解析させると、次のとおりでした。

| 型注釈 | param.type.kind | 集合に入るか |
| --- | --- | --- |
| `string`・`number`・`void` | `StringKeyword`・`NumberKeyword`・`VoidKeyword` | 入る（クラスごと移さない） |
| `true`・`false`・`null` | `LiteralType`（literal が `TrueKeyword` など） | 入らない |
| `boolean` | `BooleanKeyword` | 入らない（集合に無い） |
| `undefined` | `UndefinedKeyword` | 入らない（集合に無い） |

つまり集合の `TrueKeyword`・`FalseKeyword`・`NullKeyword` の 3 つは 194 行目で一度も当たらず、`boolean` は最初から数えられていません。5 節の記録の「boolean 型」「null 型」は、クラスが選ばれて `inject(boolean)`・`inject(null)` になり、型検査で TS2693・TS2769 になります。この確かめは 7191aa6e09c（2024-11-28、#58959）で入り、spec は `string` の 1 件（spec の 1524 行目）だけです。

## 3. 引数ごとの答え：本体・super・別の引数

[inject() の章](../mig/13-mig-inject.md)の 3 節で、`migrateClass` が引数ごとに `usedInSuper`・`usedInConstructor`・`usesOtherParams` の 3 つを決めることを見ました。その 3 つを答える関数の、まだ読んでいない側を読みます。

📄 `angular/packages/core/schematics/ng-generate/inject-migration/analysis.ts` L224–257 （▶ の行: 233, 241–243, 248–249, 254–255）

```ts
224 │ /**
225 │  * Returns the parameters of a function that aren't used within its body.
226 │  * @param declaration Function in which to search for unused parameters.
227 │  * @param localTypeChecker Type checker scoped to the file in which the function was declared.
228 │  * @param removedStatements Statements that were already removed from the constructor.
229 │  */
230 │ export function getConstructorUnusedParameters(
231 │   declaration: ts.ConstructorDeclaration,
232 │   localTypeChecker: ts.TypeChecker,
233 ▶   removedStatements: Set<ts.Statement>,
234 │ ): Set<ts.Declaration> {
235 │   const accessedTopLevelParameters = new Set<ts.Declaration>();
236 │   const topLevelParameters = new Set<ts.Declaration>();
237 │   const topLevelParameterNames = new Set<string>();
238 │   const unusedParams = new Set<ts.Declaration>();
239 │ 
240 │   // Prepare the parameters for quicker checks further down.
241 ▶   for (const param of declaration.parameters) {
242 ▶     if (ts.isIdentifier(param.name)) {
243 ▶       topLevelParameters.add(param);
244 │       topLevelParameterNames.add(param.name.text);
245 │     }
246 │   }
247 │ 
248 ▶   if (!declaration.body) {
249 ▶     return topLevelParameters;
250 │   }
251 │ 
252 │   const analyze = (node: ts.Node) => {
253 │     // Don't descend into statements that were removed already.
254 ▶     if (ts.isStatement(node) && removedStatements.has(node)) {
255 ▶       return;
256 │     }
257 │ 
```

`getConstructorUnusedParameters` は「本体で使っていない引数」を返し、`usedInConstructor` はその否定です。242 行目で名前が識別子の引数だけを集めるので、`constructor({get}: HttpClient)` のような分割代入の引数は「使っていない」側に入りません（つまり必ず「使っている」扱いになります）。233 行目の `removedStatements` は、内部向けの option が先に消した文（6 節）で、254 行目でそこには降りません。248 行目は本体の無いコンストラクタですが、クラスを選ぶ条件で本体の無いものは選ばれないので、ここに来る道はありません。

📄 `angular/packages/core/schematics/ng-generate/inject-migration/analysis.ts` L309–346 （▶ の行: 321–327, 330–332, 338–341）

```ts
309 │   const usedParams = new Set<ts.ParameterDeclaration>();
310 │   const topLevelParameters = new Set<ts.ParameterDeclaration>();
311 │   const topLevelParameterNames = new Set<string>();
312 │ 
313 │   // Prepare the parameters for quicker checks further down.
314 │   for (const param of declaration.parameters) {
315 │     if (ts.isIdentifier(param.name)) {
316 │       topLevelParameters.add(param);
317 │       topLevelParameterNames.add(param.name.text);
318 │     }
319 │   }
320 │ 
321 ▶   superCall.forEachChild(function walk(node) {
322 ▶     if (ts.isIdentifier(node) && topLevelParameterNames.has(node.text)) {
323 ▶       localTypeChecker.getSymbolAtLocation(node)?.declarations?.forEach((decl) => {
324 ▶         if (ts.isParameter(decl) && topLevelParameters.has(decl)) {
325 ▶           usedParams.add(decl);
326 ▶         } else if (
327 ▶           ts.isShorthandPropertyAssignment(decl) &&
328 │           topLevelParameterNames.has(decl.name.text)
329 │         ) {
330 ▶           for (const param of topLevelParameters) {
331 ▶             if (ts.isIdentifier(param.name) && decl.name.text === param.name.text) {
332 ▶               usedParams.add(param);
333 │               break;
334 │             }
335 │           }
336 │         }
337 │       });
338 ▶       // Parameters referenced inside callbacks can be used directly
339 ▶       // within `super` so don't descend into inline functions.
340 ▶     } else if (!isInlineFunction(node)) {
341 ▶       node.forEachChild(walk);
342 │     }
343 │   });
344 │ 
345 │   return usedParams;
346 │ }
```

1. **322〜325 行目：super(…) の中の識別子を引数に結び付ける**

   型チェッカーでその識別子の宣言が引数そのものなら、super で使っている引数です。
2. **326〜336 行目：短縮のプロパティ**

   `super({service})` の `service` の宣言は `ShorthandPropertyAssignment` なので、名前で引数を探し直します（spec の 2018 行目）。
3. **338〜342 行目：インラインの関数には降りない**

   `super({callback: () => this.service.doStuff()})` の `service` は、パラメータプロパティなので型チェッカーが引数の宣言を返します。降りると「super で使う」になり、型だけのプロパティと super の前の `const` に分かれてしまいます。そうならないように、3ff48b64670（2025-03-28、#60602）が 340 行目の `!isInlineFunction(node)` を足しました（spec の 1983 行目）。

ところが 340 行目は「`this.` 経由か」を見ずに、関数の中を丸ごと飛ばします。`super(() => log)` のように**引数をそのまま**コールバックで使うと、`usedInSuper` は偽、`usedInConstructor` は真（本体の走査は関数の中にも降りる）になり、migration.ts の `handleConstructorUsage`（[inject() の章](../mig/13-mig-inject.md)の 3 節の引用の 437 行目）で `const log = this.log;` が **super の後ろ**に置かれます。親のコンストラクタがそのコールバックをすぐ呼ぶと、`const` の初期化の前に読むことになり、`ReferenceError` です（5 節の記録「super() のコールバックの中で使う」）。TypeScript は関数の中からの参照を「宣言の前の使用」として報告しないので、型検査は 0 件のままです。

📄 `angular/packages/core/schematics/ng-generate/inject-migration/analysis.ts` L354–391 （▶ の行: 360, 366, 373, 375–376, 379, 384）

```ts
354 │ export function parameterReferencesOtherParameters(
355 │   param: ts.ParameterDeclaration,
356 │   allParameters: ts.NodeArray<ts.ParameterDeclaration>,
357 │   localTypeChecker: ts.TypeChecker,
358 │ ): boolean {
359 │   // A parameter can only reference other parameters through its initializer.
360 ▶   if (!param.initializer || allParameters.length < 2) {
361 │     return false;
362 │   }
363 │ 
364 │   const paramNames = new Set<string>();
365 │   for (const current of allParameters) {
366 ▶     if (current !== param && ts.isIdentifier(current.name)) {
367 │       paramNames.add(current.name.text);
368 │     }
369 │   }
370 │ 
371 │   let result = false;
372 │   const analyze = (node: ts.Node) => {
373 ▶     if (ts.isIdentifier(node) && paramNames.has(node.text) && !isAccessedViaThis(node)) {
374 │       const symbol = localTypeChecker.getSymbolAtLocation(node);
375 ▶       const referencesOtherParam = symbol?.declarations?.some((decl) => {
376 ▶         return (allParameters as ts.NodeArray<ts.Declaration>).includes(decl);
377 │       });
378 │ 
379 ▶       if (referencesOtherParam) {
380 │         result = true;
381 │       }
382 │     }
383 │ 
384 ▶     if (!result) {
385 │       node.forEachChild(analyze);
386 │     }
387 │   };
388 │ 
389 │   analyze(param.initializer);
390 │   return result;
391 │ }
```

📄 `angular/packages/core/schematics/ng-generate/inject-migration/analysis.ts` L436–467 （▶ の行: 437, 439–441, 446, 450–453, 461, 465）

```ts
436 │ /** Checks whether an identifier is accessed through `this`, e.g. `this.<some identifier>`. */
437 ▶ export function isAccessedViaThis(node: ts.Identifier): boolean {
438 │   return (
439 ▶     ts.isPropertyAccessExpression(node.parent) &&
440 ▶     node.parent.expression.kind === ts.SyntaxKind.ThisKeyword &&
441 ▶     node.parent.name === node
442 │   );
443 │ }
444 │ 
445 │ /** Finds a `super` call inside of a specific node. */
446 ▶ function findSuperCall(root: ts.Node): ts.CallExpression | null {
447 │   let result: ts.CallExpression | null = null;
448 │ 
449 │   root.forEachChild(function find(node) {
450 ▶     if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.SuperKeyword) {
451 ▶       result = node;
452 ▶     } else if (result === null) {
453 ▶       node.forEachChild(find);
454 │     }
455 │   });
456 │ 
457 │   return result;
458 │ }
459 │ 
460 │ /** Checks whether a node is an inline function. */
461 ▶ export function isInlineFunction(
462 │   node: ts.Node,
463 │ ): node is ts.FunctionDeclaration | ts.FunctionExpression | ts.ArrowFunction {
464 │   return (
465 ▶     ts.isFunctionDeclaration(node) || ts.isFunctionExpression(node) || ts.isArrowFunction(node)
466 │   );
467 │ }
```

`parameterReferencesOtherParameters` は、360 行目で既定値が無い引数を早く外し、373 行目で `this.` 経由でない識別子だけを、376 行目で同じコンストラクタの引数の宣言に結び付けます。`isAccessedViaThis`（437〜443 行目）は「親が `this.名前` の形で、その名前の側か」です。`findSuperCall`（446〜458 行目）は最初に見つけた `super(…)` を返し、見つけたら 452 行目で降りるのをやめます。

## 4. 記録：コンストラクタの形ごとの答えと書き換え

記録のスクリプトは、npm の `@angular/core@22.2.7` の `bundles/inject-migration.cjs` を読み、末尾に `module.exports` を 1 行足して `analyzeFile`・`getConstructorUnusedParameters` などをそのまま呼びました（中身は変えていません）。同じ入力を `SchematicTestRunner` で schematic として走らせ（spec と同じ準備）、書き換え後のファイルを本物の `@angular/core` 22.2.7 の型で `strict` に検査し、一部は `Injector.create` と `runInInjectionContext` の中で実際に `new` しました。22.2.7 の bundle とこの章で引いた 8576f161ae4 のソースは、関数ごとに TypeScript で JS にして印刷し直して比べ、analysis.ts・internal.ts・migration.ts・index.ts の 47 個の関数と定数が同じでした。

> **🧪 inject-migration の分析と書き換え（22.2.7 の記録）**
>
> option `{}`。書き換えられました。
>
> 書き換え後の型検査（本物の @angular/core 22.2.7、strict）: 診断 0 → 0 件。
>
> services.ts（全部の入力が import するファイル）:
>
> ▶ [このデモはサイトで動かせます](https://angular-deep-dive-cyan.vercel.app/chapter/migx-inject-analysis)

| 入力 | 分析の答え | 書き換えの結果 |
| --- | --- | --- |
| `string` 型の引数 | 194・197 行目で外れる | クラスごと変わらない（隣の `http` も移らない） |
| `boolean`・`null` 型の引数 | 選ばれる（2 節の表） | `inject(boolean)`・`inject(null)`。型検査で TS2693・TS2769 |
| abstract・デコレーターなし | クラスを選ぶ条件（`isAbstract`・`supportsDI`）で外れる | 変わらない |
| `super(logger)` | `logger` は super で使う | super の前に `const logger = inject(Logger);` |
| `super(() => log)` | `log` は super で使わない（340 行目） | super の後ろに `const log = this.log;`。new すると `ReferenceError` |
| 既定値 `= http.base` | `url` は別の引数を使う | 型だけのプロパティと、本体の `this.url = inject(…) ?? http.base;` |
| オーバーロードのある `constructor();` | 本体のある 1 つを選ぶ | オーバーロードも消える（[第 8 回](08-migx-inject-rewrite.md)の 1 節） |

## 5. 内部向けの option：internal.ts が「初期化子にできるもの」を選ぶ

`_internalCombineMemberInitializers` は、コンストラクタの中の `this.count = this.store.select();` を、プロパティの宣言の初期化子 `private count = this.store.select();` に移します。inject() に変えると `store` がプロパティの初期化子で先に用意されるので、それを使う初期化も宣言の場所に書ける、という考えです（関数の前のコメントの例）。

📄 `angular/packages/core/schematics/ng-generate/inject-migration/internal.ts` L44–79 （▶ の行: 57–61, 63, 67, 71–72, 76–78）

```ts
44 │ export function findUninitializedPropertiesToCombine(
45 │   node: ts.ClassDeclaration,
46 │   constructor: ts.ConstructorDeclaration,
47 │   localTypeChecker: ts.TypeChecker,
48 │   options: MigrationOptions,
49 │ ): {
50 │   toCombine: CombineCandidate[];
51 │   toHoist: ts.PropertyDeclaration[];
52 │ } | null {
53 │   let toCombine: CombineCandidate[] | null = null;
54 │   let toHoist: ts.PropertyDeclaration[] = [];
55 │ 
56 │   const membersToDeclarations = new Map<string, ts.PropertyDeclaration>();
57 ▶   for (const member of node.members) {
58 ▶     if (
59 ▶       ts.isPropertyDeclaration(member) &&
60 ▶       !member.initializer &&
61 ▶       !ts.isComputedPropertyName(member.name)
62 │     ) {
63 ▶       membersToDeclarations.set(member.name.text, member);
64 │     }
65 │   }
66 │ 
67 ▶   if (membersToDeclarations.size === 0) {
68 │     return null;
69 │   }
70 │ 
71 ▶   const memberInitializers = getMemberInitializers(constructor);
72 ▶   if (memberInitializers === null) {
73 │     return null;
74 │   }
75 │ 
76 ▶   const inlinableParameters = options._internalReplaceParameterReferencesInInitializers
77 ▶     ? findInlinableParameterReferences(constructor, localTypeChecker)
78 ▶     : new Set<ts.Declaration>();
79 │ 
```

📄 `angular/packages/core/schematics/ng-generate/inject-migration/internal.ts` L80–109 （▶ の行: 81–82, 84–86, 88, 103, 108）

````ts
 80 │   for (const [name, decl] of membersToDeclarations.entries()) {
 81 ▶     if (memberInitializers.has(name)) {
 82 ▶       const initializer = memberInitializers.get(name)!;
 83 │ 
 84 ▶       if (!hasLocalReferences(initializer, constructor, inlinableParameters, localTypeChecker)) {
 85 ▶         toCombine ??= [];
 86 ▶         toCombine.push({declaration: membersToDeclarations.get(name)!, initializer});
 87 │       }
 88 ▶     } else {
 89 │       // Mark members that have no initializers and can't be combined to be hoisted above the
 90 │       // injected members. This is either a no-op or it allows us to avoid some patterns internally
 91 │       // like the following:
 92 │       // ```
 93 │       // class Foo {
 94 │       //   publicFoo: Foo;
 95 │       //   private privateFoo: Foo;
 96 │       //
 97 │       //   constructor() {
 98 │       //     this.initializePrivateFooSomehow();
 99 │       //     this.publicFoo = this.privateFoo;
100 │       //   }
101 │       // }
102 │       // ```
103 ▶       toHoist.push(decl);
104 │     }
105 │   }
106 │ 
107 │   // If no members need to be combined, none need to be hoisted either.
108 ▶   return toCombine === null ? null : {toCombine, toHoist};
109 │ }
````

1. **57〜65 行目：初期化子の無いプロパティを名前で集める**

   計算されたプロパティ名（`[key]`）は外します。1 つも無ければ 67 行目で終わりです。
2. **71 行目：コンストラクタの中の `this.x = 式;` を集める**

   下の `getMemberInitializers` です。
3. **76〜78 行目：置き換えてよい引数の集合**

   `_internalReplaceParameterReferencesInInitializers` のときだけ、`findInlinableParameterReferences` が「`this.` を付ければ読める readonly の引数」を返します。
4. **81〜87 行目：ローカルな参照が無ければ「まとめる」**

   `hasLocalReferences` が偽のものだけ `toCombine` に入れます。
5. **88〜104 行目：コンストラクタで初期化されないものは「持ち上げる」**

   inject() のプロパティより上に移します。108 行目で、まとめるものが 1 つも無ければ持ち上げもしません。

📄 `angular/packages/core/schematics/ng-generate/inject-migration/internal.ts` L202–241 （▶ の行: 210, 213–218, 226, 228, 233–234, 236）

```ts
202 │ function getMemberInitializers(constructor: ts.ConstructorDeclaration) {
203 │   let memberInitializers: Map<string, ts.Expression> | null = null;
204 │ 
205 │   if (!constructor.body) {
206 │     return memberInitializers;
207 │   }
208 │ 
209 │   // Only look at top-level constructor statements.
210 ▶   for (const node of constructor.body.statements) {
211 │     // Only look for statements in the form of `this.<name> = <expr>;` or `this[<name>] = <expr>;`.
212 │     if (
213 ▶       !ts.isExpressionStatement(node) ||
214 ▶       !ts.isBinaryExpression(node.expression) ||
215 ▶       node.expression.operatorToken.kind !== ts.SyntaxKind.EqualsToken ||
216 ▶       (!ts.isPropertyAccessExpression(node.expression.left) &&
217 ▶         !ts.isElementAccessExpression(node.expression.left)) ||
218 ▶       node.expression.left.expression.kind !== ts.SyntaxKind.ThisKeyword
219 │     ) {
220 │       continue;
221 │     }
222 │ 
223 │     let name: string | undefined;
224 │ 
225 │     if (ts.isPropertyAccessExpression(node.expression.left)) {
226 ▶       name = node.expression.left.name.text;
227 │     } else if (ts.isElementAccessExpression(node.expression.left)) {
228 ▶       name = ts.isStringLiteralLike(node.expression.left.argumentExpression)
229 │         ? node.expression.left.argumentExpression.text
230 │         : undefined;
231 │     }
232 │ 
233 ▶     // If the member is initialized multiple times, take the first one.
234 ▶     if (name && (!memberInitializers || !memberInitializers.has(name))) {
235 │       memberInitializers = memberInitializers || new Map();
236 ▶       memberInitializers.set(name, node.expression.right);
237 │     }
238 │   }
239 │ 
240 │   return memberInitializers;
241 │ }
```

210 行目のとおり、見るのは本体の一番上の文だけです（`if` の中の代入は数えません。spec の 2344 行目）。213〜218 行目で `this.x = …` と `this['x'] = …` の形に絞り、233・234 行目で同じ名前の 2 回目以降は無視します（spec の 2304 行目）。

📄 `angular/packages/core/schematics/ng-generate/inject-migration/internal.ts` L336–375 （▶ の行: 353–355, 360–364, 367–368）

````ts
336 │   const sourceFile = root.getSourceFile();
337 │   let hasLocalRefs = false;
338 │ 
339 │   const walk = (node: ts.Node) => {
340 │     // Stop searching if we know that it has local references.
341 │     if (hasLocalRefs) {
342 │       return;
343 │     }
344 │ 
345 │     // Skip identifiers that are accessed via `this` since they're accessing class members
346 │     // that aren't local to the constructor. This is here primarily to catch cases like this
347 │     // where `foo` is defined inside the constructor, but is a class member:
348 │     // ```
349 │     // constructor(private foo: Foo) {
350 │     //   this.bar = this.foo.getFoo();
351 │     // }
352 │     // ```
353 ▶     if (ts.isIdentifier(node) && !isAccessedViaThis(node)) {
354 ▶       const declarations = localTypeChecker.getSymbolAtLocation(node)?.declarations;
355 ▶       const isReferencingLocalSymbol = declarations?.some(
356 │         (decl) =>
357 │           // The source file check is a bit redundant since the type checker
358 │           // is local to the file, but it's inexpensive and it can prevent
359 │           // bugs in the future if we decide to use a full type checker.
360 ▶           !allowedParameters.has(decl) &&
361 ▶           decl.getSourceFile() === sourceFile &&
362 ▶           decl.getStart() >= constructor.getStart() &&
363 ▶           decl.getEnd() <= constructor.getEnd() &&
364 ▶           !isInsideInlineFunction(decl, constructor),
365 │       );
366 │ 
367 ▶       if (isReferencingLocalSymbol) {
368 ▶         hasLocalRefs = true;
369 │       }
370 │     }
371 │ 
372 │     if (!hasLocalRefs) {
373 │       node.forEachChild(walk);
374 │     }
375 │   };
````

📄 `angular/packages/core/schematics/ng-generate/inject-migration/internal.ts` L283–322 （▶ の行: 293–295, 307, 310–312, 320）

```ts
283 │ /**
284 │  * Finds constructor parameter references which can be inlined as `this.prop`.
285 │  * - prop must be a readonly property
286 │  * - the reference can't be in a nested function where `this` might refer
287 │  *   to something else
288 │  */
289 │ function findInlinableParameterReferences(
290 │   constructorDeclaration: ts.ConstructorDeclaration,
291 │   localTypeChecker: ts.TypeChecker,
292 │ ): Set<ts.Declaration> {
293 ▶   const eligibleProperties = constructorDeclaration.parameters.filter(
294 ▶     (p) =>
295 ▶       ts.isIdentifier(p.name) && p.modifiers?.some((s) => s.kind === ts.SyntaxKind.ReadonlyKeyword),
296 │   );
297 │   const eligibleNames = new Set(eligibleProperties.map((p) => (p.name as ts.Identifier).text));
298 │   const eligiblePropertiesSet: Set<ts.Declaration> = new Set(eligibleProperties);
299 │ 
300 │   function walk(node: ts.Node, canReferenceThis: boolean) {
301 │     const property = getIdentifierReferencingProperty(
302 │       node,
303 │       localTypeChecker,
304 │       eligibleNames,
305 │       eligiblePropertiesSet,
306 │     );
307 ▶     if (property && !canReferenceThis) {
308 │       // The property is referenced in a nested context where
309 │       // we can't use `this`, so we can't inline it.
310 ▶       eligiblePropertiesSet.delete(property);
311 ▶     } else if (introducesNewThisScope(node)) {
312 ▶       canReferenceThis = false;
313 │     }
314 │ 
315 │     ts.forEachChild(node, (child) => {
316 │       walk(child, canReferenceThis);
317 │     });
318 │   }
319 │ 
320 ▶   walk(constructorDeclaration, true);
321 │   return eligiblePropertiesSet;
322 │ }
```

`hasLocalReferences` は、初期化子の中の識別子のうち `this.` 経由でないものの宣言が、コンストラクタの範囲（362・363 行目）にあるかを見ます。コンストラクタの引数もその範囲なので、`this.count = store.select();` の `store` は「ローカル」で、まとめられません。360 行目の `allowedParameters` が、その例外です。`findInlinableParameterReferences` は 293〜295 行目で readonly の引数を集め、311・312 行目で `function`・メソッド・クラス（`this` が変わるもの）の中に入ったら、そこで見つけた引数を 310 行目で外します。アロー関数は `this` を変えないので外しません。

## 6. まとめて書く：初期化の順と、壊れる並び

📄 `angular/packages/core/schematics/ng-generate/inject-migration/migration.ts` L960–999 （▶ の行: 960, 964, 969–970, 977, 979–980, 982, 995–997）

```ts
960 ▶   if (result === null) {
961 │     return;
962 │   }
963 │ 
964 ▶   const preserveInitOrder = shouldCombineInInitializationOrder(result.toCombine, constructor);
965 │ 
966 │   // Sort the combined members based on the declaration order of their initializers, only if
967 │   // we've determined that would be safe. Note that `Array.prototype.sort` is in-place so we
968 │   // can just call it conditionally here.
969 ▶   if (preserveInitOrder) {
970 ▶     result.toCombine.sort((a, b) => a.initializer.getStart() - b.initializer.getStart());
971 │   }
972 │ 
973 │   result.toCombine.forEach(({declaration, initializer}) => {
974 │     const initializerStatement = closestNode(initializer, ts.isStatement);
975 │ 
976 │     // Strip comments if we are just going modify the node in-place.
977 ▶     const modifiers = preserveInitOrder
978 │       ? declaration.modifiers
979 ▶       : cloneModifiers(declaration.modifiers);
980 ▶     const name = preserveInitOrder ? declaration.name : cloneName(declaration.name);
981 │ 
982 ▶     const newProperty = ts.factory.createPropertyDeclaration(
983 │       modifiers,
984 │       name,
985 │       declaration.questionToken,
986 │       declaration.type,
987 │       undefined,
988 │     );
989 │ 
990 │     const propText = printer.printNode(
991 │       ts.EmitHint.Unspecified,
992 │       newProperty,
993 │       declaration.getSourceFile(),
994 │     );
995 ▶     const initializerText = replaceParameterReferencesInInitializer(
996 ▶       initializer,
997 ▶       constructor,
998 │       localTypeChecker,
999 │     );
```

📄 `angular/packages/core/schematics/ng-generate/inject-migration/migration.ts` L1000–1036 （▶ の行: 1000, 1004–1005, 1007, 1010–1011, 1014, 1020–1021, 1026, 1029, 1035）

```ts
1000 ▶     const withInitializer = `${propText.slice(0, -1)} = ${initializerText};`;
1001 │ 
1002 │     // If the initialization order is being preserved, we have to remove the original
1003 │     // declaration and re-declare it. Otherwise we can do the replacement in-place.
1004 ▶     if (preserveInitOrder) {
1005 ▶       tracker.removeNode(declaration, true);
1006 │       removedMembers.add(declaration);
1007 ▶       afterInjectCalls.push(memberIndentation + withInitializer);
1008 │     } else {
1009 │       const sourceFile = declaration.getSourceFile();
1010 ▶       tracker.replaceText(
1011 ▶         sourceFile,
1012 │         declaration.getStart(),
1013 │         declaration.getWidth(),
1014 ▶         withInitializer,
1015 │       );
1016 │     }
1017 │ 
1018 │     // This should always be defined, but null check it just in case.
1019 │     if (initializerStatement) {
1020 ▶       tracker.removeNode(initializerStatement, true);
1021 ▶       removedStatements.add(initializerStatement);
1022 │     }
1023 │   });
1024 │ 
1025 │   result.toHoist.forEach((decl) => {
1026 ▶     prependToClass.push(
1027 │       memberIndentation + printer.printNode(ts.EmitHint.Unspecified, decl, decl.getSourceFile()),
1028 │     );
1029 ▶     tracker.removeNode(decl, true);
1030 │     removedMembers.add(decl);
1031 │   });
1032 │ 
1033 │   // If we added any hoisted properties, separate them visually with a new line.
1034 │   if (prependToClass.length > 0) {
1035 ▶     prependToClass.push('');
1036 │   }
```

📄 `angular/packages/core/schematics/ng-generate/inject-migration/migration.ts` L1039–1075 （▶ の行: 1046, 1050–1051, 1055, 1058, 1065, 1067, 1074）

```ts
1039 │ function replaceParameterReferencesInInitializer(
1040 │   initializer: ts.Expression,
1041 │   constructor: ts.ConstructorDeclaration,
1042 │   localTypeChecker: ts.TypeChecker,
1043 │ ): string {
1044 │   // 1. Collect the locations of identifier nodes that reference constructor parameters.
1045 │   // 2. Add `this.` to those locations.
1046 ▶   const insertLocations = [0];
1047 │ 
1048 │   function walk(node: ts.Node) {
1049 │     if (
1050 ▶       ts.isIdentifier(node) &&
1051 ▶       !(ts.isPropertyAccessExpression(node.parent) && node === node.parent.name) &&
1052 │       localTypeChecker
1053 │         .getSymbolAtLocation(node)
1054 │         ?.declarations?.some((decl) =>
1055 ▶           constructor.parameters.includes(decl as ts.ParameterDeclaration),
1056 │         )
1057 │     ) {
1058 ▶       insertLocations.push(node.getStart() - initializer.getStart());
1059 │     }
1060 │     ts.forEachChild(node, walk);
1061 │   }
1062 │   walk(initializer);
1063 │ 
1064 │   const initializerText = initializer.getText();
1065 ▶   insertLocations.push(initializerText.length);
1066 │ 
1067 ▶   insertLocations.sort((a, b) => a - b);
1068 │ 
1069 │   const result: string[] = [];
1070 │   for (let i = 0; i < insertLocations.length - 1; i++) {
1071 │     result.push(initializerText.slice(insertLocations[i], insertLocations[i + 1]));
1072 │   }
1073 │ 
1074 ▶   return result.join('this.');
1075 │ }
```

📄 `angular/packages/core/schematics/ng-generate/inject-migration/migration.ts` L56–77 （▶ の行: 56–60, 62–63）

```ts
56 ▶     const memberIndentation = getLeadingLineWhitespaceOfNode(node.members[0]);
57 ▶     const prependToClass: string[] = [];
58 ▶     const afterInjectCalls: string[] = [];
59 ▶     const removedStatements = new Set<ts.Statement>();
60 ▶     const removedMembers = new Set<ts.ClassElement>();
61 │ 
62 ▶     if (options._internalCombineMemberInitializers) {
63 ▶       applyInternalOnlyChanges(
64 │         node,
65 │         constructor,
66 │         localTypeChecker,
67 │         tracker,
68 │         printer,
69 │         removedStatements,
70 │         removedMembers,
71 │         prependToClass,
72 │         afterInjectCalls,
73 │         memberIndentation,
74 │         options,
75 │       );
76 │     }
77 │ 
```

migration.ts の `migrateFile` は、クラスごとに 57〜60 行目の 4 つの入れ物を作り、62 行目の option のときだけ `migrateClass` の前に `applyInternalOnlyChanges` を呼びます。4 つの入れ物は `migrateClass` にもそのまま渡ります。消した文は `removedStatements` に入り（1021 行目）、3 節の `getConstructorUnusedParameters` はそこに降りません。1000 行目で初期化子を `= 式;` の形で宣言に足し、1074 行目は引数への参照の前に `this.` を挟みます（1051 行目で `a.b` の `b` の側は外します）。

📄 `angular/packages/core/schematics/ng-generate/inject-migration/internal.ts` L147–186 （▶ の行: 154–156, 162–164, 171–175, 186）

```ts
147 │   let combinedMemberReferenceCount = 0;
148 │   let otherMemberReferenceCount = 0;
149 │   const injectedMemberNames = new Set<string>();
150 │   const combinedMemberNames = new Set<string>();
151 │ 
152 │   // Collect the name of constructor parameters that declare new properties.
153 │   // These can be ignored since they'll be hoisted above other properties.
154 ▶   constructor.parameters.forEach((param) => {
155 ▶     if (parameterDeclaresProperty(param) && ts.isIdentifier(param.name)) {
156 ▶       injectedMemberNames.add(param.name.text);
157 │     }
158 │   });
159 │ 
160 │   // Collect the names of the properties being combined. We should only reorder
161 │   // the properties if at least one of them refers to another one.
162 ▶   toCombine.forEach(({declaration: {name}}) => {
163 ▶     if (ts.isStringLiteralLike(name) || ts.isIdentifier(name)) {
164 ▶       combinedMemberNames.add(name.text);
165 │     }
166 │   });
167 │ 
168 │   // Visit all the initializers and check all the property reads in the form of `this.<name>`.
169 │   // Skip over the ones referring to injected parameters since they're going to be hoisted.
170 │   const walkInitializer = (node: ts.Node) => {
171 ▶     if (ts.isPropertyAccessExpression(node) && node.expression.kind === ts.SyntaxKind.ThisKeyword) {
172 ▶       if (combinedMemberNames.has(node.name.text)) {
173 ▶         combinedMemberReferenceCount++;
174 ▶       } else if (!injectedMemberNames.has(node.name.text)) {
175 ▶         otherMemberReferenceCount++;
176 │       }
177 │     }
178 │ 
179 │     node.forEachChild(walkInitializer);
180 │   };
181 │   toCombine.forEach((candidate) => walkInitializer(candidate.initializer));
182 │ 
183 │   // If at the end there is at least one reference between a combined member and another,
184 │   // and there are no references to any other class members, we can safely reorder the
185 │   // properties based on how they were initialized.
186 ▶   return combinedMemberReferenceCount > 0 && otherMemberReferenceCount === 0;
```

並べ替えるかどうかは `shouldCombineInInitializationOrder` が決めます。まとめる初期化子の中の `this.名前` を数え、まとめるもの同士の参照があり（173 行目）、それ以外のメンバーへの参照（175 行目）が 0 のときだけ、初期化子の順（970 行目）に並べ直して宣言し直します（1005〜1007 行目）。そうでなければ 1010 行目でその場の宣言に初期化子を足します。このとき、初期化子が読むメンバーが「まとめられずにコンストラクタに残ったもの」だと、プロパティの初期化子はコンストラクタの本体より先に走るので、読む時にはまだ `undefined` です。5 節の記録の「内部向けの option」の「別のメンバーを読む（宣言が前・後ろ）」がこの形で、`this.client = http;` は引数 `http` を使うので 84 行目でまとめられず、`url` だけが宣言の場所に移り、`new` すると `TypeError` になりました。spec の 2790 行目の it も同じ形（`serviceId` の初期化子が、まだ初期化されない `service` を読む）を期待値として固めています。

## テストと直し方

| spec（test/inject\_migration\_spec.ts） | 固めているもの |
| --- | --- |
| `should not migrate classes decorated with a non-Angular decorator`（507） | 182 行目の条件 |
| `should not migrate abstract classes by default`（1214）・`should be able to opt into migrating abstract classes`（1232） | 208 行目と 20 行目の option |
| `should not migrate class that has un-injectable parameters`（1524） | 193〜200 行目。`string` の 1 件だけ |
| `should handle initializers referencing other parameters`（1792）・`…through "this"`（1828） | `parameterReferencesOtherParameters` の 360・373 行目 |
| ``should handle parameter referenced through `this` inside a callback within super()``（1983）・`should handle super parameter used in shorthand assignment`（2018） | 340 行目と 326〜336 行目 |
| `describe('internal-only behavior')`（2093）の 21 件。2103・2181・2304・2344・2555・2749・2790・2952・3035 行目など | internal.ts と `applyInternalOnlyChanges` |

📄 `走らせたコマンドと結果`

```
$ cd ~/angular-research/angular   # 8576f161ae4、読むだけ
$ pnpm bazel test //packages/core/schematics/test:test --nocache_test_results --test_output=all \
    "--test_arg=--filter=^inject migration "
（16 の shard の合計）85 specs, 0 failures
//packages/core/schematics/test:test                                     PASSED in 4.5s
# it は 82 個。'Directive'・'Component'・'Pipe'・'NgModule' の forEach（63 行目）で 1 個が 4 個になり、85。
```

直すとしたら、次の 2 か所です。どちらも 22.2.7 の bundle の写しに同じ修正を当て、記録の入力と spec の 1983・2018・1524 行目の入力を走らせて確かめました（下の結果）。

- **analysis.ts の 194 行目と `UNINJECTABLE_TYPE_KINDS`**: `LiteralType` なら `param.type.literal.kind` を見て、集合に `BooleanKeyword` を足します。spec は 1524 行目の隣に `boolean`・`null` の引数の it を足します。
- **analysis.ts の `getSuperParameters`（322・340 行目）**: インラインの関数を丸ごと飛ばす代わりに、322 行目で `!isAccessedViaThis(node)` の識別子だけを数え、関数の中にも降ります。`this.service` は数えず（1983 行目の期待のまま）、裸の `log` は「super で使う」になります。spec は 1983 行目の隣に `super(() => service)` の it を足します。

📄 `bundle の写しに修正を当てた結果（記録の入力）`

```
# 22.2.7 の bundle（super() のコールバックの中で裸の引数を使う）
export class ChildComponent extends CallbackBase {
  private log = inject(Logger);

  constructor() {
    super(() => log);

    const log = this.log;        // 親がすぐ呼ぶと ReferenceError
  }
}

# 写しに 2 か所の修正を当てた bundle
export class ChildComponent extends CallbackBase {
  private log: Logger;

  constructor() {
    const log = inject(Logger);

    super(() => log);

    this.log = log;
  }
}

# spec の 1983 行目の入力（super(() => this.service)）: どちらも private service = inject(Logger); のまま
# spec の 2018 行目の入力（super({service})）: どちらも const service = inject(Logger); と this.service = service;
# boolean・null の引数: 修正後はクラスごと変わらない（string と同じ）
```

6 節の並びは内部向けの option だけの話で、外から渡す option には出てきません。直すなら `findUninitializedPropertiesToCombine` の 84 行目で、まとめない（コンストラクタに残る）メンバーを読む初期化子もまとめない、という条件になり、spec の 2790 行目の期待値が変わります。

## 聞かれそうな質問

**Q. string の引数があるとクラスごと移さないのに、boolean の引数は移すのはなぜ？**

`UNINJECTABLE_TYPE_KINDS` に `BooleanKeyword` が無く、`true`・`false`・`null` は `LiteralType` のノードなので 194 行目の `param.type.kind` と合わないからです。結果は `inject(boolean)` で、型検査で TS2693 になります（4 節の記録）。

**Q. super(() =&gt; this.service) と super(() =&gt; service) で結果が違うのは？**

どちらも 340 行目でコールバックの中に降りないので「super で使わない」です。`this.service` はプロパティの初期化子で用意されるので問題ありませんが、裸の `service` は本体の走査では「使う」なので、super の後ろに `const service = this.service;` が置かれ、親がすぐ呼ぶと `ReferenceError` です。

**Q. \_internalCombineMemberInitializers は ng generate から使える？**

schema.json には無く、プロンプトにも出ませんが、schema が追加のプロパティを禁じていないので、`runSchematic` に渡せば効きます（1 節）。名前と 26 行目のコメントのとおり内部向けで、6 節のように壊れる並びを残します。

**Q. 分割代入の引数 constructor({get}: HttpClient) は「本体で使っていない」と判定される？**

されません。242 行目で識別子の名前の引数だけを集めるので、分割代入の引数は「使っていない」集合に入らず、`usedInConstructor` は常に真です。書き換えの側は[第 8 回](08-migx-inject-rewrite.md)の 3 節です。

**Q. this.count = store.select() が初期化子にまとまらないのは？**

`store` の宣言（引数）がコンストラクタの範囲にあるので、`hasLocalReferences`（362・363 行目）が「ローカル」と答えるからです。`_internalReplaceParameterReferencesInInitializers` を足し、`store` が readonly なら 360 行目の例外になり、1074 行目で `this.store.select()` に変えてまとめます。

## 読み終えて

- analysis.ts は型チェッカーを 1 ファイルに閉じて使うので、クラスの選び方も引数の答えも「構文の形」で決まり、型の中身は見ません。
- 「注入できない型」の集合は `string`・`number`・`void` にしか当たらず、`boolean`・`null` の引数は `inject(boolean)` などの壊れた行になります。
- super のコールバックの中に降りない 340 行目は `this.` 経由の参照のための修正で、裸の引数を使うと `const` が super の後ろに置かれます。
- 内部向けの 2 つの option は internal.ts で「初期化子にまとめるもの・持ち上げるもの」を選び、まとめないメンバーを読む初期化子は初期化の前に走ります。

---

← 前: [@if・@for・@switch を書く：ifs・fors・switches・cases](06-migx-control-flow-blocks.md)  
次: [inject() への移行の書き換え：migration.ts](08-migx-inject-rewrite.md) →
