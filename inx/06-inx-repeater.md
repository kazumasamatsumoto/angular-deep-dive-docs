[目次](../README.md) › [テンプレートの命令の読み残し：補間・スタイル・制御フロー・要素の命令を行で埋める](README.md) › 第 6 回 / 全 12 回

# @for の命令：ɵɵrepeaterCreate・ɵɵrepeater と差分の取り方

> control\_flow.ts の後半と list\_reconciliation.ts：ɵɵrepeaterCreate が LView に置く 3 つと track の関数（ɵɵrepeaterTrackByIndex・ByIdentity）、LiveCollectionLContainerImpl と $index・$count の付け直し、ɵɵrepeater の NG0956 の判定と @empty、reconcile の遅い道と後片付け、後片付けの道が重複を数えないために OnPush では NG0955 が出ない場合。

angular/angular · 読了 約 14 分 · 発展 · [サイトで読む（デモが動きます）](https://angular-deep-dive-cyan.vercel.app/chapter/inx-repeater)

---

この章で分かること：`@for` が作成のときに LView の 3 つの箱に何を置き、更新のときに `ɵɵrepeater` がどの順で `reconcile`・`$index` の付け直し・NG0956 の判定・`@empty` の出し入れをするかです。`reconcile` の遅い道（slow path）と後片付けの道を読み、その後片付けの道が重複したキーを数えないために、v22 の既定の OnPush のコンポーネントでは NG0955 の警告が出ない場合があることを、記録と spec で確かめます。

読む対象は packages/core/src/render3/instructions/control\_flow.ts の後半と packages/core/src/render3/list\_reconciliation.ts です。速い道（両端から比べる・入れ替え・前への移動）と `LiveCollection` の 5 つの操作は [for-track](../template/01-for-track.md)、`track` の式のコンパイルは [compiler-control-flow-phases](../compiler/15-compiler-control-flow-phases.md)、ビューの出し入れは [ivy-lcontainer](../ivy/11-ivy-lcontainer.md) で読みました。

1. [1. {{ }} の命令](01-inx-interpolation.md)
2. [2. 属性やプロパティの中の補間](02-inx-value-interpolation.md)
3. [3. スタイルとクラスの命令の入口](03-inx-styling-entry.md)
4. [4. スタイルの束縛の残り](04-inx-styling-maps.md)
5. [5. @if と @switch の命令](05-inx-conditional.md)
6. **6. @for の命令**（この章）
7. [7. 要素・ng-container・ng-template](07-inx-element-container-template.md)
8. [8. 要素とプロパティの検査](08-inx-element-validation.md)
9. [9. shared.ts と描画の入口](09-inx-shared-render.md)
10. [10. control の命令](10-inx-control.md)
11. [11. リスナーと小さな命令](11-inx-listener-misc.md)
12. [12. spec と issue](12-inx-tests-issues.md)

## 1. 作成：ɵɵrepeaterCreate が置く 3 つ

📄 `angular/packages/core/src/render3/instructions/control_flow.ts` L289–314 （▶ の行: 290, 292–296, 303–307, 312）

```ts
289 │ /**
290 ▶  * The repeaterCreate instruction runs in the creation part of the template pass and initializes
291 │  * internal data structures required by the update pass of the built-in repeater logic. Repeater
292 ▶  * metadata are allocated in the data part of LView with the following layout:
293 ▶  * - LView[HEADER_OFFSET + index] - metadata
294 ▶  * - LView[HEADER_OFFSET + index + 1] - reference to a template function rendering an item
295 ▶  * - LView[HEADER_OFFSET + index + 2] - optional reference to a template function rendering an empty
296 ▶  * block
297 │  *
298 │  * @param index Index at which to store the metadata of the repeater.
299 │  * @param templateFn Reference to the template of the main repeater block.
300 │  * @param decls The number of nodes, local refs, and pipes for the main block.
301 │  * @param vars The number of bindings for the main block.
302 │  * @param tagName The name of the container element, if applicable
303 ▶  * @param attrsIndex Index of template attributes in the `consts` array.
304 ▶  * @param trackByFn Reference to the tracking function.
305 ▶  * @param trackByUsesComponentInstance Whether the tracking function has any references to the
306 ▶  *  component instance. If it doesn't, we can avoid rebinding it.
307 ▶  * @param emptyTemplateFn Reference to the template function of the empty block.
308 │  * @param emptyDecls The number of nodes, local refs, and pipes for the empty block.
309 │  * @param emptyVars The number of bindings for the empty block.
310 │  * @param emptyTagName The name of the empty block container element, if applicable
311 │  * @param emptyAttrsIndex Index of the empty block template attributes in the `consts` array.
312 ▶  *
313 │  * @codeGenApi
314 │  */
```

📄 `angular/packages/core/src/render3/instructions/control_flow.ts` L349–385 （▶ の行: 350, 353, 355, 359, 362, 367, 371, 377, 382–385）

```ts
349 │ 
350 ▶   declareNoDirectiveHostTemplate(
351 │     lView,
352 │     tView,
353 ▶     index + 1,
354 │     templateFn,
355 ▶     decls,
356 │     vars,
357 │     tagName,
358 │     getConstant(tView.consts, attrsIndex),
359 ▶     TNodeFlags.isControlFlowStart,
360 │   );
361 │ 
362 ▶   if (hasEmptyBlock) {
363 │     ngDevMode &&
364 │       assertDefined(emptyDecls, 'Missing number of declarations for the empty repeater block.');
365 │     ngDevMode &&
366 │       assertDefined(emptyVars, 'Missing number of bindings for the empty repeater block.');
367 ▶ 
368 │     declareNoDirectiveHostTemplate(
369 │       lView,
370 │       tView,
371 ▶       index + 2,
372 │       emptyTemplateFn,
373 │       emptyDecls!,
374 │       emptyVars!,
375 │       emptyTagName,
376 │       getConstant(tView.consts, emptyAttrsIndex),
377 ▶       TNodeFlags.isInControlFlow,
378 │     );
379 │   }
380 │ }
381 │ 
382 ▶ function isViewExpensiveToRecreate(lView: LView): boolean {
383 ▶   // assumption: anything more than a text node with a binding is considered "expensive"
384 ▶   return lView.length - HEADER_OFFSET > 2;
385 ▶ }
```

1. **293〜296 行目：番号 index・index + 1・index + 2**

   `ɵɵrepeaterCreate(1, …)` なら、LView の 29 番（HEADER\_OFFSET 28 + 1）に `RepeaterMetadata`、30 番に項目のテンプレートの LContainer、31 番に `@empty` の LContainer が入ります。項目の入れ物は 359 行目で `isControlFlowStart`、`@empty` は 377 行目で `isInControlFlow` の印です（[第 5 回](05-inx-conditional.md)と同じハイドレーションのための印）。
2. **305〜306 行目：track の関数を bind するか**

   コンパイラは track の式がコンポーネントのメンバーを読むときだけ `trackByUsesComponentInstance` を true にし、そのときだけ `bind` します（control\_flow.ts:345。control\_flow.ts:338〜347 は [compiler-control-flow-phases](../compiler/15-compiler-control-flow-phases.md)）。デモの `track it.id` は `_forTrack0` という関数と `false` になります。
3. **382〜385 行目：「作り直すと高い」ビュー**

   LView の頭（28）を除いた長さが 2 より大きければ高い、つまり「束縛つきのテキスト 1 つ」より大きいビューです。3 節の NG0956 の条件の 1 つです。

📄 `angular/packages/core/src/render3/instructions/control_flow.ts` L258–287 （▶ の行: 259–260, 265–266, 277–278, 283–285）

```ts
258 │ /**
259 ▶  * A built-in trackBy function used for situations where users specified collection index as a
260 ▶  * tracking expression. Having this function body in the runtime avoids unnecessary code generation.
261 │  *
262 │  * @param index
263 │  * @returns
264 │  */
265 ▶ export function ɵɵrepeaterTrackByIndex(index: number) {
266 ▶   return index;
267 │ }
268 │ 
269 │ /**
270 │  * A built-in trackBy function used for situations where users specified collection item reference
271 │  * as a tracking expression. Having this function body in the runtime avoids unnecessary code
272 │  * generation.
273 │  *
274 │  * @param index
275 │  * @returns
276 │  */
277 ▶ export function ɵɵrepeaterTrackByIdentity<T>(_: number, value: T) {
278 ▶   return value;
279 │ }
280 │ 
281 │ class RepeaterMetadata {
282 │   constructor(
283 ▶     public hasEmptyBlock: boolean,
284 ▶     public trackByFn: TrackByFunction<unknown>,
285 ▶     public liveCollection?: LiveCollectionLContainerImpl,
286 │   ) {}
287 │ }
```

`track $index` と `track item`（変数そのもの）は、コンパイラが関数を作らずに 265 行目の `ɵɵrepeaterTrackByIndex` と 277 行目の `ɵɵrepeaterTrackByIdentity` を渡します（デモの「track $index」「track x」のテンプレート関数）。それ以外の式（`it.id` など）は `_forTrack0 = ($index, it) => it.id` のような関数になります。

## 2. LiveCollectionLContainerImpl：reconcile と LContainer をつなぐ

📄 `angular/packages/core/src/render3/instructions/control_flow.ts` L416–441 （▶ の行: 416, 420, 423–425, 427, 436–437, 439–441）

```ts
416 ▶ class LiveCollectionLContainerImpl extends LiveCollection<
417 │   LView<RepeaterContext<unknown>>,
418 │   unknown
419 │ > {
420 ▶   operationsCounter = ngDevMode ? new OperationsCounter() : undefined;
421 │ 
422 │   /**
423 ▶    Property indicating if indexes in the repeater context need to be updated following the live
424 ▶    collection changes. Index updates are necessary if and only if views are inserted / removed in
425 ▶    the middle of LContainer. Adds and removals at the end don't require index updates.
426 │  */
427 ▶   private needsIndexUpdate = false;
428 │   constructor(
429 │     private lContainer: LContainer,
430 │     private hostLView: LView,
431 │     private templateTNode: TNode,
432 │   ) {
433 │     super();
434 │   }
435 │ 
436 ▶   override get length(): number {
437 ▶     return this.lContainer.length - CONTAINER_HEADER_OFFSET;
438 │   }
439 ▶   override at(index: number): unknown {
440 ▶     return this.getLView(index)[CONTEXT].$implicit;
441 ▶   }
```

📄 `angular/packages/core/src/render3/instructions/control_flow.ts` L477–497 （▶ の行: 477–479, 481–482, 486–489, 492）

```ts
477 ▶   override updateValue(index: number, value: unknown): void {
478 ▶     this.getLView(index)[CONTEXT].$implicit = value;
479 ▶   }
480 │ 
481 ▶   reset(): void {
482 ▶     this.needsIndexUpdate = false;
483 │     ngDevMode && this.operationsCounter?.reset();
484 │   }
485 │ 
486 ▶   updateIndexes(): void {
487 ▶     if (this.needsIndexUpdate) {
488 ▶       for (let i = 0; i < this.length; i++) {
489 ▶         this.getLView(i)[CONTEXT].$index = i;
490 │       }
491 │     }
492 ▶   }
493 │ 
494 │   private getLView(index: number): LView<RepeaterContext<unknown>> {
495 │     return getExistingLViewFromLContainer(this.lContainer, index);
496 │   }
497 │ }
```

📄 `angular/packages/core/src/render3/instructions/control_flow.ts` L638–645 （▶ の行: 640）

```ts
638 │ 
639 │ function detachExistingView<T>(lContainer: LContainer, index: number): LView<T> {
640 ▶   const existingLView = detachView(lContainer, index);
641 │   ngDevMode && assertLView(existingLView);
642 │ 
643 │   return existingLView as LView<T>;
644 │ }
645 │ 
```

1. **439〜441 行目・477〜479 行目：値は RepeaterContext の $implicit**

   `reconcile` が見る「いまの値」は、各ビューの `CONTEXT`（`RepeaterContext`）の `$implicit` です。キーは同じだが値が別のオブジェクトのときは、ビューを作り直さずに 478 行目で `$implicit` だけを差し替えます（デモの「同じ id の新しいオブジェクト」で `updateValue` が 4 回、作り直しは 0 回）。
2. **423〜427 行目・486〜492 行目：$index を付け直すのは真ん中が動いたときだけ**

   `attach` と `detach`（control\_flow.ts:444・454）が「末尾以外を触った」ときに `needsIndexUpdate` を立て、`updateIndexes` がそのときだけ全部の `$index` を書き直します。デモの「末尾に足す（d）」では a・b・c の `$index` の比較は false のままで、「先頭に足す（z）」では全部が true になります。`$count` は RepeaterContext の getter で LContainer の長さから毎回計算するので（control\_flow.ts:253〜255）、どちらの操作でも全部の行で変わります。
3. **420 行目：開発モードだけの数え役**

   `OperationsCounter` は `create` と `destroy` の回数を数え、3 節の NG0956 の判定に使います。本番では `undefined` です。

## 3. ɵɵrepeater：reconcile の前と後

📄 `angular/packages/core/src/render3/instructions/control_flow.ts` L499–529 （▶ の行: 506–508, 512–513, 516, 518, 524–525, 528）

```ts
499 │ /**
500 │  * The repeater instruction does update-time diffing of a provided collection (against the
501 │  * collection seen previously) and maps changes in the collection to views structure (by adding,
502 │  * removing or moving views as needed).
503 │  * @param collection - the collection instance to be checked for changes
504 │  * @codeGenApi
505 │  */
506 ▶ export function ɵɵrepeater(collection: Iterable<unknown> | undefined | null): void {
507 ▶   const prevConsumer = setActiveConsumer(null);
508 ▶   const metadataSlotIdx = getSelectedIndex();
509 │   try {
510 │     const hostLView = getLView();
511 │     const hostTView = hostLView[TVIEW];
512 ▶     const metadata = hostLView[metadataSlotIdx] as RepeaterMetadata;
513 ▶     const containerIndex = metadataSlotIdx + 1;
514 │     const lContainer = getLContainer(hostLView, containerIndex);
515 │ 
516 ▶     if (metadata.liveCollection === undefined) {
517 │       const itemTemplateTNode = getExistingTNode(hostTView, containerIndex);
518 ▶       metadata.liveCollection = new LiveCollectionLContainerImpl(
519 │         lContainer,
520 │         hostLView,
521 │         itemTemplateTNode,
522 │       );
523 │     } else {
524 ▶       metadata.liveCollection.reset();
525 ▶     }
526 │ 
527 │     const liveCollection = metadata.liveCollection;
528 ▶     reconcile(liveCollection, collection, metadata.trackByFn, prevConsumer);
529 │ 
```

507 行目で signal の読み取りの記録を止め（`setActiveConsumer(null)`）、528 行目で止める前の consumer を `reconcile` に渡します。`reconcile` は配列の長さや iterator を読む瞬間だけその consumer に戻します（list\_reconciliation.ts:107〜109 のコメント）。これは 2025-09 の 55e1647e522（「@for で field を回すときも反応するように」）で入ったもので、Proxy でできた配列（signal forms のフィールドなど）の length や iterator の読み取りを、テンプレートの依存として記録させるためです。516〜525 行目のとおり、`LiveCollectionLContainerImpl` は最初の更新で作り、2 回目からは `reset()` で印と数え役を戻して使い回します。

📄 `angular/packages/core/src/render3/instructions/control_flow.ts` L530–551 （▶ の行: 531–534, 536–538, 546, 550）

```ts
530 │     // Warn developers about situations where the entire collection was re-created as part of the
531 ▶     // reconciliation pass. Note that this warning might be "overreacting" and report cases where
532 ▶     // the collection re-creation is the intended behavior. Still, the assumption is that most of
533 ▶     // the time it is undesired.
534 ▶     if (
535 │       ngDevMode &&
536 ▶       metadata.trackByFn === ɵɵrepeaterTrackByIdentity &&
537 ▶       liveCollection.operationsCounter?.wasReCreated(liveCollection.length) &&
538 ▶       isViewExpensiveToRecreate(getExistingLViewFromLContainer(lContainer, 0))
539 │     ) {
540 │       const message = formatRuntimeError(
541 │         RuntimeErrorCode.LOOP_TRACK_RECREATE,
542 │         `The configured tracking expression (track by identity) caused re-creation of the entire collection of size ${liveCollection.length}. ` +
543 │           'This is an expensive operation requiring destruction and subsequent creation of DOM nodes, directives, components etc. ' +
544 │           'Please review the "track expression" and make sure that it uniquely identifies items in a collection.',
545 │       );
546 ▶       console.warn(message);
547 │     }
548 │ 
549 │     // moves in the container might caused context's index to get out of order, re-adjust if needed
550 ▶     liveCollection.updateIndexes();
551 │ 
```

📄 `angular/packages/core/src/render3/instructions/control_flow.ts` L387–414 （▶ の行: 399–400, 405–407, 411–412）

```ts
387 │ class OperationsCounter {
388 │   created = 0;
389 │   destroyed = 0;
390 │ 
391 │   reset() {
392 │     this.created = 0;
393 │     this.destroyed = 0;
394 │   }
395 │ 
396 │   recordCreate() {
397 │     this.created++;
398 │   }
399 ▶ 
400 ▶   recordDestroy() {
401 │     this.destroyed++;
402 │   }
403 │ 
404 │   /**
405 ▶    * A method indicating if the entire collection was re-created as part of the reconciliation pass.
406 ▶    * Used to warn developers about the usage of a tracking function that might result in excessive
407 ▶    * amount of view creation / destroy operations.
408 │    *
409 │    * @returns boolean value indicating if a live collection was re-created
410 │    */
411 ▶   wasReCreated(collectionLen: number): boolean {
412 ▶     return collectionLen > 0 && this.created === this.destroyed && this.created === collectionLen;
413 │   }
414 │ }
```

NG0956 の 4 つの条件は、開発モード・track が「変数そのもの」（536 行目）・作った数と壊した数が両方とも項目の数と同じ（412 行目）・最初のビューが高い（538 行目）です。デモの「track x（オブジェクトそのもの）」で同じ値の新しいオブジェクトに全部入れ替えると、2 つ作って 2 つ壊し、`<li><b>` のビューは高いので警告が出ます。531〜533 行目のコメントは「この警告は過剰に反応することがある」と認めています。開いている issue #56471（2024-06）は、id の配列を `track id` で回すと配列を作り直すたびにこの警告が出る、という報告です。`track id` は `ɵɵrepeaterTrackByIdentity` になり、文字列の id でも 536 行目の条件に当たります。

📄 `angular/packages/core/src/render3/instructions/control_flow.ts` L552–589 （▶ の行: 553–556, 559, 566, 572, 578, 583, 587）

```ts
552 │     // handle empty blocks
553 ▶     if (metadata.hasEmptyBlock) {
554 ▶       const bindingIndex = nextBindingIndex();
555 ▶       const isCollectionEmpty = liveCollection.length === 0;
556 ▶       if (bindingUpdated(hostLView, bindingIndex, isCollectionEmpty)) {
557 │         const emptyTemplateIndex = metadataSlotIdx + 2;
558 │         const lContainerForEmpty = getLContainer(hostLView, emptyTemplateIndex);
559 ▶         if (isCollectionEmpty) {
560 │           const emptyTemplateTNode = getExistingTNode(hostTView, emptyTemplateIndex);
561 │           const dehydratedView = findAndReconcileMatchingDehydratedViews(
562 │             lContainerForEmpty,
563 │             emptyTemplateTNode,
564 │             hostLView,
565 │           );
566 ▶           const embeddedLView = createAndRenderEmbeddedLView(
567 │             hostLView,
568 │             emptyTemplateTNode,
569 │             undefined,
570 │             {dehydratedView},
571 │           );
572 ▶           addLViewToLContainer(
573 │             lContainerForEmpty,
574 │             embeddedLView,
575 │             0,
576 │             shouldAddViewToDom(emptyTemplateTNode, dehydratedView),
577 │           );
578 ▶         } else {
579 │           // we know that an ssrId was generated for the empty template, but
580 │           // we were unable to match it to a dehydrated view earlier, which
581 │           // means that we may have changed branches between server and client.
582 │           // We'll need to find and remove the stale empty template view.
583 ▶           if (hostTView.firstUpdatePass) {
584 │             removeDehydratedViews(lContainerForEmpty);
585 │           }
586 │ 
587 ▶           removeLViewFromLContainer(lContainerForEmpty, 0);
588 │         }
589 │       }
```

`@empty` がある `@for` だけが 554 行目で束縛の箱を 1 つ使い（vars の 1）、「空かどうか」の真偽を比べます。空になったときだけ `@empty` のビューを作り、空でなくなったときだけ外します。デモの初回では、項目がある状態で `bindingUpdated(…, NO_CHANGE → false)` が true になり、587 行目の `removeLViewFromLContainer` が空の入れ物に対して呼ばれます（何もしない）。

## 4. reconcile の遅い道と後片付け

📄 `angular/packages/core/src/render3/list_reconciliation.ts` L74–110 （▶ の行: 75–76, 79, 81, 83, 89–93, 96, 99–100）

```ts
 74 │ 
 75 ▶ function recordDuplicateKeys(keyToIdx: Map<unknown, Set<number>>, key: unknown, idx: number): void {
 76 ▶   const idxSoFar = keyToIdx.get(key);
 77 │ 
 78 │   if (idxSoFar !== undefined) {
 79 ▶     idxSoFar.add(idx);
 80 │   } else {
 81 ▶     keyToIdx.set(key, new Set([idx]));
 82 │   }
 83 ▶ }
 84 │ 
 85 │ /**
 86 │  * The live collection reconciliation algorithm that perform various in-place operations, so it
 87 │  * reflects the content of the new (incoming) collection.
 88 │  *
 89 ▶  * The reconciliation algorithm has 2 code paths:
 90 ▶  * - "fast" path that don't require any memory allocation;
 91 ▶  * - "slow" path that requires additional memory allocation for intermediate data structures used to
 92 ▶  * collect additional information about the live collection.
 93 ▶  * It might happen that the algorithm switches between the two modes in question in a single
 94 │  * reconciliation path - generally it tries to stay on the "fast" path as much as possible.
 95 │  *
 96 ▶  * The overall complexity of the algorithm is O(n + m) for speed and O(n) for memory (where n is the
 97 │  * length of the live collection and m is the length of the incoming collection). Given the problem
 98 │  * at hand the complexity / performance constraints makes it impossible to perform the absolute
 99 ▶  * minimum of operation to reconcile the 2 collections. The algorithm makes different tradeoffs to
100 ▶  * stay within reasonable performance bounds and may apply sub-optimal number of operations in
101 │  * certain situations.
102 │  *
103 │  * @param liveCollection the current, live collection;
104 │  * @param newCollection the new, incoming collection;
105 │  * @param trackByFn key generation function that determines equality between items in the life and
106 │  *     incoming collection;
107 │  * @param reactiveConsumer the reactive consumer to be used when accessing the length or iterator of
108 │  *     the {@link newCollection}. This ensures that if the object is a proxy, reactive reads that
109 │  *     occur when accessing the length or iterator are tracked.
110 │  */
```

📄 `angular/packages/core/src/render3/list_reconciliation.ts` L200–230 （▶ の行: 201, 203–204, 209, 212–213, 215–216, 218–219, 221–228）

```ts
200 │ 
201 ▶       // Fallback to the slow path: we need to learn more about the content of the live and new
202 │       // collections.
203 ▶       detachedItems ??= new UniqueValueMultiKeyMap();
204 ▶       liveKeysInTheFuture ??= initLiveItemsInTheFuture(
205 │         liveCollection,
206 │         liveStartIdx,
207 │         liveEndIdx,
208 │         trackByFn,
209 ▶       );
210 │ 
211 │       // Check if I'm inserting a previously detached item: if so, attach it here
212 ▶       if (attachPreviouslyDetached(liveCollection, detachedItems, liveStartIdx, newStartKey)) {
213 ▶         liveCollection.updateValue(liveStartIdx, newStartValue);
214 │         liveStartIdx++;
215 ▶         liveEndIdx++;
216 ▶       } else if (!liveKeysInTheFuture.has(newStartKey)) {
217 │         // Check if we seen a new item that doesn't exist in the old collection and must be INSERTED
218 ▶         const newItem = liveCollection.create(liveStartIdx, newCollection[liveStartIdx]);
219 ▶         liveCollection.attach(liveStartIdx, newItem);
220 │         liveStartIdx++;
221 ▶         liveEndIdx++;
222 ▶       } else {
223 ▶         // We know that the new item exists later on in old collection but we don't know its index
224 ▶         // and as the consequence can't move it (don't know where to find it). Detach the old item,
225 ▶         // hoping that it unlocks the fast path again.
226 ▶         detachedItems.set(liveStartKey, liveCollection.detach(liveStartIdx));
227 ▶         liveEndIdx--;
228 ▶       }
229 │     }
230 │ 
```

1. **203〜209 行目：必要になってから作る**

   速い道で決まらなかったときだけ、外したビューの置き場（`UniqueValueMultiKeyMap`）と、残りの古いキーの集合（`initLiveItemsInTheFuture`）を作ります。90〜92 行目の「速い道はメモリを使わない」の実装です。
2. **212〜215 行目：前に外したビューなら付け直す**

   同じキーのビューが置き場にあれば、作らずに付け直します（`attachPreviouslyDetached`、下の 355〜367 行目）。
3. **216〜221 行目：古い側に無いキーなら作る**

   残りの古いキーの集合に無いので、新しいビューを作ってここに付けます。
4. **222〜228 行目：古い側の後ろにあるなら、今のビューを外して待つ**

   新しい項目は古い側の後ろのどこかにあるが、場所が分からないので動かせない。そこで今の位置のビューを外して置き場に入れ、「また速い道に戻れるかもしれない」と次へ進みます（224〜225 行目のコメント）。デモの「先頭を末尾へ回す」（`[d, a, c, z]` → `[a, c, z, d]`）は、先頭の d のビュー #4 を外して置き場に入れ、後片付けの道で末尾に付け直します。

📄 `angular/packages/core/src/render3/list_reconciliation.ts` L352–368 （▶ の行: 355, 359, 361–364, 367）

```ts
352 │   }
353 │ }
354 │ 
355 ▶ function attachPreviouslyDetached<T, V>(
356 │   prevCollection: LiveCollection<T, V>,
357 │   detachedItems: UniqueValueMultiKeyMap<unknown, T> | undefined,
358 │   index: number,
359 ▶   key: unknown,
360 │ ): boolean {
361 ▶   if (detachedItems !== undefined && detachedItems.has(key)) {
362 ▶     prevCollection.attach(index, detachedItems.get(key)!);
363 ▶     detachedItems.delete(key);
364 ▶     return true;
365 │   }
366 │   return false;
367 ▶ }
368 │ 
```

📄 `angular/packages/core/src/render3/list_reconciliation.ts` L383–396 （▶ の行: 384–385, 390–392）

```ts
383 │ 
384 ▶ function initLiveItemsInTheFuture<T>(
385 ▶   liveCollection: LiveCollection<unknown, unknown>,
386 │   start: number,
387 │   end: number,
388 │   trackByFn: TrackByFunction<unknown>,
389 │ ): Set<unknown> {
390 ▶   const keys = new Set();
391 ▶   for (let i = start; i <= end; i++) {
392 ▶     keys.add(trackByFn(i, liveCollection.at(i)));
393 │   }
394 │   return keys;
395 │ }
396 │ 
```

📄 `angular/packages/core/src/render3/list_reconciliation.ts` L397–433 （▶ の行: 399–401, 403–405, 411–412, 415, 420, 423, 425–427）

```ts
397 │ /**
398 │  * A specific, partial implementation of the Map interface with the following characteristics:
399 ▶  * - allows multiple values for a given key;
400 ▶  * - maintain FIFO order for multiple values corresponding to a given key;
401 ▶  * - assumes that all values are unique.
402 │  *
403 ▶  * The implementation aims at having the minimal overhead for cases where keys are _not_ duplicated
404 ▶  * (the most common case in the list reconciliation algorithm). To achieve this, the first value for
405 ▶  * a given key is stored in a regular map. Then, when more values are set for a given key, we
406 │  * maintain a form of linked list in a separate map. To maintain this linked list we assume that all
407 │  * values (in the entire collection) are unique.
408 │  */
409 │ export class UniqueValueMultiKeyMap<K, V> {
410 │   // A map from a key to the first value corresponding to this key.
411 ▶   private kvMap = new Map<K, V>();
412 ▶   // A map that acts as a linked list of values - each value maps to the next value in this "linked
413 │   // list" (this only works if values are unique). Allocated lazily to avoid memory consumption when
414 │   // there are no duplicated values.
415 ▶   private _vMap: Map<V, V> | undefined = undefined;
416 │ 
417 │   has(key: K): boolean {
418 │     return this.kvMap.has(key);
419 │   }
420 ▶ 
421 │   delete(key: K): boolean {
422 │     if (!this.has(key)) return false;
423 ▶ 
424 │     const value = this.kvMap.get(key)!;
425 ▶     if (this._vMap !== undefined && this._vMap.has(value)) {
426 ▶       this.kvMap.set(key, this._vMap.get(value)!);
427 ▶       this._vMap.delete(value);
428 │     } else {
429 │       this.kvMap.delete(key);
430 │     }
431 │ 
432 │     return true;
433 │   }
```

📄 `angular/packages/core/src/render3/list_reconciliation.ts` L48–56 （▶ の行: 48–54）

```ts
48 ▶   move(prevIndex: number, newIdx: number): void {
49 ▶     // For move operations, the detach code path is the same one used for removing
50 ▶     // DOM nodes, which would trigger `animate.leave` bindings. We need to skip
51 ▶     // those animations in the case of a move operation so the moving elements don't
52 ▶     // unexpectedly disappear.
53 ▶     this.attach(newIdx, this.detach(prevIndex));
54 ▶   }
55 │ }
56 │ 
```

置き場の `UniqueValueMultiKeyMap` は、同じキーのビューが複数あっても外した順（FIFO）に取り出せる Map です（399〜400 行目）。キーが重複しない普通の場合は 411 行目の Map 1 つで済み、重複したときだけ 415 行目の「値から次の値へ」の Map を作ります。48〜54 行目の `move` は `detach` と `attach` の 2 つで、コメントの「leave のアニメーションを飛ばす」は、`attach` の中の `clearDetachAnimationList`（control\_flow.ts:451）が受け持ちます（[animations-leave-reorder](../animations/12-animations-leave-reorder.md)）。

📄 `angular/packages/core/src/render3/list_reconciliation.ts` L231–248 （▶ の行: 231–234, 239, 241–244）

```ts
231 ▶     // Final cleanup steps:
232 ▶     // - more items in the new collection => insert
233 ▶     while (liveStartIdx <= newEndIdx) {
234 ▶       createOrAttach(
235 │         liveCollection,
236 │         detachedItems,
237 │         trackByFn,
238 │         liveStartIdx,
239 ▶         newCollection[liveStartIdx],
240 │       );
241 ▶       liveStartIdx++;
242 ▶     }
243 ▶   } else if (newCollection != null) {
244 ▶     // iterable - immediately fallback to the slow path
245 │     setActiveConsumer(reactiveConsumer);
246 │     const newCollectionIterator = newCollection[Symbol.iterator]();
247 │     setActiveConsumer(null);
248 │     let newIterationResult = newCollectionIterator.next();
```

📄 `angular/packages/core/src/render3/list_reconciliation.ts` L299–314 （▶ の行: 301–306, 308, 311–312）

```ts
299 │     }
300 │ 
301 ▶     // this is a new item as we run out of the items in the old collection - create or attach a
302 ▶     // previously detached one
303 ▶     while (!newIterationResult.done) {
304 ▶       createOrAttach(
305 ▶         liveCollection,
306 ▶         detachedItems,
307 │         trackByFn,
308 ▶         liveCollection.length,
309 │         newIterationResult.value,
310 │       );
311 ▶       newIterationResult = newCollectionIterator.next();
312 ▶     }
313 │   }
314 │ 
```

主のループを抜けた後、新しい側に残った項目は 233〜242 行目（配列）と 303〜312 行目（iterable）で、置き場から付け直すか新しく作って末尾に足します。初回の描画は古い側が 0 個なので、全部の項目がこの道を通ります（デモの初回は `createOrAttach` だけが並ぶ）。

## 5. 重複したキーの警告が出ない場合

📄 `angular/packages/core/src/render3/list_reconciliation.ts` L325–339 （▶ の行: 325–327, 329–331, 334, 337）

```ts
325 ▶ 
326 ▶   // report duplicate keys (dev mode only)
327 ▶   if (ngDevMode) {
328 │     let duplicatedKeysMsg = [];
329 ▶     for (const [key, idxSet] of duplicateKeys!) {
330 ▶       if (idxSet.size > 1) {
331 ▶         const idx = [...idxSet].sort((a, b) => a - b);
332 │         for (let i = 1; i < idx.length; i++) {
333 │           duplicatedKeysMsg.push(
334 ▶             `key "${stringifyForError(key)}" at index "${idx[i - 1]}" and "${idx[i]}"`,
335 │           );
336 │         }
337 ▶       }
338 │     }
339 │ 
```

NG0955 は、`recordDuplicateKeys`（75〜83 行目）が集めた「キー → 新しい側の番号の集合」を 329〜337 行目でなめ、番号が 2 つ以上あるキーを報告します。ところが `recordDuplicateKeys` を呼ぶのは主のループの中（list\_reconciliation.ts:136・160・254）だけで、4 節の後片付けの道（233〜242 行目・303〜312 行目）は呼びません。そのため、

1. **初回の描画：どの項目も数えられない**

   古い側が 0 個なので主のループに入らず、`['a', 'b', 'a']` でも 1 回目の検査では警告が出ません。
2. **末尾に足した項目：足した分が数えられない**

   `['a', 'b', 'a']` に `'b'` を足すと、主のループが見た a の 0 番と 2 番だけが報告され、b の 1 番と 3 番は報告されません（デモの「track x で重複（OnPush、v22 の既定）」）。
3. **それでも Eager なら警告が出る理由**

   開発モードの `appRef.tick()` は 1 回目の検査の後に checkNoChanges の 2 回目を走らせます。Eager のコンポーネントは 2 回目でもテンプレート関数が呼ばれ、今度は古い側にも全部の項目があるので主のループが全部を数え、そこで初めて警告が出ます（デモの「track x で重複（最初から）」の初回は、警告が「開発モードの 2 回目の検査」の欄にだけ出ます）。acceptance の `it('should warn about duplicated keys when using arrays')`（control\_flow\_for\_spec.ts:345）は Eager のコンポーネントで、この 2 回目の警告を数えています。v22 の既定の OnPush では、2 回目の検査は汚れていないビューに入らないので、初回の重複は次に配列が変わるまで報告されません。

この報告の仕組みは 2024-04 の 9f7b9ed87a6（Pawel Kozlowski）で入り、「誤った警告が出る」という理由で一度戻され（a5623dc14b1）、list\_reconciliation.ts:160 の番号を `newEndIdx` に直して入り直しました（e67a7306880）。後片付けの道は、そのときから数えていません。8576f161ae4 と main で同じです。

## 6. デモ：配列の操作と reconcile の操作

> **🧪 記録：@angular/core 22.2.7 の dev ビルドで、reconcile と LiveCollection の操作を包んで数える**
>
> 手元の記録のスクリプト rec-ch6.mjs は、6 つの組のコンポーネントを dev ビルドし、`ɵɵrepeater`・`reconcile`・遅い道の関数に加えて、最初の `reconcile` の呼び出しのときに `LiveCollectionLContainerImpl` の prototype の `attach`・`detach`・`create`・`destroy`・`updateValue`・`updateIndexes` と親の `swap`・`move` を包みました。`console.warn` も包んで、警告が出た位置に並べています。ビューには作られた順に「ビュー#番号」を付けました。OnPush の組だけは v22 の既定のまま（ほかは値を変えずに検査する場面のために Eager）です。
>
> ▶ [このデモはサイトで動かせます](https://angular-deep-dive-cyan.vercel.app/chapter/inx-repeater)

- 「先頭と末尾を入れ替え」は `swap(0, 4)` 1 回（中で detach 2・attach 2）で、作り直しはありません。
- 「track $index」で先頭に足すと、ビューは動かずに `updateValue` で中身が 1 つずつずれ、最後に 1 つ作られます。キーが番号なので、どの行も「同じキーの別の値」になります。
- 「同じ値の新しいオブジェクトに全部入れ替え」は 2 つ作って 2 つ壊し、NG0956 が出ます。

📄 `記録のスクリプト rec-ch6.mjs`

```js
// 第 6 回の記録：@for で配列を変えたとき、reconcile が行った操作（作る・動かす・消す）と開発モードの警告
import {build, patch, run, templateOf} from './lib.mjs';
import {traceText, splitPasses, writeData} from './emit.mjs';

const names = [
  'ɵɵrepeaterCreate', 'ɵɵrepeater', 'reconcile', 'attachPreviouslyDetached', 'createOrAttach', 'initLiveItemsInTheFuture',
  'createAndRenderEmbeddedLView', 'removeLViewFromLContainer', 'bindingUpdated',
  'detectChangesInternal', 'checkNoChangesInternal',
];
// [コンポーネント, 組の名前, 初回の前に入れる値（null ならそのまま）, [[操作の名前, 操作], ...]]
const COMPS = [
  ['Ch6List', 'track it.id と @empty', null, [
    ['末尾に足す（d）', 'append'], ['先頭に足す（z）', 'prepend'], ['先頭と末尾を入れ替え', 'swapEnds'],
    ['真ん中を消す', 'removeMid'], ['先頭を末尾へ回す', 'rotate'], ['同じ id の新しいオブジェクト', 'sameIdNew'],
    ['全部消す（@empty）', 'clear'], ['a, b, c に戻す', 'restore'],
  ]],
  ['Ch6Dup', 'track x で重複（後から）', null, [
    ["末尾に 'a' を足して重複", 'appendDup'], ['同じ中身の新しい配列（重複のまま）', 'sameContent'], ['重複を消す', 'dedupe'],
  ]],
  ['Ch6Dup', 'track x で重複（最初から）', ['a', 'b', 'a'], [
    ['同じ中身の新しい配列', 'sameContent'],
  ]],
  ['Ch6DupOnPush', 'track x で重複（OnPush、v22 の既定）', ['a', 'b', 'a'], [
    ["末尾に 'b' を足す", 'appendB'], ['同じ中身の新しい配列', 'sameContent'],
  ]],
  ['Ch6Identity', 'track x（オブジェクトそのもの）', null, [
    ['同じ値の新しいオブジェクトに全部入れ替え', 'newObjects'], ['末尾に 1 つ足す', 'appendObj'],
  ]],
  ['Ch6Index', 'track $index', null, [
    ['先頭に足す（z）', 'prepend'], ['先頭を消す', 'removeFirst'],
  ]],
];
const js0 = build();
const js = patch(js0, names);
const out = await run(js, async (page) => {
  await page.evaluate(() => {
    let nextId = 1;
    globalThis.__ids = new WeakMap();
    const vid = (lv) => { if (!lv || typeof lv !== 'object') return String(lv); if (!__ids.has(lv)) __ids.set(lv, 'ビュー#' + nextId++); return __ids.get(lv); };
    globalThis.__vid = vid;
    const val = (v) => (v && typeof v === 'object' && 'id' in v ? `{id: ${JSON.stringify(v.id)}}` : __fmt(v));
    const ow = console.warn.bind(console);
    console.warn = (...args) => {
      if (__on) {
        const msg = String(args[0]);
        __log.push({fn: 'console.warn', depth: __depth, args: [JSON.stringify(msg.length > 260 ? msg.slice(0, 260) + '…' : msg)]});
      }
      ow(...args);
    };
    let patched = false;
    globalThis.__pre = {
      reconcile: (a) => {
        if (patched) return;
        patched = true;
        const proto = Object.getPrototypeOf(a[0]);
        for (const m of ['attach', 'detach', 'create', 'destroy', 'updateValue', 'updateIndexes']) {
          const orig = proto[m];
          proto[m] = function (...args) { return __wrap('liveCollection.' + m, orig, this, args); };
        }
        const base = Object.getPrototypeOf(proto);
        for (const m of ['swap', 'move']) {
          const orig = base[m];
          base[m] = function (...args) { return __wrap('liveCollection.' + m, orig, this, args); };
        }
      },
    };
    Object.assign(__fmtArgs, {
      ɵɵrepeaterCreate: (a) => [String(a[0]), 'ƒ ' + a[1].name, String(a[2]), String(a[3]), __fmt(a[4]), __fmt(a[5]), 'ƒ ' + (a[6].name || 'anonymous'), String(a[7]), a[8] ? 'ƒ ' + a[8].name : 'undefined', ...a.slice(9).map((x) => __fmt(x))],
      ɵɵrepeater: (a) => ['[' + (a[0] ?? []).map(val).join(', ') + ']'],
      reconcile: (a) => ['liveCollection（' + a[0].length + ' 個）', '[' + (a[1] ?? []).map(val).join(', ') + ']', 'ƒ ' + (a[2].name || 'anonymous'), '…'],
      attachPreviouslyDetached: (a) => ['liveCollection', 'detached', String(a[2]), val(a[3])],
      createOrAttach: (a) => ['liveCollection', 'detached', 'ƒ', String(a[3]), val(a[4])],
      initLiveItemsInTheFuture: (a) => ['liveCollection', String(a[1]), String(a[2]), 'ƒ'],
      createAndRenderEmbeddedLView: (a) => ['lView', 'TNode#' + a[1].index, a[2] && typeof a[2] === 'object' && '$index' in a[2] ? `RepeaterContext(${val(a[2].$implicit)}, $index=${a[2].$index})` : __fmt(a[2]), '…'],
      removeLViewFromLContainer: (a) => ['LContainer', String(a[1])],
      bindingUpdated: (a) => ['lView', String(a[1]), 'old=' + __fmt(a[0][a[1]]), 'new=' + __fmt(a[2])],
      'liveCollection.attach': (a) => [String(a[0]), vid(a[1])],
      'liveCollection.detach': (a) => [String(a[0])],
      'liveCollection.create': (a) => [String(a[0]), val(a[1])],
      'liveCollection.destroy': (a) => [vid(a[0])],
      'liveCollection.updateValue': (a) => [String(a[0]), val(a[1])],
      'liveCollection.swap': (a) => [String(a[0]), String(a[1])],
      'liveCollection.move': (a) => [String(a[0]), String(a[1])],
      'liveCollection.updateIndexes': () => [],
      detectChangesInternal: () => ['lView'],
      checkNoChangesInternal: () => ['lView'],
    });
    globalThis.__fmtRet = {
      'liveCollection.detach': (r) => vid(r), 'liveCollection.create': (r) => vid(r),
      createAndRenderEmbeddedLView: (r) => vid(r), removeLViewFromLContainer: (r) => (r ? vid(r) : 'undefined'),
      initLiveItemsInTheFuture: (r) => 'Set{' + [...r].map(val).join(', ') + '}',
    };
    globalThis.__post = {
      'liveCollection.updateIndexes': (a, r) => undefined,
    };
  });
  const res = [];
  for (const [comp, label, init, ops] of COMPS) {
    const steps = await page.evaluate((comp, init, ops) => {
      const d = window.__demo;
      const steps = [];
      let m;
      const html = () => m.host.innerHTML.replace(/ _ng\w+-\w+-c\d+=""/g, '').replace(/<!--[^>]*-->/g, '');
      const take = (label, f) => {
        __log.length = 0; __on = true;
        try { f(); } finally { __on = false; }
        steps.push({label, calls: __log.slice(), dom: html()});
      };
      const O = (id) => ({id, name: id.toUpperCase()});
      const OPS = {
        append: (a) => [...a, typeof a[0] === 'string' ? 'd' : O('d')],
        prepend: (a) => [typeof a[0] === 'string' ? 'z' : O('z'), ...a],
        swapEnds: (a) => [a[a.length - 1], ...a.slice(1, -1), a[0]],
        removeMid: (a) => a.filter((_, i) => i !== Math.floor(a.length / 2)),
        rotate: (a) => [...a.slice(1), a[0]],
        sameIdNew: (a) => a.map((x) => ({id: x.id, name: x.name.toLowerCase()})),
        clear: () => [],
        restore: () => ['a', 'b', 'c'].map(O),
        appendDup: (a) => [...a, 'a'],
        appendB: (a) => [...a, 'b'],
        sameContent: (a) => [...a],
        dedupe: (a) => [...new Set(a)],
        newObjects: (a) => a.map((x) => ({v: x.v})),
        appendObj: (a) => [...a, {v: a.length + 1}],
        removeFirst: (a) => a.slice(1),
      };
      take('初回（作成と最初の更新）', () => {
        m = d.mount(comp);
        if (init) m.ref.instance.items.set(init);
        d.appRef.tick();
      });
      const inst = m.ref.instance;
      if (!init) take('値を変えずにもう一度検査', () => { m.ref.changeDetectorRef.detectChanges(); });
      for (const [l, op] of ops) take(l, () => { inst.items.set(OPS[op](inst.items())); d.appRef.tick(); });
      m.ref.destroy();
      return steps;
    }, comp, init, ops);
    res.push({comp, label, template: templateOf(js0, comp), steps});
  }
  return {res};
});
const unesc = (s) => s.replace(/\\u0275/g, 'ɵ');
function subTemplates(comp) {
  const re = new RegExp(`\\n(?:const|function) ${comp}_(?:For|ForEmpty)_\\d+_(?:Template\\(rf, ctx\\) \\{[\\s\\S]*?\\n\\}|[^\\n]*)`, 'g');
  const re2 = new RegExp(`\\n(?:const|function) _forTrack\\d[^\\n]*`, 'g');
  return [...(js0.match(re) || []), ...(js0.match(re2) || [])].map((s) => unesc(s.trim()));
}
for (const r of out.res) {
  console.log('==', r.comp, r.label);
  console.log(r.template);
  console.log(subTemplates(r.comp).join('\n'));
  for (const s of r.steps) {
    console.log('--', s.label, '| DOM:', s.dom);
    const {first, check} = splitPasses(s.calls);
    console.log(traceText(first).replace(/^/gm, '  '));
    const cw = check.filter((c) => c.fn === 'console.warn');
    if (cw.length) console.log('  [checkNoChanges の警告] ' + cw.length);
  }
}
const SCENES = [];
for (const r of out.res) {
  r.steps.forEach((s, i) => {
    const {first, check} = splitPasses(s.calls);
    const n = (fn) => first.filter((c) => c.fn === 'liveCollection.' + fn).length;
    const warns = (xs) => xs.filter((c) => c.fn === 'console.warn').map((c) => JSON.parse(c.args[0]).match(/NG0\d+/)?.[0] ?? '?');
    const blocks = [];
    if (i === 0) blocks.push({title: 'コンパイラが書いたテンプレート関数（dev ビルドの main.js から）', text: [r.template, ...subTemplates(r.comp)].join('\n\n')});
    blocks.push({title: '1 回目の検査（字下げ = 呼び出しの深さ。liveCollection.* は LiveCollectionLContainerImpl のメソッド）', text: traceText(first) || '（呼ばれない）'});
    if (check.length) blocks.push({title: '開発モードの 2 回目の検査（checkNoChanges）', text: traceText(check)});
    SCENES.push({
      group: r.label,
      key: r.comp + (r.label.includes('最初から') ? 'Init' : '') + '-' + i,
      label: s.label,
      metrics: [
        {label: '作る / 壊す', value: `create ${n('create')} 回 / destroy ${n('destroy')} 回`},
        {label: '外す / 付ける / 値だけ', value: `detach ${n('detach')} / attach ${n('attach')} / updateValue ${n('updateValue')}`},
        {label: '警告（1 回目 / checkNoChanges）', value: `${warns(first).join(', ') || 'なし'} / ${warns(check).join(', ') || 'なし'}`},
        {label: '描いた後', value: s.dom},
      ],
      blocks,
    });
  });
}
writeData('inx-repeater', '第 6 回の記録（手元の記録のスクリプト rec-ch6.mjs を @angular/core 22.2.7 の dev ビルドと headless Chrome で走らせた出力）', {SCENES}, {RECORD_SCRIPT: './rec-ch6.mjs'});

```

## テストと直し方

- reconcile の単体は packages/core/test/render3/list\_reconciliation\_spec.ts の `describe('list reconciliation')`（:99）で、`describe('fast path')`（:100）・`describe('slow path')`（:202）・`describe('iterables')`（:291）・`describe('identity and index update')`（:373）に分かれます。
- 実行時の振る舞いは acceptance/control\_flow\_for\_spec.ts の `describe('control flow - for')`（:27）で、警告は `describe('trackBy')`（:226）の中の :345・:382・:425・:450（NG0955）と :472・:501・:529（NG0956）です。NG0955 の 3 つの it はどれも Eager のコンポーネントで、`toHaveBeenCalledTimes(1)` は checkNoChanges の 2 回目の警告を数えています。

📄 `ターミナル（8576f161ae4 の作業木で実行）`

```
git -C ../angular-fix worktree add <作業木> 8576f161ae4
cd <作業木> && pnpm install --frozen-lockfile --offline
pnpm bazel test //packages/core/test/render3:render3 \
  --nocache_test_results --test_output=all "--test_arg=--filter=^list reconciliation "
pnpm bazel test //packages/core/test/acceptance:acceptance \
  --nocache_test_results --test_output=all "--test_arg=--filter=^control flow - for "
```

📄 `出力（抜粋）`

```
//packages/core/test/render3:render3
Ran 25 of 574 specs
25 specs, 0 failures
//packages/core/test/acceptance:acceptance
Ran 41 of 2693 specs
41 specs, 0 failures
# 下の it を足しただけ
42 specs, 1 failure
  Expected spy warn to have been called with: [ <jasmine.stringContaining("key "a" at index "0" and "2"")> ] but it was never called.
# 差分も当てて、絞らずに 2 つを走らせる
574 specs, 0 failures, 2 pending specs
2694 specs, 0 failures, 3 pending specs
（2026-12-05 に実行）
```

1. **5 節を確かめる spec**

   作業木で control\_flow\_for\_spec.ts の `describe('trackBy')` に次の it（OnPush のまま、初回と末尾への追加）を足すと、`but it was never called.` で落ちました（42 specs, 1 failure）。

📄 `control_flow_for_spec.ts に足した it（作業木で実行、本家には入っていない）`

```
it('should warn about duplicated keys in an OnPush component on the first render and on appends', () => {
  @Component({
    template: `@for (item of items(); track item) {
      {{ item }}
    }`,
  })
  class TestComponent {
    items = signal(['a', 'b', 'a']);
  }

  const warn = spyOn(console, 'warn');

  const fixture = TestBed.createComponent(TestComponent);
  fixture.detectChanges();
  expect(warn).toHaveBeenCalledWith(jasmine.stringContaining(`key "a" at index "0" and "2"`));

  warn.calls.reset();
  fixture.componentInstance.items.set(['a', 'b', 'a', 'b']);
  fixture.detectChanges();
  expect(warn).toHaveBeenCalledWith(jasmine.stringContaining(`key "b" at index "1" and "3"`));
});
```

1. **直すなら：後片付けの道でも数え、2 回目では報告しない**

   後片付けの 2 つのループで `recordDuplicateKeys` を呼ぶだけだと、Eager のコンポーネントでは 1 回目と checkNoChanges の 2 回目の両方で警告が出て、既存の :345 と :382 が「2 回呼ばれた」で落ちました。報告を checkNoChanges の間は止める（`isInCheckNoChangesMode()`）ところまで入れると、上の it を含めて `control flow - for` の 42 specs、render3 の 574 specs、acceptance の 2694 specs がすべて通りました。

📄 `list_reconciliation.ts の差分（作業木で試したもの）`

```
@@ -10,6 +10,7 @@ import {setActiveConsumer, type ReactiveNode} from '@angular/core/primitives/sig
 import {TrackByFunction} from '../change_detection';
 import {formatRuntimeError, RuntimeErrorCode} from '../errors';
 
+import {isInCheckNoChangesMode} from './state';
 import {stringifyForError} from './util/stringify_utils';
 
 /**
@@ -231,6 +232,13 @@ export function reconcile<T, V>(
     // Final cleanup steps:
     // - more items in the new collection => insert
     while (liveStartIdx <= newEndIdx) {
+      if (ngDevMode) {
+        recordDuplicateKeys(
+          duplicateKeys!,
+          trackByFn(liveStartIdx, newCollection[liveStartIdx]),
+          liveStartIdx,
+        );
+      }
       createOrAttach(
         liveCollection,
         detachedItems,
@@ -301,6 +309,13 @@ export function reconcile<T, V>(
     // this is a new item as we run out of the items in the old collection - create or attach a
     // previously detached one
     while (!newIterationResult.done) {
+      if (ngDevMode) {
+        recordDuplicateKeys(
+          duplicateKeys!,
+          trackByFn(liveCollection.length, newIterationResult.value),
+          liveCollection.length,
+        );
+      }
       createOrAttach(
         liveCollection,
         detachedItems,
@@ -323,8 +338,9 @@ export function reconcile<T, V>(
     liveCollection.destroy(item);
   });
 
-  // report duplicate keys (dev mode only)
-  if (ngDevMode) {
+  // report duplicate keys (dev mode only). The `checkNoChanges` pass reconciles the same
+  // collection again, so only report during the regular change detection pass.
+  if (ngDevMode && !isInCheckNoChangesMode()) {
     let duplicatedKeysMsg = [];
     for (const [key, idxSet] of duplicateKeys!) {
       if (idxSet.size > 1) {
```

## 聞かれそうな質問

**Q. @for で先頭に 1 つ足すと、ほかの行の DOM は作り直されますか。**

track が項目を見分けられれば作り直されません。後ろから比べて一致する行は `updateValue`（値の差し替え）だけで、先頭に 1 つ作って付けます。ただし真ん中に入れたので `$index` は全部書き直されます（control\_flow.ts:444・486〜492）。

**Q. $count はいつ変わりますか。**

LContainer の長さから毎回計算する getter なので（control\_flow.ts:253〜255）、項目の数が変わるとすべての行で変わります。

**Q. NG0956 はどんなときに出ますか。**

開発モードで、track が変数そのもの（`ɵɵrepeaterTrackByIdentity`）、1 回の更新で全部を作り直し、最初のビューが「束縛つきのテキスト 1 つ」より大きいときです（control\_flow.ts:534〜538・382〜385・411〜413）。

**Q. 重複したキーがあると、いつ NG0955 が出ますか。**

主のループで両方の位置を見たときです。初回の描画と末尾に足した分は数えないので、OnPush のコンポーネントでは次に配列が変わるまで出ないことがあります（list\_reconciliation.ts:233〜242、5 節）。

**Q. @empty は毎回作り直されますか。**

いいえ。「空かどうか」を束縛の箱で比べ、変わったときだけ作るか外します（control\_flow.ts:554〜556）。

## 読み終えて

- ɵɵrepeaterCreate は LView に metadata・項目の入れ物・@empty の入れ物の 3 つを並べ、track の関数を metadata に持たせる。
- ɵɵrepeater は reconcile の後で、必要なときだけ $index を付け直し、NG0956 を判定し、@empty を出し入れする。
- reconcile は速い道で決まらないときだけ置き場とキーの集合を作り、外したビューを後で付け直す。
- NG0955 の数え上げは主のループだけで、初回と末尾の追加を数えない。Eager では checkNoChanges の 2 回目が拾い、OnPush では拾わない。

---

← 前: [@if と @switch の命令：ɵɵconditionalCreate と ɵɵconditional](05-inx-conditional.md)  
次: [要素・ng-container・ng-template の命令の読み残し](07-inx-element-container-template.md) →
