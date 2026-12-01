[目次](../README.md) › [デコレーターの解析の読み残し：@Component・@Directive・@NgModule・@Injectable の handler を行で埋める](README.md) › 第 8 回 / 全 12 回

# @NgModule を読む：NgModuleDecoratorHandler.analyze

> ng\_module/src/handler.ts の analyze の残り：resolveTypeList が配列・入れ子・参照・評価できない値を分ける規則、imports を外の要素ごとに評価し直す組（ɵinj 用）、.d.ts のクラスを宣言したときの打ち切り（NG6001）、local のコンパイルで足す import、forwardRef の印と remote scoping、NgModuleAnalysis の形。

angular/angular · 読了 約 13 分 · 発展 · [サイトで読む（デモが動きます）](https://angular-deep-dive-cyan.vercel.app/chapter/anx-ngmodule-analyze)

---

`@NgModule` の付いたクラスを ngtsc が読む `NgModuleDecoratorHandler.analyze` の、まだ引かれていない行を読みます。フィールドを読む順と Global / Local の分かれ方は[NgModule の AOT 出力の章](../ngmodule/03-ngmodule-aot-output.md)で読んだので、この章はその間にある判断です。`resolveTypeList` が配列・入れ子・参照・評価できない値をどう分けるか、`imports` を「書いた式ごと」にもう一度評価する理由、.d.ts のクラスを宣言したときの早い打ち切り、local のコンパイルで足す import、そして resolve に渡す `NgModuleAnalysis` の形です。

読む対象は `packages/compiler-cli/src/ngtsc/annotations/ng_module/src/handler.ts` です。引用は 8576f161ae4（22.2.0-next.7）、記録は npm の @angular/compiler-cli 22.2.7 です。タグ v22.2.7 との差はこのファイルでは 2 か所（import に `DYNAMIC_TYPE` を足し、remote scoping の関数に戻り値の型を付ける）で、analyze の行は同じです。

1. [1. @Component を読む](01-anx-component-analyze.md)
2. [2. コンポーネントを解決して書き出す](02-anx-component-resolve.md)
3. [3. templateUrl と styleUrls を読む](03-anx-component-resources.md)
4. [4. @Directive の共通の解析（1）](04-anx-directive-shared-host.md)
5. [5. @Directive の共通の解析（2）](05-anx-directive-shared-io.md)
6. [6. 関数で書く API を見つける](06-anx-signal-apis.md)
7. [7. DirectiveDecoratorHandler の残り](07-anx-directive-handler-rest.md)
8. **8. @NgModule を読む**（この章）
9. [9. NgModule を解決して書き出す](09-anx-ngmodule-resolve.md)
10. [10. @Injectable と @Pipe と @Service](10-anx-injectable-pipe.md)
11. [11. handler が共有する道具と診断](11-anx-common-tools.md)
12. [12. spec と issue](12-anx-tests-issues.md)

> [!TIP]
> **新卒エンジニアへ**
>
> **静的な評価**（`PartialEvaluator`）は、TypeScript の式を実行せずに「分かる範囲で」値にする仕組みです。クラスへの参照は `Reference`、分からない値は `DynamicValue`、関数の呼び出しを特別に解いた値は `SyntheticValue` になります（[静的な評価の章](../ngtsc/05-ngtsc-partial-evaluator.md)）。この章の判断は、ほとんどがこの 3 つの見分けです。

## 1. analyze が作るものと、handler に渡される option

📄 `angular/packages/compiler-cli/src/ngtsc/annotations/ng_module/src/handler.ts` L120–143 （▶ の行: 121–123, 125–126, 128–129, 135, 137, 142）

```ts
120 │ export interface NgModuleAnalysis {
121 ▶   mod: R3NgModuleMetadata;
122 ▶   inj: R3InjectorMetadata;
123 ▶   fac: R3FactoryMetadata;
124 │   classMetadata: R3ClassMetadata | null;
125 ▶   declarations: Reference<ClassDeclaration>[];
126 ▶   rawDeclarations: ts.Expression | null;
127 │   schemas: SchemaMetadata[];
128 ▶   imports: TopLevelImportedExpression[];
129 ▶   importRefs: Reference<ClassDeclaration>[];
130 │   rawImports: ts.Expression | null;
131 │   exports: Reference<ClassDeclaration>[];
132 │   rawExports: ts.Expression | null;
133 │   id: Expression | null;
134 │   factorySymbolName: string;
135 ▶   providersRequiringFactory: Set<Reference<ClassDeclaration>> | null;
136 │   providers: ts.Expression | null;
137 ▶   remoteScopesMayRequireCycleProtection: boolean;
138 │   decorator: ts.Decorator | null;
139 │ }
140 │ 
141 │ export interface NgModuleResolution {
142 ▶   injectorImports: Expression[];
143 │ }
```

`NgModuleAnalysis` は 3 つの定義の材料を別々に持ちます。121 行目 `mod` は ɵmod、122 行目 `inj` は ɵinj、123 行目 `fac` は ɵfac の材料です。同じ `imports` が 2 つの形で入っているのに注意します。128 行目 `imports` は「書いた式ごとの組」（4 節）、129 行目 `importRefs` は平らにしたクラスの参照の列です。125・126 行目のように、解いた参照と元の式（`raw*`）を並べて持つのは、resolve の診断で「どこに書いたか」を指すためです。142 行目の `NgModuleResolution` は resolve の答えで、ɵinj の `imports` に実際に書く式の列だけです（[第 9 回](09-anx-ngmodule-resolve.md)）。

📄 `angular/packages/compiler-cli/src/ngtsc/annotations/ng_module/src/handler.ts` L276–297 （▶ の行: 283, 288, 292–294, 296）

```ts
276 │   constructor(
277 │     private reflector: ReflectionHost,
278 │     private evaluator: PartialEvaluator,
279 │     private metaReader: MetadataReader,
280 │     private metaRegistry: MetadataRegistry,
281 │     private scopeRegistry: LocalModuleScopeRegistry,
282 │     private referencesRegistry: ReferencesRegistry,
283 ▶     private exportedProviderStatusResolver: ExportedProviderStatusResolver,
284 │     private semanticDepGraphUpdater: SemanticDepGraphUpdater | null,
285 │     private isCore: boolean,
286 │     private refEmitter: ReferenceEmitter,
287 │     private annotateForClosureCompiler: boolean,
288 ▶     private onlyPublishPublicTypings: boolean,
289 │     private injectableRegistry: InjectableClassRegistry,
290 │     private perf: PerfRecorder,
291 │     private includeClassMetadata: boolean,
292 ▶     private includeSelectorScope: boolean,
293 ▶     private readonly compilationMode: CompilationMode,
294 ▶     private readonly localCompilationExtraImportsTracker: LocalCompilationExtraImportsTracker | null,
295 │     private readonly jitDeclarationRegistry: JitDeclarationRegistry,
296 ▶     private readonly emitDeclarationOnly: boolean,
297 │   ) {}
```

コンストラクタの 20 個の引数のうち、この章と次の章の分かれ道になるのは次のものです。283 行目 `exportedProviderStatusResolver`（standalone のコンポーネントが providers を持ち込むかの判定。第 9 回）、288 行目 `onlyPublishPublicTypings`（.d.ts に export したものだけを書くか。3 節）、292 行目 `includeSelectorScope`（`ɵɵsetNgModuleScope` を出すか）、293 行目 `compilationMode`、294 行目 `localCompilationExtraImportsTracker`（local のときだけ。5 節）、296 行目 `emitDeclarationOnly`（2 節）です。

## 2. 入口の 3 つの打ち切り

📄 `angular/packages/compiler-cli/src/ngtsc/annotations/ng_module/src/handler.ts` L321–335 （▶ の行: 325, 327–330）

```ts
321 │   analyze(
322 │     node: ClassDeclaration,
323 │     decorator: Readonly<Decorator>,
324 │   ): AnalysisOutput<NgModuleAnalysis> {
325 ▶     this.perf.eventCount(PerfEvent.AnalyzeNgModule);
326 │ 
327 ▶     const name = node.name.text;
328 ▶     if (decorator.args === null || decorator.args.length > 1) {
329 ▶       throw new FatalDiagnosticError(
330 ▶         ErrorCode.DECORATOR_ARITY_WRONG,
331 │         decorator.node,
332 │         `Incorrect number of arguments to @NgModule decorator`,
333 │       );
334 │     }
335 │ 
```

328 行目、`decorator.args` が `null`（`@NgModule` と括弧なしで書いた）か、引数が 2 つ以上なら、329〜333 行目で `DECORATOR_ARITY_WRONG`（NG1002）の `FatalDiagnosticError` を投げます。投げた例外は `TraitCompiler` が診断に変え、このクラスの解析は無くなります（[解析の章](../ngtsc/07-ngtsc-trait-analyze.md)）。引数なしの `@NgModule()` を空のオブジェクトとみなす続きの行と、`jit: true` での打ち切りは[NgModule の AOT 出力の章](../ngmodule/03-ngmodule-aot-output.md)の 1 節です。

📄 `angular/packages/compiler-cli/src/ngtsc/annotations/ng_module/src/handler.ts` L357–371 （▶ の行: 362–363, 366–369）

```ts
357 │ 
358 │     // In declaration-only emission the `declarations`/`imports`/`exports` arrays are emitted via a
359 │     // purely syntactic transform - we don't attempt static resolution at all (that machinery is
360 │     // only needed for the regular emit path) and produce the `Isolated` metadata kind directly
361 │     // from the raw decorator expressions.
362 ▶     if (this.emitDeclarationOnly) {
363 ▶       return this.analyzeForDeclarationOnly(node, name, ngModule, decorator);
364 │     }
365 │ 
366 ▶     const forwardRefResolver = createForwardRefResolver(this.isCore);
367 ▶     const moduleResolvers = combineResolvers([
368 ▶       createModuleWithProvidersResolver(this.reflector, this.isCore),
369 ▶       forwardRefResolver,
370 │     ]);
371 │ 
```

362〜364 行目、`emitDeclarationOnly`（.d.ts だけを速く作る実験的な mode）なら、ここで別の関数に分かれ、静的な評価をしません。その中身と出力は[第 9 回](09-anx-ngmodule-resolve.md)で読みます。366〜370 行目で、このあと使う 2 種類の「解き方」を作ります。`forwardRefResolver` は `forwardRef(() => X)` を `X` に、`moduleResolvers` はそれに加えて `ModuleWithProviders` を返す関数の呼び出しも解きます。declarations と bootstrap には前者、imports と exports には後者を使います（`Lib.forRoot()` を書けるのは imports と exports だけ、ということです）。

📄 `angular/packages/compiler-cli/src/ngtsc/annotations/ng_module/src/handler.ts` L394–409 （▶ の行: 394, 396, 398–399, 406–407）

```ts
394 ▶           diagnostics.push(
395 │             makeDiagnostic(
396 ▶               ErrorCode.NGMODULE_INVALID_DECLARATION,
397 │               errorNode,
398 ▶               `Cannot declare '${ref.node.name.text}' in an NgModule as it's not a part of the current compilation.`,
399 ▶               [makeRelatedInformation(ref.node.name, `'${ref.node.name.text}' is declared here.`)],
400 │             ),
401 │           );
402 │         }
403 │       }
404 │     }
405 │ 
406 ▶     if (diagnostics.length > 0) {
407 ▶       return {diagnostics};
408 │     }
409 │ 
```

declarations に .d.ts のクラス（ほかのパッケージのもの）を書くと、396 行目の `NGMODULE_INVALID_DECLARATION`（NG6001）になり、399 行目で「ここで宣言されている」という関連情報を付けます。406〜408 行目、診断が 1 つでもあれば **analysis を返さずに**終わります。デモの「.d.ts のクラスを declarations に」で、`AppModule` に ɵmod も ɵinj も付かず、デコレーターが `__decorate` のまま残るのはそのためです。同じ打ち切りは imports 以降にはありません。それらの誤りは resolve でスコープを作るときに出ます。

## 3. resolveTypeList：配列を参照の列にする

📄 `angular/packages/compiler-cli/src/ngtsc/annotations/ng_module/src/handler.ts` L1222–1256 （▶ の行: 1225, 1230–1231, 1241–1242, 1250, 1253）

```ts
1222 │   /**
1223 │    * Compute a list of `Reference`s from a resolved metadata value.
1224 │    */
1225 ▶   private resolveTypeList(
1226 │     expr: ts.Node,
1227 │     resolvedList: ResolvedValue,
1228 │     className: string,
1229 │     arrayName: string,
1230 ▶     absoluteIndex: number,
1231 ▶     allowUnresolvedReferences: boolean,
1232 │   ): {
1233 │     references: Reference<ClassDeclaration>[];
1234 │     hasModuleWithProviders: boolean;
1235 │     dynamicValues: DynamicValue[];
1236 │   } {
1237 │     let hasModuleWithProviders = false;
1238 │     const refList: Reference<ClassDeclaration>[] = [];
1239 │     const dynamicValueSet = new Set<DynamicValue>();
1240 │ 
1241 ▶     if (!Array.isArray(resolvedList)) {
1242 ▶       if (allowUnresolvedReferences) {
1243 │         return {
1244 │           references: [],
1245 │           hasModuleWithProviders: false,
1246 │           dynamicValues: [],
1247 │         };
1248 │       }
1249 │ 
1250 ▶       throw createValueHasWrongTypeError(
1251 │         expr,
1252 │         resolvedList,
1253 ▶         `Expected array when reading the NgModule.${arrayName} of ${className}`,
1254 │       );
1255 │     }
1256 │ 
```

📄 `angular/packages/compiler-cli/src/ngtsc/annotations/ng_module/src/handler.ts` L1268–1296 （▶ の行: 1269, 1271, 1276, 1285, 1287–1288, 1292, 1295–1296）

```ts
1268 │ 
1269 ▶       if (Array.isArray(entry)) {
1270 │         // Recurse into nested arrays.
1271 ▶         const recursiveResult = this.resolveTypeList(
1272 │           expr,
1273 │           entry,
1274 │           className,
1275 │           arrayName,
1276 ▶           absoluteIndex,
1277 │           allowUnresolvedReferences,
1278 │         );
1279 │         refList.push(...recursiveResult.references);
1280 │ 
1281 │         for (const d of recursiveResult.dynamicValues) {
1282 │           dynamicValueSet.add(d);
1283 │         }
1284 │ 
1285 ▶         absoluteIndex += recursiveResult.references.length;
1286 │         hasModuleWithProviders = hasModuleWithProviders || recursiveResult.hasModuleWithProviders;
1287 ▶       } else if (entry instanceof Reference) {
1288 ▶         if (!this.isClassDeclarationReference(entry)) {
1289 │           throw createValueHasWrongTypeError(
1290 │             entry.node,
1291 │             entry,
1292 ▶             `Value at position ${absoluteIndex} in the NgModule.${arrayName} of ${className} is not a class`,
1293 │           );
1294 │         }
1295 ▶         refList.push(entry);
1296 ▶         absoluteIndex += 1;
```

📄 `angular/packages/compiler-cli/src/ngtsc/annotations/ng_module/src/handler.ts` L1297–1315 （▶ の行: 1297–1298, 1301–1302, 1305, 1311–1313）

```ts
1297 ▶       } else if (entry instanceof DynamicValue && allowUnresolvedReferences) {
1298 ▶         dynamicValueSet.add(entry);
1299 │         continue;
1300 │       } else {
1301 ▶         // TODO(alxhub): Produce a better diagnostic here - the array index may be an inner array.
1302 ▶         throw createValueHasWrongTypeError(
1303 │           expr,
1304 │           entry,
1305 ▶           `Value at position ${absoluteIndex} in the NgModule.${arrayName} of ${className} is not a reference`,
1306 │         );
1307 │       }
1308 │     }
1309 │ 
1310 │     return {
1311 ▶       references: refList,
1312 ▶       hasModuleWithProviders,
1313 ▶       dynamicValues: [...dynamicValueSet],
1314 │     };
1315 │   }
```

declarations・imports・exports・bootstrap のどれも、評価した値をこの関数で `Reference` の列にします。1241 行目、値が配列でなければ、local（1242 行目）なら空で返し、そうでなければ 1250〜1254 行目の「Expected array」（NG1010）です。配列の要素は、ModuleWithProviders の形をほどいたあと（この直前の行。[ModuleWithProviders の章](../ngmodule/09-ngmodule-module-with-providers.md)の 5 節）、4 通りに分かれます。

1. **1269〜1286 行目：配列**

   入れ子の配列は自分を呼び直して平らにします。1276 行目で今の位置を渡し、1285 行目で数を足すので、診断の「position N」は平らにしたあとの通し番号です。
2. **1287〜1296 行目：参照**

   1288 行目でクラスかを確かめ（関数や変数への参照なら「is not a class」）、クラスなら列に足します。
3. **1297〜1299 行目：評価できない値で、local のとき**

   エラーにせず `dynamicValues` に集めます（5 節で使う）。
4. **1300〜1306 行目：それ以外**

   「is not a reference」（NG1010）。1301 行目の TODO のとおり、入れ子の中の誤りでも位置は通し番号で、どの配列の何番目かは分かりません。

デモの「クラスでない値」は `[A, NOT_A_CLASS]` で、文字列 `'a'` が 1305 行目の「position 1 … is not a reference」になります（同時に TypeScript の型の誤り TS2322 も出ます）。「評価できない呼び出し」は `declare function load(): any` の `load()` で、本体が無いので評価できず、同じ NG1010 です。

## 4. imports をもう一度、書いた式ごとに評価する

📄 `angular/packages/compiler-cli/src/ngtsc/annotations/ng_module/src/handler.ts` L620–640 （▶ の行: 622–623, 626, 628, 631–632, 638）

```ts
620 │ 
621 │     const topLevelImports: TopLevelImportedExpression[] = [];
622 ▶     if (!allowUnresolvedReferences && ngModule.has('imports')) {
623 ▶       const rawImports = unwrapExpression(ngModule.get('imports')!);
624 │ 
625 │       let topLevelExpressions: ts.Expression[] = [];
626 ▶       if (ts.isArrayLiteralExpression(rawImports)) {
627 │         for (const element of rawImports.elements) {
628 ▶           if (ts.isSpreadElement(element)) {
629 │             // Because `imports` allows nested arrays anyway, a spread expression (`...foo`) can be
630 │             // treated the same as a direct reference to `foo`.
631 ▶             topLevelExpressions.push(element.expression);
632 ▶             continue;
633 │           }
634 │           topLevelExpressions.push(element);
635 │         }
636 │       } else {
637 │         // Treat the whole `imports` expression as top-level.
638 ▶         topLevelExpressions.push(rawImports);
639 │       }
640 │ 
```

📄 `angular/packages/compiler-cli/src/ngtsc/annotations/ng_module/src/handler.ts` L641–662 （▶ の行: 643, 645–646, 650, 653, 655–658）

```ts
641 │       let absoluteIndex = 0;
642 │       for (const importExpr of topLevelExpressions) {
643 ▶         const resolved = this.evaluator.evaluate(importExpr, moduleResolvers);
644 │ 
645 ▶         const {references, hasModuleWithProviders} = this.resolveTypeList(
646 ▶           importExpr,
647 │           [resolved],
648 │           node.name.text,
649 │           'imports',
650 ▶           absoluteIndex,
651 │           /* allowUnresolvedReferences */ false,
652 │         );
653 ▶         absoluteIndex += references.length;
654 │ 
655 ▶         topLevelImports.push({
656 ▶           expression: importExpr,
657 ▶           resolvedReferences: references,
658 ▶           hasModuleWithProviders,
659 │         });
660 │       }
661 │     }
662 │ 
```

imports は 2 回評価されます。1 回目（[NgModule の AOT 出力の章](../ngmodule/03-ngmodule-aot-output.md)で引用した、imports を読む行）は式全体で、平らな `importRefs` になります。2 回目がこの 620〜661 行目で、配列の**いちばん外の要素ごと**に評価し、`TopLevelImportedExpression`（式・その式から出た参照・ModuleWithProviders を含むか）の組にします。

1. **628〜632 行目**

   スプレッド `...SHARED` は `SHARED` と書いたのと同じに扱います（629〜630 行目のコメント）。imports はどうせ入れ子の配列を受け付けるからです。
2. **636〜639 行目**

   imports が配列のリテラルでなければ（`imports: SHARED`）、式全体を 1 つの組にします。
3. **643〜653 行目**

   組ごとに `resolveTypeList` を呼び、650 行目で通し番号を引き継ぎます。

この組は ɵinj の `imports` を決めるためのものです。ɵinj には providers を持ち込むものだけを書きたいので、resolve は組ごとに「全部書くか、一部だけ書くか」を決めます。全部書くなら利用者の式（`...SHARED` なら `SHARED`）をそのまま出し、一部なら 1 つずつ参照を書きます（第 9 回）。デモの「スプレッドと入れ子」では、組は `SHARED`（Lib と S）と `[S, Lib]` の 2 つで、ɵinj は `imports: [Lib, Lib, Lib]` になりました。S は providers を持たない standalone のコンポーネントなので両方の組から外れ、残った Lib を 1 つずつ書き、最後の Lib は exports から足されます。この「組ごとに解く」は 2022 年の b0379c8186c（NgModule handler resolves imports individually）で入りました。

![imports は 2 回評価される。式全体からは平らな importRefs（スコープ用）、外側の要素ごとからは TopLevelImportedExpression の組（ɵinj 用）。](../assets/anx-ngmodule-analyze-1.svg)

*imports は 2 回評価される。式全体からは平らな importRefs（スコープ用）、外側の要素ごとからは TopLevelImportedExpression の組（ɵinj 用）。*

### ModuleWithProviders は 2 通りの形で届く

`Lib.forRoot()` の評価の結果は、関数の形で変わります。評価器は本体のある関数をまず中まで評価し、本体が `return` 1 つだけなら 返すオブジェクトが `Map` になります（デモの「forRoot（return 1 つ・型なし）」）。本体が無い（.d.ts）か、文が 2 つ以上で評価できないときだけ、戻り値の型 `ModuleWithProviders<Lib>` を読む解き方に回り、`SyntheticValue` になります（デモの「文が 2 つ」）。どちらも resolveTypeList の直前の行で `ngModule` を取り出して `hasModuleWithProviders` を立てるので、記録の `imports（top-level）` はどちらも `true` です。型を書かずに文を 2 つにしたときに何が起きるかは[第 9 回](09-anx-ngmodule-resolve.md)のデモで見ます。

## 5. local のコンパイルで足す import

📄 `angular/packages/compiler-cli/src/ngtsc/annotations/ng_module/src/handler.ts` L425–445 （▶ の行: 426–427, 438–439, 443）

```ts
425 │       if (
426 ▶         this.compilationMode === CompilationMode.LOCAL &&
427 ▶         this.localCompilationExtraImportsTracker !== null
428 │       ) {
429 │         // For generating extra imports in local mode, the NgModule imports that are from external
430 │         // files (i.e., outside of the compilation unit) are to be added to all the files in the
431 │         // compilation unit. This is because any external component that is a dependency of some
432 │         // component in the compilation unit must be imported by one of these NgModule's external
433 │         // imports (or the external component cannot be a dependency of that internal component).
434 │         // This approach can be further optimized by adding these NgModule external imports to a
435 │         // subset of files in the compilation unit and not all. See comments in {@link
436 │         // LocalCompilationExtraImportsTracker} and {@link
437 │         // LocalCompilationExtraImportsTracker#addGlobalImportFromIdentifier} for more details.
438 ▶         for (const d of result.dynamicValues) {
439 ▶           this.localCompilationExtraImportsTracker.addGlobalImportFromIdentifier(d.node);
440 │         }
441 │       }
442 │ 
443 ▶       importRefs = result.references;
444 │     }
445 │ 
```

`experimental-local` は、ファイルを 1 つずつ見るコンパイルです（[ローカルコンパイルの章](../standalone/06-standalone-local-compilation.md)）。ほかのパッケージから import したモジュールは評価できず、3 節の 1297 行目で `dynamicValues` に集まります。426〜427 行目、local で、かつ `generateExtraImportsInLocalMode` の option が真のときだけ tracker があり、438〜440 行目で、その識別子の import 元のモジュールを「コンパイル単位の全部のファイルに足す import」として登録します。429〜437 行目のコメントのとおり、外のコンポーネントは、どこかの NgModule の外の import を通って使われる、という前提です。

デモの「experimental-local」の組で、`AppModule` が `'external-lib'` の `ExternalModule` を imports し、別ファイルの `Other` を宣言します。option なしでは other.js は変わらず、option ありでは other.js に `import "external-lib";` が足されました。足すのは「NgModule が別ファイルにある、NgModule に属するコンポーネントのファイル」だけで、その印を付けるのはコンポーネントの handler です。このしくみは 2023-12-13 の 3263df23f2f（generate global imports in local compilation mode）で入りました。

## 6. R3Reference にする・forwardRef の印を残す・結果を返す

📄 `angular/packages/compiler-cli/src/ngtsc/annotations/ng_module/src/handler.ts` L521–553 （▶ の行: 522, 524, 530, 538, 543–544, 547, 550）

```ts
521 │ 
522 ▶     const valueContext = node.getSourceFile();
523 │ 
524 ▶     const exportedNodes = new Set(exportRefs.map((ref) => ref.node));
525 │     const declarations: R3Reference[] = [];
526 │     const exportedDeclarations: Expression[] = [];
527 │ 
528 │     const bootstrap = bootstrapRefs.map((bootstrap) =>
529 │       this._toR3Reference(
530 ▶         bootstrap.getOriginForDiagnostics(meta, node.name),
531 │         bootstrap,
532 │         valueContext,
533 │       ),
534 │     );
535 │ 
536 │     for (const ref of declarationRefs) {
537 │       const decl = this._toR3Reference(
538 ▶         ref.getOriginForDiagnostics(meta, node.name),
539 │         ref,
540 │         valueContext,
541 │       );
542 │       declarations.push(decl);
543 ▶       if (exportedNodes.has(ref.node)) {
544 ▶         exportedDeclarations.push(decl.type);
545 │       }
546 │     }
547 ▶     const imports = importRefs.map((imp) =>
548 │       this._toR3Reference(imp.getOriginForDiagnostics(meta, node.name), imp, valueContext),
549 │     );
550 ▶     const exports = exportRefs.map((exp) =>
551 │       this._toR3Reference(exp.getOriginForDiagnostics(meta, node.name), exp, valueContext),
552 │     );
553 │ 
```

📄 `angular/packages/compiler-cli/src/ngtsc/annotations/ng_module/src/handler.ts` L1095–1105 （▶ の行: 1100–1101, 1103）

```ts
1095 │   private _toR3Reference(
1096 │     origin: ts.Node,
1097 │     valueRef: Reference<ClassDeclaration>,
1098 │     valueContext: ts.SourceFile,
1099 │   ): R3Reference {
1100 ▶     if (valueRef.hasOwningModuleGuess) {
1101 ▶       return toR3Reference(origin, valueRef, valueContext, this.refEmitter);
1102 │     } else {
1103 ▶       return toR3Reference(origin, valueRef, valueContext, this.refEmitter);
1104 │     }
1105 │   }
```

`R3Reference` は「JS に書く値の式」と「.d.ts に書く型の式」の組です。522 行目、どちらもこの NgModule のファイルから見た import で書きます。530・538 行目の `getOriginForDiagnostics(meta, node.name)` は、書き出しに失敗したときの診断の位置です（参照が `@NgModule` の引数の中から来ていればその式、でなければクラス名）。543〜545 行目、declarations のうち exports にもあるものの型だけを集めます。288 行目の `onlyPublishPublicTypings` のとき、.d.ts の ɵmod の宣言の列にはこれだけを書きます。

1100〜1104 行目の `_toR3Reference` は、`if` と `else` が同じ呼び出しです。`hasOwningModuleGuess` での分け方は、今は何もしていません。

📄 `angular/packages/compiler-cli/src/ngtsc/annotations/ng_module/src/handler.ts` L697–721 （▶ の行: 698, 710, 715, 719–720）

```ts
697 │ 
698 ▶     // Remote scoping is used when adding imports to a component file would create a cycle. In such
699 │     // circumstances the component scope is monkey-patched from the NgModule file instead.
700 │     //
701 │     // However, if the NgModule itself has a cycle with the desired component/directive
702 │     // reference(s), then we need to be careful. This can happen for example if an NgModule imports
703 │     // a standalone component and the component also imports the NgModule.
704 │     //
705 │     // In this case, it'd be tempting to rely on the compiler's cycle detector to automatically put
706 │     // such circular references behind a function/closure. This requires global knowledge of the
707 │     // import graph though, and we don't want to depend on such techniques for new APIs like
708 │     // standalone components.
709 │     //
710 ▶     // Instead, we look for `forwardRef`s in the NgModule dependencies - an explicit signal from the
711 │     // user that a reference may not be defined until a circular import is resolved. If an NgModule
712 │     // contains forward-referenced declarations or imports, we assume that remotely scoped
713 │     // components should also guard against cycles using a closure-wrapped scope.
714 │     //
715 ▶     // The actual detection here is done heuristically. The compiler doesn't actually know whether
716 │     // any given `Reference` came from a `forwardRef`, but it does know when a `Reference` came from
717 │     // a `ForeignFunctionResolver` _like_ the `forwardRef` resolver. So we know when it's safe to
718 │     // not use a closure, and will use one just in case otherwise.
719 ▶     const remoteScopesMayRequireCycleProtection =
720 ▶       declarationRefs.some(isSyntheticReference) || importRefs.some(isSyntheticReference);
721 │ 
```

📄 `angular/packages/compiler-cli/src/ngtsc/annotations/ng_module/src/handler.ts` L1363–1370 （▶ の行: 1367–1368）

```ts
1363 │     relatedInformation,
1364 │   );
1365 │ }
1366 │ 
1367 ▶ function isSyntheticReference(ref: Reference<DeclarationNode>): boolean {
1368 ▶   return ref.synthetic;
1369 │ }
1370 │ 
```

remote scoping（import が循環するとき、コンポーネントの依存を NgModule のファイルから後で貼る仕組み。[コンパイルスコープの章](../ngmodule/04-ngmodule-compilation-scope.md)の 6 節）で、貼る配列を関数 `() => [...]` に包むかをここで決めます。710〜718 行目のコメントのとおり、コンパイラは参照が `forwardRef` から来たかを直接は知りません。知っているのは「関数の呼び出しを特別に解いた結果か」（1368 行目の `ref.synthetic`）で、719〜720 行目、declarations か imports に 1 つでもあれば、念のため関数に包みます。デモの「forwardRef（後ろのクラス）」の記録で `remoteScopesMayRequireCycleProtection: true` になっています（同じ場面の `containsForwardDecls: true` は別の判定で、`ɵɵsetNgModuleScope` の `declarations: () => [Later]` を作ります）。

📄 `angular/packages/compiler-cli/src/ngtsc/annotations/ng_module/src/handler.ts` L722–749 （▶ の行: 723, 732, 734, 738–739, 741, 745）

```ts
722 │     return {
723 ▶       diagnostics: diagnostics.length > 0 ? diagnostics : undefined,
724 │       analysis: {
725 │         id,
726 │         schemas,
727 │         mod: ngModuleMetadata,
728 │         inj: injectorMetadata,
729 │         fac: factoryMetadata,
730 │         declarations: declarationRefs,
731 │         rawDeclarations,
732 ▶         imports: topLevelImports,
733 │         rawImports,
734 ▶         importRefs,
735 │         exports: exportRefs,
736 │         rawExports,
737 │         providers: rawProviders,
738 ▶         providersRequiringFactory: rawProviders
739 ▶           ? resolveProvidersRequiringFactory(rawProviders, this.reflector, this.evaluator)
740 │           : null,
741 ▶         classMetadata: this.includeClassMetadata
742 │           ? extractClassMetadata(node, this.reflector, this.isCore, this.annotateForClosureCompiler)
743 │           : null,
744 │         factorySymbolName: node.name.text,
745 ▶         remoteScopesMayRequireCycleProtection,
746 │         decorator: (decorator?.node as ts.Decorator | null) ?? null,
747 │       },
748 │     };
749 │   }
```

723 行目、警告（`module.id` の NG6100 など）も含めて、診断は結果と一緒に返します（2 節の NG6001 とは違い、打ち切りません）。警告だけなら書き出しまで進み、エラーが 1 つでもあれば書き出しは飛ばされます（デモの「standalone を bootstrap に」）。738〜740 行目、`providers` にファクトリの要るクラスがあれば集め、resolve の NG2005 に使います。741〜743 行目の `classMetadata` は `ɵsetClassMetadata` の材料です（[第 11 回](11-anx-common-tools.md)）。

📄 `angular/packages/compiler-cli/src/ngtsc/annotations/ng_module/src/handler.ts` L1322–1338 （▶ の行: 1325, 1327–1330, 1334）

```ts
1322 │ /**
1323 │  * Checks whether the given `ts.Expression` is the expression `module.id`.
1324 │  */
1325 ▶ function isModuleIdExpression(expr: ts.Expression): boolean {
1326 │   return (
1327 ▶     ts.isPropertyAccessExpression(expr) &&
1328 ▶     ts.isIdentifier(expr.expression) &&
1329 ▶     expr.expression.text === 'module' &&
1330 ▶     expr.name.text === 'id'
1331 │   );
1332 │ }
1333 │ 
1334 ▶ export interface TopLevelImportedExpression {
1335 │   expression: ts.Expression;
1336 │   resolvedReferences: Array<Reference<ClassDeclaration>>;
1337 │   hasModuleWithProviders: boolean;
1338 │ }
```

`module.id` の判定は字面だけです。1327〜1330 行目、`module` という識別子の `.id` のときだけ真で、`module['id']` や変数に入れた値は通常の `id` として出力に流れます。1334〜1338 行目が 4 節の組の型です。

## 7. DEMO：declarations・imports・exports・bootstrap の書き方を切り替える

> **🧪 記録：@angular/compiler-cli 22.2.7 の NgtscProgram で emit した結果**
>
> これは記録です。記録のスクリプト（下。共通部分は[第 7 回](07-anx-directive-handler-rest.md)に載せた rec.mjs と scene-lib.mjs）が、場面ごとに `demo.ts` と部品のファイルを書いて emit し、`TraitCompiler` の記録から `NgModuleAnalysis` の一部を取り出しました。`importRefs` と `imports（top-level）` を見比べてください。
>
> コンパイラの option（既定に足したもの）: `{}`
>
> ▶ [このデモはサイトで動かせます](https://angular-deep-dive-cyan.vercel.app/chapter/anx-ngmodule-analyze)

- 「standalone を declarations に」の NG6008 は analyze ではなく、resolve でスコープを作るとき（`LocalModuleScopeRegistry`）に出ます。analyze は参照の列を作るだけで、standalone かどうかを見ていません。
- 「standalone を bootstrap に」の NG6009 は analyze で出ます。2 節の打ち切りとは違って analysis は返る（記録の state は Resolved）ので register はされますが、エラーの診断を持つ trait は `TraitCompiler` が書き出さない（[解決と出力の章](../ngtsc/08-ngtsc-trait-resolve-compile.md)）ので、出力は `__decorate` のままです。「standalone を declarations に」も同じです。
- 「id: module.id」は警告で、`ɵɵdefineNgModule` に `id` が入りません。「id: 'app'」では入ります。
- 「スプレッドと forRoot を local で」は `mod.kind` が Local で、ɵinj の `imports` は書いた式をそのまま並べた `[...SHARED, Lib.forRoot(), A]` です（imports と exports の要素をつなげたもの。宣言したコンポーネント A は実行時の `walkProviderTree` が standalone でないものとして飛ばします。[プロバイダの木の章](../ngmodule/08-ngmodule-walk-provider-tree.md)）。

📄 `記録のスクリプト ch8.mjs（場面の定義）`

```
// 第 8 回の記録。@NgModule の declarations・imports・exports・bootstrap の書き方を切り替えて、
// NgModuleDecoratorHandler.analyze の結果（NgModuleAnalysis の一部）・診断・出力を残す。
import fs from 'node:fs';
import { runScenes, refName } from './scene-lib.mjs';
import { writeData, ts } from './rec.mjs';

