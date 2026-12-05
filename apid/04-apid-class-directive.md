[目次](../README.md) › [API ドキュメントの抽出：ngtsc/docs と angular.dev の api-gen を行で読む](README.md) › 第 4 回 / 全 12 回

# クラス・ディレクティブ・パイプ・NgModule・インターフェース

> docs/src/class\_extractor.ts・interface\_extractor.ts・generics\_extractor.ts：ClassExtractor と抽象クラス・継承の書き方、DirectiveExtractor が入力と出力をメタデータの読み手から取る道、PipeExtractor がパイプの使い方の構文（value | name:arg）を組み立てる方法、セレクターから別名を取る関数、NgModule の扱い、インターフェースの継承と型引数。

angular/angular · 読了 約 13 分 · 発展

---

この章で分かること：クラスの Entry が「ふつうのクラス・ディレクティブ・コンポーネント・パイプ・NgModule」のどれになるかを誰が決め、それぞれの Entry に何が足されるかです。ディレクティブの入力と出力は、デコレーターの字面ではなくコンパイラの解析の結果（メタデータ）から読みます。`input()` と `@Input()` が同じ形で JSON に入る理由、パイプの使い方の文字列 `value | name:arg` の作り方、セレクターから取る別名、インターフェースの extends を 1 ステップずつ読みます。

読む対象は packages/compiler-cli/src/ngtsc/docs/src/class\_extractor.ts・interface\_extractor.ts・generics\_extractor.ts です。メンバーの集め方と印は[第 3 回](03-apid-members.md)で読みました。メタデータがどう作られるかは [anx-directive-shared-io](../anx/05-anx-directive-shared-io.md)（入力と出力）と [anx-signal-apis](../anx/06-anx-signal-apis.md)（`input()` などを見つける）で読みました。

1. [1. getApiDocumentation と DocsExtractor](01-apid-extractor.md)
2. [2. DocEntry の型と JSDoc](02-apid-entities-jsdoc.md)
3. [3. クラスのメンバー](03-apid-members.md)
4. **4. クラス・ディレクティブ・パイプ**（この章）
5. [5. 関数と initializer API](05-apid-functions.md)
6. [6. 定数・enum・デコレーター](06-apid-constants-decorators.md)
7. [7. Bazel の抽出ルール](07-apid-bazel-extract.md)
8. [8. コード例の差し込み](08-apid-code-examples.md)
9. [9. API のマニフェスト](09-apid-manifest.md)
10. [10. HTML への描画](10-apid-rendering.md)
11. [11. 描画の変換](11-apid-transforms.md)
12. [12. spec と issue](12-apid-tests-issues.md)

## 1. クラスの Entry

📄 `angular/packages/compiler-cli/src/ngtsc/docs/src/class_extractor.ts` L26–48 （▶ の行: 27, 36, 38–46）

```ts
26 │ /** Extractor to pull info for API reference documentation for a TypeScript class or interface. */
27 ▶ class ClassExtractor extends PropertiesExtractor {
28 │   constructor(
29 │     declaration: {name: ts.Identifier} & ClassDeclarationLike,
30 │     typeChecker: ts.TypeChecker,
31 │   ) {
32 │     super(declaration, typeChecker);
33 │   }
34 │ 
35 │   /** Extract docs info specific to classes. */
36 ▶   override extract(): ClassEntry {
37 │     return {
38 ▶       name: this.declaration.name.text,
39 ▶       isAbstract: this.isAbstract(),
40 ▶       entryType: EntryType.UndecoratedClass,
41 ▶       ...super.extract(),
42 ▶       description: extractJsDocDescription(this.declaration),
43 ▶       jsdocTags: extractJsDocTags(this.declaration),
44 ▶       rawComment: extractRawJsDoc(this.declaration),
45 ▶       extends: this.extractInheritance(this.declaration),
46 ▶       implements: this.extractInterfaceConformance(this.declaration),
47 │     };
48 │   }
```

1. **40〜41 行目：既定は UndecoratedClass、members と generics は親から**

   `...super.extract()` が `PropertiesExtractor` の `members` と `generics` を入れます（[第 3 回](03-apid-members.md)）。ディレクティブなどの子クラスは、この結果をさらに広げて `entryType` を上書きします。
