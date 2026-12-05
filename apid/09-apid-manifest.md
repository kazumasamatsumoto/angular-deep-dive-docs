[目次](../README.md) › [API ドキュメントの抽出：ngtsc/docs と angular.dev の api-gen を行で読む](README.md) › 第 9 回 / 全 12 回

# API のマニフェスト：一覧ページの元

> manifest/generate\_manifest.mts・index.mts と generate\_api\_manifest.bzl：Aria・CDK・packages の 50 個の EntryCollection から、名前・種類・カテゴリと deprecated・developerPreview・experimental・stable の印（多重定義の関数の読み方と版の取り出し）を集めて一覧の JSON にする道、同じ moduleName のコレクションのまとめ方（同じ名前は 1 つにしない）、名前とラベルでの並べ方。angular.dev の API 一覧のページ・ナビ・ルートの元になる（manifest.helper.ts）。

angular/angular · 読了 約 11 分 · 発展

---

この章で分かること：抽出が書いた 50 個の JSON（EntryCollection）が、angular.dev の API の一覧と左のナビの元になる 1 つの manifest.json にまとまるまでです。どの印（deprecated・developerPreview など）を読むか、同じパッケージの JSON がどう 1 つになるか、並びがどう決まるかを、本物の generateManifest を動かした記録と、作業木で作った本物の manifest.json で確かめます。

読む対象は adev/shared-docs/pipeline/api-gen/manifest/ の generate\_api\_manifest.bzl・index.mts・generate\_manifest.mts と、使う側の adev/src/assets/BUILD.bazel・adev/src/app/features/references/helpers/manifest.helper.ts です。generate\_manifest.mts の 54〜92 行目（隠す印と version の取り出し、Entry 1 つの形）は[公開 API の章](../contrib/08-contrib-public-api.md)で引いているので、このページでは引かずに結果だけを使います。

1. [1. getApiDocumentation と DocsExtractor](01-apid-extractor.md)
2. [2. DocEntry の型と JSDoc](02-apid-entities-jsdoc.md)
3. [3. クラスのメンバー](03-apid-members.md)
4. [4. クラス・ディレクティブ・パイプ](04-apid-class-directive.md)
5. [5. 関数と initializer API](05-apid-functions.md)
6. [6. 定数・enum・デコレーター](06-apid-constants-decorators.md)
7. [7. Bazel の抽出ルール](07-apid-bazel-extract.md)
8. [8. コード例の差し込み](08-apid-code-examples.md)
9. **9. API のマニフェスト**（この章）
10. [10. HTML への描画](10-apid-rendering.md)
11. [11. 描画の変換](11-apid-transforms.md)
12. [12. spec と issue](12-apid-tests-issues.md)

## 1. どの JSON が入るか

📄 `angular/adev/src/assets/BUILD.bazel` L122–139 （▶ の行: 122–123, 125–127, 131, 134, 136–137）

```python
122 ▶ generate_api_manifest(
123 ▶     name = "docs_api_manifest",
124 │     srcs = [
125 ▶         "//adev/src/content/aria:aria_extracted_apis",
126 ▶         "//adev/src/content/cdk:cdk_extracted_apis",
127 ▶         "//packages:docs_extracted_apis",
128 │     ],
129 │ )
130 │ 
131 ▶ copy_to_directory(
132 │     name = "api",
133 │     srcs = [
134 ▶         ":docs_api_manifest",
135 │     ],
136 ▶     replace_prefixes = {
137 ▶         "**/": "",
138 │     },
139 │ )
```

- 122〜129 行目：マニフェストを作るのは `generate_api_manifest` のルールで、入力は Aria・CDK・packages の 3 つの filegroup です。
- 125〜126 行目：Aria と CDK の JSON は抽出しません。adev/src/content/aria と cdk に置いてある JSON（ほかのリポジトリで抽出して写したもの）をそのまま入れます。CLI の JSON はここに無く、CLI のページは別の表から作ります。
- 131〜139 行目：できた manifest.json を `api` のフォルダへ写します。137 行目で途中のフォルダを消すので、アプリからは assets/api/manifest.json に見えます。

📄 `angular/packages/BUILD.bazel` L101–134 （▶ の行: 103–104, 107, 125–126, 130–131）

