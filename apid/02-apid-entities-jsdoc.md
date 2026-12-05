[目次](../README.md) › [API ドキュメントの抽出：ngtsc/docs と angular.dev の api-gen を行で読む](README.md) › 第 2 回 / 全 12 回

# DocEntry の型と JSDoc の読み方

> docs/src/entities.ts の EntryType・MemberType・MemberTags・DecoratorType と各 Entry の形、JSON に何が入るか。jsdoc\_extractor.ts が説明文とタグ（@param・@see・@usageNotes・@deprecated など）を取り出す方法、コメントの中の @Component のような書き方をタグと間違えないためのエスケープ、rawComment の扱い。

angular/angular · 読了 約 12 分 · 発展

---

この章で分かること：抽出が書き出す JSON の形（entities.ts の `DocEntry` と、その仲間の型・enum）と、どの欄に何が入るかです。そして、すべての抽出の関数が使う jsdoc\_extractor.ts の 3 つの関数が、JSDoc から説明文（`description`）・タグ（`jsdocTags`）・生のコメント（`rawComment`）をどう取り出すかを、1 行ずつ読みます。本文に `@Component` と書いた JSDoc を、TypeScript がタグと読み違えないようにする「エスケープ」の仕組みもここで読みます。

読む対象は packages/compiler-cli/src/ngtsc/docs/src/entities.ts と jsdoc\_extractor.ts です。Entry を作る流れの全体は[第 1 回](01-apid-extractor.md)で読みました。

1. [1. getApiDocumentation と DocsExtractor](01-apid-extractor.md)
2. **2. DocEntry の型と JSDoc**（この章）
3. [3. クラスのメンバー](03-apid-members.md)
4. [4. クラス・ディレクティブ・パイプ](04-apid-class-directive.md)
5. [5. 関数と initializer API](05-apid-functions.md)
6. [6. 定数・enum・デコレーター](06-apid-constants-decorators.md)
7. [7. Bazel の抽出ルール](07-apid-bazel-extract.md)
8. [8. コード例の差し込み](08-apid-code-examples.md)
9. [9. API のマニフェスト](09-apid-manifest.md)
10. [10. HTML への描画](10-apid-rendering.md)
11. [11. 描画の変換](11-apid-transforms.md)
12. [12. spec と issue](12-apid-tests-issues.md)

## 1. JSON の箱と、Entry の種類

📄 `angular/packages/compiler-cli/src/ngtsc/docs/src/entities.ts` L9–41 （▶ の行: 10, 14, 17, 19, 21, 25–26, 31, 35, 38–40）

```ts
 9 │ /** The JSON data file format for extracted API reference info. */
10 ▶ export interface EntryCollection {
11 │   moduleName: string;
12 │ 
13 │   // The normalized name is shared so rendering and manifest use the same common field
14 ▶   normalizedModuleName: string;
15 │ 
16 │   moduleLabel: string;
17 ▶   entries: DocEntry[];
18 │ 
19 ▶   repo: string; // The github repo
20 │ 
21 ▶   symbols?: string[][];
22 │ }
23 │ 
24 │ /** Type of top-level documentation entry. */
25 ▶ export enum EntryType {
26 ▶   Block = 'block',
27 │   Component = 'component',
28 │   Constant = 'constant',
29 │   Decorator = 'decorator',
30 │   Directive = 'directive',
31 ▶   Element = 'element',
32 │   Enum = 'enum',
33 │   Function = 'function',
34 │   Interface = 'interface',
35 ▶   NgModule = 'ng_module',
36 │   Pipe = 'pipe',
37 │   TypeAlias = 'type_alias',
38 ▶   UndecoratedClass = 'undecorated_class',
39 ▶   InitializerApiFunction = 'initializer_api_function',
40 ▶   Namespace = 'namespace',
41 │ }
```

1. **10〜22 行目：パッケージ 1 つ分の箱**

   `EntryCollection` は 1 つの入口（@angular/core など）の JSON ファイルの形です。ただし ngtsc/docs はこの箱を作りません。`getApiDocumentation` が返すのは `entries` と `symbols` だけで、`moduleName`・`repo` などを足して箱に詰めるのは adev/shared-docs/pipeline/api-gen/extraction/index.mts の 99〜114 行目です（[第 7 回](07-apid-bazel-extract.md)）。21 行目の `symbols?: string[][]` は、記号の `Map` を `[名前, パッケージ]` の配列にしたものです。
