[目次](../README.md)

# マイグレーションの読み残し：standalone・制御フロー・inject・signal の移行を行で埋める

> standalone への移行の 3 つの段（変換・NgModule の削除・bootstrap の切り替え）・制御フローの解析と書き換え・inject() への移行の分析と書き換え・signal input の移行の内側・ngClass と ngStyle・クエリと output の移行の残り・spec と issue

ng generate @angular/core:standalone や @angular/core:control-flow、@angular/core:inject を打つと、手元のコードがまとめて書き換わります。「マイグレーションの内側」シリーズはその入口と Tsurge の仕組み、各移行の筋を読みましたが、standalone への移行の 3 つの段（to-standalone・prune-modules・standalone-bootstrap）、制御フローの移行の解析（types.ts・util.ts）、inject() への移行の分析と書き換え、signal input の移行の流れの解析など、約 1 万 3000 行がまだ引かれていません。このシリーズでは、それぞれの移行が何を見つけ、何を判断し、どう書き換えるかを、本物の @angular/core の schematic を Node で動かした記録と並べて読みます。最後に spec と issue を読みます。

全 12 章 · [サイトで読む](https://angular-deep-dive-cyan.vercel.app/series/migx)

1. [standalone への移行の入口：3 つのモードと共通の道具](01-migx-standalone-modes.md)  
   packages/core/schematics/ng-generate/standalone-migration/index.ts・util.ts：tsconfig ごとに NgtscProgram を作る入口、path の確かめ、結果を Tree に当てる手順と standalone-bootstrap の後の prune の再帰、3 つのモードが共通で使う道具（ReferenceResolver・NodeLookup・findClassDeclaration・isClassReferenceInAngularModule・isTestCall）。22.2.7 のパッケージでは common/http と animations のクラスの判定が当たらないこと。
2. [宣言を standalone にする：to-standalone.ts](02-migx-to-standalone.md)  
   to-standalone.ts：変える宣言の選び方（bootstrap を除く・読めない bootstrap は丸ごと残す）、standalone: false を外してテンプレートが使う依存を imports に書く（getPotentialImportsFor の候補の選び方・forwardRef）、NgModule の declarations を imports に写す方法、TestBed の spec の書き換えと animations のモジュールを外す判定。
3. [要らなくなった NgModule を消す：prune-modules.ts](03-migx-prune-modules.md)  
   prune-modules.ts：消してよい NgModule の条件、参照を配列・import・export・それ以外に分けて消す方法、standalone コンポーネントとテストの imports を exports で置き換える処理、ファイルと barrel の削除と TODO。残る NgModule が export する NgModule の判定がファイルの順で変わること、配列リテラルでない providers を持つ NgModule が消えること。
4. [bootstrapModule を bootstrapApplication に：standalone-bootstrap.ts](04-migx-standalone-bootstrap.md)  
   standalone-bootstrap.ts：bootstrapModule の呼び出しを見つけて bootstrapApplication に替え、AppModule の imports を provide\*・importProvidersFrom・捨てるに振り分け、使っている名前と registerLocaleData を main.ts へ運ぶ流れ。22.2.7 のパッケージでは BrowserAnimationsModule・HttpClientModule の置き換えが起きないこと、起きると withXhr() が落ちること。
5. [制御フローへの移行の解析：types.ts と util.ts](05-migx-control-flow-parse.md)  
   control-flow-migration/types.ts・util.ts（解析の側）・identifier-lookup.ts・migration.ts：テンプレートと import の範囲を拾う analyze、ElementToMigrate と 3 つの Collector、入れ子の段の数え方、ng-template の使われた回数の数え方（部分一致の癖）、CommonModule と import を消してよいかの判定。
6. [@if・@for・@switch を書く：ifs・fors・switches・cases](06-migx-control-flow-blocks.md)  
   ifs.ts・fors.ts・switches.ts・cases.ts と util.ts の書き換えの側：else・then・as・let の形ごとの @if の組み立て、\*ngFor の index などの別名と trackBy を @for の let と track に移す方法、ngSwitchCase と ngSwitchDefault、字下げ、移せない形の警告。星の無い ngSwitchCase の意味の変化と、1 行のテンプレートで壊れる ngTemplateOutlet の印。
7. [inject() への移行の分析：analysis.ts と internal.ts](07-migx-inject-analysis.md)  
   inject-migration/analysis.ts・internal.ts：移すクラスを選ぶ走査（import 文と移す引数のデコレーターを数えない理由）、注入できない型の確かめ（boolean・true・false・null が当たらない穴）、引数ごとの「本体で使う・super で使う・別の引数を使う」の答え（super のコールバックの中を飛ばす 3ff48b64670 の行）、spec からしか使われない内部向けの 2 つの option が初期化子をまとめる・持ち上げる判断と、壊れる並び。
8. [inject() への移行の書き換え：migration.ts](08-migx-inject-rewrite.md)  
   inject-migration/migration.ts と index.ts：path をファイル名の先頭として絞る入口、引数ごとに 3 つの入れ物へ文字列を積んで最後に差し込む順、識別子と分割代入の引数の分かれ方、型引数の写し方とコメントが落ちる理由、indexOf で最後の引数を探す引数の消し方。backwardsCompatibleConstructors・nonNullableOptional・migrateAbstractClasses の 8 通りの記録で、どの option がどのコンパイルエラーを防ぐか。
9. [signal input への移行の内側の残り：入力の検出・流れの解析・変換](09-migx-signal-input-internals.md)  
   migrations/signal-migration/src の input\_detection・inheritance\_graph・flow\_analysis・template\_reference\_visitor・convert-input：@Input を .ts のデコレーターと .d.ts のメタデータから見つける 2 つの道、継承の地図、型の絞り込みを守るための流れの解析の残り（届かない行で止まる）、テンプレートのどの式を見るか（@defer の hydrate when を見ない）、input() の呼び出しを組み立てる convertToSignalInput と、宣言だけを移さない 43〜50 行目。
10. [ngClass と ngStyle を class と style に、CommonModule を分ける](10-migx-ngclass-ngstyle.md)  
   ngclass-to-class-migration・ngstyle-to-style-migration の util と本体、common-to-standalone-migration：オブジェクトのリテラルを \[class.x\] と \[style.x\] に分ける条件、移せない形、CommonModule を NgIf などの個別の import に置き換える流れ。
11. [クエリと output の移行の残り：signal-queries・output・model-output](11-migx-queries-outputs.md)  
   signal-queries-migration の宣言の書き直し（残す option・required の判断・override が落ちる修飾子）、移せないクエリの数え方と tsconfig をまたぐ合流、output-migration の設定・合流・テンプレートの .next の探し方、v22 の model-output が model() と同名の Change の output を見つけて input() と linkedSignal() に分ける入口。
12. [spec と issue を読む：移行を固めているもの](12-migx-tests-issues.md)  
   各移行の spec（packages/core/schematics/test）が、このシリーズで読んだ約束をどこで固めているか、手元での走らせ方と結果、関係する issue の表と、このシリーズで見つけた食い違い。
