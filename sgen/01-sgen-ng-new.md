[目次](../README.md) › [ng new と ng generate の schematic を読む：@schematics/angular の作る側](README.md) › 第 1 回 / 全 12 回

# ng new の schematic：ng-new と workspace

> packages/schematics/angular/ng-new/\*・workspace/\*：ng new の option が workspace・application・ai-config の 3 つの schematic にどう分かれて渡り、empty() の上で重ねて move で動かすか、空のワークスペースの雛形（angular.json・package.json・.vscode）、パッケージマネージャの版を聞く execSync、git の初期化と npm install の task。

angular/angular-cli · 読了 約 12 分 · 中核 · [サイトで読む（デモが動きます）](https://angular-deep-dive-cyan.vercel.app/chapter/sgen-ng-new)

---

この章で分かること：`ng new my-app` に渡した option が、`ng-new` の schematic の中で `workspace`・`application`・`ai-config` の 3 つの schematic にどう配られるか、空のワークスペースの雛形（`angular.json`・`package.json`・`.vscode`）が何を条件に変わるか、最後に予約される `npm install` と `git init` の 2 つの task です。本物の `@schematics/angular` を option を変えて 24 通り走らせた記録で、作られたファイルと task を確かめます。

読む対象は angular-cli（44129f66a3）の `packages/schematics/angular/` の `ng-new/index.ts`・`ng-new/schema.json`・`workspace/index.ts`・`workspace/schema.json`・`workspace/files/` です。`ng new` のコマンドが schematic を呼ぶまでは[ng generate・new の章](../ngx/07-ngx-generate-run.md)、`schematic()`・`mergeWith`・`move` の仕組みは[Rule の組み立ての章](../cli/14-schematics-rules.md)、予約した task をあとで誰が走らせるかは[ワークフローの章](../dvk/08-dvk-workflow.md)の 8 節です。

1. **1. ng new の schematic**（この章）
2. [2. アプリを作る schematic](02-sgen-application.md)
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
> 引用は 44129f66a3 のソース、記録は npm の公開物 `@schematics/angular` 22.2.7 です。持ち場の 2 つの差分を比べると、22.2.7 は 44129f66a3 より後に `workspace/index.ts` に pnpm 用の 1 つの filter と雛形 `pnpm-workspace.yaml.template` を足していて（3 節）、`ng-new/schema.json` の説明文 2 か所が直っています（2 節）。ほかの `ng-new`・`workspace` のファイルは同じです。

## 1. 全体の流れ：空の Tree に 3 つの schematic を重ねて動かす

1. **option を分ける**

   `ng new` の option を、`workspace` 用の 6 個と `application` 用の 18 個に詰め替える（2 節）。
2. **空の Tree の上で組み立てる**

   `empty()` から始め、`workspace` → Karma の既定の書き込み → `application` → `ai-config` の順に重ね、最後に `move` で全部を `my-app/` の下へ動かす（2 節）。
3. **ワークスペースの雛形**

   `workspace` の schematic が `angular.json`・`package.json`・`tsconfig.json` などを作る。パッケージマネージャの版はここで `execSync` で聞く（3 節）。
4. **書かなかった option**

   `ng-new/schema.json` に既定値の無い option（`routing`・`style`・`ssr`・`zoneless`）は `undefined` のまま `application` に渡り、そちらの `schema.json` の既定値と質問が使われる（4 節）。
5. **task を予約する**

   Tree を作り終えたあと、`NodePackageInstallTask` と、それを待つ `RepositoryInitializerTask` を積む（5 節）。

![ng-new の Rule：empty() の上で 3 つの schematic を重ね、move で my-app/ の下に動かしてから、本物の Tree に合流する](../assets/sgen-ng-new-1.svg)

*ng-new の Rule：empty() の上で 3 つの schematic を重ね、move で my-app/ の下に動かしてから、本物の Tree に合流する*

## 2. option を 2 つに分ける

📄 `angular-cli/packages/schematics/angular/ng-new/index.ts` L30–43 （▶ の行: 31, 33, 36–42）

```ts
30 │ export default function (options: NgNewOptions): Rule {
31 ▶   if (!options.directory) {
32 │     // If scoped project (i.e. "@foo/bar"), convert directory to "foo/bar".
33 ▶     options.directory = options.name.startsWith('@') ? options.name.slice(1) : options.name;
34 │   }
35 │ 
36 ▶   const workspaceOptions: WorkspaceOptions = {
37 ▶     name: options.name,
38 ▶     version: options.version,
39 ▶     newProjectRoot: options.newProjectRoot,
40 ▶     minimal: options.minimal,
41 ▶     strict: options.strict,
42 ▶     packageManager: options.packageManager,
43 │   };
```

31〜34 行目、`--directory` を書かなければ名前がそのままフォルダ名になります。33 行目、`@acme/shop` のようにスコープ付きなら先頭の `@` だけを落として `acme/shop` です（記録の「名前が @acme/shop」でファイルが `/acme/shop/` の下にできます）。36〜43 行目が `workspace` に渡す 6 個で、`name`・`version`（CLI の版）・`newProjectRoot`・`minimal`・`strict`・`packageManager` だけです。

📄 `angular-cli/packages/schematics/angular/ng-new/schema.json` L9–21 （▶ の行: 11, 16–18, 20）

```json
 9 │     "directory": {
10 │       "type": "string",
11 ▶       "description": "The directory where the new workspace and project should be created. If not specified, the workspace will be created in the current directory."
12 │     },
13 │     "name": {
14 │       "description": "The name for the new workspace and the initial project. This name will be used for the root directory and various identifiers throughout the project.",
15 │       "type": "string",
16 ▶       "$default": {
17 ▶         "$source": "argv",
18 ▶         "index": 0
19 │       },
20 ▶       "x-prompt": "What name would you like to use for the new workspace and initial project?"
21 │     },
```
*44129f66a3 の説明文。22.2.7 と main では 11 行目が「名前のサブフォルダに作る」に直っている*

11 行目の説明は「書かなければ今のフォルダに作る」ですが、31〜34 行目の実装は名前のフォルダに作ります。この食い違いは 44129f66a3 のあと main の 0608ebf899（2026-10-16、22.2.x には e89807e0da）で説明文の側が直され、記録に使った 22.2.7 の `schema.json` は「a subfolder within the current directory, using the workspace's name」です。16〜19 行目の `$default` で、`ng new my-app` の 1 番目の位置引数が `name` に入り、無ければ 20 行目の質問が出ます。

📄 `angular-cli/packages/schematics/angular/ng-new/index.ts` L44–65 （▶ の行: 45, 55, 57, 60–62）

```ts
44 │   const applicationOptions: ApplicationOptions = {
45 ▶     projectRoot: '',
46 │     name: options.name,
47 │     inlineStyle: options.inlineStyle,
48 │     inlineTemplate: options.inlineTemplate,
49 │     prefix: options.prefix,
50 │     viewEncapsulation: options.viewEncapsulation,
51 │     routing: options.routing,
52 │     style: options.style,
53 │     skipTests: options.skipTests,
54 │     testRunner: options.testRunner,
55 ▶     skipPackageJson: false,
56 │     // always 'skipInstall' here, so that we do it after the move
57 ▶     skipInstall: true,
58 │     strict: options.strict,
59 │     minimal: options.minimal,
60 ▶     standalone: options.standalone,
61 ▶     ssr: options.ssr,
62 ▶     zoneless: options.zoneless,
63 │     fileNameStyleGuide: options.fileNameStyleGuide,
64 │   };
65 │ 
```

`application` には 18 個を渡します。45 行目の `projectRoot: ''` で、最初のアプリはワークスペースの根に置かれます（`projects/my-app/` ではなく `src/` がいきなりできるのはこの 1 行）。55 行目、`package.json` への依存の追加はさせ、57 行目、インストールは**必ず**飛ばさせます。56 行目のコメントのとおり、インストールは `move` のあと、5 節の task で 1 回だけ行うからです。60〜62 行目の `standalone`・`ssr`・`zoneless` は、値が無ければ `undefined` のまま渡ります（4 節）。

### empty() の上に重ねて、move で動かす

📄 `angular-cli/packages/schematics/angular/ng-new/index.ts` L66–87 （▶ の行: 67–69, 71–72, 75–76, 78, 81–83, 85）

```ts
66 │   return chain([
67 ▶     mergeWith(
68 ▶       apply(empty(), [
69 ▶         schematic('workspace', workspaceOptions),
70 │         (tree: Tree) => {
71 ▶           if (options.testRunner === TestRunner.Karma) {
72 ▶             const file = new JSONFile(tree, 'angular.json');
73 │             // eslint-disable-next-line @typescript-eslint/no-explicit-any
74 │             const schematics = file.get(['schematics']) ?? ({} as any);
75 ▶             (schematics['@schematics/angular:application'] ??= {}).testRunner = TestRunner.Karma;
76 ▶             (schematics['@schematics/angular:library'] ??= {}).testRunner = TestRunner.Karma;
77 │ 
78 ▶             file.modify(['schematics'], schematics);
79 │           }
80 │         },
81 ▶         options.createApplication ? schematic('application', applicationOptions) : noop,
82 ▶         schematic('ai-config', {
83 ▶           tool: options.aiConfig?.length ? options.aiConfig : undefined,
84 │         }),
85 ▶         move(options.directory),
86 │       ]),
87 │     ),
```

1. **68 行目 `apply(empty(), [...])`**

   空の Tree を作り、86 行目までの Rule を順にかけます。最後に 67 行目の `mergeWith` で、`ng new` を打ったフォルダの Tree に合流します。
2. **69 行目 workspace**

   空の Tree に `angular.json` などが根に置かれます（3 節）。
3. **70〜80 行目 Karma の既定**

   `--test-runner=karma` のときだけ、69 行目で作ったばかりの `angular.json` を `JSONFile`（[sca-change](../sca/01-sca-change.md)）で開き、75〜76 行目で `application` と `library` の schematic の既定に `testRunner: "karma"` を書きます。あとで `ng g application` や `ng g library` を打っても Karma で作られるようにするためです。
4. **81 行目 application**

   `--create-application=false` なら `noop`。記録ではファイルが 22 個から 10 個に減り、`angular.json` の `projects` は空のままです。
5. **82〜84 行目 ai-config**

   `aiConfig` が空か無ければ `tool: undefined` を渡します。そのときの既定と質問は ai-config の側にあり、[第 11 回](11-sgen-workers-ai.md)で読みます。記録の既定の回では何も作られず、`--ai-config=claude-code` の回で `CLAUDE.md` と `.mcp.json` が増えます。
6. **85 行目 move**

   ここまでの全部のパスの前に `options.directory` を付けます。schematic たちは自分が根にいると思って書き、置き場所はここで 1 回だけ決まります。

## 3. workspace の schematic：雛形とパッケージマネージャの版

📄 `angular-cli/packages/schematics/angular/workspace/index.ts` L23–46 （▶ の行: 25, 28, 31, 37–38, 41, 43–44）

```ts
23 │ export default function (options: WorkspaceOptions): Rule {
24 │   return () => {
25 ▶     const packageManager = options.packageManager;
26 │     let packageManagerWithVersion: string | undefined;
27 │ 
28 ▶     if (packageManager) {
29 │       let packageManagerVersion: string | undefined;
30 │       try {
31 ▶         packageManagerVersion = execSync(`${packageManager} --version`, {
32 │           encoding: 'utf8',
33 │           stdio: 'pipe',
34 │           env: {
35 │             ...process.env,
36 │             //  NPM updater notifier will prevents the child process from closing until it timeout after 3 minutes.
37 ▶             NO_UPDATE_NOTIFIER: '1',
38 ▶             NPM_CONFIG_UPDATE_NOTIFIER: 'false',
39 │           },
40 │         }).trim();
41 ▶       } catch {}
42 │ 
43 ▶       if (packageManagerVersion) {
44 ▶         packageManagerWithVersion = `${packageManager}@${packageManagerVersion}`;
45 │       }
46 │     }
```

28 行目、`packageManager` があるときだけ、31 行目で `npm --version` のようなコマンドを**本当に**子プロセスで走らせます。schematic の中でディスクやプロセスに触る数少ない箇所です。37〜38 行目は npm の更新通知で子プロセスが 3 分止まるのを防ぐ環境変数、41 行目の空の `catch` で、コマンドが無くても止まりません。記録では `npm` と `pnpm` の回で `package.json` に `"packageManager": "npm@11.19.1"` などが入り、手元に yarn の無い `--package-manager=yarn` の回では入りませんでした（`angular.json` の `cli.packageManager` は入る）。

📄 `angular-cli/packages/schematics/angular/workspace/schema.json` L35–50 （▶ の行: 40, 44–45）

```json
35 │     "strict": {
36 │       "description": "Enable stricter type checking and bundle budget settings for projects created within the workspace. This helps improve maintainability and catch bugs early on. For more information, see https://angular.dev/tools/cli/template-typecheck#strict-mode",
37 │       "type": "boolean",
38 │       "default": true
39 │     },
40 ▶     "packageManager": {
41 │       "description": "The package manager to use for installing dependencies.",
42 │       "type": "string",
43 │       "enum": ["npm", "yarn", "pnpm", "bun"],
44 ▶       "$default": {
45 ▶         "$source": "packageManager"
46 │       }
47 │     }
48 │   },
49 │   "required": ["name", "version"]
50 │ }
```

44〜45 行目、`workspace` の `packageManager` には `$default` の `packageManager` があります。`ng new` のコマンドは run の中でこの名前の provider を登録するので（[ngx-generate-run](../ngx/07-ngx-generate-run.md)）、本物の `ng new` では `--package-manager` を書かなくても値が入ります。記録に使った `SchematicTestRunner` はこの provider を持たないので、書かなかった回の `angular.json` には `cli` が出ません。

📄 `angular-cli/packages/schematics/angular/workspace/index.ts` L48–61 （▶ の行: 49–50, 53–56）

```ts
48 │     return mergeWith(
49 ▶       apply(url('./files'), [
50 ▶         options.minimal ? filter((path) => !path.endsWith('editorconfig.template')) : noop(),
51 │         applyTemplates({
52 │           utils: strings,
53 ▶           ...options,
54 ▶           'dot': '.',
55 ▶           latestVersions,
56 ▶           packageManagerWithVersion,
57 │         }),
58 │       ]),
59 │     );
60 │   };
61 │ }
```

📄 `angular-cli/packages/schematics/angular/workspace/files/angular.json.template` L1–10 （▶ の行: 3, 5, 7, 9）

```
 1 │ {
 2 │   "$schema": "./node_modules/@angular/cli/lib/config/schema.json",
 3 ▶   "version": 1,<% if (packageManager) { %>
 4 │   "cli": {
 5 ▶     "packageManager": "<%= packageManager %>"
 6 │   },<% } %>
 7 ▶   "newProjectRoot": "<%= newProjectRoot %>",
 8 │   "projects": {
 9 ▶   }
10 │ }
```

📄 `angular-cli/packages/schematics/angular/workspace/files/package.json.template` L1–29 （▶ の行: 2, 8–9, 12, 14, 24）

```
 1 │ {
 2 ▶   "name": "<%= utils.dasherize(name) %>",
 3 │   "version": "0.0.0",
 4 │   "scripts": {
 5 │     "ng": "ng",
 6 │     "start": "ng serve",
 7 │     "build": "ng build",
 8 ▶     "watch": "ng build --watch --configuration development"<% if (!minimal) { %>,
 9 ▶     "test": "ng test"<% } %>
10 │   },
11 │   "private": true,
12 ▶   <% if (packageManagerWithVersion) { %>"packageManager": "<%= packageManagerWithVersion %>",<% } %>
13 │   "dependencies": {
14 ▶     "@angular/common": "<%= latestVersions.Angular %>",
15 │     "@angular/compiler": "<%= latestVersions.Angular %>",
16 │     "@angular/core": "<%= latestVersions.Angular %>",
17 │     "@angular/forms": "<%= latestVersions.Angular %>",
18 │     "@angular/platform-browser": "<%= latestVersions.Angular %>",
19 │     "@angular/router": "<%= latestVersions.Angular %>",
20 │     "rxjs": "<%= latestVersions['rxjs'] %>",
21 │     "tslib": "<%= latestVersions['tslib'] %>"
22 │   },
23 │   "devDependencies": {
24 ▶     "@angular/cli": "<%= '^' + version %>",
25 │     "@angular/compiler-cli": "<%= latestVersions.Angular %>",
26 │     "prettier": "<%= latestVersions['prettier'] %>",
27 │     "typescript": "<%= latestVersions['typescript'] %>"
28 │   }
29 │ }
```

50 行目、`--minimal` では `.editorconfig` だけを落とします。53 行目で option を全部テンプレートに渡し、54 行目の `dot` がファイル名の `__dot__` を `.` にします（`__dot__gitignore` → `.gitignore`）。`angular.json` の雛形は 9 行目の `projects` が空で、3〜6 行目で `cli.packageManager` を足すだけです。アプリの中身は 2 節の `application` が `updateWorkspace` で書き足します。`package.json` は 8〜9 行目、`--minimal` のとき `test` の script を出さず、12 行目に 31 行目の版、14 行目からは `latestVersions`（[sca-dependency](../sca/03-sca-dependency.md)）の版です。24 行目の CLI だけは `version`（`ng new` を打った CLI の版）に `^` を付けます。`tsconfig.json` の雛形と `strict` の条件は[コンパイラの option の章](../loc/08-loc-compiler-options.md)で引用しています。

> [!NOTE]
> **さらに深く**
>
> 22.2.7 の `workspace/index.ts` は 50 行目のあとに、`packageManager` が pnpm でなければ `pnpm-workspace.yaml.template` を落とす filter を持っています（main の 12a7d2a5f3、2026-11-04、「pnpm 11 から `strictDepBuilds` が既定になり、`allowBuilds` に無い build script があると `ERR_PNPM_IGNORED_BUILDS` で失敗する」）。記録の `--package-manager=pnpm` の回は 22.2.7 で `pnpm-workspace.yaml` ができ、44129f66a3 の写しの回ではできません。

雛形の 12 行目は、`packageManagerWithVersion` が無いとき空白 2 つだけの行を残します。アプリを作る回では `application` が依存を足すときに `package.json` を JSON として書き直すので消えますが、記録の `--create-application=false` の回では、その行（差の `+ `）がそのまま残っています。

### .vscode の雛形と Vitest

📄 `angular-cli/packages/schematics/angular/workspace/files/__dot__vscode/launch.json.template` L1–20 （▶ の行: 11, 13, 16–18）

```
 1 │ {
 2 │   // For more information, visit: https://go.microsoft.com/fwlink/?linkid=830387
 3 │   "version": "0.2.0",
 4 │   "configurations": [
 5 │     {
 6 │       "name": "ng serve",
 7 │       "type": "chrome",
 8 │       "request": "launch",
 9 │       "preLaunchTask": "npm: start",
10 │       "url": "http://localhost:4200/"
11 ▶     }<% if (!minimal) { %>,
12 │     {
13 ▶       "name": "ng test",
14 │       "type": "chrome",
15 │       "request": "launch",
16 ▶       "preLaunchTask": "npm: test",
17 ▶       "url": "http://localhost:9876/debug.html"
18 ▶     }<% } %>
19 │   ]
20 │ }
```

`.vscode/launch.json` の雛形の条件は 11 行目の `!minimal` だけで、`testRunner` を見ません。記録の既定の回（Vitest）でも `ng test` の構成が作られ、17 行目の URL は `http://localhost:9876/debug.html` です。9876 は Karma の既定のポートで、`debug.html` は Karma のデバッグのページです。angular-cli の `packages` の中で `debug.html` という名前が出てくるのは、この雛形と、webpack の karma の plugin（`build_angular/src/tools/webpack/plugins/karma/karma.ts` の 73 行目の `karma-debug.html`）だけで、Vitest の runner の側にはありません。この行は 2021 年の d5d9f042f2 で入り、2023 年の f50dc01a53 で `type` が変わったあと、Vitest が既定になった 2ffc527b1b（2025-10-20）でも origin/main（2026-11-27）でもそのままです。gh で `launch.json vitest`・`9876 debug.html` を検索した範囲では、これを扱う issue は見つかりませんでした（[第 12 回](12-sgen-tests-issues.md)の表に載せます）。

## 4. 書かなかった option はどこで決まるか

📄 `angular-cli/packages/schematics/angular/ng-new/schema.json` L86–104 （▶ の行: 86–87, 99, 102）

```json
 86 ▶     "routing": {
 87 ▶       "type": "boolean",
 88 │       "description": "Enable routing in the initial application project. This sets up the necessary files and modules for managing navigation between different views in your application.",
 89 │       "x-user-analytics": "ep.ng_routing"
 90 │     },
 91 │     "prefix": {
 92 │       "type": "string",
 93 │       "format": "html-selector",
 94 │       "description": "The prefix to apply to generated selectors for the initial project. For example, if the prefix is `my-app` and you generate a component named `my-component`, the selector will be `my-app-my-component`.",
 95 │       "minLength": 1,
 96 │       "default": "app",
 97 │       "alias": "p"
 98 │     },
 99 ▶     "style": {
100 │       "description": "The type of stylesheet files to be created for components in the initial project.",
101 │       "type": "string",
102 ▶       "enum": ["css", "scss", "sass", "less", "tailwind"],
103 │       "x-user-analytics": "ep.ng_style"
104 │     },
```

📄 `angular-cli/packages/schematics/angular/ng-new/schema.json` L111–136 （▶ の行: 115, 120, 125, 130, 135）

```json
111 │     "testRunner": {
112 │       "description": "The unit testing runner to use.",
113 │       "type": "string",
114 │       "enum": ["vitest", "karma"],
115 ▶       "default": "vitest"
116 │     },
117 │     "createApplication": {
118 │       "description": "Create a new initial application project in the new workspace. When false, creates an empty workspace with no initial application. You can then use the `ng generate application` command to create applications in the `projects` directory.",
119 │       "type": "boolean",
120 ▶       "default": true
121 │     },
122 │     "minimal": {
123 │       "description": "Generate a minimal Angular workspace without any testing frameworks. This is intended for learning purposes and simple experimentation, not for production applications.",
124 │       "type": "boolean",
125 ▶       "default": false
126 │     },
127 │     "strict": {
128 │       "description": "Enable stricter type checking and stricter bundle budgets settings. This setting helps improve maintainability and catch bugs ahead of time. For more information, see https://angular.dev/tools/cli/template-typecheck#strict-mode",
129 │       "type": "boolean",
130 ▶       "default": true
131 │     },
132 │     "packageManager": {
133 │       "description": "The package manager used to install dependencies.",
134 │       "type": "string",
135 ▶       "enum": ["npm", "yarn", "pnpm", "bun"]
136 │     },
```

📄 `angular-cli/packages/schematics/angular/ng-new/schema.json` L143–169 （▶ の行: 143, 145, 148, 150, 152, 158）

```json
143 ▶     "ssr": {
144 │       "description": "Configure the initial application for Server-Side Rendering (SSR) and Static Site Generation (SSG/Prerendering).",
145 ▶       "type": "boolean",
146 │       "x-user-analytics": "ep.ng_ssr"
147 │     },
148 ▶     "zoneless": {
149 │       "description": "Create an initial application that does not utilize `zone.js`.",
150 ▶       "type": "boolean"
151 │     },
152 ▶     "aiConfig": {
153 │       "type": "array",
154 │       "uniqueItems": true,
155 │       "description": "Specifies which AI tools to generate configuration files for. These file are used to improve the outputs of AI tools by following the best practices.",
156 │       "items": {
157 │         "type": "string",
158 ▶         "enum": ["none", "claude-code", "cursor", "gemini-cli", "open-ai-codex", "vscode"]
159 │       }
160 │     },
161 │     "fileNameStyleGuide": {
162 │       "type": "string",
163 │       "enum": ["2016", "2025"],
164 │       "default": "2025",
165 │       "description": "The file naming convention to use for generated files. The '2025' style guide (default) uses a concise format (e.g., `app.ts` for the root component), while the '2016' style guide includes the type in the file name (e.g., `app.component.ts`). For more information, see the Angular Style Guide (https://angular.dev/style-guide)."
166 │     }
167 │   },
168 │   "required": ["name", "version"]
169 │ }
```

`testRunner`（115 行目、`vitest`）・`createApplication`・`minimal`・`strict` には既定値がありますが、135 行目の `packageManager`、143〜151 行目の `ssr`・`zoneless`、86〜90 行目の `routing`、99〜104 行目の `style` には `default` がありません。書かなければ 2 節の 51〜62 行目で `undefined` のまま `application` に渡り、`schematic('application', ...)` がそれを `application/schema.json` で検証するときに、そちらの既定値（`routing: true`・`style: "css"`・`ssr: false`・`zoneless: true`）が入ります。`ng new` で「Which stylesheet system would you like to use?」や SSR の質問が出るのも、`ng-new` の `schema.json` ではなく `application/schema.json` の `x-prompt` です（[第 2 回](02-sgen-application.md)の 1 節）。158 行目の `aiConfig` は配列で、`none` を含む 6 つの値です。

## 5. 2 つの task を予約する

📄 `angular-cli/packages/schematics/angular/ng-new/index.ts` L88–109 （▶ の行: 90–91, 93–94, 98, 100, 103–104）

```ts
 88 │     (_host: Tree, context: SchematicContext) => {
 89 │       let packageTask;
 90 ▶       if (!options.skipInstall) {
 91 ▶         packageTask = context.addTask(
 92 │           new NodePackageInstallTask({
 93 ▶             workingDirectory: options.directory,
 94 ▶             packageManager: options.packageManager,
 95 │           }),
 96 │         );
 97 │       }
 98 ▶       if (!options.skipGit) {
 99 │         const commit =
100 ▶           typeof options.commit == 'object' ? options.commit : options.commit ? {} : false;
101 │ 
102 │         context.addTask(
103 ▶           new RepositoryInitializerTask(options.directory, commit),
104 ▶           packageTask ? [packageTask] : [],
105 │         );
106 │       }
107 │     },
108 │   ]);
109 │ }
```

📄 `angular-cli/packages/schematics/angular/ng-new/schema.json` L22–55 （▶ の行: 24, 29, 35–36, 38, 51, 54）

```json
22 │     "skipInstall": {
23 │       "description": "Skip the automatic installation of packages. You will need to manually install the dependencies later.",
24 ▶       "type": "boolean",
25 │       "default": false
26 │     },
27 │     "skipGit": {
28 │       "description": "Do not initialize a Git repository in the new workspace. By default, a Git repository is initialized to help you track changes to your project.",
29 ▶       "type": "boolean",
30 │       "default": false,
31 │       "alias": "g"
32 │     },
33 │     "commit": {
34 │       "description": "Configure the initial Git commit for the new repository.",
35 ▶       "oneOf": [
36 ▶         { "type": "boolean" },
37 │         {
38 ▶           "type": "object",
39 │           "properties": {
40 │             "name": {
41 │               "type": "string"
42 │             },
43 │             "email": {
44 │               "type": "string",
45 │               "format": "email"
46 │             },
47 │             "message": {
48 │               "type": "string"
49 │             }
50 │           },
51 ▶           "required": ["name", "email"]
52 │         }
53 │       ],
54 ▶       "default": true
55 │     },
```

1. **90〜97 行目 インストール**

   `--skip-install` でなければ、93 行目で作業フォルダを `options.directory`（`move` の行き先と同じ）にした `NodePackageInstallTask` を積みます。記録の task の options は `{command: "install", quiet: true, hideOutput: true, workingDirectory: "my-app", allowScripts: false}` で、94 行目の `packageManager` は書いた回だけ入ります。
2. **98〜106 行目 git**

   100 行目、`commit` が object（35〜53 行目の 2 つ目の形。`name` と `email` が必須）ならそのまま、`true`（54 行目の既定）なら `{}`、`false` なら `false`。記録では object の回だけ `authorName`・`authorEmail`・`message` が task に入りました。
3. **104 行目 順番**

   インストールの task があれば、git の task はそれを待ちます。`npm install` で lock ファイルができてから最初のコミットをするためです。`--skip-install` の回では git の task だけが積まれ、`--skip-git` の回ではインストールの task だけです。

task は Tree が書き出されたあと、ワークフローが積んだ順と依存の順に走らせます（[ワークフローの章](../dvk/08-dvk-workflow.md)）。記録はそこまで進めず、`runner.tasks` に積まれたものを読んでいます。

## 6. デモ：24 通りの ng new

> **🧪 DEMO — ng-new が作った Tree と task（記録）**
>
> 手元の記録のスクリプトが、npm の公開物 `@schematics/angular` 22.2.7 を `@angular-devkit/schematics/testing` の `SchematicTestRunner` で Node v24.22.1 の上で走らせ、`runSchematic('ng-new', { name: 'my-app', version: '22.2.7', ... })` の Tree と `runner.tasks` を書き出した記録です。task は積まれたものを読むだけで、npm も git も走らせていません。「44129f66a3 の写し」は、22.2.7 の写しのうち 44129f66a3 と違うファイルを 44129f66a3 のもの（`.ts` は `transpileModule` で変換）に戻した写しです。
>
> `ng new my-app`（22.2.7）— ファイル 22 個、置き場所 `/my-app/`。既定の回と比べて 増えた と 無くなった に印。
>
> ▶ [このデモはサイトで動かせます](https://angular-deep-dive-cyan.vercel.app/chapter/sgen-ng-new)

見どころは 3 つです。`--create-application=false` と `--new-project-root=libs` の回は `src/` が無く、`package.json` の `devDependencies` から `@angular/build`・`vitest`・`jsdom` も消えます（足すのは `application` の側だから）。`--test-runner=karma` の回は、2 節の 75〜76 行目の書き込みが `angular.json` の根の `schematics` に出ます。`--skip-install` と `--skip-git` の回は task が 1 つずつになります。

## テストと直し方

spec は `ng-new/index_spec.ts`（`describe('Ng New Schematic')` 12 行目、it 14 個）と `workspace/index_spec.ts`（`describe('Workspace Schematic')` 14 行目、it 10 個）です。この章の約束に当たる it は次のとおりです。

| 約束 | it（行） |
| --- | --- |
| `createApplication=false` で空のワークスペース | `ng-new/index_spec.ts` 81 行目 |
| `packageManager` が `angular.json` の `cli` に入る | 同 98 行目 |
| `aiConfig` で AI の設定ファイル | 同 107 行目 |
| `testRunner: karma` が `angular.json` の `schematics` に入る | 同 163・182 行目 |
| `minimal` では `.vscode` に test の構成を作らない | `workspace/index_spec.ts` 119・127 行目 |
| task（`skipInstall`・`skipGit`・`commit`） | 無し（`runner.tasks` を見る it は 2 つの spec に 1 つも無い） |

📄 `走らせたコマンドと結果（../angular-cli、44129f66a3）`

```
cd ~/angular-research/angular-cli   # 44129f66a3
pnpm bazel test //packages/schematics/angular:test --nocache_test_results --test_output=errors \
  '--test_arg=--filter=^(Ng New|Workspace) Schematic'
# test.log: Ran 24 of 863 specs / 24 specs, 0 failures
//packages/schematics/angular:test                                       PASSED
```

BUILD.bazel の 137 行目の `:test` は、パッケージの全部の `*_spec.ts`（117 行目の glob）を 1 つの jasmine にまとめた target なので、`--test_arg=--filter=` で describe の名前を絞ります。.vscode の食い違いを直すなら、`workspace/files/__dot__vscode/launch.json.template` の 11 行目の条件に `testRunner` を足すことになりますが、`workspace` の schematic は今 `testRunner` を受け取っていません（`workspace/schema.json` にも、2 節の 36〜43 行目にも無い）。そのため `ng-new/index.ts` の 36〜43 行目で渡し、`workspace/schema.json` に足し、`workspace/index_spec.ts` の 119 行目の隣に「vitest では ng test の構成を作らない」it を足す形になります。task の約束は `ng-new/index_spec.ts` に `schematicRunner.tasks` を見る it を足して固められます。

## 聞かれそうな質問

**Q. `ng new my-app` の最初のアプリは、なぜ `projects/my-app/` ではなく根にできるのですか？**

`ng-new/index.ts` の 45 行目で `application` に `projectRoot: ''` を渡しているからです。`ng g application` を後から打つと `projectRoot` は `undefined` で、`newProjectRoot`（既定 `projects`）の下になります（[第 2 回](02-sgen-application.md)）。

**Q. application の schematic は `skipInstall` を持つのに、なぜ ng new では使わないのですか？**

57 行目で常に `true` にし、インストールは 85 行目の `move` のあと、90〜97 行目で `workingDirectory: options.directory` の task として 1 回だけ積むからです。application の中で積むと、まだ移動していない根のフォルダが作業フォルダになります。

**Q. `--package-manager` を書くと何が変わりますか？**

3 か所です。`angular.json` の `cli.packageManager`（雛形の 3〜6 行目）、`workspace/index.ts` の 31 行目で版を聞けたときの `package.json` の `packageManager`（雛形の 12 行目）、インストールの task の `packageManager`（94 行目）。22.2.7 では pnpm のとき `pnpm-workspace.yaml` も作られます。

**Q. `--test-runner=karma` は今のアプリ以外にも効きますか？**

効きます。71〜79 行目が `angular.json` の根の `schematics` に `application` と `library` の既定として書くので、あとの `ng g application`・`ng g library` も Karma で作られます（記録の `--test-runner=karma` の回の差）。

**Q. `--skip-git` を付けずに git が無い PC で打つとどうなりますか？**

schematic は 102〜105 行目で task を積むだけです。git が無いときの扱いは task を走らせる側（`packages/angular_devkit/schematics/tasks/repo-init/executor.ts`）にあり、`git --version` が通らなければ何も出さずに戻ります。すでに git の作業木の中なら「Skipping initialization of git.」を出して戻り、`init` や `commit` の失敗は空の `catch` で飲み込みます。ng new が失敗で終わることはありません。

## 読み終えて

- `ng-new` は自分ではファイルを作らず、`empty()` の上で `workspace`・`application`・`ai-config` を重ね、85 行目の `move` で置き場所を 1 回だけ決める。
- option は workspace に 6 個、application に 18 個。最初のアプリは `projectRoot: ''` で根にでき、インストールは必ずあとの task に回す。
- `routing`・`style`・`ssr`・`zoneless` の既定値と質問は `ng-new` ではなく `application/schema.json` にある。
- workspace の schematic は、パッケージマネージャの版を聞くために本当に子プロセスを走らせる。
- `.vscode/launch.json` の `ng test` は Vitest が既定になった今も Karma の 9876 を指している。

---

← 前: [spec と issue を読む：webpack の builder と schematics の CLI を固めているもの](../bwp/12-bwp-tests-issues.md)  
次: [アプリを作る schematic：application/index.ts](02-sgen-application.md) →
