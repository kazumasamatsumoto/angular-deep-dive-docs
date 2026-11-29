[目次](../README.md) › [ng new と ng generate の schematic を読む：@schematics/angular の作る側](README.md) › 第 8 回 / 全 12 回

# SSR を足す schematic：ssr

> ssr/index.ts・tty.ts・files/\*：server.ts の雛形（@angular/ssr/node と CommonEngine）、outputMode・ssr.entry・allowedHosts の書き換え、outputPath の形と script、ssr の option と依存、builder の種類による分かれ道、使われていない tty.ts。

angular/angular-cli · 読了 約 12 分 · 発展 · [サイトで読む（デモが動きます）](https://angular-deep-dive-cyan.vercel.app/chapter/sgen-ssr)

---

この章で分かること: `ssr` の schematic が、まず[前の回の server](07-sgen-server.md)を呼び、そのうえで Express の `server.ts` を置き、application builder なら `build` の option を `outputMode: 'server'`・`ssr.entry`・`security.allowedHosts` に書き換え、古い browser builder なら `serve-ssr` と `prerender` の target を足す仕組みです。`outputPath` の形で `server.ts` の中のパスと package.json の script が変わるところも、記録で確かめます。

読む対象は angular-cli（44129f66a3）の `packages/schematics/angular/ssr/` の `index.ts`（397 行）・`tty.ts`（22 行）・`schema.json`・`files/` の 2 つの `server.ts.template` です。ふつうは `ng add @angular/ssr`（`@angular/ssr` の ng-add が `@schematics/angular` の ssr を呼ぶ）か、`ng new --ssr`（[第 2 回](02-sgen-application.md)）から走ります。できた `server.ts` の `AngularNodeAppEngine`・`createNodeRequestHandler` の中身は[server.ts の入口の章](../ssrl/02-ssrl-handlers.md)、`allowedHosts` の検査は[ホストの検査の章](../ssrx/04-ssrx-host-validation.md)、webpack の `ssr-dev-server` と `prerender` の builder は[server builder の章](../bwp/07-bwp-server-ssr.md)と[prerender の章](../bwp/08-bwp-prerender-appshell.md)です。

1. [1. ng new の schematic](01-sgen-ng-new.md)
2. [2. アプリを作る schematic](02-sgen-application.md)
3. [3. アプリの雛形](03-sgen-application-files.md)
4. [4. ライブラリを作る schematic](04-sgen-library.md)
5. [5. ng generate の小さな schematic](05-sgen-small-generators.md)
6. [6. NgModule の schematic](06-sgen-module.md)
7. [7. サーバーの入口を足す schematic](07-sgen-server.md)
8. **8. SSR を足す schematic**（この章）
9. [9. app-shell の schematic](09-sgen-app-shell.md)
10. [10. 設定を足す schematic](10-sgen-config.md)
11. [11. web-worker・service-worker・ai-config](11-sgen-workers-ai.md)
12. [12. spec と issue](12-sgen-tests-issues.md)

> [!TIP]
> **新卒エンジニアへ**
>
> **outputMode** は application builder の option で、`'static'` はビルドのときに全ページを HTML にするだけ、`'server'` はリクエストごとにサーバーで描くための Node のサーバー（`server.mjs`）も出力します。**Express** は Node の小さな Web サーバーのライブラリで、`server.ts` はその上に静的ファイルの配信と Angular の描画をつなぎます。

### 全体の流れ

- 👤 `ng add @angular/ssr` — 利用者
  - `ssrSchematic(options)` — ssr/index.ts 368
    - `schematic('server', { ...options, skipInstall: true })` — index.ts 377 — *第 7 回。install はここではしない*
    - `updateApplicationBuilderWorkspaceConfigRule`・`updateApplicationBuilderTsConfigRule` — index.ts 173・143 — *application builder のとき*
    - `updateWebpackBuilderServerTsConfigRule`・`updateWebpackBuilderWorkspaceConfigRule` — index.ts 285・222 — *browser builder のとき*
    - `addServerFile` — index.ts 337 — *server.ts の雛形*
    - `addScriptsRule` → `addDependencies` — index.ts 116・309 — *package.json*

## 1. option は 2 つ、tty.ts はどこからも使われていない

📄 `angular-cli/packages/schematics/angular/ssr/schema.json` L1–23 （▶ の行: 6, 8, 15, 22）

```json
 1 │ {
 2 │   "$schema": "http://json-schema.org/draft-07/schema",
 3 │   "$id": "SchematicsAngularSSR",
 4 │   "title": "Angular SSR Options Schema",
 5 │   "type": "object",
 6 ▶   "description": "Enables Server-Side Rendering (SSR) for your Angular application. SSR allows your app to be rendered on the server, which can significantly improve its initial load performance and Search Engine Optimization (SEO). This schematic configures your project for SSR, generating the necessary files and making the required modifications to your project's structure.",
 7 │   "properties": {
 8 ▶     "project": {
 9 │       "type": "string",
10 │       "description": "The name of the project you want to enable SSR for.",
11 │       "$default": {
12 │         "$source": "projectName"
13 │       }
14 │     },
15 ▶     "skipInstall": {
16 │       "description": "Skip the automatic installation of packages. You will need to manually install the dependencies later.",
17 │       "type": "boolean",
18 │       "default": false
19 │     }
20 │   },
21 │   "required": ["project"],
22 ▶   "additionalProperties": false
23 │ }
```

option は 8 行目の `project` と 15 行目の `skipInstall` だけで、`x-prompt`（対話で聞く質問）はありません。22 行目の `additionalProperties: false` で、これ以外の option は検証で落ちます。collection.json でも `hidden: true` です。

📄 `angular-cli/packages/schematics/angular/ssr/tty.ts` L9–22 （▶ の行: 14, 16, 18, 21）

```ts
 9 │ function _isTruthy(value: undefined | string): boolean {
10 │   // Returns true if value is a string that is anything but 0 or false.
11 │   return value !== undefined && value !== '0' && value.toUpperCase() !== 'FALSE';
12 │ }
13 │ 
14 ▶ export function isTTY(): boolean {
15 │   // If we force TTY, we always return true.
16 ▶   const force = process.env['NG_FORCE_TTY'];
17 │   if (force !== undefined) {
18 ▶     return _isTruthy(force);
19 │   }
20 │ 
21 ▶   return !!process.stdout.isTTY && !_isTruthy(process.env['CI']);
22 │ }
```

`tty.ts` の `isTTY` は、16〜18 行目の `NG_FORCE_TTY` を優先し、なければ 21 行目で「標準出力が端末で、`CI` が立っていない」かを返します。ところが 44129f66a3 の `packages/schematics` に、この関数を import するファイルはありません（`git grep "tty'"` が 0 件、main も同じ）。下の記録のとおり、これは「server routing を使うか」を対話で聞いていた頃の部品で、18e13e2cee（2025-03-13）が `--server-routing` と質問を消したときに、`index.ts` の import だけが消えてファイルが残りました。npm の 22.2.7 にも `ssr/tty.js` として入っています。

📄 `この schematic の行を入れた・消したコミット（../angular-cli で）`

```
$ git show 18e13e2cee --stat   # 2025-03-13、feat(@schematics/angular): remove `--server-routing` option
BREAKING CHANGE: `--server-routing` option has been removed from several schematics.
Server routing will be used when using the application builder.
$ git show 18e13e2cee -- packages/schematics/angular/ssr/index.ts
-import { isTTY } from './tty';
 ...
-      outputMode: options.serverRouting ? 'server' : undefined,
-      prerender: options.serverRouting ? undefined : true,
+      outputMode: 'server',
 ...
-// Wrap inquirer in a `prompt` function.
-export type Prompt = (message: string, defaultValue: boolean) => Promise<boolean>;
 ...
-/** Returns whether or not server routing is enabled, potentially prompting the user if necessary. */
-async function isServerRoutingEnabled(
（ssr/tty.ts は消されずに残った。44129f66a3 でも main でも、tty.ts を import するファイルは無い）

$ git show 6cf621c905 -- packages/schematics/angular/ssr   # 2026-02-23、fix(@angular/ssr): validate host headers to prevent header-based SSRF
+      security: {
+        ...((buildTarget.options?.security as JsonObject | undefined) ?? {}),
+        allowedHosts: [],
+      },
 ...（server-builder/server.ts.template）
-  const commonEngine = new CommonEngine();
+  const commonEngine = new CommonEngine({
+    allowedHosts: [/* Configure your hosts here */]
+  });

$ git show 8ac515699c -- packages/schematics/angular/ssr/files   # 2025-09-29、Out of the box support for PM2
-if (isMainModule(import.meta.url)) {
+if (isMainModule(import.meta.url) || process.env.pm_id) {
（57075a31ad で process.env['pm_id'] の書き方に）
```

📄 `angular-cli/packages/schematics/angular/ssr/index.ts` L368–397 （▶ の行: 370–371, 373–374, 377, 379, 381, 383–384, 387–388, 390–392）

```ts
368 │ const ssrSchematic: RuleFactory<SSROptions> = createProjectSchematic(
369 │   async (options, { project, tree, context }) => {
370 ▶     const browserEntryPoint = await getMainFilePath(tree, options.project);
371 ▶     const isStandalone = isStandaloneApp(tree, browserEntryPoint);
372 │ 
373 ▶     const usingApplicationBuilder = isUsingApplicationBuilder(project);
374 ▶     const sourceRoot = project.sourceRoot ?? join(project.root, 'src');
375 │ 
376 │     return chain([
377 ▶       schematic('server', {
378 │         ...options,
379 ▶         skipInstall: true,
380 │       }),
381 ▶       ...(usingApplicationBuilder
382 │         ? [
383 ▶             updateApplicationBuilderWorkspaceConfigRule(sourceRoot, options, context),
384 ▶             updateApplicationBuilderTsConfigRule(options),
385 │           ]
386 │         : [
387 ▶             updateWebpackBuilderServerTsConfigRule(options),
388 ▶             updateWebpackBuilderWorkspaceConfigRule(sourceRoot, options),
389 │           ]),
390 ▶       addServerFile(sourceRoot, options, isStandalone),
391 ▶       addScriptsRule(options, usingApplicationBuilder),
392 ▶       addDependencies(options, usingApplicationBuilder),
393 │     ]);
394 │   },
395 │ );
396 │ 
397 │ export default ssrSchematic;
```

377〜380 行目で、まず server の schematic を `skipInstall: true` で呼びます。server が足す 3 つの依存は package.json に書かれるだけで、install の task は 392 行目の ssr 自身の `addDependencies` が予約する 1 つにまとまります（記録の task は 1 つ）。server が既に足してあれば、[第 7 回](07-sgen-server.md)の 1 節で見た `noop()` で何も起きず、そのまま ssr の書き換えに進みます。381〜389 行目が builder による分かれ道で、373 行目の判定は server と同じ `isUsingApplicationBuilder` です。370〜371 行目の standalone の判定は、390 行目の webpack 側の `server.ts` の import の書き方にだけ使います。

## 2. application builder：outputPath の形を読み、build の option を書き換える

📄 `angular-cli/packages/schematics/angular/ssr/index.ts` L76–114 （▶ の行: 87, 89, 91–93, 96–98, 100, 110–112）

```ts
 76 │ ): Promise<{ browser: string; server: string; base: string }> {
 77 │   // Generate new output paths
 78 │   const target = 'build';
 79 │   const workspace = await readWorkspace(host);
 80 │   const project = workspace.projects.get(projectName);
 81 │   const architectTarget = project?.targets.get(target);
 82 │ 
 83 │   if (!architectTarget?.options) {
 84 │     throw new SchematicsException(`Cannot find 'options' for ${projectName} ${target} target.`);
 85 │   }
 86 │ 
 87 ▶   let { outputPath } = architectTarget.options;
 88 │   // Use default if not explicitly specified
 89 ▶   outputPath ??= join('dist', projectName);
 90 │ 
 91 ▶   const defaultDirs = {
 92 ▶     server: DEFAULT_SERVER_DIR,
 93 ▶     browser: DEFAULT_BROWSER_DIR,
 94 │   };
 95 │ 
 96 ▶   if (outputPath && isJsonObject(outputPath)) {
 97 ▶     return {
 98 ▶       ...defaultDirs,
 99 │       // eslint-disable-next-line @typescript-eslint/no-explicit-any
100 ▶       ...(outputPath as any),
101 │     };
102 │   }
103 │ 
104 │   if (typeof outputPath !== 'string') {
105 │     throw new SchematicsException(
106 │       `outputPath for ${projectName} ${target} target is not a string.`,
107 │     );
108 │   }
109 │ 
110 ▶   return {
111 ▶     base: outputPath,
112 ▶     ...defaultDirs,
113 │   };
114 │ }
```

`outputPath` を書いていなければ 89 行目で `dist/<project>` とし、110〜113 行目で `{ base, server: 'server', browser: 'browser' }` を返します。オブジェクトで書いてあれば、96〜102 行目で既定の `server`・`browser` の上に書いた値を重ねます。この返り値が 3 節の `server.ts` のパスと 4 節の script に入ります。

📄 `angular-cli/packages/schematics/angular/ssr/index.ts` L173–205 （▶ の行: 184–186, 188–189, 193, 196–198, 200, 202）

```ts
173 │ function updateApplicationBuilderWorkspaceConfigRule(
174 │   projectSourceRoot: string,
175 │   options: SSROptions,
176 │   { logger }: SchematicContext,
177 │ ): Rule {
178 │   return updateWorkspace((workspace) => {
179 │     const buildTarget = workspace.projects.get(options.project)?.targets.get('build');
180 │     if (!buildTarget) {
181 │       return;
182 │     }
183 │ 
184 ▶     let outputPath = buildTarget.options?.outputPath;
185 ▶     if (outputPath && isJsonObject(outputPath)) {
186 ▶       if (outputPath.browser === '') {
187 │         const base = outputPath.base as string;
188 ▶         logger.warn(
189 ▶           `The output location of the browser build has been updated from "${base}" to "${join(
190 │             base,
191 │             DEFAULT_BROWSER_DIR,
192 │           )}".
193 ▶           You might need to adjust your deployment pipeline.`,
194 │         );
195 │ 
196 ▶         if (
197 ▶           (outputPath.media && outputPath.media !== DEFAULT_MEDIA_DIR) ||
198 ▶           (outputPath.server && outputPath.server !== DEFAULT_SERVER_DIR)
199 │         ) {
200 ▶           delete outputPath.browser;
201 │         } else {
202 ▶           outputPath = outputPath.base;
203 │         }
204 │       }
205 │     }
```

