[目次](../README.md) › [API ドキュメントの抽出：ngtsc/docs と angular.dev の api-gen を行で読む](README.md) › 第 3 回 / 全 12 回

# クラスとインターフェースのメンバー：PropertiesExtractor

> docs/src/properties\_extractor.ts：メンバーを集めて種類ごとに振り分ける道、プロパティ・getter と setter・メソッドと多重定義・コンストラクター・呼び出しのシグネチャ（new のシグネチャは拾われない）、修飾子から MemberTags を作る方法、private・ɵ・@internal・計算された名前のメンバーを外す判定（# の private は外れない）、コンストラクターの引数プロパティの扱い。

angular/angular · 読了 約 13 分 · 発展

---

この章で分かること：クラスとインターフェースの Entry の `members` が、どのメンバーを、どの順で、どんな印（`memberTags`）を付けて並べるかです。TypeScript の型検査器から継承したメンバーまで集め、多重定義を 1 つにまとめ、private・ɵ・`@internal` を外し、修飾子を `readonly`・`static` などの印にするまでを 1 ステップずつ追います。デモでは、メンバーの書き方を変えたときに出るもの・出ないものを記録で確かめます。

読む対象は packages/compiler-cli/src/ngtsc/docs/src/properties\_extractor.ts の 1 ファイルです。クラスとインターフェースの Entry の残りの欄（extends・implements・ディレクティブの入力）は[第 4 回](04-apid-class-directive.md)、メソッドの中身（signatures と implementation）は[第 5 回](05-apid-functions.md)で読みます。

1. [1. getApiDocumentation と DocsExtractor](01-apid-extractor.md)
2. [2. DocEntry の型と JSDoc](02-apid-entities-jsdoc.md)
3. **3. クラスのメンバー**（この章）
4. [4. クラス・ディレクティブ・パイプ](04-apid-class-directive.md)
5. [5. 関数と initializer API](05-apid-functions.md)
6. [6. 定数・enum・デコレーター](06-apid-constants-decorators.md)
7. [7. Bazel の抽出ルール](07-apid-bazel-extract.md)
8. [8. コード例の差し込み](08-apid-code-examples.md)
9. [9. API のマニフェスト](09-apid-manifest.md)
10. [10. HTML への描画](10-apid-rendering.md)
11. [11. 描画の変換](11-apid-transforms.md)
12. [12. spec と issue](12-apid-tests-issues.md)

## 1. メンバーを集める

📄 `angular/packages/compiler-cli/src/ngtsc/docs/src/properties_extractor.ts` L21–58 （▶ の行: 24, 27, 30, 33, 46, 48, 55–56）

```ts
21 │ // For the purpose of extraction, we can largely treat properties and accessors the same.
22 │ 
23 │ /** A class member declaration that is *like* a property (including accessors) */
24 ▶ type PropertyDeclarationLike = ts.PropertyDeclaration | ts.AccessorDeclaration;
25 │ 
26 │ /** Type representing either a class declaration ro an interface declaration. */
27 ▶ export type ClassDeclarationLike = ts.ClassDeclaration | ts.InterfaceDeclaration;
28 │ 
29 │ /** Type representing either a class or interface member. */
30 ▶ type MemberElement = ts.ClassElement | ts.TypeElement;
31 │ 
32 │ /** Type representing a signature element of an interface. */
33 ▶ type SignatureElement = ts.CallSignatureDeclaration | ts.ConstructSignatureDeclaration;
34 │ 
35 │ /**
36 │  * Type representing either:
37 │  */
38 │ type MethodLike = ts.MethodDeclaration | ts.MethodSignature;
39 │ 
40 │ /**
41 │  * Type representing either a class property declaration or an interface property signature.
42 │  */
43 │ type PropertyLike = PropertyDeclarationLike | ts.PropertySignature;
44 │ 
45 │ /** Extractor to pull info for API reference documentation for a TypeScript class or interface. */
46 ▶ export abstract class PropertiesExtractor {
47 │   constructor(
48 ▶     protected declaration: {name: ts.Identifier} & ClassDeclarationLike,
49 │     protected typeChecker: ts.TypeChecker,
50 │   ) {}
51 │ 
52 │   /** Extract docs info specific to classes. */
53 │   extract() {
54 │     return {
55 ▶       members: this.extractSignatures().concat(this.extractAllClassMembers()),
56 ▶       generics: extractGenerics(this.declaration),
57 │     };
58 │   }
```

