[目次](../README.md) › [ng new と ng generate の schematic を読む：@schematics/angular の作る側](README.md) › 第 5 回 / 全 12 回

# ng generate の小さな schematic：directive・pipe・service・guard ほか

> directive・pipe・service・guard・interceptor・resolver・class・enum・interface：自分で名前を整えてから generateFromFiles を呼ぶ形と、generateFromFiles に任せるだけの形、関数型の guard・interceptor・resolver の雛形、型と接尾辞の付け方。

angular/angular-cli · 読了 約 12 分 · 基礎 · [サイトで読む（デモが動きます）](https://angular-deep-dive-cyan.vercel.app/chapter/sgen-small-generators)

---

この章で分かること：`ng g directive`・`pipe`・`service`・`guard`・`interceptor`・`resolver`・`class`・`enum`・`interface` の 9 つが、名前からファイル名・クラス名・セレクタをどう作り、`--type`・`--type-separator`・`--functional`・`--implements`・`--injectable` で雛形のどの行が変わるかです。名前（大文字・ハイフン・パス付き・接尾辞付き）と option を 42 通り変えた本物の記録で、表にして確かめます。

読む対象は angular-cli（44129f66a3）の `packages/schematics/angular/` の 9 つのフォルダの `index.ts`・`schema.json`・雛形です。9 つ全部が最後に呼ぶ共通の規則 `generateFromFiles`（`type` が空のときファイル名の `..` を潰す所を含む）は[sca-dependency](../sca/03-sca-dependency.md)の 7 節、名前を path と name に分ける `parseName` と NgModule に足す `addDeclarationToNgModule` は[schematics-component](../cli/15-schematics-component.md)の 4 節と 7 節で読んだので、ここでは結果だけを使います。

1. [1. ng new の schematic](01-sgen-ng-new.md)
2. [2. アプリを作る schematic](02-sgen-application.md)
3. [3. アプリの雛形](03-sgen-application-files.md)
4. [4. ライブラリを作る schematic](04-sgen-library.md)
5. **5. ng generate の小さな schematic**（この章）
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
> 記録は npm の `@schematics/angular` 22.2.7 です。9 つの `index.ts` は 44129f66a3 と同じで、違いは `class` の spec の雛形 1 行（4 節）、8 つの `schema.json` の `name` の説明文（2 節）、`utility/add-declaration-to-ng-module.ts` の 1 か所（2 節の最後）です。

## 1. 2 つの形：自分で名前を整えるか、generateFromFiles に任せるか

| schematic | index.ts の行数 | 自分ですること | 雛形のフォルダ |
| --- | --- | --- | --- |
| directive | 62 | path・セレクタ・クラス名・NgModule への宣言 | `files` |
| pipe | 38 | path・NgModule への宣言 | `files` |
| service | 39 | path・クラス名 | `files` |
| guard | 58 | `implements` の検査と、import の文字列を組む | `type-files` か `implements-files` |
| interceptor・resolver | 17 | フォルダを選ぶだけ | `functional-files` か `class-files` |
| class・enum・interface | 15 | 何もしない（`generateFromFiles(options)` だけ） | `files` |

どの形でも、ファイルを作るのは `generateFromFiles` です。path が無ければ既定の置き場（`src/app`）、`flat` の既定は真、`type` が無ければ空文字にし、`parseName` で `shared/highlight` を path と name に分け、`validateClassName(classify(name))` で検査してから雛形を当てます。自分で名前を整える 3 つ（directive・pipe・service）は、`generateFromFiles` より前に同じ `parseName` と検査をもう一度しています。

## 2. directive・pipe・service：自分で名前を整える 3 つ

### directive：セレクタとクラス名

📄 `angular-cli/packages/schematics/angular/directive/index.ts` L19–47 （▶ の行: 20–24, 27, 33, 36–37, 40, 42–46）

```ts
19 │ function buildSelector(options: DirectiveOptions, projectPrefix: string) {
20 ▶   let selector = options.name;
21 ▶   if (options.prefix) {
22 ▶     selector = `${options.prefix}-${selector}`;
23 ▶   } else if (options.prefix === undefined && projectPrefix) {
24 ▶     selector = `${projectPrefix}-${selector}`;
25 │   }
26 │ 
27 ▶   return strings.camelize(selector);
28 │ }
29 │ 
30 │ const directiveSchematic: RuleFactory<DirectiveOptions> = createProjectSchematic(
31 │   (options, { project, tree }) => {
32 │     if (options.path === undefined) {
33 ▶       options.path = buildDefaultPath(project);
34 │     }
35 │ 
36 ▶     options.module = findModuleFromOptions(tree, options);
37 ▶     const parsedPath = parseName(options.path, options.name);
38 │     options.name = parsedPath.name;
39 │     options.path = parsedPath.path;
40 ▶     options.selector = options.selector || buildSelector(options, project.prefix || '');
41 │ 
42 ▶     validateHtmlSelector(options.selector);
43 ▶     const classifiedName =
44 ▶       strings.classify(options.name) +
45 ▶       (options.addTypeToClassName && options.type ? strings.classify(options.type) : '');
46 ▶     validateClassName(classifiedName);
47 │ 
```

📄 `angular-cli/packages/schematics/angular/directive/index.ts` L48–62 （▶ の行: 49–50, 52, 54, 56）

```ts
48 │     return chain([
49 ▶       addDeclarationToNgModule({
50 ▶         type: 'directive',
51 │ 
52 ▶         ...options,
53 │       }),
54 ▶       generateFromFiles({
55 │         ...options,
56 ▶         classifiedName,
57 │       }),
58 │     ]);
59 │   },
60 │ );
61 │ 
62 │ export default directiveSchematic;
```

1. **21〜25 行目 接頭辞**

   `--prefix` があればそれ、`undefined` ならプロジェクトの `prefix`（`app`）。`--prefix=""` は 21 行目でも 23 行目でも偽なので、接頭辞を付けません。
2. **27 行目 camelize**

   `app-high-light` を `appHighLight` にします。属性セレクタとして `[appHighLight]` になるのは雛形の 4 行目です。
3. **43〜45 行目 クラス名**

   `classify(name)` に、`addTypeToClassName`（既定 true）かつ `type` があるときだけ `classify(type)` を足します。`type` に既定値は無いので、何も書かなければ `Highlight`。
4. **49〜53 行目 NgModule**

   `addDeclarationToNgModule` は、`standalone`（既定 true）のときと `skipImport` のときは何もしません。

📄 `angular-cli/packages/schematics/angular/directive/files/__name@dasherize__.__type@dasherize__.ts.template` L1–8 （▶ の行: 4–5, 7）

```
1 │ import { Directive } from '@angular/core';
2 │ 
3 │ @Directive({
4 ▶   selector: '[<%= selector %>]',<% if (!standalone) { %>
5 ▶   standalone: false,<% } %>
6 │ })
7 ▶ export class <%= classifiedName %> {
8 │ }
```

📄 `angular-cli/packages/schematics/angular/directive/files/__name@dasherize__.__type@dasherize__.spec.ts.template` L1–8 （▶ の行: 1）

```
1 ▶ import { <%= classifiedName %> } from './<%= dasherize(name) %><%= type ? '.' + dasherize(type) : '' %>';
2 │ 
3 │ describe('<%= classifiedName %>', () => {
4 │   it('should create an instance', () => {
5 │     const directive = new <%= classifiedName %>();
6 │     expect(directive).toBeTruthy();
7 │   });
8 │ });
```

📄 `angular-cli/packages/schematics/angular/directive/schema.json` L9–17 （▶ の行: 11）

```json
 9 │     "name": {
10 │       "type": "string",
11 ▶       "description": "The name for the new directive. This will be used to create the directive's class and spec files (e.g., `my-directive.directive.ts` and `my-directive.directive.spec.ts`).",
12 │       "$default": {
13 │         "$source": "argv",
14 │         "index": 0
15 │       },
16 │       "x-prompt": "What name would you like to use for the directive?"
17 │     },
```

📄 `angular-cli/packages/schematics/angular/directive/schema.json` L84–92 （▶ の行: 86, 90）

```json
84 │     "type": {
85 │       "type": "string",
86 ▶       "description": "Append a custom type to the directive's filename. For example, if you set the type to `directive`, the file will be named `example.directive.ts`."
87 │     },
88 │     "addTypeToClassName": {
89 │       "type": "boolean",
90 ▶       "default": true,
91 │       "description": "When true, the 'type' option will be appended to the generated class name. When false, only the file name will include the type."
92 │     }
```

spec の雛形の 1 行目は、ファイル名と同じ `type ? '.' + dasherize(type) : ''` で import のパスを作ります。`schema.json` の 11 行目は例に `my-directive.directive.ts` を挙げますが、`type` の既定が無いので実際は `my-directive.ts` です（記録の `directive highlight` は `highlight.ts`）。この説明文は main の 452019db8b（2026-10-18）で `my-directive.ts` に直りました。同じコミットは enum・guard・interceptor・interface・pipe・resolver・service の `name` の説明の例も、実際にできるファイル名に直しています。

名前に `.directive` を書くと（記録の `directive highlight.directive`）、`classify` が `.` の前後をつなげて `HighlightDirective` になり、セレクタも `[appHighlightDirective]` です。`--type=directive` なら同じファイル名でセレクタは `[appHighlight]` のままです。NgModule のアプリで `--type=directive --add-type-to-class-name=false` にすると、クラスは `Highlight` です。44129f66a3 の `add-declaration-to-ng-module.ts` は宣言の名前に必ず `classify(type)` を足していたので、記録の「（44129f66a3）」の回は `app-module.ts` に `HighlightDirective` を import して宣言し、壊れていました（main の b9163f3a55、2026-10-20、Fixes #34447。22.2.7 の回は `Highlight`）。

### pipe：区切りと Pipe の接尾辞

📄 `angular-cli/packages/schematics/angular/pipe/index.ts` L19–38 （▶ の行: 21–23, 26, 29–30, 33）

```ts
19 │ const pipeSchematic: RuleFactory<PipeOptions> = createProjectSchematic(
20 │   async (options, { tree }) => {
21 ▶     options.path ??= await createDefaultPath(tree, options.project);
22 ▶     options.module = findModuleFromOptions(tree, options);
23 ▶     const parsedPath = parseName(options.path, options.name);
24 │     options.name = parsedPath.name;
25 │     options.path = parsedPath.path;
26 ▶     validateClassName(strings.classify(options.name));
27 │ 
28 │     return chain([
29 ▶       addDeclarationToNgModule({
30 ▶         type: 'pipe',
31 │         ...options,
32 │       }),
33 ▶       generateFromFiles(options),
34 │     ]);
35 │   },
36 │ );
37 │ 
38 │ export default pipeSchematic;
```

📄 `angular-cli/packages/schematics/angular/pipe/files/__name@dasherize____typeSeparator__pipe.ts.template` L1–11 （▶ の行: 4–5, 7）

```
 1 │ import { Pipe, PipeTransform } from '@angular/core';
 2 │ 
 3 │ @Pipe({
 4 ▶   name: '<%= camelize(name) %>',<% if (!standalone) { %>
 5 ▶   standalone: false,<% } %>
 6 │ })
 7 ▶ export class <%= classify(name) %>Pipe implements PipeTransform {
 8 │   transform(value: unknown, ...args: unknown[]): unknown {
 9 │     return null;
10 │   }
11 │ }
```

pipe には `type` も `addTypeToClassName` もなく、ファイル名は `__name@dasherize____typeSeparator__pipe`（既定 `price-tag-pipe.ts`、`--type-separator=.` で `price-tag.pipe.ts`）、クラスは 7 行目で必ず `<Classify>Pipe`、テンプレートの名前は 4 行目で `camelize(name)` です。名前に `-pipe` を書くと、記録のとおり `price-tag-pipe-pipe.ts` と `PriceTagPipePipe` になります。26 行目の検査は接尾辞を付ける前の `classify(name)` です。

### service：@Service と @Injectable

📄 `angular-cli/packages/schematics/angular/service/index.ts` L17–39 （▶ の行: 19–20, 23, 27–29, 32, 34）

```ts
17 │ const serviceSchematic: RuleFactory<ServiceOptions> = createProjectSchematic(
18 │   (options, { project, tree }) => {
19 ▶     if (options.path === undefined) {
20 ▶       options.path = buildDefaultPath(project);
21 │     }
22 │ 
23 ▶     const parsedPath = parseName(options.path, options.name);
24 │     options.name = parsedPath.name;
25 │     options.path = parsedPath.path;
26 │ 
27 ▶     const classifiedName =
28 ▶       strings.classify(options.name) +
29 ▶       (options.addTypeToClassName && options.type ? strings.classify(options.type) : '');
30 │     validateClassName(classifiedName);
31 │ 
32 ▶     return generateFromFiles({
33 │       ...options,
34 ▶       classifiedName,
35 │     });
36 │   },
37 │ );
38 │ 
39 │ export default serviceSchematic;
```

📄 `angular-cli/packages/schematics/angular/service/files/__name@dasherize__.__type@dasherize__.ts.template` L1–7 （▶ の行: 1, 3–6）

```
1 ▶ import { <%= injectable ? 'Injectable' : 'Service' %> } from '@angular/core';
2 │ 
3 ▶ <% if (injectable) { %>@Injectable({
4 ▶   providedIn: 'root',
5 ▶ })<% } else { %>@Service()<% } %>
6 ▶ export class <%= classifiedName %> {
7 │ }
```

📄 `angular-cli/packages/schematics/angular/service/schema.json` L43–56 （▶ の行: 49, 54–55）

```json
43 │     "type": {
44 │       "type": "string",
45 │       "description": "Append a custom type to the service's filename. For example, if you set the type to `service`, the file will be named `my-service.service.ts`."
46 │     },
47 │     "addTypeToClassName": {
48 │       "type": "boolean",
49 ▶       "default": true,
50 │       "description": "When true, the 'type' option will be appended to the generated class name. When false, only the file name will include the type."
51 │     },
52 │     "injectable": {
53 │       "type": "boolean",
54 ▶       "default": false,
55 ▶       "description": "When true, generates an `@Injectable` instead of `@Service`."
56 │     }
```

service は NgModule に宣言しないので、directive からセレクタと宣言を除いた形です。雛形は 54 行目の `injectable`（既定 false）で分かれ、既定では 5 行目の `@Service()`、`--injectable` なら 3〜5 行目の `@Injectable({ providedIn: 'root' })` です。`@Service` にしたのは 7fb59eaa65（2026-05-04、「use service decorator in ng generate」）で、`--injectable` もこのときに足されました。2 つのデコレーターがコンパイルで何になるかは[@Injectable と @Service の章](../di/05-di-injectable-compile.md)です。

## 3. guard：関数かクラスか、implements の組

📄 `angular-cli/packages/schematics/angular/guard/schema.json` L44–61 （▶ の行: 47, 53–54, 56, 59–60）

```json
44 │     "functional": {
45 │       "type": "boolean",
46 │       "description": "Generate the guard as a function instead of a class. Functional guards can be simpler for basic scenarios.",
47 ▶       "default": true
48 │     },
49 │     "implements": {
50 │       "alias": "guardType",
51 │       "type": "array",
52 │       "description": "Specifies the type(s) of guard to create. You can choose one or more of the following: `CanActivate` (controls access to a route), `CanActivateChild` (controls access to child routes), `CanDeactivate` (asks for confirmation before leaving a route), `CanMatch` (determines if a route can be matched).",
53 ▶       "uniqueItems": true,
54 ▶       "minItems": 1,
55 │       "items": {
56 ▶         "enum": ["CanActivate", "CanActivateChild", "CanDeactivate", "CanMatch"],
57 │         "type": "string"
58 │       },
59 ▶       "default": ["CanActivate"],
60 ▶       "x-prompt": "Which type of guard would you like to create?"
61 │     },
```

📄 `angular-cli/packages/schematics/angular/guard/index.ts` L15–29 （▶ の行: 16, 19–21, 25–26, 28）

```ts
15 │ export default function (options: GuardOptions): Rule {
16 ▶   if (!options.implements) {
17 │     throw new SchematicsException('Option "implements" is required.');
18 │   }
19 ▶   if (options.implements.length > 1 && options.functional) {
20 ▶     throw new SchematicsException(
21 ▶       'Can only specify one value for implements when generating a functional guard.',
22 │     );
23 │   }
24 │ 
25 ▶   if (options.functional) {
26 ▶     const guardType = options.implements[0] + 'Fn';
27 │ 
28 ▶     return generateFromFiles({ ...options, templateFilesDirectory: './type-files' }, { guardType });
29 │   } else {
```

📄 `angular-cli/packages/schematics/angular/guard/type-files/__name@dasherize____typeSeparator__guard.ts.template` L1–9 （▶ の行: 1, 3–7）

```
1 ▶ import { <%= guardType %> } from '@angular/router';
2 │ 
3 ▶ export const <%= camelize(name) %>Guard: <%= guardType %><% if (guardType === 'CanDeactivateFn') { %><unknown><% } %> = <%
4 ▶   if (guardType === 'CanMatchFn') { %>(route, segments)<% }
5 ▶   %><% if (guardType === 'CanActivateFn') { %>(route, state)<% }
6 ▶   %><% if (guardType === 'CanActivateChildFn') { %>(childRoute, state)<% }
7 ▶   %><% if (guardType === 'CanDeactivateFn') { %>(component, currentRoute, currentState, nextState)<% } %> => {
8 │   return true;
9 │ };
```

`functional` の既定は 47 行目で true、`implements` は 59 行目で `["CanActivate"]`、56 行目の 4 つの値だけ、54 行目で 1 つ以上です。記録の `--implements=CanLoad` と `--implements=[]` の回は、Rule の前に schema の検証で止まりました。関数の guard は 19〜23 行目で 1 つしか選べず、26 行目で `CanActivate` に `Fn` を付けた `CanActivateFn` を型にします。雛形の 3〜7 行目が型ごとの引数の並び（`(route, state)`・`(childRoute, state)`・`(component, currentRoute, currentState, nextState)`・`(route, segments)`）を選び、`CanDeactivateFn` だけ `<unknown>` を付けます。名前は `camelize(name)` に `Guard` の `authGuard` です。

📄 `angular-cli/packages/schematics/angular/guard/index.ts` L30–58 （▶ の行: 31, 33–34, 36–37, 39–40, 43, 46, 48, 53–54）

```ts
30 │     const implementations = options.implements
31 ▶       .map((implement) => (implement === 'CanDeactivate' ? 'CanDeactivate<unknown>' : implement))
32 │       .join(', ');
33 ▶     const commonRouterNameImports = ['ActivatedRouteSnapshot', 'RouterStateSnapshot'];
34 ▶     const routerNamedImports: string[] = [...options.implements, 'MaybeAsync', 'GuardResult'];
35 │ 
36 ▶     if (options.implements.includes(GuardInterface.CanMatch)) {
37 ▶       routerNamedImports.push('Route', 'UrlSegment');
38 │ 
39 ▶       if (options.implements.length > 1) {
40 ▶         routerNamedImports.push(...commonRouterNameImports);
41 │       }
42 │     } else {
43 ▶       routerNamedImports.push(...commonRouterNameImports);
44 │     }
45 │ 
46 ▶     routerNamedImports.sort();
47 │ 
48 ▶     const routerImports = routerNamedImports.join(', ');
49 │ 
50 │     return generateFromFiles(
51 │       { ...options, templateFilesDirectory: './implements-files' },
52 │       {
53 ▶         implementations,
54 ▶         routerImports,
55 │       },
56 │     );
57 │   }
58 │ }
```

📄 `angular-cli/packages/schematics/angular/guard/implements-files/__name@dasherize____typeSeparator__guard.ts.template` L1–30 （▶ の行: 2, 7–8, 13, 18, 25）

```
 1 │ import { Injectable } from '@angular/core';
 2 ▶ import { <%= routerImports %> } from '@angular/router';
 3 │ 
 4 │ @Injectable({
 5 │   providedIn: 'root',
 6 │ })
 7 ▶ export class <%= classify(name) %>Guard implements <%= implementations %> {
 8 ▶   <% if (implements.includes('CanActivate')) { %>canActivate(
 9 │     route: ActivatedRouteSnapshot,
10 │     state: RouterStateSnapshot): MaybeAsync<GuardResult> {
11 │     return true;
12 │   }
13 ▶   <% } %><% if (implements.includes('CanActivateChild')) { %>canActivateChild(
14 │     childRoute: ActivatedRouteSnapshot,
15 │     state: RouterStateSnapshot): MaybeAsync<GuardResult> {
16 │     return true;
17 │   }
18 ▶   <% } %><% if (implements.includes('CanDeactivate')) { %>canDeactivate(
19 │     component: unknown,
20 │     currentRoute: ActivatedRouteSnapshot,
21 │     currentState: RouterStateSnapshot,
22 │     nextState?: RouterStateSnapshot): MaybeAsync<GuardResult> {
23 │     return true;
24 │   }
25 ▶   <% } %><% if (implements.includes('CanMatch')) { %>canMatch(
26 │     route: Route,
27 │     segments: UrlSegment[]): MaybeAsync<GuardResult> {
28 │     return true;
29 │   }<% } %>
30 │ }
```

クラスの guard（spec の it の名前では「deprecated」）は、31 行目で `CanDeactivate` を `CanDeactivate<unknown>` にして `implements` の並びを作り、34〜46 行目で `@angular/router` から import する名前を集めて 46 行目で並べ替えます。`CanMatch` だけなら `Route` と `UrlSegment`（39 行目の条件で 2 つの Snapshot は足さない）、ほかを含めば Snapshot の 2 つも足します。記録の 3 つを選んだ回の import は `ActivatedRouteSnapshot, CanActivate, CanDeactivate, CanMatch, GuardResult, MaybeAsync, Route, RouterStateSnapshot, UrlSegment` でした。雛形の 8・13・18・25 行目が、選んだものだけメソッドを出します。ガードが実行される順は[ガードの実行順の章](../router/12-router-guards.md)です。

## 4. interceptor・resolver・class・enum・interface

📄 `angular-cli/packages/schematics/angular/interceptor/index.ts` L9–17 （▶ の行: 14, 16）

```ts
 9 │ import type { Rule } from '@angular-devkit/schematics';
10 │ import { generateFromFiles } from '../utility/generate-from-files';
11 │ import type { Schema as InterceptorOptions } from './schema';
12 │ 
13 │ export default function (options: InterceptorOptions): Rule {
14 ▶   const templateFilesDirectory = options.functional ? './functional-files' : './class-files';
15 │ 
16 ▶   return generateFromFiles({ ...options, templateFilesDirectory });
17 │ }
```

📄 `angular-cli/packages/schematics/angular/interceptor/functional-files/__name@dasherize____typeSeparator__interceptor.ts.template` L1–5 （▶ の行: 3–4）

```
1 │ import { HttpInterceptorFn } from '@angular/common/http';
2 │ 
3 ▶ export const <%= camelize(name) %>Interceptor: HttpInterceptorFn = (req, next) => {
4 ▶   return next(req);
5 │ };
```

interceptor と resolver の `index.ts` は同じ 17 行で、14 行目で `functional`（既定 true）からフォルダを選ぶだけです。関数の interceptor は 3 行目の `HttpInterceptorFn` の `authInterceptor`、関数の resolver は `ResolveFn<boolean>` の `userResolver`、`--functional=false` なら `HttpInterceptor`・`Resolve<boolean>` を実装するクラスです。

📄 `angular-cli/packages/schematics/angular/class/files/__name@dasherize__.__type__.spec.ts.template` L1–7 （▶ の行: 1）

```
1 ▶ import { <%= classify(name) %> } from './<%= dasherize(name) %><%= type %>';
2 │ 
3 │ describe('<%= classify(name) %>', () => {
4 │   it('should create an instance', () => {
5 │     expect(new <%= classify(name) %>()).toBeTruthy();
6 │   });
7 │ });
```
*44129f66a3 の雛形。22.2.7 と main では 1 行目が type ? '.' + type : '' になっている*

class の雛形のファイル名は `__name@dasherize__.__type__` で、`type` が `model` なら `user.model.ts` です。ところが 44129f66a3 の spec の雛形の 1 行目は `'./<name><type>'` で、`.` を挟みません。記録の「class user --type=model（44129f66a3）」の回の `user.model.spec.ts` は `import { User } from './usermodel'` で、見つからない import でした。main の 4a59335cc5（2026-10-22、22.2.x には b7e24561e7）が directive と同じ `type ? '.' + type : ''` に直し、22.2.7 の回は `'./user.model'` です。コミットの説明は「class の schematic が `generateFromFiles` に移ったときから」です。

📄 `angular-cli/packages/schematics/angular/interface/files/__name@dasherize__.__type__.ts.template` L1–2 （▶ の行: 1）

```
1 ▶ export interface <%= prefix %><%= classify(name) %> {
2 │ }
```

📄 `angular-cli/packages/schematics/angular/interface/schema.json` L34–45 （▶ の行: 34, 41–43）

```json
34 ▶     "prefix": {
35 │       "type": "string",
36 │       "description": "A prefix to be added to the interface name. This is typically not used for interfaces, as they don't have selectors like components or directives."
37 │     },
38 │     "type": {
39 │       "type": "string",
40 │       "description": "Adds a custom type to the filename, allowing you to create more descriptive interface names. For example, if you set the type to `data`, the filename will be `my-interface.data.ts`.",
41 ▶       "$default": {
42 ▶         "$source": "argv",
43 ▶         "index": 1
44 │       }
45 │     }
```

interface だけは `prefix` を名前の前にそのまま付け（`--prefix=I` で `IUser`）、41〜44 行目で `type` が 2 番目の位置引数から入ります。`ng g interface user model` は `user.model.ts` です。enum は `export enum Color {}` だけで spec を作りません。

## 5. デモ：名前と option の表

> **🧪 DEMO — 42 通りの ng generate（記録）**
>
> 手元の記録のスクリプトが、`workspace` と `application`（`name: 'shop'`、standalone と NgModule の 2 つ）で作った Tree の上で、`@schematics/angular` 22.2.7 の 9 つの schematic を `project: 'shop'` で走らせた記録です。表の行を押すと、作られたファイルの中身と、書き換えられた `app-module.ts` の差を出します。
>
> 22.2.7・standalone のアプリ ／ options `{"project":"shop","name":"highlight"}`
>
> ▶ [このデモはサイトで動かせます](https://angular-deep-dive-cyan.vercel.app/chapter/sgen-small-generators)

## テストと直し方

spec は 9 つの `index_spec.ts` で、it は directive 20・pipe 13・service 10・guard 15・interceptor 7・resolver 8・class 9・enum 4・interface 4 の 90 個です。この章の約束に当たる主な it：

| 約束 | it（行） |
| --- | --- |
| directive のセレクタ（camelize・パス付き・prefix・`""`） | `directive/index_spec.ts` 57・65・73・81・89 行目 |
| directive の `type` と `addTypeToClassName` | 同 122・131・140・151・160 行目 |
| pipe の区切り | `pipe/index_spec.ts` 68・87 行目 |
| service の `@Service` と `--injectable` | `service/index_spec.ts` 54・63 行目 |
| guard：関数が既定・implements・CanDeactivateFn・クラスの import | `guard/index_spec.ts` 106・118・139・149〜194 行目 |
| class の type と名前の `.` | `class/index_spec.ts` 70・77 行目 |

📄 `走らせたコマンドと結果（../angular-cli、44129f66a3）`

```
cd ~/angular-research/angular-cli   # 44129f66a3
pnpm bazel test //packages/schematics/angular:test --nocache_test_results --test_output=errors \
  '--test_arg=--filter=^(Directive|Pipe|Service|Guard|Interceptor|resolver|Class|Enum|Interface) Schematic'
# test.log: Ran 90 of 863 specs / 90 specs, 0 failures
//packages/schematics/angular:test                                       PASSED
```

spec を読んでいて目に付く点が 2 つあります。`directive/index_spec.ts` の 114 行目の it「should error when class name contains invalid characters」は、118 行目で `runSchematic('component', ...)` を呼んでいて、directive の 46 行目の `validateClassName` を通っていません（pipe・class・enum の同じ名前の it は自分の schematic を呼ぶ。origin/main も同じ）。`class/index_spec.ts` の 77 行目の it の名前は「name を `.` で name と type に分ける」ですが、期待は `export class FooModel`（分けない）です。前者を直すなら 118 行目の `'component'` を `'directive'` にする 1 語で、記録の `directive 1highlight` の回のとおり directive も同じ文で例外になるので、it はそのまま通ります。

## 聞かれそうな質問

**Q. `ng g service user` で `user.service.ts` ではなく `user.ts` ができるのはなぜですか？**

`service/schema.json` の `type`（43〜46 行目）に既定値が無いからです。29 行目でクラス名にも足されず `User`。`--type=service` なら `user.service.ts` と `UserService`、2016 の流儀で作ったワークスペースは `angular.json` の既定に `type: "service"` と `addTypeToClassName: false` が入っています（[第 2 回](02-sgen-application.md)の 4 節）。

**Q. directive のセレクタが属性（`[...]`）で camelCase なのはなぜですか？**

27 行目で `camelize` し、雛形の 4 行目で `[...]` に入れているからです。component はハイフンのまま要素のセレクタにします（[schematics-component](../cli/15-schematics-component.md)）。

**Q. 関数の guard で 2 つの型を選べないのはなぜですか？**

1 つの関数は 1 つの型（`CanActivateFn` など）しか持てず、26 行目は `implements[0]` だけを使うので、19〜23 行目で 2 つ以上なら止めています。

**Q. `--type-separator` が効くのはどれですか？**

ファイル名に `__typeSeparator__` を持つ pipe・guard・interceptor・resolver（と module）です。directive・service・class・enum・interface は `type` を `.` でつなぎます。

## 読み終えて

- 9 つは最後に必ず `generateFromFiles` を呼ぶ。directive・pipe・service だけが自分で名前を整える。
- directive・service・class・enum・interface の `type` は既定が無く、無ければファイル名にもクラス名にも出ない。pipe・guard・interceptor・resolver は区切りと型の名前が必ず付く。
- guard・interceptor・resolver は関数が既定。クラスの形は別のフォルダの雛形。
- service は `@Service()` が既定（2026-05 から）。
- 44129f66a3 の class の spec の import と、`addTypeToClassName: false` の NgModule の宣言は壊れていた（22.2.7 で直った）。

---

← 前: [ライブラリを作る schematic：library](04-sgen-library.md)  
次: [NgModule の schematic：module](06-sgen-module.md) →
