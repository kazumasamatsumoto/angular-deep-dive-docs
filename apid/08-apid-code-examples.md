[目次](../README.md) › [API ドキュメントの抽出：ngtsc/docs と angular.dev の api-gen を行で読む](README.md) › 第 8 回 / 全 12 回

# コード例の差し込み：interpolate\_code\_examples

> extraction/interpolate\_code\_examples.mts：JSDoc の中の {@example path region=...} を本物の例のファイルの範囲に置き換える道、docregion のコメントの読み方、見つからないときの扱い、JSON の各 Entry の説明とタグをどう書き換えるか。手元の小さな例で置き換えの前後を見せる。

angular/angular · 読了 約 11 分 · 発展

---

この章で分かること：API の JSDoc に書いた `{@example core/di/ts/provider_spec.ts region='MultiProviderAspect'}` が、抽出の最後に packages/examples の本物のファイルの一部と入れ替わり、Markdown のコードのブロックになるまでです。`#docregion` のコメントを 1 文字ずつ読む関数の手順、同じ名前の region がつながる理由、置き換えない書き方と、抽出を止める書き方を、本物の関数を動かした記録で確かめます。

読む対象は adev/shared-docs/pipeline/api-gen/extraction/interpolate\_code\_examples.mts の 1 ファイルです。この関数を呼ぶのは[第 7 回](07-apid-bazel-extract.md)の index.mts の 91 行目で、置き換えたあとの Markdown を HTML にするのは[第 11 回](11-apid-transforms.md)です。

1. [1. getApiDocumentation と DocsExtractor](01-apid-extractor.md)
2. [2. DocEntry の型と JSDoc](02-apid-entities-jsdoc.md)
3. [3. クラスのメンバー](03-apid-members.md)
4. [4. クラス・ディレクティブ・パイプ](04-apid-class-directive.md)
5. [5. 関数と initializer API](05-apid-functions.md)
6. [6. 定数・enum・デコレーター](06-apid-constants-decorators.md)
7. [7. Bazel の抽出ルール](07-apid-bazel-extract.md)
8. **8. コード例の差し込み**（この章）
9. [9. API のマニフェスト](09-apid-manifest.md)
10. [10. HTML への描画](10-apid-rendering.md)
11. [11. 描画の変換](11-apid-transforms.md)
12. [12. spec と issue](12-apid-tests-issues.md)

## 1. 置き場と印

📄 `angular/adev/shared-docs/pipeline/api-gen/extraction/interpolate_code_examples.mts` L13–34 （▶ の行: 13, 16–17, 20–22, 24, 30–33）

```ts
13 ▶ export const EXAMPLES_PATH = 'packages/examples';
14 │ 
15 │ // It's assumed that all markers start with #.
16 ▶ const REGION_START_MARKER = '#docregion';
17 ▶ const REGION_END_MARKER = '#enddocregion';
18 │ 
19 │ // Used only for clean up of leftovers comments
20 ▶ const TS_COMMENT_REGION_REGEX = /[ \t]*\/\/[ \t]*#(docregion|enddocregion)[ \t]*[\w-]*(\n|$)/g;
21 ▶ const HTML_COMMENT_REGION_REGEX =
22 ▶   /[ \t]*<!--[ \t]*#(docregion|enddocregion)[ \t]*[\w-]*[ \t]*-->(\n|$)/g;
23 │ 
24 ▶ const examplesCache = new Map<string, Map<string, string>>(); // <file_path, <region, example>>
25 │ 
26 │ type FileType = 'ts' | 'js' | 'html';
27 │ 
28 │ type RegionStartToken = {name: string; startIdx: number};
29 │ 
30 ▶ const MD_CTYPE_MAP: {[key in FileType]: string} = {
31 ▶   'ts': 'angular-ts',
32 ▶   'js': 'javascript',
33 ▶   'html': 'angular-html',
34 │ };
```

