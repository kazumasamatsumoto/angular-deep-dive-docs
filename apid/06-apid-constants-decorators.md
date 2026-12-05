[目次](../README.md) › [API ドキュメントの抽出：ngtsc/docs と angular.dev の api-gen を行で読む](README.md) › 第 6 回 / 全 12 回

# 定数・enum・型の別名・名前空間・デコレーター

> docs/src/constant\_extractor.ts・enum\_extractor.ts・type\_alias\_extractor.ts・variable\_extractor.ts・namespace\_extractor.ts・decorator\_extractor.ts：const の値と型、オブジェクトのリテラルを enum のように見せる @object-literal-as-enum の扱い、enum のメンバーの値、型の別名、名前空間の中身と同じ名前の型とのまとめ、@Component などのデコレーターを「makeDecorator で作る const・XxxDecorator のインターフェース・同じ名前のオプションのインターフェース」の 3 つから組み立てる道。

angular/angular · 読了 約 13 分 · 発展

---

この章で分かること：定数・enum・型の別名・namespace が、それぞれどんな Entry になるかです。そして、Angular のデコレーター（`@Component` や `@Inject`）が「`makeDecorator` で作る定数」と「2 つのインターフェース」の組から、1 つの `decorator` の Entry にまとまる道を 1 ステップずつ読みます。

読む対象は packages/compiler-cli/src/ngtsc/docs/src/ の constant\_extractor.ts・variable\_extractor.ts・enum\_extractor.ts・type\_alias\_extractor.ts・namespace\_extractor.ts・decorator\_extractor.ts と、extractor.ts の一部です。どの宣言がどの関数に渡るか（extractor.ts:203〜218 の振り分け）は[第 1 回](01-apid-extractor.md)で読みました。

1. [1. getApiDocumentation と DocsExtractor](01-apid-extractor.md)
2. [2. DocEntry の型と JSDoc](02-apid-entities-jsdoc.md)
3. [3. クラスのメンバー](03-apid-members.md)
4. [4. クラス・ディレクティブ・パイプ](04-apid-class-directive.md)
5. [5. 関数と initializer API](05-apid-functions.md)
6. **6. 定数・enum・デコレーター**（この章）
7. [7. Bazel の抽出ルール](07-apid-bazel-extract.md)
8. [8. コード例の差し込み](08-apid-code-examples.md)
9. [9. API のマニフェスト](09-apid-manifest.md)
10. [10. HTML への描画](10-apid-rendering.md)
11. [11. 描画の変換](11-apid-transforms.md)
12. [12. spec と issue](12-apid-tests-issues.md)

## 1. 定数：型は「広げた型」、説明は宣言から

📄 `angular/packages/compiler-cli/src/ngtsc/docs/src/constant_extractor.ts` L14–39 （▶ の行: 28–30, 35–38）

```ts
14 │ /** Name of the tag indicating that an object literal should be shown as an enum in docs. */
15 │ const LITERAL_AS_ENUM_TAG = 'object-literal-as-enum';
16 │ 
17 │ /** Extracts documentation entry for a constant. */
18 │ export function extractConstant(
19 │   declaration: ts.VariableDeclaration,
20 │   typeChecker: ts.TypeChecker,
21 │ ): ConstantEntry | EnumEntry {
22 │   // For constants specifically, we want to get the base type for any literal types.
23 │   // For example, TypeScript by default extracts `const PI = 3.14` as PI having a type of the
24 │   // literal `3.14`. We don't want this behavior for constants, since generally one wants the
25 │   // _value_ of the constant to be able to change between releases without changing the type.
26 │   // `VERSION` is a good example here; the version is always a `string`, but the actual value of
27 │   // the version string shouldn't matter to the type system.
28 ▶   const resolvedType = typeChecker.getBaseTypeOfLiteralType(
29 ▶     typeChecker.getTypeAtLocation(declaration),
30 ▶   );
31 │ 
32 │   // In the TS AST, the leading comment for a variable declaration is actually
33 │   // on the ancestor `ts.VariableStatement` (since a single variable statement may
34 │   // contain multiple variable declarations).
35 ▶   const rawComment = extractRawJsDoc(declaration.parent.parent);
36 ▶   const jsdocTags = extractJsDocTags(declaration);
37 ▶   const description = extractJsDocDescription(declaration);
38 ▶   const name = declaration.name.getText();
39 │ 
```

1. **28〜30 行目：リテラルの型を広げる**

   `const VERSION = '1.2.3'` の TypeScript の型は `'1.2.3'` ですが、`getBaseTypeOfLiteralType` で `string` にします。値は版ごとに変わっても、型は変わらないからです（すぐ上のコメント）。広げるのは一番外側のリテラルの型だけで、`as const` のオブジェクトはデモの `FLAGS` のとおり `{ readonly debug: true; readonly level: 2; }` のままです。
2. **35 行目：生のコメントは文（VariableStatement）から**

   `export const PI = 3.14, E = 2.71;` のように 1 つの文に宣言が 2 つあっても、JSDoc は文に 1 つです。だから `declaration.parent.parent`（宣言 → 宣言の並び → 文）から取ります。
3. **36〜37 行目：説明とタグは宣言から**

   こちらは宣言そのものから取ります。TypeScript は文の JSDoc を**最初の宣言にだけ**結び付けます（typescript.js の `getSingleVariableOfVariableStatement` が `declarations` の最初を返す）。そのためデモの「プリミティブ・as const・let・関数」では、`E` の `rawComment` は `/** 円周率と自然対数の底。*/` なのに `description` は空でした。

📄 `angular/packages/compiler-cli/src/ngtsc/docs/src/constant_extractor.ts` L40–65 （▶ の行: 41, 48, 55, 63–64）

```ts
40 │   // Some constants have to be treated as enums for documentation purposes.
41 ▶   if (jsdocTags.some((tag) => tag.name === LITERAL_AS_ENUM_TAG)) {
42 │     return {
43 │       name,
44 │       entryType: EntryType.Enum,
45 │       members: extractLiteralPropertiesAsEnumMembers(declaration),
46 │       rawComment,
47 │       description,
48 ▶       jsdocTags: jsdocTags.filter((tag) => tag.name !== LITERAL_AS_ENUM_TAG),
49 │     };
50 │   }
51 │ 
52 │   return {
53 │     name: name,
54 │     type: typeChecker.typeToString(resolvedType),
55 ▶     entryType: EntryType.Constant,
56 │     rawComment,
57 │     description,
58 │     jsdocTags,
59 │   };
60 │ }
61 │ 
62 │ /** Gets whether a given constant is an Angular-added const that should be ignored for docs. */
63 ▶ export function isSyntheticAngularConstant(declaration: ts.VariableDeclaration) {
64 ▶   return declaration.name.getText() === 'USED_FOR_NG_TYPE_CHECKING';
65 │ }
```

