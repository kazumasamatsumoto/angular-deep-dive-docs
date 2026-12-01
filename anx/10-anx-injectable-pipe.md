[目次](../README.md) › [デコレーターの解析の読み残し：@Component・@Directive・@NgModule・@Injectable の handler を行で埋める](README.md) › 第 10 回 / 全 12 回

# @Injectable と @Pipe と @Service：injectable.ts・pipe.ts・service.ts と DI の道具

> annotations/src/injectable.ts・pipe.ts・service.ts、common/src/di.ts・injectable\_registry.ts：providedIn・useClass・useFactory などの読み取り、コンストラクタの引数の DI のメタデータ、@Pipe の name と pure、ɵprov と ɵfac の書き出し。

angular/angular · 読了 約 12 分 · 発展 · [サイトで読む（デモが動きます）](https://angular-deep-dive-cyan.vercel.app/chapter/anx-injectable-pipe)

---

`@Injectable`・`@Pipe`・`@Service` の 3 つの handler のうち、まだ引かれていない行を読みます。analyze の結果の器と handler の並び、`InjectableClassRegistry`（「このクラスは DI で作れるか」の台帳）への登録と問い合わせ、デコレーターの引数の端（引数の数・`forwardRef`・`deps` の中のデコレーター）、注入できない引数の診断の文の作り方、compile の 3 つの形と `static ɵprov` の重複の扱いです。ɵprov の factory の選び方は[@Injectable のコンパイルの章](../di/05-di-injectable-compile.md)、ɵfac の中身は[ファクトリの章](../di/04-di-factory.md)、`@Pipe` の analyze と register は[メタデータの登録の章](../ngtsc/10-ngtsc-metadata-registry.md)で読みました。

読む対象は `packages/compiler-cli/src/ngtsc/annotations/src/injectable.ts`・`pipe.ts`・`service.ts`、`annotations/common/src/di.ts`・`injectable_registry.ts` です。引用は 8576f161ae4（22.2.0-next.7）、記録は npm の @angular/compiler-cli 22.2.7 です。この章のファイルは、タグ v22.2.7 との `git diff` に出ません。

1. [1. @Component を読む](01-anx-component-analyze.md)
2. [2. コンポーネントを解決して書き出す](02-anx-component-resolve.md)
3. [3. templateUrl と styleUrls を読む](03-anx-component-resources.md)
4. [4. @Directive の共通の解析（1）](04-anx-directive-shared-host.md)
5. [5. @Directive の共通の解析（2）](05-anx-directive-shared-io.md)
6. [6. 関数で書く API を見つける](06-anx-signal-apis.md)
7. [7. DirectiveDecoratorHandler の残り](07-anx-directive-handler-rest.md)
8. [8. @NgModule を読む](08-anx-ngmodule-analyze.md)
9. [9. NgModule を解決して書き出す](09-anx-ngmodule-resolve.md)
10. **10. @Injectable と @Pipe と @Service**（この章）
11. [11. handler が共有する道具と診断](11-anx-common-tools.md)
12. [12. spec と issue](12-anx-tests-issues.md)

## 1. 3 つの handler の器と並び

📄 `angular/packages/compiler-cli/src/ngtsc/annotations/src/injectable.ts` L59–91 （▶ の行: 60, 62–63, 72, 84, 88, 90）

```ts
59 │ export interface InjectableHandlerData {
60 ▶   meta: R3InjectableMetadata;
61 │   classMetadata: R3ClassMetadata | null;
62 ▶   ctorDeps: R3DependencyMetadata[] | 'invalid' | null;
63 ▶   needsFactory: boolean;
64 │ }
65 │ 
66 │ /**
67 │  * Adapts the `compileInjectable` compiler for `@Injectable` decorators to the Ivy compiler.
68 │  */
69 │ export class InjectableDecoratorHandler implements DecoratorHandler<
70 │   Decorator,
71 │   InjectableHandlerData,
72 ▶   null,
73 │   unknown
74 │ > {
75 │   constructor(
76 │     private reflector: ReflectionHost,
77 │     private evaluator: PartialEvaluator,
78 │     private isCore: boolean,
79 │     private strictCtorDeps: boolean,
80 │     private injectableRegistry: InjectableClassRegistry,
81 │     private perf: PerfRecorder,
82 │     private includeClassMetadata: boolean,
83 │     private readonly compilationMode: CompilationMode,
84 ▶     /**
85 │      * What to do if the injectable already contains a ɵprov property.
86 │      *
87 │      * If true then an error diagnostic is reported.
88 ▶      * If false then there is no error and a new ɵprov property is not added.
89 │      */
90 ▶     private errorOnDuplicateProv = true,
91 │   ) {}
```

`InjectableHandlerData` は 4 つだけです。60 行目の `meta` が `compileInjectable` に渡る分、62 行目の `ctorDeps` はコンストラクタの依存で、配列・`'invalid'`（注入できない引数がある）・`null`（コンストラクタが無い）の 3 通り、63 行目の `needsFactory` は ɵfac を出すかです。72 行目、意味のグラフの記号の型は `null`（差分ビルドの記号を作らない）です。

84〜90 行目の `errorOnDuplicateProv` は、クラスに `static ɵprov` が既にあるときに「エラーにする（真）／何もせず ɵprov を足さない（偽）」を選ぶ引数で、既定は真です。`NgCompiler` がこの handler を作るときは 8 個の引数しか渡さないので、ngtsc では常に真です（偽を渡すのは単体テストの 1 か所）。

📄 `angular/packages/compiler-cli/src/ngtsc/annotations/src/injectable.ts` L93–113 （▶ の行: 93, 103）

```ts
 93 ▶   readonly precedence = HandlerPrecedence.SHARED;
 94 │   readonly name = 'InjectableDecoratorHandler';
 95 │ 
 96 │   detect(
 97 │     node: ClassDeclaration,
 98 │     decorators: Decorator[] | null,
 99 │   ): DetectResult<Decorator> | undefined {
100 │     if (!decorators) {
101 │       return undefined;
102 │     }
103 ▶     const decorator = findAngularDecorator(decorators, 'Injectable', this.isCore);
104 │     if (decorator !== undefined) {
105 │       return {
106 │         trigger: decorator.node,
107 │         decorator: decorator,
108 │         metadata: decorator,
109 │       };
110 │     } else {
111 │       return undefined;
112 │     }
113 │   }
```

93 行目、優先度は `HandlerPrecedence.SHARED` です。PRIMARY（`@Component`・`@Directive`・`@Pipe`・`@NgModule`）と同じクラスに付いても衝突しません （優先度の扱いは[解析の章](../ngtsc/07-ngtsc-trait-analyze.md)）。同じクラスに 2 つの handler が付くと ɵfac を 2 回作りかねないので、`needsFactory` は「@angular/core のデコレーターが `Injectable` だけか」で決まります。デモの「@Component と一緒に付ける」で、`needsFactory: false`、出力の ɵfac は 1 つで、ɵcmp と ɵprov が並びます。

📄 `angular/packages/compiler-cli/src/ngtsc/annotations/src/pipe.ts` L37–58 （▶ の行: 44, 46–47, 56–57）

```ts
37 │ import {
38 │   compileDeclareFactory,
39 │   compileNgFactoryDefField,
40 │   compileResults,
41 │   createValueHasWrongTypeError,
42 │   extractClassMetadata,
43 │   findAngularDecorator,
44 ▶   getValidConstructorDependencies,
45 │   InjectableClassRegistry,
46 ▶   makeDuplicateDeclarationError,
47 ▶   parseStandaloneOption,
48 │   toFactoryMetadata,
49 │   unwrapExpression,
50 │   wrapTypeReference,
51 │ } from '../common';
52 │ 
53 │ export interface PipeHandlerData {
54 │   meta: R3PipeMetadata;
55 │   classMetadata: R3ClassMetadata | null;
56 ▶   pipeNameExpr: ts.Expression | null;
57 ▶   decorator: ts.Decorator | null;
58 │ }
```

pipe.ts が common から借りる道具です。44 行目 `getValidConstructorDependencies`（4 節）で、pipe のコンストラクタは `@Injectable()` と違って常に厳しく検査されます。46 行目 `makeDuplicateDeclarationError` は「2 つの NgModule で宣言した」の NG6007（デモの「standalone: false と NgModule」）、47 行目 `parseStandaloneOption` は `standalone` の読み取りです。56 行目の `pipeNameExpr` は診断の位置を指すための元の式、57 行目の `decorator` は言語サービスなどがデコレーターの位置を引くための欄です。

📄 `angular/packages/compiler-cli/src/ngtsc/annotations/src/service.ts` L47–71 （▶ の行: 48–49, 58, 61, 66–67, 70）

```ts
47 │ export interface ServiceHandlerData {
48 ▶   meta: R3ServiceMetadata;
49 ▶   classMetadata: R3ClassMetadata | null;
50 │ }
51 │ 
52 │ /**
53 │  * Adapts the `compileService` compiler for `@Service` decorators to the Ivy compiler.
54 │  */
55 │ export class ServiceDecoratorHandler implements DecoratorHandler<
56 │   Decorator,
57 │   ServiceHandlerData,
58 ▶   null,
59 │   unknown
60 │ > {
61 ▶   constructor(
62 │     private reflector: ReflectionHost,
63 │     private evaluator: PartialEvaluator,
64 │     private isCore: boolean,
65 │     private perf: PerfRecorder,
66 ▶     private includeClassMetadata: boolean,
67 ▶     private readonly compilationMode: CompilationMode,
68 │   ) {}
69 │ 
70 ▶   readonly precedence = HandlerPrecedence.SHARED;
71 │   readonly name = 'ServiceDecoratorHandler';
```

`ServiceDecoratorHandler` の器は `meta` と `classMetadata` の 2 つで、`ctorDeps` がありません（48〜49 行目）。61〜68 行目のコンストラクタも、`InjectableClassRegistry` と `strictCtorDeps` を受け取りません。コンストラクタの依存を読まないので、登録する中身が無いからです。この handler には `register` メソッド自体がありません。

## 2. register・resolve と InjectableClassRegistry

📄 `angular/packages/compiler-cli/src/ngtsc/annotations/src/injectable.ts` L147–159 （▶ の行: 152–153, 156–157）

```ts
147 │   symbol(): null {
148 │     return null;
149 │   }
150 │ 
151 │   register(node: ClassDeclaration, analysis: InjectableHandlerData): void {
152 ▶     if (this.compilationMode === CompilationMode.LOCAL) {
153 ▶       return;
154 │     }
155 │ 
156 ▶     this.injectableRegistry.registerInjectable(node, {
157 ▶       ctorDeps: analysis.ctorDeps,
158 │     });
159 │   }
```

📄 `angular/packages/compiler-cli/src/ngtsc/annotations/src/injectable.ts` L161–186 （▶ の行: 165, 169–170, 176, 180）

```ts
161 │   resolve(
162 │     node: ClassDeclaration,
163 │     analysis: Readonly<InjectableHandlerData>,
164 │   ): ResolveResult<unknown> {
165 ▶     if (this.compilationMode === CompilationMode.LOCAL) {
166 │       return {};
167 │     }
168 │ 
169 ▶     if (requiresValidCtor(analysis.meta)) {
170 ▶       const diagnostic = checkInheritanceOfInjectable(
171 │         node,
172 │         this.injectableRegistry,
173 │         this.reflector,
174 │         this.evaluator,
175 │         this.strictCtorDeps,
176 ▶         'Injectable',
177 │       );
178 │       if (diagnostic !== null) {
179 │         return {
180 ▶           diagnostics: [diagnostic],
181 │         };
182 │       }
183 │     }
184 │ 
185 │     return {};
186 │   }
```

152〜154 行目、ローカルのコンパイル（`experimental-local`）では登録しません。それ以外は 156 行目で `ctorDeps` を台帳に書きます。resolve は 169 行目、`use*` を 1 つも書いていないときだけ、170 行目の `checkInheritanceOfInjectable` で 「コンストラクタを親から継承していて、親の引数が DI に合わない」を検査します（中身は[継承の章](../hdi/03-hdi-inherit-compile.md)）。この検査が親の `ctorDeps` を引くのが、次の台帳です。

📄 `angular/packages/compiler-cli/src/ngtsc/annotations/common/src/injectable_registry.ts` L15–34 （▶ の行: 16, 24, 31–32）

```ts
15 │ export interface InjectableMeta {
16 ▶   ctorDeps: R3DependencyMetadata[] | 'invalid' | null;
17 │ }
18 │ 
19 │ /**
20 │  * Registry that keeps track of classes that can be constructed via dependency injection (e.g.
21 │  * injectables, directives, pipes).
22 │  */
23 │ export class InjectableClassRegistry {
24 ▶   private classes = new Map<ClassDeclaration, InjectableMeta>();
25 │ 
26 │   constructor(
27 │     private host: ReflectionHost,
28 │     private isCore: boolean,
29 │   ) {}
30 │ 
31 ▶   registerInjectable(declaration: ClassDeclaration, meta: InjectableMeta): void {
32 ▶     this.classes.set(declaration, meta);
33 │   }
34 │ 
```

📄 `angular/packages/compiler-cli/src/ngtsc/annotations/common/src/injectable_registry.ts` L35–53 （▶ の行: 39–40, 43, 47, 49, 51）

```ts
35 │   getInjectableMeta(declaration: ClassDeclaration): InjectableMeta | null {
36 │     // Figure out whether the class is injectable based on the registered classes, otherwise
37 │     // fall back to looking at its members since we might not have been able to register the class
38 │     // if it was compiled in another compilation unit.
39 ▶     if (this.classes.has(declaration)) {
40 ▶       return this.classes.get(declaration)!;
41 │     }
42 │ 
43 ▶     if (!hasInjectableFields(declaration, this.host)) {
44 │       return null;
45 │     }
46 │ 
47 ▶     const ctorDeps = getConstructorDependencies(declaration, this.host, this.isCore);
48 │     const meta: InjectableMeta = {
49 ▶       ctorDeps: unwrapConstructorDependencies(ctorDeps),
50 │     };
51 ▶     this.classes.set(declaration, meta);
52 │     return meta;
53 │   }
```

1. **登録（31〜33 行目）**

   クラスの宣言をキーに `{ctorDeps}` を `Map` に入れるだけです。書くのは `@Injectable`（156 行目）のほか、ディレクティブ・コンポーネント・pipe・NgModule の register です（[第 7 回](07-anx-directive-handler-rest.md)の 2 節）。`@Service` は書きません。
2. **問い合わせ：登録済み（39〜41 行目）**

   今回のコンパイルで解析したクラスなら、その値をそのまま返します。
3. **問い合わせ：登録が無い（43〜52 行目）**

   別のコンパイル（.d.ts）から来たクラスは登録されていないので、36〜38 行目のコメントのとおりメンバーを見ます。43 行目の `hasInjectableFields` は「static の `ɵprov` か `ɵfac` があるか」で、無ければ `null`（DI で作れない）。あれば 47〜49 行目でコンストラクタの依存を読み、注入できない引数があれば `'invalid'` にして、51 行目で台帳に残します。

問い合わせるのは、`providers: [X]` の X にファクトリがあるかを調べる `getProviderDiagnostics`（NG2005。[@Injectable のコンパイルの章](../di/05-di-injectable-compile.md)の 6 節）と、継承の検査の 2 か所です。

## 3. デコレーターの引数の端

📄 `angular/packages/compiler-cli/src/ngtsc/annotations/src/injectable.ts` L340–365 （▶ の行: 341, 343–344, 360, 362–363）

```ts
340 │   } else {
341 ▶     throw new FatalDiagnosticError(
342 │       ErrorCode.DECORATOR_ARITY_WRONG,
343 ▶       decorator.args[2],
344 ▶       'Too many arguments to @Injectable',
345 │     );
346 │   }
347 │ }
348 │ 
349 │ /**
350 │  * Get the `R3ProviderExpression` for this `expression`.
351 │  *
352 │  * The `useValue`, `useExisting` and `useClass` properties might be wrapped in a `ForwardRef`, which
353 │  * needs to be unwrapped. This function will do that unwrapping and set a flag on the returned
354 │  * object to indicate whether the value needed unwrapping.
355 │  */
356 │ function getProviderExpression(
357 │   expression: ts.Expression,
358 │   reflector: ReflectionHost,
359 │ ): MaybeForwardRefExpression {
360 ▶   const forwardRefValue = tryUnwrapForwardRef(expression, reflector);
361 │   return createMayBeForwardRefExpression(
362 ▶     new WrappedNodeExpr(forwardRefValue ?? expression),
363 ▶     forwardRefValue !== null ? ForwardRefHandling.Unwrapped : ForwardRefHandling.None,
364 │   );
365 │ }
```

341〜345 行目は「引数が 2 つ以上」のときの `DECORATOR_ARITY_WRONG` です。診断の位置に 343 行目の `decorator.args[2]`（3 つ目の引数）を渡しています。引数がちょうど 2 つなら `args[2]` は `undefined` で、診断の位置が無いまま `FatalDiagnosticError` を作ります。デモの「引数を 2 つ渡す」（TypeScript の TS2554 を `// @ts-ignore` で消した入力）では、NG1002 にならず、診断を作る所で `Cannot read properties of undefined (reading 'getSourceFile')` の例外になりました。service.ts の 272 行目（5 節）も同じ形です。

356〜365 行目の `getProviderExpression` は `useValue`・`useExisting`・`useClass`（と `providedIn`）の式を包みます。360 行目で `forwardRef(() => X)` なら中の `X` を取り出し、363 行目で「外した」しるし（`ForwardRefHandling.Unwrapped`、値は 2）を付けます。デモの「useValue と useExisting（forwardRef）」の記録で `meta.useExisting` が `Later forwardRef=2` になり、出力は `i0.ɵɵinject(Later)` です。`useFactory` だけはこの関数を通らず、式をそのまま包みます（`forwardRef` を外さない）。

📄 `angular/packages/compiler-cli/src/ngtsc/annotations/src/injectable.ts` L367–382 （▶ の行: 375–377）

```ts
367 │ function extractInjectableCtorDeps(
368 │   clazz: ClassDeclaration,
369 │   meta: R3InjectableMetadata,
370 │   decorator: Decorator,
371 │   reflector: ReflectionHost,
372 │   isCore: boolean,
373 │   strictCtorDeps: boolean,
374 │ ) {
375 ▶   if (decorator.args === null) {
376 ▶     throw new FatalDiagnosticError(
377 ▶       ErrorCode.DECORATOR_NOT_CALLED,
378 │       decorator.node,
379 │       '@Injectable must be called',
380 │     );
381 │   }
382 │ 
```

375〜381 行目は `@Injectable`（括弧なし）を止める検査ですが、ここには来ません。analyze は先に `extractInjectableMetadata` を呼び、その最初で同じ検査をして投げるからです（[@Injectable のコンパイルの章](../di/05-di-injectable-compile.md)で引いた `extractInjectableMetadata` の冒頭）。この後ろの、引数の有無と `strictCtorDeps` で緩い／厳しいを分ける部分もその章で読みました。

📄 `angular/packages/compiler-cli/src/ngtsc/annotations/src/injectable.ts` L427–445 （▶ の行: 429–432, 443）

```ts
427 │ function getDep(dep: ts.Expression, reflector: ReflectionHost): R3DependencyMetadata {
428 │   const meta: R3DependencyMetadata = {
429 ▶     token: new WrappedNodeExpr(dep),
430 ▶     attributeNameType: null,
431 ▶     host: false,
432 ▶     optional: false,
433 │     self: false,
434 │     skipSelf: false,
435 │   };
436 │ 
437 │   function maybeUpdateDecorator(
438 │     dec: ts.Identifier,
439 │     reflector: ReflectionHost,
440 │     token?: ts.Expression,
441 │   ): boolean {
442 │     const source = reflector.getImportOfIdentifier(dec);
443 ▶     if (source === null || source.from !== '@angular/core') {
444 │       return false;
445 │     }
```

`deps: [...]` の 1 要素を `R3DependencyMetadata` にする `getDep` の前半です。429〜434 行目が既定値で、`host` は 431 行目の `false` から始まります。443 行目、@angular/core から import した名前だけをデコレーターとして扱います。この後ろの `switch` が見る名前は `Inject`・`Optional`・`SkipSelf`・`Self` の 4 つで、`Host` がありません。

> [!WARNING]
> **ハマりどころ**
>
> デモの「useFactory と deps」で `deps: [..., [Host, Dep]]` と書くと、記録の `meta.deps` の 3 つ目は `host: false` で、出力は `i0.ɵɵinject(Dep)`（フラグなし）でした。`Host` は `switch` の既定の枝で `false` を返し、トークンとして扱われたあと、次の要素 `Dep` で上書きされます。JIT で同じ配列を読む `core/src/di/jit/util.ts` の `reflectDependency` は、`Host` を `host = true` にします。AOT と JIT で読み方が違うという事実だけを記録します。

## 4. 注入できない引数の診断：di.ts

📄 `angular/packages/compiler-cli/src/ngtsc/annotations/common/src/di.ts` L24–37 （▶ の行: 24, 26, 29–30, 34, 36）

```ts
24 ▶ export type ConstructorDeps =
25 │   | {
26 ▶       deps: R3DependencyMetadata[];
27 │     }
28 │   | {
29 ▶       deps: null;
30 ▶       errors: ConstructorDepError[];
31 │     };
32 │ 
33 │ export interface ConstructorDepError {
34 ▶   index: number;
35 │   param: CtorParameter;
36 ▶   reason: UnavailableValue;
37 │ }
```

📄 `angular/packages/compiler-cli/src/ngtsc/annotations/common/src/di.ts` L153–162 （▶ の行: 158, 160）

```ts
153 │ export function getValidConstructorDependencies(
154 │   clazz: ClassDeclaration,
155 │   reflector: ReflectionHost,
156 │   isCore: boolean,
157 │ ): R3DependencyMetadata[] | null {
158 ▶   return validateConstructorDependencies(
159 │     clazz,
160 ▶     getConstructorDependencies(clazz, reflector, isCore),
161 │   );
162 │ }
```

`getConstructorDependencies`（[ファクトリの章](../di/04-di-factory.md)）は `ConstructorDeps` を返します。全部の引数にトークンがあれば 26 行目の `{deps}`、1 つでも無ければ 29〜30 行目の `{deps: null, errors}` で、`errors` の 1 つは 34〜36 行目の「何番目の・どの引数が・なぜ」です。153〜162 行目の `getValidConstructorDependencies` は、読む（160 行目）と検査（158 行目の `validateConstructorDependencies`）を 1 つにした近道で、pipe・NgModule・引数なしの `@Injectable()` を `strictInjectionParameters` で厳しく見るときに使います。検査で誤りがあれば、次の関数で診断にして投げます。

📄 `angular/packages/compiler-cli/src/ngtsc/annotations/common/src/di.ts` L191–227 （▶ の行: 195, 198–200, 205, 217, 219）

```ts
191 │ function createUnsuitableInjectionTokenError(
192 │   clazz: ClassDeclaration,
193 │   error: ConstructorDepError,
194 │ ): FatalDiagnosticError {
195 ▶   const {param, index, reason} = error;
196 │   let chainMessage: string | undefined = undefined;
197 │   let hints: ts.DiagnosticRelatedInformation[] | undefined = undefined;
198 ▶   switch (reason.kind) {
199 ▶     case ValueUnavailableKind.UNSUPPORTED:
200 ▶       chainMessage = 'Consider using the @Inject decorator to specify an injection token.';
201 │       hints = [
202 │         makeRelatedInformation(reason.typeNode, 'This type is not supported as injection token.'),
203 │       ];
204 │       break;
205 ▶     case ValueUnavailableKind.NO_VALUE_DECLARATION:
206 │       chainMessage = 'Consider using the @Inject decorator to specify an injection token.';
207 │       hints = [
208 │         makeRelatedInformation(
209 │           reason.typeNode,
210 │           'This type does not have a value, so it cannot be used as injection token.',
211 │         ),
212 │       ];
213 │       if (reason.decl !== null) {
214 │         hints.push(makeRelatedInformation(reason.decl, 'The type is declared here.'));
215 │       }
216 │       break;
217 ▶     case ValueUnavailableKind.TYPE_ONLY_IMPORT:
218 │       chainMessage =
219 ▶         'Consider changing the type-only import to a regular import, or use the @Inject decorator to specify an injection token.';
220 │       hints = [
221 │         makeRelatedInformation(
222 │           reason.typeNode,
223 │           'This type is imported using a type-only import, which prevents it from being usable as an injection token.',
224 │         ),
225 │         makeRelatedInformation(reason.node, 'The type-only import occurs here.'),
226 │       ];
227 │       break;
```

📄 `angular/packages/compiler-cli/src/ngtsc/annotations/common/src/di.ts` L228–264 （▶ の行: 238, 242, 249, 254, 256, 263）

```ts
228 │     case ValueUnavailableKind.NAMESPACE:
229 │       chainMessage = 'Consider using the @Inject decorator to specify an injection token.';
230 │       hints = [
231 │         makeRelatedInformation(
232 │           reason.typeNode,
233 │           'This type corresponds with a namespace, which cannot be used as injection token.',
234 │         ),
235 │         makeRelatedInformation(reason.importClause, 'The namespace import occurs here.'),
236 │       ];
237 │       break;
238 ▶     case ValueUnavailableKind.UNKNOWN_REFERENCE:
239 │       chainMessage = 'The type should reference a known declaration.';
240 │       hints = [makeRelatedInformation(reason.typeNode, 'This type could not be resolved.')];
241 │       break;
242 ▶     case ValueUnavailableKind.MISSING_TYPE:
243 │       chainMessage =
244 │         'Consider adding a type to the parameter or use the @Inject decorator to specify an injection token.';
245 │       break;
246 │   }
247 │ 
248 │   const chain: ts.DiagnosticMessageChain = {
249 ▶     messageText: `No suitable injection token for parameter '${param.name || index}' of class '${
250 │       clazz.name.text
251 │     }'.`,
252 │     category: ts.DiagnosticCategory.Error,
253 │     code: 0,
254 ▶     next: [
255 │       {
256 ▶         messageText: chainMessage,
257 │         category: ts.DiagnosticCategory.Message,
258 │         code: 0,
259 │       },
260 │     ],
261 │   };
262 │ 
263 ▶   return new FatalDiagnosticError(ErrorCode.PARAM_MISSING_TOKEN, param.nameNode, chain, hints);
264 │ }
```

198 行目、トークンが無い理由（`reason.kind`）ごとに、次の一手の文（`chainMessage`）と、位置つきの補足（`hints`）を選びます。

| 理由 | 例 | 次の一手の文 |
| --- | --- | --- |
| `UNSUPPORTED`（199 行目） | `name: string` のような型 | @Inject でトークンを指定する |
| `NO_VALUE_DECLARATION`（205 行目） | interface の型 | 同上。宣言の位置も補足に足す（213〜215 行目） |
| `TYPE_ONLY_IMPORT`（217 行目） | `import type {X}` | 普通の import にするか @Inject（219 行目） |
| `NAMESPACE`（228 行目） | `import * as ns` の名前空間そのもの | @Inject |
| `UNKNOWN_REFERENCE`（238 行目） | 解決できない型 | 既知の宣言を指す |
| `MISSING_TYPE`（242 行目） | 型の書いていない引数 | 型を書くか @Inject。補足は無し |

249 行目で作る文の 1 段目は `param.name` が無ければ番号（`index`）を使います。254〜260 行目で次の一手の文を 2 段目に置き、263 行目で `PARAM_MISSING_TOKEN`（画面では NG2003）として引数の名前の位置に投げます。デモの「注入できない引数（strictInjectionParameters）」の診断が、1 段目と 2 段目の 2 行になっているのがこの形です。同じ入力を `@Injectable()`（引数なし）にすると、緩い側に入って診断は出ず、ɵfac が `ɵɵinvalidFactory()` になります（ファクトリの章）。

## 5. compile の 3 つの形と、static ɵprov の重複

📄 `angular/packages/compiler-cli/src/ngtsc/annotations/src/injectable.ts` L188–219 （▶ の行: 190–192, 203–205, 213–215）

```ts
188 │   compileFull(node: ClassDeclaration, analysis: Readonly<InjectableHandlerData>): CompileResult[] {
189 │     return this.compile(
190 ▶       compileNgFactoryDefField,
191 ▶       (meta) => compileInjectable(meta, false),
192 ▶       compileClassMetadata,
193 │       node,
194 │       analysis,
195 │     );
196 │   }
197 │ 
198 │   compilePartial(
199 │     node: ClassDeclaration,
200 │     analysis: Readonly<InjectableHandlerData>,
201 │   ): CompileResult[] {
202 │     return this.compile(
203 ▶       compileDeclareFactory,
204 ▶       compileDeclareInjectableFromMetadata,
205 ▶       compileDeclareClassMetadata,
206 │       node,
207 │       analysis,
208 │     );
209 │   }
210 │ 
211 │   compileLocal(node: ClassDeclaration, analysis: Readonly<InjectableHandlerData>): CompileResult[] {
212 │     return this.compile(
213 ▶       compileNgFactoryDefField,
214 ▶       (meta) => compileInjectable(meta, false),
215 ▶       compileClassMetadata,
216 │       node,
217 │       analysis,
218 │     );
219 │   }
```

3 つの compile は、共通の `compile` に「ɵfac を作る関数・ɵprov を作る関数・`ɵsetClassMetadata` を作る関数」を渡すだけです。partial だけが 203〜205 行目の `compileDeclare*` で、出力は `ɵɵngDeclareFactory`・`ɵɵngDeclareInjectable`・`ɵɵngDeclareClassMetadata` になります（デモの「full と partial」）。local（213〜215 行目）は full（190〜192 行目）と同じ関数です。

📄 `angular/packages/compiler-cli/src/ngtsc/annotations/src/service.ts` L138–174 （▶ の行: 141, 151, 161, 168, 170）

```ts
138 │   compileFull(node: ClassDeclaration, analysis: Readonly<ServiceHandlerData>): CompileResult[] {
139 │     return this.compile(
140 │       compileNgFactoryDefField,
141 ▶       (meta) => compileService(meta, false),
142 │       compileClassMetadata,
143 │       node,
144 │       analysis,
145 │     );
146 │   }
147 │ 
148 │   compilePartial(node: ClassDeclaration, analysis: Readonly<ServiceHandlerData>): CompileResult[] {
149 │     return this.compile(
150 │       compileDeclareFactory,
151 ▶       compileDeclareServiceFromMetadata,
152 │       compileDeclareClassMetadata,
153 │       node,
154 │       analysis,
155 │     );
156 │   }
157 │ 
158 │   compileLocal(node: ClassDeclaration, analysis: Readonly<ServiceHandlerData>): CompileResult[] {
159 │     return this.compile(
160 │       compileNgFactoryDefField,
161 ▶       (meta) => compileService(meta, false),
162 │       compileClassMetadata,
163 │       node,
164 │       analysis,
165 │     );
166 │   }
167 │ 
168 ▶   private compile(
169 │     compileFactoryFn: CompileFactoryFn,
170 ▶     compileServiceFn: (meta: R3ServiceMetadata) => R3CompiledExpression,
171 │     compileClassMetadataFn: CompileClassMetadataFn,
172 │     node: ClassDeclaration,
173 │     analysis: Readonly<ServiceHandlerData>,
174 │   ): CompileResult[] {
```

📄 `angular/packages/compiler-cli/src/ngtsc/annotations/src/service.ts` L194–208 （▶ の行: 195–197, 199）

```ts
194 │ 
195 ▶     if (ɵprov === undefined) {
196 ▶       // Only add a new ɵprov if there is not one already
197 ▶       const res = compileServiceFn(analysis.meta);
198 │       results.push({
199 ▶         name: 'ɵprov',
200 │         initializer: res.expression,
201 │         statements: res.statements,
202 │         type: res.type,
203 │         deferrableImports: null,
204 │       });
205 │     }
206 │ 
207 │     return results;
208 │   }
```

`@Service` も同じ組み立てで、ɵprov を作る関数が `compileService`（151 行目は `compileDeclareServiceFromMetadata`）です。195 行目の `if (ɵprov === undefined)` は常に真です。直前の行（[@Injectable のコンパイルの章](../di/05-di-injectable-compile.md)で引いた `compile` の前半）で、`ɵprov` があれば必ず投げているからです。196 行目のコメントは injectable.ts の写しで、`@Service` には「足さずに済ませる」道がありません。

> [!WARNING]
> **ハマりどころ**
>
> static ɵprov を自分で書いたクラスの NG9001 は、analyze でも resolve でもなく compile の中で投げられます。analyze と resolve の `FatalDiagnosticError` は `TraitCompiler` が受け止めて診断にしますが、compile を呼ぶ側 （`TraitCompiler.compile`）には受け止める `try` がありません。記録では、`NgtscProgram.emit()` が例外のまま抜け（デモの「static ɵprov を自分で書く」の 2 つ）、`performCompilation` では位置の無い code 500 の「unknown error」として、スタックトレースの文で返りました（手元の記録 `t10a.mjs`）。annotations/test/injectable\_spec.ts の 22 行目の it は `handler.compileFull` を直接呼んで例外を受けるので、この道を通りません。

## 6. @Service の残り

📄 `angular/packages/compiler-cli/src/ngtsc/annotations/src/service.ts` L117–136 （▶ の行: 120, 125, 129, 133–135）

```ts
117 │ 
118 │     return {
119 │       analysis: {
120 ▶         meta: this.extractServiceMetadata(node, decorator),
121 │         classMetadata: this.includeClassMetadata
122 │           ? extractClassMetadata(node, this.reflector, this.isCore)
123 │           : null,
124 │       },
125 ▶       diagnostics,
126 │     };
127 │   }
128 │ 
129 ▶   symbol(): null {
130 │     return null;
131 │   }
132 │ 
133 ▶   resolve(node: ClassDeclaration): ResolveResult<unknown> {
134 ▶     const diagnostics = this.getDependencyInjectionDiagnostics(node);
135 ▶     return diagnostics === null ? {} : {diagnostics};
136 │   }
```

analyze は、デコレーターの衝突の診断（この前の行で作る NG1006）があっても 120 行目で `meta` を作り、125 行目で診断と一緒に返します。投げないので解析の結果は残り、診断はエラーなので compile はされません。133〜136 行目の resolve は、ローカルのコンパイルかどうかを見ずに `getDependencyInjectionDiagnostics` を呼びます（親をたどる所だけがローカルを見ます）。

> [!WARNING]
> **ハマりどころ**
>
> 衝突の検査（[@Injectable のコンパイルの章](../di/05-di-injectable-compile.md)で引いた analyze の前半）は、「@angular/core から来た、名前が `'Service'` でないデコレーター」を探します。この名前は手元の名前です。`import {Service as S}` と別名で書き、もう 1 つ自作のデコレーターを付けると（`@S() @Log()`）、`S` 自身が「Service でない Angular のデコレーター」に当たり、NG1006 になりました（デモの「別名の import + 自作のデコレーター」）。別名だけ（`@S()` 1 つ）や、別名なしで自作のデコレーターを足す形は通ります（手元の記録 `t10b.mjs`）。

📄 `angular/packages/compiler-cli/src/ngtsc/annotations/src/service.ts` L210–243 （▶ の行: 214, 216, 220, 227, 236）

```ts
210 │   /**
211 │    * Read metadata from the `@Service` decorator and produce the metadata needed to run
212 │    * `compileService`.
213 │    *
214 ▶    * A `null` return value indicates this is `@Service` has invalid data.
215 │    */
216 ▶   private extractServiceMetadata(clazz: ClassDeclaration, decorator: Decorator): R3ServiceMetadata {
217 │     const name = clazz.name.text;
218 │     const type = wrapTypeReference(clazz);
219 │     const typeArgumentCount = this.reflector.getGenericArityOfClass(clazz) || 0;
220 ▶     if (decorator.args === null) {
221 │       throw new FatalDiagnosticError(
222 │         ErrorCode.DECORATOR_NOT_CALLED,
223 │         decorator.node,
224 │         '@Service must be called',
225 │       );
226 │     }
227 ▶     if (decorator.args.length === 0) {
228 │       return {
229 │         name,
230 │         type,
231 │         typeArgumentCount,
232 │       };
233 │     } else if (decorator.args.length === 1) {
234 │       const metaNode = decorator.args[0];
235 │ 
236 ▶       if (!ts.isObjectLiteralExpression(metaNode)) {
237 │         throw new FatalDiagnosticError(
238 │           ErrorCode.DECORATOR_ARG_NOT_LITERAL,
239 │           metaNode,
240 │           '@Service argument must be an object literal',
241 │         );
242 │       }
243 │ 
```

📄 `angular/packages/compiler-cli/src/ngtsc/annotations/src/service.ts` L269–277 （▶ の行: 272）

```ts
269 │     } else {
270 │       throw new FatalDiagnosticError(
271 │         ErrorCode.DECORATOR_ARITY_WRONG,
272 ▶         decorator.args[2],
273 │         'Too many arguments to @Service',
274 │       );
275 │     }
276 │   }
277 │ 
```

📄 `angular/packages/compiler-cli/src/ngtsc/annotations/src/service.ts` L310–318 （▶ の行: 314–316）

```ts
310 │ }
311 │ 
312 │ function makeConstructorDependencyInjectionDiagnostic(node: ClassDeclaration): ts.Diagnostic {
313 │   return makeDiagnostic(
314 ▶     ErrorCode.SERVICE_CONSTRUCTOR_DI,
315 ▶     node.name,
316 ▶     '@Service class cannot use constructor dependency injection. Use the `inject` function instead.',
317 │   );
318 │ }
```

214 行目のコメントは「`null` を返したら不正」と言いますが、216 行目の戻り値の型にも本体にも `null` はなく、不正なら投げます（injectable.ts の `extractInjectableMetadata` の上のコメントと同じ写しです）。220 行目は括弧なしの `@Service`、227〜232 行目は引数なしで、`autoProvided` を持たない meta になります。272 行目は 3 節と同じ `args[2]` です。315 行目、NG2028 の位置はクラス名で、文は「inject 関数を使う」です。デモの「factory」の場面は、`factory` を書いていてもコンストラクタに引数があれば NG2028 になることを示しています。コンストラクタの引数の検査（`getDependencyInjectionDiagnostics`）は `meta.factory` を見ていません。

## 7. DEMO：3 つのデコレーターの形を切り替える

> **🧪 記録：@angular/compiler-cli 22.2.7 の NgtscProgram で emit した結果**
>
> これは記録です。記録のスクリプト（下。共通部分の rec.mjs と scene-lib.mjs は[第 7 回](07-anx-directive-handler-rest.md)に載せました）が、場面ごとに小さな `demo.ts` を書き、`NgtscProgram` の診断を集めて emit し、`TraitCompiler` の記録から analysis の一部を取り出しました。emit の途中で例外が投げられた場面は、診断の代わりに例外の 1 行目を「例外」として残しています。
>
> コンパイラの option（既定に足したもの）: `{}`
>
> ▶ [このデモはサイトで動かせます](https://angular-deep-dive-cyan.vercel.app/chapter/anx-injectable-pipe)

見比べると、次のことが分かります。

- 「providedIn: 'root' と引数の DI」：`@Optional() @Inject(TOKEN)` の引数は ctorDeps で `token: TOKEN, optional: true`、ɵfac では `ɵɵinject(TOKEN, 8)`（8 が Optional のフラグ）です。
- 「useClass と deps」「useFactory と deps」：`use*` の場面でも ɵfac は出ます（`needsFactory` は use\* を見ない）。ɵprov の factory が条件つきの関数になります。
- 「name と pure」：`pure: false` は ɵpipe の `pure: false` になりますが、.d.ts の `ɵɵPipeDeclaration` の 3 つ目の型引数は standalone の真偽で、pure は型に出ません。
- 「引数の無い @Pipe()」：`meta.pipeName` は `null` で、ɵpipe の `name` はクラス名 `"NoArgsPipe"` です（[メタデータの登録の章](../ngtsc/10-ngtsc-metadata-registry.md)の 1 節で読んだ analyze の分かれ道）。`@Pipe({})` は NG2002 です。
- 「同じ name の pipe を 2 つ imports」：診断は 0 件で、テンプレートの依存は後ろの `BPipe` だけになりました。
- 「@Service() と inject()」：ɵprov は `ɵɵdefineService` で、`autoProvided: false` のときだけそのキーが出ます。

📄 `記録のスクリプト ch10.mjs（場面の定義）`

```
// 第 10 回の記録。@Injectable・@Pipe・@Service の書き方を切り替えて、
// handler の analyze の結果（analysis の一部）・診断・出た ɵprov / ɵfac / ɵpipe を残す。
import fs from 'node:fs';
import { runScenes } from './scene-lib.mjs';
import { writeData } from './rec.mjs';

