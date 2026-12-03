[目次](../README.md) › [コードを書き出す側の読み残し：translator・import の管理・JIT 向けの変換を行で埋める](README.md) › 第 4 回 / 全 12 回

# TypeScriptAstFactory：約束を ts.factory で満たす

> translator/src/typescript\_ast\_factory.ts・typescript\_translator.ts・context.ts・ts\_util.ts：各メソッドを ts.factory の呼び出しに直す方法、変数宣言の種類、テンプレートリテラルの頭と中と尾、ソースマップの範囲の付け方、コメントの付け方、translateExpression と translateStatement の入口。

angular/angular · 読了 約 12 分 · 発展 · [サイトで読む（デモが動きます）](https://angular-deep-dive-cyan.vercel.app/chapter/trx-typescript-factory)

---

この章で分かること：[第 3 回](03-trx-ast-factory.md)の約束を、ngtsc の `TypeScriptAstFactory` が `ts.factory` の呼び出しでどう満たすかです。演算子と変数の種類の対応表、pure の印、テンプレートリテラルの頭・中・尾の組み方（と、そのための TypeScript の回避策）、ソースマップの範囲の付け方、コメントの付け方、数の書き方を、組まれた節の木を印字して確かめます。

読む対象は translator/src/typescript\_ast\_factory.ts・typescript\_translator.ts・ts\_util.ts です。`createCallExpression` と `markAsPure`（typescript\_ast\_factory.ts:148〜163）と `translateExpression`（typescript\_translator.ts:17〜32）は [compiler-reify-emit](../compiler/16-compiler-reify-emit.md) で、`Context`（context.ts）は[第 1 回](01-trx-translator-statements.md)で読みました。

1. [1. 出力 AST を直す（1）文](01-trx-translator-statements.md)
2. [2. 出力 AST を直す（2）式](02-trx-translator-expressions.md)
3. [3. AstFactory の約束](03-trx-ast-factory.md)
4. **4. TypeScriptAstFactory**（この章）
5. [5. 型の翻訳](05-trx-type-translator.md)
6. [6. ImportManager](06-trx-import-manager.md)
7. [7. import の使い回しと変換](07-trx-import-reuse.md)
8. [8. Ivy の変換の読み残し](08-trx-ivy-transform-rest.md)
9. [9. signal の debugName](09-trx-signal-debug-name.md)
10. [10. JIT 向けのデコレーターの書き下し](10-trx-jit-downlevel.md)
11. [11. signal の input などの JIT 変換](11-trx-jit-initializer.md)
12. [12. spec と issue](12-trx-tests-issues.md)

## 1. 入口：呼ぶたびに factory を作る

📄 `angular/packages/compiler-cli/src/ngtsc/translator/src/typescript_translator.ts` L34–49 （▶ の行: 40–42, 47）

```ts
34 │ export function translateStatement(
35 │   contextFile: ts.SourceFile,
36 │   statement: o.Statement,
37 │   imports: ImportGenerator<ts.SourceFile, ts.Expression>,
38 │   options: TranslatorOptions<ts.Expression> = {},
39 │ ): ts.Statement {
40 ▶   return statement.visitStatement(
41 ▶     new ExpressionTranslatorVisitor<ts.SourceFile, ts.Statement, ts.Expression, ts.TypeNode>(
42 ▶       new TypeScriptAstFactory(options.annotateForClosureCompiler === true),
43 │       imports,
44 │       contextFile,
45 │       options,
46 │     ),
47 ▶     new Context(true),
48 │   );
49 │ }
```

`translateStatement` は `translateExpression` と同じ形で、42 行目で**呼ぶたびに新しい**`TypeScriptAstFactory` を作ります。factory は 4 節の「url ごとの `SourceMapSource` の入れ物」を持っているので、その入れ物が効くのは 1 回の呼び出しの中だけです（デモの「範囲を .js.map まで書かせる」）。ngtsc では `ɵcmp` などクラスのフィールド 1 つが 1 回の `translateExpression`、定数プールの文が 1 つずつ `translateStatement` です（transform.ts:176・218）。

## 2. 対応表と pure の印

📄 `angular/packages/compiler-cli/src/ngtsc/translator/src/typescript_ast_factory.ts` L24–51 （▶ の行: 28, 34, 36, 42–43, 45, 47–49）

```ts
24 │ /**
25 │  * Different optimizers use different annotations on a function or method call to indicate its pure
26 │  * status.
27 │  */
28 ▶ enum PureAnnotation {
29 │   /**
30 │    * Closure's annotation for purity is `@pureOrBreakMyCode`, but this needs to be in a semantic
31 │    * (jsdoc) enabled comment. Thus, the actual comment text for Closure must include the `*` that
32 │    * turns a `/*` comment into a `/**` comment, as well as surrounding whitespace.
33 │    */
34 ▶   CLOSURE = '* @pureOrBreakMyCode ',
35 │ 
36 ▶   TERSER = '@__PURE__',
37 │ }
38 │ 
39 │ /**
40 │  * A TypeScript flavoured implementation of the AstFactory.
41 │  */
42 ▶ export class TypeScriptAstFactory implements AstFactory<ts.Statement, ts.Expression, ts.TypeNode> {
43 ▶   private externalSourceFiles = new Map<string, ts.SourceMapSource>();
44 │ 
45 ▶   private readonly UNARY_OPERATORS: Record<UnaryOperator, ts.PrefixUnaryOperator> =
46 │     /* @__PURE__ */ (() => ({
47 ▶       '+': ts.SyntaxKind.PlusToken,
48 ▶       '-': ts.SyntaxKind.MinusToken,
49 ▶       '!': ts.SyntaxKind.ExclamationToken,
50 │     }))();
51 │ 
```

📄 `angular/packages/compiler-cli/src/ngtsc/translator/src/typescript_ast_factory.ts` L52–91 （▶ の行: 52, 73, 83–90）

```ts
52 ▶   private readonly BINARY_OPERATORS: Record<BinaryOperator, ts.BinaryOperator> =
53 │     /* @__PURE__ */ (() => ({
54 │       '&&': ts.SyntaxKind.AmpersandAmpersandToken,
55 │       '>': ts.SyntaxKind.GreaterThanToken,
56 │       '>=': ts.SyntaxKind.GreaterThanEqualsToken,
57 │       '&': ts.SyntaxKind.AmpersandToken,
58 │       '|': ts.SyntaxKind.BarToken,
59 │       '/': ts.SyntaxKind.SlashToken,
60 │       '==': ts.SyntaxKind.EqualsEqualsToken,
61 │       '===': ts.SyntaxKind.EqualsEqualsEqualsToken,
62 │       '<': ts.SyntaxKind.LessThanToken,
63 │       '<=': ts.SyntaxKind.LessThanEqualsToken,
64 │       '-': ts.SyntaxKind.MinusToken,
65 │       '%': ts.SyntaxKind.PercentToken,
66 │       '*': ts.SyntaxKind.AsteriskToken,
67 │       '**': ts.SyntaxKind.AsteriskAsteriskToken,
68 │       '!=': ts.SyntaxKind.ExclamationEqualsToken,
69 │       '!==': ts.SyntaxKind.ExclamationEqualsEqualsToken,
70 │       '||': ts.SyntaxKind.BarBarToken,
71 │       '+': ts.SyntaxKind.PlusToken,
72 │       '??': ts.SyntaxKind.QuestionQuestionToken,
73 ▶       '=': ts.SyntaxKind.EqualsToken,
74 │       '+=': ts.SyntaxKind.PlusEqualsToken,
75 │       '-=': ts.SyntaxKind.MinusEqualsToken,
76 │       '*=': ts.SyntaxKind.AsteriskEqualsToken,
77 │       '/=': ts.SyntaxKind.SlashEqualsToken,
78 │       '%=': ts.SyntaxKind.PercentEqualsToken,
79 │       '**=': ts.SyntaxKind.AsteriskAsteriskEqualsToken,
80 │       '&&=': ts.SyntaxKind.AmpersandAmpersandEqualsToken,
81 │       '||=': ts.SyntaxKind.BarBarEqualsToken,
82 │       '??=': ts.SyntaxKind.QuestionQuestionEqualsToken,
83 ▶       '&=': ts.SyntaxKind.AmpersandEqualsToken,
84 ▶       '|=': ts.SyntaxKind.BarEqualsToken,
85 ▶       '>>=': ts.SyntaxKind.GreaterThanGreaterThanEqualsToken,
86 ▶       '>>>=': ts.SyntaxKind.GreaterThanGreaterThanGreaterThanEqualsToken,
87 ▶       '<<=': ts.SyntaxKind.LessThanLessThanEqualsToken,
88 ▶       '^=': ts.SyntaxKind.CaretEqualsToken,
89 ▶       'in': ts.SyntaxKind.InKeyword,
90 ▶       'instanceof': ts.SyntaxKind.InstanceOfKeyword,
91 │     }))();
```

📄 `angular/packages/compiler-cli/src/ngtsc/translator/src/typescript_ast_factory.ts` L93–128 （▶ の行: 95–97, 100, 102, 104, 111, 119–121, 127）

```ts
 93 │   private readonly VAR_TYPES: Record<VariableDeclarationType, ts.NodeFlags> =
 94 │     /* @__PURE__ */ (() => ({
 95 ▶       'const': ts.NodeFlags.Const,
 96 ▶       'let': ts.NodeFlags.Let,
 97 ▶       'var': ts.NodeFlags.None,
 98 │     }))();
 99 │ 
100 ▶   constructor(private annotateForClosureCompiler: boolean) {}
101 │ 
102 ▶   attachComments = attachComments;
103 │ 
104 ▶   createArrayLiteral = ts.factory.createArrayLiteralExpression;
105 │ 
106 │   createAssignment(
107 │     target: ts.Expression,
108 │     operator: BinaryOperator,
109 │     value: ts.Expression,
110 │   ): ts.Expression {
111 ▶     return ts.factory.createBinaryExpression(target, this.BINARY_OPERATORS[operator], value);
112 │   }
113 │ 
114 │   createBinaryExpression(
115 │     leftOperand: ts.Expression,
116 │     operator: BinaryOperator,
117 │     rightOperand: ts.Expression,
118 │   ): ts.Expression {
119 ▶     return ts.factory.createBinaryExpression(
120 ▶       leftOperand,
121 ▶       this.BINARY_OPERATORS[operator],
122 │       rightOperand,
123 │     );
124 │   }
125 │ 
126 │   createBlock(body: ts.Statement[]): ts.Statement {
127 ▶     return ts.factory.createBlock(body);
128 │   }
```

1. **34・36 行目：2 つの印**

   Terser などのバンドラは `/*@__PURE__*/` を、Closure Compiler は JSDoc の形の `@pureOrBreakMyCode` を読みます。34 行目の文字列は先頭の `*` と前後の空白まで含み、`/*` と `*/` で囲まれて `/** @pureOrBreakMyCode */` になります（デモ「pure（Closure の印）」）。どちらにするかは 100 行目のコンストラクタの引数で、`translateStatement` が `annotateForClosureCompiler` から渡します。
2. **45〜98 行目：表は Record**

   `Record<BinaryOperator, ts.BinaryOperator>` なので、約束の文字の集まりに 1 つでも欠けがあると型の誤りになります。83〜88 行目の 6 つの代入は、約束にあるから表にもある、という行で、出力 AST からは来ません（[第 3 回](03-trx-ast-factory.md)）。
3. **95〜97 行目・102〜104 行目：変数の種類と、そのまま渡すメソッド**

   `var` は `NodeFlags.None`（印なし）です。102 行目の `attachComments` は 7 節の関数をそのまま、104 行目の `createArrayLiteral` などは `ts.factory` の関数をそのまま入れています。引数の並びが約束と同じものは包まずに渡す、という書き方で、179・193・269・314・316・330・384〜388 行目も同じです。

📄 `angular/packages/compiler-cli/src/ngtsc/translator/src/typescript_ast_factory.ts` L130–147 （▶ の行: 136, 138, 142–143）

```ts
130 │   createCallChain(
131 │     callee: ts.Expression,
132 │     args: ts.Expression[],
133 │     pure: boolean,
134 │     isOptional: boolean,
135 │   ): ts.Expression {
136 ▶     const call = ts.factory.createCallChain(
137 │       callee,
138 ▶       isOptional ? ts.factory.createToken(ts.SyntaxKind.QuestionDotToken) : undefined,
139 │       undefined,
140 │       args,
141 │     );
142 ▶     if (pure) {
143 ▶       this.markAsPure(call);
144 │     }
145 │     return call;
146 │   }
147 │ 
```

138 行目、`isOptional` のときだけ `?.` の字（`QuestionDotToken`）を渡し、そうでなければ `undefined` を渡します。`ts.factory.createCallChain` は字が無くても「連なりの一部」の印（`NodeFlags.OptionalChain`）を付けるので、`a?.b.c()` の `.c()` も連なりとして印字されます（[第 1 回](01-trx-translator-statements.md)の 4 節）。

## 3. 関数・リテラル・アクセス

📄 `angular/packages/compiler-cli/src/ngtsc/translator/src/typescript_ast_factory.ts` L165–201 （▶ の行: 170, 172, 174, 188, 197, 199）

```ts
165 │   createConditional(
166 │     condition: ts.Expression,
167 │     whenTrue: ts.Expression,
168 │     whenFalse: ts.Expression,
169 │   ): ts.Expression {
170 ▶     return ts.factory.createConditionalExpression(
171 │       condition,
172 ▶       undefined,
173 │       whenTrue,
174 ▶       undefined,
175 │       whenFalse,
176 │     );
177 │   }
178 │ 
179 │   createElementAccess = ts.factory.createElementAccessExpression;
180 │ 
181 │   createElementAccessChain(
182 │     expression: ts.Expression,
183 │     element: ts.Expression,
184 │     isOptional: boolean,
185 │   ): ts.Expression {
186 │     return ts.factory.createElementAccessChain(
187 │       expression,
188 ▶       isOptional ? ts.factory.createToken(ts.SyntaxKind.QuestionDotToken) : undefined,
189 │       element,
190 │     );
191 │   }
192 │ 
193 │   createExpressionStatement = ts.factory.createExpressionStatement;
194 │ 
195 │   createDynamicImport(url: string | ts.Expression) {
196 │     return ts.factory.createCallExpression(
197 ▶       ts.factory.createToken(ts.SyntaxKind.ImportKeyword) as ts.ImportExpression,
198 │       /* type */ undefined,
199 ▶       [typeof url === 'string' ? ts.factory.createStringLiteral(url) : url],
200 │     );
201 │   }
```

197 行目、動的 import は `ImportKeyword` の字を「呼ばれる関数」に見立てた呼び出しとして作ります（デモ「動的 import の節点」の木の `CallExpression` の下の `ImportKeyword`）。

📄 `angular/packages/compiler-cli/src/ngtsc/translator/src/typescript_ast_factory.ts` L203–239 （▶ の行: 208–209, 216–217, 227, 233）

```ts
203 │   createFunctionDeclaration(
204 │     functionName: string,
205 │     parameters: Parameter<ts.TypeNode>[],
206 │     body: ts.Statement,
207 │   ): ts.Statement {
208 ▶     if (!ts.isBlock(body)) {
209 ▶       throw new Error(`Invalid syntax, expected a block, but got ${ts.SyntaxKind[body.kind]}.`);
210 │     }
211 │     return ts.factory.createFunctionDeclaration(
212 │       undefined,
213 │       undefined,
214 │       functionName,
215 │       undefined,
216 ▶       parameters.map((param) => this.createParameter(param)),
217 ▶       undefined,
218 │       body,
219 │     );
220 │   }
221 │ 
222 │   createFunctionExpression(
223 │     functionName: string | null,
224 │     parameters: Parameter<ts.TypeNode>[],
225 │     body: ts.Statement,
226 │   ): ts.Expression {
227 ▶     if (!ts.isBlock(body)) {
228 │       throw new Error(`Invalid syntax, expected a block, but got ${ts.SyntaxKind[body.kind]}.`);
229 │     }
230 │     return ts.factory.createFunctionExpression(
231 │       undefined,
232 │       undefined,
233 ▶       functionName ?? undefined,
234 │       undefined,
235 │       parameters.map((param) => this.createParameter(param)),
236 │       undefined,
237 │       body,
238 │     );
239 │   }
```

📄 `angular/packages/compiler-cli/src/ngtsc/translator/src/typescript_ast_factory.ts` L241–277 （▶ の行: 245, 252, 255, 263, 265, 276）

```ts
241 │   createArrowFunctionExpression(
242 │     parameters: Parameter<ts.TypeNode>[],
243 │     body: ts.Statement | ts.Expression,
244 │   ): ts.Expression {
245 ▶     if (ts.isStatement(body) && !ts.isBlock(body)) {
246 │       throw new Error(`Invalid syntax, expected a block, but got ${ts.SyntaxKind[body.kind]}.`);
247 │     }
248 │ 
249 │     return ts.factory.createArrowFunction(
250 │       undefined,
251 │       undefined,
252 ▶       parameters.map((param) => this.createParameter(param)),
253 │       undefined,
254 │       undefined,
255 ▶       body,
256 │     );
257 │   }
258 │ 
259 │   private createParameter(param: Parameter<ts.TypeNode>): ts.ParameterDeclaration {
260 │     return ts.factory.createParameterDeclaration(
261 │       undefined,
262 │       undefined,
263 ▶       param.name,
264 │       undefined,
265 ▶       param.type ?? undefined,
266 │     );
267 │   }
268 │ 
269 │   createIdentifier = ts.factory.createIdentifier;
270 │ 
271 │   createIfStatement(
272 │     condition: ts.Expression,
273 │     thenStatement: ts.Statement,
274 │     elseStatement: ts.Statement | null,
275 │   ): ts.Statement {
276 ▶     return ts.factory.createIfStatement(condition, thenStatement, elseStatement ?? undefined);
277 │   }
```

217・236・253 行目の `undefined` は戻り値の型の欄で、8576f161ae4 ではいつも空です。22.2.7 ではここに `returnType ?? undefined` が入ります（[第 1 回](01-trx-translator-statements.md)の囲み）。265 行目、型の無い引数は注釈を省きます。

📄 `angular/packages/compiler-cli/src/ngtsc/translator/src/typescript_ast_factory.ts` L279–312 （▶ の行: 280–281, 283, 285, 287, 289, 305–307）

```ts
279 │   createLiteral(value: string | number | boolean | null | undefined): ts.Expression {
280 ▶     if (value === undefined) {
281 ▶       return ts.factory.createIdentifier('undefined');
282 │     } else if (value === null) {
283 ▶       return ts.factory.createNull();
284 │     } else if (typeof value === 'boolean') {
285 ▶       return value ? ts.factory.createTrue() : ts.factory.createFalse();
286 │     } else if (typeof value === 'number') {
287 ▶       return tsNumericExpression(value);
288 │     } else {
289 ▶       return ts.factory.createStringLiteral(value);
290 │     }
291 │   }
292 │ 
293 │   createNewExpression(expression: ts.Expression, args: ts.Expression[]): ts.Expression {
294 │     return ts.factory.createNewExpression(expression, undefined, args);
295 │   }
296 │ 
297 │   createObjectLiteral(properties: ObjectLiteralProperty<ts.Expression>[]): ts.Expression {
298 │     return ts.factory.createObjectLiteralExpression(
299 │       properties.map((prop) => {
300 │         if (prop.kind === 'spread') {
301 │           return ts.factory.createSpreadAssignment(prop.expression);
302 │         }
303 │ 
304 │         return ts.factory.createPropertyAssignment(
305 ▶           prop.quoted
306 ▶             ? ts.factory.createStringLiteral(prop.propertyName)
307 ▶             : ts.factory.createIdentifier(prop.propertyName),
308 │           prop.value,
309 │         );
310 │       }),
311 │     );
312 │   }
```

📄 `angular/packages/compiler-cli/src/ngtsc/translator/src/ts_util.ts` L11–23 （▶ の行: 15–19, 22）

```ts
11 │ /**
12 │  * Creates a TypeScript node representing a numeric value.
13 │  */
14 │ export function tsNumericExpression(value: number): ts.NumericLiteral | ts.PrefixUnaryExpression {
15 ▶   // As of TypeScript 5.3 negative numbers are represented as `prefixUnaryOperator` and passing a
16 ▶   // negative number (even as a string) into `createNumericLiteral` will result in an error.
17 ▶   if (value < 0) {
18 ▶     const operand = ts.factory.createNumericLiteral(Math.abs(value));
19 ▶     return ts.factory.createPrefixUnaryExpression(ts.SyntaxKind.MinusToken, operand);
20 │   }
21 │ 
22 ▶   return ts.factory.createNumericLiteral(value);
23 │ }
```

1. **280〜281 行目：undefined は識別子**

   `undefined` はリテラルではなく、`undefined` という名前の識別子として書きます。
2. **ts\_util.ts の 17〜20 行目：負の数**

   15〜16 行目のコメントのとおり、TypeScript 5.3 から負の数を数のリテラルの節に入れられなくなったので、`-` の前置演算子と絶対値の組にします（2023-11-09 の 94096c6ede6、TypeScript 5.3 への対応）。17 行目の比べ方は `value < 0` なので、`-0` は通らず 22 行目で `0` と書かれます。デモの「負の数・-0・大きな数」の出力は `[-5, 0, 1e+21, 0.5]` でした（Babel 版は `-0`。[第 3 回](03-trx-ast-factory.md)）。`NaN` と `Infinity` も数のリテラルの節のまま、その字で書かれます。
3. **305〜307 行目：鍵の引用符**

   `quoted` なら文字列のリテラル、そうでなければ識別子です。識別子として正しい名前かは確かめないので、`quoted: false` で `a-b` を渡すと、そのまま `a-b: 1` の字になります。

📄 `angular/packages/compiler-cli/src/ngtsc/translator/src/typescript_ast_factory.ts` L314–345 （▶ の行: 323, 325, 333, 340–343）

```ts
314 │   createParenthesizedExpression = ts.factory.createParenthesizedExpression;
315 │ 
316 │   createPropertyAccess = ts.factory.createPropertyAccessExpression;
317 │ 
318 │   createPropertyAccessChain(
319 │     expression: ts.Expression,
320 │     propertyName: string,
321 │     isOptional: boolean,
322 │   ): ts.Expression {
323 ▶     return ts.factory.createPropertyAccessChain(
324 │       expression,
325 ▶       isOptional ? ts.factory.createToken(ts.SyntaxKind.QuestionDotToken) : undefined,
326 │       propertyName,
327 │     );
328 │   }
329 │ 
330 │   createSpreadElement = ts.factory.createSpreadElement;
331 │ 
332 │   createReturnStatement(expression: ts.Expression | null): ts.Statement {
333 ▶     return ts.factory.createReturnStatement(expression ?? undefined);
334 │   }
335 │ 
336 │   createTaggedTemplate(
337 │     tag: ts.Expression,
338 │     template: TemplateLiteral<ts.Expression>,
339 │   ): ts.Expression {
340 ▶     return ts.factory.createTaggedTemplateExpression(
341 ▶       tag,
342 ▶       undefined,
343 ▶       this.createTemplateLiteral(template),
344 │     );
345 │   }
```

## 4. テンプレートリテラルの頭・中・尾

📄 `angular/packages/compiler-cli/src/ngtsc/translator/src/typescript_ast_factory.ts` L347–382 （▶ の行: 351–352, 356, 358–360, 365, 367–368, 373–374, 378–379）

```ts
347 │   createTemplateLiteral(template: TemplateLiteral<ts.Expression>): ts.TemplateLiteral {
348 │     let templateLiteral: ts.TemplateLiteral;
349 │     const length = template.elements.length;
350 │     const head = template.elements[0];
351 ▶     if (length === 1) {
352 ▶       templateLiteral = ts.factory.createNoSubstitutionTemplateLiteral(head.cooked, head.raw);
353 │     } else {
354 │       const spans: ts.TemplateSpan[] = [];
355 │       // Create the middle parts
356 ▶       for (let i = 1; i < length - 1; i++) {
357 │         const {cooked, raw, range} = template.elements[i];
358 ▶         const middle = createTemplateMiddle(cooked, raw);
359 ▶         if (range !== null) {
360 ▶           this.setSourceMapRange(middle, range);
361 │         }
362 │         spans.push(ts.factory.createTemplateSpan(template.expressions[i - 1], middle));
363 │       }
364 │       // Create the tail part
365 ▶       const resolvedExpression = template.expressions[length - 2];
366 │       const templatePart = template.elements[length - 1];
367 ▶       const templateTail = createTemplateTail(templatePart.cooked, templatePart.raw);
368 ▶       if (templatePart.range !== null) {
369 │         this.setSourceMapRange(templateTail, templatePart.range);
370 │       }
371 │       spans.push(ts.factory.createTemplateSpan(resolvedExpression, templateTail));
372 │       // Put it all together
373 ▶       templateLiteral = ts.factory.createTemplateExpression(
374 ▶         ts.factory.createTemplateHead(head.cooked, head.raw),
375 │         spans,
376 │       );
377 │     }
378 ▶     if (head.range !== null) {
379 ▶       this.setSourceMapRange(templateLiteral, head.range);
380 │     }
381 │     return templateLiteral;
382 │   }
```

📄 `angular/packages/compiler-cli/src/ngtsc/translator/src/typescript_ast_factory.ts` L499–513 （▶ の行: 499–500, 502–503）

```ts
499 ▶ // HACK: Use this in place of `ts.createTemplateMiddle()`.
500 ▶ // Revert once https://github.com/microsoft/TypeScript/issues/35374 is fixed.
501 │ export function createTemplateMiddle(cooked: string, raw: string): ts.TemplateMiddle {
502 ▶   const node: ts.TemplateLiteralLikeNode = ts.factory.createTemplateHead(cooked, raw);
503 ▶   (node.kind as ts.SyntaxKind) = ts.SyntaxKind.TemplateMiddle;
504 │   return node as ts.TemplateMiddle;
505 │ }
506 │ 
507 │ // HACK: Use this in place of `ts.createTemplateTail()`.
508 │ // Revert once https://github.com/microsoft/TypeScript/issues/35374 is fixed.
509 │ export function createTemplateTail(cooked: string, raw: string): ts.TemplateTail {
510 │   const node: ts.TemplateLiteralLikeNode = ts.factory.createTemplateHead(cooked, raw);
511 │   (node.kind as ts.SyntaxKind) = ts.SyntaxKind.TemplateTail;
512 │   return node as ts.TemplateTail;
513 │ }
```

1. **351〜352 行目：部品が 1 つなら置き換えなしの形**

   `` `plain` `` は `NoSubstitutionTemplateLiteral` の節 1 つです。
2. **356〜371 行目：中と尾**

   部品が n 個なら、頭 1 つ、中 n−2 個、尾 1 つです。中と尾は `ts.factory.createTemplateMiddle`・`createTemplateTail` を使わず、499〜513 行目の関数で**頭の節を作ってから kind を書き換えます**。500 行目のコメントは「TypeScript の issue 35374 が直ったら戻す」です。その issue は 2026-09-03 に閉じられ、閉じたときのコメントは「TypeScript 7 より前の API はもう直さない」でした。戻す日は来ないことになります。
3. **359〜361・368〜370・378〜380 行目：範囲の付き方**

   中と尾は自分の節に、頭の範囲は 378 行目で**テンプレートリテラル全体**に付けます。デモ「要素 3 つ（頭・中・尾）と範囲」の木では、`TemplateExpression` に `[0,1)`、`TemplateMiddle` に `[6,7)`、`TemplateTail` に `[12,13)` が付き、頭の節には付いていません。

## 5. 変数の宣言とソースマップの範囲

📄 `angular/packages/compiler-cli/src/ngtsc/translator/src/typescript_ast_factory.ts` L384–418 （▶ の行: 391, 400, 402, 407–408, 411, 417）

```ts
384 │   createThrowStatement = ts.factory.createThrowStatement;
385 │ 
386 │   createTypeOfExpression = ts.factory.createTypeOfExpression;
387 │ 
388 │   createVoidExpression = ts.factory.createVoidExpression;
389 │ 
390 │   createUnaryExpression(operator: UnaryOperator, operand: ts.Expression): ts.Expression {
391 ▶     return ts.factory.createPrefixUnaryExpression(this.UNARY_OPERATORS[operator], operand);
392 │   }
393 │ 
394 │   createVariableDeclaration(
395 │     variableName: string,
396 │     initializer: ts.Expression | null,
397 │     variableType: VariableDeclarationType,
398 │     type: ts.TypeNode | null,
399 │   ): ts.Statement {
400 ▶     return ts.factory.createVariableStatement(
401 │       undefined,
402 ▶       ts.factory.createVariableDeclarationList(
403 │         [
404 │           ts.factory.createVariableDeclaration(
405 │             variableName,
406 │             undefined,
407 ▶             type ?? undefined,
408 ▶             initializer ?? undefined,
409 │           ),
410 │         ],
411 ▶         this.VAR_TYPES[variableType],
412 │       ),
413 │     );
414 │   }
415 │ 
416 │   createRegularExpressionLiteral(body: string, flags: string | null): ts.Expression {
417 ▶     return ts.factory.createRegularExpressionLiteral(`/${body}/${flags ?? ''}`);
418 │   }
```

417 行目、正規表現は `/本体/flags` の字をつなぐだけで、本体のエスケープはしません（[第 2 回](02-trx-translator-expressions.md)の `/a/b/`）。

📄 `angular/packages/compiler-cli/src/ngtsc/translator/src/typescript_ast_factory.ts` L420–458 （▶ の行: 421–422, 425–427, 429, 433–436, 452）

```ts
420 │   setSourceMapRange<T extends ts.Node>(node: T, sourceMapRange: SourceMapRange | null): T {
421 ▶     if (sourceMapRange === null) {
422 ▶       return node;
423 │     }
424 │ 
425 ▶     const url = sourceMapRange.url;
426 ▶     if (!this.externalSourceFiles.has(url)) {
427 ▶       this.externalSourceFiles.set(
428 │         url,
429 ▶         ts.createSourceMapSource(url, sourceMapRange.content, (pos) => pos),
430 │       );
431 │     }
432 │     const source = this.externalSourceFiles.get(url);
433 ▶     ts.setSourceMapRange(node, {
434 ▶       pos: sourceMapRange.start.offset,
435 ▶       end: sourceMapRange.end.offset,
436 ▶       source,
437 │     });
438 │     return node;
439 │   }
440 │ 
441 │   createBuiltInType(type: BuiltInType): ts.TypeNode {
442 │     switch (type) {
443 │       case 'any':
444 │         return ts.factory.createKeywordTypeNode(ts.SyntaxKind.AnyKeyword);
445 │       case 'boolean':
446 │         return ts.factory.createKeywordTypeNode(ts.SyntaxKind.BooleanKeyword);
447 │       case 'number':
448 │         return ts.factory.createKeywordTypeNode(ts.SyntaxKind.NumberKeyword);
449 │       case 'string':
450 │         return ts.factory.createKeywordTypeNode(ts.SyntaxKind.StringKeyword);
451 │       case 'function':
452 ▶         return ts.factory.createTypeReferenceNode(ts.factory.createIdentifier('Function'));
453 │       case 'never':
454 │         return ts.factory.createKeywordTypeNode(ts.SyntaxKind.NeverKeyword);
455 │       case 'unknown':
456 │         return ts.factory.createKeywordTypeNode(ts.SyntaxKind.UnknownKeyword);
457 │     }
458 │   }
```

1. **426〜431 行目：url ごとに 1 つの SourceMapSource**

   `ts.createSourceMapSource` は「元のファイル」の代わりの物で、TypeScript はこれを見て .js.map の `sources` と行・列を書きます。429 行目の 3 つ目の引数 `(pos) => pos` は、位置の読み替えをしない関数です。1 節のとおり入れ物は factory ごとなので、別々の `translateStatement` では同じ url でも別の物になります（デモの記録で `false`）。それでも .js.map の `sources` は `"demo.html"` 1 つで、TypeScript がファイル名で 1 つにまとめていました。
2. **433〜437 行目：使うのは offset だけ**

   約束の範囲は行・列も持ちますが（[第 3 回](03-trx-ast-factory.md)）、ここでは `offset` の 2 つだけを渡し、行と列は TypeScript が中身から計算します。デモの対応表では、出力の第 2 行の `title` が demo.html の第 1 行・8 列に戻っています。

📄 `angular/packages/compiler-cli/src/ngtsc/translator/src/typescript_ast_factory.ts` L460–497 （▶ の行: 461–462, 470–471, 477, 488–491, 495）

```ts
460 │   createExpressionType(expression: ts.Expression, typeParams: ts.TypeNode[] | null): ts.TypeNode {
461 ▶     const typeName = getEntityTypeFromExpression(expression);
462 ▶     return ts.factory.createTypeReferenceNode(typeName, typeParams ?? undefined);
463 │   }
464 │ 
465 │   createArrayType(elementType: ts.TypeNode): ts.TypeNode {
466 │     return ts.factory.createArrayTypeNode(elementType);
467 │   }
468 │ 
469 │   createMapType(valueType: ts.TypeNode): ts.TypeNode {
470 ▶     return ts.factory.createTypeLiteralNode([
471 ▶       ts.factory.createIndexSignature(
472 │         undefined,
473 │         [
474 │           ts.factory.createParameterDeclaration(
475 │             undefined,
476 │             undefined,
477 ▶             'key',
478 │             undefined,
479 │             ts.factory.createKeywordTypeNode(ts.SyntaxKind.StringKeyword),
480 │           ),
481 │         ],
482 │         valueType,
483 │       ),
484 │     ]);
485 │   }
486 │ 
487 │   transplantType(type: ts.TypeNode): ts.TypeNode {
488 ▶     if (
489 ▶       typeof type.kind === 'number' &&
490 ▶       typeof type.getSourceFile === 'function' &&
491 ▶       ts.isTypeNode(type)
492 │     ) {
493 │       return type;
494 │     }
495 ▶     throw new Error('Attempting to transplant a type node from a non-TypeScript AST: ' + type);
496 │   }
497 │ }
```

📄 `angular/packages/compiler-cli/src/ngtsc/translator/src/typescript_ast_factory.ts` L544–556 （▶ の行: 545, 548–549, 553, 555）

```ts
544 │ function getEntityTypeFromExpression(expression: ts.Expression): ts.EntityName {
545 ▶   if (ts.isIdentifier(expression)) {
546 │     return expression;
547 │   }
548 ▶   if (ts.isPropertyAccessExpression(expression)) {
549 ▶     const left = getEntityTypeFromExpression(expression.expression);
550 │     if (!ts.isIdentifier(expression.name)) {
551 │       throw new Error(`Unsupported property access for type reference: ${expression.name.text}`);
552 │     }
553 ▶     return ts.factory.createQualifiedName(left, expression.name);
554 │   }
555 ▶   throw new Error(`Unsupported expression for type reference: ${ts.SyntaxKind[expression.kind]}`);
556 │ }
```

型の参照は、訳された式（`i0.Signal` のプロパティアクセス）を 544〜556 行目で修飾名（`QualifiedName`）に直して作ります（デモ「式の型・配列・Map・Function」）。488〜495 行目の `transplantType` は「TypeScript の型の節か」を、`kind` が数か・`getSourceFile` があるか・`ts.isTypeNode` の 3 つで確かめ、違えば 495 行目で投げます（デモ「TypeScript の節点でない型を移す」）。

## 6. コメントの付け方

📄 `angular/packages/compiler-cli/src/ngtsc/translator/src/typescript_ast_factory.ts` L515–542 （▶ の行: 526, 529–530, 534, 537–538）

```ts
515 │ /**
516 │  * Attach the given `leadingComments` to the `statement` node.
517 │  *
518 │  * @param statement The statement that will have comments attached.
519 │  * @param leadingComments The comments to attach to the statement.
520 │  */
521 │ export function attachComments(
522 │   statement: ts.Statement | ts.Expression,
523 │   leadingComments: LeadingComment[],
524 │ ): void {
525 │   for (const comment of leadingComments) {
526 ▶     const commentKind = comment.multiline
527 │       ? ts.SyntaxKind.MultiLineCommentTrivia
528 │       : ts.SyntaxKind.SingleLineCommentTrivia;
529 ▶     if (comment.multiline) {
530 ▶       ts.addSyntheticLeadingComment(
531 │         statement,
532 │         commentKind,
533 │         comment.toString(),
534 ▶         comment.trailingNewline,
535 │       );
536 │     } else {
537 ▶       for (const line of comment.toString().split('\n')) {
538 ▶         ts.addSyntheticLeadingComment(statement, commentKind, line, comment.trailingNewline);
539 │       }
540 │     }
541 │   }
542 │ }
```

複数行コメントはそのまま 1 つ、1 行コメントは 537 行目で改行ごとに割って 1 行ずつ付けます。`trailingNewline` は TypeScript の「コメントのあとで改行するか」にそのまま渡ります。デモ「複数行コメント（改行あり・なし）」では、`/* keep newline */` のあとは改行し、`/* no newline */ b;` は同じ行に並びました。付ける先は「合成のコメント」（`addSyntheticLeadingComment`）で、元のソースのコメントとは別に節に持たせます。

## 7. デモ：組まれた ts の節点を印字する

> **🧪 記録：@angular/compiler-cli 22.2.7 の TypeScriptAstFactory が組んだ節**
>
> 記録のスクリプト rec-ch4.mjs が出力 AST を組み、`translateStatement`・`translateExpression` で直した節の木を、種類・字・合成のコメント・ソースマップの範囲（`ts.getSourceMapRange`）つきで印字しました。「ソースマップ」の場面だけは、直した文を `ts.transpileModule` の before 変換でファイルの後ろに足し、.js.map まで書かせて対応表を読み戻しています。
>
> ▶ [このデモはサイトで動かせます](https://angular-deep-dive-cyan.vercel.app/chapter/trx-typescript-factory)

📄 `記録のスクリプト rec-ch4.mjs`

```js
// 第 4 回（trx-typescript-factory）の記録。`node rec-ch4.mjs <出力の .data.ts>`
// translateStatement / translateExpression（中で TypeScriptAstFactory を使う）で組んだ ts の節点を、
// 種類・字・コメント・ソースマップの範囲つきの木として印字する。
// ソースマップの場面だけは、組んだ文を ts.transpileModule の before 変換でファイルに足して .js.map まで書かせ、
// 対応表（mappings）を読み戻す。
import fs from 'node:fs';
import { toViewer, o, ts, runTranslate, writeDataTs, VERSION, emptyFile, translateStatement, ImportManager, presetImportManagerForceNamespaceImports, span } from './lib.mjs';

