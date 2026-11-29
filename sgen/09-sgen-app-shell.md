[目次](../README.md) › [ng new と ng generate の schematic を読む：@schematics/angular の作る側](README.md) › 第 9 回 / 全 12 回

# app-shell の schematic

> app-shell/index.ts：router-outlet の検査、server の呼び出し、provideServerRendering への withAppShell の差し込み、AppShell のコンポーネントの生成と 22.2.7 の type の修正、消えた appShell の option と app-shell の target。

angular/angular-cli · 読了 約 10 分 · 発展 · [サイトで読む（デモが動きます）](https://angular-deep-dive-cyan.vercel.app/chapter/sgen-app-shell)

---

この章で分かること: `ng generate app-shell` が、ルートのコンポーネントのテンプレートに `<router-outlet>` があるかを確かめ、[第 7 回の server](07-sgen-server.md)を呼び、サーバーの設定の `provideServerRendering(…)` の呼び出しの閉じ括弧の前に `, withAppShell(AppShell)` を差し込み、最後に `AppShell` のコンポーネントを作る 4 つの Rule の並びです。差し込みが文字の位置で行われるので、古い browser builder のアプリでは壊れた行ができることも、記録で確かめます。

読む対象は angular-cli（44129f66a3）の `packages/schematics/angular/app-shell/` の `index.ts`（218 行）と `schema.json` です。この schematic には `files/` がありません。`withAppShell` が provide するものとビルドでの使われ方は[provideServerRendering の章](../ssrl/01-ssrl-provide.md)、webpack の `app-shell` の builder は[prerender と app-shell の章](../bwp/08-bwp-prerender-appshell.md)です。コンポーネントを作る `component` の schematic の中は[component の章](../cli/15-schematics-component.md)です。

1. [1. ng new の schematic](01-sgen-ng-new.md)
2. [2. アプリを作る schematic](02-sgen-application.md)
3. [3. アプリの雛形](03-sgen-application-files.md)
4. [4. ライブラリを作る schematic](04-sgen-library.md)
5. [5. ng generate の小さな schematic](05-sgen-small-generators.md)
6. [6. NgModule の schematic](06-sgen-module.md)
7. [7. サーバーの入口を足す schematic](07-sgen-server.md)
8. [8. SSR を足す schematic](08-sgen-ssr.md)
9. **9. app-shell の schematic**（この章）
10. [10. 設定を足す schematic](10-sgen-config.md)
11. [11. web-worker・service-worker・ai-config](11-sgen-workers-ai.md)
12. [12. spec と issue](12-sgen-tests-issues.md)

> [!TIP]
> **新卒エンジニアへ**
>
> **app shell** は、ビルドのときに 1 回だけサーバーで描いて `index.html` に埋めておく「外枠」の画面です。JavaScript が読み込まれるまでの間、白い画面の代わりにヘッダーなどが見えます。`<router-outlet>` の中に `AppShell` のコンポーネントを描いた結果が入るので、ルートのコンポーネントに `<router-outlet>` が要ります。

## 1. option は project だけ、Rule は 4 つ

📄 `angular-cli/packages/schematics/angular/app-shell/schema.json` L1–18 （▶ の行: 6, 9, 13）

```json
 1 │ {
 2 │   "$schema": "http://json-schema.org/draft-07/schema",
 3 │   "$id": "SchematicsAngularAppShell",
 4 │   "title": "Angular AppShell Options Schema",
 5 │   "type": "object",
 6 ▶   "description": "Configures your project to generate an app-shell during build time.",
 7 │   "additionalProperties": false,
 8 │   "properties": {
 9 ▶     "project": {
10 │       "type": "string",
11 │       "description": "The name of the project where the app-shell should be generated.",
12 │       "$default": {
13 ▶         "$source": "projectName"
14 │       }
15 │     }
16 │   },
17 │   "required": ["project"]
18 │ }
```

📄 `angular-cli/packages/schematics/angular/app-shell/index.ts` L199–218 （▶ の行: 201–202, 205–210, 212）

```ts
199 │ const appShellSchematic: RuleFactory<AppShellOptions> = createProjectSchematic(
200 │   async (options, { tree }) => {
201 ▶     const browserEntryPoint = await getMainFilePath(tree, options.project);
202 ▶     const isStandalone = isStandaloneApp(tree, browserEntryPoint);
203 │ 
204 │     return chain([
205 ▶       validateProject(browserEntryPoint),
206 ▶       schematic('server', options),
207 ▶       addServerRoutingConfig(options, isStandalone),
208 ▶       schematic('component', {
209 ▶         name: 'app-shell',
210 ▶         module: 'app.module.server.ts',
211 │         project: options.project,
212 ▶         standalone: isStandalone,
213 │       }),
214 │     ]);
215 │   },
216 │ );
217 │ 
218 │ export default appShellSchematic;
```

1. **205 行目：検査**

   ルートのコンポーネントに `<router-outlet>` が無ければ例外です（2 節）。
2. **206 行目：server を呼ぶ**

   app-shell の options（`project` だけ）をそのまま渡します。server が既に足してあれば[第 7 回](07-sgen-server.md)の 1 節の `noop()` です。**ssr は呼びません**。ssr が無いアプリでは、server が `outputMode: 'static'` を書きます。
3. **207 行目：withAppShell を差し込む**

   server が作った（か、前からある）`app.config.server.ts` か `AppServerModule` のファイルを書き換えます（3 節）。
4. **208〜213 行目：コンポーネントを作る**

   名前は `app-shell`、NgModule のアプリなら `module: 'app.module.server.ts'` の declarations に足します。standalone のアプリでは `module` は使われません（[component の章](../cli/15-schematics-component.md)）。

schema.json の 6 行目の説明は「ビルドのときに app-shell を生成するように設定する」で、option は 9 行目の `project` だけです。angular.json の `appShell` の option や webpack の `app-shell` の target を足すことは、44129f66a3 ではもうしません（4 節の履歴）。

## 2. router-outlet の検査：ルートのコンポーネントを探してテンプレートを読む

📄 `angular-cli/packages/schematics/angular/app-shell/index.ts` L123–153 （▶ の行: 125, 127–130, 132, 140, 143–146）

```ts
123 │ function validateProject(mainPath: string): Rule {
124 │   return (host: Tree) => {
125 ▶     const routerOutletCheckRegex = /<router-outlet.*?>([\s\S]*?)(?:<\/router-outlet>)?/;
126 │ 
127 ▶     const componentPath = getBootstrapComponentPath(host, mainPath);
128 ▶     const tmpl = getComponentTemplateInfo(host, componentPath);
129 ▶     const template = getComponentTemplate(host, componentPath, tmpl);
130 ▶     if (!routerOutletCheckRegex.test(template)) {
131 │       throw new SchematicsException(
132 ▶         `Prerequisite for application shell is to define a router-outlet in your root component.`,
133 │       );
134 │     }
135 │   };
136 │ }
137 │ 
138 │ function getMetadataProperty(metadata: ts.Node, propertyName: string): ts.PropertyAssignment {
139 │   const properties = (metadata as ts.ObjectLiteralExpression).properties;
140 ▶   const property = properties.filter(ts.isPropertyAssignment).filter((prop) => {
141 │     const name = prop.name;
142 │     switch (name.kind) {
143 ▶       case ts.SyntaxKind.Identifier:
144 ▶         return name.getText() === propertyName;
145 ▶       case ts.SyntaxKind.StringLiteral:
146 ▶         return name.text === propertyName;
147 │     }
148 │ 
149 │     return false;
150 │   })[0];
151 │ 
152 │   return property;
153 │ }
```

125 行目の正規表現は `<router-outlet` から最初の `>` までに当たればよく、`([\s\S]*?)` と閉じタグの部分は `test` の結果を変えません。テンプレートを HTML として読んでいるわけではないので、**コメントの中の `<!-- <router-outlet /> -->` でも通ります**（記録の「コメントの中にだけある」は例外にならず、ファイルが作られました）。138〜153 行目の `getMetadataProperty` は、`template:` と `'template':` の両方の書き方のキーを探します。

📄 `angular-cli/packages/schematics/angular/app-shell/index.ts` L85–120 （▶ の行: 90, 92–93, 98, 101, 103, 108–111, 117, 119）

```ts
 85 │ function getBootstrapComponentPath(host: Tree, mainPath: string): string {
 86 │   let bootstrappingFilePath: string;
 87 │   let bootstrappingSource: ts.SourceFile;
 88 │   let componentName: string;
 89 │ 
 90 ▶   if (isStandaloneApp(host, mainPath)) {
 91 │     // Standalone Application
 92 ▶     const bootstrapCall = findBootstrapApplicationCall(host, mainPath);
 93 ▶     componentName = bootstrapCall.arguments[0].getText();
 94 │     bootstrappingFilePath = mainPath;
 95 │     bootstrappingSource = getSourceFile(host, mainPath);
 96 │   } else {
 97 │     // NgModule Application
 98 ▶     const modulePath = getAppModulePath(host, mainPath);
 99 │     const moduleSource = getSourceFile(host, modulePath);
100 │     const metadataNode = getDecoratorMetadata(moduleSource, 'NgModule', '@angular/core')[0];
101 ▶     const bootstrapProperty = getMetadataProperty(metadataNode, 'bootstrap');
102 │     const arrLiteral = bootstrapProperty.initializer as ts.ArrayLiteralExpression;
103 ▶     componentName = arrLiteral.elements[0].getText();
104 │     bootstrappingSource = moduleSource;
105 │     bootstrappingFilePath = modulePath;
106 │   }
107 │ 
108 ▶   const componentRelativeFilePath = getSourceNodes(bootstrappingSource)
109 ▶     .filter(ts.isImportDeclaration)
110 ▶     .filter((imp) => {
111 ▶       return findNode(imp, ts.SyntaxKind.Identifier, componentName);
112 │     })
113 │     .map((imp) => {
114 │       const pathStringLiteral = imp.moduleSpecifier as ts.StringLiteral;
115 │ 
116 │       return pathStringLiteral.text;
117 ▶     })[0];
118 │ 
119 ▶   return join(dirname(bootstrappingFilePath), componentRelativeFilePath + '.ts');
120 │ }
```

1. **90〜95 行目：standalone**

   `main.ts` の `bootstrapApplication(App, …)` の 1 つ目の引数の文字列（`App`）が名前で、探す import は `main.ts` の中です。
2. **97〜105 行目：NgModule**

   `bootstrapModule` に渡した NgModule のファイルを開き、`bootstrap: [App]` の 1 つ目を名前にします。
3. **108〜119 行目：import からファイルを決める**

   その名前を含む import 文の 1 つ目のパス（`./app/app`）に `.ts` を付けます。

📄 `angular-cli/packages/schematics/angular/app-shell/index.ts` L53–83 （▶ の行: 60, 63–64, 71–74, 76, 78–79）

```ts
53 │ interface TemplateInfo {
54 │   templateProp?: ts.PropertyAssignment;
55 │   templateUrlProp?: ts.PropertyAssignment;
56 │ }
57 │ 
58 │ function getComponentTemplateInfo(host: Tree, componentPath: string): TemplateInfo {
59 │   const compSource = getSourceFile(host, componentPath);
60 ▶   const compMetadata = getDecoratorMetadata(compSource, 'Component', '@angular/core')[0];
61 │ 
62 │   return {
63 ▶     templateProp: getMetadataProperty(compMetadata, 'template'),
64 ▶     templateUrlProp: getMetadataProperty(compMetadata, 'templateUrl'),
65 │   };
66 │ }
67 │ 
68 │ function getComponentTemplate(host: Tree, compPath: string, tmplInfo: TemplateInfo): string {
69 │   let template = '';
70 │ 
71 ▶   if (tmplInfo.templateProp) {
72 ▶     template = tmplInfo.templateProp.getFullText();
73 ▶   } else if (tmplInfo.templateUrlProp) {
74 ▶     const templateUrl = (tmplInfo.templateUrlProp.initializer as ts.StringLiteral).text;
75 │     const dir = dirname(compPath);
76 ▶     const templatePath = join(dir, templateUrl);
77 │     try {
78 ▶       template = host.readText(templatePath);
79 ▶     } catch {}
80 │   }
81 │ 
82 │   return template;
83 │ }
```

60 行目でファイルの 1 つ目の `@Component` を読みます。インラインの `template` なら 72 行目でプロパティの文字列全体を、`templateUrl` なら 76〜78 行目でそのファイルを読みます。79 行目、読めなければ例外を握りつぶして空文字のままにするので、テンプレートのファイルが無いときは「router-outlet が無い」という 132 行目の文で止まります。

## 3. withAppShell を差し込む：閉じ括弧の 1 文字前に書く

📄 `angular-cli/packages/schematics/angular/app-shell/index.ts` L155–170 （▶ の行: 160, 163–165, 167–168）

```ts
155 │ function addServerRoutingConfig(options: AppShellOptions, isStandalone: boolean): Rule {
156 │   return async (host: Tree) => {
157 │     const workspace = await getWorkspace(host);
158 │     const project = workspace.projects.get(options.project);
159 │     if (!project) {
160 ▶       throw new SchematicsException(`Project name "${options.project}" doesn't not exist.`);
161 │     }
162 │ 
163 ▶     const configFilePath = isStandalone
164 ▶       ? join(project.sourceRoot ?? 'src', 'app/app.config.server.ts')
165 ▶       : getServerModulePath(host, project.sourceRoot || 'src', 'main.server.ts');
166 │ 
167 ▶     if (!configFilePath || !host.exists(configFilePath)) {
168 ▶       throw new SchematicsException(`Cannot find "${configFilePath}".`);
169 │     }
170 │ 
```

📄 `angular-cli/packages/schematics/angular/app-shell/index.ts` L33–51 （▶ の行: 41, 43, 47–48）

```ts
33 │ function getSourceFile(host: Tree, path: string): ts.SourceFile {
34 │   const content = host.readText(path);
35 │   const source = ts.createSourceFile(path, content, ts.ScriptTarget.Latest, true);
36 │ 
37 │   return source;
38 │ }
39 │ 
40 │ function getServerModulePath(host: Tree, sourceRoot: string, mainPath: string): string | null {
41 ▶   const mainSource = getSourceFile(host, join(sourceRoot, mainPath));
42 │   const allNodes = getSourceNodes(mainSource);
43 ▶   const expNode = allNodes.find((node) => ts.isExportDeclaration(node));
44 │   if (!expNode) {
45 │     return null;
46 │   }
47 ▶   const relativePath = expNode.moduleSpecifier as ts.StringLiteral;
48 ▶   const modulePath = join(sourceRoot, `${relativePath.text}.ts`);
49 │ 
50 │   return modulePath;
51 │ }
```

書き換えるファイルは、standalone なら 164 行目の決め打ちの `src/app/app.config.server.ts`、NgModule なら 165 行目で `main.server.ts` の 1 つ目の `export … from '…'`（43 行目）のパスに `.ts` を付けたものです。160 行目の文は「doesn't not exist」のままで、[次の回](10-sgen-config.md)の environments では 22.2.7 で「does not exist」に直りましたが、この行と config の 2 か所は main（1e4b0960d8）でも同じ文です。

📄 `angular-cli/packages/schematics/angular/app-shell/index.ts` L171–197 （▶ の行: 172, 177–178, 181, 183, 187–188, 190–192, 195）

```ts
171 │     const configSourceFile = getSourceFile(host, configFilePath);
172 ▶     const functionCall = findNodes(
173 │       configSourceFile,
174 │       ts.isCallExpression,
175 │       /** max */ undefined,
176 │       /** recursive */ true,
177 ▶     ).find(
178 ▶       (n) => ts.isIdentifier(n.expression) && n.expression.getText() === 'provideServerRendering',
179 │     );
180 │ 
181 ▶     if (!functionCall) {
182 │       throw new SchematicsException(
183 ▶         `Cannot find the "provideServerRendering" function call in "${configFilePath}".`,
184 │       );
185 │     }
186 │ 
187 ▶     const recorder = host.beginUpdate(configFilePath);
188 ▶     recorder.insertLeft(functionCall.end - 1, `, withAppShell(AppShell)`);
189 │ 
190 ▶     applyToUpdateRecorder(recorder, [
191 ▶       insertImport(configSourceFile, configFilePath, 'withAppShell', '@angular/ssr'),
192 ▶       insertImport(configSourceFile, configFilePath, 'AppShell', './app-shell/app-shell'),
193 │     ]);
194 │ 
195 ▶     host.commitUpdate(recorder);
196 │   };
197 │ }
```

1. **172〜179 行目：provideServerRendering の呼び出しを探す**

   ファイルの中のすべての呼び出し式から、名前が `provideServerRendering` の 1 つ目を取ります。無ければ 181〜185 行目で例外です。
2. **188 行目：閉じ括弧の前に文字を足す**

   `functionCall.end - 1` は呼び出し式の最後の文字、つまり `)` の位置です。その左に `, withAppShell(AppShell)` を入れるので、`provideServerRendering(withRoutes(serverRoutes))` は `provideServerRendering(withRoutes(serverRoutes), withAppShell(AppShell))` になります。
3. **190〜193 行目：2 つの import**

   `withAppShell` を `@angular/ssr` から、`AppShell` を決め打ちの `'./app-shell/app-shell'` から import します。このパスは 1 節の 208 行目で作るコンポーネントのファイルと一致していなければなりません。

> [!WARNING]
> **ハマりどころ**
>
> 188 行目は「引数が 1 つ以上ある」ことを前提にしています。[第 7 回](07-sgen-server.md)の 4 節で見たとおり、browser builder の standalone の雛形は `provideServerRendering()` を引数なしで書くので、差し込んだ結果は **`provideServerRendering(, withAppShell(AppShell))`** です。記録では TypeScript の `transpileModule` が 8 行目に「Argument expression expected.」を返しました。browser builder の NgModule の雛形には `provideServerRendering` が無いので、181〜185 行目の例外で止まります。どちらも spec に it がなく、main（1e4b0960d8）でも同じ行です。

## 4. コンポーネントの名前を固定する：22.2.7 の修正と、消えた古い形

📄 `この schematic の行を入れた・消した・直したコミット（../angular-cli で）`

```
$ git log -L 199,218:packages/schematics/angular/app-shell/index.ts --oneline 44129f66a3 | grep -v refactor
da6ef626f9 fix(@schematics/angular): ensure app-shell schematic consistently uses `withAppShell`   # 2025-03-19
   （webpack の道で server のルートに shell を足していた addServerRoutes・addStandaloneServerRoute を消し、
    どちらの builder でも addServerRoutingConfig を通すようにした。app-shell/index.ts の 138 行が消えた）
