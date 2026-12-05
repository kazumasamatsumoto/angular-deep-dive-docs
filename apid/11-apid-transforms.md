[目次](../README.md) › [API ドキュメントの抽出：ngtsc/docs と angular.dev の api-gen を行で読む](README.md) › 第 11 回 / 全 12 回

# 描画の変換：JSDoc・コード・メンバーの組み立て

> rendering/transforms の jsdoc-transforms・code-transforms・member-transforms と shiki/shiki.mts・styling/css-classes.mts・shared/linking.mts：説明・@usageNotes・@see を Markdown から HTML にする道と {@link} の URL の作り方・リンクの確かめ、シグネチャとメンバーからページの頭のコードの行を組み立てて shiki で色を付ける道、getter と setter のまとめとライフサイクルの除外。8576f161ae4 と main の出力の違い。

angular/angular · 読了 約 14 分 · 発展

---

この章で分かること：[第 10 回](10-apid-rendering.md)の Renderable に足されるプロパティの中身です。JSDoc の説明・`@usageNotes`・`{@link}`・`@see` が HTML とリンクになる道と、ページの頭の「API」のコードの行がメンバーから組み立てられる道を、本物の変換の関数を 1 つずつ呼んだ記録で確かめます。8576f161ae4 と main（74961c66242）で出力が違うところも並べます。

読む対象は adev/shared-docs/pipeline/api-gen/rendering/ の transforms/jsdoc-transforms.mts・code-transforms.mts・member-transforms.mts、shiki/shiki.mts、styling/css-classes.mts と、リンクの URL を作る shared/linking.mts です。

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
11. **11. 描画の変換**（この章）
12. [12. spec と issue](12-apid-tests-issues.md)

## 1. 説明と usage notes を HTML にする

📄 `angular/adev/shared-docs/pipeline/api-gen/rendering/transforms/jsdoc-transforms.mts` L41–56 （▶ の行: 41, 46–47, 56）

```ts
41 ▶ const JS_DOC_USAGE_NOTE_TAGS: Set<string> = new Set(['remarks', 'usageNotes', 'example']);
42 │ export const JS_DOC_SEE_TAG = 'see';
43 │ export const JS_DOC_DESCRIPTION_TAG = 'description';
44 │ 
45 │ // Some links are written in the following format: {@link Route}
46 ▶ const jsDoclinkRegex = /\{\s*@link\s+([^}]+)\s*\}/;
47 ▶ const jsDoclinkRegexGlobal = new RegExp(jsDoclinkRegex.source, 'g');
48 │ 
49 │ /**
50 │  * Section anchors that the API page templates always emit (via `SectionHeading` /
51 │  * `convertSectionNameToId`). Fragments matching one of these are valid even though they don't
52 │  * correspond to a class/interface member.
53 │  *
54 │  * Keep in sync with `templates/section-*.tsx` and the inline `<SectionHeading name="...">` usages.
55 │  */
56 ▶ const KNOWN_API_SECTION_ANCHORS = new Set(['description', 'usage-notes', 'api', 'pipe-usage']);
```

- 41 行目：usage notes になるタグは `@remarks`・`@usageNotes`・`@example` の 3 つです。
- 46 行目：`{@link …}` の中身を取る正規表現です。`}` までを 1 つのリンクとみなします。
- 56 行目：どのページにもある見出しの id です。`#api` のようなリンクはメンバーでなくても通します（3 節）。

📄 `angular/adev/shared-docs/pipeline/api-gen/rendering/transforms/jsdoc-transforms.mts` L58–85 （▶ の行: 62, 66–67, 72–73, 76–78, 81–82）

```ts
58 │ /** Given an entity with a description, gets the entity augmented with an `htmlDescription`. */
59 │ export function addHtmlDescription<T extends HasDescription & HasModuleName & MaybeJsDocTags>(
60 │   entry: T,
61 │ ): T & HasHtmlDescription {
62 ▶   const firstParagraphRule = /(.*?)(?:\n\n|$)/s;
63 │ 
64 │   let jsDocDescription = '';
65 │ 
66 ▶   if ('jsdocTags' in entry) {
67 ▶     jsDocDescription =
68 │       (entry.jsdocTags as JsDocTagEntry[]).find((tag) => tag.name === JS_DOC_DESCRIPTION_TAG)
69 │         ?.comment ?? '';
70 │   }
71 │ 
72 ▶   let description = entry.description || jsDocDescription;
73 ▶   let shortDescription = description.match(firstParagraphRule)?.[0] ?? '';
74 │ 
75 │   // For the cases where the @description tag is after a short description
76 ▶   if (jsDocDescription && description !== jsDocDescription) {
77 ▶     shortDescription = entry.description;
78 ▶     description = jsDocDescription;
79 │   }
80 │ 
81 ▶   const htmlDescription = getHtmlForJsDocText(description).trim();
82 ▶   const shortHtmlDescription = getHtmlForJsDocText(shortDescription).trim();
83 │ 
84 │   return {...entry, htmlDescription, shortHtmlDescription};
85 │ }
```

1. **72〜73 行目**

   説明は Entry の `description`、無ければ `@description` のタグです。短い説明は 62 行目の正規表現で、最初の空行までです。
2. **76〜78 行目**

   両方あるときは、description を短い説明に、`@description` のタグを本文にします。
3. **81〜82 行目**

   どちらも同じ `getHtmlForJsDocText` で HTML にします。

📄 `angular/adev/shared-docs/pipeline/api-gen/rendering/transforms/jsdoc-transforms.mts` L113–137 （▶ の行: 114, 116–117, 127–131, 134, 136）

```ts
113 │ export function addHtmlUsageNotes<T extends HasJsDocTags>(entry: T): T & HasHtmlUsageNotes {
114 ▶   const usageNotesTags = entry.jsdocTags.filter(({name}) => JS_DOC_USAGE_NOTE_TAGS.has(name)) ?? [];
115 │   let htmlUsageNotes = '';
116 ▶   for (const {comment} of usageNotesTags) {
117 ▶     htmlUsageNotes += getHtmlForJsDocText(comment);
118 │   }
119 │ 
120 │   return {
121 │     ...entry,
122 │     htmlUsageNotes,
123 │   };
124 │ }
125 │ 
126 │ /** Given a markdown JsDoc text, gets the rendered HTML. */
127 ▶ export function getHtmlForJsDocText(text: string): string {
128 ▶   const escaped = wrapExampleHtmlElementsWithCode(text);
129 ▶   validateMarkdownLinks(escaped);
130 ▶   const mdToParse = convertLinks(escaped);
131 ▶   const parsed = parseMarkdown(mdToParse, {
132 │     apiEntries: getSymbolsAsApiEntries(),
133 │     highlighter: getHighlighterInstance(),
134 ▶     definedRoutes: [],
135 │   });
136 ▶   return addApiLinksToHtml(parsed);
137 │ }
```

1. **114〜118 行目**

   usage notes のタグを全部、書いた順に HTML にしてつなげます。
2. **128 行目**

   説明の中の `'<input>'` と `'<img>'` をコードにします（2 節の 303〜307 行目）。
3. **129 行目**

   Markdown のリンク `[文字](URL)` を確かめます（3 節）。
4. **130 行目**

   `{@link}` を `<a>` に書き換えます（2 節）。
