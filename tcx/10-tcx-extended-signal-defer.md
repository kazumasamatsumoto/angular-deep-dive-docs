[目次](../README.md) › [テンプレート型チェックの読み残し：TemplateTypeChecker・記号・帯域外の診断・拡張診断を行で埋める](README.md) › 第 10 回 / 全 12 回

# 拡張診断（1）：仕組みと、signal・関数の呼び忘れ・@defer の trigger

> typecheck/extended の api・src・index.ts と、interpolated\_signal\_not\_invoked・uninvoked\_function\_in\_event\_binding・uninvoked\_function\_in\_text\_interpolation・uninvoked\_track\_function・defer\_trigger\_misconfiguration：TemplateCheckWithVisitor の仕組み、診断の名前と重さの設定、それぞれのチェックが何を見て何を言うか。

angular/angular · 読了 約 13 分 · 発展 · [サイトで読む（デモが動きます）](https://angular-deep-dive-cyan.vercel.app/chapter/tcx-extended-signal-defer)

---

この章で分かること：拡張診断（extended diagnostics。エラーではないが直した方がよい書き方を、既定では warning で知らせる検査）のうち、**呼び忘れ**を見る 4 つ（signal・テキストの関数・イベントの関数・track の関数）と **@defer の trigger の組み合わせ**を見る 1 つが、テンプレートのどのノードを見て、何を条件に、どんな文と位置で知らせるかを行で読みます。本物で「出る例」「出ない例」と設定の切り替えを記録し、誤検出・重複・見逃しも並べます。

読む対象は typecheck/extended の api/（api.ts・format-extended-error.ts・extended\_template\_checker.ts）と、checks/ の interpolated\_signal\_not\_invoked・ uninvoked\_function\_in\_text\_interpolation・uninvoked\_function\_in\_event\_binding・uninvoked\_track\_function・defer\_trigger\_misconfiguration です。16 の検査を並べる配列、`ExtendedTemplateCheckerImpl` のコンストラクタと走らせ方、`TemplateCheckWithVisitor` の歩き方は [テンプレート型チェック第 18 回](../typecheck/18-typecheck-extended.md)で読みました。

1. [1. TemplateTypeCheckerImpl の状態](01-tcx-checker-state.md)
2. [2. 診断を集めて返す](02-tcx-checker-diagnostics.md)
3. [3. スコープと import の候補](03-tcx-checker-scope.md)
4. [4. テンプレートの中を記号に直す](04-tcx-symbols.md)
5. [5. 帯域外（OOB）の診断](05-tcx-oob.md)
6. [6. TCB をどこに書くか](06-tcx-context.md)
7. [7. 補完の候補を出す](07-tcx-completion.md)
8. [8. TCB の小道具](08-tcx-tcb-utils.md)
9. [9. 型チェックの設定と API](09-tcx-api.md)
10. **10. 拡張診断（1）**（この章）
11. [11. 拡張診断（2）](11-tcx-extended-rest.md)
12. [12. spec と issue](12-tcx-tests-issues.md)

## 1. 検査の約束：TemplateCheck と TemplateContext

📄 `angular/packages/compiler-cli/src/ngtsc/typecheck/extended/api/api.ts` L23–37 （▶ の行: 27, 29, 32–36）

```ts
23 │ /**
24 │  * A Template Check receives information about the template it's checking and returns
25 │  * information about the diagnostics to be generated.
26 │  */
27 ▶ export interface TemplateCheck<Code extends ErrorCode> {
28 │   /** Unique template check code, used for configuration and searching the error. */
29 ▶   code: Code;
30 │ 
31 │   /** Runs check and returns information about the diagnostics to be generated. */
32 ▶   run(
33 ▶     ctx: TemplateContext<Code>,
34 ▶     component: ts.ClassDeclaration,
35 ▶     template: TmplAstNode[],
36 ▶   ): NgTemplateDiagnostic<Code>[];
37 │ }
```

📄 `angular/packages/compiler-cli/src/ngtsc/typecheck/extended/api/api.ts` L39–70 （▶ の行: 44, 50, 57–58, 60–62）

```ts
39 │ /**
40 │  * The TemplateContext provided to a Template Check to get diagnostic information.
41 │  */
42 │ export interface TemplateContext<Code extends ErrorCode> {
43 │   /** Interface that provides information about template nodes. */
44 ▶   templateTypeChecker: TemplateTypeChecker;
45 │ 
46 │   /**
47 │    * TypeScript interface that provides type information about symbols that appear
48 │    * in the template (it is not to query types outside the Angular component).
49 │    */
50 ▶   typeChecker: ts.TypeChecker;
51 │ 
52 │   /**
53 │    * Creates a template diagnostic with the given information for the template being processed and
54 │    * using the diagnostic category configured for the extended template diagnostic.
55 │    *
56 │    * @param relatedInformation Optional list of secondary related messages:
57 ▶    *   - Omit `sourceFile` when `start` and `end` offsets are locations within the template itself.
58 ▶    *   - Specify `sourceFile` only when referencing a separate file (e.g. directive class declaration).
59 │    */
60 ▶   makeTemplateDiagnostic(
61 ▶     sourceSpan: ParseSourceSpan | AbsoluteSourceSpan,
62 ▶     message: string,
63 │     relatedInformation?: {
64 │       text: string;
65 │       start: number;
66 │       end: number;
67 │       sourceFile?: ts.SourceFile;
68 │     }[],
69 │   ): NgTemplateDiagnostic<Code>;
70 │ }
```

1. **32〜36 行目：コンポーネントごとに呼ばれる**

   検査はコンポーネント 1 つとそのテンプレートのノードを受け取り、診断の配列を返します。ほとんどの検査は `TemplateCheckWithVisitor` を継いで、`visitNode` だけを書きます。
2. **44・50 行目：検査が使える道具は 2 つ**

   `TemplateTypeChecker`（このシリーズの第 1〜4 回）と TypeScript の型の係です。この章の 5 つのうち 4 つは `getSymbolOfNode`（[第 4 回](04-tcx-symbols.md)）で テンプレートの式を記号にし、`getTypeOfSymbol` の型に呼び出しの形（call signature）があるかを見ます。
3. **60〜69 行目：診断は ctx に作らせる**

   重さ（warning・error）は検査が決めず、設定から決めた値を ctx が付けます（extended\_template\_checker.ts:91〜98 で `templateTypeChecker.makeTemplateDiagnostic` に重さを渡す。第 18 回で引用）。57〜58 行目の関連情報の決まりは[第 5 回](05-tcx-oob.md)の 4 節と同じです。

📄 `angular/packages/compiler-cli/src/ngtsc/typecheck/extended/api/extended_template_checker.ts` L13–21 （▶ の行: 16, 20）

```ts
13 │ /**
14 │  * Interface to generate extended template diagnostics from the component templates.
15 │  */
16 ▶ export interface ExtendedTemplateChecker {
17 │   /**
18 │    * Run `TemplateCheck`s for a component and return the generated `ts.Diagnostic`s.
19 │    */
20 ▶   getDiagnosticsForComponent(component: ts.ClassDeclaration): TemplateDiagnostic[];
21 │ }
```

外から見た約束は 20 行目の 1 つだけです。呼ぶのは core/src/compiler.ts で、ビルドではコンポーネントの handler の `extendedTemplateCheck` を通して（1289〜1292 行目）、言語サービスの `getDiagnosticsForComponent` では直接（664〜665 行目）呼びます。どちらも `strictTemplates` が真のときだけです。

## 2. 文の形：formatExtendedError

📄 `angular/packages/compiler-cli/src/ngtsc/typecheck/extended/api/format-extended-error.ts` L13–34 （▶ の行: 16–18, 21–22, 28–31, 33）

```ts
13 │ /**
14 │  * Base URL for the extended error details page.
15 │  *
16 ▶  * Keep the files below in full sync:
17 ▶  *  - packages/compiler-cli/src/ngtsc/diagnostics/src/error_details_base_url.ts
18 ▶  *  - packages/core/src/error_details_base_url.ts
19 │  */
20 │ export const EXTENDED_ERROR_DETAILS_PAGE_BASE_URL: string = (() => {
21 ▶   const versionSubDomain = VERSION.major !== '0' ? `v${VERSION.major}.` : '';
22 ▶   return `https://${versionSubDomain}angular.dev/extended-diagnostics`;
23 │ })();
24 │ 
25 │ export function formatExtendedError(code: ErrorCode, message: null | false | string): string {
26 │   // Note: Runtime error codes are prefixed with 0 (e.g., NG0100-999) while compiler errors
27 │   // use plain numbers (e.g., NG1001), keeping them distinct despite numerical overlap.
28 ▶   const fullCode = `NG${Math.abs(code)}`;
29 ▶   const errorMessage = `${fullCode}${message ? ': ' + message : ''}`;
30 ▶   const addPeriodSeparator = !errorMessage.match(/[.,;!?\n]$/);
31 ▶   const separator = addPeriodSeparator ? '.' : '';
32 │ 
33 ▶   return `${errorMessage}${separator} Find more at ${EXTENDED_ERROR_DETAILS_PAGE_BASE_URL}/${fullCode}`;
34 │ }
```

1. **28〜31 行目：番号を頭に、句点を補う**

   文の頭に `NG8109: ` を付け、30 行目で文末が句読点や改行でなければ `.` を足し、33 行目でリンクを付けます。
2. **21〜22 行目：リンクの版**

   major が 0 でなければ `v22.` を付けます。16〜18 行目のコメントは「error\_details\_base\_url.ts と完全に同期せよ」ですが、そちら（diagnostics/src/error\_details\_base\_url.ts:12〜14）は -next・-rc なら `next` を選ぶ別の決め方です。22.2.7 の記録では、拡張診断は `https://v22.angular.dev/extended-diagnostics/NG8109`、ふつうのエラーは `https://next.angular.dev/errors/…` （公開物の置き換えの不具合。[第 5 回](05-tcx-oob.md)の 4 節）と、同じ版の中で 2 つの版を指していました。

