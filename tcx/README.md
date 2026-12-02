[目次](../README.md)

# テンプレート型チェックの読み残し：TemplateTypeChecker・記号・帯域外の診断・拡張診断を行で埋める

> TemplateTypeCheckerImpl の状態と shim・診断の集め方と非推奨の提案・スコープと import の候補・テンプレートの記号・帯域外（OOB）の診断・TypeCheckContext と TCB の書き出し先・補完・TCB の小道具・設定の API・拡張診断（2 章）・spec と issue

テンプレート型チェックのシリーズ（typecheck）は、テンプレートを TypeScript の型チェックブロック（TCB）に書き直す筋を読みました。けれども ngtsc/typecheck の下には、まだ約 8200 行の引かれていない行があります。いちばん大きいのは、言語サービスと ngc の両方から呼ばれる TemplateTypeCheckerImpl（checker.ts、約 2200 行）です。ほかに、テンプレートの中のものを記号に直す template\_symbol\_builder.ts、TCB では言えない誤りを報告する oob.ts、TCB をどのファイルに書くかを決める context.ts、補完の completion.ts、拡張診断（extended）の 20 近いチェックがあります。このシリーズでは、それらを本物の @angular/compiler-cli 22.2.7 を Node で動かした記録（テンプレートと、出た診断・記号・補完の候補）と並べて読みます。最後に spec と issue を読みます。