2. **25〜41 行目：Entry の種類**

   値は JSON にそのまま入る文字列です（`NgModule` は `'ng_module'`）。15 種類のうち、26 行目の `Block`（`@if` などのブロック）と 31 行目の `Element`（`ng-container` など）は ngtsc/docs のどこからも作られません。それらは tools/manual\_api\_docs の blocks/・elements/ にある Markdown から、別の Bazel のルールが同じ形の JSON を作ります。38 行目の `UndecoratedClass` は「Angular のデコレーターが無いクラス」で、ふつうのクラスはこれになります。

📄 `angular/packages/compiler-cli/src/ngtsc/docs/src/entities.ts` L43–70 （▶ の行: 44, 49–51, 54, 61, 66–69）

```ts
43 │ /** Types of class members */
44 ▶ export enum MemberType {
45 │   Property = 'property',
46 │   Method = 'method',
47 │   Getter = 'getter',
48 │   Setter = 'setter',
49 ▶   EnumItem = 'enum_item',
50 ▶   Interface = 'interface',
51 ▶   TypeAlias = 'type_alias',
52 │ }
53 │ 
54 ▶ export enum DecoratorType {
55 │   Class = 'class',
56 │   Member = 'member',
57 │   Parameter = 'parameter',
58 │ }
59 │ 
60 │ /** Informational tags applicable to class members. */
61 ▶ export enum MemberTags {
62 │   Abstract = 'abstract',
63 │   Static = 'static',
64 │   Readonly = 'readonly',
65 │   Protected = 'protected',
66 ▶   Optional = 'optional',
67 ▶   Input = 'input',
68 ▶   Output = 'output',
69 ▶   Inherited = 'override',
70 │ }
```

`MemberType` の 50〜51 行目（`Interface`・`TypeAlias`）は、namespace の中の型をメンバーとして足すときだけ使います（[第 6 回](06-apid-constants-decorators.md)）。`MemberTags` の 69 行目は名前が `Inherited`（継承した）なのに、値は `'override'` です。JSON には `"override"` と入り、描画もこの文字を出します。親から受け継いだだけで上書きしていないメンバーにも付きます（[第 3 回](03-apid-members.md)のデモ）。

## 2. すべての Entry に共通の欄

📄 `angular/packages/compiler-cli/src/ngtsc/docs/src/entities.ts` L72–103 （▶ の行: 73–75, 79, 85, 91, 96–102）

```ts
 72 │ /** Documentation entity for single JsDoc tag. */
 73 ▶ export interface JsDocTagEntry {
 74 ▶   name: string;
 75 ▶   comment: string;
 76 │ }
 77 │ 
 78 │ /** Documentation entity for single generic parameter. */
 79 ▶ export interface GenericEntry {
 80 │   name: string;
 81 │   constraint: string | undefined;
 82 │   default: string | undefined;
 83 │ }
 84 │ 
 85 ▶ export interface SourceEntry {
 86 │   filePath: string;
 87 │   startLine: number;
 88 │   endLine: number;
 89 │ }
 90 │ 
 91 ▶ export interface DocEntryWithSourceInfo extends DocEntry {
 92 │   source: SourceEntry;
 93 │ }
 94 │ 
 95 │ /** Base type for all documentation entities. */
 96 ▶ export interface DocEntry {
 97 ▶   entryType: EntryType;
 98 ▶   aliases?: string[];
 99 ▶   name: string;
100 ▶   description: string;
101 ▶   rawComment: string;
102 ▶   jsdocTags: JsDocTagEntry[];
103 │ }
```

1. **96〜103 行目：5 つの欄と aliases**

   どの Entry も `entryType`・`name`・`description`・`rawComment`・`jsdocTags` を持ちます。`description` はタグより前の本文、`jsdocTags` はタグの一覧、`rawComment` は `/**` から `*/` までの元の文字列です（3 節）。98 行目の `aliases` は、ディレクティブのセレクターから取った別名だけが入ります（[第 4 回](04-apid-class-directive.md)）。
2. **73〜76 行目：タグは名前と文だけ**

   `@param a 1 つ目の数` は `{name: 'param', comment: '1 つ目の数'}` になり、引数の名前 `a` は落ちます。デモの「@param・@returns・@see」で、引数ごとの説明は `implementation.params[].description` の側に入っています。
3. **85〜93 行目：source は後から足す**

   `DocEntryWithSourceInfo` の `source` は、抽出の関数ではなく `extractAll` が最後に足します（[第 1 回](01-apid-extractor.md)）。namespace の中の Entry には付きません。

