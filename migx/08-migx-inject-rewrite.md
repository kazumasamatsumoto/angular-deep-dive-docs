[目次](../README.md) › [マイグレーションの読み残し：standalone・制御フロー・inject・signal の移行を行で埋める](README.md) › 第 8 回 / 全 12 回

# inject() への移行の書き換え：migration.ts

> inject-migration/migration.ts と index.ts：path をファイル名の先頭として絞る入口、引数ごとに 3 つの入れ物へ文字列を積んで最後に差し込む順、識別子と分割代入の引数の分かれ方、型引数の写し方とコメントが落ちる理由、indexOf で最後の引数を探す引数の消し方。backwardsCompatibleConstructors・nonNullableOptional・migrateAbstractClasses の 8 通りの記録で、どの option がどのコンパイルエラーを防ぐか。

angular/angular · 読了 約 13 分 · 発展 · [サイトで読む（デモが動きます）](https://angular-deep-dive-cyan.vercel.app/chapter/migx-inject-rewrite)

---

この章で分かること: inject-migration の `migration.ts` が、[第 7 回](07-migx-inject-analysis.md)の分析の答えを受け取ってから、文字列をどの順でどこに差し込み、どこを消すかです。path・`backwardsCompatibleConstructors`・`nonNullableOptional`・`migrateAbstractClasses` を切り替えた記録で、どの option がどのコンパイルエラーを防ぐのかを確かめ、分割代入の引数と引数の消し方に残っている、壊れた行を作る入力も見ます。

読む対象は `packages/core/schematics/ng-generate/inject-migration/` の `index.ts`（92 行）・`migration.ts`（1082 行）と、`analysis.ts` の型の小さな関数です。引数 1 つの書き換え（`migrateIdentifierParameter`・`handleConstructorUsage`・`createInjectReplacementCall`）とコンストラクタを残すかの判断は[inject() への移行の章](../mig/13-mig-inject.md)の 3〜5 節にあり、ここでは繰り返しません。Tree と ChangeTracker の古い形の当て方は[置き換えの章](../mig/05-mig-replacements.md)です。

1. [1. standalone への移行の入口](01-migx-standalone-modes.md)
2. [2. 宣言を standalone にする](02-migx-to-standalone.md)
3. [3. 要らなくなった NgModule を消す](03-migx-prune-modules.md)
4. [4. bootstrapApplication に切り替える](04-migx-standalone-bootstrap.md)
5. [5. 制御フローへの移行の解析](05-migx-control-flow-parse.md)
6. [6. @if・@for・@switch を書く](06-migx-control-flow-blocks.md)
7. [7. inject() への移行の分析](07-migx-inject-analysis.md)
8. **8. inject() への移行の書き換え**（この章）
9. [9. signal input への移行の内側](09-migx-signal-input-internals.md)
10. [10. ngClass と ngStyle](10-migx-ngclass-ngstyle.md)
11. [11. クエリと output の移行の残り](11-migx-queries-outputs.md)
12. [12. spec と issue](12-migx-tests-issues.md)

## 1. 入口：path は「ファイル名の先頭の文字列」

📄 `angular/packages/core/schematics/ng-generate/inject-migration/index.ts` L25–64 （▶ の行: 26, 28–31, 34, 37–38, 47–48, 53–54, 57, 60–61）

```ts
25 │   return async (tree: Tree, context: SchematicContext) => {
26 ▶     const basePath = process.cwd();
27 │     let pathToMigrate: string | undefined;
28 ▶     if (options.path) {
29 ▶       if (options.path.startsWith('..')) {
30 ▶         throw new SchematicsException(
31 ▶           'Cannot run inject migration outside of the current project.',
32 │         );
33 │       }
34 ▶       pathToMigrate = normalizePath(join(basePath, options.path));
35 │     }
36 │ 
37 ▶     const {buildPaths, testPaths} = await getProjectTsConfigPaths(tree);
38 ▶     const allPaths = [...buildPaths, ...testPaths];
39 │ 
40 │     if (!allPaths.length) {
41 │       context.logger.warn('Could not find any tsconfig file. Cannot run the inject migration.');
42 │       return;
43 │     }
44 │ 
45 │     let sourceFilesCount = 0;
46 │ 
47 ▶     for (const tsconfigPath of allPaths) {
48 ▶       const program = createMigrationProgram(tree, tsconfigPath, basePath);
49 │       const sourceFiles = program
50 │         .getSourceFiles()
51 │         .filter(
52 │           (sourceFile) =>
53 ▶             (pathToMigrate ? sourceFile.fileName.startsWith(pathToMigrate) : true) &&
54 ▶             canMigrateFile(basePath, sourceFile, program),
55 │         );
56 │ 
57 ▶       sourceFilesCount += runInjectMigration(tree, sourceFiles, basePath, options);
58 │     }
59 │ 
60 ▶     if (sourceFilesCount === 0) {
61 ▶       context.logger.warn('Inject migration did not find any files to migrate');
62 │     }
63 │   };
64 │ }
```

1. **26〜35 行目：path を絶対パスにする**

   `process.cwd()` を根にして join します。29 行目で `..` で始まる path は例外です（記録の「path: '../other'」）。
2. **37〜43 行目：angular.json の全部の tsconfig**

   build と test の tsconfig を 1 つの並びにします（集め方は[プログラムの章](../mig/03-mig-program.md)）。
3. **47〜58 行目：tsconfig ごとにプログラムを作り、ファイルを絞る**

   53 行目は `startsWith` なので、path はディレクトリでもファイルでも「先頭が一致するか」です。`src/app` を渡すと `src/app2/…` も入ります。この形は a73b4b7c30a（2025-12-17、issue #66074）で、path を tsconfig の根ではなくファイルの絞り込みに使うように直したものです。

path で 1 つのファイルだけを移すと、そのクラスを継承する別のファイルは元のまま `super(http, logger)` を呼び続けます。6 節の記録の「path: 'src/app/user.component.ts'」は、移した側に TS2531、移さなかった `AdminComponent` の側に TS2554 が出ます。

## 2. クラス 1 つの書き換え：入れ物に積んで、最後に差し込む

📄 `angular/packages/core/schematics/ng-generate/inject-migration/migration.ts` L28–38 （▶ の行: 32）

```ts
28 │ /**
29 │  * Placeholder used to represent expressions inside the AST.
30 │  * Includes Unicode characters to reduce the chance of collisions.
31 │  */
32 ▶ const PLACEHOLDER = 'ɵɵngGeneratePlaceholderɵɵ';
33 │ 
34 │ /**
35 │  * Migrates all of the classes in a `SourceFile` away from constructor injection.
36 │  * @param sourceFile File to be migrated.
37 │  * @param options Options that configure the migration.
38 │  */
```

📄 `angular/packages/core/schematics/ng-generate/inject-migration/migration.ts` L119–138 （▶ の行: 119, 125–128, 134–137）

```ts
119 ▶ function migrateClass(
120 │   node: ts.ClassDeclaration,
121 │   constructor: ts.ConstructorDeclaration,
122 │   superCall: ts.CallExpression | null,
123 │   options: MigrationOptions,
124 │   memberIndentation: string,
125 ▶   prependToClass: string[],
126 ▶   afterInjectCalls: string[],
127 ▶   removedStatements: Set<ts.Statement>,
128 ▶   removedMembers: Set<ts.ClassElement>,
129 │   localTypeChecker: ts.TypeChecker,
130 │   printer: ts.Printer,
131 │   tracker: ChangeTracker,
132 │ ): void {
133 │   const sourceFile = node.getSourceFile();
134 ▶   const unusedParameters = getConstructorUnusedParameters(
135 ▶     constructor,
136 ▶     localTypeChecker,
137 ▶     removedStatements,
138 │   );
```

`migrateClass` は、[第 7 回](07-migx-inject-analysis.md)の 6 節で見た 4 つの入れ物（125〜128 行目）を受け取ります。134〜138 行目で、内部向けの option がもう消した文（`removedStatements`）を除いて「本体で使っていない引数」を求めます。32 行目の `PLACEHOLDER` は、型注釈の文字列を式のノードとして印刷するための仮の名前で、`ɵ` を含めて利用者のコードと重ならないようにしています（30 行目）。

📄 `angular/packages/core/schematics/ng-generate/inject-migration/migration.ts` L177–186 （▶ の行: 180–183）

```ts
177 │ 
178 │   // Delete all of the constructor overloads since below we're either going to
179 │   // remove the implementation, or we're going to delete all of the parameters.
180 ▶   for (const member of node.members) {
181 ▶     if (ts.isConstructorDeclaration(member) && member !== constructor) {
182 ▶       removedMembers.add(member);
183 ▶       tracker.removeNode(member, true);
184 │     }
185 │   }
186 │ 
```

📄 `angular/packages/core/schematics/ng-generate/inject-migration/migration.ts` L256–281 （▶ の行: 259, 261–262, 267–270, 274, 276–277）

```ts
256 │ 
257 │   // Push the block of code that should appear after the `inject`
258 │   // calls now once all the members have been generated.
259 ▶   prependToClass.push(...afterInjectCalls);
260 │ 
261 ▶   if (prependToClass.length > 0) {
262 ▶     if (removedMembers.size === node.members.length) {
263 │       tracker.insertText(
264 │         sourceFile,
265 │         // If all members were deleted, insert after the last one.
266 │         // This allows us to preserve the indentation.
267 ▶         node.members.length > 0
268 ▶           ? node.members[node.members.length - 1].getEnd() + 1
269 ▶           : node.getEnd() - 1,
270 ▶         `${prependToClass.join('\n')}\n`,
271 │       );
272 │     } else {
273 │       // Insert the new properties after the first member that hasn't been deleted.
274 ▶       tracker.insertText(
275 │         sourceFile,
276 ▶         memberReference.getFullStart(),
277 ▶         `\n${prependToClass.join('\n')}\n`,
278 │       );
279 │     }
280 │   }
281 │ }
```

📄 `angular/packages/core/schematics/ng-generate/inject-migration/migration.ts` L902–930 （▶ の行: 912–913, 918, 923–925）

```ts
902 │ /**
903 │  * Gets the next statement after a node that *won't* be deleted by the migration.
904 │  * @param startNode Node from which to start the search.
905 │  * @param removedStatements Statements that have been removed by the migration.
906 │  * @returns
907 │  */
908 │ function getNextPreservedStatement(
909 │   startNode: ts.Node,
910 │   removedStatements: Set<ts.Statement>,
911 │ ): ts.Statement | null {
912 ▶   const body = closestNode(startNode, ts.isBlock);
913 ▶   const closestStatement = closestNode(startNode, ts.isStatement);
914 │   if (body === null || closestStatement === null) {
915 │     return null;
916 │   }
917 │ 
918 ▶   const index = body.statements.indexOf(closestStatement);
919 │   if (index === -1) {
920 │     return null;
921 │   }
922 │ 
923 ▶   for (let i = index + 1; i < body.statements.length; i++) {
924 ▶     if (!removedStatements.has(body.statements[i])) {
925 ▶       return body.statements[i];
926 │     }
927 │   }
928 │ 
929 │   return null;
930 │ }
```

- `migrateClass(…)` — migration.ts 119 — *4 つの入れ物を受け取る*
  - `migrateParameter(…)` — migration.ts 316 — *引数ごとに prependToConstructor・propsToAdd（= prependToClass）・afterSuper に文字列を積む（3 節）*
  - `tracker.removeNode(member, true)` — migration.ts 183 — *本体の無いオーバーロードを前の空白とコメントごと消す*
  - `canRemoveConstructor / stripConstructorParameters` — migration.ts 188・202 — *コンストラクタを消すか、引数だけ消す（5 節）*
  - `getNextPreservedStatement(superCall, …)` — migration.ts 908 — *afterSuper を super の次に残る文の前に入れる*
  - `tracker.insertText(…, prependToClass)` — migration.ts 261〜280 — *新しいプロパティを、消されなかった最初のメンバーの前に*

183 行目の `true` は `useFullOffsets` で、ノードの前の空白とコメント（full start から）も一緒に消します。262 行目、クラスのメンバーが全部消える（コンストラクタしか無かった）ときは、最後のメンバーの終わりの 1 文字後ろ（268 行目）に入れて字下げを保ち、そうでなければ 276 行目で消されなかった最初のメンバーの full start に入れます。`getNextPreservedStatement` は、super を含む文（913 行目）の次から、消されない文を探します。消される文の位置に差し込むと、[ChangeTracker の当て方](../mig/05-mig-replacements.md)で文字が落ちることがあるためです（[inject() の章](../mig/13-mig-inject.md)の 5 節の引用の 226〜230 行目のコメント。この関数は b98400f5824 で入りました）。

## 3. 引数の形で分ける：識別子と、分割代入

📄 `angular/packages/core/schematics/ng-generate/inject-migration/migration.ts` L332–356 （▶ の行: 349–354）

```ts
332 │   const context: ParameterMigrationContext = {
333 │     node,
334 │     options,
335 │     localTypeChecker,
336 │     printer,
337 │     tracker,
338 │     superCall,
339 │     usedInSuper,
340 │     usedInConstructor,
341 │     usesOtherParams,
342 │     memberIndentation,
343 │     innerIndentation,
344 │     prependToConstructor,
345 │     propsToAdd,
346 │     afterSuper,
347 │   };
348 │ 
349 ▶   if (ts.isIdentifier(node.name)) {
350 ▶     migrateIdentifierParameter(context, node.name);
351 ▶   } else if (ts.isObjectBindingPattern(node.name)) {
352 ▶     migrateObjectBindingParameter(context, node.name);
353 ▶   } else {
354 ▶     return;
355 │   }
356 │ }
```

📄 `angular/packages/core/schematics/ng-generate/inject-migration/migration.ts` L445–460 （▶ の行: 453, 455–456, 458）

```ts
445 │ 
446 │ function handleParameterWithDependencies(
447 │   context: ParameterMigrationContext,
448 │   name: string,
449 │   replacementCall: string,
450 │ ): void {
451 │   const {innerIndentation, prependToConstructor, afterSuper, superCall} = context;
452 │ 
453 ▶   const toAdd = `${innerIndentation}this.${name} = ${replacementCall};`;
454 │ 
455 ▶   if (superCall === null) {
456 ▶     prependToConstructor.push(toAdd);
457 │   } else {
458 ▶     afterSuper.push(toAdd);
459 │   }
460 │ }
```

349〜355 行目で、引数の名前が識別子か、オブジェクトの分割代入か、それ以外かに分けます。識別子の側（`migrateIdentifierParameter`）は[inject() の章](../mig/13-mig-inject.md)の 3 節です。そこから呼ばれる `handleParameterWithDependencies` は、既定値が別の引数を使う引数を `this.x = inject(…) ?? 既定値;` の文にし（453 行目）、super が無ければ本体の先頭、あれば super の後ろに置きます。

354 行目の「それ以外」は**配列の分割代入**（`[name, count]: [string, number]`）で、何も積まずに戻ります。それでも 5 節の `stripConstructorParameters` は引数を全部消すので、本体の `name`・`count` は宣言を失います。記録の「配列の分割代入の引数」は `count` が TS2304 になり、`name` は lib.dom の `window.name` に解決されてエラーになりません。

📄 `angular/packages/core/schematics/ng-generate/inject-migration/migration.ts` L462–501 （▶ の行: 468, 476–478, 492–494, 496, 498–499）

```ts
462 │ function migrateObjectBindingParameter(
463 │   context: ParameterMigrationContext,
464 │   bindingPattern: ts.ObjectBindingPattern,
465 │ ): void {
466 │   const {node, options, localTypeChecker, printer, tracker} = context;
467 │ 
468 ▶   const replacementCall = createInjectReplacementCall(
469 │     node,
470 │     options,
471 │     localTypeChecker,
472 │     printer,
473 │     tracker,
474 │   );
475 │ 
476 ▶   for (const element of bindingPattern.elements) {
477 ▶     if (ts.isBindingElement(element) && ts.isIdentifier(element.name)) {
478 ▶       migrateBindingElement(context, element, element.name, replacementCall);
479 │     }
480 │   }
481 │ }
482 │ 
483 │ function migrateBindingElement(
484 │   context: ParameterMigrationContext,
485 │   element: ts.BindingElement,
486 │   elementName: ts.Identifier,
487 │   replacementCall: string,
488 │ ): void {
489 │   const propertyName = elementName.text;
490 │ 
491 │   // Determines how to access the property
492 ▶   const propertyAccess = element.propertyName
493 ▶     ? `${replacementCall}.${element.propertyName.getText()}`
494 ▶     : `${replacementCall}.${propertyName}`;
495 │ 
496 ▶   createPropertyForBindingElement(context, propertyName, propertyAccess);
497 │ 
498 ▶   if (context.usedInConstructor) {
499 ▶     handleConstructorUsageBindingElement(context, element, propertyName);
500 │   }
501 │ }
```

📄 `angular/packages/core/schematics/ng-generate/inject-migration/migration.ts` L516–553 （▶ の行: 517, 523, 525, 528, 532–533, 542–544, 552）

```ts
516 │   // Get the unique "symbol" for our unstructured property.
517 ▶   const symbol = localTypeChecker.getSymbolAtLocation(element.name);
518 │   if (!symbol) {
519 │     return;
520 │   }
521 │ 
522 │   // Visit recursive function navigate constructor
523 ▶   const visit = (node: ts.Node) => {
524 │     // Check if current node is identifier (variable)
525 ▶     if (ts.isIdentifier(node)) {
526 │       // Using the type checker, verify that this identifier refers
527 │       // exactly to our destructured parameter and is not the node of the original declaration.
528 ▶       if (localTypeChecker.getSymbolAtLocation(node) === symbol && node !== element.name) {
529 │         // If the identifier is used as a shorthand property in an object literal (e.g., { myVar }),
530 │         // must replace the entire `ShorthandPropertyAssignment` node
531 │         // with a `PropertyAssignment` (e.g., myVar: this.myVar).
532 ▶         if (ts.isShorthandPropertyAssignment(node.parent)) {
533 ▶           tracker.replaceNode(
534 │             node.parent,
535 │             ts.factory.createPropertyAssignment(
536 │               node,
537 │               ts.factory.createPropertyAccessExpression(ts.factory.createThis(), propertyName),
538 │             ),
539 │           );
540 │         } else {
541 │           // Otherwise, replace the identifier with `this.propertyName`.
542 ▶           tracker.replaceNode(
543 ▶             node,
544 ▶             ts.factory.createPropertyAccessExpression(ts.factory.createThis(), propertyName),
545 │           );
546 │         }
547 │       }
548 │     }
549 │     ts.forEachChild(node, visit);
550 │   };
551 │ 
552 ▶   visit(constructorDecl.body);
553 │ }
```

📄 `angular/packages/core/schematics/ng-generate/inject-migration/migration.ts` L555–580 （▶ の行: 562, 564–565, 568–569, 573, 576, 578）

```ts
555 │ function createPropertyForBindingElement(
556 │   context: ParameterMigrationContext,
557 │   propertyName: string,
558 │   propertyAccess: string,
559 │ ): void {
560 │   const {node, memberIndentation, propsToAdd} = context;
561 │ 
562 ▶   const prop = ts.factory.createPropertyDeclaration(
563 │     cloneModifiers(
564 ▶       node.modifiers?.filter((modifier) => {
565 ▶         return !ts.isDecorator(modifier) && modifier.kind !== ts.SyntaxKind.PublicKeyword;
566 │       }),
567 │     ),
568 ▶     propertyName,
569 ▶     node.modifiers?.some((modifier) => modifier.kind === ts.SyntaxKind.PrivateKeyword)
570 │       ? undefined
571 │       : node.questionToken,
572 │     undefined,
573 ▶     ts.factory.createIdentifier(PLACEHOLDER),
574 │   );
575 │ 
576 ▶   propsToAdd.push(
577 │     memberIndentation +
578 ▶       replaceNodePlaceholder(node.getSourceFile(), prop, propertyAccess, context.printer),
579 │   );
580 │ }
```

1. **468 行目：inject の呼び出しを 1 回だけ作る**

   そのあと 476〜480 行目で要素ごとに使うので、`{base, get: fetch}` は `base = inject(HttpClient).base;` と `fetch = inject(HttpClient).get;` の 2 つのプロパティになり、inject を 2 回呼びます。
2. **477 行目：名前が識別子の要素だけ**

   `{a: {b}}` のような入れ子の分割代入は飛ばします。
3. **562〜574 行目：プロパティを作る**

   修飾子の扱いは識別子の側と同じですが、分割代入の引数にはそもそも `private` などを付けられないので、作られるのは public のプロパティです。
4. **523〜552 行目：本体の参照を `this.x` に**

   528 行目で同じシンボルの識別子を探し、短縮のプロパティなら 532〜539 行目で `x: this.x`、それ以外は 542〜545 行目で `this.x` にします。

この 3 つの関数は 06f4fd44563（2025-09-01、#62832、issue #62626「分割代入の依存が正しく移らない」）で入りました。523〜552 行目の置き換えは super の呼び出しの中も区別しません。記録の「分割代入の引数を super に渡す」は `super(this.log as any)` になり、TS17009（super の前に this を使っている）です。識別子の引数なら [第 7 回](07-migx-inject-analysis.md)の `usedInSuper` で super の前の `const` にしますが、分割代入の側はその答えを使いません。

## 4. 型を inject の型引数に写す、コメントを落とす

📄 `angular/packages/core/schematics/ng-generate/inject-migration/migration.ts` L753–764 （▶ の行: 755–758, 760）

```ts
753 │   } else if (
754 │     type &&
755 ▶     (ts.isTypeReferenceNode(type) ||
756 ▶       ts.isTypeLiteralNode(type) ||
757 ▶       ts.isTupleTypeNode(type) ||
758 ▶       (ts.isUnionTypeNode(type) && type.types.some(ts.isTypeReferenceNode)))
759 │   ) {
760 ▶     typeArguments = [type];
761 │   }
762 │ 
763 │   return {injectedType, typeArguments};
764 │ }
```

📄 `angular/packages/core/schematics/ng-generate/inject-migration/analysis.ts` L423–434 （▶ の行: 425–426, 429–430）

```ts
423 │ /** Checks whether a type node has generic arguments. */
424 │ export function hasGenerics(node: ts.TypeNode): boolean {
425 ▶   if (ts.isTypeReferenceNode(node)) {
426 ▶     return node.typeArguments != null && node.typeArguments.length > 0;
427 │   }
428 │ 
429 ▶   if (ts.isUnionTypeNode(node)) {
430 ▶     return node.types.some(hasGenerics);
431 │   }
432 │ 
433 │   return false;
434 │ }
```

`@Inject(TOKEN)` の引数は、トークンが型を運ぶとは限らないので、型注釈が型の参照・型リテラル・タプル・型の参照を含む union なら 760 行目で型注釈そのものを型引数にします（68e5ba7a3a4 が型リテラルとタプルを足しました）。`@Inject` の無い引数は `hasGenerics`（424〜434 行目）が真のときだけ型引数を付けます。記録の「型引数・union・タプル」では、`Box<string>` は `inject<Box<string>>(Box)`、`Store | null` は型引数なしの `inject(Store)`、タプルと型リテラルは TypeScript の printer が複数行に印刷した型引数になりました。

📄 `angular/packages/core/schematics/ng-generate/inject-migration/analysis.ts` L393–421 （▶ の行: 394–395, 397–400, 408, 412–413, 416–417）

```ts
393 │ /** Checks whether a parameter node declares a property on its class. */
394 ▶ export function parameterDeclaresProperty(node: ts.ParameterDeclaration): boolean {
395 ▶   return !!node.modifiers?.some(
396 │     ({kind}) =>
397 ▶       kind === ts.SyntaxKind.PublicKeyword ||
398 ▶       kind === ts.SyntaxKind.PrivateKeyword ||
399 ▶       kind === ts.SyntaxKind.ProtectedKeyword ||
400 ▶       kind === ts.SyntaxKind.ReadonlyKeyword,
401 │   );
402 │ }
403 │ 
404 │ /** Checks whether a type node is nullable. */
405 │ export function isNullableType(node: ts.TypeNode): boolean {
406 │   // Apparently `foo: null` is `Parameter<TypeNode<NullKeyword>>`,
407 │   // while `foo: undefined` is `Parameter<UndefinedKeyword>`...
408 ▶   if (node.kind === ts.SyntaxKind.UndefinedKeyword || node.kind === ts.SyntaxKind.VoidKeyword) {
409 │     return true;
410 │   }
411 │ 
412 ▶   if (ts.isLiteralTypeNode(node)) {
413 ▶     return node.literal.kind === ts.SyntaxKind.NullKeyword;
414 │   }
415 │ 
416 ▶   if (ts.isUnionTypeNode(node)) {
417 ▶     return node.types.some(isNullableType);
418 │   }
419 │ 
420 │   return false;
421 │ }
```

`nonNullableOptional` のとき、`inject(…, {optional: true})` の後ろに `!` を付けるかは、`?` があるか `isNullableType`（405〜421 行目）が真かで決まります（呼び出しは[inject() の章](../mig/13-mig-inject.md)の 4 節の 685〜694 行目）。union の中に `undefined`・`void`・`null` のどれかがあれば付けません。`parameterDeclaresProperty`（394〜401 行目）は `public`・`private`・`protected`・`readonly` のどれかがあればプロパティを宣言する、という判定です。

📄 `angular/packages/core/schematics/ng-generate/inject-migration/migration.ts` L821–848 （▶ の行: 834–835, 843–846）

```ts
821 │ /**
822 │  * Prints out an AST node and replaces the placeholder inside of it.
823 │  * @param sourceFile File in which the node will be inserted.
824 │  * @param node Node to be printed out.
825 │  * @param replacement Replacement for the placeholder.
826 │  * @param printer Printer used to output AST nodes as strings.
827 │  */
828 │ function replaceNodePlaceholder(
829 │   sourceFile: ts.SourceFile,
830 │   node: ts.Node,
831 │   replacement: string,
832 │   printer: ts.Printer,
833 │ ): string {
834 ▶   const result = printer.printNode(ts.EmitHint.Unspecified, node, sourceFile);
835 ▶   return result.replace(PLACEHOLDER, replacement);
836 │ }
837 │ 
838 │ /**
839 │  * Clones an optional array of modifiers. Can be useful to
840 │  * strip the comments from a node with modifiers.
841 │  */
842 │ function cloneModifiers(modifiers: ts.ModifierLike[] | ts.NodeArray<ts.ModifierLike> | undefined) {
843 ▶   return modifiers?.map((modifier) => {
844 ▶     return ts.isDecorator(modifier)
845 ▶       ? ts.factory.createDecorator(modifier.expression)
846 ▶       : ts.factory.createModifier(modifier.kind);
847 │   });
848 │ }
```

新しいプロパティは `ts.factory` で作って 834 行目で印刷し、835 行目で `PLACEHOLDER` を型の文字列に置き換えます。修飾子は 843〜846 行目で作り直すので、元の引数に付いていたコメントは付いてきません（839・840 行目のコメントのとおり、わざとです）。記録の「引数のコメントと複数行」では `/** HTTP の窓口 */` と行末のコメントが消え、spec の 1904 行目もコメントの無い結果を期待しています。

## 5. 引数を消す：最後の引数の文字列を indexOf で探す

📄 `angular/packages/core/schematics/ng-generate/inject-migration/migration.ts` L766–802 （▶ の行: 767–771, 780–782, 785, 789–790, 792–793, 795–796）

```ts
766 │ /**
767 ▶  * Removes the parameters from a constructor. This is a bit more complex than just replacing an AST
768 ▶  * node, because `NodeArray.pos` includes any leading whitespace, but `NodeArray.end` does **not**
769 ▶  * include trailing whitespace. Since we want to produce somewhat formatted code, we need to find
770 ▶  * the end of the arguments ourselves. We do it by finding the next parenthesis after the last
771 ▶  * parameter.
772 │  * @param node Constructor from which to remove the parameters.
773 │  * @param tracker Object keeping track of the changes made to the file.
774 │  */
775 │ function stripConstructorParameters(node: ts.ConstructorDeclaration, tracker: ChangeTracker): void {
776 │   if (node.parameters.length === 0) {
777 │     return;
778 │   }
779 │ 
780 ▶   const constructorText = node.getText();
781 ▶   const lastParamText = node.parameters[node.parameters.length - 1].getText();
782 ▶   const lastParamStart = constructorText.indexOf(lastParamText);
783 │ 
784 │   // This shouldn't happen, but bail out just in case so we don't mangle the code.
785 ▶   if (lastParamStart === -1) {
786 │     return;
787 │   }
788 │ 
789 ▶   for (let i = lastParamStart + lastParamText.length; i < constructorText.length; i++) {
790 ▶     const char = constructorText[i];
791 │ 
792 ▶     if (char === ')') {
793 ▶       tracker.replaceText(
794 │         node.getSourceFile(),
795 ▶         node.parameters.pos,
796 ▶         node.getStart() + i - node.parameters.pos,
797 │         '',
798 │       );
799 │       break;
800 │     }
801 │   }
802 │ }
```

コンストラクタを残すとき、引数だけを消します。`NodeArray` の `end` は末尾の空白とカンマを含まないので、767〜771 行目のコメントのとおり、最後の引数の後ろの `)` を自分で探します。ところが 782 行目は、最後の引数の**文字列**をコンストラクタの文字列の中から `indexOf` で探します。前の引数がその文字列を含むと、そちらの位置から `)` を探し始めます。

記録の「最後の引数の文字列が前の引数に含まれる」は `constructor(restore: Store, @Optional() logger: Logger, store: Store)` で、最後の `store: Store` が 1 つ目の `restore: Store` の中で見つかり、次の `)` は `@Optional()` の閉じ括弧です。結果は `constructor() logger: Logger, store: Store) {` で、構文エラーが 5 件出ます。782 行目を「最後の引数の `getStart()` からコンストラクタの `getStart()` を引いた位置」に変えると、同じ入力が `constructor() {` になることを、22.2.7 の bundle の写しで確かめました（「テストと直し方」）。

## 6. 記録：option を切り替える

同じ 3 つのファイル（abstract の `BaseDirective`、それを継承して `@Optional()` の引数を本体で使う `UserComponent`、それをさらに継承して `super(http, logger)` を呼ぶ `AdminComponent`）に、3 つの真偽の option の 8 通りを走らせ、書き換え後を本物の `@angular/core` 22.2.7 の型で `strict` に検査しました。準備は spec と同じ `SchematicTestRunner` で、22.2.7 の bundle とソースの関数が同じことは[第 7 回](07-migx-inject-analysis.md)の 4 節で確かめています。

> **🧪 inject-migration の option と書き換え（22.2.7 の記録）**
>
> option `{}`。書き換わったファイル 2 / 3。型検査（本物の @angular/core 22.2.7、strict、services.ts を含む）: 0 → 2 件。
>
> ▶ [このデモはサイトで動かせます](https://angular-deep-dive-cyan.vercel.app/chapter/migx-inject-rewrite)

| option | 型検査 | 理由 |
| --- | --- | --- |
| なし | TS2531・TS2554 | `this.logger.log` の `logger` が `Logger \| null`。`AdminComponent` の `super(http, logger)` の先は引数 0 個 |
| `nonNullableOptional` | TS2554 | `inject(Logger, {optional: true})!` で 1 つ目が消える。`fallback?` は `?` があるので `!` を付けない |
| `backwardsCompatibleConstructors` | TS2531 | `constructor(...args: unknown[]);` のおかげで 2 つ目が消える |
| `migrateAbstractClasses` | 上の 2 つ + TS2554 | `BaseDirective` の引数も消え、`UserComponent` の `super(http)` も合わなくなる |
| 前の 2 つ（3 つでも） | 0 件 | — |

`backwardsCompatibleConstructors` が足すのは、どのクラスにも同じ `constructor(...args: unknown[]);` のオーバーロードです。`super(http)` の `http` は inject() で作った値がそのまま渡り、受け取る側では使われません。

## テストと直し方

| spec（test/inject\_migration\_spec.ts） | 固めているもの |
| --- | --- |
| `should only migrate classes in the specified directory`（337）・`should migrate files present in other workspace projects`（387）・`should only migrate the specified file`（457） | 1 節の 53 行目 |
| `should migrate destructuring property`（575） | 3 節の分割代入。super に渡す形と配列の分割代入は無い |
| `should remove all constructor signatures…`（771）・`should remove constructor overloads…`（811） | 180〜185 行目 |
| `should handle multi-line constructor parameters`（856）・`…with a trailing comma`（902）・`should handle removing parameters surrounded by comments`（1904） | 5 節の `stripConstructorParameters`。前の引数が最後の引数の文字列を含む形は無い |
| `should insert the new class members before any pre-existing ones`（943） | 274〜278 行目 |
| backwards-compatible の 3 件（1090・1136・1176）、non-nullable の 3 件（1343・1370・1413） | 6 節の option |
| `should preserve type literals…`（1465）・`…tuple types…`（1494）・`should account for injected generic parameters`（178） | 4 節の 753〜764 行目と `hasGenerics` |

📄 `走らせたコマンドと結果`

```
$ cd ~/angular-research/angular   # 8576f161ae4、読むだけ
$ pnpm bazel test //packages/core/schematics/test:test --nocache_test_results --test_output=all \
    "--test_arg=--filter=^inject migration "
（16 の shard の合計）85 specs, 0 failures
//packages/core/schematics/test:test                                     PASSED in 4.5s
```

直すとしたら、次の場所です。

- **`stripConstructorParameters` の 782 行目**: 文字列の検索をやめ、`node.parameters[last].getStart() - node.getStart()` を起点にします。22.2.7 の bundle の写しに当てると、記録の入力が `constructor() {` になりました（下）。spec は 856 行目の隣に「前の引数が最後の引数の文字列を含む」it を足します。
- **`handleConstructorUsageBindingElement`（516〜553 行目）**: super の呼び出しの中の参照は `this.x` にできないので、`usedInSuper` を使って super の前の `const {log} = inject(Logger);` にする分岐が要ります。spec は 575 行目の隣に置けます。
- **`migrateParameter` の 353・354 行目**: 配列の分割代入は、何も作らないなら引数も消さない（クラスごと移さない）のが安全です。判定は[第 7 回](07-migx-inject-analysis.md)の analysis.ts のクラスを選ぶ条件に足す形になります。

📄 `5 節の入力に 782 行目の修正を当てた結果`

```
# 22.2.7 の bundle
  constructor() logger: Logger, store: Store) {
    const restore = inject(Store);
    const logger = inject(Logger, { optional: true });
    const store = inject(Store);

    console.log(restore, logger, store);
  }

# 写しの 782 行目を const lastParamStart = node.parameters[node.parameters.length - 1].getStart() - node.getStart(); にした bundle
  constructor() {
    const restore = inject(Store);
    const logger = inject(Logger, { optional: true });
    const store = inject(Store);

    console.log(restore, logger, store);
  }
```

## 聞かれそうな質問

**Q. path に src/app を渡すと src/app2 も移る？**

移ります。index.ts の 53 行目が `fileName.startsWith(pathToMigrate)` で、区切りの `/` を確かめないからです。

**Q. backwardsCompatibleConstructors はどのエラーを防ぐ？**

継承の先の `super(a, b)` が、引数の消えた親のコンストラクタに合わなくなる TS2554 です。`constructor(...args: unknown[]);` のオーバーロードがあれば、その呼び出しの型が合います。`@Optional()` の値が null になりうる TS2531 は防ぎません（そちらは `nonNullableOptional`）。

**Q. 引数のコメントはどこに行く？**

消えます。プロパティは `ts.factory` で作り直し、修飾子も 843〜846 行目で作り直すので、元のノードのコメントは付いてきません。spec の 1904 行目もそれを期待しています。

**Q. constructor({nativeElement}: ElementRef) は何になる？**

`nativeElement = inject(ElementRef).nativeElement;` の public のプロパティと、本体の `this.nativeElement` です（spec の 575 行目）。super の引数の中で使っていると `super(this.nativeElement)` になり、TS17009 です。

**Q. 型が Store | null の引数は inject&lt;Store | null&gt; になる？**

なりません。[inject() の章](../mig/13-mig-inject.md)の 4 節の 612 行目でリテラルでない最初の型 `Store` をトークンにし、`hasGenerics` は偽なので型引数も付けず、`inject(Store)` です。

## 読み終えて

- migration.ts は引数ごとに文字列を 3 つの入れ物に積み、最後に「消されなかった最初のメンバーの前」と「super の次に残る文の前」に差し込みます。
- path は「ファイル名の先頭の文字列」で、1 つのファイルだけを移すと、継承する側の `super(…)` が合わなくなります。
- option の 8 通りの記録では、`backwardsCompatibleConstructors` が TS2554 を、`nonNullableOptional` が TS2531 を消し、両方で 0 件でした。
- 分割代入（super に渡す・配列）と、引数の文字列を indexOf で探す 782 行目には、壊れた行を作る入力があります。

---

← 前: [inject() への移行の分析：analysis.ts と internal.ts](07-migx-inject-analysis.md)  
次: [signal input への移行の内側の残り：入力の検出・流れの解析・変換](09-migx-signal-input-internals.md) →