5. **131〜135 行目**

   ガイドのページと同じ marked の設定で Markdown を HTML にします。コードのブロックは 133 行目の shiki で色を付けます。134 行目でルートの表を空で渡すので、Markdown の側ではリンクを確かめず、129 行目が代わりに確かめます。
6. **136 行目**

   HTML の中の `<code>Signal</code>` のような文字が知っている名前なら、リンクで包みます（code-transforms.mts の `addApiLinksToHtml`）。

## 2. {@link} を URL にする

📄 `angular/adev/shared-docs/pipeline/api-gen/rendering/transforms/jsdoc-transforms.mts` L298–322 （▶ の行: 303, 305–306, 313–314, 316, 320）

```ts
298 │ /**
299 │  * Some descriptions in the text contain HTML elements like `input` or `img`,
300 │  * we should wrap such elements using `code`.
301 │  * Otherwise DocViewer will try to render those elements.
302 │  */
303 ▶ function wrapExampleHtmlElementsWithCode(text: string) {
304 │   return text
305 ▶     .replace(/'<input>'/g, `<code><input></code>`)
306 ▶     .replace(/'<img>'/g, `<code><img></code>`);
307 │ }
308 │ 
309 │ /**
310 │  * Converts {@link } tags into html anchor elements
311 │  */
312 │ function convertLinks(text: string) {
313 ▶   return text.replace(jsDoclinkRegexGlobal, (_, link) => {
314 ▶     const parsed = parseAtLink(link);
315 │     if (!parsed) {
316 ▶       return `<code>${link}</code>`; // leave the link as-is if we can't parse it
317 │     }
318 │     const {label, url} = parsed;
319 │ 
320 ▶     return `<a href="${url}"><code>${label}</code></a>`;
321 │   });
322 │ }
```

- 303〜307 行目：引用符で囲んだ `'<input>'` と `'<img>'` だけを変えます。8576f161ae4 の packages の .ts のコメントには、この 2 つの書き方はありませんでした（grep で 0 件）。
- 313〜321 行目：`{@link 名前 文字}` を `<a href="URL"><code>文字</code></a>` にします。316 行目の「解けないときはそのまま」は、次の `parseAtLink` が `undefined` を返さないので、使われません（解けないときは投げます）。

📄 `angular/adev/shared-docs/pipeline/api-gen/rendering/transforms/jsdoc-transforms.mts` L324–360 （▶ の行: 325–326, 328–330, 338, 341–342, 346, 349–350, 352, 354–355）

```ts
324 │ function parseAtLink(link: string): {label: string; url: string} | undefined {
325 ▶   let [rawSymbol, description] = link.split(/\s(.+)/);
326 ▶   if (rawSymbol.startsWith('#')) {
327 │     rawSymbol = rawSymbol.substring(1);
328 ▶   } else if (rawSymbol.includes('/')) {
329 ▶     if (!rawSymbol.startsWith('/') && !rawSymbol.startsWith('http')) {
330 ▶       throw Error(
331 │         `Forbidden relative link: ${link}. Links should be absolute and start with a slash`,
332 │       );
333 │     }
334 │ 
335 │     // Validate absolute `/api/...` and `/guide/...` URLs against the known registries. Catches
336 │     // miscased symbols, unknown members and stale `#fragment` anchors at build time. Same logic is
337 │     // also applied to plain markdown `[label](url)` links via `validateMarkdownLinks`.
338 ▶     validateInternalUrl(rawSymbol);
339 │ 
340 │     return {
341 ▶       url: rawSymbol,
342 ▶       label: description ?? rawSymbol.split('/').pop()!,
343 │     };
344 │   }
345 │ 
346 ▶   let url = getSymbolUrl(rawSymbol);
347 │   const label = description ?? rawSymbol;
348 │ 
349 ▶   if (!url) {
350 ▶     const currentSymbol = getCurrentSymbol();
351 │     // 2nd attempt, try to get the module name in the context of the current symbol
352 ▶     url = getSymbolUrl(`${currentSymbol}.${rawSymbol}`);
353 │ 
354 ▶     if (!url || !currentSymbol) {
355 ▶       throw unknownSymbolMessage(link, rawSymbol);
356 │     }
357 │   }
358 │ 
359 │   return {label, url};
360 │ }
```

1. **325 行目**

   最初の空白で「名前」と「文字」に割ります。
2. **328〜344 行目：`/` を含む名前**

   `/` で始まらないものは「相対のリンク」として投げます（329〜333 行目）。`/` で始まるものはそのまま URL にし、338 行目で確かめます。ただし、JSDoc に `{@link guide/signals}` と書くと、抽出の JSON の説明は `{@link guide /signals}` になっていました（8 節のデモの「相対の {@link}」）。名前が `guide` になるので、この枝に入りません。
3. **346 行目**

   名前の表から URL を作ります（下の linking.mts）。
4. **349〜356 行目：表に無い名前**

   352 行目で「いま描いている名前.名前」を試します。`getSymbolUrl` は `.` の前だけを表で引くので、いま描いている API が表にある限り、`/api/パッケージ/いまの名前#名前` が返ります。つまり、どこにも無い名前でも 355 行目には来ず、自分のページの無い見出しへのリンクになります（8 節の「無い名前への {@link}」）。

📄 `angular/adev/shared-docs/pipeline/shared/linking.mts` L59–95 （▶ の行: 63, 67, 70–73, 80, 84, 86, 94）

```ts
59 │ export function extractFromSymbol(symbol: string): {propName: string | null; symbolName: string} {
60 │   let propName: string | undefined;
61 │   let symbolName = symbol;
62 │   // we want to match functions when they have parentheses
63 ▶   if (symbolName.endsWith('()')) {
64 │     symbolName = symbolName.slice(0, -2);
65 │   }
66 │ 
67 ▶   if (symbolName.startsWith('@')) {
68 │     symbolName = symbolName.slice(1);
69 │   }
70 ▶   if (symbolName.includes('#')) {
71 ▶     [symbolName, propName] = symbolName.split('#');
72 ▶   } else if (symbolName.includes('.')) {
73 ▶     [symbolName, propName] = symbolName.split('.');
74 │   }
75 │ 
76 │   return {propName: propName ?? null, symbolName: symbolName};
77 │ }
78 │ 
79 │ export function getSymbolUrl(symbol: string, apiEntries: ApiEntries): string | undefined {
80 ▶   if (hasMoreThanOneDot(symbol) || !shouldLinkSymbol(symbol)) {
81 │     return undefined;
82 │   }
83 │ 
84 ▶   const {symbolName, propName} = extractFromSymbol(symbol);
85 │   // We don't want to match entries like "constructor"
86 ▶   if (!Object.hasOwn(apiEntries, symbolName)) {
87 │     return undefined;
88 │   }
89 │ 
90 │   const apiEntry = apiEntries[symbolName];
91 │   const moduleName = apiEntry.moduleName;
92 │   const targetSymbol = apiEntry.targetSymbol ?? symbolName;
93 │ 
94 ▶   return `/api/${moduleName}/${targetSymbol}${propName ? `#${propName}` : ''}`;
95 │ }
```