1. **186 行目：browser を空文字にしたアプリ**

   `outputPath.browser: ''` は、ブラウザ向けのファイルを `base` の直下に出す書き方です。SSR ではサーバーの束と並べるので、188〜193 行目で「`dist/demo` から `dist/demo/browser` に変わった」と警告します。警告の文は複数行のテンプレート文字列なので、2 行目の先頭に 10 個の空白が入ったまま出ます（記録のログ）。
2. **196〜203 行目：残すか、文字列に戻すか**

   `media` か `server` を既定と違う名前にしていれば、200 行目で `browser` のキーだけを消します（既定の `browser` になる）。どちらも既定なら、202 行目で `outputPath` を `base` の文字列に戻します。

📄 `angular-cli/packages/schematics/angular/ssr/index.ts` L206–220 （▶ の行: 207–211, 213–216）

```ts
206 │ 
207 ▶     buildTarget.options = {
208 ▶       ...buildTarget.options,
209 ▶       security: {
210 ▶         ...((buildTarget.options?.security as JsonObject | undefined) ?? {}),
211 ▶         allowedHosts: [],
212 │       },
213 ▶       outputPath,
214 ▶       outputMode: 'server',
215 ▶       ssr: {
216 ▶         entry: join(projectSourceRoot, 'server.ts'),
217 │       },
218 │     };
219 │   });
220 │ }
```

