[目次](../README.md) › [テンプレートの命令の読み残し：補間・スタイル・制御フロー・要素の命令を行で埋める](README.md) › 第 9 回 / 全 12 回

# shared.ts と描画の入口の読み残し

> instructions/shared.ts・render.ts・change\_detection.ts・all.ts の未引用の部分：描画の入口から更新までの命令の順、ホストの束縛の作成モードと hostBindingOpCodes、名前の変換と DOM への書き込みの文書、束縛のメタデータ（storePropertyBindingMetadata）、ng-reflect と入力に書く 3 つの関数、loadComponentRenderer、束縛とリスナーのエラーの道、命令を集めて export する all.ts。

angular/angular · 読了 約 12 分 · 発展 · [サイトで読む（デモが動きます）](https://angular-deep-dive-cyan.vercel.app/chapter/inx-shared-render)

---

この章で分かること：shared.ts に残っていた、ホストの束縛の作成モードの呼び方、束縛のメタデータ（`storePropertyBindingMetadata`）、ng-reflect、コンポーネントのレンダラーの選び方を行で読み、描画の入口（`renderView`）から更新（`refreshView`）までの命令の順を、ホストの束縛やエラーを変えて記録で確かめます。最後に、命令を集める all.ts が何を外に出し、何を出さないかを読みます。

読む対象は packages/core/src/render3/instructions の shared.ts（未引用の部分）・render.ts・change\_detection.ts・all.ts です。`executeTemplate` と `renderView` の本体は[テンプレート関数の章](../ivy/03-ivy-template-function.md)、ディレクティブの生成と作成モードのホストの束縛は[ディレクティブの章](../ivy/14-ivy-directives.md)、`refreshView` と `processHostBindingOpCodes` は[refreshView の章](../cd/03-cd-refresh-view.md)、`setPropertyAndInputs` と `setDomProperty` は[更新モードの命令の章](../ivy/10-ivy-update-instructions.md)で読みました。

1. [1. {{ }} の命令](01-inx-interpolation.md)
2. [2. 属性やプロパティの中の補間](02-inx-value-interpolation.md)
3. [3. スタイルとクラスの命令の入口](03-inx-styling-entry.md)
4. [4. スタイルの束縛の残り](04-inx-styling-maps.md)
5. [5. @if と @switch の命令](05-inx-conditional.md)
6. [6. @for の命令](06-inx-repeater.md)
7. [7. 要素・ng-container・ng-template](07-inx-element-container-template.md)
8. [8. 要素とプロパティの検査](08-inx-element-validation.md)
9. **9. shared.ts と描画の入口**（この章）
10. [10. control の命令](10-inx-control.md)
11. [11. リスナーと小さな命令](11-inx-listener-misc.md)
12. [12. spec と issue](12-inx-tests-issues.md)

## 1. 描画の入口：記録で見る呼び出しの順

📄 `angular/packages/core/src/render3/instructions/render.ts` L85–92 （▶ の行: 87–91）

```ts
85 │ 
86 │ /**
87 ▶  * Processes a view in the creation mode. This includes a number of steps in a specific order:
88 ▶  * - creating view query functions (if any);
89 ▶  * - executing a template function in the creation mode;
90 ▶  * - updating static queries (if any);
91 ▶  * - creating child components defined in a given view.
92 │  */
```

`renderView` の文書は、作成モードの手順を 88〜91 行目の 4 つ（view query の作成 → テンプレート関数を作成モードで → 静的な query → 子コンポーネント）と書いています。デモの「\[title\] と {{ }}（DOM だけ）」を起動したときの記録は、この順そのままです。

- `renderView` — Root — *ルートのビュー（テンプレートなし）*
  - `renderComponent(hostIdx=0)` — render.ts:32
    - `renderView` — Component SPlain\_Template
      - `executeTemplate(Create)` — shared.ts:86 — *ɵɵdomElementStart など*
- `refreshView` — Root — *ApplicationRef.tick から*
  - `processHostBindingOpCodes` — opCodes=null
  - `refreshView` — Component SPlain\_Template
    - `executeTemplate(Update)` — shared.ts:86
      - `setDomProperty('title')` → `storePropertyBindingMetadata('title', 2)` — ɵɵdomProperty から
    - `processHostBindingOpCodes` — opCodes=null

「n を 1 増やす」を押すと、ルートは飛ばして `refreshView(SPlain_Template)` だけが動き（signal が変わったビューだけを辿る、[対象を絞った走査の章](../cd/06-cd-targeted-traversal.md)）、`[title]` は値が同じなので `setDomProperty` は呼ばれません（`bindingUpdated` が false）。

## 2. ホストの束縛：作成モードと更新モード

📄 `angular/packages/core/src/render3/instructions/shared.ts` L442–458 （▶ の行: 449–451, 456–457）

```ts
442 │ 
443 │ /**
444 │  * Invoke the host bindings in creation mode.
445 │  *
446 │  * @param def `DirectiveDef` which may contain the `hostBindings` function.
447 │  * @param directive Instance of directive.
448 │  */
449 ▶ export function invokeHostBindingsInCreationMode(def: DirectiveDef<any>, directive: any) {
450 ▶   if (def.hostBindings !== null) {
451 ▶     def.hostBindings!(RenderFlags.Create, directive);
452 │   }
453 │ }
454 │ 
455 │ /**
456 ▶  * Matches the current node against all available selectors.
457 ▶  * If a component is matched (at most one), it is returned in first position in the array.
458 │  */
```

作成モードでは、要素ごとに `invokeDirectivesHostBindings`（shared.ts:422〜441、[ディレクティブの章](../ivy/14-ivy-directives.md)の 7 節）がディレクティブを順に回し、この 449〜453 行目が `hostBindings` を `RenderFlags.Create` で呼びます。呼ぶ側の条件（shared.ts:433）は「hostBindings・hostVars・hostAttrs のどれか」ですが、ここで `hostBindings !== null` をもう一度確かめます。456〜457 行目のとおり、照合の結果でコンポーネントは必ず先頭です。

デモの「コンポーネント + ディレクティブ 2 つ」では、`invokeDirectivesHostBindings(directives=3)` のあと `_SChild`・`_HostA`・`_HostB` の順に呼ばれました。テンプレートでは `hostA hostB` と書いても、コンポーネントの `SChild` が先です。作成モードの hostBindings 関数は、どれも `if (rf & 2)` の更新の部分しか持たないので、ここでは何も書きません。

📄 `angular/packages/core/src/render3/instructions/change_detection.ts` L573–582 （▶ の行: 577–578）

```ts
573 │ 
574 │ /**
575 │  * Invoke `HostBindingsFunction`s for view.
576 │  *
577 ▶  * This methods executes `TView.hostBindingOpCodes`. It is used to execute the
578 ▶  * `HostBindingsFunction`s associated with the current `LView`.
579 │  *
580 │  * @param tView Current `TView`.
581 │  * @param lView Current `LView`.
582 │  */
```

更新モードは `tView.hostBindingOpCodes` を読む関数です（本体は[refreshView の章](../cd/03-cd-refresh-view.md)）。記録した命令列は次のとおりでした。

| 場面 | hostBindingOpCodes | 読み方 |
| --- | --- | --- |
| ディレクティブ 1 つ | `[-29, 40, 41, HostA_HostBindings]` | -29 = ~28 で要素（slot 0）を選ぶ。ディレクティブは LView の 40（slot 12）、束縛の根は 41（slot 13） |
| コンポーネント + 2 つ | `[-29, 39, 42, SChild_…, 40, 43, HostA_…, 41, 46, HostB_…]` | 要素は 1 回だけ選び、3 つ組が 3 回続く。束縛の根は 42・43・46 |

![デモの「コンポーネント + ディレクティブ 2 つ」の hostBindingOpCodes。負の数で要素を選び、続く 3 つ組（ディレクティブの位置・束縛の根・関数）ごとに hostBindings 関数を更新モードで呼ぶ。束縛の根は LView の束縛の区画の中で、各ディレクティブのマスの先頭を指す。](../assets/inx-shared-render-1.svg)

*デモの「コンポーネント + ディレクティブ 2 つ」の hostBindingOpCodes。負の数で要素を選び、続く 3 つ組（ディレクティブの位置・束縛の根・関数）ごとに hostBindings 関数を更新モードで呼ぶ。束縛の根は LView の束縛の区画の中で、各ディレクティブのマスの先頭を指す。*

束縛の根の間隔はホストの束縛のマスの数です。`SChild` は `[attr.role]` の 1 つ、`HostA` は `[attr.data-a]` の 1 つと `[class.on]` の 2 つ（クラスの束縛は値と前後のつながりで 2 マス）、で 43→46 と 3 空きます。3 つ組を足すのは view/directives.ts:485〜509 の `registerHostBindingOpCodes` です。

## 3. プロパティを書く：名前の変換と DOM への書き込みの文書

📄 `angular/packages/core/src/render3/instructions/shared.ts` L230–239 （▶ の行: 232, 234–236, 238）

```ts
230 │ 
231 │ /**
232 ▶  * Mapping between attributes names that don't correspond to their element property names.
233 │  *
234 ▶  * Performance note: this function is written as a series of if checks (instead of, say, a property
235 ▶  * object lookup) for performance reasons - the series of `if` checks seems to be the fastest way of
236 ▶  * mapping property names. Do NOT change without benchmarking.
237 │  *
238 ▶  * Note: this mapping has to be kept in sync with the equivalent mappings in the compiler.
239 │  */
```

`mapPropName`（shared.ts:240〜248、[更新モードの命令の章](../ivy/10-ivy-update-instructions.md)）の文書です。234〜236 行目は「表を引くより if を並べる方が速いので、ベンチマークなしに変えるな」、238 行目は「コンパイラの同じ対応表と揃えておくこと」です。コンパイラ側の表は compiler/src/schema/dom\_element\_schema\_registry.ts:274〜 の `_ATTR_TO_PROP` で、先頭の 6 つ（class・for・formaction・innerHtml・readonly・tabindex）が同じです。コンパイラの表には、そのあとに aria-\* の対応が続きます。

📄 `angular/packages/core/src/render3/instructions/shared.ts` L275–284 （▶ の行: 277, 283）

```ts
275 │ 
276 │ /**
277 ▶  * Sets a DOM property on a specific node.
278 │  * @param tNode TNode on which to set the value.
279 │  * @param lView View in which the node is located.
280 │  * @param propName Name of the property.
281 │  * @param value Value to set on the property.
282 │  * @param renderer Renderer to use when setting the property.
283 ▶  * @param sanitizer Function used to sanitize the value before setting it.
284 │  */
```

`setDomProperty` は「要素なら検査して書く、コンテナなら検査だけ」の関数でした（shared.ts:285〜316、検査は[前章](08-inx-element-validation.md)）。デモの「入力に向かう \[title\] と DOM に向かう \[title\]」では、同じ `[title]` でも、`withTitle` が付いた要素は `setPropertyAndInputs` の `hasSetInput=true` で入力に書いて終わり、もう 1 つの要素は `hasSetInput=false` から `setDomProperty` に進みます。

## 4. 束縛のメタデータ：storePropertyBindingMetadata

📄 `angular/packages/core/src/render3/instructions/shared.ts` L635–667 （▶ の行: 641, 643, 647–649, 651–653）

```ts
635 │ 
636 │ ///////////////////////////////
637 │ //// Bindings & interpolations
638 │ ///////////////////////////////
639 │ 
640 │ /**
641 ▶  * Stores meta-data for a property binding to be used by TestBed's `DebugElement.properties`.
642 │  *
643 ▶  * In order to support TestBed's `DebugElement.properties` we need to save, for each binding:
644 │  * - a bound property name;
645 │  * - a static parts of interpolated strings;
646 │  *
647 ▶  * A given property metadata is saved at the binding's index in the `TView.data` (in other words, a
648 ▶  * property binding metadata will be stored in `TView.data` at the same index as a bound value in
649 ▶  * `LView`). Metadata are represented as `INTERPOLATION_DELIMITER`-delimited string with the
650 │  * following format:
651 ▶  * - `propertyName` for bound properties;
652 ▶  * - `propertyName�prefix�interpolation_static_part1�..interpolation_static_partN�suffix` for
653 ▶  * interpolated properties.
654 │  *
655 │  * @param tData `TData` where meta-data will be saved;
656 │  * @param tNode `TNode` that is a target of the binding;
657 │  * @param propertyName bound property name;
658 │  * @param bindingIndex binding index in `LView`
659 │  * @param interpolationParts static interpolation parts (for property interpolations)
660 │  */
661 │ export function storePropertyBindingMetadata(
662 │   tData: TData,
663 │   tNode: TNode,
664 │   propertyName: string,
665 │   bindingIndex: number,
666 │   ...interpolationParts: string[]
667 │ ) {
```

1. **641 行目：何のためか**

   TestBed の `DebugElement.properties` のためです。束縛したプロパティの名前を、LView の値と同じ番号の `TView.data` に置きます（647〜649 行目）。
2. **651〜653 行目：形**

   普通の束縛は `propertyName`、補間は名前と静的な部分を `�`（`INTERPOLATION_DELIMITER`）でつないだ文字列です。
3. **本体（shared.ts:668〜683）：入力に向かう束縛は置かない**

   `tData[bindingIndex] === null` のときだけ、入力でもホストディレクティブの入力でもない名前を置きます（本体の引用は[型紙の章](../ivy/07-ivy-blueprint.md)）。

記録ではこの差が見えます。デモの「入力に向かう…」で「t を変える」を押すと、DOM に向かう束縛（slot 5）は `tDataIsNull=false`（1 回目で置いた）ですが、入力に向かう束縛（slot 4）は毎回 `tDataIsNull=true` のままで、更新のたびに shared.ts:672 の判定まで来ます。どちらも `ngDevMode` のときだけ呼ばれます（dom\_property.ts:44 など）。

本体の 668〜670 行目のコメントは「最初の更新パスという概念が無いので、メタデータの有無で決める」ですが、`TView.firstUpdatePass`（interfaces/view.ts:667）は 91147ade2e0（2019-10-29、#31270）で入っています。このコメントを書いた a383a5a1653（2019-09-03、#32457）の 2 か月後です（第 12 回の表に入れます）。

## 5. 入力と ng-reflect：setNgReflectProperties と入力の文書

📄 `angular/packages/core/src/render3/instructions/shared.ts` L349–385 （▶ の行: 357–359, 362–363, 365, 370, 374–375, 378）

```ts
349 │ 
350 │ export function setNgReflectProperties(
351 │   lView: LView,
352 │   tView: TView,
353 │   tNode: TNode,
354 │   publicName: string,
355 │   value: any,
356 │ ) {
357 ▶   const environment = lView[ENVIRONMENT];
358 ▶   if (!environment.ngReflect || !(tNode.type & (TNodeType.AnyRNode | TNodeType.Container))) {
359 ▶     return;
360 │   }
361 │ 
362 ▶   const inputConfig = tNode.inputs?.[publicName];
363 ▶   const hostInputConfig = tNode.hostDirectiveInputs?.[publicName];
364 │ 
365 ▶   if (hostInputConfig) {
366 │     for (let i = 0; i < hostInputConfig.length; i += 2) {
367 │       const index = hostInputConfig[i] as number;
368 │       const publicName = hostInputConfig[i + 1] as string;
369 │       const def = tView.data[index] as DirectiveDef<unknown>;
370 ▶       setNgReflectProperty(lView, tNode, def.inputs[publicName][0], value);
371 │     }
372 │   }
373 │ 
374 ▶   // Note: we set the private name of the input as the reflected property, not the public one.
375 ▶   if (inputConfig) {
376 │     for (const index of inputConfig) {
377 │       const def = tView.data[index] as DirectiveDef<unknown>;
378 ▶       setNgReflectProperty(lView, tNode, def.inputs[publicName][0], value);
379 │     }
380 │   }
381 │ }
382 │ 
383 │ /**
384 │  * Instantiate all the directives that were previously resolved on the current node.
385 │  */
```

358 行目、`ng-reflect-*` の属性は環境の `ngReflect` が真のとき、要素かコンテナのときだけ書きます。365〜372 行目でホストディレクティブの入力、375〜380 行目で普通の入力について、374 行目のコメントのとおり**公開名ではなく内部名**（`def.inputs[publicName][0]`）で属性を作ります。ngReflect は 22 では既定で無効で、`provideNgReflectAttributes()` で有効になります（環境に入れるのは component\_ref.ts:163〜166）。

デモの「同じものに provideNgReflectAttributes()」は、入力に書いた直後に `setNgReflectProperties('title')` が呼ばれ、DOM に `ng-reflect-title="t0"` が付きました。provider を付けない場面でも関数は呼ばれ、359 行目の `return` で戻ります（記録の「ngReflect が無効で戻る」）。ng-reflect の全体は[属性とプロパティの章](../domr/05-domr-attributes-properties.md)の 6 節です。

📄 `angular/packages/core/src/render3/instructions/shared.ts` L543–552 （▶ の行: 545, 548）

```ts
543 │ 
544 │ /**
545 ▶  * Sets initial input properties on directive instances from attribute data
546 │  *
547 │  * @param lView Current LView that is being processed.
548 ▶  * @param directiveIndex Index of the directive in directives array
549 │  * @param instance Instance of the directive on which to set the initial inputs
550 │  * @param def The directive def that contains the list of inputs
551 │  * @param tNode The static data for this node
552 │  */
```

📄 `angular/packages/core/src/render3/instructions/shared.ts` L720–729 （▶ の行: 722, 727）

```ts
720 │ 
721 │ /**
722 ▶  * Set all directive inputs with the specific public name on the node.
723 │  *
724 │  * @param tNode TNode on which the input is being set.
725 │  * @param tView Current TView
726 │  * @param lView `LView` which contains the directives.
727 ▶  * @param publicName Public name of the input being set.
728 │  * @param value Value to set.
729 │  */
```

📄 `angular/packages/core/src/render3/instructions/shared.ts` L764–781 （▶ の行: 766, 770, 774, 781）

```ts
764 │ 
765 │ /**
766 ▶  * Sets an input value only on a specific directive and its host directives.
767 │  * @param tNode TNode on which the input is being set.
768 │  * @param tView Current TView
769 │  * @param lView `LView` which contains the directives.
770 ▶  * @param target Directive on which to set the input.
771 │  * @param publicName Public name of the input being set.
772 │  * @param value Value to set.
773 │  */
774 ▶ export function setDirectiveInput(
775 │   tNode: TNode,
776 │   tView: TView,
777 │   lView: LView,
778 │   target: DirectiveDef<unknown>,
779 │   publicName: string,
780 │   value: unknown,
781 ▶ ): boolean {
```

入力に書く関数は 3 つです。`setInputsFromAttrs`（545 行目）は静的な属性から初期値を、`setAllInputsForProperty`（722 行目）は同じ公開名の入力を**すべて**、`setDirectiveInput`（766 行目）は**特定のディレクティブとそのホストディレクティブだけ**に書きます。最後のものは `createComponent` の `bindings` や [次章](10-inx-control.md)の control の命令が使います。本体は[ディレクティブの章](../ivy/14-ivy-directives.md)の 6・8 節です。

## 6. どのレンダラーで書くか：loadComponentRenderer

📄 `angular/packages/core/src/render3/instructions/shared.ts` L686–705 （▶ の行: 687, 694–695, 700–701, 703）

```ts
686 │  * There are cases where the sub component's renderer needs to be included
687 ▶  * instead of the current renderer (see the componentSyntheticHost* instructions).
688 │  */
689 │ export function loadComponentRenderer(
690 │   currentDef: DirectiveDef<any> | null,
691 │   tNode: TNode,
692 │   lView: LView,
693 │ ): Renderer {
694 ▶   // TODO(FW-2043): the `currentDef` is null when host bindings are invoked while creating root
695 ▶   // component (see packages/core/src/render3/component.ts). This is not consistent with the process
696 │   // of creating inner components, when current directive index is available in the state. In order
697 │   // to avoid relying on current def being `null` (thus special-casing root component creation), the
698 │   // process of creating root component should be unified with the process of creating inner
699 │   // components.
700 ▶   if (currentDef === null || isComponentDef(currentDef)) {
701 ▶     lView = unwrapLView(lView[tNode.index])!;
702 │   }
703 ▶   return lView[RENDERER];
704 │ }
705 │ 
```

ホストの束縛は普通、親のビューのレンダラーで書きます。旧来のアニメーションのトリガー（`@HostBinding('@foo')`）だけは、トリガーを定義した子コンポーネントのレンダラーで書く必要があり、`ɵɵsyntheticHostProperty` と `ɵɵsyntheticHostListener` がこの関数を呼びます（[前章](08-inx-element-validation.md)の 7 節）。700〜702 行目、いまのディレクティブがコンポーネント（あるいは `null`）なら、`lView[tNode.index]` を `unwrapLView` して子コンポーネントのビューのレンダラーを返します。694〜699 行目の TODO（FW-2043）は、ルートのコンポーネントを作るとき `currentDef` が null になる特別扱いを、普通のコンポーネントと揃えたいというものです。

📄 `angular/packages/core/src/render3/instructions/shared.ts` L153–161 （▶ の行: 155, 158–159）

```ts
153 │ 
154 │ /**
155 ▶  * Locates the host native element, used for bootstrapping existing nodes into rendering pipeline.
156 │  *
157 │  * @param renderer the renderer used to locate the element.
158 ▶  * @param elementOrSelector Render element or CSS selector to locate the element.
159 ▶  * @param encapsulation View Encapsulation defined for component that requests host element.
160 │  * @param injector Root view injector instance.
161 │  */
```

📄 `angular/packages/core/src/render3/instructions/shared.ts` L186–192 （▶ の行: 188–189）

```ts
186 │ 
187 │ /**
188 ▶  * Applies any root element transformations that are needed. If hydration is enabled,
189 ▶  * this will process corrupted text nodes.
190 │  *
191 │  * @param rootElement the app root HTML Element
192 │  */
```

ブートのときのホスト要素の探し方（`locateHostElement`）と、ハイドレーションのときに壊れたテキストのノードを直す `applyRootElementTransform` の文書です。本体は[ApplicationRef の章](../boot/10-boot-application-ref.md)と[ハイドレーションの章](../platform/07-hydration-provide.md)で読みました。

## 7. エラーはどこへ行くか：束縛とリスナー

デモの「エラー」の 2 つの場面で、記録の違いをまとめます。

|   | 束縛の式が投げる | リスナーが投げる |
| --- | --- | --- |
| 記録の最後 | `executeTemplate(Update)` で止まる。`processHostBindingOpCodes` も来ない | `handleUncaughtError` → そのあと普通に `refreshView` |
| 拾う関数 | 変更検知の外側（ApplicationRef の tick）が ErrorHandler に渡す | shared.ts:707 の `handleUncaughtError`（view/listeners.ts:94 から） |
| コンソール | `ERROR Error: boom in binding` | `ERROR Error: boom in listener` |
| DOM | 前の値のまま（`ok`） | 変わらない |

`handleUncaughtError`（shared.ts:706〜719、[テストとエラーの章](../testing/12-testing-errors.md)）は、リスナーと @defer の中のエラーのための関数で、束縛のエラーには使われません。束縛のエラーの道は[エラーの境界の章](../err/04-err-boundary-runtime.md)の 4 節です。

## 8. 命令を集める all.ts

📄 `angular/packages/core/src/render3/instructions/all.ts` L9–27 （▶ の行: 10, 12, 18–20, 23–24, 26）

```ts
 9 │ /*
10 ▶  * This file re-exports all symbols contained in this directory.
11 │  *
12 ▶  * Why is this file not `index.ts`?
13 │  *
14 │  * There seems to be an inconsistent path resolution of an `index.ts` file
15 │  * when only the parent directory is referenced. This could be due to the
16 │  * node module resolution configuration differing from rollup and/or typescript.
17 │  *
18 ▶  * With commit
19 ▶  * https://github.com/angular/angular/commit/d5e3f2c64bd13ce83e7c70788b7fc514ca4a9918
20 ▶  * the `instructions.ts` file was moved to `instructions/instructions.ts` and an
21 │  * `index.ts` file was used to re-export everything. Having had file names that were
22 │  * importing from `instructions' directly (not the from the sub file or the `index.ts`
23 ▶  * file) caused strange CI issues. `index.ts` had to be renamed to `all.ts` for this
24 ▶  * to work.
25 │  *
26 ▶  * Jira Issue = FW-1184
27 │  */
```

📄 `angular/packages/core/src/render3/instructions/all.ts` L28–48 （▶ の行: 28, 43–48）

```ts
28 ▶ export * from '../../defer/instructions';
29 │ export * from './advance';
30 │ export * from './aria_property';
31 │ export * from './attribute';
32 │ export * from './animation';
33 │ export * from './change_detection';
34 │ export * from './component_instance';
35 │ export * from './control';
36 │ export * from './control_flow';
37 │ export * from './boundary';
38 │ export * from './di';
39 │ export * from './di_attr';
40 │ export * from './element';
41 │ export * from './element_container';
42 │ export * from './foreign_component';
43 ▶ export {
44 ▶   ɵgetUnknownElementStrictMode,
45 ▶   ɵgetUnknownPropertyStrictMode,
46 ▶   ɵsetUnknownElementStrictMode,
47 ▶   ɵsetUnknownPropertyStrictMode,
48 ▶ } from './element_validation';
```

📄 `angular/packages/core/src/render3/instructions/all.ts` L49–68 （▶ の行: 49, 66, 68）

```ts
49 ▶ export * from './get_current_view';
50 │ export * from './dom_property';
51 │ export * from './i18n';
52 │ export * from './listener';
53 │ export * from './namespace';
54 │ export * from './next_context';
55 │ export * from './projection';
56 │ export * from './property';
57 │ export * from './queries';
58 │ export * from './queries_signals';
59 │ export * from './storage';
60 │ export * from './styling';
61 │ export * from './template';
62 │ export * from './text';
63 │ export * from './text_interpolation';
64 │ export * from './two_way';
65 │ export * from './let_declaration';
66 ▶ export * from './attach_source_locations';
67 │ export * from './value_interpolation';
68 ▶ export * from './arrow_function';
```

10〜24 行目のコメントは、なぜ `index.ts` ではないかです。d5e3f2c64bd で `instructions.ts` をディレクトリに移し `index.ts` で再 export したところ、ディレクトリを参照したときの解決が rollup と TypeScript で食い違い CI が壊れたので、`all.ts` に改名しました（26 行目の FW-1184）。22 行目の「not the from」は語の誤りです。

28 行目で @defer の命令も一緒に出し、43〜48 行目の element\_validation.ts だけは `*` ではなく strict モードの 4 つの関数に絞っています（`validateElementIsKnown` などは外に出さない）。ディレクトリの中で all.ts が出さないファイルは interpolation.ts・mark\_view\_dirty.ts・render.ts・shared.ts・write\_to\_directive\_input.ts の 5 つで、どれも命令ではなく内部の関数だけのファイルです。これを読み込むのは render3/index.ts:176（公開の `ɵɵ` の一覧）と、di\_setup.ts・pipe.ts の `ɵɵdirectiveInject` です。

## 9. デモ：命令の呼び出しの順を切り替えて見る

> **🧪 記録：@angular/core 22.2.7 で、ホストの束縛・入力・エラーを変えて描画と更新をしたとき**
>
> 記録のスクリプト ch9.mjs が、描画の入口（`renderView`・`renderComponent`・`refreshView`・`executeTemplate`）、ホストの束縛、プロパティの書き込み、エラーの関数にログポイントを置きました。段階のボタンで、最初の描画と、操作のあとの更新を切り替えます。
>
> ▶ [このデモはサイトで動かせます](https://angular-deep-dive-cyan.vercel.app/chapter/inx-shared-render)

📄 `記録のスクリプト ch9.mjs（共通部分は第 7 回の lib.mjs）`

```
// 第 9 回の記録：描画の入口・テンプレート関数の実行・ホストの束縛・プロパティの書き込み
import fs from 'node:fs';
import {record, scrub} from './lib.mjs';

