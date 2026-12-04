[目次](../README.md) › [コードを書き出す側の読み残し：translator・import の管理・JIT 向けの変換を行で埋める](README.md) › 第 12 回 / 全 12 回

# spec と issue を読む：translator と JIT 向けの変換を固めているもの

> translator の spec（typescript\_ast\_factory\_spec・import\_manager\_spec）、transform の spec（downlevel\_decorators・initializer API・debugName の変換）と packages/compiler-cli/test/ngtsc の関係するテストが、このシリーズで読んだ約束をどこで固めているか、手元での走らせ方と結果、関係する issue の表と、このシリーズで見つけた食い違い。

angular/angular · 読了 約 10 分 · 基礎 · [サイトで読む（デモが動きます）](https://angular-deep-dive-cyan.vercel.app/chapter/trx-tests-issues)

---

この章で分かること：このシリーズで読んだ translator（出力 AST を TypeScript に直す側）と、周りの変換（Ivy の変換の残り・debugName・JIT 向けの 2 つの変換）の約束を、どの spec がどこで固めているか、手元で走らせた結果、固めていない入力、関係する issue、そして第 1〜11 回の記録で見つけた食い違いと不具合の表です。

読む対象は packages/compiler-cli/src/ngtsc/translator/test・transform/test・transform/jit/test と、test/ngtsc の debug\_transform\_spec.ts・ngtsc\_spec.ts です。spec の走らせ方の一般は[ngtsc のテストを書く章](../ngtsc/19-ngtsc-test-env.md)にあります。

1. [1. 出力 AST を直す（1）文](01-trx-translator-statements.md)
2. [2. 出力 AST を直す（2）式](02-trx-translator-expressions.md)
3. [3. AstFactory の約束](03-trx-ast-factory.md)
4. [4. TypeScriptAstFactory](04-trx-typescript-factory.md)
5. [5. 型の翻訳](05-trx-type-translator.md)
6. [6. ImportManager](06-trx-import-manager.md)
7. [7. import の使い回しと変換](07-trx-import-reuse.md)
8. [8. Ivy の変換の読み残し](08-trx-ivy-transform-rest.md)
9. [9. signal の debugName](09-trx-signal-debug-name.md)
10. [10. JIT 向けのデコレーターの書き下し](10-trx-jit-downlevel.md)
11. [11. signal の input などの JIT 変換](11-trx-jit-initializer.md)
12. **12. spec と issue**（この章）

## 1. spec の地図

| 置き場 | bazel の target | 中身 | この系列の章 |
| --- | --- | --- | --- |
| translator/test（2 つの spec） | `//packages/compiler-cli/src/ngtsc/translator/test:test` | typescript\_ast\_factory\_spec.ts（59 の it。メソッドごとの describe）と import\_manager\_spec.ts（41 の it） | 第 1〜7 回 |
| transform/test | `//packages/compiler-cli/src/ngtsc/transform/test:test` | compilation\_spec.ts（9 の it × 4 つのファイルシステム）。TraitCompiler の compilation mode と export していないクラス | 第 8 回 |
| transform/jit/test（3 つの spec） | `//packages/compiler-cli/src/ngtsc/transform/jit/test:test` | downlevel\_decorators\_transform\_spec.ts（29）・initializer\_api\_transforms\_spec.ts（20）・signal\_queries\_metadata\_transform\_spec.ts（8） | 第 10・11 回 |
| test/ngtsc（結合） | `//packages/compiler-cli/test/ngtsc:ngtsc`（4 shard） | debug\_transform\_spec.ts（139 の it）、ngtsc\_spec.ts の `jit: true`・tsickle の it、incremental\_spec.ts の default import の it | 第 8・9・11 回 |

JIT 向けの 2 つの変換の spec は、どちらも普通の `ts.Program` の emit に変換を入れ、出力の文字を比べます。

📄 `angular/packages/compiler-cli/src/ngtsc/transform/jit/test/initializer_api_transforms_spec.ts` L41–79 （▶ の行: 43, 52, 60–61, 65, 69, 71, 74）

```ts
41 │     context.writeFile(TEST_FILE_INPUT, contents);
42 │ 
43 ▶     const program = ts.createProgram(
44 │       [TEST_FILE_INPUT],
45 │       {
46 │         module: ts.ModuleKind.ESNext,
47 │         lib: ['dom', 'es2022'],
48 │         target: ts.ScriptTarget.ES2022,
49 │         traceResolution: true,
50 │         experimentalDecorators: true,
51 │         paths: {
52 ▶           '@angular/core': ['./core.d.ts'],
53 │         },
54 │       },
55 │       host,
56 │     );
57 │ 
58 │     const testFile = program.getSourceFile(TEST_FILE_INPUT);
59 │     const typeChecker = program.getTypeChecker();
60 ▶     const reflectionHost = new TypeScriptReflectionHost(typeChecker);
61 ▶     const importTracker = new ImportedSymbolsTracker();
62 │     const transformers: ts.CustomTransformers = {
63 │       before: [
64 │         ...(customPreTransform ? [customPreTransform] : []),
65 ▶         getInitializerApiJitTransform(reflectionHost, importTracker, /* isCore */ false),
66 │       ],
67 │     };
68 │ 
69 ▶     if (postDownlevelDecoratorsTransform) {
70 │       transformers.before!.push(
71 ▶         getDownlevelDecoratorsTransform(
72 │           typeChecker,
73 │           reflectionHost,
74 ▶           [],
75 │           /* isCore */ false,
76 │           /* isClosureCompilerEnabled */ false,
77 │         ),
78 │       );
79 │     }
```

60〜61 行目で reflection host と import の記録係を作り、65 行目で initializer の変換だけを並べます。69〜78 行目は書き下しもつなぐ場合で、74 行目の診断の入れ物が `[]` です。[第 10 回](10-trx-jit-downlevel.md)の jit/src/index.ts:50 と同じく、書き下しの診断は捨てられます（downlevel\_decorators\_transform\_spec.ts の方は自分の配列を渡すので、622 行目の it が診断を確かめられる）。52 行目のとおり @angular/core は偽物の core.d.ts（beforeEach で Directive・Input・input・model の 4 つだけを宣言）で、`output`・`viewChild` は別の spec が自分の偽物を持ちます。

## 2. 走らせ方と結果

📄 `ターミナル（8576f161ae4 の作業木で実行）`

```
cd <作業木>
# 単体
pnpm bazel test //packages/compiler-cli/src/ngtsc/translator/test:test \
  //packages/compiler-cli/src/ngtsc/transform/test:test \
  //packages/compiler-cli/src/ngtsc/transform/jit/test:test \
  --nocache_test_results --test_output=all
# 結合（describe・it の名前で絞る）
pnpm bazel test //packages/compiler-cli/test/ngtsc:ngtsc --nocache_test_results --test_output=all \
  "--test_arg=--filter=Debug Info Typescript tranformation"
pnpm bazel test //packages/compiler-cli/test/ngtsc:ngtsc --nocache_test_results --test_output=all \
  "--test_arg=--filter=should run JIT transform|should preserve fileoverview comments|should retain default imports that have been converted into a value expression"
```

📄 `出力（抜粋。2026-12-04 に実行）`

```
//packages/compiler-cli/src/ngtsc/translator/test:test      100 specs, 0 failures
//packages/compiler-cli/src/ngtsc/transform/test:test        36 specs, 0 failures
//packages/compiler-cli/src/ngtsc/transform/jit/test:test    57 specs, 0 failures
Executed 3 out of 3 tests: 3 tests pass.

（Debug Info）shard 1〜4: Ran 139 of 6337 specs / 139 specs, 0 failures（合わせて 556 件）
（jit: true ほか）shard 1〜4: 3・4・4・5 specs, 0 failures（合わせて 16 件）
//packages/compiler-cli/test/ngtsc:ngtsc                     PASSED
```

単体の 3 つの target は 100・36・57 件で、すべて通りました。結合は describe の名前で絞り、debugName の 139 の it が 4 つのファイルシステムで 556 件、`jit: true`・tsickle・default import の 4 つの it が 16 件です。どれも通ります。ただし 3 節のとおり、通ることが「確かめている」ことを意味しない it があります。

## 3. spec が固めている約束と、固めていない入力

📄 `angular/packages/compiler-cli/test/ngtsc/ngtsc_spec.ts` L925–958 （▶ の行: 925, 929, 933, 939, 942, 948, 950, 952, 957）

```ts
925 ▶     it('should run JIT transform for components marked as `jit: true`', () => {
926 │       env.write(
927 │         'test.ts',
928 │         `
929 ▶         import {Component, input} from '@angular/core';
930 │ 
931 │         @Component({
932 │           template: '<non-existent />',
933 ▶           jit: true,
934 │         })
935 │         class MyTestComponent {
936 │           name = input('John');
937 │         }
938 │ 
939 ▶         @Component({
940 │           template: '',
941 │         })
942 ▶         class NonJitComponent {
943 │           nonJitInput = input(true);
944 │         }
945 │       `,
946 │       );
947 │ 
948 ▶       env.driveMain();
949 │ 
950 ▶       expect(trim(env.getContents('test.js'))).toContain(
951 │         trim(`
952 ▶         MyTestComponent.propDecorators = {
953 │           name: [{ type: i0.Input, args: [{ isSignal: true, alias: "name", required: false, transform: undefined },] }]
954 │         };
955 │       `),
956 │       );
957 ▶       expect(env.getContents('test.js')).not.toContain('NonJitComponent.propDecorators');
958 │     });
```

この it はまさに「`jit: true` のコンポーネントと普通のコンポーネントが同じファイル」です。950〜956 行目は `propDecorators` の文字があるか、957 行目は普通のコンポーネントに無いかだけを見て、.js の import は見ません。[第 11 回](11-trx-jit-initializer.md)で、作業木でここに「`import * as i0` が 1 つ」の期待を足すと `Expected 2 to be 1.` で落ちました。

📄 `angular/packages/compiler-cli/test/ngtsc/debug_transform_spec.ts` L1360–1388 （▶ の行: 1367, 1384–1386）

```ts
1360 │ 
1361 │           const jsContents = env.getContents('test.js');
1362 │           expect(cleanNewLines(jsContents)).toContain(
1363 │             `viewChild.required('foo', { ...(ngDevMode ? { debugName: "testViewChild" } : /* istanbul ignore next */ {}), read: ElementRef })`,
1364 │           );
1365 │         });
1366 │ 
1367 ▶         it('should tree-shake away debug info if in prod mode', () => async () => {
1368 │           env.write(
1369 │             'test.ts',
1370 │             `
1371 │             import {viewChild, Component} from '@angular/core';
1372 │ 
1373 │             @Component({
1374 │               template: ''
1375 │             })
1376 │             class MyComponent {
1377 │               testViewChild = viewChild.required('foo');
1378 │             }
1379 │           `,
1380 │           );
1381 │           env.driveMain();
1382 │ 
1383 │           const jsContents = env.getContents('test.js');
1384 ▶           const builtContent = (await esbuild.transform(jsContents, minifiedProdBuildOptions)).code;
1385 ▶           expect(builtContent).not.toContain('debugName');
1386 ▶           expect(cleanNewLines(builtContent)).toContain(`viewChild( "foo" )`);
1387 │         });
1388 │ 
```

1367 行目の it の本体は `() => async () => {…}` で、jasmine は外側の関数を呼ぶだけです（返った async 関数は呼ばれない）。1756 行目の contentChild の it も同じ形です。[第 9 回](09-trx-signal-debug-name.md)で `async () =>` に直すと、1386 行目の期待 `viewChild( "foo" )` が実際の `viewChild.required( "foo" )` と合わず落ちました。新しい本家（74961c66242）でも 1413・1802 行目に同じ形が残っています。

📄 `angular/packages/compiler-cli/src/ngtsc/transform/jit/test/downlevel_decorators_transform_spec.ts` L638–677 （▶ の行: 638, 665–669, 672）

```ts
638 ▶   it('should not capture constructor parameter types when not resolving to a value', () => {
639 │     context.writeFile(
640 │       '/external.ts',
641 │       `
642 │        export interface IState {}
643 │        export type IOverlay = {hello: true}&IState;
644 │        export default interface {
645 │          hello: false;
646 │        }
647 │        export const enum KeyCodes {A, B}
648 │      `,
649 │     );
650 │     const {output} = transform(`
651 │        import {Directive, Inject} from '@angular/core';
652 │        import * as angular from './external';
653 │        import {IOverlay, KeyCodes} from './external';
654 │        import TypeFromDefaultImport from './external';
655 │ 
656 │        @Directive()
657 │        export class MyDir {
658 │          constructor(@Inject('$state') param: angular.IState,
659 │                      @Inject('$overlay') other: IOverlay,
660 │                      @Inject('$default') fromDefaultImport: TypeFromDefaultImport,
661 │                      @Inject('$keyCodes') keyCodes: KeyCodes) {}
662 │        }
663 │      `);
664 │ 
665 ▶     expect(diagnostics.length).toBe(0);
666 ▶     expect(output).not.toContain('external');
667 ▶     expect(output).toContain(dedent`
668 ▶        MyDir.ctorParameters = () => [
669 ▶          { type: undefined, decorators: [{ type: core_1.Inject, args: ['$state',] }] },
670 │          { type: undefined, decorators: [{ type: core_1.Inject, args: ['$overlay',] }] },
671 │          { type: undefined, decorators: [{ type: core_1.Inject, args: ['$default',] }] },
672 ▶          { type: undefined, decorators: [{ type: core_1.Inject, args: ['$keyCodes',] }] }
673 │        ];
674 │        exports.MyDir = MyDir = tslib_1.__decorate([
675 │         (0, core_1.Directive)()
676 │        ], MyDir);
677 │      `);
```

値にならない型（interface・型の別名・default export の interface・const enum）は、どれも `type: undefined` と import が消えること（666 行目）を確かめます。ところが「型だけの import のクラス」の it は無く、[第 10 回](10-trx-jit-downlevel.md)の ReferenceError はここで落ちません。第 10 回で作業木に it を 1 つ足し、直す前に落ち、直した後に通ることを確かめました。

| 固めていない入力 | 足すならどの spec | 章 |
| --- | --- | --- |
| transform 関数の引数が import('…') の型・別のファイルの typeof の型（.d.ts の書き出し） | test/ngtsc の input transforms の it（.d.ts を確かめる） | 5 |
| 1 つの ImportManager を 2 つのファイルに使う・副作用だけの import の単引用符 | translator/test/import\_manager\_spec.ts | 6 |
| ExpressionTranslatorVisitor・TypeTranslatorVisitor・TypeEmitter を単独で確かめる | translator/test に translator\_spec.ts・type\_emitter\_spec.ts を作る | 1〜5 |
| ImportManager を 2 つ使って同じファイルに名前空間を頼む | translator/test/import\_manager\_spec.ts | 7・11 |
| 同じモジュールの import が 2 つあるとき、どちらに足すか | import\_manager\_spec.ts | 7 |
| trait の状態の移り方の検査（trait.ts:255〜262） | transform/test に trait\_spec.ts を作る | 8 |
| target ES5 の $localize（getLocalizeCompileTarget の設定が届くか） | test/ngtsc の i18n の it | 8 |
| 別名・名前空間の import の signal、入れ子の signal、jit: true の input の debugName | test/ngtsc/debug\_transform\_spec.ts | 9 |
| import type・{type X} の型のコンストラクタ引数 | transform/jit/test/downlevel\_decorators\_transform\_spec.ts | 10 |
| 計算されたプロパティ名と普通の名前のメンバーが混ざるクラス | downlevel\_decorators\_transform\_spec.ts（JIT の入口から） | 10 |
| jit: true と普通のクラスが同じファイルのときの import の数 | test/ngtsc/ngtsc\_spec.ts:925 の it | 11 |

## 4. issue と PR：このシリーズの行に関係するもの

手元の一覧（2026-12-02 に取った label「area: compiler」の開いている 101 件）から選び、gh の検索（読むだけ）で閉じた issue とマージ済みの PR を足しました。

| 番号 | 状態 | 中身 | このシリーズの行 |
| --- | --- | --- | --- |
| #51672・#51499 | 閉 | input の transform の型を .d.ts に書く問題（リテラルの型など） | type\_emitter.ts と shared.ts の assertEmittableInputType（第 5 回、0c7accf92dd） |
| #43485 | 開 | テンプレートの式を普通の TypeScript の式にしたい（演算子のまとめ） | api/ast\_factory.ts の演算子の表（第 3 回。main の ead4f0f56d7 が ++・-- を足した） |
| microsoft/TypeScript#35374 | 閉 | テンプレートリテラルの頭と中と尾の作り方の不具合 | typescript\_ast\_factory.ts:499〜508 の回避策のコメント（第 4 回） |
| #57237 | 開 | ファイル 1 つの Program で、コンストラクタの引数の書き下しを動かしたい（jest-preset-angular） | downlevel\_decorators\_transform.ts の entityNameToExpression は型チェッカーで記号をたどる（第 10 回） |
| #66319 | 開 | signal forms などの内部の signal に、もっとよい既定の debugName を | implicit\_signal\_debug\_name\_transform.ts は 3 つの形の代入先の名前だけを使う（第 9 回） |
| #43271 | 開 | Ivy のライブラリのビルドで、足される import のパスを選びたい | ImportManager の rewriter（第 7 回の表、ImportManagerConfig） |
| #70886 | 閉 | afterRenderEffect に debugName を | 846c73d52be（PR #70915）が 224〜237 行目の表に足した。22.2.7 に入っている（第 9 回） |
| PR #71474 | 閉（コミット 48b7e2ec868） | JIT の signalInputsTransform が名前の AST を保ち、transform: undefined を出さない | input\_function.ts:94・59〜62（第 9・11 回） |
| PR #72169 | マージ（c69da300800、2026-11-23） | プロパティ名を import の名前のぶつかりとみなさない | check\_unique\_identifier\_name.ts:41〜47（第 7 回） |
| #59837 | 閉 | ts.transform だけで変換すると落ちる（emit resolver が無い） | 973033abd2d。import\_typescript\_transform.ts:40・patch\_alias\_reference\_resolution.ts（第 7 回） |
| #40276 | 閉 | 書き下しで RangeError（emit resolver を何度も包む） | patch\_alias\_reference\_resolution.ts:97〜103 の「すでに包んであれば同じ集合を返す」（第 7・10 回） |
| #38513 | 閉 | JIT で @Inject と enum のコンストラクタ引数が実行時に落ちる | downlevel\_decorators\_transform.ts:251 の ConstEnumExcludes（e7da4040d64、第 10 回） |

「jit: true」「debugName」「downlevel」「propDecorators」「import type constructor JIT」などで検索した範囲では、5 節の表の B1（i0 の重複）・B2（型だけの import）・B3（計算されたプロパティ名）・B4（空回りの it）・B5（別名の import）と同じ内容の issue と PR は見つかりませんでした。「Unable to emit import type」「ngAcceptInputType typeof」「transform import type declaration」などで検索した範囲では、A1（transform の型の import('…')）・A2（typeof）・A3（名前空間の使い回しがファイルをまたぐ）も同じです。

## 5. このシリーズで見つけたもの（食い違いと不具合）

第 1〜11 回の記録で確かめた、通るべきなのに落ちる入力・落ちるべきなのに通る入力・コメントと実装の食い違い・版の違いです。行は 8576f161ae4、記録は npm の 22.2.7、「main」は新しい本家（74961c66242）で同じかどうかです。番号の A は第 1〜6 回、B は第 7〜11 回の記録から来ています。

> **🧪 DEMO — 食い違いと不具合を絞る**
>
> 29 件
>
> ▶ [このデモはサイトで動かせます](https://angular-deep-dive-cyan.vercel.app/chapter/trx-tests-issues)

第 1〜6 回の translator の側では、.d.ts に書けない型を analyze が素通りして emit で例外になる A1 と、typeof の型の import が抜けて壊れた .d.ts になる A2 が重く、どちらもライブラリの利用者に届きます。読む人のいない設定や道（A6 の Context.isStatement、A7 の createThrowStatement、A11 の入れ物）と、spec が直接見ていない訪問者（A13）も目立ちます。行を並べると、同じ形がいくつかの章から見つかっています。別々の変換が同じファイルを触るとき、それぞれが「元のソース」だけを見て判断する形は、i0 の重複（B1）と、jit: true の input の debugName（B7、本家で直った）です。TypeScript の消す判断と食い違う形は、型だけの import を値で参照する B2 です（使い回した import を emit resolver の上書きで残す仕掛けが、import type には効かない）。診断を捨てる・黙って諦める形は、計算されたプロパティ名の入力が消える B3 と、getText() の失敗を握りつぶす B7 です。重いものから並べると、.js が構文の誤りになる B1、JIT のテストで DI が ReferenceError になる B2、入力が黙って消える B3、確かめていない spec の B4 です。

## 聞かれそうな質問

**Q. JIT 向けの変換を直したら、どの target を走らせればよいですか。**

`//packages/compiler-cli/src/ngtsc/transform/jit/test:test` と、ngtsc の `jit: true` の道を通る結合の `//packages/compiler-cli/test/ngtsc:ngtsc`（`--test_arg=--filter=should run JIT transform`）です。

**Q. debugName の spec が単体ではなく結合にあるのはなぜですか。**

変換が型チェッカーで import をたどる（implicit\_signal\_debug\_name\_transform.ts:248〜293）ので本物のプログラムが要り、さらに esbuild で縮小して本番で消えることまで確かめるからです（debug\_transform\_spec.ts の 2 つの esbuild の設定）。

**Q. 「通る」spec が確かめていないことは、どう見つけますか。**

この系列では、記録で見つけた入力を it の形にして作業木で足し、落ちることを確かめました（第 9・10・11 回）。逆に、it の本体を直すと落ちる 1367・1756 行目のような空回りもあります。

**Q. 記録の 22.2.7 とソースの 8576f161ae4 で振る舞いが違う箇所はどこですか。**

第 1〜6 回の範囲では、関数の戻り値の型（08bf93286d0）とオブジェクトのプロパティのコメント（18edb1b0bec）が 22.2.7 に入り 8576f161ae4 に無い（A14）。第 7〜11 回の範囲では、debugName の表の afterRenderEffect（846c73d52be、22.2.7 に入り 8576f161ae4 に無い）だけです。jit: true の input の名前（48b7e2ec868）と、プロパティ名を名前のぶつかりとみなさない直し（c69da300800）は 22.2.7 にもまだ入っていません。

## 読み終えて

- translator と JIT 向けの変換の単体の spec は、出力の**文字**を比べます。import の数や、実行時に読めるかは見ていません。
- 結合の spec は本物の ngtsc を通しますが、`jit: true` と普通のクラスが同じファイルにある it でも import は見ていません。
- debugName の spec の 2 つの it は本体が実行されておらず、直すと期待の文字の誤りで落ちます。
- 第 1〜6 回の範囲で重いのは @Input の transform の型の 2 つ（A1・A2）で、import('…') の型と typeof が analyze を素通りし、emit の例外か、import の無い .d.ts になります。
- 見つけたもののうち、i0 の重複・型だけの import・計算されたプロパティ名の入力の消失・別名の import の debugName は、新しい本家でも同じです。

---

← 前: [signal の input・model・output・query を JIT で動かす変換](11-trx-jit-initializer.md)  
次: [{{ }} の命令：textInterpolate と interpolation1〜8](../inx/01-inx-interpolation.md) →
