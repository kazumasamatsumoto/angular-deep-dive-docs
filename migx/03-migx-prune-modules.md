[目次](../README.md) › [マイグレーションの読み残し：standalone・制御フロー・inject・signal の移行を行で埋める](README.md) › 第 3 回 / 全 12 回

# 要らなくなった NgModule を消す：prune-modules.ts

> prune-modules.ts：消してよい NgModule の条件、参照を配列・import・export・それ以外に分けて消す方法、standalone コンポーネントとテストの imports を exports で置き換える処理、ファイルと barrel の削除と TODO。残る NgModule が export する NgModule の判定がファイルの順で変わること、配列リテラルでない providers を持つ NgModule が消えること。

angular/angular · 読了 約 12 分 · 発展 · [サイトで読む（デモが動きます）](https://angular-deep-dive-cyan.vercel.app/chapter/migx-prune-modules)

---

この章で分かること：prune-ng-modules のモードが、消してよい NgModule をどう選び、その NgModule を参照している場所（他の NgModule の `imports`・standalone コンポーネントの `imports`・TestBed・import 文・export 文・barrel）をどう直し、ファイルごと消すかをどう決めるかです。「残る NgModule が export している NgModule は消さない」という後から足された判定が、NgModule の並び順で結果が変わることも、本物の記録と `ngc` の結果で確かめます。

読む対象は `packages/core/schematics/ng-generate/standalone-migration/prune-modules.ts`（908 行）です。消せるかの判定 `canRemoveClass` の前半と後半（616〜641 行目、671〜686 行目）は[「standalone 既定の後」の章](../ngmodule/18-ngmodule-to-standalone.md)で読みました。参照を探す `ReferenceResolver` と `UniqueItemTracker` は[第 1 回](01-migx-standalone-modes.md)です。

1. [1. standalone への移行の入口](01-migx-standalone-modes.md)
2. [2. 宣言を standalone にする](02-migx-to-standalone.md)
3. **3. 要らなくなった NgModule を消す**（この章）
4. [4. bootstrapApplication に切り替える](04-migx-standalone-bootstrap.md)
5. [5. 制御フローへの移行の解析](05-migx-control-flow-parse.md)
6. [6. @if・@for・@switch を書く](06-migx-control-flow-blocks.md)
7. [7. inject() への移行の分析](07-migx-inject-analysis.md)
8. [8. inject() への移行の書き換え](08-migx-inject-rewrite.md)
9. [9. signal input への移行の内側](09-migx-signal-input-internals.md)
10. [10. ngClass と ngStyle](10-migx-ngclass-ngstyle.md)
11. [11. クエリと output の移行の残り](11-migx-queries-outputs.md)
12. [12. spec と issue](12-migx-tests-issues.md)

## 1. 全体の流れ

📄 `angular/packages/core/schematics/ng-generate/standalone-migration/prune-modules.ts` L48–82 （▶ の行: 59–60, 64, 71–75, 77–80）

```ts
48 │ export function pruneNgModules(
49 │   program: NgtscProgram,
50 │   host: ts.CompilerHost,
51 │   basePath: string,
52 │   rootFileNames: string[],
53 │   sourceFiles: ts.SourceFile[],
54 │   printer: ts.Printer,
55 │   importRemapper?: ImportRemapper,
56 │   referenceLookupExcludedFiles?: RegExp,
57 │   declarationImportRemapper?: DeclarationImportsRemapper,
58 │ ) {
59 ▶   const filesToRemove = new Set<ts.SourceFile>();
60 ▶   const tracker = new ChangeTracker(printer, importRemapper);
61 │   const tsProgram = program.getTsProgram();
62 │   const typeChecker = tsProgram.getTypeChecker();
63 │   const templateTypeChecker = program.compiler.getTemplateTypeChecker();
64 ▶   const referenceResolver = new ReferenceResolver(
65 │     program,
66 │     host,
67 │     rootFileNames,
68 │     basePath,
69 │     referenceLookupExcludedFiles,
70 │   );
71 ▶   const removalLocations: RemovalLocations = {
72 ▶     arrays: new UniqueItemTracker<ts.ArrayLiteralExpression, ts.Node>(),
73 ▶     imports: new UniqueItemTracker<ts.NamedImports, ts.Node>(),
74 ▶     exports: new UniqueItemTracker<ts.NamedExports, ts.Node>(),
75 ▶     unknown: new Set<ts.Node>(),
76 │   };
77 ▶   const classesToRemove = new Set<ts.ClassDeclaration>();
78 ▶   const barrelExports = new UniqueItemTracker<ts.SourceFile, ts.ExportDeclaration>();
79 ▶   const componentImportArrays = new UniqueItemTracker<ts.ArrayLiteralExpression, ts.Node>();
80 ▶   const testArrays = new UniqueItemTracker<ts.ArrayLiteralExpression, ts.Node>();
81 │   const nodesToRemove = new Set<ts.Node>();
82 │ 
```

71〜76 行目の `removalLocations` が「参照を消す場所」の 4 つの入れ物です。配列（`arrays`）、import 文の `{ … }`（`imports`）、export 文の `{ … }`（`exports`）、どれでもない場所（`unknown`）。78 行目の `barrelExports` は「このファイルを `export *` している barrel（まとめ直すだけの index.ts）」、79〜80 行目はコンポーネントとテストの `imports` の配列で、ここに入った NgModule は消すのではなく中身で置き換えます（4 節の後半）。

📄 `angular/packages/core/schematics/ng-generate/standalone-migration/prune-modules.ts` L87–124 （▶ の行: 88–91, 94–95, 98, 100, 105, 112, 114, 122）

```ts
 87 │   sourceFiles.forEach(function walk(node: ts.Node) {
 88 ▶     if (ts.isClassDeclaration(node) && findNgModuleDecorator(node, typeChecker)) {
 89 ▶       allNgModules.add(node);
 90 ▶       if (canRemoveClass(node, typeChecker)) {
 91 ▶         candidateModules.add(node);
 92 │       }
 93 │     } else if (
 94 ▶       ts.isExportDeclaration(node) &&
 95 ▶       !node.exportClause &&
 96 │       node.moduleSpecifier &&
 97 │       ts.isStringLiteralLike(node.moduleSpecifier) &&
 98 ▶       node.moduleSpecifier.text.startsWith('.')
 99 │     ) {
100 ▶       const exportedSourceFile = typeChecker
101 │         .getSymbolAtLocation(node.moduleSpecifier)
102 │         ?.valueDeclaration?.getSourceFile();
103 │ 
104 │       if (exportedSourceFile) {
105 ▶         barrelExports.track(exportedSourceFile, node);
106 │       }
107 │     }
108 │     node.forEachChild(walk);
109 │   });
110 │ 
111 │   // Filter out modules that are exported by non-removable modules
112 ▶   for (const candidate of candidateModules) {
113 │     if (
114 ▶       isExportedByRetainedModule(
115 │         candidate,
116 │         allNgModules,
117 │         candidateModules,
118 │         templateTypeChecker,
119 │         typeChecker,
120 │       )
121 │     ) {
122 ▶       candidateModules.delete(candidate);
123 │     }
124 │   }
```

88〜92 行目、全ファイルの NgModule を `allNgModules` に、`canRemoveClass` を通るものを候補に入れます。93〜107 行目、`export * from './x'`（名前の並びが無く、相対パスのもの）を見つけたら、`'./x'` のファイルをキーに覚えます。112〜124 行目で、候補のうち「残る NgModule が export している」ものを候補から外します（3 節）。

📄 `angular/packages/core/schematics/ng-generate/standalone-migration/prune-modules.ts` L127–166 （▶ の行: 128, 137, 140, 151, 163–166）

```ts
127 │   for (const module of candidateModules) {
128 ▶     collectChangeLocations(
129 │       module,
130 │       removalLocations,
131 │       componentImportArrays,
132 │       testArrays,
133 │       templateTypeChecker,
134 │       referenceResolver,
135 │       program,
136 │     );
137 ▶     classesToRemove.add(module);
138 │   }
139 │ 
140 ▶   replaceInComponentImportsArray(
141 │     componentImportArrays,
142 │     classesToRemove,
143 │     removalLocations,
144 │     tracker,
145 │     typeChecker,
146 │     templateTypeChecker,
147 │     tsProgram,
148 │     declarationImportRemapper,
149 │   );
150 │ 
151 ▶   replaceInTestImportsArray(
152 │     testArrays,
153 │     removalLocations,
154 │     classesToRemove,
155 │     tracker,
156 │     typeChecker,
157 │     templateTypeChecker,
158 │     declarationImportRemapper,
159 │   );
160 │ 
161 │   // We collect all the places where we need to remove references first before generating the
162 │   // removal instructions since we may have to remove multiple references from one node.
163 ▶   removeArrayReferences(removalLocations.arrays, tracker);
164 ▶   removeImportReferences(removalLocations.imports, tracker);
165 ▶   removeExportReferences(removalLocations.exports, tracker);
166 ▶   addRemovalTodos(removalLocations.unknown, tracker);
```

📄 `angular/packages/core/schematics/ng-generate/standalone-migration/prune-modules.ts` L168–195 （▶ の行: 170, 174–175, 177–178, 185, 188–189, 191）

```ts
168 │   // Collect all the nodes to be removed before determining which files to delete since we need
169 │   // to know it ahead of time when deleting barrel files that export other barrel files.
170 ▶   (function trackNodesToRemove(nodes: Set<ts.Node>) {
171 │     for (const node of nodes) {
172 │       const sourceFile = node.getSourceFile();
173 │ 
174 ▶       if (!filesToRemove.has(sourceFile) && canRemoveFile(sourceFile, nodes)) {
175 ▶         const barrelExportsForFile = barrelExports.get(sourceFile);
176 │         nodesToRemove.add(node);
177 ▶         filesToRemove.add(sourceFile);
178 ▶         barrelExportsForFile && trackNodesToRemove(barrelExportsForFile);
179 │       } else {
180 │         nodesToRemove.add(node);
181 │       }
182 │     }
183 │   })(classesToRemove);
184 │ 
185 ▶   for (const node of nodesToRemove) {
186 │     const sourceFile = node.getSourceFile();
187 │ 
188 ▶     if (!filesToRemove.has(sourceFile) && canRemoveFile(sourceFile, nodesToRemove)) {
189 ▶       filesToRemove.add(sourceFile);
190 │     } else {
191 ▶       tracker.removeNode(node);
192 │     }
193 │   }
194 │ 
195 │   return {pendingChanges: tracker.recordChanges(), filesToRemove};
```

候補ごとに参照の場所を集め（128 行目、4 節）、コンポーネントとテストの配列を置き換え（140〜159 行目、4 節の後半）、残りの参照を消し（163〜165 行目）、どれでもない場所に TODO を書きます（166 行目）。170〜183 行目で消すノードを決め、174 行目の `canRemoveFile`（5 節）が「このファイルは丸ごと消せる」と言えばファイルを消す側に入れ、178 行目でそのファイルを `export *` している barrel の行も消すノードに足します（barrel の barrel もここの再帰でたどります）。185〜193 行目、ファイルごと消えないノードだけ `removeNode` します。

## 2. 消せるか：imports の中と、要素の数

📄 `angular/packages/core/schematics/ng-generate/standalone-migration/prune-modules.ts` L643–670 （▶ の行: 644, 646, 649–651, 654–655, 661–664, 666）

```ts
643 │   const literal = decorator.expression.arguments[0] as ts.ObjectLiteralExpression;
644 ▶   const imports = findLiteralProperty(literal, 'imports');
645 │ 
646 ▶   if (imports && isNonEmptyNgModuleProperty(imports)) {
647 │     // We can't remove the class if at least one import isn't identifier, because it may be a
648 │     // `ModuleWithProviders` which is the equivalent of having something in the `providers` array.
649 ▶     for (const dep of imports.initializer.elements) {
650 ▶       if (!ts.isIdentifier(dep)) {
651 ▶         return false;
652 │       }
653 │ 
654 ▶       const depDeclaration = findClassDeclaration(dep, typeChecker);
655 ▶       const depNgModule = depDeclaration
656 │         ? findNgModuleDecorator(depDeclaration, typeChecker)
657 │         : null;
658 │ 
659 │       // If any of the dependencies of the class is an `NgModule` that can't be removed, the class
660 │       // itself can't be removed either, because it may be part of a transitive dependency chain.
661 ▶       if (
662 ▶         depDeclaration !== null &&
663 ▶         depNgModule !== null &&
664 ▶         !canRemoveClass(depDeclaration, typeChecker)
665 │       ) {
666 ▶         return false;
667 │       }
668 │     }
669 │   }
670 │ 
```

`imports` の要素は全部識別子でなければなりません（650〜652 行目）。`RouterModule.forChild([])` のような呼び出しは `ModuleWithProviders` で、`providers` を持つのと同じだからです。識別子が NgModule を指すなら、その NgModule も消せなければ自分も消しません（661〜667 行目）。664 行目で `canRemoveClass` を自分で呼ぶ再帰で、通ったクラスを覚える仕組みはありません。記録の「互いに import し合う NgModule」の回は、この再帰が終わらず `RangeError: Maximum call stack size exceeded` で止まりました（Tree には何も書かれません）。もっとも、互いに import し合う NgModule は Angular のコンパイラでもエラーになる入力です（同じファイルを移行の前に `ngc` にかけると NG6002「NgModule "import" field contains a cycle」）。

📄 `angular/packages/core/schematics/ng-generate/standalone-migration/prune-modules.ts` L688–703 （▶ の行: 689–691, 698–701）

```ts
688 │ /**
689 ▶  * Checks whether a node is a non-empty property from an NgModule's metadata. This is defined as a
690 ▶  * property assignment with a static name, initialized to an array literal with more than one
691 ▶  * element.
692 │  * @param node Node to be checked.
693 │  */
694 │ function isNonEmptyNgModuleProperty(
695 │   node: ts.Node,
696 │ ): node is ts.PropertyAssignment & {name: ts.Identifier; initializer: ts.ArrayLiteralExpression} {
697 │   return (
698 ▶     ts.isPropertyAssignment(node) &&
699 ▶     ts.isIdentifier(node.name) &&
700 ▶     ts.isArrayLiteralExpression(node.initializer) &&
701 ▶     node.initializer.elements.length > 0
702 │   );
703 │ }
```

「空でない」の定義です。689〜691 行目のコメントは「要素が**1 つより多い**（more than one element）配列リテラル」と書いていますが、701 行目の実装は `length > 0`、つまり 1 つ以上です。実装のほうが正しく（`providers: [X]` を 1 つ持つ NgModule は残すべきなので）、食い違っているのはコメントです。

もう 1 つは配列リテラルでない値です。`providers: PROVIDERS` は 700 行目で外れて `false` になります。`canRemoveClass` の後半（[前の章](../ngmodule/18-ngmodule-to-standalone.md)で引いた部分）は、この関数が `true` を返す `declarations`・`providers`・`bootstrap` だけを「消せない理由」に数えるので、`providers: PROVIDERS` の NgModule は消せる側に入ります。そのすぐ上のコメントは「念のため、これらのプロパティが配列リテラルで初期化されていない NgModule は消さない（err on the side of caution）」と書いていて、実装と逆です（e7318fc758d、2023-01-25 の最初の版から同じ）。記録の「providers が変数」の回で、`CoreModule` はファイルごと消え、`FeatureModule` の `imports` からも外れました。`Logger` を provide する場所はどこにも残らないので、`FeatureModule` のコンストラクタの注入は実行時に失敗します（型の上では何も変わらないので、`ngc` は通ります）。

## 3. 残る NgModule が export している NgModule

📄 `angular/packages/core/schematics/ng-generate/standalone-migration/prune-modules.ts` L810–846 （▶ の行: 818, 820, 825, 829, 835, 837, 842, 846）

```ts
810 │ function isExportedByRetainedModule(
811 │   targetModule: ts.ClassDeclaration,
812 │   allNgModules: Set<ts.ClassDeclaration>,
813 │   removableModules: Set<ts.ClassDeclaration>,
814 │   templateTypeChecker: TemplateTypeChecker,
815 │   typeChecker: ts.TypeChecker,
816 │ ): boolean {
817 │   // Check all NgModules to see if any intrinsically non-removable module exports our target module
818 ▶   for (const ngModule of allNgModules) {
819 │     // Skip the target module itself
820 ▶     if (ngModule === targetModule) {
821 │       continue;
822 │     }
823 │ 
824 │     // Skip modules that are also candidates for removal - we only care about retained modules
825 ▶     if (removableModules.has(ngModule)) {
826 │       continue;
827 │     }
828 │ 
829 ▶     const moduleMeta = templateTypeChecker.getNgModuleMetadata(ngModule);
830 │     if (!moduleMeta) {
831 │       continue;
832 │     }
833 │ 
834 │     // Check if this retained module exports our target module
835 ▶     const exportsTargetModule = moduleMeta.exports.some((exp) => exp.node === targetModule);
836 │ 
837 ▶     if (exportsTargetModule) {
838 │       // This non-removable module exports our target module
839 │       // But we should only retain the target if the exporting module is "intrinsically" non-removable
840 │       // (i.e., has ModuleWithProviders or class members)
841 │       // not just non-removable because it has declarations/providers/bootstrap.
842 ▶       return isIntrinsicallyNonRemovable(ngModule, typeChecker);
843 │     }
844 │   }
845 │ 
846 ▶   return false;
```

📄 `angular/packages/core/schematics/ng-generate/standalone-migration/prune-modules.ts` L855–892 （▶ の行: 860–862, 864, 882, 885–886, 891）

```ts
855 │ function isIntrinsicallyNonRemovable(
856 │   ngModule: ts.ClassDeclaration,
857 │   typeChecker: ts.TypeChecker,
858 │ ): boolean {
859 │   // Check if module has class members
860 ▶   if (
861 ▶     ngModule.members.length > 0 &&
862 ▶     ngModule.members.some((member) => !isEmptyConstructor(member))
863 │   ) {
864 ▶     return true;
865 │   }
866 │ 
867 │   const decorator = findNgModuleDecorator(ngModule, typeChecker);
868 │   if (!decorator || !ts.isCallExpression(decorator.node.expression)) {
869 │     return false;
870 │   }
871 │ 
872 │   if (
873 │     decorator.node.expression.arguments.length === 0 ||
874 │     !ts.isObjectLiteralExpression(decorator.node.expression.arguments[0])
875 │   ) {
876 │     return false;
877 │   }
878 │ 
879 │   const literal = decorator.node.expression.arguments[0];
880 │ 
881 │   // Check for non-identifier imports (ModuleWithProviders)
882 ▶   const imports = findLiteralProperty(literal, 'imports');
883 │   if (imports && isNonEmptyNgModuleProperty(imports)) {
884 │     for (const dep of imports.initializer.elements) {
885 ▶       if (!ts.isIdentifier(dep)) {
886 ▶         return true; // Has ModuleWithProviders
887 │       }
888 │     }
889 │   }
890 │ 
891 ▶   return false;
892 │ }
```

0a5a2b768c5（2025-10-21「preserve transitive NgModule references when pruning」）で入った判定です。報告の #62865 は、`FormsModule.withConfig(…)` を import しているので残る `SharedModule` が `IconsModule` を export していて、`IconsModule` を消すと `SharedModule` を import しているコンポーネントの `<app-icon>` が分からなくなる、という形でした。818 行目から全 NgModule を回り、候補でない（残る）NgModule が対象を export していれば（835 行目）、842 行目で、その NgModule が「本質的に残る」（メンバがある、または `imports` に識別子でない要素がある、855〜892 行目）かを返します。

842 行目は、**最初に見つかった** export している NgModule の答えをそのまま返します。その NgModule が `providers` を持つだけで「本質的に残る」に当たらないと `false` が返り、後ろに本質的に残る NgModule があっても見ません。`allNgModules` の順はプログラムのファイルの順（tsconfig の `include` では名前の順）です。記録の最後の 3 つの回がそれです。#62865 の形だけなら `IconsModule` は残り、`providers` だけを持つ `LegacyModule` も `IconsModule` を export させると、ファイル名が `z-legacy.module.ts` なら残り、`a-legacy.module.ts` なら消えて、`some.ts` が `ngc` で NG8001 になりました。

## 4. 参照の場所を分け、コンポーネントとテストの imports は中身で置き換える

### 参照の場所を分ける

📄 `angular/packages/core/schematics/ng-generate/standalone-migration/prune-modules.ts` L207–228 （▶ の行: 216, 221–222, 225）

```ts
207 │ function collectChangeLocations(
208 │   ngModule: ts.ClassDeclaration,
209 │   removalLocations: RemovalLocations,
210 │   componentImportArrays: UniqueItemTracker<ts.ArrayLiteralExpression, ts.Node>,
211 │   testImportArrays: UniqueItemTracker<ts.ArrayLiteralExpression, ts.Node>,
212 │   templateTypeChecker: TemplateTypeChecker,
213 │   referenceResolver: ReferenceResolver,
214 │   program: NgtscProgram,
215 │ ) {
216 ▶   const refsByFile = referenceResolver.findReferencesInProject(ngModule.name!);
217 │   const tsProgram = program.getTsProgram();
218 │   const typeChecker = tsProgram.getTypeChecker();
219 │   const nodes = new Set<ts.Node>();
220 │ 
221 ▶   for (const [fileName, refs] of refsByFile) {
222 ▶     const sourceFile = tsProgram.getSourceFile(fileName);
223 │ 
224 │     if (sourceFile) {
225 ▶       offsetsToNodes(getNodeLookup(sourceFile), refs, nodes);
226 │     }
227 │   }
228 │ 
```

📄 `angular/packages/core/schematics/ng-generate/standalone-migration/prune-modules.ts` L229–267 （▶ の行: 230, 232, 234–235, 238, 242, 250–251, 257–259, 265）

```ts
229 │   for (const node of nodes) {
230 ▶     const closestArray = closestNode(node, ts.isArrayLiteralExpression);
231 │     if (closestArray) {
232 ▶       const closestAssignment = closestNode(closestArray, ts.isPropertyAssignment);
233 │ 
234 ▶       if (closestAssignment && isInImportsArray(closestAssignment, closestArray)) {
235 ▶         const closestCall = closestNode(closestAssignment, ts.isCallExpression);
236 │ 
237 │         if (closestCall) {
238 ▶           const closestDecorator = closestNode(closestCall, ts.isDecorator);
239 │           const closestClass = closestDecorator
240 │             ? closestNode(closestDecorator, ts.isClassDeclaration)
241 │             : null;
242 ▶           const directiveMeta = closestClass
243 │             ? templateTypeChecker.getDirectiveMetadata(closestClass)
244 │             : null;
245 │ 
246 │           // If the module was flagged as being removable, but it's still being used in a
247 │           // standalone component's `imports` array, it means that it was likely changed
248 │           // outside of the  migration and deleting it now will be breaking. Track it
249 │           // separately so it can be handled properly.
250 ▶           if (directiveMeta && directiveMeta.isComponent && directiveMeta.isStandalone) {
251 ▶             componentImportArrays.track(closestArray, node);
252 │             continue;
253 │           }
254 │ 
255 │           // If the module is removable and used inside a test's `imports`,
256 │           // we track it separately so it can be replaced with its `exports`.
257 ▶           const {testBed, catalyst} = getTestingImports(node.getSourceFile());
258 ▶           if (isTestCall(typeChecker, closestCall, testBed, catalyst)) {
259 ▶             testImportArrays.track(closestArray, node);
260 │             continue;
261 │           }
262 │         }
263 │       }
264 │ 
265 ▶       removalLocations.arrays.track(closestArray, node);
266 │       continue;
267 │     }
```

📄 `angular/packages/core/schematics/ng-generate/standalone-migration/prune-modules.ts` L269–282 （▶ の行: 269, 271, 275, 277, 281）

```ts
269 ▶     const closestImport = closestNode(node, ts.isNamedImports);
270 │     if (closestImport) {
271 ▶       removalLocations.imports.track(closestImport, node);
272 │       continue;
273 │     }
274 │ 
275 ▶     const closestExport = closestNode(node, ts.isNamedExports);
276 │     if (closestExport) {
277 ▶       removalLocations.exports.track(closestExport, node);
278 │       continue;
279 │     }
280 │ 
281 ▶     removalLocations.unknown.add(node);
282 │   }
```

216 行目、NgModule の名前の参照をプロジェクト全体から言語サービスで探し、225 行目でノードに戻します。分け方は次の順です。

1. **配列の中（230 行目）**

   その配列が `imports: [...]` の値で（234 行目）、デコレーターの引数の中にあり、そのクラスが standalone のコンポーネントなら（250 行目）コンポーネントの配列へ。`configureTestingModule(…)` の中なら（258 行目）テストの配列へ。それ以外の配列（他の NgModule の `imports`・`exports` など）は 265 行目で「配列から消す」へ。
2. **import 文の `{ … }` の中（269 行目）**

   import の名前を消す場所へ。
3. **export 文の `{ … }` の中（275 行目）**

   export の名前を消す場所へ。
4. **どれでもない（281 行目）**

   `REGISTRY = { ui: UiModule }` のようなオブジェクトの値、関数の引数など。自動では消せないので TODO を書く場所へ。

### コンポーネントとテストの imports は、中身で置き換える

📄 `angular/packages/core/schematics/ng-generate/standalone-migration/prune-modules.ts` L305–332 （▶ の行: 306, 313–314, 319, 322, 326–328）

```ts
305 │   for (const [array, toReplace] of componentImportArrays.getEntries()) {
306 ▶     const closestClass = closestNode(array, ts.isClassDeclaration);
307 │ 
308 │     if (!closestClass) {
309 │       continue;
310 │     }
311 │ 
312 │     const replacements = new UniqueItemTracker<ts.Node, Reference<NamedClassDeclaration>>();
313 ▶     const usedImports = new Set(
314 ▶       findTemplateDependencies(closestClass, templateTypeChecker, program).map((ref) => ref.node),
315 │     );
316 │     const nodesToRemove = new Set<ts.Node>();
317 │ 
318 │     for (const node of toReplace) {
319 ▶       const moduleDecl = findClassDeclaration(node, typeChecker);
320 │ 
321 │       if (moduleDecl) {
322 ▶         const moduleMeta = templateTypeChecker.getNgModuleMetadata(moduleDecl);
323 │ 
324 │         if (moduleMeta) {
325 │           let hasUsedExports = false;
326 ▶           moduleMeta.exports.forEach((exp) => {
327 ▶             if (usedImports.has(exp.node as NamedClassDeclaration)) {
328 ▶               replacements.track(node, exp as Reference<NamedClassDeclaration>);
329 │               hasUsedExports = true;
330 │             }
331 │           });
332 │ 
```

📄 `angular/packages/core/schematics/ng-generate/standalone-migration/prune-modules.ts` L333–364 （▶ の行: 334–336, 338, 342–343, 351, 356）

```ts
333 │           // If none of the module's exports are used, track the node for removal
334 ▶           if (!hasUsedExports) {
335 ▶             nodesToRemove.add(node);
336 ▶           } else if (ts.isIdentifier(node)) {
337 │             // Track the import statement for removal when replacing with exports
338 ▶             const symbol = typeChecker.getSymbolAtLocation(node);
339 │             const declarations = symbol?.declarations;
340 │             if (declarations) {
341 │               for (const declaration of declarations) {
342 ▶                 if (ts.isImportSpecifier(declaration)) {
343 ▶                   removalLocations.imports.track(declaration.parent, declaration);
344 │                 }
345 │               }
346 │             }
347 │           }
348 │         } else {
349 │           // It's unlikely not to have module metadata at this point, but just in
350 │           // case unmark the class for removal to reduce the chance of breakages.
351 ▶           classesToRemove.delete(moduleDecl);
352 │         }
353 │       }
354 │     }
355 │ 
356 ▶     replaceModulesInImportsArray(
357 │       array,
358 │       replacements,
359 │       nodesToRemove,
360 │       tracker,
361 │       templateTypeChecker,
362 │       importRemapper,
363 │     );
364 │   }
```

standalone のコンポーネントの `imports` に入っている NgModule は、313〜315 行目でテンプレートが実際に使ったクラスを集め、326〜331 行目で NgModule の `exports` のうち使われたものだけを置き換えの候補にします。1 つも使われていなければ 335 行目で配列から外すだけ、使われていれば 336〜347 行目でその NgModule の import 文の名前も消す場所に足します（d3e76b19560、2025-10-01、#64186）。記録の「exports だけの NgModule」の回で、`Home` の `imports: [UiModule]` が `[Button]` になり（`Card` はテンプレートで使っていない）、`'./ui'` からの import が `'./ui/button'` からの import に変わっています。

📄 `angular/packages/core/schematics/ng-generate/standalone-migration/prune-modules.ts` L390–428 （▶ の行: 397–400, 403–404, 409, 415, 420–421）

```ts
390 │     for (const node of toReplace) {
391 │       const moduleDecl = findClassDeclaration(node, typeChecker);
392 │ 
393 │       if (moduleDecl) {
394 │         const moduleMeta = templateTypeChecker.getNgModuleMetadata(moduleDecl);
395 │ 
396 │         if (moduleMeta) {
397 ▶           // Since we don't have access to the template type checker in tests,
398 ▶           // we copy over all the `exports` that aren't flagged for removal.
399 ▶           const exports = moduleMeta.exports.filter(
400 ▶             (exp) => !classesToRemove.has(exp.node as NamedClassDeclaration),
401 │           );
402 │ 
403 ▶           if (exports.length > 0) {
404 ▶             exports.forEach((exp) =>
405 │               replacements.track(node, exp as Reference<NamedClassDeclaration>),
406 │             );
407 │ 
408 │             // Track the import statement for removal when replacing with exports
409 ▶             if (ts.isIdentifier(node)) {
410 │               const symbol = typeChecker.getSymbolAtLocation(node);
411 │               const declarations = symbol?.declarations;
412 │               if (declarations) {
413 │                 for (const declaration of declarations) {
414 │                   if (ts.isImportSpecifier(declaration)) {
415 ▶                     removalLocations.imports.track(declaration.parent, declaration);
416 │                   }
417 │                 }
418 │               }
419 │             }
420 ▶           } else {
421 ▶             removalLocations.arrays.track(array, node);
422 │           }
423 │         } else {
424 │           // It's unlikely not to have module metadata at this point, but just in
425 │           // case unmark the class for removal to reduce the chance of breakages.
426 │           classesToRemove.delete(moduleDecl);
427 │         }
428 │       }
```

テストの側は 397〜398 行目のコメントのとおり型チェックの結果が無いので、`exports` のうち消されないものを**全部**入れます（399〜401 行目）。記録の `home.spec.ts` は `[Button, Card]` です（89256e68681、2024-11-13、#58627）。入れるものが無ければ 421 行目で配列から外すだけです。

📄 `angular/packages/core/schematics/ng-generate/standalone-migration/prune-modules.ts` L464–484 （▶ の行: 467–469, 475–476, 479, 481–482）

```ts
464 │   const newElements: ts.Expression[] = [];
465 │   const identifiers = new Set<string>();
466 │ 
467 ▶   for (const element of array.elements) {
468 ▶     if (ts.isIdentifier(element)) {
469 ▶       identifiers.add(element.text);
470 │     }
471 │   }
472 │ 
473 │   for (const element of array.elements) {
474 │     // Check if this element should be removed entirely (unused module)
475 ▶     if (nodesToRemove.has(element)) {
476 ▶       continue;
477 │     }
478 │ 
479 ▶     const replacementRefs = replacements.get(element);
480 │ 
481 ▶     if (!replacementRefs) {
482 ▶       newElements.push(element);
483 │       continue;
484 │     }
```

📄 `angular/packages/core/schematics/ng-generate/standalone-migration/prune-modules.ts` L486–513 （▶ の行: 489, 492, 501, 507–508, 513）

```ts
486 │     const potentialImports: PotentialImport[] = [];
487 │ 
488 │     for (const ref of replacementRefs) {
489 ▶       const importLocation = findImportLocation(
490 │         ref,
491 │         array,
492 ▶         PotentialImportMode.Normal,
493 │         templateTypeChecker,
494 │       );
495 │ 
496 │       if (importLocation) {
497 │         potentialImports.push(importLocation);
498 │       }
499 │     }
500 │ 
501 ▶     potentialImportsToExpressions(
502 │       potentialImports,
503 │       array.getSourceFile(),
504 │       tracker,
505 │       importRemapper,
506 │     ).forEach((expr) => {
507 ▶       if (!ts.isIdentifier(expr) || !identifiers.has(expr.text)) {
508 ▶         newElements.push(expr);
509 │       }
510 │     });
511 │   }
512 │ 
513 ▶   tracker.replaceNode(array, ts.factory.updateArrayLiteralExpression(array, newElements));
```

配列を作り直す `replaceModulesInImportsArray` です。467〜471 行目で配列に既にある識別子を覚え、489〜494 行目で各 export をどこから import するかを[第 2 回](02-migx-to-standalone.md)の `findImportLocation` で決め、507 行目で既にある名前は足しません。

## 5. 消し方：import 文、ファイル、TODO

📄 `angular/packages/core/schematics/ng-generate/standalone-migration/prune-modules.ts` L542–578 （▶ の行: 547, 550–551, 555–556, 567, 570, 575）

```ts
542 │ function removeImportReferences(
543 │   locations: UniqueItemTracker<ts.NamedImports, ts.Node>,
544 │   tracker: ChangeTracker,
545 │ ) {
546 │   for (const [namedImports, toRemove] of locations.getEntries()) {
547 ▶     const newElements = filterRemovedElements(namedImports.elements, toRemove);
548 │ 
549 │     // If no imports are left, we can try to drop the entire import.
550 ▶     if (newElements.length === 0) {
551 ▶       const importClause = closestNode(namedImports, ts.isImportClause);
552 │ 
553 │       // If the import clause has a name we can only drop then named imports.
554 │       // e.g. `import Foo, {ModuleToRemove} from './foo';` becomes `import Foo from './foo';`.
555 ▶       if (importClause && importClause.name) {
556 ▶         tracker.replaceNode(
557 │           importClause,
558 │           ts.factory.updateImportClause(
559 │             importClause,
560 │             importClause.isTypeOnly,
561 │             importClause.name,
562 │             undefined,
563 │           ),
564 │         );
565 │       } else {
566 │         // Otherwise we can drop the entire declaration.
567 ▶         const declaration = closestNode(namedImports, ts.isImportDeclaration);
568 │ 
569 │         if (declaration) {
570 ▶           tracker.removeNode(declaration);
571 │         }
572 │       }
573 │     } else {
574 │       // Otherwise we just drop the imported symbols and keep the declaration intact.
575 ▶       tracker.replaceNode(namedImports, ts.factory.updateNamedImports(namedImports, newElements));
576 │     }
577 │   }
578 │ }
```

import の名前を消して何も残らなければ、既定の import（`import Foo, { X }` の `Foo`）があれば 556〜563 行目で名前の並びだけを外し、無ければ 570 行目で import 文ごと消します。記録で、消えた import 文のところに空行が 1 つ残っているのは、文を消したあとの改行です。

📄 `angular/packages/core/schematics/ng-generate/standalone-migration/prune-modules.ts` L705–727 （▶ の行: 712–714, 718–720, 722, 726）

```ts
705 │ /**
706 │  * Determines if a file is safe to delete. A file is safe to delete if all it contains are
707 │  * import statements, class declarations that are about to be deleted and non-exported code.
708 │  * @param sourceFile File that is being checked.
709 │  * @param nodesToBeRemoved Nodes that are being removed as a part of the migration.
710 │  */
711 │ function canRemoveFile(sourceFile: ts.SourceFile, nodesToBeRemoved: Set<ts.Node>) {
712 ▶   for (const node of sourceFile.statements) {
713 ▶     if (ts.isImportDeclaration(node) || nodesToBeRemoved.has(node)) {
714 ▶       continue;
715 │     }
716 │ 
717 │     if (
718 ▶       ts.isExportDeclaration(node) ||
719 ▶       (ts.canHaveModifiers(node) &&
720 ▶         ts.getModifiers(node)?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword))
721 │     ) {
722 ▶       return false;
723 │     }
724 │   }
725 │ 
726 ▶   return true;
727 │ }
```

ファイルを消せるのは、文が import 文か消す予定のノードだけで、それ以外に `export` の付いた文が 1 つも無いときです。export していない関数や定数は一緒に消えます（spec の 2361 行目「should remove a module file where there is unexported code」）。

📄 `angular/packages/core/schematics/ng-generate/standalone-migration/prune-modules.ts` L729–763 （▶ の行: 736–739, 752, 757–758）

```ts
729 │ /**
730 │  * Gets whether an AST node contains another AST node.
731 │  * @param parent Parent node that may contain the child.
732 │  * @param child Child node that is being checked.
733 │  */
734 │ function contains(parent: ts.Node, child: ts.Node): boolean {
735 │   return (
736 ▶     parent === child ||
737 ▶     (parent.getSourceFile().fileName === child.getSourceFile().fileName &&
738 ▶       child.getStart() >= parent.getStart() &&
739 ▶       child.getStart() <= parent.getEnd())
740 │   );
741 │ }
742 │ 
743 │ /**
744 │  * Removes AST nodes from a node array.
745 │  * @param elements Array from which to remove the nodes.
746 │  * @param toRemove Nodes that should be removed.
747 │  */
748 │ function filterRemovedElements<T extends ts.Node>(
749 │   elements: ts.NodeArray<T>,
750 │   toRemove: Set<ts.Node>,
751 │ ): T[] {
752 ▶   return elements.filter((el) => {
753 │     for (const node of toRemove) {
754 │       // Check that the element contains the node, despite knowing with relative certainty that it
755 │       // does, because this allows us to unwrap some nodes. E.g. if we have `[((toRemove))]`, we
756 │       // want to remove the entire parenthesized expression, rather than just `toRemove`.
757 ▶       if (contains(el, node)) {
758 ▶         return false;
759 │       }
760 │     }
761 │     return true;
762 │   });
763 │ }
```

📄 `angular/packages/core/schematics/ng-generate/standalone-migration/prune-modules.ts` L765–792 （▶ の行: 768–770, 781, 783, 786, 788–789）

```ts
765 │ /** Returns whether a node as an empty constructor. */
766 │ function isEmptyConstructor(node: ts.Node): boolean {
767 │   return (
768 ▶     ts.isConstructorDeclaration(node) &&
769 ▶     node.parameters.length === 0 &&
770 ▶     (node.body == null || node.body.statements.length === 0)
771 │   );
772 │ }
773 │ 
774 │ /**
775 │  * Adds TODO comments to nodes that couldn't be removed manually.
776 │  * @param nodes Nodes to which to add the TODO.
777 │  * @param tracker Tracker in which to register the changes.
778 │  */
779 │ function addRemovalTodos(nodes: Set<ts.Node>, tracker: ChangeTracker) {
780 │   for (const node of nodes) {
781 ▶     // Note: the comment is inserted using string manipulation, instead of going through the AST,
782 │     // because this way we preserve more of the app's original formatting.
783 ▶     // Note: in theory this can duplicate comments if the module pruning runs multiple times on
784 │     // the same node. In practice it is unlikely, because the second time the node won't be picked
785 │     // up by the language service as a reference, because the class won't exist anymore.
786 ▶     tracker.insertText(
787 │       node.getSourceFile(),
788 ▶       node.getFullStart(),
789 ▶       ` /* TODO(standalone-migration): clean up removed NgModule reference manually. */ `,
790 │     );
791 │   }
792 │ }
```

配列から外すときは、要素がそのノードを**含む**か（736〜739 行目）で比べるので、`[((UiModule))]` のような括弧ごと外れます（754〜756 行目のコメント）。`isEmptyConstructor`（766〜772 行目）は引数も中身も無いコンストラクタで、これだけのクラスは消せます（記録の「残る NgModule」の回で `EmptyCtorModule` だけが消えています）。どれでもない場所には 786〜790 行目で `/* TODO(standalone-migration): clean up removed NgModule reference manually. */` を差し込みます。記録の `registry.ts` では import 文は消えたのに `UiModule` の参照は残るので、このファイルは移行のあとコンパイルできません。TODO はそれを手で直すための印です。

## 6. デモ：消える NgModule と残る NgModule

> **🧪 DEMO — prune-ng-modules の前後（記録）**
>
> 記録のスクリプト（`rec-prune.mjs`）が、形を変えた 7 つの小さなプロジェクトに、本物の `@angular/core` 22.2.7 の `standalone-migration` を `mode: 'prune-ng-modules'` で走らせました（Node v24.22.1）。最後の 3 つの回は、前と後のファイルを npm の `@angular/compiler-cli` 22.2.7 の `ngc --noEmit`（`strictTemplates`）にかけた結果も記録しています。
>
> ▶ [このデモはサイトで動かせます](https://angular-deep-dive-cyan.vercel.app/chapter/migx-prune-modules)

> [!WARNING]
> **ハマりどころ**
>
> prune の段が消すかどうかは NgModule のクラスの中身だけで決まり、その NgModule が実行時に何をしていたか（`exports` に並べたクラスがどこで使われているか、など）は 3 節の判定と 4 節のコンポーネントの配列でしか見ていません。ふつうの NgModule の `imports` に入っている NgModule は、4 節の後半の置き換えではなく、4 節の前半の「配列から消す」になります。手元で、`declarations: [Legacy]`・`imports: [UiModule]` の `LegacyModule`（`Legacy` は `standalone: false` で、テンプレートに `<ui-button>`）にこの段だけを走らせると、`UiModule` が消えて `LegacyModule` の `imports` が空になり、`ngc` は `legacy.ts` で NG8001 を出しました。同じファイルに 1 段目（convert-to-standalone）を先に走らせると、`Legacy` は standalone になって自分の `imports` に `Button` を直接持ち（[第 2 回](02-migx-to-standalone.md)）、続く prune の段で `LegacyModule` も `UiModule` も消えて、`ngc` は通りました。

## テストと直し方

spec は `test/standalone_migration_spec.ts` の `describe('standalone migration')`（16 行目）のうち、2165〜3758 行目の it がこのモードです。

| 約束 | it（行） |
| --- | --- |
| 消す・消さない（declarations・bootstrap・providers・ModuleWithProviders・メンバ・空のコンストラクタ・引数無し） | 2165・2223・2249・2275・2292・2308・2327・2346 |
| 連鎖（全部消える・providers で止まる・ModuleWithProviders で止まる） | 2397・2468・2525 |
| ファイルを消す・消さない、import と export と barrel | 2361・2580・2664・2745・2795・2866・2935・2968 |
| TODO のコメント | 3018 |
| コンポーネント・テストの imports を exports で置き換える | 3120・3204・3272・3317・3383・3443・3502・3587・3650・3704 |
| 残る NgModule が export している NgModule | 3758 |
| 互いに import し合う NgModule・export する NgModule が 2 つ・`providers` が配列リテラルでない | 無し |

📄 `走らせたコマンドと結果（../angular、8576f161ae4、2026-12-01）`

```
cd ~/angular-research/angular   # 8576f161ae4
pnpm bazel test //packages/core/schematics/test:test --nocache_test_results --test_output=all \
  "--test_arg=--filter=standalone migration"
# 117 specs（16 shard の合計）, 0 failures
//packages/core/schematics/test:test                                     PASSED in 3.8s
```

3 節の順番の問題を直すなら、`isExportedByRetainedModule` の 837〜843 行目を「本質的に残る NgModule が export していれば `true`、そうでなければ次の NgModule を見る」形にします。spec は 3758 行目の it の隣に、`providers` だけを持つ NgModule も同じ NgModule を export し、そのファイルが先に並ぶ形を足します（`IconsModule` が残ることを見る）。2 節の配列リテラルでない値は、`isNonEmptyNgModuleProperty` の 698〜701 行目を「配列リテラルなら要素が 1 つ以上、配列リテラルでなければ `true`」にすれば、コメントのとおり残る側になります（[第 2 回](02-migx-to-standalone.md)の `hasNgModuleMetadataElements` と同じ考え方）。spec は 2275 行目「should not remove a module that has providers」の隣に `providers: PROVIDERS` の it を足します。2 節の再帰を止めるなら、`canRemoveClass` に見たクラスの集合を渡し、見たことのあるクラスに来たら「消せない」と答える形が考えられます。

## 聞かれそうな質問

**Q. どんな NgModule が消えますか？**

`declarations`・`providers`・`bootstrap` が空の配列か無く、`imports` が識別子だけ（その先も消せる NgModule）で、メンバが空のコンストラクタだけの NgModule です（646〜669 行目と[前の章](../ngmodule/18-ngmodule-to-standalone.md)の後半）。さらに、本質的に残る NgModule に export されていないこと（112〜124 行目）。`providers: PROVIDERS` のような配列リテラルでない値は「空でない」に数えられず（700 行目）、消える側に入ります。

**Q. 消した NgModule を import していた standalone コンポーネントはどうなりますか？**

その NgModule の `exports` のうち、テンプレートが使っているクラスに置き換わります（305〜364 行目）。テストの `imports` では、消されない `exports` が全部入ります（397〜401 行目）。

**Q. ファイルごと消えるのはいつですか？**

import 文と消すノードのほかに `export` の付いた文が無いときです（711〜727 行目）。そのファイルを `export *` している barrel の行も消えます（178 行目）。

**Q. TODO のコメントが入るのはどこですか？**

配列・import 文・export 文のどれでもない参照です（281 行目）。オブジェクトの値や関数の引数などで、786〜790 行目でその前に差し込みます。

**Q. providers を持つ NgModule が export している NgModule は消えますか？**

消えます。3 節の判定が残すのは、メンバを持つか `imports` に呼び出しがある NgModule（855〜892 行目）が export している場合だけです。そのような NgModule が別にあっても、`providers` だけの NgModule が先に見つかると 842 行目で消す側になります。

## 読み終えて

- 消せる NgModule は中身で決める。`imports` の先は再帰で調べるが、循環は止められない。`providers` などが配列リテラルでないと、コメントと逆に「空」と同じ扱いになる。
- 参照は言語サービスで探し、配列・import・export・それ以外に分ける。standalone コンポーネントとテストの `imports` だけは中身で置き換える。
- ファイルは export の付いた文が残らなければ消え、barrel の行も一緒に消える。消せない参照には TODO を書く。
- #62865 のために足された判定は、最初に見つかった export 元の答えを返すので、ファイルの並び順で結果が変わる。

---

← 前: [宣言を standalone にする：to-standalone.ts](02-migx-to-standalone.md)  
次: [bootstrapModule を bootstrapApplication に：standalone-bootstrap.ts](04-migx-standalone-bootstrap.md) →
