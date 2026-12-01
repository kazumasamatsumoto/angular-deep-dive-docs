[目次](../README.md) › [デコレーターの解析の読み残し：@Component・@Directive・@NgModule・@Injectable の handler を行で埋める](README.md) › 第 2 回 / 全 12 回

# コンポーネントを解決して書き出す：resolve・compileFull・compilePartial・compileLocal

> component/src/handler.ts の symbol・register・resolve・compile\*：ComponentResolutionData の 4 つの欄、ローカルのコンパイルでの名前付き deferredImports、全体を見ないと出せない診断（providers・deferredImports の重複）、full・partial・experimental-local の 3 つの書き出し方の違い、循環のときの setComponentScope と partial の NG3003、外部ファイルだけの変更（updateResources）。

angular/angular · 読了 約 13 分 · 発展 · [サイトで読む（デモが動きます）](https://angular-deep-dive-cyan.vercel.app/chapter/anx-component-resolve)

---

この章では、[第 1 回](01-anx-component-analyze.md)の analyze が作った `ComponentAnalysisData` が、`symbol`・`register`・`resolve` を通って `ComponentResolutionData` になり、`compileFull`・`compilePartial`・`compileLocal` のどれかで書き出されるまでを読みます。同じコンポーネントを 3 つの書き出し方（full・partial・experimental-local）で emit した JS の違いと、import の循環があるときの `ɵɵsetComponentScope` を、本物の ngtsc の記録で見比べます。

読む対象は `packages/compiler-cli/src/ngtsc/annotations/component/src/handler.ts` の 1095〜1784 行目と 2229〜2873 行目、`metadata.ts` の `ComponentResolutionData` です。resolve の中心（スコープから依存を決める `resolveComponentDependencies`・`componentDependenciesToDeclarations`）は[使ったものだけを依存にする章](../standalone/04-standalone-used-only.md)と[NgModule のスコープの章](../ngmodule/04-ngmodule-compilation-scope.md)、循環の扱い（`handleDependencyCycles`）は[import の循環の章](../ngtsc/16-ngtsc-cycles.md)、`@defer` の依存の分け方は[@defer の依存の章](../standalone/11-standalone-defer-deps.md)、compileFull の中身は[compiler-entry の章](../compiler/02-compiler-entry.md)、partial の出力を読む側は[リンカーの章](../cli/06-cli-linker.md)で読みました。ここではそのあいだに残る行を読みます。

1. [1. @Component を読む](01-anx-component-analyze.md)
2. **2. コンポーネントを解決して書き出す**（この章）
3. [3. templateUrl と styleUrls を読む](03-anx-component-resources.md)
4. [4. @Directive の共通の解析（1）](04-anx-directive-shared-host.md)
5. [5. @Directive の共通の解析（2）](05-anx-directive-shared-io.md)
6. [6. 関数で書く API を見つける](06-anx-signal-apis.md)
7. [7. DirectiveDecoratorHandler の残り](07-anx-directive-handler-rest.md)
8. [8. @NgModule を読む](08-anx-ngmodule-analyze.md)
9. [9. NgModule を解決して書き出す](09-anx-ngmodule-resolve.md)
10. [10. @Injectable と @Pipe と @Service](10-anx-injectable-pipe.md)
11. [11. handler が共有する道具と診断](11-anx-common-tools.md)
12. [12. spec と issue](12-anx-tests-issues.md)

## 1. symbol と register：ほかのクラスから見えるようにする

📄 `angular/packages/compiler-cli/src/ngtsc/annotations/component/src/handler.ts` L1095–1107 （▶ の行: 1096, 1098, 1100, 1103）

```ts
1095 │   symbol(node: ClassDeclaration, analysis: Readonly<ComponentAnalysisData>): ComponentSymbol {
1096 ▶     const typeParameters = extractSemanticTypeParameters(node);
1097 │ 
1098 ▶     return new ComponentSymbol(
1099 │       node,
1100 ▶       analysis.meta.selector,
1101 │       analysis.inputs,
1102 │       analysis.outputs,
1103 ▶       analysis.meta.exportAs,
1104 │       analysis.typeCheckMeta,
1105 │       typeParameters,
1106 │     );
1107 │   }
```

`symbol` は差分ビルドの「意味のグラフ」に入れる記号（`ComponentSymbol`）を作ります。1096 行目でクラスの型引数も記録するので、型引数が変わったときに使う側の型チェックを作り直せます（[意味のグラフの章](../ngtsc/15-ngtsc-semantic-graph.md)）。

📄 `angular/packages/compiler-cli/src/ngtsc/annotations/component/src/handler.ts` L1109–1131 （▶ の行: 1112–1113, 1115, 1118, 1123–1124, 1129）

```ts
1109 │   register(node: ClassDeclaration, analysis: ComponentAnalysisData): void {
1110 │     // Register this component's information with the `MetadataRegistry`. This ensures that
1111 │     // the information about the component is available during the compile() phase.
1112 ▶     const ref = new Reference(node);
1113 ▶     this.metaRegistry.registerDirectiveMetadata({
1114 │       kind: MetaKind.Directive,
1115 ▶       matchSource: MatchSource.Selector,
1116 │       ref,
1117 │       name: node.name.text,
1118 ▶       selector: analysis.meta.selector,
1119 │       exportAs: analysis.meta.exportAs,
1120 │       inputs: analysis.inputs,
1121 │       inputFieldNamesFromMetadataArray: analysis.inputFieldNamesFromMetadataArray,
1122 │       outputs: analysis.outputs,
1123 ▶       queries: analysis.meta.queries.map((query) => query.propertyName),
1124 ▶       isComponent: true,
1125 │       baseClass: analysis.baseClass,
1126 │       hostDirectives: analysis.hostDirectives,
1127 │       ...analysis.typeCheckMeta,
1128 │       isPoisoned: analysis.isPoisoned,
1129 ▶       isStructural: false,
1130 │       isStandalone: analysis.meta.isStandalone,
1131 │       isSignal: analysis.meta.isSignal,
```

📄 `angular/packages/compiler-cli/src/ngtsc/annotations/component/src/handler.ts` L1132–1153 （▶ の行: 1132, 1137, 1141–1142, 1149–1151）

```ts
1132 ▶       imports: analysis.resolvedImports,
1133 │       foreignImports: analysis.foreignImports,
1134 │       rawImports: analysis.rawImports,
1135 │       deferredImports: analysis.resolvedDeferredImports,
1136 │       deferredImportsByBlock: analysis.resolvedDeferredImportsByBlock,
1137 ▶       animationTriggerNames: analysis.legacyAnimationTriggerNames,
1138 │       schemas: analysis.schemas,
1139 │       decorator: analysis.decorator,
1140 │       assumedToExportProviders: false,
1141 ▶       ngContentSelectors: analysis.template.ngContentSelectors,
1142 ▶       preserveWhitespaces: analysis.template.preserveWhitespaces ?? false,
1143 │       isExplicitlyDeferred: false,
1144 │       deferredBlocks: null,
1145 │       selectorlessEnabled: analysis.selectorlessEnabled,
1146 │       localReferencedSymbols: analysis.localReferencedSymbols,
1147 │     });
1148 │ 
1149 ▶     this.resourceRegistry.registerResources(analysis.resources, node);
1150 ▶     this.injectableRegistry.registerInjectable(node, {
1151 ▶       ctorDeps: analysis.meta.deps,
1152 │     });
1153 │   }
```

`register` は analyze の直後に呼ばれ、前のビルドの結果を使い回すときも必ず呼ばれます（[解析の章](../ngtsc/07-ngtsc-trait-analyze.md)の約束）。1113〜1147 行目で `DirectiveMeta` を書き込みます（読む側は[メタデータの登録の章](../ngtsc/10-ngtsc-metadata-registry.md)）。1124 行目で `isComponent: true`、1129 行目で `isStructural: false` と決め打ちです（コンポーネントは `*` の構文で使えない）。1123 行目、クエリはプロパティの名前だけに減らします。1132 行目の `imports` は analyze で評価した `resolvedImports` で、ほかの standalone コンポーネントが「この App を imports に書いたとき」の検査に使われます。1141〜1142 行目の `ngContentSelectors` と `preserveWhitespaces` は、テンプレートの型チェックと言語サービスが使います。1149 行目で外部ファイルの表に、1150〜1152 行目でコンストラクタの依存を `InjectableClassRegistry` に入れます（providers の検査がこれを読みます。3 節）。

## 2. ComponentResolutionData とローカルのコンパイルの resolve

📄 `angular/packages/compiler-cli/src/ngtsc/annotations/component/src/metadata.ts` L132–165 （▶ の行: 133–134, 142, 148, 155, 161, 164）

```ts
132 │ export interface ComponentResolutionData {
133 ▶   declarations: R3TemplateDependencyMetadata[];
134 ▶   declarationListEmitMode: DeclarationListEmitMode;
135 │ 
136 │   /**
137 │    * Map of all types that can be defer loaded (ts.ClassDeclaration) ->
138 │    * corresponding import information (reflection `Import`) within
139 │    * the current source file. The `Import` preserves the exported name
140 │    * as seen by the importing module so aliasing is handled correctly.
141 │    */
142 ▶   deferrableDeclToImportDecl: Map<ClassDeclaration, Import>;
143 │ 
144 │   /**
145 │    * Map of `@defer` blocks -> their corresponding dependencies.
146 │    * Required to compile the defer resolver function in `PerBlock` mode.
147 │    */
148 ▶   deferPerBlockDependencies: Map<TmplAstDeferredBlock, DeferredComponentDependency[]>;
149 │ 
150 │   /**
151 │    * Defines how dynamic imports for deferred dependencies should be grouped:
152 │    *  - either in a function on per-component basis (in case of local compilation)
153 │    *  - or in a function on per-block basis (in full compilation mode)
154 │    */
155 ▶   deferBlockDepsEmitMode: DeferBlockDepsEmitMode;
156 │ 
157 │   /**
158 │    * List of deferrable dependencies in the entire component. Used to compile the
159 │    * defer resolver function in `PerComponent` mode.
160 │    */
161 ▶   deferPerComponentDependencies: R3DeferPerComponentDependency[];
162 │ 
163 │   /** Whether the component is standalone and has any directly-imported directive dependencies. */
164 ▶   hasDirectiveDependencies: boolean;
165 │ }
```

resolve が作るのは、[第 1 回](01-anx-component-analyze.md)の 5 節で analyze が空けておいた欄です。133〜134 行目の依存の一覧とその書き方（`DeclarationListEmitMode`：`Direct` は配列のまま、`Closure` は `() => [...]`、`RuntimeResolved` は実行時に組み立てる）、148〜161 行目の `@defer` の依存、164 行目の `hasDirectiveDependencies` です。155 行目の `DeferBlockDepsEmitMode` は、動的 import の関数をブロックごと（`PerBlock`、full と partial）に作るか、コンポーネントに 1 つ（`PerComponent`、ローカル）にするかです。

resolve の入口（1303〜1346 行目）で、`deferredImports` の import 文がほかの用途にも使われていたら NG8014（`DEFERRED_DEPENDENCY_IMPORTED_EAGERLY`）を出して終わり（[@defer の依存の章](../standalone/11-standalone-defer-deps.md)）、ローカルのコンパイルなら次の行に入ります。

📄 `angular/packages/compiler-cli/src/ngtsc/annotations/component/src/handler.ts` L1347–1374 （▶ の行: 1348–1349, 1351–1352, 1355, 1363–1364, 1367）

```ts
1347 │ 
1348 ▶       if (hasBlockSpecificImports) {
1349 ▶         deferBlockDepsEmitMode = DeferBlockDepsEmitMode.PerBlock;
1350 │         for (const [block] of deferBlocks) {
1351 ▶           const blockName = block.definedName;
1352 ▶           if (blockName === null) {
1353 │             diagnostics.push(
1354 │               makeDiagnostic(
1355 ▶                 ErrorCode.DEFER_BLOCK_MISSING_NAME_PARAMETER,
1356 │                 analysis.rawDeferredImports!,
1357 │                 `@defer block must specify a 'name' parameter (e.g. '@defer (name blockName)') when 'deferredImports' is defined.`,
1358 │               ),
1359 │             );
1360 │             continue;
1361 │           }
1362 │ 
1363 ▶           const depsForBlock = analysis.explicitlyDeferredTypesByBlock!.get(blockName);
1364 ▶           if (depsForBlock === undefined) {
1365 │             diagnostics.push(
1366 │               makeDiagnostic(
1367 ▶                 ErrorCode.DEFER_BLOCK_UNKNOWN_NAME_PARAMETER,
1368 │                 analysis.rawDeferredImports!,
1369 │                 `The 'name' parameter references block '${blockName}' which is missing from '@Component.deferredImports'.`,
1370 │               ),
1371 │             );
1372 │             continue;
1373 │           }
1374 │ 
```

📄 `angular/packages/compiler-cli/src/ngtsc/annotations/component/src/handler.ts` L1375–1404 （▶ の行: 1375, 1379, 1381–1382, 1385, 1388–1389, 1392, 1401–1402）

```ts
1375 ▶           const mappedDeps: DeferredComponentDependency[] = depsForBlock.map((dep) => {
1376 │             return {
1377 │               symbolName: dep.symbolName,
1378 │               importPath: dep.importPath,
1379 ▶               isDefaultImport: dep.isDefaultImport,
1380 │               isDeferrable: true,
1381 ▶               typeReference: new o.ExternalExpr({name: dep.symbolName, moduleName: dep.importPath}),
1382 ▶               declaration: null as any,
1383 │             };
1384 │           });
1385 ▶           deferPerBlockDependencies.set(block, mappedDeps);
1386 │         }
1387 │       } else {
1388 ▶         for (const [block] of deferBlocks) {
1389 ▶           if (block.definedName !== null) {
1390 │             diagnostics.push(
1391 │               makeDiagnostic(
1392 ▶                 ErrorCode.DEFER_BLOCK_INVALID_NAME_PARAMETER,
1393 │                 analysis.rawDeferredImports ?? node,
1394 │                 `The 'name' parameter can only be used when '@Component.deferredImports' is defined.`,
1395 │               ),
1396 │             );
1397 │           }
1398 │         }
1399 │       }
1400 │ 
1401 ▶       if (diagnostics.length > 0) {
1402 ▶         return {diagnostics};
1403 │       }
1404 │ 
```

1. **1348〜1349 行目：名前付きの deferredImports があればブロックごと**

   ローカルのコンパイルはスコープが無いので、`@defer` の中のどれが遅らせる依存かを知る手段は、利用者が `deferredImports` に書いた名前だけです。
2. **1352〜1373 行目：名前の食い違いを診断にする**

   `@defer (name blk)` の名前が無ければ NG11100（`DEFER_BLOCK_MISSING_NAME_PARAMETER`）、`deferredImports` に無い名前なら NG11101（`DEFER_BLOCK_UNKNOWN_NAME_PARAMETER`）です。
3. **1375〜1385 行目：依存を import 文の情報だけで作る**

   1381 行目、import のパスと名前から `ExternalExpr` を直接作ります。1382 行目の `declaration: null as any` は、クラスの宣言を読めない（ほかのファイルを見ない）ことの表れです。
4. **1388〜1398 行目：deferredImports が無いのに名前を付けた**

   NG11102（`DEFER_BLOCK_INVALID_NAME_PARAMETER`）です。
5. **1401〜1417 行目：初期値**

   診断があれば 1402 行目で終わり。無ければ 1405〜1417 行目（[standalone のローカルコンパイルの章](../standalone/06-standalone-local-compilation.md)で引用）で、NgModule に属するか imports があれば `RuntimeResolved` にします。DEMO の「experimental-local」の ɵcmp の `dependencies: i0.ɵɵgetComponentDepsFactory(App, [Child, Heavy])` がそれです。

full と partial では、続く 1445〜1513 行目でスコープを引いて依存を決め、`@defer` を分け、循環を調べます（冒頭のリンク先の章）。スコープが無いとき（どの NgModule にも属さない、standalone でもないクラス）だけ、次の関数に落ちます。

📄 `angular/packages/compiler-cli/src/ngtsc/annotations/component/src/handler.ts` L2321–2338 （▶ の行: 2329–2331, 2335）

```ts
2321 │   /**
2322 │    * Locates defer blocks in case scope information is not available.
2323 │    * For example, this happens in the local compilation mode.
2324 │    */
2325 │   private locateDeferBlocksWithoutScope(
2326 │     template: ComponentTemplate,
2327 │   ): Map<TmplAstDeferredBlock, DeferredComponentDependency[]> {
2328 │     const deferBlocks = new Map<TmplAstDeferredBlock, DeferredComponentDependency[]>();
2329 ▶     const directivelessBinder = new R3TargetBinder<DirectiveMeta>(null);
2330 ▶     const bound = directivelessBinder.bind({template: template.nodes});
2331 ▶     const deferredBlocks = bound.getDeferBlocks();
2332 │ 
2333 │     for (const block of deferredBlocks) {
2334 │       // We can't determine the dependencies without a scope so we leave them empty.
2335 ▶       deferBlocks.set(block, []);
2336 │     }
2337 │     return deferBlocks;
2338 │   }
```

2329 行目、ディレクティブを 1 つも知らない binder（テンプレートの要素とディレクティブを結び付ける `R3TargetBinder`）でテンプレートを結び、`@defer` のブロックの場所だけを集めます。2335 行目のとおり依存は空です。

## 3. 全体を見ないと出せない診断

1515〜1521 行目、full と partial だけが `getNonLocalDiagnostics` を呼びます。前半（2229〜2252 行目）の `imports` の検査は[standalone の imports の検査の章](../standalone/03-standalone-imports-check.md)で読みました。その続きです。

📄 `angular/packages/compiler-cli/src/ngtsc/annotations/component/src/handler.ts` L2253–2277 （▶ の行: 2253–2254, 2259, 2265–2267, 2269, 2272）

```ts
2253 ▶     if (analysis.resolvedDeferredImports !== null && analysis.rawDeferredImports !== null) {
2254 ▶       const importDiagnostics = validateStandaloneImports(
2255 │         analysis.resolvedDeferredImports,
2256 │         analysis.rawDeferredImports,
2257 │         this.metaReader,
2258 │         this.scopeReader,
2259 ▶         true /* isDeferredImport */,
2260 │       );
2261 │       diagnostics ??= [];
2262 │       diagnostics.push(...importDiagnostics);
2263 │     }
2264 │ 
2265 ▶     if (
2266 ▶       analysis.providersRequiringFactory !== null &&
2267 ▶       analysis.meta.providers instanceof o.WrappedNodeExpr
2268 │     ) {
2269 ▶       const providerDiagnostics = getProviderDiagnostics(
2270 │         analysis.providersRequiringFactory,
2271 │         analysis.meta.providers!.node,
2272 ▶         this.injectableRegistry,
2273 │       );
2274 │       diagnostics ??= [];
2275 │       diagnostics.push(...providerDiagnostics);
2276 │     }
2277 │ 
```

📄 `angular/packages/compiler-cli/src/ngtsc/annotations/component/src/handler.ts` L2278–2304 （▶ の行: 2278, 2282, 2291, 2297–2298）

```ts
2278 ▶     if (
2279 │       analysis.viewProvidersRequiringFactory !== null &&
2280 │       analysis.meta.viewProviders instanceof o.WrappedNodeExpr
2281 │     ) {
2282 ▶       const viewProviderDiagnostics = getProviderDiagnostics(
2283 │         analysis.viewProvidersRequiringFactory,
2284 │         analysis.meta.viewProviders!.node,
2285 │         this.injectableRegistry,
2286 │       );
2287 │       diagnostics ??= [];
2288 │       diagnostics.push(...viewProviderDiagnostics);
2289 │     }
2290 │ 
2291 ▶     const directiveDiagnostics = getDirectiveDiagnostics(
2292 │       node,
2293 │       this.injectableRegistry,
2294 │       this.evaluator,
2295 │       this.reflector,
2296 │       this.scopeRegistry,
2297 ▶       this.strictCtorDeps,
2298 ▶       'Component',
2299 │     );
2300 │     if (directiveDiagnostics !== null) {
2301 │       diagnostics ??= [];
2302 │       diagnostics.push(...directiveDiagnostics);
2303 │     }
2304 │ 
```

- **2253〜2263 行目**：`deferredImports` にも同じ検査をします。最後の引数 `true` で、NgModule を遅らせる依存に書くことを禁じます（`validateStandaloneImports` の 2909 行目）。
- **2265〜2289 行目**：[第 1 回](01-anx-component-analyze.md)で集めておいた「ファクトリの要るクラス」を、`InjectableClassRegistry`（全クラスの register が済んだ表）と照らし合わせます。2267 行目、`providers` が `WrappedNodeExpr`（ソースの式）のときだけ、つまり利用者が書いたときだけです。DEMO の「providers の検査」は、`@Injectable` の無い `Logger` を providers に書いて NG2005 になった記録で、ɵcmp は出ていません。
- **2291〜2303 行目**：`@Directive` と同じ `getDirectiveDiagnostics`（重複の宣言・継承したコンストラクタ。[@Directive の handler の章](../ngtsc/09-ngtsc-directive-handler.md)の 5 節）を、種類の名前 `'Component'` で呼びます。

📄 `angular/packages/compiler-cli/src/ngtsc/annotations/component/src/handler.ts` L2843–2873 （▶ の行: 2853, 2855, 2857–2858, 2863–2864, 2869）

```ts
2843 │ /**
2844 │  * Validates that `@Component.imports` and `@Component.deferredImports` do not have
2845 │  * overlapping dependencies.
2846 │  */
2847 │ function validateNoImportOverlap(
2848 │   eagerDeps: Array<PipeMeta | DirectiveMeta | NgModuleMeta>,
2849 │   deferredDeps: Array<PipeMeta | DirectiveMeta | NgModuleMeta>,
2850 │   rawDeferredImports: ts.Expression,
2851 │ ) {
2852 │   let diagnostic: ts.Diagnostic | null = null;
2853 ▶   const eagerDepsSet = new Set();
2854 │   for (const eagerDep of eagerDeps) {
2855 ▶     eagerDepsSet.add(eagerDep.ref.node);
2856 │   }
2857 ▶   for (const deferredDep of deferredDeps) {
2858 ▶     if (eagerDepsSet.has(deferredDep.ref.node)) {
2859 │       const classInfo = deferredDep.ref.debugName
2860 │         ? `The \`${deferredDep.ref.debugName}\``
2861 │         : 'One of the dependencies';
2862 │       diagnostic = makeDiagnostic(
2863 ▶         ErrorCode.DEFERRED_DEPENDENCY_IMPORTED_EAGERLY,
2864 ▶         getDiagnosticNode(deferredDep.ref, rawDeferredImports),
2865 │         `\`${classInfo}\` is imported via both \`@Component.imports\` and ` +
2866 │           `\`@Component.deferredImports\`. To fix this, make sure that ` +
2867 │           `dependencies are imported only once.`,
2868 │       );
2869 ▶       break;
2870 │     }
2871 │   }
2872 │   return diagnostic;
2873 │ }
```

`imports` と `deferredImports` の両方に同じクラスを書いたときの検査で、`resolveComponentDependencies` の 1915 行目から呼ばれます。2869 行目の `break` で、最初の 1 つだけを報告します。2 つ重なっていても診断は 1 つです。

## 4. @defer のブロックの名前と、残った配列の分岐

full と partial の `resolveDeferBlocks`（2467 行目〜）のうち、名前付きの `deferredImports` を扱う部分です。名前の無い場合の流れは[@defer の依存の章](../standalone/11-standalone-defer-deps.md)で読みました。

📄 `angular/packages/compiler-cli/src/ngtsc/annotations/component/src/handler.ts` L2495–2519 （▶ の行: 2495–2497, 2500, 2508–2509, 2512）

```ts
2495 ▶       const blockName = deferBlock.definedName;
2496 ▶       if (hasBlockSpecificImports) {
2497 ▶         if (blockName === null) {
2498 │           diagnostics.push(
2499 │             makeDiagnostic(
2500 ▶               ErrorCode.DEFER_BLOCK_MISSING_NAME_PARAMETER,
2501 │               analysisData.rawDeferredImports!,
2502 │               `@defer block must specify a 'name' parameter (e.g. '@defer (name blockName)') when 'deferredImports' is defined.`,
2503 │             ),
2504 │           );
2505 │           continue;
2506 │         }
2507 │ 
2508 ▶         const blockImports = analysisData.resolvedDeferredImportsByBlock!.get(blockName);
2509 ▶         if (blockImports === undefined) {
2510 │           diagnostics.push(
2511 │             makeDiagnostic(
2512 ▶               ErrorCode.DEFER_BLOCK_UNKNOWN_NAME_PARAMETER,
2513 │               analysisData.rawDeferredImports!,
2514 │               `The 'name' parameter references block '${blockName}' which is missing from '@Component.deferredImports'.`,
2515 │             ),
2516 │           );
2517 │           continue;
2518 │         }
2519 │ 
```

📄 `angular/packages/compiler-cli/src/ngtsc/annotations/component/src/handler.ts` L2520–2548 （▶ の行: 2520, 2523, 2526, 2530–2531, 2535, 2539, 2542, 2547）

```ts
2520 ▶         const blockImportsSet = new Set(blockImports.map((ref) => ref.node));
2521 │ 
2522 │         for (const decl of Array.from(deferrableDecls.values())) {
2523 ▶           if (decl.kind === R3TemplateDependencyKind.NgModule) {
2524 │             continue;
2525 │           }
2526 ▶           if (!blockImportsSet.has(decl.ref.node)) {
2527 │             continue;
2528 │           }
2529 │           if (
2530 ▶             decl.kind === R3TemplateDependencyKind.Directive &&
2531 ▶             !usedDirectives.has(decl.ref.node)
2532 │           ) {
2533 │             continue;
2534 │           }
2535 ▶           if (decl.kind === R3TemplateDependencyKind.Pipe && !usedPipes.has(decl.name)) {
2536 │             continue;
2537 │           }
2538 │ 
2539 ▶           deps.push({
2540 │             typeReference: decl.type,
2541 │             symbolName: decl.ref.node.name.text,
2542 ▶             isDeferrable: false,
2543 │             importPath: null,
2544 │             isDefaultImport: false,
2545 │             declaration: decl.ref,
2546 │           });
2547 ▶           allDeferredDecls.add(decl.ref.node);
2548 │         }
```

2497〜2518 行目の 2 つの診断は、2 節のローカルの側と同じ文です。1 つの規則を 2 か所に書いているので、片方だけを直すと食い違います（2026-08-28 の 9f440907e8c は、4 か所の文をまとめて書き換えていました）。2522〜2537 行目、ブロックの依存の候補（`deferrableDecls`）のうち、ブロックの `deferredImports` に書かれていて、かつそのブロックの中で本当に使われたディレクティブ・パイプだけを残します。2542 行目の `isDeferrable: false` は仮の値で、compile の直前の `resolveAllDeferredDependencies`（2344 行目〜、[@defer の依存の章](../standalone/11-standalone-defer-deps.md)）が import 文を消せると分かったものを `true` に変えます。

📄 `angular/packages/compiler-cli/src/ngtsc/annotations/component/src/handler.ts` L2607–2639 （▶ の行: 2607–2610, 2619–2620, 2625, 2627）

```ts
2607 ▶       if (analysisData.rawDeferredImports !== null) {
2608 ▶         if (ts.isArrayLiteralExpression(analysisData.rawDeferredImports)) {
2609 ▶           for (const element of analysisData.rawDeferredImports.elements) {
2610 ▶             this.registerDeferrableCandidate(
2611 │               componentClassDecl,
2612 │               element,
2613 │               false /* isDeferredImport */,
2614 │               allDeferredDecls,
2615 │               eagerlyUsedDecls,
2616 │               resolutionData,
2617 │             );
2618 │           }
2619 ▶         } else if (ts.isObjectLiteralExpression(analysisData.rawDeferredImports)) {
2620 ▶           for (const property of analysisData.rawDeferredImports.properties) {
2621 │             if (!ts.isPropertyAssignment(property)) {
2622 │               continue;
2623 │             }
2624 │             const initializer = property.initializer;
2625 ▶             if (ts.isArrayLiteralExpression(initializer)) {
2626 │               for (const element of initializer.elements) {
2627 ▶                 this.registerDeferrableCandidate(
2628 │                   componentClassDecl,
2629 │                   element,
2630 │                   false /* isDeferredImport */,
2631 │                   allDeferredDecls,
2632 │                   eagerlyUsedDecls,
2633 │                   resolutionData,
2634 │                 );
2635 │               }
2636 │             }
2637 │           }
2638 │         }
2639 │       }
```

> [!WARNING]
> **ハマりどころ**
>
> 2608〜2618 行目は `deferredImports` が**配列**のときの分岐です。ところが配列の形は 9f440907e8c（「古い deferredImports の構造を消す」）で消されていて、いまは analyze の側（util.ts 103〜139 行目の `validateAndFlattenComponentImports`）が配列を「オブジェクトでなければならない」の診断にし、コンポーネントを毒入りにします。毒入りなら resolve は 1441〜1443 行目で先に帰るので、この分岐に来るのは毒入りのデータを使う設定（言語サービス）のときだけです。同じコミットは analyze の 987 行目の配列の分岐を消していますが、ここは残っています。動きの不具合ではなく、消し残しです。

## 5. 3 つの書き出し方

TraitCompiler は compilationMode に合わせて `compileFull`（1586 行目〜）・`compilePartial`（1653 行目〜）・`compileLocal` のどれか 1 つを呼びます（[解決と出力の章](../ngtsc/08-ngtsc-trait-resolve-compile.md)）。compileFull は[compiler-entry の章](../compiler/02-compiler-entry.md)、compilePartial は[リンカーの章](../cli/06-cli-linker.md)で読んだので、compileLocal を読みます。

📄 `angular/packages/compiler-cli/src/ngtsc/annotations/component/src/handler.ts` L1720–1750 （▶ の行: 1729, 1731–1732, 1740–1741, 1744–1745, 1749）

```ts
1720 │   compileLocal(
1721 │     node: ClassDeclaration,
1722 │     analysis: Readonly<ComponentAnalysisData>,
1723 │     resolution: Readonly<Partial<ComponentResolutionData>>,
1724 │     pool: ConstantPool,
1725 │   ): CompileResult[] {
1726 │     // In the local compilation mode we can only rely on the information available
1727 │     // within the `@Component.deferredImports` array, because in this mode compiler
1728 │     // doesn't have information on which dependencies belong to which defer blocks.
1729 ▶     const deferrableTypes = this.canDeferDeps ? analysis.explicitlyDeferredTypes : null;
1730 │ 
1731 ▶     const defer = this.compileDeferBlocks(resolution);
1732 ▶     const foreignImports = this.resolveForeignComponentImports(analysis);
1733 │     const meta = {
1734 │       ...analysis.meta,
1735 │       ...resolution,
1736 │       defer,
1737 │       foreignImports,
1738 │     } as R3ComponentMetadata<R3TemplateDependency>;
1739 │ 
1740 ▶     if (deferrableTypes !== null) {
1741 ▶       removeDeferrableTypesFromComponentDecorator(analysis, deferrableTypes);
1742 │     }
1743 │ 
1744 ▶     const fac = compileNgFactoryDefField(toFactoryMetadata(meta, FactoryTarget.Component));
1745 ▶     const def = compileComponentFromMetadata(meta, pool, this.getNewBindingParser());
1746 │     const inputTransformFields = compileInputTransformFields(analysis.inputs);
1747 │     const classMetadata =
1748 │       analysis.classMetadata !== null
1749 ▶         ? compileComponentClassMetadata(analysis.classMetadata, deferrableTypes).toStmt()
1750 │         : null;
```

📄 `angular/packages/compiler-cli/src/ngtsc/annotations/component/src/handler.ts` L2768–2786 （▶ の行: 2770, 2777–2780, 2785）

```ts
2768 │     }
2769 │ 
2770 ▶     if (mode === DeferBlockDepsEmitMode.PerComponent) {
2771 │       if (!perComponentDeps) {
2772 │         throw new Error(
2773 │           'Internal error: deferPerComponentDependencies must be present in PerComponent mode',
2774 │         );
2775 │       }
2776 │       return {
2777 ▶         mode,
2778 ▶         dependenciesFn:
2779 ▶           perComponentDeps.length === 0
2780 ▶             ? null
2781 │             : compileDeferResolverFunction({mode, dependencies: perComponentDeps}),
2782 │       };
2783 │     }
2784 │ 
2785 ▶     throw new Error(`Invalid deferBlockDepsEmitMode. Cannot compile deferred block metadata.`);
2786 │   }
```

|   | full | partial | experimental-local |
| --- | --- | --- | --- |
| ɵcmp の作り方 | `compileComponentFromMetadata` → `ɵɵdefineComponent` | `compileDeclareComponentFromMetadata` → `ɵɵngDeclareComponent`（テンプレートは文字列のまま。リンカーが後で変換） | full と同じ関数（1745 行目） |
| 依存 | スコープから決めた配列（`dependencies: [Child]`） | 種類・selector・入力を書いたオブジェクトの配列 | `ɵɵgetComponentDepsFactory(App, [imports の式])`。実行時に組み立てる |
| @defer | ブロックごとの `App_Defer_2_DepsFn`、元の import 文は消える | `deferBlockDependencies` に関数の配列 | 1729 行目、`deferredImports` に書いたものだけ。DEMO では Heavy は ふつうに import され、`ɵɵdefer(2, 1)` に依存の関数が無い（2779〜2780 行目で `null`） |
| .d.ts | ɵcmp の型が付く | ɵcmp の型が付く | 付かない（DEMO の app.d.ts） |

ローカルのコンパイルの .d.ts に型が付かないのは、NgCompiler が `experimental-local` のときに .d.ts の書き換え（[.d.ts の書き換えの章](../ngtsc/13-ngtsc-dts-transform.md)）を足さないからです（core/src/compiler.ts 892〜897 行目。`emitDeclarationOnly` のときを除く）。この出力は、別に動く全体の型チェックのビルドと組み合わせる前提のものです。

### 外部ファイルだけが変わったとき：updateResources

📄 `angular/packages/compiler-cli/src/ngtsc/annotations/component/src/handler.ts` L1548–1584 （▶ の行: 1559, 1561–1562, 1565–1566, 1574, 1579, 1583）

```ts
1548 │         node,
1549 │         templateDecl,
1550 │         this.evaluator,
1551 │         this.depTracker,
1552 │         this.resourceLoader,
1553 │         this.extractTemplateOptions,
1554 │         this.compilationMode,
1555 │       );
1556 │     }
1557 │ 
1558 │     // Update any external stylesheets and rebuild the combined 'styles' list.
1559 ▶     // TODO(alxhub): write tests for styles when the primary compiler uses the updateResources
1560 │     // path
1561 ▶     let styles: string[] = [];
1562 ▶     if (analysis.styleUrls !== null) {
1563 │       for (const styleUrl of analysis.styleUrls) {
1564 │         try {
1565 ▶           const resolvedStyleUrl = this.resourceLoader.resolve(styleUrl.url, containingFile);
1566 ▶           const styleText = this.resourceLoader.load(resolvedStyleUrl);
1567 │           styles.push(styleText);
1568 │         } catch (e) {
1569 │           // Resource resolve failures should already be in the diagnostics list from the analyze
1570 │           // stage. We do not need to do anything with them when updating resources.
1571 │         }
1572 │       }
1573 │     }
1574 ▶     if (analysis.inlineStyles !== null) {
1575 │       for (const styleText of analysis.inlineStyles) {
1576 │         styles.push(styleText);
1577 │       }
1578 │     }
1579 ▶     for (const styleText of analysis.template.styles) {
1580 │       styles.push(styleText);
1581 │     }
1582 │ 
1583 ▶     analysis.meta.styles = styles.filter((s) => s.trim().length > 0);
1584 │   }
```

.html や .css だけが変わったとき、NgCompiler は `resourceChangeTicket` で TypeScript のプログラムを作り直さずに、この関数でテンプレートとスタイルだけを読み直します。2026-12-02 の ../angular で `resourceChangeTicket` を呼ぶのは言語サービス（packages/language-service/src/compiler\_factory.ts）だけです。1562〜1573 行目は analyze が覚えた `styleUrls` を読み直しますが、analyze と違って `externalRuntimeStyles` を見ず、すべて中身を読んで `styles` に入れます。また、`styleUrls` にはテンプレートの `<link>` から来た URL も入っていて（[第 3 回](03-anx-component-resources.md)）、ここでは古いテンプレートのときの一覧のまま使います。1559〜1560 行目の TODO（「主のコンパイラがこの道を使うようになったら、スタイルのテストを書く」）のとおり、この道のスタイルを確かめる spec はありません。

## 6. DEMO：同じコンポーネントを 3 つの書き出し方で、循環を 2 つの書き出し方で

> **🧪 DEMO — resolve の結果と出力の JS / .d.ts（記録）**
>
> これは記録です。npm の `@angular/compiler-cli` 22.2.7 の `NgtscProgram` に、下の入力を compilationMode を変えて渡し、emit しました。「resolve の結果」は、学習のために `traitCompiler.recordFor` で trait の `resolution` を覗いたものです（列挙は名前に直しています）。
>
> ▶ [このデモはサイトで動かせます](https://angular-deep-dive-cyan.vercel.app/chapter/anx-component-resolve)

見比べると、次のことが分かります。

- 「full」と「partial」は resolve の結果が同じ（`declarations: ["Child"]`、Heavy は遅らせる）で、違うのは compile だけです。「experimental-local」は `declarations` が空、`RuntimeResolved`・`PerComponent` です。
- 「循環（full）」では NormalComponent（cyclic.ts）の ɵcmp に `dependencies` が無く、test.js の最後に `i0.ɵɵsetComponentScope(NormalComponent, [CyclicComponent], [])` が付きます。cyclic.ts に test.ts の import を足すと循環になるので、NgModule のファイルの側から依存を後付けしたのです（2180〜2189 行目、[import の循環の章](../ngtsc/16-ngtsc-cycles.md)）。
- 「循環（partial）」は NG3003 です。partial のときは NgCompiler が `CycleHandlingStrategy.Error` を渡すからで（core/src/compiler.ts 1465〜1471 行目のコメント「後付けのスコープはライブラリの tree shaking と相性が悪い」）、2219 行目で `FatalDiagnosticError` を投げます。cyclic.js は Angular の書き出しが無く、デコレーターのままです。
- 「後ろの宣言（forwardRef）」は `dependencies: () => [Later]` で、`Closure` です（2131〜2154 行目）。
- 「NgModule（experimental-local）」は App も Child も `ɵɵgetComponentDepsFactory(App)` で、どの NgModule に属するかは実行時に決まります。

📄 `記録のスクリプト（rec-lib.mjs と rec-ch2.mjs）`

```
// ===== rec-lib.mjs（第 1〜6 回で共通）=====
// 「デコレーターの解析の読み残し」第 1〜6 回の記録の共通部分。
// 本物の @angular/compiler-cli（npm の公開物）の NgtscProgram に小さなプロジェクトを渡して emit し、
// 出力の .js・.d.ts・診断（と、学習用に覗いた handler の analysis の一部）を返す。
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';

