[目次](../README.md) › [マイグレーションの読み残し：standalone・制御フロー・inject・signal の移行を行で埋める](README.md) › 第 5 回 / 全 12 回

# 制御フローへの移行の解析：types.ts と util.ts

> control-flow-migration/types.ts・util.ts（解析の側）・identifier-lookup.ts・migration.ts：テンプレートと import の範囲を拾う analyze、ElementToMigrate と 3 つの Collector、入れ子の段の数え方、ng-template の使われた回数の数え方（部分一致の癖）、CommonModule と import を消してよいかの判定。

angular/angular · 読了 約 12 分 · 発展 · [サイトで読む（デモが動きます）](https://angular-deep-dive-cyan.vercel.app/chapter/migx-control-flow-parse)

---

この章で分かること：`ng generate @angular/core:control-flow` が書き換えの前に何を集めているかです。ファイルからテンプレートの範囲と import の範囲を拾う道具、テンプレートから \*ngIf などの要素を集める `ElementCollector` が持つ情報、入れ子の段の数え方、`ng-template` の使われた回数の数え方、`CommonModule` と import を消してよいかの判定を読みます。テンプレートを入れると「どの段が、どの要素を、どの位置で、何段目として集め、どんな文字列に変えたか」が出る記録と並べます。

読む対象は `packages/core/schematics/ng-generate/control-flow-migration/` の `types.ts`（500 行）・`util.ts` の解析の側・`identifier-lookup.ts`・`migration.ts` と `index.ts` の残りです。4 つの段（if → for → switch → case）の流れ、外側から書き換えて位置のずれを足し引きする仕組み、`processNgTemplates` の差し込みは[「制御フローへの移行」の章](../mig/12-mig-control-flow.md)で読みました。その章が引いた行（`ElementCollector.visitElement`、`calculateNesting`、`reduceNestingOffset`、`analyze` の範囲の拾い方など）はここでは引かずにリンクします。

1. [1. standalone への移行の入口](01-migx-standalone-modes.md)
2. [2. 宣言を standalone にする](02-migx-to-standalone.md)
3. [3. 要らなくなった NgModule を消す](03-migx-prune-modules.md)
4. [4. bootstrapApplication に切り替える](04-migx-standalone-bootstrap.md)
5. **5. 制御フローへの移行の解析**（この章）
6. [6. @if・@for・@switch を書く](06-migx-control-flow-blocks.md)
7. [7. inject() への移行の分析](07-migx-inject-analysis.md)
8. [8. inject() への移行の書き換え](08-migx-inject-rewrite.md)
9. [9. signal input への移行の内側](09-migx-signal-input-internals.md)
10. [10. ngClass と ngStyle](10-migx-ngclass-ngstyle.md)
11. [11. クエリと output の移行の残り](11-migx-queries-outputs.md)
12. [12. spec と issue](12-migx-tests-issues.md)

> [!NOTE]
> **ポイント**
>
> 引用は 8576f161ae4 のソースです。`schematics/bundles/control-flow-migration.cjs`（npm の 22.2.7）のトップレベルの関数とクラス 74 個の本体は、8576f161ae4 のソースを JS にしたものと同じでした（空白・コメント・名前空間の前置きを除いて比べた）。デモの記録は 8576f161ae4 のソースを JS にして中の関数を直接呼んだもので、最後の結果は全部、22.2.7 の bundle を `SchematicTestRunner` で走らせた結果と一致しました。新しい本家（74961c66242）でこのディレクトリが変わったのは README だけです。

## 1. ファイルからテンプレートと import の範囲を拾う

📄 `angular/packages/core/schematics/ng-generate/control-flow-migration/index.ts` L58–79 （▶ の行: 59–60, 64–65, 68–69, 73–77）

```ts
58 │     for (const tsconfigPath of allPaths) {
59 ▶       const program = createMigrationProgram(tree, tsconfigPath, basePath);
60 ▶       const sourceFiles = program
61 │         .getSourceFiles()
62 │         .filter(
63 │           (sourceFile) =>
64 ▶             (pathToMigrate ? sourceFile.fileName.startsWith(pathToMigrate) : true) &&
65 ▶             canMigrateFile(basePath, sourceFile, program),
66 │         );
67 │ 
68 ▶       const migrateErrors = runControlFlowMigration(tree, sourceFiles, basePath, options);
69 ▶       errors = [...errors, ...migrateErrors];
70 │       sourceFilesCount += sourceFiles.length;
71 │     }
72 │ 
73 ▶     if (errors.length > 0) {
74 ▶       context.logger.warn(`WARNING: ${errors.length} errors occurred during your migration:\n`);
75 ▶       errors.forEach((err) => context.logger.warn(err));
76 ▶     } else if (sourceFilesCount === 0) {
77 ▶       context.logger.warn('Control flow migration did not find any files to migrate');
78 │     }
79 │   };
```

tsconfig ごとに 59 行目で TypeScript だけのプログラム（`createMigrationProgram`、Angular のコンパイラは立ち上げない）を作り、64〜65 行目で `path` の下の移行してよいファイルに絞ります。エラーはファイルごとに文字列にして集め、73〜75 行目でまとめて `warn` に出します。1 つも無く、ファイルも 0 個なら 77 行目です。

📄 `angular/packages/core/schematics/ng-generate/control-flow-migration/util.ts` L42–55 （▶ の行: 48–50, 52）

```ts
42 │ /**
43 │  * Analyzes a source file to find file that need to be migrated and the text ranges within them.
44 │  * @param sourceFile File to be analyzed.
45 │  * @param analyzedFiles Map in which to store the results.
46 │  */
47 │ export function analyze(sourceFile: ts.SourceFile, analyzedFiles: Map<string, AnalyzedFile>) {
48 ▶   forEachClass(sourceFile, (node) => {
49 ▶     if (ts.isClassDeclaration(node)) {
50 ▶       analyzeDecorators(node, sourceFile, analyzedFiles);
51 │     } else {
52 ▶       analyzeImportDeclarations(node, sourceFile, analyzedFiles);
53 │     }
54 │   });
55 │ }
```

📄 `angular/packages/core/schematics/ng-generate/control-flow-migration/util.ts` L1016–1027 （▶ の行: 1021–1023, 1025）

```ts
1016 │ /** Executes a callback on each class declaration in a file. */
1017 │ function forEachClass(
1018 │   sourceFile: ts.SourceFile,
1019 │   callback: (node: ts.ClassDeclaration | ts.ImportDeclaration) => void,
1020 │ ) {
1021 ▶   sourceFile.forEachChild(function walk(node) {
1022 ▶     if (ts.isClassDeclaration(node) || ts.isImportDeclaration(node)) {
1023 ▶       callback(node);
1024 │     }
1025 ▶     node.forEachChild(walk);
1026 │   });
1027 │ }
```

`forEachClass` は名前と違い、クラス宣言と import 文の両方を（入れ子の中まで）渡します（1022 行目）。`analyze` はクラスなら 50 行目でデコレーターを、import 文なら 52 行目で import を調べます。

📄 `angular/packages/core/schematics/ng-generate/control-flow-migration/util.ts` L152–175 （▶ の行: 157, 160–163, 165–166, 170–171）

```ts
152 │ function analyzeImportDeclarations(
153 │   node: ts.ImportDeclaration,
154 │   sourceFile: ts.SourceFile,
155 │   analyzedFiles: Map<string, AnalyzedFile>,
156 │ ) {
157 ▶   if (node.getText().indexOf('@angular/common') === -1) {
158 │     return;
159 │   }
160 ▶   const clause = node.getChildAt(1) as ts.ImportClause;
161 ▶   if (clause.namedBindings && ts.isNamedImports(clause.namedBindings)) {
162 ▶     const elements = clause.namedBindings.elements.filter((el) =>
163 ▶       importWithCommonRemovals.includes(el.getText()),
164 │     );
165 ▶     if (elements.length > 0) {
166 ▶       AnalyzedFile.addRange(sourceFile.fileName, sourceFile, analyzedFiles, {
167 │         start: node.getStart(),
168 │         end: node.getEnd(),
169 │         node,
170 ▶         type: 'importDeclaration',
171 ▶         remove: true,
172 │       });
173 │     }
174 │   }
175 │ }
```

📄 `angular/packages/core/schematics/ng-generate/control-flow-migration/util.ts` L177–213 （▶ の行: 182–185, 187–189, 195–196, 207–209）

```ts
177 │ function analyzeDecorators(
178 │   node: ts.ClassDeclaration,
179 │   sourceFile: ts.SourceFile,
180 │   analyzedFiles: Map<string, AnalyzedFile>,
181 │ ) {
182 ▶   // Note: we have a utility to resolve the Angular decorators from a class declaration already.
183 ▶   // We don't use it here, because it requires access to the type checker which makes it more
184 ▶   // time-consuming to run internally.
185 ▶   const decorator = ts.getDecorators(node)?.find((dec) => {
186 │     return (
187 ▶       ts.isCallExpression(dec.expression) &&
188 ▶       ts.isIdentifier(dec.expression.expression) &&
189 ▶       dec.expression.expression.text === 'Component'
190 │     );
191 │   }) as (ts.Decorator & {expression: ts.CallExpression}) | undefined;
192 │ 
193 │   const metadata =
194 │     decorator &&
195 ▶     decorator.expression.arguments.length > 0 &&
196 ▶     ts.isObjectLiteralExpression(decorator.expression.arguments[0])
197 │       ? decorator.expression.arguments[0]
198 │       : null;
199 │ 
200 │   if (!metadata) {
201 │     return;
202 │   }
203 │ 
204 │   for (const prop of metadata.properties) {
205 │     // All the properties we care about should have static
206 │     // names and be initialized to a static string.
207 ▶     if (
208 ▶       !ts.isPropertyAssignment(prop) ||
209 ▶       (!ts.isIdentifier(prop.name) && !ts.isStringLiteralLike(prop.name))
210 │     ) {
211 │       continue;
212 │     }
213 │ 
```

import 文は、157 行目で文の文字列に `@angular/common` が含まれ、名前の並びに `NgIf` などの消す候補（3 節）が 1 つでもあれば、文全体を `importDeclaration` の範囲として足します（170〜171 行目、`remove: true`）。デコレーターは型チェッカーを使わず、185〜190 行目で「呼び出しの識別子の文字列が `Component`」のものだけを見ます。182〜184 行目のコメントのとおり、型チェッカーを要する道具は内部で遅いからです。`import { Component as C }` と別名で書いたコンポーネントは拾いません。このあと `template`・`templateUrl`・`imports` の範囲を足す続きは[前の章](../mig/12-mig-control-flow.md)の 1 節です。

📄 `angular/packages/core/schematics/ng-generate/control-flow-migration/types.ts` L79–111 （▶ の行: 83–88, 91–93, 96–98）

```ts
 79 │ /**
 80 │  * Represents a range of text within a file. Omitting the end
 81 │  * means that it's until the end of the file.
 82 │  */
 83 ▶ type Range = {
 84 ▶   start: number;
 85 ▶   end?: number;
 86 ▶   node: ts.Node;
 87 ▶   type: string;
 88 ▶   remove: boolean;
 89 │ };
 90 │ 
 91 ▶ export type Offsets = {
 92 ▶   pre: number;
 93 ▶   post: number;
 94 │ };
 95 │ 
 96 ▶ export type Result = {
 97 ▶   tmpl: string;
 98 ▶   offsets: Offsets;
 99 │ };
100 │ 
101 │ export interface ForAttributes {
102 │   forOf: string;
103 │   trackBy: string;
104 │ }
105 │ 
106 │ export interface AliasAttributes {
107 │   item: string;
108 │   aliases: Map<string, string>;
109 │ }
110 │ 
111 │ export type {MigrateError} from '../../utils/parse_html';
```

📄 `angular/packages/core/schematics/ng-generate/control-flow-migration/types.ts` L274–286 （▶ の行: 276–278, 280–281）

```ts
274 │ /** Represents a file that was analyzed by the migration. */
275 │ export class AnalyzedFile {
276 ▶   private ranges: Range[] = [];
277 ▶   removeCommonModule = false;
278 ▶   canRemoveImports = false;
279 │   sourceFile: ts.SourceFile;
280 ▶   importRanges: Range[] = [];
281 ▶   templateRanges: Range[] = [];
282 │ 
283 │   constructor(sourceFile: ts.SourceFile) {
284 │     this.sourceFile = sourceFile;
285 │   }
286 │ 
```

📄 `angular/packages/core/schematics/ng-generate/control-flow-migration/types.ts` L300–327 （▶ の行: 313, 315–317, 320–321, 324–325）

```ts
300 │ 
301 │   /**
302 │    * Adds a text range to an `AnalyzedFile`.
303 │    * @param path Path of the file.
304 │    * @param analyzedFiles Map keeping track of all the analyzed files.
305 │    * @param range Range to be added.
306 │    */
307 │   static addRange(
308 │     path: string,
309 │     sourceFile: ts.SourceFile,
310 │     analyzedFiles: Map<string, AnalyzedFile>,
311 │     range: Range,
312 │   ): void {
313 ▶     let analysis = analyzedFiles.get(path);
314 │ 
315 ▶     if (!analysis) {
316 ▶       analysis = new AnalyzedFile(sourceFile);
317 ▶       analyzedFiles.set(path, analysis);
318 │     }
319 │ 
320 ▶     const duplicate = analysis.ranges.find(
321 ▶       (current) => current.start === range.start && current.end === range.end,
322 │     );
323 │ 
324 ▶     if (!duplicate) {
325 ▶       analysis.ranges.push(range);
326 │     }
327 │   }
```

範囲（`Range`）は「開始・終わり（無ければファイルの終わりまで）・どのノードから来たか・種類・消すか」です（83〜89 行目）。`AnalyzedFile` はファイルのパスごとに 1 つで、外部テンプレートの `.html` もここに入ります。277〜278 行目の 2 つの旗が、テンプレートを移行したあとで「`CommonModule` まで消せるか」「import を消せるか」を .ts に伝える入れ物です（5 節）。320〜326 行目、同じ開始と終わりの範囲は 2 回足しません。1 つの `.html` を 2 つのコンポーネントが `templateUrl` で使っていると、どちらも同じ範囲（0 から終わりまで）になるので、範囲は 1 つだけです。書き換えの側の `Offsets`（91〜94 行目）と `Result`（96〜99 行目）は[第 6 回](06-migx-control-flow-blocks.md)で使います。

## 2. 要素を集める：ElementToMigrate と 3 つの Collector

📄 `angular/packages/core/schematics/ng-generate/control-flow-migration/types.ts` L113–140 （▶ の行: 117–124）

```ts
113 │ /**
114 │  * Represents an element with a migratable attribute
115 │  */
116 │ export class ElementToMigrate {
117 ▶   el: Element;
118 ▶   attr: Attribute;
119 ▶   elseAttr: Attribute | undefined;
120 ▶   thenAttr: Attribute | undefined;
121 ▶   forAttrs: ForAttributes | undefined;
122 ▶   aliasAttrs: AliasAttributes | undefined;
123 ▶   nestCount = 0;
124 ▶   hasLineBreaks = false;
125 │ 
126 │   constructor(
127 │     el: Element,
128 │     attr: Attribute,
129 │     elseAttr: Attribute | undefined = undefined,
130 │     thenAttr: Attribute | undefined = undefined,
131 │     forAttrs: ForAttributes | undefined = undefined,
132 │     aliasAttrs: AliasAttributes | undefined = undefined,
133 │   ) {
134 │     this.el = el;
135 │     this.attr = attr;
136 │     this.elseAttr = elseAttr;
137 │     this.thenAttr = thenAttr;
138 │     this.forAttrs = forAttrs;
139 │     this.aliasAttrs = aliasAttrs;
140 │   }
```

集めた要素 1 つが `ElementToMigrate` です。117 行目の `el` は HTML の AST の要素（元の文字列の位置 `sourceSpan` を持つ）、118 行目の `attr` は当たった属性（`*ngIf` など）、119〜120 行目は同じ要素の `[ngIfElse]`・`[ngIfThen]`、121〜122 行目は 2 つの形の `*ngFor` と `let-` の別名、123〜124 行目は 3 節で数える段と、テンプレートに改行があるかです。

📄 `angular/packages/core/schematics/ng-generate/control-flow-migration/types.ts` L438–469 （▶ の行: 443–444, 446–447, 457–458, 460, 463）

```ts
438 │ 
439 │   private getForAttrs(el: Element): ForAttributes {
440 │     let trackBy = '';
441 │     let forOf = '';
442 │     for (const attr of el.attrs) {
443 ▶       if (attr.name === '[ngForTrackBy]') {
444 ▶         trackBy = attr.value;
445 │       }
446 ▶       if (attr.name === '[ngForOf]') {
447 ▶         forOf = attr.value;
448 │       }
449 │     }
450 │     return {forOf, trackBy};
451 │   }
452 │ 
453 │   private getAliasAttrs(el: Element): AliasAttributes {
454 │     const aliases = new Map<string, string>();
455 │     let item = '';
456 │     for (const attr of el.attrs) {
457 ▶       if (attr.name.startsWith('let-')) {
458 ▶         if (attr.value === '') {
459 │           // item
460 ▶           item = attr.name.replace('let-', '');
461 │         } else {
462 │           // alias
463 ▶           aliases.set(attr.name.replace('let-', ''), attr.value);
464 │         }
465 │       }
466 │     }
467 │     return {item, aliases};
468 │   }
469 │ }
```

`<ng-template ngFor let-it [ngForOf]="items" [ngForTrackBy]="byId">` のように星の無い形は、443〜448 行目で `[ngForTrackBy]` と `[ngForOf]` を拾います。`let-` の属性は、値が空なら要素の変数（460 行目、`let-it`）、値があれば別名（463 行目、`let-i="index"` → `i` → `index`）です。

📄 `angular/packages/core/schematics/ng-generate/control-flow-migration/types.ts` L471–500 （▶ の行: 477, 481, 484, 488–489, 491–493）

```ts
471 │ /** Finds all elements with ngif structural directives. */
472 │ export class TemplateCollector extends RecursiveVisitor {
473 │   readonly elements: ElementToMigrate[] = [];
474 │   readonly templates: Map<string, Template> = new Map();
475 │ 
476 │   override visitElement(el: Element): void {
477 ▶     if (el.name === ngtemplate) {
478 │       let i18n = null;
479 │       let templateAttr = null;
480 │       for (const attr of el.attrs) {
481 ▶         if (attr.name === 'i18n') {
482 │           i18n = attr;
483 │         }
484 ▶         if (attr.name.startsWith('#')) {
485 │           templateAttr = attr;
486 │         }
487 │       }
488 ▶       if (templateAttr !== null && !this.templates.has(templateAttr.name)) {
489 ▶         this.templates.set(templateAttr.name, new Template(el, templateAttr.name, i18n));
490 │         this.elements.push(new ElementToMigrate(el, templateAttr));
491 ▶       } else if (templateAttr !== null) {
492 ▶         throw new Error(
493 ▶           `A duplicate ng-template name "${templateAttr.name}" was found. ` +
494 │             `The control flow migration requires unique ng-template names within a component.`,
495 │         );
496 │       }
497 │     }
498 │     super.visitElement(el, null);
499 │   }
500 │ }
```

📄 `angular/packages/core/schematics/ng-generate/control-flow-migration/types.ts` L400–410 （▶ の行: 405–406）

```ts
400 │ /** Finds all elements that represent i18n blocks. */
401 │ export class i18nCollector extends RecursiveVisitor {
402 │   readonly elements: Element[] = [];
403 │ 
404 │   override visitElement(el: Element): void {
405 ▶     if (el.attrs.find((a) => a.name === 'i18n') !== undefined) {
406 ▶       this.elements.push(el);
407 │     }
408 │     super.visitElement(el, null);
409 │   }
410 │ }
```

`TemplateCollector` は `#名前` の付いた `ng-template` を名前ごとに集めます。同じ名前が 2 回出たら 492〜495 行目で例外にし、そのテンプレートの移行は止まります（spec の 6610 行目「should log a migration error when duplicate ng-template names are detected」）。`i18nCollector` は `i18n` 属性のある要素を集めるだけで、書き換えのあとの確かめ（[前の章](../mig/12-mig-control-flow.md)の 8 節）と字下げ（[第 6 回](06-migx-control-flow-blocks.md)）が使います。

📄 `angular/packages/core/schematics/ng-generate/control-flow-migration/types.ts` L14–25 （▶ の行: 15–18, 20–21, 23–24）

```ts
14 │ export const ngtemplate = 'ng-template';
15 ▶ export const boundngifelse = '[ngIfElse]';
16 ▶ export const boundngifthenelse = '[ngIfThenElse]';
17 ▶ export const boundngifthen = '[ngIfThen]';
18 ▶ export const nakedngfor = 'ngFor';
19 │ 
20 ▶ export const startMarker = '◬';
21 ▶ export const endMarker = '✢';
22 │ 
23 ▶ export const startI18nMarker = '⚈';
24 ▶ export const endI18nMarker = '⚉';
25 │ 
```

20〜21 行目の `◬`・`✢` は書き換えた範囲の始まりと終わりの印、23〜24 行目の `⚈`・`⚉` は i18n の中身の印です。テンプレートに出てこない文字を選んであり、字下げの手がかりに使ったあと、`migrateTemplate` の最後で全部消します（[前の章](../mig/12-mig-control-flow.md)の 2 節）。

## 3. 入れ子の段を数える

📄 `angular/packages/core/schematics/ng-generate/control-flow-migration/util.ts` L252–271 （▶ の行: 256–257, 260–261, 264–265, 268–269）

```ts
252 │ /**
253 │  * returns the level deep a migratable element is nested
254 │  */
255 │ function getNestedCount(etm: ElementToMigrate, aggregator: number[]) {
256 ▶   if (aggregator.length === 0) {
257 ▶     return 0;
258 │   }
259 │   if (
260 ▶     etm.el.sourceSpan.start.offset < aggregator[aggregator.length - 1] &&
261 ▶     etm.el.sourceSpan.end.offset !== aggregator[aggregator.length - 1]
262 │   ) {
263 │     // element is nested
264 ▶     aggregator.push(etm.el.sourceSpan.end.offset);
265 ▶     return aggregator.length - 1;
266 │   } else {
267 │     // not nested
268 ▶     aggregator.pop()!;
269 ▶     return getNestedCount(etm, aggregator);
270 │   }
271 │ }
```

`calculateNesting`（[前の章](../mig/12-mig-control-flow.md)の 3 節）は、文書の順に並んだ要素について、開いている要素の終わりの位置を積み（`aggregator`）、`getNestedCount` に段を聞きます。260〜261 行目、今の要素が積んだ一番上の要素の終わりより前で始まり（中にある）、終わりが同じでない（同じ要素ではない）なら入れ子で、264 行目で自分の終わりを積んで、積んだ数 − 1 を段にします。そうでなければ 268 行目で一番上を捨て、269 行目で 1 つ外側と比べ直します。デモの「入れ子と兄弟」では、1 段目の 3 つの `*ngIf` の段は `ul` が 0、その中の `b` が 1、`ul` の後ろの `p` が 0 です。2 段目の `*ngFor` は 1 つしか無いので 0 です。段は**同じ段で集めた要素どうし**の入れ子で、`li` が `@if` の中にあっても数えません。

## 4. ng-template の使われた回数を数える

📄 `angular/packages/core/schematics/ng-generate/control-flow-migration/types.ts` L240–272 （▶ の行: 243–244, 247–248, 252–253, 258–259, 263, 266–268）

```ts
240 │   constructor(el: Element, name: string, i18n: Attribute | null) {
241 │     this.el = el;
242 │     this.name = name;
243 ▶     this.attributes = el.attrs;
244 ▶     this.i18n = i18n;
245 │   }
246 │ 
247 ▶   get isNgTemplateOutlet() {
248 ▶     return this.attributes.find((attr) => attr.name === '*ngTemplateOutlet') !== undefined;
249 │   }
250 │ 
251 │   get outletContext() {
252 ▶     const letVar = this.attributes.find((attr) => attr.name.startsWith('let-'));
253 ▶     return letVar ? `; context: {$implicit: ${letVar.name.split('-')[1]}}` : '';
254 │   }
255 │ 
256 │   generateTemplateOutlet() {
257 │     const attr = this.attributes.find((attr) => attr.name === '*ngTemplateOutlet');
258 ▶     const outletValue = attr?.value ?? this.name.slice(1);
259 ▶     return `<ng-container *ngTemplateOutlet="${outletValue}${this.outletContext}"></ng-container>`;
260 │   }
261 │ 
262 │   generateContents(tmpl: string) {
263 ▶     this.contents = tmpl.slice(this.el.sourceSpan.start.offset, this.el.sourceSpan.end.offset);
264 │     this.children = '';
265 │     if (this.el.children.length > 0) {
266 ▶       this.children = tmpl.slice(
267 ▶         this.el.children[0].sourceSpan.start.offset,
268 ▶         this.el.children[this.el.children.length - 1].sourceSpan.end.offset,
269 │       );
270 │     }
271 │   }
272 │ }
```

📄 `angular/packages/core/schematics/ng-generate/control-flow-migration/util.ts` L389–417 （▶ の行: 394, 396–397, 400–401, 412, 414）

```ts
389 │ /**
390 │  * Replaces structural directive control flow instances with block control flow equivalents.
391 │  * Returns null if the migration failed (e.g. there was a syntax error).
392 │  */
393 │ export function getTemplates(template: string): Map<string, Template> {
394 ▶   const parsed = parseTemplate(template);
395 │   if (parsed.tree !== undefined) {
396 ▶     const visitor = new TemplateCollector();
397 ▶     visitAll(visitor, parsed.tree.rootNodes);
398 │ 
399 │     for (let [key, tmpl] of visitor.templates) {
400 ▶       tmpl.count = countTemplateUsage(parsed.tree.rootNodes, key);
401 ▶       tmpl.generateContents(template);
402 │     }
403 │     return visitor.templates;
404 │   }
405 │   return new Map<string, Template>();
406 │ }
407 │ 
408 │ export function updateTemplates(
409 │   template: string,
410 │   templates: Map<string, Template>,
411 │ ): Map<string, Template> {
412 ▶   const updatedTemplates = getTemplates(template);
413 │   for (let [key, tmpl] of updatedTemplates) {
414 ▶     templates.set(key, tmpl);
415 │   }
416 │   return templates;
417 │ }
```

`Template` は名前の付いた `ng-template` 1 つで、263 行目で要素全体の文字列（`contents`、元を消すときに探す文字列）、266〜269 行目で子の範囲の文字列（`children`、`@else` の中に写す文字列）を取ります。子が空で `*ngTemplateOutlet` を持つ `ng-template` は、写す代わりに 259 行目の `<ng-container *ngTemplateOutlet="…">` を作ります（`let-x` があれば 253 行目で `context` を付ける）。`getTemplates` は解析し直して集め、400 行目で名前ごとに使われた回数を数えます。

📄 `angular/packages/core/schematics/ng-generate/control-flow-migration/util.ts` L517–555 （▶ の行: 522–523, 525, 528–529, 535–538, 543, 552–553）

```ts
517 │   function traverseNodes(nodeList: any[]): void {
518 │     for (const node of nodeList) {
519 │       if (node.attrs) {
520 │         for (const attr of node.attrs) {
521 │           if (
522 ▶             (attr.name === '*ngTemplateOutlet' || attr.name === '[ngTemplateOutlet]') &&
523 ▶             attr.value?.split(';')[0]?.trim() === templateName
524 │           ) {
525 ▶             isReferencedInTemplateOutlet = true;
526 │           }
527 │ 
528 ▶           if (attr.name.trim() === templateNameWithHash) {
529 ▶             count++;
530 │           }
531 │         }
532 │       }
533 │ 
534 │       if (node.children) {
535 ▶         if (node.name === 'for') {
536 ▶           for (const child of node.children) {
537 ▶             if (child.value?.includes(templateName)) {
538 ▶               count++;
539 │             }
540 │           }
541 │         }
542 │ 
543 ▶         traverseNodes(node.children);
544 │       }
545 │     }
546 │   }
547 │ 
548 │   traverseNodes(nodes);
549 │ 
550 │   return {
551 │     isReferencedInTemplateOutlet,
552 ▶     totalCount: isReferencedInTemplateOutlet
553 ▶       ? count + PRIORITY_WEIGHT_TEMPLATE_REFERENCE_BY_OUTLET
554 │       : count,
555 │   };
```

1. **528〜530 行目：`#名前` の属性 1 つにつき 1**

   ふつうは定義している `ng-template` の 1 回です。
2. **535〜541 行目：`@for` のブロックの直下の文字に名前が含まれるたびに 1**

   2 段目が `*ngFor` の `template: tpl` から作った印（Alternate の印）を数えるためですが、537 行目は `includes` の部分一致です。
3. **522〜526 行目と 552〜554 行目：`ngTemplateOutlet` から参照されていれば、さらに 2**

   ほかから使われている `ng-template` を消さないための重み（`PRIORITY_WEIGHT_TEMPLATE_REFERENCE_BY_OUTLET`）です。

この回数は、`processNgTemplates` が元の `ng-template` を消すかの判定（「回数と印の数が合う、または回数が印の数より 1 だけ多い」、[前の章](../mig/12-mig-control-flow.md)の 5 節）に使われます。デモの「`@for` の中の文字に ng-template の名前が含まれる」では、`#row` の回数が、定義の 1 と、`@for` の中の文字 `arrow`・`narrow` の 2 で 3 になり、印は 1 つなので消す条件を満たさず、使われなくなった `<ng-template #row>` が結果に残りました（22.2.7 の bundle でも同じ）。描画には何も出ない `ng-template` なので動きは変わりませんが、名前の部分一致で数えている例です。

📄 `angular/packages/core/schematics/ng-generate/control-flow-migration/util.ts` L577–599 （▶ の行: 581, 585, 587–589）

```ts
577 │ function getViewChildOrViewChildrenNames(sourceFile: ts.SourceFile): Array<string> {
578 │   const names: Array<string> = [];
579 │ 
580 │   function visit(node: ts.Node) {
581 ▶     if (ts.isDecorator(node) && ts.isCallExpression(node.expression)) {
582 │       const expr = node.expression;
583 │       if (
584 │         ts.isIdentifier(expr.expression) &&
585 ▶         (expr.expression.text === 'ViewChild' || expr.expression.text === 'ViewChildren')
586 │       ) {
587 ▶         const firstArg = expr.arguments[0];
588 ▶         if (firstArg && ts.isStringLiteral(firstArg)) {
589 ▶           names.push(firstArg.text);
590 │         }
591 │         return;
592 │       }
593 │     }
594 │     ts.forEachChild(node, visit);
595 │   }
596 │ 
597 │   visit(sourceFile);
598 │   return names;
599 │ }
```

📄 `angular/packages/core/schematics/ng-generate/control-flow-migration/util.ts` L601–622 （▶ の行: 611–612, 614–615）

```ts
601 │ function getTemplateReferences(template: string): string[] {
602 │   const parsed = parseTemplate(template);
603 │   if (parsed.tree === undefined) {
604 │     return [];
605 │   }
606 │ 
607 │   const templateNameRefWithoutHash: string[] = [];
608 │ 
609 │   function visitNodes(nodes: any) {
610 │     for (const node of nodes) {
611 ▶       if (node?.name === 'ng-template') {
612 ▶         templateNameRefWithoutHash.push(...node.attrs?.map((ref: any) => ref?.name?.slice(1)));
613 │       }
614 ▶       if (node.children) {
615 ▶         visitNodes(node.children);
616 │       }
617 │     }
618 │   }
619 │ 
620 │   visitNodes(parsed.tree.rootNodes);
621 │   return templateNameRefWithoutHash;
622 │ }
```

消してよい `ng-template` でも、コンポーネントのクラスが `@ViewChild('名前')`・`@ViewChildren('名前')` で文字列の名前を参照していれば残します。581〜590 行目は、デコレーターの識別子の文字列が `ViewChild` か `ViewChildren` で、1 つ目の引数が文字列のものを集めます（de2bfc09132、2025-03-09）。612 行目の `getTemplateReferences` は `ng-template` の**全部の属性の名前**の先頭 1 文字を落とした配列を返すので、`#ref` の `ref` のほかに、`i18n` から `18n` のような文字列も入ります。比べる相手は `@ViewChild` の名前だけなので、実害はありません。

## 5. CommonModule と import を消してよいか

📄 `angular/packages/core/schematics/ng-generate/control-flow-migration/types.ts` L59–77 （▶ の行: 59–60, 63–64, 76–77）

```ts
59 ▶ function pipeMatchRegExpFor(name: string): RegExp {
60 ▶   return new RegExp(`\\|\\s*${name}`);
61 │ }
62 │ 
63 ▶ const commonModulePipes = [
64 ▶   'date',
65 │   'async',
66 │   'currency',
67 │   'number',
68 │   'i18nPlural',
69 │   'i18nSelect',
70 │   'json',
71 │   'keyvalue',
72 │   'slice',
73 │   'lowercase',
74 │   'uppercase',
75 │   'titlecase',
76 ▶   'percent',
77 ▶ ].map((name) => pipeMatchRegExpFor(name));
```

📄 `angular/packages/core/schematics/ng-generate/control-flow-migration/types.ts` L358–397 （▶ の行: 359, 361–362, 369, 371, 378–379, 384–385, 392, 396）

```ts
358 │   override visitElement(el: Element): void {
359 ▶     if (el.attrs.length > 0) {
360 │       for (const attr of el.attrs) {
361 ▶         if (this.hasDirectives(attr.name) || this.hasPipes(attr.value)) {
362 ▶           this.count++;
363 │         }
364 │       }
365 │     }
366 │     super.visitElement(el, null);
367 │   }
368 │ 
369 ▶   override visitBlock(ast: Block): void {
370 │     for (const blockParam of ast.parameters) {
371 ▶       if (this.hasPipes(blockParam.expression)) {
372 │         this.count++;
373 │       }
374 │     }
375 │     super.visitBlock(ast, null);
376 │   }
377 │ 
378 ▶   override visitText(ast: Text) {
379 ▶     if (this.hasPipes(ast.value)) {
380 │       this.count++;
381 │     }
382 │   }
383 │ 
384 ▶   override visitLetDeclaration(decl: LetDeclaration): void {
385 ▶     if (this.hasPipes(decl.value)) {
386 │       this.count++;
387 │     }
388 │     super.visitLetDeclaration(decl, null);
389 │   }
390 │ 
391 │   private hasDirectives(input: string): boolean {
392 ▶     return commonModuleDirectives.has(input);
393 │   }
394 │ 
395 │   private hasPipes(input: string): boolean {
396 ▶     return commonModulePipes.some((regexp) => regexp.test(input));
397 │   }
```

📄 `angular/packages/core/schematics/ng-generate/control-flow-migration/util.ts` L644–669 （▶ の行: 648, 651–653, 662–663, 665–666）

```ts
644 │ /**
645 │  * determines if the CommonModule can be safely removed from imports
646 │  */
647 │ export function canRemoveCommonModule(template: string): boolean {
648 ▶   const parsed = parseTemplate(template);
649 │   let removeCommonModule = false;
650 │   if (parsed.tree !== undefined) {
651 ▶     const visitor = new CommonCollector();
652 ▶     visitAll(visitor, parsed.tree.rootNodes);
653 ▶     removeCommonModule = visitor.count === 0;
654 │   }
655 │   return removeCommonModule;
656 │ }
657 │ 
658 │ /**
659 │  * removes imports from template imports and import declarations
660 │  */
661 │ export function removeImports(template: string, node: ts.Node, file: AnalyzedFile): string {
662 ▶   if (template.startsWith('imports') && ts.isPropertyAssignment(node)) {
663 ▶     const updatedImport = updateClassImports(node, file.removeCommonModule);
664 │     return updatedImport ?? template;
665 ▶   } else if (ts.isImportDeclaration(node) && checkIfShouldChange(node, file)) {
666 ▶     return updateImportDeclaration(node, file.removeCommonModule);
667 │   }
668 │   return template;
669 │ }
```

`CommonCollector` は元のテンプレート（書き換える前）の要素の属性、ブロックの引数、文字、`@let` の値に、`ngClass` などのディレクティブの属性の名前（392 行目）か、`| date` などのパイプ（396 行目）があるたびに数えます。パイプは 60 行目の正規表現 `\|\s*date` で探すので、`a || dateText` のような式でも当たり、`CommonModule` を残す側に倒れます。653 行目、0 なら `CommonModule` も消してよい、です。デモの「CommonModule を残すかの判定」では `[ngClass]` と `| date` で 2 になり、`removeCommonModule` は `false` でした。消すのは 662〜668 行目の `removeImports` で、`imports: […]` の範囲なら配列を、import 文の範囲なら文を書き直します。

📄 `angular/packages/core/schematics/ng-generate/control-flow-migration/migration.ts` L73–107 （▶ の行: 77–80, 87–88, 93, 95, 97, 103–104）

```ts
 73 │ 
 74 │     // when migrating an external template, we have to pass back
 75 │     // whether it's safe to remove the CommonModule to the
 76 │     // original component class source file
 77 ▶     if (
 78 ▶       templateType === 'templateUrl' &&
 79 ▶       analyzedFiles !== null &&
 80 ▶       analyzedFiles.has(file.sourceFile.fileName)
 81 │     ) {
 82 │       const componentFile = analyzedFiles.get(file.sourceFile.fileName)!;
 83 │       componentFile.getSortedRanges();
 84 │       // we have already checked the template file to see if it is safe to remove the imports
 85 │       // and common module. This check is passed off to the associated .ts file here so
 86 │       // the class knows whether it's safe to remove from the template side.
 87 ▶       componentFile.removeCommonModule = file.removeCommonModule;
 88 ▶       componentFile.canRemoveImports = file.canRemoveImports;
 89 │ 
 90 │       // At this point, we need to verify the component class file doesn't have any other imports
 91 │       // that prevent safe removal of common module. It could be that there's an associated ngmodule
 92 │       // and in that case we can't safely remove the common module import.
 93 ▶       componentFile.verifyCanRemoveImports();
 94 │     }
 95 ▶     file.verifyCanRemoveImports();
 96 │ 
 97 ▶     errors = [
 98 │       ...ifResult.errors,
 99 │       ...forResult.errors,
100 │       ...switchResult.errors,
101 │       ...caseResult.errors,
102 │     ];
103 ▶   } else if (file.canRemoveImports) {
104 ▶     migrated = removeImports(template, node, file);
105 │   }
106 │ 
107 │   return {migrated, errors};
```

📄 `angular/packages/core/schematics/ng-generate/control-flow-migration/types.ts` L329–352 （▶ の行: 334–335, 338–341, 344, 348–349）

```ts
329 │   /**
330 │    * This verifies whether a component class is safe to remove module imports.
331 │    * It is only run on .ts files.
332 │    */
333 │   verifyCanRemoveImports() {
334 ▶     const importDeclaration = this.importRanges.find((r) => r.type === 'importDeclaration');
335 ▶     const instances = lookupIdentifiersInSourceFile(this.sourceFile, importWithCommonRemovals);
336 │     let foundImportDeclaration = false;
337 │     let count = 0;
338 ▶     for (let range of this.importRanges) {
339 ▶       for (let instance of instances) {
340 ▶         if (instance.getStart() >= range.start && instance.getEnd() <= range.end!) {
341 ▶           if (range === importDeclaration) {
342 │             foundImportDeclaration = true;
343 │           }
344 ▶           count++;
345 │         }
346 │       }
347 │     }
348 ▶     if (instances.size !== count && importDeclaration !== undefined && foundImportDeclaration) {
349 ▶       importDeclaration.remove = false;
350 │     }
351 │   }
352 │ }
```

📄 `angular/packages/core/schematics/ng-generate/control-flow-migration/identifier-lookup.ts` L11–24 （▶ の行: 16–18, 20）

```ts
11 │ export function lookupIdentifiersInSourceFile(
12 │   sourceFile: ts.SourceFile,
13 │   names: string[],
14 │ ): Set<ts.Identifier> {
15 │   const results = new Set<ts.Identifier>();
16 ▶   const visit = (node: ts.Node): void => {
17 ▶     if (ts.isIdentifier(node) && names.includes(node.text)) {
18 ▶       results.add(node);
19 │     }
20 ▶     ts.forEachChild(node, visit);
21 │   };
22 │   visit(sourceFile);
23 │   return results;
24 │ }
```

外部テンプレートの `.html` を移行したときは、77〜94 行目でその結果の旗をコンポーネントの `.ts` の `AnalyzedFile` に写します。`.html` を先に移行するのはこのためです（前の章の 1 節）。93 行目と 95 行目の `verifyCanRemoveImports` は、ファイルの中の `NgIf`・`CommonModule` などの識別子を全部数え（335 行目、`lookupIdentifiersInSourceFile` は名前が一致する識別子を全部集めるだけ）、import の範囲の中にあるものの数と比べます。合わなければ（同じファイルの NgModule の `imports` でも使っているなど）、348〜350 行目で import 文の範囲の `remove` を `false` にし、import 文は残します。103〜105 行目、テンプレートでない範囲（`imports` の配列と import 文）は `removeImports` に回ります。

📄 `angular/packages/core/schematics/ng-generate/control-flow-migration/util.ts` L57–74 （▶ の行: 58–60, 67–69, 71–72）

```ts
57 │ function checkIfShouldChange(decl: ts.ImportDeclaration, file: AnalyzedFile) {
58 ▶   const range = file.importRanges.find((r) => r.type === 'importDeclaration');
59 ▶   if (range === undefined || !range.remove) {
60 ▶     return false;
61 │   }
62 │ 
63 │   // should change if you can remove the common module
64 │   // if it's not safe to remove the common module
65 │   // and that's the only thing there, we should do nothing.
66 │   const clause = decl.getChildAt(1) as ts.ImportClause;
67 ▶   return !(
68 ▶     !file.removeCommonModule &&
69 ▶     clause.namedBindings &&
70 │     ts.isNamedImports(clause.namedBindings) &&
71 ▶     clause.namedBindings.elements.length === 1 &&
72 ▶     clause.namedBindings.elements[0].getText() === 'CommonModule'
73 │   );
74 │ }
```

📄 `angular/packages/core/schematics/ng-generate/control-flow-migration/util.ts` L119–150 （▶ の行: 127–128, 131–133, 135, 137, 145）

```ts
119 │ function updateClassImports(
120 │   propAssignment: ts.PropertyAssignment,
121 │   removeCommonModule: boolean,
122 │ ): string | null {
123 │   const printer = ts.createPrinter();
124 │   const importList = propAssignment.initializer;
125 │ 
126 │   // Can't change non-array literals.
127 ▶   if (!ts.isArrayLiteralExpression(importList)) {
128 ▶     return null;
129 │   }
130 │ 
131 ▶   const removals = removeCommonModule ? importWithCommonRemovals : importRemovals;
132 ▶   const elements = importList.elements.filter(
133 ▶     (el) => !ts.isIdentifier(el) || !removals.includes(el.text),
134 │   );
135 ▶   if (elements.length === importList.elements.length) {
136 │     // nothing changed
137 ▶     return null;
138 │   }
139 │   const updatedElements = ts.factory.updateArrayLiteralExpression(importList, elements);
140 │   const updatedAssignment = ts.factory.updatePropertyAssignment(
141 │     propAssignment,
142 │     propAssignment.name,
143 │     updatedElements,
144 │   );
145 ▶   return printer.printNode(
146 │     ts.EmitHint.Unspecified,
147 │     updatedAssignment,
148 │     updatedAssignment.getSourceFile(),
149 │   );
150 │ }
```

import 文は、範囲の `remove` が立っていて、「`CommonModule` を消してはいけないのに、名前が `CommonModule` だけ」の場合を除いて書き直します（67〜73 行目）。`imports: […]` は、配列リテラルでなければ 127〜129 行目で触らず、識別子の名前が消す候補のものを外します（132〜134 行目）。何も外れなければ 137 行目で `null` を返し、元の文字列のままです。

## 6. デモ：段ごとに集めた要素と、書き換えの順

> **🧪 DEMO — テンプレートを入れると、4 つの段が何を集め、どう書き換えたか（記録）**
>
> 記録のスクリプト（`rec-cf-parse.mjs`）は、8576f161ae4 の `control-flow-migration/*.ts` と `utils/parse_html.ts` を TypeScript で JS にし、npm の `@angular/compiler` 22.2.7 の上で、段ごとに `ElementCollector` と `calculateNesting` を呼んで集めた要素を書き出し、その段の関数（`migrateIf` など）の結果を次の段に渡しました。位置は、**その段に入ってきた文字列**の中の位置（0 から）です。`◬`・`✢` は書き換えた範囲の印、`___<<<ɵɵngControlFlowMigration_0ɵɵ>>>名前…___` は `ng-template` を後で差し込む印です。
>
> 名前の付いた ng-template はありません。
>
> 22.2.7 の bundle の結果と一致。`removeCommonModule`：true。コンポーネントの .ts の差：
>
> ▶ [このデモはサイトで動かせます](https://angular-deep-dive-cyan.vercel.app/chapter/migx-control-flow-parse)

## テストと直し方

spec は `packages/core/schematics/test/control_flow_migration_spec.ts` で、`describe('control flow migration (ng update)')`（16 行目）の下の `template`（4226 行目）・`imports`（5783 行目）・`error handling`（6588 行目）と、`nested structures`（3368 行目）がこの章の範囲です。ng-template の回数は 4320 行目「should remove a template thats only used in control flow」・4389 行目「… with ngTemplateOutlet」・4620 行目「should migrate multiple if/else using the same ng-template」、`@ViewChild` は 6824・6858・6892 行目、CommonModule は 5784〜6411 行目の 16 件、重複した名前は 6610 行目です。

📄 `走らせたコマンドと結果（../angular、8576f161ae4、2026-12-01）`

```
cd ~/angular-research/angular   # 8576f161ae4
pnpm bazel test //packages/core/schematics/test:test --nocache_test_results --test_output=all \
  "--test_arg=--filter=control flow migration"
# 8 shard で 10 specs, 8 shard で 11 specs（合計 168 specs）, 0 failures
//packages/core/schematics/test:test                                     PASSED in 130.2s
INFO: Elapsed time: 197.129s（ビルド込み）
```

4 節の部分一致を直すなら、`analyzeTemplateUsage` の 537 行目を、Alternate の印（`getPlaceholder(名前, PlaceholderKind.Alternate)` の文字列）が含まれるかで数える形にします。spec は `template` の describe に、デモの「`@for` の中の文字に ng-template の名前が含まれる」と同じ入力で `<ng-template #row>` が消えることを見る it を足します。

## 聞かれそうな質問

**Q. このマイグレーションは Angular のコンパイラを使いますか？**

テンプレートの解析に `@angular/compiler` の HTML のパーサーは使いますが、型チェッカーも Angular の解析も使いません。プログラムは TypeScript だけ（`index.ts` 59 行目）、コンポーネントはデコレーターの識別子の文字列で探します（`util.ts` 185〜190 行目）。

**Q. 入れ子の段はどう決まりますか？**

同じ段で集めた要素どうしで、前の要素の終わりより前で始まるかで決まります（`getNestedCount`、259〜265 行目）。外に出たら積んだ終わりの位置を捨てて数え直します（268〜269 行目）。

**Q. else に使った ng-template が消えずに残るのはどんなときですか？**

`ngTemplateOutlet` からも参照されているとき（回数に 2 が足される、552〜554 行目）、`@ViewChild('名前')` で参照されているとき（577〜599 行目）、それと、`@for` の中の文字に名前が部分一致して回数が増えたとき（537 行目）です。

**Q. CommonModule はいつ消えますか？**

書き換える前のテンプレートに `ngClass` などの属性も `| date` などのパイプも無いときだけです（`canRemoveCommonModule`、647〜656 行目）。そのうえで、ファイルの中の識別子の数が import の範囲の中の数と合わなければ、import 文は残します（`verifyCanRemoveImports`、348〜350 行目）。

## 読み終えて

- ファイルからは、`Component` という名前のデコレーターのテンプレートの範囲と、`@angular/common` の import の範囲を拾う。型は使わない。
- 段ごとに解析し直し、`ElementCollector` が要素・属性・else/then・別名を集め、`getNestedCount` が同じ段の中の入れ子を数える。
- `ng-template` は `#名前`、`@for` の中の文字、`ngTemplateOutlet` の重みで回数を数え、消すかを決める。文字は部分一致で数える。
- `CommonModule` は書き換える前のテンプレートで判定し、ファイルの識別子の数で import 文を残すかを決める。

---

← 前: [bootstrapModule を bootstrapApplication に：standalone-bootstrap.ts](04-migx-standalone-bootstrap.md)  
次: [@if・@for・@switch を書く：ifs・fors・switches・cases](06-migx-control-flow-blocks.md) →