`PropertiesExtractor` は抽象クラスで、クラスの抽出（`ClassExtractor`）とインターフェースの抽出（`InterfaceExtractor`）の親です。55 行目の順に注意してください。**呼び出しのシグネチャが先**、そのあとにふつうのメンバーです。

📄 `angular/packages/compiler-cli/src/ngtsc/docs/src/properties_extractor.ts` L211–237 （▶ の行: 213, 216–218, 222–223, 226, 228, 230）

```ts
211 │   /** Gets all member declarations, including inherited members. */
212 │   private getMemberDeclarations(): MemberElement[] {
213 ▶     // We rely on TypeScript to resolve all the inherited members to their
214 │     // ultimate form via `getProperties`. This is important because child
215 │     // classes may narrow types or add method overloads.
216 ▶     const type = this.typeChecker.getTypeAtLocation(this.declaration);
217 ▶     const members = type.getProperties();
218 ▶     const constructor = type.getSymbol()?.members?.get(ts.InternalSymbolName.Constructor);
219 │ 
220 │     // While the properties of the declaration type represent the properties that exist
221 │     // on a class *instance*, static members are properties on the class symbol itself.
222 ▶     const typeOfConstructor = this.typeChecker.getTypeOfSymbol(type.symbol);
223 ▶     const staticMembers = typeOfConstructor.getProperties();
224 │ 
225 │     const result: MemberElement[] = [];
226 ▶     for (const member of [...(constructor ? [constructor] : []), ...members, ...staticMembers]) {
227 │       // A member may have multiple declarations in the case of function overloads.
228 ▶       const memberDeclarations = this.filterMethodOverloads(member.getDeclarations() ?? []);
229 │       for (const memberDeclaration of memberDeclarations) {
230 ▶         if (this.isDocumentableMember(memberDeclaration)) {
231 │           result.push(memberDeclaration);
232 │         }
233 │       }
234 │     }
235 │ 
236 │     return result;
237 │   }
```

1. **216〜217 行目：インスタンスの型のプロパティ**

   宣言の節（AST）を見るのではなく、型検査器に「このクラスのインスタンスの型のプロパティ」を聞きます。213〜215 行目のコメントのとおり、親クラスから受け継いだメンバーもここで一緒に来ます。子クラスが型を狭めたり多重定義を足したりしたときも、TypeScript が決めた最終の形になります。
2. **218 行目：コンストラクター**

   コンストラクターはインスタンスのプロパティではないので、クラスの記号の `members` から `__constructor` を取ります。自分のクラスのものだけで、親のコンストラクターは来ません。
3. **222〜223 行目：static はクラスそのものの型から**

   `static` のメンバーはインスタンスではなくクラス（コンストラクター関数）の型のプロパティなので、`getTypeOfSymbol` で別にもらいます。
4. **226 行目：並びは「コンストラクター → インスタンス → static」**

   デモの「readonly・static・protected・private・#」で、`static` の 2 つが最後に来たのはこの並びのためです。インスタンスの中の並びは型検査器の `getProperties()` の順で、「継承したメンバー」では自分のメンバーのあとに親のメンバーが来ました。

## 2. 多重定義を 1 つにまとめる

📄 `angular/packages/compiler-cli/src/ngtsc/docs/src/properties_extractor.ts` L239–265 （▶ の行: 240, 244–246, 248–249, 252–255, 259, 263）

```ts
239 │   /** The result only contains properties, method implementations and abstracts */
240 ▶   private filterMethodOverloads(declarations: ts.Declaration[]): ts.Declaration[] {
241 │     return declarations.filter((declaration, index) => {
242 │       // Check if the declaration is a function or method
243 │       if (
244 ▶         ts.isFunctionDeclaration(declaration) ||
245 ▶         ts.isMethodDeclaration(declaration) ||
246 ▶         ts.isConstructorDeclaration(declaration)
247 │       ) {
248 ▶         // TypeScript ensures that all declarations for a given abstract method appear consecutively.
249 ▶         const nextDeclaration = declarations[index + 1];
250 │         const isNextMethodWithSameName =
251 │           nextDeclaration &&
252 ▶           ((ts.isMethodDeclaration(nextDeclaration) &&
253 ▶             nextDeclaration.name.getText() === declaration.name?.getText()) ||
254 ▶             (ts.isConstructorDeclaration(nextDeclaration) &&
255 ▶               ts.isConstructorDeclaration(declaration)));
256 │ 
257 │         // Return only the last occurrence of a method to avoid overload duplication.
258 │         // Subsequent overloads or implementations are handled separately by the function extractor.
259 ▶         return !isNextMethodWithSameName;
260 │       }
261 │ 
262 │       // Include non-method declarations, such as properties, without filtering.
263 ▶       return true;
264 │     });
265 │   }
```