const SCENES = [
  { key: 'tpl-1', group: 'テンプレートリテラル', label: '要素 1 つ（置き換えなし）',
    code: 'return new o.TemplateLiteralExpr([new o.TemplateLiteralElementExpr(\'plain\')], []);' },
  { key: 'tpl-2', group: 'テンプレートリテラル', label: '要素 2 つ（頭と尾）',
    code: `return new o.TemplateLiteralExpr(
  [new o.TemplateLiteralElementExpr('Hi '), new o.TemplateLiteralElementExpr('!')],
  [o.variable('name')],
);` },
  { key: 'tpl-3', group: 'テンプレートリテラル', label: '要素 3 つ（頭・中・尾）と範囲',
    code: `const src = 'a{{x}}b{{y}}c';
return new o.TemplateLiteralExpr(
  [
    new o.TemplateLiteralElementExpr('a', span(src, 0, 1)),
    new o.TemplateLiteralElementExpr('b', span(src, 6, 7)),
    new o.TemplateLiteralElementExpr('c', span(src, 12, 13)),
  ],
  [o.variable('x'), o.variable('y')],
);` },
  { key: 'tpl-raw', group: 'テンプレートリテラル', label: 'cooked と raw が違う',
    code: `return new o.TemplateLiteralExpr(
  [new o.TemplateLiteralElementExpr('line1\\nline2', null, 'line1\\\\nline2'), new o.TemplateLiteralElementExpr('\`')],
  [o.variable('x')],
);` },
  { key: 'var-kinds', group: '変数の宣言', label: 'const・let・var の印（NodeFlags）',
    code: `return [
  new o.DeclareVarStmt('a', o.literal(1), null, o.StmtModifier.Final),
  new o.DeclareVarStmt('b', o.literal(2)),
];` },
  { key: 'var-kinds-down', group: '変数の宣言', label: '同じ 2 つを downlevelVariableDeclarations で',
    options: { downlevelVariableDeclarations: true },
    code: `return [
  new o.DeclareVarStmt('a', o.literal(1), null, o.StmtModifier.Final),
  new o.DeclareVarStmt('b', o.literal(2)),
];` },
  { key: 'cmt-single', group: 'コメント', label: '1 行コメント（改行で割る）',
    code: `return o.variable('a').toStmt([o.leadingComment('first\\nsecond', false, true)]);` },
  { key: 'cmt-multi', group: 'コメント', label: '複数行コメント（改行あり・なし）',
    code: `return [
  o.variable('a').toStmt([o.leadingComment('keep newline', true, true)]),
  o.variable('b').toStmt([o.leadingComment('no newline', true, false)]),
];` },
  { key: 'pure-terser', group: 'コメント', label: 'pure（Terser の印）',
    code: `return o.variable('make').callFn([], null, true).toStmt();` },
  { key: 'pure-closure', group: 'コメント', label: 'pure（Closure の印）',
    options: { annotateForClosureCompiler: true },
    code: `return o.variable('make').callFn([], null, true).toStmt();` },
  { key: 'num', group: '数と型', label: '負の数・-0・大きな数',
    code: `return o.literalArr([o.literal(-5), o.literal(-0), o.literal(1e21), o.literal(0.5)]);` },
  { key: 'types', group: '数と型', label: '式の型・配列・Map・Function',
    code: `const ref = o.importExpr(new o.ExternalReference('@angular/core', 'Signal'));
return [
  new o.DeclareVarStmt('s', null, o.expressionType(ref, undefined, [o.STRING_TYPE])),
  new o.DeclareVarStmt('list', null, new o.ArrayType(o.NUMBER_TYPE)),
  new o.DeclareVarStmt('map', null, new o.MapType(o.BOOL_TYPE)),
  new o.DeclareVarStmt('m2', null, new o.MapType(null)),
  new o.DeclareVarStmt('f', null, o.FUNCTION_TYPE),
];` },
  { key: 'transplant-bad', group: '数と型', label: 'TypeScript の節点でない型を移す',
    code: `return new o.DeclareVarStmt('x', null, o.transplantedType({ type: 'TSAnyKeyword' }));` },
  { key: 'dyn', group: '数と型', label: '動的 import の節点',
    code: `return new o.DynamicImportExpr(o.variable('url'));` },
];
const scenes = SCENES.map((s) => ({ ...s, ...runTranslate(s) }));

