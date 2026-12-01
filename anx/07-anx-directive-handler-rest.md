[目次](../README.md) › [デコレーターの解析の読み残し：@Component・@Directive・@NgModule・@Injectable の handler を行で埋める](README.md) › 第 7 回 / 全 12 回

# DirectiveDecoratorHandler の残りと、コンポーネントの小さな部品

> directive/src/handler.ts の未引用の行・symbol.ts、component/src/animations.ts・diagnostics.ts・foreign\_component.ts：DirectiveHandlerData とコンストラクタの引数、symbol と register の後半、host binding だけを見る typeCheck、compilePartial と compileLocal、古い animations と animate.enter の衝突（NG2027）、ShadowDom の selector の検査、外部コンポーネントの親の追跡。

angular/angular · 読了 約 11 分 · 発展 · [サイトで読む（デモが動きます）](https://angular-deep-dive-cyan.vercel.app/chapter/anx-directive-handler-rest)

---

`DirectiveDecoratorHandler` の detect・analyze・register・resolve・compileFull の筋は [@Directive の handler の章](../ngtsc/09-ngtsc-directive-handler.md)で読みました。この章はその残りです。analyze の結果の器（`DirectiveHandlerData`）とコンストラクタの引数、symbol と register の後半、host binding だけを型チェックする `typeCheck`、`compilePartial` と `compileLocal` を行で読みます。後半はコンポーネントの handler が使う小さな部品 3 つ（animations の衝突の検出・ShadowDom の selector の検査・外部コンポーネントの親の追跡）です。

読む対象は `packages/compiler-cli/src/ngtsc/annotations/directive/src/handler.ts`・`symbol.ts`、`annotations/component/src/animations.ts`・`diagnostics.ts`・`foreign_component.ts` です。引用は 8576f161ae4（22.2.0-next.7）、記録は npm の @angular/compiler-cli 22.2.7 です。この 2 つの差（タグ v22.2.7 との `git diff`）は、この章のファイルにはありません。

1. [1. @Component を読む](01-anx-component-analyze.md)
2. [2. コンポーネントを解決して書き出す](02-anx-component-resolve.md)
3. [3. templateUrl と styleUrls を読む](03-anx-component-resources.md)
4. [4. @Directive の共通の解析（1）](04-anx-directive-shared-host.md)
5. [5. @Directive の共通の解析（2）](05-anx-directive-shared-io.md)
6. [6. 関数で書く API を見つける](06-anx-signal-apis.md)
7. **7. DirectiveDecoratorHandler の残り**（この章）
8. [8. @NgModule を読む](08-anx-ngmodule-analyze.md)
9. [9. NgModule を解決して書き出す](09-anx-ngmodule-resolve.md)
10. [10. @Injectable と @Pipe と @Service](10-anx-injectable-pipe.md)
11. [11. handler が共有する道具と診断](11-anx-common-tools.md)
12. [12. spec と issue](12-anx-tests-issues.md)

> [!TIP]
> **新卒エンジニアへ**
>
> **handler** は 1 種類のデコレーターを受け持つクラスで、`TraitCompiler` が決まった順にメソッドを呼びます。その順番は[解析の章](../ngtsc/07-ngtsc-trait-analyze.md)と[解決と出力の章](../ngtsc/08-ngtsc-trait-resolve-compile.md)です。デコレーターの引数を 1 つずつ読む `extractDirectiveMetadata`（shared.ts）は[第 4 回](04-anx-directive-shared-host.md)と[第 5 回](05-anx-directive-shared-io.md)で読みます。

## 1. analyze の結果の器と、コンストラクタの引数

📄 `angular/packages/compiler-cli/src/ngtsc/annotations/directive/src/handler.ts` L121–137 （▶ の行: 122, 126, 128, 130, 134–136）

```ts
121 │ export interface DirectiveHandlerData {
122 ▶   baseClass: Reference<ClassDeclaration> | 'dynamic' | null;
123 │   typeCheckMeta: DirectiveTypeCheckMeta;
124 │   meta: R3DirectiveMetadata;
125 │   classMetadata: R3ClassMetadata | null;
126 ▶   providersRequiringFactory: Set<Reference<ClassDeclaration>> | null;
127 │   inputs: ClassPropertyMapping<InputMapping>;
128 ▶   inputFieldNamesFromMetadataArray: Set<string>;
129 │   outputs: ClassPropertyMapping;
130 ▶   isPoisoned: boolean;
131 │   isStructural: boolean;
132 │   decorator: ts.Decorator | null;
133 │   hostDirectives: HostDirectiveMeta[] | null;
134 ▶   rawHostDirectives: ts.Expression | null;
135 ▶   hostBindingNodes: HostBindingNodes;
136 ▶   resources: DirectiveResources;
137 │ }
```

`DirectiveHandlerData` は analyze が返し、register・typeCheck・resolve・compile\* がそのまま受け取る器です。`meta`（124 行目）だけが `@angular/compiler` に渡り、ほかは ngtsc の中で使います。この章で使うのは次の欄です。

- 122 行目 `baseClass`：`extends` の先。クラスへの参照・`'dynamic'`・`null` の 3 通り（作り方は[@Directive の handler の章](../ngtsc/09-ngtsc-directive-handler.md)の 4 節）。2 節の symbol が使います。
- 126 行目 `providersRequiringFactory`：`providers` に書いたクラスのうち、ファクトリが要るもの。resolve の NG2005 の材料です。
- 128 行目 `inputFieldNamesFromMetadataArray`：`inputs: [...]` の配列から来た入力の名前。register で metaRegistry に渡します。
- 130 行目 `isPoisoned`：解析が壊れたしるし。ディレクティブの analyze は常に `false` を入れます（3 節）。
- 134〜136 行目：`rawHostDirectives`（resolve の検査で位置を指す元の式）、`hostBindingNodes`（3 節の型チェックの材料）、`resources`（2 節）。

📄 `angular/packages/compiler-cli/src/ngtsc/annotations/directive/src/handler.ts` L145–176 （▶ の行: 155, 160, 162, 165–170, 172）

```ts
145 │   constructor(
146 │     private reflector: ReflectionHost,
147 │     private evaluator: PartialEvaluator,
148 │     private metaRegistry: MetadataRegistry,
149 │     private scopeRegistry: LocalModuleScopeRegistry,
150 │     private metaReader: MetadataReader,
151 │     private injectableRegistry: InjectableClassRegistry,
152 │     private refEmitter: ReferenceEmitter,
153 │     private referencesRegistry: ReferencesRegistry,
154 │     private isCore: boolean,
155 ▶     private strictCtorDeps: boolean,
156 │     private semanticDepGraphUpdater: SemanticDepGraphUpdater | null,
157 │     private annotateForClosureCompiler: boolean,
158 │     private perf: PerfRecorder,
159 │     private importTracker: ImportedSymbolsTracker,
160 ▶     private includeClassMetadata: boolean,
161 │     private typeCheckScopeRegistry: TypeCheckScopeRegistry,
162 ▶     private readonly compilationMode: CompilationMode,
163 │     private readonly jitDeclarationRegistry: JitDeclarationRegistry,
164 │     private readonly resourceRegistry: ResourceRegistry,
165 ▶     private readonly strictStandalone: boolean,
166 ▶     private readonly implicitStandaloneValue: boolean,
167 ▶     private readonly usePoisonedData: boolean,
168 ▶     private readonly typeCheckHostBindings: boolean,
169 ▶     private readonly emitDeclarationOnly: boolean,
170 ▶     private readonly legacyOptionalChaining: boolean,
171 │   ) {
172 ▶     this.undecoratedMetadataExtractor = getDirectiveUndecoratedMetadataExtractor(
173 │       reflector,
174 │       importTracker,
175 │     );
176 │   }
```

コンストラクタの 25 個の引数は、`NgCompiler` がコンパイラの option から決めて渡します。handler の中の分かれ道の多くはここから来ます。155 行目 `strictCtorDeps`（継承したコンストラクタの検査を厳しくするか）、160 行目 `includeClassMetadata`（`ɵsetClassMetadata` を出すか）、162 行目 `compilationMode`（full・partial・local）、165〜166 行目 `strictStandalone` と `implicitStandaloneValue`（`standalone` を書かないときの値）、167 行目 `usePoisonedData`、168 行目 `typeCheckHostBindings`、169 行目 `emitDeclarationOnly`、170 行目 `legacyOptionalChaining` です。172〜175 行目、`ɵsetClassMetadata` を作るときに使う「デコレーターの無いメンバーのメタデータの取り出し方」を、作るときに 1 度だけ用意します（中身は[第 11 回](11-anx-common-tools.md)）。

📄 `angular/packages/compiler-cli/src/ngtsc/annotations/directive/src/handler.ts` L244–254 （▶ の行: 244, 246–248）

```ts
244 ▶     const analysis = directiveResult.metadata;
245 │ 
246 ▶     let providersRequiringFactory: Set<Reference<ClassDeclaration>> | null = null;
247 ▶     if (directiveResult !== undefined && directiveResult.decorator.has('providers')) {
248 ▶       providersRequiringFactory = resolveProvidersRequiringFactory(
249 │         directiveResult.decorator.get('providers')!,
250 │         this.reflector,
251 │         this.evaluator,
252 │       );
253 │     }
254 │ 
```

244 行目、`analysis` は shared.ts が作った `R3DirectiveMetadata` です。247 行目、デコレーターに `providers` があれば、248 行目の `resolveProvidersRequiringFactory` で「ファクトリが要るクラス」を集めます （集め方は[@Injectable のコンパイルの章](../di/05-di-injectable-compile.md)の 6 節）。247 行目の `directiveResult !== undefined` は常に真です。`directiveResult` はこの前の行（`jitForced` を読む行）で既に使っていて、`extractDirectiveMetadata` の戻り値の型にも `undefined` はありません。

## 2. symbol と register の後半

📄 `angular/packages/compiler-cli/src/ngtsc/annotations/directive/src/handler.ts` L290–302 （▶ の行: 291, 293, 295, 299–300）

```ts
290 │   symbol(node: ClassDeclaration, analysis: Readonly<DirectiveHandlerData>): DirectiveSymbol {
291 ▶     const typeParameters = extractSemanticTypeParameters(node);
292 │ 
293 ▶     return new DirectiveSymbol(
294 │       node,
295 ▶       analysis.meta.selector,
296 │       analysis.inputs,
297 │       analysis.outputs,
298 │       analysis.meta.exportAs,
299 ▶       analysis.typeCheckMeta,
300 ▶       typeParameters,
301 │     );
302 │   }
```

`symbol` は、差分ビルドの「意味のグラフ」（[意味のグラフの章](../ngtsc/15-ngtsc-semantic-graph.md)）に置く `DirectiveSymbol` を作ります。291 行目でクラスの型引数を取り、293〜301 行目で selector・入出力・exportAs・型チェック用のメタデータと一緒に渡します。前回のビルドの記号と比べて「使う側を作り直すか」を決めるのが、この記号の役目です。`baseClass` はここでは入れず、resolve で `symbol.baseClass` に入れます（すべての記号が揃ってからでないと、親の記号を引けないため）。

📄 `angular/packages/compiler-cli/src/ngtsc/annotations/directive/src/symbol.ts` L155–168 （▶ の行: 156, 163–164, 167）

```ts
155 │ function isTemplateGuardEqual(current: TemplateGuardMeta, previous: TemplateGuardMeta): boolean {
156 ▶   return current.inputName === previous.inputName && current.type === previous.type;
157 │ }
158 │ 
159 │ function isBaseClassEqual(
160 │   current: SemanticSymbol | null,
161 │   previous: SemanticSymbol | null,
162 │ ): boolean {
163 ▶   if (current === null || previous === null) {
164 ▶     return current === previous;
165 │   }
166 │ 
167 ▶   return isSymbolEqual(current, previous);
168 │ }
```

symbol.ts の残りの 2 つの比べ方です。156 行目、テンプレートのガード（`ngTemplateGuard_x`）は入力の名前と種類が同じなら同じ。163〜164 行目、親の記号はどちらかが `null` なら「両方 `null` か」だけを見ます。`extends mixin(Base)` のように親が `'dynamic'` のときも記号は入らない（`null` のまま）ので、親が変わったことはこの比べ方では見えません。167 行目、両方あれば `isSymbolEqual`（同じクラスを指すか）です。

📄 `angular/packages/compiler-cli/src/ngtsc/annotations/directive/src/handler.ts` L331–350 （▶ の行: 331, 333, 337, 339, 342, 346–348）

```ts
331 ▶       deferredImports: null,
332 │       deferredImportsByBlock: null,
333 ▶       schemas: null,
334 │       ngContentSelectors: null,
335 │       decorator: analysis.decorator,
336 │       preserveWhitespaces: false,
337 ▶       // Directives analyzed within our own compilation are not _assumed_ to export providers.
338 │       // Instead, we statically analyze their imports to make a direct determination.
339 ▶       assumedToExportProviders: false,
340 │       isExplicitlyDeferred: false,
341 │       deferredBlocks: null,
342 ▶       selectorlessEnabled: false,
343 │       localReferencedSymbols: null,
344 │     });
345 │ 
346 ▶     this.resourceRegistry.registerResources(analysis.resources, node);
347 ▶     this.injectableRegistry.registerInjectable(node, {
348 ▶       ctorDeps: analysis.meta.deps,
349 │     });
350 │   }
```

register の後半です（前半は[@Directive の handler の章](../ngtsc/09-ngtsc-directive-handler.md)の 5 節）。331〜334 行目と 341〜343 行目の `null` と `false` は、同じ `DirectiveMeta` の型をコンポーネントと共有しているための「ディレクティブには無い欄」です。337〜339 行目、自分のコンパイルの中のディレクティブは「providers を出しているとみなす」をせず、imports を静的に読んで決めます（[第 9 回](09-anx-ngmodule-resolve.md)の ɵinj の imports の選び方で使う欄）。346 行目、host binding の式の位置を `ResourceRegistry` に登録し、347〜349 行目、コンストラクタの依存を `InjectableClassRegistry` に登録します。後者は、別のクラスの `providers` にこのディレクティブが書かれたとき「ファクトリがあるか」を答えるための登録です（[第 10 回](10-anx-injectable-pipe.md)）。

## 3. typeCheck：ディレクティブの型チェックは host binding だけ

📄 `angular/packages/compiler-cli/src/ngtsc/annotations/directive/src/handler.ts` L352–372 （▶ の行: 357, 359, 363, 367–368）

```ts
352 │   typeCheck(
353 │     ctx: TypeCheckContext,
354 │     node: ClassDeclaration,
355 │     meta: Readonly<DirectiveHandlerData>,
356 │   ): void {
357 ▶     // Currently type checking in directives is only supported for host bindings
358 │     // so we can skip everything below if type checking is disabled.
359 ▶     if (!this.typeCheckHostBindings) {
360 │       return;
361 │     }
362 │ 
363 ▶     if (!ts.isClassDeclaration(node) || (meta.isPoisoned && !this.usePoisonedData)) {
364 │       return;
365 │     }
366 │     const ref = new Reference(node);
367 ▶     const scope = this.typeCheckScopeRegistry.getTypeCheckScope(ref);
368 ▶     if (scope.isPoisoned && !this.usePoisonedData) {
369 │       // Don't type-check components that had errors in their scopes, unless requested.
370 │       return;
371 │     }
372 │ 
```

📄 `angular/packages/compiler-cli/src/ngtsc/annotations/directive/src/handler.ts` L373–399 （▶ の行: 373, 375, 377, 382–383, 390, 393, 395）

```ts
373 ▶     const hostElement = createHostElement(
374 │       'directive',
375 ▶       meta.meta.selector,
376 │       createSourceSpan(node.name),
377 ▶       meta.hostBindingNodes.hostObjectLiteralBindings,
378 │       meta.hostBindingNodes.hostBindingDecorators,
379 │       meta.hostBindingNodes.hostListenerDecorators,
380 │     );
381 │ 
382 ▶     if (hostElement !== null && scope.directivesOnHost !== null) {
383 ▶       const binder = new R3TargetBinder<TypeCheckableDirectiveMeta>(scope.matcher);
384 │       const hostBindingsContext: HostBindingsContext = {
385 │         node: hostElement,
386 │         directives: scope.directivesOnHost,
387 │         sourceMapping: {type: 'direct', node},
388 │       };
389 │ 
390 ▶       ctx.addDirective(
391 │         ref,
392 │         binder,
393 ▶         scope.schemas,
394 │         null,
395 ▶         hostBindingsContext,
396 │         meta.meta.isStandalone,
397 │       );
398 │     }
399 │   }
```

1. **359 行目：option で切る**

   357〜358 行目のコメントのとおり、ディレクティブで型チェックするものは host binding だけです。`typeCheckHostBindings` が偽なら何もしません（既定は真。`NgCompiler` が `?? true` で決めます）。
2. **363〜371 行目：壊れたものは飛ばす**

   解析が壊れている（`isPoisoned`）か、367 行目で取ったスコープが壊れていれば、`usePoisonedData`（option ではなくチケットに渡す値。`NgtscProgram` は偽、言語サービスは真で作る）が偽なら型チェックしません。
3. **373〜380 行目：host の「仮の要素」を作る**

   `createHostElement`（@angular/compiler の typecheck/host\_bindings.ts）は、`host: {}` の束縛（377 行目）と `@HostBinding`・`@HostListener`（378〜379 行目）から、テンプレートの要素と同じ形の束縛と listener を持つ `HostElement` を作ります。束縛が 1 つも無ければ `null` です。要素名は selector の要素名、無ければ `ng-directive` です（375 行目で selector を渡すのはそのため）。
4. **382〜397 行目：型チェックの文脈に足す**

   383 行目、スコープの `matcher` で `R3TargetBinder` を作り、390 行目の `ctx.addDirective` に渡します。393 行目、テンプレートの引数は `null` で、395 行目の `hostBindingsContext` だけを渡すのがコンポーネントとの違いです。型チェックの文脈が何を作るかは[型チェックの文脈の章](../typecheck/03-typecheck-context.md)です。

デモの「host の型チェック」の組で、`host: {'[title]': 'label'}`（`label` というフィールドは無い）を見比べると、既定では `TS2339`（Property 'label' does not exist）が出て、`typeCheckHostBindings: false` では診断が 0 件です。どちらでも JS には `ɵɵdomProperty("title", ctx.label)` が出ます。型チェックは出力を変えません。この入口は 2025-03-05 の eb4c22e6d99「enable type checking of directive classes」で入りました（コミットの文にも「今は host binding の検査だけ」とあります）。

## 4. compilePartial と compileLocal

📄 `angular/packages/compiler-cli/src/ngtsc/annotations/directive/src/handler.ts` L484–505 （▶ の行: 489–491, 494）

```ts
484 │   compilePartial(
485 │     node: ClassDeclaration,
486 │     analysis: Readonly<DirectiveHandlerData>,
487 │     resolution: Readonly<unknown>,
488 │   ): CompileResult[] {
489 ▶     const fac = compileDeclareFactory(toFactoryMetadata(analysis.meta, FactoryTarget.Directive));
490 ▶     const def = compileDeclareDirectiveFromMetadata(analysis.meta);
491 ▶     const inputTransformFields = compileInputTransformFields(analysis.inputs);
492 │     const classMetadata =
493 │       analysis.classMetadata !== null
494 ▶         ? compileDeclareClassMetadata(analysis.classMetadata).toStmt()
495 │         : null;
496 │ 
497 │     return compileResults(
498 │       fac,
499 │       def,
500 │       classMetadata,
501 │       'ɵdir',
502 │       inputTransformFields,
503 │       null /* deferrableImports */,
504 │     );
505 │   }
```

`compilationMode: 'partial'`（ライブラリを npm に出すときの形）では、489〜490 行目で `compileDeclareFactory` と `compileDeclareDirectiveFromMetadata` を使います。出力は `ɵɵngDeclareFactory({...})` と `ɵɵngDeclareDirective({...})` で、アプリのビルドのときにリンカーが full の形に直します（[pipe の定義の章](../pipe/02-pipe-class-def.md)の 6 節と同じ流れ）。494 行目、`ɵsetClassMetadata` も `ɵɵngDeclareClassMetadata` になります。491 行目の入力の `transform` の型のフィールドは full と同じ関数で作ります。

📄 `angular/packages/compiler-cli/src/ngtsc/annotations/directive/src/handler.ts` L507–528 （▶ の行: 513–515, 518）

```ts
507 │   compileLocal(
508 │     node: ClassDeclaration,
509 │     analysis: Readonly<DirectiveHandlerData>,
510 │     resolution: Readonly<unknown>,
511 │     pool: ConstantPool,
512 │   ): CompileResult[] {
513 ▶     const fac = compileNgFactoryDefField(toFactoryMetadata(analysis.meta, FactoryTarget.Directive));
514 ▶     const def = compileDirectiveFromMetadata(analysis.meta, pool, makeBindingParser());
515 ▶     const inputTransformFields = compileInputTransformFields(analysis.inputs);
516 │     const classMetadata =
517 │       analysis.classMetadata !== null
518 ▶         ? compileClassMetadata(analysis.classMetadata).toStmt()
519 │         : null;
520 │     return compileResults(
521 │       fac,
522 │       def,
523 │       classMetadata,
524 │       'ɵdir',
525 │       inputTransformFields,
526 │       null /* deferrableImports */,
527 │     );
528 │   }
```

`compileLocal`（`experimental-local`、ファイルを 1 つずつ見るコンパイル）は、513〜527 行目が `compileFull`（[@Directive の handler の章](../ngtsc/09-ngtsc-directive-handler.md)の 6 節で引用）の本体と 1 字も違いません。ディレクティブの出力には、ほかのクラスの情報が要る部分（コンポーネントのテンプレートの依存のようなもの）が無いからです。違いは呼ばれる前にあります。resolve は local では最初の行で何もせずに返る（[@Directive の handler の章](../ngtsc/09-ngtsc-directive-handler.md)の 5 節）ので、NG2005 や host directive の検査は local では出ません。デモの「compile の 3 つ」で full と experimental-local の demo.js が同じことを確かめられます。

## 5. コンポーネントの部品（1）：animations の衝突を見つける

📄 `angular/packages/compiler-cli/src/ngtsc/annotations/component/src/animations.ts` L16–30 （▶ の行: 16–17, 26–27, 29）

```ts
16 ▶ const ANIMATE_ENTER = 'animate.enter';
17 ▶ const ANIMATE_LEAVE = `animate.leave`;
18 │ 
19 │ /**
20 │  * Analyzes a component's template to determine if it's using animate.enter
21 │  * or animate.leave syntax.
22 │  */
23 │ export function analyzeTemplateForAnimations(template: TmplAstNode[]): {
24 │   hasAnimations: boolean;
25 │ } {
26 ▶   const analyzer = new AnimationsAnalyzer();
27 ▶   tmplAstVisitAll(analyzer, template);
28 │ 
29 ▶   return {hasAnimations: analyzer.hasAnimations};
30 │ }
```

📄 `angular/packages/compiler-cli/src/ngtsc/annotations/component/src/animations.ts` L32–52 （▶ の行: 39–41, 45–46, 50）

```ts
32 │ /**
33 │  * Visitor that traverses all the template nodes and
34 │  * expressions to look for animation references.
35 │  */
36 │ class AnimationsAnalyzer extends CombinedRecursiveAstVisitor {
37 │   hasAnimations: boolean = false;
38 │ 
39 ▶   override visitElement(element: TmplAstElement): void {
40 ▶     for (const attr of element.attributes) {
41 ▶       if (attr.name === ANIMATE_LEAVE || attr.name === ANIMATE_ENTER) {
42 │         this.hasAnimations = true;
43 │       }
44 │     }
45 ▶     for (const input of element.inputs) {
46 ▶       if (input.name === ANIMATE_LEAVE || input.name === ANIMATE_ENTER) {
47 │         this.hasAnimations = true;
48 │       }
49 │     }
50 ▶     super.visitElement(element);
51 │   }
52 │ }
```

`ComponentDecoratorHandler.analyze` は、`@Component` に `animations`（古い @angular/animations の DSL）があるときだけ この関数を呼び、`hasAnimations` が真なら `COMPONENT_ANIMATIONS_CONFLICT`（NG2027）にします（呼ぶ側は[第 1 回](01-anx-component-analyze.md)）。新しい `animate.enter` / `animate.leave`（[animations のコンパイルの章](../animations/02-animations-compile.md)）と古い DSL を 1 つのコンポーネントで混ぜられないようにする検査で、2025-10-21 の e039c6be027 で入りました。

1. **26〜27 行目**

   `CombinedRecursiveAstVisitor`（テンプレートの要素と式をすべてたどる訪問者）でテンプレート全体を回ります。
2. **40〜44 行目**

   要素の静的な属性（`animate.enter="fade-in"`）の名前を比べます。
3. **45〜49 行目**

   要素の入力の束縛（`[animate.leave]="cls"`）の名前を比べます。
4. **50 行目**

   子の要素へ進みます。`@if` の中や `<ng-template>` の中の要素も、親の訪問者がたどるので見つかります。

> [!WARNING]
> **ハマりどころ**
>
> 見ているのは `element.attributes` と `element.inputs` だけで、`element.outputs` を見ていません。`animate.leave` には関数を呼ぶ書き方 `(animate.leave)="onLeave($event)"` もあり、この形は出力（イベントの束縛）としてパースされます。22.2.7 で `animations: []` と `<div (animate.leave)="onLeave($event)">` を同じコンポーネントに書くと、NG2027 は出ず、出力の JS に `ɵɵanimateLeaveListener` が出ました（`(animate.enter)` も同じで `ɵɵanimateEnterListener`）。spec（ngtsc\_spec.ts の :314 と :336 の it）が試しているのは属性の形だけです。手元の記録は `t2.mjs` の 4 つの入力で、属性と `[ ]` の形は NG2027、`( )` の 2 つは診断 0 件でした。

## 6. コンポーネントの部品（2）：ShadowDom の selector と外部コンポーネントの親

📄 `angular/packages/compiler-cli/src/ngtsc/annotations/component/src/diagnostics.ts` L32–57 （▶ の行: 40–41, 44–45, 48–49, 52–53）

```ts
32 │ /**
33 │  * Checks whether a selector is a valid custom element tag name.
34 │  * Based loosely on https://github.com/sindresorhus/validate-element-name.
35 │  */
36 │ export function checkCustomElementSelectorForErrors(selector: string): string | null {
37 │   // Avoid flagging components with an attribute or class selector. This isn't bulletproof since it
38 │   // won't catch cases like `foo[]bar`, but we don't need it to be. This is mainly to avoid flagging
39 │   // something like `foo-bar[baz]` incorrectly.
40 ▶   if (selector.includes('.') || (selector.includes('[') && selector.includes(']'))) {
41 ▶     return null;
42 │   }
43 │ 
44 ▶   if (!/^[a-z]/.test(selector)) {
45 ▶     return 'Selector of a ShadowDom-encapsulated component must start with a lower case letter.';
46 │   }
47 │ 
48 ▶   if (/[A-Z]/.test(selector)) {
49 ▶     return 'Selector of a ShadowDom-encapsulated component must all be in lower case.';
50 │   }
51 │ 
52 ▶   if (!selector.includes('-')) {
53 ▶     return 'Selector of a component that uses ViewEncapsulation.ShadowDom must contain a hyphen.';
54 │   }
55 │ 
56 │   return null;
57 │ }
```

`encapsulation: ViewEncapsulation.ShadowDom`（または `ExperimentalIsolatedShadowDom`）のコンポーネントは、ホストの要素に `attachShadow` します。ブラウザは shadow root を付けられる要素を、決まった組み込みの要素か「カスタム要素として正しい名前」に限るので、selector の要素名を先に検査します。コンポーネントの handler はこの関数の答えが `null` でなければ `COMPONENT_INVALID_SHADOW_DOM_SELECTOR`（NG2009）にします。

1. **40〜42 行目**

   `.` を含むか、`[` と `]` を両方含めば属性かクラスの selector とみなして検査しません。37〜39 行目のコメントのとおり、厳密な解析ではありません。
2. **44〜45 行目**

   小文字の英字で始まらなければエラー（数字や `-` で始まる名前）。
3. **48〜49 行目**

   大文字を含めばエラー。デモの `selector: 'AppCard'` は 44 行目で先に当たり、「must start with a lower case letter」になります。
4. **52〜53 行目**

   `-` を含まなければエラー。カスタム要素の名前の規則です。

この関数は selector を CSS として分解しないので、`'app-a, appB'` のようにカンマで並べた selector は文字列全体で検査され、48 行目の大文字の検査に当たります。

📄 `angular/packages/compiler-cli/src/ngtsc/annotations/component/src/foreign_component.ts` L39–50 （▶ の行: 42, 45）

```ts
39 │ /**
40 │  * The intrinsic property name used to project children into a foreign component.
41 │  */
42 ▶ const CHILDREN = 'children';
43 │ 
44 │ /**
45 ▶  * Analyzes the template for invalid use of features relating to foreign components.
46 │  *
47 │  * @param template The template to analyze.
48 │  * @param foreignMatcher A matcher that can be used to identify foreign components.
49 │  * @returns A list of diagnostics that should be reported for the template.
50 │  */
```

📄 `angular/packages/compiler-cli/src/ngtsc/annotations/component/src/foreign_component.ts` L175–201 （▶ の行: 176–179, 184, 191）

```ts
175 │   override visitTemplate(template: TmplAstTemplate): void {
176 ▶     const prevParent = this.currentParent;
177 ▶     this.currentParent = template;
178 ▶     super.visitTemplate(template);
179 ▶     this.currentParent = prevParent;
180 │   }
181 │ 
182 │   override visitDeferredBlock(deferred: TmplAstDeferredBlock): void {
183 │     const prevParent = this.currentParent;
184 ▶     this.currentParent = deferred;
185 │     super.visitDeferredBlock(deferred);
186 │     this.currentParent = prevParent;
187 │   }
188 │ 
189 │   override visitDeferredBlockPlaceholder(block: TmplAstDeferredBlockPlaceholder): void {
190 │     const prevParent = this.currentParent;
191 ▶     this.currentParent = block;
192 │     super.visitDeferredBlockPlaceholder(block);
193 │     this.currentParent = prevParent;
194 │   }
195 │ 
196 │   override visitDeferredBlockError(block: TmplAstDeferredBlockError): void {
197 │     const prevParent = this.currentParent;
198 │     this.currentParent = block;
199 │     super.visitDeferredBlockError(block);
200 │     this.currentParent = prevParent;
201 │   }
```

foreign\_component.ts は、`foreignImports`（Angular でない外部のコンポーネントをテンプレートに置く、内部向けの仕組み）の使い方を検査します。42 行目の `'children'` は、外部のコンポーネントに子を渡すときの決まったプロパティ名です。175〜201 行目は、どの訪問のメソッドも「今の親を退避 → 自分を親にする → 子をたどる → 戻す」の 4 行を繰り返します。`<ng-template>`・`@defer` とその 3 つの枝（ここまでが引用）と、その後ろの `@switch`・`@for`・`@if` とその枝・`<ng-content>` も同じ形です。制御フローのブロックも親になるので、外部コンポーネントの中で `@if` の中に書いた `@content` は「直下ではない」と判定されます。検査の本体と診断の一覧は[外部コンポーネントのコンパイラの章](../fgn/05-fgn-compiler.md)の 4 節で読みました。

## 7. DEMO：@Directive の形を切り替える

> **🧪 記録：@angular/compiler-cli 22.2.7 の NgtscProgram で emit した結果**
>
> これは記録です。記録のスクリプト（下）が、場面ごとに小さな `demo.ts` を書き、`NgtscProgram` の診断を集めて emit し、`TraitCompiler` の記録（private な `compilation` の `recordFor`）から `DirectiveHandlerData` の一部を取り出しました。ページではコンパイラを読み込みません。
>
> コンパイラの option（既定に足したもの）: `{}`
>
> ▶ [このデモはサイトで動かせます](https://angular-deep-dive-cyan.vercel.app/chapter/anx-directive-handler-rest)

見比べると、次のことが分かります。

- 「抽象 @Directive() と派生」：`Base` の `selector` は `null`、ɵdir に `selectors` がありません。`Child` の `baseClass` は `Reference(Base)` です。
- 「extends mixin(...)」：`baseClass` は `'dynamic'` ですが、`usesInheritance` は真で、ɵdir に `ɵɵInheritDefinitionFeature` が付きます。
- 「selector の無い host directive」：selector の無い standalone の `Role` は、host directive としてなら使えます。`AppButton` の `hostDirectives` に `inputs: {role: 'appRole'}` が入ります。
- 「host directive の誤り」：resolve の `validateHostDirectives` から NG2014（standalone でない）と NG2017（無い入力）が出ます。
- 「selector の無いものを NgModule で宣言」：NG2004 はディレクティブの handler ではなく NgModule の resolve から出ます（[第 9 回](09-anx-ngmodule-resolve.md)）。
- 「providers に @Injectable の無いクラス」：`providersRequiringFactory` に `Reference(Dep)` が入り、resolve で NG2005 になります。
- 「jit: true」：handler は空の結果を返すので ɵdir が無く、デコレーターが `__decorate` のまま残ります。

📄 `記録のスクリプト ch7.mjs（場面の定義）`

```
// 第 7 回の記録。@Directive の形を切り替えて、DirectiveDecoratorHandler の analyze の結果・診断・出力を残す。
import fs from 'node:fs';
import { runScenes, refName } from './scene-lib.mjs';
import { writeData } from './rec.mjs';

const BASE = `import {Directive, Input, OnDestroy} from '@angular/core';

@Directive()
export abstract class Base implements OnDestroy {
  @Input() color = 'yellow';
  ngOnDestroy() {}
}

@Directive({selector: '[appChild]'})
export class Child extends Base {
  @Input() size = 1;
}
`;
const MIXIN = `import {Directive, Input} from '@angular/core';

class Plain {}
function mixin<T extends new (...a: any[]) => {}>(b: T) { return class extends b {}; }

@Directive({selector: '[appMixed]'})
export class Mixed extends mixin(Plain) {
  @Input() size = 1;
}
`;
const HOSTDIR = `import {Directive, Input, input} from '@angular/core';

// selector の無い standalone のディレクティブ（host directive 専用）
@Directive({host: {'[attr.role]': 'role()'}})
export class Role {
  role = input('button');
}

@Directive({
  selector: '[appButton]',
  hostDirectives: [{directive: Role, inputs: ['role: appRole']}],
})
export class AppButton {}
`;
const HOSTDIR_BAD = `import {Directive, input} from '@angular/core';

@Directive({standalone: false})
export class Role {
  role = input('button');
}

@Directive({
  selector: '[appButton]',
  hostDirectives: [{directive: Role, inputs: ['missing']}],
})
export class AppButton {}
`;
const NOSEL_MODULE = `import {Directive, Input, NgModule} from '@angular/core';

@Directive({standalone: false})
export class NoSel {
  @Input() a = 1;
}

@NgModule({declarations: [NoSel]})
export class M {}
`;
const PROVIDERS = `import {Directive} from '@angular/core';

export class Dep {
  constructor(name: string) {}
}

@Directive({selector: '[appUses]', providers: [Dep]})
export class Uses {}
`;
const HOST_TC = `import {Directive} from '@angular/core';

@Directive({selector: '[appTitle]', host: {'[title]': 'label'}})
export class Title {
  text = 'hello';
}
`;
const JIT = `import {Directive, Input} from '@angular/core';

@Directive({selector: '[appJit]', jit: true})
export class Jit {
  @Input() a = 1;
}
`;
const MODES = `import {Directive, Input} from '@angular/core';

@Directive({selector: '[appSize]', host: {'[style.width.px]': 'size'}})
export class Size {
  @Input({transform: (v: string | number) => Number(v)}) size = 0;
}
`;
const ANIM = `import {Component} from '@angular/core';

@Component({
  selector: 'app-anim',
  template: '<div animate.enter="fade-in">hi</div>',
  animations: [],
})
export class Anim {}
`;
const SHADOW = `import {Component, ViewEncapsulation} from '@angular/core';

@Component({
  selector: 'AppCard',
  template: '<slot></slot>',
  encapsulation: ViewEncapsulation.ShadowDom,
})
export class Card {}
`;

const defs = [
  { key: 'abstract', group: '形', label: '抽象 @Directive() と派生', files: { 'demo.ts': BASE }, show: ['demo.js', 'demo.d.ts'] },
  { key: 'mixin', group: '形', label: 'extends mixin(...)', files: { 'demo.ts': MIXIN } },
  { key: 'hostdir', group: '形', label: 'selector の無い host directive', files: { 'demo.ts': HOSTDIR } },
  { key: 'hostdirBad', group: '形', label: 'host directive の誤り', files: { 'demo.ts': HOSTDIR_BAD } },
  { key: 'noselModule', group: '形', label: 'selector の無いものを NgModule で宣言', files: { 'demo.ts': NOSEL_MODULE } },
  { key: 'providers', group: '形', label: 'providers に @Injectable の無いクラス', files: { 'demo.ts': PROVIDERS } },
  { key: 'jit', group: '形', label: 'jit: true', files: { 'demo.ts': JIT } },
  { key: 'hostTcOn', group: 'host の型チェック', label: 'typeCheckHostBindings: 既定（true）', files: { 'demo.ts': HOST_TC } },
  { key: 'hostTcOff', group: 'host の型チェック', label: 'typeCheckHostBindings: false', files: { 'demo.ts': HOST_TC }, ng: { typeCheckHostBindings: false } },
  { key: 'full', group: 'compile の 3 つ', label: 'full', files: { 'demo.ts': MODES }, ng: { compilationMode: 'full' }, show: ['demo.js', 'demo.d.ts'] },
  { key: 'partial', group: 'compile の 3 つ', label: 'partial', files: { 'demo.ts': MODES }, ng: { compilationMode: 'partial' }, show: ['demo.js'] },
  { key: 'local', group: 'compile の 3 つ', label: 'experimental-local', files: { 'demo.ts': MODES }, ng: { compilationMode: 'experimental-local' }, show: ['demo.js'] },
  { key: 'anim', group: 'コンポーネントの部品', label: 'animations と animate.enter', files: { 'demo.ts': ANIM } },
  { key: 'shadow', group: 'コンポーネントの部品', label: 'ShadowDom と selector', files: { 'demo.ts': SHADOW } },
];

const scenes = runScenes(defs, (t) => {
  const a = t.analysis;
  if (!a) return { analysis: null };
  if (!('typeCheckMeta' in a)) return { analysis: '（ディレクティブ以外）' };
  return {
    baseClass: a.baseClass === null ? null : a.baseClass === 'dynamic' ? 'dynamic' : refName(a.baseClass),
    selector: a.meta.selector,
    isStandalone: a.meta.isStandalone,
    usesInheritance: a.meta.usesInheritance,
    providersRequiringFactory: a.providersRequiringFactory ? [...a.providersRequiringFactory].map(refName) : null,
    hostDirectives: a.hostDirectives ? a.hostDirectives.map((h) => ({ directive: refName(h.directive), inputs: h.inputs, outputs: h.outputs })) : null,
    isPoisoned: a.isPoisoned,
    typeCheckMeta: {
      hasNgTemplateContextGuard: a.typeCheckMeta.hasNgTemplateContextGuard,
      coercedInputFields: [...a.typeCheckMeta.coercedInputFields],
      isGeneric: a.typeCheckMeta.isGeneric,
    },
    hostBindingNodes: {
      hostObjectLiteralBindings: a.hostBindingNodes.hostObjectLiteralBindings.length,
      hostBindingDecorators: a.hostBindingNodes.hostBindingDecorators.length,
      hostListenerDecorators: a.hostBindingNodes.hostListenerDecorators.length,
    },
    'resources.hostBindings': a.resources.hostBindings.size,
  };
});

const script = fs.readFileSync(new URL(import.meta.url), 'utf8');
const lib = fs.readFileSync(new URL('./rec.mjs', import.meta.url), 'utf8') + '\n' + fs.readFileSync(new URL('./scene-lib.mjs', import.meta.url), 'utf8');
writeData(process.argv[2], { SCENES: scenes, RECORD_SCRIPT: script, RECORD_LIB: lib }, '第 7 回の記録（手元の記録のスクリプト ch7.mjs を走らせた出力）');
console.log(scenes.map((s) => s.key + ' ' + s.diagnostics.map((d) => d.code).join(',')).join('\n'));

```

📄 `記録のスクリプトの共通部分 rec.mjs と scene-lib.mjs`

```js
// 記録の共通部分。_pkg の @angular/compiler-cli 22.2.7 の NgtscProgram で、小さな入力を emit する。
// 入力: files（ファイル名 → 中身）、ng（angularCompilerOptions に相当するもの。compilationMode など）
// 出力: 診断（コードと文）、出た .js・.d.ts、TraitCompiler の記録の一部（学習用に private を覗く）
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';

const HERE = path.dirname(new URL(import.meta.url).pathname);
const PKG = path.resolve(HERE, '..', '_pkg');
const req = createRequire(path.join(PKG, 'package.json'));
const load = (id) => import(pathToFileURL(req.resolve(id)).href);
export const { default: ts } = await load('typescript');
export const cli = await load('@angular/compiler-cli');
export const VERSION = cli.VERSION.full;

function codeOf(d) {
  const c = String(d.code);
  return c.startsWith('-99') ? 'NG' + c.slice(3) : 'TS' + c;
}

export function compile(files, ng = {}, { inspect } = {}) {
  const dir = fs.mkdtempSync(path.join(HERE, 'tmp-'));
  try {
    fs.symlinkSync(path.join(PKG, 'node_modules'), path.join(dir, 'node_modules'), 'dir');
    const roots = [];
    for (const [name, text] of Object.entries(files)) {
      const f = path.join(dir, name);
      fs.mkdirSync(path.dirname(f), { recursive: true });
      fs.writeFileSync(f, text);
      if (name.endsWith('.ts')) roots.push(f);
    }
    const options = {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.ES2022,
      moduleResolution: ts.ModuleResolutionKind.Bundler,
      experimentalDecorators: true,
      strict: true,
      skipLibCheck: true,
      declaration: true,
      outDir: path.join(dir, 'out'),
      rootDir: dir,
      strictTemplates: true,
      ...ng,
    };
    const host = ts.createCompilerHost(options);
    const program = new cli.NgtscProgram(roots, options, host);
    const raw = [
      ...program.getTsSyntacticDiagnostics(),
      ...program.getTsSemanticDiagnostics(),
      ...program.getNgStructuralDiagnostics(),
      ...program.getNgSemanticDiagnostics(),
    ];
    const res = program.emit();
    raw.push(...(res.diagnostics ?? []));
    const diagnostics = raw.map((d) => ({
      code: codeOf(d),
      category: ['warning', 'error', 'suggestion', 'message'][d.category],
      file: d.file ? path.relative(dir, d.file.fileName) : null,
      line: d.file && d.start !== undefined ? d.file.getLineAndCharacterOfPosition(d.start).line + 1 : null,
      text: ts.flattenDiagnosticMessageText(d.messageText, '\n').split(dir).join('<work>'),
    }));
    const out = {};
    const outDir = path.join(dir, 'out');
    const walk = (p) => {
      if (!fs.existsSync(p)) return;
      for (const e of fs.readdirSync(p, { withFileTypes: true })) {
        const q = path.join(p, e.name);
        if (e.isDirectory()) walk(q);
        else out[path.relative(outDir, q)] = fs.readFileSync(q, 'utf8').split(dir).join('<work>');
      }
    };
    walk(outDir);
    let peek = null;
    if (inspect) {
      const compilation = program.compiler['compilation'];
      peek = inspect({ program, compilation, ts, dir, file: (n) => program.getTsProgram().getSourceFile(path.join(dir, n)) });
    }
    return { diagnostics, out, peek };
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

// TraitCompiler の記録から、指定ファイルのクラスごとに handler 名と analysis を取り出す
export function traitsOf({ compilation, file }, fileName, pick) {
  const sf = file(fileName);
  const res = [];
  for (const stmt of sf.statements) {
    if (!ts.isClassDeclaration(stmt) || !stmt.name) continue;
    const record = compilation.traitCompiler.recordFor(stmt);
    for (const trait of record?.traits ?? []) {
      res.push({
        class: stmt.name.text,
        handler: trait.handler.name,
        state: ['Pending', 'Analyzed', 'Resolved', 'Skipped'][trait.state] ?? trait.state,
        ...(pick ? pick(trait, stmt) : {}),
      });
    }
  }
  return res;
}

// 出力の JS / .d.ts から、クラスの static の定義などを読みやすく残す（全体はそのまま）
export function writeData(file, exportsObj, header) {
  let s = `// 自動生成 — 手で編集しないこと。\n// ${header}\n// @angular/compiler-cli ${VERSION} を Node で動かした結果をそのまま入れている。\n\n`;
  for (const [k, v] of Object.entries(exportsObj)) {
    s += `export const ${k} = ${JSON.stringify(v, null, 2)};\n\n`;
  }
  for (const bad of ['/Us' + 'ers/', '/priv' + 'ate/tmp', 'scratch' + 'pad', 'Use' + 'rs-ka' + 'zu', '_bazel' + '_kazu']) {
    if (s.includes(bad)) throw new Error('path leaked: ' + bad);
  }
  fs.writeFileSync(file, s);
}

// 場面を回して、ページで再生する形（Scene[]）にする共通部分
import { compile, traitsOf } from './rec.mjs';

export function refName(v) {
  if (v === null || v === undefined) return null;
  if (typeof v === 'string') return v;
  if (v.node && v.node.name) return 'Reference(' + v.node.name.text + ')';
  return String(v);
}

export function runScenes(defs, pick) {
  const scenes = [];
  for (const d of defs) {
    const files = d.files;
    const r = compile(files, d.ng ?? {}, {
      inspect: pick ? (c) => traitsOf(c, d.peekFile ?? Object.keys(files).find((f) => f.endsWith('.ts')), (t, s) => pick(t, s, d)) : undefined,
    });
    const outputs = [];
    for (const want of d.show ?? ['demo.js']) {
      if (r.out[want] !== undefined) outputs.push({ name: want, text: trimOut(r.out[want]) });
      else outputs.push({ name: want, text: '（出力なし）' });
    }
    scenes.push({
      key: d.key,
      group: d.group ?? '',
      label: d.label,
      note: d.note ?? '',
      options: JSON.stringify(d.ng ?? {}),
      files: Object.entries(files).map(([name, text]) => ({ name, text })),
      diagnostics: r.diagnostics,
      outputs,
      peek: r.peek ? JSON.stringify(r.peek, null, 2) : '',
    });
  }
  return scenes;
}

function trimOut(s) {
  return s.replace(/\n\/\/# sourceMappingURL=.*$/m, '').trimEnd() + '\n';
}

```

## ここまでの呼び出し

- `TraitCompiler.analyzeClass` — transform/src/compilation.ts — *解析の章*
  - `DirectiveDecoratorHandler.analyze` — directive/src/handler.ts L200 — *providersRequiringFactory（L247）・DirectiveHandlerData を返す*
  - `DirectiveDecoratorHandler.symbol` — handler.ts L290 — *DirectiveSymbol（意味のグラフ）*
  - `DirectiveDecoratorHandler.register` — handler.ts L304 — *resourceRegistry・injectableRegistry にも登録（L346〜349）*
  - `DirectiveDecoratorHandler.typeCheck` — handler.ts L352 — *createHostElement → ctx.addDirective（host binding だけ）*
  - `DirectiveDecoratorHandler.resolve` — handler.ts L401 — *local なら何もしない*
  - `compileFull / compilePartial / compileLocal` — handler.ts L461 / L484 / L507 — *partial だけ ɵɵngDeclare\**
- `ComponentDecoratorHandler.analyze` — component/src/handler.ts — *第 1 回*
  - `analyzeTemplateForAnimations` — component/src/animations.ts L23 — *animations があるときだけ。NG2027*
  - `checkCustomElementSelectorForErrors` — component/src/diagnostics.ts L36 — *ShadowDom のときだけ。NG2009*
  - `analyzeForeignComponentFeatures` — component/src/foreign\_component.ts L51 — *親の追跡（L175〜）*

## テストと直し方

- 単体テスト：`annotations/directive/test/directive_spec.ts` の `describe('DirectiveDecoratorHandler')`（:54）の 4 つの it は、detect と analyze しか呼びません。`typeCheck`・`compilePartial`・`compileLocal` を直接呼ぶ単体テストはありません。
- 結合テスト：animations の衝突は `test/ngtsc/ngtsc_spec.ts` の `it('should throw an error when legacy animations are used with animate.enter')`（:314）と `... with animate.leave`（:336）、ShadowDom の selector は `describe('shadow DOM selector diagnostics')`（:10695）の 6 つの it、host binding の型チェックを切る option は `host_bindings_type_check_spec.ts` の `it('should not check host bindings if the compiler flag is disabled')`（:763）です。

📄 `ターミナル（../angular で実行）`

```
cd ../angular
pnpm bazel test //packages/compiler-cli/src/ngtsc/annotations/directive/test \
  --nocache_test_results --test_output=all
pnpm bazel test //packages/compiler-cli/test/ngtsc:ngtsc \
  --nocache_test_results --test_output=all \
  '--test_arg=--filter=legacy animations are used|shadow DOM selector diagnostics|should not check host bindings if the compiler flag is disabled|should compile abstract Directives without errors'
```

📄 `出力（抜粋。2026-12-02 に実行）`

```
==================== Test output for //packages/compiler-cli/src/ngtsc/annotations/directive/test:test:
92 specs, 0 failures
//packages/compiler-cli/src/ngtsc/annotations/directive/test:test        PASSED in 1.8s

==================== Test output for //packages/compiler-cli/test/ngtsc:ngtsc (shard 4 of 4):
Ran 10 of 6724 specs
10 specs, 0 failures
==================== Test output for //packages/compiler-cli/test/ngtsc:ngtsc (shard 3 of 4):
Ran 11 of 6725 specs
11 specs, 0 failures
==================== Test output for //packages/compiler-cli/test/ngtsc:ngtsc (shard 1 of 4):
Ran 9 of 6723 specs
9 specs, 0 failures
==================== Test output for //packages/compiler-cli/test/ngtsc:ngtsc (shard 2 of 4):
Ran 10 of 6724 specs
10 specs, 0 failures
//packages/compiler-cli/test/ngtsc:ngtsc                                 PASSED in 5.6s
```

単体テストの 92 件は、directive/test の 2 つの spec（directive\_spec.ts と initializer\_functions\_spec.ts）を 4 つの偽のファイルシステムで走らせた合計です。結合テストは 4 つの shard の合計 40 件で、選んだ 10 個の it × 4 つのファイルシステムです（「of」の後ろは、どの shard でも「外れた 6714 件 + その shard で走った件数」）。

1. **animations の検査に出力の形を足すなら**

   animations.ts の `AnimationsAnalyzer.visitElement`（39 行目）に `element.outputs` の名前の比べを足し、ngtsc\_spec.ts の :314 と :336 の it の隣に `(animate.leave)="fn($event)"` と `animations: []` の it を足します。
2. **typeCheck を確かめるなら**

   host\_bindings\_type\_check\_spec.ts の `env.driveDiagnostics()` の形にならい、`@Directive` の host に壊れた式を書く it を足します（今ある it の多くは `@Component` で書かれています）。
3. **compileLocal の重複**

   handler.ts の 507〜528 行目は `compileFull` の写しです。片方だけを直すと local と full の出力がずれるので、直すときは test/ngtsc/local\_compilation\_spec.ts の出力の比べで両方を確かめます。

## 聞かれそうな質問

**Q. @Directive のクラスも型チェックされるのですか？**

host binding だけです。handler.ts 357〜361 行目のとおり、`typeCheckHostBindings` が真のときに、373 行目で host の束縛から仮の要素を作り、390 行目で型チェックの文脈に足します。テンプレートを持たないので、393 行目の引数は `null` です。

**Q. experimental-local でコンパイルすると、ディレクティブの出力は変わりますか？**

変わりません。`compileLocal`（513〜527 行目）は `compileFull` と同じ関数を同じ順に呼びます。変わるのは診断で、resolve が local では何もしないので、NG2005（providers のファクトリ）や host directive の検査の誤りが出ません。

**Q. DirectiveSymbol に親クラスが入るのはいつですか？**

resolve です。symbol（290〜302 行目）では入れず、resolve で `analysis.baseClass` がクラスへの参照なら `symbol.baseClass` に親の記号を入れます。親が `'dynamic'` のときは入らないので、symbol.ts 163〜164 行目の比べでは親の変化は見えません。

**Q. animations と animate.leave を一緒に書くと必ずエラーになりますか？**

属性（`animate.leave="cls"`）と入力（`[animate.leave]="expr"`）の形だけです。animations.ts 40〜49 行目が見るのはその 2 つで、`(animate.leave)="fn($event)"` のイベントの形は見ていません。22.2.7 で試すと NG2027 は出ませんでした。

**Q. ShadowDom のコンポーネントで selector: 'AppCard' がエラーになるのはなぜですか？**

component/src/diagnostics.ts 44 行目で、小文字の英字で始まらない selector を NG2009 にするからです。shadow root を付けられるカスタム要素の名前は、小文字で始まり、大文字を含まず（48 行目）、`-` を含む（52 行目）必要があります。属性やクラスの selector（40 行目）は検査しません。

## 読み終えて

- `DirectiveHandlerData` は compiler に渡す `meta` と、register・typeCheck・resolve が使う欄（providersRequiringFactory・hostBindingNodes・resources など）の器
- ディレクティブの `typeCheck` は host binding だけを、仮の host の要素にして型チェックの文脈に足す
- `compilePartial` は `ɵɵngDeclare*` を出し、`compileLocal` は `compileFull` と同じ。local の違いは resolve が何もしないこと
- animations.ts は属性と入力だけを見るので、`(animate.leave)` の形は NG2027 にならない
- ShadowDom の selector の検査は文字列の規則 3 つ。外部コンポーネントの検査は、制御フローのブロックも「親」として追う

---

← 前: [関数で書く API を見つける：input()・model()・output()・viewChild()](06-anx-signal-apis.md)  
次: [@NgModule を読む：NgModuleDecoratorHandler.analyze](08-anx-ngmodule-analyze.md) →
