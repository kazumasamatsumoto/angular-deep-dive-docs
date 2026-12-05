[目次](../README.md)

# API ドキュメントの抽出：ngtsc/docs と angular.dev の api-gen を行で読む

> getApiDocumentation と DocsExtractor・DocEntry の型と JSDoc・クラスのメンバー・ディレクティブとパイプ・関数と initializer API・定数と enum とデコレーター・Bazel の抽出ルール・コード例の差し込み・マニフェスト・描画の流れ・変換・spec と issue

angular.dev の API リファレンス（/api/core/signal など）は、人が手で書いたページではありません。コンパイラ（ngtsc）の中にある packages/compiler-cli/src/ngtsc/docs が、各パッケージの公開 API を TypeScript の型検査器で読み、クラス・関数・定数・デコレーターなどを JSON（DocEntry）に書き出します。その JSON を adev/shared-docs/pipeline/api-gen が受け取り、コード例を差し込み、マニフェストを作り、HTML に描画します。ngtsc/docs の約 2500 行と api-gen の描画の側は、このサイトでまだ 1 行も引いていません。このシリーズでは、本物の @angular/compiler-cli 22.2.7 の NgtscProgram.getApiDocumentation を Node で動かした記録（入力の .ts と、出てきた DocEntry）と並べて、抽出から描画までを読みます。公開 API の JSDoc を直す・@publicApi を足す・新しい API を足すときに、ページがどう変わるかを行で説明できるようになることが目標です。最後に spec と issue を読みます。

全 12 章

1. [getApiDocumentation と DocsExtractor：入口のファイルから DocEntry の配列まで](01-apid-extractor.md)  
   NgtscProgram.getApiDocumentation（NgCompiler.getApiDocumentation）から DocsExtractor.extractAll へ渡る道、入口のファイルの export を集める getExportedDeclarations、宣言の種類ごとに抽出を振り分ける extractDeclaration、同じ名前の宣言（関数の多重定義・デコレーターの定数とインターフェース・型と namespace）をまとめる extractDeclarations、ɵ で始まる名前を落とす filters.ts とメンバーの @internal を見る internal.ts、ソースの位置（相対パスと行）の付け方、import された名前の表（import\_extractor.ts）。
2. [DocEntry の型と JSDoc の読み方](02-apid-entities-jsdoc.md)  
   docs/src/entities.ts の EntryType・MemberType・MemberTags・DecoratorType と各 Entry の形、JSON に何が入るか。jsdoc\_extractor.ts が説明文とタグ（@param・@see・@usageNotes・@deprecated など）を取り出す方法、コメントの中の @Component のような書き方をタグと間違えないためのエスケープ、rawComment の扱い。
3. [クラスとインターフェースのメンバー：PropertiesExtractor](03-apid-members.md)  
   docs/src/properties\_extractor.ts：メンバーを集めて種類ごとに振り分ける道、プロパティ・getter と setter・メソッドと多重定義・コンストラクター・呼び出しのシグネチャ（new のシグネチャは拾われない）、修飾子から MemberTags を作る方法、private・ɵ・@internal・計算された名前のメンバーを外す判定（# の private は外れない）、コンストラクターの引数プロパティの扱い。
4. [クラス・ディレクティブ・パイプ・NgModule・インターフェース](04-apid-class-directive.md)  
   docs/src/class\_extractor.ts・interface\_extractor.ts・generics\_extractor.ts：ClassExtractor と抽象クラス・継承の書き方、DirectiveExtractor が入力と出力をメタデータの読み手から取る道、PipeExtractor がパイプの使い方の構文（value | name:arg）を組み立てる方法、セレクターから別名を取る関数、NgModule の扱い、インターフェースの継承と型引数。
5. [関数と多重定義、signal 系の initializer API](05-apid-functions.md)  
   docs/src/function\_extractor.ts・initializer\_api\_function\_extractor.ts・type\_extractor.ts：FunctionExtractor がシグネチャと実装を分け、引数・戻り値の型・型引数を文字列にする方法、多重定義の扱い、実装を探す findImplementationOfFunction。input()・model()・viewChild() のような「関数でありながら .required などの子を持つ」API を @initializerApiFunction で見分け、呼び出しのシグネチャと子の関数をまとめる道。
