[目次](../README.md) › [コードを書き出す側の読み残し：translator・import の管理・JIT 向けの変換を行で埋める](README.md) › 第 10 回 / 全 12 回

# JIT 向けにデコレーターを書き下す：downlevel\_decorators\_transform

> transform/jit/src/downlevel\_decorators\_transform.ts と jit/src/index.ts：Angular のデコレーターを見分ける条件、コンストラクタの引数とメンバーのデコレーターを静的なプロパティ（ctorParameters・propDecorators）に書き下す手順（クラスのデコレーターは書き下さない）、引数の型を値の式に直す規則と値にできない型の扱い、読み手の ReflectionCapabilities、型だけの import と計算されたプロパティ名で起きること、TestBed と JIT でこの変換が要る理由。

angular/angular · 読了 約 13 分 · 発展 · [サイトで読む（デモが動きます）](https://angular-deep-dive-cyan.vercel.app/chapter/trx-jit-downlevel)

---

この章で分かること：JIT（ブラウザーで実行時にコンパイルする使い方。`ng test` の JIT モードや `jit: true` のクラス）のために、コンストラクタの引数とメンバーの Angular のデコレーターを、クラスの静的なプロパティ `ctorParameters`・`propDecorators` に書き下す変換を行で読みます。引数の**型**を**値**の式に直す規則（クラス・interface・型だけの import・union）と、書き下した結果を実行時に読む `ReflectionCapabilities` までを本物で確かめ、**import type の型が ReferenceError になる**こと、**名前が識別子でないメンバーの入力が消える**ことも再現します。

読む対象は packages/compiler-cli/src/ngtsc/transform/jit/src/downlevel\_decorators\_transform.ts と jit/src/index.ts、読み手として packages/core/src/reflection/reflection\_capabilities.ts の一部です。CLI がこの変換をどこで差し込むかは[CLI の TypeScript の変換の章](../oxc/04-oxc-ts-transformers.md)、JIT の DI が `ɵfac` を作る道は[di-factory の章](../di/04-di-factory.md)で読みました。

1. [1. 出力 AST を直す（1）文](01-trx-translator-statements.md)
2. [2. 出力 AST を直す（2）式](02-trx-translator-expressions.md)
3. [3. AstFactory の約束](03-trx-ast-factory.md)
4. [4. TypeScriptAstFactory](04-trx-typescript-factory.md)
5. [5. 型の翻訳](05-trx-type-translator.md)
6. [6. ImportManager](06-trx-import-manager.md)
7. [7. import の使い回しと変換](07-trx-import-reuse.md)
8. [8. Ivy の変換の読み残し](08-trx-ivy-transform-rest.md)
9. [9. signal の debugName](09-trx-signal-debug-name.md)
10. **10. JIT 向けのデコレーターの書き下し**（この章）
11. [11. signal の input などの JIT 変換](11-trx-jit-initializer.md)
12. [12. spec と issue](12-trx-tests-issues.md)

## 1. なぜ書き下すのか：入口の angularJitApplicationTransform

📄 `angular/packages/compiler-cli/src/ngtsc/transform/jit/src/index.ts` L20–37 （▶ の行: 21–22, 26–29, 32–34）

```ts
20 │ /**
21 ▶  * JIT transform for Angular applications. Used by the Angular CLI for unit tests and
22 ▶  * explicit JIT applications.
23 │  *
24 │  * The transforms include:
25 │  *
26 ▶  *  - A transform for downleveling Angular decorators and Angular-decorated class constructor
27 ▶  *    parameters for dependency injection. This transform can be used by the CLI for JIT-mode
28 ▶  *    compilation where constructor parameters and associated Angular decorators should be
29 ▶  *    downleveled so that apps are not exposed to the ES2015 temporal dead zone limitation
30 │  *    in TypeScript. See https://github.com/angular/angular-cli/pull/14473 for more details.
31 │  *
32 ▶  *  - A transform for adding `@Input` to signal inputs. Signal inputs cannot be recognized
33 ▶  *    at runtime using reflection. That is because the class would need to be instantiated-
34 ▶  *    but is not possible before creation. To fix this for JIT, a decorator is automatically
35 │  *    added that will declare the input as a signal input while also capturing the necessary
36 │  *    metadata
37 │  */
```

📄 `angular/packages/compiler-cli/src/ngtsc/transform/jit/src/index.ts` L38–71 （▶ の行: 38, 41, 47, 50, 52–53, 56, 65–66）

```ts
38 ▶ export function angularJitApplicationTransform(
39 │   program: ts.Program,
40 │   isCore = false,
41 ▶   shouldTransformClass?: (node: ts.ClassDeclaration) => boolean,
42 │ ): ts.TransformerFactory<ts.SourceFile> {
43 │   const typeChecker = program.getTypeChecker();
44 │   const reflectionHost = new TypeScriptReflectionHost(typeChecker);
45 │   const importTracker = new ImportedSymbolsTracker();
46 │ 
47 ▶   const downlevelDecoratorTransform = getDownlevelDecoratorsTransform(
48 │     typeChecker,
49 │     reflectionHost,
50 ▶     [],
51 │     isCore,
52 ▶     /* enableClosureCompiler */ false,
53 ▶     shouldTransformClass,
54 │   );
55 │ 
56 ▶   const initializerApisJitTransform = getInitializerApiJitTransform(
57 │     reflectionHost,
58 │     importTracker,
59 │     isCore,
60 │     shouldTransformClass,
61 │   );
62 │ 
63 │   return (ctx) => {
64 │     return (sourceFile) => {
65 ▶       sourceFile = initializerApisJitTransform(ctx)(sourceFile);
66 ▶       sourceFile = downlevelDecoratorTransform(ctx)(sourceFile);
67 │ 
68 │       return sourceFile;
69 │     };
70 │   };
71 │ }
```

1. **26〜30 行目：TDZ を避けるため**

   TypeScript の `emitDecoratorMetadata` は、コンストラクタの引数の型をクラスの定義の**直後に**`design:paramtypes` として書きます。その時点でまだ宣言されていないクラス（同じファイルの後ろで宣言するクラス）を参照すると、ES2015 の `class` は「宣言の前は触れない」（TDZ、temporal dead zone）ので落ちます。この変換は型を `static ctorParameters = () => [...]` という**関数**の中に入れ、読むときまで評価を遅らせます。
2. **32〜36 行目：signal の input のため**

   2 つめの変換（[第 11 回](11-trx-jit-initializer.md)）は、`input()` などに `@Input` を足します。
3. **65〜66 行目：順番**

   initializer の変換が先です。足した `@Input` も、続く書き下しが `propDecorators` に移します（第 11 回の記録）。
4. **50 行目：診断の入れ物は捨てられる**

   3 番目の引数は「診断を積む配列」ですが、ここでは `[]` を渡しているので、書き下しの中で積んだ診断（4 節の後半）は誰にも読まれません。

この関数は private/tooling.ts の `constructorParametersDownlevelTransform` として CLI に渡り（`ng test` の JIT のビルド）、ngtsc 自身も `jit: true` のクラスがあるファイルにだけ使います（core/src/compiler.ts:856〜884、[第 11 回](11-trx-jit-initializer.md)）。

### Angular のデコレーターの見分け方と、tsickle からの写し

📄 `angular/packages/compiler-cli/src/ngtsc/transform/jit/src/downlevel_decorators_transform.ts` L14–44 （▶ の行: 18–19, 24, 27–30, 34–36, 44）

```ts
14 │ /**
15 │  * Whether a given decorator should be treated as an Angular decorator.
16 │  * Either it's used in @angular/core, or it's imported from there.
17 │  */
18 ▶ function isAngularDecorator(decorator: Decorator, isCore: boolean): boolean {
19 ▶   return isCore || (decorator.import !== null && decorator.import.from === '@angular/core');
20 │ }
21 │ 
22 │ /*
23 │  #####################################################################
24 ▶   Code below has been extracted from the tsickle decorator downlevel transformer
25 │   and a few local modifications have been applied:
26 │ 
27 ▶     1. Tsickle by default processed all decorators that had the `@Annotation` JSDoc.
28 ▶        We modified the transform to only be concerned with known Angular decorators.
29 ▶     2. Tsickle by default added `@nocollapse` to all generated `ctorParameters` properties.
30 ▶        We only do this when `annotateForClosureCompiler` is enabled.
31 │     3. Tsickle does not handle union types for dependency injection. i.e. if a injected type
32 │        is denoted with `@Optional`, the actual type could be set to `T | null`.
33 │        See: https://github.com/angular/angular-cli/commit/826803d0736b807867caff9f8903e508970ad5e4.
34 ▶     4. Tsickle relied on `emitDecoratorMetadata` to be set to `true`. This is due to a limitation
35 ▶        in TypeScript transformers that never has been fixed. We were able to work around this
36 ▶        limitation so that `emitDecoratorMetadata` doesn't need to be specified.
37 │        See: `patchAliasReferenceResolution` for more details.
38 │ 
39 │   Here is a link to the tsickle revision on which this transformer is based:
40 │   https://github.com/angular/tsickle/blob/fae06becb1570f491806060d83f29f2d50c43cdd/src/decorator_downlevel_transformer.ts
41 │  #####################################################################
42 │ */
43 │ 
44 ▶ const DECORATOR_INVOCATION_JSDOC_TYPE = '!Array<{type: !Function, args: (undefined|!Array<?>)}>';
```

18〜20 行目、Angular のデコレーターかどうかは「@angular/core から import した記号か」だけで決めます（`isCore` は @angular/core 自身のビルド）。この判定の材料 `decorator.import` は、`TypeScriptReflectionHost` が import 宣言をたどって作ります（[ngtsc 第 4 回](../ngtsc/04-ngtsc-reflection.md)）。22〜41 行目は、この変換が Closure 用のツール tsickle の書き下しの写しで、4 つの手直しをしたという記録です。4 つめ（34〜37 行目）が 3 節の「型の位置でしか使わない import を消させない」仕掛けです。

## 2. ctorParameters を組み立てる

📄 `angular/packages/compiler-cli/src/ngtsc/transform/jit/src/downlevel_decorators_transform.ts` L53–92 （▶ の行: 60, 62, 64, 67–68, 73–74, 76, 79–80）

```ts
53 │ function extractMetadataFromSingleDecorator(
54 │   decorator: ts.Decorator,
55 │   diagnostics: ts.Diagnostic[],
56 │ ): ts.ObjectLiteralExpression {
57 │   const metadataProperties: ts.ObjectLiteralElementLike[] = [];
58 │   const expr = decorator.expression;
59 │   switch (expr.kind) {
60 ▶     case ts.SyntaxKind.Identifier:
61 │       // The decorator was a plain @Foo.
62 ▶       metadataProperties.push(ts.factory.createPropertyAssignment('type', expr));
63 │       break;
64 ▶     case ts.SyntaxKind.CallExpression:
65 │       // The decorator was a call, like @Foo(bar).
66 │       const call = expr as ts.CallExpression;
67 ▶       metadataProperties.push(ts.factory.createPropertyAssignment('type', call.expression));
68 ▶       if (call.arguments.length) {
69 │         const args: ts.Expression[] = [];
70 │         for (const arg of call.arguments) {
71 │           args.push(arg);
72 │         }
73 ▶         const argsArrayLiteral = ts.factory.createArrayLiteralExpression(
74 ▶           ts.factory.createNodeArray(args, true),
75 │         );
76 ▶         metadataProperties.push(ts.factory.createPropertyAssignment('args', argsArrayLiteral));
77 │       }
78 │       break;
79 ▶     default:
80 ▶       diagnostics.push({
81 │         file: decorator.getSourceFile(),
82 │         start: decorator.getStart(),
83 │         length: decorator.getEnd() - decorator.getStart(),
84 │         messageText: `${
85 │           ts.SyntaxKind[decorator.kind]
86 │         } not implemented in gathering decorator metadata.`,
87 │         category: ts.DiagnosticCategory.Error,
88 │         code: 0,
89 │       });
90 │       break;
91 │   }
92 │   return ts.factory.createObjectLiteralExpression(metadataProperties);
```

デコレーター 1 つを `{type, args}` のオブジェクトにします。62 行目、`@Optional` のように呼び出しでないものは `type` だけ、67〜77 行目、`@Inject(TOKEN)` は呼び出しの関数を `type` に、引数をそのまま `args` に入れます（74 行目の `true` は末尾のカンマ。記録の `args: [TOKEN,]`）。それ以外（`@a.b` のようなプロパティの読み出し）は 79〜89 行目で診断を積みますが、1 節のとおりその診断は捨てられます。

📄 `angular/packages/compiler-cli/src/ngtsc/transform/jit/src/downlevel_decorators_transform.ts` L108–145 （▶ の行: 116–118, 122–123, 128, 133–134, 136–137, 144）

```ts
108 │ function createCtorParametersClassProperty(
109 │   diagnostics: ts.Diagnostic[],
110 │   entityNameToExpression: (n: ts.EntityName) => ts.Expression | undefined,
111 │   ctorParameters: ParameterDecorationInfo[],
112 │   isClosureCompilerEnabled: boolean,
113 │ ): ts.PropertyDeclaration {
114 │   const params: ts.Expression[] = [];
115 │ 
116 ▶   for (const ctorParam of ctorParameters) {
117 ▶     if (!ctorParam.type && ctorParam.decorators.length === 0) {
118 ▶       params.push(ts.factory.createNull());
119 │       continue;
120 │     }
121 │ 
122 ▶     const paramType = ctorParam.type
123 ▶       ? typeReferenceToExpression(entityNameToExpression, ctorParam.type)
124 │       : undefined;
125 │     const members = [
126 │       ts.factory.createPropertyAssignment(
127 │         'type',
128 ▶         paramType || ts.factory.createIdentifier('undefined'),
129 │       ),
130 │     ];
131 │ 
132 │     const decorators: ts.ObjectLiteralExpression[] = [];
133 ▶     for (const deco of ctorParam.decorators) {
134 ▶       decorators.push(extractMetadataFromSingleDecorator(deco, diagnostics));
135 │     }
136 ▶     if (decorators.length) {
137 ▶       members.push(
138 │         ts.factory.createPropertyAssignment(
139 │           'decorators',
140 │           ts.factory.createArrayLiteralExpression(decorators),
141 │         ),
142 │       );
143 │     }
144 ▶     params.push(ts.factory.createObjectLiteralExpression(members));
145 │   }
```

📄 `angular/packages/compiler-cli/src/ngtsc/transform/jit/src/downlevel_decorators_transform.ts` L147–182 （▶ の行: 147, 153, 155–157, 162）

```ts
147 ▶   const initializer = ts.factory.createArrowFunction(
148 │     undefined,
149 │     undefined,
150 │     [],
151 │     undefined,
152 │     ts.factory.createToken(ts.SyntaxKind.EqualsGreaterThanToken),
153 ▶     ts.factory.createArrayLiteralExpression(params, true),
154 │   );
155 ▶   const ctorProp = ts.factory.createPropertyDeclaration(
156 ▶     [ts.factory.createToken(ts.SyntaxKind.StaticKeyword)],
157 ▶     'ctorParameters',
158 │     undefined,
159 │     undefined,
160 │     initializer,
161 │   );
162 ▶   if (isClosureCompilerEnabled) {
163 │     ts.setSyntheticLeadingComments(ctorProp, [
164 │       {
165 │         kind: ts.SyntaxKind.MultiLineCommentTrivia,
166 │         text: [
167 │           `*`,
168 │           ` * @type {function(): !Array<(null|{`,
169 │           ` *   type: ?,`,
170 │           ` *   decorators: (undefined|${DECORATOR_INVOCATION_JSDOC_TYPE}),`,
171 │           ` * })>}`,
172 │           ` * @nocollapse`,
173 │           ` `,
174 │         ].join('\n'),
175 │         pos: -1,
176 │         end: -1,
177 │         hasTrailingNewLine: true,
178 │       },
179 │     ]);
180 │   }
181 │   return ctorProp;
182 │ }
```

1. **117〜119 行目：型もデコレーターも無い引数は null**

   記録の「interface・型の別名・…」の最後の `f`（注釈なし）です。
2. **122〜130 行目：型を値の式に直す（3 節）。直せなければ undefined**

   `{ type: undefined }` は「型はあったが値にできなかった」の印です。`@Inject` が無ければ、実行時の DI はこの引数のトークンを知りません。
3. **147〜161 行目：引数なしのアロー関数で包み、static のプロパティにする**

   1 節の TDZ を避ける形です。162〜180 行目は Closure の型の注釈と `@nocollapse` で、JIT の入口（52 行目）は Closure を使わないので通りません。

## 3. 型を値に直す：typeReferenceToExpression と entityNameToExpression

📄 `angular/packages/compiler-cli/src/ngtsc/transform/jit/src/downlevel_decorators_transform.ts` L196–235 （▶ の行: 197–199, 202, 204–205, 207, 212, 215, 220–221, 224–227, 229–231, 233）

```ts
196 │   let kind = node.kind;
197 ▶   if (ts.isLiteralTypeNode(node)) {
198 ▶     // Treat literal types like their base type (boolean, string, number).
199 ▶     kind = node.literal.kind;
200 │   }
201 │   switch (kind) {
202 ▶     case ts.SyntaxKind.FunctionType:
203 │     case ts.SyntaxKind.ConstructorType:
204 ▶       return ts.factory.createIdentifier('Function');
205 ▶     case ts.SyntaxKind.ArrayType:
206 │     case ts.SyntaxKind.TupleType:
207 ▶       return ts.factory.createIdentifier('Array');
208 │     case ts.SyntaxKind.TypePredicate:
209 │     case ts.SyntaxKind.TrueKeyword:
210 │     case ts.SyntaxKind.FalseKeyword:
211 │     case ts.SyntaxKind.BooleanKeyword:
212 ▶       return ts.factory.createIdentifier('Boolean');
213 │     case ts.SyntaxKind.StringLiteral:
214 │     case ts.SyntaxKind.StringKeyword:
215 ▶       return ts.factory.createIdentifier('String');
216 │     case ts.SyntaxKind.ObjectKeyword:
217 │       return ts.factory.createIdentifier('Object');
218 │     case ts.SyntaxKind.NumberKeyword:
219 │     case ts.SyntaxKind.NumericLiteral:
220 ▶       return ts.factory.createIdentifier('Number');
221 ▶     case ts.SyntaxKind.TypeReference:
222 │       const typeRef = node as ts.TypeReferenceNode;
223 │       // Ignore any generic types, just return the base type.
224 ▶       return entityNameToExpression(typeRef.typeName);
225 ▶     case ts.SyntaxKind.UnionType:
226 ▶       const childTypeNodes = (node as ts.UnionTypeNode).types.filter(
227 ▶         (t) => !(ts.isLiteralTypeNode(t) && t.literal.kind === ts.SyntaxKind.NullKeyword),
228 │       );
229 ▶       return childTypeNodes.length === 1
230 ▶         ? typeReferenceToExpression(entityNameToExpression, childTypeNodes[0])
231 ▶         : undefined;
232 │     default:
233 ▶       return undefined;
234 │   }
235 │ }
```

TypeScript の `emitDecoratorMetadata` と同じ考え方（関数の上のコメントのとおり、TypeScript の serializeTypeReferenceNode の部分的な写し）で、関数の型は `Function`、配列とタプルは `Array`、`string` と文字列のリテラルの型は `String` にします。224 行目、型の参照は型引数を捨てて名前だけにするので、`Map<string, Dep>` は `Map` です。225〜231 行目の union は、`null` のリテラルの型だけを除いて 1 つ残れば、その型として扱います。`undefined` はリテラルの型ではなくキーワードの型なので除かれず、`Dep | undefined` は 2 つの union として 231 行目で undefined になります （AOT の reflection/src/typescript.ts:101〜104 のコメントも「`Foo|undefined` は扱わない。DI は無いものに null を入れるから」と書いており、揃っています）。

📄 `angular/packages/compiler-cli/src/ngtsc/transform/jit/src/downlevel_decorators_transform.ts` L244–263 （▶ の行: 245–246, 251）

```ts
244 │ function symbolIsRuntimeValue(typeChecker: ts.TypeChecker, symbol: ts.Symbol): boolean {
245 ▶   if (symbol.flags & ts.SymbolFlags.Alias) {
246 ▶     symbol = typeChecker.getAliasedSymbol(symbol);
247 │   }
248 │ 
249 │   // Note that const enums are a special case, because
250 │   // while they have a value, they don't exist at runtime.
251 ▶   return (symbol.flags & ts.SymbolFlags.Value & ts.SymbolFlags.ConstEnumExcludes) !== 0;
252 │ }
253 │ 
254 │ /** ParameterDecorationInfo describes the information for a single constructor parameter. */
255 │ interface ParameterDecorationInfo {
256 │   /**
257 │    * The type declaration for the parameter. Only set if the type is a value (e.g. a class, not an
258 │    * interface).
259 │    */
260 │   type: ts.TypeNode | null;
261 │   /** The list of decorators found on the parameter, null if none. */
262 │   decorators: ts.Decorator[];
263 │ }
```

📄 `angular/packages/compiler-cli/src/ngtsc/transform/jit/src/downlevel_decorators_transform.ts` L341–375 （▶ の行: 347, 356, 359–363, 365, 369–370, 374）

```ts
341 │   return (context: ts.TransformationContext) => {
342 │     // Ensure that referenced type symbols are not elided by TypeScript. Imports for
343 │     // such parameter type symbols previously could be type-only, but now might be also
344 │     // used in the `ctorParameters` static property as a value. We want to make sure
345 │     // that TypeScript does not elide imports for such type references. Read more
346 │     // about this in the description for `loadIsReferencedAliasDeclarationPatch`.
347 ▶     const referencedParameterTypes = loadIsReferencedAliasDeclarationPatch(context);
348 │ 
349 │     /**
350 │      * Converts an EntityName (from a type annotation) to an expression (accessing a value).
351 │      *
352 │      * For a given qualified name, this walks depth first to find the leftmost identifier,
353 │      * and then converts the path into a property access that can be used as expression.
354 │      */
355 │     function entityNameToExpression(name: ts.EntityName): ts.Expression | undefined {
356 ▶       const symbol = typeChecker.getSymbolAtLocation(name);
357 │       // Check if the entity name references a symbol that is an actual value. If it is not, it
358 │       // cannot be referenced by an expression, so return undefined.
359 ▶       if (
360 ▶         !symbol ||
361 ▶         !symbolIsRuntimeValue(typeChecker, symbol) ||
362 ▶         !symbol.declarations ||
363 ▶         symbol.declarations.length === 0
364 │       ) {
365 ▶         return undefined;
366 │       }
367 │       // If we deal with a qualified name, build up a property access expression
368 │       // that could be used in the JavaScript output.
369 ▶       if (ts.isQualifiedName(name)) {
370 ▶         const containerExpr = entityNameToExpression(name.left);
371 │         if (containerExpr === undefined) {
372 │           return undefined;
373 │         }
374 ▶         return ts.factory.createPropertyAccessExpression(containerExpr, name.right);
375 │       }
```

📄 `angular/packages/compiler-cli/src/ngtsc/transform/jit/src/downlevel_decorators_transform.ts` L376–400 （▶ の行: 376, 380–381, 392–393, 399）

```ts
376 ▶       const decl = symbol.declarations[0];
377 │       // If the given entity name has been resolved to an alias import declaration,
378 │       // ensure that the alias declaration is not elided by TypeScript, and use its
379 │       // name identifier to reference it at runtime.
380 ▶       if (isAliasImportDeclaration(decl)) {
381 ▶         referencedParameterTypes?.add(decl);
382 │         // If the entity name resolves to an alias import declaration, we reference the
383 │         // entity based on the alias import name. This ensures that TypeScript properly
384 │         // resolves the link to the import. Cloning the original entity name identifier
385 │         // could lead to an incorrect resolution at local scope. e.g. Consider the following
386 │         // snippet: `constructor(Dep: Dep) {}`. In such a case, the local `Dep` identifier
387 │         // would resolve to the actual parameter name, and not to the desired import.
388 │         // This happens because the entity name identifier symbol is internally considered
389 │         // as type-only and therefore TypeScript tries to resolve it as value manually.
390 │         // We can help TypeScript and avoid this non-reliable resolution by using an identifier
391 │         // that is not type-only and is directly linked to the import alias declaration.
392 ▶         if (decl.name !== undefined) {
393 ▶           return ts.setOriginalNode(ts.factory.createIdentifier(decl.name.text), decl.name);
394 │         }
395 │       }
396 │       // Clone the original entity name identifier so that it can be used to reference
397 │       // its value at runtime. This is used when the identifier is resolving to a file
398 │       // local declaration (otherwise it would resolve to an alias import declaration).
399 ▶       return ts.setOriginalNode(ts.factory.createIdentifier(name.text), name);
400 │     }
```

1. **245〜246 行目：import の別名なら、指す先の記号で判定する**

   `import {Dep}` の `Dep` は「別名」の記号で、`getAliasedSymbol` で本物のクラスに行き着きます。251 行目、値を持つ記号なら真です。interface・型の別名は偽、const enum は値を持っても実行時に無いので `ConstEnumExcludes` で偽にします（e7da4040d64）。
2. **369〜375 行目：ns.Other は左から順に式にする**

   `import * as ns` の `ns` を先に式にし、`.Other` を付けます。
3. **380〜394 行目：import の名前で参照し、その import を「参照あり」にする**

   381 行目は[第 7 回](07-trx-import-reuse.md)の 4 節と同じ emit resolver の上書き（347 行目で作った集合）です。型の位置でしか使っていない `import {Dep}` も .js に残ります。392〜393 行目で `import` 側の名前の識別子を新しく作るのは、385〜389 行目のコメントのとおり、`constructor(Dep: Dep)` のように引数の名前と同じだと、元の識別子を写すと引数を指してしまうからです。

> [!WARNING]
> **ハマりどころ**
>
> `import type {Dep}`・`import {type Dep}` でも、245〜246 行目は指す先のクラスを見て「値」と判定し、380〜394 行目で `Dep` を返します。ところが TypeScript は型だけの import を、emit resolver の判定に関わらず必ず消します。記録の「型だけの import」では .js に `{ type: Dep }` が残って import が無く、書き出した .js を Node で読み込んで `ɵReflectionCapabilities.parameters()` を呼ぶと `ReferenceError: Dep is not defined` になりました。同じ入力を ngtsc（AOT）に通すと、`ɵfac` は `ɵɵinvalidFactory()`、`ɵsetClassMetadata` の型は `undefined` になり、読み出しで落ちることはありません （AOT の reflection/src/type\_to\_value.ts は型だけの import を `TYPE_ONLY_IMPORT` として値にしない）。

## 4. クラスを作り直し、メンバーと引数のデコレーターを外す

📄 `angular/packages/compiler-cli/src/ngtsc/transform/jit/src/downlevel_decorators_transform.ts` L265–285 （▶ の行: 268–269, 276, 278, 283–284）

```ts
265 │ /**
266 │  * Gets a transformer for downleveling Angular constructor parameter and property decorators.
267 │  *
268 ▶  * Note that Angular class decorators are never processed as those rely on side effects that
269 ▶  * would otherwise no longer be executed. i.e. the creation of a component definition.
270 │  *
271 │  * @param typeChecker Reference to the program's type checker.
272 │  * @param host Reflection host that is used for determining decorators.
273 │  * @param diagnostics List which will be populated with diagnostics if any.
274 │  * @param isCore Whether the current TypeScript program is for the `@angular/core` package.
275 │  * @param isClosureCompilerEnabled Whether closure annotations need to be added where needed.
276 ▶  * @param shouldTransformClass Optional function to check if a given class should be transformed.
277 │  */
278 ▶ export function getDownlevelDecoratorsTransform(
279 │   typeChecker: ts.TypeChecker,
280 │   host: ReflectionHost,
281 │   diagnostics: ts.Diagnostic[],
282 │   isCore: boolean,
283 ▶   isClosureCompilerEnabled: boolean,
284 ▶   shouldTransformClass?: (node: ts.ClassDeclaration) => boolean,
285 │ ): ts.TransformerFactory<ts.SourceFile> {
```

📄 `angular/packages/compiler-cli/src/ngtsc/transform/jit/src/downlevel_decorators_transform.ts` L518–555 （▶ の行: 521, 530, 532, 535–536, 538, 541, 543–544, 547, 554）

```ts
518 │     /**
519 │      * Transforms a single class declaration:
520 │      * - dispatches to strip decorators on members
521 ▶      * - converts decorators on the class to annotations
522 │      * - creates a ctorParameters property
523 │      * - creates a propDecorators property
524 │      */
525 │     function transformClassDeclaration(classDecl: ts.ClassDeclaration): ts.ClassDeclaration {
526 │       const newMembers: ts.ClassElement[] = [];
527 │       const decoratedProperties = new Map<string, ts.Decorator[]>();
528 │       let classParameters: ParameterDecorationInfo[] | null = null;
529 │ 
530 ▶       for (const member of classDecl.members) {
531 │         switch (member.kind) {
532 ▶           case ts.SyntaxKind.PropertyDeclaration:
533 │           case ts.SyntaxKind.GetAccessor:
534 │           case ts.SyntaxKind.SetAccessor:
535 ▶           case ts.SyntaxKind.MethodDeclaration: {
536 ▶             const [name, newMember, decorators] = transformClassElement(member);
537 │             newMembers.push(newMember);
538 ▶             if (name) decoratedProperties.set(name, decorators);
539 │             continue;
540 │           }
541 ▶           case ts.SyntaxKind.Constructor: {
542 │             const ctor = member as ts.ConstructorDeclaration;
543 ▶             if (!ctor.body) break;
544 ▶             const [newMember, parametersInfo] = transformConstructor(
545 │               member as ts.ConstructorDeclaration,
546 │             );
547 ▶             classParameters = parametersInfo;
548 │             newMembers.push(newMember);
549 │             continue;
550 │           }
551 │           default:
552 │             break;
553 │         }
554 ▶         newMembers.push(ts.visitEachChild(member, decoratorDownlevelVisitor, context));
555 │       }
```

📄 `angular/packages/compiler-cli/src/ngtsc/transform/jit/src/downlevel_decorators_transform.ts` L557–597 （▶ の行: 559, 563–564, 567–568, 571, 581–582, 590, 592）

```ts
557 │       // Note: The `ReflectionHost.getDecoratorsOfDeclaration()` method will not
558 │       // return all decorators, but only ones that could be possible Angular decorators.
559 ▶       const possibleAngularDecorators = host.getDecoratorsOfDeclaration(classDecl) || [];
560 │ 
561 │       // Keep track if we come across an Angular class decorator. This is used
562 │       // to determine whether constructor parameters should be captured or not.
563 ▶       const hasAngularDecorator = possibleAngularDecorators.some((d) =>
564 ▶         isAngularDecorator(d, isCore),
565 │       );
566 │ 
567 ▶       if (classParameters) {
568 ▶         if (hasAngularDecorator || classParameters.some((p) => !!p.decorators.length)) {
569 │           // Capture constructor parameters if the class has Angular decorator applied,
570 │           // or if any of the parameters has decorators applied directly.
571 ▶           newMembers.push(
572 │             createCtorParametersClassProperty(
573 │               diagnostics,
574 │               entityNameToExpression,
575 │               classParameters,
576 │               isClosureCompilerEnabled,
577 │             ),
578 │           );
579 │         }
580 │       }
581 ▶       if (decoratedProperties.size) {
582 ▶         newMembers.push(createPropDecoratorsClassProperty(diagnostics, decoratedProperties));
583 │       }
584 │ 
585 │       const members = ts.setTextRange(
586 │         ts.factory.createNodeArray(newMembers, classDecl.members.hasTrailingComma),
587 │         classDecl.members,
588 │       );
589 │ 
590 ▶       return ts.factory.updateClassDeclaration(
591 │         classDecl,
592 ▶         classDecl.modifiers,
593 │         classDecl.name,
594 │         classDecl.typeParameters,
595 │         classDecl.heritageClauses,
596 │         members,
597 │       );
```

📄 `angular/packages/compiler-cli/src/ngtsc/transform/jit/src/downlevel_decorators_transform.ts` L605–621 （▶ の行: 606–608, 610, 612, 619）

```ts
605 │     function decoratorDownlevelVisitor(node: ts.Node): ts.Node {
606 ▶       if (
607 ▶         ts.isClassDeclaration(node) &&
608 ▶         (shouldTransformClass === undefined || shouldTransformClass(node))
609 │       ) {
610 ▶         return transformClassDeclaration(node);
611 │       }
612 ▶       return ts.visitEachChild(node, decoratorDownlevelVisitor, context);
613 │     }
614 │ 
615 │     return (sf: ts.SourceFile) => {
616 │       // Downlevel decorators and constructor parameter types. We will keep track of all
617 │       // referenced constructor parameter types so that we can instruct TypeScript to
618 │       // not elide their imports if they previously were only type-only.
619 ▶       return ts.visitEachChild(sf, decoratorDownlevelVisitor, context);
620 │     };
621 │   };
```

1. **530〜555 行目：メンバーごとに振り分ける**

   プロパティ・getter・setter・メソッドはこの節の後半の `transformClassElement`、コンストラクタは同じく `transformConstructor`。543 行目、本体の無いコンストラクタ（オーバーロードの宣言）は飛ばします。
2. **563〜579 行目：ctorParameters を作る条件**

   クラスに Angular のデコレーターがあるか、どれかの引数に Angular のデコレーターがあるときです。記録の「Angular のクラスデコレーターが無い」では、`@Inject` のある `WithParamDeco` にだけ付きました。
3. **590〜597 行目：クラスのデコレーターはそのまま**

   592 行目で `classDecl.modifiers`（`@Injectable()` を含む）を変えずに渡すので、クラスの `@Component` などは TypeScript の `__decorate` で、読み込みと同時に実行されます。JIT はこの実行でコンポーネントの定義を作るので、書き下してはいけません（268〜269 行目、c241f63e8d2 でクラスの書き下しのコードを消した）。ところが 521 行目のコメントは今も「converts decorators on the class to annotations」と書いており、実装と食い違っています。
4. **606〜612 行目：入れ子のクラスも訪問する**

   608 行目の `shouldTransformClass` は、ngtsc が `jit: true` のクラスだけに絞るときに渡す関数です。クラスでなければ子を訪問するので、関数の中のクラスも書き下されます。

### メンバーと引数のデコレーターを外す

📄 `angular/packages/compiler-cli/src/ngtsc/transform/jit/src/downlevel_decorators_transform.ts` L407–424 （▶ の行: 410, 413, 418–419, 422, 424）

```ts
407 │     function transformClassElement(
408 │       element: ts.ClassElement,
409 │     ): [string | undefined, ts.ClassElement, ts.Decorator[]] {
410 ▶       element = ts.visitEachChild(element, decoratorDownlevelVisitor, context);
411 │       const decoratorsToKeep: ts.Decorator[] = [];
412 │       const toLower: ts.Decorator[] = [];
413 ▶       const decorators = host.getDecoratorsOfDeclaration(element) || [];
414 │       for (const decorator of decorators) {
415 │         // We only deal with concrete nodes in TypeScript sources, so we don't
416 │         // need to handle synthetically created decorators.
417 │         const decoratorNode = decorator.node! as ts.Decorator;
418 ▶         if (!isAngularDecorator(decorator, isCore)) {
419 ▶           decoratorsToKeep.push(decoratorNode);
420 │           continue;
421 │         }
422 ▶         toLower.push(decoratorNode);
423 │       }
424 ▶       if (!toLower.length) return [undefined, element, []];
```

📄 `angular/packages/compiler-cli/src/ngtsc/transform/jit/src/downlevel_decorators_transform.ts` L425–451 （▶ の行: 426, 429, 433, 437, 443–444, 450）

```ts
425 │ 
426 ▶       if (!element.name || !ts.isIdentifier(element.name)) {
427 │         // Method has a weird name, e.g.
428 │         //   [Symbol.foo]() {...}
429 ▶         diagnostics.push({
430 │           file: element.getSourceFile(),
431 │           start: element.getStart(),
432 │           length: element.getEnd() - element.getStart(),
433 ▶           messageText: `Cannot process decorators for class element with non-analyzable name.`,
434 │           category: ts.DiagnosticCategory.Error,
435 │           code: 0,
436 │         });
437 ▶         return [undefined, element, []];
438 │       }
439 │ 
440 │       const elementModifiers = ts.canHaveModifiers(element) ? ts.getModifiers(element) : undefined;
441 │       let modifiers: ts.NodeArray<ts.ModifierLike> | undefined;
442 │ 
443 ▶       if (decoratorsToKeep.length || elementModifiers?.length) {
444 ▶         modifiers = ts.setTextRange(
445 │           ts.factory.createNodeArray([...decoratorsToKeep, ...(elementModifiers || [])]),
446 │           (element as ts.HasModifiers).modifiers,
447 │         );
448 │       }
449 │ 
450 ▶       return [element.name.text, cloneClassElementWithModifiers(element, modifiers), toLower];
451 │     }
```

📄 `angular/packages/compiler-cli/src/ngtsc/transform/jit/src/downlevel_decorators_transform.ts` L312–339 （▶ の行: 319–320, 322, 324, 329, 332）

```ts
312 │   function createPropDecoratorsClassProperty(
313 │     diagnostics: ts.Diagnostic[],
314 │     properties: Map<string, ts.Decorator[]>,
315 │   ): ts.PropertyDeclaration {
316 │     //  `static propDecorators: {[key: string]: ` + {type: Function, args?:
317 │     //  any[]}[] + `} = {\n`);
318 │     const entries: ts.ObjectLiteralElementLike[] = [];
319 ▶     for (const [name, decorators] of properties.entries()) {
320 ▶       entries.push(
321 │         ts.factory.createPropertyAssignment(
322 ▶           name,
323 │           ts.factory.createArrayLiteralExpression(
324 ▶             decorators.map((deco) => extractMetadataFromSingleDecorator(deco, diagnostics)),
325 │           ),
326 │         ),
327 │       );
328 │     }
329 ▶     const initializer = ts.factory.createObjectLiteralExpression(entries, true);
330 │     const prop = ts.factory.createPropertyDeclaration(
331 │       [ts.factory.createToken(ts.SyntaxKind.StaticKeyword)],
332 ▶       'propDecorators',
333 │       undefined,
334 │       undefined,
335 │       initializer,
336 │     );
337 │     addJSDocTypeAnnotation(prop, `!Object<string, ${DECORATOR_INVOCATION_JSDOC_TYPE}>`);
338 │     return prop;
339 │   }
```

1. **413〜423 行目：Angular のデコレーターだけを外す**

   自作のデコレーターは 419 行目で残し、TypeScript の `__decorate` が実行します。外したものは 581〜583 行目で `propDecorators` にまとまります（319〜329 行目）。
2. **426〜437 行目：名前が識別子でなければ、診断を積んで何もしない**

   `@Input() ['a-b']` の `['a-b']` は計算されたプロパティ名なので、ここで診断を積み、デコレーターを付けたまま返します。JIT の入口では診断が捨てられ（1 節の 50 行目）、`@Input()` は TypeScript の `__decorate` で実行時に付きます。

📄 `angular/packages/compiler-cli/src/ngtsc/transform/jit/src/downlevel_decorators_transform.ts` L457–489 （▶ の行: 469, 475–476, 479, 481, 486, 488）

```ts
457 │     function transformConstructor(
458 │       ctor: ts.ConstructorDeclaration,
459 │     ): [ts.ConstructorDeclaration, ParameterDecorationInfo[]] {
460 │       ctor = ts.visitEachChild(ctor, decoratorDownlevelVisitor, context);
461 │ 
462 │       const newParameters: ts.ParameterDeclaration[] = [];
463 │       const oldParameters = ctor.parameters;
464 │       const parametersInfo: ParameterDecorationInfo[] = [];
465 │ 
466 │       for (const param of oldParameters) {
467 │         const decoratorsToKeep: ts.Decorator[] = [];
468 │         const paramInfo: ParameterDecorationInfo = {decorators: [], type: null};
469 ▶         const decorators = host.getDecoratorsOfDeclaration(param) || [];
470 │ 
471 │         for (const decorator of decorators) {
472 │           // We only deal with concrete nodes in TypeScript sources, so we don't
473 │           // need to handle synthetically created decorators.
474 │           const decoratorNode = decorator.node! as ts.Decorator;
475 ▶           if (!isAngularDecorator(decorator, isCore)) {
476 ▶             decoratorsToKeep.push(decoratorNode);
477 │             continue;
478 │           }
479 ▶           paramInfo!.decorators.push(decoratorNode);
480 │         }
481 ▶         if (param.type) {
482 │           // param has a type provided, e.g. "foo: Bar".
483 │           // The type will be emitted as a value expression in entityNameToExpression, which takes
484 │           // care not to emit anything for types that cannot be expressed as a value (e.g.
485 │           // interfaces).
486 ▶           paramInfo!.type = param.type;
487 │         }
488 ▶         parametersInfo.push(paramInfo);
489 │ 
```

📄 `angular/packages/compiler-cli/src/ngtsc/transform/jit/src/downlevel_decorators_transform.ts` L490–516 （▶ の行: 490, 494–495, 498, 500, 509, 515）

```ts
490 ▶         // Must pass 'undefined' to avoid emitting decorator metadata.
491 │         let modifiers: ts.ModifierLike[] | undefined;
492 │         const paramModifiers = ts.getModifiers(param);
493 │ 
494 ▶         if (decoratorsToKeep.length || paramModifiers?.length) {
495 ▶           modifiers = [...decoratorsToKeep, ...(paramModifiers || [])];
496 │         }
497 │ 
498 ▶         const newParam = ts.factory.updateParameterDeclaration(
499 │           param,
500 ▶           modifiers,
501 │           param.dotDotDotToken,
502 │           param.name,
503 │           param.questionToken,
504 │           param.type,
505 │           param.initializer,
506 │         );
507 │         newParameters.push(newParam);
508 │       }
509 ▶       const updated = ts.factory.updateConstructorDeclaration(
510 │         ctor,
511 │         ts.getModifiers(ctor),
512 │         newParameters,
513 │         ctor.body,
514 │       );
515 ▶       return [updated, parametersInfo];
516 │     }
```

引数も同じで、Angular のデコレーターは 479 行目で `paramInfo` に、ほかは 476 行目で残します。486 行目の型は 2・3 節で値になります。490 行目のコメント「'undefined' を渡してデコレーターのメタデータを出さない」のとおり、Angular のデコレーターを外した引数は `emitDecoratorMetadata` の対象から外れます。

## 5. 読み手：ReflectionCapabilities

📄 `angular/packages/core/src/reflection/reflection_capabilities.ts` L136–149 （▶ の行: 137–139, 142–145）

```ts
136 │ 
137 ▶     // API of tsickle for lowering decorators to properties on the class.
138 ▶     const tsickleCtorParams = (<any>type).ctorParameters;
139 ▶     if (tsickleCtorParams && tsickleCtorParams !== parentCtor.ctorParameters) {
140 │       // Newer tsickle uses a function closure
141 │       // Retain the non-function case for compatibility with older tsickle
142 ▶       const ctorParameters =
143 ▶         typeof tsickleCtorParams === 'function' ? tsickleCtorParams() : tsickleCtorParams;
144 ▶       const paramTypes = ctorParameters.map((ctorParam: any) => ctorParam && ctorParam.type);
145 ▶       const paramAnnotations = ctorParameters.map(
146 │         (ctorParam: any) => ctorParam && convertTsickleDecoratorIntoMetadata(ctorParam.decorators),
147 │       );
148 │       return this._zipTypesAndAnnotations(paramTypes, paramAnnotations);
149 │     }
```

📄 `angular/packages/core/src/reflection/reflection_capabilities.ts` L226–243 （▶ の行: 227, 229–230, 234–235, 237, 241–242）

```ts
226 │ 
227 ▶     // API of tsickle for lowering decorators to properties on the class.
228 │     if (
229 ▶       (<any>typeOrFunc).propDecorators &&
230 ▶       (<any>typeOrFunc).propDecorators !== parentCtor.propDecorators
231 │     ) {
232 │       const propDecorators = (<any>typeOrFunc).propDecorators;
233 │       const propMetadata = <{[key: string]: any[]}>{};
234 ▶       Object.keys(propDecorators).forEach((prop) => {
235 ▶         propMetadata[prop] = convertTsickleDecoratorIntoMetadata(propDecorators[prop]);
236 │       });
237 ▶       return propMetadata;
238 │     }
239 │ 
240 │     // API for metadata created by invoking the decorators.
241 ▶     if (Object.hasOwn(typeOrFunc, PROP_METADATA)) {
242 ▶       return (typeOrFunc as any)[PROP_METADATA];
243 │     }
```

JIT のコンパイラ（`compileInjectable`・`compileComponent` など）は、この 2 つでクラスのメタデータを読みます。142〜143 行目、`ctorParameters` が関数なら**このとき**呼ぶので、3 節の警告の ReferenceError はここで起きます。228〜238 行目、`propDecorators` があれば**それだけ**を返し、241〜243 行目の `PROP_METADATA`（実行時に `@Input()` などが付けたメタデータ）は読みません。

> [!WARNING]
> **ハマりどころ**
>
> 4 節の後半の `['a-b']` と普通の `@Input() plain` が同じクラスにあると、`plain` は `propDecorators` に、`a-b` は `PROP_METADATA` に分かれ、228〜238 行目が前者だけを返します。記録の「名前が識別子でないメンバー」では `propMetadata()` のキーが `["plain"]` だけで、入力 `a-b` が消えました。`['a-b']` だけのクラス（「比べる」）では `propDecorators` が作られないので `["a-b"]` が見えます。ngtsc（AOT）は文字列の名前の入力を扱えるので、JIT だけの穴です。

## 6. デモ：引数の型とデコレーターを切り替える

> **🧪 記録：@angular/compiler-cli 22.2.7 の constructorParametersDownlevelTransform**
>
> 記録のスクリプト rec-ch10.mjs が、普通の `ts.Program` の emit の before に `constructorParametersDownlevelTransform(program)`（中身は 1 節の `angularJitApplicationTransform`）を入れて .js を書き出し、その .js を Node で読み込んで @angular/core 22.2.7 の `ɵReflectionCapabilities` に `parameters()`・`propMetadata()` を聞きました。dep.ts は全場面で共通です（`Dep`・`Other`・`IDep`・default の `DefaultDep`・`Kind`・const enum の `CKind`）。22.2.7 の bundle のこの変換は、8576f161ae4 のソースと同じ処理でした。
>
> 224 行目で型の名前を entityNameToExpression に渡す。369〜375 行目で ns.Other を値の式にし、380〜394 行目で import の名前で参照する。Later は Svc より後ろで宣言されるが、ctorParameters が関数なので読み出しのときには定義済み。
>
> ▶ [このデモはサイトで動かせます](https://angular-deep-dive-cyan.vercel.app/chapter/trx-jit-downlevel)

📄 `記録のスクリプト rec-ch10.mjs`

```js
// 第 10 回の記録：普通の ts.Program の emit の before に、npm の @angular/compiler-cli が export する
// constructorParametersDownlevelTransform（= angularJitApplicationTransform。CLI の JIT のビルドが使う）を入れ、書き出された .js を取る。
// さらに書き出された .js を Node で読み込み、@angular/core の ɵReflectionCapabilities（JIT の DI が使う読み手）で
// parameters()・propMetadata() を呼んだ結果も書き留める。
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { cli, tsEmit, makeDir, removeDir, writeData, SITE, readSelf } from './lib.mjs';

const DEP = `export class Dep {}
export class Other {}
export interface IDep { x: number }
export default class DefaultDep {}
export enum Kind { A, B }
export const enum CKind { A, B }
`;

async function runtime(out, className) {
  const dir = makeDir();
  try {
    for (const [name, text] of out) {
      const fixed = text.replace(/from '(\.\/[^']+)'/g, "from '$1.mjs'");
      fs.writeFileSync(path.join(dir, name.replace(/\.js$/, '.mjs')), fixed);
    }
    // 作業場所の node_modules（共用の _pkg）から @angular/core を読む
    fs.writeFileSync(path.join(dir, 'core.mjs'), "export * from '@angular/core';\n");
    const { ɵReflectionCapabilities } = await import(pathToFileURL(path.join(dir, 'core.mjs')).href);
    const mod = await import(pathToFileURL(path.join(dir, 'demo.mjs')).href);
    const rc = new ɵReflectionCapabilities();
    const cls = mod[className];
    const lines = [];
    try {
      const params = rc.parameters(cls);
      lines.push('parameters(' + className + ') = [');
      const show = (x) =>
        typeof x === 'function' ? x.name || '(無名)'
        : x && x.ngMetadataName ? '@' + x.ngMetadataName + (x.token ? '(' + String(x.token) + ')' : '')
        : x && typeof x === 'object' ? 'enum のオブジェクト ' + JSON.stringify(x)
        : String(x);
      for (const p of params) lines.push('  [' + p.map(show).join(', ') + ']');
      lines.push(']');
    } catch (e) {
      lines.push('parameters(' + className + ') で例外: ' + e.constructor.name + ': ' + e.message);
    }
    const props = rc.propMetadata(cls);
    lines.push('propMetadata(' + className + ') のキー = [' + Object.keys(props).map((k) => JSON.stringify(k)).join(', ') + ']');
    return lines.join('\n');
  } finally {
    removeDir(dir);
  }
}

const S = [];
async function add(group, key, label, source, note, className = 'Svc') {
  const r = tsEmit({ 'demo.ts': source, 'dep.ts': DEP }, (program) => [cli.constructorParametersDownlevelTransform(program)]);
  const blocks = [
    { title: '入力 demo.ts', text: source, start: 1 },
    { title: '書き出された demo.js', text: r.out.get('demo.js') },
    { title: 'Node で読み込んで ɵReflectionCapabilities に聞いた結果', text: await runtime(r.out, className) },
  ];
  S.push({ group, key, label, note, blocks });
}

await add('引数の型', 'classes', 'クラス・default import・名前空間・あとで宣言するクラス', `import {Injectable} from '@angular/core';
import {Dep} from './dep';
import DefaultDep from './dep';
import * as ns from './dep';

@Injectable()
export class Svc {
  constructor(a: Dep, b: DefaultDep, c: ns.Other, d: Later) {}
}

@Injectable()
export class Later {}
`, '224 行目で型の名前を entityNameToExpression に渡す。369〜375 行目で ns.Other を値の式にし、380〜394 行目で import の名前で参照する。Later は Svc より後ろで宣言されるが、ctorParameters が関数なので読み出しのときには定義済み。');
await add('引数の型', 'nonValue', 'interface・型の別名・const enum・型なし', `import {Injectable, Inject} from '@angular/core';
import {IDep, Kind, CKind} from './dep';
type Alias = {x: number};

@Injectable()
export class Svc {
  constructor(@Inject('a') a: IDep, @Inject('b') b: Alias, c: Kind, @Inject('d') d: CKind, e: any, f) {}
}
`, '359〜366 行目、値でない記号は undefined。251 行目のとおり普通の enum は値、const enum は値でない。any は 233 行目の default で undefined、型の注釈が無く decorator も無い f は 117〜119 行目で null。');
await add('引数の型', 'builtin', '組み込みの型（string・配列・関数・Map<…>）', `import {Injectable, Inject} from '@angular/core';
import {Dep} from './dep';

@Injectable()
export class Svc {
  constructor(@Inject('s') s: string, @Inject('n') n: 1 | 2, @Inject('l') l: 'x', @Inject('a') a: Dep[], @Inject('t') t: [Dep], @Inject('f') f: () => void, @Inject('m') m: Map<string, Dep>) {}
}
`, '196〜220 行目。リテラルの型は 197〜200 行目で元の型に寄せる（1 | 2 は 2 つの型の union なので 229〜231 行目で undefined）。Map<string, Dep> は 222〜224 行目で型引数を捨てて Map。');
await add('引数の型', 'union', 'Dep | null と Dep | undefined', `import {Injectable, Optional} from '@angular/core';
import {Dep} from './dep';

@Injectable()
export class Svc {
  constructor(@Optional() a: Dep | null, @Optional() b: Dep | undefined) {}
}
`, '226〜228 行目は null のリテラルの型だけを除く。undefined はキーワードの型なので残り、2 つの union として undefined になる（AOT の reflection/src/typescript.ts:101〜104 のコメントも「Foo|undefined は扱わない」と書く）。');

await add('型だけの import', 'typeOnly', 'import type { Dep }', `import {Injectable} from '@angular/core';
import type {Dep} from './dep';

@Injectable()
export class Svc {
  constructor(dep: Dep) {}
}
`, '244〜252 行目は別名を外した先（クラス Dep）を見るので「値」と判定し、380〜394 行目で import の名前 Dep を返す。ところが import type の宣言は TypeScript が必ず消すので、.js には Dep の import が無い。読み出すと ReferenceError。');
await add('型だけの import', 'typeOnlyElem', 'import { type Dep }', `import {Injectable} from '@angular/core';
import {type Dep, Other} from './dep';

@Injectable()
export class Svc {
  constructor(dep: Dep, other: Other) {}
}
`, '要素の type も同じ。Other は残り、Dep だけが消える。');
await add('型だけの import', 'normal', '比べる：import { Dep }（型の位置だけで使う）', `import {Injectable} from '@angular/core';
import {Dep} from './dep';

@Injectable()
export class Svc {
  constructor(dep: Dep) {}
}
`, '381 行目で import の要素を「参照あり」にするので、型の位置でしか使っていない import も .js に残る。');

await add('デコレーター', 'params', '引数のデコレーター（@Inject・@Optional・@Self・自作）', `import {Injectable, Inject, Optional, Self, InjectionToken} from '@angular/core';
import {Dep} from './dep';

export const TOKEN = new InjectionToken<string>('token');
function Log(): ParameterDecorator { return () => {}; }

@Injectable()
export class Svc {
  constructor(@Inject(TOKEN) t: string, @Optional() @Self() d: Dep, @Log() l: Dep) {}
}
`, '471〜480 行目、Angular のデコレーターは ctorParameters の decorators へ、自作の @Log は 476 行目で引数に残す（TypeScript の __decorate / __param で実行される）。');
await add('デコレーター', 'members', 'メンバーのデコレーター（@Input・@HostListener・getter）', `import {Directive, Input, Output, EventEmitter, HostListener} from '@angular/core';

@Directive({selector: '[x]'})
export class Svc {
  @Input() name = '';
  @Output() changed = new EventEmitter<string>();
  @Input() set size(v: number) {}
  @HostListener('click', ['$event']) onClick(e: Event) {}
}
`, '530〜540 行目でメンバーごとに 407〜451 行目を呼び、581〜583 行目で propDecorators にまとめる。クラスの @Directive は残る（268〜269 行目）。');
await add('デコレーター', 'computedName', '名前が識別子でないメンバー（[\'a-b\']）', `import {Directive, Input} from '@angular/core';

@Directive({selector: '[x]'})
export class Svc {
  @Input() ['a-b'] = '';
  @Input() plain = 1;
}
`, '426〜437 行目、名前が識別子でなければ診断を積んでそのまま返すので、@Input は TypeScript の __decorate で実行時に付く。ところが jit/src/index.ts の 50 行目は診断の入れ物に [] を渡して捨て、core の propMetadata は propDecorators があるとそれだけを返すので、a-b の入力が消える。');
await add('デコレーター', 'computedOnly', '比べる：[\'a-b\'] だけ', `import {Directive, Input} from '@angular/core';

@Directive({selector: '[x]'})
export class Svc {
  @Input() ['a-b'] = '';
}
`, 'propDecorators が作られないので、core の propMetadata は __decorate が付けたメタデータ（PROP_METADATA）を読み、a-b が見える。');
await add('デコレーター', 'noClassDeco', 'Angular のクラスデコレーターが無い', `import {Inject} from '@angular/core';
import {Dep} from './dep';

export class Plain {
  constructor(a: Dep) {}
}

export class WithParamDeco {
  constructor(@Inject('x') a: Dep) {}
}
`, '567〜579 行目、クラスに Angular のデコレーターが無くても、引数にあれば ctorParameters を作る。Plain には作らない。', 'WithParamDeco');

writeData(`${SITE}/trx-jit-downlevel.data.ts`, '第 10 回の記録（手元の記録のスクリプト rec-ch10.mjs と共通部分 lib.mjs を走らせた出力）', {
  SCENES: S,
  RECORD_SCRIPT: readSelf(new URL(import.meta.url).pathname),
});
for (const s of S) console.log('=== ' + s.key + '\n' + s.blocks.slice(1).map((b) => b.text.split('\n').filter((l) => !/__decorate = |var c = |Reflect\.decorate|else for|return c > 3|__param = |return function \(target/.test(l)).join('\n')).join('\n# \n'));

```

## テストと直し方

- spec は transform/jit/test/downlevel\_decorators\_transform\_spec.ts（29 の it）。3 節は `should properly serialize constructor parameter with external qualified name type`（376 行目）・ `should properly downlevel constructor parameters with union type`（447 行目）・`should not capture constructor parameter types when not resolving to a value`（638 行目）・ `should capture a non-const enum used as a constructor type`（720 行目）・`should not generate invalid reference due to conflicting parameter name`（561 行目）、4 節の後半は `should create diagnostic if property name is non-serializable`（622 行目。spec は自分で診断の配列を渡すので、ここでは診断が見える）、4 節の前半は `should not downlevel non-Angular class decorators`（187 行目）が固めています。
- 型だけの import（`import type`・`{type X}`）の引数と、計算されたプロパティ名と普通の名前が混ざるクラスの it はありません。

📄 `ターミナル（8576f161ae4 の作業木で実行）`

```
cd <作業木>
pnpm bazel test //packages/compiler-cli/src/ngtsc/transform/jit/test:test \
  --nocache_test_results --test_output=all
```

📄 `出力（抜粋）`

```
==================== Test output for //packages/compiler-cli/src/ngtsc/transform/jit/test:test:
57 specs, 0 failures
//packages/compiler-cli/src/ngtsc/transform/jit/test:test                PASSED in 1.7s
（downlevel_decorators_transform_spec.ts の 29 と、initializer API の 2 つの spec の 28 を合わせた数。2026-12-04 に実行）
```

1. **型だけの import なら**

   `entityNameToExpression`（355〜400 行目）で、`symbol.declarations[0]` が `import type` の宣言の中か `isTypeOnly` の要素なら undefined を返します （AOT の type\_to\_value.ts と同じ判断）。spec は downlevel\_decorators\_transform\_spec.ts に「`import type` の型の引数は `type: undefined`」の it を足します。作業木でこの形に直し、it を 1 つ足して走らせた結果を下に載せます。直す前のソースでは、足した it だけが `{ type: Dep }` を出して落ちました。

   📄 `作業木で試した直し（downlevel_decorators_transform.ts）`

   ```
   @@ entityNameToExpression（376 行目の直後）
          const decl = symbol.declarations[0];
   +      // Type-only imports are always elided by TypeScript, so they cannot be referenced as values.
   +      if (isTypeOnlyImportDeclaration(decl)) {
   +        return undefined;
   +      }
   @@ ファイルの末尾の関数の前
   +function isTypeOnlyImportDeclaration(decl: ts.Declaration): boolean {
   +  if (ts.isImportSpecifier(decl)) {
   +    return decl.isTypeOnly || decl.parent.parent.phaseModifier === ts.SyntaxKind.TypeKeyword;
   +  }
   +  if (ts.isImportClause(decl)) {
   +    return decl.phaseModifier === ts.SyntaxKind.TypeKeyword;
   +  }
   +  if (ts.isNamespaceImport(decl)) {
   +    return decl.parent.phaseModifier === ts.SyntaxKind.TypeKeyword;
   +  }
   +  return false;
   +}
   ```

   📄 `足した it と結果`

   ```
   it('should not reference type-only imports in constructor parameters', () => {
     context.writeFile('/external.ts', `export class Dep {}`);
     const {output} = transform(`
        import {Injectable} from '@angular/core';
        import type {Dep} from './external';
        import {type Dep as Dep2} from './external';

        @Injectable()
        export class MyService {
          constructor(a: Dep, b: Dep2) {}
        }
      `);
     expect(diagnostics.length).toBe(0);
     expect(output).not.toContain('external');
     expect(output).toContain(dedent`
        MyService.ctorParameters = () => [
          { type: undefined },
          { type: undefined }
        ];
      `);
   });

   直す前：58 specs, 1 failure（出力は { type: Dep }・{ type: Dep2 }）
   直した後：58 specs, 0 failures
   ```
2. **計算されたプロパティ名なら**

   426〜437 行目で、名前が文字列リテラル（`ts.isStringLiteral`）か、文字列リテラルの計算された名前なら、その文字を `propDecorators` のキーにする形が考えられます（319〜327 行目の `createPropertyAssignment` は文字列のキーも書ける）。あわせて jit/src/index.ts の 50 行目の診断の配列を捨てないようにします。
3. **コメントなら**

   521 行目の「converts decorators on the class to annotations」を消します。

## 聞かれそうな質問

**Q. ctorParameters がアロー関数なのはなぜですか。**

引数の型のクラスがまだ宣言されていない（TDZ）ときでも、クラスの定義の時点では評価せず、DI が読む時点（reflection\_capabilities.ts:142〜143）まで遅らせるためです（147〜161 行目、jit/src/index.ts:26〜30）。

**Q. interface の型の引数はどうなりますか。**

`{ type: undefined }` になります（359〜366 行目で値でない記号は undefined、128 行目）。`@Inject` を付けなければ DI はトークンを知りません。

**Q. 型の位置でしか使っていない import が .js に残るのはなぜですか。**

381 行目で import の要素を emit resolver に「参照あり」と登録するからです（347 行目の `loadIsReferencedAliasDeclarationPatch`）。ただし `import type` は TypeScript が必ず消すので、この登録が効きません。

**Q. @Component もこの変換で書き下されますか。**

されません。592 行目でクラスの修飾子をそのまま渡すので、クラスのデコレーターは `__decorate` で読み込み時に実行されます。JIT はその実行で定義を作るからです（268〜269 行目）。

**Q. Dep | null と Dep | undefined で違うのはなぜですか。**

226〜228 行目は `null` のリテラルの型だけを除くからです。`undefined` はキーワードの型として残り、2 つの union は 231 行目で undefined になります。

## 読み終えて

- 書き下しはコンストラクタの引数とメンバーのデコレーターだけで、クラスのデコレーターは実行させます。
- 引数の型は TypeScript の emitDecoratorMetadata と同じ規則で値にし、値にならなければ undefined、型もデコレーターも無ければ null です。
- 型の位置でしか使わない import は emit resolver の上書きで残しますが、`import type` は残せず ReferenceError になります。
- JIT の入口は書き下しの診断を捨てるので、計算されたプロパティ名の入力が混ざると、黙って消えます。

---

← 前: [signal に debugName を自動で足す変換](09-trx-signal-debug-name.md)  
次: [signal の input・model・output・query を JIT で動かす変換](11-trx-jit-initializer.md) →
