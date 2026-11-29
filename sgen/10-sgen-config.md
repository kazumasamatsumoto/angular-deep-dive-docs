[目次](../README.md) › [ng new と ng generate の schematic を読む：@schematics/angular の作る側](README.md) › 第 10 回 / 全 12 回

# 設定を足す schematic：config・environments・tailwind・vitest-browser

> config/index.ts・environments/index.ts・tailwind/index.ts・vitest-browser/index.ts：karma・browserslist・vitest の設定ファイル、fileReplacements の追加、tailwind の import と PostCSS の設定、Vitest のブラウザのプロバイダーの追加と 22.2.x の修正。

angular/angular-cli · 読了 約 12 分 · 中核 · [サイトで読む（デモが動きます）](https://angular-deep-dive-cyan.vercel.app/chapter/sgen-config)

---

この章で分かること: 設定のファイルを 1 つ足す 4 つの schematic の中身です。`config` は `type` で `.browserslistrc`・`karma.conf.js`・`vitest-base.config.mts` のどれかを作って test の target に印を付け、`environments` は build と server の設定（configurations）ごとに `environment.<名前>.ts` と `fileReplacements` を足し、`tailwind` は CSS に `@import 'tailwindcss'` を書いて PostCSS の設定を作り、`vitest-browser` は Vitest のブラウザのプロバイダーの依存と `tsconfig.spec.json` の `types` を足します。

読む対象は angular-cli（44129f66a3）の `packages/schematics/angular/` の `config/`（`index.ts` 199 行・`schema.json`・雛形 3 つ）・`environments/index.ts`（153 行）・`tailwind/index.ts`（142 行）・`vitest-browser/index.ts`（110 行）です。このうち environments・tailwind・vitest-browser は、44129f66a3 の後の 22.2.x で直された行があり、記録では両方の形を並べます。tailwind と vitest-browser は collection.json で `hidden`・`private` の内部の schematic で、`ng add tailwindcss` や `ng add @vitest/browser-playwright` のときに CLI の組み込みの表から呼ばれます（[ng add の章](../ngx/05-ngx-add.md)）。`ng new --style tailwind` からの呼ばれ方は[第 2 回](02-sgen-application.md)です。

1. [1. ng new の schematic](01-sgen-ng-new.md)
2. [2. アプリを作る schematic](02-sgen-application.md)
3. [3. アプリの雛形](03-sgen-application-files.md)
4. [4. ライブラリを作る schematic](04-sgen-library.md)
5. [5. ng generate の小さな schematic](05-sgen-small-generators.md)
6. [6. NgModule の schematic](06-sgen-module.md)
7. [7. サーバーの入口を足す schematic](07-sgen-server.md)
8. [8. SSR を足す schematic](08-sgen-ssr.md)
9. [9. app-shell の schematic](09-sgen-app-shell.md)
10. **10. 設定を足す schematic**（この章）
11. [11. web-worker・service-worker・ai-config](11-sgen-workers-ai.md)
12. [12. spec と issue](12-sgen-tests-issues.md)

> [!TIP]
> **新卒エンジニアへ**
>
> **browserslist** は「どのブラウザ向けに CSS と JavaScript を出すか」を書くファイルで、ビルドが読みます。**fileReplacements** は、ビルドのときにあるファイルを別のファイルに差し替える angular.json の option です（`environment.ts` を設定ごとに入れ替えるのに使う）。**PostCSS** は CSS を変換する道具で、Tailwind CSS v4 はその plugin（`@tailwindcss/postcss`）として動きます。

## 1. config：type で 3 つに分かれる、browserslist と vitest

📄 `angular-cli/packages/schematics/angular/config/schema.json` L1–28 （▶ の行: 16, 19–20, 22–23）

```json
 1 │ {
 2 │   "$schema": "http://json-schema.org/draft-07/schema",
 3 │   "$id": "SchematicsAngularConfig",
 4 │   "title": "Angular Config File Options Schema",
 5 │   "type": "object",
 6 │   "additionalProperties": false,
 7 │   "description": "Generates configuration files for your project. These files control various aspects of your project's build process, testing, and browser compatibility. This schematic helps you create or update essential configuration files with ease.",
 8 │   "properties": {
 9 │     "project": {
10 │       "type": "string",
11 │       "description": "The name of the project where the configuration file should be created or updated.",
12 │       "$default": {
13 │         "$source": "projectName"
14 │       }
15 │     },
16 ▶     "type": {
17 │       "type": "string",
18 │       "description": "Specifies the type of configuration file to generate.",
19 ▶       "enum": ["karma", "browserslist", "vitest"],
20 ▶       "x-prompt": "Which type of configuration file would you like to create?",
21 │       "$default": {
22 ▶         "$source": "argv",
23 ▶         "index": 0
24 │       }
25 │     }
26 │   },
27 │   "required": ["project", "type"]
28 │ }
```

📄 `angular-cli/packages/schematics/angular/config/index.ts` L28–43 （▶ の行: 30–36, 38）

```ts
28 │ const configSchematic: RuleFactory<ConfigOptions> = createProjectSchematic(
29 │   (options, { project }) => {
30 ▶     switch (options.type) {
31 ▶       case ConfigType.Karma:
32 ▶         return addKarmaConfig(options);
33 ▶       case ConfigType.Browserslist:
34 ▶         return addBrowserslistConfig(project.root);
35 ▶       case ConfigType.Vitest:
36 ▶         return addVitestConfig(options);
37 │       default:
38 ▶         throw new SchematicsException(`"${options.type}" is an unknown configuration file type.`);
39 │     }
40 │   },
41 │ );
42 │ 
43 │ export default configSchematic;
```

`type` は 19 行目の 3 つで、22〜23 行目の `$default` により `ng generate config karma` の 1 つ目の語が入ります。省くと 20 行目の質問が出ます。factory は 30 行目の `switch` だけで、3 つの関数に分かれます。schema の `enum` で検証されるので、38 行目の例外に届くのは直接 Rule を呼んだときだけです。

📄 `angular-cli/packages/schematics/angular/config/index.ts` L103–112 （▶ の行: 106–109）

```ts
103 │ async function addBrowserslistConfig(projectRoot: string): Promise<Rule> {
104 │   return mergeWith(
105 │     apply(url('./files'), [
106 ▶       filter((p) => p.endsWith('.browserslistrc.template')),
107 ▶       // The below is replaced by bazel `npm_package`.
108 ▶       applyTemplates({ baselineDate: 'BASELINE-DATE-PLACEHOLDER' }),
109 ▶       move(projectRoot),
110 │     ]),
111 │   );
112 │ }
```

📄 `angular-cli/packages/schematics/angular/config/files/.browserslistrc.template` L1–11 （▶ の行: 1, 11）

```
 1 ▶ # This file is used by the build system to adjust CSS and JS output to support the specified browsers below.
 2 │ # For additional information regarding the format and rule options, please see:
 3 │ # https://github.com/browserslist/browserslist#queries
 4 │ 
 5 │ # For Angular's browser support policy, please see:
 6 │ # https://angular.dev/reference/versions#browser-support
 7 │ 
 8 │ # You can see what browsers were selected by your queries by running:
 9 │ #   npx browserslist
10 │ 
11 ▶ baseline widely available on <%= baselineDate %>
```

browserslist は angular.json に触らず、雛形を 1 つプロジェクトの根に置くだけです。108 行目の `'BASELINE-DATE-PLACEHOLDER'` は、107 行目のコメントのとおりパッケージを作るとき（bazel の `npm_package` の stamp）に日付に置き換わります。npm の 22.2.7 の `config/index.js` では `'2026-05-07'` で、記録の `.browserslistrc` の 11 行目は `baseline widely available on 2026-05-07` でした。同じ版の `@angular/build` も、既定のブラウザ（`utils/supported-browsers.ts`）に同じ置き換えの日付の `baseline widely available on …` を使うので、このファイルを作っただけでは対象のブラウザは変わりません。

📄 `angular-cli/packages/schematics/angular/config/index.ts` L45–70 （▶ の行: 47, 50, 53, 55, 61, 63, 68–69）

```ts
45 │ function addVitestConfig(options: ConfigOptions): Rule {
46 │   return (tree, context) =>
47 ▶     updateWorkspace((workspace) => {
48 │       const project = workspace.projects.get(options.project);
49 │       if (!project) {
50 ▶         throw new SchematicsException(`Project name "${options.project}" doesn't not exist.`);
51 │       }
52 │ 
53 ▶       const testTarget = project.targets.get('test');
54 │       if (!testTarget) {
55 ▶         throw new SchematicsException(
56 │           `No "test" target found for project "${options.project}".` +
57 │             ' A "test" target is required to generate a Vitest configuration.',
58 │         );
59 │       }
60 │ 
61 ▶       if (testTarget.builder !== AngularBuilder.BuildUnitTest) {
62 │         throw new SchematicsException(
63 ▶           `Cannot add a Vitest configuration as builder for "test" target in project does not` +
64 │             ` use "${AngularBuilder.BuildUnitTest}".`,
65 │         );
66 │       }
67 │ 
68 ▶       testTarget.options ??= {};
69 ▶       testTarget.options.runnerConfig = true;
70 │ 
```

📄 `angular-cli/packages/schematics/angular/config/index.ts` L71–101 （▶ の行: 72–73, 79, 84, 86, 93, 95–97）

```ts
 71 │       // Check runner option.
 72 ▶       if (testTarget.options.runner === 'karma') {
 73 ▶         context.logger.warn(
 74 │           `The "test" target is configured to use the "karma" runner in the main options.` +
 75 │             ' The generated "vitest-base.config.mts" file may not be used.',
 76 │         );
 77 │       }
 78 │ 
 79 ▶       for (const [name, config] of Object.entries(testTarget.configurations ?? {})) {
 80 │         if (
 81 │           config &&
 82 │           typeof config === 'object' &&
 83 │           'runner' in config &&
 84 ▶           config.runner === 'karma'
 85 │         ) {
 86 ▶           context.logger.warn(
 87 │             `The "test" target's "${name}" configuration is configured to use the "karma" runner.` +
 88 │               ' The generated "vitest-base.config.mts" file may not be used for that configuration.',
 89 │           );
 90 │         }
 91 │       }
 92 │ 
 93 ▶       return mergeWith(
 94 │         apply(url('./files'), [
 95 ▶           filter((p) => p.endsWith('vitest-base.config.mts.template')),
 96 ▶           applyTemplates({}),
 97 ▶           move(project.root),
 98 │         ]),
 99 │       );