## 3. 種類ごとの形

📄 `angular/packages/compiler-cli/src/ngtsc/docs/src/entities.ts` L105–136 （▶ の行: 106–107, 111, 113, 117–118, 121–122, 126, 129, 135）

```ts
105 │ /** Documentation entity for a constant. */
106 ▶ export interface ConstantEntry extends DocEntry {
107 ▶   type: string;
108 │ }
109 │ 
110 │ /** Documentation entity for a type alias. */
111 ▶ export interface TypeAliasEntry extends ConstantEntry {
112 │   generics: GenericEntry[];
113 ▶   members: MemberEntry[]; // For merged namespaces
114 │ }
115 │ 
116 │ /** Documentation entity for a TypeScript class. */
117 ▶ export interface ClassEntry extends DocEntry {
118 ▶   isAbstract: boolean;
119 │   members: MemberEntry[];
120 │   generics: GenericEntry[];
121 ▶   extends?: string;
122 ▶   implements: string[];
123 │ }
124 │ 
125 │ /** Documentation entity for a TypeScript interface. */
126 ▶ export interface InterfaceEntry extends DocEntry {
127 │   members: MemberEntry[];
128 │   generics: GenericEntry[];
129 ▶   extends: string[];
130 │   implements: string[];
131 │ }
132 │ 
133 │ /** Documentation entity for a TypeScript enum. */
134 │ export interface EnumEntry extends DocEntry {
135 ▶   members: EnumMemberEntry[];
136 │ }
```

📄 `angular/packages/compiler-cli/src/ngtsc/docs/src/entities.ts` L138–172 （▶ の行: 139–140, 142, 145, 152–155, 158–159, 161–162, 165, 168, 171）

```ts
138 │ /** Documentation entity for an Angular decorator. */
139 ▶ export interface DecoratorEntry extends DocEntry {
140 ▶   decoratorType: DecoratorType;
141 │   // Used when the decorator matches 1-to-1 an Interface, ex: Component, Interface
142 ▶   members: PropertyEntry[] | null;
143 │ 
144 │   // For all other cases, the decorator is akin to a function
145 ▶   signatures: {
146 │     parameters: ParameterEntry[];
147 │     jsdocTags: JsDocTagEntry[];
148 │   }[];
149 │ }
150 │ 
151 │ /** Documentation entity for an Angular directives and components. */
152 ▶ export interface DirectiveEntry extends ClassEntry {
153 ▶   selector: string;
154 ▶   exportAs: string[];
155 ▶   isStandalone: boolean;
156 │ }
157 │ 
158 ▶ export interface PipeEntry extends ClassEntry {
159 ▶   pipeName: string | null;
160 │   isStandalone: boolean;
161 ▶   usage: string;
162 ▶   isPure: boolean;
163 │ }
164 │ 
165 ▶ export interface FunctionSignatureMetadata extends DocEntry {
166 │   params: ParameterEntry[];
167 │   returnType: string;
168 ▶   returnDescription?: string;
169 │ 
170 │   generics: GenericEntry[];
171 ▶   isNewType: boolean;
172 │ }
```

- 111 行目：`TypeAliasEntry` は `ConstantEntry` を広げた形で、113 行目の `members` は「namespace と合わせたとき」のためにあります（ふだんは空）。
- 121 行目と 129 行目：クラスの `extends` は文字列 1 つ（無ければ欄ごと無い）、インターフェースの `extends` は配列です。
- 142 行目と 145 行目：デコレーターは「オプションのインターフェースのようなもの」なら `members`、「関数のようなもの」なら `members: null` と `signatures` です（[第 6 回](06-apid-constants-decorators.md)）。
- 152〜163 行目：ディレクティブ・コンポーネントとパイプは `ClassEntry` を広げ、セレクターやパイプの名前、使い方の文字列（161 行目の `usage`）を足します（[第 4 回](04-apid-class-directive.md)）。
- 165〜172 行目：`FunctionSignatureMetadata` は `DocEntry` を広げた「1 つのシグネチャ」で、多重定義の 1 つずつと実装がこの形です（[第 5 回](05-apid-functions.md)）。

📄 `angular/packages/compiler-cli/src/ngtsc/docs/src/entities.ts` L174–213 （▶ の行: 175, 177–180, 186, 190, 192–194, 198, 207, 211–212）

