[目次](../README.md) › [API ドキュメントの抽出：ngtsc/docs と angular.dev の api-gen を行で読む](README.md) › 第 1 回 / 全 12 回

# getApiDocumentation と DocsExtractor：入口のファイルから DocEntry の配列まで

> NgtscProgram.getApiDocumentation（NgCompiler.getApiDocumentation）から DocsExtractor.extractAll へ渡る道、入口のファイルの export を集める getExportedDeclarations、宣言の種類ごとに抽出を振り分ける extractDeclaration、同じ名前の宣言（関数の多重定義・デコレーターの定数とインターフェース・型と namespace）をまとめる extractDeclarations、ɵ で始まる名前を落とす filters.ts とメンバーの @internal を見る internal.ts、ソースの位置（相対パスと行）の付け方、import された名前の表（import\_extractor.ts）。

angular/angular · 読了 約 13 分 · 発展

---

この章で分かること：angular.dev の API リファレンスの元になる JSON（`DocEntry` の配列）が、コンパイラのどのメソッドから、どの順で作られるかです。入口のファイル（パッケージの index.ts など）から export された名前を集め、同じ名前の宣言を 1 つにまとめ、宣言の種類ごとに抽出の関数へ振り分け、ソースの位置と import の記号の表を足すまでを、1 ステップずつ追います。最後に、本物の @angular/compiler-cli 22.2.7 を Node で動かし、入口の書き方を変えたときに返ってくる Entry を記録で確かめます。

読む対象は packages/compiler-cli/src/ngtsc/docs/src/extractor.ts・filters.ts・internal.ts・import\_extractor.ts と、入口の core/src/compiler.ts の `getApiDocumentation` です。`NgtscProgram` と `NgCompiler` そのものは [ngtsc-program](../ngtsc/02-ngtsc-program.md) と [ngtsc-compiler-ticket](../ngtsc/03-ngtsc-compiler-ticket.md) で読みました。このメソッドを Bazel から呼ぶ側（adev/shared-docs/pipeline/api-gen/extraction/index.mts）は [第 7 回](07-apid-bazel-extract.md)で読みます。

1. **1. getApiDocumentation と DocsExtractor**（この章）
2. [2. DocEntry の型と JSDoc](02-apid-entities-jsdoc.md)
3. [3. クラスのメンバー](03-apid-members.md)
4. [4. クラス・ディレクティブ・パイプ](04-apid-class-directive.md)
5. [5. 関数と initializer API](05-apid-functions.md)
6. [6. 定数・enum・デコレーター](06-apid-constants-decorators.md)
7. [7. Bazel の抽出ルール](07-apid-bazel-extract.md)
8. [8. コード例の差し込み](08-apid-code-examples.md)
9. [9. API のマニフェスト](09-apid-manifest.md)
10. [10. HTML への描画](10-apid-rendering.md)
11. [11. 描画の変換](11-apid-transforms.md)
12. [12. spec と issue](12-apid-tests-issues.md)

## 1. 入口：getApiDocumentation

シリーズの名前では「getApiDocs」と短く呼んでいますが、メソッドの本当の名前は `getApiDocumentation` です。利用者が触る `NgtscProgram` のメソッドは、中の `NgCompiler` に渡すだけです。

📄 `angular/packages/compiler-cli/src/ngtsc/program.ts` L394–407 （▶ の行: 402, 404, 406）

```ts
394 │   /**
395 │    * Gets information for the current program that may be used to generate API
396 │    * reference documentation. This includes Angular-specific information, such
397 │    * as component inputs and outputs.
398 │    *
399 │    * @param entryPoint Path to the entry point for the package for which API
400 │    *     docs should be extracted.
401 │    */
402 ▶   getApiDocumentation(
403 │     entryPoint: string,
404 ▶     privateModules: Set<string>,
405 │   ): {entries: DocEntry[]; symbols: Map<string, string>} {
406 ▶     return this.compiler.getApiDocumentation(entryPoint, privateModules);
407 │   }
```

📄 `angular/packages/compiler-cli/src/ngtsc/core/src/compiler.ts` L944–976 （▶ の行: 952, 958, 960, 962, 965, 969, 974–975）

```ts
944 │   /**
945 │    * Gets information for the current program that may be used to generate API
946 │    * reference documentation. This includes Angular-specific information, such
947 │    * as component inputs and outputs.
948 │    *
949 │    * @param entryPoint Path to the entry point for the package for which API
950 │    *     docs should be extracted.
951 │    *
952 ▶    * @returns A map of symbols with their associated module, eg: ApplicationRef => @angular/core
953 │    */
954 │   getApiDocumentation(
955 │     entryPoint: string,
956 │     privateModules: Set<string>,
957 │   ): {entries: DocEntry[]; symbols: Map<string, string>} {
958 ▶     const compilation = this.ensureAnalyzed();
959 │     const checker = this.inputProgram.getTypeChecker();
960 ▶     const docsExtractor = new DocsExtractor(checker, compilation.metaReader);
961 │ 
962 ▶     const entryPointSourceFile = this.inputProgram.getSourceFiles().find((sourceFile) => {
963 │       // TODO: this will need to be more specific than `.includes`, but the exact path comparison
964 │       //     will be easier to figure out when the pipeline is running end-to-end.
965 ▶       return sourceFile.fileName.includes(entryPoint);
966 │     });
967 │ 
968 │     if (!entryPointSourceFile) {
969 ▶       throw new Error(`Entry point "${entryPoint}" not found in program sources.`);
970 │     }
971 │ 
972 │     // TODO: Technically the current directory is not the root dir.
973 │     // Should probably be derived from the config.
974 ▶     const rootDir = this.inputProgram.getCurrentDirectory();
975 ▶     return docsExtractor.extractAll(entryPointSourceFile, rootDir, privateModules);
976 │   }
```

