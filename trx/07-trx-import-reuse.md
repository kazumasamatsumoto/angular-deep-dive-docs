[目次](../README.md) › [コードを書き出す側の読み残し：translator・import の管理・JIT 向けの変換を行で埋める](README.md) › 第 7 回 / 全 12 回

# import を使い回す道と、書き換えを当てる変換

> import\_manager/reuse\_source\_file\_imports.ts・reuse\_generated\_imports.ts・check\_unique\_identifier\_name.ts・import\_typescript\_transform.ts と translator/index.ts：ソースにもともとある import を探して使う条件、同じ実行で作った import をまとめる方法、識別子の名前が空いているかの調べ方、finalize の結果を ts の変換としてファイルに当てる手順。

angular/angular · 読了 約 12 分 · 発展 · [サイトで読む（デモが動きます）](https://angular-deep-dive-cyan.vercel.app/chapter/trx-import-reuse)

---

この章で分かること：`ImportManager.addImport` が「新しい import を作らずに済ませる」ために使う 3 つの小道具 （ソースにもともとある import を探す・同じ実行で作った import を覚えておく・名前が空いているかを調べる）と、`finalize` が返した書き換えの集合を TypeScript の変換としてファイルに当てる `createTsTransformForImportManager` を、行で読みます。本物の `ImportManager` を Node で動かし、使い回す場合・使い回さない場合の .js を並べ、**ImportManager を 2 つ使うと同じ `i0` が 2 回 import される**ことも確かめます。

読む対象は packages/compiler-cli/src/ngtsc/translator/src/import\_manager/ の reuse\_source\_file\_imports.ts・reuse\_generated\_imports.ts・check\_unique\_identifier\_name.ts・import\_typescript\_transform.ts と、translator/index.ts です。`addImport` と `finalize` の本体（import\_manager.ts）は[第 6 回](06-trx-import-manager.md)、ngtsc の出力で `i0` が作られる道は[reify と emit の章](../compiler/16-compiler-reify-emit.md)で読みました。

1. [1. 出力 AST を直す（1）文](01-trx-translator-statements.md)
2. [2. 出力 AST を直す（2）式](02-trx-translator-expressions.md)
3. [3. AstFactory の約束](03-trx-ast-factory.md)
4. [4. TypeScriptAstFactory](04-trx-typescript-factory.md)
5. [5. 型の翻訳](05-trx-type-translator.md)
6. [6. ImportManager](06-trx-import-manager.md)
7. **7. import の使い回しと変換**（この章）
8. [8. Ivy の変換の読み残し](08-trx-ivy-transform-rest.md)
9. [9. signal の debugName](09-trx-signal-debug-name.md)
10. [10. JIT 向けのデコレーターの書き下し](10-trx-jit-downlevel.md)
11. [11. signal の input などの JIT 変換](11-trx-jit-initializer.md)
12. [12. spec と issue](12-trx-tests-issues.md)

## 1. 入口：translator/index.ts が外に見せるもの

📄 `angular/packages/compiler-cli/src/ngtsc/translator/index.ts` L9–41 （▶ の行: 24–26, 41）

```ts
 9 │ export {
10 │   AstFactory,
11 │   BinaryOperator,
12 │   LeadingComment,
13 │   ObjectLiteralProperty,
14 │   SourceMapLocation,
15 │   SourceMapRange,
16 │   TemplateElement,
17 │   TemplateLiteral,
18 │   UnaryOperator,
19 │   VariableDeclarationType,
20 │ } from './src/api/ast_factory';
21 │ export {ImportGenerator, ImportRequest} from './src/api/import_generator';
22 │ export {Context} from './src/context';
23 │ export {
24 ▶   ImportManager,
25 ▶   ImportManagerConfig,
26 ▶   presetImportManagerForceNamespaceImports,
27 │ } from './src/import_manager/import_manager';
28 │ export {
29 │   ExpressionTranslatorVisitor,
30 │   RecordWrappedNodeFn,
31 │   TranslatorOptions,
32 │ } from './src/translator';
33 │ export {canEmitType, TypeEmitter, TypeReferenceTranslator} from './src/type_emitter';
34 │ export {translateType} from './src/type_translator';
35 │ export {
36 │   attachComments,
37 │   createTemplateMiddle,
38 │   createTemplateTail,
39 │   TypeScriptAstFactory,
40 │ } from './src/typescript_ast_factory';
41 ▶ export {translateExpression, translateStatement} from './src/typescript_translator';
```

translator の外（transform・typecheck・hmr・JIT の変換・core の schematics）から使えるのは、この 33 行だけです。import に関わるものは 24〜26 行目の `ImportManager`・`ImportManagerConfig`・`presetImportManagerForceNamespaceImports` の 3 つで、この章で読む 4 つのファイルの関数（`attemptToReuseExistingSourceFileImports` など）は export されていません。どれも `ImportManager` の中から呼ばれる部品です。41 行目の `translateExpression` / `translateStatement` は、出力 AST を TypeScript に直すとき `ImportManager` を受け取る入口です（[第 4 回](04-trx-typescript-factory.md)）。

## 2. もとの import を探す：attemptToReuseExistingSourceFileImports

📄 `angular/packages/compiler-cli/src/ngtsc/translator/src/import_manager/reuse_source_file_imports.ts` L14–41 （▶ の行: 26–28, 37, 40）

```ts
14 │ /**
15 │  * Tracker necessary for enabling re-use of original source file imports.
16 │  *
17 │  * The tracker holds information about original source file imports that
18 │  * need to be updated, or import declarations/specifiers that are now
19 │  * referenced due to the import manager.
20 │  */
21 │ export interface ReuseExistingSourceFileImportsTracker {
22 │   /**
23 │    * Map of import declarations that need to be updated to include the
24 │    * given symbols.
25 │    */
26 ▶   updatedImports: Map<
27 ▶     ts.ImportDeclaration,
28 ▶     {propertyName: ts.Identifier; fileUniqueAlias: ts.Identifier | null}[]
29 │   >;
30 │ 
31 │   /**
32 │    * Set of re-used alias import declarations.
33 │    *
34 │    * These are captured so that we can tell TypeScript to not elide these source file
35 │    * imports as we introduced references to them. More details: {@link AliasImportDeclaration}.
36 │    */
37 ▶   reusedAliasDeclarations: Set<AliasImportDeclaration>;
38 │ 
39 │   /** Generates a unique identifier for a name in the given file. */
40 ▶   generateUniqueIdentifier(file: ts.SourceFile, symbolName: string): ts.Identifier | null;
41 │ }
```

「tracker」は、この関数が `ImportManager` に返す記録の入れ物です。26〜29 行目は「既存の import 宣言に、あとで足す記号」、37 行目は「使い回した import の要素（あとで TypeScript に消させないもの）」、40 行目は名前を決める関数（3 節の後半）です。実体は import\_manager.ts のコンストラクタが作り、`ImportManager` 1 つにつき 1 つです。

📄 `angular/packages/compiler-cli/src/ngtsc/translator/src/import_manager/reuse_source_file_imports.ts` L43–77 （▶ の行: 53, 55, 58, 64–66, 71, 75）

```ts
43 │ /** Attempts to re-use original source file imports for the given request. */
44 │ export function attemptToReuseExistingSourceFileImports(
45 │   tracker: ReuseExistingSourceFileImportsTracker,
46 │   sourceFile: ts.SourceFile,
47 │   request: ImportRequest<ts.SourceFile>,
48 │ ): ts.Identifier | [ts.Identifier, ts.Identifier] | null {
49 │   // Walk through all source-file top-level statements and search for import declarations
50 │   // that already match the specified "moduleName" and can be updated to import the
51 │   // given symbol. If no matching import can be found, the last import in the source-file
52 │   // will be used as starting point for a new import that will be generated.
53 ▶   let candidateImportToBeUpdated: ts.ImportDeclaration | null = null;
54 │ 
55 ▶   for (let i = sourceFile.statements.length - 1; i >= 0; i--) {
56 │     const statement = sourceFile.statements[i];
57 │ 
58 ▶     if (!ts.isImportDeclaration(statement) || !ts.isStringLiteral(statement.moduleSpecifier)) {
59 │       continue;
60 │     }
61 │ 
62 │     // Side-effect imports are ignored, or type-only imports.
63 │     // TODO: Consider re-using type-only imports efficiently.
64 ▶     if (
65 ▶       !statement.importClause ||
66 ▶       statement.importClause.phaseModifier === ts.SyntaxKind.TypeKeyword
67 │     ) {
68 │       continue;
69 │     }
70 │ 
71 ▶     const moduleSpecifier = statement.moduleSpecifier.text;
72 │     // If the import does not match the module name, or requested target file, continue.
73 │     // Note: In the future, we may consider performing better analysis here. E.g. resolve paths,
74 │     // or try to detect re-usable symbols via type-checking.
75 ▶     if (moduleSpecifier !== request.exportModuleSpecifier) {
76 │       continue;
77 │     }
```

📄 `angular/packages/compiler-cli/src/ngtsc/translator/src/import_manager/reuse_source_file_imports.ts` L79–112 （▶ の行: 83–84, 86–87, 90, 94, 99, 101–103, 105–107, 110）

```ts
 79 │     if (statement.importClause.namedBindings) {
 80 │       const namedBindings = statement.importClause.namedBindings;
 81 │ 
 82 │       // A namespace import can be reused.
 83 ▶       if (ts.isNamespaceImport(namedBindings)) {
 84 ▶         tracker.reusedAliasDeclarations.add(namedBindings);
 85 │ 
 86 ▶         if (request.exportSymbolName === null) {
 87 ▶           return namedBindings.name;
 88 │         }
 89 │ 
 90 ▶         return [namedBindings.name, ts.factory.createIdentifier(request.exportSymbolName)];
 91 │       }
 92 │ 
 93 │       // Named imports can be re-used if a specific symbol is requested.
 94 ▶       if (ts.isNamedImports(namedBindings) && request.exportSymbolName !== null) {
 95 │         const existingElement = namedBindings.elements.find((e) => {
 96 │           // TODO: Consider re-using type-only imports efficiently.
 97 │           let nameMatches: boolean;
 98 │ 
 99 ▶           if (request.unsafeAliasOverride) {
100 │             // If a specific alias is passed, both the original name and alias have to match.
101 ▶             nameMatches =
102 ▶               e.propertyName?.text === request.exportSymbolName &&
103 ▶               e.name.text === request.unsafeAliasOverride;
104 │           } else {
105 ▶             nameMatches = e.propertyName
106 ▶               ? e.propertyName.text === request.exportSymbolName
107 ▶               : e.name.text === request.exportSymbolName;
108 │           }
109 │ 
110 ▶           return !e.isTypeOnly && nameMatches;
111 │         });
112 │ 
```

📄 `angular/packages/compiler-cli/src/ngtsc/translator/src/import_manager/reuse_source_file_imports.ts` L113–151 （▶ の行: 113–115, 121, 126–127, 131–132, 136–138, 145, 150）

```ts
113 ▶         if (existingElement !== undefined) {
114 ▶           tracker.reusedAliasDeclarations.add(existingElement);
115 ▶           return existingElement.name;
116 │         }
117 │ 
118 │         // In case the symbol could not be found in an existing import, we
119 │         // keep track of the import declaration as it can be updated to include
120 │         // the specified symbol name without having to create a new import.
121 ▶         candidateImportToBeUpdated = statement;
122 │       }
123 │     }
124 │   }
125 │ 
126 ▶   if (candidateImportToBeUpdated === null || request.exportSymbolName === null) {
127 ▶     return null;
128 │   }
129 │ 
130 │   // We have a candidate import. Update it to import what we need.
131 ▶   if (!tracker.updatedImports.has(candidateImportToBeUpdated)) {
132 ▶     tracker.updatedImports.set(candidateImportToBeUpdated, []);
133 │   }
134 │   const symbolsToBeImported = tracker.updatedImports.get(candidateImportToBeUpdated)!;
135 │   const propertyName = ts.factory.createIdentifier(request.exportSymbolName);
136 ▶   const fileUniqueAlias = request.unsafeAliasOverride
137 ▶     ? ts.factory.createIdentifier(request.unsafeAliasOverride)
138 ▶     : tracker.generateUniqueIdentifier(sourceFile, request.exportSymbolName);
139 │ 
140 │   // Since it can happen that multiple classes need to be imported within the
141 │   // specified source file and we want to add the identifiers to the existing
142 │   // import declaration, we need to keep track of the updated import declarations.
143 │   // We can't directly update the import declaration for each identifier as this
144 │   // would not be reflected in the AST— or would throw of update recording offsets.
145 ▶   symbolsToBeImported.push({
146 │     propertyName,
147 │     fileUniqueAlias,
148 │   });
149 │ 
150 ▶   return fileUniqueAlias ?? propertyName;
151 │ }
```

1. **55 行目：ファイルの文を後ろから歩く**

   見るのはトップレベルの文だけです。58 行目でモジュール名が文字列リテラルの `import` 宣言に絞ります。
2. **64〜69 行目：副作用だけの import と import type は飛ばす**

   `import './polyfill'` は importClause がありません。`import type {…}` は 66 行目の `phaseModifier` で見分けます （e10a63453d4 で `isTypeOnly` からこの形に変わりました）。型だけの import は .js で消えるので、値の参照には使えません。
3. **71〜77 行目：モジュール名は文字列で比べる**

   73〜74 行目のコメントのとおり、パスの解決はしません。`'./dep.js'` と `'./dep'` は別物です（記録の「モジュールの書き方が違う」）。
4. **83〜91 行目：名前空間の import なら必ず使える**

   `import * as core` があれば、記号を頼まれても名前空間を頼まれても使えます。90 行目は `[core, ElementRef]` の組を返し、呼び出し元（import\_manager.ts の `createImportReference`）が `core.ElementRef` に組み立てます。84 行目で「使い回した」と記録します。
5. **94〜111 行目：名前つきの import から同じ記号を探す**

   105〜107 行目、`ElementRef as ER` なら `propertyName`（もとの名前）で比べます。99〜103 行目は `unsafeAliasOverride`（呼び出し側が別名まで指定する頼み。6cbcef237ed で入った）のときで、もとの名前と別名の両方が一致しなければなりません。110 行目、`import {type ElementRef}` の要素は除きます。
6. **113〜116 行目：見つかればローカルの名前を返す**

   ER なら ER です。114 行目でその要素を記録します（4 節で TypeScript に「参照あり」と教える）。
7. **121 行目：見つからなければ「足す先の候補」にする**

   後ろから歩きながら候補を上書きするので、最後に残るのは**ファイルの中で一番前にある**同じモジュールの import です。51〜52 行目のコメントは「the last import in the source-file」と書いていますが、記録の「同じモジュールの import が 2 つ」では、先頭の `import {Component}` に足されました。
8. **126〜150 行目：候補の import に足す約束をする**

   名前空間を頼まれたとき（`exportSymbolName` が null）は、名前つきの import には足せないので null を返し、新しい import に回ります（126 行目）。記号なら 131〜134 行目で import 宣言ごとの配列に積み、136〜138 行目で別名を決めます。名前が空いていれば別名は null で、150 行目は `ElementRef` そのものを返します。143〜144 行目のコメントのとおり、宣言をここで作り直さず、`finalize` でまとめて作り直します（[第 6 回](06-trx-import-manager.md)）。

![attemptToReuseExistingSourceFileImports の判定。後ろから歩き、名前空間か同じ記号が見つかれば使い回す。見つからなければ一番前の候補に足す。](../assets/trx-import-reuse-1.svg)

*attemptToReuseExistingSourceFileImports の判定。後ろから歩き、名前空間か同じ記号が見つかれば使い回す。見つからなければ一番前の候補に足す。*

## 3. 作った import を覚える・名前が空いているかを調べる

### 同じ実行で作った import を覚える：reuse\_generated\_imports.ts

📄 `angular/packages/compiler-cli/src/ngtsc/translator/src/import_manager/reuse_generated_imports.ts` L15–31 （▶ の行: 16, 24, 30）

```ts
15 │ /** Branded string identifying a hashed {@link ImportRequest}. */
16 ▶ type ImportRequestHash = string & {__importHash: string};
17 │ 
18 │ /** Tracker capturing re-used generated imports. */
19 │ export interface ReuseGeneratedImportsTracker {
20 │   /**
21 │    * Map of previously resolved symbol imports. Cache can be re-used to return
22 │    * the same identifier without checking the source-file again.
23 │    */
24 ▶   directReuseCache: Map<ImportRequestHash, ts.Identifier | [ts.Identifier, ts.Identifier]>;
25 │ 
26 │   /**
27 │    * Map of module names and their potential namespace import
28 │    * identifiers. Allows efficient re-using of namespace imports.
29 │    */
30 ▶   namespaceImportReuseCache: Map<ModuleName, ts.Identifier>;
31 │ }
```

📄 `angular/packages/compiler-cli/src/ngtsc/translator/src/import_manager/reuse_generated_imports.ts` L33–59 （▶ の行: 38, 42–44, 47, 50, 54–55, 58）

```ts
33 │ /** Attempts to efficiently re-use previous generated import requests. */
34 │ export function attemptToReuseGeneratedImports(
35 │   tracker: ReuseGeneratedImportsTracker,
36 │   request: ImportRequest<ts.SourceFile>,
37 │ ): ts.Identifier | [ts.Identifier, ts.Identifier] | null {
38 ▶   const requestHash = hashImportRequest(request);
39 │ 
40 │   // In case the given import has been already generated previously, we just return
41 │   // the previous generated identifier in order to avoid duplicate generated imports.
42 ▶   const existingExactImport = tracker.directReuseCache.get(requestHash);
43 ▶   if (existingExactImport !== undefined) {
44 ▶     return existingExactImport;
45 │   }
46 │ 
47 ▶   const potentialNamespaceImport = tracker.namespaceImportReuseCache.get(
48 │     request.exportModuleSpecifier as ModuleName,
49 │   );
50 ▶   if (potentialNamespaceImport === undefined) {
51 │     return null;
52 │   }
53 │ 
54 ▶   if (request.exportSymbolName === null) {
55 ▶     return potentialNamespaceImport;
56 │   }
57 │ 
58 ▶   return [potentialNamespaceImport, ts.factory.createIdentifier(request.exportSymbolName)];
59 │ }
```

📄 `angular/packages/compiler-cli/src/ngtsc/translator/src/import_manager/reuse_generated_imports.ts` L61–82 （▶ の行: 67, 69–70, 79–80）

```ts
61 │ /** Captures the given import request and its generated reference node/path for future re-use. */
62 │ export function captureGeneratedImport(
63 │   request: ImportRequest<ts.SourceFile>,
64 │   tracker: ReuseGeneratedImportsTracker,
65 │   referenceNode: ts.Identifier | [ts.Identifier, ts.Identifier],
66 │ ) {
67 ▶   tracker.directReuseCache.set(hashImportRequest(request), referenceNode);
68 │ 
69 ▶   if (request.exportSymbolName === null && !Array.isArray(referenceNode)) {
70 ▶     tracker.namespaceImportReuseCache.set(
71 │       request.exportModuleSpecifier as ModuleName,
72 │       referenceNode,
73 │     );
74 │   }
75 │ }
76 │ 
77 │ /** Generates a unique hash for the given import request. */
78 │ function hashImportRequest(req: ImportRequest<ts.SourceFile>): ImportRequestHash {
79 ▶   return `${req.requestedFile.fileName}:${req.exportModuleSpecifier}:${req.exportSymbolName}${
80 ▶     req.unsafeAliasOverride ? ':' + req.unsafeAliasOverride : ''
81 │   }` as ImportRequestHash;
82 │ }
```

2 節がソースの import を見るのに対し、こちらは `ImportManager` 自身が前に作ったものを覚えます。`addImport` はこちらを先に呼びます（import\_manager.ts の 161〜167 行目）。

1. **78〜81 行目：頼みを文字列にする**

   「ファイル名:モジュール:記号（:別名）」です。ファイル名が入っているので、別のファイルの頼みとは混ざりません。
2. **42〜45 行目：まったく同じ頼みなら、同じ識別子を返す**

   ngtsc の出力で 1 つのファイルに `i0.ɵɵelementStart` が何十回出ても import が 1 つなのは、このためです。
3. **47〜58 行目：そのモジュールの名前空間を作ってあれば、それを使う**

   69〜74 行目のとおり、名前空間の頼み（記号が null）で作ったものだけを `namespaceImportReuseCache` に入れます。記録の「同じ実行で 2 回頼む」では、1 回目の名前空間の `i0` を 2 回目の `ElementRef` の頼みが使い、`i0.ElementRef` になりました。ngtsc は名前空間を強いる設定なので、import\_manager.ts の 246〜250 行目が記号の頼みでも名前空間をここに入れ、以後の記号はすべて `i0.X` になります。

### 名前が空いているか：createGenerateUniqueIdentifierHelper

📄 `angular/packages/compiler-cli/src/ngtsc/translator/src/import_manager/check_unique_identifier_name.ts` L19–58 （▶ の行: 23–26, 37, 41–42, 44–46, 49, 52–53, 56）

```ts
19 │ /**
20 │  * Generates a helper for `ImportManagerConfig` to generate unique identifiers
21 │  * for a given source file.
22 │  */
23 ▶ export function createGenerateUniqueIdentifierHelper(): ImportManagerConfig['generateUniqueIdentifier'] {
24 ▶   const generatedIdentifiers = new Set<string>();
25 ▶   const isGeneratedIdentifier = (sf: ts.SourceFile, identifierName: string) =>
26 ▶     generatedIdentifiers.has(`${sf.fileName}@@${identifierName}`);
27 │   const markIdentifierAsGenerated = (sf: ts.SourceFile, identifierName: string) =>
28 │     generatedIdentifiers.add(`${sf.fileName}@@${identifierName}`);
29 │ 
30 │   return (sourceFile: ts.SourceFile, symbolName: string) => {
31 │     const sf = sourceFile as SourceFileWithIdentifiers;
32 │ 
33 │     // NOTE: Typically accesses to TS fields are not renamed because the 1P externs
34 │     // produced from TypeScript are ensuring public fields are considered "external".
35 │     // See: https://developers.google.com/closure/compiler/docs/externs-and-exports.
36 │     // This property is internal, so not part of the externs— so we need be cautious
37 ▶     if (sf['identifiers'] === undefined) {
38 │       throw new Error('Source file unexpectedly lacks map of parsed `identifiers`.');
39 │     }
40 │ 
41 ▶     const isUniqueIdentifier = (name: string) =>
42 ▶       !sf['identifiers']!.has(name) && !isGeneratedIdentifier(sf, name);
43 │ 
44 ▶     if (isUniqueIdentifier(symbolName)) {
45 ▶       markIdentifierAsGenerated(sf, symbolName);
46 ▶       return null;
47 │     }
48 │ 
49 ▶     let name = null;
50 │     let counter = 1;
51 │     do {
52 ▶       name = `${symbolName}_${counter++}`;
53 ▶     } while (!isUniqueIdentifier(name));
54 │ 
55 │     markIdentifierAsGenerated(sf, name);
56 ▶     return ts.factory.createUniqueName(name, ts.GeneratedIdentifierFlags.Optimistic);
57 │   };
58 │ }
```

1. **37〜39 行目：sf.identifiers を読む**

   `identifiers` は TypeScript がパースのときに作る内部の Map で、ファイルに現れた識別子の文字を**全部**持っています。スコープは見ないので、オブジェクトのキー `{ElementRef: 1}` でも「使われている」とみなします（記録の「プロパティ名に同じ文字がある」で `ElementRef_1`）。`sf['identifiers']` と文字列で読むのは、Closure Compiler が内部のプロパティ名を縮めないようにするためです（acdd5d998a1）。本家ではこのあと c69da300800（PR #72169、2026-11-23 にマージ。手元の新しい本家 74961c66242 より後）が、44 行目の条件に「キーやプロパティの読み出しの名前を除いた名前の集合（`getBindingNames`）に無ければ空いている」を足しました。
2. **44〜47 行目：空いていれば null（別名は要らない）**

   呼び出し元は null を見て `import { ElementRef }` と別名なしで書きます。
3. **49〜56 行目：\_1、\_2 … と空くまで探す**

   見つけた名前は 56 行目の `createUniqueName(…, Optimistic)` で作ります。印字のときに TypeScript がもう一度ぶつかりを確かめる種類の識別子です。
4. **24〜28 行目：作った名前は「ファイル名@@名前」で覚える**

   同じ `ImportManager` が同じファイルで同じ名前を 2 度選ばないための集合です。キーにファイル名を入れたのは 126d33a34d4 で、それまでは a.ts で `input` を作ると b.ts の `input` まで `input_1` になっていました（schematics で困る）。ただしこの集合は 23 行目の関数を呼ぶたび、つまり **`ImportManager` ごとに別**です（5 節）。

## 4. 書き換えをファイルに当てる：createTsTransformForImportManager

📄 `angular/packages/compiler-cli/src/ngtsc/translator/src/import_manager/import_typescript_transform.ts` L23–55 （▶ の行: 27, 34, 38–42, 48, 51）

```ts
23 │ export function createTsTransformForImportManager(
24 │   manager: ImportManager,
25 │   extraStatementsForFiles?: Map<string, ts.Statement[]>,
26 │ ): ts.TransformerFactory<ts.SourceFile> {
27 ▶   return (ctx) => {
28 │     const {
29 │       affectedFiles,
30 │       newImports,
31 │       updatedImports,
32 │       reusedOriginalAliasDeclarations,
33 │       deletedImports,
34 ▶     } = manager.finalize();
35 │ 
36 │     // If we re-used existing source file alias declarations, mark those as referenced so TypeScript
37 │     // doesn't drop these thinking they are unused.
38 ▶     if (reusedOriginalAliasDeclarations.size > 0) {
39 ▶       const referencedAliasDeclarations = loadIsReferencedAliasDeclarationPatch(ctx);
40 ▶       if (referencedAliasDeclarations !== null) {
41 ▶         reusedOriginalAliasDeclarations.forEach((aliasDecl) =>
42 ▶           referencedAliasDeclarations.add(aliasDecl),
43 │         );
44 │       }
45 │     }
46 │ 
47 │     // Update the set of affected files to include files that need extra statements to be inserted.
48 ▶     if (extraStatementsForFiles !== undefined) {
49 │       for (const [fileName, statements] of extraStatementsForFiles.entries()) {
50 │         if (statements.length > 0) {
51 ▶           affectedFiles.add(fileName);
52 │         }
53 │       }
54 │     }
55 │ 
```

`toTsTransform` と `transformTsFile`（import\_manager.ts）はこの関数を呼ぶだけです。34 行目、変換が作られた時点で `finalize` を 1 回だけ呼び、結果を閉じ込めた関数を返します。だから `addImport` は、変換を作る前に全部済ませておく必要があります。

1. **38〜45 行目：使い回した import を「参照あり」と TypeScript に教える**

   TypeScript は、変換が走る**前**に「この import は値として使われているか」を判定し、使われていなければ .js から消します。型の位置でしか使っていなかった `import {ElementRef}` を 2 節で値に使い回すと、そのままでは import だけが消えてしまいます。

📄 `angular/packages/compiler-cli/src/ngtsc/imports/src/patch_alias_reference_resolution.ts` L105–119 （▶ の行: 105, 112–115, 117, 119）

```ts
105 ▶   const originalIsReferencedAliasDeclaration = emitResolver.isReferencedAliasDeclaration;
106 │   // If the emit resolver does not have a function called `isReferencedAliasDeclaration`, then
107 │   // we abort gracefully as most likely TS changed the internal structure of the emit resolver.
108 │   if (originalIsReferencedAliasDeclaration === undefined) {
109 │     throwIncompatibleTransformationContextError();
110 │   }
111 │ 
112 ▶   const referencedAliases = new Set<AliasImportDeclaration>();
113 ▶   emitResolver.isReferencedAliasDeclaration = function (node, ...args) {
114 ▶     if (isAliasImportDeclaration(node) && (referencedAliases as Set<ts.Node>).has(node)) {
115 ▶       return true;
116 │     }
117 ▶     return originalIsReferencedAliasDeclaration.call(emitResolver, node, ...args);
118 │   };
119 ▶   return (emitResolver[patchedReferencedAliasesSymbol] = referencedAliases);
```

39 行目の `loadIsReferencedAliasDeclarationPatch` は、TypeScript の内部の emit resolver の `isReferencedAliasDeclaration` を 113〜118 行目で包み、集合に入った宣言には「参照あり」と答えさせます。`ts.transform` だけで変換するとき（emit resolver が無い）は null が返るので、40 行目で飛ばします（973033abd2d、issue #59837）。JIT 向けの書き下し（[第 10 回](10-trx-jit-downlevel.md)）も同じ仕掛けを使います。記録の「実験」の「使い回した import を『参照あり』と教えない」は、記録のスクリプトで集合を空にしたもので、.js から import が消えて `ElementRef` だけが残りました。

📄 `angular/packages/compiler-cli/src/ngtsc/translator/src/import_manager/import_typescript_transform.ts` L56–77 （▶ の行: 57, 61–62, 65, 70–73）

```ts
56 │     const visitStatement: ts.Visitor<ts.Node, ts.Node | undefined> = (node) => {
57 ▶       if (!ts.isImportDeclaration(node)) {
58 │         return node;
59 │       }
60 │ 
61 ▶       if (deletedImports.has(node)) {
62 ▶         return undefined;
63 │       }
64 │ 
65 ▶       if (node.importClause === undefined || !ts.isImportClause(node.importClause)) {
66 │         return node;
67 │       }
68 │ 
69 │       const clause = node.importClause;
70 ▶       if (
71 ▶         clause.namedBindings === undefined ||
72 ▶         !ts.isNamedImports(clause.namedBindings) ||
73 ▶         !updatedImports.has(clause.namedBindings)
74 │       ) {
75 │         return node;
76 │       }
77 │ 
```

📄 `angular/packages/compiler-cli/src/ngtsc/translator/src/import_manager/import_typescript_transform.ts` L78–102 （▶ の行: 78, 82, 84, 96–99）

```ts
 78 ▶       const newClause = ctx.factory.updateImportClause(
 79 │         clause,
 80 │         clause.phaseModifier,
 81 │         clause.name,
 82 ▶         updatedImports.get(clause.namedBindings),
 83 │       );
 84 ▶       const newImport = ctx.factory.updateImportDeclaration(
 85 │         node,
 86 │         node.modifiers,
 87 │         newClause,
 88 │         node.moduleSpecifier,
 89 │         node.attributes,
 90 │       );
 91 │ 
 92 │       // This tricks TypeScript into thinking that the `importClause` is still optimizable.
 93 │       // By default, TS assumes, no specifiers are elide-able if the clause of the "original
 94 │       // node" has changed. google3:
 95 │       // typescript/unstable/src/compiler/transformers/ts.ts;l=456;rcl=611254538.
 96 ▶       ts.setOriginalNode(newImport, {
 97 ▶         importClause: newClause,
 98 ▶         kind: newImport.kind,
 99 ▶       } as Partial<ts.ImportDeclaration> as any);
100 │ 
101 │       return newImport;
102 │     };
```

1. **57〜63 行目：import 以外はそのまま、消す import は undefined**

   `deletedImports` は `removeImport` で全部の記号を消した宣言です（[第 6 回](06-trx-import-manager.md)）。
2. **70〜76 行目：書き換えるのは名前つきの import だけ**

   `updatedImports` のキーは `NamedImports` のノードそのものなので、2 節で候補にした宣言のものだけが当たります。
3. **96〜99 行目：書き換えた宣言の「元のノード」をすり替える**

   TypeScript は、元のノードと importClause が違う宣言を「手を入れた import」とみなし、要素ごとの削除（使われない要素を消す）をしなくなります。92〜95 行目のコメントのとおり、`importClause` だけを持つ偽の元ノードを付け、消す判断を続けさせます。

📄 `angular/packages/compiler-cli/src/ngtsc/translator/src/import_manager/import_typescript_transform.ts` L104–124 （▶ の行: 105–106, 109, 113, 117–119, 121）

```ts
104 │     return (sourceFile) => {
105 ▶       if (!affectedFiles.has(sourceFile.fileName)) {
106 ▶         return sourceFile;
107 │       }
108 │ 
109 ▶       sourceFile = ts.visitEachChild(sourceFile, visitStatement, ctx);
110 │ 
111 │       // Filter out the existing imports and the source file body.
112 │       // All new statements will be inserted between them.
113 ▶       const extraStatements = extraStatementsForFiles?.get(sourceFile.fileName) ?? [];
114 │       const existingImports: ts.Statement[] = [];
115 │       const body: ts.Statement[] = [];
116 │ 
117 ▶       for (const statement of sourceFile.statements) {
118 ▶         if (isImportStatement(statement)) {
119 ▶           existingImports.push(statement);
120 │         } else {
121 ▶           body.push(statement);
122 │         }
123 │       }
124 │ 
```

📄 `angular/packages/compiler-cli/src/ngtsc/translator/src/import_manager/import_typescript_transform.ts` L125–148 （▶ の行: 127–131, 144, 146）

```ts
125 │       return ctx.factory.updateSourceFile(
126 │         sourceFile,
127 ▶         [
128 ▶           ...existingImports,
129 ▶           ...(newImports.get(sourceFile.fileName) ?? []),
130 ▶           ...extraStatements,
131 ▶           ...body,
132 │         ],
133 │         sourceFile.isDeclarationFile,
134 │         sourceFile.referencedFiles,
135 │         sourceFile.typeReferenceDirectives,
136 │         sourceFile.hasNoDefaultLib,
137 │         sourceFile.libReferenceDirectives,
138 │       );
139 │     };
140 │   };
141 │ }
142 │ 
143 │ /** Whether the given statement is an import statement. */
144 ▶ function isImportStatement(stmt: ts.Statement): boolean {
145 │   return (
146 ▶     ts.isImportDeclaration(stmt) || ts.isImportEqualsDeclaration(stmt) || ts.isNamespaceImport(stmt)
147 │   );
148 │ }
```

105 行目、触らないファイルはそのまま返します。117〜123 行目で文を「import」と「それ以外」に分け、127〜132 行目で **もとの import → 新しい import → 足す文 → 本体**の順に並べ直します。ngtsc の出力で `import * as i0` がもとの import のすぐ下に来て、その下に `const _c0 = …`（ConstantPool の定数。transform.ts の 402 行目が `extraStatements` として渡す）が来るのはこの順です。146 行目の `ts.isNamespaceImport(stmt)` は、`NamespaceImport` が文ではなく importClause の一部なので、文に対して真になることはありません。

## 5. 誰がどの設定で使うか（と、2 つ使うときの穴）

| 使う場所 | 設定 | もとの import の使い回し |
| --- | --- | --- |
| Ivy の変換（transform.ts:338） | `presetImportManagerForceNamespaceImports` | しない（i0 を作る） |
| .d.ts の変換（declaration.ts:96） | 同上 | しない |
| HMR の更新関数（hmr/src/update\_declaration.ts:36） | 同上 + rewriter | しない |
| 型チェックの TCB（typecheck/src/context.ts:457 など） | `forceGenerateNamespacesForNewImports`・単引用符 | する |
| JIT の initializer API の変換（[第 11 回](11-trx-jit-initializer.md)） | 既定（`new ImportManager()`） | する |
| core の schematics（signal-migration など） | 既定 | する |

ngtsc の出力が `import {Component}` を使わずに `i0` を足すのは、表の 1 行目の設定のためで、この章の 2 節は ng build の .js には現れません。2 節が効くのは、ソースを読む人の目に触れる書き換え（schematics）と、JIT の変換です。

> [!WARNING]
> **ハマりどころ**
>
> 1 つのファイルに 2 つの `ImportManager` が名前空間を頼むと、どちらも `i0` を選びます。3 節の後半の 24 行目の集合は `ImportManager` ごとで、どちらも元のソース（`i0` を含まない `identifiers`）を見るからです。2 節も元のソースの文しか歩かないので、相手が足した `import * as i0` を使い回せません。記録の「ImportManager を 2 つ、同じファイルに」で `import * as i0 from "@angular/core"` が 2 行出ました。ngtsc で `jit: true` のコンポーネントと普通のクラスが同じファイルにあると、Ivy の変換と JIT の変換がちょうどこの形になります（[第 11 回](11-trx-jit-initializer.md)で再現）。

## 6. デモ：使い回す・使い回さない

> **🧪 記録：@angular/compiler-cli 22.2.7 の ImportManager**
>
> 記録のスクリプト rec-ch7.mjs が、npm の `@angular/compiler-cli` が export する `ImportManager` を、普通の `ts.Program` の emit の before 変換の中で作り、入力の `__R0__` などの場所に `addImport` の戻り値を入れて `transformTsFile` を当てました。.js は TypeScript の本物の emit（型だけの import の削除を含む）の出力です。最後の組は `NgtscProgram` の emit です。22.2.7 の bundle のこの章の 4 つの関数は、8576f161ae4 のソースと同じ処理でした。
>
> reuse\_source\_file\_imports.ts の 94〜116 行目。もとの ElementRef をそのまま返す。
>
> ▶ [このデモはサイトで動かせます](https://angular-deep-dive-cyan.vercel.app/chapter/trx-import-reuse)

📄 `記録のスクリプト rec-ch7.mjs`

```js
// 第 7 回の記録：ImportManager（npm の @angular/compiler-cli が export しているもの）を
// 普通の ts.Program の emit の before 変換の中で直接使い、addImport の戻り値と書き出された .js を取る。
// 入力の __R0__・__R1__ … の場所に、頼み（requests）の n 番目の addImport の戻り値を入れる。
// managers が 2 なら、ImportManager を 2 つ作り、k 番目の変換が __Rk__ を自分の addImport の戻り値で埋める。
import { ts, ImportManager, tsEmit, ngtscEmit, writeData, SITE, readSelf } from './lib.mjs';

const print = (n) => ts.createPrinter().printNode(ts.EmitHint.Unspecified, n, ts.createSourceFile('x.ts', '', ts.ScriptTarget.ES2022));

// 実験用：finalize の結果から reusedOriginalAliasDeclarations を空にする（import_typescript_transform.ts の 38〜45 行目を通らなくする）
class NoMarkImportManager extends ImportManager {
  finalize() {
    const f = super.finalize();
    return { ...f, reusedOriginalAliasDeclarations: new Set() };
  }
}

function runImportManager(source, requests, config = {}, managers = 1) {
  const log = [];
  let summary = null;
  const makeOne = (round) => (ctx) => (sf) => {
      if (!sf.fileName.endsWith('demo.ts')) return sf;
      const manager = config.noMark ? new NoMarkImportManager() : new ImportManager(config);
      const refs = requests.map((q, i) => {
        const node = manager.addImport({ exportModuleSpecifier: q.from, exportSymbolName: q.name, requestedFile: ts.getOriginalNode(sf), unsafeAliasOverride: q.alias });
        log.push({ request: `${managers > 1 ? `[ImportManager ${round + 1}] ` : ''}addImport({from: '${q.from}', name: ${q.name === null ? 'null' : `'${q.name}'`}${q.alias ? `, unsafeAliasOverride: '${q.alias}'` : ''}})`, result: print(node) });
        return node;
      });
      const f = manager.finalize();
      summary = {
        updatedImports: [...f.updatedImports.values()].map((n) => print(n)),
        newImports: [...(f.newImports.get(sf.fileName) ?? [])].map((n) => print(n)),
        reusedAliasDeclarations: [...f.reusedOriginalAliasDeclarations].map((n) => `${ts.SyntaxKind[n.kind]} ${n.getText()}`),
      };
      const visit = (node) => {
        if (ts.isIdentifier(node) && node.text === `__R${round}__`) return refs[0];
        if (ts.isIdentifier(node) && managers === 1 && /^__R\d+__$/.test(node.text)) return refs[Number(node.text.slice(3, -2))];
        return ts.visitEachChild(node, visit, ctx);
      };
      sf = ts.visitEachChild(sf, visit, ctx);
      return manager.transformTsFile(ctx, sf);
    };
  const r = tsEmit({ 'demo.ts': source, 'dep.ts': 'export class Dep {}\nexport class Other {}\n' }, () =>
    Array.from({ length: managers }, (_, i) => makeOne(i)),
  );
  return { js: r.out.get('demo.js'), log, summary };
}
function plainEmit(source) {
  return tsEmit({ 'demo.ts': source, 'dep.ts': 'export class Dep {}\n' }, () => []).out.get('demo.js');
}

const S = [];
const add = (group, key, label, source, requests, note, config, managers) => {
  const r = runImportManager(source, requests, config, managers);
  const blocks = [
    { title: '入力 demo.ts', text: source, start: 1 },
    { title: 'addImport の戻り値（印字）', text: r.log.map((l) => `${l.request}\n  → ${l.result}`).join('\n') },
    { title: '書き出された demo.js', text: r.js },
  ];
  if (r.summary && r.summary.reusedAliasDeclarations.length) {
    blocks.splice(2, 0, { title: 'finalize の reusedOriginalAliasDeclarations', text: r.summary.reusedAliasDeclarations.join('\n') });
  }
  S.push({ group, key, label, note: note + (config ? ` 設定: ${JSON.stringify(config)}` : ''), blocks });
};

add('使い回す', 'named', '同じ名前の import がある', `import {ElementRef} from '@angular/core';
export const ref = __R0__;
`, [{ from: '@angular/core', name: 'ElementRef' }], 'reuse_source_file_imports.ts の 94〜116 行目。もとの ElementRef をそのまま返す。');

add('使い回す', 'typeUse', '型だけで使っていた import を値で使う', `import {ElementRef} from '@angular/core';
export let el: ElementRef | null = null;
export const ref = __R0__;
`, [{ from: '@angular/core', name: 'ElementRef' }], 'もとの import は型の位置でしか使われていない。114 行目で reusedAliasDeclarations に入れ、import_typescript_transform.ts の 38〜45 行目が「参照されている」と TypeScript に教えるので、.js に import が残る。下の「変換なし」と比べる。');

add('使い回す', 'alias', '別名の import（as ER）', `import {ElementRef as ER} from '@angular/core';
export const ref = __R0__;
`, [{ from: '@angular/core', name: 'ElementRef' }], '105〜107 行目、propertyName（もとの名前）で比べ、115 行目でローカルの名前 ER を返す。');

add('使い回す', 'ns', '名前空間の import（* as core）', `import * as core from '@angular/core';
export const ref = __R0__;
export const mod = __R1__;
`, [{ from: '@angular/core', name: 'ElementRef' }, { from: '@angular/core', name: null }], '83〜91 行目。記号を頼めば core.ElementRef、名前空間を頼めば core。');

add('使い回す', 'append', '同じモジュールの import に足す', `import {Component} from '@angular/core';
export const c = Component;
export const ref = __R0__;
`, [{ from: '@angular/core', name: 'ElementRef' }], '121 行目で候補にし、131〜148 行目で「足す記号」を覚え、finalize で { Component, ElementRef } に作り直す。');

add('使い回す', 'twoImports', '同じモジュールの import が 2 つ', `import {Component} from '@angular/core';
import {Directive} from '@angular/core';
export const c = [Component, Directive];
export const ref = __R0__;
`, [{ from: '@angular/core', name: 'ElementRef' }], '55 行目で後ろから歩き、121 行目で候補を上書きし続けるので、残るのは先頭の import。51〜52 行目のコメントは「最後の import」と書いている。');

add('使い回す', 'generated', '同じ実行で 2 回頼む', `export const a = __R0__;
export const b = __R1__;
export const c = __R2__;
export const d = __R3__;
`, [{ from: '@angular/core', name: null }, { from: '@angular/core', name: 'ElementRef' }, { from: '@angular/core', name: 'ElementRef' }, { from: './dep', name: 'Dep' }], 'reuse_generated_imports.ts。1 回目で作った名前空間 i0 を 47〜58 行目が 2 回目に使い（i0.ElementRef）、3 回目は 42〜45 行目の完全一致で同じものを返す。');

add('使い回さない', 'typeOnlyDecl', 'import type { … }', `import type {ElementRef} from '@angular/core';
export let el: ElementRef | null = null;
export const ref = __R0__;
`, [{ from: '@angular/core', name: 'ElementRef' }], '64〜69 行目で import type の宣言は飛ばす。新しい import を作るが、ElementRef という名前はファイルにあるので check_unique_identifier_name.ts が ElementRef_1 を返す。');

add('使い回さない', 'typeOnlyElem', 'import { type … }', `import {type ElementRef, Component} from '@angular/core';
export let el: ElementRef | null = null;
export const c = Component;
export const ref = __R0__;
`, [{ from: '@angular/core', name: 'ElementRef' }], '110 行目で要素の type を除く。import 自体は候補になり、ElementRef as ElementRef_1 を足す。');

add('使い回さない', 'clash', '同じ名前のローカル変数', `const ElementRef = 'local';
export const local = ElementRef;
export const ref = __R0__;
`, [{ from: '@angular/core', name: 'ElementRef' }], '41〜42 行目、ファイルの identifiers にあれば使えない。49〜53 行目で _1 から順に空いている名前を探す。');

add('使い回さない', 'clash2', 'ElementRef_1 も使われている', `const ElementRef = 'local';
const ElementRef_1 = 'local too';
export const local = [ElementRef, ElementRef_1];
export const ref = __R0__;
`, [{ from: '@angular/core', name: 'ElementRef' }], '53 行目の do…while が ElementRef_2 まで進む。');

add('使い回さない', 'propName', 'プロパティ名に同じ文字がある', `export const obj = {ElementRef: 1};
export const ref = __R0__;
`, [{ from: '@angular/core', name: 'ElementRef' }], 'identifiers はファイルに現れた識別子の文字を全部持つので、オブジェクトのキーでも「使われている」とみなす（安全側）。本家の c69da300800（2026-11-23）は、キーやプロパティの読み出しの名前を除いて調べ直すようにした。');

add('使い回さない', 'specifier', 'モジュールの書き方が違う（./dep.js と ./dep）', `import {Other} from './dep.js';
export const o = Other;
export const dep = __R0__;
`, [{ from: './dep', name: 'Dep' }], '75 行目は文字列で比べるだけ。同じファイルを指していても別の import を作る。');

add('使い回さない', 'nsNew', '名前空間を頼む（名前つきの import しか無い）', `import {Component} from '@angular/core';
const i0 = 'taken';
export const c = [Component, i0];
export const core = __R0__;
`, [{ from: '@angular/core', name: null }], '94 行目は記号を頼んだときだけ。名前空間の頼みは import_manager.ts の 228 行目へ進み、i0 は使われているので i0_1 になる。');

add('使い回さない', 'preset', 'ngtsc の設定（presetImportManagerForceNamespaceImports）', `import {ElementRef} from '@angular/core';
export const c = ElementRef;
export const ref = __R0__;
`, [{ from: '@angular/core', name: 'ElementRef' }], 'disableOriginalSourceFileReuse が真なので reuse_source_file_imports.ts は呼ばれず、名前空間の import を新しく作る。ngtsc の .js に i0 が出るのはこのため。', { disableOriginalSourceFileReuse: true, forceGenerateNamespacesForNewImports: true });

add('実験', 'noMark', '使い回した import を「参照あり」と教えない', `import {ElementRef} from '@angular/core';
export let el: ElementRef | null = null;
export const ref = __R0__;
`, [{ from: '@angular/core', name: 'ElementRef' }], '記録のスクリプトで finalize の結果の reusedOriginalAliasDeclarations を空にした（38〜45 行目を通らない）。TypeScript は型だけの import として消し、ElementRef を指す import の無い .js になる。', { noMark: true });

add('実験', 'twoManagers', 'ImportManager を 2 つ、同じファイルに', `export const a = __R0__;
export const b = __R1__;
`, [{ from: '@angular/core', name: null }], '別々の ImportManager が同じファイルにそれぞれ名前空間の import を頼む（ngtsc の Ivy の変換と JIT の変換がこの形）。check_unique_identifier_name.ts の 24 行目の集合は ImportManager ごとなので、両方が i0 を選ぶ。', {}, 2);

// 型だけで使っていた import：変換なしなら消えることを見せる
const typeUsePlain = plainEmit(`import {ElementRef} from '@angular/core';
export let el: ElementRef | null = null;
`);

// ngtsc の本物の出力（もとの import は使い回さない）
const ngInput = `import {Component, ElementRef, inject} from '@angular/core';

@Component({selector: 'app-demo', template: '<p>hi</p>'})
export class Demo {
  el = inject(ElementRef);
}
`;
const ng = ngtscEmit({ 'demo.ts': ngInput });

S.find((s) => s.key === 'typeUse').blocks.push({ title: '比べる：変換なしで書き出した demo.js（__R0__ の行を除いた入力）', text: typeUsePlain });
S.push({
  group: 'ngtsc',
  key: 'ngtsc',
  label: 'NgtscProgram の emit（本物の ng build と同じ変換）',
  note: 'transform.ts の 338〜341 行目が presetImportManagerForceNamespaceImports で ImportManager を作るので、もとの import { ElementRef } があっても ɵcmp などは i0. で参照する。',
  blocks: [
    { title: '入力 demo.ts', text: ngInput, start: 1 },
    { title: '書き出された demo.js', text: ng.out.get('demo.js') },
  ],
});

writeData(`${SITE}/trx-import-reuse.data.ts`, '第 7 回の記録（手元の記録のスクリプト rec-ch7.mjs と共通部分 lib.mjs を走らせた出力）', {
  SCENES: S,
  RECORD_SCRIPT: readSelf(new URL(import.meta.url).pathname),
  LIB_SCRIPT: readSelf(new URL('./lib.mjs', import.meta.url).pathname).replace(SITE, '~/angular-research/angular-deep-dive/src/app/pages/chapters'),
});
console.log(S.length + ' scenes');

```

📄 `共通部分 lib.mjs（第 8〜11 回の記録も使う）`

```
// 「コードを書き出す側の読み残し」第 7〜11 回の記録の共通部分。
// 本物の @angular/compiler-cli（npm の公開物）と typescript を Node で動かし、
// 書き出された .js・.d.ts を文字列で取り出す。ページではコンパイラを読み込まない。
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
export const { NgtscProgram, ImportManager, VERSION } = cli;

/** 作業用のフォルダ（node_modules は共用の _pkg を指す） */
export function makeDir() {
  const dir = fs.mkdtempSync(path.join(HERE, 'tmp-'));
  fs.symlinkSync(path.join(PKG, 'node_modules'), path.join(dir, 'node_modules'), 'dir');
  return dir;
}
export function writeFiles(dir, files) {
  for (const [name, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
    fs.writeFileSync(path.join(dir, name), text);
  }
}
export const removeDir = (dir) => fs.rmSync(dir, { recursive: true, force: true });

/** 記録に入る作業場所のパスを <work> に置き換える */
export const scrub = (s, dir) => {
  const upper = dir.replace(/[^A-Za-z0-9]/g, '_').toUpperCase();
  return s.split(dir).join('<work>').split(upper).join('_WORK').replace(/_+USERS_[A-Z0-9_]*?_TMP_[A-Z0-9]{6}/g, '_WORK').replace(/\/(private\/)?tmp\/[^\s'"]*/g, '<work>');
};

export function tsOptions(dir, extra = {}) {
  return {
    target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.ES2022,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    experimentalDecorators: true,
    useDefineForClassFields: false,
    strict: true,
    skipLibCheck: true,
    declaration: false,
    rootDir: dir,
    outDir: path.join(dir, 'out'),
    ...extra,
  };
}

function diagText(d, dir) {
  const raw = String(d.code);
  const code = raw.startsWith('-99') ? 'NG' + raw.slice(3) : 'TS' + raw;
  let where = '';
  if (d.file && d.start !== undefined) {
    const { line, character } = d.file.getLineAndCharacterOfPosition(d.start);
    where = `${path.basename(d.file.fileName)}:${line + 1}:${character + 1} `;
  }
  return scrub(`${code} ${where}${ts.flattenDiagnosticMessageText(d.messageText, '\n')}`, dir);
}

/** 出力を取る host */
function capturingHost(options, out) {
  const host = ts.createCompilerHost(options);
  host.writeFile = (fileName, text) => {
    out.set(path.relative(options.outDir, fileName), text);
  };
  return host;
}

/**
 * NgtscProgram で emit する（ng build と同じ prepareEmit の変換が並ぶ）。
 * hook(ngp) を渡すと emit の前に呼ぶ。
 */
export function ngtscEmit(files, ngOptions = {}, hook) {
  const dir = makeDir();
  try {
    writeFiles(dir, files);
    const options = tsOptions(dir, ngOptions);
    const out = new Map();
    const host = capturingHost(options, out);
    const roots = Object.keys(files).filter((f) => f.endsWith('.ts')).map((f) => path.join(dir, f));
    const ngp = new NgtscProgram(roots, options, host);
    const extra = hook ? hook(ngp, dir) : undefined;
    const diags = [
      ...ngp.getTsSyntacticDiagnostics(),
      ...ngp.getTsSemanticDiagnostics(),
      ...ngp.getNgStructuralDiagnostics(),
      ...ngp.getNgSemanticDiagnostics(),
    ];
    const res = ngp.emit();
    return {
      out: new Map([...out].map(([k, v]) => [k, scrub(v, dir)])),
      diagnostics: [...diags, ...res.diagnostics].map((d) => diagText(d, dir)),
      extra,
    };
  } finally {
    removeDir(dir);
  }
}

/**
 * 普通の ts.Program で emit し、before に変換を足す（JIT 向けの変換・ImportManager を直接使う場面）。
 * makeBefore(program) が TransformerFactory の配列を返す。
 */
export function tsEmit(files, makeBefore, extraOptions = {}) {
  const dir = makeDir();
  try {
    writeFiles(dir, files);
    const options = tsOptions(dir, extraOptions);
    const out = new Map();
    const host = capturingHost(options, out);
    const roots = Object.keys(files).filter((f) => f.endsWith('.ts')).map((f) => path.join(dir, f));
    const program = ts.createProgram(roots, options, host);
    const before = makeBefore ? makeBefore(program, dir) : [];
    const res = program.emit(undefined, undefined, undefined, false, { before });
    const diags = [...program.getSyntacticDiagnostics(), ...program.getSemanticDiagnostics(), ...res.diagnostics];
    return {
      out: new Map([...out].map(([k, v]) => [k, scrub(v, dir)])),
      diagnostics: diags.map((d) => diagText(d, dir)),
      dir,
    };
  } finally {
    removeDir(dir);
  }
}

/** .data.ts に書く */
export function writeData(file, header, exportsObj) {
  let s = `// 自動生成 — 手で編集しないこと。\n// ${header}\n// @angular/compiler-cli ${VERSION.full}・typescript ${ts.version} を Node で動かした結果をそのまま入れている。\n\n`;
  for (const [k, v] of Object.entries(exportsObj)) {
    s += `export const ${k} = ${JSON.stringify(v, null, 2)};\n\n`;
  }
  fs.writeFileSync(file, s);
}
export const SITE = '~/angular-research/angular-deep-dive/src/app/pages/chapters';
export const readSelf = (p) => fs.readFileSync(p, 'utf8');

```

## テストと直し方

- spec は translator/test/import\_manager\_spec.ts です。2 節は `should be able to re-use existing source file namespace imports for symbols`（184 行目）・ `should be able to re-use existing source named bindings`（228 行目）・`should be able to add symbols to an existing source file named import`（250 行目）・ `should not re-use original source file type-only imports`（661 行目）・`… type-only import specifiers`（682 行目）、3 節の前半は `should be possible to generate a namespace import and re-use it for future symbols`（121 行目）・`should re-use previous similar generated imports`（629 行目）、3 節の後半は `should avoid conflicts with existing top-level identifiers`（493 行目）・`… deep identifiers`（517 行目）・`should avoid an import specifier alias if similar import is generated in different`（549 行目）、4 節の emit resolver が無い場合は `should work when using an isolated transform`（1074 行目）が固めています。
- 同じモジュールの import が 2 つあるときにどちらへ足すか、`ImportManager` を 2 つ使うときの名前は、どの it も見ていません。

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
（import_manager_spec.ts の 41 の it と typescript_ast_factory_spec.ts をまとめた数。2026-12-04 に実行）
```

1. **2 つの ImportManager が同じ名前を選ぶ穴なら**

   直す場所は 2 つ考えられます。check\_unique\_identifier\_name.ts の `isUniqueIdentifier`（41〜42 行目）が、元のソースの `identifiers` だけでなく 「変換の途中のファイルにすでにある import の名前」も見る形にするか、呼ぶ側（JIT の変換、[第 11 回](11-trx-jit-initializer.md)）が Ivy の変換と同じ `ImportManager` を受け取る形にするかです。spec は import\_manager\_spec.ts に「2 つの ImportManager で同じファイルに名前空間を頼む」it を足し、統合は test/ngtsc/ngtsc\_spec.ts の `jit: true` の it（925 行目）に「i0 の import が 1 つ」の期待を足します。
2. **コメントの食い違いなら**

   reuse\_source\_file\_imports.ts の 51〜52 行目を「同じモジュールの、ファイルの中で一番前の名前つき import に足す」に直します。import\_typescript\_transform.ts の 146 行目は消してよい条件です。

## 聞かれそうな質問

**Q. ng build の .js に、もとの import {Component} があるのに import \* as i0 が足されるのはなぜですか。**

Ivy の変換が `presetImportManagerForceNamespaceImports` で `ImportManager` を作り（transform.ts:338〜341）、`disableOriginalSourceFileReuse` が真なので 2 節の関数がそもそも呼ばれないからです。新しい import は必ず名前空間になります。

**Q. 型だけで使っていた import を値として使い回すと、.js から消えませんか。**

消えません。114 行目（名前空間なら 84 行目）で `reusedAliasDeclarations` に入れ、import\_typescript\_transform.ts の 38〜45 行目が emit resolver の判定を上書きします（patch\_alias\_reference\_resolution.ts:113〜118）。記録で集合を空にすると消えました。

**Q. import type {X} があるのに X を頼むと、何ができますか。**

64〜69 行目で飛ばされ、新しい import になります。`X` という名前はファイルにあるので、3 節の後半で `X_1` の別名が付きます（記録の `import { ElementRef as ElementRef_1 }`）。

**Q. 同じ記号を何度頼んでも import が 1 つなのはなぜですか。**

reuse\_generated\_imports.ts の 42〜45 行目が、「ファイル名:モジュール:記号」の文字列で前の結果を引くからです（78〜81 行目）。名前空間を作ってあれば 47〜58 行目でそれを使います。

**Q. 新しい import はファイルのどこに入りますか。**

もとの import の並びのすぐ後ろです（import\_typescript\_transform.ts:127〜132）。そのあとに ConstantPool の定数などの足す文、最後に本体が並びます。

## 読み終えて

- 使い回しには「ソースの import」（2 節）と「同じ実行で作った import」（3 節）の 2 つがあり、`addImport` は 3 節、2 節、新規の順に試します。
- ng build の Ivy の変換は 2 節を切っているので、2 節が効くのは JIT の変換・型チェック・schematics です。
- 使い回した import は、emit resolver の判定を上書きして .js に残します。
- 名前のぶつかりは `ImportManager` ごと・元のソースの識別子だけで調べるので、2 つの `ImportManager` が同じファイルを触ると `i0` が 2 つできます。

---

← 前: [ImportManager：import を足すか使い回すか](06-trx-import-manager.md)  
次: [Ivy の変換の読み残し：trait の欄・TraitCompiler の入れ物・default import と $localize と @fileoverview](08-trx-ivy-transform-rest.md) →
