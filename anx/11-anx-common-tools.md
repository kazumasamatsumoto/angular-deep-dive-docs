[目次](../README.md) › [デコレーターの解析の読み残し：@Component・@Directive・@NgModule・@Injectable の handler を行で埋める](README.md) › 第 11 回 / 全 12 回

# handler が共有する道具と診断：common/src

> common/src/util.ts・evaluation.ts・schema.ts・diagnostics.ts・metadata.ts：デコレーターと forwardRef の見分け方、enum と standalone の読み方（local の encapsulation を含む）、参照を出力の式にする道具、schemas、よく出る診断（値が静的でない・宣言の重複・provider の誤り・host directive の写像）の作り方、setClassMetadata の組み立て。

angular/angular · 読了 約 12 分 · 発展 · [サイトで読む（デモが動きます）](https://angular-deep-dive-cyan.vercel.app/chapter/anx-common-tools)

---

この章では、@Component・@Directive・@NgModule・@Injectable・@Pipe の handler が共有している道具箱 `annotations/common/src` を読みます。デコレーターを見分ける関数、引数を読む関数、`forwardRef` をほどく関数、参照を出力の式にする関数、そして「値が静的でない」「2 つの NgModule で宣言している」「providers のクラスに @Injectable が無い」といった よく出る診断がどこで、どんな文で作られるか。最後に `ɵsetClassMetadata` の中身を組む `extractClassMetadata` です。

読む対象は `packages/compiler-cli/src/ngtsc/annotations/common/src/` の `util.ts`・`evaluation.ts`・`diagnostics.ts`・`schema.ts`・`metadata.ts`・`factory.ts`・`references_registry.ts`・`jit_declaration_registry.ts` と、`annotations/index.ts` です。引用は 8576f161ae4（22.2.0-next.7）、記録は npm の @angular/compiler-cli 22.2.7 です。この 2 つは `metadata.ts` だけが違います（7 節の終わり）。DI の道具（`di.ts`・`injectable_registry.ts`）は[第 10 回](10-anx-injectable-pipe.md)で読みます。

1. [1. @Component を読む](01-anx-component-analyze.md)
2. [2. コンポーネントを解決して書き出す](02-anx-component-resolve.md)
3. [3. templateUrl と styleUrls を読む](03-anx-component-resources.md)
4. [4. @Directive の共通の解析（1）](04-anx-directive-shared-host.md)
5. [5. @Directive の共通の解析（2）](05-anx-directive-shared-io.md)
6. [6. 関数で書く API を見つける](06-anx-signal-apis.md)
7. [7. DirectiveDecoratorHandler の残り](07-anx-directive-handler-rest.md)
8. [8. @NgModule を読む](08-anx-ngmodule-analyze.md)
9. [9. NgModule を解決して書き出す](09-anx-ngmodule-resolve.md)
10. [10. @Injectable と @Pipe と @Service](10-anx-injectable-pipe.md)
11. **11. handler が共有する道具と診断**（この章）
12. [12. spec と issue](12-anx-tests-issues.md)

> [!TIP]
> **新卒エンジニアへ**
>
> handler の中では、デコレーターの引数を `PartialEvaluator`（TypeScript の式を、実行せずに分かる範囲で値にする評価器。[静的な評価の章](../ngtsc/05-ngtsc-partial-evaluator.md)）で読みます。評価の結果は文字列や数のほか、`Reference`（宣言への参照）、`EnumValue`、分からなかったしるしの `DynamicValue` などです。この章の道具の多くは、この結果の型を確かめて、違えば診断を作るものです。

## 1. 入口と、デコレーターを見分ける道具

📄 `angular/packages/compiler-cli/src/ngtsc/annotations/index.ts` L23–48 （▶ の行: 23, 30, 46–48）

```ts
23 ▶ export {ComponentDecoratorHandler} from './component';
24 │ export {
25 │   extractTemplate,
26 │   ExternalTemplateDeclaration,
27 │   InlineTemplateDeclaration,
28 │ } from './component/src/resources';
29 │ export {
30 ▶   DirectiveDecoratorHandler,
31 │   InitializerApiFunction,
32 │   INPUT_INITIALIZER_FN,
33 │   MODEL_INITIALIZER_FN,
34 │   OUTPUT_INITIALIZER_FNS,
35 │   QUERY_INITIALIZER_FNS,
36 │   queryDecoratorNames,
37 │   QueryFunctionName,
38 │   tryParseInitializerApi,
39 │   tryParseInitializerBasedOutput,
40 │   tryParseSignalInputMapping,
41 │   tryParseSignalModelMapping,
42 │   tryParseSignalQueryFromInitializer,
43 │   extractDecoratorQueryMetadata,
44 │   parseDecoratorInputTransformFunction,
45 │ } from './directive';
46 ▶ export {NgModuleDecoratorHandler} from './ng_module';
47 ▶ export {InjectableDecoratorHandler} from './src/injectable';
48 ▶ export {PipeDecoratorHandler} from './src/pipe';
```

`annotations/index.ts` は、ngtsc のほかの部分（`NgCompiler` や言語サービス）に見せる名前の一覧です。23〜48 行目の handler は `ComponentDecoratorHandler`・`DirectiveDecoratorHandler`・`NgModuleDecoratorHandler`・`InjectableDecoratorHandler`・`PipeDecoratorHandler` の 5 つで、`@Service` の `ServiceDecoratorHandler` はここにありません。`NgCompiler`（core/src/compiler.ts）は `'../../annotations/src/service'` から直接 import しています。

📄 `angular/packages/compiler-cli/src/ngtsc/annotations/common/src/util.ts` L111–137 （▶ の行: 122–123, 134–135）

````ts
111 │ /**
112 │  * This function is used for verifying that a given reference is declared
113 │  * inside `@angular/core` and corresponds to the given symbol name.
114 │  *
115 │  * In some cases, due to the compiler face duplicating many symbols as
116 │  * an independent bridge between core and the compiler, the dts bundler may
117 │  * decide to alias declarations in the `.d.ts`, to avoid conflicts.
118 │  *
119 │  * e.g.
120 │  *
121 │  * ```
122 ▶  * declare enum ViewEncapsulation {} // from the facade
123 ▶  * declare enum ViewEncapsulation$1 {} // the real one exported to users.
124 │  * ```
125 │  *
126 │  * This function accounts for such potential re-namings.
127 │  */
128 │ export function isAngularCoreReferenceWithPotentialAliasing(
129 │   reference: Reference,
130 │   symbolName: string,
131 │   isCore: boolean,
132 │ ): boolean {
133 │   return (
134 ▶     (reference.ownedByModuleGuess === CORE_MODULE || isCore) &&
135 ▶     reference.debugName?.replace(/\$\d+$/, '') === symbolName
136 │   );
137 │ }
````

評価の結果が `@angular/core` の特定の名前か（たとえば `forwardRef`・`ViewEncapsulation`）を確かめる関数です。134 行目、参照の持ち主のモジュールの推測（`ownedByModuleGuess`）が `@angular/core` であることと、135 行目、参照の名前から末尾の `$1` のような番号を取り除いたものが一致すること。122〜123 行目のコメントのとおり、@angular/core の .d.ts を 1 つにまとめる道具が、同じ名前の宣言を `ViewEncapsulation$1` のように改名することがあるためです。

📄 `angular/packages/compiler-cli/src/ngtsc/annotations/common/src/util.ts` L156–181 （▶ の行: 162–163, 166, 177–178）

```ts
156 │ export function getAngularDecorators(
157 │   decorators: Decorator[],
158 │   names: readonly string[],
159 │   isCore: boolean,
160 │ ) {
161 │   return decorators.filter((decorator) => {
162 ▶     const name = isCore ? decorator.name : decorator.import?.name;
163 ▶     if (name === undefined || !names.includes(name)) {
164 │       return false;
165 │     }
166 ▶     return isCore || isAngularCore(decorator);
167 │   });
168 │ }
169 │ 
170 │ /**
171 │  * Unwrap a `ts.Expression`, removing outer type-casts or parentheses until the expression is in its
172 │  * lowest level form.
173 │  *
174 │  * For example, the expression "(foo as Type)" unwraps to "foo".
175 │  */
176 │ export function unwrapExpression(node: ts.Expression): ts.Expression {
177 ▶   while (ts.isAsExpression(node) || ts.isParenthesizedExpression(node)) {
178 ▶     node = node.expression;
179 │   }
180 │   return node;
181 │ }
```

`getAngularDecorators` は複数の名前のどれかに当たる Angular のデコレーターを全部返します（1 つだけを探す `findAngularDecorator` と `isAngularDecorator` は [@Directive の handler の章](../ngtsc/09-ngtsc-directive-handler.md)の 1 節）。162 行目、比べる名前は import したときの元の名前で、手元の別名ではありません。176〜181 行目の `unwrapExpression` は、`(x as T)` や `((x))` の外側の型の書き換えと括弧を剥がします。`@Component(({...}) as any)` と書いても中のオブジェクトのリテラルが読めるのは、handler が先にこれを呼ぶからです。

📄 `angular/packages/compiler-cli/src/ngtsc/annotations/common/src/references_registry.ts` L12–29 （▶ の行: 21, 27–28）

```ts
12 │ /**
13 │  * Implement this interface if you want DecoratorHandlers to register
14 │  * references that they find in their analysis of the code.
15 │  */
16 │ export interface ReferencesRegistry {
17 │   /**
18 │    * Register one or more references in the registry.
19 │    * @param references A collection of references to register.
20 │    */
21 ▶   add(source: DeclarationNode, ...references: Reference<DeclarationNode>[]): void;
22 │ }
23 │ 
24 │ /**
25 │  * This registry does nothing.
26 │  */
27 ▶ export class NoopReferencesRegistry implements ReferencesRegistry {
28 ▶   add(source: DeclarationNode, ...references: Reference<DeclarationNode>[]): void {}
29 │ }
```

📄 `angular/packages/compiler-cli/src/ngtsc/annotations/common/src/jit_declaration_registry.ts` L9–17 （▶ の行: 15–16）

```ts
 9 │ import {ClassDeclaration} from '../../../reflection';
10 │ 
11 │ /**
12 │  * Registry that keeps track of Angular declarations that are explicitly
13 │  * marked for JIT compilation and are skipping compilation by trait handlers.
14 │  */
15 ▶ export class JitDeclarationRegistry {
16 ▶   jitDeclarations = new Set<ClassDeclaration>();
17 │ }
```

handler が共有する小さな登録簿が 2 つあります。`ReferencesRegistry` は「このクラスがこの参照を使っている」を集める口（21 行目）で、NgModule の `exports` などが `add` します。`NgCompiler` は flat module（ライブラリの入口を 1 つのファイルにまとめる option）のときだけ 中身を記録する実装を使い、それ以外は 27〜28 行目の、何もしない `NoopReferencesRegistry` を渡します。`JitDeclarationRegistry` は `jit: true` を付けたクラスを入れておく `Set` だけのクラスです（16 行目。使う側は[第 7 回](07-anx-directive-handler-rest.md)のデモの「jit: true」）。

## 2. デコレーターの引数を読む道具

📄 `angular/packages/compiler-cli/src/ngtsc/annotations/common/src/evaluation.ts` L97–123 （▶ の行: 101, 104, 106, 111, 113, 115, 121）

```ts
 97 │ export function resolveLiteral(
 98 │   decorator: Decorator,
 99 │   literalCache: Map<Decorator, ts.ObjectLiteralExpression>,
100 │ ): ts.ObjectLiteralExpression {
101 ▶   if (literalCache.has(decorator)) {
102 │     return literalCache.get(decorator)!;
103 │   }
104 ▶   if (decorator.args === null || decorator.args.length !== 1) {
105 │     throw new FatalDiagnosticError(
106 ▶       ErrorCode.DECORATOR_ARITY_WRONG,
107 │       decorator.node,
108 │       `Incorrect number of arguments to @${decorator.name} decorator`,
109 │     );
110 │   }
111 ▶   const meta = unwrapExpression(decorator.args[0]);
112 │ 
113 ▶   if (!ts.isObjectLiteralExpression(meta)) {
114 │     throw new FatalDiagnosticError(
115 ▶       ErrorCode.DECORATOR_ARG_NOT_LITERAL,
116 │       meta,
117 │       `Decorator argument must be literal.`,
118 │     );
119 │   }
120 │ 
121 ▶   literalCache.set(decorator, meta);
122 │   return meta;
123 │ }
```

`resolveLiteral` は、引数が 1 つでなければ 104〜110 行目で `DECORATOR_ARITY_WRONG`（NG1002）、111 行目で `unwrapExpression` したあとオブジェクトのリテラルでなければ 113〜119 行目で `DECORATOR_ARG_NOT_LITERAL`（NG1001）を投げます。101 行目と 121 行目でデコレーターごとに結果を覚えます。呼ぶのはコンポーネントの handler の preanalyze（テンプレートやスタイルを先読みする段）だけで、先読みのできない `NgtscProgram` の記録では、NG1001 の文は shared.ts の「`@Component argument must be an object literal`」のほうが出ました（デモの「引数の形」）。

📄 `angular/packages/compiler-cli/src/ngtsc/annotations/common/src/util.ts` L538–559 （▶ の行: 543–544, 547, 551, 553, 556）

```ts
538 │ export function parseStandaloneOption(
539 │   decorator: Readonly<Decorator | null>,
540 │   evaluator: PartialEvaluator,
541 │   implicitStandaloneValue: boolean,
542 │ ): boolean {
543 ▶   if (decorator === null || decorator.args === null || decorator.args.length !== 1) {
544 ▶     return implicitStandaloneValue;
545 │   }
546 │   const meta = unwrapExpression(decorator.args[0]);
547 ▶   if (!ts.isObjectLiteralExpression(meta)) {
548 │     return implicitStandaloneValue;
549 │   }
550 │   const obj = reflectObjectLiteral(meta);
551 ▶   if (obj.has('standalone')) {
552 │     const expr = obj.get('standalone')!;
553 ▶     const resolved = evaluator.evaluate(expr);
554 │     // If the value is not a boolean, default to true so that it falls through to the main analysis
555 │     // phase which will report a proper diagnostic.
556 ▶     return typeof resolved === 'boolean' ? resolved : true;
557 │   }
558 │   return implicitStandaloneValue;
559 │ }
```

`parseStandaloneOption` は、ほかの handler が「このクラスは standalone か」を先に知りたいときに使う軽い読み方です。543〜549 行目、引数が無いかリテラルでなければ `implicitStandaloneValue`（`standalone` を書かないときの既定。今は `true`）を返します。556 行目、値が真偽値でなければ `true` を返して先に進め、本当の解析（shared.ts）で診断を出させます。デモの `standalone: 'yes'` は 「standalone flag must be a boolean / Value is of type 'string'」の NG1010 になりました。

📄 `angular/packages/compiler-cli/src/ngtsc/annotations/common/src/evaluation.ts` L20–45 （▶ の行: 30, 32–33, 35, 37, 40）

```ts
20 │ export function resolveEnumValue(
21 │   evaluator: PartialEvaluator,
22 │   metadata: Map<string, ts.Expression>,
23 │   field: string,
24 │   enumSymbolName: string,
25 │   isCore: boolean,
26 │ ): number | null {
27 │   let resolved: number | null = null;
28 │   if (metadata.has(field)) {
29 │     const expr = metadata.get(field)!;
30 ▶     const value = evaluator.evaluate(expr) as any;
31 │     if (
32 ▶       value instanceof EnumValue &&
33 ▶       isAngularCoreReferenceWithPotentialAliasing(value.enumRef, enumSymbolName, isCore)
34 │     ) {
35 ▶       resolved = value.resolved as number;
36 │     } else {
37 ▶       throw createValueHasWrongTypeError(
38 │         expr,
39 │         value,
40 ▶         `${field} must be a member of ${enumSymbolName} enum from @angular/core`,
41 │       );
42 │     }
43 │   }
44 │   return resolved;
45 │ }
```

`encapsulation` と `changeDetection` は `resolveEnumValue` で読みます。30 行目で評価し、32〜33 行目、`EnumValue` で、しかも @angular/core の指定の enum（1 節の改名を許す比べ方）のものなら 35 行目でその数を取ります。それ以外は 37〜41 行目で NG1010 です。`2 as ViewEncapsulation` のように数を書くと、型の上では通っても「Value is of type 'number'」で落ちます。

📄 `angular/packages/compiler-cli/src/ngtsc/annotations/common/src/evaluation.ts` L47–77 （▶ の行: 51, 59, 61, 66, 70–71, 76）

```ts
47 │ /**
48 │  * Resolves a EncapsulationEnum expression locally on best effort without having to calculate the
49 │  * reference. This suites local compilation mode where each file is compiled individually.
50 │  *
51 ▶  * The static analysis is still needed in local compilation mode since the value of this enum will
52 │  * be used later to decide the generated code for styles.
53 │  */
54 │ export function resolveEncapsulationEnumValueLocally(expr?: ts.Expression): number | null {
55 │   if (!expr) {
56 │     return null;
57 │   }
58 │ 
59 ▶   const exprText = expr.getText().trim();
60 │ 
61 ▶   for (const key in ViewEncapsulation) {
62 │     if (!Number.isNaN(Number(key))) {
63 │       continue;
64 │     }
65 │ 
66 ▶     const suffix = `ViewEncapsulation.${key}`;
67 │ 
68 │     // Check whether the enum is imported by name or used by import namespace (e.g.,
69 │     // core.ViewEncapsulation.None)
70 ▶     if (exprText === suffix || exprText.endsWith(`.${suffix}`)) {
71 ▶       const ans = Number(ViewEncapsulation[key]);
72 │       return ans;
73 │     }
74 │   }
75 │ 
76 ▶   return null;
77 │ }
```

`experimental-local`（ファイルを 1 つずつ見るコンパイル）では、`ViewEncapsulation` の import 先を解決しないので、コンポーネントの handler は `resolveEnumValue` の代わりにこの関数を呼びます。59 行目で式を**文字列**にし、61〜74 行目で compiler の `ViewEncapsulation` の名前ごとに、70 行目「`ViewEncapsulation.名前` と同じか、`.ViewEncapsulation.名前` で終わるか」を比べます。当たらなければ 76 行目で `null`、呼ぶ側はそれを `Emulated` に読み替えます。

> [!WARNING]
> **ハマりどころ**
>
> 文字列で比べるので、`import {ViewEncapsulation as VE}` と別名で import して `encapsulation: VE.ShadowDom` と書くと当たりません。22.2.7 の記録では、full では ɵcmp に `encapsulation: 3`（ShadowDom）が出たのに、experimental-local では `encapsulation` の欄が無く、スタイルが `p[_ngcontent-%COMP%]`（Emulated の形）になりました。診断はどちらも 0 件です。名前空間の `core.ViewEncapsulation.ShadowDom` は 70 行目の後半に当たって `3` になりました（デモの「experimental-local」の組）。この関数は 2023-09-20 の f91f222b55f で入り、spec（test/ngtsc/local\_compilation\_spec.ts の :900・:923・:947・:968 の 4 つの it）はどれも `ViewEncapsulation.X` をそのまま書いた形です。

## 3. forwardRef をほどく 2 つの道と、resolver をつなぐ

📄 `angular/packages/compiler-cli/src/ngtsc/annotations/common/src/util.ts` L183–205 （▶ の行: 185, 191, 193, 197, 200, 203）

```ts
183 │ function expandForwardRef(arg: ts.Expression): ts.Expression | null {
184 │   arg = unwrapExpression(arg);
185 ▶   if (!ts.isArrowFunction(arg) && !ts.isFunctionExpression(arg)) {
186 │     return null;
187 │   }
188 │ 
189 │   const body = arg.body;
190 │   // Either the body is a ts.Expression directly, or a block with a single return statement.
191 ▶   if (ts.isBlock(body)) {
192 │     // Block body - look for a single return statement.
193 ▶     if (body.statements.length !== 1) {
194 │       return null;
195 │     }
196 │     const stmt = body.statements[0];
197 ▶     if (!ts.isReturnStatement(stmt) || stmt.expression === undefined) {
198 │       return null;
199 │     }
200 ▶     return stmt.expression;
201 │   } else {
202 │     // Shorthand body - return as an expression.
203 ▶     return body;
204 │   }
205 │ }
```

📄 `angular/packages/compiler-cli/src/ngtsc/annotations/common/src/util.ts` L216–243 （▶ の行: 221, 225–226, 232, 237–238）

```ts
216 │ export function tryUnwrapForwardRef(
217 │   node: ts.Expression,
218 │   reflector: ReflectionHost,
219 │ ): ts.Expression | null {
220 │   node = unwrapExpression(node);
221 ▶   if (!ts.isCallExpression(node) || node.arguments.length !== 1) {
222 │     return null;
223 │   }
224 │ 
225 ▶   const fn = ts.isPropertyAccessExpression(node.expression)
226 ▶     ? node.expression.name
227 │     : node.expression;
228 │   if (!ts.isIdentifier(fn)) {
229 │     return null;
230 │   }
231 │ 
232 ▶   const expr = expandForwardRef(node.arguments[0]);
233 │   if (expr === null) {
234 │     return null;
235 │   }
236 │ 
237 ▶   const imp = reflector.getImportOfIdentifier(fn);
238 ▶   if (imp === null || imp.from !== '@angular/core' || imp.name !== 'forwardRef') {
239 │     return null;
240 │   }
241 │ 
242 │   return expr;
243 │ }
```

`expandForwardRef` は `forwardRef` の引数の関数から中身の式を取り出します。185 行目、アロー関数か `function` 式だけ。191〜200 行目、本体が `{ ... }` なら文がちょうど 1 つの `return` のときだけ、203 行目、`() => X` の形なら `X` です。評価器の中で使う `createForwardRefResolver`（[forwardRef の章](../standalone/05-standalone-forward-ref.md)の 2 節）もこれを呼びます。

もう 1 つの道 `tryUnwrapForwardRef` は、評価器を通さず**構文だけ**で判定します。221 行目、引数 1 つの呼び出しで、225〜227 行目、`core.forwardRef(...)` なら右側の名前を取り、237〜238 行目、その名前の import が @angular/core の `forwardRef` かを確かめます。値が要らない場所（declaration-only の .d.ts の組み立て。[第 9 回](09-anx-ngmodule-resolve.md)）で使います。

📄 `angular/packages/compiler-cli/src/ngtsc/annotations/common/src/util.ts` L270–284 （▶ の行: 276–279, 282）

```ts
270 │ /**
271 │  * Combines an array of resolver functions into a one.
272 │  * @param resolvers Resolvers to be combined.
273 │  */
274 │ export function combineResolvers(resolvers: ForeignFunctionResolver[]): ForeignFunctionResolver {
275 │   return (fn, callExpr, resolve, unresolvable) => {
276 ▶     for (const resolver of resolvers) {
277 ▶       const resolved = resolver(fn, callExpr, resolve, unresolvable);
278 ▶       if (resolved !== unresolvable) {
279 ▶         return resolved;
280 │       }
281 │     }
282 ▶     return unresolvable;
283 │   };
284 │ }
```

`combineResolvers` は、評価器が「中身の分からない関数の呼び出し」に出会ったときに相談する resolver を順に試し、最初に `unresolvable` 以外を返したものを使います。NgModule の imports では `ModuleWithProviders` の resolver と `forwardRef` の resolver をこれでつなぎます（[第 8 回](08-anx-ngmodule-analyze.md)）。

## 4. 参照を出力の式にする・providers を調べる

📄 `angular/packages/compiler-cli/src/ngtsc/annotations/common/src/util.ts` L51–83 （▶ の行: 63, 65–67, 72, 76, 78）

```ts
51 │ /**
52 │  * Convert a `TypeValueReference` to an `Expression` which refers to the type as a value.
53 │  *
54 │  * Local references are converted to a `WrappedNodeExpr` of the TypeScript expression, and non-local
55 │  * references are converted to an `ExternalExpr`. Note that this is only valid in the context of the
56 │  * file in which the `TypeValueReference` originated.
57 │  */
58 │ export function valueReferenceToExpression(
59 │   valueRef: LocalTypeValueReference | ImportedTypeValueReference,
60 │ ): Expression;
61 │ export function valueReferenceToExpression(valueRef: TypeValueReference): Expression | null;
62 │ export function valueReferenceToExpression(valueRef: TypeValueReference): Expression | null {
63 ▶   if (valueRef.kind === TypeValueReferenceKind.UNAVAILABLE) {
64 │     return null;
65 ▶   } else if (valueRef.kind === TypeValueReferenceKind.LOCAL) {
66 ▶     const expr = new WrappedNodeExpr(valueRef.expression);
67 ▶     if (valueRef.defaultImportStatement !== null) {
68 │       attachDefaultImportDeclaration(expr, valueRef.defaultImportStatement);
69 │     }
70 │     return expr;
71 │   } else {
72 ▶     let importExpr: Expression = new ExternalExpr({
73 │       moduleName: valueRef.moduleName,
74 │       name: valueRef.importedName,
75 │     });
76 ▶     if (valueRef.nestedPath !== null) {
77 │       for (const property of valueRef.nestedPath) {
78 ▶         importExpr = new ReadPropExpr(importExpr, property);
79 │       }
80 │     }
81 │     return importExpr;
82 │   }
83 │ }
```

コンストラクタの引数の型を「実行時の値」として書くときの変換です（7 節の `ɵsetClassMetadata` の `type`、DI の token）。63 行目、型が値として使えない（`interface` や type だけの import）なら `null`。65〜70 行目、同じファイルの宣言ならその式を包み、default import なら import 文を結びつけます。72〜81 行目、ほかのモジュールなら `ExternalExpr`（出力のときに `i0.ElementRef` のような import になる式）で、`ns.A.B` のような入れ子は 78 行目でプロパティの読み取りを重ねます。

📄 `angular/packages/compiler-cli/src/ngtsc/annotations/common/src/util.ts` L85–105 （▶ の行: 91–92, 94, 97, 102–103）

```ts
 85 │ export function toR3Reference(
 86 │   origin: ts.Node,
 87 │   ref: Reference,
 88 │   context: ts.SourceFile,
 89 │   refEmitter: ReferenceEmitter,
 90 │ ): R3Reference {
 91 ▶   const emittedValueRef = refEmitter.emit(ref, context);
 92 ▶   assertSuccessfulReferenceEmit(emittedValueRef, origin, 'class');
 93 │ 
 94 ▶   const emittedTypeRef = refEmitter.emit(
 95 │     ref,
 96 │     context,
 97 ▶     ImportFlags.ForceNewImport | ImportFlags.AllowTypeImports,
 98 │   );
 99 │   assertSuccessfulReferenceEmit(emittedTypeRef, origin, 'class');
100 │ 
101 │   return {
102 ▶     value: emittedValueRef.expression,
103 ▶     type: emittedTypeRef.expression,
104 │   };
105 │ }
```

📄 `angular/packages/compiler-cli/src/ngtsc/annotations/common/src/util.ts` L403–428 （▶ の行: 410–412, 417, 421, 424）

```ts
403 │ /**
404 │  * Create an R3Reference for a class.
405 │  *
406 │  * The `value` is the exported declaration of the class from its source file.
407 │  * The `type` is an expression that would be used in the typings (.d.ts) files.
408 │  */
409 │ export function wrapTypeReference(clazz: ClassDeclaration): R3Reference {
410 ▶   const value = new WrappedNodeExpr(clazz.name);
411 ▶   const type = value;
412 ▶   return {value, type};
413 │ }
414 │ 
415 │ /** Creates a ParseSourceSpan for a TypeScript node. */
416 │ export function createSourceSpan(node: ts.Node): ParseSourceSpan {
417 ▶   const sf = node.getSourceFile();
418 │   const [startOffset, endOffset] = [node.getStart(), node.getEnd()];
419 │   const {line: startLine, character: startCol} = sf.getLineAndCharacterOfPosition(startOffset);
420 │   const {line: endLine, character: endCol} = sf.getLineAndCharacterOfPosition(endOffset);
421 ▶   const parseSf = new ParseSourceFile(sf.getFullText(), sf.fileName);
422 │ 
423 │   // +1 because values are zero-indexed.
424 ▶   return new ParseSourceSpan(
425 │     new ParseLocation(parseSf, startOffset, startLine + 1, startCol + 1),
426 │     new ParseLocation(parseSf, endOffset, endLine + 1, endCol + 1),
427 │   );
428 │ }
```

`R3Reference` は compiler に渡す「JS で使う式」と「.d.ts で使う式」の組です。`toR3Reference` は 91 行目で値の式、94〜98 行目で型の式を作り、97 行目の `ForceNewImport | AllowTypeImports` で .d.ts 用には型だけの import も許します。出せなければ 92 行目・99 行目の `assertSuccessfulReferenceEmit` が診断を投げます。自分自身のクラスは 410〜412 行目の `wrapTypeReference` で、値と型に同じクラス名を使います。416〜428 行目の `createSourceSpan` は TypeScript の位置を compiler の `ParseSourceSpan`（1 から数える行と列）に直し、host binding の誤りの位置などに使います。

📄 `angular/packages/compiler-cli/src/ngtsc/annotations/common/src/util.ts` L353–384 （▶ の行: 359, 361, 368, 371, 373, 375）

```ts
353 │ export function resolveProvidersRequiringFactory(
354 │   rawProviders: ts.Expression,
355 │   reflector: ReflectionHost,
356 │   evaluator: PartialEvaluator,
357 │ ): Set<Reference<ClassDeclaration>> {
358 │   const providers = new Set<Reference<ClassDeclaration>>();
359 ▶   const resolvedProviders = evaluator.evaluate(rawProviders);
360 │ 
361 ▶   if (!Array.isArray(resolvedProviders)) {
362 │     return providers;
363 │   }
364 │ 
365 │   resolvedProviders.forEach(function processProviders(provider) {
366 │     let tokenClass: Reference | null = null;
367 │ 
368 ▶     if (Array.isArray(provider)) {
369 │       // If we ran into an array, recurse into it until we've resolve all the classes.
370 │       provider.forEach(processProviders);
371 ▶     } else if (provider instanceof Reference) {
372 │       tokenClass = provider;
373 ▶     } else if (provider instanceof Map && provider.has('useClass') && !provider.has('deps')) {
374 │       const useExisting = provider.get('useClass')!;
375 ▶       if (useExisting instanceof Reference) {
376 │         tokenClass = useExisting;
377 │       }
378 │     }
379 │ 
380 │     // TODO(alxhub): there was a bug where `getConstructorParameters` would return `null` for a
381 │     // class in a .d.ts file, always, even if the class had a constructor. This was fixed for
382 │     // `getConstructorParameters`, but that fix causes more classes to be recognized here as needing
383 │     // provider checks, which is a breaking change in g3. Avoid this breakage for now by skipping
384 │     // classes from .d.ts files here directly, until g3 can be cleaned up.
```

NG2005 の材料を集める `resolveProvidersRequiringFactory` の前半です（後半の「.d.ts を飛ばし、引数のあるコンストラクタだけ」は[@Injectable のコンパイルの章](../di/05-di-injectable-compile.md)の 6 節）。359 行目で providers の式を評価し、配列でなければ何もしません。368 行目、入れ子の配列は自分を呼び直し、371 行目、クラスへの参照そのもの、373 行目、`{provide, useClass}` の形で **`deps` が無いもの**だけを調べます。デモの「useClass」の場面で、同じ `Dep` を 3 回書いても NG2005 が 1 つ（deps の無い `'a'` の行）だけなのはこのためです。`useFactory` は調べません。

📄 `angular/packages/compiler-cli/src/ngtsc/annotations/common/src/factory.ts` L29–39 （▶ の行: 30–31, 33）

```ts
29 │ 
30 ▶ export function compileDeclareFactory(metadata: R3FactoryMetadata): CompileResult {
31 ▶   const res = compileDeclareFactoryFunction(metadata);
32 │   return {
33 ▶     name: 'ɵfac',
34 │     initializer: res.expression,
35 │     statements: res.statements,
36 │     type: res.type,
37 │     deferrableImports: null,
38 │   };
39 │ }
```

partial の ɵfac は 31 行目の `compileDeclareFactoryFunction` で作り、名前は full と同じ `'ɵfac'`（33 行目）です。full の側の `compileNgFactoryDefField` は[@Directive の handler の章](../ngtsc/09-ngtsc-directive-handler.md)の 6 節で読みました。

## 5. 診断の作り方

📄 `angular/packages/compiler-cli/src/ngtsc/annotations/common/src/diagnostics.ts` L88–122 （▶ の行: 95–98, 100, 105, 108, 121）

```ts
 88 │ export function createValueHasWrongTypeError(
 89 │   node: ts.Node,
 90 │   value: ResolvedValue,
 91 │   messageText: string,
 92 │ ): FatalDiagnosticError {
 93 │   let chainedMessage: string;
 94 │   let relatedInformation: ts.DiagnosticRelatedInformation[] | undefined;
 95 ▶   if (value instanceof DynamicValue) {
 96 ▶     chainedMessage = 'Value could not be determined statically.';
 97 ▶     relatedInformation = traceDynamicValue(node, value);
 98 ▶   } else if (value instanceof Reference) {
 99 │     const target = value.debugName !== null ? `'${value.debugName}'` : 'an anonymous declaration';
100 ▶     chainedMessage = `Value is a reference to ${target}.`;
101 │ 
102 │     const referenceNode = identifierOfNode(value.node) ?? value.node;
103 │     relatedInformation = [makeRelatedInformation(referenceNode, 'Reference is declared here.')];
104 │   } else {
105 ▶     chainedMessage = `Value is of type '${describeResolvedType(value)}'.`;
106 │   }
107 │ 
108 ▶   const chain: ts.DiagnosticMessageChain = {
109 │     messageText,
110 │     category: ts.DiagnosticCategory.Error,
111 │     code: 0,
112 │     next: [
113 │       {
114 │         messageText: chainedMessage,
115 │         category: ts.DiagnosticCategory.Message,
116 │         code: 0,
117 │       },
118 │     ],
119 │   };
120 │ 
121 ▶   return new FatalDiagnosticError(ErrorCode.VALUE_HAS_WRONG_TYPE, node, chain, relatedInformation);
122 │ }
```

NG1010（`VALUE_HAS_WRONG_TYPE`）は、どの handler もこの 1 つの関数で作ります。1 段目の文は呼ぶ側が渡し（「encapsulation must be a member of ...」など）、2 段目の文を値の種類で 3 通りに書き分けます。

1. **95〜97 行目：DynamicValue**

   「Value could not be determined statically.」。97 行目の `traceDynamicValue` が「なぜ分からなかったか」をたどって関連する場所にします（[静的な評価の章](../ngtsc/05-ngtsc-partial-evaluator.md)の 10 節）。
2. **98〜103 行目：Reference**

   「Value is a reference to 'X'.」と、宣言の場所。デモの `schemas: CUSTOM_ELEMENTS_SCHEMA`（配列でない）がこれです。
3. **105 行目：それ以外**

   「Value is of type 'number'.」のように、値の型を言葉にします。

108〜119 行目で 2 つの文を `DiagnosticMessageChain`（親子の文）にし、121 行目で `FatalDiagnosticError` として返します。呼ぶ側はこれを `throw` し、TraitCompiler が受け止めて診断にします（[診断と性能の章](../ngtsc/18-ngtsc-diagnostics-perf.md)）。

📄 `angular/packages/compiler-cli/src/ngtsc/annotations/common/src/diagnostics.ts` L48–76 （▶ の行: 54–55, 60, 64, 71–73）

```ts
48 │ export function makeDuplicateDeclarationError(
49 │   node: ClassDeclaration,
50 │   data: DeclarationData[],
51 │   kind: string,
52 │ ): ts.Diagnostic {
53 │   const context: ts.DiagnosticRelatedInformation[] = [];
54 ▶   for (const decl of data) {
55 ▶     if (decl.rawDeclarations === null) {
56 │       continue;
57 │     }
58 │     // Try to find the reference to the declaration within the declarations array, to hang the
59 │     // error there. If it can't be found, fall back on using the NgModule's name.
60 ▶     const contextNode = decl.ref.getOriginForDiagnostics(decl.rawDeclarations, decl.ngModule.name);
61 │     context.push(
62 │       makeRelatedInformation(
63 │         contextNode,
64 ▶         `'${node.name.text}' is listed in the declarations of the NgModule '${decl.ngModule.name.text}'.`,
65 │       ),
66 │     );
67 │   }
68 │ 
69 │   // Finally, produce the diagnostic.
70 │   return makeDiagnostic(
71 ▶     ErrorCode.NGMODULE_DECLARATION_NOT_UNIQUE,
72 ▶     node.name,
73 ▶     `The ${kind} '${node.name.text}' is declared by more than one NgModule.`,
74 │     context,
75 │   );
76 │ }
```

📄 `angular/packages/compiler-cli/src/ngtsc/annotations/common/src/diagnostics.ts` L162–185 （▶ の行: 171, 173, 176–177, 185）

```ts
162 │ export function getDirectiveDiagnostics(
163 │   node: ClassDeclaration,
164 │   injectableRegistry: InjectableClassRegistry,
165 │   evaluator: PartialEvaluator,
166 │   reflector: ReflectionHost,
167 │   scopeRegistry: LocalModuleScopeRegistry,
168 │   strictInjectionParameters: boolean,
169 │   kind: 'Directive' | 'Component',
170 │ ): ts.Diagnostic[] | null {
171 ▶   let diagnostics: ts.Diagnostic[] | null = [];
172 │ 
173 ▶   const addDiagnostics = (more: ts.Diagnostic | ts.Diagnostic[] | null) => {
174 │     if (more === null) {
175 │       return;
176 ▶     } else if (diagnostics === null) {
177 ▶       diagnostics = Array.isArray(more) ? more : [more];
178 │     } else if (Array.isArray(more)) {
179 │       diagnostics.push(...more);
180 │     } else {
181 │       diagnostics.push(more);
182 │     }
183 │   };
184 │ 
185 ▶   const duplicateDeclarations = scopeRegistry.getDuplicateDeclarations(node);
```

NG6007 は、スコープの登録簿が「このクラスを declarations に書いた NgModule が 2 つ以上ある」と答えたとき（185 行目の `getDuplicateDeclarations`）に作ります。54〜67 行目、NgModule ごとに declarations の配列の中のその要素を指す「関連する場所」を足し、71〜73 行目、診断そのものはクラス名を指します。記録の診断の行が 4（`@Component` の行）で、どちらの NgModule でもないのはこのためです。

`getDirectiveDiagnostics` は、ディレクティブとコンポーネントの resolve が呼ぶ「重複した宣言」と「継承したコンストラクタ」の 2 つの検査です（後半は[継承の章](../hdi/03-hdi-inherit-compile.md)）。171 行目で `diagnostics` を空の配列で始めるので、176〜177 行目の「`diagnostics === null` なら」の枝には入りません。型が `ts.Diagnostic[] | null` で、返す値も 0 件なら空の配列です（呼ぶ側は `!== null` で確かめて push するので、結果は変わりません）。

📄 `angular/packages/compiler-cli/src/ngtsc/annotations/common/src/util.ts` L511–536 （▶ の行: 523, 526, 528, 533–534）

```ts
511 │ /**
512 │  * Determines the most appropriate expression for diagnostic reporting purposes. If `expr` is
513 │  * contained within `container` then `expr` is used as origin node, otherwise `container` itself is
514 │  * used.
515 │  */
516 │ export function getOriginNodeForDiagnostics(
517 │   expr: ts.Expression,
518 │   container: ts.Expression,
519 │ ): ts.Expression {
520 │   const nodeSf = expr.getSourceFile();
521 │   const exprSf = container.getSourceFile();
522 │ 
523 ▶   if (nodeSf === exprSf && expr.pos >= container.pos && expr.end <= container.end) {
524 │     // `expr` occurs within the same source file as `container` and is contained within it, so
525 │     // `expr` is appropriate to use as origin node for diagnostics.
526 ▶     return expr;
527 │   } else {
528 ▶     return container;
529 │   }
530 │ }
531 │ 
532 │ export function isAbstractClassDeclaration(clazz: ClassDeclaration): boolean {
533 ▶   return ts.canHaveModifiers(clazz) && clazz.modifiers !== undefined
534 ▶     ? clazz.modifiers.some((mod) => mod.kind === ts.SyntaxKind.AbstractKeyword)
535 │     : false;
536 │ }
```

診断の位置の決め方です。523 行目、評価で見つかった式が、デコレーターに書いた式（`container`）の中にあればその式を、別のファイル（定数を import した先など）にあれば 528 行目で書いた式のほうを指します。利用者が開いているファイルに赤線を引くためです。532〜536 行目は `abstract` の付いたクラスかの判定で、継承のコンストラクタの検査が使います。

📄 `angular/packages/compiler-cli/src/ngtsc/annotations/common/src/diagnostics.ts` L493–519 （▶ の行: 509–511, 514–515）

```ts
493 │ /**
494 │  * Throws `FatalDiagnosticError` with error code `LOCAL_COMPILATION_UNRESOLVED_CONST`
495 │  * if the compilation mode is local and the value is not resolved due to being imported
496 │  * from external files. This is a common scenario for errors in local compilation mode,
497 │  * and so this helper can be used to quickly generate the relevant errors.
498 │  *
499 │  * @param nodeToHighlight Node to be highlighted in the error message.
500 │  * Will default to value.node if not provided.
501 │  */
502 │ export function assertLocalCompilationUnresolvedConst(
503 │   compilationMode: CompilationMode,
504 │   value: ResolvedValue,
505 │   nodeToHighlight: ts.Node | null,
506 │   errorMessage: string,
507 │ ): void {
508 │   if (
509 ▶     compilationMode === CompilationMode.LOCAL &&
510 ▶     value instanceof DynamicValue &&
511 ▶     value.isFromUnknownIdentifier()
512 │   ) {
513 │     throw new FatalDiagnosticError(
514 ▶       ErrorCode.LOCAL_COMPILATION_UNRESOLVED_CONST,
515 ▶       nodeToHighlight ?? value.node,
516 │       errorMessage,
517 │     );
518 │   }
519 │ }
```

experimental-local で、デコレーターの値がコンパイルの外のファイルから来ている（511 行目、評価器が宣言を見つけられなかった名前）ときの NG11001 です。文は呼ぶ側が渡します。記録では `@Directive({selector: SEL})` に「Unresolved identifier found for **@Component**.selector field!」と出ました。selector を読む shared.ts が @Component と @Directive で同じ文を使っているためです（[第 4 回](04-anx-directive-shared-host.md)）。

## 6. host directive の写像と schemas の検査

📄 `angular/packages/compiler-cli/src/ngtsc/annotations/common/src/diagnostics.ts` L267–303 （▶ の行: 275–276, 285, 287, 289, 292, 297, 300）

```ts
267 │ function validateHostDirectiveMappings(
268 │   bindingType: 'input' | 'output',
269 │   hostDirectiveMeta: HostDirectiveMeta,
270 │   meta: DirectiveMeta,
271 │   origin: ts.Expression,
272 │   diagnostics: ts.DiagnosticWithLocation[],
273 │   requiredBindings: Set<ClassPropertyName> | null,
274 │ ) {
275 ▶   if (!isHostDirectiveMetaForGlobalMode(hostDirectiveMeta)) {
276 ▶     throw new Error('Impossible state: diagnostics code path for local compilation');
277 │   }
278 │ 
279 │   const className = meta.name;
280 │   const hostDirectiveMappings =
281 │     bindingType === 'input' ? hostDirectiveMeta.inputs : hostDirectiveMeta.outputs;
282 │   const existingBindings = bindingType === 'input' ? meta.inputs : meta.outputs;
283 │   const exposedRequiredBindings = new Set<string>();
284 │ 
285 ▶   for (const publicName in hostDirectiveMappings) {
286 │     if (Object.hasOwn(hostDirectiveMappings, publicName)) {
287 ▶       const bindings = existingBindings.getByBindingPropertyName(publicName);
288 │ 
289 ▶       if (bindings === null) {
290 │         diagnostics.push(
291 │           makeDiagnostic(
292 ▶             ErrorCode.HOST_DIRECTIVE_UNDEFINED_BINDING,
293 │             hostDirectiveMeta.directive.getOriginForDiagnostics(origin),
294 │             `Directive ${className} does not have an ${bindingType} with a public name of ${publicName}.`,
295 │           ),
296 │         );
297 ▶       } else if (requiredBindings !== null) {
298 │         for (const field of bindings) {
299 │           if (requiredBindings.has(field.classPropertyName)) {
300 ▶             exposedRequiredBindings.add(field.classPropertyName);
301 │           }
302 │         }
303 │       }
```

📄 `angular/packages/compiler-cli/src/ngtsc/annotations/common/src/diagnostics.ts` L305–346 （▶ の行: 305–306, 310, 313, 324, 328, 339）

```ts
305 ▶       const remappedPublicName = hostDirectiveMappings[publicName];
306 ▶       const bindingsForPublicName = existingBindings.getByBindingPropertyName(remappedPublicName);
307 │ 
308 │       if (bindingsForPublicName !== null) {
309 │         for (const binding of bindingsForPublicName) {
310 ▶           if (binding.bindingPropertyName !== publicName) {
311 │             diagnostics.push(
312 │               makeDiagnostic(
313 ▶                 ErrorCode.HOST_DIRECTIVE_CONFLICTING_ALIAS,
314 │                 hostDirectiveMeta.directive.getOriginForDiagnostics(origin),
315 │                 `Cannot alias ${bindingType} ${publicName} of host directive ${className} to ${remappedPublicName}, because it already has a different ${bindingType} with the same public name.`,
316 │               ),
317 │             );
318 │           }
319 │         }
320 │       }
321 │     }
322 │   }
323 │ 
324 ▶   if (requiredBindings !== null && requiredBindings.size !== exposedRequiredBindings.size) {
325 │     const missingBindings: string[] = [];
326 │ 
327 │     for (const publicName of requiredBindings) {
328 ▶       if (!exposedRequiredBindings.has(publicName)) {
329 │         const name = existingBindings.getByClassPropertyName(publicName);
330 │ 
331 │         if (name) {
332 │           missingBindings.push(`'${name.bindingPropertyName}'`);
333 │         }
334 │       }
335 │     }
336 │ 
337 │     diagnostics.push(
338 │       makeDiagnostic(
339 ▶         ErrorCode.HOST_DIRECTIVE_MISSING_REQUIRED_BINDING,
340 │         hostDirectiveMeta.directive.getOriginForDiagnostics(origin),
341 │         `Required ${bindingType}${missingBindings.length === 1 ? '' : 's'} ${missingBindings.join(
342 │           ', ',
343 │         )} from host directive ${className} must be exposed.`,
344 │       ),
345 │     );
346 │   }
```

`hostDirectives: [{directive: Tip, inputs: ['text: label']}]` の写像を 1 つずつ確かめる関数です（呼ぶ側の `validateHostDirectives` は[host directives の章](../standalone/10-standalone-host-directives.md)）。

1. **275〜277 行目**

   local のコンパイルではここに来ないことを前提にした表明。来たら素の `Error` を投げます。
2. **285〜296 行目：無い名前**

   写像の左側（host directive の公開名）で入力を引き、無ければ NG2017。
3. **297〜302 行目：required を数える**

   見つかった入力が required なら「出した」に数えます。
4. **305〜320 行目：別名の衝突**

   右側の新しい名前が、host directive の**別の**入力の公開名と同じなら NG2018。デモの `'text: label'`（`label` という入力が既にある）がこれです。
5. **324〜345 行目：出していない required**

   required の入力を全部出していなければ、足りない名前を並べて NG2019。

📄 `angular/packages/compiler-cli/src/ngtsc/annotations/common/src/schema.ts` L17–35 （▶ の行: 23–25, 29, 33）

```ts
17 │ export function extractSchemas(
18 │   rawExpr: ts.Expression,
19 │   evaluator: PartialEvaluator,
20 │   context: string,
21 │ ): SchemaMetadata[] {
22 │   const schemas: SchemaMetadata[] = [];
23 ▶   const result = evaluator.evaluate(rawExpr);
24 ▶   if (!Array.isArray(result)) {
25 ▶     throw createValueHasWrongTypeError(rawExpr, result, `${context}.schemas must be an array`);
26 │   }
27 │ 
28 │   for (const schemaRef of result) {
29 ▶     if (!(schemaRef instanceof Reference)) {
30 │       throw createValueHasWrongTypeError(
31 │         rawExpr,
32 │         result,
33 ▶         `${context}.schemas must be an array of schemas`,
34 │       );
35 │     }
```

📄 `angular/packages/compiler-cli/src/ngtsc/annotations/common/src/schema.ts` L36–63 （▶ の行: 36–37, 47–48, 51, 58）

```ts
36 ▶     const id = schemaRef.getIdentityIn(schemaRef.node.getSourceFile());
37 ▶     if (id === null || schemaRef.ownedByModuleGuess !== '@angular/core') {
38 │       throw createValueHasWrongTypeError(
39 │         rawExpr,
40 │         result,
41 │         `${context}.schemas must be an array of schemas`,
42 │       );
43 │     }
44 │     // Since `id` is the `ts.Identifier` within the schema ref's declaration file, it's safe to
45 │     // use `id.text` here to figure out which schema is in use. Even if the actual reference was
46 │     // renamed when the user imported it, these names will match.
47 ▶     switch (id.text) {
48 ▶       case 'CUSTOM_ELEMENTS_SCHEMA':
49 │         schemas.push(CUSTOM_ELEMENTS_SCHEMA);
50 │         break;
51 ▶       case 'NO_ERRORS_SCHEMA':
52 │         schemas.push(NO_ERRORS_SCHEMA);
53 │         break;
54 │       default:
55 │         throw createValueHasWrongTypeError(
56 │           rawExpr,
57 │           schemaRef,
58 ▶           `'${schemaRef.debugName}' is not a valid ${context} schema`,
59 │         );
60 │     }
61 │   }
62 │   return schemas;
63 │ }
```

`schemas` は値を評価して、@angular/core の 2 つの定数への参照だけを認めます（schemas がテンプレートの検査で何をするかは[schemas の章](../ngmodule/16-ngmodule-schemas.md)）。24 行目、配列でなければ「must be an array」。29 行目、要素が参照でなければ（自前の `{name: 'my-schema'}` は評価するとオブジェクトになる）「must be an array of schemas」。37 行目、参照でも @angular/core のものでなければ同じ文。47〜59 行目、名前で 2 つに分け、それ以外の @angular/core の名前（デモの `NgModule`）は「'NgModule' is not a valid Component schema」です。44〜46 行目のコメントのとおり、比べる名前は宣言の側の名前なので、別名で import しても当たります。

## 7. ɵsetClassMetadata を組む：extractClassMetadata

📄 `angular/packages/compiler-cli/src/ngtsc/annotations/common/src/metadata.ts` L33–62 （▶ の行: 34, 38–39, 50, 52, 59–60）

```ts
33 │ /** Function that extracts metadata from an undercorated class member. */
34 ▶ export type UndecoratedMetadataExtractor = (member: ClassMember) => LiteralArrayExpr | null;
35 │ 
36 │ /**
37 │  * Given a class declaration, generate a call to `setClassMetadata` with the Angular metadata
38 ▶  * present on the class or its member fields. An ngDevMode guard is used to allow the call to be
39 ▶  * tree-shaken away, as the `setClassMetadata` invocation is only needed for testing purposes.
40 │  *
41 │  * If no such metadata is present, this function returns `null`. Otherwise, the call is returned
42 │  * as a `Statement` for inclusion along with the class.
43 │  */
44 │ export function extractClassMetadata(
45 │   clazz: DeclarationNode,
46 │   reflection: ReflectionHost,
47 │   isCore: boolean,
48 │   annotateForClosureCompiler?: boolean,
49 │   angularDecoratorTransform: (dec: Decorator) => Decorator = (dec) => dec,
50 ▶   undecoratedMetadataExtractor: UndecoratedMetadataExtractor = () => null,
51 │ ): R3ClassMetadata | null {
52 ▶   if (!reflection.isClass(clazz)) {
53 │     return null;
54 │   }
55 │   const id = clazz.name;
56 │ 
57 │   // Reflect over the class decorators. If none are present, or those that are aren't from
58 │   // Angular, then return null. Otherwise, turn them into metadata.
59 ▶   const classDecorators = reflection.getDecoratorsOfDeclaration(clazz);
60 ▶   if (classDecorators === null) {
61 │     return null;
62 │   }
```

`ɵsetClassMetadata` は、デコレーターの中身を実行時に残す呼び出しで、TestBed がテストでモジュールやコンポーネントを上書きするときに読みます（38〜39 行目のコメント）。50 行目の `undecoratedMetadataExtractor` は、デコレーターの無いメンバー（`input()` など）からメタデータを作る関数で、既定は何もしません。59〜62 行目、クラスにデコレーターが無ければ何も出しません。その直後のクラスのデコレーターの変換は[forwardRef の章](../standalone/05-standalone-forward-ref.md)で読みました。

📄 `angular/packages/compiler-cli/src/ngtsc/annotations/common/src/metadata.ts` L80–98 （▶ の行: 83–85, 88, 93, 95, 97）

```ts
80 │ 
81 │   // Convert the constructor parameters to metadata, passing null if none are present.
82 │   let metaCtorParameters: Expression | null = null;
83 ▶   const classCtorParameters = reflection.getConstructorParameters(clazz);
84 ▶   if (classCtorParameters !== null) {
85 ▶     const ctorParameters = classCtorParameters.map((param) =>
86 │       ctorParameterToMetadata(param, isCore),
87 │     );
88 ▶     metaCtorParameters = new ArrowFunctionExpr([], new LiteralArrayExpr(ctorParameters));
89 │   }
90 │ 
91 │   // Do the same for property decorators.
92 │   let metaPropDecorators: Expression | null = null;
93 ▶   const classMembers = reflection.getMembersOfClass(clazz).filter(
94 │     (member) =>
95 ▶       !member.isStatic &&
96 │       // Private fields are not supported in the metadata emit
97 ▶       member.accessLevel !== ClassMemberAccessLevel.EcmaScriptPrivate,
98 │   );
```

📄 `angular/packages/compiler-cli/src/ngtsc/annotations/common/src/metadata.ts` L157–181 （▶ の行: 163–166, 173, 175, 177）

```ts
157 │ /**
158 │  * Convert a reflected constructor parameter to metadata.
159 │  */
160 │ function ctorParameterToMetadata(param: CtorParameter, isCore: boolean): Expression {
161 │   // Parameters sometimes have a type that can be referenced. If so, then use it, otherwise
162 │   // its type is undefined.
163 ▶   const type =
164 ▶     param.typeValueReference.kind !== TypeValueReferenceKind.UNAVAILABLE
165 ▶       ? valueReferenceToExpression(param.typeValueReference)
166 ▶       : new LiteralExpr(undefined);
167 │ 
168 │   const mapEntries: {key: string; value: Expression; quoted: false}[] = [
169 │     {key: 'type', value: type, quoted: false},
170 │   ];
171 │ 
172 │   // If the parameter has decorators, include the ones from Angular.
173 ▶   if (param.decorators !== null) {
174 │     const ngDecorators = param.decorators
175 ▶       .filter((dec) => isAngularDecorator(dec, isCore))
176 │       .map((decorator: Decorator) => decoratorToMetadata(decorator));
177 ▶     const value = new WrappedNodeExpr(ts.factory.createArrayLiteralExpression(ngDecorators));
178 │     mapEntries.push({key: 'decorators', value, quoted: false});
179 │   }
180 │   return literalMap(mapEntries);
181 │ }
```

コンストラクタの引数は 88 行目で `() => [...]` の関数に包みます（後ろで宣言されたクラスを型に使っても読み込みの順で壊れないように）。1 つの引数は 163〜166 行目で `type`（4 節の `valueReferenceToExpression`、値にできなければ `undefined`）、173〜179 行目でその引数の @angular/core のデコレーター（`@Inject`・`@Optional` など）を `decorators` にします。記録の `() => [{ type: i0.ElementRef }, { type: undefined, decorators: [{ type: Inject, args: [TOKEN] }, { type: Optional }] }]` がこの形で、2 つ目の型 `string | null` は値にできないので `undefined` です。93〜98 行目、メンバーは static と `#private` を除きます。

📄 `angular/packages/compiler-cli/src/ngtsc/annotations/common/src/metadata.ts` L100–131 （▶ の行: 105, 107–108, 111, 114, 121, 123）

```ts
100 │   const decoratedMembers: {key: string; value: Expression; quoted: boolean}[] = [];
101 │   const seenMemberNames = new Set<string>();
102 │   let duplicateDecoratedMembers: ClassMember[] | null = null;
103 │ 
104 │   for (const member of classMembers) {
105 ▶     const shouldQuoteName = member.nameNode !== null && ts.isStringLiteralLike(member.nameNode);
106 │ 
107 ▶     if (member.decorators !== null && member.decorators.length > 0) {
108 ▶       decoratedMembers.push({
109 │         key: member.name,
110 │         quoted: shouldQuoteName,
111 ▶         value: decoratedClassMemberToMetadata(member.decorators!, isCore),
112 │       });
113 │ 
114 ▶       if (seenMemberNames.has(member.name)) {
115 │         duplicateDecoratedMembers ??= [];
116 │         duplicateDecoratedMembers.push(member);
117 │       } else {
118 │         seenMemberNames.add(member.name);
119 │       }
120 │     } else {
121 ▶       const undecoratedMetadata = undecoratedMetadataExtractor(member);
122 │ 
123 ▶       if (undecoratedMetadata !== null) {
124 │         decoratedMembers.push({
125 │           key: member.name,
126 │           quoted: shouldQuoteName,
127 │           value: undecoratedMetadata,
128 │         });
129 │       }
130 │     }
131 │   }
```

📄 `angular/packages/compiler-cli/src/ngtsc/annotations/common/src/metadata.ts` L183–229 （▶ の行: 190–192, 203, 208, 211, 216, 228）

```ts
183 │ /**
184 │  * Convert a reflected class member to metadata.
185 │  */
186 │ function decoratedClassMemberToMetadata(
187 │   decorators: Decorator[],
188 │   isCore: boolean,
189 │ ): LiteralArrayExpr {
190 ▶   const ngDecorators = decorators
191 ▶     .filter((dec) => isAngularDecorator(dec, isCore))
192 ▶     .map((decorator: Decorator) => new WrappedNodeExpr(decoratorToMetadata(decorator)));
193 │   return new LiteralArrayExpr(ngDecorators);
194 │ }
195 │ 
196 │ /**
197 │  * Convert a reflected decorator to metadata.
198 │  */
199 │ function decoratorToMetadata(
200 │   decorator: Decorator,
201 │   wrapFunctionsInParens?: boolean,
202 │ ): ts.ObjectLiteralExpression {
203 ▶   if (decorator.identifier === null) {
204 │     throw new Error('Illegal state: synthesized decorator cannot be emitted in class metadata.');
205 │   }
206 │   // Decorators have a type.
207 │   const properties: ts.ObjectLiteralElementLike[] = [
208 ▶     ts.factory.createPropertyAssignment('type', decorator.identifier),
209 │   ];
210 │   // Sometimes they have arguments.
211 ▶   if (decorator.args !== null && decorator.args.length > 0) {
212 │     const args = decorator.args.map((arg) => {
213 │       return wrapFunctionsInParens ? wrapFunctionExpressionsInParens(arg) : arg;
214 │     });
215 │     properties.push(
216 ▶       ts.factory.createPropertyAssignment('args', ts.factory.createArrayLiteralExpression(args)),
217 │     );
218 │   }
219 │   return ts.factory.createObjectLiteralExpression(properties, true);
220 │ }
221 │ 
222 │ /**
223 │  * Whether a given decorator should be treated as an Angular decorator.
224 │  *
225 │  * Either it's used in @angular/core, or it's imported from there.
226 │  */
227 │ function isAngularDecorator(decorator: Decorator, isCore: boolean): boolean {
228 ▶   return isCore || (decorator.import !== null && decorator.import.from === '@angular/core');
229 │ }
```

105 行目、`'b-quoted'` のように文字列の名前のメンバーは、出力でも引用符付きのキーになります。107 行目、デコレーターが 1 つでもあるメンバーは 108〜112 行目で必ずキーを作り、値は 190〜193 行目で @angular/core のデコレーターだけに絞った配列です。このため、`@angular/core` でないデコレーター（記録の `@Log()`）だけが付いたメンバーは、`logged: []` という空の配列のキーとして出力に残ります。デコレーター 1 つの変換は 199〜220 行目で、`type` にデコレーターの識別子、引数があれば `args` にその式をそのまま入れます（203 行目、合成されたデコレーターは出せないので例外）。228 行目のファイル内の `isAngularDecorator` は、util.ts の同じ名前の関数（名前も比べる）とは別物で、import 元だけを見ます。

📄 `angular/packages/compiler-cli/src/ngtsc/annotations/common/src/metadata.ts` L133–155 （▶ の行: 134–136, 138, 146, 150, 152）

```ts
133 │   if (duplicateDecoratedMembers !== null) {
134 ▶     // This should theoretically never happen, because the only way to have duplicate instance
135 ▶     // member names is getter/setter pairs and decorators cannot appear in both a getter and the
136 ▶     // corresponding setter.
137 │     throw new FatalDiagnosticError(
138 ▶       ErrorCode.DUPLICATE_DECORATED_PROPERTIES,
139 │       duplicateDecoratedMembers[0].nameNode ?? clazz,
140 │       `Duplicate decorated properties found on class '${clazz.name.text}': ` +
141 │         duplicateDecoratedMembers.map((member) => member.name).join(', '),
142 │     );
143 │   }
144 │ 
145 │   if (decoratedMembers.length > 0) {
146 ▶     metaPropDecorators = literalMap(decoratedMembers);
147 │   }
148 │ 
149 │   return {
150 ▶     type: new WrappedNodeExpr(id),
151 │     decorators: metaDecorators,
152 ▶     ctorParameters: metaCtorParameters,
153 │     propDecorators: metaPropDecorators,
154 │   };
155 │ }
```

133〜143 行目の `DUPLICATE_DECORATED_PROPERTIES` は、134〜136 行目のコメントのとおり「起きない」ことを確かめる検査です（getter と setter の両方にデコレーターは付けられない）。149〜154 行目で `R3ClassMetadata`（type・decorators・ctorParameters・propDecorators）を返し、compiler の `compileClassMetadata`（full）か `compileDeclareClassMetadata`（partial、`ɵɵngDeclareClassMetadata`）が文にします。

> [!NOTE]
> **さらに深く**
>
> 22.2.7（タグ v22.2.7）では metadata.ts のこの部分が変わっています。2026 年の 18edb1b0bec「guard unverified ctor parameter types in class metadata」で、`ctorParameterToMetadata` は式ではなく `{type, decorators, suppressTypeErrors}` のオブジェクトを返すようになり、88 行目の `ArrowFunctionExpr` で包む処理は compiler 側に移りました。型の参照が値として確かめられなかったときだけ、出力に型エラーを抑える印を付けるための変更です。0ecaf8e7ab8 は生成する関数に戻り値の型（`(): any =>`）を付けました（common/test/metadata\_spec.ts の期待値も変わる）。どちらも JS の形は同じで、記録の `() => [...]` はそのまま読めます。また、新しい本家（angular-main）の a614bd23cd9 は util.ts の `readBaseClass` を metadata/src/util.ts へ移しています（.d.ts の中で変数を経由した親クラスを解くための修正）。

## 8. DEMO：よく出る診断と ɵsetClassMetadata

> **🧪 記録：@angular/compiler-cli 22.2.7 の NgtscProgram で emit した結果**
>
> これは記録です。記録のスクリプト（下）が場面ごとに小さな `demo.ts` を書き、`NgtscProgram` の診断を集めて emit しました。共通部分（rec.mjs・scene-lib.mjs）は[第 7 回](07-anx-directive-handler-rest.md)に載せています。診断の「関連する場所」（relatedInformation）は記録していません。
>
> コンパイラの option（既定に足したもの）: `{}`
>
> ▶ [このデモはサイトで動かせます](https://angular-deep-dive-cyan.vercel.app/chapter/anx-common-tools)

見比べると、次のことが分かります。

- 「引数の形」：NG1010 の 2 段目は値の種類で変わります（`pick()` は「could not be determined statically」、`2` は「of type 'number'」）。
- 「schemas」：配列でない・自前の schema・@angular/core の別の名前の 3 つで、6 節の 24・29・58 行目の 3 つの文が出ます。
- 「宣言と provider」：`useClass` の 3 行のうち NG2005 は 1 つだけ。`@Directive()` の抽象の親のコンストラクタが DI に合わないと、`strictInjectionParameters` で NG2016 です。
- 「experimental-local」：別名の `VE.ShadowDom` は local だけ Emulated になり、別ファイルの外の定数の selector は NG11001。
- 「ɵsetClassMetadata」：full と partial は同じ材料を別の形（`ɵsetClassMetadata` と `ɵɵngDeclareClassMetadata`）にし、`supportTestBed: false` では出しません。

📄 `記録のスクリプト ch11.mjs（場面の定義）`

```
// 第 11 回の記録。common/src の道具が作る、よく出る診断と ɵsetClassMetadata の出力を残す。
import fs from 'node:fs';
import { runScenes } from './scene-lib.mjs';
import { writeData } from './rec.mjs';

const C = (body, head = '') => `import {Component, NgModule, ViewEncapsulation, CUSTOM_ELEMENTS_SCHEMA} from '@angular/core';
${head}
@Component(${body})
export class Cmp {}
`;

const defs = [
  // 静的でない値・形の誤り
  { key: 'arity', group: '引数の形', label: '引数が 2 つ（NG1002）', files: { 'demo.ts': C(`{selector: 'app-c', template: ''}, 'extra' as any`) } },
  { key: 'notLiteral', group: '引数の形', label: 'オブジェクトのリテラルでない（NG1001）', files: { 'demo.ts': C(`CONFIG`, `const CONFIG = {selector: 'app-c', template: ''};`) } },
  { key: 'enumDynamic', group: '引数の形', label: 'encapsulation が静的でない', files: { 'demo.ts': C(`{selector: 'app-c', template: '', encapsulation: pick()}`, `declare function pick(): ViewEncapsulation;`) } },
  { key: 'enumWrong', group: '引数の形', label: 'encapsulation が数', files: { 'demo.ts': C(`{selector: 'app-c', template: '', encapsulation: 2 as ViewEncapsulation}`) } },
  { key: 'standaloneStr', group: '引数の形', label: "standalone: 'yes'", files: { 'demo.ts': C(`{selector: 'app-c', template: '', standalone: 'yes' as any}`) } },
  { key: 'schemaNotArray', group: 'schemas', label: '配列でない', files: { 'demo.ts': C(`{selector: 'app-c', template: '', schemas: CUSTOM_ELEMENTS_SCHEMA as any}`) } },
  { key: 'schemaLocal', group: 'schemas', label: '自前の schema', files: { 'demo.ts': C(`{selector: 'app-c', template: '', schemas: [MY_SCHEMA]}`, `import {SchemaMetadata} from '@angular/core';\nconst MY_SCHEMA: SchemaMetadata = {name: 'my-schema'};`) } },
  { key: 'schemaOtherCore', group: 'schemas', label: '@angular/core の別のもの', files: { 'demo.ts': C(`{selector: 'app-c', template: '', schemas: [NgModule as any]}`) } },
  { key: 'schemaOk', group: 'schemas', label: 'CUSTOM_ELEMENTS_SCHEMA', files: { 'demo.ts': C(`{selector: 'app-c', template: '<my-el></my-el>', schemas: [CUSTOM_ELEMENTS_SCHEMA]}`) } },
  // 重複・provider・host directive
  { key: 'dupDecl', group: '宣言と provider', label: '2 つの NgModule で宣言（NG6007）', files: { 'demo.ts': `import {Component, NgModule} from '@angular/core';

@Component({selector: 'app-c', template: '', standalone: false})
export class Cmp {}

@NgModule({declarations: [Cmp]})
export class ModA {}

@NgModule({declarations: [Cmp]})
export class ModB {}
` } },
  { key: 'provClass', group: '宣言と provider', label: 'providers: [Dep]（NG2005）', files: { 'demo.ts': `import {NgModule} from '@angular/core';

export class Dep {
  constructor(name: string) {}
}

@NgModule({providers: [Dep]})
export class AppModule {}
` } },
  { key: 'provUseClass', group: '宣言と provider', label: 'useClass（deps 無し / 有り）', files: { 'demo.ts': `import {NgModule} from '@angular/core';

export class Dep {
  constructor(name: string) {}
}

@NgModule({providers: [
  {provide: 'a', useClass: Dep},
  {provide: 'b', useClass: Dep, deps: ['name']},
  {provide: 'c', useFactory: () => new Dep('x')},
]})
export class AppModule {}
` } },
  { key: 'inheritCtor', group: '宣言と provider', label: '親の ctor が DI に合わない（NG2016）', files: { 'demo.ts': `import {Directive} from '@angular/core';

@Directive()
export abstract class Base {
  constructor(name: string) {}
}

@Directive({selector: '[appChild]'})
export class Child extends Base {}
` }, ng: { strictInjectionParameters: true } },
  { key: 'hdConflict', group: 'host directive の写像', label: '別名が既存の入力と衝突（NG2018）', files: { 'demo.ts': `import {Directive, input} from '@angular/core';

@Directive({})
export class Tip {
  text = input('');
  label = input('');
}

@Directive({
  selector: '[appBtn]',
  hostDirectives: [{directive: Tip, inputs: ['text: label']}],
})
export class Btn {}
` } },
  { key: 'hdRequired', group: 'host directive の写像', label: 'required の入力を出していない（NG2019）', files: { 'demo.ts': `import {Directive, input} from '@angular/core';

@Directive({})
export class Tip {
  text = input.required<string>();
  pos = input.required<string>();
}

@Directive({
  selector: '[appBtn]',
  hostDirectives: [{directive: Tip, inputs: ['text']}],
})
export class Btn {}
` } },
  // local
  { key: 'localConst', group: 'experimental-local', label: '別ファイルの定数の selector（NG11001）', ng: { compilationMode: 'experimental-local' }, files: { 'demo.ts': `import {Directive} from '@angular/core';
import {SEL} from 'some-external-lib';

@Directive({selector: SEL})
export class Dir {}
` } },
  { key: 'encFull', group: 'experimental-local', label: 'encapsulation を別名で（full）', files: { 'demo.ts': `import {Component, ViewEncapsulation as VE} from '@angular/core';

@Component({selector: 'app-c', template: '<p>x</p>', styles: ['p { color: red; }'], encapsulation: VE.ShadowDom})
export class Cmp {}
` } },
  { key: 'encLocal', group: 'experimental-local', label: 'encapsulation を別名で（local）', ng: { compilationMode: 'experimental-local' }, files: { 'demo.ts': `import {Component, ViewEncapsulation as VE} from '@angular/core';

@Component({selector: 'app-c', template: '<p>x</p>', styles: ['p { color: red; }'], encapsulation: VE.ShadowDom})
export class Cmp {}
` } },
  { key: 'encLocalNs', group: 'experimental-local', label: 'encapsulation を名前空間で（local）', ng: { compilationMode: 'experimental-local' }, files: { 'demo.ts': `import {Component} from '@angular/core';
import * as core from '@angular/core';

@Component({selector: 'app-c', template: '<p>x</p>', styles: ['p { color: red; }'], encapsulation: core.ViewEncapsulation.ShadowDom})
export class Cmp {}
` } },
  // setClassMetadata
  ...[
    ['metaFull', 'full', {}],
    ['metaPartial', 'partial', { compilationMode: 'partial' }],
    ['metaNoTestBed', 'supportTestBed: false', { supportTestBed: false }],
  ].map(([key, label, ng]) => ({
    key, group: 'ɵsetClassMetadata', label, ng, show: ['demo.js'], files: { 'demo.ts': `import {Directive, Inject, Input, Optional, InjectionToken, ElementRef} from '@angular/core';

export const TOKEN = new InjectionToken<string>('token');
function Log(): PropertyDecorator { return () => {}; }

@Directive({selector: '[appMeta]'})
export class Meta {
  @Input() a = 1;
  @Input({alias: 'bee'}) 'b-quoted' = 2;
  @Log() logged = 3;
  constructor(el: ElementRef, @Inject(TOKEN) @Optional() t: string | null) {}
}
` },
  })),
];

const scenes = runScenes(defs);
const script = fs.readFileSync(new URL(import.meta.url), 'utf8');
writeData(process.argv[2], { SCENES: scenes, RECORD_SCRIPT: script }, '第 11 回の記録（手元の記録のスクリプト ch11.mjs を走らせた出力。共通部分 rec.mjs・scene-lib.mjs は第 7 回に載せた）');
for (const s of scenes) console.log(s.key, s.diagnostics.map((d) => d.code + ' ' + d.text.replace(/\n/g, ' / ').slice(0, 150)).join(' | '));

```

## ここまでの呼び出し

- `各 handler の analyze` — component・directive・ng\_module・src/\*.ts
  - `findAngularDecorator / getAngularDecorators` — common/src/util.ts L139 / L156 — *import 元の名前で見分ける*
  - `unwrapExpression → reflectObjectLiteral` — util.ts L176
  - `PartialEvaluator.evaluate(expr, combineResolvers([...]))` — util.ts L274 — *forwardRef・ModuleWithProviders*
  - `resolveEnumValue / resolveEncapsulationEnumValueLocally` — evaluation.ts L20 / L54 — *local は文字列で比べる*
  - `extractSchemas` — schema.ts L17
  - `resolveProvidersRequiringFactory` — util.ts L353
  - `extractClassMetadata` — metadata.ts L44 — *ɵsetClassMetadata の材料*
    - `createValueHasWrongTypeError` — diagnostics.ts L88 — *型が違えば NG1010 を throw*
- `各 handler の resolve`
  - `getDirectiveDiagnostics → makeDuplicateDeclarationError` — diagnostics.ts L162 / L48 — *NG6007*
  - `getProviderDiagnostics` — diagnostics.ts L130 — *NG2005*
  - `validateHostDirectives → validateHostDirectiveMappings` — diagnostics.ts L204 / L267 — *NG2017・NG2018・NG2019*

## テストと直し方

- 単体テスト：`annotations/common/test/` の 3 つ。`diagnostics_spec.ts` の `describe('createValueError()')`（:20）は 5 節の 3 通りの文を `'should include a trace for dynamic values'`（:21）・`'should include a pointer for a reference to a named declaration'`（:42）・ `"should include a representation of the value's type"`（:84）などで確かめます。`metadata_spec.ts` の `describe('ngtsc setClassMetadata converter')`（:23）は 8 つの it（`'should not convert non-angular decorators to metadata'`（:92）は「クラス」に Angular でないデコレーターだけがある場合で、メンバーの場合は試していません）。`util_spec.ts` は `unwrapExpression` の 4 つだけです。
- 結合テスト：`test/ngtsc/ngtsc_spec.ts` の setClassMetadata の it（`'should not emit setClassMetadata calls for all types when supportTestBed is false'`（:6440）ほか）と、`local_compilation_spec.ts` の `'should place the correct value of encapsulation into the component def - case of ViewEncapsulation.ShadowDom'`（:947）など 4 つ。

📄 `ターミナル（../angular で実行）`

```
cd ../angular
pnpm bazel test //packages/compiler-cli/src/ngtsc/annotations/common/test \
  //packages/compiler-cli/test/ngtsc:ngtsc \
  --nocache_test_results --test_output=all \
  '--test_arg=--filter=setClassMetadata|correct value of encapsulation into the component def|schemas. in component and module defs'
```

📄 `出力（抜粋。2026-12-02 に実行）`

```
==================== Test output for //packages/compiler-cli/src/ngtsc/annotations/common/test:test:
Ran 32 of 52 specs
32 specs, 0 failures
==================== Test output for //packages/compiler-cli/test/ngtsc:ngtsc (shard 1 of 4):
Ran 18 of 6676 specs
18 specs, 0 failures
==================== Test output for //packages/compiler-cli/test/ngtsc:ngtsc (shard 3 of 4):
Ran 19 of 6677 specs
19 specs, 0 failures
==================== Test output for //packages/compiler-cli/test/ngtsc:ngtsc (shard 4 of 4):
Ran 30 of 6688 specs
30 specs, 0 failures
==================== Test output for //packages/compiler-cli/test/ngtsc:ngtsc (shard 2 of 4):
Ran 29 of 6687 specs
29 specs, 0 failures
//packages/compiler-cli/src/ngtsc/annotations/common/test:test           PASSED in 0.8s
//packages/compiler-cli/test/ngtsc:ngtsc                                 PASSED in 3.2s
```

フィルタは両方のターゲットにかかるので、common/test でも名前に「setClassMetadata」を含む metadata\_spec.ts の 8 つの it × 4 つのファイルシステム = 32 件だけが走りました（全体は 52 件で、フィルタ無しでも 52 件 0 失敗）。結合テストは 4 つの shard の合計 96 件、外れたのは 6658 件で、足すとこのターゲットの spec の総数 6754 です。

1. **local の encapsulation の別名**

   evaluation.ts の `resolveEncapsulationEnumValueLocally`（54 行目）は文字列で比べるので、別名の import を見るには `ts.Identifier` の import をたどる必要があります。`tryUnwrapForwardRef`（3 節）と同じ `reflector.getImportOfIdentifier` を使う形が近く、spec は local\_compilation\_spec.ts の :947 の it の隣に `import {ViewEncapsulation as VE}` の it を足します。
2. **空の propDecorators**

   metadata.ts の 107〜112 行目で、絞り込んだ配列が空ならキーを足さないようにするなら、metadata\_spec.ts の 92 行目の隣に「メンバーに Angular でないデコレーターだけ」の it を足します。
3. **診断の文を変えるとき**

   NG1010 の文は diagnostics.ts の `createValueHasWrongTypeError` の 1 か所ですが、ngtsc\_spec.ts の「Value is of type」を比べる it（:2628・:2636・:2644・:3049 など）が文字列で比べているので、そちらも合わせて直します。

## 聞かれそうな質問

**Q. 「Value could not be determined statically」は何が分からなかったのですか？**

評価器が値を出せず `DynamicValue` になったということです。diagnostics.ts 95〜97 行目で、この文と一緒に `traceDynamicValue` がたどった「どこで分からなくなったか」が 関連する場所として付きます。関数の呼び出しの結果や、宣言だけの `declare const` などが典型です。

**Q. forwardRef はどこで、どうほどかれますか？**

2 つの道があります。評価器の中では `createForwardRefResolver` が、構文だけで済ませたいときは util.ts 216〜243 行目の `tryUnwrapForwardRef` が、どちらも 183〜205 行目の `expandForwardRef` で `() => X` の `X` を取り出します。本体が `return` 1 文の `{}` でも通ります。

**Q. providers に書いたのに NG2005 にならないクラスがあるのはなぜですか？**

util.ts 365〜378 行目で調べるのは、クラスそのものと `deps` の無い `useClass` だけだからです。`useFactory`・`deps` 付きの `useClass`・ .d.ts のクラス・引数の無いコンストラクタのクラスは調べません。

**Q. ɵsetClassMetadata を出さないようにできますか？**

コンパイラの option `supportTestBed: false` で出なくなります（記録の「supportTestBed: false」）。各 handler は `includeClassMetadata` が偽のとき `extractClassMetadata` を呼びません。partial のコンパイルではこの option を偽にできません（`NgCompiler` が止める）。出しても `ngDevMode` の条件で包まれているので、本番のビルドでは消えます。

**Q. schemas に自分で作った SchemaMetadata を書けないのはなぜですか？**

schema.ts 36〜59 行目が、@angular/core の宣言への参照で、名前が `CUSTOM_ELEMENTS_SCHEMA` か `NO_ERRORS_SCHEMA` のものだけを認めるからです。自前のオブジェクトは評価すると参照でなくなり、29 行目で「must be an array of schemas」になります。

## 読み終えて

- デコレーターや `forwardRef` の見分けは import 元の名前で行い、.d.ts の改名（`$1`）も許す
- NG1010 は `createValueHasWrongTypeError` の 1 か所で作り、2 段目の文は値の種類（DynamicValue・参照・その他）で決まる
- experimental-local の encapsulation は式の文字列で比べるので、別名の import では Emulated に落ちる
- NG2005 の対象はクラスそのものと deps の無い `useClass` だけ。NG6007 はクラス名を指し、NgModule ごとの場所は関連情報に付く
- `extractClassMetadata` は Angular のデコレーターだけを残すが、Angular でないデコレーターだけのメンバーも空の配列のキーとして残る

---

← 前: [@Injectable と @Pipe と @Service：injectable.ts・pipe.ts・service.ts と DI の道具](10-anx-injectable-pipe.md)  
次: [spec と issue を読む：handler を固めているもの](12-anx-tests-issues.md) →
