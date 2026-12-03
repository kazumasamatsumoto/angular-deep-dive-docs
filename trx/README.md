[目次](../README.md)

# コードを書き出す側の読み残し：translator・import の管理・JIT 向けの変換を行で埋める

> 出力 AST を TypeScript に直す ExpressionTranslatorVisitor（文と式・演算子と関数）・AstFactory の約束と TypeScript 版・型の翻訳と TypeEmitter・ImportManager と import の使い回し・Ivy の変換の残り・signal の debugName の自動付与・JIT 向けのデコレーターの書き下し・signal の入力と query の JIT 変換・spec と issue

ngtsc のシリーズ（ngtsc）は、デコレーターを解析して ɵcmp などの定義を作り、出力のファイルに書き込むまでの筋を読みました。けれども、コンパイラが作った出力 AST（@angular/compiler の o.Expression）を TypeScript の AST に直す translator と、その周りの変換には、まだ約 5500 行の引かれていない行があります。いちばん大きいのは、出力 AST を 1 ノードずつ直す translator.ts、それを TypeScript の節点に組む typescript\_ast\_factory.ts と、その約束の api/ast\_factory.ts、どの import を足しどれを使い回すかを決める ImportManager です。ほかに、signal に debugName を自動で足す変換、JIT（実行時のコンパイル）のためにデコレーターをクラスの静的なプロパティへ書き下す変換、signal の input・model・output・query を JIT でも動くようにする変換があります。このシリーズでは、それらを本物の @angular/compiler-cli 22.2.7 を Node で動かした記録（入力の .ts と、書き出された .js と import）と並べて読みます。最後に spec と issue を読みます。

