[目次](../README.md) › [コードを書き出す側の読み残し：translator・import の管理・JIT 向けの変換を行で埋める](README.md) › 第 3 回 / 全 12 回

# AstFactory の約束：出力先に依らない木の組み立て

> translator/src/api/ast\_factory.ts と api/import\_generator.ts：AstFactory のインターフェースが求める各メソッド（文・式・リテラル・関数・テンプレート・型・ソースマップ）、演算子と変数の種類の文字の集まり、SourceMapRange とテンプレートの部品の形、ImportGenerator と ImportRequest の約束。同じ出力 AST を TypeScript 版と Babel 版（linker）の factory で直して呼び出しの順が同じことを確かめ、もう呼ばれない createThrowStatement を見る。

angular/angular · 読了 約 11 分 · 発展 · [サイトで読む（デモが動きます）](https://angular-deep-dive-cyan.vercel.app/chapter/trx-ast-factory)

---

この章で分かること：`ExpressionTranslatorVisitor` が木を作るときに頼る `AstFactory` と、import を頼る `ImportGenerator` の約束（interface）です。どのメソッドが何を受け取って何を返すか、演算子や変数の種類がどんな文字の集まりで決められているか、ソースマップの範囲とテンプレートの部品がどんな形で渡るかを読みます。最後に、同じ出力 AST を TypeScript 版（ngtsc）と Babel 版（linker）の factory で直して、呼び出しの順が 1 つも違わないことを記録で確かめます。

読む対象は translator/src/api/ast\_factory.ts と api/import\_generator.ts です。CLI の oxc のリンカーが使う 3 つ目の実装 `StringAstFactory` は [oxc-linker-host](../oxc/03-oxc-linker-host.md) で読みました。

1. [1. 出力 AST を直す（1）文](01-trx-translator-statements.md)
2. [2. 出力 AST を直す（2）式](02-trx-translator-expressions.md)
3. **3. AstFactory の約束**（この章）
4. [4. TypeScriptAstFactory](04-trx-typescript-factory.md)
5. [5. 型の翻訳](05-trx-type-translator.md)
6. [6. ImportManager](06-trx-import-manager.md)
7. [7. import の使い回しと変換](07-trx-import-reuse.md)
8. [8. Ivy の変換の読み残し](08-trx-ivy-transform-rest.md)
9. [9. signal の debugName](09-trx-signal-debug-name.md)
10. [10. JIT 向けのデコレーターの書き下し](10-trx-jit-downlevel.md)
11. [11. signal の input などの JIT 変換](11-trx-jit-initializer.md)
12. [12. spec と issue](12-trx-tests-issues.md)

## 1. 約束の頭：出力先の言語を仮定しない

📄 `angular/packages/compiler-cli/src/ngtsc/translator/src/api/ast_factory.ts` L9–30 （▶ の行: 10, 12–14, 16, 23, 30）

```ts
 9 │ /**
10 ▶  * Used to create transpiler specific AST nodes from Angular Output AST nodes in an abstract way.
11 │  *
12 ▶  * Note that the `AstFactory` makes no assumptions about the target language being generated.
13 ▶  * It is up to the caller to do this - e.g. only call `createTaggedTemplate()` or pass `let`|`const`
14 ▶  * to `createVariableDeclaration()` if the final JS will allow it.
15 │  */
16 ▶ export interface AstFactory<TStatement, TExpression, TType> {
17 │   /**
18 │    * Attach the `leadingComments` to the given `statement` node.
19 │    *
20 │    * @param statement the statement where the comments are to be attached.
21 │    * @param leadingComments the comments to attach.
22 │    */
23 ▶   attachComments(statement: TStatement | TExpression, leadingComments: LeadingComment[]): void;
24 │ 
25 │   /**
26 │    * Create a literal array expression (e.g. `[expr1, expr2]`).
27 │    *
28 │    * @param elements a collection of the expressions to appear in each array slot.
29 │    */
30 ▶   createArrayLiteral(elements: TExpression[]): TExpression;
```

16 行目の型引数は文・式・型の 3 つです。12〜14 行目のコメントのとおり、factory は「この出力が ES5 で動くか」を考えません。`createTaggedTemplate` を呼んでよいか、`let`・`const` を渡してよいかは呼ぶ側の判断で、それが [第 1 回](01-trx-translator-statements.md)の `downlevelTaggedTemplates`・`downlevelVariableDeclarations` です。実装は 3 つあります。`TypeScriptAstFactory`（typescript\_ast\_factory.ts:42、ngtsc）、`BabelAstFactory`（linker/babel/src/ast/babel\_ast\_factory.ts:27、Babel のリンカー）、angular-cli の `StringAstFactory`（string-ast-factory.ts:29、型引数は `<string, unknown, string>` で、式も文字列で作る）です。

## 2. 式と文を作るメソッド

📄 `angular/packages/compiler-cli/src/ngtsc/translator/src/api/ast_factory.ts` L32–59 （▶ の行: 39, 48–51, 59）

```ts
32 │   /**
33 │    * Create an assignment expression (e.g. `lhsExpr = rhsExpr`).
34 │    *
35 │    * @param target an expression that evaluates to the left side of the assignment.
36 │    * @param operator binary assignment operator that will be applied.
37 │    * @param value an expression that evaluates to the right side of the assignment.
38 │    */
39 ▶   createAssignment(target: TExpression, operator: BinaryOperator, value: TExpression): TExpression;
40 │ 
41 │   /**
42 │    * Create a binary expression (e.g. `lhs && rhs`).
43 │    *
44 │    * @param leftOperand an expression that will appear on the left of the operator.
45 │    * @param operator the binary operator that will be applied.
46 │    * @param rightOperand an expression that will appear on the right of the operator.
47 │    */
48 ▶   createBinaryExpression(
49 ▶     leftOperand: TExpression,
50 ▶     operator: BinaryOperator,
51 ▶     rightOperand: TExpression,
52 │   ): TExpression;
53 │ 
54 │   /**
55 │    * Create a block of statements (e.g. `{ stmt1; stmt2; }`).
56 │    *
57 │    * @param body an array of statements to be wrapped in a block.
58 │    */
59 ▶   createBlock(body: TStatement[]): TStatement;
```

📄 `angular/packages/compiler-cli/src/ngtsc/translator/src/api/ast_factory.ts` L61–91 （▶ の行: 66, 68, 73, 76–77, 87）

```ts
61 │   /**
62 │    * Create an expression that is calling the `callee` with the given `args`.
63 │    *
64 │    * @param callee an expression that evaluates to a function to be called.
65 │    * @param args the arguments to be passed to the call.
66 ▶    * @param pure whether to mark the call as pure (having no side-effects).
67 │    */
68 ▶   createCallExpression(callee: TExpression, args: TExpression[], pure: boolean): TExpression;
69 │ 
70 │   /**
71 │    * Create a call chain expression (e.g. `callee?.(args)`).
72 │    */
73 ▶   createCallChain(
74 │     callee: TExpression,
75 │     args: TExpression[],
76 ▶     pure: boolean,
77 ▶     isOptional: boolean,
78 │   ): TExpression;
79 │ 
80 │   /**
81 │    * Create a ternary expression (e.g. `testExpr ? trueExpr : falseExpr`).
82 │    *
83 │    * @param condition an expression that will be tested for truthiness.
84 │    * @param thenExpression an expression that is executed if `condition` is truthy.
85 │    * @param elseExpression an expression that is executed if `condition` is falsy.
86 │    */
87 ▶   createConditional(
88 │     condition: TExpression,
89 │     thenExpression: TExpression,
90 │     elseExpression: TExpression,
91 │   ): TExpression;
```

39 行目の `createAssignment` は演算子を受け取ります（`=` だけでなく `+=` なども）。呼び出しは 66 行目の `pure`（副作用が無い印）を必ず受け取り、印の付け方は実装に任せます。TypeScript 版は `/*@__PURE__*/`、Babel 版は `/* @__PURE__ */` と、空白の有無まで違います（デモ）。73〜78 行目の `createCallChain` は 2026-04 の 2896c93cc10 で足された「?. の連なり」の版で、`isOptional` は「この節が ?. を持つか」です。

📄 `angular/packages/compiler-cli/src/ngtsc/translator/src/api/ast_factory.ts` L93–128 （▶ の行: 99, 104, 107, 115, 124–127）

```ts
 93 │   /**
 94 │    * Create an element access (e.g. `obj[expr]`).
 95 │    *
 96 │    * @param expression an expression that evaluates to the object to be accessed.
 97 │    * @param element an expression that evaluates to the element on the object.
 98 │    */
 99 ▶   createElementAccess(expression: TExpression, element: TExpression): TExpression;
100 │ 
101 │   /**
102 │    * Create an element access chain expression (e.g. `obj?.[expr]`).
103 │    */
104 ▶   createElementAccessChain(
105 │     expression: TExpression,
106 │     element: TExpression,
107 ▶     isOptional: boolean,
108 │   ): TExpression;
109 │ 
110 │   /**
111 │    * Create a statement that is simply executing the given `expression` (e.g. `x = 10;`).
112 │    *
113 │    * @param expression the expression to be converted to a statement.
114 │    */
115 ▶   createExpressionStatement(expression: TExpression): TStatement;
116 │ 
117 │   /**
118 │    * Create a statement that declares a function (e.g. `function foo(param1, param2) { stmt; }`).
119 │    *
120 │    * @param functionName the name of the function.
121 │    * @param parameters the names of the function's parameters.
122 │    * @param body a statement (or a block of statements) that are the body of the function.
123 │    */
124 ▶   createFunctionDeclaration(
125 ▶     functionName: string,
126 ▶     parameters: Parameter<TType>[],
127 ▶     body: TStatement,
128 │   ): TStatement;
```

📄 `angular/packages/compiler-cli/src/ngtsc/translator/src/api/ast_factory.ts` L130–162 （▶ の行: 138–139, 141, 151, 153, 162）

```ts
130 │   /**
131 │    * Create an expression that represents a function
132 │    * (e.g. `function foo(param1, param2) { stmt; }`).
133 │    *
134 │    * @param functionName the name of the function.
135 │    * @param parameters the names of the function's parameters.
136 │    * @param body a statement (or a block of statements) that are the body of the function.
137 │    */
138 ▶   createFunctionExpression(
139 ▶     functionName: string | null,
140 │     parameters: Parameter<TType>[],
141 ▶     body: TStatement,
142 │   ): TExpression;
143 │ 
144 │   /**
145 │    * Create an expression that represents an arrow function
146 │    * (e.g. `(param1, param2) => body`).
147 │    *
148 │    * @param parameters the names of the function's parameters.
149 │    * @param body an expression or block of statements that are the body of the function.
150 │    */
151 ▶   createArrowFunctionExpression(
152 │     parameters: Parameter<TType>[],
153 ▶     body: TExpression | TStatement,
154 │   ): TExpression;
155 │ 
156 │   /**
157 │    * Creates an expression that represents a dynamic import
158 │    * (e.g. `import('./some/path')`)
159 │    *
160 │    * @param url the URL that should by used in the dynamic import
161 │    */
162 ▶   createDynamicImport(url: string | TExpression): TExpression;
```

1. **127 行目・141 行目：本体は「文」**

   型の上は文 1 つですが、両方の実装とも「ブロックでなければ例外」です（TypeScript 版は typescript\_ast\_factory.ts:208・227、Babel 版は `assert(body, t.isBlockStatement)`）。訪問者はいつも `createBlock` で包んでから渡します。
2. **153 行目：アロー関数だけは式も受ける**

   `x => x * 2` の形です。文が来たらブロックであることを確かめます。
3. **162 行目：動的 import の URL**

   文字列か式です。訪問者は文字列なら先に `createLiteral` を通すので（translator.ts:417）、実際に来るのはいつも式です。

8576f161ae4 の 124〜128 行目・138〜142 行目・151〜154 行目には戻り値の型の引数がありません。main の d7dd34fd6a9（2026-09-16）と 22.2.x の 08bf93286d0 が 4 つ目の `returnType: TType | null` を足しました。コミットの文は「linker が関数の戻り値の型を捨てていた」で、Babel 版は `.ts` のファイルを書くときだけ型を付けます（4 節）。

📄 `angular/packages/compiler-cli/src/ngtsc/translator/src/api/ast_factory.ts` L164–199 （▶ の行: 169, 180, 183, 191, 199）

```ts
164 │   /**
165 │    * Create an identifier.
166 │    *
167 │    * @param name the name of the identifier.
168 │    */
169 ▶   createIdentifier(name: string): TExpression;
170 │ 
171 │   /**
172 │    * Create an if statement (e.g. `if (testExpr) { trueStmt; } else { falseStmt; }`).
173 │    *
174 │    * @param condition an expression that will be tested for truthiness.
175 │    * @param thenStatement a statement (or block of statements) that is executed if `condition` is
176 │    *     truthy.
177 │    * @param elseStatement a statement (or block of statements) that is executed if `condition` is
178 │    *     falsy.
179 │    */
180 ▶   createIfStatement(
181 │     condition: TExpression,
182 │     thenStatement: TStatement,
183 ▶     elseStatement: TStatement | null,
184 │   ): TStatement;
185 │ 
186 │   /**
187 │    * Create a simple literal (e.g. `"string"`, `123`, `false`, etc).
188 │    *
189 │    * @param value the value of the literal.
190 │    */
191 ▶   createLiteral(value: string | number | boolean | null | undefined): TExpression;
192 │ 
193 │   /**
194 │    * Create an expression that is instantiating the `expression` as a class.
195 │    *
196 │    * @param expression an expression that evaluates to a constructor to be instantiated.
197 │    * @param args the arguments to be passed to the constructor.
198 │    */
199 ▶   createNewExpression(expression: TExpression, args: TExpression[]): TExpression;
```

📄 `angular/packages/compiler-cli/src/ngtsc/translator/src/api/ast_factory.ts` L201–237 （▶ の行: 206, 213, 221, 226, 229, 237）

```ts
201 │   /**
202 │    * Create a literal object expression (e.g. `{ prop1: expr1, prop2: expr2 }`).
203 │    *
204 │    * @param properties the properties (key and value) to appear in the object.
205 │    */
206 ▶   createObjectLiteral(properties: ObjectLiteralProperty<TExpression>[]): TExpression;
207 │ 
208 │   /**
209 │    * Wrap an expression in parentheses.
210 │    *
211 │    * @param expression the expression to wrap in parentheses.
212 │    */
213 ▶   createParenthesizedExpression(expression: TExpression): TExpression;
214 │ 
215 │   /**
216 │    * Create a property access (e.g. `obj.prop`).
217 │    *
218 │    * @param expression an expression that evaluates to the object to be accessed.
219 │    * @param propertyName the name of the property to access.
220 │    */
221 ▶   createPropertyAccess(expression: TExpression, propertyName: string): TExpression;
222 │ 
223 │   /**
224 │    * Create a property access chain expression (e.g. `obj?.prop`).
225 │    */
226 ▶   createPropertyAccessChain(
227 │     expression: TExpression,
228 │     propertyName: string,
229 ▶     isOptional: boolean,
230 │   ): TExpression;
231 │ 
232 │   /**
233 │    * Create a return statement (e.g `return expr;`).
234 │    *
235 │    * @param expression the expression to be returned.
236 │    */
237 ▶   createReturnStatement(expression: TExpression | null): TStatement;
```

📄 `angular/packages/compiler-cli/src/ngtsc/translator/src/api/ast_factory.ts` L239–276 （▶ の行: 250, 262, 269, 276）

````ts
239 │   /**
240 │    * Create a tagged template literal string. E.g.
241 │    *
242 │    * ```
243 │    * tag`str1${expr1}str2${expr2}str3`
244 │    * ```
245 │    *
246 │    * @param tag an expression that is applied as a tag handler for this template string.
247 │    * @param template the collection of strings and expressions that constitute an interpolated
248 │    *     template literal.
249 │    */
250 ▶   createTaggedTemplate(tag: TExpression, template: TemplateLiteral<TExpression>): TExpression;
251 │ 
252 │   /**
253 │    * Create an untagged template literal
254 │    *
255 │    * ```
256 │    * `str1${expr1}str2${expr2}str3`
257 │    * ```
258 │    *
259 │    * @param template the collection of strings and expressions that constitute an interpolated
260 │    *     template literal.
261 │    */
262 ▶   createTemplateLiteral(template: TemplateLiteral<TExpression>): TExpression;
263 │ 
264 │   /**
265 │    * Create a throw statement (e.g. `throw expr;`).
266 │    *
267 │    * @param expression the expression to be thrown.
268 │    */
269 ▶   createThrowStatement(expression: TExpression): TStatement;
270 │ 
271 │   /**
272 │    * Create an expression that extracts the type of an expression (e.g. `typeof expr`).
273 │    *
274 │    * @param expression the expression whose type we want.
275 │    */
276 ▶   createTypeOfExpression(expression: TExpression): TExpression;
````

191 行目のリテラルは `string | number | boolean | null | undefined` の 5 つで、どう書くかは実装次第です（4 節の -0 と Infinity）。269 行目の `createThrowStatement` は約束にありますが、**訪問者はどこからも呼びません**。出力 AST の `ThrowStmt` は 2021-12-08 の f352c2bed9e（JoostK「remove some unused output AST types」）で消え、いまの文の訪問は 5 種類だけです。3 つの実装は今もこのメソッドを持っています。

📄 `angular/packages/compiler-cli/src/ngtsc/translator/src/api/ast_factory.ts` L278–313 （▶ の行: 279, 281, 283, 288, 291, 298, 300, 303–304, 313）

```ts
278 │   /**
279 ▶    * Create an expression that evaluates an expression and returns `undefined`.
280 │    *
281 ▶    * @param expression the expression whose type we want.
282 │    */
283 ▶   createVoidExpression(expression: TExpression): TExpression;
284 │ 
285 │   /**
286 │    * Prefix the `operand` with the given `operator` (e.g. `-expr`).
287 │    *
288 ▶    * @param operator the text of the operator to apply (e.g. `+`, `-` or `!`).
289 │    * @param operand the expression that the operator applies to.
290 │    */
291 ▶   createUnaryExpression(operator: UnaryOperator, operand: TExpression): TExpression;
292 │ 
293 │   /**
294 │    * Create an expression that declares a new variable, possibly initialized to `initializer`.
295 │    *
296 │    * @param variableName the name of the variable.
297 │    * @param initializer if not `null` then this expression is assigned to the declared variable.
298 ▶    * @param variableType whether this variable should be declared as `var`, `let` or `const`.
299 │    */
300 ▶   createVariableDeclaration(
301 │     variableName: string,
302 │     initializer: TExpression | null,
303 ▶     variableType: VariableDeclarationType,
304 ▶     type: TType | null,
305 │   ): TStatement;
306 │ 
307 │   /**
308 │    * Create a regular expression literal (e.g. `/\d+/g`).
309 │    *
310 │    * @param body Body of the regex.
311 │    * @param flags Flags of the regex, if any.
312 │    */
313 ▶   createRegularExpressionLiteral(body: string, flags: string | null): TExpression;
```

📄 `angular/packages/compiler-cli/src/ngtsc/translator/src/api/ast_factory.ts` L315–345 （▶ の行: 318, 320, 326, 333, 339, 345）

```ts
315 │   /**
316 │    * Create a spread element, typically in an array or function call. E.g. `[...a]` or `fn(...b)`.
317 │    *
318 ▶    * @param target Expression of the spread element.
319 │    */
320 ▶   createSpreadElement(expression: TExpression): TExpression;
321 │ 
322 │   /**
323 │    * Create a type node for a built-in type.
324 │    * @param type Type that should be created.
325 │    */
326 ▶   createBuiltInType(type: BuiltInType): TType;
327 │ 
328 │   /**
329 │    * Create an expression type.
330 │    * @param expression Expression to be turned into a type node.
331 │    * @param typeParams Type parameters for the expression.
332 │    */
333 ▶   createExpressionType(expression: TExpression, typeParams: TType[] | null): TType;
334 │ 
335 │   /**
336 │    * Create an array type.
337 │    * @param elementType Type of the array elements.
338 │    */
339 ▶   createArrayType(elementType: TType): TType;
340 │ 
341 │   /**
342 │    * Create a map type.
343 │    * @param valueType Type of the map values.
344 │    */
345 ▶   createMapType(valueType: TType): TType;
```

📄 `angular/packages/compiler-cli/src/ngtsc/translator/src/api/ast_factory.ts` L347–364 （▶ の行: 351, 360–363）

```ts
347 │   /**
348 │    * Forward a transplanted type.
349 │    * @param type Type to be transplanted, if supported.
350 │    */
351 ▶   transplantType(type: TType): TType;
352 │ 
353 │   /**
354 │    * Attach a source map range to the given node.
355 │    *
356 │    * @param node the node to which the range should be attached.
357 │    * @param sourceMapRange the range to attach to the node, or null if there is no range to attach.
358 │    * @returns the `node` with the `sourceMapRange` attached.
359 │    */
360 ▶   setSourceMapRange<T extends TStatement | TExpression>(
361 ▶     node: T,
362 ▶     sourceMapRange: SourceMapRange | null,
363 ▶   ): T;
364 │ }
```

1. **281 行目・318 行目：コメントの書き写し違い**

   `createVoidExpression` の 281 行目の引数の説明は「the expression whose type we want」で、上の `createTypeOfExpression`（274 行目）の文のままです。`createSpreadElement` の 318 行目は `@param target` ですが、引数の名前は 320 行目の `expression` です。
2. **326〜351 行目：型を作るメソッド**

   [第 1 回](01-trx-translator-statements.md)の型の訪問から呼ばれます。351 行目の `transplantType` は「元のソースの型の節をそのまま移す」で、実装は「自分の木の節か」を確かめるだけです（TypeScript 版に Babel の節を渡すと例外。[第 4 回](04-trx-typescript-factory.md)のデモ）。
3. **360〜363 行目：範囲を付けた節を返す**

   範囲が null なら何もしません。CLI の `StringAstFactory` は文字列なので何も付けません（[oxc-linker-host](../oxc/03-oxc-linker-host.md)）。

## 3. 文字の集まりで決めた種類

📄 `angular/packages/compiler-cli/src/ngtsc/translator/src/api/ast_factory.ts` L366–389 （▶ の行: 369, 374, 377, 383–384, 386–388）

```ts
366 │ /**
367 │  * The type of a variable declaration.
368 │  */
369 ▶ export type VariableDeclarationType = 'const' | 'let' | 'var';
370 │ 
371 │ /**
372 │  * The unary operators supported by the `AstFactory`.
373 │  */
374 ▶ export type UnaryOperator = '+' | '-' | '!';
375 │ 
376 │ /** Supported built-in types. */
377 ▶ export type BuiltInType =
378 │   | 'any'
379 │   | 'boolean'
380 │   | 'number'
381 │   | 'string'
382 │   | 'function'
383 ▶   | 'never'
384 ▶   | 'unknown';
385 │ 
386 ▶ export interface Parameter<TType> {
387 ▶   name: string;
388 ▶   type: TType | null;
389 │ }
```

📄 `angular/packages/compiler-cli/src/ngtsc/translator/src/api/ast_factory.ts` L391–434 （▶ の行: 391, 402–407, 412, 434）

```ts
391 ▶ export type AssignmentOperator =
392 │   | '='
393 │   | '+='
394 │   | '-='
395 │   | '*='
396 │   | '/='
397 │   | '%='
398 │   | '**='
399 │   | '&&='
400 │   | '||='
401 │   | '??='
402 ▶   | '&='
403 ▶   | '|='
404 ▶   | '>>='
405 ▶   | '>>>='
406 ▶   | '<<='
407 ▶   | '^=';
408 │ 
409 │ /**
410 │  * The binary operators supported by the `AstFactory`.
411 │  */
412 ▶ export type BinaryOperator =
413 │   | '&&'
414 │   | '>'
415 │   | '>='
416 │   | '&'
417 │   | '|'
418 │   | '/'
419 │   | '=='
420 │   | '==='
421 │   | '<'
422 │   | '<='
423 │   | '-'
424 │   | '%'
425 │   | '*'
426 │   | '**'
427 │   | '!='
428 │   | '!=='
429 │   | '||'
430 │   | '+'
431 │   | '??'
432 │   | 'in'
433 │   | 'instanceof'
434 ▶   | AssignmentOperator;
```

374 行目の単項は `+ - !` の 3 つです（main では ead4f0f56d7 で `++`・`--` が足され、22.2.7 にはまだありません）。391〜407 行目の代入の演算子には `&=`・`|=`・`>>=`・`>>>=`・`<<=`・`^=` の 6 つがありますが、[第 2 回](02-trx-translator-expressions.md)の対応表（translator.ts:42〜74）はこの 6 つを作りません（@angular/compiler の `BinaryOperator` の enum に無い）。逆に、二項の 412〜434 行目には `<<`・`>>`・`^` がありません。約束は「出力 AST が作るもの」より少し広く、ビット演算は片側だけ揃っています。

## 4. 範囲・オブジェクト・テンプレートの部品の形

📄 `angular/packages/compiler-cli/src/ngtsc/translator/src/api/ast_factory.ts` L436–456 （▶ の行: 440–441, 443, 445, 452–455）

```ts
436 │ /**
437 │  * The original location of the start or end of a node created by the `AstFactory`.
438 │  */
439 │ export interface SourceMapLocation {
440 ▶   /** 0-based character position of the location in the original source file. */
441 ▶   offset: number;
442 │   /** 0-based line index of the location in the original source file. */
443 ▶   line: number;
444 │   /** 0-based column position of the location in the original source file. */
445 ▶   column: number;
446 │ }
447 │ 
448 │ /**
449 │  * The original range of a node created by the `AstFactory`.
450 │  */
451 │ export interface SourceMapRange {
452 ▶   url: string;
453 ▶   content: string;
454 ▶   start: SourceMapLocation;
455 ▶   end: SourceMapLocation;
456 │ }
```

📄 `angular/packages/compiler-cli/src/ngtsc/translator/src/api/ast_factory.ts` L458–483 （▶ の行: 463–465, 469, 476–477）

```ts
458 │ /**
459 │  * Information used by the `AstFactory` to create a property assignment
460 │  * on an object literal expression.
461 │  */
462 │ export interface ObjectLiteralAssignment<TExpression> {
463 ▶   kind: 'property';
464 ▶   propertyName: string;
465 ▶   value: TExpression;
466 │   /**
467 │    * Whether the `propertyName` should be enclosed in quotes.
468 │    */
469 ▶   quoted: boolean;
470 │ }
471 │ 
472 │ /**
473 │  * Information used by the `AstFactory` to create a spread on an object literal expression.
474 │  */
475 │ export interface ObjectLiteralSpread<TExpression> {
476 ▶   kind: 'spread';
477 ▶   expression: TExpression;
478 │ }
479 │ 
480 │ /** Possible properties in an object literal. */
481 │ export type ObjectLiteralProperty<TExpression> =
482 │   | ObjectLiteralAssignment<TExpression>
483 │   | ObjectLiteralSpread<TExpression>;
```

📄 `angular/packages/compiler-cli/src/ngtsc/translator/src/api/ast_factory.ts` L485–520 （▶ の行: 493, 497, 505, 507, 509, 517–519）

```ts
485 │ /**
486 │  * Information used by the `AstFactory` to create a template literal string (i.e. a back-ticked
487 │  * string with interpolations).
488 │  */
489 │ export interface TemplateLiteral<TExpression> {
490 │   /**
491 │    * A collection of the static string pieces of the interpolated template literal string.
492 │    */
493 ▶   elements: TemplateElement[];
494 │   /**
495 │    * A collection of the interpolated expressions that are interleaved between the elements.
496 │    */
497 ▶   expressions: TExpression[];
498 │ }
499 │ 
500 │ /**
501 │  * Information about a static string piece of an interpolated template literal string.
502 │  */
503 │ export interface TemplateElement {
504 │   /** The raw string as it was found in the original source code. */
505 ▶   raw: string;
506 │   /** The parsed string, with escape codes etc processed. */
507 ▶   cooked: string;
508 │   /** The original location of this piece of the template literal string. */
509 ▶   range: SourceMapRange | null;
510 │ }
511 │ 
512 │ /**
513 │  * Information used by the `AstFactory` to prepend a comment to a statement that was created by the
514 │  * `AstFactory`.
515 │  */
516 │ export interface LeadingComment {
517 ▶   toString(): string;
518 ▶   multiline: boolean;
519 ▶   trailingNewline: boolean;
520 │ }
```

範囲の行と列は 0 始まり（443・445 行目）で、Babel 版は `line + 1` して Babel の 1 始まりに直します（babel\_ast\_factory.ts の `setSourceMapRange`）。TypeScript 版は 441 行目の `offset` だけを使います（[第 4 回](04-trx-typescript-factory.md)）。452〜455 行目のとおり範囲は中身（`content`）ごと運ぶので、範囲の付いた節は元のテンプレートの全文への参照を持ちます。Babel 版は範囲の url が今のファイルと違うとき（外部のテンプレート）だけ `loc.filename` にその url を入れます。この形で Babel がソースマップを出さなくなる、という報告が開いたままの issue #42769 と #51647 です（Babel の側の振る舞いで、この章の行は関わりません）。516〜520 行目の `LeadingComment` は `toString()` と 2 つの真偽だけで、@angular/compiler の `LeadingComment`・`JSDocComment` がそのまま満たします。

## 5. ImportGenerator と ImportRequest

📄 `angular/packages/compiler-cli/src/ngtsc/translator/src/api/import_generator.ts` L9–33 （▶ の行: 17, 23, 29–32）

```ts
 9 │ /**
10 │  * A request to import a given symbol from the given module.
11 │  */
12 │ export interface ImportRequest<TFile> {
13 │   /**
14 │    * Name of the export to be imported.
15 │    * May be `null` if a namespace import is requested.
16 │    */
17 ▶   exportSymbolName: string | null;
18 │ 
19 │   /**
20 │    * Module specifier to be imported.
21 │    * May be a module name, or a file-relative path.
22 │    */
23 ▶   exportModuleSpecifier: string;
24 │ 
25 │   /**
26 │    * File for which the import is requested for. This may
27 │    * be used by import generators to re-use existing imports.
28 │    *
29 ▶    * Import managers may also allow this to be nullable if
30 ▶    * imports are never re-used. E.g. in the linker generator.
31 ▶    */
32 ▶   requestedFile: TFile;
33 │ 
```

📄 `angular/packages/compiler-cli/src/ngtsc/translator/src/api/import_generator.ts` L34–54 （▶ の行: 38–40, 43, 52–53）

```ts
34 │   /**
35 │    * Specifies an alias under which the symbol can be referenced within
36 │    * the file (e.g. `import { symbol as alias } from 'module'`).
37 │    *
38 ▶    * !!!Warning!!! passing in this alias is considered unsafe, because the import manager won't
39 ▶    * try to avoid conflicts with existing identifiers in the file if it is specified. As such,
40 ▶    * this option should only be used if the caller has verified that the alias won't conflict
41 │    * with anything in the file.
42 │    */
43 ▶   unsafeAliasOverride?: string;
44 │ }
45 │ 
46 │ /**
47 │  * Generate import information based on the context of the code being generated.
48 │  *
49 │  * Implementations of these methods return a specific identifier that corresponds to the imported
50 │  * module.
51 │  */
52 ▶ export interface ImportGenerator<TFile, TExpression> {
53 ▶   addImport(request: ImportRequest<TFile>): TExpression;
54 │ }
```

1. **53 行目：返すのは式だけ**

   約束は `addImport` の 1 つで、「この記号を指す式」を返します。import の文を作るかどうかは実装の中の話です。
2. **29〜32 行目：requestedFile**

   既存の import を使い回すための欄です。linker の実装 `LinkerImportGenerator`（linker/src/linker\_import\_generator.ts:20）は型引数の `TFile` を `null` にし、`@angular/core` 以外を頼まれたら `FatalLinkerError`（:40〜44）、名前が null ならコンストラクタで受け取った `ɵɵngDeclare…` の `ngImport` の式（:33）、名前つきならその式のプロパティ（:36）を返します。import の文は 1 つも足しません。部分コンパイルの出力が最初から `import * as i0 from "@angular/core"` を持っているからです（[cli-linker](../cli/06-cli-linker.md) の 1 節）。
3. **38〜43 行目：unsafeAliasOverride**

   名前のぶつかりを調べずにこの別名で import させる欄です。compiler-cli の src の中に渡す側はなく、core/schematics の `ChangeTracker`（utils/change\_tracker.ts）が使います。受ける側は import\_manager.ts:264〜273（[第 6 回](06-trx-import-manager.md)）です。

## 6. デモ：同じ出力 AST を 2 つの factory で直す

> **🧪 記録：@angular/compiler-cli 22.2.7 の TypeScriptAstFactory と BabelAstFactory**
>
> 2 つの factory と `LinkerImportGenerator` は公開の入口に出ていません。記録のスクリプト rec-ch3.mjs は、`ExpressionTranslatorVisitor` の `visit…` を包んで、最初の訪問のときに `this.factory` を「呼び出しを書き留める Proxy」に差し替えるようにしてから、本物の ngtsc の部分コンパイルと Babel のリンカーを 1 回ずつ走らせ、そのとき使われた factory と import の係のクラスを取り出しました。そのクラスで、同じ出力 AST を TypeScript 版（ngtsc と同じ設定の `ImportManager`）と Babel 版（`LinkerImportGenerator`、ngImport は `i0`）で直しています。Babel 版はファイル名を app.js と app.ts の 2 通りにしました。
>
> ▶ [このデモはサイトで動かせます](https://angular-deep-dive-cyan.vercel.app/chapter/trx-ast-factory)

- どの場面も、2 つの factory の呼び出しの回数と順が同じです。違うのは返ってくる節の種類（`PropertyAccessExpression` と `MemberExpression`、`Block` と `BlockStatement`）だけです。
- 「型のついた関数と if」では、Babel 版は app.js のとき型を落とし、app.ts のとき `(rf: number, ctx: any): boolean` を残します（`typesEnabled`）。TypeScript 版はいつも型を作り、.js を書くときに TypeScript が消します。
- 「リテラル」では、TypeScript 版が `-0` を `0` と書き、`Infinity` を数の節のまま `Infinity` と書きます。Babel 版は `-0`・`1 / 0` です（[第 4 回](04-trx-typescript-factory.md)の ts\_util.ts）。

📄 `記録のスクリプト rec-ch3.mjs`

```js
// 第 3 回（trx-ast-factory）の記録。`node rec-ch3.mjs <出力の .data.ts>`
// 同じ出力 AST を、ExpressionTranslatorVisitor に TypeScriptAstFactory（ngtsc）と BabelAstFactory（linker）を
// 渡して 2 回直し、印字と「factory のどのメソッドが何の順で呼ばれたか」を並べる。
// 2 つの factory と linker の ImportGenerator は公開されていないので、本物の ngtsc の部分コンパイルと
// Babel の linker を 1 回走らせ、その途中の ExpressionTranslatorVisitor から取り出す。
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { o, ts, V, PKG, VERSION, emptyFile, printNode, importsOf, ImportManager, presetImportManagerForceNamespaceImports, emitProject, writeDataTs, kindName, span } from './lib.mjs';

const req = createRequire(path.join(PKG, 'package.json'));
const load = (id) => import(pathToFileURL(req.resolve(id)).href);
const babel = await load('@babel/core');
const generate = (await load('@babel/generator')).default.default ?? (await load('@babel/generator')).default;
const linkerPlugin = (await load('@angular/compiler-cli/linker/babel')).default;

// 1) visitor の visit* を包み、factory を「呼び出しを記録する Proxy」に差し替える
const LOG = { on: false, lines: [] };
const captured = {};
const show = (v) => {
  if (v === null) return 'null';
  if (v === undefined) return 'undefined';
  if (typeof v === 'string') return JSON.stringify(v);
  if (typeof v !== 'object') return String(v);
  if (Array.isArray(v)) return `[${v.map(show).join(', ')}]`;
  if (typeof v.kind === 'number' && typeof v.flags === 'number') return kindName(v.kind) + (ts.isIdentifier(v) ? `(${v.text})` : '');
  if (typeof v.type === 'string') return v.type + (v.type === 'Identifier' ? `(${v.name})` : '');
  if ('name' in v && 'type' in v) return `{name: ${JSON.stringify(v.name)}, type: ${show(v.type)}}`;
  if ('kind' in v && (v.kind === 'property' || v.kind === 'spread')) return `{${v.kind}${v.propertyName ? ' ' + v.propertyName : ''}}`;
  if ('elements' in v && 'expressions' in v) return `{elements: ${v.elements.length}, expressions: ${v.expressions.length}}`;
  if ('url' in v && 'start' in v) return `{url: ${JSON.stringify(path.basename(v.url))}, ${v.start.offset}〜${v.end.offset}}`;
  if ('multiline' in v) return `comment(${JSON.stringify(v.toString())})`;
  return '{…}';
};
const wrap = (factory) =>
  new Proxy(factory, {
    get(target, prop, recv) {
      const value = Reflect.get(target, prop, recv);
      if (typeof value !== 'function' || typeof prop !== 'string') return value;
      return function (...args) {
        const r = value.apply(target, args);
        if (LOG.on) LOG.lines.push(`${prop}(${args.map(show).join(', ')}) → ${show(r)}`);
        return r;
      };
    },
  });
const proto = V.ExpressionTranslatorVisitor.prototype;
for (const name of Object.getOwnPropertyNames(proto)) {
  if (!name.startsWith('visit')) continue;
  const orig = proto[name];
  proto[name] = function (...args) {
    if (!this.__wrapped) {
      captured[this.factory.constructor.name] = { factory: this.factory, imports: this.imports };
      this.factory = wrap(this.factory);
      this.__wrapped = true;
    }
    return orig.apply(this, args);
  };
}

// 2) 本物の部分コンパイルと linker を 1 回走らせて、factory と ImportGenerator を取り出す
const partial = emitProject({ 'p.ts': `import {Pipe} from '@angular/core';\n@Pipe({name: 'p'})\nexport class P { transform(v: unknown) { return v; } }\n` }, { compilationMode: 'partial' });
babel.transformSync(partial.out['p.js'], { filename: 'p.js', plugins: [linkerPlugin], babelrc: false, configFile: false });
const BabelAstFactory = captured.BabelAstFactory.factory.constructor;
const LinkerImportGenerator = captured.BabelAstFactory.imports.constructor;
const TypeScriptAstFactory = captured.TypeScriptAstFactory.factory.constructor;
const Context = (await import(pathToFileURL(path.join(path.dirname(req.resolve('@angular/compiler-cli')), fs.readdirSync(path.dirname(req.resolve('@angular/compiler-cli'))).find((f) => f.endsWith('.js') && /^var Context = class/m.test(fs.readFileSync(path.join(path.dirname(req.resolve('@angular/compiler-cli')), f), 'utf8'))))).href)).Context;

function viaTs(stmts, options) {
  const sf = emptyFile('demo.ts');
  const im = new ImportManager({ ...presetImportManagerForceNamespaceImports });
  const visitor = new V.ExpressionTranslatorVisitor(new TypeScriptAstFactory(false), im, sf, options);
  LOG.lines = []; LOG.on = true;
  const nodes = stmts.map((s) => s.visitStatement(visitor, new Context(true)));
  LOG.on = false;
  return { code: nodes.map((n) => printNode(n, sf)).join('\n'), imports: importsOf(im, sf), log: [...LOG.lines] };
}
function viaBabel(stmts, options, file) {
  const factory = new BabelAstFactory(file);
  const imports = new LinkerImportGenerator(factory, babel.types.identifier('i0'));
  const visitor = new V.ExpressionTranslatorVisitor(factory, imports, null, options);
  LOG.lines = []; LOG.on = true;
  let nodes;
  try {
    nodes = stmts.map((s) => s.visitStatement(visitor, new Context(true)));
  } catch (e) {
    LOG.on = false;
    return { code: '', error: `${e.constructor.name}: ${e.message.split('\n')[0]}`, log: [...LOG.lines] };
  }
  LOG.on = false;
  return { code: nodes.map((n) => generate(n).code).join('\n'), log: [...LOG.lines] };
}

const SCENES = [
  { key: 'def', group: '式と文', label: '定義の呼び出し（ɵɵdefineComponent）',
    code: `const def = o.importExpr(new o.ExternalReference('@angular/core', 'ɵɵdefineComponent'));
return [new o.DeclareVarStmt('ɵcmp', def.callFn([o.literalMap([
  {key: 'type', value: o.variable('App'), quoted: false},
  {key: 'selectors', value: o.literalArr([o.literalArr([o.literal('app-root')])]), quoted: false},
])], null, true), null, o.StmtModifier.Final)];` },
  { key: 'tplfn', group: '式と文', label: '型のついた関数とif',
    code: `const rf = o.variable('rf');
return [new o.DeclareFunctionStmt('App_Template', [new o.FnParam('rf', o.NUMBER_TYPE), new o.FnParam('ctx', o.DYNAMIC_TYPE)], [
  new o.IfStmt(rf.bitwiseAnd(o.literal(1)), [
    o.importExpr(new o.ExternalReference('@angular/core', 'ɵɵtext')).callFn([o.literal(0)]).toStmt(),
  ]),
], o.BOOL_TYPE)];` },
  { key: 'assign', group: '式と文', label: '代入と論理演算',
    code: `const x = o.variable('x');
return [
  new o.BinaryOperatorExpr(o.BinaryOperator.AdditionAssignment, x, o.literal(1)).toStmt(),
  o.variable('a').and(o.variable('b')).or(o.variable('c')).toStmt(),
];` },
  { key: 'lits', group: 'リテラルとテンプレート', label: 'リテラル（-1・-0・NaN・Infinity・undefined）',
    code: `return [new o.DeclareVarStmt('v', o.literalArr(
  [-1, -0, NaN, Infinity, undefined, null, 'it\\'s'].map((v) => o.literal(v)),
), null, o.StmtModifier.Final)];` },
  { key: 'chain', group: '式と文', label: '安全なアクセス a?.b.c()',
    code: `const ab = new o.ReadPropExpr(o.variable('a'), 'b', null, null, undefined, true);
return [ab.prop('c').callFn([], null, true).toStmt()];` },
  { key: 'tagged', group: 'リテラルとテンプレート', label: '$localize のタグ付きテンプレート',
    code: `const tpl = 'Hi {{ n }}';
const s = span(tpl, 0, tpl.length);
return [new o.LocalizedString({description: '', meaning: '', legacyIds: []},
  [new o.LiteralPiece('Hi ', s), new o.LiteralPiece('', s)], [new o.PlaceholderPiece('INTERPOLATION', s)],
  [o.variable('n')]).toStmt()];` },
  { key: 'comments', group: 'リテラルとテンプレート', label: 'コメント（1 行・複数行）',
    code: `return [new o.DeclareVarStmt('a', o.literal(1), null, o.StmtModifier.Final, null, [
  o.leadingComment('first', false, true),
  o.leadingComment('second', true, true),
])];` },
  { key: 'arrow-obj', group: 'リテラルとテンプレート', label: 'オブジェクトを返すアロー関数',
    code: `return [new o.DeclareVarStmt('f', o.arrowFn([new o.FnParam('x', o.STRING_TYPE)],
  o.literalMap([{key: 'x', value: o.variable('x'), quoted: true}])), null, o.StmtModifier.Final)];` },
];

const scenes = SCENES.map((s) => {
  const build = () => new Function('o', 'span', s.code)(o, span);
  return {
    key: s.key, group: s.group, label: s.label, code: s.code,
    ts: viaTs(build(), {}),
    babelJs: viaBabel(build(), {}, '/work/app.js'),
    babelTs: viaBabel(build(), {}, '/work/app.ts'),
  };
});
writeDataTs(process.argv[2], `第 3 回の記録（手元の記録のスクリプト rec-ch3.mjs と共通部分 lib.mjs を @angular/compiler-cli ${VERSION} と @babel/core で走らせた出力）`, {
  SCENES: scenes.map((s) => ({
    group: s.group, key: s.key, label: s.label,
    blocks: [
      { title: '出力 AST を組むコード（両方に同じものを渡す）', text: s.code },
      { title: 'TypeScriptAstFactory（ngtsc）→ ts の printer', text: s.ts.code + (s.ts.imports.length ? '\n\n// ImportManager の finalize\n// ' + s.ts.imports.join('\n// ') : '') },
      { title: 'BabelAstFactory（linker、ファイル app.js）→ @babel/generator', text: s.babelJs.error ?? s.babelJs.code },
      { title: 'BabelAstFactory（linker、ファイル app.ts）→ @babel/generator', text: s.babelTs.error ?? s.babelTs.code },
      { title: `factory の呼び出しの記録（TypeScript 版 ${s.ts.log.length} 回）`, text: s.ts.log.join('\n') },
      { title: `factory の呼び出しの記録（Babel 版 ${s.babelJs.log.length} 回）`, text: s.babelJs.log.join('\n') },
    ],
  })),
  CAPTURED: Object.keys(captured),
  RECORD_SCRIPT: fs.readFileSync(new URL(import.meta.url), 'utf8'),
});
for (const s of scenes) {
  console.log('=====', s.key);
  console.log('[ts]\n' + s.ts.code + '\n' + s.ts.imports.join('\n'));
  console.log('[babel js]\n' + s.babelJs.code + (s.babelJs.error ?? ''));
  console.log('[babel ts]\n' + s.babelTs.code + (s.babelTs.error ?? ''));
  console.log('ts log', s.ts.log.length, 'babel log', s.babelJs.log.length);
}
console.log(scenes[1].ts.log.join('\n')); console.log(scenes[1].babelJs.log.join('\n'));

```

## テストと直し方

- 約束そのものに spec はありません。実装ごとに `translator/test/typescript_ast_factory_spec.ts` の `describe('TypeScriptAstFactory')`（:13）と、linker の `linker/babel/test/ast/babel_ast_factory_spec.ts` があり、同じ名前の describe が並びます。
- `createThrowStatement` は呼ばれないのに、typescript\_ast\_factory\_spec.ts の `describe('createThrowStatement()')`（:433）が確かめ続けています。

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

1. **使われないメソッドを外すなら**

   ast\_factory.ts の 264〜269 行目と、3 つの実装と 2 つの spec の describe を同時に消します。angular-cli の `StringAstFactory` は別のリポジトリなので、先に約束から外すとその型が合わなくなる順番に注意が要ります（約束に無いメソッドを持っていても型は通るので、約束から先に消すのが安全な順です）。
2. **コメントを直すなら**

   281 行目と 318 行目の 2 行です。振る舞いは変わらないので spec は要りません。

## 聞かれそうな質問

**Q. ngtsc と linker は、同じ訳し方を別々に書いているのですか。**

いいえ。訳す手順（`ExpressionTranslatorVisitor`）は 1 つで、節を作る係だけを `AstFactory` として差し替えます（ast\_factory.ts:16）。デモでは呼び出しの順が 2 つの factory で同じでした。

**Q. linker が import の文を足さないのはなぜですか。**

`LinkerImportGenerator` は `@angular/core` だけを、部分コンパイルの出力にある `ngImport` の式のプロパティとして返すからです（linker\_import\_generator.ts:29〜37）。

**Q. ES5 で動かない構文を factory が作ってしまうことはありませんか。**

factory は考えません（ast\_factory.ts:12〜14）。`let`・`const` とタグ付きテンプレートを避けるのは訪問者の設定（`downlevel…`）の仕事です。

**Q. createThrowStatement はいつ使われますか。**

今は使われません。出力 AST の `ThrowStmt` が f352c2bed9e で消えたあとも、約束（ast\_factory.ts:269）と実装に残っています。

**Q. ソースマップの範囲の行は 0 始まりですか、1 始まりですか。**

0 始まりです（ast\_factory.ts:443・445）。Babel 版が 1 を足して Babel の形にします。

## 読み終えて

- AstFactory は「節の作り方」だけを決め、言語の版や import には触れない。
- 同じ訪問者に TypeScript・Babel・文字列の 3 つの factory が差さる。
- 約束には、もう呼ばれない createThrowStatement と、出力 AST が作らない代入の演算子が残っている。
- ImportGenerator の約束は addImport の 1 つで、linker の実装は import の文を作らない。

---

← 前: [出力 AST を TypeScript に直す（2）：外部参照・演算子・関数・リテラル](02-trx-translator-expressions.md)  
次: [TypeScriptAstFactory：約束を ts.factory で満たす](04-trx-typescript-factory.md) →