2. **42〜44 行目：JSDoc は宣言から**

   クラスの宣言の JSDoc を、[第 2 回](02-apid-entities-jsdoc.md)の 3 つの関数で読みます。

📄 `angular/packages/compiler-cli/src/ngtsc/docs/src/class_extractor.ts` L50–74 （▶ の行: 51, 53, 56–58, 62–63, 66–67, 72）

```ts
50 │   /** Gets whether the declaration for this extractor is abstract. */
51 ▶   private isAbstract(): boolean {
52 │     const modifiers = this.declaration.modifiers ?? [];
53 ▶     return modifiers.some((mod) => mod.kind === ts.SyntaxKind.AbstractKeyword);
54 │   }
55 │ 
56 ▶   private extractInheritance(declaration: ClassDeclarationLike): string | undefined {
57 ▶     if (!declaration.heritageClauses) {
58 ▶       return undefined;
59 │     }
60 │ 
61 │     for (const clause of declaration.heritageClauses) {
62 ▶       if (clause.token === ts.SyntaxKind.ExtendsKeyword) {
63 ▶         // We are assuming a single class can only extend one class.
64 │         const types = clause.types;
65 │         if (types.length > 0) {
66 ▶           const baseClass: ts.ExpressionWithTypeArguments = types[0];
67 ▶           return baseClass.getText();
68 │         }
69 │       }
70 │     }
71 │ 
72 ▶     return undefined;
73 │   }
74 │ }
```

📄 `angular/packages/compiler-cli/src/ngtsc/docs/src/properties_extractor.ts` L168–176 （▶ の行: 171–172, 175）

```ts
168 │   protected extractInterfaceConformance(
169 │     declaration: ClassDeclaration & ClassDeclarationLike,
170 │   ): string[] {
171 ▶     const implementClause = declaration.heritageClauses?.find(
172 ▶       (clause) => clause.token === ts.SyntaxKind.ImplementsKeyword,
173 │     );
174 │ 
175 ▶     return implementClause?.types.map((m) => m.getText()) ?? [];
176 │   }
```

📄 `angular/packages/compiler-cli/src/ngtsc/docs/src/generics_extractor.ts` L13–26 （▶ の行: 18, 20–24）

```ts
13 │ type DeclarationWithTypeParams = {
14 │   typeParameters?: ts.NodeArray<ts.TypeParameterDeclaration> | undefined;
15 │ };
16 │ 
17 │ /** Gets a list of all the generic type parameters for a declaration. */
18 ▶ export function extractGenerics(declaration: DeclarationWithTypeParams): GenericEntry[] {
19 │   return (
20 ▶     declaration.typeParameters?.map((typeParam) => ({
21 ▶       name: typeParam.name.getText(),
22 ▶       constraint: typeParam.constraint?.getText(),
23 ▶       default: typeParam.default?.getText(),
24 ▶     })) ?? []
25 │   );
26 │ }
```

- 51〜54 行目：`isAbstract` はクラスの修飾子に `abstract` があるかだけです。
- 62〜68 行目：extends は**書いたままの文字列**（`getText()`）で、型引数ごと `"BaseRepo<T>"` になります。implements も 175 行目で同じく文字列の配列です。親の Entry へのリンクは描画の側が名前から作ります（[第 11 回](11-apid-transforms.md)）。
- generics\_extractor.ts の 20〜24 行目：型引数も `getText()` で、制約（`extends` の右）と既定値（`=` の右）が無ければ欄ごと無くなります（JSON では `undefined` は書かれない）。デモの「抽象クラス・継承・型引数」の `K` は `{"constraint": "keyof T", "default": "'id'"}` でした。

継承したメンバーの型は、[第 3 回](03-apid-members.md)の properties\_extractor.ts 139 行目で**親の宣言の節**から型検査器に聞きます。子が親に型引数を渡しても、その型引数で置き換えた型にはなりません。デモの「インターフェースの extends と型引数」では、`Plugin extends Versioned<string>` の継承したメンバー `version` の型が、`string` ではなく親の型引数の名前 `"V"` のままでした。