1 つのメソッドの記号には、多重定義の宣言と実装の宣言が並んで入っています。243〜247 行目の「関数・メソッド・コンストラクター」の宣言について、すぐ次の宣言が同じ名前のメソッド（か、どちらもコンストラクター）なら捨て、**最後の 1 つだけ**を残します（259 行目）。クラスなら最後は実装（本体のある宣言）で、その 1 つから `FunctionExtractor` が全部の多重定義を集め直します（[第 5 回](05-apid-functions.md)）。

244〜246 行目に**インターフェースのメソッド（`MethodSignature`）が無い**ので、インターフェースの多重定義は 1 つにまとまりません。デモの「インターフェースのシグネチャ」では、`create` が 2 つのメンバーとして出ました。

## 3. 外すメンバー

📄 `angular/packages/compiler-cli/src/ngtsc/docs/src/properties_extractor.ts` L60–97 （▶ の行: 64–65, 67, 78–79, 81–82, 84–86, 88–89, 91, 96）

```ts
60 │   /** Extracts doc info for a class's members. */
61 │   protected extractAllClassMembers(): MemberEntry[] {
62 │     const members: MemberEntry[] = [];
63 │ 
64 ▶     for (const member of this.getMemberDeclarations()) {
65 ▶       if (this.isMemberExcluded(member)) continue;
66 │ 
67 ▶       const memberEntry = this.extractClassMember(member);
68 │       if (memberEntry) {
69 │         members.push(memberEntry);
70 │       }
71 │     }
72 │ 
73 │     return members;
74 │   }
75 │ 
76 │   /** Extract docs for a class's members (methods and properties).  */
77 │   protected extractClassMember(memberDeclaration: MemberElement): MemberEntry | undefined {
78 ▶     if (this.isMethod(memberDeclaration)) {
79 ▶       return this.extractMethod(memberDeclaration);
80 │     } else if (
81 ▶       this.isProperty(memberDeclaration) &&
82 ▶       !this.hasPrivateComputedProperty(memberDeclaration)
83 │     ) {
84 ▶       return this.extractClassProperty(memberDeclaration);
85 ▶     } else if (ts.isAccessor(memberDeclaration)) {
86 ▶       return this.extractGetterSetter(memberDeclaration);
87 │     } else if (
88 ▶       ts.isConstructorDeclaration(memberDeclaration) &&
89 ▶       memberDeclaration.parameters.length > 0
90 │     ) {
91 ▶       return this.extractConstructor(memberDeclaration);
92 │     }
93 │ 
94 │     // We only expect methods, properties, and accessors. If we encounter something else,
95 │     // return undefined and let the rest of the program filter it out.
96 ▶     return undefined;
97 │   }
```

📄 `angular/packages/compiler-cli/src/ngtsc/docs/src/properties_extractor.ts` L293–317 （▶ の行: 302–303, 305, 309–315）

```ts
293 │   /**
294 │    * Gets whether a given class member should be excluded from public API docs.
295 │    * This is the case if:
296 │    *  - The member does not have a name
297 │    *  - The member is neither a method nor property
298 │    *  - The member is private
299 │    *  - The member has a name that marks it as Angular-internal.
300 │    *  - The member is marked as internal via JSDoc.
301 │    */
302 ▶   private isMemberExcluded(member: MemberElement): boolean {
303 ▶     if (ts.isConstructorDeclaration(member)) {
304 │       // A constructor has no name
305 ▶       return false;
306 │     }
307 │ 
308 │     return (
309 ▶       !member.name ||
310 ▶       !this.isDocumentableMember(member) ||
311 ▶       (!ts.isCallSignatureDeclaration(member) &&
312 ▶         member.modifiers?.some((mod) => mod.kind === ts.SyntaxKind.PrivateKeyword)) ||
313 ▶       member.name.getText() === 'prototype' ||
314 ▶       isAngularPrivateName(member.name.getText()) ||
315 ▶       isInternal(member)
316 │     );
317 │   }
```

