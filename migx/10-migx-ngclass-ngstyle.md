[目次](../README.md) › [マイグレーションの読み残し：standalone・制御フロー・inject・signal の移行を行で埋める](README.md) › 第 10 回 / 全 12 回

# ngClass と ngStyle を class と style に、CommonModule を分ける

> ngclass-to-class-migration・ngstyle-to-style-migration の util と本体、common-to-standalone-migration：オブジェクトのリテラルを \[class.x\] と \[style.x\] に分ける条件、移せない形、CommonModule を NgIf などの個別の import に置き換える流れ。

angular/angular · 読了 約 12 分 · 中核 · [サイトで読む（デモが動きます）](https://angular-deep-dive-cyan.vercel.app/chapter/migx-ngclass-ngstyle)

---

この章で分かること: `ngclass-to-class-migration` と `ngstyle-to-style-migration` が、テンプレートの文字列をどう 1 本にまとめて書き換え、`imports` の配列から `NgClass`・`NgStyle`・`CommonModule` をどう外すかと、`common-to-standalone-migration` が `CommonModule` を `NgIf`・`DatePipe` などに分けるときの入口と配列の作り直しです。\[ngClass\]・\[ngStyle\] の形を切り替えた記録で、移る形・移らない形・意味が変わる形を確かめます。

読む対象は `packages/core/schematics/ng-generate/` の `ngclass-to-class-migration/`（`index.ts`・`ngclass-to-class-migration.ts`・`util.ts`）、`ngstyle-to-style-migration/util.ts`、`common-to-standalone-migration/`（`migration.ts`・`util.ts`）の、まだ引かれていない行です。「オブジェクトのリテラルのときだけ移す」判定の中心（`NgClassCollector.visitElement`）と ngStyle の 2 つの穴は[テンプレートの書き換えの章](../mig/14-mig-template-rewrites.md)、CommonModule の使い方を正規表現で探す部分は[import の掃除の章](../mig/15-mig-cleanup-imports.md)にあります。

1. [1. standalone への移行の入口](01-migx-standalone-modes.md)
2. [2. 宣言を standalone にする](02-migx-to-standalone.md)
3. [3. 要らなくなった NgModule を消す](03-migx-prune-modules.md)
4. [4. bootstrapApplication に切り替える](04-migx-standalone-bootstrap.md)
5. [5. 制御フローへの移行の解析](05-migx-control-flow-parse.md)
6. [6. @if・@for・@switch を書く](06-migx-control-flow-blocks.md)
7. [7. inject() への移行の分析](07-migx-inject-analysis.md)
8. [8. inject() への移行の書き換え](08-migx-inject-rewrite.md)
9. [9. signal input への移行の内側](09-migx-signal-input-internals.md)
10. **10. ngClass と ngStyle**（この章）
11. [11. クエリと output の移行の残り](11-migx-queries-outputs.md)
12. [12. spec と issue](12-migx-tests-issues.md)

> [!WARNING]
> **ハマりどころ**
>
> この章の引用は 8576f161ae4（22.2.0-next.7）ですが、記録に使った npm の 22.2.7 の ngclass-to-class の bundle は、新しい本家の 9ab611de284（2026-09-21、v22.3.0 の枝）と同じ変更を含んでいます。関数ごとに比べると、22.2.7 の bundle は新しい本家の util.ts と一致し、8576f161ae4 とは `NgClassCollector` と `extractPropertyValue` が違いました。違いは「文字列と配列の \[ngClass\] も移す」「値に `"` があれば属性を `'` で囲む」の 2 つで、3 節に書きます。ngstyle と common-to-standalone は 8576f161ae4 と同じ振る舞いでした。

## 1. 入口：クラスごとの結果を集め、テンプレートを 1 本の文字列で書き換える

📄 `angular/packages/core/schematics/ng-generate/ngclass-to-class-migration/index.ts` L20–32 （▶ の行: 21, 24–26, 28–29）

```ts
20 │   return async (tree, context) => {
21 ▶     await runMigrationInDevkit({
22 │       tree,
23 │       getMigration: (fs) =>
24 ▶         new NgClassMigration({
25 ▶           migrateSpaceSeparatedKey: options.migrateSpaceSeparatedKey,
26 ▶           shouldMigrate: (file) => {
27 │             return (
28 ▶               file.rootRelativePath.startsWith(fs.normalize(options.path)) &&
29 ▶               !/(^|\/)node_modules\//.test(file.rootRelativePath)
30 │             );
31 │           },
32 │         }),
```

📄 `angular/packages/core/schematics/ng-generate/ngclass-to-class-migration/ngclass-to-class-migration.ts` L147–171 （▶ の行: 147, 154, 158–159, 162, 166–168）

```ts
147 ▶   override async analyze(info: ProgramInfo): Promise<Serializable<NgClassCompilationUnitData>> {
148 │     const {sourceFiles, program} = info;
149 │     const typeChecker = program.getTypeChecker();
150 │     const ngClassReplacements: Array<NgClassMigrationData> = [];
151 │     const filesWithNgClassDeclarations = new Set<ts.SourceFile>();
152 │     const filesToRemoveCommonModule = new Set<ProjectFileID>();
153 │ 
154 ▶     for (const sf of sourceFiles) {
155 │       const file = projectFile(sf, info);
156 │       const classResults: ClassMigrationResult[] = [];
157 │ 
158 ▶       ts.forEachChild(sf, (node: ts.Node) => {
159 ▶         if (!ts.isClassDeclaration(node)) {
160 │           return;
161 │         }
162 ▶         if (this.config.shouldMigrate && !this.config.shouldMigrate(file)) {
163 │           return;
164 │         }
165 │ 
166 ▶         const result = this.processClass(node, file, info, typeChecker);
167 ▶         if (result !== null) {
168 ▶           classResults.push(result);
169 │         }
170 │       });
171 │ 
```

3 つの移行はどれも Tsurge の Funnel の形（分析の段階で置き換えまで作る。[Tsurge の章](../mig/04-mig-tsurge.md)）で、`runMigrationInDevkit` が tsconfig ごとに `analyze` を呼びます。path は 28 行目で tsconfig の根からの相対パスの先頭と比べ、29 行目で `node_modules` の下を外します。158 行目の `ts.forEachChild(sf, …)` はファイルの一番上の文だけを見るので、関数の中で宣言したクラスは対象になりません。クラスごとの結果（`canRemoveNgClass`・`canRemoveCommonModule`）を「ファイルの全部のクラスで消せるか」にまとめる続きは[テンプレートの書き換えの章](../mig/14-mig-template-rewrites.md)の引用です。

📄 `angular/packages/core/schematics/ng-generate/ngclass-to-class-migration/util.ts` L45–78 （▶ の行: 45–46, 51–52, 56–57, 63, 66–67, 76–77）

```ts
45 ▶   const parsed = parseTemplate(template);
46 ▶   if (!parsed.tree || !parsed.tree.rootNodes.length) {
47 │     return {
48 │       migrated: template,
49 │       changed: false,
50 │       replacementCount: 0,
51 ▶       canRemoveNgClass: true,
52 ▶       canRemoveCommonModule: false,
53 │     };
54 │   }
55 │ 
56 ▶   const visitor = new NgClassCollector(template, componentNode, typeChecker);
57 ▶   visitAll(visitor, parsed.tree.rootNodes, config);
58 │ 
59 │   let newTemplate = template;
60 │   let changedOffset = 0;
61 │   let replacementCount = 0;
62 │ 
63 ▶   for (const {start, end, replacement} of visitor.replacements) {
64 │     const currentLength = newTemplate.length;
65 │ 
66 ▶     newTemplate = replaceTemplate(newTemplate, replacement, start, end, changedOffset);
67 ▶     changedOffset += newTemplate.length - currentLength;
68 │     replacementCount++;
69 │   }
70 │ 
71 │   const changed = newTemplate !== template;
72 │   return {
73 │     migrated: newTemplate,
74 │     changed,
75 │     replacementCount,
76 ▶     canRemoveNgClass: visitor.skippedNgClassCount === 0,
77 ▶     canRemoveCommonModule: changed ? canRemoveCommonModule(newTemplate) : false,
78 │   };
```

📄 `angular/packages/core/schematics/ng-generate/ngclass-to-class-migration/util.ts` L244–263 （▶ の行: 251, 259–260, 262）

```ts
244 │ function replaceTemplate(
245 │   template: string,
246 │   replaceValue: string,
247 │   start: number,
248 │   end: number,
249 │   offset: number,
250 │ ) {
251 ▶   return template.slice(0, start + offset) + replaceValue + template.slice(end + offset);
252 │ }
253 │ 
254 │ /**
255 │  * Visitor class that scans Angular templates and collects replacements
256 │  * for [ngClass] bindings that use static object literals.
257 │  */
258 │ export class NgClassCollector extends RecursiveVisitor {
259 ▶   readonly replacements: {start: number; end: number; replacement: string}[] = [];
260 ▶   skippedNgClassCount = 0;
261 │   private originalTemplate: string;
262 ▶   private isNgClassImported: boolean = true; // Default to true (permissive)
263 │ 
```

1. **45〜54 行目：テンプレートを解析する**

   `parseTemplate`（[テンプレートの章](../mig/06-mig-templates.md)）が失敗するか中身が空なら、何もしません。このとき 51 行目の `canRemoveNgClass: true` で返すので、そのクラスは「NgClass を消してよい」側に数えられます。
2. **56・57 行目：要素を歩いて置き換えを集める**

   `NgClassCollector` が `{start, end, replacement}` を `replacements`（259 行目）に積み、移せなかった \[ngClass\] を 260 行目で数えます。
3. **63〜69 行目：前から順に当て、ずれを足していく**

   置き換えのたびに長さが変わるので、67 行目で差を `changedOffset` に足し、251 行目で元の位置に足して切り貼りします。集める順は要素の出てくる順なので、前から当てれば足すだけで済みます。
4. **76・77 行目：消してよいか**

   移せなかった \[ngClass\] が 0 なら NgClass を、書き換えたテンプレートに CommonModule の指示子もパイプも無ければ CommonModule を消してよい、と答えます。

## 2. オブジェクトのリテラルを TypeScript で読む

📄 `angular/packages/core/schematics/ng-generate/ngclass-to-class-migration/util.ts` L405–438 （▶ の行: 411, 413, 418–419, 424, 429–431, 434）

```ts
405 │ 
406 │ /**
407 │  * Parses expression as TypeScript object literal
408 │  */
409 │ function parseAsObjectLiteral(expr: string): ts.ObjectLiteralExpression | null {
410 │   try {
411 ▶     const sourceFile = ts.createSourceFile(
412 │       'temp.ts',
413 ▶       `const obj = ${expr}`,
414 │       ts.ScriptTarget.Latest,
415 │       true,
416 │     );
417 │ 
418 ▶     const variableStatement = sourceFile.statements[0];
419 ▶     if (!ts.isVariableStatement(variableStatement)) {
420 │       return null;
421 │     }
422 │ 
423 │     const declaration = variableStatement.declarationList.declarations[0];
424 ▶     if (!declaration.initializer || !ts.isObjectLiteralExpression(declaration.initializer)) {
425 │       return null;
426 │     }
427 │ 
428 │     // Manage invalid syntax ngClass="{class1 class2}"
429 ▶     const content = expr.slice(1, -1).trim();
430 ▶     if (content && !content.includes(':') && content.includes(' ') && !content.includes(',')) {
431 ▶       return null;
432 │     }
433 │ 
434 ▶     return declaration.initializer;
435 │   } catch (error) {
436 │     return null;
437 │   }
438 │ }
```

属性の値の文字列を `const obj = …` の形にして TypeScript のパーサーに渡し（413 行目）、最初の文の初期化子がオブジェクトのリテラルかを見ます。テンプレートの式の文法ではなく TypeScript の文法で読んでいる点に注意します。429〜432 行目は `{class1 class2}` のような書き方（コロンもカンマも無く空白だけ）を外す行です。TypeScript はこれを「短縮のプロパティが 2 つ」とエラー回復して読むので、文字列で弾いています。

📄 `angular/packages/core/schematics/ng-generate/ngclass-to-class-migration/util.ts` L507–540 （▶ の行: 512–513, 535–536, 539）

```ts
507 │ /**
508 │  * Extracts text from property value
509 │  */
510 │ function extractPropertyValue(initializer: ts.Expression): string | null {
511 │   // String literals: 'value' or "value"
512 ▶   if (ts.isStringLiteral(initializer)) {
513 ▶     return `'${initializer.text}'`;
514 │   }
515 │ 
516 │   // Numeric literals: 42, 3.14
517 │   if (ts.isNumericLiteral(initializer)) {
518 │     return initializer.text;
519 │   }
520 │ 
521 │   // Boolean and null keywords
522 │   if (initializer.kind === ts.SyntaxKind.TrueKeyword) {
523 │     return 'true';
524 │   }
525 │ 
526 │   if (initializer.kind === ts.SyntaxKind.FalseKeyword) {
527 │     return 'false';
528 │   }
529 │ 
530 │   if (initializer.kind === ts.SyntaxKind.NullKeyword) {
531 │     return 'null';
532 │   }
533 │ 
534 │   // Identifiers: isActive, condition, etc.
535 ▶   if (ts.isIdentifier(initializer)) {
536 ▶     return initializer.text;
537 │   }
538 │ 
539 ▶   return initializer.getText();
540 │ }
```

キーが 1 つなら `[class.キー]="値"` を作ります。8576f161ae4 の 513 行目は文字列のリテラルの値を `'…'` で包み直し、ほかの式は 539 行目で元の文字列のまま使います。22.2.7（と新しい本家）では、文字列は元の書き方のまま（`getText()`）にし、属性の値に `"` があれば属性を `'` で囲む `buildAttribute` を通します。記録の「属性を一重引用符で書いた」は `[class]='{"active": isActive, "big": isBig}'` になり、属性が壊れません。もう 1 つの違いは、`[ngClass]="'card primary'"`（文字列）と `[ngClass]="['card', 'primary']"`（空白の無い文字列の配列）を `[class]` にそのまま渡すことです。8576f161ae4 の spec は 902 行目で「文字列は移さない」を固めていて、22.2.7 の結果とは逆です。

## 3. imports の配列から NgClass を外す

📄 `angular/packages/core/schematics/ng-generate/ngclass-to-class-migration/util.ts` L101–136 （▶ の行: 101, 103, 108, 110, 116–119, 125, 128–129）

```ts
101 ▶   const componentDecorator = decorators.find((decorator) => decorator.name === 'Component');
102 │ 
103 ▶   if (!componentDecorator || !componentDecorator.args || componentDecorator.args.length === 0) {
104 │     return null;
105 │   }
106 │ 
107 │   // Use PartialEvaluator to evaluate the decorator metadata
108 ▶   const decoratorMetadata = evaluator.evaluate(componentDecorator.args[0]);
109 │ 
110 ▶   if (!decoratorMetadata || typeof decoratorMetadata !== 'object') {
111 │     return null;
112 │   }
113 │ 
114 │   // Get the actual AST node for the imports property
115 │   const componentDecoratorNode = componentDecorator.node;
116 ▶   if (
117 ▶     !ts.isDecorator(componentDecoratorNode) ||
118 ▶     !ts.isCallExpression(componentDecoratorNode.expression) ||
119 ▶     !ts.isObjectLiteralExpression(componentDecoratorNode.expression.arguments[0])
120 │   ) {
121 │     return null;
122 │   }
123 │ 
124 │   const objLiteral = componentDecoratorNode.expression.arguments[0];
125 ▶   const importsProperty = objLiteral.properties.find(
126 │     (p): p is ts.PropertyAssignment =>
127 │       ts.isPropertyAssignment(p) &&
128 ▶       p.name.getText() === 'imports' &&
129 ▶       ts.isArrayLiteralExpression(p.initializer),
130 │   );
131 │ 
132 │   if (!importsProperty || !ts.isArrayLiteralExpression(importsProperty.initializer)) {
133 │     return null;
134 │   }
135 │ 
136 │   const importsArray = importsProperty.initializer;
```

📄 `angular/packages/core/schematics/ng-generate/ngclass-to-class-migration/util.ts` L137–176 （▶ の行: 137–139, 143–144, 147, 152–153, 164–166, 171–172）

```ts
137 ▶   const elementsToRemove = new Set<string>([ngClassStr]);
138 ▶   if (removeCommonModule) {
139 ▶     elementsToRemove.add(commonModuleImportsStr);
140 │   }
141 │ 
142 │   const originalElements = importsArray.elements;
143 ▶   const filteredElements = originalElements.filter(
144 ▶     (el) => !ts.isIdentifier(el) || !elementsToRemove.has(el.text),
145 │   );
146 │ 
147 ▶   if (filteredElements.length === originalElements.length) {
148 │     return null; // No changes needed.
149 │   }
150 │ 
151 │   // If the array becomes empty, remove the entire `imports` property.
152 ▶   if (filteredElements.length === 0) {
153 ▶     const removalRange = getPropertyRemovalRange(importsProperty);
154 │     return new Replacement(
155 │       file,
156 │       new TextUpdate({
157 │         position: removalRange.start,
158 │         end: removalRange.end,
159 │         toInsert: '',
160 │       }),
161 │     );
162 │   }
163 │ 
164 ▶   const printer = ts.createPrinter();
165 ▶   const newArray = ts.factory.updateArrayLiteralExpression(importsArray, filteredElements);
166 ▶   const newText = printer.printNode(ts.EmitHint.Unspecified, newArray, classNode.getSourceFile());
167 │ 
168 │   return new Replacement(
169 │     file,
170 │     new TextUpdate({
171 ▶       position: importsArray.getStart(),
172 ▶       end: importsArray.getEnd(),
173 │       toInsert: newText,
174 │     }),
175 │   );
176 │ }
```

📄 `angular/packages/core/schematics/ng-generate/ngclass-to-class-migration/util.ts` L178–206 （▶ の行: 190, 194–196, 198, 201–202, 205）

```ts
178 │ function getPropertyRemovalRange(property: ts.ObjectLiteralElementLike): {
179 │   start: number;
180 │   end: number;
181 │ } {
182 │   const parent = property.parent;
183 │   if (!ts.isObjectLiteralExpression(parent)) {
184 │     return {start: property.getStart(), end: property.getEnd()};
185 │   }
186 │ 
187 │   const properties = parent.properties;
188 │   const propertyIndex = properties.indexOf(property);
189 │ 
190 ▶   if (properties.length === 1) {
191 │     const sourceFile = property.getSourceFile();
192 │     let end = property.getEnd();
193 │     const textAfter = sourceFile.text.substring(end, parent.getEnd());
194 ▶     const commaIndex = textAfter.indexOf(',');
195 ▶     if (commaIndex !== -1) {
196 ▶       end += commaIndex + 1;
197 │     }
198 ▶     return {start: property.getFullStart(), end};
199 │   }
200 │ 
201 ▶   if (propertyIndex === 0) {
202 ▶     return {start: property.getFullStart(), end: properties[1].getFullStart()};
203 │   }
204 │ 
205 ▶   return {start: properties[propertyIndex - 1].getEnd(), end: property.getEnd()};
206 │ }
```

`@Component` の引数のオブジェクトから `imports` の配列を探し（125〜130 行目）、名前が `NgClass`（と、消してよければ `CommonModule`）の識別子を外します（143〜145 行目）。108 行目でメタデータを部分評価しますが、結果は 110 行目で「オブジェクトか」を見るだけで、その後は使いません（関数の前のコメントは「ReflectionHost と PartialEvaluator で頑丈に」）。比べるのは識別子の文字列なので、`import {NgClass as C}` と書いて `imports: [C]` にしていると外れません。配列が空になれば 152〜161 行目で `imports` のプロパティごと消し、範囲は `getPropertyRemovalRange` が前後のカンマを含めて決めます。空にならなければ 165・166 行目で配列を作り直して印刷します。

## 4. ngStyle：同じ骨組みと、変数を移す bestEffortMode

📄 `angular/packages/core/schematics/ng-generate/ngstyle-to-style-migration/util.ts` L236–266 （▶ の行: 238, 249–252, 255–256, 263–264）

```ts
236 │ class NgStyleCollector extends RecursiveVisitor {
237 │   readonly replacements: {start: number; end: number; replacement: string}[] = [];
238 ▶   private isNgStyleImported: boolean = true; // Default to true (permissive)
239 │ 
240 │   constructor(
241 │     private originalTemplate: string,
242 │     componentNode: ts.ClassDeclaration,
243 │     typeChecker: ts.TypeChecker,
244 │   ) {
245 │     super();
246 │ 
247 │     // If we have enough information, check if NgStyle is actually imported.
248 │     // If not, we can confidently disable the migration for this component.
249 ▶     if (componentNode && typeChecker) {
250 ▶       const imports = getImportSpecifiers(componentNode.getSourceFile(), commonModuleStr, [
251 ▶         ngStyleStr,
252 ▶         commonModuleImportsStr,
253 │       ]);
254 │ 
255 ▶       if (imports.length === 0) {
256 ▶         this.isNgStyleImported = false;
257 │       }
258 │     }
259 │   }
260 │ 
261 │   override visitElement(element: Element, config: MigrationConfig) {
262 │     // If NgStyle is not imported, do not attempt to migrate.
263 ▶     if (!this.isNgStyleImported) {
264 ▶       return;
265 │     }
266 │ 
```

📄 `angular/packages/core/schematics/ng-generate/ngstyle-to-style-migration/util.ts` L382–410 （▶ の行: 388–389, 394–395, 399–400, 404–405）

```ts
382 │ function extractStyleBindings(
383 │   objectLiteral: ts.ObjectLiteralExpression,
384 │ ): {key: string; value: string}[] | null {
385 │   const result: {key: string; value: string}[] = [];
386 │ 
387 │   for (const property of objectLiteral.properties) {
388 ▶     if (ts.isShorthandPropertyAssignment(property)) {
389 ▶       return null;
390 │     } else if (ts.isPropertyAssignment(property)) {
391 │       const keyText = extractPropertyKey(property.name);
392 │       const valueText = extractPropertyValue(property.initializer);
393 │ 
394 ▶       if (keyText === '' && valueText) {
395 ▶         result.push({key: '', value: valueText});
396 │         continue;
397 │       }
398 │ 
399 ▶       if (!keyText || !valueText) {
400 ▶         return null;
401 │       }
402 │ 
403 │       result.push({key: keyText, value: valueText});
404 ▶     } else {
405 ▶       return null;
406 │     }
407 │   }
408 │ 
409 │   return result;
410 │ }
```

ngstyle-to-style の util.ts は ngclass の util.ts とほとんど同じ形です。違いは 3 つあります。255・256 行目、ファイルが @angular/common から `NgStyle` も `CommonModule` も import していなければ、263・264 行目で要素を 1 つも見ずに戻ります。388・389 行目、短縮のプロパティ（`{color}`）があればオブジェクトごと移しません。そして `bestEffortMode` では、オブジェクトのリテラルでない値（変数など）も、属性の名前の `[ngStyle]` だけを `[style]` に変えて移します（記録の「変数（bestEffortMode）」）。`NgStyle` は `KeyValueDiffer` でオブジェクトの中身の変化を毎回比べますが、`[style]` の束縛は実行時の `checkStylingMap`（packages/core/src/render3/instructions/styling.ts）が `bindingUpdated` で「前と同じオブジェクトか」だけを見るので、同じオブジェクトの中身を書き換えても描き直しません。`bestEffortMode` で変数を移すと、この違いがそのまま残ります（schema の説明は「Enables the migration of object references」）。

📄 `angular/packages/core/schematics/ng-generate/ngstyle-to-style-migration/util.ts` L186–220 （▶ の行: 196, 200–201, 204–205, 209）

```ts
186 │ export function calculateImportReplacements(
187 │   info: ProgramInfo,
188 │   sourceFiles: Set<ts.SourceFile>,
189 │   filesToRemoveCommonModule: Set<ProjectFileID>,
190 │ ) {
191 │   const importReplacements: Record<
192 │     ProjectFileID,
193 │     {add: Replacement[]; addAndRemove: Replacement[]}
194 │   > = {};
195 │ 
196 ▶   const importManager = new ImportManager();
197 │   for (const sf of sourceFiles) {
198 │     const file = projectFile(sf, info);
199 │ 
200 ▶     // Always remove NgStyle if it's imported directly.
201 ▶     importManager.removeImport(sf, ngStyleStr, commonModuleStr);
202 │ 
203 │     // Conditionally remove CommonModule if it's no longer needed.
204 ▶     if (filesToRemoveCommonModule.has(file.id)) {
205 ▶       importManager.removeImport(sf, commonModuleImportsStr, commonModuleStr);
206 │     }
207 │ 
208 │     const addRemove: Replacement[] = [];
209 ▶     applyImportManagerChanges(importManager, addRemove, [sf], info);
210 │ 
211 │     if (addRemove.length > 0) {
212 │       importReplacements[file.id] = {
213 │         add: [],
214 │         addAndRemove: addRemove,
215 │       };
216 │     }
217 │   }
218 │ 
219 │   return importReplacements;
220 │ }
```

import 文の側は 200・201 行目の「いつも NgStyle を消す」です。ngclass の側は「移せなかった \[ngClass\] が残るファイルでは消さない」に直してありますが（[テンプレートの書き換えの章](../mig/14-mig-template-rewrites.md)）、ngstyle にはその条件が無く、変えられなかった \[ngStyle\] が残っても消えます。

## 5. CommonModule を分ける：入口と、配列の作り直し

📄 `angular/packages/core/schematics/ng-generate/common-to-standalone-migration/migration.ts` L29–58 （▶ の行: 32–33, 35, 50, 53, 57）

```ts
29 │ /**
30 │  * Angular Common to Standalone migration.
31 │  *
32 ▶  * This migration converts standalone components and Angular modules from using
33 ▶  * CommonModule to importing individual directives and pipes.
34 │  */
35 ▶ export class CommonToStandaloneMigration extends TsurgeFunnelMigration<
36 │   CommonModuleCompilationUnitData,
37 │   CommonModuleCompilationUnitData
38 │ > {
39 │   constructor(private readonly config: MigrationConfig = {}) {
40 │     super();
41 │   }
42 │ 
43 │   override async analyze(
44 │     info: ProgramInfo,
45 │   ): Promise<Serializable<CommonModuleCompilationUnitData>> {
46 │     const fileReplacements: Replacement[] = [];
47 │     const references: CommonModuleReference[] = [];
48 │     const filesWithNeededImports = new Map<string, string[]>();
49 │ 
50 ▶     for (const sf of info.sourceFiles) {
51 │       const file = projectFile(sf, info);
52 │ 
53 ▶       if (this.config.shouldMigrate && !this.config.shouldMigrate(file)) {
54 │         continue;
55 │       }
56 │ 
57 ▶       this.visitSourceFile(sf, info, fileReplacements, references, filesWithNeededImports);
58 │     }
```

📄 `angular/packages/core/schematics/ng-generate/common-to-standalone-migration/migration.ts` L145–181 （▶ の行: 150–153, 167, 171, 173, 177–178）

```ts
145 │     const nodeDecorators = ts.getDecorators(node);
146 │     if (!nodeDecorators) return null;
147 │ 
148 │     const decorators = getAngularDecorators(typeChecker, nodeDecorators);
149 │ 
150 ▶     // Only process Component decorators, not Directive or other Angular decorators
151 ▶     for (const decorator of decorators) {
152 ▶       if (decorator.name === 'Component') {
153 ▶         return this.analyzeComponentDecorator(node, decorator, typeChecker);
154 │       }
155 │     }
156 │ 
157 │     return null;
158 │   }
159 │ 
160 │   private analyzeComponentDecorator(
161 │     node: ts.ClassDeclaration,
162 │     decorator: {node: ts.Decorator; name: string},
163 │     typeChecker: ts.TypeChecker,
164 │   ): CommonModuleReference | null {
165 │     const decoratorNode = decorator.node;
166 │ 
167 ▶     if (!ts.isCallExpression(decoratorNode.expression)) {
168 │       return null;
169 │     }
170 │ 
171 ▶     const config = decoratorNode.expression.arguments[0];
172 │ 
173 ▶     if (!ts.isObjectLiteralExpression(config)) {
174 │       return null;
175 │     }
176 │ 
177 ▶     if (hasCommonModuleInImports(node, typeChecker)) {
178 ▶       return {node};
179 │     }
180 │ 
181 │     return null;
```

32・33 行目のクラスのコメントと、schema.json の path の説明（「components and modules」）は NgModule も移すと書いていますが、150 行目のコメントのとおり処理するのは `@Component` だけです（呼び出し側も [import の掃除の章](../mig/15-mig-cleanup-imports.md)の引用で `Component` だけに絞っています）。記録の「NgModule の imports」は変わらず、ログは「Migrated 0 CommonModule references」でした。171〜175 行目でメタデータがオブジェクトのリテラルかを確かめたあと、177 行目の `hasCommonModuleInImports` がもう一度デコレーターを探し直します。

📄 `angular/packages/core/schematics/ng-generate/common-to-standalone-migration/util.ts` L203–238 （▶ の行: 208–209, 214, 220, 224, 230, 232, 235）

```ts
203 │ export function hasCommonModuleInImports(
204 │   componentNode: ts.ClassDeclaration,
205 │   typeChecker: ts.TypeChecker,
206 │ ): boolean {
207 │   // First check if there's a CommonModule in the imports array
208 ▶   const reflector = new TypeScriptReflectionHost(typeChecker);
209 ▶   const decorators = reflector.getDecoratorsOfDeclaration(componentNode);
210 │   if (!decorators) {
211 │     return false;
212 │   }
213 │ 
214 ▶   const decorator = decorators.find((decorator) => decorator.name === 'Component');
215 │   if (!decorator?.node) {
216 │     return false;
217 │   }
218 │ 
219 │   const decoratorNode = decorator.node;
220 ▶   if (
221 │     !ts.isDecorator(decoratorNode) ||
222 │     !ts.isCallExpression(decoratorNode.expression) ||
223 │     decoratorNode.expression.arguments.length === 0 ||
224 ▶     !ts.isObjectLiteralExpression(decoratorNode.expression.arguments[0])
225 │   ) {
226 │     return false;
227 │   }
228 │ 
229 │   const metadata = decoratorNode.expression.arguments[0];
230 ▶   const importsProperty = metadata.properties.find(
231 │     (p): p is ts.PropertyAssignment =>
232 ▶       ts.isPropertyAssignment(p) && p.name?.getText() === 'imports',
233 │   );
234 │ 
235 ▶   if (!importsProperty || !ts.isArrayLiteralExpression(importsProperty.initializer)) {
236 │     return false;
237 │   }
238 │ 
```

📄 `angular/packages/core/schematics/ng-generate/common-to-standalone-migration/util.ts` L94–130 （▶ の行: 94, 98, 106, 122, 124, 127）

```ts
 94 ▶ function createCommonModuleImportsArrayRemoval(
 95 │   classNode: ts.ClassDeclaration,
 96 │   file: ProjectFile,
 97 │   typeChecker: ts.TypeChecker,
 98 ▶   neededImports: string[],
 99 │ ): Replacement | null {
100 │   const reflector = new TypeScriptReflectionHost(typeChecker);
101 │   const decorators = reflector.getDecoratorsOfDeclaration(classNode);
102 │   if (!decorators) {
103 │     return null;
104 │   }
105 │ 
106 ▶   const decorator = decorators.find((decorator) => decorator.name === 'Component');
107 │   if (!decorator?.node) {
108 │     return null;
109 │   }
110 │ 
111 │   const decoratorNode = decorator.node;
112 │   if (
113 │     !ts.isDecorator(decoratorNode) ||
114 │     !ts.isCallExpression(decoratorNode.expression) ||
115 │     decoratorNode.expression.arguments.length === 0 ||
116 │     !ts.isObjectLiteralExpression(decoratorNode.expression.arguments[0])
117 │   ) {
118 │     return null;
119 │   }
120 │ 
121 │   const metadata = decoratorNode.expression.arguments[0];
122 ▶   const importsProperty = metadata.properties.find(
123 │     (p): p is ts.PropertyAssignment =>
124 ▶       ts.isPropertyAssignment(p) && p.name?.getText() === 'imports',
125 │   );
126 │ 
127 ▶   if (!importsProperty || !ts.isArrayLiteralExpression(importsProperty.initializer)) {
128 │     return null;
129 │   }
130 │ 
```

📄 `angular/packages/core/schematics/ng-generate/common-to-standalone-migration/util.ts` L157–188 （▶ の行: 157, 159, 169–171, 177–178, 183–184）

```ts
157 ▶     // For standalone components, keep imports: [] instead of removing the property entirely
158 │     const printer = ts.createPrinter();
159 ▶     const emptyArray = ts.factory.createArrayLiteralExpression([]);
160 │     const newText = printer.printNode(
161 │       ts.EmitHint.Unspecified,
162 │       emptyArray,
163 │       classNode.getSourceFile(),
164 │     );
165 │ 
166 │     return new Replacement(
167 │       file,
168 │       new TextUpdate({
169 ▶         position: importsArray.getStart(),
170 ▶         end: importsArray.getEnd(),
171 ▶         toInsert: newText,
172 │       }),
173 │     );
174 │   }
175 │ 
176 │   const printer = ts.createPrinter();
177 ▶   const newArray = ts.factory.updateArrayLiteralExpression(importsArray, newElements);
178 ▶   const newText = printer.printNode(ts.EmitHint.Unspecified, newArray, classNode.getSourceFile());
179 │ 
180 │   return new Replacement(
181 │     file,
182 │     new TextUpdate({
183 ▶       position: importsArray.getStart(),
184 ▶       end: importsArray.getEnd(),
185 │       toInsert: newText,
186 │     }),
187 │   );
188 │ }
```

配列は、CommonModule を外して（[import の掃除の章](../mig/15-mig-cleanup-imports.md)の引用の続き）、要る名前を並べ替えて後ろに足します。全部が消えた場合、ngclass の側はプロパティごと消しましたが、こちらは 157 行目のコメントのとおり `imports: []` を残します（記録の「制御フローのブロックだけ」）。要る名前はテンプレートの文字列を正規表現で探して決めるので、HTML のコメントの中の `*ngIf` も数えます（記録の「コメントの中の \*ngIf」は `NgIf` を import に足しました）。

## 6. 記録：\[ngClass\]・\[ngStyle\] の形と、CommonModule の分け方

記録のスクリプトは npm の `@angular/core@22.2.7` の 3 つの移行を `SchematicTestRunner` で走らせました（spec と同じ準備に、根の `node_modules` を足したもの）。どの入力も 1 つの standalone のコンポーネントのファイルです。

> **🧪 ngClass・ngStyle・CommonModule の移行（22.2.7 の記録）**
>
> `ngclass-to-class-migration`（option `{}`）:  書き換えられました。ログ「-&gt; Migrated 1 ngClass to class in 1 files.」
>
> ▶ [このデモはサイトで動かせます](https://angular-deep-dive-cyan.vercel.app/chapter/migx-ngclass-ngstyle)

| 入力 | 結果（22.2.7） | 行 |
| --- | --- | --- |
| `[ngClass]="{active: isActive}"` | `[class.active]="isActive"`、`NgClass` の import と `imports` が消える | 2・3 節 |
| キー 2 つのオブジェクト | `[class]="{…}"` | [テンプレートの書き換えの章](../mig/14-mig-template-rewrites.md) |
| 文字列・配列 | `[class]="'card primary'"`・`[class]="['card', 'primary']"`（8576f161ae4 では移さない） | 2 節 |
| 変数・空白を含むキー | 変わらない。空白を含むキーは `migrateSpaceSeparatedKey` で `[class.card]`・`[class.primary]` に分ける | — |
| `class="card" ngClass="primary"` | `class="card" class="primary"`。compiler-cli でコンパイルすると静的なクラスは `primary` だけになり、`card` が落ちる | 下の段落 |
| 移せるものと移せないもの | 移せる方だけ変わり、`NgClass` は残る | 1 節の 76 行目 |
| `[ngStyle]="styles"` | 変わらない。`bestEffortMode` で `[style]="styles"` | 4 節 |
| \*ngIf・\*ngFor・date | `imports: [DatePipe, NgFor, NgIf]` | 5 節 |
| NgModule の CommonModule | 変わらない | 5 節の 150〜153 行目 |

括弧の無い `ngClass="primary"` は、[テンプレートの書き換えの章](../mig/14-mig-template-rewrites.md)で読んだ `visitElement` の後半で `class="primary"` に置き換わります。同じ要素に `class` の属性が既にあると、`class` が 2 つになります。手元で npm の `@angular/compiler-cli` 22.2.7 の `NgtscProgram` に `<div class="card" class="primary"></div>` のテンプレートをコンパイルさせると、診断は 0 件で、出力の `consts` は `[[1, "primary"]]`（1 は静的なクラスの印）でした。`NgClass` なら両方のクラスが付いていたので、書き換えで `card` が消えます。

## テストと直し方

| spec | 固めているもの |
| --- | --- |
| `ng-generate/ngclass-to-class-migration/ngclass_to_class_migration_spec.ts`（47 件、target は同じディレクトリの `:test`）：`should migrate single condition with ngClass not binding`（462）、imports の配列の 6 件（586〜719）、CommonModule の 4 件（744〜835）、`should not migrate string literal class list`（902） | 1〜3 節。括弧の無い ngClass と既存の class が並ぶ入力は無い |
| `test/ngstyle_to_style_migration_spec.ts`（19 件）：`should not migrate a shorthand assignment`（185）、`NgStyle migration bestEffortMode option`（470） | 4 節 |
| `test/common_to_standalone_migration_spec.ts`（46 件）：`when component is not standalone`（839）、`should handle JavaScript strings and comments that contain directive-like text`（1422） | 5 節。1422 行目の入力には本物の `*ngIf` もあり、コメントの中だけの形は無い。NgModule の入力も無い |

📄 `走らせたコマンドと結果`

```
$ cd ~/angular-research/angular   # 8576f161ae4、読むだけ
$ pnpm bazel test //packages/core/schematics/ng-generate/ngclass-to-class-migration:test --nocache_test_results --test_output=all
47 specs, 0 failures
//packages/core/schematics/ng-generate/ngclass-to-class-migration:test   PASSED in 1.4s
$ pnpm bazel test //packages/core/schematics/test:test --nocache_test_results --test_output=all \
    "--test_arg=--filter=^(NgStyle migration|Common → standalone imports migration) "
（16 の shard の合計）65 specs, 0 failures   # NgStyle の 2 つの describe で 19、Common で 46
//packages/core/schematics/test:test                                     PASSED in 2.4s
```

直すとしたら、次の場所です。

- **ngclass の `visitElement`（360〜366 行目、[テンプレートの書き換えの章](../mig/14-mig-template-rewrites.md)の引用）**: 同じ要素に `class` の属性があれば、値を足して 1 つの `class` にするか、移さない。ngStyle の `style` も同じ形です。spec は 462 行目の隣に足します。
- **common-to-standalone の 32・33 行目のコメントと schema.json の説明**: 実装に合わせるなら「components」だけにします。NgModule も移すなら 150〜153 行目と、呼び出し側の `Component` の絞り込みを広げる形です。
- **common-to-standalone の正規表現**: コメントを先に取り除いてから探す。spec は 1422 行目の隣に「コメントの中だけ」の it を足します。

## 聞かれそうな質問

**Q. \[ngClass\]="{a: x, b: y}" はなぜ \[class.a\] と \[class.b\] に分けない？**

`[class]` もオブジェクトを受け取るので、キーがどれも 1 つのクラス名なら `[class]="{…}"` にそのまま渡せます。空白を含むキーは `[class]` が受け付けないので、`migrateSpaceSeparatedKey` のときだけ 1 つずつに分けます。

**Q. \[ngClass\]="'a b'" は移る？**

引用した 8576f161ae4 では移らず（spec の 902 行目）、npm の 22.2.7 では `[class]="'a b'"` に移りました。22.2.7 の bundle が新しい本家の 9ab611de284 と同じ変更を含んでいるからです。

**Q. import {NgClass as C} と書いていたら？**

テンプレートは書き換わりますが、`imports` の配列の `C` は 144 行目の名前の比べ方に当たらないので残ります。

**Q. CommonModule を使っている NgModule は分けてくれる？**

分けません。クラスのコメントと schema の説明は modules も含めていますが、150〜153 行目で `@Component` だけを処理します。

**Q. ngStyle を外したのに NgStyle の import が消えてビルドが落ちた**

ngstyle の 200・201 行目は、変えられなかった \[ngStyle\] が残っていても NgStyle を消します。ngclass の側のような「全部移せたか」の条件がありません。

## 読み終えて

- ngClass と ngStyle の移行はテンプレートを 1 本の文字列として前から書き換え、置き換えのたびのずれを足していきます。
- 値は TypeScript のパーサーで読み、`imports` の配列は識別子の名前で外すので、別名の import は外れません。
- npm の 22.2.7 の ngclass は 8576f161ae4 より新しく、文字列・配列も移し、属性の引用符も選びます。
- 括弧の無い `ngClass` と既存の `class` が並ぶと `class` が 2 つになり、コンパイル後は後ろの 1 つだけが残ります。
- common-to-standalone はコンポーネントだけを処理し、要る名前を正規表現で探すので、コメントの中の `*ngIf` も数えます。

---

← 前: [signal input への移行の内側の残り：入力の検出・流れの解析・変換](09-migx-signal-input-internals.md)  
次: [クエリと output の移行の残り：signal-queries・output・model-output](11-migx-queries-outputs.md) →