- **41 行目**：`@object-literal-as-enum` のタグがあれば enum の Entry にします（2 節）。
- **55 行目**：それ以外は必ず `constant` です。`const` か `let` かは見ないので、デモの `export let counter = 0` も `constant` になりました。アロー関数を入れた `double` も関数ではなく `constant` で、型が `(x: number) => number` です。
- **63〜64 行目**：`USED_FOR_NG_TYPE_CHECKING` という名前の定数は Angular が足すものなので、extractor.ts:203 で抽出から外します。

📄 `angular/packages/compiler-cli/src/ngtsc/docs/src/variable_extractor.ts` L13–26 （▶ の行: 23–24）

```ts
13 │ /**
14 │  * Extracts documentation entries from a variable statement. A variable statement can have
15 │  * multiple declarations, so this function extracts a doc entry for each declaration.
16 │  * @param statement The TypeScript AST node for the variable statement.
17 │  * @param typeChecker The TypeScript type checker.
18 │  */
19 │ export function extractFromVariableStatement(
20 │   statement: ts.VariableStatement,
21 │   typeChecker: ts.TypeChecker,
22 │ ): DocEntry[] {
23 ▶   return statement.declarationList.declarations.map((declaration) =>
24 ▶     extractConstant(declaration, typeChecker),
25 │   );
26 │ }
```

文の宣言を 1 つずつ `extractConstant` に渡すだけの関数です。使うのは namespace\_extractor.ts:40 だけで、トップレベルの定数は第 1 回の `getExportedDeclarations` が宣言を 1 つずつ返すので、extractor.ts:206 から直接 `extractConstant` に来ます。

## 2. @object-literal-as-enum：オブジェクトを enum として見せる

TypeScript の `enum` を使わず、`as const` のオブジェクトで値の組を公開している API があります。たとえば packages/common/src/i18n/locale\_data\_api.ts:149 の `NumberSymbol` です。JSDoc に `@object-literal-as-enum` を書くと、ページでは enum として並びます（2024-02 の 1d14e527d51 で入りました）。

📄 `angular/packages/compiler-cli/src/ngtsc/docs/src/constant_extractor.ts` L67–90 （▶ の行: 74, 77–82, 84–85）

```ts
67 │ /**
68 │  * Extracts the properties of a variable initialized as an object literal as if they were enum
69 │  * members. Will throw for any variables that can't be statically analyzed easily.
70 │  */
71 │ function extractLiteralPropertiesAsEnumMembers(
72 │   declaration: ts.VariableDeclaration,
73 │ ): EnumMemberEntry[] {
74 ▶   let initializer = declaration.initializer;
75 │ 
76 │   // Unwrap `as` and parenthesized expressions.
77 ▶   while (
78 ▶     initializer &&
79 ▶     (ts.isAsExpression(initializer) || ts.isParenthesizedExpression(initializer))
80 ▶   ) {
81 ▶     initializer = initializer.expression;
82 ▶   }
83 │ 
84 ▶   if (initializer === undefined || !ts.isObjectLiteralExpression(initializer)) {
85 ▶     throw new Error(
86 │       `Declaration tagged with "${LITERAL_AS_ENUM_TAG}" must be initialized to an object literal, but received ${
87 │         initializer ? ts.SyntaxKind[initializer.kind] : 'undefined'
88 │       }`,
89 │     );
90 │   }
```

📄 `angular/packages/compiler-cli/src/ngtsc/docs/src/constant_extractor.ts` L92–115 （▶ の行: 93–94, 99–101, 103, 107–111）

```ts
 92 │   return initializer.properties.map((prop) => {
 93 ▶     if (!ts.isPropertyAssignment(prop) || !ts.isIdentifier(prop.name)) {
 94 ▶       throw new Error(
 95 │         `Property in declaration tagged with "${LITERAL_AS_ENUM_TAG}" must be a property assignment with a static name`,
 96 │       );
 97 │     }
 98 │ 
 99 ▶     if (!ts.isNumericLiteral(prop.initializer) && !ts.isStringLiteralLike(prop.initializer)) {
100 ▶       throw new Error(
101 ▶         `Property in declaration tagged with "${LITERAL_AS_ENUM_TAG}" must be initialized to a number or string literal`,
102 │       );
103 ▶     }
104 │ 
105 │     return {
106 │       name: prop.name.text,
107 ▶       type: `${declaration.name.getText()}.${prop.name.text}`,
108 ▶       value: prop.initializer.getText(),
109 ▶       memberType: MemberType.EnumItem,
110 ▶       jsdocTags: extractJsDocTags(prop),
111 ▶       description: extractJsDocDescription(prop),
112 │       memberTags: [],
113 │     };
114 │   });
115 │ }
```

1. **77〜82 行目：as と括弧をはがす**

   `{ ... } as const` の `as const` や `( ... )` を外して、中のオブジェクトのリテラルを取り出します。オブジェクトでなければ 85 行目の例外です。
2. **93 行目：名前が固定のプロパティだけ**

   `[key]: 1` のような計算した名前や `...rest`、メソッドの書き方は例外になります。
3. **99〜101 行目：値は数か文字列のリテラルだけ**

   デモの「@object-literal-as-enum に計算した値」の `Large: 1 + 1` は、ここで例外になりました。`-1` も `ts.isNumericLiteral` では偽（符号付きは別の種類の式）なので同じです。enum の側は負の数を許しています（3 節の 53〜55 行目）。例外は抽出の全体を止めるので、1 つの値の書き方でパッケージのどの API も出なくなります。
4. **107〜111 行目：メンバーの中身**

   型は `Speed.Fast` のように名前をつないだ文字列、値はソースの文字そのまま（`'fast'` は引用符つき）です。メンバーごとの JSDoc は説明とタグになります。48 行目で `object-literal-as-enum` のタグ自身は `jsdocTags` から外れます（デモの `jsdocTags: []`）。