```python
101 │         "//packages/common/testing:common_testing_docs_extraction",
102 │         "//packages/common/upgrade:common_upgrade_docs_extraction",
103 ▶         "//packages/core:core_docs_extraction",
104 ▶         "//packages/core/global:core_global_docs_extraction",
105 │         "//packages/core/rxjs-interop:core_rxjs-interop_docs_extraction",
106 │         "//packages/core/testing:core_testing_docs_extraction",
107 ▶         "//packages/elements:elements_docs_extraction",
108 │         "//packages/forms:forms_docs_extraction",
109 │         "//packages/forms/signals:forms_signals_docs_extraction",
110 │         "//packages/forms/signals/compat:forms_signals_compat_docs_extraction",
111 │         "//packages/localize:localize_docs_extraction",
112 │         "//packages/localize/src/localize:localize_init_docs_extraction",
113 │         "//packages/platform-browser:platform-browser_docs_extraction",
114 │         "//packages/platform-browser-dynamic:platform-browser_dynamic_docs_extraction",
115 │         "//packages/platform-browser-dynamic/testing:platform-browser_dynamic_testing_docs_extraction",
116 │         "//packages/platform-browser/animations:platform-browser_animations_docs_extraction",
117 │         "//packages/platform-browser/animations/async:platform-browser_animations_async_docs_extraction",
118 │         "//packages/platform-browser/testing:platform-browser_testing_docs_extraction",
119 │         "//packages/platform-server:platform-server_docs_extraction",
120 │         "//packages/platform-server/testing:platform-server_testing_docs_extraction",
121 │         "//packages/router:router_docs_extraction",
122 │         "//packages/router/testing:router_testing_docs_extraction",
123 │         "//packages/router/upgrade:router_upgrade_docs_extraction",
124 │         "//packages/service-worker:service-worker_docs_extraction",
125 ▶         "//packages/ssr/docs:ssr_docs_extraction",
126 ▶         "//packages/ssr/docs:ssr_node_docs_extraction",
127 │         "//packages/upgrade:upgrade_docs_extraction",
128 │         "//packages/upgrade/static:upgrade_static_docs_extraction",
129 │         "//packages/upgrade/static/testing:upgrade_static_testing_docs_extraction",
130 ▶         "//tools/manual_api_docs/blocks",
131 ▶         "//tools/manual_api_docs/elements",
132 │     ],
133 │     visibility = ["//visibility:public"],
134 │ )
```

- 103〜104 行目：[第 7 回](07-apid-bazel-extract.md)の core\_docs と core/global の JSON です。packages の分は全部で 35 個です。
- 130〜131 行目：`tools/manual_api_docs` の 2 つは手で書いた JSON（@if などのブロックと、custom element の要素）です。moduleName は `@angular/core` なので、4 節で core の JSON とまとまります。
- 作業木で作った引数ファイルの 1 行目には、packages 35・manual 2・content 13（Aria 8 と CDK 5）の合わせて 50 個の JSON が並びました（7 節の「本物」）。

## 2. ルールと実行ファイル

📄 `angular/adev/shared-docs/pipeline/api-gen/manifest/generate_api_manifest.bzl` L1–31 （▶ の行: 8–9, 12, 15–16, 19–21, 25）

```python
 1 │ def _generate_api_manifest(ctx):
 2 │     """Implementation of the generate_api_manifest rule"""
 3 │ 
 4 │     # Define arguments that will be passed to the underlying nodejs program.
 5 │     args = ctx.actions.args()
 6 │ 
 7 │     # Use a param file because we may have a large number of json inputs.
 8 ▶     args.set_param_file_format("multiline")
 9 ▶     args.use_param_file("%s", use_always = True)
10 │ 
11 │     # Pass the set of JSON data files from which the API manifest will be generated.
12 ▶     args.add_joined(ctx.files.srcs, join_with = ",")
13 │ 
14 │     # Pass the name of the output JSON file.
15 ▶     manifest = ctx.actions.declare_file("manifest.json")
16 ▶     args.add(manifest.path)
17 │ 
18 │     # Define an action that runs the executable.
19 ▶     ctx.actions.run(
20 ▶         inputs = depset(ctx.files.srcs),
21 ▶         executable = ctx.executable._generate_api_manifest,
22 │         outputs = [manifest],
23 │         arguments = [args],
24 │         env = {
25 ▶             "BAZEL_BINDIR": ".",
26 │         },
27 │     )
28 │ 
29 │     # The return value describes what the rule is producing. In this case we need to specify
30 │     # the "DefaultInfo" with the output JSON manifest.
31 │     return [DefaultInfo(files = depset([manifest]))]
```

1. **8〜9 行目：引数は必ずファイルにする**

   `use_always = True` なので、入力が 1 つでも、実行ファイルに渡すのは「引数ファイルのパス」1 つです。`multiline` は引数を 1 行に 1 つ書く形です。