const CMP = `import {Component, Directive} from '@angular/core';

@Component({selector: 'app-a', template: 'a', standalone: false})
export class A {}

@Directive({selector: '[appB]', standalone: false})
export class B {}

@Component({selector: 'app-s', template: 's'})
export class S {}
`;
const mod = (body, head = '') => `import {NgModule, forwardRef} from '@angular/core';
import {A, B, S} from './parts';
${head}
@NgModule(${body})
export class AppModule {}
`;

const EXTRA = {
  'demo.ts': `import {NgModule} from '@angular/core';
import {ExternalModule} from 'external-lib';
import {Other} from './other';

@NgModule({declarations: [Other], imports: [ExternalModule]})
export class AppModule {}
`,
  'other.ts': `import {Component} from '@angular/core';

@Component({selector: 'app-o', template: '<ext-cmp></ext-cmp>', standalone: false})
export class Other {}
`,
};

const defs = [
  { key: 'plain', group: 'declarations', label: '普通の配列', files: { 'demo.ts': mod(`{declarations: [A, B], exports: [A]}`), 'parts.ts': CMP }, show: ['demo.js', 'demo.d.ts'] },
  { key: 'forward', group: 'declarations', label: 'forwardRef（後ろのクラス）', files: { 'demo.ts': `import {Component, NgModule, forwardRef} from '@angular/core';

@NgModule({declarations: [forwardRef(() => Later)]})
export class AppModule {}

@Component({selector: 'app-later', template: 'later', standalone: false})
export class Later {}
` }, show: ['demo.js'] },
  { key: 'standaloneDecl', group: 'declarations', label: 'standalone を declarations に', files: { 'demo.ts': mod(`{declarations: [S]}`), 'parts.ts': CMP } },
  { key: 'dtsDecl', group: 'declarations', label: '.d.ts のクラスを declarations に', files: { 'demo.ts': `import {NgModule} from '@angular/core';
import {NgClass} from '@angular/common';

@NgModule({declarations: [NgClass]})
export class AppModule {}
` } },
  { key: 'notRef', group: 'declarations', label: 'クラスでない値', files: { 'demo.ts': mod(`{declarations: [A, NOT_A_CLASS]}`, `const NOT_A_CLASS = 'a';`), 'parts.ts': CMP } },
  { key: 'notArray', group: 'declarations', label: '配列でない', files: { 'demo.ts': mod(`{declarations: A as any}`), 'parts.ts': CMP } },
  { key: 'spread', group: 'imports', label: 'スプレッドと入れ子', files: { 'demo.ts': mod(`{imports: [...SHARED, [S, Lib]], exports: [Lib]}`, `@NgModule({declarations: [A], exports: [A]})
export class Lib {}
const SHARED = [Lib, S];`), 'parts.ts': CMP }, show: ['demo.js'] },
  { key: 'mwpMap', group: 'imports', label: 'forRoot（return 1 つ・型なし）', files: { 'demo.ts': mod(`{imports: [Lib.forRoot()]}`, `@NgModule({declarations: [A], exports: [A]})
export class Lib {
  static forRoot() {
    return {ngModule: Lib, providers: [{provide: 'x', useValue: 1}]};
  }
}`), 'parts.ts': CMP }, show: ['demo.js'] },
  { key: 'mwpSynthetic', group: 'imports', label: 'forRoot（文が 2 つ・ModuleWithProviders<Lib>）', files: { 'demo.ts': mod(`{imports: [Lib.forRoot()]}`, `import {ModuleWithProviders} from '@angular/core';
@NgModule({declarations: [A], exports: [A]})
export class Lib {
  static forRoot(): ModuleWithProviders<Lib> {
    const providers = [{provide: 'x', useValue: 1}];
    return {ngModule: Lib, providers};
  }
}`), 'parts.ts': CMP }, show: ['demo.js'] },
  { key: 'importFn', group: 'imports', label: '評価できない呼び出し', files: { 'demo.ts': mod(`{imports: [load()]}`, `declare function load(): any;`), 'parts.ts': CMP } },
  { key: 'bootstrapStandalone', group: 'bootstrap と id', label: 'standalone を bootstrap に', files: { 'demo.ts': mod(`{bootstrap: [S]}`), 'parts.ts': CMP } },
  { key: 'moduleId', group: 'bootstrap と id', label: 'id: module.id', files: { 'demo.ts': mod(`{id: module.id}`, `declare const module: {id: string};`), 'parts.ts': CMP } },
  { key: 'idString', group: 'bootstrap と id', label: "id: 'app'", files: { 'demo.ts': mod(`{id: 'app'}`), 'parts.ts': CMP }, show: ['demo.js'] },
  { key: 'local', group: 'experimental-local', label: 'スプレッドと forRoot を local で', ng: { compilationMode: 'experimental-local' }, files: { 'demo.ts': mod(`{declarations: [A], imports: [...SHARED, Lib.forRoot()], exports: [A]}`, `import {Lib, SHARED} from './lib';`), 'lib.ts': `import {ModuleWithProviders, NgModule} from '@angular/core';
@NgModule({})
export class Lib {
  static forRoot(): ModuleWithProviders<Lib> { return {ngModule: Lib, providers: []}; }
}
export const SHARED = [Lib];
`, 'parts.ts': CMP }, show: ['demo.js'] },
  { key: 'extraOff', group: 'experimental-local', label: '外のパッケージの import（extra imports なし）', ng: { compilationMode: 'experimental-local' }, files: EXTRA, show: ['demo.js', 'other.js'] },
  { key: 'extraOn', group: 'experimental-local', label: '同じ（generateExtraImportsInLocalMode）', ng: { compilationMode: 'experimental-local', generateExtraImportsInLocalMode: true }, files: EXTRA, show: ['other.js'] },
];

