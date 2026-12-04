[目次](../README.md) › [テンプレートの命令の読み残し：補間・スタイル・制御フロー・要素の命令を行で埋める](README.md) › 第 10 回 / 全 12 回

# signal forms の control の命令：ɵɵcontrolCreate と ɵɵcontrol

> instructions/control.ts の未引用の部分：\[formField\] の束縛で作る ɵɵcontrolCreate、窓口 ControlDirectiveHostImpl、ネイティブの要素・カスタムのコントロール・ControlValueAccessor の 3 つの道の記録、消えた listenToDom、ホストディレクティブの入力に書くときの名前（別名で公開した name が上書きされる不具合の再現と修正）、カスタムのコントロールの入力の表とホストディレクティブの model の見つけ方。

angular/angular · 読了 約 12 分 · 発展 · [サイトで読む（デモが動きます）](https://angular-deep-dive-cyan.vercel.app/chapter/inx-control)

---

この章で分かること：`[formField]` を書いた要素で、コンパイラが出す `ɵɵcontrolCreate` が「制御ディレクティブ」を探して `ControlDirectiveHostImpl` を渡すまでと、その受け渡しの窓口（ホストの API）のうち、まだ読んでいない部分を行で読みます。ネイティブの input・カスタムのコントロール・ControlValueAccessor（CVA）の 3 つの道を記録で並べ、**別名で公開したホストディレクティブの `name` が上書きされる**入力を、作業木の spec で再現して直します。

読む対象は packages/core/src/render3/instructions/control.ts の未引用の部分です。`ɵɵcontrol`（control.ts:69〜89）は[signal forms の章](../signals/17-signal-forms.md)、初回パスで制御ディレクティブとカスタムのコントロールを見つける `initializeControlFirstCreatePass`（control.ts:309〜336）と `initializeCustomControlStatus` の前半は[FormField の章](../sfd/01-sfd-form-field.md)、カスタムのコントロールの model と output は[カスタムコントロールの章](../sfd/04-sfd-custom-control.md)、`setInputOnDirectives` の前半と `name` の predicate は[CVA の章](../sfd/05-sfd-cva.md)で読みました。

1. [1. {{ }} の命令](01-inx-interpolation.md)
2. [2. 属性やプロパティの中の補間](02-inx-value-interpolation.md)
3. [3. スタイルとクラスの命令の入口](03-inx-styling-entry.md)
4. [4. スタイルの束縛の残り](04-inx-styling-maps.md)
5. [5. @if と @switch の命令](05-inx-conditional.md)
6. [6. @for の命令](06-inx-repeater.md)
7. [7. 要素・ng-container・ng-template](07-inx-element-container-template.md)
8. [8. 要素とプロパティの検査](08-inx-element-validation.md)
9. [9. shared.ts と描画の入口](09-inx-shared-render.md)
10. **10. control の命令**（この章）
11. [11. リスナーと小さな命令](11-inx-listener-misc.md)
12. [12. spec と issue](12-inx-tests-issues.md)

## 1. ɵɵcontrolCreate：作るときに 1 回

📄 `angular/packages/core/src/render3/instructions/control.ts` L32–62 （▶ の行: 41–42, 48, 50–51, 54–55, 57, 59–61）

```ts
32 │ /**
33 │  * Possibly sets up a {@link ɵFormFieldDirective} to manage a native or custom form control.
34 │  *
35 │  * Setup occurs if a `field` input is bound to a {@link ɵFormFieldDirective} on the current node,
36 │  * but not to a component. If a `field` input is bound to a component, we assume the component
37 │  * will manage the field in its own template.
38 │  *
39 │  * @codeGenApi
40 │  */
41 ▶ export function ɵɵcontrolCreate(): void {
42 ▶   controlCreateInternal();
43 │ }
44 │ 
45 │ export function controlCreateInternal(): void {
46 │   const lView = getLView();
47 │   const tView = getTView();
48 ▶   const tNode = getCurrentTNode()!;
49 │ 
50 ▶   if (tView.firstCreatePass) {
51 ▶     initializeControlFirstCreatePass(tView, tNode, lView);
52 │   }
53 │ 
54 ▶   if (tNode.controlDirectiveIndex === -1) {
55 ▶     return;
56 │   }
57 ▶   performanceMarkFeature('NgSignalForms');
58 │ 
59 ▶   const instance = lView[tNode.controlDirectiveIndex];
60 ▶   const controlDef = (tView.data[tNode.controlDirectiveIndex] as DirectiveDef<unknown>).controlDef!;
61 ▶   controlDef.create(instance, new ControlDirectiveHostImpl(lView, tView, tNode));
62 │ }
```

コンパイラは `[formField]` のある要素に、次の 2 つを出します（デモの生成コード）。

- 作成モード：`ɵɵelementStart(0, "input", 0); ɵɵcontrolCreate(); ɵɵelementEnd();` と、要素を開いた直後に 1 回。
- 更新モード：`ɵɵproperty("formField", ctx.f.name); ɵɵcontrol();` と、束縛のあとに毎回。

1. **48 行目：いまの TNode**

   `ɵɵelementStart` の直後なので、`getCurrentTNode()` がその要素です（更新の `ɵɵcontrol` は「選んだ要素」`getSelectedTNode()` を使う）。
2. **50〜52 行目：初回パスだけ、制御ディレクティブを探す**

   要素のディレクティブから `controlDef` を持つもの（`ɵɵControlFeature` が付いたもの、core/src/render3/features/control\_feature.ts:12〜23）を探し、`tNode.controlDirectiveIndex` に覚えます。
3. **54〜56 行目：無ければ何もしない**

   `[formField]` がほかのディレクティブの入力だけに当たった場合などです。
4. **57 行目：使ったことを記録する**

   `performanceMarkFeature('NgSignalForms')` は、機能の使用を performance mark に 1 度だけ残す関数です。
5. **59〜61 行目：ホストの窓口を作って渡す**

   制御ディレクティブのインスタンスと `new ControlDirectiveHostImpl(lView, tView, tNode)` を `controlDef.create` に渡します。`FormField` の側では `ɵngControlCreate(host)` が呼ばれ、CVA・カスタム・ネイティブの順に道を決めます（[FormField の章](../sfd/01-sfd-form-field.md)の 4 節）。

33〜37 行目の文書は古くなっています。入力の名前は `field` ではなく `formField`（5671f2cc078 で改名）で、`ɵFormFieldDirective` という名前はいまのソースにありません。「コンポーネントに束縛したら、そのコンポーネントが自分で扱う」とありますが、実装は 3 節のパススルーの判定（ほかのディレクティブも同じ入力を持つか）と、カスタムのコントロールの判定です。

## 2. 窓口 ControlDirectiveHostImpl：作るたびに新しい

📄 `angular/packages/core/src/render3/instructions/control.ts` L90–123 （▶ の行: 91, 98, 102, 105–107, 111–112, 115–116, 119, 121）

```ts
 90 │ 
 91 ▶ class ControlDirectiveHostImpl implements ControlDirectiveHost {
 92 │   private readonly lView: LView;
 93 │   private readonly tView: TView;
 94 │   private readonly tNode: TNode;
 95 │ 
 96 │   readonly hasPassThrough: boolean;
 97 │ 
 98 ▶   constructor(lView: LView, tView: TView, tNode: TNode) {
 99 │     this.lView = lView;
100 │     this.tView = tView;
101 │     this.tNode = tNode;
102 ▶     this.hasPassThrough = !!(tNode.flags & TNodeFlags.isPassThroughControl);
103 │   }
104 │ 
105 ▶   get customControl(): unknown {
106 ▶     return this.tNode.customControlIndex !== -1
107 ▶       ? this.lView[this.tNode.customControlIndex]
108 │       : undefined;
109 │   }
110 │ 
111 ▶   get nativeElement(): HTMLElement {
112 ▶     return getNativeByTNode(this.tNode, this.lView) as HTMLElement;
113 │   }
114 │ 
115 ▶   get descriptor(): string {
116 ▶     if (ngDevMode && isComponentHost(this.tNode)) {
117 │       const componentIndex = this.tNode.directiveStart + this.tNode.componentOffset;
118 │       const componentDef = this.tView.data[componentIndex] as DirectiveDef<unknown>;
119 ▶       return `Component ${debugStringifyTypeForError(componentDef.type)}`;
120 │     }
121 ▶     return `<${this.tNode.value}>`;
122 │   }
123 │ 
```

1. **102 行目：パススルーかどうか**

   初回パスで立てた `TNodeFlags.isPassThroughControl` を写すだけです。`FormField` はこれが真なら何もしません（forms/signals/src/directive/form\_field.ts:383〜385）。
2. **105〜109 行目：カスタムのコントロールのインスタンス**

   `tNode.customControlIndex` が -1 でなければ、その LView のマスのインスタンスです。
3. **111〜113 行目：ネイティブの要素**

   `getNativeByTNode` で DOM の要素を返します。
4. **115〜122 行目：エラーの文面のための名前**

   開発モードでコンポーネントのホストなら「Component XCustom」、そうでなければ「&lt;div&gt;」です。デモの「&lt;div \[formField\]&gt;（誤り）」の NG01914 の文面の先頭がこれです。

窓口は `ɵɵcontrolCreate` と、更新の `ɵɵcontrol`（control.ts:88）の**呼ばれるたびに**`new` されます。状態は持たず、`lView`・`tView`・`tNode` を包むだけです。記録では、最初の `ɵɵcontrol` の 1 回の中で `setInputOnDirectives` が 12 回呼ばれていました。forms の `CONTROL_BINDING_NAMES` のうち、前回の値から変わったものだけを渡すからです（forms/signals/src/directive/bindings.ts:67・74〜84）。

## 3. 3 つの道を記録で並べる

| 場面 | 初回パスの結果 | forms の道 | 作るときの窓口の呼び出し | 更新のときの窓口の呼び出し |
| --- | --- | --- | --- | --- |
| `<input [formField]>` | customControlIndex=-1、フラグなし | `nativeControlCreate` | なし | `setInputOnDirectives` × 12（どれも書く相手が無い） |
| カスタム（value） | customControlIndex=14、`isFormValueControl` | `customControlCreate` | `listenToCustomControlModel`（valueChange）、`listenToCustomControlOutput`（touch） | `setCustomControlModelInput`（value）、disabled と required は `wasSet=true` |
| カスタム（checked） | `isFormCheckboxControl` | `customControlCreate` | `listenToCustomControlModel`（checkedChange） | `setCustomControlModelInput`（checked） |
| CVA | customControlIndex=-1 | `cvaControlCreate` | なし（CVA の `registerOnChange` と `registerOnTouched`） | CVA の `writeValue` と `setDisabledState`、`setInputOnDirectives` は書く相手が無い |
| パススルー | `isPassThroughControl`（formField の入力が 2 つ） | 外側は何もしない、中の input が native | なし | 外側の `ɵɵcontrol` は窓口を作るだけ |

カスタムのコントロールで「要素に入力する」（コントロールの中で `value.set('from-custom')`）を押すと、model の output からフォームのモデルに届き、次の `ɵɵcontrol` で `setCustomControlModelInput('from-custom')` がコントロールに同じ値を書き戻します。ネイティブの input では、forms の側が DOM に直接書くので、窓口の呼び出しは `ɵɵcontrol` だけです。

## 4. 消えた窓口：listenToDom

📄 `angular/packages/core/src/render3/instructions/control.ts` L147–160 （▶ の行: 148–149, 157）

```ts
147 │ 
148 ▶   listenToDom(eventName: string, listener: (event: Event) => void): void {
149 ▶     listenToDomEvent(
150 │       this.tNode,
151 │       this.tView,
152 │       this.lView as LView<{} | null>,
153 │       undefined,
154 │       this.lView[RENDERER],
155 │       eventName,
156 │       listener,
157 ▶       wrapListener(this.tNode, this.lView, listener),
158 │     );
159 │   }
160 │ 
```

8576f161ae4 の窓口には、ネイティブの要素に DOM のイベントを付ける `listenToDom` がありました。149 行目の `listenToDomEvent` に、157 行目で `wrapListener` を通したリスナーを渡すので、イベントのたびにビューを dirty にし（[リスナーの経路の章](../zoneless/08-zoneless-listener-path.md)）、変更検知を予約します。

新しい本家の 6d36d6c0977（2026-10-14 に入った「blur のたびに無条件で変更検知を予約しないよう addEventListener を使う」）がこのメソッドを消し、forms の `nativeControlCreate` は自分で `addEventListener` を呼ぶようになりました。記録に使った 22.2.7 にもこの変更が入っていて（bundle の `ControlDirectiveHostImpl` に `listenToDom` が無い）、記録のスクリプトが `listenToDomEvent` に置いたログポイントは一度も鳴りませんでした。

## 5. ホストディレクティブの入力に書く：読む名前と書く名前

📄 `angular/packages/core/src/render3/instructions/control.ts` L191–215 （▶ の行: 192, 196, 199–200, 202–204, 206–207）

```ts
191 │ 
192 ▶     if (hostDirectiveInputs) {
193 │       for (let i = 0; i < hostDirectiveInputs.length; i += 2) {
194 │         const index = hostDirectiveInputs[i] as number;
195 │         // Skip the control directive itself to avoid triggering its property setters
196 ▶         if (index === this.tNode.controlDirectiveIndex) {
197 │           continue;
198 │         }
199 ▶         const directive = this.lView[index];
200 ▶         const internalName = hostDirectiveInputs[i + 1] as string;
201 │         const directiveDef = this.tView.data[index] as DirectiveDef<unknown>;
202 ▶         const matchesPredicate =
203 ▶           !writePredicate ||
204 ▶           writePredicate(readInputFromDirective(directive, directiveDef, inputName));
205 │ 
206 ▶         if (matchesPredicate) {
207 ▶           writeToDirectiveInput(directiveDef, directive, internalName, value);
208 │           wasSet = true;
209 │         }
210 │       }
211 │     }
212 │ 
213 │     return wasSet;
214 │   }
215 │ 
```

`setInputOnDirectives` の後半です。`tNode.hostDirectiveInputs[inputName]` は「ホストに見せている名前 → \[ディレクティブの番号, ディレクティブ自身の入力の名前, …\]」の配列で、200 行目の `internalName` が後者です。207 行目は `internalName` で書きますが、**204 行目は今の値を `inputName`（ホストに見せている名前）で読みます**。読む関数 `readInputFromDirective`（control.ts:289〜307、[CVA の章](../sfd/05-sfd-cva.md)）は `directiveDef.inputs` にその名前が無いと `undefined` を返します。

![別名で公開したホストディレクティブの入力。hostDirectiveInputs のキーはホストに見せている名前（name）、値の 2 つ目はディレクティブ自身の名前（fieldName）。204 行目は name で読み、207 行目は fieldName で書く。](../assets/inx-control-1.svg)

*別名で公開したホストディレクティブの入力。hostDirectiveInputs のキーはホストに見せている名前（name）、値の 2 つ目はディレクティブ自身の名前（fieldName）。204 行目は name で読み、207 行目は fieldName で書く。*

1. **別名なし：`inputs: ['name']`**

   ホストに見せる名前もディレクティブ自身の名前も `name` なので、読みは利用者が書いた `mine` です。predicate（`value == null`）は偽で、書きません。デモの「別名なし」の記録は `read=mine`・`wasSet=false`・最後の値 `mine` です。
2. **別名あり：`inputs: ['fieldName: name']`**

   ディレクティブ自身の名前は `fieldName`。204 行目は `name` で読むので `undefined`、predicate は真になり、207 行目が `fieldName` に自動の名前 `ng.form0.name` を書きます。記録は `read=undefined`（同じものを `fieldName` で読むと `mine`）・`wasSet=true`・最後の値 `ng.form0.name` です。

predicate を渡すのは、いまは CVA の道の `name` だけです（forms/signals/src/directive/control\_cva.ts:102〜106、38861ac41bb）。この行は 567f292e8e0（2026-02-13「カスタムのコントロールをホストディレクティブとしても使えるように」）の枝に、38861ac41bb（2026-08-28）が predicate を足した形で、新しい本家でも同じです。gh の検索では、この形の issue と PR は見つかりませんでした。

## 6. カスタムのコントロールが持つ入力：\_buildCustomControlInputCache

📄 `angular/packages/core/src/render3/instructions/control.ts` L231–258 （▶ の行: 232, 238–239, 243–244, 246–247, 250, 252, 254）

```ts
231 │ 
232 ▶   private _buildCustomControlInputCache(directiveDef: DirectiveDef<unknown>): {
233 │     [key: string]: boolean;
234 │   } {
235 │     const cache: {[key: string]: boolean} = {};
236 │ 
237 │     // First, add all inputs defined directly on the custom control directive.
238 ▶     for (const key in directiveDef.inputs) {
239 ▶       cache[key] = true;
240 │     }
241 │ 
242 │     // Next, gather inputs exposed by host directives recursively.
243 ▶     if (directiveDef.hostDirectives !== null) {
244 ▶       const queue = [...directiveDef.hostDirectives];
245 │       while (queue.length > 0) {
246 ▶         const hostDir = queue.shift()!;
247 ▶         if (typeof hostDir !== 'function') {
248 │           // HostDirectiveDef object
249 │           for (const key in hostDir.inputs) {
250 ▶             cache[hostDir.inputs[key]] = true;
251 │           }
252 ▶           const hostDirectives = getHostDirectives(hostDir.directive);
253 │           if (hostDirectives !== null) {
254 ▶             queue.push(...hostDirectives);
255 │           }
256 │           continue;
257 │         }
258 │ 
```

📄 `angular/packages/core/src/render3/instructions/control.ts` L259–288 （▶ の行: 260–261, 266–267, 270, 283–284）

```ts
259 │         // Factory function returning HostDirectiveConfig[]
260 ▶         for (const config of hostDir()) {
261 ▶           if (typeof config === 'function') {
262 │             continue;
263 │           }
264 │           if (config.inputs) {
265 │             for (let i = 0; i < config.inputs.length; i += 2) {
266 ▶               const exposedName = config.inputs[i + 1] || config.inputs[i];
267 ▶               cache[exposedName] = true;
268 │             }
269 │           }
270 ▶           const hostDirectives = getHostDirectives(config.directive);
271 │           if (hostDirectives !== null) {
272 │             queue.push(...hostDirectives);
273 │           }
274 │         }
275 │       }
276 │     }
277 │ 
278 │     return cache;
279 │   }
280 │ }
281 │ 
282 │ function getHostDirectives(directiveType: any): readonly any[] | null {
283 ▶   if (typeof directiveType === 'function' && 'ɵdir' in directiveType) {
284 ▶     return (directiveType as any).ɵdir.hostDirectives ?? null;
285 │   }
286 │   return null;
287 │ }
288 │ 
```

`customControlHasInput`（control.ts:222〜230）が使う表を作る関数です。forms の `customControlCreate` は「カスタムのコントロールがその入力を持たず、要素がネイティブのフォームの要素なら、DOM のプロパティに書く」ために聞きます（forms/signals/src/directive/control\_custom.ts:51）。

1. **238〜240 行目：自分の入力**

   ディレクティブの `inputs` の公開名を全部入れます。
2. **243〜257 行目：ホストディレクティブを幅優先で**

   定義のオブジェクトなら、250 行目で**ホストに見せている名前**（`hostDir.inputs[key]`）を入れ、252〜255 行目でその先のホストディレクティブを列に足します。
3. **259〜274 行目：ファクトリ関数の形**

   `hostDirectives` が forwardRef などで関数になっている場合、呼んで設定の配列を得ます。266 行目、`['inner', 'alias']` の組なら別名、無ければ元の名前です。

この表は control.ts:227〜228 で `directiveDef.signalFormsInputPresence` に 1 度だけ覚えられます。16adbbf4234（2026-02-25「カスタムのコントロールが推移的なホストディレクティブを解決するように」）で入りました。

## 7. ホストディレクティブの model を見つける

📄 `angular/packages/core/src/render3/instructions/control.ts` L337–348 （▶ の行: 339–340, 347）

```ts
337 │ 
338 │ /**
339 ▶  * Determines whether a custom form control (with a `value` or `checked` model input) is present
340 ▶  * on the current `TNode` during the first creation pass.
341 │  *
342 │  * If a custom control is found, the function sets the appropriate `TNodeFlags` and stores its
343 │  * index.
344 │  *
345 │  * @param tView The `TView` of the current view.
346 │  * @param tNode The `TNode` to inspect for a custom control.
347 ▶  * @returns `true` if a custom control is found, `false` otherwise.
348 │  */
```

347 行目の `@returns` は true / false と書いていますが、この関数（control.ts:349〜）の戻り値は `void` です。

📄 `angular/packages/core/src/render3/instructions/control.ts` L368–403 （▶ の行: 369–372, 375–376, 386, 389, 393–396）

```ts
368 │ 
369 ▶   if (
370 ▶     tNode.hostDirectiveInputs !== null &&
371 ▶     tNode.hostDirectiveOutputs !== null &&
372 ▶     tNode.directiveToIndex !== null
373 │   ) {
374 │     const checkModel = (modelName: string, flag: TNodeFlags) => {
375 ▶       const inputs = tNode.hostDirectiveInputs![modelName];
376 ▶       const outputs = tNode.hostDirectiveOutputs![modelName + 'Change'];
377 │       if (!inputs || !outputs) {
378 │         return false;
379 │       }
380 │ 
381 │       for (let i = 0; i < inputs.length; i += 2) {
382 │         const inputIndex = inputs[i] as number;
383 │         for (let j = 0; j < outputs.length; j += 2) {
384 │           const outputIndex = outputs[j] as number;
385 │           // TODO: invert control flow logic here.
386 ▶           if (inputIndex !== outputIndex) {
387 │             continue;
388 │           }
389 ▶           for (const data of tNode.directiveToIndex!.values()) {
390 │             if (!Array.isArray(data)) {
391 │               continue;
392 │             }
393 ▶             const [hostIndex, start, end] = data;
394 ▶             if (inputIndex >= start && inputIndex <= end) {
395 ▶               tNode.flags |= flag;
396 ▶               tNode.customControlIndex = hostIndex;
397 │               return true;
398 │             }
399 │           }
400 │         }
401 │       }
402 │       return false;
403 │     };
```

📄 `angular/packages/core/src/render3/instructions/control.ts` L404–433 （▶ の行: 405, 408, 421, 426, 431）

```ts
404 │ 
405 ▶     if (checkModel('value', TNodeFlags.isFormValueControl)) {
406 │       return;
407 │     }
408 ▶     if (checkModel('checked', TNodeFlags.isFormCheckboxControl)) {
409 │       return;
410 │     }
411 │   }
412 │ }
413 │ 
414 │ /**
415 │  * Returns whether the specified `directiveDef` has a model-like input named `name`.
416 │  *
417 │  * A model-like input is an input-output pair where the input is named `name` and the output is
418 │  * named `name + 'Change'`.
419 │  */
420 │ function hasModelInput(directiveDef: DirectiveDef<unknown>, name: string): boolean {
421 ▶   return hasInput(directiveDef, name) && hasOutput(directiveDef, name + 'Change');
422 │ }
423 │ 
424 │ /** Returns whether the specified `directiveDef` has an input named `name`.*/
425 │ function hasInput(directiveDef: DirectiveDef<unknown>, name: string): boolean {
426 ▶   return name in directiveDef.inputs;
427 │ }
428 │ 
429 │ /** Returns whether the specified `directiveDef` has an output named `name`. */
430 │ function hasOutput(directiveDef: DirectiveDef<unknown>, name: string): boolean {
431 ▶   return name in directiveDef.outputs;
432 │ }
433 │ 
```

1. **前半（control.ts:350〜367）で見つからなかったとき**

   要素に直接付いたディレクティブに `value` と `valueChange`（か `checked` と `checkedChange`）の組が無ければ、ホストディレクティブの入力と出力を調べます。
2. **375〜388 行目：同じディレクティブの入力と出力か**

   `hostDirectiveInputs['value']` と `hostDirectiveOutputs['valueChange']` から、番号が同じ組を探します（385 行目の TODO は「入れ子のループを裏返したい」）。
3. **389〜398 行目：そのホストディレクティブの持ち主を記録する**

   `directiveToIndex` の値のうち配列のもの（`[ホストの番号, 始まり, 終わり]`）で、番号が範囲に入るものを探し、`customControlIndex` には**持ち主（ホスト）の番号**を入れます。model に書くときは `setDirectiveInput`（shared.ts:774〜830、[前章](09-inx-shared-render.md)の 5 節）がその範囲のホストディレクティブにまで書きます。
4. **420〜432 行目：「model のような」入力**

   入力 `name` と出力 `name + 'Change'` の両方があることです。`model()` でなくても、`@Input() value` と `@Output() valueChange` の組でも当てはまります。

## 8. デモ：3 つの道と、上書きされる name

> **🧪 記録：@angular/core と @angular/forms 22.2.7 で、\[formField\] を描画して操作したとき**
>
> 記録のスクリプト ch10.mjs が、`ɵɵcontrolCreate`・`ɵɵcontrol` と窓口のメソッド、forms の `nativeControlCreate` などの入口にログポイントを置きました。「そのほか」は、各段階のあとの要素（value・checked・disabled・属性）か、ホストディレクティブの値です。
>
> XCvaHd2 は hostDirectives: \[{directive: NameHolderAliased, inputs: \['fieldName: name'\]}\] を持つ CVA。「そのほか」の holderName は、描画のあとの NameHolderAliased.fieldName() の値。
>
> ▶ [このデモはサイトで動かせます](https://angular-deep-dive-cyan.vercel.app/chapter/inx-control)

📄 `記録のスクリプト ch10.mjs（共通部分は第 7 回の lib.mjs）`

```
// 第 10 回の記録：signal forms の [formField] と control の命令
import fs from 'node:fs';
import {record, scrub} from './lib.mjs';

const flags = (f) => `[(${f} & 1024) && 'isFormValueControl', (${f} & 2048) && 'isFormCheckboxControl', (${f} & 4096) && 'isPassThroughControl'].filter(Boolean).join('|') || '-'`;
const probes = [
  {fn: 'controlCreateInternal', at: 'if (tNode.controlDirectiveIndex === -1) {', expr: `__rec('ɵɵcontrolCreate', {element: '<' + tNode.value + '>', firstCreatePass: tView.firstCreatePass, controlDirectiveIndex: tNode.controlDirectiveIndex === -1 ? -1 : tNode.controlDirectiveIndex - 28, controlDirective: tNode.controlDirectiveIndex === -1 ? null : tView.data[tNode.controlDirectiveIndex].type.name, customControlIndex: tNode.customControlIndex === -1 ? -1 : tNode.customControlIndex - 28, flags: ${flags('tNode.flags')}})`},
  {fn: 'controlUpdateInternal', at: 'if (tNode.controlDirectiveIndex === -1) {', expr: `__rec('ɵɵcontrol', {element: '<' + tNode.value + '>'})`},
  {fn: 'initializeControlFirstCreatePass', expr: `__rec('  initializeControlFirstCreatePass', {directives: tView.data.slice(tNode.directiveStart, tNode.directiveEnd).map(d => d.type.name + (d.controlDef ? '(controlDef, passThroughInput=' + d.controlDef.passThroughInput + ')' : '')).join(', '), inputsOfFormField: tNode.inputs && tNode.inputs.formField ? tNode.inputs.formField.length : 0})`},
  {fn: 'customControlCreate', expr: `__rec('  forms: customControlCreate')`},
  {fn: 'cvaControlCreate', expr: `__rec('  forms: cvaControlCreate')`},
  {fn: 'nativeControlCreate', expr: `__rec('  forms: nativeControlCreate')`},
  {def: '  listenToCustomControlOutput(', fn: 'listenToCustomControlOutput', expr: `__rec('    host.listenToCustomControlOutput', {outputName})`},
  {def: '  listenToCustomControlModel(', fn: 'listenToCustomControlModel', at: 'const directiveDef', expr: `__rec('    host.listenToCustomControlModel', {modelName})`},
  {def: '  setInputOnDirectives(', fn: 'setInputOnDirectives（ホストディレクティブ）', nth: 2, at: 'if (matchesPredicate) {', expr: `__rec('      ホストディレクティブの枝', {inputName, internalName, read: String(readInputFromDirective(directive, directiveDef, inputName)), readByInternal: String(readInputFromDirective(directive, directiveDef, internalName))})`},
  {def: '  setInputOnDirectives(', fn: 'setInputOnDirectives', at: 'return wasSet;', expr: `__rec('    host.setInputOnDirectives', {inputName, value: String(value), predicate: !!writePredicate, wasSet})`},
  {def: '  setInputOnDirectives(', fn: 'setInputOnDirectives(早く戻る)', at: 'return false;', expr: `__rec('    host.setInputOnDirectives', {inputName, value: String(value), wasSet: false, note: '書く相手が無い'})`},
  {def: '  setCustomControlModelInput(', fn: 'setCustomControlModelInput', at: 'setDirectiveInput(', expr: `__rec('    host.setCustomControlModelInput', {modelName, value: String(value)})`},
  {def: '  customControlHasInput(', fn: 'customControlHasInput', expr: `__rec('    host.customControlHasInput', {inputName})`},
  {fn: 'listenToDomEvent', expr: `__rec('    listenToDomEvent', {eventName})`},
  {def: '  _buildCustomControlInputCache(', fn: '_buildCustomControlInputCache', at: 'return cache;', expr: `__rec('    _buildCustomControlInputCache', {cache: JSON.stringify(cache)})`},
];
const after = () => {
  if (window.__holderName) return {holderName: window.__holderName()};
  const el = document.querySelector('app-root input, app-root x-custom, app-root x-check, app-root x-cva, app-root div');
  if (!el) return null;
  return {element: el.tagName.toLowerCase(), value: el.value, checked: el.checked, disabled: el.disabled, required: el.required, attrs: [...el.attributes].map((a) => a.name + '=' + a.value).join(' ')};
};
const acts = ['モデルを書き換える', '無効にする', '要素に入力する'];
const scenes = [
  {key: 'c-native', actions: acts}, {key: 'c-checkbox', actions: acts}, {key: 'c-custom', actions: acts},
  {key: 'c-custom-check', actions: acts}, {key: 'c-cva', actions: acts}, {key: 'c-pass', actions: acts}, {key: 'c-invalid'}, {key: 'c-hostdir-name'}, {key: 'c-hostdir-name-aliased'},
];
const out = await record({dist: '../app/dist/app/browser', port: 8874, probes, scenes, afterScene: after});
fs.writeFileSync('ch10.json', scrub(JSON.stringify(out, null, 1)));
for (const s of out) {
  console.log('==', s.key);
  for (const st of s.steps) { console.log('#', st.label); for (const l of st.log) console.log(JSON.stringify(l)); console.log('EL', JSON.stringify(st.extra)); for (const c of st.console) console.log('CONSOLE', c.type, c.text.slice(0, 400)); }
  for (const src of s.sources) console.log('--', src.name, '\n' + src.text);
}

```

22.2.7 の bundle とソースの比較では、`ControlDirectiveHostImpl` に `listenToDom` が無いこと（4 節）と、`initializeControlFirstCreatePass` の第 3 引数（使われていない `lView`）が無いことだけが違いました。5 節の 204 行目を含む `setInputOnDirectives` は同じです。

## テストと直し方

- forms/signals/test/web/interop.spec.ts の ``it('should be able to set the `name` non-signal input on a custom CVA')``（:666）と ``it('should be able to set the `name` signal input on a custom CVA')``（:693）が predicate を固めています。どちらも入力は CVA 自身のもので、ホストディレクティブの別名はありません。
- control.ts を直接呼ぶ core の spec はありません（test/acceptance と test/render3 に `controlCreate` は 0 件）。命令の出力は compiler-cli/test/compliance の r3\_view\_compiler\_bindings/control\_bindings にあります。

📄 `ターミナル（作業木で実行）`

```
cd <作業木>   # 8576f161ae4 から作った angular-fix の作業木
pnpm bazel test //packages/forms/signals/test/web:test_chromium --nocache_test_results --test_output=all
```

📄 `出力（2026-12-05 に実行）`

```
# そのまま
Chromium: 1/1 test files | 350 passed, 0 failed
//packages/forms/signals/test/web:test_chromium                          PASSED in 4.6s

# interop.spec.ts に it を 1 つ足しただけ（下の差分の spec の部分）
 ❌ ControlValueAccessor > should not overwrite a `name` set through an aliased host directive input on a custom CVA
      Expected 'a.form256' to be 'override'.
Chromium: 1/1 test files | 350 passed, 1 failed

# さらに control.ts の 204 行目を internalName で読むよう直す
Chromium: 1/1 test files | 351 passed, 0 failed
//packages/forms/signals/test/web:test_chromium                          PASSED in 2.4s
```

📄 `作業木で試した差分（spec 1 つと 1 行の修正。試したあと作業木は消した）`

```
diff --git a/packages/core/src/render3/instructions/control.ts b/packages/core/src/render3/instructions/control.ts
index 6076cbd4a1a..cbabda15f3f 100644
--- a/packages/core/src/render3/instructions/control.ts
+++ b/packages/core/src/render3/instructions/control.ts
@@ -201,7 +201,7 @@ class ControlDirectiveHostImpl implements ControlDirectiveHost {
         const directiveDef = this.tView.data[index] as DirectiveDef<unknown>;
         const matchesPredicate =
           !writePredicate ||
-          writePredicate(readInputFromDirective(directive, directiveDef, inputName));
+          writePredicate(readInputFromDirective(directive, directiveDef, internalName));
 
         if (matchesPredicate) {
           writeToDirectiveInput(directiveDef, directive, internalName, value);
diff --git a/packages/forms/signals/test/web/interop.spec.ts b/packages/forms/signals/test/web/interop.spec.ts
index ce990540af8..dfd954f292e 100644
--- a/packages/forms/signals/test/web/interop.spec.ts
+++ b/packages/forms/signals/test/web/interop.spec.ts
@@ -717,6 +717,38 @@ describe('ControlValueAccessor', () => {
     expect(fixture.componentInstance.control().name()).toBe('override-changed');
   });
 
+  it('should not overwrite a `name` set through an aliased host directive input on a custom CVA', () => {
+    @Directive()
+    class NameHolder {
+      readonly fieldName = input<string | undefined>(undefined);
+    }
+
+    @Component({
+      selector: 'custom-control-with-host-name',
+      template: '',
+      hostDirectives: [{directive: NameHolder, inputs: ['fieldName: name']}],
+      providers: [
+        {provide: NG_VALUE_ACCESSOR, useExisting: CustomControlWithHostName, multi: true},
+      ],
+    })
+    class CustomControlWithHostName extends CustomControl {
+      readonly holder = inject(NameHolder);
+    }
+
+    @Component({
+      imports: [CustomControlWithHostName, FormField],
+      template: `<custom-control-with-host-name [formField]="f" [name]="nameOverride()" />`,
+    })
+    class TestCmp {
+      readonly f = form(signal('test'));
+      readonly control = viewChild.required(CustomControlWithHostName);
+      readonly nameOverride = signal('override');
+    }
+
+    const fixture = act(() => TestBed.createComponent(TestCmp));
+    expect(fixture.componentInstance.control().holder.fieldName()).toBe('override');
+  });
+
   describe('properties', () => {
     describe('disabled', () => {
       it('should bind to directive input', () => {

```

1. **別名の name なら**

   control.ts の 204 行目を `readInputFromDirective(directive, directiveDef, internalName)` にします。spec は interop.spec.ts の :693 の隣に、別名で `name` を公開するホストディレクティブを持つ CVA の it を足します（上の差分。直す前は落ち、直すと通る）。
2. **文書なら**

   control.ts の 33〜37 行目（`field` と `ɵFormFieldDirective`）と 347 行目（`@returns`）です。spec は要りません。

## 聞かれそうな質問

**Q. \[formField\] を書くと、コンパイラは何を出しますか。**

作成モードで要素を開いた直後に ɵɵcontrolCreate()、更新モードで ɵɵproperty("formField", …) のあとに ɵɵcontrol() です。前者が 1 回だけ窓口を渡し（control.ts:59〜61）、後者が毎回 controlDef.update を呼びます。

**Q. ControlDirectiveHostImpl は状態を持ちますか。**

持ちません。lView・tView・tNode を包むだけで、ɵɵcontrolCreate と ɵɵcontrol のたびに new されます（98〜103 行目）。パススルーかどうかも TNode のフラグを写すだけです（102 行目）。

**Q. カスタムのコントロールが入力 disabled を持っていないとき、disabled はどこへ行きますか。**

setInputOnDirectives が false を返し、forms が customControlHasInput（6 節の表）で「その入力が無い」と確かめてから、要素がネイティブのフォームの要素なら DOM のプロパティに書きます（control\_custom.ts:51）。

**Q. ホストディレクティブの入力に書くとき、どの名前を使いますか。**

書くのはディレクティブ自身の名前（internalName、200・207 行目）、今の値を読むのはホストに見せている名前（204 行目）です。別名で公開すると読みが undefined になり、CVA の name が上書きされます。記録と作業木の spec で確かめました。

**Q. listenToDom はどうなりましたか。**

8576f161ae4 にはありましたが（147〜160 行目）、新しい本家の 6d36d6c0977 で消え、22.2.7 にもありません。ネイティブの input と blur は forms が addEventListener で聞き、イベントのたびに変更検知を予約しなくなりました。

## 読み終えて

- control の命令は「制御ディレクティブを初回パスで 1 度探し、窓口を包んで渡す」だけで、道の選び方は forms の FormField にあります。
- 窓口は状態を持たない薄い包みで、カスタムのコントロールの番号とフラグは TNode に、入力の有無の表は DirectiveDef に覚えます。
- ホストディレクティブの入力には「見せている名前」と「自身の名前」があり、204 行目だけが前者で読んでいます。
- 窓口の API は動いていて、listenToDom は 22.2.7 と新しい本家ではもう無くなっています。

---

← 前: [shared.ts と描画の入口の読み残し](09-inx-shared-render.md)  
次: [リスナーと小さな命令：listener・twoWay・arrowFunction・attachSourceLocations](11-inx-listener-misc.md) →