// ソースマップ：同じ url の範囲を 2 つ持つ文を ts のファイルに足して、.js.map を書かせる
function sourceMapScene() {
  const tpl = '<h1>{{ title }}</h1>\n<p>{{ count }}</p>';
  const code = `const tpl = '<h1>{{ title }}</h1>\\n<p>{{ count }}</p>';
return [
  o.variable('ctx').prop('title').toStmt(),
  o.variable('title', null, span(tpl, 7, 12)).toStmt(),
  o.variable('count', null, span(tpl, 27, 32)).toStmt(),
  o.literalArr([o.variable('title', null, span(tpl, 7, 12)), o.variable('count', null, span(tpl, 27, 32))]).toStmt(),
];`;
  const stmts = new Function('o', 'span', code)(o, span);
  let factorySources = [];
  const out = ts.transpileModule('export {};\n', {
    fileName: 'app.ts',
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ES2022, sourceMap: true },
    transformers: {
      before: [
        () => (sf) => {
          const im = new ImportManager({ ...presetImportManagerForceNamespaceImports });
          const nodes = stmts.map((s) => translateStatement(sf, s, im, {}));
          const srcOf = (n) => { const r = ts.getSourceMapRange(n); return r && r.source ? r.source : null; };
          factorySources = nodes.map((n) => srcOf(n.expression));
          const arr = nodes[3].expression;
          factorySources.push(srcOf(arr.elements[0]), srcOf(arr.elements[1]));
          return ts.factory.updateSourceFile(sf, [...sf.statements, ...nodes]);
        },
      ],
    },
  });
  const map = JSON.parse(out.sourceMapText);
  const js = out.outputText.replace(/\n\/\/# sourceMappingURL=.*$/, '');
  // VLQ を読む
  const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  const decode = (str) => {
    const res = []; let shift = 0, value = 0;
    for (const ch of str) {
      let d = B64.indexOf(ch); const cont = d & 32; d &= 31; value += d << shift;
      if (cont) shift += 5; else { const neg = value & 1; value >>= 1; res.push(neg ? -value : value); value = 0; shift = 0; }
    }
    return res;
  };
  const rows = []; let src = 0, sl = 0, sc = 0;
  const jsLines = js.split('\n');
  map.mappings.split(';').forEach((line, gl) => {
    let gc = 0;
    for (const seg of line.split(',').filter(Boolean)) {
      const v = decode(seg); gc += v[0];
      if (v.length >= 4) {
        src += v[1]; sl += v[2]; sc += v[3];
        const srcName = map.sources[src];
        const content = srcName === 'demo.html' ? tpl : 'export {};\n';
        const srcLine = content.split('\n')[sl] ?? '';
        rows.push(`出力 ${gl + 1}:${gc + 1}「${(jsLines[gl] ?? '').slice(gc, gc + 12)}」 → ${srcName} ${sl + 1}:${sc + 1}「${srcLine.slice(sc, sc + 12)}」`);
      }
    }
  });
  return {
    key: 'map', group: 'ソースマップ', label: '範囲を .js.map まで書かせる', code,
    printed: js, tree: rows.join('\n'),
    imports: [
      `map.sources = ${JSON.stringify(map.sources)}`,
      `別々の文（2 行目と 3 行目）の SourceMapSource が同じ物か: ${factorySources[1] !== null && factorySources[1] === factorySources[2]}`,
      `1 つの文（4 行目の配列）の中の 2 つの SourceMapSource が同じ物か: ${factorySources[4] !== null && factorySources[4] === factorySources[5]}`,
    ],
    error: null,
  };
}
scenes.push(sourceMapScene());

