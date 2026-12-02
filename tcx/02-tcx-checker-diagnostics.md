[目次](../README.md) › [テンプレート型チェックの読み残し：TemplateTypeChecker・記号・帯域外の診断・拡張診断を行で埋める](README.md) › 第 2 回 / 全 12 回

# 診断を集めて返す：getDiagnosticsForFile・ForComponent と非推奨の提案

> checker.ts の getDiagnosticsForComponent・getSuggestionDiagnosticsForFile / ForComponent、CopySourceToTcb の shim の診断を絞る getGeneratedCodeRanges、非推奨の要素・入力・関数を提案として返す getDeprecatedSuggestionDiagnostics、typecheck/diagnostics の makeTemplateDiagnostic（direct・indirect・external と関連情報）と、改名前の欄を見たままの isTemplateDiagnostic。

angular/angular · 読了 約 12 分 · 発展 · [サイトで読む（デモが動きます）](https://angular-deep-dive-cyan.vercel.app/chapter/tcx-checker-diagnostics)

---

この章では、TemplateTypeChecker が診断を集めて返す 4 つの関数のうち、まだ引かれていない行を読みます。1 つのコンポーネントの分だけを返す `getDiagnosticsForComponent`、shim（TCB を入れた仮のファイル）にコピーした元のコードの診断を捨てる `getGeneratedCodeRanges`、診断の形 `TemplateDiagnostic` を作る `makeTemplateDiagnostic`、そして非推奨（`@deprecated`）の要素・入力・関数を「提案」として返す `getSuggestionDiagnosticsForFile` / `ForComponent` です。型の誤り・構文の誤り・外部テンプレート・非推奨を含むテンプレートを、本物の ngtsc に通した記録と並べます。

読む対象は `packages/compiler-cli/src/ngtsc/typecheck/src/checker.ts` と `typecheck/diagnostics/src/diagnostic.ts`、`typecheck/api/api.ts` の一部です。`getDiagnosticsForFile` の本体（657〜697 行目）は[型チェックの全体像の章](../typecheck/01-typecheck-overview.md)と[型検査の章](../compiler/17-compiler-typecheck.md)で、TypeScript の診断をテンプレートの位置に戻す `convertDiagnostic` → `translateDiagnostic` は[診断の対応付けの章](../typecheck/16-typecheck-diagnostics-mapping.md)で読みました。

1. [1. TemplateTypeCheckerImpl の状態](01-tcx-checker-state.md)
2. **2. 診断を集めて返す**（この章）
3. [3. スコープと import の候補](03-tcx-checker-scope.md)
4. [4. テンプレートの中を記号に直す](04-tcx-symbols.md)
5. [5. 帯域外（OOB）の診断](05-tcx-oob.md)
6. [6. TCB をどこに書くか](06-tcx-context.md)
7. [7. 補完の候補を出す](07-tcx-completion.md)
8. [8. TCB の小道具](08-tcx-tcb-utils.md)
9. [9. 型チェックの設定と API](09-tcx-api.md)
10. [10. 拡張診断（1）](10-tcx-extended-signal-defer.md)
11. [11. 拡張診断（2）](11-tcx-extended-rest.md)
12. [12. spec と issue](12-tcx-tests-issues.md)

> [!NOTE]
> **ポイント**
>
> 引用は ../angular（8576f161ae4、22.2.0-next.7）の行です。DEMO の記録は npm の `@angular/compiler-cli` 22.2.7 を Node で動かしたものです。checker.ts と diagnostic.ts の関数は、22.2.7 のバンドルと同じ中身であることを確かめました（[第 1 回](01-tcx-checker-state.md)の DEMO の下に方法）。8576f161ae4 から新しい本家（74961c66242）までに、この 2 つのファイルは変わっていません。

## 1. getDiagnosticsForComponent：ファイルの分を集めてから、id で絞る

📄 `angular/packages/compiler-cli/src/ngtsc/typecheck/src/checker.ts` L742–770 （▶ の行: 743, 748, 752–753, 756, 762–767）

```ts
742 │   getDiagnosticsForComponent(component: ts.ClassDeclaration): ts.Diagnostic[] {
743 ▶     this.ensureShimForComponent(component);
744 │ 
745 │     return this.perf.inPhase(PerfPhase.TtcDiagnostics, () => {
746 │       const sf = component.getSourceFile();
747 │       const sfPath = absoluteFromSourceFile(sf);
748 ▶       const shimPath = TypeCheckShimGenerator.shimFor(sfPath);
749 │ 
750 │       const fileRecord = this.getFileData(sfPath);
751 │ 
752 ▶       if (!fileRecord.shimData.has(shimPath)) {
753 ▶         return [];
754 │       }
755 │ 
756 ▶       const id = fileRecord.sourceManager.getTypeCheckId(component);
757 │       const shimRecord = fileRecord.shimData.get(shimPath)!;
758 │ 
759 │       const typeCheckProgram = this.programDriver.getProgram();
760 │ 
761 │       const diagnostics: (TemplateDiagnostic | null)[] = [];
762 ▶       if (shimRecord.hasInlines) {
763 ▶         const inlineSf = getSourceFileOrError(typeCheckProgram, sfPath);
764 ▶         diagnostics.push(
765 ▶           ...typeCheckProgram
766 ▶             .getSemanticDiagnostics(inlineSf)
767 ▶             .map((diag) => convertDiagnostic(diag, fileRecord.sourceManager)),
768 │         );
769 │       }
770 │ 
```

📄 `angular/packages/compiler-cli/src/ngtsc/typecheck/src/checker.ts` L771–789 （▶ の行: 772–773, 776, 778, 780–781, 784–786）

```ts
771 │       const shimSf = getSourceFileOrError(typeCheckProgram, shimPath);
772 ▶       const semanticDiagnostics = typeCheckProgram.getSemanticDiagnostics(shimSf);
773 ▶       const filteredDiagnostics = this.filterShimDiagnostics(shimSf, semanticDiagnostics);
774 │ 
775 │       diagnostics.push(
776 ▶         ...filteredDiagnostics.map((diag) => convertDiagnostic(diag, fileRecord.sourceManager)),
777 │       );
778 ▶       diagnostics.push(...shimRecord.genesisDiagnostics);
779 │ 
780 ▶       for (const templateData of shimRecord.data.values()) {
781 ▶         diagnostics.push(...templateData.templateParsingDiagnostics);
782 │       }
783 │ 
784 ▶       return diagnostics.filter(
785 ▶         (diag: TemplateDiagnostic | null): diag is TemplateDiagnostic =>
786 ▶           diag !== null && diag.typeCheckId === id,
787 │       );
788 │     });
789 │   }
```

1. **743 行目：そのコンポーネントの shim をそろえる**

   `ensureShimForComponent`（[第 1 回](01-tcx-checker-state.md)の 3 節）。752〜754 行目、それでも shim の記録が無い（そのクラスの TCB を作れなかった）なら空の配列です。
2. **756 行目：TCB の id を引く**

   id は `tcb1`・`tcb2` のような、ファイルの中の通し番号です（diagnostics/src/id.ts:19〜28）。
3. **762〜769 行目：inline の TCB があれば、元のファイルの診断も**

   inline の TCB は元のファイルに書き足されるので、元のファイル全体の意味の診断（`getSemanticDiagnostics`）を取って `convertDiagnostic` に通します。TCB の外の行の診断は、`convertDiagnostic` が位置のコメントを見つけられず `null` にします（[診断の対応付けの章](../typecheck/16-typecheck-diagnostics-mapping.md)）。
4. **772〜776 行目：shim の診断**

   shim 全体の診断を取り、773 行目の `filterShimDiagnostics`（2 節）を通してから変換します。shim にはそのファイルの全部のコンポーネントの TCB があるので、ここで得るのはファイル全体の分です。
5. **778 行目・780〜782 行目：TypeScript の外から来た診断**

   `genesisDiagnostics` は shim を作るときに出た診断（帯域外の診断、[第 5 回](05-tcx-oob.md)）、`templateParsingDiagnostics` はテンプレートを解析したときの誤り（NG5002 など）です。
6. **784〜787 行目：id で絞る**

   `null` を除き、`typeCheckId` がこのコンポーネントの id のものだけを残します。DEMO の「同じファイルに 2 つのコンポーネント」で、ForFile は `tcb1` と `tcb2` の 2 件、ForComponent(App) は `tcb2` の 1 件です。

`getDiagnosticsForFile`（657〜703 行目）との違いは 3 つです。1 つのファイルの入口では `ensureAllShimsForOneFile` を呼ぶこと、inline の有無をファイルの記録（674 行目の `fileRecord.hasInlines`）で見ること、最後に id で絞らないことです。どちらも、TypeScript に尋ねる単位はファイル（shim）なので、1 つのコンポーネントだけを尋ねても、型チェックの手間は同じファイルのほかのコンポーネントの分を含みます。

## 2. shim にコピーした元のコードの診断を捨てる

📄 `angular/packages/compiler-cli/src/ngtsc/typecheck/src/checker.ts` L604–638 （▶ の行: 604–605, 609, 615–616, 618, 621–622, 624, 633, 635）

```ts
604 ▶   generateAllTypeCheckBlocks() {
605 ▶     this.ensureAllShimsForAllFiles();
606 │   }
607 │ 
608 │   private getGeneratedCodeRanges(sf: ts.SourceFile): ts.TextRange[] {
609 ▶     if (this.generatedRangeCache.has(sf)) {
610 │       return this.generatedRangeCache.get(sf)!;
611 │     }
612 │ 
613 │     const ranges: ts.TextRange[] = [];
614 │     const visit = (node: ts.Node) => {
615 ▶       if (ts.isInterfaceDeclaration(node)) {
616 ▶         return;
617 │       }
618 ▶       if (ts.isFunctionDeclaration(node)) {
619 │         if (node.name !== undefined) {
620 │           const name = node.name.text;
621 ▶           if (name.startsWith(TCB_FUNCTION_PREFIX)) {
622 ▶             ranges.push({pos: node.getStart(), end: node.getEnd()});
623 │             // TCBs never contain other TCBs or generated utilities, so we can skip traversing inside them.
624 ▶             return;
625 │           }
626 │         }
627 │       }
628 │       ts.forEachChild(node, visit);
629 │     };
630 │ 
631 │     // We do a full AST traversal because TCBs can be generated inside closures (e.g. `it` blocks in tests)
632 │     // so a shallow scan of top-level statements is insufficient.
633 ▶     ts.forEachChild(sf, visit);
634 │ 
635 ▶     this.generatedRangeCache.set(sf, ranges);
636 │     return ranges;
637 │   }
638 │ 
```

2026-05 の 4f9c824dd9e（#68454「Typecheck templates which would require inline typecheck blocks」）で、言語サービスは inline が要るテンプレート（export されていないクラスなど）でも TCB を作るようになりました。やり方は「元のファイルの中身を shim にコピーし、その shim の中で inline する」もので、`InliningMode.CopySourceToTcb` と呼ばれます（[第 6 回](06-tcx-context.md)）。すると shim には利用者のコードの写しも入るので、写しの中の型の誤り（元のファイルでもう報告されているもの）が shim の診断として二重に出てしまいます。

`getGeneratedCodeRanges` は、shim の中で TCB の関数が占める範囲を集めます。618〜621 行目、名前が `TCB_FUNCTION_PREFIX`（`_tcb`）で始まる関数宣言を見つけたら 622 行目で範囲を記録し、624 行目で中には入りません。615〜617 行目でインタフェースの中は見ません。631〜633 行目のコメントのとおり、テストの `it` の中のクラスのように TCB が関数の中に作られることがあるので、上の階層だけでなく木全体を歩きます。結果は 635 行目で `ts.SourceFile` を鍵に覚えます。この範囲を使う `filterShimDiagnostics`（639〜651 行目、[TypeCheckContext の章](../typecheck/03-typecheck-context.md)で引用）は、`CopySourceToTcb` のときだけ、開始位置が範囲の外にある診断を捨てます。

604〜606 行目の `generateAllTypeCheckBlocks` は、全部の TCB を作るだけの公開の入口です。言語サービスの「参照の検索」と「名前の変更」は、どのテンプレートから参照されているか分からないので、先にこれを呼びます（api/checker.ts:140〜145 のコメント、[第 9 回](09-tcx-api.md)）。

## 3. 診断の形：TemplateDiagnostic と makeTemplateDiagnostic

📄 `angular/packages/compiler-cli/src/ngtsc/typecheck/api/api.ts` L43–62 （▶ の行: 47, 51, 56, 62）

```ts
43 │ /**
44 │  * A `ts.Diagnostic` with additional information about the diagnostic related to template
45 │  * type-checking.
46 │  */
47 ▶ export interface TemplateDiagnostic extends ts.DiagnosticWithLocation {
48 │   /**
49 │    * The component with the template that resulted in this diagnostic.
50 │    */
51 ▶   sourceFile: ts.SourceFile;
52 │ 
53 │   /**
54 │    * The type check ID of the directive that resulted in this diagnostic.
55 │    */
56 ▶   typeCheckId: TypeCheckId;
57 │ }
58 │ 
59 │ /**
60 │  * A `TemplateDiagnostic` with a specific error code.
61 │  */
62 ▶ export type NgTemplateDiagnostic<T extends ErrorCode> = TemplateDiagnostic & {__ngCode: T};
```

テンプレートの診断は、TypeScript の `ts.DiagnosticWithLocation` に 2 つの欄を足した形です。51 行目の `sourceFile` はテンプレートを持つコンポーネントの .ts、56 行目の `typeCheckId` は 1 節で絞るのに使った TCB の id です。62 行目の `NgTemplateDiagnostic` は、さらに `__ngCode` で Angular の番号を型に持たせたもので、拡張診断（[第 10 回](10-tcx-extended-signal-defer.md)）が使います。

📄 `angular/packages/compiler-cli/src/ngtsc/typecheck/diagnostics/src/diagnostic.ts` L25–42 （▶ の行: 34–41）

```ts
25 │ /**
26 │  * Constructs a `ts.Diagnostic` for a given `ParseSourceSpan` within a template.
27 │  *
28 │  * @param id The unique type-check ID for the component.
29 │  * @param mapping The source mapping for the template (direct, indirect, or external).
30 │  * @param span The source span within the template where the diagnostic occurred.
31 │  * @param category The diagnostic category (Error, Warning, Suggestion, Message).
32 │  * @param code The numeric Angular error code.
33 │  * @param messageText The primary diagnostic message.
34 ▶  * @param relatedMessages Optional list of secondary related messages:
35 ▶  *   - Omit `sourceFile` (leave `undefined`) when `start` and `end` offsets correspond to
36 ▶  *     positions within the template itself. The diagnostic will automatically associate them
37 ▶  *     with the template source file (such as the parsed external HTML file or inline template node).
38 ▶  *   - Specify `sourceFile` only when the message points to an external file (e.g., a component,
39 ▶  *     directive, or pipe TypeScript declaration file) where `start` and `end` are offsets within
40 ▶  *     that specific source file.
41 ▶  * @param deprecatedDiagInfo Optional information about deprecation and related messages.
42 │  */
```

📄 `angular/packages/compiler-cli/src/ngtsc/typecheck/diagnostics/src/diagnostic.ts` L43–76 （▶ の行: 43, 45, 49–50, 56, 58–60, 65, 73–74）

```ts
43 ▶ export function makeTemplateDiagnostic(
44 │   id: TypeCheckId,
45 ▶   mapping: SourceMapping,
46 │   span: ParseSourceSpan,
47 │   category: ts.DiagnosticCategory,
48 │   code: number,
49 ▶   messageText: string | ts.DiagnosticMessageChain,
50 ▶   relatedMessages?: {
51 │     text: string;
52 │     start: number;
53 │     end: number;
54 │     sourceFile?: ts.SourceFile;
55 │   }[],
56 ▶   deprecatedDiagInfo?: DeprecatedDiagnosticInfo,
57 │ ): TemplateDiagnostic {
58 ▶   if (mapping.type === 'direct') {
59 ▶     let relatedInformation: ts.DiagnosticRelatedInformation[] | undefined = [];
60 ▶     if (relatedMessages !== undefined) {
61 │       for (const relatedMessage of relatedMessages) {
62 │         relatedInformation.push({
63 │           category: ts.DiagnosticCategory.Message,
64 │           code: 0,
65 ▶           file: relatedMessage.sourceFile ?? mapping.node.getSourceFile(),
66 │           start: relatedMessage.start,
67 │           length: relatedMessage.end - relatedMessage.start,
68 │           messageText: relatedMessage.text,
69 │         });
70 │       }
71 │     }
72 │ 
73 ▶     if (deprecatedDiagInfo !== undefined) {
74 ▶       relatedInformation.push(...(deprecatedDiagInfo.relatedMessages ?? []));
75 │     }
76 │ 
```

関連情報（`relatedMessages`）の約束は 34〜40 行目のコメントにあります。`sourceFile` を省くと「テンプレートの中の位置」、付けると「その .ts の中の位置」です。テンプレートが `template: '...'` のように 1 つの文字列で書かれている（direct）とき、59〜71 行目で関連情報を作り、65 行目の省いたときの既定は、テンプレートを持つ .ts（`mapping.node.getSourceFile()`）です。73〜75 行目、非推奨の提案（6 節）から来たときは、TypeScript が作った関連情報（「ここで非推奨にされた」）をそのまま足します。返す値（77〜92 行目）は[診断の対応付けの章](../typecheck/16-typecheck-diagnostics-mapping.md)の 6 節で読みました。

## 4. indirect と external、そして使われない isTemplateDiagnostic

テンプレートが文字列の連結など（indirect）や `templateUrl`（external）のときは、診断の `file` を、テンプレートの文字列から作った仮の `ts.SourceFile` にします（93〜107 行目と 213〜248 行目、[診断の対応付けの章](../typecheck/16-typecheck-diagnostics-mapping.md)の 6 節）。残りは、その仮のファイルが作れなかったときと、関連情報の作り方です。

📄 `angular/packages/compiler-cli/src/ngtsc/typecheck/diagnostics/src/diagnostic.ts` L108–145 （▶ の行: 108, 115, 123–124, 127, 133–134, 139–140）

```ts
108 ▶     } catch (e) {
109 │       let relatedInformation: ts.DiagnosticRelatedInformation[] = [];
110 │       if (relatedMessages !== undefined) {
111 │         for (const relatedMessage of relatedMessages) {
112 │           relatedInformation.push({
113 │             category: ts.DiagnosticCategory.Message,
114 │             code: 0,
115 ▶             file: relatedMessage.sourceFile ?? componentSf,
116 │             start: relatedMessage.start,
117 │             length: relatedMessage.end - relatedMessage.start,
118 │             messageText: relatedMessage.text,
119 │           });
120 │         }
121 │       }
122 │ 
123 ▶       const failureChain = makeDiagnosticChain(
124 ▶         `Failed to report an error in '${fileName}' at ${span.start.line + 1}:${
125 │           span.start.col + 1
126 │         }`,
127 ▶         [makeDiagnosticChain((e as Error)?.stack ?? `${e}`)],
128 │       );
129 │       return {
130 │         source: 'ngtsc',
131 │         category,
132 │         code,
133 ▶         messageText: addDiagnosticChain(messageText, [failureChain]),
134 ▶         file: componentSf,
135 │         sourceFile: componentSf,
136 │         typeCheckId: id,
137 │         // mapping.node represents either the 'template' or 'templateUrl' expression. getStart()
138 │         // and getEnd() are used because they don't include surrounding whitespace.
139 ▶         start: mapping.node.getStart(),
140 ▶         length: mapping.node.getEnd() - mapping.node.getStart(),
141 │         relatedInformation,
142 │         reportsDeprecated: deprecatedDiagInfo?.reportsDeprecated,
143 │       };
144 │     }
145 │ 
```

📄 `angular/packages/compiler-cli/src/ngtsc/typecheck/diagnostics/src/diagnostic.ts` L146–174 （▶ の行: 152, 160, 162, 164, 166, 168–169, 171–172）

```ts
146 │     let relatedInformation: ts.DiagnosticRelatedInformation[] = [];
147 │     if (relatedMessages !== undefined) {
148 │       for (const relatedMessage of relatedMessages) {
149 │         relatedInformation.push({
150 │           category: ts.DiagnosticCategory.Message,
151 │           code: 0,
152 ▶           file: relatedMessage.sourceFile ?? sf,
153 │           start: relatedMessage.start,
154 │           length: relatedMessage.end - relatedMessage.start,
155 │           messageText: relatedMessage.text,
156 │         });
157 │       }
158 │     }
159 │ 
160 ▶     let typeForMessage: string;
161 │ 
162 ▶     if (category === ts.DiagnosticCategory.Warning) {
163 │       typeForMessage = 'Warning';
164 ▶     } else if (category === ts.DiagnosticCategory.Suggestion) {
165 │       typeForMessage = 'Suggestion';
166 ▶     } else if (category === ts.DiagnosticCategory.Message) {
167 │       typeForMessage = 'Message';
168 ▶     } else {
169 ▶       typeForMessage = 'Error';
170 │     }
171 ▶     if (deprecatedDiagInfo !== undefined) {
172 ▶       relatedInformation.push(...(deprecatedDiagInfo.relatedMessages ?? []));
173 │     }
174 │ 
```

- **108〜144 行目**：仮のファイルを作るのに失敗したら、元の診断の文の下に「Failed to report an error in '…' at 行:列」と例外のスタックをつないで、テンプレートの式（`template` か `templateUrl` の値）の位置に出します（139〜140 行目）。2021-10 の 4a53b7f36b8（#44001「show meaningful diagnostic when reporting a template error fails」）で入りました。
- **146〜158 行目**：関連情報の既定のファイルは、direct と違って 152 行目の仮のファイル `sf` です。
- **160〜170 行目**：重さから「Warning」「Suggestion」「Message」「Error」の語を選び、続く 175〜184 行目（[診断の対応付けの章](../typecheck/16-typecheck-diagnostics-mapping.md)で引用）で「Error occurs in the template of component App.」の関連情報を 1 つ足します。171〜173 行目、非推奨の関連情報はその前に入ります。DEMO の「templateUrl の外部テンプレート」と「文字列をつないだテンプレート」の関連情報がこの文です。

📄 `angular/packages/compiler-cli/src/ngtsc/typecheck/diagnostics/src/diagnostic.ts` L243–254 （▶ の行: 250–252）

```ts
243 │     template,
244 │     ts.ScriptTarget.Latest,
245 │     /* setParentNodes */ false,
246 │     ts.ScriptKind.JSX,
247 │   );
248 │ }
249 │ 
250 ▶ export function isTemplateDiagnostic(diagnostic: ts.Diagnostic): diagnostic is TemplateDiagnostic {
251 ▶   return (
252 ▶     Object.hasOwn(diagnostic, 'componentFile') && ts.isSourceFile((diagnostic as any).componentFile)
253 │   );
254 │ }
```

250〜254 行目の `isTemplateDiagnostic` は、診断が `componentFile` という自分の欄を持つかで「テンプレートの診断か」を判定します。けれども 3 節の 51 行目のとおり、今の欄の名前は `sourceFile` で、`makeTemplateDiagnostic` も `componentFile` を作りません。2025-02 の c14386900f2（#60191「change TemplateId terminology」）で api.ts の `componentFile` を `sourceFile` に改名したとき、この関数の文字列だけが残りました。DEMO の診断はどれも「sourceFile の欄：あり、componentFile の欄：なし」なので、この関数はいつも偽を返します。今のリポジトリでこの関数を呼ぶ場所は無く（`grep -rn isTemplateDiagnostic packages` で定義の 1 件だけ）、npm のバンドル（22.2.7）にも入っていない（呼ばれないので消された）ため、動きへの影響はありません。

## 5. 非推奨の提案：TypeScript の言語サービスに shim を尋ねる

📄 `angular/packages/compiler-cli/src/ngtsc/typecheck/src/checker.ts` L705–740 （▶ の行: 707, 710, 715, 719, 726, 728, 732, 734）

```ts
705 │   getSuggestionDiagnosticsForFile(
706 │     sf: ts.SourceFile,
707 ▶     tsLs: ts.LanguageService,
708 │     optimizeFor: OptimizeFor,
709 │   ): ts.DiagnosticWithLocation[] {
710 ▶     switch (optimizeFor) {
711 │       case OptimizeFor.WholeProgram:
712 │         this.ensureAllShimsForAllFiles();
713 │         break;
714 │       case OptimizeFor.SingleFile:
715 ▶         this.ensureAllShimsForOneFile(sf);
716 │         break;
717 │     }
718 │ 
719 ▶     return this.perf.inPhase(PerfPhase.TtcSuggestionDiagnostics, () => {
720 │       const sfPath = absoluteFromSourceFile(sf);
721 │       const fileRecord = this.state.get(sfPath)!;
722 │ 
723 │       const diagnostics: (ts.DiagnosticWithLocation | null)[] = [];
724 │       const program = this.programDriver.getProgram();
725 │ 
726 ▶       if (fileRecord.hasInlines) {
727 │         diagnostics.push(
728 ▶           ...getDeprecatedSuggestionDiagnostics(tsLs, program, sfPath, fileRecord, this),
729 │         );
730 │       }
731 │ 
732 ▶       for (const [shimPath] of fileRecord.shimData) {
733 │         diagnostics.push(
734 ▶           ...getDeprecatedSuggestionDiagnostics(tsLs, program, shimPath, fileRecord, this),
735 │         );
736 │       }
737 │ 
738 │       return diagnostics.filter((diag): diag is ts.DiagnosticWithLocation => diag !== null);
739 │     });
740 │   }
```

📄 `angular/packages/compiler-cli/src/ngtsc/typecheck/src/checker.ts` L791–829 （▶ の行: 793, 795, 808, 814, 816, 820–821, 824–826）

```ts
791 │   getSuggestionDiagnosticsForComponent(
792 │     component: ts.ClassDeclaration,
793 ▶     tsLs: ts.LanguageService,
794 │   ): ts.DiagnosticWithLocation[] {
795 ▶     this.ensureShimForComponent(component);
796 │ 
797 │     return this.perf.inPhase(PerfPhase.TtcSuggestionDiagnostics, () => {
798 │       const sf = component.getSourceFile();
799 │       const sfPath = absoluteFromSourceFile(sf);
800 │       const shimPath = TypeCheckShimGenerator.shimFor(sfPath);
801 │ 
802 │       const fileRecord = this.getFileData(sfPath);
803 │ 
804 │       if (!fileRecord.shimData.has(shimPath)) {
805 │         return [];
806 │       }
807 │ 
808 ▶       const templateId = fileRecord.sourceManager.getTypeCheckId(component);
809 │       const shimRecord = fileRecord.shimData.get(shimPath)!;
810 │ 
811 │       const diagnostics: (TemplateDiagnostic | null)[] = [];
812 │       const program = this.programDriver.getProgram();
813 │ 
814 ▶       if (shimRecord.hasInlines) {
815 │         diagnostics.push(
816 ▶           ...getDeprecatedSuggestionDiagnostics(tsLs, program, sfPath, fileRecord, this),
817 │         );
818 │       }
819 │ 
820 ▶       diagnostics.push(
821 ▶         ...getDeprecatedSuggestionDiagnostics(tsLs, program, shimPath, fileRecord, this),
822 │       );
823 │ 
824 ▶       return diagnostics.filter(
825 ▶         (diag: TemplateDiagnostic | null): diag is TemplateDiagnostic =>
826 ▶           diag !== null && diag.typeCheckId === templateId,
827 │       );
828 │     });
829 │   }
```

提案の関数は、引数に TypeScript の言語サービス `tsLs` を取るのが違いです（707・793 行目）。shim をそろえる流れは診断と同じで（710〜717・795 行目）、TypeScript への問い合わせを `getSemanticDiagnostics` から `tsLs.getSuggestionDiagnostics` に替えたものが `getDeprecatedSuggestionDiagnostics` です。inline の TCB があれば元のファイルも（726〜730・814〜818 行目）、shim はいつも（732〜736・820〜822 行目）尋ねます。コンポーネントの版は 824〜827 行目で id で絞ります。2025-07 に入った d64dd27a026（#62054「support to report the deprecated API in the template」）の機能です。

📄 `angular/packages/compiler-cli/src/ngtsc/typecheck/src/checker.ts` L1985–2021 （▶ の行: 1988, 1990–1993, 2007–2009, 2012, 2020）

```ts
1985 │ /**
1986 │  * Returns the diagnostics that report deprecated symbols in the given TypeScript language service.
1987 │  *
1988 ▶  * There are two logins here:
1989 │  *
1990 ▶  * 1. For input properties, function calls, and so on, the diagnostics reported in the TypeScript
1991 ▶  *    Language Service can be directly transformed into template diagnostics.
1992 ▶  * 2. For the element tag deprecation, we need to manually connect the TCB node to the template node
1993 ▶  *    and generate the template diagnostics.
1994 │  */
1995 │ function getDeprecatedSuggestionDiagnostics(
1996 │   tsLs: ts.LanguageService,
1997 │   program: ts.Program,
1998 │   path: AbsoluteFsPath,
1999 │   fileRecord: FileTypeCheckingData,
2000 │   templateTypeChecker: TemplateTypeChecker,
2001 │ ): (TemplateDiagnostic | null)[] {
2002 │   const sourceFile = program.getSourceFile(path);
2003 │   if (sourceFile === undefined) {
2004 │     return [];
2005 │   }
2006 │ 
2007 ▶   const tsDiags = tsLs.getSuggestionDiagnostics(path).filter(isDeprecatedDiagnostics);
2008 ▶   const commonTemplateDiags = tsDiags.map((diag) => {
2009 ▶     return convertDiagnostic(diag, fileRecord.sourceManager);
2010 │   });
2011 │ 
2012 ▶   const elementTagDiags = getTheElementTagDeprecatedSuggestionDiagnostics(
2013 │     path,
2014 │     program,
2015 │     fileRecord,
2016 │     tsDiags,
2017 │ 
2018 │     templateTypeChecker,
2019 │   );
2020 ▶   return [...commonTemplateDiags, ...elementTagDiags];
2021 │ }
```

2007 行目、TypeScript の提案のうち `reportsDeprecated` を持つものだけを残します（2149〜2151 行目）。1990〜1993 行目のコメントのとおり、道は 2 つです。入力のプロパティや関数の呼び出しの非推奨は、TCB の中のその名前の位置に TypeScript が提案を付けるので、2008〜2010 行目でふつうの診断と同じく変換すれば、テンプレートの位置に戻ります。要素のタグ（`<app-old>`）の非推奨は、TCB の中では `null! as i0.Old` の型の名前に付くので、そのままでは戻せません（位置のコメントが付いているのは変数の宣言の方）。そこで 2012 行目の関数で、TCB の節点とテンプレートの要素をつなぎ直します。

📄 `angular/packages/compiler-cli/src/ngtsc/typecheck/src/checker.ts` L2023–2058 （▶ の行: 2028–2029, 2032–2033, 2036, 2042, 2057）

````ts
2023 │ /**
2024 │  * Connect the TCB node to the template node and generate the template diagnostics.
2025 │  *
2026 │  * How to generate the template diagnostics:
2027 │  *
2028 ▶  * 1. For each diagnostic, find the TCB node that is reported.
2029 ▶  * 2. Build a map called `nodeToDiag` that the key is the type node and value is the diagnostic.
2030 │  *    For example:
2031 │  *    ```
2032 ▶  *    var _t1 = null! as TestDir;
2033 ▶  *                       ^^^^^^^------ This is diagnostic node that is reported by the ts.
2034 │  *    ```
2035 │  *    The key is the class component of TestDir.
2036 ▶  * 3. Find the all directive nodes in the TCB.
2037 │  *    For example:
2038 │  *    In the above example, the directive node is `_t1`, get the type of `_t1` which is the
2039 │  *    class component of `TestDir`. Check if there is a diagnostic in the `nodeToDiag` map
2040 │  *    that matches the class component of `TestDir`.
2041 │  *    If there is a match, it means that the diagnostic is reported for the directive node
2042 ▶  * 4. Generate the template diagnostic and return the template diagnostics.
2043 │  */
2044 │ function getTheElementTagDeprecatedSuggestionDiagnostics(
2045 │   shimPath: AbsoluteFsPath,
2046 │   program: ts.Program,
2047 │   fileRecord: FileTypeCheckingData,
2048 │   diags: TsDeprecatedDiagnostics[],
2049 │   templateTypeChecker: TemplateTypeChecker,
2050 │ ): TemplateDiagnostic[] {
2051 │   const sourceFile = program.getSourceFile(shimPath);
2052 │   if (sourceFile === undefined) {
2053 │     return [];
2054 │   }
2055 │ 
2056 │   const typeChecker = program.getTypeChecker();
2057 ▶   const nodeToDiag = new Map<ts.ClassDeclaration, ts.DiagnosticWithLocation>();
2058 │ 
````

📄 `angular/packages/compiler-cli/src/ngtsc/typecheck/src/checker.ts` L2059–2097 （▶ の行: 2060–2062, 2067, 2071–2073, 2077, 2081, 2084–2085, 2090）

```ts
2059 │   for (const tsDiag of diags) {
2060 ▶     const diagNode = getTokenAtPosition(sourceFile, tsDiag.start);
2061 ▶     const nodeType = typeChecker.getTypeAtLocation(diagNode);
2062 ▶     const nodeSymbolDeclarations = nodeType.getSymbol()?.declarations;
2063 │     const decl =
2064 │       nodeSymbolDeclarations !== undefined && nodeSymbolDeclarations.length > 0
2065 │         ? nodeSymbolDeclarations[0]
2066 │         : undefined;
2067 ▶     if (decl === undefined || !ts.isClassDeclaration(decl)) {
2068 │       continue;
2069 │     }
2070 │ 
2071 ▶     const directiveForDiagnostic = templateTypeChecker.getDirectiveMetadata(decl);
2072 ▶     // For now, we only report deprecations for components. This is because
2073 ▶     // directive spans apply to the entire element, so it would cause the deprecation to
2074 │     // appear as a deprecation for the element rather than whatever the selector (likely an attribute)
2075 │     // is for the directive. Technically components have this issue as well but nearly
2076 │     // all component selectors are element selectors.
2077 ▶     if (directiveForDiagnostic === null || !directiveForDiagnostic.isComponent) {
2078 │       continue;
2079 │     }
2080 │ 
2081 ▶     nodeToDiag.set(decl, tsDiag);
2082 │   }
2083 │ 
2084 ▶   const directiveNodesInTcb = findAllMatchingNodes(sourceFile, {
2085 ▶     filter: isDirectiveDeclaration,
2086 │   });
2087 │ 
2088 │   const templateDiagnostics: TemplateDiagnostic[] = [];
2089 │   for (const directive of directiveNodesInTcb) {
2090 ▶     const directiveType = typeChecker.getTypeAtLocation(directive);
2091 │     const directiveSymbolDeclarations = directiveType.getSymbol()?.declarations;
2092 │ 
2093 │     const decl =
2094 │       directiveSymbolDeclarations !== undefined && directiveSymbolDeclarations.length > 0
2095 │         ? directiveSymbolDeclarations[0]
2096 │         : undefined;
2097 │     if (decl === undefined) {
```

📄 `angular/packages/compiler-cli/src/ngtsc/typecheck/src/checker.ts` L2098–2127 （▶ の行: 2103, 2107–2109, 2119, 2124–2125）

```ts
2098 │       continue;
2099 │     }
2100 │     if (!ts.isClassDeclaration(decl)) {
2101 │       continue;
2102 │     }
2103 ▶     const diagnostic = nodeToDiag.get(decl);
2104 │     if (diagnostic === undefined) {
2105 │       continue;
2106 │     }
2107 ▶     const fullMapping = getSourceMapping(
2108 ▶       diagnostic.file,
2109 ▶       directive.getStart(),
2110 │       fileRecord.sourceManager,
2111 │       /**
2112 │        * Don't set to true, the deprecated diagnostics will be ignored if this is a diagnostics request.
2113 │        * Only the deprecated diagnostics will be reported here.
2114 │        */
2115 │       // For example:
2116 │       // var _t2 /*T:DIR*/ /*87,104*/ = _ctor1({ "name": ("") /*96,103*/ }) /*D:ignore*/;
2117 │       // At the end of the statement, there is a comment `/*D:ignore*/` which means that this diagnostic
2118 │       // should be ignored in diagnostics request.
2119 ▶       /*isDiagnosticsRequest*/ false,
2120 │     );
2121 │     if (fullMapping === null) {
2122 │       continue;
2123 │     }
2124 ▶     const {sourceLocation, sourceMapping: templateSourceMapping, span} = fullMapping;
2125 ▶     const templateDiagnostic = makeTemplateDiagnostic(
2126 │       sourceLocation.id,
2127 │       templateSourceMapping,
```

📄 `angular/packages/compiler-cli/src/ngtsc/typecheck/src/checker.ts` L2128–2151 （▶ の行: 2128–2130, 2133–2135, 2140, 2149–2150）

```ts
2128 ▶       span,
2129 ▶       diagnostic.category,
2130 ▶       diagnostic.code,
2131 │       diagnostic.messageText,
2132 │       undefined,
2133 ▶       diagnostic.reportsDeprecated !== undefined
2134 ▶         ? {
2135 ▶             reportsDeprecated: diagnostic.reportsDeprecated,
2136 │             relatedMessages: diagnostic.relatedInformation,
2137 │           }
2138 │         : undefined,
2139 │     );
2140 ▶     templateDiagnostics.push(templateDiagnostic);
2141 │   }
2142 │ 
2143 │   return templateDiagnostics;
2144 │ }
2145 │ 
2146 │ type TsDeprecatedDiagnostics = Required<Pick<ts.DiagnosticWithLocation, 'reportsDeprecated'>> &
2147 │   ts.DiagnosticWithLocation;
2148 │ 
2149 ▶ function isDeprecatedDiagnostics(diag: ts.DiagnosticWithLocation): diag is TsDeprecatedDiagnostics {
2150 ▶   return diag.reportsDeprecated !== undefined;
2151 │ }
```

1. **2059〜2082 行目：提案の位置の型から、クラスの宣言を引く**

   2060 行目で提案の位置の字句、2061 行目でその型、2062〜2066 行目で型の記号の最初の宣言を引き、クラスでなければ飛ばします。2071 行目でディレクティブのメタデータを引き、2077 行目でコンポーネントでなければ飛ばします。2072〜2076 行目のコメントのとおり、属性で付くディレクティブの範囲は要素全体なので、要素の非推奨のように見えてしまうからです。言語サービスの spec にも it `should not report deprecated for directive attribute`（language-service/test/diagnostic\_spec.ts:737）があります。
2. **2084〜2086 行目：TCB の中のディレクティブの変数を全部集める**

   `isDirectiveDeclaration` は `var _t2 /*T:DIR:0*/ = null! as i0.Child` の形の宣言を選びます（TCB のコメントの読み方は[第 7 回](07-tcx-completion.md)）。
3. **2089〜2106 行目：型で突き合わせる**

   変数の型のクラスが 2081 行目の表にあれば、その変数がその要素のコンポーネントです。
4. **2107〜2123 行目：変数の位置からテンプレートの位置へ**

   `getSourceMapping`（tcb\_util.ts、[第 8 回](08-tcx-tcb-utils.md)）で、変数の位置のコメント（要素の開始タグの範囲）を引きます。2119 行目で `isDiagnosticsRequest` を偽にするのは、2111〜2118 行目のコメントのとおり、診断の問い合わせなら `/*D:ignore*/` の付いた文を無視してしまうからです。
5. **2125〜2140 行目：提案を作る**

   3 節の `makeTemplateDiagnostic` に、TypeScript の提案の重さ・番号（TS6385）・文と、2133〜2138 行目の非推奨の情報を渡します。

## 6. DEMO：誤りの種類を切り替えて、診断と提案を見る

> **🧪 DEMO — 本物の TemplateTypeChecker の診断と提案（記録）**
>
> これは記録です。npm の `@angular/compiler-cli` 22.2.7 で、`enableTemplateTypeChecker` を真にした `NgCompiler` を作り、場面ごとに 3 つの関数を呼びました。提案の関数に渡す `tsLs` は、型チェックのプログラムと同じ `ts.SourceFile` を使う `ts.LanguageService` を手で作ったものです（言語サービスでは tsserver のものが渡されます）。位置は「ファイル:行:列「その範囲の文字」」です。
>
> ▶ [このデモはサイトで動かせます](https://angular-deep-dive-cyan.vercel.app/chapter/tcx-checker-diagnostics)

記録から分かることです。

- 「同じファイルに 2 つのコンポーネント」：ForFile は `tcb1`（A）と `tcb2`（App）の 2 件、ForComponent(App) は 1 件です（1 節の 786 行目）。
- 「templateUrl の外部テンプレート」は file が app.html で、行と列は app.html の中の 2:8 です。「文字列をつないだテンプレート」は file が `app.ts (App template)` という仮の名前で、1:9 はつないだあとの文字列の中の位置です。どちらにも「Error occurs in the template of component App.」の関連情報が付き、その位置は app.ts の `template` / `templateUrl` の値です（4 節）。
- 「式の構文の誤り」（`{{ n + }}`）は、NG5002 の構文の誤りに加えて TS2532「Object is possibly 'undefined'.」が出ます。式の解析器が足りない右辺を `EmptyExpr` にし、TCB はそれを `undefined` と書く（compiler/src/typecheck/expression.ts:376〜380）ので、TCB が `(this).n + undefined` になるためです。1 つの書き間違いに 2 つの診断が出ます。
- 「HTML の構文の誤り」は NG5002 だけで、同じテンプレートの `n.nope` の TS2339 は出ません。HTML の構文が壊れたテンプレートには TCB を作らない一方、式の構文の誤りでは TCB を作る、という違いが 1 つ上の場面との差です。
- 「非推奨」の提案は 3 件で、どれも TS6385・Suggestion・reportsDeprecated です。`appTip` と `legacy` は TypeScript の提案を変換したもの（5 節の 2008〜2010 行目）、`<app-old />` は開始タグ全体の範囲で、要素のタグの道（2107〜2140 行目）から来ています。属性で付く `appOldDir` は、2077 行目で飛ばされて出ません。

📄 `記録のスクリプト（rec-lib.mjs と rec-ch2.mjs。手元の作業フォルダで node rec-ch2.mjs <出力>）`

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

// ===== rec-ch2.mjs =====
// 第 2 回（tcx-checker-diagnostics）の記録。`node rec-ch2.mjs <出力の .data.ts>`
// 場面ごとに小さなプロジェクトを作り、getDiagnosticsForComponent・getDiagnosticsForFile・
// getSuggestionDiagnosticsForComponent の結果（コード・文・位置・関連情報）を写す。
import path from 'node:path';
import { withChecker, toDiagFull, makeTsLs, OptimizeFor, VERSION, writeDataTs } from './rec-lib.mjs';

const SCENES = {
  typeError: {
    label: '型の誤り（入力と式）',
    files: {
      'app.ts': `import {Component, input} from '@angular/core';

@Component({selector: 'app-child', template: ''})
export class Child {
  count = input(0);
}

@Component({
  selector: 'app-root',
  imports: [Child],
  template: '<app-child [count]="label" /> {{ label.foo }}',
})
export class App {
  label = 'x';
}
`,
    },
  },
  twoInFile: {
    label: '同じファイルに 2 つのコンポーネント',
    files: {
      'app.ts': `import {Component} from '@angular/core';

@Component({selector: 'app-a', template: '{{ a.nope }}'})
export class A {
  a = 1;
}

@Component({selector: 'app-root', template: '{{ b.nope }}'})
export class App {
  b = 2;
}
`,
    },
  },
  external: {
    label: 'templateUrl の外部テンプレート',
    files: {
      'app.ts': `import {Component} from '@angular/core';

@Component({selector: 'app-root', templateUrl: './app.html'})
export class App {
  n = 1;
}
`,
      'app.html': `<p>
  {{ n.toUpperCase() }}
</p>
`,
    },
  },
  indirect: {
    label: '文字列をつないだテンプレート（indirect）',
    files: {
      'app.ts': `import {Component} from '@angular/core';

const OPEN = '<p>';

@Component({selector: 'app-root', template: OPEN + '{{ n.toUpperCase() }}</p>'})
export class App {
  n = 1;
}
`,
    },
  },
  exprParseError: {
    label: '式の構文の誤り',
    files: {
      'app.ts': `import {Component} from '@angular/core';

@Component({selector: 'app-root', template: '<p>{{ n + }}</p>'})
export class App {
  n = 1;
}
`,
    },
  },
  htmlParseError: {
    label: 'HTML の構文の誤り',
    files: {
      'app.ts': `import {Component} from '@angular/core';

@Component({selector: 'app-root', template: '<p>{{ n.nope }}</p><div></span>'})
export class App {
  n = 1;
}
`,
    },
  },
  deprecated: {
    label: '非推奨の要素・入力・関数（提案）',
    files: {
      'app.ts': `import {Component, Directive, input} from '@angular/core';

/** @deprecated use app-new instead */
@Component({selector: 'app-old', template: ''})
export class Old {}

@Directive({selector: '[appTip]'})
export class Tip {
  /** @deprecated use tip2 */
  appTip = input('');
}

/** @deprecated use [appNewDir] */
@Directive({selector: '[appOldDir]'})
export class OldDir {}

@Component({
  selector: 'app-root',
  imports: [Old, Tip, OldDir],
  template: '<app-old /><span appTip="hi"></span><b appOldDir></b>{{ legacy() }}',
})
export class App {
  /** @deprecated call modern() */
  legacy() {
    return 1;
  }
}
`,
    },
  },
};

const out = {};
for (const [key, scene] of Object.entries(SCENES)) {
  out[key] = withChecker(scene.files, {}, ({ checker, cls, sf, compiler, options }) => {
    const app = cls('app.ts', 'App');
    const forComponent = checker.getDiagnosticsForComponent(app).map(toDiagFull);
    const forFile = checker.getDiagnosticsForFile(sf('app.ts'), OptimizeFor.SingleFile).map(toDiagFull);
    let suggestions = [];
    if (key === 'deprecated' || key === 'typeError') {
      const tsLs = makeTsLs(compiler, options);
      suggestions = checker.getSuggestionDiagnosticsForComponent(app, tsLs).map(toDiagFull);
    }
    return { label: scene.label, files: scene.files, forComponent, forFile, suggestions };
  });
}

writeDataTs(process.argv[2], `@angular/compiler-cli ${VERSION.full} の TemplateTypeChecker の診断を Node で動かした記録（rec-ch2.mjs）`, {
  RECORDED: { version: VERSION.full, scenes: out },
});
console.log('wrote', process.argv[2]);

```

## テストと直し方

| spec | describe / it | bazel のターゲット |
| --- | --- | --- |
| typecheck/test/diagnostics\_spec.ts | describe `template diagnostics`（17 行目）、`method call spans`（783）、`property write spans`（847）。it `computes line and column offsets`（664）など | `//packages/compiler-cli/src/ngtsc/typecheck/test:test` |
| typecheck/test/type\_checker\_spec.ts | describe `when inlining is unsupported`（137）の it `should filter out diagnostics from copied source in CopySourceToTcb mode`（213）と `should not filter out template errors in CopySourceToTcb mode`（235） | 同上 |
| language-service/test/diagnostic\_spec.ts | describe `getSuggestedDiagnostics`（591）。it `should report deprecated for component tag without generics`（663）、`should not report deprecated for directive attribute`（737） | `//packages/language-service/test:test` |

### 手元で走らせた結果

📄 `ターミナル（../angular で）`

```
cd ../angular
pnpm bazel test //packages/compiler-cli/src/ngtsc/typecheck/test:test --nocache_test_results --test_output=all \
  '--test_arg=--filter=template diagnostics|method call spans|property write spans'
pnpm bazel test //packages/language-service/test:test --nocache_test_results --test_output=all \
  '--test_arg=--filter=getSuggestedDiagnostics'
```

📄 `出力（2026-12-03 に実行。抜粋）`

```
//packages/compiler-cli/src/ngtsc/typecheck/test:test
184 specs, 0 failures
//packages/compiler-cli/src/ngtsc/typecheck/test:test                    PASSED in 2.8s

//packages/language-service/test:test（--filter=getSuggestedDiagnostics、4 つの shard）
1 spec, 0 failures
1 spec, 0 failures
2 specs, 0 failures
2 specs, 0 failures
//packages/language-service/test:test                                    PASSED in 1.7s
```

3 つの describe の名前を `|` でつないだ正規表現で 184 件が選ばれました。言語サービスの describe `getSuggestedDiagnostics` は 6 つの it が 4 つの shard に分かれて 1・1・2・2 件です。CopySourceToTcb の 2 件は [第 1 回](01-tcx-checker-state.md)の `--filter=TemplateTypeChecker`（408 件）に含まれます。

### 直すとしたら

- `isTemplateDiagnostic`（diagnostic.ts:250〜254）は、`componentFile` を `sourceFile` にし、`typeCheckId` の有無も見る形にするか、使われていないので消すかの判断です。消すなら diagnostics/index.ts の再 export はそのままで済みます。固める spec は diagnostics\_spec.ts に「`getDiagnosticsForComponent` の結果を `isTemplateDiagnostic` に渡すと真」の it を足す形です。
- 式の構文の誤りで出る TS2532 は、TCB を書く compiler/src/typecheck/expression.ts の `visitEmptyExpr`（376〜380 行目）の話で、この章の範囲の外です。`undefined` の代わりに型の誤りにならない式（たとえば `(null as any)`）を書くか、構文の誤りのある式の診断を `/*D:ignore*/` で隠すかの判断になります。

## 聞かれそうな質問

**Q. getDiagnosticsForComponent は、そのコンポーネントの分だけ型チェックするのですか？**

いいえ。TypeScript に尋ねる単位は shim のファイル全体で（772 行目）、同じファイルのほかのコンポーネントの診断も一度作られます。最後に 784〜787 行目で、`typeCheckId` がそのコンポーネントのものだけを残します。

**Q. 外部テンプレートの誤りは、どのファイルの何行目として報告されますか？**

.html の中の行と列です。`file` は .html から作った仮の `ts.SourceFile`、`sourceFile` はコンポーネントの .ts で、関連情報に「Error occurs in the template of component …」と .ts の `templateUrl` の位置が付きます（diagnostic.ts:146〜199）。

**Q. 非推奨のディレクティブを属性で使っても、提案が出ないのはなぜですか？**

checker.ts 2077 行目でコンポーネントだけに絞っているからです。2072〜2076 行目のコメントのとおり、属性のディレクティブの範囲は要素全体になり、要素が非推奨に見えてしまうためで、言語サービスの spec（diagnostic\_spec.ts:737）もこの振る舞いを固めています。

**Q. CopySourceToTcb のときに捨てる診断は、どう見分けますか？**

開始位置が、`_tcb` で始まる関数の範囲（`getGeneratedCodeRanges`、608〜637 行目）の外にあるかどうかです。写した利用者のコードの誤りは範囲の外にあるので捨てられ、テンプレートの誤りは TCB の中なので残ります。

**Q. isTemplateDiagnostic は信用してよいですか？**

今は使えません。250〜254 行目は改名前の欄 `componentFile` を見るので、どの診断にも偽を返します。テンプレートの診断か知りたいなら、`typeCheckId` と `sourceFile` の欄があるかを見ます。

## 読み終えて

- 診断の関数は、inline の元のファイル・shim・shim を作ったときの診断・テンプレートの解析の誤りの 4 か所から集め、コンポーネントの版だけが最後に TCB の id で絞る
- CopySourceToTcb の shim では、`_tcb` の関数の範囲の外の診断（写した利用者のコードの分）を捨てる
- 診断の形 `TemplateDiagnostic` は `sourceFile` と `typeCheckId` を足したもので、`isTemplateDiagnostic` は改名前の欄名のまま取り残されている
- 非推奨の提案は TypeScript の言語サービスに shim を尋ねて作る。要素のタグだけは TCB のディレクティブの変数とつなぎ直し、属性のディレクティブは出さない
- 式の構文の誤りは TCB に `undefined` として残り、NG5002 に加えて TS2532 が出る

---

← 前: [TemplateTypeCheckerImpl の状態：shim・ファイルの記録・前の結果の引き継ぎ](01-tcx-checker-state.md)  
次: [スコープと import の候補：getPotentialTemplateDirectives から getPotentialImportsFor まで](03-tcx-checker-scope.md) →