- 63〜74 行目：`name()` の括弧と `@` を落とし、`#` か `.` の後ろをメンバーの名前にします。
- 86 行目で見るのは `.` の前の名前だけで、94 行目はメンバーがあるかを見ずに `#メンバー` を付けます。
- 本物の例：作業木で作った core のページでは、`Compiler` の説明の `{@link AbstractComponentFactory}`（packages/core/src/linker/compiler.ts。どこにも無い名前）が `/api/core/Compiler#AbstractComponentFactory` になっていました。main では 2026-09-23 の 95e8dec4e22 が JSDoc の方を `NgModuleFactory` に直し、同じ日の c863e002460 が「いまの名前にメンバーの表があるのに、そのメンバーが無ければ投げる」形に変えました。メンバーを持たない関数のページでは、main でも同じリンクができます。

## 3. リンクを確かめる

📄 `angular/adev/shared-docs/pipeline/api-gen/rendering/transforms/jsdoc-transforms.mts` L148–172 （▶ の行: 148–150, 160–161, 165–169）

```ts
148 ▶ function validateMarkdownLinks(text: string): void {
149 ▶   for (const match of text.matchAll(markdownLinkUrlRegexGlobal)) {
150 ▶     validateInternalUrl(match[1]);
151 │   }
152 │ }
153 │ 
154 │ /**
155 │  * Validate an absolute or relative internal documentation URL. Accepts URLs with or without a
156 │  * leading `/` since both forms are common in markdown link syntax. External URLs (`http`, `mailto`,
157 │  * `#`-only fragments, etc.) and unknown shapes are accepted as-is , this validator only enforces
158 │  * correctness for paths it knows how to check.
159 │  */
160 ▶ function validateInternalUrl(url: string): void {
161 ▶   if (!url || url.startsWith('#') || url.startsWith('http') || url.startsWith('mailto:')) {
162 │     return;
163 │   }
164 │   // Normalise leading slash for prefix matching but keep the original for error messages.
165 ▶   const normalised = url.startsWith('/') ? url : `/${url}`;
166 ▶   if (normalised.startsWith('/api/')) {
167 ▶     validateApiUrl(url, normalised);
168 ▶   } else if (normalised.startsWith('/guide/')) {
169 ▶     validateGuideUrl(url, normalised);
170 │   }
171 │ }
172 │ 
```

📄 `angular/adev/shared-docs/pipeline/api-gen/rendering/transforms/jsdoc-transforms.mts` L173–200 （▶ の行: 176–177, 180, 182–183, 185, 190–192, 197）

```ts
173 │ function validateApiUrl(originalUrl: string, normalisedUrl: string): void {
174 │   const [pathPart, fragment] = normalisedUrl.split('#');
175 │   const segments = pathPart.split('/').filter((s) => s.length > 0);
176 ▶   const symbolName = segments.at(-1)!;
177 ▶   const knownSymbols = Object.keys(getSymbolsAsApiEntries());
178 │   // Prefer an exact-case match (e.g. both `inject` and `Inject` exist in core) and only fall
179 │   // back to a case-insensitive lookup to suggest the canonical capitalisation.
180 ▶   const canonicalSymbol = knownSymbols.includes(symbolName)
181 │     ? symbolName
182 ▶     : knownSymbols.find((s) => s.toLowerCase() === symbolName.toLowerCase());
183 ▶   if (canonicalSymbol && canonicalSymbol !== symbolName) {
184 │     const expectedUrl = getSymbolUrl(canonicalSymbol);
185 ▶     throw Error(
186 │       `Broken link: ${originalUrl}. Did you mean ${expectedUrl}? ` +
187 │         `Symbol names in API URLs are case-sensitive.`,
188 │     );
189 │   }
190 ▶   if (fragment && canonicalSymbol && !KNOWN_API_SECTION_ANCHORS.has(fragment)) {
191 ▶     const members = getSymbolMembers(canonicalSymbol);
192 ▶     if (members && !members.has(fragment)) {
193 │       const memberMatch = [...members].find((m) => m.toLowerCase() === fragment.toLowerCase());
194 │       const hint = memberMatch
195 │         ? `Did you mean #${memberMatch}? Member names are case-sensitive.`
196 │         : `${canonicalSymbol} has no member named '${fragment}'.`;
197 ▶       throw Error(`Broken link: ${originalUrl}. ${hint}`);
198 │     }
199 │   }
200 │ }
```

1. **161〜163 行目**

   `#` だけ・`http`・`mailto:` は確かめません。
2. **166〜170 行目**

   `/api/` と `/guide/` の 2 つだけを確かめます。
3. **180〜189 行目：大文字と小文字の違い**

   名前の表に同じ綴りが無く、大文字と小文字だけ違う名前があれば、正しい URL を添えて投げます。`inject` と `Inject` のように両方あるときは、そのまま通ります。
4. **190〜198 行目：`#メンバー`**

   URL の名前にメンバーの表があり（[第 10 回](10-apid-rendering.md)の 3 節）、そこに無ければ投げます。表は描いているパッケージの分だけなので、ほかのパッケージの `#メンバー` は確かめません。

`/guide/` の方（すぐ後ろの `validateGuideUrl`）は、ルートの表に `ページ` か `ページ#見出し` があるかを見て、無ければ近い見出しを添えて投げます。ルートの表が空なら確かめません。

## 4. @see と状態の印

📄 `angular/adev/shared-docs/pipeline/api-gen/rendering/transforms/jsdoc-transforms.mts` L249–287 （▶ の行: 250, 252–253, 256–257, 259, 263, 265, 268, 272, 276, 282）

```ts
249 │ function getHtmlAdditionalLinks<T extends HasJsDocTags>(entry: T): LinkEntryRenderable[] {
250 ▶   const markdownLinkRule = /\[(.*?)\]\((.*?)(?: "(.*?)")?\)/;
251 │ 
252 ▶   const seeAlsoLinks = entry.jsdocTags
253 ▶     .filter((tag) => tag.name === JS_DOC_SEE_TAG)
254 │     .map((tag) => tag.comment)
255 │     .map((comment): LinkEntryRenderable | undefined => {
256 ▶       // TODO: Throw when the comment is an absolute link.
257 ▶       // With TS 5.9 this is not possible as the ts api that extracts comments from tags strips the "http" part of links.
258 │ 
259 ▶       const markdownLinkMatch = comment.match(markdownLinkRule);
260 │ 
261 │       if (markdownLinkMatch) {
262 │         const url = markdownLinkMatch[2];
263 ▶         validateInternalUrl(url);
264 │         return {
265 ▶           label: convertBackticksToCodeTags(markdownLinkMatch[1]),
266 │           url,
267 │           title: markdownLinkMatch[3],
268 ▶           ...(isExternalLink(url) ? {target: '_blank'} : {}),
269 │         };
270 │       }
271 │ 
272 ▶       const linkMatch = comment.match(jsDoclinkRegex);
273 │ 
274 │       if (linkMatch) {
275 │         const link = linkMatch[1];
276 ▶         const parsed = parseAtLink(link);
277 │         if (!parsed) return undefined;
278 │         const {url, label} = parsed;
279 │         return {label, url, ...(isExternalLink(url) ? {target: '_blank'} : {})};
280 │       }
281 │ 
282 ▶       return undefined;
283 │     })
284 │     .filter((link): link is LinkEntryRenderable => !!link);
285 │ 
286 │   return seeAlsoLinks;
287 │ }
```

1. **259〜270 行目**

   `[文字](URL "題")` の Markdown のリンクなら、URL を確かめてピルのリンクにします。外の URL には 268 行目で `target="_blank"` を付けます。
