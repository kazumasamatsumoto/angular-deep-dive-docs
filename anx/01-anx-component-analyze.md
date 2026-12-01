[目次](../README.md) › [デコレーターの解析の読み残し：@Component・@Directive・@NgModule・@Injectable の handler を行で埋める](README.md) › 第 1 回 / 全 12 回

# @Component を読む：ComponentDecoratorHandler.analyze

> annotations/component/src/handler.ts の detect・preanalyze・analyze：デコレーターの引数の読み取り、standalone と imports、テンプレートとスタイルの準備、@defer の依存の集め方、encapsulation・changeDetection などの解析の結果（ComponentAnalysisData）。

angular/angular · 読了 約 13 分 · 発展 · [サイトで読む（デモが動きます）](https://angular-deep-dive-cyan.vercel.app/chapter/anx-component-analyze)

---

この章では、`@Component` の付いたクラスを `ComponentDecoratorHandler` がどう見つけ（detect）、外部のファイルを先に読み（preanalyze）、デコレーターの引数を 1 つずつ判断して（analyze）、解析の結果 `ComponentAnalysisData` にまとめるかを、行で追います。`encapsulation`・`changeDetection`・`animations`・`providers`・テンプレートの失敗・Shadow DOM の selector・`deferredImports` の読み方と、それぞれが「エラーにする」「黙って決める」のどちらなのかを、本物の ngtsc で確かめます。

読む対象は `packages/compiler-cli/src/ngtsc/annotations/component/src/handler.ts`（2929 行）の `detect`・`preanalyze`・`analyze` と `metadata.ts` です。handler が呼ばれる順番は[解析（TraitCompiler）の章](../ngtsc/07-ngtsc-trait-analyze.md)、`@Directive` と共通の読み取り（`extractDirectiveMetadata`）は[@Directive の handler の章](../ngtsc/09-ngtsc-directive-handler.md)、テンプレートを 2 回解析する理由と `templateUrl` の解決は[compiler-entry の章](../compiler/02-compiler-entry.md)で読みました。ここではその間に残っている行を読みます。

1. **1. @Component を読む**（この章）
2. [2. コンポーネントを解決して書き出す](02-anx-component-resolve.md)
3. [3. templateUrl と styleUrls を読む](03-anx-component-resources.md)
4. [4. @Directive の共通の解析（1）](04-anx-directive-shared-host.md)
5. [5. @Directive の共通の解析（2）](05-anx-directive-shared-io.md)
6. [6. 関数で書く API を見つける](06-anx-signal-apis.md)
7. [7. DirectiveDecoratorHandler の残り](07-anx-directive-handler-rest.md)
8. [8. @NgModule を読む](08-anx-ngmodule-analyze.md)
9. [9. NgModule を解決して書き出す](09-anx-ngmodule-resolve.md)
10. [10. @Injectable と @Pipe と @Service](10-anx-injectable-pipe.md)
11. [11. handler が共有する道具と診断](11-anx-common-tools.md)
12. [12. spec と issue](12-anx-tests-issues.md)

> [!NOTE]
> **ポイント**
>
> 引用は ../angular（8576f161ae4、22.2.0-next.7）の行です。DEMO の記録は npm の `@angular/compiler-cli` 22.2.7 を Node で動かしたものです。22.2.7 のバンドルには、この章で読む関数（`createEmptyTemplate` など）が同じ形で入っていることを grep で確かめました。8576f161ae4 から新しい本家（74961c66242）までに handler.ts が変わったのは、indexer の import の場所を移した 1 件（089884487b5）だけです。

## 1. detect と preanalyze：見つけて、先に読む

📄 `angular/packages/compiler-cli/src/ngtsc/annotations/component/src/handler.ts` L341–361 （▶ の行: 341, 348, 351, 353–356）

```ts
341 ▶   readonly precedence = HandlerPrecedence.PRIMARY;
342 │   readonly name = 'ComponentDecoratorHandler';
343 │ 
344 │   detect(
345 │     node: ClassDeclaration,
346 │     decorators: Decorator[] | null,
347 │   ): DetectResult<Decorator> | undefined {
348 ▶     if (!decorators) {
349 │       return undefined;
350 │     }
351 ▶     const decorator = findAngularDecorator(decorators, 'Component', this.isCore);
352 │     if (decorator !== undefined) {
353 ▶       return {
354 ▶         trigger: decorator.node,
355 ▶         decorator,
356 ▶         metadata: decorator,
357 │       };
358 │     } else {
359 │       return undefined;
360 │     }
361 │   }
```

341 行目、この handler の優先度は `PRIMARY` です。同じクラスに `@Directive` も付いていると、どちらも PRIMARY なのでエラーになります（[解析の章](../ngtsc/07-ngtsc-trait-analyze.md)の 2 節）。348 行目、デコレーターが 1 つも無ければ担当しません。`@Directive` の handler と違い、デコレーターの無いクラスを拾う道はありません。351 行目の `findAngularDecorator` は、名前ではなく import 元（`@angular/core`）と元の名前で探すので、`import {Component as C}` でも見つかります（判定の行は[@Directive の handler の章](../ngtsc/09-ngtsc-directive-handler.md)の 1 節）。353〜357 行目、`trigger`・`decorator`・`metadata` の 3 つに同じデコレーターを入れて返します。

preanalyze は、外部のファイルを非同期に先読みできるときだけ動きます。最初の 376 行目で `resourceLoader.canPreload` が偽なら何もしません（[compiler-entry の章](../compiler/02-compiler-entry.md)で引用）。`canPreload` は host が `readResource` を持つかどうかで決まり、Angular CLI の host は持っています。DEMO の記録（`ts.createCompilerHost` の host）は持たないので、preanalyze を通りません。

📄 `angular/packages/compiler-cli/src/ngtsc/annotations/component/src/handler.ts` L399–433 （▶ の行: 400, 404, 412, 414–415, 419–420, 423–426, 432）

```ts
399 │     // A Promise that waits for the template and all <link>ed styles within it to be preloaded.
400 ▶     const templateAndTemplateStyleResources = preloadAndParseTemplate(
401 │       this.evaluator,
402 │       this.resourceLoader,
403 │       this.depTracker,
404 ▶       this.preanalyzeTemplateCache,
405 │       node,
406 │       decorator,
407 │       component,
408 │       containingFile,
409 │       this.defaultPreserveWhitespaces,
410 │       this.extractTemplateOptions,
411 │       this.compilationMode,
412 ▶     ).then(
413 │       (template): {templateUrl?: string; templateStyles: string[]; templateStyleUrls: string[]} => {
414 ▶         if (template === null) {
415 ▶           return {templateStyles: [], templateStyleUrls: []};
416 │         }
417 │ 
418 │         let templateUrl;
419 ▶         if (template.sourceMapping.type === 'external') {
420 ▶           templateUrl = template.sourceMapping.templateUrl;
421 │         }
422 │ 
423 ▶         return {
424 ▶           templateUrl,
425 ▶           templateStyles: template.styles,
426 ▶           templateStyleUrls: template.styleUrls,
427 │         };
428 │       },
429 │     );
430 │ 
431 │     // Extract all the styleUrls in the decorator.
432 ▶     const componentStyleUrls = extractComponentStyleUrls(this.evaluator, component);
433 │ 
```

📄 `angular/packages/compiler-cli/src/ngtsc/annotations/component/src/handler.ts` L452–481 （▶ の行: 452, 457, 459–460, 468, 470, 472, 476–478）

```ts
452 ▶       if (templateInfo.templateStyles) {
453 │         styles ??= [];
454 │         styles.push(
455 │           ...(await Promise.all(
456 │             templateInfo.templateStyles.map((style) =>
457 ▶               this.resourceLoader.preprocessInline(style, {
458 │                 type: 'style',
459 ▶                 containingFile: templateInfo.templateUrl ?? containingFile,
460 ▶                 order: orderOffset++,
461 │                 className: node.name.text,
462 │               }),
463 │             ),
464 │           )),
465 │         );
466 │       }
467 │ 
468 ▶       this.preanalyzeStylesCache.set(node, styles);
469 │ 
470 ▶       if (this.externalRuntimeStyles) {
471 │         // No preanalysis required for style URLs with external runtime styles
472 ▶         return;
473 │       }
474 │ 
475 │       // Wait for both the template and all styleUrl resources to resolve.
476 ▶       await Promise.all([
477 ▶         ...componentStyleUrls.map((styleUrl) => resolveStyleUrl(styleUrl.url)),
478 ▶         ...templateInfo.templateStyleUrls.map((url) => resolveStyleUrl(url)),
479 │       ]);
480 │     });
481 │   }
```

1. **400〜411 行目：テンプレートを読み、解析までしておく**

   `preloadAndParseTemplate`（resources.ts。[第 3 回](03-anx-component-resources.md)）が templateUrl を読み、テンプレートを解析し、結果を 404 行目の `preanalyzeTemplateCache` に入れます。テンプレートを解析しないと、中の `<link rel="stylesheet">` と `<style>` が分からないからです（364〜373 行目のコメント）。
2. **412〜428 行目：テンプレートから出たスタイルを取り出す**

   テンプレートが無ければ 415 行目で空。外部のテンプレートなら 419〜421 行目でその URL を覚えます（あとで 459 行目の `containingFile` にする）。
3. **432 行目：デコレーターの styleUrls を先に集める**

   `styleUrl` と `styleUrls` の両方を書いたエラーは、この呼び出しの中で投げられます（第 3 回）。
4. **452〜466 行目：テンプレートの &lt;style&gt; も前処理に通す**

   デコレーターの `styles`（439〜451 行目、[CLI のスタイルの章](../cli/04-cli-component-styles.md)で引用）に続けて、テンプレートの中の `<style>` を `preprocessInline` に渡します。460 行目の `order` は通し番号で、CLI はこれとクラス名でスタイルを見分けます。
5. **468 行目：結果を置いておく**

   前処理した文字列を `preanalyzeStylesCache` に入れます。analyze はここにあればそれを使い、無いのに `canPreprocess` が真なら例外にします（第 3 回の DEMO）。
6. **470〜479 行目：styleUrl のファイルを待つ**

   `externalRuntimeStyles`（CLI の開発サーバーでスタイルを別のファイルとして配る設定）のときは待ちません。そうでなければデコレーターの分とテンプレートの `<link>` の分の preload をすべて待ちます。

## 2. analyze の前半：jit・encapsulation・changeDetection・animations

analyze の最初（483〜511 行目）は、`@Directive` と同じ `extractDirectiveMetadata` を呼ぶところです（[standalone の imports の検査の章](../standalone/03-standalone-imports-check.md)で引用）。違いは既定の selector に `ng-component` を渡すことで、ここは[@Directive の handler の章](../ngtsc/09-ngtsc-directive-handler.md)の 3 節で読みました。その戻り値から先を読みます。

📄 `angular/packages/compiler-cli/src/ngtsc/annotations/component/src/handler.ts` L512–541 （▶ の行: 515–517, 519, 530–532, 535–536, 539–540）

```ts
512 │     // `extractDirectiveMetadata` returns `jitForced = true` when the `@Component` has
513 │     // set `jit: true`. In this case, compilation of the decorator is skipped. Returning
514 │     // an empty object signifies that no analysis was produced.
515 ▶     if (directiveResult.jitForced) {
516 ▶       this.jitDeclarationRegistry.jitDeclarations.add(node);
517 ▶       return {};
518 │     }
519 ▶     diagnostics = directiveResult.diagnostics;
520 │ 
521 │     // Next, read the `@Component`-specific fields.
522 │     const {
523 │       decorator: component,
524 │       metadata,
525 │       inputs,
526 │       outputs,
527 │       hostDirectives,
528 │       rawHostDirectives,
529 │     } = directiveResult;
530 ▶     const encapsulation: number =
531 ▶       (this.compilationMode !== CompilationMode.LOCAL
532 ▶         ? resolveEnumValue(
533 │             this.evaluator,
534 │             component,
535 ▶             'encapsulation',
536 ▶             'ViewEncapsulation',
537 │             this.isCore,
538 │           )
539 ▶         : resolveEncapsulationEnumValueLocally(component.get('encapsulation'))) ??
540 ▶       ViewEncapsulation.Emulated;
541 │ 
```

- **515〜518 行目**：`jit: true` なら `JitDeclarationRegistry` に入れて `{}`（解析の結果なし）を返します。この handler はそのクラスに何も書き出しません。DEMO の「jit: true」で、出力の JS がデコレーターをそのまま残しています。
- **531〜538 行目**：全体を見るコンパイル（full と partial）では `resolveEnumValue` で値を評価します。評価の結果が `@angular/core` の `ViewEncapsulation` の列挙の値でなければエラーです（その関数は common/src/evaluation.ts、[第 11 回](11-anx-common-tools.md)）。定数を経由した `const MODE = ViewEncapsulation.ShadowDom` も、評価がたどるので 3 になります。
- **539 行目**：ローカルのコンパイル（`experimental-local`。ファイル 1 つずつを見るコンパイル。[ローカルコンパイルの章](../loc/08-loc-compiler-options.md)）では、`resolveEncapsulationEnumValueLocally` が式の**文字列**が `ViewEncapsulation.ShadowDom` のように終わるかだけを見ます（evaluation.ts 60〜73 行目）。`MODE` という名前は一致しないので `null` になり、540 行目で `Emulated` になります。診断は出ません。DEMO の「同じ書き方を experimental-local で」で、analysis の `meta.encapsulation` が full の 3 から 0 に変わります。

📄 `angular/packages/compiler-cli/src/ngtsc/annotations/component/src/handler.ts` L542–566 （▶ の行: 543–544, 548, 551–552, 557, 559–561, 564–565）

```ts
542 │     let changeDetection: number | o.Expression | null = null;
543 ▶     if (this.compilationMode !== CompilationMode.LOCAL) {
544 ▶       changeDetection = resolveEnumValue(
545 │         this.evaluator,
546 │         component,
547 │         'changeDetection',
548 ▶         'ChangeDetectionStrategy',
549 │         this.isCore,
550 │       );
551 ▶     } else if (component.has('changeDetection')) {
552 ▶       changeDetection = new o.WrappedNodeExpr(component.get('changeDetection')!);
553 │     }
554 │ 
555 │     let animations: o.Expression | null = null;
556 │     let legacyAnimationTriggerNames: LegacyAnimationTriggerNames | null = null;
557 ▶     if (component.has('animations')) {
558 │       const animationExpression = component.get('animations')!;
559 ▶       animations = new o.WrappedNodeExpr(animationExpression);
560 ▶       const animationsValue = this.evaluator.evaluate(
561 ▶         animationExpression,
562 │         legacyAnimationTriggerResolver,
563 │       );
564 ▶       legacyAnimationTriggerNames = {includesDynamicAnimations: false, staticTriggerNames: []};
565 ▶       collectLegacyAnimationNames(animationsValue, legacyAnimationTriggerNames);
566 │     }
```

543〜550 行目、changeDetection も同じく列挙の値として評価します。書いていなければ `null` で、ɵcmp に `changeDetection` のキーを出しません。551〜552 行目、ローカルのコンパイルでは評価せず、書かれた式を `WrappedNodeExpr`（TypeScript の式をそのまま出力に埋める入れ物）で持ちます。encapsulation と違って、こちらは値を決めなくても実行時の値がそのまま ɵcmp に入るので、意味が変わりません。

557〜566 行目、`animations`（古い @angular/animations の仕組み）は 559 行目で式のまま ɵcmp に渡し、別に 560〜563 行目で評価して、`trigger('名前', ...)` の名前を集めます。`legacyAnimationTriggerResolver`（util.ts。[第 3 回](03-anx-component-resources.md)）は `@angular/animations` の `trigger` の呼び出しだけを「名前の入った Map」に変えます。集めた名前は register で DirectiveMeta の `animationTriggerNames` に入り、言語サービスが `[@` のあとの補完の候補に使います（packages/language-service/src/completions.ts 929〜930 行目）。

## 3. 置き場所・providers・テンプレートの失敗

📄 `angular/packages/compiler-cli/src/ngtsc/annotations/component/src/handler.ts` L568–580 （▶ の行: 570, 572–574）

```ts
568 │     // Go through the root directories for this project, and select the one with the smallest
569 │     // relative path representation.
570 ▶     const relativeContextFilePath = this.rootDirs.reduce<string | undefined>(
571 │       (previous, rootDir) => {
572 ▶         const candidate = relative(absoluteFrom(rootDir), absoluteFrom(containingFile));
573 ▶         if (previous === undefined || candidate.length < previous.length) {
574 ▶           return candidate;
575 │         } else {
576 │           return previous;
577 │         }
578 │       },
579 │       undefined,
580 │     )!;
```

`relativeContextFilePath` は「root からこのファイルへの相対パス」です。@angular/compiler はこれを i18n の Closure 向けの変数名（`MSG_...`）の後ろに付けます（compiler/src/template/pipeline/src/phases/i18n\_const\_collection.ts 73〜74 行目で英数字以外を `_` にして大文字にする）。570〜580 行目は rootDirs のうち一番短い相対パスを選びます。

> [!WARNING]
> **ハマりどころ**
>
> 572 行目は、`this.rootDirs` と `containingFile` をそのまま比べます。ところが rootDirs は NgCompiler が作るときに `getCanonicalFileName` を通っていて（util/src/typescript.ts 148 行目）、大文字と小文字を区別しないファイルシステム（macOS と Windows の既定）では**小文字にされています**。ファイル名のほうは元の大文字のままです。同じ handler の 821 行目が使う `getProjectRelativePath`（util/src/path.ts 29〜49 行目）は、両方を `getCanonicalFileName` に通してから比べていて、そのコメントにまさにこの問題（「プラットフォームによっては小文字にされ、相対パスが壊れる」）が書いてあります。
>
> DEMO の「i18n と relativeContextFilePath」は macOS で録った記録です。`meta.relativeTemplatePath` は `"app.ts"` なのに、`meta.relativeContextFilePath` は `"../../../../../../<work>/app.ts"` のように root の外へ遡り、出力の JS の変数名 `MSG_EXTERNAL_...$$___..._APP_TS_0` に、手元のディレクトリの名前が大文字で入ります（記録では `<WORK>` に置き換えています）。

📄 `angular/packages/compiler-cli/src/ngtsc/annotations/component/src/handler.ts` L582–610 （▶ の行: 589, 591, 596–598, 603–604）

```ts
582 │     // Note that we could technically combine the `viewProvidersRequiringFactory` and
583 │     // `providersRequiringFactory` into a single set, but we keep the separate so that
584 │     // we can distinguish where an error is coming from when logging the diagnostics in `resolve`.
585 │     let viewProvidersRequiringFactory: Set<Reference<ClassDeclaration>> | null = null;
586 │     let providersRequiringFactory: Set<Reference<ClassDeclaration>> | null = null;
587 │     let wrappedViewProviders: o.Expression | null = null;
588 │ 
589 ▶     if (component.has('viewProviders')) {
590 │       const viewProviders = component.get('viewProviders')!;
591 ▶       viewProvidersRequiringFactory = resolveProvidersRequiringFactory(
592 │         viewProviders,
593 │         this.reflector,
594 │         this.evaluator,
595 │       );
596 ▶       wrappedViewProviders = new o.WrappedNodeExpr(
597 ▶         this.annotateForClosureCompiler
598 ▶           ? wrapFunctionExpressionsInParens(viewProviders)
599 │           : viewProviders,
600 │       );
601 │     }
602 │ 
603 ▶     if (component.has('providers')) {
604 ▶       providersRequiringFactory = resolveProvidersRequiringFactory(
605 │         component.get('providers')!,
606 │         this.reflector,
607 │         this.evaluator,
608 │       );
609 │     }
610 │ 
```

`viewProviders` と `providers` は、ここでは**検査しません**。591 行目と 604 行目の `resolveProvidersRequiringFactory` が「ファクトリの要るクラス」の集合を作るだけで、そのクラスが `@Injectable` を持つかの検査は、全部のクラスの解析が終わったあとの resolve でします（[第 2 回](02-anx-component-resolve.md)の DEMO の「providers の検査」で NG2005）。582〜584 行目のコメントのとおり、2 つを別の集合にしているのは、診断でどちらの欄の誤りかを言い分けるためです。596〜600 行目、出力には式のまま入れ、`annotateForClosureCompiler` のときだけ関数の式を括弧で包みます。

このあと 611〜697 行目が `imports`・`deferredImports`・`foreignImports` の読み取り、699〜715 行目が `schemas` です。standalone でないのに `imports` を書くと NG2010 になり、そのコンポーネントは「毒入り」（`isPoisoned`。型チェックなどで後続の診断を増やさないための印）になります。ここは[standalone の imports の検査の章](../standalone/03-standalone-imports-check.md)で読みました。717〜771 行目のテンプレートの解析は[compiler-entry の章](../compiler/02-compiler-entry.md)です。その try の終わりから読みます。

📄 `angular/packages/compiler-cli/src/ngtsc/annotations/component/src/handler.ts` L781–813 （▶ の行: 782, 784–785, 791, 793, 798–800, 806, 811）

```ts
781 │       } catch (e) {
782 ▶         if (e instanceof FatalDiagnosticError) {
783 │           diagnostics ??= [];
784 ▶           diagnostics.push(e.toDiagnostic());
785 ▶           isPoisoned = true;
786 │           // Create an empty template for the missing/invalid template.
787 │           // A build will still fail in this case. However, for the language service,
788 │           // this allows the component to exist in the compiler registry and prevents
789 │           // cascading diagnostics within an IDE due to "missing" components. The
790 │           // originating template related errors will still be reported in the IDE.
791 ▶           template = createEmptyTemplate(node, component, containingFile);
792 │         } else {
793 ▶           throw e;
794 │         }
795 │       }
796 │     }
797 │ 
798 ▶     if (component.has('animations')) {
799 ▶       const {hasAnimations} = analyzeTemplateForAnimations(template.nodes);
800 ▶       if (hasAnimations) {
801 │         if (diagnostics === undefined) {
802 │           diagnostics = [];
803 │         }
804 │         diagnostics.push(
805 │           makeDiagnostic(
806 ▶             ErrorCode.COMPONENT_ANIMATIONS_CONFLICT,
807 │             component.get('animations')!,
808 │             `A component cannot have both the '@Component.animations' property (legacy animations) and use 'animate.enter' or 'animate.leave' in the template.`,
809 │           ),
810 │         );
811 ▶         isPoisoned = true;
812 │       }
813 │     }
```

1. **782〜791 行目：テンプレートが読めなくても、結果は作る**

   templateUrl のファイルが無い、`template` が文字列でない、などで `FatalDiagnosticError` が投げられると、診断にして毒入りにし、791 行目で空のテンプレートを作って先へ進みます。2025-03-07 の a1cacc5b17d（#58673）で入った行で、コミットの説明は「言語サービスでコンポーネントが登録から消えて、使う側に連鎖のエラーが出るのを防ぐ」です。`createEmptyTemplate` の中身は[第 3 回](03-anx-component-resources.md)で読みます（そこに食い違いがあります）。
2. **793 行目：それ以外の例外は投げ直す**

   コンパイラの不具合などの本当の例外は、ここで握りつぶしません。
3. **798〜813 行目：animations と animate.enter の同居**

   デコレーターに `animations` があり、テンプレートに `animate.enter` か `animate.leave` があれば NG2027（`COMPONENT_ANIMATIONS_CONFLICT`）で毒入りにします。`animations: []` の空の配列でも 798 行目の `has` は真なので当たります。2025-10-21 の e039c6be027（#64569）で入りました。

📄 `angular/packages/compiler-cli/src/ngtsc/annotations/component/src/handler.ts` L815–826 （▶ の行: 815–816, 818–819, 821）

```ts
815 ▶     const templateResource: Resource = template.declaration.isInline
816 ▶       ? {path: null, node: component.get('template')!}
817 │       : {
818 ▶           path: absoluteFrom(template.declaration.resolvedTemplateUrl),
819 ▶           node: template.sourceMapping.node,
820 │         };
821 ▶     const relativeTemplatePath = getProjectRelativePath(
822 │       templateResource.path ?? ts.getOriginalNode(node).getSourceFile().fileName,
823 │       this.rootDirs,
824 │       this.compilerHost,
825 │     );
826 │ 
```

815〜820 行目の `templateResource` は「テンプレートがどのファイルのどの式から来たか」で、インラインなら path が `null`、外部ならファイルの絶対パスです。ResourceRegistry（外部ファイルが変わったときに、どのコンポーネントを作り直すかを引く表）に登録されます。821 行目の `relativeTemplatePath` は、さきほどの `getProjectRelativePath` で求めます。

## 4. Shadow DOM の selector と deferredImports

868〜978 行目はスタイルを集める部分で、[第 3 回](03-anx-component-resources.md)で読みます。そのあいだにある Shadow DOM の検査を先に読みます。

📄 `angular/packages/compiler-cli/src/ngtsc/annotations/component/src/handler.ts` L925–943 （▶ の行: 926–928, 930, 935, 937–938）

```ts
925 │     if (
926 ▶       (encapsulation === ViewEncapsulation.ShadowDom ||
927 ▶         encapsulation === ViewEncapsulation.ExperimentalIsolatedShadowDom) &&
928 ▶       metadata.selector !== null
929 │     ) {
930 ▶       const selectorError = checkCustomElementSelectorForErrors(metadata.selector);
931 │       if (selectorError !== null) {
932 │         if (diagnostics === undefined) {
933 │           diagnostics = [];
934 │         }
935 ▶         diagnostics.push(
936 │           makeDiagnostic(
937 ▶             ErrorCode.COMPONENT_INVALID_SHADOW_DOM_SELECTOR,
938 ▶             component.get('selector')!,
939 │             selectorError,
940 │           ),
941 │         );
942 │       }
943 │     }
```

ShadowDom（と ExperimentalIsolatedShadowDom）のときだけ、selector がカスタム要素の名前の規則（ハイフンを含む・小文字で始まる など）に合うかを `checkCustomElementSelectorForErrors` で調べ、合わなければ NG2009 を出します。この診断は `isPoisoned` を立てませんが、analyze の診断にエラーがあるので、そのクラスは書き出されません（[解決と出力の章](../ngtsc/08-ngtsc-trait-resolve-compile.md)の compile の条件）。DEMO の「ShadowDom に - の無い selector」の出力の JS に ɵcmp が無いのはそのためです。

📄 `angular/packages/compiler-cli/src/ngtsc/annotations/component/src/handler.ts` L980–1016 （▶ の行: 986–987, 990, 994–995, 1002–1004, 1007–1008, 1010）

```ts
 980 │     // Collect all explicitly deferred symbols from the `@Component.deferredImports` field
 981 │     // (if it exists) and populate the `DeferredSymbolTracker` state. These operations are safe
 982 │     // for the local compilation mode, since they don't require accessing/resolving symbols
 983 │     // outside of the current source file.
 984 │     let explicitlyDeferredTypes: R3DeferPerComponentDependency[] | null = null;
 985 │     let explicitlyDeferredTypesByBlock: Map<string, R3DeferPerComponentDependency[]> | null = null;
 986 ▶     if (metadata.isStandalone && rawDeferredImports !== null) {
 987 ▶       if (ts.isObjectLiteralExpression(rawDeferredImports)) {
 988 │         explicitlyDeferredTypesByBlock = new Map();
 989 │         for (const property of rawDeferredImports.properties) {
 990 ▶           if (!ts.isPropertyAssignment(property)) {
 991 │             continue;
 992 │           }
 993 │           let blockName: string | null = null;
 994 ▶           if (ts.isIdentifier(property.name) || ts.isStringLiteral(property.name)) {
 995 ▶             blockName = property.name.text;
 996 │           }
 997 │           if (blockName === null) {
 998 │             continue;
 999 │           }
1000 │ 
1001 │           const initializer = property.initializer;
1002 ▶           if (ts.isArrayLiteralExpression(initializer)) {
1003 ▶             const blockDeps = this.collectExplicitlyDeferredSymbols(node, initializer);
1004 ▶             explicitlyDeferredTypesByBlock.set(blockName, blockDeps);
1005 │             explicitlyDeferredTypes ??= [];
1006 │             for (const dep of blockDeps) {
1007 ▶               if (
1008 ▶                 !explicitlyDeferredTypes.some((existing) => existing.symbolName === dep.symbolName)
1009 │               ) {
1010 ▶                 explicitlyDeferredTypes.push(dep);
1011 │               }
1012 │             }
1013 │           }
1014 │         }
1015 │       }
1016 │     }
```

`deferredImports` は、`@defer` の中だけで使う依存を「必ず動的 import にする」ための欄で、core の型定義では `@internal`（外向けには公開していない）です。2026-08-14 の b06ff753703 で「ブロックの名前 → 依存の配列」のオブジェクトの形が入り、2026-08-28 の 9f440907e8c で以前の配列の形が消されました。986 行目、standalone のときだけ読みます。987 行目、オブジェクトのリテラルでなければ何もしません（配列なら、657〜688 行目の検査の側で「オブジェクトでなければならない」の診断になります）。994〜995 行目、プロパティの名前が識別子か文字列のときだけブロックの名前にし、1002 行目、値が配列のリテラルのときだけ依存を集めます。1007〜1011 行目で、ブロックをまたいだ全体の一覧から同じ名前を除きます。

📄 `angular/packages/compiler-cli/src/ngtsc/annotations/component/src/handler.ts` L2377–2407 （▶ の行: 2386–2387, 2390–2391, 2394–2397, 2399, 2403）

```ts
2377 │   /**
2378 │    * Collects deferrable symbols from a `@Component.deferredImports` array expression.
2379 │    */
2380 │   private collectExplicitlyDeferredSymbols(
2381 │     decl: ClassDeclaration,
2382 │     rawDeferredImports: ts.ArrayLiteralExpression,
2383 │   ): R3DeferPerComponentDependency[] {
2384 │     const explicitlyDeferredTypes: R3DeferPerComponentDependency[] = [];
2385 │     for (const element of rawDeferredImports.elements) {
2386 ▶       const node = tryUnwrapForwardRef(element, this.reflector) || element;
2387 ▶       if (!ts.isIdentifier(node)) {
2388 │         continue;
2389 │       }
2390 ▶       const imp = this.reflector.getImportOfIdentifier(node);
2391 ▶       if (imp === null) {
2392 │         continue;
2393 │       }
2394 ▶       explicitlyDeferredTypes.push({
2395 ▶         symbolName: imp.name,
2396 ▶         importPath: imp.from,
2397 ▶         isDefaultImport: isDefaultImport(imp.node),
2398 │       });
2399 ▶       this.deferredSymbolTracker.markAsDeferrableCandidate(
2400 │         node,
2401 │         imp.node,
2402 │         decl,
2403 ▶         true /* isExplicitlyDeferred */,
2404 │       );
2405 │     }
2406 │     return explicitlyDeferredTypes;
2407 │   }
```

ここは**評価をしません**。2386 行目で `forwardRef(() => X)` を外し、2387 行目で識別子でなければ飛ばし、2390 行目でその識別子の import を見ます。同じファイルで宣言したクラスは import が無いので 2391 行目で飛ばされます（動的 import にしようがないからです）。2399 行目で `DeferredSymbolTracker` に「遅らせる候補」として登録し、最後の引数 `true` で「明示的に遅らせた」と記録します。この情報で、resolve はその import 文を消してよいか（ほかで使っていないか）を判断します（[@defer の依存の章](../standalone/11-standalone-defer-deps.md)）。

## 5. 解析の結果：ComponentAnalysisData

📄 `angular/packages/compiler-cli/src/ngtsc/annotations/component/src/handler.ts` L1065–1093 （▶ の行: 1066–1070, 1075, 1077–1078, 1080, 1083, 1085, 1089）

```ts
1065 │         template,
1066 ▶         providersRequiringFactory,
1067 ▶         viewProvidersRequiringFactory,
1068 ▶         inlineStyles,
1069 ▶         styleUrls,
1070 ▶         resources: {
1071 │           styles: styleResources,
1072 │           template: templateResource,
1073 │           hostBindings: hostBindingResources,
1074 │         },
1075 ▶         isPoisoned,
1076 │         legacyAnimationTriggerNames: legacyAnimationTriggerNames,
1077 ▶         rawImports,
1078 ▶         resolvedImports,
1079 │         foreignImports,
1080 ▶         rawDeferredImports,
1081 │         resolvedDeferredImports,
1082 │         resolvedDeferredImportsByBlock,
1083 ▶         explicitlyDeferredTypes,
1084 │         explicitlyDeferredTypesByBlock,
1085 ▶         schemas,
1086 │         decorator: (decorator?.node as ts.Decorator | null) ?? null,
1087 │         hostBindingNodes: directiveResult.hostBindingNodes,
1088 │       },
1089 ▶       diagnostics,
1090 │     };
1091 │ 
1092 │     return output;
1093 │   }
```

📄 `angular/packages/compiler-cli/src/ngtsc/annotations/component/src/metadata.ts` L41–68 （▶ の行: 47–49, 57–58, 60–61, 64）

```ts
41 │ /**
42 │  * These fields of `R3ComponentMetadata` are updated in the `resolve` phase.
43 │  *
44 │  * The `keyof R3ComponentMetadata &` condition ensures that only fields of `R3ComponentMetadata` can
45 │  * be included here.
46 │  */
47 ▶ export type ComponentMetadataResolvedFields = SubsetOfKeys<
48 ▶   R3ComponentMetadata<R3TemplateDependencyMetadata>,
49 ▶   'declarations' | 'declarationListEmitMode' | 'defer' | 'hasDirectiveDependencies'
50 │ >;
51 │ 
52 │ export interface ComponentAnalysisData {
53 │   /**
54 │    * `meta` includes those fields of `R3ComponentMetadata` which are calculated at `analyze` time
55 │    * (not during resolve).
56 │    */
57 ▶   meta: Omit<R3ComponentMetadata<R3TemplateDependencyMetadata>, ComponentMetadataResolvedFields>;
58 ▶   baseClass: Reference<ClassDeclaration> | 'dynamic' | null;
59 │   typeCheckMeta: DirectiveTypeCheckMeta;
60 ▶   template: ParsedTemplateWithSource;
61 ▶   classMetadata: R3ClassMetadata | null;
62 │   classDebugInfo: R3ClassDebugInfo | null;
63 │ 
64 ▶   inputs: ClassPropertyMapping<InputMapping>;
65 │   inputFieldNamesFromMetadataArray: Set<string>;
66 │ 
67 │   outputs: ClassPropertyMapping;
68 │ 
```

📄 `angular/packages/compiler-cli/src/ngtsc/annotations/component/src/metadata.ts` L101–130 （▶ の行: 101, 106–107, 109, 111, 114, 120, 123, 129）

```ts
101 ▶   resolvedDeferredImportsByBlock?: Map<string, Reference<ClassDeclaration>[]> | null;
102 │ 
103 │   /**
104 │    * Map of symbol name -> import path for types from `@Component.deferredImports` field.
105 │    */
106 ▶   explicitlyDeferredTypes: R3DeferPerComponentDependency[] | null;
107 ▶   explicitlyDeferredTypesByBlock?: Map<string, R3DeferPerComponentDependency[]> | null;
108 │ 
109 ▶   schemas: SchemaMetadata[] | null;
110 │ 
111 ▶   decorator: ts.Decorator | null;
112 │ 
113 │   /** Additional directives applied to the component host. */
114 ▶   hostDirectives: HostDirectiveMeta[] | null;
115 │ 
116 │   /** Raw expression that defined the host directives array. Used for diagnostics. */
117 │   rawHostDirectives: ts.Expression | null;
118 │ 
119 │   /** Raw nodes representing the host bindings of the directive. */
120 ▶   hostBindingNodes: HostBindingNodes;
121 │ 
122 │   /** Whether selectorless is enabled for the specific component. */
123 ▶   selectorlessEnabled: boolean;
124 │ 
125 │   /**
126 │    * Names of the symbols within the source file that are referenced directly inside the template.
127 │    * Used to reduce the amount of lookups when determining which dependencies to expose.
128 │    */
129 ▶   localReferencedSymbols: Set<string> | null;
130 │ }
```

analyze が返すのは 2 層です（`@Directive` と同じ形。[@Directive の handler の章](../ngtsc/09-ngtsc-directive-handler.md)の 4 節）。metadata.ts 57 行目の `meta` は @angular/compiler に渡す `R3ComponentMetadata` から、47〜50 行目の 4 つ（`declarations`・`declarationListEmitMode`・`defer`・`hasDirectiveDependencies`）を除いたものです。この 4 つは、ほかのクラスの解析が全部終わらないと決まらないので、[第 2 回](02-anx-component-resolve.md)の resolve が作ります。残りの欄は compiler には渡らず、型チェック・登録・resolve の検査・差分ビルドが使います。

| 欄 | 作った行 | 使う人 |
| --- | --- | --- |
| `providersRequiringFactory`・`viewProviders...` | 591・604 行目 | resolve の NG2005（第 2 回） |
| `inlineStyles`・`styleUrls` | 868〜978 行目 | 外部のファイルが変わったときの `updateResources`（第 2 回） |
| `resources` | 815〜820・874〜898 行目 | register で ResourceRegistry へ |
| `isPoisoned` | 644・691・785・811 行目など | register・型チェック・resolve（1441 行目） |
| `rawImports`・`resolvedImports` | 611〜697 行目 | resolve の standalone の検査 |
| `explicitlyDeferredTypes(ByBlock)` | 980〜1016 行目 | resolve と compileLocal（第 2 回） |

### ここまでの呼び出し

- `TraitCompiler.analyzeClass` — transform/src/compilation.ts — *[解析の章](../ngtsc/07-ngtsc-trait-analyze.md)*
  - `ComponentDecoratorHandler.detect` — handler.ts L344 — *findAngularDecorator(decorators, 'Component')*
  - `ComponentDecoratorHandler.preanalyze` — handler.ts L363 — *canPreload のときだけ。テンプレートとスタイルを先読み*
  - `ComponentDecoratorHandler.analyze` — handler.ts L483
    - `extractDirectiveMetadata` — directive/src/shared.ts L131 — *[第 4 回](04-anx-directive-shared-host.md)・[第 5 回](05-anx-directive-shared-io.md)*
    - `resolveEnumValue` / `resolveEncapsulationEnumValueLocally` — common/src/evaluation.ts — *encapsulation・changeDetection*
    - `resolveProvidersRequiringFactory` — common/src/di.ts — *集めるだけ*
    - `validateAndFlattenComponentImports` — component/src/util.ts — *imports・deferredImports*
    - `parseTemplateDeclaration` → `extractTemplate` — component/src/resources.ts — *失敗したら createEmptyTemplate*
    - `checkCustomElementSelectorForErrors` — handler.ts L930 — *ShadowDom のときだけ*
    - `collectExplicitlyDeferredSymbols` — handler.ts L2380 — *deferredImports をブロックごとに*
  - `ComponentDecoratorHandler.register` — handler.ts L1109 — *[メタデータの登録の章](../ngtsc/10-ngtsc-metadata-registry.md)*

## 6. DEMO：書き方を変えたときの analyze の結果

> **🧪 DEMO — @Component の書き方を切り替えて、本物の ngtsc の analyze を見る（記録）**
>
> これは記録です。npm の `@angular/compiler-cli` 22.2.7 の `NgtscProgram` に小さなプロジェクト（app.ts と、必要なら child.ts など）を渡して emit しました。「ComponentAnalysisData の抜粋」は、学習のために NgCompiler の private な `compilation` から `traitCompiler.recordFor(クラス)` を呼び、App クラスの trait の `analysis` を覗いたものです。手元のパスは `<work>` に置き換えています。
>
> ▶ [このデモはサイトで動かせます](https://angular-deep-dive-cyan.vercel.app/chapter/anx-component-analyze)

見比べると、次のことが分かります。

- 「standalone + imports」と「NgModule に属する」は、どちらも ɵcmp に `dependencies: [Child]` が出ます。違いは analysis の `resolvedImports`（standalone は `["Child"]`、NgModule の側は `null`）と `schemas`（standalone は 713〜714 行目で `[]`、NgModule の側は `null`）で、NgModule の側の依存は resolve がスコープ（[NgModule のスコープの章](../ngmodule/04-ngmodule-compilation-scope.md)）から決めます。
- 「standalone: false に imports」は NG2010 で、`isPoisoned` が `true`、`resolvedImports` は `null`（評価する前の 620 行目の分かれ道で止まる）です。出力には ɵcmp が無く、デコレーターが `__decorate` のまま残ります。
- 「@defer を含む」は、analysis では imports に Heavy がふつうに入っています。ɵcmp の `dependencies` から Heavy が消え、`App_Defer_2_DepsFn` の動的 import になるのは resolve と compile の仕事です（第 2 回）。
- 「encapsulation と changeDetection」は定数 `MODE` を経由しても `encapsulation: 3` です。「同じ書き方を experimental-local で」では analysis の `meta.encapsulation` が 0（Emulated）になり、`meta.changeDetection` は評価されない式（`WrappedNodeExpr`）です。
- 「jit: true」は analysis なしです。516 行目で JIT の登録に回されたためです。

📄 `記録のスクリプト（rec-lib.mjs と rec-ch1.mjs。手元の作業フォルダで node rec-ch1.mjs）`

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

// ===== rec-ch1.mjs =====
// 第 1 回（anx-component-analyze）の記録。`node rec-ch1.mjs <出力の .data.ts>` で走らせる。
// @Component の書き方を変えた 8 つの場面を NgtscProgram（full）で emit し、
// ComponentDecoratorHandler.analyze が作った ComponentAnalysisData の一部・ɵcmp・診断を出す。
import { compileProject, eachTrait, pickStatic, writeDataTs, VERSION, ts } from './rec-lib.mjs';

const CHILD = `import {Component} from '@angular/core';

@Component({selector: 'app-child', template: '<p>child</p>'})
export class Child {}
`;

const SCENES = {
  standalone: {
    label: 'standalone + imports',
    files: {
      'child.ts': CHILD,
      'app.ts': `import {Component} from '@angular/core';
import {Child} from './child';

@Component({
  selector: 'app-root',
  imports: [Child],
  template: '<app-child />',
})
export class App {}
`,
    },
  },
  ngmodule: {
    label: 'NgModule に属する',
    files: {
      'app.ts': `import {Component, NgModule} from '@angular/core';

@Component({
  selector: 'app-child',
  standalone: false,
  template: '<p>child</p>',
})
export class Child {}

@Component({
  selector: 'app-root',
  standalone: false,
  template: '<app-child />',
})
export class App {}

@NgModule({declarations: [App, Child]})
export class AppModule {}
`,
    },
  },
  ngmoduleImports: {
    label: 'standalone: false に imports',
    files: {
      'child.ts': CHILD,
      'app.ts': `import {Component} from '@angular/core';
import {Child} from './child';

@Component({
  selector: 'app-root',
  standalone: false,
  imports: [Child],
  template: '<app-child />',
})
export class App {}
`,
    },
  },
  defer: {
    label: '@defer を含む',
    files: {
      'heavy.ts': `import {Component} from '@angular/core';

@Component({selector: 'app-heavy', template: '<p>heavy</p>'})
export class Heavy {}
`,
      'app.ts': `import {Component} from '@angular/core';
import {Heavy} from './heavy';

@Component({
  selector: 'app-root',
  imports: [Heavy],
  template: \`@defer (on idle) { <app-heavy /> } @placeholder { <p>…</p> }\`,
})
export class App {}
`,
    },
  },
  encapsulation: {
    label: 'encapsulation と changeDetection',
    files: {
      'app.ts': `import {ChangeDetectionStrategy, Component, ViewEncapsulation} from '@angular/core';

const MODE = ViewEncapsulation.ShadowDom;

@Component({
  selector: 'app-root',
  encapsulation: MODE,
  changeDetection: ChangeDetectionStrategy.Eager,
  styles: ':host { display: block }',
  template: '<p>hi</p>',
})
export class App {}
`,
    },
  },
  shadowSelector: {
    label: 'ShadowDom に - の無い selector',
    files: {
      'app.ts': `import {Component, ViewEncapsulation} from '@angular/core';

@Component({
  selector: 'approot',
  encapsulation: ViewEncapsulation.ShadowDom,
  template: '<p>hi</p>',
})
export class App {}
`,
    },
  },
  animationsConflict: {
    label: 'animations と animate.enter',
    files: {
      'app.ts': `import {Component} from '@angular/core';

@Component({
  selector: 'app-root',
  animations: [],
  template: '<p animate.enter="fade">hi</p>',
})
export class App {}
`,
    },
  },
  encapsulationLocal: {
    label: '同じ書き方を experimental-local で',
    ng: {compilationMode: 'experimental-local'},
    files: {
      'app.ts': `import {ChangeDetectionStrategy, Component, ViewEncapsulation} from '@angular/core';

const MODE = ViewEncapsulation.ShadowDom;

@Component({
  selector: 'app-root',
  encapsulation: MODE,
  changeDetection: ChangeDetectionStrategy.Eager,
  styles: ':host { display: block }',
  template: '<p>hi</p>',
})
export class App {}
`,
    },
  },
  i18n: {
    label: 'i18n と relativeContextFilePath',
    files: {
      'app.ts': `import {Component} from '@angular/core';

@Component({
  selector: 'app-root',
  template: '<p i18n>Hello</p>',
})
export class App {}
`,
    },
  },
  jit: {
    label: 'jit: true',
    files: {
      'app.ts': `import {Component} from '@angular/core';

@Component({
  selector: 'app-root',
  jit: true,
  template: '<p>hi</p>',
})
export class App {}
`,
    },
  },
};

function peek(compilation, sfs) {
  return eachTrait(compilation, sfs, (trait) => {
    const a = trait.analysis;
    if (!a || trait.handler.name !== 'ComponentDecoratorHandler') return { analysis: a === null ? null : undefined };
    return {
      analysis: {
        'meta.selector': a.meta.selector,
        'meta.isStandalone': a.meta.isStandalone,
        'meta.encapsulation': a.meta.encapsulation,
        'meta.changeDetection': a.meta.changeDetection !== null && typeof a.meta.changeDetection === 'object' ? `WrappedNodeExpr(${a.meta.changeDetection.node.getText()})` : a.meta.changeDetection,
        'meta.styles.length': a.meta.styles.length,
        'meta.animations': a.meta.animations === null ? null : '(WrappedNodeExpr)',
        'meta.relativeContextFilePath': a.meta.relativeContextFilePath,
        'meta.relativeTemplatePath': a.meta.relativeTemplatePath,
        'rawImports': a.rawImports === null ? null : a.rawImports.getText(),
        'resolvedImports': a.resolvedImports === null ? null : a.resolvedImports.map((r) => r.debugName),
        'schemas': a.schemas,
        'template.isInline': a.template.declaration.isInline,
        'template.nodes.length': a.template.nodes.length,
        'legacyAnimationTriggerNames': a.legacyAnimationTriggerNames,
        'isPoisoned': a.isPoisoned,
      },
    };
  });
}

const out = { version: VERSION.full, scenes: {} };
for (const [key, scene] of Object.entries(SCENES)) {
  const r = await compileProject({ files: scene.files, ngOptions: scene.ng ?? {}, peek });
  out.scenes[key] = {
    label: scene.label,
    mode: scene.ng?.compilationMode ?? 'full',
    source: scene.files['app.ts'],
    diagnostics: r.diagnostics,
    cmp: pickStatic(r.outputs['app.js'] ?? '', ['ɵcmp']),
    js: r.outputs['app.js'] ?? '',
    analysis: r.peeked,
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
| annotations/component/test/component\_spec.ts | describe `ComponentDecoratorHandler`（173 行目）。it `should produce a diagnostic when @Component has non-literal argument`（177）、`does not emit a program with template parse errors`（341）、`should evaluate the name of animations`（876）、`should tell if the animations include a dynamic value`（919）、describe `localCompilation`（1004）の `should produce diagnostic for imports in non-standalone component`（1259） | `//packages/compiler-cli/src/ngtsc/annotations/component/test:test` |
| test/ngtsc/ngtsc\_spec.ts・standalone\_spec.ts | ngtsc\_spec.ts の it `should throw an error when legacy animations are used with animate.enter`（314）、`` should run JIT transform for components marked as `jit: true` ``（925）、describe `shadow DOM selector diagnostics`（10695）。standalone\_spec.ts の it `should error when a non-standalone component tries to use imports`（223） | `//packages/compiler-cli/test/ngtsc:ngtsc` |

### 手元で走らせた結果

📄 `ターミナル（../angular で）`

```
cd ../angular
pnpm bazel test //packages/compiler-cli/src/ngtsc/annotations/component/test:test \
  --nocache_test_results --test_output=all
pnpm bazel test //packages/compiler-cli/test/ngtsc:ngtsc --nocache_test_results --test_output=all \
  '--test_arg=--filter=shadow DOM selector diagnostics|legacy animations are used with|JIT transform for components marked|non-standalone component tries to use'
```

📄 `出力（2026-12-02 に実行。抜粋）`

```
//packages/compiler-cli/src/ngtsc/annotations/component/test:test
132 specs, 0 failures
//packages/compiler-cli/src/ngtsc/annotations/component/test:test        PASSED in 1.3s

//packages/compiler-cli/test/ngtsc:ngtsc（4 つの shard）
Ran 10 of 6720 specs / Ran 13 of 6723 specs / Ran 8 of 6718 specs / Ran 13 of 6723 specs
（合計 44 specs, 0 failures）
//packages/compiler-cli/test/ngtsc:ngtsc                                 PASSED in 2.9s
```

component\_spec.ts の 132 件は、it を `runInEachFileSystem` が 4 つの仮のファイルシステム（[テストを書く章](../ngtsc/19-ngtsc-test-env.md)）で走らせた数です。結合テストは 4 つの shard に分かれ、合計 44 件がフィルタに合いました。

### 直すとしたら

- relativeContextFilePath（3 節の警告）：直す場所は handler.ts 570〜580 行目で、821 行目と同じく `getProjectRelativePath` を使うか、`containingFile` も `this.compilerHost.getCanonicalFileName` に通すことになります。固める spec は、大文字を含むパスに置いた i18n のコンポーネントを emit して `MSG_` の変数名を見る it で、ngtsc\_spec.ts の i18n の it の並び（`env.write` → `env.driveMain` → `env.getContents('test.js')`）に足せます。仮のファイルシステムは大文字と小文字を区別するので、区別しない host を作る工夫が要ります。
- ローカルのコンパイルの encapsulation（2 節）：handler.ts 539 行目と evaluation.ts の `resolveEncapsulationEnumValueLocally` です。同じファイルの定数をたどるか、たどれないときに診断を出すかの判断になります。local\_compilation\_spec.ts に、定数を経由した encapsulation の it は見当たりません（`grep -n "ViewEncapsulation" test/ngtsc/local_compilation_spec.ts` で確かめられます）。

## 聞かれそうな質問

**Q. @Component に jit: true を付けると、AOT のコンパイラは何をしますか？**

handler.ts 515〜518 行目で `JitDeclarationRegistry` に入れ、解析の結果なし（`{}`）を返します。ɵcmp は作られず、デコレーターは実行時の JIT のために残ります（DEMO の「jit: true」）。

**Q. encapsulation に定数を書いても効きますか？**

full と partial では効きます。531〜538 行目の `resolveEnumValue` が定数をたどって列挙の値まで評価するからです。experimental-local では、539 行目が式の文字列だけを見るので `MODE` のような名前は分からず、黙って Emulated になります（DEMO で 3 と 0）。

**Q. providers に @Injectable の無いクラスを書くと、analyze でエラーになりますか？**

なりません。analyze の 603〜609 行目は「ファクトリの要るクラス」を集めるだけで、検査は resolve でします。全部のクラスの register が終わらないと、そのクラスが @Injectable かが分からないからです（第 2 回の DEMO で NG2005）。

**Q. templateUrl のファイルが無いとき、コンポーネントはまったく登録されないのですか？**

登録されます。782〜791 行目が例外を診断に変え、空のテンプレートで analysis を作るからです。毒入り（785 行目）なので型チェックなどは飛ばされ、診断にエラーがあるので書き出しもされません。言語サービスで「使う側」に連鎖のエラーを出さないための作りです（a1cacc5b17d）。

**Q. Shadow DOM の selector の誤りは、なぜ ɵcmp が出ないのに isPoisoned ではないのですか？**

935〜941 行目は診断を足すだけで `isPoisoned` を立てません。毒入りは「後続の型チェックなどを止める印」で、selector の規則の誤りはテンプレートの型チェックを狂わせないからです。それでも analyze の診断にエラーがあるので、TraitCompiler は compile を飛ばします。

## 読み終えて

- detect は `@angular/core` の `Component` を import 元で探し、preanalyze は readResource を持つ host のときだけテンプレートとスタイルを先読みしてキャッシュする
- analyze は `extractDirectiveMetadata` の結果に、encapsulation・changeDetection・animations・providers・imports・テンプレート・スタイル・deferredImports を足していく。ローカルのコンパイルでは評価しない（できない）欄がある
- テンプレートの失敗は空のテンプレートで包み、毒入りにして結果を返す。エラーの診断があるクラスは書き出されない
- ComponentAnalysisData は compiler に渡す meta と、resolve・型チェック・差分ビルドのための欄の 2 層。declarations など 4 つは resolve まで決まらない
- relativeContextFilePath は rootDirs と大文字小文字の扱いが揃っておらず、macOS の記録で i18n の変数名に手元のパスが入った

---

← 前: [spec と issue を読む：移行を固めているもの](../migx/12-migx-tests-issues.md)  
次: [コンポーネントを解決して書き出す：resolve・compileFull・compilePartial・compileLocal](02-anx-component-resolve.md) →
