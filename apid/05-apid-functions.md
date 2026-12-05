[目次](../README.md) › [API ドキュメントの抽出：ngtsc/docs と angular.dev の api-gen を行で読む](README.md) › 第 5 回 / 全 12 回

# 関数と多重定義、signal 系の initializer API

> docs/src/function\_extractor.ts・initializer\_api\_function\_extractor.ts・type\_extractor.ts：FunctionExtractor がシグネチャと実装を分け、引数・戻り値の型・型引数を文字列にする方法、多重定義の扱い、実装を探す findImplementationOfFunction。input()・model()・viewChild() のような「関数でありながら .required などの子を持つ」API を @initializerApiFunction で見分け、呼び出しのシグネチャと子の関数をまとめる道。

angular/angular · 読了 約 13 分 · 発展

---

この章で分かること：関数の Entry の `signatures`（多重定義の 1 つずつ）と `implementation`（実装）がどこから来て、引数と戻り値の型がどう文字列になるかです。そして、`input()`・`model()`・`output()` のように「関数として呼ぶが、`.required` のような子を持つ」API を `@initializerApiFunction` のタグで見分け、呼び出しのシグネチャと子の関数をまとめる道を 1 ステップずつ読みます。

読む対象は packages/compiler-cli/src/ngtsc/docs/src/function\_extractor.ts・initializer\_api\_function\_extractor.ts・type\_extractor.ts です。メソッドもこの `FunctionExtractor` で作ります（メソッドの集め方は[第 3 回](03-apid-members.md)）。コンパイラが `input()` をどう見つけて入力にするかは別の話で、[anx-signal-apis](../anx/06-anx-signal-apis.md) で読みました。

1. [1. getApiDocumentation と DocsExtractor](01-apid-extractor.md)
2. [2. DocEntry の型と JSDoc](02-apid-entities-jsdoc.md)
3. [3. クラスのメンバー](03-apid-members.md)
4. [4. クラス・ディレクティブ・パイプ](04-apid-class-directive.md)
5. **5. 関数と initializer API**（この章）
6. [6. 定数・enum・デコレーター](06-apid-constants-decorators.md)
7. [7. Bazel の抽出ルール](07-apid-bazel-extract.md)
8. [8. コード例の差し込み](08-apid-code-examples.md)
9. [9. API のマニフェスト](09-apid-manifest.md)
10. [10. HTML への描画](10-apid-rendering.md)
11. [11. 描画の変換](11-apid-transforms.md)
12. [12. spec と issue](12-apid-tests-issues.md)

## 1. FunctionExtractor の流れ

📄 `angular/packages/compiler-cli/src/ngtsc/docs/src/function_extractor.ts` L24–56 （▶ の行: 26–27, 31, 34–35, 37–39, 41–45, 48）

```ts
24 │ export class FunctionExtractor {
25 │   constructor(
26 ▶     private name: string,
27 ▶     private exportDeclaration: FunctionLike,
28 │     private typeChecker: ts.TypeChecker,
29 │   ) {}
30 │ 
31 ▶   extract(): FunctionEntry {
32 │     // TODO: is there any real situation in which the signature would not be available here?
33 │     //     Is void a better type?
34 ▶     const signature = this.typeChecker.getSignatureFromDeclaration(this.exportDeclaration);
35 ▶     const returnType = signature ? extractReturnType(signature, this.typeChecker) : 'unknown';
36 │ 
37 ▶     const implementation =
38 ▶       findImplementationOfFunction(this.exportDeclaration, this.typeChecker) ??
39 ▶       this.exportDeclaration;
40 │ 
41 ▶     const type = this.typeChecker.getTypeAtLocation(this.exportDeclaration);
42 ▶     const overloads = ts.isConstructorDeclaration(this.exportDeclaration)
43 ▶       ? constructorOverloads(this.exportDeclaration, this.typeChecker)
44 ▶       : extractCallSignatures(this.name, this.typeChecker, type);
45 ▶     const implementationJsDocTags = extractJsDocTags(implementation);
46 │     const implementationDescription = extractJsDocDescription(implementation);
47 │     const implementationRawComment = extractRawJsDoc(implementation);
48 ▶     const docsForFunctionEntry = extractFunctionEntryDocs(overloads, {
49 │       description: implementationDescription,
50 │       jsdocTags: implementationJsDocTags,
51 │       rawComment: implementationRawComment,
52 │     }) ?? {
53 │       description: implementationDescription,
54 │       jsdocTags: implementationJsDocTags,
55 │       rawComment: implementationRawComment,
56 │     };
```

1. **27 行目：渡されるのは宣言の 1 つ**

   トップレベルの関数なら、[第 1 回](01-apid-extractor.md)の `extractDeclarations` が選んだ `entries[0]`、つまり**最初の多重定義**の宣言から作った Entry が残ります。クラスのメソッドなら、[第 3 回](03-apid-members.md)の `filterMethodOverloads` が残した最後の宣言（実装）です。
