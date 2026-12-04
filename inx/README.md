[目次](../README.md)

# テンプレートの命令の読み残し：補間・スタイル・制御フロー・要素の命令を行で埋める

> 補間の命令（textInterpolate と interpolate）・値の補間・スタイルとクラスの命令・@if と @switch の命令・@for の命令と差分・要素とコンテナとテンプレートの命令・要素の検証と DOM のプロパティ・shared.ts と描画の入口・control の命令・リスナーとそのほかの小さな命令・spec と issue

Ivy ランタイムのシリーズ（ivy）は、テンプレート関数が create と update の 2 つのモードで命令（ɵɵelementStart や ɵɵtextInterpolate1 など）を呼び、LView を組み立てて書き換える筋を読みました。けれども、命令の本体が並ぶ packages/core/src/render3/instructions には、まだ約 4700 行の引かれていない行があります。いちばん大きいのは、\[style.x\] や \[class.y\] を扱う styling.ts、@if・@switch・@for の命令が入った control\_flow.ts、{{ }} の補間を受け持つ text\_interpolation.ts・value\_interpolation.ts・interpolation.ts です。ほかに、要素・ng-container・ng-template を作る命令、知らない要素やプロパティを見つけたときの検証、shared.ts の残り、signal forms の control の命令、リスナーと小さな命令があります。このシリーズでは、それらを、本物の @angular/core 22.2.7 で小さなアプリを動かし、命令の呼び出しと LView の中身を記録した結果と並べて読みます。最後に spec と issue を読みます。