const inj = (body) => `import {Injectable, Inject, Optional, Host, InjectionToken, forwardRef} from '@angular/core';

export const TOKEN = new InjectionToken<string>('TOKEN');

@Injectable({providedIn: 'root'})
export class Dep {}

${body}
`;
const pipe = (body) => `import {Pipe, PipeTransform, NgModule, Component} from '@angular/core';

${body}
`;
const svc = (body, head = '') => `import {Service, Injectable, inject} from '@angular/core';
${head}
${body}
`;

const defs = [
  // --- @Injectable ---
  { key: 'plain', group: '@Injectable', label: "providedIn: 'root' と引数の DI", files: { 'demo.ts': inj(`@Injectable({providedIn: 'root'})
export class Api {
  constructor(dep: Dep, @Optional() @Inject(TOKEN) url: string | null) {}
}`) }, show: ['demo.js', 'demo.d.ts'] },
  { key: 'useClass', group: '@Injectable', label: 'useClass と deps', files: { 'demo.ts': inj(`export class RealApi { constructor(public dep: Dep) {} }

@Injectable({providedIn: 'root', useClass: RealApi, deps: [Dep]})
export abstract class Api {}`) } },
  { key: 'useFactory', group: '@Injectable', label: 'useFactory と deps（Optional・Inject・Host）', files: { 'demo.ts': inj(`@Injectable({
  providedIn: 'root',
  useFactory: (d: Dep | null, t: string, h: Dep) => new Api(),
  deps: [[new Optional(), Dep], [new Inject(TOKEN)], [Host, Dep]],
})
export class Api {}`) } },
  { key: 'useValueExisting', group: '@Injectable', label: 'useValue と useExisting（forwardRef）', files: { 'demo.ts': inj(`@Injectable({providedIn: 'root', useValue: {url: '/api'}})
export class Config {}

@Injectable({providedIn: 'root', useExisting: forwardRef(() => Later)})
export class Alias {}

@Injectable({providedIn: 'root'})
export class Later {}`) } },
  { key: 'badCtorLenient', group: '@Injectable', label: '注入できない引数（@Injectable()）', files: { 'demo.ts': inj(`@Injectable()
export class Bad {
  constructor(name: string) {}
}`) } },
  { key: 'badCtorStrict', group: '@Injectable', label: '注入できない引数（strictInjectionParameters）', ng: { strictInjectionParameters: true }, files: { 'demo.ts': inj(`@Injectable({providedIn: 'root'})
export class Bad {
  constructor(name: string) {}
}`) } },
  { key: 'dupProv', group: '@Injectable', label: 'static ɵprov を自分で書く', files: { 'demo.ts': inj(`@Injectable({providedIn: 'root'})
export class Hand {
  static ɵprov = null;
}`) } },
  { key: 'withComponent', group: '@Injectable', label: '@Component と一緒に付ける', files: { 'demo.ts': `import {Component, Injectable} from '@angular/core';

@Injectable()
@Component({selector: 'app-both', template: ''})
export class Both {}
` } },
  { key: 'twoArgs', group: '@Injectable', label: '引数を 2 つ渡す', files: { 'demo.ts': `import {Injectable} from '@angular/core';

// @ts-ignore
@Injectable({providedIn: 'root'}, {})
export class Two {}
` } },
  { key: 'injFull', group: 'full と partial', label: '@Injectable（full）', ng: { compilationMode: 'full' }, files: { 'demo.ts': inj(`@Injectable({providedIn: 'root', useFactory: () => new Api(), deps: []})
export class Api {}`) } },
  { key: 'injPartial', group: 'full と partial', label: '@Injectable（partial）', ng: { compilationMode: 'partial' }, files: { 'demo.ts': inj(`@Injectable({providedIn: 'root', useFactory: () => new Api(), deps: []})
export class Api {}`) } },
  { key: 'pipePartial', group: 'full と partial', label: '@Pipe（partial）', ng: { compilationMode: 'partial' }, files: { 'demo.ts': pipe(`@Pipe({name: 'twice', pure: false})
export class TwicePipe implements PipeTransform {
  transform(v: number) { return v * 2; }
}`) } },
  // --- @Pipe ---
  { key: 'pipePure', group: '@Pipe', label: 'name と pure', files: { 'demo.ts': pipe(`@Pipe({name: 'twice'})
export class TwicePipe implements PipeTransform {
  transform(v: number) { return v * 2; }
}

@Pipe({name: 'now', pure: false})
export class NowPipe implements PipeTransform {
  transform() { return Date.now(); }
}`) }, show: ['demo.js', 'demo.d.ts'] },
  { key: 'pipeNoName', group: '@Pipe', label: 'name の無い @Pipe({})', files: { 'demo.ts': pipe(`// @ts-ignore
@Pipe({})
export class NoNamePipe implements PipeTransform {
  transform(v: number) { return v; }
}`) } },
  { key: 'pipeNoArgs', group: '@Pipe', label: '引数の無い @Pipe()', files: { 'demo.ts': pipe(`// @ts-ignore
@Pipe()
export class NoArgsPipe implements PipeTransform {
  transform(v: number) { return v; }
}`) } },
  { key: 'pipeNonStandalone', group: '@Pipe', label: 'standalone: false と NgModule', files: { 'demo.ts': pipe(`@Pipe({name: 'twice', standalone: false})
export class TwicePipe implements PipeTransform {
  transform(v: number) { return v * 2; }
}

@NgModule({declarations: [TwicePipe], exports: [TwicePipe]})
export class TwiceModule {}

@NgModule({declarations: [TwicePipe]})
export class OtherModule {}`) } },
  { key: 'pipeSameName', group: '@Pipe', label: '同じ name の pipe を 2 つ imports', files: { 'demo.ts': pipe(`@Pipe({name: 'fmt'})
export class APipe implements PipeTransform {
  transform(v: string) { return 'A' + v; }
}

@Pipe({name: 'fmt'})
export class BPipe implements PipeTransform {
  transform(v: string) { return 'B' + v; }
}

@Component({selector: 'app-x', imports: [APipe, BPipe], template: '{{ "x" | fmt }}'})
export class X {}`) }, show: ['demo.js'] },
  // --- @Service ---
  { key: 'svcPlain', group: '@Service', label: '@Service() と inject()', files: { 'demo.ts': svc(`@Service()
export class Store {
  private dep = inject(Dep);
}

@Service({autoProvided: false})
export class Local {}`, `@Service()
export class Dep {}`) }, show: ['demo.js', 'demo.d.ts'] },
  { key: 'svcFactory', group: '@Service', label: 'factory', files: { 'demo.ts': svc(`@Service({factory: () => new Clock(Date.now())})
export class Clock {
  constructor(readonly start: number) {}
}`) } },
  { key: 'svcCtor', group: '@Service', label: 'コンストラクタの DI', files: { 'demo.ts': svc(`@Service()
export class Store {
  constructor(dep: Dep) {}
}`, `@Service()
export class Dep {}`) } },
  { key: 'svcInherit', group: '@Service', label: '親のコンストラクタに引数', files: { 'demo.ts': svc(`class Base {
  constructor(readonly n: number) {}
}

@Service()
export class Store extends Base {}`) } },
  { key: 'svcCollision', group: '@Service', label: '@Injectable と一緒に付ける', files: { 'demo.ts': svc(`@Service()
@Injectable()
export class Store {}`) } },
  { key: 'svcAlias', group: '@Service', label: '別名の import + 自作のデコレーター', files: { 'demo.ts': `import {Service as S} from '@angular/core';

function Log(): ClassDecorator { return () => {}; }

@S()
@Log()
export class Store {}
` } },
  { key: 'svcBadAuto', group: '@Service', label: 'autoProvided に変数', files: { 'demo.ts': svc(`const AUTO = true;

@Service({autoProvided: AUTO})
export class Store {}`) } },
  { key: 'svcDupProv', group: '@Service', label: 'static ɵprov を自分で書く', files: { 'demo.ts': svc(`@Service()
export class Store {
  static ɵprov = null;
}`) } },
];