2. **34〜35 行目：戻り値の型は「渡された宣言」から**

   32〜33 行目の TODO のとおり、シグネチャが取れないことは想定していません（取れなければ `'unknown'`）。
3. **37〜39 行目：実装を探す**

   本体のある宣言を探し（7 節の `findImplementationOfFunction`）、無ければ渡された宣言そのものを実装とみなします（インターフェースのメソッドや抽象メソッド）。
4. **41〜44 行目：多重定義の一覧は型から**

   コンストラクターなら本体の無いコンストラクターの宣言を並べ（`constructorOverloads`）、それ以外は宣言の型の呼び出しのシグネチャを全部取ります（`extractCallSignatures`）。
5. **45〜56 行目：Entry の説明は実装から、無ければ多重定義から**

   下の `extractFunctionEntryDocs` です。

📄 `angular/packages/compiler-cli/src/ngtsc/docs/src/function_extractor.ts` L81–98 （▶ の行: 85–86, 89, 96）

```ts
81 │ function extractFunctionEntryDocs(
82 │   overloads: FunctionSignatureMetadata[],
83 │   implementationDocs: Pick<FunctionSignatureMetadata, 'description' | 'jsdocTags' | 'rawComment'>,
84 │ ): Pick<FunctionSignatureMetadata, 'description' | 'jsdocTags' | 'rawComment'> | null {
85 ▶   if (hasJSDocContent(implementationDocs)) {
86 ▶     return implementationDocs;
87 │   }
88 │ 
89 ▶   return overloads.find((overload) => hasJSDocContent(overload)) ?? null;
90 │ }
91 │ 
92 │ function hasJSDocContent(
93 │   docs: Pick<FunctionSignatureMetadata, 'description' | 'jsdocTags' | 'rawComment'>,
94 │ ): boolean {
95 │   return (
96 ▶     docs.description.trim() !== '' || docs.rawComment.trim() !== '' || docs.jsdocTags.length > 0
97 │   );
98 │ }
```

実装に説明・生のコメント・タグのどれかがあれば実装の JSDoc を、無ければ JSDoc のある最初の多重定義を Entry の説明にします。2026-05-01 の 7360c1da681（「JSDoc が多重定義の頭にあるとき API のページを出す」、例は `injectAsync`）で入りました。デモの「多重定義（実装に JSDoc なし）」では Entry の description が 1 つ目の多重定義の `文字列を数にします。`、「実装に JSDoc あり」では実装の `文字列と数を行き来します。`でした。

## 2. 多重定義：signatures と implementation

📄 `angular/packages/compiler-cli/src/ngtsc/docs/src/function_extractor.ts` L58–79 （▶ の行: 60–66, 73–74）

```ts
58 │     return {
59 │       name: this.name,
60 ▶       signatures: overloads,
61 ▶       implementation: {
62 ▶         params: extractAllParams(implementation.parameters, this.typeChecker),
63 ▶         isNewType: ts.isConstructSignatureDeclaration(implementation),
64 ▶         returnType,
65 ▶         returnDescription: implementationJsDocTags.find((tag) => tag.name === 'returns')?.comment,
66 ▶         generics: extractGenerics(implementation),
67 │         name: this.name,
68 │         description: implementationDescription,
69 │         entryType: EntryType.Function,
70 │         jsdocTags: implementationJsDocTags,
71 │         rawComment: implementationRawComment,
72 │       },
73 ▶       entryType: EntryType.Function,
74 ▶       description: docsForFunctionEntry.description,
75 │       jsdocTags: docsForFunctionEntry.jsdocTags,
76 │       rawComment: docsForFunctionEntry.rawComment,
77 │     };
78 │   }
79 │ }
```

📄 `angular/packages/compiler-cli/src/ngtsc/docs/src/function_extractor.ts` L164–180 （▶ の行: 164–166, 170–171, 174–177）

```ts
164 ▶ export function extractCallSignatures(name: string, typeChecker: ts.TypeChecker, type: ts.Type) {
165 ▶   return filterSignatureDeclarations(type.getCallSignatures()).map(({decl, signature}) => {
166 ▶     const jsdocTags = extractJsDocTags(decl);
167 │     return {
168 │       name,
169 │       entryType: EntryType.Function,
170 ▶       description: extractJsDocDescription(decl),
171 ▶       generics: extractGenerics(decl),
172 │       isNewType: false,
173 │       jsdocTags,
174 ▶       params: extractAllParams(decl.parameters, typeChecker),
175 ▶       rawComment: extractRawJsDoc(decl),
176 ▶       returnType: extractReturnType(signature, typeChecker),
177 ▶       returnDescription: jsdocTags.find((tag) => tag.name === 'returns')?.comment,
178 │     };
179 │   });
180 │ }
```

1. **165 行目：型の呼び出しのシグネチャ = 多重定義の一覧**

   多重定義のある関数の型は、多重定義の数だけ呼び出しのシグネチャを持ち、実装のシグネチャは入りません。多重定義の無い関数は、実装そのものの 1 つです。だから `signatures` はいつも 1 つ以上です。
