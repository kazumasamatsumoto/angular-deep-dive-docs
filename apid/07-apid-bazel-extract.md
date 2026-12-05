[目次](../README.md) › [API ドキュメントの抽出：ngtsc/docs と angular.dev の api-gen を行で読む](README.md) › 第 7 回 / 全 12 回

# Bazel の抽出ルール：extract\_api\_to\_json と generate\_api\_docs

> adev/shared-docs/pipeline/api-gen/extraction の extract\_api\_to\_json.bzl と index.mts、generate\_api\_docs.bzl：パッケージごとにどの入口のファイルとどのソースを渡すか、引数ファイルの 9 行の並び、パスの対応表（import\_map）から tsconfig の paths を作る方法、NgtscProgram を作って getApiDocumentation を呼ぶまで、private\_modules が import の文字と比べられること、出力の JSON（EntryCollection）の形と symbols、CLI のコマンドの文書の扱い。

angular/angular · 読了 約 12 分 · 発展

---

この章で分かること：`packages/*/BUILD.bazel` に 1 行ある `generate_api_docs` が、どんな引数ファイルを書いて Node のプログラムを動かし、そのプログラムが `NgtscProgram` を作って `getApiDocumentation` を呼び、1 パッケージぶんの JSON（`EntryCollection`）を書き出すまでです。パッケージ同士の import をどう解決させるか（tsconfig の `paths`）、`private_modules` が何を外すか、CLI のコマンドの文書がこの道を通らないことも読みます。

読む対象は adev/shared-docs/pipeline/api-gen の generate\_api\_docs.bzl・extraction/extract\_api\_to\_json.bzl・extraction/index.mts と、それを呼ぶ packages/core の BUILD.bazel です。`getApiDocumentation` の中（`DocsExtractor.extractAll`）は[第 1 回](01-apid-extractor.md)、Bazel のルールとマクロの一般は[contrib-bazel](../contrib/04-contrib-bazel.md) にあります。

1. [1. getApiDocumentation と DocsExtractor](01-apid-extractor.md)
2. [2. DocEntry の型と JSDoc](02-apid-entities-jsdoc.md)
3. [3. クラスのメンバー](03-apid-members.md)
4. [4. クラス・ディレクティブ・パイプ](04-apid-class-directive.md)
5. [5. 関数と initializer API](05-apid-functions.md)
6. [6. 定数・enum・デコレーター](06-apid-constants-decorators.md)
7. **7. Bazel の抽出ルール**（この章）
8. [8. コード例の差し込み](08-apid-code-examples.md)
9. [9. API のマニフェスト](09-apid-manifest.md)
10. [10. HTML への描画](10-apid-rendering.md)
11. [11. 描画の変換](11-apid-transforms.md)
12. [12. spec と issue](12-apid-tests-issues.md)

## 1. 入口：パッケージごとの generate\_api\_docs

📄 `angular/adev/shared-docs/pipeline/api-gen/generate_api_docs.bzl` L1–24 （▶ の行: 4, 6, 8–9, 18, 21, 23）

```python
 1 │ load("//adev/shared-docs/pipeline/api-gen/extraction:extract_api_to_json.bzl", "extract_api_to_json")
 2 │ load("//adev/shared-docs/pipeline/api-gen/rendering:render_api_to_html.bzl", "render_api_to_html")
 3 │ 
 4 ▶ def generate_api_docs(name, module_name, entry_point, srcs, repo = "angular/angular", private_modules = [""], module_label = None, import_map = {}, extra_entries = []):
 5 │     """Generates API documentation reference pages for the given sources."""
 6 ▶     json_outfile = name + "_api.json"
 7 │ 
 8 ▶     extract_api_to_json(
 9 ▶         name = name + "_extraction",
10 │         repo = repo,
11 │         module_name = module_name,
12 │         module_label = module_label,
13 │         entry_point = entry_point,
14 │         srcs = srcs,
15 │         output_name = json_outfile,
16 │         import_map = import_map,
17 │         extra_entries = extra_entries,
18 ▶         private_modules = private_modules,
19 │     )
20 │ 
21 ▶     render_api_to_html(
22 │         name = name,
23 ▶         srcs = [json_outfile],
24 │     )
```

`generate_api_docs` は Bazel のマクロ（ルールを並べて呼ぶだけの関数）です。8 行目で抽出のルール `extract_api_to_json` を、21 行目で描画のルール `render_api_to_html`（[第 10 回](10-apid-rendering.md)）を並べ、6 行目の `<name>_api.json` を 23 行目で描画の入力に渡します。4 行目の既定の `private_modules = [""]` は「空の文字 1 つ」で、何も外しません（6 節）。抽出のルールの名前は 9 行目の `<name>_extraction` で、API の一覧（[第 9 回](09-apid-manifest.md)）は描画ではなくこの JSON を集めます。

📄 `angular/tools/defaults.bzl` L146–165 （▶ の行: 146, 150, 153, 155, 162, 164）