const exprText = (e) => {
  if (e === undefined) return undefined;
  if (e === null) return null;
  const n = e.node ?? e.expression?.node;
  return n && n.getText ? n.getText() : (e.value !== undefined ? JSON.stringify(e.value) : '(式)');
};
const depText = (d) => ({ token: exprText(d.token), optional: d.optional, self: d.self, skipSelf: d.skipSelf, host: d.host });
const pick = (t) => {
  const a = t.analysis;
  if (!a) return { analysis: null };
  const m = a.meta;
  if (t.handler.name === 'InjectableDecoratorHandler') {
    return {
      'meta.providedIn': exprText(m.providedIn.expression),
      'meta.useClass': m.useClass ? exprText(m.useClass.expression) + (m.useClass.forwardRef ? '（forwardRef）' : '') : undefined,
      'meta.useFactory': m.useFactory ? exprText(m.useFactory) : undefined,
      'meta.useValue': m.useValue ? exprText(m.useValue.expression) : undefined,
      'meta.useExisting': m.useExisting ? exprText(m.useExisting.expression) + ` forwardRef=${m.useExisting.forwardRef}` : undefined,
      'meta.deps': m.deps ? m.deps.map(depText) : undefined,
      ctorDeps: a.ctorDeps === null || a.ctorDeps === 'invalid' ? a.ctorDeps : a.ctorDeps.map(depText),
      needsFactory: a.needsFactory,
    };
  }
  if (t.handler.name === 'PipeDecoratorHandler') {
    return { 'meta.pipeName': m.pipeName, 'meta.pure': m.pure, 'meta.isStandalone': m.isStandalone, 'meta.deps': m.deps === null ? null : m.deps.length };
  }
  if (t.handler.name === 'ServiceDecoratorHandler') {
    return { 'meta.autoProvided': m.autoProvided, 'meta.factory': m.factory ? exprText(m.factory) : undefined };
  }
  return { analysis: '（この章の handler 以外）' };
};