## 2. どの抽出を使うか：メタデータの読み手に聞く

📄 `angular/packages/compiler-cli/src/ngtsc/docs/src/class_extractor.ts` L176–201 （▶ の行: 177, 182, 186–188, 190–192, 194, 196–197, 200）

```ts
176 │ /** Extracts documentation info for a class, potentially including Angular-specific info.  */
177 ▶ export function extractClass(
178 │   classDeclaration: {name: ts.Identifier} & ts.ClassDeclaration,
179 │   metadataReader: MetadataReader,
180 │   typeChecker: ts.TypeChecker,
181 │ ): ClassEntry {
182 ▶   const ref = new Reference(classDeclaration);
183 │ 
184 │   let extractor: ClassExtractor;
185 │ 
186 ▶   let directiveMetadata = metadataReader.getDirectiveMetadata(ref);
187 ▶   let pipeMetadata = metadataReader.getPipeMetadata(ref);
188 ▶   let ngModuleMetadata = metadataReader.getNgModuleMetadata(ref);
189 │ 
190 ▶   if (directiveMetadata) {
191 ▶     extractor = new DirectiveExtractor(classDeclaration, ref, directiveMetadata, typeChecker);
192 ▶   } else if (pipeMetadata) {
193 │     extractor = new PipeExtractor(classDeclaration, ref, pipeMetadata, typeChecker);
194 ▶   } else if (ngModuleMetadata) {
195 │     extractor = new NgModuleExtractor(classDeclaration, ref, typeChecker);
196 ▶   } else {
197 ▶     extractor = new ClassExtractor(classDeclaration, typeChecker);
198 │   }
199 │ 
200 ▶   return extractor.extract();
201 │ }
```

1. **182 行目：クラスへの参照を作る**

   `Reference` は ngtsc がクラスを指すときの形です（[ngtsc-references-imports](../ngtsc/06-ngtsc-references-imports.md)）。
2. **186〜188 行目：3 つのメタデータを聞く**

   `metadataReader` は[第 1 回](01-apid-extractor.md)の `getApiDocumentation` が `ensureAnalyzed` のあとに渡したものです。解析で `@Directive`・`@Component`・`@Pipe`・`@NgModule` と分かったクラスなら、それぞれのメタデータが返ります（読み手のしくみは [ngtsc-metadata-registry](../ngtsc/10-ngtsc-metadata-registry.md)）。デコレーターの名前を文字で探しているのではないので、`import {Directive as D}` と名前を変えても同じに判定されます。
3. **190〜198 行目：ディレクティブ → パイプ → NgModule → ふつうのクラス**

   コンポーネントはディレクティブのメタデータの一種なので 191 行目に入り、Entry の種類は `isComponent` で分けます（3 節の 97 行目）。

## 3. ディレクティブとコンポーネント

📄 `angular/packages/compiler-cli/src/ngtsc/docs/src/class_extractor.ts` L76–100 （▶ の行: 77, 81, 88–90, 93–98）

```ts
 76 │ /** Extractor to pull info for API reference documentation for an Angular directive. */
 77 ▶ class DirectiveExtractor extends ClassExtractor {
 78 │   constructor(
 79 │     declaration: {name: ts.Identifier} & ts.ClassDeclaration,
 80 │     protected reference: Reference,
 81 ▶     protected metadata: DirectiveMeta,
 82 │     checker: ts.TypeChecker,
 83 │   ) {
 84 │     super(declaration, checker);
 85 │   }
 86 │ 
 87 │   /** Extract docs info for directives and components (including underlying class info). */
 88 ▶   override extract(): DirectiveEntry {
 89 ▶     const selector = this.metadata.selector ?? '';
 90 ▶     const aliases = extractAliasesFromSelector(selector);
 91 │ 
 92 │     return {
 93 ▶       ...super.extract(),
 94 ▶       isStandalone: this.metadata.isStandalone,
 95 ▶       selector,
 96 ▶       exportAs: this.metadata.exportAs ?? [],
 97 ▶       entryType: this.metadata.isComponent ? EntryType.Component : EntryType.Directive,
 98 ▶       ...(aliases.length > 0 && {aliases}),
 99 │     };
100 │   }
```