1. **309〜315 行目：6 つの外す理由**

   名前が無い（呼び出しのシグネチャ）、記録できる種類でない、`private` の修飾子がある、名前が `prototype`、名前が ɵ か \_ で始まる（filters.ts）、`@internal`（internal.ts、[第 1 回](01-apid-extractor.md)）の 6 つです。`@internal` は JSDoc のタグでも、`// @internal` のふつうのコメントでも効きます（デモの「ɵ・\_・@internal・計算された名前」）。
2. **311〜312 行目：見るのは private の「修飾子」だけ**

   ES の `#hidden`（# で始まる本物の private）は修飾子を持たないので外れません。デモの「readonly・static・protected・private・#」では、`private secret` は消え、`#hidden` は名前 `"#hidden"` のプロパティとして出ました。いま Angular の公開パッケージの src に # のフィールドはありません。
3. **82 行目：計算された名前は「ɵ で始まる識別子」だけ外す**

   `hasPrivateComputedProperty`（isProp の引用の 371〜375 行目）は、`[ɵSTATE]` のように角かっこの中の式の文字が ɵ で始まるときだけ外します。`['ɵquoted']` は式の文字が `'ɵquoted'`（引用符から始まる）なので外れず、名前は `"['ɵquoted']"` と角かっこごと出ました。この判定はプロパティだけで、メソッドは 78 行目で先に抽出されます。
4. **88〜91 行目：引数の無いコンストラクターは出さない**

   デモの「コンストラクターの多重定義」の `Empty` は members が 0 件でした。

📄 `angular/packages/compiler-cli/src/ngtsc/docs/src/properties_extractor.ts` L319–339 （▶ の行: 320, 324–327, 329, 334–336）

```ts
319 │   /** Gets whether a class member is a method, property, or accessor. */
320 ▶   private isDocumentableMember(
321 │     member: ts.Node,
322 │   ): member is MethodLike | PropertyLike | ts.CallSignatureDeclaration {
323 │     return (
324 ▶       this.isMethod(member) ||
325 ▶       this.isProperty(member) ||
326 ▶       ts.isAccessor(member) ||
327 ▶       ts.isConstructorDeclaration(member) ||
328 │       // Signatures are documentable if they are part of an interface.
329 ▶       ts.isCallSignatureDeclaration(member)
330 │     );
331 │   }
332 │ 
333 │   /** Check if the parameter is a constructor parameter with a public modifier */
334 ▶   private isPublicConstructorParameterProperty(node: ts.Node): boolean {
335 ▶     if (ts.isParameterPropertyDeclaration(node, node.parent) && node.modifiers) {
336 ▶       return node.modifiers.some((modifier) => modifier.kind === ts.SyntaxKind.PublicKeyword);
337 │     }
338 │     return false;
339 │   }
```

📄 `angular/packages/compiler-cli/src/ngtsc/docs/src/properties_extractor.ts` L341–376 （▶ の行: 342, 345–347, 352, 354, 358, 362, 371, 373）

```ts
341 │   /** Gets whether a member is a property. */
342 ▶   private isProperty(member: ts.Node): member is PropertyLike {
343 │     // Classes have declarations, interface have signatures
344 │     return (
345 ▶       ts.isPropertyDeclaration(member) ||
346 ▶       ts.isPropertySignature(member) ||
347 ▶       this.isPublicConstructorParameterProperty(member)
348 │     );
349 │   }
350 │ 
351 │   /** Gets whether a member is a method. */
352 ▶   private isMethod(member: ts.Node): member is MethodLike {
353 │     // Classes have declarations, interface have signatures
354 ▶     return ts.isMethodDeclaration(member) || ts.isMethodSignature(member);
355 │   }
356 │ 
357 │   /** Gets whether the given signature declaration is documentable. */
358 ▶   private isDocumentableSignature(
359 │     signature: ts.SignatureDeclaration,
360 │   ): signature is SignatureElement {
361 │     return (
362 ▶       ts.isConstructSignatureDeclaration(signature) || ts.isCallSignatureDeclaration(signature)
363 │     );
364 │   }
365 │ 
366 │   /**
367 │    * Check wether a member has a private computed property name like [ɵWRITABLE_SIGNAL]
368 │    *
369 │    * This will prevent exposing private computed properties in the docs.
370 │    */
371 ▶   private hasPrivateComputedProperty(property: PropertyLike) {
372 │     return (
373 ▶       ts.isComputedPropertyName(property.name) && property.name.expression.getText().startsWith('ɵ')
374 │     );
375 │   }
376 │ }
```