1. **958 行目：先に解析を済ませる**

   `ensureAnalyzed` は、まだならデコレーターの解析（[TraitCompiler](../ngtsc/07-ngtsc-trait-analyze.md)）を走らせます。抽出が欲しいのは、その結果の `metaReader`（ディレクティブ・パイプ・NgModule のメタデータを読む係）です。「このクラスは @Directive か」「入力の別名は何か」を、デコレーターの字面ではなく解析の結果から読むためです（[第 4 回](04-apid-class-directive.md)）。
2. **960 行目：型検査器とメタデータを渡す**

   `DocsExtractor` が持つのはこの 2 つだけです。型の文字列（`number | undefined` など）は型検査器（`ts.TypeChecker`）から作ります。
3. **962〜966 行目：入口のファイルを「名前に含まれるか」で探す**

   プログラムのファイルを順に見て、ファイル名が `entryPoint` を**含む**最初のものを入口にします。963〜964 行目の TODO のとおり、完全な一致ではありません。デモの「入口の名前の一致」では、`"a.ts"` を渡したのに、先に並んだ data.ts が選ばれました。見つからなければ 969 行目の例外です。
4. **974 行目：rootDir はカレントディレクトリ**

   972〜973 行目の TODO のとおり、設定からではなくホストの `getCurrentDirectory()` を使います。これが 5 節の `source.filePath` の「先頭から削る文字列」になります。

952 行目の `@returns` は「記号の表」とだけ書いていますが、957 行目の戻り値は `entries`（Entry の配列）と `symbols`（記号 → パッケージの表）の 2 つです。docs のディレクトリの入口 index.ts は、型と `DocsExtractor` だけを外に出します。

📄 `angular/packages/compiler-cli/src/ngtsc/docs/index.ts` L1–10 （▶ の行: 9–10）

```ts
 1 │ /**
 2 │  * @license
 3 │  * Copyright Google LLC All Rights Reserved.
 4 │  *
 5 │  * Use of this source code is governed by an MIT-style license that can be
 6 │  * found in the LICENSE file at https://angular.dev/license
 7 │  */
 8 │ 
 9 ▶ export * from './src/entities';
10 ▶ export {DocsExtractor} from './src/extractor';
```

## 2. export を集めて、名前ごとに 1 つの Entry にする

### 入口のファイルの export を集める

📄 `angular/packages/compiler-cli/src/ngtsc/docs/src/extractor.ts` L224–252 （▶ の行: 226, 231, 235, 238–240, 245, 251）

```ts
224 │   /** Gets the list of exported declarations for doc extraction. */
225 │   private getExportedDeclarations(sourceFile: ts.SourceFile): DeclarationWithExportName[] {
226 ▶     const moduleSymbol = this.typeChecker.getSymbolAtLocation(sourceFile);
227 │     if (!moduleSymbol) {
228 │       return [];
229 │     }
230 │ 
231 ▶     const exportedSymbols = this.typeChecker.getExportsOfModule(moduleSymbol);
232 │     const result: DeclarationWithExportName[] = [];
233 │ 
234 │     for (const symbol of exportedSymbols) {
235 ▶       let declarations: ts.Declaration[] | undefined = symbol.getDeclarations();
236 │ 
237 │       // If the symbol is an alias, resolve it to the original declaration.
238 ▶       if (symbol.flags & ts.SymbolFlags.Alias) {
239 ▶         const aliasedSymbol = this.typeChecker.getAliasedSymbol(symbol);
240 ▶         declarations = aliasedSymbol.getDeclarations();
241 │       }
242 │ 
243 │       if (declarations) {
244 │         for (const declaration of declarations) {
245 ▶           result.push([symbol.name, declaration]);
246 │         }
247 │       }
248 │     }
249 │ 
250 │     // Sort declarations by their position in the source file for consistent processing.
251 ▶     return result.sort(([, declarationA], [, declarationB]) => declarationA.pos - declarationB.pos);
252 │   }
```

1. **226・231 行目：モジュールの記号から export の一覧**

   入口のファイルの記号を取り、`getExportsOfModule` で export された記号を全部もらいます。`export *` で先のファイルから来た名前もここに入ります。
2. **238〜241 行目：別名（alias）を元の宣言にたどる**

   `export {VERSION as LIB_VERSION} from './version'` の記号は alias で、`getAliasedSymbol` で version.ts の `VERSION` の宣言まで行きます。
3. **245 行目：1 つの記号の宣言を全部、export の名前と組にする**

   関数の多重定義（同じ名前の宣言が 3 つ）や、同じ名前のインターフェースと定数は、ここで同じ名前の組が複数できます。名前は宣言の名前ではなく `symbol.name`、つまり export の名前（`LIB_VERSION`）です。