const nm = (f) => `(${f} && ${f}.name) || '?'`;
const probes = [
  {fn: 'renderComponent', expr: `__rec('renderComponent', {hostIdx: componentHostIdx - 28})`},
  {fn: 'renderView', expr: `__rec('renderView', {view: ['Root','Component','Embedded'][tView.type], template: ${nm('tView.template')}, firstCreatePass: tView.firstCreatePass})`},
  {fn: 'refreshView', expr: `__rec('refreshView', {view: ['Root','Component','Embedded'][tView.type], template: ${nm('templateFn')}})`},
  {fn: 'executeTemplate', expr: `__rec('  executeTemplate', {rf: rf === 1 ? 'Create' : 'Update', template: templateFn.name})`},
  {fn: 'invokeDirectivesHostBindings', expr: `__rec('  invokeDirectivesHostBindings', {element: tNode.index - 28, directives: tNode.directiveEnd - tNode.directiveStart})`},
  {fn: 'invokeHostBindingsInCreationMode', expr: `__rec('    invokeHostBindingsInCreationMode', {directive: def.type.name, hasHostBindings: def.hostBindings !== null})`},
  {fn: 'processHostBindingOpCodes', at: 'setBindingRootForHostBindings(bindingRootIndx, directiveIdx);', expr: `__rec('  processHostBindingOpCodes の 1 組', {directiveIdx: directiveIdx - 28, bindingRoot: bindingRootIndx - 28, hostFn: hostBindingFn.name})`},
  {fn: 'processHostBindingOpCodes', at: 'if (hostBindingOpCodes === null) return;', expr: `__rec('  processHostBindingOpCodes', {opCodes: hostBindingOpCodes === null ? null : JSON.stringify(hostBindingOpCodes.map(x => typeof x === 'function' ? x.name : x))})`},
  {fn: 'setPropertyAndInputs', at: 'if (hasSetInput) {', expr: `__rec('    setPropertyAndInputs', {propName, hasSetInput})`},
  {fn: 'setDomProperty', expr: `__rec('    setDomProperty', {propName, value: String(value)})`},
  {fn: 'storePropertyBindingMetadata', expr: `__rec('    storePropertyBindingMetadata', {propertyName, bindingIndex: bindingIndex - 28, tDataIsNull: tData[bindingIndex] === null})`},
  {fn: 'elementAttributeInternal', expr: `__rec('    elementAttributeInternal', {name, value: String(value)})`},
  {fn: 'setNgReflectProperties', at: 'const inputConfig', expr: `__rec('    setNgReflectProperties', {publicName, value: String(value)})`},
  {fn: 'setNgReflectProperties', at: 'return;', expr: `__rec('    setNgReflectProperties（ngReflect が無効で戻る）', {publicName})`},
  {fn: 'handleUncaughtError', expr: `__rec('handleUncaughtError', {error: String(error)})`},
];
const scenes = [
  {key: 's-plain', actions: ['n を 1 増やす']},
  {key: 's-input', actions: ['t を変える']},
  {key: 's-reflect', actions: ['t を変える']},
  {key: 's-host', actions: ['n を 1 増やす']},
  {key: 's-host-many', actions: ['n を 1 増やす']},
  {key: 's-throw', actions: ['束縛で例外を投げさせる']},
  {key: 's-listener-throw', actions: ['ボタンを押す（リスナーで例外）']},
];
const out = await record({dist: '../app/dist/app/browser', port: 8873, probes, scenes});
fs.writeFileSync('ch9.json', scrub(JSON.stringify(out, null, 1)));
for (const s of out) {
  console.log('==', s.key);
  for (const st of s.steps) { console.log('#', st.label); for (const l of st.log) console.log(JSON.stringify(l)); console.log('DOM', st.dom.trim()); for (const c of st.console) console.log('CONSOLE', c.type, c.text.slice(0, 300)); }
  for (const src of s.sources) console.log('--', src.name, '\n' + src.text);
}

