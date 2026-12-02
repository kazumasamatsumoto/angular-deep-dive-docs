[目次](../README.md) › [テンプレート型チェックの読み残し：TemplateTypeChecker・記号・帯域外の診断・拡張診断を行で埋める](README.md) › 第 1 回 / 全 12 回

# TemplateTypeCheckerImpl の状態：shim・ファイルの記録・前の結果の引き継ぎ

> typecheck/src/checker.ts の TemplateTypeCheckerImpl の骨組み：state（FileTypeCheckingData と shim の記録）とクラスごとの 4 つのキャッシュ、getLatestComponentState、TCB をそろえる 3 つの入口（ensureAllShimsForAllFiles・ensureAllShimsForOneFile・ensureShimForComponent）と 3 つのホスト、maybeAdoptPriorResults による前のビルドの引き継ぎ、inline を使った記録の破棄（clearAllShimDataUsingInlines）、invalidateClass が消すものと消さないもの。

angular/angular · 読了 約 13 分 · 発展 · [サイトで読む（デモが動きます）](https://angular-deep-dive-cyan.vercel.app/chapter/tcx-checker-state)

---

この章では、言語サービスと ngc の両方から呼ばれる `TemplateTypeCheckerImpl` が、何を覚えているか（状態）を行で読みます。ファイルごとの記録 `FileTypeCheckingData`、TCB を入れる shim（`.ngtypecheck.ts`）の記録、3 つの「TCB をそろえる」入口と、それぞれが使うホスト、前のビルドの結果の引き継ぎ、そして `invalidateClass` が消すものと消さないものです。最後に、本物の `@angular/compiler-cli` を Node で動かし、操作の 1 つずつのあとに private な `state` を写した記録で確かめます。

読む対象は `packages/compiler-cli/src/ngtsc/typecheck/src/checker.ts`（2258 行）の前半の骨組みと末尾のホストのクラスです。この窓口が言語サービスに何を答えるか（getSymbolOfNode・getTypeOfSymbol）は[TemplateTypeChecker の章](../typecheck/19-typecheck-template-type-checker.md)で、派生したプログラムの作り直しと `maybeAdoptPriorResults`・`ensureAllShimsForAllFiles` の本体は[派生した ts.Program の章](../typecheck/04-typecheck-program-driver.md)で読みました。ここではその間に残っている行を読みます。

1. **1. TemplateTypeCheckerImpl の状態**（この章）
2. [2. 診断を集めて返す](02-tcx-checker-diagnostics.md)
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
> 引用は ../angular（8576f161ae4、22.2.0-next.7）の行です。DEMO の記録は npm の `@angular/compiler-cli` 22.2.7 を Node で動かしたものです。この章で読む checker.ts の関数は、ソースを JavaScript に直して 22.2.7 のバンドルと比べ、89 個すべてが同じ中身でした（比べ方は 6 節の下）。8576f161ae4 から新しい本家（74961c66242）までに checker.ts は変わっていません。

## 1. 状態は 1 つの Map と、4 つのキャッシュ

shim は、元の `app.ts` ごとに 1 つ作られる `app.ngtypecheck.ts` という仮のファイルで、TCB（テンプレートを書き直した TypeScript の関数）が入ります（置き場所の選び方は[TypeCheckContext の章](../typecheck/03-typecheck-context.md)）。`TemplateTypeCheckerImpl` が覚えているのは、主にこの shim の記録です。

![TemplateTypeCheckerImpl の状態。ファイルの単位の記録（左）と、クラスの単位のキャッシュ（右）。invalidateClass は左のファイルの shim の記録ごと消すが、右はそのクラスの行しか消さない](../assets/tcx-checker-state-1.svg)

*TemplateTypeCheckerImpl の状態。ファイルの単位の記録（左）と、クラスの単位のキャッシュ（右）。invalidateClass は左のファイルの shim の記録ごと消すが、右はそのクラスの行しか消さない*

📄 `angular/packages/compiler-cli/src/ngtsc/typecheck/src/checker.ts` L251–289 （▶ の行: 251, 256–258, 260, 268, 274–275, 277, 287–288）

```ts
251 ▶   private state = new Map<AbsoluteFsPath, FileTypeCheckingData>();
252 │ 
253 │   /**
254 │    * Stores the `CompletionEngine` which powers autocompletion for each component class.
255 │    *
256 ▶    * Must be invalidated whenever the component's template or the `ts.Program` changes. Invalidation
257 ▶    * on template changes is performed within this `TemplateTypeCheckerImpl` instance. When the
258 ▶    * `ts.Program` changes, the `TemplateTypeCheckerImpl` as a whole is destroyed and replaced.
259 │    */
260 ▶   private completionCache = new Map<ts.ClassDeclaration, CompletionEngine>();
261 │   /**
262 │    * Stores the `SymbolBuilder` which creates symbols for each component class.
263 │    *
264 │    * Must be invalidated whenever the component's template or the `ts.Program` changes. Invalidation
265 │    * on template changes is performed within this `TemplateTypeCheckerImpl` instance. When the
266 │    * `ts.Program` changes, the `TemplateTypeCheckerImpl` as a whole is destroyed and replaced.
267 │    */
268 ▶   private symbolBuilderCache = new Map<ts.ClassDeclaration, SymbolBuilder>();
269 │ 
270 │   /**
271 │    * Stores directives and pipes that are in scope for each component.
272 │    *
273 │    * Unlike other caches, the scope of a component is not affected by its template. It will be
274 ▶    * destroyed when the `ts.Program` changes and the `TemplateTypeCheckerImpl` as a whole is
275 ▶    * destroyed and replaced.
276 │    */
277 ▶   private scopeCache = new Map<ts.ClassDeclaration, ScopeData>();
278 │ 
279 │   /**
280 │    * Stores potential element tags for each component (a union of DOM tags as well as directive
281 │    * tags).
282 │    *
283 │    * Unlike other caches, the scope of a component is not affected by its template. It will be
284 │    * destroyed when the `ts.Program` changes and the `TemplateTypeCheckerImpl` as a whole is
285 │    * destroyed and replaced.
286 │    */
287 ▶   private elementTagCache = new Map<ts.ClassDeclaration, Map<string, PotentialDirective | null>>();
288 ▶   private generatedRangeCache = new WeakMap<ts.SourceFile, ts.TextRange[]>();
289 │ 
```

📄 `angular/packages/compiler-cli/src/ngtsc/typecheck/src/checker.ts` L290–308 （▶ の行: 290–291, 294–297, 301–303, 306）

```ts
290 ▶   private isComplete = false;
291 ▶   private priorResultsAdopted = false;
292 │ 
293 │   constructor(
294 ▶     private originalProgram: ts.Program,
295 ▶     readonly programDriver: ProgramDriver,
296 ▶     private typeCheckAdapter: ProgramTypeCheckAdapter,
297 ▶     private config: TypeCheckingConfig,
298 │     private refEmitter: ReferenceEmitter,
299 │     private reflector: ReflectionHost,
300 │     private compilerHost: Pick<ts.CompilerHost, 'getCanonicalFileName' | 'getSourceFile'>,
301 ▶     private priorBuild: IncrementalBuild<unknown, FileTypeCheckingData>,
302 ▶     private readonly metaReader: MetadataReader,
303 ▶     private readonly localMetaReader: MetadataReaderWithIndex,
304 │     private readonly ngModuleIndex: NgModuleIndex,
305 │     private readonly componentScopeReader: ComponentScopeReader,
306 ▶     private readonly typeCheckScopeRegistry: TypeCheckScopeRegistry,
307 │     private readonly perf: PerfRecorder,
308 │   ) {}
```

- **251 行目 `state`**：元のファイルの絶対パス → `FileTypeCheckingData`（2 節）。TCB を作ったかどうか、作った shim はどれかを、ファイルの単位で持ちます。
- **260・268 行目**：コンポーネントのクラスごとの `CompletionEngine`（[第 7 回](07-tcx-completion.md)）と `SymbolBuilder`（[第 4 回](04-tcx-symbols.md)）。256〜258 行目のコメントのとおり、テンプレートが変わったら自分で捨て、`ts.Program` が変わったら checker ごと作り直される、という約束です。
- **277・287 行目**：スコープ（使えるディレクティブと pipe）と要素のタグの表（[第 3 回](03-tcx-checker-scope.md)）。274〜275 行目、こちらはテンプレートに左右されないと書かれています。
- **288 行目**：shim の中で TCB の関数が占める範囲（[第 2 回](02-tcx-checker-diagnostics.md)）。`ts.SourceFile` が鍵の WeakMap なので、shim が作り直されれば自然に外れます。
- **290・291 行目**：全ファイルの TCB がそろったか（`isComplete`）と、前の結果をもう引き継いだか（`priorResultsAdopted`）。

コンストラクタの 294 行目 `originalProgram` は利用者のプログラム（TCB を足す前）、295 行目 `programDriver` は TCB を足した派生のプログラムを作る係です。296 行目の `typeCheckAdapter` は `ProgramTypeCheckAdapter`（api/context.ts）で、実体は `TraitCompiler` です。「このファイルの全部のクラスについて、TCB を作る context にディレクティブを登録して」と頼む相手で、登録の中身は[第 6 回](06-tcx-context.md)で読みます。297 行目の `config` は strictTemplates などから作られた `TypeCheckingConfig`（[第 9 回](09-tcx-api.md)）、301 行目の `priorBuild` は前のビルドの結果を尋ねる窓口（`IncrementalCompilation`）、302〜306 行目はスコープとメタデータを読む係です。

## 2. ファイルの記録：FileTypeCheckingData と shim の記録

📄 `angular/packages/compiler-cli/src/ngtsc/typecheck/src/checker.ts` L1794–1824 （▶ の行: 1803, 1809, 1814–1815, 1817, 1823）

```ts
1794 │ /**
1795 │  * Data for template type-checking related to a specific input file in the user's program (which
1796 │  * contains components to be checked).
1797 │  */
1798 │ export interface FileTypeCheckingData {
1799 │   /**
1800 │    * Whether the type-checking shim required any inline changes to the original file, which affects
1801 │    * whether the shim can be reused.
1802 │    */
1803 ▶   hasInlines: boolean;
1804 │ 
1805 │   /**
1806 │    * Information for mapping diagnostics from inlined type check blocks
1807 │    * back to their original sources.
1808 │    */
1809 ▶   sourceManager: DirectiveSourceManager;
1810 │ 
1811 │   /**
1812 │    * Data for each shim generated from this input file.
1813 │    *
1814 ▶    * A single input file will generate one or more shim files that actually contain template
1815 ▶    * type-checking code.
1816 │    */
1817 ▶   shimData: Map<AbsoluteFsPath, ShimTypeCheckingData>;
1818 │ 
1819 │   /**
1820 │    * Whether the template type-checker is certain that all components from this input file have had
1821 │    * type-checking code generated into shims.
1822 │    */
1823 ▶   isComplete: boolean;
1824 │ }
```

📄 `angular/packages/compiler-cli/src/ngtsc/typecheck/src/checker.ts` L1103–1114 （▶ の行: 1105–1110, 1113）

```ts
1103 │ 
1104 │   getFileData(path: AbsoluteFsPath): FileTypeCheckingData {
1105 ▶     if (!this.state.has(path)) {
1106 ▶       this.state.set(path, {
1107 ▶         hasInlines: false,
1108 ▶         sourceManager: new DirectiveSourceManager(),
1109 ▶         isComplete: false,
1110 ▶         shimData: new Map(),
1111 │       });
1112 │     }
1113 ▶     return this.state.get(path)!;
1114 │   }
```

1 つの元のファイルについて、4 つの欄を持ちます。1803 行目の `hasInlines` は「TCB の一部を元のファイルに差し込んだ（inline）か」、1809 行目の `sourceManager` は TCB の位置からテンプレートの位置に戻す表（[診断の対応付けの章](../typecheck/16-typecheck-diagnostics-mapping.md)）、1817 行目の `shimData` は shim のパス → `ShimTypeCheckingData`（TCB の id ごとの `TypeCheckData` と、shim を作るときに出た診断）、1823 行目の `isComplete` は「このファイルの全部のクラスの TCB がある」と言い切れるかです。1814〜1815 行目のコメントは「1 つ以上の shim」と書きますが、shim の名前はファイルから 1 つに決まる（`TypeCheckShimGenerator.shimFor`）ので、実際の `shimData` はいつも 0 か 1 件です。DEMO の表でも、どの時点でも 1 件以下です。

`getFileData` は「無ければ空で作る」関数で、1106〜1111 行目のとおり最初は inline なし・未完了・shim なしです。`TypeCheckContextImpl` もホスト経由でこれを呼ぶので、TCB をまだ 1 つも作っていないファイルでも、問い合わせたあとには `state` に空の記録が残ります。

📄 `angular/packages/compiler-cli/src/ngtsc/typecheck/src/checker.ts` L547–584 （▶ の行: 547–548, 555, 558–559, 567, 578–580）

```ts
547 ▶   isTrackedTypeCheckFile(filePath: AbsoluteFsPath): boolean {
548 ▶     return this.getFileAndShimRecordsForPath(filePath) !== null;
549 │   }
550 │ 
551 │   private getFileRecordForTcbLocation({
552 │     tcbPath,
553 │     isShimFile,
554 │   }: TcbLocation): FileTypeCheckingData | null {
555 ▶     if (!isShimFile) {
556 │       // The location is not within a shim file but corresponds with an inline TCB in an original
557 │       // source file; we can obtain the record directly by its path.
558 ▶       if (this.state.has(tcbPath)) {
559 ▶         return this.state.get(tcbPath)!;
560 │       } else {
561 │         return null;
562 │       }
563 │     }
564 │ 
565 │     // The location is within a type-checking shim file; find the type-checking data that owns this
566 │     // shim path.
567 ▶     const records = this.getFileAndShimRecordsForPath(tcbPath);
568 │     if (records !== null) {
569 │       return records.fileRecord;
570 │     } else {
571 │       return null;
572 │     }
573 │   }
574 │ 
575 │   private getFileAndShimRecordsForPath(
576 │     shimPath: AbsoluteFsPath,
577 │   ): {fileRecord: FileTypeCheckingData; shimRecord: ShimTypeCheckingData} | null {
578 ▶     for (const fileRecord of this.state.values()) {
579 ▶       if (fileRecord.shimData.has(shimPath)) {
580 ▶         return {fileRecord, shimRecord: fileRecord.shimData.get(shimPath)!};
581 │       }
582 │     }
583 │     return null;
584 │   }
```

逆向きの引き方もあります。547〜549 行目の `isTrackedTypeCheckFile` は、言語サービスが「このファイルは shim か」を知るためのものです。TcbLocation（TCB の中の位置）からファイルの記録を引く `getFileRecordForTcbLocation` は、inline の TCB なら 558 行目でそのまま `state` を引き、shim なら 567 行目から 575〜584 行目の `getFileAndShimRecordsForPath` で、すべてのファイルの記録を 578 行目から順に調べます。shim のパスから元のパスを計算せず、記録を総当たりで探す形です。

## 3. TCB をそろえる 3 つの入口と、3 つのホスト

TCB は、問い合わせが来たときに必要な分だけ作られます。入口は 3 つで、どれも「context（`TypeCheckContextImpl`）を 1 つ作り、ファイルを adapter に渡し、最後に `updateFromContext` で派生のプログラムを作り直す」という同じ形をしています。違いは、context に渡すホスト（`TypeCheckingHost`）が「どのクラスを今回やるか」をどう答えるかです。

📄 `angular/packages/compiler-cli/src/ngtsc/typecheck/src/checker.ts` L488–505 （▶ の行: 490, 497–499, 501–502）

```ts
488 │   private getLatestComponentState(
489 │     component: ts.ClassDeclaration,
490 ▶     optimizeFor: OptimizeFor = OptimizeFor.SingleFile,
491 │   ): {
492 │     data: TypeCheckData | null;
493 │     tcb: ts.Node | null;
494 │     tcbPath: AbsoluteFsPath;
495 │     tcbIsShim: boolean;
496 │   } {
497 ▶     switch (optimizeFor) {
498 ▶       case OptimizeFor.WholeProgram:
499 ▶         this.ensureAllShimsForAllFiles();
500 │         break;
501 ▶       case OptimizeFor.SingleFile:
502 ▶         this.ensureShimForComponent(component);
503 │         break;
504 │     }
505 │ 
```

コンポーネント 1 つについて尋ねる関数（getTemplate・getSymbolOfNode など）は、まず `getLatestComponentState` を通ります。490 行目の既定は `SingleFile` で、そのときは 502 行目の `ensureShimForComponent`、`WholeProgram` なら 499 行目の `ensureAllShimsForAllFiles`（[派生した ts.Program の章](../typecheck/04-typecheck-program-driver.md)の 6 節）です。

📄 `angular/packages/compiler-cli/src/ngtsc/typecheck/src/checker.ts` L1013–1034 （▶ の行: 1014, 1020, 1022, 1025, 1028, 1030, 1032）

```ts
1013 │   private ensureAllShimsForOneFile(sf: ts.SourceFile): void {
1014 ▶     this.maybeAdoptPriorResults();
1015 │ 
1016 │     this.perf.inPhase(PerfPhase.TcbGeneration, () => {
1017 │       const sfPath = absoluteFromSourceFile(sf);
1018 │ 
1019 │       const fileData = this.getFileData(sfPath);
1020 ▶       if (fileData.isComplete) {
1021 │         // All data for this file is present and accounted for already.
1022 ▶         return;
1023 │       }
1024 │ 
1025 ▶       const host = new SingleFileTypeCheckingHost(sfPath, fileData, this);
1026 │       const ctx = this.newContext(host);
1027 │ 
1028 ▶       this.typeCheckAdapter.typeCheck(sf, ctx);
1029 │ 
1030 ▶       fileData.isComplete = true;
1031 │ 
1032 ▶       this.updateFromContext(ctx);
1033 │     });
1034 │   }
```

📄 `angular/packages/compiler-cli/src/ngtsc/typecheck/src/checker.ts` L1036–1066 （▶ の行: 1037, 1041, 1044–1045, 1049, 1052–1053, 1063）

```ts
1036 │   private ensureShimForComponent(component: ts.ClassDeclaration): void {
1037 ▶     this.maybeAdoptPriorResults();
1038 │ 
1039 │     const sf = component.getSourceFile();
1040 │     const sfPath = absoluteFromSourceFile(sf);
1041 ▶     const shimPath = TypeCheckShimGenerator.shimFor(sfPath);
1042 │     const fileData = this.getFileData(sfPath);
1043 │ 
1044 ▶     if (fileData.shimData.has(shimPath)) {
1045 ▶       // All data for this component is available.
1046 │       return;
1047 │     }
1048 │ 
1049 ▶     const host = new SingleShimTypeCheckingHost(sfPath, fileData, this, shimPath);
1050 │     const ctx = this.newContext(host);
1051 │ 
1052 ▶     this.typeCheckAdapter.typeCheck(sf, ctx);
1053 ▶     this.updateFromContext(ctx);
1054 │   }
1055 │ 
1056 │   private newContext(host: TypeCheckingHost): TypeCheckContextImpl {
1057 │     return new TypeCheckContextImpl(
1058 │       this.config,
1059 │       this.compilerHost,
1060 │       this.refEmitter,
1061 │       this.reflector,
1062 │       host,
1063 ▶       this.programDriver.inliningMode,
1064 │       this.perf,
1065 │     );
1066 │   }
```

1. **1014・1037 行目：先に、前のビルドの結果を引き継ぐ**

   どの入口も最初に `maybeAdoptPriorResults` を呼びます（本体は[派生した ts.Program の章](../typecheck/04-typecheck-program-driver.md)の 7 節）。`priorResultsAdopted` が立っていれば 2 回目からは何もしません。2025-05 の c71adb1ad1b（#61487「Always retain prior results for all files」）からこの形で、それまでは 1 つのファイルの問い合わせのときに、ほかのファイルの前の結果を捨てていました。
2. **1020 行目と 1044 行目：もうあるなら何もしない**

   1 つのファイルの入口は `isComplete`、1 つのコンポーネントの入口は「shim の記録があるか」で判断します。後者は 1045 行目のコメントのとおり「そのコンポーネントの分がある」とみなしますが、実際に見ているのはファイルの shim の有無です。
3. **1025・1049 行目：ホストを選ぶ**

   1 つのファイルなら `SingleFileTypeCheckingHost`、1 つのコンポーネントなら `SingleShimTypeCheckingHost`（下の 1857 行目からのクラスを継いだもの）。どちらもファイル全体を adapter に渡す（1028・1052 行目）ので、同じファイルのほかのコンポーネントの TCB も一緒にできます。
4. **1030 行目：1 つのファイルの入口だけが「完了」を立てる**

   1 つのコンポーネントの入口（1052〜1053 行目）は `isComplete` を立てません。DEMO の最初の場面で、`getDiagnosticsForComponent(App)` のあとの app.ts は shim があるのに「完了：いいえ」のままです。
5. **1063 行目：inline ができるかは ProgramDriver が決める**

   context に渡す `inliningMode` は programDriver から読みます。ngc の `TsCreateProgramDriver` は inline ができ、言語サービスのドライバは条件によって shim に写す（`CopySourceToTcb`）など別の答えをします（[第 6 回](06-tcx-context.md)）。

📄 `angular/packages/compiler-cli/src/ngtsc/typecheck/src/checker.ts` L1826–1855 （▶ の行: 1829, 1836, 1841, 1844, 1846–1848, 1852–1853）

```ts
1826 │ /**
1827 │  * Drives a `TypeCheckContext` to generate type-checking code for every component in the program.
1828 │  */
1829 ▶ class WholeProgramTypeCheckingHost implements TypeCheckingHost {
1830 │   constructor(private impl: TemplateTypeCheckerImpl) {}
1831 │ 
1832 │   getSourceManager(sfPath: AbsoluteFsPath): DirectiveSourceManager {
1833 │     return this.impl.getFileData(sfPath).sourceManager;
1834 │   }
1835 │ 
1836 ▶   shouldCheckClass(node: ts.ClassDeclaration): boolean {
1837 │     const sfPath = absoluteFromSourceFile(node.getSourceFile());
1838 │     const shimPath = TypeCheckShimGenerator.shimFor(sfPath);
1839 │     const fileData = this.impl.getFileData(sfPath);
1840 │     // The component needs to be checked unless the shim which would contain it already exists.
1841 ▶     return !fileData.shimData.has(shimPath);
1842 │   }
1843 │ 
1844 ▶   recordShimData(sfPath: AbsoluteFsPath, data: ShimTypeCheckingData): void {
1845 │     const fileData = this.impl.getFileData(sfPath);
1846 ▶     fileData.shimData.set(data.path, data);
1847 ▶     if (data.hasInlines) {
1848 ▶       fileData.hasInlines = true;
1849 │     }
1850 │   }
1851 │ 
1852 ▶   recordComplete(sfPath: AbsoluteFsPath): void {
1853 ▶     this.impl.getFileData(sfPath).isComplete = true;
1854 │   }
1855 │ }
```

📄 `angular/packages/compiler-cli/src/ngtsc/typecheck/src/checker.ts` L1857–1888 （▶ の行: 1861, 1869–1871, 1880–1882, 1887）

```ts
1857 │ /**
1858 │  * Drives a `TypeCheckContext` to generate type-checking code efficiently for a single input file.
1859 │  */
1860 │ class SingleFileTypeCheckingHost implements TypeCheckingHost {
1861 ▶   private seenInlines = false;
1862 │ 
1863 │   constructor(
1864 │     protected sfPath: AbsoluteFsPath,
1865 │     protected fileData: FileTypeCheckingData,
1866 │     protected impl: TemplateTypeCheckerImpl,
1867 │   ) {}
1868 │ 
1869 ▶   private assertPath(sfPath: AbsoluteFsPath): void {
1870 ▶     if (this.sfPath !== sfPath) {
1871 ▶       throw new Error(`AssertionError: querying TypeCheckingHost outside of assigned file`);
1872 │     }
1873 │   }
1874 │ 
1875 │   getSourceManager(sfPath: AbsoluteFsPath): DirectiveSourceManager {
1876 │     this.assertPath(sfPath);
1877 │     return this.fileData.sourceManager;
1878 │   }
1879 │ 
1880 ▶   shouldCheckClass(node: ts.ClassDeclaration): boolean {
1881 ▶     if (this.sfPath !== absoluteFromSourceFile(node.getSourceFile())) {
1882 ▶       return false;
1883 │     }
1884 │     const shimPath = TypeCheckShimGenerator.shimFor(this.sfPath);
1885 │ 
1886 │     // Only need to generate a TCB for the class if no shim exists for it currently.
1887 ▶     return !this.fileData.shimData.has(shimPath);
1888 │   }
```

全体の入口のホストは、1841 行目のとおり「shim がまだ無いクラスだけ」をやります。1 つのファイルのホストは、1881〜1883 行目で別のファイルのクラスを断り、1869〜1873 行目で別のファイルの記録に触ると例外にします。1 つのコンポーネントのホスト `SingleShimTypeCheckingHost` は、[派生した ts.Program の章](../typecheck/04-typecheck-program-driver.md)の「テストと直し方」で引用して読んだとおり、上書きしたつもりの `shouldCheckNode` がインタフェースの名前（`shouldCheckClass`）と違うため呼ばれず、実際にはこの 1880 行目が使われます。

- 👤 `checker.getSymbolOfNode(node, App)` — 言語サービスのホバーなど
  - `getOrCreateSymbolBuilder` → `getLatestComponentState(App)` — checker.ts:1138 → 488
    - `ensureShimForComponent(App)` — checker.ts:1036 — *shim の記録があれば 1044 行目で帰る*
      - `maybeAdoptPriorResults()` — checker.ts:950 — *前のビルドの記録を state に入れる（1 回だけ）*
      - `new SingleShimTypeCheckingHost` → `newContext(host)` — checker.ts:1049・1056
      - `typeCheckAdapter.typeCheck(sf, ctx)` — TraitCompiler — *クラスごとに host.shouldCheckClass を尋ねて TCB を登録*
      - `updateFromContext(ctx)` — checker.ts:1092 — *recordShimData で state に記録 → updateFiles で派生のプログラム*

## 4. inline を使った記録をまとめて捨てる

📄 `angular/packages/compiler-cli/src/ngtsc/typecheck/src/checker.ts` L1889–1915 （▶ の行: 1893, 1898–1902, 1905–1907）

```ts
1889 │ 
1890 │   recordShimData(sfPath: AbsoluteFsPath, data: ShimTypeCheckingData): void {
1891 │     this.assertPath(sfPath);
1892 │ 
1893 ▶     // Previous type-checking state may have required the use of inlines (assuming they were
1894 │     // supported). If the current operation also requires inlines, this presents a problem:
1895 │     // generating new inlines may invalidate any old inlines that old state depends on.
1896 │     //
1897 │     // Rather than resolve this issue by tracking specific dependencies on inlines, if the new state
1898 ▶     // relies on inlines, any old state that relied on them is simply cleared. This happens when the
1899 ▶     // first new state that uses inlines is encountered.
1900 ▶     if (data.hasInlines && !this.seenInlines) {
1901 ▶       this.impl.clearAllShimDataUsingInlines();
1902 ▶       this.seenInlines = true;
1903 │     }
1904 │ 
1905 ▶     this.fileData.shimData.set(data.path, data);
1906 ▶     if (data.hasInlines) {
1907 ▶       this.fileData.hasInlines = true;
1908 │     }
1909 │   }
1910 │ 
1911 │   recordComplete(sfPath: AbsoluteFsPath): void {
1912 │     this.assertPath(sfPath);
1913 │     this.fileData.isComplete = true;
1914 │   }
1915 │ }
```

📄 `angular/packages/compiler-cli/src/ngtsc/typecheck/src/checker.ts` L1068–1090 （▶ の行: 1075–1076, 1080–1082, 1086–1088）

```ts
1068 │   /**
1069 │    * Remove any shim data that depends on inline operations applied to the type-checking program.
1070 │    *
1071 │    * This can be useful if new inlines need to be applied, and it's not possible to guarantee that
1072 │    * they won't overwrite or corrupt existing inlines that are used by such shims.
1073 │    */
1074 │   clearAllShimDataUsingInlines(): void {
1075 ▶     for (const fileData of this.state.values()) {
1076 ▶       if (!fileData.hasInlines) {
1077 │         continue;
1078 │       }
1079 │ 
1080 ▶       for (const [shimFile, shimData] of fileData.shimData.entries()) {
1081 ▶         if (shimData.hasInlines) {
1082 ▶           fileData.shimData.delete(shimFile);
1083 │         }
1084 │       }
1085 │ 
1086 ▶       fileData.hasInlines = false;
1087 ▶       fileData.isComplete = false;
1088 ▶       this.isComplete = false;
1089 │     }
1090 │   }
```

inline の TCB は、元のファイル（たとえば app.ts）そのものに関数を書き足すので、新しく別の inline を足すと、前に差し込んだものの位置が変わるおそれがあります。1893〜1899 行目のコメントは、その依存を細かく追う代わりに「新しい記録が inline を使うなら、inline に頼っていた古い記録を全部消す」と決めた理由です。1900〜1903 行目で、このホストが最初に inline 付きの記録を受け取ったときに 1 回だけ `clearAllShimDataUsingInlines` を呼びます。1075〜1089 行目、`hasInlines` のファイルについて、inline を使った shim の記録だけを 1082 行目で消し、そのファイルと checker 全体を未完了に戻します（1086〜1088 行目）。全体の入口のホスト（1844〜1850 行目）はこれを呼びません。全部を 1 回で作るので、古い inline と新しい inline が混ざらないからです。この動きは type\_checker\_spec.ts の it `should clear old inlines when necessary`（87 行目）が固めています。

## 5. invalidateClass：消すものと、消さないもの

📄 `angular/packages/compiler-cli/src/ngtsc/typecheck/src/checker.ts` L875–891 （▶ の行: 876–879, 883, 885, 887–888, 890）

```ts
875 │   invalidateClass(clazz: ts.ClassDeclaration): void {
876 ▶     this.completionCache.delete(clazz);
877 ▶     this.symbolBuilderCache.delete(clazz);
878 ▶     this.scopeCache.delete(clazz);
879 ▶     this.elementTagCache.delete(clazz);
880 │ 
881 │     const sf = clazz.getSourceFile();
882 │     const sfPath = absoluteFromSourceFile(sf);
883 ▶     const shimPath = TypeCheckShimGenerator.shimFor(sfPath);
884 │     const fileData = this.getFileData(sfPath);
885 ▶     const id = fileData.sourceManager.getTypeCheckId(clazz);
886 │ 
887 ▶     fileData.shimData.delete(shimPath);
888 ▶     fileData.isComplete = false;
889 │ 
890 ▶     this.isComplete = false;
891 │   }
```

`invalidateClass` は、外部のテンプレートやスタイルだけが変わったときに `NgCompiler.updateWithChangedResources`（core/src/compiler.ts:541〜577）から呼ばれます。`ts.Program` は同じまま、そのクラスの TCB だけを古いとみなす「速い道」で、2021-01 の be979c907bf（#40561「introduce fast path for resource-only updates」）で入りました。

- **876〜879 行目**：そのクラスの 4 つのキャッシュを消します。
- **887 行目**：そのクラスのファイルの shim の記録を、まるごと消します。shim はファイルに 1 つなので、同じファイルのほかのクラスの TCB の記録も一緒に消えます。
- **888・890 行目**：ファイルと checker を未完了に戻します。
- **885 行目**：`id` を計算していますが使っていません。git をたどると、2021-01 の a3b08644280（#40585「remove the overrideComponentTemplate API」）で、この id を使っていた `templateOverrides?.delete(templateId)` の行が消え、計算だけが残りました。

ここで食い違いが 1 つあります。887 行目で同じファイルのほかのクラスの TCB も作り直しになるのに、876〜879 行目で消すのはそのクラスのキャッシュだけです。ほかのクラスの `SymbolBuilder` と `CompletionEngine` は、作り直す前の TCB の `ts.Node` と、そこでの文字の位置を持ったまま残ります。shim が作り直されたあと、その古い位置で `getTypeOfSymbol` を呼ぶと、新しい shim の同じ文字の位置（別のクラスの TCB の中かもしれない）を読みます。DEMO の 2 つ目の場面がその記録です。

## 6. DEMO：操作のたびに state を写す

> **🧪 DEMO — TemplateTypeCheckerImpl の状態を、操作の 1 つずつのあとに見る（記録）**
>
> これは記録です。npm の `@angular/compiler-cli` 22.2.7 の `NgtscProgram` を作り、言語サービスと同じく `enableTemplateTypeChecker` を真にした `NgCompiler`（`freshCompilationTicket` の 6 つ目の引数）に差し替えて、`compiler.getTemplateTypeChecker()` を呼びました。表は、学習のために private な `state` を覗いたものです。数え（GenerateTcb など）は NgCompiler の性能の記録 `PerfRecorder` の値で、2 回目のビルドでは 0 から数え直しています。
>
> ▶ [このデモはサイトで動かせます](https://angular-deep-dive-cyan.vercel.app/chapter/tcx-checker-state)

記録から分かることです。

- 最初の場面の 2 番目：`getDiagnosticsForComponent(App)` は app.ts の shim だけを作り、app.ts は「完了：いいえ」です（3 節の 1052〜1053 行目）。3 番目の SingleFile で child.ts が「完了：はい」になり、4 番目の WholeProgram で全部そろって checker の isComplete が立ちます。4 番目の GenerateTcb は 3 で、増えたのは other.ts の 1 つだけです。app.ts は 1841 行目で「shim があるので飛ばす」と答えたからです。
- 最初の場面の 6 番目（2 回目のビルド、child.ts のテンプレートだけを変えた）：ReuseTypeCheckFile が 1 で、引き継いだのは other.ts だけです。other.ngtypecheck.ts は「前のビルドと同じ ts.SourceFile：はい」で、TCB を作り直していません（GenerateTcb は 2）。app.ts は変えていないのに引き継がれないのは、App が Child のメタデータを読んでいるので、依存グラフの上で「論理的に変わった」ファイルになるからです（[差分ビルドの章](../ngtsc/14-ngtsc-incremental.md)の 5 節）。
- 2 つ目の場面の 2 番目：外部テンプレートを変えた resource の道は、NgCompiler も TemplateTypeChecker も同じ物のまま（はい・はい）で、two.ts の shim の記録だけが消えています（5 節の 887 行目）。
- 2 つ目の場面の 3 番目：B のテンプレートの `b` の記号は、最初と同じ 545 文字目を指したまま、作り直された shim の中では A の TCB の `(this).a` のあたりを読み、型は `number` ではなく `any` になりました。shim は 648 文字から 1043 文字に伸び、B の TCB は後ろへずれています。4 番目で `invalidateClass(B)` を呼んでから尋ね直すと、940 文字目の `b` を指し、`number` に戻りました。

同じ手順を、npm の `@angular/language-service` 22.2.7 を tsserver の `ProjectService` に載せて試すと、外部テンプレートを書き換えた時点で言語サービスの `ts.Program` が新しくなり、`NgCompiler` ごと作り直されたので、ホバーは正しく `number` でした。つまり、古い位置を読むのは「`ts.Program` が同じまま `resourceChangeTicket` で同じ checker を使い続けた」ときです。言語サービスの `CompilerFactory.getOrCreate`（language-service/src/compiler\_factory.ts:50〜55）はこの道を持っていますが、手元の手順ではそこを通りませんでした。

📄 `記録のスクリプト（rec-lib.mjs と rec-ch1.mjs。手元の作業フォルダで node rec-ch1.mjs <出力>）`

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

// ===== rec-ch1.mjs =====
// 第 1 回（tcx-checker-state）の記録。`node rec-ch1.mjs <出力の .data.ts>`
// TemplateTypeCheckerImpl の private な state（ファイルごとの FileTypeCheckingData）と、
// perf の数え（GenerateTcb・ReuseTypeCheckFile・UpdateTypeCheckProgram）を、操作の 1 つずつのあとに写す。
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import {
  makeDir, writeFiles, tsOptions, makeProgram, removeDir, scrub, toDiag, showLoc,
  cli, ts, OptimizeFor, VERSION, writeDataTs,
} from './rec-lib.mjs';

// PerfEvent の番号と名前（バンドルの enum の定義から読む）
const req = createRequire(path.resolve('../_pkg/package.json'));
const bundleDir = path.dirname(req.resolve('@angular/compiler-cli'));
const EVENT = {};
for (const f of fs.readdirSync(path.join(bundleDir))) {
  if (!f.endsWith('.js')) continue;
  for (const m of fs.readFileSync(path.join(bundleDir, f), 'utf8').matchAll(/PerfEvent\d*\[PerfEvent\d*\["(\w+)"\] = (\d+)\]/g)) EVENT[m[1]] = +m[2];
}
const WATCH = ['GenerateTcb', 'ReuseTypeCheckFile', 'UpdateTypeCheckProgram'];

const CHILD = (text) => `import {Component, input} from '@angular/core';

@Component({selector: 'app-child', template: '${text}'})
export class Child {
  name = input('');
}
`;
const APP = `import {Component} from '@angular/core';
import {Child} from './child';

@Component({
  selector: 'app-root',
  imports: [Child],
  template: '<app-child [name]="title" />',
})
export class App {
  title = 'hello';
}
`;
const OTHER = `import {Component} from '@angular/core';

@Component({selector: 'app-other', template: '{{ 1 + 1 }}'})
export class Other {}
`;

/** checker の状態を写す */
function snap(compiler, prevShims) {
  const ttc = compiler.getTemplateTypeChecker();
  const files = [];
  for (const [p, rec] of ttc['state']) {
    const name = path.basename(p);
    const shims = [...rec.shimData.entries()].map(([sp, d]) => {
      const sf = compiler.getCurrentProgram().getSourceFile(sp);
      return {
        shim: path.basename(sp),
        tcbs: [...d.data.keys()].join(','),
        hasInlines: d.hasInlines,
        bytes: sf ? sf.text.length : null,
        sameSfAsBefore: prevShims ? (prevShims.get(sp) !== undefined && prevShims.get(sp) === sf) : null,
      };
    });
    files.push({ file: name, isComplete: rec.isComplete, hasInlines: rec.hasInlines, shims });
  }
  files.sort((a, b) => a.file.localeCompare(b.file));
  const counters = compiler['livePerfRecorder']['counters'];
  const events = Object.fromEntries(WATCH.map((k) => [k, counters[EVENT[k]] ?? 0]));
  return { files, isComplete: ttc['isComplete'], priorResultsAdopted: ttc['priorResultsAdopted'], events };
}
function shimMap(compiler) {
  const m = new Map();
  for (const sf of compiler.getCurrentProgram().getSourceFiles()) if (sf.fileName.endsWith('.ngtypecheck.ts')) m.set(sf.fileName, sf);
  return m;
}
const clsOf = (ngp, dir, file, name) =>
  ngp.getTsProgram().getSourceFile(path.join(dir, file)).statements.find((s) => ts.isClassDeclaration(s) && s.name?.text === name);

// 場面 1: SingleFile と WholeProgram と、2 回目のプログラムでの引き継ぎ
function sceneIncremental() {
  const dir = makeDir();
  const steps = [];
  try {
    writeFiles(dir, { 'app.ts': APP, 'child.ts': CHILD('<b>{{ name() }}</b>'), 'other.ts': OTHER });
    const options = tsOptions(dir);
    const cache = new Map();
    const roots = ['app.ts', 'child.ts', 'other.ts'];
    const ngp1 = makeProgram(dir, roots, options, cache);
    const c1 = ngp1.compiler;
    const ttc1 = c1.getTemplateTypeChecker();
    steps.push({ op: '1 回目：compiler.getTemplateTypeChecker()（解析まで。TCB はまだ無い）', ...snap(c1) });
    const d1 = ttc1.getDiagnosticsForComponent(clsOf(ngp1, dir, 'app.ts', 'App')).map(toDiag);
    steps.push({ op: '1 回目：getDiagnosticsForComponent(App)', diags: d1, ...snap(c1) });
    const d2 = ttc1.getDiagnosticsForFile(ngp1.getTsProgram().getSourceFile(path.join(dir, 'child.ts')), OptimizeFor.SingleFile).map(toDiag);
    steps.push({ op: '1 回目：getDiagnosticsForFile(child.ts, SingleFile)', diags: d2, ...snap(c1) });
    const d3 = ttc1.getDiagnosticsForFile(ngp1.getTsProgram().getSourceFile(path.join(dir, 'other.ts')), OptimizeFor.WholeProgram).map(toDiag);
    steps.push({ op: '1 回目：getDiagnosticsForFile(other.ts, WholeProgram)', diags: d3, ...snap(c1) });
    const before = shimMap(c1);

    // child.ts のテンプレートを 1 か所変えて、2 回目のプログラムを作る
    writeFiles(dir, { 'child.ts': CHILD('<b>{{ name().toFixed() }}</b>') });
    const ngp2 = makeProgram(dir, roots, options, cache, ngp1);
    const c2 = ngp2.compiler;
    const ttc2 = c2.getTemplateTypeChecker();
    steps.push({ op: '2 回目（child.ts だけ変えた）：getTemplateTypeChecker() の直後', ...snap(c2, before) });
    const d4 = ttc2.getDiagnosticsForFile(ngp2.getTsProgram().getSourceFile(path.join(dir, 'app.ts')), OptimizeFor.WholeProgram).map(toDiag);
    const d5 = ttc2.getDiagnosticsForFile(ngp2.getTsProgram().getSourceFile(path.join(dir, 'child.ts')), OptimizeFor.WholeProgram).map(toDiag);
    steps.push({ op: '2 回目：getDiagnosticsForFile(app.ts と child.ts, WholeProgram)', diags: [...d4, ...d5], ...snap(c2, before) });
    return scrub({ files: { 'app.ts': APP, 'child.ts（1 回目）': CHILD('<b>{{ name() }}</b>'), 'child.ts（2 回目）': CHILD('<b>{{ name().toFixed() }}</b>'), 'other.ts': OTHER }, steps }, dir);
  } finally {
    removeDir(dir);
  }
}

// 場面 2: 外部テンプレートだけを変えたとき（resourceChangeTicket → invalidateClass）
const TWO = `import {Component} from '@angular/core';

@Component({selector: 'a-cmp', templateUrl: './a.html'})
export class A {
  a = 1;
}

@Component({selector: 'b-cmp', template: '<p>{{ b.toFixed() }}</p>'})
export class B {
  b = 2;
}
`;
function sceneInvalidate() {
  const dir = makeDir();
  const steps = [];
  try {
    const A1 = '<p>{{ a }}</p>';
    const A2 = '<p>{{ a }}</p><div>{{ a + a + a + a }}</div><span [title]="a + \'longer text\'"></span>';
    writeFiles(dir, { 'two.ts': TWO, 'a.html': A1 });
    const options = tsOptions(dir);
    const ngp = makeProgram(dir, ['two.ts'], options, new Map());
    let compiler = ngp.compiler;
    const ttc = compiler.getTemplateTypeChecker();
    const A = clsOf(ngp, dir, 'two.ts', 'A');
    const B = clsOf(ngp, dir, 'two.ts', 'B');
    const look = () => {
      const tpl = ttc.getTemplate(B);
      const read = tpl[0].children[0].value.ast.expressions[0].receiver.receiver; // b
      const sym = ttc.getSymbolOfNode(read, B);
      const type = ttc.getTypeOfSymbol(sym);
      return {
        symbolOf: 'B のテンプレートの b',
        at: showLoc(compiler, sym.tcbLocation),
        type: type ? compiler.getCurrentProgram().getTypeChecker().typeToString(type) : null,
        builderCached: ttc['symbolBuilderCache'].has(B),
      };
    };
    steps.push({ op: '最初：getSymbolOfNode(b, B) → getTypeOfSymbol', look: look(), ...snap(compiler) });
    fs.writeFileSync(path.join(dir, 'a.html'), A2);
    const ticket = cli.resourceChangeTicket(compiler, new Set([path.join(dir, 'a.html')]));
    compiler = cli.NgCompiler.fromTicket(ticket, ngp.host);
    steps.push({
      op: 'a.html を書き換え、resourceChangeTicket → NgCompiler.fromTicket（中で invalidateClass(A)）',
      sameCompiler: compiler === ngp.compiler,
      sameChecker: compiler.getTemplateTypeChecker() === ttc,
      ...snap(compiler),
    });
    steps.push({ op: 'もう一度 getSymbolOfNode(b, B) → getTypeOfSymbol', look: look(), ...snap(compiler) });
    ttc.invalidateClass(B);
    steps.push({ op: '比べるため invalidateClass(B) を呼んでから、もう一度', look: look(), ...snap(compiler) });
    return scrub({ files: { 'two.ts': TWO, 'a.html（最初）': A1, 'a.html（書き換え後）': A2 }, steps }, dir);
  } finally {
    removeDir(dir);
  }
}

const out = process.argv[2];
writeDataTs(out, `@angular/compiler-cli ${VERSION.full} の TemplateTypeCheckerImpl を Node で動かした記録（rec-ch1.mjs）`, {
  RECORDED: { version: VERSION.full, scenes: { incremental: sceneIncremental(), invalidate: sceneInvalidate() } },
});
console.log('wrote', out);

```

「バンドルと同じ中身」の確かめ方：checker.ts を `ts.transpileModule` で JavaScript に直し、関数とメソッドの本体を、空白・コメント・識別子の末尾の数字（esbuild が付ける `ts25` など）・引用符の種類をそろえてから、バンドルの文字列の中に探しました。

## テストと直し方

| spec | describe / it | bazel のターゲット |
| --- | --- | --- |
| typecheck/test/type\_checker\_spec.ts | describe `TemplateTypeChecker`（18 行目）。it `should batch diagnostic operations when requested in WholeProgram mode`（19）、`should not batch diagnostic operations when requested in SingleFile mode`（41）、`should clear old inlines when necessary`（87）、describe `when inlining is unsupported`（137） | `//packages/compiler-cli/src/ngtsc/typecheck/test:test` |
| core/test/compiler\_spec.ts | describe `resource-only changes`（376）の it `should reuse the full compilation state for a resource-only change`（377）。`enableTemplateTypeChecker` は偽で、診断の数だけを見ます | `//packages/compiler-cli/src/ngtsc/core/test:test` |
| test/ngtsc/incremental\_typecheck\_spec.ts | describe `ngtsc incremental compilation (template typecheck)`（20）。2 回ビルドして、使う側の TCB が作り直されるか・プログラムを再利用するか | `//packages/compiler-cli/test/ngtsc:ngtsc` |

### 手元で走らせた結果

📄 `ターミナル（../angular で）`

```
cd ../angular
pnpm bazel test //packages/compiler-cli/src/ngtsc/core/test:test --nocache_test_results --test_output=all
pnpm bazel test //packages/compiler-cli/src/ngtsc/typecheck/test:test --nocache_test_results --test_output=all \
  '--test_arg=--filter=TemplateTypeChecker'
pnpm bazel test //packages/compiler-cli/test/ngtsc:ngtsc --nocache_test_results --test_output=all \
  '--test_arg=--filter=ngtsc incremental compilation \(template typecheck\)'
```

📄 `出力（2026-12-03 に実行。抜粋）`

```
//packages/compiler-cli/src/ngtsc/core/test:test
28 specs, 0 failures
//packages/compiler-cli/src/ngtsc/core/test:test                         PASSED in 0.7s

//packages/compiler-cli/src/ngtsc/typecheck/test:test（--filter=TemplateTypeChecker）
408 specs, 0 failures
//packages/compiler-cli/src/ngtsc/typecheck/test:test                    PASSED in 2.8s

//packages/compiler-cli/test/ngtsc:ngtsc（4 つの shard）
25 specs, 0 failures（4 つの shard のそれぞれ）
//packages/compiler-cli/test/ngtsc:ngtsc                                 PASSED in 5.6s
```

typecheck/test の `--filter=TemplateTypeChecker` は、describe の名前に TemplateTypeChecker を含む type\_checker\_spec.ts・getSymbolOfNode・getGlobalCompletions の spec をまとめて選び、408 件でした（フィルタなしでは 1747 件）。結合テストは 4 つの shard に 25 件ずつ、合計 100 件で、25 の it が仮のファイルシステム 4 種類（`runInEachFileSystem`）で走った数です。

### 直すとしたら

- 5 節の食い違いは checker.ts の `invalidateClass` です。887 行目で消す shim に入っていたクラス（同じファイルのクラス）の `completionCache` と `symbolBuilderCache` も消すことになります。固める spec は core/test/compiler\_spec.ts の describe `resource-only changes` に、`enableTemplateTypeChecker` を真にして 1 つのファイルに 2 つのコンポーネントを置き、片方の外部テンプレートを変えたあとにもう片方の `getSymbolOfNode` → `getTypeOfSymbol` を見る it を足す形です（DEMO の 2 つ目の場面と同じ手順）。
- 885 行目の使われない `id` は、消しても動きは変わりません。

## 聞かれそうな質問

**Q. TemplateTypeChecker は、TCB をいつ作るのですか？**

問い合わせが来たときです。getSymbolOfNode などは `getLatestComponentState`（488〜505 行目）で `ensureShimForComponent` を、診断の関数は `ensureAllShimsForOneFile` か `ensureAllShimsForAllFiles` を先に呼びます。どれも、もうあれば何もしません（1020・1044 行目、983 行目）。

**Q. 1 つのコンポーネントを尋ねると、同じファイルのほかのコンポーネントの TCB もできますか？**

できます。ホストはファイル全体を adapter に渡し（1052 行目）、shim はファイルに 1 つだからです。ただしファイルの `isComplete` は立てません（1030 行目との違い）。

**Q. 前のビルドの結果は、どのファイルなら引き継がれますか？**

`maybeAdoptPriorResults`（950〜980 行目）が `priorTypeCheckingResultsFor` に尋ね、論理的に変わっていない・TCB の作り直しが要らない・inline を使っていないファイルだけです。DEMO では、変えた child.ts と、Child を使う app.ts は作り直し、other.ts だけが同じ shim の `ts.SourceFile` のまま引き継がれました。

**Q. invalidateClass を呼ぶと、そのクラスの TCB だけが作り直されるのですか？**

いいえ。887 行目でファイルの shim の記録ごと消すので、同じファイルのクラス全部の TCB が作り直されます。一方で 876〜879 行目のキャッシュはそのクラスの分だけしか消えないので、ほかのクラスの SymbolBuilder は古い位置を持ったまま残ります（DEMO の 2 つ目の場面）。

**Q. inline の TCB を使った記録が消されるのはいつですか？**

1 つのファイル・1 つのコンポーネントの入口で、新しく inline を使う記録を受け取ったときです（1900〜1903 行目 → 1074〜1090 行目）。古い inline に頼っていた shim の記録だけが消え、次の問い合わせで作り直されます。

## 読み終えて

- TemplateTypeCheckerImpl の中心は、元のファイルごとの `FileTypeCheckingData`（shim の記録・位置の表・inline の有無・完了の印）を持つ `state` の Map と、クラスごとの 4 つのキャッシュ
- TCB は問い合わせのときに作られ、入口は全体・1 ファイル・1 コンポーネントの 3 つ。違いは context に渡すホストの `shouldCheckClass` の答えと、完了の印を立てるかどうか
- 新しい inline は古い inline の記録をまとめて捨てさせ、全体の入口は 1 回で作るのでそれをしない
- `invalidateClass` はファイルの shim ごと消すのに、キャッシュはそのクラスの分しか消さない。`resourceChangeTicket` で同じ checker を使い続けると、同じファイルのほかのクラスの記号が古い位置を読む

---

← 前: [spec と issue を読む：handler を固めているもの](../anx/12-anx-tests-issues.md)  
次: [診断を集めて返す：getDiagnosticsForFile・ForComponent と非推奨の提案](02-tcx-checker-diagnostics.md) →