4. **251 行目：pos の順に並べ替える**

   `pos` は「その宣言がファイルの先頭から何文字目で始まるか」です。250 行目のコメントは「ソースファイルの中の位置で」と言いますが、宣言は別々のファイルにあり得ます。デモの「export \* と名前を変えた export」では、index.ts の 2 行目の `first` が、counter.ts と version.ts の宣言より後に並びました（counter.ts の `Counter` は pos 0）。この並べ替えは 2025-10-29 の 662f0e5c003（namespace の対応）で今の形になりました。それ以前のコメントは「主にテストとデバッグのため」でした。

### 名前ごとにまとめる

📄 `angular/packages/compiler-cli/src/ngtsc/docs/src/extractor.ts` L56–87 （▶ の行: 70–71, 73, 77, 80, 82, 86–87）

```ts
56 │   /**
57 │    * Gets the set of all documentable entries from a source file, including
58 │    * declarations that are re-exported from this file as an entry-point.
59 │    *
60 │    * @param sourceFile The file from which to extract documentable entries.
61 │    */
62 │   extractAll(
63 │     sourceFile: ts.SourceFile,
64 │     rootDir: string,
65 │     privateModules: Set<string>,
66 │   ): {entries: DocEntry[]; symbols: Map<string, string>} {
67 │     const entries: DocEntry[] = [];
68 │     const symbols = new Map<string, string>();
69 │ 
70 ▶     const exportedDeclarations = this.getExportedDeclarations(sourceFile);
71 ▶     const groupedDeclarations = new Map<string, ts.Declaration[]>();
72 │ 
73 ▶     for (const [exportName, declaration] of exportedDeclarations) {
74 │       if (!groupedDeclarations.has(exportName)) {
75 │         groupedDeclarations.set(exportName, []);
76 │       }
77 ▶       groupedDeclarations.get(exportName)!.push(declaration);
78 │     }
79 │ 
80 ▶     for (const [exportName, declarations] of groupedDeclarations.entries()) {
81 │       // Skip any symbols with an Angular-internal name.
82 ▶       if (isAngularPrivateName(exportName)) {
83 │         continue;
84 │       }
85 │ 
86 ▶       const entry = this.extractDeclarations(declarations);
87 ▶       if (entry && !isIgnoredDocEntry(entry)) {
```

1. **71〜78 行目：export の名前で束ねる**

   `Map` に、名前 → 宣言の配列で入れます。Map は入れた順を保つので、Entry の順は上の pos の順のままです。
2. **82 行目：名前で先に落とす**

   `ɵ` か `_` で始まる export の名前は、抽出の前に飛ばします（4 節）。
3. **86〜87 行目：まとめて 1 つにし、無視するものを落とす**

   `extractDeclarations` が null を返したもの（種類が分からない宣言）と、`@docsPrivate` の付いたものは入りません。

📄 `angular/packages/compiler-cli/src/ngtsc/docs/src/extractor.ts` L138–169 （▶ の行: 144–145, 147, 150, 155–157, 159, 161, 163–164, 168）

```ts
138 │   /**
139 │    * Extracts a documentation entry for a given set of declarations that are all exported under
140 │    * the same name. This is used to combine entries, e.g. for a type and a namespace that are
141 │    * exported under the same name.
142 │    */
143 │   private extractDeclarations(nodes: ts.Declaration[]): DocEntry | null {
144 ▶     const entries = nodes.map((node) => this.extractDeclaration(node));
145 ▶     const decorator = entries.find((e) => e?.entryType === EntryType.Decorator);
146 │     if (decorator) {
147 ▶       return decorator;
148 │     }
149 │ 
150 ▶     const entry = entries[0];
151 │ 
152 │     if (entries.length > 1) {
153 │       // This is where we can merge multiple declarations for the same symbol.
154 │       // For now, we only support merging a type alias and a namespace.
155 ▶       const typeAlias = entries.find(isTypeAliasEntry);
156 ▶       const namespace = entries.find(isNamespaceEntry);
157 ▶       const interfaceEntry = entries.find(isInterfaceEntry);
158 │ 
159 ▶       if (typeAlias && namespace) {
160 │         typeAlias.members.push(...this.getTypeMembersFromNamespace(namespace));
161 ▶         return typeAlias;
162 │       }
163 ▶       if (interfaceEntry && namespace) {
164 ▶         interfaceEntry.members.push(...this.getTypeMembersFromNamespace(namespace));
165 │       }
166 │     }
167 │ 
168 ▶     return entry ?? null;
169 │   }
```

1. **144 行目：宣言ごとに抽出してから選ぶ**

   多重定義の関数なら 3 回 `extractDeclaration` を呼び、3 つの Entry を作ります。
2. **145〜148 行目：デコレーターがあればそれだけ**

   `@Component` のようなデコレーターは「同じ名前の定数とインターフェース」で書かれています。定数がデコレーターと分かれば、その Entry だけを返します（[第 6 回](06-apid-constants-decorators.md)）。
3. **150 行目：基本は最初の 1 つ**

   それ以外は `entries[0]`、つまり pos がいちばん小さい宣言の Entry です。多重定義の関数なら最初の多重定義から作った Entry で、`FunctionExtractor` がその中で全部の多重定義と実装を集めます（[第 5 回](05-apid-functions.md)）。同じ名前のインターフェースと定数は、**先に書いた方だけ**が残ります。デモの「インターフェースが先・定数が後」は interface、「定数が先・インターフェースが後」は constant でした。