## 3. enum と型の別名

📄 `angular/packages/compiler-cli/src/ngtsc/docs/src/enum_extractor.ts` L14–43 （▶ の行: 22, 34, 36–37）

```ts
14 │ /** Extracts documentation entry for an enum. */
15 │ export function extractEnum(
16 │   declaration: ts.EnumDeclaration,
17 │   typeChecker: ts.TypeChecker,
18 │ ): EnumEntry {
19 │   return {
20 │     name: declaration.name.getText(),
21 │     entryType: EntryType.Enum,
22 ▶     members: extractEnumMembers(declaration, typeChecker),
23 │     rawComment: extractRawJsDoc(declaration),
24 │     description: extractJsDocDescription(declaration),
25 │     jsdocTags: extractJsDocTags(declaration),
26 │   };
27 │ }
28 │ 
29 │ /** Extracts doc info for an enum's members. */
30 │ function extractEnumMembers(
31 │   declaration: ts.EnumDeclaration,
32 │   checker: ts.TypeChecker,
33 │ ): EnumMemberEntry[] {
34 ▶   return declaration.members.map((member) => ({
35 │     name: member.name.getText(),
36 ▶     type: extractResolvedTypeString(member, checker),
37 ▶     value: getEnumMemberValue(member),
38 │     memberType: MemberType.EnumItem,
39 │     jsdocTags: extractJsDocTags(member),
40 │     description: extractJsDocDescription(member),
41 │     memberTags: [],
42 │   }));
43 │ }
```

📄 `angular/packages/compiler-cli/src/ngtsc/docs/src/enum_extractor.ts` L45–59 （▶ の行: 49–58）

```ts
45 │ /** Gets the explicitly assigned value for an enum member, or an empty string if there is none. */
46 │ function getEnumMemberValue(memberNode: ts.EnumMember): string {
47 │   // If the enum member has a child number literal or string literal,
48 │   // we use that literal as the "value" of the member.
49 ▶   const literal = memberNode.getChildren().find((n) => {
50 ▶     return (
51 ▶       ts.isNumericLiteral(n) ||
52 ▶       ts.isStringLiteral(n) ||
53 ▶       (ts.isPrefixUnaryExpression(n) &&
54 ▶         n.operator === ts.SyntaxKind.MinusToken &&
55 ▶         ts.isNumericLiteral(n.operand))
56 ▶     );
57 ▶   });
58 ▶   return literal?.getText() ?? '';
59 │ }
```

1. **36 行目：メンバーの型は TypeScript が解いた型**

   デモの `Level` では `Low` は `Level.Low` です。`Alias = Mid` は値が同じなので、型も `Level.Mid` になりました（名前は `Alias` のまま）。
2. **49〜58 行目：値は「子にリテラルがあれば」その文字**

   メンバーの子に数・文字列・負の数のリテラルがあればその文字、無ければ空です。TypeScript が計算した値は見ません。そのためデモでは、書いていない `Low`・`High`（0 と 6）、`Shifted = 1 << 3`（8）、`Alias = Mid`（5）の `value` がどれも `''` でした。値を出したいときは `checker.getConstantValue(member)` で TypeScript の計算した値を取れます。

📄 `angular/packages/compiler-cli/src/ngtsc/docs/src/type_alias_extractor.ts` L14–30 （▶ の行: 16–18, 22, 24, 28）

```ts
14 │ /** Extract the documentation entry for a type alias. */
15 │ export function extractTypeAlias(declaration: ts.TypeAliasDeclaration) {
16 ▶   // TODO: this does not yet resolve type queries (`typeof`). We may want to
17 ▶   //     fix this eventually, but for now it does not appear that any type aliases in
18 ▶   //     Angular's public API rely on this.
19 │ 
20 │   return {
21 │     name: declaration.name.getText(),
22 ▶     type: declaration.type.getText(),
23 │     entryType: EntryType.TypeAlias,
24 ▶     generics: extractGenerics(declaration),
25 │     rawComment: extractRawJsDoc(declaration),
26 │     description: extractJsDocDescription(declaration),
27 │     jsdocTags: extractJsDocTags(declaration),
28 ▶     members: [],
29 │   };
30 │ }
```

- **22 行目**：型は TypeScript に解かせず、ソースの文字そのままです。デモの `Defaults` は `typeof defaults` のまま、`Flags` は書いたとおりの `{readonly [K in 'a' | 'b']: boolean}` でした。16〜18 行目の TODO が「`typeof` は解かない、Angular の公開 API には今のところ要らない」と書いています。
- **24 行目**：型引数と既定値です（`Pair<A, B = A>` の `B` は `default: "A"`）。抜き出し方は[第 4 回](04-apid-class-directive.md)の generics と同じ関数です。
- **28 行目**：`members` はいつも空で作ります。中身が入るのは、同じ名前の namespace とまとめるときだけです（4 節）。

## 4. namespace と、同じ名前の型とのまとめ

📄 `angular/packages/compiler-cli/src/ngtsc/docs/src/namespace_extractor.ts` L17–42 （▶ の行: 27, 30, 32, 34, 36–37, 39–41）

```ts
17 │ /**
18 │  * Extracts documentation entry for a TypeScript namespace.
19 │  * @param node The TypeScript AST node for the namespace.
20 │  * @param typeChecker The TypeScript type checker.
21 │  */
22 │ export function extractNamespace(
23 │   node: ts.ModuleDeclaration,
24 │   typeChecker: ts.TypeChecker,
25 │ ): NamespaceEntry {
26 │   const members: DocEntry[] = [];
27 ▶   if (node.body && ts.isModuleBlock(node.body)) {
28 │     for (const statement of node.body.statements) {
29 │       let entries: DocEntry[] = [];
30 ▶       if (ts.isInterfaceDeclaration(statement)) {
31 │         entries.push(extractInterface(statement, typeChecker));
32 ▶       } else if (ts.isTypeAliasDeclaration(statement)) {
33 │         entries.push(extractTypeAlias(statement));
34 ▶       } else if (ts.isFunctionDeclaration(statement)) {
35 │         const name = statement.name?.getText();
36 ▶         if (name) {
37 ▶           entries.push(new FunctionExtractor(name, statement, typeChecker).extract());
38 │         }
39 ▶       } else if (ts.isVariableStatement(statement)) {
40 ▶         entries.push(...extractFromVariableStatement(statement, typeChecker));
41 ▶       }
42 │ 
```