const HERE = path.dirname(new URL(import.meta.url).pathname);
// 共用の作業フォルダ（package.json と node_modules）から読む
const PKG = path.resolve(HERE, '..', '_pkg');
const req = createRequire(path.join(PKG, 'package.json'));
const load = (id) => import(pathToFileURL(req.resolve(id)).href);
export const { default: ts } = await load('typescript');
export const { NgtscProgram, VERSION } = await load('@angular/compiler-cli');

/** 診断を { code, file, line, text } の形にする（NG の番号は -99 を外したもの） */
function toDiag(d) {
  const raw = String(d.code);
  const code = raw.startsWith('-99') ? 'NG' + raw.slice(3) : 'TS' + raw;
  let where = '';
  if (d.file && d.start !== undefined) {
    const { line } = d.file.getLineAndCharacterOfPosition(d.start);
    where = `${path.basename(d.file.fileName)}:${line + 1}`;
  }
  return { code, where, text: ts.flattenDiagnosticMessageText(d.messageText, '\n') };
}

/**
 * files: { 'app.ts': '...', 'app.html': '...' } の小さなプロジェクトを作って emit する。
 * roots: TypeScript に渡す入口（既定は .ts のファイル全部）
 * ngOptions: compilationMode などの Angular のオプション
 * hostHooks: { readResource, transformResource } を付けると、CLI と同じ「先読みできる」host になる
 * peek(compilation, sourceFiles): NgCompiler の中の記録を覗く関数（任意）
 */
