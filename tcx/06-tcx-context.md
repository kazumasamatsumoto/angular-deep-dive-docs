[目次](../README.md) › [テンプレート型チェックの読み残し：TemplateTypeChecker・記号・帯域外の診断・拡張診断を行で埋める](README.md) › 第 6 回 / 全 12 回

# TCB をどこに書くか：TypeCheckContext・shim・Environment

> typecheck/src/context.ts・api/context.ts・tcb\_adapter.ts・type\_check\_file.ts・tcb\_util.ts（一部）・source.ts・line\_mappings.ts・tcb\_print.ts：inline の要否の 3 段と InliningMode の 3 つ（ng build・言語サービスの CopySourceToTcb・Error）の掛け合わせ、ファイルごと・shim ごとの記録、元のファイルへの差し込みと import の足し方、TCB に渡すメタデータ、テンプレートの位置の対応表。

angular/angular · 読了 約 13 分 · 発展 · [サイトで読む（デモが動きます）](https://angular-deep-dive-cyan.vercel.app/chapter/tcx-context)

---

この章で分かること：テンプレートの TCB（Type Check Block）が**元の .ts に差し込まれるか、隣の shim（`.ngtypecheck.ts`）に書かれるか**を、InliningMode（ng build の InlineOps・言語サービスの CopySourceToTcb・どちらもできない Error）と入力の組み合わせで確かめ、その途中で使われる記録の形（ファイルごと・shim ごとのデータ）、import の足し方、TCB へ渡すメタデータの作り方、位置の対応表を行で読みます。

読む対象は typecheck/api/context.ts、typecheck/src/context.ts・tcb\_util.ts（一部）・type\_check\_file.ts・tcb\_adapter.ts・source.ts・line\_mappings.ts・tcb\_print.ts です。`addDirective` が置き場所を決める分岐（context.ts:322〜420）と `finalize` は[テンプレート型チェック第 3 回](../typecheck/03-typecheck-context.md)、`Environment` と `extractReferenceMetadata` は[第 5 回](../typecheck/05-typecheck-environment.md)で読みました。ここではその周りの、まだ引いていない行を埋めます。

1. [1. TemplateTypeCheckerImpl の状態](01-tcx-checker-state.md)
2. [2. 診断を集めて返す](02-tcx-checker-diagnostics.md)
3. [3. スコープと import の候補](03-tcx-checker-scope.md)
4. [4. テンプレートの中を記号に直す](04-tcx-symbols.md)
5. [5. 帯域外（OOB）の診断](05-tcx-oob.md)
6. **6. TCB をどこに書くか**（この章）
7. [7. 補完の候補を出す](07-tcx-completion.md)
8. [8. TCB の小道具](08-tcx-tcb-utils.md)
9. [9. 型チェックの設定と API](09-tcx-api.md)
10. [10. 拡張診断（1）](10-tcx-extended-signal-defer.md)
11. [11. 拡張診断（2）](11-tcx-extended-rest.md)
12. [12. spec と issue](12-tcx-tests-issues.md)

## 1. 入口の約束：TemplateContext と TypeCheckContext

📄 `angular/packages/compiler-cli/src/ngtsc/typecheck/api/context.ts` L25–56 （▶ の行: 26, 28, 31, 34, 37, 40, 43, 47, 49, 52, 55）

```ts
25 │ /** Contextuable data for type checking the template of a component. */
26 ▶ export interface TemplateContext {
27 │   /** AST nodes representing the template. */
28 ▶   nodes: TmplAstNode[];
29 │ 
30 │   /** Describes the origin of the template text. Used for mapping errors back. */
31 ▶   sourceMapping: SourceMapping;
32 │ 
33 │   /** `ParseSourceFile` associated with the template. */
34 ▶   file: ParseSourceFile;
35 │ 
36 │   /** Errors produced while parsing the template. */
37 ▶   parseErrors: ParseError[] | null;
38 │ 
39 │   /** Pipes available within the template. */
40 ▶   pipes: Map<string, PipeMeta>;
41 │ 
42 │   /** Whether the template preserves whitespaces. */
43 ▶   preserveWhitespaces: boolean;
44 │ }
45 │ 
46 │ /** Contextual data for type checking the host bindings of a directive. */
47 ▶ export interface HostBindingsContext {
48 │   /** AST node representing the host element of the directive. */
49 ▶   node: TmplAstHostElement;
50 │ 
51 │   /** Directives present on the host element. */
52 ▶   directives: DirectiveMeta[];
53 │ 
54 │   /** Describes the source of the host bindings. Used for mapping errors back. */
55 ▶   sourceMapping: SourceMapping;
56 │ }
```

コンポーネントのハンドラー（annotations/component）が型チェックに渡すのはこの 2 つの箱です。`TemplateContext` は、28 行目の解析済みのノード、31 行目の `sourceMapping`（テンプレートがどこに書かれていたか。インラインの文字列か templateUrl か）、34 行目の `ParseSourceFile`（テンプレートの文字列そのもの）、37 行目の解析の誤り、40 行目の「名前 → pipe」の表、43 行目の空白の扱いです。`HostBindingsContext` は host の束縛を 1 つの要素（`TmplAstHostElement`）として見たもので、49 行目のノード、52 行目のその要素に付くディレクティブ、55 行目の位置の元です。

📄 `angular/packages/compiler-cli/src/ngtsc/typecheck/api/context.ts` L58–96 （▶ の行: 62, 66–68, 80, 84–86, 94–95）

```ts
58 │ /**
59 │  * A currently pending type checking operation, into which templates for type-checking can be
60 │  * registered.
61 │  */
62 ▶ export interface TypeCheckContext {
63 │   /**
64 │    * Register a directive to be potentially be type-checked.
65 │    *
66 ▶    * Directives registered via `addDIrective` are available for checking, but might be skipped if
67 ▶    * checking of that class is not required. This can happen for a few reasons, including if it was
68 ▶    * previously checked and the prior results are still valid.
69 │    *
70 │    * @param ref a `Reference` to the directive class which yielded this template.
71 │    * @param binder an `R3TargetBinder` which encapsulates the scope of this template, including all
72 │    * available directives.
73 │    * @param schemas Schemas that will apply when checking the directive.
74 │    * @param templateContext Contextual information necessary for checking the template.
75 │    * Only relevant for component classes.
76 │    * @param hostBindingContext Contextual information necessary for checking the host bindings of
77 │    * a directive.
78 │    * @param isStandalone a boolean indicating whether the directive is standalone.
79 │    */
80 ▶   addDirective(
81 │     ref: Reference<ClassDeclaration<ts.ClassDeclaration>>,
82 │     binder: R3TargetBinder<TypeCheckableDirectiveMeta>,
83 │     schemas: SchemaMetadata[],
84 ▶     templateContext: TemplateContext | null,
85 ▶     hostBindingContext: HostBindingsContext | null,
86 ▶     isStandalone: boolean,
87 │   ): void;
88 │ }
89 │ 
90 │ /**
91 │  * Interface to trigger generation of type-checking code for a program given a new
92 │  * `TypeCheckContext`.
93 │  */
94 ▶ export interface ProgramTypeCheckAdapter {
95 ▶   typeCheck(sf: ts.SourceFile, ctx: TypeCheckContext): void;
96 │ }
```

1. **80〜87 行目：受け口は addDirective だけ**

   66〜68 行目のコメントのとおり、登録したクラスが必ず型チェックされるとは限りません（前の結果が使えるときは飛ばす。実装の context.ts:244 の `shouldCheckClass`）。コメントの 66 行目は `addDIrective` と綴りを誤り、実装の context.ts:234 のコメントは今も「Implements `TypeCheckContext.addTemplate`」と古い名前を指しています。
2. **94〜96 行目：ファイルごとに呼ぶ係**

   `ProgramTypeCheckAdapter.typeCheck(sf, ctx)` は「このファイルのクラスを全部 ctx に登録して」の約束です。実装は TraitCompiler で、ファイルの各クラスの handler の `typeCheck` を呼び、それが `addDirective` を呼びます（[第 3 回](../typecheck/03-typecheck-context.md)の 1 節）。呼ぶ側は checker.ts:1052 です（[第 1 回](01-tcx-checker-state.md)）。

## 2. 置き場所の 3 択と、3 つのモード

📄 `angular/packages/compiler-cli/src/ngtsc/typecheck/src/tcb_util.ts` L78–100 （▶ の行: 81–82, 88, 94, 99）

```ts
 78 │ /**
 79 │  * Indicates whether a particular component requires an inline type check block.
 80 │  *
 81 ▶  * This is not a boolean state as inlining might only be required to get the best possible
 82 ▶  * type-checking, but the component could theoretically still be checked without it.
 83 │  */
 84 │ export enum TcbInliningRequirement {
 85 │   /**
 86 │    * There is no way to type check this component without inlining.
 87 │    */
 88 ▶   MustInline,
 89 │ 
 90 │   /**
 91 │    * Inlining should be used due to the component's generic bounds, but a non-inlining fallback
 92 │    * method can be used if that's not possible.
 93 │    */
 94 ▶   ShouldInlineForGenericBounds,
 95 │ 
 96 │   /**
 97 │    * There is no requirement for this component's TCB to be inlined.
 98 │    */
 99 ▶   None,
100 │ }
```

`requiresInlineTypeCheckBlock`（tcb\_util.ts:102〜127、[第 16 回](../typecheck/16-typecheck-diagnostics-mapping.md)で引用）がこの 3 つのどれかを返し、81〜82 行目のコメントのとおり、真偽ではなく「どうしても要る（88 行目）・あった方がよい（94 行目）・要らない（99 行目）」の 3 段です。これに、型チェックのプログラムを作る係（ProgramDriver）の `inliningMode` が掛け合わされます。モードは program\_driver/src/api.ts:38〜42 の 3 つで、ng build の `TsCreateProgramDriver` は InlineOps（ts\_create\_program\_driver.ts:213）、言語サービスは CopySourceToTcb（language-service/src/language\_service.ts:1057）です。Error を使う driver は 8576f161ae4 の ngtsc と言語サービスの中にはなく、typecheck/testing の設定（testing/index.ts:715）で使われます。

記録（7 節のデモ）で確かめた置き場所の表です。「demo.ts」は元のファイルに差し込まれたこと、「shim」は `demo.ngtypecheck.ts` に書かれたことを指します。

| 入力 | 要否 | InlineOps | Error | CopySourceToTcb |
| --- | --- | --- | --- | --- |
| export したコンポーネント | None | shim | shim | shim |
| export していないコンポーネント | MustInline | demo.ts | NG8900（TCB なし） | shim（元をコピー） |
| 制約に export していない型 | ShouldInline… | demo.ts | shim（型引数 any） | shim（元をコピー） |
| export していない pipe | MustInline | demo.ts | NG8900 | shim（元をコピー） |
| export していないディレクティブ | MustInline（22.2.7） | demo.ts | NG8900 | shim（元をコピー） |
| ジェネリックなディレクティブ | None | shim + demo.ts に ngTypeCtor | shim（`RowsDir<any>`） | shim（`RowsDir<any>`） |

> [!WARNING]
> **ハマりどころ**
>
> 「export していないディレクティブ」の行は、引用している 8576f161ae4 と記録の 22.2.7 で違います。8576f161ae4 の context.ts:308〜327 は **pipe だけ**を `requiresInlineTypeCheckBlock` に渡すので、この入力は None になり、TCB は shim に書かれ、shim から import できないディレクティブを参照しようとします。言語サービスではここで `FatalDiagnosticError`（3004）が投げられて落ちる、というのが issue #71291 で、2026-10-12 の 0a770183680（Kristiyan Kostadinov「inline tcb when depending on local directive」）がディレクティブも渡すように直しました。22.2.7 にはこの修正が入っていて、記録は MustInline の振る舞いです。

Error モードの「制約に export していない型」は、context.ts:394〜410 で `FallbackToAny` を選びます。398〜402 行目のコメントは「制約は参照できないので any の型引数に落とす」ですが、記録の shim は `function _tcb1<T extends Item>(this: i0.Demo<any>)` でした。`this` の型は any に落ちていても、関数の型引数の宣言に元の制約が残り、shim の中で `Item` が見つからない（TS2304）ことを TypeScript が報告しています（位置の対応が無いので、ユーザーには出ずに捨てられます）。元の宣言を写しているのは tcb\_adapter.ts:306〜308（[第 5 回](../typecheck/05-typecheck-environment.md)で引用）で、2026-03-17 の 9769560da73 より前の FallbackToAny は型引数の宣言を作りませんでした。

## 3. ファイルごと・shim ごとの記録

📄 `angular/packages/compiler-cli/src/ngtsc/typecheck/src/context.ts` L109–133 （▶ の行: 116, 122, 127, 132）

```ts
109 │ /**
110 │  * Data for an input file which is still in the process of template type-checking code generation.
111 │  */
112 │ export interface PendingFileTypeCheckingData {
113 │   /**
114 │    * Whether any inline code has been required by the shim yet.
115 │    */
116 ▶   hasInlines: boolean;
117 │ 
118 │   /**
119 │    * Source mapping information for mapping diagnostics from inlined type check blocks back to the
120 │    * original template.
121 │    */
122 ▶   sourceManager: DirectiveSourceManager;
123 │ 
124 │   /**
125 │    * Map of in-progress shim data for shims generated from this input file.
126 │    */
127 ▶   shimData: Map<AbsoluteFsPath, PendingShimData>;
128 │ 
129 │   /**
130 │    * The original source file.
131 │    */
132 ▶   sourceFile?: ts.SourceFile;
133 │ }
```

📄 `angular/packages/compiler-cli/src/ngtsc/typecheck/src/context.ts` L135–160 （▶ の行: 139, 144, 149, 154, 159）

```ts
135 │ export interface PendingShimData {
136 │   /**
137 │    * Recorder for out-of-band diagnostics which are raised during generation.
138 │    */
139 ▶   oobRecorder: OutOfBandDiagnosticRecorder<TemplateDiagnostic>;
140 │ 
141 │   /**
142 │    * The `DomSchemaChecker` in use for this template, which records any schema-related diagnostics.
143 │    */
144 ▶   domSchemaChecker: DomSchemaChecker<TemplateDiagnostic>;
145 │ 
146 │   /**
147 │    * Shim file in the process of being generated.
148 │    */
149 ▶   file: TypeCheckFile;
150 │ 
151 │   /**
152 │    * Map of `TypeCheckId` to information collected about the template as it's ingested.
153 │    */
154 ▶   data: Map<TypeCheckId, TypeCheckData>;
155 │ 
156 │   /**
157 │    * Diagnostics produced during shim creation.
158 │    */
159 ▶   shimDiagnostics: TemplateDiagnostic[] | null;
160 │ }
```

1. **116 行目：hasInlines**

   このファイルに差し込む op（TCB か型コンストラクタ）を積んだか（CopySourceToTcb では op を写しに当てます）。`addInlineTypeCtor`（context.ts:445）と `addInlineTypeCheckBlock`（618 行目）が真にします。
2. **122 行目：sourceManager**

   TCB の id からテンプレートの位置を引く帳簿（6 節）。ファイルごとに 1 つで、host（checker）から借ります。
3. **127 行目・139〜159 行目：shim ごとのデータ**

   shim ごとに、OOB の記録係（[第 5 回](05-tcx-oob.md)）、DOM スキーマの記録係（[第 8 回](08-tcx-tcb-utils.md)）、書きかけの `TypeCheckFile`、TCB の id ごとの記録、Error モードで出す NG8900 の置き場（159 行目）を持ちます。いまは 1 つのファイルに shim は 1 つ（context.ts:623 の `shimFor`）ですが、形は Map です。
4. **132 行目：sourceFile**

   CopySourceToTcb で、元のファイルの文字列を shim にコピーするために覚えておきます（context.ts:572〜581）。

📄 `angular/packages/compiler-cli/src/ngtsc/typecheck/src/context.ts` L58–81 （▶ の行: 62, 69, 74, 80）

```ts
58 │ export interface ShimTypeCheckingData {
59 │   /**
60 │    * Path to the shim file.
61 │    */
62 ▶   path: AbsoluteFsPath;
63 │ 
64 │   /**
65 │    * Any `ts.Diagnostic`s which were produced during the generation of this shim.
66 │    *
67 │    * Some diagnostics are produced during creation time and are tracked here.
68 │    */
69 ▶   genesisDiagnostics: TemplateDiagnostic[];
70 │ 
71 │   /**
72 │    * Whether any inline operations for the input file were required to generate this shim.
73 │    */
74 ▶   hasInlines: boolean;
75 │ 
76 │   /**
77 │    * Map of `TypeCheckId` to information collected about the template during the template
78 │    * type-checking process.
79 │    */
80 ▶   data: Map<TypeCheckId, TypeCheckData>;
81 │ }
```

`finalize`（context.ts:564〜569）が書きかけの記録をこの形に詰めて `recordShimData` で checker に渡します。69 行目の `genesisDiagnostics` は「TCB を作る途中で出た診断」（DOM スキーマと OOB と NG8900）で、TypeScript の型エラーの後ろに並んで返ります。

📄 `angular/packages/compiler-cli/src/ngtsc/typecheck/src/context.ts` L637–653 （▶ の行: 639, 641, 644, 646）

```ts
637 │ 
638 │   private dataForFile(sf: ts.SourceFile): PendingFileTypeCheckingData {
639 ▶     const sfPath = absoluteFromSourceFile(sf);
640 │ 
641 ▶     if (!this.fileMap.has(sfPath)) {
642 │       const data: PendingFileTypeCheckingData = {
643 │         hasInlines: false,
644 ▶         sourceManager: this.host.getSourceManager(sfPath),
645 │         shimData: new Map(),
646 ▶         sourceFile: sf,
647 │       };
648 │       this.fileMap.set(sfPath, data);
649 │     }
650 │ 
651 │     return this.fileMap.get(sfPath)!;
652 │   }
653 │ }
```

644 行目、帳簿は host が持つものを借りるので、同じファイルの 2 回目の型チェックでも同じ id の表を使い続けます。

## 4. 元のファイルに差し込む：Op と executeOperations

📄 `angular/packages/compiler-cli/src/ngtsc/typecheck/src/context.ts` L681–714 （▶ の行: 689, 694, 699, 705, 711–712）

```ts
681 │ 
682 │ /**
683 │  * A code generation operation that needs to happen within a given source file.
684 │  */
685 │ interface Op {
686 │   /**
687 │    * The node in the file which will have code generated for it.
688 │    */
689 ▶   readonly ref: Reference<ClassDeclaration<ts.ClassDeclaration>>;
690 │ 
691 │   /**
692 │    * Index into the source text where the code generated by the operation should be inserted.
693 │    */
694 ▶   readonly splitPoint: number;
695 │ 
696 │   /**
697 │    * Execute the operation and return the generated code as text.
698 │    */
699 ▶   execute(im: ImportManager, sf: ts.SourceFile, refEmitter: ReferenceEmitter): string;
700 │ }
701 │ 
702 │ /**
703 │  * A type check block operation which produces inline type check code for a particular directive.
704 │  */
705 ▶ class InlineTcbOp implements Op {
706 │   constructor(
707 │     readonly ref: Reference<ClassDeclaration<ts.ClassDeclaration>>,
708 │     readonly meta: TypeCheckBlockMetadata,
709 │     readonly config: TypeCheckingConfig,
710 │     readonly reflector: ReflectionHost,
711 ▶     readonly domSchemaChecker: DomSchemaChecker<unknown>,
712 ▶     readonly oobRecorder: OutOfBandDiagnosticRecorder<unknown>,
713 │   ) {}
714 │ 
```

差し込む仕事は `Op` の形にそろえられています。694 行目の `splitPoint` は「元の文字列のどこに入れるか」、699 行目の `execute` は「入れる文字列を作る」です。実装は 2 つで、`InlineTcbOp`（705 行目〜、クラスの終わりの次。context.ts:719）と `TypeCtorOp`（クラスの閉じ括弧の前。769 行目）です。記録の「ジェネリックなディレクティブ」の demo.ts で、`static ngTypeCtor<…>(…)` がクラスの `}` の直前に改行なしで入っているのが 769 行目の位置です。

📄 `angular/packages/compiler-cli/src/ngtsc/typecheck/src/context.ts` L448–475 （▶ の行: 451, 453, 457, 459, 462, 467, 471–472）

```ts
448 │   /**
449 │    * Applies operations to a file.
450 │    */
451 ▶   private executeOperations(targetSf: ts.SourceFile, opsSourceSf: ts.SourceFile): string {
452 │     // Use a `ts.Printer` to generate source code.
453 ▶     const printer = ts.createPrinter({omitTrailingSemicolon: true});
454 │ 
455 │     // Imports may need to be added to the file to support type-checking of directives
456 │     // used in the template within it.
457 ▶     const importManager = new ImportManager({
458 │       // This minimizes noticeable changes with older versions of `ImportManager`.
459 ▶       forceGenerateNamespacesForNewImports: true,
460 │       // Type check block code affects code completion and fix suggestions.
461 │       // We want to encourage single quotes for now, like we always did.
462 ▶       shouldUseSingleQuotes: () => true,
463 │     });
464 │ 
465 │     // Execute ops.
466 │     // Each Op has a splitPoint index into the text where it needs to be inserted.
467 ▶     const updates: {pos: number; deletePos?: number; text: string}[] = this.opMap
468 │       .get(opsSourceSf)!
469 │       .map((op) => {
470 │         return {
471 ▶           pos: op.splitPoint,
472 ▶           text: op.execute(importManager, targetSf, this.refEmitter),
473 │         };
474 │       });
475 │ 
```

📄 `angular/packages/compiler-cli/src/ngtsc/typecheck/src/context.ts` L476–499 （▶ の行: 476, 479, 482, 489–490, 494–496）

```ts
476 ▶     const {newImports, updatedImports} = importManager.finalize();
477 │ 
478 │     // Capture new imports
479 ▶     if (newImports.has(targetSf.fileName)) {
480 │       newImports.get(targetSf.fileName)!.forEach((newImport) => {
481 │         updates.push({
482 ▶           pos: 0,
483 │           text: printer.printNode(ts.EmitHint.Unspecified, newImport, targetSf),
484 │         });
485 │       });
486 │     }
487 │ 
488 │     // Capture updated imports
489 ▶     for (const [oldBindings, newBindings] of updatedImports.entries()) {
490 ▶       if (oldBindings.getSourceFile() !== targetSf) {
491 │         throw new Error('Unexpected updates to unrelated source files.');
492 │       }
493 │       updates.push({
494 ▶         pos: oldBindings.getStart(),
495 ▶         deletePos: oldBindings.getEnd(),
496 ▶         text: printer.printNode(ts.EmitHint.Unspecified, newBindings, targetSf),
497 │       });
498 │     }
499 │ 
```

1. **451 行目：書き込む先と、op の元を分ける**

   InlineOps では両方とも元のファイル（context.ts:521）、CopySourceToTcb では書き込む先が「shim の名前で作った元のファイルの写し」（534 行目）です。
2. **457〜463 行目：このファイル専用の ImportManager**

   TCB が他のファイルの記号を使うときの import をここで集めます。459 行目でいつも名前空間の import（`import * as i0`）にし、462 行目で引用符を単引用符にします。467〜474 行目で op を実行し、476 行目で import の変更をまとめます。
3. **479〜486 行目・489〜498 行目：import を文字列の更新にする**

   新しい import は位置 0（ファイルの先頭）に、既存の import に名前を足すときはその import の範囲を消して書き直します（494〜496 行目）。記録の「export していないディレクティブ」では、元の `import {Component, Directive, input}` が `import { Component, Directive, input, ɵINPUT_SIGNAL_BRAND_WRITE_TYPE }` に書き直されています。

## 5. shim の器：TypeCheckFile と、準備の import

📄 `angular/packages/compiler-cli/src/ngtsc/typecheck/src/type_check_file.ts` L50–75 （▶ の行: 52, 59, 61, 64, 67–69）

```ts
50 │ 
51 │   constructor(
52 ▶     readonly fileName: AbsoluteFsPath,
53 │     config: TypeCheckingConfig,
54 │     refEmitter: ReferenceEmitter,
55 │     compilerHost: Pick<ts.CompilerHost, 'getCanonicalFileName'>,
56 │   ) {
57 │     super(
58 │       config,
59 ▶       new ImportManager({
60 │         // This minimizes noticeable changes with older versions of `ImportManager`.
61 ▶         forceGenerateNamespacesForNewImports: true,
62 │         // Type check block code affects code completion and fix suggestions.
63 │         // We want to encourage single quotes for now, like we always did.
64 ▶         shouldUseSingleQuotes: () => true,
65 │       }),
66 │       refEmitter,
67 ▶       ts.createSourceFile(
68 ▶         compilerHost.getCanonicalFileName(fileName),
69 ▶         '',
70 │         ts.ScriptTarget.Latest,
71 │         true,
72 │       ),
73 │     );
74 │   }
75 │ 
```

shim の `TypeCheckFile` は `Environment` の子で、自分の `ImportManager`（59〜65 行目、設定は 4 節と同じ）と、67〜72 行目の**中身が空の**`ts.SourceFile` を「書き込む先」として持ちます。import の名前（`i0` など）はこの空のファイルを見て決めます。

📄 `angular/packages/compiler-cli/src/ngtsc/typecheck/src/tcb_util.ts` L29–45 （▶ の行: 33–34, 36–37, 44）

```ts
29 │ /**
30 │  * External modules/identifiers that always should exist for type check
31 │  * block files.
32 │  *
33 ▶  * Importing the modules in preparation helps ensuring a stable import graph
34 ▶  * that would not degrade TypeScript's incremental program structure re-use.
35 │  *
36 ▶  * Note: For inline type check blocks, or type constructors, we cannot add preparation
37 ▶  * imports, but ideally the required modules are already imported and can be re-used
38 │  * to not incur a structural TypeScript program re-use discarding.
39 │  */
40 │ const TCB_FILE_IMPORT_GRAPH_PREPARE_IDENTIFIERS = [
41 │   // Imports may be added for signal input checking. We wouldn't want to change the
42 │   // import graph for incremental compilations when suddenly a signal input is used,
43 │   // or removed.
44 ▶   R3Identifiers.InputSignalBrandWriteType,
45 │ ];
```

📄 `angular/packages/compiler-cli/src/ngtsc/typecheck/src/tcb_util.ts` L262–276 （▶ の行: 268, 270–273）

```ts
262 │ 
263 │ /**
264 │  * Ensure imports for certain external modules that should always
265 │  * exist are generated. These are ensured to exist to avoid frequent
266 │  * import graph changes whenever e.g. a signal input is introduced in user code.
267 │  */
268 ▶ export function ensureTypeCheckFilePreparationImports(env: ReferenceEmitEnvironment): void {
269 │   for (const identifier of TCB_FILE_IMPORT_GRAPH_PREPARE_IDENTIFIERS) {
270 ▶     env.importManager.addImport({
271 ▶       exportModuleSpecifier: identifier.moduleName,
272 ▶       exportSymbolName: identifier.name,
273 ▶       requestedFile: env.contextFile,
274 │     });
275 │   }
276 │ }
```

33〜34 行目のとおり、signal の入力が足されたり消えたりするたびに shim の import が増減すると、TypeScript がプログラムの構造を使い回せなくなります。そこで shim には `ɵINPUT_SIGNAL_BRAND_WRITE_TYPE`（44 行目）の import をいつも入れておきます。呼ぶのは `TypeCheckFile.render`（type\_check\_file.ts:108）です。36〜38 行目のコメントのとおり、元のファイルに差し込む TCB ではこの準備ができません。

CopySourceToTcb では、4 節の ImportManager（元の写しを見る）と、この TypeCheckFile の ImportManager（空のファイルを見る）の 2 つが同じ shim に import を書きます。記録の「コピーした元に i0 がある」では、写した元の `import * as i0 from './existing'` と、render が末尾に足した `import * as i0 from '@angular/core'` が並び、TypeScript は TS2300（Duplicate identifier 'i0'）を 2 つ出しています。この 2 つは生成した範囲の外なので checker.ts:643〜650 の絞り込みで捨てられますが、TCB の中で `i0.` を使う形になると、誤った `i0` を読んだ型エラーが利用者に見えます（issue #71547）。新しい本家の 6809f99b1ca（2026-10-28）が 1 つの ImportManager を共有するように直しました（22.2.7 には入っていません）。

## 6. TCB に渡すメタデータ：tcb\_adapter.ts

TCB を書く `generateTypeCheckBlock` は compiler パッケージにあり、TypeScript の AST を持てません。`adaptTypeCheckBlockMetadata` は ngtsc 側の記録を、文字列と数だけの形に直して渡します（全体の形は[第 5 回](../typecheck/05-typecheck-environment.md)）。

📄 `angular/packages/compiler-cli/src/ngtsc/typecheck/src/tcb_adapter.ts` L73–97 （▶ の行: 73–74, 77, 79–80, 89–90, 93–94）

```ts
73 ▶   const referenceType = (r: Reference) => {
74 ▶     const ngExpr = env.refEmitter.emit(
75 │       r,
76 │       env.contextFile,
77 ▶       ImportFlags.NoAliasing | ImportFlags.AllowTypeImports | ImportFlags.AllowRelativeDtsImports,
78 │     );
79 ▶     assertSuccessfulReferenceEmit(ngExpr, env.contextFile, 'symbol');
80 ▶     return translateType(
81 │       new ExpressionType(ngExpr.expression),
82 │       env.contextFile,
83 │       reflector,
84 │       env.refEmitter,
85 │       env.importManager,
86 │     );
87 │   };
88 │ 
89 ▶   const extractRef = (ref: Reference<ClassDeclaration>) => {
90 ▶     if (refCache.has(ref)) {
91 │       return refCache.get(ref)!;
92 │     }
93 ▶     const result = extractReferenceMetadata(ref, env);
94 ▶     refCache.set(ref, result);
95 │     return result;
96 │   };
97 │ 
```

73〜87 行目の `referenceType` は「この記号を型として書くと何になるか」で、77 行目のフラグで型だけの import も相対の .d.ts の import も許し、79 行目で書けなければ例外にします。89〜96 行目の `extractRef` は参照ごとの結果を覚えておく入れ物です。

📄 `angular/packages/compiler-cli/src/ngtsc/typecheck/src/tcb_adapter.ts` L132–178 （▶ の行: 139–141, 146, 155, 157, 166–170）

```ts
132 │       isExplicitlyDeferred: dir.isExplicitlyDeferred,
133 │       deferredBlocks: dir.deferredBlocks,
134 │       preserveWhitespaces: dir.preserveWhitespaces,
135 │       ngContentSelectors: dir.ngContentSelectors,
136 │       animationTriggerNames: dir.animationTriggerNames,
137 │       ngTemplateGuards: dir.ngTemplateGuards,
138 │       hasNgTemplateContextGuard: dir.hasNgTemplateContextGuard,
139 ▶       hasNgFieldDirective:
140 ▶         ts.isClassDeclaration(dir.ref.node) &&
141 ▶         dir.ref.node.members.some(
142 │           (member: ts.Node) =>
143 │             ts.isPropertyDeclaration(member) &&
144 │             ts.isComputedPropertyName(member.name) &&
145 │             ts.isIdentifier(member.name.expression) &&
146 ▶             member.name.expression.text === 'ɵNgFieldDirective',
147 │         ),
148 │       coercedInputFields: dir.coercedInputFields,
149 │       restrictedInputFields: dir.restrictedInputFields,
150 │       stringLiteralInputFields: dir.stringLiteralInputFields,
151 │       undeclaredInputFields: dir.undeclaredInputFields,
152 │       publicMethods: dir.publicMethods,
153 │       matchSource: dir.matchSource,
154 │ 
155 ▶       ref: extractRef(dir.ref as Reference<ClassDeclaration>),
156 │       isGeneric: dir.isGeneric,
157 ▶       requiresInlineTypeCtor: requiresInlineTypeCtor(
158 │         dir.ref.node as ClassDeclaration<ts.ClassDeclaration>,
159 │         reflector,
160 │         canReferenceType,
161 │       ),
162 │       ...adaptGenerics(
163 │         dir.ref.node as ClassDeclaration<ts.ClassDeclaration>,
164 │         env,
165 │         reflector,
166 ▶         // The directive that we're processing is its own dependency
167 ▶         // so we should the same generic context behavior.
168 ▶         extractRef(dir.ref).key === extractRef(ref).key
169 ▶           ? genericContextBehavior
170 ▶           : TcbGenericContextBehavior.UseEmitter,
171 │         canReferenceType,
172 │         referenceType,
173 │       ),
174 │     };
175 │ 
176 │     dirCache.set(dir, tcbDir);
177 │     return tcbDir;
178 │   };
```

1. **139〜147 行目：\[formField\] の印**

   ディレクティブのクラスに `[ɵNgFieldDirective]` という計算されたプロパティ名のメンバーがあるかを、AST を直接見て判定します。Signal Forms のディレクティブだけが持つ印で、TCB の生成器は真偽だけを受け取ります。
2. **157〜161 行目：inline の型コンストラクタが要るか**

   `requiresInlineTypeCtor`（[第 8 回](08-tcx-tcb-utils.md)）の答えをディレクティブごとに渡します。
3. **166〜170 行目：自分自身だけは呼び出し元の扱いに合わせる**

   ディレクティブがこの TCB の持ち主自身なら、コンポーネントの型引数と同じ扱い（inline なら CopyClassNodes）、それ以外は UseEmitter です。167 行目のコメントは「so we should the same」と動詞が抜けています。

📄 `angular/packages/compiler-cli/src/ngtsc/typecheck/src/tcb_adapter.ts` L200–231 （▶ の行: 200–201, 203, 214, 216–217, 219）

```ts
200 ▶       const target = meta.boundTarget.getReferenceTarget(ref);
201 ▶       if (target && 'directive' in target) {
202 │         return {
203 ▶           directive: convertDir(target.directive as TypeCheckableDirectiveMeta),
204 │           node: target.node,
205 │         };
206 │       }
207 │       return target as ReferenceTarget<TcbDirectiveMetadata>;
208 │     },
209 │     getDeferredTriggerTarget: (b, t) => meta.boundTarget.getDeferredTriggerTarget(b, t),
210 │     isDeferred: (node) => meta.boundTarget.isDeferred(node),
211 │     getDeferBlocksOfNode: (node) => meta.boundTarget.getDeferBlocksOfNode(node),
212 │     getDeferBlocksOfPipe: (ast) => meta.boundTarget.getDeferBlocksOfPipe(ast),
213 │     referencedDirectiveExists: (name) => meta.boundTarget.referencedDirectiveExists(name),
214 ▶     getConsumerOfBinding: (binding) => {
215 │       const consumer = meta.boundTarget.getConsumerOfBinding(binding);
216 ▶       if (consumer && (consumer as TypeCheckableDirectiveMeta).isComponent !== undefined) {
217 ▶         return convertDir(consumer as TypeCheckableDirectiveMeta);
218 │       }
219 ▶       return consumer as TmplAstElement | TmplAstTemplate | null;
220 │     },
221 │     getExpressionTarget: (expr) => meta.boundTarget.getExpressionTarget(expr),
222 │     getDefinitionNodeOfSymbol: (sym) => meta.boundTarget.getDefinitionNodeOfSymbol(sym),
223 │     getNestingLevel: (node) => meta.boundTarget.getNestingLevel(node),
224 │     getEntitiesInScope: (node) => meta.boundTarget.getEntitiesInScope(node),
225 │     getEagerlyUsedPipes: () => meta.boundTarget.getEagerlyUsedPipes(),
226 │     getDeferBlocks: () => meta.boundTarget.getDeferBlocks(),
227 │     getConflictingHostDirectiveBindings: (node) =>
228 │       meta.boundTarget.getConflictingHostDirectiveBindings(node) as
229 │         ConflictingHostDirectiveBinding<TcbDirectiveMetadata>[] | null,
230 │   };
231 │ 
```

📄 `angular/packages/compiler-cli/src/ngtsc/typecheck/src/tcb_adapter.ts` L232–269 （▶ の行: 234–235, 241–243, 258–259）

```ts
232 │   const pipes = new Map<string, TcbPipeMetadata>();
233 │   if (meta.pipes !== null) {
234 ▶     for (const pipeName of meta.boundTarget.getUsedPipes()) {
235 ▶       if (!meta.pipes.has(pipeName) || pipes.has(pipeName)) {
236 │         continue;
237 │       }
238 │       const pipe = meta.pipes.get(pipeName)!;
239 │       pipes.set(pipeName, {
240 │         name: pipe.name!,
241 ▶         ref: extractRef(pipe.ref as Reference<ClassDeclaration>),
242 ▶         isExplicitlyDeferred: pipe.isExplicitlyDeferred,
243 ▶         deferredBlocks: pipe.deferredBlocks,
244 │       });
245 │     }
246 │   }
247 │ 
248 │   return {
249 │     tcbMeta: {
250 │       id: meta.id,
251 │       boundTarget: adaptedBoundTarget,
252 │       pipes,
253 │       schemas: meta.schemas,
254 │       isStandalone: meta.isStandalone,
255 │       preserveWhitespaces: meta.preserveWhitespaces,
256 │     },
257 │     component: {
258 ▶       ref: extractRef(ref as Reference<ClassDeclaration>),
259 ▶       ...adaptGenerics(
260 │         ref.node,
261 │         env,
262 │         reflector,
263 │         genericContextBehavior,
264 │         canReferenceType,
265 │         referenceType,
266 │       ),
267 │     },
268 │   };
269 │ }
```

BoundTarget（テンプレートとディレクティブの照合の結果）は、ほとんどのメソッドをそのまま中継し、ディレクティブを返すものだけ 203・217 行目で `convertDir` を通します。216 行目、返ってきたものがディレクティブか要素かを `isComponent` の有無で見分けています。234〜245 行目の pipe の表は、**テンプレートで使われた名前だけ**を入れます。

📄 `angular/packages/compiler-cli/src/ngtsc/typecheck/src/tcb_adapter.ts` L344–365 （▶ の行: 345–346, 351, 353, 359–360）

```ts
344 │       const nodeName = ref.node?.name as ts.Identifier | undefined;
345 ▶       const nodeNameSpan = nodeName
346 ▶         ? new AbsoluteSourceSpan(nodeName.getStart(), nodeName.getEnd())
347 │         : undefined;
348 │ 
349 │       let key: TcbReferenceKey;
350 │       if (nodeNameSpan !== undefined) {
351 ▶         key = `${refFile}#${nodeNameSpan.start}` as TcbReferenceKey;
352 │       } else {
353 ▶         key = name as TcbReferenceKey;
354 │       }
355 │ 
356 │       return {
357 │         name,
358 │         moduleName: null,
359 ▶         isLocal: true,
360 ▶         unexportedDiagnostic: null,
361 │         nodeNameSpan,
362 │         nodeFilePath: refFile,
363 │         key,
364 │       } satisfies TcbReferenceMetadata;
365 │     }
```

CopySourceToTcb で写した元のファイルの記号は、import せずに名前のまま書く（359 行目 `isLocal: true`）という分かれ道です。この上の 330〜343 行目（[第 5 回](../typecheck/05-typecheck-environment.md)で引用）が「参照先のファイルが写した元と同じか」を見ます。351 行目の `key` は「ファイル#名前の開始位置」で、同じ記号を何度参照しても同じ鍵になります。

## 7. 位置の対応表：DirectiveSourceManager と行の計算

📄 `angular/packages/compiler-cli/src/ngtsc/typecheck/src/source.ts` L56–90 （▶ の行: 61, 67, 70, 72–73, 76–77, 84–86, 88）

```ts
56 │ /**
57 │  * Assigns IDs for type checking and keeps track of their origins.
58 │  *
59 │  * Implements `TypeCheckSourceResolver` to resolve the source of a template based on these IDs.
60 │  */
61 ▶ export class DirectiveSourceManager implements TypeCheckSourceResolver {
62 │   /**
63 │    * This map keeps track of all template sources that have been type-checked by the id that is
64 │    * attached to a TCB's function declaration as leading trivia. This enables translation of
65 │    * diagnostics produced for TCB code to their source location in the template.
66 │    */
67 ▶   private templateSources = new Map<TypeCheckId, Source>();
68 │ 
69 │   /** Keeps track of type check IDs and the source location of their host bindings. */
70 ▶   private hostBindingSources = new Map<TypeCheckId, Source>();
71 │ 
72 ▶   getTypeCheckId(node: ts.ClassDeclaration): TypeCheckId {
73 ▶     return getTypeCheckId(node);
74 │   }
75 │ 
76 ▶   captureTemplateSource(id: TypeCheckId, mapping: SourceMapping, file: ParseSourceFile): void {
77 ▶     this.templateSources.set(id, new Source(mapping, file));
78 │   }
79 │ 
80 │   captureHostBindingsMapping(id: TypeCheckId, mapping: SourceMapping, file: ParseSourceFile): void {
81 │     this.hostBindingSources.set(id, new Source(mapping, file));
82 │   }
83 │ 
84 ▶   getTemplateSourceMapping(id: TypeCheckId): SourceMapping {
85 ▶     if (!this.templateSources.has(id)) {
86 ▶       throw new Error(`Unexpected unknown type check ID: ${id}`);
87 │     }
88 ▶     return this.templateSources.get(id)!.mapping;
89 │   }
90 │ 
```

67 行目と 70 行目に、テンプレートと host の束縛の 2 つの表があります。76〜82 行目で `addDirective`（context.ts:356・364）が登録し、84〜89 行目で OOB の記録係などが引きます。登録の無い id は 86 行目の例外で、OOB の各メソッドの先頭の `getTemplateSourceMapping` はここに来ます。id そのものは 72〜74 行目のとおり diagnostics の `getTypeCheckId`（クラスごとに tcb1, tcb2…。[第 16 回](../typecheck/16-typecheck-diagnostics-mapping.md)）です。

📄 `angular/packages/compiler-cli/src/ngtsc/typecheck/src/line_mappings.ts` L44–67 （▶ の行: 45, 51–52, 55, 57, 60, 64–66）

```ts
44 │ /** Finds the closest line start for the given position. */
45 ▶ function findClosestLineStartPosition<T>(
46 │   linesMap: T[],
47 │   position: T,
48 │   low = 0,
49 │   high = linesMap.length - 1,
50 │ ) {
51 ▶   while (low <= high) {
52 ▶     const pivotIdx = Math.floor((low + high) / 2);
53 │     const pivotEl = linesMap[pivotIdx];
54 │ 
55 ▶     if (pivotEl === position) {
56 │       return pivotIdx;
57 ▶     } else if (position > pivotEl) {
58 │       low = pivotIdx + 1;
59 │     } else {
60 ▶       high = pivotIdx - 1;
61 │     }
62 │   }
63 │ 
64 ▶   // In case there was no exact match, return the closest "lower" line index. We also
65 ▶   // subtract the index by one because want the index of the previous line start.
66 ▶   return low - 1;
67 │ }
```

TCB の中の位置からテンプレートの「行と列」を出すときの二分探索です。行の先頭の位置の配列（`computeLineStartsMap`、14〜42 行目）から、位置以下で一番近い行の先頭を探します。ぴったりなら 56 行目でその行、そうでなければ 66 行目で `low - 1`（ひとつ前の行）を返します。

📄 `angular/packages/compiler-cli/src/ngtsc/typecheck/src/tcb_print.ts` L9–21 （▶ の行: 16, 18–20）

```ts
 9 │ import ts from 'typescript';
10 │ 
11 │ let tempPrinter: ts.Printer | null = null;
12 │ 
13 │ /**
14 │  * Prints a TypeScript node as a string.
15 │  *
16 ▶  * @deprecated This is a temporary method until all code generation code has been migrated.
17 │  */
18 ▶ export function tempPrint(node: ts.Node, sourceFile: ts.SourceFile): string {
19 ▶   tempPrinter ??= ts.createPrinter();
20 ▶   return tempPrinter.printNode(ts.EmitHint.Unspecified, node, sourceFile);
21 │ }
```

16 行目のとおり「移し替えが終わるまでの一時の関数」で、TypeScript の AST（型引数の宣言や transform の型）を文字列にして compiler 側に渡します。使うのは tcb\_adapter.ts:122 と tcb\_util.ts:314 です。2 節の FallbackToAny で制約がそのまま残るのは、tcb\_util.ts:314 がこの関数で**元の宣言の文字**を写すためです。

## 8. デモ：同じ入力を 3 つのモードで型チェックする

> **🧪 記録：@angular/compiler-cli 22.2.7 の型チェックのプログラムに入った TCB**
>
> 記録のスクリプト ch6.mjs が、入力ごとに `NgtscProgram` を作り、コンパイラの中の ProgramDriver の `inliningMode` を書き換えてから型チェックしました （CopySourceToTcb では言語サービスと同じく `supportsInlineOperations` を偽にしました）。そのあと型チェックのプログラムの中で、`function _tcb` か `ngTypeCtor` を含むファイルを全部書き出しています。共通部分の lib.mjs は[第 5 回](05-tcx-oob.md)に載せました。
>
> TCB・型コンストラクタが入ったファイル: demo.ngtypecheck.ts
>
> コンパイラの option（既定に足したもの）: `{"inliningMode":"InlineOps"}`
>
> ▶ [このデモはサイトで動かせます](https://angular-deep-dive-cyan.vercel.app/chapter/tcx-context)

- InlineOps の inline の TCB は関数の名前が `_tcb_109` のように「クラスの位置」（context.ts:728 の `node.pos`）、shim の TCB は `_tcb1`（type\_check\_file.ts:84 の連番）です。
- CopySourceToTcb の shim は、元のファイルの写しのあとに TCB が入り、最後に `IS_A_MODULE`（type\_check\_file.ts:149）が付きます。
- Error モードの「export していないコンポーネント」などは TCB が無く、NG8900 だけが出ます（context.ts:340〜352）。

📄 `記録のスクリプト ch6.mjs`

```js
// 第 6 回 tcx-context の記録。同じ入力を InliningMode の 3 つ（ngc の InlineOps・Error・言語サービスの CopySourceToTcb）で型チェックし、
// TCB が元のファイルに入ったか shim（.ngtypecheck.ts）に入ったか、その本文と診断を残す。
import { withProgram, allDiagnostics, typeCheckFiles, writeData, SITE, scriptText, diagOf } from './lib.mjs';

const MODES = [
  { mode: 0, name: 'InlineOps（ng build）' },
  { mode: 1, name: 'Error（インラインにできない環境）' },
  { mode: 2, name: 'CopySourceToTcb（言語サービス）' },
];

const DEFS = [
  { key: 'plain', label: 'export したコンポーネント', files: { 'demo.ts': `import {Component} from '@angular/core';

@Component({selector: 'app-demo', template: '<p>{{ name.length }}</p>'})
export class Demo {
  name = 'a';
}
` } },
  { key: 'unexported', label: 'export していないコンポーネント', files: { 'demo.ts': `import {Component} from '@angular/core';

@Component({selector: 'app-demo', template: '<p>{{ name.length }}</p>'})
class Demo {
  name = 'a';
}
export const keep = Demo;
` } },
  { key: 'bounds', label: '型引数の制約に export していない型', files: { 'demo.ts': `import {Component} from '@angular/core';

interface Item { id: number; }

@Component({selector: 'app-demo', template: '<p>{{ items[0].id }}</p>'})
export class Demo<T extends Item> {
  items: T[] = [];
}
` } },
  { key: 'pipe', label: 'export していない pipe を使う', files: { 'demo.ts': `import {Component, Pipe} from '@angular/core';

@Pipe({name: 'twice'})
class TwicePipe {
  transform(v: string) { return v + v; }
}

@Component({selector: 'app-demo', imports: [TwicePipe], template: '<p>{{ name | twice }}</p>'})
export class Demo {
  name = 'a';
}
` } },
  { key: 'localDir', label: 'export していないディレクティブを使う（#71291）', files: { 'demo.ts': `import {Component, Directive, input} from '@angular/core';

@Directive({selector: 'img[appHelper]'})
class HelperDirective {
  readonly appHelper = input.required<string>();
}

@Component({selector: 'app-demo', imports: [HelperDirective], template: '<img [appHelper]="src" alt="">'})
export class Demo {
  src = '/photo.jpg';
}
` } },
  { key: 'typeCtor', label: 'ジェネリックなディレクティブ（制約を書き出せない）', files: { 'demo.ts': `import {Component, Directive, Input} from '@angular/core';

interface Row { id: number; }

@Directive({selector: '[rows]'})
export class RowsDir<T extends Row> {
  @Input() rows: T[] = [];
}

@Component({selector: 'app-demo', imports: [RowsDir], template: '<div [rows]="list"></div>'})
export class Demo {
  list = [{id: 1, name: 'a'}];
}
` } },
  { key: 'i0', label: 'コピーした元に i0 がある（#71547）', files: {
    'existing.ts': `export const existing = 1;\n`,
    'dir.ts': `import {Directive, input} from '@angular/core';

@Directive({selector: '[externalDir]'})
export class ExternalDir {
  data = input.required<number>();
}
`,
    'demo.ts': `import {Component} from '@angular/core';
import * as i0 from './existing';
import {ExternalDir} from './dir';

@Component({selector: 'app-demo', imports: [ExternalDir], template: '<div externalDir [data]="123"></div>'})
class Demo {
  existing = i0.existing;
}
export const keep = Demo;
` } },
];

const scenes = [];
for (const d of DEFS) {
  for (const m of MODES) {
    const r = withProgram(d.files, {}, ({ program, compiler, dir, cls }) => {
      let diagnostics;
      let error = null;
      try {
        diagnostics = allDiagnostics(program, dir);
      } catch (e) {
        diagnostics = [];
        error = String(e.message ?? e).split(dir).join('<work>').split('\n').slice(0, 3).join('\n');
      }
      const files = error ? [] : typeCheckFiles(compiler, dir);
      // shim に TypeScript が出した診断（checker.ts の filterShimDiagnostics で絞る前）
      let raw = [];
      if (!error) {
        const prog = compiler['programDriver'].getProgram();
        for (const sf of prog.getSourceFiles()) {
          if (sf.fileName.startsWith(dir) && sf.fileName.endsWith('.ngtypecheck.ts')) {
            raw.push(...prog.getSemanticDiagnostics(sf).map((x) => diagOf(x, dir)));
          }
        }
      }
      return { diagnostics, files, error, raw };
    }, { mode: m.mode });
    const where = r.files.map((f) => f.name).join('・') || '（なし）';
    scenes.push({
      key: d.key + '-' + m.mode,
      group: d.label,
      label: m.name,
      note: (r.error ? '例外: ' + r.error + '\n' : '') + 'TCB・型コンストラクタが入ったファイル: ' + where,
      options: JSON.stringify({ inliningMode: m.name.replace(/（.*/, '') }),
      files: Object.entries(d.files).map(([name, text]) => ({ name, text })),
      diagnostics: r.diagnostics,
      blocks: [
        ...r.files.map((f) => ({ title: '型チェックのプログラムの ' + f.name, text: f.text })),
        ...(r.raw.length ? [{ title: 'shim に TypeScript が出した診断（絞り込む前）', text: r.raw.map((x) => `${x.code} ${x.file}:${x.pos} ${x.text}`).join('\n') + '\n' }] : []),
      ],
    });
    console.error(d.key, m.mode, where, r.diagnostics.map((x) => x.code).join(' '), r.error ?? '');
  }
}

if (process.argv[2] === 'write') {
  writeData(SITE + '/tcx-context.data.ts', { SCENES: scenes, RECORD_SCRIPT: scriptText('ch6.mjs') }, '第 6 回の記録（手元の記録のスクリプト ch6.mjs と共通部分 lib.mjs を走らせた出力）');
}

```

## テストと直し方

- typecheck/test の `type_checker_spec.ts` の `describe('TemplateTypeChecker')`（:18）に、`it('should clear old inlines when necessary')`（:87）と `describe('when inlining is unsupported')`（:137）の 5 つの it（:138・169・191・213・235）があり、NG8900、shim への書き出し、CopySourceToTcb の絞り込みを確かめます。`type_check_block_spec.ts` の `it('should copy source content to shim file in CopySourceToTcb mode')`（:2583）が写しの中身です。
- 結合テストでは test/ngtsc/template\_typecheck\_spec.ts の :87 からの it が、export していないクラスの TCB を確かめています（[第 3 回](../typecheck/03-typecheck-context.md)で引用）。

📄 `ターミナル（../angular で実行）`

```
cd ../angular
pnpm bazel test //packages/compiler-cli/src/ngtsc/typecheck/test:test \
  --nocache_test_results --test_output=all \
  '--test_arg=--filter=when inlining is unsupported|should clear old inlines|CopySourceToTcb mode'
```

📄 `出力（2026-12-03 に実行）`

```
==================== Test output for //packages/compiler-cli/src/ngtsc/typecheck/test:test:
Ran 25 of 1747 specs
25 specs, 0 failures
//packages/compiler-cli/src/ngtsc/typecheck/test:test                    PASSED in 1.2s
```

1. **FallbackToAny の制約なら**

   tcb\_adapter.ts の `adaptGenerics` の FallbackToAny（306〜308 行目）で `typeParameters` を null にすれば、9769560da73 より前の形に戻ります。spec は type\_checker\_spec.ts の `describe('when inlining is unsupported')` に、制約に export していない型を持つコンポーネントで shim の意味の診断が 0 件であることを確かめる it を足します。
2. **CopySourceToTcb の import なら**

   6809f99b1ca の形（`executeOperations` に TypeCheckFile の ImportManager を渡し、`contextFile` を写しの中身にする）です。その commit の spec は type\_check\_block\_spec.ts に 2 つの it を足しています。

## 聞かれそうな質問

**Q. TCB が元のファイルに入るのはどんなときですか。**

ng build（InlineOps）で、`requiresInlineTypeCheckBlock` が None 以外を返したときです（context.ts:382〜388）。コンポーネントを export していない・制約に export していない型がある・export していない pipe（22.2.7 ではディレクティブも）を使う、の 3 つです。

**Q. 言語サービスでは元のファイルを書き換えないのに、どうやって inline の TCB を作るのですか。**

CopySourceToTcb で、元のファイルの文字列を shim にコピーし、その写しに op を当てます（context.ts:527〜536・572〜581）。写した元の記号は import せずに名前で書きます（tcb\_adapter.ts:359）。

**Q. shim の import はなぜ名前空間の形（import \* as i0）なのですか。**

ImportManager を `forceGenerateNamespacesForNewImports: true` で作っているからです（context.ts:459、type\_check\_file.ts:61）。コメントは「古い ImportManager との違いを小さくするため」です。

**Q. signal の入力を使っていないのに shim に ɵINPUT\_SIGNAL\_BRAND\_WRITE\_TYPE の import があるのはなぜですか。**

import の形が変わると TypeScript のプログラムの使い回しが崩れるので、いつも入れておく決まりです（tcb\_util.ts:29〜45・268〜276、type\_check\_file.ts:108）。

**Q. テンプレートの位置の表は誰が持っていますか。**

ファイルごとの `DirectiveSourceManager`（source.ts:61）で、checker から借りて（context.ts:644）、addDirective が登録します（context.ts:356・364）。

## 読み終えて

- 置き場所は「要否の 3 段 × モードの 3 つ」で決まり、記録で全部の組み合わせを確かめられます。
- 元のファイルへの差し込みは Op（位置と文字列）と ImportManager の組で、最後に MagicString で 1 つの文字列にします。
- CopySourceToTcb は 2 つの ImportManager が同じ shim に書くので、22.2.7 では `i0` が重なることがあります。
- Error モードの FallbackToAny は、コメントと違って制約の付いた型引数を書きます（9769560da73 以後）。

---

← 前: [帯域外（OOB）の診断：TCB では言えない誤りを報告する](05-tcx-oob.md)  
次: [補完の候補を出す：CompletionEngine と TCB のコメント](07-tcx-completion.md) →