- 89 行目：セレクターが無いディレクティブ（抽象的な基底のディレクティブなど）は空文字です。
- 94・96 行目：`isStandalone` と `exportAs` は解析の結果そのものです。`exportAs: 'tip, tip2'` と書けば解析が分けた配列 `["tip", "tip2"]` になります。
- 98 行目：別名が 1 つ以上あるときだけ `aliases` の欄を作ります（下の「セレクターから別名」）。

### 入力と出力

📄 `angular/packages/compiler-cli/src/ngtsc/docs/src/class_extractor.ts` L102–133 （▶ の行: 103–104, 106, 108–110, 113, 115–116, 124–125, 131）

```ts
102 │   /** Extracts docs info for a directive property, including input/output metadata. */
103 ▶   override extractClassProperty(propertyDeclaration: ts.PropertyDeclaration): PropertyEntry {
104 ▶     const entry = super.extractClassProperty(propertyDeclaration);
105 │ 
106 ▶     const inputMetadata = this.getInputMetadata(propertyDeclaration);
107 │     if (inputMetadata) {
108 ▶       entry.memberTags.push(MemberTags.Input);
109 ▶       entry.inputAlias = inputMetadata.bindingPropertyName;
110 ▶       entry.isRequiredInput = inputMetadata.required;
111 │     }
112 │ 
113 ▶     const outputMetadata = this.getOutputMetadata(propertyDeclaration);
114 │     if (outputMetadata) {
115 ▶       entry.memberTags.push(MemberTags.Output);
116 ▶       entry.outputAlias = outputMetadata.bindingPropertyName;
117 │     }
118 │ 
119 │     return entry;
120 │   }
121 │ 
122 │   /** Gets the input metadata for a directive property. */
123 │   private getInputMetadata(prop: ts.PropertyDeclaration): InputMapping | undefined {
124 ▶     const propName = prop.name.getText();
125 ▶     return this.metadata.inputs?.getByClassPropertyName(propName) ?? undefined;
126 │   }
127 │ 
128 │   /** Gets the output metadata for a directive property. */
129 │   private getOutputMetadata(prop: ts.PropertyDeclaration): InputOrOutput | undefined {
130 │     const propName = prop.name.getText();
131 ▶     return this.metadata?.outputs?.getByClassPropertyName(propName) ?? undefined;
132 │   }
133 │ }
```

1. **103〜104 行目：プロパティの抽出を上書きする**

   ふつうのプロパティの Entry（名前・型・印）を作ってから、入力と出力の情報を足します。getter と setter も[第 3 回](03-apid-members.md)の 150 行目がこのメソッドを呼ぶので、`@Input() set value(v)` も入力になります。
2. **124〜125 行目：クラスのプロパティの名前で引く**

   `metadata.inputs` は「クラスのプロパティ名 ↔ テンプレートで使う名前」の表です。`@Input({alias: 'tipColor'})` も `input.required({alias: 'tipLabel'})` も、解析がこの表に同じ形で入れているので、抽出の側は区別しません。109 行目の `inputAlias` はテンプレートで使う名前、110 行目の `isRequiredInput` は `required` の印です。
3. **113〜117 行目：出力も同じ**

   `model()` は解析が入力と出力の両方の表に入れるので、`open` には `input` と `output` の 2 つの印が付き、`outputAlias` は `"openChange"` になりました（デモの「ディレクティブの入力と出力」）。

JSON の `type` はプロパティの型そのものなので、`input(1)` は `"InputSignal<number>"`、`@Input() text = ''` は `"string"` です。2 つの書き方で型の文字列は違い、印と別名は同じです。描画の側がこの違いを見て `input()` の形で見せる変更が、main の 459aafb2fc0（「render signal inputs, outputs and models using initializer syntax」）です（[第 11 回](11-apid-transforms.md)）。

### セレクターから別名

📄 `angular/packages/compiler-cli/src/ngtsc/docs/src/class_extractor.ts` L223–256 （▶ の行: 226–228, 230–231, 236, 244, 247–248, 250–251）

