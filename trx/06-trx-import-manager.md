[目次](../README.md) › [コードを書き出す側の読み残し：translator・import の管理・JIT 向けの変換を行で埋める](README.md) › 第 6 回 / 全 12 回

# ImportManager：import を足すか使い回すか

> translator/src/import\_manager/import\_manager.ts：ImportManagerConfig と名前空間の import を強いる preset、addImport の流れ（前に作った import・元のソースの import・新しい import）と名前つきの import の別名の決め方、finalize が書き換え・削除・新しい import の 3 つの集合を作るまで。import の書き方ごとの ngtsc の出力と、1 つの ImportManager を 2 つのファイルに使ったときに名前空間の使い回しがファイルをまたぐこと。

angular/angular · 読了 約 13 分 · 発展 · [サイトで読む（デモが動きます）](https://angular-deep-dive-cyan.vercel.app/chapter/trx-import-manager)

---

この章で分かること：出力の `i0.ɵɵdefineComponent` の `i0` がどこで決まり、利用者の import の書き方（名前つき・名前空間・別名・型だけ・同じ名前のローカル変数）で出力の import がどう変わるかです。`ImportManager` の設定、`addImport` が「前に作ったもの → 元のソースの import → 新しい import」の順に試す流れ、新しい名前つきの import の別名の決め方、`finalize` が書き換え・削除・新しい import の 3 つの集合を作るまでを行で読みます。

読む対象は translator/src/import\_manager/import\_manager.ts です。`addImport` の中ほど（import\_manager.ts:152〜173）と `removeImport` と `finalize` の頭は [mig-replacements](../mig/05-mig-replacements.md) で、名前空間の import を作る行（import\_manager.ts:226〜256）は [compiler-reify-emit](../compiler/16-compiler-reify-emit.md) で読みました。使い回しの中身（reuse\_\*.ts）・名前が空いているかの調べ方・変換として当てる手順・誰がどの設定で使うかは[第 7 回](07-trx-import-reuse.md)です。

1. [1. 出力 AST を直す（1）文](01-trx-translator-statements.md)
2. [2. 出力 AST を直す（2）式](02-trx-translator-expressions.md)
3. [3. AstFactory の約束](03-trx-ast-factory.md)
4. [4. TypeScriptAstFactory](04-trx-typescript-factory.md)
5. [5. 型の翻訳](05-trx-type-translator.md)
6. **6. ImportManager**（この章）
7. [7. import の使い回しと変換](07-trx-import-reuse.md)
8. [8. Ivy の変換の読み残し](08-trx-ivy-transform-rest.md)
9. [9. signal の debugName](09-trx-signal-debug-name.md)
10. [10. JIT 向けのデコレーターの書き下し](10-trx-jit-downlevel.md)
11. [11. signal の input などの JIT 変換](11-trx-jit-initializer.md)
12. [12. spec と issue](12-trx-tests-issues.md)

## 1. 設定と、ngtsc が選ぶ形

📄 `angular/packages/compiler-cli/src/ngtsc/translator/src/import_manager/import_manager.ts` L26–51 （▶ の行: 28–33, 39–40, 43–47, 51）

```ts
26 │ /** Configuration for the import manager. */
27 │ export interface ImportManagerConfig {
28 ▶   generateUniqueIdentifier(file: ts.SourceFile, baseName: string): ts.Identifier | null;
29 ▶   shouldUseSingleQuotes(file: ts.SourceFile): boolean;
30 ▶   rewriter: ImportRewriter | null;
31 ▶   namespaceImportPrefix: string;
32 ▶   disableOriginalSourceFileReuse: boolean;
33 ▶   forceGenerateNamespacesForNewImports: boolean;
34 │ }
35 │ 
36 │ /**
37 │  * Preset configuration for forcing namespace imports.
38 │  *
39 ▶  * This preset is commonly used to avoid test differences to previous
40 ▶  * versions of the `ImportManager`.
41 │  */
42 │ export const presetImportManagerForceNamespaceImports: Partial<ImportManagerConfig> = {
43 ▶   // Forcing namespace imports also means no-reuse.
44 ▶   // Re-using would otherwise become more complicated and we don't
45 ▶   // expect re-usable namespace imports.
46 ▶   disableOriginalSourceFileReuse: true,
47 ▶   forceGenerateNamespacesForNewImports: true,
48 │ };
49 │ 
50 │ /** Branded string to identify a module name. */
51 ▶ export type ModuleName = string & {__moduleName: boolean};
```

1. **32〜33 行目：2 つの真偽**

   `disableOriginalSourceFileReuse` は「元のソースにある import を使い回さない」、`forceGenerateNamespacesForNewImports` は「新しく作る import はいつも名前空間の形にする」です。42〜48 行目の preset は両方を真にし、ngtsc の Ivy の変換（transform.ts:338〜341）と .d.ts の変換（declaration.ts:96〜99）がこれを使います。39〜40 行目のコメントは「前の版の ImportManager とのテストの差を小さくするため」で、43〜45 行目のとおり、名前空間を強いるなら使い回しもしない、という組です。
2. **28 行目・31 行目：名前の作り方**

   名前空間の名前は「接頭辞（既定 `i`）＋通し番号」で、そのファイルで名前が使われていれば 28 行目の関数が別の名前を返します（[第 7 回](07-trx-import-reuse.md)）。
3. **30 行目：rewriter**

   core 自身をコンパイルするとき、`@angular/core` の記号を r3\_symbols からの import に書き換える係（`R3SymbolsImportRewriter`）などです（[ngtsc-references-imports](../ngtsc/06-ngtsc-references-imports.md)）。

📄 `angular/packages/compiler-cli/src/ngtsc/translator/src/import_manager/import_manager.ts` L53–92 （▶ の行: 69–70, 72–74, 84–85, 89–91）

```ts
53 │ /**
54 │  * Import manager that can be used to conveniently and efficiently generate
55 │  * imports It efficiently re-uses existing source file imports, or previous
56 │  * generated imports.
57 │  *
58 │  * These capabilities are important for efficient TypeScript transforms that
59 │  * minimize structural changes to the dependency graph of source files, enabling
60 │  * as much incremental re-use as possible.
61 │  *
62 │  * Those imports may be inserted via a TypeScript transform, or via manual string
63 │  * manipulation using e.g. `magic-string`.
64 │  */
65 │ export class ImportManager
66 │   implements ImportGenerator<ts.SourceFile, ts.Identifier | ts.PropertyAccessExpression>
67 │ {
68 │   /** List of new imports that will be inserted into given source files. */
69 ▶   private newImports: Map<
70 ▶     ts.SourceFile,
71 │     {
72 ▶       namespaceImports: Map<ModuleName, ts.NamespaceImport>;
73 ▶       namedImports: Map<ModuleName, ts.ImportSpecifier[]>;
74 ▶       sideEffectImports: Set<ModuleName>;
75 │     }
76 │   > = new Map();
77 │ 
78 │   /**
79 │    * Keeps track of imports marked for removal. The root-level key is the file from which the
80 │    * import should be removed, the inner map key is the name of the module from which the symbol
81 │    * is being imported. The value of the inner map is a set of symbol names that should be removed.
82 │    * Note! the inner map tracks the original names of the imported symbols, not their local aliases.
83 │    */
84 ▶   private removedImports: Map<ts.SourceFile, Map<ModuleName, Set<string>>> = new Map();
85 ▶   private nextUniqueIndex = 0;
86 │   private config: ImportManagerConfig;
87 │ 
88 │   private reuseSourceFileImportsTracker: ReuseExistingSourceFileImportsTracker;
89 ▶   private reuseGeneratedImportsTracker: ReuseGeneratedImportsTracker = {
90 ▶     directReuseCache: new Map(),
91 ▶     namespaceImportReuseCache: new Map(),
92 │   };
```

📄 `angular/packages/compiler-cli/src/ngtsc/translator/src/import_manager/import_manager.ts` L94–123 （▶ の行: 96, 98–102, 104, 112–114, 120）

```ts
 94 │   constructor(config: Partial<ImportManagerConfig> = {}) {
 95 │     this.config = {
 96 ▶       shouldUseSingleQuotes: config.shouldUseSingleQuotes ?? (() => false),
 97 │       rewriter: config.rewriter ?? null,
 98 ▶       disableOriginalSourceFileReuse: config.disableOriginalSourceFileReuse ?? false,
 99 ▶       forceGenerateNamespacesForNewImports: config.forceGenerateNamespacesForNewImports ?? false,
100 ▶       namespaceImportPrefix: config.namespaceImportPrefix ?? 'i',
101 ▶       generateUniqueIdentifier:
102 ▶         config.generateUniqueIdentifier ?? createGenerateUniqueIdentifierHelper(),
103 │     };
104 ▶     this.reuseSourceFileImportsTracker = {
105 │       generateUniqueIdentifier: this.config.generateUniqueIdentifier,
106 │       reusedAliasDeclarations: new Set(),
107 │       updatedImports: new Map(),
108 │     };
109 │   }
110 │ 
111 │   /** Adds a side-effect import for the given module. */
112 ▶   addSideEffectImport(requestedFile: ts.SourceFile, moduleSpecifier: string) {
113 ▶     if (this.config.rewriter !== null) {
114 ▶       moduleSpecifier = this.config.rewriter.rewriteSpecifier(
115 │         moduleSpecifier,
116 │         requestedFile.fileName,
117 │       );
118 │     }
119 │ 
120 ▶     this._getNewImportsTrackerForFile(requestedFile).sideEffectImports.add(
121 │       moduleSpecifier as ModuleName,
122 │     );
123 │   }
```

69〜76 行目、新しい import は**ファイルごと**に「モジュール → 名前空間」「モジュール → 名前つきの並び」「副作用だけの import」の 3 つで覚えます。85 行目の通し番号は ImportManager に 1 つで、ファイルごとではありません。89〜92 行目の使い回しの記録も ImportManager に 1 つで、その中身は[第 7 回](07-trx-import-reuse.md)で読みました（5 節のデモで、ファイルをまたいだときの振る舞いを見ます）。

## 2. addImport の流れ

📄 `angular/packages/compiler-cli/src/ngtsc/translator/src/import_manager/import_manager.ts` L125–151 （▶ の行: 129–134, 138, 140, 146）

```ts
125 │   /**
126 │    * Adds an import to the given source-file and returns a TypeScript
127 │    * expression that can be used to access the newly imported symbol.
128 │    */
129 ▶   addImport(
130 ▶     request: ImportRequest<ts.SourceFile> & {asTypeReference: true},
131 ▶   ): ts.Identifier | ts.QualifiedName;
132 ▶   addImport(
133 ▶     request: ImportRequest<ts.SourceFile> & {asTypeReference?: undefined},
134 ▶   ): ts.Identifier | ts.PropertyAccessExpression;
135 │   addImport(
136 │     request: ImportRequest<ts.SourceFile> & {asTypeReference?: boolean},
137 │   ): ts.Identifier | ts.PropertyAccessExpression | ts.QualifiedName {
138 ▶     if (this.config.rewriter !== null) {
139 │       if (request.exportSymbolName !== null) {
140 ▶         request.exportSymbolName = this.config.rewriter.rewriteSymbol(
141 │           request.exportSymbolName,
142 │           request.exportModuleSpecifier,
143 │         );
144 │       }
145 │ 
146 ▶       request.exportModuleSpecifier = this.config.rewriter.rewriteSpecifier(
147 │         request.exportModuleSpecifier,
148 │         request.requestedFile.fileName,
149 │       );
150 │     }
151 │ 
```

1. **129〜134 行目：型の位置か、値の位置か**

   `asTypeReference: true` なら `i0.X` を修飾名（型の位置の名前）で、そうでなければプロパティアクセスで返します（513〜523 行目）。.d.ts の型の訪問者は前者を使います（[第 5 回](05-trx-type-translator.md)）。
2. **138〜150 行目：rewriter が先**

   記号の名前とモジュールの指定を、使い回しを調べる前に書き換えます。
3. **import\_manager.ts:152〜172：消す印の取り消し → 前に作ったもの → 新しく作る**

   [mig-replacements](../mig/05-mig-replacements.md) で読んだ行です。新しく作る道が次の `_generateNewImport` です。

📄 `angular/packages/compiler-cli/src/ngtsc/translator/src/import_manager/import_manager.ts` L202–225 （▶ の行: 206–207, 211–212, 217–218, 224–225）

```ts
202 │   private _generateNewImport(
203 │     request: ImportRequest<ts.SourceFile>,
204 │   ): ts.Identifier | [ts.Identifier, ts.Identifier] {
205 │     const {requestedFile: sourceFile} = request;
206 ▶     const disableOriginalSourceFileReuse = this.config.disableOriginalSourceFileReuse;
207 ▶     const forceGenerateNamespacesForNewImports = this.config.forceGenerateNamespacesForNewImports;
208 │ 
209 │     // If desired, attempt to re-use original source file imports as a base, or as much as possible.
210 │     // This may involve updates to existing import named bindings.
211 ▶     if (!disableOriginalSourceFileReuse) {
212 ▶       const reuseResult = attemptToReuseExistingSourceFileImports(
213 │         this.reuseSourceFileImportsTracker,
214 │         sourceFile,
215 │         request,
216 │       );
217 ▶       if (reuseResult !== null) {
218 ▶         return reuseResult;
219 │       }
220 │     }
221 │ 
222 │     // A new import needs to be generated.
223 │     // No candidate existing import was found.
224 ▶     const {namedImports, namespaceImports} = this._getNewImportsTrackerForFile(sourceFile);
225 ▶ 
```

211〜220 行目、使い回しが許されていれば元のソースの import を探し（[第 7 回](07-trx-import-reuse.md)）、見つかればそれで終わりです。見つからなければ 224 行目でこのファイルの新しい import の記録を出し、import\_manager.ts:226 から名前空間の形（[compiler-reify-emit](../compiler/16-compiler-reify-emit.md)）か、次の名前つきの形に進みます。

📄 `angular/packages/compiler-cli/src/ngtsc/translator/src/import_manager/import_manager.ts` L257–294 （▶ の行: 259, 263–266, 271–272, 274–276, 278–279, 287, 292）

```ts
257 │ 
258 │     // Otherwise, an individual named import is requested.
259 ▶     if (!namedImports.has(request.exportModuleSpecifier as ModuleName)) {
260 │       namedImports.set(request.exportModuleSpecifier as ModuleName, []);
261 │     }
262 │ 
263 ▶     const exportSymbolName = ts.factory.createIdentifier(request.exportSymbolName);
264 ▶     const fileUniqueName = request.unsafeAliasOverride
265 ▶       ? null
266 ▶       : this.config.generateUniqueIdentifier(sourceFile, request.exportSymbolName);
267 │ 
268 │     let needsAlias: boolean;
269 │     let specifierName: ts.Identifier;
270 │ 
271 ▶     if (request.unsafeAliasOverride) {
272 ▶       needsAlias = true;
273 │       specifierName = ts.factory.createIdentifier(request.unsafeAliasOverride);
274 ▶     } else if (fileUniqueName !== null) {
275 ▶       needsAlias = true;
276 ▶       specifierName = fileUniqueName;
277 │     } else {
278 ▶       needsAlias = false;
279 ▶       specifierName = exportSymbolName;
280 │     }
281 │ 
282 │     namedImports
283 │       .get(request.exportModuleSpecifier as ModuleName)!
284 │       .push(
285 │         ts.factory.createImportSpecifier(
286 │           false,
287 ▶           needsAlias ? exportSymbolName : undefined,
288 │           specifierName,
289 │         ),
290 │       );
291 │ 
292 ▶     return specifierName;
293 │   }
294 │ 
```

1. **264〜266 行目：名前が空いているか**

   `generateUniqueIdentifier` は、名前が空いていれば `null`、使われていれば `Component_1` のような別の名前を返します。
2. **271〜280 行目：別名を付けるか**

   `unsafeAliasOverride` があればその名前、名前がぶつかるなら作った名前を別名にし（`import { Component as Component_1 }`）、空いていれば別名なしです。
3. **292 行目：返すのは識別子 1 つ**

   名前空間の形は `[i0, 記号]` の組を、名前つきは識別子 1 つを返し、`createImportReference` が式か修飾名にします。

## 3. finalize：3 つの集合を作る

📄 `angular/packages/compiler-cli/src/ngtsc/translator/src/import_manager/import_manager.ts` L310–324 （▶ の行: 310–313, 316–317）

```ts
310 ▶     const affectedFiles = new Set<string>();
311 ▶     const updatedImportsResult = new Map<ts.NamedImports, ts.NamedImports>();
312 ▶     const newImportsResult = new Map<string, ts.ImportDeclaration[]>();
313 ▶     const deletedImports = new Set<ts.ImportDeclaration>();
314 │     const importDeclarationsPerFile = new Map<ts.SourceFile, ts.ImportDeclaration[]>();
315 │ 
316 ▶     const addNewImport = (fileName: string, importDecl: ts.ImportDeclaration) => {
317 ▶       affectedFiles.add(fileName);
318 │       if (newImportsResult.has(fileName)) {
319 │         newImportsResult.get(fileName)!.push(importDecl);
320 │       } else {
321 │         newImportsResult.set(fileName, [importDecl]);
322 │       }
323 │     };
324 │ 
```

📄 `angular/packages/compiler-cli/src/ngtsc/translator/src/import_manager/import_manager.ts` L325–352 （▶ の行: 326, 330–331, 333, 335–336, 340, 344–345, 347, 349）

```ts
325 │     // Collect original source file imports that need to be updated.
326 ▶     this.reuseSourceFileImportsTracker.updatedImports.forEach((expressions, importDecl) => {
327 │       const sourceFile = importDecl.getSourceFile();
328 │       const namedBindings = importDecl.importClause!.namedBindings as ts.NamedImports;
329 │       const moduleName = (importDecl.moduleSpecifier as ts.StringLiteral).text as ModuleName;
330 ▶       const newElements = namedBindings.elements
331 ▶         .concat(
332 │           expressions.map(({propertyName, fileUniqueAlias}) =>
333 ▶             ts.factory.createImportSpecifier(
334 │               false,
335 ▶               fileUniqueAlias !== null ? propertyName : undefined,
336 ▶               fileUniqueAlias ?? propertyName,
337 │             ),
338 │           ),
339 │         )
340 ▶         .filter((specifier) => this._canAddSpecifier(sourceFile, moduleName, specifier));
341 │ 
342 │       affectedFiles.add(sourceFile.fileName);
343 │ 
344 ▶       if (newElements.length === 0) {
345 ▶         deletedImports.add(importDecl);
346 │       } else {
347 ▶         updatedImportsResult.set(
348 │           namedBindings,
349 ▶           ts.factory.updateNamedImports(namedBindings, newElements),
350 │         );
351 │       }
352 │     });
```

元のソースの import に記号を足すと決めたもの（[第 7 回](07-trx-import-reuse.md)の `updatedImports`）を、ここで初めて `{ … }` の節に作り直します。340 行目で消す印の付いた記号を外し、全部外れたら 344〜345 行目で import の文ごと消す側に回します。デモの既定の設定の欄の「書き換える: { Component, signal } → { Component, signal, ɵɵdefineComponent }」がこの集合です。

📄 `angular/packages/compiler-cli/src/ngtsc/translator/src/import_manager/import_manager.ts` L354–393 （▶ の行: 355, 362, 368–371, 378, 382, 384–385, 388）

```ts
354 │     this.removedImports.forEach((removeMap, sourceFile) => {
355 ▶       if (removeMap.size === 0) {
356 │         return;
357 │       }
358 │ 
359 │       let allImports = importDeclarationsPerFile.get(sourceFile);
360 │ 
361 │       if (!allImports) {
362 ▶         allImports = sourceFile.statements.filter(ts.isImportDeclaration);
363 │         importDeclarationsPerFile.set(sourceFile, allImports);
364 │       }
365 │ 
366 │       for (const node of allImports) {
367 │         if (
368 ▶           !node.importClause?.namedBindings ||
369 ▶           !ts.isNamedImports(node.importClause.namedBindings) ||
370 ▶           this.reuseSourceFileImportsTracker.updatedImports.has(node) ||
371 ▶           deletedImports.has(node)
372 │         ) {
373 │           continue;
374 │         }
375 │ 
376 │         const namedBindings = node.importClause.namedBindings;
377 │         const moduleName = (node.moduleSpecifier as ts.StringLiteral).text as ModuleName;
378 ▶         const newImports = namedBindings.elements.filter((specifier) =>
379 │           this._canAddSpecifier(sourceFile, moduleName, specifier),
380 │         );
381 │ 
382 ▶         if (newImports.length === 0) {
383 │           affectedFiles.add(sourceFile.fileName);
384 ▶           deletedImports.add(node);
385 ▶         } else if (newImports.length !== namedBindings.elements.length) {
386 │           affectedFiles.add(sourceFile.fileName);
387 │           updatedImportsResult.set(
388 ▶             namedBindings,
389 │             ts.factory.updateNamedImports(namedBindings, newImports),
390 │           );
391 │         }
392 │       }
393 │     });
```

消す印（`removeImport`）は、元のソースの名前つきの import を 1 つずつ見て処理します。370〜371 行目、上で書き換えた・消した import は飛ばします（もう 340 行目で印を見たので）。名前空間の import と副作用の import は 368〜369 行目で対象外です。

📄 `angular/packages/compiler-cli/src/ngtsc/translator/src/import_manager/import_manager.ts` L395–427 （▶ の行: 397, 400, 406, 411, 415, 418–419, 424）

```ts
395 │     // Collect all new imports to be added. Named imports, namespace imports or side-effects.
396 │     this.newImports.forEach(({namedImports, namespaceImports, sideEffectImports}, sourceFile) => {
397 ▶       const useSingleQuotes = this.config.shouldUseSingleQuotes(sourceFile);
398 │       const fileName = sourceFile.fileName;
399 │ 
400 ▶       sideEffectImports.forEach((moduleName) => {
401 │         addNewImport(
402 │           fileName,
403 │           ts.factory.createImportDeclaration(
404 │             undefined,
405 │             undefined,
406 ▶             ts.factory.createStringLiteral(moduleName),
407 │           ),
408 │         );
409 │       });
410 │ 
411 ▶       namespaceImports.forEach((namespaceImport, moduleName) => {
412 │         const newImport = ts.factory.createImportDeclaration(
413 │           undefined,
414 │           ts.factory.createImportClause(undefined, undefined, namespaceImport),
415 ▶           ts.factory.createStringLiteral(moduleName, useSingleQuotes),
416 │         );
417 │ 
418 ▶         // IMPORTANT: Set the original TS node to the `ts.ImportDeclaration`. This allows
419 ▶         // downstream transforms such as tsickle to properly process references to this import.
420 │         //
421 │         // This operation is load-bearing in g3 as some imported modules contain special metadata
422 │         // generated by clutz, which tsickle uses to transform imports and references to those
423 │         // imports. See: `google3: node_modules/tsickle/src/googmodule.ts;l=637-640;rcl=615418148`
424 ▶         ts.setOriginalNode(namespaceImport.name, newImport);
425 │ 
426 │         addNewImport(fileName, newImport);
427 │       });
```

📄 `angular/packages/compiler-cli/src/ngtsc/translator/src/import_manager/import_manager.ts` L429–457 （▶ の行: 430–431, 434, 442）

```ts
429 │       namedImports.forEach((specifiers, moduleName) => {
430 ▶         const filteredSpecifiers = specifiers.filter((specifier) =>
431 ▶           this._canAddSpecifier(sourceFile, moduleName, specifier),
432 │         );
433 │ 
434 ▶         if (filteredSpecifiers.length > 0) {
435 │           const newImport = ts.factory.createImportDeclaration(
436 │             undefined,
437 │             ts.factory.createImportClause(
438 │               undefined,
439 │               undefined,
440 │               ts.factory.createNamedImports(filteredSpecifiers),
441 │             ),
442 ▶             ts.factory.createStringLiteral(moduleName, useSingleQuotes),
443 │           );
444 │ 
445 │           addNewImport(fileName, newImport);
446 │         }
447 │       });
448 │     });
449 │ 
450 │     return {
451 │       affectedFiles,
452 │       newImports: newImportsResult,
453 │       updatedImports: updatedImportsResult,
454 │       reusedOriginalAliasDeclarations: this.reuseSourceFileImportsTracker.reusedAliasDeclarations,
455 │       deletedImports,
456 │     };
457 │   }
```

1. **397 行目と 406 行目：引用符**

   `shouldUseSingleQuotes` は名前空間（415 行目）と名前つき（442 行目）の import には効きますが、406 行目の副作用の import は `createStringLiteral(moduleName)` だけで渡していません。デモの「1 つの ImportManager で 2 つのファイル」では、単引用符の設定でも `import "./polyfill";` は二重引用符でした。
2. **418〜424 行目：元の節の印**

   コメントのとおり、Google の中の tsickle（TypeScript を Closure 向けに直す道具）が、作った名前空間の名前から import の文をたどれるようにする行です。
3. **並ぶ順**

   1 つのファイルの中では、副作用 → 名前空間 → 名前つきの順に並びます（400・411・429 行目の順）。

## 4. 変換にする入口と、小道具

📄 `angular/packages/compiler-cli/src/ngtsc/translator/src/import_manager/import_manager.ts` L459–486 （▶ の行: 465–466, 468, 477, 482, 485）

```ts
459 │   /**
460 │    * Gets a TypeScript transform for the import manager.
461 │    *
462 │    * @param extraStatementsMap Additional set of statements to be inserted
463 │    *   for given source files after their imports. E.g. top-level constants.
464 │    */
465 ▶   toTsTransform(
466 ▶     extraStatementsMap?: Map<string, ts.Statement[]>,
467 │   ): ts.TransformerFactory<ts.SourceFile> {
468 ▶     return createTsTransformForImportManager(this, extraStatementsMap);
469 │   }
470 │ 
471 │   /**
472 │    * Transforms a single file as a shorthand, using {@link toTsTransform}.
473 │    *
474 │    * @param extraStatementsMap Additional set of statements to be inserted
475 │    *   for given source files after their imports. E.g. top-level constants.
476 │    */
477 ▶   transformTsFile(
478 │     ctx: ts.TransformationContext,
479 │     file: ts.SourceFile,
480 │     extraStatementsAfterImports?: ts.Statement[],
481 │   ): ts.SourceFile {
482 ▶     const extraStatementsMap = extraStatementsAfterImports
483 │       ? new Map([[file.fileName, extraStatementsAfterImports]])
484 │       : undefined;
485 ▶     return this.toTsTransform(extraStatementsMap)(ctx)(file);
486 │   }
```

📄 `angular/packages/compiler-cli/src/ngtsc/translator/src/import_manager/import_manager.ts` L488–511 （▶ の行: 491–492, 506, 509）

```ts
488 │   private _getNewImportsTrackerForFile(
489 │     file: ts.SourceFile,
490 │   ): NonNullable<ReturnType<(typeof this.newImports)['get']>> {
491 ▶     if (!this.newImports.has(file)) {
492 ▶       this.newImports.set(file, {
493 │         namespaceImports: new Map(),
494 │         namedImports: new Map(),
495 │         sideEffectImports: new Set(),
496 │       });
497 │     }
498 │     return this.newImports.get(file)!;
499 │   }
500 │ 
501 │   private _canAddSpecifier(
502 │     sourceFile: ts.SourceFile,
503 │     moduleSpecifier: ModuleName,
504 │     specifier: ts.ImportSpecifier,
505 │   ): boolean {
506 ▶     return !this.removedImports
507 │       .get(sourceFile)
508 │       ?.get(moduleSpecifier)
509 ▶       ?.has((specifier.propertyName || specifier.name).text);
510 │   }
511 │ }
```

📄 `angular/packages/compiler-cli/src/ngtsc/translator/src/import_manager/import_manager.ts` L513–523 （▶ の行: 518–519, 521）

```ts
513 │ /** Creates an import reference based on the given identifier, or nested access. */
514 │ function createImportReference(
515 │   asTypeReference: boolean,
516 │   ref: ts.Identifier | [ts.Identifier, ts.Identifier],
517 │ ): ts.Identifier | ts.QualifiedName | ts.PropertyAccessExpression {
518 ▶   if (asTypeReference) {
519 ▶     return Array.isArray(ref) ? ts.factory.createQualifiedName(ref[0], ref[1]) : ref;
520 │   } else {
521 ▶     return Array.isArray(ref) ? ts.factory.createPropertyAccessExpression(ref[0], ref[1]) : ref;
522 │   }
523 │ }
```

`toTsTransform` は `finalize` の結果を TypeScript の変換にする関数を呼ぶだけで、中身（import\_typescript\_transform.ts）は[第 7 回](07-trx-import-reuse.md)です。`transformTsFile` は 1 ファイル分の近道で、.d.ts の変換（declaration.ts:114）が使います。509 行目、消す印は「元の名前（`propertyName`）があればそれ、無ければ名前」で引くので、別名の import も元の名前で消せます。

## 5. デモ：import の書き方を切り替えて、emit した .js を見る

> **🧪 記録：@angular/compiler-cli 22.2.7 の ImportManager**
>
> 記録のスクリプト rec-ch6.mjs が、import の書き方を変えた a.ts を `NgtscProgram` で emit し、書き出された a.js を取りました（ngtsc の設定は名前空間を強いる preset）。同じ a.ts の `ts.SourceFile` に、**既定の設定**の `ImportManager` で 5 つの頼みを出した結果も並べています。最後の組は、1 つの ImportManager で 2 つのファイルに頼んだ場面です。
>
> ▶ [このデモはサイトで動かせます](https://angular-deep-dive-cyan.vercel.app/chapter/trx-import-manager)

| 入力の import | ngtsc の a.js | 既定の設定での `Component` の頼み |
| --- | --- | --- |
| 名前つき | 元の import を残し、`import * as i0` を足す | `Component`（元の import を使い回す） |
| 名前空間 `core` | 同じく `i0` を足す | `core.Component`（名前空間を使い回す） |
| 別名 `Cmp` | 同じく `i0` を足す | `Cmp` |
| 型だけ `import type` | 型だけの import は TypeScript が消す | 型だけの import は使い回さない（第 7 回） |
| ローカル変数 `i0` | `import * as i0_1` | 名前空間の頼みが `i0_1` |
| 自分の import が `i0`・`i1` | `i0_1`（core）と `i1_1`（./svc） | 同じく `i0_1` |

「1 つの ImportManager で 2 つのファイル」の名前空間を強いる設定では、b.ts の頼みに `i0.Component` が返りますが、`finalize` の b.ts の新しい import は**空**です。a.ts で作った名前空間の `i0` を、使い回しの記録（reuse\_generated\_imports.ts の `namespaceImportReuseCache`、キーはモジュール名だけ）がファイルを見ずに返したためです。既定の設定の記録では a.ts で名前空間を作っていないので、b.ts の名前空間の頼みには新しい import が足されました。a.ts で先に名前空間を頼んでいれば、同じ記録の引き方（reuse\_generated\_imports.ts の 47〜58 行目）で b.ts にも a.ts の `i0` が返る、というのがコードから読める振る舞いです。ngtsc の中の使い手はどれも 1 ファイルに 1 つの ImportManager を作るので（[第 7 回](07-trx-import-reuse.md)の 5 節）、今の ngtsc の出力では起きません。1 つの ImportManager を何ファイルにも使うのはマイグレーションの形です（[mig-replacements](../mig/05-mig-replacements.md)）。

📄 `記録のスクリプト rec-ch6.mjs`

```js
// 第 6 回（trx-import-manager）の記録。`node rec-ch6.mjs <出力の .data.ts>`
// (1) 入力の .ts を NgtscProgram で emit し、書き出された .js を取る（ngtsc の ImportManager は名前空間 import を強いる設定）。
// (2) 同じ入力の ts.SourceFile に、既定の設定の ImportManager で addImport を何度か頼み、返った式と finalize の結果を取る。
import fs from 'node:fs';
import { emitProject, writeDataTs, VERSION, ts, ImportManager, printNode, presetImportManagerForceNamespaceImports } from './lib.mjs';

const SCENES = [
  { key: 'named', label: '名前つき', src: `import {Component, signal} from '@angular/core';

@Component({selector: 'app-a', template: '{{ n() }}'})
export class A {
  n = signal(1);
}
` },
  { key: 'namespace', label: '名前空間', src: `import * as core from '@angular/core';

@core.Component({selector: 'app-a', template: '{{ n() }}'})
export class A {
  n = core.signal(1);
}
` },
  { key: 'alias', label: '別名', src: `import {Component as Cmp, signal as sig} from '@angular/core';

@Cmp({selector: 'app-a', template: '{{ n() }}'})
export class A {
  n = sig(1);
}
` },
  { key: 'typeonly', label: '型だけ', src: `import type {OnInit} from '@angular/core';
import {Component} from '@angular/core';

@Component({selector: 'app-a', template: 'a'})
export class A implements OnInit {
  ngOnInit() {}
}
` },
  { key: 'local-i0', label: 'ローカル変数 i0', src: `import {Component} from '@angular/core';

const i0 = 'mine';

@Component({selector: 'app-a', template: '{{ v }}'})
export class A {
  v = i0;
}
` },
  { key: 'import-i0', label: '自分の import が i0・i1', src: `import {Component} from '@angular/core';
import {Svc} from './svc';
import * as i0 from './other';
import {x as i1} from './other';

@Component({selector: 'app-a', template: '{{ v }}'})
export class A {
  v = i0.x + i1;
  constructor(private svc: Svc) {}
}
`, extra: { 'other.ts': 'export const x = 1;\n', 'svc.ts': "import {Injectable} from '@angular/core';\n@Injectable({providedIn: 'root'})\nexport class Svc {}\n" } },
];

// (2) の頼み方：ngtsc の ivy の変換が頼む形に近いもの
const REQUESTS = [
  ['@angular/core', 'Component'],
  ['@angular/core', 'ɵɵdefineComponent'],
  ['@angular/core', 'ɵɵdefineComponent'],
  ['@angular/common', 'NgIf'],
  ['@angular/core', null],
];

function direct(src) {
  const sf = ts.createSourceFile('a.ts', src, ts.ScriptTarget.ES2022, true, ts.ScriptKind.TS);
  const im = new ImportManager();
  const returned = REQUESTS.map(([mod, name]) => {
    const e = im.addImport({ exportModuleSpecifier: mod, exportSymbolName: name, requestedFile: sf });
    return `addImport(${JSON.stringify(mod)}, ${JSON.stringify(name)}) → ${printNode(e, sf)}`;
  });
  const r = im.finalize();
  const out = [];
  for (const [, decls] of r.newImports) for (const d of decls) out.push('新しく足す: ' + printNode(d, sf));
  for (const [oldN, newN] of r.updatedImports) out.push('書き換える: ' + printNode(oldN, sf) + ' → ' + printNode(newN, sf));
  for (const d of r.deletedImports) out.push('消す: ' + printNode(d, sf));
  return { returned, finalize: out };
}

const scenes = SCENES.map((s) => {
  const r = emitProject({ 'a.ts': s.src, ...(s.extra ?? {}) });
  return { key: s.key, label: s.label, src: s.src, js: r.out['a.js'] ?? null, diagnostics: r.diagnostics, emitError: r.emitError, direct: direct(s.src) };
});
// (3) 1 つの ImportManager で 2 つのファイルに頼む（ngtsc の Ivy の変換と同じ設定と、既定の設定）
function twoFiles(config, label, key) {
  const a = ts.createSourceFile('a.ts', '', ts.ScriptTarget.ES2022, true);
  const b = ts.createSourceFile('b.ts', '', ts.ScriptTarget.ES2022, true);
  const im = new ImportManager({ ...config, shouldUseSingleQuotes: () => true });
  const lines = [];
  im.addSideEffectImport(a, './polyfill');
  lines.push('addSideEffectImport(a.ts, "./polyfill")');
  for (const [sf, mod, name] of [[a, '@angular/core', 'Component'], [b, '@angular/core', 'Component'], [b, '@angular/core', null]]) {
    const e = im.addImport({ exportModuleSpecifier: mod, exportSymbolName: name, requestedFile: sf });
    lines.push(`addImport(${sf.fileName}, ${JSON.stringify(mod)}, ${JSON.stringify(name)}) → ${printNode(e, sf)}`);
  }
  const r = im.finalize();
  lines.push('', '// finalize（ファイルごとの新しい import）');
  for (const f of ['a.ts', 'b.ts']) {
    const ds = r.newImports.get(f) ?? [];
    lines.push(`${f}: ${ds.length ? ds.map((d) => printNode(d, a)).join(' ') : '（無し）'}`);
  }
  return { group: '1 つの ImportManager で 2 つのファイル', key, label, note: 'shouldUseSingleQuotes は両方のファイルで真にした', blocks: [{ title: '頼んだ順と返った式', text: lines.join('\n') }] };
}
const multi = [
  twoFiles({ ...presetImportManagerForceNamespaceImports }, '名前空間を強いる設定', 'two-ns'),
  twoFiles({}, '既定の設定', 'two-default'),
];
for (const m of multi) console.log(m.key + '\n' + m.blocks[0].text);

writeDataTs(process.argv[2], `第 6 回の記録（手元の記録のスクリプト rec-ch6.mjs と共通部分 lib.mjs を @angular/compiler-cli ${VERSION} で走らせた出力）`, {
  SCENES: scenes.map((s) => ({
    group: 'import の書き方', key: s.key, label: s.label,
    note: s.diagnostics.length ? '診断: ' + s.diagnostics.join(' / ') : undefined,
    blocks: [
      { title: '入力 a.ts', text: s.src, start: 1 },
      { title: 'ngtsc が書き出した a.js（名前空間 import を強いる設定）', text: s.js ?? s.emitError },
      { title: '既定の設定の ImportManager に直に頼んだ結果', text: [...s.direct.returned, '', '// finalize', ...s.direct.finalize].join('\n') },
    ],
  })).concat(multi),
  RECORD_SCRIPT: fs.readFileSync(new URL(import.meta.url), 'utf8'),
});
for (const s of scenes) console.log(`--- ${s.key}\n${s.js}\nDIAG ${JSON.stringify(s.diagnostics)} ${s.emitError}\n${s.direct.returned.join('\n')}\n${s.direct.finalize.join('\n')}`);

```

## テストと直し方

- `translator/test/import_manager_spec.ts` の `describe('import manager')`（:16）に 41 の it があります。設定は `it('should be able to always prefer namespace imports for new imports')`（:349）、名前のぶつかりは `it('should avoid conflicts with existing top-level identifiers')`（:493）、副作用の import は `it('should be able to add a side effect import')`（:477）、消す印は :881〜:1051 の 8 つです。
- 2 つのファイルに 1 つの ImportManager で頼む it と、副作用の import の引用符の it はありません。

📄 `ターミナル（8576f161ae4 の作業木で実行）`

```
git -C ../angular-fix worktree add <作業木> 8576f161ae4
cd <作業木> && pnpm install --frozen-lockfile --offline
pnpm bazel test //packages/compiler-cli/src/ngtsc/translator/test:test \
  --nocache_test_results --test_output=all
```

📄 `出力（抜粋）`

```
==================== Test output for //packages/compiler-cli/src/ngtsc/translator/test:test:
100 specs, 0 failures
//packages/compiler-cli/src/ngtsc/translator/test:test                   PASSED in 0.7s
（typescript_ast_factory_spec.ts と import_manager_spec.ts を合わせた数。2026-12-04 に実行）
```

1. **ファイルをまたぐ使い回しを止めるなら**

   reuse\_generated\_imports.ts の `namespaceImportReuseCache` のキーにファイル名を足します（`hashImportRequest` と同じ形）。spec は import\_manager\_spec.ts に、2 つの `ts.SourceFile` で名前空間を頼み、両方に import が足されることを見る it を足します。
2. **副作用の import の引用符なら**

   import\_manager.ts の 406 行目に `useSingleQuotes` を渡します。spec は :477 の it の隣に、`shouldUseSingleQuotes: () => true` の it を足します。

## 聞かれそうな質問

**Q. ngtsc の出力が、元の import があっても import \* as i0 を足すのはなぜですか。**

Ivy の変換の ImportManager が、使い回しを止めて名前空間を強いる preset で作られるからです（import\_manager.ts:42〜48、transform.ts:338〜341）。

**Q. ローカル変数に i0 があるとどうなりますか。**

名前空間の名前が `i0_1` になります。名前を作る関数がそのファイルの識別子を見て、空いている名前を返すからです（import\_manager.ts:239）。

**Q. 名前つきの import に別名が付くのはいつですか。**

同じ名前がそのファイルで使われているときと、`unsafeAliasOverride` を渡したときです（264〜280 行目）。

**Q. finalize は何を返しますか。**

書き換える名前つきの import、消す import、ファイルごとの新しい import の 3 つと、影響を受けたファイル、使い回した元の別名の宣言です（import\_manager.ts:303〜309・450〜456）。

**Q. 1 つの ImportManager を 2 つのファイルに使ってよいですか。**

名前つきの頼みはファイル名で分けて覚えますが、名前空間の使い回しはモジュール名だけで引くので、2 つ目のファイルに import の無い `i0.X` が返ることがあります（記録の「名前空間を強いる設定」）。

## 読み終えて

- addImport は「前に作ったもの → 元のソースの import → 新しい import」の順に試し、文はまだ作らない。
- ngtsc は名前空間を強いて使い回しを止める設定なので、出力はいつも `import * as iN` になる。
- finalize が初めて節を作り、書き換え・削除・新しい import の 3 つにまとめる。
- 名前空間の使い回しはファイルをまたぎ、副作用の import は引用符の設定を見ない。

---

← 前: [型の翻訳：TypeTranslatorVisitor と TypeEmitter](05-trx-type-translator.md)  
次: [import を使い回す道と、書き換えを当てる変換](07-trx-import-reuse.md) →