1. **334〜338 行目：引数プロパティは public だけ**

   `constructor(public x: number)` の引数は `x` というプロパティも宣言します。336 行目は `public` の修飾子があるときだけ「プロパティ」とみなすので、`readonly y`・`protected z` は出ません（`private w` は 312 行目の判定の前にここで落ちます）。デモの「コンストラクターの引数プロパティ」では、出たプロパティは `x` だけでした。
2. **324〜330 行目：construct シグネチャが無い**

   記録できる種類は、メソッド・プロパティ・アクセサー・コンストラクター・呼び出しのシグネチャです。`new (name: string): object` の construct シグネチャ（`ConstructSignatureDeclaration`）は入っていません。だから 358〜363 行目が construct シグネチャを「記録できる」と言っても、`computeAllSignatureDeclarations`（tags の引用の 203 行目）で両方を満たすことはなく、インターフェースの `new (…)` はどこにも出ません。デモの「インターフェースのシグネチャ」がその記録です。

construct シグネチャの扱いは 2024-01-23 の fe4343cf13d（「インターフェースの呼び出しと construct のシグネチャを抜き出す」、`InputFunction` のため）で入り、そのときの `isDocumentableMember` はシグネチャをどちらも含みませんでした。2024-07-13 の 38b93201c5a（issue #56969）が 329 行目の呼び出しのシグネチャだけを足しています。Angular の core の `Type<T>`（`new (...args: any[]): T` を持つインターフェース）が、この形に当たります。

## 4. 種類ごとの抽出

📄 `angular/packages/compiler-cli/src/ngtsc/docs/src/properties_extractor.ts` L99–133 （▶ の行: 101, 105–107, 113–114, 119, 121, 124, 131）

```ts
 99 │   /** Extract docs for all call signatures in the current class/interface. */
100 │   protected extractSignatures(): MemberEntry[] {
101 ▶     return this.computeAllSignatureDeclarations().map((s) => this.extractSignature(s));
102 │   }
103 │ 
104 │   /** Extracts docs for a class method. */
105 ▶   protected extractMethod(methodDeclaration: MethodLike): MethodEntry {
106 ▶     const functionExtractor = new FunctionExtractor(
107 ▶       methodDeclaration.name.getText(),
108 │       methodDeclaration,
109 │       this.typeChecker,
110 │     );
111 │     return {
112 │       ...functionExtractor.extract(),
113 ▶       memberType: MemberType.Method,
114 ▶       memberTags: this.getMemberTags(methodDeclaration),
115 │     };
116 │   }
117 │ 
118 │   /** Extracts docs for a signature element (usually inside an interface). */
119 ▶   protected extractSignature(signature: SignatureElement): MethodEntry {
120 │     // No name for the function if we are dealing with call signatures.
121 ▶     // For construct signatures we are using `new` as the name of the function for now.
122 │     // TODO: Consider exposing a new entry type for signature types.
123 │     const functionExtractor = new FunctionExtractor(
124 ▶       ts.isConstructSignatureDeclaration(signature) ? 'new' : '',
125 │       signature,
126 │       this.typeChecker,
127 │     );
128 │     return {
129 │       ...functionExtractor.extract(),
130 │       memberType: MemberType.Method,
131 ▶       memberTags: [],
132 │     };
133 │   }
```

📄 `angular/packages/compiler-cli/src/ngtsc/docs/src/properties_extractor.ts` L135–166 （▶ の行: 136, 138–139, 141, 148, 151, 155, 157, 164）

```ts
135 │   /** Extracts doc info for a property declaration. */
136 ▶   protected extractClassProperty(propertyDeclaration: PropertyLike): PropertyEntry {
137 │     return {
138 ▶       name: propertyDeclaration.name.getText(),
139 ▶       type: extractResolvedTypeString(propertyDeclaration, this.typeChecker),
140 │       memberType: MemberType.Property,
141 ▶       memberTags: this.getMemberTags(propertyDeclaration),
142 │       description: extractJsDocDescription(propertyDeclaration),
143 │       jsdocTags: extractJsDocTags(propertyDeclaration),
144 │     };
145 │   }
146 │ 
147 │   /** Extracts doc info for an accessor member (getter/setter). */
148 ▶   protected extractGetterSetter(accessor: ts.AccessorDeclaration): PropertyEntry {
149 │     return {
150 │       ...this.extractClassProperty(accessor),
151 ▶       memberType: ts.isGetAccessor(accessor) ? MemberType.Getter : MemberType.Setter,
152 │     };
153 │   }
154 │ 
155 ▶   protected extractConstructor(constructorDeclaration: ts.ConstructorDeclaration): MethodEntry {
156 │     const functionExtractor = new FunctionExtractor(
157 ▶       'constructor',
158 │       constructorDeclaration,
159 │       this.typeChecker,
160 │     );
161 │     return {
162 │       ...functionExtractor.extract(),
163 │       memberType: MemberType.Method,
164 ▶       memberTags: this.getMemberTags(constructorDeclaration),
165 │     };
166 │   }
```