```ts
174 │ /** Sub-entry for a single class or enum member. */
175 ▶ export interface MemberEntry {
176 │   name: string;
177 ▶   memberType: MemberType;
178 ▶   memberTags: MemberTags[];
179 ▶   description: string;
180 ▶   jsdocTags: JsDocTagEntry[];
181 │ }
182 │ 
183 │ /** Sub-entry for an enum member. */
184 │ export interface EnumMemberEntry extends MemberEntry {
185 │   type: string;
186 ▶   value: string;
187 │ }
188 │ 
189 │ /** Sub-entry for a class property. */
190 ▶ export interface PropertyEntry extends MemberEntry {
191 │   type: string;
192 ▶   inputAlias?: string;
193 ▶   outputAlias?: string;
194 ▶   isRequiredInput?: boolean;
195 │ }
196 │ 
197 │ /** Sub-entry for a class method. */
198 ▶ export type MethodEntry = MemberEntry & FunctionEntry;
199 │ 
200 │ /** Sub-entry for an interface (included via namespace). */
201 │ export type InterfaceMemberEntry = MemberEntry & InterfaceEntry;
202 │ 
203 │ /** Sub-entry for a type alias (included via namespace). */
204 │ export type TypeAliasMemberEntry = MemberEntry & TypeAliasEntry;
205 │ 
206 │ /** Sub-entry for a single function parameter. */
207 ▶ export interface ParameterEntry {
208 │   name: string;
209 │   description: string;
210 │   type: string;
211 ▶   isOptional: boolean;
212 ▶   isRestParam: boolean;
213 │ }
```

📄 `angular/packages/compiler-cli/src/ngtsc/docs/src/entities.ts` L215–230 （▶ の行: 215–217, 221, 223–224, 228–229）

```ts
215 ▶ export type FunctionEntry = FunctionDefinitionEntry &
216 ▶   DocEntry & {
217 ▶     implementation: FunctionSignatureMetadata;
218 │   };
219 │ 
220 │ /** Interface describing a function with overload signatures. */
221 ▶ export interface FunctionDefinitionEntry {
222 │   name: string;
223 ▶   signatures: FunctionSignatureMetadata[];
224 ▶   implementation: FunctionSignatureMetadata | null;
225 │ }
226 │ 
227 │ /** Documentation entity for a TypeScript namespace. */
228 ▶ export interface NamespaceEntry extends DocEntry {
229 ▶   members: DocEntry[];
230 │ }
```

175〜181 行目の `MemberEntry` には `rawComment` がありません。プロパティのメンバーは JSON にも `rawComment` を持たず、メソッドのメンバー（198 行目の `MethodEntry` は `FunctionEntry` との合成）は持ちます。デモの「クラスの Entry の全体」で `count` と `increment` を比べると分かります。215〜218 行目で `FunctionEntry` の `implementation` は必ずあるのに、221〜225 行目の `FunctionDefinitionEntry` では null を許します。null になるのは initializer API の、インターフェースで型を書いたもの（`input` など）です（[第 5 回](05-apid-functions.md)）。

## 4. タグを取り出す：extractJsDocTags

📄 `angular/packages/compiler-cli/src/ngtsc/docs/src/jsdoc_extractor.ts` L13–30 （▶ の行: 17–18, 21–22, 24, 26–27）

```ts
13 │ /**
14 │  * RegExp to match the `@` character follow by any Angular decorator and control flow syntax, used to escape Angular
15 │  * decorators and control flow syntax in JsDoc blocks so that they're not parsed as JsDoc tags.
16 │  */
17 ▶ const angularAtExpression =
18 ▶   /@(?=(Injectable|Component|Directive|Pipe|NgModule|Input|Output|HostBinding|HostListener|Inject|Optional|Self|Host|SkipSelf|ViewChild|ViewChildren|ContentChild|ContentChildren|if|else|for|switch|case|default|empty|defer|placeholder|loading|error|let)\b)/g;
19 │ 
20 │ /** Gets the set of JsDoc tags applied to a node. */
21 ▶ export function extractJsDocTags(node: ts.HasJSDoc): JsDocTagEntry[] {
22 ▶   const escapedNode = getEscapedNode(node);
23 │ 
24 ▶   return ts.getJSDocTags(escapedNode).map((t) => {
25 │     return {
26 ▶       name: t.tagName.getText(),
27 ▶       comment: unescapeAngularDecorators(getJSDocTagComment(t) ?? ''),
28 │     };
29 │   });
30 │ }
```

