[目次](../README.md) › [マイグレーションの読み残し：standalone・制御フロー・inject・signal の移行を行で埋める](README.md) › 第 12 回 / 全 12 回

# spec と issue を読む：移行を固めているもの

> 各移行の spec（packages/core/schematics/test）が、このシリーズで読んだ約束をどこで固めているか、手元での走らせ方と結果、関係する issue の表と、このシリーズで見つけた食い違い。

angular/angular · 読了 約 10 分 · 基礎 · [サイトで読む（デモが動きます）](https://angular-deep-dive-cyan.vercel.app/chapter/migx-tests-issues)

---

この章で分かること: このシリーズで読んだ 8 つの移行（standalone・制御フロー・inject・signal input・ngClass と ngStyle・CommonModule・クエリと output・model-output）の spec がどこにあり、bazel でどう走らせ、手元で何件通ったか。spec が固めている約束と固めていない入力、関係する issue、そして第 1〜11 回の記録で見つけた食い違いと不具合を 1 つの表にまとめます。

読む対象は `packages/core/schematics/test/*_spec.ts` と、移行のディレクトリの中にある spec（`ngclass_to_class_migration_spec.ts`・`migration.spec.ts`・`output-migration.spec.ts`）、signal input のゴールデンテスト（`golden.txt`）です。spec の書き方（`SchematicTestRunner` と `runTsurgeMigration`、ゴールデンの作り直し）は[マイグレーションのテストの章](../mig/19-mig-testing.md)、前のシリーズの issue の読み方は[issue と PR の章](../mig/20-mig-issues.md)にあります。

1. [1. standalone への移行の入口](01-migx-standalone-modes.md)
2. [2. 宣言を standalone にする](02-migx-to-standalone.md)
3. [3. 要らなくなった NgModule を消す](03-migx-prune-modules.md)
4. [4. bootstrapApplication に切り替える](04-migx-standalone-bootstrap.md)
5. [5. 制御フローへの移行の解析](05-migx-control-flow-parse.md)
6. [6. @if・@for・@switch を書く](06-migx-control-flow-blocks.md)
7. [7. inject() への移行の分析](07-migx-inject-analysis.md)
8. [8. inject() への移行の書き換え](08-migx-inject-rewrite.md)
9. [9. signal input への移行の内側](09-migx-signal-input-internals.md)
10. [10. ngClass と ngStyle](10-migx-ngclass-ngstyle.md)
11. [11. クエリと output の移行の残り](11-migx-queries-outputs.md)
12. **12. spec と issue**（この章）

## 1. spec の地図：2 つの置き場

移行の spec は 2 か所に分かれています。古くからの移行（Tree と ChangeTracker の形）と schematic の入口の spec は `packages/core/schematics/test/` にまとまり、1 つの target（`//packages/core/schematics/test:test`、16 の shard）で走ります。Tsurge の形の新しい移行は、移行のディレクトリの中に spec と自分の target を持ちます。

| 移行 | spec | target | 件数 | 章 |
| --- | --- | --- | --- | --- |
| standalone | `test/standalone_migration_spec.ts` | `test:test` | 117 | 1〜4 |
| 制御フロー | `test/control_flow_migration_spec.ts`（ng update と ng generate の 2 つの describe） | `test:test` | 168 | 5・6 |
| inject | `test/inject_migration_spec.ts` | `test:test` | 85 | 7・8 |
| signal input | `migrations/signal-migration/test/golden-test/` と `golden.txt`・`golden_best_effort.txt`、`migration_spec.ts`、`test/signal_input_migration_spec.ts` | `signal-migration/test:test`・`:test_best_effort`・`:test_jasmine`、`test:test` | ゴールデン 2・2・4 | 9 |
| ngClass | `ng-generate/ngclass-to-class-migration/ngclass_to_class_migration_spec.ts` | 同じディレクトリの `:test` | 47 | 10 |
| ngStyle・CommonModule | `test/ngstyle_to_style_migration_spec.ts`・`test/common_to_standalone_migration_spec.ts` | `test:test` | 19・46 | 10 |
| signal クエリ | `migrations/signal-queries-migration/migration.spec.ts`、`test/queries_migration_spec.ts` | 同じディレクトリの `:test`、`test:test` | 75・3 | 11 |
| output | `migrations/output-migration/output-migration.spec.ts`、`test/output_migration_spec.ts` | 同じディレクトリの `:test`、`test:test` | 36・1 | 11 |
| model-output | `migrations/model-output/migration.spec.ts` | 同じディレクトリの `:test` | 8 | 11 |

件数は「Ran N of … specs」の合計で、`it(` の数と違うことがあります。inject の spec は `it` が 82 個で、63 行目の `forEach` が 1 つを 4 つにして 85。クエリの `migration.spec.ts` は `it` が 38 個で、`declaration test cases` の `for` で 75 になります。standalone の spec は、テンプレートの文字列の中に spec のファイルの中身を書いている `it(` もあるので、grep の数（143）より実行の数（117）が少なくなります。

## 2. 走らせ方と結果

📄 `走らせたコマンドと結果（第 1〜11 回のまとめ）`

```
$ cd ~/angular-research/angular   # 8576f161ae4、読むだけ
$ pnpm bazel test //packages/core/schematics/test:test --nocache_test_results --test_output=all "--test_arg=--filter=<describe の名前>"
  standalone migration                         117 specs, 0 failures（16 shard の合計）
  control flow migration                       168 specs, 0 failures
  ^inject migration                             85 specs, 0 failures
  ^(NgStyle migration|Common → standalone…)     65 specs, 0 failures
  ^(signal input|signal queries|output|combined signals) migration   10 specs, 0 failures
$ pnpm bazel test //packages/core/schematics/ng-generate/ngclass-to-class-migration:test        47 specs
$ pnpm bazel test //packages/core/schematics/migrations/signal-migration/test:test_jasmine       2 specs
$ pnpm bazel test //packages/core/schematics/migrations/signal-migration/test:test \
                  //packages/core/schematics/migrations/signal-migration/test:test_best_effort  PASSED（ゴールデン 2 つ）
$ pnpm bazel test //packages/core/schematics/migrations/signal-queries-migration:test             75 specs
$ pnpm bazel test //packages/core/schematics/migrations/output-migration:test                     36 specs
$ pnpm bazel test //packages/core/schematics/migrations/model-output:test                          8 specs
（どれも 0 failures。2026-12-01）
```

`test:test` を describe の名前で絞るとき、`--test_arg=--filter=…` は 16 の shard のそれぞれに渡り、当たる spec が 0 件の shard も PASSED になります。絞った結果は各 shard の「N specs」を足して確かめます。名前の前に `^` を付けたのは、`signal input migration` のように 2 つのファイルで同じ describe の名前がある場合や、`NgStyle migration bestEffortMode option` のように前方が一致する別の describe を意図して入れる・外すためです。signal input のゴールデンテストは jasmine ではなく、移行の bin を tsconfig に走らせて `golden.txt` と比べる `integration_test` なので、件数ではなく PASSED だけが出ます。

## 3. spec が固めている約束と、固めていない入力

このシリーズの記録で壊れた入力の多くは、隣に spec があるのに、その形だけが無いものでした。spec の行を 5 つ並べます。

📄 `angular/packages/core/schematics/test/inject_migration_spec.ts` L1524–1541 （▶ の行: 1524, 1531, 1539）

```ts
1524 ▶   it('should not migrate class that has un-injectable parameters', async () => {
1525 │     const initialText = [
1526 │       `import { Directive, Inject } from '@angular/core';`,
1527 │       `import { FOO_TOKEN, Foo } from 'foo';`,
1528 │       ``,
1529 │       `@Directive()`,
1530 │       `class MyDir {`,
1531 ▶       `  constructor(readonly injectable: Foo, private notInjectable: string) {}`,
1532 │       `}`,
1533 │     ].join('\n');
1534 │ 
1535 │     writeFile('/dir.ts', initialText);
1536 │ 
1537 │     await runMigration();
1538 │ 
1539 ▶     expect(tree.readContent('/dir.ts')).toBe(initialText);
1540 │   });
1541 │ 
```

「注入できない引数があれば移さない」の spec は `string` の 1 件（1531 行目）だけで、[第 7 回](07-migx-inject-analysis.md)の `boolean`・`null` の穴（B1）はここでは見えません。

📄 `angular/packages/core/schematics/test/inject_migration_spec.ts` L2790–2829 （▶ の行: 2790, 2799–2800, 2806, 2824–2825）

```ts
2790 ▶     it('should leave combined the members in their declaration order if at least one of them refers to a class member not part of the migration', async () => {
2791 │       writeFile(
2792 │         '/dir.ts',
2793 │         [
2794 │           `import { Directive, Injector } from '@angular/core';`,
2795 │           `import { Service } from './service';`,
2796 │           ``,
2797 │           `@Directive()`,
2798 │           `export class MyDir {`,
2799 ▶           `  private serviceId: string;`,
2800 ▶           `  private service: Service;`,
2801 │           `  readonly name = 'Frodo';`,
2802 │           `  private optionalProp?: number;`,
2803 │           ``,
2804 │           `  constructor(protected injector: Injector) {`,
2805 │           `    this.service = this.injector.get(Injector);`,
2806 ▶           `    this.serviceId = this.service.getId(this.name.toUpperCase());`,
2807 │           `  }`,
2808 │           `}`,
2809 │         ].join('\n'),
2810 │       );
2811 │ 
2812 │       await runInternalMigration();
2813 │ 
2814 │       expect(tree.readContent('/dir.ts').split('\n')).toEqual([
2815 │         `import { Directive, Injector, inject } from '@angular/core';`,
2816 │         `import { Service } from './service';`,
2817 │         ``,
2818 │         `@Directive()`,
2819 │         `export class MyDir {`,
2820 │         `  private optionalProp?: number;`,
2821 │         ``,
2822 │         `  protected injector = inject(Injector);`,
2823 │         ``,
2824 ▶         `  private serviceId: string = this.service.getId(this.name.toUpperCase());`,
2825 ▶         `  private service: Service = this.injector.get(Injector);`,
2826 │         `  readonly name = 'Frodo';`,
2827 │         `}`,
2828 │       ]);
2829 │     });
```

内部向けの option の spec です。入力の 2806 行目は `service` を先に代入してから読みますが、期待値の 2824 行目の `serviceId` の初期化子は、2825 行目でまだ初期化されていない `service` を読みます。spec はこの並びを「宣言の順のまま」として固めていて、[第 7 回](07-migx-inject-analysis.md)の 6 節の B3 と同じ形です。

📄 `angular/packages/core/schematics/migrations/signal-migration/test/golden.txt` L747–756 （▶ の行: 751, 755）

```
747 │ @@@@@@ input_function_that_reference_this.ts @@@@@@
748 │ 
749 │ // tslint:disable
750 │ 
751 ▶ import {input} from '@angular/core';
752 │ 
753 │ export class TestComponent {
754 │   readonly fnDisplay = input((item: any) => item);
755 ▶   @Input() fnEquals = (a: any, b: any) => this.fnDisplay()(a) === this.fnDisplay()(b);
756 │ }
```

signal input のゴールデンテストの期待値です。751 行目の import に `Input` が無いのに、755 行目に `@Input()` が残っています。ゴールデンテストは文字列を比べるだけで、書き換え後のファイルを型検査しないので、この形が期待値になっています（[第 9 回](09-migx-signal-input-internals.md)の 5 節、B11）。

📄 `angular/packages/core/schematics/migrations/signal-queries-migration/migration.spec.ts` L497–524 （▶ の行: 497, 507–508, 511, 519–520, 523）

```ts
497 ▶   it('should not remove imports when partially migrating', async () => {
498 │     const {fs} = await runTsurgeMigration(new SignalQueriesMigration(), [
499 │       {
500 │         name: absoluteFrom('/app.component.ts'),
501 │         isProgramRootFile: true,
502 │         contents: `
503 │           import {ViewChild, ElementRef, Directive} from '@angular/core';
504 │ 
505 │           @Directive()
506 │           class MyComp {
507 ▶             @ViewChild('labelRef') label?: ElementRef;
508 ▶             @ViewChild('labelRef2') label2?: ElementRef;
509 │ 
510 │             click() {
511 ▶               this.label2 = undefined;
512 │             }
513 │           }
514 │         `,
515 │       },
516 │     ]);
517 │ 
518 │     const actual = fs.readFile(absoluteFrom('/app.component.ts'));
519 ▶     expect(actual).toContain(
520 ▶       `import {ViewChild, ElementRef, Directive, viewChild} from '@angular/core';`,
521 │     );
522 │     expect(actual).toContain(`label = viewChild<ElementRef>('labelRef')`);
523 ▶     expect(actual).toContain(`@ViewChild('labelRef2') label2?: ElementRef;`);
524 │   });
```

クエリの移行の「一部だけ移したら import を残す」の spec です。残るクエリが「移せない理由のあるクエリ」（511 行目の書き込み）なので通ります。[第 11 回](11-migx-queries-outputs.md)の B20 は、残るクエリが「メタデータを読めずクエリと数えられないもの」の場合で、この形は spec にありません。

📄 `angular/packages/core/schematics/ng-generate/ngclass-to-class-migration/ngclass_to_class_migration_spec.ts` L902–921 （▶ の行: 902, 911, 920）

```ts
902 ▶     it('should not migrate string literal class list', async () => {
903 │       writeFile(
904 │         '/app.component.ts',
905 │         `
906 │         import {Component} from '@angular/core';
907 │         import {NgClass} from '@angular/common';
908 │         @Component({
909 │         imports: [NgClass],
910 │         template: \`
911 ▶           <div [ngClass]="'class1 class2'"></div>
912 │         \` })
913 │         export class Cmp {}
914 │       `,
915 │       );
916 │ 
917 │       await runMigration();
918 │ 
919 │       const content = tree.readContent('/app.component.ts');
920 ▶       expect(content).toContain(`<div [ngClass]="'class1 class2'"></div>`);
921 │     });
```

8576f161ae4 の spec は「文字列の \[ngClass\] は移さない」を固めていますが、npm の 22.2.7 の bundle は `[class]="'class1 class2'"` に移します（[第 10 回](10-migx-ngclass-ngstyle.md)、B18）。22.2.7 の bundle が新しい本家の 9ab611de284 と同じ変更を含み、新しい本家ではこの it も書き換わっています。

## 4. 開いている issue と、閉じた issue のうちこのシリーズの行に関係するもの

データは angular/angular の label「area: migrations」で開いている 5 件（2026-12-01 取得）と、gh で「inject migration」「signal input migration」「output migration」「ngClass migration」などを検索して読んだ閉じたものです（読むだけ）。

| issue | 状態 | 内容 | このシリーズの行 |
| --- | --- | --- | --- |
| #71147 | open（2026-10-02） | signal クエリと ngstyle-to-style の移行が 2 回走り、import とメンバーが重なる（22.2.1） | 複数の tsconfig にまたがるファイルの合流（第 11 回の 2 節の combine） |
| #62788 | open（2025-07-24） | standalone の移行が長い間何も出さない | 第 1 回の入口（tsconfig ごとの段） |
| #60899 | open（2025-04-17） | 制御フローの移行のあと i18n が実行時に壊れる | 第 5・6 回 |
| #56037 | open（2024-05-23） | 制御フローの移行のあと ng-content の投影が効かない | 第 6 回 |
| #49193 | open（2023-02-24） | standalone の移行がいろいろな場合に失敗する | 第 2〜4 回 |
| #64112 | closed（2025-09-29） | this を使う初期値の入力で、移行後のビルドが落ちる | 31bc9e41116。宣言だけ移さない修正で、参照と import が残る（B11） |
| #63541 | closed（2025-09-18） | 型の無い transform の入力 | 07b4c12984b。同じファイルに別の入力があると import が消える（B12） |
| #62626 | closed（2025-09-02） | inject の移行が分割代入の依存を正しく移さない | 06f4fd44563。super に渡す形と配列の形が残る（B6・B7） |
| #61982 | closed（2025-06-11） | inject の移行がコンパイルできないコードを作る（文字列のトークン） | 4040a6ba5d7（[inject() の章](../mig/13-mig-inject.md)） |
| #66074・#62866 | closed | inject の移行の path がマルチプロジェクトで効かない・ファイルを渡すと移らない | a73b4b7c30a・b1514d512e0（第 8 回の 1 節） |
| #69844 | closed（2026-07-20） | ngclass-to-class が移せない \[ngClass\] を残したまま NgClass の import を消す | ngclass の側だけ直り、ngstyle の側は残る（第 10 回の 4 節） |
| #66053 | closed（2026-01-12） | signal input・output・クエリの移行が FatalDiagnosticError で止まる（primeng） | 第 9 回の 1 節・第 11 回の 2 節の「読めないもの」の扱い |
| #62865 | closed | prune-modules で残るべき NgModule が消える | A3（ファイル名の順で再発） |
| #56030 | closed（2024-05-29） | 星の無い ngSwitchCase | A8（空の値だけ直った） |

この表の B1〜B23 と A1〜A13 のうち、既存の issue があるのは「閉じた issue の修正の残り」の形のもの（A3・A8・B6・B11・B12）だけで、それ以外は gh の検索で当たるものがありませんでした（検索語は「inject migration boolean」「flow container」「hydrate when migration」など）。

## 5. このシリーズで見つけたもの（食い違いと不具合）

第 1〜11 回の記録で確かめた、壊れる入力・意味が変わる書き換え・コメントと実装の食い違いです。行は 8576f161ae4、「main」は新しい本家（74961c66242）で直っているか、「issue」は gh で探した結果です。種類は、書き換えの結果がコンパイルできない・置き換えが起きないものを「不具合」、移行が例外で止まるものを「止まる」、コンパイルは通るが動きが変わるものを「意味が変わる」、読み手が誤るコメントや通らない行を「食い違い」、害の小さい実装の形を「癖」にしました。A は第 1〜6 回、B は第 7〜11 回で見つけたものです。B1・B2・B5・B9・B10 は、npm の 22.2.7 の bundle の写しに修正を当てて、記録の入力が直り、spec の同じ形の入力が変わらないことを確かめています（各章の「テストと直し方」）。

> **🧪 DEMO — 食い違いと不具合を絞る**
>
> ▶ [このデモはサイトで動かせます](https://angular-deep-dive-cyan.vercel.app/chapter/migx-tests-issues)

> [!NOTE]
> **ポイント**
>
> 第 9・11 回の B11・B12・B20 は同じ形です。移行が「入力・クエリではない」または「宣言だけ移さない」と後から判断したものは、「このファイルのものは全部移した」という import の片付けの数に入らず、隣のものが移ると `Input`・`ViewChild` の import だけが消えます。閉じた issue の修正（#64112・#63541）は宣言の側だけを直していて、import の片付けとログの数は元のままです。

## 聞かれそうな質問

**Q. inject の移行の spec だけを走らせるには？**

`pnpm bazel test //packages/core/schematics/test:test --test_arg=--filter=^inject migration `（末尾の空白まで含めて引用符で囲む）です。16 の shard の「N specs」を足すと 85 になります。

