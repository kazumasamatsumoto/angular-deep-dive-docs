[目次](../README.md) › [テンプレート型チェックの読み残し：TemplateTypeChecker・記号・帯域外の診断・拡張診断を行で埋める](README.md) › 第 12 回 / 全 12 回

# spec と issue を読む：TemplateTypeChecker と拡張診断を固めているもの

> typecheck の spec（test フォルダー・extended のテスト）と packages/compiler-cli/test/ngtsc の関係するテストが、このシリーズで読んだ約束をどこで固めているか、手元での走らせ方と結果、関係する issue の表と、このシリーズで見つけた食い違い。

angular/angular · 読了 約 10 分 · 基礎 · [サイトで読む（デモが動きます）](https://angular-deep-dive-cyan.vercel.app/chapter/tcx-tests-issues)

---

この章で分かること：このシリーズで読んだ TemplateTypeChecker と拡張診断の約束を、どの spec がどこで固めているか、手元で走らせた結果、固めていない入力、関係する issue、そして第 1〜11 回の記録で見つけた食い違いと不具合の表です。

読む対象は packages/compiler-cli/src/ngtsc/typecheck/test・typecheck/extended/test・test/ngtsc の template\_typecheck\_spec.ts と extended\_template\_diagnostics\_spec.ts です。spec の走らせ方の一般は[ngtsc のテストを書く章](../ngtsc/19-ngtsc-test-env.md)、前のシリーズの issue の読み方は[テンプレート型チェック第 20 回](../typecheck/20-typecheck-issues.md)にあります。

1. [1. TemplateTypeCheckerImpl の状態](01-tcx-checker-state.md)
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
12. **12. spec と issue**（この章）

## 1. spec の地図：3 つの置き場

| 置き場 | bazel の target | 中身 | この系列の章 |
| --- | --- | --- | --- |
| typecheck/test（13 の spec） | `//packages/compiler-cli/src/ngtsc/typecheck/test:test` | TCB の文字（type\_check\_block\_spec.ts 198 の it）、診断（diagnostics\_spec.ts 69）、記号（type\_checker\_\_get\_symbol\_of\_template\_node\_spec.ts 86）、補完、型コンストラクタ、型引数の書き出し、inline と shim | 第 1〜9 回 |
| typecheck/extended/test（検査ごと 16 と文の形 1） | `…/extended/test/checks/<名前>:test` など 17 | 検査を 1 つずつ `ExtendedTemplateCheckerImpl` に渡して、出る・出ないを確かめる | 第 10・11 回 |
| test/ngtsc（結合） | `//packages/compiler-cli/test/ngtsc:ngtsc`（4 shard） | `env.driveDiagnostics()` で本物のコンパイルを通し、文と下線の文字を確かめる | 全部 |

単体の 2 つの置き場は、どちらも typecheck/testing/index.ts の `setup` で、ファイルと「どのクラスがどんなディレクティブか」の表から型チェックの環境を作ります。拡張診断の spec の形は次のとおりです。

📄 `angular/packages/compiler-cli/src/ngtsc/typecheck/extended/test/checks/defer_trigger_misconfiguration/defer_trigger_misconfiguration_spec.ts` L18–37 （▶ の行: 21, 24, 30, 33–34, 36）

```ts
18 │   describe('DeferTriggerMisconfiguration', () => {
19 │     function getDiags(template: string) {
20 │       const fileName = absoluteFrom('/main.ts');
21 ▶       const {program, templateTypeChecker} = setup([
22 │         {
23 │           fileName,
24 ▶           templates: {'TestCmp': template},
25 │           source: 'export class TestCmp { }',
26 │         },
27 │       ]);
28 │       const sf = getSourceFileOrError(program, fileName);
29 │       const component = getClass(sf, 'TestCmp');
30 ▶       const extendedTemplateChecker = new ExtendedTemplateCheckerImpl(
31 │         templateTypeChecker,
32 │         program.getTypeChecker(),
33 ▶         [deferTriggerMisconfigurationFactory],
34 ▶         {} /* options */,
35 │       );
36 ▶       return extendedTemplateChecker.getDiagnosticsForComponent(component);
37 │     }
```

33 行目、`ExtendedTemplateCheckerImpl` に**検査を 1 つだけ**渡します。34 行目の option も空です。このため、2 つの検査が同じ式に当たる重なり（[第 10 回](10-tcx-extended-signal-defer.md)の NG8109 と NG8117）は、検査ごとの spec では見えません。

## 2. 走らせ方と結果

📄 `ターミナル（../angular で実行）`

```
cd ../angular
# 単体（typecheck/test と、拡張診断の 17 の target）
pnpm bazel test //packages/compiler-cli/src/ngtsc/typecheck/test:test \
  //packages/compiler-cli/src/ngtsc/typecheck/extended/test/format_extended_error:test \
  //packages/compiler-cli/src/ngtsc/typecheck/extended/test/checks/defer_trigger_misconfiguration:test \
  //packages/compiler-cli/src/ngtsc/typecheck/extended/test/checks/interpolated_signal_not_invoked:test \
  //packages/compiler-cli/src/ngtsc/typecheck/extended/test/checks/invalid_banana_in_box:test \
  //packages/compiler-cli/src/ngtsc/typecheck/extended/test/checks/missing_control_flow_directive:test \
  //packages/compiler-cli/src/ngtsc/typecheck/extended/test/checks/missing_ngforof_let:test \
  //packages/compiler-cli/src/ngtsc/typecheck/extended/test/checks/missing_structural_directive:test \
  //packages/compiler-cli/src/ngtsc/typecheck/extended/test/checks/nullish_coalescing_not_nullable:test \
  //packages/compiler-cli/src/ngtsc/typecheck/extended/test/checks/optional_chain_not_nullable:test \
  //packages/compiler-cli/src/ngtsc/typecheck/extended/test/checks/skip_hydration_not_static:test \
  //packages/compiler-cli/src/ngtsc/typecheck/extended/test/checks/suffix_not_supported:test \
  //packages/compiler-cli/src/ngtsc/typecheck/extended/test/checks/text_attribute_not_binding:test \
  //packages/compiler-cli/src/ngtsc/typecheck/extended/test/checks/uninvoked_function_in_event_binding:test \
  //packages/compiler-cli/src/ngtsc/typecheck/extended/test/checks/uninvoked_function_in_text_interpolation:test \
  //packages/compiler-cli/src/ngtsc/typecheck/extended/test/checks/uninvoked_track_function:test \
  //packages/compiler-cli/src/ngtsc/typecheck/extended/test/checks/unparenthesized_nullish_coalescing:test \
  //packages/compiler-cli/src/ngtsc/typecheck/extended/test/checks/unused_let_declaration:test \
  --nocache_test_results --test_output=all
# 結合（2 つの describe に絞る）
pnpm bazel test //packages/compiler-cli/test/ngtsc:ngtsc \
  --nocache_test_results --test_output=all \
  '--test_arg=--filter=ngtsc type checking|ngtsc extended template checks'
```

📄 `出力（抜粋。2026-12-03 に実行）`

```
//packages/compiler-cli/src/ngtsc/typecheck/test:test                 1747 specs, 0 failures
.../extended/test/format_extended_error:test                             1 spec, 0 failures
.../checks/interpolated_signal_not_invoked:test                        440 specs, 0 failures
.../checks/missing_control_flow_directive:test                         196 specs, 0 failures
.../checks/defer_trigger_misconfiguration:test                          96 specs, 0 failures
.../checks/optional_chain_not_nullable:test                             84 specs, 0 failures
.../checks/nullish_coalescing_not_nullable:test                         72 specs, 0 failures
（ほかの 11 の検査は 16〜56 件、合わせて 1237 件）
Executed 18 out of 18 tests: 18 tests pass.

==================== Test output for //packages/compiler-cli/test/ngtsc:ngtsc (shard 1 of 4):
Ran 323 of 5785 specs
323 specs, 0 failures
==================== Test output for //packages/compiler-cli/test/ngtsc:ngtsc (shard 2 of 4):
Ran 323 of 5785 specs
323 specs, 0 failures, 4 pending specs
==================== Test output for //packages/compiler-cli/test/ngtsc:ngtsc (shard 3 of 4):
Ran 323 of 5785 specs
323 specs, 0 failures
==================== Test output for //packages/compiler-cli/test/ngtsc:ngtsc (shard 4 of 4):
Ran 323 of 5785 specs
323 specs, 0 failures, 4 pending specs
//packages/compiler-cli/test/ngtsc:ngtsc                                 PASSED in 7.1s
```

単体は typecheck/test が 1747 件、拡張診断の 17 の target が合わせて 1237 件で、すべて通りました。結合は 2 つの describe（`ngtsc type checking` と `ngtsc extended template checks`）に絞って 4 つの shard で 1292 件、そのうち 8 件は pending（書いてあるが飛ばす it）です。jasmine の `--filter` は describe の名前にも当たるので、2 つの describe の中の it が全部選ばれています（「of」の後ろの数は shard ごとの選ばれなかった件数を含みます）。

## 3. spec が固めている約束と、固めていない入力

📄 `angular/packages/compiler-cli/test/ngtsc/template_typecheck_spec.ts` L2770–2802 （▶ の行: 2770, 2778–2779, 2798, 2800–2801）

```ts
2770 ▶     it('should detect a duplicate variable declaration', () => {
2771 │       env.write(
2772 │         'test.ts',
2773 │         `
2774 │         import {Component, NgModule} from '@angular/core';
2775 │         import {CommonModule} from '@angular/common';
2776 │ 
2777 │         @Component({
2778 ▶           selector: 'test',
2779 ▶           template: \`
2780 │             <div *ngFor="let i of items; let i = index">
2781 │               {{i}}
2782 │             </div>
2783 │           \`,
2784 │           standalone: false,
2785 │         })
2786 │         export class TestCmp {
2787 │           items!: string[];
2788 │         }
2789 │ 
2790 │         @NgModule({
2791 │           declarations: [TestCmp],
2792 │           imports: [CommonModule],
2793 │         })
2794 │         export class Module {}
2795 │       `,
2796 │       );
2797 │ 
2798 ▶       const diags = env.driveDiagnostics();
2799 │       expect(diags.length).toEqual(1);
2800 ▶       expect(diags[0].code).toEqual(ngErrorCode(ErrorCode.DUPLICATE_VARIABLE_DECLARATION));
2801 ▶       expect(getSourceCodeForDiagnostic(diags[0])).toContain('let i = index');
2802 │     });
```

変数の重複（NG8006）の結合テストは、インラインのテンプレートで本体の下線（2801 行目）だけを確かめます。関連情報も、templateUrl の場合も見ていないので、[第 5 回](05-tcx-oob.md)の oob.ts:261 の位置のずれはこの it では落ちません。

📄 `angular/packages/compiler-cli/test/ngtsc/template_typecheck_spec.ts` L455–494 （▶ の行: 455, 464, 491–494）

```ts
455 ▶     it('should check split two way binding', () => {
456 │       env.tsconfig({strictTemplates: true});
457 │       env.write(
458 │         'test.ts',
459 │         `
460 │         import {Component, Input, NgModule} from '@angular/core';
461 │ 
462 │         @Component({
463 │           selector: 'test',
464 ▶           template: '<child-cmp [(value)]="counterValue"></child-cmp>',
465 │           standalone: false,
466 │         })
467 │ 
468 │         export class TestCmp {
469 │           counterValue = 0;
470 │         }
471 │ 
472 │         @Component({
473 │           selector: 'child-cmp',
474 │           template: '',
475 │           standalone: false,
476 │         })
477 │ 
478 │         export class ChildCmp {
479 │           @Input() value = 0;
480 │         }
481 │ 
482 │         @NgModule({
483 │           declarations: [TestCmp, ChildCmp],
484 │         })
485 │         export class Module {}
486 │       `,
487 │       );
488 │       const diags = env.driveDiagnostics();
489 │       expect(diags.length).toBe(1);
490 │       expect(diags[0].code).toBe(ngErrorCode(ErrorCode.SPLIT_TWO_WAY_BINDING));
491 ▶       expect(getSourceCodeForDiagnostic(diags[0])).toBe('value');
492 ▶       expect(diags[0].relatedInformation!.length).toBe(2);
493 ▶       expect(getSourceCodeForDiagnostic(diags[0].relatedInformation![0])).toBe('ChildCmp');
494 ▶       expect(getSourceCodeForDiagnostic(diags[0].relatedInformation![1])).toBe('child-cmp');
```

双方向バインディングの分かれ（NG8007）は、関連情報の**数と下線の文字**（492〜494 行目）を確かめますが、文は見ません。「native event called 'value'」（oob.ts:335）の言い方はここで固まっていません。

📄 `angular/packages/compiler-cli/src/ngtsc/typecheck/extended/test/checks/uninvoked_function_in_text_interpolation/uninvoked_function_in_text_interpolation_spec.ts` L61–92 （▶ の行: 67, 71, 82, 87, 90–91）

```ts
61 │     it('should produce a warning when a function is not invoked in text interpolation', () => {
62 │       const fileName = absoluteFrom('/main.ts');
63 │       const {program, templateTypeChecker} = setup([
64 │         {
65 │           fileName,
66 │           templates: {
67 ▶             'TestCmp': `<p> {{ firstName }} </p>`,
68 │           },
69 │           source: `
70 │           export class TestCmp {
71 ▶             protected firstName() {
72 │               return 'Morgan';
73 │             }
74 │           }`,
75 │         },
76 │       ]);
77 │       const sf = getSourceFileOrError(program, fileName);
78 │       const component = getClass(sf, 'TestCmp');
79 │       const extendedTemplateChecker = new ExtendedTemplateCheckerImpl(
80 │         templateTypeChecker,
81 │         program.getTypeChecker(),
82 ▶         [uninvokedFunctionInTextInterpolationFactory],
83 │         {},
84 │         /* options */
85 │       );
86 │       const diags = extendedTemplateChecker.getDiagnosticsForComponent(component);
87 ▶       expect(diags.length).toBe(1);
88 │       expect(diags[0].category).toBe(ts.DiagnosticCategory.Warning);
89 │       expect(diags[0].code).toBe(ngErrorCode(ErrorCode.UNINVOKED_FUNCTION_IN_TEXT_INTERPOLATION));
90 ▶       expect(diags[0].messageText).toBe(generateDiagnosticText('firstName()'));
91 ▶       expect(getSourceCodeForDiagnostic(diags[0])).toBe('firstName');
92 │     });
```

テキストの関数（NG8117）は 71 行目のメソッドで確かめ、signal の例はありません（[第 10 回](10-tcx-extended-signal-defer.md)の重複）。

📄 `angular/packages/compiler-cli/src/ngtsc/typecheck/extended/test/checks/missing_structural_directive/missing_structural_directive_spec.ts` L433–472 （▶ の行: 439, 450, 471）

```ts
433 │       const fileName = absoluteFrom('/main.ts');
434 │       const {program, templateTypeChecker} = setup([
435 │         {
436 │           fileName,
437 │           templates: {
438 │             'TestCmp': `
439 ▶               <div *bar></div>
440 │             `,
441 │           },
442 │           source: `
443 │             export class TestCmp {}
444 │             export class BarDirective {}
445 │           `,
446 │           declarations: [
447 │             {
448 │               type: 'directive',
449 │               name: 'BarDirective',
450 ▶               selector: 'ng-template[bar]',
451 │             },
452 │             {
453 │               name: 'TestCmp',
454 │               type: 'directive',
455 │               selector: `test-cmp`,
456 │               isStandalone: true,
457 │             },
458 │           ],
459 │         },
460 │       ]);
461 │       const sf = getSourceFileOrError(program, fileName);
462 │       const component = getClass(sf, 'TestCmp');
463 │       const extendedTemplateChecker = new ExtendedTemplateCheckerImpl(
464 │         templateTypeChecker,
465 │         program.getTypeChecker(),
466 │         [missingStructuralDirectiveCheck],
467 │         {strictNullChecks: true} /* options */,
468 │       );
469 │       const diags = extendedTemplateChecker.getDiagnosticsForComponent(component);
470 │ 
471 ▶       expect(diags.length).toBe(0);
472 │     });
```

構造ディレクティブ（NG8116）の「より詳しい selector」の it は `ng-template[bar]` で、selector の文字列に `[bar]` が含まれる形だけです。selector が別の属性（`[appForOf]`）のときの it は無く、[第 11 回](11-tcx-extended-rest.md)の誤検出はここで落ちません。

| 固めていない入力 | 足すならどの spec | 章 |
| --- | --- | --- |
| templateUrl のテンプレートの NG8006・NG8005 の関連情報 | test/ngtsc/template\_typecheck\_spec.ts（a46292af260 の foreign component の it が手本） | 5・11 |
| NG8007 の関連情報の文 | template\_typecheck\_spec.ts:455 の it | 5 |
| InliningMode.Error の FallbackToAny で shim の意味の診断が 0 件 | typecheck/test/type\_checker\_spec.ts の `describe('when inlining is unsupported')` | 6 |
| typeof を含む制約 | typecheck/test/type\_parameter\_emitter\_spec.ts | 8 |
| signal の補間に NG8117 を出さない | uninvoked\_function\_in\_text\_interpolation\_spec.ts | 10 |
| when どうしの prefetch | defer\_trigger\_misconfiguration\_spec.ts（本家は PR #72175 で足した） | 10 |
| 別の属性の selector の構造ディレクティブ | missing\_structural\_directive\_spec.ts | 11 |

## 4. issue：このシリーズの行に関係するもの

手元の一覧（2026-12-02 に取った label「area: compiler」の開いている 101 件）から選び、記録の途中で読んだ閉じた issue を足しました。gh は読むだけで使っています。

| issue | 状態 | 中身 | このシリーズの行 |
| --- | --- | --- | --- |
| #71511 | 開 | イベントの束縛でテンプレートの参照（#box）に代入しても誤りにならない | template\_semantics\_checker.ts:99 は `TmplAstVariable` だけを見る（第 11 回） |
| #72076 | 開 | NG8112 に「この接頭辞なら無視する」設定を | unused\_let\_declaration（第 11 回の 5 節） |
| #71881 | 開 | ng-container などで効かない束縛を知らせる拡張診断を | 新しい検査（第 10 回の 1 節の形） |
| #68122 | 開 | @deprecated の記号をテンプレートで使ったら知らせる | 新しい検査（第 2 回の非推奨の提案と比べる） |
| #57644 | 開 | 入力を書かないとジェネリックの型が any に推論される | type\_constructor.ts:69〜70 の「束縛の無い入力は any」（第 8 回） |
| #69373 | 開 | model の入力で NoInfer を尊重してほしい | 型コンストラクタの Pick（第 8 回） |
| #54077 | 開 | NG8011（制御フローと content projection） | oob.ts:457〜501（第 5 回） |
| #48117 | 開 | 利用者が拡張診断を書けるように | extended/index.ts の固定の配列（第 10 回） |
| #45227 | 開 | テンプレートの参照がコンポーネントの変数を隠すとき知らせる | 新しい検査 |
| #71291 | 閉 | export していないディレクティブで言語サービスが落ちる | context.ts:308〜327（第 6 回、0a770183680） |
| #71547 | 閉 | CopySourceToTcb で i0 が重なる | context.ts:451〜499（第 6 回、6809f99b1ca） |
| #72173 | 閉 | NG8021 の when の誤検出 | defer\_trigger\_misconfiguration（第 10 回、PR #72175） |
| #70655 | 閉 | NG8102 を添字の読みで出さない | nullish\_coalescing\_not\_nullable（第 11 回、9090a758be3） |
| #67704 | 閉 | 21.2.3 に上げたらコンパイルが通らない（TCB の型引数の回帰） | tcb\_adapter.ts の adaptGenerics（第 6 回、9769560da73） |

## 5. このシリーズで見つけたもの（食い違いと不具合）

第 1〜11 回の記録で確かめた、通るべきなのに落ちる入力・落ちるべきなのに通る入力（誤検出・見逃し）・コメントと実装の食い違い・公開物の問題です。行は 8576f161ae4、記録は npm の 22.2.7、「main」は新しい本家（74961c66242）で同じかどうか、「issue」は gh で探した結果です。番号は「章-通し番号」です。

> **🧪 DEMO — 食い違いと不具合を絞る**
>
> 41 件
>
> ▶ [このデモはサイトで動かせます](https://angular-deep-dive-cyan.vercel.app/chapter/tcx-tests-issues)

gh の検索（検索語は「was first declared here」「native event called」「next.angular.dev」「NG8116」「keyof typeof」「uninvokedFunctionInTextInterpolation」など）では、「既知」と書いた行のほかに、同じ内容の issue と PR は見つかりませんでした。

行を並べると、同じ形がいくつかの章から見つかっています。**関連情報にテンプレートの offset と .ts のファイルを組ませる**形は、a46292af260 が 2 か所を直したあとも oob.ts:261（5-2）と template\_semantics\_checker.ts:156（11-1）に残っています。**キャッシュの鍵や消す範囲が足りない**形は、invalidateClass がクラスの記号のキャッシュだけを消して同じファイルの別のクラスに古い位置を返す 1-1 と、getPotentialElementTags が option を鍵に入れない 3-1 です。**決まった形だけを調べて、ほかを「問題なし」とする**判定は、typeof の制約（8-1、見逃し）・selector の文字列（11-2、誤検出）・外側の最初の ng-template だけを文脈にする補完（7-1、@for と @if の名前が出ない）で外れます。**文を formatExtendedError に通し忘れる**形は 10-5 と 11-3、**コメントや型が実装から離れた**ものは 2-1・4-1・6-4・8-3・9-1 などです。重いものから並べると、テンプレートの誤りを黙って通す 8-1、正しい書き方に警告を出す 11-2、言語サービスで古い型を返す 1-1、補完の候補が欠ける 7-1、公開物のすべてのエラーのリンクが変わる 5-1 です。

## 聞かれそうな質問

**Q. 拡張診断の検査を 1 つ直したら、どの target を走らせればよいですか。**

その検査の `//packages/compiler-cli/src/ngtsc/typecheck/extended/test/checks/<名前>:test` と、設定や組み合わせを見る結合の `//packages/compiler-cli/test/ngtsc:ngtsc`（`--test_arg=--filter=ngtsc extended template checks`）です。

