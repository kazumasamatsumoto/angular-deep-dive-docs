[目次](../README.md) › [マイグレーションの読み残し：standalone・制御フロー・inject・signal の移行を行で埋める](README.md) › 第 6 回 / 全 12 回

# @if・@for・@switch を書く：ifs・fors・switches・cases

> ifs.ts・fors.ts・switches.ts・cases.ts と util.ts の書き換えの側：else・then・as・let の形ごとの @if の組み立て、\*ngFor の index などの別名と trackBy を @for の let と track に移す方法、ngSwitchCase と ngSwitchDefault、字下げ、移せない形の警告。星の無い ngSwitchCase の意味の変化と、1 行のテンプレートで壊れる ngTemplateOutlet の印。

angular/angular · 読了 約 13 分 · 発展 · [サイトで読む（デモが動きます）](https://angular-deep-dive-cyan.vercel.app/chapter/migx-control-flow-blocks)

---

この章で分かること：制御フローへの移行が、\*ngIf の `else`・`then`・`as`・`let` の形ごとに `@if` をどう組み立て、\*ngFor の `index`・`odd` などの別名と `trackBy` を `@for` の `let` と `track` にどう移し、`ngSwitchCase` を `@case` にし、最後に字下げをし直すかです。形を 20 通りに変えて本物を走らせた記録で、移せない形の結果と、意味や文字列が壊れる 2 つの形も確かめます。

読む対象は `packages/core/schematics/ng-generate/control-flow-migration/` の `ifs.ts`・`fors.ts`・`switches.ts`・`cases.ts` と、`types.ts`・`util.ts` の書き換えの側です。5 通りへの振り分け（`migrateNgIf`）、いちばん単純な `buildIfBlock` と `else` の `buildIfElseBlock`、\*ngFor の `track` の基本、`ngSwitch` の子の確かめ、要素を 3 つに切る `getMainBlock`、印を中身に置き換える `processNgTemplates` は[「制御フローへの移行」の章](../mig/12-mig-control-flow.md)で読みました。集める側（`ElementCollector`・段・`ng-template` の回数）は[第 5 回](05-migx-control-flow-parse.md)、できたブロックがコンパイラでどう読まれるかは[ブロック構文の解析の章](../compiler/08-compiler-control-flow-blocks.md)です。

1. [1. standalone への移行の入口](01-migx-standalone-modes.md)
2. [2. 宣言を standalone にする](02-migx-to-standalone.md)
3. [3. 要らなくなった NgModule を消す](03-migx-prune-modules.md)
4. [4. bootstrapApplication に切り替える](04-migx-standalone-bootstrap.md)
5. [5. 制御フローへの移行の解析](05-migx-control-flow-parse.md)
6. **6. @if・@for・@switch を書く**（この章）
7. [7. inject() への移行の分析](07-migx-inject-analysis.md)
8. [8. inject() への移行の書き換え](08-migx-inject-rewrite.md)
9. [9. signal input への移行の内側](09-migx-signal-input-internals.md)
10. [10. ngClass と ngStyle](10-migx-ngclass-ngstyle.md)
11. [11. クエリと output の移行の残り](11-migx-queries-outputs.md)
12. [12. spec と issue](12-migx-tests-issues.md)

## 1. \*ngIf：条件と名前を取り出し、else・then・as・let を組み立てる

### \*ngIf の値から、条件とテンプレートの名前を取り出す

📄 `angular/packages/core/schematics/ng-generate/control-flow-migration/ifs.ts` L22–36 （▶ の行: 22–24, 26）

```ts
22 ▶ export const ngif = '*ngIf';
23 ▶ export const boundngif = '[ngIf]';
24 ▶ export const nakedngif = 'ngIf';
25 │ 
26 ▶ const ifs = [ngif, nakedngif, boundngif];
27 │ 
28 │ /**
29 │  * Replaces structural directive ngif instances with new if.
30 │  * Returns null if the migration failed (e.g. there was a syntax error).
31 │  */
32 │ export function migrateIf(template: string): {
33 │   migrated: string;
34 │   errors: MigrateError[];
35 │   changed: boolean;
36 │ } {
```

📄 `angular/packages/core/schematics/ng-generate/control-flow-migration/types.ts` L142–181 （▶ の行: 143–146, 154–155, 160–163, 166–167, 171, 173, 177–178, 180）

```ts
142 │   normalizeConditionString(value: string): string {
143 ▶     value = this.insertSemicolon(value, value.indexOf(' else '));
144 ▶     value = this.insertSemicolon(value, value.indexOf(' then '));
145 ▶     value = this.insertSemicolon(value, value.indexOf(' let '));
146 ▶     return value.replace(';;', ';');
147 │   }
148 │ 
149 │   insertSemicolon(str: string, ix: number): string {
150 │     return ix > -1 ? `${str.slice(0, ix)};${str.slice(ix)}` : str;
151 │   }
152 │ 
153 │   getCondition(): string {
154 ▶     const chunks = this.normalizeConditionString(this.attr.value).split(';');
155 ▶     let condition = chunks[0];
156 │ 
157 │     // checks for case of no usage of `;` in if else / if then else
158 │     const elseIx = condition.indexOf(' else ');
159 │     const thenIx = condition.indexOf(' then ');
160 ▶     if (thenIx > -1) {
161 ▶       condition = condition.slice(0, thenIx);
162 ▶     } else if (elseIx > -1) {
163 ▶       condition = condition.slice(0, elseIx);
164 │     }
165 │ 
166 ▶     let letVar = chunks.find((c) => c.search(/\s*let\s/) > -1);
167 ▶     return condition + (letVar ? ';' + letVar : '');
168 │   }
169 │ 
170 │   getTemplateName(targetStr: string, secondStr?: string): string {
171 ▶     const targetLocation = this.attr.value.indexOf(targetStr);
172 │     const secondTargetLocation = secondStr ? this.attr.value.indexOf(secondStr) : undefined;
173 ▶     let templateName = this.attr.value.slice(
174 │       targetLocation + targetStr.length,
175 │       secondTargetLocation,
176 │     );
177 ▶     if (templateName.startsWith(':')) {
178 ▶       templateName = templateName.slice(1).trim();
179 │     }
180 ▶     return templateName.split(';')[0].trim();
181 │   }
```

1 段目が集める属性は 26 行目の 3 つで、`*ngIf`・`[ngIf]` と、`<ng-template ngIf …>` の星も括弧も無い `ngIf` です。`getCondition` は、143〜145 行目で ` else `・` then `・` let ` の前に `;` を差し込み、146 行目で `;;` を 1 つにしてから、154 行目で `;` で切った先頭を条件にします。166 行目で `let` を含む切れ端を探し、あれば `;` でつないで返します（`user; let u` → `user; let u`。`let` を `as` に直すのは下の組み立て）。`getTemplateName` は、`else` などの語の後ろから（2 つ目の語があればその前まで）を切り出し、177〜179 行目で `else: tpl` の `:` を外し、180 行目で `;` の前までを名前にします。

### else・then・as・let の組み立て

📄 `angular/packages/core/schematics/ng-generate/control-flow-migration/ifs.ts` L144–183 （▶ の行: 151, 153, 155–156, 161, 163–164, 168–169, 171, 175, 177–179）

```ts
144 │ function buildStandardIfElseBlock(
145 │   etm: ElementToMigrate,
146 │   tmpl: string,
147 │   elseString: string,
148 │   offset: number,
149 │ ): Result {
150 │   // includes the mandatory semicolon before as
151 ▶   const condition = etm
152 │     .getCondition()
153 ▶     .replace(' as ', '; as ')
154 │     // replace 'let' with 'as' whatever spaces are between ; and 'let'
155 ▶     .replace(/;\s*let/g, '; as');
156 ▶   const elsePlaceholder = getPlaceholder(etm.getTemplateName(elseString));
157 │   return buildIfElseBlock(etm, tmpl, condition, elsePlaceholder, offset);
158 │ }
159 │ 
160 │ function buildBoundIfElseBlock(etm: ElementToMigrate, tmpl: string, offset: number): Result {
161 ▶   const aliasAttrs = etm.aliasAttrs!;
162 │   const aliases = [...aliasAttrs.aliases.keys()];
163 ▶   if (aliasAttrs.item) {
164 ▶     aliases.push(aliasAttrs.item);
165 │   }
166 │ 
167 │   // includes the mandatory semicolon before as
168 ▶   let condition = etm.attr.value.replace(' as ', '; as ');
169 ▶   if (aliases.length > 1 || (aliases.length === 1 && condition.indexOf('; as') > -1)) {
170 │     // only 1 alias allowed
171 ▶     throw new Error(
172 │       'Found more than one alias on your ngIf. Remove one of them and re-run the migration.',
173 │     );
174 │   } else if (aliases.length === 1) {
175 ▶     condition += `; as ${aliases[0]}`;
176 │   }
177 ▶   const elsePlaceholder = getPlaceholder(etm.elseAttr!.value.trim());
178 ▶   if (etm.thenAttr !== undefined) {
179 ▶     const thenPlaceholder = getPlaceholder(etm.thenAttr!.value.trim());
180 │     return buildIfThenElseBlock(etm, tmpl, condition, thenPlaceholder, elsePlaceholder, offset);
181 │   }
182 │   return buildIfElseBlock(etm, tmpl, condition, elsePlaceholder, offset);
183 │ }
```

1. **151〜155 行目：`as` と `let` を `@if` の `; as` に**

   `user$ | async as u` の ` as ` を `; as ` に、`; let`（間の空白は問わない）を `; as` にします。記録の「\*ngIf; let u」は `@if (user; as u)` です。`NgIf` の `let u` も条件の値を受け取るので、意味は同じです。
2. **156 行目：else のテンプレートは名前の印だけ**

   中身は 4 つの段がすべて終わったあとで差し込みます（[前の章](../mig/12-mig-control-flow.md)の 5 節）。
3. **160〜183 行目：`<ng-template [ngIf] [ngIfElse] let-u="ngIf">` の形**

   別名は `let-` の属性から取り（161〜165 行目）、2 つ以上か、値に `as` もあるときは 171 行目で例外です（記録の「\[ngIf\] に別名が 2 つ」は警告が出て元のまま）。1 つなら 175 行目で `; as u` を足し、177〜182 行目で `[ngIfElse]`・`[ngIfThen]` の値から印を作ります。

📄 `angular/packages/core/schematics/ng-generate/control-flow-migration/ifs.ts` L214–246 （▶ の行: 222, 226–229, 244–245）

```ts
214 │ function buildStandardIfThenElseBlock(
215 │   etm: ElementToMigrate,
216 │   tmpl: string,
217 │   thenString: string,
218 │   elseString: string,
219 │   offset: number,
220 │ ): Result {
221 │   // includes the mandatory semicolon before as
222 ▶   const condition = etm
223 │     .getCondition()
224 │     .replace(' as ', '; as ')
225 │     // replace 'let' with 'as' whatever spaces are between ; and 'let'
226 ▶     .replace(/;\s*let/g, '; as');
227 ▶   const thenPlaceholder = getPlaceholder(etm.getTemplateName(thenString, elseString));
228 ▶   const elsePlaceholder = getPlaceholder(etm.getTemplateName(elseString));
229 ▶   return buildIfThenElseBlock(etm, tmpl, condition, thenPlaceholder, elsePlaceholder, offset);
230 │ }
231 │ 
232 │ function buildStandardIfThenBlock(
233 │   etm: ElementToMigrate,
234 │   tmpl: string,
235 │   thenString: string,
236 │   offset: number,
237 │ ): Result {
238 │   // includes the mandatory semicolon before as
239 │   const condition = etm
240 │     .getCondition()
241 │     .replace(' as ', '; as ')
242 │     // replace 'let' with 'as' whatever spaces are between ; and 'let'
243 │     .replace(/;\s*let/g, '; as');
244 ▶   const thenPlaceholder = getPlaceholder(etm.getTemplateName(thenString));
245 ▶   return buildIfThenBlock(etm, tmpl, condition, thenPlaceholder, offset);
246 │ }
```

📄 `angular/packages/core/schematics/ng-generate/control-flow-migration/ifs.ts` L248–277 （▶ の行: 256, 258, 260–261, 263–264, 266–267, 271–274）

```ts
248 │ function buildIfThenElseBlock(
249 │   etm: ElementToMigrate,
250 │   tmpl: string,
251 │   condition: string,
252 │   thenPlaceholder: string,
253 │   elsePlaceholder: string,
254 │   offset: number,
255 │ ): Result {
256 ▶   const lbString = etm.hasLineBreaks ? '\n' : '';
257 │ 
258 ▶   const originals = getOriginals(etm, tmpl, offset);
259 │ 
260 ▶   const startBlock = `${startMarker}@if (${condition}) {${lbString}`;
261 ▶   const elseBlock = `${lbString}} @else {${lbString}`;
262 │ 
263 ▶   const postBlock = thenPlaceholder + elseBlock + elsePlaceholder + `${lbString}}${endMarker}`;
264 ▶   const ifThenElseBlock = startBlock + postBlock;
265 │ 
266 ▶   const tmplStart = tmpl.slice(0, etm.start(offset));
267 ▶   const tmplEnd = tmpl.slice(etm.end(offset));
268 │ 
269 │   const updatedTmpl = tmplStart + ifThenElseBlock + tmplEnd;
270 │ 
271 ▶   // We ignore the contents of the element on if then else.
272 ▶   // If there's anything there, we need to account for the length in the offset.
273 ▶   const pre = originals.start.length + originals.childLength - startBlock.length;
274 ▶   const post = originals.end.length - postBlock.length;
275 │ 
276 │   return {tmpl: updatedTmpl, offsets: {pre, post}};
277 │ }
```

`then` があるときは、要素そのものではなく `then` のテンプレートを描くのが `NgIf` の決まりなので、`@if` の中身は then の印だけです（263 行目）。271〜273 行目のコメントのとおり、要素の中身は捨てるので、ずれの量 `pre` に子の長さ（`childLength`）も足します。227 行目、then の名前は `then` から `else` の前まで、else の名前は `else` の後ろです。記録の「\*ngIf; then; else」は `@if (user) { known } @else { guest }` の中身になり、2 つの `ng-template` は消えています。

📄 `angular/packages/core/schematics/ng-generate/control-flow-migration/ifs.ts` L279–306 （▶ の行: 290, 292, 295–296, 302–303）

```ts
279 │ function buildIfThenBlock(
280 │   etm: ElementToMigrate,
281 │   tmpl: string,
282 │   condition: string,
283 │   thenPlaceholder: string,
284 │   offset: number,
285 │ ): Result {
286 │   const lbString = etm.hasLineBreaks ? '\n' : '';
287 │ 
288 │   const originals = getOriginals(etm, tmpl, offset);
289 │ 
290 ▶   const startBlock = `${startMarker}@if (${condition}) {${lbString}`;
291 │ 
292 ▶   const postBlock = thenPlaceholder + `${lbString}}${endMarker}`;
293 │   const ifThenBlock = startBlock + postBlock;
294 │ 
295 ▶   const tmplStart = tmpl.slice(0, etm.start(offset));
296 ▶   const tmplEnd = tmpl.slice(etm.end(offset));
297 │ 
298 │   const updatedTmpl = tmplStart + ifThenBlock + tmplEnd;
299 │ 
300 │   // We ignore the contents of the element on if then else.
301 │   // If there's anything there, we need to account for the length in the offset.
302 ▶   const pre = originals.start.length + originals.childLength - startBlock.length;
303 ▶   const post = originals.end.length - postBlock.length;
304 │ 
305 │   return {tmpl: updatedTmpl, offsets: {pre, post}};
306 │ }
```

`then` だけのときも同じで、`@else` の無い形です。

## 2. \*ngFor：別名と track

📄 `angular/packages/core/schematics/ng-generate/control-flow-migration/fors.ts` L61–91 （▶ の行: 67, 70, 72, 76–78, 87–88, 90）

```ts
61 │   let offset = 0;
62 │   let nestLevel = -1;
63 │   let postOffsets: number[] = [];
64 │   for (const el of visitor.elements) {
65 │     let migrateResult: Result = {tmpl: result, offsets: {pre: 0, post: 0}};
66 │     // applies the post offsets after closing
67 ▶     offset = reduceNestingOffset(el, nestLevel, offset, postOffsets);
68 │ 
69 │     try {
70 ▶       migrateResult = migrateNgFor(el, result, offset);
71 │     } catch (error: unknown) {
72 ▶       errors.push({type: ngfor, error});
73 │     }
74 │ 
75 │     result = migrateResult.tmpl;
76 ▶     offset += migrateResult.offsets.pre;
77 ▶     postOffsets.push(migrateResult.offsets.post);
78 ▶     nestLevel = el.nestCount;
79 │   }
80 │ 
81 │   const changed = visitor.elements.length > 0;
82 │ 
83 │   return {migrated: result, errors, changed};
84 │ }
85 │ 
86 │ function migrateNgFor(etm: ElementToMigrate, tmpl: string, offset: number): Result {
87 ▶   if (etm.forAttrs !== undefined) {
88 ▶     return migrateBoundNgFor(etm, tmpl, offset);
89 │   }
90 ▶   return migrateStandardNgFor(etm, tmpl, offset);
91 │ }
```

ループの形は 1 段目の `migrateIf` と同じで（67・76〜78 行目の位置のずれの足し引きは[前の章](../mig/12-mig-control-flow.md)の 3 節）、1 つ失敗しても 72 行目でエラーを積んで続けます。87〜90 行目、`forAttrs`（星の無い `ngFor` のときだけ `ElementCollector` が入れる）があれば `migrateBoundNgFor`、無ければ `migrateStandardNgFor` です。

📄 `angular/packages/core/schematics/ng-generate/control-flow-migration/fors.ts` L128–160 （▶ の行: 130, 132–135, 137, 140, 142, 146, 148, 151, 153, 156–157）

```ts
128 │     // aliases
129 │     // declared with `let myIndex = index`
130 ▶     if (part.match(aliasWithEqualRegexp)) {
131 │       // 'let myIndex = index' -> ['let myIndex', 'index']
132 ▶       const aliasParts = part.split('=');
133 ▶       const aliasedName = aliasParts[0].replace('let', '').trim();
134 ▶       const originalName = aliasParts[1].trim();
135 ▶       if (aliasedName !== '$' + originalName) {
136 │         // -> 'let myIndex = $index'
137 ▶         aliases.push(` let ${aliasedName} = $${originalName}`);
138 │       }
139 │       // if the aliased variable is the index, then we store it
140 ▶       if (originalName === 'index') {
141 │         // 'let myIndex' -> 'myIndex'
142 ▶         aliasedIndex = aliasedName;
143 │       }
144 │     }
145 │     // declared with `index as myIndex`
146 ▶     if (part.match(aliasWithAsRegexp)) {
147 │       // 'index    as   myIndex' -> ['index', 'myIndex']
148 ▶       const aliasParts = part.split(/\s+as\s+/);
149 │       const originalName = aliasParts[0].trim();
150 │       const aliasedName = aliasParts[1].trim();
151 ▶       if (aliasedName !== '$' + originalName) {
152 │         // -> 'let myIndex = $index'
153 ▶         aliases.push(` let ${aliasedName} = $${originalName}`);
154 │       }
155 │       // if the aliased variable is the index, then we store it
156 ▶       if (originalName === 'index') {
157 ▶         aliasedIndex = aliasedName;
158 │       }
159 │     }
160 │   }
```

`let i = index` の形（130〜144 行目）と `index as i` の形（146〜159 行目）を、どちらも ` let i = $index` にして集めます。135 行目と 151 行目、別名が `$index` そのものなら足しません（`let $index = $index` を作らないため、75e811c18b1、2024-05-29、#56154）。元の名前が `index` なら 140〜143・156〜158 行目で覚えておき、`trackBy` の `$index` をその名前に置き換えます（[前の章](../mig/12-mig-control-flow.md)の 6 節）。記録の「\*ngFor; let i = index; trackBy」は `track byId(i, it); let i = $index`、「index as i; odd as isOdd」は `let i = $index; let isOdd = $odd`、「let odd = odd」は `let odd = $odd` です。

📄 `angular/packages/core/schematics/ng-generate/control-flow-migration/fors.ts` L182–189 （▶ の行: 183, 185–186）

```ts
182 │ 
183 ▶   const updatedTmpl = tmpl.slice(0, etm.start(offset)) + forBlock + tmpl.slice(etm.end(offset));
184 │ 
185 ▶   const pre = originals.start.length - startBlock.length;
186 ▶   const post = originals.end.length - endBlock.length;
187 │ 
188 │   return {tmpl: updatedTmpl, offsets: {pre, post}};
189 │ }
```

📄 `angular/packages/core/schematics/ng-generate/control-flow-migration/fors.ts` L191–227 （▶ の行: 197, 201–204, 209–210, 212, 216, 218）

```ts
191 │ function migrateBoundNgFor(etm: ElementToMigrate, tmpl: string, offset: number): Result {
192 │   const forAttrs = etm.forAttrs!;
193 │   const aliasAttrs = etm.aliasAttrs!;
194 │   const aliasMap = aliasAttrs.aliases;
195 │ 
196 │   const originals = getOriginals(etm, tmpl, offset);
197 ▶   const condition = `${aliasAttrs.item} of ${forAttrs.forOf}`;
198 │ 
199 │   const aliases = [];
200 │   let aliasedIndex = '$index';
201 ▶   for (const [key, val] of aliasMap) {
202 ▶     aliases.push(` let ${key.trim()} = $${val}`);
203 ▶     if (val.trim() === 'index') {
204 ▶       aliasedIndex = key;
205 │     }
206 │   }
207 │   const aliasStr = aliases.length > 0 ? `;${aliases.join(';')}` : '';
208 │ 
209 ▶   let trackBy = aliasAttrs.item;
210 ▶   if (forAttrs.trackBy !== '') {
211 │     // build trackby value
212 ▶     trackBy = `${forAttrs.trackBy.trim()}(${aliasedIndex}, ${aliasAttrs.item})`;
213 │   }
214 │ 
215 │   const {start, middle, end} = getMainBlock(etm, tmpl, offset);
216 ▶   const startBlock = `${startMarker}@for (${condition}; track ${trackBy}${aliasStr}) {\n${start}`;
217 │ 
218 ▶   const endBlock = `${end}\n}${endMarker}`;
219 │   const forBlock = startBlock + middle + endBlock;
220 │ 
221 │   const updatedTmpl = tmpl.slice(0, etm.start(offset)) + forBlock + tmpl.slice(etm.end(offset));
222 │ 
223 │   const pre = originals.start.length - startBlock.length;
224 │   const post = originals.end.length - endBlock.length;
225 │ 
226 │   return {tmpl: updatedTmpl, offsets: {pre, post}};
227 │ }
```

星の無い `<ng-template ngFor let-it [ngForOf]="items" let-i="index" [ngForTrackBy]="byId">` は、197 行目で `it of items` を作り、`let-` の別名を 202 行目で `let i = $index` にし、`index` の別名があれば 212 行目の `track` で使います。216 行目と 218 行目の改行は、星のある形（`etm.hasLineBreaks` を見る）と違って、いつも `\n` です。

📄 `angular/packages/core/schematics/ng-generate/control-flow-migration/fors.ts` L235–273 （▶ の行: 237–238, 242, 244, 246, 251, 253, 257, 259）

```ts
235 │   for (let i = 0; i < expression.length; i++) {
236 │     const char = expression[i];
237 ▶     const isInString = stringStack.length === 0;
238 ▶     const isInCommaSeparated = commaSeparatedStack.length === 0;
239 │     // Any semicolon is a delimiter, as well as any comma outside
240 │     // of comma-separated syntax, as long as they're outside of a string.
241 │     if (
242 ▶       isInString &&
243 │       current.length > 0 &&
244 ▶       (char === ';' || (char === ',' && isInCommaSeparated))
245 │     ) {
246 ▶       parts.push(current);
247 │       current = '';
248 │       continue;
249 │     }
250 │ 
251 ▶     if (stringStack.length > 0 && stringStack[stringStack.length - 1] === char) {
252 │       stringStack.pop();
253 ▶     } else if (stringPairs.has(char)) {
254 │       stringStack.push(stringPairs.get(char)!);
255 │     }
256 │ 
257 ▶     if (commaSeparatedSyntax.has(char)) {
258 │       commaSeparatedStack.push(commaSeparatedSyntax.get(char)!);
259 ▶     } else if (
260 │       commaSeparatedStack.length > 0 &&
261 │       commaSeparatedStack[commaSeparatedStack.length - 1] === char
262 │     ) {
263 │       commaSeparatedStack.pop();
264 │     }
265 │ 
266 │     current += char;
267 │   }
268 │ 
269 │   if (current.length > 0) {
270 │     parts.push(current);
271 │   }
272 │ 
273 │   return parts;
```

`let it of items; trackBy: byId` を `;` と、括弧と文字列の外の `,` で切ります（db6b4a6bc47、2023-12-13）。237 行目の `isInString` は `stringStack.length === 0`、つまり「文字列の**外**にいる」ときに真で、238 行目の `isInCommaSeparated` も「括弧の外」で真です。名前と意味が逆ですが、242〜244 行目は「外にいるときに切る」と正しく使っているので、動きは正しいです。

## 3. ngSwitch と ngSwitchCase

📄 `angular/packages/core/schematics/ng-generate/control-flow-migration/switches.ts` L53–75 （▶ の行: 56, 58, 60, 62, 66–67）

```ts
53 │   for (const el of visitor.elements) {
54 │     let migrateResult: Result = {tmpl: result, offsets: {pre: 0, post: 0}};
55 │     // applies the post offsets after closing
56 ▶     offset = reduceNestingOffset(el, nestLevel, offset, postOffsets);
57 │ 
58 ▶     if (el.attr.name === ngswitch) {
59 │       try {
60 ▶         migrateResult = migrateNgSwitch(el, result, offset);
61 │       } catch (error: unknown) {
62 ▶         errors.push({type: ngswitch, error});
63 │       }
64 │     }
65 │ 
66 ▶     result = migrateResult.tmpl;
67 ▶     offset += migrateResult.offsets.pre;
68 │     postOffsets.push(migrateResult.offsets.post);
69 │     nestLevel = el.nestCount;
70 │   }
71 │ 
72 │   const changed = visitor.elements.length > 0;
73 │ 
74 │   return {migrated: result, errors, changed};
75 │ }
```

📄 `angular/packages/core/schematics/ng-generate/control-flow-migration/switches.ts` L114–121 （▶ の行: 117–118, 120）

```ts
114 │ 
115 │   // this should be the difference between the starting element up to the start of the closing
116 │   // element and the mainblock sans }
117 ▶   const pre = originals.start.length - startBlock.length;
118 ▶   const post = originals.end.length - endBlock.length;
119 │ 
120 ▶   return {tmpl: updatedTmpl, offsets: {pre, post}};
121 │ }
```

3 段目が見るのは `[ngSwitch]` だけです（58 行目）。子の確かめと `@switch (…) {` の組み立ては[前の章](../mig/12-mig-control-flow.md)の 7 節です。

📄 `angular/packages/core/schematics/ng-generate/control-flow-migration/cases.ts` L21–28 （▶ の行: 21–25, 27）

```ts
21 ▶ export const boundcase = '[ngSwitchCase]';
22 ▶ export const switchcase = '*ngSwitchCase';
23 ▶ export const nakedcase = 'ngSwitchCase';
24 ▶ export const switchdefault = '*ngSwitchDefault';
25 ▶ export const nakeddefault = 'ngSwitchDefault';
26 │ 
27 ▶ export const cases = [boundcase, switchcase, nakedcase, switchdefault, nakeddefault];
28 │ 
```

📄 `angular/packages/core/schematics/ng-generate/control-flow-migration/cases.ts` L56–84 （▶ の行: 61, 63, 67, 69）

```ts
56 │   for (const el of visitor.elements) {
57 │     let migrateResult: Result = {tmpl: result, offsets: {pre: 0, post: 0}};
58 │     // applies the post offsets after closing
59 │     offset = reduceNestingOffset(el, nestLevel, offset, postOffsets);
60 │ 
61 ▶     if (el.attr.name === switchcase || el.attr.name === nakedcase || el.attr.name === boundcase) {
62 │       try {
63 ▶         migrateResult = migrateNgSwitchCase(el, result, offset);
64 │       } catch (error: unknown) {
65 │         errors.push({type: switchcase, error});
66 │       }
67 ▶     } else if (el.attr.name === switchdefault || el.attr.name === nakeddefault) {
68 │       try {
69 ▶         migrateResult = migrateNgSwitchDefault(el, result, offset);
70 │       } catch (error: unknown) {
71 │         errors.push({type: switchdefault, error});
72 │       }
73 │     }
74 │ 
75 │     result = migrateResult.tmpl;
76 │     offset += migrateResult.offsets.pre;
77 │     postOffsets.push(migrateResult.offsets.post);
78 │     nestLevel = el.nestCount;
79 │   }
80 │ 
81 │   const changed = visitor.elements.length > 0;
82 │ 
83 │   return {migrated: result, errors, changed};
84 │ }
```

📄 `angular/packages/core/schematics/ng-generate/control-flow-migration/cases.ts` L86–109 （▶ の行: 88–92, 97–98）

```ts
 86 │ function migrateNgSwitchCase(etm: ElementToMigrate, tmpl: string, offset: number): Result {
 87 │   // includes the mandatory semicolon before as
 88 ▶   const lbString = etm.hasLineBreaks ? '\n' : '';
 89 ▶   const leadingSpace = etm.hasLineBreaks ? '' : ' ';
 90 ▶   // ngSwitchCases with no values results into `case ()` which isn't valid, based off empty
 91 ▶   // value we add quotes instead of generating empty case
 92 ▶   const condition = etm.attr.value.length === 0 ? `''` : etm.attr.value;
 93 │ 
 94 │   const originals = getOriginals(etm, tmpl, offset);
 95 │ 
 96 │   const {start, middle, end} = getMainBlock(etm, tmpl, offset);
 97 ▶   const startBlock = `${startMarker}${leadingSpace}@case (${condition}) {${leadingSpace}${lbString}${start}`;
 98 ▶   const endBlock = `${end}${lbString}${leadingSpace}}${endMarker}`;
 99 │ 
100 │   const defaultBlock = startBlock + middle + endBlock;
101 │   const updatedTmpl = tmpl.slice(0, etm.start(offset)) + defaultBlock + tmpl.slice(etm.end(offset));
102 │ 
103 │   // this should be the difference between the starting element up to the start of the closing
104 │   // element and the mainblock sans }
105 │   const pre = originals.start.length - startBlock.length;
106 │   const post = originals.end.length - endBlock.length;
107 │ 
108 │   return {tmpl: updatedTmpl, offsets: {pre, post}};
109 │ }
```

📄 `angular/packages/core/schematics/ng-generate/control-flow-migration/cases.ts` L111–131 （▶ の行: 114, 119–120）

```ts
111 │ function migrateNgSwitchDefault(etm: ElementToMigrate, tmpl: string, offset: number): Result {
112 │   // includes the mandatory semicolon before as
113 │   const lbString = etm.hasLineBreaks ? '\n' : '';
114 ▶   const leadingSpace = etm.hasLineBreaks ? '' : ' ';
115 │ 
116 │   const originals = getOriginals(etm, tmpl, offset);
117 │ 
118 │   const {start, middle, end} = getMainBlock(etm, tmpl, offset);
119 ▶   const startBlock = `${startMarker}${leadingSpace}@default {${leadingSpace}${lbString}${start}`;
120 ▶   const endBlock = `${end}${lbString}${leadingSpace}}${endMarker}`;
121 │ 
122 │   const defaultBlock = startBlock + middle + endBlock;
123 │   const updatedTmpl = tmpl.slice(0, etm.start(offset)) + defaultBlock + tmpl.slice(etm.end(offset));
124 │ 
125 │   // this should be the difference between the starting element up to the start of the closing
126 │   // element and the mainblock sans }
127 │   const pre = originals.start.length - startBlock.length;
128 │   const post = originals.end.length - endBlock.length;
129 │ 
130 │   return {tmpl: updatedTmpl, offsets: {pre, post}};
131 │ }
```

4 段目は 27 行目の 5 つの属性を集め、61 行目で 3 つの case の形を `migrateNgSwitchCase` に、67 行目で 2 つの default の形を `migrateNgSwitchDefault` に渡します。89 行目、テンプレートに改行が無ければ `@case` の前後に空白を 1 つずつ入れます。92 行目、属性の値は**そのまま**`@case (…)` の式になります。空のときだけ `''` にします（3b2f88cd905、2024-05-27、#56030）。

> [!WARNING]
> **ハマりどころ**
>
> `*ngSwitchCase="2"` と `[ngSwitchCase]="2"` の値は式なので、`@case (2)` で同じ意味です。ところが 23 行目の星も括弧も無い `ngSwitchCase="2"` はふつうの属性で、入力には**文字列**`'2'` が入ります。92 行目はこれも `@case (2)`（数の 2）にし、`ngSwitchCase="admin"` なら `@case (admin)`（コンポーネントの `admin` というプロパティ）にします。`NgSwitch` も `@switch` も `===` で比べるので、記録の「ngSwitchCase="2"（\* も \[\] も無い）」（`code = '2'`）は、移行の前は two を描き、移行の後は何も描きません。#56030 は `ngSwitchCase="foo"` が `@case (foo)` になってコンパイルできない、という報告でしたが、直したのは空の値だけでした。spec の 3178 行目の it「should handle cases with missing star」は、3193 行目で `testOpts = "1"`（文字列）としたうえで、3202 行目で `@case (1)` を期待しています。

## 4. 要素を切る道具

📄 `angular/packages/core/schematics/ng-generate/control-flow-migration/types.ts` L183–213 （▶ の行: 185–186, 195–196, 202–203, 209–210）

```ts
183 │   getValueEnd(offset: number): number {
184 │     return (
185 ▶       (this.attr.valueSpan ? this.attr.valueSpan.end.offset + 1 : this.attr.keySpan!.end.offset) -
186 ▶       offset
187 │     );
188 │   }
189 │ 
190 │   hasChildren(): boolean {
191 │     return this.el.children.length > 0;
192 │   }
193 │ 
194 │   getChildSpan(offset: number): {childStart: number; childEnd: number} {
195 ▶     const childStart = this.el.children[0].sourceSpan.start.offset - offset;
196 ▶     const childEnd = this.el.children[this.el.children.length - 1].sourceSpan.end.offset - offset;
197 │     return {childStart, childEnd};
198 │   }
199 │ 
200 │   shouldRemoveElseAttr(): boolean {
201 │     return (
202 ▶       (this.el.name === 'ng-template' || this.el.name === 'ng-container') &&
203 ▶       this.elseAttr !== undefined
204 │     );
205 │   }
206 │ 
207 │   getElseAttrStr(): string {
208 │     if (this.elseAttr !== undefined) {
209 ▶       const elseValStr = this.elseAttr.value !== '' ? `="${this.elseAttr.value}"` : '';
210 ▶       return `${this.elseAttr.name}${elseValStr}`;
211 │     }
212 │     return '';
213 │   }
```

`ElementToMigrate` の位置の道具です。`getValueEnd`（183〜188 行目）は属性の値の閉じ引用符の次（値が無ければ名前の終わり）を、`getChildSpan`（194〜198 行目）は最初の子の始まりから最後の子の終わりを、どれも `offset` を引いた今の文字列の位置で返します。`shouldRemoveElseAttr`（200〜205 行目）は、`ng-template`・`ng-container` に付いた `[ngIfElse]` を `getMainBlock` で消すかで、消す文字列は 207〜213 行目の `getElseAttrStr` が元の形（`[ngIfElse]="guest"`）で作ります。

📄 `angular/packages/core/schematics/ng-generate/control-flow-migration/util.ts` L675–710 （▶ の行: 681–684, 689, 693, 703–704, 708）

```ts
675 │ export function getOriginals(
676 │   etm: ElementToMigrate,
677 │   tmpl: string,
678 │   offset: number,
679 │ ): {start: string; end: string; childLength: number; children: string[]; childNodes: Node[]} {
680 │   // original opening block
681 ▶   if (etm.el.children.length > 0) {
682 ▶     const childStart = etm.el.children[0].sourceSpan.start.offset - offset;
683 ▶     const childEnd = etm.el.children[etm.el.children.length - 1].sourceSpan.end.offset - offset;
684 ▶     const start = tmpl.slice(
685 │       etm.el.sourceSpan.start.offset - offset,
686 │       etm.el.children[0].sourceSpan.start.offset - offset,
687 │     );
688 │     // original closing block
689 ▶     const end = tmpl.slice(
690 │       etm.el.children[etm.el.children.length - 1].sourceSpan.end.offset - offset,
691 │       etm.el.sourceSpan.end.offset - offset,
692 │     );
693 ▶     const childLength = childEnd - childStart;
694 │     return {
695 │       start,
696 │       end,
697 │       childLength,
698 │       children: getOriginalChildren(etm.el.children, tmpl, offset),
699 │       childNodes: etm.el.children,
700 │     };
701 │   }
702 │   // self closing or no children
703 ▶   const start = tmpl.slice(
704 ▶     etm.el.sourceSpan.start.offset - offset,
705 │     etm.el.sourceSpan.end.offset - offset,
706 │   );
707 │   // original closing block
708 ▶   return {start, end: '', childLength: 0, children: [], childNodes: []};
709 │ }
710 │ 
```

📄 `angular/packages/core/schematics/ng-generate/control-flow-migration/util.ts` L711–722 （▶ の行: 713, 717–720）

```ts
711 │ function getOriginalChildren(children: Node[], tmpl: string, offset: number) {
712 │   return children.map((child) => {
713 ▶     return tmpl.slice(child.sourceSpan.start.offset - offset, child.sourceSpan.end.offset - offset);
714 │   });
715 │ }
716 │ 
717 ▶ function isI18nTemplate(etm: ElementToMigrate, i18nAttr: Attribute | undefined): boolean {
718 ▶   let attrCount = countAttributes(etm);
719 ▶   const safeToRemove = etm.el.attrs.length === attrCount + (i18nAttr !== undefined ? 1 : 0);
720 ▶   return etm.el.name === 'ng-template' && i18nAttr !== undefined && safeToRemove;
721 │ }
722 │ 
```

`getOriginals` は書き換える前の要素を、開きタグ（要素の始まりから最初の子の始まりまで、684〜687 行目）、閉じタグ（最後の子の終わりから要素の終わりまで、689〜692 行目）、子の長さに分けて返します。新しく作った文字列との長さの差が、次の要素のための位置のずれ（`pre`・`post`）になります。子が無い要素は、要素全体を開きタグとし、閉じタグを空にします（703〜708 行目）。`isI18nTemplate`（717〜721 行目）は「`i18n` と制御フローの属性しか持たない `ng-template`」で、`getMainBlock`（前の章）がこれを `<ng-container i18n>` に替えて翻訳の単位を保ちます。

## 5. 差し込めなかった印と、字下げ

📄 `angular/packages/core/schematics/ng-generate/control-flow-migration/util.ts` L624–642 （▶ の行: 625–629, 632, 636, 638）

```ts
624 │ function replaceRemainingPlaceholders(template: string): string {
625 ▶   const pattern = '.*';
626 ▶   const placeholderPattern = getPlaceholder(pattern);
627 ▶   const replaceRegex = new RegExp(placeholderPattern, 'g');
628 ▶   const [placeholderStart, placeholderEnd] = placeholderPattern.split(pattern);
629 ▶   const placeholders = [...template.matchAll(replaceRegex)];
630 │   for (let ph of placeholders) {
631 │     const placeholder = ph[0];
632 ▶     const name = placeholder.slice(
633 │       placeholderStart.length,
634 │       placeholder.length - placeholderEnd.length,
635 │     );
636 ▶     template = template.replace(
637 │       placeholder,
638 ▶       `<ng-template [ngTemplateOutlet]="${name}"></ng-template>`,
639 │     );
640 │   }
641 │   return template;
642 │ }
```

else の `ng-template` がこのテンプレートに無い（`@Input() tplA!: TemplateRef` のように外から渡される）とき、印は中身に置き換わらずに残ります。それを `<ng-template [ngTemplateOutlet]="名前">` にするのがこの関数です（01b18a4248f、2023-12-05、#53368）。625〜627 行目で、印の名前の部分を `.*` にした正規表現を作ります。`.*` は欲張りで、改行以外の文字をできるだけ長く取ります。改行の無い 1 行のテンプレートに印が 2 つあると、1 つ目の印の始まりから 2 つ目の印の終わりまでが 1 つの一致になり、632〜635 行目で切り出した「名前」は `tplA<<<ɵɵ…ɵɵ>>>___}@if (b) {…___<<<ɵɵ…ɵɵ>>>tplB` になります。記録の「外から渡された TemplateRef を else に 2 回（1 行のインライン template）」は、その文字列がそのまま `[ngTemplateOutlet]` の値に入り、警告も出ませんでした（HTML としては解析できるので、書き換えのあとの確かめも通ります）。同じ 2 つを 2 行に分けた回は正しく変わります。spec の 4778 行目と 4942 行目の it は、どちらも複数行のテンプレートです。

📄 `angular/packages/core/schematics/ng-generate/control-flow-migration/util.ts` L800–830 （▶ の行: 801, 803, 806, 811–813, 821–822, 825, 827）

```ts
800 │ function generateI18nMarkers(tmpl: string): string {
801 ▶   let parsed = parseTemplate(tmpl);
802 │   if (parsed.tree !== undefined) {
803 ▶     const visitor = new i18nCollector();
804 │     visitAll(visitor, parsed.tree.rootNodes);
805 │ 
806 ▶     for (const [ix, el] of visitor.elements.entries()) {
807 │       // we only care about elements with children and i18n tags
808 │       // elements without children have nothing to translate
809 │ 
810 │       // offset accounts for the addition of the 2 marker characters with each loop.
811 ▶       const offset = ix * 2;
812 ▶       if (el.children.length > 0) {
813 ▶         tmpl = addI18nMarkers(tmpl, el, offset);
814 │       }
815 │     }
816 │   }
817 │   return tmpl;
818 │ }
819 │ 
820 │ function addI18nMarkers(tmpl: string, el: Element, offset: number): string {
821 ▶   const startPos = el.children[0].sourceSpan.start.offset + offset;
822 ▶   const endPos = el.children[el.children.length - 1].sourceSpan.end.offset + offset;
823 │   return (
824 │     tmpl.slice(0, startPos) +
825 ▶     startI18nMarker +
826 │     tmpl.slice(startPos, endPos) +
827 ▶     endI18nMarker +
828 │     tmpl.slice(endPos)
829 │   );
830 │ }
```

📄 `angular/packages/core/schematics/ng-generate/control-flow-migration/util.ts` L844–875 （▶ の行: 846, 850, 855, 862, 867, 871, 875）

```ts
844 │     // match any type of control flow block as start of string ignoring whitespace
845 │     // @if | @switch | @case | @default | @for | } @else
846 ▶     const openBlockRegex = /^\s*\@(if|switch|case|default|for)|^\s*\}\s\@else/;
847 │ 
848 │     // regex for matching an html element opening
849 │     // <div thing="stuff" [binding]="true"> || <div thing="stuff" [binding]="true"
850 ▶     const openElRegex = /^\s*<([a-z0-9]+)(?![^>]*\/>)[^>]*>?/;
851 │ 
852 │     // regex for matching an attribute string that was left open at the endof a line
853 │     // so we can ensure we have the proper indent
854 │     // <div thing="aefaefwe
855 ▶     const openAttrDoubleRegex = /="([^"]|\\")*$/;
856 │     const openAttrSingleRegex = /='([^']|\\')*$/;
857 │ 
858 │     // regex for matching an attribute string that was closes on a separate line
859 │     // from when it was opened.
860 │     // <div thing="aefaefwe
861 │     //             i18n message is here">
862 ▶     const closeAttrDoubleRegex = /^\s*([^><]|\\")*"/;
863 │     const closeAttrSingleRegex = /^\s*([^><]|\\')*'/;
864 │ 
865 │     // regex for matching a self closing html element that has no />
866 │     // <input type="button" [binding]="true">
867 ▶     const selfClosingRegex = new RegExp(`^\\s*<(${selfClosingList}).+\\/?>`);
868 │ 
869 │     // regex for matching a self closing html element that is on multi lines
870 │     // <input type="button" [binding]="true"> || <input type="button" [binding]="true"
871 ▶     const openSelfClosingRegex = new RegExp(`^\\s*<(${selfClosingList})(?![^>]*\\/>)[^>]*$`);
872 │ 
873 │     // match closing block or else block
874 │     // } | } @else
875 ▶     const closeBlockRegex = /^\s*\}\s*$|^\s*\}\s\@else/;
```

📄 `angular/packages/core/schematics/ng-generate/control-flow-migration/util.ts` L905–948 （▶ の行: 906–908, 914–915, 918, 922, 928, 931, 934, 940, 944, 947）

```ts
905 │     for (let [index, line] of lines.entries()) {
906 ▶       depth +=
907 ▶         [...line.matchAll(startMarkerRegex)].length - [...line.matchAll(endMarkerRegex)].length;
908 ▶       inMigratedBlock = depth > 0;
909 │       i18nDepth +=
910 │         [...line.matchAll(startI18nMarkerRegex)].length -
911 │         [...line.matchAll(endI18nMarkerRegex)].length;
912 │ 
913 │       let lineWasMigrated = false;
914 ▶       if (line.match(replaceMarkerRegex)) {
915 ▶         line = line.replace(replaceMarkerRegex, '');
916 │         lineWasMigrated = true;
917 │       }
918 ▶       if (
919 │         line.trim() === '' &&
920 │         index !== 0 &&
921 │         index !== lines.length - 1 &&
922 ▶         (inMigratedBlock || lineWasMigrated) &&
923 │         !inI18nBlock &&
924 │         !inAttribute
925 │       ) {
926 │         // skip blank lines except if it's the first line or last line
927 │         // this preserves leading and trailing spaces if they are already present
928 ▶         continue;
929 │       }
930 │       // preserves the indentation of an inline template
931 ▶       if (templateType === 'template' && index <= 1) {
932 │         // first real line of an inline template
933 │         const ind = line.search(/\S/);
934 ▶         mindent = ind > -1 ? line.slice(0, ind) : '';
935 │       }
936 │ 
937 │       // if a block closes, an element closes, and it's not an element on a single line or the end
938 │       // of a self closing tag
939 │       if (
940 ▶         (closeBlockRegex.test(line) ||
941 │           (closeElRegex.test(line) &&
942 │             !singleLineElRegex.test(line) &&
943 │             !closeMultiLineElRegex.test(line))) &&
944 ▶         indent !== ''
945 │       ) {
946 │         // close block, reduce indent
947 ▶         indent = indent.slice(2);
948 │       }
```

📄 `angular/packages/core/schematics/ng-generate/control-flow-migration/util.ts` L976–1010 （▶ の行: 977, 979, 986, 994, 1000, 1004, 1007, 1009）

```ts
 976 │       // this matches any self closing element that actually has a />
 977 ▶       if (closeMultiLineElRegex.test(line)) {
 978 │         // multi line self closing tag
 979 ▶         indent = indent.slice(2);
 980 │         if (openSelfClosingEl) {
 981 │           openSelfClosingEl = false;
 982 │         }
 983 │       }
 984 │ 
 985 │       // this matches a self closing element that doesn't have a / in the >
 986 ▶       if (closeSelfClosingMultiLineRegex.test(line) && openSelfClosingEl) {
 987 │         openSelfClosingEl = false;
 988 │         indent = indent.slice(2);
 989 │       }
 990 │ 
 991 │       // this matches an open control flow block, an open HTML element, but excludes single line
 992 │       // self closing tags
 993 │       if (
 994 ▶         (openBlockRegex.test(line) || openElRegex.test(line)) &&
 995 │         !singleLineElRegex.test(line) &&
 996 │         !selfClosingRegex.test(line) &&
 997 │         !openSelfClosingRegex.test(line)
 998 │       ) {
 999 │         // open block, increase indent
1000 ▶         indent += '  ';
1001 │       }
1002 │ 
1003 │       // This is a self closing element that is definitely not fully closed and is on multiple lines
1004 ▶       if (openSelfClosingRegex.test(line)) {
1005 │         openSelfClosingEl = true;
1006 │         // add to the indent for the properties on it to look nice
1007 ▶         indent += '  ';
1008 │       }
1009 ▶       inI18nBlock = i18nDepth > 0;
1010 │     }
```

`formatTemplate`（`format: true`、既定）は、改行のあるテンプレートだけを 1 行ずつ字下げし直します。まず 806〜815 行目で `i18n` の付いた要素の中身を `⚈`・`⚉` で囲み（1 つ足すごとに 2 文字ずれるので 811 行目で `ix * 2`）、その中の行は字下げし直さずに元のまま残します（5fa76c372ee、2023-12-12「add support for not reformatting i18n tags」）。906〜908 行目で `◬`・`✢` の数から「書き換えたブロックの中か」を数え、その中の空行は 918〜929 行目で捨てます。インラインの `template` では 931〜935 行目で 1 行目の字下げを覚えて全行の頭に付けます。行が閉じ（`}` か `</x>`）なら 939〜948 行目で字下げを 2 つ減らし、開き（`@if` などか開きタグ）なら 993〜1001 行目で 2 つ増やします。HTML を解析せず正規表現で行を見ているので、1 行に `}` と `@if` が並ぶと崩れます。記録の「同じ 2 つを 1 行の .html に（末尾は改行）」では、1 つ目の `@if` の閉じと 2 つ目の `@if` が ` }@if (b) {` の 1 行になり、字下げがずれました（`format: false` にすると、この関数を通しません）。

## 6. デモ：形を切り替える

> **🧪 DEMO — control-flow の前後（記録）**
>
> 記録のスクリプト（`rec-cf-blocks.mjs`）が、テンプレートを 1 つ持つコンポーネント（`templateUrl`、1 つだけインラインの `template`）を作業用の場所に書き、本物の `@angular/core` 22.2.7 の `control-flow-migration` を `format: true`（既定）で走らせました（Node v24.22.1）。点線のボタンは、移せずに元のままの回と、結果に印が残った回です。
>
> ▶ [このデモはサイトで動かせます](https://angular-deep-dive-cyan.vercel.app/chapter/migx-control-flow-blocks)

## テストと直し方

spec は `test/control_flow_migration_spec.ts` の `describe('control flow migration (ng update)')`（16 行目）の下の `ngIf`（70 行目、it 47 件）・`ngFor`（1910 行目、22 件）・`ngForOf`（2646 行目、6 件）・`ngSwitch`（2942 行目、11 件）・`formatting`（5110 行目、13 件）です。この章で読んだ形には、224 行目「should migrate an if case with no star」、253・282 行目（`[ngIf]` と `let`）、388 行目「… if then else case as bindings」、1647〜1839 行目（別名）、2107〜2415 行目（index の別名と trackBy）、96 行目「should migrate an empty case」、3178・3206 行目（星の無い case と括弧の case）、4778・4942 行目（残った印）が当たります。

📄 `走らせたコマンドと結果（../angular、8576f161ae4、2026-12-01）`

```
cd ~/angular-research/angular   # 8576f161ae4
pnpm bazel test //packages/core/schematics/test:test --nocache_test_results --test_output=all \
  "--test_arg=--filter=control flow migration"
# 合計 168 specs, 0 failures
//packages/core/schematics/test:test                                     PASSED in 130.2s
```

3 節を直すなら、`cases.ts` の `migrateNgSwitchCase` の 92 行目で、`etm.attr.name` が `nakedcase`（23 行目）のときだけ値を文字列リテラルにします（`'` を含む値の扱いも要ります）。spec は 3178 行目の it の期待が `@case ('1')`・`@case ('2')` に変わり、`*ngSwitchCase` と `[ngSwitchCase]` の it（3206 行目ほか）は変わりません。5 節を直すなら、`util.ts` の 625 行目の `.*` を欲張らない `.*?` にします。spec は `template` の describe に、1 行のテンプレートに外から渡す 2 つのテンプレートを else に使う it を、4778 行目の隣に足します。

## 聞かれそうな質問

**Q. \*ngIf の as と let は、@if でどうなりますか？**

どちらも `@if (条件; as 名前)` です（`ifs.ts` 151〜155 行目）。`[ngIf]` と `let-u="ngIf"` の形は 175 行目で `; as u` を足します。別名が 2 つあると 171 行目で例外になり、そのテンプレートの \*ngIf は移しません。

**Q. \*ngFor の let i = index は、@for でどう書かれますか？**

`let i = $index` です（`fors.ts` 137 行目）。`index as i` も同じ形にし（153 行目）、`trackBy` があれば `track byId(i, it)` のように別名を使います。

**Q. then のある \*ngIf の要素の中身はどうなりますか？**

捨てます。`@if` の中は then のテンプレートの中身になります（`ifs.ts` 260〜264 行目）。`NgIf` も then があれば要素ではなく then のテンプレートを描くので、意味は同じです。

**Q. ngSwitchCase="admin" のような書き方は移せますか？**

移せますが、意味が変わります。`cases.ts` 92 行目は値をそのまま式として `@case (admin)` にするので、文字列の `'admin'` との比べっこが、`admin` というプロパティとの比べっこになります。

**Q. 移行したテンプレートの字下げが崩れたらどうしますか？**

`format: false` で走らせると `formatTemplate` を通らず、書き換えた部分だけが変わります（`migration.ts` の `format && changed` の分岐、[前の章](../mig/12-mig-control-flow.md)の 2 節）。字下げは 939〜948 行目と 993〜1001 行目の正規表現の判定だけで決めています。

## 読み終えて

- `@if` は条件の文字列を `;` で切り、`as`・`let` を `; as` に、`else`・`then` は名前の印にしておき、あとで中身に置き換える。
- `@for` は `let i = index` と `index as i` を `let i = $index` に揃え、`trackBy` を `track 関数(別名, 要素)` にする。
- `@case` は属性の値をそのまま式にする。星も括弧も無い `ngSwitchCase="…"` では文字列が式に変わる。
- このテンプレートに無い `ng-template` の印は `ngTemplateOutlet` にするが、1 行に 2 つあると欲張りな正規表現で壊れる。

---

← 前: [制御フローへの移行の解析：types.ts と util.ts](05-migx-control-flow-parse.md)  
次: [inject() への移行の分析：analysis.ts と internal.ts](07-migx-inject-analysis.md) →
