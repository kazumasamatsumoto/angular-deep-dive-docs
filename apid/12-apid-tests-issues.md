[目次](../README.md) › [API ドキュメントの抽出：ngtsc/docs と angular.dev の api-gen を行で読む](README.md) › 第 12 回 / 全 12 回

# spec と issue を読む：抽出と描画を固めているもの

> packages/compiler-cli/test/ngtsc/doc\_extraction の 17 の spec と adev/shared-docs/pipeline/api-gen の spec が、このシリーズで読んだ約束をどこで固めているか、手元での走らせ方と結果、関係する issue の表と、このシリーズで見つけた食い違い。

angular/angular · 読了 約 10 分 · 基礎

---

この章で分かること：API ドキュメントの抽出と描画を固めている spec の置き場と数、手元で走らせた結果、関係する issue と PR、そして第 1〜11 回の記録で見つけた食い違いと不具合の一覧です。どこを直すとどの spec に it を足すことになるかを、表から引けるようにします。

読む対象は packages/compiler-cli/test/ngtsc/doc\_extraction の 17 の spec と env.ts、adev/shared-docs/pipeline/api-gen の 3 つの test フォルダの 7 つの spec です。

1. [1. getApiDocumentation と DocsExtractor](01-apid-extractor.md)
2. [2. DocEntry の型と JSDoc](02-apid-entities-jsdoc.md)
3. [3. クラスのメンバー](03-apid-members.md)
4. [4. クラス・ディレクティブ・パイプ](04-apid-class-directive.md)
5. [5. 関数と initializer API](05-apid-functions.md)
6. [6. 定数・enum・デコレーター](06-apid-constants-decorators.md)
7. [7. Bazel の抽出ルール](07-apid-bazel-extract.md)
8. [8. コード例の差し込み](08-apid-code-examples.md)
9. [9. API のマニフェスト](09-apid-manifest.md)
10. [10. HTML への描画](10-apid-rendering.md)
11. [11. 描画の変換](11-apid-transforms.md)
12. **12. spec と issue**（この章）

## 1. spec の地図：抽出（compiler-cli）

抽出の spec は全部 `//packages/compiler-cli/test/ngtsc:ngtsc` の 1 つの target に入っています。17 のファイルで it は 116 個です（8576f161ae4）。

| ファイル（doc\_extraction/） | describe | it | 章 |
| --- | --- | --- | --- |
| common\_doc\_extraction\_spec.ts | ngtsc common docs extraction | 1 | [第 1 回](01-apid-extractor.md) |
| doc\_extraction\_filtering\_spec.ts | ngtsc docs extraction filtering | 2 | [第 1 回](01-apid-extractor.md) |
| docs\_private\_spec.ts | ngtsc docs: @docsPrivate tag | 5 | [第 1 回](01-apid-extractor.md) |
| import\_extractor\_spec.ts | ngtsc function docs extraction（名前は関数の spec の写し） | 4 | [第 1 回](01-apid-extractor.md) |
| reexport\_docs\_extraction\_spec.ts | ngtsc re-export docs extraction | 4 | [第 1 回](01-apid-extractor.md) |
| jsdoc\_extraction\_spec.ts | ngtsc jsdoc extraction | 15 | [第 2 回](02-apid-entities-jsdoc.md) |
| class\_doc\_extraction\_spec.ts | ngtsc class docs extraction | 22 | [第 3 回](03-apid-members.md)・[第 4 回](04-apid-class-directive.md) |
| directive\_doc\_extraction\_spec.ts | ngtsc directive docs extraction | 15 | [第 4 回](04-apid-class-directive.md) |
| pipe\_doc\_extraction\_spec.ts | ngtsc pipe docs extraction | 2 | [第 4 回](04-apid-class-directive.md) |
| ng\_module\_doc\_extraction\_spec.ts | ngtsc NgModule docs extraction | 1 | [第 4 回](04-apid-class-directive.md) |
| interface\_doc\_extraction\_spec.ts | ngtsc interface docs extraction | 11 | [第 4 回](04-apid-class-directive.md) |
| function\_doc\_extraction\_spec.ts | ngtsc function docs extraction | 8 | [第 5 回](05-apid-functions.md) |
| initializer\_api\_extraction\_spec.ts | ngtsc initializer API docs extraction | 11 | [第 5 回](05-apid-functions.md) |
| constant\_doc\_extraction\_spec.ts | ngtsc constant docs extraction | 5 | [第 6 回](06-apid-constants-decorators.md) |
| enum\_doc\_extraction\_spec.ts | ngtsc enum docs extraction | 2 | [第 6 回](06-apid-constants-decorators.md) |
| type\_alias\_doc\_extraction\_spec.ts | ngtsc type alias docs extraction | 3 | [第 6 回](06-apid-constants-decorators.md) |
| decorator\_doc\_extraction\_spec.ts | ngtsc decorator docs extraction | 5 | [第 6 回](06-apid-constants-decorators.md) |

