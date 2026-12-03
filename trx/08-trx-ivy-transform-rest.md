[目次](../README.md) › [コードを書き出す側の読み残し：translator・import の管理・JIT 向けの変換を行で埋める](README.md) › 第 8 回 / 全 12 回

# Ivy の変換の読み残し：trait の欄・TraitCompiler の入れ物・default import と $localize と @fileoverview

> transform/src の trait.ts・compilation.ts・api.ts・declaration.ts・transform.ts と imports/src/default.ts の未引用の部分：trait の 4 つの状態がそれぞれ持つ欄、TraitCompiler の handler 表と getAnalyzedRecords（差分ビルドへの引き継ぎ）・runAdditionalChecks（拡張診断と意味の検査を handler に回す）、IvyTransformationVisitor と transformIvySourceFile の受け渡し、default import を残す記録係（DefaultImportTracker）、ES5 向けの $localize の書き下しの設定が ConstantPool の文にしか渡らないこと、Closure の @fileoverview の付け替え。

angular/angular · 読了 約 12 分 · 発展 · [サイトで読む（デモが動きます）](https://angular-deep-dive-cyan.vercel.app/chapter/trx-ivy-transform-rest)

---

この章で分かること：ngtsc シリーズで読み残した transform/src の部分――trait の 4 つの状態がそれぞれ持つ欄、`TraitCompiler` の記録の入れ物と、それを外に渡す `getAnalyzedRecords`・`runAdditionalChecks`、Ivy の変換の残り（default import を残す記録係、`$localize` の書き下し、Closure の `@fileoverview`）を行で読みます。trait の状態が移る瞬間を本物のコンパイラで書き留め、成功・ぶつかり・解析の失敗・解決の失敗・`jit: true` で、どこで止まり .js がどうなるかを並べます。

読む対象は packages/compiler-cli/src/ngtsc/transform/ の index.ts・src/trait.ts・compilation.ts・api.ts・declaration.ts・transform.ts の未引用の行と、imports/src/default.ts です。状態の移り方の約束は[ngtsc 第 7 回（解析）](../ngtsc/07-ngtsc-trait-analyze.md)、resolve と compile は[第 8 回](../ngtsc/08-ngtsc-trait-resolve-compile.md)、Ivy の変換の 2 回の訪問は[第 12 回](../ngtsc/12-ngtsc-ivy-transform.md)、.d.ts の変換は[第 13 回](../ngtsc/13-ngtsc-dts-transform.md)で読みました。

1. [1. 出力 AST を直す（1）文](01-trx-translator-statements.md)
2. [2. 出力 AST を直す（2）式](02-trx-translator-expressions.md)
3. [3. AstFactory の約束](03-trx-ast-factory.md)
4. [4. TypeScriptAstFactory](04-trx-typescript-factory.md)
5. [5. 型の翻訳](05-trx-type-translator.md)
6. [6. ImportManager](06-trx-import-manager.md)
7. [7. import の使い回しと変換](07-trx-import-reuse.md)
8. **8. Ivy の変換の読み残し**（この章）
9. [9. signal の debugName](09-trx-signal-debug-name.md)
10. [10. JIT 向けのデコレーターの書き下し](10-trx-jit-downlevel.md)
11. [11. signal の input などの JIT 変換](11-trx-jit-initializer.md)
12. [12. spec と issue](12-trx-tests-issues.md)

## 1. transform の入口と、trait の状態ごとの欄

📄 `angular/packages/compiler-cli/src/ngtsc/transform/index.ts` L9–26 （▶ の行: 10–11, 13, 17, 23, 25–26）

```ts
 9 │ export * from './src/api';
10 ▶ export {aliasTransformFactory} from './src/alias';
11 ▶ export {ClassRecord, TraitCompiler} from './src/compilation';
12 │ export {
13 ▶   declarationTransformFactory,
14 │   DtsTransformRegistry,
15 │   IvyDeclarationDtsTransform,
16 │ } from './src/declaration';
17 ▶ export {
18 │   AnalyzedTrait,
19 │   PendingTrait,
20 │   ResolvedTrait,
21 │   SkippedTrait,
22 │   Trait,
23 ▶   TraitState,
24 │ } from './src/trait';
25 ▶ export {ivyTransformFactory} from './src/transform';
26 ▶ export {signalMetadataTransform} from './src/implicit_signal_debug_name_transform';
```

transform パッケージが外に出すのは、ngtsc の core が並べる 3 つの変換の工場（25 行目 `ivyTransformFactory`・10 行目 `aliasTransformFactory`・13 行目 `declarationTransformFactory`）と、26 行目の debugName の変換（[第 9 回](09-trx-signal-debug-name.md)）、11 行目の `TraitCompiler`、17〜24 行目の trait の型です。JIT 向けの変換は別の入口 transform/jit/index.ts です（[第 10 回](10-trx-jit-downlevel.md)）。

📄 `angular/packages/compiler-cli/src/ngtsc/transform/src/trait.ts` L37–49 （▶ の行: 40–41, 43, 47–48）

```ts
37 │ /**
38 │  * An Ivy aspect added to a class (for example, the compilation of a component definition).
39 │  *
40 ▶  * Traits are created when a `DecoratorHandler` matches a class. Each trait begins in a pending
41 ▶  * state and undergoes transitions as compilation proceeds through the various steps.
42 │  *
43 ▶  * In practice, traits are instances of the private class `TraitImpl` declared below. Through the
44 │  * various interfaces included in this union type, the legal API of a trait in any given state is
45 │  * represented in the type system. This includes any possible transitions from one type to the next.
46 │  *
47 ▶  * This not only simplifies the implementation, but ensures traits are monomorphic objects as
48 ▶  * they're all just "views" in the type system of the same object (which never changes shape).
49 │  */
```

📄 `angular/packages/compiler-cli/src/ngtsc/transform/src/trait.ts` L67–90 （▶ の行: 76, 81, 89）

```ts
67 │ /**
68 │  * The part of the `Trait` interface that's common to all trait states.
69 │  */
70 │ export interface TraitBase<D, A, S extends SemanticSymbol | null, R> {
71 │   /**
72 │    * Current state of the trait.
73 │    *
74 │    * This will be narrowed in the interfaces for each specific state.
75 │    */
76 ▶   state: TraitState;
77 │ 
78 │   /**
79 │    * The `DecoratorHandler` which matched on the class to create this trait.
80 │    */
81 ▶   handler: DecoratorHandler<D, A, S, R>;
82 │ 
83 │   /**
84 │    * The detection result (of `handler.detect`) which indicated that this trait applied to the
85 │    * class.
86 │    *
87 │    * This is mainly used to cache the detection between pre-analysis and analysis.
88 │    */
89 ▶   detected: DetectResult<D>;
90 │ }
```

📄 `angular/packages/compiler-cli/src/ngtsc/transform/src/trait.ts` L92–128 （▶ の行: 99, 105–108, 115, 127）

```ts
 92 │ /**
 93 │  * A trait in the pending state.
 94 │  *
 95 │  * Pending traits have yet to be analyzed in any way.
 96 │  */
 97 │ export interface PendingTrait<D, A, S extends SemanticSymbol | null, R>
 98 │   extends TraitBase<D, A, S, R> {
 99 ▶   state: TraitState.Pending;
100 │ 
101 │   /**
102 │    * This pending trait has been successfully analyzed, and should transition to the "analyzed"
103 │    * state.
104 │    */
105 ▶   toAnalyzed(
106 ▶     analysis: A | null,
107 ▶     diagnostics: ts.Diagnostic[] | null,
108 ▶     symbol: S,
109 │   ): AnalyzedTrait<D, A, S, R>;
110 │ 
111 │   /**
112 │    * During analysis it was determined that this trait is not eligible for compilation after all,
113 │    * and should be transitioned to the "skipped" state.
114 │    */
115 ▶   toSkipped(): SkippedTrait<D, A, S, R>;
116 │ }
117 │ 
118 │ /**
119 │  * A trait in the "skipped" state.
120 │  *
121 │  * Skipped traits aren't considered for compilation.
122 │  *
123 │  * This is a terminal state.
124 │  */
125 │ export interface SkippedTrait<D, A, S extends SemanticSymbol | null, R>
126 │   extends TraitBase<D, A, S, R> {
127 ▶   state: TraitState.Skipped;
128 │ }
```

📄 `angular/packages/compiler-cli/src/ngtsc/transform/src/trait.ts` L130–156 （▶ の行: 137–138, 144, 149, 155）

```ts
130 │ /**
131 │  * A trait in the "analyzed" state.
132 │  *
133 │  * Analyzed traits have analysis results available, and are eligible for resolution.
134 │  */
135 │ export interface AnalyzedTrait<D, A, S extends SemanticSymbol | null, R>
136 │   extends TraitBase<D, A, S, R> {
137 ▶   state: TraitState.Analyzed;
138 ▶   symbol: S;
139 │ 
140 │   /**
141 │    * Analysis results of the given trait (if able to be produced), or `null` if analysis failed
142 │    * completely.
143 │    */
144 ▶   analysis: Readonly<A> | null;
145 │ 
146 │   /**
147 │    * Any diagnostics that resulted from analysis, or `null` if none.
148 │    */
149 ▶   analysisDiagnostics: ts.Diagnostic[] | null;
150 │ 
151 │   /**
152 │    * This analyzed trait has been successfully resolved, and should be transitioned to the
153 │    * "resolved" state.
154 │    */
155 ▶   toResolved(resolution: R | null, diagnostics: ts.Diagnostic[] | null): ResolvedTrait<D, A, S, R>;
156 │ }
```

📄 `angular/packages/compiler-cli/src/ngtsc/transform/src/trait.ts` L158–191 （▶ の行: 168–169, 174, 179, 184, 190）

```ts
158 │ /**
159 │  * A trait in the "resolved" state.
160 │  *
161 │  * Resolved traits have been successfully analyzed and resolved, contain no errors, and are ready
162 │  * for the compilation phase.
163 │  *
164 │  * This is a terminal state.
165 │  */
166 │ export interface ResolvedTrait<D, A, S extends SemanticSymbol | null, R>
167 │   extends TraitBase<D, A, S, R> {
168 ▶   state: TraitState.Resolved;
169 ▶   symbol: S;
170 │ 
171 │   /**
172 │    * Resolved traits must have produced valid analysis results.
173 │    */
174 ▶   analysis: Readonly<A>;
175 │ 
176 │   /**
177 │    * Analysis may have still resulted in diagnostics.
178 │    */
179 ▶   analysisDiagnostics: ts.Diagnostic[] | null;
180 │ 
181 │   /**
182 │    * Diagnostics resulting from resolution are tracked separately from
183 │    */
184 ▶   resolveDiagnostics: ts.Diagnostic[] | null;
185 │ 
186 │   /**
187 │    * The results returned by a successful resolution of the given class/`DecoratorHandler`
188 │    * combination.
189 │    */
190 ▶   resolution: Readonly<R> | null;
191 │ }
```

| 状態 | 増える欄（型の上で読める） | 呼べる移り方 |
| --- | --- | --- |
| 共通（TraitBase） | `state`・`handler`・`detected`（76・81・89 行目） | — |
| Pending | なし | `toAnalyzed`・`toSkipped`（105・115 行目） |
| Skipped | なし（127 行目の state だけ） | なし（終わり） |
| Analyzed | `symbol`・`analysis`（null あり）・`analysisDiagnostics` | `toResolved`（155 行目） |
| Resolved | 上に加えて `resolveDiagnostics`・`resolution`（null あり）。`analysis` は null でない（174 行目） | なし（終わり） |

174 行目の「Resolved の `analysis` は null でない」は、型だけでなく `toResolved` の実行時の検査（trait.ts:230〜232、[ngtsc 第 7 回](../ngtsc/07-ngtsc-trait-analyze.md)）でも守られます。一方 190 行目の `resolution` は null でよく、記録の「@Component + @Injectable」では `InjectableDecoratorHandler` の trait が resolution null の Resolved になりました（`resolve` を持たない handler の道）。Skipped を新しく作る行が今のソースに無いことも第 7 回で確かめたとおりで、この章の記録でも一度も現れませんでした。

📄 `angular/packages/compiler-cli/src/ngtsc/transform/src/trait.ts` L264–274 （▶ の行: 268, 272）

```ts
264 │ 
265 │   /**
266 │    * Construct a new `TraitImpl` in the pending state.
267 │    */
268 ▶   static pending<D, A, S extends SemanticSymbol | null, R>(
269 │     handler: DecoratorHandler<D, A, S, R>,
270 │     detected: DetectResult<D>,
271 │   ): PendingTrait<D, A, S, R> {
272 ▶     return new TraitImpl(handler, detected) as PendingTrait<D, A, S, R>;
273 │   }
274 │ }
```

実体を作るのは 272 行目だけで、4 つの interface は同じ 1 つの `TraitImpl` を別の型で見る「窓」です（47〜48 行目のコメントの「monomorphic」は、オブジェクトの形が状態で変わらないので JavaScript エンジンが速く扱える、という意味）。43〜45 行目のとおり、許される移り方を型で表すのがこの作りの狙いです。

## 2. TraitCompiler の入れ物

📄 `angular/packages/compiler-cli/src/ngtsc/transform/src/compilation.ts` L74–84 （▶ の行: 77–78, 81–82）

```ts
74 │ /**
75 │  * The heart of Angular compilation.
76 │  *
77 ▶  * The `TraitCompiler` is responsible for processing all classes in the program. Any time a
78 ▶  * `DecoratorHandler` matches a class, a "trait" is created to represent that Angular aspect of the
79 │  * class (such as the class having a component definition).
80 │  *
81 ▶  * The `TraitCompiler` transitions each trait through the various phases of compilation, culminating
82 ▶  * in the production of `CompileResult`s instructing the compiler to apply various mutations to the
83 │  * class (like adding fields or type declarations).
84 │  */
```

📄 `angular/packages/compiler-cli/src/ngtsc/transform/src/compilation.ts` L110–127 （▶ の行: 112, 115–119, 121–122, 124–125）

```ts
110 │ 
111 │   constructor(
112 ▶     private handlers: DecoratorHandler<unknown, unknown, SemanticSymbol | null, unknown>[],
113 │     private reflector: ReflectionHost,
114 │     private perf: PerfRecorder,
115 ▶     private incrementalBuild: IncrementalBuild<ClassRecord, unknown>,
116 ▶     private compileNonExportedClasses: boolean,
117 ▶     private compilationMode: CompilationMode,
118 ▶     private dtsTransforms: DtsTransformRegistry,
119 ▶     private semanticDepGraphUpdater: SemanticDepGraphUpdater | null,
120 │     private sourceFileTypeIdentifier: SourceFileTypeIdentifier,
121 ▶     private emitDeclarationOnly: boolean,
122 ▶     private emitIntermediateTs: boolean,
123 │   ) {
124 ▶     for (const handler of handlers) {
125 ▶       this.handlersByName.set(handler.name, handler);
126 │     }
127 │   }
```

1. **112・124〜126 行目：handler を名前でも引けるようにする**

   `handlersByName` は、前のビルドの trait を引き継ぐ `adopt` が「古い handler と同じ名前の新しい handler」を探すのに使います（[ngtsc 第 14 回](../ngtsc/14-ngtsc-incremental.md)）。
2. **116〜117 行目：export されていないクラスと、コンパイルの種類**

   `compileNonExportedClasses` が偽なら、export されていない standalone でないクラスは analysis が null の Analyzed になります（記録の「export していないクラス」）。
3. **118・121〜122 行目：.d.ts の変換の登録簿と、出力の種類**

   `dtsTransforms` は compile が .d.ts に足すフィールドを預ける先です（[ngtsc 第 13 回](../ngtsc/13-ngtsc-dts-transform.md)）。

📄 `angular/packages/compiler-cli/src/ngtsc/transform/src/compilation.ts` L164–173 （▶ の行: 164, 166, 168, 172）

```ts
164 ▶         }
165 │ 
166 ▶         this.perf.eventCount(PerfEvent.TraitReuseAnalysis, priorWork.length);
167 │       } else {
168 ▶         this.filesWithoutTraits.add(sf);
169 │       }
170 │ 
171 │       // Skip the rest of analysis, as this file's prior traits are being reused.
172 ▶       return;
173 │     }
```

📄 `angular/packages/compiler-cli/src/ngtsc/transform/src/compilation.ts` L205–229 （▶ の行: 206, 208, 211, 215–216）

```ts
205 │ 
206 ▶   getAnalyzedRecords(): Map<ts.SourceFile, ClassRecord[]> {
207 │     const result = new Map<ts.SourceFile, ClassRecord[]>();
208 ▶     for (const [sf, classes] of this.fileToClasses) {
209 │       const records: ClassRecord[] = [];
210 │       for (const clazz of classes) {
211 ▶         records.push(this.classes.get(clazz)!);
212 │       }
213 │       result.set(sf, records);
214 │     }
215 ▶     for (const sf of this.filesWithoutTraits) {
216 ▶       result.set(sf, []);
217 │     }
218 │     return result;
219 │   }
220 │ 
221 │   /**
222 │    * Import a `ClassRecord` from a previous compilation (only to be used in global compilation
223 │    * modes)
224 │    *
225 │    * Traits from the `ClassRecord` have accurate metadata, but the `handler` is from the old program
226 │    * and needs to be updated (matching is done by name). A new pending trait is created and then
227 │    * transitioned to analyzed using the previous analysis. If the trait is in the errored state,
228 │    * instead the errors are copied over.
229 │    */
```

164〜172 行目は、差分ビルドで前の解析を使い回したファイルの続きで、trait の無かったファイルも `filesWithoutTraits` に入れてから解析を飛ばします。`getAnalyzedRecords` はそれと対になる「書き出し」で、215〜217 行目で trait の無いファイルを空の配列として入れます。呼ぶのは incremental/src/incremental.ts の 286 行目で、次のビルドの `priorAnalysisFor` がこの Map を引きます。空の配列が「解析済みで trait なし」、Map に無いことが「解析し直す」の印です（161〜169 行目の分かれ道。前半の 155〜163 行目は[ngtsc 第 14 回](../ngtsc/14-ngtsc-incremental.md)で引用）。

## 3. 型チェックのあとの検査を handler に回す

📄 `angular/packages/compiler-cli/src/ngtsc/transform/src/compilation.ts` L571–601 （▶ の行: 572, 574–576, 579–580, 582, 589, 593–594）

```ts
571 │ 
572 ▶   runAdditionalChecks(
573 │     sf: ts.SourceFile,
574 ▶     check: (
575 ▶       clazz: ts.ClassDeclaration,
576 ▶       handler: DecoratorHandler<unknown, unknown, SemanticSymbol | null, unknown>,
577 │     ) => ts.Diagnostic[] | null,
578 │   ): ts.Diagnostic[] {
579 ▶     if (this.compilationMode === CompilationMode.LOCAL) {
580 ▶       return [];
581 │     }
582 ▶     const classes = this.fileToClasses.get(sf);
583 │     if (classes === undefined) {
584 │       return [];
585 │     }
586 │ 
587 │     const diagnostics: ts.Diagnostic[] = [];
588 │     for (const clazz of classes) {
589 ▶       if (!isNamedClassDeclaration(clazz)) {
590 │         continue;
591 │       }
592 │       const record = this.classes.get(clazz)!;
593 ▶       for (const trait of record.traits) {
594 ▶         const result = check(clazz, trait.handler);
595 │         if (result !== null) {
596 │           diagnostics.push(...result);
597 │         }
598 │       }
599 │     }
600 │     return diagnostics;
601 │   }
```

📄 `angular/packages/compiler-cli/src/ngtsc/transform/src/api.ts` L179–189 （▶ の行: 180, 185）

```ts
179 │ 
180 ▶   extendedTemplateCheck?(
181 │     component: ts.ClassDeclaration,
182 │     extendedTemplateChecker: ExtendedTemplateChecker,
183 │   ): ts.Diagnostic[];
184 │ 
185 ▶   templateSemanticsCheck?(
186 │     component: ts.ClassDeclaration,
187 │     templateSemanticsChecker: TemplateSemanticsChecker,
188 │   ): ts.Diagnostic[];
189 │ 
```

`runAdditionalChecks` は「クラスと handler を受け取って診断を返す関数」を引数に取り、ファイルの中の全部の trait に当てるだけの道具です。呼ぶのは core/src/compiler.ts の 1284 行目（`templateSemanticsCheck`）と 1291 行目（`extendedTemplateCheck`）で、渡す関数の中で handler の 180・185 行目の任意のメソッドを呼びます。持っているのは `ComponentDecoratorHandler` だけなので、ほかの handler は `?.` で何もしません。拡張診断の中身は[型チェックの読み残し第 10 回](../tcx/10-tcx-extended-signal-defer.md)です。

- 579〜581 行目：local compilation（ファイルごとにコンパイルする特別な使い方）では、型の情報が揃わないので空を返します。
- 593 行目：`index`（2 節の下、[第 8 回](../ngtsc/08-ngtsc-trait-resolve-compile.md)）と違い、trait の状態を見ません。Resolved でない trait にも関数を当て、判断は呼ぶ側（handler）に任せます。

📄 `angular/packages/compiler-cli/src/ngtsc/transform/src/api.ts` L66–77 （▶ の行: 67, 70–71, 74–76）

```ts
66 │ /**
67 ▶  * Provides the interface between a decorator compiler from @angular/compiler and the Typescript
68 │  * compiler/transform.
69 │  *
70 ▶  * The decorator compilers in @angular/compiler do not depend on Typescript. The handler is
71 ▶  * responsible for extracting the information required to perform compilation from the decorators
72 │  * and Typescript source, invoking the decorator compiler, and returning the result.
73 │  *
74 ▶  * @param `D` The type of decorator metadata produced by `detect`.
75 ▶  * @param `A` The type of analysis metadata produced by `analyze`.
76 ▶  * @param `R` The type of resolution metadata produced by `resolve`.
77 │  */
```

📄 `angular/packages/compiler-cli/src/ngtsc/transform/src/api.ts` L289–298 （▶ の行: 290–291, 296）

```ts
289 │ 
290 ▶ export interface DtsTransform {
291 ▶   transformClass?(
292 │     clazz: ts.ClassDeclaration,
293 │     elements: ReadonlyArray<ts.ClassElement>,
294 │     reflector: ReflectionHost,
295 │     refEmitter: ReferenceEmitter,
296 ▶     imports: ImportManager,
297 │   ): ts.ClassDeclaration;
298 │ }
```

📄 `angular/packages/compiler-cli/src/ngtsc/transform/src/declaration.ts` L80–90 （▶ の行: 84, 86, 88–89）

```ts
80 │ 
81 │ /**
82 │  * Processes .d.ts file text and adds static field declarations, with types.
83 │  */
84 ▶ class DtsTransformer {
85 │   constructor(
86 ▶     private ctx: ts.TransformationContext,
87 │     private reflector: ReflectionHost,
88 ▶     private refEmitter: ReferenceEmitter,
89 ▶     private importRewriter: ImportRewriter,
90 │   ) {}
```

70〜72 行目のコメントが handler の役目を 1 文で言っています。@angular/compiler の各デコレーターのコンパイラは TypeScript に依らないので、TypeScript の構文木からメタデータを取り出して渡すのが handler です。74〜76 行目の `D`・`A`・`R` が trait の型引数（detect・analyze・resolve の結果）で、1 節の表の欄の型です。290〜297 行目の `DtsTransform` は .d.ts のクラスを書き換える約束で、296 行目のとおり `ImportManager`（[第 7 回](07-trx-import-reuse.md)の表の 2 行目の設定のもの）を受け取ります。

## 4. Ivy の変換の残り：設定の受け渡しと default import

📄 `angular/packages/compiler-cli/src/ngtsc/transform/src/transform.ts` L123–141 （▶ の行: 130, 133, 135–136, 138）

```ts
123 │ /**
124 │  * Visits all classes and performs transformation of corresponding TS nodes based on the Ivy
125 │  * compilation results (provided as an argument).
126 │  */
127 │ class IvyTransformationVisitor extends Visitor {
128 │   constructor(
129 │     private compilation: TraitCompiler,
130 ▶     private classCompilationMap: Map<ts.ClassDeclaration, CompileResult[]>,
131 │     private reflector: ReflectionHost,
132 │     private importManager: ImportManager,
133 ▶     private recordWrappedNodeExpr: RecordWrappedNodeFn<ts.Expression>,
134 │     private isClosureCompilerEnabled: boolean,
135 ▶     private isCore: boolean,
136 ▶     private deferrableImports: Set<ts.ImportDeclaration>,
137 │     private refEmitter: ReferenceEmitter | null,
138 ▶     private enableTypeReification: boolean,
139 │   ) {
140 │     super();
141 │   }
```

📄 `angular/packages/compiler-cli/src/ngtsc/transform/src/transform.ts` L320–335 （▶ の行: 328, 330, 332, 334–335）

```ts
320 │ /**
321 │  * A transformer which operates on ts.SourceFiles and applies changes from an `IvyCompilation`.
322 │  */
323 │ function transformIvySourceFile(
324 │   compilation: TraitCompiler,
325 │   context: ts.TransformationContext,
326 │   reflector: ReflectionHost,
327 │   importRewriter: ImportRewriter,
328 ▶   localCompilationExtraImportsTracker: LocalCompilationExtraImportsTracker | null,
329 │   file: ts.SourceFile,
330 ▶   isCore: boolean,
331 │   isClosureCompilerEnabled: boolean,
332 ▶   emitDeclarationOnly: boolean,
333 │   refEmitter: ReferenceEmitter | null,
334 ▶   enableTypeReification: boolean,
335 ▶   recordWrappedNode: RecordWrappedNodeFn<ts.Expression>,
```

どちらも引数を並べるだけですが、ここから何が渡るかで出力が変わります。130 行目の `classCompilationMap` は 1 回目の訪問の結果、135 行目の `isCore` は @angular/core 自身のコンパイルかどうか （真なら transform.ts:268 で import 元を問わずデコレーターを消す）、136 行目は @defer で遅らせる import、138 行目は `_experimentalEmitIntermediateTs` のときの型の注釈です。133 行目と 335 行目の `recordWrappedNode` が、次の default import の記録係です。

📄 `angular/packages/compiler-cli/src/ngtsc/transform/src/transform.ts` L499–509 （▶ の行: 503–506）

```ts
499 │ 
500 │ function createRecorderFn(
501 │   defaultImportTracker: DefaultImportTracker,
502 │ ): RecordWrappedNodeFn<ts.Expression> {
503 ▶   return (node) => {
504 ▶     const importDecl = getDefaultImportDeclaration(node);
505 ▶     if (importDecl !== null) {
506 ▶       defaultImportTracker.recordUsedImport(importDecl);
507 │     }
508 │   };
509 │ }
```

📄 `angular/packages/compiler-cli/src/ngtsc/imports/src/default.ts` L80–119 （▶ の行: 80, 88, 98, 103, 109–110, 112）

```ts
 80 ▶   recordUsedImport(importDecl: ts.ImportDeclaration): void {
 81 │     if (importDecl.importClause) {
 82 │       const sf = getSourceFile(importDecl);
 83 │ 
 84 │       // Add the default import declaration to the set of used import declarations for the file.
 85 │       if (!this.sourceFileToUsedImports.has(sf.fileName)) {
 86 │         this.sourceFileToUsedImports.set(sf.fileName, new Set<ts.ImportClause>());
 87 │       }
 88 ▶       this.sourceFileToUsedImports.get(sf.fileName)!.add(importDecl.importClause);
 89 │     }
 90 │   }
 91 │ 
 92 │   /**
 93 │    * Get a `ts.TransformerFactory` which will preserve default imports that were previously marked
 94 │    * as used.
 95 │    *
 96 │    * This transformer must run after any other transformers which call `recordUsedImport`.
 97 │    */
 98 ▶   importPreservingTransformer(): ts.TransformerFactory<ts.SourceFile> {
 99 │     return (context) => {
100 │       let clausesToPreserve: Set<ts.Declaration> | null = null;
101 │ 
102 │       return (sourceFile) => {
103 ▶         const clausesForFile = this.sourceFileToUsedImports.get(sourceFile.fileName);
104 │ 
105 │         if (clausesForFile !== undefined) {
106 │           for (const clause of clausesForFile) {
107 │             // Initialize the patch lazily so that apps that
108 │             // don't use default imports aren't patched.
109 ▶             if (clausesToPreserve === null) {
110 ▶               clausesToPreserve = loadIsReferencedAliasDeclarationPatch(context);
111 │             }
112 ▶             clausesToPreserve?.add(clause);
113 │           }
114 │         }
115 │ 
116 │         return sourceFile;
117 │       };
118 │     };
119 │   }
```

1. **なぜ要るか**

   `import Dep from './dep'` の `Dep` を、コンストラクタの引数の型としてしか使っていないと、TypeScript は import を消します。ところが ɵfac は `ɵɵinject(Dep)` と値で使います。名前空間の import（`i0`）なら足せますが、default import は CommonJS などで名前が変わるので足せない、と default.ts:43〜71 のコメントが説明しています。そこで、ユーザーが書いた default import を「参照あり」にして残します。
2. **504〜506 行目：翻訳の途中で記録する**

   annotations/common/src/util.ts の 66〜68 行目が、default import の型から作った `WrappedNodeExpr` に import 宣言を貼っておき、translator が `WrappedNodeExpr` を TypeScript に直すたびに `recordWrappedNode` を呼びます。ここでそれを取り出して 88 行目でファイルごとの集合に入れます。
3. **98〜116 行目：最後の変換で「参照あり」にする**

   prepareEmit は Ivy の変換・alias の変換のあとに `importPreservingTransformer()` を置きます（core/src/compiler.ts:851）。110 行目は[第 7 回](07-trx-import-reuse.md)の 4 節と同じ emit resolver の上書きです。記録の「default import の型をコンストラクタで使う」では import が残り、Angular のクラスでない「比べる」では消えました。

## 5. $localize の書き下しと、Closure の @fileoverview

📄 `angular/packages/compiler-cli/src/ngtsc/transform/src/transform.ts` L411–426 （▶ の行: 414–415, 418–419, 424–425）

```ts
411 │ /**
412 │  * Compute the correct target output for `$localize` messages generated by Angular
413 │  *
414 ▶  * In some versions of TypeScript, the transformation of synthetic `$localize` tagged template
415 ▶  * literals is broken. See https://github.com/microsoft/TypeScript/issues/38485
416 │  *
417 │  * Here we compute what the expected final output target of the compilation will
418 ▶  * be so that we can generate ES5 compliant `$localize` calls instead of relying upon TS to do the
419 ▶  * downleveling for us.
420 │  */
421 │ function getLocalizeCompileTarget(
422 │   context: ts.TransformationContext,
423 │ ): Exclude<ts.ScriptTarget, ts.ScriptTarget.JSON> {
424 ▶   const target = context.getCompilerOptions().target || ts.ScriptTarget.ES2015;
425 ▶   return target !== ts.ScriptTarget.JSON ? target : ts.ScriptTarget.ES2015;
426 │ }
```

この関数の結果は transform.ts:380 で `downlevelTranslatedCode` になり、381〜388 行目（[reify と emit の章](../compiler/16-compiler-reify-emit.md)で引用）の **ConstantPool の文**の翻訳だけに渡ります （`downlevelTaggedTemplates` でタグ付きテンプレートを `__makeTemplateObject` の呼び出しに、`downlevelVariableDeclarations` で `let` を `var` に。[第 2 回](02-trx-translator-expressions.md)）。クラスのフィールドの翻訳の設定（transform.ts:157〜160、[ngtsc 第 12 回](../ngtsc/12-ngtsc-ivy-transform.md)で引用）には入っていません。

記録の「target ES5」では、`$localize` は ɵcmp の `consts` の関数（フィールドの初期値）の中にあり、ConstantPool の文ではありませんでした。出力の `templateObject_1 || (templateObject_1 = __makeTemplateObject(…))` は TypeScript 自身がタグ付きテンプレートを書き下した形です（ファイルの頭に TypeScript の `__makeTemplateObject` の定義が付く）。414〜415 行目のコメントが避けたかった TypeScript の不具合（microsoft/TypeScript#38485）はこの記録では起きず、この関数の設定は `$localize` に届いていません。TypeScript 6 では ES5 そのものが非推奨で、`ignoreDeprecations: "6.0"` を付けないと通りません。

📄 `angular/packages/compiler-cli/src/ngtsc/transform/src/transform.ts` L34–45 （▶ の行: 36, 41–44）

```ts
34 │ const NO_DECORATORS = new Set<ts.Decorator>();
35 │ 
36 ▶ const CLOSURE_FILE_OVERVIEW_REGEXP = /\s+@fileoverview\s+/i;
37 │ 
38 │ /**
39 │  * Metadata to support @fileoverview blocks (Closure annotations) extracting/restoring.
40 │  */
41 ▶ interface FileOverviewMeta {
42 ▶   comments: ts.SynthesizedComment[];
43 ▶   host: ts.Statement;
44 ▶   trailing: boolean;
45 │ }
```

📄 `angular/packages/compiler-cli/src/ngtsc/transform/src/transform.ts` L428–445 （▶ の行: 430, 432, 436–438, 440–441）

```ts
428 │ function getFileOverviewComment(statements: ts.NodeArray<ts.Statement>): FileOverviewMeta | null {
429 │   if (statements.length > 0) {
430 ▶     const host = statements[0];
431 │     let trailing = false;
432 ▶     let comments = ts.getSyntheticLeadingComments(host);
433 │     // If @fileoverview tag is not found in source file, tsickle produces fake node with trailing
434 │     // comment and inject it at the very beginning of the generated file. So we need to check for
435 │     // leading as well as trailing comments.
436 ▶     if (!comments || comments.length === 0) {
437 ▶       trailing = true;
438 ▶       comments = ts.getSyntheticTrailingComments(host);
439 │     }
440 ▶     if (comments && comments.length > 0 && CLOSURE_FILE_OVERVIEW_REGEXP.test(comments[0].text)) {
441 ▶       return {comments, host, trailing};
442 │     }
443 │   }
444 │   return null;
445 │ }
```

📄 `angular/packages/compiler-cli/src/ngtsc/transform/src/transform.ts` L447–478 （▶ の行: 455–457, 459, 464–465, 469）

```ts
447 │ function insertFileOverviewComment(
448 │   sf: ts.SourceFile,
449 │   fileoverview: FileOverviewMeta,
450 │ ): ts.SourceFile {
451 │   const {comments, host, trailing} = fileoverview;
452 │   // If host statement is no longer the first one, it means that extra statements were added at the
453 │   // very beginning, so we need to relocate @fileoverview comment and cleanup the original statement
454 │   // that hosted it.
455 ▶   if (sf.statements.length > 0 && host !== sf.statements[0]) {
456 ▶     if (trailing) {
457 ▶       ts.setSyntheticTrailingComments(host, undefined);
458 │     } else {
459 ▶       ts.setSyntheticLeadingComments(host, undefined);
460 │     }
461 │ 
462 │     // Note: Do not use the first statement as it may be elided at runtime.
463 │     // E.g. an import declaration that is type only.
464 ▶     const commentNode = ts.factory.createNotEmittedStatement(sf);
465 ▶     ts.setSyntheticLeadingComments(commentNode, comments);
466 │ 
467 │     return ts.factory.updateSourceFile(
468 │       sf,
469 ▶       [commentNode, ...sf.statements],
470 │       sf.isDeclarationFile,
471 │       sf.referencedFiles,
472 │       sf.typeReferenceDirectives,
473 │       sf.hasNoDefaultLib,
474 │       sf.libReferenceDirectives,
475 │     );
476 │   }
477 │   return sf;
478 │ }
```

1. **tsickle の約束**

   Closure Compiler 向けに TypeScript を変換する tsickle は、ファイルの先頭の文に `@fileoverview` の**合成コメント**（`setSyntheticLeadingComments` で付けたもの）を置きます。Closure はこのコメントがファイルの先頭にあることを求めます。
2. **430〜441 行目：先頭の文の合成コメントを探す**

   前に付いていなければ後ろ（436〜438 行目）も見て、36 行目の正規表現に合えば、コメントと持ち主の文を覚えます。ソースに手で書いた `/** @fileoverview */` は合成コメントではないので、ここでは拾いません。
3. **455〜476 行目：持ち主が先頭でなくなっていたら付け替える**

   [第 7 回](07-trx-import-reuse.md)の 4 節のとおり、新しい import と ConstantPool の定数は「もとの import」のすぐ後ろに入ります。tsickle の持ち主の文は import ではないので、その後ろに押し出されます。457〜460 行目で元のコメントを外し、464〜465 行目で何も出力しない文（`NotEmittedStatement`）に付けて先頭に置きます。462〜463 行目のコメントのとおり、先頭の import に付けないのは、型だけの import なら消えてコメントも道連れになるからです。

記録の「Closure」の組は、test/ngtsc/ngtsc\_spec.ts の 11611 行目の it と同じく、Angular の変換の前に「tsickle の代わり」の変換を入れたものです。`annotateForClosureCompiler: true` ではコメントが先頭に、偽では 2 つの import の下に来ました（transform.ts:392 が、偽のときは探さずに null にする）。

## 6. デモ：trait の移り変わりと出力

> **🧪 記録：@angular/compiler-cli 22.2.7 の TraitCompiler と Ivy の変換**
>
> 記録のスクリプト rec-ch8.mjs は、1 回目のコンパイルで `TraitImpl` と `TraitCompiler` の prototype を取り出し、`detectTraits`・`toAnalyzed`・`toResolved`・`toSkipped`・`compile` を「元のメソッドを呼んだあとに 1 行書き留める」関数で包みました。そのうえで場面ごとに `NgtscProgram` で診断を取り、emit しています。共通部分 lib.mjs は[第 7 回](07-trx-import-reuse.md)に載せています。22.2.7 の bundle のこの章の関数は、8576f161ae4 のソースと同じ処理でした。
>
> Pending → Analyzed → Resolved と進み、compile が ɵfac・ɵcmp を返す。
>
> ▶ [このデモはサイトで動かせます](https://angular-deep-dive-cyan.vercel.app/chapter/trx-ivy-transform-rest)

📄 `記録のスクリプト rec-ch8.mjs`

```js
// 第 8 回の記録：NgtscProgram で emit しながら、trait の状態の移り変わりを記録する。
// TraitImpl と TraitCompiler の prototype のメソッドを包み（中身はそのまま呼ぶ）、
// 「どのクラスの・どの handler の trait が・どの状態に移ったか」を順に書き留める。
import path from 'node:path';
import { ts, NgtscProgram, ngtscEmit, makeDir, writeFiles, removeDir, tsOptions, scrub, writeData, SITE, readSelf } from './lib.mjs';

const log = [];
const owner = new WeakMap(); // trait → クラス名
let patched = false;

function patch(ngp) {
  if (patched) return;
  const compilation = ngp.compiler.ensureAnalyzed(); // 1 回目（下見）だけ、prototype を取り出すために呼ぶ
  const tc = compilation.traitCompiler;
  const TC = Object.getPrototypeOf(tc);
  const anyRecord = [...tc.classes.values()][0];
  const TI = Object.getPrototypeOf(anyRecord.traits[0]);
  const wrap = (proto, name, after) => {
    const orig = proto[name];
    proto[name] = function (...args) {
      const r = orig.apply(this, args);
      after.call(this, r, args);
      return r;
    };
  };
  wrap(TC, 'detectTraits', function (traits, [clazz]) {
    for (const t of traits ?? []) {
      owner.set(t, clazz.name.text);
      log.push(`${clazz.name.text} / ${t.handler.name}: Pending（detectTraits）`);
    }
    const rec = this.recordFor(clazz);
    if (rec?.metaDiagnostics) log.push(`${clazz.name.text}: metaDiagnostics ${rec.metaDiagnostics.length} 件、traits を空にする`);
  });
  const diag = (d) => (d && d.length ? `、診断 ${d.map((x) => 'NG' + String(x.code).slice(3)).join(' ')}` : '');
  wrap(TI, 'toAnalyzed', function (_r, [analysis, diagnostics]) {
    log.push(`${owner.get(this)} / ${this.handler.name}: Pending → Analyzed（analysis ${analysis === null ? 'null' : 'あり'}${diag(diagnostics)}）`);
  });
  wrap(TI, 'toResolved', function (_r, [resolution, diagnostics]) {
    log.push(`${owner.get(this)} / ${this.handler.name}: Analyzed → Resolved（resolution ${resolution === null ? 'null' : 'あり'}${diag(diagnostics)}）`);
  });
  wrap(TI, 'toSkipped', function () {
    log.push(`${owner.get(this)} / ${this.handler.name}: Pending → Skipped`);
  });
  wrap(TC, 'compile', function (r, [clazz]) {
    log.push(`compile(${clazz.name.text}) → ${r === null ? 'null（変換しない）' : r.map((f) => f.name).join('・')}`);
  });
  patched = true;
}

// 下見：prototype を取り出す
ngtscEmit({ 'w.ts': `import {Injectable} from '@angular/core';\n@Injectable() export class W {}\n` }, {}, (ngp) => patch(ngp));

const S = [];
function add(group, key, label, files, note, ngOptions = {}, pick = ['demo.js']) {
  log.length = 0;
  const r = ngtscEmit(files, ngOptions, () => log.push('--- 解析（analyzeAsync / analyzeSync）'));
  const states = log.slice();
  const blocks = Object.entries(files).map(([name, text]) => ({ title: `入力 ${name}`, text, start: 1 }));
  blocks.push({ title: 'trait の移り変わり（記録の順）', text: states.join('\n') });
  blocks.push({ title: '診断', text: r.diagnostics.length ? r.diagnostics.join('\n') : '（なし）' });
  for (const p of pick) blocks.push({ title: `書き出された ${p}`, text: r.out.get(p) ?? '（無し）' });
  S.push({ group, key, label, note: note + (Object.keys(ngOptions).length ? ` 設定: ${JSON.stringify(ngOptions)}` : ''), blocks });
}

add('trait', 'cmp', '@Component（成功）', { 'demo.ts': `import {Component} from '@angular/core';

@Component({selector: 'app-demo', template: '<p>hi</p>'})
export class Demo {}
` }, 'Pending → Analyzed → Resolved と進み、compile が ɵfac・ɵcmp を返す。');

add('trait', 'two', '@Component + @Injectable（2 つの trait）', { 'demo.ts': `import {Component, Injectable} from '@angular/core';

@Injectable()
@Component({selector: 'app-demo', template: ''})
export class Demo {}
` }, 'PRIMARY（Component）と SHARED（Injectable）は同じクラスに並べられる。trait が 2 つ、compile の結果は handler ごと。');

add('trait', 'collide', '@Component + @Directive（ぶつかる）', { 'demo.ts': `import {Component, Directive} from '@angular/core';

@Directive({selector: '[x]'})
@Component({selector: 'app-demo', template: ''})
export class Demo {}
` }, 'PRIMARY が 2 つ。detectTraits が metaDiagnostics を置き、traits を空にするので、どの trait も Analyzed にならない。');

add('trait', 'fatal', '解析で投げる（引数がオブジェクトでない）', { 'demo.ts': `import {Component} from '@angular/core';

const meta: any = {};
@Component(meta)
export class Demo {}
` }, 'handler.analyze が FatalDiagnosticError を投げ、analysis が null の Analyzed になる。resolve はそれを飛ばし（Resolved にならない）、compile は null。');

add('trait', 'analysisErr', '解析の診断つき（template が無い）', { 'demo.ts': `import {Component} from '@angular/core';

@Component({selector: 'app-demo'})
export class Demo {}
` }, 'NG2001 は投げずに診断として返る。analysis があるので Resolved まで進むが、compile は誤りの診断を持つ trait を飛ばすので null。');

add('trait', 'resolveErr', '解決で失敗（standalone でないものを imports に）', { 'demo.ts': `import {Component, Directive} from '@angular/core';

@Directive({selector: '[x]', standalone: false})
export class NotStandalone {}

@Component({selector: 'app-demo', template: '<p x></p>', imports: [NotStandalone]})
export class Demo {}
` }, 'resolve の診断を持った Resolved になる。');

add('trait', 'nonExported', 'export していないクラス（compileNonExportedClasses: false）', { 'demo.ts': `import {Directive} from '@angular/core';

@Directive({selector: '[x]', standalone: false})
class Hidden {}
export const keep = Hidden;
` }, 'analyzeTrait が analysis を null にして Analyzed にする。', { compileNonExportedClasses: false });

add('trait', 'jit', 'jit: true のコンポーネント', { 'demo.ts': `import {Component} from '@angular/core';

@Component({selector: 'app-demo', template: '<p>hi</p>', jit: true})
export class Demo {}
` }, 'handler が jit: true を見て解析の結果を返さないので、analysis が null の Analyzed で止まる。compile は null で、デコレーターが残る（JIT の変換は第 10・11 回）。');

add('既定の import', 'defaultImport', 'default import の型をコンストラクタで使う', {
  'dep.ts': `export default class Dep {}
`,
  'demo.ts': `import {Injectable} from '@angular/core';
import Dep from './dep';

@Injectable({providedIn: 'root'})
export class Svc {
  constructor(private dep: Dep) {}
}
` }, 'ɵfac の中の Dep は WrappedNodeExpr で、翻訳のときに 499〜510 行目の recordWrappedNode が DefaultImportTracker に記録する。importPreservingTransformer がその import を消させない。');

add('既定の import', 'defaultImportPlain', '比べる：Angular のクラスでない', {
  'dep.ts': `export default class Dep {}
`,
  'demo.ts': `import Dep from './dep';

export class Plain {
  constructor(private dep: Dep) {}
}
` }, '型の位置でしか使っていないので、TypeScript が import を消す。');

const i18n = { 'demo.ts': `import {Component} from '@angular/core';

@Component({selector: 'app-demo', template: '<p i18n>Hello {{ name }}</p>'})
export class Demo { name = 'x'; }
` };
add('$localize', 'es2022', 'target ES2022', i18n, '$localize はタグ付きテンプレートのまま。');
add('$localize', 'es5', 'target ES5（TypeScript 6 では ignoreDeprecations が要る）', i18n, '380 行目は ConstantPool の文の翻訳だけに downlevel の設定を渡す。$localize は ɵcmp の consts（フィールドの初期値）の中にあり、177〜182 行目の翻訳には渡らないので、記録では TypeScript 自身が __makeTemplateObject と templateObject_1 に書き下した。', { target: ts.ScriptTarget.ES5, ignoreDeprecations: '6.0' });

// Closure：tsickle の代わりに、Angular の変換の前に @fileoverview の合成コメントを先頭に置く変換を入れる
// （test/ngtsc/ngtsc_spec.ts の 'should preserve fileoverview comments' と同じ形）
function withFakeTsickle(source, closure) {
  const dir = makeDir();
  try {
    writeFiles(dir, { 'demo.ts': source });
    const options = tsOptions(dir, { annotateForClosureCompiler: closure });
    const out = new Map();
    const host = ts.createCompilerHost(options);
    host.writeFile = (f, t) => out.set(path.basename(f), t);
    const ngp = new NgtscProgram([path.join(dir, 'demo.ts')], options, host);
    const transformers = ngp.compiler.prepareEmit().transformers;
    transformers.before.unshift((ctx) => (sf) => {
      const fo = ctx.factory.createNotEmittedStatement(sf);
      ts.setSyntheticLeadingComments(fo, [{ kind: ts.SyntaxKind.MultiLineCommentTrivia, text: '*\n * @fileoverview tsickle が付けたコメント\n ', pos: -1, end: -1, hasTrailingNewLine: true }]);
      return ctx.factory.updateSourceFile(sf, [fo, ...sf.statements]);
    });
    ngp.getTsProgram().emit(undefined, undefined, undefined, undefined, transformers);
    return scrub(out.get('demo.js'), dir);
  } finally {
    removeDir(dir);
  }
}
const closureSrc = `import {Component} from '@angular/core';

@Component({selector: 'app-demo', template: '<p>{{ 1 }}</p>'})
export class Demo {}
`;
for (const [key, label, closure, note] of [
  ['closureOn', 'annotateForClosureCompiler: true', true, '392 行目でコメントを持つ文（host）を覚え、405 行目で、新しい import が前に入って host が先頭でなくなったので、コメントを NotEmittedStatement に移して先頭に置き直す。'],
  ['closureOff', 'annotateForClosureCompiler: false（比べる）', false, '392 行目が null なので置き直さない。@fileoverview が import の下に来る。'],
]) {
  S.push({ group: 'Closure', key, label, note: note + ' 記録のスクリプトが Angular の変換の前に「tsickle の代わり」の変換を入れた。', blocks: [
    { title: '入力 demo.ts', text: closureSrc, start: 1 },
    { title: '書き出された demo.js', text: withFakeTsickle(closureSrc, closure) },
  ] });
}

writeData(`${SITE}/trx-ivy-transform-rest.data.ts`, '第 8 回の記録（手元の記録のスクリプト rec-ch8.mjs と共通部分 lib.mjs を走らせた出力）', {
  SCENES: S,
  RECORD_SCRIPT: readSelf(new URL(import.meta.url).pathname),
});
for (const s of S) console.log('=== ' + s.key + '\n' + s.blocks.filter((b) => !b.title.startsWith('入力')).map((b) => `# ${b.title}\n${b.text}`).join('\n'));

```

- `compile` は Angular のクラスでない `Dep` や `Plain` にも呼ばれ、null を返します（1 回目の訪問がファイルの全クラスを渡すため。compilation.ts:662〜668）。
- 「解析の診断つき」は Resolved まで進んでも、compile が誤りの診断を持つ trait を飛ばすので（compilation.ts:676〜682、[第 8 回](../ngtsc/08-ngtsc-trait-resolve-compile.md)）、.js にはデコレーターが残ります。
- 「ぶつかる」は trait が 1 つも作られず、Pending すら記録されません（detectTraits が traits を空にする）。

## テストと直し方

- transform/test/compilation\_spec.ts の it は 9 個で、`runInEachFileSystem` で 4 回ずつ走り 36 件になります。`should not run decoration handlers against declaration files`（79 行目）、compilation mode の 3 つ（254・279・304 行目）、local compilation の 3 つ（388・402・416 行目）、`should skip non-exported non-standalone components`（437 行目）・`should not skip non-exported standalone components`（511 行目）です。
- trait.ts には自分の spec がありません。状態の移り方の約束（型と trait.ts:255〜262 の検査）を直接確かめる it は無く、`getAnalyzedRecords`・`runAdditionalChecks` は test/ngtsc の差分ビルドと拡張診断の it が間接に通します。
- @fileoverview は test/ngtsc/ngtsc\_spec.ts の `should preserve fileoverview comments`（11611 行目）、default import は test/ngtsc/incremental\_spec.ts の `should retain default imports that have been converted into a value expression`（866 行目）が固めています。

📄 `ターミナル（8576f161ae4 の作業木で実行）`

```
cd <作業木>
pnpm bazel test //packages/compiler-cli/src/ngtsc/transform/test:test \
  --nocache_test_results --test_output=all
```

📄 `出力（抜粋）`

```
==================== Test output for //packages/compiler-cli/src/ngtsc/transform/test:test:
36 specs, 0 failures
//packages/compiler-cli/src/ngtsc/transform/test:test                    PASSED in 0.7s
（compilation_spec.ts の 9 の it × 4 つのファイルシステム。2026-12-04 に実行）
```

1. **$localize の書き下しを効かせたいなら**

   transform.ts:157〜160 の `translateOptions` にも `downlevelTaggedTemplates`・`downlevelVariableDeclarations` を渡す形が考えられます。その前に、TypeScript 6 で ES5 が非推奨になった今もこの道が要るかを、ES5 の target の it（test/ngtsc の i18n の it に `target: ES5` の場面）で確かめます。
2. **trait の状態の検査を固めるなら**

   transform/test に trait\_spec.ts を作り、`Trait.pending` から `toResolved` を直接呼ぶと trait.ts:258 の文で投げること、analysis が null の Analyzed から `toResolved` を呼ぶと trait.ts:231 で投げることを確かめる it を足します。

## 聞かれそうな質問

**Q. trait が Resolved なら、必ず ɵcmp などが出力されますか。**

されません。compile は Resolved でも analysis・resolve の診断に誤りがあれば飛ばします（compilation.ts:676〜682）。記録の「解析の診断つき」「解決で失敗」は Resolved でしたが、.js はデコレーターのままでした。

**Q. Resolved の resolution が null なのは失敗ですか。**

いいえ。`resolve` を持たない handler（記録では `InjectableDecoratorHandler`）は resolution null の Resolved になります。190 行目の型が null を許しています。

**Q. default import した型をコンストラクタで使うと、なぜ import が消えないのですか。**

翻訳のたびに transform.ts の 504〜506 行目が default import を記録し、最後の `importPreservingTransformer` が emit resolver の判定を上書きするからです（default.ts:98〜116）。

**Q. 拡張診断は、どこから handler に届きますか。**

core/src/compiler.ts の `runAdditionalChecks` が、`TraitCompiler.runAdditionalChecks`（571〜601 行目）に「handler の `extendedTemplateCheck` を呼ぶ関数」を渡し、ファイルの全 trait に当てます。

**Q. @fileoverview を付け替えるのは、どんなときですか。**

`annotateForClosureCompiler` が真で、先頭の文に tsickle の合成コメントがあり、新しい import などでその文が先頭でなくなったときです（430〜441 行目と 455 行目）。

## 読み終えて

- trait の 4 つの状態は 1 つの `TraitImpl` を別の型で見る窓で、Resolved だけが「analysis は null でない」を約束します。
- `getAnalyzedRecords` は差分ビルドの引き継ぎ、`runAdditionalChecks` は拡張診断と意味の検査を handler に回す道具です。
- default import は足せないので、ユーザーの import を emit resolver の上書きで残します。
- `$localize` の書き下しの設定は ConstantPool の文にしか渡らず、記録の ES5 では TypeScript が自分で書き下しました。

---

← 前: [import を使い回す道と、書き換えを当てる変換](07-trx-import-reuse.md)  
次: [signal に debugName を自動で足す変換](09-trx-signal-debug-name.md) →