// emit の途中で投げられた例外は NgtscProgram の外まで出るので、場面ごとに受け止めて記録する
const scenes = [];
for (const d of defs) {
  try {
    scenes.push(...runScenes([d], pick));
  } catch (e) {
    scenes.push({
      key: d.key, group: d.group, label: d.label, note: '', options: JSON.stringify(d.ng ?? {}),
      files: Object.entries(d.files).map(([name, text]) => ({ name, text })),
      diagnostics: [{ code: '例外', category: 'emit の途中で投げられた', file: null, line: null, text: String(e.message ?? e).split('\n')[0] }],
      outputs: [], peek: '',
    });
  }
}

const script = fs.readFileSync(new URL(import.meta.url), 'utf8');
writeData(process.argv[2], { SCENES: scenes, RECORD_SCRIPT: script }, '第 10 回の記録（手元の記録のスクリプト ch10.mjs を走らせた出力。共通部分 rec.mjs・scene-lib.mjs は第 7 回に載せた）');
for (const s of scenes) console.log(s.key, s.diagnostics.map((d) => d.code + ' ' + d.text.slice(0, 100)).join(' | '));

```

## ここまでの呼び出し

- `TraitCompiler.analyzeClass` — transform/src/compilation.ts — *解析の章*
  - `InjectableDecoratorHandler.detect` — src/injectable.ts L96 — *SHARED。ほかのデコレーターと並べられる*
  - `InjectableDecoratorHandler.analyze` — injectable.ts L115 — *extractInjectableMetadata（getProviderExpression L356・getDep L427）*
    - `getValidConstructorDependencies` — common/src/di.ts L153 — *誤りは createUnsuitableInjectionTokenError（L191）→ NG2003*
  - `InjectableDecoratorHandler.register` — injectable.ts L151 — *InjectableClassRegistry.registerInjectable（injectable\_registry.ts L31）*
  - `InjectableDecoratorHandler.resolve` — injectable.ts L161 — *checkInheritanceOfInjectable → getInjectableMeta（L35）*
  - `compileFull / compilePartial / compileLocal` — injectable.ts L188 / L198 / L211 — *compile の中で static ɵprov を見つけると投げる*
  - `ServiceDecoratorHandler.analyze / resolve` — src/service.ts L92 / L133 — *register は無い。NG1006・NG2028*
  - `PipeDecoratorHandler` — src/pipe.ts — *メタデータの登録の章*

## テストと直し方

- 単体テスト：`annotations/test/injectable_spec.ts` の `describe('InjectableDecoratorHandler')`（:20）の `describe('compile()')`（:21）に 2 つの it があり、`errorOnDuplicateProv` の真（:22）と偽（:38）を試します。この target の spec はこの 2 つだけで、4 つのファイルシステムで 8 件です。@Pipe と @Service の handler を直接呼ぶ単体テストはありません。
- 結合テスト：`test/ngtsc/service_spec.ts` の `describe('@Service decorator')`（:16）に 4 つの it（:25 コンパイル、:46 別のデコレーター、:65 自分のコンストラクタ、:85 継承したコンストラクタ）。別名の import と `factory` の it はありません。`ngtsc_spec.ts` では `it('should compile Injectables without errors')`（:95）から始まる Injectable の it 群、`describe('compiling invalid @Injectables')`（:3755）、`it('should compile Pipes without errors')`（:2438）などです。

📄 `angular/packages/compiler-cli/src/ngtsc/annotations/test/injectable_spec.ts` L20–47 （▶ の行: 22, 25–26, 28, 32, 34, 38, 44–45）

```ts
20 │   describe('InjectableDecoratorHandler', () => {
21 │     describe('compile()', () => {
22 ▶       it('should produce a diagnostic when injectable already has a static ɵprov property (with errorOnDuplicateProv true)', () => {
23 │         const {handler, TestClass, ɵprov, analysis} = setupHandler(/* errorOnDuplicateProv */ true);
24 │         try {
25 ▶           handler.compileFull(TestClass, analysis);
26 ▶           return fail('Compilation should have failed');
27 │         } catch (err) {
28 ▶           if (!(err instanceof FatalDiagnosticError)) {
29 │             return fail('Error should be a FatalDiagnosticError');
30 │           }
31 │           const diag = err.toDiagnostic();
32 ▶           expect(diag.code).toEqual(ngErrorCode(ErrorCode.INJECTABLE_DUPLICATE_PROV));
33 │           expect(diag.file.fileName.endsWith('entry.ts')).toBe(true);
34 ▶           expect(diag.start).toBe(ɵprov.nameNode!.getStart());
35 │         }
36 │       });
37 │ 
38 ▶       it('should not add new ɵprov property when injectable already has one (with errorOnDuplicateProv false)', () => {
39 │         const {handler, TestClass, ɵprov, analysis} = setupHandler(
40 │           /* errorOnDuplicateProv */ false,
41 │         );
42 │         const res = handler.compileFull(TestClass, analysis);
43 │         expect(res).not.toContain(jasmine.objectContaining({name: 'ɵprov'}));
44 ▶       });
45 ▶     });
46 │   });
47 │ });
```

25 行目で `handler.compileFull` を直接呼び、28 行目で例外が `FatalDiagnosticError` であることを確かめています。handler の契約としてはこれで正しいのですが、5 節の注意のとおり、`NgtscProgram` を通すとこの例外は診断になりません。

📄 `ターミナル（../angular で実行）`

```
cd ../angular
pnpm bazel test //packages/compiler-cli/src/ngtsc/annotations/test \
  //packages/compiler-cli/test/ngtsc:ngtsc \
  --nocache_test_results --test_output=all \
  '--test_arg=--filter=@Service decorator|InjectableDecoratorHandler|compiling invalid @Injectables|should compile Injectables|should compile @Injectable|should compile Pipes|should compile pure Pipes'