```python
146 ▶ def generate_api_docs(**kwargs):
147 │     _generate_api_docs(
148 │         # We need to specify import mappings for Angular packages that import other Angular
149 │         # packages.
150 ▶         import_map = {
151 │             # We only need to specify top-level entry-points, and only those that
152 │             # are imported from other packages.
153 ▶             "//packages/animations:index.ts": "@angular/animations",
154 │             "//packages/common:index.ts": "@angular/common",
155 ▶             "//packages/core:index.ts": "@angular/core",
156 │             "//packages/forms:index.ts": "@angular/forms",
157 │             "//packages/localize:index.ts": "@angular/localize",
158 │             "//packages/platform-browser-dynamic:index.ts": "@angular/platform-browser-dynamic",
159 │             "//packages/platform-browser:index.ts": "@angular/platform-browser",
160 │             "//packages/platform-server:index.ts": "@angular/platform-server",
161 │             "//packages/router:index.ts": "@angular/router",
162 ▶             "//packages/upgrade:index.ts": "@angular/upgrade",
163 │         },
164 ▶         **kwargs
165 │     )
```

📄 `angular/packages/core/BUILD.bazel` L1–8 （▶ の行: 3, 5）

```python
1 │ load("@bazel_lib//lib:write_source_files.bzl", "write_source_file")
2 │ load("@npm//:defs.bzl", "npm_link_all_packages")
3 ▶ load("//adev/shared-docs/pipeline/api-gen:generate_api_docs.bzl", "generate_api_docs")
4 │ load("//packages/common/locales:index.bzl", "generate_base_locale_file")
5 ▶ load("//tools:defaults.bzl", "api_golden_test", "api_golden_test_npm_package", "ng_package", "ng_project", "ts_config", "tsec_test")
6 │ 
7 │ package(default_visibility = ["//visibility:public"])
8 │ 
```

📄 `angular/packages/core/BUILD.bazel` L154–166 （▶ の行: 156, 158–164）

```python
154 │ generate_api_docs(
155 │     name = "core_docs",
156 ▶     srcs = [
157 │         "//packages:common_files_and_deps_for_docs",
158 ▶     ],
159 ▶     entry_point = ":index.ts",
160 ▶     module_name = "@angular/core",
161 ▶     private_modules = [
162 ▶         "//packages/core/primitives/di",
163 ▶         "core/primitives/signals",
164 ▶         "core/primitives/event-dispatch",
165 │     ],
166 │ )
```

1. **tools/defaults.bzl の 146〜164 行目：import\_map を足す包み**

   packages の BUILD.bazel の多くは `//tools:defaults.bzl` の `generate_api_docs` を読みます。150〜162 行目で「`@angular/common` は `//packages/common:index.ts`」のような対応表を足し、164 行目で残りの引数をそのまま渡します。common が core を import するとき、型検査器が core の **ソース**を読めるようにするためです。
2. **packages/core/BUILD.bazel の 3 行目：core だけは包みを通らない**

   core は 3 行目で adev のマクロを直接読み、5 行目の defaults.bzl からは読みません。core は他の @angular のパッケージを import しないので、対応表が要りません。本物の引数ファイル（デモの「Bazel が書いた本物」）でも 8 行目が `{}` です。
3. **156〜158 行目：srcs は「型検査に要るものすべて」**

   `//packages:common_files_and_deps_for_docs` は rxjs・zone.js・core・common・platform-browser と `packages/examples` のファイルの束です。本物の core の引数ファイルでは srcs が 3101 個のパスで、そのうち 131 個が packages/examples の下でした（コンパイラには渡さない。4 節）。

📄 `angular/packages/core/global/BUILD.bazel` L12–21 （▶ の行: 19–20）

```python
12 │ generate_api_docs(
13 │     name = "core_global_docs",
14 │     srcs = [
15 │         ":files_for_docgen",
16 │         "//packages:common_files_and_deps_for_docs",
17 │     ],
18 │     entry_point = ":index.ts",
19 ▶     module_label = "window.ng globals",
20 ▶     module_name = "@angular/core/globals",
21 │ )
```

19 行目の `module_label` は表示の名前で、渡さなければ module\_name がそのまま使われます（5 節の 97 行目）。core/global は `@angular/core/globals` を「window.ng globals」と見せます。

## 2. extract\_api\_to\_json：引数ファイルの 9 行

📄 `angular/adev/shared-docs/pipeline/api-gen/extraction/extract_api_to_json.bzl` L1–31 （▶ の行: 8–9, 12, 15, 18, 21, 24, 27, 31）

```python
 1 │ def _extract_api_to_json(ctx):
 2 │     """Implementation of the extract_api_to_json rule"""
 3 │ 
 4 │     # Define arguments that will be passed to the underlying nodejs program.
 5 │     args = ctx.actions.args()
 6 │ 
 7 │     # Use a param file because we may have a large number of inputs.
 8 ▶     args.set_param_file_format("multiline")
 9 ▶     args.use_param_file("%s", use_always = True)
10 │ 
11 │     # Pass the repo name for the extracted APIs. This will be something like "angular/angular".
12 ▶     args.add(ctx.attr.repo)
13 │ 
14 │     # Pass the module_name for the extracted APIs. This will be something like "@angular/core".
15 ▶     args.add(ctx.attr.module_name)
16 │ 
17 │     # Pass the module_label for the extracted APIs, This is something like core for "@angular/core".
18 ▶     args.add(ctx.attr.module_label)
19 │ 
20 │     # Pass the set of private modules that should not be included in the API reference.
21 ▶     args.add_joined(ctx.attr.private_modules, join_with = ",")
22 │ 
23 │     # Pass the entry_point for from which to extract public symbols.
24 ▶     args.add(ctx.file.entry_point)
25 │ 
26 │     # Pass the set of source files from which API reference data will be extracted.
27 ▶     args.add_joined(ctx.files.srcs, join_with = ",")
28 │ 
29 │     # Pass the name of the output JSON file.
30 │     json_output = ctx.outputs.output_name
31 ▶     args.add(json_output.path)
```

