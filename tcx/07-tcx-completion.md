[目次](../README.md) › [テンプレート型チェックの読み残し：TemplateTypeChecker・記号・帯域外の診断・拡張診断を行で埋める](README.md) › 第 7 回 / 全 12 回

# 補完の候補を出す：CompletionEngine と TCB のコメント

> typecheck/src/completion.ts・api/completion.ts・comments.ts と checker.ts の補完の入口：getGlobalCompletions の 3 つの位置とテンプレートの名前の表（@for・@if のブロックの名前が入らない理由）、getExpressionCompletionLocation・getLiteralCompletionLocation の TCB の位置、TCB のコメント（範囲・式の印・ディレクティブの番号）を読む findFirstMatchingNode・findAllMatchingNodes。

angular/angular · 読了 約 11 分 · 発展 · [サイトで読む（デモが動きます）](https://angular-deep-dive-cyan.vercel.app/chapter/tcx-completion)

---

この章では、言語サービスがテンプレートの補完の候補を作るときに、TemplateTypeChecker が返す「TCB の中のどこで TypeScript に補完を尋ねればよいか」の位置の作り方を読みます。受け手の無い名前の補完（`getGlobalCompletions`）、`a.b` の `b` の補完（`getExpressionCompletionLocation`）、文字列の補完（`getLiteralCompletionLocation`）と、それらが TCB の中の節点を探すのに使うコメントの読み方（comments.ts）です。テンプレートの位置を切り替えて呼んだ記録と、npm の言語サービスで同じ位置を尋ねた記録を並べます。

読む対象は `packages/compiler-cli/src/ngtsc/typecheck/src/completion.ts`（298 行）、`typecheck/api/completion.ts`（93 行）、`typecheck/src/comments.ts`（211 行）と checker.ts の補完の入口です。TCB に補完のための `this.` を置く仕組みと `CompletionEngine` のコンストラクタは[TemplateTypeChecker の章](../typecheck/19-typecheck-template-type-checker.md)の 5 節、言語サービスの側（候補をまとめて返す `CompletionBuilder`）は[式の補完の章](../ls/12-ls-completions.md)、TCB のコメントの種類は[診断の対応付けの章](../typecheck/16-typecheck-diagnostics-mapping.md)の 1 節で読みました。

1. [1. TemplateTypeCheckerImpl の状態](01-tcx-checker-state.md)
2. [2. 診断を集めて返す](02-tcx-checker-diagnostics.md)
3. [3. スコープと import の候補](03-tcx-checker-scope.md)
4. [4. テンプレートの中を記号に直す](04-tcx-symbols.md)
5. [5. 帯域外（OOB）の診断](05-tcx-oob.md)
6. [6. TCB をどこに書くか](06-tcx-context.md)
7. **7. 補完の候補を出す**（この章）
8. [8. TCB の小道具](08-tcx-tcb-utils.md)
9. [9. 型チェックの設定と API](09-tcx-api.md)
10. [10. 拡張診断（1）](10-tcx-extended-signal-defer.md)
11. [11. 拡張診断（2）](11-tcx-extended-rest.md)
12. [12. spec と issue](12-tcx-tests-issues.md)

> [!NOTE]
> **ポイント**
>
> 引用は ../angular（8576f161ae4、22.2.0-next.7）の行です。DEMO の記録は npm の `@angular/compiler-cli` 22.2.7 と `@angular/language-service` 22.2.7 を Node で動かしたものです。completion.ts と comments.ts の関数は 22.2.7 のバンドルと同じ中身でした（[第 1 回](01-tcx-checker-state.md)の DEMO の下に方法）。8576f161ae4 から新しい本家（74961c66242）までに、この章の 3 つのファイルは変わっていません。

## 1. 補完の約束：api/completion.ts

📄 `angular/packages/compiler-cli/src/ngtsc/typecheck/api/completion.ts` L13–41 （▶ の行: 16, 22–25, 31–32, 37）

```ts
13 │ /**
14 │  * An autocompletion source of any kind.
15 │  */
16 ▶ export type Completion = ReferenceCompletion | VariableCompletion | LetDeclarationCompletion;
17 │ 
18 │ /**
19 │  * Discriminant of an autocompletion source (a `Completion`).
20 │  */
21 │ 
22 ▶ export enum CompletionKind {
23 ▶   Reference,
24 ▶   Variable,
25 ▶   LetDeclaration,
26 │ }
27 │ 
28 │ /**
29 │  * An autocompletion result representing a local reference declared in the template.
30 │  */
31 ▶ export interface ReferenceCompletion {
32 ▶   kind: CompletionKind.Reference;
33 │ 
34 │   /**
35 │    * The `TmplAstReference` from the template which should be available as a completion.
36 │    */
37 ▶   node: TmplAstReference;
38 │ }
39 │ 
40 │ /**
41 │  * An autocompletion result representing a variable declared in the template.
```

📄 `angular/packages/compiler-cli/src/ngtsc/typecheck/api/completion.ts` L42–62 （▶ の行: 43–44, 49, 55–56, 61）

```ts
42 │  */
43 ▶ export interface VariableCompletion {
44 ▶   kind: CompletionKind.Variable;
45 │ 
46 │   /**
47 │    * The `TmplAstVariable` from the template which should be available as a completion.
48 │    */
49 ▶   node: TmplAstVariable;
50 │ }
51 │ 
52 │ /**
53 │  * An autocompletion result representing an `@let` declaration in the template.
54 │  */
55 ▶ export interface LetDeclarationCompletion {
56 ▶   kind: CompletionKind.LetDeclaration;
57 │ 
58 │   /**
59 │    * The `TmplAstLetDeclaration` from the template which should be available as a completion.
60 │    */
61 ▶   node: TmplAstLetDeclaration;
62 │ }
```

📄 `angular/packages/compiler-cli/src/ngtsc/typecheck/api/completion.ts` L64–93 （▶ の行: 67–69, 71, 76, 82–84, 86, 90, 92）

```ts
64 │ /**
65 │  * Autocompletion data for an expression in the global scope.
66 │  *
67 ▶  * Global completion is accomplished by merging data from two sources:
68 ▶  *  * TypeScript completion of the component's class members.
69 ▶  *  * Local references and variables that are in scope at a given template level.
70 │  */
71 ▶ export interface GlobalCompletion {
72 │   /**
73 │    * A location within the type-checking shim where TypeScript's completion APIs can be used to
74 │    * access completions for the template's component context (component class members).
75 │    */
76 ▶   componentContext: TcbLocation;
77 │ 
78 │   /**
79 │    * `Map` of local references and variables that are visible at the requested level of the
80 │    * template.
81 │    *
82 ▶    * Shadowing of references/variables from multiple levels of the template has already been
83 ▶    * accounted for in the preparation of `templateContext`. Entries here shadow component members of
84 ▶    * the same name (from the `componentContext` completions).
85 │    */
86 ▶   templateContext: Map<string, ReferenceCompletion | VariableCompletion | LetDeclarationCompletion>;
87 │ 
88 │   /**
89 │    * A location within the type-checking shim where TypeScript's completion APIs can be used to
90 ▶    * access completions for the AST node of the cursor position (primitive constants).
91 │    */
92 ▶   nodeContext: TcbLocation | null;
93 │ }
```

テンプレートが自分で宣言した名前の候補は、16 行目の 3 種類（参照・変数・`@let`）で、どれもテンプレートの節点（37・49・61 行目）をそのまま持ちます。型や説明は、言語サービスがあとでその節点の記号（[第 4 回](04-tcx-symbols.md)）から引きます。

`GlobalCompletion`（71 行目）は、67〜69 行目のとおり 2 つの出どころを合わせるための材料です。76 行目の `componentContext` はコンポーネントのメンバーを TypeScript に尋ねる TCB の位置、86 行目の `templateContext` はその場所で見えるテンプレートの名前の表、92 行目の `nodeContext` はカーソルの節点そのものの位置（90 行目のとおり `true`・`null` のような値の候補のため）です。82〜84 行目、表の名前はコンポーネントの同じ名前のメンバーを隠します。言語サービスは TypeScript の候補のうち表にある名前を飛ばします（language-service/src/completions.ts:573）。

## 2. 入口と CompletionEngine のキャッシュ

📄 `angular/packages/compiler-cli/src/ngtsc/typecheck/src/checker.ts` L835–873 （▶ の行: 840–842, 844–845, 853, 857–858, 866, 870–871）

```ts
835 │   getGlobalCompletions(
836 │     context: TmplAstTemplate | null,
837 │     component: ts.ClassDeclaration,
838 │     node: AST | TmplAstNode,
839 │   ): GlobalCompletion | null {
840 ▶     const engine = this.getOrCreateCompletionEngine(component);
841 ▶     if (engine === null) {
842 ▶       return null;
843 │     }
844 ▶     return this.perf.inPhase(PerfPhase.TtcAutocompletion, () =>
845 ▶       engine.getGlobalCompletions(context, node),
846 │     );
847 │   }
848 │ 
849 │   getExpressionCompletionLocation(
850 │     ast: PropertyRead | SafePropertyRead,
851 │     component: ts.ClassDeclaration,
852 │   ): TcbLocation | null {
853 ▶     const engine = this.getOrCreateCompletionEngine(component);
854 │     if (engine === null) {
855 │       return null;
856 │     }
857 ▶     return this.perf.inPhase(PerfPhase.TtcAutocompletion, () =>
858 ▶       engine.getExpressionCompletionLocation(ast),
859 │     );
860 │   }
861 │ 
862 │   getLiteralCompletionLocation(
863 │     node: LiteralPrimitive | TmplAstTextAttribute,
864 │     component: ts.ClassDeclaration,
865 │   ): TcbLocation | null {
866 ▶     const engine = this.getOrCreateCompletionEngine(component);
867 │     if (engine === null) {
868 │       return null;
869 │     }
870 ▶     return this.perf.inPhase(PerfPhase.TtcAutocompletion, () =>
871 ▶       engine.getLiteralCompletionLocation(node),
872 │     );
873 │   }
```

📄 `angular/packages/compiler-cli/src/ngtsc/typecheck/src/checker.ts` L1153–1160 （▶ の行: 1154–1155, 1159）

```ts
1153 │ 
1154 ▶   getGlobalTsContext(component: ts.ClassDeclaration): TcbLocation | null {
1155 ▶     const engine = this.getOrCreateCompletionEngine(component);
1156 │     if (engine === null) {
1157 │       return null;
1158 │     }
1159 ▶     return engine.getGlobalTsContext();
1160 │   }
```

checker の 3 つの補完の関数は、どれも 840・853・866 行目でコンポーネントごとの `CompletionEngine` を作るか取り出し（935〜948 行目、[TemplateTypeChecker の章](../typecheck/19-typecheck-template-type-checker.md)で引用）、性能の記録の `TtcAutocompletion` の区間で engine に任せます。TCB が無ければ `null` です。1154〜1160 行目の `getGlobalTsContext` も engine に聞きます。[第 3 回](03-tcx-checker-scope.md)の「ほかのファイルから import できるもの」が、この位置で TypeScript の自動 import の候補を尋ねます。

📄 `angular/packages/compiler-cli/src/ngtsc/typecheck/src/completion.ts` L38–64 （▶ の行: 39–42, 45, 49, 55–57, 60–62）

```ts
38 │ /**
39 ▶  * Powers autocompletion for a specific component.
40 ▶  *
41 ▶  * Internally caches autocompletion results, and must be discarded if the component template or
42 ▶  * surrounding TS program have changed.
43 │  */
44 │ export class CompletionEngine {
45 ▶   private componentContext: TcbLocation | null;
46 │   /**
47 │    * Get the `TcbLocation` for the global context, which is the location of the `this` variable.
48 │    */
49 ▶   private globalTsContext: TcbLocation | null;
50 │ 
51 │   /**
52 │    * Cache of completions for various levels of the template, including the root template (`null`).
53 │    * Memoizes `getTemplateContextCompletions`.
54 │    */
55 ▶   private templateContextCache = new Map<
56 ▶     TmplAstTemplate | null,
57 ▶     Map<string, ReferenceCompletion | VariableCompletion | LetDeclarationCompletion>
58 │   >();
59 │ 
60 ▶   private expressionCompletionCache = new Map<
61 ▶     PropertyRead | SafePropertyRead | LiteralPrimitive | TmplAstTextAttribute,
62 ▶     TcbLocation
63 │   >();
64 │ 
```

📄 `angular/packages/compiler-cli/src/ngtsc/typecheck/src/completion.ts` L96–108 （▶ の行: 97–98, 101, 104–106）

```ts
 96 │ 
 97 ▶   getGlobalTsContext(): TcbLocation | null {
 98 ▶     return this.globalTsContext;
 99 │   }
100 │ 
101 ▶   /**
102 │    * Get global completions within the given template context and AST node.
103 │    *
104 ▶    * @param context the given template context - either a `TmplAstTemplate` embedded view, or `null`
105 ▶    *     for the root
106 ▶    * template context.
107 │    * @param node the given AST node
108 │    */
```

engine の中には 2 つのキャッシュがあります。55〜58 行目はテンプレートの階層（`<ng-template>` か、ルートの `null`）ごとの名前の表、60〜63 行目は式や文字列の節点ごとの位置です。39〜42 行目のとおり、テンプレートか `ts.Program` が変わったら engine ごと捨てる約束で、checker の `completionCache` がその単位です（[第 1 回](01-tcx-checker-state.md)の 1 節）。45 行目の `componentContext` は TCB の `this.` の直後、49 行目の `globalTsContext` はその 1 文字手前（`.` の位置）で、コンストラクタの 84・89 行目で決まります。

## 3. getGlobalCompletions：どの名前の表を渡すか

`getGlobalCompletions` の前半（109〜135 行目、[TemplateTypeChecker の章](../typecheck/19-typecheck-template-type-checker.md)で引用）は、`componentContext` が無ければ `null`、あれば名前の表を作り、カーソルの節点が空の式（`EmptyExpr`、TCB では `undefined`）ならその位置を `nodeContext` にします。残りの行です。

📄 `angular/packages/compiler-cli/src/ngtsc/typecheck/src/completion.ts` L136–159 （▶ の行: 137–139, 141–143, 146, 149, 154–157）

```ts
136 │ 
137 ▶     if (
138 ▶       node instanceof PropertyRead &&
139 ▶       (node.receiver instanceof ImplicitReceiver || node.receiver instanceof ThisReceiver)
140 │     ) {
141 ▶       const nodeLocation = findFirstMatchingNode(this.tcb, {
142 ▶         filter: ts.isPropertyAccessExpression,
143 ▶         withSpan: node.sourceSpan,
144 │       });
145 │       if (nodeLocation) {
146 ▶         nodeContext = {
147 │           tcbPath: this.tcbPath,
148 │           isShimFile: this.tcbIsShim,
149 ▶           positionInFile: nodeLocation.getStart(),
150 │         };
151 │       }
152 │     }
153 │ 
154 ▶     return {
155 ▶       componentContext: this.componentContext,
156 ▶       templateContext,
157 ▶       nodeContext,
158 │     };
159 │   }
```

📄 `angular/packages/compiler-cli/src/ngtsc/typecheck/src/completion.ts` L257–273 （▶ の行: 258–259, 262–263, 265–266, 269）

```ts
257 │ 
258 ▶   /**
259 ▶    * Get global completions within the given template context - either a `TmplAstTemplate` embedded
260 │    * view, or `null` for the root context.
261 │    */
262 ▶   private getTemplateContextCompletions(
263 ▶     context: TmplAstTemplate | null,
264 │   ): Map<string, ReferenceCompletion | VariableCompletion | LetDeclarationCompletion> | null {
265 ▶     if (this.templateContextCache.has(context)) {
266 ▶       return this.templateContextCache.get(context)!;
267 │     }
268 │ 
269 ▶     const templateContext = new Map<
270 │       string,
271 │       ReferenceCompletion | VariableCompletion | LetDeclarationCompletion
272 │     >();
273 │ 
```

- **137〜152 行目**：カーソルが受け手の無い名前（`{{ ti }}` の `ti`、TCB では `(this).ti`）なら、その `PropertyAccessExpression` の位置を `nodeContext` にします。
- **262〜273 行目**：名前の表は、引数の `context`（`TmplAstTemplate` か `null`）ごとに作って覚えます。中身（274〜293 行目、[@let の型チェックの章](../letd/05-letd-typecheck.md)で引用）は、`boundTarget.getEntitiesInScope(context)` の参照・変数・`@let` を 3 種類の候補に直すだけです。

ここで、型の上の約束が 1 つ狭いことに気づきます。`getEntitiesInScope`（compiler/src/render3/view/t2\_api.ts:278）は `@for` や `@if` のブロックも受け取れますが、`getGlobalCompletions` の `context` は 110・263 行目のとおり `TmplAstTemplate | null` だけで、api/checker.ts:206 も同じです。言語サービスは、カーソルの位置から外へたどって最初の `TmplAstTemplate` を `context` にします（language-service/src/template\_target.ts:287〜293）。`@for` の本体はテンプレートではないので `null`（ルート）が渡り、`@for` の `item` や `$index`、`@if (x; as y)` の `y` は名前の表に入りません。DEMO の「`@for` の中」と、npm の言語サービスに尋ねた記録がこれです。

## 4. a.b の b と、文字列の補完の位置

📄 `angular/packages/compiler-cli/src/ngtsc/typecheck/src/completion.ts` L161–189 （▶ の行: 162, 168, 170–172, 174–177, 179, 182–184）

```ts
161 │   getExpressionCompletionLocation(expr: PropertyRead | SafePropertyRead): TcbLocation | null {
162 ▶     if (this.expressionCompletionCache.has(expr)) {
163 │       return this.expressionCompletionCache.get(expr)!;
164 │     }
165 │ 
166 │     // Completion works inside property reads and method calls.
167 │     let tsExpr: ts.PropertyAccessExpression | null = null;
168 ▶     if (expr instanceof PropertyRead) {
169 │       // Non-safe navigation operations are trivial: `foo.bar` or `foo.bar()`
170 ▶       tsExpr = findFirstMatchingNode(this.tcb, {
171 ▶         filter: ts.isPropertyAccessExpression,
172 ▶         withSpan: expr.nameSpan,
173 │       });
174 ▶     } else if (expr instanceof SafePropertyRead) {
175 ▶       // Safe navigation operations in strict mode are emitted as optional chains and in
176 ▶       // compatibility mode as regular property accesses wrapped in casts/assertions.
177 ▶       tsExpr = findFirstMatchingNode(this.tcb, {
178 │         filter: ts.isPropertyAccessExpression,
179 ▶         withSpan: expr.nameSpan,
180 │       });
181 │ 
182 ▶       // Fall back to the older ternary-based TCB shape for compatibility.
183 ▶       const ternaryExpr =
184 ▶         tsExpr === null
185 │           ? findFirstMatchingNode(this.tcb, {
186 │               filter: ts.isParenthesizedExpression,
187 │               withSpan: expr.sourceSpan,
188 │             })
189 │           : null;
```

📄 `angular/packages/compiler-cli/src/ngtsc/typecheck/src/completion.ts` L190–215 （▶ の行: 190–191, 193–196, 199, 204, 208, 211, 213）

```ts
190 ▶       if (ternaryExpr !== null && ts.isConditionalExpression(ternaryExpr.expression)) {
191 ▶         const whenTrue = ternaryExpr.expression.whenTrue;
192 │ 
193 ▶         if (ts.isPropertyAccessExpression(whenTrue)) {
194 ▶           tsExpr = whenTrue;
195 ▶         } else if (
196 ▶           ts.isCallExpression(whenTrue) &&
197 │           ts.isPropertyAccessExpression(whenTrue.expression)
198 │         ) {
199 ▶           tsExpr = whenTrue.expression;
200 │         }
201 │       }
202 │     }
203 │ 
204 ▶     if (tsExpr === null) {
205 │       return null;
206 │     }
207 │ 
208 ▶     const res: TcbLocation = {
209 │       tcbPath: this.tcbPath,
210 │       isShimFile: this.tcbIsShim,
211 ▶       positionInFile: tsExpr.name.getEnd(),
212 │     };
213 ▶     this.expressionCompletionCache.set(expr, res);
214 │     return res;
215 │   }
```

`getExpressionCompletionLocation` は、`a.b` の `b`（名前の範囲 `nameSpan`）の位置にある `PropertyAccessExpression` を探し、211 行目で名前の終わりの位置を返します。言語サービスはそこで TypeScript に「`a.` のあとに何が来るか」を尋ねます。`a?.b` は、175〜176 行目のコメントのとおり、strict なら optional chaining、互換の形なら型の変換で包んだ普通のアクセスで書かれるので、まず同じ探し方をし、見つからなければ 182〜201 行目で古い三項演算子の形（`(a == null ? undefined : a.b)`）の `whenTrue` を見ます。2026-04 の 47fcbc47046 で、TCB の `a?.b` の形が変わったときに足された道です。

📄 `angular/packages/compiler-cli/src/ngtsc/typecheck/src/completion.ts` L217–256 （▶ の行: 218, 224–227, 229–230, 233–235, 244–247, 252）

```ts
217 │   getLiteralCompletionLocation(expr: LiteralPrimitive | TmplAstTextAttribute): TcbLocation | null {
218 ▶     if (this.expressionCompletionCache.has(expr)) {
219 │       return this.expressionCompletionCache.get(expr)!;
220 │     }
221 │ 
222 │     let tsExpr: ts.StringLiteral | ts.NumericLiteral | null = null;
223 │ 
224 ▶     if (expr instanceof TmplAstTextAttribute) {
225 ▶       const strNode = findFirstMatchingNode(this.tcb, {
226 ▶         filter: ts.isParenthesizedExpression,
227 ▶         withSpan: expr.sourceSpan,
228 │       });
229 ▶       if (strNode !== null && ts.isStringLiteral(strNode.expression)) {
230 ▶         tsExpr = strNode.expression;
231 │       }
232 │     } else {
233 ▶       tsExpr = findFirstMatchingNode(this.tcb, {
234 ▶         filter: (n: ts.Node): n is ts.NumericLiteral | ts.StringLiteral =>
235 ▶           ts.isStringLiteral(n) || ts.isNumericLiteral(n),
236 │         withSpan: expr.sourceSpan,
237 │       });
238 │     }
239 │ 
240 │     if (tsExpr === null) {
241 │       return null;
242 │     }
243 │ 
244 ▶     let positionInShimFile = tsExpr.getEnd();
245 ▶     if (ts.isStringLiteral(tsExpr)) {
246 ▶       // In the shimFile, if `tsExpr` is a string, the position should be in the quotes.
247 ▶       positionInShimFile -= 1;
248 │     }
249 │     const res: TcbLocation = {
250 │       tcbPath: this.tcbPath,
251 │       isShimFile: this.tcbIsShim,
252 ▶       positionInFile: positionInShimFile,
253 │     };
254 │     this.expressionCompletionCache.set(expr, res);
255 │     return res;
256 │   }
```

文字列の補完は、`<app-child mode="wi">` の属性（224〜231 行目、TCB では `("wi")` と括弧で包まれる）と、式の中の文字列や数（232〜238 行目）の 2 通りです。244〜248 行目、文字列なら終わりの引用符の 1 文字手前（引用符の中）を返します。TypeScript はそこで、代入先の型（`'compact' | 'wide'`）から候補を出します。2021-07 の 7c35ca0e003（#42729「support autocomplete string literal union types in templates」）で入りました。

## 5. TCB のコメントを読む：comments.ts

📄 `angular/packages/compiler-cli/src/ngtsc/typecheck/src/comments.ts` L9–17 （▶ の行: 12–13, 15）

```ts
 9 │ import {
10 │   AbsoluteSourceSpan,
11 │   ParseSourceSpan,
12 ▶   CommentTriviaType,
13 ▶   ExpressionIdentifier,
14 │ } from '@angular/compiler';
15 ▶ export {CommentTriviaType, ExpressionIdentifier};
16 │ import ts from 'typescript';
17 │ 
```

コメントの種類（`CommentTriviaType`）と式の印（`ExpressionIdentifier`）は、TCB を書く側と同じく `@angular/compiler` から読み、15 行目で再 export します（書く側は[診断の対応付けの章](../typecheck/16-typecheck-diagnostics-mapping.md)の 1 節）。この章で使う印は、補完の `/*T:COMPCOMP*/`、ディレクティブの `/*T:DIR:番号*/`、範囲の `/*開始,終了*/` です。

📄 `angular/packages/compiler-cli/src/ngtsc/typecheck/src/comments.ts` L61–87 （▶ の行: 61, 64–66, 71–74, 80–81, 83）

```ts
61 ▶ function makeRecursiveVisitor<T extends ts.Node>(
62 │   visitor: (node: ts.Node) => T | null,
63 │ ): (node: ts.Node) => T | undefined {
64 ▶   function recursiveVisitor(node: ts.Node): T | undefined {
65 ▶     const res = visitor(node);
66 ▶     return res !== null ? res : node.forEachChild(recursiveVisitor);
67 │   }
68 │   return recursiveVisitor;
69 │ }
70 │ 
71 ▶ export interface FindOptions<T extends ts.Node> {
72 ▶   filter: (node: ts.Node) => node is T;
73 ▶   withExpressionIdentifier?: ExpressionIdentifier;
74 ▶   withSpan?: AbsoluteSourceSpan | ParseSourceSpan;
75 │ }
76 │ 
77 │ function getSpanFromOptions(opts: FindOptions<ts.Node>) {
78 │   let withSpan: {start: number; end: number} | null = null;
79 │   if (opts.withSpan !== undefined) {
80 ▶     if (opts.withSpan instanceof AbsoluteSourceSpan) {
81 ▶       withSpan = opts.withSpan;
82 │     } else {
83 ▶       withSpan = {start: opts.withSpan.start.offset, end: opts.withSpan.end.offset};
84 │     }
85 │   }
86 │   return withSpan;
87 │ }
```

📄 `angular/packages/compiler-cli/src/ngtsc/typecheck/src/comments.ts` L89–121 （▶ の行: 95, 99, 102–103, 106–108, 112–114, 118, 120）

```ts
 89 │ /**
 90 │  * Given a `ts.Node` with finds the first node whose matching the criteria specified
 91 │  * by the `FindOptions`.
 92 │  *
 93 │  * Returns `null` when no `ts.Node` matches the given conditions.
 94 │  */
 95 ▶ export function findFirstMatchingNode<T extends ts.Node>(
 96 │   tcb: ts.Node,
 97 │   opts: FindOptions<T>,
 98 │ ): T | null {
 99 ▶   const withSpan = getSpanFromOptions(opts);
100 │   const withExpressionIdentifier = opts.withExpressionIdentifier;
101 │   const sf = tcb.getSourceFile();
102 ▶   const visitor = makeRecursiveVisitor<T>((node) => {
103 ▶     if (!opts.filter(node)) {
104 │       return null;
105 │     }
106 ▶     if (withSpan !== null) {
107 ▶       const comment = readSpanComment(node, sf);
108 ▶       if (comment === null || withSpan.start !== comment.start || withSpan.end !== comment.end) {
109 │         return null;
110 │       }
111 │     }
112 ▶     if (
113 ▶       withExpressionIdentifier !== undefined &&
114 ▶       !hasExpressionIdentifier(sf, node, withExpressionIdentifier)
115 │     ) {
116 │       return null;
117 │     }
118 ▶     return node;
119 │   });
120 ▶   return tcb.forEachChild(visitor) ?? null;
121 │ }
```

探す条件は 71〜75 行目の 3 つです。節点の種類（`filter`）、式の印（`withExpressionIdentifier`）、範囲（`withSpan`、テンプレートの `ParseSourceSpan` なら 83 行目で文字の位置に直す）。`findFirstMatchingNode` は、61〜69 行目の再帰の訪問者で深さ優先に歩き、条件に合わない節点では 66 行目で子に進み、最初に合った節点を返します。範囲は 107 行目の `readSpanComment`（節点のすぐ後ろの `/*12,30*/`、18〜44 行目は[型検査の章](../compiler/17-compiler-typecheck.md)で引用）と、開始と終わりの両方が等しいかで比べます。

📄 `angular/packages/compiler-cli/src/ngtsc/typecheck/src/comments.ts` L123–162 （▶ の行: 124–126, 129, 131, 135, 139, 141–142, 145, 148, 152, 155–156, 159）

```ts
123 │ /**
124 ▶  * Given a `ts.Node` with source span comments, finds the first node whose source span comment
125 ▶  * matches the given `sourceSpan`. Additionally, the `filter` function allows matching only
126 ▶  * `ts.Nodes` of a given type, which provides the ability to select only matches of a given type
127 │  * when there may be more than one.
128 │  *
129 ▶  * Returns `null` when no `ts.Node` matches the given conditions.
130 │  */
131 ▶ export function findAllMatchingNodes<T extends ts.Node>(tcb: ts.Node, opts: FindOptions<T>): T[] {
132 │   const withSpan = getSpanFromOptions(opts);
133 │   const withExpressionIdentifier = opts.withExpressionIdentifier;
134 │   const results: T[] = [];
135 ▶   const stack: ts.Node[] = [tcb];
136 │   const sf = tcb.getSourceFile();
137 │ 
138 │   while (stack.length > 0) {
139 ▶     const node = stack.pop()!;
140 │ 
141 ▶     if (!opts.filter(node)) {
142 ▶       stack.push(...node.getChildren());
143 │       continue;
144 │     }
145 ▶     if (withSpan !== null) {
146 │       const comment = readSpanComment(node, sf);
147 │       if (comment === null || withSpan.start !== comment.start || withSpan.end !== comment.end) {
148 ▶         stack.push(...node.getChildren());
149 │         continue;
150 │       }
151 │     }
152 ▶     if (
153 │       withExpressionIdentifier !== undefined &&
154 │       !hasExpressionIdentifier(sf, node, withExpressionIdentifier)
155 ▶     ) {
156 ▶       continue;
157 │     }
158 │ 
159 ▶     results.push(node);
160 │   }
161 │ 
162 │   return results;
```

- **124〜129 行目のコメントと 131 行目の型が食い違う**：コメントは「最初の節点を返す」「無ければ `null`」ですが、関数は合う節点を全部、配列で返します。`findFirstMatchingNode` の説明を写したまま残ったもので、2020-09 に cf2e8b99a82（#38618）で関数が入ったときからこの文です。
- **135〜139 行目**：再帰ではなく自前のスタックで歩き、141〜150 行目、合わなければ `getChildren()` を積みます。後から積んだ子から取り出すので、返る順は TCB の文字の順と同じとは限りません。
- **152〜157 行目**：種類と範囲は合ったが式の印が合わない節点では、子を積まずに次へ進みます。`findFirstMatchingNode` は同じ場合に子へ進む（103〜117 行目で `null` を返すと 66 行目が子を歩く）ので、2 つの関数は「入れ子の中に、印の付いた同じ種類の節点がある」ときに答えが変わります。今の呼び出し（[第 4 回](04-tcx-symbols.md)と[第 2 回](02-tcx-checker-diagnostics.md)の 2084 行目）はどれも印を指定しないので、この差は表に出ていません。

📄 `angular/packages/compiler-cli/src/ngtsc/typecheck/src/comments.ts` L182–211 （▶ の行: 182, 187, 192–193, 196, 198, 203–206, 210）

```ts
182 ▶ export function readDirectiveIdFromComment(
183 │   sourceFile: ts.SourceFile,
184 │   node: ts.Node,
185 │ ): number | null {
186 │   let id: number | null = null;
187 ▶   ts.forEachTrailingCommentRange(sourceFile.text, node.getEnd(), (pos, end, kind) => {
188 │     if (kind !== ts.SyntaxKind.MultiLineCommentTrivia) {
189 │       return;
190 │     }
191 │     const commentText = sourceFile.text.substring(pos + 2, end - 2);
192 ▶     const prefix = `${CommentTriviaType.EXPRESSION_TYPE_IDENTIFIER}:${ExpressionIdentifier.DIRECTIVE}:`;
193 ▶     const hostPrefix = `${CommentTriviaType.EXPRESSION_TYPE_IDENTIFIER}:${ExpressionIdentifier.HOST_DIRECTIVE}:`;
194 │ 
195 │     let matchedPrefix: string | null = null;
196 ▶     if (commentText.startsWith(prefix)) {
197 │       matchedPrefix = prefix;
198 ▶     } else if (commentText.startsWith(hostPrefix)) {
199 │       matchedPrefix = hostPrefix;
200 │     }
201 │ 
202 │     if (matchedPrefix !== null) {
203 ▶       const idStr = commentText.substring(matchedPrefix.length);
204 ▶       const parsed = parseInt(idStr, 10);
205 ▶       if (!isNaN(parsed)) {
206 ▶         id = parsed;
207 │       }
208 │     }
209 │   });
210 ▶   return id;
211 │ }
```

`readDirectiveIdFromComment` は、`/*T:DIR:0*/` か、ホストディレクティブの `/*T:HOSTDIR:0*/` の印の番号を読みます（[第 4 回](04-tcx-symbols.md)の 2 節）。2026-04 の 30c950f1333（「Fix regressions caused by ts.typechecker removal」）で入りました。187 行目のコールバックは値を返さないので、後ろのコメントを最後まで読み、印が複数あれば最後のものの番号になります。

## 6. DEMO：位置を切り替えて、補完の位置と候補を見る

> **🧪 DEMO — getGlobalCompletions と式・文字列の補完の位置（記録）**
>
> これは記録です。npm の `@angular/compiler-cli` 22.2.7 で `enableTemplateTypeChecker` を真にした `NgCompiler` を作り、app.html の節点を取り出して 3 つの関数を呼び、返った位置で `ts.LanguageService.getCompletionsAtPosition` を呼びました。位置は「ファイル:文字の位置 …手前の TCB の文字⟦その位置の字句⟧」です。
>
> ▶ [このデモはサイトで動かせます](https://angular-deep-dive-cyan.vercel.app/chapter/tcx-completion)

記録から分かることです。

- ルートの `{{ }}` では、名前の表は `total`（@let）と `box`（参照）、TypeScript の候補は App のメンバー 4 つです。nodeContext は TCB の `undefined`（空の式）の位置です。
- `<ng-template let-row>` の中では、表に `row`（変数）が加わります。`@for` の中（context は `null`）では、表はルートと同じで `item` も `$index` もありません。参考に `context` として `@for` のブロックを渡すと、`item`・`$index`・`$first` など 7 つが加わります（型の上では渡せない値で、実行時の `getEntitiesInScope` は受け取ります）。
- npm の言語サービスでも、`{{ ro| }}` には `row` が出て、`@for` の中の `{{ it| }}` に `item`、`@if (…; as first)` の中の `{{ fi| }}` に `first` は出ませんでした。
- `user.na` と `user?.ag` は、どちらも TCB の名前の終わりの位置で、TypeScript は `age` と `name` を出します。`mode="wi"` と `[mode]="'co'"` は引用符の中の位置で、`compact` と `wide` です。

📄 `記録のスクリプト（rec-lib.mjs・rec-ch7.mjs・rec-ch7-ls.cjs・ls-lib.cjs。手元の作業フォルダで node rec-ch7.mjs <出力>）`

```
// ===== rec-lib.mjs =====
// 「テンプレート型チェックの読み残し」の記録の共通部分。
// 本物の @angular/compiler-cli（npm の公開物）で NgtscProgram を作り、
// 言語サービスと同じく enableTemplateTypeChecker を真にした NgCompiler を作り直して、
// compiler.getTemplateTypeChecker() の各メソッドを呼ぶ。
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';

const HERE = path.dirname(new URL(import.meta.url).pathname);
const PKG = path.resolve(HERE, '..', '_pkg');
const req = createRequire(path.join(PKG, 'package.json'));
const load = (id) => import(pathToFileURL(req.resolve(id)).href);
export const { default: ts } = await load('typescript');
export const cli = await load('@angular/compiler-cli');
export const ng = await load('@angular/compiler');
export const { NgtscProgram, NgCompiler, freshCompilationTicket, OptimizeFor, SymbolKind, VERSION } = cli;

/** 診断を { code, cat, where, text } にする（NG の番号は -99 を外したもの） */
export function toDiag(d) {
  const raw = String(d.code);
  const code = raw.startsWith('-99') ? 'NG' + raw.slice(3) : 'TS' + raw;
  let where = '';
  if (d.file && d.start !== undefined) {
    const { line, character } = d.file.getLineAndCharacterOfPosition(d.start);
    const text = d.file.text.slice(d.start, d.start + (d.length ?? 0));
    where = `${path.basename(d.file.fileName)}:${line + 1}:${character + 1}「${text}」`;
  }
  const cat = ['Warning', 'Error', 'Suggestion', 'Message'][d.category];
  return { code, cat, where, text: ts.flattenDiagnosticMessageText(d.messageText, '\n') };
}

/** 作業用のフォルダ（node_modules は共用の _pkg を指す）を作る */
export function makeDir() {
  const dir = fs.mkdtempSync(path.join(HERE, 'tmp-'));
  fs.symlinkSync(path.join(PKG, 'node_modules'), path.join(dir, 'node_modules'), 'dir');
  return dir;
}
export function writeFiles(dir, files) {
  for (const [name, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
    fs.writeFileSync(path.join(dir, name), text);
  }
}
export function removeDir(dir) {
  fs.rmSync(dir, { recursive: true, force: true });
}

export function tsOptions(dir, ngOptions = {}) {
  return {
    target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.ES2022,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    experimentalDecorators: true,
    strict: true,
    skipLibCheck: true,
    noEmit: true,
    rootDir: dir,
    strictTemplates: true,
    ...ngOptions,
  };
}

/**
 * 中身が同じなら同じ ts.SourceFile を返す host（言語サービスと同じく、変わらないファイルを
 * 前のプログラムと共有させるため）。cache は複数のビルドで共有する。
 */
export function cachingHost(options, cache) {
  const host = ts.createCompilerHost(options);
  const orig = host.getSourceFile.bind(host);
  host.getSourceFile = (fileName, lang, onError, fresh) => {
    const text = host.readFile(fileName);
    if (text === undefined) return orig(fileName, lang, onError, fresh);
    const hit = cache.get(fileName);
    if (hit && hit.text === text) return hit.sf;
    const sf = orig(fileName, lang, onError, fresh);
    cache.set(fileName, { text, sf });
    return sf;
  };
  return host;
}

/**
 * NgtscProgram を作り、compiler を「enableTemplateTypeChecker = true」の NgCompiler に差し替える。
 * oldNgp を渡すと、NgtscProgram の incremental の道（incrementalFromCompilerTicket）を通る。
 * 2 回目は oldNgp.compiler（差し替えたもの）から enableTemplateTypeChecker を引き継ぐ。
 */
export function makeProgram(dir, roots, options, cache, oldNgp) {
  const host = cachingHost(options, cache);
  const ngp = new NgtscProgram(roots.map((f) => path.join(dir, f)), options, host, oldNgp);
  if (!oldNgp) {
    const old = ngp.compiler;
    const ticket = freshCompilationTicket(
      ngp.getTsProgram(),
      options,
      ngp.incrementalStrategy,
      old.programDriver,
      null,
      /* enableTemplateTypeChecker */ true,
      /* usePoisonedData */ false,
    );
    ngp.compiler = NgCompiler.fromTicket(ticket, ngp.host);
  }
  return ngp;
}

/** 1 回だけのプロジェクトで checker を作る便利関数 */
export function withChecker(files, ngOptions, fn) {
  const dir = makeDir();
  try {
    writeFiles(dir, files);
    const options = tsOptions(dir, ngOptions);
    const roots = Object.keys(files).filter((f) => f.endsWith('.ts'));
    const ngp = makeProgram(dir, roots, options, new Map(), undefined);
    const compiler = ngp.compiler;
    const checker = compiler.getTemplateTypeChecker();
    const sf = (name) => compiler.getCurrentProgram().getSourceFile(path.join(dir, name)) ?? ngp.getTsProgram().getSourceFile(path.join(dir, name));
    const cls = (file, name) => {
      const s = ngp.getTsProgram().getSourceFile(path.join(dir, file));
      return s.statements.find((st) => ts.isClassDeclaration(st) && st.name?.text === name);
    };
    return scrub(fn({ dir, ngp, compiler, checker, sf, cls, options }), dir);
  } finally {
    removeDir(dir);
  }
}

/** 記録に手元のパスを残さない */
export function scrub(value, dir) {
  const s = JSON.stringify(value)
    .split(dir).join('<work>')
    .split(HERE).join('<work>')
    .replace(/\/private\/tmp\/[^"\s]*/g, '<work>')
    .replace(/\/Users\/[^"\s/]+/g, '~');
  return JSON.parse(s);
}

/** テンプレートの R3 AST を歩いて、条件に合う最初の節点を返す */
export function findTmpl(nodes, pred) {
  let found = null;
  const visit = (n) => {
    if (found || n === null || n === undefined) return;
    if (pred(n)) {
      found = n;
      return;
    }
    for (const key of ['children', 'attributes', 'inputs', 'outputs', 'references', 'variables', 'branches', 'cases', 'directives']) {
      const v = n[key];
      if (Array.isArray(v)) v.forEach(visit);
    }
    for (const key of ['empty', 'placeholder', 'loading', 'error', 'item', 'expression', 'value']) {
      if (n[key] && typeof n[key] === 'object' && !Array.isArray(n[key])) visit(n[key]);
    }
  };
  nodes.forEach(visit);
  return found;
}

/** TcbLocation を「ファイル名:位置 の前後の TCB の文字列」にする */
export function showLoc(compiler, loc, width = 28) {
  if (!loc) return null;
  const sf = compiler.getCurrentProgram().getSourceFile(loc.tcbPath);
  const text = sf ? sf.text : '';
  const p = loc.positionInFile;
  const end = loc.endInFile ?? p;
  const before = text.slice(Math.max(0, p - width), p).replace(/\s+/g, ' ');
  const at = (loc.endInFile !== undefined ? text.slice(p, end) : (text.slice(p).match(/^[\w$]+/)?.[0] ?? text.slice(p, p + 1))).replace(/\s+/g, ' ');
  return `${path.basename(loc.tcbPath)}:${p}${loc.endInFile !== undefined ? '-' + loc.endInFile : ''} …${before}⟦${at.slice(0, 40)}⟧`;
}

/** 名前付きで JSON を .data.ts に書く */
export function writeDataTs(file, header, exportsObj) {
  let text = `// 自動生成 — 手で編集しないこと。\n// ${header}\n\n`;
  for (const [name, value] of Object.entries(exportsObj)) {
    text += `export const ${name} = ${JSON.stringify(value, null, 2)} as const;\n\n`;
  }
  fs.writeFileSync(file, text);
}

/**
 * 型チェック用のプログラム（shim を含む）を土台にした ts.LanguageService を作る。
 * getSuggestionDiagnosticsForFile / ForComponent や getPotentialTemplateDirectives が tsLs を要る。
 */
export function makeTsLs(compiler, options) {
  const files = () => compiler.getCurrentProgram().getSourceFiles().filter((s) => !s.isDeclarationFile || !s.fileName.includes('node_modules')).map((s) => s.fileName);
  const host = {
    getCompilationSettings: () => options,
    getScriptFileNames: files,
    getScriptVersion: (f) => String(compiler.getCurrentProgram().getSourceFile(f)?.text.length ?? 0) + ':' + (compiler.getCurrentProgram().getSourceFile(f)?.text ?? '').slice(-40),
    getScriptSnapshot: (f) => {
      const sf = compiler.getCurrentProgram().getSourceFile(f);
      if (sf) return ts.ScriptSnapshot.fromString(sf.text);
      const text = ts.sys.readFile(f);
      return text === undefined ? undefined : ts.ScriptSnapshot.fromString(text);
    },
    getCurrentDirectory: () => options.rootDir,
    getDefaultLibFileName: (o) => ts.getDefaultLibFilePath(o),
    fileExists: (f) => compiler.getCurrentProgram().getSourceFile(f) !== undefined || ts.sys.fileExists(f),
    readFile: (f) => compiler.getCurrentProgram().getSourceFile(f)?.text ?? ts.sys.readFile(f),
    readDirectory: ts.sys.readDirectory,
    directoryExists: ts.sys.directoryExists,
    getDirectories: ts.sys.getDirectories,
  };
  // 言語サービスと同じく、ts.LanguageService のプログラムが checker のプログラムと同じ ts.SourceFile を
  // 使うようにする（ノードが同じでないと、補完の記号からメタデータを引けない）
  const base = ts.createDocumentRegistry();
  const pick = (fileName, args) => compiler.getCurrentProgram().getSourceFile(fileName) ?? base.acquireDocument(fileName, ...args);
  const registry = {
    ...base,
    acquireDocument: (fileName, ...args) => pick(fileName, args),
    acquireDocumentWithKey: (fileName, _path, ...args) => compiler.getCurrentProgram().getSourceFile(fileName) ?? base.acquireDocumentWithKey(fileName, _path, ...args),
    updateDocument: (fileName, ...args) => compiler.getCurrentProgram().getSourceFile(fileName) ?? base.updateDocument(fileName, ...args),
    updateDocumentWithKey: (fileName, _path, ...args) => compiler.getCurrentProgram().getSourceFile(fileName) ?? base.updateDocumentWithKey(fileName, _path, ...args),
    releaseDocument: () => {},
    releaseDocumentWithKey: () => {},
  };
  return ts.createLanguageService(host, registry);
}

/** 診断を詳しく（関連情報・TemplateDiagnostic の欄の有無も）写す */
export function toDiagFull(d) {
  const base = toDiag(d);
  return {
    ...base,
    file: d.file ? path.basename(d.file.fileName.replace(/ \((\w+) template\)$/, '')) + (/ \(\w+ template\)$/.test(d.file.fileName) ? d.file.fileName.match(/ \(\w+ template\)$/)[0] : '') : null,
    typeCheckId: d.typeCheckId ?? null,
    hasSourceFile: Object.hasOwn(d, 'sourceFile'),
    hasComponentFile: Object.hasOwn(d, 'componentFile'),
    reportsDeprecated: d.reportsDeprecated !== undefined,
    related: (d.relatedInformation ?? []).map((r) => {
      let where = '';
      if (r.file && r.start !== undefined) {
        const { line, character } = r.file.getLineAndCharacterOfPosition(r.start);
        where = `${path.basename(r.file.fileName)}:${line + 1}:${character + 1}`;
      }
      return { where, text: ts.flattenDiagnosticMessageText(r.messageText, '\n') };
    }),
  };
}

// ===== rec-ch7.mjs =====
// 第 7 回（tcx-completion）の記録。`node rec-ch7.mjs <出力の .data.ts>`
// テンプレートの位置ごとに getGlobalCompletions・getExpressionCompletionLocation・getLiteralCompletionLocation を呼び、
// 返った TcbLocation の前後の TCB と、そこで ts.LanguageService に補完を尋ねた結果を写す。
import { execFileSync } from 'node:child_process';
import { withChecker, makeTsLs, showLoc, ng, ts, VERSION, writeDataTs } from './rec-lib.mjs';

const FILES = {
  'app.ts': `import {Component, input} from '@angular/core';

@Component({selector: 'app-child', template: ''})
export class Child {
  mode = input<'compact' | 'wide'>('compact');
}

@Component({
  selector: 'app-root',
  imports: [Child],
  templateUrl: './app.html',
})
export class App {
  title = 't';
  user: {name: string; age: number} | null = null;
  items = [{id: 1}];
  save() {}
}
`,
  'app.html': `@let total = items.length;
<input #box />
<p>{{  }}</p>
@for (item of items; track item.id) {
  <span>{{  }}</span>
}
<ng-template let-row><b>{{  }}</b></ng-template>
<i>{{ user.na }} {{ user?.ag }}</i>
<app-child mode="wi" [mode]="'co'" />
`,
};

const MEMBER_KINDS = new Set(['property', 'method', 'getter', 'setter']);

function completionsAt(tsLs, loc, filter) {
  if (!loc) return null;
  const r = tsLs.getCompletionsAtPosition(loc.tcbPath, loc.positionInFile, {});
  if (!r) return [];
  return r.entries.filter(filter).map((e) => `${e.name}（${e.kind}）`).slice(0, 12);
}

const RECORDED = withChecker(FILES, {}, ({ checker, cls, compiler, options }) => {
  const app = cls('app.ts', 'App');
  const tsLs = makeTsLs(compiler, options);
  const tpl = checker.getTemplate(app);
  const all = [];
  const walk = (nodes) => {
    for (const n of nodes) {
      all.push(n);
      for (const k of ['children', 'branches']) if (Array.isArray(n[k])) walk(n[k]);
    }
  };
  walk(tpl);
  const el = (name) => all.find((n) => n instanceof ng.TmplAstElement && n.name === name);
  const empty = (e) => e.children[0].value.ast.expressions[0];
  const ngTpl = all.find((n) => n instanceof ng.TmplAstTemplate);
  const forBlock = all.find((n) => n instanceof ng.TmplAstForLoopBlock);
  const iEl = el('i');
  const child = el('app-child');
  const out = {};
  const global = (key, label, context, node) => {
    const g = checker.getGlobalCompletions(context, app, node);
    out[key] = {
      label,
      api: 'getGlobalCompletions',
      context: context === null ? 'null（ルート）' : context instanceof ng.TmplAstTemplate ? `TmplAstTemplate <${context.tagName ?? 'ng-template'}>` : `${context.constructor.name}（型の上では渡せない）`,
      nodeClass: node.constructor.name,
      componentContext: g && showLoc(compiler, g.componentContext),
      templateContext: g ? [...g.templateContext].map(([name, c]) => `${name}（${['Reference', 'Variable', 'LetDeclaration'][c.kind]}）`) : null,
      nodeContext: g && showLoc(compiler, g.nodeContext),
      tsAtComponentContext: g && completionsAt(tsLs, g.componentContext, (e) => MEMBER_KINDS.has(e.kind)),
    };
  };
  global('root', '<p>{{ }}</p>（ルート）', null, empty(el('p')));
  global('inFor', '@for の中の {{ }}（言語サービスと同じく context は null）', null, empty(forBlock.children.find((c) => c instanceof ng.TmplAstElement)));
  global('inForAsBlock', '参考：同じ {{ }} に、context として @for のブロックを渡す', forBlock, empty(forBlock.children.find((c) => c instanceof ng.TmplAstElement)));
  global('inTemplate', '<ng-template let-row> の中の {{ }}', ngTpl, empty(ngTpl.children.find((c) => c instanceof ng.TmplAstElement)));
  const interp = iEl.children[0].value.ast;
  const exprLoc = (key, label, node) => {
    const loc = checker.getExpressionCompletionLocation(node, app);
    out[key] = {
      label,
      api: 'getExpressionCompletionLocation',
      nodeClass: node.constructor.name,
      location: showLoc(compiler, loc),
      tsAtLocation: completionsAt(tsLs, loc, () => true),
    };
  };
  exprLoc('prop', '{{ user.na }} の na', interp.expressions[0]);
  exprLoc('safe', '{{ user?.ag }} の ag', interp.expressions[1]);
  const litLoc = (key, label, node) => {
    const loc = checker.getLiteralCompletionLocation(node, app);
    out[key] = {
      label,
      api: 'getLiteralCompletionLocation',
      nodeClass: node.constructor.name,
      location: showLoc(compiler, loc),
      tsAtLocation: completionsAt(tsLs, loc, () => true),
    };
  };
  litLoc('textAttr', 'mode="wi"（属性の文字列）', child.attributes[0]);
  litLoc('literal', "[mode]=\"'co'\"（式の文字列）", child.inputs[0].value.ast);
  const tcb = checker.getTypeCheckBlock(app);
  return {
    positions: out,
    globalTsContext: showLoc(compiler, checker.getGlobalTsContext(app)),
    tcb: tcb ? tcb.getText() : null,
  };
});

// 本物の言語サービス（npm の @angular/language-service）での補完（rec-ch7-ls.cjs を別のプロセスで走らせる）
const REAL_LS = JSON.parse(execFileSync('node', ['rec-ch7-ls.cjs'], { encoding: 'utf8' }));

writeDataTs(process.argv[2], `@angular/compiler-cli ${VERSION.full} の補完の API を Node で動かした記録（rec-ch7.mjs）`, {
  RECORDED: { version: VERSION.full, files: FILES, ...RECORDED, realLs: REAL_LS },
});
console.log('wrote', process.argv[2]);

// ===== rec-ch7-ls.cjs =====
// 第 7 回の補足：npm の @angular/language-service（22.2.7）を tsserver の ProjectService に載せ、
// インラインのテンプレートの 3 か所で補完を尋ねる（JSON を標準出力に書く）。
const { makeProject } = require('./ls-lib.cjs');
const APP = `import {Component} from '@angular/core';

@Component({selector: 'app-root', template: \`
@let total = items.length;
<ng-template let-row>{{ ro }}</ng-template>
@for (item of items; track item.id) { <span>{{ it }}</span> }
@if (items[0]; as first) { <b>{{ fi }}</b> }
\`})
export class App {
  items = [{id: 1}];
  title = 't';
}
`;
const p = makeProject({ 'app.ts': APP });
try {
  const out = { source: APP, probes: [] };
  for (const probe of ['{{ ro', '{{ it', '{{ fi']) {
    const pos = APP.indexOf(probe) + probe.length;
    const r = p.ngLs.getCompletionsAtPosition(p.appPath, pos, {});
    out.probes.push({ probe: probe + '|', entries: r ? r.entries.map((e) => `${e.name}（${e.kind}）`) : null });
  }
  process.stdout.write(JSON.stringify(out));
} finally {
  p.cleanup();
}

// ===== ls-lib.cjs =====
// 本物の @angular/language-service（npm の 22.2.7）を tsserver の ProjectService に載せて呼ぶ小道具
const path = require('path');
const fs = require('fs');
const PKG = path.resolve(__dirname, '../_pkg');
const ts = require(path.join(PKG, 'node_modules/typescript'));
const mk = require('./extra/node_modules/@angular/language-service/bundles/language-service.js');
const ngPlugin = mk({ typescript: ts });

function makeProject(files) {
  const dir = fs.mkdtempSync(path.join(__dirname, 'lsw-'));
  fs.symlinkSync(path.join(PKG, 'node_modules'), path.join(dir, 'node_modules'), 'dir');
  for (const [n, t] of Object.entries(files)) fs.writeFileSync(path.join(dir, n), t);
  fs.writeFileSync(path.join(dir, 'tsconfig.json'), JSON.stringify({
    compilerOptions: { target: 'es2022', module: 'es2022', moduleResolution: 'bundler', strict: true, experimentalDecorators: true, skipLibCheck: true, noEmit: true },
    files: Object.keys(files).filter((f) => f.endsWith('.ts')),
    angularCompilerOptions: { strictTemplates: true },
  }));
  const noop = () => {};
  const logger = { close: noop, hasLevel: () => false, loggingEnabled: () => false, perftrc: noop, info: noop, startGroup: noop, endGroup: noop, msg: noop, getLogFileName: () => undefined };
  const host = { ...ts.sys, setTimeout, clearTimeout, setImmediate, clearImmediate, watchFile: () => ({ close: noop }), watchDirectory: () => ({ close: noop }) };
  const ps = new ts.server.ProjectService({ host, logger, cancellationToken: ts.server.nullCancellationToken, useSingleInferredProject: false, useInferredProjectPerProjectRoot: false, typingsInstaller: ts.server.nullTypingsInstaller, session: undefined });
  const appPath = path.join(dir, 'app.ts');
  ps.openClientFile(appPath);
  const project = ps.getDefaultProjectForFile(ts.server.toNormalizedPath(appPath), true);
  const ngLs = ngPlugin.create({ project, languageService: project.getLanguageService(), languageServiceHost: project, serverHost: host, config: {} });
  return { dir, ps, project, ngLs, appPath, cleanup: () => fs.rmSync(dir, { recursive: true, force: true }) };
}
module.exports = { ts, makeProject };

```

## テストと直し方

| spec | describe / it | bazel のターゲット |
| --- | --- | --- |
| typecheck/test/type\_checker\_\_completion\_spec.ts | describe `TemplateTypeChecker.getGlobalCompletions()`（19 行目）。it `should return additional completions for references and variables when available`（34）、`should support shadowing between outer and inner templates`（52）、`should return completions for let declarations`（74） | `//packages/compiler-cli/src/ngtsc/typecheck/test:test` |
| typecheck/test/span\_comments\_spec.ts | describe `type check blocks diagnostics`（12）の `parse spans`（15）。TCB の範囲のコメントの付き方 | 同上 |
| language-service/test/completions\_spec.ts | 言語サービスの側から、補完の候補を確かめる | `//packages/language-service/test:test` |

### 手元で走らせた結果

📄 `ターミナル（../angular で）`

```
cd ../angular
pnpm bazel test //packages/compiler-cli/src/ngtsc/typecheck/test:test --nocache_test_results --test_output=all \
  '--test_arg=--filter=getGlobalCompletions|type check blocks diagnostics'
```

📄 `出力（2026-12-03 に実行。抜粋）`

```
//packages/compiler-cli/src/ngtsc/typecheck/test:test
48 specs, 0 failures
//packages/compiler-cli/src/ngtsc/typecheck/test:test                    PASSED in 1.6s
```

2 つの describe を `|` でつないで 48 件でした。type\_checker\_\_completion\_spec.ts の 4 つの it は、どれも `<ng-template>` の階層か、ルートの `@let` を扱い、`@for` や `@if` の中の名前の表を確かめる it はありません（`grep -n "@for\|@if" type_checker__completion_spec.ts` で 0 件）。

### 直すとしたら

- 3 節の食い違いは、2 か所の組で直すことになります。compiler-cli の側は api/checker.ts の `getGlobalCompletions` と completion.ts の `getGlobalCompletions`・`getTemplateContextCompletions` の `context` の型を、ブロックも受け取れる `ScopedNode`（`getEntitiesInScope` の引数の型）に広げること、言語サービスの側は template\_target.ts の 287〜293 行目で、ブロック（`@for`・`@if` の分岐など）も `context` として選ぶことです。固める spec は、type\_checker\_\_completion\_spec.ts に「`@for` のブロックを context にすると `item` と `$index` が表に入る」it、language-service の completions\_spec.ts に「`@for` の中の `{{ | }}` の候補に `item` が入る」it です。
- comments.ts 124〜129 行目のコメントは、関数の実際（全部を配列で返す）に合わせて書き直せます。

## 聞かれそうな質問

**Q. テンプレートの `{{ | }}` で、コンポーネントのメンバーの候補はどうやって出るのですか？**

TCB の最初の文 `this. /*T:COMPCOMP*/` の `.` の直後（`componentContext`）で、TypeScript の言語サービスに補完を尋ねます。checker はその位置を返すだけで、候補を作るのは TypeScript です（api/completion.ts:73〜76）。

**Q. テンプレートの変数や参照の候補は、TypeScript が出すのですか？**

出しません。TCB では `_t1` のような名前なので、`getTemplateContextCompletions`（262〜297 行目）が `BoundTarget` の「そこで見える名前」を候補の表にし、言語サービスがその名前で並べます。

**Q. `@for` の `item` が補完に出ないのはなぜですか？**

言語サービスが渡す `context` が「外側の最初の `<ng-template>`」で、`@for` の本体ではルート（`null`）になるからです。`getGlobalCompletions` の型（110・263 行目）もテンプレートしか受け取りません。`getEntitiesInScope` にブロックを渡せば `item` は表に入ります（DEMO の参考の行）。

**Q. 文字列の補完で、候補はどこから来ますか？**

TCB の中のその文字列の、引用符の中の位置（244〜248 行目）で TypeScript に尋ねたときの、代入先の型の文字列のリテラルの合併です。DEMO では入力の型 `'compact' | 'wide'` から 2 つが出ます。

**Q. findAllMatchingNodes の結果の順番は、TCB の文字の順ですか？**

そうとは限りません。135〜159 行目は自前のスタックで、後から積んだ子から取り出すからです。呼ぶ側が順番に頼るなら並べ直す必要があります。

## 読み終えて

- TemplateTypeChecker は補完の候補を作らず、TCB の中で TypeScript に尋ねる位置（`this.` の直後・名前の終わり・引用符の中）と、テンプレートの名前の表を返す
- 名前の表は `<ng-template>` の階層ごとに作られ、`context` の型も言語サービスの選び方もテンプレートだけを見るので、`@for`・`@if` のブロックの名前は入らない
- `a?.b` の位置は、新しい optional chaining の形と古い三項演算子の形の両方を探す
- TCB の節点探しは、範囲のコメント・式の印・節点の種類の 3 つの条件で、`findFirst` と `findAll` は印が合わないときの進み方が違い、`findAll` の説明は実際と食い違っている

---

← 前: [TCB をどこに書くか：TypeCheckContext・shim・Environment](06-tcx-context.md)  
次: [TCB の小道具：型コンストラクタ・型引数の書き出し・DOM スキーマ](08-tcx-tcb-utils.md) →