- 105〜116 行目：メソッドは `FunctionExtractor` の結果に `memberType: 'method'` と印を足したものです。だからメソッドのメンバーは `signatures`・`implementation`・`rawComment` を持ちます。実装に JSDoc が無ければ最初の多重定義の説明が Entry の `description` になります（デモの「メソッドの多重定義」の `文字列を読む。`、[第 5 回](05-apid-functions.md)）。
- 119〜133 行目：呼び出しのシグネチャは名前が `''`、印はいつも空です（131 行目）。継承したインターフェースから来ても `override` は付きません（デモの `Named`）。124 行目の `'new'` は、3 節のとおり通りません。
- 138 行目：名前は `getText()`、つまり書いたままの文字です。`'kebab-name'` は引用符ごと、`[key]` は角かっこごと名前になります。
- 139 行目：型は型検査器の文字列（type\_extractor.ts、[第 5 回](05-apid-functions.md)）。`static readonly VERSION = 2` は `"2"` と値の型のままで、定数のように `number` に広げません（定数は[第 6 回](06-apid-constants-decorators.md)）。
- 148〜153 行目：getter と setter は別々のメンバーです。両方あれば同じ名前が 2 つ並びます（デモの「getter だけ・setter だけ・両方」の `open`）。

## 5. memberTags を作る

📄 `angular/packages/compiler-cli/src/ngtsc/docs/src/properties_extractor.ts` L178–209 （▶ の行: 179, 182, 184–185, 188–189, 196–198, 203）

```ts
178 │   /** Gets the tags for a member (protected, readonly, static, etc.) */
179 ▶   protected getMemberTags(
180 │     member: MethodLike | PropertyLike | ts.ConstructorDeclaration,
181 │   ): MemberTags[] {
182 ▶     const tags: MemberTags[] = this.getMemberTagsFromModifiers(member.modifiers ?? []);
183 │ 
184 ▶     if (member.questionToken) {
185 ▶       tags.push(MemberTags.Optional);
186 │     }
187 │ 
188 ▶     if (member.parent !== this.declaration) {
189 ▶       tags.push(MemberTags.Inherited);
190 │     }
191 │ 
192 │     return tags;
193 │   }
194 │ 
195 │   /** Computes all signature declarations of the class/interface. */
196 ▶   private computeAllSignatureDeclarations(): SignatureElement[] {
197 ▶     const type = this.typeChecker.getTypeAtLocation(this.declaration);
198 ▶     const signatures = [...type.getCallSignatures(), ...type.getConstructSignatures()];
199 │ 
200 │     const result: SignatureElement[] = [];
201 │     for (const signature of signatures) {
202 │       const decl = signature.getDeclaration();
203 ▶       if (this.isDocumentableSignature(decl) && this.isDocumentableMember(decl)) {
204 │         result.push(decl);
205 │       }
206 │     }
207 │ 
208 │     return result;
209 │   }
```

📄 `angular/packages/compiler-cli/src/ngtsc/docs/src/properties_extractor.ts` L267–291 （▶ の行: 268, 278, 280, 282, 284, 286, 288–289）

```ts
267 │   /** Get the tags for a member that come from the declaration modifiers. */
268 ▶   private getMemberTagsFromModifiers(mods: Iterable<ts.ModifierLike>): MemberTags[] {
269 │     const tags: MemberTags[] = [];
270 │     for (const mod of mods) {
271 │       const tag = this.getTagForMemberModifier(mod);
272 │       if (tag) tags.push(tag);
273 │     }
274 │     return tags;
275 │   }
276 │ 
277 │   /** Gets the doc tag corresponding to a class member modifier (readonly, protected, etc.). */
278 ▶   private getTagForMemberModifier(mod: ts.ModifierLike): MemberTags | undefined {
279 │     switch (mod.kind) {
280 ▶       case ts.SyntaxKind.StaticKeyword:
281 │         return MemberTags.Static;
282 ▶       case ts.SyntaxKind.ReadonlyKeyword:
283 │         return MemberTags.Readonly;
284 ▶       case ts.SyntaxKind.ProtectedKeyword:
285 │         return MemberTags.Protected;
286 ▶       case ts.SyntaxKind.AbstractKeyword:
287 │         return MemberTags.Abstract;
288 ▶       default:
289 ▶         return undefined;
290 │     }
291 │   }
```

