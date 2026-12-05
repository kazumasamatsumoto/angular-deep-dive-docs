[目次](../README.md) › [API ドキュメントの抽出：ngtsc/docs と angular.dev の api-gen を行で読む](README.md) › 第 10 回 / 全 12 回

# HTML への描画：rendering の入口と Renderable

> rendering/index.mts・processing.mts・rendering.mts・entities.mts・cli-entities.mts・entities/categorization.mts・entities/renderables.mts・entities/traits.mts・symbol-context.mts・defined-routes-context.mts・render\_api\_to\_html.bzl：JSON を読んでパッケージごとに名前・メンバー・ルートの表を置き、Entry の種類ごとに描画用の形（Renderable）に変える道、種類を見分ける関数、各テンプレートへの振り分け、ファイル名の付け方と描画した HTML の書き出し。

angular/angular · 読了 約 13 分 · 発展

---

この章で分かること：抽出の JSON の 1 つの Entry が、angular.dev の API のページの 1 つの HTML のファイルになるまでです。JSON を読んで、パッケージごとに「名前の表」を置き、種類で変換の関数とテンプレートを選び、ファイル名を決めて書くまでの道を、本物の rendering を動かした記録と、作業木で作った本物の core のページで確かめます。

読む対象は adev/shared-docs/pipeline/api-gen/rendering/ の render\_api\_to\_html.bzl・index.mts・processing.mts・rendering.mts・entities.mts・cli-entities.mts・entities/（categorization・renderables・traits）・symbol-context.mts・defined-routes-context.mts です。種類ごとの変換の中身（説明の Markdown、コードの行、メンバーの並び）は[第 11 回](11-apid-transforms.md)で読みます。

1. [1. getApiDocumentation と DocsExtractor](01-apid-extractor.md)
2. [2. DocEntry の型と JSDoc](02-apid-entities-jsdoc.md)
3. [3. クラスのメンバー](03-apid-members.md)
4. [4. クラス・ディレクティブ・パイプ](04-apid-class-directive.md)
5. [5. 関数と initializer API](05-apid-functions.md)
6. [6. 定数・enum・デコレーター](06-apid-constants-decorators.md)
7. [7. Bazel の抽出ルール](07-apid-bazel-extract.md)
8. [8. コード例の差し込み](08-apid-code-examples.md)
9. [9. API のマニフェスト](09-apid-manifest.md)
10. **10. HTML への描画**（この章）
11. [11. 描画の変換](11-apid-transforms.md)
12. [12. spec と issue](12-apid-tests-issues.md)

## 1. ルール：JSON の並びとルートの表を渡す

📄 `angular/adev/shared-docs/pipeline/api-gen/rendering/render_api_to_html.bzl` L1–37 （▶ の行: 8–9, 12, 16–18, 24–25, 33）

```python
 1 │ def _render_api_to_html(ctx):
 2 │     """Implementation of the render_api_to_html rule"""
 3 │ 
 4 │     # Define arguments that will be passed to the underlying nodejs program.
 5 │     args = ctx.actions.args()
 6 │ 
 7 │     # Use a param file because we may have a large number of json inputs
 8 ▶     args.set_param_file_format("multiline")
 9 ▶     args.use_param_file("%s", use_always = True)
10 │ 
11 │     # Pass the list of json data files from which documents will be generated.
12 ▶     args.add_joined(ctx.files.srcs, join_with = ",")
13 │ 
14 │     # Declare the output directory for rendered html documents.
15 │     # If you have e.g. `api_gen(name = "docs")`, this will be "docs_html".
16 ▶     output_dir = ctx.attr.name + "_html"
17 ▶     html_output_directory = ctx.actions.declare_directory(output_dir)
18 ▶     args.add(html_output_directory.path)
19 │     outputs = [html_output_directory]
20 │ 
21 │     # Path to the defined-routes manifest used to validate guide links in JSDoc and markdown.
22 │     # The manifest is a flat JSON array of route paths and `route#anchor` entries derived from
23 │     # the application's navigation tree.
24 ▶     args.add(ctx.file.defined_routes.path)
25 ▶     inputs = ctx.files.srcs + [ctx.file.defined_routes]
26 │ 
27 │     # Define an action that runs the executable.
28 │     ctx.actions.run(
29 │         inputs = depset(inputs),
30 │         executable = ctx.executable._render_api_to_html,
31 │         outputs = outputs,
32 │         arguments = [args],
33 ▶         mnemonic = "RenderApiToHtml",
34 │         env = {
35 │             "BAZEL_BINDIR": ".",
36 │         },
37 │     )
```

1. **8〜12 行目**

   [第 9 回](09-apid-manifest.md)のマニフェストと同じく、引数はいつもファイルに書き、1 行目に JSON をカンマでつなぎます。
2. **16〜18 行目：出力はフォルダ**

   ルールの名前に `_html` を付けたフォルダを 1 つ宣言します。中に何個のファイルができるかは Bazel は知りません。`core_docs` なら core\_docs\_html です。
3. **24〜25 行目：3 行目はルートの表**

   angular.dev の手引きのページのパス（と `パス#見出し`）の JSON です。JSDoc の `/guide/…` へのリンクが本当にあるかを、描画のときに確かめるのに使います（3 節）。

📄 `angular/adev/shared-docs/pipeline/api-gen/rendering/render_api_to_html.bzl` L43–68 （▶ の行: 52, 56–58, 62–63）

```python
43 │ render_api_to_html = rule(
44 │     # Point to the starlark function that will execute for this rule.
45 │     implementation = _render_api_to_html,
46 │     doc = """Rule that consumes extracted Angular docs data (from extract_api_to_json)
47 │             and renders it to html""",
48 │ 
49 │     # The attributes that can be set to this rule.
50 │     attrs = {
51 │         # The source files for this rule. This must include one or more json data files.
52 ▶         "srcs": attr.label_list(allow_empty = False, allow_files = True),
53 │ 
54 │         # Defined-routes manifest produced by //adev/scripts/routes:run_generate_route. Used
55 │         # to validate `/guide/...` URLs in `{@link}` JSDoc tags and markdown links.
56 ▶         "defined_routes": attr.label(
57 ▶             default = Label("//adev/scripts/routes:defined-routes.json"),
58 ▶             allow_single_file = [".json"],
59 │         ),
60 │ 
61 │         # The executable for this rule (private).
62 ▶         "_render_api_to_html": attr.label(
63 ▶             default = Label("//adev/shared-docs/pipeline/api-gen/rendering:render_api_to_html"),
64 │             executable = True,
65 │             cfg = "exec",
66 │         ),
67 │     },
68 │ )
```