100 │     });
101 │ }
```

📄 `angular-cli/packages/schematics/angular/config/files/vitest-base.config.mts.template` L1–9 （▶ の行: 3, 5–7）

```
1 │ // Learn more about Vitest configuration options at https://vitest.dev/config/
2 │ 
3 ▶ import { defineConfig } from 'vitest/config';
4 │ 
5 ▶ export default defineConfig({
6 ▶   test: {
7 ▶     // ...
8 │   },
9 │ });
```

vitest は、test の target が `@angular/build:unit-test` でなければ 61〜66 行目で例外、そうなら 69 行目で `runnerConfig: true` を書きます。`runnerConfig: true` は「設定のファイルを探して読む」の意味で、探す名前に `vitest-base.config.mts` が入っています（[unit-test の章](../cli/12-cli-unit-test.md)）。72〜91 行目は、`runner: 'karma'` の場所（options か、設定のどれか）があれば警告するだけで、ファイルは作ります（記録の「runner: karma のアプリ」）。47 行目の形に注意してください。`updateWorkspace` の関数が 93 行目の `mergeWith` を返し、angular.json を書いた後にその Rule が走ります（[workspace の章](../sca/01-sca-change.md)）。

## 2. config：karma は builder によって書くキーが違う

📄 `angular-cli/packages/schematics/angular/config/index.ts` L114–147 （▶ の行: 119, 122, 124, 130–133, 136, 141–143, 146）

```ts
114 │ function addKarmaConfig(options: ConfigOptions): Rule {
115 │   return (_, context) =>
116 │     updateWorkspace((workspace) => {
117 │       const project = workspace.projects.get(options.project);
118 │       if (!project) {
119 ▶         throw new SchematicsException(`Project name "${options.project}" doesn't not exist.`);
120 │       }
121 │ 
122 ▶       const testTarget = project.targets.get('test');
123 │       if (!testTarget) {
124 ▶         throw new SchematicsException(
125 │           `No "test" target found for project "${options.project}".` +
126 │             ' A "test" target is required to generate a karma configuration.',
127 │         );
128 │       }
129 │ 
130 ▶       if (
131 ▶         testTarget.builder !== AngularBuilder.Karma &&
132 ▶         testTarget.builder !== AngularBuilder.BuildKarma &&
133 ▶         testTarget.builder !== AngularBuilder.BuildUnitTest
134 │       ) {
135 │         throw new SchematicsException(
136 ▶           `Cannot add a karma configuration as builder for "test" target in project does not` +
137 │             ` use "${AngularBuilder.Karma}", "${AngularBuilder.BuildKarma}", or ${AngularBuilder.BuildUnitTest}.`,
138 │         );
139 │       }
140 │ 
141 ▶       testTarget.options ??= {};
142 ▶       if (testTarget.builder !== AngularBuilder.BuildUnitTest) {
143 ▶         testTarget.options.karmaConfig = path.join(project.root, 'karma.conf.js');
144 │       } else {
145 │         // `unit-test` uses the `runnerConfig` option which has configuration discovery if enabled
146 ▶         testTarget.options.runnerConfig = true;
147 │ 
```

1. **130〜139 行目：3 つの builder だけ**

   webpack の `@angular-devkit/build-angular:karma`、`@angular/build:karma`、`@angular/build:unit-test` のどれかでなければ例外です。137 行目の文は、最後の 1 つだけ引用符が付いていません。
2. **142〜143 行目：karma の builder なら karmaConfig**

   `karmaConfig` にプロジェクトの根の `karma.conf.js` を書きます（記録の「build-angular:karma」）。
3. **144〜146 行目：unit-test なら runnerConfig**

   unit-test の builder には `karmaConfig` が無いので、vitest と同じ `runnerConfig: true` を書きます。

📄 `angular-cli/packages/schematics/angular/config/index.ts` L148–180 （▶ の行: 150–152, 154, 161, 163, 169, 174–175, 177）

```ts
148 │         let isKarmaRunnerConfigured = false;
149 │         // Check runner option
150 ▶         if (testTarget.options.runner) {
151 ▶           if (testTarget.options.runner === 'karma') {
152 ▶             isKarmaRunnerConfigured = true;
153 │           } else {
154 ▶             context.logger.warn(
155 │               `The "test" target is configured to use a runner other than "karma" in the main options.` +
156 │                 ' The generated "karma.conf.js" file may not be used.',
157 │             );
158 │           }
159 │         }
160 │ 
161 ▶         for (const [name, config] of Object.entries(testTarget.configurations ?? {})) {
162 │           if (config && typeof config === 'object' && 'runner' in config) {
163 ▶             if (config.runner !== 'karma') {
164 │               context.logger.warn(
165 │                 `The "test" target's "${name}" configuration is configured to use a runner other than "karma".` +
166 │                   ' The generated "karma.conf.js" file may not be used for that configuration.',
167 │               );
168 │             } else {
169 ▶               isKarmaRunnerConfigured = true;
170 │             }
171 │           }
172 │         }
173 │ 
174 ▶         if (!isKarmaRunnerConfigured) {
175 ▶           context.logger.warn(
176 │             `The "test" target is not explicitly configured to use the "karma" runner.` +
177 ▶               ' The generated "karma.conf.js" file may not be used as the default runner is "vitest".',
178 │           );
179 │         }
180 │       }
```

unit-test の builder の既定の runner は Vitest なので、`runner: 'karma'` がどこにも無ければ 174〜179 行目で「`karma.conf.js` は使われないかもしれない」と警告します。記録の「unit-test builder・runner なし」（今の ng new の既定）はこの警告が出て、`ng new --test-runner karma`（options に `runner: 'karma'`）では出ませんでした。

📄 `angular-cli/packages/schematics/angular/config/index.ts` L181–199 （▶ の行: 182–184, 189, 191–193, 195）

```ts
181 │       // If scoped project (i.e. "@foo/bar"), convert dir to "foo/bar".
182 ▶       let folderName = options.project.startsWith('@') ? options.project.slice(1) : options.project;
183 ▶       if (/[A-Z]/.test(folderName)) {
184 ▶         folderName = strings.dasherize(folderName);
185 │       }
186 │ 
187 │       return mergeWith(
188 │         apply(url('./files'), [
189 ▶           filter((p) => p.endsWith('karma.conf.js.template')),
190 │           applyTemplates({
191 ▶             relativePathToWorkspaceRoot: relativePathToWorkspaceRoot(project.root),
192 ▶             folderName,
193 ▶             needDevkitPlugin: testTarget.builder === AngularBuilder.Karma,
194 │           }),
195 ▶           move(project.root),
196 │         ]),
197 │       );
198 │     });
199 │ }
```

📄 `angular-cli/packages/schematics/angular/config/files/karma.conf.js.template` L1–38 （▶ の行: 7, 12–13, 27, 35）

```
 1 │ // Karma configuration file, see link for more information
 2 │ // https://karma-runner.github.io/1.0/config/configuration-file.html
 3 │ 
 4 │ module.exports = function (config) {
 5 │   config.set({
 6 │     basePath: '',
 7 ▶     frameworks: ['jasmine'<% if (needDevkitPlugin) { %>, '@angular-devkit/build-angular'<% } %>],
 8 │     plugins: [
 9 │       require('karma-jasmine'),
10 │       require('karma-chrome-launcher'),
11 │       require('karma-jasmine-html-reporter'),
12 ▶       require('karma-coverage'),<% if (needDevkitPlugin) { %>
13 ▶       require('@angular-devkit/build-angular/plugins/karma')<% } %>
14 │     ],
15 │     client: {
16 │       jasmine: {
17 │         // you can add configuration options for Jasmine here
18 │         // the possible options are listed at https://jasmine.github.io/api/edge/Configuration.html
19 │         // for example, you can disable the random execution with `random: false`
20 │         // or set a specific seed with `seed: 4321`
21 │       },
22 │     },
23 │     jasmineHtmlReporter: {
24 │       suppressAll: true // removes the duplicated traces
25 │     },
26 │     coverageReporter: {
27 ▶       dir: require('path').join(__dirname, '<%= relativePathToWorkspaceRoot %>/coverage/<%= folderName %>'),
28 │       subdir: '.',
29 │       reporters: [
30 │         { type: 'html' },
31 │         { type: 'text-summary' }
32 │       ]
33 │     },
34 │     reporters: ['progress', 'kjhtml'],
35 ▶     browsers: ['Chrome'],
36 │     restartOnFileChange: true
37 │   });
38 │ };
```

182〜185 行目は coverage のフォルダ名で、`@foo/bar` は `foo/bar`、大文字を含む名前は dasherize します。雛形の 27 行目で `coverage/<folderName>` になります（記録では `./coverage/demo`）。193 行目の `needDevkitPlugin` は webpack の karma のときだけ true で、雛形の 7 行目と 12〜13 行目で `@angular-devkit/build-angular` の framework と plugin を足します。`@angular/build` の karma と unit-test では足しません。

## 3. environments：設定ごとに environment.&lt;名前&gt;.ts と fileReplacements

📄 `angular-cli/packages/schematics/angular/environments/index.ts` L18–54 （▶ の行: 19, 22, 25–27, 29–31, 35, 37, 44, 48–51）

```ts
18 │ export default function (options: EnvironmentOptions): Rule {
19 ▶   return updateWorkspace((workspace) => {
20 │     const project = workspace.projects.get(options.project);
21 │     if (!project) {
22 ▶       throw new SchematicsException(`Project name "${options.project}" doesn't not exist.`);
23 │     }
24 │ 
25 ▶     const type = project.extensions['projectType'];
26 ▶     if (type !== 'application') {
27 ▶       return log(
28 │         'error',
29 ▶         'Only application project types are support by this schematic.' + type
30 ▶           ? ` Project "${options.project}" has a "projectType" of "${type}".`
31 ▶           : ` Project "${options.project}" has no "projectType" defined.`,
32 │       );
33 │     }
34 │ 
35 ▶     const buildTarget = project.targets.get('build');
36 │     if (!buildTarget) {
37 ▶       return log(
38 │         'error',
39 │         `No "build" target found for project "${options.project}".` +
40 │           ' A "build" target is required to generate environment files.',
41 │       );
42 │     }
43 │ 
44 ▶     const serverTarget = project.targets.get('server');
45 │ 
46 │     const sourceRoot = project.sourceRoot ?? path.join(project.root, 'src');
47 │ 
48 ▶     // The generator needs to be iterated prior to returning to ensure all workspace changes that occur
49 ▶     // within the generator are present for `updateWorkspace` when it writes the workspace file.
50 ▶     return chain([
51 ▶       ...generateConfigurationEnvironments(buildTarget, serverTarget, sourceRoot, options.project),
52 │     ]);
53 │   });
54 │ }
```

1. **26〜33 行目：アプリでなければ log だけ**

   例外ではなく、`error` の log を出す Rule を返して終わります（66〜68 行目の `log`）。終了コードは 0 のままです。
2. **29〜31 行目：演算子の優先順位**

   `'Only … schematic.' + type ? A : B` は `('Only … schematic.' + type) ? A : B` と読まれます。左の文字列は空にならないので、いつも `A` だけが出て、「Only application …」の文は出ず、`projectType` が無いプロジェクトでは `of "undefined"` になります。記録の「ライブラリ（44129f66a3 の形）」のログは ` Project "lib" has a "projectType" of "library".` だけでした。22.2.7 の 3a549925e2 が括弧で直しました（下の履歴）。
3. **48〜52 行目：generator を先に回す**

   `chain([...generateConfigurationEnvironments(…)])` の `...` で、ここで generator を最後まで回します。中で angular.json の `fileReplacements` を書き換えるので、`updateWorkspace` がファイルに書く前に回し終える必要がある、というのが 48〜49 行目のコメントです。

📄 `angular-cli/packages/schematics/angular/environments/index.ts` L56–68 （▶ の行: 58–59, 61）

```ts
56 │ function createIfMissing(path: string): Rule {
57 │   return (tree, context) => {
58 ▶     if (tree.exists(path)) {
59 ▶       context.logger.info(`Skipping creation of already existing environment file "${path}".`);
60 │     } else {
61 ▶       tree.create(path, ENVIRONMENT_FILE_CONTENT);
62 │     }
63 │   };
64 │ }
65 │ 
66 │ function log(type: 'info' | 'warn' | 'error', text: string): Rule {
67 │   return (_, context) => context.logger[type](text);
68 │ }
```

📄 `angular-cli/packages/schematics/angular/environments/index.ts` L70–104 （▶ の行: 76–77, 80, 89, 92, 98–99, 101–103）

```ts
 70 │ function* generateConfigurationEnvironments(
 71 │   buildTarget: TargetDefinition,
 72 │   serverTarget: TargetDefinition | undefined,
 73 │   sourceRoot: string,
 74 │   projectName: string,
 75 │ ): Iterable<Rule> {
 76 ▶   if (
 77 ▶     buildTarget.builder !== AngularBuilder.Browser &&
 78 │     buildTarget.builder !== AngularBuilder.BrowserEsbuild &&
 79 │     buildTarget.builder !== AngularBuilder.Application &&
 80 ▶     buildTarget.builder !== AngularBuilder.BuildApplication
 81 │   ) {
 82 │     yield log(
 83 │       'warn',
 84 │       `"build" target found for project "${projectName}" has a third-party builder "${buildTarget.builder}".` +
 85 │         ' The generated project options may not be compatible with this builder.',
 86 │     );
 87 │   }
 88 │ 
 89 ▶   if (serverTarget && serverTarget.builder !== AngularBuilder.Server) {
 90 │     yield log(
 91 │       'warn',
 92 ▶       `"server" target found for project "${projectName}" has a third-party builder "${buildTarget.builder}".` +
 93 │         ' The generated project options may not be compatible with this builder.',
 94 │     );
 95 │   }
 96 │ 
 97 │   // Create default environment file
 98 ▶   const defaultFilePath = path.join(sourceRoot, ENVIRONMENTS_DIRECTORY, 'environment.ts');
 99 ▶   yield createIfMissing(defaultFilePath);
100 │ 
101 ▶   const configurationEntries = [
102 ▶     ...Object.entries(buildTarget.configurations ?? {}),
103 ▶     ...Object.entries(serverTarget?.configurations ?? {}),
104 │   ];
```

📄 `angular-cli/packages/schematics/angular/environments/index.ts` L105–128 （▶ の行: 107–108, 114–115, 118, 121, 125）

```ts
105 │ 
106 │   const addedFiles = new Set<string>();
107 ▶   for (const [name, configurationOptions] of configurationEntries) {
108 ▶     if (!configurationOptions) {
109 │       // Invalid configuration
110 │       continue;
111 │     }
112 │ 
113 │     // Default configuration will use the default environment file
114 ▶     if (name === buildTarget.defaultConfiguration) {
115 ▶       continue;
116 │     }
117 │ 
118 ▶     const configurationFilePath = path.join(
119 │       sourceRoot,
120 │       ENVIRONMENTS_DIRECTORY,
121 ▶       `environment.${name}.ts`,
122 │     );
123 │ 
124 │     // Add file replacement option entry for the configuration environment file
125 ▶     const replacements = (configurationOptions['fileReplacements'] ??= []) as {
126 │       replace: string;
127 │       with: string;
128 │     }[];
```

📄 `angular-cli/packages/schematics/angular/environments/index.ts` L129–153 （▶ の行: 130–132, 137, 139, 144, 148, 150）

```ts
129 │     const existing = replacements.find((value) => value.replace === defaultFilePath);
130 ▶     if (existing) {
131 ▶       if (existing.with === configurationFilePath) {
132 ▶         yield log(
133 │           'info',
134 │           `Skipping addition of already existing file replacements option for "${defaultFilePath}" to "${configurationFilePath}".`,
135 │         );
136 │       } else {
137 ▶         yield log(
138 │           'warn',
139 ▶           `Configuration "${name}" has a file replacements option for "${defaultFilePath}" but with a different replacement.` +
140 │             ` Expected "${configurationFilePath}" but found "${existing.with}". This may result in unexpected build behavior.`,
141 │         );
142 │       }
143 │     } else {
144 ▶       replacements.push({ replace: defaultFilePath, with: configurationFilePath });
145 │     }
146 │ 
147 │     // Create configuration specific environment file if not already added
148 ▶     if (!addedFiles.has(configurationFilePath)) {
149 │       addedFiles.add(configurationFilePath);
150 ▶       yield createIfMissing(configurationFilePath);
151 │     }
152 │   }
153 │ }
```

98〜99 行目で、まず `src/environments/environment.ts` を作ります（中身は 16 行目の `export const environment = {};`）。101〜104 行目で build と server の設定を 1 列に並べ、114 行目で **`build` の `defaultConfiguration`（ふつうは `production`）を飛ばします**。既定の設定は `environment.ts` そのものを使うからです。残りの `development` などに 144 行目で `{ replace: environment.ts, with: environment.development.ts }` を足し、148〜151 行目でファイルを作ります。同じ名前の設定が build と server にあれば、ファイルは 1 つ、`fileReplacements` は両方に入ります（記録の「browser builder + server の target」）。既に `environment.ts` の差し替えがあって行き先が違えば、130〜142 行目で警告して足しません。92 行目の警告文は「"server" target … has a third-party builder」と書きながら、`buildTarget.builder`（build の側）を出していました（これも 3a549925e2 で直った）。

📄 `22.2.x で直った行（../angular-cli で）`

```
$ git show 3a549925e2 -- packages/schematics/angular/environments/index.ts   # 2026-10-16、22.2.7 から（main は 32dd079da3）
-      throw new SchematicsException(`Project name "${options.project}" doesn't not exist.`);
+      throw new SchematicsException(`Project name "${options.project}" does not exist.`);
 ...