**Q. signal input のゴールデンテストが通っているのに、書き換え後のファイルがコンパイルできないことはある？**

あります。ゴールデンテストは文字列を比べるだけで、golden.txt の 751・755 行目のように、`Input` の import が無いのに `@Input()` が残る形が期待値になっています。

**Q. このシリーズで見つけたもののうち、移行が例外で止まるものは？**

A6（NgModule の循環で RangeError）と B9（届かない行で入力を読むと「Expected a flow container to exist.」）です。どちらもその tsconfig のファイルは 1 つも書き換わりません。

**Q. 記録の 22.2.7 と、引用した 8576f161ae4 で振る舞いが違うところは？**

ngclass-to-class（9ab611de284 と同じ変更）と output-migration の ID の作り方（baa916d129d と同じ変更）の 2 か所です。ほかの移行は、関数ごとに比べて同じでした。

## 読み終えて

- 古い形の移行の spec は `test/` の 1 つの target に、Tsurge の形の移行は自分のディレクトリの target に置かれています。
- 絞り込みは shard ごとに効くので、件数は「N specs」を足して確かめます。
- 壊れる入力の多くは、隣に spec があるのにその形だけが無いもので、ゴールデンテストは型検査をしません。
- 見つけたものは A13 件・B23 件で、既存の issue があるのは閉じた issue の修正の残りの 5 件だけでした。

---

← 前: [クエリと output の移行の残り：signal-queries・output・model-output](11-migx-queries-outputs.md)  
次: [@Component を読む：ComponentDecoratorHandler.analyze](../anx/01-anx-component-analyze.md) →
