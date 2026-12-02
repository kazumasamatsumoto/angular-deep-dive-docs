[目次](../README.md) › [テンプレート型チェックの読み残し：TemplateTypeChecker・記号・帯域外の診断・拡張診断を行で埋める](README.md) › 第 4 回 / 全 12 回

# テンプレートの中を記号に直す：SymbolBuilder と api/symbols.ts

> template\_symbol\_builder.ts・api/symbols.ts・symbol\_util.ts と checker.ts の getTsSymbolOfSymbol：要素・ディレクティブ・入力・出力・参照・変数・@let・式・pipe の記号の種類と TCB の位置の持ち方、SymbolBuilder が TCB のコメントで節点を探す方法、位置から TypeScript の記号を引く方法、signal の判定（isSignalReference）。

angular/angular · 読了 約 13 分 · 発展 · [サイトで読む（デモが動きます）](https://angular-deep-dive-cyan.vercel.app/chapter/tcx-symbols)

---

この章では、言語サービスのホバーや「定義へ移動」が最初に呼ぶ `getSymbolOfNode` が、テンプレートの節点ごとに何を返すかを読みます。記号（Symbol）は、テンプレートの中のもの（要素・入力・出力・参照・変数・`@let`・式・pipe）を、TCB の中の位置（TcbLocation）の組で表したものです。その種類を決める api/symbols.ts、作る `SymbolBuilder` の残りの行、位置から TypeScript の記号を引く `getTsSymbolOfSymbol`、signal かどうかを判定する symbol\_util.ts を、1 つのテンプレートの節点を 1 つずつ選んだ記録と並べます。

読む対象は `packages/compiler-cli/src/ngtsc/typecheck/api/symbols.ts`（338 行）、`typecheck/src/template_symbol_builder.ts`（841 行）、`typecheck/src/symbol_util.ts`（66 行）と checker.ts の一部です。`getSymbolOfNode` から `SymbolBuilder.getSymbol` への振り分け、要素と式の記号の作り方、`getTypeOfSymbol` は[TemplateTypeChecker の章](../typecheck/19-typecheck-template-type-checker.md)で、`@let` の記号は[@let の型チェックの章](../letd/05-letd-typecheck.md)で読みました。ここではその残りを読みます。

1. [1. TemplateTypeCheckerImpl の状態](01-tcx-checker-state.md)
2. [2. 診断を集めて返す](02-tcx-checker-diagnostics.md)
3. [3. スコープと import の候補](03-tcx-checker-scope.md)
4. **4. テンプレートの中を記号に直す**（この章）
5. [5. 帯域外（OOB）の診断](05-tcx-oob.md)
6. [6. TCB をどこに書くか](06-tcx-context.md)
7. [7. 補完の候補を出す](07-tcx-completion.md)
8. [8. TCB の小道具](08-tcx-tcb-utils.md)
9. [9. 型チェックの設定と API](09-tcx-api.md)
10. [10. 拡張診断（1）](10-tcx-extended-signal-defer.md)
11. [11. 拡張診断（2）](11-tcx-extended-rest.md)
12. [12. spec と issue](12-tcx-tests-issues.md)

> [!WARNING]
> **ハマりどころ**
>
> 引用は ../angular（8576f161ae4、22.2.0-next.7）の行です。DEMO の記録は npm の `@angular/compiler-cli` 22.2.7 を Node で動かしたものです。checker.ts・symbol\_util.ts は 22.2.7 のバンドルと同じ中身でしたが、template\_symbol\_builder.ts の `getSymbolOfInputBinding` だけは違いました。22.2.7 には、新しい本家の 1445af58e6d（「resolve symbols for inputs with restricted access」、#58284 を直したもの）を 22.2 系に入れた 646e9723db1 が入っているからです。この差は 3 節の readonly の入力のところで、記録と並べて書きます。8576f161ae4 から新しい本家（74961c66242）までに template\_symbol\_builder.ts を変えたコミットは、1445af58e6d のほかに 1 件（13618ea5518、テンプレートの式の `++`・`--` の扱い）です。646e9723db1 は v22.2.4 から入っています。

## 1. 記号の種類と、位置の持ち方：api/symbols.ts

📄 `angular/packages/compiler-cli/src/ngtsc/typecheck/api/symbols.ts` L25–63 （▶ の行: 25–39, 45, 63）

```ts
25 ▶ export enum SymbolKind {
26 ▶   Input,
27 ▶   Output,
28 ▶   Binding,
29 ▶   Reference,
30 ▶   Variable,
31 ▶   Directive,
32 ▶   Element,
33 ▶   Template,
34 ▶   Expression,
35 ▶   DomBinding,
36 ▶   Pipe,
37 ▶   LetDeclaration,
38 ▶   SelectorlessComponent,
39 ▶   SelectorlessDirective,
40 │ }
41 │ 
42 │ /**
43 │  * A representation of an entity in the `TemplateAst`.
44 │  */
45 ▶ export type Symbol =
46 │   | InputBindingSymbol
47 │   | OutputBindingSymbol
48 │   | ElementSymbol
49 │   | ReferenceSymbol
50 │   | VariableSymbol
51 │   | ExpressionSymbol
52 │   | DirectiveSymbol
53 │   | TemplateSymbol
54 │   | DomBindingSymbol
55 │   | PipeSymbol
56 │   | LetDeclarationSymbol
57 │   | SelectorlessComponentSymbol
58 │   | SelectorlessDirectiveSymbol;
59 │ 
60 │ /**
61 │  * A `Symbol` which declares a new named entity in the template scope.
62 │  */
63 ▶ export type TemplateDeclarationSymbol = ReferenceSymbol | VariableSymbol;
```

記号は 14 種類で（26〜39 行目）、45〜58 行目の `Symbol` はそのうち `Binding` を除く 13 種類の合併です（`BindingSymbol` は入力・出力の記号の中に入る部品）。63 行目の `TemplateDeclarationSymbol`（テンプレートで名前を宣言するもの）は参照と変数だけで、`@let`（`LetDeclarationSymbol`）を含みません。言語サービスの補完（language-service/src/completions.ts:665・720）は、`@let` も入る候補の記号をこの型にキャストしています。

📄 `angular/packages/compiler-cli/src/ngtsc/typecheck/api/symbols.ts` L88–101 （▶ の行: 91, 93, 96）

```ts
 88 │ /**
 89 │  * A generic representation of some node in a template.
 90 │  */
 91 ▶ export interface TsNodeSymbolInfo {
 92 │   /** The position of the most relevant part of the template node. */
 93 ▶   tcbLocation: TcbLocation;
 94 │ 
 95 │   /** The position of the expression used to determine the type. */
 96 ▶   tcbTypeLocation?: TcbLocation;
 97 │ }
 98 │ 
 99 │ /**
100 │  * A representation of an expression in a component template.
101 │  */
```

位置は 2 つの組で持つのが基本です。93 行目の `tcbLocation` は「いちばん関係のある部分」（名前の先頭など、ホバーや定義へ移動に使う）、96 行目の `tcbTypeLocation` は「型を決める式の範囲」（`endInFile` 付き）です。ただし 91 行目の `TsNodeSymbolInfo` という名前の型は、今のリポジトリでどこからも使われていません（`grep -rn TsNodeSymbolInfo packages` で定義の 1 件だけ）。同じ 2 つの欄は、各記号の型に直接書かれています。

📄 `angular/packages/compiler-cli/src/ngtsc/typecheck/api/symbols.ts` L112–147 （▶ の行: 113, 120, 123, 126, 132, 136, 142, 146）

```ts
112 │ /** Represents either an input or output binding in a template. */
113 ▶ export interface BindingSymbol {
114 │   kind: SymbolKind.Binding;
115 │ 
116 │   /**
117 │    * The `DirectiveSymbol` or `ElementSymbol` for the Directive, Component, or `HTMLElement` with
118 │    * the binding.
119 │    */
120 ▶   target: DirectiveSymbol | ElementSymbol | TemplateSymbol;
121 │ 
122 │   /** The location in the shim file where the field access for the binding appears. */
123 ▶   tcbLocation: TcbLocation;
124 │ 
125 │   /** The position of the expression used to determine the type. */
126 ▶   tcbTypeLocation?: TcbLocation;
127 │ }
128 │ 
129 │ /**
130 │  * A representation of an input binding in a component template.
131 │  */
132 ▶ export interface InputBindingSymbol {
133 │   kind: SymbolKind.Input;
134 │ 
135 │   /** A single input may be bound to multiple components or directives. */
136 ▶   bindings: BindingSymbol[];
137 │ }
138 │ 
139 │ /**
140 │  * A representation of an output binding in a component template.
141 │  */
142 ▶ export interface OutputBindingSymbol {
143 │   kind: SymbolKind.Output;
144 │ 
145 │   /** A single output may be bound to multiple components or directives. */
146 ▶   bindings: BindingSymbol[];
147 │ }
```

入力と出力は、136・146 行目のとおり `BindingSymbol` の配列を持ちます。1 つの `[x]` が複数のディレクティブの入力に当たることがあるからです。120 行目の `target` は、受け取るディレクティブ・要素・テンプレートの記号です。

### 宣言の記号と、要素・ディレクティブの記号

📄 `angular/packages/compiler-cli/src/ngtsc/typecheck/api/symbols.ts` L149–187 （▶ の行: 152, 161, 167, 173–174, 176, 178, 186）

````ts
149 │ /**
150 │  * A representation of a local reference in a component template.
151 │  */
152 ▶ export interface ReferenceSymbol {
153 │   kind: SymbolKind.Reference;
154 │ 
155 │   /**
156 │    * Depending on the type of the reference, this is one of the following:
157 │    *  - `TmplAstElement` when the local ref refers to the HTML element
158 │    *  - `TmplAstTemplate` when the ref refers to an `ng-template`
159 │    *  - `SymbolReference` when the local ref refers to a Directive instance (#ref="myExportAs")
160 │    */
161 ▶   target: TmplAstElement | TmplAstTemplate | SymbolReference;
162 │ 
163 │   /**
164 │    * The node in the `TemplateAst` where the symbol is declared. That is, node for the `#ref` or
165 │    * `#ref="exportAs"`.
166 │    */
167 ▶   declaration: TmplAstReference;
168 │ 
169 │   /**
170 │    * The location in the shim file of a variable that holds the type of the local ref.
171 │    * For example, a reference declaration like the following:
172 │    * ```ts
173 ▶    * var _t1 = document.createElement('div');
174 ▶    * var _t2 = _t1; // This is the reference declaration
175 │    * ```
176 ▶    * This `targetLocation` is `[_t1 variable declaration].getStart()`.
177 │    */
178 ▶   targetLocation: TcbLocation;
179 │ 
180 │   /**
181 │    * The location in the TCB for the identifier node in the reference variable declaration.
182 │    * For example, given a variable declaration statement for a template reference:
183 │    * `var _t2 = _t1`, this location is `[_t2 node].getStart()`. This location can
184 │    * be used to find references to the variable within the template.
185 │    */
186 ▶   referenceVarLocation: TcbLocation;
187 │ }
````

📄 `angular/packages/compiler-cli/src/ngtsc/typecheck/api/symbols.ts` L189–226 （▶ の行: 192, 199, 204, 207, 213, 217, 222, 225）

```ts
189 │ /**
190 │  * A representation of a context variable in a component template.
191 │  */
192 ▶ export interface VariableSymbol {
193 │   kind: SymbolKind.Variable;
194 │ 
195 │   /**
196 │    * The node in the `TemplateAst` where the variable is declared. That is, the node for the `let-`
197 │    * node in the template.
198 │    */
199 ▶   declaration: TmplAstVariable;
200 │ 
201 │   /**
202 │    * The location in the shim file for the identifier that was declared for the template variable.
203 │    */
204 ▶   localVarLocation: TcbLocation;
205 │ 
206 │   /** The location in the shim file for the initializer node of the variable that represents the template variable. */
207 ▶   initializerLocation: TcbLocation;
208 │ }
209 │ 
210 │ /**
211 │  * A representation of an `@let` declaration in a component template.
212 │  */
213 ▶ export interface LetDeclarationSymbol {
214 │   kind: SymbolKind.LetDeclaration;
215 │ 
216 │   /** The node in the `TemplateAst` where the `@let` is declared.  */
217 ▶   declaration: TmplAstLetDeclaration;
218 │ 
219 │   /**
220 │    * The location in the shim file for the identifier of the `@let` declaration.
221 │    */
222 ▶   localVarLocation: TcbLocation;
223 │ 
224 │   /** The location in the shim file of the `@let` declaration's initializer expression. */
225 ▶   initializerLocation: TcbLocation;
226 │ }
```

参照 `#ref` は 2 つの位置を持ちます。173〜174 行目の例のとおり、TCB では `var _t2 = _t1;` と書かれ、178 行目の `targetLocation` は指す先（`_t1`）、186 行目の `referenceVarLocation` は参照の変数（`_t2`）です。変数（`let-x`、`@for` の `item`）と `@let` も、変数の名前（204・222 行目）と初期値（207・225 行目）の 2 つの位置を持ちます。

📄 `angular/packages/compiler-cli/src/ngtsc/typecheck/api/symbols.ts` L228–267 （▶ の行: 231, 235, 238, 240, 243, 247, 253, 263）

```ts
228 │ /**
229 │  * A representation of an element in a component template.
230 │  */
231 ▶ export interface ElementSymbol {
232 │   kind: SymbolKind.Element;
233 │ 
234 │   /** A list of directives applied to the element. */
235 ▶   directives: DirectiveSymbol[];
236 │ 
237 │   /** The location in the shim file for the variable that holds the type of the element. */
238 ▶   tcbLocation: TcbLocation;
239 │ 
240 ▶   templateNode: TmplAstElement;
241 │ }
242 │ 
243 ▶ export interface TemplateSymbol {
244 │   kind: SymbolKind.Template;
245 │ 
246 │   /** A list of directives applied to the element. */
247 ▶   directives: DirectiveSymbol[];
248 │ 
249 │   templateNode: TmplAstTemplate;
250 │ }
251 │ 
252 │ /** A representation of a selectorless component reference in a template. */
253 ▶ export interface SelectorlessComponentSymbol {
254 │   kind: SymbolKind.SelectorlessComponent;
255 │ 
256 │   /**
257 │    * Includes the component class itself and any host directives
258 │    * that may have been applied as a side-effect of it.
259 │    */
260 │   directives: DirectiveSymbol[];
261 │ 
262 │   /** The location in the shim file for the variable that holds the type of the component. */
263 ▶   tcbLocation: TcbLocation;
264 │ 
265 │   /** Template AST node defining the component. */
266 │   templateNode: TmplAstComponent;
267 │ }
```

📄 `angular/packages/compiler-cli/src/ngtsc/typecheck/api/symbols.ts` L269–304 （▶ の行: 270, 287–288, 291, 298–299, 301–303）

```ts
269 │ /** A representation of a selectorless directive reference in a template. */
270 ▶ export interface SelectorlessDirectiveSymbol {
271 │   kind: SymbolKind.SelectorlessDirective;
272 │ 
273 │   /**
274 │    * Includes the directive class itself and any host directives
275 │    * that may have been applied as a side-effect of it.
276 │    */
277 │   directives: DirectiveSymbol[];
278 │ 
279 │   /** The location in the shim file for the variable that holds the type of the directive. */
280 │   tcbLocation: TcbLocation;
281 │ 
282 │   /** Template AST node defining the directive. */
283 │   templateNode: TmplAstDirective;
284 │ }
285 │ 
286 │ /** Interface shared between host and non-host directives. */
287 ▶ interface DirectiveSymbolBase extends PotentialDirective {
288 ▶   kind: SymbolKind.Directive;
289 │ 
290 │   /** The location in the shim file for the variable that holds the type of the directive. */
291 ▶   tcbLocation: TcbLocation;
292 │ }
293 │ 
294 │ /**
295 │  * A representation of a directive/component whose selector matches a node in a component
296 │  * template.
297 │  */
298 ▶ export type DirectiveSymbol =
299 ▶   | (DirectiveSymbolBase & {matchSource: MatchSource.Selector})
300 │   | (DirectiveSymbolBase & {
301 ▶       matchSource: MatchSource.HostDirective;
302 ▶       exposedInputs: Record<string, string> | null;
303 ▶       exposedOutputs: Record<string, string> | null;
304 │     });
```

📄 `angular/packages/compiler-cli/src/ngtsc/typecheck/api/symbols.ts` L306–338 （▶ の行: 307–309, 311, 315, 321, 325, 328, 332, 337）

```ts
306 │ /**
307 ▶  * A representation of an attribute on an element or template. These bindings aren't currently
308 ▶  * type-checked (see `checkTypeOfDomBindings`) so they won't have a `ts.Type`, `ts.Symbol`, or shim
309 ▶  * location.
310 │  */
311 ▶ export interface DomBindingSymbol {
312 │   kind: SymbolKind.DomBinding;
313 │ 
314 │   /** The symbol for the element or template of the text attribute. */
315 ▶   host: ElementSymbol | TemplateSymbol;
316 │ }
317 │ 
318 │ /**
319 │  * A representation for a call to a pipe's transform method in the TCB.
320 │  */
321 ▶ export interface PipeSymbol {
322 │   kind: SymbolKind.Pipe;
323 │ 
324 │   /** The position of the transform call in the template. */
325 ▶   tcbLocation: TcbLocation;
326 │ 
327 │   /** The symbol for the pipe class as an instance that appears in the TCB. */
328 ▶   classSymbol: ClassSymbol;
329 │ }
330 │ 
331 │ /** Represents an instance of a class found in the TCB, i.e. `var _pipe1: MyPipe = null!; */
332 ▶ export interface ClassSymbol {
333 │   /** The position for the variable declaration for the class instance. */
334 │   tcbLocation: TcbLocation;
335 │ 
336 │   /** Whether this class symbol represents a pipe. */
337 ▶   isPipeClassSymbol?: boolean;
338 │ }
```

要素（231 行目）は TCB の変数の位置と、付いているディレクティブの一覧を持ちます。`<ng-template>`（243 行目）は位置を持たず、ディレクティブだけです。ディレクティブの記号は 287 行目のとおり [第 3 回](03-tcx-checker-scope.md)の `PotentialDirective` に TCB の位置を足したもので、298〜304 行目、ホストディレクティブとして付いたものは、外に見せる入力と出力（`exposedInputs`・`exposedOutputs`）も持ちます。DOM のプロパティや属性（311 行目の `DomBindingSymbol`）は、307〜309 行目のとおり型チェックされない（`checkTypeOfDomBindings` はいつも偽、[第 9 回](09-tcx-api.md)）ので、位置を持たず、持ち主の要素だけを指します。pipe（321 行目）は `transform` の呼び出しの位置と、pipe のインスタンスの変数（332 行目の `ClassSymbol`）を持ちます。

### SymbolBuilder の材料：SymbolDirectiveMeta と BoundTargetAdapter

📄 `angular/packages/compiler-cli/src/ngtsc/typecheck/src/template_symbol_builder.ts` L67–103 （▶ の行: 67–70, 79–81, 84–85, 91–92, 95, 100–102）

```ts
 67 ▶ export interface SymbolDirectiveMeta {
 68 ▶   getSymbolReference(): SymbolReference;
 69 ▶   getNgModule(): ClassDeclaration | null;
 70 ▶   matchSource: MatchSource;
 71 │   isComponent: boolean;
 72 │   selector: string | null;
 73 │   isStructural: boolean;
 74 │   inputs: ClassPropertyMapping;
 75 │   outputs: ClassPropertyMapping;
 76 │   hostDirectives?: HostDirectiveMeta[] | null;
 77 │ }
 78 │ 
 79 ▶ export interface SymbolBoundTarget {
 80 ▶   getDirectivesOfNode(node: TmplAstNode): SymbolDirectiveMeta[] | null;
 81 ▶   getConsumerOfBinding(
 82 │     binding: TmplAstBoundAttribute | TmplAstBoundEvent | TmplAstTextAttribute,
 83 │   ): SymbolDirectiveMeta | TmplAstElement | TmplAstTemplate | null;
 84 ▶   getReferenceTarget(ref: TmplAstReference): ReferenceTarget<SymbolDirectiveMeta> | null;
 85 ▶   getExpressionTarget(expr: AST): TemplateEntity | null;
 86 │ }
 87 │ 
 88 │ /**
 89 │  * Generates and caches `Symbol`s for various template structures for a given component.
 90 │  *
 91 ▶  * The `SymbolBuilder` internally caches the `Symbol`s it creates, and must be destroyed and
 92 ▶  * replaced if the component's template changes.
 93 │  */
 94 │ export class SymbolBuilder {
 95 ▶   private symbolCache = new Map<AST | TmplAstNode, Symbol | null>();
 96 │ 
 97 │   constructor(
 98 │     private readonly tcbPath: AbsoluteFsPath,
 99 │     private readonly tcbIsShim: boolean,
100 ▶     private readonly typeCheckBlock: ts.Node,
101 ▶     private readonly boundTarget: SymbolBoundTarget,
102 ▶     private readonly typeCheckingConfig: TypeCheckingConfig,
103 │   ) {}
```

`SymbolBuilder` は ts.TypeChecker も ngtsc のメタデータも直接は持たず、67〜86 行目の 2 つのインタフェースだけを受け取ります。2026-04 の 13c8df67d9b（Andrew Scott「decouple TemplateSymbolBuilder from ts.TypeChecker」）でこの形になりました（[TemplateTypeChecker の章](../typecheck/19-typecheck-template-type-checker.md)の 3 節）。95 行目の `symbolCache` で、同じ節点の記号は 1 回だけ作ります。91〜92 行目のとおり、テンプレートが変わったら `SymbolBuilder` ごと作り直す約束です（作り直しの漏れは[第 1 回](01-tcx-checker-state.md)の 5 節）。

📄 `angular/packages/compiler-cli/src/ngtsc/typecheck/src/checker.ts` L122–150 （▶ の行: 122, 128, 130–133, 137, 139–140, 143, 148–149）

```ts
122 ▶ export class TypeCheckableDirectiveMetaAdapter implements SymbolDirectiveMeta {
123 │   constructor(
124 │     private meta: TypeCheckableDirectiveMeta,
125 │     private componentScopeReader: ComponentScopeReader,
126 │   ) {}
127 │ 
128 ▶   getSymbolReference(): SymbolReference {
129 │     return {
130 ▶       filePath: this.meta.ref.node.getSourceFile().fileName,
131 ▶       position: this.meta.ref.node.name.getStart(),
132 ▶       name: this.meta.ref.node.name.text,
133 ▶       moduleSpecifier: this.meta.ref.bestGuessOwningModule?.specifier,
134 │     };
135 │   }
136 │ 
137 ▶   getNgModule(): ClassDeclaration | null {
138 │     if (ts.isClassDeclaration(this.meta.ref.node)) {
139 ▶       const scope = this.componentScopeReader.getScopeForComponent(this.meta.ref.node);
140 ▶       if (scope === null || scope.kind !== ComponentScopeKind.NgModule) {
141 │         return null;
142 │       }
143 ▶       return scope.ngModule;
144 │     }
145 │     return null;
146 │   }
147 │ 
148 ▶   getReferenceTargetNode(): ts.ClassDeclaration | null {
149 ▶     return ts.isClassDeclaration(this.meta.ref.node) ? this.meta.ref.node : null;
150 │   }
```

📄 `angular/packages/compiler-cli/src/ngtsc/typecheck/src/checker.ts` L175–214 （▶ の行: 175, 182, 184, 189, 191, 193, 203, 206, 208–209）

```ts
175 ▶ export class BoundTargetAdapter implements SymbolBoundTarget {
176 │   constructor(
177 │     private delegate: BoundTarget<TypeCheckableDirectiveMeta>,
178 │     private componentScopeReader: ComponentScopeReader,
179 │   ) {}
180 │ 
181 │   getDirectivesOfNode(node: TmplAstNode): SymbolDirectiveMeta[] | null {
182 ▶     const dirs = this.delegate.getDirectivesOfNode(node as TmplAstElement | TmplAstTemplate);
183 │     return dirs
184 ▶       ? dirs.map((d) => new TypeCheckableDirectiveMetaAdapter(d, this.componentScopeReader))
185 │       : null;
186 │   }
187 │ 
188 │   getReferenceTarget(ref: TmplAstReference): ReferenceTarget<SymbolDirectiveMeta> | null {
189 ▶     const target = this.delegate.getReferenceTarget(ref);
190 │     if (target === null) return null;
191 ▶     if ('directive' in target) {
192 │       return {
193 ▶         directive: new TypeCheckableDirectiveMetaAdapter(
194 │           target.directive,
195 │           this.componentScopeReader,
196 │         ),
197 │         node: target.node,
198 │       };
199 │     }
200 │     return target;
201 │   }
202 │ 
203 ▶   getConsumerOfBinding(
204 │     binding: TmplAstBoundAttribute | TmplAstBoundEvent | TmplAstTextAttribute,
205 │   ): SymbolDirectiveMeta | TmplAstElement | TmplAstTemplate | null {
206 ▶     const consumer = this.delegate.getConsumerOfBinding(binding);
207 │     if (consumer === null) return null;
208 ▶     if (typeof consumer === 'object' && 'ref' in consumer) {
209 ▶       return new TypeCheckableDirectiveMetaAdapter(
210 │         consumer as TypeCheckableDirectiveMeta,
211 │         this.componentScopeReader,
212 │       );
213 │     }
214 │     return consumer;
```

checker.ts の 2 つのアダプタが、ngtsc の `TypeCheckableDirectiveMeta` と `BoundTarget` をこの形に包みます。128〜135 行目の `getSymbolReference` がクラスの宣言を「ファイル・位置・名前・module」の軽い参照にし、137〜146 行目の `getNgModule` がスコープから持ち主の NgModule を引きます。208 行目、`getConsumerOfBinding` の結果が `ref` を持つ（ディレクティブのメタデータ）ときだけアダプタで包み、要素とテンプレートはそのまま返します。

## 2. 要素・テンプレートと、付いているディレクティブ

📄 `angular/packages/compiler-cli/src/ngtsc/typecheck/src/template_symbol_builder.ts` L143–154 （▶ の行: 150–152）

```ts
143 │       // TODO(atscott): TmplAstContent, TmplAstIcu
144 │     }
145 │ 
146 │     this.symbolCache.set(node, symbol);
147 │     return symbol;
148 │   }
149 │ 
150 ▶   private getSymbolOfAstTemplate(template: TmplAstTemplate): TemplateSymbol | null {
151 ▶     const directives = this.getDirectivesOfNode(template);
152 ▶     return {kind: SymbolKind.Template, directives, templateNode: template};
153 │   }
154 │ 
```

📄 `angular/packages/compiler-cli/src/ngtsc/typecheck/src/template_symbol_builder.ts` L180–217 （▶ の行: 183–185, 187, 192–193, 203–204）

```ts
180 │   private getSymbolOfSelectorlessComponent(
181 │     node: TmplAstComponent,
182 │   ): SelectorlessComponentSymbol | null {
183 ▶     const directives = this.getDirectivesOfNode(node);
184 ▶     const primaryDirective =
185 ▶       directives.find((dir) => dir.matchSource === MatchSource.Selector && dir.isComponent) ?? null;
186 │ 
187 ▶     if (primaryDirective === null) {
188 │       return null;
189 │     }
190 │ 
191 │     return {
192 ▶       tcbLocation: primaryDirective.tcbLocation,
193 ▶       kind: SymbolKind.SelectorlessComponent,
194 │       directives,
195 │       templateNode: node,
196 │     };
197 │   }
198 │ 
199 │   private getSymbolOfSelectorlessDirective(
200 │     node: TmplAstDirective,
201 │   ): SelectorlessDirectiveSymbol | null {
202 │     const directives = this.getDirectivesOfNode(node);
203 ▶     const primaryDirective =
204 ▶       directives.find((dir) => dir.matchSource === MatchSource.Selector && !dir.isComponent) ??
205 │       null;
206 │ 
207 │     if (primaryDirective === null) {
208 │       return null;
209 │     }
210 │ 
211 │     return {
212 │       tcbLocation: primaryDirective.tcbLocation,
213 │       kind: SymbolKind.SelectorlessDirective,
214 │       directives,
215 │       templateNode: node,
216 │     };
217 │   }
```

`<ng-template>` の記号は、151 行目でディレクティブを集めるだけです。selectorless の書き方（`<MyCmp />` のようにクラス名で書く）の節点は、184〜185 行目で selector で当たったコンポーネント（ディレクティブなら 203〜204 行目で非コンポーネント）を「主役」として選び、その位置を記号の位置にします。2025-05 の 109e49c31e6（#61240）で入りました。

📄 `angular/packages/compiler-cli/src/ngtsc/typecheck/src/template_symbol_builder.ts` L219–258 （▶ の行: 222–224, 226–228, 230, 234–236, 238, 245–248）

```ts
219 │   private getDirectivesOfNode(
220 │     templateNode: TmplAstElement | TmplAstTemplate | TmplAstComponent | TmplAstDirective,
221 │   ): DirectiveSymbol[] {
222 ▶     const elementSourceSpan = templateNode.startSourceSpan ?? templateNode.sourceSpan;
223 ▶     const boundDirectives = this.boundTarget.getDirectivesOfNode(templateNode) ?? [];
224 ▶     let symbols = this.getDirectiveSymbolsForDirectives(boundDirectives, elementSourceSpan);
225 │ 
226 ▶     // 'getDirectivesOfNode' will not return the directives intended for an element
227 ▶     // on a microsyntax template, for example '<div *ngFor="let user of users;" dir>',
228 ▶     // the 'dir' will be skipped, but it's needed in language service.
229 │     if (!(templateNode instanceof TmplAstDirective)) {
230 ▶       const firstChild = templateNode.children.find(
231 │         (c): c is TmplAstElement => c instanceof TmplAstElement,
232 │       );
233 │       if (firstChild !== undefined) {
234 ▶         const isMicrosyntaxTemplate =
235 ▶           templateNode instanceof TmplAstTemplate &&
236 ▶           sourceSpanEqual(firstChild.sourceSpan, templateNode.sourceSpan);
237 │         if (isMicrosyntaxTemplate) {
238 ▶           const firstChildDirectives = this.boundTarget.getDirectivesOfNode(firstChild);
239 │           if (firstChildDirectives !== null) {
240 │             const childSymbols = this.getDirectiveSymbolsForDirectives(
241 │               firstChildDirectives,
242 │               elementSourceSpan,
243 │             );
244 │             // Merge symbols, avoiding duplicates
245 ▶             for (const symbol of childSymbols) {
246 ▶               if (
247 ▶                 !symbols.some(
248 ▶                   (s) => s.ref.name === symbol.ref.name && s.ref.filePath === symbol.ref.filePath,
249 │                 )
250 │               ) {
251 │                 symbols.push(symbol);
252 │               }
253 │             }
254 │           }
255 │         }
256 │       }
257 │     }
258 │ 
```

`<div *ngFor="let u of users" dir>` のような書き方（microsyntax）では、`*ngFor` のための `<ng-template>` と中の `<div>` の 2 つの節点ができ、`dir` は中の `<div>` に付きます。226〜228 行目のコメントのとおり、言語サービスはテンプレートの節点の記号でも `dir` を見せたいので、234〜236 行目で「最初の子の範囲がテンプレートと同じ」（microsyntax で作られた）なら、子のディレクティブも 245〜252 行目で重複を除いて足します。2021-07 の 74350a5cf10（#42640）で入りました。

📄 `angular/packages/compiler-cli/src/ngtsc/typecheck/src/template_symbol_builder.ts` L262–298 （▶ の行: 266–268, 271, 273, 275–276, 287–288, 290, 293–294, 296–298）

```ts
262 │   private getDirectiveSymbolsForDirectives(
263 │     boundDirectives: SymbolDirectiveMeta[],
264 │     span: ParseSourceSpan,
265 │   ): DirectiveSymbol[] {
266 ▶     const nodes = findAllMatchingNodes(this.typeCheckBlock, {
267 ▶       withSpan: span,
268 ▶       filter: isDirectiveDeclaration,
269 │     });
270 │ 
271 ▶     const hostDirectiveMap = new Map<string, HostDirectiveMeta>();
272 │     for (const d of boundDirectives) {
273 ▶       if (d.hostDirectives) {
274 │         for (const hd of d.hostDirectives) {
275 ▶           if (isHostDirectiveMetaForGlobalMode(hd)) {
276 ▶             const key = `${hd.directive.node.getSourceFile().fileName}#${hd.directive.node.name.text}`;
277 │             hostDirectiveMap.set(key, hd);
278 │           }
279 │         }
280 │       }
281 │     }
282 │ 
283 │     const symbols: DirectiveSymbol[] = [];
284 │     const seenDirectives = new Set<string>();
285 │     const sf = this.typeCheckBlock.getSourceFile();
286 │ 
287 ▶     for (const node of nodes) {
288 ▶       const id = readDirectiveIdFromComment(sf, node);
289 │       if (id === null) continue;
290 ▶       const meta = boundDirectives[id];
291 │       if (!meta) continue;
292 │ 
293 ▶       const ref = meta.getSymbolReference();
294 ▶       const refKey = `${ref.filePath}#${ref.name}`;
295 │ 
296 ▶       if (!seenDirectives.has(refKey)) {
297 ▶         const ref = meta.getSymbolReference();
298 ▶         const key = `${ref.filePath}#${ref.name}`;
```

📄 `angular/packages/compiler-cli/src/ngtsc/typecheck/src/template_symbol_builder.ts` L299–334 （▶ の行: 299–300, 311–313, 325, 328–329）

```ts
299 ▶         const hostMeta = hostDirectiveMap.get(key) || null;
300 ▶         const directiveSymbol: DirectiveSymbol = hostMeta
301 │           ? {
302 │               tcbLocation: this.getTcbLocationForNode(node),
303 │               ref,
304 │               selector: meta.selector,
305 │               isComponent: meta.isComponent,
306 │               ngModule: meta.getNgModule(),
307 │               kind: SymbolKind.Directive,
308 │               isStructural: meta.isStructural,
309 │               isInScope: true,
310 │               tsCompletionEntryInfos: null,
311 ▶               matchSource: MatchSource.HostDirective,
312 ▶               exposedInputs: hostMeta.inputs,
313 ▶               exposedOutputs: hostMeta.outputs,
314 │             }
315 │           : {
316 │               tcbLocation: this.getTcbLocationForNode(node),
317 │               ref,
318 │               selector: meta.selector,
319 │               isComponent: meta.isComponent,
320 │               ngModule: meta.getNgModule(),
321 │               kind: SymbolKind.Directive,
322 │               isStructural: meta.isStructural,
323 │               isInScope: true,
324 │               tsCompletionEntryInfos: null,
325 ▶               matchSource: MatchSource.Selector,
326 │             };
327 │ 
328 ▶         symbols.push(directiveSymbol);
329 ▶         seenDirectives.add(refKey);
330 │       }
331 │     }
332 │ 
333 │     return symbols;
334 │   }
```

1. **266〜269 行目：要素の範囲にある、ディレクティブの変数を全部**

   TCB の `var _t2 /*T:DIR:0*/ /*0,76*/ = null! as i0.Child` のような宣言です（コメントの読み書きは[第 7 回](07-tcx-completion.md)）。
2. **288〜291 行目：コメントの番号で、どのディレクティブか決める**

   `/*T:DIR:0*/` の `0` は、`BoundTarget` がその要素に返したディレクティブの並びの何番目かです。2026-04 の 13c8df67d9b から、型ではなくこの番号で突き合わせます。
3. **271〜281 行目と 299〜314 行目：ホストディレクティブ**

   付いたディレクティブの `hostDirectives` に挙がっているものは、`matchSource: HostDirective` と、外に見せる入力・出力の表を持つ記号にします。
4. **296〜298 行目：同じクラスは 1 回**

   294 行目で作った鍵と同じものを 297〜298 行目でもう一度作っています（同じ値なので動きは変わりません）。

## 3. 入力と出力：TCB の代入と subscribe を探す

📄 `angular/packages/compiler-cli/src/ngtsc/typecheck/src/template_symbol_builder.ts` L423–458 （▶ の行: 426, 431–433, 438, 442–444, 448, 452, 454–458）

```ts
423 │   private getSymbolOfInputBinding(
424 │     binding: TmplAstBoundAttribute | TmplAstTextAttribute,
425 │   ): InputBindingSymbol | DomBindingSymbol | null {
426 ▶     const consumer = this.boundTarget.getConsumerOfBinding(binding);
427 │     if (consumer === null) {
428 │       return null;
429 │     }
430 │ 
431 ▶     if (consumer instanceof TmplAstElement || consumer instanceof TmplAstTemplate) {
432 ▶       const host = this.getSymbol(consumer);
433 ▶       return host !== null ? {kind: SymbolKind.DomBinding, host} : null;
434 │     }
435 │ 
436 │     // Check if the consumer actually declares this binding as an input.
437 │     // Sometimes the BindingTarget will say a directive consumes it, but it's undeclared in the class.
438 ▶     if (!consumer.inputs.hasBindingPropertyName(binding.name)) {
439 │       return null;
440 │     }
441 │ 
442 ▶     const nodes = findAllMatchingNodes(this.typeCheckBlock, {
443 ▶       withSpan: binding.sourceSpan,
444 ▶       filter: isAssignment,
445 │     });
446 │     const bindings: BindingSymbol[] = [];
447 │     for (const node of nodes) {
448 ▶       if (!isAccessExpression(node.left)) {
449 │         continue;
450 │       }
451 │ 
452 ▶       const signalInputAssignment = unwrapSignalInputWriteTAccessor(node.left);
453 │       let fieldAccessExpr: ts.PropertyAccessExpression | ts.ElementAccessExpression;
454 ▶       // Signal inputs need special treatment because they are generated with an extra keyed
455 ▶       // access. E.g. `_t1.prop[WriteT_ACCESSOR_SYMBOL]`. Observations:
456 ▶       //   - The keyed access for the write type needs to be resolved for the "input type".
457 ▶       //   - The definition symbol of the input should be the input class member, and not the
458 ▶       //     internal write accessor. Symbol should resolve `_t1.prop`.
```

📄 `angular/packages/compiler-cli/src/ngtsc/typecheck/src/template_symbol_builder.ts` L459–497 （▶ の行: 460, 465–466, 469–470, 472, 476–477, 481, 485–487, 496）

```ts
459 │       let tcbLocation: TcbLocation;
460 ▶       if (signalInputAssignment !== null) {
461 │         // Note: If the field expression for the input binding refers to just an identifier,
462 │         // then we are handling the case of a temporary variable being used for the input field.
463 │         // This is the case with `honorAccessModifiersForInputBindings = false` and in those cases
464 │         // we cannot resolve the owning directive, similar to how we guard above with `isAccessExpression`.
465 ▶         if (ts.isIdentifier(signalInputAssignment.fieldExpr)) {
466 ▶           continue;
467 │         }
468 │ 
469 ▶         fieldAccessExpr = signalInputAssignment.fieldExpr;
470 ▶         tcbLocation = this.getTcbLocationForNode(fieldAccessExpr);
471 │       } else {
472 ▶         fieldAccessExpr = node.left;
473 │         tcbLocation = this.getTcbLocationForNode(fieldAccessExpr);
474 │       }
475 │ 
476 ▶       const target = this.getDirectiveSymbolForAccessExpression(fieldAccessExpr, consumer);
477 ▶       if (target === null) {
478 │         continue;
479 │       }
480 │ 
481 ▶       if (!consumer.inputs.hasBindingPropertyName(binding.name)) {
482 │         continue;
483 │       }
484 │ 
485 ▶       bindings.push({
486 ▶         tcbLocation,
487 ▶         tcbTypeLocation: this.getTcbSpanForNode(fieldAccessExpr),
488 │         kind: SymbolKind.Binding,
489 │         target,
490 │       });
491 │     }
492 │     if (bindings.length === 0) {
493 │       return null;
494 │     }
495 │ 
496 ▶     return {kind: SymbolKind.Input, bindings};
497 │   }
```

1. **431〜434 行目：要素が受け取るなら DomBinding**

   DOM のプロパティへの束縛は型チェックしないので、位置の無い記号を返します。
2. **438 行目：受け取るディレクティブが、その名前の入力を本当に持つか**

   437 行目のコメントのとおり、`BoundTarget` がそう言っても、クラスに入力が無い場合があります。481 行目で同じ確かめをループの中でもう一度しています（結果は同じ）。
3. **442〜450 行目：範囲の中の代入を探す**

   TCB の入力は `_t2.count[ɵINPUT_SIGNAL_BRAND_WRITE_TYPE] = …` のような代入です（[入力の型チェックの章](../typecheck/10-typecheck-inputs.md)）。
4. **452〜474 行目：signal の入力は 1 段外す**

   `unwrapSignalInputWriteTAccessor`（下の 801 行目）で `[ɵINPUT_SIGNAL_BRAND_WRITE_TYPE]` を外し、`_t2.count` を位置にします。2024-01 の 58b8a232d64（#54053「support jumping to definitions of signal-based inputs」）で入りました。
5. **465〜467 行目：一時変数への代入なら、あきらめる**

   461〜464 行目のコメントのとおり、`honorAccessModifiersForInputBindings` が偽（既定）で入力が private・protected・readonly のとき、TCB は直接代入できないので一時変数に代入します。その形では持ち主のディレクティブが分からないので、8576f161ae4 ではこの入力の記号は作られません（`null`）。

5 つ目の手順が、22.2.7 との違いです。新しい本家の 1445af58e6d は、コミットの説明によれば、一時変数の型を `(typeof _t1)["field"]` から `typeof _t1.field`（TypeScript がクラスのメンバーへの参照とみなす形）に変え、記号の側も一時変数の宣言からメンバーとディレクティブをたどるようにしたものです。22.2.7 の TCB（DEMO の下に全体）では、一時変数 `_t21` の型は `(typeof _t20)["secret"]` のままで、その次の文に `null! as typeof _t20.secret /*D:ignore*/` が足されており、記号の位置はこの `secret` を指します。DEMO の「readonly の入力 \[secret\]」は 22.2.7 の記録で、`Input` の記号が返り、型は `InputSignal<string>` です。8576f161ae4 の spec `should not throw when retrieving a symbol for a signal-input with restricted access`（type\_checker\_\_get\_symbol\_of\_template\_node\_spec.ts:1674）は、同じ形で `null` を期待しています。

📄 `angular/packages/compiler-cli/src/ngtsc/typecheck/src/template_symbol_builder.ts` L499–515 （▶ の行: 503–504, 506, 511–512）

```ts
499 │   private getDirectiveSymbolForAccessExpression(
500 │     fieldAccessExpr: ts.ElementAccessExpression | ts.PropertyAccessExpression,
501 │     meta: SymbolDirectiveMeta,
502 │   ): DirectiveSymbol | null {
503 ▶     return {
504 ▶       ref: meta.getSymbolReference(),
505 │       kind: SymbolKind.Directive,
506 ▶       tcbLocation: this.getTcbLocationForNode(fieldAccessExpr.expression),
507 │       isComponent: meta.isComponent,
508 │       isStructural: meta.isStructural,
509 │       selector: meta.selector,
510 │       ngModule: meta.getNgModule(),
511 ▶       matchSource: MatchSource.Selector,
512 ▶       isInScope: true, // TODO: this should always be in scope in this context, right?
513 │       tsCompletionEntryInfos: null,
514 │     };
515 │   }
```

📄 `angular/packages/compiler-cli/src/ngtsc/typecheck/src/template_symbol_builder.ts` L801–840 （▶ の行: 805, 808–810, 817–819, 825–827, 829, 834, 837–838）

```ts
801 │ function unwrapSignalInputWriteTAccessor(expr: ts.LeftHandSideExpression): null | {
802 │   fieldExpr: ts.ElementAccessExpression | ts.PropertyAccessExpression | ts.Identifier;
803 │   typeExpr: ts.ElementAccessExpression;
804 │ } {
805 ▶   // e.g. `_t2.inputA[i2.ɵINPUT_SIGNAL_BRAND_WRITE_TYPE]`
806 │   // 1. Assert that we are dealing with an element access expression.
807 │   // 2. Assert that we are dealing with a signal brand symbol access in the argument expression.
808 ▶   if (
809 ▶     !ts.isElementAccessExpression(expr) ||
810 ▶     !ts.isPropertyAccessExpression(expr.argumentExpression)
811 │   ) {
812 │     return null;
813 │   }
814 │ 
815 │   // Assert that the property access in the element access is a simple identifier and
816 │   // refers to `ɵINPUT_SIGNAL_BRAND_WRITE_TYPE`.
817 ▶   if (
818 ▶     !ts.isIdentifier(expr.argumentExpression.name) ||
819 ▶     expr.argumentExpression.name.text !== R3Identifiers.InputSignalBrandWriteType.name
820 │   ) {
821 │     return null;
822 │   }
823 │ 
824 │   // Assert that the expression is either:
825 ▶   //   - `_t2.inputA[ɵINPUT_SIGNAL_BRAND_WRITE_TYPE]` or (common case)
826 ▶   //   - or `_t2['input-A'][ɵINPUT_SIGNAL_BRAND_WRITE_TYPE]` (non-identifier input field names)
827 ▶   //   - or `_dirInput[ɵINPUT_SIGNAL_BRAND_WRITE_TYPE` (honorAccessModifiersForInputBindings=false)
828 │   // This is checked for type safety and to catch unexpected cases.
829 ▶   if (
830 │     !ts.isPropertyAccessExpression(expr.expression) &&
831 │     !ts.isElementAccessExpression(expr.expression) &&
832 │     !ts.isIdentifier(expr.expression)
833 │   ) {
834 ▶     throw new Error('Unexpected expression for signal input write type.');
835 │   }
836 │ 
837 ▶   return {
838 ▶     fieldExpr: expr.expression,
839 │     typeExpr: expr,
840 │   };
```

`getDirectiveSymbolForAccessExpression` は `_t2.count` の `_t2` の位置をディレクティブの位置にした記号を作ります。戻り値の型は `| null` ですが、`null` を返す道はなく、呼ぶ側の 404・477 行目の `null` の確かめは通りません。512 行目の TODO（「この文脈ではいつもスコープの中では？」）は、書き手の問いのまま残っています。`unwrapSignalInputWriteTAccessor` は 808〜822 行目で `[i2.ɵINPUT_SIGNAL_BRAND_WRITE_TYPE]` の形を確かめ、825〜827 行目の 3 つの形以外なら 834 行目で例外にします。

📄 `angular/packages/compiler-cli/src/ngtsc/typecheck/src/template_symbol_builder.ts` L336–373 （▶ の行: 337, 342–344, 348–349, 351, 355–358, 366–367, 370）

```ts
336 │   private getSymbolOfBoundEvent(eventBinding: TmplAstBoundEvent): OutputBindingSymbol | null {
337 ▶     const consumer = this.boundTarget.getConsumerOfBinding(eventBinding);
338 │     if (consumer === null) {
339 │       return null;
340 │     }
341 │ 
342 ▶     // Outputs in the TCB look like one of the two:
343 ▶     // * _t1["outputField"].subscribe(handler);
344 ▶     // * _t1.addEventListener(handler);
345 │     // Even with strict null checks disabled, we still produce the access as a separate statement
346 │     // so that it can be found here.
347 │     let expectedAccess: string;
348 ▶     if (consumer instanceof TmplAstTemplate || consumer instanceof TmplAstElement) {
349 ▶       expectedAccess = 'addEventListener';
350 │     } else {
351 ▶       const bindingPropertyNames = consumer.outputs.getByBindingPropertyName(eventBinding.name);
352 │       if (bindingPropertyNames === null || bindingPropertyNames.length === 0) {
353 │         return null;
354 │       }
355 ▶       // Note that we only get the expectedAccess text from a single consumer of the binding. If
356 ▶       // there are multiple consumers (not supported in the `boundTarget` API) and one of them has
357 ▶       // an alias, it will not get matched here.
358 ▶       expectedAccess = bindingPropertyNames[0].classPropertyName;
359 │     }
360 │ 
361 │     function filter(n: ts.Node): n is ts.PropertyAccessExpression | ts.ElementAccessExpression {
362 │       if (!isAccessExpression(n)) {
363 │         return false;
364 │       }
365 │ 
366 ▶       if (ts.isPropertyAccessExpression(n)) {
367 ▶         return n.name.getText() === expectedAccess;
368 │       } else {
369 │         return (
370 ▶           ts.isStringLiteral(n.argumentExpression) && n.argumentExpression.text === expectedAccess
371 │         );
372 │       }
373 │     }
```

📄 `angular/packages/compiler-cli/src/ngtsc/typecheck/src/template_symbol_builder.ts` L374–412 （▶ の行: 374–375, 381, 386–387, 396–397, 400, 403, 410–411）

```ts
374 ▶     const outputFieldAccesses = findAllMatchingNodes(this.typeCheckBlock, {
375 ▶       withSpan: eventBinding.keySpan,
376 │       filter,
377 │     });
378 │ 
379 │     const bindings: BindingSymbol[] = [];
380 │     for (const outputFieldAccess of outputFieldAccesses) {
381 ▶       if (consumer instanceof TmplAstTemplate || consumer instanceof TmplAstElement) {
382 │         if (!ts.isPropertyAccessExpression(outputFieldAccess)) {
383 │           continue;
384 │         }
385 │ 
386 ▶         const addEventListener = outputFieldAccess.name;
387 ▶         const target = this.getSymbol(consumer);
388 │ 
389 │         if (target === null) {
390 │           continue;
391 │         }
392 │ 
393 │         bindings.push({
394 │           kind: SymbolKind.Binding,
395 │           target,
396 ▶           tcbLocation: this.getTcbLocationForNode(addEventListener),
397 ▶           tcbTypeLocation: this.getTcbSpanForNode(addEventListener),
398 │         });
399 │       } else {
400 ▶         if (!ts.isElementAccessExpression(outputFieldAccess)) {
401 │           continue;
402 │         }
403 ▶         const target = this.getDirectiveSymbolForAccessExpression(outputFieldAccess, consumer);
404 │         if (target === null) {
405 │           continue;
406 │         }
407 │ 
408 │         bindings.push({
409 │           kind: SymbolKind.Binding,
410 ▶           target,
411 ▶           tcbLocation: this.getTcbLocationForNode(outputFieldAccess),
412 │           tcbTypeLocation: this.getTcbSpanForNode(outputFieldAccess),
```

出力は 342〜344 行目のとおり、TCB の `_t1["outputField"].subscribe(handler)`（ディレクティブ）か `_t1.addEventListener(handler)`（要素）の、アクセスの部分を探します。探す名前は 358 行目のクラスのプロパティ名で、355〜357 行目のコメントのとおり、複数のディレクティブが同じ出力を受け取るときは最初の 1 つの名前しか使いません。DEMO の `(picked)` は `_t2["picked"]`、`(input)` は `_t4.addEventListener` を指します。

## 4. 参照・変数・pipe と、式の残り

📄 `angular/packages/compiler-cli/src/ngtsc/typecheck/src/template_symbol_builder.ts` L517–543 （▶ の行: 518–520, 527–530, 540–541）

```ts
517 │   private getSymbolOfVariable(variable: TmplAstVariable): VariableSymbol | null {
518 ▶     const node = findFirstMatchingNode(this.typeCheckBlock, {
519 ▶       withSpan: variable.sourceSpan,
520 ▶       filter: ts.isVariableDeclaration,
521 │     });
522 │     if (node === null) {
523 │       return null;
524 │     }
525 │ 
526 │     let initializerNode: ts.Node | null = null;
527 ▶     if (ts.isForOfStatement(node.parent.parent)) {
528 ▶       initializerNode = node;
529 ▶     } else if (node.initializer !== undefined) {
530 ▶       initializerNode = node.initializer;
531 │     }
532 │ 
533 │     if (initializerNode === null) {
534 │       return null;
535 │     }
536 │ 
537 │     return {
538 │       kind: SymbolKind.Variable,
539 │       declaration: variable,
540 ▶       localVarLocation: this.getTcbLocationForNode(node.name),
541 ▶       initializerLocation: this.getTcbLocationForNode(initializerNode),
542 │     };
543 │   }
```

変数は、範囲の中の変数の宣言を探し、527〜528 行目で `for (const _t7 of …)` の形（`@for` の `item`）なら宣言そのものを、そうでなければ初期値（`_t15.$implicit` など）を初期値の位置にします。DEMO の `@for` の `item` は 2 つの位置が同じ `_t7` です。

📄 `angular/packages/compiler-cli/src/ngtsc/typecheck/src/template_symbol_builder.ts` L545–576 （▶ の行: 546, 551–552, 554–557, 562, 570–572, 574–575）

```ts
545 │   private getSymbolOfReference(ref: TmplAstReference): ReferenceSymbol | null {
546 ▶     const target = this.boundTarget.getReferenceTarget(ref);
547 │     if (target === null) {
548 │       return null;
549 │     }
550 │ 
551 ▶     if (target instanceof TmplAstElement && !this.typeCheckingConfig.checkTypeOfDomReferences) {
552 ▶       return null;
553 │     }
554 ▶     if (
555 ▶       !(target instanceof TmplAstElement) &&
556 ▶       !this.typeCheckingConfig.checkTypeOfNonDomReferences
557 ▶     ) {
558 │       return null;
559 │     }
560 │ 
561 │     // Find the node for the reference declaration, i.e. `var _t2 = _t1;`
562 ▶     let node = findFirstMatchingNode(this.typeCheckBlock, {
563 │       withSpan: ref.sourceSpan,
564 │       filter: ts.isVariableDeclaration,
565 │     });
566 │     if (node === null || node.initializer === undefined) {
567 │       return null;
568 │     }
569 │ 
570 ▶     let targetNode: ts.Node = node.initializer;
571 ▶     if (ts.isCallExpression(targetNode)) {
572 ▶       return null;
573 │     }
574 ▶     if (ts.isParenthesizedExpression(targetNode) && ts.isAsExpression(targetNode.expression)) {
575 ▶       targetNode = node.name;
576 │     }
```

📄 `angular/packages/compiler-cli/src/ngtsc/typecheck/src/template_symbol_builder.ts` L577–610 （▶ の行: 577, 580, 583, 586, 588–590, 598–599, 604）

```ts
577 ▶     const targetLocation: TcbLocation = {
578 │       tcbPath: this.tcbPath,
579 │       isShimFile: this.tcbIsShim,
580 ▶       positionInFile: this.getTcbPositionForNode(targetNode),
581 │     };
582 │ 
583 ▶     const referenceVarTcbLocation: TcbLocation = {
584 │       tcbPath: this.tcbPath,
585 │       isShimFile: this.tcbIsShim,
586 ▶       positionInFile: this.getTcbPositionForNode(node),
587 │     };
588 ▶     if (target instanceof TmplAstTemplate || target instanceof TmplAstElement) {
589 ▶       // Logic for checkTypeOfDomReferences is not strictly needed here because
590 ▶       // TCB generation will output `any` when it is disabled, which yields a null tsSymbol anyway.
591 │       return {
592 │         kind: SymbolKind.Reference,
593 │         target,
594 │         declaration: ref,
595 │         targetLocation,
596 │         referenceVarLocation: referenceVarTcbLocation,
597 │       };
598 ▶     } else {
599 ▶       const targetNode = target.directive.getSymbolReference();
600 │ 
601 │       return {
602 │         kind: SymbolKind.Reference,
603 │         declaration: ref,
604 ▶         target: targetNode,
605 │         targetLocation,
606 │         referenceVarLocation: referenceVarTcbLocation,
607 │       };
608 │     }
609 │   }
610 │ 
```

参照は、551〜559 行目で設定（`checkTypeOfDomReferences`・`checkTypeOfNonDomReferences`）が偽なら記号を作りません。571〜573 行目、初期値が呼び出しなら `null`、574〜576 行目、`(x as T)` の形なら変数の名前を指す先にします。指す先がディレクティブなら、598〜608 行目で `SymbolReference`（軽い参照）にします。2026-04 の c2f4b2af7c3（「decouple SymbolReference from AST nodes」）からこの形です。

📄 `angular/packages/compiler-cli/src/ngtsc/typecheck/src/template_symbol_builder.ts` L628–657 （▶ の行: 630–632, 634, 637, 639, 642, 645–646, 654–655）

```ts
628 │ 
629 │   private getSymbolOfPipe(expression: BindingPipe): PipeSymbol | null {
630 ▶     const methodAccessId = findFirstMatchingNode(this.typeCheckBlock, {
631 ▶       withSpan: expression.nameSpan,
632 ▶       filter: ts.isIdentifier,
633 │     });
634 ▶     if (methodAccessId === null || !ts.isPropertyAccessExpression(methodAccessId.parent)) {
635 │       return null;
636 │     }
637 ▶     const methodAccess = methodAccessId.parent;
638 │ 
639 ▶     const pipeVariableNode = methodAccess.expression;
640 │ 
641 │     return {
642 ▶       tcbLocation: this.getTcbLocationForNode(methodAccess),
643 │       kind: SymbolKind.Pipe,
644 │       classSymbol: {
645 ▶         tcbLocation: this.getTcbLocationForNode(pipeVariableNode),
646 ▶         isPipeClassSymbol: true,
647 │       },
648 │     };
649 │   }
650 │ 
651 │   private getSymbolOfTemplateExpression(
652 │     expression: AST,
653 │   ): VariableSymbol | ReferenceSymbol | ExpressionSymbol | LetDeclarationSymbol | null {
654 ▶     if (expression instanceof ASTWithSource) {
655 ▶       expression = expression.ast;
656 │     }
657 │ 
```

pipe は、pipe の名前の範囲にある識別子（`_pipe1.transform` の `transform`）を探し、その親の `_pipe1.transform` を位置に、`_pipe1` を 646 行目の印付きのクラスの記号にします。この印は 5 節の 383〜386 行目が使います。

📄 `angular/packages/compiler-cli/src/ngtsc/typecheck/src/template_symbol_builder.ts` L697–719 （▶ の行: 698–703, 709, 711–713, 715）

```ts
697 │ 
698 ▶     // Safe property reads can be emitted as optional chaining in the TCB.
699 ▶     // In that form, the full source span does not always map to a single node,
700 ▶     // so fall back to resolving from the property name span.
701 ▶     if (node === null && expression instanceof SafePropertyRead) {
702 ▶       const nameNode = findFirstMatchingNode(this.typeCheckBlock, {
703 ▶         withSpan: expression.nameSpan,
704 │         filter: anyNodeFilter,
705 │       });
706 │ 
707 │       if (nameNode !== null) {
708 │         node = nameNode;
709 ▶         while (
710 │           node.parent !== undefined &&
711 ▶           (ts.isParenthesizedExpression(node.parent) ||
712 ▶             ts.isNonNullExpression(node.parent) ||
713 ▶             (ts.isPropertyAccessExpression(node.parent) && node.parent.name === node))
714 │         ) {
715 ▶           node = node.parent;
716 │         }
717 │       }
718 │     }
719 │ 
```

📄 `angular/packages/compiler-cli/src/ngtsc/typecheck/src/template_symbol_builder.ts` L747–759 （▶ の行: 748–749, 755–756）

```ts
747 │ 
748 ▶   private getTcbSpanForNode(node: ts.Node): TcbLocation {
749 ▶     while (ts.isParenthesizedExpression(node)) {
750 │       node = node.expression;
751 │     }
752 │     return {
753 │       tcbPath: this.tcbPath,
754 │       isShimFile: this.tcbIsShim,
755 ▶       positionInFile: node.getStart(),
756 ▶       endInFile: node.getEnd(),
757 │     };
758 │   }
759 │ 
```

`a?.b` は、2026-04 の 47fcbc47046（「allow safe navigation to correctly narrow down nullables」）から TCB で `a?.b` の形（optional chaining）のまま書かれるようになり、式全体の範囲に 1 つの節点が対応しないことがあります。698〜700 行目のコメントのとおり、そのときは名前の範囲から探し、709〜716 行目で括弧・`!`・プロパティアクセスの親へ上ります。747〜758 行目の `getTcbSpanForNode` は、括弧を外した節点の始まりと終わりを `tcbTypeLocation` にします。

## 5. 位置から TypeScript の記号へ、と signal の判定

📄 `angular/packages/compiler-cli/src/ngtsc/typecheck/src/checker.ts` L222–242 （▶ の行: 223–224, 231–232, 234–238, 240）

```ts
222 │ function getTcbLocationForSymbol(symbol: Symbol | BindingSymbol | ClassSymbol): TcbLocation | null {
223 ▶   if ('tcbLocation' in symbol && symbol.tcbLocation !== undefined) {
224 ▶     return symbol.tcbLocation as TcbLocation;
225 │   }
226 │ 
227 │   if (!('kind' in symbol)) {
228 │     return null;
229 │   }
230 │ 
231 ▶   // For symbols that don't have a direct tcbLocation, we map to the appropriate location
232 ▶   // that historically provided the ts.Symbol or ts.Type properties.
233 │   switch (symbol.kind) {
234 ▶     case SymbolKind.Reference:
235 ▶       return symbol.targetLocation;
236 ▶     case SymbolKind.Variable:
237 ▶     case SymbolKind.LetDeclaration:
238 ▶       return symbol.initializerLocation;
239 │     default:
240 ▶       return null;
241 │   }
242 │ }
```

📄 `angular/packages/compiler-cli/src/ngtsc/typecheck/src/checker.ts` L340–376 （▶ の行: 341, 349, 351, 356–357, 367–368, 372–373）

```ts
340 │   getTsSymbolOfSymbol(symbol: Symbol | BindingSymbol | ClassSymbol): ts.Symbol | null {
341 ▶     const location = getTcbLocationForSymbol(symbol);
342 │     if (!location) {
343 │       return null;
344 │     }
345 │     const sf = this.programDriver.getProgram().getSourceFile(location.tcbPath);
346 │     if (!sf) {
347 │       return null;
348 │     }
349 ▶     let node: ts.Node = getTokenAtPosition(sf, location.positionInFile);
350 │     let bestMatch = node;
351 ▶     if (location.endInFile !== undefined) {
352 │       while (node && node.getEnd() <= location.endInFile) {
353 │         if (node.getStart() >= location.positionInFile) {
354 │           bestMatch = node;
355 │         }
356 ▶         if (node.getEnd() === location.endInFile && node.getStart() === location.positionInFile) {
357 ▶           bestMatch = node;
358 │           break;
359 │         }
360 │         node = node.parent;
361 │       }
362 │     }
363 │     node = bestMatch;
364 │ 
365 │     const typeChecker = this.programDriver.getProgram().getTypeChecker();
366 │ 
367 ▶     if ('kind' in symbol && symbol.kind === SymbolKind.Directive) {
368 ▶       const tsSymbol = this.getTsSymbolOfReference(symbol.ref, typeChecker);
369 │       if (tsSymbol) return tsSymbol;
370 │     }
371 │ 
372 ▶     if ('kind' in symbol && symbol.kind === SymbolKind.Reference) {
373 ▶       const tsSymbol = this.getTsSymbolOfReference(symbol.target, typeChecker);
374 │       if (tsSymbol) return tsSymbol;
375 │ 
376 │       if (ts.isCallExpression(node)) {
```

📄 `angular/packages/compiler-cli/src/ngtsc/typecheck/src/checker.ts` L377–415 （▶ の行: 377, 383–385, 389, 391, 393, 397, 400, 403–404, 407, 414）

```ts
377 ▶         return null;
378 │       }
379 │       // For other Reference targets (like Template), we just use the default fallback below
380 │       // which will get the symbol of the local variable (e.g. _t4).
381 │     }
382 │ 
383 ▶     if ('isPipeClassSymbol' in symbol && symbol.isPipeClassSymbol) {
384 ▶       const type = typeChecker.getTypeAtLocation(node);
385 ▶       if (type && type.getSymbol()) return type.getSymbol() || null;
386 │     }
387 │ 
388 │     let tsSymbol: ts.Symbol | undefined;
389 ▶     if (ts.isPropertyAccessExpression(node)) {
390 │       tsSymbol = typeChecker.getSymbolAtLocation(node.name);
391 ▶     } else if (ts.isCallExpression(node)) {
392 │       tsSymbol = typeChecker.getSymbolAtLocation(node.expression);
393 ▶     } else if (ts.isElementAccessExpression(node) && ts.isStringLiteral(node.argumentExpression)) {
394 │       const type = typeChecker.getTypeAtLocation(node.expression);
395 │       tsSymbol = typeChecker.getPropertyOfType(type, node.argumentExpression.text);
396 │     } else {
397 ▶       tsSymbol = typeChecker.getSymbolAtLocation(node);
398 │     }
399 │ 
400 ▶     if (tsSymbol !== undefined && tsSymbol.name.startsWith('_t')) {
401 │       // For synthetic variables like `_t1`, we do not want to return the synthetic declaration symbol itself.
402 │       // Instead, we fall back to its alias/type symbol.
403 ▶       let type = typeChecker.getTypeAtLocation(node);
404 ▶       tsSymbol = type.aliasSymbol ?? type.symbol;
405 │     }
406 │ 
407 ▶     if (tsSymbol === undefined && ts.isIdentifier(node) && node.text.startsWith('_t')) {
408 │       // For synthetic variables like `_t1` where getSymbolAtLocation fails, fall back to alias/type symbol.
409 │       let type = typeChecker.getTypeAtLocation(node);
410 │       tsSymbol = type.aliasSymbol ?? type.symbol;
411 │     }
412 │ 
413 │     // Fall back to the type's symbol.
414 ▶     return tsSymbol ?? typeChecker.getTypeAtLocation(node).symbol ?? null;
415 │   }
```

📄 `angular/packages/compiler-cli/src/ngtsc/typecheck/src/checker.ts` L417–447 （▶ の行: 421, 425, 431–433, 440, 446）

```ts
417 │   private getTsSymbolOfReference(
418 │     target: SymbolReference | TmplAstElement | TmplAstTemplate,
419 │     typeChecker: ts.TypeChecker,
420 │   ): ts.Symbol | null {
421 ▶     if (!target || !('filePath' in target)) {
422 │       return null;
423 │     }
424 │ 
425 ▶     const sf = this.programDriver.getProgram().getSourceFile(target.filePath);
426 │     if (!sf) {
427 │       return null;
428 │     }
429 │ 
430 │     const visit = (node: ts.Node): ts.ClassDeclaration | null => {
431 ▶       if (node.pos <= target.position && target.position < node.end) {
432 ▶         if (ts.isClassDeclaration(node)) {
433 ▶           return node;
434 │         }
435 │         return ts.forEachChild(node, visit) ?? null;
436 │       }
437 │       return null;
438 │     };
439 │ 
440 ▶     const classDecl = ts.forEachChild(sf, visit) ?? null;
441 │     if (!classDecl) {
442 │       return null;
443 │     }
444 │ 
445 │     const nameNode = classDecl.name ?? classDecl;
446 ▶     return typeChecker.getSymbolAtLocation(nameNode) ?? null;
447 │   }
```

1. **222〜242 行目：どの位置を使うか**

   `tcbLocation` があればそれ、参照なら指す先（235 行目）、変数と `@let` なら初期値（238 行目）です。
2. **349〜363 行目：位置から節点へ**

   その位置の字句から始めて、`endInFile` があれば範囲に収まる親へ上り、範囲がぴったり一致したら止まります。
3. **367〜370 行目・372〜381 行目：ディレクティブと参照は、クラスの宣言から**

   `getTsSymbolOfReference`（417〜447 行目）が、元のファイルの中でその位置を含むクラスの宣言を探し、名前の記号を返します。
4. **383〜386 行目：pipe のクラス**

   印の付いたクラスの記号なら、変数の型の記号（`UpperCasePipe`）です。
5. **388〜414 行目：節点の形で**

   プロパティアクセスなら名前、呼び出しなら呼ぶ式、`a["b"]` なら型のメンバー。400〜405 行目、TCB の合成の変数（`_t1` など）の記号になったら、その型の別名か型の記号に置き換えます。

DEMO では、`@for` の `item` の TypeScript の記号は `__object`（オブジェクトのリテラルの型の名前のない記号）です。初期値の位置が `_t7` で、400〜405 行目で型の記号に置き換わるためです。`@let doubled = total * 2` は `null` です。初期値の位置が `(` の字句で、記号も型の記号も無いからです。初期値がプロパティアクセスなら、その名前の記号になります（npm の `@angular/language-service` 22.2.7 で `@let total = items.length` の補完の候補の記号を尋ねると `length` でした）。

📄 `angular/packages/compiler-cli/src/ngtsc/typecheck/src/symbol_util.ts` L13–46 （▶ の行: 14–19, 23, 25–28, 35–36, 40–44）

```ts
13 │ /** Names of known signal functions. */
14 ▶ const SIGNAL_FNS = new Set([
15 ▶   'WritableSignal',
16 ▶   'Signal',
17 ▶   'InputSignal',
18 ▶   'InputSignalWithTransform',
19 ▶   'ModelSignal',
20 │ ]);
21 │ 
22 │ /** Returns whether a symbol is a reference to a signal. */
23 ▶ export function isSignalReference(symbol: Symbol, typeChecker: TemplateTypeChecker): boolean {
24 │   let location: TcbLocation | null = null;
25 ▶   if ('tcbLocation' in symbol) {
26 ▶     location = (symbol as any).tcbLocation;
27 ▶   } else if ('localVarLocation' in symbol) {
28 ▶     location = (symbol as any).localVarLocation;
29 │   }
30 │ 
31 │   if (location === null) {
32 │     return false;
33 │   }
34 │ 
35 ▶   // We can trick getTypeOfSymbol since it just checks 'tcbLocation'
36 ▶   const type = typeChecker.getTypeOfSymbol({tcbLocation: location} as any);
37 │   if (!type) return false;
38 │ 
39 │   return (
40 ▶     (symbol.kind === SymbolKind.Expression ||
41 ▶       symbol.kind === SymbolKind.Variable ||
42 ▶       symbol.kind === SymbolKind.LetDeclaration) &&
43 ▶     ((type.symbol !== undefined && isSignalSymbol(type.symbol)) ||
44 ▶       (type.aliasSymbol !== undefined && isSignalSymbol(type.aliasSymbol)))
45 │   );
46 │ }
```

📄 `angular/packages/compiler-cli/src/ngtsc/typecheck/src/symbol_util.ts` L47–66 （▶ の行: 49, 58–62）

```ts
47 │ 
48 │ /** Checks whether a symbol points to a signal. */
49 ▶ function isSignalSymbol(symbol: ts.Symbol): boolean {
50 │   const declarations = symbol.getDeclarations();
51 │ 
52 │   return (
53 │     declarations !== undefined &&
54 │     declarations.some((decl) => {
55 │       const fileName = decl.getSourceFile().fileName;
56 │ 
57 │       return (
58 ▶         (ts.isInterfaceDeclaration(decl) || ts.isTypeAliasDeclaration(decl)) &&
59 ▶         SIGNAL_FNS.has(decl.name.text) &&
60 ▶         (fileName.includes('@angular/core') ||
61 ▶           fileName.includes('angular2/rc/packages/core') ||
62 ▶           fileName.includes('bin/packages/core')) // for local usage in some tests
63 │       );
64 │     })
65 │   );
66 │ }
```

`isSignalReference` は、拡張診断の「signal を呼び忘れた補間」（[第 10 回](10-tcx-extended-signal-defer.md)）などが使う判定です。25〜29 行目で `tcbLocation` か `localVarLocation` を取り、35〜36 行目のコメントのとおり `{tcbLocation}` だけの偽の記号を `getTypeOfSymbol` に渡して型を得ます。40〜44 行目、式・変数・`@let` の記号で、型の記号か別名が 14〜20 行目の名前のインタフェースか型の別名で、58〜62 行目のとおり宣言のファイルのパスに `@angular/core`（またはテストの場所）を含むなら signal です。2024-03 の 62350950119（#54714）でここに移されました。

## 6. DEMO：テンプレートの節点を選んで getSymbolOfNode

> **🧪 DEMO — 節点を選ぶと、getSymbolOfNode の kind と主な欄、型と TypeScript の記号（記録）**
>
> これは記録です。npm の `@angular/compiler-cli` 22.2.7 で `enableTemplateTypeChecker` を真にした `NgCompiler` を作り、`getTemplate(App)` の R3 AST から節点を取り出して `getSymbolOfNode` を呼びました。位置は「ファイル:文字の位置 …手前の TCB の文字⟦その位置の字句（範囲があれば範囲）⟧」です。下に、このテンプレートの TCB の全体も載せています。
>
> ▶ [このデモはサイトで動かせます](https://angular-deep-dive-cyan.vercel.app/chapter/tcx-symbols)

記録から分かることです。

- 同じ「属性」でも、`title="t"` と `[value]="name"` は受け取るディレクティブが無いので `DomBinding`（位置なし）、`[count]` は Child の入力なので `Input` です（3 節の 431〜434 行目）。
- `(input)` は DOM のイベントでも `Output` の記号になり、target は要素、位置は `addEventListener` です（3 節の 381〜398 行目）。
- 式 `doubled` は、`getExpressionTarget` が `@let` の宣言を返すので、宣言を選んだときと同じ `LetDeclaration` の記号になります（[TemplateTypeChecker の章](../typecheck/19-typecheck-template-type-checker.md)の 658〜661 行目）。
- `<ng-content />` は `null` です。`getSymbol` の振り分けに `TmplAstContent` の道が無い（143 行目の TODO）からです。
- 「readonly の入力 \[secret\]」は、22.2.7 では `Input` の記号で、位置は TCB の `null! as typeof _t20.secret` の `secret`、型の位置は一時変数 `_t21` です。8576f161ae4 のソースでは、3 節の 465〜467 行目で `null` になります。

📄 `記録のスクリプト（rec-lib.mjs と rec-ch4.mjs。手元の作業フォルダで node rec-ch4.mjs <出力>）`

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

// ===== rec-ch4.mjs =====
// 第 4 回（tcx-symbols）の記録。`node rec-ch4.mjs <出力の .data.ts>`
// 1 つのテンプレートの中の要素・入力・出力・参照・@let・変数・式・pipe を選んで getSymbolOfNode を呼び、
// kind と主な欄、getTypeOfSymbol・getTsSymbolOfSymbol の結果、TCB の中の位置を写す。
import { withChecker, showLoc, ng, ts, SymbolKind, VERSION, writeDataTs } from './rec-lib.mjs';

const FILES = {
  'app.ts': `import {Component, Directive, input, output} from '@angular/core';
import {UpperCasePipe} from '@angular/common';

@Component({selector: 'app-child', exportAs: 'child', template: ''})
export class Child {
  count = input(0);
  picked = output<string>();
}

@Directive({selector: '[appSecret]'})
export class Secret {
  readonly secret = input('');
}

@Component({
  selector: 'app-root',
  imports: [Child, Secret, UpperCasePipe],
  templateUrl: './app.html',
})
export class App {
  total = 3;
  name = 'n';
  items = [{id: 1, label: 'a'}];
  onPick(v: string) {}
}
`,
  'app.html': `<app-child #c="child" [count]="total" (picked)="onPick($event)" title="t" />
<input #box [value]="name" (input)="name = box.value" />
@let doubled = total * 2;
@for (item of items; track item.id) {
  <span>{{ item.label | uppercase }}</span>
}
<ng-template #tpl let-x><i>{{ x }}</i></ng-template>
<p appSecret [secret]="name">{{ doubled }} {{ c.count() }}</p>
<ng-content />
`,
};

const is = (cls) => (n) => n instanceof cls;

/** 選ぶ節点（ラベル → テンプレートからの取り出し方） */
function pickers(tpl) {
  const els = [];
  const walk = (nodes) => {
    for (const n of nodes) {
      els.push(n);
      for (const k of ['children', 'branches']) if (Array.isArray(n[k])) walk(n[k]);
      if (n.item) els.push(n.item);
      if (Array.isArray(n.contextVariables)) els.push(...n.contextVariables);
    }
  };
  walk(tpl);
  const el = (name) => els.find((n) => n instanceof ng.TmplAstElement && n.name === name);
  const child = el('app-child');
  const input = el('input');
  const p = el('p');
  const forBlock = els.find(is(ng.TmplAstForLoopBlock));
  const span = forBlock.children.find(is(ng.TmplAstElement));
  const ngTpl = els.find(is(ng.TmplAstTemplate));
  const letDecl = els.find(is(ng.TmplAstLetDeclaration));
  const pText = p.children[0].value.ast; // Interpolation
  const spanText = span.children[0].value.ast;
  const assign = input.outputs[0].handler.ast ?? input.outputs[0].handler;
  return {
    element: { label: '要素 <app-child>', node: child },
    input: { label: '入力 [count]', node: child.inputs[0] },
    output: { label: '出力 (picked)', node: child.outputs[0] },
    textAttr: { label: '属性 title="t"', node: child.attributes[0] },
    refDir: { label: '参照 #c="child"', node: child.references[0] },
    refEl: { label: '参照 #box', node: input.references[0] },
    domProp: { label: 'DOM の [value]', node: input.inputs[0] },
    domEvent: { label: 'DOM の (input)', node: input.outputs[0] },
    assign: { label: '式 name = box.value', node: assign },
    letDecl: { label: '@let doubled', node: letDecl },
    letRead: { label: '式 doubled（@let を読む）', node: pText.expressions[0] },
    forItem: { label: '@for の item', node: forBlock.item },
    track: { label: 'track の item.id', node: forBlock.trackBy.ast },
    pipe: { label: 'pipe uppercase', node: spanText.expressions[0] },
    template: { label: '<ng-template #tpl>', node: ngTpl },
    letX: { label: 'let-x', node: ngTpl.variables[0] },
    refRead: { label: '式 c.count()', node: pText.expressions[1] },
    readonlyInput: { label: 'readonly の入力 [secret]', node: p.inputs[0] },
    content: { label: '<ng-content />', node: els.find(is(ng.TmplAstContent)) },
  };
}

function describe(sym, checker, compiler) {
  if (sym === null) return null;
  const tc = compiler.getCurrentProgram().getTypeChecker();
  const typeStr = (s) => {
    try {
      const t = checker.getTypeOfSymbol(s);
      return t ? tc.typeToString(t) : null;
    } catch (e) {
      return 'throw: ' + String(e.message).split('\n')[0];
    }
  };
  const tsName = (s) => {
    try {
      const t = checker.getTsSymbolOfSymbol(s);
      return t ? t.getName() : null;
    } catch (e) {
      return 'throw: ' + String(e.message).split('\n')[0];
    }
  };
  const loc = (l) => showLoc(compiler, l);
  const dir = (d) => `${d.ref.name}（${d.selector}${d.isComponent ? '、component' : ''}）@ ${loc(d.tcbLocation)}`;
  const fields = {};
  switch (sym.kind) {
    case SymbolKind.Element:
      fields.tcbLocation = loc(sym.tcbLocation);
      fields.directives = sym.directives.map(dir);
      break;
    case SymbolKind.Template:
      fields.directives = sym.directives.map(dir);
      break;
    case SymbolKind.Input:
    case SymbolKind.Output:
      fields.bindings = sym.bindings.map((b) => ({
        target: `${SymbolKind[b.target.kind]} ${b.target.ref?.name ?? b.target.templateNode?.name ?? ''}`,
        tcbLocation: loc(b.tcbLocation),
        tcbTypeLocation: loc(b.tcbTypeLocation),
        type: typeStr(b),
        tsSymbol: tsName(b),
      }));
      break;
    case SymbolKind.DomBinding:
      fields.host = `${SymbolKind[sym.host.kind]} <${sym.host.templateNode.name}>`;
      break;
    case SymbolKind.Reference:
      fields.declaration = '#' + sym.declaration.name;
      fields.target = sym.target.name !== undefined && sym.target.filePath !== undefined ? `SymbolReference ${sym.target.name}` : `TmplAst <${sym.target.name ?? sym.target.tagName}>`;
      fields.targetLocation = loc(sym.targetLocation);
      fields.referenceVarLocation = loc(sym.referenceVarLocation);
      break;
    case SymbolKind.Variable:
    case SymbolKind.LetDeclaration:
      fields.declaration = sym.declaration.name;
      fields.localVarLocation = loc(sym.localVarLocation);
      fields.initializerLocation = loc(sym.initializerLocation);
      break;
    case SymbolKind.Pipe:
      fields.tcbLocation = loc(sym.tcbLocation);
      fields.classSymbol = loc(sym.classSymbol.tcbLocation);
      fields.classTsSymbol = tsName(sym.classSymbol);
      break;
    case SymbolKind.Expression:
      fields.tcbLocation = loc(sym.tcbLocation);
      fields.tcbTypeLocation = loc(sym.tcbTypeLocation);
      break;
  }
  return {
    kind: SymbolKind[sym.kind],
    fields,
    type: sym.kind === SymbolKind.Input || sym.kind === SymbolKind.Output || sym.kind === SymbolKind.DomBinding || sym.kind === SymbolKind.Template ? null : typeStr(sym),
    tsSymbol: sym.kind === SymbolKind.Input || sym.kind === SymbolKind.Output || sym.kind === SymbolKind.DomBinding || sym.kind === SymbolKind.Template ? null : tsName(sym),
  };
}

const RECORDED = withChecker(FILES, {}, ({ checker, cls, compiler }) => {
  const app = cls('app.ts', 'App');
  const tpl = checker.getTemplate(app);
  const out = {};
  for (const [key, { label, node }] of Object.entries(pickers(tpl))) {
    let result;
    try {
      result = describe(checker.getSymbolOfNode(node, app), checker, compiler);
    } catch (e) {
      result = { thrown: String(e.message).split('\n')[0] };
    }
    out[key] = {
      label,
      nodeClass: node?.constructor?.name ?? null,
      span: node?.sourceSpan ? FILES['app.html'].slice(node.sourceSpan.start.offset ?? node.sourceSpan.start, node.sourceSpan.end.offset ?? node.sourceSpan.end) : null,
      result,
    };
  }
  const tcb = checker.getTypeCheckBlock(app);
  return { targets: out, tcb: tcb ? tcb.getText() : null };
});

writeDataTs(process.argv[2], `@angular/compiler-cli ${VERSION.full} の getSymbolOfNode を Node で動かした記録（rec-ch4.mjs）`, {
  RECORDED: { version: VERSION.full, files: FILES, ...RECORDED },
});
console.log('wrote', process.argv[2]);

```

## テストと直し方

| spec | describe / it | bazel のターゲット |
| --- | --- | --- |
| typecheck/test/type\_checker\_\_get\_symbol\_of\_template\_node\_spec.ts（3282 行） | describe `TemplateTypeChecker.getSymbolOfNode`（72 行目）。`templates`（157）、`for expressions`（668）、`pipes`（1272）、`input bindings`（1514）の it `should not throw when retrieving a symbol for a signal-input with restricted access`（1674）など | `//packages/compiler-cli/src/ngtsc/typecheck/test:test` |

### 手元で走らせた結果

📄 `ターミナル（../angular で）`

```
cd ../angular
pnpm bazel test //packages/compiler-cli/src/ngtsc/typecheck/test:test --nocache_test_results --test_output=all \
  '--test_arg=--filter=getSymbolOfNode'
```

📄 `出力（2026-12-03 に実行。抜粋）`

```
//packages/compiler-cli/src/ngtsc/typecheck/test:test
352 specs, 0 failures
//packages/compiler-cli/src/ngtsc/typecheck/test:test                    PASSED in 2.7s
```

352 件は、describe の名前に getSymbolOfNode を含む spec を、仮のファイルシステムごとに数えた数です。

### 直すとしたら

- `<ng-content>` と ICU の記号（143 行目の TODO）を作るなら、`getSymbol` の振り分けに道を足し、api/symbols.ts に新しい種類を足すことになります。TCB には `ng-content` の変数が無いので、位置を持たない記号（`TemplateSymbol` のような形）になります。
- 63 行目の `TemplateDeclarationSymbol` に `LetDeclarationSymbol` を足すと、言語サービスの 2 か所のキャストが実際の値に合います。
- 使われていない `TsNodeSymbolInfo`（91〜97 行目）と、`null` を返さない `getDirectiveSymbolForAccessExpression` の戻り値の型、297〜298 行目と 481 行目の重複は、動きを変えずに整理できます。固める spec は上の spec のままです。

## 聞かれそうな質問

**Q. 記号は ts.Symbol を持っていますか？**

持っていません。TCB の中の位置（`tcbLocation` と `tcbTypeLocation`）だけを持ち、型と TypeScript の記号は、尋ねられたときに `getTypeOfSymbol`・`getTsSymbolOfSymbol`（checker.ts:310〜415）が位置から引きます。

**Q. \[x\]="…" の記号が Input にならず DomBinding になるのは、どういうときですか？**

その束縛を受け取るのが要素かテンプレートのとき（431〜434 行目）です。受け取るディレクティブがあっても、クラスにその名前の入力が無ければ `null` です（438〜440 行目）。

**Q. private な入力に束縛した \[x\] の記号は取れますか？**

8576f161ae4 では取れません。strictInputAccessModifiers が偽なら TCB が一時変数に代入し、465〜467 行目であきらめるからです。npm の 22.2.7 と新しい本家では、一時変数の型（`typeof _t1.field`）からたどって取れます（DEMO の readonly の入力）。

**Q. #ref の記号が null になるのはいつですか？**

参照先が無いとき、要素への参照で `checkTypeOfDomReferences` が偽のとき、ディレクティブやテンプレートへの参照で `checkTypeOfNonDomReferences` が偽のとき（551〜559 行目）、TCB の初期値が呼び出しのとき（571〜573 行目）です。

**Q. あるテンプレートの値が signal かどうかは、どう判定していますか？**

symbol\_util.ts の `isSignalReference` が、記号の位置の型を引き、その型（か別名）の宣言が `@angular/core` の `Signal`・`WritableSignal`・`InputSignal`・`InputSignalWithTransform`・`ModelSignal` かを見ます（14〜20 行目と 58〜62 行目）。

## 読み終えて

- 記号は 14 種類（入力・出力の中の Binding を含む）で、どれも TCB の中の位置で表す。参照・変数・`@let` は「変数」と「指す先・初期値」の 2 つの位置を持つ
- `SymbolBuilder` はメタデータを 2 つのインタフェース越しに受け取り、TCB のコメント（範囲と `T:DIR:番号`）で節点を探す
- 入力は TCB の代入、出力は `["name"]` か `addEventListener` のアクセスを探す。signal の入力は 1 段外し、制限付きの入力は 8576f161ae4 では諦め、22.2.7 ではたどる
- `getTsSymbolOfSymbol` は位置の節点の形で記号を選び、TCB の合成の変数なら型の記号に置き換える

---

← 前: [スコープと import の候補：getPotentialTemplateDirectives から getPotentialImportsFor まで](03-tcx-checker-scope.md)  
次: [帯域外（OOB）の診断：TCB では言えない誤りを報告する](05-tcx-oob.md) →
