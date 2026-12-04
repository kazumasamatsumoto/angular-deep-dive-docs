[目次](../README.md) › [テンプレートの命令の読み残し：補間・スタイル・制御フロー・要素の命令を行で埋める](README.md) › 第 12 回 / 全 12 回

# spec と issue を読む：命令を固めているもの

> packages/core/test/render3 と test/acceptance の、補間・スタイル・制御フロー・要素の検証・control の spec が、このシリーズで読んだ約束をどこで固めているか、手元での走らせ方と結果、関係する issue の表と、このシリーズで見つけた食い違い。

angular/angular · 読了 約 10 分 · 基礎 · [サイトで読む（デモが動きます）](https://angular-deep-dive-cyan.vercel.app/chapter/inx-tests-issues)

---

この章で分かること：このシリーズで読んだ命令の約束を、packages/core/test/render3・test/acceptance と forms の spec がどこで固めているか、手元での走らせ方と結果、関係する issue、そしてシリーズの記録で見つけた食い違いと不具合を 1 つの表にまとめます。表は章と種類で絞り込めます。

読む対象は packages/core/test/acceptance の ng\_module\_spec.ts・integration\_spec.ts・attach\_source\_locations\_spec.ts と、packages/forms/signals/test/web/interop.spec.ts です。各章の「テストと直し方」で個別に読んだものは、表の行からその章へ戻れます。

1. [1. {{ }} の命令](01-inx-interpolation.md)
2. [2. 属性やプロパティの中の補間](02-inx-value-interpolation.md)
3. [3. スタイルとクラスの命令の入口](03-inx-styling-entry.md)
4. [4. スタイルの束縛の残り](04-inx-styling-maps.md)
5. [5. @if と @switch の命令](05-inx-conditional.md)
6. [6. @for の命令](06-inx-repeater.md)
7. [7. 要素・ng-container・ng-template](07-inx-element-container-template.md)
8. [8. 要素とプロパティの検査](08-inx-element-validation.md)
9. [9. shared.ts と描画の入口](09-inx-shared-render.md)
10. [10. control の命令](10-inx-control.md)
11. [11. リスナーと小さな命令](11-inx-listener-misc.md)
12. **12. spec と issue**（この章）

## 1. spec の地図

命令の spec は 3 か所にあります。命令を直接呼ぶ単体の spec（test/render3、Node の jasmine、target `//packages/core/test/render3:render3`）、コンポーネントを TestBed で動かす spec（test/acceptance、target `//packages/core/test/acceptance:acceptance`、JIT でコンパイルされる）、そして signal forms の spec（forms/signals/test/web、ブラウザの target `test_chromium`）です。acceptance は JIT なので、[第 8 回](08-inx-element-validation.md)の実行時の検査はここでだけ動き、逆に AOT でしか出ない命令（ソースの位置）は命令を手で並べて試します。

| 章 | spec（describe） | 走らせた絞り込み | 結果 |
| --- | --- | --- | --- |
| 1 | text\_spec.ts `text instructions`（:13） | `^text instructions ` | 8 specs, 0 failures |
| 2 | attributes\_spec.ts・property\_interpolation\_spec.ts | `^(attribute interpolation\|property interpolation) ` | 8 specs, 0 failures |
| 3・4 | render3 の styling、acceptance の styling\_spec.ts | `^(styling\|TNode styling linked list) `・`^styling ` | 37 specs（render3）・117 specs（acceptance）、0 failures |
| 5・6 | control\_flow\_if\_spec.ts（:35）・control\_flow\_switch\_spec.ts（:22）・control\_flow\_for\_spec.ts（:27） | `^control flow - (if\|switch\|for) ` | 82 specs, 0 failures |
| 7 | integration\_spec.ts `ng-container`（:74）、text\_spec.ts、template\_ref\_spec.ts `TemplateRef`（:21） | `ng-container\|text instructions\|TemplateRef` | 114 specs, 0 failures, 1 pending |
| 8 | ng\_module\_spec.ts `schemas`（:227）、property\_binding\_spec.ts（:24） | `NgModule schemas\|property bindings` | 70 specs, 0 failures |
| 9 | host\_binding\_spec.ts `host bindings`（:40）、render3 全体 | `host bindings`・なし | 100 specs・574 specs（2 pending）、0 failures |
| 10 | forms/signals/test/web（interop.spec.ts・form\_field.spec.ts など） | なし（web の suite は絞れない） | 350 passed, 0 failed |
| 11 | listener\_spec.ts `event listeners`（:30）、attach\_source\_locations\_spec.ts（:26）、integration\_spec.ts `arrow functions`（:3688） | `event listeners\|attaching source locations\|arrow functions` | 48 specs, 0 failures |
| 全体 | acceptance のすべて | なし | 2693 specs, 0 failures, 3 pending |

## 2. 走らせ方と結果

📄 `ターミナル（8576f161ae4 から作った作業木で実行）`

```
cd <作業木>   # git -C ~/angular-research/angular-fix worktree add <作業木> 8576f161ae4
pnpm install --frozen-lockfile
# 第 1〜6 回の範囲
pnpm bazel test //packages/core/test/render3:render3 --nocache_test_results --test_output=all
pnpm bazel test //packages/core/test/acceptance:acceptance --nocache_test_results --test_output=all \
  '--test_arg=--filter=<describe の名前>'
# 第 7〜11 回の範囲（フィルタは下の表）
pnpm bazel test //packages/forms/signals/test/web:test_chromium --nocache_test_results --test_output=all
```

結果は 2026-12-05 に作業木で走らせたもので、1 節の表のとおり、直していない 8576f161ae4 ではすべて通ります。Node の jasmine の target では `--test_arg=--filter=` が正規表現で効き、出力の「Ran N of M specs」で何本が選ばれたかを確かめます（0 本でも PASSED になるため）。ブラウザの target（forms の web）は絞り込みが効かないので、全体を走らせました。

## 3. spec が固めている約束と、固めていない入力

📄 `angular/packages/core/test/acceptance/ng_module_spec.ts` L540–556 （▶ の行: 541–542, 547, 552–554）

```ts
540 │     it('should report unknown property bindings on ng-container', () => {
541 ▶       @Component({
542 ▶         template: `<ng-container [unknown-prop]="123"></ng-container>`,
543 │         standalone: false,
544 │       })
545 │       class App {}
546 │ 
547 ▶       TestBed.configureTestingModule({declarations: [App]});
548 │       const spy = spyOn(console, 'error');
549 │       const fixture = TestBed.createComponent(App);
550 │       fixture.detectChanges();
551 │ 
552 ▶       expect(spy.calls.mostRecent()?.args[0]).toMatch(
553 ▶         /Can't bind to 'unknown-prop' since it isn't a known property of 'ng-container' \(used in the 'App' component template\)/,
554 ▶       );
555 │     });
556 │ 
```

`<ng-container [unknown-prop]>` の NG0303 を確かめる it です。552〜554 行目の正規表現は文面の 1 行目だけを見ます。続く案内の行（[第 8 回](08-inx-element-validation.md)の 4 節の「Web Component なら CUSTOM\_ELEMENTS\_SCHEMA を」）と、CUSTOM\_ELEMENTS\_SCHEMA を足すと黙ることは、どの it も確かめていません。

📄 `angular/packages/core/test/acceptance/integration_spec.ts` L216–242 （▶ の行: 220–221, 228, 236, 239）

```ts
216 │     it('should render inside another ng-container', () => {
217 │       @Component({
218 │         selector: 'test-cmpt',
219 │         template:
220 ▶           '<ng-container><ng-container><ng-container>content</ng-container></ng-container></ng-container>',
221 ▶         standalone: false,
222 │ 
223 │         changeDetection: ChangeDetectionStrategy.Eager,
224 │       })
225 │       class TestCmpt {}
226 │ 
227 │       @Component({
228 ▶         template: '<test-cmpt></test-cmpt>',
229 │         standalone: false,
230 │ 
231 │         changeDetection: ChangeDetectionStrategy.Eager,
232 │       })
233 │       class App {}
234 │ 
235 │       TestBed.configureTestingModule({declarations: [App, TestCmpt]});
236 ▶       const fixture = TestBed.createComponent(App);
237 │ 
238 │       expect(stripHtmlComments(fixture.nativeElement.innerHTML)).toBe(
239 ▶         '<test-cmpt>content</test-cmpt>',
240 │       );
241 │     });
242 │ 
```

入れ子の ng-container の it は、221 行目の `standalone: false` のため通常の命令でコンパイルされ（DOM だけのモードは standalone で依存が無いときだけ）、[第 7 回](07-inx-element-container-template.md)の `ɵɵdomElementContainerEnd()()` の連鎖は通りません。

📄 `angular/packages/core/test/acceptance/integration_spec.ts` L3936–3961 （▶ の行: 3936, 3943, 3957–3959）

```ts
3936 ▶     it('should be able to pass arrow functions through as inputs', () => {
3937 │       @Directive({selector: '[test]'})
3938 │       class TestDir {
3939 │         @Input() callback!: () => void;
3940 │       }
3941 │ 
3942 │       @Component({
3943 ▶         template: `<button test [callback]="() => (prop = prop + 1)"></button> `,
3944 │         imports: [TestDir],
3945 │ 
3946 │         changeDetection: ChangeDetectionStrategy.Eager,
3947 │       })
3948 │       class App {
3949 │         @ViewChild(TestDir) testDir!: TestDir;
3950 │         prop = 0;
3951 │       }
3952 │ 
3953 │       const fixture = TestBed.createComponent(App);
3954 │       fixture.detectChanges();
3955 │       expect(fixture.componentInstance.prop).toBe(0);
3956 │ 
3957 ▶       fixture.componentInstance.testDir.callback();
3958 ▶       fixture.detectChanges();
3959 ▶       expect(fixture.componentInstance.prop).toBe(1);
3960 │     });
3961 │ 
```

アロー関数を入力に渡す it は、関数を 1 回呼べることを確かめます。[第 11 回](11-inx-listener-misc.md)の「変更検知をまたいで同じ関数が渡り続け、値は呼んだときに読む」は確かめていません。

📄 `angular/packages/core/test/acceptance/attach_source_locations_spec.ts` L126–155 （▶ の行: 126, 132–133, 139, 142–143, 152–153）

```ts
126 ▶   it('should not overwrite a pre-existing data-ng-source-location attribute', () => {
127 │     // @Component({
128 │     //   selector: 'comp',
129 │     //   template: '<div data-ng-source-location="pre-existing"></div>',
130 │     // })
131 │     // class Comp {}
132 ▶     class Comp {
133 ▶       static ɵfac = () => new Comp();
134 │       static ɵcmp = ɵɵdefineComponent({
135 │         type: Comp,
136 │         selectors: [['comp']],
137 │         decls: 1,
138 │         vars: 0,
139 ▶         consts: [['data-ng-source-location', 'pre-existing']],
140 │         template: (rf) => {
141 │           if (rf & 1) {
142 ▶             ɵɵelement(0, 'div', 0);
143 ▶             ɵɵattachSourceLocations('test.ts', [[0, 140, 5, 23]]);
144 │           }
145 │         },
146 │         encapsulation: 2,
147 │       });
148 │     }
149 │ 
150 │     const fixture = TestBed.createComponent(Comp);
151 │     fixture.detectChanges();
152 ▶     expect(fixture.nativeElement.innerHTML).toContain(
153 ▶       '<div data-ng-source-location="pre-existing">',
154 │     );
155 │   });
```

ソースの位置の it は、コンパイラなら出す命令を手で並べた `ɵcmp` で動かします（132〜146 行目）。139 行目の静的な属性が先にあるので、143 行目の命令は書かず、152〜153 行目で元の値のままを確かめます。

📄 `angular/packages/forms/signals/test/web/interop.spec.ts` L693–718 （▶ の行: 699–700, 705, 713–714, 716–717）

```ts
693 │   it('should be able to set the `name` signal input on a custom CVA', () => {
694 │     @Component({
695 │       selector: 'custom-control-with-name',
696 │       template: '',
697 │       providers: [{provide: NG_VALUE_ACCESSOR, useExisting: CustomControlWithName, multi: true}],
698 │     })
699 ▶     class CustomControlWithName extends CustomControl {
700 ▶       readonly name = input.required<string>();
701 │     }
702 │ 
703 │     @Component({
704 │       imports: [CustomControlWithName, FormField],
705 ▶       template: `<custom-control-with-name [formField]="f" [name]="nameOverride()" />`,
706 │     })
707 │     class TestCmp {
708 │       readonly f = form(signal('test'));
709 │       readonly control = viewChild.required(CustomControlWithName);
710 │       readonly nameOverride = signal('override');
711 │     }
712 │ 
713 ▶     const fixture = act(() => TestBed.createComponent(TestCmp));
714 ▶     expect(fixture.componentInstance.control().name()).toBe('override');
715 │ 
716 ▶     act(() => fixture.componentInstance.nameOverride.set('override-changed'));
717 ▶     expect(fixture.componentInstance.control().name()).toBe('override-changed');
718 │   });
```

CVA の `name` の it は、CVA 自身の signal の入力を確かめます（700 行目）。[第 10 回](10-inx-control.md)の 5 節の、ホストディレクティブが別名で `name` を公開する形はありません。作業木でその形の it を足すと落ち（Expected 'a.form256' to be 'override'）、control.ts:204 を直すと通りました。

## 4. issue：このシリーズの行に関係するもの

2026-12-05 に取った angular/angular の「area: core」の開いている issue（150 件）と、gh の検索から、このシリーズで読んだ命令に関係するものです。どれも開いています。

| issue | 中身 | 関係する行と章 |
| --- | --- | --- |
| #72312（2026-12-03） | TestBed が output() のリスナーなどのエラーを投げ直さない | テンプレートのリスナーのエラーは shared.ts:707 の `handleUncaughtError`（内部のエラーの窓口）を通るが、output() のエミッターは authoring/output/output\_emitter\_ref.ts:108〜109 で公開の ErrorHandler に直接渡す。[第 11 回](11-inx-listener-misc.md)の記録で `ErrorHandler`（Optional）を引いていたのがこれ。エラーの道の違いは[第 9 回](09-inx-shared-render.md)の 7 節 |
| #69228（2026-06-08） | テンプレートのリスナーが返した Promise の reject を ErrorHandler に送ってほしい | 同期の例外だけを拾う `executeListenerWithErrorHandling`（[第 11 回](11-inx-listener-misc.md)） |
| #70150（2026-08-11） | @HostListener に `root:` の大域の相手がほしい | `ɵɵdomListener` の `eventTargetResolver`（listener.ts:106、第 11 回） |
| #61839（2025-06-03） | zoneless で変更検知を起こさずにイベントを聞く方法 | `wrapListener` がイベントのたびにビューを dirty にすること。forms は 6d36d6c0977 で `listenToDom` をやめた（[第 10 回](10-inx-control.md)の 4 節） |
| #63174（2025-08-15） | 組み込みのカスタム要素（`is` 属性）を使えない | 要素を作る `elementLikeStartShared` とレンダラー（第 7 回）、未知の要素の検査（第 8 回） |
| #61001（2025-04-25） | Angular から Web Component を使う推奨の方法 | CUSTOM\_ELEMENTS\_SCHEMA と実行時の検査（第 8 回） |
| #54271（2024-02-06） | 同じ名前の入力を持つ 2 つのディレクティブのうち 1 つだけに束縛したい | `setAllInputsForProperty` が同じ公開名の入力をすべて書く（第 9 回の 5 節） |
| #60211・#53193 | ホストディレクティブの入力に router や Angular Elements から値が届かない | ホストディレクティブの入力の名前（`hostDirectiveInputs`、第 10 回の 5 節） |
| #71459（2026-10-20） | HOST\_TAG\_NAME と DebugElement.name が `'#host'` を返す | ルートの TNode の名前 `#host`（第 7 回の記録の `createDirectivesInstances` の TNode） |
| #56471・#54035・#68125・#72095 | @for の NG0956、@if の入れ子、制御フローの空白、@if の分岐の同一性 | 第 5・6 回の範囲 |
| #70021・#72094 | form の要素の style が上書きされる、クラスのまとめ方 | 第 3・4 回の範囲 |

## 5. このシリーズで見つけたもの（食い違いと不具合）

第 1〜11 回の記録で確かめた、不具合・JIT と AOT の食い違い・spec の穴・コメントと実装の食い違いです。行は 8576f161ae4、記録は npm の 22.2.7、「main」は新しい本家（74961c66242）で同じかどうか、「issue」は gh で探した結果です。番号の a は第 1〜6 回、b は第 7〜11 回の記録から来ています。

> **🧪 DEMO — 食い違いと不具合を絞る**
>
> 28 件
>
> ▶ [このデモはサイトで動かせます](https://angular-deep-dive-cyan.vercel.app/chapter/inx-tests-issues)

重いものから並べると、作業木で再現と修正を確かめた不具合が 3 つです。**a11**（第 4 回）は、静的な style がある要素で 2 つのディレクティブが同じスタイルをホストで束縛すると、弱い側の値が DOM に書かれるもので、styling.ts の `findStylingValue` の残りの値（residual）の読み方が原因です。**a14**（第 6 回）は、既定の OnPush のコンポーネントで、@for の初回の描画と末尾に足した項目の重複した track の値に NG0955 が出ないもので、list\_reconciliation.ts の後片付けのループが重複を数えないことが原因です。**b8**（第 10 回）は、別名で `name` を公開したホストディレクティブを持つ CVA で、利用者の `name` が自動の名前で上書きされるもので、control.ts:204 の読む名前が原因です。どれも作業木で落ちる it を足し、直すと既存の spec も含めて通りました。

次に、見える害は無いが約束から外れているもの（**b1** の `ɵɵdomElementContainerEnd` の戻り値）、JIT と AOT で答えが違うもの（**b2**・**b3**）、spec が固めていない形（**a3**・**a5**・**a13**・**b12**）、そして古くなったコメント（**a1**・**a7**・**a10**・**b7** など）です。コメントの食い違いは、同じ形が何度も出ました。命令やフラグが後から入れ替わり（stylingApply の削除、firstUpdatePass の追加、\[field\] から \[formField\] への改名）、文書だけが前のまま残った形です。

## 聞かれそうな質問

**Q. 命令の spec はどこにあり、どう走らせますか。**

test/render3（命令を直接呼ぶ）と test/acceptance（TestBed）で、どちらも Node の jasmine の target です。`pnpm bazel test //packages/core/test/acceptance:acceptance --test_arg=--filter=<describe>` で絞り、「Ran N of M specs」で本数を確かめます。

**Q. acceptance の spec で、実行時の NG0303・NG0304 が出るのはなぜですか。**

TestBed のコンポーネントは JIT でコンパイルされ、tView.schemas が配列になるからです（第 8 回）。AOT のアプリでは同じ検査は素通りします。

**Q. ソースの位置の命令は、なぜ手で並べて試すのですか。**

コンパイラの option（enableTemplateSourceLocations）が真の AOT でしか出ないので、JIT の TestBed では出ないからです（attach\_source\_locations\_spec.ts:22〜23 のコメント）。

**Q. このシリーズで直せることを確かめた不具合はどれですか。**

a11（styling.ts の findStylingValue の residual）、a14（list\_reconciliation.ts の後片付けのループ）、b8（control.ts:204）です。どれも作業木で it を足して落ちることを確かめ、直したあとは既存の spec も通りました。

## 読み終えて

- 命令の spec は render3・acceptance・forms の web の 3 か所で、acceptance は JIT であることが、検査やソースの位置の試し方を決めています。
- 既存の spec は、メッセージの 1 行目や、CVA 自身の入力、standalone でない入れ子の ng-container のように、記録で見つけた形の手前までを固めています。
- 記録で見つけた不具合のうち 3 つは、作業木で落ちる spec と修正まで確かめました。
- 古いコメントの多くは、命令やフラグの入れ替えのあとに文書だけが残った形でした。

---

← 前: [リスナーと小さな命令：listener・twoWay・arrowFunction・attachSourceLocations](11-inx-listener-misc.md)
