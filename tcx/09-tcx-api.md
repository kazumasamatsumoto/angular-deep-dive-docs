[目次](../README.md) › [テンプレート型チェックの読み残し：TemplateTypeChecker・記号・帯域外の診断・拡張診断を行で埋める](README.md) › 第 9 回 / 全 12 回

# 型チェックの設定と API：TypeCheckingConfig と TemplateTypeChecker の約束

> compiler/src/typecheck/api.ts の TypeCheckingConfig（strictTemplates と個別の strict のオプションが展開される 26 の項目）、typecheck/api の api.ts（TypeCheckableDirectiveMeta・TypeCheckBlockMetadata・FullSourceMapping）・checker.ts（TemplateTypeChecker の各メソッドの約束と、実装とずれたコメント）・index.ts、OptimizeFor。

angular/angular · 読了 約 11 分 · 発展 · [サイトで読む（デモが動きます）](https://angular-deep-dive-cyan.vercel.app/chapter/tcx-api)

---

この章では、テンプレートの型チェックの「約束」の側を読みます。TCB の書き方を細かく決める設定 `TypeCheckingConfig` の全部の項目、TCB を作るための材料 `TypeCheckBlockMetadata`、そして言語サービスと ngc が頼る `TemplateTypeChecker` のインタフェースの、まだ引かれていないメソッドの約束と `OptimizeFor` です。最後に、strictTemplates と細かい strict の設定を切り替えて、本物の ngtsc が作った `TypeCheckingConfig` と、同じテンプレートに出た診断の違いを並べます。

読む対象は `packages/compiler-cli/src/ngtsc/typecheck/api/` の api.ts・checker.ts・index.ts と、設定の型がある `packages/compiler/src/typecheck/api.ts` です。公開のオプション（strictTemplates など）が `TypeCheckingConfig` に展開される手順（core/src/compiler.ts の `getTypeCheckingConfig`）と、strictTemplates が既定で真になった変更は[strictTemplates の章](../typecheck/02-typecheck-config.md)で読みました。ここでは展開の先の項目と、インタフェースの残りを読みます。

1. [1. TemplateTypeCheckerImpl の状態](01-tcx-checker-state.md)
2. [2. 診断を集めて返す](02-tcx-checker-diagnostics.md)
3. [3. スコープと import の候補](03-tcx-checker-scope.md)
4. [4. テンプレートの中を記号に直す](04-tcx-symbols.md)
5. [5. 帯域外（OOB）の診断](05-tcx-oob.md)
6. [6. TCB をどこに書くか](06-tcx-context.md)
7. [7. 補完の候補を出す](07-tcx-completion.md)
8. [8. TCB の小道具](08-tcx-tcb-utils.md)
9. **9. 型チェックの設定と API**（この章）
10. [10. 拡張診断（1）](10-tcx-extended-signal-defer.md)
11. [11. 拡張診断（2）](11-tcx-extended-rest.md)
12. [12. spec と issue](12-tcx-tests-issues.md)

> [!WARNING]
> **ハマりどころ**
>
> 引用は ../angular（8576f161ae4、22.2.0-next.7）の行です。DEMO の記録は npm の `@angular/compiler-cli` 22.2.7 を Node で動かしたものです。22.2.7 の `TypeCheckingConfig` は 8576f161ae4 と 2 つ違います。`checkQueries` が無く（新しい本家の 516170741d3「cleanup complier flags」を 22.2 系に入れた 82a930db400）、`checkUnclaimedEventNames`（312e1d80890、v22.2.0 から）があります。新しい本家にはさらに `checkUnknownElements`（91b8391b3d3）が足されています。typecheck/api の 3 つのファイルは、8576f161ae4 から新しい本家（74961c66242）までに変わっていません。

## 1. TypeCheckingConfig：TCB の書き方を決める 26 の項目

`TypeCheckingConfig` は ngtsc から `@angular/compiler` に移り（TCB を書く処理がそちらに移ったため）、`TemplateTypeCheckerImpl` のコンストラクタ（[第 1 回](01-tcx-checker-state.md)の 297 行目）と `SymbolBuilder` がこれを受け取ります。

📄 `angular/packages/compiler/src/typecheck/api.ts` L166–202 （▶ の行: 166, 170, 175, 180, 185, 190, 196, 201）

```ts
166 ▶ export interface TypeCheckingConfig {
167 │   /**
168 │    * Whether to check the left-hand side type of binding operations.
169 │    */
170 ▶   checkTypeOfInputBindings: boolean;
171 │ 
172 │   /**
173 │    * Whether to honor the access modifiers on input bindings for the component/directive.
174 │    */
175 ▶   honorAccessModifiersForInputBindings: boolean;
176 │ 
177 │   /**
178 │    * Whether to use strict null types for input bindings for directives.
179 │    */
180 ▶   strictNullInputBindings: boolean;
181 │ 
182 │   /**
183 │    * Whether to check text attributes that happen to be consumed by a directive or component.
184 │    */
185 ▶   checkTypeOfAttributes: boolean;
186 │ 
187 │   /**
188 │    * Whether to check the left-hand side type of binding operations to DOM properties.
189 │    */
190 ▶   checkTypeOfDomBindings: boolean;
191 │ 
192 │   /**
193 │    * Whether to infer the type of the `$event` variable in event bindings for directive outputs or
194 │    * animation events.
195 │    */
196 ▶   checkTypeOfOutputEvents: boolean;
197 │ 
198 │   /**
199 │    * Whether to infer the type of the `$event` variable in event bindings for animations.
200 │    */
201 ▶   checkTypeOfAnimationEvents: boolean;
202 │ 
```

📄 `angular/packages/compiler/src/typecheck/api.ts` L203–237 （▶ の行: 206, 211, 216, 221, 226, 231, 236）

```ts
203 │   /**
204 │    * Whether to infer the type of the `$event` variable in event bindings to DOM events.
205 │    */
206 ▶   checkTypeOfDomEvents: boolean;
207 │ 
208 │   /**
209 │    * Whether to infer the type of local references to DOM elements.
210 │    */
211 ▶   checkTypeOfDomReferences: boolean;
212 │ 
213 │   /**
214 │    * Whether to infer the type of local references.
215 │    */
216 ▶   checkTypeOfNonDomReferences: boolean;
217 │ 
218 │   /**
219 │    * Whether to adjust the output of the TCB to ensure compatibility with the `TemplateTypeChecker`.
220 │    */
221 ▶   enableTemplateTypeChecker: boolean;
222 │ 
223 │   /**
224 │    * Whether to include type information from pipes in the type-checking operation.
225 │    */
226 ▶   checkTypeOfPipes: boolean;
227 │ 
228 │   /**
229 │    * Whether to narrow the types of template contexts.
230 │    */
231 ▶   applyTemplateContextGuards: boolean;
232 │ 
233 │   /**
234 │    * Whether to use a strict type for null-safe navigation operations.
235 │    */
236 ▶   strictSafeNavigationTypes: boolean;
237 │ 
```

📄 `angular/packages/compiler/src/typecheck/api.ts` L238–256 （▶ の行: 241, 247, 252）

```ts
238 │   /**
239 │    * Whether to descend into template bodies and check any bindings there.
240 │    */
241 ▶   checkTemplateBodies: boolean;
242 │ 
243 │   /**
244 │    * Whether to always apply DOM schema checks in template bodies, independently of the
245 │    * `checkTemplateBodies` setting.
246 │    */
247 ▶   alwaysCheckSchemaInTemplateBodies: boolean;
248 │ 
249 │   /**
250 │    * Whether to check resolvable queries.
251 │    */
252 ▶   checkQueries: false;
253 │ 
254 │   /**
255 │    * Whether to check if control flow syntax will prevent a node from being projected.
256 │    */
```

📄 `angular/packages/compiler/src/typecheck/api.ts` L260–293 （▶ の行: 262, 267, 272, 277, 282, 287, 292）

```ts
260 │    * Whether to check if `@Component.imports` contains unused symbols.
261 │    */
262 ▶   unusedStandaloneImports: 'error' | 'warning' | 'suppress';
263 │ 
264 │   /**
265 │    * Whether to use any generic types of the context component.
266 │    */
267 ▶   useContextGenericType: boolean;
268 │ 
269 │   /**
270 │    * Whether or not to infer types for object and array literals in the template.
271 │    */
272 ▶   strictLiteralTypes: boolean;
273 │ 
274 │   /**
275 │    * Whether to use inline type constructors.
276 │    */
277 ▶   useInlineTypeConstructors: boolean;
278 │ 
279 │   /**
280 │    * Whether the type of two-way bindings should be widened to allow `WritableSignal`.
281 │    */
282 ▶   allowSignalsInTwoWayBindings: boolean;
283 │ 
284 │   /**
285 │    * Whether the type of DOM events should be asserted with '@angular/core' 'ɵassertType'.
286 │    */
287 ▶   allowDomEventAssertion: boolean;
288 │ 
289 │   /**
290 │    * Whether to descend into the bodies of control flow blocks (`@if`, `@switch` and `@for`).
291 │    */
292 ▶   checkControlFlowBodies: boolean;
293 │ }
```

| 項目（行） | 何を決めるか | 変える公開のオプション |
| --- | --- | --- |
| `checkTypeOfInputBindings`（170） | 入力への代入を型チェックするか（偽なら右辺を `any` に） | strictInputTypes（`applyTemplateContextGuards` も一緒に） |
| `honorAccessModifiersForInputBindings`（175） | private・protected・readonly の入力への代入をエラーにするか | strictInputAccessModifiers（strictTemplates でも既定は偽） |
| `strictNullInputBindings`（180） | 入力の型の `null`・`undefined` を厳しく見るか | strictNullInputTypes |
| `checkTypeOfAttributes`（185） | `count="3"` の文字列の属性が入力に入るときも型チェックするか | strictAttributeTypes |
| `checkTypeOfDomBindings`（190） | DOM のプロパティへの束縛の型 | なし（いつも偽） |
| `checkTypeOfOutputEvents`・`…AnimationEvents`（196・201） | ディレクティブの出力とアニメーションの `$event` の型 | strictOutputEventTypes（2 つ一緒に） |
| `checkTypeOfDomEvents`（206） | DOM のイベントの `$event` の型 | strictDomEventTypes |
| `checkTypeOfDomReferences`・`…NonDomReferences`（211・216） | `#ref` の型（偽なら `any`） | strictDomLocalRefTypes（DOM の分だけ） |
| `enableTemplateTypeChecker`（221） | 言語サービスのための TCB の形（補完の `this.` など） | なし（NgCompiler の作り方で決まる） |
| `checkTypeOfPipes`・`applyTemplateContextGuards`・`strictSafeNavigationTypes`（226・231・236） | pipe の型、構造ディレクティブのガード、`a?.b` の型 | —・strictInputTypes・strictSafeNavigationTypes |
| `checkTemplateBodies`・`alwaysCheckSchemaInTemplateBodies`（241・247） | `<ng-template>` の中を型チェックするか、中の DOM のスキーマの検査だけはするか | strictTemplates |
| `useContextGenericType`・`strictLiteralTypes`（267・272） | ジェネリックなコンポーネントの型引数、オブジェクトと配列のリテラルの型 | strictContextGenerics・strictLiteralTypes |
| `useInlineTypeConstructors`・`allowSignalsInTwoWayBindings`・`allowDomEventAssertion`（277・282・287） | inline の型コンストラクタ、双方向の束縛の signal、DOM のイベントの型の確かめ | なし（ProgramDriver と `@angular/core` の版で決まる） |
| `checkControlFlowBodies`（292） | `@if`・`@switch`・`@for` の中を型チェックするか | strictTemplates |

252 行目の `checkQueries` は型が `false` そのもので、真にする道がありません（22.2.7 と新しい本家では消えています）。254〜262 行目の 2 つの診断の重さの項目は[使った依存だけの章](../standalone/04-standalone-used-only.md)で引用しました。右の列の「変える公開のオプション」は、core/src/compiler.ts の `getTypeCheckingConfig` の 1161〜1195 行目（[strictTemplates の章](../typecheck/02-typecheck-config.md)）が、strictTemplates で決めた土台の上に、書かれた個別の値だけを上書きする対応です。

## 2. TCB を作る材料と、位置の対応：api/api.ts

📄 `angular/packages/compiler-cli/src/ngtsc/typecheck/api/api.ts` L24–41 （▶ の行: 28–31, 33–35, 37–40）

```ts
24 │ /**
25 │  * Extension of `DirectiveMeta` that includes additional information required to type-check the
26 │  * usage of a particular directive.
27 │  */
28 ▶ export interface TypeCheckableDirectiveMeta extends DirectiveMeta, DirectiveTypeCheckMeta {
29 ▶   ref: Reference<ClassDeclaration>;
30 ▶   queries: string[];
31 ▶   inputs: ClassPropertyMapping<InputMapping>;
32 │   outputs: ClassPropertyMapping;
33 ▶   isStandalone: boolean;
34 ▶   isSignal: boolean;
35 ▶   hostDirectives: HostDirectiveMeta[] | null;
36 │   decorator: ts.Decorator | null;
37 ▶   isExplicitlyDeferred: boolean;
38 ▶   deferredBlocks?: Set<string> | null;
39 ▶   imports: Reference<ClassDeclaration>[] | null;
40 ▶   rawImports: ts.Expression | null;
41 │ }
```

TCB を書くときのディレクティブの情報 `TypeCheckableDirectiveMeta` は、28 行目のとおり、テンプレートの照合に使う `DirectiveMeta`（selector・入出力の名前）と、型チェックのための `DirectiveTypeCheckMeta`（ガードや型引数、`ngAcceptInputType`）を合わせ、29〜40 行目でクラスへの参照・signal か・ホストディレクティブ・`@defer` の中だけで使うか・imports などを足したものです。

📄 `angular/packages/compiler-cli/src/ngtsc/typecheck/api/api.ts` L64–100 （▶ の行: 68, 74, 79, 84, 89, 94, 99）

```ts
 64 │ /**
 65 │  * Metadata required in addition to a component class in order to generate a type check block (TCB)
 66 │  * for that component.
 67 │  */
 68 ▶ export interface TypeCheckBlockMetadata {
 69 │   /**
 70 │    * A unique identifier for the class which gave rise to this TCB.
 71 │    *
 72 │    * This can be used to map errors back to the `ts.ClassDeclaration` for the directive.
 73 │    */
 74 ▶   id: TypeCheckId;
 75 │ 
 76 │   /**
 77 │    * Semantic information about the template of the component.
 78 │    */
 79 ▶   boundTarget: BoundTarget<TypeCheckableDirectiveMeta>;
 80 │ 
 81 │   /*
 82 │    * Pipes used in the template of the component.
 83 │    */
 84 ▶   pipes: Map<string, PipeMeta> | null;
 85 │ 
 86 │   /**
 87 │    * Schemas that apply to this template.
 88 │    */
 89 ▶   schemas: SchemaMetadata[];
 90 │ 
 91 │   /*
 92 │    * A boolean indicating whether the component is standalone.
 93 │    */
 94 ▶   isStandalone: boolean;
 95 │ 
 96 │   /**
 97 │    * A boolean indicating whether the component preserves whitespaces in its template.
 98 │    */
 99 ▶   preserveWhitespaces: boolean;
100 │ }
```

1 つのコンポーネントの TCB を作る材料は、74 行目の id（`tcb1` など）、79 行目の `BoundTarget`（テンプレートのどこに何が当たるか）、84 行目の pipe の表、89 行目のスキーマ、94 行目の standalone か、99 行目の空白を残すかです。この形は ts の AST を含むので、TCB を書く `@angular/compiler` に渡す前に tcb\_adapter.ts の `adaptTypeCheckBlockMetadata` が、AST を持たない形に直します（[第 6 回](06-tcx-context.md)）。

📄 `angular/packages/compiler-cli/src/ngtsc/typecheck/api/api.ts` L143–163 （▶ の行: 146–148, 155–158, 161–162）

```ts
143 │ /**
144 │  * A mapping of a TCB template id to a span in the corresponding source code.
145 │  */
146 ▶ export interface SourceLocation {
147 ▶   id: TypeCheckId;
148 ▶   span: AbsoluteSourceSpan;
149 │ }
150 │ 
151 │ /**
152 │  * A representation of all a node's type checking information we know. Useful for producing
153 │  * diagnostics based on a TCB node or generally mapping from a TCB node back to a template location.
154 │  */
155 ▶ export interface FullSourceMapping {
156 ▶   sourceLocation: SourceLocation;
157 ▶   sourceMapping: SourceMapping;
158 ▶   span: ParseSourceSpan;
159 │ }
160 │ 
161 ▶ export interface GetPotentialAngularMetaOptions {
162 ▶   includeExternalModule: boolean;
163 │ }
```

📄 `angular/packages/compiler-cli/src/ngtsc/typecheck/api/index.ts` L1–14 （▶ の行: 9–14）

```ts
 1 │ /**
 2 │  * @license
 3 │  * Copyright Google LLC All Rights Reserved.
 4 │  *
 5 │  * Use of this source code is governed by an MIT-style license that can be
 6 │  * found in the LICENSE file at https://angular.dev/license
 7 │  */
 8 │ 
 9 ▶ export * from './api';
10 ▶ export * from './checker';
11 ▶ export * from './completion';
12 ▶ export * from './context';
13 ▶ export * from './scope';
14 ▶ export * from './symbols';
```

146〜149 行目の `SourceLocation` は「TCB の id と、テンプレートの中の範囲」、155〜159 行目の `FullSourceMapping` はそれにテンプレートの元（direct・indirect・external）と `ParseSourceSpan` を足したもので、`getSourceMappingAtTcbLocation`（3 節）の戻り値です。161〜163 行目の `GetPotentialAngularMetaOptions` は[第 3 回](03-tcx-checker-scope.md)の `includeExternalModule` です。index.ts は 6 つのファイルを全部再 export するだけです。

## 3. TemplateTypeChecker の約束（1）：TCB と診断

インタフェースの冒頭（60〜77 行目）と、記号・補完の 162〜214 行目は[TemplateTypeChecker の章](../typecheck/19-typecheck-template-type-checker.md)で引用しました。残りのメソッドの約束を、実装（checker.ts）と並べて読みます。

📄 `angular/packages/compiler-cli/src/ngtsc/typecheck/api/checker.ts` L78–112 （▶ の行: 82, 87–88, 90–91, 93–99, 101, 104–106, 108）

```ts
 78 │ 
 79 │   /**
 80 │    * Retrieve the host element of the given directive.
 81 │    */
 82 ▶   getHostElement(
 83 │     directive: ts.ClassDeclaration,
 84 │     optimizeFor?: OptimizeFor,
 85 │   ): TmplAstHostElement | null;
 86 │ 
 87 ▶   /**
 88 ▶    * Get all `ts.Diagnostic`s currently available for the given `ts.SourceFile`.
 89 │    *
 90 ▶    * This method will fail (throw) if there are components within the `ts.SourceFile` that do not
 91 ▶    * have TCBs available.
 92 │    *
 93 ▶    * Generating a template type-checking program is expensive, and in some workflows (e.g. checking
 94 ▶    * an entire program before emit), it should ideally only be done once. The `optimizeFor` flag
 95 ▶    * allows the caller to hint to `getDiagnosticsForFile` (which internally will create a template
 96 ▶    * type-checking program if needed) whether the caller is interested in just the results of the
 97 ▶    * single file, or whether they plan to query about other files in the program. Based on this
 98 ▶    * flag, `getDiagnosticsForFile` will determine how much of the user's program to prepare for
 99 ▶    * checking as part of the template type-checking program it creates.
100 │    */
101 ▶   getDiagnosticsForFile(sf: ts.SourceFile, optimizeFor: OptimizeFor): ts.Diagnostic[];
102 │ 
103 │   /**
104 ▶    * Gets suggestion diagnostics for the given `ts.SourceFile`. These diagnostics tend to
105 ▶    * proactively suggest deprecated, as opposed to diagnostics that indicate
106 ▶    * potentially incorrect runtime behavior.
107 │    */
108 ▶   getSuggestionDiagnosticsForFile(
109 │     sf: ts.SourceFile,
110 │     tsLs: ts.LanguageService,
111 │     optimizeFor: OptimizeFor,
112 │   ): ts.DiagnosticWithLocation[];
```

90〜91 行目は「TCB のまだ無いコンポーネントがファイルにあると、このメソッドは失敗する（例外を投げる）」と書きます。けれども実装（checker.ts:657〜665、[型チェックの全体像の章](../typecheck/01-typecheck-overview.md)で引用）は、先に `ensureAllShimsForAllFiles` か `ensureAllShimsForOneFile` で TCB を作るので、投げません。2020-07 の 16c7441c2fe（#38105「introduce the TemplateTypeChecker abstraction」）でこのコメントが書かれたときから、実装は先に `ensureAllShimsForAllFiles` を呼んでいました（`git show 16c7441c2fe:packages/compiler-cli/src/ngtsc/typecheck/src/checker.ts` の 44〜45 行目）。93〜99 行目の `optimizeFor` の説明は 5 節の `OptimizeFor` と同じ話です。

📄 `angular/packages/compiler-cli/src/ngtsc/typecheck/api/checker.ts` L113–139 （▶ の行: 114–115, 118, 121, 123, 125, 133, 135）

```ts
113 │ 
114 ▶   /**
115 ▶    * Given a `shim` and position within the file, returns information for mapping back to a source
116 │    * location.
117 │    */
118 ▶   getSourceMappingAtTcbLocation(tcbLocation: TcbLocation): FullSourceMapping | null;
119 │ 
120 │   /**
121 ▶    * Get all `ts.Diagnostic`s currently available that pertain to the given component.
122 │    *
123 ▶    * This method always runs in `OptimizeFor.SingleFile` mode.
124 │    */
125 ▶   getDiagnosticsForComponent(component: ts.ClassDeclaration): ts.Diagnostic[];
126 │ 
127 │   /**
128 │    * Gets suggestion diagnostics for the given component. These diagnostics tend to
129 │    * proactively suggest deprecated, as opposed to diagnostics that indicate
130 │    * potentially incorrect runtime behavior.
131 │    *
132 │    *
133 ▶    * This method always runs in `OptimizeFor.SingleFile` mode.
134 │    */
135 ▶   getSuggestionDiagnosticsForComponent(
136 │     component: ts.ClassDeclaration,
137 │     tsLs: ts.LanguageService,
138 │   ): ts.DiagnosticWithLocation[];
139 │ 
```

📄 `angular/packages/compiler-cli/src/ngtsc/typecheck/api/checker.ts` L140–161 （▶ の行: 141–143, 145, 148–149, 151, 156, 158, 160）

```ts
140 │   /**
141 ▶    * Ensures shims for the whole program are generated. This type of operation would be required by
142 ▶    * operations like "find references" and "refactor/rename" because references may appear in type
143 ▶    * check blocks generated from templates anywhere in the program.
144 │    */
145 ▶   generateAllTypeCheckBlocks(): void;
146 │ 
147 │   /**
148 ▶    * Returns `true` if the given file is in the record of known shims generated by the compiler,
149 ▶    * `false` if we cannot find the file in the shim records.
150 │    */
151 ▶   isTrackedTypeCheckFile(filePath: AbsoluteFsPath): boolean;
152 │ 
153 │   /**
154 │    * Retrieve the top-level node representing the TCB for the given component.
155 │    *
156 ▶    * This can return `null` if there is no TCB available for the component.
157 │    *
158 ▶    * This method always runs in `OptimizeFor.SingleFile` mode.
159 │    */
160 ▶   getTypeCheckBlock(component: ts.ClassDeclaration): ts.Node | null;
161 │ 
```

- **123・133 行目**：コンポーネントの単位の診断と提案は、いつも `SingleFile` で動きます（[第 2 回](02-tcx-checker-diagnostics.md)の 743・795 行目の `ensureShimForComponent`）。
- **141〜145 行目**：全部の TCB を作る理由は「参照の検索」と「名前の変更」で、参照がどのテンプレートの TCB にあるか分からないからです。
- **148〜151 行目**：`isTrackedTypeCheckFile` は、言語サービスが「このファイルは Angular の作った shim か」を判定するのに使います（実装は[第 1 回](01-tcx-checker-state.md)の 547〜549 行目）。
- **156〜160 行目**：`getTypeCheckBlock` は TCB の関数の `ts.Node` を返し、無ければ `null`。言語サービスの「TCB を見る」コマンドと、[第 4 回](04-tcx-symbols.md)・[第 7 回](07-tcx-completion.md)の DEMO の TCB の全体はこれで取りました。

## 4. 約束（2）：補完・スコープ・メタデータ・テンプレートの情報

📄 `angular/packages/compiler-cli/src/ngtsc/typecheck/api/checker.ts` L215–249 （▶ の行: 220, 230, 239, 248）

```ts
215 │ 
216 │   /**
217 │    * For the given expression node, retrieve a `TcbLocation` that can be used to perform
218 │    * autocompletion at that point in the expression, if such a location exists.
219 │    */
220 ▶   getExpressionCompletionLocation(
221 │     expr: PropertyRead | SafePropertyRead,
222 │     component: ts.ClassDeclaration,
223 │   ): TcbLocation | null;
224 │ 
225 │   /**
226 │    * For the given node represents a `LiteralPrimitive`(the `TextAttribute` represents a string
227 │    * literal), retrieve a `TcbLocation` that can be used to perform autocompletion at that point in
228 │    * the node, if such a location exists.
229 │    */
230 ▶   getLiteralCompletionLocation(
231 │     strNode: LiteralPrimitive | TmplAstTextAttribute,
232 │     component: ts.ClassDeclaration,
233 │   ): TcbLocation | null;
234 │ 
235 │   /**
236 │    * Get basic metadata on the directives which are in scope or can be imported for the given
237 │    * component.
238 │    */
239 ▶   getPotentialTemplateDirectives(
240 │     component: ts.ClassDeclaration,
241 │     tsLs: ts.LanguageService,
242 │     options: GetPotentialAngularMetaOptions,
243 │   ): PotentialDirective[];
244 │ 
245 │   /**
246 │    * Get basic metadata on the pipes which are in scope or can be imported for the given component.
247 │    */
248 ▶   getPotentialPipes(component: ts.ClassDeclaration): PotentialPipe[];
249 │ 
```

📄 `angular/packages/compiler-cli/src/ngtsc/typecheck/api/checker.ts` L250–288 （▶ の行: 251–253, 255, 262, 265–266, 268, 273, 282, 286）

```ts
250 │   /**
251 ▶    * Retrieve a `Map` of potential template element tags, to either the `PotentialDirective` that
252 ▶    * declares them (if the tag is from a directive/component), or `null` if the tag originates from
253 ▶    * the DOM schema.
254 │    */
255 ▶   getPotentialElementTags(
256 │     component: ts.ClassDeclaration,
257 │     tsLs: ts.LanguageService,
258 │     options: GetPotentialAngularMetaOptions,
259 │   ): Map<string, PotentialDirective | null>;
260 │ 
261 │   /**
262 ▶    * Retrieve a `Map` of potential template element tags that includes in the current component's file
263 │    * scope, or in the component's NgModule scope.
264 │    *
265 ▶    * The different with the `getPotentialElementTags` is that the directives in the map do not need
266 ▶    * to update the import statement.
267 │    */
268 ▶   getElementsInFileScope(component: ts.ClassDeclaration): Map<string, PotentialDirective | null>;
269 │ 
270 │   /**
271 │    * Get the scope data for a directive.
272 │    */
273 ▶   getDirectiveScopeData(
274 │     component: ts.ClassDeclaration,
275 │     isInScope: boolean,
276 │     tsCompletionEntryInfo: TsCompletionEntryInfo | null,
277 │   ): PotentialDirective | null;
278 │ 
279 │   /**
280 │    * In the context of an Angular trait, generate potential imports for a directive.
281 │    */
282 ▶   getPotentialImportsFor(
283 │     toImport: Reference<ClassDeclaration>,
284 │     inContext: ts.Node,
285 │     importMode: PotentialImportMode,
286 ▶     potentialDirectiveModuleSpecifierResolver?: PotentialDirectiveModuleSpecifierResolver,
287 │   ): ReadonlyArray<PotentialImport>;
288 │ 
```

補完の位置（220・230 行目）は[第 7 回](07-tcx-completion.md)、使える候補と import の候補（239〜287 行目）は[第 3 回](03-tcx-checker-scope.md)で実装を読みました。251〜253 行目の約束どおり、要素のタグの表は「ディレクティブのものなら `PotentialDirective`、DOM のスキーマのものなら `null`」で、265〜266 行目の `getElementsInFileScope` は「import 文を変えずに使えるもの」です。

📄 `angular/packages/compiler-cli/src/ngtsc/typecheck/api/checker.ts` L289–328 （▶ の行: 290–291, 293, 296–297, 299, 304–306, 308, 313, 318, 323, 328）

```ts
289 │   /**
290 ▶    * Get the primary decorator for an Angular class (such as @Component). This does not work for
291 ▶    * `@Injectable`.
292 │    */
293 ▶   getPrimaryAngularDecorator(target: ts.ClassDeclaration): ts.Decorator | null;
294 │ 
295 │   /**
296 ▶    * Get the class of the NgModule that owns this Angular trait. If the result is `null`, that
297 ▶    * probably means the provided component is standalone.
298 │    */
299 ▶   getOwningNgModule(component: ts.ClassDeclaration): ts.ClassDeclaration | null;
300 │ 
301 │   /**
302 │    * Retrieve any potential DOM bindings for the given element.
303 │    *
304 ▶    * This returns an array of objects which list both the attribute and property names of each
305 ▶    * binding, which are usually identical but can vary if the HTML attribute name is for example a
306 ▶    * reserved keyword in JS, like the `for` attribute which corresponds to the `htmlFor` property.
307 │    */
308 ▶   getPotentialDomBindings(tagName: string): {attribute: string; property: string}[];
309 │ 
310 │   /**
311 │    * Retrieve any potential DOM events.
312 │    */
313 ▶   getPotentialDomEvents(tagName: string): string[];
314 │ 
315 │   /**
316 │    * Retrieve the type checking engine's metadata for the given directive class, if available.
317 │    */
318 ▶   getDirectiveMetadata(dir: ts.ClassDeclaration): TypeCheckableDirectiveMeta | null;
319 │ 
320 │   /**
321 │    * Retrieve the type checking engine's metadata for the given NgModule class, if available.
322 │    */
323 ▶   getNgModuleMetadata(module: ts.ClassDeclaration): NgModuleMeta | null;
324 │ 
325 │   /**
326 │    * Retrieve the type checking engine's metadata for the given pipe class, if available.
327 │    */
328 ▶   getPipeMetadata(pipe: ts.ClassDeclaration): PipeMeta | null;
```

📄 `angular/packages/compiler-cli/src/ngtsc/typecheck/api/checker.ts` L329–367 （▶ の行: 333, 341, 349, 354, 357–358, 360, 363–364, 366）

```ts
329 │ 
330 │   /**
331 │    * Gets the directives that apply to the given template node in a component's template.
332 │    */
333 ▶   getDirectivesOfNode(
334 │     component: ts.ClassDeclaration,
335 │     node: TmplAstElement | TmplAstTemplate,
336 │   ): TypeCheckableDirectiveMeta[] | null;
337 │ 
338 │   /**
339 │    * Gets the foreign component that matched the given template element.
340 │    */
341 ▶   getForeignComponent(
342 │     component: ts.ClassDeclaration,
343 │     element: TmplAstElement,
344 │   ): ForeignComponentMeta | null;
345 │ 
346 │   /**
347 │    * Gets the directives that have been used in a component's template.
348 │    */
349 ▶   getUsedDirectives(component: ts.ClassDeclaration): TypeCheckableDirectiveMeta[] | null;
350 │ 
351 │   /**
352 │    * Gets the pipes that have been used in a component's template.
353 │    */
354 ▶   getUsedPipes(component: ts.ClassDeclaration): string[] | null;
355 │ 
356 │   /**
357 ▶    * Reset the `TemplateTypeChecker`'s state for the given class, so that it will be recomputed on
358 ▶    * the next request.
359 │    */
360 ▶   invalidateClass(clazz: ts.ClassDeclaration): void;
361 │ 
362 │   /**
363 ▶    * Gets the target of a template expression, if possible.
364 ▶    * See `BoundTarget.getExpressionTarget` for more information.
365 │    */
366 ▶   getExpressionTarget(expression: AST, clazz: ts.ClassDeclaration): TemplateEntity | null;
367 │ 
```

- **290〜291 行目**：`getPrimaryAngularDecorator` は `@Injectable` には使えません。実装は Directive・Pipe・NgModule のメタデータしか引かないからです（[第 3 回](03-tcx-checker-scope.md)の 1533〜1546 行目）。
- **296〜297 行目**：`getOwningNgModule` が `null` なら「おそらく standalone」とコメントは書きます。実装は standalone なら `null`、そうでなくてもスコープが NgModule でなければ `null` です（同 1551〜1571 行目）。
- **304〜306 行目**：DOM の束縛の候補は、属性の名前とプロパティの名前の組で返ります（`for` と `htmlFor` のように違うことがある）。
- **333〜354 行目**：節点に当たったディレクティブ・foreign コンポーネント・テンプレートで使われたディレクティブと pipe は、`BoundTarget` に尋ねた結果をそのまま返します。使われたものは[使った依存だけの章](../standalone/04-standalone-used-only.md)の NG8113 の検査が使います。
- **357〜360 行目**：`invalidateClass` は「次の問い合わせで計算し直されるように状態を戻す」約束です。実装がファイルの shim ごと消し、ほかのクラスのキャッシュを残すことは[第 1 回](01-tcx-checker-state.md)の 5 節。

## 5. makeTemplateDiagnostic と OptimizeFor

📄 `angular/packages/compiler-cli/src/ngtsc/typecheck/api/checker.ts` L368–388 （▶ の行: 369, 371–373, 375, 377, 379, 387）

```ts
368 │   /**
369 ▶    * Constructs a `ts.Diagnostic` for a given `ParseSourceSpan` within a template.
370 │    *
371 ▶    * @param relatedInformation Optional list of secondary related messages:
372 ▶    *   - Omit `sourceFile` when `start` and `end` offsets are locations within the template itself.
373 ▶    *   - Specify `sourceFile` only when referencing a separate file (e.g. directive class declaration).
374 │    */
375 ▶   makeTemplateDiagnostic<T extends ErrorCode>(
376 │     clazz: ts.ClassDeclaration,
377 ▶     sourceSpan: ParseSourceSpan | AbsoluteSourceSpan,
378 │     category: ts.DiagnosticCategory,
379 ▶     errorCode: T,
380 │     message: string,
381 │     relatedInformation?: {
382 │       text: string;
383 │       start: number;
384 │       end: number;
385 │       sourceFile?: ts.SourceFile;
386 │     }[],
387 ▶   ): NgTemplateDiagnostic<T>;
388 │ }
```

`makeTemplateDiagnostic` は、帯域外の診断や拡張診断が「テンプレートのこの範囲の誤り」を `ts.Diagnostic` にするための入口です。371〜373 行目の関連情報の約束は[第 2 回](02-tcx-checker-diagnostics.md)の 3 節と同じで、379 行目の番号の型 `T` が、戻り値の `NgTemplateDiagnostic<T>` の `__ngCode` になります。

📄 `angular/packages/compiler-cli/src/ngtsc/typecheck/api/checker.ts` L389–412 （▶ の行: 393, 395–396, 398–399, 401, 404–405, 407–409, 411）

```ts
389 │ 
390 │ /**
391 │  * Describes the scope of the caller's interest in template type-checking results.
392 │  */
393 ▶ export enum OptimizeFor {
394 │   /**
395 ▶    * Indicates that a consumer of a `TemplateTypeChecker` is only interested in results for a
396 ▶    * given file, and wants them as fast as possible.
397 │    *
398 ▶    * Calling `TemplateTypeChecker` methods successively for multiple files while specifying
399 ▶    * `OptimizeFor.SingleFile` can result in significant unnecessary overhead overall.
400 │    */
401 ▶   SingleFile,
402 │ 
403 │   /**
404 ▶    * Indicates that a consumer of a `TemplateTypeChecker` intends to query for results pertaining
405 ▶    * to the entire user program, and so the type-checker should internally optimize for this case.
406 │    *
407 ▶    * Initial calls to retrieve type-checking information may take longer, but repeated calls to
408 ▶    * gather information for the whole user program will be significantly faster with this mode of
409 ▶    * optimization.
410 │    */
411 ▶   WholeProgram,
412 │ }
```

`OptimizeFor` は「どれだけ先に作っておくか」の合図です。`SingleFile`（401 行目）は 1 つのファイルの答えを早く返すためで、398〜399 行目のとおり、ファイルを変えて何度も呼ぶと無駄が大きくなります。`WholeProgram`（411 行目）は最初に全部の TCB を作って、以後の問い合わせを速くします。ngc の `NgCompiler.getDiagnostics` は `WholeProgram`、言語サービスは開いているファイルの問い合わせに `SingleFile` を使います。違いは[第 1 回](01-tcx-checker-state.md)の DEMO の「SingleFile と WholeProgram」で、state の完了の印と TCB を作った数の差として見えます。

## 6. DEMO：strict の設定を切り替えて、設定と診断を見る

> **🧪 DEMO — 公開のオプションを変えて、TypeCheckingConfig と診断を見る（記録）**
>
> これは記録です。npm の `@angular/compiler-cli` 22.2.7 で、同じ app.ts を設定ごとに型チェックし、`TemplateTypeCheckerImpl` が受け取った `config`（private な欄）と、`getDiagnosticsForComponent(App)` の結果を写しました。表の赤い行は「何も書かない」と違う値です。
>
> ▶ [このデモはサイトで動かせます](https://angular-deep-dive-cyan.vercel.app/chapter/tcx-api)

記録から分かることです。

- 「何も書かない」は strictTemplates と同じ 8 件です。strictTemplates が既定で真だからです（[strictTemplates の章](../typecheck/02-typecheck-config.md)の 3 節）。
- 「strictTemplates: false」は 0 件で、設定は 16 項目が偽になります。`fullTemplateTypeCheck: true` を足しても設定は同じ 0 件です。このオプションはもう無く、getTypeCheckingConfig は読みません（core/src/compiler.ts の 1068〜1071 行目のコメントだけが、まだこの名前に触れています）。
- 「strictTemplates: false + strictInputTypes: true」は、土台が偽のまま 2 項目だけ真になり、`[count]="label"` の TS2322 だけが出ます。`[count]="maybe"`（null）と `count="3"`（文字列の属性）は、別の項目が偽なので出ません。
- 個別に偽にすると、それぞれ 1 件ずつ消えます。strictInputTypes は入力の 3 件、strictNullInputTypes は `maybe` の 1 件、strictAttributeTypes は `count="3"`、strictDomEventTypes は `(click)` の `$event`、strictOutputEventTypes は `(picked)` の `$event`、strictSafeNavigationTypes は `(user?.name).length` の TS2532、strictDomLocalRefTypes は `box.nope` です。
- strictInputAccessModifiers: true だけが件数を増やし、protected の入力 `appTip` への束縛が TS2445 になります（既定は偽、表の 175 行目）。

📄 `記録のスクリプト（rec-lib.mjs と rec-ch9.mjs。手元の作業フォルダで node rec-ch9.mjs <出力>）`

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

// ===== rec-ch9.mjs =====
// 第 9 回（tcx-api）の記録。`node rec-ch9.mjs <出力の .data.ts>`
// 同じテンプレートを、strictTemplates と細かい設定を変えて型チェックし、
// TemplateTypeCheckerImpl が受け取った TypeCheckingConfig と、出た診断を写す。
import { withChecker, toDiag, VERSION, writeDataTs } from './rec-lib.mjs';

const FILES = {
  'app.ts': `import {Component, Directive, Input, input, output} from '@angular/core';

@Component({selector: 'app-child', template: ''})
export class Child {
  count = input(0);
  picked = output<string>();
}

@Directive({selector: '[appTip]'})
export class Tip {
  @Input() protected appTip = '';
}

@Component({
  selector: 'app-root',
  imports: [Child, Tip],
  template: \`
    <app-child [count]="label" />
    <app-child [count]="maybe" />
    <app-child count="3" (picked)="takeNum($event)" />
    <button (click)="onKey($event)">k</button>
    <input #box /> {{ box.nope }}
    {{ (user?.name).length }}
    <b [appTip]="label"></b>
    @if (show) { {{ label.missing }} }
  \`,
})
export class App {
  label = 'x';
  maybe: number | null = null;
  show = true;
  user: {name: string} | null = null;
  takeNum(n: number) {}
  onKey(e: KeyboardEvent) {}
}
`,
};

const PRESETS = {
  none: { label: '何も書かない', options: { strictTemplates: undefined } },
  off: { label: 'strictTemplates: false', options: { strictTemplates: false } },
  offFull: { label: 'strictTemplates: false + fullTemplateTypeCheck: true', options: { strictTemplates: false, fullTemplateTypeCheck: true } },
  offInput: { label: 'strictTemplates: false + strictInputTypes: true', options: { strictTemplates: false, strictInputTypes: true } },
  noInput: { label: 'strictInputTypes: false', options: { strictTemplates: true, strictInputTypes: false } },
  noNull: { label: 'strictNullInputTypes: false', options: { strictTemplates: true, strictNullInputTypes: false } },
  noAttr: { label: 'strictAttributeTypes: false', options: { strictTemplates: true, strictAttributeTypes: false } },
  noDomEvent: { label: 'strictDomEventTypes: false', options: { strictTemplates: true, strictDomEventTypes: false } },
  noOutput: { label: 'strictOutputEventTypes: false', options: { strictTemplates: true, strictOutputEventTypes: false } },
  noSafeNav: { label: 'strictSafeNavigationTypes: false', options: { strictTemplates: true, strictSafeNavigationTypes: false } },
  noDomRef: { label: 'strictDomLocalRefTypes: false', options: { strictTemplates: true, strictDomLocalRefTypes: false } },
  access: { label: 'strictInputAccessModifiers: true', options: { strictTemplates: true, strictInputAccessModifiers: true } },
};

const out = {};
for (const [key, preset] of Object.entries(PRESETS)) {
  out[key] = withChecker(FILES, preset.options, ({ checker, cls }) => {
    const diags = checker.getDiagnosticsForComponent(cls('app.ts', 'App')).map(toDiag);
    const config = { ...checker['config'] };
    return { label: preset.label, options: preset.options, config, diags };
  });
}

writeDataTs(process.argv[2], `@angular/compiler-cli ${VERSION.full} で設定を変えて型チェックした記録（rec-ch9.mjs）`, {
  RECORDED: { version: VERSION.full, files: FILES, presets: out },
});
console.log('wrote', process.argv[2]);

```

## テストと直し方

| spec | describe / it | bazel のターゲット |
| --- | --- | --- |
| test/ngtsc/template\_typecheck\_spec.ts | describe `strictInputTypes`（802 行目）、`strictNullInputTypes`（865）、`strictSafeNavigationTypes`（938）、`strictOutputEventTypes`（1092）、`strictDomLocalRefTypes`（1222）、`strictAttributeTypes`（1272）、`strictDomEventTypes`（1333）、`restricted inputs`（3661） | `//packages/compiler-cli/test/ngtsc:ngtsc` |
| typecheck/testing/index.ts | spec 用の `ALL_ENABLED_CONFIG` と、`TypeCheckBlockMetadata` を手で作る `tcb()`（432 行目）。typecheck の単体の spec の土台 | （ライブラリ） |

### 手元で走らせた結果

📄 `ターミナル（../angular で）`

```
cd ../angular
pnpm bazel test //packages/compiler-cli/test/ngtsc:ngtsc --nocache_test_results --test_output=all \
  '--test_arg=--filter=strictInputTypes|strictNullInputTypes|strictSafeNavigationTypes|strictOutputEventTypes|strictDomLocalRefTypes|strictAttributeTypes|strictDomEventTypes|restricted inputs'
```

📄 `出力（2026-12-03 に実行。抜粋）`

```
//packages/compiler-cli/test/ngtsc:ngtsc（4 つの shard）
28 specs, 0 failures
28 specs, 0 failures
36 specs, 0 failures
36 specs, 0 failures
//packages/compiler-cli/test/ngtsc:ngtsc                                 PASSED in 4.1s
```

8 つの describe の名前を `|` でつないで、4 つの shard に 28・28・36・36 件、合計 128 件でした（it の数 × 仮のファイルシステム 4 種類）。たとえば describe `strictInputTypes` は「strictTemplates と個別に真」（832 行目）・「strictTemplates だけ」（843 行目）・「strictTemplates で個別に偽」（854 行目）の 3 つの it で、DEMO の切り替えと同じ組み合わせを確かめています。「strictTemplates: false で個別に真」の組み合わせの it は、この describe にはありません。

### 直すとしたら

- api/checker.ts 90〜91 行目のコメントは、実装に合わせて「TCB の無いコンポーネントがあれば先に作る」と書き直せます。動きは変わりません。
- core/src/compiler.ts 1068〜1071 行目の `fullTemplateTypeCheck` に触れるコメントも同じです（[strictTemplates の章](../typecheck/02-typecheck-config.md)で既に指摘）。

## 聞かれそうな質問

**Q. strictTemplates を切ると、テンプレートは型チェックされなくなるのですか？**

されます。ただし `<ng-template>` と制御フローの中（241・292 行目の項目が偽）は見ず、入力・イベント・参照の型は `any` 扱いになるので、ルートの式の明らかな誤り（存在しないプロパティなど）しか出ません。DEMO の app.ts ではそれも 0 件でした（`box.nope` の `box` が `any` になり、`label.missing` は `@if` の中のため）。

**Q. strictInputTypes を偽にすると、なぜ構造ディレクティブのガードも効かなくなるのですか？**

core/src/compiler.ts の上書きで、strictInputTypes が `checkTypeOfInputBindings` と `applyTemplateContextGuards`（231 行目）の両方に入るからです。DEMO の「strictInputTypes: false」の設定の表で 2 行が赤くなります。

**Q. getDiagnosticsForFile は、TCB が無いと例外を投げますか？**

投げません。コメント（90〜91 行目）はそう書きますが、実装は先に TCB を作ります（checker.ts:657〜665）。

**Q. OptimizeFor.SingleFile と WholeProgram は、結果が違いますか？**

同じファイルの診断の中身は同じで、違うのは先に TCB を作る範囲と、そのあとの問い合わせの速さです（394〜411 行目）。`WholeProgram` は 1 回で全部のファイルの TCB を作り、checker の `isComplete` を立てます。

**Q. TypeCheckingConfig はどこで作られ、誰が使いますか？**

NgCompiler の `getTypeCheckingConfig`（core/src/compiler.ts:1067 から）で作られ、TCB を書く `TypeCheckContextImpl`（[第 6 回](06-tcx-context.md)）、`TemplateTypeCheckerImpl`、`SymbolBuilder`（参照の記号を作るか、[第 4 回](04-tcx-symbols.md)の 551〜559 行目）が使います。

## 読み終えて

- `TypeCheckingConfig` は TCB の書き方の 26 項目で、strict の公開のオプションは、strictTemplates で決めた土台の上の個別の上書きとして入る
- TCB の材料 `TypeCheckBlockMetadata` は ts の AST を含むので、TCB を書く `@angular/compiler` の前に AST を持たない形に直される
- `TemplateTypeChecker` の約束には実装とずれたコメントがある（getDiagnosticsForFile は投げない）
- `OptimizeFor` は「先にどこまで TCB を作るか」の合図で、結果の中身は変えない

---

← 前: [TCB の小道具：型コンストラクタ・型引数の書き出し・DOM スキーマ](08-tcx-tcb-utils.md)  
次: [拡張診断（1）：仕組みと、signal・関数の呼び忘れ・@defer の trigger](10-tcx-extended-signal-defer.md) →
