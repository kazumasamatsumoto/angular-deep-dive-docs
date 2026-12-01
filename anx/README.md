[目次](../README.md)

# デコレーターの解析の読み残し：@Component・@Directive・@NgModule・@Injectable の handler を行で埋める

> コンポーネントの handler の解析と解決・テンプレートとスタイルの読み込み・@Directive の共通の解析（host・inputs・outputs・クエリ）・関数で書く input と output・NgModule の handler・@Injectable と @Pipe・共通の道具と診断・spec と issue

ngtsc は、クラスに付いた @Component や @Directive、@NgModule、@Injectable を「handler」に渡して読み、ɵcmp や ɵdir、ɵmod、ɵprov を書き出します。ngtsc のシリーズは TraitCompiler と DirectiveDecoratorHandler の筋を読みましたが、annotations の下にはまだ約 8600 行の引かれていない行があります。コンポーネントの handler の analyze・resolve・compile の大半、templateUrl と styleUrls の読み込み、@Directive の共通の解析（directive/src/shared.ts、約 1700 行）、input() や output()・viewChild() などの関数で書く API の見つけ方、NgModule の handler、@Injectable と @Pipe、共通の道具と診断です。このシリーズでは、それぞれの handler が何を読み、何を判断し、何を書き出すかを、本物の @angular/compiler-cli 22.2.7 を Node で動かした記録（入力の .ts と、出た JS・.d.ts・診断）と並べて読みます。最後に spec と issue を読みます。

全 12 章 · [サイトで読む](https://angular-deep-dive-cyan.vercel.app/series/anx)

1. [@Component を読む：ComponentDecoratorHandler.analyze](01-anx-component-analyze.md)  
   annotations/component/src/handler.ts の detect・preanalyze・analyze：デコレーターの引数の読み取り、standalone と imports、テンプレートとスタイルの準備、@defer の依存の集め方、encapsulation・changeDetection などの解析の結果（ComponentAnalysisData）。
2. [コンポーネントを解決して書き出す：resolve・compileFull・compilePartial・compileLocal](02-anx-component-resolve.md)  
   component/src/handler.ts の symbol・register・resolve・compile\*：ComponentResolutionData の 4 つの欄、ローカルのコンパイルでの名前付き deferredImports、全体を見ないと出せない診断（providers・deferredImports の重複）、full・partial・experimental-local の 3 つの書き出し方の違い、循環のときの setComponentScope と partial の NG3003、外部ファイルだけの変更（updateResources）。
3. [templateUrl と styleUrls を読む：resources.ts とコンポーネントの小道具](03-anx-component-resources.md)  
   component/src/resources.ts・util.ts・metadata.ts：テンプレートとスタイルのファイルの解決と先読み（preanalyze）、インラインと外部の違い、ソースマップのための情報、styles の文字列と配列、animations の扱い。
4. [@Directive の共通の解析（1）：host・@HostBinding・@HostListener・hostDirectives](04-anx-directive-shared-host.md)  
   directive/src/shared.ts の extractHostBindings とその周り：host オブジェクトの評価と型チェックのための位置の記録、@HostBinding・@HostListener の引数の検査と同じキーの上書き（同じイベントが黙って 1 つになる）、壊れた host の式の診断の位置、hostDirectives の読み取りとローカルのコンパイルでの制限。
5. [@Directive の共通の解析（2）：inputs・outputs・クエリ・入力の変換](05-anx-directive-shared-io.md)  
   directive/src/shared.ts の後半と input\_transforms：@Input の options（alias・required・transform）、inputs 配列の文字列、@Output、@ViewChild などのデコレーターのクエリ、継承したメンバー、transform の型の取り出し。
6. [関数で書く API を見つける：input()・model()・output()・viewChild()](06-anx-signal-apis.md)  
   directive/src/initializer\_functions.ts・input\_function・model\_function.ts・output\_function.ts・query\_functions.ts・input\_output\_parse\_options.ts：クラスのフィールドの初期化子から input() などを見つける方法、import の別名と名前空間、options の読み取り、間違った使い方の診断。
7. [DirectiveDecoratorHandler の残りと、コンポーネントの小さな部品](07-anx-directive-handler-rest.md)  
   directive/src/handler.ts の未引用の行・symbol.ts、component/src/animations.ts・diagnostics.ts・foreign\_component.ts：DirectiveHandlerData とコンストラクタの引数、symbol と register の後半、host binding だけを見る typeCheck、compilePartial と compileLocal、古い animations と animate.enter の衝突（NG2027）、ShadowDom の selector の検査、外部コンポーネントの親の追跡。
8. [@NgModule を読む：NgModuleDecoratorHandler.analyze](08-anx-ngmodule-analyze.md)  
   ng\_module/src/handler.ts の analyze の残り：resolveTypeList が配列・入れ子・参照・評価できない値を分ける規則、imports を外の要素ごとに評価し直す組（ɵinj 用）、.d.ts のクラスを宣言したときの打ち切り（NG6001）、local のコンパイルで足す import、forwardRef の印と remote scoping、NgModuleAnalysis の形。
9. [NgModule を解決して書き出す：resolve・compile と ModuleWithProviders](09-anx-ngmodule-resolve.md)  
   ng\_module/src/handler.ts の resolve・compilePartial・compileLocal と module\_with\_providers.ts：スコープの診断と NG2005、ɵinj に書く imports を組ごとに選ぶ規則、selector の無い宣言（NG2004）、partial と local の ɵmod・ɵinj の違い、ModuleWithProviders の型の読み取り、emitDeclarationOnly の .d.ts。
10. [@Injectable と @Pipe と @Service：injectable.ts・pipe.ts・service.ts と DI の道具](10-anx-injectable-pipe.md)  
   annotations/src/injectable.ts・pipe.ts・service.ts、common/src/di.ts・injectable\_registry.ts：providedIn・useClass・useFactory などの読み取り、コンストラクタの引数の DI のメタデータ、@Pipe の name と pure、ɵprov と ɵfac の書き出し。
11. [handler が共有する道具と診断：common/src](11-anx-common-tools.md)  
   common/src/util.ts・evaluation.ts・schema.ts・diagnostics.ts・metadata.ts：デコレーターと forwardRef の見分け方、enum と standalone の読み方（local の encapsulation を含む）、参照を出力の式にする道具、schemas、よく出る診断（値が静的でない・宣言の重複・provider の誤り・host directive の写像）の作り方、setClassMetadata の組み立て。
12. [spec と issue を読む：handler を固めているもの](12-anx-tests-issues.md)  
   annotations の spec（各 test フォルダー）と packages/compiler-cli/test/ngtsc の関係するテストが、このシリーズで読んだ約束をどこで固めているか、手元での走らせ方と結果、関係する issue の表と、このシリーズで見つけた食い違い。