207〜218 行目で `build.options` を作り直します。214 行目の `outputMode: 'server'` は、server が書いた `'static'` を上書きします。215〜217 行目の `ssr.entry` が 3 節の `server.ts` です。209〜212 行目の `security` は、今の `security` のほかのキー（`autoCsp` など）は残しますが、**`allowedHosts` は今の値を見ずに `[]` にします**。記録の「allowedHosts がある」と「2 回目の ssr」では、`["example.com"]` が `[]` に戻りました。6cf621c905（2026-02-23、Host ヘッダーの検査を入れた修正）で足された行です。空の配列が何を許すかは[ホストの検査の章](../ssrx/04-ssrx-host-validation.md)です。

📄 `angular-cli/packages/schematics/angular/ssr/index.ts` L143–171 （▶ の行: 152, 161–162, 168–169）

```ts
143 │ function updateApplicationBuilderTsConfigRule(options: SSROptions): Rule {
144 │   return async (host) => {
145 │     const workspace = await readWorkspace(host);
146 │     const project = workspace.projects.get(options.project);
147 │     const buildTarget = project?.targets.get('build');
148 │     if (!buildTarget || !buildTarget.options) {
149 │       return;
150 │     }
151 │ 
152 ▶     const tsConfigPath = buildTarget.options.tsConfig;
153 │     if (!tsConfigPath || typeof tsConfigPath !== 'string') {
154 │       // No tsconfig path
155 │       return;
156 │     }
157 │ 
158 │     const json = new JSONFile(host, tsConfigPath);
159 │ 
160 │     // Skip adding the files entry if the server entry would already be included
161 ▶     const include = json.get(['include']);
162 ▶     if (Array.isArray(include) && include.includes('src/**/*.ts')) {
163 │       return;
164 │     }
165 │ 
166 │     const filesPath = ['files'];
167 │     const files = new Set((json.get(filesPath) as string[] | undefined) ?? []);
168 ▶     files.add('src/server.ts');
169 ▶     json.modify(filesPath, [...files]);
170 │   };
171 │ }
```