8〜9 行目で、引数を 1 行に 1 つの「引数ファイル」に書き、プログラムにはそのファイルのパスだけを渡すようにします（`use_always = True` なので数が少なくても必ずファイル）。srcs が数千のパスになるので、コマンドラインの長さの上限を避けるためです。12・15・18 行目が 1〜3 行目、21 行目が 4 行目（private\_modules をカンマでつなぐ）、24 行目が 5 行目（入口のファイル）、27 行目が 6 行目（srcs をカンマでつなぐ）、31 行目が 7 行目（出力のパス）です。

📄 `angular/adev/shared-docs/pipeline/api-gen/extraction/extract_api_to_json.bzl` L33–59 （▶ の行: 35, 37–40, 43, 47, 53）

```python
33 │     # Pass the import path map
34 │     path_map = {}
35 ▶     for target, path in ctx.attr.import_map.items():
36 │         files = target.files.to_list()
37 ▶         if len(files) != 1:
38 ▶             fail("Expected a single file in import_map target %s" % target.label)
39 ▶         path_map[path] = files[0].path
40 ▶     args.add(json.encode(path_map))
41 │ 
42 │     # Pass the set of (optional) extra entries
43 ▶     args.add_joined(ctx.files.extra_entries, join_with = ",")
44 │ 
45 │     # Define an action that runs the executable.
46 │     ctx.actions.run(
47 ▶         inputs = depset(ctx.files.srcs + ctx.files.extra_entries),
48 │         executable = ctx.executable._extract_api_to_json,
49 │         outputs = [json_output],
50 │         arguments = [args],
51 │         env = {
52 │             # Note: We don't need to `cd` into the bin-dir as this action deals with execpaths.
53 ▶             "BAZEL_BINDIR": ".",
54 │         },
55 │     )
56 │ 
57 │     # The return value describes what the rule is producing. In this case we need to specify
58 │     # the "DefaultInfo" with the output JSON files.
59 │     return [DefaultInfo(files = depset([json_output]))]
```

1. **35〜40 行目：import\_map を「import の名前 → ファイル」の JSON に**

   辞書のキーは Bazel のラベル（`//packages/core:index.ts`）なので、37 行目でファイルがちょうど 1 つであることを確かめ、39 行目で値とキーを入れ替えて `{"@angular/core": "packages/core/index.ts"}` の形にします。40 行目が 8 行目です。
2. **43 行目：extra\_entries が 9 行目**

   手で書いた JSON の Entry（ブロックの `@if` など）をカンマでつなぎます。47 行目でこれも入力に入るので、JSON を変えれば抽出がやり直されます。
3. **53 行目：BAZEL\_BINDIR は「.」**

   パスはすべて exec root（Bazel の作業の根）からの相対で、プログラムはその場所で動きます。

📄 `angular/adev/shared-docs/pipeline/api-gen/extraction/extract_api_to_json.bzl` L68–111 （▶ の行: 81, 83–84, 108）

```python
 68 │     attrs = {
 69 │         "srcs": attr.label_list(
 70 │             doc = """The source files for this rule. This must include one or more
 71 │                     TypeScript files.""",
 72 │             allow_empty = False,
 73 │             allow_files = True,
 74 │         ),
 75 │         "output_name": attr.output(
 76 │             doc = """Name of the JSON output file.""",
 77 │         ),
 78 │         "entry_point": attr.label(
 79 │             doc = """Source file entry-point from which to extract public symbols""",
 80 │             mandatory = True,
 81 ▶             allow_single_file = True,
 82 │         ),
 83 ▶         "private_modules": attr.string_list(
 84 ▶             doc = """List of private modules that should not be included in the API symbol linking""",
 85 │         ),
 86 │         "import_map": attr.label_keyed_string_dict(
 87 │             doc = """Map of import path to the index.ts file for that import""",
 88 │             allow_files = True,
 89 │         ),
 90 │         "module_name": attr.string(
 91 │             doc = """JS Module name to be used for the extracted symbols""",
 92 │             mandatory = True,
 93 │         ),
 94 │         "module_label": attr.string(
 95 │             doc = """Module label to be used for the extracted symbols. To be used as display name, for example in API docs""",
 96 │         ),
 97 │         "repo": attr.string(
 98 │             doc = """The name of the github repository the api belongs to""",
 99 │             mandatory = True,
100 │         ),
101 │         "extra_entries": attr.label_list(
102 │             doc = """JSON files that contain extra entries to append to the final collection.""",
103 │             allow_files = True,
104 │         ),
105 │ 
106 │         # The executable for this rule (private).
107 │         "_extract_api_to_json": attr.label(
108 ▶             default = Label("//adev/shared-docs/pipeline/api-gen/extraction:extract_api_to_json"),
109 │             executable = True,
110 │             cfg = "exec",
111 │         ),
```