```ts
223 │ /**
224 │  * Extracts aliases from a selector string.
225 │  *
226 ▶  * Parses selectors like:
227 ▶  * - `[ngTabs]` => `['ngTabs']`
228 ▶  * - `input[ngComboboxInput]` => `['ngComboboxInput']`
229 │  * - `ng-template[ngComboboxPopupContainer]` => `['ngComboboxPopupContainer']`
230 ▶  * - `[attr1][attr2]` => `['attr1', 'attr2']`
231 ▶  * - `.class-name` => `[]` (classes are not extracted)
232 │  *
233 │  * @param selector The CSS selector string from directive/component metadata
234 │  * @returns Array of attribute names that can be used as aliases
235 │  */
236 ▶ function extractAliasesFromSelector(selector: string): string[] {
237 │   if (!selector) {
238 │     return [];
239 │   }
240 │ 
241 │   const aliases: string[] = [];
242 │   // Match attribute selectors: [attributeName] or element[attributeName]
243 │   // This regex captures the attribute name inside square brackets
244 ▶   const attributeRegex = /\[([^\]=]+)(?:=[^\]]+)?\]/g;
245 │ 
246 │   let match: RegExpExecArray | null;
247 ▶   while ((match = attributeRegex.exec(selector)) !== null) {
248 ▶     const attributeName = match[1].trim();
249 │     // Skip empty attributes
250 ▶     if (attributeName) {
251 ▶       aliases.push(attributeName);
252 │     }
253 │   }
254 │ 
255 │   return aliases;
256 │ }
```

244 行目の正規表現は、セレクターの中の `[名前]` と `[名前=値]` を**全部**拾います。2026-01-03 の ed7bfb3c889（「ディレクティブのセレクターから別名を取る」）で入りました。コメントの例（226〜231 行目）には `:not(…)` がありません。デモの「:not() と属性の値」では、`form:not([ngNoForm]):not([formGroup]),ng-form,[ngForm]` から、否定の中の `ngNoForm`・`formGroup` まで別名になり、`input[type=checkbox][appCheck]` からは `type` が別名になりました。この形のセレクターは @angular/forms の `NgForm`（ng\_form.ts:120）や `NgModel`（ng\_model.ts:167、`[ngModel]:not([formControlName]):not([formControl])`）にあります。

別名はマニフェストに入り（[第 9 回](09-apid-manifest.md)）、ガイドの文の中のコードを API のページにリンクするのに使われます。8576f161ae4 では、同じ別名を複数のディレクティブが持つと最後のものがリンク先になりました。2026-11-10 にマージされた #71741（0dafb368349「link directive selector aliases to the right API page」）は、リンクの側（adev/shared-docs/pipeline/shared/linking.mts）で別名の取り合いを解くように直しています。抽出の側の 244 行目は 2026-12-04 の main でも同じで、JSON の `aliases` には否定の中の名前が入ったままです。

## 4. パイプと NgModule

📄 `angular/packages/compiler-cli/src/ngtsc/docs/src/class_extractor.ts` L135–174 （▶ の行: 136, 146, 149–153, 158–159, 168, 171）

```ts
135 │ /** Extractor to pull info for API reference documentation for an Angular pipe. */
136 ▶ class PipeExtractor extends ClassExtractor {
137 │   constructor(
138 │     declaration: {name: ts.Identifier} & ts.ClassDeclaration,
139 │     protected reference: Reference,
140 │     private metadata: PipeMeta,
141 │     typeChecker: ts.TypeChecker,
142 │   ) {
143 │     super(declaration, typeChecker);
144 │   }
145 │ 
146 ▶   override extract(): PipeEntry {
147 │     return {
148 │       ...super.extract(),
149 ▶       pipeName: this.metadata.name,
150 ▶       entryType: EntryType.Pipe,
151 ▶       isStandalone: this.metadata.isStandalone,
152 ▶       usage: extractPipeSyntax(this.metadata, this.declaration as ts.ClassDeclaration),
153 ▶       isPure: this.metadata.isPure,
154 │     };
155 │   }
156 │ }
157 │ 
158 ▶ /** Extractor to pull info for API reference documentation for an Angular pipe. */
159 ▶ class NgModuleExtractor extends ClassExtractor {
160 │   constructor(
161 │     declaration: {name: ts.Identifier} & ts.ClassDeclaration,
162 │     protected reference: Reference,
163 │     typeChecker: ts.TypeChecker,
164 │   ) {
165 │     super(declaration, typeChecker);
166 │   }
167 │ 
168 ▶   override extract(): ClassEntry {
169 │     return {
170 │       ...super.extract(),
171 ▶       entryType: EntryType.NgModule,
172 │     };
173 │   }
174 │ }
```