2. **62・66 行目：implementation の引数と型引数は実装から**

   `implementation.params` は実装の宣言の引数です。デモの「多重定義」で implementation の引数は `input: any`・`radix?: number` でした。
3. **64 行目：implementation の戻り値の型は「渡された宣言」から**

   64 行目の `returnType` は 35 行目で作ったもので、トップレベルの多重定義の関数では**最初の多重定義**の戻り値の型です。デモの「多重定義」では、実装は `: any` と書いてあるのに、`implementation.returnType` は 1 つ目の多重定義の `"number"` でした（引数は実装、戻り値は 1 つ目の多重定義という組み合わせ）。8576f161ae4 の作業木でも同じです。描画の側は、`signatures` が 1 つ以上あれば `implementation` を使わないので（adev の code-transforms.mts の 214 行目と 242 行目）、いまのページには出ません。

📄 `angular/packages/compiler-cli/src/ngtsc/docs/src/function_extractor.ts` L140–162 （▶ の行: 141, 151, 153–156, 158）

```ts
140 │ /** Filters the list signatures to valid function and initializer API signatures. */
141 ▶ function filterSignatureDeclarations(signatures: readonly ts.Signature[]) {
142 │   const result: Array<{
143 │     signature: ts.Signature;
144 │     decl:
145 │       | ts.FunctionDeclaration
146 │       | ts.CallSignatureDeclaration
147 │       | ts.MethodDeclaration
148 │       | ts.ConstructSignatureDeclaration;
149 │   }> = [];
150 │   for (const signature of signatures) {
151 ▶     const decl = signature.getDeclaration();
152 │     if (
153 ▶       ts.isFunctionDeclaration(decl) ||
154 ▶       ts.isCallSignatureDeclaration(decl) ||
155 ▶       ts.isMethodDeclaration(decl) ||
156 ▶       ts.isConstructSignatureDeclaration(decl)
157 │     ) {
158 ▶       result.push({signature, decl});
159 │     }
160 │   }
161 │   return result;
162 │ }
```

シグネチャの宣言の種類は 4 つに限られます。インターフェースのメソッド（`MethodSignature`）が入っていないので、インターフェースのメソッドの `signatures` は空になり、`implementation` だけを持ちます（[第 3 回](03-apid-members.md)のデモ）。

📄 `angular/packages/compiler-cli/src/ngtsc/docs/src/function_extractor.ts` L100–124 （▶ の行: 104–105, 107, 115, 121）

```ts
100 │ function constructorOverloads(
101 │   constructorDeclaration: ts.ConstructorDeclaration,
102 │   typeChecker: ts.TypeChecker,
103 │ ) {
104 ▶   const classDeclaration = constructorDeclaration.parent;
105 ▶   const constructorNode = classDeclaration.members.filter(
106 │     (member): member is ts.ConstructorDeclaration => {
107 ▶       return ts.isConstructorDeclaration(member) && !member.body;
108 │     },
109 │   );
110 │ 
111 │   return constructorNode.map((n): FunctionSignatureMetadata => {
112 │     return {
113 │       name: 'constructor',
114 │       params: extractAllParams(n.parameters, typeChecker),
115 ▶       returnType: typeChecker.getTypeAtLocation(classDeclaration)?.symbol.name,
116 │       description: extractJsDocDescription(n),
117 │       entryType: EntryType.Function,
118 │       jsdocTags: extractJsDocTags(n),
119 │       rawComment: extractRawJsDoc(n),
120 │       generics: extractGenerics(n),
121 ▶       isNewType: false,
122 │     };
123 │   });
124 │ }
```

コンストラクターは本体の無い宣言（多重定義）だけを並べるので、多重定義の無いコンストラクターの `signatures` は空です。115 行目の戻り値の型はクラスの名前です（[第 3 回](03-apid-members.md)のデモの `Color`）。

📄 `angular/packages/compiler-cli/src/ngtsc/docs/src/function_extractor.ts` L207–222 （▶ の行: 212–213, 216–218, 221）

```ts
207 │ /** Finds the implementation of the given function declaration overload signature. */
208 │ export function findImplementationOfFunction(
209 │   node: FunctionLike,
210 │   typeChecker: ts.TypeChecker,
211 │ ): FunctionLike | undefined {
212 ▶   if ((node as ts.FunctionDeclaration).body !== undefined || node.name === undefined) {
213 ▶     return node;
214 │   }
215 │ 
216 ▶   const symbol = typeChecker.getSymbolAtLocation(node.name);
217 ▶   const implementation = symbol?.declarations?.find(
218 ▶     (s): s is ts.FunctionDeclaration => ts.isFunctionDeclaration(s) && s.body !== undefined,
219 │   );
220 │ 
221 ▶   return implementation;
222 │ }
```

本体があればそれ自身、名前が無ければそれ自身を返します。218 行目は `FunctionDeclaration` だけを探すので、本体の無いメソッドの宣言（抽象メソッドなど）からは見つからず、呼ぶ側の 39 行目の `??` で渡された宣言に戻ります。

## 3. 引数と戻り値の型の文字列