- 56〜58 行目：ルートの表の既定は `//adev/scripts/routes:defined-routes.json` です。adev のナビの全項目を TypeScript で import して書き出すので、API のページを 1 つ描くだけでも、このルートの表のビルドが先に走ります。作業木で `//packages/core:core_docs` を作ると、表は 4564 個（そのうち 2991 個が `#見出し` 付き）でした。
- 52 行目：`generate_api_docs` のマクロ（[第 7 回](07-apid-bazel-extract.md)）は、抽出の JSON 1 つだけを srcs に渡します。CLI・CDK・Aria は、置いてある JSON の束を渡します。

## 2. JSON を読む：3 つの形

📄 `angular/adev/shared-docs/pipeline/api-gen/rendering/index.mts` L22–47 （▶ の行: 23, 29, 33, 37–38, 41–42, 46）

```ts
22 │ /** The JSON data file format for extracted API reference info. */
23 ▶ interface EntryCollection {
24 │   repo: string;
25 │   moduleName: string;
26 │   moduleLabel?: string;
27 │   normalizedModuleName: string;
28 │   entries: DocEntry[] | CliCommand[];
29 ▶   symbols: Record<string, string>;
30 │ }
31 │ 
32 │ /** Parse all JSON data source files into an array of collections. */
33 ▶ function parseEntryData(srcs: string[]): EntryCollection[] {
34 │   return srcs.flatMap((jsonDataFilePath): EntryCollection | EntryCollection[] => {
35 │     const fileContent = readFileSync(jsonDataFilePath, {encoding: 'utf8'});
36 │     const fileContentJson = JSON.parse(fileContent) as unknown;
37 ▶     if ((fileContentJson as EntryCollection).entries) {
38 ▶       const symbols = Object.fromEntries(
39 │         // TODO: refactor that, it's dirty and we can probably do better than this.
40 │         // We're removing the leading `@angular/` from module names.
41 ▶         (((fileContentJson as any).symbols ?? []) as [string, string][]).map(
42 ▶           ([symbol, moduleName]) => [symbol, moduleName.slice(9)],
43 │         ),
44 │       );
45 │ 
46 ▶       return {...(fileContentJson as EntryCollection), symbols};
47 │     }
```

1. **37 行目：`entries` があれば EntryCollection**

   抽出の出力（[第 7 回](07-apid-bazel-extract.md)）と、CDK・Aria の JSON はこちらです。
2. **38〜44 行目：名前の表を作り直す**

   抽出は `symbols` を `[名前, パッケージ]` の組の配列で書きます。ここで `Object.fromEntries` にし、42 行目で頭の 9 文字（`@angular/`）を落として `core` のような形にします。同じ名前の組が 2 回あれば後ろが勝ちます。抽出の symbols には公開の名前がいつも 2 回入りますが（[第 7 回](07-apid-bazel-extract.md)）、パッケージが同じなので結果は変わりません。

📄 `angular/adev/shared-docs/pipeline/api-gen/rendering/index.mts` L49–81 （▶ の行: 51, 53–54, 58, 61, 66, 73, 77）

```ts
49 │     // CLI subcommands should generate a separate file for each subcommand.
50 │     // We are artificially creating a collection for each subcommand here.
51 ▶     if ((fileContentJson as CliCommand).subcommands) {
52 │       const command = fileContentJson as CliCommand;
53 ▶       return [
54 ▶         {
55 │           repo: 'angular/cli',
56 │           moduleName: 'unknown',
57 │           normalizedModuleName: 'unknown',
58 ▶           entries: [fileContentJson as DocEntry],
59 │           symbols: {},
60 │         },
61 ▶         ...command.subcommands!.map((subCommand) => {
62 │           return {
63 │             repo: 'angular/cli',
64 │             moduleName: 'unknown',
65 │             normalizedModuleName: 'unknown',
66 ▶             entries: [{...subCommand, parentCommand: command} as any],
67 │             symbols: {},
68 │           };
69 │         }),
70 │       ];
71 │     }
72 │ 
73 ▶     return {
74 │       repo: 'unknown',
75 │       moduleName: 'unknown',
76 │       normalizedModuleName: 'unknown',
77 ▶       entries: [fileContentJson as DocEntry], // TODO: fix the typing cli entries aren't DocEntry
78 │       symbols: {},
79 │     };
80 │   });
81 │ }
```

- 51〜71 行目：`subcommands` を持つ CLI のコマンド（`ng generate` の子は 19 個）は、コマンド 1 つと子のコマンドごとに 1 つずつ、Entry 1 つのコレクションに割ります。66 行目で子に親を持たせます。
- 73〜79 行目：それ以外は 1 つの Entry とみなします。子のない CLI のコマンド（`ng build` など）がここを通ります。

📄 `angular/adev/shared-docs/pipeline/api-gen/rendering/cli-entities.mts` L9–20 （▶ の行: 12–13, 19）

```ts
 9 │ /** The JSON data file format for CLI reference info. */
10 │ export interface CliCommand {
11 │   name: string;
12 ▶   command: string;
13 ▶   parentCommand?: CliCommand;
14 │   shortDescription: string;
15 │   longDescription: string;
16 │   deprecated: boolean;
17 │   aliases: string[];
18 │   options: CliOption[];
19 ▶   subcommands?: CliCommand[];
20 │ }
```

CLI のコマンドは DocEntry と別の型で、12 行目の `command` があるかで見分けます（categorization.mts の `isCliEntry`）。

## 3. パッケージを 1 つずつ回す

📄 `angular/adev/shared-docs/pipeline/api-gen/rendering/index.mts` L127–151 （▶ の行: 129, 134, 136, 146, 149–150）

```ts
127 │ async function main() {
128 │   // Shiki highlighter needs to be setup in an async context
129 ▶   setHighlighterInstance(await initHighlighter());
130 │ 
131 │   const [paramFilePath] = process.argv.slice(2);
132 │   const rawParamLines = readFileSync(paramFilePath, {encoding: 'utf8'}).split('\n');
133 │ 
134 ▶   const [srcs, outputFilenameExecRootRelativePath, definedRoutesPath] = rawParamLines;
135 │ 
136 ▶   setDefinedRoutes(JSON.parse(readFileSync(definedRoutesPath, {encoding: 'utf8'})) as string[]);
137 │ 
138 │   // Docs rendering happens in three phases that occur here:
139 │   // 1) Aggregate all the raw extracted doc info.
140 │   // 2) Transform the raw data to a renderable state.
141 │   // 3) Render to HTML.
142 │ 
143 │   // Parse all the extracted data from the source JSON files.
144 │   // Each file represents one "collection" of docs entries corresponding to
145 │   // a particular JS module name.
146 ▶   const entryCollections: EntryCollection[] = parseEntryData(srcs.split(','));
147 │ 
148 │   for (const collection of entryCollections) {
149 ▶     const extractedEntries = collection.entries.filter(
150 ▶       (entry) => isCliEntry(entry) || !isHiddenEntry(entry),
151 │     );
```

📄 `angular/adev/shared-docs/pipeline/api-gen/rendering/index.mts` L152–175 （▶ の行: 154–155, 159–160, 163, 166, 170, 172）