## 3. signal の呼び忘れ：interpolatedSignalNotInvoked（NG8109）

`visitNode` の前半（50〜74 行目、第 18 回で引用）は `{{ count }}` の補間と要素の `[prop]` を見ます。後半の 3 つです。

📄 `angular/packages/compiler-cli/src/ngtsc/typecheck/extended/checks/interpolated_signal_not_invoked/index.ts` L75–112 （▶ の行: 75–76, 89–91, 95, 97, 101, 103, 106）

```ts
 75 ▶     } else if (node instanceof TmplAstTemplate && node.tagName === 'ng-template') {
 76 ▶       const directivesOfElement = ctx.templateTypeChecker.getDirectivesOfNode(component, node);
 77 │       const inputDiagnostics = node.inputs.flatMap((input) => {
 78 │         return checkBoundAttribute(ctx, component, directivesOfElement, input);
 79 │       });
 80 │       const templateAttrDiagnostics = node.templateAttrs.flatMap((attr) => {
 81 │         if (!(attr instanceof TmplAstBoundAttribute)) {
 82 │           return [];
 83 │         }
 84 │         return checkBoundAttribute(ctx, component, directivesOfElement, attr);
 85 │       });
 86 │       return inputDiagnostics.concat(templateAttrDiagnostics);
 87 │     }
 88 │     // if blocks like `@if(mySignal) { ... }`
 89 ▶     else if (node instanceof TmplAstIfBlock) {
 90 ▶       return node.branches
 91 ▶         .map((branch) => branch.expression)
 92 │         .filter((expr): expr is ASTWithSource => expr instanceof ASTWithSource)
 93 │         .map((expr) => {
 94 │           const ast = expr.ast;
 95 ▶           return ast instanceof PrefixNot ? ast.expression : ast;
 96 │         })
 97 ▶         .filter((ast): ast is PropertyRead => ast instanceof PropertyRead)
 98 │         .flatMap((item) => buildDiagnosticForSignal(ctx, item, component));
 99 │     }
100 │     // switch blocks like `@switch(mySignal) { ... }`
101 ▶     else if (node instanceof TmplAstSwitchBlock && node.expression instanceof ASTWithSource) {
102 │       const expression =
103 ▶         node.expression.ast instanceof PrefixNot
104 │           ? node.expression.ast.expression
105 │           : node.expression.ast;
106 ▶       if (expression instanceof PropertyRead) {
107 │         return buildDiagnosticForSignal(ctx, expression, component);
108 │       }
109 │     }
110 │ 
111 │     return [];
112 │   }
```

1. **75 行目：ng-template の入力**

   `tagName === 'ng-template'` の比べ方は、名前空間の付いた `<svg:ng-template>` を外します。新しい本家の a9d6b2fff90（2026-10-01）が `isNgTemplate` に直し、記録に使った 22.2.7 にもその直しが入っています。
2. **89〜98 行目：@if の条件**

   枝ごとの条件の式が、そのまま `count` か `!count` のときだけ見ます（95 行目）。`@if (flag && count)` は見ませんが、記録ではこの形を TypeScript が TS2774（関数はいつも真）で先に言いました。
3. **101〜108 行目：@switch の式**

   `@switch` の式だけで、`@case` の式は見ません（記録では TS2678 が出ました）。

📄 `angular/packages/compiler-cli/src/ngtsc/typecheck/extended/checks/interpolated_signal_not_invoked/index.ts` L115–154 （▶ の行: 122–124, 126, 130, 133, 137, 139, 141, 143, 145, 147–148, 150）

```ts
115 │ function checkBoundAttribute(
116 │   ctx: TemplateContext<ErrorCode.INTERPOLATED_SIGNAL_NOT_INVOKED>,
117 │   component: ts.ClassDeclaration,
118 │   directivesOfElement: Array<TypeCheckableDirectiveMeta> | null,
119 │   node: TmplAstBoundAttribute,
120 │ ): Array<NgTemplateDiagnostic<ErrorCode.INTERPOLATED_SIGNAL_NOT_INVOKED>> {
121 │   // we skip the check if the node is an input binding
122 ▶   if (
123 ▶     directivesOfElement !== null &&
124 ▶     directivesOfElement.some((dir) => dir.inputs.getByBindingPropertyName(node.name) !== null)
125 │   ) {
126 ▶     return [];
127 │   }
128 │ 
129 │   // otherwise, we check if the node is
130 ▶   if (node.value instanceof ASTWithSource === false) {
131 │     return [];
132 │   }
133 ▶   const propertyReads = getPropertyReads(node.value.ast);
134 │ 
135 │   if (
136 │     // a bound property like `[prop]="mySignal"`
137 ▶     (node.type === BindingType.Property ||
138 │       // or a class binding like `[class.myClass]="mySignal"`
139 ▶       node.type === BindingType.Class ||
140 │       // or a style binding like `[style.width]="mySignal"`
141 ▶       node.type === BindingType.Style ||
142 │       // or an attribute binding like `[attr.role]="mySignal"`
143 ▶       node.type === BindingType.Attribute ||
144 │       // or an animation binding like `[animate.enter]="mySignal"`
145 ▶       node.type === BindingType.Animation ||
146 │       // or an animation binding like `[@myAnimation]="mySignal"`
147 ▶       node.type === BindingType.LegacyAnimation) &&
148 ▶     propertyReads.length > 0
149 │   ) {
150 ▶     return propertyReads.flatMap((nodeAst) => buildDiagnosticForSignal(ctx, nodeAst, component));
151 │   }
152 │ 
153 │   return [];
154 │ }
```