```

22.2.7 の bundle とソースの比較では、この章の関数は `setDomProperty` と `elementAttributeInternal` にだけ違いがありました（22.2.7 は img と video の `src` を `unwrapImgVideoSrcValue` で包む。新しい本家にも同じ変更があり、v23 で外す TODO 付き）。記録の場面には img と video は無いので、記録には影響しません。

## テストと直し方

- test/acceptance/host\_binding\_spec.ts の `describe('host bindings')`（:40）が作成モードと更新モードのホストの束縛を、`it('should render host bindings on the root component')`（:46）がルートの特別扱いを確かめます。
- test/debug/debug\_node\_spec.ts の `describe('properties')`（:907）の `it('should include interpolated properties in the properties map')`（:937）と `it('should not include directive-shadowed properties in the properties map')`（:956）が、4 節のメタデータの形と「入力に向かう束縛は置かない」を固めます。
- test/render3 の target は shared.ts を直接呼ぶ spec を持ちません（instructions/shared\_spec.ts は styling の道具）。今回は target 全体を走らせました。

📄 `ターミナル（作業木で実行）`

```
cd <作業木>   # 8576f161ae4 から作った angular-fix の作業木
pnpm bazel test //packages/core/test/acceptance:acceptance \
  --nocache_test_results --test_output=all '--test_arg=--filter=host bindings'