**Q. 検査ごとの spec で見えない誤りはありますか。**

2 つの検査が同じ式に当たる重なりです。spec は検査を 1 つだけ渡すので（defer\_trigger\_misconfiguration\_spec.ts:33）、NG8109 と NG8117 の重複は結合テストか本物のコンパイルでしか見えません。

**Q. 結合テストの「Ran 323 of 5785 specs」は何を数えていますか。**

shard ごとの、filter に当たって走った件数と、その shard に割り当てられた全件です。4 つの shard の「Ran」を足した 1292 件が、この章で走らせた件数です。

**Q. 記録の 22.2.7 とソースの 8576f161ae4 で振る舞いが違う箇所はどこですか。**

この系列で確かめたのは、export していないディレクティブの inline（context.ts、0a770183680）、?? の添字（9090a758be3）、構造ディレクティブの検査の速さの直し（b9f7c1fe827）、ng-template の名前空間（a9d6b2fff90）、strictUnclaimedEventNames（312e1d80890）です。どれも 22.2.7 に入り、8576f161ae4 にはありません。

## 読み終えて

- 単体の spec は文字（TCB・診断の文）と出る・出ないを固め、結合の spec は下線の文字と関連情報の数を固めます。関連情報の位置と文は固まっていないものが多くあります。
- 拡張診断の spec は検査を 1 つずつ走らせるので、検査どうしの重なりは見えません。
- 見つけたもののうち、関連情報の位置（oob.ts:261・template\_semantics\_checker.ts:156）と typeof の制約の見逃しは、新しい本家でも同じです。

---

← 前: [拡張診断（2）：null の扱い・構造ディレクティブ・属性・@let とテンプレートの意味の検査](11-tcx-extended-rest.md)  
次: [出力 AST を TypeScript に直す（1）：ExpressionTranslatorVisitor と文](../trx/01-trx-translator-statements.md) →