4. **155〜165 行目：まとめるのは namespace と組んだときだけ**

   型の別名 + namespace、インターフェース + namespace のときだけ、namespace の中の型をメンバーとして足します（[第 6 回](06-apid-constants-decorators.md)）。154 行目のコメントは「型の別名と namespace だけ」と言いますが、163 行目からインターフェースも足されています。インターフェースのときは 161 行目のような return が無く、168 行目で `entries[0]` を返すので、namespace をインターフェースより先に書くと、返るのは namespace の Entry でインターフェースは落ちます（[第 6 回](06-apid-constants-decorators.md)のデモ「namespace が先・インターフェースが後」）。

## 3. 宣言の種類で振り分ける

📄 `angular/packages/compiler-cli/src/ngtsc/docs/src/extractor.ts` L183–222 （▶ の行: 185–186, 189–190, 193, 197, 199, 203–204, 209, 213, 217, 221）

```ts
183 │   private extractDeclaration(node: ts.Declaration): DocEntry | null {
184 │     // Ignore anonymous classes.
185 ▶     if (isNamedClassDeclaration(node)) {
186 ▶       return extractClass(node, this.metadataReader, this.typeChecker);
187 │     }
188 │ 
189 ▶     if (isInitializerApiFunction(node, this.typeChecker)) {
190 ▶       return extractInitializerApiFunction(node, this.typeChecker);
191 │     }
192 │ 
193 ▶     if (ts.isInterfaceDeclaration(node) && !isIgnoredInterface(node)) {
194 │       return extractInterface(node, this.typeChecker);
195 │     }
196 │ 
197 ▶     if (ts.isFunctionDeclaration(node)) {
198 │       // Name is guaranteed to be set, because it's exported directly.
199 ▶       const functionExtractor = new FunctionExtractor(node.name!.getText(), node, this.typeChecker);
200 │       return functionExtractor.extract();
201 │     }
202 │ 
203 ▶     if (ts.isVariableDeclaration(node) && !isSyntheticAngularConstant(node)) {
204 ▶       return isDecoratorDeclaration(node)
205 │         ? extractorDecorator(node, this.typeChecker)
206 │         : extractConstant(node, this.typeChecker);
207 │     }
208 │ 
209 ▶     if (ts.isTypeAliasDeclaration(node)) {
210 │       return extractTypeAlias(node);
211 │     }
212 │ 
213 ▶     if (ts.isEnumDeclaration(node)) {
214 │       return extractEnum(node, this.typeChecker);
215 │     }
216 │ 
217 ▶     if (ts.isModuleDeclaration(node)) {
218 │       return extractNamespace(node, this.typeChecker);
219 │     }
220 │ 
221 ▶     return null;
222 │   }
```

上から順に判定し、最初に当たったもので抽出します。順番に意味があるので表にします。

| 行 | 判定 | 抽出 | 読む回 |
| --- | --- | --- | --- |
| 185 | 名前のあるクラス | `extractClass`（ディレクティブ・パイプ・NgModule もここ） | [第 4 回](04-apid-class-directive.md) |
| 189 | JSDoc に `@initializerApiFunction` | `extractInitializerApiFunction` | [第 5 回](05-apid-functions.md) |
| 193 | インターフェース（名前が Decorator で終わるもの・デコレーターのオプションを除く） | `extractInterface` | [第 4 回](04-apid-class-directive.md) |
| 197 | 関数の宣言 | `FunctionExtractor` | [第 5 回](05-apid-functions.md) |
| 203 | 変数の宣言（`USED_FOR_NG_TYPE_CHECKING` を除く） | デコレーターなら `extractorDecorator`、それ以外は `extractConstant` | [第 6 回](06-apid-constants-decorators.md) |
| 209・213・217 | 型の別名・enum・namespace | それぞれの抽出 | [第 6 回](06-apid-constants-decorators.md) |

189 行目がインターフェースや関数より前にあるのは、`input` のような「定数だが関数として見せたい」API を、203 行目の定数の判定より先に拾うためです。199 行目の `node.name!` は「直接 export された関数には名前がある」という前提（198 行目）です。`export default function () {}` は名前が無いのでこの前提から外れ、デモの「名前の無い default の関数」では `Cannot read properties of undefined (reading 'getText')` で抽出の全体が止まりました。どれにも当たらなければ 221 行目の null で、2 節の 87 行目で落ちます。

## 4. 落とすもの：ɵ・\_・@docsPrivate、落とさない @internal

📄 `angular/packages/compiler-cli/src/ngtsc/docs/src/filters.ts` L6–13 （▶ の行: 10–12）

```ts
 6 │  * found in the LICENSE file at https://angular.dev/license
 7 │  */
 8 │ 
 9 │ /** Gets whether a symbol's name indicates it is an Angular-private API. */
10 ▶ export function isAngularPrivateName(name: string) {
11 ▶   const firstChar = name[0] ?? '';
12 ▶   return firstChar === 'ɵ' || firstChar === '_';
13 │ }
```

11〜12 行目は名前の 1 文字目だけを見ます。`ɵ` は Angular の「非公開だが export する」印で、`_` も同じ扱いです。export の名前で判定するので、`export {ɵfoo as foo}` と名前を変えれば載ります。

📄 `angular/packages/compiler-cli/src/ngtsc/docs/src/extractor.ts` L265–290 （▶ の行: 268–270, 274–276, 282, 287）

