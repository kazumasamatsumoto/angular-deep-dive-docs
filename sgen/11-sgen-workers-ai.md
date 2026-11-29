[目次](../README.md) › [ng new と ng generate の schematic を読む：@schematics/angular の作る側](README.md) › 第 11 回 / 全 12 回

# web-worker・service-worker・ai-config の schematic

> web-worker/index.ts・service-worker/index.ts・ai-config/index.ts：worker のファイルと共有の tsconfig と隣のファイルへのコード、NgModule の ServiceWorkerModule と使われない target の option、AI のツールごとの指示のファイルと MCP サーバーの設定。

angular/angular-cli · 読了 約 11 分 · 中核 · [サイトで読む（デモが動きます）](https://angular-deep-dive-cyan.vercel.app/chapter/sgen-workers-ai)

---

この章で分かること: 3 つの schematic が足すファイルと書き換えです。`web-worker` は `<name>.worker.ts` と、プロジェクトに 1 つの `tsconfig.worker.json` を作り、angular.json に `webWorkerTsConfig` を書き、同じ名前で始まる隣のファイルの末尾にワーカーを起こすコードを足します。`service-worker` は NgModule のアプリでは `ServiceWorkerModule.register(…)` を `imports` に足し、schema にある `target` の option を読みません。`ai-config` は AI のツールごとに、Angular の書き方の指示（`AGENTS.md` など）と MCP サーバーの設定のファイルを作るか、既存のファイルに足します。

読む対象は angular-cli（44129f66a3）の `packages/schematics/angular/` の `web-worker/`（`index.ts` 131 行・`schema.json`・雛形 2 つ）・`service-worker/`（`index.ts` 171 行・`schema.json`）・`ai-config/`（`index.ts` 112 行・`file_utils.ts` 156 行・`types.ts`・`schema.json`・雛形）です。service-worker の application builder の側（`production.serviceWorker`・`ngsw-config.json`・`provideServiceWorker`）は[ビルドで ngsw.json を作る章](../sw/03-sw-cli-build.md)の 5 節が読んだので、ここでは残りの行だけを読みます。ai-config は ng new の質問からも呼ばれます（[第 1 回](01-sgen-ng-new.md)）。

1. [1. ng new の schematic](01-sgen-ng-new.md)
2. [2. アプリを作る schematic](02-sgen-application.md)
3. [3. アプリの雛形](03-sgen-application-files.md)
4. [4. ライブラリを作る schematic](04-sgen-library.md)
5. [5. ng generate の小さな schematic](05-sgen-small-generators.md)
6. [6. NgModule の schematic](06-sgen-module.md)
7. [7. サーバーの入口を足す schematic](07-sgen-server.md)
8. [8. SSR を足す schematic](08-sgen-ssr.md)
9. [9. app-shell の schematic](09-sgen-app-shell.md)
10. [10. 設定を足す schematic](10-sgen-config.md)
11. **11. web-worker・service-worker・ai-config**（この章）
12. [12. spec と issue](12-sgen-tests-issues.md)

> [!TIP]
> **新卒エンジニアへ**
>
> **Web Worker** は、ページとは別のスレッドで JavaScript を動かすブラウザの仕組みで、重い計算で画面が止まらないようにします。**Service Worker** はページとネットワークの間に入ってキャッシュを返す別の仕組みです（[Service Worker の全体像](../sw/01-sw-overview.md)）。**MCP**（Model Context Protocol）は、AI のツールが外のプログラムを道具として呼ぶための決まりで、`ng mcp` が Angular CLI の MCP サーバーです。

## 1. web-worker：ワーカーのファイル・tsconfig・angular.json

📄 `angular-cli/packages/schematics/angular/web-worker/schema.json` L8–40 （▶ の行: 9, 12–13, 16, 25, 28–29, 32, 34, 36）

```json
 8 │   "properties": {
 9 ▶     "path": {
10 │       "type": "string",
11 │       "format": "path",
12 ▶       "$default": {
13 ▶         "$source": "workingDirectory"
14 │       },
15 │       "description": "The path where the web worker file should be created, relative to the current workspace. If not specified, the worker will be created in the current directory.",
16 ▶       "visible": false
17 │     },
18 │     "project": {
19 │       "type": "string",
20 │       "description": "The name of the project where the web worker should be created. If not specified, the CLI will determine the project from the current directory.",
21 │       "$default": {
22 │         "$source": "projectName"
23 │       }
24 │     },
25 ▶     "name": {
26 │       "type": "string",
27 │       "description": "The name for the new web worker. This will be used to create the worker file (e.g., `my-worker.worker.ts`).",
28 ▶       "$default": {
29 ▶         "$source": "argv",
30 │         "index": 0
31 │       },
32 ▶       "x-prompt": "What name would you like to use for the worker?"
33 │     },
34 ▶     "snippet": {
35 │       "type": "boolean",
36 ▶       "default": true,
37 │       "description": "Generate a code snippet that demonstrates how to create and use the new web worker."
38 │     }
39 │   },
40 │   "required": ["name", "project"]
```

`path` は 12〜13 行目でコマンドを打ったフォルダが入り、16 行目の `visible: false` で help に出ません。`name` は 1 つ目の語で、無ければ 32 行目で聞きます。`snippet` は 36 行目で既定が true です。

📄 `angular-cli/packages/schematics/angular/web-worker/index.ts` L77–104 （▶ の行: 80, 84–85, 87–89, 91, 93, 96–97, 100, 102）

```ts
 77 │ const webWorkerSchematic: RuleFactory<WebWorkerOptions> = createProjectSchematic(
 78 │   (options, { project }) => {
 79 │     const projectType = project.extensions['projectType'];
 80 ▶     if (projectType !== 'application') {
 81 │       throw new SchematicsException(`Web Worker requires a project type of "application".`);
 82 │     }
 83 │ 
 84 ▶     if (options.path === undefined) {
 85 ▶       options.path = buildDefaultPath(project);
 86 │     }
 87 ▶     const parsedPath = parseName(options.path, options.name);
 88 ▶     options.name = parsedPath.name;
 89 ▶     options.path = parsedPath.path;
 90 │ 
 91 ▶     const templateSourceWorkerCode = apply(url('./files/worker'), [
 92 │       applyTemplates({ ...options, ...strings }),
 93 ▶       move(parsedPath.path),
 94 │     ]);
 95 │ 
 96 ▶     const root = project.root || '';
 97 ▶     const templateSourceWorkerConfig = apply(url('./files/worker-tsconfig'), [
 98 │       applyTemplates({
 99 │         ...options,
100 ▶         relativePathToWorkspaceRoot: relativePathToWorkspaceRoot(root),
101 │       }),
102 ▶       move(root),
103 │     ]);
104 │ 
```

84〜86 行目、`path` が無ければ `buildDefaultPath`（アプリなら `src/app`）、87〜89 行目の `parseName` で `name` に含めたフォルダを `path` に移します（`ng g web-worker workers/heavy` なら `src/app/workers` と `heavy`）。91〜94 行目のワーカーの雛形（`__name@dasherize__.worker.ts.template`）は `path` に、97〜103 行目の tsconfig の雛形はプロジェクトの根に置きます。

📄 `angular-cli/packages/schematics/angular/web-worker/files/worker-tsconfig/tsconfig.worker.json.template` L1–15 （▶ の行: 3, 6–8, 10, 13）

```
 1 │ /* To learn more about Typescript configuration file: https://www.typescriptlang.org/docs/handbook/tsconfig-json.html. */
 2 │ {
 3 ▶   "extends": "<%= relativePathToWorkspaceRoot %>/tsconfig.json",
 4 │   "compilerOptions": {
 5 │     "outDir": "<%= relativePathToWorkspaceRoot %>/out-tsc/worker",
 6 ▶     "lib": [
 7 ▶       "es2018",
 8 ▶       "webworker"
 9 │     ],
10 ▶     "types": []
11 │   },
12 │   "include": [
13 ▶     "src/**/*.worker.ts"
14 │   ]
15 │ }
```

3 行目でワークスペースの根の `tsconfig.json` を継ぎ、6〜8 行目の `lib` を `es2018` と `webworker` にして DOM の型を外します。13 行目、このプロジェクトの `src/` の下の `*.worker.ts` を全部含むので、**この tsconfig はプロジェクトのワーカー全部で 1 つ**です。

📄 `angular-cli/packages/schematics/angular/web-worker/index.ts` L105–131 （▶ の行: 110–111, 116–119, 123, 125–126）

```ts
105 │     return chain([
106 │       // Add project configuration.
107 │       updateWorkspace((workspace) => {
108 │         // eslint-disable-next-line @typescript-eslint/no-non-null-assertion
109 │         const project = workspace.projects.get(options.project)!;
110 ▶         const buildTarget = project.targets.get('build');
111 ▶         const testTarget = project.targets.get('test');
112 │         if (!buildTarget) {
113 │           throw new Error(`Build target is not defined for this project.`);
114 │         }
115 │ 
116 ▶         const workerConfigPath = join(root, 'tsconfig.worker.json');
117 ▶         (buildTarget.options ??= {}).webWorkerTsConfig ??= workerConfigPath;
118 ▶         if (testTarget) {
119 ▶           (testTarget.options ??= {}).webWorkerTsConfig ??= workerConfigPath;
120 │         }
121 │       }),
122 │       // Create the worker in a sibling module.
123 ▶       options.snippet ? addSnippet(options) : noop(),
124 │       // Add the worker.
125 ▶       mergeWith(templateSourceWorkerCode),
126 ▶       mergeWith(templateSourceWorkerConfig),
127 │     ]);
128 │   },
129 │ );
130 │ 
131 │ export default webWorkerSchematic;
```

1. **117 行目：build の webWorkerTsConfig**

   `??=` なので、既に書いてあれば変えません。
2. **118〜120 行目：test にも同じキー（44129f66a3）**

   test の target の builder を見ずに書きます。今の ng new の test は `@angular/build:unit-test` で、この builder の schema に `webWorkerTsConfig` は無いので、`ng test` が「Unknown option」で止まりました（#34385）。22.2.7 の 36d988001e は、unit-test の builder のときは書かないようにしました（記録の「1 つ目の worker」の 2 つの JSON の差）。
3. **126 行目：tsconfig.worker.json を毎回 merge する（44129f66a3）**

   2 つ目のワーカーでも同じ雛形を `mergeWith` します。中身が 1 つ目と同じならぶつかりませんが、ng generate は書いたファイルを prettier で整形するので（21.2.0 から、[angular.json と設定の章](../ngx/03-ngx-config.md)）、2 つ目では中身が違い「A merge conflicted on path "/tsconfig.worker.json".」で止まります。22.2.7 の e91c414ce6 は、ファイルがあれば merge しないようにしました。

## 2. web-worker：隣のファイルにワーカーを起こすコードを足す

📄 `angular-cli/packages/schematics/angular/web-worker/index.ts` L31–53 （▶ の行: 39–42, 44, 46, 48, 53）

```ts
31 │ function addSnippet(options: WebWorkerOptions): Rule {
32 │   return (host: Tree, context: SchematicContext) => {
33 │     context.logger.debug('Updating appmodule');
34 │ 
35 │     if (options.path === undefined) {
36 │       return;
37 │     }
38 │ 
39 ▶     const fileRegExp = new RegExp(`^${options.name}.*\\.ts`);
40 ▶     const siblingModules = host
41 ▶       .getDir(options.path)
42 ▶       .subfiles // Find all files that start with the same name, are ts files,
43 │       // and aren't spec or module files.
44 ▶       .filter((f) => fileRegExp.test(f) && !/(module|spec|config|routes)\.ts$/.test(f))
45 │       // Sort alphabetically for consistency.
46 ▶       .sort();
47 │ 
48 ▶     if (siblingModules.length === 0) {
49 │       // No module to add in.
50 │       return;
51 │     }
52 │ 
53 ▶     const siblingModulePath = `${options.path}/${siblingModules[0]}`;
```

📄 `angular-cli/packages/schematics/angular/web-worker/index.ts` L54–75 （▶ の行: 56, 58–59, 62, 70–71）

```ts
54 │     const logMessage = 'console.log(`page got message: ${data}`);';
55 │     const workerCreationSnippet = `
56 ▶ if (typeof Worker !== 'undefined') {
57 │   // Create a new
58 ▶   const worker = new Worker(new URL('./${options.name}.worker', import.meta.url));
59 ▶   worker.onmessage = ({ data }) => {
60 │     ${logMessage}
61 │   };
62 ▶   worker.postMessage('hello');
63 │ } else {
64 │   // Web Workers are not supported in this environment.
65 │   // You should add a fallback so that your program still executes correctly.
66 │ }
67 │     `;
68 │ 
69 │     // Append the worker creation snippet.
70 ▶     const originalContent = host.readText(siblingModulePath);
71 ▶     host.overwrite(siblingModulePath, originalContent + '\n' + workerCreationSnippet);
72 │ 
73 │     return host;
74 │   };
75 │ }
```

1. **39〜46 行目：同じ名前で始まる .ts を探す**

   `path` のフォルダの直下のファイルから、`^<name>.*\.ts` に当たり、`module`・`spec`・`config`・`routes` の `.ts` で終わらないものを選び、名前の順に並べて 53 行目で 1 つ目を取ります。`name` は正規表現にそのまま入ります。
2. **44 行目の 44129f66a3 の形**

   `app.config.server.ts` と `app.routes.server.ts` は `server.ts` で終わるので除かれず、名前の順で `app.config.server.ts` が `app.ts` より前に来ます。SSR のアプリで `ng g web-worker app` とすると、**サーバーの設定のファイルの末尾にワーカーのコードが入ります**（記録の「ssr のあるアプリ（44129f66a3）」）。22.2.7 の 982c3dcbfc は `.server.ts` と `.d.ts` も除き、名前の後ろを「`.` で区切った種類」に限りました。
3. **54〜71 行目：末尾に足す**

   58 行目で `new Worker(new URL('./<name>.worker', import.meta.url))` を作ります。ビルドはこの `new URL(…, import.meta.url)` の形を見つけてワーカーを別の束にします。56 行目の `typeof Worker` の検査は、サーバーで描くときなど `Worker` の無い環境で動かさないためです。71 行目でファイルの末尾に足すので、コードはクラスの外、ファイルが読み込まれたときに 1 回動きます。

## 3. service-worker：残りの行と、使われない target の option

📄 `angular-cli/packages/schematics/angular/service-worker/schema.json` L1–23 （▶ の行: 16–19）

```json
 1 │ {
 2 │   "$schema": "http://json-schema.org/draft-07/schema",
 3 │   "$id": "SchematicsAngularServiceWorker",
 4 │   "title": "Angular Service Worker Options Schema",
 5 │   "type": "object",
 6 │   "additionalProperties": false,
 7 │   "description": "Adds a service worker to your project. Service workers enable your application to work offline or on low-quality networks by caching assets and intercepting network requests. This schematic configures your project to use a service worker.",
 8 │   "properties": {
 9 │     "project": {
10 │       "type": "string",
11 │       "description": "The name of the project to add the service worker to. If not specified, the CLI will determine the project from the current directory.",
12 │       "$default": {
13 │         "$source": "projectName"
14 │       }
15 │     },
16 ▶     "target": {
17 ▶       "type": "string",
18 ▶       "description": "The build target to apply the service worker to. This is typically `build`, indicating that the service worker should be generated during the standard build process.",
19 ▶       "default": "build"
20 │     }
21 │   },
22 │   "required": ["project"]
23 │ }
```

📄 `angular-cli/packages/schematics/angular/service-worker/index.ts` L100–113 （▶ の行: 108–110, 113）

```ts
100 │ 
101 │ function getTsSourceFile(host: Tree, path: string): ts.SourceFile {
102 │   const content = host.readText(path);
103 │   const source = ts.createSourceFile(path, content, ts.ScriptTarget.Latest, true);
104 │ 
105 │   return source;
106 │ }
107 │ 
108 ▶ const serviceWorkerSchematic: RuleFactory<ServiceWorkerOptions> = createProjectSchematic(
109 ▶   async (options, { project, workspace, tree, context: { logger } }) => {
110 ▶     if (project.extensions.projectType !== 'application') {
111 │       throw new SchematicsException(`Service worker requires a project type of "application".`);
112 │     }
113 ▶     const buildTarget = project.targets.get('build');
```

schema.json の 16〜20 行目に `target`（既定 `"build"`、「service worker を適用する build の target」）がありますが、113 行目は `project.targets.get('build')` と決め打ちで、`options.target` を読む行は `index.ts` にありません。記録の「target: "build-sw" を渡す」も、何も渡さない場合と同じ差でした。下の履歴のとおり、2019-04-15 の 8e70f18e0c で workspace の API に書き換えたときに `options.target` を読まなくなり、schema だけが残っています。

📄 `angular-cli/packages/schematics/angular/service-worker/index.ts` L37–46 （▶ の行: 39–41, 44）

```ts
37 │ function addDependencies(): Rule {
38 │   return (host: Tree) => {
39 ▶     const coreDep = getDependency(host, '@angular/core');
40 ▶     if (!coreDep) {
41 ▶       throw new SchematicsException('Could not find "@angular/core" version.');
42 │     }
43 │ 
44 ▶     return addDependency('@angular/service-worker', coreDep.version);
45 │   };
46 │ }
```

📄 `angular-cli/packages/schematics/angular/service-worker/index.ts` L48–82 （▶ の行: 52, 55–56, 59–61, 64, 68, 71–72, 74–76）

```ts
48 │ function updateAppModule(mainPath: string): Rule {
49 │   return (host: Tree, context: SchematicContext) => {
50 │     context.logger.debug('Updating appmodule');
51 │ 
52 ▶     const modulePath = getAppModulePath(host, mainPath);
53 │     context.logger.debug(`module path: ${modulePath}`);
54 │ 
55 ▶     addImport(host, modulePath, 'ServiceWorkerModule', '@angular/service-worker');
56 ▶     addImport(host, modulePath, 'isDevMode', '@angular/core');
57 │ 
58 │     // register SW in application module
59 ▶     const importText = `
60 ▶       ServiceWorkerModule.register('ngsw-worker.js', {
61 ▶         enabled: !isDevMode(),
62 │         // Register the ServiceWorker as soon as the application is stable
63 │         // or after 30 seconds (whichever comes first).
64 ▶         registrationStrategy: 'registerWhenStable:30000'
65 │       })
66 │     `;
67 │     const moduleSource = getTsSourceFile(host, modulePath);
68 ▶     const metadataChanges = addSymbolToNgModuleMetadata(
69 │       moduleSource,
70 │       modulePath,
71 ▶       'imports',
72 ▶       importText,
73 │     );
74 ▶     if (metadataChanges) {
75 ▶       const recorder = host.beginUpdate(modulePath);
76 ▶       applyToUpdateRecorder(recorder, metadataChanges);
77 │       host.commitUpdate(recorder);
78 │     }
79 │ 
80 │     return host;
81 │   };
82 │ }
```

📄 `angular-cli/packages/schematics/angular/service-worker/index.ts` L162–171 （▶ の行: 163–164, 166, 168–169）

```ts
162 │ function addImport(host: Tree, filePath: string, symbolName: string, moduleName: string): void {
163 ▶   const moduleSource = getTsSourceFile(host, filePath);
164 ▶   const change = insertImport(moduleSource, filePath, symbolName, moduleName);
165 │ 
166 ▶   if (change) {
167 │     const recorder = host.beginUpdate(filePath);
168 ▶     applyToUpdateRecorder(recorder, [change]);
169 ▶     host.commitUpdate(recorder);
170 │   }
171 │ }
```

NgModule のアプリでは、52 行目で `main.ts` の `bootstrapModule` から AppModule のファイルを探し、55〜56 行目で `ServiceWorkerModule` と `isDevMode` の import を足し（`addImport` は 162〜171 行目、既にあれば `insertImport` が何も返さない）、68〜73 行目で 59〜66 行目の文字列を `imports` の配列の最後に足します（[AST の道具の章](../sca/02-sca-ast-utils.md)の `addSymbolToNgModuleMetadata`）。文字列が改行と空白で始まるので、記録では `AppRoutingModule,` の次に空白だけの行が入りました。61 行目の `enabled: !isDevMode()` と 64 行目の登録の戦略は、standalone の `provideServiceWorker` と同じ値です（[登録の章](../sw/04-sw-register.md)）。

📄 `この章の schematic の行を入れた・直したコミット（../angular-cli で）`

```
$ git show 36d988001e -- packages/schematics/angular/web-worker/index.ts   # 2026-10-18、22.2.7 から（main は 41b54ecdda、Fixes #34385）
-        if (testTarget) {
+        // The unit-test builder has no `webWorkerTsConfig` option and reads it from the build target.
+        if (testTarget && testTarget.builder !== Builders.BuildUnitTest) {

$ git show 982c3dcbfc -- packages/schematics/angular/web-worker/index.ts   # 2026-10-27、22.2.7 から（main は 6588204b8f）
-    const fileRegExp = new RegExp(`^${options.name}.*\\.ts`);
+    const fileRegExp = new RegExp(`^${options.name}(?:\\..+)?\\.ts$`);
 ...
-      .filter((f) => fileRegExp.test(f) && !/(module|spec|config|routes)\.ts$/.test(f))
+      .filter((f) => fileRegExp.test(f) && !/\.(module|spec|config|routes|server|d)\.ts$/.test(f))

$ git show e91c414ce6 -- packages/schematics/angular/web-worker/index.ts   # 2026-11-02、22.2.7 から（main は af423fd3ad）
-      mergeWith(templateSourceWorkerConfig),
+      // The configuration is shared by all the workers of the project.
+      tree.exists(workerConfigPath) ? noop() : mergeWith(templateSourceWorkerConfig),
（コミット文: 21.2.0 から CLI が 1 つ目のファイルを prettier で整形するので、2 つ目で雛形と中身が合わなくなり
  「A merge conflicted on path "/tsconfig.worker.json"」で止まっていた）

$ git log -S "options.target" --oneline -- packages/schematics/angular/service-worker/index.ts
8e70f18e0c refactor(@schematics/angular): update service-worker to use new workspace rules   # 2019-04-15
-  if (!projectTargets[options.target]) {
-  const target = projectTargets[options.target] as BrowserBuilderTarget;
+    const buildTarget = project.targets.get('build');

$ git log --oneline 44129f66a3 -- packages/schematics/angular/ai-config | head -3
1161e6c999 fix(@schematics/angular): generate CLAUDE.md for Claude Code instead of AGENTS.md   # 2026-08-08
89d7f59cd7 feat(@schematics/angular): update ai-config to include Angular MCP server config     # 2026-05-26
240d96cc5b refactor: source best practices from `@angular/core`                               # 2025-11-18
```

## 4. ai-config：ツールごとのファイルの表

📄 `angular-cli/packages/schematics/angular/ai-config/schema.json` L9–48 （▶ の行: 10–12, 15, 18, 22–23, 46）

```json
 9 │     "tool": {
10 ▶       "type": "array",
11 ▶       "uniqueItems": true,
12 ▶       "default": ["none"],
13 │       "x-prompt": {
14 │         "message": "Which AI tools should Angular integrate with? https://angular.dev/ai/develop-with-ai",
15 ▶         "type": "list",
16 │         "items": [
17 │           {
18 ▶             "value": "none",
19 │             "label": "None"
20 │           },
21 │           {
22 ▶             "value": "claude-code",
23 ▶             "label": "Claude Code   [ `CLAUDE.md` + Angular MCP server config ]"
24 │           },
25 │           {
26 │             "value": "cursor",
27 │             "label": "Cursor        [ `AGENTS.md` + Angular MCP server config ]"
28 │           },
29 │           {
30 │             "value": "gemini-cli",
31 │             "label": "Gemini CLI    [ `GEMINI.md` + Angular MCP server config ]"
32 │           },
33 │           {
34 │             "value": "open-ai-codex",
35 │             "label": "Open AI Codex [ `AGENTS.md` + Angular MCP server config ]"
36 │           },
37 │           {
38 │             "value": "vscode",
39 │             "label": "VSCode        [ `AGENTS.md` + Angular MCP server config ]"
40 │           }
41 │         ]
42 │       },
43 │       "description": "Specifies which AI tools to generate configuration files (AGENTS.md, CLAUDE.md, MCP server config) for.",
44 │       "items": {
45 │         "type": "string",
46 ▶         "enum": ["none", "claude-code", "cursor", "gemini-cli", "open-ai-codex", "vscode"]
47 │       }
48 │     }
```

`tool` は配列で（10 行目）、11 行目で同じ値の重複を許さず、既定は 12 行目の `["none"]` です。15 行目の `type: "list"` の質問で選ばせます（ng new からの呼ばれ方は[第 1 回](01-sgen-ng-new.md)）。

📄 `angular-cli/packages/schematics/angular/ai-config/types.ts` L12–41 （▶ の行: 15, 17, 20, 26–29）

```ts
12 │ /**
13 │  * Types of supported AI configuration files.
14 │  */
15 ▶ export enum ContextFileType {
16 │   /** Represents a Markdown AI instructions file (e.g. AGENTS.md). */
17 ▶   BestPracticesMd = 0,
18 │ 
19 │   /** Represents an MCP server configuration (e.g. Angular MCP).  */
20 ▶   McpConfig = 1,
21 │ }
22 │ 
23 │ /**
24 │  * AI configuration file metadata.
25 │  */
26 ▶ export interface ContextFileInfo {
27 ▶   type: ContextFileType;
28 ▶   name: string;
29 ▶   directory: string;
30 │ }
31 │ 
32 │ /**
33 │  * Represents the file configuration handler options
34 │  * that are normally passed to the handler functions.
35 │  */
36 │ export type FileConfigurationHandlerOptions = {
37 │   tree: Tree;
38 │   context: SchematicContext;
39 │   fileInfo: ContextFileInfo;
40 │   tool: Tool;
41 │ };
```

📄 `angular-cli/packages/schematics/angular/ai-config/index.ts` L14–40 （▶ の行: 14–17, 20, 24, 29, 34, 37–38）

```ts
14 ▶ const AGENTS_MD_CFG: ContextFileInfo = {
15 ▶   type: ContextFileType.BestPracticesMd,
16 ▶   name: 'AGENTS.md',
17 ▶   directory: '.',
18 │ };
19 │ 
20 ▶ const AI_TOOLS: { [key in Exclude<Tool, Tool.None>]: ContextFileInfo[] } = {
21 │   ['claude-code']: [
22 │     {
23 │       type: ContextFileType.BestPracticesMd,
24 ▶       name: 'CLAUDE.md',
25 │       directory: '.',
26 │     },
27 │     {
28 │       type: ContextFileType.McpConfig,
29 ▶       name: '.mcp.json',
30 │       directory: '.',
31 │     },
32 │   ],
33 │   cursor: [
34 ▶     AGENTS_MD_CFG,
35 │     {
36 │       type: ContextFileType.McpConfig,
37 ▶       name: 'mcp.json',
38 ▶       directory: '.cursor',
39 │     },
40 │   ],
```

📄 `angular-cli/packages/schematics/angular/ai-config/index.ts` L41–69 （▶ の行: 44–45, 49–50, 54, 57–58, 62, 65–66）

```ts
41 │   ['gemini-cli']: [
42 │     {
43 │       type: ContextFileType.BestPracticesMd,
44 ▶       name: 'GEMINI.md',
45 ▶       directory: '.gemini',
46 │     },
47 │     {
48 │       type: ContextFileType.McpConfig,
49 ▶       name: 'settings.json',
50 ▶       directory: '.gemini',
51 │     },
52 │   ],
53 │   ['open-ai-codex']: [
54 ▶     AGENTS_MD_CFG,
55 │     {
56 │       type: ContextFileType.McpConfig,
57 ▶       name: 'config.toml',
58 ▶       directory: '.codex',
59 │     },
60 │   ],
61 │   vscode: [
62 ▶     AGENTS_MD_CFG,
63 │     {
64 │       type: ContextFileType.McpConfig,
65 ▶       name: 'mcp.json',
66 ▶       directory: '.vscode',
67 │     },
68 │   ],
69 │ };
```

14〜18 行目の `AGENTS_MD_CFG`（根の `AGENTS.md`）を cursor・open-ai-codex・vscode の 3 つが共有し、claude-code は根の `CLAUDE.md`（24 行目、1161e6c999 で AGENTS.md から変わった）、gemini-cli は `.gemini/GEMINI.md` です。MCP の設定は、claude-code が根の `.mcp.json`、cursor が `.cursor/mcp.json`、gemini-cli が `.gemini/settings.json`、open-ai-codex が `.codex/config.toml`（TOML）、vscode が `.vscode/mcp.json` です。

📄 `angular-cli/packages/schematics/angular/ai-config/index.ts` L71–110 （▶ の行: 73–74, 77–80, 88–90, 92, 96, 98, 100, 102–103）

```ts
 71 │ export default function ({ tool }: ConfigOptions): Rule {
 72 │   return (tree, context) => {
 73 ▶     if (!tool) {
 74 ▶       return noop();
 75 │     }
 76 │ 
 77 ▶     const rules = tool
 78 ▶       .filter((tool) => tool !== Tool.None)
 79 ▶       .flatMap((selectedTool) =>
 80 ▶         AI_TOOLS[selectedTool].map((fileInfo) => {
 81 │           const fileCfgOpts: FileConfigurationHandlerOptions = {
 82 │             tree,
 83 │             context,
 84 │             fileInfo,
 85 │             tool: selectedTool,
 86 │           };
 87 │ 
 88 ▶           switch (fileInfo.type) {
 89 ▶             case ContextFileType.BestPracticesMd:
 90 ▶               return addBestPracticesMarkdown(fileCfgOpts);
 91 │             case ContextFileType.McpConfig:
 92 ▶               switch (selectedTool) {
 93 │                 case Tool.ClaudeCode:
 94 │                 case Tool.Cursor:
 95 │                 case Tool.GeminiCli:
 96 ▶                   return addJsonMcpConfig(fileCfgOpts, 'mcpServers');
 97 │                 case Tool.OpenAiCodex:
 98 ▶                   return addTomlMcpConfig(fileCfgOpts);
 99 │                 case Tool.Vscode:
100 ▶                   return addJsonMcpConfig(fileCfgOpts, 'servers');
101 │                 default:
102 ▶                   throw new Error(
103 ▶                     `Unsupported '${strings.classify(selectedTool)}' MCP server configuraiton.`,
104 │                   );
105 │               }
106 │           }
107 │         }),
108 │       );
109 │ 
110 │     return chain(rules);
```

77〜78 行目で `none` を除き、残ったツールのファイルを 1 列に並べて、ファイルの種類ごとに 3 つの関数に分けます。JSON の MCP の設定は、vscode だけキーが `servers`（100 行目）、ほかは `mcpServers`（96 行目）です。101〜104 行目は今の 5 つのツールでは届かない枝で、文は「configuraiton」の綴りのままです。

## 5. ai-config：作るか、既存のファイルに足すか

📄 `angular-cli/packages/schematics/angular/ai-config/files/__jsonConfigName__.template` L1–8 （▶ の行: 2–5）

```
1 │ {
2 ▶   "<%= mcpServersProperty %>": {
3 ▶     "angular-cli": {
4 ▶       "command": "npx",
5 ▶       "args": ["-y", "@angular/cli", "mcp"]
6 │     }
7 │   }
8 │ }
```

📄 `angular-cli/packages/schematics/angular/ai-config/file_utils.ts` L27–65 （▶ の行: 38, 41–42, 44–47, 52–54, 56–58, 61）

```ts
27 │ /**
28 │  * Create or update a JSON MCP configuration file to include the Angular MCP server.
29 │  */
30 │ export function addJsonMcpConfig(
31 │   { tree, fileInfo }: FileConfigurationHandlerOptions,
32 │   mcpServersProperty: string,
33 │ ): Rule {
34 │   const { name, directory } = fileInfo;
35 │ 
36 │   return mergeWith(
37 │     apply(url('./files'), [
38 ▶       filter((path) => path.includes('__jsonConfigName__')),
39 │       applyTemplates({
40 │         ...strings,
41 ▶         jsonConfigName: name,
42 ▶         mcpServersProperty,
43 │       }),
44 ▶       move(directory),
45 ▶       forEach((file) => {
46 ▶         if (!tree.exists(file.path)) {
47 ▶           return file;
48 │         }
49 │ 
50 │         // If we have an existing file, update the server property with
51 │         // Angular MCP server configuration.
52 ▶         const existingConfig = new JSONFile(tree, file.path);
53 ▶         const existingMcpServers = existingConfig.get([mcpServersProperty]) ?? {};
54 ▶         const templateServersProp = parse(file.content.toString())[mcpServersProperty];
55 │ 
56 ▶         existingConfig.modify([mcpServersProperty], {
57 ▶           ...existingMcpServers,
58 ▶           ...templateServersProp,
59 │         });
60 │ 
61 ▶         return null;
62 │       }),
63 │     ]),
64 │   );
65 │ }
```

JSON の雛形は、2 行目のキーに `mcpServers` か `servers` を入れ、`angular-cli` という名前で `npx -y @angular/cli mcp` を起動する設定です。45〜62 行目の `forEach` で、同じパスのファイルがあれば、その `mcpServers` に雛形の `angular-cli` を重ねて（56〜59 行目）、雛形のファイルは捨てます（61 行目の `null`）。ほかのサーバーの設定は残り、`angular-cli` が既にあれば雛形の値で置き換わります。

📄 `angular-cli/packages/schematics/angular/ai-config/file_utils.ts` L67–90 （▶ の行: 80, 86–88）

```ts
67 │ /**
68 │  * Create or update a TOML MCP configuration file to include the Angular MCP server.
69 │  */
70 │ export function addTomlMcpConfig({
71 │   tree,
72 │   context,
73 │   fileInfo,
74 │   tool,
75 │ }: FileConfigurationHandlerOptions): Rule {
76 │   const { name, directory } = fileInfo;
77 │ 
78 │   return mergeWith(
79 │     apply(url('./files'), [
80 ▶       filter((path) => path.includes('__tomlConfigName__')),
81 │       applyTemplates({
82 │         ...strings,
83 │         tomlConfigName: name,
84 │       }),
85 │       move(directory),
86 ▶       forEach((file) => {
87 ▶         if (!tree.exists(file.path)) {
88 ▶           return file;
89 │         }
90 │ 
```

📄 `angular-cli/packages/schematics/angular/ai-config/file_utils.ts` L91–119 （▶ の行: 95, 98, 103, 107–108, 110）

```ts
 91 │         const existingFileBuffer = tree.read(file.path);
 92 │ 
 93 │         if (existingFileBuffer) {
 94 │           let existing = existingFileBuffer.toString();
 95 ▶           if (existing.includes(TOML_MCP_SERVERS_PROP)) {
 96 │             const path = `${directory}/${name}`;
 97 │             const toolName = strings.classify(tool);
 98 ▶             context.logger.warn(
 99 │               `Skipping Angular MCP server configuration for '${toolName}'.\n` +
100 │                 `Configuration already exists in '${path}'.\n`,
101 │             );
102 │ 
103 ▶             return null;
104 │           }
105 │ 
106 │           // Add the configuration at the end of the file.
107 ▶           const template = file.content.toString();
108 ▶           existing = existing.length ? existing + '\n\n' + template : template;
109 │ 
110 ▶           tree.overwrite(file.path, existing);
111 │ 
112 │           return null;
113 │         }
114 │ 
115 │         return file;
116 │       }),
117 │     ]),
118 │   );
119 │ }
```

TOML は読んで直さず、文字で扱います。既に `[mcp_servers.angular-cli]` の行があれば 95〜104 行目で警告して何もせず、無ければ 107〜110 行目で末尾に空行 2 つと雛形を足します（記録の「既存の .codex/config.toml」）。

📄 `angular-cli/packages/schematics/angular/ai-config/file_utils.ts` L121–156 （▶ の行: 132, 134, 136–137, 143, 146, 148, 151, 153）

```ts
121 │ /**
122 │  * Create an Angular best practices Markdown.
123 │  * If the file exists, the configuration is skipped.
124 │  */
125 │ export function addBestPracticesMarkdown({
126 │   tree,
127 │   context,
128 │   fileInfo,
129 │   tool,
130 │ }: FileConfigurationHandlerOptions): Rule {
131 │   const { name, directory } = fileInfo;
132 ▶   const path = `${directory}/${name}`;
133 │ 
134 ▶   if (tree.exists(path)) {
135 │     const toolName = strings.classify(tool);
136 ▶     context.logger.warn(
137 ▶       `Skipping configuration file for '${toolName}' at '${path}' because it already exists.\n` +
138 │         'This is to prevent overwriting a potentially customized file. ' +
139 │         'If you want to regenerate it with Angular recommended defaults, please delete the existing file and re-run the command.\n' +
140 │         'You can review the latest recommendations at https://angular.dev/ai/develop-with-ai.\n',
141 │     );
142 │ 
143 ▶     return noop();
144 │   }
145 │ 
146 ▶   return mergeWith(
147 │     apply(url('./files'), [
148 ▶       filter((path) => path.includes('__bestPracticesName__')),
149 │       applyTemplates({
150 │         ...strings,
151 ▶         bestPracticesName: name,
152 │       }),
153 ▶       move(directory),
154 │     ]),
155 │   );
156 │ }
```

Markdown は、既にあれば 134〜144 行目で警告して作りません（上書きしない）。無ければ `__bestPracticesName__.template` を置きます。このファイルはソースの `files/` には無く、bazel の genrule が `@angular/core` のパッケージの `resources/best-practices.md` を写して作ります（240d96cc5b から。npm の 22.2.7 の `ai-config/files/` には入っている）。記録では 2970 文字のファイルでした。134 行目の検査は、chain が走る前、Rule の並びを作るとき（4 節の 79〜108 行目）に行われます。cursor と vscode を両方選ぶと `AGENTS.md` を作る Rule が 2 つできますが、中身が同じなので `mergeWith` はぶつかりません（記録の「cursor + vscode + open-ai-codex」）。

## 6. 記録：3 つの schematic の場合ごとの差

> **🧪 DEMO — web-worker・service-worker・ai-config（記録）**
>
> 記録のスクリプト（`rec-workers-ai.cjs`）が、@schematics/angular 22.2.7 を Node v24.22.1 で動かしたものです。`SchematicTestRunner` で `workspace` → `application`（ai-config は `workspace` だけ）を作ってから走らせました。「2 つ目の worker」は、1 つ目の後で `tsconfig.worker.json` を prettier（../angular-cli の node\_modules の 3.9.6、ワークスペースの `.prettierrc` の option）で整形してから 2 つ目を走らせた場合で、ng generate の CLI の整形をまねたものです。「44129f66a3 の形」は、22.2.7 の複製の `web-worker/index.js` を 44129f66a3 の `index.ts` から作ったものに差し替えた場合です。service-worker と ai-config は 44129f66a3 と 22.2.7 で同じ中身です。
>
> `web-worker` を option `{"project":"demo","name":"app","path":"src/app"}` で走らせた記録（22.2.7）。作られたファイル 2・書き換えられたファイル 2・予約された task 0。
>
> ▶ [このデモはサイトで動かせます](https://angular-deep-dive-cyan.vercel.app/chapter/sgen-workers-ai)

記録から読めることです。

- **web-worker**: 22.2.7 は `build` にだけ `webWorkerTsConfig`、44129f66a3 の形は unit-test の `test` にも書きました。2 つ目は 22.2.7 では `other.worker.ts` だけが増え、44129f66a3 の形は merge の衝突で止まりました。SSR のアプリでは、ワーカーのコードの行き先が `app.ts` と `app.config.server.ts` に分かれました。
- **service-worker**: application builder は `production.serviceWorker`、browser builder は `options` の 2 キー。`production` が無いと angular.json に何も書かず警告だけで、`ngsw-config.json` と provider は足しました。
- **ai-config**: ツール 1 つで 2 ファイル。3 つ選ぶと `AGENTS.md` は 1 つで、MCP の設定は 3 つ。既存の `CLAUDE.md` は残し、既存の `.mcp.json` には `angular-cli` を足しました。

## テストと直し方

| spec | describe / it（行） | 固めているもの |
| --- | --- | --- |
| `web-worker/index_spec.ts` | ワーカーのファイル（48）・tsconfig.worker.json（54）・`webWorkerTsConfig`（63）・snippet（71）・根のアプリ（78） | 1〜2 節 |
| `service-worker/index_spec.ts` | `serviceWorker` の option（47）・依存（57）・ngsw-config.json（65・76・109）・provider と import（126・134・142）・`standalone=false`（148）の 2 つ・`Legacy browser builder`（194）の 2 つ | 3 節と sw-cli-build の 5 節 |
| `ai-config/index_spec.ts` | ツールごと（35・41・47・53・59）・複数（65）・none（78・84）・既存の Markdown（90）・既存の JSON（112）・TOML（138・153） | 4〜5 節 |

📄 `走らせたコマンドと結果`

```
$ cd ~/angular-research/angular-cli   # 44129f66a3、読むだけ
$ for d in "Web Worker Schematic" "Service Worker Schematic" "AI Config Schematic"; do
    pnpm bazel test //packages/schematics/angular:test --nocache_test_results --test_output=all "--test_arg=--filter=^($d) "
  done
Web Worker Schematic       5 specs, 0 failures   PASSED in 0.6s
Service Worker Schematic  12 specs, 0 failures   PASSED in 0.7s
AI Config Schematic       12 specs, 0 failures   PASSED in 0.6s
```

3 つとも `it(` の数と specs の数が合います（5・12・12）。44129f66a3 の web-worker の spec は 1 つ目のワーカーだけを作り、test の target の builder も SSR のアプリも扱っていません（22.2.7 の 3 つの修正が it を足しました）。service-worker の spec に `target` の option を渡す it はありません。直すとしたら、次の場所になります。

- **service-worker の 113 行目と schema.json の 16〜20 行目**: `project.targets.get(options.target)` にするか、schema から `target` を消すかのどちらかです。spec は ``should add `serviceWorker` option to build target``（spec の 47 行目）の隣に、`target` を変えたときの it を足すことになります。
- **web-worker の 39 行目**: `name` を正規表現に入れる前にエスケープする（22.2.7 でも同じ）。`.` を含む名前では、ほかの文字にも当たります。
- **ai-config の 103 行目**: 「configuration」の綴り。届かない枝なので spec では確かめられません。

## 聞かれそうな質問

**Q. ng g web-worker を 2 回打つと tsconfig.worker.json はどうなりますか？**

44129f66a3 では 126 行目が毎回 `mergeWith` するので、1 つ目が prettier で整形されたワークスペースでは 2 回目が「A merge conflicted」で止まります。22.2.7 からはファイルがあれば merge せず、1 つの tsconfig をワーカー全部で使います（13 行目の `include` が全部の `*.worker.ts` を含む）。

**Q. ワーカーを起こすコードはどこに入りますか？**

`path` のフォルダで `name` で始まる `.ts` のうち、名前の順で 1 つ目の末尾です（39〜53・71 行目）。`ng g web-worker app` なら `app.ts` ですが、44129f66a3 では SSR のアプリで `app.config.server.ts` に入りました。`--snippet false` なら足しません。

**Q. ng add @angular/pwa --target xxx の target は効きますか？**

`@angular/pwa` の schema にも同じ `target` があり、ng-add はそれを service-worker の schematic にそのまま渡しますが（[ngsw.json の章](../sw/03-sw-cli-build.md)の 5 節）、service-worker は読みません。113 行目はいつも `build` の target を書き換えます（2019 年の 8e70f18e0c から）。

**Q. ai-config は既存の CLAUDE.md や .mcp.json を上書きしますか？**

Markdown は上書きせず警告します（134〜144 行目）。JSON の MCP の設定は、`mcpServers`（vscode は `servers`）に `angular-cli` を足し、ほかのサーバーは残します（52〜59 行目）。TOML は `[mcp_servers.angular-cli]` の行が無いときだけ末尾に足します。

**Q. AGENTS.md の中身はどこで管理されていますか？**

`@angular/core` の `resources/best-practices.md` です。@schematics/angular のソースには無く、パッケージを作るときに bazel の genrule がそのファイルを `ai-config/files/__bestPracticesName__.template` として写します。

## 読み終えて

- web-worker は `<name>.worker.ts`・共有の `tsconfig.worker.json`・`webWorkerTsConfig`・隣のファイルの末尾のコードの 4 つ。44129f66a3 の後に 3 つの不具合（test の target・2 つ目の merge・SSR の設定への snippet）が 22.2.7 で直った。
- service-worker の NgModule の道は `ServiceWorkerModule.register` を文字列で `imports` に足す。schema の `target` は 2019 年から読まれていない。
- ai-config はツールごとに Markdown と MCP の設定を作り、Markdown は上書きせず、JSON はサーバーを足し、TOML は末尾に足す。

---

← 前: [設定を足す schematic：config・environments・tailwind・vitest-browser](10-sgen-config.md)  
次: [spec と issue を読む：@schematics/angular の作る側を固めているもの](12-sgen-tests-issues.md) →