📄 `angular/packages/compiler-cli/src/ngtsc/docs/src/namespace_extractor.ts` L43–65 （▶ の行: 44–52, 63）

```ts
43 │       // We only include exported members in the documentation.
44 ▶       let isExported = false;
45 ▶       if (ts.canHaveModifiers(statement)) {
46 ▶         isExported = (ts.getModifiers(statement) ?? []).some(
47 ▶           (modifier) => modifier.kind === ts.SyntaxKind.ExportKeyword,
48 ▶         );
49 ▶       }
50 ▶ 
51 ▶       if (isExported) {
52 ▶         members.push(...entries);
53 │       }
54 │     }
55 │   }
56 │ 
57 │   return {
58 │     name: node.name.getText(),
59 │     entryType: EntryType.Namespace,
60 │     description: extractJsDocDescription(node),
61 │     rawComment: extractRawJsDoc(node),
62 │     jsdocTags: extractJsDocTags(node),
63 ▶     members,
64 │   };
65 │ }
```

1. **30〜41 行目：拾う種類は 4 つ**

   インターフェース・型の別名・関数・変数の文だけを Entry にします。クラス・enum・入れ子の namespace は、どの分かれ道にも当たらないので Entry になりません。デモの「namespace の中身」では、`Tools` の members は `format`・`LIMIT`・`Options`・`Id` の 4 つで、`Helper`（クラス）と `Mode`（enum）はありませんでした。
2. **44〜52 行目：export の付いた文だけ**

   修飾子に `export` がある文だけを members に入れます。デモの `hidden` は入りません。
3. **39〜40 行目：中の定数はデコレーターの判定を通らない**

   変数の文は 1 節の `extractConstant` に直接渡るので、namespace の中ではデコレーターの判定（5 節）も `USED_FOR_NG_TYPE_CHECKING` の除外もしません。

同じ名前の型の別名・インターフェースと namespace が並んでいると、[第 1 回](01-apid-extractor.md)の `extractDeclarations`（extractor.ts:152〜168）が 1 つの Entry にまとめます。namespace から足すメンバーは下の関数で作ります。

📄 `angular/packages/compiler-cli/src/ngtsc/docs/src/extractor.ts` L171–180 （▶ の行: 172–173, 176–178）

```ts
171 │   private getTypeMembersFromNamespace(namespace: NamespaceEntry): MemberEntry[] {
172 ▶     return namespace.members
173 ▶       .filter((e) => isInterfaceEntry(e) || isTypeAliasEntry(e))
174 │       .map((e) => ({
175 │         ...e,
176 ▶         memberType:
177 ▶           e.entryType === EntryType.Interface ? MemberType.Interface : MemberType.TypeAlias,
178 ▶         memberTags: [],
179 │       }));
180 │   }
```

- **173 行目**：足すのはインターフェースと型の別名だけです。デモの「型の別名 + namespace」では、`Key` の members は `Numeric` と `Info` で、namespace の定数 `DEFAULT` は消えました。
- **176〜178 行目**：Entry に `memberType`（`interface` か `type_alias`）と空の `memberTags` を足して、メンバーの形にします。
- **まとめの順番**：型の別名は extractor.ts:161 でまとめた Entry を返しますが、インターフェースは extractor.ts:168 で `entries[0]`（ソースで先にある方）を返します。デモの「namespace が先・インターフェースが後」では、返ったのは `Shape` の namespace の Entry で、インターフェースの `area` はどこにも出ませんでした。インターフェースを先に書いた「インターフェース + namespace」では、`Shape` は interface で、members に `area` と `Circle` が並びます。

Angular で実際にまとめが使われているのは forms の signals です。packages/forms/signals/src/api/types.ts の `PathKind` は型の別名 + namespace、validation\_errors.ts:368 の `ValidationError` はインターフェースが先・namespace（:375）が後です。2025-10-29 の 662f0e5c003（namespace の対応）で型の別名とのまとめが入り、2025-11-02 の 59635bba34f（#64747）でインターフェースとのまとめが足されました。

## 5. デコレーター：定数 1 つとインターフェース 2 つ

Angular のデコレーターは 3 つの部品でできています。`Component` なら、packages/core/src/metadata/directives.ts:680 の定数 `export const Component: ComponentDecorator = makeDecorator(...)`、:385 の呼び出しの形と説明を持つインターフェース `ComponentDecorator`、オプションを表すインターフェース `Component` です。ページに出したいのは「`@Component` というデコレーター」1 つなので、抽出は定数を入り口にして、ほかの 2 つを引いてきます（2023-10 の 740d46f93ba で入りました）。

### デコレーターだと判定する

📄 `angular/packages/compiler-cli/src/ngtsc/docs/src/decorator_extractor.ts` L55–83 （▶ の行: 56–57, 61–68, 77–80）

```ts
55 │ /** Gets whether the given variable declaration is an Angular decorator declaration. */
56 ▶ export function isDecoratorDeclaration(declaration: ts.VariableDeclaration): boolean {
57 ▶   return !!getDecoratorType(declaration);
58 │ }
59 │ 
60 │ /** Gets whether an interface is the options interface for a decorator in the same file. */
61 ▶ export function isDecoratorOptionsInterface(declaration: ts.InterfaceDeclaration): boolean {
62 ▶   return declaration
63 ▶     .getSourceFile()
64 ▶     .statements.some(
65 ▶       (s) =>
66 ▶         ts.isVariableStatement(s) &&
67 ▶         s.declarationList.declarations.some(
68 ▶           (d) => isDecoratorDeclaration(d) && d.name.getText() === declaration.name.getText(),
69 │         ),
70 │     );
71 │ }
72 │ 
73 │ /** Gets the type of decorator, or undefined if the declaration is not a decorator. */
74 │ function getDecoratorType(declaration: ts.VariableDeclaration): DecoratorType | undefined {
75 │   // All Angular decorators are initialized with one of `makeDecorator`, `makePropDecorator`,
76 │   // or `makeParamDecorator`.
77 ▶   const initializer = declaration.initializer?.getFullText() ?? '';
78 ▶   if (initializer.includes('makeDecorator')) return DecoratorType.Class;
79 ▶   if (initializer.includes('makePropDecorator')) return DecoratorType.Member;
80 ▶   if (initializer.includes('makeParamDecorator')) return DecoratorType.Parameter;
81 │ 
82 │   return undefined;
83 │ }
```