const exprText = (e) => (e ? e.getText() : null);
const scenes = runScenes(defs, (t, s) => {
  const a = t.analysis;
  if (!a || !a.mod) return { analysis: a === null ? null : '（NgModule 以外）' };
  return {
    'mod.kind': ['Global', 'Local', 'Isolated'][a.mod.kind] ?? a.mod.kind,
    containsForwardDecls: a.mod.containsForwardDecls,
    declarations: a.declarations.map(refName),
    importRefs: a.importRefs.map(refName),
    exports: a.exports.map(refName),
    'imports（top-level）': a.imports.map((i) => ({ expression: exprText(i.expression), resolvedReferences: i.resolvedReferences.map(refName), hasModuleWithProviders: i.hasModuleWithProviders })),
    'inj.imports': a.inj.imports.length,
    remoteScopesMayRequireCycleProtection: a.remoteScopesMayRequireCycleProtection,
    id: a.id ? 'あり' : null,
  };
});

const script = fs.readFileSync(new URL(import.meta.url), 'utf8');
writeData(process.argv[2], { SCENES: scenes, RECORD_SCRIPT: script }, '第 8 回の記録（手元の記録のスクリプト ch8.mjs を走らせた出力。共通部分 rec.mjs・scene-lib.mjs は第 7 回に載せた）');
for (const s of scenes) console.log(s.key, s.diagnostics.map((d) => d.code + ' ' + d.text.slice(0, 90)).join(' | '));

