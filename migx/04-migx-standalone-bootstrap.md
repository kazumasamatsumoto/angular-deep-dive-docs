[目次](../README.md) › [マイグレーションの読み残し：standalone・制御フロー・inject・signal の移行を行で埋める](README.md) › 第 4 回 / 全 12 回

# bootstrapModule を bootstrapApplication に：standalone-bootstrap.ts

> standalone-bootstrap.ts：bootstrapModule の呼び出しを見つけて bootstrapApplication に替え、AppModule の imports を provide\*・importProvidersFrom・捨てるに振り分け、使っている名前と registerLocaleData を main.ts へ運ぶ流れ。22.2.7 のパッケージでは BrowserAnimationsModule・HttpClientModule の置き換えが起きないこと、起きると withXhr() が落ちること。

angular/angular · 読了 約 13 分 · 発展 · [サイトで読む（デモが動きます）](https://angular-deep-dive-cyan.vercel.app/chapter/migx-standalone-bootstrap)

---

この章で分かること：standalone-bootstrap のモードが `platformBrowser().bootstrapModule(AppModule)` をどう見つけ、`AppModule` の `imports` の要素を 1 つずつ `provide*()` か `importProvidersFrom` か「捨てる」に振り分け、`AppModule` のファイルにしか無い定数や `registerLocaleData` を `main.ts` へどう運ぶかです。`BrowserAnimationsModule` と `HttpClientModule` の置き換えが、npm の 22.2.7 のパッケージの上では起きないこと、起きたとしても `HttpClientModule` とは違う backend になることも、記録で確かめます。

読む対象は `packages/core/schematics/ng-generate/standalone-migration/standalone-bootstrap.ts`（1044 行）です。`AppModule` のメタデータを TODO で囲んで providers を集める `migrateBootstrapCall` の中ほど（224〜258 行目）と、`bootstrapApplication(…)` を組み立てる部分（333〜365 行目）は[「standalone 既定の後」の章](../ngmodule/18-ngmodule-to-standalone.md)、`RouterModule.forRoot` を `provideRouter` と `withX` に変える部分（407〜447 行目、571〜633 行目）は[importProvidersFrom の章](../ngmodule/14-ngmodule-import-providers-from.md)の 6 節と[ExtraOptions の章](../rdir/05-rdir-options.md)で読みました。

1. [1. standalone への移行の入口](01-migx-standalone-modes.md)
2. [2. 宣言を standalone にする](02-migx-to-standalone.md)
3. [3. 要らなくなった NgModule を消す](03-migx-prune-modules.md)
4. **4. bootstrapApplication に切り替える**（この章）
5. [5. 制御フローへの移行の解析](05-migx-control-flow-parse.md)
6. [6. @if・@for・@switch を書く](06-migx-control-flow-blocks.md)
7. [7. inject() への移行の分析](07-migx-inject-analysis.md)
8. [8. inject() への移行の書き換え](08-migx-inject-rewrite.md)
9. [9. signal input への移行の内側](09-migx-signal-input-internals.md)
10. [10. ngClass と ngStyle](10-migx-ngclass-ngstyle.md)
11. [11. クエリと output の移行の残り](11-migx-queries-outputs.md)
12. [12. spec と issue](12-migx-tests-issues.md)

## 1. 入口：bootstrapModule の呼び出しを集める

📄 `angular/packages/core/schematics/ng-generate/standalone-migration/standalone-bootstrap.ts` L41–53 （▶ の行: 44, 46, 48, 50, 52）

```ts
41 │ /** Information extracted from a `bootstrapModule` call necessary to migrate it. */
42 │ interface BootstrapCallAnalysis {
43 │   /** The call itself. */
44 ▶   call: ts.CallExpression;
45 │   /** Class that is being bootstrapped. */
46 ▶   module: ts.ClassDeclaration;
47 │   /** Metadata of the module class being bootstrapped. */
48 ▶   metadata: ts.ObjectLiteralExpression;
49 │   /** Component that the module is bootstrapping. */
50 ▶   component: NamedClassDeclaration;
51 │   /** Classes declared by the bootstrapped module. */
52 ▶   declarations: ts.ClassDeclaration[];
53 │ }
```

📄 `angular/packages/core/schematics/ng-generate/standalone-migration/standalone-bootstrap.ts` L66–105 （▶ の行: 82–83, 87, 89–92, 94, 103）

```ts
 66 │   const tracker = new ChangeTracker(printer, importRemapper);
 67 │   const typeChecker = program.getTsProgram().getTypeChecker();
 68 │   const templateTypeChecker = program.compiler.getTemplateTypeChecker();
 69 │   const referenceResolver = new ReferenceResolver(
 70 │     program,
 71 │     host,
 72 │     rootFileNames,
 73 │     basePath,
 74 │     referenceLookupExcludedFiles,
 75 │   );
 76 │   const bootstrapCalls: BootstrapCallAnalysis[] = [];
 77 │   const testObjects = new Set<ts.ObjectLiteralExpression>();
 78 │   const allDeclarations = new Set<ts.ClassDeclaration>();
 79 │ 
 80 │   // `bootstrapApplication` doesn't include Protractor support by default
 81 │   // anymore so we have to opt the app in, if we detect it being used.
 82 ▶   const additionalProviders = hasImport(program, rootFileNames, 'protractor')
 83 ▶     ? new Map([['provideProtractorTestingSupport', '@angular/platform-browser']])
 84 │     : null;
 85 │ 
 86 │   for (const sourceFile of sourceFiles) {
 87 ▶     sourceFile.forEachChild(function walk(node) {
 88 │       if (
 89 ▶         ts.isCallExpression(node) &&
 90 ▶         ts.isPropertyAccessExpression(node.expression) &&
 91 ▶         node.expression.name.text === 'bootstrapModule' &&
 92 ▶         isClassReferenceInAngularModule(node.expression, 'PlatformRef', 'core', typeChecker)
 93 │       ) {
 94 ▶         const call = analyzeBootstrapCall(node, typeChecker, templateTypeChecker);
 95 │ 
 96 │         if (call) {
 97 │           bootstrapCalls.push(call);
 98 │         }
 99 │       }
100 │       node.forEachChild(walk);
101 │     });
102 │ 
103 ▶     findTestObjectsToMigrate(sourceFile, typeChecker).forEach((obj) => testObjects.add(obj));
104 │   }
105 │ 
```

82〜84 行目、プロジェクトのどこかで `protractor` を import していれば、あとで `provideProtractorTestingSupport()` を足すと決めておきます（2fbaee3cbe0、2023-03-01。`bootstrapApplication` は Protractor の支えを既定で入れないため、80〜81 行目のコメント）。89〜92 行目、`X.bootstrapModule(…)` の形で、`X.bootstrapModule` が `@angular/core` の `PlatformRef` のメソッドであるものを探します。`platformBrowser()` でも `platformBrowserDynamic()` でも、変数に入れた `PlatformRef` でも当たります。103 行目で、同じファイルの `configureTestingModule` も集めます。

📄 `angular/packages/core/schematics/ng-generate/standalone-migration/standalone-bootstrap.ts` L1019–1044 （▶ の行: 1022, 1024–1025, 1031, 1035–1036, 1038）

```ts
1019 │ /** Checks if any of the program's files has an import of a specific module. */
1020 │ function hasImport(program: NgtscProgram, rootFileNames: string[], moduleName: string): boolean {
1021 │   const tsProgram = program.getTsProgram();
1022 ▶   const deepImportStart = moduleName + '/';
1023 │ 
1024 ▶   for (const fileName of rootFileNames) {
1025 ▶     const sourceFile = tsProgram.getSourceFile(fileName);
1026 │ 
1027 │     if (!sourceFile) {
1028 │       continue;
1029 │     }
1030 │ 
1031 ▶     for (const statement of sourceFile.statements) {
1032 │       if (
1033 │         ts.isImportDeclaration(statement) &&
1034 │         ts.isStringLiteralLike(statement.moduleSpecifier) &&
1035 ▶         (statement.moduleSpecifier.text === moduleName ||
1036 ▶           statement.moduleSpecifier.text.startsWith(deepImportStart))
1037 │       ) {
1038 ▶         return true;
1039 │       }
1040 │     }
1041 │   }
1042 │ 
1043 │   return false;
1044 │ }
```

Protractor の検出は、tsconfig の `rootFileNames` のファイルの一番外側の import 文だけを見て、指定子が `protractor` か `protractor/` で始まるものがあれば真です（1035〜1036 行目）。

📄 `angular/packages/core/schematics/ng-generate/standalone-migration/standalone-bootstrap.ts` L106–133 （▶ の行: 107–108, 118–121, 131）

```ts
106 │   for (const call of bootstrapCalls) {
107 ▶     call.declarations.forEach((decl) => allDeclarations.add(decl));
108 ▶     migrateBootstrapCall(
109 │       call,
110 │       tracker,
111 │       additionalProviders,
112 │       referenceResolver,
113 │       typeChecker,
114 │       printer,
115 │     );
116 │   }
117 │ 
118 ▶   // The previous migrations explicitly skip over bootstrapped
119 ▶   // declarations so we have to migrate them now.
120 ▶   for (const declaration of allDeclarations) {
121 ▶     convertNgModuleDeclarationToStandalone(
122 │       declaration,
123 │       allDeclarations,
124 │       tracker,
125 │       templateTypeChecker,
126 │       program.getTsProgram(),
127 │       declarationImportRemapper,
128 │     );
129 │   }
130 │ 
131 ▶   migrateTestDeclarations(testObjects, allDeclarations, tracker, templateTypeChecker, typeChecker);
132 │   return tracker.recordChanges();
133 │ }
```

呼び出しごとに 108 行目で書き換え、そのあと 120〜129 行目で、ルートの NgModule の宣言を全部 standalone にします。118〜119 行目のコメントのとおり、[第 2 回](02-migx-to-standalone.md)の段は `bootstrap` のクラスを飛ばしているので、ここで引き受けます。

## 2. どの呼び出しなら移せるか

📄 `angular/packages/core/schematics/ng-generate/standalone-migration/standalone-bootstrap.ts` L147–167 （▶ の行: 147–148, 151, 157, 161–164, 166）

```ts
147 ▶   if (call.arguments.length === 0 || !ts.isIdentifier(call.arguments[0])) {
148 ▶     return null;
149 │   }
150 │ 
151 ▶   const declaration = findClassDeclaration(call.arguments[0], typeChecker);
152 │ 
153 │   if (!declaration) {
154 │     return null;
155 │   }
156 │ 
157 ▶   const decorator = getAngularDecorators(typeChecker, ts.getDecorators(declaration) || []).find(
158 │     (decorator) => decorator.name === 'NgModule',
159 │   );
160 │ 
161 ▶   if (
162 ▶     !decorator ||
163 ▶     decorator.node.expression.arguments.length === 0 ||
164 ▶     !ts.isObjectLiteralExpression(decorator.node.expression.arguments[0])
165 │   ) {
166 ▶     return null;
167 │   }
```

📄 `angular/packages/core/schematics/ng-generate/standalone-migration/standalone-bootstrap.ts` L169–194 （▶ の行: 170, 173, 175–177, 182, 184, 190）

```ts
169 │   const metadata = decorator.node.expression.arguments[0];
170 ▶   const bootstrapProp = findLiteralProperty(metadata, 'bootstrap');
171 │ 
172 │   if (
173 ▶     !bootstrapProp ||
174 │     !ts.isPropertyAssignment(bootstrapProp) ||
175 ▶     !ts.isArrayLiteralExpression(bootstrapProp.initializer) ||
176 ▶     bootstrapProp.initializer.elements.length === 0 ||
177 ▶     !ts.isIdentifier(bootstrapProp.initializer.elements[0])
178 │   ) {
179 │     return null;
180 │   }
181 │ 
182 ▶   const component = findClassDeclaration(bootstrapProp.initializer.elements[0], typeChecker);
183 │ 
184 ▶   if (component && component.name && ts.isIdentifier(component.name)) {
185 │     return {
186 │       module: declaration,
187 │       metadata,
188 │       component: component as NamedClassDeclaration,
189 │       call,
190 ▶       declarations: extractDeclarationsFromModule(declaration, templateTypeChecker),
191 │     };
192 │   }
193 │ 
194 │   return null;
```

1. **147〜149 行目：1 つ目の引数が識別子**

   `bootstrapModule(getModule())` のような形は諦めます（`null` を返し、その呼び出しは何も変わりません）。
2. **151〜167 行目：NgModule のクラスで、引数がオブジェクトリテラル**
3. **170〜180 行目：`bootstrap` が配列リテラルで、先頭が識別子**

   182 行目、起動するコンポーネントは**先頭の 1 つだけ**です。`bootstrapApplication` は 1 つのコンポーネントしか取らないからで、2 つ目以降は書き換えのあと起動されません。
4. **190 行目：宣言の一覧**

   1 節の 120〜129 行目で全部 standalone にする一覧です。

## 3. 書き換えの前半：provider を集め、AppModule のファイルから運ぶ

📄 `angular/packages/core/schematics/ng-generate/standalone-migration/standalone-bootstrap.ts` L207–223 （▶ の行: 215–221）

```ts
207 │ function migrateBootstrapCall(
208 │   analysis: BootstrapCallAnalysis,
209 │   tracker: ChangeTracker,
210 │   additionalProviders: Map<string, string> | null,
211 │   referenceResolver: ReferenceResolver,
212 │   typeChecker: ts.TypeChecker,
213 │   printer: ts.Printer,
214 │ ) {
215 ▶   const sourceFile = analysis.call.getSourceFile();
216 ▶   const moduleSourceFile = analysis.metadata.getSourceFile();
217 ▶   const providers = findLiteralProperty(analysis.metadata, 'providers');
218 ▶   const imports = findLiteralProperty(analysis.metadata, 'imports');
219 ▶   const nodesToCopy = new Set<ts.Node>();
220 ▶   const providersInNewCall: ts.Expression[] = [];
221 ▶   const moduleImportsInNewCall: ts.Expression[] = [];
222 │   let nodeLookup: NodeLookup | null = null;
223 │ 
```

215〜216 行目、書き換える呼び出しのファイル（`main.ts`）と、NgModule のファイル（`app.module.ts`）は別のことが多いので両方持ちます。219 行目の `nodesToCopy` が「`main.ts` に写すノード」、220〜221 行目が新しい呼び出しの `providers` と `importProvidersFrom(…)` の中身です。このあと（[前の章](../ngmodule/18-ngmodule-to-standalone.md)で引いた部分で）`AppModule` のメタデータを TODO のコメントで囲み、`providers` の要素を写し、`imports` を 4 節の関数に渡します。

📄 `angular/packages/core/schematics/ng-generate/standalone-migration/standalone-bootstrap.ts` L260–286 （▶ の行: 263–264, 266, 270–271, 276–277, 280）

```ts
260 │   // Top-level `registerLocaleData` calls aren't referenced from the module's metadata so they
261 │   // have to be carried over explicitly, otherwise the locale data won't be registered anymore
262 │   // once the module file is pruned.
263 ▶   if (moduleSourceFile !== sourceFile) {
264 ▶     const localeDataCalls = findRegisterLocaleDataCalls(moduleSourceFile, typeChecker);
265 │ 
266 ▶     if (localeDataCalls.length > 0) {
267 │       nodeLookup = nodeLookup || getNodeLookup(moduleSourceFile);
268 │ 
269 │       for (const statement of localeDataCalls) {
270 ▶         addNodesToCopy(sourceFile, statement, nodeLookup, tracker, nodesToCopy, referenceResolver);
271 ▶         nodesToCopy.add(statement);
272 │       }
273 │     }
274 │   }
275 │ 
276 ▶   if (additionalProviders) {
277 ▶     additionalProviders.forEach((moduleSpecifier, name) => {
278 │       providersInNewCall.push(
279 │         ts.factory.createCallExpression(
280 ▶           tracker.addImport(sourceFile, name, moduleSpecifier),
281 │           undefined,
282 │           undefined,
283 │         ),
284 │       );
285 │     });
286 │   }
```

📄 `angular/packages/core/schematics/ng-generate/standalone-migration/standalone-bootstrap.ts` L659–676 （▶ の行: 663, 665, 669, 671–672, 674）

```ts
659 │ function findRegisterLocaleDataCalls(
660 │   sourceFile: ts.SourceFile,
661 │   typeChecker: ts.TypeChecker,
662 │ ): ts.ExpressionStatement[] {
663 ▶   const importSpecifier = getImportSpecifier(sourceFile, '@angular/common', 'registerLocaleData');
664 │ 
665 ▶   if (importSpecifier === null) {
666 │     return [];
667 │   }
668 │ 
669 ▶   return sourceFile.statements.filter(
670 │     (statement): statement is ts.ExpressionStatement =>
671 ▶       ts.isExpressionStatement(statement) &&
672 ▶       ts.isCallExpression(statement.expression) &&
673 │       ts.isIdentifier(statement.expression.expression) &&
674 ▶       isReferenceToImport(typeChecker, statement.expression.expression, importSpecifier),
675 │   );
676 │ }
```

263〜274 行目は bdc09e8183a（2026-08-21「preserve registerLocaleData calls in standalone bootstrap migration」、#50886）で足されました。`app.module.ts` の一番外側に書いた `registerLocaleData(localeJa);` は NgModule のメタデータから参照されていないので、`app.module.ts` が prune の段で消えると一緒に消えていました。659〜676 行目で `@angular/common` の `registerLocaleData` を呼ぶトップレベルの文を集め、270 行目でその文が使う名前（`localeJa`）も運び、271 行目で文そのものも運びます。276〜286 行目は 1 節の Protractor の provider です。

📄 `angular/packages/core/schematics/ng-generate/standalone-migration/standalone-bootstrap.ts` L288–306 （▶ の行: 288, 291, 295–296, 298, 302, 305）

```ts
288 ▶   if (nodesToCopy.size > 0) {
289 │     let text = '\n\n';
290 │     nodesToCopy.forEach((node) => {
291 ▶       const transformedNode = remapDynamicImports(sourceFile.fileName, node);
292 │ 
293 │       // Use `getText` to try an preserve the original formatting. This only works if the node
294 │       // hasn't been transformed. If it has, we have to fall back to the printer.
295 ▶       if (transformedNode === node) {
296 ▶         text += transformedNode.getText() + '\n';
297 │       } else {
298 ▶         text += printer.printNode(ts.EmitHint.Unspecified, transformedNode, node.getSourceFile());
299 │       }
300 │     });
301 │     text += '\n';
302 ▶     tracker.insertText(sourceFile, getLastImportEnd(sourceFile), text);
303 │   }
304 │ 
305 ▶   replaceBootstrapCallExpression(analysis, providersInNewCall, moduleImportsInNewCall, tracker);
306 │ }
```

📄 `angular/packages/core/schematics/ng-generate/standalone-migration/standalone-bootstrap.ts` L1001–1017 （▶ の行: 1008–1010, 1012）

```ts
1001 │ /**
1002 │  * Gets the index after the last import in a file. Can be used to insert new code into the file.
1003 │  * @param sourceFile File in which to search for imports.
1004 │  */
1005 │ function getLastImportEnd(sourceFile: ts.SourceFile): number {
1006 │   let index = 0;
1007 │ 
1008 ▶   for (const statement of sourceFile.statements) {
1009 ▶     if (ts.isImportDeclaration(statement)) {
1010 ▶       index = Math.max(index, statement.getEnd());
1011 │     } else {
1012 ▶       break;
1013 │     }
1014 │   }
1015 │ 
1016 │   return index;
1017 │ }
```

運ぶノードは、291 行目で相対パスの `import('./…')` を直したうえで、変わっていなければ 296 行目の `getText()`（元の書式のまま）、変わっていれば 298 行目の printer で文字列にし、302 行目で `main.ts` の最後の import 文の後ろにまとめて入れます。1008〜1013 行目、「最後の import 文」は先頭から続く import 文の最後で、途中に別の文があればそこで止まります。前後に `'\n\n'` と `'\n'` を足すので、記録の `main.ts` には空行が 3 つ続くところができます。

📄 `angular/packages/core/schematics/ng-generate/standalone-migration/standalone-bootstrap.ts` L366–376 （▶ の行: 367–370, 374）

```ts
366 │ 
367 ▶   tracker.replaceNode(
368 ▶     analysis.call,
369 ▶     ts.factory.createCallExpression(bootstrapExpression, [], args),
370 ▶     // Note: it's important to pass in the source file that the nodes originated from!
371 │     // Otherwise TS won't print out literals inside of the providers that we're copying
372 │     // over from the module file.
373 │     undefined,
374 ▶     analysis.metadata.getSourceFile(),
375 │   );
376 │ }
```

組み立てた `bootstrapApplication(…)` で呼び出しを置き換えます。374 行目で printer に `app.module.ts` のソースファイルを渡すのは、370〜372 行目のコメントのとおり、providers の中のリテラルが元のファイルの文字列から印字されるからです。

## 4. imports の要素を振り分ける

📄 `angular/packages/core/schematics/ng-generate/standalone-migration/standalone-bootstrap.ts` L391–406 （▶ の行: 402–404）

```ts
391 │ function migrateImportsForBootstrapCall(
392 │   sourceFile: ts.SourceFile,
393 │   imports: ts.PropertyAssignment,
394 │   nodeLookup: NodeLookup,
395 │   importsForNewCall: ts.Expression[],
396 │   providersInNewCall: ts.Expression[],
397 │   tracker: ChangeTracker,
398 │   nodesToCopy: Set<ts.Node>,
399 │   referenceResolver: ReferenceResolver,
400 │   typeChecker: ts.TypeChecker,
401 │ ): void {
402 ▶   if (!ts.isArrayLiteralExpression(imports.initializer)) {
403 ▶     importsForNewCall.push(imports.initializer);
404 ▶     return;
405 │   }
406 │ 
```

`imports: SHARED_IMPORTS` のように配列リテラルでなければ、402〜405 行目でその式を丸ごと `importProvidersFrom(…)` の中に入れます。配列なら要素ごとに、`RouterModule.forRoot`（[importProvidersFrom の章](../ngmodule/14-ngmodule-import-providers-from.md)）と、次の 3 つを見ます。

📄 `angular/packages/core/schematics/ng-generate/standalone-migration/standalone-bootstrap.ts` L449–470 （▶ の行: 449, 451–452, 455, 457–458, 462, 464, 469）

```ts
449 ▶     if (ts.isIdentifier(element)) {
450 │       // `BrowserAnimationsModule` can be replaced with `provideAnimations`.
451 ▶       const animationsModule = 'platform-browser/animations';
452 ▶       const animationsImport = `@angular/${animationsModule}`;
453 │ 
454 │       if (
455 ▶         isClassReferenceInAngularModule(
456 │           element,
457 ▶           'BrowserAnimationsModule',
458 ▶           animationsModule,
459 │           typeChecker,
460 │         )
461 │       ) {
462 ▶         providersInNewCall.push(
463 │           ts.factory.createCallExpression(
464 ▶             tracker.addImport(sourceFile, 'provideAnimations', animationsImport),
465 │             [],
466 │             [],
467 │           ),
468 │         );
469 ▶         continue;
470 │       }
```

📄 `angular/packages/core/schematics/ng-generate/standalone-migration/standalone-bootstrap.ts` L491–515 （▶ の行: 492–493, 495, 498–499, 501, 506, 508, 513）

```ts
491 │       // `HttpClientModule` can be replaced with `provideHttpClient()`.
492 ▶       const httpClientModule = 'common/http';
493 ▶       const httpClientImport = `@angular/${httpClientModule}`;
494 │       if (
495 ▶         isClassReferenceInAngularModule(element, 'HttpClientModule', httpClientModule, typeChecker)
496 │       ) {
497 │         const callArgs = [
498 ▶           // we add `withInterceptorsFromDi()` to the call to ensure that class-based interceptors
499 ▶           // still work
500 │           ts.factory.createCallExpression(
501 ▶             tracker.addImport(sourceFile, 'withInterceptorsFromDi', httpClientImport),
502 │             [],
503 │             [],
504 │           ),
505 │         ];
506 ▶         providersInNewCall.push(
507 │           ts.factory.createCallExpression(
508 ▶             tracker.addImport(sourceFile, 'provideHttpClient', httpClientImport),
509 │             [],
510 │             callArgs,
511 │           ),
512 │         );
513 ▶         continue;
514 │       }
515 │     }
```

識別子が `BrowserAnimationsModule` なら `provideAnimations()`、`NoopAnimationsModule` なら `provideNoopAnimations()`（この 2 つの引用の間）、`HttpClientModule` なら `provideHttpClient(withInterceptorsFromDi())` を providers に足し、`importProvidersFrom` には入れません。`withInterceptorsFromDi()` を付けるのは、498〜499 行目のコメントのとおり、`HTTP_INTERCEPTORS` で登録したクラスの interceptor を動かし続けるためです（660fbf5d275、2023-02-03、#48949 が置き換えを足しました）。

判定はどれも[第 1 回](01-migx-standalone-modes.md)5 節の `isClassReferenceInAngularModule` で、455〜460 行目は `'platform-browser/animations'`、495 行目は `'common/http'` を渡します。22.2.7 の `.d.ts` の置き場所（`@angular/platform-browser/types/animations.d.ts`、`@angular/common/types/_module-chunk.d.ts`）にはこの文字列が無いので、どちらも当たらず、下の 517〜536 行目に落ちて `importProvidersFrom` に入ります。デモの「+ BrowserAnimationsModule」と「+ HttpClientModule」が npm の 22.2.7 の回、「（spec と同じ偽の d.ts）」が spec の beforeEach と同じ `.d.ts` を置いた回で、置き換えが起きるのは後者だけです。

> [!WARNING]
> **ハマりどころ**
>
> 置き換えが起きた場合の中身にも食い違いがあります。`packages/common/http/src/module.ts` の `HttpClientModule` は、1416eceeea6（2026-02-24「ensure HttpClientModule always uses the xhr backend」）から `provideHttpClient(withInterceptorsFromDi(), withXhr())` を provide しています（中身は[前の章](../ngmodule/18-ngmodule-to-standalone.md)の 4 節）。22.2.7 の `provideHttpClient()` の既定の backend は `FetchBackend` なので、506〜512 行目が作る `provideHttpClient(withInterceptorsFromDi())` は `withXhr()` が無いぶん、`HttpXhrBackend` から `FetchBackend` に変わります（アップロードの進捗のイベントなど、2 つの違いは[HttpXhrBackend の章](../http/07-http-backend-xhr.md)と[FetchBackend の章](../http/06-http-backend-fetch.md)）。spec の 5248 行目の it も `withXhr()` の無い形を期待しています。今は上の判定が当たらないので、実際には `importProvidersFrom(HttpClientModule)` のまま残り、XHR のままです。

📄 `angular/packages/core/schematics/ng-generate/standalone-migration/standalone-bootstrap.ts` L517–537 （▶ の行: 520–521, 523, 528, 531, 533–534）

```ts
517 │     const target =
518 │       // If it's a call, it'll likely be a `ModuleWithProviders`
519 │       // expression so the target is going to be call's expression.
520 ▶       ts.isCallExpression(element) && ts.isPropertyAccessExpression(element.expression)
521 ▶         ? element.expression.expression
522 │         : element;
523 ▶     const classDeclaration = findClassDeclaration(target, typeChecker);
524 │     const decorators = classDeclaration
525 │       ? getAngularDecorators(typeChecker, ts.getDecorators(classDeclaration) || [])
526 │       : undefined;
527 │ 
528 ▶     if (
529 │       !decorators ||
530 │       decorators.length === 0 ||
531 ▶       decorators.every(({name}) => name !== 'Directive' && name !== 'Component' && name !== 'Pipe')
532 │     ) {
533 ▶       importsForNewCall.push(element);
534 ▶       addNodesToCopy(sourceFile, element, nodeLookup, tracker, nodesToCopy, referenceResolver);
535 │     }
536 │   }
537 │ }
```

残りは 517〜536 行目です。`X.withConfig(…)` のような呼び出しなら 520〜521 行目で `X` のクラスを見ます。そのクラスが `@Directive`・`@Component`・`@Pipe` なら（standalone のコンポーネントを `imports` に入れていた場合）何もしないで捨て、それ以外なら 533 行目で `importProvidersFrom` の中身に入れ、534 行目でその式が使う名前を運ぶ対象にします。デモの「+ standalone のコンポーネント（Header）」で `Header` は消え、「+ 独自の NgModule」で `CoreModule` は `importProvidersFrom(BrowserModule, CoreModule)` に入ります。`BrowserModule` も同じ道で残ります（`bootstrapApplication` も同じ providers を入れます。`BrowserModule` のコンストラクタは二重読み込みの印を `skipSelf` で親の注入器から探すので、同じ注入器に並ぶ `bootstrapApplication` の印には当たりません。[BrowserModule の章](../ngmodule/12-ngmodule-browser-module.md)）。

## 5. 使っている名前を main.ts へ運ぶ

📄 `angular/packages/core/schematics/ng-generate/standalone-migration/standalone-bootstrap.ts` L688–719 （▶ の行: 696, 699–700, 705, 710–711, 713, 716–717）

```ts
688 │ function addNodesToCopy(
689 │   targetFile: ts.SourceFile,
690 │   rootNode: ts.Node,
691 │   nodeLookup: NodeLookup,
692 │   tracker: ChangeTracker,
693 │   nodesToCopy: Set<ts.Node>,
694 │   referenceResolver: ReferenceResolver,
695 │ ): void {
696 ▶   const refs = findAllSameFileReferences(rootNode, nodeLookup, referenceResolver);
697 │ 
698 │   for (const ref of refs) {
699 ▶     const importSpecifier = closestOrSelf(ref, ts.isImportSpecifier);
700 ▶     const importDeclaration = importSpecifier
701 │       ? closestNode(importSpecifier, ts.isImportDeclaration)
702 │       : null;
703 │ 
704 │     // If the reference is in an import, we need to add an import to the main file.
705 ▶     if (
706 │       importDeclaration &&
707 │       importSpecifier &&
708 │       ts.isStringLiteralLike(importDeclaration.moduleSpecifier)
709 │     ) {
710 ▶       const moduleName = importDeclaration.moduleSpecifier.text.startsWith('.')
711 ▶         ? remapRelativeImport(targetFile.fileName, importDeclaration.moduleSpecifier)
712 │         : importDeclaration.moduleSpecifier.text;
713 ▶       const symbolName = importSpecifier.propertyName
714 │         ? importSpecifier.propertyName.text
715 │         : importSpecifier.name.text;
716 ▶       const alias = importSpecifier.propertyName ? importSpecifier.name.text : undefined;
717 ▶       tracker.addImport(targetFile, symbolName, moduleName, alias);
718 │       continue;
719 │     }
```

📄 `angular/packages/core/schematics/ng-generate/standalone-migration/standalone-bootstrap.ts` L721–750 （▶ の行: 727–728, 737–739, 741, 746）

```ts
721 │     // The reference can also be a default import (e.g. locale data files like
722 │     // `import localeFr from '@angular/common/locales/fr'`) which the import manager
723 │     // doesn't support. Copy the import declaration over or recreate it as a named
724 │     // import of the `default` symbol if it can't be copied verbatim.
725 │     // Note: when the import clause consists only of a default import, the clause and its name
726 │     // have the same offsets so the node lookup can resolve the reference to either of the two.
727 ▶     const importClause = closestOrSelf(ref, ts.isImportClause);
728 ▶     const defaultImportName =
729 │       importClause !== null && (ref === importClause || ref === importClause.name)
730 │         ? (importClause.name ?? null)
731 │         : null;
732 │ 
733 │     if (importClause && defaultImportName) {
734 │       const declaration = closestNode(importClause, ts.isImportDeclaration);
735 │ 
736 │       if (declaration && ts.isStringLiteralLike(declaration.moduleSpecifier)) {
737 ▶         if (
738 ▶           importClause.namedBindings === undefined &&
739 ▶           !declaration.moduleSpecifier.text.startsWith('.')
740 │         ) {
741 ▶           nodesToCopy.add(declaration);
742 │         } else {
743 │           const moduleName = declaration.moduleSpecifier.text.startsWith('.')
744 │             ? remapRelativeImport(targetFile.fileName, declaration.moduleSpecifier)
745 │             : declaration.moduleSpecifier.text;
746 ▶           tracker.addImport(targetFile, 'default', moduleName, defaultImportName.text);
747 │         }
748 │         continue;
749 │       }
750 │     }
```

📄 `angular/packages/core/schematics/ng-generate/standalone-migration/standalone-bootstrap.ts` L752–786 （▶ の行: 752, 758–760, 766, 773, 775, 782）

```ts
752 ▶     const variableDeclaration = closestOrSelf(ref, ts.isVariableDeclaration);
753 │     const variableStatement = variableDeclaration
754 │       ? closestNode(variableDeclaration, ts.isVariableStatement)
755 │       : null;
756 │ 
757 │     // If the reference is a variable, we can attempt to import it or copy it over.
758 ▶     if (variableDeclaration && variableStatement && ts.isIdentifier(variableDeclaration.name)) {
759 ▶       if (isExported(variableStatement)) {
760 ▶         tracker.addImport(
761 │           targetFile,
762 │           variableDeclaration.name.text,
763 │           getRelativeImportPath(targetFile.fileName, ref.getSourceFile().fileName),
764 │         );
765 │       } else {
766 ▶         nodesToCopy.add(variableStatement);
767 │       }
768 │       continue;
769 │     }
770 │ 
771 │     // Otherwise check if the reference is inside of an exportable declaration, e.g. a function.
772 │     // This code that is safe to copy over into the new file or import it, if it's exported.
773 ▶     const closestExportable = closestOrSelf(ref, isExportableDeclaration);
774 │     if (closestExportable) {
775 ▶       if (isExported(closestExportable) && closestExportable.name) {
776 │         tracker.addImport(
777 │           targetFile,
778 │           closestExportable.name.text,
779 │           getRelativeImportPath(targetFile.fileName, ref.getSourceFile().fileName),
780 │         );
781 │       } else {
782 ▶         nodesToCopy.add(closestExportable);
783 │       }
784 │     }
785 │   }
786 │ }
```

`addNodesToCopy` は、providers や `imports` の式の中の名前が `app.module.ts` の中で何を指すかによって、運び方を変えます。

1. **import 文の名前（705〜719 行目）**

   `main.ts` にも同じ import を足させます。相対パスなら 710〜711 行目で `main.ts` から見たパスに直します。
2. **既定の import（727〜750 行目）**

   `import localeJa from '@angular/common/locales/ja'` のような、名前の並びの無い相対でない import は 741 行目で文ごと写し、それ以外は 746 行目で `default` を別名で import させます（`ChangeTracker` の import の部品は既定の import を作れないため、721〜724 行目のコメント）。
3. **変数（752〜769 行目）**

   export されていれば import させ（760〜764 行目）、されていなければ文ごと写します（766 行目）。デモの「+ RouterModule.forRoot」の `const routes` は後者です。
4. **関数・クラス・enum・interface・type（773〜784 行目）**

   同じく、export されていれば import、されていなければ写します。

📄 `angular/packages/core/schematics/ng-generate/standalone-migration/standalone-bootstrap.ts` L799–820 （▶ の行: 801–802, 805–806, 810, 818–819）

```ts
799 │   const results = new Set<ts.Node>();
800 │   const traversedTopLevelNodes = new Set<ts.Node>();
801 ▶   const excludeStart = rootNode.getStart();
802 ▶   const excludeEnd = rootNode.getEnd();
803 │ 
804 │   (function walk(node) {
805 ▶     if (!isReferenceIdentifier(node)) {
806 ▶       node.forEachChild(walk);
807 │       return;
808 │     }
809 │ 
810 ▶     const refs = referencesToNodeWithinSameFile(
811 │       node,
812 │       nodeLookup,
813 │       excludeStart,
814 │       excludeEnd,
815 │       referenceResolver,
816 │     );
817 │ 
818 ▶     if (refs === null) {
819 ▶       return;
820 │     }
```

📄 `angular/packages/core/schematics/ng-generate/standalone-migration/standalone-bootstrap.ts` L822–850 （▶ の行: 822, 829, 831, 835–836, 838–839, 846–847）

```ts
822 ▶     for (const ref of refs) {
823 │       if (results.has(ref)) {
824 │         continue;
825 │       }
826 │ 
827 │       results.add(ref);
828 │ 
829 ▶       const closestTopLevel = closestNode(ref, isTopLevelStatement);
830 │       // Avoid re-traversing the same top-level nodes since we know what the result will be.
831 ▶       if (!closestTopLevel || traversedTopLevelNodes.has(closestTopLevel)) {
832 │         continue;
833 │       }
834 │ 
835 ▶       // Keep searching, starting from the closest top-level node. We skip import declarations,
836 ▶       // because we already know about them and they may put the search into an infinite loop.
837 │       if (
838 ▶         !ts.isImportDeclaration(closestTopLevel) &&
839 ▶         isOutsideRange(
840 │           excludeStart,
841 │           excludeEnd,
842 │           closestTopLevel.getStart(),
843 │           closestTopLevel.getEnd(),
844 │         )
845 │       ) {
846 ▶         traversedTopLevelNodes.add(closestTopLevel);
847 ▶         walk(closestTopLevel);
848 │       }
849 │     }
850 │   })(rootNode);
```

名前の行き先は[第 1 回](01-migx-standalone-modes.md)の `findSameFileReferences` で同じファイルの中だけ探します。801〜802 行目、元の式の中は除き、見つかった参照を含むトップレベルの文（829 行目）の中もまた歩くので（847 行目）、`routes` が `App` を使い、`App` が別の定数を使う、という連なりもたどります。835〜836 行目のコメントのとおり import 文の中は歩きません（無限に回るのを避けるため）。

📄 `angular/packages/core/schematics/ng-generate/standalone-migration/standalone-bootstrap.ts` L892–918 （▶ の行: 898–899, 902, 904–905, 907, 917）

```ts
892 │ function remapDynamicImports<T extends ts.Node>(targetFileName: string, rootNode: T): T {
893 │   let hasChanged = false;
894 │   const transformer: ts.TransformerFactory<ts.Node> = (context) => {
895 │     return (sourceFile) =>
896 │       ts.visitNode(sourceFile, function walk(node: ts.Node): ts.Node {
897 │         if (
898 ▶           ts.isCallExpression(node) &&
899 ▶           node.expression.kind === ts.SyntaxKind.ImportKeyword &&
900 │           node.arguments.length > 0 &&
901 │           ts.isStringLiteralLike(node.arguments[0]) &&
902 ▶           node.arguments[0].text.startsWith('.')
903 │         ) {
904 ▶           hasChanged = true;
905 ▶           return context.factory.updateCallExpression(node, node.expression, node.typeArguments, [
906 │             context.factory.createStringLiteral(
907 ▶               remapRelativeImport(targetFileName, node.arguments[0]),
908 │             ),
909 │             ...node.arguments.slice(1),
910 │           ]);
911 │         }
912 │         return ts.visitEachChild(node, walk, context);
913 │       });
914 │   };
915 │ 
916 │   const result = ts.transform(rootNode, [transformer]).transformed[0] as T;
917 ▶   return hasChanged ? result : rootNode;
918 │ }
```

写すノードの中の `import('./lazy')` の相対パスを、`main.ts` から見たパスに直します。変わったときだけ 917 行目で新しいノードを返すので、3 節の 295 行目で「変わっていなければ元の書式のまま」が選べます。

## 6. デモ：AppModule の imports を切り替える

> **🧪 DEMO — standalone-bootstrap の後の main.ts（記録）**
>
> 記録のスクリプト（`rec-bootstrap.mjs`）が、`AppModule` の `imports` を変えた 11 の小さなプロジェクトに、本物の `@angular/core` 22.2.7 の `standalone-migration` を `mode: 'standalone-bootstrap'` で走らせました（Node v24.22.1）。点線のボタンの 2 回は、`node_modules` を npm の 22.2.7 ではなく spec の beforeEach（`standalone_migration_spec.ts` 61〜183 行目）と同じ偽の `.d.ts` にした回で、`main.ts` だけを比べます。
>
> 書き換わったファイル：src/app/app.ts、src/main.ts ／ 消えたファイル：src/app/app.module.ts
>
> ▶ [このデモはサイトで動かせます](https://angular-deep-dive-cyan.vercel.app/chapter/migx-standalone-bootstrap)

どの回でも `app.module.ts` は消えています。[第 1 回](01-migx-standalone-modes.md)の 3 節の再帰（prune の段）です。`platformBrowser` の import は使われないまま残ります。「全部」の回では、写した `const routes` の後ろに `import localeJa from …` の文が来ています。3 節の 302 行目がまとめて 1 か所に入れるためで、TypeScript では import 文はどこに書いても先に読み込まれるので、動きは変わりません。

## テストと直し方

spec は `test/standalone_migration_spec.ts` の `describe('standalone migration')`（16 行目）のうち、3865〜5515 行目の it がこのモードです。

| 約束 | it（行） |
| --- | --- |
| 呼び出しの形（platformBrowser・platformBrowserDynamic・PlatformRef） | 3865・3910・3956 |
| ルートの宣言とそのテスト | 4006・4098 |
| providers と名前を運ぶ・registerLocaleData・運ばないもの・import() のパス | 4173・4290・4350・4410 |
| importProvidersFrom に包む | 4466 |
| RouterModule.forRoot と各 withX | 4537〜5060 の 11 件 |
| animations・HttpClientModule の置き換え | 5115・5159・5204・5248 |
| standalone のクラスを捨てる・bootstrap が宣言に無い・Protractor・同じモジュール名の別名 | 5292・5343・5403・5459・5515 |

📄 `走らせたコマンドと結果（../angular、8576f161ae4、2026-12-01）`

```
cd ~/angular-research/angular   # 8576f161ae4
pnpm bazel test //packages/core/schematics/test:test --nocache_test_results --test_output=all \
  "--test_arg=--filter=standalone migration"
# 117 specs（16 shard の合計）, 0 failures
//packages/core/schematics/test:test                                     PASSED in 3.8s
```

4 節の判定を直す場所は[第 1 回](01-migx-standalone-modes.md)の `isClassReferenceInAngularModule`（`util.ts`）で、呼ぶ側の 455〜460 行目・495 行目は変えずに済みます。spec は、5115・5204・5248 行目の it の偽の `.d.ts` を 22.2.7 と同じ `types/` の置き方にした版を足します。判定を直すと 4 節の注意に書いた食い違いが表に出るので、506〜512 行目に `withXhr()` を足して `HttpClientModule` と同じ backend にするかどうかを、同じ変更で決める必要があります。足すなら 5248 行目の it の期待も `provideHttpClient(withInterceptorsFromDi(), withXhr())` に変わります。

## 聞かれそうな質問

**Q. bootstrap に 2 つコンポーネントがあるとどうなりますか？**

182 行目で先頭の 1 つだけを `bootstrapApplication` に渡します。2 つ目は宣言として standalone になりますが、起動はされなくなります。

**Q. AppModule の imports にあった NgModule はどこへ行きますか？**

`RouterModule.forRoot`（静的なオプションのとき）は `provideRouter`、animations と `HttpClientModule` は 449〜470 行目と 491〜515 行目で `provide*()` にする作りですが、22.2.7 のパッケージでは判定が当たらず、ほかの NgModule と同じく `importProvidersFrom(…)` に入ります（517〜536 行目）。standalone のコンポーネント・ディレクティブ・パイプは捨てます。

**Q. AppModule のファイルに書いた定数はどうなりますか？**

providers や `imports` から参照されていれば、export されていれば `main.ts` から import し、されていなければ文ごと `main.ts` に写します（752〜784 行目）。参照されていないトップレベルの文は、`registerLocaleData` の呼び出しだけが運ばれます（263〜274 行目）。

**Q. HttpClientModule を provideHttpClient に変えると、何が変わりますか？**

22.2.7 の `HttpClientModule` は `withXhr()` 付きなので XHR、移行が作る `provideHttpClient(withInterceptorsFromDi())` は既定の fetch です。今の 22.2.7 のパッケージの上では置き換え自体が起きないので、XHR のままです。

## 読み終えて

- `PlatformRef` の `bootstrapModule` を、引数の NgModule の `bootstrap` の先頭のコンポーネントで `bootstrapApplication` に置き換え、ルートの宣言を全部 standalone にする。
- `imports` は要素ごとに `provideRouter`・`provide*()`・捨てる・`importProvidersFrom` に振り分ける。
- providers や `imports` の式が使う名前は、import か文の写しで `main.ts` へ運ぶ。`registerLocaleData` だけは参照されていなくても運ぶ。
- animations と `HttpClientModule` の置き換えは、22.2.7 のパッケージの置き方では起きない。起きたとしても `HttpClientModule` の `withXhr()` が落ちる。

---

← 前: [要らなくなった NgModule を消す：prune-modules.ts](03-migx-prune-modules.md)  
次: [制御フローへの移行の解析：types.ts と util.ts](05-migx-control-flow-parse.md) →