122〜127 行目、束縛の名前がその要素のディレクティブの入力なら見ません（signal をそのまま入力に渡すのは正しい使い方があるため）。137〜147 行目、DOM への束縛（プロパティ・class・style・attr・animate・`@` のアニメーション）だけを対象にします。

📄 `angular/packages/compiler-cli/src/ngtsc/typecheck/extended/checks/interpolated_signal_not_invoked/index.ts` L156–187 （▶ の行: 158, 163, 168, 170–172, 177, 182）

```ts
156 │ function getPropertyReads(ast: AST): PropertyRead[] {
157 │   // Handle unary negation, such as `!mySignal`.
158 ▶   if (ast instanceof PrefixNot) {
159 │     return ast.expression instanceof PropertyRead ? [ast.expression] : [];
160 │   }
161 │ 
162 │   // Handle direct reads, such as `mySignal`.
163 ▶   if (ast instanceof PropertyRead) {
164 │     return [ast];
165 │   }
166 │ 
167 │   // Handle ternary expressions, such as `flag ? mySignal : otherSignal`.
168 ▶   if (ast instanceof Conditional) {
169 │     return [
170 ▶       ...getPropertyReads(ast.condition),
171 ▶       ...getPropertyReads(ast.trueExp),
172 ▶       ...getPropertyReads(ast.falseExp),
173 │     ];
174 │   }
175 │ 
176 │   // Handle parenthesized expressions, such as `(mySignal)`.
177 ▶   if (ast instanceof ParenthesizedExpression) {
178 │     return getPropertyReads(ast.expression);
179 │   }
180 │ 
181 │   // Handle non-null assertions, such as `mySignal!`.
182 ▶   if (ast instanceof NonNullAssert) {
183 │     return getPropertyReads(ast.expression);
184 │   }
185 │ 
186 │   return [];
187 │ }
```

`!x`・`x`・三項・括弧・`x!` の 5 つの形だけを下に降ります。デモの `[title]="flag ? count : user"` では、三項の 3 つの部分が全部調べられ、`count` と `user` の 2 つの警告が出ます。

📄 `angular/packages/compiler-cli/src/ngtsc/typecheck/extended/checks/interpolated_signal_not_invoked/index.ts` L224–262 （▶ の行: 229, 236, 240, 246, 248, 250–251, 256–257）

```ts
224 │   // check for `{{ mySignal.name }}` or `{{ mySignal.length }}` or `{{ mySignal.prototype }}`
225 │   // as these are the names of instance properties of Function, the compiler does _not_ throw an
226 │   // error.
227 │   // We also check for `{{ mySignal.set }}` or `{{ mySignal.update }}` or
228 │   // `{{ mySignal.asReadonly }}` as these are the names of instance properties of Signal
229 ▶   if (!isFunctionInstanceProperty(node.name) && !isSignalInstanceProperty(node.name)) {
230 │     return [];
231 │   }
232 │ 
233 │   // If the receiver is not a PropertyRead, it means it's not a simple property access
234 │   // (e.g., it could be a MethodCall like `mySignal().set`). In that case, we assume
235 │   // it was invoked and skip the warning.
236 ▶   if (!(node.receiver instanceof PropertyRead)) {
237 │     return [];
238 │   }
239 │ 
240 ▶   const symbolOfReceiver = ctx.templateTypeChecker.getSymbolOfNode(node.receiver, component);
241 │   if (
242 │     symbolOfReceiver !== null &&
243 │     (symbolOfReceiver.kind === SymbolKind.Expression ||
244 │       symbolOfReceiver.kind === SymbolKind.LetDeclaration ||
245 │       symbolOfReceiver.kind === SymbolKind.Variable) &&
246 ▶     isSignalReference(symbolOfReceiver, ctx.templateTypeChecker)
247 │   ) {
248 ▶     const span =
249 │       symbolOfReceiver.kind === SymbolKind.Expression
250 ▶         ? ctx.templateTypeChecker.getSourceMappingAtTcbLocation(symbolOfReceiver.tcbLocation)!.span
251 ▶         : (node.receiver as PropertyRead).nameSpan;
252 │ 
253 │     const errorString = formatExtendedError(
254 │       ErrorCode.INTERPOLATED_SIGNAL_NOT_INVOKED,
255 │       `${
256 ▶         (node.receiver as PropertyRead).name
257 ▶       } is a function and should be invoked: ${(node.receiver as PropertyRead).name}()`,
258 │     );
259 │ 
260 │     const diagnostic = ctx.makeTemplateDiagnostic(span, errorString);
261 │     return [diagnostic];
262 │   }
```

`{{ count.name }}` は「関数の name」を読む正しい式なので TypeScript は何も言いません。229 行目、名前が関数のプロパティ（38〜45 行目の name・length・prototype）か signal のメソッド（set・update・asReadonly）のときだけ、受け手の `count` が signal かを確かめます。この 257 行目の文は `count()` で終わりますが、補間の版の文（217 行目、[@let の章](../letd/05-letd-typecheck.md)で引用）は `count()}` と閉じ括弧が 1 つ多く、記録の文にもそのまま出ています。

## 4. テキストの関数：uninvokedFunctionInTextInterpolation（NG8117）

📄 `angular/packages/compiler-cli/src/ngtsc/typecheck/extended/checks/uninvoked_function_in_text_interpolation/index.ts` L23–58 （▶ の行: 29–30, 41, 45, 47–49, 52, 55, 58）

```ts
23 │   override visitNode(
24 │     ctx: TemplateContext<ErrorCode.UNINVOKED_FUNCTION_IN_TEXT_INTERPOLATION>,
25 │     component: ts.ClassDeclaration,
26 │     node: TmplAstNode | AST,
27 │   ): NgTemplateDiagnostic<ErrorCode.UNINVOKED_FUNCTION_IN_TEXT_INTERPOLATION>[] {
28 │     // interpolations like `{{ myFunction }}`
29 ▶     if (node instanceof Interpolation) {
30 ▶       return node.expressions.flatMap((item) => assertExpressionInvoked(item, component, ctx));
31 │     }
32 │     return [];
33 │   }
34 │ }
35 │ 
36 │ function assertExpressionInvoked(
37 │   expression: AST,
38 │   component: ts.ClassDeclaration,
39 │   ctx: TemplateContext<ErrorCode.UNINVOKED_FUNCTION_IN_TEXT_INTERPOLATION>,
40 │ ): NgTemplateDiagnostic<ErrorCode.UNINVOKED_FUNCTION_IN_TEXT_INTERPOLATION>[] {
41 ▶   if (!(expression instanceof PropertyRead) && !(expression instanceof SafePropertyRead)) {
42 │     return []; // If the expression is not a property read, skip it.
43 │   }
44 │ 
45 ▶   const symbol = ctx.templateTypeChecker.getSymbolOfNode(expression, component);
46 │ 
47 ▶   if (symbol !== null && symbol.kind === SymbolKind.Expression) {
48 ▶     const type = ctx.templateTypeChecker.getTypeOfSymbol(symbol);
49 ▶     if (type && type.getCallSignatures()?.length > 0) {
50 │       const errorString = formatExtendedError(
51 │         ErrorCode.UNINVOKED_FUNCTION_IN_TEXT_INTERPOLATION,
52 ▶         `Function in text interpolation should be invoked: ${expression.name}()`,
53 │       );
54 │ 
55 ▶       const templateMapping = ctx.templateTypeChecker.getSourceMappingAtTcbLocation(
56 │         symbol.tcbLocation,
57 │       )!;
58 ▶       return [ctx.makeTemplateDiagnostic(templateMapping.span, errorString)];
```