2. **12 行目：入力の JSON は 1 行目にカンマでつなぐ**

   50 個のパスが 1 行に並びます。引数ファイルは 2 行（JSON の並び、出力のパス）です。
3. **15〜16 行目：出力の名前は manifest.json に決まっている**

   ルールを置いたパッケージの下に作るので、1 つのパッケージに 2 つ置くと名前がぶつかります。今は adev/src/assets に 1 つだけです。
4. **19〜27 行目：アクション 1 つ**

   入力の JSON が 1 つでも変わると、マニフェスト全体を作り直します。25 行目の `BAZEL_BINDIR` は js\_binary が求める環境変数で、`.` にして実行の根で動かします。

📄 `angular/adev/shared-docs/pipeline/api-gen/manifest/generate_api_manifest.bzl` L33–55 （▶ の行: 41, 44–45, 49–50）

```python
33 │ generate_api_manifest = rule(
34 │     # Point to the starlark function that will execute for this rule.
35 │     implementation = _generate_api_manifest,
36 │     doc = """Rule that generated an Angular API reference manifest from JSON data files
37 │              produced by extract_api_to_json""",
38 │ 
39 │     # The attributes that can be set to this rule.
40 │     attrs = {
41 ▶         "srcs": attr.label_list(
42 │             doc = """The source files for this rule. This must include one or more
43 │                     JSON data files produced by extract_api_to_json.""",
44 ▶             allow_empty = False,
45 ▶             allow_files = True,
46 │         ),
47 │ 
48 │         # The executable for this rule (private).
49 ▶         "_generate_api_manifest": attr.label(
50 ▶             default = Label("//adev/shared-docs/pipeline/api-gen/manifest:generate_api_manifest"),
51 │             executable = True,
52 │             cfg = "exec",
53 │         ),
54 │     },
55 │ )
```

- 44 行目：`srcs` は空にできません。
- 45 行目：`allow_files = True` なので拡張子を見ません。JSON でないファイルを入れると、index.mts の `JSON.parse` で止まります。
- 50 行目：実行ファイルは manifest/BUILD.bazel の `generate_api_manifest` です。

📄 `angular/adev/shared-docs/pipeline/api-gen/manifest/BUILD.bazel` L5–39 （▶ の行: 5, 7, 9–10, 31, 35, 37）

```python
 5 ▶ esbuild(
 6 │     name = "bin",
 7 ▶     entry_point = ":index.mts",
 8 │     external = [
 9 ▶         "@angular/compiler-cli",
10 ▶         "typescript",
11 │     ],
12 │     format = "esm",
13 │     output = "bin.mjs",
14 │     platform = "node",
15 │     target = "es2022",
16 │     deps = [
17 │         ":generate_api_manifest_lib",
18 │         "//adev:node_modules/@angular/compiler-cli",
19 │     ],
20 │ )
21 │ 
22 │ ts_project(
23 │     name = "generate_api_manifest_lib",
24 │     srcs = glob(["**/*.mts"]),
25 │     deps = [
26 │         "//adev:node_modules/@angular/compiler-cli",
27 │         "//adev:node_modules/@types/node",
28 │     ],
29 │ )
30 │ 
31 ▶ js_binary(
32 │     name = "generate_api_manifest",
33 │     data = [
34 │         ":bin",
35 ▶         "@angular//packages/compiler-cli",
36 │     ],
37 ▶     entry_point = "bin.mjs",
38 │     visibility = ["//visibility:public"],
39 │ )
```

- 5〜20 行目：index.mts を esbuild で 1 つの bin.mjs にします。9〜10 行目で compiler-cli と TypeScript は束ねずに外に置きます。
- 35 行目：実行時の compiler-cli は、このリポジトリの packages/compiler-cli をビルドしたものです。ただし generate\_manifest.mts が compiler-cli から読むのは型だけ（generate\_manifest.mts の 10 行目の `import type`）なので、bin.mjs の中身は compiler-cli を使いません。

## 3. index.mts：読んで、渡して、書く

📄 `angular/adev/shared-docs/pipeline/api-gen/manifest/index.mts` L9–27 （▶ の行: 14–16, 18–21, 23–24）

