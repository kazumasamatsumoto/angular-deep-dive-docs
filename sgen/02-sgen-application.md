[目次](../README.md) › [ng new と ng generate の schematic を読む：@schematics/angular の作る側](README.md) › 第 2 回 / 全 12 回

# アプリを作る schematic：application/index.ts

> application/index.ts・schema.json：プロジェクトの場所と名前、angular.json に足す build・serve・test の target、依存の追加、standalone と NgModule、zoneless、スタイルの形式、テストの runner の選び方。

angular/angular-cli · 読了 約 13 分 · 中核 · [サイトで読む（デモが動きます）](https://angular-deep-dive-cyan.vercel.app/chapter/sgen-application)

---

この章で分かること：`ng generate application shop`（と `ng new` の中の `application`）が、プロジェクトの置き場所と名前をどう決め、`angular.json` に `build`・`serve`・`test` の target をどう書き、`package.json` にどの依存を足すかです。standalone か NgModule か、zoneless か zone.js か、スタイルの形式、テストの runner の 4 つで、何が変わるかを記録の表で確かめます。雛形のファイルの中身は[第 3 回](03-sgen-application-files.md)で読みます。

読む対象は angular-cli（44129f66a3）の `packages/schematics/angular/application/index.ts`（422 行）と `application/schema.json` です。`polyfills` の 1 行（303〜308 行目）は[zoneless の章](../zoneless/01-zoneless-default.md)、`test` の target（338〜349 行目）は[unit-test の章](../cli/12-cli-unit-test.md)で引用しているので、ここでは結果だけを使います。`addDependency` の規則は[sca-dependency](../sca/03-sca-dependency.md)、`updateWorkspace` は[sca-change](../sca/01-sca-change.md)です。

1. [1. ng new の schematic](01-sgen-ng-new.md)
2. **2. アプリを作る schematic**（この章）
3. [3. アプリの雛形](03-sgen-application-files.md)
4. [4. ライブラリを作る schematic](04-sgen-library.md)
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
> 記録は npm の `@schematics/angular` 22.2.7 です。`application/index.ts` は 44129f66a3 と 22.2.7 で 1 か所だけ違い、22.2.7 は 4 節の 205〜210 行目の条件に `options.viewEncapsulation` を足し、`component` の既定に `viewEncapsulation` を書きます（main の 1c1fe4e888、2026-10-18。[第 3 回](03-sgen-application-files.md)の 3 節）。`schema.json` は説明文 2 か所（1 節）が違います。

## 1. schema.json：名前の形、スタイルと SSR の質問

📄 `angular-cli/packages/schematics/angular/application/schema.json` L13–28 （▶ の行: 16, 18–19, 21, 24）

```json
13 │     "name": {
14 │       "description": "The name for the new application. This name will be used for the project directory and various identifiers throughout the application's code.",
15 │       "type": "string",
16 ▶       "pattern": "^(?:@[a-zA-Z0-9-*~][a-zA-Z0-9-*._~]*/)?[a-zA-Z0-9-~][a-zA-Z0-9-._~]*$",
17 │       "$default": {
18 ▶         "$source": "argv",
19 ▶         "index": 0
20 │       },
21 ▶       "x-prompt": "What name would you like to use for the application?"
22 │     },
23 │     "inlineStyle": {
24 ▶       "description": "Include the styles for the root component directly within the `app.ts` file. Only CSS styles can be included inline. By default, a separate stylesheet file (e.g., `app.css`) is created.",
25 │       "type": "boolean",
26 │       "alias": "s",
27 │       "x-user-analytics": "ep.ng_inline_style"
28 │     },
```

16 行目の `pattern` で、名前は「`@scope/` を付けてもよい、英数字と `-._~`」に限られます。記録の「名前が shop app（空白）」の回は、Rule が 1 行も動く前に `InvalidInputOptions`（`Data path "/name" must match pattern`）で止まりました。24 行目の説明は「インラインに書けるのは CSS だけ」ですが、記録の `--inline-style --style=scss` の回は止まらず、`angular.json` に `"inlineStyleLanguage": "scss"`（4 節の 293 行目）が入りました。この説明文は main の b1e814c5ab（2026-10-20）で「Only CSS ...」の文が消され、22.2.7 の `schema.json` でも消えています。

📄 `angular-cli/packages/schematics/angular/application/schema.json` L53–60 （▶ の行: 56–59）

```json
53 │     "style": {
54 │       "description": "The type of stylesheet files to be created for components in the application.",
55 │       "type": "string",
56 ▶       "default": "css",
57 ▶       "enum": ["css", "scss", "sass", "less", "tailwind"],
58 ▶       "x-prompt": {
59 ▶         "message": "Which stylesheet system would you like to use?",
60 │         "type": "list",
```

📄 `angular-cli/packages/schematics/angular/application/schema.json` L118–130 （▶ の行: 121, 126, 128）

```json
118 │     "standalone": {
119 │       "description": "Create an application that utilizes the standalone API, eliminating the need for NgModules. This can simplify the structure of your application.",
120 │       "type": "boolean",
121 ▶       "default": true,
122 │       "x-user-analytics": "ep.ng_standalone"
123 │     },
124 │     "ssr": {
125 │       "description": "Configure the application for Server-Side Rendering (SSR) and Static Site Generation (SSG/Prerendering).",
126 ▶       "x-prompt": "Do you want to enable Server-Side Rendering (SSR) and Static Site Generation (SSG/Prerendering)?",
127 │       "type": "boolean",
128 ▶       "default": false,
129 │       "x-user-analytics": "ep.ng_ssr"
130 │     },
```

`style` は 56 行目で既定 `css`、58 行目から一覧で選ぶ質問、`ssr` は 126 行目の質問と 128 行目の既定 `false` です。`ng new` の `schema.json` はこの 2 つに既定を持たないので、`ng new` で出る質問はここから来ます（[第 1 回](01-sgen-ng-new.md)の 4 節）。質問が出るのは、値を書かず、CLI が対話の端末と判断したとき（`schematics-command-module.ts` の 166 行目、`--interactive` が false でなく `isTTY()`）だけで、`--defaults`（「既定のある option の質問を出さない」）を付ければ 56・128 行目の既定になります（質問の仕組みは[JSON schema の章](../dvk/03-dvk-schema.md)）。

## 2. 入口：tailwind を css に読み替え、置き場所を決める

📄 `angular-cli/packages/schematics/angular/application/index.ts` L61–79 （▶ の行: 63–65, 68–69, 71–72, 75–77, 79）

```ts
61 │ export default function (options: ApplicationOptions): Rule {
62 │   return async (host: Tree) => {
63 ▶     const isTailwind = options.style === Style.Tailwind;
64 ▶     if (isTailwind) {
65 ▶       options.style = Style.Css;
66 │     }
67 │ 
68 ▶     const { appDir, appRootSelector, componentOptions, folderName, sourceDir } =
69 ▶       await getAppOptions(host, options);
70 │ 
71 ▶     const suffix = options.fileNameStyleGuide === '2016' ? '.component' : '';
72 ▶     const typeSeparator = options.fileNameStyleGuide === '2016' ? '.' : '-';
73 │ 
74 │     return chain([
75 ▶       addAppToWorkspaceFile(options, appDir),
76 ▶       addTsProjectReference('./' + join(normalize(appDir), 'tsconfig.app.json')),
77 ▶       options.skipTests || options.minimal
78 │         ? noop()
79 ▶         : addTsProjectReference('./' + join(normalize(appDir), 'tsconfig.spec.json')),
```

📄 `angular-cli/packages/schematics/angular/application/index.ts` L361–397 （▶ の行: 371, 375, 378–380, 383–386, 388）

```ts
361 │ async function getAppOptions(
362 │   host: Tree,
363 │   options: ApplicationOptions,
364 │ ): Promise<{
365 │   appDir: string;
366 │   appRootSelector: string;
367 │   componentOptions: Partial<ComponentOptions>;
368 │   folderName: string;
369 │   sourceDir: string;
370 │ }> {
371 ▶   const appRootSelector = `${options.prefix}-root`;
372 │   const componentOptions = getComponentOptions(options);
373 │ 
374 │   const workspace = await getWorkspace(host);
375 ▶   const newProjectRoot = (workspace.extensions.newProjectRoot as string | undefined) || '';
376 │ 
377 │   // If scoped project (i.e. "@foo/bar"), convert dir to "foo/bar".
378 ▶   let folderName = options.name.startsWith('@') ? options.name.slice(1) : options.name;
379 ▶   if (/[A-Z]/.test(folderName)) {
380 ▶     folderName = strings.dasherize(folderName);
381 │   }
382 │ 
383 ▶   const appDir =
384 ▶     options.projectRoot === undefined
385 ▶       ? join(normalize(newProjectRoot), folderName)
386 ▶       : normalize(options.projectRoot);
387 │ 
388 ▶   const sourceDir = `${appDir}/src/app`;
389 │ 
390 │   return {
391 │     appDir,
392 │     appRootSelector,
393 │     componentOptions,
394 │     folderName,
395 │     sourceDir,
396 │   };
397 │ }
```

1. **63〜66 行目 tailwind**

   `--style=tailwind` なら `options.style` を `css` に書き換えて覚えておき、最後に tailwind の schematic を呼びます（3 節の 151〜156 行目。中身は[第 10 回](10-sgen-config.md)）。記録の tailwind の回は、`angular.json` の `styles` が `styles.css` で、`package.json` に `tailwindcss`・`@tailwindcss/postcss`・`postcss` が足されました。
2. **371 行目 セレクタ**

   ルートのコンポーネントは `prefix` に `-root` を付けた `app-root`。`--prefix=acme` なら `acme-root` です。
3. **375 行目 newProjectRoot**

   Tree の `angular.json` から読みます（`ng new` の雛形では `projects`）。
4. **378〜381 行目 フォルダ名**

   `@acme/shop` は `acme/shop`、大文字を含む `MyShop` は `dasherize` で `my-shop`。プロジェクトの名前（`angular.json` の key）は `MyShop` のままです。
5. **383〜386 行目 appDir**

   `projectRoot` を書かなければ `projects/shop`、`''` なら根。`ng new` は `''` を渡します（第 1 回の 2 節）。
6. **71〜72 行目 名前の流儀**

   `--file-name-style-guide=2016` なら、雛形のファイル名に付ける `suffix` は `.component`、型の前の区切りは `.`。2025（既定）は空と `-` です。
7. **76〜79 行目 project references**

   根の `tsconfig.json` の `references` に `./projects/shop/tsconfig.app.json` と、テストがあれば `tsconfig.spec.json` を足します（46〜59 行目の `addTsProjectReference`）。

📄 `angular-cli/packages/schematics/angular/application/index.ts` L40–59 （▶ の行: 40–43, 48, 56–57）

```ts
40 ▶ const APPLICATION_DEV_DEPENDENCIES = [
41 ▶   { name: '@angular/compiler-cli', version: latestVersions.Angular },
42 ▶   { name: '@angular/build', version: latestVersions.AngularBuild },
43 ▶   { name: 'typescript', version: latestVersions['typescript'] },
44 │ ];
45 │ 
46 │ function addTsProjectReference(...paths: string[]) {
47 │   return (host: Tree) => {
48 ▶     if (!host.exists('tsconfig.json')) {
49 │       return host;
50 │     }
51 │ 
52 │     const newReferences = paths.map((path) => ({ path }));
53 │ 
54 │     const file = new JSONFile(host, 'tsconfig.json');
55 │     const jsonPath = ['references'];
56 ▶     const value = file.get(jsonPath);
57 ▶     file.modify(jsonPath, Array.isArray(value) ? [...value, ...newReferences] : newReferences);
58 │   };
59 │ }
```

## 3. Rule の並び：module・component・雛形・ssr・依存・tailwind

📄 `angular-cli/packages/schematics/angular/application/index.ts` L80–100 （▶ の行: 80, 82–83, 86–87, 90, 92–94, 97, 99）

```ts
 80 ▶       options.standalone
 81 │         ? noop()
 82 ▶         : schematic('module', {
 83 ▶             name: 'app',
 84 │             commonModule: false,
 85 │             flat: true,
 86 ▶             routing: options.routing,
 87 ▶             routingScope: 'Root',
 88 │             path: sourceDir,
 89 │             project: options.name,
 90 ▶             typeSeparator,
 91 │           }),
 92 ▶       schematic('component', {
 93 ▶         name: 'app',
 94 ▶         selector: appRootSelector,
 95 │         flat: true,
 96 │         path: sourceDir,
 97 ▶         skipImport: true,
 98 │         project: options.name,
 99 ▶         ...componentOptions,
100 │       }),
```

📄 `angular-cli/packages/schematics/angular/application/index.ts` L144–159 （▶ の行: 144–145, 147, 150–152）

```ts
144 ▶       options.ssr
145 ▶         ? schematic('ssr', {
146 │             project: options.name,
147 ▶             skipInstall: true,
148 │           })
149 │         : noop(),
150 ▶       options.skipPackageJson ? noop() : addDependenciesToPackageJson(options),
151 ▶       isTailwind
152 ▶         ? schematic('tailwind', {
153 │             project: options.name,
154 │             skipInstall: options.skipInstall,
155 │           })
156 │         : noop(),
157 │     ]);
158 │   };
159 │ }
```

- `addAppToWorkspaceFile` — application/index.ts 75 行目 — *angular.json にプロジェクトを足す（4 節）*
- `addTsProjectReference` — 76〜79 行目 — *tsconfig.json の references*
- `schematic('module', ...)` — 82〜91 行目 — *NgModule のときだけ。`app-module.ts` と、routing なら `app-routing-module.ts`（[第 6 回](06-sgen-module.md)）*
- `schematic('component', ...)` — 92〜100 行目 — *name `app`・`skipImport`。ルートのコンポーネントの 3 つ（.ts・.html・.css）と spec を作る*
- `mergeWith(apply(url('./files/...')))` — 101〜143 行目 — *雛形で上書き（[第 3 回](03-sgen-application-files.md)）*
- `schematic('ssr', ...)` — 144〜149 行目 — *`--ssr` のときだけ（[第 8 回](08-sgen-ssr.md)）*
- `addDependenciesToPackageJson` — 150 行目 — *5 節*
- `schematic('tailwind', ...)` — 151〜156 行目 — *2 節で覚えた `isTailwind`*

92〜100 行目で `component` の schematic に作らせたファイルを、101 行目からの雛形が `MergeStrategy.Overwrite` で上書きします。99 行目の `...componentOptions` は、`component` が読む `angular.json` の既定より後ろに来ないので、ワークスペースに `"@schematics/angular:component": { "type": "component" }` があると、`component` は `app.component.ts` などを作り、雛形の `app.ts` が参照する `app.css` はできません。これは開いている issue #34684（2026-11-11）の形で、記録の「angular.json の component に type: component」の回で再現しました（手元の記録では CLI が入れ子の schematic に `angular.json` の既定を当てる変換を真似ています。6 節）。直す PR #34685 は開いたままで、origin/main の 92〜100 行目も同じです。

## 4. angular.json：あとの ng generate の既定と、build・serve の target

📄 `angular-cli/packages/schematics/angular/application/index.ts` L197–223 （▶ の行: 205–209, 212, 215, 218, 222）

```ts
197 │ function addAppToWorkspaceFile(options: ApplicationOptions, appDir: string): Rule {
198 │   let projectRoot = appDir;
199 │   if (projectRoot) {
200 │     projectRoot += '/';
201 │   }
202 │ 
203 │   const schematics: JsonObject = {};
204 │ 
205 ▶   if (
206 ▶     options.inlineTemplate ||
207 ▶     options.inlineStyle ||
208 ▶     options.minimal ||
209 ▶     options.style !== Style.Css
210 │   ) {
211 │     const componentSchematicsOptions: JsonObject = {};
212 ▶     if (options.inlineTemplate ?? options.minimal) {
213 │       componentSchematicsOptions.inlineTemplate = true;
214 │     }
215 ▶     if (options.inlineStyle ?? options.minimal) {
216 │       componentSchematicsOptions.inlineStyle = true;
217 │     }
218 ▶     if (options.style && options.style !== Style.Css) {
219 │       componentSchematicsOptions.style = options.style;
220 │     }
221 │ 
222 ▶     schematics['@schematics/angular:component'] = componentSchematicsOptions;
223 │   }
```

📄 `angular-cli/packages/schematics/angular/application/index.ts` L225–261 （▶ の行: 225, 238, 242–243, 245, 249–250, 253–254, 257, 259）

```ts
225 ▶   if (options.skipTests || options.minimal) {
226 │     const schematicsWithTests = [
227 │       'class',
228 │       'component',
229 │       'directive',
230 │       'guard',
231 │       'interceptor',
232 │       'pipe',
233 │       'resolver',
234 │       'service',
235 │     ];
236 │ 
237 │     schematicsWithTests.forEach((type) => {
238 ▶       ((schematics[`@schematics/angular:${type}`] ??= {}) as JsonObject).skipTests = true;
239 │     });
240 │   }
241 │ 
242 ▶   if (!options.standalone) {
243 ▶     const schematicsWithStandalone = ['component', 'directive', 'pipe'];
244 │     schematicsWithStandalone.forEach((type) => {
245 ▶       ((schematics[`@schematics/angular:${type}`] ??= {}) as JsonObject).standalone = false;
246 │     });
247 │   }
248 │ 
249 ▶   if (options.fileNameStyleGuide === '2016') {
250 ▶     const schematicsWithTypeSymbols = ['component', 'directive', 'service'];
251 │     schematicsWithTypeSymbols.forEach((type) => {
252 │       const schematicDefaults = (schematics[`@schematics/angular:${type}`] ??= {}) as JsonObject;
253 ▶       schematicDefaults.type = type;
254 ▶       schematicDefaults.addTypeToClassName = false;
255 │     });
256 │ 
257 ▶     const schematicsWithTypeSeparator = ['guard', 'interceptor', 'module', 'pipe', 'resolver'];
258 │     schematicsWithTypeSeparator.forEach((type) => {
259 ▶       ((schematics[`@schematics/angular:${type}`] ??= {}) as JsonObject).typeSeparator = '.';
260 │     });
261 │   }
```

プロジェクトの `schematics` に書く値は、あとで `ng g component` などを打ったときの既定になります（CLI がそれを当てる行は[schematics-component](../cli/15-schematics-component.md)の 3 節）。205〜223 行目、インラインかスタイルの形式が既定と違うときだけ `component` に書きます。212・215 行目の `??` で、`--minimal` でも `--inline-template=false` と書けば外せます。225〜240 行目、テストを作らないなら 8 つの schematic に `skipTests: true`。242〜247 行目、NgModule なら `component`・`directive`・`pipe` に `standalone: false`。249〜261 行目、2016 の流儀なら 3 つに `type` と `addTypeToClassName: false`、5 つに `typeSeparator: '.'`（[第 5 回](05-sgen-small-generators.md)でこの値がファイル名になります）。

### build・serve の target

📄 `angular-cli/packages/schematics/angular/application/index.ts` L263–302 （▶ の行: 263, 265, 269–270, 274–275, 282–283, 293, 296–297, 299–300）

```ts
263 ▶   const sourceRoot = join(normalize(projectRoot), 'src');
264 │   let budgets: { type: string; maximumWarning: string; maximumError: string }[];
265 ▶   if (options.strict) {
266 │     budgets = [
267 │       {
268 │         type: 'initial',
269 ▶         maximumWarning: '500kB',
270 ▶         maximumError: '1MB',
271 │       },
272 │       {
273 │         type: 'anyComponentStyle',
274 ▶         maximumWarning: '4kB',
275 ▶         maximumError: '8kB',
276 │       },
277 │     ];
278 │   } else {
279 │     budgets = [
280 │       {
281 │         type: 'initial',
282 ▶         maximumWarning: '2MB',
283 ▶         maximumError: '5MB',
284 │       },
285 │       {
286 │         type: 'anyComponentStyle',
287 │         maximumWarning: '6kB',
288 │         maximumError: '10kB',
289 │       },
290 │     ];
291 │   }
292 │ 
293 ▶   const inlineStyleLanguage = options?.style !== Style.Css ? options.style : undefined;
294 │ 
295 │   const project = {
296 ▶     root: normalize(projectRoot),
297 ▶     sourceRoot,
298 │     projectType: ProjectType.Application,
299 ▶     prefix: options.prefix || 'app',
300 ▶     schematics,
301 │     targets: {
302 │       build: {
```

📄 `angular-cli/packages/schematics/angular/application/index.ts` L309–337 （▶ の行: 309–311, 314–316, 319, 321, 326–327, 331, 334）

```ts
309 ▶           inlineStyleLanguage,
310 ▶           assets: [{ 'glob': '**/*', 'input': `${projectRoot}public` }],
311 ▶           styles: [`${sourceRoot}/styles.${options.style}`],
312 │         },
313 │         configurations: {
314 ▶           production: {
315 ▶             budgets,
316 ▶             outputHashing: 'all',
317 │           },
318 │           development: {
319 ▶             optimization: false,
320 │             extractLicenses: false,
321 ▶             sourceMap: true,
322 │           },
323 │         },
324 │       },
325 │       serve: {
326 ▶         builder: Builders.BuildDevServer,
327 ▶         defaultConfiguration: 'development',
328 │         options: {},
329 │         configurations: {
330 │           production: {
331 ▶             buildTarget: `${options.name}:build:production`,
332 │           },
333 │           development: {
334 ▶             buildTarget: `${options.name}:build:development`,
335 │           },
336 │         },
337 │       },
```

📄 `angular-cli/packages/schematics/angular/application/index.ts` L350–359 （▶ の行: 353–355）

```ts
350 │     },
351 │   };
352 │ 
353 ▶   return updateWorkspace((workspace) => {
354 ▶     workspace.projects.add({
355 ▶       name: options.name,
356 │       ...project,
357 │     });
358 │   });
359 │ }
```

263 行目、`sourceRoot` は `projects/shop/src`。265〜291 行目、`--strict`（既定）なら初期 500kB で警告・1MB で失敗、そうでなければ 2MB・5MB（budgets の検査は[cli-budgets](../cli/08-cli-budgets.md)）。293 行目、CSS 以外ならインラインのスタイルの言語、310 行目、`public/` を丸ごと assets に、311 行目、グローバルのスタイルは `styles.<形式>`。326〜336 行目の `serve` は options が空で、`production` と `development` の 2 つの構成が `build` の同名の構成を指し、327 行目で既定は `development`。353〜358 行目で、これを `updateWorkspace` がプロジェクトとして足します。`test` の target は、Vitest なら `{ builder: "@angular/build:unit-test" }`、Karma なら options に `runner: "karma"` が付きます。

## 5. package.json に足す依存

📄 `angular-cli/packages/schematics/angular/application/index.ts` L161–195 （▶ の行: 162, 165–166, 170, 172, 180, 182, 190–191）

```ts
161 │ function addDependenciesToPackageJson(options: ApplicationOptions): Rule {
162 ▶   const rules: Rule[] = APPLICATION_DEV_DEPENDENCIES.map((dependency) =>
163 │     addDependency(dependency.name, dependency.version, {
164 │       type: DependencyType.Dev,
165 ▶       existing: ExistingBehavior.Skip,
166 ▶       install: options.skipInstall ? InstallBehavior.None : InstallBehavior.Auto,
167 │     }),
168 │   );
169 │ 
170 ▶   if (!options.zoneless) {
171 │     rules.push(
172 ▶       addDependency('zone.js', latestVersions['zone.js'], {
173 │         type: DependencyType.Default,
174 │         existing: ExistingBehavior.Skip,
175 │         install: options.skipInstall ? InstallBehavior.None : InstallBehavior.Auto,
176 │       }),
177 │     );
178 │   }
179 │ 
180 ▶   if (options.style === Style.Less) {
181 │     rules.push(
182 ▶       addDependency('less', latestVersions['less'], {
183 │         type: DependencyType.Dev,
184 │         existing: ExistingBehavior.Skip,
185 │         install: options.skipInstall ? InstallBehavior.None : InstallBehavior.Auto,
186 │       }),
187 │     );
188 │   }
189 │ 
190 ▶   if (!options.skipTests && !options.minimal) {
191 ▶     rules.push(...addTestRunnerDependencies(options.testRunner, !!options.skipInstall));
192 │   }
193 │ 
194 │   return chain(rules);
195 │ }
```

162〜168 行目、40〜44 行目の 3 つ（`@angular/compiler-cli`・`@angular/build`・`typescript`）を `devDependencies` に、165 行目の `ExistingBehavior.Skip` で**無ければ**足します。`ng new` の雛形の `package.json` は `compiler-cli` と `typescript` を持っているので、記録の差に出るのは `@angular/build` だけです。170〜178 行目、zoneless でなければ `zone.js` を `dependencies` に。180〜188 行目、`less` を選んだら `less`（scss と sass は足さない。`@angular/build` の `package.json` が `sass` を `dependencies` に持ち、`less` は任意の `peerDependencies` だから）。190〜192 行目、テストを作るなら runner の依存で、Vitest なら `vitest` と `jsdom`、Karma なら 8 つです。166 行目の `InstallBehavior.Auto` は `npm install` の task を予約します。`--skip-install` の回は task が 0 個、tailwind の回は 2 個（tailwind の schematic が自分の依存で 1 つ積む）でした。

## 6. デモ：4 つの option の組と、その他の option

> **🧪 DEMO — 空のワークスペースに application を足したときの差（記録）**
>
> 手元の記録のスクリプトが、`workspace` の schematic で作った空のワークスペース（`newProjectRoot: projects`）に、`@schematics/angular` 22.2.7 の `application` を `name: 'shop'` で 32 通り（下の 4 つの組）と、その他の 15 通り走らせた記録です。「angular.json の component に type: component」の回だけは、CLI の `schematics-command-module.ts` が入れ子の schematic にも `angular.json` の既定を当てる変換（`optionTransforms`）を真似て、runner の検証の前に足しています。
>
> `ng g application shop --standalone=true --zoneless=true --style=css --test-runner=vitest` — 作られたファイル 12 個、task 1 個（node-package）
>
> 22.2.7 ／ options `{"name":"shop","minimal":true}`
>
> ▶ [このデモはサイトで動かせます](https://angular-deep-dive-cyan.vercel.app/chapter/sgen-application)

格子で確かめられるのは、zone.js を選ぶと `polyfills` と `zone.js` の依存が同時に出ること、NgModule を選ぶと `schematics` に 3 つの `standalone: false` が出ること、less だけが依存を 1 つ足すこと、Karma の回は依存が 8 つ増えて `vitest`・`jsdom` が消えることです。type の回は `app.component.*` の 4 つと雛形の `app.ts`・`app.html`・`app.spec.ts` が並び、`app.css` がありません。

## テストと直し方

spec は `application/index_spec.ts`（`describe('Application Schematic')` 20 行目、it 69 個）です。この章の約束に当たる主な it：

| 約束 | it（行） |
| --- | --- |
| プロジェクトが angular.json に入る・prefix | 66・75・84 行目 |
| root の tsconfig.json の references（skipTests・minimal では spec を足さない） | 132・144・160 行目 |
| skipTests が 8 つの schematic の既定に入る | 208 行目 |
| minimal で test の target を作らない、component の既定 | 225・235・248・260 行目 |
| 依存（@angular/build・zone.js・less・karma・既存を上書きしない・skipPackageJson） | `describe('update package.json')` 286 行目の中、287〜398 行目 |
| projectRoot・名前のフォルダ（camelCase・PascalCase・scoped） | `describe('custom projectRoot')` 413 行目、511〜550 行目 |
| tailwind の schematic を呼ぶ | 876 行目 |

📄 `走らせたコマンドと結果（../angular-cli、44129f66a3）`

```
cd ~/angular-research/angular-cli   # 44129f66a3
pnpm bazel test //packages/schematics/angular:test --nocache_test_results --test_output=errors \
  '--test_arg=--filter=^Application Schematic'
# test.log: Ran 69 of 863 specs / 69 specs, 0 failures
//packages/schematics/angular:test                                       PASSED
```

#34684 を固めるなら、`index_spec.ts` の 892 行目の `describe("fileNameStyleGuide: '2016'")` の隣に、`workspaceTree` の `angular.json` に `schematics` を書いてから走らせる it が要りますが、`SchematicTestRunner` は `angular.json` の既定を入れ子の schematic に当てません（6 節の記録で真似を足した理由）。そのため spec の中では、`component` が受け取る options に `type` が入らないことを確かめる形（92〜100 行目で `type: ''` を明示し、spec でそれを読む）になります。直す場所は `application/index.ts` の 92〜100 行目の `schematic('component', ...)` の options です。

## 聞かれそうな質問

**Q. application の schematic は、ルートのコンポーネントをどこで作るのですか？**

2 回作ります。92〜100 行目の `schematic('component', { name: 'app', ... })` で 1 回、101 行目からの雛形の `mergeWith` が `MergeStrategy.Overwrite` で同じパスを上書きします。だからワークスペースの component の既定でファイル名が変わると、雛形と食い違います（#34684）。

**Q. `--style=tailwind` を選んでも `styles.css` になるのはなぜですか？**

63〜66 行目で `options.style` を `css` に書き換えてから進み、151〜156 行目で tailwind の schematic を足すからです。Tailwind は CSS の上の PostCSS の plugin として入ります（第 10 回）。

**Q. zone.js の依存と polyfills は、どこでそろえていますか？**

どちらも `options.zoneless` を見ています。依存は 170〜178 行目、`polyfills: ['zone.js']` は 307 行目（[zoneless の章](../zoneless/01-zoneless-default.md)で引用）。記録の格子で、zone.js の列だけに両方が出ます。

**Q. `ng g application` で作ったアプリと `ng new` のアプリは何が違いますか？**

置き場所だけです。`ng new` は `projectRoot: ''` を渡すので根、`ng g application` は 383〜386 行目で `projects/<フォルダ名>`。そのため `tsconfig.app.json` の `extends` も `./tsconfig.json` と `../../tsconfig.json` で変わります（112 行目の `relativePathToWorkspaceRoot`、第 3 回）。

**Q. Karma を選ぶと builder は `@angular/build:karma` になりますか？**

なりません。application では builder は `@angular/build:unit-test` のままで、options に `runner: "karma"` が付きます（記録の karma の列）。`@angular/build:karma` を使うのは library の schematic です（[第 4 回](04-sgen-library.md)）。

## 読み終えて

- 置き場所は `newProjectRoot` と名前のフォルダ（`@` を落とし、大文字なら dasherize）、`ng new` だけ根。
- Rule は workspace → references → module → component → 雛形で上書き → ssr → 依存 → tailwind の順。
- `angular.json` のプロジェクトの `schematics` に、あとの ng generate の既定（standalone・skipTests・2016 の名前）を書く。
- 依存は「無ければ足す」。zone.js・less・テストの runner の 3 つが option で変わる。
- ワークスペースの component に `type` があると、ルートのコンポーネントが雛形と食い違う（#34684、未修正）。

---

← 前: [ng new の schematic：ng-new と workspace](01-sgen-ng-new.md)  
次: [アプリの雛形：application/files を読む](03-sgen-application-files.md) →