補間の中の式が `total` か `a?.total` の形で（41 行目）、その型に呼び出しの形があれば（49 行目）知らせます。下線は TCB の位置から戻した範囲（55〜58 行目）です。signal も呼び出しの形を持つので、49 行目は signal を除きません。記録の `{{ count }}` では、**NG8109 と NG8117 が同じ `count` に 2 つ**出ました。spec（uninvoked\_function\_in\_text\_interpolation\_spec.ts の 5 つの it）に signal の例はありません。

## 5. イベントの関数：uninvokedFunctionInEventBinding（NG8111）

📄 `angular/packages/compiler-cli/src/ngtsc/typecheck/extended/checks/uninvoked_function_in_event_binding/index.ts` L39–75 （▶ の行: 48, 51, 54, 56, 58, 60, 65, 67–68, 74）

```ts
39 │ class UninvokedFunctionInEventBindingSpec extends TemplateCheckWithVisitor<ErrorCode.UNINVOKED_FUNCTION_IN_EVENT_BINDING> {
40 │   override code = ErrorCode.UNINVOKED_FUNCTION_IN_EVENT_BINDING as const;
41 │ 
42 │   override visitNode(
43 │     ctx: TemplateContext<ErrorCode.UNINVOKED_FUNCTION_IN_EVENT_BINDING>,
44 │     component: ts.ClassDeclaration,
45 │     node: TmplAstNode | AST,
46 │   ): NgTemplateDiagnostic<ErrorCode.UNINVOKED_FUNCTION_IN_EVENT_BINDING>[] {
47 │     // If the node is not a bound event, skip it.
48 ▶     if (!(node instanceof TmplAstBoundEvent)) return [];
49 │ 
50 │     // If the node is not a regular or animation event, skip it.
51 ▶     if (node.type !== ParsedEventType.Regular && node.type !== ParsedEventType.LegacyAnimation)
52 │       return [];
53 │ 
54 ▶     if (!(node.handler instanceof ASTWithSource)) return [];
55 │ 
56 ▶     const sourceExpressionText = node.handler.source || '';
57 │ 
58 ▶     if (node.handler.ast instanceof Chain) {
59 │       // (click)="increment; decrement"
60 ▶       return node.handler.ast.expressions.flatMap((expression) =>
61 │         assertExpressionInvoked(expression, component, node, sourceExpressionText, ctx),
62 │       );
63 │     }
64 │ 
65 ▶     if (node.handler.ast instanceof Conditional) {
66 │       // (click)="true ? increment : decrement"
67 ▶       const {trueExp, falseExp} = node.handler.ast;
68 ▶       return [trueExp, falseExp].flatMap((expression) =>
69 │         assertExpressionInvoked(expression, component, node, sourceExpressionText, ctx),
70 │       );
71 │     }
72 │ 
73 │     // (click)="increment"
74 ▶     return assertExpressionInvoked(node.handler.ast, component, node, sourceExpressionText, ctx);
75 │   }
```

📄 `angular/packages/compiler-cli/src/ngtsc/typecheck/extended/checks/uninvoked_function_in_event_binding/index.ts` L82–119 （▶ の行: 89, 93–96, 99, 103, 105, 107–108, 111, 114）

```ts
 82 │ function assertExpressionInvoked(
 83 │   expression: AST,
 84 │   component: ts.ClassDeclaration,
 85 │   node: TmplAstBoundEvent,
 86 │   expressionText: string,
 87 │   ctx: TemplateContext<ErrorCode.UNINVOKED_FUNCTION_IN_EVENT_BINDING>,
 88 │ ): NgTemplateDiagnostic<ErrorCode.UNINVOKED_FUNCTION_IN_EVENT_BINDING>[] {
 89 ▶   if (expression instanceof Call || expression instanceof SafeCall) {
 90 │     return []; // If the method is called, skip it.
 91 │   }
 92 │ 
 93 ▶   if (expression instanceof ArrowFunction) {
 94 ▶     const errorString =
 95 ▶       'Arrow function will not be invoked in this event listener. Did you intend to call a method?';
 96 ▶     return [ctx.makeTemplateDiagnostic(node.sourceSpan, errorString)];
 97 │   }
 98 │ 
 99 ▶   if (!(expression instanceof PropertyRead) && !(expression instanceof SafePropertyRead)) {
100 │     return []; // If the expression is not a property read, skip it.
101 │   }
102 │ 
103 ▶   const symbol = ctx.templateTypeChecker.getSymbolOfNode(expression, component);
104 │ 
105 ▶   if (symbol !== null && symbol.kind === SymbolKind.Expression) {
106 │     const type = ctx.templateTypeChecker.getTypeOfSymbol(symbol);
107 ▶     if (type && type.getCallSignatures()?.length > 0) {
108 ▶       const fullExpressionText = generateStringFromExpression(expression, expressionText);
109 │       const errorString = formatExtendedError(
110 │         ErrorCode.UNINVOKED_FUNCTION_IN_EVENT_BINDING,
111 ▶         `Function in event binding should be invoked: ${fullExpressionText}()`,
112 │       );
113 │ 
114 ▶       return [ctx.makeTemplateDiagnostic(node.sourceSpan, errorString)];
115 │     }
116 │   }
117 │ 
118 │   return [];
119 │ }
```

1. **51 行目：ふつうのイベントと古いアニメーションのイベント**

   双方向の出力（TwoWay）や `animate.leave` の新しいアニメーションは対象外です。
2. **58〜71 行目：連なりと三項は 1 つずつ**

   `(click)="save; reset"` は 2 つの警告、`flag ? save : reset()` は呼んでいない `save` の 1 つです（記録）。三項の条件の部分は見ません。
3. **93〜96 行目：矢印関数**

   `(click)="() => save()"` は、イベントのたびに関数を作るだけで呼びません。この文だけは `formatExtendedError` を通らないので、記録の文に「NG8111:」もリンクも付きません（ほかの文と形が違います）。
4. **114 行目：下線はイベントの束縛全体**

   `(click)="save"` 全体です。補間の検査（式だけ）と違います。

## 6. track の関数：uninvokedTrackFunction（NG8115）

📄 `angular/packages/compiler-cli/src/ngtsc/typecheck/extended/checks/uninvoked_track_function/index.ts` L36–69 （▶ の行: 41, 45, 51–52, 58, 60, 63–67, 69）

```ts
36 │   override visitNode(
37 │     ctx: TemplateContext<ErrorCode.UNINVOKED_TRACK_FUNCTION>,
38 │     component: ts.ClassDeclaration,
39 │     node: TmplAstNode | AST,
40 │   ): NgTemplateDiagnostic<ErrorCode.UNINVOKED_TRACK_FUNCTION>[] {
41 ▶     if (!(node instanceof TmplAstForLoopBlock) || !node.trackBy) {
42 │       return [];
43 │     }
44 │ 
45 ▶     if (node.trackBy.ast instanceof Call || node.trackBy.ast instanceof SafeCall) {
46 │       // If the method is called, skip it.
47 │       return [];
48 │     }
49 │ 
50 │     if (
51 ▶       !(node.trackBy.ast instanceof PropertyRead) &&
52 ▶       !(node.trackBy.ast instanceof SafePropertyRead)
53 │     ) {
54 │       // If the expression is not a property read, skip it.
55 │       return [];
56 │     }
57 │ 
58 ▶     const symbol = ctx.templateTypeChecker.getSymbolOfNode(node.trackBy.ast, component);
59 │ 
60 ▶     if (symbol !== null && symbol.kind === SymbolKind.Expression) {
61 │       const type = ctx.templateTypeChecker.getTypeOfSymbol(symbol);
62 │       if (type) {
63 ▶         const callSignatures = type.getCallSignatures();
64 ▶         if (callSignatures.length > 0) {
65 ▶           const hasParameters = callSignatures.some((sig) => sig.parameters.length > 0);
66 ▶           const tsSymbol = ctx.templateTypeChecker.getTsSymbolOfSymbol(symbol);
67 ▶           const isMethod = isMethodSymbol(tsSymbol, callSignatures);
68 │ 
69 ▶           if (hasParameters || isMethod) {
```