1. **280〜289 行目：4 つの修飾子だけを印にする**

   `static`・`readonly`・`protected`・`abstract` です。`public`・`override`・`declare`・`accessor` は 288 行目の default で捨てます。
2. **184 行目：? は optional**

   `limit?: number` は `optional` の印と、型 `number | undefined` になります。
3. **188〜190 行目：宣言の親が自分でなければ 'override'**

   メンバーの宣言の `parent`（そのメンバーを書いた節）が、いま抽出しているクラスやインターフェースでなければ `MemberTags.Inherited`、値は `'override'` です（[第 2 回](02-apid-entities-jsdoc.md)）。デモの「継承したメンバー」では、子が書き直した `run` には付かず、受け継いだだけの `baseValue` と `helper` に付きました。印の名前は「上書き」でも、意味は「よそで宣言された」です。

> [!WARNING]
> **ハマりどころ**
>
> 188 行目は、コンストラクターの引数プロパティでも当たってしまいます。`constructor(public x: number)` の `x` の宣言は引数で、その `parent` はクラスではなくコンストラクターだからです。8576f161ae4 のソースでは `x` に `'override'` が付きます（この版の作業木に一時的な spec を足して確かめました）。main の 8dd33e726b4（2026-09-05「don't mark constructor parameter properties as inherited」）が、引数プロパティならコンストラクターの親（クラス）と比べる `getDeclaringNode` を足して直し、22.2.x にも 01949c53a61 として入りました。デモの記録（22.2.7）では `x` の印は空です。コミットの文によると、API リファレンスでは `ActivationStart` のページに `override snapshot` と出ていました。

## 6. デモ：メンバーの書き方と、出るもの

> **🧪 記録：@angular/compiler-cli 22.2.7 の NgtscProgram.getApiDocumentation**
>
> 記録のスクリプトは第 1 回と同じ共通部分です。Entry の `members` を、名前・種類・印・型（プロパティ）と、シグネチャを 1 行にしたもの（メソッド）に縮めて出しています。並びは JSON の順のままです。
>
> （ボタンで動かすデモです。Markdown では説明だけを載せています。）

- 「readonly・static・protected・private・#」：`private secret` だけが消え、`#hidden` は出ます。`abstract load()` の signatures は 1 つで、implementation と同じ形です。
- 「ɵ・\_・@internal・計算された名前」：消えたのは `ɵcmpRef`・`_cache`・`internalDoc`・`internalLine`・`[ɵSTATE]` の 5 つです。
- 「インターフェースのシグネチャ」：名前 `''` の呼び出しのシグネチャが先頭に出て、`new (…)` は出ません。インターフェースのメソッドは `signatures` が空で、`implementation` だけを持ちます。

📄 `記録のスクリプト lib.mjs と rec-ch3.mjs（抜粋）`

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

// rec-ch3.mjs（場面を作る部分。各場面の入力はデモに出したとおり）
// 第 3 回の記録：クラスとインターフェースのメンバーの書き方を変えて、members に何が出るかを見る。
import fs from 'node:fs';
import {run, json} from './lib.mjs';
import {writeData, filesBlock} from './gen.mjs';

const sig = (s) => `(${s.params.map((p) => `${p.isRestParam ? '...' : ''}${p.name}${p.isOptional ? '?' : ''}: ${p.type}`).join(', ')}): ${s.returnType}`;
function member(m) {
  const o = {name: m.name, memberType: m.memberType, memberTags: m.memberTags};
  if (m.type !== undefined) o.type = m.type;
  if (m.signatures) {
    o.signatures = m.signatures.map((s) => `${sig(s)}${s.description ? '  // ' + s.description : ''}`);
    o.implementation = sig(m.implementation);
  }
  if (m.description) o.description = m.description;
  return o;
}
function scene(group, key, label, src, note) {
  const files = {'index.ts': src};
  const r = run(files);
  const blocks = filesBlock(files);
  if (r.error) blocks.push({title: '結果：例外', text: r.error});
  else for (const e of r.entries) blocks.push({title: `結果：${e.name} の members（${e.members.length} 件、出た順）`, text: json(e.members.map(member))});
  return {group, key, label, ...(note ? {note} : {}), blocks};
}