📄 `angular/packages/compiler-cli/src/ngtsc/docs/src/function_extractor.ts` L126–138 （▶ の行: 131–136）

```ts
126 │ /** Extracts parameters of the given parameter declaration AST nodes. */
127 │ export function extractAllParams(
128 │   params: ts.NodeArray<ts.ParameterDeclaration>,
129 │   typeChecker: ts.TypeChecker,
130 │ ): ParameterEntry[] {
131 ▶   return params.map((param) => ({
132 ▶     name: param.name.getText(),
133 ▶     description: extractJsDocDescription(param),
134 ▶     type: extractResolvedTypeString(param, typeChecker),
135 ▶     isOptional: !!(param.questionToken || param.initializer),
136 ▶     isRestParam: !!param.dotDotDotToken,
137 │   }));
138 │ }
```

📄 `angular/packages/compiler-cli/src/ngtsc/docs/src/type_extractor.ts` L9–18 （▶ の行: 12–14, 16）

```ts
 9 │ import ts from 'typescript';
10 │ 
11 │ /** Gets the string representation of a node's resolved type. */
12 ▶ export function extractResolvedTypeString(node: ts.Node, checker: ts.TypeChecker): string {
13 ▶   return checker.typeToString(
14 ▶     checker.getTypeAtLocation(node),
15 │     undefined,
16 ▶     ts.TypeFormatFlags.NoTruncation,
17 │   );
18 │ }
```

- 132 行目：名前は `getText()` なので、分割代入の引数 `{retries}: Options` は名前が `"{retries}"` になります（デモの「引数の書き方と any の別名」）。
- 134 行目と type\_extractor.ts の 13〜17 行目：型は型検査器の文字列で、`NoTruncation`（長くても省略しない）だけを付けます。`timeout?: number` は `"number | undefined"`、既定値のある `radix = 10` は `"number"` です。
- 135 行目：`?` か既定値があれば省略できる、136 行目：`...` なら残余引数です。

📄 `angular/packages/compiler-cli/src/ngtsc/docs/src/function_extractor.ts` L182–205 （▶ の行: 184–185, 188–189, 193, 196–199, 201）

```ts
182 │ function extractReturnType(signature: ts.Signature, typeChecker: ts.TypeChecker): string {
183 │   // Handling Type Predicates
184 ▶   if (signature?.declaration?.type && ts.isTypePredicateNode(signature.declaration.type)) {
185 ▶     return signature.declaration.type.getText();
186 │   }
187 │ 
188 ▶   const returnType = typeChecker.getReturnTypeOfSignature(signature);
189 ▶   const returnTypeString = typeChecker.typeToString(
190 │     returnType,
191 │     undefined,
192 │     // This ensures that e.g. `T | undefined` is not reduced to `T`.
193 ▶     ts.TypeFormatFlags.NoTypeReduction | ts.TypeFormatFlags.NoTruncation,
194 │   );
195 │ 
196 ▶   if (
197 ▶     returnTypeString === 'any' &&
198 ▶     signature.declaration?.type &&
199 ▶     signature.declaration.type.kind !== ts.SyntaxKind.AnyKeyword
200 │   ) {
201 ▶     return signature.declaration.type.getText();
202 │   }
203 │ 
204 │   return returnTypeString;
205 │ }
```

1. **184〜186 行目：型の述語は書いたまま**

   `value is string` は型検査器に聞くと `boolean` になるので、書いた文字をそのまま使います（2025-04-19 の 1323ab1ce5a）。デモの「型引数と既定値・型の述語」の `isText` です。
2. **189〜194 行目：まとめない・省略しない**

   `NoTypeReduction` は `T | undefined` を `T` にまとめないための印です（2024-06-24 の f370f643f77、`input<T>()` の戻り値から `undefined` が消えていたのを直した）。
3. **196〜202 行目：any になったら書いた型の名前に戻す**

   型検査器の答えが `any` でも、書いた型が `any` そのものでなければ、書いた文字を使います。デモの `connect(): Loose`（`type Loose = any`）は `"Loose"` でした。

## 4. initializer API を見分ける

📄 `angular/packages/compiler-cli/src/ngtsc/docs/src/entities.ts` L232–264 （▶ の行: 235–237, 239, 243, 245–247, 249, 258）

```ts
232 │ /**
233 │  * Docs entry describing an initializer API function.
234 │  *
235 ▶  * An initializer API function is a function that is invoked as
236 ▶  * initializer of class members. The function may hold additional
237 ▶  * sub functions, like `.required`.
238 │  *
239 ▶  * Known popular initializer APIs are `input()`, `output()`, `model()`.
240 │  *
241 │  * Initializer APIs are often constructed typed in complex ways so this
242 │  * entry type allows for readable "parsing" and interpretation of such
243 ▶  * constructs. Initializer APIs are explicitly denoted via a JSDoc tag.
244 │  */
245 ▶ export interface InitializerApiFunctionEntry extends DocEntry {
246 ▶   callFunction: FunctionDefinitionEntry;
247 ▶   subFunctions: FunctionDefinitionEntry[];
248 │ 
249 ▶   __docsMetadata__?: {
250 │     /**
251 │      * Whether types should be shown in the signature
252 │      * preview of docs.
253 │      *
254 │      * By default, for readability purposes, types are omitted, but
255 │      * shorter initializer API functions like `output` may decide to
256 │      * render these types.
257 │      */
258 ▶     showTypesInSignaturePreview?: boolean;
259 │   };
260 │ }
261 │ 
262 │ export function isDocEntryWithSourceInfo(entry: DocEntry): entry is DocEntryWithSourceInfo {
263 │   return 'source' in entry;
264 │ }
```