1. **22 行目：まず「エスケープした写し」を作る**

   JSDoc の文字列を新しいソースファイルに写し、`@Component` などの `@` を別の文字に置き換えてから、TypeScript に読み直させます（5 節）。
2. **24〜29 行目：TypeScript のタグをそのまま写す**

   名前は `tagName.getText()` なので、書いたとおりの大文字・小文字です。デモの「@See と @see」では `"See"` と `"see"` の 2 つの別のタグになりました。描画の側が「関連項目」に使うのは名前が `'see'` のタグだけです（adev の jsdoc-transforms.mts の 41 行目と 253 行目）。core の packages/core/src/authoring/queries.ts の 271 行目（`contentChild` の JSDoc）は `@See` と書いています。

📄 `angular/packages/compiler-cli/src/ngtsc/docs/src/jsdoc_extractor.ts` L32–61 （▶ の行: 34, 41–42, 45, 48, 55–56, 58）

```ts
32 │ /**
33 │  * Gets the comment text from a JSDoc tag
34 ▶  * This wrapper attempts to work around some TS bugs (microsoft/TypeScript#59679, microsoft/TypeScript#63027 etc).
35 │  */
36 │ function getJSDocTagComment(tag: ts.JSDocTag): string | undefined {
37 │   const comment = tag.comment;
38 │   if (comment === undefined) return undefined;
39 │ 
40 │   // If the comment is a string, it might be the result of the TS 5.9 bug where "http" is stripped.
41 ▶   if (typeof comment === 'string') {
42 ▶     if (comment.startsWith('://')) {
43 │       // Try to verify if we can recover "https" or "http" from the raw tag text.
44 │       const rawText = tag.getText();
45 ▶       if (rawText.includes('https' + comment)) {
46 │         return 'https' + comment;
47 │       }
48 ▶       if (rawText.includes('http' + comment)) {
49 │         return 'http' + comment;
50 │       }
51 │     }
52 │     return comment;
53 │   }
54 │ 
55 ▶   let text = ts.getTextOfJSDocComment(comment);
56 ▶   // getTextOfJSDocComment introduces an extra space between the symbol and a trailing ()
57 │   if (text) {
58 ▶     text = text.replace(/ \(\)\}$/, '()}');
59 │   }
60 │   return text;
61 │ }
```

1. **41〜53 行目：消えた http を取り戻す**

   34 行目のコメントが挙げる TypeScript の不具合で、`@see https://…` の文が `://…` から始まって返ってくることがありました。文が `://` で始まるとき、元のタグの文字列に `https` + 文、`http` + 文があるかを見て、頭を足し直します。2026-01-27 の 72dfb4d92a3 で入りました（コミットの文は「TypeScript の側では直されない不具合（microsoft/TypeScript#63027）」）。この記録の typescript 6.0.3 では、デモの `@see https://angular.dev/…` はそのまま返りました。
2. **55〜59 行目：{@link x()} の空白を消す**

   文が節の配列（`{@link}` を含む）なら `getTextOfJSDocComment` でつなぎます。このとき `{@link run()}` が `{@link run ()}` になるので、58 行目で消します。ただし正規表現の最後が `$` なので、**文の最後にある**ときだけです。デモの「{@link x()} の空白」では、`@see {@link run()}` は直り、`@see {@link run()} の説明` は `run ()` のままでした。

## 5. 説明文と生のコメント、エスケープ

📄 `angular/packages/compiler-cli/src/ngtsc/docs/src/jsdoc_extractor.ts` L63–92 （▶ の行: 67–68, 73–74, 77, 79, 81, 88–91）

```ts
63 │ /**
64 │  * Gets the JsDoc description for a node. If the node does not have
65 │  * a description, returns the empty string.
66 │  */
67 ▶ export function extractJsDocDescription(node: ts.HasJSDoc): string {
68 ▶   const escapedNode = getEscapedNode(node);
69 │ 
70 │   // If the node is a top-level statement (const, class, function, etc.), we will get
71 │   // a `ts.JSDoc` here. If the node is a `ts.ParameterDeclaration`, we will get
72 │   // a `ts.JSDocParameterTag`.
73 ▶   const commentOrTag = ts.getJSDocCommentsAndTags(escapedNode).find((d) => {
74 ▶     return ts.isJSDoc(d) || ts.isJSDocParameterTag(d);
75 │   });
76 │ 
77 ▶   const comment = commentOrTag?.comment ?? '';
78 │   const description =
79 ▶     typeof comment === 'string' ? comment : (ts.getTextOfJSDocComment(comment) ?? '');
80 │ 
81 ▶   return unescapeAngularDecorators(description);
82 │ }
83 │ 
84 │ /**
85 │  * Gets the raw JsDoc applied to a node.
86 │  * If the node does not have a JsDoc block, returns the empty string.
87 │  */
88 ▶ export function extractRawJsDoc(node: ts.HasJSDoc): string {
89 ▶   // Assume that any node has at most one JsDoc block.
90 ▶   const comment = ts.getJSDocCommentsAndTags(node).find(ts.isJSDoc)?.getFullText() ?? '';
91 ▶   return unescapeAngularDecorators(comment);
92 │ }
```