```

## ここまでの呼び出し

- `NgModuleDecoratorHandler.analyze` — ng\_module/src/handler.ts L321 — *引数の数（L328）*
  - `analyzeForDeclarationOnly` — handler.ts L1113 — *emitDeclarationOnly のときだけ。第 9 回*
  - `evaluator.evaluate(declarations, forwardRefResolver)` — L379 — *→ resolveTypeList → .d.ts なら NG6001 で打ち切り（L406）*
  - `evaluator.evaluate(imports, moduleResolvers)` — L414 — *→ resolveTypeList → importRefs。local なら dynamicValues を extra import に（L438）*
  - `exports / bootstrap / schemas / id` — L446〜L520 — *NG6009・NG6100 は結果と一緒に返す*
  - `_toR3Reference` — L1095 — *値の式と型の式*
  - `imports を外の要素ごとに再評価` — L620〜L661 — *TopLevelImportedExpression の組*
  - `isSyntheticReference` — L1367 — *remoteScopesMayRequireCycleProtection（L719）*
  - `return {diagnostics, analysis}` — L722 — *NgModuleAnalysis → register・resolve（第 9 回）*

## テストと直し方

- 単体テスト：`annotations/ng_module/test/ng_module_spec.ts` の `describe('NgModuleDecoratorHandler')`（:101）。`it('should resolve forwardRef')`（:104）と、`describe('local compilation mode')`（:158）の 5 つの it（:159 imports・:196 exports・:233 declarations・:270 bootstrap・:307 schemas）。local の 5 つは、ほかのファイルの参照があっても診断が出ないこと（3 節の 1242 行目と 1297 行目）を固めています。
- 結合テスト：`test/ngtsc/ngtsc_spec.ts` の `it('should warn when an NgModule id is defined as module.id, and not emit it')`（:1902）、`describe('unwrapping ModuleWithProviders functions')`（:4782）の 6 つの it、`it('should produce an error when standalone component is used in @NgModule.bootstrap')`（:11009）、`scope_spec.ts` の `it('should detect when a declaration lives outside the current compilation')`（:52）、`standalone_spec.ts` の `it('should exclude directives from NgModule imports if they expose no providers')`（:1090）。

📄 `ターミナル（../angular で実行）`

```
cd ../angular
pnpm bazel test //packages/compiler-cli/src/ngtsc/annotations/ng_module/test \
  //packages/compiler-cli/test/ngtsc:ngtsc --nocache_test_results --test_output=all \
  '--test_arg=--filter=should warn when an NgModule id is defined as module.id|unwrapping ModuleWithProviders functions|should produce an error when standalone component is used in @NgModule.bootstrap|should exclude directives from NgModule imports if they expose no providers|should detect when a declaration lives outside the current compilation|NgModuleDecoratorHandler'
