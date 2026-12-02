[目次](../README.md) › [テンプレート型チェックの読み残し：TemplateTypeChecker・記号・帯域外の診断・拡張診断を行で埋める](README.md) › 第 11 回 / 全 12 回

# 拡張診断（2）：null の扱い・構造ディレクティブ・属性・@let とテンプレートの意味の検査

> optional\_chain\_not\_nullable・nullish\_coalescing\_not\_nullable・unparenthesized\_nullish\_coalescing・missing\_control\_flow\_directive・missing\_structural\_directive・missing\_ngforof\_let・text\_attribute\_not\_binding・skip\_hydration\_not\_static・suffix\_not\_supported・invalid\_banana\_in\_box・unused\_let\_declaration と template\_semantics：それぞれの検出の条件と、誤検出を避ける工夫。

angular/angular · 読了 約 13 分 · 発展 · [サイトで読む（デモが動きます）](https://angular-deep-dive-cyan.vercel.app/chapter/tcx-extended-rest)

---

この章で分かること：拡張診断の残り（null の扱い・優先順位・構造ディレクティブ・属性の書き方・使われない `@let`）と、TCB のあとでテンプレートを歩く `TemplateSemanticsChecker` が、それぞれ何を条件に知らせ、**誤検出を避けるためにどこで止まるか**を行で読みます。本物で出る例・出ない例を記録し、条件の作り方から生まれる誤検出（selector の文字列で探す NG8116）と、外部テンプレートでずれる関連情報も確かめます。

読む対象は typecheck/extended/checks の optional\_chain\_not\_nullable・nullish\_coalescing\_not\_nullable・unparenthesized\_nullish\_coalescing・missing\_control\_flow\_directive・ missing\_structural\_directive・missing\_ngforof\_let・text\_attribute\_not\_binding・suffix\_not\_supported・skip\_hydration\_not\_static・invalid\_banana\_in\_box・unused\_let\_declaration と、typecheck/template\_semantics です。検査の仕組みと設定は[第 10 回](10-tcx-extended-signal-defer.md)、`invalidBananaInBox` と `nullishCoalescingNotNullable` の本体は [テンプレート型チェック第 18 回](../typecheck/18-typecheck-extended.md)、`unusedLetDeclaration` の本体は[@let の章](../letd/05-letd-typecheck.md)で読みました。

1. [1. TemplateTypeCheckerImpl の状態](01-tcx-checker-state.md)
2. [2. 診断を集めて返す](02-tcx-checker-diagnostics.md)
3. [3. スコープと import の候補](03-tcx-checker-scope.md)
4. [4. テンプレートの中を記号に直す](04-tcx-symbols.md)
5. [5. 帯域外（OOB）の診断](05-tcx-oob.md)
6. [6. TCB をどこに書くか](06-tcx-context.md)
7. [7. 補完の候補を出す](07-tcx-completion.md)
8. [8. TCB の小道具](08-tcx-tcb-utils.md)
9. [9. 型チェックの設定と API](09-tcx-api.md)
10. [10. 拡張診断（1）](10-tcx-extended-signal-defer.md)
11. **11. 拡張診断（2）**（この章）
12. [12. spec と issue](12-tcx-tests-issues.md)

## 1. null の扱い：?. と ?? が要らないとき（NG8107・NG8102）

📄 `angular/packages/compiler-cli/src/ngtsc/typecheck/extended/checks/optional_chain_not_nullable/index.ts` L35–70 （▶ の行: 38, 48–50, 57, 61–62, 65–68）

```ts
35 │ class OptionalChainNotNullableCheck extends TemplateCheckWithVisitor<ErrorCode.OPTIONAL_CHAIN_NOT_NULLABLE> {
36 │   override code = ErrorCode.OPTIONAL_CHAIN_NOT_NULLABLE as const;
37 │ 
38 ▶   constructor(private readonly noUncheckedIndexedAccess: boolean) {
39 │     super();
40 │   }
41 │ 
42 │   override visitNode(
43 │     ctx: TemplateContext<ErrorCode.OPTIONAL_CHAIN_NOT_NULLABLE>,
44 │     component: ts.ClassDeclaration,
45 │     node: TmplAstNode | AST,
46 │   ): NgTemplateDiagnostic<ErrorCode.OPTIONAL_CHAIN_NOT_NULLABLE>[] {
47 │     if (
48 ▶       !(node instanceof SafeCall) &&
49 ▶       !(node instanceof SafePropertyRead) &&
50 ▶       !(node instanceof SafeKeyedRead)
51 │     ) {
52 │       return [];
53 │     }
54 │ 
55 │     // When `noUncheckedIndexedAccess` is disabled, an indexed access is not checked
56 │     // and may result in `undefined`.
57 ▶     if (node.receiver instanceof KeyedRead && !this.noUncheckedIndexedAccess) {
58 │       return [];
59 │     }
60 │ 
61 ▶     const symbolLeft = ctx.templateTypeChecker.getSymbolOfNode(node.receiver, component);
62 ▶     if (symbolLeft === null || symbolLeft.kind !== SymbolKind.Expression) {
63 │       return [];
64 │     }
65 ▶     const typeLeft = ctx.templateTypeChecker.getTypeOfSymbol(symbolLeft);
66 ▶     if (!typeLeft || typeLeft.flags & (ts.TypeFlags.Any | ts.TypeFlags.Unknown)) {
67 ▶       // We should not make assumptions about the any and unknown types; using a nullish coalescing
68 ▶       // operator is acceptable for those.
69 │       return [];
70 │     }
```

📄 `angular/packages/compiler-cli/src/ngtsc/typecheck/extended/checks/optional_chain_not_nullable/index.ts` L72–99 （▶ の行: 72–73, 75, 81, 87–90, 92）

```ts
72 ▶     // If the left operand's type is different from its non-nullable self, then it must
73 ▶     // contain a null or undefined so this nullish coalescing operator is useful. No diagnostic to
74 │     // report.
75 ▶     if (typeLeft.getNonNullableType() !== typeLeft) return [];
76 │ 
77 │     const symbol = ctx.templateTypeChecker.getSymbolOfNode(node, component)!;
78 │     if (symbol.kind !== SymbolKind.Expression) {
79 │       return [];
80 │     }
81 ▶     const templateMapping = ctx.templateTypeChecker.getSourceMappingAtTcbLocation(
82 │       symbol.tcbLocation,
83 │     );
84 │     if (templateMapping === null) {
85 │       return [];
86 │     }
87 ▶     const advice =
88 ▶       node instanceof SafePropertyRead
89 ▶         ? `the '?.' operator can be replaced with the '.' operator`
90 ▶         : `the '?.' operator can be safely removed`;
91 │     const diagnostic = ctx.makeTemplateDiagnostic(
92 ▶       templateMapping.span,
93 │       formatExtendedError(
94 │         ErrorCode.OPTIONAL_CHAIN_NOT_NULLABLE,
95 │         `The left side of this optional chain operation does not include 'null' or 'undefined' in its type, therefore ${advice}`,
96 │       ),
97 │     );
98 │     return [diagnostic];
99 │   }
```

1. **48〜50 行目：3 つの ?. の形**

   `a?.b`・`a?.[k]`・`a?.()` を見ます。左の `a`（receiver）の型を、記号を通して取ります（61〜65 行目）。
2. **57 行目：添字の読みは除く**

   `list[0]?.name` の `list[0]` は、`noUncheckedIndexedAccess` が偽なら型に undefined を含まないのに実行時は undefined になりえます。そのため、この設定が偽のときは知らせません。記録では、設定が真でも `list[0]?.name` は出ませんでした（型に undefined が入るので 75 行目で止まる）。
3. **66〜70 行目：any と unknown は推測しない**

   67〜68 行目のコメントは「nullish coalescing operator」と書いていますが、ここは ?. の検査です（NG8102 の検査からの写し。72〜74 行目も同じ）。
4. **75 行目：null を外した型と同じなら要らない**

   `getNonNullableType()` が同じ型を返せば、null も undefined も含まないということです。87〜90 行目、`a?.b` なら「. に置き換えられる」、ほかの 2 つは「?. を消せる」と言い分けます。

📄 `angular/packages/compiler-cli/src/ngtsc/typecheck/extended/checks/optional_chain_not_nullable/index.ts` L102–120 （▶ の行: 110–113, 116）

```ts
102 │ export const factory: TemplateCheckFactory<
103 │   ErrorCode.OPTIONAL_CHAIN_NOT_NULLABLE,
104 │   ExtendedTemplateDiagnosticName.OPTIONAL_CHAIN_NOT_NULLABLE
105 │ > = {
106 │   code: ErrorCode.OPTIONAL_CHAIN_NOT_NULLABLE,
107 │   name: ExtendedTemplateDiagnosticName.OPTIONAL_CHAIN_NOT_NULLABLE,
108 │   create: (options: NgCompilerOptions) => {
109 │     // Require `strictNullChecks` to be enabled.
110 ▶     const strictNullChecks =
111 ▶       options.strictNullChecks === undefined ? !!options.strict : !!options.strictNullChecks;
112 ▶     if (!strictNullChecks) {
113 ▶       return null;
114 │     }
115 │ 
116 ▶     const noUncheckedIndexedAccess = !!options.noUncheckedIndexedAccess;
117 │ 
118 │     return new OptionalChainNotNullableCheck(noUncheckedIndexedAccess);
119 │   },
120 │ };
```

110〜114 行目、`strictNullChecks`（無ければ `strict`）が偽なら検査を作りません（`null` を返すと `ExtendedTemplateCheckerImpl` が飛ばします）。記録の `strict: false` の場面は 0 件です。

> [!WARNING]
> **ハマりどころ**
>
> `??` の検査（nullish\_coalescing\_not\_nullable/index.ts:36〜52、第 18 回で引用）は、8576f161ae4 では 57 行目のような添字の除外を持ちません。新しい本家の 9090a758be3（2026-09-10、issue #70655）が `isAccessFromUncheckedIndex` を足して揃え、記録に使った 22.2.7 にもこの直しが入っているので、記録の `list[0] ?? 'x'` は「出ない」になっています。引用しているソースのままなら、この入力に NG8102 が出ます。

## 2. 優先順位：?? と &&・|| を混ぜる（NG8114）

📄 `angular/packages/compiler-cli/src/ngtsc/typecheck/extended/checks/unparenthesized_nullish_coalescing/index.ts` L24–60 （▶ の行: 32–33, 35–36, 38, 42, 49, 52）

```ts
24 │ class UnparenthesizedNullishCoalescing extends TemplateCheckWithVisitor<ErrorCode.UNPARENTHESIZED_NULLISH_COALESCING> {
25 │   override code = ErrorCode.UNPARENTHESIZED_NULLISH_COALESCING as const;
26 │ 
27 │   override visitNode(
28 │     ctx: TemplateContext<ErrorCode.UNPARENTHESIZED_NULLISH_COALESCING>,
29 │     component: ts.ClassDeclaration,
30 │     node: TmplAstNode | AST,
31 │   ): NgTemplateDiagnostic<ErrorCode.UNPARENTHESIZED_NULLISH_COALESCING>[] {
32 ▶     if (node instanceof Binary) {
33 ▶       if (node.operation === '&&' || node.operation === '||') {
34 │         if (
35 ▶           (node.left instanceof Binary && node.left.operation === '??') ||
36 ▶           (node.right instanceof Binary && node.right.operation === '??')
37 │         ) {
38 ▶           const symbol = ctx.templateTypeChecker.getSymbolOfNode(node, component);
39 │           if (symbol?.kind !== SymbolKind.Expression) {
40 │             return [];
41 │           }
42 ▶           const sourceMapping = ctx.templateTypeChecker.getSourceMappingAtTcbLocation(
43 │             symbol.tcbLocation,
44 │           );
45 │           if (sourceMapping === null) {
46 │             return [];
47 │           }
48 │           const diagnostic = ctx.makeTemplateDiagnostic(
49 ▶             sourceMapping.span,
50 │             formatExtendedError(
51 │               ErrorCode.UNPARENTHESIZED_NULLISH_COALESCING,
52 ▶               `Parentheses are required to disambiguate precedence when mixing '??' with '&&' and '||'`,
53 │             ),
54 │           );
55 │           return [diagnostic];
56 │         }
57 │       }
58 │     }
59 │     return [];
60 │   }
```

JavaScript では `a ?? b || c` は括弧なしでは構文の誤りですが、Angular のテンプレートの式の解析器は受け付けます。33〜36 行目、`&&` か `||` の左右のどちらかが、括弧で包まれていない `??` のときに知らせます（括弧があれば `ParenthesizedExpression` なので 35〜36 行目に当たりません）。49 行目の位置は式全体を TCB から戻した範囲で、記録では `a ?? b || c` 全体に下線が引かれました。

## 3. 構造ディレクティブ：import し忘れ（NG8103・NG8116・NG8105）

📄 `angular/packages/compiler-cli/src/ngtsc/typecheck/extended/checks/missing_control_flow_directive/index.ts` L22–36 （▶ の行: 26–28, 31–35）

```ts
22 │ /**
23 │  * The list of known control flow directives present in the `CommonModule`,
24 │  * and their corresponding imports.
25 │  *
26 ▶  * Note: there is no `ngSwitch` here since it's typically used as a regular
27 ▶  * binding (e.g. `[ngSwitch]`), however the `ngSwitchCase` and `ngSwitchDefault`
28 ▶  * are used as structural directives and a warning would be generated. Once the
29 │  * `CommonModule` is included, the `ngSwitch` would also be covered.
30 │  */
31 ▶ export const KNOWN_CONTROL_FLOW_DIRECTIVES = new Map([
32 ▶   ['ngIf', {directive: 'NgIf', builtIn: '@if'}],
33 ▶   ['ngFor', {directive: 'NgFor', builtIn: '@for'}],
34 ▶   ['ngSwitchCase', {directive: 'NgSwitchCase', builtIn: '@switch with @case'}],
35 ▶   ['ngSwitchDefault', {directive: 'NgSwitchDefault', builtIn: '@switch with @default'}],
36 │ ]);
```

📄 `angular/packages/compiler-cli/src/ngtsc/typecheck/extended/checks/missing_control_flow_directive/index.ts` L47–61 （▶ の行: 55, 57, 60）

```ts
47 │ class MissingControlFlowDirectiveCheck extends TemplateCheckWithVisitor<ErrorCode.MISSING_CONTROL_FLOW_DIRECTIVE> {
48 │   override code = ErrorCode.MISSING_CONTROL_FLOW_DIRECTIVE as const;
49 │ 
50 │   override run(
51 │     ctx: TemplateContext<ErrorCode.MISSING_CONTROL_FLOW_DIRECTIVE>,
52 │     component: ts.ClassDeclaration,
53 │     template: TmplAstNode[],
54 │   ) {
55 ▶     const componentMetadata = ctx.templateTypeChecker.getDirectiveMetadata(component);
56 │     // Avoid running this check for non-standalone components.
57 ▶     if (!componentMetadata || !componentMetadata.isStandalone) {
58 │       return [];
59 │     }
60 ▶     return super.run(ctx, component, template);
61 │   }
```

📄 `angular/packages/compiler-cli/src/ngtsc/typecheck/extended/checks/missing_control_flow_directive/index.ts` L63–93 （▶ の行: 68, 70–71, 75–76, 80, 86）

```ts
63 │   override visitNode(
64 │     ctx: TemplateContext<ErrorCode.MISSING_CONTROL_FLOW_DIRECTIVE>,
65 │     component: ts.ClassDeclaration,
66 │     node: TmplAstNode | AST,
67 │   ): NgTemplateDiagnostic<ErrorCode.MISSING_CONTROL_FLOW_DIRECTIVE>[] {
68 ▶     if (!(node instanceof TmplAstTemplate)) return [];
69 │ 
70 ▶     const controlFlowAttr = node.templateAttrs.find((attr) =>
71 ▶       KNOWN_CONTROL_FLOW_DIRECTIVES.has(attr.name),
72 │     );
73 │     if (!controlFlowAttr) return [];
74 │ 
75 ▶     const symbol = ctx.templateTypeChecker.getSymbolOfNode(node, component);
76 ▶     if (symbol === null || symbol.directives.length > 0) {
77 │       return [];
78 │     }
79 │ 
80 ▶     const sourceSpan = controlFlowAttr.keySpan || controlFlowAttr.sourceSpan;
81 │     const directiveAndBuiltIn = KNOWN_CONTROL_FLOW_DIRECTIVES.get(controlFlowAttr.name);
82 │     const errorMessage = formatExtendedError(
83 │       ErrorCode.MISSING_CONTROL_FLOW_DIRECTIVE,
84 │       `The \`*${controlFlowAttr.name}\` directive was used in the template, ` +
85 │         `but neither the \`${directiveAndBuiltIn?.directive}\` directive nor the \`CommonModule\` was imported. ` +
86 ▶         `Use Angular's built-in control flow ${directiveAndBuiltIn?.builtIn} or ` +
87 │         `make sure that either the \`${directiveAndBuiltIn?.directive}\` directive or the \`CommonModule\` ` +
88 │         `is included in the \`@Component.imports\` array of this component.`,
89 │     );
90 │ 
91 │     const diagnostic = ctx.makeTemplateDiagnostic(sourceSpan, errorMessage);
92 │     return [diagnostic];
93 │   }
```

1. **55〜60 行目：standalone のコンポーネントだけ**

   NgModule のコンポーネントは、モジュールの外のどこかで import されているかもしれないので見ません。
2. **70〜78 行目：\*ngIf などで、当たったディレクティブが 0 個**

   `*ngIf` は `<ng-template [ngIf]>` に書き直され、`templateAttrs` に `ngIf` が入ります。76 行目でその要素に当たったディレクティブが 1 つも無ければ、import し忘れと判断します。記録の 22.2.7 では、この 75 行目が新しい本家の b9f7c1fe827 で `getDirectivesOfNode` に置き換わっています（記号を全部作らずに済ませる速さの直しで、判定は同じです）。
3. **86 行目：組み込みの制御フローを勧める**

   文は「`@if` を使うか、NgIf か CommonModule を imports に入れて」です。26〜29 行目のとおり `ngSwitch` は `[ngSwitch]` と束縛で書くので一覧に無く、`[ngIf]` の束縛の書き方（記録の「比べる」）はこの検査の外です。

📄 `angular/packages/compiler-cli/src/ngtsc/typecheck/extended/checks/missing_structural_directive/index.ts` L21–35 （▶ の行: 24, 26, 29–30, 33–34）

```ts
21 │ /**
22 │  * The list of known control flow directives present in the `CommonModule`.
23 │  *
24 ▶  * If these control flow directives are missing they will be reported by a separate diagnostic.
25 │  */
26 ▶ export const KNOWN_CONTROL_FLOW_DIRECTIVES = new Set([
27 │   'ngIf',
28 │   'ngFor',
29 ▶   'ngForOf',
30 ▶   'ngForTrackBy',
31 │   'ngSwitchCase',
32 │   'ngSwitchDefault',
33 ▶   'ngIfThen',
34 ▶   'ngIfElse',
35 │ ]);
```

📄 `angular/packages/compiler-cli/src/ngtsc/typecheck/extended/checks/missing_structural_directive/index.ts` L62–92 （▶ の行: 69–70, 74–79, 81, 83）

```ts
62 │   override visitNode(
63 │     ctx: TemplateContext<ErrorCode.MISSING_STRUCTURAL_DIRECTIVE>,
64 │     component: ts.ClassDeclaration,
65 │     node: TmplAstNode | AST,
66 │   ): NgTemplateDiagnostic<ErrorCode.MISSING_STRUCTURAL_DIRECTIVE>[] {
67 │     if (!(node instanceof TmplAstTemplate)) return [];
68 │ 
69 ▶     const customStructuralDirective = node.templateAttrs.find(
70 ▶       (attr) => !KNOWN_CONTROL_FLOW_DIRECTIVES.has(attr.name),
71 │     );
72 │     if (!customStructuralDirective) return [];
73 │ 
74 ▶     const symbol = ctx.templateTypeChecker.getSymbolOfNode(node, component);
75 ▶     // Check if there's a directive that matches the structural directive we're checking.
76 ▶     // The structural directive *foo desugars to [foo], so we need to check if any
77 ▶     // directive's selector would match the attribute [foo].
78 ▶     const hasStructuralDirective = symbol?.directives.some((dir) =>
79 ▶       dir.selector?.includes(`[${customStructuralDirective.name}]`),
80 │     );
81 ▶     if (hasStructuralDirective) return [];
82 │ 
83 ▶     const sourceSpan = customStructuralDirective.keySpan || customStructuralDirective.sourceSpan;
84 │     const errorMessage = formatExtendedError(
85 │       ErrorCode.MISSING_STRUCTURAL_DIRECTIVE,
86 │       `A structural directive \`${customStructuralDirective.name}\` was used in the template ` +
87 │         `without a corresponding import in the component. ` +
88 │         `Make sure that the directive is included in the \`@Component.imports\` array of this component.`,
89 │     );
90 │ 
91 │     return [ctx.makeTemplateDiagnostic(sourceSpan, errorMessage)];
92 │   }
```

自分で作った構造ディレクティブの版です。24 行目のとおり、上の検査が扱う名前（`ngForOf`・`ngIfElse` など書き直しで生まれる名前も含む）は除き、69〜71 行目で残りの最初の属性を「構造ディレクティブの名前」とみなします。75〜80 行目は、当たったディレクティブの **selector の文字列**に `[appFor]` が含まれるかで確かめます。

この確かめ方は、ディレクティブが別の属性で当たっていると外れます。記録の「selector '\[appForOf\]' のディレクティブを \*appFor で」では、`*appFor="let x of items"` が `<ng-template [appForOf]>` に書き直され、ディレクティブはちゃんと当たって動くのに、selector に `[appFor]` の文字が無いので NG8116 が出ました（誤検出）。ngFor と同じ `[appFor][appForOf]` の selector なら出ません。

📄 `angular/packages/compiler-cli/src/ngtsc/typecheck/extended/checks/missing_ngforof_let/index.ts` L21–57 （▶ の行: 22, 33, 38, 41, 46, 55）

```ts
21 │ /**
22 ▶  * Ensures a user doesn't forget to omit `let` when using ngfor.
23 │  * Will return diagnostic information when `let` is missing.
24 │  */
25 │ class MissingNgForOfLetCheck extends TemplateCheckWithVisitor<ErrorCode.MISSING_NGFOROF_LET> {
26 │   override code = ErrorCode.MISSING_NGFOROF_LET as const;
27 │ 
28 │   override visitNode(
29 │     ctx: TemplateContext<ErrorCode.MISSING_NGFOROF_LET>,
30 │     component: ts.ClassDeclaration,
31 │     node: TmplAstNode | AST,
32 │   ): NgTemplateDiagnostic<ErrorCode.MISSING_NGFOROF_LET>[] {
33 ▶     const isTemplate = node instanceof TmplAstTemplate;
34 │     if (!(node instanceof TmplAstTemplate)) {
35 │       return [];
36 │     }
37 │ 
38 ▶     if (node.templateAttrs.length === 0) {
39 │       return [];
40 │     }
41 ▶     const attr = node.templateAttrs.find((x) => x.name === 'ngFor');
42 │     if (attr === undefined) {
43 │       return [];
44 │     }
45 │ 
46 ▶     if (node.variables.length > 0) {
47 │       return [];
48 │     }
49 │ 
50 │     const errorString = formatExtendedError(
51 │       ErrorCode.MISSING_NGFOROF_LET,
52 │       `Your ngFor is missing a value. Did you forget to add the \`let\` keyword?`,
53 │     );
54 │ 
55 ▶     const diagnostic = ctx.makeTemplateDiagnostic(attr.sourceSpan, errorString);
56 │     return [diagnostic];
57 │   }
```

`*ngFor="item of items"` は `let` が無いので変数が 0 個になります（46 行目）。下線は 55 行目の `ngFor` の属性の範囲で、記録では `ngFor="item ` まででした。22 行目のコメントの「forget to omit \`let\`」は意味が逆（let を書き忘れる）で、33 行目の `isTemplate` は使われていません。

## 4. 属性の書き方（NG8104・NG8106・NG8108）

📄 `angular/packages/compiler-cli/src/ngtsc/typecheck/extended/checks/text_attribute_not_binding/index.ts` L31–65 （▶ の行: 36, 39, 44, 46, 48, 51, 55–56, 58, 61, 63）

```ts
31 │   override visitNode(
32 │     ctx: TemplateContext<ErrorCode.TEXT_ATTRIBUTE_NOT_BINDING>,
33 │     component: ts.ClassDeclaration,
34 │     node: TmplAstNode | AST,
35 │   ): NgTemplateDiagnostic<ErrorCode.TEXT_ATTRIBUTE_NOT_BINDING>[] {
36 ▶     if (!(node instanceof TmplAstTextAttribute)) return [];
37 │ 
38 │     const name = node.name;
39 ▶     if (!name.startsWith('attr.') && !name.startsWith('style.') && !name.startsWith('class.')) {
40 │       return [];
41 │     }
42 │ 
43 │     let errorString: string;
44 ▶     if (name.startsWith('attr.')) {
45 │       const staticAttr = name.replace('attr.', '');
46 ▶       errorString = `Static attributes should be written without the 'attr.' prefix.`;
47 │       if (node.value) {
48 ▶         errorString += ` For example, ${staticAttr}="${node.value}".`;
49 │       }
50 │     } else {
51 ▶       const expectedKey = `[${name}]`;
52 │       const expectedValue =
53 │         // true/false are special cases because we don't want to convert them to strings but
54 │         // rather maintain the logical true/false when bound.
55 ▶         node.value === 'true' || node.value === 'false' ? node.value : `'${node.value}'`;
56 ▶       errorString = 'Attribute, style, and class bindings should be enclosed with square braces.';
57 │       if (node.value) {
58 ▶         errorString += ` For example, '${expectedKey}="${expectedValue}"'.`;
59 │       }
60 │ 
61 ▶       errorString = formatExtendedError(ErrorCode.TEXT_ATTRIBUTE_NOT_BINDING, errorString);
62 │     }
63 ▶     const diagnostic = ctx.makeTemplateDiagnostic(node.sourceSpan, errorString);
64 │     return [diagnostic];
65 │   }
```

`class.active="true"` は角括弧が無いので束縛ではなく、ただの文字の属性（`TmplAstTextAttribute`）になります。39 行目で名前が `attr.`・`style.`・`class.` で始まるものを拾います。55 行目、値が `true`・`false` なら引用符を付けない例を出します。ただし 61 行目の `formatExtendedError` は else の中にあるので、`attr.` の文（46〜49 行目）だけは「NG8104:」もリンクも付きません。記録の 2 つの場面で文の形が違うのはこのためです。

📄 `angular/packages/compiler-cli/src/ngtsc/typecheck/extended/checks/suffix_not_supported/index.ts` L21–50 （▶ の行: 21, 25, 43–44, 49）

```ts
21 ▶ const STYLE_SUFFIXES = ['px', '%', 'em'];
22 │ 
23 │ const SUFFIX_ERROR_MSG = formatExtendedError(
24 │   ErrorCode.SUFFIX_NOT_SUPPORTED,
25 ▶   `The ${STYLE_SUFFIXES.map((suffix) => `'.${suffix}'`).join(', ')} suffixes are only supported on style bindings`,
26 │ );
27 │ 
28 │ /**
29 │  * A check which detects when the `.px`, `.%`, and `.em` suffixes are used with an attribute
30 │  * binding. These suffixes are only available for style bindings.
31 │  */
32 │ class SuffixNotSupportedCheck extends TemplateCheckWithVisitor<ErrorCode.SUFFIX_NOT_SUPPORTED> {
33 │   override code = ErrorCode.SUFFIX_NOT_SUPPORTED as const;
34 │ 
35 │   override visitNode(
36 │     ctx: TemplateContext<ErrorCode.SUFFIX_NOT_SUPPORTED>,
37 │     component: ts.ClassDeclaration,
38 │     node: TmplAstNode | AST,
39 │   ): NgTemplateDiagnostic<ErrorCode.SUFFIX_NOT_SUPPORTED>[] {
40 │     if (!(node instanceof TmplAstBoundAttribute)) return [];
41 │ 
42 │     if (
43 ▶       node.type !== BindingType.Attribute ||
44 ▶       !STYLE_SUFFIXES.some((suffix) => node.name.endsWith(`.${suffix}`))
45 │     ) {
46 │       return [];
47 │     }
48 │ 
49 ▶     return [ctx.makeTemplateDiagnostic(node.keySpan, SUFFIX_ERROR_MSG)];
50 │   }
```

`.px`・`.%`・`.em` の単位は style の束縛だけのものです。43〜44 行目で `[attr.width.px]` のような attr の束縛だけを見ます。21 行目の一覧に `rem` や `vh` は無いので、`[attr.width.rem]` は知らせません。

📄 `angular/packages/compiler-cli/src/ngtsc/typecheck/extended/checks/skip_hydration_not_static/index.ts` L27–64 （▶ の行: 36, 39, 47, 49–52）

```ts
27 │ class NgSkipHydrationSpec extends TemplateCheckWithVisitor<ErrorCode.SKIP_HYDRATION_NOT_STATIC> {
28 │   override code = ErrorCode.SKIP_HYDRATION_NOT_STATIC as const;
29 │ 
30 │   override visitNode(
31 │     ctx: TemplateContext<ErrorCode.SKIP_HYDRATION_NOT_STATIC>,
32 │     component: ts.ClassDeclaration,
33 │     node: TmplAstNode | AST,
34 │   ): NgTemplateDiagnostic<ErrorCode.SKIP_HYDRATION_NOT_STATIC>[] {
35 │     /** Binding should always error */
36 ▶     if (node instanceof TmplAstBoundAttribute && node.name === NG_SKIP_HYDRATION_ATTR_NAME) {
37 │       const errorString = formatExtendedError(
38 │         ErrorCode.SKIP_HYDRATION_NOT_STATIC,
39 ▶         `ngSkipHydration should not be used as a binding`,
40 │       );
41 │ 
42 │       const diagnostic = ctx.makeTemplateDiagnostic(node.sourceSpan, errorString);
43 │       return [diagnostic];
44 │     }
45 │ 
46 │     /** No value, empty string or `"true"` are the only valid values */
47 ▶     const acceptedValues = ['true', '' /* empty string */];
48 │     if (
49 ▶       node instanceof TmplAstTextAttribute &&
50 ▶       node.name === NG_SKIP_HYDRATION_ATTR_NAME &&
51 ▶       !acceptedValues.includes(node.value) &&
52 ▶       node.value !== undefined
53 │     ) {
54 │       const errorString = formatExtendedError(
55 │         ErrorCode.SKIP_HYDRATION_NOT_STATIC,
56 │         `ngSkipHydration only accepts "true" or "" as value or no value at all. For example 'ngSkipHydration="true"' or 'ngSkipHydration'`,
57 │       );
58 │ 
59 │       const diagnostic = ctx.makeTemplateDiagnostic(node.sourceSpan, errorString);
60 │       return [diagnostic];
61 │     }
62 │ 
63 │     return [];
64 │   }
```

`ngSkipHydration` は、ハイドレーションを飛ばすことをサーバーとブラウザが同じ HTML で知るための印なので、静的でなければなりません。36 行目で束縛（`[ngSkipHydration]`）は必ず、49〜52 行目で値が `true`・空・無し以外の文字なら知らせます。記録の束縛の場面では、相手のコンポーネントにその入力が無いので DOM スキーマの NG8002 も同時に出ています。

`([value])` の括弧の順の誤り（NG8101）は[第 18 回](../typecheck/18-typecheck-extended.md)で読みました。記録にも入れています。

## 5. 使われない @let（NG8112）

📄 `angular/packages/compiler-cli/src/ngtsc/typecheck/extended/checks/unused_let_declaration/index.ts` L80–95 （▶ の行: 80–82, 84）

```ts
80 ▶   private getAnalysis(node: ts.ClassDeclaration): ClassAnalysis {
81 ▶     if (!this.analysis.has(node)) {
82 ▶       this.analysis.set(node, {allLetDeclarations: new Set(), usedLetDeclarations: new Set()});
83 │     }
84 ▶     return this.analysis.get(node)!;
85 │   }
86 │ }
87 │ 
88 │ export const factory: TemplateCheckFactory<
89 │   ErrorCode.UNUSED_LET_DECLARATION,
90 │   ExtendedTemplateDiagnosticName.UNUSED_LET_DECLARATION
91 │ > = {
92 │   code: ErrorCode.UNUSED_LET_DECLARATION,
93 │   name: ExtendedTemplateDiagnosticName.UNUSED_LET_DECLARATION,
94 │   create: () => new UnusedLetDeclarationCheck(),
95 │ };
```

この検査は 1 つのインスタンスでコンポーネントを次々に調べるので、宣言と使用の集合をコンポーネントごとの Map に入れ（80〜85 行目）、run の最後（57 行目）で空にします。宣言を集め、式の「指す先」（`getExpressionTarget`）が `@let` なら使われたとする本体は[@let の章](../letd/05-letd-typecheck.md)で読みました。

## 6. TCB のあとで歩く：TemplateSemanticsChecker

📄 `angular/packages/compiler-cli/src/ngtsc/typecheck/template_semantics/api/api.ts` L13–21 （▶ の行: 16, 20）

```ts
13 │ /**
14 │  * Interface to generate diagnostics related to the semantics of a component's template.
15 │  */
16 ▶ export interface TemplateSemanticsChecker {
17 │   /**
18 │    * Run `TemplateSemanticsChecker`s for a component and return the generated `ts.Diagnostic`s.
19 │    */
20 ▶   getDiagnosticsForComponent(component: ts.ClassDeclaration): TemplateDiagnostic[];
21 │ }
```

📄 `angular/packages/compiler-cli/src/ngtsc/typecheck/template_semantics/src/template_semantics_checker.ts` L69–79 （▶ の行: 71, 73–75）

```ts
69 │ 
70 │ /** Visitor that verifies the semantics of the expressions within a template. */
71 ▶ class ExpressionsSemanticsVisitor extends RecursiveAstVisitor {
72 │   constructor(
73 ▶     private templateTypeChecker: TemplateTypeChecker,
74 ▶     private component: ts.ClassDeclaration,
75 ▶     private diagnostics: TemplateDiagnostic[],
76 │   ) {
77 │     super();
78 │   }
79 │ 
```

📄 `angular/packages/compiler-cli/src/ngtsc/typecheck/template_semantics/src/template_semantics_checker.ts` L161–175 （▶ の行: 162, 165, 167–168, 173–174）

```ts
161 │ 
162 ▶   private shouldCheckForIllegalWrites(
163 │     ast: PropertyRead,
164 │     context: TmplAstNode,
165 ▶   ): context is TmplAstBoundEvent {
166 │     return (
167 ▶       context instanceof TmplAstBoundEvent &&
168 ▶       (ast.receiver instanceof ImplicitReceiver || ast.receiver instanceof ThisReceiver)
169 │     );
170 │   }
171 │ }
172 │ 
173 ▶ function unwrapAstWithSource(ast: AST): AST {
174 ▶   return ast instanceof ASTWithSource ? ast.ast : ast;
175 │ }
```

拡張診断と違って、この検査は設定で消せない**エラー**（NG8005、読み取りだけの変数への書き込み）を出します。走るのは拡張診断と同じく core/src/compiler.ts の後処理です （1281〜1299 行目、[第 17 回](../typecheck/17-typecheck-oob.md)の 5 節）。167〜168 行目、イベントの束縛の中で、受け手の無い名前（`item` や `this.item`）だけを調べます。`obj.item = 1` は見ません。173〜175 行目の `unwrapAstWithSource` は、双方向の束縛の式そのもの（一番上の名前）かを確かめるために使います（110 行目）。

- 記録の NG8005 は「NG998005」と出ています。138〜160 行目（[@let の章](../letd/05-letd-typecheck.md)で引用）が `ngErrorCode` を掛けた番号を `templateTypeChecker.makeTemplateDiagnostic`（checker.ts:899〜933）に渡し、そちらでもう一度掛けるためです（既知の食い違い）。
- 関連情報「'item' is declared here.」は、156 行目で `sourceFile: this.component.getSourceFile()` とファイルを決め、offset はテンプレートの中の位置です。記録の「templateUrl で」では、関連情報が `demo.ts:1:7` の ` {Co` を指しました。[第 5 回](05-tcx-oob.md)の oob.ts:261 と同じ形で、a46292af260 の直しから漏れています（新しい本家の 173 行目も同じ）。
- 記録の「@for の変数に代入」では、TCB の `const` への代入として TypeScript の TS2588 も同じ場所に出ます。

## 7. 誤検出を避ける工夫と、残る穴

| 検査 | 知らせない条件（工夫） | 記録で見た穴 |
| --- | --- | --- |
| NG8107 ?. | strictNullChecks が偽・any/unknown・添字の読み（noUncheckedIndexedAccess が偽） | — |
| NG8102 ?? | strictNullChecks が偽・any/unknown（22.2.7 では添字も） | 8576f161ae4 は添字を除かない |
| NG8114 | 括弧で包んだ ?? | — |
| NG8103 | NgModule のコンポーネント・ディレクティブが 1 つでも当たる | — |
| NG8116 | NgModule・既知の名前・selector に \[名前\] がある | 別の属性で当たると誤検出 |
| NG8105 | 変数が 1 つでもある | — |
| NG8104 | attr.・style.・class. で始まらない | attr. の文だけ形が違う |
| NG8106 | attr の束縛でない・3 つの単位以外 | rem・vh は見ない |
| NG8108 | 値が true・空・無し | — |
| NG8005（意味の検査） | 受け手のある名前・一番上でない名前・signal の変数 | 番号と関連情報の位置 |

## 8. デモ：出る例・出ない例

> **🧪 記録：@angular/compiler-cli 22.2.7 の拡張診断と意味の検査**
>
> 記録のスクリプト ch11.mjs が、場面ごとに `NgtscProgram`（`strictTemplates: true`、指定のあるものは設定を足して）を作り、ng build と同じ順で診断を集めました。組の名前が検査の名前です。共通部分 lib.mjs は[第 5 回](05-tcx-oob.md)に載せています。
>
> コンパイラの option（既定に足したもの）: `{}`
>
> ▶ [このデモはサイトで動かせます](https://angular-deep-dive-cyan.vercel.app/chapter/tcx-extended-rest)

📄 `記録のスクリプト ch11.mjs`

```js
// 第 11 回 tcx-extended-rest の記録。残りの拡張診断と TemplateSemanticsChecker に「出る例」「出ない例」を通した結果。
import { withProgram, allDiagnostics, writeData, SITE, scriptText } from './lib.mjs';

const H = `import {Component, Directive, Input, TemplateRef, ViewContainerRef, inject, signal, model} from '@angular/core';\nimport {NgFor} from '@angular/common';\n`;
const cmp = (tpl, body = '', extra = '', imports = '') => ({
  'demo.ts': H + extra + `
@Component({
  selector: 'app-demo',${imports ? `\n  imports: [${imports}],` : ''}
  template: \`
${tpl}
  \`,
})
export class Demo {
${body}
}
`,
});
const STRUCT = `@Directive({selector: '[appForOf]'})
export class AppForOf {
  @Input() appForOf: unknown[] = [];
  private tpl = inject(TemplateRef);
  private vcr = inject(ViewContainerRef);
}
`;
const CHILD = `@Component({selector: 'app-child', template: ''})
export class Child {
  value = model('');
}
`;

const DEFS = [
  ['optionalChainNotNullable', 'oc', '出る：user?.name（user は null にならない）', `<p>{{ user?.name }}</p>`, `  user = {name: 'a'};`],
  ['optionalChainNotNullable', 'ocCall', '出る：fn?.()', `<p>{{ fn?.() }}</p>`, `  fn = () => 1;`],
  ['optionalChainNotNullable', 'ocOk', '出ない：maybe?.name（null を含む）', `<p>{{ maybe?.name }}</p>`, `  maybe: {name: string} | null = null;`],
  ['optionalChainNotNullable', 'ocIdx', '出ない：list[0]?.name（noUncheckedIndexedAccess が偽）', `<p>{{ list[0]?.name }}</p>`, `  list = [{name: 'a'}];`],
  ['nullishCoalescingNotNullable', 'nc', "出る：name ?? 'x'", `<p>{{ name ?? 'x' }}</p>`, `  name = 'a';`],
  ['nullishCoalescingNotNullable', 'ncIdx', "出ない（22.2.7）：list[0] ?? 'x'", `<p>{{ list[0] ?? 'x' }}</p>`, `  list = ['a'];`],
  ['nullishCoalescingNotNullable', 'ncAny', "出ない：any ?? 'x'", `<p>{{ anything ?? 'x' }}</p>`, `  anything: any = 1;`],
  ['unparenthesizedNullishCoalescing', 'up', '出る：a ?? b || c', `<p>{{ a ?? b || c }}</p>`, `  a: boolean | null = null;\n  b = false;\n  c = true;`],
  ['unparenthesizedNullishCoalescing', 'upOk', '出ない：(a ?? b) || c', `<p>{{ (a ?? b) || c }}</p>`, `  a: boolean | null = null;\n  b = false;\n  c = true;`],
  ['missingControlFlowDirective', 'mcf', '出る：*ngIf（imports なし）', `<p *ngIf="flag">x</p>`, `  flag = true;`],
  ['missingControlFlowDirective', 'mcfBind', '比べる：[ngIf]（束縛の書き方）', `<ng-template [ngIf]="flag"><p>x</p></ng-template>`, `  flag = true;`],
  ['missingStructuralDirective', 'ms', '出る：*appTooltip（知らない構造ディレクティブ）', `<p *appTooltip="'hi'">x</p>`, ''],
  ['missingStructuralDirective', 'msSel', "出る（誤検出）：selector '[appForOf]' のディレクティブを *appFor で", `<p *appFor="let x of items">{{ x }}</p>`, `  items = [1];`, STRUCT, 'AppForOf'],
  ['missingNgForOfLet', 'nfl', '出る：*ngFor="item of items"', `<p *ngFor="item of items">x</p>`, `  items = [1];`, '', 'NgFor'],
  ['missingNgForOfLet', 'nflOk', '出ない：*ngFor="let item of items"', `<p *ngFor="let item of items">{{ item }}</p>`, `  items = [1];`, '', 'NgFor'],
  ['textAttributeNotBinding', 'ta', '出る：class.active="true"', `<p class.active="true">x</p>`, ''],
  ['textAttributeNotBinding', 'taAttr', '出る：attr.id="main"', `<p attr.id="main">x</p>`, ''],
  ['suffixNotSupported', 'sfx', '出る：[attr.width.px]="10"', `<div [attr.width.px]="10"></div>`, ''],
  ['suffixNotSupported', 'sfxOk', '出ない：[style.width.px]="10"', `<div [style.width.px]="10"></div>`, ''],
  ['skipHydrationNotStatic', 'sh', '出る：[ngSkipHydration]="flag"', `<app-child [ngSkipHydration]="flag"></app-child>`, `  flag = true;`, CHILD, 'Child'],
  ['skipHydrationNotStatic', 'shVal', '出る：ngSkipHydration="yes"', `<app-child ngSkipHydration="yes"></app-child>`, '', CHILD, 'Child'],
  ['invalidBananaInBox', 'bb', '出る：([value])="v"', `<app-child ([value])="v"></app-child>`, `  v = '';`, CHILD, 'Child'],
  ['unusedLetDeclaration', 'ul', '出る：@let を読まない', `@let total = 1 + 2;\n<p>x</p>`, ''],
  ['unusedLetDeclaration', 'ulOk', '出ない：@let を読む', `@let total = 1 + 2;\n<p>{{ total }}</p>`, ''],
  ['TemplateSemanticsChecker', 'semVar', '出る：@for の変数に代入', `@for (item of items; track $index) { <button (click)="item = 2">x</button> }`, `  items = [1];`],
  ['TemplateSemanticsChecker', 'semTwoWay', '出る：@let を [(value)] に', `@let name = 'a';\n<app-child [(value)]="name"></app-child>`, '', CHILD, 'Child'],
  ['TemplateSemanticsChecker', 'semSignalOk', '出ない：signal の @let を [(value)] に', `@let name = sig;\n<app-child [(value)]="name"></app-child>`, `  sig = signal('a');`, CHILD, 'Child'],
];

const scenes = [];
function push(group, key, label, files, ng = {}) {
  const r = withProgram(files, ng, ({ program, dir }) => ({ diagnostics: allDiagnostics(program, dir) }));
  scenes.push({ key, group, label, options: JSON.stringify(ng), files: Object.entries(files).map(([name, text]) => ({ name, text })), diagnostics: r.diagnostics });
  console.error(key, r.diagnostics.map((d) => d.code + ' ' + d.category + ' [' + d.span + '] ' + d.text.slice(0, 100) + (d.related ? ' REL ' + d.related.map((x) => x.file + ':' + x.pos + ' [' + x.span + ']').join(',') : '')).join(' | '));
}
for (const [group, key, label, tpl, body, extra, imports] of DEFS) push(group, key, label, cmp(tpl, body, extra ?? '', imports ?? ''));

// 外部テンプレートで TemplateSemanticsChecker の関連情報を見る
push('TemplateSemanticsChecker', 'semExt', '同じ @for の代入を templateUrl で', {
  'demo.ts': H + `
@Component({
  selector: 'app-demo',
  templateUrl: './demo.html',
})
export class Demo {
  items = [1];
}
`,
  'demo.html': `@for (item of items; track $index) {\n  <button (click)="item = 2">x</button>\n}\n`,
});
// noUncheckedIndexedAccess を真にしたとき
push('optionalChainNotNullable', 'ocIdxOn', '出ない：list[0]?.name（noUncheckedIndexedAccess: true）', cmp(`<p>{{ list[0]?.name }}</p>`, `  list = [{name: 'a'}];`), { noUncheckedIndexedAccess: true });
push('optionalChainNotNullable', 'ocLoose', '出ない：user?.name（strictNullChecks: false）', cmp(`<p>{{ user?.name }}</p>`, `  user = {name: 'a'};`), { strict: false, strictNullChecks: false });

if (process.argv[2] === 'write') {
  writeData(SITE + '/tcx-extended-rest.data.ts', { SCENES: scenes, RECORD_SCRIPT: scriptText('ch11.mjs') }, '第 11 回の記録（手元の記録のスクリプト ch11.mjs と共通部分 lib.mjs を走らせた出力）');
}

```

## テストと直し方

- 検査ごとの spec は extended/test/checks/&lt;名前&gt;/ にあり、`runInEachFileSystem` で 4 つのファイルシステムを回し、表で it を作る spec もあります。走った件数は下の出力のとおりで、たとえば missing\_control\_flow\_directive\_spec.ts は 4 つの it が 196 件に、optional\_chain\_not\_nullable\_spec.ts は 21 の it が 84 件になります。
- template\_semantics には自分の test フォルダーが無く、test/ngtsc/template\_typecheck\_spec.ts の書き込みの it（第 17 回で引用した :2199 など）が固めています。

📄 `ターミナル（../angular で実行）`

```
cd ../angular
pnpm bazel test \
  //packages/compiler-cli/src/ngtsc/typecheck/extended/test/checks/optional_chain_not_nullable:test \
  //packages/compiler-cli/src/ngtsc/typecheck/extended/test/checks/nullish_coalescing_not_nullable:test \
  //packages/compiler-cli/src/ngtsc/typecheck/extended/test/checks/unparenthesized_nullish_coalescing:test \
  //packages/compiler-cli/src/ngtsc/typecheck/extended/test/checks/missing_control_flow_directive:test \
  //packages/compiler-cli/src/ngtsc/typecheck/extended/test/checks/missing_structural_directive:test \
  //packages/compiler-cli/src/ngtsc/typecheck/extended/test/checks/missing_ngforof_let:test \
  //packages/compiler-cli/src/ngtsc/typecheck/extended/test/checks/text_attribute_not_binding:test \
  //packages/compiler-cli/src/ngtsc/typecheck/extended/test/checks/suffix_not_supported:test \
  //packages/compiler-cli/src/ngtsc/typecheck/extended/test/checks/skip_hydration_not_static:test \
  //packages/compiler-cli/src/ngtsc/typecheck/extended/test/checks/invalid_banana_in_box:test \
  //packages/compiler-cli/src/ngtsc/typecheck/extended/test/checks/unused_let_declaration:test \
  --nocache_test_results --test_output=all
```

📄 `出力（抜粋。2026-12-03 に実行）`

```
（16 の検査と typecheck/test をまとめて走らせたうちの、この章の 11）
.../checks/optional_chain_not_nullable:test          84 specs, 0 failures
.../checks/nullish_coalescing_not_nullable:test      72 specs, 0 failures
.../checks/unparenthesized_nullish_coalescing:test   24 specs, 0 failures
.../checks/missing_control_flow_directive:test      196 specs, 0 failures
.../checks/missing_structural_directive:test         52 specs, 0 failures
.../checks/missing_ngforof_let:test                  16 specs, 0 failures
.../checks/text_attribute_not_binding:test           20 specs, 0 failures
.../checks/suffix_not_supported:test                 28 specs, 0 failures
.../checks/skip_hydration_not_static:test            24 specs, 0 failures
.../checks/invalid_banana_in_box:test                24 specs, 0 failures
.../checks/unused_let_declaration:test               28 specs, 0 failures
Executed 18 out of 18 tests: 18 tests pass.
```

1. **NG8116 の誤検出なら**

   missing\_structural\_directive/index.ts:78〜80 の selector の文字列の検索をやめ、当たったディレクティブが 1 つでもあれば止める（NG8103 の 76 行目と同じ形）か、当たった理由の属性を確かめます。spec は missing\_structural\_directive\_spec.ts に「selector が \[appForOf\] だけのディレクティブ」の it を足します。
2. **関連情報の位置なら**

   template\_semantics\_checker.ts:156 を消します。spec は test/ngtsc/template\_typecheck\_spec.ts に templateUrl の場面を足します。
3. **NG8104 の文なら**

   text\_attribute\_not\_binding/index.ts の 61 行目を if・else の外へ出します。

## 聞かれそうな質問

**Q. user?.name に NG8107 が出るかどうかは、何で決まりますか。**

左の式の型の `getNonNullableType()` が同じ型かどうかです（optional\_chain\_not\_nullable/index.ts:75）。strictNullChecks が偽なら検査が作られず（110〜114 行目）、any・unknown・添字の読みは止めます（57・66 行目）。

**Q. \*ngIf の import し忘れと、自作の構造ディレクティブの import し忘れで、なぜ検査が 2 つあるのですか。**

前者は当たるディレクティブが 0 個かで分かり、組み込みの制御フローを勧める文を出せます（missing\_control\_flow\_directive）。後者は既知の名前を除いた残りで、selector に名前があるかを見ます（missing\_structural\_directive/index.ts:69〜80）。

**Q. class.active="true" はなぜ誤りではなく警告なのですか。**

文字の属性として正しく動くからです。束縛のつもりで書いた可能性が高いので、拡張診断で知らせます（text\_attribute\_not\_binding/index.ts:36〜41）。

**Q. テンプレート変数への代入は、拡張診断で消せますか。**

消せません。TemplateSemanticsChecker のエラー（NG8005）で、拡張診断の設定とは別です（template\_semantics\_checker.ts:145〜150）。

## 読み終えて

- どの検査も「拾う形を狭く決め、型や当たったディレクティブで止める」という同じ作りで、止める条件が誤検出を防いでいます。
- NG8116 は selector の文字列で確かめるので、別の属性で当たるディレクティブに誤検出します。
- ?? の検査は 8576f161ae4 と 22.2.7 で添字の扱いが違います。記録を読むときは版に注意します。
- TemplateSemanticsChecker は外部テンプレートで関連情報の位置がずれ、番号も NG998005 と出ます。

---

← 前: [拡張診断（1）：仕組みと、signal・関数の呼び忘れ・@defer の trigger](10-tcx-extended-signal-defer.md)  
次: [spec と issue を読む：TemplateTypeChecker と拡張診断を固めているもの](12-tcx-tests-issues.md) →
