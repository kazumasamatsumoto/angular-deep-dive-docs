[目次](../README.md) › [マイグレーションの読み残し：standalone・制御フロー・inject・signal の移行を行で埋める](README.md) › 第 1 回 / 全 12 回

# standalone への移行の入口：3 つのモードと共通の道具

> packages/core/schematics/ng-generate/standalone-migration/index.ts・util.ts：tsconfig ごとに NgtscProgram を作る入口、path の確かめ、結果を Tree に当てる手順と standalone-bootstrap の後の prune の再帰、3 つのモードが共通で使う道具（ReferenceResolver・NodeLookup・findClassDeclaration・isClassReferenceInAngularModule・isTestCall）。22.2.7 のパッケージでは common/http と animations のクラスの判定が当たらないこと。

angular/angular · 読了 約 11 分 · 中核 · [サイトで読む（デモが動きます）](https://angular-deep-dive-cyan.vercel.app/chapter/migx-standalone-modes)

---

この章で分かること：`ng generate @angular/core:standalone` の入口の `migrate` が、tsconfig ごとにどんなプログラムを作り、3 つのモードの結果をどう Tree に書き、standalone-bootstrap のときだけ何をもう 1 回走らせるかです。あわせて、3 つのモードが共通で使う道具（参照を探す `ReferenceResolver`、位置からノードを引く `NodeLookup`、クラスを探す `findClassDeclaration`、Angular のクラスかを調べる `isClassReferenceInAngularModule`）を読みます。

読む対象は `packages/core/schematics/ng-generate/standalone-migration/` の `index.ts`（203 行）と `util.ts`（381 行）です。3 つのモードの順番と、モードごとの分岐（`index.ts` 125〜160 行目）は[「standalone 既定の後」の章](../ngmodule/18-ngmodule-to-standalone.md)で読みました。tsconfig の集め方（`getProjectTsConfigPaths`）と `createProgramOptions`・`canMigrateFile` は[「プログラムを作る」の章](../mig/03-mig-program.md)です。

1. **1. standalone への移行の入口**（この章）
2. [2. 宣言を standalone にする](02-migx-to-standalone.md)
3. [3. 要らなくなった NgModule を消す](03-migx-prune-modules.md)
4. [4. bootstrapApplication に切り替える](04-migx-standalone-bootstrap.md)
5. [5. 制御フローへの移行の解析](05-migx-control-flow-parse.md)
6. [6. @if・@for・@switch を書く](06-migx-control-flow-blocks.md)
7. [7. inject() への移行の分析](07-migx-inject-analysis.md)
8. [8. inject() への移行の書き換え](08-migx-inject-rewrite.md)
9. [9. signal input への移行の内側](09-migx-signal-input-internals.md)
10. [10. ngClass と ngStyle](10-migx-ngclass-ngstyle.md)
11. [11. クエリと output の移行の残り](11-migx-queries-outputs.md)
12. [12. spec と issue](12-migx-tests-issues.md)

> [!NOTE]
> **ポイント**
>
> 引用は 8576f161ae4（22.2.0-next.7）のソースです。デモの記録は npm の `@angular/core` 22.2.7 の `schematics/bundles/standalone-migration.cjs` を動かしたものです。先に、8576f161ae4 の `standalone-migration/*.ts` を TypeScript で JS にし、トップレベルの関数とクラス 74 個の本体を bundle の中の同じ名前の関数と比べました（空白・コメント・bundle が付ける名前空間の前置きを除く）。74 個とも同じでした。新しい本家（74961c66242）でも、この 2 つのファイルは変わっていません。

## 1. 入口：tsconfig ごとに 1 回

📄 `angular/packages/core/schematics/ng-generate/standalone-migration/index.ts` L35–69 （▶ の行: 37–38, 42, 45–46, 51–52, 55–57, 61）

```ts
35 │ export function migrate(options: Options): Rule {
36 │   return async (tree, context) => {
37 ▶     const {buildPaths, testPaths} = await getProjectTsConfigPaths(tree);
38 ▶     const basePath = process.cwd();
39 │     const allPaths = [...buildPaths, ...testPaths];
40 │     // TS and Schematic use paths in POSIX format even on Windows. This is needed as otherwise
41 │     // string matching such as `sourceFile.fileName.startsWith(pathToMigrate)` might not work.
42 ▶     const pathToMigrate = normalizePath(join(basePath, options.path));
43 │     let migratedFiles = 0;
44 │ 
45 ▶     if (!allPaths.length) {
46 ▶       throw new SchematicsException(
47 │         'Could not find any tsconfig file. Cannot run the standalone migration.',
48 │       );
49 │     }
50 │ 
51 ▶     for (const tsconfigPath of allPaths) {
52 ▶       migratedFiles += standaloneMigration(tree, tsconfigPath, basePath, pathToMigrate, options);
53 │     }
54 │ 
55 ▶     if (migratedFiles === 0) {
56 ▶       throw new SchematicsException(
57 ▶         `Could not find any files to migrate under the path ${pathToMigrate}. Cannot run the standalone migration.`,
58 │       );
59 │     }
60 │ 
61 ▶     context.logger.info('🎉 Automated migration step has finished! 🎉');
62 │     context.logger.info(
63 │       'IMPORTANT! Please verify manually that your application builds and behaves as expected.',
64 │     );
65 │     context.logger.info(
66 │       `See https://angular.dev/reference/migrations/standalone for more information.`,
67 │     );
68 │   };
69 │ }
```

1. **37〜39 行目：tsconfig を集める**

   `angular.json` の build と test の `tsConfig` を全部並べます。38 行目の `basePath` は `process.cwd()`（コマンドを実行している作業ディレクトリ）です。
2. **42 行目：移行する場所を絶対パスにする**

   `options.path`（既定は `schema.json` の `"./"`）を `basePath` に `join` し、`normalizePath` で `/` 区切りにします。直前の 40〜41 行目のコメントのとおり、あとで `sourceFile.fileName.startsWith(pathToMigrate)` と文字列で比べるためです。
3. **45〜49 行目と 55〜59 行目：2 つの「見つからない」**

   tsconfig が 1 つも無ければ 46 行目、どの tsconfig でも移行するファイルが 0 個なら 56 行目で `SchematicsException` を投げます。どちらも Tree には何も書きません。
4. **51〜53 行目：tsconfig ごとに `standaloneMigration`**

   戻り値（そのプログラムで対象になったファイルの数）を足していきます。同じファイルが build と test の両方の tsconfig に入っていれば、2 回数えられ、2 回移行にかけられます。
5. **61〜67 行目：終わりのログ**

   3 行の `info` です。どのファイルを書き換えたかは出しません（デモの記録の 3 回とも、ログはこの 3 行だけでした）。

## 2. プログラムを作る

📄 `angular/packages/core/schematics/ng-generate/standalone-migration/index.ts` L79–101 （▶ の行: 79–80, 85, 92–93, 95, 99–100）

```ts
 79 ▶   if (schematicOptions.path.startsWith('..')) {
 80 ▶     throw new SchematicsException(
 81 │       'Cannot run standalone migration outside of the current project.',
 82 │     );
 83 │   }
 84 │ 
 85 ▶   const {host, options, rootNames} = createProgramOptions(
 86 │     tree,
 87 │     tsconfigPath,
 88 │     basePath,
 89 │     undefined,
 90 │     undefined,
 91 │     {
 92 ▶       _enableTemplateTypeChecker: true, // Required for the template type checker to work.
 93 ▶       compileNonExportedClasses: true, // We want to migrate non-exported classes too.
 94 │       // Avoid checking libraries to speed up the migration.
 95 ▶       skipLibCheck: true,
 96 │       skipDefaultLibCheck: true,
 97 │     },
 98 │   );
 99 ▶   const referenceLookupExcludedFiles = /node_modules|\.ngtypecheck\.ts/;