📄 `angular/packages/compiler-cli/src/ngtsc/docs/src/class_extractor.ts` L203–221 （▶ の行: 204, 206, 209, 211, 213, 215, 217, 220）

```ts
203 │ function extractPipeSyntax(metadata: PipeMeta, classDeclaration: ts.ClassDeclaration): string {
204 ▶   const transformParams = classDeclaration.members.find((member) => {
205 │     return (
206 ▶       ts.isMethodDeclaration(member) &&
207 │       member.name &&
208 │       ts.isIdentifier(member.name) &&
209 ▶       member.name.getText() === 'transform'
210 │     );
211 ▶   }) as ts.MethodDeclaration;
212 │ 
213 ▶   let paramNames = transformParams.parameters
214 │     // value is the first argument, it's already referenced before the pipe
215 ▶     .slice(1)
216 │     .map((param) => {
217 ▶       return param.name.getText();
218 │     });
219 │ 
220 ▶   return `{{ value_expression | ${metadata.name}${paramNames.length ? ':' + paramNames.join(':') : ''} }}`;
221 │ }
```

1. **204〜211 行目：自分のクラスの transform を探す**

   `classDeclaration.members` は「このクラスの宣言に書いたメンバー」だけです。[第 3 回](03-apid-members.md)の型検査器から集める道とは違い、親から受け継いだ `transform` は見えません。
2. **213 行目：見つからないと例外**

   211 行目の `as ts.MethodDeclaration` は「必ずある」という前提で、見つからなければ `undefined.parameters` になります。デモの「transform を親から受け継ぐパイプ」では `Cannot read properties of undefined (reading 'parameters')` で、入口のファイルの抽出の全体が止まりました（8576f161ae4 の作業木でも同じ）。
3. **215〜220 行目：1 つ目の引数を除いて : でつなぐ**

   1 つ目の引数はパイプの左の値なので外し、残りの引数の**名前**を `:` でつなぎます。`transform(value, limit, suffix = '…')` は `value_expression | truncate:limit:suffix` です（使い方の文字列は 220 行目で二重の波かっこに包まれます）。省略できる引数も、残余引数 `...separators` も、名前だけが並びます。2025-04-19 の c990265473d（#60926「パイプの説明を良くする」）で入りました。
4. **158〜173 行目：NgModule は種類だけ変える**

   `NgModuleExtractor` は `entryType` を `'ng_module'` にするだけで、declarations や exports は JSON に入りません。158 行目の JSDoc は「Angular のパイプの抽出」で、上のパイプのクラスの文を写したままです。

## 5. インターフェース

📄 `angular/packages/compiler-cli/src/ngtsc/docs/src/interface_extractor.ts` L22–40 （▶ の行: 23, 29, 32–33, 37–38）

```ts
22 │ /** Extractor to pull info for API reference documentation for a TypeScript class or interface. */
23 ▶ class InterfaceExtractor extends PropertiesExtractor {
24 │   constructor(declaration: ClassDeclaration & ClassDeclarationLike, typeChecker: ts.TypeChecker) {
25 │     super(declaration, typeChecker);
26 │   }
27 │ 
28 │   /** Extract docs info specific to classes. */
29 ▶   override extract(): InterfaceEntry {
30 │     return {
31 │       name: this.declaration.name.text,
32 ▶       entryType: EntryType.Interface,
33 ▶       ...super.extract(),
34 │       description: extractJsDocDescription(this.declaration),
35 │       jsdocTags: extractJsDocTags(this.declaration),
36 │       rawComment: extractRawJsDoc(this.declaration),
37 ▶       extends: this.extractInheritance(this.declaration),
38 ▶       implements: this.extractInterfaceConformance(this.declaration),
39 │     };
40 │   }
```