📄 `angular/packages/compiler-cli/test/ngtsc/doc_extraction/common_doc_extraction_spec.ts` L15–40 （▶ の行: 17, 20, 22–23, 27, 36–37）

```ts
15 │ const testFiles = loadStandardTestFiles({fakeCommon: true});
16 │ 
17 ▶ runInEachFileSystem(() => {
18 │   let env!: NgtscTestEnvironment;
19 │ 
20 ▶   describe('ngtsc common docs extraction', () => {
21 │     beforeEach(() => {
22 ▶       env = NgtscTestEnvironment.setup(testFiles);
23 ▶       env.tsconfig();
24 │     });
25 │ 
26 │     it('should not extract unexported statements', () => {
27 ▶       env.write(
28 │         'index.ts',
29 │         `
30 │         class UserProfile {}
31 │         function getUser() { }
32 │         const name = '';
33 │       `,
34 │       );
35 │ 
36 ▶       const docs: DocEntry[] = env.driveDocsExtraction('index.ts');
37 ▶       expect(docs.length).toBe(0);
38 │     });
39 │   });
40 │ });
```

- 17 行目：どの spec も `runInEachFileSystem` で包みます。1 つの it が 4 つのファイルシステム（OS/X・Windows・Unix・Native）で 1 回ずつ走ります（仕組みは[NgtscTestEnvironment と runInEachFileSystem の章](../ngtsc/19-ngtsc-test-env.md)）。
- 22〜23 行目：毎回、仮のファイルシステムに標準のファイルと tsconfig を置きます。
- 27・36 行目：入口のファイルを書き、`driveDocsExtraction` で Entry の配列を受け取ります。

📄 `angular/packages/compiler-cli/test/ngtsc/env.ts` L339–351 （▶ の行: 339, 342–343, 346, 350）

```ts
339 ▶   driveDocsExtraction(entryPoint: string): DocEntry[] {
340 │     const {rootNames, options} = readNgcCommandLineAndConfiguration(this.commandLineArgs);
341 │     const host = createCompilerHost({options});
342 ▶     const program = createProgram({rootNames, host, options});
343 ▶     return (program as NgtscProgram).getApiDocumentation(entryPoint, new Set()).entries;
344 │   }
345 │ 
346 ▶   driveDocsExtractionForSymbols(entryPoint: string): Map<string, string> {
347 │     const {rootNames, options} = readNgcCommandLineAndConfiguration(this.commandLineArgs);
348 │     const host = createCompilerHost({options});
349 │     const program = createProgram({rootNames, host, options});
350 ▶     return (program as NgtscProgram).getApiDocumentation(entryPoint, new Set()).symbols;
351 │   }
```

- 343・350 行目：`getApiDocumentation` の 2 つ目の引数（`privateModules`）はいつも空の集合です。[第 7 回](07-apid-bazel-extract.md)の `private_modules` を渡す spec はありません。
- 343 行目は Entry だけ、350 行目は symbols だけを返します。[第 8 回](08-apid-code-examples.md)の `interpolateCodeExamples` と extraction/index.mts の組み立ては、この 2 つの関数では通りません。

## 2. spec の地図：api-gen（adev）

| bazel の target | ファイル | it | 章 |
| --- | --- | --- | --- |
| `//adev/shared-docs/pipeline/api-gen/extraction/test:unit_tests` | interpolate\_code\_examples.spec.mts | 10 | [第 8 回](08-apid-code-examples.md) |
| `//adev/shared-docs/pipeline/api-gen/manifest/test:unit_tests` | manifest.spec.mts | 8 | [第 9 回](09-apid-manifest.md) |
| `//adev/shared-docs/pipeline/api-gen/rendering/test:unit_tests` | renderable.spec.mts | 3 | [第 10 回](10-apid-rendering.md) |
| cli.spec.mts | 2 | [第 10 回](10-apid-rendering.md) |   |
| marked.spec.mts | 3 | [第 10 回](10-apid-rendering.md) |   |
| transforms/jsdoc-transforms.spec.mts | 20 | [第 11 回](11-apid-transforms.md) |   |
| transforms/code-transforms.spec.mts | 13 | [第 11 回](11-apid-transforms.md) |   |

extraction/index.mts・extract\_api\_to\_json.bzl・render\_api\_to\_html.bzl・generate\_api\_manifest.bzl と、rendering の index.mts・member-transforms.mts には spec がありません。processing.mts（種類の振り分け）は renderable.spec.mts が呼びますが、振り分けの結果は確かめていません。これらは adev のビルド（`//adev/src/assets` の下の target）を作ったときに、はじめて通ります。

## 3. 走らせ方と結果