1. **77〜80 行目：初期化の式の「文字」で判定する**

   `getFullText()` は前のコメントや空白も含んだ文字です。その中に `makeDecorator` があればクラスの、`makePropDecorator` ならメンバーの、`makeParamDecorator` なら引数のデコレーターです。呼び出しかどうかは見ないので、デモの「初期化の式の文字に makeDecorator」の `export const plain = /* makeDecorator とは関係ない */ 1;` はデコレーターと判定され、型 `number` にインターフェースが無いので 181 行目の例外 `No decorator interface found for "plain".` で抽出の全体が止まりました。
2. **61〜68 行目：オプションのインターフェースを見分ける**

   同じファイルに「同じ名前のデコレーターの定数」があるインターフェースは、オプションのインターフェース（`Component`）です。

📄 `angular/packages/compiler-cli/src/ngtsc/docs/src/extractor.ts` L255–263 （▶ の行: 256, 262）

```ts
255 │ /** Gets whether an interface should be ignored for docs extraction. */
256 ▶ function isIgnoredInterface(node: ts.InterfaceDeclaration) {
257 │   // We filter out all interfaces that end with "Decorator" because we capture their
258 │   // types as part of the main decorator entry (which are declared as constants).
259 │   // This approach to dealing with decorators is admittedly fuzzy, but this aspect of
260 │   // the framework's source code is unlikely to change. We also filter out the interfaces
261 │   // that contain the decorator options.
262 ▶   return node.name.getText().endsWith('Decorator') || isDecoratorOptionsInterface(node);
263 │ }
```

インターフェースの抽出（extractor.ts:193）では、名前が `Decorator` で終わるものと、オプションのインターフェースを外します。2 つはデコレーターの Entry に入るからです。ただし判定は名前の終わりだけなので、デコレーターと関係なく `Decorator` で終わる名前も消えます。デモの「名前が Decorator で終わるインターフェース」では、`ColorDecorator` は Entry にならず、それを引数の型に使う `Painter` だけが出ました。

### 説明はどこから来るか

📄 `angular/packages/compiler-cli/src/ngtsc/docs/src/decorator_extractor.ts` L170–184 （▶ の行: 173, 175–181, 184）

```ts
170 │ /**
171 │  * Find the interface usually suffixed with "Decorator" that describes the decorator.
172 │  */
173 ▶ function getDecoratorInterface(declaration: ts.VariableDeclaration, typeChecker: ts.TypeChecker) {
174 │   const name = declaration.name.getText();
175 ▶   const symbol = typeChecker.getSymbolAtLocation(declaration.name)!;
176 ▶   const decoratorType = typeChecker.getTypeOfSymbolAtLocation(symbol, symbol.valueDeclaration!);
177 ▶ 
178 ▶   // This is the interface xxxxDecorator
179 ▶   const decoratorInterface = decoratorType.getSymbol()?.getDeclarations()![0];
180 ▶   if (!decoratorInterface || !ts.isInterfaceDeclaration(decoratorInterface)) {
181 ▶     throw new Error(`No decorator interface found for "${name}".`);
182 │   }
183 │   return decoratorInterface;
184 ▶ }
```

📄 `angular/packages/compiler-cli/src/ngtsc/docs/src/decorator_extractor.ts` L186–222 （▶ の行: 189–192, 202, 205–208, 214–218）

```ts
186 │ /**
187 │  * Gets the call signature node that has the decorator's public JsDoc block.
188 │  *
189 ▶  * Every decorator has three parts:
190 ▶  * - A const that has the actual decorator.
191 ▶  * - An interface with the same name as the const that documents the decorator's options.
192 ▶  * - An interface suffixed with "Decorator" that has the decorator's call signature and JsDoc block.
193 │  *
194 │  * For the description and JsDoc tags, we need the interface suffixed with "Decorator".
195 │  */
196 │ function getDecoratorJsDocNode(
197 │   declaration: ts.VariableDeclaration,
198 │   typeChecker: ts.TypeChecker,
199 │ ): ts.HasJSDoc & ts.CallSignatureDeclaration {
200 │   const name = declaration.name.getText();
201 │ 
202 ▶   const decoratorInterface = getDecoratorInterface(declaration, typeChecker);
203 │ 
204 │   // The public-facing JsDoc for each decorator is on one of its interface's call signatures.
205 ▶   const callSignaturesWithJsDoc = decoratorInterface.members.filter(
206 ▶     (node): node is ts.CallSignatureDeclaration => {
207 ▶       // The description block lives on one of the call signatures for this interface.
208 ▶       return ts.isCallSignatureDeclaration(node) && !!extractRawJsDoc(node);
209 │     },
210 │   );
211 │ 
212 │   // There may be multiple call signatures, so we need to find the one with the
213 │   // longest JSDoc block. This is the one that is intended for public consumption.
214 ▶   const callSignature = callSignaturesWithJsDoc.sort(
215 ▶     (a, b) => (extractRawJsDoc(b)?.length ?? 0) - (extractRawJsDoc(a)?.length ?? 0),
216 ▶   )[0];
217 ▶   if (!callSignature || !ts.isCallSignatureDeclaration(callSignature)) {
218 ▶     throw new Error(`No call signature with JsDoc on "${name}Decorator"`);
219 │   }
220 │ 
221 │   return callSignature;
222 │ }
```

1. **175〜181 行目：定数の型が XxxDecorator**

   定数 `Widget` の型（`WidgetDecorator`）の宣言を取ります。インターフェースでなければ 181 行目の例外です。
2. **205〜216 行目：JSDoc の一番長い呼び出しのシグネチャ**

   `WidgetDecorator` の呼び出しのシグネチャ（`(obj?: Widget): TypeDecorator` のような行）で JSDoc のあるものから、JSDoc が一番長いものを選びます。`new (...)` の形（構築のシグネチャ）は 208 行目で外れます。Entry の説明・生のコメント・タグはこのシグネチャから取るので、定数やオプションのインターフェースの JSDoc は使われません。デモの「クラスのデコレーター」では、`rawComment` はシグネチャの JSDoc で、定数の `この定数の JSDoc は使われない。` はどこにもありませんでした。

### members か signatures か

