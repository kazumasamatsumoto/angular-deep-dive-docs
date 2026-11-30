[目次](../README.md) › [マイグレーションの読み残し：standalone・制御フロー・inject・signal の移行を行で埋める](README.md) › 第 11 回 / 全 12 回

# クエリと output の移行の残り：signal-queries・output・model-output

> signal-queries-migration の宣言の書き直し（残す option・required の判断・override が落ちる修飾子）、移せないクエリの数え方と tsconfig をまたぐ合流、output-migration の設定・合流・テンプレートの .next の探し方、v22 の model-output が model() と同名の Change の output を見つけて input() と linkedSignal() に分ける入口。

angular/angular · 読了 約 12 分 · 発展 · [サイトで読む（デモが動きます）](https://angular-deep-dive-cyan.vercel.app/chapter/migx-queries-outputs)

---

この章で分かること: signal クエリへの移行が `@ViewChild` などの宣言を書き直すときに何を残して何を捨てるか、移せないクエリをどう数えて tsconfig をまたいでまとめるか。output への移行の設定・合流・テンプレートの `.next` の探し方の残りと、v22 の `model-output` が `model()` を `input()` と `linkedSignal()` に分ける入口です。宣言の修飾子・import の削除・名前の衝突で、型検査が通らなくなる入力を記録で確かめます。

読む対象は `packages/core/schematics/migrations/` の `signal-queries-migration/`（`convert_query_property.ts`・`identify_queries.ts`・`migration.ts`・`property_accesses.ts`）、`output-migration/`（`output-migration.ts`・`output_helpers.ts`）、`model-output/`（`index.ts`・`migration.ts`）の、まだ引かれていない行です。移行の筋は[signal クエリの章](../mig/10-mig-signal-queries.md)・[output() の章](../mig/11-mig-output.md)・[v22 の ng update（2）の章](../mig/18-mig-v22-safe-navigation.md)にあり、参照の書き換えの部品は[第 9 回](09-migx-signal-input-internals.md)と共通です。

1. [1. standalone への移行の入口](01-migx-standalone-modes.md)
2. [2. 宣言を standalone にする](02-migx-to-standalone.md)
3. [3. 要らなくなった NgModule を消す](03-migx-prune-modules.md)
4. [4. bootstrapApplication に切り替える](04-migx-standalone-bootstrap.md)
5. [5. 制御フローへの移行の解析](05-migx-control-flow-parse.md)
6. [6. @if・@for・@switch を書く](06-migx-control-flow-blocks.md)
7. [7. inject() への移行の分析](07-migx-inject-analysis.md)
8. [8. inject() への移行の書き換え](08-migx-inject-rewrite.md)
9. [9. signal input への移行の内側](09-migx-signal-input-internals.md)
10. [10. ngClass と ngStyle](10-migx-ngclass-ngstyle.md)
11. **11. クエリと output の移行の残り**（この章）
12. [12. spec と issue](12-migx-tests-issues.md)

## 1. クエリの宣言を書き直す：残すもの・捨てるもの

📄 `angular/packages/core/schematics/migrations/signal-queries-migration/convert_query_property.ts` L20–54 （▶ の行: 22–23, 26, 30, 32, 37, 49, 52）

```ts
20 │  *
21 │  *    @ViewChild()
22 ▶  *       --> static is gone!
23 ▶  *       --> read stays
24 │  *
25 │  *    @ViewChildren()
26 ▶  *       --> emitDistinctChangesOnly is gone!
27 │  *       --> read stays
28 │  *
29 │  *    @ContentChild()
30 ▶  *       --> descendants stays
31 │  *       --> read stays
32 ▶  *       --> static is gone!
33 │  *
34 │  *    @ContentChildren()
35 │  *       --> descendants stays
36 │  *       --> read stays
37 ▶  *       --> emitDistinctChangesOnly is gone!
38 │  */
39 │ export function computeReplacementsToMigrateQuery(
40 │   node: ts.PropertyDeclaration,
41 │   metadata: ExtractedQuery,
42 │   importManager: ImportManager,
43 │   info: ProgramInfo,
44 │   printer: ts.Printer,
45 │   options: ts.CompilerOptions,
46 │   checker: ts.TypeChecker,
47 │ ): Replacement[] {
48 │   const sf = node.getSourceFile();
49 ▶   let newQueryFn = importManager.addImport({
50 │     requestedFile: sf,
51 │     exportModuleSpecifier: '@angular/core',
52 ▶     exportSymbolName: metadata.kind,
53 │   });
54 │ 
```

関数の前のコメントが、4 つのクエリの option の行き先の表です。`static` と `emitDistinctChangesOnly` は消え、`read` と `descendants` は残ります（引数の組み立ては[signal クエリの章](../mig/10-mig-signal-queries.md)の引用）。49〜53 行目で `viewChild` などの関数を import に足します。記録の「{static: true} と ?」は `viewChild('ref', { read: ElementRef })` になりました。

📄 `angular/packages/core/schematics/migrations/signal-queries-migration/convert_query_property.ts` L91–114 （▶ の行: 92–95, 104–108, 110, 112）

```ts
 91 │ 
 92 ▶   const strictNullChecksEnabled = options.strict === true || options.strictNullChecks === true;
 93 ▶   const strictPropertyInitialization =
 94 ▶     options.strict === true || options.strictPropertyInitialization === true;
 95 ▶   let isRequired = node.exclamationToken !== undefined;
 96 │ 
 97 │   // If we come across an application with strict null checks enabled, but strict
 98 │   // property initialization is disabled, there are two options:
 99 │   //   - Either the query is already typed to include `undefined` explicitly,
100 │   //     in which case an option query makes sense.
101 │   //   - OR, the query is not typed to include `undefined`. In which case, the query
102 │   //     should be marked as required to not break the app. The user-code throughout
103 │   //     the application (given strict null checks) already assumes non-nullable!
104 ▶   if (
105 ▶     strictNullChecksEnabled &&
106 ▶     !strictPropertyInitialization &&
107 ▶     node.initializer === undefined &&
108 ▶     node.questionToken === undefined &&
109 │     type !== undefined &&
110 ▶     !checker.isTypeAssignableTo(checker.getUndefinedType(), checker.getTypeFromTypeNode(type))
111 │   ) {
112 ▶     isRequired = true;
113 │   }
114 │ 
```

`.required` にするかは、95 行目の `!`（確定代入の印）が基本です。104〜113 行目は、`strictNullChecks` はあるのに `strictPropertyInitialization` が無いアプリの特別扱いで、初期値も `?` も無く、型が `undefined` を許さないなら、利用者のコードは「必ずある」と思って書いているので `required` にします（97〜103 行目のコメント）。記録の「strictNullChecks だけ（! なし）」が `viewChild.required<ElementRef>('ref')` になったのはこの行です。

📄 `angular/packages/core/schematics/migrations/signal-queries-migration/convert_query_property.ts` L153–189 （▶ の行: 154–156, 158–159, 162–164, 167, 174–175, 185–187）

```ts
153 │ 
154 ▶   const accessibilityModifier = getAccessibilityModifier(node);
155 ▶   let modifiers: (ts.ModifierLike | ts.ModifierToken<ts.SyntaxKind.ReadonlyKeyword>)[] = [
156 ▶     ts.factory.createModifier(ts.SyntaxKind.ReadonlyKeyword),
157 │   ];
158 ▶   if (accessibilityModifier) {
159 ▶     modifiers = [accessibilityModifier, ...modifiers];
160 │   }
161 │ 
162 ▶   const updated = ts.factory.createPropertyDeclaration(
163 ▶     modifiers,
164 ▶     node.name,
165 │     undefined,
166 │     undefined,
167 ▶     call,
168 │   );
169 │ 
170 │   return [
171 │     new Replacement(
172 │       projectFile(node.getSourceFile(), info),
173 │       new TextUpdate({
174 ▶         position: node.getStart(),
175 ▶         end: node.getEnd(),
176 │         toInsert: printer.printNode(ts.EmitHint.Unspecified, updated, sf),
177 │       }),
178 │     ),
179 │   ];
180 │ }
181 │ 
182 │ function getAccessibilityModifier(node: ts.PropertyDeclaration): ts.ModifierLike | undefined {
183 │   return node.modifiers?.find(
184 │     (mod) =>
185 ▶       mod.kind === ts.SyntaxKind.PublicKeyword ||
186 ▶       mod.kind === ts.SyntaxKind.PrivateKeyword ||
187 ▶       mod.kind === ts.SyntaxKind.ProtectedKeyword,
188 │   );
189 │ }
```

新しい宣言の修飾子は、154〜160 行目の「アクセス修飾子（`public`・`private`・`protected`）と `readonly`」だけです。`override` は持っていきません。記録の「親も子もクエリ（override）」は、親子のどちらも移って子の `override` が消え、`noImplicitOverride` の tsconfig で TS4114 になりました。置き換えの範囲は 174・175 行目の `getStart()` から `getEnd()` なので、宣言の前のコメントは残ります（spec の 1303 行目）。

## 2. 移せないクエリを数え、tsconfig をまたいでまとめる

📄 `angular/packages/core/schematics/migrations/signal-queries-migration/identify_queries.ts` L77–106 （▶ の行: 81, 89–90, 94–95, 98, 101–102）

```ts
 77 │ 
 78 │   let queryInfo: R3QueryMetadata | null = null;
 79 │ 
 80 │   try {
 81 ▶     queryInfo = extractDecoratorQueryMetadata(
 82 │       node,
 83 │       decorator.name,
 84 │       decorator.args ?? [],
 85 │       node.name.text,
 86 │       reflector,
 87 │       evaluator,
 88 │     );
 89 ▶   } catch (e) {
 90 ▶     if (!(e instanceof FatalDiagnosticError)) {
 91 │       throw e;
 92 │     }
 93 │ 
 94 ▶     console.error(`Skipping query: ${e.node.getSourceFile().fileName}: ${e.toString()}`);
 95 ▶     return null;
 96 │   }
 97 │ 
 98 ▶   return {
 99 │     id,
100 │     kind,
101 ▶     args: decorator.args ?? [],
102 ▶     queryInfo,
103 │     node: node as typeof node & {parent: ts.ClassDeclaration},
104 │     fieldDecorators: decorators,
105 │   };
106 │ }
```

クエリのメタデータはコンパイラ本体の `extractDecoratorQueryMetadata` で読みます（81 行目）。読めない（`FatalDiagnosticError`）なら 94 行目でエラーを出して `null`、つまり「クエリではない」として返します（7e785588a72 で入りました。spec の 1336 行目は「例外で止まらない」ことだけを見ます）。「クエリではない」ものは、移行の段階の import の片付け（[signal クエリの章](../mig/10-mig-signal-queries.md)の引用、migration.ts の 578〜596 行目）の数にも入りません。記録の「static が静的に決まらないクエリと、ふつうのクエリ」は、`{static: isStatic}` のクエリが残り、隣のクエリが移ったので `ViewChild` の import が消えて TS2552 です。[第 9 回](09-migx-signal-input-internals.md)の 1 節の transform と同じ形です。

📄 `angular/packages/core/schematics/migrations/signal-queries-migration/migration.ts` L250–281 （▶ の行: 250–251, 257–261, 265, 269–270, 280）

```ts
250 ▶     const inheritanceGraph = new InheritanceGraph(checker).expensivePopulate(info.sourceFiles);
251 ▶     checkIncompatiblePatterns(
252 │       inheritanceGraph,
253 │       checker,
254 │       groupedAstVisitor,
255 │       {
256 │         ...allFieldsOrKnownQueries,
257 ▶         isFieldIncompatible: (f) =>
258 ▶           res.potentialProblematicQueries[f.key]?.fieldReason !== null ||
259 ▶           res.potentialProblematicQueries[f.key]?.classReason !== null,
260 ▶         markClassIncompatible: (clazz, reason) => {
261 ▶           for (const field of clazz.members) {
262 │             const key = getUniqueIDForClassProperty(field, info);
263 │             if (key !== null) {
264 │               res.potentialProblematicQueries[key] ??= {classReason: null, fieldReason: null};
265 ▶               res.potentialProblematicQueries[key].classReason = reason;
266 │             }
267 │           }
268 │         },
269 ▶         markFieldIncompatible: (f, incompatibility) =>
270 ▶           markFieldIncompatibleInMetadata(
271 │             res.potentialProblematicQueries,
272 │             f.key,
273 │             incompatibility.reason,
274 │           ),
275 │       },
276 │       () => Array.from(classesWithFilteredQueries),
277 │     );
278 │ 
279 │     this.config.reportProgressFn?.(60, 'Scanning for references and problematic patterns..');
280 ▶     groupedAstVisitor.execute();
281 │ 
```

signal input の移行と同じ `InheritanceGraph`（[第 9 回](09-migx-signal-input-internals.md)の 2 節）と `checkIncompatiblePatterns` を使い、結果を `potentialProblematicQueries` に「フィールドの理由」と「クラスの理由」に分けて書きます。260〜268 行目、クラスの理由はクラスの全部のメンバーに付けます。記録の「親はクエリでない（override）」は、親のフィールドが移らないので「superclass field is not migrated」の TODO で残りました。

📄 `angular/packages/core/schematics/migrations/signal-queries-migration/migration.ts` L324–361 （▶ の行: 331–333, 337–338, 344, 349, 354–355, 358–359）

```ts
324 │     const combined: CompilationUnitData = {
325 │       knownQueryFields: {},
326 │       potentialProblematicQueries: {},
327 │       potentialProblematicReferenceForMultiQueries: {},
328 │       reusableAnalysisReferences: null,
329 │     };
330 │ 
331 ▶     for (const unit of [unitA, unitB]) {
332 ▶       for (const [id, value] of Object.entries(unit.knownQueryFields)) {
333 ▶         combined.knownQueryFields[id as ClassFieldUniqueKey] = value;
334 │       }
335 │ 
336 │       for (const [id, info] of Object.entries(unit.potentialProblematicQueries)) {
337 ▶         if (info.fieldReason !== null) {
338 ▶           markFieldIncompatibleInMetadata(
339 │             combined.potentialProblematicQueries,
340 │             id as ClassFieldUniqueKey,
341 │             info.fieldReason,
342 │           );
343 │         }
344 ▶         if (info.classReason !== null) {
345 │           combined.potentialProblematicQueries[id as ClassFieldUniqueKey] ??= {
346 │             classReason: null,
347 │             fieldReason: null,
348 │           };
349 ▶           combined.potentialProblematicQueries[id as ClassFieldUniqueKey].classReason =
350 │             info.classReason;
351 │         }
352 │       }
353 │ 
354 ▶       for (const id of Object.keys(unit.potentialProblematicReferenceForMultiQueries)) {
355 ▶         combined.potentialProblematicReferenceForMultiQueries[id as ClassFieldUniqueKey] = true;
356 │       }
357 │ 
358 ▶       if (unit.reusableAnalysisReferences !== null) {
359 ▶         combined.reusableAnalysisReferences = unit.reusableAnalysisReferences;
360 │       }
361 │     }
```

📄 `angular/packages/core/schematics/migrations/signal-queries-migration/migration.ts` L466–493 （▶ の行: 468–469, 477–478, 480）

```ts
466 │     // Set of all queries in the program. Useful for speeding up reference
467 │     // lookups below.
468 ▶     const fieldNamesToConsiderForReferenceLookup = new Set(
469 ▶       Object.values(globalMetadata.knownQueryFields).map((f) => f.fieldName),
470 │     );
471 │ 
472 │     // Find all references.
473 │     const groupedAstVisitor = new GroupedTsAstVisitor(sourceFiles);
474 │ 
475 │     // Re-use previous reference result if available, instead of
476 │     // looking for references which is quite expensive.
477 ▶     if (globalMetadata.reusableAnalysisReferences !== null) {
478 ▶       referenceResult.references = globalMetadata.reusableAnalysisReferences;
479 │     } else {
480 ▶       groupedAstVisitor.register(
481 │         createFindAllSourceFileReferencesVisitor(
482 │           info,
483 │           checker,
484 │           reflector,
485 │           resourceLoader,
486 │           evaluator,
487 │           templateTypeChecker,
488 │           knownQueries,
489 │           fieldNamesToConsiderForReferenceLookup,
490 │           referenceResult,
491 │         ).visitor,
492 │       );
493 │     }
```

📄 `angular/packages/core/schematics/migrations/signal-queries-migration/migration.ts` L611–647 （▶ の行: 611, 613, 618–619, 624–627, 629, 632）

```ts
611 ▶     for (const query of Object.values(globalMetadata.knownQueryFields)) {
612 │       queriesCount++;
613 ▶       if (query.isMulti) {
614 │         multiQueries++;
615 │       }
616 │     }
617 │ 
618 ▶     for (const [id, info] of Object.entries(globalMetadata.problematicQueries)) {
619 ▶       if (globalMetadata.knownQueryFields[id as ClassFieldUniqueKey] === undefined) {
620 │         continue;
621 │       }
622 │ 
623 │       // Do not count queries that were forcibly ignored via best effort mode.
624 ▶       if (
625 ▶         this.config.bestEffortMode &&
626 ▶         (info.fieldReason === null ||
627 ▶           !nonIgnorableFieldIncompatibilities.includes(info.fieldReason))
628 │       ) {
629 ▶         continue;
630 │       }
631 │ 
632 ▶       incompatibleQueries++;
633 │ 
634 │       if (info.classReason !== null) {
635 │         const reasonName = ClassIncompatibilityReason[info.classReason];
636 │         const key = `incompat-class-${reasonName}` as const;
637 │         classIncompatibleCounts[key] ??= 0;
638 │         classIncompatibleCounts[key]++;
639 │       }
640 │ 
641 │       if (info.fieldReason !== null) {
642 │         const reasonName = FieldIncompatibilityReason[info.fieldReason];
643 │         const key = `incompat-field-${reasonName}` as const;
644 │         fieldIncompatibleCounts[key] ??= 0;
645 │         fieldIncompatibleCounts[key]++;
646 │       }
647 │     }
```

1. **331〜361 行目：combine**

   2 つの tsconfig の結果を合わせます。フィールドの理由は `markFieldIncompatibleInMetadata` で（既にあれば `pickFieldIncompatibility` で 1 つを選ぶ。[signal クエリの章](../mig/10-mig-signal-queries.md)の引用）、クラスの理由は後から来たもので上書きします。358・359 行目の「分析で見つけた参照」は、どちらかにあれば持ち越します。
2. **477・478 行目：参照を探し直さない**

   tsconfig が 1 つ（`assumeNonBatch`）なら、分析の段階の参照の結果を移行の段階でそのまま使います（「参照を探すのはとても高い」というコメント）。
3. **618〜647 行目：数**

   best-effort のときは、無視できない理由（`nonIgnorableFieldIncompatibilities`）以外のクエリを数えません（624〜629 行目）。ログの「Migrated 1/1 queries.」はこの数から作るので、2 節の「クエリではない」ものは分母にも入りません。

## 3. output：設定・合流・テンプレートの .next

📄 `angular/packages/core/schematics/migrations/output-migration/output-migration.ts` L58–83 （▶ の行: 62–63, 65–68, 70, 79–82）

```ts
58 │ export interface MigrationConfig {
59 │   /**
60 │    * Whether the given output definition should be migrated.
61 │    *
62 ▶    * Treating an output as non-migrated means that no references to it are
63 ▶    * migrated, nor the actual declaration (if it's part of the sources).
64 │    *
65 ▶    * If no function is specified here, the migration will migrate all
66 ▶    * output and references it discovers in compilation units. This is the
67 ▶    * running assumption for batch mode and LSC mode where the migration
68 ▶    * assumes all seen output are migrated.
69 │    */
70 ▶   shouldMigrate?: (definition: ClassFieldDescriptor, containingFile: ProjectFile) => boolean;
71 │ }
72 │ 
73 │ export interface OutputMigrationData {
74 │   file: ProjectFile;
75 │   replacements: Replacement[];
76 │ }
77 │ 
78 │ export interface CompilationUnitData {
79 ▶   problematicDeclarationCount: number;
80 ▶   outputFields: Record<ClassFieldUniqueKey, OutputMigrationData>;
81 ▶   problematicUsages: Record<ClassFieldUniqueKey, true>;
82 ▶   importReplacements: Record<ProjectFileID, {add: Replacement[]; addAndRemove: Replacement[]}>;
83 │ }
```

📄 `angular/packages/core/schematics/migrations/output-migration/output-migration.ts` L112–133 （▶ の行: 114–116, 118, 120, 122–124）

```ts
112 │ 
113 │     const knownFields: KnownFields<ClassFieldDescriptor> = {
114 ▶       // Note: We don't support cross-target migration of `Partial<T>` usages.
115 ▶       // This is an acceptable limitation for performance reasons.
116 ▶       shouldTrackClassReference: () => false,
117 │       attemptRetrieveDescriptorFromSymbol: (s) => {
118 ▶         const propDeclaration = getTargetPropertyDeclaration(s);
119 │         if (propDeclaration !== null) {
120 ▶           const classFieldID = getUniqueIdForProperty(info, propDeclaration);
121 │           if (classFieldID !== null) {
122 ▶             return {
123 ▶               node: propDeclaration,
124 ▶               key: classFieldID,
125 │             };
126 │           }
127 │         }
128 │         return null;
129 │       },
130 │     };
131 │ 
132 │     let isTestFile = false;
133 │ 
```

📄 `angular/packages/core/schematics/migrations/output-migration/output_helpers.ts` L113–133 （▶ の行: 116–118, 128–130, 132）

```ts
113 │ export function getTargetPropertyDeclaration(
114 │   targetSymbol: ts.Symbol,
115 │ ): ts.PropertyDeclaration | null {
116 ▶   const valDeclaration = targetSymbol.valueDeclaration;
117 ▶   if (valDeclaration !== undefined && ts.isPropertyDeclaration(valDeclaration)) {
118 ▶     return valDeclaration;
119 │   }
120 │   return null;
121 │ }
122 │ 
123 │ /** Returns Angular `@Output` decorator or null when a given property declaration is not an @Output */
124 │ export function getOutputDecorator(
125 │   node: ts.PropertyDeclaration,
126 │   reflector: ReflectionHost,
127 │ ): Decorator | null {
128 ▶   const decorators = reflector.getDecoratorsOfDeclaration(node);
129 ▶   const ngDecorators =
130 ▶     decorators !== null ? getAngularDecorators(decorators, ['Output'], /* isCore */ false) : [];
131 │ 
132 ▶   return ngDecorators.length > 0 ? ngDecorators[0] : null;
133 │ }
```

`shouldMigrate` が無ければ見つけた output を全部移す、というのが 65〜68 行目の前提です。参照の探し方は signal input の部品（`createFindAllSourceFileReferencesVisitor`）に、output 用の `KnownFields` を渡して使います。116 行目、`Partial<T>` のようなクラスの型の参照は追いません（114・115 行目のコメントは「性能のため」）。118 行目の `getTargetPropertyDeclaration` はシンボルの値の宣言がプロパティのときだけ、130 行目は @angular/core の `Output` だけを数えます。

📄 `angular/packages/core/schematics/migrations/output-migration/output-migration.ts` L328–363 （▶ の行: 336–337, 339–340, 343, 345, 348, 351, 354）

```ts
328 │     const outputFields: Record<ClassFieldUniqueKey, OutputMigrationData> = {};
329 │     const importReplacements: Record<
330 │       ProjectFileID,
331 │       {add: Replacement[]; addAndRemove: Replacement[]}
332 │     > = {};
333 │     const problematicUsages: Record<ClassFieldUniqueKey, true> = {};
334 │     let problematicDeclarationCount = 0;
335 │ 
336 ▶     for (const unit of [unitA, unitB]) {
337 ▶       for (const declIdStr of Object.keys(unit.outputFields)) {
338 │         const declId = declIdStr as ClassFieldUniqueKey;
339 ▶         // THINK: detect clash? Should we have an utility to merge data based on unique IDs?
340 ▶         outputFields[declId] = unit.outputFields[declId];
341 │       }
342 │ 
343 ▶       for (const fileIDStr of Object.keys(unit.importReplacements)) {
344 │         const fileID = fileIDStr as ProjectFileID;
345 ▶         importReplacements[fileID] = unit.importReplacements[fileID];
346 │       }
347 │ 
348 ▶       problematicDeclarationCount += unit.problematicDeclarationCount;
349 │     }
350 │ 
351 ▶     for (const unit of [unitA, unitB]) {
352 │       for (const declIdStr of Object.keys(unit.problematicUsages)) {
353 │         const declId = declIdStr as ClassFieldUniqueKey;
354 ▶         problematicUsages[declId] = unit.problematicUsages[declId];
355 │       }
356 │     }
357 │ 
358 │     return confirmAsSerializable({
359 │       problematicDeclarationCount,
360 │       outputFields,
361 │       importReplacements,
362 │       problematicUsages,
363 │     });
```

📄 `angular/packages/core/schematics/migrations/output-migration/output-migration.ts` L439–453 （▶ の行: 445–447, 452）

```ts
439 │ function addOutputReplacement(
440 │   outputFieldReplacements: Record<ClassFieldUniqueKey, OutputMigrationData>,
441 │   outputId: ClassFieldUniqueKey,
442 │   file: ProjectFile,
443 │   ...replacements: Replacement[]
444 │ ): void {
445 ▶   let existingReplacements = outputFieldReplacements[outputId];
446 ▶   if (existingReplacements === undefined) {
447 ▶     outputFieldReplacements[outputId] = existingReplacements = {
448 │       file: file,
449 │       replacements: [],
450 │     };
451 │   }
452 ▶   existingReplacements.replacements.push(...replacements);
453 │ }
```

output の置き換えは output の ID ごとに集め（`addOutputReplacement`）、最後に「問題のある使い方」の無い ID のものだけを使います（[output() の章](../mig/11-mig-output.md)の migrate）。combine は 340 行目で同じ ID を後から来たもので上書きし、339 行目のコメントは「衝突を見つけるべきか？」と THINK のまま残っています。ID は ファイル@@クラス@@名前 で、22.2.7 の bundle では `.d.ts` を `.ts` に揃える修正（新しい本家の baa916d129d）が入っていました。

📄 `angular/packages/core/schematics/migrations/output-migration/output_helpers.ts` L165–202 （▶ の行: 166–167, 169, 172, 176, 189, 193, 197–198, 201）

```ts
165 │ ): PropertyRead | null {
166 ▶   const readFromPath = ref.from.readAstPath.at(-1) as PropertyRead | AST | undefined;
167 ▶   const parentRead = ref.from.readAstPath.at(-2) as PropertyRead | AST | undefined;
168 │ 
169 ▶   if (ref.from.read !== readFromPath) {
170 │     return null;
171 │   }
172 ▶   if (!(parentRead instanceof PropertyRead) || parentRead.name !== fieldName) {
173 │     return null;
174 │   }
175 │ 
176 ▶   return parentRead;
177 │ }
178 │ 
179 │ /**
180 │  * Gets whether the given reference is accessed to call the
181 │  * specified function on it.
182 │  *
183 │  * E.g. whether `<my-read>.toArray()` is detected.
184 │  */
185 │ export function checkNonTsReferenceCallsField(
186 │   ref: TemplateReference<ClassFieldDescriptor> | HostBindingReference<ClassFieldDescriptor>,
187 │   fieldName: string,
188 │ ): PropertyRead | null {
189 ▶   const propertyAccess = checkNonTsReferenceAccessesField(ref, fieldName);
190 │   if (propertyAccess === null) {
191 │     return null;
192 │   }
193 ▶   const accessIdx = ref.from.readAstPath.indexOf(propertyAccess);
194 │   if (accessIdx === -1) {
195 │     return null;
196 │   }
197 ▶   const potentialRead = ref.from.readAstPath[accessIdx];
198 ▶   if (potentialRead === undefined) {
199 │     return null;
200 │   }
201 ▶   return potentialRead as PropertyRead;
202 │ }
```

📄 `angular/packages/core/schematics/migrations/signal-queries-migration/property_accesses.ts` L99–122 （▶ の行: 105, 113, 117–118, 121）

```ts
 99 │ /**
100 │  * Gets whether the given reference is accessed to call the
101 │  * specified function on it.
102 │  *
103 │  * E.g. whether `<my-read>.toArray()` is detected.
104 │  */
105 ▶ export function checkNonTsReferenceCallsField(
106 │   ref: TemplateReference<ClassFieldDescriptor> | HostBindingReference<ClassFieldDescriptor>,
107 │   fieldName: string,
108 │ ): (Call & {receiver: PropertyRead}) | null {
109 │   const propertyAccess = checkNonTsReferenceAccessesField(ref, fieldName);
110 │   if (propertyAccess === null) {
111 │     return null;
112 │   }
113 ▶   const accessIdx = ref.from.readAstPath.indexOf(propertyAccess);
114 │   if (accessIdx === -1) {
115 │     return null;
116 │   }
117 ▶   const potentialCall = ref.from.readAstPath[accessIdx - 1];
118 ▶   if (potentialCall === undefined || !(potentialCall instanceof Call)) {
119 │     return null;
120 │   }
121 ▶   return potentialCall as Call & {receiver: PropertyRead};
122 │ }
```

テンプレートの `(click)="saved.next('x')"` の `.next` を探すのは `checkNonTsReferenceCallsField` です。関数の上の TODO（「code duplication with signals migration」）のとおり、クエリの移行の同じ名前の関数（property\_accesses.ts）の写しですが、中身が違います。クエリの側は 117・118 行目で、読み取りの 1 つ外側（`accessIdx - 1`）が `Call` かを確かめます。output の側は 197 行目で `readAstPath[accessIdx]`、つまり見つけたプロパティの読み取りそのものを返し、呼び出しかどうかを見ません。名前と 183 行目のコメント（「`.toArray()` を呼んでいるか」）に反して、`saved.next` を呼ばずに読むだけの式も `.emit` に書き換える対象になります。記録の「next と complete」の `(click)` は、呼び出しなので結果は同じ `saved.emit('x')` です。

## 4. model-output：model() と同名の Change を見つける

📄 `angular/packages/core/schematics/migrations/model-output/index.ts` L13–25 （▶ の行: 13–14, 18, 21–22）

```ts
13 ▶ interface Options {
14 ▶   path: string;
15 │ }
16 │ 
17 │ export function migrate(options: Options): Rule {
18 ▶   return async (tree, context) => {
19 │     await runMigrationInDevkit({
20 │       tree,
21 ▶       getMigration: (fs) => new ModelOutputMigration(),
22 ▶     });
23 │   };
24 │ }
25 │ 
```

📄 `angular/packages/core/schematics/migrations/model-output/migration.ts` L44–80 （▶ の行: 45, 49–50, 53–54, 64, 68–70, 76, 79）

```ts
44 │     for (const sourceFile of info.sourceFiles) {
45 ▶       if (this.config.shouldMigrate && !this.config.shouldMigrate(projectFile(sourceFile, info))) {
46 │         continue;
47 │       }
48 │ 
49 ▶       const importManager = new ImportManager();
50 ▶       const migratedModelReferences = new Set<ts.Identifier>();
51 │ 
52 │       const visit = (node: ts.Node) => {
53 ▶         if (ts.isClassDeclaration(node)) {
54 ▶           this.analyzeClass(
55 │             node,
56 │             info.program.getTypeChecker(),
57 │             importManager,
58 │             replacements,
59 │             sourceFile,
60 │             info,
61 │             migratedModelReferences,
62 │           );
63 │         }
64 ▶         ts.forEachChild(node, visit);
65 │       };
66 │       visit(sourceFile);
67 │ 
68 ▶       if (
69 ▶         migratedModelReferences.size > 0 &&
70 ▶         this.canRemoveModelImport(
71 │           sourceFile,
72 │           info.program.getTypeChecker(),
73 │           migratedModelReferences,
74 │         )
75 │       ) {
76 ▶         importManager.removeImport(sourceFile, 'model', '@angular/core');
77 │       }
78 │ 
79 ▶       applyImportManagerChanges(importManager, replacements, [sourceFile], info);
80 │     }
```

`model-output` は migrations.json の v22.0.0 の項目（ng update で走るもの）で、8f8972b0fde（2026-04-17）で入りました。index.ts は 14 行目で `path` を受け取る型を宣言していますが、22 行目で `shouldMigrate` を渡さないので、`path` はどこにも効きません。ファイルごとに `ImportManager` を作り（49 行目）、クラスを全部（入れ子も、64 行目）見て、`model` の import は移した `model()` の参照しか残っていなければ 76 行目で消します。

📄 `angular/packages/core/schematics/migrations/model-output/migration.ts` L96–118 （▶ の行: 96–97, 100, 105, 108–111, 113–114）

```ts
 96 ▶     const modelProperties: ts.PropertyDeclaration[] = [];
 97 ▶     const outputProperties = new Map<string, ts.PropertyDeclaration>();
 98 │ 
 99 │     for (const member of classNode.members) {
100 ▶       if (!ts.isPropertyDeclaration(member) || !ts.isIdentifier(member.name)) {
101 │         continue;
102 │       }
103 │ 
104 │       // Check for @Output() decorators
105 ▶       const decorators = ts.getDecorators(member);
106 │       if (decorators) {
107 │         for (const decorator of decorators) {
108 ▶           if (
109 ▶             ts.isCallExpression(decorator.expression) &&
110 ▶             ts.isIdentifier(decorator.expression.expression) &&
111 ▶             decorator.expression.expression.text === 'Output'
112 │           ) {
113 ▶             const name = member.name.text;
114 ▶             outputProperties.set(name, member);
115 │           }
116 │         }
117 │       }
118 │ 
```

📄 `angular/packages/core/schematics/migrations/model-output/migration.ts` L185–202 （▶ の行: 186–188, 191–192, 196–197）

```ts
185 │   private getModelIdentifier(call: ts.CallExpression): ts.Identifier | null {
186 ▶     if (ts.isIdentifier(call.expression)) {
187 ▶       return call.expression;
188 ▶     } else if (ts.isPropertyAccessExpression(call.expression)) {
189 │       let current: ts.Expression = call.expression;
190 │       while (ts.isPropertyAccessExpression(current)) {
191 ▶         if (ts.isIdentifier(current.name) && current.name.text === 'model') {
192 ▶           return current.name;
193 │         }
194 │         current = current.expression;
195 │       }
196 ▶       if (ts.isIdentifier(current) && current.text === 'model') {
197 ▶         return current;
198 │       }
199 │     }
200 │ 
201 │     return null;
202 │   }
```

📄 `angular/packages/core/schematics/migrations/model-output/migration.ts` L204–229 （▶ の行: 209, 211–212, 214–215, 219, 221, 224, 226）

```ts
204 │   private migrateModelProperty(
205 │     modelProp: ts.PropertyDeclaration,
206 │     importManager: ImportManager,
207 │     sourceFile: ts.SourceFile,
208 │   ): TextUpdate {
209 ▶     const modelName = (modelProp.name as ts.Identifier).text;
210 │     const call = modelProp.initializer as ts.CallExpression;
211 ▶     const isRequired =
212 ▶       ts.isPropertyAccessExpression(call.expression) && call.expression.name.text === 'required';
213 │ 
214 ▶     const typeArgs = call.typeArguments
215 ▶       ? `<${call.typeArguments.map((t) => t.getText()).join(', ')}>`
216 │       : '';
217 │ 
218 │     // Use input and linkedSignal
219 ▶     importManager.addImport({
220 │       exportModuleSpecifier: '@angular/core',
221 ▶       exportSymbolName: 'input',
222 │       requestedFile: sourceFile,
223 │     });
224 ▶     importManager.addImport({
225 │       exportModuleSpecifier: '@angular/core',
226 ▶       exportSymbolName: 'linkedSignal',
227 │       requestedFile: sourceFile,
228 │     });
229 │ 
```

output の側は 2 通りで集めます。`@Output()` は 108〜112 行目で、デコレーターの名前の文字列が `Output` かだけを見ます（import 元を確かめません）。`output()` の関数は続きの行（[v22 の章](../mig/18-mig-v22-safe-navigation.md)の引用）で import 元まで確かめます。そのため、`import {Output as NgOutput}` と書いた `@NgOutput()` は数えられず、記録の「Output を別名で import」は変わりませんでした。`model` の識別子は 185〜202 行目で `model(…)` と `model.required(…)` の両方から取り出し、書き換えは `input` と `linkedSignal` の import を足して（219〜228 行目）、`名前Input = input(…, {alias: '名前'})` と `名前 = linkedSignal(this.名前Input)` の 2 行にします（続きは[v22 の章](../mig/18-mig-v22-safe-navigation.md)）。`名前Input` がクラスに既にあるかは確かめないので、記録の「名前 valueInput が既にある」は TS2300（同じ名前の識別子）ほか 4 件になりました。

## 5. 記録：クエリと @Output の形を切り替える

記録のスクリプトは npm の `@angular/core@22.2.7` の `signal-queries-migration`（`--insert-todos`）・`output-migration`・`model-output`（migrations.json の側）を `SchematicTestRunner` で走らせ、tsconfig は `strict` と `noImplicitOverride`（「strictNullChecks だけ」は `strictNullChecks` だけ）にしました。型検査は書き換え後のファイルを同じ設定と本物の `@angular/core` の型で行っています。bundle とこの章のソースは、上の baa916d129d の 1 か所を除いて同じでした。

> **🧪 クエリ・output・model の移行（22.2.7 の記録）**
>
> `signal-queries-migration`（option `{"insertTodos":true}`、tsconfig `{"compilerOptions":{"strict":true,"noImplicitOverride":true}}`）:  書き換えられました。型検査（本物の @angular/core 22.2.7）: 0 → 0 件。
>
> ▶ [このデモはサイトで動かせます](https://angular-deep-dive-cyan.vercel.app/chapter/migx-queries-outputs)

| 入力 | 結果 | 理由 |
| --- | --- | --- |
| `@ViewChild('ref') el!` | `viewChild.required<…>('ref')`、参照は `this.el()` | 1 節の 95 行目 |
| QueryList の `toArray()`・`first` | `this.items().length`・`this.items().at(0)!` | [signal クエリの章](../mig/10-mig-signal-queries.md) |
| QueryList の `changes`・クエリへの書き込み | 移さない（TODO） | [signal クエリの章](../mig/10-mig-signal-queries.md) |
| 親も子もクエリ（override） | 子の `override` が消えて TS4114 | 1 節の 154〜160 行目 |
| `{static: isStatic}` と隣のクエリ | 前者は残り、`ViewChild` の import が消えて TS2552 | 2 節の 94・95 行目 |
| `.pipe()`・式の中の `.complete()` | 移さない（ログの「0 out of 1」） | [output() の章](../mig/11-mig-output.md) |
| `@Output(SAVED_ALIAS)` | `output<string>({ alias: 'savedChange' })`（定数は評価できる） | [output() の章](../mig/11-mig-output.md) |
| `model(0)` と `@Output() valueChange` | `valueInput = input(…)` と `value = linkedSignal(…)`。`@Output` は残る | 4 節 |
| 既にある `valueInput`・別名の `Output` | TS2300 ほか・変わらない | 4 節 |

## テストと直し方

| spec | 固めているもの |
| --- | --- |
| `signal-queries-migration/migration.spec.ts`（target `:test`、75 specs。`declaration test cases` の for で増える）：`should not remove imports when partially migrating`（497）・`inheritance`（549）・`should preserve existing property comments`（1303）・`should not break at runtime if there is an invalid query`（1336）・統計（1555） | 1・2 節。override が親子とも移る形と、読めないクエリの隣に移るクエリがある形は無い |
| `output-migration/output-migration.spec.ts`（36 specs） | 3 節。テンプレートの `.next` を呼ばずに読む形は無い |
| `model-output/migration.spec.ts`（8 specs）：`should handle @Output() decorator as conflict`（123）・`should keep the model import if there are remaining usages`（198） | 4 節。別名の `Output` と名前の衝突は無い |

📄 `走らせたコマンドと結果`

```
$ cd ~/angular-research/angular   # 8576f161ae4、読むだけ
$ pnpm bazel test //packages/core/schematics/migrations/signal-queries-migration:test --nocache_test_results --test_output=all
75 specs, 0 failures
$ pnpm bazel test //packages/core/schematics/migrations/output-migration:test --nocache_test_results --test_output=all
36 specs, 0 failures
$ pnpm bazel test //packages/core/schematics/migrations/model-output:test --nocache_test_results --test_output=all
8 specs, 0 failures
$ pnpm bazel test //packages/core/schematics/test:test --nocache_test_results --test_output=all \
    "--test_arg=--filter=^(signal input migration|signal queries migration|output migration|combined signals migration) "
（16 の shard の合計）10 specs, 0 failures   # signal queries 3・output 1・combined signals 2
```

直すとしたら、次の場所です。

- **convert\_query\_property.ts の 154〜160 行目**: 元の宣言の `override` も持っていく。spec の `inheritance`（549 行目）に、親子のどちらも移る it を足します。
- **identify\_queries.ts の 94・95 行目**: 読めないクエリも「移せないクエリ」として数え、import の片付けがそれを見るようにする。497 行目の隣に置けます。signal input の 1 節と同じ直し方です。
- **output\_helpers.ts の 197 行目**: クエリの側の 117・118 行目と同じく、1 つ外側が `Call` かを確かめる。
- **model-output の 108〜112 行目と、`名前Input` を作る行（[v22 の章](../mig/18-mig-v22-safe-navigation.md)の引用の 230 行目）**: デコレーターは `getImportOfIdentifier` で import 元を確かめ、新しい名前はクラスのメンバーと重ならないものにします。

## 聞かれそうな質問

**Q. @ViewChild({static: true}) の static はどこに行く？**

消えます（1 節の 22・32 行目のコメント）。`viewChild()` の option に `static` が無いからです。

**Q. ! が無いのに viewChild.required になったのは？**

`strictNullChecks` があって `strictPropertyInitialization` が無く、型が `undefined` を許さないからです（104〜113 行目）。利用者のコードはその型のまま値があると思って書いているので、required にして壊さないようにしています。

**Q. クエリの移行で ViewChild の import が消えたのに @ViewChild が残った**

そのクエリのメタデータが読めず、94・95 行目で「クエリではない」とされた可能性があります。ログに「Skipping query:」が出ます。

**Q. model-output は path で絞れる？**

絞れません。index.ts は `path` を型に持ちますが、`ModelOutputMigration` に渡していません（22 行目）。ng update の移行なので、もともとワークスペース全体が対象です。

**Q. output の合流で同じ ID が 2 つの tsconfig にあったら？**

340 行目で後から来たもので上書きします。同じファイルなら置き換えも同じなので結果は変わりませんが、339 行目のコメントは衝突の確かめを THINK のまま残しています。

## 読み終えて

- クエリの宣言は「アクセス修飾子と readonly」だけを持つ新しいノードで書き直すので、`override` が消えます。
- 読めないクエリ・型の無い transform の入力は「無いもの」として扱われ、隣が移ると import だけが消えます。
- output の `checkNonTsReferenceCallsField` はクエリの側の写しですが、呼び出しかどうかを確かめていません。
- model-output は `@Output` をデコレーターの名前の文字列で見つけ、`名前Input` の名前が空いているかを確かめません。

---

← 前: [ngClass と ngStyle を class と style に、CommonModule を分ける](10-migx-ngclass-ngstyle.md)  
次: [spec と issue を読む：移行を固めているもの](12-migx-tests-issues.md) →