📄 `angular/packages/compiler-cli/src/ngtsc/docs/src/initializer_api_function_extractor.ts` L25–60 （▶ の行: 26, 37, 43–44, 46, 50, 54, 58–59）

```ts
25 │ /** JSDoc used to recognize an initializer API function. */
26 ▶ const initializerApiTag = 'initializerApiFunction';
27 │ 
28 │ /**
29 │  * Checks whether the given node corresponds to an initializer API function.
30 │  *
31 │  * An initializer API function is a function declaration or variable declaration
32 │  * that is explicitly annotated with `@initializerApiFunction`.
33 │  *
34 │  * Note: The node may be a function overload signature that is automatically
35 │  * resolved to its implementation to detect the JSDoc tag.
36 │  */
37 ▶ export function isInitializerApiFunction(
38 │   node: ts.Node,
39 │   typeChecker: ts.TypeChecker,
40 │ ): node is ts.VariableDeclaration | ts.FunctionDeclaration {
41 │   // If this is matching an overload signature, resolve to the implementation
42 │   // as it would hold the `@initializerApiFunction` tag.
43 ▶   if (ts.isFunctionDeclaration(node) && node.name !== undefined && node.body === undefined) {
44 ▶     const implementation = findImplementationOfFunction(node, typeChecker);
45 │     if (implementation !== undefined) {
46 ▶       node = implementation;
47 │     }
48 │   }
49 │ 
50 ▶   if (!ts.isFunctionDeclaration(node) && !ts.isVariableDeclaration(node)) {
51 │     return false;
52 │   }
53 │ 
54 ▶   let tagContainer = ts.isFunctionDeclaration(node) ? node : getContainerVariableStatement(node);
55 │   if (tagContainer === null) {
56 │     return false;
57 │   }
58 ▶   const tags = ts.getJSDocTags(tagContainer);
59 ▶   return tags.some((t) => t.tagName.text === initializerApiTag);
60 │ }
```

1. **26・58〜59 行目：見分けるのはタグだけ**

   型の形や名前ではなく、JSDoc に `@initializerApiFunction` があるかだけを見ます。[第 1 回](01-apid-extractor.md)の `extractDeclaration` はこの判定を、インターフェース・関数・定数の判定より先にします（extractor.ts:189）。Angular では `viewChild` などのクエリ（queries.ts）、`input`（input.ts:167）、`output`（output.ts:66）、`model`（model.ts:112）、`httpResource`（common/http/src/resource.ts:216）に付いています。
2. **43〜48 行目：多重定義なら実装の JSDoc を見る**

   本体の無い関数の宣言（多重定義）なら実装を探し、そのタグを見ます。タグは実装の上に書く約束です。
3. **54 行目：定数なら変数の文の JSDoc**

   [第 1 回](01-apid-extractor.md)の `@docsPrivate` と同じ理由で、`const input = …` の JSDoc は変数の文（`VariableStatement`）に付いています（下の `getContainerVariableStatement`）。

## 5. initializer API の Entry

📄 `angular/packages/compiler-cli/src/ngtsc/docs/src/initializer_api_function_extractor.ts` L66–102 （▶ の行: 70, 74, 79–80, 83–85, 91–95, 100–101）

```ts
 66 │ export function extractInitializerApiFunction(
 67 │   node: ts.VariableDeclaration | ts.FunctionDeclaration,
 68 │   typeChecker: ts.TypeChecker,
 69 │ ): InitializerApiFunctionEntry {
 70 ▶   if (node.name === undefined || !ts.isIdentifier(node.name)) {
 71 │     throw new Error(`Initializer API: Expected literal variable name.`);
 72 │   }
 73 │ 
 74 ▶   const container = ts.isFunctionDeclaration(node) ? node : getContainerVariableStatement(node);
 75 │   if (container === null) {
 76 │     throw new Error('Initializer API: Could not find container AST node of variable.');
 77 │   }
 78 │ 
 79 ▶   const name = node.name.text;
 80 ▶   const type = typeChecker.getTypeAtLocation(node);
 81 │ 
 82 │   // Top-level call signatures. E.g. `input()`, `input<ReadT>(initialValue: ReadT)`. etc.
 83 ▶   const callFunction: FunctionDefinitionEntry = extractFunctionWithOverloads(
 84 ▶     name,
 85 ▶     type,
 86 │     typeChecker,
 87 │   );
 88 │   // Sub-functions like `input.required()`.
 89 │   const subFunctions: FunctionDefinitionEntry[] = [];
 90 │ 
 91 ▶   for (const property of type.getProperties()) {
 92 ▶     const subName = property.getName();
 93 ▶     const subDecl = property.getDeclarations()?.[0];
 94 ▶     if (subDecl === undefined || !ts.isPropertySignature(subDecl)) {
 95 ▶       throw new Error(
 96 │         `Initializer API: Could not resolve declaration of sub-property: ${name}.${subName}`,
 97 │       );
 98 │     }
 99 │ 
100 ▶     const subType = typeChecker.getTypeAtLocation(subDecl);
101 ▶     subFunctions.push(extractFunctionWithOverloads(subName, subType, typeChecker));
102 │   }
```