```ts
265 │ /**
266 │  * Whether the doc entry should be ignored.
267 │  *
268 ▶  * Note: We cannot check whether a node is marked as docs private
269 ▶  * before extraction because the extractor may find the attached
270 ▶  * JSDoc tags on different AST nodes. For example, a variable declaration
271 │  * never has JSDoc tags attached, but rather the parent variable statement.
272 │  */
273 │ function isIgnoredDocEntry(entry: DocEntry): boolean {
274 ▶   const isDocsPrivate = entry.jsdocTags.find((e) => e.name === 'docsPrivate');
275 ▶   if (isDocsPrivate !== undefined && isDocsPrivate.comment === '') {
276 ▶     throw new Error(
277 │       `Docs extraction: Entry "${entry.name}" is marked as ` +
278 │         `"@docsPrivate" but without reasoning.`,
279 │     );
280 │   }
281 │ 
282 ▶   return isDocsPrivate !== undefined;
283 │ }
284 │ 
285 │ function getRelativeFilePath(sourceFile: ts.SourceFile, rootDir: string): string {
286 │   const fullPath = sourceFile.fileName;
287 ▶   const relativePath = fullPath.replace(rootDir, '');
288 │ 
289 │   return relativePath;
290 │ }
```

1. **274〜282 行目：@docsPrivate には理由が要る**

   タグがあれば落とします。ただしタグの文が空なら例外で、抽出の全体が止まります（デモの「@docsPrivate に理由が無い」）。2024-03-18 の e53e36bba91 が足しました。コミットの文は「`input` の Entry が全部を持つので、型のためだけにある `InputFunction` をページから外す」です。
2. **268〜271 行目：なぜ抽出のあとで判定するか**

   変数の宣言そのものには JSDoc が付かず、親の変数の文（`VariableStatement`）に付くからです。抽出の関数はどこから JSDoc を読むかを知っているので、出来上がった Entry の `jsdocTags` を見ます。

📄 `angular/packages/compiler-cli/src/ngtsc/docs/src/internal.ts` L13–39 （▶ の行: 16, 18–19, 26, 29, 31, 33）

```ts
13 │ /**
14 │  * Check if the member has a JSDoc @internal or a @internal is a normal comment
15 │  */
16 ▶ export function isInternal(member: ts.HasJSDoc): boolean {
17 │   return (
18 ▶     extractJsDocTags(member).some((tag) => tag.name === 'internal') ||
19 ▶     hasLeadingInternalComment(member)
20 │   );
21 │ }
22 │ 
23 │ /*
24 │  * Check if the member has a comment block with @internal
25 │  */
26 ▶ function hasLeadingInternalComment(member: ts.Node): boolean {
27 │   const memberText = member.getSourceFile().text;
28 │   return (
29 ▶     ts.reduceEachLeadingCommentRange(
30 │       memberText,
31 ▶       member.getFullStart(),
32 │       (pos, end, kind, hasTrailingNewLine, containsInternal) => {
33 ▶         return containsInternal || memberText.slice(pos, end).includes('@internal');
34 │       },
35 │       /* state */ false,
36 │       /* initial */ false,
37 │     ) ?? false
38 │   );
39 │ }
```

`isInternal` は JSDoc の `@internal` タグ（18 行目）か、前のコメントのどれかに `@internal` の文字があること（29〜33 行目、`// @internal` でもよい）を見ます。けれども、docs/src の中で `isInternal` を呼ぶのは properties\_extractor.ts の 315 行目、**クラスとインターフェースのメンバー**だけです（[第 3 回](03-apid-members.md)）。トップレベルの export に `/** @internal */` を付けても抽出は落としません。デモの「ɵ・\_・@internal・@docsPrivate」で `markedInternal` が残ったのがその記録です。Angular の公開 API では、外したい export は `ɵ` を付けるか、公開の入口から export しないかで外しています（[contrib-public-api](../contrib/08-contrib-public-api.md)）。

## 5. ソースの位置と、import の記号の表

📄 `angular/packages/compiler-cli/src/ngtsc/docs/src/extractor.ts` L118–136 （▶ の行: 119–120, 123–126, 129–131）

```ts
118 │         // Set the source code references for the extracted entry.
119 ▶         (entry as DocEntryWithSourceInfo).source = {
120 ▶           filePath: getRelativeFilePath(realSourceFile, rootDir),
121 │ 
122 │           // Start & End are off by 1
123 ▶           startLine:
124 ▶             ts.getLineAndCharacterOfPosition(realSourceFile, declarations[0].getStart()).line + 1,
125 ▶           endLine:
126 ▶             ts.getLineAndCharacterOfPosition(realSourceFile, declarations[0].getEnd()).line + 1,
127 │         };
128 │ 
129 ▶         // The exported name of an API may be different from its declaration name, so
130 ▶         // use the declaration name.
131 ▶         entries.push({...entry, name: exportName});
132 │       }
133 │     }
134 │ 
135 │     return {entries, symbols};
136 │   }
```

1. **120 行目：パスは rootDir を消しただけ**

   `getRelativeFilePath`（ignored の引用の 285〜290 行目）は、フルパスから rootDir の文字列を `replace` で消すだけです。だから先頭に `/` が残ります（デモでは `/index.ts`）。rootDir の外のファイルなら何も消えず、フルパスのままです。描画の側は header-api.tsx の 152〜153 行目で先頭の `/` を消し、`#L<startLine>-L<endLine>` の付いた GitHub のリンクにします（[第 10 回](10-apid-rendering.md)）。