📄 `angular/packages/compiler-cli/src/ngtsc/docs/src/interface_extractor.ts` L42–68 （▶ の行: 42, 47–49, 52, 57, 62, 66）

```ts
42 ▶   private extractInheritance(declaration: ClassDeclaration & ClassDeclarationLike): string[] {
43 │     if (!declaration.heritageClauses) {
44 │       return [];
45 │     }
46 │ 
47 ▶     for (const clause of declaration.heritageClauses) {
48 ▶       if (clause.token === ts.SyntaxKind.ExtendsKeyword) {
49 ▶         // We are assuming a single class can only extend one class.
50 │         const types = clause.types;
51 │         if (types.length > 0) {
52 ▶           return types.map((t) => t.getText());
53 │         }
54 │       }
55 │     }
56 │ 
57 ▶     return [];
58 │   }
59 │ }
60 │ 
61 │ /** Extracts documentation info for an interface. */
62 ▶ export function extractInterface(
63 │   declaration: ts.InterfaceDeclaration,
64 │   typeChecker: ts.TypeChecker,
65 │ ): InterfaceEntry {
66 ▶   const extractor = new InterfaceExtractor(declaration, typeChecker);
67 │   return extractor.extract();
68 │ }
```

インターフェースの extends は複数書けるので、52 行目で全部を文字列の配列にします（クラスは 1 つの文字列）。49 行目のコメントは「1 つのクラスは 1 つしか extends しない」で、クラスの抽出から写したまま残っています。2025-10-20 の 54636eacca5（#64539「インターフェースの複数の extends を抜き出す」）が配列にしました。38 行目の `implements` はインターフェースには書けないので、いつも空の配列です。名前が `Decorator` で終わるインターフェースは、ここに来る前に[第 1 回](01-apid-extractor.md)の `isIgnoredInterface` で外れます（[第 6 回](06-apid-constants-decorators.md)）。

## 6. デモ：Angular のクラスとインターフェースの Entry

> **🧪 記録：@angular/compiler-cli 22.2.7 の NgtscProgram.getApiDocumentation**
>
> 記録のスクリプトは第 1 回と同じ共通部分です。入力の import は記録のフォルダに入れた @angular/core 22.2.7 に解決され、`ensureAnalyzed` が本物のデコレーターの解析をします。Entry は members を除いた欄と、members を名前・種類・印・型・入力と出力の欄に縮めたものに分けて出しています。
>
> （ボタンで動かすデモです。Markdown では説明だけを載せています。）

- 「ディレクティブの入力と出力」：`@Input` と `input()` の入力は、印・`inputAlias`・`isRequiredInput` が同じ形です。デコレーターの無い `plain` は印が空です。
- 「要素名・クラス・複数の属性」：`app-panel` と `.highlight` には `aliases` の欄がありません。`[appA][appB], [appC]` は 3 つです。
- 「抽象クラス・継承・型引数」：`Repo` の `isAbstract` は true、`extends` は `"BaseRepo<T>"`、受け継いだ `items` には `override` の印が付きます。

📄 `記録のスクリプト lib.mjs と rec-ch4.mjs（抜粋）`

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

// rec-ch4.mjs（場面を作る部分。各場面の入力はデモに出したとおり）
// 第 4 回の記録：ディレクティブ・パイプ・NgModule・継承するクラス・インターフェースの Entry を見る。
import fs from 'node:fs';
import {run, json} from './lib.mjs';
import {writeData, filesBlock} from './gen.mjs';

function member(m) {
  const o = {name: m.name, memberType: m.memberType, memberTags: m.memberTags};
  for (const k of ['type', 'inputAlias', 'isRequiredInput', 'outputAlias']) if (m[k] !== undefined) o[k] = m[k];
  return o;
}
function top(e) {
  const {members, rawComment, description, jsdocTags, source, ...rest} = e;
  return rest;
}
function scene(group, key, label, src, withMembers, note) {
  const files = {'index.ts': src};
  const r = run(files);
  const blocks = filesBlock(files);
  if (r.error) blocks.push({title: '結果：例外', text: r.error});
  else for (const e of r.entries) {
    blocks.push({title: `結果：${e.name}（members 以外）`, text: json(top(e))});
    if (withMembers && e.members.length) blocks.push({title: `結果：${e.name} の members`, text: json(e.members.map(member))});
  }
  return {group, key, label, ...(note ? {note} : {}), blocks};
}