18e13e2cee feat(@schematics/angular): remove `--server-routing` option                         # 2025-03-13
   （configurations.production.appShell = true を書く addAppShellConfigToWorkspace を消した）
b2e2be052f refactor(@angular/ssr): remove `RenderMode.AppShell` in favor of new configuration option  # 2024-11-08
43cd4584f5 fix(@schematics/angular): enable opt-in for new `@angular/ssr` feature                  # 2024-10-25
292a4b7c2f feat(@schematics/angular): update app-shell and ssr schematics to adopt new Server Rendering API  # 2024-10-09
   （webpack の app-shell の target、builder: Builders.AppShell を足す処理を消した）

$ git show e9ae950364 -- packages/schematics/angular/app-shell/index.ts   # 2026-10-27、22.2.7 から（main は 0be52a8834）
         standalone: isStandalone,
+        // The `AppShell` import added above expects the default file path and a named export, so
+        // the component must not inherit a `type`, `flat` or `exportDefault` from the workspace.
+        type: '',
+        flat: false,
+        exportDefault: false,
       }),
```

44129f66a3 の 208〜213 行目は `type`・`flat`・`exportDefault` を渡していません。ng generate の CLI は、angular.json の `schematics` に書いた既定値を、中から呼ばれた schematic にも入れます（[component の章](../cli/15-schematics-component.md)の 3 節の `optionTransforms`）。v20 に ng update したワークスペースには `"@schematics/angular:component": { "type": "component" }` が書かれるので、そこで app-shell を足すと `app-shell.component.ts`（クラス名は `AppShellComponent`）ができ、3 節の 192 行目の `'./app-shell/app-shell'` の `AppShell` は見つかりません。22.2.7 の e9ae950364 は、この 3 つを空・`false` に固定しました。記録の「既定 type: "component"」の 2 つの場合が、その前と後です。

上の履歴のとおり、webpack の `app-shell` の target は 292a4b7c2f（2024-10-09）で、application builder の `configurations.production.appShell = true` は 18e13e2cee（2025-03-13）で書かなくなり、da6ef626f9（2025-03-19）で webpack の道も 3 節の差し込みを通るようになりました。3 節の注意の壊れた行は、この最後のコミットから出るようになったものです。

## 5. 記録：ssr の有無・builder・既定値で app-shell を足す

> **🧪 DEMO — app-shell の Rule の並び（記録）**
>
> 記録のスクリプト（`rec-app-shell.cjs`）が、@schematics/angular 22.2.7 を Node v24.22.1 で動かしたものです。`SchematicTestRunner` で `workspace` → `application` を作り、場合ごとに書き換えてから `app-shell` を走らせました。「44129f66a3 の形」は、npm の 22.2.7 の複製の `app-shell/index.js` だけを、44129f66a3 の `app-shell/index.ts` を TypeScript で CommonJS にしたものに差し替えて走らせた場合です（`make-44129.cjs`。22.2.7 との差は 4 節の 5 行だけ）。「既定 type」の 2 つは、CLI の `optionTransforms` と同じく、angular.json の既定値 `{ type: 'component' }` を中から呼ばれる `component` にも入れる transform を runner に足しました。作られた `.ts` は `transpileModule` で構文だけ確かめています。
>
> `app-shell` を option `{"project":"demo"}` で走らせた記録（22.2.7）。作られたファイル 7・書き換えられたファイル 4・予約された task 1。
>
> ▶ [このデモはサイトで動かせます](https://angular-deep-dive-cyan.vercel.app/chapter/sgen-app-shell)

記録から読めることです。

- **ssr が無いとき**: server の 3 つのファイル・angular.json の `server` と `outputMode: "static"`・依存 3 つに、`app-shell/` の 4 つのファイルが加わり、`app.config.server.ts` は作られた時点で `withAppShell` 入りです。
- **ssr の後**: server は `noop()` なので、書き換えは `app.config.server.ts` の 3 行（import の書き換え・import の追加・呼び出し）と、`app-shell/` の 4 つのファイルだけでした。task もありません。
- **NgModule**: `AppServerModule` の `providers` に `withAppShell`、`declarations` に `AppShell` が入りました。
- **browser builder**: standalone は構文エラーの行、NgModule は例外。**router-outlet なし**は例外で、Tree は書き出されません。

## テストと直し方

| spec | describe / it（行） | 固めているもの |
| --- | --- | --- |
| `app-shell/index_spec.ts` | `non standalone application`（43）: router-outlet の検査（52）・server を足す（64）・RouterModule が既にある（70）・server が先にある（81）・コンポーネント（87） | 2 節、1 節の 206・208 行目 |
| `standalone application`（95）: router-outlet の検査（100）・コンポーネント（117）・`withAppShell` の差し込み（125）・`AppShell` の import（133） | 3 節の 188〜193 行目 |   |

📄 `走らせたコマンドと結果`

```
$ cd ~/angular-research/angular-cli   # 44129f66a3、読むだけ
$ pnpm bazel test //packages/schematics/angular:test --nocache_test_results --test_output=all \
    "--test_arg=--filter=^(App Shell Schematic) "
