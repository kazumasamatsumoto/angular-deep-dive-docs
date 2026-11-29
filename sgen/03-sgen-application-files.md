[目次](../README.md) › [ng new と ng generate の schematic を読む：@schematics/angular の作る側](README.md) › 第 3 回 / 全 12 回

# アプリの雛形：application/files を読む

> application/files/\*：common-files・module-files・standalone-files の雛形、template の変数と条件、app.config.ts・app.routes.ts・main.ts・app.ts が option でどう変わるか。

angular/angular-cli · 読了 約 12 分 · 基礎 · [サイトで読む（デモが動きます）](https://angular-deep-dive-cyan.vercel.app/chapter/sgen-application-files)

---

この章で分かること：application の schematic が `files/` の 3 つのフォルダ（`standalone-files`・`module-files`・`common-files`）から、どの条件でどのファイルを選び、雛形の `<% if %>` がどの行を出すかです。`main.ts`・`app.config.ts`・`app.ts`・`app-module.ts`・spec・`tsconfig.spec.json` が、standalone・routing・zoneless・インライン・`viewEncapsulation`・名前の流儀でどう変わるかを、本物の schematic の記録で並べます。

読む対象は angular-cli（44129f66a3）の `packages/schematics/angular/application/index.ts` の 101〜143 行目と 399〜422 行目、`application/files/**` の雛形です。雛形の書き方（`applyTemplates`、`<%= %>`、ファイル名の `__suffix__`）は[Rule の組み立ての章](../cli/14-schematics-rules.md)、`app.config.ts` の雛形の 1〜11 行目は[provideBrowserGlobalErrorListeners の章](../err/03-err-global-listeners.md)で引用しているので、ここでは記録の中身で見ます。どの Rule の順で雛形が当たるかは[第 2 回](02-sgen-application.md)の 3 節です。

1. [1. ng new の schematic](01-sgen-ng-new.md)
2. [2. アプリを作る schematic](02-sgen-application.md)
3. **3. アプリの雛形**（この章）
4. [4. ライブラリを作る schematic](04-sgen-library.md)
5. [5. ng generate の小さな schematic](05-sgen-small-generators.md)
6. [6. NgModule の schematic](06-sgen-module.md)
7. [7. サーバーの入口を足す schematic](07-sgen-server.md)
8. [8. SSR を足す schematic](08-sgen-ssr.md)
9. [9. app-shell の schematic](09-sgen-app-shell.md)
10. [10. 設定を足す schematic](10-sgen-config.md)
11. [11. web-worker・service-worker・ai-config](11-sgen-workers-ai.md)
12. [12. spec と issue](12-sgen-tests-issues.md)

> [!WARNING]
> **ハマりどころ**
>
> 雛形は 44129f66a3 と記録に使った 22.2.7 で 3 つ違います。`standalone-files` と `module-files` の `app__suffix__.ts.template` は 22.2.7 で `encapsulation: ViewEncapsulation.<値>` を出し、`module-files/src/main.ts.template` は 22.2.7 で `defaultEncapsulation` を出さなくなりました（3 節）。引用は 44129f66a3 のもの、デモは 22.2.7 と「44129f66a3 の写し」（違うファイルを 44129f66a3 のものに戻した写し）の両方の記録です。

## 1. 3 つのフォルダを選ぶ規則

📄 `angular-cli/packages/schematics/angular/application/index.ts` L101–121 （▶ の行: 102–105, 107, 109–112, 115–116, 118, 120）

```ts
101 │       mergeWith(
102 ▶         apply(url(options.standalone ? './files/standalone-files' : './files/module-files'), [
103 ▶           options.routing ? noop() : filter((path) => !path.endsWith('app.routes.ts.template')),
104 ▶           componentOptions.skipTests
105 ▶             ? filter((path) => !path.endsWith('.spec.ts.template'))
106 │             : noop(),
107 ▶           applyTemplates({
108 │             utils: strings,
109 ▶             ...options,
110 ▶             ...componentOptions,
111 ▶             selector: appRootSelector,
112 ▶             relativePathToWorkspaceRoot: relativePathToWorkspaceRoot(appDir),
113 │             appName: options.name,
114 │             folderName,
115 ▶             suffix,
116 ▶             typeSeparator,
117 │           }),
118 ▶           move(appDir),
119 │         ]),
120 ▶         MergeStrategy.Overwrite,
121 │       ),
```

📄 `angular-cli/packages/schematics/angular/application/index.ts` L122–143 （▶ の行: 123–125, 127–128, 132, 138, 140, 142）

```ts
122 │       mergeWith(
123 ▶         apply(url('./files/common-files'), [
124 ▶           options.minimal
125 ▶             ? filter((path) => !path.endsWith('tsconfig.spec.json.template'))
126 │             : noop(),
127 ▶           componentOptions.inlineTemplate
128 ▶             ? filter((path) => !path.endsWith('app__suffix__.html.template'))
129 │             : noop(),
130 │           applyTemplates({
131 │             utils: strings,
132 ▶             ...options,
133 │             selector: appRootSelector,
134 │             relativePathToWorkspaceRoot: relativePathToWorkspaceRoot(appDir),
135 │             appName: options.name,
136 │             folderName,
137 │             suffix,
138 ▶             testRunner: options.testRunner,
139 │           }),
140 ▶           move(appDir),
141 │         ]),
142 ▶         MergeStrategy.Overwrite,
143 │       ),
```

1. **102 行目 どちらか一方**

   `standalone` なら `standalone-files`（`main.ts`・`app.config.ts`・`app.routes.ts`・`app.ts`・spec）、そうでなければ `module-files`（`main.ts`・`app-module.ts`・`app.ts`・spec）。
2. **103 行目 routing**

   routing でなければ `app.routes.ts` を落とします。`module-files` には routing のファイルが無く、`app-routing-module.ts` は第 2 回の 82〜91 行目の `schematic('module', { routing })` が作ります。
3. **104〜106 行目 テスト**

   `componentOptions.skipTests`（`--minimal` なら必ず真。1 節の後半）なら spec の雛形を落とします。
4. **107〜117 行目 変数**

   `options` と `componentOptions` を全部渡し、`selector`（`app-root`）、`relativePathToWorkspaceRoot`（`projects/shop` なら `../..`）、`suffix`・`typeSeparator` を足します。
5. **118・120 行目 置いて上書き**

   `appDir` の下へ動かし、`MergeStrategy.Overwrite` で、第 2 回の 92〜100 行目で `component` が作った同じパスを上書きします。
6. **122〜143 行目 共通のファイル**

   `index.html`・`styles.css`・`favicon.ico`・`tsconfig.app.json`・`tsconfig.spec.json`・`app.html`。`--minimal` なら 125 行目で `tsconfig.spec.json` を、インラインのテンプレートなら 128 行目で `app.html` を落とします。130 行目の変数には `componentOptions` が入らず、138 行目で `testRunner` を足します。

### getComponentOptions：--minimal の既定と 2016 の名前

📄 `angular-cli/packages/schematics/angular/application/index.ts` L399–422 （▶ の行: 400, 402–404, 409–411, 416–418）

```ts
399 │ function getComponentOptions(options: ApplicationOptions): Partial<ComponentOptions> {
400 ▶   const componentOptions: Partial<ComponentOptions> = !options.minimal
401 │     ? {
402 ▶         inlineStyle: options.inlineStyle,
403 ▶         inlineTemplate: options.inlineTemplate,
404 ▶         skipTests: options.skipTests,
405 │         style: options.style as unknown as ComponentStyle,
406 │         viewEncapsulation: options.viewEncapsulation,
407 │       }
408 │     : {
409 ▶         inlineStyle: options.inlineStyle ?? true,
410 ▶         inlineTemplate: options.inlineTemplate ?? true,
411 ▶         skipTests: true,
412 │         style: options.style as unknown as ComponentStyle,
413 │         viewEncapsulation: options.viewEncapsulation,
414 │       };
415 │ 
416 ▶   if (options.fileNameStyleGuide === '2016') {
417 ▶     componentOptions.type = 'component';
418 ▶     componentOptions.addTypeToClassName = false;
419 │   }
420 │ 
421 │   return componentOptions;
422 │ }
```

雛形の `inlineStyle`・`inlineTemplate`・`skipTests` は `options` ではなくここで決まった `componentOptions` の値で、1 節の 110 行目で `options` の後ろに重ねられます。`--minimal` では 409〜411 行目、インラインの 2 つは書かなければ真、`skipTests` は**必ず**真です。記録の「standalone・--minimal」の回は `app.ts` が `styles: []` と `template` を持ち、`app.html`・`app.css`・spec・`tsconfig.spec.json` がありません。416〜419 行目の 2016 の流儀では、第 2 回の 92 行目の `component` に `type: 'component'` と `addTypeToClassName: false` を渡すので、ファイルは `app.component.ts`、クラス名は `App` のままです（記録の 2016 の回の `app.module.ts` は `import { App } from './app.component'`）。

## 2. standalone と NgModule の雛形

### standalone：main.ts・app.routes.ts・app.ts

📄 `angular-cli/packages/schematics/angular/application/files/standalone-files/src/main.ts.template` L1–6 （▶ の行: 1–3, 5）

```
1 ▶ import { bootstrapApplication } from '@angular/platform-browser';
2 ▶ import { appConfig } from './app/app.config';
3 ▶ import { App } from './app/app<%= suffix %>';
4 │ 
5 ▶ bootstrapApplication(App, appConfig)
6 │   .catch((err) => console.error(err));
```

📄 `angular-cli/packages/schematics/angular/application/files/standalone-files/src/app/app.routes.ts.template` L1–3 （▶ の行: 3）

```
1 │ import { Routes } from '@angular/router';
2 │ 
3 ▶ export const routes: Routes = [];
```

📄 `angular-cli/packages/schematics/angular/application/files/standalone-files/src/app/app__suffix__.ts.template` L1–20 （▶ の行: 1–2, 5–9, 12–13, 16, 18–19）

```
 1 ▶ import { Component, signal } from '@angular/core';<% if (routing) { %>
 2 ▶ import { RouterOutlet } from '@angular/router';<% } %>
 3 │ 
 4 │ @Component({
 5 ▶   imports: [<% if (routing) { %>RouterOutlet<% } %>],
 6 ▶   selector: '<%= selector %>',<% if (inlineStyle) { %>
 7 ▶   styles: [],<% } else { %>
 8 ▶   styleUrl: './app<%= suffix %>.<%= style %>',<% } %><% if (inlineTemplate) { %>
 9 ▶   template: `
10 │     <h1>Hello, {{ title() }}</h1>
11 │ 
12 ▶     <% if (routing) {
13 ▶      %><router-outlet /><%
14 │     } %>
15 │   `,<% } else { %>
16 ▶   templateUrl: './app<%= suffix %>.html',<% } %>
17 │ })
18 ▶ export class App {
19 ▶   protected readonly title = signal('<%= name %>');
20 │ }
```

`main.ts` に条件はなく、3 行目の `<%= suffix %>` だけが 2016 の流儀で `./app/app.component` になります。`bootstrapApplication` の中身は[bootstrapApplication の章](../boot/07-boot-bootstrap-application.md)です。`app.ts` は 1〜2 行目と 5 行目が routing のとき `RouterOutlet` を import して `imports` に入れ、6〜8 行目がインラインのスタイル（`styles: []`）か `styleUrl: './app.css'`、8〜16 行目がインラインのテンプレートか `templateUrl` です。12〜14 行目は、テンプレートの文字列の中にもう 1 段 `<% if (routing) %>` を入れて `<router-outlet />` を出します。19 行目の `title` は `signal` で、`name`（プロジェクト名）がそのまま入ります。

`app.config.ts` の雛形は、zoneless でなければ `provideZoneChangeDetection({ eventCoalescing: true })` を、routing なら `provideRouter(routes)` を出します。記録の「routing なし」の回では、`provideRouter` を囲む `<% if (routing) %>` の前の空白 4 つが行に残り、`providers` の最後に空白だけの行ができます（コンパイルには影響しません）。

### NgModule：app-module.ts・main.ts・app.ts

📄 `angular-cli/packages/schematics/angular/application/files/module-files/src/app/app__typeSeparator__module.ts.template` L1–20 （▶ の行: 1–4, 8, 11–12, 15–16, 18）

```
 1 ▶ import { NgModule, provideBrowserGlobalErrorListeners<% if (!zoneless) { %>, provideZoneChangeDetection<% } %> } from '@angular/core';
 2 ▶ import { BrowserModule } from '@angular/platform-browser';<% if (routing) { %>
 3 ▶ import { AppRoutingModule } from './app-routing<%= typeSeparator %>module';<% } %>
 4 ▶ import { App } from './app<%= suffix %>';
 5 │ 
 6 │ @NgModule({
 7 │   declarations: [
 8 ▶     App
 9 │   ],
10 │   imports: [
11 ▶     BrowserModule<% if (routing) { %>,
12 ▶     AppRoutingModule<% } %>
13 │   ],
14 │   providers: [
15 ▶     provideBrowserGlobalErrorListeners(),<% if (!zoneless) { %>
16 ▶     provideZoneChangeDetection({ eventCoalescing: true }),<% } %>
17 │   ],
18 ▶   bootstrap: [App]
19 │ })
20 │ export class AppModule { }
```

📄 `angular-cli/packages/schematics/angular/application/files/module-files/src/main.ts.template` L1–8 （▶ の行: 1, 3, 5–6）

```
1 ▶ <% if (!!viewEncapsulation) { %>import { ViewEncapsulation } from '@angular/core';
2 │ <% } %>import { platformBrowser } from '@angular/platform-browser';
3 ▶ import { AppModule } from './app/app<%= typeSeparator %>module';
4 │ 
5 ▶ platformBrowser().bootstrapModule(AppModule, {
6 ▶   <% if (!!viewEncapsulation) { %> defaultEncapsulation: ViewEncapsulation.<%= viewEncapsulation %><% } %>
7 │ })
8 │   .catch(err => console.error(err));
```

📄 `angular-cli/packages/schematics/angular/application/files/module-files/src/app/app__suffix__.ts.template` L1–20 （▶ の行: 5–7, 9–10, 12–13）

```
 1 │ import { Component, signal } from '@angular/core';
 2 │ 
 3 │ @Component({
 4 │   selector: '<%= selector %>',
 5 ▶   standalone: false,<% if (inlineStyle) { %>
 6 ▶   styles: [],<% } else { %>
 7 ▶   styleUrl: './app<%= suffix %>.<%= style %>',<% } %><% if (inlineTemplate) { %>
 8 │   template: `
 9 ▶     <h1>Hello, {{ title() }}</h1>
10 ▶     <p>Congratulations! Your app is running. 🎉</p>
11 │     
12 ▶     <% if (routing) {
13 ▶      %><router-outlet /><%
14 │     } %>
15 │   `,<% } else { %>
16 │   templateUrl: './app<%= suffix %>.html',<% } %>
17 │ })
18 │ export class App {
19 │   protected readonly title = signal('<%= name %>');
20 │ }
```

`app-module.ts` のファイル名は `app__typeSeparator__module` で、2025 は `app-module.ts`、2016 は `app.module.ts`。3 行目の routing の module の import も同じ区切りです。15〜16 行目は standalone の `app.config.ts` と同じ 2 つの provider を `NgModule` の `providers` に書きます（NgModule の起動は[bootstrapModule の章](../ngmodule/11-ngmodule-bootstrap-module.md)）。`app.ts` は 5 行目で `standalone: false`。インラインのテンプレートの 10 行目に、standalone の雛形には無い「Congratulations! Your app is running. 🎉」の段落があります（記録の「NgModule・--inline-template」と「standalone・--inline-template」の違い）。

## 3. viewEncapsulation：44129f66a3 では効いていなかった

44129f66a3 の雛形で `viewEncapsulation` を見るのは、2 節の `module-files/src/main.ts.template` の 1〜2 行目と 5〜7 行目だけです。standalone の雛形は一度も見ません。`componentOptions` の 406・413 行目で `component` の schematic には渡りますが、その出力は 1 節の 120 行目の `Overwrite` で雛形の `app.ts` に置き換わります。記録の「standalone・--view-encapsulation=ShadowDom（44129f66a3）」の回の `app.ts` には `encapsulation` がありません。NgModule の回は `main.ts` に `bootstrapModule(AppModule, { defaultEncapsulation: ViewEncapsulation.ShadowDom })` が出ますが、`bootstrapModule` の 2 つ目の引数の compiler の option を読むのは angular の `packages/core/src/application/application_ngmodule_factory_compiler.ts` の `compileNgModuleFactory` で、31〜33 行目で `ngJitMode` が false（AOT のビルド）ならすぐ戻り、41〜44 行目の `setJitOptions`（JIT のコンパイラの設定）に渡るのは JIT のときだけです。

これを直したのが main の 1c1fe4e888（2026-10-18、Fixes #34388。22.2.x には eec8dc049a）です。2 つの `app__suffix__.ts.template` の 1 行目に `ViewEncapsulation` の import、`@Component({` の直後に `encapsulation: ViewEncapsulation.<%= viewEncapsulation %>,` を足し、`main.ts.template` から `defaultEncapsulation` を消し、第 2 回の 4 節の 205〜223 行目で `component` の既定にも `viewEncapsulation` を書くようにしました。44129f66a3 の spec は `index_spec.ts` の 723 行目の it「should set 'defaultEncapsulation' in main.ts when 'ViewEncapsulation' is provided」で、効かない形を固めていました（直しのコミットでこの it も書き換わっています）。カプセル化の 3 つの形の実行時の違いは[Emulated・None・ShadowDom の章](../domr/06-domr-encapsulation.md)です。

## 4. 共通のファイル：index.html・tsconfig・spec・app.html

📄 `angular-cli/packages/schematics/angular/application/files/common-files/src/index.html.template` L1–13 （▶ の行: 5–6, 8, 11）

```
 1 │ <!doctype html>
 2 │ <html lang="en">
 3 │ <head>
 4 │   <meta charset="utf-8">
 5 ▶   <title><%= utils.classify(name) %></title>
 6 ▶   <base href="/">
 7 │   <meta name="viewport" content="width=device-width, initial-scale=1">
 8 ▶   <link rel="icon" type="image/x-icon" href="favicon.ico">
 9 │ </head>
10 │ <body>
11 ▶   <<%= selector %>></<%= selector %>>
12 │ </body>
13 │ </html>
```

📄 `angular-cli/packages/schematics/angular/application/files/common-files/tsconfig.app.json.template` L1–14 （▶ の行: 4, 6, 9, 12）

```
 1 │ /* To learn more about Typescript configuration file: https://www.typescriptlang.org/docs/handbook/tsconfig-json.html. */
 2 │ /* To learn more about Angular compiler options: https://angular.dev/reference/configs/angular-compiler-options. */
 3 │ {
 4 ▶   "extends": "<%= relativePathToWorkspaceRoot %>/tsconfig.json",
 5 │   "compilerOptions": {
 6 ▶     "types": []
 7 │   },
 8 │   "include": [
 9 ▶     "src/**/*.ts"
10 │   ],
11 │   "exclude": [
12 ▶     "src/**/*.spec.ts"
13 │   ]
14 │ }
```

📄 `angular-cli/packages/schematics/angular/application/files/common-files/tsconfig.spec.json.template` L1–14 （▶ の行: 4, 7, 11–12）

```
 1 │ /* To learn more about Typescript configuration file: https://www.typescriptlang.org/docs/handbook/tsconfig-json.html. */
 2 │ /* To learn more about Angular compiler options: https://angular.dev/reference/configs/angular-compiler-options. */
 3 │ {
 4 ▶   "extends": "<%= relativePathToWorkspaceRoot %>/tsconfig.json",
 5 │   "compilerOptions": {
 6 │     "types": [
 7 ▶       "<%= testRunner === 'vitest' ? 'vitest/globals' : 'jasmine' %>"
 8 │     ]
 9 │   },
10 │   "include": [
11 ▶     "src/**/*.d.ts",
12 ▶     "src/**/*<% if (standalone) { %>.spec<% } %>.ts"
13 │   ]
14 │ }
```

`index.html` の 5 行目の `<title>` は `classify(name)`（`shop` → `Shop`）、11 行目でセレクタの要素を置きます。`tsconfig.app.json` は 4 行目で根の `tsconfig.json` を `relativePathToWorkspaceRoot` で継ぎ、6 行目の `types: []` で `@types` を自動で読まず、12 行目で spec を外します。`tsconfig.spec.json` は 7 行目で runner の型（`vitest/globals` か `jasmine`）、12 行目は standalone なら `src/**/*.spec.ts`、NgModule なら `src/**/*.ts` です。この形は 5b0afb324d（2025-11-10、「correct tsconfig.spec.json include for spec files」）で `src/**/*.ts` から変わりました。記録の NgModule の回の `tsconfig.spec.json` は `"src/**/*.ts"` です。

📄 `angular-cli/packages/schematics/angular/application/files/standalone-files/src/app/app__suffix__.spec.ts.template` L1–24 （▶ の行: 7, 18, 20, 22）

```
 1 │ import { TestBed } from '@angular/core/testing';
 2 │ import { App } from './app<%= suffix %>';
 3 │ 
 4 │ describe('App', () => {
 5 │   beforeEach(async () => {
 6 │     await TestBed.configureTestingModule({
 7 ▶       imports: [App],
 8 │     })
 9 │       .compileComponents();
10 │   });
11 │ 
12 │   it('should create the app', () => {
13 │     const fixture = TestBed.createComponent(App);
14 │     const app = fixture.componentInstance;
15 │     expect(app).toBeTruthy();
16 │   });
17 │ 
18 ▶   it('should render title', <% if (zoneless) { %>async <% } %>() => {
19 │     const fixture = TestBed.createComponent(App);
20 ▶     <%= zoneless ? 'await fixture.whenStable();' : 'fixture.detectChanges();' %>
21 │     const compiled = fixture.nativeElement as HTMLElement;
22 ▶     expect(compiled.querySelector('h1')?.textContent).toContain('Hello, <%= name %>');
23 │   });
24 │ });
```

📄 `angular-cli/packages/schematics/angular/application/files/module-files/src/app/app__suffix__.spec.ts.template` L1–30 （▶ の行: 1–2, 7, 9, 11–12, 24, 26）

```
 1 ▶ import { TestBed } from '@angular/core/testing';<% if (routing) { %>
 2 ▶ import { RouterModule } from '@angular/router';<% } %>
 3 │ import { App } from './app<%= suffix %>';
 4 │ 
 5 │ describe('App', () => {
 6 │   beforeEach(async () => {
 7 ▶     await TestBed.configureTestingModule({<% if (routing) { %>
 8 │       imports: [
 9 ▶         RouterModule.forRoot([])
10 │       ],<% } %>
11 ▶       declarations: [
12 ▶         App
13 │       ],
14 │     })
15 │       .compileComponents();
16 │   });
17 │ 
18 │   it('should create the app', () => {
19 │     const fixture = TestBed.createComponent(App);
20 │     const app = fixture.componentInstance;
21 │     expect(app).toBeTruthy();
22 │   });
23 │ 
24 ▶   it('should render title', <% if (zoneless) { %>async <% } %>() => {
25 │     const fixture = TestBed.createComponent(App);
26 ▶     <%= zoneless ? 'await fixture.whenStable();' : 'fixture.detectChanges();' %>
27 │     const compiled = fixture.nativeElement as HTMLElement;
28 │     expect(compiled.querySelector('h1')?.textContent).toContain('Hello, <%= name %>');
29 │   });
30 │ });
```

📄 `angular-cli/packages/schematics/angular/application/files/common-files/src/app/app__suffix__.html.template` L330–344 （▶ の行: 343–344）

```
330 │       </div>
331 │     </div>
332 │   </div>
333 │ </main>
334 │ 
335 │ <!-- * * * * * * * * * * * * * * * * * * * * * * * * * * * * * * * * -->
336 │ <!-- * * * * * * * * * * * The content above * * * * * * * * * * * * -->
337 │ <!-- * * * * * * * * * * is only a placeholder * * * * * * * * * * * -->
338 │ <!-- * * * * * * * * * * and can be replaced.  * * * * * * * * * * * -->
339 │ <!-- * * * * * * * * * * * * * * * * * * * * * * * * * * * * * * * * -->
340 │ <!-- * * * * * * * * * * End of Placeholder  * * * * * * * * * * * * -->
341 │ <!-- * * * * * * * * * * * * * * * * * * * * * * * * * * * * * * * * -->
342 │ 
343 ▶ <% if (routing) { %>
344 ▶ <router-outlet /><% } %>
```

spec は standalone なら 7 行目で `imports: [App]`、NgModule なら 11〜13 行目で `declarations` と、routing なら 7〜10 行目で `RouterModule.forRoot([])` です。どちらも 18（24）行目で zoneless なら `async`、20（26）行目で `await fixture.whenStable()`、そうでなければ `fixture.detectChanges()` を出します（2 つの違いは[fixture.detectChanges の章](../testing/09-testing-detect-changes.md)）。344 行ある `app.html` のうち条件は最後の 343〜344 行目、routing のときの `<router-outlet />` だけです。

## 5. デモ：同じ option の組で作られた中身

> **🧪 DEMO — 雛形から作られたファイル（記録）**
>
> 手元の記録のスクリプトが、空のワークスペースに `@schematics/angular` 22.2.7（と 44129f66a3 の写し）の `application` を `name: 'shop'` で走らせ、`projects/shop/` の下にできた雛形由来のファイルを書き出した記録です。`app.html` は 344 行あるので、先頭の 2 行と最後の 3 行だけを残しています。
>
> 22.2.7 ／ options `{"name":"shop","standalone":true,"routing":true,"zoneless":true}`
>
> 作られたファイル（12 個）: public/favicon.ico src/app/app.config.ts src/app/app.css src/app/app.html src/app/app.routes.ts src/app/app.spec.ts src/app/app.ts src/index.html src/main.ts src/styles.css tsconfig.app.json tsconfig.spec.json
>
> ▶ [このデモはサイトで動かせます](https://angular-deep-dive-cyan.vercel.app/chapter/sgen-application-files)

「standalone・--view-encapsulation=ShadowDom」と「（44129f66a3）」を続けて押すと、`app.ts` の `encapsulation` の有無が 3 節のとおり変わります。NgModule の 2 つの回は `main.ts` を比べてください。

## テストと直し方

雛形の約束は `application/index_spec.ts`（it 69 個）の後半が固めています。

| 約束 | it（行） |
| --- | --- |
| standalone のファイル一式、module のファイルを作らない | 635・658 行目 |
| zone.js のとき `eventCoalescing`、routing の既定、`main.ts` | 666・682・699 行目 |
| NgModule：`provideZoneChangeDetection`・routing・`BrowserModule`・`declarations` | `describe('standalone=false')` 707 行目、708〜766 行目 |
| `defaultEncapsulation` を `main.ts` に（44129f66a3） | 723 行目 |
| zoneless なら `fixture.whenStable()` | 847・861 行目 |
| minimal のファイル | 559・583・609 行目 |
| 2016 の名前（templateUrl・spec の import・module・routing の module） | `describe("fileNameStyleGuide: '2016'")` 892 行目、893〜958 行目 |

📄 `走らせたコマンドと結果（../angular-cli、44129f66a3）`

```
cd ~/angular-research/angular-cli   # 44129f66a3
pnpm bazel test //packages/schematics/angular:test --nocache_test_results --test_output=errors \
  '--test_arg=--filter=^Application Schematic'
# test.log: Ran 69 of 863 specs / 69 specs, 0 failures
//packages/schematics/angular:test                                       PASSED
```

雛形を直すときは `application/files/` の `.template` と、`index_spec.ts` の対応する describe の it（読む文字列を `tree.readContent` で確かめる形）を対で変えます。3 節の直しも、2 つの雛形と `index.ts` の 205〜223 行目、723 行目の it の書き換えが 1 つのコミットに入っています。2 節の空白だけの行のような見た目の差は、spec が `toContain` で部分の文字列を見ているので、どの it にも当たりません。

## 聞かれそうな質問

**Q. NgModule のアプリの `app-routing-module.ts` は、どの雛形から来るのですか？**

`application/files` ではなく、第 2 回の 82〜91 行目の `schematic('module', { routing, routingScope: 'Root', flat: true })` が module の schematic の雛形から作ります（[第 6 回](06-sgen-module.md)）。`app-module.ts` は module の schematic も作りますが、1 節の 120 行目の `Overwrite` で `module-files` のものに置き換わります。

**Q. `--minimal` で spec が作られないのは、どの行ですか？**

1 節の後半の 411 行目で `componentOptions.skipTests` を必ず真にし、1 節の 104〜106 行目が spec の雛形を落とします。`tsconfig.spec.json` は 124〜126 行目の別の filter で落ちます。

**Q. 44129f66a3 で `ng new --view-encapsulation=None` を打つと、何が None になりますか？**

standalone のアプリでは何もなりません（3 節）。NgModule のアプリは `main.ts` に `defaultEncapsulation` が出ますが、AOT のビルドでは使われません。22.2.7 と main では `app.ts` の `encapsulation` と `component` の既定に入ります。

**Q. `tsconfig.spec.json` の `include` が standalone と NgModule で違うのはなぜですか？**

雛形の 12 行目が `standalone` で分けているからです。NgModule のときは `src/**/*.ts` 全部で、5b0afb324d の前の形のままです。

## 読み終えて

- 雛形は standalone か NgModule で 1 つのフォルダを選び、共通のフォルダを重ね、component の出力を `Overwrite` で上書きする。
- インライン・テスト・スタイルの値は `getComponentOptions` の結果が効き、`--minimal` は spec を必ず落とす。
- routing は `app.routes.ts` と `RouterOutlet` と `<router-outlet />` の 3 か所、zoneless は provider と spec の `whenStable` の 2 か所に出る。
- 44129f66a3 の `viewEncapsulation` は standalone で無視され、NgModule では JIT だけの option になっていた（22.2.7 で直った）。

---

← 前: [アプリを作る schematic：application/index.ts](02-sgen-application.md)  
次: [ライブラリを作る schematic：library](04-sgen-library.md) →