- 13 行目：例のファイルはいつも `packages/examples` の下です。JSDoc には、そこからの相対パス（`core/di/ts/provider_spec.ts`）を書きます。
- 16〜17 行目：region の始まりと終わりの印は `#docregion` と `#enddocregion` です。コメントの書き方（`//` か `<!-- -->`）は 20〜22 行目の掃除でだけ区別します。
- 24 行目：ファイルごとの「region の名前 → 中身」の表をプロセスの間ずっと覚えておきます。1 回の抽出（1 パッケージ）の中で同じファイルを何度引いても、読むのは 1 回です。
- 30〜33 行目：拡張子でコードのブロックの言語を決めます。`.ts` は `angular-ts`（shiki で Angular のテンプレートの文字まで色を付ける言語）です。ほかの拡張子は無く、`.css` の例を引くとブロックの言語が `undefined` になります。

## 2. どの文を書き換えるか

📄 `angular/adev/shared-docs/pipeline/api-gen/extraction/interpolate_code_examples.mts` L36–73 （▶ の行: 43, 45–46, 48–49, 52, 55, 57, 62–64）

```ts
36 │ /**
37 │  * Interpolate code examples in the `DocEntry`-ies JSDocs content and raw comments in place.
38 │  * The examples are wrapped in a Markdown code block.
39 │  *
40 │  * @param entries Target `DocEntry`-ies array that has its examples substituted with the actual TS code.
41 │  * @param examplesFiles A set with all examples files sources.
42 │  */
43 ▶ export function interpolateCodeExamples(entries: DocEntry[]): void {
44 │   for (const entry of entries) {
45 ▶     entry.rawComment = replaceExample(entry.rawComment);
46 ▶     entry.description = replaceExample(entry.description);
47 │ 
48 ▶     for (const jsdocTag of entry.jsdocTags) {
49 ▶       jsdocTag.comment = replaceExample(jsdocTag.comment);
50 │     }
51 │ 
52 ▶     if ('members' in entry) {
53 │       const members = (entry as ClassEntry).members ?? [];
54 │       for (const member of members) {
55 ▶         member.description = replaceExample(member.description);
56 │ 
57 ▶         for (const jsdocTag of member.jsdocTags) {
58 │           jsdocTag.comment = replaceExample(jsdocTag.comment);
59 │         }
60 │ 
61 │         const method = member as MethodEntry;
62 ▶         if (method.implementation) {
63 ▶           for (const functionSignature of [method.implementation, ...(method.signatures ?? [])]) {
64 ▶             functionSignature.description = replaceExample(functionSignature.description);
65 │             functionSignature.jsdocTags.forEach((jsdocTag) => {
66 │               jsdocTag.comment = replaceExample(jsdocTag.comment);
67 │             });
68 │           }
69 │         }
70 │       }
71 │     }
72 │   }
73 │ }
```

1. **45〜50 行目：Entry の 3 か所**

   `rawComment`・`description`・各 `jsdocTags` の `comment` です。`@usageNotes` の中の例は 49 行目で置き換わります。
2. **52〜71 行目：members を持つ Entry のメンバー**

   メンバーの説明とタグ、メソッドなら 63 行目で `implementation` とすべての `signatures` の説明とタグも書き換えます。この 52〜71 行目は 2025-10-05 の 1ffc643737d（「class のメンバーの @example を直す」、例は `ApplicationRef`）で足されました。それまではメンバーの例は置き換わらずに残っていました。
3. **書き換えないところ**

   関数とデコレーターの Entry の `signatures`（と関数の `implementation`）、initializer API の `callFunction`・`subFunctions`、引数の説明、メンバーの `rawComment` は見ません。作業木で作った本物の core\_docs\_api.json では、`forwardRef`・`resolveForwardRef` の `signatures[0].jsdocTags` と、`Inject`・`Injectable`・`ViewChild` など 11 のデコレーターの `signatures` のタグに `{@example …}` がそのまま残っていました（4 節で、これが見える場合を確かめます）。

## 3. 置き換えの正規表現と、見つからないとき

📄 `angular/adev/shared-docs/pipeline/api-gen/extraction/interpolate_code_examples.mts` L75–111 （▶ の行: 79, 81, 83–84, 92, 94–96, 99, 101–102, 106–107, 110）