6. [定数・enum・型の別名・名前空間・デコレーター](06-apid-constants-decorators.md)  
   docs/src/constant\_extractor.ts・enum\_extractor.ts・type\_alias\_extractor.ts・variable\_extractor.ts・namespace\_extractor.ts・decorator\_extractor.ts：const の値と型、オブジェクトのリテラルを enum のように見せる @object-literal-as-enum の扱い、enum のメンバーの値、型の別名、名前空間の中身と同じ名前の型とのまとめ、@Component などのデコレーターを「makeDecorator で作る const・XxxDecorator のインターフェース・同じ名前のオプションのインターフェース」の 3 つから組み立てる道。
7. [Bazel の抽出ルール：extract\_api\_to\_json と generate\_api\_docs](07-apid-bazel-extract.md)  
   adev/shared-docs/pipeline/api-gen/extraction の extract\_api\_to\_json.bzl と index.mts、generate\_api\_docs.bzl：パッケージごとにどの入口のファイルとどのソースを渡すか、引数ファイルの 9 行の並び、パスの対応表（import\_map）から tsconfig の paths を作る方法、NgtscProgram を作って getApiDocumentation を呼ぶまで、private\_modules が import の文字と比べられること、出力の JSON（EntryCollection）の形と symbols、CLI のコマンドの文書の扱い。
8. [コード例の差し込み：interpolate\_code\_examples](08-apid-code-examples.md)  
   extraction/interpolate\_code\_examples.mts：JSDoc の中の {@example path region=...} を本物の例のファイルの範囲に置き換える道、docregion のコメントの読み方、見つからないときの扱い、JSON の各 Entry の説明とタグをどう書き換えるか。手元の小さな例で置き換えの前後を見せる。
9. [API のマニフェスト：一覧ページの元](09-apid-manifest.md)  
   manifest/generate\_manifest.mts・index.mts と generate\_api\_manifest.bzl：Aria・CDK・packages の 50 個の EntryCollection から、名前・種類・カテゴリと deprecated・developerPreview・experimental・stable の印（多重定義の関数の読み方と版の取り出し）を集めて一覧の JSON にする道、同じ moduleName のコレクションのまとめ方（同じ名前は 1 つにしない）、名前とラベルでの並べ方。angular.dev の API 一覧のページ・ナビ・ルートの元になる（manifest.helper.ts）。
10. [HTML への描画：rendering の入口と Renderable](10-apid-rendering.md)  
   rendering/index.mts・processing.mts・rendering.mts・entities.mts・cli-entities.mts・entities/categorization.mts・entities/renderables.mts・entities/traits.mts・symbol-context.mts・defined-routes-context.mts・render\_api\_to\_html.bzl：JSON を読んでパッケージごとに名前・メンバー・ルートの表を置き、Entry の種類ごとに描画用の形（Renderable）に変える道、種類を見分ける関数、各テンプレートへの振り分け、ファイル名の付け方と描画した HTML の書き出し。
11. [描画の変換：JSDoc・コード・メンバーの組み立て](11-apid-transforms.md)  
   rendering/transforms の jsdoc-transforms・code-transforms・member-transforms と shiki/shiki.mts・styling/css-classes.mts・shared/linking.mts：説明・@usageNotes・@see を Markdown から HTML にする道と {@link} の URL の作り方・リンクの確かめ、シグネチャとメンバーからページの頭のコードの行を組み立てて shiki で色を付ける道、getter と setter のまとめとライフサイクルの除外。8576f161ae4 と main の出力の違い。
12. [spec と issue を読む：抽出と描画を固めているもの](12-apid-tests-issues.md)  
   packages/compiler-cli/test/ngtsc/doc\_extraction の 17 の spec と adev/shared-docs/pipeline/api-gen の spec が、このシリーズで読んだ約束をどこで固めているか、手元での走らせ方と結果、関係する issue の表と、このシリーズで見つけた食い違い。