```

📄 `出力（抜粋。2026-12-02 に実行）`

```
==================== Test output for //packages/compiler-cli/src/ngtsc/annotations/ng_module/test:test:
24 specs, 0 failures
==================== Test output for //packages/compiler-cli/test/ngtsc:ngtsc (shard 2 of 4):
Ran 6 of 6720 specs
6 specs, 0 failures
==================== Test output for //packages/compiler-cli/test/ngtsc:ngtsc (shard 1 of 4):
Ran 10 of 6724 specs
10 specs, 0 failures
==================== Test output for //packages/compiler-cli/test/ngtsc:ngtsc (shard 3 of 4):
Ran 10 of 6724 specs
10 specs, 0 failures
==================== Test output for //packages/compiler-cli/test/ngtsc:ngtsc (shard 4 of 4):
Ran 14 of 6728 specs
14 specs, 0 failures
//packages/compiler-cli/src/ngtsc/annotations/ng_module/test:test        PASSED in 0.9s
//packages/compiler-cli/test/ngtsc:ngtsc                                 PASSED in 2.9s
```

単体テストは 6 つの it × 4 つの偽のファイルシステムで 24 件、結合テストは選んだ 10 個の it × 4 で、4 つの shard の合計 40 件です。

1. **位置の分かりやすさを直すなら**

   1301 行目の TODO のとおり、`resolveTypeList` の「position N」は入れ子の通し番号です。直すなら 1302〜1306 行目で `expr` ではなく要素の式を指し、ngtsc\_spec.ts の `describe('NgModule invalid import/export errors')`（:7550）の隣に入れ子の配列の it を足します。
2. **\_toR3Reference**

   1100〜1104 行目の分岐は同じ呼び出しなので、1 行にしても出力は変わりません。変わらないことは ngtsc\_spec.ts の NgModule の出力の it で確かめます。

## 聞かれそうな質問

**Q. imports にスプレッド（...SHARED）を書いてもいいのですか？**

書けます。全体の評価ではスプレッドも展開され、ɵinj のための組では 628〜632 行目で `...SHARED` を `SHARED` と同じに扱います。ただし ɵinj に書かれるのは providers を持ち込むものだけなので、出力の `imports` は書いたとおりにはなりません（デモの「スプレッドと入れ子」）。

**Q. forRoot() に戻り値の型 ModuleWithProviders&lt;T&gt; を書かないとどうなりますか？**

同じパッケージの中で、本体が `return` 1 つなら、評価器が本体を評価して `{ngModule, providers}` の Map を得るので動きます（デモの「型なし」）。型を読む解き方に回るのは、本体が無い（.d.ts）か評価できないときです。ライブラリとして .d.ts から使われる関数には、型が要ります（第 9 回）。

**Q. declarations にほかのライブラリのコンポーネントを書くと、ほかの誤りも出ないのはなぜですか？**

396 行目の NG6001 を作ったあと、406〜408 行目で analysis を返さずに終わるからです。解析の結果が無いので register も resolve も呼ばれず、そのモジュールのほかの誤りはこの時点では見つかりません。

**Q. 「Value at position 3 ... is not a reference」の 3 はどこを数えていますか？**

入れ子の配列を平らにしたあとの通し番号です。1276 行目で今の位置を入れ子に渡し、1285 行目でその中で見つけた参照の数を足します。1301 行目の TODO が、内側の配列の何番目かを示せないことを書いています。

**Q. local のコンパイルで、ほかのパッケージの NgModule を imports するとどうなりますか？**

評価できない値は 1297〜1299 行目でエラーにせず集め、`generateExtraImportsInLocalMode` のときは 438〜440 行目でその import 元を、NgModule に属するコンポーネントのファイルに足します。ɵinj の `imports` には書いた式がそのまま入ります。

## 読み終えて

- `resolveTypeList` は評価した値を配列・参照・（local の）評価できない値・それ以外の 4 つに分け、位置は入れ子を平らにした通し番号
- imports は式全体（スコープ用）と外の要素ごと（ɵinj 用）の 2 回評価され、スプレッドは参照と同じに扱われる
- .d.ts のクラスを declarations に書くと NG6001 で analysis が無くなる。bootstrap の NG6009 や NG6100 の警告は結果と一緒に返る
- ModuleWithProviders は本体を評価した `Map` か、戻り値の型から作った `SyntheticValue` のどちらかで届く
- local のコンパイルでは、評価できない imports が extra import の材料になり、forwardRef の印（synthetic）が remote scoping の包み方を決める

---

← 前: [DirectiveDecoratorHandler の残りと、コンポーネントの小さな部品](07-anx-directive-handler-rest.md)  
次: [NgModule を解決して書き出す：resolve・compile と ModuleWithProviders](09-anx-ngmodule-resolve.md) →