📄 `angular/packages/compiler-cli/src/ngtsc/typecheck/extended/checks/uninvoked_track_function/index.ts` L90–111 （▶ の行: 95, 98, 100, 106, 109）

```ts
 90 │ function isMethodSymbol(
 91 │   tsSymbol: ts.Symbol | null,
 92 │   callSignatures: readonly ts.Signature[],
 93 │ ): boolean {
 94 │   if (tsSymbol !== null) {
 95 ▶     if ((tsSymbol.flags & ts.SymbolFlags.Method) !== 0) {
 96 │       return true;
 97 │     }
 98 ▶     const declarations = tsSymbol.getDeclarations();
 99 │     if (declarations !== undefined) {
100 ▶       if (declarations.some((decl) => ts.isMethodDeclaration(decl) || ts.isMethodSignature(decl))) {
101 │         return true;
102 │       }
103 │     }
104 │   }
105 │ 
106 ▶   return callSignatures.some(
107 │     (sig) =>
108 │       sig.declaration !== undefined &&
109 ▶       (ts.isMethodDeclaration(sig.declaration) || ts.isMethodSignature(sig.declaration)),
110 │   );
111 │ }
```

`track byId` と書くと、行ごとに「関数そのもの」が鍵になり、全部の行が同じ鍵になります。65〜69 行目、呼び出しの形のうち**引数を持つもの**があるか、**メソッド**（90〜111 行目、記号の flags・宣言・呼び出しの形の宣言の 3 段で確かめる）なら知らせます。引数の無い関数のプロパティは対象外で、記録の `track count`（`count = signal(0)`）は警告になりませんでした。下線は 80 行目の `node.sourceSpan`、つまり @for のブロック全体です。

## 7. @defer の trigger：deferTriggerMisconfiguration（NG8021）

番号は 8021 で、拡張診断の帯（81xx）ではありませんが、検査は拡張診断の仕組みで走ります。2025-10-13 の 563dbd998c8（SkyZeroZx、#64069）で入り、2026 年に 3 回足されました。

📄 `angular/packages/compiler-cli/src/ngtsc/typecheck/extended/checks/defer_trigger_misconfiguration/index.ts` L97–136 （▶ の行: 97, 99–100, 105, 109, 116, 118–119, 127–128）

```ts
 97 ▶     if (!(node instanceof TmplAstDeferredBlock)) return [];
 98 │ 
 99 ▶     const mainKeys = Object.keys(node.triggers) as Array<keyof typeof node.triggers>;
100 ▶     const prefetchKeys = Object.keys(node.prefetchTriggers) as Array<
101 │       keyof typeof node.prefetchTriggers
102 │     >;
103 │ 
104 │     // Gather actual trigger objects for mains and prefetch (only defined ones)
105 ▶     const mains = mainKeys
106 │       .map((k) => node.triggers[k])
107 │       .filter((t): t is TmplAstDeferredTrigger => t !== undefined && t !== null);
108 │ 
109 ▶     const prefetches = prefetchKeys
110 │       .map((k) => node.prefetchTriggers[k])
111 │       .filter((t): t is TmplAstDeferredTrigger => t !== undefined && t !== null);
112 │ 
113 │     const diags: NgTemplateDiagnostic<ErrorCode.DEFER_TRIGGER_MISCONFIGURATION>[] = [];
114 │ 
115 │     //  'on immediate' dominance
116 ▶     const hasImmediateMain = mains.some((t) => t instanceof TmplAstImmediateDeferredTrigger);
117 │     if (hasImmediateMain) {
118 ▶       if (mains.length > 1) {
119 ▶         const msg = `The 'immediate' trigger makes additional triggers redundant.`;
120 │         diags.push(
121 │           ctx.makeTemplateDiagnostic(
122 │             node.sourceSpan,
123 │             formatExtendedError(ErrorCode.DEFER_TRIGGER_MISCONFIGURATION, msg),
124 │           ),
125 │         );
126 │       }
127 ▶       if (prefetches.length > 0) {
128 ▶         const msg = `Prefetch triggers have no effect because 'immediate' executes earlier.`;
129 │         diags.push(
130 │           ctx.makeTemplateDiagnostic(
131 │             node.sourceSpan,
132 │             formatExtendedError(ErrorCode.DEFER_TRIGGER_MISCONFIGURATION, msg),
133 │           ),
134 │         );
135 │       }
136 │     }
```

99〜111 行目で、本体の trigger（`node.triggers`）と prefetch の trigger を、書かれたものだけの配列にします。116〜136 行目、`on immediate` があるときは、ほかの本体の trigger も prefetch も意味がないと知らせます。

📄 `angular/packages/compiler-cli/src/ngtsc/typecheck/extended/checks/defer_trigger_misconfiguration/index.ts` L138–176 （▶ の行: 139, 142, 152, 158, 161, 167–168, 170, 175）