2. **272〜280 行目**

   `{@link …}` なら 2 節の `parseAtLink` です。
3. **282 行目：どちらでもない**

   黙って捨てます。256〜257 行目のコメントは「TS 5.9 では http の部分が消えるので、絶対の URL で投げられない」と書いています。記録では、compiler-cli 22.2.7 の抽出の JSON に `"comment": "https://angular.dev/guide/signals"` がそのまま入っていて、8576f161ae4 はこれを捨て、main（2026-09-26 の 238236ecd39）は「ラベルの付いた Markdown のリンクで書く」ように投げました。`@see plainSee` のように名前だけを書くと、抽出の JSON の comment が `*` になり、ここで捨てられます。

📄 `angular/adev/shared-docs/pipeline/api-gen/rendering/transforms/jsdoc-transforms.mts` L233–247 （▶ の行: 236, 239–241, 243–245）

```ts
233 │ export function setEntryFlags<T extends HasJsDocTags & HasModuleName>(
234 │   entry: T,
235 │ ): T & HasDeprecatedFlag & HasDeveloperPreviewFlag & hasExperimentalFlag & HasStableFlag {
236 ▶   const deprecationMessage = getDeprecatedEntry(entry);
237 │   return {
238 │     ...entry,
239 ▶     deprecated: getTagSinceVersion(entry, 'deprecated', true),
240 ▶     deprecationMessage: deprecationMessage
241 ▶       ? getHtmlForJsDocText(deprecationMessage)
242 │       : deprecationMessage,
243 ▶     developerPreview: getTagSinceVersion(entry, 'developerPreview'),
244 ▶     experimental: getTagSinceVersion(entry, 'experimental'),
245 ▶     stable: getTagSinceVersion(entry, 'publicApi'),
246 │   };
247 │ }
```

状態の印は[第 10 回](10-apid-rendering.md)の 6 節の関数で読みます。239 行目の deprecated だけが「全部の型」で、243〜245 行目は「どこか 1 つ」です。240〜242 行目：deprecated の文は、頭の版を落としてから HTML にします。

## 5. ページの頭のコードの行

📄 `angular/adev/shared-docs/pipeline/api-gen/rendering/transforms/code-transforms.mts` L80–116 （▶ の行: 83–84, 88–89, 92, 96–97, 102, 105, 112）

```ts
 80 │ export async function addRenderableCodeToc<T extends DocEntry & HasModuleName>(
 81 │   entry: T,
 82 │ ): Promise<T & HasRenderableToc> {
 83 ▶   const metadata = mapDocEntryToCode(entry);
 84 ▶   appendPrefixAndSuffix(entry, metadata);
 85 │ 
 86 │   // For now we only format functions with prettier
 87 │   let formattedCode: string | null = null;
 88 ▶   if (entry.entryType === EntryType.Function || entry.entryType === EntryType.Decorator) {
 89 ▶     formattedCode = await formatJs(metadata.contents);
 90 │   }
 91 │ 
 92 ▶   let codeWithSyntaxHighlighting = codeToHtml(
 93 │     getHighlighterInstance(),
 94 │     formattedCode ?? metadata?.contents,
 95 │     {
 96 ▶       language: 'typescript',
 97 ▶       apiEntries: getSymbolsAsApiEntries(),
 98 │       removeWhitespace: false,
 99 │     },
100 │   );
101 │ 
102 ▶   if (isDecoratorEntry(entry)) {
103 │     // Shiki requires a keyword for correct formating of Decorators
104 │     // We use an interface and then replace it with a '@'
105 ▶     codeWithSyntaxHighlighting = replaceKeywordFromShikiHtml(
106 │       'class|function',
107 │       codeWithSyntaxHighlighting,
108 │       '@',
109 │     );
110 │     // if (entry.entryType === EntryType.InterfaceLikeDecorator) {
111 │     // We need to add parentheses around the curly braces for this kind of decorators
112 ▶     codeWithSyntaxHighlighting = insertParenthesesForDecoratorInShikiHtml(
113 │       codeWithSyntaxHighlighting,
114 │     );
115 │     // }
116 │   }
```

1. **83〜84 行目**

   Entry からコードの文字と「何行目が何の名前か・どの行が deprecated か」を作り、クラスなら頭と尻の行を足します。
2. **88〜90 行目**

   関数とデコレーターだけは prettier で整えます（[第 10 回](10-apid-rendering.md)の `formattedCode`）。
3. **92〜100 行目**

   shiki で色を付けます。97 行目で名前の表を渡すので、型の中の知っている名前はリンクになります。
4. **102〜115 行目**

   デコレーターは shiki が読めるように `class` や `function` と書いておき、色を付けたあとで `@` に置き換え、`{ }` を括弧で包みます（7 節）。

📄 `angular/adev/shared-docs/pipeline/api-gen/rendering/transforms/code-transforms.mts` L323–358 （▶ の行: 333–336, 344–346, 350, 354）

```ts
323 │ function getCodeTocData(members: MemberEntry[], isDeprecated: boolean): CodeTableOfContentsData {
324 │   const initialMetadata: CodeTableOfContentsData = {
325 │     contents: '',
326 │     codeLineNumbersWithIdentifiers: new Map<number, string>(),
327 │     deprecatedLineNumbers: isDeprecated ? [0] : [],
328 │   };
329 │   let lineNumber = 1;
330 │ 
331 │   return members.reduce((acc: CodeTableOfContentsData, curr: MemberEntry, index: number) => {
332 │     const setTocData = (entry: DocEntry | MemberEntry, content: string) => {
333 ▶       acc.contents += `${INDENTED_NEW_LINE}${content}`;
334 ▶       acc.codeLineNumbersWithIdentifiers.set(lineNumber, entry.name);
335 ▶       if (isDeprecatedEntry(entry)) {
336 ▶         acc.deprecatedLineNumbers.push(lineNumber);
337 │       }
338 │ 
339 │       lineNumber++;
340 │     };
341 │ 
342 │     if (isClassMethodEntry(curr)) {
343 │       // class methods
344 ▶       if (curr.signatures.length > 0) {
345 ▶         curr.signatures.forEach((signature) => {
346 ▶           setTocData(signature, getMethodCodeLine(signature, curr.memberTags));
347 │         });
348 │       } else {
349 │         // Constructors, methods on interfaces, Decorators
350 ▶         setTocData(curr, getMethodCodeLine(curr.implementation, curr.memberTags));
351 │       }
352 │     } else {
353 │       // class props
354 ▶       setTocData(curr, getCodeLine(curr));
355 │     }
356 │     return acc;
357 │   }, initialMetadata);
358 │ }
```

- 333〜334 行目：メンバー 1 つにつき 1 行で、行の番号にメンバーの名前を結びます。これがコードの行からメンバーのカードへのリンク（`#名前`）になります。
- 344〜347 行目：多重定義のメソッドは型ごとに 1 行です。同じ名前の行は 1 つのまとまりになります。

📄 `angular/adev/shared-docs/pipeline/api-gen/rendering/transforms/code-transforms.mts` L369–407 （▶ の行: 374, 381, 388, 400, 406）