```ts
 9 │ import {readFileSync, writeFileSync} from 'fs';
10 │ import {generateManifest} from './generate_manifest.mjs';
11 │ import type {EntryCollection} from '@angular/compiler-cli';
12 │ 
13 │ function main() {
14 ▶   const [paramFilePath] = process.argv.slice(2);
15 ▶   const rawParamLines = readFileSync(paramFilePath, {encoding: 'utf8'}).split('\n');
16 ▶   const [srcs, outputFilenameExecRootRelativePath] = rawParamLines;
17 │ 
18 ▶   const sourceContents = srcs
19 ▶     .split(',')
20 ▶     .map((srcPath) => readFileSync(srcPath, {encoding: 'utf8'}));
21 ▶   const apiCollections = sourceContents.map((s) => JSON.parse(s) as EntryCollection);
22 │ 
23 ▶   const manifest = generateManifest(apiCollections);
24 ▶   writeFileSync(outputFilenameExecRootRelativePath, JSON.stringify(manifest), {encoding: 'utf8'});
25 │ }
26 │ 
27 │ main();
```

1. **14〜16 行目**

   引数ファイルを読み、1 行目を JSON の並び、2 行目を出力のパスとして受け取ります。
2. **18〜21 行目**

   カンマで割って全部の JSON を読み、`EntryCollection` として parse します。形は確かめません。
3. **23 行目**

   generateManifest に、引数ファイルに並んだ順のまま渡します。
4. **24 行目**

   字下げなしの JSON.stringify で書きます。`undefined` のプロパティは消えるので、manifest.json には `"deprecated"` などが無い Entry が多くあります（7 節の出力の形）。

## 4. 型と印の読み方

📄 `angular/adev/shared-docs/pipeline/api-gen/manifest/generate_manifest.mts` L10–29 （▶ の行: 10, 12, 14–20, 24–28）

```ts
10 ▶ import type {DocEntry, EntryCollection, FunctionEntry, JsDocTagEntry} from '@angular/compiler-cli';
11 │ 
12 ▶ export interface ManifestEntry {
13 │   name: string;
14 ▶   aliases?: string[];
15 ▶   type: string;
16 ▶   category: string | undefined;
17 ▶   deprecated: {version: string | undefined} | undefined;
18 ▶   developerPreview: {version: string | undefined} | undefined;
19 ▶   experimental: {version: string | undefined} | undefined;
20 ▶   stable: {version: string | undefined} | undefined;
21 │ }
22 │ 
23 │ /** Manifest that maps each module name to a list of API symbols. */
24 ▶ export type Manifest = {
25 ▶   moduleName: string;
26 ▶   normalizedModuleName: string;
27 ▶   moduleLabel: string;
28 ▶   entries: ManifestEntry[];
29 │ }[];
```

- 12〜21 行目：1 つの API は名前・別名・種類（`entryType` の文字）・カテゴリと、4 つの状態です。状態は「印が無い」が `undefined`、「印はあるが版が読めない」が `{version: undefined}` です。
- 24〜29 行目：マニフェストはパッケージ（moduleName）の配列です。`moduleLabel` がナビに出る名前で、`normalizedModuleName`（`angular_core` など）は URL とファイル名に使います（6 節）。

📄 `angular/adev/shared-docs/pipeline/api-gen/manifest/generate_manifest.mts` L31–51 （▶ の行: 34, 37, 39–41, 44–47, 50）

```ts
31 │ /**
32 │  * @returns the JsDocTagEntry for the given tag name
33 │  */
34 ▶ function getTag(entry: DocEntry | FunctionEntry, tag: string, every = false) {
35 │   const hasTagName = (t: JsDocTagEntry) => t.name === tag;
36 │ 
37 ▶   if (every && 'signatures' in entry && entry.signatures.length > 1) {
38 │     // For overloads we need to check all signatures.
39 ▶     return entry.signatures.every((s) => s.jsdocTags.some(hasTagName))
40 ▶       ? entry.signatures[0].jsdocTags.find(hasTagName)
41 ▶       : undefined;
42 │   }
43 │ 
44 ▶   const jsdocTags = [
45 ▶     ...entry.jsdocTags,
46 ▶     ...((entry as FunctionEntry).signatures?.flatMap((s) => s.jsdocTags) ?? []),
47 ▶     ...((entry as FunctionEntry).implementation?.jsdocTags ?? []),
48 │   ];
49 │ 
50 ▶   return jsdocTags.find(hasTagName);
51 │ }
```

1. **37〜42 行目：every が true で、型が 2 つ以上の関数**

   全部の型に印があるときだけ、1 つ目の型の印を返します。deprecated と隠す印（docs-private）はこちらで読みます。2024-12-02 の d0ea622040e（「関数の多重定義から JSDoc のタグを読む」）で足されました。