```ts
138 │     // `prefetch` without an explicit main trigger defaults the main trigger to `idle`,
139 ▶     if (mains.length === 0 && prefetches.length > 0) {
140 │       const msg =
141 │         `Define a main trigger when using 'prefetch' triggers. ` +
142 ▶         `Without an explicit main trigger, @defer defaults to 'idle' and prefetch may have no effect.`;
143 │       diags.push(
144 │         ctx.makeTemplateDiagnostic(
145 │           node.sourceSpan,
146 │           formatExtendedError(ErrorCode.DEFER_TRIGGER_MISCONFIGURATION, msg),
147 │         ),
148 │       );
149 │     }
150 │ 
151 │     // If there is exactly one main and at least one prefetch, compare them.
152 ▶     if (mains.length === 1 && prefetches.length > 0) {
153 │       const main = mains[0];
154 │ 
155 │       for (const pre of prefetches) {
156 │         // Delay-based pairs (timer/idle): warn when prefetch fires no sooner than main.
157 │ 
158 ▶         const isTimerPair =
159 │           main instanceof TmplAstTimerDeferredTrigger && pre instanceof TmplAstTimerDeferredTrigger;
160 │ 
161 ▶         const isIdlePair =
162 │           main instanceof TmplAstIdleDeferredTrigger && pre instanceof TmplAstIdleDeferredTrigger;
163 │ 
164 │         if (isTimerPair || isIdlePair) {
165 │           const mainVal = getTimedTriggerValue(main);
166 │           const preVal = getTimedTriggerValue(pre);
167 ▶           const sameUntimedIdle = mainVal == null && preVal == null;
168 ▶           const comparableTimedPair = mainVal != null && preVal != null && preVal >= mainVal;
169 │ 
170 ▶           if (!sameUntimedIdle && !comparableTimedPair) {
171 │             continue;
172 │           }
173 │ 
174 │           const msg =
175 ▶             `The Prefetch '${formatTimedTrigger(pre)}' is not scheduled before the main '${formatTimedTrigger(main)}',` +
176 │             ` so it won't run prior to rendering. Lower the prefetch timing or remove it.`;
```

1. **139〜149 行目：prefetch だけ**

   本体の trigger が無いと @defer は idle で始まるので、prefetch が先に走らないかもしれない、という警告です（2026-04-02 の 7f9450219f5）。
2. **152〜176 行目：時間の trigger どうし**

   timer と timer、idle と idle の組で、prefetch の時間が本体以上（168 行目）か、両方とも時間なしの idle（167 行目）なら知らせます。文の時間は `timer(2000ms)` のようにミリ秒に直して出ます（78 行目）。

📄 `angular/packages/compiler-cli/src/ngtsc/typecheck/extended/checks/defer_trigger_misconfiguration/index.ts` L188–221 （▶ の行: 203–206, 209–211）

```ts
188 │         // Reference-based triggers (hover/interaction/viewport): warn if both
189 │         // have identical configurations - same reference (or both null) and
190 │         // same options (for viewport triggers).
191 │ 
192 │         const isHoverTrigger =
193 │           main instanceof TmplAstHoverDeferredTrigger && pre instanceof TmplAstHoverDeferredTrigger;
194 │ 
195 │         const isInteractionTrigger =
196 │           main instanceof TmplAstInteractionDeferredTrigger &&
197 │           pre instanceof TmplAstInteractionDeferredTrigger;
198 │ 
199 │         const isViewportTrigger =
200 │           main instanceof TmplAstViewportDeferredTrigger &&
201 │           pre instanceof TmplAstViewportDeferredTrigger;
202 │ 
203 ▶         if (isHoverTrigger || isInteractionTrigger || isViewportTrigger) {
204 ▶           const referencesMatch = main.reference === pre.reference;
205 ▶           const optionsMatch = isViewportTrigger
206 ▶             ? areLiteralMapsEqual(main.options, pre.options)
207 │             : true;
208 │ 
209 ▶           if (referencesMatch && optionsMatch) {
210 ▶             const kindName = main.constructor.name.replace('DeferredTrigger', '').toLowerCase();
211 ▶             const msg = `Prefetch '${kindName}' matches the main trigger and provides no benefit. Remove the prefetch modifier.`;
212 │             diags.push(
213 │               ctx.makeTemplateDiagnostic(
214 │                 pre.sourceSpan ?? node.sourceSpan,
215 │                 formatExtendedError(ErrorCode.DEFER_TRIGGER_MISCONFIGURATION, msg),
216 │               ),
217 │             );
218 │           }
219 │           // otherwise, different references or missing reference => no warning
220 │           continue;
221 │         }
```

📄 `angular/packages/compiler-cli/src/ngtsc/typecheck/extended/checks/defer_trigger_misconfiguration/index.ts` L33–62 （▶ の行: 35–36, 38–39, 46, 48, 55, 58）

```ts
33 │ function areLiteralMapsEqual(a: LiteralMap | null, b: LiteralMap | null): boolean {
34 │   // Treat null and empty LiteralMaps as equivalent
35 ▶   const aIsEmpty = a === null || a.keys.length === 0;
36 ▶   const bIsEmpty = b === null || b.keys.length === 0;
37 │ 
38 ▶   if (aIsEmpty && bIsEmpty) return true;
39 ▶   if (aIsEmpty || bIsEmpty) return false;
40 │   if (a.keys.length !== b.keys.length) return false;
41 │ 
42 │   const bMap = new Map<string, unknown>();
43 │ 
44 │   for (let i = 0; i < b.keys.length; i++) {
45 │     const bKey = b.keys[i];
46 ▶     if (bKey.kind !== 'property') continue;
47 │     const bVal = b.values[i];
48 ▶     bMap.set(bKey.key, bVal instanceof LiteralPrimitive ? bVal.value : null);
49 │   }
50 │ 
51 │   for (let i = 0; i < a.keys.length; i++) {
52 │     const aKey = a.keys[i];
53 │     if (aKey.kind !== 'property') continue;
54 │     const aVal = a.values[i];
55 ▶     const aValue = aVal instanceof LiteralPrimitive ? aVal.value : null;
56 │ 
57 │     if (!bMap.has(aKey.key)) return false;
58 ▶     if (bMap.get(aKey.key) !== aValue) return false;
59 │   }
60 │ 
61 │   return true;
62 │ }
```

hover・interaction・viewport の組は、参照の名前が同じで（204 行目）、viewport ならオプションの中身も同じ（205〜206 行目）ときだけ知らせます。オプションの比べ方は 33〜62 行目で、空と null を同じとみなし（38 行目）、値は `LiteralPrimitive` の値だけを比べます（48・55 行目。式の値は null として扱う）。210 行目の種類の名前は、クラスの名前（`HoverDeferredTrigger`）から `DeferredTrigger` を消して小文字にしたものです。

📄 `angular/packages/compiler-cli/src/ngtsc/typecheck/extended/checks/defer_trigger_misconfiguration/index.ts` L222–243 （▶ の行: 224–226, 228–229, 231–232）

```ts
222 │ 
223 │         // Syntactic identical: same class for immediate/idle/never etc. (timers handled above)
224 ▶         if (
225 ▶           main.constructor === pre.constructor &&
226 ▶           !(main instanceof TmplAstTimerDeferredTrigger)
227 │         ) {
228 ▶           const kind =
229 ▶             main instanceof TmplAstImmediateDeferredTrigger
230 │               ? 'immediate'
231 ▶               : main.constructor.name.replace('DeferredTrigger', '').toLowerCase();
232 ▶           const msg = `Prefetch '${kind}' matches the main trigger and provides no benefit. Remove the prefetch modifier.`;
233 │           diags.push(
234 │             ctx.makeTemplateDiagnostic(
235 │               pre.sourceSpan ?? node.sourceSpan,
236 │               formatExtendedError(ErrorCode.DEFER_TRIGGER_MISCONFIGURATION, msg),
237 │             ),
238 │           );
239 │         }
240 │       }
241 │     }
242 │ 
243 │     return diags;
```

最後に、同じクラスの trigger どうしなら式を比べずに「同じで意味がない」と知らせます。`when` の trigger は全部 `BoundDeferredTrigger` なので、記録の `@defer (when ready; prefetch when warm)` は、条件が違うのに「Prefetch 'bound' matches the main trigger」と出ました。これは issue #72173 として報告され、2026-11-23 に PR #72175 で直されています（手元の新しい本家 74961c66242 より後）。また `on immediate; prefetch on immediate` は 128 行目と 232 行目の両方に当たり、同じ問題に 2 つの警告が出ます。

## 8. 設定：extendedDiagnostics で重さを変える

設定の読み方と検査の作り方は[第 18 回](../typecheck/18-typecheck-extended.md)の 2・6 節です。記録では、`{{ count }}` と `(click)="save"` を持つ同じテンプレートを 6 つの設定で型チェックしました。

| 設定 | 結果 |
| --- | --- |
| なし | NG8109・NG8111・NG8117 の warning 3 つ |
| `defaultCategory: 'error'` | 同じ 3 つが error |
| `checks.interpolatedSignalNotInvoked: 'suppress'` | NG8109 だけ消え、NG8117 は残る（同じ `count` への警告） |
| `checks.signalNotCalled: 'error'`（知らない名前） | NG4005 だけ。テンプレートの診断は 0 件 |
| `strictTemplates: false` | 0 件（拡張診断は走らない） |
| `strictTemplates: false` で extendedDiagnostics を書く | NG4003 だけ |

3 行目のとおり、signal の呼び忘れを suppress しても、4 節の NG8117 が同じ場所に警告を出し続けます。

## 9. デモ：出る例・出ない例と設定

> **🧪 記録：@angular/compiler-cli 22.2.7 の拡張診断**
>
> 記録のスクリプト ch10.mjs が、場面ごとに `NgtscProgram`（`strictTemplates: true`）を作り、設定・TS・Angular の診断を ng build と同じ順で集めました。組の名前が検査の名前（設定の `checks` に書く名前）です。共通部分 lib.mjs は[第 5 回](05-tcx-oob.md)に載せています。
>
> コンパイラの option（既定に足したもの）: `{}`
>
> ▶ [このデモはサイトで動かせます](https://angular-deep-dive-cyan.vercel.app/chapter/tcx-extended-signal-defer)

📄 `記録のスクリプト ch10.mjs`

```js
// 第 10 回 tcx-extended-signal-defer の記録。拡張診断の 5 つの検査に「出る例」「出ない例」を通し、
// extendedDiagnostics の設定を切り替えて、出た診断（コード・重さ・位置・文）を残す。
import { withProgram, allDiagnostics, writeData, SITE, scriptText } from './lib.mjs';