```ts
 75 │ function replaceExample(text: string): string {
 76 │   // To generate a valid markdown code block, there should not be any leading spaces
 77 │   // The regex includes the leading spaces to make sure to remove them.
 78 │   // It shouldn't include line break because it create the code block at the end of the previous line
 79 ▶   const examplesTagRegex = /[ \t]*{@example (\S+) region=(['"])([^'"]+)\2\s*}/g;
 80 │ 
 81 ▶   return text.replace(examplesTagRegex, (_: string, path: string, __: string, region: string) => {
 82 │     const example = getExample(path, region);
 83 ▶     if (!example) {
 84 ▶       throw new Error(`Missing code example ${EXAMPLES_PATH}/${path}#${region}`);
 85 │     }
 86 │ 
 87 │     return example;
 88 │   });
 89 │ }
 90 │ 
 91 │ /** Returns the example wrapped in a Markdown code block or an empty string, if the example doesn't exist. */
 92 ▶ function getExample(path: string, region: string): string {
 93 │   let fileExamples = examplesCache.get(path);
 94 ▶   const src = `${EXAMPLES_PATH}/${path}`;
 95 ▶   const fullPath = resolve(dirname(src), basename(src));
 96 ▶   const fileType = path.split('.').pop() as FileType;
 97 │ 
 98 │   if (!fileExamples) {
 99 ▶     const contents = fs.readFileSync(fullPath, {encoding: 'utf8'});
100 │ 
101 ▶     fileExamples = extractExamplesFromContents(contents, fileType);
102 ▶     examplesCache.set(path, fileExamples);
103 │   }
104 │ 
105 │   const example = fileExamples.get(region);
106 ▶   if (!example) {
107 ▶     return '';
108 │   }
109 │ 
110 ▶   return `\`\`\`${MD_CTYPE_MAP[fileType]}\n${example}\n\`\`\``;
111 │ }
```

1. **79 行目：書き方は 1 つだけ**

   `{@example <パス> region='名前'}` の形で、region は必須、値は引用符（`'` か `"`）で囲み、閉じ括弧の前に空白しか置けません。頭の空白とタブも一緒に食べるので、行の頭に書いた例は行の頭からコードのブロックが始まります（76〜78 行目のコメント）。改行は食べません。`region` の無い書き方や引用符の無い書き方は**一致しないので、そのまま残ります**（デモ）。packages の .ts の中の 146 か所の `{@example` はどれも region と引用符を付けていますが、service-worker の `SwRegistrationOptions`（provider.ts の 146〜147 行目）だけは region のあとに改行して `header="app.module.ts"` を足していて、閉じ括弧の前が空白だけではないので一致しません。作業木で作った service\_worker\_docs\_api.json の説明にその文字が残り、描画した HTML にも出ます（デモの「本家のパッケージ」）。新しい本家では 2026-09-22 の afcda88384a が `header` を消して直しています（同じコミットが `SwPush` の 3 つの `<code-example>` も直した）。
2. **83〜85 行目：region が無ければ例外**

   `Missing code example packages/examples/<パス>#<名前>` を投げ、抽出のアクション（つまり Bazel の build）が失敗します。ファイルそのものが無いときは 99 行目の `readFileSync` が先に `ENOENT` を投げます。91 行目のコメント「無ければ空の文字」は 106〜108 行目のことで、呼ぶ側がそれを例外に変えています。
3. **94〜96 行目：パスは今いる場所からの相対**

   Bazel のアクションは exec root で動くので、`packages/examples/…` がそのまま開けます。デモの記録も、作業の場所に packages/examples を置いて同じ形で動かしました。
