[目次](../README.md) › [ng new と ng generate の schematic を読む：@schematics/angular の作る側](README.md) › 第 4 回 / 全 12 回

# ライブラリを作る schematic：library

> library/index.ts・files/\*：ng-packagr の設定、tsconfig の paths と references、public-api.ts、ワークスペースへの build と test の target の追加、最初のコンポーネント（NgModule なら module も）の生成。

angular/angular-cli · 読了 約 11 分 · 中核 · [サイトで読む（デモが動きます）](https://angular-deep-dive-cyan.vercel.app/chapter/sgen-library)

---

この章で分かること：`ng generate library my-lib` が、ライブラリのフォルダと名前をどう決め、`ng-package.json`・`package.json`・`public-api.ts`・2 つの tsconfig をどの雛形から作り、根の `tsconfig.json` に `paths` と `references` を、`angular.json` に `build`（ng-packagr）と `test` を足すかです。最後に `component`（NgModule なら `module` も）の schematic を呼んで最初のコンポーネントを作ります。サービスは作りません。

読む対象は angular-cli（44129f66a3）の `packages/schematics/angular/library/` の `index.ts`（223 行）・`schema.json`・`files/` です。`build` の target の 104〜109 行目と `tsconfig.lib.prod.json` の雛形は[リンカーの章](../cli/06-cli-linker.md)（`compilationMode: "partial"` の意味）、ng-packagr の builder の中は[unit-test と ng-packagr の builder の章](../bld/08-bld-unit-test-packagr.md)です。

1. [1. ng new の schematic](01-sgen-ng-new.md)
2. [2. アプリを作る schematic](02-sgen-application.md)
3. [3. アプリの雛形](03-sgen-application-files.md)
4. **4. ライブラリを作る schematic**（この章）
5. [5. ng generate の小さな schematic](05-sgen-small-generators.md)
6. [6. NgModule の schematic](06-sgen-module.md)
7. [7. サーバーの入口を足す schematic](07-sgen-server.md)
8. [8. SSR を足す schematic](08-sgen-ssr.md)
9. [9. app-shell の schematic](09-sgen-app-shell.md)
10. [10. 設定を足す schematic](10-sgen-config.md)
11. [11. web-worker・service-worker・ai-config](11-sgen-workers-ai.md)
12. [12. spec と issue](12-sgen-tests-issues.md)

> [!NOTE]
> **ポイント**
>
> `library` の `index.ts` と雛形は 44129f66a3 と記録に使った 22.2.7 で同じで、`schema.json` の `entryFile` の説明文だけが違います（1 節）。origin/main は 263130530c（2026-11-03）で、この schematic を `@angular/build:library` の builder と新しい `entry-point` の schematic に作り替えています（「聞かれそうな質問」の最後）。この章は 22.2.x の形を読みます。

## 1. schema.json：entryFile と tsconfig

📄 `angular-cli/packages/schematics/angular/library/schema.json` L19–31 （▶ の行: 21–23, 29）

```json
19 │     "entryFile": {
20 │       "type": "string",
21 ▶       "format": "path",
22 ▶       "description": "The path to the library's public API file, relative to the workspace root. This file defines what parts of the library are accessible to applications that import it.",
23 ▶       "default": "public-api"
24 │     },
25 │     "prefix": {
26 │       "type": "string",
27 │       "format": "html-selector",
28 │       "description": "A prefix to be added to the selectors of components generated within this library. For example, if the prefix is `my-lib` and you generate a component named `my-component`, the selector will be `my-lib-my-component`.",
29 ▶       "default": "lib",
30 │       "alias": "p"
31 │     },
```

📄 `angular-cli/packages/schematics/angular/library/schema.json` L42–62 （▶ の行: 44–45, 49, 54, 61）

```json
42 │     "skipTsConfig": {
43 │       "type": "boolean",
44 ▶       "default": false,
45 ▶       "description": "Do not update the workspace `tsconfig.json` file to add a path mapping for the new library. The path mapping is needed to use the library in an application, but can be disabled here to simplify development."
46 │     },
47 │     "projectRoot": {
48 │       "type": "string",
49 ▶       "description": "The root directory for the new library, relative to the workspace root. If not specified, the library will be created in a subfolder within the `projects` directory, using the library's name."
50 │     },
51 │     "standalone": {
52 │       "description": "Create a library that utilizes the standalone API, eliminating the need for NgModules. This can simplify the structure of your library and its usage in applications.",
53 │       "type": "boolean",
54 ▶       "default": true,
55 │       "x-user-analytics": "ep.ng_standalone"
56 │     },
57 │     "testRunner": {
58 │       "description": "The unit testing runner to use.",
59 │       "type": "string",
60 │       "enum": ["vitest", "karma"],
61 ▶       "default": "vitest"
62 │     }
```

22 行目の説明は「ワークスペースの根から見た公開 API のファイルのパス」ですが、雛形は 4 節の `ng-package.json` の 5 行目で `src/<entryFile>.ts`、ファイル名も `src/__entryFile__.ts` で、実際は「`src` の下の、`.ts` を付けない名前」です。記録の `--entry-file=index` の回は `projects/my-lib/src/index.ts` ができました。この説明文は main の 0608ebf899（2026-10-16）で「The name of the library's public API file, without the `.ts` extension, created in the library's `src` directory」に直り、22.2.7 の `schema.json` もその文です。45 行目の `skipTsConfig` の説明は `paths` だけを書いていますが、5 節の後半の 187〜193 行目のとおり `references` も足さなくなります（記録の `--skip-ts-config` の回は `tsconfig.json` が変わらない）。

## 2. 名前・フォルダ・出力先

📄 `angular-cli/packages/schematics/angular/library/index.ts` L137–163 （▶ の行: 139, 142–145, 149, 151–153, 156–159, 161–162）

```ts
137 │ export default function (options: LibraryOptions): Rule {
138 │   return async (host: Tree) => {
139 ▶     const prefix = options.prefix;
140 │ 
141 │     // If scoped project (i.e. "@foo/bar"), convert projectDir to "foo/bar".
142 ▶     const packageName = options.name;
143 ▶     if (/^@.*\/.*/.test(options.name)) {
144 ▶       const [, name] = options.name.split('/');
145 ▶       options.name = name;
146 │     }
147 │ 
148 │     const workspace = await getWorkspace(host);
149 ▶     const newProjectRoot = (workspace.extensions.newProjectRoot as string | undefined) || '';
150 │ 
151 ▶     let folderName = packageName.startsWith('@') ? packageName.slice(1) : packageName;
152 ▶     if (/[A-Z]/.test(folderName)) {
153 ▶       folderName = strings.dasherize(folderName);
154 │     }
155 │ 
156 ▶     const libDir =
157 ▶       options.projectRoot !== undefined
158 ▶         ? join(options.projectRoot)
159 ▶         : join(newProjectRoot, folderName);
160 │ 
161 ▶     const distRoot = `dist/${folderName}`;
162 ▶     const sourceDir = `${libDir}/src/lib`;
163 │ 
```

1. **142〜146 行目 2 つの名前**

   `packageName` は書いたままの名前（`@acme/ui`）、`options.name` はスコープを外した後ろ（`ui`）に書き換えます。前者は `angular.json` の key・`paths` の key・`package.json` の `name`、後者はクラスとファイルの名前になります。
2. **151〜154 行目 フォルダ名**

   application と同じく `@` を落とし、大文字があれば `dasherize`（`MyLib` → `my-lib`）。
3. **156〜159 行目 libDir**

   `projectRoot` が無ければ `projects/<フォルダ名>`。
4. **161 行目 distRoot**

   ビルドの出力先は `dist/<フォルダ名>`。`paths` と `ng-package.json` の `dest` がこれを指します。
5. **162 行目 sourceDir**

   最初のコンポーネントの置き場は `src/lib`。

📄 `angular-cli/packages/schematics/angular/library/index.ts` L164–182 （▶ の行: 164–165, 167–168, 170–171, 173–174, 176, 178, 181）

```ts
164 ▶     const templateSource = apply(url('./files'), [
165 ▶       applyTemplates({
166 │         ...strings,
167 ▶         ...options,
168 ▶         packageName,
169 │         libDir,
170 ▶         distRoot,
171 ▶         relativePathToWorkspaceRoot: relativePathToWorkspaceRoot(libDir),
172 │         prefix,
173 ▶         angularLatestVersion: latestVersions.Angular.replace(/~|\^/, ''),
174 ▶         tsLibLatestVersion: latestVersions['tslib'].replace(/~|\^/, ''),
175 │         folderName,
176 ▶         testTypesPackage: options.testRunner === TestRunner.Vitest ? 'vitest/globals' : 'jasmine',
177 │       }),
178 ▶       move(libDir),
179 │     ]);
180 │ 
181 ▶     const hasZoneDependency = getDependency(host, 'zone.js') !== null;
182 │ 
```

164〜179 行目で `files/` の全部に雛形を当てて `libDir` へ動かします。application と違い filter が無く、7 つの雛形がいつも全部できます（`README.md`・`ng-package.json`・`package.json`・`src/<entryFile>.ts`・3 つの tsconfig）。173〜174 行目、`package.json` の版は `latestVersions` から `~` と `^` を外した数字、176 行目はテストの型の名前です。181 行目、`zone.js` が**ワークスペースの**`package.json` にあるかを、Karma の polyfills のために読んでおきます（5 節）。

## 3. Rule の並び

📄 `angular-cli/packages/schematics/angular/library/index.ts` L183–205 （▶ の行: 184–188, 190–192, 194, 196–198, 200, 204）

```ts
183 │     return chain([
184 ▶       mergeWith(templateSource),
185 ▶       addLibToWorkspaceFile(options, libDir, packageName, hasZoneDependency),
186 ▶       options.skipPackageJson ? noop() : addDependenciesToPackageJson(options),
187 ▶       options.skipTsConfig ? noop() : updateTsConfig(packageName, './' + distRoot),
188 ▶       options.skipTsConfig
189 │         ? noop()
190 ▶         : addTsProjectReference(
191 ▶             './' + join(libDir, 'tsconfig.lib.json'),
192 ▶             './' + join(libDir, 'tsconfig.spec.json'),
193 │           ),
194 ▶       options.standalone
195 │         ? noop()
196 ▶         : schematic('module', {
197 ▶             name: options.name,
198 ▶             commonModule: false,
199 │             flat: true,
200 ▶             path: sourceDir,
201 │             project: packageName,
202 │             // Explicitly set the `typeSeparator` this also ensures that the generated files are valid even if the `module` schematic
203 │             // inherits its `typeSeparator` from the workspace.
204 ▶             typeSeparator: '-',
205 │           }),
```

📄 `angular-cli/packages/schematics/angular/library/index.ts` L206–223 （▶ の行: 206–210, 213–214, 219）

```ts
206 ▶       schematic('component', {
207 ▶         name: options.name,
208 ▶         selector: `${prefix}-${options.name}`,
209 ▶         inlineStyle: true,
210 ▶         inlineTemplate: true,
211 │         flat: true,
212 │         path: sourceDir,
213 ▶         export: true,
214 ▶         standalone: options.standalone,
215 │         project: packageName,
216 │         // Explicitly set an empty `type` since it doesn't necessarily make sense in a library.
217 │         // This also ensures that the generated files are valid even if the `component` schematic
218 │         // inherits its `type` from the workspace.
219 ▶         type: '',
220 │       }),
221 │     ]);
222 │   };
223 │ }
```

- `mergeWith(templateSource)` — 184 行目 — *7 つの雛形（4 節）*
- `addLibToWorkspaceFile` — 185 行目 — *angular.json に build と test（5 節）*
- `addDependenciesToPackageJson` — 186 行目 — *ng-packagr・tslib・runner（5 節）*
- `updateTsConfig` — 187 行目 — *`paths`（5 節）*
- `addTsProjectReference` — 188〜193 行目 — *`references`（5 節）*
- `schematic('module', ...)` — 194〜205 行目 — *NgModule のときだけ。`commonModule: false`・`typeSeparator: '-'`*
- `schematic('component', ...)` — 206〜220 行目 — *インラインの 2 つ・`export: true`・`type: ''`*

208 行目のセレクタは `${prefix}-${options.name}` で、`dasherize` しません。記録の「名前が MyLib」の回は `selector: 'lib-MyLib'` でした（`ng g component MyCard` は `app-my-card`）。213 行目の `export: true` は、NgModule のとき module の `exports` にも足させる指定です（standalone では何もしません）。216〜219 行目のコメントのとおり、`type: ''` でワークスペースの `component` の既定の `type` を打ち消します（661609e3e5、2025-04-07）。

## 4. 雛形：ng-package.json・package.json・公開 API・tsconfig

📄 `angular-cli/packages/schematics/angular/library/files/ng-package.json.template` L1–7 （▶ の行: 2–3, 5）

```
1 │ {
2 ▶   "$schema": "<%= relativePathToWorkspaceRoot %>/node_modules/ng-packagr/ng-package.schema.json",
3 ▶   "dest": "<%= relativePathToWorkspaceRoot %>/<%= distRoot %>",
4 │   "lib": {
5 ▶     "entryFile": "src/<%= entryFile %>.ts"
6 │   }
7 │ }
```

📄 `angular-cli/packages/schematics/angular/library/files/package.json.template` L1–12 （▶ の行: 2, 5–6, 9, 11）

```
 1 │ {
 2 ▶   "name": "<%= dasherize(packageName) %>",
 3 │   "version": "0.0.1",
 4 │   "peerDependencies": {
 5 ▶     "@angular/common": "^<%= angularLatestVersion %>",
 6 ▶     "@angular/core": "^<%= angularLatestVersion %>"
 7 │   },
 8 │   "dependencies": {
 9 ▶     "tslib": "^<%= tsLibLatestVersion %>"
10 │   },
11 ▶   "sideEffects": false
12 │ }
```

📄 `angular-cli/packages/schematics/angular/library/files/src/__entryFile__.ts.template` L1–6 （▶ の行: 5–6）

```
1 │ /*
2 │  * Public API Surface of <%= dasherize(name) %>
3 │  */
4 │ 
5 ▶ export * from './lib/<%= dasherize(name) %>';<% if (!standalone) { %>
6 ▶ export * from './lib/<%= dasherize(name) %>-module';<% } %>
```

📄 `angular-cli/packages/schematics/angular/library/files/tsconfig.lib.json.template` L1–17 （▶ の行: 4, 6–9, 15）

```
 1 │ /* To learn more about Typescript configuration file: https://www.typescriptlang.org/docs/handbook/tsconfig-json.html. */
 2 │ /* To learn more about Angular compiler options: https://angular.dev/reference/configs/angular-compiler-options. */
 3 │ {
 4 ▶   "extends": "<%= relativePathToWorkspaceRoot %>/tsconfig.json",
 5 │   "compilerOptions": {
 6 ▶     "outDir": "<%= relativePathToWorkspaceRoot %>/out-tsc/lib",
 7 ▶     "declaration": true,
 8 ▶     "declarationMap": true,
 9 ▶     "types": []
10 │   },
11 │   "include": [
12 │     "src/**/*.ts"
13 │   ],
14 │   "exclude": [
15 ▶     "**/*.spec.ts"
16 │   ]
17 │ }
```

📄 `angular-cli/packages/schematics/angular/library/files/tsconfig.spec.json.template` L1–15 （▶ の行: 8, 13）

```
 1 │ /* To learn more about Typescript configuration file: https://www.typescriptlang.org/docs/handbook/tsconfig-json.html. */
 2 │ /* To learn more about Angular compiler options: https://angular.dev/reference/configs/angular-compiler-options. */
 3 │ {
 4 │   "extends": "<%= relativePathToWorkspaceRoot %>/tsconfig.json",
 5 │   "compilerOptions": {
 6 │     "outDir": "<%= relativePathToWorkspaceRoot %>/out-tsc/spec",
 7 │     "types": [
 8 ▶       "<%= testTypesPackage %>"
 9 │     ]
10 │   },
11 │   "include": [
12 │     "src/**/*.d.ts",
13 ▶     "src/**/*<% if (standalone) { %>.spec<% } %>.ts"
14 │   ]
15 │ }
```

`ng-package.json` は 2〜3 行目で `libDir` から根へ戻る相対パス（`projects/acme/ui` なら `../../..`）を使い、出力を `dist/acme/ui` に、5 行目で入口を `src/public-api.ts` にします。ライブラリの `package.json` は 2 行目で `dasherize(packageName)`、5〜6 行目で Angular を `peerDependencies`（`^22.2.0`）、9 行目で `tslib`、11 行目で `sideEffects: false`。公開 API の 5 行目は `export * from './lib/<name>'` で、NgModule なら 6 行目で module も出します。`tsconfig.lib.json` は 7〜8 行目で型定義と map を出し、15 行目で spec を外します。`tsconfig.spec.json` の 13 行目は application と同じく standalone で `.spec` を付けるかが変わります。

## 5. angular.json・package.json・tsconfig.json に足すもの

### angular.json の target と package.json の依存

📄 `angular-cli/packages/schematics/angular/library/index.ts` L91–103 （▶ の行: 98–103）

```ts
 91 │ function addLibToWorkspaceFile(
 92 │   options: LibraryOptions,
 93 │   projectRoot: string,
 94 │   projectName: string,
 95 │   hasZoneDependency: boolean,
 96 │ ): Rule {
 97 │   return updateWorkspace((workspace) => {
 98 ▶     workspace.projects.add({
 99 ▶       name: projectName,
100 ▶       root: projectRoot,
101 ▶       sourceRoot: `${projectRoot}/src`,
102 ▶       projectType: ProjectType.Library,
103 ▶       prefix: options.prefix,
```

📄 `angular-cli/packages/schematics/angular/library/index.ts` L110–135 （▶ の行: 110, 113, 117–118, 120, 122, 126, 128–129）

```ts
110 ▶               tsConfig: `${projectRoot}/tsconfig.lib.prod.json`,
111 │             },
112 │             development: {
113 ▶               tsConfig: `${projectRoot}/tsconfig.lib.json`,
114 │             },
115 │           },
116 │         },
117 ▶         test:
118 ▶           options.testRunner === TestRunner.Vitest
119 │             ? {
120 ▶                 builder: Builders.BuildUnitTest,
121 │                 options: {
122 ▶                   tsConfig: `${projectRoot}/tsconfig.spec.json`,
123 │                 },
124 │               }
125 │             : {
126 ▶                 builder: Builders.BuildKarma,
127 │                 options: {
128 ▶                   tsConfig: `${projectRoot}/tsconfig.spec.json`,
129 ▶                   polyfills: hasZoneDependency ? ['zone.js', 'zone.js/testing'] : undefined,
130 │                 },
131 │               },
132 │       },
133 │     });
134 │   });
135 │ }
```

`build` は `@angular/build:ng-packagr` で、`production`（既定）が `tsconfig.lib.prod.json`、`development` が 113 行目の `tsconfig.lib.json` です（104〜109 行目は[リンカーの章](../cli/06-cli-linker.md)で引用）。`test` は 118 行目、Vitest なら `@angular/build:unit-test` で options に `tsConfig` を書きます。Karma なら 126 行目で `@angular/build:karma`、129 行目で 2 節の 181 行目の結果から polyfills を決めます。application の Karma は `unit-test` の builder に `runner: "karma"` でした（[第 2 回](02-sgen-application.md)の 4 節）。同じ `--test-runner=karma` でも、アプリとライブラリで builder が違います。2ffc527b1b（2025-10-20、Vitest を既定にしたコミット）は、application・ng-new・library の 3 つで Karma を「`@angular/build:karma`」にしました。そのあと 430dad515a（2025-10-30、「align Karma project generation with unified unit-test builder」）が application だけを `unit-test` の builder と `runner: 'karma'` に変え（変えたファイルは application・ng-new の spec と e2e で、library は入っていない）、library は今の形のままです。

📄 `angular-cli/packages/schematics/angular/library/index.ts` L38–56 （▶ の行: 39–42, 52–54）

```ts
38 │ const LIBRARY_DEV_DEPENDENCIES = [
39 ▶   { name: '@angular/compiler-cli', version: latestVersions.Angular },
40 ▶   { name: '@angular/build', version: latestVersions.AngularBuild },
41 ▶   { name: 'ng-packagr', version: latestVersions.NgPackagr },
42 ▶   { name: 'typescript', version: latestVersions['typescript'] },
43 │ ];
44 │ 
45 │ function updateTsConfig(packageName: string, ...paths: string[]) {
46 │   return (host: Tree) => {
47 │     if (!host.exists('tsconfig.json')) {
48 │       return host;
49 │     }
50 │ 
51 │     const file = new JSONFile(host, 'tsconfig.json');
52 ▶     const jsonPath = ['compilerOptions', 'paths', packageName];
53 ▶     const value = file.get(jsonPath);
54 ▶     file.modify(jsonPath, Array.isArray(value) ? [...value, ...paths] : paths);
55 │   };
56 │ }
```

📄 `angular-cli/packages/schematics/angular/library/index.ts` L73–89 （▶ の行: 75, 78–79, 82–84）

```ts
73 │ function addDependenciesToPackageJson({ skipInstall, testRunner }: LibraryOptions): Rule {
74 │   return chain([
75 ▶     ...LIBRARY_DEV_DEPENDENCIES.map((dependency) =>
76 │       addDependency(dependency.name, dependency.version, {
77 │         type: DependencyType.Dev,
78 ▶         existing: ExistingBehavior.Skip,
79 ▶         install: skipInstall ? InstallBehavior.None : InstallBehavior.Auto,
80 │       }),
81 │     ),
82 ▶     ...addTestRunnerDependencies(testRunner, !!skipInstall),
83 ▶     addDependency('tslib', latestVersions['tslib'], {
84 ▶       type: DependencyType.Default,
85 │       existing: ExistingBehavior.Skip,
86 │       install: skipInstall ? InstallBehavior.None : InstallBehavior.Auto,
87 │     }),
88 │   ]);
89 │ }
```

依存は 38〜43 行目の 4 つ（application より `ng-packagr` が多い）と、82 行目の runner の依存、83〜87 行目の `tslib`（`dependencies`）で、どれも「無ければ足す」です。記録の既定の回で根の `package.json` に足されたのは `@angular/build`・`ng-packagr`・`vitest`・`jsdom` で、2 つ目のライブラリの回は 1 つも足されず、task も積まれませんでした。

### 根の tsconfig.json：paths と references

📄 `angular-cli/packages/schematics/angular/library/index.ts` L58–71 （▶ の行: 60, 64, 67, 69）

```ts
58 │ function addTsProjectReference(...paths: string[]) {
59 │   return (host: Tree) => {
60 ▶     if (!host.exists('tsconfig.json')) {
61 │       return host;
62 │     }
63 │ 
64 ▶     const newReferences = paths.map((path) => ({ path }));
65 │ 
66 │     const file = new JSONFile(host, 'tsconfig.json');
67 ▶     const jsonPath = ['references'];
68 │     const value = file.get(jsonPath);
69 ▶     file.modify(jsonPath, Array.isArray(value) ? [...value, ...newReferences] : newReferences);
70 │   };
71 │ }
```

45〜56 行目の `updateTsConfig` は `compilerOptions.paths[packageName]` に `./dist/my-lib` を足します（既にあれば後ろに足す）。アプリから `import { MyLib } from 'my-lib'` と書くと、ソースではなく**ビルドした出力**を読みます。だからライブラリを使う前に `ng build my-lib` が要ります。58〜71 行目は `references` に `tsconfig.lib.json` と `tsconfig.spec.json` を足します。どちらも 47・60 行目で、根に `tsconfig.json` が無ければ何もしません。

`paths` の key は `packageName` そのもので、ライブラリの `package.json` の `name` は `dasherize(packageName)` です。記録の「名前が MyLib」の回は、`paths` の key が `MyLib`、`package.json` の `name` が `my-lib` で食い違いました（アプリは `'MyLib'` と書けば読めるが、公開したパッケージの名前は `my-lib`）。main の `entry-point` の schematic は `paths` の key をライブラリの `package.json` の `name` から取るので、この食い違いは起きません。

## 6. デモ：ライブラリを足した Tree

> **🧪 DEMO — library を足したときのファイルと差（記録）**
>
> 手元の記録のスクリプトが、`workspace` の schematic で作った空のワークスペースに `@schematics/angular` 22.2.7 の `library` を 13 通り走らせた記録です。「exportDefault: true」の 2 つの回は、CLI が入れ子の schematic にも `angular.json` の既定を当てる変換を runner の検証の前に足して真似ています。「2 つ目のライブラリ」は既定の回の Tree の上で `other-lib` を足した回です。
>
> `ng g library my-lib` — task: node-package
>
> ▶ [このデモはサイトで動かせます](https://angular-deep-dive-cyan.vercel.app/chapter/sgen-library)

「--standalone=false と exportDefault: true」の回の `my-lib-module.ts` は `import { MyLib } from './my-lib'` ですが、`my-lib.ts` は `export default class MyLib` です。手元でこの 2 つのファイルを `ngc`（`@angular/compiler-cli` 22.2.6、`strict`）に通すと `TS2614: Module '"./my-lib"' has no exported member 'MyLib'` で止まりました。standalone の回でも、`public-api.ts` の `export * from './lib/my-lib'` は default を再び出さないので、ライブラリの公開 API にコンポーネントが出ません。206〜220 行目は `type: ''` は渡しますが `exportDefault: false` を渡していないからです（`module --route` の同じ形は 02a067813b で直りました。[第 6 回](06-sgen-module.md)）。main の `entry-point` は `exportDefault: false` を渡しています。

## テストと直し方

spec は `library/index_spec.ts`（`describe('Library Schematic')` 21 行目、it 35 個）です。

| 約束 | it（行） |
| --- | --- |
| 作られるファイル・standalone のコンポーネント | 45・63・68 行目 |
| projectRoot | `describe('custom projectRoot')` 74 行目、84・106 行目 |
| ライブラリの package.json・ng-package.json・entryFile | 118〜163 行目 |
| prefix、zone.js が無いとき polyfills を書かない | 182・189・197 行目 |
| pascalCase の名前（root と ファイル名だけを見る） | 204 行目 |
| 依存 | `describe('update package.json')` 216 行目 |
| paths と references | `describe('update tsconfig.json')` 264 行目、265〜310 行目 |
| scoped・dasherize・newProjectRoot が空 | 334・356・376 行目 |
| builder（development・ng-packagr・unit-test） | 396・403・410・417 行目 |
| NgModule で exports に入る | `describe('standalone=false')` 428 行目、431・442 行目 |

📄 `走らせたコマンドと結果（../angular-cli、44129f66a3）`

```
cd ~/angular-research/angular-cli   # 44129f66a3
pnpm bazel test //packages/schematics/angular:test --nocache_test_results --test_output=errors \
  '--test_arg=--filter=^Library Schematic'
# test.log: Ran 35 of 863 specs / 35 specs, 0 failures
//packages/schematics/angular:test                                       PASSED
```

204 行目の it は `root` とファイル名だけを見ていて、セレクタと `paths` の key は見ていません。22.2.x で直すなら `library/index.ts` の 208 行目を `strings.dasherize(options.name)` に、206〜220 行目に `exportDefault: false` を足し、204 行目の隣に「セレクタが `lib-pascal-cased-name`」、`describe('standalone=false')` に「`exportDefault` を既定にしたワークスペースでも名前付きの export」の it を足す形です。ただし後者は `SchematicTestRunner` が `angular.json` の既定を入れ子の schematic に当てないので、`component` に渡る options を確かめる形になります（第 2 回と同じ事情）。

## 聞かれそうな質問

**Q. ライブラリを作るとサービスも作られますか？**

作られません。3 節の Rule の並びで別の schematic を呼ぶのは 194〜205 行目の `module`（NgModule のときだけ）と 206〜220 行目の `component` だけで、記録のどの回にも service のファイルはありません。

**Q. `@acme/ui` を作ると、どこにどの名前が入りますか？**

`angular.json` の key と `paths` の key は `@acme/ui`、フォルダは `projects/acme/ui`、出力は `dist/acme/ui`、クラスとファイルは `Ui`・`ui.ts`、セレクタは `lib-ui` です（142〜146・151〜161・208 行目）。

**Q. アプリからライブラリを import すると、ソースを読みますか？**

読みません。`paths` は `./dist/<フォルダ名>` を指すので（187 行目）、`ng build <lib>` で出力を作ってから読みます。

**Q. `--test-runner=karma` のライブラリはどの builder でテストしますか？**

126 行目の `@angular/build:karma` です。application の Karma（`unit-test` の builder に `runner: "karma"`）とは違います。

**Q. main ではこの schematic はどう変わりましたか？**

263130530c で `build` の builder が `@angular/build:library` になり、`ng-package.json`・`tsconfig.lib.prod.json`・`ng-packagr` の依存が無くなり、公開 API とコンポーネントは新しい `entry-point` の schematic が作ります（セレクタは dasherize、`exportDefault: false`、`paths` の key はライブラリの `package.json` の `name`）。

## 読み終えて

- 名前は 2 つ：`packageName`（angular.json・paths・package.json）と、スコープを外した `options.name`（クラス・ファイル）。
- 雛形は filter 無しで 7 つ全部。出力先は `dist/<フォルダ名>` で、`paths` と `ng-package.json` がそこを指す。
- Karma のテストは library だけ `@angular/build:karma`。
- 22.2.x では、大文字の名前でセレクタと `paths` がそろわず、`exportDefault` の既定で公開 API が空になる。main の entry-point では起きない。

---

← 前: [アプリの雛形：application/files を読む](03-sgen-application-files.md)  
次: [ng generate の小さな schematic：directive・pipe・service・guard ほか](05-sgen-small-generators.md) →
