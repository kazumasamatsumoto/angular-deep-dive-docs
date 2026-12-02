[目次](../README.md) › [デコレーターの解析の読み残し：@Component・@Directive・@NgModule・@Injectable の handler を行で埋める](README.md) › 第 12 回 / 全 12 回

# spec と issue を読む：handler を固めているもの

> annotations の spec（各 test フォルダー）と packages/compiler-cli/test/ngtsc の関係するテストが、このシリーズで読んだ約束をどこで固めているか、手元での走らせ方と結果、関係する issue の表と、このシリーズで見つけた食い違い。

angular/angular · 読了 約 10 分 · 基礎 · [サイトで読む（デモが動きます）](https://angular-deep-dive-cyan.vercel.app/chapter/anx-tests-issues)

---

この章で分かること: このシリーズで読んだ handler（@Component・@Directive・@NgModule・@Injectable・@Pipe・@Service と共通の道具）の約束を、どの spec が固めているか。それを bazel でどう走らせ、手元で何件通ったか。spec が試していない入力と、関係する開いた issue、そして第 1〜11 回の記録で見つけた食い違いと不具合を 1 つの表にまとめます。

読む対象は `packages/compiler-cli/src/ngtsc/annotations/*/test/` の単体テストと、`packages/compiler-cli/test/ngtsc/` の結合テストです。spec の書き方（`NgtscTestEnvironment`・`env.driveMain()`・`runInEachFileSystem`）は[テストを書く章](../ngtsc/19-ngtsc-test-env.md)、issue と PR の読み方は[ngtsc の issue の章](../ngtsc/20-ngtsc-issues.md)にあります。

1. [1. @Component を読む](01-anx-component-analyze.md)
2. [2. コンポーネントを解決して書き出す](02-anx-component-resolve.md)
3. [3. templateUrl と styleUrls を読む](03-anx-component-resources.md)
4. [4. @Directive の共通の解析（1）](04-anx-directive-shared-host.md)
5. [5. @Directive の共通の解析（2）](05-anx-directive-shared-io.md)
6. [6. 関数で書く API を見つける](06-anx-signal-apis.md)
7. [7. DirectiveDecoratorHandler の残り](07-anx-directive-handler-rest.md)
8. [8. @NgModule を読む](08-anx-ngmodule-analyze.md)
9. [9. NgModule を解決して書き出す](09-anx-ngmodule-resolve.md)
10. [10. @Injectable と @Pipe と @Service](10-anx-injectable-pipe.md)
11. [11. handler が共有する道具と診断](11-anx-common-tools.md)
12. **12. spec と issue**（この章）

## 1. spec の地図：単体テストと結合テスト

annotations の spec は 2 層です。handler を直接 new して `detect`・`analyze` を呼ぶ**単体テスト**は、handler のディレクトリごとの `test/` にあり、target も 5 つに分かれます。小さな .ts を書いて本物の `NgtscProgram` でコンパイルし、出力の JS と診断を比べる**結合テスト**は、すべて `packages/compiler-cli/test/ngtsc/` にあり、1 つの target（4 つの shard）で走ります。

| target | spec | it | 件数 | 章 |
| --- | --- | --- | --- | --- |
| `annotations/component/test:test` | `component_spec.ts` | 33 | 132 | 1〜3 |
| `annotations/directive/test:test` | `directive_spec.ts`・`initializer_functions_spec.ts` | 4・19 | 92 | 4〜7 |
| `annotations/ng_module/test:test` | `ng_module_spec.ts` | 6 | 24 | 8・9 |
| `annotations/test:test` | `injectable_spec.ts` | 2 | 8 | 10 |
| `annotations/common/test:test` | `metadata_spec.ts`・`diagnostics_spec.ts`・`util_spec.ts` | 8・4・4 | 52 | 11 |
| `test/ngtsc:ngtsc` | `ngtsc_spec.ts`（391）・`local_compilation_spec.ts`（73）・`host_directives_spec.ts`（42）・`standalone_spec.ts`（40）・`host_bindings_type_check_spec.ts`（39）・`declaration_only_emission_spec.ts`（36）・`scope_spec.ts`（18）・`service_spec.ts` ほか | — | 6754 | すべて |

件数は「N specs」で、単体テストは `it` の数の 4 倍です。`runInEachFileSystem` が、Native・OS X・Unix・Windows の 4 つの偽のファイルシステムで同じ `describe` を走らせるからです（[テストを書く章](../ngtsc/19-ngtsc-test-env.md)）。common の 52 は、`runInEachFileSystem` の中にある 2 つの spec の 12 個の it × 4 と、外にある `util_spec.ts` の 4 個の合計です。単体テストが呼ぶのはほとんどが detect と analyze です。ほかのメソッドは、`component_spec.ts` が symbol・resolve・compileFull（:366〜369）と register を、`injectable_spec.ts` が compileFull（:25・:42）を呼ぶだけで、typeCheck・compilePartial・compileLocal と、ディレクティブ・NgModule の resolve を直接試す it はありません。それらは結合テストの出力の比べで固められています。

## 2. 走らせ方と結果

📄 `走らせたコマンドと結果（2026-12-02、../angular で実行）`

```
cd ../angular
pnpm bazel test //packages/compiler-cli/src/ngtsc/annotations/... \
  //packages/compiler-cli/test/ngtsc:ngtsc --nocache_test_results --test_output=summary

//packages/compiler-cli/src/ngtsc/annotations/common/test:test           PASSED in 2.3s
//packages/compiler-cli/src/ngtsc/annotations/component/test:test        PASSED in 3.6s
//packages/compiler-cli/src/ngtsc/annotations/directive/test:test        PASSED in 2.6s
//packages/compiler-cli/src/ngtsc/annotations/ng_module/test:test        PASSED in 2.0s
//packages/compiler-cli/src/ngtsc/annotations/test:test                  PASSED in 2.0s
//packages/compiler-cli/test/ngtsc:ngtsc                                 PASSED in 38.6s
Executed 16 out of 16 tests: 16 tests pass.   （残りの 10 は *_deps の検査）

# bazel-testlogs の test.log から
annotations/common/test       52 specs, 0 failures
annotations/component/test   132 specs, 0 failures
annotations/directive/test    92 specs, 0 failures
annotations/ng_module/test    24 specs, 0 failures
annotations/test               8 specs, 0 failures
test/ngtsc shard 1 of 4     1689 specs, 0 failures, 2 pending specs
test/ngtsc shard 2 of 4     1689 specs, 0 failures, 6 pending specs
test/ngtsc shard 3 of 4     1688 specs, 0 failures, 5 pending specs
test/ngtsc shard 4 of 4     1688 specs, 0 failures, 7 pending specs
```

6 つの target はすべて通りました。結合テストは 4 つの shard に 1689・1689・1688・1688 件ずつ配られ、合計 6754 件、うち 20 件が pending（`xit` などで止めてある it）です。各章の「テストと直し方」では `--test_arg=--filter=…` で絞って走らせました。絞ったときは shard ごとに「Ran N of M specs」が出て、どの shard でも「M − N」が外れた件数で同じになります（第 7 回なら 6714）。当たる spec が 0 件でも PASSED になるので、件数を足して確かめます。

## 3. spec が固めている約束と、固めていない入力

このシリーズの記録で見つかった食い違いの多くは、隣に spec があるのに、その形だけが無いものでした。spec の行を 6 つ並べます。

📄 `angular/packages/compiler-cli/test/ngtsc/ngtsc_spec.ts` L314–334 （▶ の行: 314, 322–323, 329–330）

```ts
314 ▶       it('should throw an error when legacy animations are used with animate.enter', () => {
315 │         env.write(
316 │           'test.ts',
317 │           `
318 │           import {Component} from '@angular/core';
319 │ 
320 │           @Component({
321 │             selector: 'test-cmp',
322 ▶             template: '<div animate.enter="some-class"></div>',
323 ▶             animations: [],
324 │           })
325 │           class TestComponent {}
326 │         `,
327 │         );
328 │ 
329 ▶         const diags = env.driveDiagnostics();
330 ▶         expect(diags.length).toBe(1);
331 │         expect(diags[0].messageText).toContain(
332 │           `A component cannot have both the '@Component.animations' property (legacy animations) and use 'animate.enter' or 'animate.leave' in the template.`,
333 │         );
334 │       });
```

古い animations と `animate.enter` を混ぜたときの NG2027 の spec は、322 行目の属性の形だけです（`animate.leave` も :336 からの同じ形）。[第 7 回](07-anx-directive-handler-rest.md)の 5 節で、イベントの形 `(animate.leave)="fn($event)"` は検査を通り抜けました（B1）。

📄 `angular/packages/compiler-cli/test/ngtsc/ngtsc_spec.ts` L2797–2818 （▶ の行: 2797, 2808, 2814–2816）

```ts
2797 ▶       it('should not allow directives with no selector that are in NgModules', () => {
2798 │         env.write(
2799 │           'main.ts',
2800 │           `
2801 │           import {Directive, NgModule} from '@angular/core';
2802 │ 
2803 │           @Directive({
2804 │             standalone: false,
2805 │           })
2806 │           export class BaseDir {}
2807 │ 
2808 ▶           @NgModule({
2809 │             declarations: [BaseDir],
2810 │           })
2811 │           export class MyModule {}
2812 │         `,
2813 │         );
2814 ▶         const errors = env.driveDiagnostics();
2815 ▶         expect(trim(errors[0].messageText as string)).toContain(
2816 ▶           'Directive BaseDir has no selector, please add it!',
2817 │         );
2818 │       });
```

selector の無いディレクティブを宣言した NgModule の spec は、2815 行目で `errors[0]` の文だけを見ます。ほかの診断が同時にあるときに消えること（[第 9 回](09-anx-ngmodule-resolve.md)の 3 節、B5）は、この形では見えません。

📄 `angular/packages/compiler-cli/test/ngtsc/ngtsc_spec.ts` L4863–4893 （▶ の行: 4863, 4881, 4886–4887）

```ts
4863 ▶       it('should throw if ModuleWithProviders is missing its generic type argument', () => {
4864 │         env.write(
4865 │           `test.ts`,
4866 │           `
4867 │           import {NgModule} from '@angular/core';
4868 │           import {RouterModule} from 'router';
4869 │ 
4870 │           @NgModule({imports: [RouterModule.forRoot()]})
4871 │           export class TestModule {}
4872 │         `,
4873 │         );
4874 │ 
4875 │         env.write(
4876 │           'node_modules/router/index.d.ts',
4877 │           `
4878 │           import {ModuleWithProviders, ɵɵNgModuleDeclaration} from '@angular/core';
4879 │ 
4880 │           declare class RouterModule {
4881 ▶             static forRoot(): ModuleWithProviders;
4882 │             static ɵmod: ɵɵNgModuleDeclaration<RouterModule, never, never, never>;
4883 │           }
4884 │         `,
4885 │         );
4886 ▶         const errors = env.driveDiagnostics();
4887 ▶         expect(trim(errors[0].messageText as string)).toContain(
4888 │           `RouterModule.forRoot returns a ModuleWithProviders type without a generic type argument. ` +
4889 │             `Please add a generic type argument to the ModuleWithProviders type. If this ` +
4890 │             `occurrence is in library code you don't control, please contact the library authors.`,
4891 │         );
4892 │       });
4893 │ 
```

`ModuleWithProviders` の型引数が無いときの NG6005 の spec です。.d.ts の `forRoot()` の戻り値の型の形を試すのは、この型の参照の形と、名前に修飾の付いた形（:4894・:4942）だけで、交差型と union の形は試していません（[第 9 回](09-anx-ngmodule-resolve.md)の 5 節、B6）。

📄 `angular/packages/compiler-cli/test/ngtsc/declaration_only_emission_spec.ts` L263–286 （▶ の行: 263, 274, 280–282）

```ts
263 ▶     it('should produce a diagnostic when an unsupported expression is used in NgModule imports', () => {
264 │       env.write(
265 │         'test.ts',
266 │         `
267 │         import {NgModule} from '@angular/core';
268 │         import {isDev} from './config';
269 │         
270 │         class DevModule {}
271 │         class ProdModule {}
272 │ 
273 │         @NgModule({
274 ▶           imports: [isDev ? DevModule : ProdModule],
275 │         })
276 │         export class CompModule {}
277 │         `,
278 │       );
279 │ 
280 ▶       const errors = env.driveDiagnostics();
281 ▶       expect(errors.length).toBe(1);
282 ▶       expect(errors[0].code).toBe(ngErrorCode(ErrorCode.LOCAL_COMPILATION_UNSUPPORTED_EXPRESSION));
283 │       expect(ts.flattenDiagnosticMessageText(errors[0].messageText, '\n')).toContain(
284 │         'In experimental declaration-only emission mode, this expression is not supported',
285 │       );
286 │     });
```

declaration-only の mode で「名前にできない式」を NG11003 にする spec は、274 行目の三項演算子の形です。スプレッドの形（B7）は、通常の解析なら通る書き方なのに、この mode でだけ同じ NG11003 になります。

📄 `angular/packages/compiler-cli/test/ngtsc/service_spec.ts` L46–64 （▶ の行: 46, 52–53, 59–61）

```ts
46 ▶     it('should report if an @Service class has another Angular decorator', () => {
47 │       env.write(
48 │         'test.ts',
49 │         `
50 │           import {Service, Pipe} from '@angular/core';
51 │ 
52 ▶           @Service()
53 ▶           @Pipe({name: 'foo'})
54 │           export class TestService {}
55 │         `,
56 │       );
57 │ 
58 │       const diags = env.driveDiagnostics();
59 ▶       expect(diags.length).toBe(1);
60 ▶       expect(diags[0].messageText).toBe(
61 ▶         'Cannot apply more than one Angular decorator on an @Service class.',
62 │       );
63 │     });
64 │ 
```

`@Service` にほかの Angular のデコレーターを重ねたときの spec は、52〜53 行目の別名の無い `@Service()` と `@Pipe` です。手元の名前で比べているために起きる、別名 + 自作のデコレーターの誤った NG1006（[第 10 回](10-anx-injectable-pipe.md)、B9）は、別名の無い形では見えません。

📄 `angular/packages/compiler-cli/src/ngtsc/annotations/common/test/metadata_spec.ts` L92–99 （▶ の行: 92, 96, 98）

```ts
92 ▶     it('should not convert non-angular decorators to metadata', () => {
93 │       const res = compileAndPrint(`
94 │     declare function NotAComponent(...args: any[]): any;
95 │ 
96 ▶     @NotAComponent('metadata') class Target {}
97 │     `);
98 ▶       expect(res).toBe('');
99 │     });
```

Angular でないデコレーターを `ɵsetClassMetadata` に入れない spec は、96 行目のクラスのデコレーターの形です。メンバーに Angular でないデコレーターだけが付いたとき空の配列のキーが残る形（[第 11 回](11-anx-common-tools.md)、B16）は試していません。

## 4. 開いている issue のうち、このシリーズの行に関係するもの

データは angular/angular の label「area: compiler」で開いている 101 件（2026-12-02 取得）です。デコレーターの解析・診断・書き出しに関係するものを選び、gh で本文とコメントを読みました（読むだけ）。テンプレートのパーサや型チェックだけの issue（多数）は外しています。

| issue | 開いた日 | 内容 | このシリーズの行 |
| --- | --- | --- | --- |
| #71393 | 2026-10-16 | animate.enter の綴りを誤っても通り、leave のアニメーションとして動く | 第 7 回の 5 節。animations.ts の NG2027 の検査も animate.enter / animate.leave の完全一致だけを見るので、綴りの誤りは検査からも漏れる（イベントの形が漏れる B1 と同じ「見る所が限られる」形） |
| #66263 | 2025-12-27 | 継承した host binding が別の変数の位置に書き込む | 第 7 回の 4 節（ɵdir の書き出し）と第 4 回の host。純関数の位置が親と子の hostBindings で重なる、compiler の出力側の話 |
| #55218 | 2024-04-04 | hostDirectives の入れ子の入力の写像が明示では効かない | 第 7 回のデモの NG2017（validateHostDirectives）。写像は 1 段ずつで、メンテナーは「振る舞いは一貫している」と回答 |
| #48089 | 2022-11-16 | export した standalone のコンポーネントの配列を NgModule の imports に書けない | 第 8 回の 3 節 resolveTypeList。22.2.7 では型の組なら通り、readonly だと TS2322（4 節の注） |
| #40616 | 2021-01-28 | NG6002 の文が原因と関係ない | 第 9 回の 1 節。resolve がスコープの診断をそのまま受け取る（第 9 回の 787〜793 行目） |
| #38211 | 2020-07-24 | setComponentScope が要るときに警告かエラーを出してほしい | 第 8 回の 6 節（remote scoping の包み方）と第 9 回の 4 節（local では remote scoping を足さない） |
| #37769 | 2020-06-26 | 抽象クラスでも Angular のデコレーターが要る（NG2007） | 第 7 回。デコレーターの無いクラスの検出は @Directive の handler の章（ngtsc シリーズ第 9 回）の 2 節 |
| #6600 | 2016-01-20 | 使えない selector（a &gt; b など）をエラーにしてほしい | 第 7 回の 6 節。selector の文字列の検査は ShadowDom の 3 つの規則だけ。2026-09 のコメントで「破壊的変更になるので閉じてよい」との提案 |
| #53358 | 2023-12-05 | partial の出力の型をリンカーと JIT で共有したい | 第 7 回・第 9 回の compilePartial（ɵɵngDeclare\* の形を作る側） |

> [!NOTE]
> **ポイント**
>
> #48089 は 22.2.7 で手元で試しました。ライブラリの .d.ts に `export declare const LU_ALL: [typeof LuA, typeof LuB];` と書いて NgModule の imports に入れると、issue の NG1010（Value at position 0 … is not a reference）は出ず、ɵinj の imports は `[i1.LuA]`（ディレクティブの LuB を外したもの）になりました。.d.ts の型の組を評価器が読むのは 2021 年の 37a740c6590 からです。issue の例のように `readonly [...]`（`as const` で作った型）にすると、NG1010 ではなく TypeScript の TS2322（readonly の配列を `any[]` に代入できない）になります。@Component の imports では同じ入力が通るので、残っている違いは `@NgModule` の imports の型の書き方です。

## 5. このシリーズで見つけたもの（食い違いと不具合）

第 1〜11 回の記録で確かめた、通るべきなのに落ちる入力・落ちるべきなのに通る入力・診断にならない例外・コメントと実装の食い違い・使われない行です。行は 8576f161ae4、記録は npm の 22.2.7、「main」は新しい本家（74961c66242）で同じかどうか、「issue」は gh で探した結果です。A は第 1〜6 回、B は第 7〜11 回で見つけたものです。

> **🧪 DEMO — 食い違いと不具合を絞る**
>
> 29 件
>
> ▶ [このデモはサイトで動かせます](https://angular-deep-dive-cyan.vercel.app/chapter/anx-tests-issues)

gh の検索では、この表のどの行にも、同じ内容の開いた issue と PR は見つかりませんでした（検索語は「animate.leave legacy animations」「has no selector, please add it」「ModuleWithProviders intersection」「emitDeclarationOnly spread」「relativeContextFilePath」など）。閉じた issue があるのは A6 だけで、#26729（同じイベントの @HostListener を 2 つ書くと 1 つだけ残る）は 2026-01-08 に Not planned で閉じられています。

行を並べると、同じ形が 2 つの側から見つかっています。**手元の名前で比べる**検査は、@Input とクエリの組み合わせ（A8）と @Service の衝突（B9）の 2 か所で、別名の import で誤ります。ほかの検査は `isAngularDecorator` で import 元を見ています。**local のコンパイルで式を文字列で比べる** encapsulation の判定は、変数経由（A2）と別名の import（B15）の 2 つの書き方で、診断なしに Emulated に落ちます。重いものから並べると、診断にならずに emit が例外で止まる B8（`static ɵprov`）、出力が静かに変わる A1・A2・B15、ほかの診断を消す B5（NG2004 の throw）です。

## 聞かれそうな質問

**Q. handler を直したら、どの target を走らせればいいですか？**

まずその handler のディレクトリの `test:test`（数秒）、次に `//packages/compiler-cli/test/ngtsc:ngtsc` を `--test_arg=--filter=` で絞ったものです。出力の形を変えたなら絞らずに全部（手元で約 40 秒、6754 件）を走らせます。単体テストはディレクティブと NgModule の resolve や compilePartial・compileLocal を呼ばないので、その出力の変化は結合テストでしか捕まりません。