`tsconfig.app.json` は server と同じ考え方で、`include` に `'src/**/*.ts'` があれば何もせず（162 行目）、なければ `files` に `src/server.ts` を足します（168 行目）。`types` の `node` は server の側で足してあります。

## 3. server.ts の雛形（application builder）

📄 `angular-cli/packages/schematics/angular/ssr/index.ts` L337–366 （▶ の行: 349–352, 355, 359–360, 362）

```ts
337 │ function addServerFile(
338 │   projectSourceRoot: string,
339 │   options: ServerOptions,
340 │   isStandalone: boolean,
341 │ ): Rule {
342 │   return async (host) => {
343 │     const projectName = options.project;
344 │     const workspace = await readWorkspace(host);
345 │     const project = workspace.projects.get(projectName);
346 │     if (!project) {
347 │       throw new SchematicsException(`Invalid project name (${projectName})`);
348 │     }
349 ▶     const usingApplicationBuilder = isUsingApplicationBuilder(project);
350 ▶     const browserDistDirectory = usingApplicationBuilder
351 ▶       ? (await getApplicationBuilderOutputPaths(host, projectName)).browser
352 ▶       : await getLegacyOutputPaths(host, projectName, 'build');
353 │ 
354 │     return mergeWith(
355 ▶       apply(url(`./files/${usingApplicationBuilder ? 'application-builder' : 'server-builder'}`), [
356 │         applyTemplates({
357 │           ...strings,
358 │           ...options,
359 ▶           browserDistDirectory,
360 ▶           isStandalone,
361 │         }),
362 ▶         move(projectSourceRoot),
363 │       ]),
364 │     );
365 │   };
366 │ }
```

雛形に渡す `browserDistDirectory` は、application builder なら 351 行目で 2 節の返り値の `browser`（ふつうは `'browser'`）、webpack なら 352 行目で `build` の `outputPath` そのもの（[第 7 回](07-sgen-server.md)の 4 節で `dist/<project>/browser` に書き換えてある）です。355 行目で雛形のフォルダを選び、362 行目で `src/` に置きます。

📄 `angular-cli/packages/schematics/angular/ssr/files/application-builder/server.ts.template` L1–36 （▶ の行: 1–3, 6, 10, 13, 30–34）

````
 1 ▶ import {
 2 ▶   AngularNodeAppEngine,
 3 ▶   createNodeRequestHandler,
 4 │   isMainModule,
 5 │   writeResponseToNodeResponse,
 6 ▶ } from '@angular/ssr/node';
 7 │ import express from 'express';
 8 │ import { join } from 'node:path';
 9 │ 
10 ▶ const browserDistFolder = join(import.meta.dirname, '../<%= browserDistDirectory %>');
11 │ 
12 │ const app = express();
13 ▶ const angularApp = new AngularNodeAppEngine();
14 │ 
15 │ /**
16 │  * Example Express Rest API endpoints can be defined here.
17 │  * Uncomment and define endpoints as necessary.
18 │  *
19 │  * Example:
20 │  * ```ts
21 │  * app.get('/api/{*splat}', (req, res) => {
22 │  *   // Handle API request
23 │  * });
24 │  * ```
25 │  */
26 │ 
27 │ /**
28 │  * Serve static files from /<%= browserDistDirectory %>
29 │  */
30 ▶ app.use(
31 ▶   express.static(browserDistFolder, {
32 ▶     maxAge: '1y',
33 ▶     index: false,
34 ▶     redirect: false,
35 │   }),
36 │ );
````

10 行目、ブラウザ向けのファイルの場所は `import.meta.dirname`（ビルドされた `server.mjs` のフォルダ）からの `../browser` です。出力は `dist/demo/server/server.mjs` と `dist/demo/browser/` なので、起動したときのカレントディレクトリに左右されません。30〜36 行目の `express.static` は、1 年のキャッシュ（32 行目）を付け、`index.html` を返さず（33 行目）、フォルダへのリダイレクトもしません（34 行目）。`/` などのページは静的ファイルとしてではなく、次の描画に回すためです。

📄 `angular-cli/packages/schematics/angular/ssr/files/application-builder/server.ts.template` L37–68 （▶ の行: 41–43, 45, 47, 54–55, 68）

