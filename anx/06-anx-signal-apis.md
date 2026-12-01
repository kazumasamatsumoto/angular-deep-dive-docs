[目次](../README.md) › [デコレーターの解析の読み残し：@Component・@Directive・@NgModule・@Injectable の handler を行で埋める](README.md) › 第 6 回 / 全 12 回

# 関数で書く API を見つける：input()・model()・output()・viewChild()

> directive/src/initializer\_functions.ts・input\_function・model\_function.ts・output\_function.ts・query\_functions.ts・input\_output\_parse\_options.ts：クラスのフィールドの初期化子から input() などを見つける方法、import の別名と名前空間、options の読み取り、間違った使い方の診断。

angular/angular · 読了 約 12 分 · 発展 · [サイトで読む（デモが動きます）](https://angular-deep-dive-cyan.vercel.app/chapter/anx-signal-apis)

---

この章では、`input()`・`input.required()`・`model()`・`output()`・`viewChild()` などの「関数で書く API」（initializer API。クラスのフィールドの初期値として関数を呼ぶ書き方）を、ngtsc がどうやって見つけ、どこまでを許すかを読みます。別名の import・名前空間の import・`core['input']()`・自前の同じ名前の関数・static・private で書いたとき、認めるのか、エラーにするのか、黙って見逃すのかを、本物の ngtsc の記録で確かめます。最後に、こうしたフィールドを ɵsetClassMetadata に残す行を読みます。

読む対象は `packages/compiler-cli/src/ngtsc/annotations/directive/src/` の `initializer_functions.ts`・`input_output_parse_options.ts`・`model_function.ts`・`output_function.ts`・`query_functions.ts` と、shared.ts の 961〜1089 行目・1826〜1843 行目です。見つけ方の中心（`tryParseInitializerApi` の 79〜121 行目、`parseTopLevelCall`・`parseTopLevelRequiredCall`、`input_function.ts`、アクセスの検査）と出力の形は[signal の入力のコンパイルの章](../signals/12-signals-input-compile.md)、`model()` の出力は[model と output の章](../signals/13-signals-model-output.md)、`viewChild()` の locator の読み取りの前半は[クエリのコンパイルの章](../qry/02-qry-compile.md)で読みました。ここではその残りを読みます。

1. [1. @Component を読む](01-anx-component-analyze.md)
2. [2. コンポーネントを解決して書き出す](02-anx-component-resolve.md)
3. [3. templateUrl と styleUrls を読む](03-anx-component-resources.md)
4. [4. @Directive の共通の解析（1）](04-anx-directive-shared-host.md)
5. [5. @Directive の共通の解析（2）](05-anx-directive-shared-io.md)
6. **6. 関数で書く API を見つける**（この章）
7. [7. DirectiveDecoratorHandler の残り](07-anx-directive-handler-rest.md)
8. [8. @NgModule を読む](08-anx-ngmodule-analyze.md)
9. [9. NgModule を解決して書き出す](09-anx-ngmodule-resolve.md)
10. [10. @Injectable と @Pipe と @Service](10-anx-injectable-pipe.md)
11. [11. handler が共有する道具と診断](11-anx-common-tools.md)
12. [12. spec と issue](12-anx-tests-issues.md)

## 1. 評価しないで見つける

📄 `angular/packages/compiler-cli/src/ngtsc/annotations/directive/src/initializer_functions.ts` L14–25 （▶ の行: 17–18, 20–22）

```ts
14 │ /**
15 │  * @fileoverview
16 │  *
17 ▶  * Angular exposes functions that can be used as class member initializers
18 ▶  * to make use of various APIs. Those are called initializer APIs.
19 │  *
20 ▶  * Signal-based inputs are relying on initializer APIs because such inputs
21 ▶  * are declared using `input` and `input.required` intersection functions.
22 ▶  * Similarly, signal-based queries follow the same pattern and are also
23 │  * declared through initializer APIs.
24 │  */
25 │ 
```

📄 `angular/packages/compiler-cli/src/ngtsc/annotations/directive/src/initializer_functions.ts` L43–69 （▶ の行: 49, 51, 53, 56–57, 62, 65, 68）

```ts
43 │ /**
44 │  * Metadata describing an Angular class member that was recognized through
45 │  * a function initializer. Like `input`, `input.required` or `viewChild`.
46 │  */
47 │ export interface InitializerFunctionMetadata {
48 │   /** Initializer API function that was recognized. */
49 ▶   api: InitializerApiFunction;
50 │   /** Node referring to the call expression. */
51 ▶   call: ts.CallExpression;
52 │   /** Whether the initializer is required or not. E.g. `input.required` was used. */
53 ▶   isRequired: boolean;
54 │ }
55 │ 
56 ▶ /**
57 ▶  * Metadata that can be inferred from an initializer
58 │  * statically without going through the type checker.
59 │  */
60 │ interface StaticInitializerData {
61 │   /** Initializer-function API that was matched. */
62 ▶   api: InitializerApiFunction;
63 │ 
64 │   /** Identifier in the initializer that refers to the Angular API. */
65 ▶   apiReference: ts.Identifier;
66 │ 
67 │   /** Whether the call is required. */
68 ▶   isRequired: boolean;
69 │ }
```

デコレーターの `@Input()` は「デコレーターの import」を見ればよいのですが、`name = input('')` はただの関数の呼び出しです。ngtsc はこれを**静的な評価（partial evaluator）を使わずに、構文と import だけで**見つけます。2024-01-10 の b2066d49220（#53872）の説明は「1 ファイルずつのコンパイル（ローカルのコンパイル）と JIT の変換でも同じ結果になるようにするため。代わりに options はより厳しく静的に書く必要がある（別名を共有の変数で書けない）」です。56〜69 行目の `StaticInitializerData` は、構文で当たりを付けた段階の結果で、65 行目の `apiReference`（`input` を指す識別子）を、最後に 1 回だけ型チェッカーで確かめます（`tryParseInitializerApi` の 107〜113 行目、signal の入力のコンパイルの章で引用）。

1. **as と括弧を外す（85〜87 行目）**

   `(input(''))` や `input(0) as InputSignal<number>` も見つかります（DEMO の「( ) と as で包む」）。
2. **3 つの形を順に試す（93〜96 行目）**

   `input()`・`input.required()`・名前空間の `core.input()` / `core.input.required()` です。
3. **import の表で当たりを付ける**

   `ImportedSymbolsTracker` が、そのファイルの import 文だけを読んで「この識別子は @angular/core の input を import した名前か」を答えます。`import {input as prop}` なら `prop` が当たります。
4. **型チェッカーで確かめる（107〜113 行目）**

   当たった識別子が、本当にその import を指すか（同じ名前の引数などで隠れていないか）を `getImportOfIdentifier` で見ます。

📄 `angular/packages/compiler-cli/src/ngtsc/annotations/directive/src/initializer_functions.ts` L178–206 （▶ の行: 189, 198–199, 201–202, 204–205）

```ts
178 │ /**
179 │  * Attempts to parse a top-level call to a function referenced via a namespace import,
180 │  * e.g. `prop = core.input.required()`. Returns null if it can't be parsed.
181 │  */
182 │ function parseTopLevelCallFromNamespace(
183 │   call: ts.CallExpression,
184 │   functions: InitializerApiFunction[],
185 │   importTracker: ImportedSymbolsTracker,
186 │ ): StaticInitializerData | null {
187 │   const node = call.expression;
188 │ 
189 ▶   if (!ts.isPropertyAccessExpression(node)) {
190 │     return null;
191 │   }
192 │ 
193 │   let apiReference: ts.Identifier | null = null;
194 │   let matchingApi: InitializerApiFunction | undefined = undefined;
195 │   let isRequired = false;
196 │ 
197 │   // `prop = core.input()`
198 ▶   if (ts.isIdentifier(node.expression) && ts.isIdentifier(node.name)) {
199 ▶     const namespaceRef = node.expression;
200 │ 
201 ▶     apiReference = node.name;
202 ▶     matchingApi = functions.find(
203 │       (fn) =>
204 ▶         node.name.text === fn.functionName &&
205 ▶         importTracker.isPotentialReferenceToNamespaceImport(namespaceRef, fn.owningModule),
206 │     );
```

📄 `angular/packages/compiler-cli/src/ngtsc/annotations/directive/src/initializer_functions.ts` L207–231 （▶ の行: 209–212, 214, 217, 221, 223, 226）

```ts
207 │   } else if (
208 │     // `prop = core.input.required()`
209 ▶     ts.isPropertyAccessExpression(node.expression) &&
210 ▶     ts.isIdentifier(node.expression.expression) &&
211 ▶     ts.isIdentifier(node.expression.name) &&
212 ▶     node.name.text === 'required'
213 │   ) {
214 ▶     const potentialName = node.expression.name.text;
215 │     const namespaceRef = node.expression.expression;
216 │ 
217 ▶     apiReference = node.expression.name;
218 │     matchingApi = functions.find(
219 │       (fn) =>
220 │         fn.functionName === potentialName &&
221 ▶         importTracker.isPotentialReferenceToNamespaceImport(namespaceRef!, fn.owningModule),
222 │     );
223 ▶     isRequired = true;
224 │   }
225 │ 
226 ▶   if (matchingApi === undefined || apiReference === null) {
227 │     return null;
228 │   }
229 │ 
230 │   return {api: matchingApi, apiReference, isRequired};
231 │ }
```

名前空間の import（`import * as core from '@angular/core'`）の 2 つの形です。198 行目、`core.input()` は「左が名前空間の識別子、右の名前が関数の名前」、209〜212 行目、`core.input.required()` は 1 段深い形です。どちらも 2024-02-16 の f04ecc0cdae（#54480、別名の import を見つける修正）で入りました。

> [!WARNING]
> **ハマりどころ**
>
> 3 つの形のどれにも当たらない書き方は、エラーにも警告にもならず、**ただのフィールド**として扱われます。DEMO の「`core['input']()` と変数経由」は、`core['input']('')`（要素のアクセス）と `const makeInput = input; other = makeInput('')` の記録で、診断 0 件・ɵcmp に `inputs` が無く、.d.ts の入力も空です。実行時にはフィールドに InputSignal が入りますが、テンプレートから `[name]` で束縛すると「知らないプロパティ」になります。「同じ名前の自前の関数」（@angular/core の input を import せず、同じファイルに `function input()` を書く）も、import の表に無いので当たらず、ただのフィールドです。こちらは意図どおりの動きです。

## 2. options を読む

📄 `angular/packages/compiler-cli/src/ngtsc/annotations/directive/src/input_output_parse_options.ts` L14–49 （▶ の行: 17–18, 24, 28, 32, 35, 37, 41, 45, 48）

```ts
14 │ /**
15 │  * Parses and validates input and output initializer function options.
16 │  *
17 ▶  * This currently only parses the `alias` option and returns it. The other
18 ▶  * options for signal inputs are runtime constructs that aren't relevant at
19 │  * compile time.
20 │  */
21 │ export function parseAndValidateInputAndOutputOptions(optionsNode: ts.Expression): {
22 │   alias: string | undefined;
23 │ } {
24 ▶   if (!ts.isObjectLiteralExpression(optionsNode)) {
25 │     throw new FatalDiagnosticError(
26 │       ErrorCode.VALUE_HAS_WRONG_TYPE,
27 │       optionsNode,
28 ▶       'Argument needs to be an object literal that is statically analyzable.',
29 │     );
30 │   }
31 │ 
32 ▶   const options = reflectObjectLiteral(optionsNode);
33 │   let alias: string | undefined = undefined;
34 │ 
35 ▶   if (options.has('alias')) {
36 │     const aliasExpr = options.get('alias')!;
37 ▶     if (!ts.isStringLiteralLike(aliasExpr)) {
38 │       throw new FatalDiagnosticError(
39 │         ErrorCode.VALUE_HAS_WRONG_TYPE,
40 │         aliasExpr,
41 ▶         'Alias needs to be a string that is statically analyzable.',
42 │       );
43 │     }
44 │ 
45 ▶     alias = aliasExpr.text;
46 │   }
47 │ 
48 ▶   return {alias};
49 │ }
```

`input()`・`model()`・`output()` の options のうち、コンパイラが読むのは `alias` だけです（17〜19 行目：`transform` などは実行時のもの）。24 行目、options はオブジェクトのリテラルでなければならず、37 行目、`alias` は文字列の**リテラル**でなければなりません。定数は評価しないので、DEMO の「alias に定数」（`{alias: NAME}`）は NG1010「Alias needs to be a string that is statically analyzable.」です。デコレーターの `@Input({alias: NAME})` は評価するので通ります（[第 5 回](05-anx-directive-shared-io.md)の 1357〜1359 行目）。同じ「別名」でも許す書き方が違います。

📄 `angular/packages/compiler-cli/src/ngtsc/annotations/directive/src/model_function.ts` L19–57 （▶ の行: 20–21, 27–30, 46, 56）

```ts
19 │ /** Represents a function that can declare a model. */
20 ▶ export const MODEL_INITIALIZER_FN: InitializerApiFunction = {
21 ▶   functionName: 'model',
22 │   owningModule: '@angular/core',
23 │   // Inputs are accessed from parents, via the `property` instruction.
24 │   // Conceptually, the fields need to be publicly readable, but in practice,
25 │   // accessing `protected` or `private` members works at runtime, so we can allow
26 │   // cases where the input is intentionally not part of the public API, programmatically.
27 ▶   allowedAccessLevels: [
28 ▶     ClassMemberAccessLevel.PublicWritable,
29 ▶     ClassMemberAccessLevel.PublicReadonly,
30 ▶     ClassMemberAccessLevel.Protected,
31 │   ],
32 │ };
33 │ 
34 │ /**
35 │  * Attempts to parse a model class member. Returns the parsed model mapping if possible.
36 │  */
37 │ export function tryParseSignalModelMapping(
38 │   member: Pick<ClassMember, 'name' | 'value' | 'accessLevel'>,
39 │   reflector: ReflectionHost,
40 │   importTracker: ImportedSymbolsTracker,
41 │ ): ModelMapping | null {
42 │   if (member.value === null) {
43 │     return null;
44 │   }
45 │ 
46 ▶   const model = tryParseInitializerApi(
47 │     [MODEL_INITIALIZER_FN],
48 │     member.value,
49 │     reflector,
50 │     importTracker,
51 │   );
52 │   if (model === null) {
53 │     return null;
54 │   }
55 │ 
56 ▶   validateAccessOfInitializerApiMember(model, member);
57 │ 
```

📄 `angular/packages/compiler-cli/src/ngtsc/annotations/directive/src/output_function.ts` L20–58 （▶ の行: 25–29, 34–35, 40–41）

```ts
20 │ // Outputs are accessed from parents, via the `listener` instruction.
21 │ // Conceptually, the fields need to be publicly readable, but in practice,
22 │ // accessing `protected` or `private` members works at runtime, so we can allow
23 │ // such outputs that may not want to expose the `OutputRef` as part of the
24 │ // component API, programmatically.
25 ▶ // Note: `private` is omitted intentionally as this would be a conceptual confusion point.
26 ▶ const allowedAccessLevels = [
27 ▶   ClassMemberAccessLevel.PublicWritable,
28 ▶   ClassMemberAccessLevel.PublicReadonly,
29 ▶   ClassMemberAccessLevel.Protected,
30 │ ];
31 │ 
32 │ /** Possible functions that can declare an output. */
33 │ export const OUTPUT_INITIALIZER_FNS: InitializerApiFunction[] = [
34 ▶   {
35 ▶     functionName: 'output',
36 │     owningModule: '@angular/core',
37 │     allowedAccessLevels,
38 │   },
39 │   {
40 ▶     functionName: 'outputFromObservable',
41 ▶     owningModule: '@angular/core/rxjs-interop',
42 │     allowedAccessLevels,
43 │   },
44 │ ];
45 │ 
46 │ /**
47 │  * Attempts to parse a signal output class member. Returns the parsed
48 │  * input mapping if possible.
49 │  */
50 │ export function tryParseInitializerBasedOutput(
51 │   member: Pick<ClassMember, 'name' | 'value' | 'accessLevel'>,
52 │   reflector: ReflectionHost,
53 │   importTracker: ImportedSymbolsTracker,
54 │ ): {call: ts.CallExpression; metadata: InputOrOutput} | null {
55 │   if (member.value === null) {
56 │     return null;
57 │   }
58 │ 
```

model と output の「どのアクセスなら許すか」は input と同じ 3 つ（public・public readonly・protected）で、private は 25 行目のコメントのとおり「考え方として紛らわしいので」意図して外しています。出力は 2 つの関数（35 行目の `output` と、40〜41 行目の @angular/core/rxjs-interop の `outputFromObservable`）を 1 回で探します。この 2 つ目のモジュールの区別は 2024-02-26 の 9b5129259e5（#54650）で入りました。`output.required()` は 68〜74 行目（signal の入力のコンパイルの章で引用）で NG1052 です（DEMO の「output.required()」。TypeScript の型の誤りは `@ts-expect-error` で黙らせています）。

## 3. クエリの関数

📄 `angular/packages/compiler-cli/src/ngtsc/annotations/directive/src/query_functions.ts` L31–42 （▶ の行: 32, 35–39）

```ts
31 │ /** Possible query initializer API functions. */
32 ▶ export type QueryFunctionName = 'viewChild' | 'contentChild' | 'viewChildren' | 'contentChildren';
33 │ 
34 │ /** Possible names of query initializer APIs. */
35 ▶ const queryFunctionNames: QueryFunctionName[] = [
36 ▶   'viewChild',
37 ▶   'viewChildren',
38 ▶   'contentChild',
39 ▶   'contentChildren',
40 │ ];
41 │ 
42 │ /** Possible query initializer API functions. */
```

📄 `angular/packages/compiler-cli/src/ngtsc/annotations/directive/src/query_functions.ts` L70–90 （▶ の行: 75, 79–80, 85, 89）

```ts
70 │ export function tryParseSignalQueryFromInitializer(
71 │   member: Pick<ClassMember, 'name' | 'value' | 'accessLevel'>,
72 │   reflector: ReflectionHost,
73 │   importTracker: ImportedSymbolsTracker,
74 │ ): {name: QueryFunctionName; metadata: R3QueryMetadata; call: ts.CallExpression} | null {
75 ▶   if (member.value === null) {
76 │     return null;
77 │   }
78 │ 
79 ▶   const query = tryParseInitializerApi(
80 ▶     QUERY_INITIALIZER_FNS,
81 │     member.value,
82 │     reflector,
83 │     importTracker,
84 │   );
85 ▶   if (query === null) {
86 │     return null;
87 │   }
88 │ 
89 ▶   validateAccessOfInitializerApiMember(query, member);
90 │ 
```

4 つのクエリの関数を 1 回で探し（80 行目）、89 行目でアクセスを確かめます。クエリだけは `private` を許します（43〜57 行目、signal の入力のコンパイルの章で引用。コメントは「クエリは static ブロックの中から読むので、TS の private は読める。ES の `#private` は partial の出力をリンクするときに難しいので許さない」）。DEMO の「private と #private の viewChild()」で、`private ref` は通り、`#ref2` だけが NG1053 です。

📄 `angular/packages/compiler-cli/src/ngtsc/annotations/directive/src/query_functions.ts` L132–151 （▶ の行: 138–139, 143–144, 147–149）

```ts
132 │ /** Parses the locator/predicate of the query. */
133 │ function parseLocator(
134 │   expression: ts.Expression,
135 │   reflector: ReflectionHost,
136 │ ): string[] | MaybeForwardRefExpression<o.Expression> {
137 │   // Attempt to unwrap `forwardRef` calls.
138 ▶   const unwrappedExpression = tryUnwrapForwardRef(expression, reflector);
139 ▶   if (unwrappedExpression !== null) {
140 │     expression = unwrappedExpression;
141 │   }
142 │ 
143 ▶   if (ts.isStringLiteralLike(expression)) {
144 ▶     return [expression.text];
145 │   }
146 │ 
147 ▶   return createMayBeForwardRefExpression(
148 ▶     new o.WrappedNodeExpr(expression),
149 ▶     unwrappedExpression !== null ? ForwardRefHandling.Unwrapped : ForwardRefHandling.None,
150 │   );
151 │ }
```

📄 `angular/packages/compiler-cli/src/ngtsc/annotations/directive/src/query_functions.ts` L153–185 （▶ の行: 165–168, 170, 174–175, 177, 180, 183）

```ts
153 │ /**
154 │  * Parses the `read` option of a query.
155 │  *
156 │  * We only support the following patterns for the `read` option:
157 │  *     - `read: someImport.BLA`,
158 │  *     - `read: BLA`
159 │  *
160 │  * That is because we cannot trivially support complex expressions,
161 │  * especially those referencing `this`. The read provider token will
162 │  * live outside of the class in the static class definition.
163 │  */
164 │ function parseReadOption(value: ts.Expression): o.Expression {
165 ▶   if (
166 ▶     ts.isExpressionWithTypeArguments(value) ||
167 ▶     ts.isParenthesizedExpression(value) ||
168 ▶     ts.isAsExpression(value)
169 │   ) {
170 ▶     return parseReadOption(value.expression);
171 │   }
172 │ 
173 │   if (
174 ▶     (ts.isPropertyAccessExpression(value) && ts.isIdentifier(value.expression)) ||
175 ▶     ts.isIdentifier(value)
176 │   ) {
177 ▶     return new o.WrappedNodeExpr(value);
178 │   }
179 │ 
180 ▶   throw new FatalDiagnosticError(
181 │     ErrorCode.VALUE_NOT_LITERAL,
182 │     value,
183 ▶     `Query "read" option expected a literal class reference.`,
184 │   );
185 │ }
```

📄 `angular/packages/compiler-cli/src/ngtsc/annotations/directive/src/query_functions.ts` L187–199 （▶ の行: 189, 191, 194, 197）

```ts
187 │ /** Parses the `descendants` option of a query. */
188 │ function parseDescendantsOption(value: ts.Expression): boolean {
189 ▶   if (value.kind === ts.SyntaxKind.TrueKeyword) {
190 │     return true;
191 ▶   } else if (value.kind === ts.SyntaxKind.FalseKeyword) {
192 │     return false;
193 │   }
194 ▶   throw new FatalDiagnosticError(
195 │     ErrorCode.VALUE_HAS_WRONG_TYPE,
196 │     value,
197 ▶     `Expected "descendants" option to be a boolean literal.`,
198 │   );
199 │ }
```

- **locator（138〜150 行目）**：`forwardRef` を外し、文字列のリテラルなら参照の名前の配列（`['ref']`）、それ以外は式のまま（クラスなど）です。locator が無ければ 94〜100 行目（クエリのコンパイルの章）で「No locator specified.」（DEMO の「viewChild() に locator が無い」）。
- **read（164〜185 行目）**：153〜163 行目のコメントのとおり、識別子か `a.B` の形だけです。クエリの定義はクラスの外（static なフィールド）に置かれるので、`this` を含む式などは書けないからです。それ以外は NG1011（`VALUE_NOT_LITERAL`）。デコレーターの `@ViewChild` の `read` は検査なしで式のまま入れる（[第 5 回](05-anx-directive-shared-io.md)の 546〜548 行目）ので、ここも書き方の許し方が違います。
- **descendants（188〜198 行目）**：`true` か `false` の**キーワード**だけです。定数の `const D = true` も評価しないのでエラーです。

📄 `angular/packages/compiler-cli/src/ngtsc/annotations/directive/src/shared.ts` L1826–1843 （▶ の行: 1827–1828, 1830–1831, 1835–1836, 1838, 1840）

```ts
1826 │ 
1827 ▶     if (decoratorQuery !== null && signalQuery !== null) {
1828 ▶       throw new FatalDiagnosticError(
1829 │         ErrorCode.INITIALIZER_API_WITH_DISALLOWED_DECORATOR,
1830 ▶         decoratorQuery.decorator.node,
1831 ▶         `Using @${decoratorQuery.name} with a signal-based query is not allowed.`,
1832 │       );
1833 │     }
1834 │ 
1835 ▶     const queryNode = decoratorQuery?.decorator.node ?? signalQuery?.call;
1836 ▶     if (queryNode !== undefined && member.isStatic) {
1837 │       throw new FatalDiagnosticError(
1838 ▶         ErrorCode.INCORRECTLY_DECLARED_ON_STATIC_MEMBER,
1839 │         queryNode,
1840 ▶         `Query is incorrectly declared on a static class member.`,
1841 │       );
1842 │     }
1843 │ 
```

shared.ts の `parseQueriesOfClassFields` の中で、デコレーターと関数の両方を同じフィールドに書いたら NG1050、static のフィールドなら NG1100 にします。入力の static は[第 5 回](05-anx-directive-shared-io.md)の `parseInputFields` の後ろ（1471〜1477 行目）で、DEMO の「static のフィールド」がそれです。初期化の関数を見つける段階（この章の 1 節）は static かどうかを見ず、見つけたあとで呼び出し側が断る、という分担です。

## 4. ɵsetClassMetadata に残す

📄 `angular/packages/compiler-cli/src/ngtsc/annotations/directive/src/shared.ts` L961–996 （▶ の行: 961, 965–966, 969, 973, 977, 983, 987, 991）

```ts
961 ▶ export function getDirectiveUndecoratedMetadataExtractor(
962 │   reflector: ReflectionHost,
963 │   importTracker: ImportedSymbolsTracker,
964 │ ): UndecoratedMetadataExtractor {
965 ▶   return (member: ClassMember): LiteralArrayExpr | null => {
966 ▶     const input = tryParseSignalInputMapping(member, reflector, importTracker);
967 │     if (input !== null) {
968 │       return getDecoratorMetaArray([
969 ▶         [new ExternalExpr(R3Identifiers.inputDecorator), memberMetadataFromSignalInput(input)],
970 │       ]);
971 │     }
972 │ 
973 ▶     const output = tryParseInitializerBasedOutput(member, reflector, importTracker);
974 │     if (output !== null) {
975 │       return getDecoratorMetaArray([
976 │         [
977 ▶           new ExternalExpr(R3Identifiers.outputDecorator),
978 │           memberMetadataFromInitializerOutput(output.metadata),
979 │         ],
980 │       ]);
981 │     }
982 │ 
983 ▶     const model = tryParseSignalModelMapping(member, reflector, importTracker);
984 │     if (model !== null) {
985 │       return getDecoratorMetaArray([
986 │         [
987 ▶           new ExternalExpr(R3Identifiers.inputDecorator),
988 │           memberMetadataFromSignalInput(model.input),
989 │         ],
990 │         [
991 ▶           new ExternalExpr(R3Identifiers.outputDecorator),
992 │           memberMetadataFromInitializerOutput(model.output),
993 │         ],
994 │       ]);
995 │     }
996 │ 
```

📄 `angular/packages/compiler-cli/src/ngtsc/annotations/directive/src/shared.ts` L997–1019 （▶ の行: 997, 1000–1001, 1009, 1013, 1017）

```ts
 997 ▶     const query = tryParseSignalQueryFromInitializer(member, reflector, importTracker);
 998 │     if (query !== null) {
 999 │       let identifier: ExternalReference;
1000 ▶       if (query.name === 'viewChild') {
1001 ▶         identifier = R3Identifiers.viewChildDecorator;
1002 │       } else if (query.name === 'viewChildren') {
1003 │         identifier = R3Identifiers.viewChildrenDecorator;
1004 │       } else if (query.name === 'contentChild') {
1005 │         identifier = R3Identifiers.contentChildDecorator;
1006 │       } else if (query.name === 'contentChildren') {
1007 │         identifier = R3Identifiers.contentChildrenDecorator;
1008 │       } else {
1009 ▶         return null;
1010 │       }
1011 │ 
1012 │       return getDecoratorMetaArray([
1013 ▶         [new ExternalExpr(identifier), memberMetadataFromSignalQuery(query.call)],
1014 │       ]);
1015 │     }
1016 │ 
1017 ▶     return null;
1018 │   };
1019 │ }
```

📄 `angular/packages/compiler-cli/src/ngtsc/annotations/directive/src/shared.ts` L1034–1060 （▶ の行: 1035–1036, 1040–1041, 1046, 1051, 1059）

```ts
1034 │ function memberMetadataFromSignalInput(input: InputMapping): LiteralArrayExpr {
1035 ▶   // Note that for signal inputs the transform is captured in the signal
1036 ▶   // initializer so we don't need to capture it here.
1037 │   return new LiteralArrayExpr([
1038 │     literalMap([
1039 │       {
1040 ▶         key: 'isSignal',
1041 ▶         value: literal(true),
1042 │         quoted: false,
1043 │       },
1044 │       {
1045 │         key: 'alias',
1046 ▶         value: literal(input.bindingPropertyName),
1047 │         quoted: false,
1048 │       },
1049 │       {
1050 │         key: 'required',
1051 ▶         value: literal(input.required),
1052 │         quoted: false,
1053 │       },
1054 │     ]),
1055 │   ]);
1056 │ }
1057 │ 
1058 │ function memberMetadataFromInitializerOutput(output: InputOrOutput): LiteralArrayExpr {
1059 ▶   return new LiteralArrayExpr([literal(output.bindingPropertyName)]);
1060 │ }
```

📄 `angular/packages/compiler-cli/src/ngtsc/annotations/directive/src/shared.ts` L1062–1089 （▶ の行: 1065, 1071–1072, 1077, 1080–1081, 1083）

```ts
1062 │ function memberMetadataFromSignalQuery(call: ts.CallExpression): LiteralArrayExpr {
1063 │   const firstArg = call.arguments[0];
1064 │   const firstArgMeta =
1065 ▶     ts.isStringLiteralLike(firstArg) || ts.isCallExpression(firstArg)
1066 │       ? new WrappedNodeExpr(firstArg)
1067 │       : // If the first argument is a class reference, we need to wrap it in a `forwardRef`
1068 │         // because the reference might occur after the current class. This wouldn't be flagged
1069 │         // on the query initializer, because it executes after the class is initialized, whereas
1070 │         // `setClassMetadata` runs immediately.
1071 ▶         new ExternalExpr(R3Identifiers.forwardRef).callFn([
1072 ▶           new ArrowFunctionExpr([], new WrappedNodeExpr(firstArg)),
1073 │         ]);
1074 │ 
1075 │   const entries: Expression[] = [
1076 │     // We use wrapped nodes here, because the output AST doesn't support spread assignments.
1077 ▶     firstArgMeta,
1078 │     new WrappedNodeExpr(
1079 │       ts.factory.createObjectLiteralExpression([
1080 ▶         ...(call.arguments.length > 1
1081 ▶           ? [ts.factory.createSpreadAssignment(call.arguments[1])]
1082 │           : []),
1083 ▶         ts.factory.createPropertyAssignment('isSignal', ts.factory.createTrue()),
1084 │       ]),
1085 │     ),
1086 │   ];
1087 │ 
1088 │   return new LiteralArrayExpr(entries);
1089 │ }
```

ɵsetClassMetadata（開発モードでデコレーターを実行時に残す呼び出し）は、もともとデコレーターの付いたメンバーしか残しませんでした。`TestBed.overrideComponent` はこの情報からクラスを作り直すので、`input()` のフィールドが消えてしまう不具合（#57944）があり、2025-09-18 の 4c091abba61（#63904）でこの関数が入りました。デコレーターの無いメンバーを 1 つずつ見て、966 行目の input は `Input` のデコレーター 1 つ、983〜995 行目の model は `Input` と `Output` の 2 つ、997〜1015 行目のクエリは 4 つのデコレーターの形に「なりすまし」ます。1040〜1052 行目、入力には `isSignal: true` と `alias`・`required` を入れ、1035〜1036 行目のコメントのとおり transform は入れません（signal の初期値の中にあるため）。1065〜1073 行目、クエリの locator がクラスなら `forwardRef(() => X)` で包みます。ɵsetClassMetadata はクラスの定義の直後に走るので、後ろで宣言されたクラスをまだ読めないからです（1067〜1070 行目のコメント）。

DEMO の「そのまま import」の出力の ɵsetClassMetadata の第 4 引数（メンバーの情報）が、`name: [{ type: i0.Input, args: [{ isSignal: true, alias: "name", required: false }] }]`・`value` は `Input` と `Output` の 2 つ・`ref: [{ type: i0.ViewChild, args: ['ref', { isSignal: true }] }]` です。1072 行目の `ArrowFunctionExpr` は、新しい本家では第 3 引数に `DYNAMIC_TYPE`（戻り値の型 any）を足す変更（2026-09-28 の cda89626e89）が入っていて、記録に使った 22.2.7 のバンドルもその形です。出力の JS の形は変わりません。

## 5. DEMO：書き方を切り替えて、認められるかを見る

> **🧪 DEMO — 関数で書く API の書き方ごとの ɵcmp・.d.ts・ɵsetClassMetadata・診断（記録）**
>
> これは記録です。npm の `@angular/compiler-cli` 22.2.7 の `NgtscProgram` で c.ts を emit しました。.d.ts は `ɵcmp` の行だけ、JS は `static ɵcmp` と ɵsetClassMetadata の呼び出しだけを抜き出しています。
>
> ▶ [このデモはサイトで動かせます](https://angular-deep-dive-cyan.vercel.app/chapter/anx-signal-apis)

| 書き方 | 結果 | 決めている行 |
| --- | --- | --- |
| 別名の import（`input as prop`） | 認める。alias の `key` も入る | import の表（1 節） |
| 名前空間（`core.input.required()`） | 認める | initializer\_functions.ts 207〜224 |
| `( )`・`as` で包む | 認める | 85〜87（signal の入力の章） |
| `core['input']()`・変数経由 | 黙ってただのフィールド | 3 つの形のどれにも当たらない |
| static | NG1100 | shared.ts 1471〜1477（入力）・1835〜1841（クエリ） |
| private の input() | NG1053 | input\_function.ts の許可の一覧 |
| private の viewChild() / #private | 許す / NG1053 | query\_functions.ts 51〜56 |
| `@Input` と `input()` | NG1050 | shared.ts 1331〜1337 |
| `inputs` 配列と `input()` | NG1051 | shared.ts 1480〜1486 |
| alias に定数 | NG1010 | input\_output\_parse\_options.ts 37〜43 |

📄 `記録のスクリプト（rec-lib.mjs と rec-ch6.mjs）`

```
// ===== rec-lib.mjs（第 1〜6 回で共通）=====
// 「デコレーターの解析の読み残し」第 1〜6 回の記録の共通部分。
// 本物の @angular/compiler-cli（npm の公開物）の NgtscProgram に小さなプロジェクトを渡して emit し、
// 出力の .js・.d.ts・診断（と、学習用に覗いた handler の analysis の一部）を返す。
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';

const HERE = path.dirname(new URL(import.meta.url).pathname);
// 共用の作業フォルダ（package.json と node_modules）から読む
const PKG = path.resolve(HERE, '..', '_pkg');
const req = createRequire(path.join(PKG, 'package.json'));
const load = (id) => import(pathToFileURL(req.resolve(id)).href);
export const { default: ts } = await load('typescript');
export const { NgtscProgram, VERSION } = await load('@angular/compiler-cli');

/** 診断を { code, file, line, text } の形にする（NG の番号は -99 を外したもの） */
function toDiag(d) {
  const raw = String(d.code);
  const code = raw.startsWith('-99') ? 'NG' + raw.slice(3) : 'TS' + raw;
  let where = '';
  if (d.file && d.start !== undefined) {
    const { line } = d.file.getLineAndCharacterOfPosition(d.start);
    where = `${path.basename(d.file.fileName)}:${line + 1}`;
  }
  return { code, where, text: ts.flattenDiagnosticMessageText(d.messageText, '\n') };
}

/**
 * files: { 'app.ts': '...', 'app.html': '...' } の小さなプロジェクトを作って emit する。
 * roots: TypeScript に渡す入口（既定は .ts のファイル全部）
 * ngOptions: compilationMode などの Angular のオプション
 * hostHooks: { readResource, transformResource } を付けると、CLI と同じ「先読みできる」host になる
 * peek(compilation, sourceFiles): NgCompiler の中の記録を覗く関数（任意）
 */
export async function compileProject({ files, roots, ngOptions = {}, hostHooks = null, asyncAnalyze = false, peek = null }) {
  const dir = fs.mkdtempSync(path.join(HERE, 'tmp-'));
  try {
    fs.symlinkSync(path.join(PKG, 'node_modules'), path.join(dir, 'node_modules'), 'dir');
    for (const [name, text] of Object.entries(files)) {
      fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
      fs.writeFileSync(path.join(dir, name), text);
    }
    const rootNames = (roots ?? Object.keys(files).filter((f) => f.endsWith('.ts'))).map((f) => path.join(dir, f));
    const options = {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.ES2022,
      moduleResolution: ts.ModuleResolutionKind.Bundler,
      experimentalDecorators: true,
      strict: true,
      skipLibCheck: true,
      declaration: true,
      rootDir: dir,
      rootDirs: [dir],
      outDir: path.join(dir, 'out'),
      strictTemplates: true,
      ...ngOptions,
    };
    const host = ts.createCompilerHost(options);
    if (hostHooks) Object.assign(host, hostHooks);
    const program = new NgtscProgram(rootNames, options, host);
    let thrown = null;
    try {
      if (asyncAnalyze) await program.loadNgStructureAsync();
    } catch (e) {
      thrown = String(e && e.message ? e.message : e).split('\n')[0];
    }
    let diagnostics = [];
    try {
      diagnostics = [
        ...program.getTsSemanticDiagnostics(),
        ...program.getNgStructuralDiagnostics(),
        ...program.getNgSemanticDiagnostics(),
      ].map(toDiag);
    } catch (e) {
      thrown ??= String(e && e.message ? e.message : e).split('\n')[0];
    }
    const outputs = {};
    if (thrown === null) {
      try {
        program.emit();
      } catch (e) {
        thrown = String(e && e.message ? e.message : e).split('\n')[0];
      }
      const outDir = path.join(dir, 'out');
      if (fs.existsSync(outDir)) {
        for (const f of fs.readdirSync(outDir, { recursive: true })) {
          const full = path.join(outDir, f);
          if (fs.statSync(full).isFile() && (f.endsWith('.js') || f.endsWith('.d.ts'))) {
            outputs[f] = fs.readFileSync(full, 'utf8');
          }
        }
      }
    }
    let peeked = null;
    if (peek && thrown === null) {
      const compilation = program.compiler['compilation'];
      const sfs = rootNames.map((f) => program.getTsProgram().getSourceFile(f)).filter(Boolean);
      peeked = peek(compilation, sfs);
    }
    // 記録に手元のパスを残さない（大文字小文字を変えられた形も含めて <work> にする）
    const scrub = (s) =>
      s
        .split(dir).join('<work>')
        .split(HERE).join('<work>')
        .replace(/-Users-[^"\s]*?\/tmp-\w+/gi, '<work>')
        .replace(/_USERS_[A-Z0-9_]*?_TMP_[A-Z0-9]+_/g, '_<WORK>_');
    return JSON.parse(scrub(JSON.stringify({ diagnostics, outputs, thrown, peeked })));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

/** クラスごとに TraitCompiler の記録を取り、handler の名前と analysis を f に渡す */
export function eachTrait(compilation, sourceFiles, f) {
  const out = [];
  for (const sf of sourceFiles) {
    for (const stmt of sf.statements) {
      if (!ts.isClassDeclaration(stmt) || !stmt.name) continue;
      const record = compilation.traitCompiler.recordFor(stmt);
      for (const trait of record?.traits ?? []) {
        out.push({ class: stmt.name.text, handler: trait.handler.name, state: trait.state, ...f(trait, stmt) });
      }
    }
  }
  return out;
}

/** 出力の JS から static ɵxxx = ... の行のあたりだけを取り出す（見せる量を減らす） */
export function pickStatic(js, names = ['ɵcmp', 'ɵdir']) {
  const lines = js.split('\n');
  const keep = [];
  let on = false;
  for (const line of lines) {
    if (names.some((n) => line.includes(`static ${n} =`))) on = true;
    else if (/^\s*static ɵ\w+ =/.test(line) || /^}/.test(line) || /^\(\(\) =>/.test(line)) on = false;
    if (on) keep.push(line);
  }
  return keep.join('\n');
}

/** 名前付きで JSON を .data.ts に書く */
export function writeDataTs(file, header, exportsObj) {
  let text = `// 自動生成 — 手で編集しないこと。\n// ${header}\n\n`;
  for (const [name, value] of Object.entries(exportsObj)) {
    text += `export const ${name} = ${JSON.stringify(value, null, 2)} as const;\n\n`;
  }
  fs.writeFileSync(file, text);
}

// ===== rec-ch6.mjs =====
// 第 6 回（anx-signal-apis）の記録。`node rec-ch6.mjs <出力の .data.ts>` で走らせる。
// input()・input.required()・model()・output()・viewChild() を、別名の import・名前空間の import・
// static・private などで書いたときに、ngtsc が「関数で書く API」と認めるかを emit して記録する。
import { compileProject, pickStatic, writeDataTs, VERSION } from './rec-lib.mjs';

const cmp = (imports, body) => `${imports}

@Component({selector: 'app-c', template: '<span #ref></span>'})
export class C {
${body}
}
`;

const SCENES = {
  direct: {
    label: 'そのまま import',
    source: cmp(`import {Component, ElementRef, input, model, output, viewChild} from '@angular/core';`, `  name = input('');
  id = input.required<number>();
  value = model(0);
  saved = output<string>();
  ref = viewChild<ElementRef>('ref');`),
  },
  aliased: {
    label: '別名の import',
    source: cmp(`import {Component, input as prop, output as emit} from '@angular/core';`, `  name = prop('');
  id = prop.required<number>({alias: 'key'});
  saved = emit<string>({alias: 'stored'});`),
  },
  namespace: {
    label: '名前空間の import',
    source: cmp(`import * as core from '@angular/core';
import {Component} from '@angular/core';`, `  name = core.input('');
  id = core.input.required<number>();
  value = core.model(0);
  ref = core.viewChild('ref');`),
  },
  wrapped: {
    label: '( ) と as で包む',
    source: cmp(`import {Component, InputSignal, input} from '@angular/core';`, `  name = (input(''));
  id = input(0) as InputSignal<number>;`),
  },
  elementAccess: {
    label: "core['input']() と変数経由",
    source: cmp(`import * as core from '@angular/core';
import {Component, input} from '@angular/core';

const makeInput = input;`, `  name = core['input']('');
  other = makeInput('');`),
  },
  shadowed: {
    label: '同じ名前の自前の関数',
    source: `import {Component} from '@angular/core';

function input<T>(v: T) { return v; }

@Component({selector: 'app-c', template: ''})
export class C {
  name = input('');
}
`,
  },
  staticField: {
    label: 'static のフィールド',
    source: cmp(`import {Component, input} from '@angular/core';`, `  static name2 = input('');`),
  },
  privateInput: {
    label: 'private の input()',
    source: cmp(`import {Component, input} from '@angular/core';`, `  private name = input('');`),
  },
  privateQuery: {
    label: 'private と #private の viewChild()',
    source: cmp(`import {Component, viewChild} from '@angular/core';`, `  private ref = viewChild('ref');
  #ref2 = viewChild('ref');`),
  },
  withDecorator: {
    label: '@Input と input() を同じフィールドに',
    source: cmp(`import {Component, Input, input} from '@angular/core';`, `  @Input() name = input('');`),
  },
  outputRequired: {
    label: 'output.required()',
    source: cmp(`import {Component, output} from '@angular/core';`, `  // @ts-expect-error -- output に required は無い
  saved = output.required();`),
  },
  aliasNotLiteral: {
    label: 'alias に定数',
    source: cmp(`import {Component, input} from '@angular/core';

const NAME = 'outer';`, `  name = input('', {alias: NAME});`),
  },
  noLocator: {
    label: 'viewChild() に locator が無い',
    source: cmp(`import {Component, viewChild} from '@angular/core';`, `  // @ts-expect-error -- locator を省いた
  ref = viewChild();`),
  },
  arrayCollision: {
    label: 'inputs 配列と input() の両方',
    source: `import {Component, input} from '@angular/core';

@Component({selector: 'app-c', template: '', inputs: ['name']})
export class C {
  name = input('');
}
`,
  },
};

const out = { version: VERSION.full, scenes: {} };
for (const [key, scene] of Object.entries(SCENES)) {
  const r = await compileProject({ files: { 'c.ts': scene.source } });
  out.scenes[key] = {
    label: scene.label,
    source: scene.source,
    diagnostics: r.diagnostics,
    cmp: pickStatic(r.outputs['c.js'] ?? '', ['ɵcmp']) || '（ɵcmp は出ていない）',
    dts: (r.outputs['c.d.ts'] ?? '').split('\n').filter((l) => l.includes('ɵcmp')).join('\n') || '（ɵcmp の型は出ていない）',
    classMeta: ((r.outputs['c.js'] ?? '').match(/\(\(\) => \{ \(typeof ngDevMode[^\n]*ɵsetClassMetadata[\s\S]*?\); \}\)\(\);/) ?? ['（ɵsetClassMetadata は出ていない）'])[0],
    thrown: r.thrown,
  };
}
if (process.argv[2]) {
  writeDataTs(process.argv[2], `@angular/compiler-cli ${VERSION.full} を Node で動かした記録（記録のスクリプトは RECORD_SCRIPT）。`, { RECORDED: out });
} else {
  console.log(JSON.stringify(out, null, 2));
}

```

## テストと直し方

| spec | describe / it | bazel のターゲット |
| --- | --- | --- |
| annotations/directive/test/initializer\_functions\_spec.ts | describe `initializer function detection`（28 行目）の it `should identify a non-required function that is imported via namespace import`（172）・`should identify a required function that is imported via namespace import`（191）・`should not identify an invalid call on a core function through a namespace import`（253）・`should identify shadowed declarations`（268）、describe `` `validateAccessOfInitializerApiMember` ``（307） | `//packages/compiler-cli/src/ngtsc/annotations/directive/test:test`（92 件、PASSED。[第 1 回](01-anx-component-analyze.md)と同じ実行） |
| test/ngtsc/authoring\_inputs\_spec.ts・authoring\_models\_spec.ts・authoring\_outputs\_spec.ts・authoring\_queries\_spec.ts | describe `initializer-based input() API`（19）の it `should fail if signal input declares a non-statically analyzable alias`（86）・`should fail if signal input is declared on static member`（134）・``should error when declared using a `private` field``（438）・``should resolve input inside an `as` expression``（484）など。model・output・クエリも同じ形 | `//packages/compiler-cli/test/ngtsc:ngtsc` |

### 手元で走らせた結果

📄 `ターミナル（../angular で）`

```
cd ../angular
pnpm bazel test //packages/compiler-cli/test/ngtsc:ngtsc --nocache_test_results --test_output=all \
  '--test_arg=--filter=initializer-based input\(\) API|initializer-based model\(\) API|initializer-based output\(\) API|signal-based queries'
```

📄 `出力（2026-12-02 に実行。抜粋）`

```
Ran 87 of 6493 specs / 87 specs, 0 failures
Ran 87 of 6493 specs / 87 specs, 0 failures, 4 pending specs
Ran 87 of 6493 specs / 87 specs, 0 failures
Ran 87 of 6493 specs / 87 specs, 0 failures
//packages/compiler-cli/test/ngtsc:ngtsc                                 PASSED in 4.0s
```

4 つの spec の it の数は 22・28・14・23 で、合わせて 87 件です。4 つの shard がどれも「Ran 87」と出し、1 つの shard で 4 件が pending（`xit` などで止めてあるもの）でした。ほかの章の実行（フィルタに合った件数を shard で分け合う）と違う出方で、この章ではその理由まで確かめていません。

### 直すとしたら

- `core['input']()` や変数経由を見逃す（1 節）：initializer\_functions.ts の 3 つの parse 関数に、要素のアクセスの形を足すか、「@angular/core の initializer API を、見つけられない形で呼んでいる」ことを診断にするかです。後者はテンプレートの型チェックの拡張の診断（extended diagnostics）に近い役割になります。spec は initializer\_functions\_spec.ts の `should not identify an invalid call on a core function through a namespace import`（253）の並びに置けます。
- デコレーターとのあいだの許し方の違い（2・3 節の alias・read）は、b2066d49220 の説明にあるとおり意図した違いです。

## 聞かれそうな質問

**Q. input() は import の別名でも動きますか？**

動きます。`ImportedSymbolsTracker` が import 文の別名の表を持っていて、`import {input as prop}` の `prop` も当たります（DEMO の「別名の import」）。名前空間の `core.input()` も 198 行目で当たります。

**Q. input() の alias に定数を書けないのはなぜですか？**

input\_output\_parse\_options.ts 37 行目が文字列のリテラルだけを許すからです。関数で書く API は 1 ファイルずつのコンパイルでも同じ結果にするため、評価をしない作りになっています（b2066d49220）。

**Q. viewChild() を private のフィールドにしてもよいですか？**

TS の `private` はよく、ES の `#private` はだめです（query\_functions.ts 51〜56 行目。DEMO の NG1053）。input()・model()・output() は private もだめです。

**Q. input() のフィールドは TestBed.overrideComponent で消えませんか？**

今は消えません。shared.ts 961〜1019 行目が、デコレーターの無い input()・model()・output()・クエリのフィールドを ɵsetClassMetadata に Input などのデコレーターの形で残すからです（4c091abba61、#57944 の修正）。

## 読み終えて

- 関数で書く API は、評価せずに構文（3 つの形）と import の表で当たりを付け、最後に型チェッカーで 1 回だけ確かめる
- options は alias だけをリテラルとして読み、クエリの read と descendants も書き方の形だけを許す。デコレーターの側より厳しい
- 3 つの形に当たらない呼び出し（`core['input']()`・変数経由）は、診断なしでただのフィールドになる
- static と private は見つけたあとで断り、クエリだけ TS の private を許す
- ɵsetClassMetadata には、関数で書いたフィールドもデコレーターの形で残る

---

← 前: [@Directive の共通の解析（2）：inputs・outputs・クエリ・入力の変換](05-anx-directive-shared-io.md)  
次: [DirectiveDecoratorHandler の残りと、コンポーネントの小さな部品](07-anx-directive-handler-rest.md) →