pnpm bazel test //packages/core/test/render3:render3 --nocache_test_results --test_output=all
```

📄 `出力（2026-12-05 に実行）`

```
Ran 100 of 2693 specs
100 specs, 0 failures
//packages/core/test/acceptance:acceptance                               PASSED in 1.7s

574 specs, 0 failures, 2 pending specs
//packages/core/test/render3:render3                                     PASSED in 1.7s
```

1. **古いコメントなら**

   shared.ts:668〜670 の「first update pass が無い」は、いまの `TView.firstUpdatePass` と合いません。ただ、入力に向かう束縛は意図して置かないので、判定を `firstUpdatePass` に変えると「毎回 shared.ts:672 まで来る」は無くなる代わりに、入力に向かう束縛を区別する別の印が要ります。直すならまずコメントです。
2. **文書の誤字なら**

   all.ts:22、shared.ts:265（propcessing）です。spec は要りません。

## 聞かれそうな質問

**Q. ホストの束縛の関数は、作成モードと更新モードでどこから呼ばれますか。**

作成モードは要素ごとに invokeDirectivesHostBindings → invokeHostBindingsInCreationMode（shared.ts:449〜453）、更新モードは refreshView の中の processHostBindingOpCodes（change\_detection.ts:583）が hostBindingOpCodes の 3 つ組を順に読んで呼びます。

**Q. 1 つの要素にコンポーネントとディレクティブがあるとき、どの順に動きますか。**

照合の結果でコンポーネントが先頭に置かれ（shared.ts:456〜457・488）、作成モードも hostBindingOpCodes もその順です。記録では SChild → HostA → HostB でした。

**Q. DebugElement.properties は、どこから値を取りますか。**

storePropertyBindingMetadata が TView.data に置いた名前（641〜653 行目）を手がかりに、LView の同じ番号の値を読みます。入力に向かう束縛は置かれないので出てきません。

**Q. ng-reflect-\* の属性が付かないのはなぜですか。**

22 では既定で無効だからです。setNgReflectProperties は呼ばれますが、環境の ngReflect が偽なので 358〜359 行目で戻ります。provideNgReflectAttributes() で有効になります。

**Q. all.ts は何のためにありますか。**

命令をまとめて再 export するファイルです。index.ts という名前だと解決が食い違ったため all.ts になりました（10〜24 行目）。内部の関数だけのファイル（shared.ts など）は出しません。

## 読み終えて

- 作成モードは renderView → executeTemplate(Create)、更新モードは refreshView → executeTemplate(Update) → processHostBindingOpCodes の順で、記録もその通りでした。
- ホストの束縛は、照合の順（コンポーネントが先）に、要素ごとの 3 つ組で更新されます。束縛の根の間隔は各ディレクティブのホストの束縛のマスの数です。
- 束縛のメタデータは DebugElement のための開発モードだけの仕組みで、入力に向かう束縛は置かないので毎回判定に来ます。そのコメントは古くなっています。
- 束縛のエラーとリスナーのエラーは、ErrorHandler に届くまでの道が違います。

---

← 前: [知らない要素とプロパティの検査、DOM のプロパティの命令](08-inx-element-validation.md)  
次: [signal forms の control の命令：ɵɵcontrolCreate と ɵɵcontrol](10-inx-control.md) →