writeDataTs(process.argv[2], `第 4 回の記録（手元の記録のスクリプト rec-ch4.mjs と共通部分 lib.mjs を @angular/compiler-cli ${VERSION} で走らせた出力）`, {
  SCENES: scenes.map((s) => toViewer(s)),
  RECORD_SCRIPT: fs.readFileSync(new URL(import.meta.url), 'utf8'),
});
for (const s of scenes) console.log(`--- ${s.key}\n${s.printed}${s.error ? '\nERR ' + s.error : ''}\n${s.tree}\n${s.imports.join('\n')}`);

```

## 8. 入れた・直したコミット

| コミット | 日付 | この章の行 |
| --- | --- | --- |
| 08de52b9f09 | 2019-02-08 | Pete Bacon Darwin がテンプレートのソースマップを足した。url ごとの `SourceMapSource` の入れ物はここから。 |
| fa79f516451 | 2019-07-30 | `$localize` のタグ付きテンプレートを出すようにした。`createTemplateMiddle` の回避策もここから。 |
| ee7857300be | 2019-11-26 | エスケープした字を含む部品の扱いを直したときに、回避策の関数にも手が入った。 |
| 297b123151e | 2020-09-09 | 訪問者から切り出して `TypeScriptAstFactory` にした。 |
| 94096c6ede6 | 2023-11-09 | TypeScript 5.3 への対応で、負の数を前置の `-` にする `tsNumericExpression`。 |
| 08bf93286d0 | 2026-09-17 | （22.2.x）戻り値の型。8576f161ae4 には無い。 |

## テストと直し方

- `translator/test/typescript_ast_factory_spec.ts` の `describe('TypeScriptAstFactory')`（:13）に、メソッドごとの describe が並びます。数は `describe('createLiteral()')`（:301）の `it('should create a negative number literal')`（:316）と ``it('should create a number literal for `NaN`')``（:323）、範囲は `describe('setSourceMapRange()')`（:615）の 1 つ、変数の種類は `describe('createVariableDeclaration()')`（:477）です。
- `-0`、テンプレートリテラルの中と尾（`createTemplateLiteral` を直接呼ぶ it は無く、`createTaggedTemplate` の :418 が部品 3 つで通るだけ）、1 行コメントの割り方を確かめる it はありません。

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

1. **-0 を残すなら**

   ts\_util.ts の 17 行目を `value < 0 || Object.is(value, -0)` にします。spec は typescript\_ast\_factory\_spec.ts の `describe('createLiteral()')` に `-0` の it を足します。出力 AST に `-0` のリテラルが来る道があるかは、テンプレートの式の解析では `-` と `0` の 2 つの節になるので、まず道を探すのが先です。
2. **回避策を外すなら**

   499〜513 行目を `ts.factory.createTemplateMiddle`・`createTemplateTail` に戻し、i18n の compliance のテスト（エスケープを含むメッセージ）が通るかを見ます。issue 35374 の場面（cooked と raw が食い違う字）を、spec に it として足してから外すのが順番です。

## 聞かれそうな質問

**Q. pure の印は、Terser と Closure で何が違いますか。**

コメントの中身です。`@__PURE__` と、JSDoc の形の `* @pureOrBreakMyCode `（typescript\_ast\_factory.ts:34・36）。どちらにするかはコンストラクタの `annotateForClosureCompiler`（100 行目）で決まります。

**Q. なぜ ts.factory.createTemplateMiddle を使わないのですか。**

TypeScript の issue 35374（エスケープを含む字で動かない）を避けるためで、頭の節を作ってから kind を書き換えます（501〜513 行目）。issue は「TypeScript 7 より前の API は直さない」として閉じられました。

**Q. ソースマップの行と列は誰が計算しますか。**

TypeScript です。factory は `offset` と、元のファイルの中身を持つ `SourceMapSource` だけを渡します（420〜439 行目）。

**Q. -1 はどんな節になりますか。**

`-` の前置演算子と `1` の数のリテラルの組です（ts\_util.ts:17〜20）。TypeScript 5.3 から負の数を数のリテラルに入れられないためです。

**Q. 1 行コメントに改行が入っていたらどうなりますか。**

行ごとに割って、`//` のコメントを行の数だけ付けます（537〜539 行目）。

## 読み終えて

- TypeScriptAstFactory の多くは ts.factory の関数をそのまま入れたもので、包むのは字や印を足すところだけ。
- テンプレートリテラルの中と尾は、閉じられた TypeScript の issue の回避策で作り続けている。
- SourceMapSource の入れ物は factory ごとで、factory は translate の呼び出しごとに作られる。
- 負の数は前置の - にするが、-0 は 0 になる。

---

← 前: [AstFactory の約束：出力先に依らない木の組み立て](03-trx-ast-factory.md)  
次: [型の翻訳：TypeTranslatorVisitor と TypeEmitter](05-trx-type-translator.md) →