export async function compileProject({ files, roots, ngOptions = {}, hostHooks = null, asyncAnalyze = false, peek = null }) {
  const dir = fs.mkdtempSync(path.join(HERE, 'tmp-'));
  try {
    fs.symlinkSync(path.join(PKG, 'node_modules'), path.join(dir, 'node_modules'), 'dir');
    for (const [name, text] of Object.entries(files)) {
      fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
      fs.writeFileSync(path.join(dir, name), text);
    }
    const rootNames = (roots ?? Object.keys(files).filter((f) => f.endsWith('.ts'))).map((f) => path.join(dir, f));
    const options = {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.ES2022,
      moduleResolution: ts.ModuleResolutionKind.Bundler,
      experimentalDecorators: true,
      strict: true,
      skipLibCheck: true,
      declaration: true,
      rootDir: dir,
      rootDirs: [dir],
      outDir: path.join(dir, 'out'),
      strictTemplates: true,
      ...ngOptions,
    };
    const host = ts.createCompilerHost(options);
    if (hostHooks) Object.assign(host, hostHooks);
    const program = new NgtscProgram(rootNames, options, host);
    let thrown = null;
    try {
      if (asyncAnalyze) await program.loadNgStructureAsync();
    } catch (e) {
      thrown = String(e && e.message ? e.message : e).split('\n')[0];
    }
    let diagnostics = [];
    try {
      diagnostics = [
        ...program.getTsSemanticDiagnostics(),
        ...program.getNgStructuralDiagnostics(),
        ...program.getNgSemanticDiagnostics(),
      ].map(toDiag);
    } catch (e) {
      thrown ??= String(e && e.message ? e.message : e).split('\n')[0];
    }
    const outputs = {};
    if (thrown === null) {
      try {
        program.emit();
      } catch (e) {
        thrown = String(e && e.message ? e.message : e).split('\n')[0];
      }
      const outDir = path.join(dir, 'out');
      if (fs.existsSync(outDir)) {
        for (const f of fs.readdirSync(outDir, { recursive: true })) {
          const full = path.join(outDir, f);
          if (fs.statSync(full).isFile() && (f.endsWith('.js') || f.endsWith('.d.ts'))) {
            outputs[f] = fs.readFileSync(full, 'utf8');
          }
        }
      }
    }
    let peeked = null;
    if (peek && thrown === null) {
      const compilation = program.compiler['compilation'];
      const sfs = rootNames.map((f) => program.getTsProgram().getSourceFile(f)).filter(Boolean);
      peeked = peek(compilation, sfs);
    }
    // 記録に手元のパスを残さない（大文字小文字を変えられた形も含めて <work> にする）
    const scrub = (s) =>
      s
        .split(dir).join('<work>')
        .split(HERE).join('<work>')
        .replace(/-Users-[^"\s]*?\/tmp-\w+/gi, '<work>')
        .replace(/_USERS_[A-Z0-9_]*?_TMP_[A-Z0-9]+_/g, '_<WORK>_');
    return JSON.parse(scrub(JSON.stringify({ diagnostics, outputs, thrown, peeked })));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

/** クラスごとに TraitCompiler の記録を取り、handler の名前と analysis を f に渡す */
export function eachTrait(compilation, sourceFiles, f) {
  const out = [];
  for (const sf of sourceFiles) {
    for (const stmt of sf.statements) {
      if (!ts.isClassDeclaration(stmt) || !stmt.name) continue;
      const record = compilation.traitCompiler.recordFor(stmt);
      for (const trait of record?.traits ?? []) {
        out.push({ class: stmt.name.text, handler: trait.handler.name, state: trait.state, ...f(trait, stmt) });
      }
    }
  }
  return out;
}

/** 出力の JS から static ɵxxx = ... の行のあたりだけを取り出す（見せる量を減らす） */
export function pickStatic(js, names = ['ɵcmp', 'ɵdir']) {
  const lines = js.split('\n');
  const keep = [];
  let on = false;
  for (const line of lines) {
    if (names.some((n) => line.includes(`static ${n} =`))) on = true;
    else if (/^\s*static ɵ\w+ =/.test(line) || /^}/.test(line) || /^\(\(\) =>/.test(line)) on = false;
    if (on) keep.push(line);
  }
  return keep.join('\n');
}

/** 名前付きで JSON を .data.ts に書く */
export function writeDataTs(file, header, exportsObj) {
  let text = `// 自動生成 — 手で編集しないこと。\n// ${header}\n\n`;
  for (const [name, value] of Object.entries(exportsObj)) {
    text += `export const ${name} = ${JSON.stringify(value, null, 2)} as const;\n\n`;
  }
  fs.writeFileSync(file, text);
}

// ===== rec-ch2.mjs =====
// 第 2 回（anx-component-resolve）の記録。`node rec-ch2.mjs <出力の .data.ts>` で走らせる。
// 同じコンポーネントを full・partial・experimental-local の 3 つの compilationMode で emit し、
// import の循環・同じファイルの後ろの宣言・NgModule のローカルのコンパイル・providers の診断も記録する。
import { compileProject, eachTrait, writeDataTs, VERSION } from './rec-lib.mjs';

const MODES = {
  full: { compilationMode: 'full' },
  partial: { compilationMode: 'partial' },
  local: { compilationMode: 'experimental-local' },
};

const BASE = {
  'child.ts': `import {Component, input} from '@angular/core';

@Component({selector: 'app-child', template: '<p>{{ label() }}</p>'})
export class Child {
  label = input('');
}
`,
  'heavy.ts': `import {Component} from '@angular/core';

@Component({selector: 'app-heavy', template: '<p>heavy</p>'})
export class Heavy {}
`,
  'app.ts': `import {Component} from '@angular/core';
import {Child} from './child';
import {Heavy} from './heavy';

@Component({
  selector: 'app-root',
  imports: [Child, Heavy],
  template: \`
    <app-child [label]="title" />
    @defer (on idle) { <app-heavy /> }
  \`,
})
export class App {
  title = 'hello';
}
`,
};

const CYCLE = {
  'test.ts': `import {Component, NgModule} from '@angular/core';
import {NormalComponent} from './cyclic';

@Component({
  selector: 'cyclic-component',
  template: 'Importing this causes a cycle',
  standalone: false,
})
export class CyclicComponent {}

@NgModule({
  declarations: [NormalComponent, CyclicComponent],
})
export class Module {}
`,
  'cyclic.ts': `import {Component} from '@angular/core';

@Component({
  selector: 'normal-component',
  template: '<cyclic-component></cyclic-component>',
  standalone: false,
})
export class NormalComponent {}
`,
};

const FORWARD = {
  'app.ts': `import {Component, forwardRef} from '@angular/core';

@Component({
  selector: 'app-root',
  imports: [forwardRef(() => Later)],
  template: '<app-later />',
})
export class App {}

@Component({selector: 'app-later', template: 'later'})
export class Later {}
`,
};

const LOCAL_NGMODULE = {
  'app.ts': `import {Component} from '@angular/core';

@Component({
  selector: 'app-root',
  standalone: false,
  template: '<app-child />',
})
export class App {}
`,
  'module.ts': `import {Component, NgModule} from '@angular/core';
import {App} from './app';

@Component({selector: 'app-child', standalone: false, template: 'child'})
export class Child {}

@NgModule({declarations: [App, Child]})
export class AppModule {}
`,
};

const PROVIDERS = {
  'app.ts': `import {Component} from '@angular/core';

export class Logger {
  constructor(prefix: string) {}
}

@Component({
  selector: 'app-root',
  providers: [Logger],
  template: 'hi',
})
export class App {}
`,
};

const SCENES = {
  full: { label: 'full', files: BASE, ng: MODES.full, show: ['app.js', 'app.d.ts'] },
  partial: { label: 'partial', files: BASE, ng: MODES.partial, show: ['app.js', 'app.d.ts'] },
  local: { label: 'experimental-local', files: BASE, ng: MODES.local, show: ['app.js', 'app.d.ts'] },
  cycleFull: { label: '循環（full）', files: CYCLE, ng: MODES.full, show: ['test.js', 'cyclic.js'] },
  cyclePartial: { label: '循環（partial）', files: CYCLE, ng: MODES.partial, show: ['test.js', 'cyclic.js'] },
  forward: { label: '後ろの宣言（forwardRef）', files: FORWARD, ng: MODES.full, show: ['app.js'] },
  localNgModule: { label: 'NgModule（experimental-local）', files: LOCAL_NGMODULE, ng: MODES.local, show: ['app.js', 'module.js'] },
  providers: { label: 'providers の検査', files: PROVIDERS, ng: MODES.full, show: ['app.js'] },
};

function peek(compilation, sfs) {
  return eachTrait(compilation, sfs, (trait) => {
    if (trait.handler.name !== 'ComponentDecoratorHandler' || !trait.resolution) return {};
    const r = trait.resolution;
    const modeName = (v, names) => names[v] ?? v;
    return {
      resolution: {
        declarations: (r.declarations ?? []).map((d) => d.ref?.debugName ?? d.kind),
        declarationListEmitMode: modeName(r.declarationListEmitMode, ['Direct', 'Closure', 'ClosureResolved', 'RuntimeResolved']),
        deferBlockDepsEmitMode: modeName(r.deferBlockDepsEmitMode, ['PerBlock', 'PerComponent']),
        deferPerBlockDependencies: [...(r.deferPerBlockDependencies?.values() ?? [])].map((deps) =>
          deps.map((d) => `${d.symbolName}${d.isDeferrable ? '（遅らせる）' : ''}`),
        ),
        hasDirectiveDependencies: r.hasDirectiveDependencies,
      },
    };
  });
}

const out = { version: VERSION.full, scenes: {} };
for (const [key, scene] of Object.entries(SCENES)) {
  const r = await compileProject({ files: scene.files, ngOptions: scene.ng, peek });
  out.scenes[key] = {
    label: scene.label,
    mode: scene.ng.compilationMode,
    sources: scene.files,
    diagnostics: r.diagnostics,
    outputs: Object.fromEntries(scene.show.map((f) => [f, r.outputs[f] ?? '（出力なし）'])),
    resolution: (r.peeked ?? []).filter((t) => t.resolution),
    thrown: r.thrown,
  };
}
if (process.argv[2]) {
  writeDataTs(process.argv[2], `@angular/compiler-cli ${VERSION.full} を Node で動かした記録（記録のスクリプトは RECORD_SCRIPT）。`, { RECORDED: out });
} else {
  console.log(JSON.stringify(out, null, 2));
}

```

## テストと直し方

| spec | describe / it | bazel のターゲット |
| --- | --- | --- |
| test/ngtsc/ngtsc\_spec.ts | describe `cycle detection`（6949 行目）の it `should detect a simple cycle and use remote component scoping`（6950。DEMO の循環と同じ入力）、`should only pass components actually used to setComponentScope`（7182） | `//packages/compiler-cli/test/ngtsc:ngtsc` |
| test/ngtsc/defer\_spec.ts | describe `block-specific deferredImports mapping`（1432）の it `should report error when defer block has no name parameter but deferredImports is an object`（1755）、`should report error when name parameter is used but component has no deferredImports in local compilation`（1871） |   |
| test/ngtsc/local\_compilation\_spec.ts | describe `component dependencies`（748） |   |

### 手元で走らせた結果

📄 `ターミナル（../angular で）`

```
cd ../angular
pnpm bazel test //packages/compiler-cli/test/ngtsc:ngtsc --nocache_test_results --test_output=all \
  '--test_arg=--filter=cycle detection|block-specific deferredImports mapping|component dependencies'
```

📄 `出力（2026-12-02 に実行。抜粋）`

```
Ran 23 of 6677 specs / 23 specs, 0 failures
Ran 26 of 6680 specs / 26 specs, 0 failures
Ran 24 of 6678 specs / 24 specs, 0 failures
Ran 27 of 6681 specs / 27 specs, 0 failures
//packages/compiler-cli/test/ngtsc:ngtsc                                 PASSED in 3.1s
```

4 つの shard の合計で 100 件がフィルタに合い、すべて通りました。

### 直すとしたら

- 配列の分岐の消し残し（4 節）：handler.ts の `resolveDeferBlocks` 2608〜2618 行目です。消しても動きは変わらない（毒入りのときしか来ない）ので、確かめる spec は「配列の deferredImports が NG のエラーになり、言語サービスの設定でも落ちない」ことを見る it になります。defer\_spec.ts の describe `error handling`（1151）に並びます。
- updateResources の externalRuntimeStyles（5 節）：handler.ts 1562〜1573 行目です。spec は core/test/compiler\_spec.ts の `resourceChangeTicket` を使う it の並びに足すことになります。

## 聞かれそうな質問

**Q. analyze と resolve は何が違うのですか？**

analyze はそのクラスだけを見て決められることを決め（第 1 回）、resolve は全部のクラスの register が済んだあとに、ほかのクラスの情報が要ることを決めます。依存の一覧（metadata.ts 133 行目）・@defer の分け方（148〜161 行目）・providers の検査（2265〜2289 行目）が resolve の仕事なのは、そのためです。

**Q. ɵɵsetComponentScope はいつ出ますか？**

NgModule に属するコンポーネントの依存を、そのコンポーネントのファイルに import すると循環になるときで、full と experimental-local だけです（CycleHandlingStrategy.UseRemoteScoping）。partial では NG3003 になります（DEMO の 2 つの循環の場面）。standalone のコンポーネントは利用者が import を書いているので、循環の検査そのものをしません（2111 行目）。

**Q. experimental-local で @defer は遅延読み込みになりますか？**

`deferredImports` に書いたものだけです。1729 行目で、遅らせる対象は `explicitlyDeferredTypes` だけになり、imports に書いたものは DEMO のようにふつうの import のまま、`ɵɵdefer` に依存の関数が付きません。

**Q. providers の誤りが analyze ではなく resolve で出るのはなぜですか？**

providers に書いたクラスが @Injectable を持つかは、そのクラスの register（`InjectableClassRegistry`）が済まないと分からないからです。2269〜2273 行目がその表を引きます。

## 読み終えて

- register は DirectiveMeta（isComponent: true）・外部ファイルの表・コンストラクタの依存を登録し、ほかのクラスの resolve と型チェックがそれを読む
- resolve は ComponentResolutionData の 4 つの欄を埋め、全体を見ないと出せない診断（imports・deferredImports・providers・継承）を full と partial だけで出す
- ローカルのコンパイルは deferredImports の名前と import 文だけで @defer を組み、依存は実行時に組み立てる（RuntimeResolved・getComponentDepsFactory）
- 3 つの書き出し方は resolve まで同じ道で、compile の関数だけが違う。partial は循環をエラーにする
- resolveDeferBlocks には、消された配列の deferredImports の分岐が残っている

---

← 前: [@Component を読む：ComponentDecoratorHandler.analyze](01-anx-component-analyze.md)  
次: [templateUrl と styleUrls を読む：resources.ts とコンポーネントの小道具](03-anx-component-resources.md) →
