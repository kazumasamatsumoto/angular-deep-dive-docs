[目次](../README.md) › [ng new と ng generate の schematic を読む：@schematics/angular の作る側](README.md) › 第 12 回 / 全 12 回

# spec と issue を読む：@schematics/angular の作る側を固めているもの

> 各 schematic の index\_spec.ts が、このシリーズで読んだ約束をどこで固めているか、手元での走らせ方と結果、関係する issue の表と、このシリーズで見つけた食い違い。

angular/angular-cli · 読了 約 10 分 · 基礎 · [サイトで読む（デモが動きます）](https://angular-deep-dive-cyan.vercel.app/chapter/sgen-tests-issues)

---

シリーズの最後に、第 1〜11 回で読んだ @schematics/angular の作る側の schematic の約束を、どの spec が固めているかを地図にします。次に、手元での走らせ方と数、作業木で it を足して直した記録を並べ、開いている issue 21 件をこのシリーズの章に振り分けます。最後に、このシリーズで見つけた食い違いと不具合 51 件（うち不具合 22 件、origin/main で未修正 30 件、未修正の不具合 7 件）を 1 つの表にまとめます。

読む対象は angular-cli（44129f66a3）の `packages/schematics/angular/` の 22 の schematic の `index_spec.ts` です。パッケージの全部の spec が 1 つの bazel の target（`//packages/schematics/angular:test`）にまとまっていることと、BUILD.bazel の読み方は[道具の側の最終回](../sca/11-sca-tests-issues.md)が読みました。spec の中で schematic を動かす `SchematicTestRunner` は[テストの道具の章](../dvk/11-dvk-testing.md)です。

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
11. [11. web-worker・service-worker・ai-config](11-sgen-workers-ai.md)
12. **12. spec と issue**（この章）

## 1. spec の置き場：schematic ごとに 1 つの index\_spec.ts

どの schematic も、自分のフォルダに `index_spec.ts` を 1 つ持ち、`describe('<名前> Schematic')` の 1 つの外枠の中に it を並べます。bazel の target は 1 つなので、章ごとに数えるには `--test_arg=--filter=` にこの describe の名前を渡します（2 節）。下の表の「固めていないもの」は、各章の「テストと直し方」で見た、記録では確かめたのに spec に it が無い約束です。

| 章 | spec | describe（行） | specs | 固めていないもの |
| --- | --- | --- | --- | --- |
| [1. ng new](01-sgen-ng-new.md) | `ng-new/index_spec.ts・workspace/index_spec.ts` | Ng New Schematic（12）・Workspace Schematic（14） | 24 | task（skipInstall・skipGit・commit）を見る it が無い。Vitest のときの .vscode の構成 |
| [2. application](02-sgen-application.md) | `application/index_spec.ts` | Application Schematic（20） | 69 | ワークスペースの component の既定 type（#34684） |
| [3. アプリの雛形](03-sgen-application-files.md) | `application/index_spec.ts の後半` | standalone=false（707）・fileNameStyleGuide: '2016'（892） | 69 | 空白だけの行などの見た目（toContain で部分を見る） |
| [4. library](04-sgen-library.md) | `library/index_spec.ts` | Library Schematic（21） | 35 | pascalCase の名前のセレクタと paths の key、exportDefault の既定 |
| [5. 小さな schematic](05-sgen-small-generators.md) | `9 つの index_spec.ts` | Directive・Pipe・Service・Guard・Interceptor・resolver・Class・Enum・Interface Schematic | 90 | directive の名前の検査（it が component を呼ぶ） |
| [6. module](06-sgen-module.md) | `module/index_spec.ts` | Module Schematic（14） | 12 | commonModule: false と routing の組 |
| [7. server](07-sgen-server.md) | `server/index_spec.ts` | Server Schematic（18） | 21 | outputMode: 'static'、2 回目の noop、browser-esbuild のアプリ、outputPath を変えたアプリ |
| [8. ssr](08-sgen-ssr.md) | `ssr/index_spec.ts` | SSR Schematic（14） | 10 | security.allowedHosts・outputMode・serve-ssr と prerender の target、tty.ts |
| [9. app-shell](09-sgen-app-shell.md) | `app-shell/index_spec.ts` | App Shell Schematic（14） | 9 | browser builder のアプリ、workspace の component の既定 |
| [10. config ほか](10-sgen-config.md) | `config・environments・tailwind・vitest-browser の index_spec.ts` | Config（14）・Environments（15）・Tailwind（34）・Vitest Browser Provider Schematic（12） | 38 | ライブラリへの environments、規則のある styles.css への tailwind、configurations の runner: karma |
| [11. worker・ai-config](11-sgen-workers-ai.md) | `web-worker・service-worker・ai-config の index_spec.ts` | Web Worker（15）・Service Worker（15）・AI Config Schematic（14） | 29 | 2 つ目の worker・unit-test の test・SSR のアプリ（22.2.7 で足された）、service-worker の target |

第 2 回と第 3 回は同じ `application/index_spec.ts` の 69 specs を前半と後半で分けて読んだので、2 節の合計では 1 回だけ数えます。

## 2. 走らせ方と結果

📄 `走らせたコマンドと結果（../angular-cli で、2026-11-30）`

```
$ cd ~/angular-research/angular-cli   # 44129f66a3、読むだけ
$ pnpm bazel test //packages/schematics/angular:test --nocache_test_results --test_output=all \
    "--test_arg=--filter=^(Ng New|Workspace|Application|Library|Module|Directive|Pipe|Service|Guard|Interceptor|resolver|Class|Enum|Interface|Server|SSR|App Shell|Config|Environments|Tailwind|Vitest Browser Provider|Web Worker|Service Worker|AI Config) Schematic "
Ran 337 of 863 specs
337 specs, 0 failures
//packages/schematics/angular:test                                       PASSED in 3.5s
INFO: Elapsed time: 3.942s

# 章ごと（describe の名前で 1 つずつ絞った数）
第 1 回  Ng New 14 + Workspace 10                       24
第 2・3 回 Application                                  69
第 4 回  Library                                         35
第 5 回  Directive 20・Pipe 13・Service 10・Guard 15・
         Interceptor 7・resolver 8・Class 9・Enum 4・Interface 4   90
第 6 回  Module                                          12
第 7 回  Server                                          21
第 8 回  SSR                                             10
第 9 回  App Shell                                        9
第 10 回 Config 18・Environments 6・Tailwind 9・Vitest Browser Provider 5   38
第 11 回 Web Worker 5・Service Worker 12・AI Config 12    29
```

このシリーズの 24 の describe を 1 つの正規表現でまとめると 337 specs で、章ごとに絞った数の合計（24 + 69 + 35 + 90 + 12 + 21 + 10 + 9 + 38 + 29）と合います。`Service` と `Service Worker`、`Config` と `AI Config` のように前が同じ名前があるので、正規表現の先頭の `^` と末尾の空白が効いています。jasmine の `--filter` は spec の名前の全体（describe と it をつないだ文）に当てるので、0 件でも PASSED になります。数は「Ran N of 863 specs」の行で確かめます。

## 3. spec の読みどころ：記録とどこが違うか

📄 `angular-cli/packages/schematics/angular/server/index_spec.ts` L264–289 （▶ の行: 265, 269–270, 272, 278–280, 283, 286, 288）

```ts
264 │   describe('Legacy browser builder', () => {
265 ▶     function convertBuilderToLegacyBrowser(): void {
266 │       const config = JSON.parse(appTree.readContent('/angular.json'));
267 │       const build = config.projects.bar.architect.build;
268 │ 
269 ▶       build.builder = Builders.Browser;
270 ▶       build.options = {
271 │         ...build.options,
272 ▶         main: 'projects/bar/src/main.ts',
273 │         browser: undefined,
274 │       };
275 │ 
276 │       build.configurations.development = {
277 │         ...build.configurations.development,
278 ▶         vendorChunk: true,
279 ▶         namedChunks: true,
280 ▶         buildOptimizer: false,
281 │       };
282 │ 
283 ▶       appTree.overwrite('/angular.json', JSON.stringify(config, undefined, 2));
284 │     }
285 │ 
286 ▶     beforeEach(async () => {
287 │       appTree = await schematicRunner.runSchematic('application', appOptions, appTree);
288 ▶       convertBuilderToLegacyBrowser();
289 │     });
```

古い browser builder の場合は、application builder で作ったアプリの angular.json を書き換えて作ります。269 行目で builder を `browser` に、272 行目で `main` を足し、278〜280 行目で webpack の development の 3 つの option を足します。このシリーズの記録も、この関数と同じ書き換えをしました（[第 7 回](07-sgen-server.md)）。この describe は server の spec にだけあり、ssr の spec は同じ形の自分の関数を、app-shell の spec は何も持っていません（4 節で足した it は、ここをまねた）。

📄 `angular-cli/packages/schematics/angular/ssr/index_spec.ts` L129–149 （▶ の行: 134–137, 144, 147）

```ts
129 │     it('works when using a custom "outputPath.browser" and "outputPath.server" values', async () => {
130 │       // eslint-disable-next-line @typescript-eslint/no-explicit-any
131 │       const config = appTree.readJson('/angular.json') as any;
132 │       const build = config.projects['test-app'].architect.build;
133 │ 
134 ▶       build.options.outputPath = {
135 ▶         base: 'dist/test-app',
136 ▶         browser: 'public',
137 ▶         server: 'node-server',
138 │       };
139 │ 
140 │       appTree.overwrite('/angular.json', JSON.stringify(config, undefined, 2));
141 │       const tree = await schematicRunner.runSchematic('ssr', defaultOptions, appTree);
142 │ 
143 │       const { scripts } = tree.readJson('/package.json') as { scripts: Record<string, string> };
144 ▶       expect(scripts['serve:ssr:test-app']).toBe(`node dist/test-app/node-server/server.mjs`);
145 │ 
146 │       const serverFileContent = tree.readContent('/projects/test-app/src/server.ts');
147 ▶       expect(serverFileContent).toContain(`join(import.meta.dirname, '../public')`);
148 │     });
149 │ 
```

📄 `angular-cli/packages/schematics/angular/ssr/index_spec.ts` L150–174 （▶ の行: 155, 157–158, 165, 169–171）

```ts
150 │     it(`removes "outputPath.browser" when it's an empty string`, async () => {
151 │       // eslint-disable-next-line @typescript-eslint/no-explicit-any
152 │       const config = appTree.readJson('/angular.json') as any;
153 │       const build = config.projects['test-app'].architect.build;
154 │ 
155 ▶       build.options.outputPath = {
156 │         base: 'dist/test-app',
157 ▶         browser: '',
158 ▶         server: 'node-server',
159 │       };
160 │ 
161 │       appTree.overwrite('/angular.json', JSON.stringify(config, undefined, 2));
162 │       const tree = await schematicRunner.runSchematic('ssr', defaultOptions, appTree);
163 │ 
164 │       const { scripts } = tree.readJson('/package.json') as { scripts: Record<string, string> };
165 ▶       expect(scripts['serve:ssr:test-app']).toBe(`node dist/test-app/node-server/server.mjs`);
166 │ 
167 │       // eslint-disable-next-line @typescript-eslint/no-explicit-any
168 │       const updatedConfig = tree.readJson('/angular.json') as any;
169 ▶       expect(updatedConfig.projects['test-app'].architect.build.options.outputPath).toEqual({
170 ▶         base: 'dist/test-app',
171 ▶         server: 'node-server',
172 │       });
173 │     });
174 │   });
```

ssr の `outputPath` の 2 つの it は、[第 8 回](08-sgen-ssr.md)の 2 節で読んだ `outputPath` の読み方と書き換えを、script（144・165 行目）と `server.ts` の中身（147 行目）と angular.json（169〜172 行目）で確かめます。どちらも `server` を `node-server` に変えた場合で、`browser: ''` で `server` も既定のままの場合（第 8 回の 2 節の「文字列に戻す」枝）の it はありません。記録の「outputPath: { base, browser: "" }」はその枝で、`outputPath` は `"dist/demo"` の文字列になりました。

📄 `angular-cli/packages/schematics/angular/web-worker/index_spec.ts` L63–77 （▶ の行: 63, 66, 71, 73–75）

```ts
63 ▶   it('should add the webWorkerTsConfig option to workspace', async () => {
64 │     const tree = await schematicRunner.runSchematic('web-worker', defaultOptions, appTree);
65 │     const { projects } = JSON.parse(tree.readContent('/angular.json'));
66 ▶     expect(projects.bar.architect.build.options.webWorkerTsConfig).toBe(
67 │       'projects/bar/tsconfig.worker.json',
68 │     );
69 │   });
70 │ 
71 ▶   it('should add snippet to sibling file', async () => {
72 │     const tree = await schematicRunner.runSchematic('web-worker', defaultOptions, appTree);
73 ▶     const appComponent = tree.readContent('/projects/bar/src/app/app.ts');
74 ▶     expect(appComponent).toContain(`new Worker(new URL('./${defaultOptions.name}.worker`);
75 ▶     expect(appComponent).toContain('console.log(`page got message: ${data}`)');
76 │   });
77 │ 
```

web-worker の spec は、1 つ目のワーカーを 1 回作った Tree だけを見ます。66 行目は `build` の `webWorkerTsConfig` だけで、`test` の側は見ていません。74 行目の snippet の確かめも `app.ts` だけです。44129f66a3 の後の 3 つの修正（[第 11 回](11-sgen-workers-ai.md)）は、test の target・2 つ目のワーカー・SSR のアプリの it を、それぞれ自分で足しました。

📄 `angular-cli/packages/schematics/angular/config/index_spec.ts` L99–123 （▶ の行: 103, 107, 112, 115, 117–118, 120）

```ts
 99 │     describe('with "unit-test" builder', () => {
100 │       beforeEach(() => {
101 │         // eslint-disable-next-line @typescript-eslint/no-explicit-any
102 │         const angularJson = applicationTree.readJson('angular.json') as any;
103 ▶         angularJson.projects.foo.architect.test.builder = '@angular/build:unit-test';
104 │         applicationTree.overwrite('angular.json', JSON.stringify(angularJson));
105 │       });
106 │ 
107 ▶       it(`should not set 'karmaConfig' in test builder`, async () => {
108 │         const tree = await runConfigSchematic(ConfigType.Karma);
109 │         const config = JSON.parse(tree.readContent('/angular.json'));
110 │         const prj = config.projects.foo;
111 │         const { karmaConfig } = prj.architect.test.options;
112 ▶         expect(karmaConfig).toBeUndefined();
113 │       });
114 │ 
115 ▶       it(`should warn when 'runner' is not specified`, async () => {
116 │         const logs: string[] = [];
117 ▶         schematicRunner.logger.subscribe(({ message }) => logs.push(message));
118 ▶         await runConfigSchematic(ConfigType.Karma);
119 │         expect(
120 ▶           logs.some((v) => v.includes('may not be used as the default runner is "vitest"')),
121 │         ).toBeTrue();
122 │       });
123 │ 
```

ログの約束は、117 行目で `schematicRunner.logger` を購読して、文の一部が含まれるかで確かめます。[第 10 回](10-sgen-config.md)の environments の文の誤り（演算子の優先順位）は、environments の spec にログを見る it が無かったので、spec が通ったまま残っていました。

📄 `angular-cli/packages/schematics/angular/tailwind/index_spec.ts` L106–132 （▶ の行: 112–113, 116, 123–124, 126, 129）

```ts
106 │   describe('with postcss configuration', () => {
107 │     it('should create a .postcssrc.json if one does not exist', async () => {
108 │       const tree = await schematicRunner.runSchematic('tailwind', { project: 'bar' }, appTree);
109 │       expect(tree.exists('/projects/bar/.postcssrc.json')).toBe(true);
110 │     });
111 │ 
112 ▶     it('should update an existing .postcssrc.json in the project root', async () => {
113 ▶       appTree.create(
114 │         '/projects/bar/.postcssrc.json',
115 │         JSON.stringify({ plugins: { autoprefixer: {} } }),
116 ▶       );
117 │       const tree = await schematicRunner.runSchematic('tailwind', { project: 'bar' }, appTree);
118 │       const postCssConfig = JSON.parse(tree.readContent('/projects/bar/.postcssrc.json'));
119 │       expect(postCssConfig.plugins['@tailwindcss/postcss']).toBeDefined();
120 │       expect(postCssConfig.plugins['autoprefixer']).toBeDefined();
121 │     });
122 │ 
123 ▶     it('should update an existing postcss.config.json in the workspace root', async () => {
124 ▶       appTree.create('/postcss.config.json', JSON.stringify({ plugins: { autoprefixer: {} } }));
125 │       const tree = await schematicRunner.runSchematic('tailwind', { project: 'bar' }, appTree);
126 ▶       const postCssConfig = JSON.parse(tree.readContent('/postcss.config.json'));
127 │       expect(postCssConfig.plugins['@tailwindcss/postcss']).toBeDefined();
128 │       expect(postCssConfig.plugins['autoprefixer']).toBeDefined();
129 ▶       expect(tree.exists('/projects/bar/.postcssrc.json')).toBe(false);
130 │     });
131 │   });
132 │ });
```

tailwind の PostCSS の 3 つの it は、どれも設定のファイルが 1 つだけの場合です。2 つが両方ある場合（ビルドとの順の違いが出る場合）は、22.2.7 の 17134ccb77 が it を足しました。

📄 `angular-cli/packages/schematics/angular/ai-config/index_spec.ts` L14–34 （▶ の行: 15, 22, 28–29, 32）

```ts
14 │ describe('AI Config Schematic', () => {
15 ▶   const schematicRunner = new SchematicTestRunner(
16 │     '@schematics/angular',
17 │     require.resolve('../collection.json'),
18 │   );
19 │ 
20 │   const workspaceOptions: WorkspaceOptions = {
21 │     name: 'workspace',
22 ▶     newProjectRoot: 'projects',
23 │     version: '15.0.0',
24 │   };
25 │ 
26 │   let workspaceTree: UnitTestTree;
27 │   function runAiConfigSchematic(tool: ConfigTool[]): Promise<UnitTestTree> {
28 ▶     return schematicRunner.runSchematic<ConfigOptions>('ai-config', { tool }, workspaceTree);
29 ▶   }
30 │ 
31 │   beforeEach(async () => {
32 ▶     workspaceTree = await schematicRunner.runSchematic('workspace', workspaceOptions);
33 │   });
34 │ 
```

📄 `angular-cli/packages/schematics/angular/ai-config/index_spec.ts` L65–89 （▶ の行: 66–69, 71, 80–81, 85–86）

```ts
65 │   it('should create multiple files when multiple tools are selected', async () => {
66 ▶     const tree = await runAiConfigSchematic([
67 ▶       ConfigTool.GeminiCli,
68 ▶       ConfigTool.Vscode,
69 ▶       ConfigTool.Cursor,
70 │     ]);
71 ▶     expect(tree.exists('AGENTS.md')).toBeTruthy();
72 │     expect(tree.exists('.gemini/GEMINI.md')).toBeTruthy();
73 │     expect(tree.exists('.gemini/settings.json')).toBeTruthy();
74 │     expect(tree.exists('.vscode/mcp.json')).toBeTruthy();
75 │     expect(tree.exists('.cursor/mcp.json')).toBeTruthy();
76 │   });
77 │ 
78 │   it('should not create any files if None is selected', async () => {
79 │     const filesCount = workspaceTree.files.length;
80 ▶     const tree = await runAiConfigSchematic([ConfigTool.None]);
81 ▶     expect(tree.files.length).toBe(filesCount);
82 │   });
83 │ 
84 │   it('should create for tool if None and an AI host are selected', async () => {
85 ▶     const tree = await runAiConfigSchematic([ConfigTool.GeminiCli, ConfigTool.None]);
86 ▶     expect(tree.exists('.gemini/GEMINI.md')).toBeTruthy();
87 │     expect(tree.exists('.gemini/settings.json')).toBeTruthy();
88 │   });
89 │ 
```

ai-config は、32 行目で `workspace` の schematic だけを走らせた Tree に対して動かします（アプリは要らない）。66〜70 行目の 3 つのツールの it は、`AGENTS.md` を作る Rule が 2 つできる場合（[第 11 回](11-sgen-workers-ai.md)の 5 節）を通っています。81 行目は「何も増えない」を `files.length` で確かめます。

## 4. 作業木で試したこと

📄 `作業木（44129f66a3）で it を足して直した記録`

```
$ git -C ~/angular-research/angular-cli-fix worktree add <work>/sgen-wt-b 44129f66a3
（app-shell/index_spec.ts に describe('Legacy browser builder') と it を 1 つ足す）
+  describe('Legacy browser builder', () => {
+    beforeEach(async () => {
+      appTree = await schematicRunner.runSchematic('application', appOptions, appTree);
+      const config = JSON.parse(appTree.readContent('/angular.json'));
+      const build = config.projects.bar.architect.build;
+      build.builder = '@angular-devkit/build-angular:browser';
+      build.options = { ...build.options, main: 'projects/bar/src/main.ts', browser: undefined };
+      appTree.overwrite('/angular.json', JSON.stringify(config, undefined, 2));
+    });
+
+    it(`should add 'withAppShell' as the only argument of 'provideServerRendering'`, async () => {
+      const tree = await schematicRunner.runSchematic('app-shell', defaultOptions, appTree);
+      const content = tree.readContent('/projects/bar/src/app/app.config.server.ts');
+      expect(content.replace(/\s/g, '')).toContain('provideServerRendering(withAppShell(AppShell))');
+    });
+  });

$ bazelisk test //packages/schematics/angular:test --nocache_test_results --test_output=errors \
    "--test_arg=--filter=^(App Shell Schematic) "
Failures:
1) App Shell Schematic Legacy browser builder should add 'withAppShell' as the only argument of 'provideServerRendering'
  Message:
    Expected '…constserverConfig:ApplicationConfig={providers:[provideServerRendering(,withAppShell(AppShell))]};…'
    to contain 'provideServerRendering(withAppShell(AppShell))'.
Ran 10 of 864 specs
10 specs, 1 failure

（app-shell/index.ts の 188 行目を直す）
-    recorder.insertLeft(functionCall.end - 1, `, withAppShell(AppShell)`);
+    const separator = functionCall.arguments.length ? ', ' : '';
+    recorder.insertLeft(functionCall.end - 1, `${separator}withAppShell(AppShell)`);

$ bazelisk test //packages/schematics/angular:test --nocache_test_results --test_output=all \
    "--test_arg=--filter=^(App Shell Schematic) "
Ran 10 of 864 specs
10 specs, 0 failures
//packages/schematics/angular:test                                       PASSED in 0.7s

$ git -C ~/angular-research/angular-cli-fix worktree remove --force <work>/sgen-wt-b
```

[第 9 回](09-sgen-app-shell.md)の壊れた行（3 節の閉じ括弧の前への差し込み）を、練習用の作業木（`git worktree add … 44129f66a3`）で確かめました。先に it だけを足すと、記録と同じ `provideServerRendering(,withAppShell(AppShell))` で落ち、差し込む文字列の区切りを引数の数で分けると、`App Shell Schematic` の 10 specs（もとの 9 と足した 1）が通りました。そのあと作業木は消しています。browser builder の NgModule のアプリ（B2）は、server の雛形の側も変える必要があるので、ここでは試していません。

## 5. 開いている issue と、このシリーズの行

2026-11-30 に gh で読んだ angular/angular-cli の開いている issue のうち、label が「area: @schematics/angular」の 26 件から、このシリーズの範囲（作る側の schematic）に当たる 21 件を章に振り分けました。refactor の jasmine-vitest（#34730）、standalone の道具の公開（#24204）、ライブラリのビルド（#17518）、生成された spec の中身（#29399）、#12120 の 5 件は除いています。

> **🧪 DEMO — issue を章で絞る**
>
> ▶ [このデモはサイトで動かせます](https://angular-deep-dive-cyan.vercel.app/chapter/sgen-tests-issues)

ng new とライブラリの issue が多く、どれも 2018〜2023 年の機能の要望です。第 7〜11 回の範囲では、#26517 の「`build` という target の名前の決め打ち」が server・ssr・app-shell・service-worker の 4 つに共通し（どれも `getMainFilePath` と `project.targets.get('build')` を使う）、#30856 の「MCP の設定を作る ng add」は、ai-config が 2026-05 から MCP の設定を作るようになったあとも開いたままです。

## 6. このシリーズで見つけたもの（食い違いと不具合）

第 1〜11 回の記録で確かめた、説明・schema の約束と実装の食い違い、壊れる入力、不具合です。行は 44129f66a3、「main」は origin/main（1e4b0960d8、2026-11-27）と 22.2.x の枝（v22.2.7）で直っているか、「issue」は gh で探した結果です。種類は、利用者に見える振る舞いが約束と違うものを「不具合」、使われない option やコードの残りなど読み手が誤るものを「食い違い」、できないことを「制限」、文言だけのものを「説明」、空白などを「見た目」、spec の書き方を「spec」にしました。A は第 1〜6 回、B は第 7〜11 回で見つけたものです。

> **🧪 DEMO — 食い違いと不具合を絞る**
>
> ▶ [このデモはサイトで動かせます](https://angular-deep-dive-cyan.vercel.app/chapter/sgen-tests-issues)

> [!NOTE]
> **ポイント**
>
> 直ったものの多くは 2026-09〜11 の修正で、main に入ったあと 22.2.x の枝に cherry-pick されて 22.2.7 に入りました（B19〜B26、A16〜A24）。中でも「angular.json の component の既定（`type`・`exportDefault`）を、中から呼ばれた component が受け継ぐ」形が、app-shell（B19）・module（A23）・application（A4）・library（A15）の 4 か所に出ていて、A4 と A15 はまだ直っていません。SchematicTestRunner は angular.json の既定を入れ子の schematic に入れないので、この形は spec では見えず、記録では CLI の `optionTransforms` をまねて再現しました。未修正のもののうち 2 つの不具合（B1・B2）は、browser builder のアプリに app-shell を足す場合で、2025-03 の da6ef626f9 から spec の無いままです。

## 聞かれそうな質問

**Q. 1 つの schematic の spec だけを走らせるには？**

../angular-cli で `pnpm bazel test //packages/schematics/angular:test --test_arg=--filter=^(App Shell Schematic) ` のように、describe の名前で絞ります。全部の spec が 1 つの target なので、数は「Ran N of 863 specs」で確かめます（2 節）。

**Q. spec が全部通っているのに、不具合が見つかったのはなぜですか？**

spec の入力が狭いからです。app-shell の spec は application builder のアプリだけ（3 節の 265 行目の形が無い）、web-worker の spec は 1 つ目のワーカーだけ（66・74 行目）、tailwind の PostCSS の spec は設定が 1 つの場合だけです。ワークスペースの既定を入れ子の schematic に入れる CLI の動きは、SchematicTestRunner では起きません。

**Q. このシリーズで見つけたもののうち、22.2.7 で直っていないものは？**

6 節の表で「origin/main で未修正のものだけ」を選ぶと出ます。不具合では、browser builder の app-shell（B1・B2）、ssr の `allowedHosts` と `prerender`（B3・B4）、NgModule の `imports: [,`（A2）、`--export-default`（A3）、application の既定の type（A4）です。

**Q. schema.json に書いてあるのに使われていない option はありますか？**

service-worker の `target`（B6、2019 年から）と、tailwind の `package`（ng add が渡すが tailwind は読まない、[第 10 回](10-sgen-config.md)の 4 節）です。ssr の対話の質問は 2025-03 に消え、部品の `tty.ts` だけが残っています（B5）。

## 読み終えて

- このシリーズの 22 の schematic の spec は 1 つの target に入っていて、describe の名前で絞ると 337 specs、0 failures。
- spec は application builder の、1 回目の、既定のワークスペースを主に見ていて、browser builder・2 回目・ワークスペースの既定・SSR のアプリで壊れる形は記録で見つかった。
- 見つけたもののうち 2026-09〜11 の修正で 22.2.7 に入ったものが多く、browser builder の app-shell・ssr の `allowedHosts`・service-worker の `target` などは main でも残っている。
- 直すときは、記録で再現した入力をそのまま spec の it にし、先に落ちることを確かめてから直す（4 節）。

---

← 前: [web-worker・service-worker・ai-config の schematic](11-sgen-workers-ai.md)  
次: [standalone への移行の入口：3 つのモードと共通の道具](../migx/01-migx-standalone-modes.md) →