全 12 章 · [サイトで読む](https://angular-deep-dive-cyan.vercel.app/series/tcx)

1. [TemplateTypeCheckerImpl の状態：shim・ファイルの記録・前の結果の引き継ぎ](01-tcx-checker-state.md)  
   typecheck/src/checker.ts の TemplateTypeCheckerImpl の骨組み：state（FileTypeCheckingData と shim の記録）とクラスごとの 4 つのキャッシュ、getLatestComponentState、TCB をそろえる 3 つの入口（ensureAllShimsForAllFiles・ensureAllShimsForOneFile・ensureShimForComponent）と 3 つのホスト、maybeAdoptPriorResults による前のビルドの引き継ぎ、inline を使った記録の破棄（clearAllShimDataUsingInlines）、invalidateClass が消すものと消さないもの。
2. [診断を集めて返す：getDiagnosticsForFile・ForComponent と非推奨の提案](02-tcx-checker-diagnostics.md)  
   checker.ts の getDiagnosticsForComponent・getSuggestionDiagnosticsForFile / ForComponent、CopySourceToTcb の shim の診断を絞る getGeneratedCodeRanges、非推奨の要素・入力・関数を提案として返す getDeprecatedSuggestionDiagnostics、typecheck/diagnostics の makeTemplateDiagnostic（direct・indirect・external と関連情報）と、改名前の欄を見たままの isTemplateDiagnostic。
3. [スコープと import の候補：getPotentialTemplateDirectives から getPotentialImportsFor まで](03-tcx-checker-scope.md)  
   checker.ts の後半と api/scope.ts：テンプレートで使えるディレクティブとパイプの一覧、要素のタグと DOM のバインディングの候補、getOwningNgModule、getPotentialImportsFor（足すべき import の候補の作り方）、スコープのデータの組み立て。
4. [テンプレートの中を記号に直す：SymbolBuilder と api/symbols.ts](04-tcx-symbols.md)  
   template\_symbol\_builder.ts・api/symbols.ts・symbol\_util.ts と checker.ts の getTsSymbolOfSymbol：要素・ディレクティブ・入力・出力・参照・変数・@let・式・pipe の記号の種類と TCB の位置の持ち方、SymbolBuilder が TCB のコメントで節点を探す方法、位置から TypeScript の記号を引く方法、signal の判定（isSignalReference）。
5. [帯域外（OOB）の診断：TCB では言えない誤りを報告する](05-tcx-oob.md)  
   typecheck/src/oob.ts：exportAs の無い参照、見つからない pipe、deferredImports の誤った使い方、変数の重複、@for の track の誤り、@defer の trigger の誤り、双方向バインディングの不一致、required の入力など、TCB の型では捕まえられない誤りの文の組み立てと下線の位置の決め方、関連情報の付け方（知らない要素は dom.ts の DomSchemaChecker の担当）。
6. [TCB をどこに書くか：TypeCheckContext・shim・Environment](06-tcx-context.md)  
   typecheck/src/context.ts・api/context.ts・tcb\_adapter.ts・type\_check\_file.ts・tcb\_util.ts（一部）・source.ts・line\_mappings.ts・tcb\_print.ts：inline の要否の 3 段と InliningMode の 3 つ（ng build・言語サービスの CopySourceToTcb・Error）の掛け合わせ、ファイルごと・shim ごとの記録、元のファイルへの差し込みと import の足し方、TCB に渡すメタデータ、テンプレートの位置の対応表。
7. [補完の候補を出す：CompletionEngine と TCB のコメント](07-tcx-completion.md)  
   typecheck/src/completion.ts・api/completion.ts・comments.ts と checker.ts の補完の入口：getGlobalCompletions の 3 つの位置とテンプレートの名前の表（@for・@if のブロックの名前が入らない理由）、getExpressionCompletionLocation・getLiteralCompletionLocation の TCB の位置、TCB のコメント（範囲・式の印・ディレクティブの番号）を読む findFirstMatchingNode・findAllMatchingNodes。
8. [TCB の小道具：型コンストラクタ・型引数の書き出し・DOM スキーマ](08-tcx-tcb-utils.md)  
   typecheck/src/ts\_util.ts・type\_constructor.ts・type\_parameter\_emitter.ts・tcb\_util.ts（後半）・dom.ts：TCB の中のディレクティブの変数の見分け方、ジェネリックなディレクティブの型コンストラクタ（宣言・inline・any）、型引数の制約を書き出せるかの判定と typeof の見逃し、型引数の文字列化、DOM スキーマの記録係。
9. [型チェックの設定と API：TypeCheckingConfig と TemplateTypeChecker の約束](09-tcx-api.md)  
   compiler/src/typecheck/api.ts の TypeCheckingConfig（strictTemplates と個別の strict のオプションが展開される 26 の項目）、typecheck/api の api.ts（TypeCheckableDirectiveMeta・TypeCheckBlockMetadata・FullSourceMapping）・checker.ts（TemplateTypeChecker の各メソッドの約束と、実装とずれたコメント）・index.ts、OptimizeFor。
10. [拡張診断（1）：仕組みと、signal・関数の呼び忘れ・@defer の trigger](10-tcx-extended-signal-defer.md)  
   typecheck/extended の api・src・index.ts と、interpolated\_signal\_not\_invoked・uninvoked\_function\_in\_event\_binding・uninvoked\_function\_in\_text\_interpolation・uninvoked\_track\_function・defer\_trigger\_misconfiguration：TemplateCheckWithVisitor の仕組み、診断の名前と重さの設定、それぞれのチェックが何を見て何を言うか。
11. [拡張診断（2）：null の扱い・構造ディレクティブ・属性・@let とテンプレートの意味の検査](11-tcx-extended-rest.md)  
   optional\_chain\_not\_nullable・nullish\_coalescing\_not\_nullable・unparenthesized\_nullish\_coalescing・missing\_control\_flow\_directive・missing\_structural\_directive・missing\_ngforof\_let・text\_attribute\_not\_binding・skip\_hydration\_not\_static・suffix\_not\_supported・invalid\_banana\_in\_box・unused\_let\_declaration と template\_semantics：それぞれの検出の条件と、誤検出を避ける工夫。
12. [spec と issue を読む：TemplateTypeChecker と拡張診断を固めているもの](12-tcx-tests-issues.md)  
   typecheck の spec（test フォルダー・extended のテスト）と packages/compiler-cli/test/ngtsc の関係するテストが、このシリーズで読んだ約束をどこで固めているか、手元での走らせ方と結果、関係する issue の表と、このシリーズで見つけた食い違い。