1. **73〜75 行目：最初の JSDoc か、引数のタグ**

   ふつうの宣言なら `ts.JSDoc`（ブロック全体）の `comment`、つまりタグより前の本文です。引数（`ParameterDeclaration`）なら、TypeScript が引数に結び付けた `@param` のタグの文です。だから引数の説明は `@param` から取れます。
2. **79 行目：説明文には 58 行目の手当てが無い**

   説明文の側は `getTextOfJSDocComment` の結果をそのまま使います。デモの「{@link x()} の空白」の description は `{@link run ()} を呼びます。` でした。
3. **88〜92 行目：生のコメントはエスケープせずに取る**

   `getFullText()` なので `/**` と `*/` と行頭の `*` を含みます。89 行目のコメントは「JSDoc は高々 1 つと仮定」です。ブロックが 2 つあるとき、TypeScript の `getJSDocCommentsAndTags` は前のブロックからは `@overload` のタグしか返さないので（typescript.js の `filterOwnedJSDocTags`）、デモの「JSDoc が 2 つ」では description も rawComment も**後の**ブロックでした。rawComment は[第 8 回](08-apid-code-examples.md)でコード例を差し込む対象になります。

📄 `angular/packages/compiler-cli/src/ngtsc/docs/src/jsdoc_extractor.ts` L94–121 （▶ の行: 99–100, 103–104, 107–110, 115, 120）

```ts
 94 │ /**
 95 │  * Gets an "escaped" version of the node by copying its raw JsDoc into a new source file
 96 │  * on top of a dummy class declaration. For the purposes of JsDoc extraction, we don't actually
 97 │  * care about the node itself, only its JsDoc block.
 98 │  */
 99 ▶ function getEscapedNode(node: ts.HasJSDoc): ts.HasJSDoc {
100 ▶   // TODO(jelbourn): It's unclear whether we need to escape @param JsDoc, since they're unlikely
101 │   //    to have an Angular decorator on the beginning of a line. If we do need to escape them,
102 │   //    it will require some more complicated copying below.
103 ▶   if (ts.isParameter(node)) {
104 ▶     return node;
105 │   }
106 │ 
107 ▶   const rawComment = extractRawJsDoc(node);
108 ▶   const escaped = escapeAngularDecorators(rawComment);
109 ▶   const file = ts.createSourceFile('x.ts', `${escaped}class X {}`, ts.ScriptTarget.ES2020, true);
110 ▶   return file.statements.find((s) => ts.isClassDeclaration(s)) as ts.ClassDeclaration;
111 │ }
112 │ 
113 │ /** Escape the `@` character for Angular decorators and template control flow syntax. */
114 │ function escapeAngularDecorators(comment: string): string {
115 ▶   return comment.replace(angularAtExpression, '_NG_AT_');
116 │ }
117 │ 
118 │ /** Unescapes the `@` character for Angular decorators and template control flow syntax. */
119 │ function unescapeAngularDecorators(comment: string): string {
120 ▶   return comment.replace(/_NG_AT_/g, '@');
121 │ }
```

1. **107〜110 行目：コメントだけを新しいファイルに写す**

   生のコメントの `@`（18 行目の名前の前のものだけ）を `_NG_AT_` に置き換え、その後ろに `class X {}` を付けた x.ts を作り、そのクラスを返します。TypeScript はこのクラスの JSDoc を読むので、`_NG_AT_Component` はタグになりません。取り出した文は 27 行目・81 行目で `@` に戻します。2023-10-31 の 51f84d9ba8e がこの写しの仕組みを入れ、2024-07-01 の 260531d56b8（issue #56569）がデコレーターの名前を、2025-11-25 の 5bfa027d41e が `@if`・`@for` などの制御フローを足しました。