const H = `import {Component, signal, computed, input} from '@angular/core';\n`;
const cmp = (tpl, body) => ({
  'demo.ts': H + `
@Component({
  selector: 'app-demo',
  template: \`
${tpl}
  \`,
})
export class Demo {
${body}
}
`,
});
const SIG = `  count = signal(0);
  user = signal({name: 'a'});
  flag = true;`;

const DEFS = [
  // interpolatedSignalNotInvoked (NG8109)
  ['interpolatedSignalNotInvoked', 'sigText', '出る：{{ count }}', `<p>{{ count }}</p>`, SIG],
  ['interpolatedSignalNotInvoked', 'sigNot', '出る：@if (!count)', `@if (!count) { <p>zero</p> }`, SIG],
  ['interpolatedSignalNotInvoked', 'sigProp', '出る：[title]="flag ? count : user"', `<p [title]="flag ? count : user"></p>`, SIG],
  ['interpolatedSignalNotInvoked', 'sigName', '出る：{{ count.name }}', `<p>{{ count.name }}</p>`, SIG],
  ['interpolatedSignalNotInvoked', 'sigOk', '出ない：{{ count() }} と {{ user().name }}', `<p>{{ count() }} {{ user().name }}</p>`, SIG],
  ['interpolatedSignalNotInvoked', 'sigAnd', '出ない（代わりに TypeScript の TS2774）：@if (flag && count)', `@if (flag && count) { <p>x</p> }`, SIG],
  ['interpolatedSignalNotInvoked', 'sigCase', '出ない（代わりに TypeScript の TS2678）：@case (count)', `@switch (1) { @case (count) { <p>x</p> } }`, SIG],
  // uninvokedFunctionInTextInterpolation (NG8117)
  ['uninvokedFunctionInTextInterpolation', 'fnText', '出る：{{ total }}（メソッド）', `<p>{{ total }}</p>`, `  total() { return 1; }`],
  ['uninvokedFunctionInTextInterpolation', 'fnTextOk', '出ない：{{ total() }}', `<p>{{ total() }}</p>`, `  total() { return 1; }`],
  ['uninvokedFunctionInTextInterpolation', 'fnTextSig', '比べる：{{ count }}（signal）', `<p>{{ count }}</p>`, SIG],
  // uninvokedFunctionInEventBinding (NG8111)
  ['uninvokedFunctionInEventBinding', 'evt', '出る：(click)="save"', `<button (click)="save">s</button>`, `  save() {}`],
  ['uninvokedFunctionInEventBinding', 'evtChain', '出る：(click)="save; reset"', `<button (click)="save; reset">s</button>`, `  save() {}\n  reset() {}`],
  ['uninvokedFunctionInEventBinding', 'evtCond', '出る：(click)="flag ? save : reset()"', `<button (click)="flag ? save : reset()">s</button>`, `  flag = true;\n  save() {}\n  reset() {}`],
  ['uninvokedFunctionInEventBinding', 'evtArrow', '出る：(click)="() => save()"', `<button (click)="() => save()">s</button>`, `  save() {}`],
  ['uninvokedFunctionInEventBinding', 'evtOk', '出ない：(click)="save()"', `<button (click)="save()">s</button>`, `  save() {}`],
  // uninvokedTrackFunction (NG8115)
  ['uninvokedTrackFunction', 'track', '出る：track byId（引数のある関数）', `@for (i of items; track byId) { <p>{{ i.id }}</p> }`, `  items = [{id: 1}];\n  byId = (index: number, item: {id: number}) => item.id;`],
  ['uninvokedTrackFunction', 'trackMethod', '出る：track key（引数の無いメソッド）', `@for (i of items; track key) { <p>{{ i.id }}</p> }`, `  items = [{id: 1}];\n  key() { return 1; }`],
  ['uninvokedTrackFunction', 'trackOk', '出ない：track byId($index, i)', `@for (i of items; track byId($index, i)) { <p>{{ i.id }}</p> }`, `  items = [{id: 1}];\n  byId = (index: number, item: {id: number}) => item.id;`],
  ['uninvokedTrackFunction', 'trackSig', '出ない（見逃し）：track count（signal）', `@for (i of items; track count) { <p>{{ i.id }}</p> }`, `  items = [{id: 1}];\n  count = signal(0);`],
  // deferTriggerMisconfiguration (NG8021)
  ['deferTriggerMisconfiguration', 'immMore', '出る：on immediate; on timer(1s)', `@defer (on immediate; on timer(1s)) { <p>x</p> }`, ''],
  ['deferTriggerMisconfiguration', 'immPre', '出る：on immediate; prefetch on idle', `@defer (on immediate; prefetch on idle) { <p>x</p> }`, ''],
  ['deferTriggerMisconfiguration', 'immImm', '出る：on immediate; prefetch on immediate', `@defer (on immediate; prefetch on immediate) { <p>x</p> }`, ''],
  ['deferTriggerMisconfiguration', 'preOnly', '出る：prefetch on idle だけ', `@defer (prefetch on idle) { <p>x</p> }`, ''],
  ['deferTriggerMisconfiguration', 'timer', '出る：on timer(1s); prefetch on timer(2s)', `@defer (on timer(1s); prefetch on timer(2s)) { <p>x</p> }`, ''],
  ['deferTriggerMisconfiguration', 'timerOk', '出ない：on timer(2s); prefetch on timer(1s)', `@defer (on timer(2s); prefetch on timer(1s)) { <p>x</p> }`, ''],
  ['deferTriggerMisconfiguration', 'hover', '出る：on hover; prefetch on hover', `@defer (on hover; prefetch on hover) { <p>x</p> } @placeholder { <span>p</span> }`, ''],
  ['deferTriggerMisconfiguration', 'hoverRef', '出ない：on hover(a); prefetch on hover(b)', `<button #a>a</button><button #b>b</button>\n@defer (on hover(a); prefetch on hover(b)) { <p>x</p> }`, ''],
  ['deferTriggerMisconfiguration', 'when', "出る（誤検出、#72173）：when ready; prefetch when warm", `@defer (when ready; prefetch when warm) { <p>x</p> }`, `  ready = false;\n  warm = false;`],
];

const SETTINGS = [
  { key: 'default', label: '既定（warning）', ng: {} },
  { key: 'error', label: 'defaultCategory: error', ng: { extendedDiagnostics: { defaultCategory: 'error' } } },
  { key: 'one', label: 'checks.interpolatedSignalNotInvoked: suppress', ng: { extendedDiagnostics: { checks: { interpolatedSignalNotInvoked: 'suppress' } } } },
  { key: 'bad', label: '知らない名前 checks.signalNotCalled', ng: { extendedDiagnostics: { checks: { signalNotCalled: 'error' } } } },
  { key: 'loose', label: 'strictTemplates: false', ng: { strictTemplates: false } },
  { key: 'looseExt', label: 'strictTemplates: false で extendedDiagnostics を指定', ng: { strictTemplates: false, extendedDiagnostics: { defaultCategory: 'error' } } },
];

