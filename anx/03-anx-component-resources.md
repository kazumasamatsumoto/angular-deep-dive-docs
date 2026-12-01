[目次](../README.md) › [デコレーターの解析の読み残し：@Component・@Directive・@NgModule・@Injectable の handler を行で埋める](README.md) › 第 3 回 / 全 12 回

# templateUrl と styleUrls を読む：resources.ts とコンポーネントの小道具

> component/src/resources.ts・util.ts・metadata.ts：テンプレートとスタイルのファイルの解決と先読み（preanalyze）、インラインと外部の違い、ソースマップのための情報、styles の文字列と配列、animations の扱い。

angular/angular · 読了 約 12 分 · 発展 · [サイトで読む（デモが動きます）](https://angular-deep-dive-cyan.vercel.app/chapter/anx-component-resources)

---

この章では、`templateUrl`・`styleUrl`・`styleUrls`・`styles`（文字列と配列）とテンプレートの `<style>`・`<link>` が、どの関数で読まれ、どの順で 1 つの `styles` の配列になり、ファイルが無いときにどの診断になるかを読みます。あわせて、ɵsetClassMetadata（開発モードでデコレーターの中身を実行時に残す呼び出し）が外部ファイルを中身に書き換える `transformDecoratorResources` と、テンプレートが読めなかったときの `createEmptyTemplate` を読みます。後者には、本物の記録で確かめた食い違いがあります。

読む対象は `packages/compiler-cli/src/ngtsc/annotations/component/src/resources.ts`（762 行）・`util.ts`・`metadata.ts` と、handler.ts のスタイルを集める行です。テンプレートの宣言を読む `parseTemplateDeclaration`・インラインのテンプレートを読む `extractTemplate` の前半・2 回の解析（`parseExtractedTemplate`）は[compiler-entry の章](../compiler/02-compiler-entry.md)、CLI がスタイルを前処理する側は[CLI のスタイルの章](../cli/04-cli-component-styles.md)、外部ファイルの変更で作り直す仕組みは[差分ビルドの章](../ngtsc/14-ngtsc-incremental.md)で読みました。

1. [1. @Component を読む](01-anx-component-analyze.md)
2. [2. コンポーネントを解決して書き出す](02-anx-component-resolve.md)
3. **3. templateUrl と styleUrls を読む**（この章）
4. [4. @Directive の共通の解析（1）](04-anx-directive-shared-host.md)
5. [5. @Directive の共通の解析（2）](05-anx-directive-shared-io.md)
6. [6. 関数で書く API を見つける](06-anx-signal-apis.md)
7. [7. DirectiveDecoratorHandler の残り](07-anx-directive-handler-rest.md)
8. [8. @NgModule を読む](08-anx-ngmodule-analyze.md)
9. [9. NgModule を解決して書き出す](09-anx-ngmodule-resolve.md)
10. [10. @Injectable と @Pipe と @Service](10-anx-injectable-pipe.md)
11. [11. handler が共有する道具と診断](11-anx-common-tools.md)
12. [12. spec と issue](12-anx-tests-issues.md)

## 1. テンプレートの宣言と、式で書いたテンプレート

📄 `angular/packages/compiler-cli/src/ngtsc/annotations/component/src/resources.ts` L96–126 （▶ の行: 99–101, 107–109, 120, 126）

```ts
 96 │ /**
 97 │  * Information extracted from the declaration of an inline template.
 98 │  */
 99 ▶ export interface InlineTemplateDeclaration extends CommonTemplateDeclaration {
100 ▶   isInline: true;
101 ▶   expression: ts.Expression;
102 │ }
103 │ 
104 │ /**
105 │  * Information extracted from the declaration of an external template.
106 │  */
107 ▶ export interface ExternalTemplateDeclaration extends CommonTemplateDeclaration {
108 ▶   isInline: false;
109 ▶   templateUrlExpression: ts.Expression;
110 │ }
111 │ 
112 │ /**
113 │  * The declaration of a template extracted from a component decorator.
114 │  *
115 │  * This data is extracted and stored separately to facilitate re-interpreting the template
116 │  * declaration whenever the compiler is notified of a change to a template file. With this
117 │  * information, `ComponentDecoratorHandler` is able to re-read the template and update the component
118 │  * record without needing to parse the original decorator again.
119 │  */
120 ▶ export type TemplateDeclaration = InlineTemplateDeclaration | ExternalTemplateDeclaration;
121 │ 
122 │ /** Determines the node to use for debugging purposes for the given TemplateDeclaration. */
123 │ export function getTemplateDeclarationNodeForError(
124 │   declaration: TemplateDeclaration,
125 │ ): ts.Expression {
126 ▶   return declaration.isInline ? declaration.expression : declaration.templateUrlExpression;
```

テンプレートの「宣言」は 2 種類です。インライン（100 行目 `isInline: true`）は `template` の式を、外部（108 行目 `isInline: false`）は `templateUrl` の式を持ちます。宣言をテンプレートの中身と分けて持つのは、115〜119 行目のコメントのとおり、.html だけが変わったときにデコレーターを読み直さずに作り直すためです（[第 2 回](02-anx-component-resolve.md)の `updateResources`）。126 行目は、エラーをどの式の上に出すかを選ぶ関数です。

📄 `angular/packages/compiler-cli/src/ngtsc/annotations/component/src/resources.ts` L171–209 （▶ の行: 172, 175, 187–188, 191, 196–197, 199, 202, 208）

```ts
171 │     } else {
172 ▶       const resolvedTemplate = evaluator.evaluate(template.expression);
173 │ 
174 │       // The identifier used for @Component.template cannot be resolved in local compilation mode. An error specific to this situation is generated.
175 ▶       assertLocalCompilationUnresolvedConst(
176 │         compilationMode,
177 │         resolvedTemplate,
178 │         template.expression,
179 │         'Unresolved identifier found for @Component.template field! ' +
180 │           'Did you import this identifier from a file outside of the compilation unit? ' +
181 │           'This is not allowed when Angular compiler runs in local mode. ' +
182 │           'Possible solutions: 1) Move the declaration into a file within the ' +
183 │           'compilation unit, 2) Inline the template, 3) Move the template into ' +
184 │           'a separate .html file and include it using @Component.templateUrl',
185 │       );
186 │ 
187 ▶       if (typeof resolvedTemplate !== 'string') {
188 ▶         throw createValueHasWrongTypeError(
189 │           template.expression,
190 │           resolvedTemplate,
191 ▶           'template must be a string',
192 │         );
193 │       }
194 │       // We do not parse the template directly from the source file using a lexer range, so
195 │       // the template source and content are set to the statically resolved template.
196 ▶       sourceStr = resolvedTemplate;
197 ▶       templateContent = resolvedTemplate;
198 │       sourceMapping = {
199 ▶         type: 'indirect',
200 │         node: template.expression,
201 │         componentClass: node,
202 ▶         template: templateContent,
203 │       };
204 │ 
205 │       // Indirect templates cannot be mapped to a particular byte range of any input file, since
206 │       // they're computed by expressions that may span many files. Don't attempt to map them back
207 │       // to a given file.
208 ▶       sourceMapUrl = null;
209 │     }
```

`template` が文字列のリテラル（`'...'` や `` `...` ``）なら、ソースのファイルの位置をそのまま使えます（156〜170 行目、compiler-entry の章）。それ以外（定数・連結・関数の戻り値）はここに来ます。172 行目で評価し、187〜193 行目、文字列にならなければ「template must be a string」（NG1010）。199 行目の `indirect` は「元のファイルの位置に戻せない」印で、208 行目でソースマップの URL も `null` にします。型チェックのエラーは `template` の式の上にまとめて出ます。

## 2. 先読みと、見つからないときの診断

📄 `angular/packages/compiler-cli/src/ngtsc/annotations/component/src/resources.ts` L454–475 （▶ の行: 454, 457–458, 466–468）

```ts
454 ▶   if (component.has('templateUrl')) {
455 │     // Extract the templateUrl and preload it.
456 │     const templateUrlExpr = component.get('templateUrl')!;
457 ▶     const templateUrl = evaluator.evaluate(templateUrlExpr);
458 ▶     if (typeof templateUrl !== 'string') {
459 │       throw createValueHasWrongTypeError(
460 │         templateUrlExpr,
461 │         templateUrl,
462 │         'templateUrl must be a string',
463 │       );
464 │     }
465 │     try {
466 ▶       const resourceUrl = resourceLoader.resolve(templateUrl, containingFile);
467 ▶       const templatePromise = resourceLoader.preload(resourceUrl, {
468 ▶         type: 'template',
469 │         containingFile,
470 │         className: node.name.text,
471 │       });
472 │ 
473 │       // If the preload worked, then actually load and parse the template, and wait for any
474 │       // style URLs to resolve.
475 │       if (templatePromise !== undefined) {
```

📄 `angular/packages/compiler-cli/src/ngtsc/annotations/component/src/resources.ts` L476–501 （▶ の行: 476–477, 487, 496, 500）

```ts
476 ▶         return templatePromise.then(() => {
477 ▶           const templateDecl = parseTemplateDeclaration(
478 │             node,
479 │             decorator,
480 │             component,
481 │             containingFile,
482 │             evaluator,
483 │             depTracker,
484 │             resourceLoader,
485 │             defaultPreserveWhitespaces,
486 │           );
487 ▶           const template = extractTemplate(
488 │             node,
489 │             templateDecl,
490 │             evaluator,
491 │             depTracker,
492 │             resourceLoader,
493 │             options,
494 │             compilationMode,
495 │           );
496 ▶           preanalyzeTemplateCache.set(node, template);
497 │           return template;
498 │         });
499 │       } else {
500 ▶         return Promise.resolve(null);
501 │       }
```

[第 1 回](01-anx-component-analyze.md)の preanalyze が呼ぶ関数です。466〜471 行目で URL を解決して `preload` を頼み、476 行目、読み終わってから `parseTemplateDeclaration` と `extractTemplate` を呼び、496 行目でキャッシュに入れます。analyze はこのキャッシュがあれば解析をやり直しません（handler.ts 723〜728 行目）。500 行目、host が先読みの Promise を返さなければ `null` で、analyze で同期に読みます。454〜514 行目の URL の評価と解決は、`parseTemplateDeclaration`（392〜423 行目）とほぼ同じ文の写しです。片方の診断の文を変えるともう片方と食い違う作りです。

📄 `angular/packages/compiler-cli/src/ngtsc/annotations/component/src/resources.ts` L554–573 （▶ の行: 561–562, 564–565, 567–568, 572）

```ts
554 │ export function makeResourceNotFoundError(
555 │   file: string,
556 │   nodeForError: ts.Node,
557 │   resourceType: ResourceTypeForDiagnostics,
558 │ ): FatalDiagnosticError {
559 │   let errorText: string;
560 │   switch (resourceType) {
561 ▶     case ResourceTypeForDiagnostics.Template:
562 ▶       errorText = `Could not find template file '${file}'.`;
563 │       break;
564 ▶     case ResourceTypeForDiagnostics.StylesheetFromTemplate:
565 ▶       errorText = `Could not find stylesheet file '${file}' linked from the template.`;
566 │       break;
567 ▶     case ResourceTypeForDiagnostics.StylesheetFromDecorator:
568 ▶       errorText = `Could not find stylesheet file '${file}'.`;
569 │       break;
570 │   }
571 │ 
572 ▶   return new FatalDiagnosticError(ErrorCode.COMPONENT_RESOURCE_NOT_FOUND, nodeForError, errorText);
573 │ }
```

📄 `angular/packages/compiler-cli/src/ngtsc/annotations/component/src/resources.ts` L34–58 （▶ の行: 38–40, 55–57）

```ts
34 │ /**
35 │  * The literal style url extracted from the decorator, along with metadata for diagnostics.
36 │  */
37 │ export interface StyleUrlMeta {
38 ▶   url: string;
39 ▶   expression: ts.Expression;
40 ▶   source:
41 │     | ResourceTypeForDiagnostics.StylesheetFromTemplate
42 │     | ResourceTypeForDiagnostics.StylesheetFromDecorator;
43 │ }
44 │ 
45 │ /**
46 │  * Information about the origin of a resource in the application code. This is used for creating
47 │  * diagnostics, so we can point to the root cause of an error in the application code.
48 │  *
49 │  * A template resource comes from the `templateUrl` property on the component decorator.
50 │  *
51 │  * Stylesheets resources can come from either the `styleUrls` property on the component decorator,
52 │  * or from inline `style` tags and style links on the external template.
53 │  */
54 │ export const enum ResourceTypeForDiagnostics {
55 ▶   Template,
56 ▶   StylesheetFromTemplate,
57 ▶   StylesheetFromDecorator,
58 │ }
```

ファイルが見つからない診断は 3 種類とも同じコード NG2008（`COMPONENT_RESOURCE_NOT_FOUND`）で、文だけが違います（562・565・568 行目）。どの文になるかは `StyleUrlMeta` の 40 行目 `source` で決まり、テンプレートの `<link>` から来たものは「linked from the template」が付きます。

## 3. styleUrl・styleUrls・styles を読む

📄 `angular/packages/compiler-cli/src/ngtsc/annotations/component/src/resources.ts` L645–682 （▶ の行: 652–655, 661–662, 665–666, 668–669）

```ts
645 │ export function extractComponentStyleUrls(
646 │   evaluator: PartialEvaluator,
647 │   component: Map<string, ts.Expression>,
648 │ ): StyleUrlMeta[] {
649 │   const styleUrlsExpr = component.get('styleUrls');
650 │   const styleUrlExpr = component.get('styleUrl');
651 │ 
652 ▶   if (styleUrlsExpr !== undefined && styleUrlExpr !== undefined) {
653 ▶     throw new FatalDiagnosticError(
654 ▶       ErrorCode.COMPONENT_INVALID_STYLE_URLS,
655 ▶       styleUrlExpr,
656 │       '@Component cannot define both `styleUrl` and `styleUrls`. ' +
657 │         'Use `styleUrl` if the component has one stylesheet, or `styleUrls` if it has multiple',
658 │     );
659 │   }
660 │ 
661 ▶   if (styleUrlsExpr !== undefined) {
662 ▶     return extractStyleUrlsFromExpression(evaluator, component.get('styleUrls')!);
663 │   }
664 │ 
665 ▶   if (styleUrlExpr !== undefined) {
666 ▶     const styleUrl = evaluator.evaluate(styleUrlExpr);
667 │ 
668 ▶     if (typeof styleUrl !== 'string') {
669 ▶       throw createValueHasWrongTypeError(styleUrlExpr, styleUrl, 'styleUrl must be a string');
670 │     }
671 │ 
672 │     return [
673 │       {
674 │         url: styleUrl,
675 │         source: ResourceTypeForDiagnostics.StylesheetFromDecorator,
676 │         expression: styleUrlExpr,
677 │       },
678 │     ];
679 │   }
680 │ 
681 │   return [];
682 │ }
```

652〜659 行目、`styleUrl`（1 つ）と `styleUrls`（配列）の両方を書くと NG2021（`COMPONENT_INVALID_STYLE_URLS`）です。これは `FatalDiagnosticError` を**投げる**ので、analyze はそこで止まり、解析の結果が残りません（DEMO の「styleUrl と styleUrls の両方」は analysis なし）。テンプレートが無いときと違い、空の結果で包む行がありません。

📄 `angular/packages/compiler-cli/src/ngtsc/annotations/component/src/resources.ts` L684–728 （▶ の行: 690, 692–693, 695, 697, 703–704, 709–710, 722）

```ts
684 │ function extractStyleUrlsFromExpression(
685 │   evaluator: PartialEvaluator,
686 │   styleUrlsExpr: ts.Expression,
687 │ ): StyleUrlMeta[] {
688 │   const styleUrls: StyleUrlMeta[] = [];
689 │ 
690 ▶   if (ts.isArrayLiteralExpression(styleUrlsExpr)) {
691 │     for (const styleUrlExpr of styleUrlsExpr.elements) {
692 ▶       if (ts.isSpreadElement(styleUrlExpr)) {
693 ▶         styleUrls.push(...extractStyleUrlsFromExpression(evaluator, styleUrlExpr.expression));
694 │       } else {
695 ▶         const styleUrl = evaluator.evaluate(styleUrlExpr);
696 │ 
697 ▶         if (typeof styleUrl !== 'string') {
698 │           throw createValueHasWrongTypeError(styleUrlExpr, styleUrl, 'styleUrl must be a string');
699 │         }
700 │ 
701 │         styleUrls.push({
702 │           url: styleUrl,
703 ▶           source: ResourceTypeForDiagnostics.StylesheetFromDecorator,
704 ▶           expression: styleUrlExpr,
705 │         });
706 │       }
707 │     }
708 │   } else {
709 ▶     const evaluatedStyleUrls = evaluator.evaluate(styleUrlsExpr);
710 ▶     if (!isStringArray(evaluatedStyleUrls)) {
711 │       throw createValueHasWrongTypeError(
712 │         styleUrlsExpr,
713 │         evaluatedStyleUrls,
714 │         'styleUrls must be an array of strings',
715 │       );
716 │     }
717 │ 
718 │     for (const styleUrl of evaluatedStyleUrls) {
719 │       styleUrls.push({
720 │         url: styleUrl,
721 │         source: ResourceTypeForDiagnostics.StylesheetFromDecorator,
722 ▶         expression: styleUrlsExpr,
723 │       });
724 │     }
725 │   }
726 │ 
727 │   return styleUrls;
728 │ }
```

`styleUrls` が配列のリテラルなら、要素ごとに評価し（695 行目）、`...` の展開は 692〜693 行目で中の式に潜ります。要素ごとの `expression`（704 行目）を覚えるので、見つからない診断はその要素の上に出ます。配列のリテラルでなければ（定数の配列など）709 行目で全体を評価し、722 行目のとおり、どの URL の診断も式全体の上に出ます。

📄 `angular/packages/compiler-cli/src/ngtsc/annotations/directive/src/shared.ts` L883–896 （▶ の行: 888, 894–895）

```ts
883 │ export function parseDirectiveStyles(
884 │   directive: Map<string, ts.Expression>,
885 │   evaluator: PartialEvaluator,
886 │   compilationMode: CompilationMode,
887 │ ): null | string[] {
888 ▶   const expression = directive.get('styles');
889 │ 
890 │   if (!expression) {
891 │     return null;
892 │   }
893 │ 
894 ▶   const evaluated = evaluator.evaluate(expression);
895 ▶   const value = typeof evaluated === 'string' ? [evaluated] : evaluated;
896 │ 
```

📄 `angular/packages/compiler-cli/src/ngtsc/annotations/directive/src/shared.ts` L923–931 （▶ の行: 923, 927, 931）

```ts
923 ▶   if (!isStringArrayOrDie(value, 'styles', expression)) {
924 │     throw createValueHasWrongTypeError(
925 │       expression,
926 │       value,
927 ▶       `Failed to resolve @Component.styles to a string or an array of strings`,
928 │     );
929 │   }
930 │ 
931 ▶   return value;
```

`styles` は directive/src/shared.ts の `parseDirectiveStyles` が読みます。895 行目、評価の結果が文字列 1 つなら配列 1 つ分に包むので、`styles: '...'` と `styles: ['...']` は同じ結果です。文字列の配列でなければ 923〜929 行目でエラーです。

📄 `angular/packages/compiler-cli/src/ngtsc/annotations/component/src/resources.ts` L730–761 （▶ の行: 733, 738–740, 742–743, 751, 755, 758）

```ts
730 │ export function extractInlineStyleResources(component: Map<string, ts.Expression>): Set<Resource> {
731 │   const styles = new Set<Resource>();
732 │   function stringLiteralElements(array: ts.ArrayLiteralExpression): ts.StringLiteralLike[] {
733 ▶     return array.elements.filter((e): e is ts.StringLiteralLike => ts.isStringLiteralLike(e));
734 │   }
735 │ 
736 │   const stylesExpr = component.get('styles');
737 │   if (stylesExpr !== undefined) {
738 ▶     if (ts.isArrayLiteralExpression(stylesExpr)) {
739 ▶       for (const expression of stringLiteralElements(stylesExpr)) {
740 ▶         styles.add({path: null, node: expression});
741 │       }
742 ▶     } else if (ts.isStringLiteralLike(stylesExpr)) {
743 ▶       styles.add({path: null, node: stylesExpr});
744 │     }
745 │   }
746 │ 
747 │   return styles;
748 │ }
749 │ 
750 │ export function _extractTemplateStyleUrls(template: ParsedTemplateWithSource): StyleUrlMeta[] {
751 ▶   if (template.styleUrls === null) {
752 │     return [];
753 │   }
754 │ 
755 ▶   const expression = getTemplateDeclarationNodeForError(template.declaration);
756 │   return template.styleUrls.map((url) => ({
757 │     url,
758 ▶     source: ResourceTypeForDiagnostics.StylesheetFromTemplate,
759 │     expression,
760 │   }));
761 │ }
```

`extractInlineStyleResources` は「インラインのスタイルがソースのどこにあるか」の一覧です（スタイルの中身ではなく位置）。738〜741 行目、配列の要素のうち文字列のリテラルだけが入り、定数などは入りません。750〜761 行目はテンプレートの `<link rel="stylesheet">` から来た URL で、755 行目、診断を出す式はテンプレートの宣言の式（`template` か `templateUrl`）です。

## 4. 1 つの styles の配列にする順番

handler.ts の analyze は、868〜879 行目（[features の章](../hdi/01-hdi-features-pipeline.md)で引用）でデコレーターの URL とテンプレートの URL を 1 つの `styleUrls` に並べ、順に読みます。

📄 `angular/packages/compiler-cli/src/ngtsc/annotations/component/src/handler.ts` L889–923 （▶ の行: 890–891, 894, 899–902, 905, 909, 915, 920）

```ts
889 │         if (
890 ▶           styleUrl.source === ResourceTypeForDiagnostics.StylesheetFromDecorator &&
891 ▶           ts.isStringLiteralLike(styleUrl.expression)
892 │         ) {
893 │           // Only string literal values from the decorator are considered style resources
894 ▶           styleResources.add({
895 │             path: absoluteFrom(resourceUrl),
896 │             node: styleUrl.expression,
897 │           });
898 │         }
899 ▶         const resourceStr = this.resourceLoader.load(resourceUrl);
900 ▶         styles.push(resourceStr);
901 ▶         if (this.depTracker !== null) {
902 ▶           this.depTracker.addResourceDependency(node.getSourceFile(), absoluteFrom(resourceUrl));
903 │         }
904 │       } catch {
905 ▶         if (this.depTracker !== null) {
906 │           // The analysis of this file cannot be re-used if one of the style URLs could
907 │           // not be resolved or loaded. Future builds should re-analyze and re-attempt
908 │           // resolution/loading.
909 ▶           this.depTracker.recordDependencyAnalysisFailure(node.getSourceFile());
910 │         }
911 │ 
912 │         if (diagnostics === undefined) {
913 │           diagnostics = [];
914 │         }
915 ▶         const resourceType =
916 │           styleUrl.source === ResourceTypeForDiagnostics.StylesheetFromDecorator
917 │             ? ResourceTypeForDiagnostics.StylesheetFromDecorator
918 │             : ResourceTypeForDiagnostics.StylesheetFromTemplate;
919 │         diagnostics.push(
920 ▶           makeResourceNotFoundError(styleUrl.url, styleUrl.expression, resourceType).toDiagnostic(),
921 │         );
922 │       }
923 │     }
```

- **889〜898 行目**：位置の一覧（`resources.styles`）に入れるのは、デコレーターに文字列のリテラルで書いた URL だけです。
- **899〜903 行目**：中身を読んで `styles` に足し、差分ビルドのために「この .ts はこの .css に依存する」と記録します。
- **904〜921 行目**：見つからなければ、次のビルドで解析をやり直すよう記録し（909 行目）、NG2008 の診断を足します。`isPoisoned` は立てず、ほかの URL の読み込みも続けます。

📄 `angular/packages/compiler-cli/src/ngtsc/annotations/component/src/handler.ts` L945–978 （▶ の行: 947–948, 951, 953, 955, 963–964, 967–968, 971, 975–976）

```ts
945 │     // If inline styles were preprocessed use those
946 │     let inlineStyles: string[] | null = null;
947 ▶     if (this.preanalyzeStylesCache.has(node)) {
948 ▶       inlineStyles = this.preanalyzeStylesCache.get(node)!;
949 │       this.preanalyzeStylesCache.delete(node);
950 │       if (inlineStyles?.length) {
951 ▶         if (this.externalRuntimeStyles) {
952 │           // When external runtime styles is enabled, a list of URLs is provided
953 ▶           externalStyles.push(...inlineStyles);
954 │         } else {
955 ▶           styles.push(...inlineStyles);
956 │         }
957 │       }
958 │     } else {
959 │       // Preprocessing is only supported asynchronously
960 │       // If no style cache entry is present asynchronous preanalyze was not executed.
961 │       // This protects against accidental differences in resource contents when preanalysis
962 │       // is not used with a provided transformResource hook on the ResourceHost.
963 ▶       if (this.resourceLoader.canPreprocess) {
964 ▶         throw new Error('Inline resource processing requires asynchronous preanalyze.');
965 │       }
966 │ 
967 ▶       if (component.has('styles')) {
968 ▶         const litStyles = parseDirectiveStyles(component, this.evaluator, this.compilationMode);
969 │         if (litStyles !== null) {
970 │           inlineStyles = [...litStyles];
971 ▶           styles.push(...litStyles);
972 │         }
973 │       }
974 │ 
975 ▶       if (template.styles.length > 0) {
976 ▶         styles.push(...template.styles);
977 │       }
978 │     }
```

続いてインラインのスタイルです。947 行目、preanalyze が前処理した結果があればそれを使います（955 行目）。無いのに host が `transformResource`（前処理の関数）を持っていると、963〜965 行目で**診断ではなく例外**を投げます。前処理は非同期にしかできないので、同期の解析で黙って前処理を飛ばすと、ビルドによってスタイルが違ってしまうからです（959〜962 行目のコメント）。前処理が無ければ 967〜972 行目で `styles` を読み、975〜977 行目でテンプレートの `<style>` を最後に足します。

結果の順は「styleUrl(s) → テンプレートの &lt;link&gt; → styles → テンプレートの &lt;style&gt;」で、868〜870 行目のコメントの「外部が先、テンプレートのものが後（後のほうが勝つ）」のとおりです。DEMO の「styles（配列）+ &lt;style&gt; in template」で、ɵcmp の `styles` が `.s1`・`.s2`・`.t` の順になっています。

📄 `angular/packages/compiler-cli/src/ngtsc/annotations/component/src/metadata.ts` L69–92 （▶ の行: 73, 79, 81, 86, 91）

```ts
69 │   /**
70 │    * Providers extracted from the `providers` field of the component annotation which will require
71 │    * an Angular factory definition at runtime.
72 │    */
73 ▶   providersRequiringFactory: Set<Reference<ClassDeclaration>> | null;
74 │ 
75 │   /**
76 │    * Providers extracted from the `viewProviders` field of the component annotation which will
77 │    * require an Angular factory definition at runtime.
78 │    */
79 ▶   viewProvidersRequiringFactory: Set<Reference<ClassDeclaration>> | null;
80 │ 
81 ▶   resources: DirectiveResources;
82 │ 
83 │   /**
84 │    * `styleUrls` extracted from the decorator, if present.
85 │    */
86 ▶   styleUrls: StyleUrlMeta[] | null;
87 │ 
88 │   /**
89 │    * Inline stylesheets extracted from the decorator, if present.
90 │    */
91 ▶   inlineStyles: string[] | null;
92 │ 
```

解析の結果には、組み上がった `meta.styles` とは別に、86 行目の `styleUrls` と 91 行目の `inlineStyles` を元の形で残します。外部ファイルだけが変わったときに、[第 2 回](02-anx-component-resolve.md)の `updateResources` がこの 2 つから組み直すためです。

## 5. setClassMetadata のための書き換え・空のテンプレート・小さな部品

📄 `angular/packages/compiler-cli/src/ngtsc/annotations/component/src/handler.ts` L1047–1057 （▶ の行: 1048–1049, 1054）

```ts
1047 │         typeCheckMeta: extractDirectiveTypeCheckMeta(node, inputs, this.reflector),
1048 ▶         classMetadata: this.includeClassMetadata
1049 ▶           ? extractClassMetadata(
1050 │               node,
1051 │               this.reflector,
1052 │               this.isCore,
1053 │               this.annotateForClosureCompiler,
1054 ▶               (dec) => transformDecoratorResources(dec, component, styles, template),
1055 │               this.undecoratedMetadataExtractor,
1056 │             )
1057 │           : null,
```

📄 `angular/packages/compiler-cli/src/ngtsc/annotations/component/src/resources.ts` L584–614 （▶ の行: 584–585, 593, 599–600, 603, 605, 608, 611–613）

```ts
584 ▶  * Additionally, the references to external resources would require libraries to ship
585 ▶  * external resources exclusively for the class metadata.
586 │  */
587 │ export function transformDecoratorResources(
588 │   dec: Decorator,
589 │   component: Map<string, ts.Expression>,
590 │   styles: string[],
591 │   template: ParsedTemplateWithSource,
592 │ ): Decorator {
593 ▶   if (dec.name !== 'Component') {
594 │     return dec;
595 │   }
596 │ 
597 │   // If no external resources are referenced, preserve the original decorator
598 │   // for the best source map experience when the decorator is emitted in TS.
599 ▶   if (
600 ▶     !component.has('templateUrl') &&
601 │     !component.has('styleUrls') &&
602 │     !component.has('styleUrl') &&
603 ▶     !component.has('styles')
604 │   ) {
605 ▶     return dec;
606 │   }
607 │ 
608 ▶   const metadata = new Map(component);
609 │ 
610 │   // Set the `template` property if the `templateUrl` property is set.
611 ▶   if (metadata.has('templateUrl')) {
612 ▶     metadata.delete('templateUrl');
613 ▶     metadata.set('template', ts.factory.createStringLiteral(template.content));
614 │   }
```

📄 `angular/packages/compiler-cli/src/ngtsc/annotations/component/src/resources.ts` L616–643 （▶ の行: 616–619, 623, 630, 637–638, 642）

```ts
616 ▶   if (metadata.has('styleUrls') || metadata.has('styleUrl') || metadata.has('styles')) {
617 ▶     metadata.delete('styles');
618 ▶     metadata.delete('styleUrls');
619 ▶     metadata.delete('styleUrl');
620 │ 
621 │     if (styles.length > 0) {
622 │       const styleNodes = styles.reduce((result, style) => {
623 ▶         if (style.trim().length > 0) {
624 │           result.push(ts.factory.createStringLiteral(style));
625 │         }
626 │         return result;
627 │       }, [] as ts.StringLiteral[]);
628 │ 
629 │       if (styleNodes.length > 0) {
630 ▶         metadata.set('styles', ts.factory.createArrayLiteralExpression(styleNodes));
631 │       }
632 │     }
633 │   }
634 │ 
635 │   // Convert the metadata to TypeScript AST object literal element nodes.
636 │   const newMetadataFields: ts.ObjectLiteralElementLike[] = [];
637 ▶   for (const [name, value] of metadata.entries()) {
638 ▶     newMetadataFields.push(ts.factory.createPropertyAssignment(name, value));
639 │   }
640 │ 
641 │   // Return the original decorator with the overridden metadata argument.
642 ▶   return {...dec, args: [ts.factory.createObjectLiteralExpression(newMetadataFields)]};
643 │ }
```

ɵsetClassMetadata はデコレーターの引数を JS に残しますが、`templateUrl: './app.html'` のままでは、ライブラリを配るときに .html も配る必要が出ます（584〜585 行目のコメント）。そこで 611〜614 行目で `templateUrl` を消して中身の `template` を置き、616〜633 行目で 3 つのスタイルの欄を消して、読み終えた `styles` の配列にまとめます。623 行目で空白だけのスタイルは落とします。599〜606 行目、どれも無ければ元のデコレーターをそのまま返します（TypeScript のソースマップを保つため）。DEMO の「templateUrl + styleUrl」の出力で、ɵsetClassMetadata の引数が `template: "<p class=\"t\">from app.html</p>\n"` と `styles: [".a { color: red }\n"]` になっています。

📄 `angular/packages/compiler-cli/src/ngtsc/annotations/component/src/resources.ts` L255–280 （▶ の行: 260–261, 272–274, 277, 279）

```ts
255 │ export function createEmptyTemplate(
256 │   componentClass: ClassDeclaration,
257 │   component: Map<string, ts.Expression>,
258 │   containingFile: string,
259 │ ): ParsedTemplateWithSource {
260 ▶   const templateUrl = component.get('templateUrl');
261 ▶   const template = component.get('template');
262 │ 
263 │   return {
264 │     content: '',
265 │     diagNodes: [],
266 │     nodes: [],
267 │     errors: null,
268 │     styles: [],
269 │     styleUrls: [],
270 │     ngContentSelectors: [],
271 │     file: new ParseSourceFile('', ''),
272 ▶     sourceMapping: templateUrl
273 ▶       ? {type: 'direct', node: template as ts.StringLiteral}
274 ▶       : {
275 │           type: 'external',
276 │           componentClass,
277 ▶           node: templateUrl!,
278 │           template: '',
279 ▶           templateUrl: 'missing.ng.html',
280 │         },
```

📄 `angular/packages/compiler-cli/src/ngtsc/annotations/component/src/resources.ts` L281–297 （▶ の行: 281–283, 285, 289–290, 292）

```ts
281 ▶     declaration: templateUrl
282 ▶       ? {
283 ▶           isInline: false,
284 │           preserveWhitespaces: false,
285 ▶           templateUrlExpression: templateUrl,
286 │           templateUrl: 'missing.ng.html',
287 │           resolvedTemplateUrl: '/missing.ng.html',
288 │         }
289 ▶       : {
290 ▶           isInline: true,
291 │           preserveWhitespaces: false,
292 ▶           expression: template!,
293 │           templateUrl: containingFile,
294 │           resolvedTemplateUrl: containingFile,
295 │         },
296 │   };
297 │ }
```

> [!WARNING]
> **ハマりどころ**
>
> [第 1 回](01-anx-component-analyze.md)の 3 節で、テンプレートが読めなかったときに作る空のテンプレートです。281〜295 行目の `declaration` は「`templateUrl` があれば外部、無ければインライン」ですが、272〜280 行目の `sourceMapping` は条件が**逆**です。`templateUrl` があるのに 273 行目の `{type: 'direct', node: template}`（`template` は無いので `undefined`）、無いのに 277 行目の `node: templateUrl!`（`undefined`）になります。
>
> DEMO の記録で確かめると、「存在しない templateUrl」の analysis は `template.declaration.isInline: false` なのに `template.sourceMapping.type: "direct"`・`sourceMapping.node: "undefined"`、さらに handler.ts 818〜819 行目がこの node を使うので `resources.template.node` も `undefined` です。「template が無い」「template が文字列でない」では逆に `isInline: true` と `sourceMapping.type: "external"` の組です。この関数は 2025-03-07 の a1cacc5b17d で入ったときからこの形で、../angular と新しい本家（74961c66242）で同じです。空のテンプレートは毒入りのコンポーネントにしか付かないので、ふつうのビルドの出力は変わりません。`sourceMapping.node` を読むのは毒入りのデータも使う言語サービスの側で、そこで何が起きるかは、この章では確かめていません。spec は、`grep -rn "createEmptyTemplate\|missing.ng.html" packages` で src の外に 1 件も無いことを確かめました。

### animations の名前と、deferredImports の形

📄 `angular/packages/compiler-cli/src/ngtsc/annotations/component/src/util.ts` L56–82 （▶ の行: 61, 72–73, 75, 79–80）

```ts
56 │ export function isLegacyAngularAnimationsReference(
57 │   reference: Reference,
58 │   symbolName: string,
59 │ ): boolean {
60 │   return (
61 ▶     reference.ownedByModuleGuess === '@angular/animations' && reference.debugName === symbolName
62 │   );
63 │ }
64 │ 
65 │ export const legacyAnimationTriggerResolver: ForeignFunctionResolver = (
66 │   fn,
67 │   node,
68 │   resolve,
69 │   unresolvable,
70 │ ) => {
71 │   const animationTriggerMethodName = 'trigger';
72 ▶   if (!isLegacyAngularAnimationsReference(fn, animationTriggerMethodName)) {
73 ▶     return unresolvable;
74 │   }
75 ▶   const triggerNameExpression = node.arguments[0];
76 │   if (!triggerNameExpression) {
77 │     return unresolvable;
78 │   }
79 ▶   const res = new Map<string, ResolvedValue>();
80 ▶   res.set('name', resolve(triggerNameExpression));
81 │   return res;
82 │ };
```

📄 `angular/packages/compiler-cli/src/ngtsc/annotations/component/src/util.ts` L36–54 （▶ の行: 40–43, 45, 47, 49, 52）

```ts
36 │ export function collectLegacyAnimationNames(
37 │   value: ResolvedValue,
38 │   legacyAnimationTriggerNames: LegacyAnimationTriggerNames,
39 │ ) {
40 ▶   if (value instanceof Map) {
41 ▶     const name = value.get('name');
42 ▶     if (typeof name === 'string') {
43 ▶       legacyAnimationTriggerNames.staticTriggerNames.push(name);
44 │     } else {
45 ▶       legacyAnimationTriggerNames.includesDynamicAnimations = true;
46 │     }
47 ▶   } else if (Array.isArray(value)) {
48 │     for (const resolvedValue of value) {
49 ▶       collectLegacyAnimationNames(resolvedValue, legacyAnimationTriggerNames);
50 │     }
51 │   } else {
52 ▶     legacyAnimationTriggerNames.includesDynamicAnimations = true;
53 │   }
54 │ }
```

[第 1 回](01-anx-component-analyze.md)の 2 節で `animations` を評価するときの「外の関数の読み方」です。61 行目、`@angular/animations` の `trigger` の呼び出しだけを、72〜81 行目で `{name: 第 1 引数}` の Map に変えます。集める側は、名前が文字列なら 43 行目で静的な名前に、そうでなければ（関数の戻り値・変数・`trigger` 以外の呼び出し）45 行目か 52 行目で「動的なものを含む」に倒します。配列は 47〜50 行目で中に潜ります。

📄 `angular/packages/compiler-cli/src/ngtsc/annotations/component/src/util.ts` L103–139 （▶ の行: 103–104, 106, 108–109, 116, 121, 125, 129, 133）

```ts
103 ▶   if (isDeferred) {
104 ▶     if (imports instanceof Map) {
105 │       importsByBlock = new Map();
106 ▶       for (const [blockName, blockValue] of imports.entries()) {
107 │         let propExpr = expr;
108 ▶         if (ts.isObjectLiteralExpression(expr)) {
109 ▶           const prop = expr.properties.find(
110 │             (p) =>
111 │               ts.isPropertyAssignment(p) &&
112 │               (ts.isIdentifier(p.name) || ts.isStringLiteral(p.name)) &&
113 │               p.name.text === blockName,
114 │           );
115 │           if (prop && ts.isPropertyAssignment(prop)) {
116 ▶             propExpr = prop.initializer;
117 │           }
118 │         }
119 │ 
120 │         const {imports: blockImports, diagnostics: blockDiagnostics} =
121 ▶           validateAndFlattenComponentImports(blockValue, propExpr, false);
122 │ 
123 │         diagnostics.push(...blockDiagnostics);
124 │         for (const blockImport of blockImports) {
125 ▶           if (!flattened.some((existing) => existing.node === blockImport.node)) {
126 │             flattened.push(blockImport);
127 │           }
128 │         }
129 ▶         importsByBlock.set(blockName, blockImports);
130 │       }
131 │       return {imports: flattened, importsByBlock, diagnostics};
132 │     } else {
133 ▶       const error = createValueHasWrongTypeError(expr, imports, errorMessage).toDiagnostic();
134 │       return {
135 │         imports: [],
136 │         importsByBlock: null,
137 │         diagnostics: [error],
138 │       };
139 │     }
```

`deferredImports` の評価の結果を読む部分です（`imports` の側は[standalone の imports の検査の章](../standalone/03-standalone-imports-check.md)）。104 行目、評価の結果が Map（オブジェクト）なら、ブロックごとに 121 行目で `imports` と同じ検査をし（最後の引数 `false`）、125〜127 行目で全体の一覧から重複を除きます。108〜118 行目は、診断をそのブロックの配列の上に出すための位置探しです。Map でなければ（配列など）133 行目で「'deferredImports' must be an object mapping block names to dependency arrays.」の診断になります。[第 2 回](02-anx-component-resolve.md)の 4 節で読んだ、配列の分岐の消し残しの前提がここです。

## 6. DEMO：書き方を切り替えて、styles と診断を見る

> **🧪 DEMO — テンプレートとスタイルの書き方ごとの analysis・ɵcmp・診断（記録）**
>
> これは記録です。npm の `@angular/compiler-cli` 22.2.7 の `NgtscProgram` で emit しました。最後の 2 つの場面だけ、host に CLI と同じく `readResource` と `transformResource`（スタイルを大文字にして前に注釈を付ける関数）を足し、同期の解析と、`loadNgStructureAsync`（preanalyze を通る非同期の解析）を比べています。analysis は学習のために `traitCompiler.recordFor` で覗いた ComponentAnalysisData の一部で、手元のパスは `<work>` にしています。
>
> ▶ [このデモはサイトで動かせます](https://angular-deep-dive-cyan.vercel.app/chapter/anx-component-resources)

- 「styles（配列）+ &lt;style&gt; in template」の analysis の `meta.styles` には空白だけの `" "` が残っていますが、ɵcmp と ɵsetClassMetadata には出ません（前者は @angular/compiler が、後者は 623 行目が落とす）。
- 「存在しない styleUrl」は NG2008 で ɵcmp が出ませんが、`isPoisoned` は `false` です（904〜921 行目）。「存在しない templateUrl」は `isPoisoned: true` です（第 1 回の 785 行目）。
- 「テンプレートの &lt;link&gt; で CSS」は、`styleUrls` に `source: "StylesheetFromTemplate"` で入り、`resources.styles` には入りません（889〜898 行目の条件）。
- 「transformResource あり・同期の解析」は、診断ではなく例外「Inline resource processing requires asynchronous preanalyze.」で止まります（963〜965 行目）。「非同期の解析」では `inlineStyles` が前処理の結果になります。

📄 `記録のスクリプト（rec-lib.mjs と rec-ch3.mjs）`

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

// ===== rec-ch3.mjs =====
// 第 3 回（anx-component-resources）の記録。`node rec-ch3.mjs <出力の .data.ts>` で走らせる。
// templateUrl・styleUrl・styleUrls・styles の書き方と、存在しないファイルを切り替えて emit し、
// ɵcmp の styles・setClassMetadata・診断と、ComponentAnalysisData の resources などを記録する。
// 最後の 2 つは CLI と同じ「readResource / transformResource を持つ host」で、
// 同期の解析（analyzeSync）と非同期の解析（loadNgStructureAsync → preanalyze）を比べる。
import { compileProject, eachTrait, writeDataTs, VERSION } from './rec-lib.mjs';
import fs from 'node:fs';

const cmp = (fields) => `import {Component} from '@angular/core';

@Component({
  selector: 'app-root',
${fields}
})
export class App {}
`;

const ASSETS = {
  'app.html': '<p class="t">from app.html</p>\n',
  'a.css': '.a { color: red }\n',
  'b.css': '.b { color: blue }\n',
};

const SCENES = {
  templateUrl: {
    label: 'templateUrl + styleUrl',
    files: { ...ASSETS, 'app.ts': cmp(`  templateUrl: './app.html',\n  styleUrl: './a.css',`) },
  },
  styleUrls: {
    label: 'styleUrls（配列）',
    files: { ...ASSETS, 'app.ts': cmp(`  template: '<p>hi</p>',\n  styleUrls: ['./a.css', './b.css'],`) },
  },
  stylesString: {
    label: 'styles（文字列）',
    files: { 'app.ts': cmp(`  template: '<p>hi</p>',\n  styles: '.s { margin: 0 }',`) },
  },
  stylesArray: {
    label: 'styles（配列）+ <style> in template',
    files: {
      'app.ts': cmp(`  template: '<style>.t { padding: 0 }</style><p>hi</p>',\n  styles: ['.s1 { margin: 0 }', '   ', '.s2 { margin: 1px }'],`),
    },
  },
  both: {
    label: 'styleUrl と styleUrls の両方',
    files: { ...ASSETS, 'app.ts': cmp(`  template: '<p>hi</p>',\n  styleUrl: './a.css',\n  styleUrls: ['./b.css'],`) },
  },
  missingTemplate: {
    label: '存在しない templateUrl',
    files: { 'app.ts': cmp(`  templateUrl: './nope.html',`) },
  },
  missingStyle: {
    label: '存在しない styleUrl',
    files: { 'app.ts': cmp(`  template: '<p>hi</p>',\n  styleUrl: './nope.css',`) },
  },
  linkInTemplate: {
    label: 'テンプレートの <link> で CSS',
    files: { ...ASSETS, 'app.ts': cmp(`  template: '<link rel="stylesheet" href="./b.css"><p>hi</p>',`) },
  },
  noTemplate: {
    label: 'template が無い',
    files: { 'app.ts': cmp(`  styles: '.s { margin: 0 }',`) },
  },
  templateNotString: {
    label: 'template が文字列でない',
    files: { 'app.ts': `import {Component} from '@angular/core';

const TPL = 42;

@Component({
  selector: 'app-root',
  template: TPL as any,
})
export class App {}
` },
  },
};

function peek(compilation, sfs) {
  return eachTrait(compilation, sfs, (trait) => {
    const a = trait.analysis;
    if (!a || trait.handler.name !== 'ComponentDecoratorHandler') return {};
    const res = (r) => ({ path: r.path, node: r.node === undefined ? 'undefined' : r.node === null ? null : r.node.getText() });
    return {
      analysis: {
        'template.declaration.isInline': a.template.declaration.isInline,
        'template.declaration.resolvedTemplateUrl': a.template.declaration.resolvedTemplateUrl,
        'template.sourceMapping.type': a.template.sourceMapping.type,
        'template.sourceMapping.node': a.template.sourceMapping.node === undefined ? 'undefined' : a.template.sourceMapping.node.getText(),
        'template.styles': a.template.styles,
        'template.styleUrls': a.template.styleUrls,
        styleUrls: a.styleUrls.map((s) => ({ url: s.url, source: ['Template', 'StylesheetFromTemplate', 'StylesheetFromDecorator'][s.source], expression: s.expression.getText() })),
        inlineStyles: a.inlineStyles,
        'meta.styles': a.meta.styles,
        'resources.template': res(a.resources.template),
        'resources.styles': [...a.resources.styles].map(res),
        isPoisoned: a.isPoisoned,
      },
    };
  });
}

const out = { version: VERSION.full, scenes: {} };
for (const [key, scene] of Object.entries(SCENES)) {
  const r = await compileProject({ files: scene.files, peek });
  out.scenes[key] = {
    label: scene.label,
    sources: scene.files,
    diagnostics: r.diagnostics,
    js: r.outputs['app.js'] ?? '（出力なし）',
    analysis: (r.peeked ?? []).filter((t) => t.analysis).map((t) => t.analysis)[0] ?? null,
    thrown: r.thrown,
  };
}

// CLI のように readResource と transformResource を持つ host。
const hooks = {
  readResource: (file) => fs.readFileSync(file, 'utf8'),
  transformResource: async (data, ctx) => ({ content: `/* ${ctx.type} を変換: order=${ctx.order ?? '-'} */ ${data.toUpperCase()}` }),
};
const PRE = { 'app.ts': cmp(`  template: '<p>hi</p>',\n  styles: '.s { margin: 0 }',`) };
for (const [key, asyncAnalyze, label] of [
  ['preprocessSync', false, 'transformResource あり・同期の解析'],
  ['preprocessAsync', true, 'transformResource あり・非同期の解析'],
]) {
  const r = await compileProject({ files: PRE, hostHooks: hooks, asyncAnalyze, peek });
  out.scenes[key] = {
    label,
    sources: PRE,
    diagnostics: r.diagnostics,
    js: r.outputs['app.js'] ?? '（出力なし）',
    analysis: (r.peeked ?? []).filter((t) => t.analysis).map((t) => t.analysis)[0] ?? null,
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
| annotations/component/test/component\_spec.ts | it `should keep track of inline template`（213）・`external template`（242）・`should keep track of internal and external styles`（275）・`should use an empty source map URL for an indirect template`（311）・`should replace inline style content with transformed content`（675）・`should error if canPreprocess is true and async analyze is not used`（807） | `//packages/compiler-cli/src/ngtsc/annotations/component/test:test`（132 件。[第 1 回](01-anx-component-analyze.md)で実行） |
| test/ngtsc/ngtsc\_spec.ts | describe `templateUrl and styleUrls processing`（4662）、it ``should produce a diagnostic if both `styleUrls` and `styleUrl` are defined``（9761）、`reports a COMPONENT_RESOURCE_NOT_FOUND ...` の 3 つ（10900・10926・10958） | `//packages/compiler-cli/test/ngtsc:ngtsc` |

### 手元で走らせた結果

📄 `ターミナル（../angular で）`

```
cd ../angular
pnpm bazel test //packages/compiler-cli/test/ngtsc:ngtsc --nocache_test_results --test_output=all \
  '--test_arg=--filter=templateUrl and styleUrls processing|COMPONENT_RESOURCE_NOT_FOUND|both `styleUrls` and `styleUrl`'
```

📄 `出力（2026-12-02 に実行。抜粋）`

```
Ran 26 of 6684 specs / 26 specs, 0 failures
Ran 23 of 6681 specs / 23 specs, 0 failures
Ran 24 of 6682 specs / 24 specs, 0 failures
Ran 23 of 6681 specs / 23 specs, 0 failures
//packages/compiler-cli/test/ngtsc:ngtsc                                 PASSED in 4.2s
```

4 つの shard の合計で 96 件がフィルタに合い、すべて通りました。

### 直すとしたら

- `createEmptyTemplate`（5 節）：resources.ts 272〜280 行目の条件の向きです。固める spec は、存在しない templateUrl と、文字列でない template の 2 つで analyze を呼び、`template.sourceMapping.type` と `declaration.isInline` が揃っていることを見る it で、component\_spec.ts の `should keep track of external template`（242 行目）の並びに置けます（handler を直接作って analyze を呼ぶ形）。
- 先読みとの重複（2 節）：resources.ts の `preloadAndParseTemplate` 454〜514 行目と `parseTemplateDeclaration` 392〜423 行目です。

## 聞かれそうな質問

**Q. styles に書いたスタイルと styleUrl のスタイルは、どちらが後に来ますか？**

styles が後です。handler.ts 899〜900 行目で URL の中身を先に足し、971 行目（前処理があれば 955 行目）で styles を足し、976 行目でテンプレートの &lt;style&gt; を最後に足します。後のほうが同じ詳細度の規則で勝ちます。

**Q. styleUrl のファイルが無いとき、テンプレートが無いときとエラーの扱いは同じですか？**

どちらも NG2008 ですが、テンプレートは毒入り（handler.ts 785 行目）、スタイルは毒入りにしません（904〜921 行目）。スタイルが無くても型チェックは正しく動くからです。どちらも診断にエラーがあるので書き出しはされません。

**Q. ライブラリを partial で配るとき、.html と .css も配る必要がありますか？**

ありません。ɵcmp（partial では ɵɵngDeclareComponent）はテンプレートとスタイルの中身を持ち、ɵsetClassMetadata も 611〜633 行目で中身に書き換えられるからです。

**Q. CLI でビルドすると「Inline resource processing requires asynchronous preanalyze.」になることはありますか？**

CLI は非同期の解析（preanalyze あり）で呼ぶので、ふつうはなりません。transformResource を持つ host で同期の解析だけを呼ぶ道具を作ると、handler.ts 963〜965 行目でこの例外になります（DEMO の最後の 2 場面）。

## 読み終えて

- テンプレートの宣言（インライン／外部）と中身を分けて持ち、.html だけの変更で作り直せるようにしている
- styleUrl と styleUrls の両方は FatalDiagnosticError で解析ごと止まり、ファイルが無いのは NG2008 の診断で、テンプレートだけが毒入りになる
- styles の順は「URL → &lt;link&gt; → styles → &lt;style&gt;」。前処理は非同期の preanalyze でしかできず、同期で求められると例外になる
- ɵsetClassMetadata のために templateUrl・styleUrl(s) は中身に書き換えられる
- createEmptyTemplate の sourceMapping は declaration と条件が逆で、記録で node が undefined になるのを確かめた

---

← 前: [コンポーネントを解決して書き出す：resolve・compileFull・compilePartial・compileLocal](02-anx-component-resolve.md)  
次: [@Directive の共通の解析（1）：host・@HostBinding・@HostListener・hostDirectives](04-anx-directive-shared-host.md) →