4. **110 行目：コードのブロックにして返す**

   前後に改行を付けた ```` ```angular-ts ```` の囲みです。説明の文の中にそのまま入ります。

## 4. 置き換えた例が見えるところ・見えないところ

📄 `angular/adev/shared-docs/pipeline/api-gen/rendering/templates/function-reference.tsx` L77–98 （▶ の行: 79–80, 88–89, 93–94）

```
77 │ /** Component to render a function API reference document. */
78 │ export function FunctionReference(entry: FunctionEntryRenderable) {
79 ▶   const printSignaturesAsHeader = entry.signatures.length > 1;
80 ▶   const hideSignatureCardDescription = !printSignaturesAsHeader;
81 │ 
82 │   return (
83 │     <div className={API_REFERENCE_CONTAINER}>
84 │       <HeaderApi entry={entry} />
85 │       <DeprecationWarning entry={entry} />
86 │       <SectionApi entry={entry} />
87 │       <div className={REFERENCE_MEMBERS}>
88 ▶         {entry.signatures.map((s, i) =>
89 ▶           signatureCard(s.name, getFunctionMetadataRenderable(s, entry.moduleName, entry.repo), {
90 │             id: `${s.name}_${i}`,
91 │             printSignaturesAsHeader,
92 │             hideHeader: !printSignaturesAsHeader,
93 ▶             hideUsageNotes: hideSignatureCardDescription,
94 ▶             hideDescription: hideSignatureCardDescription,
95 │           }),
96 │         )}
97 │       </div>
98 │ 
```

関数のページは、型（signature）が 2 つ以上あるときだけ、型ごとのカードに Usage notes を出します（80 行目と 93 行目）。カードの中身は `signatures[i]` のタグから作るので、2 節の「書き換えないところ」がそのまま見えます。デモの「多重定義の関数の 2 つ目」は、2 つ目の型にだけ `@usageNotes {@example …}` を書いた関数の Entry を、この関数に通したあと[第 10 回](10-apid-rendering.md)の描画に通したものです。HTML の Usage notes に `{@example demo/ts/counter.ts region='state'}` の文字が出ます。型が 1 つの関数（`forwardRef` など）は 93 行目でカードの Usage notes を隠し、Entry の上の段のタグ（置き換え済み）を出すので見えません。デコレーターのページは `signatures` のタグを描画に使いません。

本家のパッケージでこれに当たるのが `@angular/upgrade/static` の `downgradeModule` です。多重定義の型が 2 つあり、どちらの JSDoc にも `@usageNotes` の中に `{@example upgrade/static/ts/lite/module.ts region="basic-how-to"}` などの 2 つの例があります。作業木で全パッケージの JSON を作って描画すると、型ごとのカードに 4 か所、`{@example …}` の文字が出ました（ページの下の Usage notes の段は置き換え済み）。全パッケージの 35 の JSON を調べて、型ごとの文が見える形で残っているのはこの 1 つでした。新しい本家（74961c66242）でも、この関数と JSDoc は同じです。

## 5. #docregion を 1 文字ずつ読む

📄 `angular/adev/shared-docs/pipeline/api-gen/extraction/interpolate_code_examples.mts` L120–155 （▶ の行: 125, 129, 133–137, 139, 143, 145–146, 148–149, 151–153）

```ts
120 │ function extractExamplesFromContents(contents: string, fileType: FileType): Map<string, string> {
121 │   let markerBuffer = '';
122 │   let paramBuffer = '';
123 │   let markerFound = false;
124 │ 
125 ▶   const regionStack: RegionStartToken[] = [];
126 │   const examples = new Map<string, string>();
127 │ 
128 │   // Iterate over the contents string and determine the start and end indices.
129 ▶   for (let i = 0; i < contents.length; i++) {
130 │     const char = contents[i];
131 │ 
132 │     // Build the marker string.
133 ▶     if (char === REGION_START_MARKER[0]) {
134 ▶       markerBuffer = char;
135 ▶     } else if (markerBuffer && !markerFound) {
136 ▶       if (!/\s/.test(char)) {
137 ▶         markerBuffer += char;
138 │       } else {
139 ▶         markerFound = true;
140 │       }
141 │     }
142 │ 
143 ▶     if (markerFound && !/\s/.test(char)) {
144 │       // Build a param string.
145 ▶       paramBuffer += char;
146 ▶     } else if ((markerFound && char === '\n') || (paramBuffer && char === ' ')) {
147 │       // Resolve found marker.
148 ▶       switch (markerBuffer) {
149 ▶         case REGION_START_MARKER:
150 │           // Push the current index to the stack, if a start marker.
151 ▶           regionStack.push({
152 ▶             name: paramBuffer,
153 ▶             startIdx: i + 1,
154 │           });
155 │           break;
```

1. **133〜141 行目：# から空白までが印**

   `#` を見るたびに印の文字を作り直し、空白が来たら「印ができた」とします。`#` で始まる文字はほかにもあります（TypeScript の `#step`、テンプレートの `#item`）。それらも印の候補になりますが、148 行目の switch のどれにも当たらないので捨てられます（デモの counter.ts と list.html は例に `#step`・`#item` を含み、正しく切り出されます）。
2. **143〜146 行目：印の後ろの語が名前**

   印ができたあとの空白でない文字を名前として集め、改行か、名前のあとの空白で確定します。`<!-- #docregion list -->` なら `list` のあとの空白で確定します。
3. **149〜155 行目：始まりは積む**

   名前と「次の文字の位置」を積みます。入れ子も重なりもこの積み方で扱います。

📄 `angular/adev/shared-docs/pipeline/api-gen/extraction/interpolate_code_examples.mts` L156–193 （▶ の行: 156, 161, 164–165, 167, 171–172, 174–175, 179–181, 186–188）

```ts
156 ▶         case REGION_END_MARKER:
157 │           if (regionStack.length) {
158 │             // Check whether the end marker has a parameter or not.
159 │             // If not, pop from the stack (it corresponds to the last inserted token).
160 │             // If yes, pull the corresponding token.
161 ▶             let tokenIdx = paramBuffer ? regionStack.findIndex((t) => t.name === paramBuffer) : -1;
162 │             let token: RegionStartToken;
163 │ 
164 ▶             if (tokenIdx > -1) {
165 ▶               token = regionStack.splice(tokenIdx, 1)[0];
166 │             } else {
167 ▶               token = regionStack.pop()!;
168 │             }
169 │ 
170 │             // Caclculate the end index (should represent the start of the marker).
171 ▶             const endIdx =
172 ▶               i - REGION_END_MARKER.length - (paramBuffer ? paramBuffer.length + 1 : 0);
173 │ 
174 ▶             let example = contents.substring(token.startIdx, endIdx);
175 ▶             example = removeLeftoverCommentsFromExample(example, fileType);
176 │ 
177 │             // A code example can be composed by multiple regions;
178 │             // hence, we check for an existing one.
179 ▶             const existing = examples.get(token.name);
180 ▶             example = (!!existing ? existing + '\n' : '') + example;
181 ▶             examples.set(token.name, example);
182 │           }
183 │           break;
184 │       }
185 │ 
186 ▶       markerFound = false;
187 ▶       markerBuffer = '';
188 ▶       paramBuffer = '';
189 │     }
190 │   }
191 │ 
192 │   return examples;
193 │ }
```

1. **161〜168 行目：終わりはどの始まりと組むか**

   名前があれば同じ名前の始まりを（重なりでも）取り出し、名前が無ければいちばん新しい始まりを取り出します。
2. **171〜174 行目：終わりの印の頭までを切り出す**

   今の位置から印と名前の長さを引いて `#` の位置を出し、そこまでを切り出します。行の頭の `// ` は残るので、次の 195〜211 行目で消します。
3. **179〜181 行目：同じ名前の region はつなぐ**

   すでに同じ名前があれば改行でつなぎます。デモの `usage` は、間に `console.log` を挟んだ 2 つの region が 1 つの例になります。

📄 `angular/adev/shared-docs/pipeline/api-gen/extraction/interpolate_code_examples.mts` L195–211 （▶ の行: 196, 202–203, 206–207）

```ts
195 │ function removeLeftoverCommentsFromExample(example: string, fileType: FileType): string {
196 ▶   example = example.trim();
197 │ 
198 │   switch (fileType) {
199 │     case 'ts':
200 │     case 'js':
201 │       return example
202 ▶         .replace(/\n[ \t]*?\/\/\s*$/, '') // We can have only a trailing TS comment leftover
203 ▶         .replace(TS_COMMENT_REGION_REGEX, '');
204 │     case 'html':
205 │       return example
206 ▶         .replace(/(^\s*-->\n)|(\n[ \t]*?<!--\s*$)/g, '')
207 ▶         .replace(HTML_COMMENT_REGION_REGEX, '');
208 │     default:
209 │       return example;
210 │   }
211 │ }
```

202 行目で終わりに残った `//` を、203 行目で中に入れ子になった印の行を消します。HTML は 206 行目で頭に残った `-->` と終わりの `<!--` を、207 行目で中の印のコメントを消します。

## 6. 確定のきっかけが来ない 2 つの形

146 行目のとおり、名前は「改行」か「名前のあとの空白」でしか確定しません。デモの 2 つはそれが来ない形です。

| 書き方 | 起きること | 結果 |
| --- | --- | --- |
| ファイルの最後の行が `// #enddocregion last` で、改行が無い | ループが終わるまで確定せず、region が閉じない | `Missing code example …#last` |
| `<!-- #docregion tight-->`（`-->` の前に空白が無い） | 名前が `tight-->` になる | `Missing code example …#tight` |

packages/examples で `docregion` を含む 59 ファイルを調べると、最後に改行の無いファイルも、`-->` の前に空白の無い印もありませんでした。今は起きていない形です。

## 7. デモ：本物の interpolateCodeExamples を動かす

> **🧪 記録：extraction/interpolate\_code\_examples.mts（8576f161ae4）**
>
> 記録のスクリプトは、本物の interpolate\_code\_examples.mts を esbuild で束ね、作業の場所に packages/examples/demo の 3 つのファイルを置いて、場面ごとに新しい Node のプロセスで 1 つの Entry を通しました（24 行目の表が場面をまたがないように）。「投げられた例外」は関数が投げた文字そのものです（作業の場所は &lt;work&gt; にしました）。
>
> （ボタンで動かすデモです。Markdown では説明だけを載せています。）

- 「region あり」では、入れ子の `// #docregion state` の行が消え、`#step` は残ります。
- 「HTML の例」は JSDoc で 2 つの空白を付けて書いた形で、79 行目が空白ごと置き換えるので、コードのブロックが行の頭から始まります。
- 「タグとメソッドの中」では、Entry のタグ・メソッドの説明・`implementation` の説明の 3 か所が置き換わります。

📄 `記録のスクリプト（driver.mts と rec-ch8.mjs）`

```
// 本物の interpolateCodeExamples を 1 つの Entry に当てて、前後を JSON で出す。
import {interpolateCodeExamples} from '~/angular-research/angular/adev/shared-docs/pipeline/api-gen/extraction/interpolate_code_examples.mts';
const [, , json] = process.argv;
const entry = JSON.parse(json);
const before = structuredClone(entry);
try {
  interpolateCodeExamples([entry]);
  console.log(JSON.stringify({ok: true, before, after: entry}));
} catch (e) {
  console.log(JSON.stringify({ok: false, before, error: String((e as Error).message ?? e)}));
}

// ---- rec-ch8.mjs ----
// 第 8 回の記録: 本物の interpolate_code_examples.mts（8576f161ae4）を、例のファイルを置いた作業場所で動かす。
import {mkdirSync, writeFileSync, rmSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {dirname, join} from 'node:path';
const HERE = dirname(new URL(import.meta.url).pathname);
const WORK = join(HERE, 'work');
rmSync(WORK, {recursive: true, force: true});
const files = {
  'packages/examples/demo/ts/counter.ts': `import {Component, signal} from '@angular/core';

// #docregion component
@Component({
  selector: 'app-counter',
  template: '<button (click)="inc()">{{ count() }}</button>',
})
export class Counter {
  // #docregion state
  count = signal(0);
  // #enddocregion state
  #step = 1;
  inc() {
    this.count.update((v) => v + this.#step);
  }
}
// #enddocregion component

// #docregion usage
const a = new Counter();
// #enddocregion usage
console.log('ここは例に入らない');
// #docregion usage
a.inc();
// #enddocregion usage
`,
  'packages/examples/demo/ts/no_newline.ts': `// #docregion last\nexport const last = 1;\n// #enddocregion last`,
  'packages/examples/demo/html/list.html': `<!-- #docregion list -->
<ul>
  <li #item>one</li>
</ul>
<!-- #enddocregion list -->
<!-- #docregion tight-->
<p>空白なしで閉じたコメント</p>
<!-- #enddocregion tight-->
`,
};
for (const [p, c] of Object.entries(files)) {
  mkdirSync(dirname(join(WORK, p)), {recursive: true});
  writeFileSync(join(WORK, p), c);
}
const e = (description) => ({name: 'Counter', entryType: 'undecorated_class', description, rawComment: '', jsdocTags: []});
const scenes = [
  {key: 'region', label: 'region あり', entry: e("カウンターの例:\n\n{@example demo/ts/counter.ts region='component'}\n\n以上。")},
  {key: 'nested', label: '入れ子の region', entry: e("状態だけ:\n\n{@example demo/ts/counter.ts region=\"state\"}")},
  {key: 'multi', label: '同じ名前の region が 2 つ', entry: e("使い方:\n\n{@example demo/ts/counter.ts region='usage'}")},
  {key: 'two', label: '1 つの説明に 2 つの例', entry: e("A:\n{@example demo/ts/counter.ts region='state'}\nB:\n{@example demo/ts/counter.ts region='usage'}")},
  {key: 'html', label: 'HTML の例', entry: e("テンプレート:\n\n  {@example demo/html/list.html region='list'}")},
  {key: 'noregion', label: 'region を書かない', entry: e("{@example demo/ts/counter.ts}")},
  {key: 'unquoted', label: 'region= に引用符が無い', entry: e("{@example demo/ts/counter.ts region=component}")},
  {key: 'missing', label: '無い region', entry: e("{@example demo/ts/counter.ts region='nope'}")},
  {key: 'nofile', label: '無いファイル', entry: e("{@example demo/ts/none.ts region='x'}")},
  {key: 'eof', label: '最後の行に改行が無い', entry: e("{@example demo/ts/no_newline.ts region='last'}")},
  {key: 'tight', label: 'HTML の --> の前に空白が無い', entry: e("{@example demo/html/list.html region='tight'}")},
  {key: 'tag', label: 'タグとメソッドの中', entry: {...e('説明'), jsdocTags: [{name: 'usageNotes', comment: "{@example demo/ts/counter.ts region='state'}"}], members: [{name: 'inc', memberType: 'method', memberTags: [], description: "{@example demo/ts/counter.ts region='usage'}", jsdocTags: [], implementation: {name: 'inc', description: "{@example demo/ts/counter.ts region='state'}", jsdocTags: [], params: [], returnType: 'void', generics: [], isNewType: false, entryType: 'function', rawComment: ''}, signatures: []}]}},
  {key: 'overload', label: '多重定義の関数の 2 つ目', entry: (() => {
    const sig = (name, params, tags) => ({name: 'pick', entryType: 'function', description: name, rawComment: '', jsdocTags: tags, params, returnType: 'string', generics: [], isNewType: false});
    const s1 = sig('文字で選ぶ。', [{name: 'key', description: '', type: 'string', isOptional: false, isRestParam: false}], []);
    const s2 = sig('数で選ぶ。', [{name: 'index', description: '', type: 'number', isOptional: false, isRestParam: false}], [{name: 'usageNotes', comment: "{@example demo/ts/counter.ts region='state'}"}]);
    return {name: 'pick', entryType: 'function', description: '文字で選ぶ。', rawComment: '', jsdocTags: [], signatures: [s1, s2], implementation: {...s1, description: ''}};
  })()},
];
const out = [];
for (const s of scenes) {
  const r = JSON.parse(execFileSync('node', [join(HERE, 'driver.mjs'), JSON.stringify(s.entry)], {cwd: WORK, encoding: 'utf8'}));
  out.push({key: s.key, label: s.label, ...r});
}
// 多重定義の場面は、差し込んだあとの Entry を第 10 回の描画の driver に通して HTML を見る。
const ov = out.find((o) => o.key === 'overload');
writeFileSync(join(WORK, 'overload_api.json'), JSON.stringify({repo: 'angular/angular', moduleName: '@angular/demo', normalizedModuleName: 'angular_demo', entries: [ov.after], symbols: [['pick', '@angular/demo']]}));
const rendered = JSON.parse(execFileSync('node', [join(HERE, '../ch10/driver.mjs'), join(WORK, 'overload_api.json'), 'render', '[]'], {encoding: 'utf8'}));
ov.html = rendered[0].html;
writeFileSync(join(HERE, 'ch8-record.json'), JSON.stringify({files, scenes: out}, null, 2));
for (const r of out) console.log('==', r.key, r.ok ? '' : 'ERROR ' + r.error, '\n', r.ok ? JSON.stringify(r.after.description) : '');
console.log(JSON.stringify(out.at(-1).after, null, 1));

```

## テストと直し方

- spec は extraction/test/interpolate\_code\_examples.spec.mts の `describe('interpolate_code_examples')`（30 行目）の 10 の it です。`fs.readFileSync` を spyOn で fake-examples.mts の文字に差し替えます（32 行目）。
- 単一（57 行目）・複数（65 行目）・入れ子（77 行目）・同じ名前の複数（93 行目）・重なり（101 行目）・組み合わせ（122 行目）・HTML（146 行目）・頭の空白（154 行目）・メソッド（167 行目）を固めています。
- 固めていないもの：region の無い書き方が残ること、無い region と無いファイルの例外、6 節の 2 つの形、2 節の「書き換えないところ」（関数とデコレーターの signatures）。

📄 `ターミナル（8576f161ae4 の作業木で実行）`

```
cd <作業木>   # 8576f161ae4、pnpm install 済み
pnpm bazel test //adev/shared-docs/pipeline/api-gen/extraction/test:unit_tests \
  --nocache_test_results --test_output=all
pnpm bazel build //packages:docs_extracted_apis --jobs=2   # 全パッケージの JSON（4 節の確かめ）
```

📄 `出力（抜粋。2026-12-06 に実行）`

```
10 specs, 0 failures
//adev/shared-docs/pipeline/api-gen/extraction/test:unit_tests           PASSED in 1.6s
INFO: Build completed successfully, 1455 total actions
（dist/bin/packages の *_api.json は 35 個）
```

1. **関数とデコレーターの signatures も書き換えるなら**

   `interpolateCodeExamples` の 52 行目の前に、`'signatures' in entry` のときに各 signature の `description` と `jsdocTags` を書き換える段を足します（63〜68 行目と同じ形）。spec は「多重定義の関数の 2 つ目の型の `@usageNotes`」を入れて置き換わることを見る it を、167 行目の it の隣に足します。
2. **最後の行の改行を要らなくするなら**

   `extractExamplesFromContents` のループのあとに「印ができて名前があるなら確定する」段を足し、fake-examples.mts に改行で終わらない文字を足します。

## 聞かれそうな質問

**Q. @example の例のファイルを直したら、API のページは変わりますか。**

変わります。packages/examples のファイルは srcs（`//packages:common_files_and_deps_for_docs`）に入っているので抽出のアクションの入力で、文字として読まれます（99 行目）。型検査には渡しません（index.mts の 72 行目）。

**Q. region の名前を間違えるとどうなりますか。**

84 行目の `Missing code example` で抽出のアクションが失敗し、Bazel の build が止まります。ページが空のまま出ることはありません。

**Q. region を書かずにファイル全体を引けますか。**

できません。79 行目の正規表現は region を必須にしていて、region の無い書き方は置き換わらずに文字のまま残ります。

**Q. 1 つの例を 2 か所に分けて書けますか。**

できます。同じ名前の region を 2 回書くと、179〜181 行目で改行でつながります。

**Q. 多重定義の関数の型ごとの JSDoc に @example を書いてよいですか。**

今は置き換わりません。この関数は関数の Entry の `signatures` を見ず（44〜72 行目）、型が 2 つ以上の関数のページは型ごとの Usage notes をそのまま出すので、`{@example …}` の文字がページに出ます（4 節のデモ）。

## 読み終えて

- {@example パス region='名前'} は、抽出の最後に packages/examples の region の中身の Markdown のコードのブロックへ入れ替わる。
- region は 1 文字ずつ読み、始まりを積み、名前で終わりと組む。同じ名前の region はつながる。
- region の無い書き方は置き換わらずに残り、無い region・無いファイルは抽出を止める。
- 書き換えるのは Entry とメンバー（とメソッドの型）だけで、関数とデコレーターの型ごとの文は書き換えない。

---

← 前: [Bazel の抽出ルール：extract\_api\_to\_json と generate\_api\_docs](07-apid-bazel-extract.md)  
次: [API のマニフェスト：一覧ページの元](09-apid-manifest.md) →
