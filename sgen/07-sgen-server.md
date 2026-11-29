[目次](../README.md) › [ng new と ng generate の schematic を読む：@schematics/angular の作る側](README.md) › 第 7 回 / 全 12 回

# サーバーの入口を足す schematic：server

> server/index.ts・files/\*：main.server.ts と app.config.server.ts・app.routes.server.ts の雛形、application builder の server と outputMode: 'static' の option、古い builder のときの tsconfig.server.json と server の target、依存と provideClientHydration。

angular/angular-cli · 読了 約 11 分 · 発展 · [サイトで読む（デモが動きます）](https://angular-deep-dive-cyan.vercel.app/chapter/sgen-server)

---

この章で分かること: `server` の schematic が、アプリの `build` の builder を見て 2 つの道に分かれ、application builder なら `main.server.ts` と `app.config.server.ts`・`app.routes.server.ts` を置いて `build` の option に `server` と `outputMode: 'static'` を書き、古い browser builder なら `tsconfig.server.json` と別の `server` の target を足す仕組みです。どちらでも最後に `@angular/ssr` などの依存と `provideClientHydration()` を足します。

読む対象は angular-cli（44129f66a3）の `packages/schematics/angular/server/` の `index.ts`（257 行）・`schema.json`・`files/` の雛形 11 個です。この schematic は collection.json で `hidden: true` なので `ng generate --help` には出ず、ふつうは[次の回の ssr](08-sgen-ssr.md)と[第 9 回の app-shell](09-sgen-app-shell.md)から呼ばれます。ここで書き換える `build` の `server` の option をビルドがどう使うかは[SSR の概観](../platform/01-ssr-overview.md)、`provideServerRendering` と `withRoutes` の中身は[provideServerRendering の章](../ssrl/01-ssrl-provide.md)、古い `server` の builder は[server builder の章](../bwp/07-bwp-server-ssr.md)です。

1. [1. ng new の schematic](01-sgen-ng-new.md)
2. [2. アプリを作る schematic](02-sgen-application.md)
3. [3. アプリの雛形](03-sgen-application-files.md)
4. [4. ライブラリを作る schematic](04-sgen-library.md)
5. [5. ng generate の小さな schematic](05-sgen-small-generators.md)
6. [6. NgModule の schematic](06-sgen-module.md)
7. **7. サーバーの入口を足す schematic**（この章）
8. [8. SSR を足す schematic](08-sgen-ssr.md)
9. [9. app-shell の schematic](09-sgen-app-shell.md)
10. [10. 設定を足す schematic](10-sgen-config.md)
11. [11. web-worker・service-worker・ai-config](11-sgen-workers-ai.md)
12. [12. spec と issue](12-sgen-tests-issues.md)

> [!TIP]
> **新卒エンジニアへ**
>
> **サーバーの入口**（`main.server.ts`）は、Node の上でアプリを起動するときに読むファイルです。ブラウザの入口 `main.ts` と同じアプリを、サーバー向けの provider を足して起動します。**application builder** は `@angular/build:application`（esbuild）、**browser builder** は webpack の `@angular-devkit/build-angular:browser` です。この 2 つで angular.json の書き方がまったく違うので、schematic の中も 2 つに分かれます。

### 全体の流れ

- 👤 `schematic('server', { project })` — ssr・app-shell から（直接なら ng generate server）
  - `createProjectSchematic(async (options, { project, tree }) => …)` — server/index.ts 167 — *ワークスペースを読んでプロジェクトを渡す（[component の章](../cli/15-schematics-component.md)）*
    - `isUsingApplicationBuilder(project)` — index.ts 178 — *application builder か*
    - `getMainFilePath` → `isStandaloneApp` → `resolveBootstrappedComponentData` — index.ts 189〜204 — *雛形のフォルダと名前*
    - `chain([…])` — index.ts 224
      - `mergeWith(templateSource)` — index.ts 225 — *main.server.ts ほか*
      - `updateConfigFileApplicationBuilder`・`updateTsConfigFile` — index.ts 100・122 — *application builder のとき*
      - `mergeWith(tsconfig.server.json)`・`updateConfigFileBrowserBuilder` — index.ts 232・41 — *browser builder のとき*
      - `addDependencies` → `addRootProvider(provideClientHydration)` — index.ts 141・248

## 1. option は project と skipInstall だけ、入口で 3 つを確かめる

📄 `angular-cli/packages/schematics/angular/server/schema.json` L1–23 （▶ の行: 7, 9, 13, 16, 19）

```json
 1 │ {
 2 │   "$schema": "http://json-schema.org/draft-07/schema",
 3 │   "$id": "SchematicsAngularServerApp",
 4 │   "title": "Angular Server App Options Schema",
 5 │   "type": "object",
 6 │   "additionalProperties": false,
 7 ▶   "description": "Sets up server-side rendering (SSR) for your Angular application. SSR allows your app to be rendered on the server, improving initial load performance and SEO. This schematic configures your project for SSR and generates the necessary files.",
 8 │   "properties": {
 9 ▶     "project": {
10 │       "type": "string",
11 │       "description": "The name of the project to enable server-side rendering for.",
12 │       "$default": {
13 ▶         "$source": "projectName"
14 │       }
15 │     },
16 ▶     "skipInstall": {
17 │       "description": "Skip the automatic installation of packages. You will need to manually install the dependencies later.",
18 │       "type": "boolean",
19 ▶       "default": false
20 │     }
21 │   },
22 │   "required": ["project"]
23 │ }
```

option は 9 行目の `project`（13 行目、既定は今いるプロジェクト）と 16 行目の `skipInstall` の 2 つだけです。どのファイルを作るかを選ぶ option はなく、すべてアプリの今の形から決まります。7 行目の説明文は「Sets up server-side rendering (SSR)」ですが、この schematic だけでは Express のサーバー（`server.ts`）は作らず、2 節で見るように `outputMode: 'static'`（ビルド時のプリレンダーだけ）にします。リクエストごとに描く形にするのは次の回の ssr です。

📄 `angular-cli/packages/schematics/angular/server/index.ts` L167–204 （▶ の行: 169, 173, 175, 178, 181–182, 185, 189–190, 193–194, 196, 199–201）

```ts
167 │ const serverSchematic: RuleFactory<ServerOptions> = createProjectSchematic(
168 │   async (options, { project, tree }) => {
169 ▶     if (project?.extensions.projectType !== 'application') {
170 │       throw new SchematicsException(`Server schematic requires a project type of "application".`);
171 │     }
172 │ 
173 ▶     const clientBuildTarget = project.targets.get('build');
174 │     if (!clientBuildTarget) {
175 ▶       throw targetBuildNotFoundError();
176 │     }
177 │ 
178 ▶     const usingApplicationBuilder = isUsingApplicationBuilder(project);
179 │ 
180 │     if (
181 ▶       project.targets.has('server') ||
182 ▶       (usingApplicationBuilder && clientBuildTarget.options?.server !== undefined)
183 │     ) {
184 │       // Server has already been added.
185 ▶       return noop();
186 │     }
187 │ 
188 │     const clientBuildOptions = clientBuildTarget.options as Record<string, string>;
189 ▶     const browserEntryPoint = await getMainFilePath(tree, options.project);
190 ▶     const isStandalone = isStandaloneApp(tree, browserEntryPoint);
191 │     const sourceRoot = project.sourceRoot ?? join(normalize(project.root), 'src');
192 │ 
193 ▶     let filesUrl = `./files/${
194 ▶       usingApplicationBuilder ? 'application-builder/' : 'server-builder/'
195 │     }`;
196 ▶     filesUrl += isStandalone ? 'standalone-src' : 'ngmodule-src';
197 │ 
198 │     const { componentName, componentImportPathInSameFile, moduleName, moduleImportPathInSameFile } =
199 ▶       resolveBootstrappedComponentData(tree, browserEntryPoint) || {
200 ▶         componentName: 'App',
201 ▶         componentImportPathInSameFile: './app/app',
202 │         moduleName: 'AppModule',
203 │         moduleImportPathInSameFile: './app/app.module',
204 │       };
```

1. **169〜176 行目：アプリで、build の target があること**

   ライブラリなら 170 行目で例外です。`build` が無ければ 175 行目の `targetBuildNotFoundError()`（「Project target "build" not found.」）で止まります。
2. **178 行目：どちらの builder か**

   `isUsingApplicationBuilder`（`utility/project-targets.ts`）は、`build` の builder が `@angular/build:application` か `@angular-devkit/build-angular:application` のときだけ true を返します。`browser-esbuild` も false の側、つまり webpack の道に入ります。
3. **180〜186 行目：もう足してあれば何もしない**

   `server` の target があるか、application builder で `build.options.server` が決まっていれば、185 行目で `noop()` を返します。ssr や app-shell が中でこの schematic を呼んでも、2 回目は何も変わりません（記録の「2 回目の server」）。
4. **189〜196 行目：雛形のフォルダを選ぶ**

   `main.ts` の場所を angular.json から取り、そこが `bootstrapApplication` なら standalone です（`isStandaloneApp`、[AST の道具の章](../sca/02-sca-ast-utils.md)）。フォルダは `files/application-builder/` か `files/server-builder/` の下の `standalone-src` か `ngmodule-src` の 4 通りです。
5. **198〜204 行目：起動しているコンポーネントの名前**

   `resolveBootstrappedComponentData` が `main.ts` の `bootstrapApplication(App, …)` や `bootstrapModule(AppModule)` を読んで、名前と import のパスを返します（[utility/standalone の章](../sca/04-sca-standalone.md)）。読めなければ 200〜203 行目の `App`・`./app/app`・`AppModule`・`./app/app.module` を使います。

## 2. 雛形を埋める：application builder の 3 つのファイル

📄 `angular-cli/packages/schematics/angular/server/index.ts` L205–222 （▶ の行: 205, 208–213, 215, 217, 220–222）

```ts
205 ▶     const templateSource = apply(url(filesUrl), [
206 │       applyTemplates({
207 │         ...strings,
208 ▶         ...options,
209 ▶         appComponentName: componentName,
210 ▶         appComponentPath: componentImportPathInSameFile,
211 ▶         appModuleName: moduleName,
212 ▶         appModulePath:
213 ▶           moduleImportPathInSameFile === null
214 │             ? null
215 ▶             : `./${posix.basename(moduleImportPathInSameFile)}`,
216 │       }),
217 ▶       move(sourceRoot),
218 │     ]);
219 │ 
220 ▶     const clientTsConfig = normalize(clientBuildOptions.tsConfig);
221 ▶     const tsConfigExtends = basename(clientTsConfig);
222 ▶     const tsConfigDirectory = dirname(clientTsConfig);
```

209〜215 行目で、1 節で決めた名前を雛形の変数 `appComponentName`・`appComponentPath`・`appModuleName`・`appModulePath` に入れます。`appModulePath` は 215 行目で `./` とファイル名だけにします（`app.module.server.ts` は `app/` の中に置かれるので、そこからの相対パスになる）。217 行目の `move(sourceRoot)` で、雛形の中の `app/…` と `main.server.ts` はアプリの `src/` の下に入ります。220〜222 行目は、古い builder の道で使う `tsconfig.app.json` の名前とフォルダです。

📄 `angular-cli/packages/schematics/angular/server/files/application-builder/standalone-src/main.server.ts.template` L1–8 （▶ の行: 1–2, 5–6, 8）

```
1 ▶ import { BootstrapContext, bootstrapApplication } from '@angular/platform-browser';
2 ▶ import { <%= appComponentName %> } from '<%= appComponentPath %>';
3 │ import { config } from './app/app.config.server';
4 │ 
5 ▶ const bootstrap = (context: BootstrapContext) =>
6 ▶     bootstrapApplication(<%= appComponentName %>, config, context);
7 │ 
8 ▶ export default bootstrap;
```

📄 `angular-cli/packages/schematics/angular/server/files/application-builder/standalone-src/app/app.config.server.ts.template` L1–12 （▶ の行: 2–3, 8, 12）

```
 1 │ import { mergeApplicationConfig, ApplicationConfig } from '@angular/core';
 2 ▶ import { provideServerRendering, withRoutes } from '@angular/ssr';
 3 ▶ import { appConfig } from './app.config';
 4 │ import { serverRoutes } from './app.routes.server';
 5 │ 
 6 │ const serverConfig: ApplicationConfig = {
 7 │   providers: [
 8 ▶     provideServerRendering(withRoutes(serverRoutes))
 9 │   ]
10 │ };
11 │ 
12 ▶ export const config = mergeApplicationConfig(appConfig, serverConfig);
```

📄 `angular-cli/packages/schematics/angular/server/files/application-builder/standalone-src/app/app.routes.server.ts.template` L1–8 （▶ の行: 5–6）

```
1 │ import { RenderMode, ServerRoute } from '@angular/ssr';
2 │ 
3 │ export const serverRoutes: ServerRoute[] = [
4 │   {
5 ▶     path: '**',
6 ▶     renderMode: RenderMode.Prerender
7 │   }
8 │ ];
```

`main.server.ts` の 5〜6 行目は、`BootstrapContext` を受け取って `bootstrapApplication` の 3 番目の引数に渡す関数を default export します。リクエストごとに別のプラットフォームで起動するための形です（f0b0980fbd、2025-09-09 からこの形）。`app.config.server.ts` の 12 行目は、ブラウザの `appConfig` にサーバーの provider を `mergeApplicationConfig` で重ねます。8 行目の `provideServerRendering(withRoutes(serverRoutes))` が何を provide するかは[provideServerRendering の章](../ssrl/01-ssrl-provide.md)です。`app.routes.server.ts` の 5〜6 行目は、全部のパス（`'**'`）を `RenderMode.Prerender` にします。`RenderMode` の意味は[サーバールートの章](../platform/05-ssr-server-routes.md)です。

📄 `angular-cli/packages/schematics/angular/server/files/application-builder/ngmodule-src/app/app.module.server.ts.template` L1–12 （▶ の行: 3–4, 8–10）

```
 1 │ import { NgModule } from '@angular/core';
 2 │ import { provideServerRendering, withRoutes } from '@angular/ssr';
 3 ▶ import { <%= appComponentName %> } from '<%= appComponentPath %>';
 4 ▶ import { <%= appModuleName %> } from '<%= appModulePath %>';
 5 │ import { serverRoutes } from './app.routes.server';
 6 │ 
 7 │ @NgModule({
 8 ▶   imports: [<%= appModuleName %>],
 9 ▶   providers: [provideServerRendering(withRoutes(serverRoutes))],
10 ▶   bootstrap: [<%= appComponentName %>],
11 │ })
12 │ export class AppServerModule {}
```

NgModule のアプリでは、`app.config.server.ts` の代わりにこの `AppServerModule` が作られます。3〜4 行目の import のパスに、1 節の 199 行目で読んだ名前が入ります（記録の NgModule の場合、`./app` と `./app-module`）。`main.server.ts` は 1 行の `export { AppServerModule as default }` です。

## 3. application builder のとき：build の option と tsconfig

📄 `angular-cli/packages/schematics/angular/server/index.ts` L100–120 （▶ の行: 107, 112–115, 118）

```ts
100 │ function updateConfigFileApplicationBuilder(options: ServerOptions): Rule {
101 │   return updateWorkspace((workspace) => {
102 │     const project = workspace.projects.get(options.project);
103 │     if (!project) {
104 │       return;
105 │     }
106 │ 
107 ▶     const buildTarget = project.targets.get('build');
108 │     if (!buildTarget) {
109 │       return;
110 │     }
111 │ 
112 ▶     buildTarget.options ??= {};
113 ▶     buildTarget.options['server'] = posix.join(
114 ▶       project.sourceRoot ?? posix.join(project.root, 'src'),
115 ▶       serverMainEntryName,
116 │     );
117 │ 
118 ▶     buildTarget.options['outputMode'] = 'static';
119 │   });
120 │ }
```

angular.json の書き換えは、新しい target を足さず `build` の `options` に 2 つのキーを書くだけです。113〜116 行目の `server` は `src/main.server.ts`（`sourceRoot` が無ければ `root/src`）、118 行目の `outputMode` は `'static'` です。application builder は `server` があるとサーバーの束も作り、`outputMode: 'static'` ではそれをビルドの中のプリレンダーにだけ使います（[プリレンダーの章](../platform/06-ssr-prerender.md)）。

📄 `angular-cli/packages/schematics/angular/server/index.ts` L122–139 （▶ の行: 126–127, 130–131, 134, 136–137）

```ts
122 │ function updateTsConfigFile(tsConfigPath: string): Rule {
123 │   return (host: Tree) => {
124 │     const json = new JSONFile(host, tsConfigPath);
125 │     // Skip adding the files entry if the server entry would already be included.
126 ▶     const include = json.get(['include']);
127 ▶     if (!Array.isArray(include) || !include.includes('src/**/*.ts')) {
128 │       const filesPath = ['files'];
129 │       const files = new Set((json.get(filesPath) as string[] | undefined) ?? []);
130 ▶       files.add('src/' + serverMainEntryName);
131 ▶       json.modify(filesPath, [...files]);
132 │     }
133 │ 
134 ▶     const typePath = ['compilerOptions', 'types'];
135 │     const types = new Set((json.get(typePath) as string[] | undefined) ?? []);
136 ▶     types.add('node');
137 ▶     json.modify(typePath, [...types]);
138 │   };
139 │ }
```

122 行目の引数は `build.options.tsConfig`（ふつうは `tsconfig.app.json`）です。126〜127 行目、`include` に `'src/**/*.ts'` がそのまま入っていれば `main.server.ts` も含まれるので、`files` には触りません。今の ng new の `tsconfig.app.json` はこの形です。v18 までの形（`include` が無く `files: ["src/main.ts"]`）なら、130 行目で `src/main.server.ts` を足します。比べるのは文字列の完全一致なので、`'src/**/*'` のように書き換えた `include` では足されます。134〜137 行目で `compilerOptions.types` に `node` を足します。この行が入った経緯は下のとおりで、一度 `files` を書くのをやめ（be6f13ec16）、古いアプリで `main.server.ts` がコンパイルされない不具合（#30526）で、`include` が無いときだけ戻しました。

📄 `この schematic の行を入れた・直したコミット（../angular-cli で）`

```
$ git log -L 122,139:packages/schematics/angular/server/index.ts --oneline 44129f66a3
c43711177b fix(@schematics/angular): include `main.server.ts` in `tsconfig.files` when present   # 2025-06-12、Closes #30526
+    // Skip adding the files entry if the server entry would already be included.
+    const include = json.get(['include']);
+    if (!Array.isArray(include) || !include.includes('src/**/*.ts')) {
+      const filesPath = ['files'];
+      const files = new Set((json.get(filesPath) as string[] | undefined) ?? []);
+      files.add('src/' + serverMainEntryName);
+      json.modify(filesPath, [...files]);
+    }
be6f13ec16 fix(@schematics/angular): remove setting files tsconfig field with SSR/Server generation   # 2025-04-09
（files を書くのを一度やめ、上の c43711177b で include が無いときだけ戻した）
3f8aa9d8c7 feat(@schematics/angular): update` ng new` to use the esbuild application builder based builder   # 2023-09-08（関数を作った）

$ git show 777dfddafd -- packages/schematics/angular/server/index.ts   # 2026-04-14
-          code`${external('provideClientHydration', '@angular/platform-browser')}(${external(
-            'withEventReplay',
-            '@angular/platform-browser',
-          )}())`,
+          code`${external('provideClientHydration', '@angular/platform-browser')}()`,

$ git log -L 112,119:packages/schematics/angular/server/index.ts --oneline 44129f66a3
18e13e2cee feat(@schematics/angular): remove `--server-routing` option        # 2025-03-13（outputMode を常に static に）
43cd4584f5 fix(@schematics/angular): enable opt-in for new `@angular/ssr` feature  # 2024-10-25（serverRouting のときだけに）
292a4b7c2f feat(@schematics/angular): update app-shell and ssr schematics to adopt new Server Rendering API  # 2024-10-09（outputMode を足した）
3f8aa9d8c7 feat(@schematics/angular): update` ng new` to use the esbuild application builder based builder  # 2023-09-08（server の option）

$ git log 44129f66a3..origin/main --oneline -- packages/schematics/angular/server packages/schematics/angular/utility/standalone/app_component.ts
090bc99802 fix(@schematics/angular): skip NgModules without bootstrap when resolving the app component   # 2026-11-20、main だけ（22.2.x には無い）
-    const componentIdentifier = (bootstrapProp?.initializer as ts.ArrayLiteralExpression)
+    if (!bootstrapProp) {
+      continue;
+    }
+
+    const componentIdentifier = (bootstrapProp.initializer as ts.ArrayLiteralExpression)
```

## 4. browser builder のとき：server の target を足す

📄 `angular-cli/packages/schematics/angular/server/index.ts` L41–67 （▶ の行: 46–50, 53–55, 57）

```ts
41 │ function updateConfigFileBrowserBuilder(options: ServerOptions, tsConfigDirectory: Path): Rule {
42 │   return updateWorkspace((workspace) => {
43 │     const clientProject = workspace.projects.get(options.project);
44 │ 
45 │     if (clientProject) {
46 ▶       // In case the browser builder hashes the assets
47 ▶       // we need to add this setting to the server builder
48 ▶       // as otherwise when assets it will be requested twice.
49 ▶       // One for the server which will be unhashed, and other on the client which will be hashed.
50 ▶       const getServerOptions = (options: Record<string, JsonValue | undefined> = {}): {} => {
51 │         return {
52 │           buildOptimizer: options?.buildOptimizer,
53 ▶           outputHashing: options?.outputHashing === 'all' ? 'media' : options?.outputHashing,
54 ▶           fileReplacements: options?.fileReplacements,
55 ▶           optimization: options?.optimization === undefined ? undefined : !!options?.optimization,
56 │           sourceMap: options?.sourceMap,
57 ▶           localization: options?.localization,
58 │           stylePreprocessorOptions: options?.stylePreprocessorOptions,
59 │           resourcesOutputPath: options?.resourcesOutputPath,
60 │           deployUrl: options?.deployUrl,
61 │           i18nMissingTranslation: options?.i18nMissingTranslation,
62 │           preserveSymlinks: options?.preserveSymlinks,
63 │           extractLicenses: options?.extractLicenses,
64 │           inlineStyleLanguage: options?.inlineStyleLanguage,
65 │           vendorChunk: options?.vendorChunk,
66 │         };
67 │       };
```

webpack の道では、`build` とは別に `@angular-devkit/build-angular:server` の target を作るので、`build` の option から server の builder にも要るものを写します。写すのは 52〜65 行目の 14 個だけで、`styles`・`assets`・`index` などは写しません。53 行目、`outputHashing: 'all'` は `'media'` に変えます。46〜49 行目のコメントのとおり、サーバーの束でも画像などのファイル名にハッシュを付けないと、サーバーとブラウザで同じ画像を 2 回要求することになるからです。束の JavaScript 自体はハッシュを付けません。55 行目、`optimization` はオブジェクトでも真偽値にします。

📄 `angular-cli/packages/schematics/angular/server/index.ts` L69–98 （▶ の行: 70–71, 77–78, 82–84, 86–87, 89–92）

```ts
69 │       const buildTarget = clientProject.targets.get('build');
70 ▶       if (buildTarget?.options) {
71 ▶         buildTarget.options.outputPath = `dist/${options.project}/browser`;
72 │       }
73 │ 
74 │       const buildConfigurations = buildTarget?.configurations;
75 │       const configurations: Record<string, {}> = {};
76 │       if (buildConfigurations) {
77 ▶         for (const [key, options] of Object.entries(buildConfigurations)) {
78 ▶           configurations[key] = getServerOptions(options);
79 │         }
80 │       }
81 │ 
82 ▶       const sourceRoot = clientProject.sourceRoot ?? join(normalize(clientProject.root), 'src');
83 ▶       const serverTsConfig = join(tsConfigDirectory, 'tsconfig.server.json');
84 ▶       clientProject.targets.add({
85 │         name: 'server',
86 ▶         builder: Builders.Server,
87 ▶         defaultConfiguration: 'production',
88 │         options: {
89 ▶           outputPath: `dist/${options.project}/server`,
90 ▶           main: join(normalize(sourceRoot), serverMainEntryName),
91 ▶           tsConfig: serverTsConfig,
92 ▶           ...(buildTarget?.options ? getServerOptions(buildTarget?.options) : {}),
93 │         },
94 │         configurations,
95 │       });
96 │     }
97 │   });
98 │ }
```

1. **71 行目：build の outputPath を上書きする**

   今の値を見ずに `dist/<project>/browser` にします。記録の「outputPath が "www"」でも `"www"` → `"dist/demo/browser"` に変わりました。サーバーの束を隣の `dist/<project>/server`（89 行目）に置くためです。
2. **74〜80 行目：設定（configurations）も 1 つずつ写す**

   `production` の `outputHashing: 'all'` は server の `production` で `'media'` に、`development` の `buildOptimizer`・`vendorChunk` などはそのまま入ります（記録の JSON の差）。
3. **84〜95 行目：server の target**

   86 行目の builder は `Builders.Server`、87 行目で既定の設定は `production`。90 行目の `main` は `src/main.server.ts`、91 行目の `tsConfig` は `tsconfig.app.json` の隣の `tsconfig.server.json` です。

📄 `angular-cli/packages/schematics/angular/server/files/server-builder/root/tsconfig.server.json.template` L1–15 （▶ の行: 4, 6, 8–9, 13）

```
 1 │ /* To learn more about Typescript configuration file: https://www.typescriptlang.org/docs/handbook/tsconfig-json.html. */
 2 │ /* To learn more about Angular compiler options: https://angular.dev/reference/configs/angular-compiler-options. */
 3 │ {
 4 ▶   "extends": "./<%= tsConfigExtends %>",
 5 │   "compilerOptions": {
 6 ▶     "outDir": "<%= relativePathToWorkspaceRoot %>/out-tsc/server",
 7 │     "types": [
 8 ▶       "node"<% if (hasLocalizePackage) { %>,
 9 ▶       "@angular/localize"<% } %>
10 │     ]
11 │   },
12 │   "files": [
13 ▶     "src/main.server.ts"
14 │   ]
15 │ }
```

この雛形は 5 節の chain の 232〜244 行目で埋めます。4 行目の `extends` は 221 行目の `tsconfig.app.json`、6 行目の `outDir` はワークスペースの根からの相対です。8〜9 行目、package.json に `@angular/localize` があれば `types` に足します（239 行目の `hasLocalizePackage`）。13 行目の `files` は `src/main.server.ts` と書いてあり、`tsconfig.server.json` のフォルダからの相対です。

📄 `angular-cli/packages/schematics/angular/server/files/server-builder/standalone-src/app/app.config.server.ts.template` L1–11 （▶ の行: 2, 7）

```
 1 │ import { mergeApplicationConfig, ApplicationConfig } from '@angular/core';
 2 ▶ import { provideServerRendering } from '@angular/ssr';
 3 │ import { appConfig } from './app.config';
 4 │ 
 5 │ const serverConfig: ApplicationConfig = {
 6 │   providers: [
 7 ▶     provideServerRendering()
 8 │   ]
 9 │ };
10 │ 
11 │ export const config = mergeApplicationConfig(appConfig, serverConfig);
```

📄 `angular-cli/packages/schematics/angular/server/files/server-builder/ngmodule-src/app/app.module.server.ts.template` L1–13 （▶ の行: 2, 9）

```
 1 │ import { NgModule } from '@angular/core';
 2 ▶ import { ServerModule } from '@angular/platform-server';
 3 │ import { <%= appModuleName %> } from '<%= appModulePath %>';
 4 │ import { <%= appComponentName %> } from '<%= appComponentPath %>';
 5 │ 
 6 │ @NgModule({
 7 │   imports: [
 8 │     <%= appModuleName %>,
 9 ▶     ServerModule,
10 │   ],
11 │   bootstrap: [<%= appComponentName %>],
12 │ })
13 │ export class AppServerModule {}
```

webpack の側の雛形には `app.routes.server.ts` がありません。standalone では 7 行目の `provideServerRendering()` を引数なしで呼び、NgModule では 9 行目で `@angular/platform-server` の `ServerModule` を import します。この「引数なしの `provideServerRendering()`」が、[第 9 回](09-sgen-app-shell.md)の app-shell で壊れた行を生む元になります。

## 5. chain：最後に依存と provideClientHydration

📄 `angular-cli/packages/schematics/angular/server/index.ts` L224–255 （▶ の行: 225–226, 228–229, 232–233, 237, 239–240, 245, 247–248, 251）

```ts
224 │     return chain([
225 ▶       mergeWith(templateSource),
226 ▶       ...(usingApplicationBuilder
227 │         ? [
228 ▶             updateConfigFileApplicationBuilder(options),
229 ▶             updateTsConfigFile(clientBuildOptions.tsConfig),
230 │           ]
231 │         : [
232 ▶             mergeWith(
233 ▶               apply(url('./files/server-builder/root'), [
234 │                 applyTemplates({
235 │                   ...strings,
236 │                   ...options,
237 ▶                   stripTsExtension: (s: string) => s.replace(/\.ts$/, ''),
238 │                   tsConfigExtends,
239 ▶                   hasLocalizePackage: !!getPackageJsonDependency(tree, '@angular/localize'),
240 ▶                   relativePathToWorkspaceRoot: relativePathToWorkspaceRoot(tsConfigDirectory),
241 │                 }),
242 │                 move(tsConfigDirectory),
243 │               ]),
244 │             ),
245 ▶             updateConfigFileBrowserBuilder(options, tsConfigDirectory),
246 │           ]),
247 ▶       addDependencies(options.skipInstall),
248 ▶       addRootProvider(
249 │         options.project,
250 │         ({ code, external }) =>
251 ▶           code`${external('provideClientHydration', '@angular/platform-browser')}()`,
252 │       ),
253 │     ]);
254 │   },
255 │ );
```

225 行目で 2 節の雛形を Tree に重ね、226〜246 行目で builder ごとの書き換えを並べ、247 行目で依存、248〜252 行目でブラウザ側の `appConfig`（NgModule なら `AppModule`）の `providers` に `provideClientHydration()` を足します。`addRootProvider` の中（どのファイルのどの配列に足すか）は[utility/standalone の章](../sca/04-sca-standalone.md)です。サーバーで描いた DOM をブラウザで捨てずに使う（ハイドレーション）ためで、777dfddafd（2026-04-14）までは `withEventReplay()` も一緒に書いていました。今は `provideClientHydration()` だけで event replay と incremental hydration が有効です。237 行目の `stripTsExtension` は雛形に渡していますが、`files/server-builder/root/` の雛形（tsconfig.server.json の 1 つだけ）はこの名前を使っていません。

📄 `angular-cli/packages/schematics/angular/server/index.ts` L141–165 （▶ の行: 143, 145, 148, 151, 155, 159）

```ts
141 │ function addDependencies(skipInstall: boolean | undefined): Rule {
142 │   return (host: Tree) => {
143 ▶     const coreDep = getPackageJsonDependency(host, '@angular/core');
144 │     if (coreDep === null) {
145 ▶       throw new SchematicsException('Could not find version.');
146 │     }
147 │ 
148 ▶     const install = skipInstall ? InstallBehavior.None : InstallBehavior.Auto;
149 │ 
150 │     return chain([
151 ▶       addDependency('@angular/ssr', latestVersions.AngularSSR, {
152 │         type: DependencyType.Default,
153 │         install,
154 │       }),
155 ▶       addDependency('@angular/platform-server', coreDep.version, {
156 │         type: DependencyType.Default,
157 │         install,
158 │       }),
159 ▶       addDependency('@types/node', latestVersions['@types/node'], {
160 │         type: DependencyType.Dev,
161 │         install,
162 │       }),
163 │     ]);
164 │   };
165 │ }
```

143〜146 行目、package.json に `@angular/core` が無ければ止まります。155 行目の `@angular/platform-server` の版は `@angular/core` に書いてある範囲そのもの（記録では `^22.2.0`）で、151 行目の `@angular/ssr` は CLI の版（`latestVersions.AngularSSR`、記録では `^22.2.7`）です。148 行目、`skipInstall` なら `InstallBehavior.None` で、`NodePackageInstallTask` を予約しません。3 つの `addDependency` が予約する task は 1 つにまとまります（[依存を足す章](../sca/03-sca-dependency.md)）。

## 6. 記録：4 つのアプリに server を足す

> **🧪 DEMO — application builder と browser builder、standalone と NgModule（記録）**
>
> 記録のスクリプト（`rec-server.cjs`）が、@schematics/angular 22.2.7・@angular-devkit/schematics 22.2.7 を Node v24.22.1 で動かしたものです。`SchematicTestRunner` で `workspace` → `application`（`projectRoot: ''`、ng new と同じ置き方）を作り、browser builder の場合は `server/index_spec.ts` の `convertBuilderToLegacyBrowser` と同じ書き換え（builder を `browser` に、`main` を足し、development に `vendorChunk` などを足す）をしてから `server` を走らせ、前後の Tree を比べました。npm install の task は予約されるだけで実行していません。npm の 22.2.7 は、この章で引いた 44129f66a3 の `server/` と同じ中身です（`git diff 44129f66a3 v22.2.7 -- packages/schematics/angular/server` が空）。依存の版の表だけ違い、`@types/node` は 22.2.7 で `^22.12.0`（44129f66a3 は `^20.17.19`、4ebaa667bb）です。
>
> 4 つの場合を並べた表です。
>
> 1 つずつの中身（作られたファイル、書き換えの差、ログと task）です。
>
> `server` を option `{"project":"demo"}` で走らせた記録（22.2.7）。作られたファイル 3・書き換えられたファイル 4・予約された task 1。
>
> ▶ [このデモはサイトで動かせます](https://angular-deep-dive-cyan.vercel.app/chapter/sgen-server)

表から読めることです。

- **作られるファイル**: application builder では `main.server.ts`・`app.routes.server.ts` と、`app.config.server.ts`（standalone）か `app.module.server.ts`（NgModule）の 3 つ。browser builder では `app.routes.server.ts` の代わりに `tsconfig.server.json` ができます。
- **angular.json**: application builder は `build.options` に `server` と `outputMode` の 2 キーだけ。browser builder は `build.options.outputPath` の上書きと、`server` の target の 12 キーです。
- **tsconfig**: application builder は `tsconfig.app.json` の `types` に `node`。browser builder は `tsconfig.app.json` に触らず、`tsconfig.server.json` の側に `node` を書きます。「tsconfig.app.json が files だけ」の場合は `files` に `src/main.server.ts` が足されました（3 節の 130 行目）。
- **package.json と task**: どの場合も依存は同じ 3 つで、予約された task は `node-package`（`install`）が 1 つです。

## テストと直し方

| spec | describe / it（行） | 固めているもの |
| --- | --- | --- |
| `server/index_spec.ts` | `non standalone application`（48）: root module（57）・main（63）・名前を変えたアプリ（73・112）・依存（151）・install の task（158）・tsconfig（165）・provideClientHydration（172） | 1 節の 198〜204 行目、5 節、3 節の 134〜137 行目 |
| `standalone application`（179）: module を作らない（184）・`server` の option（190）・main（199）・名前（207・228）・app.config.server（249）・provideClientHydration（257） | 2 節、3 節の 113〜116 行目 |   |
| `Legacy browser builder`（264）: localize の types（291・299）・server の target（312）・outputPath（326）・コメント付きの tsconfig（335）・tsconfig.server.json の全体（345） | 4 節 |   |

📄 `走らせたコマンドと結果`

```
$ cd ~/angular-research/angular-cli   # 44129f66a3、読むだけ
$ pnpm bazel test //packages/schematics/angular:test --nocache_test_results --test_output=all \
    "--test_arg=--filter=^(Server Schematic) "
21 specs, 0 failures
//packages/schematics/angular:test                                       PASSED in 0.8s
```

`Server Schematic` の describe で絞ると 21 specs で、`it(` の数（21）と合います。44129f66a3 の spec には、`outputMode: 'static'`（118 行目）を確かめる `expect` も、2 回目が `noop` になること（185 行目）を確かめる it もありません。`browser-esbuild` の builder のアプリ（178 行目で webpack の道に入る）の it もありません。直すとしたら、次の場所になります。

- **71 行目の上書き**: 今の `outputPath` が文字列なら、その下の `browser` にする（`` `${outputPath}/browser` ``）形にし、server の 89 行目もそろえる。spec は `Legacy browser builder` の `should update workspace with a build target outputPath`（spec の 326 行目）の隣に、`outputPath` を変えたアプリの it を足すことになります。
- **237 行目の使われない変数**: `stripTsExtension` を消すだけで、雛形の出力は変わりません（`should create a tsconfig file for a generated application`（spec の 345 行目）がそのまま通ることで確かめる）。
- **118 行目**: `should update workspace and add the server option`（spec の 190 行目）に `expect(targets.build.options.outputMode).toEqual('static')` を足す形で固められます。

## 聞かれそうな質問

**Q. server と ssr の schematic は何が違いますか？**

server は `main.server.ts` などの雛形と `build.options.server`、`outputMode: 'static'`（118 行目）までで、Express の `server.ts` は作りません。ssr は中で server を呼んだあと（[次の回](08-sgen-ssr.md)）、`server.ts` を足して `outputMode` を `'server'` に書き直します。

**Q. ng generate server を 2 回打つとどうなりますか？**

2 回目は 181〜182 行目の条件（`server` の target があるか、`build.options.server` がある）に当たり、185 行目の `noop()` で何も変わりません。記録の「2 回目の server」も、作られたファイル・書き換えられたファイル・task がすべて 0 でした。

**Q. browser builder のとき、server の target の outputHashing が media になるのはなぜですか？**

53 行目で `'all'` を `'media'` に変えています。46〜49 行目のコメントのとおり、画像などのファイル名をサーバーとブラウザで同じにして、同じファイルを 2 回要求しないためです。

**Q. AppComponent を別の名前にしていても、正しい main.server.ts になりますか？**

199 行目の `resolveBootstrappedComponentData` が `main.ts` から名前と import のパスを読むので、別の名前でも、別名で import していても、その名前が雛形に入ります（spec の 73・112・207・228 行目）。読めないときだけ 200〜203 行目の既定の名前になります。

**Q. tsconfig.app.json の files に main.server.ts が足されるのはどんなときですか？**

`include` が配列でないか、`'src/**/*.ts'` の文字列を含まないとき（127 行目）だけです。今の ng new のアプリは `include` にこの文字列があるので足されず、`types` の `node` だけが足されます。

## 読み終えて

- server の schematic は、`build` の builder（178 行目）と standalone か（190 行目）で雛形のフォルダを 4 つから選び、option で変わるものはない。
- application builder では `build.options` に `server` と `outputMode: 'static'` の 2 キー、browser builder では別の `server` の target と `tsconfig.server.json`。
- webpack の道は `build` の `outputPath` を `dist/<project>/browser` に上書きし、`outputHashing: 'all'` を server では `'media'` にする。
- どちらでも依存 3 つと `provideClientHydration()` を足し、2 回目は `noop()`。

---

← 前: [NgModule の schematic：module](06-sgen-module.md)  
次: [SSR を足す schematic：ssr](08-sgen-ssr.md) →