```ts
369 │ /** Map getter, setter and property entry to text */
370 │ function getPropertyCodeLine(member: PropertyEntry): string {
371 │   const isOptional = isOptionalMember(member);
372 │   const tags = getTags(member);
373 │ 
374 ▶   return `${tags.join(SPACE)}${tags.length ? SPACE : ''}${member.name}${markOptional(isOptional)}: ${member.type};`;
375 │ }
376 │ 
377 │ /** Map method entry to text */
378 │ function getMethodCodeLine(member: FunctionSignatureMetadata, memberTags: MemberTags[]): string {
379 │   const generics = makeGenericsText(member.generics);
380 │   return (
381 ▶     `${memberTags.join(SPACE)}${memberTags.length ? ' ' : ''}${member.name}${generics}(` +
382 │     `${member.params.map((param) => mapParamEntry(param)).join(`, `)}` +
383 │     `): ${member.returnType};`
384 │   );
385 │ }
386 │ 
387 │ function getFunctionCodeLine(member: FunctionSignatureMetadata, memberTags: MemberTags[]) {
388 ▶   return `function ${getMethodCodeLine(member, memberTags).trim()}`;
389 │ }
390 │ 
391 │ function mapParamEntry(entry: ParameterEntry) {
392 │   return `${entry.isRestParam ? '...' : ''}${entry.name}${markOptional(entry.isOptional)}: ${
393 │     entry.type
394 │   }`;
395 │ }
396 │ 
397 │ function getGetterCodeLine(member: PropertyEntry): string {
398 │   const tags = getTags(member);
399 │ 
400 ▶   return `${tags.join(SPACE)} get ${member.name}(): ${member.type};`;
401 │ }
402 │ 
403 │ function getSetterCodeLine(member: PropertyEntry): string {
404 │   const tags = getTags(member);
405 │ 
406 ▶   return `${tags.join(SPACE)} set ${member.name}(value: ${member.type});`;
407 │ }
```

📄 `angular/adev/shared-docs/pipeline/api-gen/rendering/transforms/code-transforms.mts` L409–434 （▶ の行: 420–423, 428–429, 431）

```ts
409 │ function markOptional(isOptional: boolean): string {
410 │   return isOptional ? '?' : '';
411 │ }
412 │ 
413 │ function isOptionalMember(member: PropertyEntry): boolean {
414 │   return member.memberTags.some((tag) => tag === 'optional');
415 │ }
416 │ 
417 │ function getTags(member: PropertyEntry): string[] {
418 │   return member.memberTags
419 │     .map((tag) => {
420 ▶       if (tag === 'input') {
421 ▶         return !member.inputAlias || member.name === member.inputAlias
422 ▶           ? '@Input()'
423 ▶           : `@Input('${member.inputAlias}')`;
424 │       } else if (tag === 'output') {
425 │         return !member.outputAlias || member.name === member.outputAlias
426 │           ? '@Output()'
427 │           : `@Output('${member.outputAlias}')`;
428 ▶       } else if (tag === 'optional') {
429 ▶         return '';
430 │       }
431 ▶       return tag;
432 │     })
433 │     .filter((tag) => !!tag);
434 │ }
```

- 374 行目：プロパティは「タグ 名前?: 型;」です。420〜427 行目で `input` と `output` のタグは `@Input()` と `@Output()` の文字になります。`input()` と `output()` で書いたメンバーも同じタグなので、`readonly @Input() text: InputSignal<string>;` になります（8 節）。main は 2026-09-04 の 459aafb2fc0 で `readonly text = input.required<string>();` の形にしました。
- 400・406 行目：getter と setter は、タグが無くても先頭に空白を 1 つ付けます。8 節の `placement` の行が 1 文字ずれるのはこのためで、main も同じです。
- 381 行目：メソッドは `memberTags` をそのまま並べます。428〜429 行目のように `optional` を消す段が無いので、インターフェースの任意のメソッドは `optional onShow(): void;` になります（main も同じ）。

📄 `angular/adev/shared-docs/pipeline/api-gen/rendering/transforms/code-transforms.mts` L504–536 （▶ の行: 508, 510, 513, 517, 522, 525–526, 532）

```ts
504 │   if (isClassEntry(entry) || isInterfaceEntry(entry)) {
505 │     const generics = makeGenericsText(entry.generics);
506 │     const extendsStr = formatExtendsClause(entry.extends);
507 │     const implementsStr =
508 ▶       entry.implements.length > 0 ? ` implements ${entry.implements.join(' ,')}` : '';
509 │ 
510 ▶     const signature = `${entry.name}${generics}${extendsStr}${implementsStr}`.replaceAll('\n', '');
511 │     if (isClassEntry(entry)) {
512 │       const abstractPrefix = entry.isAbstract ? 'abstract ' : '';
513 ▶       appendFirstAndLastLines(codeTocData, `${abstractPrefix}class ${signature} {`, `\n}`);
514 │     }
515 │ 
516 │     if (isInterfaceEntry(entry)) {
517 ▶       appendFirstAndLastLines(codeTocData, `interface ${signature} {`, `\n}`);
518 │     }
519 │   }
520 │ 
521 │   if (isEnumEntry(entry)) {
522 ▶     appendFirstAndLastLines(codeTocData, `enum ${entry.name} {`, `\n}`);
523 │   }
524 │   if (isDecoratorEntry(entry)) {
525 ▶     if (isClassLikeDecorator(entry)) {
526 ▶       appendFirstAndLastLines(codeTocData, `class ${entry.name} {`, `\n}`);
527 │     } else {
528 │       let lines = splitLines(codeTocData.contents);
529 │       if (lines.length === 0) {
530 │         codeTocData.contents = `function ${entry.name}()`;
531 │       } else {
532 ▶         codeTocData.contents = lines.map((line) => `function ${entry.name}(${line})`).join('\n');
533 │       }
534 │     }
535 │   }
536 │ }
```

- 508 行目：`implements` を `' ,'` でつなぐので、`class Tooltip implements OnInit ,OnDestroy {` になります。main にも同じ式が残っています。
- 525〜533 行目：デコレーターは、クラスのように書くもの（`@Component({…})`）と関数のように書くものに分けます。

## 6. メンバーを並べる

📄 `angular/adev/shared-docs/pipeline/api-gen/rendering/transforms/member-transforms.mts` L32–56 （▶ の行: 33–34, 36–37, 39–40, 48, 53–54）

```ts
32 │ const lifecycleMethods = [
33 ▶   'ngAfterContentChecked',
34 ▶   'ngAfterContentChecked',
35 │   'ngAfterContentInit',
36 ▶   'ngAfterViewChecked',
37 ▶   'ngAfterViewChecked',
38 │   'ngAfterViewInit',
39 ▶   'ngDoCheck',
40 ▶   'ngDoCheck',
41 │   'ngOnChanges',
42 │   'ngOnDestroy',
43 │   'ngOnInit',
44 │ ];
45 │ 
46 │ /** Gets a list of members with Angular lifecycle methods removed. */
47 │ export function filterLifecycleMethods(members: MemberEntry[]): MemberEntry[] {
48 ▶   return members.filter((m) => !lifecycleMethods.includes(m.name));
49 │ }
50 │ 
51 │ /** Filters out members that come from merged namespace declarations. */
52 │ export function filterMergedNamespaceMembers(members: MemberEntry[]): MemberEntry[] {
53 ▶   return members.filter(
54 ▶     (m) => m.memberType !== MemberType.Interface && m.memberType !== MemberType.TypeAlias,
55 │   );
56 │ }
```