81 行目の `allow_single_file` で入口は 1 ファイルです。83〜84 行目の `private_modules` は文字の並びで、説明は「API の記号のリンクに含めない module」です。108 行目の実行ファイルは次の BUILD.bazel の `js_binary` です。

📄 `angular/adev/shared-docs/pipeline/api-gen/extraction/BUILD.bazel` L5–30 （▶ の行: 15, 23）

```python
 5 │ ts_project(
 6 │     name = "extract_api_to_json_lib",
 7 │     srcs = glob(
 8 │         ["**/*.mts"],
 9 │         exclude = [
10 │             "**/*.spec.mts",
11 │         ],
12 │     ),
13 │     deps = [
14 │         # TODO(rules_js): Explore how this could work alternatively at runtime with the module names.
15 ▶         "//adev/shared-docs/pipeline/api-gen:node_modules/@angular/compiler-cli",
16 │         "//adev/shared-docs/pipeline/api-gen:node_modules/@angular/compiler",
17 │         "//adev:node_modules/@types/node",
18 │         "//adev:node_modules/typescript",
19 │     ],
20 │ )
21 │ 
22 │ # Action binary for the api_gen bazel rule.
23 ▶ js_binary(
24 │     name = "extract_api_to_json",
25 │     data = [
26 │         ":extract_api_to_json_lib",
27 │     ],
28 │     entry_point = ":index.mjs",
29 │     visibility = ["//visibility:public"],
30 │ )
```

15 行目の `//adev/shared-docs/pipeline/api-gen:node_modules/@angular/compiler-cli` は api-gen/package.json の `"workspace:*"` の依存で、npm の公開物ではなく**このリポジトリの packages/compiler-cli を Bazel で作ったもの**です。抽出の振る舞いを直すと、同じコミットの中で API リファレンスの JSON も変わります。

## 3. index.mts：引数ファイルを読んで paths を作る

📄 `angular/adev/shared-docs/pipeline/api-gen/extraction/index.mts` L24–58 （▶ の行: 25–26, 28, 38, 40, 44, 50, 54–56）

```ts
24 │ function main() {
25 ▶   const [paramFilePath] = process.argv.slice(2);
26 ▶   const rawParamLines = readFileSync(paramFilePath, {encoding: 'utf8'}).split('\n');
27 │ 
28 ▶   const [
29 │     repo,
30 │     moduleName,
31 │     moduleLabel,
32 │     serializedPrivateModules,
33 │     entryPointExecRootRelativePath,
34 │     srcs,
35 │     outputFilenameExecRootRelativePath,
36 │     serializedPathMapWithExecRootRelativePaths,
37 │     extraEntriesSrcs,
38 ▶   ] = rawParamLines;
39 │ 
40 ▶   const privateModules = new Set(serializedPrivateModules.split(','));
41 │ 
42 │   // The path map is a serialized JSON map of import path to index.ts file.
43 │   // For example, {'@angular/core': 'path/to/some/index.ts'}
44 ▶   const pathMap = JSON.parse(serializedPathMapWithExecRootRelativePaths) as Record<string, string>;
45 │ 
46 │   // The tsconfig expects the path map in the form of path -> array of actual locations.
47 │   // We also resolve the exec root relative paths to absolute paths to disambiguate.
48 │   const resolvedPathMap: {[key: string]: string[]} = {};
49 │   for (const [importPath, filePath] of Object.entries(pathMap)) {
50 ▶     resolvedPathMap[importPath] = [path.resolve(filePath)];
51 │ 
52 │     // In addition to the exact import path,
53 │     // also add wildcard mappings for subdirectories.
54 ▶     const importPathWithWildcard = path.join(importPath, '*');
55 ▶     resolvedPathMap[importPathWithWildcard] = [
56 ▶       path.join(path.resolve(path.dirname(filePath)), '*'),
57 │     ];
58 │   }
```

1. **25〜38 行目：9 行を名前に受ける**

   26 行目で改行で割り、28〜38 行目で順に名前を付けます。デモの「引数ファイルの各行」がこの対応です。
2. **40 行目：private\_modules を集合に**

   空の行なら `new Set([""])` です。比べる相手は import の文字そのもの（6 節）です。
3. **48〜58 行目：tsconfig の paths**

   50 行目で「`@angular/demo-core` → 入口のファイルの絶対パス」、54〜56 行目で「`@angular/demo-core/*` → 入口のフォルダの下の `*`」を足します。後者があるので `@angular/core/primitives/signals` のような深い import も、ソースのフォルダに解決されます。

## 4. NgtscProgram を作って getApiDocumentation を呼ぶ

📄 `angular/adev/shared-docs/pipeline/api-gen/extraction/index.mts` L60–91 （▶ の行: 61, 63, 66–67, 72–74, 80, 87, 89, 91）

