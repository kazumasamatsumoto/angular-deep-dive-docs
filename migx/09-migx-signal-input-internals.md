[目次](../README.md) › [マイグレーションの読み残し：standalone・制御フロー・inject・signal の移行を行で埋める](README.md) › 第 9 回 / 全 12 回

# signal input への移行の内側の残り：入力の検出・流れの解析・変換

> migrations/signal-migration/src の input\_detection・inheritance\_graph・flow\_analysis・template\_reference\_visitor・convert-input：@Input を .ts のデコレーターと .d.ts のメタデータから見つける 2 つの道、継承の地図、型の絞り込みを守るための流れの解析の残り（届かない行で止まる）、テンプレートのどの式を見るか（@defer の hydrate when を見ない）、input() の呼び出しを組み立てる convertToSignalInput と、宣言だけを移さない 43〜50 行目。

angular/angular · 読了 約 14 分 · 発展 · [サイトで読む（デモが動きます）](https://angular-deep-dive-cyan.vercel.app/chapter/migx-signal-input-internals)

---

この章で分かること: signal input への移行が `@Input()` の宣言からメタデータを取り出す 2 つの道、継承の地図（`InheritanceGraph`）、型の絞り込みを守るための流れの解析の残り、テンプレートのどの式を見るか、そして `input()` の呼び出しを組み立てる `convertToSignalInput` です。読んだ行の穴から、移行が例外で止まる入力・宣言は残るのに参照だけ書き換わる入力・`@defer` の 1 つの式を見落とす入力を、本物の bundle で確かめます。

読む対象は `packages/core/schematics/migrations/signal-migration/src/` の `input_detection/input_decorator.ts`・`utils/inheritance_graph.ts`・`flow_analysis/index.ts` と `flow_node_traversal.ts`・ `passes/reference_resolution/template_reference_visitor.ts`・`convert-input/convert_to_signal.ts` の、まだ引かれていない行です。10 の段階の並びは[10 の段階の章](../mig/07-mig-signal-input-passes.md)、参照の書き換えと流れの解析の中心は[参照の書き換えの章](../mig/08-mig-signal-input-references.md)、移行できない理由と TODO は[移行できない入力の章](../mig/09-mig-signal-input-incompatible.md)にあります。

1. [1. standalone への移行の入口](01-migx-standalone-modes.md)
2. [2. 宣言を standalone にする](02-migx-to-standalone.md)
3. [3. 要らなくなった NgModule を消す](03-migx-prune-modules.md)
4. [4. bootstrapApplication に切り替える](04-migx-standalone-bootstrap.md)
5. [5. 制御フローへの移行の解析](05-migx-control-flow-parse.md)
6. [6. @if・@for・@switch を書く](06-migx-control-flow-blocks.md)
7. [7. inject() への移行の分析](07-migx-inject-analysis.md)
8. [8. inject() への移行の書き換え](08-migx-inject-rewrite.md)
9. **9. signal input への移行の内側**（この章）
10. [10. ngClass と ngStyle](10-migx-ngclass-ngstyle.md)
11. [11. クエリと output の移行の残り](11-migx-queries-outputs.md)
12. [12. spec と issue](12-migx-tests-issues.md)

## 1. 入力を見つける：.ts のデコレーターと、.d.ts のメタデータ

📄 `angular/packages/core/schematics/migrations/signal-migration/src/input_detection/input_decorator.ts` L41–53 （▶ の行: 42, 50–51）

```ts
41 │ /** Attempts to extract metadata of a potential TypeScript `@Input()` declaration. */
42 ▶ export function extractDecoratorInput(
43 │   node: ts.Node,
44 │   host: MigrationHost,
45 │   reflector: ReflectionHost,
46 │   metadataReader: DtsMetadataReader,
47 │   evaluator: PartialEvaluator,
48 │ ): ExtractedInput | null {
49 │   return (
50 ▶     extractSourceCodeInput(node, host, reflector, evaluator) ??
51 ▶     extractDtsInput(node, metadataReader)
52 │   );
53 │ }
```

1 段目（[10 の段階の章](../mig/07-mig-signal-input-passes.md)の pass 1）はクラスのメンバーごとにこの関数を呼びます。50 行目でソースの `@Input()` を、だめなら 51 行目で `.d.ts`（ライブラリの型定義）にある入力を探します。`.d.ts` の入力は書き換えませんが、利用者のコードがその入力を継承したり参照したりするときに「入力である」と分かる必要があるからです。

📄 `angular/packages/core/schematics/migrations/signal-migration/src/input_detection/input_decorator.ts` L76–106 （▶ の行: 81–82, 86–88, 90, 93–94, 102, 104）

```ts
 76 │   let directiveMetadata: DirectiveMeta | null = null;
 77 │ 
 78 │   // Getting directive metadata can throw errors when e.g. types referenced
 79 │   // in the `.d.ts` aren't resolvable. This seems to be unexpected and shouldn't
 80 │   // result in the entire migration to be failing.
 81 ▶   try {
 82 ▶     directiveMetadata = metadataReader.getDirectiveMetadata(
 83 │       new Reference(node.parent as ClassDeclaration),
 84 │     );
 85 │   } catch (e) {
 86 ▶     console.error('Unexpected error. Gracefully ignoring.');
 87 ▶     console.error('Could not parse directive metadata:', e);
 88 ▶     return null;
 89 │   }
 90 ▶   const inputMapping = directiveMetadata?.inputs.getByClassPropertyName(node.name.text);
 91 │ 
 92 │   // Signal inputs are never tracked and migrated.
 93 ▶   if (inputMapping?.isSignal) {
 94 ▶     return null;
 95 │   }
 96 │ 
 97 │   return inputMapping == null
 98 │     ? null
 99 │     : {
100 │         ...inputMapping,
101 │         inputDecorator: null,
102 ▶         inSourceFile: false,
103 │         // Inputs from `.d.ts` cannot have any field decorators applied.
104 ▶         fieldDecorators: [],
105 │       };
106 │ }
```

`.d.ts` の側はデコレーターが残っていないので、コンパイラの `DtsMetadataReader` が `ɵdir` の型から読んだ入力の対応表を使います（90 行目）。読めないときは 86・87 行目でエラーを出して、移行は止めません。93 行目、もう signal の入力は数えません。

📄 `angular/packages/core/schematics/migrations/signal-migration/src/input_detection/input_decorator.ts` L129–165 （▶ の行: 129, 133, 135, 140–146, 148, 152, 154–158, 161）

```ts
129 ▶   const ngDecorators = getAngularDecorators(decorators, ['Input'], host.isMigratingCore);
130 │   if (ngDecorators.length === 0) {
131 │     return null;
132 │   }
133 ▶   const inputDecorator = ngDecorators[0];
134 │ 
135 ▶   let publicName = node.name.text;
136 │   let isRequired = false;
137 │   let transformResult: DecoratorInputTransform | null = null;
138 │ 
139 │   // Check options object from `@Input()`.
140 ▶   if (inputDecorator.args?.length === 1) {
141 ▶     const evaluatedInputOpts = evaluator.evaluate(inputDecorator.args[0]);
142 ▶     if (typeof evaluatedInputOpts === 'string') {
143 ▶       publicName = evaluatedInputOpts;
144 ▶     } else if (evaluatedInputOpts instanceof Map) {
145 ▶       if (evaluatedInputOpts.has('alias') && typeof evaluatedInputOpts.get('alias') === 'string') {
146 ▶         publicName = evaluatedInputOpts.get('alias')! as string;
147 │       }
148 ▶       if (
149 │         evaluatedInputOpts.has('required') &&
150 │         typeof evaluatedInputOpts.get('required') === 'boolean'
151 │       ) {
152 ▶         isRequired = !!evaluatedInputOpts.get('required');
153 │       }
154 ▶       if (evaluatedInputOpts.has('transform') && evaluatedInputOpts.get('transform') != null) {
155 ▶         const result = parseTransformOfInput(evaluatedInputOpts, node, reflector);
156 ▶         if (result === 'parsingError') {
157 ▶           if (!host.config.bestEffortMode) {
158 ▶             return null;
159 │           }
160 │         } else {
161 ▶           transformResult = result;
162 │         }
163 │       }
164 │     }
165 │   }
```

1. **129 行目：@angular/core の Input だけ**

   `host.isMigratingCore` は Angular 自身のソースを移すとき（相対 import の Input も数える）です。
2. **141 行目：引数を部分評価する**

   コンパイラの `PartialEvaluator` で、引数の式をビルドの前に分かる値にします。文字列なら別名（143 行目）、オブジェクトなら `alias`・`required`・`transform` を読みます。記録の「alias を関数で作る」は `aliasOf('Name')` が評価できて `'appName'` になりました。
3. **154〜163 行目：transform**

   解析に失敗すると、best-effort でなければ 158 行目で `null`、つまり「これは入力ではない」として返します。07b4c12984b（2025-09-02、issue #63541）で、それまで transform を黙って落としていたのを、best-effort のときだけにしたものです。

📄 `angular/packages/core/schematics/migrations/signal-migration/src/input_detection/input_decorator.ts` L188–225 （▶ の行: 189, 196, 207–208, 213, 217–218, 223–224）

```ts
188 │   const transformValue = evaluatedInputOpts.get('transform');
189 ▶   if (!(transformValue instanceof DynamicValue) && !(transformValue instanceof Reference)) {
190 │     return null;
191 │   }
192 │ 
193 │   // For parsing the transform, we don't need a real reference emitter, as
194 │   // the emitter is only used for verifying that the transform type could be
195 │   // copied into e.g. an `ngInputAccept` class member.
196 ▶   const noopRefEmitter = new ReferenceEmitter([
197 │     {
198 │       emit: () => ({
199 │         kind: ReferenceEmitKind.Success as const,
200 │         expression: NULL_EXPR,
201 │         importedFile: null,
202 │       }),
203 │     },
204 │   ]);
205 │ 
206 │   try {
207 ▶     return parseDecoratorInputTransformFunction(
208 ▶       node.parent as ClassDeclaration,
209 │       node.name.text,
210 │       transformValue,
211 │       reflector,
212 │       noopRefEmitter,
213 ▶       CompilationMode.FULL,
214 │       /* emitDeclarationOnly */ false,
215 │     );
216 │   } catch (e: unknown) {
217 ▶     if (!(e instanceof FatalDiagnosticError)) {
218 ▶       throw e;
219 │     }
220 │ 
221 │     // TODO: implement error handling.
222 │     // See failing case: e.g. inherit_definition_feature_spec.ts
223 ▶     console.error(`${e.node.getSourceFile().fileName}: ${e.toString()}`);
224 ▶     return 'parsingError';
225 │   }
```

transform の型はコンパイラ本体の `parseDecoratorInputTransformFunction` で読みます（207〜215 行目）。`ngAcceptInputType_` のメンバーを作るための参照の出力先は要らないので、196〜204 行目で何もしない `ReferenceEmitter` を渡します。最初の引数に型の無い関数は `FatalDiagnosticError`（Code 1010）になり、223 行目で `console.error` に出して `'parsingError'` を返します（221 行目は「エラーの扱いはまだ」という TODO です）。

158 行目で「入力ではない」と答えた入力は、6 段目の「このファイルの入力は全部移したか」の数にも入りません。そのため、同じファイルにほかの入力があると、6 段目（[10 の段階の章](../mig/07-mig-signal-input-passes.md)の pass 6 の引用）が `Input` の import を消し、残った `@Input({transform: (v) => …})` が TS2552（`Input` が見つからない）になります（6 節の記録「型の無い transform と、ふつうの入力」）。

## 2. 継承の地図：InheritanceGraph

📄 `angular/packages/core/schematics/migrations/signal-migration/src/utils/inheritance_graph.ts` L118–147 （▶ の行: 121, 123, 126–128, 130, 134, 136–137, 140）

```ts
118 │   /**
119 │    * Populates the graph.
120 │    *
121 ▶    * NOTE: This is expensive and should be called with caution.
122 │    */
123 ▶   expensivePopulate(files: readonly ts.SourceFile[]) {
124 │     for (const file of files) {
125 │       const visitor = (node: ts.Node) => {
126 ▶         if (
127 ▶           (ts.isClassLike(node) || ts.isInterfaceDeclaration(node)) &&
128 ▶           node.heritageClauses !== undefined
129 │         ) {
130 ▶           const heritageTypes = getInheritedTypes(node, this.checker);
131 │           const parents = heritageTypes
132 │             // Interfaces participate in the graph and are not "value declarations".
133 │             // Also, symbol may be undefined for unresolvable nodes.
134 ▶             .map((t) => (t.symbol ? t.symbol.declarations?.[0] : undefined))
135 │             .filter(
136 ▶               (d): d is GraphNode =>
137 ▶                 d !== undefined && (ts.isClassLike(d) || ts.isInterfaceDeclaration(d)),
138 │             );
139 │ 
140 ▶           this.registerClass(node, parents);
141 │         }
142 │         ts.forEachChild(node, visitor);
143 │       };
144 │       ts.forEachChild(file, visitor);
145 │     }
146 │     return this;
147 │   }
```

📄 `angular/packages/core/schematics/migrations/signal-migration/src/utils/inheritance_graph.ts` L25–48 （▶ の行: 27, 29, 31, 37–38, 40–41, 46）

```ts
25 │ export class InheritanceGraph {
26 │   /** Maps nodes to their parent nodes. */
27 ▶   classToParents = new Map<GraphNode, GraphNode[]>();
28 │   /** Maps nodes to their derived nodes. */
29 ▶   parentToChildren = new Map<GraphNode, GraphNode[]>();
30 │   /** All classes seen participating in inheritance chains. */
31 ▶   allClassesInInheritance = new Set<GraphNode>();
32 │ 
33 │   constructor(private checker: ts.TypeChecker) {}
34 │ 
35 │   /** Registers a given class in the graph. */
36 │   registerClass(clazz: GraphNode, parents: GraphNode[]) {
37 ▶     this.classToParents.set(clazz, parents);
38 ▶     this.allClassesInInheritance.add(clazz);
39 │ 
40 ▶     for (const parent of parents) {
41 ▶       this.allClassesInInheritance.add(parent);
42 │ 
43 │       if (!this.parentToChildren.has(parent)) {
44 │         this.parentToChildren.set(parent, []);
45 │       }
46 ▶       this.parentToChildren.get(parent)!.push(clazz);
47 │     }
48 │   }
```

`expensivePopulate` はプログラムの全ファイルを歩き、`extends`・`implements` のあるクラスとインターフェースを見つけるたびに、親の宣言（134 行目、シンボルの最初の宣言）と一緒に登録します。インターフェースも入るので、`implements` した型の側にある同名のメンバーも「重なり」として見えます。121 行目のコメントのとおり重い処理で、全ファイルの型を解決します。

📄 `angular/packages/core/schematics/migrations/signal-migration/src/utils/inheritance_graph.ts` L56–81 （▶ の行: 64–65, 67–68, 71–75, 78）

```ts
56 │   checkOverlappingMembers(
57 │     clazz: GraphNode,
58 │     member: ts.ClassElement,
59 │     memberName: string,
60 │   ): {
61 │     inherited: ts.Symbol | undefined;
62 │     derivedMembers: ts.Symbol[];
63 │   } {
64 ▶     const inheritedTypes = (this.classToParents.get(clazz) ?? []).map((c) =>
65 ▶       this.checker.getTypeAtLocation(c),
66 │     );
67 ▶     const derivedLeafs = this._traceDerivedChainToLeafs(clazz).map((c) =>
68 ▶       this.checker.getTypeAtLocation(c),
69 │     );
70 │ 
71 ▶     const inheritedMember = inheritedTypes
72 ▶       .map((t) => t.getProperty(memberName))
73 ▶       .find((m) => m !== undefined);
74 ▶     const derivedMembers = derivedLeafs
75 ▶       .map((t) => t.getProperty(memberName))
76 │       // Skip members that point back to the current class element. The derived type
77 │       // might look up back to our starting point— which we ignore.
78 ▶       .filter((m): m is ts.Symbol => m !== undefined && m.valueDeclaration !== member);
79 │ 
80 │     return {inherited: inheritedMember, derivedMembers};
81 │   }
```

📄 `angular/packages/core/schematics/migrations/signal-migration/src/utils/inheritance_graph.ts` L83–99 （▶ の行: 90–92, 96）

```ts
83 │   /** Gets all leaf derived classes that extend from the given class. */
84 │   private _traceDerivedChainToLeafs(clazz: GraphNode): GraphNode[] {
85 │     const queue = [clazz];
86 │     const leafs: GraphNode[] = [];
87 │ 
88 │     while (queue.length) {
89 │       const node = queue.shift()!;
90 ▶       if (!this.parentToChildren.has(node)) {
91 ▶         if (node !== clazz) {
92 ▶           leafs.push(node);
93 │         }
94 │         continue;
95 │       }
96 ▶       queue.push(...this.parentToChildren.get(node)!);
97 │     }
98 │     return leafs;
99 │   }
```

`checkOverlappingMembers` は、直接の親の型（64 行目）と、子孫のうち葉のクラス（67 行目、子を持たないもの）の型から、同じ名前のプロパティを型チェッカーで引きます。途中のクラスを飛ばしてよいのは、葉の型の `getProperty` が継承したメンバーも返すからです。78 行目で、葉から引いた結果が自分自身の宣言に戻ってきたものは外します。この答えを使って「子が上書きしている入力は移せない」と決めるのが `check_inheritance.ts` で、その中身は[移行できない入力の章](../mig/09-mig-signal-input-incompatible.md)です（記録の「継承した入力を子で上書き」）。

## 3. 型の絞り込みを守る：流れの解析の残り

📄 `angular/packages/core/schematics/migrations/signal-migration/src/flow_analysis/index.ts` L66–94 （▶ の行: 75–76, 81–82, 86, 88）

````ts
66 │ /**
67 │  * Analyzes the control flow of a list of references and returns
68 │  * information about which nodes can be shared via a temporary variable
69 │  * to enable narrowing.
70 │  *
71 │  * E.g. consider the following snippet:
72 │  *
73 │  * ```ts
74 │  * someMethod() {
75 ▶  *   if (this.bla) {
76 ▶  *     this.bla.charAt(0);
77 │  *   }
78 │  * }
79 │  * ```
80 │  *
81 ▶  * The analysis would inform the caller that `this.bla.charAt` can
82 ▶  * be shared with the `this.bla` of the `if` condition.
83 │  *
84 │  * This is useful for the signal migration as it allows us to efficiently,
85 │  * and minimally transform references into shared variables where needed.
86 ▶  * Needed because signals are not narrowable by default, as they are functions.
87 │  */
88 ▶ export function analyzeControlFlow(
89 │   entries: ts.Identifier[],
90 │   checker: ts.TypeChecker,
91 │ ): ControlFlowAnalysisNode[] {
92 │   const result: ControlFlowAnalysisNode[] = [];
93 │   const referenceToMetadata: ReferenceMetadata = new Map();
94 │ 
````

`if (this.user) { this.user.name }` の 2 つ目の `this.user` は、TypeScript が 1 つ目の条件で `undefined` を外して（絞り込んで）います。`this.user()` に変えると関数の呼び出しなので絞り込みが効かず、型エラーになります（86 行目）。だから共有できる参照を見つけて `const user = this.user();` に取り出します。全体の筋は[参照の書き換えの章](../mig/08-mig-signal-input-references.md)の flow\_analysis の節で、ここではそこで呼ばれる関数を読みます。

📄 `angular/packages/core/schematics/migrations/signal-migration/src/flow_analysis/flow_node_traversal.ts` L80–119 （▶ の行: 80, 84, 90, 92, 96, 102–103, 106, 113–115, 119）

```ts
 80 ▶         // Normal branches. e.g. switch.
 81 │         for (const f of (flow as FlowLabel).antecedent ?? []) {
 82 │           queue.add(f);
 83 │         }
 84 ▶       } else {
 85 │         // Branch for loops.
 86 │         // The first antecedent always points to the flow node before the loop
 87 │         // was entered. All other narrowing expressions, if present, are direct
 88 │         // antecedents of the starting flow node, so we only need to look at the first.
 89 │         // See: node_modules/typescript/stable/src/compiler/checker.ts;l=28108-28109
 90 ▶         queue.add((flow as FlowLabel).antecedent![0]);
 91 │       }
 92 ▶     } else if (flags & FlowFlags.ArrayMutation) {
 93 │       queue.add((flow as FlowArrayMutation).antecedent);
 94 │       // Array mutations are never interesting for inputs, as we cannot migrate
 95 │       // assignments to inputs.
 96 ▶     } else if (flags & FlowFlags.ReduceLabel) {
 97 │       // reduce label is a try/catch re-routing.
 98 │       // visit all possible branches.
 99 │       // TODO: explore this more.
100 │ 
101 │       // See: node_modules/typescript/stable/src/compiler/binder.ts;l=1636-1649.
102 ▶       queue.add((flow as FlowReduceLabel).antecedent);
103 ▶       for (const f of (flow as FlowReduceLabel).node.antecedents) {
104 │         queue.add(f);
105 │       }
106 ▶     } else if (flags & FlowFlags.Start) {
107 │       // Note: TS itself only ever continues with parent control flows, if the pre-determined `flowContainer`
108 │       // of the referenced is different. E.g. narrowing might decide to choose a higher flow container if we
109 │       // reference a constant. In which case, TS allows escaping the flow container for narrowing. See:
110 │       // http://google3/third_party/javascript/node_modules/typescript/stable/src/compiler/checker.ts;l=29399-29414;rcl=623599846.
111 │       // and TypeScript's `narrowedConstInMethod` baseline test.
112 │       // --> We don't need this as an input cannot be a constant!
113 ▶       return interestingNodes;
114 ▶     } else {
115 ▶       break;
116 │     }
117 │   }
118 │ 
119 ▶   return null;
```

`traverseFlowForInterestingNodes` は TypeScript の binder が作る「流れのノード」（FlowNode）を後ろから前へたどり、絞り込みに効くノード（条件・代入・呼び出しの引数）を集めます。ここに引いたのは後半で、ループのラベルは最初の前任者（ループに入る前）だけ（90 行目）、try/catch の `ReduceLabel` は全部の枝（102〜105 行目）、関数の始まり（`Start`）で集めたものを返します（113 行目）。

どれにも当たらないフラグは 114・115 行目で `break` し、119 行目で `null` を返します。`return` の後ろのような届かない行の参照は、流れのノードが `Unreachable`（フラグ 1）で、ここに来ます。呼び出し側の `analyzeControlFlow`（[参照の書き換えの章](../mig/08-mig-signal-input-references.md)の引用）は `null` を許さない `assert` を置いているので、移行全体が「Expected a flow container to exist.」で止まり、どのファイルも書き換わりません（6 節の記録「return の後ろで読む」）。

📄 `angular/packages/core/schematics/migrations/signal-migration/src/flow_analysis/index.ts` L234–263 （▶ の行: 243, 246, 250, 258–259）

```ts
234 │ function getAllMatchingReferencesInFlowPath(
235 │   flowPathInterestingNodes: ts.Node[],
236 │   reference: ts.Identifier,
237 │   referenceToMetadata: ReferenceMetadata,
238 │   restrainingFlowContainer: ts.Node,
239 │   checker: ts.TypeChecker,
240 │ ): number[] {
241 │   const partners: number[] = [];
242 │ 
243 ▶   for (const flowNode of flowPathInterestingNodes) {
244 │     // quick naive perf-optimized check to see if the flow node has a potential
245 │     // similar reference.
246 ▶     if (!flowNode.getText().includes(reference.getText())) {
247 │       continue;
248 │     }
249 │ 
250 ▶     const similarRefNodeId = findSimilarReferenceNode(
251 │       flowNode,
252 │       reference,
253 │       referenceToMetadata,
254 │       restrainingFlowContainer,
255 │       checker,
256 │     );
257 │ 
258 ▶     if (similarRefNodeId !== null) {
259 ▶       partners.push(similarRefNodeId);
260 │     }
261 │   }
262 │   return partners;
263 │ }
```

📄 `angular/packages/core/schematics/migrations/signal-migration/src/flow_analysis/index.ts` L269–299 （▶ の行: 281–282, 286–287, 289, 293, 296）

```ts
269 │ function findSimilarReferenceNode(
270 │   start: ts.Node,
271 │   reference: ts.Identifier,
272 │   referenceToMetadata: ReferenceMetadata,
273 │   restrainingFlowContainer: ts.Node,
274 │   checker: ts.TypeChecker,
275 │ ): number | null {
276 │   return (
277 │     ts.forEachChild<{idx: number}>(start, function visitChild(node: ts.Node) {
278 │       // do not descend into control flow boundaries.
279 │       // only references sharing the same container are relevant.
280 │       // This is a performance optimization.
281 ▶       if (isControlFlowBoundary(node)) {
282 ▶         return;
283 │       }
284 │       // If this is not a potential matching identifier, check its children.
285 │       if (
286 ▶         !ts.isIdentifier(node) ||
287 ▶         referenceToMetadata.get(node)?.flowContainer !== restrainingFlowContainer
288 │       ) {
289 ▶         return ts.forEachChild<{idx: number}>(node, visitChild);
290 │       }
291 │       // If this refers to a different instantiation of the input reference,
292 │       // continue looking.
293 ▶       if (!isLexicalSameReference(checker, node, reference)) {
294 │         return;
295 │       }
296 ▶       return {idx: referenceToMetadata.get(node)!.resultIndex};
297 │     })?.idx ?? null
298 │   );
299 │ }
```

📄 `angular/packages/core/schematics/migrations/signal-migration/src/flow_analysis/index.ts` L305–329 （▶ の行: 310, 313–314, 319, 323–324, 328）

```ts
305 │ function isLexicalSameReference(
306 │   checker: ts.TypeChecker,
307 │   sharePartner: ts.Identifier,
308 │   reference: ts.Identifier,
309 │ ): boolean {
310 ▶   const aParent = unwrapParent(reference.parent);
311 │   // If the reference is not part a property access, return true. The references
312 │   // are guaranteed symbol matches.
313 ▶   if (!ts.isPropertyAccessExpression(aParent) && !ts.isElementAccessExpression(aParent)) {
314 ▶     return sharePartner.text === reference.text;
315 │   }
316 │   // If reference parent is part of a property expression, but the share
317 │   // partner not, then this cannot be shared.
318 │   const bParent = unwrapParent(sharePartner.parent);
319 ▶   if (aParent.kind !== bParent.kind) {
320 │     return false;
321 │   }
322 │ 
323 ▶   const aParentExprSymbol = checker.getSymbolAtLocation(aParent.expression);
324 ▶   const bParentExprSymbol = checker.getSymbolAtLocation(
325 │     (bParent as ts.PropertyAccessExpression | ts.ElementAccessExpression).expression,
326 │   );
327 │ 
328 ▶   return aParentExprSymbol === bParentExprSymbol;
329 │ }
```

集めたノードのうち、同じ参照を含むものが「相棒」です。246 行目でまず文字列に含まれるかを安く確かめ、281 行目で関数などの別の流れの入れ物には降りず、293 行目で `isLexicalSameReference` を確かめます。これは「受け手の式のシンボルが同じか」（323〜328 行目）で、`this.user` と `other.user` は相棒になりません。

📄 `angular/packages/core/schematics/migrations/signal-migration/src/flow_analysis/index.ts` L141–174 （▶ の行: 146, 150, 152, 155, 157–158, 165, 168–169）

```ts
141 │ function connectSharedReferences(
142 │   result: ControlFlowAnalysisNode[],
143 │   flowPartners: number[],
144 │   refId: number,
145 │ ) {
146 ▶   const refFlowContainer = result[refId].flowContainer;
147 │ 
148 │   // Inside the list of flow partners (i.e. references to the same target),
149 │   // find the node that is the first one in the flow container (via its start pos).
150 ▶   let earliestPartner: ts.Node | null = null;
151 │   let earliestPartnerId: number | null = null;
152 ▶   for (const partnerId of flowPartners) {
153 │     if (
154 │       earliestPartner === null ||
155 ▶       result[partnerId].originalNode.getStart() < earliestPartner.getStart()
156 │     ) {
157 ▶       earliestPartner = result[partnerId].originalNode;
158 ▶       earliestPartnerId = partnerId;
159 │     }
160 │   }
161 │ 
162 │   assert(earliestPartner !== null, 'Expected an earliest partner to be found.');
163 │   assert(earliestPartnerId !== null, 'Expected an earliest partner to be found.');
164 │ 
165 ▶   // Earliest partner ID could be higher than `refId` in cyclic
166 │   // situations like `loop` flow nodes. We need to find the minimum
167 │   // and maximum to iterate through partners in between.
168 ▶   const min = Math.min(earliestPartnerId, refId);
169 ▶   const max = Math.max(earliestPartnerId, refId);
170 │ 
171 │   // Then, incorporate all similar references (or flow nodes) in between
172 │   // the reference and the earliest partner. References in between can also
173 │   // use the shared flow node and not preserve their original reference— as
174 │   // this would be rather unreadable and inefficient.
```

相棒が見つかると、`connectSharedReferences` が一番前の相棒（155 行目、ソースの位置で比べる）を共有の元にし、その間の参照をそれに向けます（続きの 175〜213 行目は[参照の書き換えの章](../mig/08-mig-signal-input-references.md)）。165〜169 行目は、ループの中で後ろの参照が前任者になる場合に、番号の小さいほうから大きいほうまでを回すための min と max です。

## 4. テンプレートの式：どのブロックのどの式を見るか

📄 `angular/packages/core/schematics/migrations/signal-migration/src/passes/reference_resolution/template_reference_visitor.ts` L97–115 （▶ の行: 98, 103, 107–110）

```ts
 97 │   private checkExpressionForReferencedFields(activeNode: TmplAstNode, expressionNode: AST) {
 98 ▶     const referencedFields = this.expressionVisitor.checkTemplateExpression(
 99 │       activeNode,
100 │       expressionNode,
101 │     );
102 │     // Add all references to the overall visitor result.
103 ▶     this.result.push(...referencedFields);
104 │ 
105 │     // Count usages of seen input references. We'll use this to make decisions
106 │     // based on whether inputs are potentially narrowed or not.
107 ▶     for (const input of referencedFields) {
108 ▶       this.seenKnownFieldsCount.set(
109 ▶         input.targetField.key,
110 ▶         (this.seenKnownFieldsCount.get(input.targetField.key) ?? 0) + 1,
111 │       );
112 │     }
113 │ 
114 │     return referencedFields;
115 │   }
```

📄 `angular/packages/core/schematics/migrations/signal-migration/src/passes/reference_resolution/template_reference_visitor.ts` L177–213 （▶ の行: 178, 180–181, 188–189, 195–196, 206–207, 209–210, 212）

```ts
177 │   override visitForLoopBlock(block: TmplAstForLoopBlock): void {
178 ▶     this.checkExpressionForReferencedFields(block, block.expression);
179 │ 
180 ▶     if (block.trackBy !== null) {
181 ▶       this.checkExpressionForReferencedFields(block, block.trackBy);
182 │     }
183 │ 
184 │     super.visitForLoopBlock(block);
185 │   }
186 │ 
187 │   override visitSwitchBlock(block: TmplAstSwitchBlock): void {
188 ▶     const referencedFields = this.checkExpressionForReferencedFields(block, block.expression);
189 ▶     this.descendAndCheckForNarrowedSimilarReferences(referencedFields, () => {
190 │       super.visitSwitchBlock(block);
191 │     });
192 │   }
193 │ 
194 │   override visitSwitchBlockCase(block: TmplAstSwitchBlockCase): void {
195 ▶     if (block.expression) {
196 ▶       const referencedFields = this.checkExpressionForReferencedFields(block, block.expression);
197 │       this.descendAndCheckForNarrowedSimilarReferences(referencedFields, () => {
198 │         super.visitSwitchBlockCase(block);
199 │       });
200 │     } else {
201 │       super.visitSwitchBlockCase(block);
202 │     }
203 │   }
204 │ 
205 │   override visitDeferredBlock(deferred: TmplAstDeferredBlock): void {
206 ▶     if (deferred.triggers.when) {
207 ▶       this.checkExpressionForReferencedFields(deferred, deferred.triggers.when.value);
208 │     }
209 ▶     if (deferred.prefetchTriggers.when) {
210 ▶       this.checkExpressionForReferencedFields(deferred, deferred.prefetchTriggers.when.value);
211 │     }
212 ▶     super.visitDeferredBlock(deferred);
213 │   }
```

📄 `angular/packages/core/schematics/migrations/signal-migration/src/passes/reference_resolution/template_reference_visitor.ts` L215–246 （▶ の行: 216, 220, 224, 228–229, 234, 238, 241–242）

```ts
215 │   override visitBoundText(text: TmplAstBoundText): void {
216 ▶     this.checkExpressionForReferencedFields(text, text.value);
217 │   }
218 │ 
219 │   override visitBoundEvent(attribute: TmplAstBoundEvent): void {
220 ▶     this.checkExpressionForReferencedFields(attribute, attribute.handler);
221 │   }
222 │ 
223 │   override visitBoundAttribute(attribute: TmplAstBoundAttribute): void {
224 ▶     const referencedFields = this.checkExpressionForReferencedFields(attribute, attribute.value);
225 │ 
226 │     // Attributes inside templates are potentially "narrowed" and hence we
227 │     // keep track of all referenced inputs to see if they actually are.
228 ▶     if (this.templateAttributeReferencedFields !== null) {
229 ▶       this.templateAttributeReferencedFields.push(...referencedFields);
230 │     }
231 │   }
232 │ 
233 │   override visitLetDeclaration(decl: TmplAstLetDeclaration): void {
234 ▶     this.checkExpressionForReferencedFields(decl, decl.value);
235 │   }
236 │ 
237 │   override visitIcu(icu: TmplAstIcu): void {
238 ▶     for (const v of Object.values(icu.vars)) {
239 │       this.checkExpressionForReferencedFields(icu, v.value);
240 │     }
241 ▶     for (const p of Object.values(icu.placeholders)) {
242 ▶       if (p instanceof TmplAstBoundText) {
243 │         this.checkExpressionForReferencedFields(icu, p.value);
244 │       }
245 │     }
246 │   }
```

`TemplateReferenceVisitor` はテンプレートの AST の種類ごとに、式を 1 つずつ `checkExpressionForReferencedFields` に渡します。107〜112 行目で入力ごとの登場回数を数えるのは、`@if (user)` の中で同じ入力をまた読むか（絞り込みに頼っているか）を判断するためです（[移行できない入力の章](../mig/09-mig-signal-input-incompatible.md)の引用の続き）。

`@defer` は 206・207 行目で `when`、209・210 行目で `prefetch when` の式を見ますが、`hydrate when` の式（`DeferredBlock` の `hydrateTriggers`）は見ません。212 行目の `super.visitDeferredBlock` は子のノードとトリガーを回りますが、トリガーの式には `visitBoundText` のような上書きがありません。記録の「@defer の hydrate when で読む」は、クラスの側は `readonly ready = input(false);` になり、テンプレートは `hydrate when ready` のままです。`ready` は関数（`InputSignal`）になったので、条件は常に真の値です。

## 5. input() を組み立てる：convertToSignalInput

📄 `angular/packages/core/schematics/migrations/signal-migration/src/convert-input/convert_to_signal.ts` L28–50 （▶ の行: 43–47, 49）

```ts
28 │ export function convertToSignalInput(
29 │   node: ts.PropertyDeclaration,
30 │   {
31 │     resolvedMetadata: metadata,
32 │     resolvedType,
33 │     preferShorthandIfPossible,
34 │     originalInputDecorator,
35 │     initialValue,
36 │     leadingTodoText,
37 │   }: ConvertInputPreparation,
38 │   info: ProgramInfo,
39 │   checker: ts.TypeChecker,
40 │   importManager: ImportManager,
41 │   result: MigrationResult,
42 │ ): Replacement[] {
43 ▶   // Check for 'this' references in initializer before doing anything else
44 ▶   if (
45 ▶     node.initializer &&
46 ▶     (ts.isArrowFunction(node.initializer) || ts.isFunctionExpression(node.initializer)) &&
47 ▶     containsThisReferences(node.initializer)
48 │   ) {
49 ▶     return []; // Skip migration for this input by returning empty replacements
50 │   }
```

43〜50 行目は、初期値が `this` を使うアロー関数・関数式なら、置き換えを 1 つも返さずに抜けます。31bc9e41116（2025-09-30、issue #64112）の修正です。ところが、この関数が呼ばれるのは 6 段目で、入力は 3・4 段目で「移せる」と決まったあとです。参照の書き換え（5・7 段目）はもう「移せる入力」として進み、6 段目の後半は「全部移した」として `Input` の import を消します。結果は、宣言は `@Input()` のまま、参照は `this.format()(v)`、import から `Input` が消えた形です（記録「初期値が this を使うアロー関数」で TS2552・TS2349・TS2554、ログは「Migrated 1/1 inputs.」）。spec の入力（`fnDisplay` と `fnEquals`）でも、`Input` の import が消えます。ゴールデンテストの golden.txt の 751・755 行目は、その形（`import {input}` と `@Input() fnEquals`）を期待値として固めています。

📄 `angular/packages/core/schematics/migrations/signal-migration/src/convert-input/convert_to_signal.ts` L52–79 （▶ の行: 57, 59–63, 67–69, 72–73, 78）

```ts
52 │   let optionsLiteral: ts.ObjectLiteralExpression | null = null;
53 │ 
54 │   // We need an options array for the input because:
55 │   //   - the input is either aliased,
56 │   //   - or we have a transform.
57 ▶   if (metadata.bindingPropertyName !== metadata.classPropertyName || metadata.transform !== null) {
58 │     const properties: ts.ObjectLiteralElementLike[] = [];
59 ▶     if (metadata.bindingPropertyName !== metadata.classPropertyName) {
60 ▶       properties.push(
61 ▶         ts.factory.createPropertyAssignment(
62 ▶           'alias',
63 ▶           ts.factory.createStringLiteral(metadata.bindingPropertyName),
64 │         ),
65 │       );
66 │     }
67 ▶     if (metadata.transform !== null) {
68 ▶       const transformRes = extractTransformOfInput(metadata.transform, resolvedType, checker);
69 ▶       properties.push(transformRes.node);
70 │ 
71 │       // Propagate TODO if one was requested from the transform extraction/validation.
72 ▶       if (transformRes.leadingTodoText !== null) {
73 ▶         leadingTodoText =
74 │           (leadingTodoText ? `${leadingTodoText} ` : '') + transformRes.leadingTodoText;
75 │       }
76 │     }
77 │ 
78 ▶     optionsLiteral = ts.factory.createObjectLiteralExpression(properties);
79 │   }
```

📄 `angular/packages/core/schematics/migrations/signal-migration/src/convert-input/convert_to_signal.ts` L84–123 （▶ の行: 84, 86–87, 89, 93–96, 105–106, 108, 111, 117–118, 121–122）

```ts
 84 ▶   if (initialValue === undefined) {
 85 │     // Shorthand not possible, so explicitly add `undefined`.
 86 ▶     if (preferShorthandIfPossible === null) {
 87 ▶       initialValue = ts.factory.createIdentifier('undefined');
 88 │     } else {
 89 ▶       resolvedType = preferShorthandIfPossible.originalType;
 90 │ 
 91 │       // When using the `input()` shorthand, try cutting of `undefined` from potential
 92 │       // union types. `undefined` will be automatically included in the type.
 93 ▶       if (ts.isUnionTypeNode(resolvedType)) {
 94 ▶         resolvedType = removeFromUnionIfPossible(
 95 ▶           resolvedType,
 96 ▶           (t) => t.kind !== ts.SyntaxKind.UndefinedKeyword,
 97 │         );
 98 │       }
 99 │     }
100 │   }
101 │ 
102 │   const inputArgs: ts.Expression[] = [];
103 │   const typeArguments: ts.TypeNode[] = [];
104 │ 
105 ▶   if (resolvedType !== undefined) {
106 ▶     typeArguments.push(resolvedType);
107 │ 
108 ▶     if (metadata.transform !== null) {
109 │       // Note: The TCB code generation may use the same type node and attach
110 │       // synthetic comments for error reporting. We remove those explicitly here.
111 ▶       typeArguments.push(ts.setSyntheticTrailingComments(metadata.transform.type.node, undefined));
112 │     }
113 │   }
114 │ 
115 │   // Always add an initial value when the input is optional, and we have one, or we need one
116 │   // to be able to pass options as the second argument.
117 ▶   if (!metadata.required && (initialValue !== undefined || optionsLiteral !== null)) {
118 ▶     inputArgs.push(initialValue ?? ts.factory.createIdentifier('undefined'));
119 │   }
120 │ 
121 ▶   if (optionsLiteral !== null) {
122 ▶     inputArgs.push(optionsLiteral);
123 │   }
```

1. **57〜79 行目：options のオブジェクト**

   別名か transform があるときだけ作ります。別名は文字列のリテラル（63 行目、記録では `"appName"` と二重引用符）、transform は下の `extractTransformOfInput` です。
2. **84〜100 行目：初期値が無いとき**

   短縮形（`input<T>()`）が使えなければ 87 行目で `undefined` を明示し、使えるなら元の型から `undefined` を外します（93〜97 行目）。どちらにするかは[移行できない入力の章](../mig/09-mig-signal-input-incompatible.md)の prepare\_and\_check です。
3. **105〜112 行目：型引数**

   transform があれば 2 つ目の型引数に transform の受け取る型を足し（`input<number, string | number>`）、111 行目で TCB（型チェック用のコード）が付けた合成コメントを外します。
4. **117〜123 行目：引数**

   required でなく、初期値か options があれば初期値を置き、options があれば 2 つ目に置きます。

📄 `angular/packages/core/schematics/migrations/signal-migration/src/convert-input/convert_to_signal.ts` L125–164 （▶ の行: 125, 130–131, 134, 141, 144–145, 148–151, 158–159）

```ts
125 ▶   const inputFnRef = importManager.addImport({
126 │     exportModuleSpecifier: '@angular/core',
127 │     exportSymbolName: 'input',
128 │     requestedFile: node.getSourceFile(),
129 │   });
130 ▶   const inputInitializerFn = metadata.required
131 ▶     ? ts.factory.createPropertyAccessExpression(inputFnRef, 'required')
132 │     : inputFnRef;
133 │ 
134 ▶   const inputInitializer = ts.factory.createCallExpression(
135 │     inputInitializerFn,
136 │     typeArguments,
137 │     inputArgs,
138 │   );
139 │ 
140 │   let modifiersWithoutInputDecorator =
141 ▶     node.modifiers?.filter((m) => m !== originalInputDecorator.node) ?? [];
142 │ 
143 │   // Add `readonly` to all new signal input declarations.
144 ▶   if (!modifiersWithoutInputDecorator?.some((s) => s.kind === ts.SyntaxKind.ReadonlyKeyword)) {
145 ▶     modifiersWithoutInputDecorator.push(ts.factory.createModifier(ts.SyntaxKind.ReadonlyKeyword));
146 │   }
147 │ 
148 ▶   // Skip migration if the input is a function that references class members via 'this'
149 ▶   if (
150 ▶     inputInitializer &&
151 ▶     (ts.isArrowFunction(inputInitializer) || ts.isFunctionExpression(inputInitializer))
152 │   ) {
153 │     if (containsThisReferences(inputInitializer)) {
154 │       return []; // Skip migration for this input by returning empty replacements
155 │     }
156 │   }
157 │ 
158 ▶   let finalInitializer: ts.Expression | undefined = inputInitializer;
159 ▶   if (inputInitializer === undefined) {
160 │     if (preferShorthandIfPossible === null) {
161 │       finalInitializer = ts.factory.createIdentifier('undefined');
162 │     } else {
163 │       resolvedType = preferShorthandIfPossible.originalType;
164 │     }
```

125 行目で `input` を import に足し、130 行目で required なら `input.required`、144・145 行目で `readonly` を足します。148〜156 行目と 158〜165 行目は、読める範囲では通らない行です。`inputInitializer` は 134 行目の `createCallExpression` の結果なので、アロー関数でも関数式でもなく（149〜151 行目は常に偽）、`undefined` にもなりません（159 行目も常に偽）。148 行目のコメント（「this を使う関数なら移さない」）の意図は、43〜50 行目が受け持っています。

📄 `angular/packages/core/schematics/migrations/signal-migration/src/convert-input/convert_to_signal.ts` L219–250 （▶ の行: 223, 227–228, 231–234, 237–238, 240–242）

```ts
219 │   // If there is an explicit type, check if the transform return type actually works.
220 │   // In some cases, the transform function is not compatible because with decorator inputs,
221 │   // those were not checked. We cast the transform to `any` and add a TODO.
222 │   // TODO: Capture this in the design doc.
223 ▶   if (resolvedType !== undefined && !ts.isSyntheticExpression(resolvedType)) {
224 │     // Note: If the type is synthetic, we cannot check, and we accept that in the worst case
225 │     // we will create code that is not necessarily compiling. This is unlikely, but notably
226 │     // the errors would be correct and valuable.
227 ▶     const transformType = checker.getTypeAtLocation(transform.node);
228 ▶     const transformSignature = transformType.getCallSignatures()[0];
229 │     assert(transformSignature !== undefined, 'Expected transform to be an invoke-able.');
230 │ 
231 ▶     if (
232 ▶       !checker.isTypeAssignableTo(
233 ▶         checker.getReturnTypeOfSignature(transformSignature),
234 ▶         checker.getTypeFromTypeNode(resolvedType),
235 │       )
236 │     ) {
237 ▶       leadingTodoText =
238 ▶         'Input type is incompatible with transform. The migration added an `any` cast. ' +
239 │         'This worked previously because Angular was unable to check transforms.';
240 ▶       transformFn = ts.factory.createAsExpression(
241 ▶         ts.factory.createParenthesizedExpression(transformFn),
242 ▶         ts.factory.createKeywordTypeNode(ts.SyntaxKind.AnyKeyword),
243 │       );
244 │     }
245 │   }
246 │ 
247 │   return {
248 │     node: ts.factory.createPropertyAssignment('transform', transformFn),
249 │     leadingTodoText,
250 │   };
```

📄 `angular/packages/core/schematics/migrations/signal-migration/src/convert-input/convert_to_signal.ts` L257–291 （▶ の行: 263–264, 268–270, 279, 282, 284）

```ts
257 │ function containsThisReferences(node: ts.Node): boolean {
258 │   let hasThis = false;
259 │ 
260 │   const visit = (node: ts.Node) => {
261 │     if (hasThis) return;
262 │ 
263 ▶     if (node.kind === ts.SyntaxKind.ThisKeyword) {
264 ▶       hasThis = true;
265 │       return;
266 │     }
267 │ 
268 ▶     if (ts.isPropertyAccessExpression(node)) {
269 ▶       const expr = node.expression;
270 ▶       if (ts.isIdentifier(expr) && expr.text === 'this') {
271 │         hasThis = true;
272 │         return;
273 │       }
274 │     }
275 │ 
276 │     ts.forEachChild(node, visit);
277 │   };
278 │ 
279 ▶   if (ts.isArrowFunction(node) || ts.isFunctionExpression(node)) {
280 │     if (node.body) {
281 │       if (node.body.kind === ts.SyntaxKind.Block) {
282 ▶         (node.body as ts.Block).statements.forEach(visit);
283 │       } else {
284 ▶         visit(node.body);
285 │       }
286 │     }
287 │   } else {
288 │     ts.forEachChild(node, visit);
289 │   }
290 │ 
291 │   return hasThis;
```

transform の戻り値の型が宣言の型に代入できなければ（231〜236 行目）、`(toCount) as any` にして TODO を残します（記録「transform の戻り値が型と合わない」）。デコレーターの入力では transform の型が確かめられなかったので通っていた、という説明の文です。`containsThisReferences` の 268〜273 行目も通らない行です。`this` は `ThisKeyword` のノードで識別子ではないので、270 行目の `ts.isIdentifier(expr)` は常に偽で、263 行目が先に拾います。

## 6. 記録：入力の使い方を切り替える

記録のスクリプトは npm の `@angular/core@22.2.7` の `signal-input-migration` を `SchematicTestRunner` で走らせました。spec と同じ準備に加えて、ワークスペースの根に `node_modules`（22.2.7 の @angular/core など）を置き、本物のプロジェクトと同じように `booleanAttribute` などの import が解決できるようにしています。option は `--insert-todos`（移せない理由をコメントで残す）と `--best-effort-mode` の 2 通りです。22.2.7 の bundle とこの章で引いたソースは、関数とクラスの 51 個が同じでした。

> **🧪 signal-input-migration の入力の使い方と結果（22.2.7 の記録）**
>
> 書き換え後の .ts の型検査（本物の @angular/core 22.2.7、strict。テンプレートは検査しない）: 0 件。
>
> ▶ [このデモはサイトで動かせます](https://angular-deep-dive-cyan.vercel.app/chapter/migx-signal-input-internals)

| 入力の使い方 | --insert-todos | --best-effort-mode | 行 |
| --- | --- | --- | --- |
| if の中で読む | `const user = this.user();` に取り出す | 3 節 |   |
| テンプレートの @if の中で読む | 移さない（「narrowing」の TODO） | `@if (user()) { … user().name }` | 4 節 |
| クラス・テンプレートで書き換える | 移さない（「writes to the input」） | TS2540、テンプレートは `name() = ''` | [移行できない入力の章](../mig/09-mig-signal-input-incompatible.md) |
| 継承した入力を子で上書き | 移さない（「overridden by a subclass」） | TS2416 | 2 節 |
| 型の無い transform とふつうの入力 | transform の入力は残り、`Input` の import が消える（TS2552） | transform を落として `input(false)` | 1 節 |
| 初期値が this を使うアロー関数 | 宣言は残り、参照は `format()(v)`、`Input` の import が消える | 5 節 |   |
| @defer の hydrate when で読む | テンプレートの `ready` が書き換わらない（`when` なら `ready()`） | 4 節 |   |
| return の後ろで読む | 「Expected a flow container to exist.」で止まる | 3 節 |   |

## テストと直し方

| spec | 固めているもの |
| --- | --- |
| `migrations/signal-migration/test/golden-test/` の 61 個の .ts と 3 個の .html と `golden.txt`・`golden_best_effort.txt`（target `:test`・`:test_best_effort`） | narrowing.ts・flow\_cases.ts・loop\_labels.ts（3 節）、transform\_functions.ts・transform\_incompatible\_types.ts・transform\_no\_explicit\_types.ts（1・5 節）、base\_class.ts・derived\_class\*.ts（2 節）、input\_function\_that\_reference\_this.ts（5 節） |
| `test/signal_input_migration_spec.ts`：`should report correct statistics`（99）・`…with best effort mode`（131）ほか 4 件 | schematic のログの数 |
| `migrations/signal-migration/test/migration_spec.ts` の 2 件（target `:test_jasmine`） | Tsurge の形で走らせたときの置き換え |

📄 `走らせたコマンドと結果`

```
$ cd ~/angular-research/angular   # 8576f161ae4、読むだけ
$ pnpm bazel test //packages/core/schematics/migrations/signal-migration/test:test \
    //packages/core/schematics/migrations/signal-migration/test:test_best_effort --nocache_test_results --test_output=all
//packages/core/schematics/migrations/signal-migration/test:test         PASSED in 1.6s
//packages/core/schematics/migrations/signal-migration/test:test_best_effort PASSED in 1.6s
# （どちらのログにも transform_no_explicit_types.ts の FatalDiagnosticError Code 1010 が出る。1 節の 223 行目）
$ pnpm bazel test //packages/core/schematics/migrations/signal-migration/test:test_jasmine --nocache_test_results --test_output=all
2 specs, 0 failures
$ pnpm bazel test //packages/core/schematics/test:test --nocache_test_results --test_output=all \
    "--test_arg=--filter=^(signal input migration|signal queries migration|output migration|combined signals migration) "
（16 の shard の合計）10 specs, 0 failures   # signal input migration は 4
```

ゴールデンテストには、届かない行・`hydrate when`・「this を使う入力の参照と同じファイルの別の入力」の形はありません。直すとしたら、次の場所です。

- **flow\_node\_traversal.ts の 114 行目の手前**: `FlowFlags.Unreachable` なら集めたものを返す（`Start` と同じ扱い）。ゴールデンテストに届かない行の入力を足します。
- **template\_reference\_visitor.ts の 209〜211 行目の隣**: `deferred.hydrateTriggers.when` も見る。ゴールデンテストに `@defer (hydrate when x)` を足します。
- **convert\_to\_signal.ts の 43〜50 行目**: 移さない判断を 3 段目の前（prepare\_and\_check、[移行できない入力の章](../mig/09-mig-signal-input-incompatible.md)）に移し、理由のある「移せない入力」にします。そうすれば参照の書き換えと import の削除も止まります。1 節の 158 行目も同じで、「入力ではない」ではなく「移せない入力」として数える形です。

上の 2 つは、22.2.7 の bundle の写しに当てて確かめました。

📄 `bundle の写しに 2 つの修正を当てた結果`

```
# 22.2.7 の bundle
@defer (hydrate when ready) {<p>loaded</p>}            # readonly ready = input(false); なのに
Error: Expected a flow container to exist.            # return の後ろで this.name を読む入力

# 写しに 2 つの修正を当てた bundle
@defer (hydrate when ready()) {<p>loaded</p>}
  label(): string {
    return 'x';
    console.log(this.name());                          # 移行が最後まで走り、readonly name = input('');
  }
```

## 聞かれそうな質問

**Q. ライブラリの .d.ts にある入力はどうやって入力だと分かる？**

`extractDtsInput` が `DtsMetadataReader` で `ɵdir` の型から入力の対応表を読みます（90 行目）。書き換えはしませんが、継承や参照の判断に使います。

**Q. if (this.user) の中の this.user.name はどう書き換わる？**

流れの解析が 2 つの参照を相棒と判断し、一番前の参照の位置に `const user = this.user();` を置いて、両方を `user` にします。相棒かどうかは 323〜328 行目の「受け手のシンボルが同じか」で決まります。

**Q. 移行の途中で「Expected a flow container to exist.」が出たら？**

入力を、`return` や `throw` の後ろの届かない行で読んでいる可能性があります。流れのノードが `Unreachable` で、119 行目の `null` が呼び出し側の `assert` に当たります。

**Q. ログが「Migrated 2/2」なのにビルドが通らないことはある？**

あります。this を使う初期値の入力は 43〜50 行目で宣言だけ移されず、数は「移せる」側に入ったままです。同じファイルの `Input` の import も消えます。

**Q. transform の型が合わないと何が起きる？**

231〜236 行目で代入できないと分かれば、`transform: (fn) as any` にして「Input type is incompatible with transform」の TODO を付けます。

## 読み終えて

- 入力はソースのデコレーター（部分評価）と `.d.ts` のメタデータの 2 つの道で見つけ、transform はコンパイラ本体の関数で読みます。
- 継承の地図は全ファイルのクラスとインターフェースの親子を持ち、親と葉の型から同名のメンバーを探します。
- 流れの解析は FlowNode をたどって絞り込みの相棒を探し、知らないフラグ（届かない行）では `null` を返して移行を止めます。
- `convertToSignalInput` には通らない行が 3 か所あり、43〜50 行目の「移さない」は宣言にしか効かず、参照と import は書き換わります。

---

← 前: [inject() への移行の書き換え：migration.ts](08-migx-inject-rewrite.md)  
次: [ngClass と ngStyle を class と style に、CommonModule を分ける](10-migx-ngclass-ngstyle.md) →