📄 `ターミナル（8576f161ae4 の作業木で実行）`

```
cd <作業木>   # 8576f161ae4、pnpm install 済み
# 抽出（compiler-cli）：describe の名前で doc_extraction の 17 ファイルに絞る
pnpm bazel test //packages/compiler-cli/test/ngtsc:ngtsc --jobs=2 --nocache_test_results \
  --test_output=all "--test_arg=--filter=extraction|docsPrivate"
# 同じものを shard なしで（合計を 1 回で数える）
pnpm bazel test //packages/compiler-cli/test/ngtsc:ngtsc --jobs=2 --nocache_test_results \
  --test_output=all --test_sharding_strategy=disabled "--test_arg=--filter=extraction|docsPrivate"
# api-gen（adev）
pnpm bazel test //adev/shared-docs/pipeline/api-gen/extraction/test:unit_tests \
  //adev/shared-docs/pipeline/api-gen/manifest/test:unit_tests \
  //adev/shared-docs/pipeline/api-gen/rendering/test:unit_tests \
  --nocache_test_results --test_output=all
```

📄 `出力（抜粋。2026-12-06 に実行）`

```
（shard 1〜4）Ran 116 of 6406 specs / 116 specs, 0 failures（4 回）
//packages/compiler-cli/test/ngtsc:ngtsc                                 PASSED in 2.8s
（shard なし）Ran 464 of 6754 specs / 464 specs, 0 failures
//packages/compiler-cli/test/ngtsc:ngtsc                                 PASSED in 3.0s

10 specs, 0 failures   （extraction）
8 specs, 0 failures    （manifest）
41 specs, 0 failures   （rendering）
Executed 3 out of 3 tests: 3 tests pass.
```

- 抽出の 116 の it は、4 つのファイルシステムで 464 回走ります。`ngtsc` の target は `shard_count = 4` なので、shard ごとに 116 回ずつに分かれました（shard を外すと 1 回で 464）。
- `--filter` は describe と it の名前の正規表現です。17 のファイルの describe はどれも「extraction」か「docsPrivate」を含みます。
- api-gen の 3 つの target は 59 の it（10・8・41）で、どれも通りました。
- spec の外の確かめとして、作業木で `//packages:docs_extracted_apis`（35 の JSON、1455 アクション）、`//adev/src/assets:docs_api_manifest`（48 パッケージ）、`//packages/core:core_docs`（268 の HTML）を作りました。どれも成功しました。

## 4. spec が固めていない入力

| 固めていない入力 | 足すならどの spec | 章 |
| --- | --- | --- |
| `privateModules` を渡した抽出 | import\_extractor\_spec.ts（env.ts に引数を足す） | 第 1・7 回 |
| symbols に公開の名前が 2 回入ること、extra\_entries の足し方 | extraction/index.mts には spec が無い（新しく作る） | 第 7 回 |
| 関数とデコレーターの型ごとの `{@example}`、region の無い書き方、無い region・無いファイルの例外 | interpolate\_code\_examples.spec.mts | 第 8 回 |
| 版の読み取り（spec の印の comment はどれも空）、隠す印、パッケージの並び、同じパッケージの同じ名前 | manifest.spec.mts | 第 9 回 |
| 種類ごとの振り分け、ファイル名、隠す印の Entry を落とすこと | renderable.spec.mts | 第 10 回 |
| 表に無い名前の `{@link}`、抽出が書く形の相対リンク、コードの行の文字、getter と setter のまとめ | jsdoc-transforms.spec.mts・code-transforms.spec.mts（member-transforms には spec が無い） | 第 11 回 |

第 1〜6 回の分（構築のシグネチャ、namespace、`@object-literal-as-enum` の計算した値など）は、5 節の表の「テスト不足」「テストの入力」と各章の「テストと直し方」にあります。

## 5. issue と PR：このシリーズの行に関係するもの

番号は angular/angular の issue と PR です（`gh` で読んだだけ。2026-12-06 の時点）。