-        'Only application project types are support by this schematic.' + type
-          ? ` Project "${options.project}" has a "projectType" of "${type}".`
-          : ` Project "${options.project}" has no "projectType" defined.`,
+        'Only application project types are supported by this schematic.' +
+          (type
+            ? ` Project "${options.project}" has a "projectType" of "${type}".`
+            : ` Project "${options.project}" has no "projectType" defined.`),
 ...
-      `"server" target found for project "${projectName}" has a third-party builder "${buildTarget.builder}".` +
+      `"server" target found for project "${projectName}" has a third-party builder "${serverTarget.builder}".` +

$ git show 18e5dc6fe8 -- packages/schematics/angular/tailwind/index.ts   # 2026-10-23、22.2.7 から（main は a68d0df2ca）
-        .find((p) => p.endsWith('.css'));
+        .find((p) => p.endsWith('.css') && !/(?:^|\/)node_modules\//.test(p) && tree.exists(p));

$ git show 17134ccb77 -- packages/schematics/angular/tailwind/index.ts   # 2026-10-30、22.2.7 から（main は ee847de523）
-const POSTCSS_CONFIG_FILES = ['.postcssrc.json', 'postcss.config.json'];
+// Same lookup order as the build system, so the configuration that gets updated is the one used.
+const POSTCSS_CONFIG_FILES = ['postcss.config.json', '.postcssrc.json'];
 ...
-    const searchPaths = ['/', project.root]; // Workspace root and project root
+    const searchPaths = new Set([join('/', project.root), '/']);

$ git show 663c580c86 -- packages/schematics/angular/vitest-browser/index.ts   # 2026-09-25、22.2.7 から（main は 0530944308、Fixes #32401）
+    const defaultBrowser = packageName === '@vitest/browser-webdriverio' ? 'chrome' : 'chromium';
 ...
+      updateWorkspace((workspace) => {
+        const testTarget = workspace.projects.get(options.project)?.targets.get('test');
+        if (testTarget) {
+          testTarget.options ??= {};
+          testTarget.options['browsers'] ??= [defaultBrowser];
+        }
+      }),
```

## 4. tailwind：どの CSS に import を書くか、どの PostCSS の設定を直すか

📄 `angular-cli/packages/schematics/angular/tailwind/schema.json` L1–24 （▶ の行: 13–15）

```json
 1 │ {
 2 │   "$schema": "http://json-schema.org/draft-07/schema",
 3 │   "title": "Tailwind CSS Schematic",
 4 │   "type": "object",
 5 │   "properties": {
 6 │     "project": {
 7 │       "type": "string",
 8 │       "description": "The name of the project.",
 9 │       "$default": {
10 │         "$source": "projectName"
11 │       }
12 │     },
13 ▶     "package": {
14 ▶       "type": "string",
15 ▶       "description": "The package to be added."
16 │     },
17 │     "skipInstall": {
18 │       "description": "Skip the automatic installation of packages. You will need to manually install the dependencies later.",
19 │       "type": "boolean",
20 │       "default": false
21 │     }
22 │   },
23 │   "required": ["project"]
24 │ }
```

13〜16 行目の `package` は、ng add が組み込みの schematic に「何のパッケージで呼んだか」を渡すための option で、tailwind の `index.ts` は読みません（vitest-browser は 5 節で読みます）。

📄 `angular-cli/packages/schematics/angular/tailwind/index.ts` L36–58 （▶ の行: 36–37, 47, 51–53, 56–58）

```ts
36 ▶ const TAILWIND_DEPENDENCIES = ['tailwindcss', '@tailwindcss/postcss', 'postcss'];
37 ▶ const POSTCSS_CONFIG_FILES = ['.postcssrc.json', 'postcss.config.json'];
38 │ 
39 │ function addTailwindStyles(options: { project: string }, project: ProjectDefinition): Rule {
40 │   return async (tree) => {
41 │     const buildTarget = project.targets.get('build');
42 │ 
43 │     if (!buildTarget) {
44 │       throw new SchematicsException(`Project "${options.project}" does not have a build target.`);
45 │     }
46 │ 
47 ▶     const styles = buildTarget.options?.['styles'] as (string | { input: string })[] | undefined;
48 │ 
49 │     let stylesheetPath: string | undefined;
50 │     if (styles) {
51 ▶       stylesheetPath = styles
52 ▶         .map((s) => (typeof s === 'string' ? s : s.input))
53 ▶         .find((p) => p.endsWith('.css'));
54 │     }
55 │ 
56 ▶     if (!stylesheetPath) {
57 ▶       const newStylesheetPath = join(project.sourceRoot ?? 'src', 'tailwind.css');
58 ▶       tree.create(newStylesheetPath, `@import 'tailwindcss';\n`);
```

📄 `angular-cli/packages/schematics/angular/tailwind/index.ts` L59–91 （▶ の行: 70, 73, 75, 77, 84–87）

```ts
59 │ 
60 │       return updateWorkspace((workspace) => {
61 │         const project = workspace.projects.get(options.project);
62 │         if (project) {
63 │           const buildTarget = project.targets.get('build');
64 │           assert(buildTarget, 'Build target should still be present');
65 │ 
66 │           // Update main styles
67 │           const buildOptions = buildTarget.options;
68 │           assert(buildOptions, 'Build options should still be present');
69 │           const existingStyles = (buildOptions['styles'] as (string | { input: string })[]) ?? [];
70 ▶           buildOptions['styles'] = [newStylesheetPath, ...existingStyles];
71 │ 
72 │           // Update configuration styles
73 ▶           if (buildTarget.configurations) {
74 │             for (const config of Object.values(buildTarget.configurations)) {
75 ▶               if (config && 'styles' in config) {
76 │                 const existingStyles = (config['styles'] as (string | { input: string })[]) ?? [];
77 ▶                 config['styles'] = [newStylesheetPath, ...existingStyles];
78 │               }
79 │             }
80 │           }
81 │         }
82 │       });
83 │     } else {
84 ▶       let stylesheetContent = tree.readText(stylesheetPath);
85 ▶       if (!/@import ["']tailwindcss["'];/.test(stylesheetContent)) {
86 ▶         stylesheetContent += `\n@import 'tailwindcss';\n`;
87 ▶         tree.overwrite(stylesheetPath, stylesheetContent);
88 │       }
89 │     }
90 │   };
91 │ }
```

1. **51〜53 行目：styles の中の最初の .css**

   見つかれば、84〜88 行目でその末尾に `@import 'tailwindcss';` を足します（85 行目で既にあれば足さない）。`styles.scss` のように `.css` が無ければ、56〜58 行目で `src/tailwind.css` を作り、70 行目で `styles` の先頭に入れます。73〜79 行目、設定（configurations）に `styles` があれば、そちらの先頭にも入れます。
2. **53 行目の 44129f66a3 の形**

   「最初の `.css`」がファイルとしてあるかを見ていないので、`styles` の先頭に `node_modules/@angular/material/prebuilt-themes/azure-blue.css` があると、84 行目の `readText` が「does not exist」の例外を投げます（記録の「44129f66a3 の形」）。`@angular/material/prebuilt-themes/…` のようなパッケージの指定でも同じです。22.2.7 の 18e5dc6fe8 は、`node_modules` の中と Tree に無いものを除くようにしました。
3. **86 行目：末尾に足す**

   `@import` は CSS の決まりでは、`@charset` と `@layer` 以外のどの規則よりも前に書く必要があります。86 行目はファイルの末尾に足すので、既に規則が書いてある `styles.css` では、規則の後ろの `@import` になります。ng new の直後の `styles.css` はコメントだけなので、記録ではこの形になりません。

📄 `angular-cli/packages/schematics/angular/tailwind/index.ts` L93–124 （▶ の行: 95, 97–98, 100, 102, 104–105, 109, 115, 119）

```ts
 93 │ function managePostCssConfiguration(project: ProjectDefinition): Rule {
 94 │   return async (tree) => {
 95 ▶     const searchPaths = ['/', project.root]; // Workspace root and project root
 96 │ 
 97 ▶     for (const path of searchPaths) {
 98 ▶       for (const configFile of POSTCSS_CONFIG_FILES) {
 99 │         const fullPath = join(path, configFile);
100 ▶         if (tree.exists(fullPath)) {
101 │           const postcssConfig = new JSONFile(tree, fullPath);
102 ▶           const tailwindPluginPath = ['plugins', '@tailwindcss/postcss'];
103 │ 
104 ▶           if (postcssConfig.get(tailwindPluginPath) === undefined) {
105 ▶             postcssConfig.modify(tailwindPluginPath, {});
106 │           }
107 │ 
108 │           // Config found and handled
109 ▶           return;
110 │         }
111 │       }
112 │     }
113 │ 
114 │     // No existing config found, so create one from the template
115 ▶     const templateSource = apply(url('./files'), [
116 │       applyTemplates({
117 │         ...strings,
118 │       }),
119 ▶       move(project.root),
120 │     ]);
121 │ 
122 │     return mergeWith(templateSource);
123 │   };
124 │ }
```

95 行目の順（ワークスペースの根 → プロジェクトの根）と 37 行目の順（`.postcssrc.json` → `postcss.config.json`）で最初に見つかったファイルの `plugins` に `@tailwindcss/postcss` を足し、どれも無ければ 115〜122 行目で雛形の `.postcssrc.json` をプロジェクトの根に作ります。ビルドが読む順は逆（プロジェクトの根が先、`postcss.config.json` が先）なので、2 つのファイルが両方あると、44129f66a3 の形は**ビルドが読まない方**（`.postcssrc.json`）を書き換えます。記録の「両方ある」の 2 つが、その前と後です。17134ccb77 の文では、この場合ビルドは成功するのに Tailwind のユーティリティが作られません。

📄 `angular-cli/packages/schematics/angular/tailwind/index.ts` L126–142 （▶ の行: 129–131, 133–135）

```ts
126 │ const tailwindSchematic: RuleFactory<TailwindOptions> = createProjectSchematic(
127 │   (options, { project }) => {
128 │     return chain([
129 ▶       addTailwindStyles(options, project),
130 ▶       managePostCssConfiguration(project),
131 ▶       ...TAILWIND_DEPENDENCIES.map((name) =>
132 │         addDependency(name, latestVersions[name], {
133 ▶           type: DependencyType.Dev,
134 ▶           existing: ExistingBehavior.Skip,
135 ▶           install: options.skipInstall ? InstallBehavior.None : InstallBehavior.Auto,
136 │         }),
137 │       ),
138 │     ]);
139 │   },
140 │ );
141 │ 
142 │ export default tailwindSchematic;
```

依存の 3 つ（`tailwindcss`・`@tailwindcss/postcss`・`postcss`）は devDependencies で、134 行目の `ExistingBehavior.Skip` により、既に書いてある版は変えません。

## 5. vitest-browser：プロバイダーの依存と tsconfig.spec.json の types

📄 `angular-cli/packages/schematics/angular/vitest-browser/index.ts` L29–63 （▶ の行: 39–40, 45–46, 52–54, 57–61）

```ts
29 │ export default function (options: VitestBrowserOptions): Rule {
30 │   return async (host: Tree, _context: SchematicContext) => {
31 │     const workspace = await getWorkspace(host);
32 │     const project = workspace.projects.get(options.project);
33 │ 
34 │     if (!project) {
35 │       throw new SchematicsException(`Project "${options.project}" does not exist.`);
36 │     }
37 │ 
38 │     const testTarget = project.targets.get('test');
39 ▶     if (testTarget?.builder !== Builders.BuildUnitTest) {
40 ▶       throw new SchematicsException(
41 │         `Project "${options.project}" does not have a "test" target with a supported builder.`,
42 │       );
43 │     }
44 │ 
45 ▶     if (testTarget.options?.['runner'] === 'karma') {
46 ▶       throw new SchematicsException(
47 │         `Project "${options.project}" is configured to use Karma. ` +
48 │           'Please migrate to Vitest before adding browser testing support.',
49 │       );
50 │     }
51 │ 
52 ▶     const packageName = options.package;
53 ▶     if (!packageName) {
54 ▶       return;
55 │     }
56 │ 
57 ▶     const dependencies = [packageName];
58 ▶     if (packageName === '@vitest/browser-playwright') {
59 ▶       dependencies.push('playwright');
60 ▶     } else if (packageName === '@vitest/browser-webdriverio') {
61 ▶       dependencies.push('webdriverio');
62 │     }
63 │ 
```

📄 `angular-cli/packages/schematics/angular/vitest-browser/index.ts` L64–91 （▶ の行: 65–67, 69, 73, 75–76, 79–80, 83, 87）

```ts
64 │     // Update tsconfig.spec.json
65 ▶     const tsConfigPath =
66 ▶       (testTarget.options?.['tsConfig'] as string | undefined) ??
67 ▶       join(project.root, 'tsconfig.spec.json');
68 │     const updateTsConfigRule: Rule = (host) => {
69 ▶       if (host.exists(tsConfigPath)) {
70 │         const json = new JSONFile(host, tsConfigPath);
71 │         const typesPath = ['compilerOptions', 'types'];
72 │         const existingTypes = (json.get(typesPath) as string[] | undefined) ?? [];
73 ▶         const newTypes = existingTypes.filter((t) => t !== 'jasmine');
74 │ 
75 ▶         if (!newTypes.includes('vitest/globals')) {
76 ▶           newTypes.push('vitest/globals');
77 │         }
78 │ 
79 ▶         if (packageName && !newTypes.includes(packageName)) {
80 ▶           newTypes.push(packageName);
81 │         }
82 │ 
83 ▶         if (
84 │           newTypes.length !== existingTypes.length ||
85 │           newTypes.some((t, i) => t !== existingTypes[i])
86 │         ) {
87 ▶           json.modify(typesPath, newTypes);
88 │         }
89 │       }
90 │     };
91 │ 
```

📄 `angular-cli/packages/schematics/angular/vitest-browser/index.ts` L92–110 （▶ の行: 93–95, 97, 101, 103–105）

```ts
 92 │     return chain([
 93 ▶       updateTsConfigRule,
 94 ▶       ...dependencies.map((name) =>
 95 ▶         addDependency(name, latestVersions[name], {
 96 │           type: DependencyType.Dev,
 97 ▶           existing: ExistingBehavior.Skip,
 98 │           install: options.skipInstall ? InstallBehavior.None : InstallBehavior.Auto,
 99 │         }),
100 │       ),
101 ▶       (_, context) => {
102 │         context.logger.info(
103 ▶           'Vitest browser testing support has been added. ' +
104 ▶             "To run tests in a browser, add a 'browsers' field to the 'test' target in 'angular.json', " +
105 ▶             "or use the '--browsers' command line option.",
106 │         );
107 │       },
108 │     ]);
109 │   };
110 │ }
```

1. **39〜50 行目：unit-test の builder で、options の runner が karma でないこと**

   45 行目は `options.runner` だけを見ます。設定（configurations）の `runner` は見ません。
2. **52〜62 行目：依存**

   `package`（ng add で渡したパッケージ名）と、playwright なら `playwright`、webdriverio なら `webdriverio` を足します。`@vitest/browser-preview` は 1 つだけです。`package` が無ければ 54 行目で何もせずに終わります（schema では必須）。
3. **65〜90 行目：types**

   `jasmine` を除き、`vitest/globals` とパッケージ名を足します。配列が変わったときだけ書きます（83〜88 行目）。
4. **101〜107 行目：44129f66a3 では「自分で browsers を書いて」の log**

   angular.json の test の target には何も書かず、log で `browsers` を足すよう促すだけです。22.2.7 の 663c580c86 は、`browsers` が無ければ `chromium`（webdriverio は `chrome`）を書くようにしました（3 節の履歴の最後）。

## 6. 記録：4 つの schematic の場合ごとの差

> **🧪 DEMO — config・environments・tailwind・vitest-browser（記録）**
>
> 記録のスクリプト（`rec-config.cjs`）が、@schematics/angular 22.2.7 を Node v24.22.1 で動かしたものです。`SchematicTestRunner` で `workspace` → `application`（ライブラリの場合は `library`）を作り、場合ごとに angular.json などを書き換えてから走らせました。tailwind は `skipInstall: true` なので task はありません。「44129f66a3 の形」は、22.2.7 の複製の `environments`・`tailwind`・`vitest-browser` の `index.js` を、44129f66a3 の `index.ts` を TypeScript で CommonJS にしたものに差し替えたものです（`make-44129.cjs`）。config の `index.ts` は 44129f66a3 と 22.2.7 で同じです。
>
> `config` を option `{"project":"demo","type":"karma"}` で走らせた記録（22.2.7）。作られたファイル 1・書き換えられたファイル 1・予約された task 0。
>
> ▶ [このデモはサイトで動かせます](https://angular-deep-dive-cyan.vercel.app/chapter/sgen-config)

記録から読めることです。

- **config**: karma・vitest は angular.json の test の target に 1 キー（`runnerConfig` か `karmaConfig`）とファイル 1 つ、browserslist はファイル 1 つだけ。
- **environments**: `environment.ts` と `environment.development.ts` の 2 つ。`fileReplacements` は `development` にだけ入り、`production`（既定）には入りません。
- **tailwind**: `styles.css` の末尾に 2 行、`.postcssrc.json`、devDependencies の 3 つ。scss のアプリは `src/tailwind.css` を作って `styles` の先頭に入れました。
- **vitest-browser**: 22.2.7 は angular.json に `browsers` を書き、44129f66a3 の形は書きません。

## テストと直し方

| spec | describe / it（行） | 固めているもの |
| --- | --- | --- |
| `config/index_spec.ts` | `when 'type' is 'karma'`（61）の 5 つと `with "unit-test" builder`（99）の 6 つ、`browserslist`（182・183）、`vitest`（189）の 5 つ | 1〜2 節 |
| `environments/index_spec.ts` | default の作成（76）・development（83）・追加の設定（90）・`fileReplacements`（105・123）・server の設定（157） | 3 節の 98〜151 行目 |
| `tailwind/index_spec.ts` | 依存（56）・`styles.css`（64）・重複しない（70）・`with scss styles`（80）の 3 つ・`with postcss configuration`（106）の 3 つ | 4 節 |
| `vitest-browser/index_spec.ts` | 依存と tsconfig（38）・webdriverio（57）・ライブラリ（71）・プロジェクトが無い（96）・Karma（107） | 5 節 |

📄 `走らせたコマンドと結果`

```
$ cd ~/angular-research/angular-cli   # 44129f66a3、読むだけ
$ for d in "Config Schematic" "Environments Schematic" "Tailwind Schematic" "Vitest Browser Provider Schematic"; do
    pnpm bazel test //packages/schematics/angular:test --nocache_test_results --test_output=all "--test_arg=--filter=^($d) "
  done
Config Schematic                   18 specs, 0 failures   PASSED in 0.8s
Environments Schematic              6 specs, 0 failures   PASSED in 0.6s
Tailwind Schematic                  9 specs, 0 failures   PASSED in 0.7s
Vitest Browser Provider Schematic   5 specs, 0 failures   PASSED in 0.6s
```

4 つとも `it(` の数と specs の数が合います（18・6・9・5）。44129f66a3 の environments の spec には、ライブラリや `projectType` の無いプロジェクトの it がありません（3a549925e2 も spec は足さず、文だけを直しました）。tailwind の spec には `styles` の先頭にパッケージの CSS がある it と、2 つの PostCSS の設定が両方ある it がありません（22.2.7 の 2 つの修正が足しました）。直すとしたら、次の場所になります。

- **tailwind の 86 行目**: 末尾ではなく先頭（`@charset` などの後）に `@import` を入れる。spec は `should add tailwind imports to styles.css`（spec の 64 行目）の隣に、規則のある `styles.css` で `@import` が 1 行目に来るかを見る it を足します。
- **vitest-browser の 45 行目**: 設定（configurations）の `runner: 'karma'` も見るなら、config の 79〜91 行目と同じ for 文の形です。spec は `should throw if project uses Karma`（spec の 107 行目）の隣です。
- **config の 50・119 行目**: 「doesn't not exist」の文は main でも残っています。environments の修正と同じ直し方です。

## 聞かれそうな質問

**Q. ng generate environments で production の environment ファイルができないのはなぜですか？**

114 行目で build の `defaultConfiguration`（ng new のアプリでは `production`）を飛ばすからです。既定の設定は差し替えなしの `environment.ts` を使い、ほかの設定（`development`）だけに `environment.development.ts` の差し替えを足します。

**Q. unit-test の builder のアプリで ng generate config karma をすると、karma で動きますか？**

`karma.conf.js` と `runnerConfig: true` は書かれますが（146 行目）、runner は変えません。`runner: 'karma'` がどこにも無ければ 174〜179 行目の警告のとおり、既定の Vitest で走ります。

**Q. .browserslistrc の日付はどこから来ますか？**

108 行目の `BASELINE-DATE-PLACEHOLDER` が、パッケージを作るときに bazel の置き換えで日付になります（22.2.7 では `2026-05-07`）。ソースの `index.ts` を直接動かすと、文字列のまま雛形に入ります。

**Q. ng add tailwindcss は既存の PostCSS の設定を上書きしますか？**

上書きはせず、見つかった 1 つ目のファイルの `plugins` に `@tailwindcss/postcss` を足すだけです（102〜106 行目）。無ければ `.postcssrc.json` を作ります。どれを「1 つ目」とするかは 44129f66a3 と 22.2.7 で違います（4 節）。

**Q. vitest-browser は browsers を設定しますか？**

44129f66a3 ではしません（101〜107 行目の log だけ）。22.2.7 からは test の target の `browsers` が無ければ `["chromium"]`（webdriverio は `["chrome"]`）を書きます。

## 読み終えて

- config は `type` で 3 つに分かれ、test の target の builder によって `karmaConfig` か `runnerConfig` を書く。runner は変えず、合わなければ警告だけ。
- environments は既定の設定を飛ばして、残りの設定ごとに `environment.<名前>.ts` と `fileReplacements` を足す。アプリでなければ例外ではなく log。
- tailwind は最初の `.css` の末尾に `@import` を足すか `tailwind.css` を作り、PostCSS の設定は見つかった 1 つ目を直す。その順と CSS の選び方は 22.2.7 で直った。
- vitest-browser は依存と `types` を足し、22.2.7 から `browsers` も書く。

---

← 前: [app-shell の schematic](09-sgen-app-shell.md)  
次: [web-worker・service-worker・ai-config の schematic](11-sgen-workers-ai.md) →