全 12 章 · [サイトで読む](https://angular-deep-dive-cyan.vercel.app/series/inx)

1. [{{ }} の命令：textInterpolate と interpolation1〜8](01-inx-interpolation.md)  
   instructions/text\_interpolation.ts と interpolation.ts：ɵɵtextInterpolate・ɵɵtextInterpolate1〜8・ɵɵtextInterpolateV が bindingUpdated を何個ずつ調べるか、interpolation1〜8 と interpolationV が前と後ろの文字を足して NO\_CHANGE を返す条件、束縛のインデックスの進め方、引数の数で命令が分かれる理由。
2. [属性やプロパティの中の補間：ɵɵinterpolate](02-inx-value-interpolation.md)  
   instructions/value\_interpolation.ts：ɵɵinterpolate・ɵɵinterpolate1〜8・ɵɵinterpolateV が返す文字列か NO\_CHANGE を、ɵɵdomProperty・ɵɵproperty・ɵɵattribute・ɵɵclassMap がそのまま受け取る 2 段の形と、生の値と文字列を別の箱で比べる理由、{{x}} だけの補間を属性・style・class では畳む compiler の段（collapse\_singleton\_interpolations.ts）と null の扱いの違い、2025-05 に消えた …InterpolateN の命令。
3. [スタイルとクラスの命令：ɵɵstyleProp・ɵɵclassProp・ɵɵstyleMap の入口](03-inx-styling-entry.md)  
   instructions/styling.ts の前半：ɵɵstyleProp・ɵɵclassProp・ɵɵstyleMap・ɵɵclassMap が 1 つの束縛に使う LView と TData の 4 つの箱、最初の更新での登録（stylingFirstUpdatePass）、ホストの束縛が後に走って弱い側に入る順、@Input('class') に \[class\] が奪われる道、命令の頭のコメントに残る stylingApply と falsy の説明。
4. [スタイルの束縛の残り：静的な値・ホストの束縛・residual](04-inx-styling-maps.md)  
   styling.ts の後半：静的な値を集める collectStylingFromDirectives と collectStylingFromTAttrs、ホストの束縛が来たときにテンプレートの鍵から静的な値を取り上げる getTemplateHeadTStylingKey と setTemplateHeadTStylingKey、テンプレートに束縛が無いときの residual と重複の印、findStylingValue の探し方と、residual があると強いホストの値が負ける不具合。
5. [@if と @switch の命令：ɵɵconditionalCreate と ɵɵconditional](05-inx-conditional.md)  
   instructions/control\_flow.ts の前半：ɵɵconditionalCreate と ɵɵconditionalBranchCreate が分岐ごとの TView を作る方法、ɵɵconditional が選ばれた分岐の番号を比べてビューを差し替える手順、@if の別名（as）の文脈の渡し方、ハイドレーションとの関わり。
6. [@for の命令：ɵɵrepeaterCreate・ɵɵrepeater と差分の取り方](06-inx-repeater.md)  
   control\_flow.ts の後半と list\_reconciliation.ts：ɵɵrepeaterCreate が LView に置く 3 つと track の関数（ɵɵrepeaterTrackByIndex・ByIdentity）、LiveCollectionLContainerImpl と $index・$count の付け直し、ɵɵrepeater の NG0956 の判定と @empty、reconcile の遅い道と後片付け、後片付けの道が重複を数えないために OnPush では NG0955 が出ない場合。
7. [要素・ng-container・ng-template の命令の読み残し](07-inx-element-container-template.md)  
   instructions/element.ts・element\_container.ts・template.ts・text.ts の未引用の部分：ɵɵelementContainerStart と End、照合を省く ɵɵdomElementContainerStart と ɵɵdomTemplate（コンパイラが DomOnly を選ぶ条件）、ɵɵtemplate と ɵɵdomTemplate の 2 つの宣言、ローカル参照の置き方、ɵɵelementEnd のクラスとスタイルの入力、コメントのノードの作り方、DOM だけの入れ子の ng-container で閉じる命令の連鎖が通常の命令になる食い違い。
8. [知らない要素とプロパティの検査、DOM のプロパティの命令](08-inx-element-validation.md)  
   instructions/element\_validation.ts・dom\_property.ts・attribute.ts・aria\_property.ts の未引用の部分：実行時の NG0304・NG0303 が JIT のコンポーネントでだけ動く理由、メッセージの組み立て（standalone か NgModule か、制御フローの案内、ハイフンの案内）、NG0303 が 1 回しか出ない理由、ng-container と CUSTOM\_ELEMENTS\_SCHEMA で JIT と AOT の答えが違うこと、strict モード、ɵɵsyntheticHostProperty と DOM のプロパティの命令の文書。
9. [shared.ts と描画の入口の読み残し](09-inx-shared-render.md)  
   instructions/shared.ts・render.ts・change\_detection.ts・all.ts の未引用の部分：描画の入口から更新までの命令の順、ホストの束縛の作成モードと hostBindingOpCodes、名前の変換と DOM への書き込みの文書、束縛のメタデータ（storePropertyBindingMetadata）、ng-reflect と入力に書く 3 つの関数、loadComponentRenderer、束縛とリスナーのエラーの道、命令を集めて export する all.ts。
10. [signal forms の control の命令：ɵɵcontrolCreate と ɵɵcontrol](10-inx-control.md)  
   instructions/control.ts の未引用の部分：\[formField\] の束縛で作る ɵɵcontrolCreate、窓口 ControlDirectiveHostImpl、ネイティブの要素・カスタムのコントロール・ControlValueAccessor の 3 つの道の記録、消えた listenToDom、ホストディレクティブの入力に書くときの名前（別名で公開した name が上書きされる不具合の再現と修正）、カスタムのコントロールの入力の表とホストディレクティブの model の見つけ方。
11. [リスナーと小さな命令：listener・twoWay・arrowFunction・attachSourceLocations](11-inx-listener-misc.md)  
   instructions/listener.ts・two\_way.ts・arrow\_function.ts・attach\_source\_locations.ts・di.ts・write\_to\_directive\_input.ts・queries.ts・component\_instance.ts・boundary.ts・i18n.ts の未引用の部分：ɵɵlistener と ɵɵdomListener の違い、\[(x)\] の命令、テンプレートの中のアロー関数、開発モードで要素にソースの位置を付ける命令、そのほかの小さな命令。
12. [spec と issue を読む：命令を固めているもの](12-inx-tests-issues.md)  
   packages/core/test/render3 と test/acceptance の、補間・スタイル・制御フロー・要素の検証・control の spec が、このシリーズで読んだ約束をどこで固めているか、手元での走らせ方と結果、関係する issue の表と、このシリーズで見つけた食い違い。