1. **80〜87 行目：呼び出しのシグネチャは値の型から**

   `export const input: InputFunction = …` なら、値の型 `InputFunction`（インターフェース）の呼び出しのシグネチャが `callFunction.signatures` になります。シグネチャごとの JSDoc はインターフェースの側に書きます。デモの「定数 + インターフェース（input 風）」では、`FieldFunction` の 2 つの呼び出しのシグネチャが、それぞれの説明つきで入りました。
2. **91〜102 行目：型のプロパティ = 子の関数**

   値の型のプロパティを 1 つずつ見て、宣言が `PropertySignature`（インターフェースのプロパティ）でなければ例外、そうならそのプロパティの型の呼び出しのシグネチャを子の関数にします。`input.required` がこの形です。

📄 `angular/packages/compiler-cli/src/ngtsc/docs/src/initializer_api_function_extractor.ts` L104–141 （▶ の行: 112–113, 118, 122, 126–127, 134–136, 138–140）

```ts
104 │   let jsdocTags: JsDocTagEntry[];
105 │   let description: string;
106 │   let rawComment: string;
107 │ 
108 │   // Extract container API documentation.
109 │   // The container description describes the overall function, while
110 │   // we allow the individual top-level call signatures to represent
111 │   // their individual overloads.
112 ▶   if (ts.isFunctionDeclaration(node)) {
113 ▶     const implementation = findImplementationOfFunction(node, typeChecker);
114 │     if (implementation === undefined) {
115 │       throw new Error(`Initializer API: Could not find implementation of function: ${name}`);
116 │     }
117 │ 
118 ▶     callFunction.implementation = {
119 │       name,
120 │       entryType: EntryType.Function,
121 │       isNewType: false,
122 ▶       description: extractJsDocDescription(implementation),
123 │       generics: extractGenerics(implementation),
124 │       jsdocTags: extractJsDocTags(implementation),
125 │       params: extractAllParams(implementation.parameters, typeChecker),
126 ▶       rawComment: extractRawJsDoc(implementation),
127 ▶       returnType: typeChecker.typeToString(
128 │         typeChecker.getReturnTypeOfSignature(
129 │           typeChecker.getSignatureFromDeclaration(implementation)!,
130 │         ),
131 │       ),
132 │     };
133 │ 
134 ▶     jsdocTags = callFunction.implementation.jsdocTags;
135 ▶     description = callFunction.implementation.description;
136 ▶     rawComment = callFunction.implementation.description;
137 │   } else {
138 ▶     jsdocTags = extractJsDocTags(container);
139 ▶     description = extractJsDocDescription(container);
140 ▶     rawComment = extractRawJsDoc(container);
141 │   }
```

1. **112〜132 行目：関数の宣言なら実装を足す**

   `output()` のように関数で書いたものは、実装を `callFunction.implementation` に入れます。定数で書いたものは 208 行目の `null` のままです（JS の値の中身は静的に読めないので）。
2. **136 行目：rawComment に description を入れている**

   134〜135 行目はタグと説明を実装から取り、136 行目は `rawComment = callFunction.implementation.description` です。126 行目で `rawComment` の欄に入れた `extractRawJsDoc(implementation)` ではありません。デモの「関数の宣言（output 風）と metadata」では、Entry の `rawComment` が `"値を送り出します。"`（説明文だけ）で、`callFunction.implementation.rawComment` は `/** … */` の全体でした。定数で書いた `field` の rawComment は全体です（140 行目）。この 1 行は、2024-03-18 にこのファイルを足した 5672c6442ce から変わっていません。Angular の公開 API で関数の宣言の形をとる initializer API は `output` です。いまの描画のコードは Entry の `rawComment` を読みませんが、[第 8 回](08-apid-code-examples.md)のコード例の差し込みは rawComment を書き換える対象にしています。

📄 `angular/packages/compiler-cli/src/ngtsc/docs/src/initializer_api_function_extractor.ts` L143–171 （▶ の行: 144–146, 153, 155, 157, 169）