2. **124・126 行目：行は 1 始まり、最初の宣言で数える**

   `getStart()` は前の空白とコメント（JSDoc も）を飛ばした位置なので、startLine は `export` の行です。`declarations[0]` を使うので、多重定義の関数は最初の多重定義の 1 行だけを指します（デモの「関数の多重定義」で `/index.ts:2-2`）。
3. **129〜131 行目：名前は export の名前**

   129〜130 行目のコメントは「宣言の名前を使う」と言いますが、131 行目が入れるのは `exportName` です。2023-10-04 の 7bfe20707fe でこの 3 行が入ったときから、コメントと実装が逆を言っています。デモの `LIB_VERSION` が実装のとおりの記録です。

📄 `angular/packages/compiler-cli/src/ngtsc/docs/src/extractor.ts` L88–117 （▶ の行: 90, 100–102, 106, 108, 115）

```ts
 88 │         // The source file parameter is the package entry: the index.ts
 89 │         // We want the real source file of the declaration.
 90 ▶         const realSourceFile = declarations[0].getSourceFile();
 91 │ 
 92 │         /**
 93 │          * The `sourceFile` from `extractAll` is the main entry-point file of a package.
 94 │          * Usually following a format like `export * from './public_api';`, simply re-exporting.
 95 │          * It is necessary to pick-up every import from the actual source files
 96 │          * where declarations are living, so that we can determine what symbols
 97 │          * are actually referenced in the context of that particular declaration
 98 │          * By doing this, the generation remains independent from other packages
 99 │          */
100 ▶         const importedSymbols = getImportedSymbols(realSourceFile);
101 ▶         importedSymbols.forEach((moduleName, symbolName) => {
102 ▶           if (symbolName.startsWith('ɵ') || privateModules.has(moduleName)) {
103 │             return;
104 │           }
105 │ 
106 ▶           if (symbols.has(symbolName) && symbols.get(symbolName) !== moduleName) {
107 │             // If this ever throws, we need to improve the symbol extraction strategy
108 ▶             throw new Error(
109 │               `Ambiguous symbol \`${symbolName}\` exported by both ${symbols.get(
110 │                 symbolName,
111 │               )} & ${moduleName}`,
112 │             );
113 │           }
114 │ 
115 ▶           symbols.set(symbolName, moduleName);
116 │         });
117 │ 
```

📄 `angular/packages/compiler-cli/src/ngtsc/docs/src/import_extractor.ts` L11–45 （▶ の行: 20–21, 23, 26, 29, 33, 39）

```ts
11 │ /**
12 │  * For a given SourceFile, it extracts all imported symbols from other Angular packages.
13 │  *
14 │  * @returns a map Symbol => Package, eg: ApplicationRef => @angular/core
15 │  */
16 │ export function getImportedSymbols(sourceFile: ts.SourceFile): Map<string, string> {
17 │   const importSpecifiers = new Map<string, string>();
18 │ 
19 │   function visit(node: ts.Node) {
20 ▶     if (ts.isImportDeclaration(node)) {
21 ▶       let moduleSpecifier = node.moduleSpecifier.getText(sourceFile).replace(/['"]/g, '');
22 │ 
23 ▶       if (moduleSpecifier.startsWith('@angular/')) {
24 │         const namedBindings = node.importClause?.namedBindings;
25 │ 
26 ▶         if (namedBindings && ts.isNamedImports(namedBindings)) {
27 │           namedBindings.elements.forEach((importSpecifier) => {
28 │             const importName = importSpecifier.name.text;
29 ▶             const importAlias = importSpecifier.propertyName
30 │               ? importSpecifier.propertyName.text
31 │               : undefined;
32 │ 
33 ▶             importSpecifiers.set(importAlias ?? importName, moduleSpecifier);
34 │           });
35 │         }
36 │       }
37 │     }
38 │ 
39 ▶     ts.forEachChild(node, visit);
40 │   }
41 │ 
42 │   visit(sourceFile);
43 │ 
44 │   return importSpecifiers;
45 │ }
```

1. **import\_extractor.ts 23 行目：@angular/ で始まる import だけ**

   `import {signal as createSignal} from '@angular/core'` なら、29〜33 行目で元の名前 `signal` を鍵にします（変数名は `importAlias` ですが、入るのは `propertyName`、つまり元の名前です）。相対パスの import や `import * as` は入りません。
2. **extractor.ts 102 行目：ɵ と privateModules を外す**

   `privateModules` は 2024-08-30 の 1698bd3ed85 が足した「リンクしてはいけないパッケージ」の集合です（コミットの文の例は core/primitives）。デモの「import の記号の表と privateModules」では `@angular/common` を渡したので `NgIf` が消え、`ɵɵdefineInjectable` も消えました。
3. **106〜113 行目：同じ記号が 2 つのパッケージから来たら例外**

   表は「記号の名前 → パッケージ」の 1 対 1 なので、別のファイルが同じ名前を別のパッケージから import すると止まります（デモの「同じ記号が 2 つのパッケージから」）。108 行目のコメントは「これが投げたら、記号の集め方を良くする必要がある」です。この表は描画のときにコードの中の名前をリンクにするのに使われます（[第 11 回](11-apid-transforms.md)）。

90 行目で、表を作るのは「Entry を作った宣言のファイル」だけです。入口の index.ts そのものは `export *` だけなので、見ても記号がありません（93〜99 行目のコメント）。

## 6. デモ：入口の書き方と、返ってくる Entry

> **🧪 記録：@angular/compiler-cli 22.2.7 の NgtscProgram.getApiDocumentation**
>
> 記録のスクリプトは、場面ごとに入力の .ts を一時フォルダに書き、そのフォルダをカレントディレクトリにした `NgtscProgram` を作って `getApiDocumentation` を呼びました。表の source は `filePath:startLine-endLine` です。22.2.7 の bundle の docs の部分は、この章で引いた 8576f161ae4 の行と同じ振る舞いです（第 3 回で読む 1 か所だけが新しい。その回で書きます）。
>
> 返ってきた順は、宣言の pos（ファイルの先頭からの文字の位置）の小さい順です。別のファイルの宣言も同じ物差しで比べます。
>
> （ボタンで動かすデモです。Markdown では説明だけを載せています。）

- 「ɵ・\_・@internal・@docsPrivate」：残ったのは `markedInternal` と `visible` です。`@internal` はトップレベルでは効きません（4 節）。
- 「関数の多重定義」：Entry は 1 つで、source は最初の多重定義の 2 行目だけです。中身（signatures と implementation）は[第 5 回](05-apid-functions.md)のデモで見ます。
- 「入口の名前の一致」：rootNames の順を data.ts → a.ts にすると、`"a.ts"` を含む data.ts が先に見つかります。本物のパイプラインは実行ルートからの相対パスを渡すので（[第 7 回](07-apid-bazel-extract.md)）、ふつうはぶつかりません。

📄 `記録のスクリプト lib.mjs と rec-ch1.mjs（抜粋）`

```
// lib.mjs（共通部分）
// 記録の共通部分：小さな入力の .ts を一時フォルダに書き、@angular/compiler-cli 22.2.7 の
// NgtscProgram.getApiDocumentation を呼んで、返ってきた DocEntry を返す。
import fs from 'node:fs';
import path from 'node:path';
import ts from 'typescript';
import {NgtscProgram} from '@angular/compiler-cli';

const HERE = path.dirname(new URL(import.meta.url).pathname);
let counter = 0;

export function run(files, {entry = 'index.ts', roots, privateModules = [], options = {}} = {}) {
  const dir = path.join(HERE, 'work', `s${++counter}`);
  fs.rmSync(dir, {recursive: true, force: true});
  fs.mkdirSync(dir, {recursive: true});
  for (const [name, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, name)), {recursive: true});
    fs.writeFileSync(path.join(dir, name), text);
  }
  const compilerOptions = {
    target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    strict: true,
    skipLibCheck: true,
    noEmit: true,
    types: [],
    ...options,
  };
  const host = ts.createCompilerHost(compilerOptions);
  host.getCurrentDirectory = () => dir;
  const rootNames = (roots ?? Object.keys(files)).map((n) => path.join(dir, n));
  const program = new NgtscProgram(rootNames, compilerOptions, host);
  let result, error;
  try {
    result = program.getApiDocumentation(entry, new Set(privateModules));
  } catch (e) {
    error = String(e && e.message ? e.message : e);
  }
  const clean = (v) => JSON.parse(JSON.stringify(v ?? null).split(dir).join('<work>').split(HERE).join('<work>'));
  return {
    entries: result ? clean(result.entries) : null,
    symbols: result ? Object.fromEntries(result.symbols) : null,
    error: error ? error.split(dir).join('<work>') : null,
    dir,
  };
}