- 32〜44 行目：コードの行に出さないライフサイクルのメソッドの名前です。33〜34・36〜37・39〜40 行目が同じ名前の 2 回目で、`includes` で引くだけなので害はありません。main も同じです。
- 52〜55 行目：namespace の中身（インターフェースと型の別名のメンバー）を落とす関数です。

📄 `angular/adev/shared-docs/pipeline/api-gen/rendering/transforms/member-transforms.mts` L58–81 （▶ の行: 65–66, 71–73, 78–79）

```ts
58 │ /** Merges getter and setter entries with the same name into a single entry. */
59 │ export function mergeGettersAndSetters(members: MemberEntry[]): MemberEntry[] {
60 │   const getters = new Set<string>();
61 │   const setters = new Set<string>();
62 │ 
63 │   // Note all getter and setter names for the class.
64 │   for (const member of members) {
65 ▶     if (member.memberType === MemberType.Getter) getters.add(member.name);
66 ▶     if (member.memberType === MemberType.Setter) setters.add(member.name);
67 │   }
68 │ 
69 │   // Mark getter-only members as `readonly`.
70 │   for (const member of members) {
71 ▶     if (member.memberType === MemberType.Getter && !setters.has(member.name)) {
72 ▶       member.memberType = MemberType.Property;
73 ▶       member.memberTags.push(MemberTags.Readonly);
74 │     }
75 │   }
76 │ 
77 │   // Filter out setters that have a corresponding getter.
78 ▶   return members.filter(
79 ▶     (member) => member.memberType !== MemberType.Setter || !getters.has(member.name),
80 │   );
81 │ }
```

1. **71〜74 行目**

   setter の無い getter は、プロパティに変えて `readonly` を付けます。渡された配列の中の Entry そのものを書き換えます。
2. **78〜80 行目**

   getter のある setter を落とし、getter と setter の組は getter の 1 つにします。

この 2 つの関数と 52〜55 行目を呼ぶのは、code-transforms.mts の `mapDocEntryToCode`（5 節のコードの行を作る関数）だけです。メンバーのカードは次の `addRenderableMembers` が作り、まとめも除外もしません。クラスでは `addRenderableMembers` のあとに `addRenderableCodeToc` が走り、71〜74 行目がカードと同じメンバーの Entry を書き換えるので、getter だけのメンバーはカードでもプロパティになります。getter と setter の組は、カードが 2 枚、同じ `id` で並びます（8 節のデモ、[第 10 回](10-apid-rendering.md)のデモの HTML）。

📄 `angular/adev/shared-docs/pipeline/api-gen/rendering/transforms/member-transforms.mts` L89–120 （▶ の行: 96, 98–99, 107–110）

```ts
 89 │ export async function addRenderableMembers<T extends HasMembers & HasModuleName & HasRepo>(
 90 │   entry: T,
 91 │   parentName: string,
 92 │ ): Promise<T & HasRenderableMembers> {
 93 │   const members = (
 94 │     await Promise.all(
 95 │       entry.members
 96 ▶         .filter((member) => !isHiddenEntry(member))
 97 │         .map((member) => {
 98 ▶           if (member.memberType === MemberType.Interface) {
 99 ▶             return addRenderableCodeToc(
100 │               addModuleName(member as DocEntry & MemberEntry, entry.moduleName),
101 │             );
102 │           } else {
103 │             return addModuleName(member, entry.moduleName);
104 │           }
105 │         }),
106 │     )
107 ▶   ).map((member) =>
108 ▶     addDisplayName(
109 ▶       setEntryFlags(
110 ▶         addHtmlDescription(addHtmlUsageNotes(addHtmlJsDocTagComments(addRepo(member, entry.repo)))),
111 │       ),
112 │       parentName,
113 │     ),
114 │   );
115 │ 
116 │   return {
117 │     ...entry,
118 │     members,
119 │   };
120 │ }
```

96 行目：メンバーも `docs-private` なら落とします。107〜113 行目：メンバー 1 つずつに、1・4 節と同じ説明・usage notes・タグ・状態の変換をかけます。

## 7. 色付けと CSS のクラス

📄 `angular/adev/shared-docs/pipeline/api-gen/rendering/shiki/shiki.mts` L11–49 （▶ の行: 16–17, 20–21, 37, 42, 44, 47）

```ts
11 │ /**
12 │  * Singleton instance of the Shiki highlighter used during API page generation.
13 │  *
14 │  * TODO: Consider removing this singleton pattern if we find a better alternative.
15 │  */
16 ▶ let highlighter: HighlighterGeneric<any, any>;
17 ▶ export function setHighlighterInstance(instance: HighlighterGeneric<any, any>) {
18 │   highlighter = instance;
19 │ }
20 ▶ export function getHighlighterInstance(): HighlighterGeneric<any, any> {
21 ▶   if (!highlighter) {
22 │     throw new Error(
23 │       'Shiki highlighter has not been initialized. Make sure to call `setHighlighterInstance`.',
24 │     );
25 │   }
26 │   return highlighter;
27 │ }
28 │ 
29 │ /**
30 │  * This function is used to post-process the HTML generated by Shiki
31 │  */
32 │ export function replaceKeywordFromShikiHtml(
33 │   keyword: string,
34 │   shikiHtml: string,
35 │   replaceWith: string,
36 │ ): string {
37 ▶   const keywordElement = `<[^>]*>(?:${keyword})<\\/\\w+>`;
38 │ 
39 │   return (
40 │     shikiHtml
41 │       // Linking an identifier causes Shiki to emit the space before it as a separate element.
42 ▶       .replace(new RegExp(`(${keywordElement})<[^>]*>\\s+<\\/\\w+>`, 'g'), '$1')
43 │       // Without a link, Shiki includes the space in the identifier's element instead.
44 ▶       .replace(new RegExp(`(${keywordElement}<[^>]*>)\\s+(?=[^<\\s]+<\\/\\w+>)`, 'g'), '$1')
45 │       // Shiki requires the keywords (eg. function,interface) for highlighting signatures
46 │       // here we are replacing it
47 ▶       .replace(new RegExp(keywordElement, 'g'), replaceWith)
48 │   );
49 │ }
```

- 16〜27 行目：shiki はプロセスに 1 つで、[第 10 回](10-apid-rendering.md)の index.mts の `main` の頭で置きます。spec でも `setHighlighterInstance` を呼ばないと 22 行目で投げます。
- 37〜47 行目：`class`・`function` のキーワードの要素と、その後ろの空白を消してから、`@` に置き換えます。

📄 `angular/adev/shared-docs/pipeline/api-gen/rendering/styling/css-classes.mts` L9–28 （▶ の行: 9, 14–16, 21, 24）