```ts
60 │   const compilerOptions: CompilerOptions = {
61 ▶     paths: resolvedPathMap,
62 │     rootDir: '.',
63 ▶     skipLibCheck: true,
64 │     target: ts.ScriptTarget.ES2022,
65 │     // This is necessary because otherwise types that include `| null` are not included in the documentation.
66 ▶     strictNullChecks: true,
67 ▶     moduleResolution: ts.ModuleResolutionKind.NodeNext,
68 │     experimentalDecorators: true,
69 │   };
70 │ 
71 │   // Code examples should not be fed to the compiler.
72 ▶   const filesWithoutExamples = srcs.split(',').filter((src) => !src.startsWith(EXAMPLES_PATH));
73 ▶   const compilerHost = createCompilerHost({options: compilerOptions});
74 ▶   const program: NgtscProgram = new NgtscProgram(
75 │     filesWithoutExamples,
76 │     compilerOptions,
77 │     compilerHost,
78 │   );
79 │ 
80 ▶   const extraEntries: DocEntry[] = (extraEntriesSrcs ?? '')
81 │     .split(',')
82 │     .filter((path) => !!path)
83 │     .reduce((result: DocEntry[], path) => {
84 │       return result.concat(JSON.parse(readFileSync(path, {encoding: 'utf8'})) as DocEntry[]);
85 │     }, []);
86 │ 
87 ▶   const apiDoc = program.getApiDocumentation(entryPointExecRootRelativePath, privateModules);
88 │   const extractedEntries = apiDoc.entries;
89 ▶   const combinedEntries = extractedEntries.concat(extraEntries);
90 │ 
91 ▶   interpolateCodeExamples(combinedEntries);
```

1. **60〜69 行目：最小の compilerOptions**

   61 行目が 3 節の paths です。65〜66 行目のコメントのとおり `strictNullChecks` を切ると `| null` が型の文字から消えるので、必ず入れます。Angular 固有の設定（`strictTemplates` など）は何も渡しません。テンプレートの型検査は抽出に要りません。
2. **72 行目：コード例のファイルを外す**

   srcs のうち `packages/examples` で始まるものは型検査に渡しません。これらは[第 8 回](08-apid-code-examples.md)で文字として読まれるだけです。
3. **73〜78 行目：ngtsc のプログラム**

   `createCompilerHost` と `NgtscProgram` は `ngc` と同じものです。抽出は emit をしません。
4. **87 行目：getApiDocumentation**

   呼ぶメソッドの名前は `getApiDocumentation` です（このシリーズの題の「getApiDocs」は短く書いた呼び名）。中で解析を済ませ、入口のファイルを「名前に入口のパスを**含む**ソース」で探し、`DocsExtractor.extractAll` を呼びます（[第 1 回](01-apid-extractor.md)）。返るのは `entries` と、import から集めた `symbols`（記号の名前 → module）です。
5. **80〜89 行目：extra\_entries を後ろにつなぐ**

   手で書いた Entry は抽出の結果の後ろに並びます。91 行目のコード例の差し込みは、抽出した Entry と手で書いた Entry の両方に掛かります。

## 5. 出力：EntryCollection の JSON

📄 `angular/adev/shared-docs/pipeline/api-gen/extraction/index.mts` L93–129 （▶ の行: 93, 97, 103, 105–106, 109–111, 124, 128）

```ts
 93 ▶   const normalized = moduleName.replace('@', '').replace(/[\/]/g, '_');
 94 │ 
 95 │   const output = JSON.stringify({
 96 │     repo,
 97 ▶     moduleLabel: moduleLabel || moduleName,
 98 │     moduleName: moduleName,
 99 │     normalizedModuleName: normalized,
100 │     entries: combinedEntries,
101 │     symbols: [
102 │       // Symbols referenced, originating from other packages
103 ▶       ...apiDoc.symbols.entries(),
104 │ 
105 ▶       // Exported symbols from the current package
106 ▶       ...apiDoc.entries.map((entry) => [entry.name, moduleName]),
107 │ 
108 │       // Also doing it for every member of classes/interfaces
109 ▶       ...apiDoc.entries.flatMap((entry) => [
110 ▶         [entry.name, moduleName],
111 ▶         ...getEntriesFromMembers(entry).map((member) => [member, moduleName]),
112 │       ]),
113 │     ],
114 │   } satisfies EntryCollection);
115 │ 
116 │   writeFileSync(outputFilenameExecRootRelativePath, output, {encoding: 'utf8'});
117 │ }
118 │ 
119 │ function getEntriesFromMembers(entry: DocEntry): string[] {
120 │   if (!hasMembers(entry)) {
121 │     return [];
122 │   }
123 │ 
124 ▶   return entry.members.map((member) => `${entry.name}.${member.name}`);
125 │ }
126 │ 
127 │ function hasMembers(entry: DocEntry): entry is InterfaceEntry | ClassEntry {
128 ▶   return 'members' in entry && Array.isArray(entry.members);
129 │ }
```

1. **93 行目：normalizedModuleName**

   最初の `@` を消し、`/` を `_` にします（`@angular/core/rxjs-interop` → `angular_core_rxjs-interop`）。描画で書き出す HTML のファイル名の頭になります。