2. **18 行目：一覧に無い名前はタグになる**

   デモの「本文に @Component・@Attribute・@default・@if」では、`@Attribute` が一覧に無いので `Attribute` というタグになり、その後ろの行が全部そのタグの文に入りました。説明文は 2 行目で切れています。反対に、一覧の `default` は JSDoc の標準のタグ名でもあり、`@default` と書いてもタグになりません（いま Angular の公開 API の JSDoc に行頭の `@default` はありません）。
3. **103〜105 行目：引数はエスケープしない**

   100〜102 行目の TODO のとおり、引数は写しを作らずに元の節を返します。`@param` の文の行頭に `@Component` と書くと、そこで別のタグになります。

## 6. デモ：JSDoc の書き方と、入る欄

> **🧪 記録：@angular/compiler-cli 22.2.7 の NgtscProgram.getApiDocumentation**
>
> 記録のスクリプトは第 1 回と同じ共通部分で、入力の index.ts を 1 つ書いて `getApiDocumentation('index.ts', new Set())` を呼びました。「JSDoc の書き方」の場面は Entry の `description`・`jsdocTags`・`rawComment` だけを、「Entry の形」の場面は Entry の全体を出しています。
>
> @Component・@default・@if はエスケープの一覧（jsdoc\_extractor.ts:18）にあるので本文に残り、@Attribute は一覧に無いのでタグになりました。
>
> （ボタンで動かすデモです。Markdown では説明だけを載せています。）

- 「@usageNotes・@deprecated・@publicApi」：`@usageNotes` の文は、行頭の `*` を除いた Markdown のまま入ります。コードの囲みの中の `@Component` もエスケープで守られました。`@publicApi` は文の無いタグ（comment が空）です。
- 「コードの囲みの中の @Attribute」：`@Attribute` を \`\`\` の囲みの中に書いても、同じようにタグになりました。説明文は ```` ```ts ```` の行で切れ、囲みの残りと「囲みの後」がタグの文に入っています。
- 「クラスの Entry の全体」：プロパティ `count` には `rawComment` が無く、メソッド `increment` には `rawComment`・`signatures`・`implementation` があります。

📄 `記録のスクリプト lib.mjs と rec-ch2.mjs（抜粋）`

```
// lib.mjs（共通部分。第 1 回と同じ）
// 記録の共通部分：小さな入力の .ts を一時フォルダに書き、@angular/compiler-cli 22.2.7 の
// NgtscProgram.getApiDocumentation を呼んで、返ってきた DocEntry を返す。
import fs from 'node:fs';
import path from 'node:path';
import ts from 'typescript';
import {NgtscProgram} from '@angular/compiler-cli';

const HERE = path.dirname(new URL(import.meta.url).pathname);
let counter = 0;

export function run(files, {entry = 'index.ts', roots, privateModules = [], options = {}} = {}) {
  const dir = path.join(HERE, 'work', `s${++counter}`);
  fs.rmSync(dir, {recursive: true, force: true});
  fs.mkdirSync(dir, {recursive: true});
  for (const [name, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, name)), {recursive: true});
    fs.writeFileSync(path.join(dir, name), text);
  }
  const compilerOptions = {
    target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    strict: true,
    skipLibCheck: true,
    noEmit: true,
    types: [],
    ...options,
  };
  const host = ts.createCompilerHost(compilerOptions);
  host.getCurrentDirectory = () => dir;
  const rootNames = (roots ?? Object.keys(files)).map((n) => path.join(dir, n));
  const program = new NgtscProgram(rootNames, compilerOptions, host);
  let result, error;
  try {
    result = program.getApiDocumentation(entry, new Set(privateModules));
  } catch (e) {
    error = String(e && e.message ? e.message : e);
  }
  const clean = (v) => JSON.parse(JSON.stringify(v ?? null).split(dir).join('<work>').split(HERE).join('<work>'));
  return {
    entries: result ? clean(result.entries) : null,
    symbols: result ? Object.fromEntries(result.symbols) : null,
    error: error ? error.split(dir).join('<work>') : null,
    dir,
  };
}

export function json(v) {
  return JSON.stringify(v, null, 2);
}

// rec-ch2.mjs（場面を作る部分。各場面の入力はデモに出したとおり）
// 第 2 回の記録：JSDoc の書き方を変えて、description・jsdocTags・rawComment に何が入るかを見る。
import fs from 'node:fs';
import {run, json} from './lib.mjs';
import {writeData, filesBlock} from './gen.mjs';

function scene(group, key, label, src, pick, note) {
  const files = {'index.ts': src};
  const r = run(files);
  const blocks = filesBlock(files);
  if (r.error) blocks.push({title: '結果：例外', text: r.error});
  else for (const e of r.entries) blocks.push({title: `結果：${e.name}（${e.entryType}）`, text: json(pick(e))});
  return {group, key, label, ...(note ? {note} : {}), blocks};
}
const docs = (e) => ({description: e.description, jsdocTags: e.jsdocTags, rawComment: e.rawComment});

```