```ts
 9 ▶ export const API_REFERENCE_CONTAINER = 'docs-api';
10 │ 
11 │ export const PARAM_KEYWORD_CLASS_NAME = 'docs-param-keyword';
12 │ export const PARAM_GROUP_CLASS_NAME = 'docs-param-group';
13 │ 
14 ▶ export const REFERENCE_MEMBERS = 'docs-reference-members';
15 ▶ export const REFERENCE_DEPRECATED = 'docs-reference-deprecated';
16 ▶ export const REFERENCE_MEMBER_CARD = 'docs-reference-member-card';
17 │ export const REFERENCE_MEMBER_CARD_HEADER = 'docs-reference-card-header';
18 │ export const REFERENCE_MEMBER_CARD_BODY = 'docs-reference-card-body';
19 │ export const REFERENCE_MEMBER_CARD_ITEM = 'docs-reference-card-item';
20 │ 
21 ▶ export const HEADER_CLASS_NAME = 'docs-reference-header';
22 │ export const HEADER_ENTRY_CATEGORY = 'docs-reference-category';
23 │ export const HEADER_ENTRY_TITLE = 'docs-reference-title';
24 ▶ export const HEADER_ENTRY_LABEL = 'docs-api-item-label';
25 │ 
26 │ export const SECTION_CONTAINER = 'docs-reference-section';
27 │ export const SECTION_HEADING = 'docs-reference-section-heading';
28 │ export const SECTION_SUB_HEADING = 'docs-reference-section-heading--sub';
```

テンプレートが付ける CSS のクラスの名前です。スタイルそのものは adev のアプリの側にあり、描画の HTML はクラスの名前だけを持ちます（[第 10 回](10-apid-rendering.md)のデモの HTML の `docs-api` など）。

## 8. デモ：変換の関数を 1 つずつ呼ぶ

> **🧪 記録：rendering の変換（8576f161ae4 と main 74961c66242）**
>
> 記録のスクリプトは、本物の抽出で作った demo-ui と demo-edge の JSON の Entry ごとに、addHtmlDescription・addHtmlUsageNotes・addHtmlJsDocTagComments・addHtmlAdditionalLinks・setEntryFlags・mergeGettersAndSetters・filterLifecycleMethods・addRenderableCodeToc を 1 つずつ呼びました。同じスクリプトを、8576f161ae4 と main のそれぞれのソースで束ねて動かしています。ルートの表には guide/signals と guide/tooltip の 2 つを入れました。
>
> addHtmlDescription（58〜85 行目）と convertLinks（312〜322 行目）。Tooltip の Entry で。
>
> （ボタンで動かすデモです。Markdown では説明だけを載せています。）

- 「Tooltip のメンバー」：コードの行では、`visible` は getter だけなのでプロパティと `readonly` に、`placement` は getter と setter が 1 つに、`ngOnInit` と `ngOnDestroy` は消えます。メンバーのカードには 4 つとも残ります。
- 「つまずく書き方」の「大文字違いのリンク」と「無い手引き」は、どちらの版でも 3 節で投げ、Bazel のアクションが止まります。
- 「@see のいろいろ」：8576f161ae4 では絶対の URL と名前だけの行が消えてピルが 2 つ、main では絶対の URL の行で投げます。

📄 `demo-edge.ts（つまずく書き方の入力）`

```
/**
 * {@link Missing} を指す説明。
 */
export function linkToUnknown(): void {}

/**
 * {@link guide/signals} と相対で書いた説明。
 */
export function relativeLink(): void {}

/**
 * {@link /guide/signals} と {@link /guide/signals 手引き} と {@link https://angular.dev 外のページ}。
 */
export function absoluteLinks(): void {}

/**
 * [大文字を間違えたリンク](/api/demo-edge/plainsee) です。
 */
export function wrongCase(): void {}

/**
 * [無い手引き](/guide/nothing) です。
 */
export function unknownGuide(): void {}

/**
 * 関連は下の行に書く。
 *
 * @see plainSee
 * @see https://angular.dev/guide/signals
 * @see [手引き](/guide/tooltip)
 * @see {@link relativeLink 相対の例}
 */
export function plainSee(): void {}

```

📄 `記録のスクリプト（driver.mts。steps の枝）`

```
// 本物の rendering（processing.mts・rendering.mts・transforms）に EntryCollection を通す。
// index.mts の main は引数ファイルと書き出しが要るので、同じ順の呼び出しをここで並べる（38〜44・148〜163 行目と同じ）。
import {readFileSync} from 'node:fs';
import {getRenderable} from '~/angular-research/angular/adev/shared-docs/pipeline/api-gen/rendering/processing.mts';
import {renderEntry} from '~/angular-research/angular/adev/shared-docs/pipeline/api-gen/rendering/rendering.mts';
import {setCurrentSymbol, setSymbolMembers, setSymbols} from '~/angular-research/angular/adev/shared-docs/pipeline/api-gen/rendering/symbol-context.mts';
import {setDefinedRoutes} from '~/angular-research/angular/adev/shared-docs/pipeline/api-gen/rendering/defined-routes-context.mts';
import {isCliEntry, isHiddenEntry} from '~/angular-research/angular/adev/shared-docs/pipeline/api-gen/rendering/entities/categorization.mts';
import {initHighlighter} from '~/angular-research/angular/adev/shared-docs/pipeline/shared/shiki.mts';
import {setHighlighterInstance} from '~/angular-research/angular/adev/shared-docs/pipeline/api-gen/rendering/shiki/shiki.mts';
import {
  addHtmlAdditionalLinks, addHtmlDescription, addHtmlJsDocTagComments, addHtmlUsageNotes, setEntryFlags, getHtmlForJsDocText,
} from '~/angular-research/angular/adev/shared-docs/pipeline/api-gen/rendering/transforms/jsdoc-transforms.mts';
import {addRenderableCodeToc} from '~/angular-research/angular/adev/shared-docs/pipeline/api-gen/rendering/transforms/code-transforms.mts';
import {mergeGettersAndSetters, filterLifecycleMethods} from '~/angular-research/angular/adev/shared-docs/pipeline/api-gen/rendering/transforms/member-transforms.mts';

const [, , jsonPath, mode, routes, only] = process.argv;
setHighlighterInstance(await initHighlighter());
setDefinedRoutes(JSON.parse(routes ?? '[]'));
const raw = JSON.parse(readFileSync(jsonPath, 'utf8'));
const symbols = Object.fromEntries((raw.symbols ?? []).map(([s, m]: [string, string]) => [s, m.slice(9)]));
setSymbols(symbols);
const idx = new Map<string, Set<string>>();
for (const e of raw.entries) if (Array.isArray(e.members) && e.members.length) idx.set(e.name, new Set(e.members.map((m: any) => m.name)));
setSymbolMembers(idx);
const plain = (h: string) => h.replace(/<[^>]+>/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&#x3C;/g, '<').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&');
const ser = (v: any): any => v instanceof Map ? Object.fromEntries([...v].map(([k, x]) => [k, ser(x)])) : Array.isArray(v) ? v.map(ser) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, ser(x)])) : v;
const out: any[] = [];
for (const entry of raw.entries) {
  if (only && entry.name !== only) continue;
  if (!isCliEntry(entry) && isHiddenEntry(entry)) { out.push({name: entry.name, hidden: true}); continue; }
  setCurrentSymbol(entry.name);
  try {
    if (mode === 'render') {
      const renderable: any = await getRenderable(entry, raw.moduleName, raw.repo);
      const html = renderEntry(renderable);
      const lines = renderable.codeLinesGroups ? [...renderable.codeLinesGroups].flatMap(([id, ls]: any) => ls.map((l: any) => ({group: id, id: l.id ?? null, deprecated: l.isDeprecated, text: plain(l.contents)}))) : [];
      out.push({name: entry.name, entryType: entry.entryType, keys: Object.keys(renderable), lines, formatted: renderable.formattedCode ? plain(renderable.formattedCode) : null, renderable: ser(renderable), html});
    } else {
      const before = structuredClone(entry);
      const withName = {...entry, moduleName: raw.moduleName};
      const d: any = addHtmlDescription(withName);
      const u: any = addHtmlUsageNotes(entry);
      const t: any = addHtmlJsDocTagComments(withName);
      const l: any = addHtmlAdditionalLinks(withName);
      const f: any = setEntryFlags(withName);
      let membersBefore = null, membersAfter = null;
      if (Array.isArray(entry.members)) {
        membersBefore = structuredClone(entry.members).map((m: any) => ({name: m.name, memberType: m.memberType, memberTags: m.memberTags}));
        membersAfter = filterLifecycleMethods(mergeGettersAndSetters(structuredClone(entry.members))).map((m: any) => ({name: m.name, memberType: m.memberType, memberTags: m.memberTags}));
      }
      const toc: any = await addRenderableCodeToc(structuredClone(withName));
      const lines = [...toc.codeLinesGroups].flatMap(([id, ls]: any) => ls.map((x: any) => ({group: id, id: x.id ?? null, deprecated: x.isDeprecated, text: plain(x.contents)})));
      out.push({
        name: entry.name, entryType: entry.entryType,
        description: before.description, htmlDescription: d.htmlDescription, shortHtmlDescription: d.shortHtmlDescription,
        tags: before.jsdocTags, htmlTags: t.jsdocTags.map((x: any) => ({name: x.name, htmlComment: x.htmlComment})),
        htmlUsageNotes: u.htmlUsageNotes, additionalLinks: l.additionalLinks,
        flags: {deprecated: f.deprecated, deprecationMessage: f.deprecationMessage, developerPreview: f.developerPreview, experimental: f.experimental, stable: f.stable},
        membersBefore, membersAfter, lines, formatted: toc.formattedCode ? plain(toc.formattedCode) : null,
      });
    }
  } catch (e: any) {
    out.push({name: entry.name, error: String(e?.message ?? e)});
  }
}
console.log(JSON.stringify(out));

```

