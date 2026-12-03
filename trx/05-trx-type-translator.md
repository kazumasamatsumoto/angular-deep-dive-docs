[目次](../README.md) › [コードを書き出す側の読み残し：translator・import の管理・JIT 向けの変換を行で埋める](README.md) › 第 5 回 / 全 12 回

# 型の翻訳：TypeTranslatorVisitor と TypeEmitter

> translator/src/type\_translator.ts と type\_emitter.ts：.d.ts に書く型（ɵɵComponentDeclaration など）を出力 AST の型から TypeScript の型ノードに直す道、組み込みの型・式を型として訳す道・訳さない節、型の中の名前を import に付け替える方法、TypeEmitter が型の参照とリテラルだけを作り直して写す仕組みと canEmitType。@Input の transform の引数が import('…') の型や typeof のとき、analyze を素通りして emit の例外や壊れた .d.ts になること。

angular/angular · 読了 約 12 分 · 発展 · [サイトで読む（デモが動きます）](https://angular-deep-dive-cyan.vercel.app/chapter/trx-type-translator)

---

この章で分かること：`.d.ts` に書く型（`ɵɵComponentDeclaration<…>` など）を作る `TypeTranslatorVisitor` の、まだ読んでいない分岐と、利用者が書いた型の節を別のファイルへ写す `TypeEmitter` です。組み込みの型・リテラルの型・訳さない節・型の中の名前の付け替え、写せる型かを調べる `canEmitType`、写すときに型の参照とリテラルだけを作り直す仕組みを読み、**写せない型が来たとき**に何が起きるかを記録で確かめます。

読む対象は translator/src/type\_translator.ts と type\_emitter.ts です。`translateType`・式の型・外部の記号・配列とオブジェクトのリテラル・`WrappedNodeExpr`・`typeof`・ 移植された型（`TransplantedType`）と `translateTypeReference` は [ngtsc-dts-transform](../ngtsc/13-ngtsc-dts-transform.md) の 8 節で読みました。

1. [1. 出力 AST を直す（1）文](01-trx-translator-statements.md)
2. [2. 出力 AST を直す（2）式](02-trx-translator-expressions.md)
3. [3. AstFactory の約束](03-trx-ast-factory.md)
4. [4. TypeScriptAstFactory](04-trx-typescript-factory.md)
5. **5. 型の翻訳**（この章）
6. [6. ImportManager](06-trx-import-manager.md)
7. [7. import の使い回しと変換](07-trx-import-reuse.md)
8. [8. Ivy の変換の読み残し](08-trx-ivy-transform-rest.md)
9. [9. signal の debugName](09-trx-signal-debug-name.md)
10. [10. JIT 向けのデコレーターの書き下し](10-trx-jit-downlevel.md)
11. [11. signal の input などの JIT 変換](11-trx-jit-initializer.md)
12. [12. spec と issue](12-trx-tests-issues.md)

## 1. 式の訪問者と別に、型の訪問者がある理由

[第 1 回](01-trx-translator-statements.md)の `ExpressionTranslatorVisitor` も型を訳せますが、それは JS の文に付ける注釈のためで、factory を通します。`.d.ts` の型は別の訪問者 `TypeTranslatorVisitor` が `ts.factory` を直に呼んで作ります。**式の節も「型として」訳す**のが大きな違いで、リテラル `"app-card"` は文字列の型、配列はタプルの型、オブジェクトは型のリテラルになります。

📄 `angular/packages/compiler-cli/src/ngtsc/translator/src/type_translator.ts` L39–63 （▶ の行: 39, 49, 51, 53–54, 58–61）

```ts
39 ▶ class TypeTranslatorVisitor implements o.ExpressionVisitor, o.TypeVisitor {
40 │   constructor(
41 │     private imports: ImportManager,
42 │     private contextFile: ts.SourceFile,
43 │     private reflector: ReflectionHost,
44 │     private refEmitter: ReferenceEmitter,
45 │   ) {}
46 │ 
47 │   visitBuiltinType(type: o.BuiltinType, context: Context): ts.KeywordTypeNode {
48 │     switch (type.name) {
49 ▶       case o.BuiltinTypeName.Bool:
50 │         return ts.factory.createKeywordTypeNode(ts.SyntaxKind.BooleanKeyword);
51 ▶       case o.BuiltinTypeName.Dynamic:
52 │         return ts.factory.createKeywordTypeNode(ts.SyntaxKind.AnyKeyword);
53 ▶       case o.BuiltinTypeName.Int:
54 ▶       case o.BuiltinTypeName.Number:
55 │         return ts.factory.createKeywordTypeNode(ts.SyntaxKind.NumberKeyword);
56 │       case o.BuiltinTypeName.String:
57 │         return ts.factory.createKeywordTypeNode(ts.SyntaxKind.StringKeyword);
58 ▶       case o.BuiltinTypeName.None:
59 ▶         return ts.factory.createKeywordTypeNode(ts.SyntaxKind.NeverKeyword);
60 ▶       default:
61 ▶         throw new Error(`Unsupported builtin type: ${o.BuiltinTypeName[type.name]}`);
62 │     }
63 │   }
```

組み込みの型は 5 つだけです。式の訪問者が扱う `Function`（`Function` の参照）と `Inferred`（注釈なし）は、ここでは 60〜61 行目の例外です。

📄 `angular/packages/compiler-cli/src/ngtsc/translator/src/type_translator.ts` L85–103 （▶ の行: 86, 90, 93, 97–102）

```ts
 85 │   visitArrayType(type: o.ArrayType, context: Context): ts.ArrayTypeNode {
 86 ▶     return ts.factory.createArrayTypeNode(this.translateType(type.of, context));
 87 │   }
 88 │ 
 89 │   visitMapType(type: o.MapType, context: Context): ts.TypeLiteralNode {
 90 ▶     const parameter = ts.factory.createParameterDeclaration(
 91 │       undefined,
 92 │       undefined,
 93 ▶       'key',
 94 │       undefined,
 95 │       ts.factory.createKeywordTypeNode(ts.SyntaxKind.StringKeyword),
 96 │     );
 97 ▶     const typeArgs =
 98 ▶       type.valueType !== null
 99 ▶         ? this.translateType(type.valueType, context)
100 ▶         : ts.factory.createKeywordTypeNode(ts.SyntaxKind.UnknownKeyword);
101 ▶     const indexSignature = ts.factory.createIndexSignature(undefined, [parameter], typeArgs);
102 ▶     return ts.factory.createTypeLiteralNode([indexSignature]);
103 │   }
```

## 2. 式を型として訳す

📄 `angular/packages/compiler-cli/src/ngtsc/translator/src/type_translator.ts` L119–145 （▶ の行: 119–120, 123, 126–127）

```ts
119 ▶   visitReadVarExpr(ast: o.ReadVarExpr, context: Context): ts.TypeQueryNode {
120 ▶     if (ast.name === null) {
121 │       throw new Error(`ReadVarExpr with no variable name in type`);
122 │     }
123 ▶     return ts.factory.createTypeQueryNode(ts.factory.createIdentifier(ast.name));
124 │   }
125 │ 
126 ▶   visitInvokeFunctionExpr(ast: o.InvokeFunctionExpr, context: Context): never {
127 ▶     throw new Error('Method not implemented.');
128 │   }
129 │ 
130 │   visitTaggedTemplateLiteralExpr(ast: o.TaggedTemplateLiteralExpr, context: Context): never {
131 │     throw new Error('Method not implemented.');
132 │   }
133 │ 
134 │   visitTemplateLiteralExpr(ast: o.TemplateLiteralExpr, context: any) {
135 │     throw new Error('Method not implemented.');
136 │   }
137 │ 
138 │   visitTemplateLiteralElementExpr(ast: o.TemplateLiteralElementExpr, context: any) {
139 │     throw new Error('Method not implemented.');
140 │   }
141 │ 
142 │   visitInstantiateExpr(ast: o.InstantiateExpr, context: Context): never {
143 │     throw new Error('Method not implemented.');
144 │   }
145 │ 
```

📄 `angular/packages/compiler-cli/src/ngtsc/translator/src/type_translator.ts` L146–164 （▶ の行: 147–151, 155–158, 162–163）

```ts
146 │   visitLiteralExpr(ast: o.LiteralExpr, context: Context): ts.TypeNode {
147 ▶     if (ast.value === null) {
148 ▶       return ts.factory.createLiteralTypeNode(ts.factory.createNull());
149 ▶     } else if (ast.value === undefined) {
150 ▶       return ts.factory.createKeywordTypeNode(ts.SyntaxKind.UndefinedKeyword);
151 ▶     } else if (typeof ast.value === 'boolean') {
152 │       return ts.factory.createLiteralTypeNode(
153 │         ast.value ? ts.factory.createTrue() : ts.factory.createFalse(),
154 │       );
155 ▶     } else if (typeof ast.value === 'number') {
156 ▶       return ts.factory.createLiteralTypeNode(tsNumericExpression(ast.value));
157 ▶     } else {
158 ▶       return ts.factory.createLiteralTypeNode(ts.factory.createStringLiteral(ast.value));
159 │     }
160 │   }
161 │ 
162 ▶   visitLocalizedString(ast: o.LocalizedString, context: Context): never {
163 ▶     throw new Error('Method not implemented.');
164 │   }
```

1. **119〜124 行目：名前は typeof**

   型の位置で変数を指すには `typeof x`（`TypeQueryNode`）が要ります。
2. **147〜158 行目：リテラルの型**

   `null` だけは `null` のリテラルの型、`undefined` は `undefined` のキーワードです。数は `tsNumericExpression`（[第 4 回](04-trx-typescript-factory.md)）を通るので、負の数も型として正しく書けます。デモの「コンポーネント」の `"app-card"`・`["card"]`・`true`・`never` はここと type\_translator.ts:224〜245（タプルと型のリテラル）で作られた型です。

📄 `angular/packages/compiler-cli/src/ngtsc/translator/src/type_translator.ts` L184–223 （▶ の行: 185, 189, 197, 201, 209, 213, 217, 221）

```ts
184 │   visitConditionalExpr(ast: o.ConditionalExpr, context: Context) {
185 ▶     throw new Error('Method not implemented.');
186 │   }
187 │ 
188 │   visitDynamicImportExpr(ast: o.DynamicImportExpr, context: any) {
189 ▶     throw new Error('Method not implemented.');
190 │   }
191 │ 
192 │   visitRegularExpressionLiteral(ast: o.RegularExpressionLiteralExpr, context: any) {
193 │     throw new Error('Method not implemented.');
194 │   }
195 │ 
196 │   visitNotExpr(ast: o.NotExpr, context: Context) {
197 ▶     throw new Error('Method not implemented.');
198 │   }
199 │ 
200 │   visitFunctionExpr(ast: o.FunctionExpr, context: Context) {
201 ▶     throw new Error('Method not implemented.');
202 │   }
203 │ 
204 │   visitArrowFunctionExpr(ast: o.ArrowFunctionExpr, context: any) {
205 │     throw new Error('Method not implemented.');
206 │   }
207 │ 
208 │   visitUnaryOperatorExpr(ast: o.UnaryOperatorExpr, context: Context) {
209 ▶     throw new Error('Method not implemented.');
210 │   }
211 │ 
212 │   visitBinaryOperatorExpr(ast: o.BinaryOperatorExpr, context: Context) {
213 ▶     throw new Error('Method not implemented.');
214 │   }
215 │ 
216 │   visitReadPropExpr(ast: o.ReadPropExpr, context: Context) {
217 ▶     throw new Error('Method not implemented.');
218 │   }
219 │ 
220 │   visitReadKeyExpr(ast: o.ReadKeyExpr, context: Context) {
221 ▶     throw new Error('Method not implemented.');
222 │   }
223 │ 
```

📄 `angular/packages/compiler-cli/src/ngtsc/translator/src/type_translator.ts` L345–376 （▶ の行: 346, 350, 354–355, 359–361, 369–371）

```ts
345 │   visitVoidExpr(ast: o.VoidExpr, context: Context) {
346 ▶     throw new Error('Method not implemented.');
347 │   }
348 │ 
349 │   visitParenthesizedExpr(ast: o.ParenthesizedExpr, context: any) {
350 ▶     throw new Error('Method not implemented.');
351 │   }
352 │ 
353 │   visitSpreadElementExpr(ast: o.outputAst.SpreadElementExpr, context: any) {
354 ▶     const typeNode = this.translateExpression(ast.expression, context);
355 ▶     return ts.factory.createRestTypeNode(typeNode);
356 │   }
357 │ 
358 │   private translateType(type: o.Type, context: Context): ts.TypeNode {
359 ▶     const typeNode = type.visitType(this, context);
360 ▶     if (!ts.isTypeNode(typeNode)) {
361 ▶       throw new Error(
362 │         `A Type must translate to a TypeNode, but was ${ts.SyntaxKind[typeNode.kind]}`,
363 │       );
364 │     }
365 │     return typeNode;
366 │   }
367 │ 
368 │   private translateExpression(expr: o.Expression, context: Context): ts.TypeNode {
369 ▶     const typeNode = expr.visitExpression(this, context);
370 ▶     if (!ts.isTypeNode(typeNode)) {
371 ▶       throw new Error(
372 │         `An Expression must translate to a TypeNode, but was ${ts.SyntaxKind[typeNode.kind]}`,
373 │       );
374 │     }
375 │     return typeNode;
376 │   }
```

条件式・関数・演算子・プロパティの読み出しなど、型にできない節は `Method not implemented.` を投げます。宣言の型を作る側が使わない節なので、ここに来れば @angular/compiler 側の作りの誤りです。353〜356 行目のスプレッドだけは、タプルの中の残りの型（`...T`）として訳します。358〜376 行目の 2 つの小道具は、訳した結果が型の節でなければ投げる「検問」で、外部の記号を訳した結果（`i0.X` の修飾名）が型の節でないまま混ざるのを防ぎます。

## 3. 型の中の名前を import に付け替える

📄 `angular/packages/compiler-cli/src/ngtsc/translator/src/type_translator.ts` L315–334 （▶ の行: 316, 318–320, 323, 325–327, 329, 333）

```ts
315 │   private routeEntityNamesInTypeNodeThroughImportManager(typeNode: ts.TypeNode): ts.TypeNode {
316 ▶     const transformer: ts.TransformerFactory<ts.TypeNode> = (context) => {
317 │       const visit = (node: ts.Node): ts.Node => {
318 ▶         if (ts.isTypeReferenceNode(node)) {
319 ▶           const typeName = this.routeEntityNameThroughImportManager(node.typeName);
320 ▶           const typeArguments = node.typeArguments
321 │             ? ts.visitNodes(node.typeArguments, visit, ts.isTypeNode)
322 │             : undefined;
323 ▶           return ts.factory.updateTypeReferenceNode(node, typeName, typeArguments);
324 │         }
325 ▶         if (ts.isTypeQueryNode(node)) {
326 ▶           const exprName = this.routeEntityNameThroughImportManager(node.exprName);
327 ▶           return ts.factory.updateTypeQueryNode(node, exprName, node.typeArguments);
328 │         }
329 ▶         return ts.visitEachChild(node, visit, context);
330 │       };
331 │       return (root) => ts.visitNode(root, visit, ts.isTypeNode) as ts.TypeNode;
332 │     };
333 ▶     return ts.transform(typeNode, [transformer]).transformed[0];
334 │   }
```

📄 `angular/packages/compiler-cli/src/ngtsc/translator/src/type_translator.ts` L422–446 （▶ の行: 427–429, 431–432, 437–439, 441, 443）

```ts
422 │ /**
423 │  * Returns a new `ts.EntityName` with `name`'s leftmost identifier replaced by `newLeftmost`. For a
424 │  * single-identifier name this is just `newLeftmost`; for a qualified chain it preserves the `right`
425 │  * identifiers and re-builds the qualified name.
426 │  */
427 ▶ function replaceLeftmostEntityName(name: ts.EntityName, newLeftmost: ts.EntityName): ts.EntityName {
428 ▶   if (ts.isIdentifier(name)) {
429 ▶     return newLeftmost;
430 │   }
431 ▶   return ts.factory.createQualifiedName(
432 ▶     replaceLeftmostEntityName(name.left, newLeftmost),
433 │     name.right,
434 │   );
435 │ }
436 │ 
437 ▶ function expressionToEntityName(expr: ts.Expression): ts.EntityName | null {
438 ▶   if (ts.isIdentifier(expr)) {
439 ▶     return ts.factory.createIdentifier(expr.text);
440 │   }
441 ▶   if (ts.isPropertyAccessExpression(expr) && ts.isIdentifier(expr.name)) {
442 │     const left = expressionToEntityName(expr.expression);
443 ▶     return left === null ? null : ts.factory.createQualifiedName(left, expr.name);
444 │   }
445 │   return null;
446 │ }
```

1. **318〜328 行目：型の参照と typeof の両方**

   `WrappedNodeExpr` に包まれた型の節（isolatedDeclarations の NgModule が作る `ReturnType<typeof Foo.forRoot>` など）の中を歩き、型の参照の名前（319 行目）と `typeof` の名前（326 行目）の両方を、`routeEntityNameThroughImportManager`（type\_translator.ts:289〜313、[ngtsc-dts-transform](../ngtsc/13-ngtsc-dts-transform.md)で引用）に通します。
2. **427〜435 行目：いちばん左だけを替える**

   `Foo.Bar.Baz` の `Foo` を `i1.Foo` に替え、右側はそのまま組み直します。
3. **437〜446 行目：プロパティアクセスから名前へ**

   `WrappedNodeExpr` がプロパティアクセス（`ns.Foo`）のときの道（type\_translator.ts:255〜261）で使います。439 行目は**新しい識別子を作る**ので、その識別子には親がありません。`routeEntityNameThroughImportManager` は type\_translator.ts:299 で「親の無い識別子は触らない」ので、この道では左の名前が import に付け替えられないことになります。この道を通る入力は、記録では作れていません。

## 4. TypeEmitter：写せる型か

📄 `angular/packages/compiler-cli/src/ngtsc/translator/src/type_emitter.ts` L10–49 （▶ の行: 15, 21, 24, 34, 38, 41）

```ts
10 │ /**
11 │  * A type reference resolver function is responsible for translating a type reference from the
12 │  * origin source file into a type reference that is valid in the desired source file. If the type
13 │  * cannot be translated to the desired source file, then null can be returned.
14 │  */
15 ▶ export type TypeReferenceTranslator = (type: ts.TypeReferenceNode) => ts.TypeReferenceNode | null;
16 │ 
17 │ /**
18 │  * A marker to indicate that a type reference is ineligible for emitting. This needs to be truthy
19 │  * as it's returned from `ts.forEachChild`, which only returns truthy values.
20 │  */
21 ▶ type INELIGIBLE = {
22 │   __brand: 'ineligible';
23 │ };
24 ▶ const INELIGIBLE: INELIGIBLE = {} as INELIGIBLE;
25 │ 
26 │ /**
27 │  * Determines whether the provided type can be emitted, which means that it can be safely emitted
28 │  * into a different location.
29 │  *
30 │  * If this function returns true, a `TypeEmitter` should be able to succeed. Vice versa, if this
31 │  * function returns false, then using the `TypeEmitter` should not be attempted as it is known to
32 │  * fail.
33 │  */
34 ▶ export function canEmitType(
35 │   type: ts.TypeNode,
36 │   canEmit: (type: ts.TypeReferenceNode) => boolean,
37 │ ): boolean {
38 ▶   return canEmitTypeWorker(type);
39 │ 
40 │   function canEmitTypeWorker(type: ts.TypeNode): boolean {
41 ▶     return visitNode(type) !== INELIGIBLE;
42 │   }
43 │ 
44 │   // To determine whether a type can be emitted, we have to recursively look through all type nodes.
45 │   // If an unsupported type node is found at any position within the type, then the `INELIGIBLE`
46 │   // constant is returned to stop the recursive walk as the type as a whole cannot be emitted in
47 │   // that case. Otherwise, the result of visiting all child nodes determines the result. If no
48 │   // ineligible type reference node is found then the walk returns `undefined`, indicating that
49 │   // no type node was visited that could not be emitted.
```

📄 `angular/packages/compiler-cli/src/ngtsc/translator/src/type_emitter.ts` L50–76 （▶ の行: 53–54, 60–61, 63, 68, 74）

```ts
50 │   function visitNode(node: ts.Node): INELIGIBLE | undefined {
51 │     // `import('module')` type nodes are not supported, as it may require rewriting the module
52 │     // specifier which is currently not done.
53 ▶     if (ts.isImportTypeNode(node)) {
54 ▶       return INELIGIBLE;
55 │     }
56 │ 
57 │     // Emitting a type reference node in a different context requires that an import for the type
58 │     // can be created. If a type reference node cannot be emitted, `INELIGIBLE` is returned to stop
59 │     // the walk.
60 ▶     if (ts.isTypeReferenceNode(node) && !canEmitTypeReference(node)) {
61 ▶       return INELIGIBLE;
62 │     } else {
63 ▶       return ts.forEachChild(node, visitNode);
64 │     }
65 │   }
66 │ 
67 │   function canEmitTypeReference(type: ts.TypeReferenceNode): boolean {
68 ▶     if (!canEmit(type)) {
69 │       return false;
70 │     }
71 │ 
72 │     // The type can be emitted if either it does not have any type arguments, or all of them can be
73 │     // emitted.
74 ▶     return type.typeArguments === undefined || type.typeArguments.every(canEmitTypeWorker);
75 │   }
76 │ }
```

`canEmitType` は「この型の節を別のファイルに写せるか」を先に調べる関数です。`import('…')` の型（53〜55 行目）は写せないとし、型の参照は呼ぶ側の `canEmit`（68 行目）と型引数の全部（74 行目）で決めます。24 行目の `INELIGIBLE` は、`ts.forEachChild` が「真の値が返ったら歩くのをやめる」作りなので、真になる空のオブジェクトを印に使っています（18〜19 行目のコメント）。使うのは型チェックの `TypeParameterEmitter`（typecheck/src/type\_parameter\_emitter.ts:35〜36、[typecheck-type-constructor](../typecheck/09-typecheck-type-constructor.md)）だけで、**.d.ts の入力の transform の道（type\_translator.ts:105〜117）は canEmitType を呼びません**。

## 5. TypeEmitter：写す

📄 `angular/packages/compiler-cli/src/ngtsc/translator/src/type_emitter.ts` L78–109 （▶ の行: 90–91, 97–98, 100, 107–108）

````ts
 78 │ /**
 79 │  * Given a `ts.TypeNode`, this class derives an equivalent `ts.TypeNode` that has been emitted into
 80 │  * a different context.
 81 │  *
 82 │  * For example, consider the following code:
 83 │  *
 84 │  * ```ts
 85 │  * import {NgIterable} from '@angular/core';
 86 │  *
 87 │  * class NgForOf<T, U extends NgIterable<T>> {}
 88 │  * ```
 89 │  *
 90 ▶  * Here, the generic type parameters `T` and `U` can be emitted into a different context, as the
 91 ▶  * type reference to `NgIterable` originates from an absolute module import so that it can be
 92 │  * emitted anywhere, using that same module import. The process of emitting translates the
 93 │  * `NgIterable` type reference to a type reference that is valid in the context in which it is
 94 │  * emitted, for example:
 95 │  *
 96 │  * ```ts
 97 ▶  * import * as i0 from '@angular/core';
 98 ▶  * import * as i1 from '@angular/common';
 99 │  *
100 ▶  * const _ctor1: <T, U extends i0.NgIterable<T>>(o: Pick<i1.NgForOf<T, U>, 'ngForOf'>):
101 │  * i1.NgForOf<T, U>;
102 │  * ```
103 │  *
104 │  * Notice how the type reference for `NgIterable` has been translated into a qualified name,
105 │  * referring to the namespace import that was created.
106 │  */
107 ▶ export class TypeEmitter {
108 ▶   constructor(private translator: TypeReferenceTranslator) {}
109 │ 
````

📄 `angular/packages/compiler-cli/src/ngtsc/translator/src/type_emitter.ts` L110–151 （▶ の行: 113–114, 117–119, 128–129, 142, 145, 150）

```ts
110 │   emitType(type: ts.TypeNode): ts.TypeNode {
111 │     const typeReferenceTransformer: ts.TransformerFactory<ts.TypeNode> = (context) => {
112 │       const visitNode = (node: ts.Node): ts.Node => {
113 ▶         if (ts.isImportTypeNode(node)) {
114 ▶           throw new Error('Unable to emit import type');
115 │         }
116 │ 
117 ▶         if (ts.isTypeReferenceNode(node)) {
118 ▶           return this.emitTypeReference(node);
119 ▶         } else if (ts.isLiteralExpression(node)) {
120 │           // TypeScript would typically take the emit text for a literal expression from the source
121 │           // file itself. As the type node is being emitted into a different file, however,
122 │           // TypeScript would extract the literal text from the wrong source file. To mitigate this
123 │           // issue the literal is cloned and explicitly marked as synthesized by setting its text
124 │           // range to a negative range, forcing TypeScript to determine the node's literal text from
125 │           // the synthesized node's text instead of the incorrect source file.
126 │           let clone: ts.LiteralExpression;
127 │ 
128 ▶           if (ts.isStringLiteral(node)) {
129 ▶             clone = ts.factory.createStringLiteral(node.text);
130 │           } else if (ts.isNumericLiteral(node)) {
131 │             clone = ts.factory.createNumericLiteral(node.text);
132 │           } else if (ts.isBigIntLiteral(node)) {
133 │             clone = ts.factory.createBigIntLiteral(node.text);
134 │           } else if (ts.isNoSubstitutionTemplateLiteral(node)) {
135 │             clone = ts.factory.createNoSubstitutionTemplateLiteral(node.text, node.rawText);
136 │           } else if (ts.isRegularExpressionLiteral(node)) {
137 │             clone = ts.factory.createRegularExpressionLiteral(node.text);
138 │           } else {
139 │             throw new Error(`Unsupported literal kind ${ts.SyntaxKind[node.kind]}`);
140 │           }
141 │ 
142 ▶           ts.setTextRange(clone, {pos: -1, end: -1});
143 │           return clone;
144 │         } else {
145 ▶           return ts.visitEachChild(node, visitNode, context);
146 │         }
147 │       };
148 │       return (node) => ts.visitNode(node, visitNode, ts.isTypeNode);
149 │     };
150 ▶     return ts.transform(type, [typeReferenceTransformer]).transformed[0];
151 │   }
```

📄 `angular/packages/compiler-cli/src/ngtsc/translator/src/type_emitter.ts` L153–169 （▶ の行: 155–157, 162–164, 168）

```ts
153 │   private emitTypeReference(type: ts.TypeReferenceNode): ts.TypeNode {
154 │     // Determine the reference that the type corresponds with.
155 ▶     const translatedType = this.translator(type);
156 ▶     if (translatedType === null) {
157 ▶       throw new Error('Unable to emit an unresolved reference');
158 │     }
159 │ 
160 │     // Emit the type arguments, if any.
161 │     let typeArguments: ts.NodeArray<ts.TypeNode> | undefined = undefined;
162 ▶     if (type.typeArguments !== undefined) {
163 ▶       typeArguments = ts.factory.createNodeArray(
164 ▶         type.typeArguments.map((typeArg) => this.emitType(typeArg)),
165 │       );
166 │     }
167 │ 
168 ▶     return ts.factory.updateTypeReferenceNode(type, translatedType.typeName, typeArguments);
169 │   }
```

1. **117〜118 行目・153〜169 行目：型の参照だけを訳す**

   型の参照に出会うと、コンストラクタで受け取った関数（.d.ts では `translateTypeReference`）に「このファイルから見た参照」を作らせ、型引数を同じ手順で写して組み直します。
2. **119〜143 行目：リテラルを作り直す**

   元の節のまま写すと、TypeScript は「元のファイルの字」を読みに行き、別のファイルに書いたとき字がずれます。142 行目で範囲を `-1` にして「合成した節」の印を付け、字を節から読ませます。2023-10-28 の 0c7accf92dd（JoostK、issue #51672「別ファイルの transform 関数で型が崩れる」の直し）で入りました。デモの「@Input の transform」で、元の `'auto'` が `"auto"` になっているのが作り直しの跡です。
3. **113〜114 行目：import の型は例外**

   canEmitType を通らずにここへ来ると、`Unable to emit import type` の `Error` が emit の途中で投げられます（6 節）。
4. **145 行目：それ以外はそのまま**

   `typeof X`（`TypeQueryNode`）もここを通り、`X` は元のファイルの名前のまま写されます（6 節）。

## 6. デモ：.d.ts の宣言と、写せない型

> **🧪 記録：@angular/compiler-cli 22.2.7 の NgtscProgram で emit した .d.ts**
>
> 記録のスクリプト rec-ch5.mjs が入力ごとに `NgtscProgram` を作り（`declaration: true`）、emit して書き出された .d.ts を取りました。診断と、emit が投げた例外も載せています。「typeof」の場面では、書き出した .d.ts だけを別の TypeScript のプログラム（`skipLibCheck: false`）で読み、使う側に出る診断を取りました。
>
> 診断 0 件
>
> ▶ [このデモはサイトで動かせます](https://angular-deep-dive-cyan.vercel.app/chapter/trx-type-translator)

| transform の引数の型 | analyze の検査（shared.ts:1694〜1733） | .d.ts |
| --- | --- | --- |
| 別ファイルの `Size`・リテラル・`Array<Size>` | 通る | `i1.Size \| "auto" \| 1 \| Array<i1.Size>` |
| 同じファイルの export していない `Local` | NG3001（shared.ts:1726） | 宣言の static が付かない |
| `import('./size').Size` | 通る（型の参照だけを見る） | emit が `Unable to emit import type` を投げる |
| `typeof DEFAULTS`（transform 関数が別ファイル） | 通る | `typeof DEFAULTS` が import なしで入り、使う側で TS2304 |

下の 2 行が、この章で見つけた食い違いです。transform の型を調べる `assertEmittableInputType`（annotations/directive/src/shared.ts:1694〜1733、2023-05-10 の f6da0912285 から）は、shared.ts:1701 で「名前が識別子の型の参照」だけを調べます。`import('…')` の型も `typeof` も素通りし、写す側の `TypeEmitter` は前者で投げ（114 行目）、後者を名前のまま写します（145 行目）。前者は診断ではなく例外なので、記録では `NgtscProgram.emit` がそのまま投げました。後者はビルドが通り、ライブラリの .d.ts を読んだ利用者の側で `Cannot find name 'DEFAULTS'` になります。main（74961c66242）でも type\_emitter.ts と shared.ts のこの部分は同じで、GitHub の issue を「Unable to emit import type」「ngAcceptInputType typeof」などで探しましたが見つかりませんでした。

📄 `記録のスクリプト rec-ch5.mjs`

```js
// 第 5 回（trx-type-translator）の記録。`node rec-ch5.mjs <出力の .data.ts>`
// 入力の .ts を NgtscProgram で emit し（declaration: true）、書き出された .d.ts を取る。
// 「使う側」の場面では、書き出した .d.ts だけを別の TypeScript のプログラムで読み、型の診断を取る。
import fs from 'node:fs';
import path from 'node:path';
import { emitProject, writeDataTs, VERSION, ts, makeDir } from './lib.mjs';

const SCENES = [
  { key: 'cmp', label: 'コンポーネント', main: 'cmp.ts', files: {
    'cmp.ts': `import {Component, EventEmitter, Input, Output, input, model} from '@angular/core';

@Component({
  selector: 'app-card',
  exportAs: 'card',
  template: '<ng-content select="header" /><ng-content />',
})
export class Card {
  @Input({required: true, alias: 'heading'}) title = '';
  size = input(1);
  open = model(false);
  @Output() closed = new EventEmitter<void>();
}
` } },
  { key: 'generic', label: 'ジェネリックなディレクティブ', main: 'rows.ts', files: {
    'item.ts': `export interface Item { id: number }\n`,
    'rows.ts': `import {Directive, input} from '@angular/core';
import {Item} from './item';

@Directive({selector: '[appRows]'})
export class Rows<T extends Item, K extends keyof T = keyof T> {
  rows = input<T[]>([]);
  key = input<K>();
}
` } },
  { key: 'pipe', label: 'パイプ（pure と impure）', main: 'pipes.ts', files: {
    'pipes.ts': `import {Pipe, PipeTransform} from '@angular/core';

@Pipe({name: 'shout'})
export class ShoutPipe implements PipeTransform {
  transform(v: string) { return v.toUpperCase(); }
}

@Pipe({name: 'now', pure: false, standalone: false})
export class NowPipe implements PipeTransform {
  transform() { return Date.now(); }
}
` } },
  { key: 'module', label: 'NgModule（typeof で並ぶ）', main: 'mod.ts', files: {
    'legacy.ts': `import {Component} from '@angular/core';\n@Component({selector: 'app-legacy', template: '', standalone: false})\nexport class Legacy {}\n`,
    'mod.ts': `import {NgModule} from '@angular/core';
import {CommonModule} from '@angular/common';
import {Legacy} from './legacy';

@NgModule({declarations: [Legacy], imports: [CommonModule], exports: [Legacy]})
export class LegacyModule {}
` } },
  { key: 'transform', label: '@Input の transform（別のファイルの型とリテラル）', main: 'dir.ts', files: {
    'size.ts': `export interface Size { w: number }\n`,
    'dir.ts': `import {Directive, Input} from '@angular/core';
import type {Size} from './size';

export function toSize(v: Size | 'auto' | 1 | Array<Size>): Size {
  return typeof v === 'object' && !Array.isArray(v) ? v : {w: 1};
}

@Directive({selector: '[appSize]'})
export class SizeDir {
  @Input({transform: toSize}) size!: Size;
}
` } },
  { key: 'import-type', label: 'transform の引数が import(\'…\') の型', main: 'dir.ts', files: {
    'size.ts': `export interface Size { w: number }\n`,
    'dir.ts': `import {Directive, Input} from '@angular/core';

export function toW(v: import('./size').Size): number {
  return v.w;
}

@Directive({selector: '[appW]'})
export class WDir {
  @Input({transform: toW}) w = 0;
}
` } },
  { key: 'typeof', label: 'transform の引数が typeof（別のファイルの関数）', main: 'dir.ts', consumer: true, files: {
    'defaults.ts': `export const DEFAULTS = {w: 1};
export function fromDefaults(v: typeof DEFAULTS): number {
  return v.w;
}
`,
    'dir.ts': `import {Directive, Input} from '@angular/core';
import {fromDefaults} from './defaults';

@Directive({selector: '[appD]'})
export class DDir {
  @Input({transform: fromDefaults}) w = 0;
}
` } },
  { key: 'local', label: 'transform の型が export されていない', main: 'dir.ts', files: {
    'dir.ts': `import {Directive, Input} from '@angular/core';

interface Local { a: string }
function fromLocal(v: Local): string { return v.a; }

@Directive({selector: '[appL]'})
export class LDir {
  @Input({transform: fromLocal}) v = '';
}
` } },
];

function consumerCheck(out) {
  const dir = makeDir();
  try {
    for (const [name, text] of Object.entries(out)) {
      if (!name.endsWith('.d.ts')) continue;
      fs.writeFileSync(path.join(dir, name), text);
    }
    const options = { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ES2022, moduleResolution: ts.ModuleResolutionKind.Bundler, strict: true, skipLibCheck: false, noEmit: true };
    const prog = ts.createProgram([path.join(dir, 'dir.d.ts')], options);
    return ts.getPreEmitDiagnostics(prog)
      .filter((d) => d.file && !d.file.fileName.includes('node_modules'))
      .map((d) => {
        const { line, character } = d.file.getLineAndCharacterOfPosition(d.start);
        return `TS${d.code} ${path.basename(d.file.fileName)}:${line + 1}:${character + 1} ${ts.flattenDiagnosticMessageText(d.messageText, ' ')}`;
      });
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

const scenes = SCENES.map((s) => {
  const r = emitProject(s.files);
  const dts = r.out[s.main.replace(/\.ts$/, '.d.ts')] ?? null;
  return {
    key: s.key, label: s.label, main: s.main,
    files: Object.entries(s.files).map(([name, text]) => ({ name, text })),
    dts, diagnostics: r.diagnostics, emitError: r.emitError,
    consumer: s.consumer ? consumerCheck(r.out) : null,
  };
});
writeDataTs(process.argv[2], `第 5 回の記録（手元の記録のスクリプト rec-ch5.mjs と共通部分 lib.mjs を @angular/compiler-cli ${VERSION} で走らせた出力）`, {
  SCENES: scenes.map((s) => ({
    group: ['cmp', 'generic', 'pipe', 'module'].includes(s.key) ? '宣言の種類' : '入力の transform の型',
    key: s.key, label: s.label,
    note: [s.diagnostics.length ? '診断: ' + s.diagnostics.join(' / ') : '診断 0 件', s.emitError ? 'emit が例外を投げた: ' + s.emitError : ''].filter(Boolean).join('。'),
    blocks: [
      ...s.files.map((f) => ({ title: '入力 ' + f.name, text: f.text, start: 1 })),
      { title: '書き出された ' + s.main.replace(/\.ts$/, '.d.ts'), text: s.dts ?? '（書き出されなかった）' },
      ...(s.consumer ? [{ title: '書き出した .d.ts だけを別のプログラムで読んだ診断', text: s.consumer.join('\n') || '0 件' }] : []),
    ],
  })),
  RECORD_SCRIPT: fs.readFileSync(new URL(import.meta.url), 'utf8'),
});
for (const s of scenes) console.log(`--- ${s.key}\n${s.dts}\nDIAG ${JSON.stringify(s.diagnostics)} ERR ${s.emitError} CONSUMER ${JSON.stringify(s.consumer)}`);

```

## テストと直し方

- type\_translator.ts と type\_emitter.ts を単独で確かめる spec はありません。`TypeEmitter` は型チェックの `typecheck/test/type_parameter_emitter_spec.ts` から間接に確かめられています。
- .d.ts の transform の型は、結合テスト `test/ngtsc/ngtsc_spec.ts` の `describe('input transforms')`（:11190）の it 群（`ngAcceptInputType_` を期待する行が 13 か所）で確かめられていて、import の型と typeof の it はありません。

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

1. **analyze で止めるなら**

   shared.ts の `assertEmittableInputType` の walk に、`ts.isImportTypeNode(node)` と `ts.isTypeQueryNode(node)` の分岐を足し、`FatalDiagnosticError` にします。spec は test/ngtsc/ngtsc\_spec.ts の `describe('input transforms')` に、2 つの入力で診断が出る it を足します。
2. **写せるようにするなら**

   type\_emitter.ts の `emitType` の訪問に `ts.isTypeQueryNode` の分岐を足し、`exprName` を型の参照と同じく translator に通します（type\_translator.ts の 325〜328 行目がすでに同じことをしています）。

## 聞かれそうな質問

**Q. .d.ts の型と、JS の文の型注釈は同じ訪問者が作りますか。**

別です。.d.ts は `TypeTranslatorVisitor` が `ts.factory` を直に呼び（type\_translator.ts:39）、JS の注釈は `ExpressionTranslatorVisitor` が factory 経由で作ります。

**Q. ɵɵComponentDeclaration の型引数の "app-card" や true はどこで型になりますか。**

`visitLiteralExpr` です（type\_translator.ts:146〜160）。式のリテラルを、同じ値のリテラルの型にします。

**Q. ジェネリックなディレクティブの宣言が Rows&lt;any, any&gt; になるのはなぜですか。**

@angular/compiler が型引数の数だけ `DYNAMIC_TYPE` を並べた式の型を作り、`visitBuiltinType` が `any` に訳すからです（52 行目）。

**Q. transform の引数の型に import('…') を書くとどうなりますか。**

analyze は通り、emit で `TypeEmitter` が `Unable to emit import type` を投げます（type\_emitter.ts:113〜114）。`canEmitType` はこの道では呼ばれません。

**Q. リテラルの型を作り直すのはなぜですか。**

元の節のままだと TypeScript が元のファイルから字を読み、別のファイルに書くとずれるからです（type\_emitter.ts:120〜143、0c7accf92dd）。

## 読み終えて

- .d.ts の型は、式の節も型として訳す別の訪問者が作る。訳せない節は例外。
- 型の中の名前は、いちばん左の識別子だけを import に付け替える。親の無い識別子は触らない。
- TypeEmitter は型の参照とリテラルだけを作り直し、残りはそのまま写す。
- 入力の transform の型は、import の型と typeof が analyze を素通りし、emit の例外か壊れた .d.ts になる。

---

← 前: [TypeScriptAstFactory：約束を ts.factory で満たす](04-trx-typescript-factory.md)  
次: [ImportManager：import を足すか使い回すか](06-trx-import-manager.md) →