## テストと直し方

- jsdoc\_extraction\_spec.ts の `describe('ngtsc jsdoc extraction')`（:21）に 15 本あります。エスケープは `'should escape decorator names'`（:327）と `'should escape Angular control flow syntax'`（:349）、http の手当ては `'should handle a jsdoc with a url'`（:389）、`()` の空白は `'should handle a jsdoc with a trailing ()'`（:412）です。
- :412 の入力は `@see {@link entry()}` の 1 つだけで、「タグの途中にある」場合と「説明文の中にある」場合はありません。デモのとおり、その 2 つでは空白が残ります。
- 名前の大文字・小文字（`@See`）と、エスケープの一覧に無い `@` の名前を確かめる spec はありません。
- 走らせたコマンドと結果は[第 1 回](01-apid-extractor.md)と同じです（doc\_extraction の 116 specs、0 failures）。

1. **{@link x()} の空白をどこでも消すなら**

   jsdoc\_extractor.ts の 58 行目の正規表現から `$` を外し（文の途中も）、79 行目の説明文の側にも同じ置き換えを通すのが最小です。spec は jsdoc\_extraction\_spec.ts の :412 の隣に、「`@see {@link entry()} for details`」と「説明文の `{@link entry()}`」の 2 本を足します。
2. **エスケープの一覧を足すなら**

   18 行目の正規表現に名前を足します（`Attribute` など）。spec は :327 の `'should escape decorator names'` の入力に 1 行足す形です。
3. **queries.ts の @See を直すなら**

   抽出のコードではなく、packages/core/src/authoring/queries.ts の 271 行目の JSDoc を `@see` にする 1 文字の変更です。spec は要りません。

## 聞かれそうな質問

**Q. description と rawComment は何が違いますか。**

description はタグより前の本文だけで、行頭の `*` を除いた文字列です（jsdoc\_extractor.ts:73〜79）。rawComment は `/**` から `*/` までの元の文字列で、タグも含みます（:90）。

**Q. JSDoc に @Component と書くと、なぜタグにならないのですか。**

コメントを写した x.ts を作るときに `@Component` を `_NG_AT_Component` に置き換えてから TypeScript に読ませ（:107〜109、:115）、取り出した文で `@` に戻すからです（:27・:81・:120）。一覧（:18）に無い名前はタグになります。

**Q. @param の説明はどこに入りますか。**

Entry の `jsdocTags` に `{name: 'param', comment}` として入り（引数の名前は落ちる）、引数ごとの説明は `params[].description` に入ります。後者は引数の節から `extractJsDocDescription` が TypeScript の `JSDocParameterTag` を取ります（:74）。

**Q. EntryType の Block と Element はどこで作られますか。**

ngtsc/docs では作られません（entities.ts:26・:31 を使う抽出の関数はありません）。tools/manual\_api\_docs が Markdown から同じ形の JSON を作ります。

**Q. MemberTags の 'override' は「上書き」の意味ですか。**

名前は `Inherited` で（entities.ts:69）、「この宣言が別のクラスやインターフェースにある」ときに付きます。上書きしていない、受け継いだだけのメンバーにも付きます（[第 3 回](03-apid-members.md)）。

## 読み終えて

- Entry の共通の欄は entryType・name・description・rawComment・jsdocTags の 5 つで、source は後から足される。
- EntryCollection の箱と Block・Element の Entry は、ngtsc/docs の外で作られる。
- タグの名前は書いたとおりで、描画は `'see'` のような決まった名前だけを特別に扱う。
- @ のエスケープはコメントを別のファイルに写して読み直す仕組みで、一覧に無い名前と引数の説明には効かない。

---

← 前: [getApiDocumentation と DocsExtractor：入口のファイルから DocEntry の配列まで](01-apid-extractor.md)  
次: [クラスとインターフェースのメンバー：PropertiesExtractor](03-apid-members.md) →