```
37 │ 
38 │ /**
39 │  * Handle all other requests by rendering the Angular application.
40 │  */
41 ▶ app.use((req, res, next) => {
42 ▶   angularApp
43 ▶     .handle(req)
44 │     .then((response) =>
45 ▶       response ? writeResponseToNodeResponse(response, res) : next(),
46 │     )
47 ▶     .catch(next);
48 │ });
49 │ 
50 │ /**
51 │  * Start the server if this module is the main entry point, or it is ran via PM2.
52 │  * The server listens on the port defined by the `PORT` environment variable, or defaults to 4000.
53 │  */
54 ▶ if (isMainModule(import.meta.url) || process.env['pm_id']) {
55 ▶   const port = process.env['PORT'] || 4000;
56 │   app.listen(port, (error) => {
57 │     if (error) {
58 │       throw error;
59 │     }
60 │ 
61 │     console.log(`Node Express server listening on http://localhost:${port}`);
62 │   });
63 │ }
64 │ 
65 │ /**
66 │  * Request handler used by the Angular CLI (for dev-server and during build) or Firebase Cloud Functions.
67 │  */
68 ▶ export const reqHandler = createNodeRequestHandler(app);
```

41〜48 行目、残りのリクエストは 13 行目の `AngularNodeAppEngine` の `handle` に渡し、`Response` が返れば `writeResponseToNodeResponse` で書き、`null` なら `next()`（Express の次の処理、ふつうは 404）です。54 行目、このファイルが直接 `node` で起動されたとき（`isMainModule`）か PM2 から起動されたとき（`pm_id`、8ac515699c）だけ 55〜62 行目で listen します。68 行目の `reqHandler` は、ng serve とビルドの中のプリレンダーが、listen せずにこのアプリを呼ぶための export です（[server.ts の入口の章](../ssrl/02-ssrl-handlers.md)）。

## 4. browser builder：server・serve-ssr・prerender の 3 つの target

📄 `angular-cli/packages/schematics/angular/ssr/index.ts` L222–258 （▶ の行: 234–235, 237–239, 242–245, 248–250）

```ts
222 │ function updateWebpackBuilderWorkspaceConfigRule(
223 │   projectSourceRoot: string,
224 │   options: SSROptions,
225 │ ): Rule {
226 │   return updateWorkspace((workspace) => {
227 │     const projectName = options.project;
228 │     const project = workspace.projects.get(projectName);
229 │     if (!project) {
230 │       return;
231 │     }
232 │ 
233 │     // eslint-disable-next-line @typescript-eslint/no-non-null-assertion
234 ▶     const serverTarget = project.targets.get('server')!;
235 ▶     (serverTarget.options ??= {}).main = join(projectSourceRoot, 'server.ts');
236 │ 
237 ▶     const serveSSRTarget = project.targets.get(SERVE_SSR_TARGET_NAME);
238 ▶     if (serveSSRTarget) {
239 ▶       return;
240 │     }
241 │ 
242 ▶     project.targets.add({
243 ▶       name: SERVE_SSR_TARGET_NAME,
244 ▶       builder: '@angular-devkit/build-angular:ssr-dev-server',
245 ▶       defaultConfiguration: 'development',
246 │       options: {},
247 │       configurations: {
248 ▶         development: {
249 ▶           browserTarget: `${projectName}:build:development`,
250 ▶           serverTarget: `${projectName}:server:development`,
251 │         },
252 │         production: {
253 │           browserTarget: `${projectName}:build:production`,
254 │           serverTarget: `${projectName}:server:production`,
255 │         },
256 │       },
257 │     });
258 │ 
```

📄 `angular-cli/packages/schematics/angular/ssr/index.ts` L259–283 （▶ の行: 259–261, 264, 266, 269）

```ts
259 ▶     const prerenderTarget = project.targets.get(PRERENDER_TARGET_NAME);
260 ▶     if (prerenderTarget) {
261 ▶       return;
262 │     }
263 │ 
264 ▶     project.targets.add({
265 │       name: PRERENDER_TARGET_NAME,
266 ▶       builder: '@angular-devkit/build-angular:prerender',
267 │       defaultConfiguration: 'production',
268 │       options: {
269 ▶         routes: ['/'],
270 │       },
271 │       configurations: {
272 │         production: {
273 │           browserTarget: `${projectName}:build:production`,
274 │           serverTarget: `${projectName}:server:production`,
275 │         },
276 │         development: {
277 │           browserTarget: `${projectName}:build:development`,
278 │           serverTarget: `${projectName}:server:development`,
279 │         },
280 │       },
281 │     });
282 │   });
283 │ }
```

1. **234〜235 行目：server の target の main を server.ts に**

   server が作った `main: src/main.server.ts` を `src/server.ts` に書き換えます。234 行目の `!` は「server が先に target を足している」ことを前提にしています（chain の順、1 節の 377 行目）。
2. **237〜257 行目：serve-ssr**

   `@angular-devkit/build-angular:ssr-dev-server` に、`build` と `server` の同じ名前の設定をつなぎます。既にあれば 239 行目で **関数ごと return するので、264 行目の prerender も足されません**。記録の「serve-ssr の target だけ先にある」では prerender の target は無いまま、package.json には 4 節の `"prerender": "ng run demo:prerender"` の script が足されました。
3. **259〜281 行目：prerender**

   `routes: ['/']` だけをプリレンダーする target です。既定の設定は `production`（267 行目）。

📄 `angular-cli/packages/schematics/angular/ssr/index.ts` L285–307 （▶ の行: 289, 294, 300–304）

```ts
285 │ function updateWebpackBuilderServerTsConfigRule(options: SSROptions): Rule {
286 │   return async (host) => {
287 │     const workspace = await readWorkspace(host);
288 │     const project = workspace.projects.get(options.project);
289 ▶     const serverTarget = project?.targets.get('server');
290 │     if (!serverTarget || !serverTarget.options) {
291 │       return;
292 │     }
293 │ 
294 ▶     const tsConfigPath = serverTarget.options.tsConfig;
295 │     if (!tsConfigPath || typeof tsConfigPath !== 'string') {
296 │       // No tsconfig path
297 │       return;
298 │     }
299 │ 
300 ▶     const tsConfig = new JSONFile(host, tsConfigPath);
301 ▶     const filesAstNode = tsConfig.get(['files']);
302 ▶     const serverFilePath = 'src/server.ts';
303 ▶     if (Array.isArray(filesAstNode) && !filesAstNode.some(({ text }) => text === serverFilePath)) {
304 ▶       tsConfig.modify(['files'], [...filesAstNode, serverFilePath]);
305 │     }
306 │   };
307 │ }
```

`tsconfig.server.json`（server が作った）の `files` に `src/server.ts` を足します。303 行目、`files` が配列で、まだ入っていないときだけです。記録では `files` が `["src/main.server.ts", "src/server.ts"]` になりました。

📄 `angular-cli/packages/schematics/angular/ssr/files/server-builder/server.ts.template` L1–29 （▶ の行: 2, 6, 9, 11–12, 16–17, 26）

```
 1 │ import { APP_BASE_HREF } from '@angular/common';
 2 ▶ import { CommonEngine } from '@angular/ssr/node';
 3 │ import express from 'express';
 4 │ import { existsSync } from 'node:fs';
 5 │ import { join } from 'node:path';
 6 ▶ import <% if (isStandalone) { %>bootstrap<% } else { %>AppServerModule<% } %> from './main.server';
 7 │ 
 8 │ // The Express app is exported so that it can be used by serverless Functions.
 9 ▶ export function app(): express.Express {
10 │   const server = express();
11 ▶   const distFolder = join(process.cwd(), '<%= browserDistDirectory %>');
12 ▶   const indexHtml = existsSync(join(distFolder, 'index.original.html'))
13 │     ? join(distFolder, 'index.original.html')
14 │     : join(distFolder, 'index.html');
15 │ 
16 ▶   const commonEngine = new CommonEngine({
17 ▶     allowedHosts: [/* Configure your hosts here */]
18 │   });
19 │ 
20 │   server.set('view engine', 'html');
21 │   server.set('views', distFolder);
22 │ 
23 │   // Example Express Rest API endpoints
24 │   // server.get('/api/{*splat}', (req, res) => { });
25 │   // Serve static files from /browser
26 ▶   server.use(express.static(distFolder, {
27 │     maxAge: '1y',
28 │     index: false,
29 │   }));
```

📄 `angular-cli/packages/schematics/angular/ssr/files/server-builder/server.ts.template` L30–48 （▶ の行: 33, 36–39, 41）

```
30 │ 
31 │   // All regular routes use the Angular engine
32 │   server.use((req, res, next) => {
33 ▶     const { protocol, originalUrl, baseUrl, headers } = req;
34 │ 
35 │     commonEngine
36 ▶       .render({
37 ▶         <% if (isStandalone) { %>bootstrap<% } else { %>bootstrap: AppServerModule<% } %>,
38 ▶         documentFilePath: indexHtml,
39 ▶         url: `${protocol}://${headers.host}${originalUrl}`,
40 │         publicPath: distFolder,
41 ▶         providers: [{ provide: APP_BASE_HREF, useValue: baseUrl }],
42 │       })
43 │       .then((html) => res.send(html))
44 │       .catch((err) => next(err));
45 │   });
46 │ 
47 │   return server;
48 │ }
```

📄 `angular-cli/packages/schematics/angular/ssr/files/server-builder/server.ts.template` L49–74 （▶ の行: 67–68, 70–71, 74）

```
49 │ 
50 │ function run(): void {
51 │   const port = process.env['PORT'] || 4000;
52 │ 
53 │   // Start up the Node server
54 │   const server = app();
55 │   server.listen(port, (error) => {
56 │     if (error) {
57 │       throw error;
58 │     }
59 │ 
60 │     console.log(`Node Express server listening on http://localhost:${port}`);
61 │   });
62 │ }
63 │ 
64 │ // Webpack will replace 'require' with '__webpack_require__'
65 │ // '__non_webpack_require__' is a proxy to Node 'require'
66 │ // The below code is to ensure that the server is run only when not requiring the bundle.
67 ▶ declare const __non_webpack_require__: NodeRequire;
68 ▶ const mainModule = __non_webpack_require__.main;
69 │ const moduleFilename = mainModule && mainModule.filename || '';
70 ▶ if (moduleFilename === __filename || moduleFilename.includes('iisnode')) {
71 ▶   run();
72 │ }
73 │ 
74 ▶ export default <% if (isStandalone) { %>bootstrap<% } else { %>AppServerModule<% } %>;
```

webpack の側の `server.ts` は `CommonEngine` を使う古い形です（[CommonEngine の章](../ssrl/03-ssrl-common-engine.md)）。6 行目と 37 行目の `<% if (isStandalone) %>` で、`bootstrap` 関数か `AppServerModule` かを選びます。11 行目、ブラウザ向けのファイルの場所は **`process.cwd()` からの `dist/demo/browser`** で、ワークスペースの根で起動しないと見つかりません（application builder の 10 行目と違う）。16〜18 行目の `allowedHosts` は空の配列のまま置かれ、39 行目で `Host` ヘッダーから URL を組みます。67〜72 行目、webpack の束の中では `require` が `__webpack_require__` に置き換わるので、`__non_webpack_require__.main` で「直接起動されたか」を見ます。

### package.json：script と依存

📄 `angular-cli/packages/schematics/angular/ssr/index.ts` L116–141 （▶ の行: 119, 124–125, 127, 129–135, 139）

```ts
116 │ function addScriptsRule({ project }: SSROptions, isUsingApplicationBuilder: boolean): Rule {
117 │   return async (host) => {
118 │     const pkgPath = '/package.json';
119 ▶     const pkg = host.readJson(pkgPath) as { scripts?: Record<string, string> } | null;
120 │     if (pkg === null) {
121 │       throw new SchematicsException('Could not find package.json');
122 │     }
123 │ 
124 ▶     if (isUsingApplicationBuilder) {
125 ▶       const { base, server } = await getApplicationBuilderOutputPaths(host, project);
126 │       pkg.scripts ??= {};
127 ▶       pkg.scripts[`serve:ssr:${project}`] = `node ${join(base, server)}/server.mjs`;
128 │     } else {
129 ▶       const serverDist = await getLegacyOutputPaths(host, project, 'server');
130 ▶       pkg.scripts = {
131 ▶         ...pkg.scripts,
132 ▶         'dev:ssr': `ng run ${project}:${SERVE_SSR_TARGET_NAME}`,
133 ▶         'serve:ssr': `node ${serverDist}/main.js`,
134 ▶         'build:ssr': `ng build && ng run ${project}:server`,
135 ▶         'prerender': `ng run ${project}:${PRERENDER_TARGET_NAME}`,
136 │       };
137 │     }
138 │ 
139 ▶     host.overwrite(pkgPath, JSON.stringify(pkg, null, 2));
140 │   };
141 │ }
```

📄 `angular-cli/packages/schematics/angular/ssr/index.ts` L44–71 （▶ の行: 44–45, 63–65, 70）

```ts
44 ▶ const SERVE_SSR_TARGET_NAME = 'serve-ssr';
45 ▶ const PRERENDER_TARGET_NAME = 'prerender';
46 │ const DEFAULT_BROWSER_DIR = 'browser';
47 │ const DEFAULT_MEDIA_DIR = 'media';
48 │ const DEFAULT_SERVER_DIR = 'server';
49 │ 
50 │ async function getLegacyOutputPaths(
51 │   host: Tree,
52 │   projectName: string,
53 │   target: 'server' | 'build',
54 │ ): Promise<string> {
55 │   // Generate new output paths
56 │   const workspace = await readWorkspace(host);
57 │   const project = workspace.projects.get(projectName);
58 │   const architectTarget = project?.targets.get(target);
59 │   if (!architectTarget?.options) {
60 │     throw new SchematicsException(`Cannot find 'options' for ${projectName} ${target} target.`);
61 │   }
62 │ 
63 ▶   const { outputPath } = architectTarget.options;
64 ▶   if (typeof outputPath !== 'string') {
65 ▶     throw new SchematicsException(
66 │       `outputPath for ${projectName} ${target} target is not a string.`,
67 │     );
68 │   }
69 │ 
70 ▶   return outputPath;
71 │ }
```

application builder では 127 行目で `serve:ssr:<project>` を 1 つ足し、値は 2 節の `base` と `server` をつないだ `node dist/demo/server/server.mjs` です。webpack では 130〜136 行目で 4 つの script を足し、`serve:ssr` は 50〜71 行目の `getLegacyOutputPaths` が返す server の target の `outputPath` から `node dist/demo/server/main.js` になります。130 行目は今の `scripts` を先に展開してから同じ名前で書くので、`dev:ssr` などを自分で書いていても上書きされます。139 行目は package.json を `JSON.stringify(pkg, null, 2)` で書き直すので、元の字下げや最後の改行の有無は保たれません。

📄 `angular-cli/packages/schematics/angular/ssr/index.ts` L309–335 （▶ の行: 310, 313, 316, 318, 321, 325, 327）

```ts
309 │ function addDependencies({ skipInstall }: SSROptions, isUsingApplicationBuilder: boolean): Rule {
310 ▶   const install = skipInstall ? InstallBehavior.None : InstallBehavior.Auto;
311 │ 
312 │   const rules: Rule[] = [
313 ▶     addDependency('express', latestVersions['express'], {
314 │       type: DependencyType.Default,
315 │       install,
316 ▶       existing: ExistingBehavior.Replace,
317 │     }),
318 ▶     addDependency('@types/express', latestVersions['@types/express'], {
319 │       type: DependencyType.Dev,
320 │       install,
321 ▶       existing: ExistingBehavior.Replace,
322 │     }),
323 │   ];
324 │ 
325 ▶   if (!isUsingApplicationBuilder) {
326 │     rules.push(
327 ▶       addDependency('browser-sync', latestVersions['browser-sync'], {
328 │         type: DependencyType.Dev,
329 │         install,
330 │       }),
331 │     );
332 │   }
333 │ 
334 │   return chain(rules);
335 │ }
```

313〜322 行目の `express` と `@types/express` は `ExistingBehavior.Replace` で、既に違う版が書いてあっても CLI の版（`^5.1.0`・`^5.0.1`）に置き換えます。webpack のときだけ 325〜332 行目で `browser-sync`（`ssr-dev-server` が使う）を足します。`addDependency` の `existing` の意味は[依存を足す章](../sca/03-sca-dependency.md)です。

## 5. 記録：builder と outputPath を変えて ssr を足す

> **🧪 DEMO — ssr の書き換え（記録）**
>
> 記録のスクリプト（`rec-ssr.cjs`）が、@schematics/angular 22.2.7 を Node v24.22.1 で動かしたものです。[第 7 回](07-sgen-server.md)と同じく `SchematicTestRunner` で `workspace` → `application` を作り、場合ごとに angular.json を書き換えてから `ssr` を走らせ、前後の Tree を比べました。npm install は実行していません。npm の 22.2.7 の `ssr/` は 44129f66a3 と同じ中身です（`git diff 44129f66a3 v22.2.7 -- packages/schematics/angular/ssr` が空）。
>
> builder と standalone かで並べた表です（既定は package.json のキー）。
>
> outputPath の形ごとの結果です（application builder・standalone）。
>
> 1 つずつの中身です。`src/server.ts`・`app.config.server.ts`・`app.routes.server.ts` は「ファイル」から開けます。
>
> `ssr` を option `{"project":"demo"}` で走らせた記録（22.2.7）。作られたファイル 4・書き換えられたファイル 4・予約された task 1。
>
> ▶ [このデモはサイトで動かせます](https://angular-deep-dive-cyan.vercel.app/chapter/sgen-ssr)

記録から読めることです。

- **package.json**: application builder は script 1 つ・依存 5 つ。browser builder は script 4 つ・依存 6 つ（`browser-sync` が増える）。
- **angular.json**: application builder は `build.options` の 4 キー（`server`・`outputMode: "server"`・`security.allowedHosts: []`・`ssr.entry`）。browser builder は `server`・`serve-ssr`・`prerender` の 3 つの target が 25 キーで増えました。
- **outputPath**: `browser: ''` は警告のうえで消え、`server` を変えていれば script も `dist/demo/node/server.mjs` になります。`browser: 'public'` なら `server.ts` の 10 行目が `'../public'` になりました。
- **2 回目**: 2 回目の ssr はファイルを作らず、`allowedHosts` だけを `[]` に戻しました。`server.ts` は 1 回目と同じ中身なので、`mergeWith` はぶつかりません。

## テストと直し方

| spec | describe / it（行） | 固めているもの |
| --- | --- | --- |
| `ssr/index_spec.ts` | `non standalone application`（40）: express の依存（58）・install の task（66）・tsconfig に足さない（73）／足す（82） | 4 節の 313 行目、2 節の 161〜169 行目 |
| `standalone application`（98）: script（122）・`outputPath.browser` と `server` を変えたとき（129）・`browser: ''` を消す（150） | 4 節の 127 行目、2 節の 96〜102・184〜205 行目 |   |
| `Legacy browser builder`（176）: tsconfig.server.json（217）・main への export（227）・`distFolder`（234） | 4 節の 300〜305 行目、webpack の雛形の 11 行目 |   |

📄 `走らせたコマンドと結果`

```
$ cd ~/angular-research/angular-cli   # 44129f66a3、読むだけ
$ pnpm bazel test //packages/schematics/angular:test --nocache_test_results --test_output=all \
    "--test_arg=--filter=^(SSR Schematic) "