```ts
152 │ 
153 │     // Setting the symbols are a global context for the rendering templates of this entry
154 ▶     setSymbols(collection.symbols);
155 ▶     setSymbolMembers(buildSymbolMembersIndex(collection.entries));
156 │ 
157 │     const renderableEntries: (DocEntryRenderable | CliCommandRenderable)[] = [];
158 │     for (const entry of extractedEntries) {
159 ▶       setCurrentSymbol(entry.name);
160 ▶       renderableEntries.push(await getRenderable(entry, collection.moduleName, collection.repo));
161 │     }
162 │ 
163 ▶     const htmlOutputs = renderableEntries.map(renderEntry);
164 │ 
165 │     for (let i = 0; i < htmlOutputs.length; i++) {
166 ▶       const filename = getNormalizedFilename(collection.normalizedModuleName, extractedEntries[i]);
167 │       const outputPath = path.join(outputFilenameExecRootRelativePath, filename);
168 │ 
169 │       // in case the output path is nested, ensure the directory exists
170 ▶       mkdirSync(path.parse(outputPath).dir, {recursive: true});
171 │ 
172 ▶       writeFileSync(outputPath, htmlOutputs[i], {encoding: 'utf8'});
173 │     }
174 │   }
175 │ }
```

1. **129 行目**

   コードの色付けの shiki をプロセスに 1 つ作ります（[第 11 回](11-apid-transforms.md)）。
2. **136 行目**

   ルートの表を読み込みます。
3. **149〜150 行目**

   `docs-private` の印の Entry を落とします（判定は 6 節）。
4. **154〜155 行目**

   コレクションの名前の表と「名前 → メンバーの名前」の表を、モジュールの変数に置きます。ここから先の変換は引数ではなくこの変数を見ます。
5. **158〜161 行目**

   Entry ごとに「いま描いている名前」を置いてから、Renderable を作ります（4・5 節）。
6. **163 行目**

   全部の Renderable を作り終えてから、まとめて HTML にします（7 節）。
7. **165〜173 行目**

   ファイル名を決めて（7 節）書きます。CLI の子のコマンドは `親/子.html` なので、170 行目でフォルダを作ります。

📄 `angular/adev/shared-docs/pipeline/api-gen/rendering/index.mts` L98–125 （▶ の行: 105, 108–109, 116–119, 122）

