[目次](../README.md) › [コードを書き出す側の読み残し：translator・import の管理・JIT 向けの変換を行で埋める](README.md) › 第 11 回 / 全 12 回

# signal の input・model・output・query を JIT で動かす変換

> transform/jit/src/initializer\_api\_transforms/ の transform.ts・transform\_api.ts・input\_function.ts・model\_function.ts・output\_function.ts・query\_functions.ts：input() や viewChild() で書いたクラスのフィールドに、JIT のためのデコレーター（@Input など）を足す仕組み、それぞれの関数の見分け方と足す引数、@angular/core の名前空間の import の作り方と、ngtsc の jit: true で同じファイルに i0 が 2 つできる穴。

angular/angular · 読了 約 11 分 · 発展 · [サイトで読む（デモが動きます）](https://angular-deep-dive-cyan.vercel.app/chapter/trx-jit-initializer)

---

この章で分かること：`input()`・`model()`・`output()`・`viewChild()` などで書いたフィールドは、JIT（実行時のコンパイル）では見えません。クラスを作る前に「どのフィールドが入力か」を知る手段がないからです。そこで JIT 向けのビルドは、そのフィールドに `@Input` などのデコレーターを**足し**ます。その変換が、どのクラスのどのフィールドを、どの関数で見分け、どんな引数のデコレーターを足すかを行で読み、本物で足した結果と、JIT の読み手が受け取るメタデータを確かめます。ngtsc の `jit: true` では、**同じファイルに `import * as i0` が 2 つできて構文の誤りになる**ことも再現します。

読む対象は packages/compiler-cli/src/ngtsc/transform/jit/src/initializer\_api\_transforms/ の transform.ts・transform\_api.ts・input\_function.ts・model\_function.ts・output\_function.ts・query\_functions.ts と、ngtsc がこれを差し込む core/src/compiler.ts の一部です。`input()` などの呼び出しを見分ける `tryParseSignalInputMapping` などの本体は[signal の input とコンパイラの章](../signals/12-signals-input-compile.md)と [handler の読み残しの signal の API の章](../anx/06-anx-signal-apis.md)で読みました。足したデコレーターを書き下すのは[第 10 回](10-trx-jit-downlevel.md)です。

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
11. **11. signal の input などの JIT 変換**（この章）
12. [12. spec と issue](12-trx-tests-issues.md)

## 1. 変換の入口：ファイルごとに ImportManager を 1 つ

📄 `angular/packages/compiler-cli/src/ngtsc/transform/jit/src/initializer_api_transforms/transform.ts` L23–35 （▶ の行: 24, 30–34）

```ts
23 │ /** Decorators for classes that should be transformed. */
24 ▶ const decoratorsWithInputs = ['Directive', 'Component'];
25 │ 
26 │ /**
27 │  * List of possible property transforms.
28 │  * The first one matched on a class member will apply.
29 │  */
30 ▶ const propertyTransforms: PropertyTransform[] = [
31 ▶   signalInputsTransform,
32 ▶   initializerApiOutputTransform,
33 ▶   queryFunctionsTransforms,
34 ▶   signalModelTransform,
35 │ ];
```

📄 `angular/packages/compiler-cli/src/ngtsc/transform/jit/src/initializer_api_transforms/transform.ts` L49–75 （▶ の行: 49, 52–53, 57, 59, 72）

```ts
49 ▶ export function getInitializerApiJitTransform(
50 │   host: ReflectionHost,
51 │   importTracker: ImportedSymbolsTracker,
52 ▶   isCore: boolean,
53 ▶   shouldTransformClass?: (node: ts.ClassDeclaration) => boolean,
54 │ ): ts.TransformerFactory<ts.SourceFile> {
55 │   return (ctx) => {
56 │     return (sourceFile) => {
57 ▶       const importManager = new ImportManager();
58 │ 
59 ▶       sourceFile = ts.visitNode(
60 │         sourceFile,
61 │         createTransformVisitor(
62 │           ctx,
63 │           host,
64 │           importManager,
65 │           importTracker,
66 │           isCore,
67 │           shouldTransformClass,
68 │         ),
69 │         ts.isSourceFile,
70 │       );
71 │ 
72 ▶       return importManager.transformTsFile(ctx, sourceFile);
73 │     };
74 │   };
75 │ }
```

1. **24 行目：対象は @Directive と @Component のクラスだけ**

   @Injectable のクラスに `input()` を書いても何も足しません（記録の「@Injectable のクラス」）。
2. **30〜35 行目：4 つの変換を順に試し、最初に当たったものだけ**

   1 つのフィールドに 2 つの変換が当たることはありません（`input()` は input の変換だけが見分ける）。
3. **57 行目：ファイルごとに既定の設定の ImportManager**

   `new ImportManager()` は、[第 7 回](07-trx-import-reuse.md)の表のとおり、もとの import を使い回す設定です。72 行目で、足した import をファイルに当てます。

## 2. クラスとフィールドを選ぶ

📄 `angular/packages/compiler-cli/src/ngtsc/transform/jit/src/initializer_api_transforms/transform.ts` L77–110 （▶ の行: 86–87, 91–93, 96–97, 101, 103, 106）

```ts
 77 │ function createTransformVisitor(
 78 │   ctx: ts.TransformationContext,
 79 │   host: ReflectionHost,
 80 │   importManager: ImportManager,
 81 │   importTracker: ImportedSymbolsTracker,
 82 │   isCore: boolean,
 83 │   shouldTransformClass?: (node: ts.ClassDeclaration) => boolean,
 84 │ ): ts.Visitor<ts.Node, ts.Node> {
 85 │   const visitor: ts.Visitor<ts.Node, ts.Node> = (node: ts.Node): ts.Node => {
 86 ▶     if (ts.isClassDeclaration(node) && node.name !== undefined) {
 87 ▶       const originalNode = ts.getOriginalNode(node, ts.isClassDeclaration);
 88 │       // Note: Attempt to detect the `angularDecorator` on the original node of the class.
 89 │       // That is because e.g. Tsickle or other transforms might have transformed the node
 90 │       // already to transform decorators.
 91 ▶       const angularDecorator = host
 92 ▶         .getDecoratorsOfDeclaration(originalNode)
 93 ▶         ?.find((d) => decoratorsWithInputs.some((name) => isAngularDecorator(d, name, isCore)));
 94 │ 
 95 │       if (
 96 ▶         angularDecorator !== undefined &&
 97 ▶         (shouldTransformClass === undefined || shouldTransformClass(node))
 98 │       ) {
 99 │         let hasChanged = false;
100 │ 
101 ▶         const sourceFile = originalNode.getSourceFile();
102 │         const members = node.members.map((memberNode) => {
103 ▶           if (!ts.isPropertyDeclaration(memberNode)) {
104 │             return memberNode;
105 │           }
106 ▶           const member = reflectClassMember(memberNode);
107 │           if (member === null) {
108 │             return memberNode;
109 │           }
110 │ 
```

📄 `angular/packages/compiler-cli/src/ngtsc/transform/jit/src/initializer_api_transforms/transform.ts` L111–149 （▶ の行: 112–113, 124–126, 133–134, 146）

```ts
111 │           // Find the first matching transform and update the class member.
112 ▶           for (const transform of propertyTransforms) {
113 ▶             const newNode = transform(
114 │               {...member, node: memberNode},
115 │               sourceFile,
116 │               host,
117 │               ctx.factory,
118 │               importTracker,
119 │               importManager,
120 │               angularDecorator,
121 │               isCore,
122 │             );
123 │ 
124 ▶             if (newNode !== member.node) {
125 ▶               hasChanged = true;
126 ▶               return newNode;
127 │             }
128 │           }
129 │ 
130 │           return memberNode;
131 │         });
132 │ 
133 ▶         if (hasChanged) {
134 ▶           return ctx.factory.updateClassDeclaration(
135 │             node,
136 │             node.modifiers,
137 │             node.name,
138 │             node.typeParameters,
139 │             node.heritageClauses,
140 │             members,
141 │           );
142 │         }
143 │       }
144 │     }
145 │ 
146 ▶     return ts.visitEachChild(node, visitor, ctx);
147 │   };
148 │   return visitor;
149 │ }
```

1. **87・92 行目：デコレーターは「元のノード」で探す**

   88〜90 行目のコメントのとおり、tsickle などの前の変換がデコレーターを書き換えていても、元のノードのデコレーターで判定します。
2. **101 行目：ファイルも元のノードから取る**

   前の変換で作り直されたクラスは `getSourceFile()` が undefined になり、import を足すところで落ちていました（e2259c7b093）。この「元のファイル」が 3 節の `addImport` の `requestedFile` になります。
3. **103・106 行目：プロパティの宣言だけ**

   `reflectClassMember` で名前とアクセスの種類と初期値を取り、変換に渡します。
4. **124 行目：返ったノードが違えば「変えた」**

   変換は当たらなければ受け取ったノードをそのまま返す約束です（各変換の `return member.node`）。

## 3. デコレーターの参照を作る：createSyntheticAngularCoreDecoratorAccess

📄 `angular/packages/compiler-cli/src/ngtsc/transform/jit/src/initializer_api_transforms/transform_api.ts` L15–25 （▶ の行: 16–17, 22–23）

```ts
15 │ /** Function that can be used to transform class properties. */
16 ▶ export type PropertyTransform = (
17 ▶   member: Pick<ClassMember, 'name' | 'accessLevel' | 'value'> & {node: ts.PropertyDeclaration},
18 │   sourceFile: ts.SourceFile,
19 │   host: ReflectionHost,
20 │   factory: ts.NodeFactory,
21 │   importTracker: ImportedSymbolsTracker,
22 ▶   importManager: ImportManager,
23 ▶   classDecorator: Decorator,
24 │   isCore: boolean,
25 │ ) => ts.PropertyDeclaration;
```

📄 `angular/packages/compiler-cli/src/ngtsc/transform/jit/src/initializer_api_transforms/transform_api.ts` L27–60 （▶ の行: 40–42, 45–48, 53, 59）

```ts
27 │ /**
28 │  * Creates an import and access for a given Angular core import while
29 │  * ensuring the decorator symbol access can be traced back to an Angular core
30 │  * import in order to make the synthetic decorator compatible with the JIT
31 │  * decorator downlevel transform.
32 │  */
33 │ export function createSyntheticAngularCoreDecoratorAccess(
34 │   factory: ts.NodeFactory,
35 │   importManager: ImportManager,
36 │   ngClassDecorator: Decorator,
37 │   sourceFile: ts.SourceFile,
38 │   decoratorName: string,
39 │ ): ts.PropertyAccessExpression {
40 ▶   const classDecoratorIdentifier = ts.isIdentifier(ngClassDecorator.identifier)
41 ▶     ? ngClassDecorator.identifier
42 ▶     : ngClassDecorator.identifier.expression;
43 │ 
44 │   return factory.createPropertyAccessExpression(
45 ▶     importManager.addImport({
46 ▶       exportModuleSpecifier: '@angular/core',
47 ▶       exportSymbolName: null,
48 ▶       requestedFile: sourceFile,
49 │     }),
50 │     // The synthetic identifier may be checked later by the downlevel decorators
51 │     // transform to resolve to an Angular import using `getSymbolAtLocation`. We trick
52 │     // the transform to think it's not synthetic and comes from Angular core.
53 ▶     ts.setOriginalNode(factory.createIdentifier(decoratorName), classDecoratorIdentifier),
54 │   );
55 │ }
56 │ 
57 │ /** Casts the given expression as `any`. */
58 │ export function castAsAny(factory: ts.NodeFactory, expr: ts.Expression): ts.Expression {
59 ▶   return factory.createAsExpression(expr, factory.createKeywordTypeNode(ts.SyntaxKind.AnyKeyword));
60 │ }
```

1. **45〜49 行目：@angular/core の名前空間を頼む**

   記号（`Input`）ではなく名前空間（`exportSymbolName: null`）を頼むので、ソースに `import {input}` があっても使い回せず、新しい `import * as i0` が足されます（第 7 回の 2 節の 126 行目）。ソースに `import * as core` があれば、それを使い回して `core.Input` になります（記録の「import \* as core」）。
2. **53 行目：足した識別子の「元のノード」を、クラスのデコレーターの識別子にする**

   `i0.Input` の `Input` は新しく作った識別子で、型チェッカーは何も知りません。50〜52 行目のコメントのとおり、元のノードを `@Component` の識別子にして、続く書き下し（[第 10 回](10-trx-jit-downlevel.md)の 18〜20 行目の判定）に「@angular/core から来た」と思わせます。
3. **58〜60 行目：as any**

   `isSignal` は公開の型に無い欄なので、この変換を「前処理」として使ったとき型チェックで落ちないよう、引数を `any` にします。

## 4. input・model・output・query

### input と model

📄 `angular/packages/compiler-cli/src/ngtsc/transform/jit/src/initializer_api_transforms/input_function.ts` L31–63 （▶ の行: 42–45, 47, 50–51, 55–58, 62）

```ts
31 │ export const signalInputsTransform: PropertyTransform = (
32 │   member,
33 │   sourceFile,
34 │   host,
35 │   factory,
36 │   importTracker,
37 │   importManager,
38 │   classDecorator,
39 │   isCore,
40 │ ) => {
41 │   // If the field already is decorated, we handle this gracefully and skip it.
42 ▶   if (
43 ▶     host
44 ▶       .getDecoratorsOfDeclaration(member.node)
45 ▶       ?.some((d) => isAngularDecorator(d, 'Input', isCore))
46 │   ) {
47 ▶     return member.node;
48 │   }
49 │ 
50 ▶   const inputMapping = tryParseSignalInputMapping(member, host, importTracker);
51 ▶   if (inputMapping === null) {
52 │     return member.node;
53 │   }
54 │ 
55 ▶   const fields: Record<keyof Required<core.Input>, ts.Expression> = {
56 ▶     'isSignal': factory.createTrue(),
57 ▶     'alias': factory.createStringLiteral(inputMapping.bindingPropertyName),
58 ▶     'required': inputMapping.required ? factory.createTrue() : factory.createFalse(),
59 │     // For signal inputs, transforms are captured by the input signal. The runtime will
60 │     // determine whether a transform needs to be run via the input signal, so the `transform`
61 │     // option is always `undefined`.
62 ▶     'transform': factory.createIdentifier('undefined'),
63 │   };
```

📄 `angular/packages/compiler-cli/src/ngtsc/transform/jit/src/initializer_api_transforms/input_function.ts` L65–99 （▶ の行: 65, 72, 79, 82–83, 91, 93–94）

```ts
65 ▶   const newDecorator = factory.createDecorator(
66 │     factory.createCallExpression(
67 │       createSyntheticAngularCoreDecoratorAccess(
68 │         factory,
69 │         importManager,
70 │         classDecorator,
71 │         sourceFile,
72 ▶         'Input',
73 │       ),
74 │       undefined,
75 │       [
76 │         // Cast to `any` because `isSignal` will be private, and in case this
77 │         // transform is used directly as a pre-compilation step, the decorator should
78 │         // not fail. It is already validated now due to us parsing the input metadata.
79 ▶         castAsAny(
80 │           factory,
81 │           factory.createObjectLiteralExpression(
82 ▶             Object.entries(fields).map(([name, value]) =>
83 ▶               factory.createPropertyAssignment(name, value),
84 │             ),
85 │           ),
86 │         ),
87 │       ],
88 │     ),
89 │   );
90 │ 
91 ▶   return factory.updatePropertyDeclaration(
92 │     member.node,
93 ▶     [newDecorator, ...(member.node.modifiers ?? [])],
94 ▶     member.name,
95 │     member.node.questionToken,
96 │     member.node.type,
97 │     member.node.initializer,
98 │   );
99 │ };
```

1. **42〜48 行目：すでに @Input があれば何もしない**

   `@Input() name = input('a')` は AOT では誤り（記録と同じ入力を ngtsc に通すと NG1050「Using @Input with a signal input is not allowed.」）ですが、ここでは黙って飛ばし、もとの `@Input()` がそのまま書き下されます（記録の「すでに @Input がある」で `propMetadata` が `@Input {}`）。
2. **50 行目：input() の呼び出しかを確かめる**

   `tryParseSignalInputMapping` は AOT の解析と同じ関数で、@angular/core の `input`（名前空間の `core.input` も）か、alias と required を読みます。
3. **55〜63 行目：足す引数**

   `isSignal: true`・公開の名前・required・`transform: undefined` の 4 つです。59〜61 行目のコメントのとおり、変換関数は実行時に input の signal が自分で持つので、デコレーターには渡しません。記録の `disabled = input(false, {alias: 'off', transform: booleanAttribute})` も `transform: undefined` でした。
4. **93〜94 行目：デコレーターを先頭に足して、プロパティを作り直す**

   94 行目は名前に `member.name`（**文字列**）を渡します。文字列から作った識別子は元のファイルを持たないので、あとに走る debugName の変換が名前を読めず、`jit: true` の input には debugName が付きません（[第 9 回](09-trx-signal-debug-name.md)の 4 節）。model と output と query は `member.node.name` です。

📄 `angular/packages/compiler-cli/src/ngtsc/transform/jit/src/initializer_api_transforms/model_function.ts` L21–58 （▶ の行: 31–33, 39, 45, 47–48, 51, 55–56）

```ts
21 │ export const signalModelTransform: PropertyTransform = (
22 │   member,
23 │   sourceFile,
24 │   host,
25 │   factory,
26 │   importTracker,
27 │   importManager,
28 │   classDecorator,
29 │   isCore,
30 │ ) => {
31 ▶   if (
32 ▶     host.getDecoratorsOfDeclaration(member.node)?.some((d) => {
33 ▶       return isAngularDecorator(d, 'Input', isCore) || isAngularDecorator(d, 'Output', isCore);
34 │     })
35 │   ) {
36 │     return member.node;
37 │   }
38 │ 
39 ▶   const modelMapping = tryParseSignalModelMapping(member, host, importTracker);
40 │ 
41 │   if (modelMapping === null) {
42 │     return member.node;
43 │   }
44 │ 
45 ▶   const inputConfig = factory.createObjectLiteralExpression([
46 │     factory.createPropertyAssignment(
47 ▶       'isSignal',
48 ▶       modelMapping.input.isSignal ? factory.createTrue() : factory.createFalse(),
49 │     ),
50 │     factory.createPropertyAssignment(
51 ▶       'alias',
52 │       factory.createStringLiteral(modelMapping.input.bindingPropertyName),
53 │     ),
54 │     factory.createPropertyAssignment(
55 ▶       'required',
56 ▶       modelMapping.input.required ? factory.createTrue() : factory.createFalse(),
57 │     ),
58 │   ]);
```

📄 `angular/packages/compiler-cli/src/ngtsc/transform/jit/src/initializer_api_transforms/model_function.ts` L60–92 （▶ の行: 60–61, 65, 75–77, 86–87）

```ts
60 ▶   const inputDecorator = createDecorator(
61 ▶     'Input',
62 │     // Config is cast to `any` because `isSignal` will be private, and in case this
63 │     // transform is used directly as a pre-compilation step, the decorator should
64 │     // not fail. It is already validated now due to us parsing the input metadata.
65 ▶     factory.createAsExpression(
66 │       inputConfig,
67 │       factory.createKeywordTypeNode(ts.SyntaxKind.AnyKeyword),
68 │     ),
69 │     classDecorator,
70 │     factory,
71 │     sourceFile,
72 │     importManager,
73 │   );
74 │ 
75 ▶   const outputDecorator = createDecorator(
76 ▶     'Output',
77 ▶     factory.createStringLiteral(modelMapping.output.bindingPropertyName),
78 │     classDecorator,
79 │     factory,
80 │     sourceFile,
81 │     importManager,
82 │   );
83 │ 
84 │   return factory.updatePropertyDeclaration(
85 │     member.node,
86 ▶     [inputDecorator, outputDecorator, ...(member.node.modifiers ?? [])],
87 ▶     member.node.name,
88 │     member.node.questionToken,
89 │     member.node.type,
90 │     member.node.initializer,
91 │   );
92 │ };
```

📄 `angular/packages/compiler-cli/src/ngtsc/transform/jit/src/initializer_api_transforms/model_function.ts` L94–111 （▶ の行: 102, 110）

```ts
 94 │ function createDecorator(
 95 │   name: string,
 96 │   config: ts.Expression,
 97 │   classDecorator: Decorator,
 98 │   factory: ts.NodeFactory,
 99 │   sourceFile: ts.SourceFile,
100 │   importManager: ImportManager,
101 │ ): ts.Decorator {
102 ▶   const callTarget = createSyntheticAngularCoreDecoratorAccess(
103 │     factory,
104 │     importManager,
105 │     classDecorator,
106 │     sourceFile,
107 │     name,
108 │   );
109 │ 
110 ▶   return factory.createDecorator(factory.createCallExpression(callTarget, undefined, [config]));
111 │ }
```

model は「入力と、名前に Change を付けた出力」の組です。31〜37 行目は @Input か @Output のどちらかがあれば飛ばし、45〜58 行目の入力の設定には input と違って `transform` の欄がありません。77 行目の出力の名前は `tryParseSignalModelMapping` が作った `valueChange` の形で、記録でも `@Output("valueChange")`・alias の `on` なら `"onChange"` でした。

> [!NOTE]
> **ポイント**
>
> 新しい本家の 48b7e2ec868 は input の 94 行目を `member.node.name` にし、59〜62 行目の `transform` の欄を消して、model と揃えました（`Record<Exclude<keyof core.Input, 'transform'>, …>`）。

### output と query

📄 `angular/packages/compiler-cli/src/ngtsc/transform/jit/src/initializer_api_transforms/output_function.ts` L33–68 （▶ の行: 34, 37, 42, 47, 49, 54, 57, 64）

```ts
33 │   // If the field already is decorated, we handle this gracefully and skip it.
34 ▶   if (
35 │     host
36 │       .getDecoratorsOfDeclaration(member.node)
37 ▶       ?.some((d) => isAngularDecorator(d, 'Output', isCore))
38 │   ) {
39 │     return member.node;
40 │   }
41 │ 
42 ▶   const output = tryParseInitializerBasedOutput(member, host, importTracker);
43 │   if (output === null) {
44 │     return member.node;
45 │   }
46 │ 
47 ▶   const newDecorator = factory.createDecorator(
48 │     factory.createCallExpression(
49 ▶       createSyntheticAngularCoreDecoratorAccess(
50 │         factory,
51 │         importManager,
52 │         classDecorator,
53 │         sourceFile,
54 ▶         'Output',
55 │       ),
56 │       undefined,
57 ▶       [factory.createStringLiteral(output.metadata.bindingPropertyName)],
58 │     ),
59 │   );
60 │ 
61 │   return factory.updatePropertyDeclaration(
62 │     member.node,
63 │     [newDecorator, ...(member.node.modifiers ?? [])],
64 ▶     member.node.name,
65 │     member.node.questionToken,
66 │     member.node.type,
67 │     member.node.initializer,
68 │   );
```

42 行目の `tryParseInitializerBasedOutput` は `output()` と `outputFromObservable()` の両方を見分けます。57 行目、足す引数は公開の名前だけです（記録の `@Output("close")`）。

📄 `angular/packages/compiler-cli/src/ngtsc/transform/jit/src/initializer_api_transforms/query_functions.ts` L22–29 （▶ の行: 23–24, 27）

```ts
22 │ /** Maps a query function to its decorator. */
23 ▶ const queryFunctionToDecorator: Record<QueryFunctionName, string> = {
24 ▶   'viewChild': 'ViewChild',
25 │   'viewChildren': 'ViewChildren',
26 │   'contentChild': 'ContentChild',
27 ▶   'contentChildren': 'ContentChildren',
28 │ };
29 │ 
```

📄 `angular/packages/compiler-cli/src/ngtsc/transform/jit/src/initializer_api_transforms/query_functions.ts` L41–64 （▶ の行: 51, 54–57, 60–61）

```ts
41 │ export const queryFunctionsTransforms: PropertyTransform = (
42 │   member,
43 │   sourceFile,
44 │   host,
45 │   factory,
46 │   importTracker,
47 │   importManager,
48 │   classDecorator,
49 │   isCore,
50 │ ) => {
51 ▶   const decorators = host.getDecoratorsOfDeclaration(member.node);
52 │ 
53 │   // If the field already is decorated, we handle this gracefully and skip it.
54 ▶   const queryDecorators =
55 ▶     decorators && getAngularDecorators(decorators, queryDecoratorNames, isCore);
56 ▶   if (queryDecorators !== null && queryDecorators.length > 0) {
57 ▶     return member.node;
58 │   }
59 │ 
60 ▶   const queryDefinition = tryParseSignalQueryFromInitializer(member, host, importTracker);
61 ▶   if (queryDefinition === null) {
62 │     return member.node;
63 │   }
64 │ 
```

📄 `angular/packages/compiler-cli/src/ngtsc/transform/jit/src/initializer_api_transforms/query_functions.ts` L65–101 （▶ の行: 65, 73, 76–77, 79, 85–86, 95, 97）

```ts
 65 ▶   const callArgs = queryDefinition.call.arguments;
 66 │   const newDecorator = factory.createDecorator(
 67 │     factory.createCallExpression(
 68 │       createSyntheticAngularCoreDecoratorAccess(
 69 │         factory,
 70 │         importManager,
 71 │         classDecorator,
 72 │         sourceFile,
 73 ▶         queryFunctionToDecorator[queryDefinition.name],
 74 │       ),
 75 │       undefined,
 76 ▶       // All positional arguments of the query functions can be mostly re-used as is
 77 ▶       // for the decorator. i.e. predicate is always first argument. Options are second.
 78 │       [
 79 ▶         queryDefinition.call.arguments[0],
 80 │         // Note: Casting as `any` because `isSignal` is not publicly exposed and this
 81 │         // transform might pre-transform TS sources.
 82 │         castAsAny(
 83 │           factory,
 84 │           factory.createObjectLiteralExpression([
 85 ▶             ...(callArgs.length > 1 ? [factory.createSpreadAssignment(callArgs[1])] : []),
 86 ▶             factory.createPropertyAssignment('isSignal', factory.createTrue()),
 87 │           ]),
 88 │         ),
 89 │       ],
 90 │     ),
 91 │   );
 92 │ 
 93 │   return factory.updatePropertyDeclaration(
 94 │     member.node,
 95 ▶     [newDecorator, ...(member.node.modifiers ?? [])],
 96 │     member.node.name,
 97 ▶     member.node.questionToken,
 98 │     member.node.type,
 99 │     member.node.initializer,
100 │   );
101 │ };
```

1. **23〜28 行目：キーを文字列で書く**

   Closure Compiler がオブジェクトのキーを縮めると、`queryDefinition.name`（文字列）で引けなくなるためです（ea782786356）。
2. **79 行目：1 番目の引数（探すもの）はそのまま**

   文字列の参照名でも、クラスでも、そのノードをデコレーターの引数に使います。
3. **85〜86 行目：2 番目の引数を展開して isSignal を足す**

   `{ ...{read: ElementRef}, isSignal: true }` の形です（記録の `req`）。`viewChild.required` の required は渡しません。記録の `propMetadata` では、`ViewChild` のデコレーターが `first: true`・`descendants: true` などの既定値を足しました。

## 5. ngtsc の jit: true と、2 つ目の i0

📄 `angular/packages/compiler-cli/src/ngtsc/core/src/compiler.ts` L854–884 （▶ の行: 856, 863, 866, 868, 871, 873–874, 879, 882）

```ts
854 │     // If there are JIT declarations, wire up the JIT transform and efficiently
855 │     // run it against the target declarations.
856 ▶     if (compilation.supportJitMode && compilation.jitDeclarationRegistry.jitDeclarations.size > 0) {
857 │       const {jitDeclarations} = compilation.jitDeclarationRegistry;
858 │       const jitDeclarationsArray = Array.from(jitDeclarations);
859 │       const jitDeclarationOriginalNodes = new Set(
860 │         jitDeclarationsArray.map((d) => ts.getOriginalNode(d)),
861 │       );
862 │       const sourceFilesWithJit = new Set(
863 ▶         jitDeclarationsArray.map((d) => d.getSourceFile().fileName),
864 │       );
865 │ 
866 ▶       before.push((ctx) => {
867 │         const reflectionHost = new TypeScriptReflectionHost(this.inputProgram.getTypeChecker());
868 ▶         const jitTransform = angularJitApplicationTransform(
869 │           this.inputProgram,
870 │           compilation.isCore,
871 ▶           (node) => {
872 │             // Class may be synthetic at this point due to Ivy transform.
873 ▶             node = ts.getOriginalNode(node, ts.isClassDeclaration);
874 ▶             return reflectionHost.isClass(node) && jitDeclarationOriginalNodes.has(node);
875 │           },
876 │         )(ctx);
877 │ 
878 │         return (sourceFile: ts.SourceFile) => {
879 ▶           if (!sourceFilesWithJit.has(sourceFile.fileName)) {
880 │             return sourceFile;
881 │           }
882 ▶           return jitTransform(sourceFile);
883 │         };
884 │       });
```

ngtsc は、`jit: true` のクラスがあるファイル（862〜864 行目）にだけ、[第 10 回](10-trx-jit-downlevel.md)の `angularJitApplicationTransform` を当てます。873 行目のとおり、このとき木はすでに Ivy の変換を通っています（prepareEmit の並びで、Ivy の変換・alias・default import の次）。

> [!WARNING]
> **ハマりどころ**
>
> 同じファイルに普通の（AOT の）クラスがあると、Ivy の変換が先に `import * as i0 from "@angular/core"` を足します。続く JIT の変換は 1 節の 57 行目で**別の**`ImportManager` を作り、2 節の 101 行目の**元の**ファイル（Ivy の変換が足した import を含まない）に名前空間を頼むので、[第 7 回](07-trx-import-reuse.md)の 2 節（もとの import を探す）も 3 節の後半（名前が空いているか）も `i0` を「空いている」と判断し、2 つ目の `import * as i0` を足します。記録の「jit: true のコンポーネントと普通のクラスが同じファイル」では、書き出した .js を `node --check` にかけると `SyntaxError: Identifier 'i0' has already been declared` になりました。test/ngtsc/ngtsc\_spec.ts の 925 行目の it はまさにこの組み合わせ（`jit: true` のコンポーネントと普通のコンポーネント）ですが、`propDecorators` の文字列が含まれるかしか見ていません。

## 6. デモ：足されたデコレーター

> **🧪 記録：@angular/compiler-cli 22.2.7 の initializer API の JIT 変換**
>
> 記録のスクリプト rec-ch11.mjs が、npm の `@angular/compiler-cli/private/testing` が export する `getInitializerApiJitTransform` を `ts.transform` で当てて印字し（書き下しの前）、次に `constructorParametersDownlevelTransform`（initializer の変換 → 書き下し）で emit した .js を Node で読み込んで、@angular/core の `ɵReflectionCapabilities.propMetadata()` に聞きました。最後の組は `NgtscProgram` の emit です。22.2.7 の bundle のこの変換は、8576f161ae4 のソースと同じ処理でした。
>
> input\_function.ts の 55〜63 行目。transform は常に undefined（実行時は input の signal が自分の transform を持つ）。
>
> ▶ [このデモはサイトで動かせます](https://angular-deep-dive-cyan.vercel.app/chapter/trx-jit-initializer)

📄 `記録のスクリプト rec-ch11.mjs`

```js
// 第 11 回の記録：
// (1) npm の @angular/compiler-cli/private/testing が export する getInitializerApiJitTransform を ts.transform で当て、
//     デコレーターが足された TypeScript を印字する（書き下しの前）。
// (2) constructorParametersDownlevelTransform（initializer の変換 → デコレーターの書き下し）で emit した .js。
// (3) その .js を Node で読み込み、@angular/core の ɵReflectionCapabilities.propMetadata() で JIT が読むメタデータを見る。
// (4) ngtsc で jit: true のクラスと普通のクラスを同じファイルに書いたときの .js と、node --check の結果。
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { ts, cli, tsEmit, ngtscEmit, makeDir, writeFiles, removeDir, tsOptions, writeData, SITE, readSelf } from './lib.mjs';

const req = createRequire(path.resolve(path.dirname(new URL(import.meta.url).pathname), '../_pkg/package.json'));
const testing = await import(pathToFileURL(req.resolve('@angular/compiler-cli/private/testing')).href);
const { getInitializerApiJitTransform, TypeScriptReflectionHost, ImportedSymbolsTracker } = testing;

function initializerOnly(source) {
  const dir = makeDir();
  try {
    writeFiles(dir, { 'demo.ts': source });
    const options = tsOptions(dir);
    const program = ts.createProgram([path.join(dir, 'demo.ts')], options, ts.createCompilerHost(options));
    const sf = program.getSourceFile(path.join(dir, 'demo.ts'));
    const host = new TypeScriptReflectionHost(program.getTypeChecker());
    const res = ts.transform(sf, [getInitializerApiJitTransform(host, new ImportedSymbolsTracker(), /* isCore */ false)]);
    const text = ts.createPrinter().printFile(res.transformed[0]);
    res.dispose();
    return text;
  } finally {
    removeDir(dir);
  }
}

async function propMetadata(js, cls) {
  const dir = makeDir();
  try {
    fs.writeFileSync(path.join(dir, 'demo.mjs'), js.replace(/from '(\.\/[^']+)'/g, "from '$1.mjs'"));
    fs.writeFileSync(path.join(dir, 'core.mjs'), "export * from '@angular/core';\n");
    const { ɵReflectionCapabilities } = await import(pathToFileURL(path.join(dir, 'core.mjs')).href);
    const mod = await import(pathToFileURL(path.join(dir, 'demo.mjs')).href);
    const meta = new ɵReflectionCapabilities().propMetadata(mod[cls]);
    const lines = [];
    for (const [k, list] of Object.entries(meta)) {
      for (const m of list) {
        const { ngMetadataName, ...rest } = m;
        lines.push(`${k}: @${ngMetadataName} ${JSON.stringify(rest, (key, v) => (typeof v === 'function' ? `[function ${v.name}]` : v === undefined ? '(undefined)' : v))}`);
      }
    }
    return lines.join('\n') || '（なし）';
  } finally {
    removeDir(dir);
  }
}

const S = [];
async function add(group, key, label, source, note, cls = 'Demo') {
  const full = tsEmit({ 'demo.ts': source }, (program) => [cli.constructorParametersDownlevelTransform(program)]);
  const js = full.out.get('demo.js');
  S.push({ group, key, label, note, blocks: [
    { title: '入力 demo.ts', text: source, start: 1 },
    { title: 'initializer の変換だけを当てた TypeScript（印字）', text: initializerOnly(source) },
    { title: 'JIT の変換を両方当てて書き出した demo.js', text: js },
    { title: 'Node で読み込んで ɵReflectionCapabilities.propMetadata() に聞いた結果', text: await propMetadata(js, cls) },
  ] });
}

await add('input・model', 'input', 'input()・input.required()・alias と transform', `import {Component, input, booleanAttribute} from '@angular/core';

@Component({selector: 'app-demo', template: ''})
export class Demo {
  name = input('a');
  id = input.required<number>();
  disabled = input(false, {alias: 'off', transform: booleanAttribute});
}
`, 'input_function.ts の 55〜63 行目。transform は常に undefined（実行時は input の signal が自分の transform を持つ）。');
await add('input・model', 'model', 'model()・model.required()', `import {Component, model} from '@angular/core';

@Component({selector: 'app-demo', template: ''})
export class Demo {
  value = model(0);
  checked = model.required<boolean>({alias: 'on'});
}
`, 'model_function.ts。@Input と、名前に Change を付けた @Output の 2 つを足す。');
await add('output・query', 'output', 'output()・outputFromObservable()', `import {Component, output} from '@angular/core';
import {outputFromObservable} from '@angular/core/rxjs-interop';
import {Subject} from 'rxjs';

@Component({selector: 'app-demo', template: ''})
export class Demo {
  saved = output<string>();
  closed = output<void>({alias: 'close'});
  ticks = outputFromObservable(new Subject<number>());
}
`, 'output_function.ts。@Output の引数は公開の名前だけ。');
await add('output・query', 'queries', 'viewChild・viewChild.required・contentChildren', `import {Component, ElementRef, viewChild, viewChildren, contentChild, contentChildren} from '@angular/core';

@Component({selector: 'app-demo', template: '<p #ref></p>'})
export class Demo {
  ref = viewChild('ref');
  req = viewChild.required('ref', {read: ElementRef});
  all = viewChildren('ref');
  one = contentChild('item');
  items = contentChildren('item', {descendants: true});
}
`, 'query_functions.ts の 65〜90 行目。1 番目の引数をそのまま、2 番目はオブジェクトに展開して isSignal: true を足す。required は渡さない。');

await add('足さない', 'decorated', 'すでに @Input がある', `import {Component, Input, input} from '@angular/core';

@Component({selector: 'app-demo', template: ''})
export class Demo {
  @Input() name = input('a');
}
`, 'input_function.ts の 42〜48 行目。すでに @Input があれば手を付けない（AOT ではこの書き方は誤り）。');
await add('足さない', 'injectable', '@Injectable のクラス', `import {Injectable, input} from '@angular/core';

@Injectable()
export class Demo {
  name = input('a');
}
`, 'transform.ts の 24 行目。対象は @Directive と @Component だけ。');
await add('import', 'ns', 'import * as core（名前空間を使い回す）', `import * as core from '@angular/core';

@core.Component({selector: 'app-demo', template: ''})
export class Demo {
  name = core.input('a');
}
`, 'transform_api.ts の 45〜49 行目は名前空間を頼む。第 7 回の 2 節の 83〜91 行目で、もとの core を使い回す。');
await add('import', 'i0taken', 'ファイルに i0 という名前がある', `import {Component, input} from '@angular/core';

const i0 = 'taken';

@Component({selector: 'app-demo', template: ''})
export class Demo {
  name = input(i0);
}
`, '第 7 回の 3 節の後半。新しい名前空間の import は i0_1 になる。');

// ngtsc で jit: true と普通のクラスが同じファイルにあるとき
const mixedSrc = `import {Component, Injectable, input} from '@angular/core';

@Injectable({providedIn: 'root'})
export class Svc {}

@Component({selector: 'app-demo', template: '', jit: true})
export class Demo {
  name = input('a');
}
`;
const mixed = ngtscEmit({ 'demo.ts': mixedSrc });
let check;
{
  const dir = makeDir();
  try {
    fs.writeFileSync(path.join(dir, 'demo.mjs'), mixed.out.get('demo.js'));
    try {
      execFileSync(process.execPath, ['--check', path.join(dir, 'demo.mjs')], { stdio: 'pipe' });
      check = 'node --check demo.mjs: 構文の誤りなし';
    } catch (e) {
      check = 'node --check demo.mjs:\n' + String(e.stderr).split(dir).join('<work>').split('\n').filter((l) => l.trim()).slice(0, 6).join('\n');
    }
  } finally {
    removeDir(dir);
  }
}
S.push({ group: 'ngtsc の jit: true', key: 'mixed', label: 'jit: true のコンポーネントと普通のクラスが同じファイル', note: 'NgtscProgram の emit。Ivy の変換が Svc のために import * as i0 を足し、続く JIT の変換（別の ImportManager）も i0 を足す。どちらも元のファイルの識別子だけを見るので同じ名前になる（第 7 回の 5 節）。', blocks: [
  { title: '入力 demo.ts', text: mixedSrc, start: 1 },
  { title: '書き出された demo.js', text: mixed.out.get('demo.js') },
  { title: '構文の確かめ', text: check },
] });
const jitOnlySrc = `import {Component, input} from '@angular/core';

@Component({selector: 'app-demo', template: '', jit: true})
export class Demo {
  name = input('a');
}
`;
const jitOnly = ngtscEmit({ 'demo.ts': jitOnlySrc });
S.push({ group: 'ngtsc の jit: true', key: 'jitOnly', label: '比べる：jit: true のクラスだけ', note: 'Ivy の変換は何も足さないので、i0 は JIT の変換の 1 つだけ。', blocks: [
  { title: '入力 demo.ts', text: jitOnlySrc, start: 1 },
  { title: '書き出された demo.js', text: jitOnly.out.get('demo.js') },
] });

writeData(`${SITE}/trx-jit-initializer.data.ts`, '第 11 回の記録（手元の記録のスクリプト rec-ch11.mjs と共通部分 lib.mjs を走らせた出力）', {
  SCENES: S,
  RECORD_SCRIPT: readSelf(new URL(import.meta.url).pathname),
});
for (const s of S) console.log('=== ' + s.key + '\n' + s.blocks.slice(1).map((b) => '# ' + b.title + '\n' + b.text.split('\n').filter((l) => !/__decorate = |var c = |Reflect\.decorate|else for|return c > 3/.test(l)).join('\n')).join('\n'));

```

## テストと直し方

- spec は transform/jit/test/initializer\_api\_transforms\_spec.ts（20 の it）と signal\_queries\_metadata\_transform\_spec.ts（8 の it）です。どちらも `getInitializerApiJitTransform` だけを当てて、足されたデコレーターの文字列を比べます。`jit: true` と Ivy の変換の組み合わせは test/ngtsc/ngtsc\_spec.ts の 925 行目だけです。

📄 `ターミナル（8576f161ae4 の作業木で実行）`

```
cd <作業木>
pnpm bazel test //packages/compiler-cli/src/ngtsc/transform/jit/test:test \
  --nocache_test_results --test_output=all
```

📄 `出力（抜粋）`

```
==================== Test output for //packages/compiler-cli/src/ngtsc/transform/jit/test:test:
57 specs, 0 failures
//packages/compiler-cli/src/ngtsc/transform/jit/test:test                PASSED in 1.7s
（initializer_api_transforms_spec.ts の 20・signal_queries_metadata_transform_spec.ts の 8・
  downlevel_decorators_transform_spec.ts の 29 を合わせた数。2026-12-04 に実行）
```

1. **2 つ目の i0 なら**

   JIT の変換が、Ivy の変換と同じ `ImportManager` を受け取れないので（別々の変換の工場）、1 節の 57 行目で作る `ImportManager` に、`generateUniqueIdentifier` を「変換の途中のファイルの import の名前も見る」ものに差し替える形が考えられます（`ImportManagerConfig` は差し替えを受け付ける。第 7 回の 3 節の後半）。spec は test/ngtsc/ngtsc\_spec.ts の 925 行目の it に「`import * as i0` が 1 つ」の期待を足します。作業木でその 1 行だけを足して走らせると、今のソースでは落ちました（下）。

   📄 `作業木で足した期待（ngtsc_spec.ts の 957 行目の後ろ）と結果`

   ```
         expect(env.getContents('test.js')).not.toContain('NonJitComponent.propDecorators');
   +     expect(env.getContents('test.js').match(/import \* as i0 /g)?.length).toBe(1);

   pnpm bazel test //packages/compiler-cli/test/ngtsc:ngtsc --nocache_test_results --test_output=all \
     "--test_arg=--filter=should run JIT transform for components marked as"

       Expected 2 to be 1.
   Ran 1 of 6751 specs
   1 spec, 1 failure        ← 4 つのファイルシステムのどれでも
   //packages/compiler-cli/test/ngtsc:ngtsc                                 FAILED
   ```
2. **jit: true の input の debugName なら**

   94 行目を `member.node.name` にします（48b7e2ec868 と同じ）。

## 聞かれそうな質問

**Q. JIT ではなぜ input() にデコレーターを足す必要があるのですか。**

JIT のコンパイラはクラスを作る前にメタデータ（`propDecorators` など）から入力を集めます。`input()` はインスタンスを作らないと見えないので、静的な印としてデコレーターを足します（input\_function.ts の関数の上のコメントと、[第 10 回](10-trx-jit-downlevel.md)で引用した jit/src/index.ts:32〜36）。

**Q. 足した @Input の transform が undefined なのはなぜですか。**

変換関数は input の signal 自身が持っていて、実行時にそちらが使われるからです（59〜62 行目）。

**Q. import {input} があるのに import \* as i0 が足されるのはなぜですか。**

transform\_api.ts の 45〜49 行目が名前空間を頼み、名前つきの import は名前空間の頼みに使い回せないからです（第 7 回の 2 節）。`import * as core` なら使い回します。

**Q. model() には何が足されますか。**

`@Input({isSignal: true, alias, required})` と `@Output("名前Change")` の 2 つです（model\_function.ts:60〜91）。

**Q. viewChild.required の「required」は JIT のメタデータに入りますか。**

入りません。85〜86 行目は 2 番目の引数と `isSignal` だけを渡します。

## 読み終えて

- @Directive・@Component のクラスのプロパティだけを見て、4 つの変換の最初に当たったものがデコレーターを足します。
- デコレーターは @angular/core の名前空間から参照し、元のノードの付け替えで書き下しに「Angular のもの」と思わせます。
- input の名前は文字列で作り直されるので、`jit: true` では debugName が付きません（本家で直った）。
- ngtsc の `jit: true` と普通のクラスが同じファイルにあると、2 つの `ImportManager` が同じ `i0` を足し、.js が構文の誤りになります。

---

← 前: [JIT 向けにデコレーターを書き下す：downlevel\_decorators\_transform](10-trx-jit-downlevel.md)  
次: [spec と issue を読む：translator と JIT 向けの変換を固めているもの](12-trx-tests-issues.md) →