export function json(v) {
  return JSON.stringify(v, null, 2);
}

// rec-ch1.mjs（場面を作る部分。各場面の入力はデモに出したとおり）
// 第 1 回の記録：入口のファイルの書き方を変えて getApiDocumentation を呼ぶ。
import fs from 'node:fs';
import {run, json} from './lib.mjs';
import {writeData, filesBlock} from './gen.mjs';

function table(entries) {
  const rows = entries.map((e) => [e.name, e.entryType, `${e.source.filePath}:${e.source.startLine}-${e.source.endLine}`]);
  const w = [0, 1].map((i) => Math.max(...rows.map((r) => r[i].length), i ? 9 : 4));
  return [['name', 'entryType', 'source'], ...rows].map((r) => `${r[0].padEnd(w[0])}  ${r[1].padEnd(w[1])}  ${r[2]}`).join('\n');
}

function scene(group, key, label, files, opts = {}, note) {
  const r = run(files, opts);
  const blocks = filesBlock(files);
  const call = `getApiDocumentation(${JSON.stringify(opts.entry ?? 'index.ts')}, new Set(${JSON.stringify(opts.privateModules ?? [])}))` +
    (opts.roots ? `\n// rootNames の順: ${opts.roots.join(', ')}` : '');
  blocks.push({title: '呼び出し', text: call});
  if (r.error) {
    blocks.push({title: '結果：例外', text: r.error});
  } else {
    blocks.push({title: `結果：entries（${r.entries.length} 件、返ってきた順）`, text: r.entries.length ? table(r.entries) : '（0 件）'});
    blocks.push({title: '結果：symbols', text: json(r.symbols)});
  }
  return {group, key, label, ...(note ? {note} : {}), blocks};
}

