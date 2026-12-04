[目次](../README.md) › [テンプレートの命令の読み残し：補間・スタイル・制御フロー・要素の命令を行で埋める](README.md) › 第 4 回 / 全 12 回

# スタイルの束縛の残り：静的な値・ホストの束縛・residual

> styling.ts の後半：静的な値を集める collectStylingFromDirectives と collectStylingFromTAttrs、ホストの束縛が来たときにテンプレートの鍵から静的な値を取り上げる getTemplateHeadTStylingKey と setTemplateHeadTStylingKey、テンプレートに束縛が無いときの residual と重複の印、findStylingValue の探し方と、residual があると強いホストの値が負ける不具合。

angular/angular · 読了 約 13 分 · 発展 · [サイトで読む（デモが動きます）](https://angular-deep-dive-cyan.vercel.app/chapter/inx-styling-maps)

---

この章で分かること：テンプレートの `style="…"`、ディレクティブとコンポーネントの `host: {style: …}` の静的な値と、それぞれの `[style.color]` の束縛が 1 つの要素で重なったとき、静的な値をどの束縛が抱え、ホストの束縛が来るたびにどう取り直し、最後に要素へ何が書かれるかです。テンプレートに束縛が無いときの residual（どの束縛も抱えない静的な値）も、記録で順に確かめます。

読む対象は packages/core/src/render3/instructions/styling.ts の後半（`wrapInStaticStylingKey` のホストの側・`getTemplateHeadTStylingKey`・`setTemplateHeadTStylingKey`・`collectStylingFromDirectives`・`collectStylingFromTAttrs`・`findStylingValue` のコメント）と styling/style\_binding\_list.ts の `markDuplicateOfResidualStyling` です。マップの差分（`updateStylingMap`）と TStylingStatic の形は [domr-styling-maps](../domr/12-domr-styling-maps.md)、`findStylingValue` の本体は [domr-styling-apply](../domr/11-domr-styling-apply.md)、優先順位の表は [domr-styling-overview](../domr/09-domr-styling-overview.md) の 4 節で読みました。

1. [1. {{ }} の命令](01-inx-interpolation.md)
2. [2. 属性やプロパティの中の補間](02-inx-value-interpolation.md)
3. [3. スタイルとクラスの命令の入口](03-inx-styling-entry.md)
4. **4. スタイルの束縛の残り**（この章）
5. [5. @if と @switch の命令](05-inx-conditional.md)
6. [6. @for の命令](06-inx-repeater.md)
7. [7. 要素・ng-container・ng-template](07-inx-element-container-template.md)
8. [8. 要素とプロパティの検査](08-inx-element-validation.md)
9. [9. shared.ts と描画の入口](09-inx-shared-render.md)
10. [10. control の命令](10-inx-control.md)
11. [11. リスナーと小さな命令](11-inx-listener-misc.md)
12. [12. spec と issue](12-inx-tests-issues.md)

## 1. 静的な値を集める 2 つの関数

📄 `angular/packages/core/src/render3/instructions/styling.ts` L654–688 （▶ の行: 666–667, 671–672, 674–676, 678, 681, 687）

```ts
654 │ /**
655 │  * Convert `TAttrs` into `TStylingStatic`.
656 │  *
657 │  * @param stylingKey existing `TStylingKey` to update or wrap.
658 │  * @param attrs `TAttributes` to process.
659 │  * @param isClassBased `true` if `class` (`false` if `style`)
660 │  */
661 │ function collectStylingFromTAttrs(
662 │   stylingKey: TStylingKey | undefined,
663 │   attrs: TAttributes | null,
664 │   isClassBased: boolean,
665 │ ): TStylingKey {
666 ▶   const desiredMarker = isClassBased ? AttributeMarker.Classes : AttributeMarker.Styles;
667 ▶   let currentMarker = AttributeMarker.ImplicitAttributes;
668 │   if (attrs !== null) {
669 │     for (let i = 0; i < attrs.length; i++) {
670 │       const item = attrs[i] as number | string;
671 ▶       if (typeof item === 'number') {
672 ▶         currentMarker = item;
673 │       } else {
674 ▶         if (currentMarker === desiredMarker) {
675 ▶           if (!Array.isArray(stylingKey)) {
676 ▶             stylingKey = stylingKey === undefined ? [] : (['', stylingKey] as any);
677 │           }
678 ▶           keyValueArraySet(
679 │             stylingKey as KeyValueArray<any>,
680 │             item,
681 ▶             isClassBased ? true : attrs[++i],
682 │           );
683 │         }
684 │       }
685 │     }
686 │   }
687 ▶   return stylingKey === undefined ? null : stylingKey;
688 │ }
```

`collectStylingFromTAttrs` は TAttributes（`[1, "c"]` や `[2, "color", "blue", "width", "1px"]` のような、印の数と名前・値が並んだ配列。[ivy-tnode](../ivy/04-ivy-tnode.md)）を 1 回なめます。671〜672 行目で数が来たら「いまの区切り」を覚え、674 行目で欲しい区切り（class は 1、style は 2）の中だけを拾います。675〜676 行目で名前だけの鍵を `['', 鍵]` の配列に包み、678 行目の `keyValueArraySet` で名前の順に入れます。同じ名前が後から来たら上書きです。class の値は 681 行目でいつも `true` です。

📄 `angular/packages/core/src/render3/instructions/styling.ts` L614–652 （▶ の行: 628–629, 632–634, 636–638, 641–642, 644–650）

```ts
614 │  * @param hostDirectiveDef `DirectiveDef` for which we want to collect lower priority static
615 │  *        styling. (Or `null` if template styling)
616 │  * @param tData `TData` where the linked list is stored.
617 │  * @param tNode `TNode` for which the styling is being computed.
618 │  * @param stylingKey Existing `TStylingKey` to update or wrap.
619 │  * @param isClassBased `true` if `class` (`false` if `style`)
620 │  */
621 │ function collectStylingFromDirectives(
622 │   hostDirectiveDef: DirectiveDef<any> | null,
623 │   tData: TData,
624 │   tNode: TNode,
625 │   stylingKey: TStylingKey,
626 │   isClassBased: boolean,
627 │ ): TStylingKey {
628 ▶   // We need to loop because there can be directives which have `hostAttrs` but don't have
629 ▶   // `hostBindings` so this loop catches up to the current directive..
630 │   let currentDirective: DirectiveDef<any> | null = null;
631 │   const directiveEnd = tNode.directiveEnd;
632 ▶   let directiveStylingLast = tNode.directiveStylingLast;
633 ▶   if (directiveStylingLast === -1) {
634 ▶     directiveStylingLast = tNode.directiveStart;
635 │   } else {
636 ▶     directiveStylingLast++;
637 ▶   }
638 ▶   while (directiveStylingLast < directiveEnd) {
639 │     currentDirective = tData[directiveStylingLast] as DirectiveDef<any>;
640 │     ngDevMode && assertDefined(currentDirective, 'expected to be defined');
641 ▶     stylingKey = collectStylingFromTAttrs(stylingKey, currentDirective.hostAttrs, isClassBased);
642 ▶     if (currentDirective === hostDirectiveDef) break;
643 │     directiveStylingLast++;
644 ▶   }
645 ▶   if (hostDirectiveDef !== null) {
646 ▶     // we only advance the styling cursor if we are collecting data from host bindings.
647 ▶     // Template executes before host bindings and so if we would update the index,
648 ▶     // host bindings would not get their statics.
649 ▶     tNode.directiveStylingLast = directiveStylingLast;
650 ▶   }
651 │   return stylingKey;
652 │ }
```

1. **632〜637 行目：どこから集めるか**

   `tNode.directiveStylingLast` は「静的な値をもう誰かに渡し終えた最後のディレクティブ」の番号です。-1 なら要素の最初のディレクティブ（`directiveStart`）から、そうでなければその次から集めます。
2. **638〜644 行目：自分のところまで**

   ディレクティブの `hostAttrs` を順に重ね、642 行目で自分（`hostDirectiveDef`）に来たら止まります。テンプレートの命令は `null` を渡すので、最後のディレクティブまで全部集めます。
3. **645〜650 行目：カーソルを進めるのはホストの束縛のときだけ**

   テンプレートの命令はホストの束縛より先に走るので、ここで進めてしまうとホストの束縛が自分の静的な値を取れなくなる、とコメントが書いています。

デモの「テンプレート・ディレクティブ・コンポーネント」の初回では、最初のテンプレートの命令（29 番）が `collectStylingFromDirectives(null, …)` でコンポーネントの `color: blue; width: 1px` とディレクティブの `color: green; padding: 2px` を集め、その上にテンプレートの `color: red; margin: 3px` を重ねて、`["", "color", "color", "red", "margin", "3px", "padding", "2px", "width", "1px"]` を名前の箱に入れます。テンプレートの命令は、後からホストの束縛が来るかを知らないので、いったん全部を抱えます（コメントは 538〜541 行目）。

## 2. ホストの束縛が来たら、テンプレートから取り上げる

📄 `angular/packages/core/src/render3/instructions/styling.ts` L427–449 （▶ の行: 428–434, 440–441, 448–449）

```ts
427 │   } else {
428 ▶     // We are in host binding node and there was no binding instruction in template node.
429 ▶     // This means that we need to compute the residual.
430 ▶     const directiveStylingLast = tNode.directiveStylingLast;
431 ▶     const isFirstStylingInstructionInHostBinding =
432 ▶       directiveStylingLast === -1 || tData[directiveStylingLast] !== hostDirectiveDef;
433 ▶     if (isFirstStylingInstructionInHostBinding) {
434 ▶       stylingKey = collectStylingFromDirectives(
435 │         hostDirectiveDef,
436 │         tData,
437 │         tNode,
438 │         stylingKey,
439 │         isClassBased,
440 ▶       );
441 ▶       if (residual === null) {
442 │         // - If `null` than either:
443 │         //    - Template styling instruction already ran and it has consumed the static
444 │         //      styling into its `TStylingKey` and so there is no need to update residual. Instead
445 │         //      we need to update the `TStylingKey` associated with the first template node
446 │         //      instruction. OR
447 │         //    - Some other styling instruction ran and determined that there are no residuals
448 ▶         let templateStylingKey = getTemplateHeadTStylingKey(tData, tNode, isClassBased);
449 ▶         if (templateStylingKey !== undefined && Array.isArray(templateStylingKey)) {
```

📄 `angular/packages/core/src/render3/instructions/styling.ts` L450–481 （▶ の行: 453, 457, 460, 465, 467, 473–474, 477–478, 480）

```ts
450 │           // Only recompute if `templateStylingKey` had static values. (If no static value found
451 │           // then there is nothing to do since this operation can only produce less static keys, not
452 │           // more.)
453 ▶           templateStylingKey = collectStylingFromDirectives(
454 │             null,
455 │             tData,
456 │             tNode,
457 ▶             templateStylingKey[1] /* unwrap previous statics */,
458 │             isClassBased,
459 │           );
460 ▶           templateStylingKey = collectStylingFromTAttrs(
461 │             templateStylingKey,
462 │             tNode.attrs,
463 │             isClassBased,
464 │           );
465 ▶           setTemplateHeadTStylingKey(tData, tNode, isClassBased, templateStylingKey);
466 │         }
467 ▶       } else {
468 │         // We only need to recompute residual if it is not `null`.
469 │         // - If existing residual (implies there was no template styling). This means that some of
470 │         //   the statics may have moved from the residual to the `stylingKey` and so we have to
471 │         //   recompute.
472 │         // - If `undefined` this is the first time we are running.
473 ▶         residual = collectResidual(tData, tNode, isClassBased);
474 ▶       }
475 │     }
476 │   }
477 ▶   if (residual !== undefined) {
478 ▶     isClassBased ? (tNode.residualClasses = residual) : (tNode.residualStyles = residual);
479 │   }
480 ▶   return stylingKey;
481 │ }
```

1. **430〜433 行目：このディレクティブの最初のスタイルの命令か**

   `tData[directiveStylingLast]` が自分の定義でなければ「最初」です。同じディレクティブの 2 つ目の命令は静的な値を集め直しません。
2. **434〜440 行目：自分の分を集める**

   前の 1 節の関数で、まだ誰にも渡っていないディレクティブから自分までの `hostAttrs` を自分の鍵に包みます。ここでカーソルが自分まで進みます（649 行目）。
3. **448〜465 行目：テンプレートの鍵を作り直す**

   テンプレートの束縛がある（residual が null）なら、`getTemplateHeadTStylingKey` でテンプレートの先頭の鍵を取り、457 行目で包みをはがして名前だけにし、カーソルより後ろのディレクティブとテンプレートの属性からもう一度集めて、465 行目で書き戻します。449 行目の条件のとおり、もともと静的な値を持っていなかった鍵は作り直しません。
4. **467〜474 行目：テンプレートに束縛が無ければ residual**

   3 節で読みます。

📄 `angular/packages/core/src/render3/instructions/styling.ts` L483–507 （▶ の行: 486–489, 501–502, 506）

```ts
483 │ /**
484 │  * Retrieve the `TStylingKey` for the template styling instruction.
485 │  *
486 ▶  * This is needed since `hostBinding` styling instructions are inserted after the template
487 ▶  * instruction. While the template instruction needs to update the residual in `TNode` the
488 ▶  * `hostBinding` instructions need to update the `TStylingKey` of the template instruction because
489 ▶  * the template instruction is downstream from the `hostBindings` instructions.
490 │  *
491 │  * @param tData `TData` where the linked list is stored.
492 │  * @param tNode `TNode` for which the styling is being computed.
493 │  * @param isClassBased `true` if `class` (`false` if `style`)
494 │  * @return `TStylingKey` if found or `undefined` if not found.
495 │  */
496 │ function getTemplateHeadTStylingKey(
497 │   tData: TData,
498 │   tNode: TNode,
499 │   isClassBased: boolean,
500 │ ): TStylingKey | undefined {
501 ▶   const bindings = isClassBased ? tNode.classBindings : tNode.styleBindings;
502 ▶   if (getTStylingRangeNext(bindings) === 0) {
503 │     // There does not seem to be a styling instruction in the `template`.
504 │     return undefined;
505 │   }
506 ▶   return tData[getTStylingRangePrev(bindings)] as TStylingKey;
507 │ }
```

📄 `angular/packages/core/src/render3/instructions/styling.ts` L516–554 （▶ の行: 517–518, 522, 526–527, 535, 538, 541, 545–546, 552–553）

````ts
516 │  * If we have a template styling instruction and a new `hostBindings` styling instruction is
517 ▶  * executed it means that it may need to steal static fields from the template instruction. This
518 ▶  * method allows us to update the first template instruction `TStylingKey` with a new value.
519 │  *
520 │  * Assume:
521 │  * ```angular-ts
522 ▶  * <div my-dir style="color: red" [style.color]="tmplExp"></div>
523 │  *
524 │  * @Directive({
525 │  *   host: {
526 ▶  *     'style': 'width: 100px',
527 ▶  *     '[style.color]': 'dirExp',
528 │  *   }
529 │  * })
530 │  * class MyDir {}
531 │  * ```
532 │  *
533 │  * when `[style.color]="tmplExp"` executes it creates this data structure.
534 │  * ```ts
535 ▶  *  ['', 'color', 'color', 'red', 'width', '100px'],
536 │  * ```
537 │  *
538 ▶  * The reason for this is that the template instruction does not know if there are styling
539 │  * instructions and must assume that there are none and must collect all of the static styling.
540 │  * (both
541 ▶  * `color' and 'width`)
542 │  *
543 │  * When `'[style.color]': 'dirExp',` executes we need to insert a new data into the linked list.
544 │  * ```ts
545 ▶  *  ['', 'color', 'width', '100px'],  // newly inserted
546 ▶  *  ['', 'color', 'color', 'red', 'width', '100px'], // this is wrong
547 │  * ```
548 │  *
549 │  * Notice that the template statics is now wrong as it incorrectly contains `width` so we need to
550 │  * update it like so:
551 │  * ```ts
552 ▶  *  ['', 'color', 'width', '100px'],
553 ▶  *  ['', 'color', 'color', 'red'],    // UPDATE
554 │  * ```
````

📄 `angular/packages/core/src/render3/instructions/styling.ts` L556–575 （▶ の行: 567, 574）

```ts
556 │  * @param tData `TData` where the linked list is stored.
557 │  * @param tNode `TNode` for which the styling is being computed.
558 │  * @param isClassBased `true` if `class` (`false` if `style`)
559 │  * @param tStylingKey New `TStylingKey` which is replacing the old one.
560 │  */
561 │ function setTemplateHeadTStylingKey(
562 │   tData: TData,
563 │   tNode: TNode,
564 │   isClassBased: boolean,
565 │   tStylingKey: TStylingKey,
566 │ ): void {
567 ▶   const bindings = isClassBased ? tNode.classBindings : tNode.styleBindings;
568 │   ngDevMode &&
569 │     assertNotEqual(
570 │       getTStylingRangeNext(bindings),
571 │       0,
572 │       'Expecting to have at least one template styling binding.',
573 │     );
574 ▶   tData[getTStylingRangePrev(bindings)] = tStylingKey;
575 │ }
```

502 行目の `getTStylingRangeNext(bindings) === 0` は「テンプレートの束縛が 1 つも無い」の印です。テンプレートの部分の先頭は `tNode.styleBindings` の prev が指すので（506 行目・574 行目）、そこを読み書きします。コメントの例（522〜553 行目）をそのままデモの「コメントの例」にしました。記録では、テンプレートの 30 番の鍵が `["", "color", "color", "red", "width", "100px"]` から `["", "color", "color", "red"]` に書き換わり、`width: 100px` はディレクティブの 42 番の鍵 `["", "color", "width", "100px"]` に移ります。「テンプレート・ディレクティブ・コンポーネント」ではこれが 2 回起き、最後は 3 つの束縛がそれぞれ自分の段の静的な値だけを持ちます。

| 番号（弱い → 強い） | 束縛 | 初回の終わりの名前の箱 |
| --- | --- | --- |
| 42 | コンポーネント Ch4Cmp の `[style.color]` | `["", "color", "color", "blue", "width", "1px"]` |
| 44 | ディレクティブ Ch4Dir の `[style.color]` | `["", "color", "color", "green", "padding", "2px"]` |
| 29 | テンプレートの `[style.color]` | `["", "color", "color", "red", "margin", "3px"]` |

この「静的な値は、それを書いたディレクティブと同じ段に置く」形は、2020-01-26 の ee8b8f52aa6（Miško Hevery「Change static priority resolution to be same level as directive it belongs to」）で入りました。

## 3. テンプレートに束縛が無いとき：residual

📄 `angular/packages/core/src/render3/instructions/styling.ts` L577–586 （▶ の行: 578, 580–581）

```ts
577 │ /**
578 ▶  * Collect all static values after the current `TNode.directiveStylingLast` index.
579 │  *
580 ▶  * Collect the remaining styling information which has not yet been collected by an existing
581 ▶  * styling instruction.
582 │  *
583 │  * @param tData `TData` where the `DirectiveDefs` are stored.
584 │  * @param tNode `TNode` which contains the directive range.
585 │  * @param isClassBased `true` if `class` (`false` if `style`)
586 │  */
```

テンプレートに `[style…]` が 1 つも無いと、テンプレートの属性の静的な値を抱える束縛がいません。そこでホストの束縛が走るたびに、自分より後ろのディレクティブとテンプレートの属性の静的な値を集めて `tNode.residualStyles`（class なら `residualClasses`）に置きます（`collectResidual`、styling.ts:587〜607、[domr-styling-maps](../domr/12-domr-styling-maps.md) の 7 節）。そのループの頭のコメント（styling.ts:600〜601）は「`1 + tNode.directiveStart` を足す」と書きますが、コード（styling.ts:602）は `1 + tNode.directiveStylingLast` です。2020-01 の ee8b8f52aa6 のときの書き方のまま残っています。

📄 `angular/packages/core/src/render3/styling/style_binding_list.ts` L302–331 （▶ の行: 303, 318–319, 323–326, 329）

```ts
302 │ 
303 ▶ /**
304 │  * Look into the residual styling to see if the current `tStylingKey` is duplicate of residual.
305 │  *
306 │  * @param tNode `TNode` where the residual is stored.
307 │  * @param tStylingKey `TStylingKey` to store.
308 │  * @param tData `TData` associated with the current `LView`.
309 │  * @param index location of where `tStyleValue` should be stored (and linked into list.)
310 │  * @param isClassBinding True if the associated `tStylingKey` as a `class` styling.
311 │  *                       `tNode.classBindings` should be used (or `tNode.styleBindings` otherwise.)
312 │  */
313 │ function markDuplicateOfResidualStyling(
314 │   tNode: TNode,
315 │   tStylingKey: TStylingKey,
316 │   tData: TData,
317 │   index: number,
318 ▶   isClassBinding: boolean,
319 ▶ ) {
320 │   const residual = isClassBinding ? tNode.residualClasses : tNode.residualStyles;
321 │   if (
322 │     residual != null /* or undefined */ &&
323 ▶     typeof tStylingKey == 'string' &&
324 ▶     keyValueArrayIndexOf(residual, tStylingKey) >= 0
325 ▶   ) {
326 ▶     // We have duplicate in the residual so mark ourselves as duplicate.
327 │     tData[index + 1] = setTStylingRangeNextDuplicate(tData[index + 1] as TStylingRange);
328 │   }
329 ▶ }
330 │ 
331 │ /**
```

residual に同じ名前があると、323〜329 行目でその束縛に「後ろに重複」の印を付けます。後ろ（強い側）に束縛は無くても、residual の静的な値のほうが強いからです。デモの「residual と同じ名前のホストの束縛」では、ディレクティブの `[style.width.px]` が 50 → 60 → undefined と変わっても、毎回 `findStylingValue(…, tNode, …, 0)` が residual の `"9px"` を返し、`applyStyling` は 1 回も呼ばれません。`findStylingValue` は index 0 でループに入らず、styling.ts:992〜998（[domr-styling-apply](../domr/11-domr-styling-apply.md) の 4 節）で residual を読むだけです。

## 4. 書くときの決まり方

📄 `angular/packages/core/src/render3/instructions/styling.ts` L863–880 （▶ の行: 867–870）

```ts
863 │ 
864 │ /**
865 │  * Update a simple (property name) styling.
866 │  *
867 ▶  * This function takes `prop` and updates the DOM to that value. The function takes the binding
868 ▶  * value as well as binding priority into consideration to determine which value should be written
869 ▶  * to DOM. (For example it may be determined that there is a higher priority overwrite which blocks
870 ▶  * the DOM write, or if the value goes to `undefined` a lower priority overwrite may be consulted.)
871 │  *
872 │  * @param tView Associated `TView.data` contains the linked list of binding priorities.
873 │  * @param tNode `TNode` where the binding is located.
874 │  * @param lView `LView` contains the values associated with other styling binding at this `TNode`.
875 │  * @param renderer Renderer to use if any updates.
876 │  * @param prop Either style property name or a class name.
877 │  * @param value Either style value for `prop` or `true`/`false` if `prop` is class.
878 │  * @param isClassBased `true` if `class` (`false` if `style`)
879 │  * @param bindingIndex Binding index of the binding.
880 │  */
```

📄 `angular/packages/core/src/render3/instructions/styling.ts` L916–955 （▶ の行: 920–921, 923–924, 927–928, 930, 933–937, 951, 955）

```ts
916 │  * Search for styling value with higher priority which is overwriting current value, or a
917 │  * value of lower priority to which we should fall back if the value is `undefined`.
918 │  *
919 │  * When value is being applied at a location, related values need to be consulted.
920 ▶  * - If there is a higher priority binding, we should be using that one instead.
921 ▶  *   For example `<div  [style]="{color:exp1}" [style.color]="exp2">` change to `exp1`
922 │  *   requires that we check `exp2` to see if it is set to value other than `undefined`.
923 ▶  * - If there is a lower priority binding and we are changing to `undefined`
924 ▶  *   For example `<div  [style]="{color:exp1}" [style.color]="exp2">` change to `exp2` to
925 │  *   `undefined` requires that we check `exp1` (and static values) and use that as new value.
926 │  *
927 ▶  * NOTE: The styling stores two values.
928 ▶  * 1. The raw value which came from the application is stored at `index + 0` location. (This value
929 │  *    is used for dirty checking).
930 ▶  * 2. The normalized value is stored at `index + 1`.
931 │  *
932 │  * @param tData `TData` used for traversing the priority.
933 ▶  * @param tNode `TNode` to use for resolving static styling. Also controls search direction.
934 ▶  *   - `TNode` search next and quit as soon as `isStylingValuePresent(value)` is true.
935 ▶  *      If no value found consult `tNode.residualStyle`/`tNode.residualClass` for default value.
936 ▶  *   - `null` search prev and go all the way to end. Return last value where
937 ▶  *     `isStylingValuePresent(value)` is true.
938 │  * @param lView `LView` used for retrieving the actual values.
939 │  * @param prop Property which we are interested in.
940 │  * @param index Starting index in the linked list of styling bindings where the search should start.
941 │  * @param isClassBased `true` if `class` (`false` if `style`)
942 │  */
943 │ function findStylingValue(
944 │   tData: TData,
945 │   tNode: TNode | null,
946 │   lView: LView,
947 │   prop: string,
948 │   index: number,
949 │   isClassBased: boolean,
950 │ ): any {
951 ▶   // `TNode` to use for resolving static styling. Also controls search direction.
952 │   //   - `TNode` search next and quit as soon as `isStylingValuePresent(value)` is true.
953 │   //      If no value found consult `tNode.residualStyle`/`tNode.residualClass` for default value.
954 │   //   - `null` search prev and go all the way to end. Return last value where
955 ▶   //     `isStylingValuePresent(value)` is true.
```

928〜930 行目のとおり、上下を探すときに読むのは `lView[i + 1]` の「直した値」です。向きは `tNode` を渡すか `null` を渡すかで決まります。ただし 934〜937 行目（と 951〜955 行目の同じ文）の止まり方は、コードと逆です。コメントは「tNode を渡すと値が見つかったらすぐ止まる、null なら端まで進んで最後の値を返す」と書きますが、コード（styling.ts:983〜988、[domr-styling-apply](../domr/11-domr-styling-apply.md) の 4 節）は `null`（弱い側）のときだけ最初の値ですぐ返し、`tNode`（強い側）のときは端まで進んで最後に見つけた値、つまりいちばん強い値を残します。名前の箱が静的な値を包んでいれば、その束縛の値が undefined でも静的な値が見つかります（styling.ts:980〜982）。デモの「テンプレート・ディレクティブ・コンポーネント」の color を、記録の順に並べます。

1. **テンプレートを undefined：テンプレート自身の静的な red**

   29 番の `findStylingValue(…, null, …, 29)` は 29 番の鍵に包まれた `color: red` を最初に見つけて `"red"` を書きます。ディレクティブやコンポーネントの束縛は見に行きません。
2. **ディレクティブを orange：書かれない**

   44 番は「後ろに重複」なので強い側（29 番）を探し、テンプレートの静的な `"red"` を見つけて止まります。**テンプレートの静的な値は、ディレクティブのホストの束縛より強い**ことが、この 1 回で分かります。
3. **コンポーネントを purple：書かれない**

   42 番は強い側の 44 番から探し、44 番の orange をいったん覚えますが、止まらずに 29 番まで進み、最後に見つけたテンプレートの静的な red を返します。値があるので書きません。
4. **テンプレートを black：テンプレートの束縛が勝つ**

   29 番はリストの末尾（next 0）なので上を探さず、そのまま `"black"` を書きます。

並べると、強いほうから「テンプレートの束縛 → テンプレートの静的な値 → ディレクティブの束縛 → ディレクティブの静的な値 → コンポーネントの束縛 → コンポーネントの静的な値」です。class でも同じで、デモの「class：静的・\[class\]・ホストの \[class.a\]」では、ホストの `[class.a]` を false にしてもテンプレートの静的な `class="a"` が勝って消えません。

## 5. residual があると、強いホストの値が負ける

3 節の residual と 4 節の「強い側へ端まで進む」が重なると、優先順位どおりにならない場合があります。要素に、2 つのディレクティブ A・B（B が後ろなので強い）が同じ `[style.color]` をホストで束縛し、テンプレートには束縛が無く、関係の無い静的な値 `style="width: 9px"` だけがある形です。

1. **初回：B の blue**

   A（41 番）が red、B（43 番）が blue を書き、DOM は blue です。residual は `["width", "9px"]` です。
2. **弱い A を green にすると、green になる**

   41 番は「後ろに重複」なので `findStylingValue(…, tNode, …, 43)` で強い側を探します。ループは 43 番で blue を見つけますが、そのあと styling.ts:995〜998 が residual を読み、`value = keyValueArrayGet(residual, "color")` で **undefined を上書き**します。residual に color が無いので、見つけた blue が消え、関数は undefined を返し、41 番は green を書きます。B の blue のほうが強いのに、DOM は green です。
3. **静的な値が無ければ起きない**

   同じ 2 つのディレクティブで `style="width: 9px"` を外すと residual は null で、styling.ts:996 の条件に入らず、`findStylingValue` は blue を返して 41 番は何も書きません（デモの「2 つのディレクティブ（静的な値なし）」）。

styling.ts:997 の代入は 2020-01-26 の ee8b8f52aa6 からこの形で、8576f161ae4 と main（74961c66242）で同じです。class の側（`residualClasses`）も同じ行を通ります。作業木で再現の spec を書くと落ち、この行を「residual が値を持つときだけ置き換える」に変えると通りました（テストの節）。

## 6. デモ：重なったときの最終の値と決まり方

> **🧪 記録：@angular/core 22.2.7 の dev ビルドで、静的な値の集め方と優先順位のリストを書き出す**
>
> 手元の記録のスクリプト rec-ch4.mjs は、7 つのコンポーネント（とホストの束縛を持つディレクティブ・コンポーネント）を dev ビルドし、静的な値を集める関数・`insertTStylingBinding`・`updateStyling`・`findStylingValue`・`applyStyling` を包みました。各操作の後に、`insertTStylingBinding` で覚えておいた要素の TData と LView を、prev が 0 の束縛から next をたどって並べ、名前の箱・生の値・直した値・重複の印と residual を書き出しています。値は `ng.getComponent`・`ng.getDirectives`（開発モードの道具）で取ったインスタンスの signal を変えて動かしました。呼び出しの行に「→」が無いものは undefined を返しています。
>
> ▶ [このデモはサイトで動かせます](https://angular-deep-dive-cyan.vercel.app/chapter/inx-styling-maps)

- 「テンプレート・ディレクティブ・コンポーネント」の初回の DOM は `color: black; width: 1px; padding: 2px; margin: 3px` です。静的な値は作成のときに 1 回だけ書かれ（[domr-styling-overview](../domr/09-domr-styling-overview.md) の 3 節）、更新の命令は color だけを書きます。
- ホストの束縛は「コンポーネント（42 番）→ ディレクティブ（44 番）」の順に走ります。コンポーネントは要素の最初のディレクティブだからです。リストでもこの順に弱い側に並びます。
- 「テンプレートに束縛なし（residual）」では、ディレクティブの静的な `width: 5px` はディレクティブの鍵に、テンプレートの `width: 9px` は residual に入り、DOM は 9px です。

📄 `記録のスクリプト rec-ch4.mjs`

```js
// 第 4 回の記録：テンプレート・ディレクティブ・コンポーネントのホスト・静的な値が重なるとき、
// 静的な値をどの束縛が抱え、優先順位のリストがどう並び、最後に何が書かれるか
import {build, patch, run, templateOf} from './lib.mjs';
import {traceText, splitPasses, writeData} from './emit.mjs';

const names = [
  'ɵɵstyleProp', 'ɵɵclassProp', 'ɵɵstyleMap', 'ɵɵclassMap',
  'stylingFirstUpdatePass', 'wrapInStaticStylingKey', 'collectStylingFromDirectives', 'collectStylingFromTAttrs',
  'collectResidual', 'getTemplateHeadTStylingKey', 'setTemplateHeadTStylingKey', 'insertTStylingBinding',
  'markDuplicateOfResidualStyling', 'updateStyling', 'updateStylingMap', 'findStylingValue', 'applyStyling',
  'getLView', 'detectChangesInternal', 'checkNoChangesInternal',
];
const U = '@@undefined';
const COMPS = [
  ['Ch4All', 'テンプレート・ディレクティブ・コンポーネント', [
    ['テンプレートを undefined', 'inst', 'tc', U],
    ['ディレクティブのホストを orange', 'dir', 'dc', 'orange'],
    ['コンポーネントのホストを purple', 'cmp', 'hc', 'purple'],
    ['ディレクティブを undefined', 'dir', 'dc', U],
    ['コンポーネントを undefined', 'cmp', 'hc', U],
    ['テンプレートを black', 'inst', 'tc', 'black'],
  ]],
  ['Ch4Res', 'テンプレートに束縛なし（residual）', [
    ['ディレクティブの height を 8', 'dir', 'h', 8],
    ['height を undefined', 'dir', 'h', U],
  ]],
  ['Ch4ResW', 'residual と同じ名前のホストの束縛', [
    ['ホストの width を 60', 'dir', 'w', 60],
    ['ホストの width を undefined', 'dir', 'w', U],
  ]],
  ['Ch4TwoRes', '2 つのディレクティブ + 無関係な静的な値', [
    ['弱い A を green', 'dirA', 'a', 'green'],
    ['強い B を orange', 'dirB', 'b', 'orange'],
    ['弱い A を purple', 'dirA', 'a', 'purple'],
  ]],
  ['Ch4Two', '2 つのディレクティブ（静的な値なし）', [
    ['弱い A を green', 'dirA', 'a', 'green'],
    ['強い B を orange', 'dirB', 'b', 'orange'],
    ['弱い A を purple', 'dirA', 'a', 'purple'],
  ]],
  ['Ch4Doc', 'コメントの例（setTemplateHeadTStylingKey）', [
    ['テンプレートを undefined', 'inst', 't', U],
    ['ディレクティブを undefined', 'dir', 'd', U],
    ['テンプレートを black', 'inst', 't', 'black'],
  ]],
  ['Ch4Cls', 'class：静的・[class]・ホストの [class.a]', [
    ['ホストの a を false', 'dir', 'x', false],
    ["[class] を 'a m'", 'inst', 'm', 'a m'],
    ['[class] を null', 'inst', 'm', null],
    ['ホストの a を undefined', 'dir', 'x', U],
  ]],
];
const js0 = build();
const js = patch(js0, names);
const out = await run(js, async (page) => {
  await page.evaluate(() => {
    const dec = (r) => typeof r === 'number'
      ? `prev ${(r >> 17) & 0x7fff} / next ${(r & 0x1fffc) >> 2}${r & 2 ? ' / 前に重複' : ''}${r & 1 ? ' / 後ろに重複' : ''}`
      : __fmt(r);
    globalThis.__last = {};
    globalThis.__nodes = [];
    globalThis.__silent = new Set(['getLView']);
    globalThis.__post = {
      getLView: (a, r) => { __last.lView = r; },
      insertTStylingBinding: (a) => {
        const [tData, tNode, , index, isHost, isClass] = a;
        let n = __nodes.find((x) => x.tNode === tNode && x.isClass === isClass);
        if (!n) __nodes.push(n = {tNode, tData, lView: __last.lView, isClass, idx: []});
        n.idx.push({index, isHost});
        return `tNode.${isClass ? 'classBindings' : 'styleBindings'} = ${dec(tNode[isClass ? 'classBindings' : 'styleBindings'])}`;
      },
      setTemplateHeadTStylingKey: (a) => `テンプレートの先頭の名前の箱を ${__fmt(a[3])} に書き換え`,
      collectResidual: (a, r) => `→ tNode.${a[2] ? 'residualClasses' : 'residualStyles'} の元 = ${__fmt(r)}`,
    };
    // 優先順位のリストを、弱い側（prev が 0）から強い側へたどって並べる
    globalThis.__dumpLists = () => {
      const out = [];
      for (const n of __nodes) {
        const {tData, lView, tNode, isClass} = n;
        const all = n.idx.map((x) => x.index);
        let head = all.find((i) => ((tData[i + 1] >> 17) & 0x7fff) === 0);
        out.push(`${isClass ? 'class' : 'style'} のリスト（弱い → 強い）`);
        const seen = new Set();
        for (let i = head; i && !seen.has(i); i = (tData[i + 1] & 0x1fffc) >> 2) {
          seen.add(i);
          const who = n.idx.find((x) => x.index === i).isHost ? 'ホスト' : 'テンプレート';
          out.push(`  ${i}（${who}） 名前=${__fmt(tData[i])}  生=${__fmt(lView[i])}  直した=${__fmt(lView[i + 1])}  ${dec(tData[i + 1])}`);
        }
        const res = isClass ? tNode.residualClasses : tNode.residualStyles;
        out.push(`  residual（どの束縛も抱えていない静的な値）= ${__fmt(res)}`);
      }
      return out.join('\n');
    };
    Object.assign(__fmtArgs, {
      stylingFirstUpdatePass: (a) => ['tView', __fmt(a[1]), String(a[2]), String(a[3])],
      wrapInStaticStylingKey: (a) => ['tData', 'tNode', __fmt(a[2]), String(a[3])],
      collectStylingFromDirectives: (a) => [a[0] ? 'def ' + (a[0].type?.name ?? '?') : 'null', 'tData', 'tNode', __fmt(a[3]), String(a[4])],
      collectStylingFromTAttrs: (a) => [__fmt(a[0]), __fmt(a[1]), String(a[2])],
      collectResidual: (a) => ['tData', 'tNode', String(a[2])],
      getTemplateHeadTStylingKey: (a) => ['tData', 'tNode', String(a[2])],
      setTemplateHeadTStylingKey: (a) => ['tData', 'tNode', String(a[2]), __fmt(a[3])],
      insertTStylingBinding: (a) => ['tData', 'tNode', __fmt(a[2]), String(a[3]), 'isHost=' + a[4], String(a[5])],
      markDuplicateOfResidualStyling: (a) => ['tNode', __fmt(a[1]), 'tData', String(a[3]), String(a[4])],
      updateStyling: (a) => ['tView', 'tNode', 'lView', 'renderer', __fmt(a[4]), __fmt(a[5]), String(a[6]), String(a[7])],
      updateStylingMap: (a) => ['tView', 'tNode', 'lView', 'renderer', __fmt(a[4]), __fmt(a[5]), String(a[6]), String(a[7])],
      findStylingValue: (a) => ['tData', a[1] ? 'tNode' : 'null', 'lView', __fmt(a[3]), String(a[4]), String(a[5])],
      applyStyling: (a) => ['renderer', String(a[1]), __fmt(a[2]), __fmt(a[3]), __fmt(a[4])],
      detectChangesInternal: () => ['lView'],
      checkNoChangesInternal: () => ['lView'],
    });
  });
  const res = [];
  for (const [comp, label, steps0] of COMPS) {
    const steps = await page.evaluate((comp, steps0, U) => {
      const d = window.__demo;
      const steps = [];
      let m;
      __nodes.length = 0;
      const html = () => m.host.innerHTML.replace(/ _ng\w+-\w+-c\d+=""/g, '').replace(/<!--[^>]*-->/g, '');
      const take = (label, f) => {
        __log.length = 0; __on = true;
        try { f(); } finally { __on = false; }
        steps.push({label, calls: __log.slice(), dom: html(), lists: __dumpLists()});
      };
      take('初回（作成と最初の更新）', () => { m = d.mount(comp); d.appRef.tick(); });
      const el = m.host.firstElementChild;
      const dirs = ng.getDirectives(el);
      const targets = {inst: m.ref.instance, cmp: ng.getComponent(el), dir: dirs[0], dirA: dirs[0], dirB: dirs[1]};
      for (const [l, t, p, v] of steps0) take(l, () => { targets[t][p].set(v === U ? undefined : v); d.appRef.tick(); });
      m.ref.destroy();
      return steps;
    }, comp, steps0, U);
    res.push({comp, label, template: templateOf(js0, comp), steps});
  }
  return {res};
});
const unesc = (s) => s.replace(/\\u0275/g, 'ɵ');
const hostFns = {};
for (const n of ['Ch4Dir', 'Ch4Cmp', 'Ch4ResDir', 'Ch4ResWDir', 'Ch4MyDir', 'Ch4ClsDir', 'Ch4ADir', 'Ch4BDir']) {
  const m = js0.match(new RegExp(`(?:hostAttrs: (\\[[^\\n]*?\\]), )?hostVars: (\\d+), hostBindings: function ${n}_HostBindings\\(rf, ctx\\) \\{[\\s\\S]*?\\n {2}\\}`));
  if (m) hostFns[n] = unesc(`// ${n} の hostAttrs: ${m[1] ?? 'なし'}（hostVars: ${m[2]}）\n` + m[0].replace(/^[\s\S]*?hostBindings: /, ''));
}
const hostOf = {Ch4All: ['Ch4Cmp', 'Ch4Dir'], Ch4Res: ['Ch4ResDir'], Ch4ResW: ['Ch4ResWDir'], Ch4TwoRes: ['Ch4ADir', 'Ch4BDir'], Ch4Two: ['Ch4ADir', 'Ch4BDir'], Ch4Doc: ['Ch4MyDir'], Ch4Cls: ['Ch4ClsDir']};
for (const r of out.res) {
  console.log('==', r.comp, r.label);
  console.log(r.template);
  for (const h of hostOf[r.comp]) console.log(hostFns[h] ?? 'NO HOST ' + h);
  for (const s of r.steps) {
    console.log('--', s.label, '| DOM:', s.dom);
    console.log(traceText(splitPasses(s.calls).first).replace(/^/gm, '  '));
    console.log(s.lists.replace(/^/gm, '  # '));
  }
}
const SCENES = [];
for (const r of out.res) {
  r.steps.forEach((s, i) => {
    const {first, check} = splitPasses(s.calls);
    const blocks = [];
    if (i === 0) blocks.push({title: 'コンパイラが書いた関数（dev ビルドの main.js から）', text: [r.template, ...hostOf[r.comp].map((h) => hostFns[h])].join('\n\n')});
    blocks.push({title: '検査の後の優先順位のリスト（記録のスクリプトが TData と LView をたどって並べた）', text: s.lists});
    blocks.push({title: '1 回目の検査で呼ばれたスタイルの関数（字下げ = 呼び出しの深さ）', text: traceText(first) || '（呼ばれない）'});
    if (check.length) blocks.push({title: '開発モードの 2 回目の検査（checkNoChanges）', text: traceText(check)});
    SCENES.push({
      group: r.label,
      key: r.comp + '-' + i,
      label: s.label,
      metrics: [
        {label: 'DOM への書き込み（applyStyling）', value: first.filter((c) => c.fn === 'applyStyling').map((c) => c.args.slice(3).join(' = ')).join(' / ') || 'なし'},
        {label: '上下を探した回数（findStylingValue）', value: `${first.filter((c) => c.fn === 'findStylingValue').length} 回`},
        {label: '書いた後の要素', value: s.dom},
      ],
      blocks,
    });
  });
}
writeData('inx-styling-maps', '第 4 回の記録（手元の記録のスクリプト rec-ch4.mjs を @angular/core 22.2.7 の dev ビルドと headless Chrome で走らせた出力）', {SCENES}, {RECORD_SCRIPT: './rec-ch4.mjs'});

```

## テストと直し方

- 静的な値の抱え方は packages/core/test/render3/instructions/styling\_spec.ts の `describe('static')`（:226）が固めます。`describe('directives only')` の `it('should update residual on second directive')`（:252）が residual の作り直しを、`describe('template and directives')` の `it('should combine property and map')`（:295）と `it('should read value from residual')`（:357）が、鍵の中身（`expectTStylingKeys`）と最後のスタイルを比べます。
- acceptance/styling\_spec.ts の `it('should prioritize directive static bindings over components')`（:3561）と `it('should prioritize host bindings for templates first, then directives and finally components')`（:3492）が、段の順を DOM で確かめます。

📄 `ターミナル（8576f161ae4 の作業木で実行）`

```
git -C ../angular-fix worktree add <作業木> 8576f161ae4
cd <作業木> && pnpm install --frozen-lockfile --offline
pnpm bazel test //packages/core/test/render3:render3 \
  --nocache_test_results --test_output=all \
  "--test_arg=--filter=^(styling|TNode styling linked list) "
pnpm bazel test //packages/core/test/acceptance:acceptance \
  --nocache_test_results --test_output=all "--test_arg=--filter=^styling "
```

📄 `出力（抜粋）`

```
//packages/core/test/render3:render3
Ran 37 of 574 specs
37 specs, 0 failures
//packages/core/test/acceptance:acceptance
Ran 117 of 2693 specs
117 specs, 0 failures
（2026-12-05 に実行。どちらも PASSED）
```

1. **コメントを直すなら**

   styling.ts:600〜601 の「`1 + tNode.directiveStart`」を、styling.ts:602 のコードに合わせて「`1 + tNode.directiveStylingLast`（最後に静的な値を受け取ったディレクティブの次）」にします。動きは変わりません。
2. **5 節を直すなら：findStylingValue の residual の読み方**

   作業木で、acceptance/styling\_spec.ts の `describe('apply in prioritization order')`（:39）に次の it を足すと、`Expected 'green' to be 'blue'.` で落ちました（11 specs, 1 failure）。styling.ts:995〜998 を次の差分のように変えると、その it を含めて render3 の 574 specs と acceptance の 2694 specs がすべて通りました。

📄 `styling_spec.ts に足した it（作業木で実行、本家には入っていない）`

```
it('should keep a higher priority host binding when a lower one changes and the element has residual static styles', () => {
  @Directive({selector: '[dir-a]', host: {'[style.color]': 'color()'}})
  class DirA {
    color = signal('red');
  }

  @Directive({selector: '[dir-b]', host: {'[style.color]': 'color()'}})
  class DirB {
    color = signal('blue');
  }

  // `style="width: 9px"` has no template binding, so it becomes the residual styling.
  @Component({
    template: `<div dir-a dir-b style="width: 9px"></div>`,
    imports: [DirA, DirB],
  })
  class Cmp {
    @ViewChild(DirA, {static: true}) dirA!: DirA;
  }

  const fixture = TestBed.createComponent(Cmp);
  fixture.detectChanges();
  const div = fixture.nativeElement.querySelector('div');
  expect(div.style.color).toBe('blue');

  fixture.componentInstance.dirA.color.set('green');
  fixture.detectChanges();
  // `dir-b` comes after `dir-a`, so its host binding has the higher priority.
  expect(div.style.color).toBe('blue');
});
```

📄 `styling.ts の差分（作業木で試したもの）`

```
@@ -994,7 +994,12 @@ function findStylingValue(
     // consult residual styling
     let residual = isClassBased ? tNode.residualClasses : tNode.residualStyles;
     if (residual != null /** OR residual !=== undefined */) {
-      value = keyValueArrayGet(residual!, prop);
+      // The residual only overrides when it actually contains `prop`. Otherwise keep the value
+      // found in the higher priority bindings above.
+      const residualValue = keyValueArrayGet(residual!, prop);
+      if (isStylingValuePresent(residualValue)) {
+        value = residualValue;
+      }
     }
   }
   return value;
```

📄 `出力（抜粋）`

```
# it を足しただけ（"^styling apply in prioritization order " で絞る）
1) styling apply in prioritization order should keep a higher priority host binding when a lower one changes and the element has residual static styles
  Message:
    Expected 'green' to be 'blue'.
