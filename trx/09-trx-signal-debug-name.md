[目次](../README.md) › [コードを書き出す側の読み残し：translator・import の管理・JIT 向けの変換を行で埋める](README.md) › 第 9 回 / 全 12 回

# signal に debugName を自動で足す変換

> transform/src/implicit\_signal\_debug\_name\_transform.ts：変数の宣言・x.y = … の代入・クラスのフィールドの 3 つの形と、識別子の文字で関数の表を引く見つけ方、型チェッカーで @angular/core の名前つき import までたどる確かめ方、名前の取り方と getText() が投げたときの扱い、オプションの位置の決め方と ngDevMode の条件付きの書き換え。別名・名前空間・入れ子・jit: true の input では付かないこと。

angular/angular · 読了 約 12 分 · 発展 · [サイトで読む（デモが動きます）](https://angular-deep-dive-cyan.vercel.app/chapter/trx-signal-debug-name)

---

この章で分かること：ngtsc が emit の最後に足す `signalMetadataTransform` が、`signal(0)` などの呼び出しを**どの形のときだけ**見つけ、「Angular から import した記号か」をどう確かめ、名前をどこから取るかを行で読みます。変数・フィールド・`this` への代入・別名の import・名前空間・Angular 以外の signal・入れ子・`jit: true` を本物で書き換え、**付く場合と付かない場合の境目**を確かめます。

読む対象は packages/compiler-cli/src/ngtsc/transform/src/implicit\_signal\_debug\_name\_transform.ts です。実行時に debugName がどこで使われるか、「ngDevMode ? \[...\] : \[\]」の形で足す行（58〜92 行目）と対象の関数の表（224〜237 行目）は[signals-debug の章](../signals/18-signals-debug.md)の 8 節で読みました。ここではその前後――見つけ方と確かめ方――を読みます。

1. [1. 出力 AST を直す（1）文](01-trx-translator-statements.md)
2. [2. 出力 AST を直す（2）式](02-trx-translator-expressions.md)
3. [3. AstFactory の約束](03-trx-ast-factory.md)
4. [4. TypeScriptAstFactory](04-trx-typescript-factory.md)
5. [5. 型の翻訳](05-trx-type-translator.md)
6. [6. ImportManager](06-trx-import-manager.md)
7. [7. import の使い回しと変換](07-trx-import-reuse.md)
8. [8. Ivy の変換の読み残し](08-trx-ivy-transform-rest.md)
9. **9. signal の debugName**（この章）
10. [10. JIT 向けのデコレーターの書き下し](10-trx-jit-downlevel.md)
11. [11. signal の input などの JIT 変換](11-trx-jit-initializer.md)
12. [12. spec と issue](12-trx-tests-issues.md)

## 1. 入口：signalMetadataTransform

📄 `angular/packages/compiler-cli/src/ngtsc/transform/src/implicit_signal_debug_name_transform.ts` L491–512 （▶ の行: 491, 494–496, 499–500, 503–504, 507, 510）

```ts
491 ▶ export function signalMetadataTransform(program: ts.Program): ts.TransformerFactory<ts.SourceFile> {
492 │   return (context: ts.TransformationContext) =>
493 │     (rootNode: ts.SourceFile): ts.SourceFile => {
494 ▶       const visit: ts.Visitor = (node) => {
495 ▶         if (isVariableDeclarationCase(node)) {
496 ▶           return transformVariableDeclaration(program, node);
497 │         }
498 │ 
499 ▶         if (isPropertyAssignmentCase(node)) {
500 ▶           return transformPropertyAssignment(program, node);
501 │         }
502 │ 
503 ▶         if (isPropertyDeclarationCase(node)) {
504 ▶           return transformPropertyDeclaration(program, node);
505 │         }
506 │ 
507 ▶         return ts.visitEachChild(node, visit, context);
508 │       };
509 │ 
510 ▶       return ts.visitNode(rootNode, visit) as ts.SourceFile;
511 │     };
512 │ }
```

ngtsc の `prepareEmit` は before の変換の**最後**にこれを置きます（core/src/compiler.ts:888、[ngtsc 第 3 回](../ngtsc/03-ngtsc-compiler-ticket.md)）。Ivy の変換・default import・JIT の変換のあとなので、見る木は「すでに ɵcmp などを足した木」です。条件は無く、Angular のクラスがないファイルにも当たります。

1. **495〜505 行目：3 つの形のどれかに当たれば、書き換えて返す**

   当たったノードの**子は訪問しません**。507 行目の `visitEachChild` は、当たらなかったときだけです。
2. **その結果、入れ子の signal には付かない**

   `const outer = computed(() => { const inner = signal(1); … })` は、外側の `outer` の宣言に 495 行目で当たり、その中の `inner` は見られません（記録の「computed の中の signal」）。逆に、当たらない形（`effect(…)` の式文など）の中は 507 行目で降りていくので、その中の `const x = signal(…)` には付きます。

## 2. 3 つの形を見つける

📄 `angular/packages/compiler-cli/src/ngtsc/transform/src/implicit_signal_debug_name_transform.ts` L119–144 （▶ の行: 130, 134, 138–140, 143）

````ts
119 │ /**
120 │  *
121 │  * Determines if the node is a variable declaration with a call expression initializer.
122 │  * Ex:
123 │  * ```ts
124 │  * const mySignal = signal(123);
125 │  * ```
126 │  */
127 │ function isVariableDeclarationCase(
128 │   node: ts.Node,
129 │ ): node is ts.VariableDeclaration & {initializer: ts.CallExpression} {
130 ▶   if (!ts.isVariableDeclaration(node)) {
131 │     return false;
132 │   }
133 │ 
134 ▶   if (!node.initializer || !ts.isCallExpression(node.initializer)) {
135 │     return false;
136 │   }
137 │ 
138 ▶   let expression = node.initializer.expression;
139 ▶   if (ts.isPropertyAccessExpression(expression)) {
140 ▶     expression = expression.expression;
141 │   }
142 │ 
143 ▶   return ts.isIdentifier(expression) && isSignalFunction(expression);
144 │ }
````

📄 `angular/packages/compiler-cli/src/ngtsc/transform/src/implicit_signal_debug_name_transform.ts` L160–189 （▶ の行: 163, 166, 171, 175, 179, 183–185, 188）

```ts
160 │ function isPropertyAssignmentCase(node: ts.Node): node is ts.ExpressionStatement & {
161 │   expression: ts.BinaryExpression & {right: ts.CallExpression; left: ts.PropertyAccessExpression};
162 │ } {
163 ▶   if (!ts.isExpressionStatement(node)) {
164 │     return false;
165 │   }
166 ▶   if (!ts.isBinaryExpression(node.expression)) {
167 │     return false;
168 │   }
169 │ 
170 │   const binaryExpression = node.expression;
171 ▶   if (binaryExpression.operatorToken.kind !== ts.SyntaxKind.EqualsToken) {
172 │     return false;
173 │   }
174 │ 
175 ▶   if (!ts.isCallExpression(binaryExpression.right)) {
176 │     return false;
177 │   }
178 │ 
179 ▶   if (!ts.isPropertyAccessExpression(binaryExpression.left)) {
180 │     return false;
181 │   }
182 │ 
183 ▶   let expression = binaryExpression.right.expression;
184 ▶   if (ts.isPropertyAccessExpression(expression)) {
185 ▶     expression = expression.expression;
186 │   }
187 │ 
188 ▶   return ts.isIdentifier(expression) && isSignalFunction(expression);
189 │ }
```

📄 `angular/packages/compiler-cli/src/ngtsc/transform/src/implicit_signal_debug_name_transform.ts` L191–220 （▶ の行: 205, 209, 213, 215–216, 219）

````ts
191 │ /**
192 │  *
193 │  * Determines if the node is a property declaration with a call expression initializer.
194 │  *
195 │  * Ex:
196 │  * ```ts
197 │  * class MyClass {
198 │  *   mySignal: Signal<number> = signal(123);
199 │  * }
200 │  * ```
201 │  */
202 │ function isPropertyDeclarationCase(
203 │   node: ts.Node,
204 │ ): node is ts.PropertyDeclaration & {initializer: ts.CallExpression} {
205 ▶   if (!ts.isPropertyDeclaration(node)) {
206 │     return false;
207 │   }
208 │ 
209 ▶   if (!(node.initializer && ts.isCallExpression(node.initializer))) {
210 │     return false;
211 │   }
212 │ 
213 ▶   let expression = node.initializer.expression;
214 │ 
215 ▶   if (ts.isPropertyAccessExpression(expression)) {
216 ▶     expression = expression.expression;
217 │   }
218 │ 
219 ▶   return ts.isIdentifier(expression) && isSignalFunction(expression);
220 │ }
````

1. **形の判定は構文だけ**

   変数の宣言（130 行目）、`a.b = 呼び出し` の式文（163〜181 行目）、クラスのプロパティの宣言（205 行目）の 3 つで、初期値・右辺が呼び出しであることを確かめます。179 行目は左辺が「何かのプロパティ」かだけを見るので、`this.count = …` に限らず `state.count = …` にも当たります（記録の「this でないオブジェクトへの代入」）。
2. **139〜141・184〜186・215〜217 行目：a.b(…) なら a を見る**

   `input.required()`・`viewChild.required()` の `input`・`viewChild` を取り出すためです。`core.signal(…)` なら `core` になります。
3. **143・188・219 行目：名前で表を引く**

   次の `isSignalFunction` です。

📄 `angular/packages/compiler-cli/src/ngtsc/transform/src/implicit_signal_debug_name_transform.ts` L295–316 （▶ の行: 296, 298, 304, 308–310）

```ts
295 │ function isSignalFunction(expression: ts.Identifier): boolean {
296 ▶   const text = expression.text;
297 │ 
298 ▶   return signalFunctions.has(text);
299 │ }
300 │ 
301 │ function isRequiredInputFunction(expression: ts.Expression): boolean {
302 │   // Check for a property access expression that uses the 'required' property on `input` or `model`
303 │   if (
304 ▶     ts.isPropertyAccessExpression(expression) &&
305 │     ts.isIdentifier(expression.name) &&
306 │     ts.isIdentifier(expression.expression)
307 │   ) {
308 ▶     const accessName = expression.name.text;
309 ▶     const parentName = expression.expression.text;
310 ▶     if (accessName === 'required' && (parentName === 'input' || parentName === 'model')) {
311 │       return true;
312 │     }
313 │   }
314 │ 
315 │   return false;
316 │ }
```

296〜298 行目、**ソースに書いた識別子の文字**で、224〜237 行目の表（[signals-debug](../signals/18-signals-debug.md)で引用。signal・computed・linkedSignal・input・model・viewChild 系・effect・resource・httpResource）を引きます。`import {signal as s}` の `s(0)` はここで外れ、`core.signal(0)` は `core` が表に無いので外れます。301〜316 行目の `isRequiredInputFunction` は、オプションの位置（5 節）を決めるための判定で、`input` と `model` の `.required` だけです。

## 3. Angular から import した記号か

📄 `angular/packages/compiler-cli/src/ngtsc/transform/src/implicit_signal_debug_name_transform.ts` L239–276 （▶ の行: 252–253, 257, 263–264, 268–269, 273）

````ts
239 │ /**
240 │  *
241 │  * Determines if a node is an expression that references an @angular/core imported symbol.
242 │  * Ex:
243 │  * ```ts
244 │  * import { signal } from '@angular/core';
245 │  * const mySignal = signal(123); // expressionIsUsingAngularImportedSymbol === true
246 │  * ```
247 │  */
248 │ function expressionIsUsingAngularImportedSymbol(
249 │   program: ts.Program,
250 │   expression: ts.Expression,
251 │ ): boolean {
252 ▶   const symbol = program.getTypeChecker().getSymbolAtLocation(expression);
253 ▶   if (symbol === undefined) {
254 │     return false;
255 │   }
256 │ 
257 ▶   const declarations = symbol.declarations;
258 │   if (declarations === undefined || declarations.length === 0) {
259 │     return false;
260 │   }
261 │ 
262 │   // climb up the tree from the import specifier to the import declaration
263 ▶   const importSpecifier = declarations[0];
264 ▶   if (!ts.isImportSpecifier(importSpecifier)) {
265 │     return false;
266 │   }
267 │ 
268 ▶   const namedImports = importSpecifier.parent;
269 ▶   if (!ts.isNamedImports(namedImports)) {
270 │     return false;
271 │   }
272 │ 
273 ▶   const importsClause = namedImports.parent;
274 │   if (!ts.isImportClause(importsClause)) {
275 │     return false;
276 │   }
````

📄 `angular/packages/compiler-cli/src/ngtsc/transform/src/implicit_signal_debug_name_transform.ts` L277–293 （▶ の行: 278–281, 286–287, 289–291）

```ts
277 │ 
278 ▶   const importDeclaration = importsClause.parent;
279 ▶   if (
280 ▶     !ts.isImportDeclaration(importDeclaration) ||
281 ▶     !ts.isStringLiteral(importDeclaration.moduleSpecifier)
282 │   ) {
283 │     return false;
284 │   }
285 │ 
286 ▶   const specifier = importDeclaration.moduleSpecifier.text;
287 ▶   const packageName = signalFunctions.get(expression.getText());
288 │   return (
289 ▶     specifier !== undefined &&
290 ▶     packageName !== undefined &&
291 ▶     (specifier === `@angular/${packageName}` || specifier.startsWith(`@angular/${packageName}/`))
292 │   );
293 │ }
```

1. **252〜266 行目：記号の最初の宣言が「名前つきの import の要素」であること**

   型チェッカーで識別子の記号を取り、その宣言が `ImportSpecifier` か確かめます。自分で定義した `function signal()` は宣言が関数なので、ここで外れます。`import * as core` の名前空間も `ImportSpecifier` ではありません。
2. **268〜284 行目：import 宣言まで親をたどる**

   `ImportSpecifier` → `NamedImports` → `ImportClause` → `ImportDeclaration` の順です。
3. **286〜291 行目：import 元が @angular/core（または @angular/common）か**

   287 行目、表の引き方は `expression.getText()`、つまりローカルの名前です。291 行目、``startsWith(`@angular/${packageName}/`)`` なので `@angular/common/http` の `httpResource` も通ります。記録の「Angular 以外の signal」（`./my-signals` の `signal`）は 286〜291 行目で外れました。

> [!NOTE]
> **ポイント**
>
> 別名の import は 2 節の 296〜298 行目で外れるので、この関数まで来ません。仮に来ても 287 行目がローカルの名前で表を引くので、`import {signal as s}` は表に無く、`import {computed as signal}` なら `signal` の行が当たって `core` になります（どちらも同じ「core」なので結果は変わりません）。判定を「元の名前」（`importSpecifier.propertyName ?? importSpecifier.name`）で行っていないので、別名で書いた signal には debugName が付きません。

## 4. 書き換える：3 つの transform 関数

📄 `angular/packages/compiler-cli/src/ngtsc/transform/src/implicit_signal_debug_name_transform.ts` L318–347 （▶ の行: 322, 325–326, 329, 333, 335, 337, 342, 344–345）

```ts
318 │ function transformVariableDeclaration(
319 │   program: ts.Program,
320 │   node: ts.VariableDeclaration,
321 │ ): ts.VariableDeclaration {
322 ▶   if (!node.initializer || !ts.isCallExpression(node.initializer)) return node;
323 │ 
324 │   const expression = node.initializer.expression;
325 ▶   if (ts.isPropertyAccessExpression(expression)) {
326 ▶     if (!expressionIsUsingAngularImportedSymbol(program, expression.expression)) {
327 │       return node;
328 │     }
329 ▶   } else if (!expressionIsUsingAngularImportedSymbol(program, expression)) {
330 │     return node;
331 │   }
332 │ 
333 ▶   try {
334 │     // may throw if the node does not have a source file. Ignore this case for now
335 ▶     const nodeText = node.name.getText();
336 │ 
337 ▶     return ts.factory.updateVariableDeclaration(
338 │       node,
339 │       node.name,
340 │       node.exclamationToken,
341 │       node.type,
342 ▶       insertDebugNameIntoCallExpression(node.initializer, nodeText),
343 │     );
344 ▶   } catch {
345 ▶     return node;
346 │   }
347 │ }
```

📄 `angular/packages/compiler-cli/src/ngtsc/transform/src/implicit_signal_debug_name_transform.ts` L349–375 （▶ の行: 358, 360, 363, 367, 372）

```ts
349 │ function transformPropertyAssignment(
350 │   program: ts.Program,
351 │   node: ts.ExpressionStatement & {
352 │     expression: ts.BinaryExpression & {
353 │       right: ts.CallExpression;
354 │       left: ts.PropertyAccessExpression;
355 │     };
356 │   },
357 │ ): ts.ExpressionStatement {
358 ▶   const expression = node.expression.right.expression;
359 │   if (ts.isPropertyAccessExpression(expression)) {
360 ▶     if (!expressionIsUsingAngularImportedSymbol(program, expression.expression)) {
361 │       return node;
362 │     }
363 ▶   } else if (!expressionIsUsingAngularImportedSymbol(program, expression)) {
364 │     return node;
365 │   }
366 │ 
367 ▶   return ts.factory.updateExpressionStatement(
368 │     node,
369 │     ts.factory.createBinaryExpression(
370 │       node.expression.left,
371 │       node.expression.operatorToken,
372 ▶       insertDebugNameIntoCallExpression(node.expression.right, node.expression.left.name.text),
373 │     ),
374 │   );
375 │ }
```

📄 `angular/packages/compiler-cli/src/ngtsc/transform/src/implicit_signal_debug_name_transform.ts` L377–406 （▶ の行: 383, 385, 388, 392–394, 401, 403–404）

```ts
377 │ function transformPropertyDeclaration(
378 │   program: ts.Program,
379 │   node: ts.PropertyDeclaration,
380 │ ): ts.PropertyDeclaration {
381 │   if (!node.initializer || !ts.isCallExpression(node.initializer)) return node;
382 │ 
383 ▶   const expression = node.initializer.expression;
384 │   if (ts.isPropertyAccessExpression(expression)) {
385 ▶     if (!expressionIsUsingAngularImportedSymbol(program, expression.expression)) {
386 │       return node;
387 │     }
388 ▶   } else if (!expressionIsUsingAngularImportedSymbol(program, expression)) {
389 │     return node;
390 │   }
391 │ 
392 ▶   try {
393 ▶     // may throw if the node does not have a source file. Ignore this case for now.
394 ▶     const nodeText = node.name.getText();
395 │     return ts.factory.updatePropertyDeclaration(
396 │       node,
397 │       node.modifiers,
398 │       node.name,
399 │       node.questionToken,
400 │       node.type,
401 ▶       insertDebugNameIntoCallExpression(node.initializer, nodeText),
402 │     );
403 ▶   } catch {
404 ▶     return node;
405 │   }
406 │ }
```

1. **325〜331 行目：3 節の確かめ**

   2 節は名前の表だけ、ここで型チェッカーの確かめをします。安い判定で先に絞る順です。
2. **335・394 行目：名前はソースの文字**

   `node.name.getText()` は元のファイルの文字を読むので、変換で作り直された（ファイルを持たない）名前では投げます。334・393 行目のコメントのとおり、344・403 行目で握りつぶして元のノードを返します。代入の形（372 行目）だけは `.name.text` を読むので投げず、try もありません。

> [!WARNING]
> **ハマりどころ**
>
> 記録の「jit: true のコンポーネントの input()」では debugName が付きませんでした。1 節のとおりこの変換は JIT の変換（[第 11 回](11-trx-jit-initializer.md)）のあとに走り、JIT の変換の input\_function.ts:94 がプロパティを `member.name`（**文字列**）で作り直すので、名前がファイルを持たない識別子になり、394 行目が投げて 403 行目で元に戻ります。model と query の変換は `member.node.name`（元のノード）を渡すので付きます。新しい本家の 48b7e2ec868（2026-10-20）が input\_function.ts を `member.node.name` に直しました。記録の 22.2.7 にはまだ入っていません。

## 5. オプションをどこに足すか（と、説明のコメント）

📄 `angular/packages/compiler-cli/src/ngtsc/transform/src/implicit_signal_debug_name_transform.ts` L408–424 （▶ の行: 414, 417–419, 421, 423）

```ts
408 │ /**
409 │  * The function determines whether the target signal has an object-only definition, that includes
410 │  * both the computation logic and the options (unlike other signal-based primitives), or not.
411 │  * Ex: `linkedSignal` with computation, `resource`
412 │  */
413 │ function isSignalWithObjectOnlyDefinition(callExpression: ts.CallExpression): boolean {
414 ▶   const callExpressionText = callExpression.expression.getText();
415 │   const nodeArgs = Array.from(callExpression.arguments);
416 │ 
417 ▶   const isLinkedSignal = callExpressionText === 'linkedSignal';
418 ▶   const isComputationLinkedSignal =
419 ▶     isLinkedSignal && nodeArgs[0].kind === ts.SyntaxKind.ObjectLiteralExpression;
420 │ 
421 ▶   const isResource = callExpressionText === 'resource';
422 │ 
423 ▶   return isComputationLinkedSignal || isResource;
424 │ }
```

📄 `angular/packages/compiler-cli/src/ngtsc/transform/src/implicit_signal_debug_name_transform.ts` L35–57 （▶ の行: 43, 45, 47–51, 54, 57）

```ts
35 │ 
36 │   const debugNameProperty = ts.factory.createPropertyAssignment(
37 │     'debugName',
38 │     ts.factory.createStringLiteral(debugName),
39 │   );
40 │ 
41 │   let newArgs: ts.Expression[];
42 │ 
43 ▶   if (existingArg !== null) {
44 │     // If there's an existing object literal already, we transform it as follows:
45 ▶     // `signal(0, {equal})` becomes `signal(0, { ...(ngDevMode ? {debugName: "n"} : {}), equal })`.
46 │     // During minification the spread will be removed since it's pointing to an empty object.
47 ▶     const transformedArg = ts.factory.createObjectLiteralExpression([
48 ▶       ts.factory.createSpreadAssignment(
49 ▶         createNgDevModeConditional(
50 ▶           ts.factory.createObjectLiteralExpression([debugNameProperty]),
51 ▶           ts.factory.createObjectLiteralExpression(),
52 │         ),
53 │       ),
54 ▶       ...existingArg.properties,
55 │     ]);
56 │ 
57 ▶     newArgs = node.arguments.map((arg) => (arg === existingArg ? transformedArg : arg));
```

📄 `angular/packages/compiler-cli/src/ngtsc/transform/src/implicit_signal_debug_name_transform.ts` L95–117 （▶ の行: 102–103, 105, 108, 110）

```ts
 95 │ /**
 96 │  * Creates an expression in the form of `(ngDevMode ? <devModeExpression> : <prodModeExpression>)`.
 97 │  */
 98 │ function createNgDevModeConditional(
 99 │   devModeExpression: ts.Expression,
100 │   prodModeExpression: ts.Expression,
101 │ ): ts.ParenthesizedExpression {
102 ▶   ts.addSyntheticLeadingComment(
103 ▶     prodModeExpression,
104 │     ts.SyntaxKind.MultiLineCommentTrivia,
105 ▶     ' istanbul ignore next ',
106 │     false,
107 │   );
108 ▶   return ts.factory.createParenthesizedExpression(
109 │     ts.factory.createConditionalExpression(
110 ▶       ts.factory.createIdentifier('ngDevMode'),
111 │       undefined,
112 │       devModeExpression,
113 │       undefined,
114 │       prodModeExpression,
115 │     ),
116 │   );
117 │ }
```

オプションの位置は 15〜18 行目（[signals-debug](../signals/18-signals-debug.md)で引用）で、「引数なし」「`input`/`model` の `.required`」「オブジェクト 1 つで定義するもの」なら 1 番目、それ以外は 2 番目です。最後の判定が 413〜424 行目で、`linkedSignal({source, computation})`（419 行目、最初の引数がオブジェクト）と `resource(…)` です。414 行目もソースの文字で比べるので、ここも別名では効きません。

1. **43〜57 行目：オブジェクトがすでにあれば、先頭に混ぜる**

   `signal(0, {equal})` は `signal(0, { ...(ngDevMode ? {debugName: "count"} : {}), equal })` になります。先頭に置くので、ユーザーが書いた同じ名前のキーが後ろで勝ちます。本番では `{...{}, equal}` が残り、オブジェクトは作られます（配列の展開と違い、45〜46 行目のコメントの「縮小で消える」のは空の展開だけ）。
2. **102〜107 行目：本番の枝に「カバレッジの対象外」の印**

   テストでは `ngDevMode` が真なので偽の枝が通らず、カバレッジが 100% にならない、という問題への手当てです（dc4cf649b62）。

### コメントと実装の食い違い

📄 `angular/packages/compiler-cli/src/ngtsc/transform/src/implicit_signal_debug_name_transform.ts` L434–457 （▶ の行: 443, 455）

````ts
434 │  * Ex:
435 │  * ```ts
436 │  * import {signal} from '@angular/core';
437 │  * const mySignal = signal('Hello World');
438 │  * ```
439 │  *
440 │  * is transformed to:
441 │  * ```ts
442 │  * import {signal} from '@angular/core';
443 ▶  * const mySignal = signal('Hello World', ...(ngDevMode ? [{ debugName: "mySignal" }] : []));
444 │  * ```
445 │  *
446 │  * The transformer supports the following cases:
447 │  *
448 │  * # Variable declaration
449 │  * ```ts
450 │  * const mySignal = signal('Hello World');
451 │  * ```
452 │  *
453 │  * becomes
454 │  * ```
455 ▶  * const  mySignal = signal('Hello World', ...(ngDevMode ? [{ debugName: "mySignal" }] : []));
456 │  * ```
457 │  *
````

📄 `angular/packages/compiler-cli/src/ngtsc/transform/src/implicit_signal_debug_name_transform.ts` L458–490 （▶ の行: 463, 472, 480, 486）

````ts
458 │  * # Property assignment
459 │  * ```ts
460 │  * class MyClass {
461 │  *  mySignal: Signal<string>;
462 │  *  constructor() {
463 ▶  *    this.mySignal = signal('Hello World');
464 │  *  }
465 │  * }
466 │  * ```
467 │  * becomes
468 │  * ```ts
469 │  * class MyClass {
470 │  *  mySignal: Signal<string>;
471 │  *  constructor() {
472 ▶  *   this.mySignal = signal(...(ngDevMode ? ['Hello World', { debugName: "mySignal" }] : ['Hello World']));
473 │  *  }
474 │  * }
475 │  * ```
476 │  *
477 │  * # Property declaration
478 │  * ```ts
479 │  * class MyClass {
480 ▶  *   mySignal = signal('Hello World');
481 │  * }
482 │  * ```
483 │  * becomes
484 │  * ```ts
485 │  * class MyClass {
486 ▶  *  mySignal = signal(...(ngDevMode ? ['Hello World', { debugName: "mySignal" }] : ['Hello World']));
487 │  * }
488 │  * ```
489 │  *
490 │  */
````

関数の説明の 443・455 行目は今の形 `signal('Hello World', ...(ngDevMode ? [{ debugName }] : []))` ですが、472・486 行目は `signal(...(ngDevMode ? ['Hello World', { debugName }] : ['Hello World']))` と、引数全体を包む形を書いています。記録のどの場面も 472・486 行目の形にはなりませんでした。e30e61b7893（2025-11-27、本番でオブジェクトを作らないための書き換え）で実装が変わり、説明の一部が残ったものです。

## 6. デモ：付く・付かない

> **🧪 記録：@angular/compiler-cli 22.2.7 の emit（signalMetadataTransform を含む）**
>
> 記録のスクリプト rec-ch9.mjs が、場面ごとに `NgtscProgram` を作って emit しました（`useDefineForClassFields: true` でフィールドを書いたまま出す）。22.2.7 の bundle のこの変換は、224〜237 行目の表に `afterRenderEffect` がある（新しい本家の 846c73d52be）ことを除いて、8576f161ae4 のソースと同じ処理でした。
>
> 495 行目 isVariableDeclarationCase → 318〜347 行目。名前は 335 行目の node.name.getText()。
>
> ▶ [このデモはサイトで動かせます](https://angular-deep-dive-cyan.vercel.app/chapter/trx-signal-debug-name)

📄 `記録のスクリプト rec-ch9.mjs`

```js
// 第 9 回の記録：NgtscProgram で emit し（prepareEmit の最後に signalMetadataTransform が入る）、
// 入力の .ts と書き出された .js を並べる。クラスのフィールドを書いたまま見るため useDefineForClassFields を真にする。
import { ngtscEmit, writeData, SITE, readSelf } from './lib.mjs';

const S = [];
function add(group, key, label, source, note, extraFiles = {}) {
  const r = ngtscEmit({ 'demo.ts': source, ...extraFiles }, { useDefineForClassFields: true });
  const blocks = [
    { title: '入力 demo.ts', text: source, start: 1 },
    { title: '書き出された demo.js', text: r.out.get('demo.js') ?? '（無し）' },
  ];
  if (r.diagnostics.length) blocks.push({ title: '診断', text: r.diagnostics.join('\n') });
  S.push({ group, key, label, note, blocks });
}

// 3 つの形
add('3 つの形', 'var', '変数の宣言', `import {signal} from '@angular/core';

export const count = signal(0);
`, '495 行目 isVariableDeclarationCase → 318〜347 行目。名前は 335 行目の node.name.getText()。');
add('3 つの形', 'field', 'クラスのフィールド', `import {signal, computed} from '@angular/core';

export class Counter {
  count = signal(0);
  doubled = computed(() => this.count() * 2);
}
`, '503 行目 isPropertyDeclarationCase → 377〜406 行目。');
add('3 つの形', 'assign', 'this.x = …（コンストラクタの中）', `import {signal, WritableSignal} from '@angular/core';

export class Counter {
  count: WritableSignal<number>;
  constructor() {
    this.count = signal(0);
  }
}
`, '499 行目 isPropertyAssignmentCase → 349〜375 行目。名前は 372 行目の左辺の .name.text。');
add('3 つの形', 'objAssign', 'this でないオブジェクトへの代入', `import {signal} from '@angular/core';

const state: any = {};
state.count = signal(0);
`, '179 行目は左辺が PropertyAccessExpression かだけを見るので、this でなくても付く。');

// 引数の位置
add('引数の位置', 'computed', 'computed(fn) → 2 番目に足す', `import {computed} from '@angular/core';

export const doubled = computed(() => 2);
`, '18 行目で configPosition は 1。そこに何も無いので 62〜89 行目の「配列の展開」を足す。');
add('引数の位置', 'options', 'signal(0, {equal}) → オブジェクトに混ぜる', `import {signal} from '@angular/core';

export const count = signal(0, {equal: (a, b) => a === b});
`, '43〜57 行目。既存のオブジェクトの先頭に ...(ngDevMode ? {debugName} : {}) を入れる。');
add('引数の位置', 'optionsVar', 'signal(0, opts)（変数）', `import {signal} from '@angular/core';

const opts = {equal: (a: number, b: number) => a === b};
export const count = signal(0, opts);
`, '25 行目、オブジェクトリテラルでなければ何もしない。');
add('引数の位置', 'own', 'debugName を自分で書いた', `import {signal} from '@angular/core';

export const count = signal(0, {debugName: 'mine'});
`, '26〜31 行目、debugName があれば何もしない。');
add('引数の位置', 'inputNoArg', 'input()（引数なし）', `import {Component, input} from '@angular/core';

@Component({selector: 'app-demo', template: ''})
export class Demo {
  name = input<string>();
}
`, '16〜18 行目で引数なしは位置 0、66〜68 行目で先頭に undefined を足して位置 1 に debugName を置く。');
add('引数の位置', 'required', 'input.required() と input.required({alias})', `import {Component, input} from '@angular/core';

@Component({selector: 'app-demo', template: ''})
export class Demo {
  a = input.required<string>();
  b = input.required<string>({alias: 'bee'});
}
`, '15 行目 isRequiredInputFunction（301〜316 行目）。required は位置 0 で、undefined を足さない。');
add('引数の位置', 'linked', 'linkedSignal の 2 つの書き方', `import {signal, linkedSignal} from '@angular/core';

const src = signal(1);
export const a = linkedSignal(() => src());
export const b = linkedSignal({source: src, computation: (v: number) => v * 2});
`, '413〜424 行目。最初の引数がオブジェクトの linkedSignal は位置 0。');
add('引数の位置', 'resource', 'resource({…}) と httpResource', `import {resource} from '@angular/core';
import {httpResource} from '@angular/common/http';

export const r = resource({loader: async () => 1});
export const h = httpResource(() => '/api');
`, 'resource は位置 0（421 行目）。httpResource は 236 行目で common、291 行目の startsWith で @angular/common/http も通る。');
add('引数の位置', 'queries', 'viewChild・contentChildren・effect', `import {Component, ElementRef, effect, viewChild, contentChildren} from '@angular/core';

@Component({selector: 'app-demo', template: '<p #ref></p>'})
export class Demo {
  ref = viewChild<ElementRef>('ref');
  req = viewChild.required<ElementRef>('ref');
  items = contentChildren('item', {descendants: true});
  logger = effect(() => {});
}
`, 'viewChild.required は 15 行目の required の判定に入らない（input と model だけ）ので位置 1。');

// 付かない
add('付かない', 'alias', '別名で import（signal as s）', `import {signal as s} from '@angular/core';

export const count = s(0);
`, '143 行目の isSignalFunction はローカルの名前 s で表を引くので、ここで外れる。287 行目も getText() で同じ。');
add('付かない', 'ns', '名前空間で import（core.signal）', `import * as core from '@angular/core';

export const count = core.signal(0);
`, '139〜141 行目は a.b(…) の a を取り出す。core は表に無い。名前空間の import は 264 行目の ImportSpecifier の判定でも外れる。');
add('付かない', 'other', 'Angular 以外の signal', `import {signal} from './my-signals';

export const count = signal(0);
`, '286〜291 行目、import 元が @angular/core でない。', { 'my-signals.ts': `export function signal<T>(v: T) { return () => v; }\n` });
add('付かない', 'nested', 'computed の中の signal', `import {signal, computed} from '@angular/core';

export const outer = computed(() => {
  const inner = signal(1);
  return inner();
});
`, '495〜505 行目は当たると子を訪問せずに返すので、外側の computed の中の inner には付かない。');
add('付かない', 'ctorEffect', 'コンストラクタの中の effect(…)（代入しない）', `import {Component, effect} from '@angular/core';

@Component({selector: 'app-demo', template: ''})
export class Demo {
  constructor() {
    effect(() => {});
  }
}
`, '3 つの形のどれでもない（式文の呼び出し）。');
add('付かない', 'afterRender', 'afterRenderEffect（版で違う）', `import {afterRenderEffect} from '@angular/core';

export const fx = afterRenderEffect(() => {});
`, '8576f161ae4 の 224〜237 行目の表には無い。新しい本家の 846c73d52be が足し、記録の 22.2.7 には入っているので付いている。');
add('付かない', 'jitInput', 'jit: true のコンポーネントの input()', `import {Component, input} from '@angular/core';

@Component({selector: 'app-demo', template: '', jit: true})
export class Demo {
  name = input('a');
}
`, 'JIT の変換（第 11 回）が先に走り、input_function.ts の 94 行目が名前を文字列の member.name で作り直す。合成の識別子には元のファイルが無いので 394 行目の getText() が投げ、403 行目の catch でそのまま返る。新しい本家の 48b7e2ec868 で直った。');

writeData(`${SITE}/trx-signal-debug-name.data.ts`, '第 9 回の記録（手元の記録のスクリプト rec-ch9.mjs と共通部分 lib.mjs を走らせた出力）', {
  SCENES: S,
  RECORD_SCRIPT: readSelf(new URL(import.meta.url).pathname),
});
for (const s of S) console.log('=== ' + s.key + '\n' + s.blocks[1].text.split('\n').filter((l) => !/__decorate|var c = |Reflect|else for|return c > 3|^\};$/.test(l)).join('\n') + (s.blocks[2] ? '\n' + s.blocks[2].text : ''));

```

## テストと直し方

- spec は transform/test ではなく test/ngtsc/debug\_transform\_spec.ts です（139 の it、`runInEachFileSystem` で 4 回ずつ）。本物の ngtsc で emit し、さらに esbuild で `ngDevMode` を偽にして縮小し、debugName が消えることまで確かめます（19〜31 行目の 2 つの設定）。
- Angular 以外の signal は `should not insert debug info into signal function if not imported from angular core`（47 行目）などが確かめますが、別名の import・名前空間・入れ子・`jit: true` の it はありません。
- 1367 行目と 1756 行目の `it('should tree-shake away debug info if in prod mode', () => async () => {…})` は、it の本体が「async 関数を**返すだけ**」で、中身が実行されません。作業木でこの 2 行を `async () =>` に直して走らせた結果を下に載せます。

📄 `ターミナル（8576f161ae4 の作業木で実行）`

```
cd <作業木>
pnpm bazel test //packages/compiler-cli/test/ngtsc:ngtsc --nocache_test_results --test_output=all \
  "--test_arg=--filter=Debug Info Typescript tranformation"

# 1367・1756 行目の () => async () => を async () => に直してもう一度
sed -i '' "1367s/() => async () => {/async () => {/;1756s/() => async () => {/async () => {/" \
  packages/compiler-cli/test/ngtsc/debug_transform_spec.ts
```

📄 `出力（抜粋）`

```
（そのまま）
Ran 139 of 6337 specs
139 specs, 0 failures   ← 4 つの shard がそれぞれ（139 の it × 4 つのファイルシステム = 556 件）
//packages/compiler-cli/test/ngtsc:ngtsc                                 PASSED in 6.3s

（2 行を直したあと）
139 specs, 2 failures   ← 4 つの shard がそれぞれ（合わせて 8 件）
    Expected '… this.testViewChild = viewChild.required( "foo" ); …' to contain 'viewChild( "foo" )'.
    Expected '… this.testContentChild = contentChild.required( "foo" ); …' to contain 'contentChild( "foo" )'.
//packages/compiler-cli/test/ngtsc:ngtsc                                 FAILED in 4 out of 4 in 5.4s
（debugName は本番の縮小で消えている。落ちるのは期待の文字列の .required 抜けのため。2026-12-04 に実行）
```

1. **別名と名前空間なら**

   2 節の判定（143・188・219 行目）を「識別子の文字」でなく、3 節と同じく記号の宣言から元の名前（`propertyName ?? name`）を取って表を引く形にします。名前空間（`core.signal`）は 139〜141 行目で外側を取り出す前に、`a.b` の `a` が @angular/core の名前空間 import かを見る分岐が要ります。spec は debug\_transform\_spec.ts の `describe('signal')` に it を足します。
2. **jit: true の input なら**

   新しい本家の 48b7e2ec868 と同じく input\_function.ts:94 を `member.node.name` にします。spec はそのコミットが test/ngtsc/ngtsc\_spec.ts を直しています。
3. **空回りの it なら**

   1367・1756 行目を `async () =>` にし、期待の `viewChild( "foo" )` を、実際に出る `viewChild.required("foo")` の形に直します（下の出力のとおり、直さないと落ちる）。

## 聞かれそうな質問

**Q. debugName は、どの書き方のときに付きますか。**

変数の宣言・`x.y = …` の式文・クラスのフィールドの 3 つで、呼び出しの関数の名前が 224〜237 行目の表（signals-debug で引用）にあり、その記号が @angular/core（httpResource は @angular/common）の名前つき import のときです（143・188・219 行目と 248〜293 行目）。

**Q. import {signal as s} だと付かないのはなぜですか。**

296〜298 行目がソースに書いた識別子の文字 `s` で表を引くからです。元の名前を見ていません。

**Q. コンストラクタの中の effect(() =&gt; …) に名前が付かないのはなぜですか。**

代入でも宣言でもない式文なので 3 つの形のどれにも当たらず、名前の取り先がないからです（495〜505 行目）。

**Q. 本番のビルドに debugName は残りますか。**

残りません。`ngDevMode ? […] : []`（102〜116 行目）の `ngDevMode` が偽に置き換わり、空の配列の展開が縮小で消えます。既存のオブジェクトに混ぜた形（43〜57 行目）は、空のオブジェクトの展開が消えてオブジェクト自体は残ります。

**Q. 入れ子の signal に付かないのはなぜですか。**

1 節の 495〜505 行目が、当たったノードを書き換えて返し、子を訪問しないからです。

## 読み終えて

- 見つけ方は「3 つの構文の形」と「識別子の文字で表を引く」の 2 段で、確かめは型チェッカーで import 宣言までたどります。
- 名前はソースの文字から取るので、変換で作り直された名前（`jit: true` の input）では投げて黙って諦めます。
- 別名・名前空間・入れ子・式文の effect には付きません。
- 説明のコメントの一部と、spec の 2 つの it は、今の実装を確かめていません。

---

← 前: [Ivy の変換の読み残し：trait の欄・TraitCompiler の入れ物・default import と $localize と @fileoverview](08-trx-ivy-transform-rest.md)  
次: [JIT 向けにデコレーターを書き下す：downlevel\_decorators\_transform](10-trx-jit-downlevel.md) →
