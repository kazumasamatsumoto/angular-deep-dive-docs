[目次](../README.md) › [ng new と ng generate の schematic を読む：@schematics/angular の作る側](README.md) › 第 6 回 / 全 12 回

# NgModule の schematic：module

> module/index.ts・files/\*：routing の module、lazy な route の追加（--route）、宣言先の module を探して import を足す流れ。

angular/angular-cli · 読了 約 10 分 · 中核 · [サイトで読む（デモが動きます）](https://angular-deep-dive-cyan.vercel.app/chapter/sgen-module)

---

この章で分かること：`ng generate module admin` が NgModule と routing の module の雛形をどの条件で選び、`--module` を付けたときに既存の module の `imports` へどう足し、`--route` を付けたときに lazy な route（`loadChildren`）とコンポーネントをどう足すかです。作られるファイルと、書き換えられる `app-module.ts`・`app-routing-module.ts` の差を、本物の schematic の 19 通りの記録で確かめます。

読む対象は angular-cli（44129f66a3）の `packages/schematics/angular/module/` の `index.ts`（197 行）・`schema.json`・`files/` の 2 つの雛形です。宣言先の module を探す `findModuleFromOptions`、`imports` や `Routes` の配列に挿入する `addImportToModule`・`addRouteDeclarationToModule` は[AST の道具の章](../sca/02-sca-ast-utils.md)、`loadChildren` の `import()` が実行時にどう読まれるかは[loadChildren の章](../router/11-router-lazy-loading.md)と[遅延モジュールの注入器の章](../ngmodule/15-ngmodule-lazy-module.md)です。

1. [1. ng new の schematic](01-sgen-ng-new.md)
2. [2. アプリを作る schematic](02-sgen-application.md)
3. [3. アプリの雛形](03-sgen-application-files.md)
4. [4. ライブラリを作る schematic](04-sgen-library.md)
5. [5. ng generate の小さな schematic](05-sgen-small-generators.md)
6. **6. NgModule の schematic**（この章）
7. [7. サーバーの入口を足す schematic](07-sgen-server.md)
8. [8. SSR を足す schematic](08-sgen-ssr.md)
9. [9. app-shell の schematic](09-sgen-app-shell.md)
10. [10. 設定を足す schematic](10-sgen-config.md)
11. [11. web-worker・service-worker・ai-config](11-sgen-workers-ai.md)
12. [12. spec と issue](12-sgen-tests-issues.md)

> [!NOTE]
> **ポイント**
>
> 記録は npm の `@schematics/angular` 22.2.7 です。`module/index.ts` は 44129f66a3 と 22.2.7 で 1 か所違い、22.2.7 は 3 節の 179〜186 行目の `componentOptions` に `type: ''` と `exportDefault: false` を足しています（main の 02a067813b、2026-10-21、Fixes #34449）。雛形と `schema.json` は同じです。

## 1. schema.json：routing・route・module

📄 `angular-cli/packages/schematics/angular/module/schema.json` L34–60 （▶ の行: 37, 41, 44, 48, 53, 57–59）

```json
34 │     "routing": {
35 │       "type": "boolean",
36 │       "description": "Create a routing module.",
37 ▶       "default": false,
38 │       "x-user-analytics": "ep.ng_routing"
39 │     },
40 │     "routingScope": {
41 ▶       "enum": ["Child", "Root"],
42 │       "type": "string",
43 │       "description": "The scope for the new routing module.",
44 ▶       "default": "Child"
45 │     },
46 │     "route": {
47 │       "type": "string",
48 ▶       "description": "The route path for a lazy-loaded module. When supplied, creates a component in the new module, and adds the route to that component in the `Routes` array declared in the module provided in the `--module` option."
49 │     },
50 │     "flat": {
51 │       "type": "boolean",
52 │       "description": "Create the new files at the top level of the current project root. ",
53 ▶       "default": false
54 │     },
55 │     "commonModule": {
56 │       "type": "boolean",
57 ▶       "description": "The new NgModule imports \"CommonModule\". ",
58 ▶       "default": true,
59 ▶       "visible": false
60 │     },
```

`routing` の既定は 37 行目で false、`routingScope` は 44 行目で `Child`（`forChild`）です。48 行目の `route` の説明のとおり、`--route` は `--module` と組で使い、新しい module の中にコンポーネントを 1 つ作って、`--module` の側の `Routes` に lazy な route を足します。55〜60 行目の `commonModule` は 59 行目で `visible: false`（ヘルプに出ない）で、application と library の schematic が `false` を渡すための option です。

## 2. 入口：path・module・lazy かどうか

📄 `angular-cli/packages/schematics/angular/module/index.ts` L138–159 （▶ の行: 140–141, 144–145, 149–152, 155–158）

```ts
138 │ const moduleSchematic: RuleFactory<ModuleOptions> = createProjectSchematic(
139 │   async (options, { tree }) => {
140 ▶     if (options.path === undefined) {
141 ▶       options.path = await createDefaultPath(tree, options.project);
142 │     }
143 │ 
144 ▶     if (options.module) {
145 ▶       options.module = findModuleFromOptions(tree, options);
146 │     }
147 │ 
148 │     let routingModulePath;
149 ▶     const isLazyLoadedModuleGen = !!(options.route && options.module);
150 ▶     if (isLazyLoadedModuleGen) {
151 ▶       options.routingScope = RoutingScope.Child;
152 ▶       routingModulePath = getRoutingModulePath(tree, options.module as string);
153 │     }
154 │ 
155 ▶     const parsedPath = parseName(options.path, options.name);
156 ▶     options.name = parsedPath.name;
157 ▶     options.path = parsedPath.path;
158 ▶     validateClassName(strings.classify(options.name));
159 │ 
```

1. **140〜142 行目 path**

   無ければプロジェクトの `src/app`。
2. **144〜146 行目 module**

   `--module=app` を `findModuleFromOptions` で実際のファイル（`/projects/shop/src/app/app-module.ts`）にします。見つからなければ例外で、候補は中身に `@NgModule` の文字があるファイルだけです。記録の `--module=nothing` の回は「Specified module 'nothing' does not exist.」、standalone のアプリで `--module=app.config.ts` と書いた回も同じ例外でした（`app.config.ts` に `@NgModule` は無い）。
3. **149〜153 行目 lazy**

   `route` と `module` の両方があれば lazy。`routingScope` を `Child` に固定し、`getRoutingModulePath`（4 節）で親の routing の module を探します。
4. **155〜158 行目 名前**

   `shared/admin` を path と name に分け、`Admin` がクラス名として正しいか検査します。

## 3. 雛形の 3 つの変数と 2 つのファイル

📄 `angular-cli/packages/schematics/angular/module/index.ts` L160–197 （▶ の行: 161, 163, 166–170, 175–177, 179–180, 185, 189–192）

```ts
160 │     const templateSource = apply(url('./files'), [
161 ▶       options.routing || (isLazyLoadedModuleGen && routingModulePath)
162 │         ? noop()
163 ▶         : filter((path) => !path.includes('-routing')),
164 │       applyTemplates({
165 │         ...strings,
166 ▶         'if-flat': (s: string) => (options.flat ? '' : s),
167 ▶         lazyRoute: isLazyLoadedModuleGen,
168 ▶         lazyRouteWithoutRouteModule: isLazyLoadedModuleGen && !routingModulePath,
169 ▶         lazyRouteWithRouteModule: isLazyLoadedModuleGen && !!routingModulePath,
170 ▶         ...options,
171 │       }),
172 │       move(parsedPath.path),
173 │     ]);
174 │     const moduleDasherized = strings.dasherize(options.name);
175 ▶     const modulePath = `${
176 ▶       !options.flat ? moduleDasherized + '/' : ''
177 ▶     }${moduleDasherized}${options.typeSeparator}module.ts`;
178 │ 
179 ▶     const componentOptions: ComponentOptions = {
180 ▶       module: modulePath,
181 │       flat: options.flat,
182 │       name: options.name,
183 │       path: options.path,
184 │       project: options.project,
185 ▶       standalone: false,
186 │     };
187 │ 
188 │     return chain([
189 ▶       !isLazyLoadedModuleGen ? addImportToNgModule(options) : noop(),
190 ▶       addRouteDeclarationToNgModule(options, routingModulePath),
191 ▶       mergeWith(templateSource),
192 ▶       isLazyLoadedModuleGen ? schematic('component', componentOptions) : noop(),
193 │     ]);
194 │   },
195 │ );
196 │ 
197 │ export default moduleSchematic;
```

161〜163 行目、routing の雛形（`-routing` を名前に含むファイル）を残すのは、`--routing` のときと、lazy で親に routing の module があるときです。167〜169 行目の 3 つの変数が雛形の分かれ道で、`lazyRoute`（lazy か）、`lazyRouteWithoutRouteModule`（lazy で親に routing の module が無い）、`lazyRouteWithRouteModule`（lazy で親にある）です。170 行目で `options` を後ろに重ねるので、雛形からは `routing`・`commonModule`・`routingScope`・`typeSeparator` も見えます。166 行目の `if-flat` は、ファイル名の `__name@dasherize@if-flat__` を `--flat` のとき空にする関数です。

📄 `angular-cli/packages/schematics/angular/module/files/__name@dasherize@if-flat__/__name@dasherize____typeSeparator__module.ts.template` L1–19 （▶ の行: 1–8, 13–16）

```
 1 ▶ import { NgModule } from '@angular/core';<% if (commonModule) { %>
 2 ▶ import { CommonModule } from '@angular/common';<% } %><% if (lazyRouteWithoutRouteModule) { %>
 3 ▶ import { Routes, RouterModule } from '@angular/router';<% } %>
 4 ▶ <% if ((!lazyRoute && routing) || lazyRouteWithRouteModule) { %>
 5 ▶ import { <%= classify(name) %>RoutingModule } from './<%= dasherize(name) %>-routing<%= typeSeparator %>module';<% } %>
 6 ▶ <% if (lazyRouteWithoutRouteModule) { %>
 7 ▶ const routes: Routes = [
 8 ▶   { path: '', component: <%= classify(name) %> }
 9 │ ];<% } %>
10 │ 
11 │ @NgModule({
12 │   declarations: [],
13 ▶   imports: [<% if (commonModule) { %>
14 ▶     CommonModule<% } %><% if ((!lazyRoute && routing) || lazyRouteWithRouteModule) { %>,
15 ▶     <%= classify(name) %>RoutingModule<% } %><% if (lazyRouteWithoutRouteModule) { %>,
16 ▶     RouterModule.forChild(routes)<% } %>
17 │   ]
18 │ })
19 │ export class <%= classify(name) %>Module { }
```

📄 `angular-cli/packages/schematics/angular/module/files/__name@dasherize@if-flat__/__name@dasherize__-routing__typeSeparator__module.ts.template` L1–11 （▶ の行: 2–3, 5, 8）

```
 1 │ import { NgModule } from '@angular/core';
 2 ▶ import { RouterModule, Routes } from '@angular/router';<% if (lazyRoute) { %>
 3 ▶ import { <%= classify(name) %> } from './<%= dasherize(name) %>';<% } %>
 4 │ 
 5 ▶ const routes: Routes = [<% if (lazyRoute) { %>{ path: '', component: <%= classify(name) %> }<% } %>];
 6 │ 
 7 │ @NgModule({
 8 ▶   imports: [RouterModule.for<%= routingScope %>(routes)],
 9 │   exports: [RouterModule]
10 │ })
11 │ export class <%= classify(name) %>RoutingModule { }
```

1. **ただの module**

   2 行目で `CommonModule` を import し、13〜14 行目で `imports` に入れるだけ。記録の `module admin` は `admin/admin-module.ts` の 1 つ。
2. **`--routing`**

   4〜5 行目で routing の module を import し、14〜15 行目で `imports` に足します。routing の雛形の 8 行目は `RouterModule.forChild(routes)`（`routingScope` が既定の `Child`）。
3. **lazy で親に routing の module がある**

   module の雛形は `--routing` と同じで、routing の雛形の 3 行目と 5 行目が、新しいコンポーネントを import して `{ path: '', component: Admin }` を書きます。
4. **lazy で親に routing の module が無い**

   routing の雛形は 161〜163 行目で落ち、module の雛形の 3 行目と 6〜9 行目が自分の中に `Routes` を書き、16 行目で `RouterModule.forChild(routes)` を入れます。

13〜16 行目の区切りの `,` は、2 つ目と 3 つ目の項目の**前**に付きます。1 つ目の `CommonModule` が無い（`commonModule` が false）と、14 行目の `,` が配列の先頭に来ます。記録の `--common-module=false --routing` の回の `admin-module.ts` は `imports: [,` で始まり、手元でこのファイルを `ngc`（`@angular/compiler-cli` 22.2.6、`strict`）に通すと `TS2322: Type '(typeof AdminRoutingModule | undefined)[]' is not assignable to type ...` で止まりました（配列の先頭が空き要素の `undefined`）。application は `commonModule: false` と `routing` を渡しますが（[第 2 回](02-sgen-application.md)の 82〜91 行目）、その `app-module.ts` は雛形で上書きされるので表に出ません。`commonModule` はヘルプに出ない option で、`ng g module admin --common-module=false --routing` と打ったときだけ起きます。gh で探した範囲では、これを扱う issue はありませんでした。

## 4. 既存の module を書き換える 2 つの Rule

📄 `angular-cli/packages/schematics/angular/module/index.ts` L43–82 （▶ の行: 44–47, 50, 55, 61–62, 64–65, 68, 72, 74–75, 78）

```ts
43 │ function buildRelativeModulePath(options: ModuleOptions, modulePath: string): string {
44 ▶   const importModulePath = join(
45 ▶     options.path ?? '',
46 ▶     options.flat ? '' : strings.dasherize(options.name),
47 ▶     strings.dasherize(options.name) + options.typeSeparator + 'module',
48 │   );
49 │ 
50 ▶   return buildRelativePath(modulePath, importModulePath);
51 │ }
52 │ 
53 │ function addImportToNgModule(options: ModuleOptions): Rule {
54 │   return (host: Tree) => {
55 ▶     if (!options.module) {
56 │       return host;
57 │     }
58 │ 
59 │     const modulePath = options.module;
60 │ 
61 ▶     const sourceText = host.readText(modulePath);
62 ▶     const source = ts.createSourceFile(modulePath, sourceText, ts.ScriptTarget.Latest, true);
63 │ 
64 ▶     const relativePath = buildRelativeModulePath(options, modulePath);
65 ▶     const changes = addImportToModule(
66 │       source,
67 │       modulePath,
68 ▶       strings.classify(`${options.name}Module`),
69 │       relativePath,
70 │     );
71 │ 
72 ▶     const recorder = host.beginUpdate(modulePath);
73 │     for (const change of changes) {
74 ▶       if (change instanceof InsertChange) {
75 ▶         recorder.insertLeft(change.pos, change.toAdd);
76 │       }
77 │     }
78 ▶     host.commitUpdate(recorder);
79 │ 
80 │     return host;
81 │   };
82 │ }
```

`--module` だけ（lazy でない）のとき、3 節の 189 行目でこの Rule が動きます。44〜48 行目で新しい module のパス（`/projects/shop/src/app/admin/admin-module`）を作り、50 行目で親からの相対パス（`./admin/admin-module`）にします。62 行目で親を TypeScript の AST にし、65〜70 行目の `addImportToModule` で `AdminModule` の import 文と `imports` への追加を `InsertChange` として受け取り、72〜78 行目で `UpdateRecorder` に流します。記録の `--module=app` の回では `app-module.ts` の `imports` の最後に `AdminModule` が足され、`--module=app-routing` の回では routing の module の `imports: [RouterModule.forRoot(routes), AdminModule]` になりました。

📄 `angular-cli/packages/schematics/angular/module/index.ts` L84–117 （▶ の行: 89, 92–93, 97–98, 100, 105–106, 108, 112）

```ts
 84 │ function addRouteDeclarationToNgModule(
 85 │   options: ModuleOptions,
 86 │   routingModulePath: string | undefined,
 87 │ ): Rule {
 88 │   return (host: Tree) => {
 89 ▶     if (!options.route) {
 90 │       return host;
 91 │     }
 92 ▶     if (!options.module) {
 93 ▶       throw new Error('Module option required when creating a lazy loaded routing module.');
 94 │     }
 95 │ 
 96 │     let path: string;
 97 ▶     if (routingModulePath) {
 98 ▶       path = routingModulePath;
 99 │     } else {
100 ▶       path = options.module;
101 │     }
102 │ 
103 │     const sourceText = host.readText(path);
104 │ 
105 ▶     const addDeclaration = addRouteDeclarationToModule(
106 ▶       ts.createSourceFile(path, sourceText, ts.ScriptTarget.Latest, true),
107 │       path,
108 ▶       buildRoute(options, options.module),
109 │     ) as InsertChange;
110 │ 
111 │     const recorder = host.beginUpdate(path);
112 ▶     recorder.insertLeft(addDeclaration.pos, addDeclaration.toAdd);
113 │     host.commitUpdate(recorder);
114 │ 
115 │     return host;
116 │   };
117 │ }
```

📄 `angular-cli/packages/schematics/angular/module/index.ts` L119–136 （▶ の行: 121, 124–125, 127, 131–133, 135）

```ts
119 │ function getRoutingModulePath(host: Tree, modulePath: string): string | undefined {
120 │   const routingModulePath =
121 ▶     modulePath.endsWith(ROUTING_MODULE_EXT_LEGACY) || modulePath.endsWith(ROUTING_MODULE_EXT)
122 │       ? modulePath
123 │       : modulePath
124 ▶           .replace(MODULE_EXT_LEGACY, ROUTING_MODULE_EXT_LEGACY)
125 ▶           .replace(MODULE_EXT, ROUTING_MODULE_EXT);
126 │ 
127 ▶   return host.exists(routingModulePath) ? routingModulePath : undefined;
128 │ }
129 │ 
130 │ function buildRoute(options: ModuleOptions, modulePath: string) {
131 ▶   const relativeModulePath = buildRelativeModulePath(options, modulePath);
132 ▶   const moduleName = `${strings.classify(options.name)}Module`;
133 ▶   const loadChildren = `() => import('${relativeModulePath}').then(m => m.${moduleName})`;
134 │ 
135 ▶   return `{ path: '${options.route}', loadChildren: ${loadChildren} }`;
136 │ }
```

lazy のときは 3 節の 190 行目でこちらが動きます。92〜94 行目、`--route` があって `--module` が無ければ「Module option required when creating a lazy loaded routing module.」（記録の `--route=admin` だけの回）。書き換える先は、親の routing の module があればそれ（97〜98 行目）、無ければ親の module（100 行目）です。`getRoutingModulePath` は 124〜125 行目で `app-module.ts` の `-module` を `-routing-module` に置き換えた名前を探すだけで、別の名前の routing の module は見つけません。133 行目で `() => import('./admin/admin-module').then(m => m.AdminModule)` を作り、135 行目の 1 行を `Routes` の配列に足します。親が routing の module を持たず、`Routes` の配列も無い（NgModule・routing なしのアプリ）と、`addRouteDeclarationToModule` が「Couldn't find a route declaration in ...」で止まります。`app-module.ts` に `RouterModule.forRoot([])` を直接書いたアプリ（spec の 168 行目の形）なら、その配列に足されます。

## 5. lazy のコンポーネントと、ワークスペースの既定

3 節の 179〜186 行目の `componentOptions` で、lazy のときだけ 192 行目で component の schematic を呼びます。`module` に新しい module のパスを渡すので、コンポーネントは `AdminModule` の `declarations` に入り、`standalone: false` です。routing の雛形の 3 行目は `'./' + dasherize(name)` と `classify(name)`、つまり `./admin` と `Admin` を決め打ちで参照します。44129f66a3 の 179〜186 行目は `type` を渡さないので、ワークスペースの `angular.json` に component の `type: "component"` があると（v20 への `ng update` で入る形）、コンポーネントは `admin.component.ts` と `AdminComponent` になり、routing の module の import が解けません。記録の「（44129f66a3）」の回がこの形で、22.2.7 の回は `admin.ts` と `Admin` です（02a067813b は `exportDefault: false` も足しています）。

📄 `angular-cli/packages/schematics/angular/component/schema.json` L133–142 （▶ の行: 133, 136, 138, 140–141）

```json
133 ▶     "export": {
134 │       "type": "boolean",
135 │       "default": false,
136 ▶       "description": "Automatically export the component from the specified NgModule, making it accessible to other modules in the application."
137 │     },
138 ▶     "exportDefault": {
139 │       "type": "boolean",
140 ▶       "default": false,
141 ▶       "description": "Use a default export for the component in its TypeScript file instead of a named export."
142 │     },
```

`exportDefault` は component の schematic の option で、138〜142 行目のとおり default の export にします。ところが NgModule に宣言するときの import は名前付きのままです。記録の最後の回（`ng g component card --standalone=false --export-default`）は、`card.ts` が `export default class Card`、`app-module.ts` に足された import が `import { Card } from './card/card'` で、手元でこのアプリを `ngc` に通すと `TS2614: Module '"./card/card"' has no exported member 'Card'` で止まりました。`component/index.ts` も `utility/add-declaration-to-ng-module.ts` も `exportDefault` を読んでいません（origin/main も同じ）。[第 4 回](04-sgen-library.md)の library の `--standalone=false` で起きるのも同じ形です。

## 6. デモ：作られるファイルと、書き換えられる module

> **🧪 DEMO — ng g module の 19 通り（記録）**
>
> 手元の記録のスクリプトが、`workspace` と `application`（`name: 'shop'`、`--standalone=false`）で作った NgModule のアプリの上で、`@schematics/angular` 22.2.7（と 44129f66a3 の写し）の `module` を走らせた記録です。「type: component」の 2 つの回は、CLI が入れ子の schematic にも `angular.json` の既定を当てる変換を runner の検証の前に足して真似ています。
>
> 22.2.7・NgModule・routing あり ／ options `{"project":"shop","name":"admin"}`
>
> 作られたファイル: admin/admin-module.ts
>
> 既存のファイルは書き換えられていません。
>
> ▶ [このデモはサイトで動かせます](https://angular-deep-dive-cyan.vercel.app/chapter/sgen-module)

## テストと直し方

spec は `module/index_spec.ts`（`describe('Module Schematic')` 14 行目、it 12 個）です。

| 約束 | it（行） |
| --- | --- |
| module を作る・`--module` で import する（flat・深い path） | 47・55・64・73 行目 |
| `--routing` | 100 行目 |
| 名前の dasherize・sourceRoot | 115・123 行目 |
| lazy：親に routing の module がある | `describe('lazy route generator')` 131 行目、138 行目 |
| lazy：親の module に route を直接書く | 168 行目 |
| lazy：flat、並びの routing の module、RouterModule を重ねない | 212・238・282 行目 |
| `commonModule: false` と `routing` の組 | 無し |

📄 `走らせたコマンドと結果（../angular-cli、44129f66a3）`

```
cd ~/angular-research/angular-cli   # 44129f66a3
pnpm bazel test //packages/schematics/angular:test --nocache_test_results --test_output=errors \
  '--test_arg=--filter=^Module Schematic'
# test.log: Ran 12 of 863 specs / 12 specs, 0 failures
//packages/schematics/angular:test                                       PASSED
```

3 節の先頭の `,` を直すなら、`module/files/__name@dasherize@if-flat__/__name@dasherize____typeSeparator__module.ts.template` の 13〜16 行目を、項目の配列を作って `join(',\n ')` する形にするか、区切りを項目の**後ろ**に付ける形にします。spec は `index_spec.ts` の 100 行目の隣に `{ ...defaultOptions, routing: true, commonModule: false }` で走らせ、`imports: [,` を含まないことと `FooRoutingModule` を含むことを見る it を足します。5 節の `exportDefault` は、`utility/add-declaration-to-ng-module.ts` の options に `exportDefault` を足して `import X from` の形にするか、component の schematic の側で NgModule に宣言するときは `exportDefault` を断る形が考えられ、spec は `component/index_spec.ts` の standalone でない describe に足します。

## 聞かれそうな質問

**Q. `--route` を付けると、どのファイルが書き換わりますか？**

親の routing の module（`app-routing-module.ts`）の `Routes` です。無ければ親の module の中の `Routes`。どちらも無いと例外です（97〜101 行目と、記録の 3 つの lazy の回）。

**Q. standalone のアプリで `ng g module admin --route admin --module app` は使えますか？**

使えません。`findModuleFromOptions` は `@NgModule` を含むファイルしか候補にしないので、`app.routes.ts` や `app.config.ts` を指しても見つかりません（記録の最後から 2 つ目の回）。開いている issue #24497（2023-01-06、「ng g module with route option not working with the new provideRouter」）がこの話です。

**Q. lazy の module に作られるコンポーネントは standalone ですか？**

いいえ。179〜186 行目で `standalone: false` と `module` を渡すので、新しい module の `declarations` に入ります。

**Q. `--module` を書かないと、どの module にも import されませんか？**

されません。55〜57 行目で `options.module` が無ければ何もしません（component や directive は近くの module を探して宣言しますが、module の schematic は探しません）。

## 読み終えて

- 雛形は module と routing の module の 2 つ。3 つの変数（`lazyRoute`・`…WithoutRouteModule`・`…WithRouteModule`）で中身が変わる。
- `--module` だけなら親の `imports` に足し、`--route` も付ければ親の `Routes` に `loadChildren` を足してコンポーネントを 1 つ作る。
- 親の routing の module は名前の置き換えで探すだけ。`@NgModule` の無いファイルは宣言先にならない。
- `commonModule: false` と `routing` の組で `imports: [,` になる。component の `exportDefault` は NgModule の宣言と合わない。

---

← 前: [ng generate の小さな schematic：directive・pipe・service・guard ほか](05-sgen-small-generators.md)  
次: [サーバーの入口を足す schematic：server](07-sgen-server.md) →