2. **44〜50 行目：それ以外**

   Entry のタグ、全部の型のタグ、実装のタグを 1 つの配列にして、最初に見つかったものを返します。developerPreview・experimental・publicApi・category はこちらなので、型の 1 つにでも付いていれば Entry 全体に付きます。

version は、この印の `comment` の頭の「since」「from」「as of」と `v` を飛ばした数字だけを読みます（[公開 API の章](../contrib/08-contrib-public-api.md)で引いた範囲の正規表現）。「19.0 Use … instead.」は 19.0 と読め、「Use … instead. Deprecated as of 18.2」は頭が数字でないので読めません（7 節の「印」の場面）。

## 5. 同じパッケージをまとめ、並べる

📄 `angular/adev/shared-docs/pipeline/api-gen/manifest/generate_manifest.mts` L93–124 （▶ の行: 94–96, 98, 101, 108–109, 112, 114–117, 120）

```ts
 93 │ 
 94 ▶     const existingEntry = manifest.find((entry) => entry.moduleName === collection.moduleName);
 95 ▶     if (existingEntry) {
 96 ▶       existingEntry.entries.push(...entries);
 97 │     } else {
 98 ▶       manifest.push({
 99 │         moduleName: collection.moduleName,
100 │         normalizedModuleName: collection.normalizedModuleName,
101 ▶         moduleLabel: collection.moduleLabel ?? collection.moduleName,
102 │         entries,
103 │       });
104 │     }
105 │   }
106 │ 
107 │   // We sort the API entries alphabetically by name to ensure a stable order in the manifest.
108 ▶   manifest.forEach((entry) => {
109 ▶     entry.entries.sort((entry1, entry2) => entry1.name.localeCompare(entry2.name));
110 │   });
111 │ 
112 ▶   manifest.sort((entry1, entry2) => {
113 │     // Ensure that labels that start with a `code` tag like `window.ng` are last
114 ▶     if (entry1.moduleLabel.startsWith('<')) {
115 ▶       return 1;
116 ▶     } else if (entry2.moduleLabel.startsWith('<')) {
117 ▶       return -1;
118 │     }
119 │ 
120 ▶     return entry1.moduleLabel.localeCompare(entry2.moduleLabel);
121 │   });
122 │ 
123 │   return manifest;
124 │ }
```

1. **94〜96 行目：moduleName が同じなら entries を足す**

   core は core\_docs（268）・blocks（5）・elements（3）の 3 つの JSON が 1 つになり、276 の API になります（7 節の「本物」）。足すだけで、同じ名前の API を 1 つにはしません。同じパッケージに同じ名前を 2 回書くと、manifest.json にも 2 つ残ります（7 節の「同じ名前」の場面）。
2. **98〜103 行目：初めてのパッケージ**

   101 行目：`moduleLabel` が無い JSON はパッケージ名をそのままラベルにします。ラベルは最初の JSON のものが残ります。
3. **108〜110 行目：API を名前で並べる**

   `localeCompare` なので大文字と小文字は並びでは隣どうしになります（`inject` と `Inject`）。2024-12-08 の cf27cbb1f81 で、アプリのナビが毎回並べていたのを、ここで 1 回並べる形に移しました。
4. **112〜121 行目：パッケージをラベルで並べる**

   114〜118 行目は「`<` で始まるラベルを最後に」という枝です。2024-08-13 の 6c2beba63d2 で core/global のラベルを `<code>global</code>` にしたときの枝ですが、そのあと 0c009077aff でラベルが `window.ng globals` に変わり、今は `<` で始まるラベルがありません。`window.ng globals` が最後に並ぶのは、120 行目で `w` が `@` より後ろだからです（7 節の「並び」の場面）。

## 6. 使う側：ルートとナビ

📄 `angular/adev/src/app/features/references/helpers/manifest.helper.ts` L15–38 （▶ の行: 15, 17, 20–21, 23, 25, 27, 30）

```ts
15 ▶ const manifest = API_MANIFEST_JSON as ApiManifest;
16 │ 
17 ▶ export function mapApiManifestToRoutes(): Route[] {
18 │   const apiRoutes: Route[] = [];
19 │ 
20 ▶   for (const packageEntry of manifest) {
21 ▶     for (const api of packageEntry.entries) {
22 │       apiRoutes.push({
23 ▶         path: getApiUrl(packageEntry, api.name),
24 │         loadComponent: () =>
25 ▶           import('./../api-reference-details-page/api-reference-details-page.component'),
26 │         resolve: {
27 ▶           docContent: contentResolver(`api/${getNormalizedFilename(packageEntry, api)}`),
28 │         },
29 │         data: {
30 ▶           label: api.name,
31 │           displaySecondaryNav: true,
32 │         },
33 │       });
34 │     }
35 │   }
36 │ 
37 │   return apiRoutes;
38 │ }
```