## テストと直し方

- spec は test/transforms/jsdoc-transforms.spec.mts の 20 の it（`addHtmlAdditionalLinks` の 14、`addHtmlDescription` の 5、多重定義の deprecated の 1）と、code-transforms.spec.mts の 13 の it（`formatExtendsClause` の 5、`makeGenericsText` の 8）です。リンクの確かめ（3 節）は、大文字違い・無いメンバー・無い手引き・無い見出しをどれも固めています。
- 固めていないもの：2 節の 352 行目の「いまの名前.名前」、5 節のコードの行の文字（getter の空白、`' ,'`、`optional`）、6 節の `mergeGettersAndSetters` と、getter と setter のカードが同じ `id` で 2 枚になること（member-transforms には spec が無い）。

📄 `angular/adev/shared-docs/pipeline/api-gen/rendering/test/transforms/jsdoc-transforms.spec.mts` L203–216 （▶ の行: 209, 215）

```ts
203 │     it('should throw on invalid relatie @link', () => {
204 │       const entryFn = () =>
205 │         addHtmlAdditionalLinks({
206 │           jsdocTags: [
207 │             {
208 │               name: 'see',
209 ▶               comment: '{@link cli/build ng build}',
210 │             },
211 │           ],
212 │           moduleName: 'test',
213 │         });
214 │ 
215 ▶       expect(entryFn).toThrowError(/Forbidden relative link: cli\/build ng build/);
216 │     });
```

209 行目の入力は `{@link cli/build ng build}` で、名前が `cli/build` なので 329 行目で投げます。ただ、同じ文を JSDoc に書いて本物の抽出を通すと、2 節のとおり `{@link cli /build …}` の形で届くので、spec が見ているのは抽出の出力に無い形です。8576f161ae4 の packages の .ts で `{@link 小文字/…` の書き方は 1 か所（packages/animations/src/players/animation\_group\_player.ts）で、抽出の JSON には出ていませんでした。

📄 `ターミナル（8576f161ae4 の作業木で実行）`

```
cd <作業木>   # 8576f161ae4、pnpm install 済み
pnpm bazel test //adev/shared-docs/pipeline/api-gen/rendering/test:unit_tests \
  --nocache_test_results --test_output=all
# 41 の it のうち、jsdoc-transforms.spec.mts が 20、code-transforms.spec.mts が 13
```

📄 `出力（抜粋。2026-12-06 に実行）`

```
41 specs, 0 failures
//adev/shared-docs/pipeline/api-gen/rendering/test:unit_tests            PASSED in 2.6s
```

1. **コードの行の文字を直すなら**

   508 行目の `' ,'` を `', '` に、400・406 行目は `tags.length` のときだけ空白を付ける形に、381 行目は 428〜429 行目と同じく `optional` を `?` にします。spec は code-transforms.spec.mts に `addRenderableCodeToc` の describe を足し、2 つの `implements`・タグの無い getter・任意のメソッドの行を確かめます。
2. **無い名前を止めるなら**

   352 行目の前で、`getSymbolMembers(currentSymbol)` にその名前があるときだけ「いまの名前.名前」を試します（main の c863e002460 の形）。メンバーの表が無い関数のページでも投げるようにするには、表が無いときも投げます。spec は 31 行目の describe に「関数のページで無い名前を書くと投げる」it を足します。

## 聞かれそうな質問

**Q. {@link} で別のページの見出しを指せますか。**

指せます。`{@link /guide/signals#what-are-signals 文字}` のように `/` から書くと、328〜344 行目の枝で URL になり、ルートの表で見出しまで確かめます。

**Q. @see に外のサイトを書くには。**

`@see [文字](https://…)` のように Markdown のリンクで書きます。URL だけを書くと、8576f161ae4 では消え、main では投げます。

**Q. ページの「API」のコードは、ソースをそのまま写したものですか。**

いいえ。抽出の Entry（名前・型・タグ）から、5 節の関数が 1 行ずつ組み立てた文字です。関数とデコレーターだけは最後に prettier で整えます。

**Q. getter だけのプロパティは、なぜ readonly と出るのですか。**

71〜74 行目で、setter の無い getter をプロパティに変えて `readonly` のタグを足すからです。

**Q. 8576f161ae4 と main で、変換の結果はどれくらい違いますか。**

この記録の範囲では、signal の input と output の行（459aafb2fc0）と、絶対の URL の @see（238236ecd39）の 2 つでした。無い名前への {@link}、getter の空白、`' ,'`、`optional` の行は同じでした。

## 読み終えて

- 説明・usage notes・タグは、リンクを確かめ、{@link} を &lt;a&gt; にしてから、ガイドと同じ marked と shiki で HTML になる。
- 表に無い名前の {@link} は「いまの名前#名前」になり、8576f161ae4 では止まらない。
- @see は Markdown のリンクか {@link} だけがピルになり、ほかは捨てる（main は絶対の URL で投げる）。
- ページの頭のコードは、メンバーごとに 1 行ずつ文字で組み立て、行とメンバーのカードを名前で結ぶ。
- コードの行では、getter と setter は 1 つに、getter だけなら readonly に、ライフサイクルのメソッドは消して並べる。メンバーのカードは消さずに並べる。

---

← 前: [HTML への描画：rendering の入口と Renderable](10-apid-rendering.md)  
次: [spec と issue を読む：抽出と描画を固めているもの](12-apid-tests-issues.md) →