2. **101〜113 行目：symbols は 3 つをつないだ配列**

   103 行目が他のパッケージから import した記号、106 行目がこのパッケージの公開の名前、109〜112 行目がもう一度公開の名前と、クラスと interface のメンバー（`Greeter.say`）です。106 行目と 110 行目が同じ組を足すので、**公開の名前はいつも 2 回入ります**。本物の core\_docs\_api.json では 1112 個の組のうち、名前の種類は 837 でした。描画は配列を `Object.fromEntries` で表にする（[第 10 回](10-apid-rendering.md)）ので重複は結果を変えず、ファイルが大きくなるだけです。109〜112 行目は 2024-08-31 の dbdd7875dd2（「`@link` でメソッドへ直接リンクする」）が足し、そのとき 106 行目を残しました。
3. **124・128 行目：members を持つものだけ**

   `members` が配列なら名前を `クラス名.メンバー名` にします。enum の項目・デコレーターの引数のプロパティもここに入ります。継承したメンバーも入ります（デモの `LoudGreeter.prefix`）。

作業木で 105〜107 行目（コメント・106 行目・空行）を消して `extraction/test:test` を作り直すと、symbols は 7 組から 4 組（`Version`・`UserProfile`・`UserProfile.name`・`VERSION`）になりました。試したあと元に戻しています。

## 6. private\_modules は import の文字と比べる

`DocsExtractor.extractAll` は、文書にする宣言のファイルの `import … from '@angular/…'` を集め、`privateModules.has(moduleName)` なら飛ばします（[第 1 回](01-apid-extractor.md)の extractor.ts:102）。moduleName は import の引用符の中の文字そのものです。ところが core の 161〜165 行目は次の 3 つです。

| BUILD.bazel の値 | core のソースの import の文字 | 一致 |
| --- | --- | --- |
| `//packages/core/primitives/di` | `@angular/core/primitives/di`（r3\_injector.ts・contextual.ts） | しない |
| `core/primitives/signals` | `@angular/core/primitives/signals`（r3\_injector.ts・list\_reconciliation.ts・listeners.ts） | しない |
| `core/primitives/event-dispatch` | （core/src から @angular/… の形の import は無い） | — |

作業木で `//packages/core:core_docs_extraction` を作ると、core\_docs\_api.json の symbols に primitives を指す組が 5 つ入っていました（`Injector`・`InjectionToken`・`NotFound`・`isNotFound` は di、`setActiveConsumer` は signals）。`Injector` と `InjectionToken` は後ろの 106 行目の組で `@angular/core` に上書きされますが、残りの 3 つは描画のリンクの表に primitives のまま残ります。今の core の Entry の文の中にこの 3 つの名前は出てこないので、壊れたリンクとして見えるものはありません。値を `@angular/core/primitives/signals` の形に書けば外れることは、デモの 2 つ目と 3 つ目で確かめられます。この 3 行は 2024-08-30 の 1698bd3ed85（2 つ）と 2025-02-24 の 78b27a83fb1（di）で足され、新しい本家（74961c66242）では adev/src/content/api/BUILD.bazel の 118〜122 行目に移りましたが、値は同じです。

## 7. CLI とコンポーネントの文書はこの道を通らない

📄 `angular/adev/src/content/cli/BUILD.bazel` L7–23 （▶ の行: 9–10, 13, 18, 21）

```python
 7 │ filegroup(
 8 │     name = "cli",
 9 ▶     srcs = glob(
10 ▶         ["*.json"],
11 │         exclude = [
12 │             # Exclude _build-info.json as it is not a help entry.
13 ▶             "_build-info.json",
14 │         ],
15 │     ),
16 │ )
17 │ 
18 ▶ render_api_to_html(
19 │     name = "cli_docs",
20 │     srcs = [
21 ▶         ":cli",
22 │     ],
23 │ )
```

ng コマンドのリファレンスは、adev/src/content/cli に置かれた JSON（`generate.json` など 17 個）を、抽出をせずに 18 行目の描画のルールへ直接渡します。JSON は angular-cli のリポジトリで作られ、`_build-info.json` に元のコミットが書かれています。CDK と Aria も同じで、components のリポジトリで抽出した JSON を adev/src/content/cdk・aria に置き、描画とマニフェストにだけ通します。描画の側が CLI の JSON を見分ける方法は[第 10 回](10-apid-rendering.md)で読みます。

## 8. デモ：本物の index.mts を引数ファイルで動かす

> **🧪 記録：extraction/index.mts（8576f161ae4）＋ @angular/compiler-cli 22.2.7**
>
> 記録のスクリプト rec-ch7.mjs は、本物の index.mts を esbuild で 1 つのファイルに束ね（`@angular/compiler-cli` と `typescript` は npm の 22.2.7 と 6.0 を読む）、作業の場所に demo-core と demo-ext の 2 つのパッケージを置いて、Bazel と同じ「引数ファイル 1 つ」で 3 回走らせました。demo-ext は `@angular/demo-core` と `@angular/demo-core/primitives/signals` を import します。2 つ目と 3 つ目は private\_modules の書き方だけが違います。「Bazel が書いた本物」は作業木で bazel build した結果を写したものです。
>
> 実行に 1784 ミリ秒（NgtscProgram の作成と getApiDocumentation を含む）。
>
> （ボタンで動かすデモです。Markdown では説明だけを載せています。）