```

## テストと直し方

- directive\_doc\_extraction\_spec.ts の `describe('ngtsc directive docs extraction')`（:27）に 15 本あり、入力と出力は `'should extract input and output info for a directive'`（:141）と `… for a component`（:197）、getter と setter の入力は :243、別名は `describe('selector alias extraction')`（:286）の 8 本です。
- :141 と :197 の入力はどれも `@Input()`・`@Output()` のデコレーターで、`input()`・`model()`・`output()` の入力はありません。別名の 8 本に `:not(…)` と `[name=value]` の入力はありません。
- パイプは pipe\_doc\_extraction\_spec.ts の 2 本（:27 standalone、:52 NgModule）、NgModule は ng\_module\_doc\_extraction\_spec.ts の 1 本（:27）、継承と implements は class\_doc\_extraction\_spec.ts の `'should extract inheritence/interface conformance'`（:557）です。transform を受け継ぐパイプの spec はありません。
- 走らせたコマンドと結果は[第 1 回](01-apid-extractor.md)と同じです（doc\_extraction の 116 specs、0 failures）。

1. **transform を受け継ぐパイプで止まらないようにするなら**

   class\_extractor.ts の `extractPipeSyntax` の 204〜213 行目です。型検査器でクラスの型の `transform` のプロパティを引けば、受け継いだものも見つかります。spec は pipe\_doc\_extraction\_spec.ts に「親クラスの transform を使うパイプ」の it を足し、`usage` を確かめます。
2. **別名から否定の中を外すなら**

   244 行目の正規表現の前に `:not(…)` を取り除くか、Angular の `CssSelector.parse`（@angular/compiler）で読んで `notSelectors` を外します。spec は :286 の describe に `[a]:not([b])` の it を足します。
3. **コメントを直すなら**

   class\_extractor.ts の 158 行目（NgModule の抽出）、interface\_extractor.ts の 49 行目（インターフェースは複数を extends できる）。spec は要りません。

## 聞かれそうな質問

**Q. あるクラスがディレクティブかどうかは、どう判定しますか。**

デコレーターの字面ではなく、解析の結果のメタデータの読み手に聞きます（class\_extractor.ts:186〜188）。あればディレクティブ、無ければパイプ、NgModule、ふつうのクラスの順です（:190〜198）。

**Q. input() と @Input() は JSON で違いますか。**

印（`input`）・`inputAlias`・`isRequiredInput` は同じです。どちらも解析が `metadata.inputs` に入れた情報を読むからです（:106〜111・:125）。`type` だけが違い、`input()` は `InputSignal<…>` です。

**Q. パイプの使い方の文字列は、どこから来ますか。**

パイプの名前（解析の結果）と、自分のクラスに書いた `transform` の 2 つ目以降の引数の名前です（:204〜220）。`transform` を親から受け継ぐと、:213 で例外になります。

**Q. aliases には何が入りますか。**

セレクターの中の `[属性]` の名前の全部です（:244〜253）。`:not([x])` の `x` や `[type=checkbox]` の `type` も入ります。

**Q. extends の型は、親の Entry と結び付いていますか。**

結び付いていません。`"BaseRepo<T>"` のような書いたままの文字列です（:67、interface\_extractor.ts:52）。継承したメンバーの型も親の宣言のままで、型引数で置き換えません（デモの `version: V`）。

## 読み終えて

- クラスの Entry の種類は、解析のメタデータの読み手に聞いて決める。
- 入力と出力は `metadata.inputs`・`outputs` から読むので、デコレーターと `input()` が同じ形になる。
- パイプの使い方は自分の `transform` の引数の名前から作り、受け継いだ `transform` では止まる。
- 別名はセレクターの `[属性]` を全部拾い、否定の中も入る。extends と型引数は書いたままの文字列。

---

← 前: [クラスとインターフェースのメンバー：PropertiesExtractor](03-apid-members.md)  
次: [関数と多重定義、signal 系の initializer API](05-apid-functions.md) →