function run(files, ng) {
  return withProgram(files, ng, ({ program, dir }) => {
    try {
      return { diagnostics: allDiagnostics(program, dir) };
    } catch (e) {
      return { diagnostics: [], error: String(e.message ?? e).split(dir).join('<work>').split('\n')[0] };
    }
  });
}

const scenes = [];
for (const [check, key, label, tpl, body] of DEFS) {
  const files = cmp(tpl, body);
  const r = run(files, {});
  scenes.push({ key, group: check, label, options: '{}', files: Object.entries(files).map(([name, text]) => ({ name, text })), diagnostics: r.diagnostics, note: r.error ? '例外: ' + r.error : '' });
  console.error(key, r.diagnostics.map((d) => d.code + ' ' + d.category + ' [' + d.span + '] ' + d.text.slice(0, 90)).join(' | '));
}
const sFiles = cmp(`<p>{{ count }}</p>\n<button (click)="save">s</button>`, `${SIG}\n  save() {}`);
for (const s of SETTINGS) {
  const r = run(sFiles, s.ng);
  scenes.push({ key: 'set-' + s.key, group: '設定（extendedDiagnostics）', label: s.label, options: JSON.stringify(s.ng), files: Object.entries(sFiles).map(([name, text]) => ({ name, text })), diagnostics: r.diagnostics, note: r.error ? '例外: ' + r.error : '' });
  console.error('set-' + s.key, r.diagnostics.map((d) => d.code + ' ' + d.category + ' ' + d.text.slice(0, 80)).join(' | '), r.error ?? '');
}

if (process.argv[2] === 'write') {
  writeData(SITE + '/tcx-extended-signal-defer.data.ts', { SCENES: scenes, RECORD_SCRIPT: scriptText('ch10.mjs') }, '第 10 回の記録（手元の記録のスクリプト ch10.mjs と共通部分 lib.mjs を走らせた出力）');
}

```

## テストと直し方

- 検査ごとに extended/test/checks/&lt;名前&gt;/ の spec があり、どれも `runInEachFileSystem` で 4 つのファイルシステムを回します。interpolated\_signal\_not\_invoked\_spec.ts の `describe('Interpolated Signal')`（:20）、uninvoked\_function\_in\_text\_interpolation\_spec.ts（:20、5 つの it）、uninvoked\_function\_in\_event\_binding\_spec.ts（:21、14）、uninvoked\_track\_function.spec.ts（:21、14）、defer\_trigger\_misconfiguration\_spec.ts の `describe('DeferTriggerMisconfiguration')`（:18、24）です。
- defer の spec の `it('should emit when prefetch when is configured without a main trigger')`（:205）は「本体なしの prefetch when」だけで、`when` どうしの組の it はありません。

📄 `ターミナル（../angular で実行）`

```
cd ../angular
pnpm bazel test \
  //packages/compiler-cli/src/ngtsc/typecheck/extended/test/format_extended_error:test \
  //packages/compiler-cli/src/ngtsc/typecheck/extended/test/checks/interpolated_signal_not_invoked:test \
  //packages/compiler-cli/src/ngtsc/typecheck/extended/test/checks/uninvoked_function_in_text_interpolation:test \
  //packages/compiler-cli/src/ngtsc/typecheck/extended/test/checks/uninvoked_function_in_event_binding:test \
  //packages/compiler-cli/src/ngtsc/typecheck/extended/test/checks/uninvoked_track_function:test \
  //packages/compiler-cli/src/ngtsc/typecheck/extended/test/checks/defer_trigger_misconfiguration:test \
  --nocache_test_results --test_output=all
```

📄 `出力（抜粋。2026-12-03 に実行）`

```
（16 の検査と format_extended_error、typecheck/test をまとめて走らせたうちの、この章の 6 つ）
.../extended/test/format_extended_error:test                       1 spec, 0 failures
.../checks/interpolated_signal_not_invoked:test                  440 specs, 0 failures
.../checks/uninvoked_function_in_text_interpolation:test          20 specs, 0 failures
.../checks/uninvoked_function_in_event_binding:test               56 specs, 0 failures
.../checks/uninvoked_track_function:test                          56 specs, 0 failures
.../checks/defer_trigger_misconfiguration:test                    96 specs, 0 failures
Executed 18 out of 18 tests: 18 tests pass.
```

1. **NG8117 の重複なら**

   uninvoked\_function\_in\_text\_interpolation/index.ts の 47〜49 行目に、`isSignalReference`（typecheck/src/symbol\_util.ts。NG8109 と同じ判定）が真なら飛ばす条件を足し、spec に「signal には NG8117 を出さない」it を足します。
2. **when の誤検出なら**

   PR #72175 が直した形（同じクラスでも `BoundDeferredTrigger` は式を比べる）で、defer\_trigger\_misconfiguration\_spec.ts に it が足されています。
3. **矢印関数の文なら**

   uninvoked\_function\_in\_event\_binding/index.ts:94〜96 を `formatExtendedError(ErrorCode.UNINVOKED_FUNCTION_IN_EVENT_BINDING, …)` で包みます。

## 聞かれそうな質問

**Q. 拡張診断の検査は、テンプレートの式が関数かどうかをどうやって知るのですか。**

`getSymbolOfNode` で式を記号にし、`getTypeOfSymbol` の型の `getCallSignatures()` が 1 つ以上あるかを見ます（uninvoked\_function\_in\_text\_interpolation/index.ts:45〜49 など）。signal かどうかは `isSignalReference` で別に見ます。

**Q. 拡張診断の重さは誰が決めますか。**

検査ではなく、設定から重さを決めた ctx の `makeTemplateDiagnostic` です（api.ts:60〜69）。suppress の検査は作られません。

**Q. \[input\]="mySignal" で NG8109 が出ないのはなぜですか。**

その名前がその要素のディレクティブの入力なら飛ばすからです（interpolated\_signal\_not\_invoked/index.ts:122〜127）。signal を入力にそのまま渡す設計があるためです。

**Q. NG8021 はどんな組み合わせを知らせますか。**

immediate とほかの trigger、prefetch だけ、時間の trigger で prefetch が遅いもの、参照とオプションが同じ hover・interaction・viewport、同じクラスの trigger の 5 つです（defer\_trigger\_misconfiguration/index.ts:116〜239）。最後の規則が 8576f161ae4 では when の式を比べません。

**Q. 拡張診断の文末のリンクの版はどう決まりますか。**

format-extended-error.ts:21 で major が 0 でなければ v22 などの版のサブドメインです。ふつうのエラーのリンク（error\_details\_base\_url.ts）とは決め方が違います。

## 読み終えて

- 呼び忘れの検査は、決まった形の式（名前の読み・!・三項など）だけを記号にして型の呼び出しの形を見る、という同じ骨組みです。
- 見る形が決まっているので、`@if (a && sig)` や `track sig` は見ません。前者は TypeScript が言います。
- signal の補間は NG8109 と NG8117 の 2 つの検査に当たり、片方を suppress しても警告は残ります。
- NG8021 の最後の規則は when の式を比べず、本家ではあとから直されました。

---

← 前: [型チェックの設定と API：TypeCheckingConfig と TemplateTypeChecker の約束](09-tcx-api.md)  
次: [拡張診断（2）：null の扱い・構造ディレクティブ・属性・@let とテンプレートの意味の検査](11-tcx-extended-rest.md) →