```ts
 98 │ /**
 99 │  * Build an index of `<symbol> -> Set<member name>` from a package's entries. Used to validate
100 │  * `#member` fragments in `{@link /api/<module>/<Symbol>#<member>}` tags at build time.
101 │  *
102 │  * Walks any entry that has a `members` array (classes, interfaces, enums, decorators, namespaces,
103 │  * directives, pipes), without committing to a particular concrete entry shape.
104 │  */
105 ▶ function buildSymbolMembersIndex(entries: (DocEntry | CliCommand)[]): Map<string, Set<string>> {
106 │   const index = new Map<string, Set<string>>();
107 │   for (const entry of entries) {
108 ▶     const members = (entry as {members?: {name: string}[]}).members;
109 ▶     if (!Array.isArray(members) || members.length === 0) {
110 │       continue;
111 │     }
112 │     const name = (entry as {name?: string}).name;
113 │     if (!name) {
114 │       continue;
115 │     }
116 ▶     const set = index.get(name) ?? new Set<string>();
117 ▶     for (const member of members) {
118 ▶       if (member?.name) {
119 ▶         set.add(member.name);
120 │       }
121 │     }
122 ▶     index.set(name, set);
123 │   }
124 │   return index;
125 │ }
```

105〜125 行目は、`members` を持つ Entry ごとにメンバーの名前の集合を作ります。`{@link /api/core/ApplicationRef#tick}` の `#tick` が本当にあるかを確かめるための表です。155 行目で `collection.entries`（150 行目で落とす前）から作るので、`docs-private` の Entry のメンバーも入ります。

📄 `angular/adev/shared-docs/pipeline/api-gen/rendering/symbol-context.mts` L11–32 （▶ の行: 16, 26, 29–31）

```ts
11 │ /**
12 │  * API pages are generated each package at a time.
13 │  * This allows us to use a global context to store the symbols and their corresponding module names.
14 │  */
15 │ 
16 ▶ let symbols: Record<string, string> = {};
17 │ 
18 │ /**
19 │  * Index of known members per symbol for the currently processed package. Populated alongside
20 │  * `symbols` so we can validate `#member` fragments in `{@link /api/<module>/<Symbol>#<member>}`
21 │  * tags at build time.
22 │  *
23 │  * Per-package scope: only symbols belonging to the package currently being rendered are present;
24 │  * cross-package member fragments are not validated here.
25 │  */
26 ▶ let symbolMembers: Map<string, Set<string>> = new Map();
27 │ 
28 │ // This is used to store the currently processed symbol (usually a class or an interface)
29 ▶ let currentSymbol: string | undefined;
30 ▶ export function setCurrentSymbol(symbol: string): void {
31 ▶   currentSymbol = symbol;
32 │ }
```

📄 `angular/adev/shared-docs/pipeline/api-gen/rendering/symbol-context.mts` L49–69 （▶ の行: 50, 55, 63–64, 67–68）

```ts
49 │ export function setSymbols(newSymbols: Record<string, string>): void {
50 ▶   symbols = newSymbols;
51 │ }
52 │ 
53 │ /** Set the index of known members per symbol for the currently processed package. */
54 │ export function setSymbolMembers(newSymbolMembers: Map<string, Set<string>>): void {
55 ▶   symbolMembers = newSymbolMembers;
56 │ }
57 │ 
58 │ /** Get the set of known members for a symbol, or `undefined` if the symbol isn't tracked. */
59 │ export function getSymbolMembers(symbol: string): Set<string> | undefined {
60 │   return symbolMembers.get(symbol);
61 │ }
62 │ 
63 ▶ export function getSymbolUrl(symbol: string): string | undefined {
64 ▶   return sharedGetSymbolUrl(symbol, getSymbolsAsApiEntries());
65 │ }
66 │ 
67 ▶ export function unknownSymbolMessage(link: string, symbol: string): string {
68 ▶   return `WARNING: {@link ${link}} is invalid, ${symbol} or ${currentSymbol}.${symbol} is unknown in this context`;
69 │ }
```

- 16・26・29 行目：3 つの表はモジュールの変数です。描画は 1 つのプロセスで 1 つずつ進むので、これで足ります。
- 63〜64 行目：名前から `/api/core/Signal` のような URL を作るのは shared/linking.mjs の関数で、ガイドの Markdown の描画と共有です。
- 67〜68 行目：リンク先が分からないときの文です。返すのは文字で、投げるかどうかは呼ぶ側（[第 11 回](11-apid-transforms.md)の `parseAtLink`）が決めます。

📄 `angular/adev/shared-docs/pipeline/api-gen/rendering/defined-routes-context.mts` L22–39 （▶ の行: 22, 25, 32–33, 37–38）

```ts
22 ▶ let definedRoutes = new Set<string>();
23 │ 
24 │ export function setDefinedRoutes(routes: string[]): void {
25 ▶   definedRoutes = new Set(routes);
26 │ }
27 │ 
28 │ /**
29 │  * Whether the given route (e.g. `guide/signals` or `guide/signals#what-are-signals`) is one
30 │  * of the known navigation routes.
31 │  */
32 ▶ export function isKnownRoute(route: string): boolean {
33 ▶   return definedRoutes.has(route);
34 │ }
35 │ 
36 │ /** Whether a defined-routes manifest has been loaded for this pipeline invocation. */
37 ▶ export function hasDefinedRoutes(): boolean {
38 ▶   return definedRoutes.size > 0;
39 │ }
```

ルートの表も同じくモジュールの変数です。37〜38 行目：表が空のとき（spec など）は、ガイドへのリンクの確かめを飛ばすための問い合わせです。

## 4. 種類で振り分ける

📄 `angular/adev/shared-docs/pipeline/api-gen/rendering/entities.mts` L9–29 （▶ の行: 9–11, 14, 20, 28）

```ts
 9 ▶ // This file is temporarily copied from work-in-progress on
10 ▶ // angular/angular. This can be deleted once the DocEntry types
11 ▶ // can be imported from there.
12 │ 
13 │ /** Type of top-level documentation entry. */
14 ▶ export enum EntryType {
15 │   Block = 'block',
16 │   Component = 'component',
17 │   Constant = 'constant',
18 │   Decorator = 'decorator',
19 │   Directive = 'directive',
20 ▶   Element = 'element',
21 │   Enum = 'enum',
22 │   Function = 'function',
23 │   Interface = 'interface',
24 │   NgModule = 'ng_module',
25 │   Pipe = 'pipe',
26 │   TypeAlias = 'type_alias',
27 │   UndecoratedClass = 'undecorated_class',
28 ▶   InitializerApiFunction = 'initializer_api_function',
29 │ }
```

- 9〜11 行目：rendering の entities.mts は compiler-cli の entities.ts の写しで、「import できるようになったら消す」と書いてあります。
- 14〜29 行目：写しの `EntryType` には compiler-cli にある `Namespace` がありません。8576f161ae4 の packages と tools/manual\_api\_docs の JSON（37 個）の Entry を種類ごとに数えると、namespace は 0 個でした（いちばん多いのは function の 253 個）。
- 20 行目：`Element` は tools/manual\_api\_docs/elements の手で書いた 3 つだけが使います。

📄 `angular/adev/shared-docs/pipeline/api-gen/rendering/entities/categorization.mts` L46–59 （▶ の行: 47–48, 53–57）

```ts
46 │ /** Gets whether the given entry represents a class */
47 ▶ export function isClassEntry(entry: DocEntryRenderable): entry is ClassEntryRenderable;
48 ▶ export function isClassEntry(entry: DocEntry): entry is ClassEntry;
49 │ export function isClassEntry(entry: DocEntry): entry is ClassEntry {
50 │   // TODO: add something like `statementType` to extraction so we don't have to check so many
51 │   //     entry types here.
52 │   return (
53 ▶     entry.entryType === EntryType.UndecoratedClass ||
54 ▶     entry.entryType === EntryType.Component ||
55 ▶     entry.entryType === EntryType.Pipe ||
56 ▶     entry.entryType === EntryType.NgModule ||
57 ▶     entry.entryType === EntryType.Directive
58 │   );
59 │ }
```

47〜48 行目の 2 つの多重定義で、Entry を渡すと Entry、Renderable を渡すと Renderable の型に絞れます。53〜57 行目：クラスの仲間は 5 つの種類（クラス・コンポーネント・パイプ・NgModule・ディレクティブ）です。

📄 `angular/adev/shared-docs/pipeline/api-gen/rendering/processing.mts` L50–89 （▶ の行: 50–51, 54–55, 66–67, 75–76, 78–79, 83–86）

```ts
50 ▶   if (isCliEntry(entry)) {
51 ▶     return getCliRenderable(entry);
52 │   }
53 │ 
54 ▶   if (isClassEntry(entry)) {
55 ▶     return getClassRenderable(entry, moduleName, repo);
56 │   }
57 │   if (isDecoratorEntry(entry)) {
58 │     return getDecoratorRenderable(entry, moduleName, repo);
59 │   }
60 │   if (isConstantEntry(entry)) {
61 │     return getConstantRenderable(entry, moduleName, repo);
62 │   }
63 │   if (isEnumEntry(entry)) {
64 │     return getEnumRenderable(entry, moduleName, repo);
65 │   }
66 ▶   if (isInterfaceEntry(entry)) {
67 ▶     return getInterfaceRenderable(entry, moduleName, repo);
68 │   }
69 │   if (isFunctionEntry(entry)) {
70 │     return getFunctionRenderable(entry, moduleName, repo);
71 │   }
72 │   if (isTypeAliasEntry(entry)) {
73 │     return getTypeAliasRenderable(entry, moduleName, repo);
74 │   }
75 ▶   if (isInitializerApiFunctionEntry(entry)) {
76 ▶     return getInitializerApiFunctionRenderable(entry, moduleName, repo);
77 │   }
78 ▶   if (isBlockEntry(entry)) {
79 ▶     return getBlockRenderable(entry, moduleName, repo);
80 │   }
81 │ 
82 │   // Fallback to an uncategorized renderable.
83 ▶   return setEntryFlags(
84 ▶     addHtmlAdditionalLinks(
85 ▶       addHtmlDescription(
86 ▶         addHtmlUsageNotes(addHtmlJsDocTagComments(addRepo(addModuleName(entry, moduleName), repo))),
87 │       ),
88 │     ),
89 │   );
```

1. **50〜52 行目**

   CLI のコマンドは CLI の変換へ。
2. **54〜80 行目**

   種類ごとの `get…Renderable` へ。並びの順に試すので、同じ Entry が 2 つに当たることはありません。
3. **83〜89 行目：どれにも当たらないとき**

   モジュール名とリポジトリを足し、タグ・usage notes・説明・追加のリンク・状態の印を順に足します（中身は[第 11 回](11-apid-transforms.md)）。element の Entry はここを通ります。

## 5. Renderable の形

📄 `angular/adev/shared-docs/pipeline/api-gen/rendering/entities/renderables.mts` L30–56 （▶ の行: 31–32, 36–43, 45–48, 52, 54–55）

```ts
30 │ /** JsDoc tag info augmented with transformed content for rendering. */
31 ▶ export interface JsDocTagRenderable extends JsDocTagEntry {
32 ▶   htmlComment: string;
33 │ }
34 │ 
35 │ /** A documentation entry augmented with transformed content for rendering. */
36 ▶ export interface DocEntryRenderable extends DocEntry {
37 ▶   repo: string;
38 ▶   moduleName: string;
39 ▶   htmlDescription: string;
40 ▶   shortHtmlDescription: string;
41 ▶   jsdocTags: JsDocTagRenderable[];
42 ▶   additionalLinks: LinkEntryRenderable[];
43 ▶   htmlUsageNotes: string;
44 │ 
45 ▶   stable: {version: string | undefined} | undefined;
46 ▶   deprecated: {version: string | undefined} | undefined;
47 ▶   developerPreview: {version: string | undefined} | undefined;
48 ▶   experimental: {version: string | undefined} | undefined;
49 │ }
50 │ 
51 │ /** Documentation entity for a constant augmented transformed content for rendering. */
52 ▶ export type ConstantEntryRenderable = ConstantEntry &
53 │   DocEntryRenderable &
54 ▶   HasRenderableToc & {
55 ▶     codeLinesGroups: Map<string, CodeLineRenderable[]>;
56 │   };
```

- 36〜49 行目：Renderable は Entry に「描くための形」を足したものです。37〜38 行目のリポジトリとモジュール名、39〜43 行目の HTML にした説明・タグ・追加のリンク・usage notes、45〜48 行目の 4 つの状態です。
- 45〜48 行目の状態はマニフェスト（[第 9 回](09-apid-manifest.md)）と同じ形で、ページの見出しの「stable since v20.0」のようなラベルはここから作ります（7 節のデモの Tooltip）。
- 52〜56 行目：種類ごとの Renderable は、Entry の型と DocEntryRenderable と目次の形を重ねた型です。

📄 `angular/adev/shared-docs/pipeline/api-gen/rendering/entities/renderables.mts` L98–125 （▶ の行: 98, 101, 104–107, 114, 117, 119）

```ts
 98 ▶ export type FunctionEntryRenderable = FunctionEntry &
 99 │   DocEntryRenderable &
100 │   HasRenderableToc & {
101 ▶     deprecationMessage: string | null;
102 │   };
103 │ 
104 ▶ export type FunctionSignatureMetadataRenderable = FunctionSignatureMetadata &
105 ▶   DocEntryRenderable & {
106 ▶     params: ParameterEntryRenderable[];
107 ▶     htmlReturnDescription?: string;
108 │   };
109 │ 
110 │ /** Documentation entity for a block augmented with transformed content for rendering. */
111 │ export type BlockEntryRenderable = DocEntry & DocEntryRenderable;
112 │ 
113 │ /** Sub-entry for a single class or enum member augmented with transformed content for rendering. */
114 ▶ export interface MemberEntryRenderable extends MemberEntry {
115 │   htmlDescription: string;
116 │   jsdocTags: JsDocTagRenderable[];
117 ▶   deprecationMessage: string | null;
118 │   htmlUsageNotes: string;
119 ▶   displayName?: string;
120 │ 
121 │   stable: {version: string | undefined} | undefined;
122 │   deprecated: {version: string | undefined} | undefined;
123 │   developerPreview: {version: string | undefined} | undefined;
124 │   experimental: {version: string | undefined} | undefined;
125 │ }
```

- 101 行目：関数には、deprecated の文から版を落とした `deprecationMessage` を持たせます。
- 104〜108 行目：多重定義の型 1 つも Renderable にして、型ごとのカードを描きます。
- 119 行目：`displayName` は、メンバーが入れ子のインターフェースや型の別名（namespace の中身）のときに付く `親.名前` の表示用の名前です（member-transforms.mts の `addDisplayName`）。

📄 `angular/adev/shared-docs/pipeline/api-gen/rendering/entities/traits.mts` L92–101 （▶ の行: 95, 98–100）

```ts
 92 │ /** A doc entry that has ToC transformed for rendering. */
 93 │ export interface HasRenderableToc {
 94 │   // Prefer formatted code if defined,
 95 ▶   formattedCode: string | null;
 96 │ 
 97 │   // Else use this more messy but more flexible structure (which supports deprecation info)
 98 ▶   beforeCodeGroups: string;
 99 ▶   codeLinesGroups: Map<string, CodeLineRenderable[]>;
100 ▶   afterCodeGroups: string;
101 │ }
```

ページの頭の「API」のコードは 2 通りです。95 行目の `formattedCode`（整形して色を付けた 1 つの HTML）があればそれを使い、無ければ 98〜100 行目の「行のまとまり」で描きます。行のまとまりは行ごとに deprecated の取り消し線と、メンバーのカードへのリンク（`#名前`）を持てます。デモでは、関数とデコレーターが `formattedCode`、ほかの 7 つ（クラス・enum・定数・インターフェース・型の別名・initializer API）が行のまとまりでした。

## 6. 隠す印と deprecated の判定

📄 `angular/adev/shared-docs/pipeline/api-gen/rendering/entities/categorization.mts` L146–181 （▶ の行: 147–148, 152–153, 157, 160, 164, 167, 169, 174–177）

```ts
146 │ /** Gets whether the given entry is hidden. */
147 ▶ export function isHiddenEntry<T extends HasJsDocTags>(entry: T): boolean {
148 ▶   return getTag(entry, 'docs-private', /* every */ true) ? true : false;
149 │ }
150 │ 
151 │ /** Gets whether the given entry is deprecated. */
152 ▶ export function isDeprecatedEntry<T extends HasJsDocTags>(entry: T): boolean {
153 ▶   return getTag(entry, 'deprecated', /* every */ true) ? true : false;
154 │ }
155 │ 
156 │ export function getDeprecatedEntry<T extends HasJsDocTags>(entry: T) {
157 ▶   const comment = entry.jsdocTags.find((tag) => tag.name === 'deprecated')?.comment;
158 │ 
159 │   // Dropping the eventual version number in front of the comment.
160 ▶   return comment?.match(/(?:\d+(?:\.\d+)?\s*)?(.*)/s)?.[1] ?? null;
161 │ }
162 │ 
163 │ /** Gets whether the given entry has a given JsDoc tag. */
164 ▶ function getTag<T extends HasJsDocTags | FunctionEntry>(entry: T, tag: string, every = false) {
165 │   const hasTagName = (t: JsDocTagEntry) => t.name === tag;
166 │ 
167 ▶   if (every && 'signatures' in entry && entry.signatures.length > 1) {
168 │     // For overloads we need to check all signatures.
169 ▶     return entry.signatures.every((s) => s.jsdocTags.some(hasTagName))
170 │       ? entry.signatures[0].jsdocTags.find(hasTagName)
171 │       : undefined;
172 │   }
173 │ 
174 ▶   const jsdocTags = [
175 ▶     ...entry.jsdocTags,
176 ▶     ...((entry as FunctionEntry).signatures?.flatMap((s) => s.jsdocTags) ?? []),
177 ▶     ...((entry as FunctionEntry).implementation?.jsdocTags ?? []),
178 │   ];
179 │ 
180 │   return jsdocTags.find(hasTagName);
181 │ }
```

- 164〜181 行目の `getTag` は、manifest/generate\_manifest.mts の `getTag`（[第 9 回](09-apid-manifest.md)の 4 節）と 1 文字も違わない写しです。描画とマニフェストで「隠す」「deprecated」の判定がそろうのは、写しがそろっている間だけです。
- 147〜148・152〜153 行目：隠す印と deprecated は、多重定義の関数では全部の型に付いたときだけです。
- 156〜161 行目：`getDeprecatedEntry` は 157 行目で Entry 自身のタグだけを見ます。160 行目の正規表現が落とすのは頭の数字だけで、「since v19」の形はそのまま文に残ります。マニフェストの版の読み取りは「since」「v」を飛ばすので、2 つの読み方はそろっていません。

## 7. HTML にして書く

📄 `angular/adev/shared-docs/pipeline/api-gen/rendering/rendering.mts` L36–70 （▶ の行: 37–38, 43–44, 55–56, 64–65, 68–69）

```ts
36 │ /** Given a doc entry, get the transformed version of the entry for rendering. */
37 ▶ export function renderEntry(renderable: DocEntryRenderable | CliCommandRenderable): string {
38 ▶   setCurrentSymbol(renderable.name);
39 │   if (isCliEntry(renderable)) {
40 │     return render(CliCommandReference(renderable));
41 │   }
42 │ 
43 ▶   if (isClassEntry(renderable) || isInterfaceEntry(renderable)) {
44 ▶     return render(ClassReference(renderable));
45 │   }
46 │   if (isDecoratorEntry(renderable)) {
47 │     return render(DecoratorReference(renderable));
48 │   }
49 │   if (isConstantEntry(renderable)) {
50 │     return render(ConstantReference(renderable));
51 │   }
52 │   if (isEnumEntry(renderable)) {
53 │     return render(EnumReference(renderable));
54 │   }
55 ▶   if (isFunctionEntry(renderable)) {
56 ▶     return render(FunctionReference(renderable));
57 │   }
58 │   if (isTypeAliasEntry(renderable)) {
59 │     return render(TypeAliasReference(renderable));
60 │   }
61 │   if (isInitializerApiFunctionEntry(renderable)) {
62 │     return render(InitializerApiFunction(renderable));
63 │   }
64 ▶   if (isBlockEntry(renderable)) {
65 ▶     return render(BlockReference(renderable));
66 │   }
67 │ 
68 ▶   // Fall back rendering nothing while in development.
69 ▶   return render(DocsReference(renderable));
70 │ }
```

1. **38 行目**

   描く前にも「いま描いている名前」を置き直します。163 行目でまとめて描くので、3 節の 159 行目の値は最後の Entry の名前のままだからです。
2. **43〜44 行目**

   クラスとインターフェースは同じテンプレート（ClassReference）です。
3. **55〜66 行目**

   テンプレートは preact の関数で、`preact-render-to-string` の `render` で文字の HTML にします。ブラウザも DOM も使いません。
4. **68〜69 行目**

   どれにも当たらない種類（element）は、見出しと説明だけの DocsReference です。

📄 `angular/adev/shared-docs/pipeline/api-gen/rendering/index.mts` L83–96 （▶ の行: 85–88, 93–95）

```ts
83 │ /** Gets a normalized filename for a doc entry. */
84 │ function getNormalizedFilename(normalizedModuleName: string, entry: DocEntry | CliCommand): string {
85 ▶   if (isCliEntry(entry)) {
86 ▶     return entry.parentCommand
87 ▶       ? `${entry.parentCommand.name}/${entry.name}.html`
88 ▶       : `${entry.name}.html`;
89 │   }
90 │ 
91 │   entry = entry as DocEntry;
92 │ 
93 ▶   // Append entry type as suffix to prevent writing to file that only differs in casing or query string from already written file.
94 ▶   // This will lead to a race-condition and corrupted files on case-insensitive file systems.
95 ▶   return `${normalizedModuleName}_${entry.name}_${entry.entryType.toLowerCase()}.html`;
96 │ }
```

- 95 行目：ファイル名は `パッケージ_名前_種類.html` です。93〜94 行目のコメントのとおり、`inject`（function）と `Inject`（decorator）が、大文字と小文字を区別しないディスクでぶつからないように種類を付けます。アプリの側も同じ形で読みます（[第 9 回](09-apid-manifest.md)の 6 節）。
- 作業木で作った `core_docs_html` には 268 個のファイルがあり、core\_docs\_api.json の Entry の数（268）と同じでした（core には `docs-private` の Entry がありません）。

## 8. デモ：本物の rendering に種類ごとの Entry を通す

> **🧪 記録：rendering の getRenderable と renderEntry（8576f161ae4）**
>
> 記録のスクリプトは、下の demo-ui.ts を本物の抽出（extraction/index.mts と compiler-cli 22.2.7）で JSON にし、その JSON を index.mts の 38〜44 行目と 148〜163 行目と同じ順の呼び出しで、本物の getRenderable と renderEntry に通しました（esbuild で束ねて Node で実行）。「本物」は作業木の core\_docs\_html です。
>
> processing.mts：isClassEntry（53〜57 行目）→ getClassRenderable（class-transforms.mts）。rendering.mts：ClassReference（class-reference.tsx）。HTML は 11874 文字。
>
> （ボタンで動かすデモです。Markdown では説明だけを載せています。）

- 「Tooltip（directive）」：Renderable で書き換わったのは `members`（メンバーごとに説明の HTML などが付く）と `jsdocTags`（`htmlComment` が付く）で、あとは足したプロパティです。`@publicApi 20.0` が見出しの「stable since v20.0」になります。HTML のメンバーのカードには `placement` が getter と setter の 2 枚、`ngOnInit` と `ngOnDestroy` も並びます（まとめと除外はコードの行だけ。[第 11 回](11-apid-transforms.md)の 6 節）。
- 「formatLabel（function）」：型の 1 つが `@developerPreview 20.1`、もう 1 つが `@deprecated 18.0` です。Entry は developerPreview になり、deprecated にはならず、2 つ目の型の行だけが deprecated の行になります。
- 「tip（initializer\_api\_function）」：行のまとまりに `tip.required` の行が並びます。

📄 `demo-ui.ts（記録の入力。packages/demo-ui/src に置いて抽出した）`

````
import {Directive, Input, OnDestroy, OnInit, input, output} from '@angular/core';

function makeDecorator(name: string): any {
  return null;
}

/**
 * ツールチップを出すディレクティブ。
 *
 * 位置は {@link Placement} で決める。中身は {@link Tooltip#text} です。
 *
 * @usageNotes
 * ### 使い方
 *
 * ```html
 * <button demoTooltip text="保存">保存</button>
 * ```
 *
 * @see {@link formatLabel}
 * @see [ツールチップの手引き](/guide/tooltip "手引き")
 * @publicApi 20.0
 */
@Directive({selector: '[demoTooltip]', exportAs: 'demoTooltip'})
export class Tooltip implements OnInit, OnDestroy {
  /** 表示する文字 */
  readonly text = input.required<string>();
  /** 出るまでの時間（ミリ秒） */
  @Input('tooltipDelay') delay = 0;
  /** 閉じたとき */
  readonly closed = output<void>();
  /** 見えているか */
  get visible(): boolean {
    return false;
  }
  /** 位置 */
  get placement(): Placement {
    return Placement.Top;
  }
  set placement(value: Placement) {}
  /**
   * 出す。
   * @deprecated 19.0 Use `open()` instead.
   */
  show(): void {}
  /** 開く */
  open(): void {}
  ngOnInit(): void {}
  ngOnDestroy(): void {}
}

/** 出す位置。 */
export enum Placement {
  /** 上 */
  Top = 'top',
  /** 下 */
  Bottom = 'bottom',
}

/**
 * ラベルを整える。
 * @param text もとの文字
 * @returns 整えた文字
 * @developerPreview 20.1
 */
export function formatLabel(text: string): string;
/**
 * 数を整える。
 * @param value もとの数
 * @deprecated 18.0
 */
export function formatLabel(value: number): string;
export function formatLabel(value: string | number): string {
  return String(value);
}

/** 既定の待ち時間。 */
export const DEFAULT_DELAY = 300;

/** ツールチップの設定。 */
export interface TooltipOptions {
  /** 待ち時間 */
  delay?: number;
  /** 出したとき */
  onShow?(): void;
}

/** 位置の名前。 */
export type PlacementName = `${Placement}`;

/** Tooltip の設定（デコレーターの引数）。 */
export interface DemoTip {
  /** 名前 */
  name?: string;
}

/** デコレーターの型。 */
export interface DemoTipDecorator {
  /**
   * クラスに印を付けるデコレーター。
   *
   * @usageNotes
   * `DemoTip({name: 'a'})` をクラスの上に付ける。
   * @publicApi
   */
  (obj?: DemoTip): any;
  new (obj?: DemoTip): DemoTip;
}

/** DemoTip のデコレーター。 */
export const DemoTip: DemoTipDecorator = makeDecorator('DemoTip');

/** tip() の関数の型。 */
export interface TipFunction {
  /** 任意の tip */
  <T>(initialValue?: T): T;
  /** 必須の tip */
  required: {
    <T>(): T;
  };
}

/**
 * initializer API の例。
 *
 * @initializerApiFunction
 * @experimental 21.0
 */
export const tip: TipFunction = null!;

````

📄 `記録のスクリプト（driver.mts）`

```
// 本物の rendering（processing.mts・rendering.mts・transforms）に EntryCollection を通す。
// index.mts の main は引数ファイルと書き出しが要るので、同じ順の呼び出しをここで並べる（38〜44・148〜163 行目と同じ）。
import {readFileSync} from 'node:fs';
import {getRenderable} from '~/angular-research/angular/adev/shared-docs/pipeline/api-gen/rendering/processing.mts';
import {renderEntry} from '~/angular-research/angular/adev/shared-docs/pipeline/api-gen/rendering/rendering.mts';
import {setCurrentSymbol, setSymbolMembers, setSymbols} from '~/angular-research/angular/adev/shared-docs/pipeline/api-gen/rendering/symbol-context.mts';
import {setDefinedRoutes} from '~/angular-research/angular/adev/shared-docs/pipeline/api-gen/rendering/defined-routes-context.mts';
import {isCliEntry, isHiddenEntry} from '~/angular-research/angular/adev/shared-docs/pipeline/api-gen/rendering/entities/categorization.mts';
import {initHighlighter} from '~/angular-research/angular/adev/shared-docs/pipeline/shared/shiki.mts';
import {setHighlighterInstance} from '~/angular-research/angular/adev/shared-docs/pipeline/api-gen/rendering/shiki/shiki.mts';
import {
  addHtmlAdditionalLinks, addHtmlDescription, addHtmlJsDocTagComments, addHtmlUsageNotes, setEntryFlags, getHtmlForJsDocText,
} from '~/angular-research/angular/adev/shared-docs/pipeline/api-gen/rendering/transforms/jsdoc-transforms.mts';
import {addRenderableCodeToc} from '~/angular-research/angular/adev/shared-docs/pipeline/api-gen/rendering/transforms/code-transforms.mts';
import {mergeGettersAndSetters, filterLifecycleMethods} from '~/angular-research/angular/adev/shared-docs/pipeline/api-gen/rendering/transforms/member-transforms.mts';

const [, , jsonPath, mode, routes, only] = process.argv;
setHighlighterInstance(await initHighlighter());
setDefinedRoutes(JSON.parse(routes ?? '[]'));
const raw = JSON.parse(readFileSync(jsonPath, 'utf8'));
const symbols = Object.fromEntries((raw.symbols ?? []).map(([s, m]: [string, string]) => [s, m.slice(9)]));
setSymbols(symbols);
const idx = new Map<string, Set<string>>();
for (const e of raw.entries) if (Array.isArray(e.members) && e.members.length) idx.set(e.name, new Set(e.members.map((m: any) => m.name)));
setSymbolMembers(idx);
const plain = (h: string) => h.replace(/<[^>]+>/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&#x3C;/g, '<').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&');
const ser = (v: any): any => v instanceof Map ? Object.fromEntries([...v].map(([k, x]) => [k, ser(x)])) : Array.isArray(v) ? v.map(ser) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, ser(x)])) : v;
const out: any[] = [];
for (const entry of raw.entries) {
  if (only && entry.name !== only) continue;
  if (!isCliEntry(entry) && isHiddenEntry(entry)) { out.push({name: entry.name, hidden: true}); continue; }
  setCurrentSymbol(entry.name);
  try {
    if (mode === 'render') {
      const renderable: any = await getRenderable(entry, raw.moduleName, raw.repo);
      const html = renderEntry(renderable);
      const lines = renderable.codeLinesGroups ? [...renderable.codeLinesGroups].flatMap(([id, ls]: any) => ls.map((l: any) => ({group: id, id: l.id ?? null, deprecated: l.isDeprecated, text: plain(l.contents)}))) : [];
      out.push({name: entry.name, entryType: entry.entryType, keys: Object.keys(renderable), lines, formatted: renderable.formattedCode ? plain(renderable.formattedCode) : null, renderable: ser(renderable), html});
    } else {
      const before = structuredClone(entry);
      const withName = {...entry, moduleName: raw.moduleName};
      const d: any = addHtmlDescription(withName);
      const u: any = addHtmlUsageNotes(entry);
      const t: any = addHtmlJsDocTagComments(withName);
      const l: any = addHtmlAdditionalLinks(withName);
      const f: any = setEntryFlags(withName);
      let membersBefore = null, membersAfter = null;
      if (Array.isArray(entry.members)) {
        membersBefore = structuredClone(entry.members).map((m: any) => ({name: m.name, memberType: m.memberType, memberTags: m.memberTags}));
        membersAfter = filterLifecycleMethods(mergeGettersAndSetters(structuredClone(entry.members))).map((m: any) => ({name: m.name, memberType: m.memberType, memberTags: m.memberTags}));
      }
      const toc: any = await addRenderableCodeToc(structuredClone(withName));
      const lines = [...toc.codeLinesGroups].flatMap(([id, ls]: any) => ls.map((x: any) => ({group: id, id: x.id ?? null, deprecated: x.isDeprecated, text: plain(x.contents)})));
      out.push({
        name: entry.name, entryType: entry.entryType,
        description: before.description, htmlDescription: d.htmlDescription, shortHtmlDescription: d.shortHtmlDescription,
        tags: before.jsdocTags, htmlTags: t.jsdocTags.map((x: any) => ({name: x.name, htmlComment: x.htmlComment})),
        htmlUsageNotes: u.htmlUsageNotes, additionalLinks: l.additionalLinks,
        flags: {deprecated: f.deprecated, deprecationMessage: f.deprecationMessage, developerPreview: f.developerPreview, experimental: f.experimental, stable: f.stable},
        membersBefore, membersAfter, lines, formatted: toc.formattedCode ? plain(toc.formattedCode) : null,
      });
    }
  } catch (e: any) {
    out.push({name: entry.name, error: String(e?.message ?? e)});
  }
}
console.log(JSON.stringify(out));

```

## テストと直し方

- rendering の spec は 5 つのファイルの 41 の it です。この章の範囲は test/renderable.spec.mts の `describe('renderable')` の 3 つ（57・67・84 行目）、cli.spec.mts の 2 つ、marked.spec.mts の 3 つです。残りの 33（jsdoc-transforms 20・code-transforms 13）は[第 11 回](11-apid-transforms.md)で読みます。
- renderable.spec.mts は fake-entries.json（本物の抽出から写した Entry）を 47〜53 行目で全部 Renderable にしてから確かめます。

📄 `angular/adev/shared-docs/pipeline/api-gen/rendering/test/renderable.spec.mts` L45–66 （▶ の行: 45, 47–48, 57–58, 62）

```ts
45 ▶     setSymbols(symbols);
46 │ 
47 ▶     for (const entry of entryJson.entries) {
48 ▶       const renderableJson = (await getRenderable(
49 │         entry,
50 │         '@angular/fakeentry',
51 │         'angular/angular',
52 │       )) as DocEntryRenderable;
53 │       entries.set(entry['name'], renderableJson);
54 │     }
55 │   });
56 │ 
57 ▶   it('should compute the flags correctly', () => {
58 ▶     // linkedSignal has the developerPreview tag on the overloads not on the main entry.
59 │     const linkedSignal = entries.get('linkedSignal');
60 │     expect(linkedSignal).toBeDefined();
61 │     expect(linkedSignal!.deprecated).toBe(undefined);
62 ▶     expect(linkedSignal!.developerPreview).toEqual({version: undefined});
63 │     expect(linkedSignal!.experimental).toBe(undefined);
64 │     expect(linkedSignal!.stable).toBe(undefined);
65 │   });
66 │ 
```

- 45 行目で名前の表は置きますが、メンバーの表（`setSymbolMembers`）とルートの表は置きません。3 節の 2 つの確かめは、この spec では空の表のまま走ります。
- 固めていないもの：種類ごとの振り分け（processing の 54〜89 行目）、ファイル名（95 行目）、隠す印の Entry を落とすこと（149〜150 行目）。

📄 `ターミナル（8576f161ae4 の作業木で実行）`

```
cd <作業木>   # 8576f161ae4、pnpm install 済み
pnpm bazel test //adev/shared-docs/pipeline/api-gen/rendering/test:unit_tests \
  --nocache_test_results --test_output=all
pnpm bazel build //packages/core:core_docs --jobs=2   # 7 節・8 節の「本物」
```

📄 `出力（抜粋。2026-12-06 に実行）`

```
41 specs, 0 failures
//adev/shared-docs/pipeline/api-gen/rendering/test:unit_tests            PASSED in 2.6s
Target //packages/core:core_docs up-to-date:
  dist/bin/packages/core/core_docs_html
INFO: Elapsed time: 191.403s, Critical Path: 38.22s
（core_docs_html のファイルは 268 個、2.9 MB）
```

1. **getTag の写しを 1 つにするなら**

   categorization.mts の 164〜181 行目と generate\_manifest.mts の `getTag` を shared の下の 1 つのファイルに移し、両方から import します。spec は manifest.spec.mts の多重定義の it（229・290 行目）と同じ入力を、renderable.spec.mts でも通す it を足します。
2. **振り分けを固めるなら**

   renderable.spec.mts に「fake-entries.json の種類ごとに 1 つ選び、renderEntry の HTML の `docs-api-item-label` の文字が種類と合う」it を足します。

## 聞かれそうな質問

**Q. API のページの HTML は、アプリのビルドのときに作るのですか。**

いいえ。Bazel のアクション（33 行目の RenderApiToHtml）で、パッケージごとに先に作ります。アプリはできた HTML をルートごとに読むだけです（[第 9 回](09-apid-manifest.md)の 6 節）。

**Q. テンプレートは Angular のコンポーネントですか。**

いいえ。preact の関数で、Node の上で文字にします（7 節の 55〜66 行目）。

**Q. 別のパッケージの API へのリンクは作れますか。**

作れます。抽出の symbols には、そのパッケージが import した別のパッケージの名前も入っているので、38〜44 行目の表から `/api/core/…` のような URL になります。

**Q. docs-private を付けたクラスのメンバーへのリンクはどうなりますか。**

ページは作られませんが、メンバーの表には入ります（155 行目は落とす前の entries から作ります）。

**Q. 新しい種類の Entry を足したら、何を直しますか。**

rendering の entities.mts の写しの `EntryType`、categorization.mts の判定、processing.mts と rendering.mts の振り分け、テンプレートです。足さないと 83〜89 行目と 68〜69 行目に落ち、見出しと説明だけのページになります。

## 読み終えて

- 描画はパッケージごとの Bazel のアクションで、JSON の Entry 1 つから HTML のファイル 1 つを作る。
- 名前の表・メンバーの表・ルートの表・いまの名前は、モジュールの変数に置いてから変換を呼ぶ。
- 種類で変換とテンプレートを選び、当たらない種類は見出しと説明だけのページになる。
- ファイル名は「パッケージ\_名前\_種類.html」で、大文字と小文字だけ違う名前がぶつからない。
- 隠す印と deprecated の判定は、マニフェストの関数の写しで決まる。

---

← 前: [API のマニフェスト：一覧ページの元](09-apid-manifest.md)  
次: [描画の変換：JSDoc・コード・メンバーの組み立て](11-apid-transforms.md) →