📄 `angular/packages/compiler-cli/src/ngtsc/docs/src/decorator_extractor.ts` L22–53 （▶ の行: 27, 29, 34, 37–41, 45, 47, 50–51）

```ts
22 │ /** Extracts an API documentation entry for an Angular decorator. */
23 │ export function extractorDecorator(
24 │   declaration: ts.VariableDeclaration,
25 │   typeChecker: ts.TypeChecker,
26 │ ): DecoratorEntry {
27 ▶   const documentedNode = getDecoratorJsDocNode(declaration, typeChecker);
28 │ 
29 ▶   const decoratorType = getDecoratorType(declaration);
30 │   if (!decoratorType) {
31 │     throw new Error(`"${declaration.name.getText()} is not a decorator."`);
32 │   }
33 │ 
34 ▶   const members = getDecoratorProperties(declaration, typeChecker);
35 │   let signatures: {parameters: ParameterEntry[]; jsdocTags: JsDocTagEntry[]}[] = [];
36 │ 
37 ▶   if (!members) {
38 ▶     const decoratorInterface = getDecoratorDeclaration(declaration, typeChecker);
39 ▶     const callSignatures = decoratorInterface.members.filter(ts.isCallSignatureDeclaration);
40 ▶     signatures = getDecoratorSignatures(callSignatures, typeChecker);
41 ▶   }
42 │ 
43 │   return {
44 │     name: declaration.name.getText(),
45 ▶     decoratorType: decoratorType,
46 │     entryType: EntryType.Decorator,
47 ▶     rawComment: extractRawJsDoc(documentedNode),
48 │     description: extractJsDocDescription(documentedNode),
49 │     jsdocTags: extractJsDocTags(documentedNode),
50 ▶     members,
51 ▶     signatures,
52 │   };
53 │ }
```

📄 `angular/packages/compiler-cli/src/ngtsc/docs/src/decorator_extractor.ts` L102–140 （▶ の行: 114, 116–117, 120, 123–124, 126, 128–129, 131, 135, 138–139）

```ts
102 │ /**
103 │  * @returns Interface properties for decorators that are akin to interfaces eg. @Component
104 │  * else return null for decorators that are akin to functions eg. @Inject
105 │  */
106 │ function getDecoratorProperties(
107 │   declaration: ts.VariableDeclaration,
108 │   typeChecker: ts.TypeChecker,
109 │ ): PropertyEntry[] | null {
110 │   // Some decorators like Component, Directive are basically interchangeable with a interface declaration.
111 │   // We want to acount for that and treat them a such.
112 │   // To determine which type of decorator we have, we check the type of the first parameter of its call signature
113 │ 
114 ▶   const decoratorCallSig = getDecoratorJsDocNode(declaration, typeChecker);
115 │ 
116 ▶   const decoratorFirstParam = decoratorCallSig.parameters[0];
117 ▶   const firstParamType = typeChecker.getTypeAtLocation(decoratorFirstParam);
118 │ 
119 │   let firstParamTypeDecl: ts.Declaration | undefined;
120 ▶   if (firstParamType.isUnion()) {
121 │     // If the first param is a union, we need to get the first type
122 │     // This happens for example when the decorator param is optional (eg @Directive())
123 ▶     const firstParamTypeUnion = firstParamType.types.find(
124 ▶       (t) => (t.flags & ts.TypeFlags.Undefined) === 0,
125 │     );
126 ▶     firstParamTypeDecl = firstParamTypeUnion?.getSymbol()?.getDeclarations()![0];
127 │   } else {
128 ▶     firstParamTypeDecl = firstParamType.getSymbol()?.getDeclarations()![0];
129 ▶   }
130 │ 
131 ▶   if (!firstParamTypeDecl || !ts.isInterfaceDeclaration(firstParamTypeDecl)) {
132 │     // At this point we either have on first param, eg for decorators without parameters
133 │     // or we have a decorator that isn't akin to an interface
134 │     // We will threat them as functions (in another function) and return null here
135 ▶     return null;
136 │   }
137 │ 
138 ▶   const interfaceDeclaration = firstParamTypeDecl;
139 ▶   return extractInterface(interfaceDeclaration, typeChecker).members as PropertyEntry[];
140 │ }
```

1. **114〜129 行目：1 つ目の引数の型を見る**

   説明を取ったシグネチャの 1 つ目の引数の型を見ます。`obj?: Widget` のように省略できる引数の型は `Widget | undefined` の合併型なので、`undefined` でない最初の型を取ります（120〜126 行目）。
2. **131〜139 行目：インターフェースならプロパティの表**

   その型がインターフェースなら、[第 4 回](04-apid-class-directive.md)の `extractInterface` でメンバーを取り、Entry の `members` にします。`@Component({...})` のようにオプションのオブジェクトを渡すデコレーターです。デモの `Widget` は `decoratorType: "class"`、members が `name`・`big`、`signatures: []` でした。
3. **37〜41 行目：そうでなければシグネチャの一覧**

   `@Inject(token)` のように値を渡すデコレーターは `members` が `null` になり、XxxDecorator の呼び出しのシグネチャを**全部**（JSDoc の無いものも）引数の一覧にします。デモの `Token` は `decoratorType: "parameter"`、`Field` は `"member"` で、どちらも `members: null` と signatures 1 つでした。この区別は 2025-06 の 5c54cb87a5e（#60411）で入りました。

📄 `angular/packages/compiler-cli/src/ngtsc/docs/src/decorator_extractor.ts` L85–100 （▶ の行: 85, 92–93, 96–97, 100）

```ts
 85 ▶ function getDecoratorDeclaration(
 86 │   declaration: ts.VariableDeclaration,
 87 │   typeChecker: ts.TypeChecker,
 88 │ ): ts.InterfaceDeclaration {
 89 │   const decoratorName = declaration.name.getText();
 90 │ 
 91 │   const decoratorDeclaration = declaration;
 92 ▶   const decoratorType = typeChecker.getTypeAtLocation(decoratorDeclaration!);
 93 ▶   const aliasDeclaration = decoratorType.getSymbol()!.getDeclarations()![0];
 94 │ 
 95 │   const decoratorInterface = aliasDeclaration as ts.InterfaceDeclaration;
 96 ▶   if (!decoratorInterface || !ts.isInterfaceDeclaration(decoratorInterface)) {
 97 ▶     throw new Error(`No decorator interface found for "${decoratorName}".`);
 98 │   }
 99 │   return decoratorInterface;
100 ▶ }
```