100 ▶   const program = createProgram({rootNames, host, options, oldProgram}) as NgtscProgram;
101 │   const printer = ts.createPrinter();
```

79 行目は `path` が `..` で始まるときの止め方です（記録の `path: '../x'` は「Cannot run standalone migration outside of the current project.」）。85〜98 行目の `createProgramOptions` に渡す上書きが、このマイグレーションの性格を決めています。92 行目の `_enableTemplateTypeChecker` で `TemplateTypeChecker`（テンプレートが使うディレクティブやパイプを答える、型チェックの部品）を使えるようにし、93 行目の `compileNonExportedClasses` で export されていないクラスも Angular のクラスとして解析させます。100 行目の `createProgram` は `@angular/compiler-cli` の `NgtscProgram` を返します。TypeScript だけのプログラムではなく、Angular のコンパイラごと立ち上げています。99 行目の正規表現は、あとで参照を探すときに読まないファイル（`node_modules` と、型チェック用に作られる `.ngtypecheck.ts`）です。

📄 `angular/packages/core/schematics/ng-generate/standalone-migration/index.ts` L103–120 （▶ の行: 103–104, 109, 114–115, 118–119）

```ts
103 ▶   if (existsSync(pathToMigrate) && !statSync(pathToMigrate).isDirectory()) {
104 ▶     throw new SchematicsException(
105 │       `Migration path ${pathToMigrate} has to be a directory. Cannot run the standalone migration.`,
106 │     );
107 │   }
108 │ 
109 ▶   const sourceFiles = program
110 │     .getTsProgram()
111 │     .getSourceFiles()
112 │     .filter(
113 │       (sourceFile) =>
114 ▶         sourceFile.fileName.startsWith(pathToMigrate) &&
115 ▶         canMigrateFile(basePath, sourceFile, program.getTsProgram()),
116 │     );
117 │ 
118 ▶   if (sourceFiles.length === 0) {
119 ▶     return 0;
120 │   }
```

103 行目の `existsSync` と `statSync` は Node の `fs` です。Tree ではなく本物のディスクを見て、`path` がファイルならエラーにします。114〜115 行目で、プログラムの全ファイルのうち `pathToMigrate` の下にあり、`canMigrateFile`（.d.ts と `node_modules` を外す共通部品）を通るものだけを残します。0 個なら 119 行目で 0 を返し、1 節の 55 行目の合計に効きます（記録の `path: 'src/nothing'` は「Could not find any files to migrate under the path …」）。

## 3. 結果を Tree に書く、bootstrap の後は消す段をもう 1 回

モードごとの分岐（[前の章](../ngmodule/18-ngmodule-to-standalone.md)で引いた部分）で、3 つの関数はどれも `ChangesByFile`（ファイルごとの「位置・消す長さ・入れる文字列」の配列）を返します。prune-ng-modules だけは、それに加えて消すファイルの集合 `filesToRemove` を返します（138 行目）。

📄 `angular/packages/core/schematics/ng-generate/standalone-migration/index.ts` L162–184 （▶ の行: 164, 168, 171–172, 174, 177, 182）

```ts
162 │   for (const [file, changes] of pendingChanges.entries()) {
163 │     // Don't attempt to edit a file if it's going to be deleted.
164 ▶     if (filesToRemove?.has(file)) {
165 │       continue;
166 │     }
167 │ 
168 ▶     const update = tree.beginUpdate(relative(basePath, file.fileName));
169 │ 
170 │     changes.forEach((change) => {
171 ▶       if (change.removeLength != null) {
172 ▶         update.remove(change.start, change.removeLength);
173 │       }
174 ▶       update.insertRight(change.start, change.text);
175 │     });
176 │ 
177 ▶     tree.commitUpdate(update);
178 │   }
179 │ 
180 │   if (filesToRemove) {
181 │     for (const file of filesToRemove) {
182 ▶       tree.delete(relative(basePath, file.fileName));
183 │     }
184 │   }
```

164 行目、消すファイルの変更は当てません。168 行目でファイルごとに `beginUpdate`、171〜174 行目で `removeLength` があれば消してから `insertRight` で入れます。`UpdateRecorder` の位置は元の文字列の位置なので、変更の順に位置をずらす計算はここには要りません。182 行目でファイルを消します。

📄 `angular/packages/core/schematics/ng-generate/standalone-migration/index.ts` L186–202 （▶ の行: 186–187, 189, 191, 196–198, 202）

```ts
186 ▶   // Run the module pruning after the standalone bootstrap to automatically remove the root module.
187 ▶   // Note that we can't run the module pruning internally without propagating the changes to disk,
188 │   // because there may be conflicting AST node changes.
189 ▶   if (schematicOptions.mode === MigrationMode.standaloneBootstrap) {
190 │     return (
191 ▶       standaloneMigration(
192 │         tree,
193 │         tsconfigPath,
194 │         basePath,
195 │         pathToMigrate,
196 ▶         {...schematicOptions, mode: MigrationMode.pruneModules},
197 ▶         program,
198 ▶       ) + sourceFiles.length
199 │     );
200 │   }
201 │ 
202 ▶   return sourceFiles.length;
```

189 行目、standalone-bootstrap のときだけ、同じ tsconfig で `standaloneMigration` を `mode: prune-ng-modules` にしてもう 1 回呼びます。186〜188 行目のコメントのとおり、bootstrap の段は `AppModule` のメタデータを TODO のコメントで囲むだけで（[第 4 回](04-migx-standalone-bootstrap.md)）、それを消すのは prune の段です。同じプログラムの中で続けると、同じ AST のノードへの変更がぶつかるので、いったん Tree に書いてから、197 行目で今のプログラムを `oldProgram` に渡して作り直します。デモの「standalone-bootstrap を最初に」の回で、`app.module.ts` が 1 回の実行で消えているのはこの再帰です。

## 4. 共通の道具（1）：参照を探し、ノードとクラスに戻す

### 参照を探す ReferenceResolver

📄 `angular/packages/core/schematics/ng-generate/standalone-migration/util.ts` L19–56 （▶ の行: 20, 23, 26, 29, 32, 35, 41）

```ts
19 │ /** Map used to look up nodes based on their positions in a source file. */
20 ▶ export type NodeLookup = Map<number, ts.Node[]>;
21 │ 
22 │ /** Utility to type a class declaration with a name. */
23 ▶ export type NamedClassDeclaration = ts.ClassDeclaration & {name: ts.Identifier};
24 │ 
25 │ /** Text span of an AST node. */
26 ▶ export type ReferenceSpan = [start: number, end: number];
27 │ 
28 │ /** Mapping between a file name and spans for node references inside of it. */
29 ▶ export type ReferencesByFile = Map<string, ReferenceSpan[]>;
30 │ 
31 │ /** Utility class used to track a one-to-many relationship where all the items are unique. */
32 ▶ export class UniqueItemTracker<K, V> {
33 │   private _nodes = new Map<K, Set<V>>();
34 │ 
35 ▶   track(key: K, item: V) {
36 │     const set = this._nodes.get(key);
37 │ 
38 │     if (set) {
39 │       set.add(item);
40 │     } else {
41 ▶       this._nodes.set(key, new Set([item]));
42 │     }
43 │   }
44 │ 
45 │   get(key: K): Set<V> | undefined {
46 │     return this._nodes.get(key);
47 │   }
48 │ 
49 │   getEntries(): IterableIterator<[K, Set<V>]> {
50 │     return this._nodes.entries();
51 │   }
52 │ 
53 │   isEmpty(): boolean {
54 │     return this._nodes.size === 0;
55 │   }
56 │ }
```

20〜29 行目は型の名前です。`NodeLookup` は「開始位置 → その位置で始まるノードの配列」、`ReferenceSpan` は `[start, end]`、`ReferencesByFile` はファイル名ごとのその配列です。23 行目の `NamedClassDeclaration` は名前のあるクラス（`export default class {}` のような名前の無いクラスを除いた型）です。32〜56 行目の `UniqueItemTracker` は「キー → 重ならない値の集合」で、35〜43 行目の `track` は `Set` に足すだけです。prune の段が「どの配列からどのノードを消すか」を集めるのに使います（[第 3 回](03-migx-prune-modules.md)）。

📄 `angular/packages/core/schematics/ng-generate/standalone-migration/util.ts` L76–109 （▶ の行: 78, 86–88, 96, 103）

```ts
 76 │   /** Finds all references to a node within the entire project. */
 77 │   findReferencesInProject(node: ts.Node): ReferencesByFile {
 78 ▶     const languageService = this._getLanguageService();
 79 │     const fileName = node.getSourceFile().fileName;
 80 │     const start = node.getStart();
 81 │     let referencedSymbols: ts.ReferencedSymbol[];
 82 │ 
 83 │     // The language service can throw if it fails to read a file.
 84 │     // Silently continue since we're making the lookup on a best effort basis.
 85 │     try {
 86 ▶       referencedSymbols = languageService.findReferences(fileName, start) || [];
 87 ▶     } catch (e: any) {
 88 ▶       console.error('Failed reference lookup for node ' + node.getText(), e.message);
 89 │       referencedSymbols = [];
 90 │     }
 91 │ 
 92 │     const results: ReferencesByFile = new Map();
 93 │ 
 94 │     for (const symbol of referencedSymbols) {
 95 │       for (const ref of symbol.references) {
 96 ▶         if (!ref.isDefinition || symbol.definition.kind === ts.ScriptElementKind.alias) {
 97 │           if (!results.has(ref.fileName)) {
 98 │             results.set(ref.fileName, []);
 99 │           }
100 │ 
101 │           results
102 │             .get(ref.fileName)!
103 ▶             .push([ref.textSpan.start, ref.textSpan.start + ref.textSpan.length]);
104 │         }
105 │       }
106 │     }
107 │ 
108 │     return results;
109 │   }
```

`findReferencesInProject` は、TypeScript の言語サービス（エディタの「すべての参照を検索」と同じ機能）の `findReferences` を呼びます。87〜90 行目、言語サービスが例外を投げたら `console.error` に 1 行出して空の結果で続けます（521ccfbe6ce、2023-02-09「avoid interrupting the migration if language service lookup fails」）。96 行目で宣言そのもの（`isDefinition`）は外しますが、宣言の種類が `alias`（`import { X }` の `X`）なら残します。import 文の中の名前も「消す場所」として要るからです。

📄 `angular/packages/core/schematics/ng-generate/standalone-migration/util.ts` L112–151 （▶ の行: 113, 116–117, 126–127, 137, 142, 151）

```ts
112 │   findSameFileReferences(node: ts.Node, fileName: string): ReferenceSpan[] {
113 ▶     // Even though we're only passing in a single file into `getDocumentHighlights`, the language
114 │     // service ends up traversing the entire project. Prevent it from reading any files aside from
115 │     // the one we're interested in by intercepting it at the compiler host level.
116 ▶     // This is an order of magnitude faster on a large project.
117 ▶     this._tempOnlyFile = fileName;
118 │ 
119 │     const nodeStart = node.getStart();
120 │     const results: ReferenceSpan[] = [];
121 │     let highlights: ts.DocumentHighlights[] | undefined;
122 │ 
123 │     // The language service can throw if it fails to read a file.
124 │     // Silently continue since we're making the lookup on a best effort basis.
125 │     try {
126 ▶       highlights = this._getLanguageService().getDocumentHighlights(fileName, nodeStart, [
127 ▶         fileName,
128 │       ]);
129 │     } catch (e: any) {
130 │       console.error('Failed reference lookup for node ' + node.getText(), e.message);
131 │     }
132 │ 
133 │     if (highlights) {
134 │       for (const file of highlights) {
135 │         // We are pretty much guaranteed to only have one match from the current file since it is
136 │         // the only one being passed in `getDocumentHighlight`, but we check here just in case.
137 ▶         if (file.fileName === fileName) {
138 │           for (const {
139 │             textSpan: {start, length},
140 │             kind,
141 │           } of file.highlightSpans) {
142 ▶             if (kind !== ts.HighlightSpanKind.none) {
143 │               results.push([start, start + length]);
144 │             }
145 │           }
146 │         }
147 │       }
148 │     }
149 │ 
150 │     // Restore full project access to the language service.
151 ▶     this._tempOnlyFile = null;
```

📄 `angular/packages/core/schematics/ng-generate/standalone-migration/util.ts` L155–164 （▶ の行: 157–159, 161, 163）

```ts
155 │   /** Used by the language service  */
156 │   private _readFile(path: string) {
157 ▶     if (
158 ▶       (this._tempOnlyFile !== null && path !== this._tempOnlyFile) ||
159 ▶       this._excludedFiles?.test(path)
160 │     ) {
161 ▶       return '';
162 │     }
163 ▶     return this._host.readFile(path);
164 │   }
```

同じファイルの中だけで参照を探す `findSameFileReferences` は `getDocumentHighlights`（エディタで識別子を選んだときに同じ名前が光る機能）を使います。113〜116 行目のコメントのとおり、ファイルを 1 つだけ渡しても言語サービスはプロジェクト全体を読みに行くので、117 行目で `_tempOnlyFile` を立て、158 行目の `_readFile` がそれ以外のファイルを空文字として返すようにします（26cb7ab2e6a、「speed up language service lookups」）。151 行目で元に戻します。standalone-bootstrap の段が、providers の中の識別子が同じファイルのどの宣言を指すかを調べるのに使います（[第 4 回](04-migx-standalone-bootstrap.md)）。

📄 `angular/packages/core/schematics/ng-generate/standalone-migration/util.ts` L166–202 （▶ の行: 168, 171, 175, 180, 185, 187, 196）

```ts
166 │   /** Gets a language service that can be used to perform lookups. */
167 │   private _getLanguageService(): ts.LanguageService {
168 ▶     if (!this._languageService) {
169 │       const rootFileNames = this._rootFileNames.slice();
170 │ 
171 ▶       this._program
172 │         .getTsProgram()
173 │         .getSourceFiles()
174 │         .forEach(({fileName}) => {
175 ▶           if (!this._excludedFiles?.test(fileName) && !rootFileNames.includes(fileName)) {
176 │             rootFileNames.push(fileName);
177 │           }
178 │         });
179 │ 
180 ▶       this._languageService = ts.createLanguageService(
181 │         {
182 │           getCompilationSettings: () => this._program.getTsProgram().getCompilerOptions(),
183 │           getScriptFileNames: () => rootFileNames,
184 │           // The files won't change so we can return the same version.
185 ▶           getScriptVersion: () => '0',
186 │           getScriptSnapshot: (path: string) => {
187 ▶             const content = this._readFile(path);
188 │             return content ? ts.ScriptSnapshot.fromString(content) : undefined;
189 │           },
190 │           getCurrentDirectory: () => this._basePath,
191 │           getDefaultLibFileName: (options) => ts.getDefaultLibFilePath(options),
192 │           readFile: (path) => this._readFile(path),
193 │           fileExists: (path: string) => this._host.fileExists(path),
194 │         },
195 │         ts.createDocumentRegistry(),
196 ▶         ts.LanguageServiceMode.PartialSemantic,
197 │       );
198 │     }
199 │ 
200 │     return this._languageService;
201 │   }
202 │ }
```

言語サービスは最初に使うときに 1 回だけ作ります（168 行目）。171〜178 行目で、`NgtscProgram` の中の TypeScript のプログラムが持つファイルを、除外のパターンに当たらないものだけ `rootFileNames` に足します。185 行目、ファイルは変わらない前提なので版はいつも `'0'`。196 行目の `PartialSemantic` は、全体の型チェックをせずに名前の解決だけをするモードです。この言語サービスが見るのは Angular のコンパイラではなく TypeScript だけなので、テンプレートの中の参照（`<app-hello>` など）は数えません。

### 位置からノードへ、識別子からクラスへ

📄 `angular/packages/core/schematics/ng-generate/standalone-migration/util.ts` L204–243 （▶ の行: 208–209, 214, 217, 234–235, 238）

```ts
204 │ /** Creates a NodeLookup object from a source file. */
205 │ export function getNodeLookup(sourceFile: ts.SourceFile): NodeLookup {
206 │   const lookup: NodeLookup = new Map();
207 │ 
208 ▶   sourceFile.forEachChild(function walk(node) {
209 ▶     const nodesAtStart = lookup.get(node.getStart());
210 │ 
211 │     if (nodesAtStart) {
212 │       nodesAtStart.push(node);
213 │     } else {
214 ▶       lookup.set(node.getStart(), [node]);
215 │     }
216 │ 
217 ▶     node.forEachChild(walk);
218 │   });
219 │ 
220 │   return lookup;
221 │ }
222 │ 
223 │ /**
224 │  * Converts node offsets to the nodes they correspond to.
225 │  * @param lookup Data structure used to look up nodes at particular positions.
226 │  * @param offsets Offsets of the nodes.
227 │  * @param results Set in which to store the results.
228 │  */
229 │ export function offsetsToNodes(
230 │   lookup: NodeLookup,
231 │   offsets: ReferenceSpan[],
232 │   results: Set<ts.Node>,
233 │ ): Set<ts.Node> {
234 ▶   for (const [start, end] of offsets) {
235 ▶     const match = lookup.get(start)?.find((node) => node.getEnd() === end);
236 │ 
237 │     if (match) {
238 ▶       results.add(match);
239 │     }
240 │   }
241 │ 
242 │   return results;
243 │ }
```

言語サービスが返すのは位置（`[start, end]`）だけなので、AST のノードに戻す必要があります。`getNodeLookup` は 208〜218 行目でファイルの全ノードを歩き、`getStart()` をキーに配列へ入れます。同じ位置で始まるノード（`Foo` の識別子と、それを含む式文など）は何個もあるので配列です。`offsetsToNodes` の 235 行目は、開始位置で引いたうえで、終わりの位置も一致するノードを 1 つ選びます。これで「その識別子そのもの」に戻ります。

📄 `angular/packages/core/schematics/ng-generate/standalone-migration/util.ts` L245–267 （▶ の行: 255–258, 264–265）

```ts
245 │ /**
246 │  * Finds the class declaration that is being referred to by a node.
247 │  * @param reference Node referring to a class declaration.
248 │  * @param typeChecker
249 │  */
250 │ export function findClassDeclaration(
251 │   reference: ts.Node,
252 │   typeChecker: ts.TypeChecker,
253 │ ): ts.ClassDeclaration | null {
254 │   return (
255 ▶     typeChecker
256 ▶       .getTypeAtLocation(reference)
257 ▶       .getSymbol()
258 ▶       ?.declarations?.find(ts.isClassDeclaration) || null
259 │   );
260 │ }
261 │ 
262 │ /** Finds a property with a specific name in an object literal expression. */
263 │ export function findLiteralProperty(literal: ts.ObjectLiteralExpression, name: string) {
264 ▶   return literal.properties.find(
265 ▶     (prop) => prop.name && ts.isIdentifier(prop.name) && prop.name.text === name,
266 │   );
267 │ }
```

`findClassDeclaration` は名前ではなく型から探します。256 行目の `getTypeAtLocation` で識別子の型を取り、そのシンボルの宣言からクラス宣言を拾います（258 行目）。`import { HelloComponent as Hello }` のような別名や再 export を通っても、元のクラスにたどり着きます。`findLiteralProperty`（263〜267 行目）は `{ declarations: … }` の中から名前が識別子のプロパティを探すだけで、`'declarations': …` のような文字列の名前は見ません。

📄 `angular/packages/core/schematics/ng-generate/standalone-migration/util.ts` L269–289 （▶ の行: 271, 274–275, 279, 285–286）

```ts
269 │ /** Gets a relative path between two files that can be used inside a TypeScript import. */
270 │ export function getRelativeImportPath(fromFile: string, toFile: string): string {
271 ▶   let path = relative(dirname(fromFile), toFile).replace(/\.ts$/, '');
272 │ 
273 │   // `relative` returns paths inside the same directory without `./`
274 ▶   if (!path.startsWith('.')) {
275 ▶     path = './' + path;
276 │   }
277 │ 
278 │   // Using the Node utilities can yield paths with forward slashes on Windows.
279 ▶   return normalizePath(path);
280 │ }
281 │ 
282 │ /** Function used to remap the generated `imports` for a component to known shorter aliases. */
283 │ export function knownInternalAliasRemapper(imports: PotentialImport[]) {
284 │   return imports.map((current) =>
285 ▶     current.moduleSpecifier === '@angular/common' && current.symbolName === 'NgForOf'
286 ▶       ? {...current, symbolName: 'NgFor'}
287 │       : current,
288 │   );
289 │ }
```

`getRelativeImportPath` は import 文に書く相対パスを作ります。271 行目で `.ts` を落とし、274〜276 行目で同じディレクトリなら `./` を付けます。`knownInternalAliasRemapper` は `index.ts` から 3 つのモードすべてに渡される関数で、285 行目、`@angular/common` の `NgForOf` を `NgFor` に言い換えます。40c976c9097（2023-02-10、#49006）で入りました。外では NgFor への言い換えだけですが、Google の中でモジュールの重複を除くのにも使う、とコミットの説明にあります。

## 5. 共通の道具（2）：Angular のクラスか、テストの呼び出しか

📄 `angular/packages/core/schematics/ng-generate/standalone-migration/util.ts` L303–338 （▶ の行: 316–318, 320–322, 329, 334–336）

```ts
303 │ /**
304 │  * Checks whether a node is referring to a specific class declaration.
305 │  * @param node Node that is being checked.
306 │  * @param className Name of the class that the node might be referring to.
307 │  * @param moduleName Name of the Angular module that should contain the class.
308 │  * @param typeChecker
309 │  */
310 │ export function isClassReferenceInAngularModule(
311 │   node: ts.Node,
312 │   className: string | RegExp,
313 │   moduleName: string,
314 │   typeChecker: ts.TypeChecker,
315 │ ): boolean {
316 ▶   const symbol = typeChecker.getTypeAtLocation(node).getSymbol();
317 ▶   const externalName = `@angular/${moduleName}`;
318 ▶   const internalName = `angular2/rc/packages/${moduleName}`;
319 │ 
320 ▶   return !!symbol?.declarations?.some((decl) => {
321 ▶     const closestClass = closestOrSelf(decl, ts.isClassDeclaration);
322 ▶     const closestClassFileName = closestClass?.getSourceFile().fileName;
323 │ 
324 │     if (
325 │       !closestClass ||
326 │       !closestClassFileName ||
327 │       !closestClass.name ||
328 │       !ts.isIdentifier(closestClass.name) ||
329 ▶       (!closestClassFileName.includes(externalName) && !closestClassFileName.includes(internalName))
330 │     ) {
331 │       return false;
332 │     }
333 │ 
334 ▶     return typeof className === 'string'
335 ▶       ? closestClass.name.text === className
336 ▶       : className.test(closestClass.name.text);
337 │   });
338 │ }
```

`isClassReferenceInAngularModule(node, 'HttpClientModule', 'common/http', …)` は「この識別子は `@angular/common/http` の `HttpClientModule` か」を調べます。316 行目で型からシンボルを取り、宣言ごとに、いちばん近いクラスの**宣言されたファイルのパス**に `@angular/common/http`（317 行目）か、Google の中のパス（318 行目）が含まれるかを 329 行目で見ます。最後に 334〜336 行目でクラスの名前（文字列か正規表現）を比べます。

ここで見ているのは import 文に書いた `'@angular/common/http'` ではなく、`.d.ts` の置き場所です。手元で `npm install` した 22.2.7 では、宣言のファイルは次のとおりでした。

| クラス | 呼ぶ側が渡す `moduleName` | 22.2.7 で宣言のあるファイル | 329 行目 |
| --- | --- | --- | --- |
| `PlatformRef` | `core` | `@angular/core/types/_debug_node-chunk.d.ts` | 含む |
| `RouterModule` | `router` | `@angular/router/types/_router_module-chunk.d.ts` | 含む |
| `HttpClientModule` | `common/http` | `@angular/common/types/_module-chunk.d.ts` | 含まない |
| `BrowserAnimationsModule`・`NoopAnimationsModule` | `platform-browser/animations` | `@angular/platform-browser/types/animations.d.ts` | 含まない |

下の 2 行は、パッケージの型が `types/` の下のまとめたファイルに置かれているので、サブパスの文字列（`common/http`・`platform-browser/animations`）がパスに現れません。その結果、本物のパッケージの上では「`HttpClientModule` を `provideHttpClient()` に」「`BrowserAnimationsModule` を `provideAnimations()` に」の置き換えが起きず、テストの `imports` から animations のモジュールを外す処理（[第 2 回](02-migx-to-standalone.md)）も効きません。記録で確かめた結果は[第 4 回](04-migx-standalone-bootstrap.md)に並べます。spec はこの関数を、`node_modules/@angular/common/http/index.d.ts` のような、サブパスの下に置いた偽の `.d.ts` で確かめています（テストと直し方）。

📄 `angular/packages/core/schematics/ng-generate/standalone-migration/util.ts` L343–381 （▶ の行: 345–346, 363, 367, 372–373, 377–378）

```ts
343 │ export function getTestingImports(sourceFile: ts.SourceFile) {
344 │   return {
345 ▶     testBed: getImportSpecifier(sourceFile, '@angular/core/testing', 'TestBed'),
346 ▶     catalyst: getImportSpecifier(sourceFile, /testing\/catalyst(\/(fake_)?async)?$/, 'setupModule'),
347 │   };
348 │ }
349 │ 
350 │ /**
351 │  * Determines if a node is a call to a testing API.
352 │  * @param typeChecker Type checker to use when resolving references.
353 │  * @param node Node to check.
354 │  * @param testBedImport Import of TestBed within the file.
355 │  * @param catalystImport Import of Catalyst within the file.
356 │  */
357 │ export function isTestCall(
358 │   typeChecker: ts.TypeChecker,
359 │   node: ts.Node,
360 │   testBedImport: ts.ImportSpecifier | null,
361 │   catalystImport: ts.ImportSpecifier | null,
362 │ ): node is ts.CallExpression & {arguments: [ts.ObjectLiteralExpression, ...ts.Expression[]]} {
363 ▶   const isObjectLiteralCall =
364 │     ts.isCallExpression(node) &&
365 │     node.arguments.length > 0 &&
366 │     // `arguments[0]` is the testing module config.
367 ▶     ts.isObjectLiteralExpression(node.arguments[0]);
368 │   const isTestBedCall =
369 │     isObjectLiteralCall &&
370 │     testBedImport &&
371 │     ts.isPropertyAccessExpression(node.expression) &&
372 ▶     node.expression.name.text === 'configureTestingModule' &&
373 ▶     isReferenceToImport(typeChecker, node.expression.expression, testBedImport);
374 │   const isCatalystCall =
375 │     isObjectLiteralCall &&
376 │     catalystImport &&
377 ▶     ts.isIdentifier(node.expression) &&
378 ▶     isReferenceToImport(typeChecker, node.expression, catalystImport);
379 │ 
380 │   return !!(isTestBedCall || isCatalystCall);
381 │ }
```

`getTestingImports` は、ファイルが `@angular/core/testing` から `TestBed` を import しているか（345 行目）と、Google の中のテストの道具（346 行目の catalyst の `setupModule`）を import しているかを返します。`isTestCall` は、1 つ目の引数がオブジェクトリテラルの呼び出しで（363〜367 行目）、`TestBed.configureTestingModule(…)` の `TestBed` が本当にその import を指しているか（372〜373 行目、`isReferenceToImport`）を見ます。こちらは import 文の指定子で比べるので、パッケージの置き場所には左右されません。

## 6. デモ：同じアプリに 3 つのモードを順に

> **🧪 DEMO — 3 つのモードの各段の後のファイル（記録）**
>
> 記録のスクリプト（`rec-modes.mjs`）が、`AppModule`（`App`・`Hello` を宣言、`BrowserModule`・`HttpClientModule`・`SharedModule` を import）と `SharedModule`（ディレクティブ `Highlight` とパイプ `ShoutPipe`）の小さなアプリを作業用の場所に書き、本物の `@angular/core` 22.2.7 の `collection.json` を `SchematicTestRunner` で読んで `standalone-migration` を 3 回走らせました（Node v24.22.1、`node_modules` は npm の 22.2.7 の `@angular/*`）。
>
> 走らせる前のファイルです。タブで各段の後に進みます。
>
> ▶ [このデモはサイトで動かせます](https://angular-deep-dive-cyan.vercel.app/chapter/migx-standalone-modes)

1 段目で書き換わるのは 5 つのファイルです。`App` は `bootstrap` に入っているので触られず（[第 2 回](02-migx-to-standalone.md)）、`Hello` には `NgIf`・`Highlight`・`ShoutPipe` が直接 import されます。2 段目で `SharedModule` は中身が `imports` と `exports` だけになったので、ファイルごと消え、`AppModule` の `imports` と import 文からも外れます（[第 3 回](03-migx-prune-modules.md)）。3 段目で `main.ts` が `bootstrapApplication` になり、3 節の再帰で `app.module.ts` が消えます。`HttpClientModule` は 5 節の表のとおり `provideHttpClient` に置き換わらず、`importProvidersFrom` の中に残っています。`platformBrowser` の import も使われないまま残ります。

「standalone-bootstrap を最初に」の回は、README の順を守らなかった場合です。`Hello` には `SharedModule` そのものが import され（`Highlight` がまだ standalone でないので、宣言している NgModule を import するしかない）、`SharedModule` は `importProvidersFrom` にも入ります。順番を変えても壊れはしませんが、残る NgModule が増えます。

## テストと直し方

spec は `packages/core/schematics/test/standalone_migration_spec.ts` の `describe('standalone migration')`（16 行目）1 つで、it が 114 個と、catalyst の 3 通りを回す 1401 行目の it で、合わせて 117 件です。この章の範囲に当たるのは、200 行目「should throw an error if no files match the passed-in path」、224 行目「… a path outside of the project …」、246 行目「… the passed in path is a file」と、3 つのモードの結果の形を確かめる残りの全部です。偽の `.d.ts` は `beforeEach` の 61〜183 行目で `/node_modules/@angular/…/index.d.ts` に書かれ、192 行目で一時ディレクトリに `process.chdir` してから走らせます。

📄 `走らせたコマンドと結果（../angular、8576f161ae4、2026-12-01）`

```
cd ~/angular-research/angular   # 8576f161ae4
pnpm bazel test //packages/core/schematics/test:test --nocache_test_results --test_output=all \
  "--test_arg=--filter=standalone migration"
# 16 shard: 11 shard で 7 specs, 5 shard で 8 specs（合計 117 specs）, 0 failures
//packages/core/schematics/test:test                                     PASSED in 3.8s
INFO: Elapsed time: 15.747s
```

5 節の `isClassReferenceInAngularModule` を直すなら、ファイルのパスの文字列ではなく、識別子が import された指定子（`@angular/common/http`）か、シンボルの属するモジュールの解決結果で比べる形が考えられます（`util.ts` の 310〜338 行目）。spec は、beforeEach の偽の `.d.ts` を 22.2.7 と同じ置き方（`node_modules/@angular/common/types/_module-chunk.d.ts` に宣言し、`http/index.d.ts` はそこから再 export）にした it を、5248 行目「should convert HttpClientModule references …」の隣に足します。

## 聞かれそうな質問

**Q. path に何も渡さないと、どこが移行されますか？**

`schema.json` の既定は `"./"` なので、42 行目の `pathToMigrate` はワークスペースの根になり、`angular.json` の全 tsconfig のファイルのうち .d.ts と `node_modules` 以外の全部です（109〜116 行目）。

**Q. standalone-bootstrap だけで AppModule まで消えるのはなぜですか？**

`index.ts` の 189〜199 行目で、bootstrap の段の結果を Tree に書いたあと、同じ tsconfig で prune-ng-modules をもう 1 回走らせるからです。bootstrap の段は AppModule を TODO のコメントで囲むだけです。

**Q. 参照を探すのに型チェッカーではなく言語サービスを使うのはなぜですか？**

「このクラスを参照している場所を全ファイルから」を TypeScript が一番手軽に出せるのが言語サービスの `findReferences` だからです（`util.ts` 86 行目）。196 行目で `PartialSemantic` にし、同じファイルだけのときは 117 行目と 158 行目で他のファイルを読ませずに速くしています。

**Q. 移行のあとで HttpClientModule が残っているのはなぜですか？**

置き換えるかを決める `isClassReferenceInAngularModule` が、宣言の `.d.ts` のパスに `@angular/common/http` が含まれるかで判定し（`util.ts` 317・329 行目）、22.2.7 のパッケージでは宣言が `@angular/common/types/_module-chunk.d.ts` にあるからです。`importProvidersFrom(HttpClientModule)` のままでも動きます。

**Q. 移行が言語サービスの失敗で止まることはありますか？**

ありません。87〜90 行目と 129〜131 行目で例外を捕まえ、`console.error` に 1 行出して空の結果で続けます。その参照は書き換えられないまま残ります。

## 読み終えて

- 入口は tsconfig ごとに `NgtscProgram` を作り、型チェックの部品（`_enableTemplateTypeChecker`）を有効にしてモードの関数に渡す。結果は位置つきの変更の配列で、最後に Tree に当てる。
- standalone-bootstrap の後だけ、Tree に書いてからプログラムを作り直して prune を再帰で走らせる。
- 参照は TypeScript の言語サービスで探し、位置を `NodeLookup` でノードに戻す。クラスは名前ではなく型から探す。
- 「Angular のこのクラスか」はファイルのパスの文字列で調べているので、22.2.7 のパッケージの置き方では `common/http` と `platform-browser/animations` のクラスを見分けられない。

---

← 前: [spec と issue を読む：@schematics/angular の作る側を固めているもの](../sgen/12-sgen-tests-issues.md)  
次: [宣言を standalone にする：to-standalone.ts](02-migx-to-standalone.md) →
