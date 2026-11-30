[目次](../README.md) › [マイグレーションの読み残し：standalone・制御フロー・inject・signal の移行を行で埋める](README.md) › 第 2 回 / 全 12 回

# 宣言を standalone にする：to-standalone.ts

> to-standalone.ts：変える宣言の選び方（bootstrap を除く・読めない bootstrap は丸ごと残す）、standalone: false を外してテンプレートが使う依存を imports に書く（getPotentialImportsFor の候補の選び方・forwardRef）、NgModule の declarations を imports に写す方法、TestBed の spec の書き換えと animations のモジュールを外す判定。

angular/angular · 読了 約 13 分 · 発展 · [サイトで読む（デモが動きます）](https://angular-deep-dive-cyan.vercel.app/chapter/migx-to-standalone)

---

この章で分かること：convert-to-standalone のモードが、どの NgModule の、どの宣言を standalone にするかをどう決め、コンポーネントの `imports` に何をどの名前で書き、NgModule の `declarations` をどう `imports` に移し、TestBed の spec をどう書き換えるかです。宣言の形を 7 通りに変えて走らせた本物の記録と並べて読みます。

読む対象は `packages/core/schematics/ng-generate/standalone-migration/to-standalone.ts`（964 行）です。全体の流れの `toStandalone`（62〜107 行目）、コンポーネントを変える `convertNgModuleDeclarationToStandalone`（125〜156 行目）、`standalone: false` を消す `markDecoratorAsStandalone`（450〜479 行目）、ディレクティブを集める `findTemplateDependencies` の前半（659〜672 行目）、`imports` を作る・足す 2 か所（361〜373 行目、404〜418 行目）は[「standalone 既定の後」の章](../ngmodule/18-ngmodule-to-standalone.md)で読みました。この章はその残りです。共通の道具は[第 1 回](01-migx-standalone-modes.md)、`TemplateTypeChecker` が使っているディレクティブを答える仕組みは[「使ったものだけが dependencies に」の章](../standalone/04-standalone-used-only.md)です。

1. [1. standalone への移行の入口](01-migx-standalone-modes.md)
2. **2. 宣言を standalone にする**（この章）
3. [3. 要らなくなった NgModule を消す](03-migx-prune-modules.md)
4. [4. bootstrapApplication に切り替える](04-migx-standalone-bootstrap.md)
5. [5. 制御フローへの移行の解析](05-migx-control-flow-parse.md)
6. [6. @if・@for・@switch を書く](06-migx-control-flow-blocks.md)
7. [7. inject() への移行の分析](07-migx-inject-analysis.md)
8. [8. inject() への移行の書き換え](08-migx-inject-rewrite.md)
9. [9. signal input への移行の内側](09-migx-signal-input-internals.md)
10. [10. ngClass と ngStyle](10-migx-ngclass-ngstyle.md)
11. [11. クエリと output の移行の残り](11-migx-queries-outputs.md)
12. [12. spec と issue](12-migx-tests-issues.md)

## 1. どの NgModule の、どの宣言を変えるか

📄 `angular/packages/core/schematics/ng-generate/standalone-migration/to-standalone.ts` L586–625 （▶ の行: 589–590, 592, 594, 603, 606–607, 609, 612, 614）

```ts
586 │ function hasNgModuleMetadataElements(
587 │   node: ts.Node,
588 │ ): node is ts.PropertyAssignment | ts.ShorthandPropertyAssignment {
589 ▶   if (ts.isPropertyAssignment(node)) {
590 ▶     return !ts.isArrayLiteralExpression(node.initializer) || node.initializer.elements.length > 0;
591 │   }
592 ▶   if (ts.isShorthandPropertyAssignment(node)) {
593 │     // For shorthand properties, we assume they have elements since they reference a variable
594 ▶     return true;
595 │   }
596 │   return false;
597 │ }
598 │ 
599 │ /** Finds all modules whose declarations can be migrated. */
600 │ function findNgModuleClassesToMigrate(sourceFile: ts.SourceFile, typeChecker: ts.TypeChecker) {
601 │   const modules: ts.ClassDeclaration[] = [];
602 │ 
603 ▶   if (getImportSpecifier(sourceFile, '@angular/core', 'NgModule')) {
604 │     sourceFile.forEachChild(function walk(node) {
605 │       if (ts.isClassDeclaration(node)) {
606 ▶         const decorator = getAngularDecorators(typeChecker, ts.getDecorators(node) || []).find(
607 ▶           (current) => current.name === 'NgModule',
608 │         );
609 ▶         const metadata = decorator ? extractMetadataLiteral(decorator.node) : null;
610 │ 
611 │         if (metadata) {
612 ▶           const declarations = findLiteralProperty(metadata, 'declarations');
613 │ 
614 ▶           if (declarations != null && hasNgModuleMetadataElements(declarations)) {
615 │             modules.push(node);
616 │           }
617 │         }
618 │       }
619 │ 
620 │       node.forEachChild(walk);
621 │     });
622 │   }
623 │ 
624 │   return modules;
625 │ }
```

603 行目、そのファイルが `@angular/core` から `NgModule` を import していなければ、ファイルの中を歩きもしません。606〜608 行目で Angular のデコレーターのうち名前が `NgModule` のものを取り、609 行目の `extractMetadataLiteral`（引数が 1 つのオブジェクトリテラルのときだけそれを返す）で中身を取ります。612〜614 行目、`declarations` が「要素がある」と見なせる NgModule だけを集めます。その判定が 586〜597 行目の `hasNgModuleMetadataElements` で、配列リテラルなら要素が 1 つ以上、配列リテラルでない式（`declarations: DECLS`）と省略形（`{ declarations }`、594 行目）は中身が分からないので「ある」とします。

📄 `angular/packages/core/schematics/ng-generate/standalone-migration/to-standalone.ts` L751–761 （▶ の行: 755, 757–759）

```ts
751 │ export function extractDeclarationsFromModule(
752 │   ngModule: ts.ClassDeclaration,
753 │   templateTypeChecker: TemplateTypeChecker,
754 │ ): ts.ClassDeclaration[] {
755 ▶   const metadata = templateTypeChecker.getNgModuleMetadata(ngModule);
756 │   return metadata
757 ▶     ? (metadata.declarations
758 ▶         .filter((decl) => ts.isClassDeclaration(decl.node))
759 ▶         .map((decl) => decl.node) as ts.ClassDeclaration[])
760 │     : [];
761 │ }
```

宣言の一覧は、ソースの配列ではなく、Angular のコンパイラが解析した NgModule のメタデータから取ります（755 行目の `getNgModuleMetadata`）。だから `declarations: DECLS` のように変数を通していても、中のクラスまで分かります（記録の「declarations が変数」の回で `Highlight` と `ShoutPipe` は変わっています）。

📄 `angular/packages/core/schematics/ng-generate/standalone-migration/to-standalone.ts` L710–744 （▶ の行: 713, 716–717, 722–724, 726, 732, 736–737, 739, 743）

```ts
710 │   const metadata = templateTypeChecker.getNgModuleMetadata(ngModule);
711 │   const metaLiteral =
712 │     metadata && metadata.decorator ? extractMetadataLiteral(metadata.decorator) : null;
713 ▶   const bootstrapProp = metaLiteral ? findLiteralProperty(metaLiteral, 'bootstrap') : null;
714 │ 
715 │   // If there's no `bootstrap`, we can't filter.
716 ▶   if (!bootstrapProp) {
717 ▶     return declarations;
718 │   }
719 │ 
720 │   // If we can't analyze the `bootstrap` property, we can't safely determine which
721 │   // declarations aren't bootstrapped so we assume that all of them are.
722 ▶   if (
723 ▶     !ts.isPropertyAssignment(bootstrapProp) ||
724 ▶     !ts.isArrayLiteralExpression(bootstrapProp.initializer)
725 │   ) {
726 ▶     return [];
727 │   }
728 │ 
729 │   const bootstrappedClasses = new Set<ts.ClassDeclaration>();
730 │ 
731 │   for (const el of bootstrapProp.initializer.elements) {
732 ▶     const referencedClass = ts.isIdentifier(el) ? findClassDeclaration(el, typeChecker) : null;
733 │ 
734 │     // If we can resolve an element to a class, we can filter it out,
735 │     // otherwise assume that the array isn't static.
736 ▶     if (referencedClass) {
737 ▶       bootstrappedClasses.add(referencedClass);
738 │     } else {
739 ▶       return [];
740 │     }
741 │   }
742 │ 
743 ▶   return declarations.filter((ref) => !bootstrappedClasses.has(ref));
744 │ }
```

1. **716〜718 行目：`bootstrap` が無ければ全部**

   ふつうの NgModule の宣言は全部変えます。
2. **722〜727 行目：配列リテラルでなければ 1 つも変えない**

   `bootstrap: ROOTS` のように中身が読めないと、どれが起動されるコンポーネントか分からないので、その NgModule の宣言は全部残します（記録の「bootstrap が配列リテラルでない」の回で、`App` だけでなく `Hello` も変わっていません）。
3. **731〜741 行目：要素が 1 つでもクラスに解決できなければ 1 つも変えない**

   739 行目の `return []` です。
4. **743 行目：起動されるクラスを除く**

   除いたクラスは[第 4 回](04-migx-standalone-bootstrap.md)の段で変えます。

## 2. デコレーターを書き換える

📄 `angular/packages/core/schematics/ng-generate/standalone-migration/to-standalone.ts` L157–164 （▶ の行: 158, 160–161）

```ts
157 │   } else {
158 ▶     const pipeMeta = typeChecker.getPipeMetadata(decl);
159 │ 
160 ▶     if (pipeMeta && pipeMeta.decorator && !pipeMeta.isStandalone) {
161 ▶       tracker.replaceNode(pipeMeta.decorator, markDecoratorAsStandalone(pipeMeta.decorator));
162 │     }
163 │   }
164 │ }
```

ディレクティブとコンポーネントでなければ、158 行目でパイプのメタデータを取り、standalone でなければ 161 行目でデコレーターを置き換えます。パイプには `imports` が無いので、`standalone: false` を消すだけです（記録の `@Pipe({ name: 'shout', standalone: false })` → `@Pipe({ name: 'shout' })`）。

📄 `angular/packages/core/schematics/ng-generate/standalone-migration/to-standalone.ts` L494–533 （▶ の行: 494, 501–503, 505, 508, 510–511, 513, 515, 518, 520, 523, 525, 529）

```ts
494 ▶   if (!ts.isCallExpression(node.expression) || node.expression.arguments.length > 1) {
495 │     return node;
496 │   }
497 │ 
498 │   let literalProperties: ts.ObjectLiteralElementLike[];
499 │   let hasTrailingComma = false;
500 │ 
501 ▶   if (node.expression.arguments.length === 0) {
502 ▶     literalProperties = [ts.factory.createPropertyAssignment(name, initializer)];
503 ▶   } else if (ts.isObjectLiteralExpression(node.expression.arguments[0])) {
504 │     const literal = node.expression.arguments[0];
505 ▶     const existingProperty = findLiteralProperty(literal, name);
506 │     hasTrailingComma = literal.properties.hasTrailingComma;
507 │ 
508 ▶     if (existingProperty && ts.isPropertyAssignment(existingProperty)) {
509 │       literalProperties = literal.properties.slice();
510 ▶       literalProperties[literalProperties.indexOf(existingProperty)] =
511 ▶         ts.factory.updatePropertyAssignment(existingProperty, existingProperty.name, initializer);
512 │     } else {
513 ▶       literalProperties = [
514 │         ...literal.properties,
515 ▶         ts.factory.createPropertyAssignment(name, initializer),
516 │       ];
517 │     }
518 ▶   } else {
519 │     // Unsupported case (e.g. `@Component(SOME_CONST)`). Return the original node.
520 ▶     return node;
521 │   }
522 │ 
523 ▶   // Use `createDecorator` instead of `updateDecorator`, because
524 │   // the latter ends up duplicating the node's leading comment.
525 ▶   return ts.factory.createDecorator(
526 │     ts.factory.createCallExpression(node.expression.expression, node.expression.typeArguments, [
527 │       ts.factory.createObjectLiteralExpression(
528 │         ts.factory.createNodeArray(literalProperties, hasTrailingComma),
529 ▶         literalProperties.length > 1,
530 │       ),
531 │     ]),
532 │   );
533 │ }
```

コンポーネントに `imports` を足す `setPropertyOnAngularDecorator` です。494 行目、引数が 2 つ以上の呼び出しはそのまま返します。引数が無ければ 502 行目で `{ imports: […] }` を作り、オブジェクトリテラルなら、同じ名前のプロパティがあれば 510〜511 行目で中身を差し替え、無ければ 513〜516 行目で末尾に足します。`@Component(SOME_CONST)` のような形は 518〜521 行目で諦めます。523〜524 行目のコメントのとおり、`updateDecorator` ではなく `createDecorator` で作り直すのは、前者だとノードの前のコメントが 2 重に出るからです（759db12e0b6、2023-02-06、#48966。報告は #48943）。529 行目、プロパティが 2 つ以上なら複数行のオブジェクトにします。記録で `selector` などの字下げが 2 から 4 に変わっているのは、この印字のためです。

## 3. テンプレートの依存から imports を作る

📄 `angular/packages/core/schematics/ng-generate/standalone-migration/to-standalone.ts` L183–220 （▶ の行: 183–185, 191, 194–196, 203–205, 207, 214）

```ts
183 ▶   const templateDependencies = findTemplateDependencies(decl, typeChecker, program);
184 ▶   const usedDependenciesInMigration = new Set(
185 ▶     templateDependencies.filter((dep) => allDeclarations.has(dep.node)),
186 │   );
187 │   const seenImports = new Set<string>();
188 │   const resolvedDependencies: PotentialImport[] = [];
189 │ 
190 │   for (const dep of templateDependencies) {
191 ▶     const importLocation = findImportLocation(
192 │       dep as Reference<NamedClassDeclaration>,
193 │       decl,
194 ▶       usedDependenciesInMigration.has(dep)
195 ▶         ? PotentialImportMode.ForceDirect
196 ▶         : PotentialImportMode.Normal,
197 │       typeChecker,
198 │     );
199 │ 
200 │     if (importLocation) {
201 │       // Create a unique key that includes both the symbol name and module specifier
202 │       // to handle cases where the same symbol name is imported from different modules
203 ▶       const importKey = importLocation.moduleSpecifier
204 ▶         ? `${importLocation.symbolName}::${importLocation.moduleSpecifier}`
205 ▶         : importLocation.symbolName;
206 │ 
207 ▶       if (!seenImports.has(importKey)) {
208 │         seenImports.add(importKey);
209 │         resolvedDependencies.push(importLocation);
210 │       }
211 │     }
212 │   }
213 │ 
214 ▶   return potentialImportsToExpressions(
215 │     resolvedDependencies,
216 │     decl.getSourceFile(),
217 │     tracker,
218 │     importRemapper,
219 │   );
220 │ }
```

183 行目でテンプレートが実際に使ったディレクティブとパイプを集めます。184〜186 行目、そのうち**この移行で standalone になるもの**には、194〜196 行目で `PotentialImportMode.ForceDirect`（宣言している NgModule ではなくクラスそのものを import する）を指定します。今はまだ NgModule に宣言されているクラスなので、ふつうに聞くと NgModule を返されるからです。203〜210 行目、同じ名前でも別のモジュールから来るものを区別するため、キーを「名前::モジュール」にして重複を除きます（aeb3e6c6a52、2025-09-19、#63934）。

📄 `angular/packages/core/schematics/ng-generate/standalone-migration/to-standalone.ts` L674–694 （▶ の行: 674–675, 678–682, 688）

```ts
674 ▶   if (usedPipes !== null) {
675 ▶     const potentialPipes = typeChecker.getPotentialPipes(decl);
676 │ 
677 │     for (const pipe of potentialPipes) {
678 ▶       const sourceFile = program.getSourceFile(pipe.ref.filePath);
679 ▶       const node = sourceFile ? findTightestNode(sourceFile, pipe.ref.position) : null;
680 ▶       const classDecl = node ? closestNode(node, ts.isClassDeclaration) : null;
681 ▶       if (classDecl && usedPipes.some((current) => pipe.name === current)) {
682 ▶         const owningModule = pipe.ref.moduleSpecifier
683 │           ? {
684 │               specifier: pipe.ref.moduleSpecifier,
685 │               resolutionContext: decl.getSourceFile().fileName,
686 │             }
687 │           : null;
688 ▶         results.push(new Reference(classDecl as NamedClassDeclaration, owningModule));
689 │       }
690 │     }
691 │   }
692 │ 
693 │   return results;
694 │ }
```

パイプは `getUsedPipes` が名前の配列しか返さないので、675 行目でスコープにある候補（`getPotentialPipes`）を全部取り、681 行目で使われた名前のものだけ残します。候補はファイルのパスと位置しか持たないので、678〜680 行目でそのファイルの AST を位置で下りてクラス宣言を探します（`findTightestNode`）。682〜687 行目、候補の参照がモジュール指定子を持つ（外のパッケージから来た）パイプなら、それを `Reference` に持たせ、688 行目で `Reference` を作ります。

📄 `angular/packages/core/schematics/ng-generate/standalone-migration/to-standalone.ts` L549–579 （▶ の行: 555, 562–563, 565–566, 569, 572, 574, 578）

```ts
549 │ export function findImportLocation(
550 │   target: Reference<NamedClassDeclaration>,
551 │   inContext: ts.Node,
552 │   importMode: PotentialImportMode,
553 │   typeChecker: TemplateTypeChecker,
554 │ ): PotentialImport | null {
555 ▶   const importLocations = typeChecker.getPotentialImportsFor(target, inContext, importMode);
556 │   let firstSameFileImport: PotentialImport | null = null;
557 │   let firstModuleImport: PotentialImport | null = null;
558 │ 
559 │   for (const location of importLocations) {
560 │     // Prefer a standalone import, if we can find one.
561 │     // Otherwise fall back to the first module-based import.
562 ▶     if (location.kind === PotentialImportKind.Standalone) {
563 ▶       return location;
564 │     }
565 ▶     if (!location.moduleSpecifier && !firstSameFileImport) {
566 ▶       firstSameFileImport = location;
567 │     }
568 │     if (
569 ▶       location.kind === PotentialImportKind.NgModule &&
570 │       !firstModuleImport &&
571 │       // ɵ is used for some internal Angular modules that we want to skip over.
572 ▶       !location.symbolName.startsWith('ɵ')
573 │     ) {
574 ▶       firstModuleImport = location;
575 │     }
576 │   }
577 │ 
578 ▶   return firstSameFileImport || firstModuleImport || importLocations[0] || null;
579 │ }
```

どこから import するかは、型チェックの部品の `getPotentialImportsFor` が返す候補から選びます。562〜564 行目、standalone のクラスとして import できる候補があれば、それを即座に使います。記録の「ライブラリの NgModule から来る依存」で、`NavModule` は `RouterModule` を import していますが、`Nav` には `RouterLink` と `RouterLinkActive` が直接入っています。無ければ、同じファイルの候補（565 行目）、名前が `ɵ` で始まらない NgModule（568〜575 行目、内部の `ɵInternalFormsSharedModule` を避けるため、32cf4e5cb98、#48942）の順です。記録の「別の NgModule から来る依存」は `path` を `src/app/feature` に絞った回で、`Highlight` と `ShoutPipe` は移行の外にあって standalone でもないので、`Panel` には `SharedModule` が入ります。

📄 `angular/packages/core/schematics/ng-generate/standalone-migration/to-standalone.ts` L230–262 （▶ の行: 236–237, 241–242, 245–246, 250–251, 260）

```ts
230 │ export function potentialImportsToExpressions(
231 │   potentialImports: PotentialImport[],
232 │   toFile: ts.SourceFile,
233 │   tracker: ChangeTracker,
234 │   importRemapper?: DeclarationImportsRemapper,
235 │ ): ts.Expression[] {
236 ▶   const processedDependencies = importRemapper
237 ▶     ? importRemapper(potentialImports)
238 │     : potentialImports;
239 │ 
240 │   return processedDependencies.map((importLocation) => {
241 ▶     if (importLocation.moduleSpecifier) {
242 ▶       return tracker.addImport(toFile, importLocation.symbolName, importLocation.moduleSpecifier);
243 │     }
244 │ 
245 ▶     const identifier = ts.factory.createIdentifier(importLocation.symbolName);
246 ▶     if (!importLocation.isForwardReference) {
247 │       return identifier;
248 │     }
249 │ 
250 ▶     const forwardRefExpression = tracker.addImport(toFile, 'forwardRef', '@angular/core');
251 ▶     const arrowFunction = ts.factory.createArrowFunction(
252 │       undefined,
253 │       undefined,
254 │       [],
255 │       undefined,
256 │       undefined,
257 │       identifier,
258 │     );
259 │ 
260 ▶     return ts.factory.createCallExpression(forwardRefExpression, undefined, [arrowFunction]);
261 │   });
262 │ }
```

236〜238 行目で [第 1 回](01-migx-standalone-modes.md)の `knownInternalAliasRemapper`（`NgForOf` → `NgFor`）を通し、241〜243 行目、別のファイルのクラスなら `ChangeTracker` に import 文を足させて、その識別子を使います。同じファイルのクラスで、それが使う側より後ろで宣言されているとき（`isForwardReference`）は、250〜260 行目で `forwardRef(() => X)` にします。記録の「同じファイルの後ろで宣言されたコンポーネント」で `TreeList` に入った `forwardRef(() => TreeItem)` がこれです。クラスは宣言より前で値として使えないからで、実行時の扱いは[forwardRef の章](../standalone/05-standalone-forward-ref.md)です。

## 4. NgModule の declarations を imports へ

📄 `angular/packages/core/schematics/ng-generate/standalone-migration/to-standalone.ts` L295–318 （▶ の行: 302, 304–305, 308–309, 311–312, 316）

```ts
295 │ function moveDeclarationsToImports(
296 │   literal: ts.ObjectLiteralExpression,
297 │   allDeclarations: Set<ts.ClassDeclaration>,
298 │   typeChecker: ts.TypeChecker,
299 │   templateTypeChecker: TemplateTypeChecker,
300 │   tracker: ChangeTracker,
301 │ ): void {
302 ▶   const declarationsProp = findLiteralProperty(literal, 'declarations');
303 │ 
304 ▶   if (!declarationsProp) {
305 ▶     return;
306 │   }
307 │ 
308 ▶   const declarationsToPreserve: ts.Expression[] = [];
309 ▶   const declarationsToCopy: ts.Expression[] = [];
310 │   const properties: ts.ObjectLiteralElementLike[] = [];
311 ▶   const importsProp = findLiteralProperty(literal, 'imports');
312 ▶   const hasAnyArrayTrailingComma = literal.properties.some(
313 │     (prop) =>
314 │       ts.isPropertyAssignment(prop) &&
315 │       ts.isArrayLiteralExpression(prop.initializer) &&
316 ▶       prop.initializer.elements.hasTrailingComma,
317 │   );
318 │ 
```

📄 `angular/packages/core/schematics/ng-generate/standalone-migration/to-standalone.ts` L319–358 （▶ の行: 328, 330–331, 339, 341, 343, 346, 351, 356）

```ts
319 │   // Separate the declarations that we want to keep and ones we need to copy into the `imports`.
320 │   if (
321 │     ts.isPropertyAssignment(declarationsProp) ||
322 │     ts.isShorthandPropertyAssignment(declarationsProp)
323 │   ) {
324 │     // Handle both regular and shorthand property assignments
325 │     if (ts.isPropertyAssignment(declarationsProp)) {
326 │       // If the declarations are an array, we can analyze it to
327 │       // find any classes from the current migration.
328 ▶       if (ts.isArrayLiteralExpression(declarationsProp.initializer)) {
329 │         for (const el of declarationsProp.initializer.elements) {
330 ▶           if (ts.isIdentifier(el)) {
331 ▶             const correspondingClass = findClassDeclaration(el, typeChecker);
332 │ 
333 │             if (
334 │               !correspondingClass ||
335 │               // Check whether the declaration is either standalone already or is being converted
336 │               // in this migration. We need to check if it's standalone already, in order to correct
337 │               // some cases where the main app and the test files are being migrated in separate
338 │               // programs.
339 ▶               isStandaloneDeclaration(correspondingClass, allDeclarations, templateTypeChecker)
340 │             ) {
341 ▶               declarationsToCopy.push(el);
342 │             } else {
343 ▶               declarationsToPreserve.push(el);
344 │             }
345 │           } else {
346 ▶             declarationsToCopy.push(el);
347 │           }
348 │         }
349 │       } else {
350 │         // Otherwise create a spread that will be copied into the `imports`.
351 ▶         declarationsToCopy.push(ts.factory.createSpreadElement(declarationsProp.initializer));
352 │       }
353 │     } else {
354 │       // For shorthand properties, treat them as unanalyzable and use spread syntax
355 │       // shorthand properties were being ignored, now they're detected and treated as spreads
356 ▶       declarationsToCopy.push(ts.factory.createSpreadElement(declarationsProp.name));
357 │     }
358 │   }
```

`declarations` の要素を「`imports` に写すもの」と「`declarations` に残すもの」に分けます。識別子なら 331 行目でクラスを探し、339 行目の `isStandaloneDeclaration`（下）が真なら写し、偽なら残します。識別子でない要素（`...OTHER` など）は 346 行目で写します。配列リテラルでなければ 351 行目で `...declarations の式`、省略形なら 356 行目で `...declarations` のスプレッドにします（51a0b593898、2025-09-30、#64160）。

📄 `angular/packages/core/schematics/ng-generate/standalone-migration/to-standalone.ts` L945–957 （▶ の行: 950–951, 954–956）

```ts
945 │ function isStandaloneDeclaration(
946 │   node: ts.ClassDeclaration,
947 │   declarationsInMigration: Set<ts.ClassDeclaration>,
948 │   templateTypeChecker: TemplateTypeChecker,
949 │ ): boolean {
950 ▶   if (declarationsInMigration.has(node)) {
951 ▶     return true;
952 │   }
953 │ 
954 ▶   const metadata =
955 ▶     templateTypeChecker.getDirectiveMetadata(node) || templateTypeChecker.getPipeMetadata(node);
956 ▶   return metadata != null && metadata.isStandalone;
957 │ }
```

この移行で変えるクラス（950 行目）か、もう standalone のクラス（954〜956 行目）なら写します。後者は、アプリの tsconfig とテストの tsconfig で別々のプログラムを回すとき、先の回で standalone になったものを後の回でも正しく扱うためです（336〜338 行目のコメント）。

📄 `angular/packages/core/schematics/ng-generate/standalone-migration/to-standalone.ts` L375–403 （▶ の行: 376–377, 382–383, 389, 395, 401）

```ts
375 │   for (const prop of literal.properties) {
376 ▶     if (!isNamedPropertyAssignment(prop) && !ts.isShorthandPropertyAssignment(prop)) {
377 ▶       properties.push(prop);
378 │       continue;
379 │     }
380 │ 
381 │     // If we have declarations to preserve, update the existing property, otherwise drop it.
382 ▶     if (prop === declarationsProp) {
383 ▶       if (declarationsToPreserve.length > 0) {
384 │         const hasTrailingComma =
385 │           ts.isPropertyAssignment(prop) && ts.isArrayLiteralExpression(prop.initializer)
386 │             ? prop.initializer.elements.hasTrailingComma
387 │             : hasAnyArrayTrailingComma;
388 │ 
389 ▶         properties.push(
390 │           ts.factory.createPropertyAssignment(
391 │             prop.name,
392 │             ts.factory.createArrayLiteralExpression(
393 │               ts.factory.createNodeArray(
394 │                 declarationsToPreserve,
395 ▶                 hasTrailingComma && declarationsToPreserve.length > 2,
396 │               ),
397 │             ),
398 │           ),
399 │         );
400 │       }
401 ▶       continue;
402 │     }
403 │ 
```

📄 `angular/packages/core/schematics/ng-generate/standalone-migration/to-standalone.ts` L419–447 （▶ の行: 419–420, 422, 425, 430）

```ts
419 ▶         } else {
420 ▶           initializer = ts.factory.createArrayLiteralExpression(
421 │             ts.factory.createNodeArray(
422 ▶               [ts.factory.createSpreadElement(prop.initializer), ...declarationsToCopy],
423 │               // Expect the declarations to be greater than 1 since
424 │               // we have the pre-existing initializer already.
425 ▶               hasAnyArrayTrailingComma && declarationsToCopy.length > 1,
426 │             ),
427 │           );
428 │         }
429 │ 
430 ▶         properties.push(ts.factory.updatePropertyAssignment(prop, prop.name, initializer));
431 │         continue;
432 │       }
433 │     }
434 │ 
435 │     // Retain any remaining properties.
436 │     properties.push(prop);
437 │   }
438 │ 
439 │   tracker.replaceNode(
440 │     literal,
441 │     ts.factory.updateObjectLiteralExpression(
442 │       literal,
443 │       ts.factory.createNodeArray(properties, literal.properties.hasTrailingComma),
444 │     ),
445 │     ts.EmitHint.Expression,
446 │   );
447 │ }
```

残すものがあれば 383〜400 行目で `declarations` をその要素だけで作り直し、無ければ 401 行目の `continue` でプロパティごと落とします。記録の 1 回目で `AppModule` が `declarations: [App]` を残しているのは、`App` が起動されるクラスで移行に入っていないからです。既にある `imports` が配列リテラルでなければ、420〜427 行目で `[...imports の式, ...写すもの]` の新しい配列にします。記録の「declarations が変数」の回の `imports: [CommonModule, ...DECLS]` は 351 行目のスプレッドです。`exports` は触りません。

## 5. TestBed の spec

📄 `angular/packages/core/schematics/ng-generate/standalone-migration/to-standalone.ts` L628–652 （▶ の行: 630, 632, 634–636, 639–641）

```ts
628 │ export function findTestObjectsToMigrate(sourceFile: ts.SourceFile, typeChecker: ts.TypeChecker) {
629 │   const testObjects: ts.ObjectLiteralExpression[] = [];
630 ▶   const {testBed, catalyst} = getTestingImports(sourceFile);
631 │ 
632 ▶   if (testBed || catalyst) {
633 │     sourceFile.forEachChild(function walk(node) {
634 ▶       if (isTestCall(typeChecker, node, testBed, catalyst)) {
635 ▶         const config = node.arguments[0];
636 ▶         const declarations = findLiteralProperty(config, 'declarations');
637 │         if (
638 │           declarations &&
639 ▶           ts.isPropertyAssignment(declarations) &&
640 ▶           ts.isArrayLiteralExpression(declarations.initializer) &&
641 ▶           declarations.initializer.elements.length > 0
642 │         ) {
643 │           testObjects.push(config);
644 │         }
645 │       }
646 │ 
647 │       node.forEachChild(walk);
648 │     });
649 │   }
650 │ 
651 │   return testObjects;
652 │ }
```

📄 `angular/packages/core/schematics/ng-generate/standalone-migration/to-standalone.ts` L901–927 （▶ の行: 915, 917–920）

```ts
901 │ function extractDeclarationsFromTestObject(
902 │   obj: ts.ObjectLiteralExpression,
903 │   typeChecker: ts.TypeChecker,
904 │ ): ts.ClassDeclaration[] {
905 │   const results: ts.ClassDeclaration[] = [];
906 │   const declarations = findLiteralProperty(obj, 'declarations');
907 │ 
908 │   if (
909 │     declarations &&
910 │     hasNgModuleMetadataElements(declarations) &&
911 │     ts.isPropertyAssignment(declarations) &&
912 │     ts.isArrayLiteralExpression(declarations.initializer)
913 │   ) {
914 │     for (const element of declarations.initializer.elements) {
915 ▶       const declaration = findClassDeclaration(element, typeChecker);
916 │ 
917 ▶       // Note that we only migrate classes that are in the same file as the testing module,
918 ▶       // because external fixture components are somewhat rare and handling them is going
919 ▶       // to involve a lot of assumptions that are likely to be incorrect.
920 ▶       if (declaration && declaration.getSourceFile().fileName === obj.getSourceFile().fileName) {
921 │         results.push(declaration);
922 │       }
923 │     }
924 │   }
925 │ 
926 │   return results;
927 │ }
```

`configureTestingModule({ declarations: [...] })` の、配列リテラルで要素があるもの（637〜642 行目）を集めます。その中のクラスのうち、変えるのは **spec と同じファイルで宣言されたもの**だけです（920 行目）。917〜919 行目のコメントのとおり、別のファイルのテスト用コンポーネントは珍しく、扱うと外れた前提が増えるからです。

📄 `angular/packages/core/schematics/ng-generate/standalone-migration/to-standalone.ts` L837–865 （▶ の行: 844, 850, 853, 857–860）

```ts
837 │   for (const obj of testObjects) {
838 │     const declarations = extractDeclarationsFromTestObject(obj, typeChecker);
839 │ 
840 │     if (declarations.length === 0) {
841 │       continue;
842 │     }
843 │ 
844 ▶     const importsProp = findLiteralProperty(obj, 'imports');
845 │     const importElements =
846 │       importsProp &&
847 │       hasNgModuleMetadataElements(importsProp) &&
848 │       ts.isPropertyAssignment(importsProp) &&
849 │       ts.isArrayLiteralExpression(importsProp.initializer)
850 ▶         ? importsProp.initializer.elements.filter((el) => {
851 │             // Filter out calls since they may be a `ModuleWithProviders`.
852 │             return (
853 ▶               !ts.isCallExpression(el) &&
854 │               // Also filter out the animations modules since they throw errors if they're imported
855 │               // multiple times and it's common for apps to use the `NoopAnimationsModule` to
856 │               // disable animations in screenshot tests.
857 ▶               !isClassReferenceInAngularModule(
858 ▶                 el,
859 ▶                 /^BrowserAnimationsModule|NoopAnimationsModule$/,
860 ▶                 'platform-browser/animations',
861 │                 typeChecker,
862 │               )
863 │             );
864 │           })
865 │         : null;
```

📄 `angular/packages/core/schematics/ng-generate/standalone-migration/to-standalone.ts` L867–892 （▶ の行: 868, 872, 878, 881, 886）

```ts
867 │     for (const decl of declarations) {
868 ▶       if (seenDeclarations.has(decl)) {
869 │         continue;
870 │       }
871 │ 
872 ▶       const [decorator] = getAngularDecorators(typeChecker, ts.getDecorators(decl) || []);
873 │ 
874 │       if (decorator) {
875 │         seenDeclarations.add(decl);
876 │         decorators.push(decorator);
877 │ 
878 ▶         if (decorator.name === 'Component' && importElements) {
879 │           // We try to de-duplicate the imports being added to a component, because it may be
880 │           // declared in different testing modules with a different set of imports.
881 ▶           let imports = componentImports.get(decorator.node);
882 │           if (!imports) {
883 │             imports = new Set();
884 │             componentImports.set(decorator.node, imports);
885 │           }
886 ▶           importElements.forEach((imp) => imports!.add(imp));
887 │         }
888 │       }
889 │     }
890 │   }
891 │ 
892 │   return {decorators, componentImports};
```

spec の中のテスト用コンポーネントは、テンプレートの型チェックの結果を使えないので、テストの `imports` を**丸ごと**コンポーネントの `imports` に写します（878〜887 行目）。外すのは 2 種類で、853 行目の呼び出し（`X.forRoot()` など `ModuleWithProviders` かもしれないもの）と、857〜862 行目の animations のモジュールです。後者は 2268278ce99（2023-02-21）で入り、コミットの説明は「2 回 import するとエラーを投げるから」です。

ところが 857 行目の判定は[第 1 回](01-migx-standalone-modes.md)5 節の `isClassReferenceInAngularModule` で、22.2.7 の `NoopAnimationsModule` の宣言は `@angular/platform-browser/types/animations.d.ts` にあるので当たりません。記録の「TestBed の spec」の回で、`Host` の `imports` に `NoopAnimationsModule` が入っているのはそのためです。なお 859 行目の正規表現は `^BrowserAnimationsModule` か `NoopAnimationsModule$` の「または」で、全体を `^(…|…)$` で囲んでいません（名前が完全に一致しなくても当たる書き方です）。

📄 `angular/packages/core/schematics/ng-generate/standalone-migration/to-standalone.ts` L781–820 （▶ の行: 784–785, 790–792, 798, 806, 813, 818–819）

```ts
781 │   for (const decorator of decorators) {
782 │     const closestClass = closestNode(decorator.node, ts.isClassDeclaration);
783 │ 
784 ▶     if (decorator.name === 'Pipe' || decorator.name === 'Directive') {
785 ▶       tracker.replaceNode(decorator.node, markDecoratorAsStandalone(decorator.node));
786 │ 
787 │       if (closestClass) {
788 │         allDeclarations.add(closestClass);
789 │       }
790 ▶     } else if (decorator.name === 'Component') {
791 ▶       const newDecorator = markDecoratorAsStandalone(decorator.node);
792 ▶       const importsToAdd = componentImports.get(decorator.node);
793 │ 
794 │       if (closestClass) {
795 │         allDeclarations.add(closestClass);
796 │       }
797 │ 
798 ▶       if (importsToAdd && importsToAdd.size > 0) {
799 │         const hasTrailingComma =
800 │           importsToAdd.size > 2 &&
801 │           !!extractMetadataLiteral(decorator.node)?.properties.hasTrailingComma;
802 │         const importsArray = ts.factory.createNodeArray(Array.from(importsToAdd), hasTrailingComma);
803 │ 
804 │         tracker.replaceNode(
805 │           decorator.node,
806 ▶           setPropertyOnAngularDecorator(
807 │             newDecorator,
808 │             'imports',
809 │             ts.factory.createArrayLiteralExpression(importsArray),
810 │           ),
811 │         );
812 │       } else {
813 ▶         tracker.replaceNode(decorator.node, newDecorator);
814 │       }
815 │     }
816 │   }
817 │ 
818 ▶   for (const obj of testObjects) {
819 ▶     moveDeclarationsToImports(obj, allDeclarations, typeChecker, templateTypeChecker, tracker);
820 │   }
```

パイプとディレクティブは 785 行目で `standalone: false` を消すだけ、コンポーネントは 791 行目で同じことをしてから、写す `imports` があれば 806〜810 行目で足します。最後に 818〜820 行目、テストのオブジェクトにも 4 節の `moveDeclarationsToImports` を当て、`declarations` を `imports` に移します。記録で `configureTestingModule` の中が `imports: [SharedModule, NoopAnimationsModule, Host, Hello]` になっているのがそれで、`Hello` は spec の外のクラスですが、`AppModule` の段で移行に入っているので写されます。

## 6. デモ：宣言の形を切り替える

> **🧪 DEMO — convert-to-standalone の前後（記録）**
>
> 記録のスクリプト（`rec-to-standalone.mjs`）が、形を変えた 7 つの小さなプロジェクトを作業用の場所に書き、本物の `@angular/core` 22.2.7 の `standalone-migration` を `mode: 'convert-to-standalone'` で 1 回ずつ走らせました（Node v24.22.1、`node_modules` は npm の 22.2.7）。
>
> options `mode: convert-to-standalone, path: './'` ／ 書き換わったファイル 5 個
>
> ▶ [このデモはサイトで動かせます](https://angular-deep-dive-cyan.vercel.app/chapter/migx-to-standalone)

## テストと直し方

spec は `test/standalone_migration_spec.ts` の `describe('standalone migration')`（16 行目）で、この章に当たる it は次のとおりです。

| 約束 | it（行） |
| --- | --- |
| declarations を imports へ（作る・足す・スプレッド） | 262・283・305・332・359・383・407 |
| ディレクティブ・パイプ・別ファイル・path で絞る | 432・456・500・480 |
| テンプレートの依存（同じ移行・既に standalone・移行の外は NgModule・外部・パイプ） | 569・693・745・823・892・968 |
| TestBed（inline の NgModule・TestBed で宣言・ModuleWithProviders を写さない） | 1025・1238・1320 |
| テストの animations のモジュールを写さない | 1484（Noop）・1528（Browser） |
| bootstrap を持つ NgModule | 1686・1704・1733 |
| forwardRef | 1783・1831・1872 |
| 省略形の declarations | 5601・5653・5707・5757 |

📄 `走らせたコマンドと結果（../angular、8576f161ae4、2026-12-01）`

```
cd ~/angular-research/angular   # 8576f161ae4
pnpm bazel test //packages/core/schematics/test:test --nocache_test_results --test_output=all \
  "--test_arg=--filter=standalone migration"
# 117 specs（16 shard の合計）, 0 failures
//packages/core/schematics/test:test                                     PASSED in 3.8s
```

1484 行目と 1528 行目の it が通るのは、beforeEach の 81 行目で偽の `.d.ts` を `/node_modules/@angular/platform-browser/animations/index.d.ts` に置いているからです。5 節の食い違いを直すなら、857〜862 行目の判定を、spec のファイルが `@angular/platform-browser/animations` から import した名前かどうか（`getImportSpecifier` と同じ考え方）で見る形が考えられます。spec は、animations の偽の `.d.ts` を 22.2.7 と同じ `types/animations.d.ts` に置いて再 export させた it を、1484 行目の隣に足します。

## 聞かれそうな質問

**Q. 移行したコンポーネントの imports には、NgModule が入りますか、クラスが入りますか？**

`getPotentialImportsFor` の候補に standalone のクラスがあればクラスです（562〜564 行目）。この移行で standalone になるクラスは 194〜196 行目で `ForceDirect` を指定するのでクラスが入ります。移行の外で standalone でもないクラスは、宣言している NgModule が入ります（記録の「別の NgModule から来る依存」）。

**Q. AppModule の App が変わらないのはなぜですか？**

`filterNonBootstrappedDeclarations` が `bootstrap` に入っているクラスを除くからです（743 行目）。`bootstrap` が配列リテラルでないか、要素をクラスに解決できなければ、その NgModule の宣言は 1 つも変えません（726・739 行目）。

**Q. declarations: DECLS のような変数でも移行できますか？**

できます。宣言の一覧はコンパイラのメタデータから取り（755 行目）、NgModule の側は 351 行目で `...DECLS` のスプレッドとして `imports` に写します。

**Q. spec の中のテスト用コンポーネントの imports はどう決まりますか？**

テストの `imports` を丸ごと写します（878〜887 行目）。呼び出し（`forRoot()` など）は 853 行目で外します。animations のモジュールも 857〜862 行目で外すつもりですが、22.2.7 のパッケージの置き方では当たらず、写されます。

**Q. forwardRef が付くのはどんなときですか？**

同じファイルの、使う側より後ろで宣言されたクラスを import するときです（246〜260 行目）。別のファイルなら import 文を足すので要りません。

## 読み終えて

- 変える宣言は、コンパイラのメタデータから取り、`bootstrap` のクラスを除く。`bootstrap` が読めなければその NgModule は丸ごと残す。
- コンポーネントの `imports` は、テンプレートが使ったものを `getPotentialImportsFor` の候補から選ぶ。standalone のクラスが先、次に同じファイル、次に `ɵ` で始まらない NgModule。
- NgModule の側は `declarations` を `imports` に写し、写せないものだけ `declarations` に残す。読めない形はスプレッドにする。
- TestBed は spec と同じファイルのクラスだけ変え、テストの `imports` を丸ごと写す。animations を外す判定は 22.2.7 のパッケージでは効かない。

---

← 前: [standalone への移行の入口：3 つのモードと共通の道具](01-migx-standalone-modes.md)  
次: [要らなくなった NgModule を消す：prune-modules.ts](03-migx-prune-modules.md) →