📄 `angular/packages/compiler-cli/src/ngtsc/docs/src/decorator_extractor.ts` L142–168 （▶ の行: 149, 151–152, 161, 163–166）

```ts
142 │ function getDecoratorSignatures(
143 │   callSignatures: ts.CallSignatureDeclaration[],
144 │   typeChecker: ts.TypeChecker,
145 │ ): {
146 │   parameters: ParameterEntry[];
147 │   jsdocTags: JsDocTagEntry[];
148 │ }[] {
149 ▶   return callSignatures.map((signatureDecl) => {
150 │     return {
151 ▶       parameters: extractParams(signatureDecl.parameters, typeChecker),
152 ▶       jsdocTags: extractJsDocTags(signatureDecl),
153 │     };
154 │   });
155 │ }
156 │ 
157 │ function extractParams(
158 │   params: ts.NodeArray<ts.ParameterDeclaration>,
159 │   typeChecker: ts.TypeChecker,
160 │ ): ParameterEntry[] {
161 ▶   return params.map((param) => ({
162 │     name: param.name.getText(),
163 ▶     description: extractJsDocDescription(param),
164 ▶     type: getParamTypeString(param, typeChecker),
165 ▶     isOptional: !!(param.questionToken || param.initializer),
166 ▶     isRestParam: !!param.dotDotDotToken,
167 │   }));
168 │ }
```

85〜100 行目の `getDecoratorDeclaration` は、173〜184 行目の `getDecoratorInterface` とほとんど同じことをします（型の取り方が `getTypeAtLocation` か `getTypeOfSymbolAtLocation` かの違いと、93 行目の `!`）。引数の説明は `@param` から取り（163 行目）、デモの `Token` の引数 `token` の説明は `入れるもの` でした。

### 引数の型の文字列

📄 `angular/packages/compiler-cli/src/ngtsc/docs/src/decorator_extractor.ts` L224–252 （▶ の行: 232–233, 237, 239–240, 243, 245–247, 250）

```ts
224 │ /**
225 │  * Advanced function to generate the type string (as single line) for a parameter.
226 │  * Interfaces in unions are expanded.
227 │  */
228 │ function getParamTypeString(
229 │   paramNode: ts.ParameterDeclaration,
230 │   typeChecker: ts.TypeChecker,
231 │ ): string {
232 ▶   const type = typeChecker.getTypeAtLocation(paramNode);
233 ▶   const printer = ts.createPrinter({removeComments: true});
234 │   const sourceFile = paramNode.getSourceFile();
235 │ 
236 │   const replace: {initial: string; replacedWith: string}[] = [];
237 ▶   if (type.isUnion()) {
238 │     // The parameter can be a union, this includes optional parameters whiceh are a union of the type and undefined.
239 ▶     for (const subType of type.types) {
240 ▶       const decl = subType.getSymbol()?.getDeclarations()?.[0];
241 │ 
242 │       // We only care to expand interfaces
243 ▶       if (decl && ts.isInterfaceDeclaration(decl) && decl.name.text !== 'Function') {
244 │         // the Function type is actually an interface but we don't want to expand it
245 ▶         replace.push({
246 ▶           initial: subType.symbol.name,
247 ▶           replacedWith: expandType(decl, sourceFile, printer),
248 │         });
249 │       }
250 ▶     }
251 │   }
252 │ 
```

📄 `angular/packages/compiler-cli/src/ngtsc/docs/src/decorator_extractor.ts` L253–283 （▶ の行: 253–255, 257, 259, 262–264, 277, 279, 281–282）

```ts
253 ▶   // Using a print here instead of typeToString as it doesn't return optional props as a union of undefined
254 ▶   let result = printer
255 ▶     .printNode(ts.EmitHint.Unspecified, paramNode, sourceFile)
256 │     // Removing the parameter name, the conditional question mark and the colon (e.g. opts?: {foo: string})
257 ▶     .replace(new RegExp(`${paramNode.name.getText()}\\??\: `), '')
258 │     // Remove extra spaces/line breaks
259 ▶     .replaceAll(/\s+/g, ' ');
260 │ 
261 │   // Replace the types we expanded
262 ▶   for (const {initial, replacedWith} of replace) {
263 ▶     result = result.replace(initial, replacedWith);
264 ▶   }
265 │ 
266 │   return result;
267 │ }
268 │ 
269 │ /**
270 │  * @return a given interface declaration as single line string
271 │  */
272 │ function expandType(
273 │   decl: ts.InterfaceDeclaration,
274 │   sourceFile: ts.SourceFile,
275 │   printer: ts.Printer,
276 │ ): string {
277 ▶   const props = decl.members
278 │     // printer will return each member with a semicolon at the end
279 ▶     .map((member) => printer.printNode(ts.EmitHint.Unspecified, member, sourceFile))
280 │     .join(' ')
281 ▶     .replaceAll(/\s+/g, ' '); // Remove extra spaces/line breaks
282 ▶   return `{${props}}`;
283 │ }
```

1. **254〜259 行目：引数をソースの形で印刷して、名前を消す**

   `typeToString` ではなく、引数の宣言を印刷して `alias?: ` の部分を正規表現で消し、空白をまとめます。253 行目のコメントのとおり、省略できるプロパティが `| undefined` の合併型に化けないようにするためです。デモの `Field` の引数の型は `string | { alias?: string; required?: boolean; }` でした。
2. **237〜250・262〜264 行目：合併型の中のインターフェースは中身に広げる**

   `string | Input` のような引数なら、`Input` の名前をインターフェースのメンバーを並べた `{...}` の文字で置き換えます。`Function` だけは広げません（243 行目）。

## 6. デモ：定数・enum・namespace・デコレーターの Entry

> **🧪 記録：@angular/compiler-cli 22.2.7 の NgtscProgram.getApiDocumentation**
>
> 記録のスクリプトは第 1 回と同じ共通部分です。入力のファイルを書いて `getApiDocumentation` を呼び、返ってきた Entry をそのまま JSON で並べました（`source` の欄だけ省いています）。例外で止まった場面は、例外の文を出しています。
>
> （ボタンで動かすデモです。Markdown では説明だけを載せています。）