**Q. filter を付けた bazel test が PASSED なのに、何も走っていないことはありますか？**

あります。当たる spec が 0 件でも PASSED です。各 shard の「Ran N of M specs」の N を足して、選んだ it の数 × 4 になっているかを確かめます（2 節）。

**Q. spec の行（3 節）を見れば、その約束がどこまで守られるか分かりますか？**

書いてある形の分だけです。NG2027 は属性の形（322 行目）、NG2004 は最初の診断の文（2815 行目）、NG11003 は三項演算子（274 行目）だけで、隣の形（イベント・同時の診断・スプレッド）は試していません。

**Q. このシリーズの食い違いのうち、main で直っているものはありますか？**

ありませんでした。8576f161ae4 から main（74961c66242）までに annotations で変わったのは、class metadata の型の印（c92ed082ea2。タグ v22.2.7 では 18edb1b0bec）・生成する関数の戻り値の型（cda89626e89。同じく 0ecaf8e7ab8）・.d.ts の親クラスの読み方（a614bd23cd9）・indexer の移動（089884487b5）の 4 つで、表の行には触れていません。

## 読み終えて

- annotations の単体テストは 5 つの target で主に detect と analyze を試し、resolve と compile\* の多くは test/ngtsc の結合テストが出力の比べで固める
- 単体テストの件数は it × 4（偽のファイルシステム）、結合テストは 4 つの shard の合計 6754 件で、手元ではすべて通った
- 見つかった食い違いの多くは、spec の隣の形（イベントの束縛・同時の診断・スプレッド・別名）が試されていないところにある
- 開いた issue のうち #48089 は、22.2.7 では NG1010 ではなく readonly の型の問題として残っている

---

← 前: [handler が共有する道具と診断：common/src](11-anx-common-tools.md)  
次: [TemplateTypeCheckerImpl の状態：shim・ファイルの記録・前の結果の引き継ぎ](../tcx/01-tcx-checker-state.md) →