```

## テストと直し方

- spec は packages/compiler-cli/test/ngtsc/doc\_extraction/ に 17 ファイルあり、どれも `NgtscTestEnvironment` の `driveDocsExtraction`（test/ngtsc/env.ts:339）で `getApiDocumentation` を呼びます（環境の作りは [ngtsc-test-env](../ngtsc/19-ngtsc-test-env.md)）。
- この章の行を固めるのは、reexport\_docs\_extraction\_spec.ts の `describe('ngtsc re-export docs extraction')`（:21、名前つき・集約・推移・別名の再 export の 4 本、:27・:50・:77・:106）、doc\_extraction\_filtering\_spec.ts の `'should not extract Angular-private symbols'`（:26）と `'should extract the type declaration if the value declaration is private'`（:49）、docs\_private\_spec.ts の 5 本（:28〜:64、理由の無いときの例外は :64）、import\_extractor\_spec.ts の 4 本（:25〜:89）です。
- import\_extractor\_spec.ts の describe の名前は `'ngtsc function docs extraction'`（:19）で、関数の spec の名前を写したままです。
- `driveDocsExtraction` も `driveDocsExtractionForSymbols`（env.ts:346）もいつも `new Set()` を渡すので、extractor.ts 102 行目の `privateModules.has` を通る spec はありません。:89 の `'should not extract symbols from private packages'` が外しているのは `@core/primitives/signals` で、これは import\_extractor.ts 23 行目の「@angular/ で始まらない」で落ちています。
- トップレベルの `@internal` と、名前の並びが別ファイルの pos の順になることを確かめる spec もありません。

📄 `ターミナル（8576f161ae4 の作業木で実行）`

```
git -C ../angular-fix worktree add <作業木> 8576f161ae4
cd <作業木> && pnpm install --frozen-lockfile --offline
pnpm bazel test //packages/compiler-cli/test/ngtsc:ngtsc --nocache_test_results \
  --test_output=all '--test_arg=--filter=ngtsc (.*doc.*extraction|docs: @docsPrivate)'
```

📄 `出力（抜粋）`

```
Ran 116 of 6406 specs
116 specs, 0 failures
//packages/compiler-cli/test/ngtsc:ngtsc                                 PASSED in 3.7s
（doc_extraction の 17 ファイルの it の数の合計が 116。target は test/ngtsc 全体の 1 つなので、
  filter で絞った。2026-12-06 に実行）
```

1. **入口の探し方を厳しくするなら**

   compiler.ts の `getApiDocumentation` の 965 行目です。spec は env.ts に rootNames を 2 つ書ける形がないので、doc\_extraction に「名前の一部が重なる 2 つのファイル」を書いて `driveDocsExtraction('a.ts')` が a.ts を選ぶことを確かめる it を足します。
2. **コメントを直すなら**

   extractor.ts の 129〜130 行目（export の名前を使う）、154 行目（インターフェースも）、250 行目（ファイルをまたいで pos で並べる）と、compiler.ts の 952 行目（戻り値は entries と symbols）。振る舞いは変わらないので spec は要りません。
3. **privateModules を固めるなら**

   env.ts の `driveDocsExtractionForSymbols` に privateModules の引数を足し、import\_extractor\_spec.ts に「@angular/ で始まるが privateModules にあるパッケージの記号が入らない」it を足します。

## 聞かれそうな質問

**Q. API リファレンスに載るかどうかは、何で決まりますか。**

入口のファイルから export されていること（extractor.ts:231）、export の名前が ɵ か \_ で始まらないこと（:82 と filters.ts:11〜12）、種類が分かること（:221 の null でない）、`@docsPrivate` が付いていないこと（:282）の 4 つです。

**Q. トップレベルの export に @internal を付ければ消えますか。**

抽出では消えません。`isInternal` を呼ぶのはメンバーの判定（properties\_extractor.ts:315）だけです。デモの `markedInternal` は残りました。

**Q. 名前を変えて再 export したら、ページの名前はどちらになりますか。**

export の名前です（extractor.ts:131）。source は元の宣言のファイルと行を指します（:90・:120〜126）。129〜130 行目のコメントは逆のことを言っています。

**Q. 同じ名前のインターフェースと定数は、両方載りますか。**

先に書いた方の 1 つだけです（extractor.ts:150 の `entries[0]`、並びは :251 の pos）。デコレーターの定数だけは例外で、どちらが先でもデコレーターが選ばれます（:145〜148）。

**Q. 抽出がまるごと止まるのはどんなときですか。**

入口のファイルが無い（compiler.ts:969）、理由の無い `@docsPrivate`（extractor.ts:276）、同じ記号が 2 つのパッケージから import されている（:108）、名前の無い default の関数（:199）のときです。各抽出の関数の中にも例外があり、後の回で読みます。

## 読み終えて

- `getApiDocumentation` は解析を済ませてから、型検査器とメタデータの読み手を `DocsExtractor` に渡す。
- export の名前で宣言を束ね、基本は pos のいちばん小さい宣言から 1 つの Entry を作る。
- 名前の ɵ・\_ と `@docsPrivate` はトップレベルで落ちるが、`@internal` はメンバーにしか効かない。
- source は rootDir を消したパスと最初の宣言の行、symbols は @angular/ からの import の表。

---

← 前: [spec と issue を読む：命令を固めているもの](../inx/12-inx-tests-issues.md)  
次: [DocEntry の型と JSDoc の読み方](02-apid-entities-jsdoc.md) →