10 specs, 0 failures
//packages/schematics/angular:test                                       PASSED in 0.7s
```

`SSR Schematic` で絞ると 10 specs で、`it(` の数と合います。44129f66a3 の spec には、`security.allowedHosts`（211 行目）・`outputMode: 'server'`（214 行目）・`serve-ssr` と `prerender` の target（242・264 行目）を確かめる it がありません。`tty.ts` の spec もありません。直すとしたら、次の場所になります。

- **211 行目**: `allowedHosts: []` を `allowedHosts: existing.allowedHosts ?? []` の形にすれば、今の値が残ります。spec は `standalone application` の中に、`security.allowedHosts` を書いたアプリで ssr を走らせて値が残るかを見る it を足すことになります。
- **239 行目の return**: `serve-ssr` が既にあるときに prerender の追加まで飛ばさないよう、`if (!serveSSRTarget) { … }` で囲む形です。spec は `Legacy browser builder` に、`serve-ssr` だけを先に書いたアプリの it を足します。
- **tty.ts**: どこからも import されていないので、ファイルを消しても ts\_project（BUILD.bazel の `**/*.ts`）の出力から `tty.js` が消えるだけです。
- **188〜193 行目の警告**: 2 行目の字下げが文に入るのは、テンプレート文字列の改行と空白がそのまま入るからです。`+` でつなぐ形にすれば消えます。

## 聞かれそうな質問

**Q. ssr の schematic には server routing を選ぶ option や質問がありますか？**

ありません。schema.json の option は `project` と `skipInstall` だけで `x-prompt` もなく、application builder なら常に 214 行目の `outputMode: 'server'` です。質問は 18e13e2cee（2025-03-13）で消え、そのとき使っていた `tty.ts` だけが残っています。

**Q. server.ts はビルドの後、どのフォルダを静的ファイルとして配りますか？**

application builder の雛形では、10 行目の `join(import.meta.dirname, '../browser')`、つまり `server.mjs` の隣の `browser` フォルダです。`browser` の部分は 351 行目で `outputPath.browser` から決まります。webpack の雛形は `process.cwd()` からのパスです。

**Q. 既に security.allowedHosts を書いているアプリで ssr を走らせるとどうなりますか？**

209〜212 行目で `security` のほかのキーは残りますが、`allowedHosts` は `[]` に置き換わります。記録でも `["example.com"]` が `[]` になりました。

**Q. ssr を足すと npm install は何回走りますか？**

予約される task は 1 つです。377〜380 行目で server を `skipInstall: true` で呼ぶので、server の依存は package.json に書くだけで、392 行目の ssr の依存と一緒に 1 回の install になります。

**Q. browser builder のアプリで ssr を足すと、ng serve で SSR になりますか？**

ng serve（`serve` の target）は変わりません。足されるのは `serve-ssr`（ssr-dev-server）と `prerender` の target と、`dev:ssr` などの script です（242・264・130〜136 行目）。

## 読み終えて

- ssr は server を `skipInstall: true` で呼んでから、`server.ts` と builder ごとの書き換えを重ねる。
- application builder では `outputMode: 'server'`・`ssr.entry`・`security.allowedHosts: []`。`allowedHosts` は今の値を見ずに空になる。
- `outputPath` の `browser` と `server` の名前が、`server.ts` の配信のフォルダと `serve:ssr:<project>` の script に入る。
- webpack の道は `serve-ssr`・`prerender`・4 つの script・`browser-sync`。`server.ts` は `CommonEngine` と `process.cwd()` の形。
- option は 2 つで、対話の質問はない。`tty.ts` は 2025-03 から使われていない。

---

← 前: [サーバーの入口を足す schematic：server](07-sgen-server.md)  
次: [app-shell の schematic](09-sgen-app-shell.md) →