- 15 行目：アプリは manifest.json を import して、ビルドのときにアプリの中へ入れます。
- 20〜27 行目：API 1 つにルート 1 つです。ページの中身は 27 行目のファイル名の HTML（[第 10 回](10-apid-rendering.md)で作るもの）を読みます。

📄 `angular/adev/src/app/features/references/helpers/manifest.helper.ts` L59–74 （▶ の行: 60, 63–65, 72）

```ts
59 │ export function getApiUrl(packageEntry: ApiManifestPackage, apiName: string): string {
60 ▶   const packageName = packageEntry.normalizedModuleName
61 │     // packages like `angular_core` should be `core`
62 │     // packages like `angular_animation_browser` should be `animation/browser`
63 ▶     .replace('angular_', '')
64 ▶     .replaceAll('_', '/');
65 ▶   return `${PAGE_PREFIX.API}/${packageName}/${apiName}`;
66 │ }
67 │ 
68 │ function getNormalizedFilename(
69 │   manifestPackage: ApiManifestPackage,
70 │   entry: ApiManifestEntry,
71 │ ): string {
72 ▶   return `${manifestPackage.normalizedModuleName}_${entry.name}_${entry.type}.html`;
73 │ }
74 │ 
```

- 60〜65 行目：URL は `normalizedModuleName` から `angular_` を 1 つ消し、残りの `_` を `/` にした形です（`angular_core_testing` → `/api/core/testing/…`）。
- 72 行目：HTML のファイル名には entryType が入ります。本物の manifest.json で、同じパッケージの中で大文字と小文字だけ違う名前の組を数えると 20 組ありました（core の `inject` と `Inject`、`Version` と `VERSION` など）。大文字と小文字を区別しないディスクでも、種類が違うのでファイルがぶつかりません。
- manifest の `version` は、使う側（adev/src/app/features/references）では読まれていません。一覧のバッジとしぼり込み（api-reference-list.component.ts）は `apiItem.deprecated` などがあるかないかだけを見ます。版が出るのは API のページの方で、そこは[第 10 回](10-apid-rendering.md)の描画が Entry のタグから作ります。

## 7. デモ：本物の generateManifest を動かす

> **🧪 記録：manifest/generate\_manifest.mts（8576f161ae4）**
>
> 記録のスクリプトは、本物の generate\_manifest.mts を esbuild で束ね、小さな EntryCollection の配列を渡して、返ったマニフェストを index.mts の 24 行目と同じく JSON.stringify しました。「本物」の場面は、作業木で `//adev/src/assets:docs_api_manifest` を作った引数ファイルと manifest.json を数えたものです。
>
> （ボタンで動かすデモです。Markdown では説明だけを載せています。）

- 「印」：`docs-private` の `InternalThing` は消え、`ɵhelper` は残ります（ここで隠すのは印だけで、名前の `ɵ` は見ません）。`Legacy` は `"deprecated":{}`、つまり版が読めません。
- 「多重定義」：型の 1 つだけ deprecated の `partlyOld` は deprecated になりません。型の 1 つだけ developerPreview の `previewOnOne` は developerPreview になります（4 節の 2 つの読み方の違い）。
- 「同じ名前」：`@angular/demo-core` の 2 つの JSON がまとまり、`VERSION` が 2 つ並びます。
- 「本物」：deprecated の印は 123 個で、そのうち 25 個は版が読めませんでした。`ssr/node` の `CommonEngine` は「… Deprecated since v22.」と文の後ろに版があり、頭しか見ないので読めません。

📄 `記録のスクリプト（driver.mts と rec-ch9.mjs）`