```ts
143 │   // Extract additional docs metadata from the initializer API JSDoc tag.
144 ▶   const metadataTag = jsdocTags.find((t) => t.name === initializerApiTag);
145 ▶   if (metadataTag === undefined) {
146 ▶     throw new Error(
147 │       'Initializer API: Detected initializer API function does ' +
148 │         `not have "@initializerApiFunction" tag: ${name}`,
149 │     );
150 │   }
151 │ 
152 │   let parsedMetadata: InitializerApiFunctionEntry['__docsMetadata__'] = undefined;
153 ▶   if (metadataTag.comment.trim() !== '') {
154 │     try {
155 ▶       parsedMetadata = JSON.parse(metadataTag.comment) as typeof parsedMetadata;
156 │     } catch (e: unknown) {
157 ▶       throw new Error(`Could not parse initializer API function metadata: ${e}`);
158 │     }
159 │   }
160 │ 
161 │   return {
162 │     entryType: EntryType.InitializerApiFunction,
163 │     name,
164 │     description,
165 │     jsdocTags,
166 │     rawComment,
167 │     callFunction,
168 │     subFunctions,
169 ▶     __docsMetadata__: parsedMetadata,
170 │   };
171 │ }
```

📄 `angular/packages/compiler-cli/src/ngtsc/docs/src/initializer_api_function_extractor.ts` L173–210 （▶ の行: 180–181, 184, 187, 199, 206, 208）

```ts
173 │ /**
174 │  * Gets the container node of the given variable declaration.
175 │  *
176 │  * A variable declaration may be annotated with e.g. `@initializerApiFunction`,
177 │  * but the JSDoc tag is not attached to the node, but to the containing variable
178 │  * statement.
179 │  */
180 ▶ function getContainerVariableStatement(node: ts.VariableDeclaration): ts.VariableStatement | null {
181 ▶   if (!ts.isVariableDeclarationList(node.parent)) {
182 │     return null;
183 │   }
184 ▶   if (!ts.isVariableStatement(node.parent.parent)) {
185 │     return null;
186 │   }
187 ▶   return node.parent.parent;
188 │ }
189 │ 
190 │ /**
191 │  * Extracts all given signatures and returns them as a function with
192 │  * overloads.
193 │  *
194 │  * The implementation of the function may be attached later, or may
195 │  * be non-existent. E.g. initializer APIs declared using an interface
196 │  * with call signatures do not have an associated implementation function
197 │  * that is statically retrievable. The constant holds the overall API description.
198 │  */
199 ▶ function extractFunctionWithOverloads(
200 │   name: string,
201 │   type: ts.Type,
202 │   typeChecker: ts.TypeChecker,
203 │ ): FunctionDefinitionEntry {
204 │   return {
205 │     name,
206 ▶     signatures: extractCallSignatures(name, typeChecker, type),
207 │     // Implementation may be populated later.
208 ▶     implementation: null,
209 │   };
210 │ }
```

タグの文が空でなければ JSON として読み、`__docsMetadata__` に入れます。いま使われている鍵は `showTypesInSignaturePreview`（entities.ts:258、`output` が `true`）だけです。JSON でなければ 157 行目の例外で、抽出の全体が止まります（デモの「metadata が JSON でない」）。

## 6. デモ：関数と initializer API の Entry

> **🧪 記録：@angular/compiler-cli 22.2.7 の NgtscProgram.getApiDocumentation**
>
> 記録のスクリプトは第 1 回と同じ共通部分です。読みやすさのため、引数（`params`）は 1 つを 1 行の文字列（`名前?: 型 // 説明`）に縮め、`isNewType`・`entryType: 'function'` などシグネチャごとに同じ欄は省きました。ほかの欄は JSON のままです。
>
> （ボタンで動かすデモです。Markdown では説明だけを載せています。）

- 「多重定義（実装に JSDoc なし）」：`signatures` は 2 つ、`implementation` の引数は実装のもの、戻り値の型は 1 つ目の多重定義の `number` です。
- 「型引数と既定値・型の述語」：`@param` の文は引数の説明（`// 元のオブジェクト`）と Entry の `jsdocTags` の両方に入ります。多重定義の無い関数では、signatures の 1 つと implementation が同じ中身です。
- 「定数 + インターフェース（input 風）」：`callFunction.implementation` と子の `implementation` は `null` です。インターフェース `FieldFunction` も別の Entry として出ます。Angular は `InputFunction` などに `@docsPrivate` を付けて外しています（[第 1 回](01-apid-extractor.md)）。

📄 `記録のスクリプト lib.mjs と rec-ch5.mjs（抜粋）`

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

// rec-ch5.mjs（場面を作る部分。各場面の入力はデモに出したとおり）
// 第 5 回の記録：関数・多重定義・型引数・initializer API の Entry を見る。
import fs from 'node:fs';
import {run, json} from './lib.mjs';
import {writeData, filesBlock} from './gen.mjs';