| 番号 | 状態 | 中身 | このシリーズの行 |
| --- | --- | --- | --- |
| #72263 | open（2026-12-01） | SwRegistrationOptions が文書では interface、宣言は abstract class | 第 8 回（同じ API の例の差し込み）・第 4 回（クラスの Entry） |
| #70867 | PR merged（2026-09-22） | SwPush と SwRegistrationOptions の例を描く（afcda88384a） | 第 8 回：region のあとの改行で 79 行目の正規表現に当たらない例 |
| #70874 | PR merged（2026-09-22） | API のページの JSDoc の 3 つの描画の不具合（Compiler の AbstractComponentFactory ほか） | 第 11 回：表に無い名前の {@link} |
| #70901 | PR merged（2026-10-07） | 無いメンバーの見出しへのリンクを作らない（c863e002460） | 第 11 回：parseAtLink の 352 行目 |
| #70966 | PR merged（2026-09-28） | @see の絶対の URL で投げる（238236ecd39） | 第 11 回：getHtmlAdditionalLinks の 282 行目 |
| #70942 | PR merged（2026-09-25） | 1 つのメンバーに 1 枚のカード（多重定義のメソッドをまとめる。d3eaf9aab16） | 第 11 回：メンバーのカードの重なり（B18） |
| #69606 | PR merged（2026-07-06） | クラスのシグネチャの改行を取る | 第 11 回：appendPrefixAndSuffix の 510 行目の replaceAll |
| #71741・#71240 | PR merged（2026-11-10）・closed | ディレクティブのセレクターの別名のリンク | 第 4 回（A22） |
| #57872 | closed（2024-11-25） | window.ng globals のラベルがナビで &lt;code&gt; のまま出る | 第 9 回：114〜118 行目の枝が使われなくなった理由 |
| #58524 | closed（2024-11-06） | API の説明から外のリンクが落ちる | 第 11 回：説明と @see のリンク |
| #66292 | closed（2026-01-05） | コードの中のプロパティの名前（state など）が別の API にリンクされる | 第 11 回：linking.mts の LINK\_EXEMPT と addApiLinksToHtml |
| #56136・#56490・#55170 | closed（2024） | API のページに usage notes の例が出ない（router・PercentPipe など） | 第 8 回：@example の差し込み |
| #56856 | closed（2024-07-12） | downgradeModule のページのリンク切れ | 第 8 回：同じページの別の不具合（B3 とは別） |
| #60407 | closed（2025-03-21） | docregion の例の中の code の描き方 | 第 8 回 |

次の 6 節の表の「見つからず」は、`gh search issues` と `gh search prs` で中身の言葉（関数の名前・API の名前・出力の文字）を引いて、当たるものが無かったという意味です。

## 6. このシリーズで見つけたもの（食い違いと不具合）

第 1〜11 回の記録で確かめた、通るべきなのに落ちる入力・黙って違うものを出す入力・コメントと実装の食い違い・spec の入力の誤りです。行は 8576f161ae4、「main」は新しい本家（抽出は 6d706a2c4c6、api-gen は 74961c66242）で同じかどうかです。番号の A は第 1〜6 回、B は第 7〜11 回の記録から来ています。

> **🧪 DEMO — 食い違いと不具合を絞る**
>
> 56 件
>
> （ボタンで動かすデモです。Markdown では説明だけを載せています。）

- 抽出全体が止まる例外（A1・A21・A26・A29・A31）は、Bazel のビルドが止まる形です。作業木で packages の JSON を全部作れたので、今のソースには当たる書き方がありません。
- ページに見える不具合で main でも残るのは、B3（downgradeModule の `{@example}`）、B11 の関数のページの場合、B14〜B16（コードの行の文字）、B18 の getter と setter のカード、A15（構築のシグネチャ、core の `Type<T>`）などです。
- B4・B13・B17 は 8576f161ae4 のあとに main で直り、B11 と B18 は一部が直っています。A18 は 22.2.x にも入っています。

## 聞かれそうな質問

**Q. 抽出の spec だけを走らせるには。**

`pnpm bazel test //packages/compiler-cli/test/ngtsc:ngtsc "--test_arg=--filter=extraction|docsPrivate"` です。ngtsc の target は大きいので、名前で絞ると数秒で終わります（3 節）。

**Q. api-gen を直したとき、spec のほかに何を確かめますか。**

spec の無い部分（2 節の終わり）が多いので、`//packages/core:core_docs` のような 1 つのパッケージの描画を作り、出力の HTML を直す前と比べます。`//adev/src/assets:docs_api_manifest` はマニフェストの確かめです。

**Q. 抽出の spec に入力を足すとき、ファイルシステムの違いを気にする必要はありますか。**

1 つの it が 4 つのファイルシステムで走るので、パスの文字を比べる expect は Windows でも通る形にします。Entry の中身を比べるだけなら気にしなくて済みます。

**Q. 表の「見つからず」は、だれも気づいていないという意味ですか。**

gh の検索で当たらなかったという意味です。言葉の違う issue や、コメントの中だけで話された例は拾えていません。

## 読み終えて

- 抽出の spec は ngtsc の target の 17 のファイル・116 の it で、4 つのファイルシステムで 464 回走る。
- api-gen の spec は 3 つの target・59 の it で、Bazel のルールと入口のスクリプトと種類の振り分けには spec が無い。
- spec の外の確かめは、パッケージ 1 つの JSON・HTML・マニフェストを作って比べること。
- 見つけたものは A 35 件・B 21 件で、main で直っているのは A18・B4・B13・B17 と、B11・B18 の一部。

---

← 前: [描画の変換：JSDoc・コード・メンバーの組み立て](11-apid-transforms.md)
