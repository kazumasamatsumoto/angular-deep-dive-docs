[目次](../README.md) › [テンプレートの命令の読み残し：補間・スタイル・制御フロー・要素の命令を行で埋める](README.md) › 第 8 回 / 全 12 回

# 知らない要素とプロパティの検査、DOM のプロパティの命令

> instructions/element\_validation.ts・dom\_property.ts・attribute.ts・aria\_property.ts の未引用の部分：実行時の NG0304・NG0303 が JIT のコンポーネントでだけ動く理由、メッセージの組み立て（standalone か NgModule か、制御フローの案内、ハイフンの案内）、NG0303 が 1 回しか出ない理由、ng-container と CUSTOM\_ELEMENTS\_SCHEMA で JIT と AOT の答えが違うこと、strict モード、ɵɵsyntheticHostProperty と DOM のプロパティの命令の文書。

angular/angular · 読了 約 12 分 · 発展 · [サイトで読む（デモが動きます）](https://angular-deep-dive-cyan.vercel.app/chapter/inx-element-validation)

---

この章で分かること：知らない要素（NG0304）と知らないプロパティ（NG0303）の実行時の検査が、どの条件で黙り、どの文面を組み、どこで standalone か NgModule かを見分けるかを行で読みます。本物の 22.2.7 を JIT と AOT で動かし、**同じテンプレートでも AOT と JIT で答えが違う**入力（`<ng-container [foo]>` と CUSTOM\_ELEMENTS\_SCHEMA）と、NG0303 が 1 回しか出ない理由を記録で確かめます。

読む対象は packages/core/src/render3/instructions の element\_validation.ts（未引用の部分）・dom\_property.ts・attribute.ts・aria\_property.ts です。schemas が AOT では null、JIT では配列になる経路と、`validateElementIsKnown`・`isPropertyValid`・`matchingSchemas` の本体は[schemas の章](../ngmodule/16-ngmodule-schemas.md)の 4〜6 節で読みました。`[attr.x]`・`[aria-x]`・`[x]` の 3 つの道は[属性とプロパティの章](../domr/05-domr-attributes-properties.md)です。ここでは、その残りと、記録で分かったことを書きます。

1. [1. {{ }} の命令](01-inx-interpolation.md)
2. [2. 属性やプロパティの中の補間](02-inx-value-interpolation.md)
3. [3. スタイルとクラスの命令の入口](03-inx-styling-entry.md)
4. [4. スタイルの束縛の残り](04-inx-styling-maps.md)
5. [5. @if と @switch の命令](05-inx-conditional.md)
6. [6. @for の命令](06-inx-repeater.md)
7. [7. 要素・ng-container・ng-template](07-inx-element-container-template.md)
8. **8. 要素とプロパティの検査**（この章）
9. [9. shared.ts と描画の入口](09-inx-shared-render.md)
10. [10. control の命令](10-inx-control.md)
11. [11. リスナーと小さな命令](11-inx-listener-misc.md)
12. [12. spec と issue](12-inx-tests-issues.md)

## 1. 検査が動くのは JIT のコンポーネントだけ

📄 `angular/packages/core/src/render3/instructions/element_validation.ts` L50–72 （▶ の行: 54–55, 61–62, 64–68）

```ts
50 │ 
51 │ /**
52 │  * Gets the current value of the strict mode.
53 │  */
54 ▶ export function ɵgetUnknownPropertyStrictMode() {
55 ▶   return shouldThrowErrorOnUnknownProperty;
56 │ }
57 │ 
58 │ /**
59 │  * Validates that the element is known at runtime and produces
60 │  * an error if it's not the case.
61 ▶  * This check is relevant for JIT-compiled components (for AOT-compiled
62 ▶  * ones this check happens at build time).
63 │  *
64 ▶  * The element is considered known if either:
65 ▶  * - it's a known HTML element
66 ▶  * - it's a known custom element
67 ▶  * - the element matches any directive
68 ▶  * - the element is allowed by one of the schemas
69 │  *
70 │  * @param lView An `LView` associated with a template is being rendered
71 │  * @param tNode TNode representing an element to be validated
72 │  */
```

61〜62 行目のとおり、実行時の検査は「JIT でコンパイルしたコンポーネントのため」で、AOT ではビルド時に済んでいます。実際の分かれ目は schemas です。AOT の `ɵcmp` は schemas を持たないので `tView.schemas` が null になり、検査の関数は先頭で戻ります（[schemas の章](../ngmodule/16-ngmodule-schemas.md)の 4 節）。64〜68 行目は「知っている要素」の 4 つの条件です。

記録ではこれをそのまま確かめました。デモの「AOT：&lt;my-el \[foo\]&gt; + CUSTOM\_ELEMENTS\_SCHEMA」は、`schemas: [CUSTOM_ELEMENTS_SCHEMA]` を書いたのに `tView.schemas` は null、`validateElementIsKnown` は element\_validation.ts:80 で戻り、`isPropertyValid` も `schemas=null` で true を返しました。そして同じ AOT のアプリの中に、`Component({…})(class {})` と**デコレーターを関数として呼んだ**コンポーネントを置くと、ビルドの AOT コンパイラはそれを見ないので、実行時に JIT でコンパイルされ、`tView.schemas` は `[]` です。この章の JIT の場面は、すべてこの形で作りました（記録のスクリプトの下に入力の ch8.ts を載せています）。

## 2. 知らない要素：ブラウザに聞いた結果の記録

要素の判定（`validateElementIsKnown` の element\_validation.ts:85〜99）は、実際の DOM 要素が `HTMLUnknownElement` か、名前にハイフンがあって `customElements.get` が未登録か、です。記録の値を並べます。

| テンプレート（JIT） | HTMLUnknownElement | schemas | 結果 |
| --- | --- | --- | --- |
| `<foo>` | true | `[]` | NG0304、案内は NO\_ERRORS\_SCHEMA |
| `<my-el>` | false（ハイフンで未登録） | `[]` | NG0304、案内は CUSTOM\_ELEMENTS\_SCHEMA |
| `<my-def>`（define 済み） | false | `[]` | 出ない |
| `<my-el [foo]>` | false | custom-elements | どちらも出ない |
| `<foo [bar]>` | true | custom-elements | NG0304 と NG0303（ハイフンが無いので許されない） |
| `<foo [bar]>` | true | no-errors-schema | どちらも出ない |

検査を呼ぶのは要素の命令だけです（element.ts:152〜154 と 265〜267、[前章](07-inx-element-container-template.md)の 4 節）。`<ng-container>` と `<ng-template>` の名前は調べません。また、JIT でも standalone で imports が空なら DOM だけの命令（`jit___domElement_2` のような名前）が出ていることが、デモの生成コードで分かります。

## 3. 知らないプロパティ：1 回しか出ない理由

📄 `angular/packages/core/src/render3/instructions/element_validation.ts` L123–139 （▶ の行: 125, 127, 130–133）

```ts
123 │ 
124 │ /**
125 ▶  * Validates that the property of the element is known at runtime and returns
126 │  * false if it's not the case.
127 ▶  * This check is relevant for JIT-compiled components (for AOT-compiled
128 │  * ones this check happens at build time).
129 │  *
130 ▶  * The property is considered known if either:
131 ▶  * - it's a known property of the element
132 ▶  * - the element is allowed by one of the schemas
133 ▶  * - the property is used for animations
134 │  *
135 │  * @param element Element to validate
136 │  * @param propName Name of the property to check
137 │  * @param tagName Name of the tag hosting the property
138 │  * @param schemas Array of schemas
139 │  */
```

130〜133 行目の 3 つの条件のうち、2 つ目が「要素がそのプロパティを持つ」（element\_validation.ts:154 の `propName in element`）です。呼ぶ側の `setDomProperty`（shared.ts:285〜316）は、検査（300 行目）のあと、**結果にかかわらず** 308 行目で `renderer.setProperty` を呼びます。JavaScript では知らない名前を代入すると、要素にその名前の普通のプロパティ（expando）ができます。

1. **1 回目：知らない**

   デモの「&lt;div \[foo\]&gt;」の最初の描画では `inElement=false` で、`handleUnknownPropertyError` が呼ばれ NG0303 が出ます。そのあと `div.foo = 0` が書かれます。
2. **2 回目以降：知っている**

   「値を変える」を押したあとの `isPropertyValid` は `inElement=true` で、何も出ません。`firstUpdatePass` が false になったからではなく、要素にプロパティができたからです。

つまり NG0303 は「束縛を評価するたび」ではなく「その要素にその名前を最初に書くまで」の検査になっています。`validateAgainstEventProperties`（shared.ts:297〜299、`on` で始まる名前の禁止）は `firstUpdatePass` で守られていますが、知らないプロパティの検査には守りが無く、それでも記録では 1 回しか出ませんでした。

## 4. メッセージを組む：handleUnknownPropertyError

📄 `angular/packages/core/src/render3/instructions/element_validation.ts` L161–185 （▶ の行: 176–179, 182–183）

```ts
161 │ 
162 │ /**
163 │  * Logs or throws an error that a property is not supported on an element.
164 │  *
165 │  * @param propName Name of the invalid property
166 │  * @param tagName Name of the tag hosting the property
167 │  * @param nodeType Type of the node hosting the property
168 │  * @param lView An `LView` that represents a current component
169 │  */
170 │ export function handleUnknownPropertyError(
171 │   propName: string,
172 │   tagName: string | null,
173 │   nodeType: TNodeType,
174 │   lView: LView,
175 │ ): void {
176 ▶   // Special-case a situation when a structural directive is applied to
177 ▶   // an `<ng-template>` element, for example: `<ng-template *ngIf="true">`.
178 ▶   // In this case the compiler generates the `ɵɵtemplate` instruction with
179 ▶   // the `null` as the tagName. The directive matching logic at runtime relies
180 │   // on this effect (see `isInlineTemplate`), thus using the 'ng-template' as
181 │   // a default value of the `tNode.value` is not feasible at this moment.
182 ▶   if (!tagName && nodeType === TNodeType.Container) {
183 ▶     tagName = 'ng-template';
184 │   }
185 │ 
```

176〜184 行目は `<ng-template *ngIf="true">` の特別扱いです。このとき `ɵɵtemplate` の名前は null なので、文面のために `'ng-template'` を入れます。デモの「\*ngIf（CommonModule なし）」は `<div *ngIf>` なので、生成コードは `domTemplate(0, …, 'div', 0)` で名前が `'div'`、文面も「known property of 'div'」になります。

📄 `angular/packages/core/src/render3/instructions/element_validation.ts` L195–225 （▶ の行: 195, 198, 200–201, 205–206, 208, 210, 213, 218, 223）

```ts
195 ▶   if (KNOWN_CONTROL_FLOW_DIRECTIVES.has(propName)) {
196 │     // Most likely this is a control flow directive (such as `*ngIf`) used in
197 │     // a template, but the directive or the `CommonModule` is not imported.
198 ▶     const correspondingImport = KNOWN_CONTROL_FLOW_DIRECTIVES.get(propName);
199 │     message +=
200 ▶       `\nIf the '${propName}' is an Angular control flow directive, ` +
201 ▶       `please make sure that either the '${correspondingImport}' directive or the 'CommonModule' is ${importLocation}.`;
202 │   } else {
203 │     // May be an Angular component, which is not imported/declared?
204 │     message +=
205 ▶       `\n1. If '${tagName}' is an Angular component and it has the ` +
206 ▶       `'${propName}' input, then verify that it is ${importLocation}.`;
207 │     // May be a Web Component?
208 ▶     if (tagName && tagName.indexOf('-') > -1) {
209 │       message +=
210 ▶         `\n2. If '${tagName}' is a Web Component then add 'CUSTOM_ELEMENTS_SCHEMA' ` +
211 │         `to the ${schemas} of this component to suppress this message.`;
212 │       message +=
213 ▶         `\n3. To allow any property add 'NO_ERRORS_SCHEMA' to ` +
214 │         `the ${schemas} of this component.`;
215 │     } else {
216 │       // If it's expected, the error can be suppressed by the `NO_ERRORS_SCHEMA` schema.
217 │       message +=
218 ▶         `\n2. To allow any property add 'NO_ERRORS_SCHEMA' to ` +
219 │         `the ${schemas} of this component.`;
220 │     }
221 │   }
222 │ 
223 ▶   reportUnknownPropertyError(message);
224 │ }
225 │ 
```

1. **195〜201 行目：制御フローの名前なら CommonModule の案内**

   名前が 290〜300 行目の表（ngIf・ngFor・ngSwitchCase・ngSwitchDefault）にあれば、対応するディレクティブか CommonModule を imports に、と案内します。デモの「\*ngIf」の文面です。
2. **203〜206 行目：コンポーネントの入力かもしれない**

   1 つ目の案内は、そのタグが Angular のコンポーネントで入力を持つなら imports（か NgModule）を確かめよ、です。
3. **208〜214 行目：ハイフンがあれば Web Component の案内**

   タグにハイフンがあると、2 つ目に CUSTOM\_ELEMENTS\_SCHEMA、3 つ目に NO\_ERRORS\_SCHEMA を案内します。無ければ 216〜219 行目で NO\_ERRORS\_SCHEMA だけです。
4. **223 行目：出すか投げるか**

   `reportUnknownPropertyError`（element\_validation.ts:226〜232）で、strict モードなら NG0303 を投げ、そうでなければ `console.error` です（6 節）。

> [!WARNING]
> **ハマりどころ**
>
> `<ng-container [foo]>` では、208 行目の `indexOf('-')` が `ng-container` のハイフンに当たり、「'ng-container' が Web Component なら CUSTOM\_ELEMENTS\_SCHEMA を」と案内します（デモの「&lt;ng-container \[foo\]&gt;」）。そして実際に CUSTOM\_ELEMENTS\_SCHEMA を足すと、`setDomProperty` のコンテナの枝（shared.ts:312）が `matchingSchemas`（element\_validation.ts:306〜320）を通り、**何も出なくなります**（デモの「… + CUSTOM\_ELEMENTS\_SCHEMA」）。
>
> AOT は違います。compiler/src/schema/dom\_element\_schema\_registry.ts:400〜403 が ng-container と ng-content を CUSTOM\_ELEMENTS\_SCHEMA より先に除くので、同じテンプレートに同じ schemas を付けても NG8002 が出ます。文面も compiler-cli/src/ngtsc/typecheck/src/dom.ts:110〜113 で「CommonModule を imports に」です（下の AOT の診断）。この文面を足した bd6d82bcb77（2022-05-25、#46147）の説明は「AOT と似た文面にする」でした。新しい本家（74961c66242）でも element\_validation.ts に変更はありません。

📄 `同じ入力を ng build（AOT）でコンパイルしたときの診断（22.2.7）`

```
# AOT（ng build）で次のテンプレートをコンパイルしたときの診断
# template: `<foo [bar]="1"></foo><div [foo]="1"></div><ng-container [foo]="1"></ng-container>`
✘ [ERROR] NG8001: 'foo' is not a known element:
1. If 'foo' is an Angular component, then verify that it is included in the '@Component.imports' of this component.
2. To allow any element add 'NO_ERRORS_SCHEMA' to the '@Component.schemas' of this component. Find more at https://next.angular.dev/errors/NG8001 [plugin angular-compiler]
✘ [ERROR] NG8002: Can't bind to 'bar' since it isn't a known property of 'foo'. Find more at https://next.angular.dev/errors/NG8002 [plugin angular-compiler]
✘ [ERROR] NG8002: Can't bind to 'foo' since it isn't a known property of 'div'. Find more at https://next.angular.dev/errors/NG8002 [plugin angular-compiler]
✘ [ERROR] NG8002: Can't bind to 'foo' since it isn't a known property of 'ng-container'.
1. If 'foo' is an Angular directive, then add 'CommonModule' to the '@Component.imports' of this component.
2. To allow any property add 'NO_ERRORS_SCHEMA' to the '@Component.schemas' of this component. Find more at https://next.angular.dev/errors/NG8002 [plugin angular-compiler]

# schemas: [CUSTOM_ELEMENTS_SCHEMA] を付けて次のテンプレートをコンパイルしたときの診断（my-el には出ない）
# template: `<ng-container [foo]="1"></ng-container><my-el [foo]="1"></my-el>`
✘ [ERROR] NG8002: Can't bind to 'foo' since it isn't a known property of 'ng-container'.
1. If 'foo' is an Angular directive, then add 'CommonModule' to the '@Component.imports' of this component.
2. To allow any property add 'NO_ERRORS_SCHEMA' to the '@Component.schemas' of this component. Find more at https://next.angular.dev/errors/NG8002 [plugin angular-compiler]

```

## 5. standalone か NgModule か、どのコンポーネントか

📄 `angular/packages/core/src/render3/instructions/element_validation.ts` L233–270 （▶ の行: 235–236, 244, 246–247, 250, 252, 265, 267, 269）

```ts
233 │ 
234 │ /**
235 ▶  * WARNING: this is a **dev-mode only** function (thus should always be guarded by the `ngDevMode`)
236 ▶  * and must **not** be used in production bundles. The function makes megamorphic reads, which might
237 │  * be too slow for production mode and also it relies on the constructor function being available.
238 │  *
239 │  * Gets a reference to the host component def (where a current component is declared).
240 │  *
241 │  * @param lView An `LView` that represents a current component that is being rendered.
242 │  */
243 │ export function getDeclarationComponentDef(lView: LView): ComponentDef<unknown> | null {
244 ▶   !ngDevMode && throwError('Must never be called in production mode');
245 │ 
246 ▶   const declarationLView = lView[DECLARATION_COMPONENT_VIEW] as LView<Type<unknown>>;
247 ▶   const context = declarationLView[CONTEXT];
248 │ 
249 │   // Unable to obtain a context.
250 ▶   if (!context) return null;
251 │ 
252 ▶   return context.constructor ? getComponentDef(context.constructor) : null;
253 │ }
254 │ 
255 │ /**
256 │  * WARNING: this is a **dev-mode only** function (thus should always be guarded by the `ngDevMode`)
257 │  * and must **not** be used in production bundles. The function makes megamorphic reads, which might
258 │  * be too slow for production mode.
259 │  *
260 │  * Checks if the current component is declared inside of a standalone component template.
261 │  *
262 │  * @param lView An `LView` that represents a current component that is being rendered.
263 │  */
264 │ export function isHostComponentStandalone(lView: LView): boolean {
265 ▶   !ngDevMode && throwError('Must never be called in production mode');
266 │ 
267 ▶   const componentDef = getDeclarationComponentDef(lView);
268 │   // Treat host component as non-standalone if we can't obtain the def.
269 ▶   return !!componentDef?.standalone;
270 │ }
```

📄 `angular/packages/core/src/render3/instructions/element_validation.ts` L271–305 （▶ の行: 283, 285–287, 292, 295–296, 299）

```ts
271 │ 
272 │ /**
273 │  * WARNING: this is a **dev-mode only** function (thus should always be guarded by the `ngDevMode`)
274 │  * and must **not** be used in production bundles. The function makes megamorphic reads, which might
275 │  * be too slow for production mode.
276 │  *
277 │  * Constructs a string describing the location of the host component template. The function is used
278 │  * in dev mode to produce error messages.
279 │  *
280 │  * @param lView An `LView` that represents a current component that is being rendered.
281 │  */
282 │ export function getTemplateLocationDetails(lView: LView): string {
283 ▶   !ngDevMode && throwError('Must never be called in production mode');
284 │ 
285 ▶   const hostComponentDef = getDeclarationComponentDef(lView);
286 ▶   const componentClassName = hostComponentDef?.type?.name;
287 ▶   return componentClassName ? ` (used in the '${componentClassName}' component template)` : '';
288 │ }
289 │ 
290 │ /**
291 │  * The set of known control flow directives and their corresponding imports.
292 ▶  * We use this set to produce a more precises error message with a note
293 │  * that the `CommonModule` should also be included.
294 │  */
295 ▶ export const KNOWN_CONTROL_FLOW_DIRECTIVES = new Map([
296 ▶   ['ngIf', 'NgIf'],
297 │   ['ngFor', 'NgFor'],
298 │   ['ngSwitchCase', 'NgSwitchCase'],
299 ▶   ['ngSwitchDefault', 'NgSwitchDefault'],
300 │ ]);
301 │ /**
302 │  * Returns true if the tag name is allowed by specified schemas.
303 │  * @param schemas Array of schemas
304 │  * @param tagName Name of the tag
305 │  */
```

1. **246〜247 行目：宣言したコンポーネントの LView の CONTEXT**

   `lView[DECLARATION_COMPONENT_VIEW]` は、いまのビュー（埋め込みビューかもしれない）を宣言したコンポーネントのビューです。その `CONTEXT` がコンポーネントのインスタンスです。
2. **252 行目：インスタンスの constructor から ɵcmp**

   235〜237 行目の注意のとおり、constructor を読む「megamorphic」な読み方なので開発モード専用で、244 行目は本番で呼ばれたら投げます。
3. **269 行目と 286〜287 行目：文面の 2 か所**

   `standalone` なら「@Component.imports / @Component.schemas」、そうでなければ「@NgModule」。クラス名は「(used in the 'VEl' component template)」になります。デモの「NgModule で宣言したコンポーネント」の文面は「a part of an @NgModule where this component is declared」と「'@NgModule.schemas'」です。

292 行目のコメントの「precises」は「precise」の誤字です。

## 6. strict モード：投げると起動が止まる

📄 `angular/packages/core/src/render3/instructions/element_validation.ts` L32–39 （▶ の行: 36–37）

```ts
32 │ 
33 │ /**
34 │  * Gets the current value of the strict mode.
35 │  */
36 ▶ export function ɵgetUnknownElementStrictMode() {
37 ▶   return shouldThrowErrorOnUnknownElement;
38 │ }
39 │ 
```

フラグの set と get（element\_validation.ts:29〜31・47〜49 の setter は[schemas の章](../ngmodule/16-ngmodule-schemas.md)の 6 節。get はこの 36〜38 行目と前の引用の 54〜56 行目）は、TestBed が `errorOnUnknownElements` と `errorOnUnknownProperties` を反映するためのものです。デモの「ɵsetUnknownElementStrictMode(true)」では、起動の前にフラグを立てると、要素の検査が作成モードの途中で `RuntimeError` を投げ、`bootstrapApplication` の Promise が失敗します。コンソールには ErrorHandler の「ERROR RuntimeError: NG0304」と、記録用アプリの catch の出力の 2 つが出ました。DOM の `<foo>` は作られたあとで投げたので残っています。

## 7. DOM のプロパティの命令と、その文書

📄 `angular/packages/core/src/render3/instructions/dom_property.ts` L20–32 （▶ の行: 20, 23, 25）

```ts
20 ▶ import {loadComponentRenderer, setDomProperty, storePropertyBindingMetadata} from './shared';
21 │ 
22 │ /**
23 ▶  * Update a DOM property on an element.
24 │  *
25 ▶  * @param propName Name of property..
26 │  * @param value New value to write.
27 │  * @param sanitizer An optional function used to sanitize the value.
28 │  * @returns This function returns itself so that it may be chained
29 │  *  (e.g. `domProperty('name', ctx.name)('title', ctx.title)`)
30 │  *
31 │  * @codeGenApi
32 │  */
```

📄 `angular/packages/core/src/render3/instructions/dom_property.ts` L48–87 （▶ の行: 49, 54, 56, 60, 63, 81–83）

```ts
48 │ 
49 ▶ // TODO(crisbeto): try to fold this into `domProperty`. Main difference is the renderer.
50 │ /**
51 │  * Updates a synthetic host binding (e.g. `[@foo]`) on a component or directive.
52 │  *
53 │  * This instruction is for compatibility purposes and is designed to ensure that a
54 ▶  * synthetic host binding (e.g. `@HostBinding('@foo')`) properly gets rendered in
55 │  * the component's renderer. Normally all host bindings are evaluated with the parent
56 ▶  * component's renderer, but, in the case of animation @triggers, they need to be
57 │  * evaluated with the sub component's renderer (because that's where the animation
58 │  * triggers are defined).
59 │  *
60 ▶  * Do not use this instruction as a replacement for `elementProperty`. This instruction
61 │  * only exists to ensure compatibility with the ViewEngine's host binding behavior.
62 │  *
63 ▶  * @param index The index of the element to update in the data array
64 │  * @param propName Name of property. Because it is going to DOM, this is not subject to
65 │  *        renaming as part of minification.
66 │  * @param value New value to write.
67 │  * @param sanitizer An optional function used to sanitize the value.
68 │  *
69 │  * @codeGenApi
70 │  */
71 │ export function ɵɵsyntheticHostProperty<T>(
72 │   propName: string,
73 │   value: T | NO_CHANGE,
74 │   sanitizer?: SanitizerFn | null,
75 │ ): typeof ɵɵsyntheticHostProperty {
76 │   const lView = getLView();
77 │   const bindingIndex = nextBindingIndex();
78 │   if (bindingUpdated(lView, bindingIndex, value)) {
79 │     const tView = getTView();
80 │     const tNode = getSelectedTNode();
81 ▶     const currentDef = getCurrentDirectiveDef(tView.data);
82 ▶     const renderer = loadComponentRenderer(currentDef, tNode, lView);
83 ▶     setDomProperty(tNode, lView, propName, value, renderer, sanitizer);
84 │     ngDevMode && storePropertyBindingMetadata(tView.data, tNode, propName, bindingIndex);
85 │   }
86 │   return ɵɵsyntheticHostProperty;
87 │ }
```

`ɵɵdomProperty`（dom\_property.ts:33〜47、[属性とプロパティの章](../domr/05-domr-attributes-properties.md)）は入力を探さずに `setDomProperty` を呼ぶ命令で、DOM だけのテンプレートと、ホストの束縛で使われます。`ɵɵsyntheticHostProperty` は、旧来のアニメーション（`@HostBinding('@foo')`）のための版で、81〜82 行目で「いまのディレクティブがコンポーネントなら、子コンポーネントの方のレンダラー」を選び、83 行目でそのレンダラーで書きます（`loadComponentRenderer` は[次章](09-inx-shared-render.md)）。49 行目の TODO は「`domProperty` に畳みたい。違いはレンダラーだけ」です。

文書には古い部分があります。60 行目の `elementProperty` という命令はいまはありません（core/src に 0 件）。63 行目の `@param index` は引数にありません（71〜75 行目）。25 行目は「property..」と点が 2 つです。

📄 `angular/packages/core/src/render3/instructions/attribute.ts` L11–25 （▶ の行: 11, 16, 18–19）

```ts
11 ▶ import {elementAttributeInternal, storePropertyBindingMetadata} from './shared';
12 │ 
13 │ /**
14 │  * Updates the value of or removes a bound attribute on an Element.
15 │  *
16 ▶  * Used in the case of `[attr.title]="value"`
17 │  *
18 ▶  * @param name name The name of the attribute.
19 ▶  * @param value value The attribute is removed when value is `null` or `undefined`.
20 │  *                  Otherwise the attribute value is set to the stringified value.
21 │  * @param sanitizer An optional function used to sanitize the value.
22 │  * @param namespace Optional namespace to use when setting the attribute.
23 │  *
24 │  * @codeGenApi
25 │  */
```

📄 `angular/packages/core/src/render3/instructions/aria_property.ts` L16–35 （▶ の行: 17–20, 27–28）

```ts
16 │ import {
17 ▶   markDirtyIfOnPush,
18 ▶   setAllInputsForProperty,
19 ▶   setElementAttribute,
20 ▶   setNgReflectProperties,
21 │   storePropertyBindingMetadata,
22 │ } from './shared';
23 │ 
24 │ /**
25 │  * Update an ARIA attribute on a selected element.
26 │  *
27 ▶  * If the attribute name also exists as an input property on any of the element's directives, those
28 ▶  * inputs will be set instead of the element attribute.
29 │  *
30 │  * @param name Name of the ARIA attribute (beginning with `aria-`).
31 │  * @param value New value to write.
32 │  * @returns This function returns itself so that it may be chained.
33 │  *
34 │  * @codeGenApi
35 │  */
```

`ɵɵattribute` は `[attr.title]`（16 行目）の命令で、11 行目の `elementAttributeInternal` が本体です。18〜19 行目の「name name」「value value」は語の重複です。`ɵɵariaProperty` は 27〜28 行目のとおり、同じ名前の入力があればそちらへ、無ければ属性へ書きます。デモの「\[title\]・\[attr.foo\]・\[aria-label\]」は JIT の DOM だけのモードで、`[aria-label]` は `ɵɵariaProperty` ではなく `ɵɵattribute` で出ています。入力の相手がいないと分かっているモードでは、コンパイラが属性の束縛に書き換えるからです（compiler/src/template/pipeline/src/phases/binding\_specialization.ts:99〜102）。

## 8. デモ：JIT と AOT で、出たメッセージと出なかったもの

> **🧪 記録：@angular/core 22.2.7 の dev ビルドで、知らない要素とプロパティを描画したとき**
>
> 記録のスクリプト ch8.mjs が、場面ごとのコンポーネントを headless Chrome で起動し、検査の関数の入口と引数、コンソールに出たエラーを記録しました。JIT の場面は、AOT のアプリの中でデコレーターを関数として呼んだコンポーネントです。仕組みは[第 7 回](07-inx-element-container-template.md)の lib.mjs と main.ts です。
>
> ▶ [このデモはサイトで動かせます](https://angular-deep-dive-cyan.vercel.app/chapter/inx-element-validation)

📄 `記録のスクリプト ch8.mjs`

```js
// 第 8 回の記録：知らない要素とプロパティの検査（JIT と AOT）
import fs from 'node:fs';
import {record, scrub} from './lib.mjs';

const probes = [
  {fn: 'validateElementIsKnown', at: 'const tagName = tNode.value;', expr: `__rec('validateElementIsKnown', {tag: tNode.value, schemas: tView.schemas.map(s => s.name), directiveHost: tNode.directiveEnd > tNode.directiveStart, native: __desc(lView[tNode.index]), unknownElement: lView[tNode.index] instanceof HTMLUnknownElement})`},
  {fn: 'validateElementIsKnown', at: 'if (tView.schemas === null) return;', expr: `tView.schemas === null && __rec('validateElementIsKnown（schemas が null で戻る）', {tag: tNode.value})`},
  {fn: 'isPropertyValid', expr: `__rec('isPropertyValid', {propName, tagName, schemas: schemas === null ? null : schemas.map(s => s.name), inElement: propName in element2})`},
  {fn: 'handleUnknownPropertyError', expr: `__rec('handleUnknownPropertyError', {propName, tagName, nodeType})`},
  {fn: 'setDomProperty', expr: `__rec('setDomProperty', {propName, value: String(value), tNodeType: __tnode(tNode).type, firstUpdatePass: lView[1].firstUpdatePass})`},
  {fn: 'ɵɵproperty', expr: `__rec('ɵɵproperty', {propName, value: String(value)})`},
  {fn: 'ɵɵdomProperty', expr: `__rec('ɵɵdomProperty', {propName, value: String(value)})`},
  {fn: 'ɵɵattribute', expr: `__rec('ɵɵattribute', {name, value: String(value)})`},
  {fn: 'ɵɵariaProperty', expr: `__rec('ɵɵariaProperty', {name, value: String(value)})`},
  {fn: 'renderView', at: 'lView[FLAGS] &= -5;', expr: `tView.type !== 0 && __rec('renderView の終わり', {template: tView.template?.name, schemas: tView.schemas === null ? null : tView.schemas.map(s => s.name)})`},
];
const scenes = [
  {key: 'v-el'}, {key: 'v-el-dash'}, {key: 'v-el-defined'}, {key: 'v-el-custom'}, {key: 'v-el-custom-nodash'},
  {key: 'v-noerrors'}, {key: 'v-prop', actions: ['値を変える', '値を変える']}, {key: 'v-prop-known'}, {key: 'v-ngif'},
  {key: 'v-container-prop'}, {key: 'v-container-prop-custom'}, {key: 'v-module'}, {key: 'v-strict-el'}, {key: 'v-strict-prop'},
  {key: 'v-aot-custom'}, {key: 'v-aot-plain'},
];
const out = await record({dist: '../app/dist/app/browser', port: 8872, probes, scenes});
fs.writeFileSync('ch8.json', scrub(JSON.stringify(out, null, 1)));
for (const s of out) {
  console.log('==', s.key);
  for (const st of s.steps) { console.log('#', st.label); for (const l of st.log) console.log(JSON.stringify(l)); console.log('DOM', st.dom.trim()); for (const c of st.console) console.log('CONSOLE', c.type, c.text.slice(0, 600)); }
  for (const src of s.sources) console.log('--', src.name, '\n' + src.text);
}

```

📄 `記録用アプリの場面 ch8.ts`

```ts
import {
  Component,
  CUSTOM_ELEMENTS_SCHEMA,
  NgModule,
  NO_ERRORS_SCHEMA,
  provideZonelessChangeDetection,
  signal,
  ɵsetUnknownElementStrictMode,
  ɵsetUnknownPropertyStrictMode,
} from '@angular/core';
import {BrowserModule, bootstrapApplication, platformBrowser} from '@angular/platform-browser';
import {ACTIONS, SceneEntry} from './types';

// JIT のコンポーネント：デコレーターを関数として呼ぶので、ビルド時の AOT コンパイラは見ない
function jit(template: string, extra: Record<string, unknown> = {}, body: any = class {}) {
  return Component({selector: 'app-root', template, ...extra})(body);
}

class VEl {}
class VElDash {}
class VElDefined {}
class VElCustom {}
class VElCustomNoDash {}
class VNoErrors {}
class VProp {
  n = signal(0);
  constructor() {
    ACTIONS['値を変える'] = () => this.n.update((v) => v + 1);
  }
}
class VPropKnown {}
class VNgIf {}
class VContainerProp {}
class VContainerPropCustom {}
class VStrictEl {}
class VStrictProp {}
class VModChild {}
class VMod {}

jit(`<foo></foo>`, {}, VEl);
jit(`<my-el></my-el>`, {}, VElDash);
jit(`<my-def></my-def>`, {}, VElDefined);
jit(`<my-el [foo]="1"></my-el>`, {schemas: [CUSTOM_ELEMENTS_SCHEMA]}, VElCustom);
jit(`<foo [bar]="1"></foo>`, {schemas: [CUSTOM_ELEMENTS_SCHEMA]}, VElCustomNoDash);
jit(`<foo [bar]="1"></foo>`, {schemas: [NO_ERRORS_SCHEMA]}, VNoErrors);
jit(`<div [foo]="n()"></div>`, {}, VProp);
jit(`<div [title]="'t'" [attr.foo]="1" [aria-label]="'x'"></div>`, {}, VPropKnown);
jit(`<div *ngIf="true">x</div>`, {}, VNgIf);
jit(`<ng-container [foo]="1"></ng-container>`, {}, VContainerProp);
jit(`<ng-container [foo]="1"></ng-container>`, {schemas: [CUSTOM_ELEMENTS_SCHEMA]}, VContainerPropCustom);
jit(`<foo></foo>`, {}, VStrictEl);
jit(`<div [foo]="1"></div>`, {}, VStrictProp);
Component({selector: 'app-root', standalone: false, template: `<foo [bar]="1"></foo>`})(VModChild);
NgModule({
  declarations: [VModChild],
  imports: [BrowserModule],
  bootstrap: [VModChild],
  providers: [provideZonelessChangeDetection()],
})(VMod);

// AOT のコンポーネント（比べるため）
@Component({selector: 'app-root', schemas: [CUSTOM_ELEMENTS_SCHEMA], template: `<my-el [foo]="1"></my-el>`})
export class VAotCustom {}

@Component({selector: 'app-root', template: `<p [title]="'t'">aot</p>`})
export class VAotPlain {}

const boot = (c: any) => () => bootstrapApplication(c, {providers: [provideZonelessChangeDetection()]});

export const CH8: Record<string, SceneEntry> = {
  'v-el': {cmp: VEl},
  'v-el-dash': {cmp: VElDash},
  'v-el-defined': {
    boot: () => {
      customElements.define('my-def', class extends HTMLElement {});
      return boot(VElDefined)();
    },
  },
  'v-el-custom': {cmp: VElCustom},
  'v-el-custom-nodash': {cmp: VElCustomNoDash},
  'v-noerrors': {cmp: VNoErrors},
  'v-prop': {cmp: VProp},
  'v-prop-known': {cmp: VPropKnown},
  'v-ngif': {cmp: VNgIf},
  'v-container-prop': {cmp: VContainerProp},
  'v-container-prop-custom': {cmp: VContainerPropCustom},
  'v-module': {boot: () => platformBrowser().bootstrapModule(VMod)},
  'v-strict-el': {
    boot: () => {
      ɵsetUnknownElementStrictMode(true);
      return boot(VStrictEl)();
    },
  },
  'v-strict-prop': {
    boot: () => {
      ɵsetUnknownPropertyStrictMode(true);
      return boot(VStrictProp)();
    },
  },
  'v-aot-custom': {cmp: VAotCustom},
  'v-aot-plain': {cmp: VAotPlain},
};

```

記録の前に、22.2.7 の bundle とソースを比べました。この章の関数（`validateElementIsKnown`・`isPropertyValid`・`handleUnknownPropertyError`・`matchingSchemas`・`ɵɵdomProperty` など）は同じでした。`setDomProperty` だけは、22.2.7 と新しい本家に `unwrapImgVideoSrcValue`（img と video の src の扱い）が足されていますが、検査の部分は同じです。

## テストと直し方

- test/acceptance/ng\_module\_spec.ts の `describe('schemas')`（:227）に検査の it が並びます。``it('should log an error on unknown props of `ng-container` if NO_ERRORS_SCHEMA is absent')``（:284）と `it('should report unknown property bindings on ng-container')`（:540）は、文面の 1 行目（「Can't bind to … of 'ng-container'」）しか確かめていません。案内の行と、CUSTOM\_ELEMENTS\_SCHEMA との組み合わせを確かめる it はありません。
- `it('should log an error on unknown props and include a note on Web Components')`（:573）がハイフンのある要素の案内、`it('should not log unknown property warning for AOT-compiled components')`（:766）が 1 節の null を確かめます。
- test/acceptance/property\_binding\_spec.ts の `describe('property bindings')`（:24）が束縛の側です。

📄 `ターミナル（作業木で実行）`

```
cd <作業木>   # 8576f161ae4 から作った angular-fix の作業木
pnpm bazel test //packages/core/test/acceptance:acceptance \
  --nocache_test_results --test_output=all \
  '--test_arg=--filter=NgModule schemas|property bindings'
```

📄 `出力（2026-12-05 に実行）`

```
Ran 70 of 2693 specs
70 specs, 0 failures
//packages/core/test/acceptance:acceptance                               PASSED in 1.6s
```

1. **ng-container と CUSTOM\_ELEMENTS\_SCHEMA なら**

   AOT と揃えるなら、element\_validation.ts の `matchingSchemas`（element\_validation.ts:306〜320）の CUSTOM\_ELEMENTS\_SCHEMA の条件で `ng-container` と `ng-content` を除きます。要素の検査も同じ関数を使うので、要素の側の挙動が変わらないこと（ng- で始まる要素名は 2 節の検査に来ない）も確かめます。spec は ng\_module\_spec.ts の :540 の隣に「CUSTOM\_ELEMENTS\_SCHEMA があっても ng-container の知らないプロパティは報告する」を足します。
2. **案内の文面なら**

   handleUnknownPropertyError の 208 行目の前に、dom.ts:110〜113 と同じ `tagName.startsWith('ng-')` の枝を足します。spec は :540 の it の期待値に案内の行を足します。

## 聞かれそうな質問

**Q. ng serve で動かしているのに NG0304 が出ないのはなぜですか。**

AOT でコンパイルしたコンポーネントは tView.schemas が null で、検査の関数が先頭で戻るからです（element\_validation.ts:80・150）。実行時の検査は JIT のコンポーネント、つまりほとんどの場合 TestBed の中でだけ動きます。

**Q. 知らないプロパティのエラーが、値を変えても 2 回目は出ないのはなぜですか。**

1 回目の描画で setDomProperty が検査のあとに必ず renderer.setProperty を呼び（shared.ts:308）、要素にその名前の expando ができるので、次からは `propName in element`（element\_validation.ts:154）が true になるからです。

**Q. 文面が「@Component.imports」か「@NgModule」かは、何で決まりますか。**

テンプレートを宣言したコンポーネントの ɵcmp.standalone です。lView\[DECLARATION\_COMPONENT\_VIEW\] の CONTEXT の constructor から def を引きます（246〜252・267〜269 行目）。

**Q. CUSTOM\_ELEMENTS\_SCHEMA を付けると、&lt;ng-container \[foo\]&gt; はどうなりますか。**

JIT（実行時）では何も出なくなります（'ng-container' にハイフンがあり matchingSchemas が true）。AOT ではレジストリが ng-container を先に除くので NG8002 が出ます。記録で両方を確かめました。

**Q. \*ngIf を書いて CommonModule を忘れたとき、文面は何と言いますか。**

「Can't bind to 'ngIf' since it isn't a known property of 'div'」に続けて、NgIf か CommonModule を imports に入れるよう案内します（195〜201・290〜300 行目）。タグ名は \* を書いた要素の名前です。

## 読み終えて

- 実行時の検査は JIT 専用で、AOT のコンポーネントでは schemas が null のため素通りします。
- 文面は宣言したコンポーネントの ɵcmp を開発モードでだけ引いて組み、standalone か NgModule かで言い回しを変えます。
- 知らないプロパティの検査は、要素にプロパティを書いた時点で黙ります。
- ng-container の知らないプロパティは、JIT と AOT で CUSTOM\_ELEMENTS\_SCHEMA の効き方と案内の文面が違います。

---

← 前: [要素・ng-container・ng-template の命令の読み残し](07-inx-element-container-template.md)  
次: [shared.ts と描画の入口の読み残し](09-inx-shared-render.md) →