```
import {generateManifest} from '~/angular-research/angular/adev/shared-docs/pipeline/api-gen/manifest/generate_manifest.mts';
const [, , json] = process.argv;
console.log(JSON.stringify(generateManifest(JSON.parse(json))));

// ---- rec-ch9.mjs ----
// 第 9 回の記録: 本物の generateManifest（manifest/generate_manifest.mts、8576f161ae4）に小さな EntryCollection を通す。
import {writeFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {dirname, join} from 'node:path';
const HERE = dirname(new URL(import.meta.url).pathname);
const tag = (name, comment = '') => ({name, comment});
const ent = (name, entryType, jsdocTags = [], extra = {}) => ({name, entryType, description: '', rawComment: '', jsdocTags, ...extra});
const sig = (name, jsdocTags) => ({name, entryType: 'function', description: '', rawComment: '', jsdocTags, params: [], returnType: 'void', generics: [], isNewType: false});
const col = (moduleName, moduleLabel, entries) => ({repo: 'angular/angular', moduleName, moduleLabel, normalizedModuleName: moduleName.replace('@', '').replace(/[\/]/g, '_'), entries, symbols: []});
const scenes = [
  {key: 'tags', label: '印（deprecated など）', input: [
    col('@angular/demo-router', '@angular/demo-router', [
      ent('navigate', 'function', [tag('publicApi', 'v17.1')]),
      ent('OldRouter', 'undecorated_class', [tag('deprecated', '19.0 Use `Router` instead.')]),
    ]),
    col('@angular/demo-core', '@angular/demo-core', [
      ent('signal', 'function', [tag('publicApi', '20.0'), tag('category', ' Signals ')]),
      ent('linkedSignal', 'function', [tag('developerPreview', 'since v19.0')]),
      ent('resource', 'function', [tag('experimental')]),
      ent('ɵhelper', 'function', []),
      ent('InternalThing', 'interface', [tag('docs-private')]),
      ent('Legacy', 'interface', [tag('deprecated', 'Use `Modern` instead. Deprecated as of 18.2')]),
    ]),
  ]},
  {key: 'overload', label: '多重定義の関数', input: [
    col('@angular/demo-core', '@angular/demo-core', [
      ent('partlyOld', 'function', [], {signatures: [sig('partlyOld', [tag('deprecated', '18.0')]), sig('partlyOld', [])], implementation: sig('partlyOld', [])}),
      ent('allOld', 'function', [], {signatures: [sig('allOld', [tag('deprecated', '18.0')]), sig('allOld', [tag('deprecated', '18.1')])], implementation: sig('allOld', [])}),
      ent('previewOnOne', 'function', [], {signatures: [sig('previewOnOne', [tag('developerPreview', '20.1')]), sig('previewOnOne', [])], implementation: sig('previewOnOne', [])}),
      ent('hiddenOnOne', 'function', [], {signatures: [sig('hiddenOnOne', [tag('docs-private')]), sig('hiddenOnOne', [])], implementation: sig('hiddenOnOne', [])}),
    ]),
  ]},
  {key: 'dup', label: '同じ名前・同じパッケージ', input: [
    col('@angular/demo-core', '@angular/demo-core', [ent('Version', 'undecorated_class'), ent('VERSION', 'constant')]),
    col('@angular/demo-forms', '@angular/demo-forms', [ent('VERSION', 'constant'), ent('Validators', 'undecorated_class')]),
    col('@angular/demo-core', '@angular/demo-core', [ent('VERSION', 'constant', [tag('publicApi')]), ent('inject', 'function'), ent('Inject', 'decorator')]),
  ]},
  {key: 'sort', label: 'パッケージの並び', input: [
    col('@angular/demo-core/globals', 'window.ng globals', [ent('getComponent', 'function')]),
    col('@angular/demo-upgrade', '<code>upgrade</code>', [ent('UpgradeModule', 'ng_module')]),
    col('@angular/demo-core', '@angular/demo-core', [ent('signal', 'function')]),
    col('@angular/demo-animations', '@angular/demo-animations', [ent('animate', 'function')]),
  ]},
];
const out = scenes.map((s) => ({...s, output: JSON.parse(execFileSync('node', [join(HERE, 'driver.mjs'), JSON.stringify(s.input)], {encoding: 'utf8'}))}));
writeFileSync(join(HERE, 'ch9-record.json'), JSON.stringify(out, null, 2));
for (const s of out) console.log('==', s.key, JSON.stringify(s.output, null, 0));

```

## テストと直し方

- spec は manifest/test/manifest.spec.mts の `describe('api manifest generation')` の 8 つの it です（14・85・139・186・229・290・351・407 行目）。複数のパッケージ・同じ名前の別パッケージ・同じパッケージのまとめ・deprecated・多重定義の 2 つ・developerPreview と experimental を固めています。
- 固めていないもの：版の読み取り（spec の印はどれも comment が空なので、全部 `version: undefined`）、隠す印、パッケージの並び、同じパッケージの同じ名前。

📄 `angular/adev/shared-docs/pipeline/api-gen/manifest/test/manifest.spec.mts` L351–387 （▶ の行: 351, 357, 365, 381）

