[目次](../README.md) › [コードを書き出す側の読み残し：translator・import の管理・JIT 向けの変換を行で埋める](README.md) › 第 2 回 / 全 12 回

# 出力 AST を TypeScript に直す（2）：外部参照・演算子・関数・リテラル

> translator.ts の後半：ExternalExpr を ImportGenerator で import に直す道、条件式・動的 import・否定・関数とアロー関数、二項演算子の対応表、プロパティとキーの読み出し、配列と Map のリテラル、typeof・void・単項演算子・括弧、タグ付きテンプレートと $localize の書き出し。

angular/angular · 読了 約 13 分 · 発展 · [サイトで読む（デモが動きます）](https://angular-deep-dive-cyan.vercel.app/chapter/trx-translator-expressions)

---

この章で分かること：`ExpressionTranslatorVisitor` の**式**の側です。外部の記号（`ExternalExpr`）が import に変わる道、演算子の対応表、関数とアロー関数、プロパティとキーの読み出し、配列とオブジェクト、`typeof`・`void`・単項演算子・括弧、テンプレートリテラルと `$localize` の書き出しを、行と記録で確かめます。訳さない（例外を投げる）節が 2 つあることも見ます。

読む対象は translator/src/translator.ts の後半です。訪問者の作り・文・`isSafeAccess`・ソースマップの範囲は[第 1 回](01-trx-translator-statements.md)で読みました。

1. [1. 出力 AST を直す（1）文](01-trx-translator-statements.md)
2. **2. 出力 AST を直す（2）式**（この章）
3. [3. AstFactory の約束](03-trx-ast-factory.md)
4. [4. TypeScriptAstFactory](04-trx-typescript-factory.md)
5. [5. 型の翻訳](05-trx-type-translator.md)
6. [6. ImportManager](06-trx-import-manager.md)
7. [7. import の使い回しと変換](07-trx-import-reuse.md)
8. [8. Ivy の変換の読み残し](08-trx-ivy-transform-rest.md)
9. [9. signal の debugName](09-trx-signal-debug-name.md)
10. [10. JIT 向けのデコレーターの書き下し](10-trx-jit-downlevel.md)
11. [11. signal の input などの JIT 変換](11-trx-jit-initializer.md)
12. [12. spec と issue](12-trx-tests-issues.md)

## 1. 外部の記号：ExternalExpr が import になる 3 つの道

`visitExternalExpr`（translator.ts:376〜401）は [compiler-reify-emit](../compiler/16-compiler-reify-emit.md) の 9 節で引用しました。分かれ道は 3 つです。

1. **translator.ts:378〜386：名前が null**

   モジュールそのもの（名前空間）を頼みます。`exportSymbolName: null` の要求です。名前も moduleName も null なら translator.ts:380 で `Invalid import without name nor moduleName` を投げます（デモ「名前も moduleName も null」）。
2. **translator.ts:387〜395：名前と moduleName がある**

   普通の import です。`this.imports.addImport` が返した式（ngtsc では `i0.ɵɵdefineComponent` のプロパティアクセス）をそのまま使います。
3. **translator.ts:396〜399：moduleName が null**

   グローバルの名前（`document` など）として識別子を作るだけで、import は足しません。

訪問者は import の文を作りません。「どのファイルに・どのモジュールの・どの名前を」という要求（`ImportRequest`、[第 3 回](03-trx-ast-factory.md)）を出し、返ってきた式を木に入れるだけです。文を足すのは `ImportManager` の `finalize` を受けた変換です（[第 6 回](06-trx-import-manager.md)・[第 7 回](07-trx-import-reuse.md)）。

## 2. 演算子の対応表と二項演算

📄 `angular/packages/compiler-cli/src/ngtsc/translator/src/translator.ts` L37–74 （▶ の行: 37–39, 42, 60, 62–65, 73）

```ts
37 ▶ const UNARY_OPERATORS = /* @__PURE__ */ new Map<o.UnaryOperator, UnaryOperator>([
38 ▶   [o.UnaryOperator.Minus, '-'],
39 ▶   [o.UnaryOperator.Plus, '+'],
40 │ ]);
41 │ 
42 ▶ const BINARY_OPERATORS = /* @__PURE__ */ new Map<o.BinaryOperator, BinaryOperator>([
43 │   [o.BinaryOperator.And, '&&'],
44 │   [o.BinaryOperator.Bigger, '>'],
45 │   [o.BinaryOperator.BiggerEquals, '>='],
46 │   [o.BinaryOperator.BitwiseAnd, '&'],
47 │   [o.BinaryOperator.BitwiseOr, '|'],
48 │   [o.BinaryOperator.Divide, '/'],
49 │   [o.BinaryOperator.Equals, '=='],
50 │   [o.BinaryOperator.Identical, '==='],
51 │   [o.BinaryOperator.Lower, '<'],
52 │   [o.BinaryOperator.LowerEquals, '<='],
53 │   [o.BinaryOperator.Minus, '-'],
54 │   [o.BinaryOperator.Modulo, '%'],
55 │   [o.BinaryOperator.Multiply, '*'],
56 │   [o.BinaryOperator.NotEquals, '!='],
57 │   [o.BinaryOperator.NotIdentical, '!=='],
58 │   [o.BinaryOperator.Or, '||'],
59 │   [o.BinaryOperator.Plus, '+'],
60 ▶   [o.BinaryOperator.NullishCoalesce, '??'],
61 │   [o.BinaryOperator.Exponentiation, '**'],
62 ▶   [o.BinaryOperator.In, 'in'],
63 ▶   [o.BinaryOperator.InstanceOf, 'instanceof'],
64 ▶   [o.BinaryOperator.Assign, '='],
65 ▶   [o.BinaryOperator.AdditionAssignment, '+='],
66 │   [o.BinaryOperator.SubtractionAssignment, '-='],
67 │   [o.BinaryOperator.MultiplicationAssignment, '*='],
68 │   [o.BinaryOperator.DivisionAssignment, '/='],
69 │   [o.BinaryOperator.RemainderAssignment, '%='],
70 │   [o.BinaryOperator.ExponentiationAssignment, '**='],
71 │   [o.BinaryOperator.AndAssignment, '&&='],
72 │   [o.BinaryOperator.OrAssignment, '||='],
73 ▶   [o.BinaryOperator.NullishCoalesceAssignment, '??='],
74 │ ]);
```

出力 AST の演算子は数の enum（`o.BinaryOperator.Plus` など）で、ここで factory が受け取る文字（`'+'`）に直します。単項は 38〜39 行目の `-` と `+` の 2 つだけです。`!` は単項演算子の節ではなく `NotExpr` という別の節で来ます（4 節）。64〜73 行目の代入の仲間は、22.2.7 の @angular/compiler の enum にある 31 個（0〜30）と同じ数で、表に無い演算子はありません。

📄 `angular/packages/compiler-cli/src/ngtsc/translator/src/translator.ts` L459–485 （▶ の行: 460–461, 464, 466, 468, 478）

```ts
459 │   visitBinaryOperatorExpr(ast: o.BinaryOperatorExpr, context: Context): TExpression {
460 ▶     if (!BINARY_OPERATORS.has(ast.operator)) {
461 ▶       throw new Error(`Unknown binary operator: ${o.BinaryOperator[ast.operator]}`);
462 │     }
463 │ 
464 ▶     const operator = BINARY_OPERATORS.get(ast.operator)!;
465 │ 
466 ▶     if (ast.isAssignment()) {
467 │       return this.attachComments(
468 ▶         this.factory.createAssignment(
469 │           ast.lhs.visitExpression(this, context),
470 │           operator,
471 │           ast.rhs.visitExpression(this, context),
472 │         ),
473 │         ast.leadingComments,
474 │       );
475 │     }
476 │ 
477 │     return this.attachComments(
478 ▶       this.factory.createBinaryExpression(
479 │         ast.lhs.visitExpression(this, context),
480 │         operator,
481 │         ast.rhs.visitExpression(this, context),
482 │       ),
483 │       ast.leadingComments,
484 │     );
485 │   }
```

1. **460〜462 行目：表に無ければ例外**

   上のとおり、いまの enum では通りません。enum に新しい演算子が足されたのに表を直し忘れたときの守りです。
2. **466〜475 行目：代入は別のメソッド**

   `isAssignment()`（`=` と複合代入）なら `createAssignment` を呼びます。Babel 版の factory は `createBinaryExpression` に代入の演算子が来ると例外を投げる作りなので（[第 3 回](03-trx-ast-factory.md)）、ここで分けておく必要があります。
3. **括弧は factory が付ける**

   訪問者は優先順位を見ません。デモの「(a + b) \* c と a + b \* c」「?? と || を混ぜる」では、出力 AST の木の形のとおりに `(a + b) * c`・`(a ?? b) || c` と括弧が付きました。付けたのは TypeScript の `ts.factory.createBinaryExpression` の中の括弧の規則です（`??` と `||` は括弧なしで並べると構文の誤り）。

## 3. 関数・条件式・動的 import

📄 `angular/packages/compiler-cli/src/ngtsc/translator/src/translator.ts` L403–434 （▶ の行: 405, 408, 415–420, 424, 431）

```ts
403 │   visitConditionalExpr(ast: o.ConditionalExpr, context: Context): TExpression {
404 │     return this.attachComments(
405 ▶       this.factory.createConditional(
406 │         ast.condition.visitExpression(this, context),
407 │         ast.trueCase.visitExpression(this, context),
408 ▶         ast.falseCase!.visitExpression(this, context),
409 │       ),
410 │       ast.leadingComments,
411 │     );
412 │   }
413 │ 
414 │   visitDynamicImportExpr(ast: o.DynamicImportExpr, context: any) {
415 ▶     const urlExpression =
416 ▶       typeof ast.url === 'string'
417 ▶         ? this.factory.createLiteral(ast.url)
418 ▶         : ast.url.visitExpression(this, context);
419 ▶     if (ast.urlComment) {
420 ▶       this.factory.attachComments(urlExpression, [o.leadingComment(ast.urlComment, true)]);
421 │     }
422 │ 
423 │     return this.attachComments(
424 ▶       this.factory.createDynamicImport(urlExpression),
425 │       ast.leadingComments,
426 │     );
427 │   }
428 │ 
429 │   visitNotExpr(ast: o.NotExpr, context: Context): TExpression {
430 │     return this.attachComments(
431 ▶       this.factory.createUnaryExpression('!', ast.condition.visitExpression(this, context)),
432 │       ast.leadingComments,
433 │     );
434 │   }
```

1. **408 行目：falseCase!**

   出力 AST の `ConditionalExpr` は `falseCase` を省けますが、訳す側は `!`（null でないと断言）で読みます。省いた条件式を渡すと null の `visitExpression` を呼んで TypeError になります。
2. **415〜421 行目：動的 import の URL とコメント**

   URL は文字列ならリテラルに、式ならそのまま訳します。`urlComment`（@defer の依存の読み込みで、バンドラ向けの印を付ける欄）は、420 行目で**複数行**のコメントとして URL の前に付けます。`o.leadingComment` の 3 つ目の引数（後ろの改行）が既定の true のままなので、デモの記録の出力は `import(/* webpackChunkName: "lazy" */` のあとで改行しています。
3. **431 行目：否定**

   `NotExpr` は単項の `!` として factory に渡します。

📄 `angular/packages/compiler-cli/src/ngtsc/translator/src/translator.ts` L436–457 （▶ の行: 439–441, 451–453）

```ts
436 │   visitFunctionExpr(ast: o.FunctionExpr, context: Context): TExpression {
437 │     return this.attachComments(
438 │       this.factory.createFunctionExpression(
439 ▶         ast.name ?? null,
440 ▶         this.translateParams(ast.params, context),
441 ▶         this.factory.createBlock(this.visitStatements(ast.statements, context)),
442 │       ),
443 │       ast.leadingComments,
444 │     );
445 │   }
446 │ 
447 │   visitArrowFunctionExpr(ast: o.ArrowFunctionExpr, context: any) {
448 │     return this.attachComments(
449 │       this.factory.createArrowFunctionExpression(
450 │         this.translateParams(ast.params, context),
451 ▶         Array.isArray(ast.body)
452 ▶           ? this.factory.createBlock(this.visitStatements(ast.body, context))
453 ▶           : ast.body.visitExpression(this, context),
454 │       ),
455 │       ast.leadingComments,
456 │     );
457 │   }
```

function 式は名前が無ければ `null`、本体はいつもブロックです。アロー関数は 451〜453 行目で、本体が文の配列ならブロック、式ならその式です。オブジェクトを返すアロー関数（デモの `() => ({ a: 1 })`）の括弧は TypeScript の factory が付けました。8576f161ae4 はどちらも戻り値の型を渡しません（22.2.7 は渡す。[第 1 回](01-trx-translator-statements.md)の囲み）。

## 4. アクセス・配列・オブジェクト

📄 `angular/packages/compiler-cli/src/ngtsc/translator/src/translator.ts` L487–506 （▶ の行: 488, 490–492, 498–499, 501–503）

```ts
487 │   visitReadPropExpr(ast: o.ReadPropExpr, context: Context): TExpression {
488 ▶     const receiver = ast.receiver.visitExpression(this, context);
489 │     return this.attachComments(
490 ▶       isSafeAccess(ast)
491 ▶         ? this.factory.createPropertyAccessChain(receiver, ast.name, ast.isOptional)
492 ▶         : this.factory.createPropertyAccess(receiver, ast.name),
493 │       ast.leadingComments,
494 │     );
495 │   }
496 │ 
497 │   visitReadKeyExpr(ast: o.ReadKeyExpr, context: Context): TExpression {
498 ▶     const receiver = ast.receiver.visitExpression(this, context);
499 ▶     const index = ast.index.visitExpression(this, context);
500 │     return this.attachComments(
501 ▶       isSafeAccess(ast)
502 ▶         ? this.factory.createElementAccessChain(receiver, index, ast.isOptional)
503 ▶         : this.factory.createElementAccess(receiver, index),
504 │       ast.leadingComments,
505 │     );
506 │   }
```

受け手を先に訳し、[第 1 回](01-trx-translator-statements.md)の `isSafeAccess` で連なりの版か普通の版かを選びます。キーの読み出しは、キーが文字列のリテラルでも `ctx["a-b"]` の形のままで、`ctx.a` への書き換えはしません。

📄 `angular/packages/compiler-cli/src/ngtsc/translator/src/translator.ts` L508–537 （▶ の行: 511–512, 521, 524–526, 529–530, 534）

```ts
508 │   visitLiteralArrayExpr(ast: o.LiteralArrayExpr, context: Context): TExpression {
509 │     return this.attachComments(
510 │       this.factory.createArrayLiteral(
511 ▶         ast.entries.map((expr) =>
512 ▶           this.setSourceMapRange(expr.visitExpression(this, context), ast.sourceSpan),
513 │         ),
514 │       ),
515 │       ast.leadingComments,
516 │     );
517 │   }
518 │ 
519 │   visitLiteralMapExpr(ast: o.LiteralMapExpr, context: Context): TExpression {
520 │     const properties: ObjectLiteralProperty<TExpression>[] = ast.entries.map((entry) => {
521 ▶       return entry instanceof o.LiteralMapPropertyAssignment
522 │         ? ({
523 │             kind: 'property',
524 ▶             propertyName: entry.key,
525 ▶             quoted: entry.quoted,
526 ▶             value: entry.value.visitExpression(this, context),
527 │           } satisfies ObjectLiteralAssignment<TExpression>)
528 │         : ({
529 ▶             kind: 'spread',
530 ▶             expression: entry.expression.visitExpression(this, context),
531 │           } satisfies ObjectLiteralSpread<TExpression>);
532 │     });
533 │     return this.attachComments(
534 ▶       this.setSourceMapRange(this.factory.createObjectLiteral(properties), ast.sourceSpan),
535 │       ast.leadingComments,
536 │     );
537 │   }
```

1. **512 行目：配列の要素に、配列の範囲を付け直す**

   要素を訳したあと、**配列全体の**`ast.sourceSpan` で範囲を付け直します。要素が自分の範囲を持っていても上書きされます。デモの「配列の要素の位置」では、`a`（1〜2 文字目）と `b`（4〜5 文字目）の両方が `[0,6)` になりました。配列に範囲が無ければ `createRange` が null を返し、要素の範囲は残ります。この形は 297b123151e（2020-09）からです。
2. **520〜532 行目：プロパティとスプレッド**

   出力 AST の `LiteralMapPropertyAssignment` は `kind: 'property'`、`LiteralMapSpreadAssignment` は `kind: 'spread'` の小さな箱に直します。525 行目の `quoted` で鍵を引用符で囲むかが決まります。

📄 `angular/packages/compiler-cli/src/ngtsc/translator/src/translator.ts` L539–558 （▶ の行: 540, 544, 548, 550, 556–557）

```ts
539 │   visitCommaExpr(ast: o.CommaExpr, context: Context): never {
540 ▶     throw new Error('Method not implemented.');
541 │   }
542 │ 
543 │   visitTemplateLiteralElementExpr(ast: o.TemplateLiteralElementExpr, context: any) {
544 ▶     throw new Error('Method not implemented');
545 │   }
546 │ 
547 │   visitSpreadElementExpr(ast: o.outputAst.SpreadElementExpr, context: any): TExpression {
548 ▶     const expression = ast.expression.visitExpression(this, context);
549 │     return this.attachComments(
550 ▶       this.setSourceMapRange(this.factory.createSpreadElement(expression), ast.sourceSpan),
551 │       ast.leadingComments,
552 │     );
553 │   }
554 │ 
555 │   visitWrappedNodeExpr(ast: o.WrappedNodeExpr<any>, _context: Context): any {
556 ▶     this.recordWrappedNode(ast);
557 ▶     return this.attachComments(ast.node, ast.leadingComments);
558 │   }
```

540 行目の `CommaExpr` と 544 行目の `TemplateLiteralElementExpr` は訳しません（デモ「訳さないもの」）。後者はテンプレートリテラルの部品で、7 節の `getTemplateLiteralFromAst` が中身を直接読むので単独では来ません。555〜558 行目の `WrappedNodeExpr` は元の TypeScript の節をそのまま返し、その前に `recordWrappedNode` で知らせます。ngtsc はこれで「元の import の識別子を使った」ことを記録し、TypeScript に import を消させないようにします（transform.ts:60 の `createRecorderFn`）。

## 5. typeof・void・単項演算子・括弧

📄 `angular/packages/compiler-cli/src/ngtsc/translator/src/translator.ts` L560–593 （▶ の行: 562, 569, 575–576, 580–581, 590）

```ts
560 │   visitTypeofExpr(ast: o.TypeofExpr, context: Context): TExpression {
561 │     return this.attachComments(
562 ▶       this.factory.createTypeOfExpression(ast.expr.visitExpression(this, context)),
563 │       ast.leadingComments,
564 │     );
565 │   }
566 │ 
567 │   visitVoidExpr(ast: o.VoidExpr, context: Context): TExpression {
568 │     return this.attachComments(
569 ▶       this.factory.createVoidExpression(ast.expr.visitExpression(this, context)),
570 │       ast.leadingComments,
571 │     );
572 │   }
573 │ 
574 │   visitUnaryOperatorExpr(ast: o.UnaryOperatorExpr, context: Context): TExpression {
575 ▶     if (!UNARY_OPERATORS.has(ast.operator)) {
576 ▶       throw new Error(`Unknown unary operator: ${o.UnaryOperator[ast.operator]}`);
577 │     }
578 │     return this.attachComments(
579 │       this.factory.createUnaryExpression(
580 ▶         UNARY_OPERATORS.get(ast.operator)!,
581 ▶         ast.expr.visitExpression(this, context),
582 │       ),
583 │       ast.leadingComments,
584 │     );
585 │   }
586 │ 
587 │   visitParenthesizedExpr(ast: o.ParenthesizedExpr, context: any) {
588 │     const result = ast.expr.visitExpression(this, context);
589 │     return this.attachComments(
590 ▶       this.factory.createParenthesizedExpression(result),
591 │       ast.leadingComments,
592 │     );
593 │   }
```

`UnaryOperatorExpr` には `parens` という欄もありますが（@angular/compiler の型定義）、ここでは読みません。括弧が要るかは factory が決めます。デモの `-(a + b)` は出力 AST に括弧の節が無くても、TypeScript の factory が付けました。587〜592 行目の `ParenthesizedExpr` は括弧の節そのもので、要らなくても残ります（`(a || b)`）。

## 6. リテラル・new・テンプレートリテラル

📄 `angular/packages/compiler-cli/src/ngtsc/translator/src/translator.ts` L207–232 （▶ の行: 209–211, 219, 227）

```ts
207 │   visitInstantiateExpr(ast: o.InstantiateExpr, context: Context): TExpression {
208 │     return this.attachComments(
209 ▶       this.factory.createNewExpression(
210 ▶         ast.classExpr.visitExpression(this, context),
211 ▶         ast.args.map((arg) => arg.visitExpression(this, context)),
212 │       ),
213 │       ast.leadingComments,
214 │     );
215 │   }
216 │ 
217 │   visitLiteralExpr(ast: o.LiteralExpr, _context: Context): TExpression {
218 │     return this.attachComments(
219 ▶       this.setSourceMapRange(this.factory.createLiteral(ast.value), ast.sourceSpan),
220 │       ast.leadingComments,
221 │     );
222 │   }
223 │ 
224 │   visitRegularExpressionLiteral(ast: o.RegularExpressionLiteralExpr, context: any) {
225 │     return this.attachComments(
226 │       this.setSourceMapRange(
227 ▶         this.factory.createRegularExpressionLiteral(ast.body, ast.flags),
228 │         ast.sourceSpan,
229 │       ),
230 │       ast.leadingComments,
231 │     );
232 │   }
```

📄 `angular/packages/compiler-cli/src/ngtsc/translator/src/translator.ts` L184–205 （▶ の行: 187–189, 200）

```ts
184 │   visitTaggedTemplateLiteralExpr(ast: o.TaggedTemplateLiteralExpr, context: Context): TExpression {
185 │     return this.attachComments(
186 │       this.setSourceMapRange(
187 ▶         this.createTaggedTemplateExpression(
188 ▶           ast.tag.visitExpression(this, context),
189 ▶           this.getTemplateLiteralFromAst(ast.template, context),
190 │         ),
191 │         ast.sourceSpan,
192 │       ),
193 │       ast.leadingComments,
194 │     );
195 │   }
196 │ 
197 │   visitTemplateLiteralExpr(ast: o.TemplateLiteralExpr, context: Context): TExpression {
198 │     return this.attachComments(
199 │       this.setSourceMapRange(
200 ▶         this.factory.createTemplateLiteral(this.getTemplateLiteralFromAst(ast, context)),
201 │         ast.sourceSpan,
202 │       ),
203 │       ast.leadingComments,
204 │     );
205 │   }
```

📄 `angular/packages/compiler-cli/src/ngtsc/translator/src/translator.ts` L618–632 （▶ の行: 623, 625–627, 630）

```ts
618 │   private getTemplateLiteralFromAst(
619 │     ast: o.TemplateLiteralExpr,
620 │     context: Context,
621 │   ): TemplateLiteral<TExpression> {
622 │     return {
623 ▶       elements: ast.elements.map((e) =>
624 │         createTemplateElement({
625 ▶           cooked: e.text,
626 ▶           raw: e.rawText,
627 ▶           range: e.sourceSpan ?? ast.sourceSpan,
628 │         }),
629 │       ),
630 ▶       expressions: ast.expressions.map((e) => e.visitExpression(this, context)),
631 │     };
632 │   }
```

227 行目の正規表現は、本体と flags をそのまま factory に渡します。TypeScript 版は `/本体/flags` の字を組むだけなので（[第 4 回](04-trx-typescript-factory.md)）、本体に `/` が素のまま入っていると `/a/b/` のような字になります（デモ「正規表現」）。テンプレートの式の解析器は、書かれたとおりの本体（`\/` のまま）を渡すので、普通の入力では起きません。テンプレートリテラルは 623〜629 行目で各部品の `text` を cooked（エスケープを解いた字）、`rawText` を raw（書かれた字）にし、部品に範囲が無ければ全体の範囲を使います。

## 7. タグ付きテンプレートと $localize

📄 `angular/packages/compiler-cli/src/ngtsc/translator/src/translator.ts` L234–267 （▶ の行: 248, 250–253, 256, 259, 262）

```ts
234 │   visitLocalizedString(ast: o.LocalizedString, context: Context): TExpression {
235 │     // A `$localize` message consists of `messageParts` and `expressions`, which get interleaved
236 │     // together. The interleaved pieces look like:
237 │     // `[messagePart0, expression0, messagePart1, expression1, messagePart2]`
238 │     //
239 │     // Note that there is always a message part at the start and end, and so therefore
240 │     // `messageParts.length === expressions.length + 1`.
241 │     //
242 │     // Each message part may be prefixed with "metadata", which is wrapped in colons (:) delimiters.
243 │     // The metadata is attached to the first and subsequent message parts by calls to
244 │     // `serializeI18nHead()` and `serializeI18nTemplatePart()` respectively.
245 │     //
246 │     // The first message part (i.e. `ast.messageParts[0]`) is used to initialize `messageParts`
247 │     // array.
248 ▶     const elements: TemplateElement[] = [createTemplateElement(ast.serializeI18nHead())];
249 │     const expressions: TExpression[] = [];
250 ▶     for (let i = 0; i < ast.expressions.length; i++) {
251 ▶       const placeholder = this.setSourceMapRange(
252 ▶         ast.expressions[i].visitExpression(this, context),
253 ▶         ast.getPlaceholderSourceSpan(i),
254 │       );
255 │       expressions.push(placeholder);
256 ▶       elements.push(createTemplateElement(ast.serializeI18nTemplatePart(i + 1)));
257 │     }
258 │ 
259 ▶     const localizeTag = this.factory.createIdentifier('$localize');
260 │     return this.attachComments(
261 │       this.setSourceMapRange(
262 ▶         this.createTaggedTemplateExpression(localizeTag, {elements, expressions}),
263 │         ast.sourceSpan,
264 │       ),
265 │       ast.leadingComments,
266 │     );
267 │   }
```

i18n のメッセージ（`LocalizedString`）は、235〜247 行目のコメントのとおり「部品・式・部品…」と交互に並べたタグ付きテンプレートです。248 行目の頭の部品に `:説明@@id:` のメタデータ、256 行目の 2 つ目からの部品に `:プレースホルダの名前:` を付けます（文字列を作るのは @angular/compiler の `serializeI18nHead` などで、[loc-const-collection](../loc/06-loc-const-collection.md) で読みました）。デモの出力は `` $localize `:greeting@@hello:Hello ${name}:INTERPOLATION:!` `` です。

📄 `angular/packages/compiler-cli/src/ngtsc/translator/src/translator.ts` L324–347 （▶ の行: 328–330, 342–345）

```ts
324 │   private createTaggedTemplateExpression(
325 │     tag: TExpression,
326 │     template: TemplateLiteral<TExpression>,
327 │   ): TExpression {
328 ▶     return this.downlevelTaggedTemplates
329 ▶       ? this.createES5TaggedTemplateFunctionCall(tag, template)
330 ▶       : this.factory.createTaggedTemplate(tag, template);
331 │   }
332 │ 
333 │   /**
334 │    * Translate the tagged template literal into a call that is compatible with ES5, using the
335 │    * imported `__makeTemplateObject` helper for ES5 formatted output.
336 │    */
337 │   private createES5TaggedTemplateFunctionCall(
338 │     tagHandler: TExpression,
339 │     {elements, expressions}: TemplateLiteral<TExpression>,
340 │   ): TExpression {
341 │     // Ensure that the `__makeTemplateObject()` helper has been imported.
342 ▶     const __makeTemplateObjectHelper = this.imports.addImport({
343 ▶       exportModuleSpecifier: 'tslib',
344 ▶       exportSymbolName: '__makeTemplateObject',
345 ▶       requestedFile: this.contextFile,
346 │     });
347 │ 
```

📄 `angular/packages/compiler-cli/src/ngtsc/translator/src/translator.ts` L348–374 （▶ の行: 352–353, 356, 361–364, 369–371）

```ts
348 │     // Collect up the cooked and raw strings into two separate arrays.
349 │     const cooked: TExpression[] = [];
350 │     const raw: TExpression[] = [];
351 │     for (const element of elements) {
352 ▶       cooked.push(
353 ▶         this.factory.setSourceMapRange(this.factory.createLiteral(element.cooked), element.range),
354 │       );
355 │       raw.push(
356 ▶         this.factory.setSourceMapRange(this.factory.createLiteral(element.raw), element.range),
357 │       );
358 │     }
359 │ 
360 │     // Generate the helper call in the form: `__makeTemplateObject([cooked], [raw]);`
361 ▶     const templateHelperCall = this.factory.createCallExpression(
362 ▶       __makeTemplateObjectHelper,
363 ▶       [this.factory.createArrayLiteral(cooked), this.factory.createArrayLiteral(raw)],
364 ▶       /* pure */ false,
365 │     );
366 │ 
367 │     // Finally create the tagged handler call in the form:
368 │     // `tag(__makeTemplateObject([cooked], [raw]), ...expressions);`
369 ▶     return this.factory.createCallExpression(
370 ▶       tagHandler,
371 ▶       [templateHelperCall, ...expressions],
372 │       /* pure */ false,
373 │     );
374 │   }
```

`downlevelTaggedTemplates` が真なら、tslib の `__makeTemplateObject` を import して `tag(__makeTemplateObject([cooked…], [raw…]), 式…)` の呼び出しにします。import は 342〜346 行目のとおり 1 節の `ExternalExpr` と同じ `addImport` で頼むので、ngtsc では `import * as i0 from "tslib"` と `i0.__makeTemplateObject` になりました（デモ「$localize（downlevelTaggedTemplates）」）。TypeScript 自身が書き下す形（`templateObject_1 || (…)` でキャッシュする）とは違い、呼ぶたびに配列を作ります。ngtsc がこの設定を真にするのは定数プールの文だけです（[第 8 回](08-trx-ivy-transform-rest.md)）。

## 8. デモ：式を切り替えて、直した結果と足された import を見る

> **🧪 記録：@angular/compiler-cli 22.2.7 の translateExpression**
>
> 記録のスクリプト rec-ch2.mjs が式の出力 AST を組み、`translateExpression`（文は `translateStatement`）に ngtsc と同じ設定の `ImportManager` を渡して直しました。共通部分 lib.mjs は[第 1 回](01-trx-translator-statements.md)に載せました。例外を投げた場面は、その文言を載せています。
>
> ▶ [このデモはサイトで動かせます](https://angular-deep-dive-cyan.vercel.app/chapter/trx-translator-expressions)

- 「同じモジュールから 2 つ・別のモジュールから 1 つ」で、`@angular/core` の 2 つは同じ `i0` を使い、`@angular/common` は `i1` です。
- 「名前が null」では、式は `i0` そのもので、`import * as i0 from "./lazy"` が足されます。
- 「WrappedNodeExpr」では、包んだ識別子 `FromSource` がそのまま出力に入ります。

📄 `記録のスクリプト rec-ch2.mjs`

```js
// 第 2 回（trx-translator-expressions）の記録。`node rec-ch2.mjs <出力の .data.ts>`
// 出力 AST の式を組み、compiler-cli 22.2.7 の translateExpression / translateStatement で直す。
// import は ngtsc と同じ設定（名前空間 import を強いる）の ImportManager に集め、finalize の結果を並べる。
import fs from 'node:fs';
import { runTranslate, writeDataTs, VERSION, toViewer } from './lib.mjs';

const core = (name) => `o.importExpr(new o.ExternalReference('@angular/core', ${JSON.stringify(name)}))`;
const SCENES = [
  // 外部参照
  { key: 'ext-named', group: '外部参照（ExternalExpr）', label: '名前つき（@angular/core の ɵɵdefineComponent）',
    code: `return ${core('ɵɵdefineComponent')}.callFn([o.literalMap([{key: 'type', value: o.variable('App'), quoted: false}])]);` },
  { key: 'ext-two', group: '外部参照（ExternalExpr）', label: '同じモジュールから 2 つ・別のモジュールから 1 つ',
    code: `return o.literalArr([
  ${core('ɵɵtext')},
  ${core('ɵɵelement')},
  o.importExpr(new o.ExternalReference('@angular/common', 'NgIf')),
]);` },
  { key: 'ext-ns', group: '外部参照（ExternalExpr）', label: '名前が null（モジュールそのもの）',
    code: `return o.importExpr(new o.ExternalReference('./lazy', null));` },
  { key: 'ext-ambient', group: '外部参照（ExternalExpr）', label: 'moduleName が null（グローバルの名前）',
    code: `return o.importExpr(new o.ExternalReference(null, 'document')).prop('body');` },
  { key: 'ext-none', group: '外部参照（ExternalExpr）', label: '名前も moduleName も null',
    code: `return o.importExpr(new o.ExternalReference(null, null));` },
  // 演算子
  { key: 'bin-prec', group: '演算子', label: '(a + b) * c と a + b * c',
    code: `const [a, b, c] = ['a', 'b', 'c'].map((n) => o.variable(n));
return [a.plus(b).multiply(c), a.plus(b.multiply(c))];` },
  { key: 'bin-nullish', group: '演算子', label: '?? と || を混ぜる',
    code: `const [a, b, c] = ['a', 'b', 'c'].map((n) => o.variable(n));
return [a.nullishCoalesce(b).or(c), a.or(b).nullishCoalesce(c)];` },
  { key: 'bin-assign', group: '演算子', label: '代入の仲間（+= ??= など）',
    code: `const B = o.BinaryOperator;
const x = o.variable('x');
return [B.AdditionAssignment, B.NullishCoalesceAssignment, B.ExponentiationAssignment]
  .map((op) => new o.BinaryOperatorExpr(op, x, o.literal(1)));` },
  { key: 'bin-in', group: '演算子', label: 'in・instanceof・**',
    code: `const B = o.BinaryOperator;
return [
  new o.BinaryOperatorExpr(B.In, o.literal('k'), o.variable('obj')),
  new o.BinaryOperatorExpr(B.InstanceOf, o.variable('e'), o.variable('Error')),
  o.variable('a').power(o.variable('b')),
];` },
  { key: 'unary', group: '演算子', label: '単項の - と +・否定・括弧',
    code: `const a = o.variable('a'), b = o.variable('b');
return [
  new o.UnaryOperatorExpr(o.UnaryOperator.Minus, a.plus(b)),
  new o.UnaryOperatorExpr(o.UnaryOperator.Plus, o.literal('3')),
  o.not(a.and(b)),
  new o.ParenthesizedExpr(a.or(b)),
];` },
  { key: 'typeof-void', group: '演算子', label: 'typeof と void',
    code: `return [o.typeofExpr(o.variable('ngDevMode')), new o.VoidExpr(o.literal(0))];` },
  // 関数
  { key: 'fn-expr', group: '関数', label: '名前つき・名前なしの function 式',
    code: `return [
  o.fn([new o.FnParam('rf')], [new o.ReturnStatement(o.variable('rf'))], null, null, 'App_Template'),
  o.fn([], [new o.ReturnStatement(o.literal(1))]),
];` },
  { key: 'fn-arrow', group: '関数', label: 'アロー関数（式の本体・文の本体）',
    code: `return [
  o.arrowFn([new o.FnParam('x', o.NUMBER_TYPE)], o.variable('x').multiply(o.literal(2))),
  o.arrowFn([], o.literalMap([{key: 'a', value: o.literal(1), quoted: false}])),
  o.arrowFn([new o.FnParam('x')], [new o.ReturnStatement(o.variable('x'))]),
];` },
  { key: 'cond', group: '関数', label: '条件式と new',
    code: `return [
  o.variable('ok').conditional(o.literal('a'), o.literal('b')),
  o.variable('Map').instantiate([]),
];` },
  // アクセスとリテラル
  { key: 'access', group: 'アクセスとリテラル', label: 'プロパティとキー',
    code: `return [o.variable('ctx').prop('items').key(o.literal(0)), o.variable('ctx').key(o.literal('a-b'))];` },
  { key: 'arr-map', group: 'アクセスとリテラル', label: '配列・オブジェクト（引用符・スプレッド）',
    code: `return o.literalArr([
  o.literal(-1),
  o.literalMap([
    {key: 'plain', value: o.literal(1), quoted: false},
    {key: 'needs-quote', value: o.literal(2), quoted: true},
  ]),
  new o.LiteralMapExpr([new o.LiteralMapSpreadAssignment(o.variable('rest'))]),
  new o.SpreadElementExpr(o.variable('more')),
]);` },
  { key: 'arr-span', group: 'アクセスとリテラル', label: '配列の要素の位置', showTree: true,
    code: `const t = '[a, b]';
return new o.LiteralArrayExpr(
  [o.variable('a', null, span(t, 1, 2)), o.variable('b', null, span(t, 4, 5))],
  null,
  span(t, 0, 6),
);` },
  { key: 'regex', group: 'アクセスとリテラル', label: '正規表現',
    code: `return [new o.RegularExpressionLiteralExpr('\\\\d+', 'g'), new o.RegularExpressionLiteralExpr('a/b', null)];` },
  { key: 'tpl', group: 'アクセスとリテラル', label: 'テンプレートリテラル',
    code: `return new o.TemplateLiteralExpr(
  [new o.TemplateLiteralElementExpr('Hello '), new o.TemplateLiteralElementExpr('!')],
  [o.variable('name')],
);` },
  // import・タグ付きテンプレート
  { key: 'dyn', group: 'import とタグ', label: '動的 import（コメントつき）',
    code: `return new o.DynamicImportExpr('./lazy', null, 'webpackChunkName: "lazy"');` },
  { key: 'tagged', group: 'import とタグ', label: 'タグ付きテンプレート',
    code: `return o.taggedTemplate(o.variable('tag'), new o.TemplateLiteralExpr(
  [new o.TemplateLiteralElementExpr('a'), new o.TemplateLiteralElementExpr('b')],
  [o.variable('x')],
));` },
  { key: 'tagged-down', group: 'import とタグ', label: 'タグ付き（downlevelTaggedTemplates）',
    options: { downlevelTaggedTemplates: true },
    code: `return o.taggedTemplate(o.variable('tag'), new o.TemplateLiteralExpr(
  [new o.TemplateLiteralElementExpr('a'), new o.TemplateLiteralElementExpr('b')],
  [o.variable('x')],
));` },
  { key: 'localize', group: 'import とタグ', label: '$localize（i18n のメッセージ）',
    code: `const tpl = 'Hello {{ name }}!';
const s = span(tpl, 0, tpl.length);
return new o.LocalizedString(
  {description: 'greeting', meaning: '', customId: 'hello', legacyIds: []},
  [new o.LiteralPiece('Hello ', s), new o.LiteralPiece('!', s)],
  [new o.PlaceholderPiece('INTERPOLATION', s)],
  [o.variable('name')],
);` },
  { key: 'localize-down', group: 'import とタグ', label: '$localize（downlevelTaggedTemplates）',
    options: { downlevelTaggedTemplates: true },
    code: `const tpl = 'Hello {{ name }}!';
const s = span(tpl, 0, tpl.length);
return new o.LocalizedString(
  {description: 'greeting', meaning: '', customId: 'hello', legacyIds: []},
  [new o.LiteralPiece('Hello ', s), new o.LiteralPiece('!', s)],
  [new o.PlaceholderPiece('INTERPOLATION', s)],
  [o.variable('name')],
);` },
  // 訳さないもの
  { key: 'comma', group: '訳さないもの', label: 'CommaExpr',
    code: `return new o.CommaExpr([o.variable('a'), o.variable('b')]);` },
  { key: 'tplelem', group: '訳さないもの', label: 'TemplateLiteralElementExpr を単独で',
    code: `return new o.TemplateLiteralElementExpr('x');` },
  { key: 'wrapped', group: '訳さないもの', label: 'WrappedNodeExpr（ts の節点をそのまま）',
    code: `const ts = globalThis.__ts;
return new o.WrappedNodeExpr(ts.factory.createIdentifier('FromSource')).prop('x');` },
];

globalThis.__ts = (await import('./lib.mjs')).ts;
const scenes = SCENES.map((s) => ({ ...s, ...runTranslate({ ...s, showTree: s.showTree ?? false }) }));
writeDataTs(process.argv[2], `第 2 回の記録（手元の記録のスクリプト rec-ch2.mjs と共通部分 lib.mjs を @angular/compiler-cli ${VERSION} で走らせた出力）`, {
  SCENES: scenes.map((s) => toViewer(s)),
  RECORD_SCRIPT: fs.readFileSync(new URL(import.meta.url), 'utf8'),
});
console.log(scenes.map((s) => `--- ${s.key}\n${s.printed}${s.error ? '\nERR ' + s.error : ''}\n${s.imports.join('\n')}`).join('\n'));

```

## テストと直し方

- factory の側は `typescript_ast_factory_spec.ts` の `describe('createBinaryExpression()')`（:67）、`describe('createDynamicImport()')`（:87）、`describe('createConditional()')`（:141）、`describe('createArrowFunctionExpression()')`（:260）、`describe('createObjectLiteral()')`（:363）、`describe('createTaggedTemplate()')`（:417）、`describe('createRegularExpressionLiteral()')`（:526）、`describe('createSpreadElement()')`（:540）です。
- 訪問者の側の `visitLocalizedString`・`createES5TaggedTemplateFunctionCall`・512 行目の範囲の付け直しを単独で確かめる spec はありません。$localize の ES5 の形は compliance の r3\_view\_compiler\_i18n/es5\_support/ の期待する出力で確かめられています。

📄 `ターミナル（8576f161ae4 の作業木で実行）`

```
git -C ../angular-fix worktree add <作業木> 8576f161ae4
cd <作業木> && pnpm install --frozen-lockfile --offline
pnpm bazel test //packages/compiler-cli/src/ngtsc/translator/test:test \
  --nocache_test_results --test_output=all
```

📄 `出力（抜粋）`

```
==================== Test output for //packages/compiler-cli/src/ngtsc/translator/test:test:
100 specs, 0 failures
//packages/compiler-cli/src/ngtsc/translator/test:test                   PASSED in 0.7s
（typescript_ast_factory_spec.ts と import_manager_spec.ts を合わせた数。2026-12-04 に実行）
```

1. **配列の要素の範囲を残すなら**

   translator.ts の `visitLiteralArrayExpr`（512 行目）で、要素がすでに範囲を持つときは付け直さない形にします。TypeScript の節で調べるなら `ts.getSourceMapRange(node) !== node` ですが、訪問者は木の種類を知らないので、`expr.sourceSpan === null` のときだけ配列の範囲を付けるのが訪問者の中で書ける形です。spec は訪問者を確かめるものが ngtsc に無いので、linker の translator\_spec.ts の形で足します。
2. **動的 import のコメントの改行なら**

   420 行目の `o.leadingComment(ast.urlComment, true)` に 3 つ目の引数 `false` を渡すと 1 行に収まります。spec は typescript\_ast\_factory\_spec.ts ではなく、@defer の compliance の期待する出力が変わるので、その golden を直します。

## 聞かれそうな質問

**Q. 出力の i0.ɵɵtext の i0 は、訪問者が作るのですか。**

作りません。`visitExternalExpr` が `imports.addImport` に要求を出し、返ってきた式（ngtsc の ImportManager では `i0.ɵɵtext`）をそのまま使います（translator.ts:391〜395）。

**Q. 演算子の優先順位で括弧が要るとき、誰が括弧を付けますか。**

TypeScript 版では `ts.factory` の括弧の規則です。訪問者は演算子を文字に直すだけで（42〜74 行目）、`ParenthesizedExpr` が来たときだけ自分で括弧の節を作ります（587〜592 行目）。

**Q. $localize が \_\_makeTemplateObject の呼び出しになるのはいつですか。**

`downlevelTaggedTemplates` が真のときです（328〜330 行目）。ngtsc では定数プールの文を訳すときに、出力の target が ES2015 より前なら真にします（transform.ts:380〜385）。

**Q. 出力 AST の節で、訳せないものはありますか。**

`CommaExpr` と、単独の `TemplateLiteralElementExpr` は `Method not implemented` を投げます（540・544 行目）。どちらも ngtsc の出力では来ません。

**Q. WrappedNodeExpr は何のためにありますか。**

元のソースの TypeScript の節（デコレーターの引数など）を出力 AST に混ぜるためです。訳さずにそのまま返し（557 行目）、`recordWrappedNode` で使ったことを ngtsc に知らせます（556 行目）。

## 読み終えて

- 外部の記号は「名前空間・名前つき・グローバル」の 3 つの道に分かれ、import の文は訪問者の外で作られる。
- 演算子は enum から文字への表で直し、代入だけは別のメソッドに分ける。括弧は factory 任せ。
- 配列の要素の範囲は、配列の範囲で上書きされる。
- $localize は部品にメタデータを付けたタグ付きテンプレートで、ES5 向けには tslib の関数の呼び出しになる。

---

← 前: [出力 AST を TypeScript に直す（1）：ExpressionTranslatorVisitor と文](01-trx-translator-statements.md)  
次: [AstFactory の約束：出力先に依らない木の組み立て](03-trx-ast-factory.md) →