```

## テストと直し方

- class\_doc\_extraction\_spec.ts の `describe('ngtsc class docs extraction')`（:28）の 22 本と、interface\_doc\_extraction\_spec.ts の `describe('ngtsc interface docs extraction')`（:28）の 11 本がこのファイルを固めます。印は `'should extract member tags'`（class :266・interface :170）、継承は `'should extract inherited members'`（class :578・interface :263）、多重定義は `'should extract methods with overloads'`（class :140）、呼び出しのシグネチャは `'should extract call signatures'`（interface :78）です。
- class :693 の `'should extract public constructor parameters'` の入力は `constructor(public foo: string, private: bar: string, protected: baz: string)` で、`private: bar: string` は TypeScript の文法として正しくありません（`private` という名前の引数と、型の後ろのよけいな `: string`）。「private と protected の引数プロパティが出ない」ことは、この spec では確かめられていません。
- construct シグネチャ・`#` の private・`['ɵ…']` の名前・インターフェースのメソッドの多重定義を確かめる spec はありません。
- 走らせたコマンドと結果は[第 1 回](01-apid-extractor.md)と同じです（doc\_extraction の 116 specs、0 failures）。引数プロパティの `'override'` は、同じ作業木に一時的な spec を足して 8576f161ae4 の振る舞いを出し、確かめたあと消しました。

1. **construct シグネチャを出すなら**

   properties\_extractor.ts の 324〜330 行目に `ts.isConstructSignatureDeclaration(member)` を足すのが最小です。311 行目の判定もシグネチャを private の判定から外しているので、合わせて見直します。spec は interface\_doc\_extraction\_spec.ts の :78 の隣に「`new (name: string)` が名前 `'new'`・`isNewType` のメンバーになる」it を足します。
2. **# の private を外すなら**

   309〜315 行目に `ts.isPrivateIdentifier(member.name)` を足します。spec は class :248 の `'should not extract private class members'` の入力に `#x` を 1 行足す形です。
3. **引数プロパティの spec を直すなら**

   class :700 の入力を `constructor(public foo: string, private bar: string, protected baz: string)` にします。期待（3 件）は変わりません。

## 聞かれそうな質問

**Q. 親クラスのメンバーもページに出ますか。**

出ます。型検査器のインスタンスの型のプロパティを全部集めるからです（properties\_extractor.ts:216〜217）。宣言の親が自分でないので `'override'` の印が付きます（:188〜190）。

**Q. private のメンバーはどう外れますか。**

`private` の修飾子を見て外します（:311〜312）。ES の `#name` は修飾子が無いので外れません（デモ）。コンストラクターの引数プロパティは `public` のものだけがプロパティになります（:334〜338）。

**Q. getter と setter が両方あるとき、1 つにまとまりますか。**

まとまりません。宣言ごとに `getter` と `setter` のメンバーが 1 つずつできます（:148〜153）。

**Q. メソッドの多重定義はいくつのメンバーになりますか。**

クラスなら 1 つで、最後の宣言（実装）から作ります（:259）。インターフェースのメソッドは :244〜246 の判定に入らないので、多重定義の数だけメンバーができます。

**Q. インターフェースの new (…) はどこに出ますか。**

出ません。:358〜363 では記録できる種類ですが、:324〜330 の `isDocumentableMember` に construct シグネチャが無く、:203 で両方を満たさないからです。

## 読み終えて

- メンバーは型検査器から集めるので、継承したものも来る。並びは呼び出しのシグネチャ → コンストラクター → インスタンス → static。
- クラスのメソッドの多重定義は最後の宣言 1 つにまとめ、インターフェースのメソッドはまとめない。
- 外すのは private の修飾子・ɵ と \_・`@internal`・`prototype`・ɵ の識別子の計算された名前で、`#` と construct シグネチャは抜けがある。
- 印は static・readonly・protected・abstract・optional と、よそで宣言された印 'override'。引数プロパティの誤った 'override' は main と 22.2.x で直った。

---

← 前: [DocEntry の型と JSDoc の読み方](02-apid-entities-jsdoc.md)  
次: [クラス・ディレクティブ・パイプ・NgModule・インターフェース](04-apid-class-directive.md) →
