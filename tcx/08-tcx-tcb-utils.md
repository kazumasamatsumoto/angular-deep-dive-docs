[目次](../README.md) › [テンプレート型チェックの読み残し：TemplateTypeChecker・記号・帯域外の診断・拡張診断を行で埋める](README.md) › 第 8 回 / 全 12 回

# TCB の小道具：型コンストラクタ・型引数の書き出し・DOM スキーマ

> typecheck/src/ts\_util.ts・type\_constructor.ts・type\_parameter\_emitter.ts・tcb\_util.ts（後半）・dom.ts：TCB の中のディレクティブの変数の見分け方、ジェネリックなディレクティブの型コンストラクタ（宣言・inline・any）、型引数の制約を書き出せるかの判定と typeof の見逃し、型引数の文字列化、DOM スキーマの記録係。

angular/angular · 読了 約 12 分 · 発展 · [サイトで読む（デモが動きます）](https://angular-deep-dive-cyan.vercel.app/chapter/tcx-tcb-utils)

---

この章で分かること：TCB を作る周りの小さな道具を、ジェネリックなディレクティブの**型コンストラクタ**（型引数を推論させるための宣言だけの関数）と **DOM スキーマ**の 2 つの使い道から読みます。型引数の制約を shim に書き出せるかの判定が、どの入力で「宣言の関数」「クラスの中の inline の関数」「any」に分かれるかを本物で確かめ、その判定が `typeof` を素通りしてテンプレートの誤りを見逃す入力も記録します。

読む対象は typecheck/src の ts\_util.ts・type\_constructor.ts・type\_parameter\_emitter.ts・tcb\_util.ts（後半）・dom.ts です。型コンストラクタを呼ぶ op と、宣言の形（`Pick` と `= any`）の本体は[テンプレート型チェック第 9 回](../typecheck/09-typecheck-type-constructor.md)、DOM スキーマの要素と属性の検査の本体は[schemas の章](../ngmodule/16-ngmodule-schemas.md)と[第 8 回](../typecheck/08-typecheck-elements-dom.md)で読みました。

1. [1. TemplateTypeCheckerImpl の状態](01-tcx-checker-state.md)
2. [2. 診断を集めて返す](02-tcx-checker-diagnostics.md)
3. [3. スコープと import の候補](03-tcx-checker-scope.md)
4. [4. テンプレートの中を記号に直す](04-tcx-symbols.md)
5. [5. 帯域外（OOB）の診断](05-tcx-oob.md)
6. [6. TCB をどこに書くか](06-tcx-context.md)
7. [7. 補完の候補を出す](07-tcx-completion.md)
8. **8. TCB の小道具**（この章）
9. [9. 型チェックの設定と API](09-tcx-api.md)
10. [10. 拡張診断（1）](10-tcx-extended-signal-defer.md)
11. [11. 拡張診断（2）](11-tcx-extended-rest.md)
12. [12. spec と issue](12-tcx-tests-issues.md)

## 1. TCB の中の「ディレクティブの変数」を見分ける：ts\_util.ts

📄 `angular/packages/compiler-cli/src/ngtsc/typecheck/src/ts_util.ts` L13–33 （▶ の行: 16, 22–23, 28–31）

```ts
13 │ export function isAccessExpression(
14 │   node: ts.Node,
15 │ ): node is ts.ElementAccessExpression | ts.PropertyAccessExpression {
16 ▶   return ts.isPropertyAccessExpression(node) || ts.isElementAccessExpression(node);
17 │ }
18 │ 
19 │ /**
20 │  * Check if a node represents a directive declaration in a TypeCheck Block.
21 │  * Directive declarations can be either:
22 ▶  * - var _t1: TestDir /*T:D*\/ = null! as TestDir;
23 ▶  * - var _t1 /*T:D*\/ = _ctor1({});
24 │  */
25 │ export function isDirectiveDeclaration(node: ts.Node): node is ts.TypeNode | ts.Identifier {
26 │   const sourceFile = node.getSourceFile();
27 │   return (
28 ▶     (ts.isTypeNode(node) || ts.isIdentifier(node)) &&
29 ▶     ts.isVariableDeclaration(node.parent) &&
30 ▶     (hasExpressionIdentifier(sourceFile, node, ExpressionIdentifier.DIRECTIVE) ||
31 ▶       hasExpressionIdentifier(sourceFile, node, ExpressionIdentifier.HOST_DIRECTIVE))
32 │   );
33 │ }
```

TCB を読み返す側（記号を作る `SymbolBuilder`、[第 4 回](04-tcx-symbols.md)）は、TCB の AST の中から「ディレクティブのインスタンスを入れた変数」を探します。28〜29 行目で「型か識別子で、親が変数の宣言」、30〜31 行目でその直後に `/*T:DIR*/` か `/*T:HOSTDIR*/` のコメントがあることを確かめます （コメントの読み方は typecheck/src/comments.ts:165 の `hasExpressionIdentifier`。`T:DIR:0` のように後ろに番号が付いても一致します）。使う場所は checker.ts:2085 と template\_symbol\_builder.ts:268 です。

22〜23 行目の例は古い形のままです。いまの TCB（8 節のデモ）は `var _t2 /*T:DIR:0*/ /*297,316*/ = _ctor1({…})` で、印は `T:D` ではなく `T:DIR`（compiler/src/typecheck/comments.ts:17）、`var _t1: TestDir` のような型の注釈も付きません。16 行目の `isAccessExpression` は `a.b` と `a[b]` をまとめて判定するだけの関数です。

📄 `angular/packages/compiler-cli/src/ngtsc/typecheck/src/ts_util.ts` L58–93 （▶ の行: 66–69, 71, 76, 78, 89–91）

```ts
58 │ export function isSymbolAliasOf(
59 │   firstSymbol: ts.Symbol,
60 │   lastSymbol: ts.Symbol,
61 │   typeChecker: ts.TypeChecker,
62 │ ): boolean {
63 │   let currentSymbol: ts.Symbol | undefined = lastSymbol;
64 │ 
65 │   const seenSymbol: Set<ts.Symbol> = new Set();
66 ▶   while (
67 ▶     firstSymbol !== currentSymbol &&
68 ▶     currentSymbol !== undefined &&
69 ▶     currentSymbol.flags & ts.SymbolFlags.Alias
70 │   ) {
71 ▶     if (seenSymbol.has(currentSymbol)) {
72 │       break;
73 │     }
74 │     seenSymbol.add(currentSymbol);
75 │ 
76 ▶     currentSymbol = typeChecker.getImmediateAliasedSymbol(currentSymbol);
77 │ 
78 ▶     if (currentSymbol === firstSymbol) {
79 │       return true;
80 │     }
81 │   }
82 │ 
83 │   return false;
84 │ }
85 │ 
86 │ /**
87 │  * Check if a node is a class declaration or the identifier of a class declaration.
88 │  */
89 ▶ export function isClassDeclarationOrName(node: ts.Node): boolean {
90 ▶   return (
91 ▶     ts.isClassDeclaration(node) || (ts.isIdentifier(node) && ts.isClassDeclaration(node.parent))
92 │   );
93 │ }
```

`isSymbolAliasOf` は、import の候補を作るとき（checker.ts:2196、[第 3 回](03-tcx-checker-scope.md)）に「別の名前で export し直された同じクラスか」を確かめます。66〜81 行目で `getImmediateAliasedSymbol` を 1 段ずつたどり、71〜73 行目の集合で循環を止めます。35〜57 行目の例のとおり、`const NotAliasBarComponent = BarComponent` は新しい変数なので alias ではありません。

## 2. 型コンストラクタの 2 つの形

📄 `angular/packages/compiler-cli/src/ngtsc/typecheck/src/type_constructor.ts` L46–80 （▶ の行: 49–51, 53, 58, 63, 69–70, 72–74）

```ts
46 │ /**
47 │  * Generate an inline type constructor for the given class and metadata.
48 │  *
49 ▶  * An inline type constructor is a specially shaped TypeScript static method, intended to be placed
50 ▶  * within a directive class itself, that permits type inference of any generic type parameters of
51 ▶  * the class from the types of expressions bound to inputs or outputs, and the types of elements
52 │  * that match queries performed by the directive. It also catches any errors in the types of these
53 ▶  * expressions. This method is never called at runtime, but is used in type-check blocks to
54 │  * construct directive types.
55 │  *
56 │  * An inline type constructor for NgFor looks like:
57 │  *
58 ▶  * static ngTypeCtor<T>(init: Pick<NgForOf<T>, 'ngForOf'|'ngForTrackBy'|'ngForTemplate'>):
59 │  *   NgForOf<T>;
60 │  *
61 │  * A typical constructor would be:
62 │  *
63 ▶  * NgForOf.ngTypeCtor(init: {
64 │  *   ngForOf: ['foo', 'bar'],
65 │  *   ngForTrackBy: null as any,
66 │  *   ngForTemplate: null as any,
67 │  * }); // Infers a type of NgForOf<string>.
68 │  *
69 ▶  * Any inputs declared on the type for which no property binding is present are assigned a value of
70 ▶  * type `any`, to avoid producing any type errors for unset inputs.
71 │  *
72 ▶  * Inline type constructors are used when the type being created has bounded generic types which
73 ▶  * make writing a declared type constructor (via `generateTypeCtorDeclarationFn`) difficult or
74 ▶  * impossible.
75 │  *
76 │  * @param node the `ClassDeclaration<ts.ClassDeclaration>` for which a type constructor will be
77 │  * generated.
78 │  * @param meta additional metadata required to generate the type constructor.
79 │  * @returns a `ts.MethodDeclaration` for the type constructor.
80 │  */
```

ジェネリックなディレクティブ `RowsDir<T extends Row>` の `T` は、`[rows]="list"` の値から推論しないと決まりません。そこで「入力の値を受け取って `RowsDir<T>` を返す関数」を宣言しておき、TCB で呼びます。形は 2 つです。

- **宣言の関数**：shim の先頭に `const _ctor1: <T extends i0.Row = any>(init: Pick<i0.RowsDir<T>, "rows">) => i0.RowsDir<T> = null!;`（デモの「制約の型を export している」）。作るのは `Environment.typeCtorFor`（environment.ts:63〜99、[第 9 回](../typecheck/09-typecheck-type-constructor.md)）。
- **inline の関数**：ディレクティブのクラスの中に `static ngTypeCtor<T extends Row = any>(…): RowsDir<T> { return null!; }` を差し込みます（デモの「制約の型を export していない」）。72〜74 行目のとおり、制約を shim に書き出せないときの形で、差し込む位置は[第 6 回](06-tcx-context.md)の `TypeCtorOp` です。

69〜70 行目の「束縛の無い入力は any の値を渡す」は、デモの「入力が 2 つ、束縛は 1 つ」で `ngTypeCtor({ "rows": …, "pick": 0 as any })` と確かめられます。

📄 `angular/packages/compiler-cli/src/ngtsc/typecheck/src/type_constructor.ts` L109–123 （▶ の行: 118, 120–121, 123）

```ts
109 │ function constructTypeCtorParameter(
110 │   env: ReferenceEmitEnvironment,
111 │   meta: TypeCtorMetadata,
112 │   typeRef: string,
113 │   typeRefWithGenerics: string,
114 │ ): string {
115 │   // initType is the type of 'init', the single argument to the type constructor method.
116 │   // If the Directive has any inputs, its initType will be:
117 │   //
118 ▶   // Pick<rawType, 'inputA'|'inputB'>
119 │   //
120 ▶   // Pick here is used to select only those fields from which the generic type parameters of the
121 ▶   // directive will be inferred.
122 │   //
123 ▶   // In the special case there are no inputs, initType is set to {}.
```

📄 `angular/packages/compiler-cli/src/ngtsc/typecheck/src/type_constructor.ts` L199–220 （▶ の行: 200, 202–203, 211, 218）

````ts
199 │ /**
200 ▶  * Add a default `= any` to type parameters that don't have a default value already.
201 │  *
202 ▶  * TypeScript uses the default type of a type parameter whenever inference of that parameter
203 ▶  * fails. This can happen when inferring a complex type from 'any'. For example, if `NgFor`'s
204 │  * inference is done with the TCB code:
205 │  *
206 │  * ```ts
207 │  * class NgFor<T> {
208 │  *   ngForOf: T[];
209 │  * }
210 │  *
211 ▶  * declare function ctor<T>(o: Pick<NgFor<T>, 'ngForOf'|'ngForTrackBy'|'ngForTemplate'>):
212 │  * NgFor<T>;
213 │  * ```
214 │  *
215 │  * An invocation looks like:
216 │  *
217 │  * ```ts
218 ▶  * var _t1 = ctor({ngForOf: [1, 2], ngForTrackBy: null as any, ngForTemplate: null as any});
219 │  * ```
220 │  *
````

引数の型は 118 行目の `Pick<rawType, 'inputA'|'inputB'>` で、推論に使う入力の欄だけを選びます。型引数に `= any` を足す理由が 202〜203 行目で、「any から推論しようとして失敗すると、TypeScript は既定の型を使う」ためです。既定が無いと制約（あるいは unknown）に落ち、`ngForTrackBy: null as any` のような引数でも型の誤りが出ることがあります。既定を元から持つ型引数（デモの「既定値の型を export していない」）は `<T = Row>` のまま足しません（tcb\_util.ts:318）。

## 3. 制約を書き出せるか：TypeParameterEmitter

📄 `angular/packages/compiler-cli/src/ngtsc/typecheck/src/tcb_util.ts` L278–286 （▶ の行: 283–285）

```ts
278 │ export function checkIfGenericTypeBoundsCanBeEmitted(
279 │   node: ClassDeclaration<ts.ClassDeclaration>,
280 │   reflector: ReflectionHost,
281 │   canReferenceType: (ref: Reference) => boolean,
282 │ ): boolean {
283 ▶   // Generic type parameters are considered context free if they can be emitted into any context.
284 ▶   const emitter = new TypeParameterEmitter(node.typeParameters, reflector);
285 ▶   return emitter.canEmit(canReferenceType);
286 │ }
```

「inline が要るか」は `requiresInlineTypeCtor`（type\_constructor.ts:189〜197）がこの関数の否定で答えます。判定の本体 `canEmit`（type\_parameter\_emitter.ts:28〜60、第 9 回で引用）は、型引数の制約と既定の中の**型の参照（TypeReference）を 1 つずつ**「この shim から参照できるか」で確かめます。

📄 `angular/packages/compiler-cli/src/ngtsc/typecheck/src/type_parameter_emitter.ts` L63–87 （▶ の行: 66, 71, 74–77, 79）

```ts
63 │   /**
64 │    * Emits the type parameters using the provided emitter function for `Reference`s.
65 │    */
66 ▶   emit(emitReference: (ref: Reference) => ts.TypeNode): ts.TypeParameterDeclaration[] | undefined {
67 │     if (this.typeParameters === undefined) {
68 │       return undefined;
69 │     }
70 │ 
71 ▶     const emitter = new TypeEmitter((type) => this.translateTypeReference(type, emitReference));
72 │ 
73 │     return this.typeParameters.map((typeParam) => {
74 ▶       const constraint =
75 ▶         typeParam.constraint !== undefined ? emitter.emitType(typeParam.constraint) : undefined;
76 ▶       const defaultType =
77 ▶         typeParam.default !== undefined ? emitter.emitType(typeParam.default) : undefined;
78 │ 
79 ▶       return ts.factory.updateTypeParameterDeclaration(
80 │         typeParam,
81 │         typeParam.modifiers,
82 │         typeParam.name,
83 │         constraint,
84 │         defaultType,
85 │       );
86 │     });
87 │   }
```

📄 `angular/packages/compiler-cli/src/ngtsc/typecheck/src/type_parameter_emitter.ts` L121–147 （▶ の行: 125–127, 130–131, 135–136）

```ts
121 │   private translateTypeReference(
122 │     type: ts.TypeReferenceNode,
123 │     emitReference: (ref: Reference) => ts.TypeNode | null,
124 │   ): ts.TypeReferenceNode | null {
125 ▶     const reference = this.resolveTypeReference(type);
126 ▶     if (!(reference instanceof Reference)) {
127 ▶       return reference;
128 │     }
129 │ 
130 ▶     const typeNode = emitReference(reference);
131 ▶     if (typeNode === null) {
132 │       return null;
133 │     }
134 │ 
135 ▶     if (!ts.isTypeReferenceNode(typeNode)) {
136 ▶       throw new Error(
137 │         `Expected TypeReferenceNode for emitted reference, got ${ts.SyntaxKind[typeNode.kind]}.`,
138 │       );
139 │     }
140 │     return typeNode;
141 │   }
142 │ 
143 │   private isLocalTypeParameter(decl: DeclarationNode): boolean {
144 │     // Checking for local type parameters only occurs during resolution of type parameters, so it is
145 │     // guaranteed that type parameters are present.
146 │     return this.typeParameters!.some((param) => param === decl);
147 │   }
```

1. **71 行目：型を作り直す TypeEmitter**

   translator の `TypeEmitter` が型の木をたどり、型の参照に出会うたびに 121 行目の `translateTypeReference` を呼びます。
2. **125〜128 行目：自分の型引数ならそのまま**

   `resolveTypeReference`（89〜119 行目）が、宣言が同じクラスの型引数（`K extends keyof T` の `T`）なら元のノードを返し、それ以外は `Reference` を返します。
3. **130 行目：参照を shim の型にする**

   呼ぶ側（tcb\_adapter.ts:73〜87 の `referenceType`）が import を足して `i0.Row` の形にします。135〜139 行目、型の参照以外が返ったら例外です。
4. **74〜85 行目：制約と既定を差し替えた宣言を返す**

   デモの「制約の型を export している」の `<T extends i0.Row = any>` の `i0.Row` がこの結果です。

記録で確かめた判定の表です（InlineOps、ng build の既定）。

| 制約・既定 | 判定 | 型コンストラクタ | テンプレートの誤り |
| --- | --- | --- | --- |
| `T extends Row`（Row を export） | 書き出せる | shim の `_ctor1` | 出る |
| `T extends Row`（export しない） | 書き出せない | クラスの中の `ngTypeCtor` | 出る（TS2322） |
| `T = Row`（export しない） | 書き出せない | `ngTypeCtor<T = Row>` | — |
| `T extends 'a' \| 'b'` | 書き出せる（参照が無い） | `_ctor1` | 出る（TS2322） |
| `K extends keyof T` | 書き出せる（自分の型引数） | `_ctor1<T = any, K extends keyof T = any>` | — |
| `T extends HTMLElement` | 書き出せない（グローバル） | `ngTypeCtor`（言語サービスでは `HostDir<any>`） | — |
| `T extends keyof typeof SIZES` | **書き出せる**（と判定） | shim の `_ctor1`（SIZES が無い） | **出ない** |

## 4. typeof を素通りする：見逃しの記録

表の最後の行です。`canEmit` の中身は translator/src/type\_emitter.ts の `canEmitType` で、50〜65 行目の `visitNode` が `import('…')` の型と **TypeReference** だけを「書き出せないかもしれないもの」として調べます。`typeof SIZES` は TypeReference ではなく型の問い合わせ（TypeQuery）なので調べられず、制約は「書き出せる」と判定されます。すると environment.ts の `typeCtorFor` が shim の先頭に `const _ctor1: <T extends keyof typeof SIZES = any>(…)` を書き、shim には `SIZES` がありません （`SIZES` を export しても、問い合わせの中の名前は import されないので同じでした）。

TypeScript は shim に TS2304（Cannot find name 'SIZES'）と TS2344 を 2 つ出しますが、どれも TCB の位置の印が無い場所なので、テンプレートの診断には戻らずに捨てられます （[第 16 回](../typecheck/16-typecheck-diagnostics-mapping.md)の 2 節）。制約が壊れたので `T` の推論が効かず、デモの「同じ typeof で size="xl"」は**診断 0 件**です。同じ意味の制約を `'s' | 'm'` と書くと、TS2322「Type '"xl"' is not assignable to type '"s" | "m"'」が出ます。新しい本家（74961c66242）でも type\_emitter.ts と type\_parameter\_emitter.ts に変更はありません。

> [!NOTE]
> **ポイント**
>
> グローバルの型（`HTMLElement`）が「書き出せない」になるのは、参照できるかを確かめる `ReferenceEmitEnvironment.canReferenceType`（reference\_emit\_environment.ts:36〜44）の 既定のフラグに `AllowAmbientReferences` が無く、imports/src/emitter.ts:266 がアンビエントの参照を断るためです。type\_parameter\_emitter\_spec.ts の `it('can opt into emitting references to ambient types')`（:471）はフラグを渡せば書き出せることを確かめていますが、型チェックの呼び出しは渡していません。

## 5. 型引数を文字にする：generateTcbTypeParameters

📄 `angular/packages/compiler-cli/src/ngtsc/typecheck/src/tcb_util.ts` L309–321 （▶ の行: 313–314, 316–318）

```ts
309 │ export function generateTcbTypeParameters(
310 │   typeParameters: ReadonlyArray<ts.TypeParameterDeclaration>,
311 │   sourceFile: ts.SourceFile,
312 │ ): TcbTypeParameter[] {
313 ▶   return typeParameters.map((p) => {
314 ▶     const representation = tempPrint(p, sourceFile);
315 │     return {
316 ▶       name: p.name.text,
317 ▶       representation,
318 ▶       representationWithDefault: p.default ? representation : `${representation} = any`,
319 │     };
320 │   });
321 │ }
```

TCB の生成器（compiler パッケージ）には TypeScript の AST を渡せないので、型引数は 314 行目で文字列にします（`tempPrint`、[第 6 回](06-tcx-context.md)の 7 節）。317 行目の `representation` は関数の型引数に、318 行目の `representationWithDefault` は既定の無い型引数に `= any` を足した形で、型コンストラクタに使います。ノードを**そのまま印字**するので、渡したノードが元のファイルのもの（tcb\_adapter.ts の CopyClassNodes と FallbackToAny）なら、元のファイルの名前がそのまま文字になります。

## 6. 生成した TCB を探す道具：findNodeInFile と host の印

📄 `angular/packages/compiler-cli/src/ngtsc/typecheck/src/tcb_util.ts` L288–307 （▶ の行: 296, 300–301, 304, 306）

```ts
288 │ export function findNodeInFile<T extends ts.Node>(
289 │   file: ts.SourceFile,
290 │   predicate: (node: ts.Node) => node is T,
291 │ ): T | null;
292 │ export function findNodeInFile(
293 │   file: ts.SourceFile,
294 │   predicate: (node: ts.Node) => boolean,
295 │ ): ts.Node | null;
296 ▶ export function findNodeInFile(
297 │   file: ts.SourceFile,
298 │   predicate: (node: ts.Node) => boolean,
299 │ ): ts.Node | null {
300 ▶   const visit = (node: ts.Node): ts.Node | null => {
301 ▶     if (predicate(node)) {
302 │       return node;
303 │     }
304 ▶     return ts.forEachChild(node, visit) ?? null;
305 │   };
306 ▶   return ts.forEachChild(file, visit) ?? null;
307 │ }
```

`ts.forEachChild` で深さ優先にたどり、最初に条件に合ったノードを返します（304 行目、子の結果が見つかればそこで止まる）。TCB の関数を名前の位置から探す `findTypeCheckBlock`（tcb\_util.ts:163〜195、[第 16 回](../typecheck/16-typecheck-diagnostics-mapping.md)）の仲間です。

📄 `angular/packages/compiler-cli/src/ngtsc/typecheck/src/tcb_util.ts` L323–348 （▶ の行: 328, 333–334, 340, 344–345）

```ts
323 │ /**
324 │  * Determines if a given node is a guard that indicates that descendant nodes are used to check
325 │  * host bindings.
326 │  */
327 │ function isHostBindingsBlockGuard(node: ts.Node): boolean {
328 ▶   if (!ts.isIfStatement(node)) {
329 │     return false;
330 │   }
331 │ 
332 │   // Needs to be kept in sync with `createHostBindingsMarker`.
333 ▶   const expr = node.expression;
334 ▶   if (!ts.isParenthesizedExpression(expr) || expr.expression.kind !== ts.SyntaxKind.TrueKeyword) {
335 │     return false;
336 │   }
337 │ 
338 │   const text = expr.getSourceFile().text;
339 │   return (
340 ▶     ts.forEachTrailingCommentRange(
341 │       text,
342 │       expr.expression.getEnd(),
343 │       (pos, end, kind) =>
344 ▶         kind === ts.SyntaxKind.MultiLineCommentTrivia &&
345 ▶         text.substring(pos + 2, end - 2) === HOST_BINDING_GUARD_COMMENT_TEXT,
346 │     ) || false
347 │   );
348 │ }
```

TCB の中で host の束縛を確かめる部分は、条件が `(true /*hostBindingsBlockGuard*/)` の if で囲まれます（compiler/src/typecheck/host\_bindings.ts:155〜161 の `createHostBindingsBlockGuard`）。この関数は、334 行目で `(true)` の形、340〜346 行目でその直後のコメントの文字が `HOST_BINDING_GUARD_COMMENT_TEXT` であることを確かめます。332 行目のコメントは「`createHostBindingsMarker` と合わせておくこと」ですが、その名前の関数はいまのソースにありません（実在するのは `createHostBindingsBlockGuard`）。

## 7. DOM スキーマの記録係：RegistryDomSchemaChecker

📄 `angular/packages/compiler-cli/src/ngtsc/typecheck/src/dom.ts` L25–40 （▶ の行: 25–26, 32–33, 35, 39）

```ts
25 ▶ export const REGISTRY = new DomElementSchemaRegistry();
26 ▶ const REMOVE_XHTML_REGEX = /^:xhtml:/;
27 │ 
28 │ /**
29 │  * Checks non-Angular elements and properties against the `DomElementSchemaRegistry`, a schema
30 │  * maintained by the Angular team via extraction from a browser IDL.
31 │  */
32 ▶ export class RegistryDomSchemaChecker implements DomSchemaChecker<TemplateDiagnostic> {
33 ▶   private _diagnostics: TemplateDiagnostic[] = [];
34 │ 
35 ▶   get diagnostics(): ReadonlyArray<TemplateDiagnostic> {
36 │     return this._diagnostics;
37 │   }
38 │ 
39 ▶   constructor(private resolver: TypeCheckSourceResolver) {}
40 │ 
```

25 行目の `REGISTRY` はブラウザの IDL から作った要素とプロパティの表（`DomElementSchemaRegistry`）で、プロセスに 1 つです。記録係は OOB と同じく shim ごとに作られ（context.ts:626）、診断を 33 行目の配列に貯めます。26 行目の `:xhtml:` は、svg の `foreignObject` の中の HTML の要素に付く名前空間で、51 行目で外してから表を引きます（デモの「svg の foreignObject の中」で `'abc'` と出ます）。

記録で確かめた結果です（判定の行は dom.ts の 41〜125 行目。[schemas の章](../ngmodule/16-ngmodule-schemas.md)で引用）。

| 入力 | 診断 | 下線 | 決める行 |
| --- | --- | --- | --- |
| `<div [foo]>` | NG8002 | `[foo]="x"` | 104・109 |
| `<div foo="1">`・`[attr.foo]`・`[for]` | なし | — | 調べるのは \[prop\] と \[(prop)\] だけ（compiler/src/typecheck/ops/schema.ts:58〜59）。`for` は `getMappedPropName` で `htmlFor` に直してから引く |
| `<div [onclick]>` | NG8002（安全のため禁止） | `[onclick]="x"` | 89〜101 |
| `<ng-container [foo]>` | NG8002 + CommonModule の案内 | `[foo]="x"` | 110〜113 |
| `<my-el [foo]>` | NG8001 と NG8002 | 開始タグ・`[foo]="x"` | 63〜64・114〜124 |
| 同じものに CUSTOM\_ELEMENTS\_SCHEMA | なし | — | 53・104（schemas を表に渡す） |
| `<abc>` | NG8001 + NO\_ERRORS\_SCHEMA の案内 | `<abc>` | 65〜66 |

> [!WARNING]
> **ハマりどころ**
>
> 記録に使った 22.2.7 の dom.ts には、8576f161ae4 に無い `checkTemplateElementEvent`（`strictUnclaimedEventNames` の検査、main の 312e1d80890 で追加）が入っています。既定では無効なので、この章の記録には現れません。

## 8. デモ：型コンストラクタと DOM スキーマを切り替える

> **🧪 記録：@angular/compiler-cli 22.2.7 の型チェックのプログラムと診断**
>
> 記録のスクリプト ch8.mjs が入力ごとに `NgtscProgram`（`strictTemplates: true`）で型チェックし、型チェックのプログラムの中で TCB か `ngTypeCtor` を含むファイル、利用者に出る診断、shim に TypeScript が出した診断（テンプレートに戻す前）を書き出しました。共通部分 lib.mjs は[第 5 回](05-tcx-oob.md)に載せています。
>
> TCB・型コンストラクタが入ったファイル: demo.ngtypecheck.ts
>
> コンパイラの option（既定に足したもの）: `{}`
>
> ▶ [このデモはサイトで動かせます](https://angular-deep-dive-cyan.vercel.app/chapter/tcx-tcb-utils)

📄 `記録のスクリプト ch8.mjs`

```js
// 第 8 回 tcx-tcb-utils の記録。ジェネリックなディレクティブの型コンストラクタ（宣言か inline か any か）と、
// DOM スキーマの診断を、入力を切り替えて NgtscProgram で型チェックした結果。
import { withProgram, allDiagnostics, typeCheckFiles, writeData, SITE, scriptText, rawShimDiagnostics } from './lib.mjs';

const H = `import {Component, Directive, Input, CUSTOM_ELEMENTS_SCHEMA, NgModule} from '@angular/core';\n`;
const gen = (decl, extra = '', tpl = '<div [rows]="list"></div>') => ({
  'demo.ts': H + extra + `
@Directive({selector: '[rows]'})
export class RowsDir${decl} {
  @Input() rows: T[] = [];
}

@Component({selector: 'app-demo', imports: [RowsDir], template: '${tpl}'})
export class Demo {
  list = [{id: 1, name: 'a'}];
}
`,
});
const dom = (tpl, meta = '') => ({
  'demo.ts': H + `
@Component({selector: 'app-demo',${meta} template: \`${tpl}\`})
export class Demo {
  x = 1;
}
`,
});

const DEFS = [
  { group: '型コンストラクタ', key: 'exp', label: '制約の型を export している', files: gen('<T extends Row>', 'export interface Row { id: number; }\n') },
  { group: '型コンストラクタ', key: 'unexp', label: '制約の型を export していない', files: gen('<T extends Row>', 'interface Row { id: number; }\n') },
  { group: '型コンストラクタ', key: 'unexpErr', label: '同じものを Error モードで', files: gen('<T extends Row>', 'interface Row { id: number; }\n'), mode: 1 },
  { group: '型コンストラクタ', key: 'unexpDefault', label: '既定値の型を export していない', files: gen('<T = Row>', 'interface Row { id: number; }\n') },
  { group: '型コンストラクタ', key: 'literal', label: "制約が文字列の型（T extends 'a' | 'b'）", files: {
    'demo.ts': H + `
@Directive({selector: '[mode]'})
export class ModeDir<T extends 'a' | 'b'> {
  @Input() mode!: T;
}

@Component({selector: 'app-demo', imports: [ModeDir], template: '<div mode="a"></div>'})
export class Demo {}
` } },
  { group: '型コンストラクタ', key: 'local', label: '制約がほかの型引数（K extends keyof T）', files: {
    'demo.ts': H + `
@Directive({selector: '[pick]'})
export class PickDir<T, K extends keyof T> {
  @Input() pick!: T;
  @Input() key!: K;
}

@Component({selector: 'app-demo', imports: [PickDir], template: '<div [pick]="obj" key="id"></div>'})
export class Demo {
  obj = {id: 1};
}
` } },
  { group: '型コンストラクタ', key: 'typeofq', label: '制約が typeof（export していない値）', files: {
    'demo.ts': H + `const SIZES = {s: 1, m: 2};

@Directive({selector: '[size]'})
export class SizeDir<T extends keyof typeof SIZES> {
  @Input() size!: T;
}

@Component({selector: 'app-demo', imports: [SizeDir], template: '<div size="s"></div>'})
export class Demo {}
` } },
  { group: '型コンストラクタ', key: 'typeofMiss', label: '同じ typeof で size="xl"（誤り）', files: {
    'demo.ts': H + `const SIZES = {s: 1, m: 2};

@Directive({selector: '[size]'})
export class SizeDir<T extends keyof typeof SIZES> {
  @Input() size!: T;
}

@Component({selector: 'app-demo', imports: [SizeDir], template: '<div size="xl"></div>'})
export class Demo {}
` } },
  { group: '型コンストラクタ', key: 'literalMiss', label: "比べる：制約を 's' | 'm' と書いて size=\"xl\"", files: {
    'demo.ts': H + `
@Directive({selector: '[size]'})
export class SizeDir<T extends 's' | 'm'> {
  @Input() size!: T;
}

@Component({selector: 'app-demo', imports: [SizeDir], template: '<div size="xl"></div>'})
export class Demo {}
` } },
  { group: '型コンストラクタ', key: 'global', label: '制約が DOM の型（T extends HTMLElement）', files: {
    'demo.ts': H + `
@Directive({selector: '[host]'})
export class HostDir<T extends HTMLElement> {
  @Input() host!: T;
}

@Component({selector: 'app-demo', imports: [HostDir], template: '<div [host]="el"></div>'})
export class Demo {
  el = document.body;
}
` } },
  { group: '型コンストラクタ', key: 'globalLs', label: '同じものを CopySourceToTcb（言語サービス）で', mode: 2, files: {
    'demo.ts': H + `
@Directive({selector: '[host]'})
export class HostDir<T extends HTMLElement> {
  @Input() host!: T;
}

@Component({selector: 'app-demo', imports: [HostDir], template: '<div [host]="el"></div>'})
export class Demo {
  el = document.body;
}
` } },
  { group: '型コンストラクタ', key: 'unbound', label: '入力が 2 つ、束縛は 1 つ', files: {
    'demo.ts': H + `interface Row { id: number; }

@Directive({selector: '[rows]'})
export class RowsDir<T extends Row> {
  @Input() rows: T[] = [];
  @Input() pick: T | null = null;
}

@Component({selector: 'app-demo', imports: [RowsDir], template: '<div [rows]="list"></div>'})
export class Demo {
  list = [{id: 1, name: 'a'}];
}
` } },
  { group: '型コンストラクタ', key: 'mismatch', label: '推論した T と合わない値', files: {
    'demo.ts': H + `interface Row { id: number; }

@Directive({selector: '[rows]'})
export class RowsDir<T extends Row> {
  @Input() rows: T[] = [];
}

@Component({selector: 'app-demo', imports: [RowsDir], template: '<div [rows]="list"></div>'})
export class Demo {
  list = [{name: 'a'}];
}
` } },

  { group: 'DOM スキーマ', key: 'prop', label: '知らないプロパティ [foo]', files: dom('<div [foo]="x"></div>') },
  { group: 'DOM スキーマ', key: 'attr', label: '静的な属性 foo="1"', files: dom('<div foo="1"></div>') },
  { group: 'DOM スキーマ', key: 'attrBind', label: '[attr.foo]', files: dom('<div [attr.foo]="x"></div>') },
  { group: 'DOM スキーマ', key: 'alias', label: '属性名の別名 [for]（→ htmlFor）', files: dom('<label [for]="x"></label>') },
  { group: 'DOM スキーマ', key: 'on', label: 'イベントの属性 [onclick]', files: dom('<div [onclick]="x"></div>') },
  { group: 'DOM スキーマ', key: 'ng', label: 'ng- で始まる要素 <ng-container [foo]>', files: dom('<ng-container [foo]="x"></ng-container>') },
  { group: 'DOM スキーマ', key: 'dash', label: 'ダッシュ入りの要素 <my-el [foo]>', files: dom('<my-el [foo]="x"></my-el>') },
  { group: 'DOM スキーマ', key: 'dashSchema', label: '同じものに CUSTOM_ELEMENTS_SCHEMA', files: dom('<my-el [foo]="x"></my-el>', ' schemas: [CUSTOM_ELEMENTS_SCHEMA],') },
  { group: 'DOM スキーマ', key: 'noDash', label: 'ダッシュなしの知らない要素 <abc>', files: dom('<abc></abc>') },
  { group: 'DOM スキーマ', key: 'xhtml', label: 'svg の foreignObject の中の <div> と <abc>', files: dom('<svg><foreignObject><div [title]="x"></div><abc></abc></foreignObject></svg>') },
  { group: 'DOM スキーマ', key: 'module', label: 'NgModule のコンポーネントで [foo]', files: {
    'demo.ts': H + `
@Component({selector: 'app-demo', standalone: false, template: '<div [foo]="x"></div>'})
export class Demo {
  x = 1;
}

@NgModule({declarations: [Demo]})
export class DemoModule {}
` } },
];

const scenes = [];
for (const d of DEFS) {
  const r = withProgram(d.files, {}, ({ program, compiler, dir }) => {
    const diagnostics = allDiagnostics(program, dir);
    return { diagnostics, files: typeCheckFiles(compiler, dir), raw: rawShimDiagnostics(compiler, dir) };
  }, d.mode !== undefined ? { mode: d.mode } : {});
  scenes.push({
    key: d.key, group: d.group, label: d.label,
    note: 'TCB・型コンストラクタが入ったファイル: ' + (r.files.map((f) => f.name).join('・') || '（なし）') + (d.mode === 1 ? '（InliningMode.Error）' : d.mode === 2 ? '（InliningMode.CopySourceToTcb）' : ''),
    options: JSON.stringify(d.mode === 1 ? { inliningMode: 'Error' } : d.mode === 2 ? { inliningMode: 'CopySourceToTcb' } : {}),
    files: Object.entries(d.files).map(([name, text]) => ({ name, text })),
    diagnostics: r.diagnostics,
    blocks: [
      ...r.files.map((f) => ({ title: '型チェックのプログラムの ' + f.name, text: f.text })),
      ...(r.raw.length ? [{ title: 'shim に TypeScript が出した診断（テンプレートに戻す前）', text: r.raw.map((x) => `${x.code} ${x.file}:${x.pos} ${x.text}`).join('\n') + '\n' }] : []),
    ],
  });
  console.error(d.key, r.files.map((f) => f.name).join(','), r.diagnostics.map((x) => x.code + ' ' + x.span).join(' | '), 'RAW', r.raw.map((x) => x.code + ' ' + x.text).join(' | '));
}
if (process.argv[2] === 'write') {
  writeData(SITE + '/tcx-tcb-utils.data.ts', { SCENES: scenes, RECORD_SCRIPT: scriptText('ch8.mjs') }, '第 8 回の記録（手元の記録のスクリプト ch8.mjs と共通部分 lib.mjs を走らせた出力）');
}

```

## テストと直し方

- typecheck/test の `type_parameter_emitter_spec.ts` の `describe('type parameter emitter')`（:31）に 24 の it があり、`it('can emit literal types')`（:163）、`it('cannot emit references to non-exported local declarations')`（:226）、`it('can opt into emitting references to ambient types')`（:471）などが判定を固めています。`typeof` の制約を試す it はありません。
- `type_constructor_spec.ts` の `describe('ctors')`（:68）が宣言の形、`describe('input type coercion')`（:195）が coercion を確かめます。

📄 `ターミナル（../angular で実行）`

```
cd ../angular
pnpm bazel test //packages/compiler-cli/src/ngtsc/typecheck/test:test \
  --nocache_test_results --test_output=all \
  '--test_arg=--filter=type parameter emitter|ngtsc typechecking'
```

📄 `出力（2026-12-03 に実行）`

```
==================== Test output for //packages/compiler-cli/src/ngtsc/typecheck/test:test:
Ran 112 of 1747 specs
112 specs, 0 failures
//packages/compiler-cli/src/ngtsc/typecheck/test:test                    PASSED in 1.4s
```

1. **typeof の見逃しなら**

   入口は 2 つです。translator/src/type\_emitter.ts の `visitNode` で `ts.isTypeQueryNode` を「書き出せない」にする（inline の型コンストラクタに回る）か、type\_parameter\_emitter.ts の `canEmitType`（41〜60 行目）で問い合わせの名前も `resolveTypeReference` と同じ確かめ方をするかです。spec は type\_parameter\_emitter\_spec.ts の :226 の隣に `it('cannot emit typeof queries of local declarations')` の形で足し、結合は test/ngtsc/template\_typecheck\_spec.ts に「`keyof typeof` の制約で誤った値を渡すと TS2322」を足します。
2. **古いコメントなら**

   ts\_util.ts:22〜23 の例と tcb\_util.ts:332 の関数名です。振る舞いは変わらないので spec は要りません。

## 聞かれそうな質問

**Q. ジェネリックなディレクティブの型コンストラクタは、どこに書かれますか。**

制約と既定を shim から参照できれば shim の先頭の `_ctor1` の宣言、できなければ ng build ではクラスの中の `static ngTypeCtor`（type\_constructor.ts:72〜74・189〜197）、inline ができない環境では型引数を any にした `RowsDir<any>` です。

**Q. 「参照できるか」は何で決まりますか。**

TypeParameterEmitter が型の参照ごとに宣言を引き（type\_parameter\_emitter.ts:89〜119）、自分の型引数ならそのまま、それ以外は ReferenceEmitter で shim から import できるかを見ます。グローバルの型は AllowAmbientReferences が無いので「できない」です。

**Q. 型コンストラクタの型引数に = any が付くのはなぜですか。**

推論が any から失敗したとき既定の型が使われるので、既定を any にして余計な型の誤りを防ぐためです（type\_constructor.ts:202〜203、tcb\_util.ts:318）。

**Q. shim の中の TypeScript の誤りは、なぜ利用者に見えないことがあるのですか。**

テンプレートの位置の印（`/*12,34*/` のコメント）が無い場所の誤りは、テンプレートに戻せないので捨てられるからです。型コンストラクタの宣言や型引数の宣言はこの場所にあたり、4 節の typeof の誤りはここで消えます。

**Q. DOM スキーマで静的な属性 foo="1" が誤りにならないのはなぜですか。**

記録係が調べるのは要素の名前とプロパティの束縛（`[foo]`）だけで、静的な属性と `[attr.foo]` は呼ばれないからです（呼ぶ側は compiler/src/typecheck/ops/schema.ts:58〜59 で Property と TwoWay だけを選びます。[第 8 回](../typecheck/08-typecheck-elements-dom.md)）。

## 読み終えて

- 型コンストラクタは「宣言の関数・inline の関数・any」の 3 つで、分かれ目は制約と既定を shim から参照できるかです。
- 参照できるかは型の参照（TypeReference）ごとに調べられ、`typeof X` の問い合わせは調べられません。そのためテンプレートの誤りを見逃す入力があります。
- shim の中の位置の印が無い場所の TypeScript の誤りは、利用者には出ません。記録では「テンプレートに戻す前」の診断も並べて確かめました。
- DOM スキーマの記録係は OOB と同じく shim ごとで、要素の名前と \[prop\] の束縛だけを見ます。

---

← 前: [補完の候補を出す：CompletionEngine と TCB のコメント](07-tcx-completion.md)  
次: [型チェックの設定と API：TypeCheckingConfig と TemplateTypeChecker の約束](09-tcx-api.md) →