- demo-core の出力では `ɵinternalFlag` が entries にありません（ɵ で始まる名前は抽出が外す。[第 1 回](01-apid-extractor.md)）。`source.filePath` は exec root からの相対に `/` を付けた形です。
- 2 つ目（`demo-core/primitives/signals`）では symbols に `setActiveConsumer` が残り、3 つ目（import の文字どおり）では消えます。
- どちらでも `LoudGreeter` が 2 回並び、継承した `LoudGreeter.prefix` もメンバーとして入ります。手で書いた `@demo` は entries の最後に付きますが、symbols には入りません（106〜112 行目は `apiDoc.entries` だけを見る）。

📄 `記録のスクリプト rec-ch7.mjs`

```js
// 第 7 回の記録: 本物の extraction/index.mts（8576f161ae4）を esbuild で束ねた extract.mjs を、
// Bazel のアクションと同じく「引数ファイル 1 つ」で動かす。compiler-cli は npm の 22.2.7。
import {mkdirSync, writeFileSync, readFileSync, rmSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {dirname, join} from 'node:path';
const HERE = dirname(new URL(import.meta.url).pathname);
const WORK = join(HERE, 'work');
rmSync(WORK, {recursive: true, force: true});
const files = {
  'packages/demo-core/index.ts': `export * from './src/greeting';\n`,
  'packages/demo-core/src/greeting.ts': `/**
 * あいさつの文を作る。
 *
 * @param name 相手の名前
 * @publicApi 20.0
 */
export function greet(name: string): string {
  return 'Hello ' + name;
}

/** あいさつの係。 */
export class Greeter {
  /** 前に付ける語 */
  prefix = 'Hello';
  /** 言う */
  say(name: string): string {
    return this.prefix + ' ' + name;
  }
}

/** 内部で使う（ɵ で始まる名前は抜き出さない） */
export const ɵinternalFlag = true;
`,
  'packages/demo-core/primitives/signals/index.ts': `export function setActiveConsumer(x: unknown): unknown { return x; }\n`,
  'packages/demo-ext/index.ts': `export * from './src/loud';\n`,
  'packages/demo-ext/src/loud.ts': `import {Greeter} from '@angular/demo-core';
import {setActiveConsumer} from '@angular/demo-core/primitives/signals';

/**
 * 大きな声で言う係。{@link Greeter} を広げる。
 */
export class LoudGreeter extends Greeter {
  override say(name: string): string {
    setActiveConsumer(null);
    return super.say(name).toUpperCase();
  }
}
`,
  'packages/demo-ext/extra.json': JSON.stringify([{name: '@demo', entryType: 'block', description: '## 手で書いた項目', rawComment: '## 手で書いた項目', jsdocTags: []}], null, 2) + '\n',
};
for (const [p, c] of Object.entries(files)) {
  mkdirSync(dirname(join(WORK, p)), {recursive: true});
  writeFileSync(join(WORK, p), c);
}
const coreSrcs = ['packages/demo-core/index.ts', 'packages/demo-core/src/greeting.ts', 'packages/demo-core/primitives/signals/index.ts'];
const extSrcs = ['packages/demo-ext/index.ts', 'packages/demo-ext/src/loud.ts'];
const importMap = JSON.stringify({'@angular/demo-core': 'packages/demo-core/index.ts'});
const scenes = [
  {key: 'core', label: 'demo-core（1 つ目）', lines: ['angular/angular', '@angular/demo-core', '', '', 'packages/demo-core/index.ts', coreSrcs.join(','), 'out/demo_core_api.json', importMap, '']},
  {key: 'ext-label', label: 'demo-ext・private_modules を core と同じ書き方で', lines: ['angular/angular', '@angular/demo-ext', '', 'demo-core/primitives/signals', 'packages/demo-ext/index.ts', [...extSrcs, ...coreSrcs].join(','), 'out/demo_ext_api.json', importMap, 'packages/demo-ext/extra.json']},
  {key: 'ext-full', label: 'demo-ext・private_modules を import の文字どおりに', lines: ['angular/angular', '@angular/demo-ext', '', '@angular/demo-core/primitives/signals', 'packages/demo-ext/index.ts', [...extSrcs, ...coreSrcs].join(','), 'out/demo_ext_api2.json', importMap, 'packages/demo-ext/extra.json']},
];
mkdirSync(join(WORK, 'out'), {recursive: true});
const result = [];
for (const s of scenes) {
  const param = join(WORK, `out/${s.key}.params`);
  writeFileSync(param, s.lines.join('\n'));
  const t0 = Date.now();
  execFileSync('node', [join(HERE, '../extract.mjs'), param], {cwd: WORK, stdio: 'inherit', env: {...process.env, BAZEL_BINDIR: '.'}});
  const out = JSON.parse(readFileSync(join(WORK, s.lines[6]), 'utf8'));
  result.push({...s, ms: Date.now() - t0, out});
}
writeFileSync(join(HERE, 'ch7-record.json'), JSON.stringify(result, null, 2));
console.log(JSON.stringify(result.map((r) => ({key: r.key, ms: r.ms, entries: r.out.entries.map((e) => e.name), symbols: r.out.symbols})), null, 1));

```