```

📄 `出力（抜粋。2026-12-02 に実行）`

```
==================== Test output for //packages/compiler-cli/src/ngtsc/annotations/test:test:
8 specs, 0 failures
==================== Test output for //packages/compiler-cli/test/ngtsc:ngtsc (shard 1 of 4):
Ran 42 of 6628 specs
42 specs, 0 failures
==================== Test output for //packages/compiler-cli/test/ngtsc:ngtsc (shard 4 of 4):
Ran 42 of 6628 specs
42 specs, 0 failures
==================== Test output for //packages/compiler-cli/test/ngtsc:ngtsc (shard 2 of 4):
Ran 41 of 6627 specs
41 specs, 0 failures
==================== Test output for //packages/compiler-cli/test/ngtsc:ngtsc (shard 3 of 4):
Ran 43 of 6629 specs
43 specs, 0 failures
//packages/compiler-cli/src/ngtsc/annotations/test:test                  PASSED in 1.0s
//packages/compiler-cli/test/ngtsc:ngtsc                                 PASSED in 3.5s
```

結合テストは 4 つの shard の合計 168 件です（「of」の後ろは、どの shard でも「外れた 6586 件 + その shard で走った件数」）。

1. **static ɵprov の NG9001 を診断にするなら**

   injectable.ts と service.ts の private な `compile` にある「`ɵprov` を探して投げる」部分を analyze（か resolve）に移し、`FatalDiagnosticError` が診断になる段で出すのが入口です。spec は test/ngtsc/ngtsc\_spec.ts に `env.driveDiagnostics()` で NG9001 を確かめる it を足します。
2. **@Service の別名なら**

   service.ts の analyze の衝突の検査で、手元の名前 `decorator.name` の代わりに `decorator.import?.name` を比べ、service\_spec.ts に `import {Service as S}` の it を足します。
3. **引数が 2 つのときなら**

   injectable.ts 343 行目と service.ts 272 行目の `args[2]` を `args[1]`（2 つ目、余分な最初の引数）か `decorator.node` にします。

## 聞かれそうな質問

**Q. @Injectable と @Component を同じクラスに付けるとどうなりますか？**

両方の handler が動きます。injectable.ts 93 行目の優先度が SHARED なので衝突しません。ɵfac は `needsFactory` が偽になって コンポーネントの handler の 1 つだけが出て、ɵcmp と ɵprov が並びます（デモの「@Component と一緒に付ける」）。

**Q. 別のライブラリのクラスを providers に書くと、ファクトリがあるかをどう判定しますか？**

injectable\_registry.ts 43 行目の `hasInjectableFields` で、.d.ts のクラスに static の `ɵprov` か `ɵfac` があるかを見ます。無ければ 44 行目で `null`（作れない）、あれば 47〜49 行目でコンストラクタの依存を読んで台帳に足します（51 行目）。

**Q. NG2003 の 2 段目の文はどこで決まりますか？**

di.ts 198〜246 行目で、トークンが無い理由ごとに選びます。`import type` なら 218〜219 行目の「普通の import にするか @Inject」、型の無い引数なら 243〜244 行目の「型を書くか @Inject」です。263 行目で引数の名前の位置に付けます。

**Q. @Service のクラスは InjectableClassRegistry に入りますか？**

入りません。`ServiceDecoratorHandler` には register が無く、コンストラクタも台帳を受け取りません（service.ts 61〜68 行目）。コンストラクタの引数を禁止しているので、依存を記録する必要が無いからです。

**Q. deps に Host を書くと効きますか？**

AOT では効きません。injectable.ts の `getDep` は 431 行目の `host: false` から始め、`switch` に `Host` の枝が無いので変えません。記録の出力は `ɵɵinject(Dep)` でフラグがありませんでした。JIT は同じ配列で `host` を真にします。

## 読み終えて

- `@Injectable` と `@Service` は SHARED。ほかのデコレーターと並べられ、ɵfac の二重を `needsFactory` で避ける
- `InjectableClassRegistry` は「DI で作れるか」の台帳。今回のクラスは register で、.d.ts のクラスは static の ɵprov / ɵfac の有無で答える
- NG2003 の文は di.ts の `createUnsuitableInjectionTokenError` が理由ごとに選ぶ
- static ɵprov の NG9001 は compile の中で投げられ、ngtsc を通すと位置つきの診断にならない
- @Service の衝突の検査は手元の名前を比べるので、別名の import と自作のデコレーターで誤って NG1006 になる

---

← 前: [NgModule を解決して書き出す：resolve・compile と ModuleWithProviders](09-anx-ngmodule-resolve.md)  
次: [handler が共有する道具と診断：common/src](11-anx-common-tools.md) →