```ts
351 ▶   it("should mark a fn as deprecated if there's one w/ the same name in another collection", () => {
352 │     const manifest = generateManifest([
353 │       {
354 │         repo: 'angular/core',
355 │         moduleName: '@angular/core',
356 │         entries: [
357 ▶           entry({name: 'save', entryType: EntryType.Function, jsdocTags: jsdocTags('deprecated')}),
358 │         ],
359 │         normalizedModuleName: 'angular_core',
360 │         moduleLabel: 'core',
361 │       },
362 │       {
363 │         repo: 'angular/more',
364 │         moduleName: '@angular/more',
365 ▶         entries: [entry({name: 'save', entryType: EntryType.Function})],
366 │         normalizedModuleName: 'angular_more',
367 │         moduleLabel: 'more',
368 │       },
369 │     ]);
370 │ 
371 │     expect(manifest).toEqual([
372 │       {
373 │         moduleName: '@angular/core',
374 │         moduleLabel: 'core',
375 │         normalizedModuleName: 'angular_core',
376 │         entries: [
377 │           {
378 │             name: 'save',
379 │             type: EntryType.Function,
380 │             developerPreview: undefined,
381 ▶             deprecated: {version: undefined},
382 │             experimental: undefined,
383 │             stable: undefined,
384 │             category: undefined,
385 │           },
386 │         ],
387 │       },
```

351 行目の it の名前は「別のパッケージに同じ名前の deprecated があれば deprecated にする」と読めますが、中身（357・365・381 行目）は「core の `save` だけ deprecated で、more の `save` は deprecated にならない」ことを確かめています。名前と中身が合っていません。

📄 `ターミナル（8576f161ae4 の作業木で実行）`

```
cd <作業木>   # 8576f161ae4、pnpm install 済み
pnpm bazel test //adev/shared-docs/pipeline/api-gen/manifest/test:unit_tests \
  --nocache_test_results --test_output=all
pnpm bazel build //adev/src/assets:docs_api_manifest --jobs=2   # 7 節の「本物」
```

📄 `出力（抜粋。2026-12-06 に実行）`

```
8 specs, 0 failures
//adev/shared-docs/pipeline/api-gen/manifest/test:unit_tests             PASSED in 1.6s
（dist/bin/adev/src/assets/manifest.json：48 パッケージ、1140 の API、84935 バイト）
```

1. **版を文のどこからでも読むなら**

   getTagSinceVersion の正規表現の頭の `^` をやめ、「since」「as of」などの言葉を必須にして文の中から探す形にします。spec は「`Use X instead. Deprecated since v22.`」の comment に `{version: '22'}` を期待する it を、186 行目の it の隣に足します。
2. **使われない枝を片付けるなら**

   114〜118 行目を消し、「`window.ng globals` が最後」を確かめる it を足します（並びは 120 行目だけで決まります）。

## 聞かれそうな質問

**Q. API の JSON を 1 つ足したら、manifest にも出ますか。**

packages/BUILD.bazel の `docs_extracted_apis`（101〜134 行目の並び）に足したときだけ出ます。抽出のルールを作っただけでは、1 節の 122〜129 行目の入力に入りません。

**Q. 型の 1 つだけを deprecated にした関数は、一覧で deprecated になりますか。**

なりません。deprecated は 37〜41 行目で全部の型に印があるときだけ付きます。

**Q. moduleLabel は何に使いますか。**

ナビと一覧の見出しです（パッケージの並びも 120 行目でこの文字で決まります）。URL とファイル名は `normalizedModuleName` から作ります。

**Q. manifest.json の version は画面のどこに出ますか。**

8576f161ae4 の adev のアプリでは読まれていません。一覧が見るのは印があるかないかだけです。

**Q. 同じパッケージで同じ名前の API が 2 つあるとどうなりますか。**

94〜96 行目は足すだけなので 2 つ残り、manifest.helper.ts の 20〜27 行目で同じ path のルートが 2 つできます。本物の manifest.json には、そういう組はありませんでした。

## 読み終えて

- manifest.json は 50 個の EntryCollection から 1 回のアクションで作る、パッケージごとの API の名前と状態の表。
- deprecated と隠す印は全部の型に付いたときだけ、ほかの印はどこか 1 つに付いていれば Entry に付く。
- 同じ moduleName の JSON は entries を足してまとめ、名前の重なりは見ない。
- 版は印の文の頭からしか読めず、本物では deprecated の 123 個のうち 25 個が読めない。アプリは今その版を使わない。

---

← 前: [コード例の差し込み：interpolate\_code\_examples](08-apid-code-examples.md)  
次: [HTML への描画：rendering の入口と Renderable](10-apid-rendering.md) →