全 12 章 · [サイトで読む](https://angular-deep-dive-cyan.vercel.app/series/trx)

1. [出力 AST を TypeScript に直す（1）：ExpressionTranslatorVisitor と文](01-trx-translator-statements.md)  
   translator/src/translator.ts の前半：TranslatorOptions と Context、ExpressionTranslatorVisitor の作り、変数・関数の宣言・式文・return・if の文の直し方、名前の読み出しと関数の呼び出し、安全なアクセス（?.）の判定、ソースマップの範囲の付け方。
2. [出力 AST を TypeScript に直す（2）：外部参照・演算子・関数・リテラル](02-trx-translator-expressions.md)  
   translator.ts の後半：ExternalExpr を ImportGenerator で import に直す道、条件式・動的 import・否定・関数とアロー関数、二項演算子の対応表、プロパティとキーの読み出し、配列と Map のリテラル、typeof・void・単項演算子・括弧、タグ付きテンプレートと $localize の書き出し。
3. [AstFactory の約束：出力先に依らない木の組み立て](03-trx-ast-factory.md)  
   translator/src/api/ast\_factory.ts と api/import\_generator.ts：AstFactory のインターフェースが求める各メソッド（文・式・リテラル・関数・テンプレート・型・ソースマップ）、演算子と変数の種類の文字の集まり、SourceMapRange とテンプレートの部品の形、ImportGenerator と ImportRequest の約束。同じ出力 AST を TypeScript 版と Babel 版（linker）の factory で直して呼び出しの順が同じことを確かめ、もう呼ばれない createThrowStatement を見る。
4. [TypeScriptAstFactory：約束を ts.factory で満たす](04-trx-typescript-factory.md)  
   translator/src/typescript\_ast\_factory.ts・typescript\_translator.ts・context.ts・ts\_util.ts：各メソッドを ts.factory の呼び出しに直す方法、変数宣言の種類、テンプレートリテラルの頭と中と尾、ソースマップの範囲の付け方、コメントの付け方、translateExpression と translateStatement の入口。
5. [型の翻訳：TypeTranslatorVisitor と TypeEmitter](05-trx-type-translator.md)  
   translator/src/type\_translator.ts と type\_emitter.ts：.d.ts に書く型（ɵɵComponentDeclaration など）を出力 AST の型から TypeScript の型ノードに直す道、組み込みの型・式を型として訳す道・訳さない節、型の中の名前を import に付け替える方法、TypeEmitter が型の参照とリテラルだけを作り直して写す仕組みと canEmitType。@Input の transform の引数が import('…') の型や typeof のとき、analyze を素通りして emit の例外や壊れた .d.ts になること。
6. [ImportManager：import を足すか使い回すか](06-trx-import-manager.md)  
   translator/src/import\_manager/import\_manager.ts：ImportManagerConfig と名前空間の import を強いる preset、addImport の流れ（前に作った import・元のソースの import・新しい import）と名前つきの import の別名の決め方、finalize が書き換え・削除・新しい import の 3 つの集合を作るまで。import の書き方ごとの ngtsc の出力と、1 つの ImportManager を 2 つのファイルに使ったときに名前空間の使い回しがファイルをまたぐこと。
7. [import を使い回す道と、書き換えを当てる変換](07-trx-import-reuse.md)  
   import\_manager/reuse\_source\_file\_imports.ts・reuse\_generated\_imports.ts・check\_unique\_identifier\_name.ts・import\_typescript\_transform.ts と translator/index.ts：ソースにもともとある import を探して使う条件、同じ実行で作った import をまとめる方法、識別子の名前が空いているかの調べ方、finalize の結果を ts の変換としてファイルに当てる手順。
8. [Ivy の変換の読み残し：trait の欄・TraitCompiler の入れ物・default import と $localize と @fileoverview](08-trx-ivy-transform-rest.md)  
   transform/src の trait.ts・compilation.ts・api.ts・declaration.ts・transform.ts と imports/src/default.ts の未引用の部分：trait の 4 つの状態がそれぞれ持つ欄、TraitCompiler の handler 表と getAnalyzedRecords（差分ビルドへの引き継ぎ）・runAdditionalChecks（拡張診断と意味の検査を handler に回す）、IvyTransformationVisitor と transformIvySourceFile の受け渡し、default import を残す記録係（DefaultImportTracker）、ES5 向けの $localize の書き下しの設定が ConstantPool の文にしか渡らないこと、Closure の @fileoverview の付け替え。
9. [signal に debugName を自動で足す変換](09-trx-signal-debug-name.md)  
   transform/src/implicit\_signal\_debug\_name\_transform.ts：変数の宣言・x.y = … の代入・クラスのフィールドの 3 つの形と、識別子の文字で関数の表を引く見つけ方、型チェッカーで @angular/core の名前つき import までたどる確かめ方、名前の取り方と getText() が投げたときの扱い、オプションの位置の決め方と ngDevMode の条件付きの書き換え。別名・名前空間・入れ子・jit: true の input では付かないこと。
10. [JIT 向けにデコレーターを書き下す：downlevel\_decorators\_transform](10-trx-jit-downlevel.md)  
   transform/jit/src/downlevel\_decorators\_transform.ts と jit/src/index.ts：Angular のデコレーターを見分ける条件、コンストラクタの引数とメンバーのデコレーターを静的なプロパティ（ctorParameters・propDecorators）に書き下す手順（クラスのデコレーターは書き下さない）、引数の型を値の式に直す規則と値にできない型の扱い、読み手の ReflectionCapabilities、型だけの import と計算されたプロパティ名で起きること、TestBed と JIT でこの変換が要る理由。
11. [signal の input・model・output・query を JIT で動かす変換](11-trx-jit-initializer.md)  
   transform/jit/src/initializer\_api\_transforms/ の transform.ts・transform\_api.ts・input\_function.ts・model\_function.ts・output\_function.ts・query\_functions.ts：input() や viewChild() で書いたクラスのフィールドに、JIT のためのデコレーター（@Input など）を足す仕組み、それぞれの関数の見分け方と足す引数、@angular/core の名前空間の import の作り方と、ngtsc の jit: true で同じファイルに i0 が 2 つできる穴。
12. [spec と issue を読む：translator と JIT 向けの変換を固めているもの](12-trx-tests-issues.md)  
   translator の spec（typescript\_ast\_factory\_spec・import\_manager\_spec）、transform の spec（downlevel\_decorators・initializer API・debugName の変換）と packages/compiler-cli/test/ngtsc の関係するテストが、このシリーズで読んだ約束をどこで固めているか、手元での走らせ方と結果、関係する issue の表と、このシリーズで見つけた食い違い。