- 「プリミティブ・as const・let・関数」：`E` は `rawComment` があるのに `description` が空です（1 節）。
- 「数の enum・文字列の enum」：`value` が入るのは `5`・`-1`・`'UP'`・`'DOWN'` だけです（3 節）。
- 「namespace が先・インターフェースが後」：返る Entry は namespace で、インターフェースの `area` は消えます（4 節）。
- 「クラスのデコレーター」と「引数とプロパティのデコレーター」：members と signatures のどちらが入るかを見比べてください（5 節）。

📄 `記録のスクリプト lib.mjs と rec-ch6.mjs（抜粋）`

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

// rec-ch6.mjs（場面を作る部分。各場面の入力はデモに出したとおり）
// 第 6 回の記録：定数・enum・型の別名・namespace・デコレーターの Entry を見る。
import fs from 'node:fs';
import {run, json} from './lib.mjs';
import {writeData, filesBlock} from './gen.mjs';

function view(e) {
  const {source, ...rest} = e;
  return rest;
}
function scene(group, key, label, src, note) {
  const files = {'index.ts': src};
  const r = run(files);
  const blocks = filesBlock(files);
  if (r.error) blocks.push({title: '結果：例外', text: r.error});
  else {
    blocks.push({title: `結果：返ってきた Entry（${r.entries.length} 件）`, text: r.entries.map((e) => `${e.name}  ${e.entryType}`).join('\n') || '（0 件）'});
    for (const e of r.entries) blocks.push({title: `結果：${e.name}（${e.entryType}）`, text: json(view(e))});
  }
  return {group, key, label, ...(note ? {note} : {}), blocks};
}
// core の packages/core/src/util/decorators.ts と同じ名前の関数を、宣言だけ置く。
const PRELUDE = `declare function makeDecorator(name: string, props?: (...args: any[]) => any): any;
declare function makePropDecorator(name: string, props?: (...args: any[]) => any): any;
declare function makeParamDecorator(name: string, props?: (...args: any[]) => any): any;
type TypeDecorator = <T>(type: T) => T;
`;

```

## テストと直し方

- constant\_doc\_extraction\_spec.ts の `describe('ngtsc constant docs extraction')`（:21）に 5 本あります。1 つの文に 2 つの宣言は :44 ですが、JSDoc を書いておらず、名前と型だけを確かめています。`@object-literal-as-enum` は :90 と :131（`as const` つき）で、例外になる書き方の spec はありません。
- enum\_doc\_extraction\_spec.ts は 2 本（:27 値を書かない、:61 値を書く）、type\_alias\_doc\_extraction\_spec.ts は 3 本（:27・:44・:67）です。
- decorator\_doc\_extraction\_spec.ts は 5 本です（:27 クラス、:63 プロパティ、:99 型の別名のプロパティ、:145 引数、:181 非推奨のシグネチャ）。:77 と :119 の入力には `{ return () => {}); }` という余分な `)` があり、TypeScript の構文としては壊れていますが、抽出は止まらずに通っています。
- doc\_extraction の中に namespace の spec はありません（`namespace` で検索して 0 件）。
- 走らせたコマンドと結果は[第 1 回](01-apid-extractor.md)と同じです（doc\_extraction の 116 specs、0 failures）。

1. **namespace が先でもインターフェースを残すなら**

   extractor.ts の 163〜165 行目で、メンバーを足したあと `return interfaceEntry;` にします。spec は新しく namespace\_doc\_extraction\_spec.ts を作り、デモの「namespace が先・インターフェースが後」と同じ入力で `entryType` が `interface`、members に `area` と `Circle` があることを確かめます。
2. **enum の値を TypeScript の計算した値にするなら**

   enum\_extractor.ts の 46〜59 行目で `checker.getConstantValue(member)` を使います（関数に `checker` を渡す）。spec は enum\_doc\_extraction\_spec.ts の :27 で、値を書かないメンバーの `value` が空であることを確かめているので、そこの期待も変わります。
3. **デコレーターの判定を呼び出しで見るなら**

   decorator\_extractor.ts の 77 行目の文字の検索を、初期化の式が `ts.isCallExpression` で、呼ぶ先の名前が 3 つのどれかかを見る形にします。spec は decorator\_doc\_extraction\_spec.ts に「コメントに makeDecorator を書いた定数は constant になる」を足します。

## 聞かれそうな質問

**Q. as const のオブジェクトを enum のページにするには、何を書けばよいですか。**

JSDoc に `@object-literal-as-enum` を書きます（constant\_extractor.ts:41）。プロパティは名前が固定で、値は数か文字列のリテラルだけです。ほかの書き方は例外で抽出が止まります（:93〜103）。

**Q. デコレーターの説明は、どこの JSDoc に書けばよいですか。**

名前が `Decorator` で終わるインターフェースの、呼び出しのシグネチャです。JSDoc が一番長いものが選ばれます（decorator\_extractor.ts:205〜216）。定数の JSDoc は使われません。

**Q. @Component のページはプロパティの表で、@Inject のページは引数なのはなぜですか。**

説明を取ったシグネチャの 1 つ目の引数の型がインターフェースなら members、そうでなければ signatures にするからです（:114〜139、:37〜41）。

**Q. 名前が Decorator で終わるインターフェースを公開すると、どうなりますか。**

デコレーターかどうかに関係なく Entry になりません（extractor.ts:262）。デモの `ColorDecorator` がそうでした。

**Q. namespace の中のクラスや enum は、ページに出ますか。**

出ません。namespace の中で拾うのはインターフェース・型の別名・関数・変数の文だけです（namespace\_extractor.ts:30〜41）。同じ名前の型とまとめるときは、さらにインターフェースと型の別名だけになります（extractor.ts:173）。

## 読み終えて

- 定数は型を広げて constant にする。let も、関数を入れた const も constant になる。
- 1 つの文の 2 つ目からの定数は、生のコメントはあっても説明が空になる。
- @object-literal-as-enum と enum の値は、ソースのリテラルの文字だけを見る。
- namespace は 4 種類だけを拾い、インターフェースとのまとめは書く順番で結果が変わる。
- デコレーターは初期化の式の文字で見分け、説明は XxxDecorator のシグネチャから、表か引数かは 1 つ目の引数の型で決まる。

---

← 前: [関数と多重定義、signal 系の initializer API](05-apid-functions.md)  
次: [Bazel の抽出ルール：extract\_api\_to\_json と generate\_api\_docs](07-apid-bazel-extract.md) →