## テストと直し方

- 抽出のルールそのものを確かめる spec はありません。extraction/test/BUILD.bazel の `extract_api_to_json(name = "test")` と `test_with_extra_entries` は JSON を作るだけで、中身を比べる it はありません。manifest/test の `generate_api_manifest(name = "test")` がその JSON を入力に使います。
- 同じ場所の `unit_tests`（interpolate\_code\_examples.spec.mts の 10 の it）は[第 8 回](08-apid-code-examples.md)の関数だけを見ます。

📄 `ターミナル（8576f161ae4 の作業木で実行）`

```
cd <作業木>   # 8576f161ae4、pnpm install 済み
pnpm bazel build //adev/shared-docs/pipeline/api-gen/extraction/test:test \
  //adev/shared-docs/pipeline/api-gen/extraction/test:test_with_extra_entries \
  //adev/shared-docs/pipeline/api-gen/manifest/test:test
pnpm bazel test //adev/shared-docs/pipeline/api-gen/extraction/test:unit_tests \
  --nocache_test_results --test_output=all
pnpm bazel build //packages/core:core_docs_extraction
```

📄 `出力（抜粋。2026-12-06 に実行）`

```
INFO: Build completed successfully, 14 total actions
10 specs, 0 failures
//adev/shared-docs/pipeline/api-gen/extraction/test:unit_tests           PASSED in 1.6s
INFO: Build completed successfully, 22 total actions
（dist/bin/packages/core/core_docs_api.json：entries 268、symbols 1112 組・名前 837 種類）
```

1. **symbols の重複を消すなら**

   index.mts の 105〜107 行目を消します。描画は `Object.fromEntries` で後勝ちにするので、残る 109〜112 行目の順（公開の名前が import より後）で結果は同じです。確かめるには extraction/test:test の api.json の symbols を見ます（上の試しで 7 組 → 4 組）。
2. **private\_modules を効かせるなら**

   packages/core/BUILD.bazel の 162〜164 行目を `"@angular/core/primitives/di"` の形にし、`//packages/core:core_docs_extraction` を作り直して symbols に primitives が無いことを確かめます。それを固める it を足すなら、extraction/test に `private_modules` を渡す `extract_api_to_json` を 1 つ足し、出来た JSON を読む小さな spec を足す形になります（今は JSON を読む spec が 1 つもありません）。

## 聞かれそうな質問

**Q. JSDoc を直したのに API のページが変わりません。どこから見ますか。**

まず `bazel build //packages/<pkg>:<name>_extraction` で JSON を作り、`dist/bin/packages/<pkg>/<name>_api.json` の Entry を見ます。そこで変わっていれば描画（第 10・11 回）、変わっていなければ抽出（第 1〜6 回）の側です。宣言のファイルが srcs に入っていない（extract\_api\_to\_json.bzl の 47 行目の入力に無い）と、そもそも作り直されません。

**Q. 抽出に使う compiler-cli は npm のものですか。**

いいえ。extraction/BUILD.bazel の 15 行目は workspace の依存で、同じリポジトリの packages/compiler-cli を Bazel で作ったものです。

**Q. common の文書を作るのに、なぜ core のソースまで読むのですか。**

common の公開の型が core の型を使うので、型検査器が core を解決できないと型の文字が崩れます。tools/defaults.bzl の 150〜162 行目の import\_map と、index.mts の 48〜58 行目の paths がそのためにあります。

**Q. private\_modules を書いたのに、primitives の記号が JSON に残るのはなぜですか。**

比べる相手が import の引用符の中の文字（`@angular/core/primitives/signals`）だからです。core の 162〜164 行目の値はどれもこの形ではなく、作業木で作った core の JSON にも 5 つ残っていました（6 節）。

**Q. 引数ファイルの 9 行目が空のときはどうなりますか。**

80〜85 行目で空の文字を落とすので、extra\_entries は空の配列になります。`extraEntriesSrcs ?? ''` は行そのものが無い場合の守りです。

## 読み終えて

- generate\_api\_docs は抽出と描画の 2 つのルールを並べるマクロで、抽出のルールは 9 行の引数ファイルを書いて index.mts を動かす。
- index.mts は import\_map から tsconfig の paths を作り、ソースのままの @angular のパッケージを型検査器に読ませる。
- 出力の symbols は「import した記号」「公開の名前（2 回）」「メンバー」をつないだ配列で、描画のリンクの表になる。
- private\_modules は import の文字と完全一致で比べるので、core の 3 つの値は今は何も外していない。
- CLI・CDK・Aria の文書は別のリポジトリで作った JSON を、抽出を通さずに描画とマニフェストに渡す。

---

← 前: [定数・enum・型の別名・名前空間・デコレーター](06-apid-constants-decorators.md)  
次: [コード例の差し込み：interpolate\_code\_examples](08-apid-code-examples.md) →
