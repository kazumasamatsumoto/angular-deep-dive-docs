[目次](../README.md) › [テンプレート型チェックの読み残し：TemplateTypeChecker・記号・帯域外の診断・拡張診断を行で埋める](README.md) › 第 5 回 / 全 12 回

# 帯域外（OOB）の診断：TCB では言えない誤りを報告する

> typecheck/src/oob.ts：exportAs の無い参照、見つからない pipe、deferredImports の誤った使い方、変数の重複、@for の track の誤り、@defer の trigger の誤り、双方向バインディングの不一致、required の入力など、TCB の型では捕まえられない誤りの文の組み立てと下線の位置の決め方、関連情報の付け方（知らない要素は dom.ts の DomSchemaChecker の担当）。

angular/angular · 読了 約 12 分 · 発展 · [サイトで読む（デモが動きます）](https://angular-deep-dive-cyan.vercel.app/chapter/tcx-oob)

---

この章で分かること：TCB（Type Check Block。テンプレートを書き直した TypeScript の関数）を作る途中でコンパイラ自身が気づくエラーを、`OutOfBandDiagnosticRecorderImpl` が**どんな文に組み立て、テンプレートのどこに下線を引くか**を、メソッドごとに行で読みます。最後に、本物の @angular/compiler-cli 22.2.7 で 24 の入力を型チェックし、出た診断（コード・位置・下線の文字・関連情報）と TCB を見比べます。

読む対象は packages/compiler-cli/src/ngtsc/typecheck/src/oob.ts です。記録係のインタフェース、どの op がどのメソッドを呼ぶかの一覧、NG 番号の決まり、content projection の警告は[テンプレート型チェック第 17 回](../typecheck/17-typecheck-oob.md)で読みました。ここでは同じ表を繰り返さず、その章が引かなかった「文と位置の作り方」を埋めます。

1. [1. TemplateTypeCheckerImpl の状態](01-tcx-checker-state.md)
2. [2. 診断を集めて返す](02-tcx-checker-diagnostics.md)
3. [3. スコープと import の候補](03-tcx-checker-scope.md)
4. [4. テンプレートの中を記号に直す](04-tcx-symbols.md)
5. **5. 帯域外（OOB）の診断**（この章）
6. [6. TCB をどこに書くか](06-tcx-context.md)
7. [7. 補完の候補を出す](07-tcx-completion.md)
8. [8. TCB の小道具](08-tcx-tcb-utils.md)
9. [9. 型チェックの設定と API](09-tcx-api.md)
10. [10. 拡張診断（1）](10-tcx-extended-signal-defer.md)
11. [11. 拡張診断（2）](11-tcx-extended-rest.md)
12. [12. spec と issue](12-tcx-tests-issues.md)

## 1. 記録係の持ち物

📄 `angular/packages/compiler-cli/src/ngtsc/typecheck/src/oob.ts` L38–53 （▶ の行: 40, 42, 44–45, 47–48）

```ts
38 │ import ts from 'typescript';
39 │ 
40 ▶ import {ErrorCode, ngErrorCode} from '../../diagnostics';
41 │ import {TemplateDiagnostic} from '../api';
42 ▶ import {makeTemplateDiagnostic} from '../diagnostics';
43 │ 
44 ▶ import {TypeCheckSourceResolver} from './tcb_util';
45 ▶ import {DOC_PAGE_BASE_URL} from '../../diagnostics/src/error_details_base_url';
46 │ 
47 ▶ export class OutOfBandDiagnosticRecorderImpl implements OutOfBandDiagnosticRecorder<TemplateDiagnostic> {
48 ▶   private readonly _diagnostics: TemplateDiagnostic[] = [];
49 │ 
50 │   /**
51 │    * Tracks which `BindingPipe` nodes have already been recorded as invalid, so only one diagnostic
52 │    * is ever produced per node.
53 │    */
```

40 行目の `ngErrorCode` は ErrorCode を TypeScript の診断の番号（-99xxxx）に直す関数、42 行目の `makeTemplateDiagnostic` は 「テンプレートの位置」を `ts.Diagnostic` の file・start・length に直す共通の関数です（どちらも[第 17 回](../typecheck/17-typecheck-oob.md)の 2・3 節）。44 行目の `TypeCheckSourceResolver` は「TCB の id からテンプレートの置き場所を引く帳簿」で、この章の全メソッドが最初にここから `mapping` を取ります。45 行目の `DOC_PAGE_BASE_URL` は双方向バインディングの文にだけ使われます（4 節）。

47〜48 行目、記録係の状態は診断の配列だけです。50〜54 行目の `recordedPipes` は「同じ `BindingPipe` の誤りを 2 度記録しない」ための集合で、pipe の 2 つのメソッド（2 節）が先頭で見ます。この記録係は shim（TCB を書くファイル）ごとに 1 つ作られ（context.ts:627）、記録した診断は shim の `genesisDiagnostics` に入ります（[第 6 回](06-tcx-context.md)）。

## 2. deferredImports の誤り：文の分かれ目と位置

`deferredImports` は @Component の内部の欄（公開の型には無い）で、ブロックの名前ごとに「@defer の中でだけ読み込む依存」を書きます。22.2.7 では `deferredImports: {a: [Later]}` の形だけが通り、配列で書くと NG1010、名前の無い @defer で使うと NG11100 になります（デモで確かめました）。

📄 `angular/packages/compiler-cli/src/ngtsc/typecheck/src/oob.ts` L142–166 （▶ の行: 148, 154, 156–158, 160–161）

```ts
142 │   deferredPipeUsedEagerly(
143 │     id: TypeCheckId,
144 │     ast: BindingPipe,
145 │     currentBlockName: string | null,
146 │     declaredBlocks: string[] | null,
147 │   ): void {
148 ▶     if (this.recordedPipes.has(ast)) {
149 │       return;
150 │     }
151 │ 
152 │     const mapping = this.resolver.getTemplateSourceMapping(id);
153 │     let errorMsg: string;
154 ▶     if (currentBlockName !== null && declaredBlocks !== null && declaredBlocks.length > 0) {
155 │       errorMsg =
156 ▶         `Pipe '${ast.name}' was imported via \`@Component.deferredImports\` under block '${declaredBlocks.join(', ')}', ` +
157 ▶         `but is used in a \`@defer\` block configured for '${currentBlockName}'. ` +
158 ▶         `To fix this, add '${ast.name}' to 'deferredImports.${currentBlockName}'.`;
159 │     } else {
160 ▶       errorMsg =
161 ▶         `Pipe '${ast.name}' was imported via \`@Component.deferredImports\`, ` +
162 │         `but was used outside of a \`@defer\` block in a template. To fix this, either ` +
163 │         `use the '${ast.name}' pipe inside of a \`@defer\` block or import this dependency ` +
164 │         `using the \`@Component.imports\` field.`;
165 │     }
166 │ 
```

1. **148 行目：同じ pipe は 1 度だけ**

   `missingPipe`（100 行目、第 17 回で引用）と同じ `recordedPipes` を見ます。
2. **154 行目：2 つの文のどちらにするか**

   呼ぶ側（compiler/src/typecheck/ops/expression.ts:194・204）が「いまいる @defer の名前」と「pipe が登録された名前の一覧」を渡したときだけ、156〜158 行目の「block 'a' に登録したが 'b' で使った。deferredImports.b に足せ」の文になります。どちらかが null なら 160〜164 行目の「@defer の外で使った」の文です。この分かれ目は 2026-08-21 の 7d9f55da113（Alex Rickabaugh「scope type-checking of keyed defer blocks」）で入りました。

📄 `angular/packages/compiler-cli/src/ngtsc/typecheck/src/oob.ts` L167–184 （▶ の行: 167–169, 179, 183）

```ts
167 ▶     const sourceSpan = this.resolver.toTemplateParseSourceSpan(id, ast.nameSpan);
168 ▶     if (sourceSpan === null) {
169 ▶       throw new Error(
170 │         `Assertion failure: no SourceLocation found for usage of pipe '${ast.name}'.`,
171 │       );
172 │     }
173 │     this._diagnostics.push(
174 │       makeTemplateDiagnostic(
175 │         id,
176 │         mapping,
177 │         sourceSpan,
178 │         ts.DiagnosticCategory.Error,
179 ▶         ngErrorCode(ErrorCode.DEFERRED_PIPE_USED_EAGERLY),
180 │         errorMsg,
181 │       ),
182 │     );
183 ▶     this.recordedPipes.add(ast);
184 │   }
```

167 行目、下線は pipe の名前だけです（`ast.nameSpan`）。`nameSpan` は式の解析器が付けた「テンプレートの文字列の中の絶対位置」なので、`toTemplateParseSourceSpan` で行と列の付いた `ParseSourceSpan` に直します。直せないのはコンパイラの不具合なので、168〜172 行目は例外です。183 行目でこの pipe を覚えます。

📄 `angular/packages/compiler-cli/src/ngtsc/typecheck/src/oob.ts` L186–213 （▶ の行: 194–199, 201, 205, 210）

```ts
186 │   deferredComponentUsedEagerly(
187 │     id: TypeCheckId,
188 │     element: TmplAstElement | TmplAstTemplate,
189 │     dirMeta: TcbDirectiveMetadata,
190 │     currentBlockName: string | null,
191 │     declaredBlocks: string[] | null,
192 │   ): void {
193 │     const mapping = this.resolver.getTemplateSourceMapping(id);
194 ▶     const elementName =
195 ▶       element instanceof TmplAstElement ? element.name : (element.tagName ?? 'ng-template');
196 ▶     const kind = dirMeta.isComponent ? 'Component' : 'Directive';
197 ▶     const usage = dirMeta.isComponent
198 ▶       ? `used as element '${elementName}'`
199 ▶       : `used on element '${elementName}'`;
200 │     let errorMsg: string;
201 ▶     if (currentBlockName !== null && declaredBlocks !== null && declaredBlocks.length > 0) {
202 │       errorMsg =
203 │         `${kind} '${dirMeta.name}' (${usage}) was imported via \`@Component.deferredImports\` ` +
204 │         `under block '${declaredBlocks.join(', ')}', but is used in a \`@defer\` block configured for '${currentBlockName}'. ` +
205 ▶         `To fix this, add '${dirMeta.name}' to 'deferredImports.${currentBlockName}'.`;
206 │     } else {
207 │       errorMsg =
208 │         `${kind} '${dirMeta.name}' (${usage}) was imported via \`@Component.deferredImports\`, ` +
209 │         `but was used outside of a \`@defer\` block in a template. To fix this, either ` +
210 ▶         `use the '${elementName}' element inside of a \`@defer\` block or ` +
211 │         `import '${dirMeta.name}' using the \`@Component.imports\` field.`;
212 │     }
213 │ 
```

📄 `angular/packages/compiler-cli/src/ngtsc/typecheck/src/oob.ts` L214–233 （▶ の行: 214–217, 229）

```ts
214 ▶     const startSourceSpan = element.startSourceSpan ?? element.sourceSpan;
215 ▶     const {start, end} = startSourceSpan;
216 ▶     const absoluteSourceSpan = new AbsoluteSourceSpan(start.offset, end.offset);
217 ▶     const sourceSpan = this.resolver.toTemplateParseSourceSpan(id, absoluteSourceSpan);
218 │     if (sourceSpan === null) {
219 │       throw new Error(
220 │         `Assertion failure: no SourceLocation found for usage of ${kind.toLowerCase()} '${dirMeta.name}'.`,
221 │       );
222 │     }
223 │     this._diagnostics.push(
224 │       makeTemplateDiagnostic(
225 │         id,
226 │         mapping,
227 │         sourceSpan,
228 │         ts.DiagnosticCategory.Error,
229 ▶         ngErrorCode(ErrorCode.DEFERRED_DIRECTIVE_USED_EAGERLY),
230 │         errorMsg,
231 │       ),
232 │     );
233 │   }
```

コンポーネントとディレクティブの版は、文に要素の名前を入れます。194〜195 行目、`<ng-template>` の上なら `tagName` が無いことがあり、そのときは `'ng-template'` と書きます。196〜199 行目でコンポーネントなら「used as element」、ディレクティブなら「used on element」と言い分けます。pipe と違って `recordedPipes` のような重複よけはありません。

214〜217 行目、下線は開始タグ全体（`startSourceSpan`）です。いったん `AbsoluteSourceSpan`（開始と終了の offset だけ）にしてから `toTemplateParseSourceSpan` に通します。デモの「deferredImports のコンポーネントを @defer の外で」では、下線が `<app-later />` 全体になっています。

## 3. 位置の決め方：名前だけか、タグ全体か

OOB の診断の下線は、メソッドごとに次の 5 つのどれかです。デモの「下線」の欄が、22.2.7 で実際に出た文字です。

| 下線 | メソッド（oob.ts の行） | デモで出た下線 |
| --- | --- | --- |
| 名前の部分の絶対位置を直す | missingPipe（104）・deferredPipeUsedEagerly（167）・illegalForLoopTrackAccess（401） | `upper`・`later`・`$count` |
| 開始タグ全体 | deferredComponentUsedEagerly（214）・selectorless の 2 つ（564・582） | `<app-later />` |
| タグの名前だけ（getTagNameSpan） | missingRequiredInputs（388）・conflictingHostDirectiveBinding（729） | `app-child`・`div` |
| 属性・束縛の key | splitTwoWayBinding（362 `input.keySpan`）・unclaimedDirectiveBinding（604） | `value` |
| ノードの sourceSpan そのまま | duplicateTemplateVar（252）・defer の trigger 3 つ（449・623・642）・formField（680） | `let-a="x"`・`on hover(nope)` |

📄 `angular/packages/compiler-cli/src/ngtsc/typecheck/src/oob.ts` L736–763 （▶ の行: 743–746, 751–752, 755–757）

```ts
736 │ 
737 │   private getTagNameSpan(
738 │     node: TmplAstElement | TmplAstTemplate | TmplAstComponent | TmplAstDirective,
739 │   ) {
740 │     let span: ParseSourceSpan;
741 │     let name: string | null;
742 │ 
743 ▶     if (node instanceof TmplAstElement || node instanceof TmplAstDirective) {
744 ▶       name = node.name;
745 ▶     } else if (node instanceof TmplAstComponent) {
746 ▶       name = node.componentName;
747 │     } else {
748 │       name = null;
749 │     }
750 │ 
751 ▶     if (name === null) {
752 ▶       span = node.startSourceSpan;
753 │     } else {
754 │       // Only highlight the tag name since highlighting the entire start tag can be noisy.
755 ▶       const start = node.startSourceSpan.start.moveBy(1);
756 ▶       const end = node.startSourceSpan.end.moveBy(
757 ▶         start.offset + name.length - node.startSourceSpan.end.offset,
758 │       );
759 │       span = new ParseSourceSpan(start, end);
760 │     }
761 │ 
762 │     return span;
763 │   }
```

1. **743〜749 行目：名前を決める**

   要素と selectorless のディレクティブは `name`、selectorless のコンポーネントは `componentName`。`<ng-template>`（`TmplAstTemplate`）は null です。
2. **751〜752 行目：名前が無ければ開始タグ全体**

   テンプレートの上の required の入力が欠けたときは、開始タグ全体に下線が引かれます。
3. **755〜757 行目：&lt; の次から名前の長さだけ**

   開始位置を 1 文字進め（`<` を飛ばす）、終わりを「開始 + 名前の長さ」まで戻します。`moveBy` は相対の移動なので、756〜757 行目の引数は「目標の offset − いまの終わりの offset」という負の数です。754 行目のコメントのとおり「開始タグ全体に引くとうるさい」ためで、2026-04-03 の 57432f1b6a8（Kristiyan Kostadinov）で共通の関数になりました。688〜710 行目の `multipleMatchingComponents` は同じ計算を自分で書いています（[テンプレートコンパイラ第 9 回](../compiler/09-compiler-binder.md)で引用）。

📄 `angular/packages/compiler-cli/src/ngtsc/typecheck/src/oob.ts` L371–394 （▶ の行: 378, 380–382, 388）

```ts
371 │   missingRequiredInputs(
372 │     id: TypeCheckId,
373 │     element: TmplAstElement | TmplAstTemplate | TmplAstComponent | TmplAstDirective,
374 │     directiveName: string,
375 │     isComponent: boolean,
376 │     inputAliases: string[],
377 │   ): void {
378 ▶     const message = `Required input${inputAliases.length === 1 ? '' : 's'} ${inputAliases
379 │       .map((n) => `'${n}'`)
380 ▶       .join(', ')} from ${
381 ▶       isComponent ? 'component' : 'directive'
382 ▶     } ${directiveName} must be specified.`;
383 │ 
384 │     this._diagnostics.push(
385 │       makeTemplateDiagnostic(
386 │         id,
387 │         this.resolver.getTemplateSourceMapping(id),
388 ▶         this.getTagNameSpan(element),
389 │         ts.DiagnosticCategory.Error,
390 │         ngErrorCode(ErrorCode.MISSING_REQUIRED_INPUTS),
391 │         message,
392 │       ),
393 │     );
394 │   }
```

378〜382 行目、入力が 1 つなら `input`、2 つ以上なら `inputs` と複数形を選び、名前を `'a', 'bee'` の形で並べます。並ぶのは呼ぶ側（compiler/src/typecheck/ops/inputs.ts:221）が渡した `inputAliases`、つまり**テンプレートで書く名前（別名）**です。デモでは `input.required({alias: 'bee'})` のフィールド `b` が「'bee'」と出ています。

## 4. 関連情報：ほかの場所を指す 2 つのメソッド

`ts.Diagnostic` には本体の位置のほかに `relatedInformation`（「最初の宣言はここ」のような補足の位置の列）を付けられます。OOB の記録係で関連情報を付けるのは、変数の重複と双方向バインディングの 2 つです。

📄 `angular/packages/compiler-cli/src/ngtsc/typecheck/src/oob.ts` L235–266 （▶ の行: 243–245, 247, 252, 259–261）

```ts
235 │   duplicateTemplateVar(
236 │     id: TypeCheckId,
237 │     variable: TmplAstVariable,
238 │     firstDecl: TmplAstVariable,
239 │   ): void {
240 │     const mapping = this.resolver.getTemplateSourceMapping(id);
241 │     const errorMsg = `Cannot redeclare variable '${variable.name}' as it was previously declared elsewhere for the same template.`;
242 │ 
243 ▶     // The allocation of the error here is pretty useless for variables declared in microsyntax,
244 ▶     // since the sourceSpan refers to the entire microsyntax property, not a span for the specific
245 ▶     // variable in question.
246 │     //
247 ▶     // TODO(alxhub): allocate to a tighter span once one is available.
248 │     this._diagnostics.push(
249 │       makeTemplateDiagnostic(
250 │         id,
251 │         mapping,
252 ▶         variable.sourceSpan,
253 │         ts.DiagnosticCategory.Error,
254 │         ngErrorCode(ErrorCode.DUPLICATE_VARIABLE_DECLARATION),
255 │         errorMsg,
256 │         [
257 │           {
258 │             text: `The variable '${firstDecl.name}' was first declared here.`,
259 ▶             start: firstDecl.sourceSpan.start.offset,
260 ▶             end: firstDecl.sourceSpan.end.offset,
261 ▶             sourceFile: mapping.node.getSourceFile(),
262 │           },
263 │         ],
264 │       ),
265 │     );
266 │   }
```

1. **252 行目：本体は 2 つ目の宣言全体**

   243〜247 行目のコメントのとおり、`*ngFor="let i of items; let i = index"` のような microsyntax（構造ディレクティブの短い書き方）では、変数の sourceSpan が属性全体を指すので、下線が広くなります。
2. **259〜261 行目：関連情報は「テンプレートの offset」と「.ts のファイル」の組**

   259〜260 行目の offset は最初の宣言の `sourceSpan`、つまりテンプレートの中の位置です。ところが 261 行目でファイルを `mapping.node.getSourceFile()`（コンポーネントの .ts）に決めています。インラインのテンプレートでは offset が .ts の中の位置なので合いますが、`templateUrl` のテンプレートでは .html の offset を .ts に当てることになります。

`makeTemplateDiagnostic` の説明（typecheck/diagnostics/src/diagnostic.ts:35〜40）は「テンプレートの中の位置なら sourceFile を省け。省けばテンプレートのファイルに付く」です（152 行目の `relatedMessage.sourceFile ?? sf`）。この決まりを入れた 2026-08-25 の a46292af260（leonsenft「default template diagnostic related message source file to template」）は、次に読む双方向バインディングの同じ指定を外しましたが、261 行目は残りました。デモの「同じものを templateUrl で」で、関連情報が `demo.ts:1:14` の `nent,`（.ts の 1 行目の途中）を指すのが、その結果です。新しい本家（74961c66242）の oob.ts:262 も同じです。

📄 `angular/packages/compiler-cli/src/ngtsc/typecheck/src/oob.ts` L304–333 （▶ の行: 312–313, 322–323, 326–327, 329）

```ts
304 │   splitTwoWayBinding(
305 │     id: TypeCheckId,
306 │     input: TmplAstBoundAttribute,
307 │     output: TmplAstBoundEvent,
308 │     inputConsumer: Pick<TcbDirectiveMetadata, 'name' | 'isComponent' | 'ref'>,
309 │     outputConsumer: Pick<TcbDirectiveMetadata, 'name' | 'isComponent' | 'ref'> | TmplAstElement,
310 │   ): void {
311 │     const mapping = this.resolver.getTemplateSourceMapping(id);
312 ▶     const errorMsg = `The property and event halves of the two-way binding '${input.name}' are not bound to the same target.
313 ▶             Find more at ${DOC_PAGE_BASE_URL}/guide/templates/two-way-binding`;
314 │ 
315 │     const relatedMessages: {
316 │       text: string;
317 │       start: number;
318 │       end: number;
319 │       sourceFile?: ts.SourceFile;
320 │     }[] = [];
321 │ 
322 ▶     if (inputConsumer.ref.nodeNameSpan && inputConsumer.ref.nodeFilePath) {
323 ▶       const sf = this.getSourceFile(inputConsumer.ref.nodeFilePath);
324 │       if (sf) {
325 │         relatedMessages.push({
326 ▶           text: `The property half of the binding is to the '${inputConsumer.name}' ${inputConsumer.isComponent ? 'component' : 'directive'}.`,
327 ▶           start: inputConsumer.ref.nodeNameSpan.start,
328 │           end: inputConsumer.ref.nodeNameSpan.end,
329 ▶           sourceFile: sf,
330 │         });
331 │       }
332 │     }
333 │ 
```

📄 `angular/packages/compiler-cli/src/ngtsc/typecheck/src/oob.ts` L334–369 （▶ の行: 334–337, 341–342, 345, 362, 366）

```ts
334 ▶     if (outputConsumer instanceof TmplAstElement) {
335 ▶       let message = `The event half of the binding is to a native event called '${input.name}' on the <${outputConsumer.name}> DOM element.`;
336 ▶       if (!mapping.node.getSourceFile().isDeclarationFile) {
337 ▶         message += `\n \n Are you missing an output declaration called '${output.name}'?`;
338 │       }
339 │       relatedMessages.push({
340 │         text: message,
341 ▶         start: outputConsumer.sourceSpan.start.offset + 1,
342 ▶         end: outputConsumer.sourceSpan.start.offset + outputConsumer.name.length + 1,
343 │       });
344 │     } else {
345 ▶       if (outputConsumer.ref.nodeNameSpan && outputConsumer.ref.nodeFilePath) {
346 │         const sf = this.getSourceFile(outputConsumer.ref.nodeFilePath);
347 │         if (sf) {
348 │           relatedMessages.push({
349 │             text: `The event half of the binding is to the '${outputConsumer.name}' ${outputConsumer.isComponent ? 'component' : 'directive'}.`,
350 │             start: outputConsumer.ref.nodeNameSpan.start,
351 │             end: outputConsumer.ref.nodeNameSpan.end,
352 │             sourceFile: sf,
353 │           });
354 │         }
355 │       }
356 │     }
357 │ 
358 │     this._diagnostics.push(
359 │       makeTemplateDiagnostic(
360 │         id,
361 │         mapping,
362 ▶         input.keySpan,
363 │         ts.DiagnosticCategory.Error,
364 │         ngErrorCode(ErrorCode.SPLIT_TWO_WAY_BINDING),
365 │         errorMsg,
366 ▶         relatedMessages,
367 │       ),
368 │     );
369 │   }
```

1. **312〜313 行目：本文**

   テンプレートリテラルが 2 行にまたがるので、本文に改行と 12 個の空白がそのまま入ります（デモの文の「same target.」の後ろ）。313 行目の URL は `DOC_PAGE_BASE_URL` から作ります。この値はリリースの版なら `v22`、-next や -rc なら `next` を選ぶ関数（error\_details\_base\_url.ts:10〜16）ですが、22.2.7 の公開物ではいつも next.angular.dev になっていました（下の注意）。
2. **322〜332 行目：入力の相手**

   ディレクティブのクラスの名前の位置（`ref.nodeNameSpan`）と、そのファイルを `getSourceFile`（context.ts:627〜629 で渡された関数）で読んだものを組にします。こちらは .ts の offset なので sourceFile を付けるのが正しい形です。
3. **334〜343 行目：出力が DOM の要素に落ちたとき**

   341〜342 行目は要素の名前の位置（`<` の次から名前の長さ）で、sourceFile を付けないので、テンプレートのファイルに付きます。文は 335 行目で「native event called '`input.name`'」と**入力の名前**を言い、337 行目で「output declaration called '`output.name`'」と出力の名前を言います。`[(value)]` なら DOM に付くイベントは `valueChange` なので、デモでは「native event called 'value'」と「called 'valueChange'」が 1 つの文に並びます。336 行目、.d.ts のコンポーネント（ライブラリの中）なら「出力を宣言し忘れていませんか」は足しません。
4. **345〜355 行目・362 行目：出力も別のディレクティブなら**

   出力の相手のクラスの名前を指します。本体の下線は 362 行目の `input.keySpan`、`[(value)]` の `value` だけです。

> [!WARNING]
> **ハマりどころ**
>
> 22.2.7 の公開物で NG8003 などを出すと、文末が「Find more at https://next.angular.dev/errors/NG8003」になります。ソースの diagnostics/src/error\_details\_base\_url.ts:13 は `full === '0.0.0' + '-PLACEHOLDER'` と文字列を 2 つに割っていますが、公開物の bundles/chunk-HRCA6XIV.js:151 では `full === "22.2.7"` になっていました（文字列がつながってから版の番号に置き換わった形）。そのため版が何であっても「プレリリース」と判定されます。@angular/core の fesm2022/\_debug\_node-chunk.mjs:12736 も同じ形です。拡張診断の文（NG8112）は v22.angular.dev を指していて、こちらは別の経路です（[第 10 回](10-tcx-extended-signal-defer.md)）。

## 5. @for の track と @defer の trigger

📄 `angular/packages/compiler-cli/src/ngtsc/typecheck/src/oob.ts` L396–423 （▶ の行: 401, 406–408, 410–411）

```ts
396 │   illegalForLoopTrackAccess(
397 │     id: TypeCheckId,
398 │     block: TmplAstForLoopBlock,
399 │     access: PropertyRead,
400 │   ): void {
401 ▶     const sourceSpan = this.resolver.toTemplateParseSourceSpan(id, access.sourceSpan);
402 │     if (sourceSpan === null) {
403 │       throw new Error(`Assertion failure: no SourceLocation found for property read.`);
404 │     }
405 │ 
406 ▶     const messageVars = [block.item, ...block.contextVariables.filter((v) => v.value === '$index')]
407 ▶       .map((v) => `'${v.name}'`)
408 ▶       .join(', ');
409 │     const message =
410 ▶       `Cannot access '${access.name}' inside of a track expression. ` +
411 ▶       `Only ${messageVars} and properties on the containing component are available to this expression.`;
412 │ 
413 │     this._diagnostics.push(
414 │       makeTemplateDiagnostic(
415 │         id,
416 │         this.resolver.getTemplateSourceMapping(id),
417 │         sourceSpan,
418 │         ts.DiagnosticCategory.Error,
419 │         ngErrorCode(ErrorCode.ILLEGAL_FOR_LOOP_TRACK_ACCESS),
420 │         message,
421 │       ),
422 │     );
423 │   }
```

track の式で読んではいけない名前を読んだときの文です。406 行目、「読んでよい名前」を `block.item` と、文脈の変数のうち `$index` を指すものだけで作ります。`let i = $index` と別名を付けていれば、`'item', '$index', 'i'` と別名も並びます（記録で確かめました）。`$count` や `$first` は入りません。呼ぶのは `TcbForLoopTrackTranslator.resolve`（for\_block.ts:102、[第 13 回](../typecheck/13-typecheck-control-flow.md)）で、この文は 2023-09-07 の 14d89d79badc（Kristiyan Kostadinov）以来の形です。

📄 `angular/packages/compiler-cli/src/ngtsc/typecheck/src/oob.ts` L425–455 （▶ の行: 434–435, 440–442, 449, 451）

```ts
425 │   inaccessibleDeferredTriggerElement(
426 │     id: TypeCheckId,
427 │     trigger:
428 │       | TmplAstHoverDeferredTrigger
429 │       | TmplAstInteractionDeferredTrigger
430 │       | TmplAstViewportDeferredTrigger,
431 │   ): void {
432 │     let message: string;
433 │ 
434 ▶     if (trigger.reference === null) {
435 ▶       message =
436 │         `Trigger cannot find reference. Make sure that the @defer block has a ` +
437 │         `@placeholder with at least one root element node.`;
438 │     } else {
439 │       message =
440 ▶         `Trigger cannot find reference "${trigger.reference}".\nCheck that an element with #${trigger.reference} exists in the same template and it's accessible from the ` +
441 ▶         `@defer block.\nDeferred blocks can only access triggers in same view, a parent ` +
442 ▶         `embedded view or the root view of the @placeholder block.`;
443 │     }
444 │ 
445 │     this._diagnostics.push(
446 │       makeTemplateDiagnostic(
447 │         id,
448 │         this.resolver.getTemplateSourceMapping(id),
449 ▶         trigger.sourceSpan,
450 │         ts.DiagnosticCategory.Error,
451 ▶         ngErrorCode(ErrorCode.INACCESSIBLE_DEFERRED_TRIGGER_ELEMENT),
452 │         message,
453 │       ),
454 │     );
455 │   }
```

📄 `angular/packages/compiler-cli/src/ngtsc/typecheck/src/oob.ts` L612–649 （▶ の行: 623, 625–626, 642, 644–646）

```ts
612 │   deferImplicitTriggerMissingPlaceholder(
613 │     id: TypeCheckId,
614 │     trigger:
615 │       | TmplAstHoverDeferredTrigger
616 │       | TmplAstInteractionDeferredTrigger
617 │       | TmplAstViewportDeferredTrigger,
618 │   ): void {
619 │     this._diagnostics.push(
620 │       makeTemplateDiagnostic(
621 │         id,
622 │         this.resolver.getTemplateSourceMapping(id),
623 ▶         trigger.sourceSpan,
624 │         ts.DiagnosticCategory.Error,
625 ▶         ngErrorCode(ErrorCode.DEFER_IMPLICIT_TRIGGER_MISSING_PLACEHOLDER),
626 ▶         'Trigger with no target can only be placed on an @defer that has a @placeholder block',
627 │       ),
628 │     );
629 │   }
630 │ 
631 │   deferImplicitTriggerInvalidPlaceholder(
632 │     id: TypeCheckId,
633 │     trigger:
634 │       | TmplAstHoverDeferredTrigger
635 │       | TmplAstInteractionDeferredTrigger
636 │       | TmplAstViewportDeferredTrigger,
637 │   ): void {
638 │     this._diagnostics.push(
639 │       makeTemplateDiagnostic(
640 │         id,
641 │         this.resolver.getTemplateSourceMapping(id),
642 ▶         trigger.sourceSpan,
643 │         ts.DiagnosticCategory.Error,
644 ▶         ngErrorCode(ErrorCode.DEFER_IMPLICIT_TRIGGER_INVALID_PLACEHOLDER),
645 ▶         'Trigger with no target can only be placed on an @defer that has a ' +
646 ▶           '@placeholder block with exactly one root element node',
647 │       ),
648 │     );
649 │   }
```

1. **434〜437 行目：reference が null**

   `on hover` のように対象を書かない trigger で、@placeholder の根の要素が見つからなかったときの文です。ただし、対象なしで @placeholder が無い・根が 1 要素でないときは、呼ぶ側（scope.ts:1048・1076）が先に 612〜649 行目の 2 つ（NG8019・NG8020）を記録して戻ります。この 2 つは 2025-05-30 の a70f03a9b40「move defer trigger assertions out of parser」で、パーサの誤りから型チェックの診断に移されました。
2. **440〜442 行目：名前があるのに見えない**

   「同じビュー・親の埋め込みビュー・@placeholder の根のビューにある参照しか使えない」と、見える範囲まで説明します。2023-09-27 の 23bfa10ac80（#51922）で入りました。
3. **449 行目・623 行目・642 行目：下線は trigger 全体**

   デモでは `on hover(nope)`・`on viewport`・`on interaction` に下線が引かれます。trigger の書き間違い（`prefetch on` だけで本体の trigger が無いなど）は拡張診断が見ます（[第 10 回](10-tcx-extended-signal-defer.md)）。

## 6. selectorless と \[formField\] の 3 つ

📄 `angular/packages/compiler-cli/src/ngtsc/typecheck/src/oob.ts` L559–588 （▶ の行: 564, 567–569, 582, 585）

```ts
559 │   missingNamedTemplateDependency(id: TypeCheckId, node: TmplAstComponent | TmplAstDirective): void {
560 │     this._diagnostics.push(
561 │       makeTemplateDiagnostic(
562 │         id,
563 │         this.resolver.getTemplateSourceMapping(id),
564 ▶         node.startSourceSpan,
565 │         ts.DiagnosticCategory.Error,
566 │         ngErrorCode(ErrorCode.MISSING_NAMED_TEMPLATE_DEPENDENCY),
567 ▶         // Wording is meant to mimic the wording TS uses in their diagnostic for missing symbols.
568 ▶         `Cannot find name "${node instanceof TmplAstDirective ? node.name : node.componentName}". ` +
569 ▶           `Selectorless references are only supported to classes or non-type import statements.`,
570 │       ),
571 │     );
572 │   }
573 │ 
574 │   incorrectTemplateDependencyType(
575 │     id: TypeCheckId,
576 │     node: TmplAstComponent | TmplAstDirective,
577 │   ): void {
578 │     this._diagnostics.push(
579 │       makeTemplateDiagnostic(
580 │         id,
581 │         this.resolver.getTemplateSourceMapping(id),
582 ▶         node.startSourceSpan,
583 │         ts.DiagnosticCategory.Error,
584 │         ngErrorCode(ErrorCode.INCORRECT_NAMED_TEMPLATE_DEPENDENCY_TYPE),
585 ▶         `Incorrect reference type. Type must be a standalone ${node instanceof TmplAstComponent ? '@Component' : '@Directive'}.`,
586 │       ),
587 │     );
588 │   }
```

📄 `angular/packages/compiler-cli/src/ngtsc/typecheck/src/oob.ts` L590–610 （▶ の行: 597–598, 604）

```ts
590 │   unclaimedDirectiveBinding(
591 │     id: TypeCheckId,
592 │     directive: TmplAstDirective,
593 │     node: TmplAstBoundAttribute | TmplAstTextAttribute | TmplAstBoundEvent,
594 │   ): void {
595 │     const errorMsg =
596 │       `Directive ${directive.name} does not have an ` +
597 ▶       `${node instanceof TmplAstBoundEvent ? 'output' : 'input'} named "${node.name}". ` +
598 ▶       `Bindings to directives must target existing inputs or outputs.`;
599 │ 
600 │     this._diagnostics.push(
601 │       makeTemplateDiagnostic(
602 │         id,
603 │         this.resolver.getTemplateSourceMapping(id),
604 ▶         node.keySpan || node.sourceSpan,
605 │         ts.DiagnosticCategory.Error,
606 │         ngErrorCode(ErrorCode.UNCLAIMED_DIRECTIVE_BINDING),
607 │         errorMsg,
608 │       ),
609 │     );
610 │   }
```

selectorless（`<MyCmp />` のようにクラスの名前で書く実験中の構文）の 3 つは、2025-04-24 の e89ebf3dc72「add infrastructure for new diagnostics」で入りました。567 行目のコメントのとおり、568 行目の「Cannot find name "X"」は TypeScript の「名前が見つからない」の言い回しに合わせています。番号は NG2024・NG2025（第 17 回の表）。597 行目、ディレクティブに無い名前への束縛は、イベントなら output、それ以外なら input と言い、604 行目で key（属性の名前の部分）に下線を引きます。この 3 つはデモに入れていません（selectorless は既定では無効です）。

📄 `angular/packages/compiler-cli/src/ngtsc/typecheck/src/oob.ts` L651–687 （▶ の行: 657, 660–665, 667–668, 671, 673, 680）

```ts
651 │   formFieldUnsupportedBinding(
652 │     id: TypeCheckId,
653 │     node: TmplAstBoundAttribute | TmplAstTextAttribute,
654 │   ): void {
655 │     let message: string;
656 │ 
657 ▶     if (node instanceof TmplAstBoundAttribute) {
658 │       let name: string;
659 │ 
660 ▶       if (node.type === BindingType.Property) {
661 ▶         name = `[${node.name}]`;
662 ▶       } else if (node.type === BindingType.Attribute) {
663 ▶         name = `[attr.${node.name}]`;
664 ▶       } else if (node.type === BindingType.TwoWay) {
665 ▶         name = `[(${node.name})]`;
666 │       } else {
667 ▶         // We shouldn't hit this, but we have this logic as a fallback.
668 ▶         name = node.name;
669 │       }
670 │ 
671 ▶       message = `Binding to '${name}' is not allowed on nodes using the '[formField]' directive`;
672 │     } else {
673 ▶       message = `Setting the '${node.name}' attribute is not allowed on nodes using the '[formField]' directive`;
674 │     }
675 │ 
676 │     this._diagnostics.push(
677 │       makeTemplateDiagnostic(
678 │         id,
679 │         this.resolver.getTemplateSourceMapping(id),
680 ▶         node.sourceSpan,
681 │         ts.DiagnosticCategory.Error,
682 │         ngErrorCode(ErrorCode.FORM_FIELD_UNSUPPORTED_BINDING),
683 │         message,
684 │       ),
685 │     );
686 │   }
687 │ 
```

Signal Forms の `[formField]` が付いた要素に、値や状態を直接書く束縛を禁じる診断です（禁じる名前の一覧は呼ぶ側の compiler/src/typecheck/ops/signal\_forms.ts、[\[formField\] シリーズ第 1 回](../sfd/01-sfd-form-field.md)）。657〜669 行目で、束縛の種類ごとに書いた形（`[value]`・`[attr.value]`・`[(value)]`）を作り直して文に入れます。667 行目のコメントのとおり、それ以外の種類はここに来ない前提です。静的な属性（`value="x"`）なら 673 行目の「Setting the 'value' attribute」の文です。2025-11-05 の 04ed91071b8 で入り、2026-01-09 の 5671f2cc078 で `[field]` から `[formField]` に名前が変わりました。@angular/forms を入れていない記録の場所では出せないので、デモには入れていません。

📄 `angular/packages/compiler-cli/src/ngtsc/typecheck/src/oob.ts` L457–477 （▶ の行: 459, 470, 472）

```ts
457 │   controlFlowPreventingContentProjection(
458 │     id: TypeCheckId,
459 ▶     category: OutOfBandDiagnosticCategory,
460 │     projectionNode: TmplAstElement | TmplAstTemplate,
461 │     componentName: string,
462 │     slotSelector: string,
463 │     controlFlowNode:
464 │       | TmplAstIfBlockBranch
465 │       | TmplAstSwitchBlockCase
466 │       | TmplAstForLoopBlock
467 │       | TmplAstForLoopBlockEmpty,
468 │     preservesWhitespaces: boolean,
469 │   ): void {
470 ▶     const blockName = controlFlowNode.nameSpan.toString().trim();
471 │     const lines = [
472 ▶       `Node matches the "${slotSelector}" slot of the "${componentName}" component, but will not be projected into the specific slot because the surrounding ${blockName} has more than one node at its root. To project the node in the right slot, you can:\n`,
473 │       `1. Wrap the content of the ${blockName} block in an <ng-container/> that matches the "${slotSelector}" selector.`,
474 │       `2. Split the content of the ${blockName} block across multiple ${blockName} blocks such that each one only has a single projectable node at its root.`,
475 │       `3. Remove all content from the ${blockName} block, except for the node being projected.`,
476 │     ];
477 │ 
```

content projection の診断だけは 459 行目で重さ（category）を受け取ります。470 行目のブロックの名前は `nameSpan` の文字列（`@if` など）をそのまま使います。続きは[第 17 回](../typecheck/17-typecheck-oob.md)の 4 節です。

## 7. デモ：本物の型チェックで OOB の診断を出す

> **🧪 記録：@angular/compiler-cli 22.2.7 の NgtscProgram で型チェックした結果**
>
> 手元の記録のスクリプト（ch5.mjs と共通部分 lib.mjs）が、場面ごとに小さな `demo.ts`（と必要なら `demo.html`）を書き、`strictTemplates: true` の `NgtscProgram` を作って、ng build と同じ順で診断を集めました。TCB は `compiler.getTemplateTypeChecker().getTypeCheckBlock(Demo)` が返した関数の本文です。ページではコンパイラを動かしていません。
>
> コンパイラの option（既定に足したもの）: `{}`
>
> ▶ [このデモはサイトで動かせます](https://angular-deep-dive-cyan.vercel.app/chapter/tcx-oob)

見どころ：

- 「知らない pipe」の TCB では、pipe が `(0 as any).transform` になっています。any なので TypeScript は何も言わず、NG8004 は記録係だけが出します。
- 「知らない要素」（NG8001）は OOB ではなく `RegistryDomSchemaChecker`（dom.ts）の診断です。[第 8 回](08-tcx-tcb-utils.md)で読みます。
- 「@let と #ref が同じ名前」では、OOB の NG8017 と拡張診断の NG8112（warning）が同時に出ます。後者の URL は v22 です。
- 「同じものを templateUrl で」の関連情報（4 節）と、「\[(value)\] の出力が DOM のイベントに落ちる」の文（4 節）。

📄 `記録のスクリプト ch5.mjs（場面の定義）`

```
// 第 5 回 tcx-oob の記録。OOB の診断が出る入力を 1 つずつ NgtscProgram に通し、
// 出た診断（コード・重さ・位置・下線の文字・文・関連情報）と TCB の本文を残す。
import { withProgram, allDiagnostics, writeData, SITE, rel, scriptText } from './lib.mjs';

const H = `import {Component, Directive, Input, Output, EventEmitter, Pipe, input, model} from '@angular/core';\n`;
const cmp = (tpl, extra = '', cls = 'export class Demo { items = [{id: 1}]; other = 0; name = "a"; v = ""; }', meta = '') =>
  H + extra + `\n@Component({\n  selector: 'app-demo',${meta}\n  template: \`\n${tpl}\n  \`,\n})\n` + cls + '\n';

const DEFS = [
  { group: '参照と pipe', key: 'ref', label: '#f="ngForm"（exportAs が無い）', tpl: `<form #f="ngForm"></form>` },
  { group: '参照と pipe', key: 'pipe', label: '知らない pipe（upper）', tpl: `<p>{{ name | upper }}</p>` },
  { group: '参照と pipe', key: 'pipeCommon', label: '@angular/common の pipe（date）を imports し忘れ', tpl: `<p>{{ name | date }}</p>` },
  { group: '参照と pipe', key: 'pipeModule', label: '同じ date を NgModule のコンポーネントで', tpl: `<p>{{ name | date }}</p>`, meta: '\n  standalone: false,',
    tail: `\nimport {NgModule} from '@angular/core';\n@NgModule({declarations: [Demo]})\nexport class DemoModule {}\n` },
  { group: '参照と pipe', key: 'elem', note: '知らない要素は OOB の記録係ではなく DomSchemaChecker（dom.ts）が記録します。並べて見るための場面です。', label: '比べる：知らない要素（dom.ts が記録する）', tpl: `<app-missing></app-missing>` },

  { group: '@defer', key: 'deferPipe', label: 'deferredImports の pipe を @defer の外で',
    extra: `@Pipe({name: 'later'})\nexport class LaterPipe { transform(v: string) { return v; } }\n`, meta: '\n  // @ts-ignore（deferredImports は公開の型に無い内部の欄）\n  deferredImports: {a: [LaterPipe]},',
    tpl: `<p>{{ name | later }}</p>\n@defer (name a) { <p>{{ name | later }}</p> }` },
  { group: '@defer', key: 'deferCmp', label: 'deferredImports のコンポーネントを @defer の外で',
    extra: `@Component({selector: 'app-later', template: 'later'})\nexport class Later {}\n`, meta: '\n  // @ts-ignore（deferredImports は公開の型に無い内部の欄）\n  deferredImports: {a: [Later]},',
    tpl: `<app-later />\n@defer (name a) { <app-later /> }` },
  { group: '@defer', key: 'deferNamed', label: '名前付きの deferredImports を別の名前の @defer で',
    extra: `@Component({selector: 'app-later', template: 'later'})\nexport class Later {}\n`, meta: '\n  // @ts-ignore（deferredImports は公開の型に無い内部の欄）\n  deferredImports: {a: [Later], b: []},',
    tpl: `@defer (name a) { <app-later /> }\n@defer (name b) { <app-later /> }` },
  { group: '@defer', key: 'deferUnnamed', label: '比べる：名前の無い @defer で使う',
    extra: `@Component({selector: 'app-later', template: 'later'})\nexport class Later {}\n`, meta: '\n  // @ts-ignore（deferredImports は公開の型に無い内部の欄）\n  deferredImports: {a: [Later]},',
    tpl: `@defer { <app-later /> }` },
  { group: '@defer', key: 'trigRef', label: 'on hover(ref) の ref が無い', tpl: `@defer (on hover(nope)) { <p>main</p> } @placeholder { <span>…</span> }` },
  { group: '@defer', key: 'trigNoPh', label: 'on viewport（対象なし）で @placeholder が無い', tpl: `@defer (on viewport) { <p>main</p> }` },
  { group: '@defer', key: 'trigBadPh', label: 'on interaction（対象なし）で @placeholder の根が 2 つ', tpl: `@defer (on interaction) { <p>main</p> } @placeholder { <span>a</span><span>b</span> }` },

  { group: '変数と @let', key: 'dupVar', label: 'ng-template の let- が 2 回（インラインのテンプレート）', tpl: `<ng-template let-a let-a="x"></ng-template>` },
  { group: '変数と @let', key: 'dupVarExt', note: '本体の位置は demo.html ですが、関連情報は demo.ts を指し、下線の文字は .ts の先頭付近の別の文字になります（oob.ts:261）。', label: '同じものを templateUrl（外部のテンプレート）で', external: `<ng-template let-a let-a="x"></ng-template>\n` },
  { group: '変数と @let', key: 'track', label: '@for の track で $count を読む', tpl: `@for (item of items; track $count) { <p>{{ item.id }}</p> }` },
  { group: '変数と @let', key: 'trackIdx', note: 'track に $index を書くのは許されるので、診断は 0 件です。', label: '比べる：track $index は通る', tpl: `@for (item of items; track $index) { <p>{{ item.id }}</p> }` },
  { group: '変数と @let', key: 'letWrite', label: '@let に代入', tpl: `@let n = 1;\n<button (click)="n = 2">x</button>` },
  { group: '変数と @let', key: 'letBefore', label: '@let を宣言より前で読む', tpl: `<p>{{ n }}</p>\n@let n = 1;` },
  { group: '変数と @let', key: 'letConflict', note: 'NG8112 は拡張診断（使われない @let）で、OOB ではありません。', label: '@let と #ref が同じ名前', tpl: `<input #n>\n@let n = 1;` },

  { group: 'バインディング', key: 'split', note: '関連情報の 2 つ目は「native event called \'value\'」と言いますが、DOM に付くのは valueChange です（oob.ts:335）。', label: '[(value)] の出力が DOM のイベントに落ちる',
    extra: `@Directive({selector: '[valueDir]'})\nexport class ValueDir { @Input() value = ''; }\n`, imports: 'ValueDir',
    tpl: `<input valueDir [(value)]="v">` },
  { group: 'バインディング', key: 'split2', label: '[(value)] の入力と出力が別のディレクティブ',
    extra: `@Directive({selector: '[valueIn]'})\nexport class ValueIn { @Input() value = ''; }\n@Directive({selector: '[valueOut]'})\nexport class ValueOut { @Output() valueChange = new EventEmitter<string>(); }\n`, imports: 'ValueIn, ValueOut',
    tpl: `<div valueIn valueOut [(value)]="v"></div>` },
  { group: 'バインディング', key: 'required', label: 'required の入力が無い',
    extra: `@Component({selector: 'app-child', template: ''})\nexport class Child { a = input.required<number>(); b = input.required<string>({alias: 'bee'}); }\n`, imports: 'Child',
    tpl: `<app-child></app-child>` },
  { group: 'バインディング', key: 'multi', label: '1 つの要素に 2 つのコンポーネント',
    extra: `@Component({selector: 'app-x', template: ''})\nexport class X1 {}\n@Component({selector: 'app-x', template: ''})\nexport class X2 {}\n`, imports: 'X1, X2',
    tpl: `<app-x></app-x>` },
  { group: 'バインディング', key: 'hostConflict', label: 'host directive の入力が 2 つの名前',
    extra: `@Directive({selector: '[base]'})\nexport class Base { value = input(0); }\n@Directive({selector: '[wrap]', hostDirectives: [{directive: Base, inputs: ['value: a']}]})\nexport class Wrap {}\n@Directive({selector: '[wrap2]', hostDirectives: [{directive: Base, inputs: ['value: b']}]})\nexport class Wrap2 {}\n`, imports: 'Wrap, Wrap2',
    tpl: `<div wrap wrap2></div>` },

  { group: '制御フロー', key: 'proj', note: 'これだけは重さが warning です（extendedDiagnostics の設定で変わる。第 17 回の 4 節）。', label: '@if の中身が 2 ノードで select に届かない',
    extra: `@Component({selector: 'app-card', template: '<ng-content select="[title]"/><ng-content/>'})\nexport class Card {}\n`, imports: 'Card',
    tpl: `<app-card>\n  @if (true) {\n    <h1 title>t</h1>\n    <p>body</p>\n  }\n</app-card>` },
];

function build(d) {
  const files = {};
  const imports = d.imports ? `\n  imports: [${d.imports}],` : '';
  let meta = (d.meta ?? '') + imports;
  if (d.external) {
    files['demo.ts'] = H + (d.extra ?? '') + `\n@Component({\n  selector: 'app-demo',${meta}\n  templateUrl: './demo.html',\n})\nexport class Demo { x = 1; }\n`;
    files['demo.html'] = d.external;
  } else {
    files['demo.ts'] = cmp(d.tpl, d.extra ?? '', undefined, meta) + (d.tail ?? '');
  }
  return files;
}

const scenes = [];
for (const d of DEFS) {
  const files = build(d);
  const r = withProgram(files, d.ng ?? {}, ({ program, dir, ttc, cls }) => {
    const diagnostics = allDiagnostics(program, dir);
    const c = cls('demo.ts', 'Demo');
    const tcb = ttc.getTypeCheckBlock(c);
    const where = tcb ? rel(dir, tcb.getSourceFile().fileName) : '（なし）';
    return { diagnostics, blocks: tcb ? [{ title: `TCB（getTypeCheckBlock の本文。置き場所 ${where}）`, text: tcb.getText() + '\n' }] : [] };
  });
  scenes.push({ key: d.key, group: d.group, label: d.label, note: d.note ?? '', options: JSON.stringify(d.ng ?? {}),
    files: Object.entries(files).map(([name, text]) => ({ name, text })), ...r });
  console.error(d.key, r.diagnostics.map((x) => x.code).join(' '));
}

if (process.argv[2] === 'write') {
  writeData(SITE + '/tcx-oob.data.ts', { SCENES: scenes, RECORD_SCRIPT: scriptText('ch5.mjs'), RECORD_LIB: scriptText('lib.mjs') }, '第 5 回の記録（手元の記録のスクリプト ch5.mjs と共通部分 lib.mjs を走らせた出力）');
} else {
  console.log(JSON.stringify(scenes.map((s) => ({ k: s.key, d: s.diagnostics })), null, 1));
}

```

📄 `共通部分 lib.mjs（第 6・8・10・11 回でも使う）`

```
// 記録の共通部分（このシリーズの第 5・6・8・10・11 回で使う）。
// _pkg の @angular/compiler-cli 22.2.7 で NgtscProgram を作り、TemplateTypeChecker と診断を読む。
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';

const HERE = path.dirname(new URL(import.meta.url).pathname);
const PKG = path.resolve(HERE, '..', '_pkg');
const req = createRequire(path.join(PKG, 'package.json'));
const load = (id) => import(pathToFileURL(req.resolve(id)).href);
export const { default: ts } = await load('typescript');
export const cli = await load('@angular/compiler-cli');
export const VERSION = cli.VERSION.full;

export function codeOf(d) {
  const c = String(d.code);
  return c.startsWith('-99') ? 'NG' + c.slice(3) : 'TS' + c;
}

const CAT = ['warning', 'error', 'suggestion', 'message'];

// 診断を「コード・重さ・ファイル・行:列・下線の文字・文」にする
export function diagOf(d, dir) {
  const out = {
    code: codeOf(d),
    category: CAT[d.category],
    file: d.file ? rel(dir, d.file.fileName) : null,
    pos: null,
    span: null,
    text: clean(ts.flattenDiagnosticMessageText(d.messageText, '\n'), dir),
  };
  if (d.file && d.start !== undefined) {
    const lc = d.file.getLineAndCharacterOfPosition(d.start);
    out.pos = `${lc.line + 1}:${lc.character + 1}`;
    out.span = d.file.text.slice(d.start, d.start + (d.length ?? 0));
  }
  if (d.relatedInformation?.length) {
    out.related = d.relatedInformation.map((r) => {
      const o = { file: r.file ? rel(dir, r.file.fileName) : null, text: clean(ts.flattenDiagnosticMessageText(r.messageText, '\n'), dir) };
      if (r.file && r.start !== undefined) {
        const lc = r.file.getLineAndCharacterOfPosition(r.start);
        o.pos = `${lc.line + 1}:${lc.character + 1}`;
        o.span = r.file.text.slice(r.start, r.start + (r.length ?? 0));
      }
      return o;
    });
  }
  return out;
}

export function rel(dir, f) {
  return f.startsWith(dir) ? path.relative(dir, f) : clean(f, dir);
}
export function clean(s, dir) {
  return String(s).split(dir).join('<work>');
}

// files: { 'demo.ts': '...' }、ng: tsconfig と angularCompilerOptions を合わせたもの
// fn({ program, compiler, ttc, ts, dir, sf, cls }) を走らせ、その戻り値を返す
export function withProgram(files, ng, fn, { mode } = {}) {
  const dir = fs.mkdtempSync(path.join(HERE, 'tmp-'));
  try {
    fs.symlinkSync(path.join(PKG, 'node_modules'), path.join(dir, 'node_modules'), 'dir');
    const roots = [];
    for (const [name, text] of Object.entries(files)) {
      const f = path.join(dir, name);
      fs.mkdirSync(path.dirname(f), { recursive: true });
      fs.writeFileSync(f, text);
      if (name.endsWith('.ts')) roots.push(f);
    }
    const options = {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.ES2022,
      moduleResolution: ts.ModuleResolutionKind.Bundler,
      experimentalDecorators: true,
      strict: true,
      skipLibCheck: true,
      noEmit: true,
      rootDir: dir,
      strictTemplates: true,
      _enableTemplateTypeChecker: true,
      ...ng,
    };
    const host = ts.createCompilerHost(options);
    // 記録の場所のパスに大文字があるので、大文字小文字を区別しない macOS の既定（小文字にそろえる）をやめる
    host.getCanonicalFileName = (f) => f;
    host.useCaseSensitiveFileNames = () => true;
    const program = new cli.NgtscProgram(roots, options, host);
    const compiler = program.compiler;
    if (mode !== undefined) {
      // InliningMode: 0 InlineOps（ngc の既定）・1 Error・2 CopySourceToTcb（言語サービス）
      const driver = compiler['programDriver'];
      driver.inliningMode = mode;
      if (mode === 2) {
        // 言語サービスの driver（language_service.ts の createProgramDriver）と同じく、元のファイルは書き換えない
        Object.defineProperty(driver, 'supportsInlineOperations', { get: () => false });
      }
    }
    const sf = (n) => program.getTsProgram().getSourceFile(path.join(dir, n));
    const cls = (n, name) => sf(n).statements.find((s) => ts.isClassDeclaration(s) && s.name?.text === name);
    return fn({ program, compiler, get ttc() { return compiler.getTemplateTypeChecker(); }, ts, dir, sf, cls });
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

// ng build と同じ順で診断を集める（設定、TS の構文・意味、Angular の構造・意味。意味の中に型チェックと拡張診断が入る）
export function allDiagnostics(program, dir) {
  const raw = [
    ...program.getTsOptionDiagnostics(),
    ...program.getNgOptionDiagnostics(),
    ...program.getTsSyntacticDiagnostics(),
    ...program.getTsSemanticDiagnostics(),
    ...program.getNgStructuralDiagnostics(),
    ...program.getNgSemanticDiagnostics(),
  ];
  return raw.map((d) => diagOf(d, dir));
}

// 公開してはいけない文字（手元の場所・名前）。中身は手元のファイル leaks.json に置く
const LEAKS = JSON.parse(fs.readFileSync(path.join(HERE, 'leaks.json'), 'utf8'));

export function writeData(file, exportsObj, header) {
  let s = `// 自動生成 — 手で編集しないこと。\n// ${header}\n// @angular/compiler-cli ${VERSION} を Node で動かした結果をそのまま入れている。\n\n`;
  for (const [k, v] of Object.entries(exportsObj)) {
    s += `export const ${k} = ${JSON.stringify(v, null, 2)};\n\n`;
  }
  for (const bad of LEAKS) {
    if (s.includes(bad)) { const i = s.indexOf(bad); throw new Error('path leaked: ' + bad + ' :: ' + JSON.stringify(s.slice(i - 400, i + 60))); }
  }
  fs.writeFileSync(file, s);
  fs.mkdirSync(path.join(HERE, 'out'), { recursive: true });
  fs.writeFileSync(path.join(HERE, 'out', path.basename(file) + '.json'), JSON.stringify(exportsObj, null, 1));
}

export const SITE = fs.readFileSync(path.join(HERE, 'site-path.txt'), 'utf8').trim(); // サイトの章のフォルダー（手元のファイルに書いておく）

// 記録のスクリプトの本文（ページに載せる）。手元の場所が入る行は除く
export function scriptText(file) {
  return fs.readFileSync(path.join(HERE, file), 'utf8');
}

// 型チェックのプログラム（shim と書き換えた元のファイル）の中で、TCB（_tcb で始まる関数）を含むファイルを返す
export function typeCheckFiles(compiler, dir) {
  const prog = compiler['programDriver'].getProgram();
  const res = [];
  for (const sf of prog.getSourceFiles()) {
    if (!sf.fileName.startsWith(dir) || sf.fileName.includes('node_modules')) continue;
    if (!/function _tcb/.test(sf.text) && !/static ngTypeCtor/.test(sf.text)) continue;
    res.push({ name: rel(dir, sf.fileName), text: clean(sf.text, dir) });
  }
  return res;
}

// shim（.ngtypecheck.ts）に TypeScript が出した意味の診断（checker が絞り込む前）
export function rawShimDiagnostics(compiler, dir) {
  const prog = compiler['programDriver'].getProgram();
  const res = [];
  for (const sf of prog.getSourceFiles()) {
    if (sf.fileName.startsWith(dir) && sf.fileName.endsWith('.ngtypecheck.ts')) {
      res.push(...prog.getSemanticDiagnostics(sf).map((x) => diagOf(x, dir)));
    }
  }
  return res;
}

```

## テストと直し方

- 記録係を直接呼ぶ単体テストはありません。typecheck/test の `diagnostics_spec.ts` の `describe('required inputs')`（:1074）が、TCB を作って `TestComponent.html(1, 2): Required inputs 'input', 'otherInput' …` の形（:1160）まで文を確かめています。
- 結合テストは test/ngtsc/template\_typecheck\_spec.ts の `it('should check split two way binding')`（:455）と `it('when input and output go to different directives')`（:497）が関連情報の数と下線の文字を、`it('should detect a duplicate variable declaration')`（:2770）が NG8006 の本体の下線を、`it('should report if a deferred trigger reference does not exist')`（:5605）と track の 8 つの it（:6855〜7038）が文を確かめています。変数の重複の関連情報と、外部テンプレートの場合を確かめる it はありません。

📄 `ターミナル（../angular で実行）`

```
cd ../angular
pnpm bazel test //packages/compiler-cli/src/ngtsc/typecheck/test:test \
  --nocache_test_results --test_output=all
pnpm bazel test //packages/compiler-cli/test/ngtsc:ngtsc \
  --nocache_test_results --test_output=all \
  '--test_arg=--filter=should check split two way binding|when input and output go to different directives|should detect a duplicate variable declaration|should report if a deferred trigger reference|inside the tracking expression'
```

📄 `出力（抜粋。2026-12-03 に実行）`

```
==================== Test output for //packages/compiler-cli/src/ngtsc/typecheck/test:test:
1747 specs, 0 failures
//packages/compiler-cli/src/ngtsc/typecheck/test:test                    PASSED in 13.1s

==================== Test output for //packages/compiler-cli/test/ngtsc:ngtsc (shard 1 of 4):
Ran 16 of 6722 specs
16 specs, 0 failures
==================== Test output for //packages/compiler-cli/test/ngtsc:ngtsc (shard 2 of 4):
Ran 16 of 6722 specs
16 specs, 0 failures
==================== Test output for //packages/compiler-cli/test/ngtsc:ngtsc (shard 3 of 4):
Ran 8 of 6714 specs
8 specs, 0 failures
==================== Test output for //packages/compiler-cli/test/ngtsc:ngtsc (shard 4 of 4):
Ran 8 of 6714 specs
8 specs, 0 failures
//packages/compiler-cli/test/ngtsc:ngtsc                                 PASSED in 2.7s
```

1. **外部テンプレートの変数の重複なら**

   oob.ts の `duplicateTemplateVar` の 261 行目を消せば、diagnostic.ts:152 の既定でテンプレートのファイルに付きます。spec は template\_typecheck\_spec.ts の :2770 の隣に、`templateUrl` で `relatedInformation[0].file` がテンプレートを指すことを確かめる it を足します（a46292af260 が足した foreign component の it が手本です）。
2. **双方向バインディングの文なら**

   335 行目の `input.name` を `output.name` にし、:455 の it に関連情報の文の確かめを足します。312〜313 行目の改行と空白も同じ it で固められます。

## 聞かれそうな質問

**Q. OOB の診断の下線は、どこから決まりますか。**

メソッドごとに決め打ちです。pipe と track は名前の絶対位置を `toTemplateParseSourceSpan` で直し（oob.ts:167・401）、required の入力と host directive の衝突は `getTagNameSpan` でタグの名前だけ（755〜759 行目）、deferredImports のコンポーネントは開始タグ全体（214〜217 行目）です。

**Q. 同じ pipe の誤りが 2 回出ないのはなぜですか。**

`recordedPipes`（oob.ts:54）に `BindingPipe` のノードを入れ、`missingPipe` と `deferredPipeUsedEagerly` の先頭（100・148 行目）で見るからです。コンポーネントの版（186 行目〜）には同じ仕組みはありません。

**Q. 関連情報の sourceFile はいつ付けるのですか。**

offset が .ts の中の位置のとき（ディレクティブのクラス名、oob.ts:326〜329）だけです。テンプレートの中の位置なら省き、makeTemplateDiagnostic がテンプレートのファイルを選びます。oob.ts:261 はこの決まりに合っておらず、外部テンプレートで .ts の別の場所を指します。

**Q. track で使ってよい名前の一覧はどう作りますか。**

oob.ts:406 で `block.item` と、文脈の変数のうち値が `$index` のものを並べます。別名を付けた `$index` も入り、`$count` などは入りません。

**Q. 「知らない要素」は OOB の診断ですか。**

いいえ。NG8001 は `RegistryDomSchemaChecker`（typecheck/src/dom.ts）が記録します。記録した診断は OOB と一緒に shim の `genesisDiagnostics` に並ぶので（context.ts:555〜558）、見た目は同じ列に出ます。

## 読み終えて

- OOB の各メソッドは「mapping を取る → 文を組む → 下線の範囲を決める → makeTemplateDiagnostic」の同じ形で、違いは文と範囲だけです。
- 下線は 5 通り（名前の絶対位置・開始タグ全体・タグの名前だけ・key・sourceSpan そのまま）で、デモの「下線」の欄で確かめられます。
- 関連情報は 2 つのメソッドだけで、テンプレートの位置には sourceFile を付けないのが決まりです。oob.ts:261 はその決まりから外れています。
- 22.2.7 の公開物では、エラーの文末のリンクが版にかかわらず next.angular.dev になります。

---

← 前: [テンプレートの中を記号に直す：SymbolBuilder と api/symbols.ts](04-tcx-symbols.md)  
次: [TCB をどこに書くか：TypeCheckContext・shim・Environment](06-tcx-context.md) →