// 引数は 1 行に縮める（欄の名前は JSON のまま）。
const param = (p) => `${p.isRestParam ? '...' : ''}${p.name}${p.isOptional ? '?' : ''}: ${p.type}${p.description ? '  // ' + p.description : ''}`;
function sigView(s) {
  if (!s) return s;
  const o = {name: s.name, params: s.params.map(param), returnType: s.returnType};
  if (s.generics.length) o.generics = s.generics;
  if (s.returnDescription !== undefined) o.returnDescription = s.returnDescription;
  o.description = s.description;
  if (s.jsdocTags.length) o.jsdocTags = s.jsdocTags;
  o.rawComment = s.rawComment;
  return o;
}
const defView = (d) => ({name: d.name, signatures: d.signatures.map(sigView), implementation: sigView(d.implementation)});
function view(e) {
  const {source, ...rest} = e;
  if (e.entryType === 'function') return {...rest, signatures: e.signatures.map(sigView), implementation: sigView(e.implementation)};
  if (e.entryType === 'initializer_api_function') return {...rest, callFunction: defView(e.callFunction), subFunctions: e.subFunctions.map(defView)};
  return {name: e.name, entryType: e.entryType, '…': '（この場面では省略）'};
}
function scene(group, key, label, src, note) {
  const files = {'index.ts': src};
  const r = run(files);
  const blocks = filesBlock(files);
  if (r.error) blocks.push({title: '結果：例外', text: r.error});
  else for (const e of r.entries) blocks.push({title: `結果：${e.name}（${e.entryType}）`, text: json(view(e))});
  return {group, key, label, ...(note ? {note} : {}), blocks};
}

```

## テストと直し方

- function\_doc\_extraction\_spec.ts の `describe('ngtsc function docs extraction')`（:21）に 8 本あり、多重定義は `'should extract overloaded functions'`（:101）、説明の選び方は :129 と :154、型の述語は :199 です。:101 は signatures だけを確かめ、`implementation.returnType` を見ていません。
- initializer\_api\_extraction\_spec.ts の `describe('ngtsc initializer API docs extraction')`（:70）は、`describe('interface-based')`（:87、6 本）と `describe('function-based')`（:158、5 本）に分かれます。function-based は説明（:163）とタグ（:169）を確かめ、`rawComment` は確かめていません。metadata の JSON を確かめる spec もありません。
- 走らせたコマンドと結果は[第 1 回](01-apid-extractor.md)と同じです（doc\_extraction の 116 specs、0 failures）。`implementation.returnType` と initializer API の `rawComment` は、同じ作業木に一時的な spec を足して 8576f161ae4 でも同じ値になることを確かめ、そのあと消しました。

1. **rawComment を直すなら**

   initializer\_api\_function\_extractor.ts の 136 行目を `callFunction.implementation.rawComment` にする 1 行です。spec は initializer\_api\_extraction\_spec.ts の `describe('function-based')` に `'should extract container raw comment'` のような it を足し、`/**` から始まることを確かめます。
2. **implementation の戻り値の型を実装から取るなら**

   function\_extractor.ts の 64 行目で、35 行目の `signature` ではなく `implementation` の宣言のシグネチャから `extractReturnType` を呼びます。spec は function\_doc\_extraction\_spec.ts の :101 に `implementation.returnType` の expect を 1 行足します。

## 聞かれそうな質問

**Q. 多重定義のある関数は、ページでどう分かれますか。**

JSON では `signatures` に多重定義が 1 つずつ（function\_extractor.ts:165 の型の呼び出しのシグネチャ）、`implementation` に実装が入ります（:61〜72）。描画は signatures があれば signatures を使います。

**Q. JSDoc は多重定義と実装のどちらに書けばよいですか。**

どちらでも Entry の説明になります。実装に JSDoc があれば実装、無ければ JSDoc のある最初の多重定義です（:85〜89）。多重定義ごとの説明は signatures のそれぞれに入ります（:170）。

**Q. input() はなぜ「関数」ではなく initializer\_api\_function になるのですか。**

JSDoc の `@initializerApiFunction` のタグで見分けるからです（initializer\_api\_function\_extractor.ts:58〜59）。抽出の振り分けで定数や関数より先に判定されます（extractor.ts:189）。

**Q. input.required はどこから来ますか。**

`input` の値の型 `InputFunction` のプロパティ `required` の型の、呼び出しのシグネチャです（:91〜102）。インターフェースのプロパティでなければ例外になります（:94〜98）。

**Q. 型の文字列で T | undefined が T にまとまらないのはなぜですか。**

戻り値の型に `NoTypeReduction` を付けているからです（function\_extractor.ts:193）。引数とプロパティの型は `NoTruncation` だけです（type\_extractor.ts:16）。

## 読み終えて

- signatures は関数の型の呼び出しのシグネチャ、implementation は本体のある宣言から作る。
- implementation の戻り値の型だけは渡された宣言（多重定義なら最初の 1 つ）から来る。
- initializer API はタグで見分け、値の型の呼び出しのシグネチャとプロパティから callFunction と subFunctions を作る。
- 関数の宣言で書いた initializer API の rawComment には、説明文が入っている。

---

← 前: [クラス・ディレクティブ・パイプ・NgModule・インターフェース](04-apid-class-directive.md)  
次: [定数・enum・型の別名・名前空間・デコレーター](06-apid-constants-decorators.md) →