9 specs, 0 failures
//packages/schematics/angular:test                                       PASSED in 0.7s
```

`App Shell Schematic` で絞ると 9 specs で、`it(` の数と合います。spec の準備はどちらも application builder のアプリで、browser builder の describe はありません。e9ae950364 も spec を足していません。直すとしたら、次の場所になります。

- **188 行目**: `functionCall.arguments.length` が 0 なら `withAppShell(AppShell)` だけを入れる（先頭の `, ` を付けない）形です。spec は `index_spec.ts` に `Legacy browser builder` の describe を作り（準備は server の spec の `convertBuilderToLegacyBrowser`、server/index\_spec.ts の 265 行目と同じ）、`provideServerRendering(withAppShell(AppShell))` になるかを見る it を足します。
- 作業木（44129f66a3）で上の it を先に足すと「Expected '…provideServerRendering(,withAppShell(AppShell))…' to contain 'provideServerRendering(withAppShell(AppShell))'」で落ち、188 行目を `functionCall.arguments.length ? ', ' : ''` で分けると `App Shell Schematic` の 10 specs が通りました（差分は[第 12 回](12-sgen-tests-issues.md)の 4 節）。
- **NgModule の browser builder**: server の webpack の雛形（`ServerModule` だけ）に `provideServerRendering` が無いので、181 行目の例外を避けるには、雛形に `providers` を足すか、ここで `providers` を作る処理が要ります。
- **160 行目の文**: 「does not exist」にする。environments の修正（3a549925e2）と同じ直し方です。
- **125 行目**: コメントを除いてから探すなら、テンプレートの文字列から `<!--` 〜 `-->` を消して `test` する形です。spec は `should ensure the client app has a router-outlet`（spec の 52・100 行目）の隣に置けます。

## 聞かれそうな質問

**Q. app-shell は ssr も足しますか？**

足しません。206 行目で呼ぶのは server だけで、ssr が無いアプリでは `outputMode: 'static'` のまま、`server.ts` も作られません（記録の「ssr なし」）。ssr の後に走らせると、server は何もせず、設定の 1 行とコンポーネントだけが増えます。

**Q. どうやって withAppShell を足していますか？AST を組み立てていますか？**

AST は「`provideServerRendering` の呼び出しがどこで終わるか」を知るためだけに使い、188 行目で `end - 1` の位置に文字列を足しています。そのため引数の無い呼び出しでは先頭に `, ` が残ります。

**Q. router-outlet が無いとどうなりますか？**

130〜134 行目の例外「Prerequisite for application shell is to define a router-outlet in your root component.」で止まり、server も呼ばれません（205 行目が chain の 1 つ目）。ただし 125 行目の検査は文字列の検索なので、コメントの中の `<router-outlet>` でも通ります。

**Q. angular.json の appShell の option はどこで書かれますか？**

44129f66a3 では書かれません。`configurations.production.appShell = true` を書く関数は 18e13e2cee（2025-03-13）で消え、今は `app.config.server.ts` の `withAppShell` だけでビルドが app shell を描きます（[provideServerRendering の章](../ssrl/01-ssrl-provide.md)）。

## 読み終えて

- app-shell は「検査 → server → `withAppShell` の差し込み → コンポーネント」の 4 つの Rule で、option は `project` だけ。
- router-outlet の検査は 125 行目の正規表現で、テンプレートを HTML として読んではいない。
- `withAppShell` は閉じ括弧の前に文字で足すので、引数なしの `provideServerRendering()`（browser builder の雛形）では構文エラーの行になる。
- コンポーネントのファイル名は import のパスと一致していないといけないので、22.2.7 で `type`・`flat`・`exportDefault` を固定した。

---

← 前: [SSR を足す schematic：ssr](08-sgen-ssr.md)  
次: [設定を足す schematic：config・environments・tailwind・vitest-browser](10-sgen-config.md) →