Ran 11 of 2694 specs
11 specs, 1 failure
# 差分も当てて、絞らずに 2 つを走らせる
574 specs, 0 failures, 2 pending specs
2694 specs, 0 failures, 3 pending specs
//packages/core/test/acceptance:acceptance    PASSED
//packages/core/test/render3:render3          PASSED
```

1. **「テンプレートの静的な値がホストの束縛に勝つ」を spec にするなら**

   render3 の `it('should read value from residual')` は、テンプレートに束縛が無い場合（residual）だけです。テンプレートにも `[style.color]` があり、その静的な値がディレクティブのホストの束縛に勝つ場合（2 節の表の形）は、acceptance/styling\_spec.ts の `describe('apply in prioritization order')`（:39）に足すのが近い場所です。

## 聞かれそうな質問

**Q. style="color: red" と、ディレクティブのホストの \[style.color\] はどちらが勝ちますか。**

テンプレートの静的な値です。静的な値はテンプレートの束縛の鍵（またはテンプレートに束縛が無ければ residual）に入り、ディレクティブの束縛より強い側にあるので、`findStylingValue` が先に見つけます（styling.ts:933〜937、デモの「ディレクティブを orange」）。

**Q. ディレクティブの host の style は、どの束縛が持っていますか。**

そのディレクティブの最初のスタイルの束縛です。束縛が走るまではテンプレートの先頭の鍵が抱え、ホストの束縛が来たときに `setTemplateHeadTStylingKey` で取り上げられます（styling.ts:448〜465・574）。

**Q. residual はいつ作られますか。**

テンプレートにスタイルの束縛が無い要素で、ホストの束縛が走ったときです（styling.ts:467〜474）。デモの「テンプレートに束縛なし」では `["width", "9px"]` になりました。

**Q. ホストの \[style.width\] が residual と同じ名前だと、何が起きますか。**

`markDuplicateOfResidualStyling` が「後ろに重複」の印を付け（style\_binding\_list.ts:323〜329）、値を書くたびに residual を読んで、ホストの値は書かれません。

**Q. 同じ名前を 2 つのディレクティブがホストで束縛すると、必ず後ろのディレクティブが勝ちますか。**

テンプレートに束縛が無く、別の名前の静的な値（residual）があるときは負けることがあります。弱い側が値を変えたとき、`findStylingValue` が見つけた強い値を residual の読み（styling.ts:997）が undefined で上書きするからです（5 節、デモの「2 つのディレクティブ + 無関係な静的な値」）。

**Q. 静的な値は毎回 DOM に書かれますか。**

書かれません。作成のときに 1 回だけ書かれ、更新の命令は束縛の名前の分だけを書きます。束縛が undefined になったときに、鍵や residual から静的な値を探して書き戻します。

## 読み終えて

- 静的な値は「それを書いた段の最初の束縛」が名前の箱に包んで持つ。最初はテンプレートの束縛が全部を抱え、ホストの束縛が来るたびに取り上げられる。
- テンプレートに束縛が無い要素では、残りの静的な値は tNode の residual に置かれ、同じ名前のホストの束縛には重複の印が付く。
- 書くときは、強い側に値（静的な値を含む）があれば書かず、自分が undefined なら弱い側の値を探して書く。
- 強さの順は、テンプレートの束縛 → テンプレートの静的な値 → ディレクティブ → コンポーネント。
- residual があると、findStylingValue が見つけた強い値を residual の読みが消し、弱いホストの束縛が勝ってしまう（styling.ts:997）。
- コメントの食い違いが 2 つ：findStylingValue の止まり方（934〜937 行目）と、collectResidual のループの directiveStart（styling.ts:600〜601）。

---

← 前: [スタイルとクラスの命令：ɵɵstyleProp・ɵɵclassProp・ɵɵstyleMap の入口](03-inx-styling-entry.md)  
次: [@if と @switch の命令：ɵɵconditionalCreate と ɵɵconditional](05-inx-conditional.md) →
