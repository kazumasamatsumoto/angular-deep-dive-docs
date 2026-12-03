[目次](../README.md) › [コードを書き出す側の読み残し：translator・import の管理・JIT 向けの変換を行で埋める](README.md) › 第 1 回 / 全 12 回

# 出力 AST を TypeScript に直す（1）：ExpressionTranslatorVisitor と文

> translator/src/translator.ts の前半：TranslatorOptions と Context、ExpressionTranslatorVisitor の作り、変数・関数の宣言・式文・return・if の文の直し方、名前の読み出しと関数の呼び出し、安全なアクセス（?.）の判定、ソースマップの範囲の付け方。

angular/angular · 読了 約 12 分 · 発展 · [サイトで読む（デモが動きます）](https://angular-deep-dive-cyan.vercel.app/chapter/trx-translator-statements)

---

この章で分かること：Angular のコンパイラが作った出力 AST（`o.Statement`・`o.Expression`。言語に依らないコードの木）を、ngtsc が TypeScript の節点に直すときの**文**の側の手順です。変数・関数の宣言、式文、`return`、`if` がそれぞれどのメソッドに渡り、`const`・`let`・`var` の選び方、型の注釈、コメント、ソースマップの範囲（出力の字が元のどこから来たかの印）がどこで付くかを行で追います。

読む対象は translator/src/translator.ts の前半と終わりの小道具、context.ts です。`translateExpression` の入口と `visitIfStmt`・`visitInvokeFunctionExpr` は [compiler-reify-emit](../compiler/16-compiler-reify-emit.md) の 9 節で読みました。そこで「1 ノードずつ `ts.factory` に置き換えるだけ」とした中身を、ここでは残りの行で埋めます。

1. **1. 出力 AST を直す（1）文**（この章）
2. [2. 出力 AST を直す（2）式](02-trx-translator-expressions.md)
3. [3. AstFactory の約束](03-trx-ast-factory.md)
4. [4. TypeScriptAstFactory](04-trx-typescript-factory.md)
5. [5. 型の翻訳](05-trx-type-translator.md)
6. [6. ImportManager](06-trx-import-manager.md)
7. [7. import の使い回しと変換](07-trx-import-reuse.md)
8. [8. Ivy の変換の読み残し](08-trx-ivy-transform-rest.md)
9. [9. signal の debugName](09-trx-signal-debug-name.md)
10. [10. JIT 向けのデコレーターの書き下し](10-trx-jit-downlevel.md)
11. [11. signal の input などの JIT 変換](11-trx-jit-initializer.md)
12. [12. spec と issue](12-trx-tests-issues.md)

> [!NOTE]
> **ポイント**
>
> 引用は 8576f161ae4（22.2.0-next.7）、7 節のデモの記録は npm の @angular/compiler-cli 22.2.7 です。この章の範囲で 2 つは 1 点だけ違います。22.2.7 には 08bf93286d0（2026-09-17、「output function return types in linker」の 22.2.x への取り込み）が入っていて、関数の宣言に戻り値の型を渡します。8576f161ae4 の 120〜129 行目は戻り値の型を渡しません（3 節）。

## 1. 訪問者の作りと、渡す設定

`ExpressionTranslatorVisitor` は訪問者（visitor：木の節の種類ごとに `visitXxx` を呼び分ける仕組み）です。出力 AST の各節は `visitStatement(visitor, context)` で自分の種類のメソッドを呼び返します。

📄 `angular/packages/compiler-cli/src/ngtsc/translator/src/translator.ts` L76–101 （▶ の行: 79–82, 85, 93–95, 98–100）

```ts
 76 │ export type RecordWrappedNodeFn<TExpression> = (node: o.WrappedNodeExpr<TExpression>) => void;
 77 │ 
 78 │ export interface TranslatorOptions<TExpression> {
 79 ▶   downlevelTaggedTemplates?: boolean;
 80 ▶   downlevelVariableDeclarations?: boolean;
 81 ▶   recordWrappedNode?: RecordWrappedNodeFn<TExpression>;
 82 ▶   annotateForClosureCompiler?: boolean;
 83 │ }
 84 │ 
 85 ▶ export class ExpressionTranslatorVisitor<TFile, TStatement, TExpression, TType>
 86 │   implements o.ExpressionVisitor, o.StatementVisitor, o.TypeVisitor
 87 │ {
 88 │   private downlevelTaggedTemplates: boolean;
 89 │   private downlevelVariableDeclarations: boolean;
 90 │   private recordWrappedNode: RecordWrappedNodeFn<TExpression>;
 91 │ 
 92 │   constructor(
 93 ▶     private factory: AstFactory<TStatement, TExpression, TType>,
 94 ▶     private imports: ImportGenerator<TFile, TExpression>,
 95 ▶     private contextFile: TFile,
 96 │     options: TranslatorOptions<TExpression>,
 97 │   ) {
 98 ▶     this.downlevelTaggedTemplates = options.downlevelTaggedTemplates === true;
 99 ▶     this.downlevelVariableDeclarations = options.downlevelVariableDeclarations === true;
100 ▶     this.recordWrappedNode = options.recordWrappedNode || (() => {});
101 │   }
```

1. **85 行目：型引数が 4 つ**

   `TFile`・`TStatement`・`TExpression`・`TType` は「出力先の木の型」です。ngtsc は `ts.SourceFile`・`ts.Statement`・`ts.Expression`・`ts.TypeNode` を入れ、linker は Babel の型を入れます。訪問者は木の種類を知らず、作る仕事を 93 行目の `factory`（[第 3 回](03-trx-ast-factory.md)）に、import を 94 行目の `imports`（[第 6 回](06-trx-import-manager.md)）に頼みます。
2. **79〜82 行目：4 つの設定**

   79・80 行目はタグ付きテンプレートと変数の宣言を ES5 の形に下げるか、81 行目は `WrappedNodeExpr`（元のソースの TypeScript の節をそのまま包んだもの）を見かけたら知らせる関数、82 行目は pure の印を Closure Compiler の形にするかです。98〜100 行目で、指定が無ければ「下げない・何もしない」にそろえます。ngtsc では、クラスに足す `ɵcmp` などは 81・82 行目だけを渡し（transform.ts:157〜160）、定数プールの文だけが出力の target が ES2015 より前のときに 79・80 行目を真にします（transform.ts:380〜386、[compiler-reify-emit](../compiler/16-compiler-reify-emit.md)で引用）。
3. **95 行目：contextFile**

   「どのファイルに書くか」です。訪問者は自分では使わず、import を頼むとき `requestedFile` として渡すだけです（[第 2 回](02-trx-translator-expressions.md)の `visitExternalExpr`）。

📄 `angular/packages/compiler-cli/src/ngtsc/translator/src/context.ts` L9–24 （▶ の行: 14–15, 17–18, 21–22）

```ts
 9 │ /**
10 │  * The current context of a translator visitor as it traverses the AST tree.
11 │  *
12 │  * It tracks whether we are in the process of outputting a statement or an expression.
13 │  */
14 ▶ export class Context {
15 ▶   constructor(readonly isStatement: boolean) {}
16 │ 
17 ▶   get withExpressionMode(): Context {
18 ▶     return this.isStatement ? new Context(false) : this;
19 │   }
20 │ 
21 ▶   get withStatementMode(): Context {
22 ▶     return !this.isStatement ? new Context(true) : this;
23 │   }
24 │ }
```

2 つ目の引数の `Context` は「いま文を作っているか、式を作っているか」を運ぶ小箱です。17〜19 行目の `withExpressionMode` と 21〜23 行目の `withStatementMode` は、すでにその状態なら自分を返し、違えば新しい箱を作ります。入口の `translateStatement` は `new Context(true)`、`translateExpression` は `new Context(false)` で始めます（typescript\_translator.ts:30・47）。

> [!NOTE]
> **さらに深く**
>
> 8576f161ae4 の compiler-cli で `isStatement` を読む行は、context.ts の 18・22 行目しかありません（grep で確かめました）。以前は `visitWriteVarExpr` などが「式の中の代入なら括弧で包む」ために読んでいましたが、2025-05-26 の b1f3d2eab8e（Kristiyan Kostadinov「replace output AST write nodes」）で 代入が `BinaryOperatorExpr` に置き換わり、読む側が消えました。いまの `Context` は、受け渡されるだけで出力を変えません。デモの「代入の文と、式の中の代入」で、括弧が付かなくても TypeScript の printer が正しい字を出すことを確かめられます。

## 2. 変数の宣言と、型の注釈

📄 `angular/packages/compiler-cli/src/ngtsc/translator/src/translator.ts` L103–118 （▶ の行: 104–108, 110, 112–114, 116）

```ts
103 │   visitDeclareVarStmt(stmt: o.DeclareVarStmt, context: Context): TStatement {
104 ▶     const varType = this.downlevelVariableDeclarations
105 ▶       ? 'var'
106 ▶       : stmt.hasModifier(o.StmtModifier.Final)
107 ▶         ? 'const'
108 ▶         : 'let';
109 │     return this.attachComments(
110 ▶       this.factory.createVariableDeclaration(
111 │         stmt.name,
112 ▶         stmt.value?.visitExpression(this, context.withExpressionMode),
113 ▶         varType,
114 ▶         stmt.type?.visitType(this, context),
115 │       ),
116 ▶       stmt.leadingComments,
117 │     );
118 │   }
```

1. **104〜108 行目：const・let・var を選ぶ**

   `downlevelVariableDeclarations` が真ならいつも `var`、そうでなければ `StmtModifier.Final`（コンパイラが「書き換えない」と印を付けた宣言）なら `const`、無ければ `let` です。デモの「downlevelVariableDeclarations → var」では Final の宣言でも `var` になります。
2. **112 行目：値は式のモードで訳す**

   `stmt.value?.` なので値の無い宣言もでき、`undefined` のまま factory に渡ります（デモ「値なし」の `let later;`）。
3. **114 行目：型の注釈**

   型も同じ訪問者の `visitType` で訳します。型の訪問は次の 2 つの引用です。
4. **116 行目：コメントは最後に**

   宣言の節を作ってから `attachComments`（5 節）で前に付けます。文を作るメソッドはどれもこの形です。

📄 `angular/packages/compiler-cli/src/ngtsc/translator/src/translator.ts` L269–297 （▶ の行: 272, 280, 283–284, 286–287, 289–290, 292–293, 296）

```ts
269 │   visitBuiltinType(ast: o.BuiltinType): TType | null {
270 │     let builtInType: BuiltInType;
271 │ 
272 ▶     switch (ast.name) {
273 │       case o.BuiltinTypeName.Bool:
274 │         builtInType = 'boolean';
275 │         break;
276 │       case o.BuiltinTypeName.String:
277 │         builtInType = 'string';
278 │         break;
279 │       case o.BuiltinTypeName.Dynamic:
280 ▶         builtInType = 'any';
281 │         break;
282 │       case o.BuiltinTypeName.Number:
283 ▶       case o.BuiltinTypeName.Int:
284 ▶         builtInType = 'number';
285 │         break;
286 ▶       case o.BuiltinTypeName.Function:
287 ▶         builtInType = 'function';
288 │         break;
289 ▶       case o.BuiltinTypeName.None:
290 ▶         builtInType = 'never';
291 │         break;
292 ▶       case o.BuiltinTypeName.Inferred:
293 ▶         return null;
294 │     }
295 │ 
296 ▶     return this.factory.createBuiltInType(builtInType);
297 │   }
```

📄 `angular/packages/compiler-cli/src/ngtsc/translator/src/translator.ts` L299–322 （▶ の行: 300, 302–303, 309, 313–315, 320–321）

```ts
299 │   visitExpressionType(ast: o.ExpressionType, context: Context): TType {
300 ▶     return this.factory.createExpressionType(
301 │       ast.value.visitExpression(this, context),
302 ▶       ast.typeParams === null || ast.typeParams.length === 0
303 ▶         ? null
304 │         : ast.typeParams.map((param) => param.visitType(this, context)),
305 │     );
306 │   }
307 │ 
308 │   visitArrayType(ast: o.ArrayType, context: Context): TType {
309 ▶     return this.factory.createArrayType(ast.of.visitType(this, context));
310 │   }
311 │ 
312 │   visitMapType(ast: o.MapType, context: Context): TType {
313 ▶     const valueType =
314 ▶       ast.valueType === null
315 ▶         ? this.factory.createBuiltInType('unknown')
316 │         : ast.valueType.visitType(this, context);
317 │     return this.factory.createMapType(valueType);
318 │   }
319 │ 
320 ▶   visitTransplantedType(type: o.TransplantedType<TType>): TType {
321 ▶     return this.factory.transplantType(type.type);
322 │   }
```

組み込みの型は 272〜294 行目の対応表で `BuiltInType` の文字に直します。`Dynamic` は `any`、`Int` も `number`、`Function` は `function`（TypeScript 版では `Function` の型参照）、`None` は `never` です。292〜293 行目の `Inferred`（「型を書かずに推論させる」）だけは `null` を返し、注釈そのものが付きません（デモ「型は INFERRED」）。302〜304 行目、型引数が空の配列なら `null` にそろえます。313〜315 行目、値の型の無い Map は `unknown` です。この型の道は「JS に書く文の注釈」で、`.d.ts` に書く型は別の訪問者 `TypeTranslatorVisitor`（[第 5 回](05-trx-type-translator.md)）が受け持ちます。

## 3. 関数の宣言・式文・return

📄 `angular/packages/compiler-cli/src/ngtsc/translator/src/translator.ts` L120–147 （▶ の行: 122–125, 133–134, 142–143）

```ts
120 │   visitDeclareFunctionStmt(stmt: o.DeclareFunctionStmt, context: Context): TStatement {
121 │     return this.attachComments(
122 ▶       this.factory.createFunctionDeclaration(
123 ▶         stmt.name,
124 ▶         this.translateParams(stmt.params, context),
125 ▶         this.factory.createBlock(this.visitStatements(stmt.statements, context.withStatementMode)),
126 │       ),
127 │       stmt.leadingComments,
128 │     );
129 │   }
130 │ 
131 │   visitExpressionStmt(stmt: o.ExpressionStatement, context: Context): TStatement {
132 │     return this.attachComments(
133 ▶       this.factory.createExpressionStatement(
134 ▶         stmt.expr.visitExpression(this, context.withStatementMode),
135 │       ),
136 │       stmt.leadingComments,
137 │     );
138 │   }
139 │ 
140 │   visitReturnStmt(stmt: o.ReturnStatement, context: Context): TStatement {
141 │     return this.attachComments(
142 ▶       this.factory.createReturnStatement(
143 ▶         stmt.value.visitExpression(this, context.withExpressionMode),
144 │       ),
145 │       stmt.leadingComments,
146 │     );
147 │   }
```

📄 `angular/packages/compiler-cli/src/ngtsc/translator/src/translator.ts` L634–640 （▶ の行: 635–637）

```ts
634 │   private translateParams(params: o.outputAst.FnParam[], context: Context): Parameter<TType>[] {
635 ▶     return params.map((param) => ({
636 ▶       name: param.name,
637 ▶       type: param.type?.visitType(this, context),
638 │     }));
639 │   }
640 │ }
```

1. **124 行目・634〜639 行目：引数**

   引数は `{name, type}` の組の配列に直します。637 行目の `param.type?.` により、型の無い引数は `undefined` のまま渡り、factory が注釈を省きます。
2. **125 行目：本体はいつもブロック**

   中の文を文のモードで訳し、`createBlock` で包んでから渡します。8576f161ae4 はここまでの 3 つしか渡さず、出力 AST の `stmt.type`（戻り値の型）は捨てられます。22.2.7 の bundle は 4 つ目に `stmt.type?.visitType(this, context) ?? null` を渡すので、デモの「引数の型と戻り値の型」は `): boolean` まで出ます。
3. **134 行目と 143 行目：同じ「式」でもモードが違う**

   式文の中は文のモード、`return` の値は式のモードです。1 節の囲みのとおり、いまはこの違いで出力は変わりません。

`if`（translator.ts:149〜162）は [compiler-reify-emit](../compiler/16-compiler-reify-emit.md) で引いたとおり、条件・本体・`else` の 3 つを渡し、translator.ts:154〜158 で `falseCase` が空なら `null` にします。デモの「else なし」では `else` が出ません。

## 4. 名前の読み出しと、安全なアクセスの判定

📄 `angular/packages/compiler-cli/src/ngtsc/translator/src/translator.ts` L8–19 （▶ の行: 10–16, 18）

```ts
 8 │ import * as o from '@angular/compiler';
 9 │ 
10 ▶ function isSafeAccess(ast: o.Expression): boolean {
11 ▶   if (ast instanceof o.ReadPropExpr) {
12 ▶     return ast.isOptional || isSafeAccess(ast.receiver);
13 ▶   } else if (ast instanceof o.ReadKeyExpr) {
14 ▶     return ast.isOptional || isSafeAccess(ast.receiver);
15 ▶   } else if (ast instanceof o.InvokeFunctionExpr) {
16 ▶     return ast.isOptional || isSafeAccess(ast.fn);
17 │   }
18 ▶   return false;
19 │ }
```

`a?.b.c()` は出力 AST では「`a` の `b`（isOptional）」「その `c`」「その呼び出し」の 3 つの節です。`?.` が付くのは 1 つ目だけですが、**2 つ目と 3 つ目も「?. の連なりの一部」として作らないと意味が変わります**。`isSafeAccess` は受け手を 12・14・16 行目でさかのぼり、どこかに `isOptional` があれば真を返します。呼び出し（translator.ts:176）・プロパティ（[第 2 回](02-trx-translator-expressions.md)の translator.ts:490）・キー（translator.ts:501）は真のとき `createCallChain` などの「連なり」の版を使い、自分の `isOptional` を渡します。

もし普通の `createPropertyAccess` で `.c` をつないだら、TypeScript の factory は前の部分を括弧で包み `(a?.b).c()` を作ります（デモの記録の終わりに、ts.factory を直に呼んで確かめた結果を載せました）。`a` が `null` のとき、前者は `undefined`、後者は `.c` を読みに行って TypeError です。この関数は 2026-04-29 の 2896c93cc10（Matthieu Riegler「Angular expressions with optional chaining returns `undefined`」）で入りました。それまでテンプレートの `?.` は `null` を比べる条件式に書き下されていて、訳す側は連なりを知る必要がありませんでした。

## 5. コメントとソースマップの範囲

📄 `angular/packages/compiler-cli/src/ngtsc/translator/src/translator.ts` L595–616 （▶ の行: 597–598, 605, 612–613）

```ts
595 │   private visitStatements(statements: o.Statement[], context: Context): TStatement[] {
596 │     return statements
597 ▶       .map((stmt) => stmt.visitStatement(this, context))
598 ▶       .filter((stmt) => stmt !== undefined);
599 │   }
600 │ 
601 │   private setSourceMapRange<T extends TExpression | TStatement>(
602 │     ast: T,
603 │     span: o.ParseSourceSpan | null,
604 │   ): T {
605 ▶     return this.factory.setSourceMapRange(ast, createRange(span));
606 │   }
607 │ 
608 │   private attachComments<T extends TStatement | TExpression>(
609 │     node: T,
610 │     leadingComments: o.LeadingComment[] | undefined,
611 │   ): T {
612 ▶     if (leadingComments !== undefined && leadingComments.length > 0) {
613 ▶       this.factory.attachComments(node, leadingComments);
614 │     }
615 │     return node;
616 │   }
```

1. **598 行目：undefined の文を落とす**

   訪問の結果が `undefined` の文は捨てます。いまの 5 種類の文のメソッドはどれも節を返すので、ここで落ちる文はありません（ほかの訪問者を差したときの保険です）。
2. **605 行目：範囲は factory に任せる**

   出力 AST の `ParseSourceSpan`（テンプレートの中の位置）を、下の `createRange` で言語に依らない形にしてから渡します。
3. **612 行目：コメントが無ければ factory を呼ばない**

   コメントの付け方（1 行コメントを行ごとに割る、など）は factory の仕事です（[第 4 回](04-trx-typescript-factory.md)）。

📄 `angular/packages/compiler-cli/src/ngtsc/translator/src/translator.ts` L642–675 （▶ の行: 661–662, 665–667, 669–673）

```ts
642 │ /**
643 │  * Convert a cooked-raw string object into one that can be used by the AST factories.
644 │  */
645 │ function createTemplateElement({
646 │   cooked,
647 │   raw,
648 │   range,
649 │ }: {
650 │   cooked: string;
651 │   raw: string;
652 │   range: o.ParseSourceSpan | null;
653 │ }): TemplateElement {
654 │   return {cooked, raw, range: createRange(range)};
655 │ }
656 │ 
657 │ /**
658 │  * Convert an OutputAST source-span into a range that can be used by the AST factories.
659 │  */
660 │ function createRange(span: o.ParseSourceSpan | null): SourceMapRange | null {
661 ▶   if (span === null) {
662 ▶     return null;
663 │   }
664 │   const {start, end} = span;
665 ▶   const {url, content} = start.file;
666 ▶   if (!url) {
667 ▶     return null;
668 │   }
669 ▶   return {
670 ▶     url,
671 ▶     content,
672 ▶     start: {offset: start.offset, line: start.line, column: start.col},
673 ▶     end: {offset: end.offset, line: end.line, column: end.col},
674 │   };
675 │ }
```

665〜668 行目、元のファイルに `url` が無ければ範囲を捨てます。670 行目でファイルの中身ごと渡すのは、TypeScript 側が「この位置は何行目か」を中身から計算するためです。範囲を付ける訪問のメソッドは決まっていて、名前の読み出し（translator.ts:166）・呼び出し（translator.ts:174）・リテラル・テンプレート・配列とオブジェクトなどの**式**だけです。文のメソッド（translator.ts:103〜162）は `stmt.sourceSpan` を読みません。デモの「位置の付く節点と付かない節点」では、文にも範囲を渡しましたが、木の上で範囲（`map=`）が付いたのは `title` の識別子だけでした。

## 6. デモ：文を切り替えて、直した結果を見る

> **🧪 記録：@angular/compiler-cli 22.2.7 の translateStatement**
>
> 記録のスクリプト rec-ch1.mjs が、@angular/compiler の公開のクラス（`DeclareVarStmt` など）で出力 AST を組み、compiler-cli の bundle から取り出した `translateStatement` に ngtsc と同じ設定の `ImportManager`（名前空間の import を強いる）を渡して直しました。結果を TypeScript の printer で印字し、節の木（種類・字・付いたコメント・ソースマップの範囲）と、足された import を並べています。
>
> 比べるための 1 本（ts.factory の普通のプロパティアクセスで a?.b に .c をつないだもの）：`(a?.b).c()`
>
> ▶ [このデモはサイトで動かせます](https://angular-deep-dive-cyan.vercel.app/chapter/trx-translator-statements)

- 「pure の呼び出し」では、コメントが文ではなく呼び出しの節に付きます（`/*@__PURE__*/ init();`）。Closure の設定では `/** @pureOrBreakMyCode */` です。
- 「1 行・複数行・JSDoc のコメント」では、改行を含む 1 行コメントが 2 つの `//` に割れ、JSDoc は複数行コメントとして付きます。
- 「テンプレート関数の形」の `i0` は、`ExternalExpr` を訳したときに `ImportManager` が作った名前空間の import です（[第 2 回](02-trx-translator-expressions.md)）。

📄 `記録のスクリプト rec-ch1.mjs`

```js
// 第 1 回（trx-translator-statements）の記録。`node rec-ch1.mjs <出力の .data.ts>`
// 出力 AST の文を @angular/compiler の公開のクラスで組み、compiler-cli 22.2.7 の translateStatement で
// TypeScript の節点に直して印字する。import は ngtsc と同じ設定（名前空間 import を強いる）の ImportManager で集める。
import fs from 'node:fs';
import { runTranslate, writeDataTs, VERSION, ts, toViewer } from './lib.mjs';

const SCENES = [
  // 変数の宣言
  { key: 'var-const', group: '変数の宣言', label: 'Final → const',
    code: `return new o.DeclareVarStmt('count', o.literal(0), o.NUMBER_TYPE, o.StmtModifier.Final);` },
  { key: 'var-let', group: '変数の宣言', label: '修飾なし → let',
    code: `return new o.DeclareVarStmt('count', o.literal(0), o.NUMBER_TYPE);` },
  { key: 'var-var', group: '変数の宣言', label: 'downlevelVariableDeclarations → var',
    options: { downlevelVariableDeclarations: true },
    code: `return new o.DeclareVarStmt('count', o.literal(0), o.NUMBER_TYPE, o.StmtModifier.Final);` },
  { key: 'var-noinit', group: '変数の宣言', label: '値なし・型は INFERRED',
    code: `return new o.DeclareVarStmt('later', undefined, o.INFERRED_TYPE);` },
  { key: 'var-dyn', group: '変数の宣言', label: '型 DYNAMIC と FUNCTION',
    code: `return [
  new o.DeclareVarStmt('a', o.NULL_EXPR, o.DYNAMIC_TYPE),
  new o.DeclareVarStmt('f', o.NULL_EXPR, o.FUNCTION_TYPE),
  new o.DeclareVarStmt('n', o.NULL_EXPR, o.NONE_TYPE),
];` },
  // 関数の宣言
  { key: 'fn-params', group: '関数の宣言', label: '引数の型と戻り値の型',
    code: `return new o.DeclareFunctionStmt(
  'isLarge',
  [new o.FnParam('size', o.NUMBER_TYPE), new o.FnParam('unit')],
  [new o.ReturnStatement(o.variable('size').bigger(o.literal(10)))],
  o.BOOL_TYPE,
);` },
  { key: 'fn-template', group: '関数の宣言', label: 'テンプレート関数の形',
    code: `const rf = o.variable('rf');
return new o.DeclareFunctionStmt('App_Template', [new o.FnParam('rf'), new o.FnParam('ctx')], [
  new o.IfStmt(rf.bitwiseAnd(o.literal(1)), [
    o.importExpr(new o.ExternalReference('@angular/core', 'ɵɵtext')).callFn([o.literal(0)]).toStmt(),
  ]),
  new o.IfStmt(rf.bitwiseAnd(o.literal(2)), [
    o.importExpr(new o.ExternalReference('@angular/core', 'ɵɵtextInterpolate'))
      .callFn([o.variable('ctx').prop('title')]).toStmt(),
  ]),
]);` },
  // if と return
  { key: 'if-else', group: 'if と return', label: 'else あり',
    code: `return new o.IfStmt(
  o.variable('ok'),
  [new o.ReturnStatement(o.literal('yes'))],
  [new o.ReturnStatement(o.literal('no'))],
);` },
  { key: 'if-noelse', group: 'if と return', label: 'else なし（falseCase が空）',
    code: `return new o.IfStmt(o.variable('ok'), [new o.ReturnStatement(o.literal(1))], []);` },
  { key: 'return-void', group: 'if と return', label: 'return の値が undefined',
    code: `return new o.ReturnStatement(o.literal(undefined));` },
  // 式文
  { key: 'stmt-call', group: '式文', label: '呼び出し（pure なし）',
    code: `return o.variable('init').callFn([]).toStmt();` },
  { key: 'stmt-pure', group: '式文', label: 'pure の呼び出し（Terser）',
    code: `return o.variable('init').callFn([], null, true).toStmt();` },
  { key: 'stmt-pure-closure', group: '式文', label: 'pure の呼び出し（Closure）',
    options: { annotateForClosureCompiler: true },
    code: `return o.variable('init').callFn([], null, true).toStmt();` },
  { key: 'stmt-assign', group: '式文', label: '代入の文と、式の中の代入',
    code: `return [
  o.variable('x').set(o.literal(1)).toStmt(),
  o.variable('y').set(o.variable('x').set(o.literal(1))).toStmt(),
  o.variable('f').callFn([o.variable('x').set(o.literal(2))]).toStmt(),
];` },
  // コメントとソースマップ
  { key: 'cmt', group: 'コメントと位置', label: '1 行・複数行・JSDoc のコメント',
    code: `return [
  new o.DeclareVarStmt('a', o.literal(1), null, o.StmtModifier.Final, null,
    [o.leadingComment('one line\\nsecond line', false, true)]),
  new o.DeclareVarStmt('b', o.literal(2), null, o.StmtModifier.Final, null,
    [o.leadingComment('block', true, false)]),
  new o.DeclareVarStmt('c', o.literal(3), null, o.StmtModifier.Final, null,
    [o.jsDocComment([{tagName: 'desc', text: 'Greeting'}])]),
];` },
  { key: 'map', group: 'コメントと位置', label: '位置の付く節点と付かない節点',
    code: `const tpl = '<p>{{ title }}</p>';
const s = span(tpl, 6, 11);           // title の位置
return new o.DeclareVarStmt('v', o.variable('title', null, s), null, o.StmtModifier.Final, s);` },
  { key: 'map-nourl', group: 'コメントと位置', label: 'url が空のファイルの位置',
    code: `const tpl = '<p>{{ title }}</p>';
return o.variable('title', null, span(tpl, 6, 11, '')).toStmt();` },
  // 安全なアクセス
  { key: 'safe-chain', group: '安全なアクセス（?.）', label: 'a?.b.c()',
    code: `const ab = new o.ReadPropExpr(o.variable('a'), 'b', null, null, undefined, true);
return ab.prop('c').callFn([]).toStmt();` },
  { key: 'safe-key', group: '安全なアクセス（?.）', label: 'a?.[k].d',
    code: `const ak = new o.ReadKeyExpr(o.variable('a'), o.variable('k'), null, null, undefined, true);
return ak.prop('d').toStmt();` },
  { key: 'safe-call', group: '安全なアクセス（?.）', label: 'fn?.().x',
    code: `const call = new o.InvokeFunctionExpr(o.variable('fn'), [], null, null, false, undefined, true);
return call.prop('x').toStmt();` },
];

const scenes = SCENES.map((s) => ({ ...s, ...runTranslate(s) }));

// 比べるための 1 本：isSafeAccess を通さず、ts.factory の普通のアクセスで a?.b に .c をつないだ場合
const f = ts.factory;
const sfx = ts.createSourceFile('x.ts', '', ts.ScriptTarget.ES2022);
const inner = f.createPropertyAccessChain(f.createIdentifier('a'), f.createToken(ts.SyntaxKind.QuestionDotToken), 'b');
const plain = f.createCallExpression(f.createPropertyAccessExpression(inner, 'c'), undefined, []);
const COMPARE = ts.createPrinter().printNode(ts.EmitHint.Unspecified, plain, sfx);

writeDataTs(process.argv[2], `第 1 回の記録（手元の記録のスクリプト rec-ch1.mjs と共通部分 lib.mjs を @angular/compiler-cli ${VERSION} で走らせた出力）`, {
  SCENES: scenes.map((s) => toViewer(s)),
  COMPARE_PLAIN_ACCESS: COMPARE,
  RECORD_SCRIPT: fs.readFileSync(new URL(import.meta.url), 'utf8'),
  LIB_SCRIPT: fs.readFileSync(new URL('./lib.mjs', import.meta.url), 'utf8'),
});
console.log(scenes.map((s) => `--- ${s.key}\n${s.printed}${s.error ? '\nERR ' + s.error : ''}\n${s.imports.join('\n')}`).join('\n'));
console.log('COMPARE', COMPARE);

```

📄 `共通部分 lib.mjs（第 1〜6 回で使う）`

```
// 「コードを書き出す側の読み残し」第 1〜6 回の記録の共通部分。
// npm の @angular/compiler-cli 22.2.7 の bundle から translator の関数と ImportManager を取り出して呼ぶ。
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';

export const HERE = path.dirname(new URL(import.meta.url).pathname);
export const PKG = path.resolve(HERE, '..', '_pkg');
const req = createRequire(path.join(PKG, 'package.json'));
const load = (id) => import(pathToFileURL(req.resolve(id)).href);
export const { default: ts } = await load('typescript');
export const ng = await load('@angular/compiler');
export const o = { ...ng, ...ng.outputAst };
export const cli = await load('@angular/compiler-cli');
const BUNDLES = path.dirname(req.resolve('@angular/compiler-cli'));
// translator の関数は公開の入口から出ていないので、bundle の chunk を直に読む
function findChunk(re) {
  for (const f of fs.readdirSync(BUNDLES)) {
    if (f.endsWith('.js') && re.test(fs.readFileSync(path.join(BUNDLES, f), 'utf8'))) return path.join(BUNDLES, f);
  }
  throw new Error('chunk not found ' + re);
}
export const T = await import(pathToFileURL(findChunk(/^var ImportManager = class/m)).href);
export const V = await import(pathToFileURL(findChunk(/^var ExpressionTranslatorVisitor = class/m)).href);
export const { translateExpression, translateStatement, translateType, ImportManager, presetImportManagerForceNamespaceImports } = T;
export const VERSION = cli.VERSION.full;

/** 印字（改行 LF、型も残す） */
export const printer = ts.createPrinter({ newLine: ts.NewLineKind.LineFeed, removeComments: false });
export function printNode(node, sf) {
  return printer.printNode(ts.EmitHint.Unspecified, node, sf);
}
export function emptyFile(name = 'demo.ts', text = '') {
  return ts.createSourceFile(name, text, ts.ScriptTarget.ES2022, true, ts.ScriptKind.TS);
}

/** ImportManager の finalize の結果を文字列の一覧にする */
export function importsOf(im, sf) {
  const r = im.finalize();
  const out = [];
  for (const [file, decls] of r.newImports) for (const d of decls) out.push('新しく足す: ' + printNode(d, sf));
  for (const [oldN, newN] of r.updatedImports) out.push('書き換える: ' + printNode(oldN, sf) + ' → ' + printNode(newN, sf));
  for (const d of r.deletedImports) out.push('消す: ' + printNode(d, sf));
  return out;
}

/** 記録に手元のパスを残さない */
export function scrub(value) {
  const s = JSON.stringify(value)
    .split(HERE).join('<work>')
    .replace(/\/private\/tmp\/[^"\s\\]*/g, '<work>')
    .replace(/\/Users\/[^"\s/\\]+/g, '~');
  return JSON.parse(s);
}

/** 名前付きで JSON を .data.ts に書く */
export function writeDataTs(file, header, exportsObj) {
  let text = `// 自動生成 — 手で編集しないこと。\n// ${header}\n\n`;
  for (const [name, value] of Object.entries(exportsObj)) {
    text += `export const ${name} = ${JSON.stringify(scrub(value), null, 2)} as const;\n\n`;
  }
  fs.writeFileSync(file, text);
}

/** ts の節点を「種類（字）」の木の文字列にする */
export function tree(node, sf, depth = 0, out = []) {
  const kind = kindName(node.kind);
  let extra = '';
  if (ts.isIdentifier(node) || ts.isPrivateIdentifier(node)) extra = ' ' + node.text;
  else if (ts.isStringLiteral(node) || ts.isNumericLiteral(node)) extra = ' ' + JSON.stringify(node.text);
  else if (node.kind === ts.SyntaxKind.TemplateHead || node.kind === ts.SyntaxKind.TemplateMiddle || node.kind === ts.SyntaxKind.TemplateTail || node.kind === ts.SyntaxKind.NoSubstitutionTemplateLiteral) extra = ` cooked=${JSON.stringify(node.text)} raw=${JSON.stringify(node.rawText)}`;
  else if (ts.isVariableDeclarationList(node)) extra = ' flags=' + (node.flags & ts.NodeFlags.Const ? 'Const' : node.flags & ts.NodeFlags.Let ? 'Let' : 'None');
  else if (ts.isPrefixUnaryExpression(node)) extra = ' op=' + ts.SyntaxKind[node.operator];
  else if (ts.isBinaryExpression(node)) extra = ' op=' + ts.SyntaxKind[node.operatorToken.kind];
  if (node.flags & ts.NodeFlags.OptionalChain) extra += ' [OptionalChain]';
  const comments = (ts.getSyntheticLeadingComments(node) ?? []).map((c) => `${c.kind === ts.SyntaxKind.MultiLineCommentTrivia ? '/*' : '//'}${c.text}${c.kind === ts.SyntaxKind.MultiLineCommentTrivia ? '*/' : ''}${c.hasTrailingNewLine ? '⏎' : ''}`);
  const smr = ts.getSourceMapRange(node);
  const map = smr && smr !== node && smr.source ? ` map=${path.basename(smr.source.fileName)}[${smr.pos},${smr.end})` : '';
  out.push('  '.repeat(depth) + kind + extra + map + (comments.length ? '  コメント ' + comments.join(' ') : ''));
  ts.forEachChild(node, (c) => { tree(c, sf, depth + 1, out); });
  return out;
}

// SyntaxKind の名前（First・Last で始まる別名を避ける）
const KIND = {};
for (const [name, v] of Object.entries(ts.SyntaxKind)) {
  if (typeof v !== 'number') continue;
  if (KIND[v] === undefined || /^(First|Last)/.test(KIND[v])) KIND[v] = name;
}
export const kindName = (k) => KIND[k];

/** 作業用のフォルダ（node_modules は共用の _pkg を指す） */
export function makeDir() {
  const dir = fs.mkdtempSync(path.join(HERE, 'tmp-'));
  fs.symlinkSync(path.join(PKG, 'node_modules'), path.join(dir, 'node_modules'), 'dir');
  return dir;
}

/**
 * NgtscProgram を作って emit し、書き出された .js・.d.ts を返す。
 * files は { 'a.ts': text }。ngOptions は tsconfig の angularCompilerOptions に当たるもの。
 */
export function emitProject(files, ngOptions = {}, tsExtra = {}) {
  const dir = makeDir();
  try {
    for (const [name, text] of Object.entries(files)) {
      fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
      fs.writeFileSync(path.join(dir, name), text);
    }
    const options = {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.ES2022,
      moduleResolution: ts.ModuleResolutionKind.Bundler,
      experimentalDecorators: true,
      strict: true,
      skipLibCheck: true,
      declaration: true,
      rootDir: dir,
      outDir: path.join(dir, 'out'),
      strictTemplates: true,
      ...tsExtra,
      ...ngOptions,
    };
    const host = ts.createCompilerHost(options);
    const out = {};
    host.writeFile = (fileName, text) => { out[path.relative(path.join(dir, 'out'), fileName)] = text; };
    const roots = Object.keys(files).filter((f) => f.endsWith('.ts')).map((f) => path.join(dir, f));
    const ngp = new cli.NgtscProgram(roots, options, host);
    const diags = [...ngp.getTsSyntacticDiagnostics(), ...ngp.getTsSemanticDiagnostics(), ...ngp.getNgStructuralDiagnostics(), ...ngp.getNgSemanticDiagnostics()];
    let emitError = null;
    try {
      ngp.emit({ emitCallback: undefined });
    } catch (e) {
      emitError = String(e && e.message ? e.message : e).split('\n')[0];
    }
    const fmt = (d) => {
      const raw = String(d.code);
      const code = raw.startsWith('-99') ? 'NG' + raw.slice(3) : 'TS' + raw;
      let where = '';
      if (d.file && d.start !== undefined) {
        const { line, character } = d.file.getLineAndCharacterOfPosition(d.start);
        where = `${path.basename(d.file.fileName)}:${line + 1}:${character + 1} `;
      }
      return `${code} ${where}${ts.flattenDiagnosticMessageText(d.messageText, '\n')}`;
    };
    return { out, diagnostics: diags.map(fmt), emitError };
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

/** テンプレートの文字列の中の範囲（ParseSourceSpan）を作る。url を空にすると範囲は捨てられる */
export function span(text, start, end, url = 'demo.html') {
  const file = new o.ParseSourceFile(text, url);
  const loc = (off) => {
    const before = text.slice(0, off);
    const line = before.split('\n').length - 1;
    const col = off - (before.lastIndexOf('\n') + 1);
    return new o.ParseLocation(file, off, line, col);
  };
  return new o.ParseSourceSpan(loc(start), loc(end));
}

/**
 * 場面（出力 AST を作るコードの文字列）を評価して、translateStatement / translateExpression で直す。
 * 結果は印字・節点の木・足された import・投げられた例外。
 */
export function runTranslate(scene) {
  const sf = emptyFile(scene.file ?? 'demo.ts', scene.fileText ?? '');
  const im = new ImportManager({ ...presetImportManagerForceNamespaceImports, ...(scene.imConfig ?? {}) });
  const options = scene.options ?? {};
  const res = { printed: '', tree: '', imports: [], error: null };
  try {
    const built = new Function('o', 'span', scene.code)(o, span);
    const items = Array.isArray(built) ? built : [built];
    const nodes = items.map((x) =>
      typeof x.visitStatement === 'function' ? translateStatement(sf, x, im, options) : translateExpression(sf, x, im, options),
    );
    res.printed = nodes.map((n) => printNode(n, sf)).join('\n');
    if (scene.showTree !== false) res.tree = nodes.map((n) => tree(n, sf).join('\n')).join('\n\n');
    res.imports = importsOf(im, sf);
  } catch (e) {
    res.error = `${e.constructor.name}: ${e.message.split('\n')[0]}`;
  }
  return res;
}

/** translator の場面を、ページの再生部品の形（group・key・label・blocks）にする */
export function toViewer(s, resultTitle = 'TypeScript に直した結果（印字）') {
  const blocks = [{ title: '出力 AST を組むコード', text: s.code }];
  if (s.error) blocks.push({ title: '投げられた例外', text: s.error });
  else blocks.push({ title: resultTitle, text: s.printed });
  if (s.tree) blocks.push({ title: '節点の木（種類・字・コメント・ソースマップの範囲）', text: s.tree });
  if (s.imports && s.imports.length) blocks.push({ title: 'ImportManager の finalize の結果', text: s.imports.join('\n') });
  const out = { group: s.group, key: s.key, label: s.label, blocks };
  if (s.options && Object.keys(s.options).length) out.note = 'TranslatorOptions: ' + JSON.stringify(s.options);
  return out;
}

```

## 7. 入れた・直したコミット

| コミット | 日付 | この章の行に起きたこと |
| --- | --- | --- |
| 4c615f7de7d | 2018-09-21 | Alex Rickabaugh が式と文の訳を独立した target に分けた（ivy の初期）。`Context` の `isStatement` もここから。 |
| 297b123151e | 2020-09-09 | Pete Bacon Darwin が訪問者を `AstFactory` と `ImportGenerator` の型引数を持つ汎用の形にした（linker の Babel と共有するため）。`downlevelVariableDeclarations` もこのとき。 |
| b1f3d2eab8e | 2025-05-26 | 代入を `BinaryOperatorExpr` にし、`isStatement` を読む行が消えた（1 節）。 |
| 2896c93cc10 | 2026-04-29 | `isSafeAccess` と連なりの版の呼び出し（4 節）。 |
| 08bf93286d0 | 2026-09-17 | 22.2.x に入った「関数の戻り値の型を出す」（main では d7dd34fd6a9）。8576f161ae4 には無い（3 節）。 |

## テストと直し方

- 訪問者そのものを単独で確かめる spec は ngtsc の中にありません。linker の `linker/test/file_linker/translator_spec.ts` の `describe('Translator')`（:17）に、`it('should generate expression specific output')`（:31）と `it('should generate statement specific output')`（:40）の 2 つがあるだけです。
- factory の側は `translator/test/typescript_ast_factory_spec.ts` の `describe('createVariableDeclaration()')`（:477、const・let・var・値なし・型つきの 5 つの it）、`describe('createFunctionDeclaration()')`（:175）、`describe('createIfStatement()')`（:236）、`describe('createReturnStatement()')`（:400）、`describe('attachComments()')`（:17）です。
- `isSafeAccess` の連なりは、compliance のテスト（test/compliance/test\_cases/r3\_view\_compiler/safe\_access/）の期待する出力の文字で確かめられています。

📄 `ターミナル（8576f161ae4 の作業木で実行）`

```
git -C ../angular-fix worktree add <作業木> 8576f161ae4
cd <作業木> && pnpm install --frozen-lockfile --offline
pnpm bazel test //packages/compiler-cli/src/ngtsc/translator/test:test \
  --nocache_test_results --test_output=all
```

📄 `出力（抜粋）`

```
==================== Test output for //packages/compiler-cli/src/ngtsc/translator/test:test:
100 specs, 0 failures
//packages/compiler-cli/src/ngtsc/translator/test:test                   PASSED in 0.7s
（typescript_ast_factory_spec.ts と import_manager_spec.ts を合わせた数。2026-12-04 に実行）
```

1. **文のメソッドに範囲を付けるなら**

   translator.ts の `visitDeclareVarStmt` などの返り値を `this.setSourceMapRange(…, stmt.sourceSpan)` で包みます。spec は factory ではなく訪問者を確かめる形が要るので、linker の translator\_spec.ts の形を ngtsc の translator/test に足すことになります。
2. **Context を消すなら**

   読む行が無いので、context.ts と各メソッドの `withXxxMode` を外しても出力は変わりません。ただし linker（linker/src/file\_linker/translator.ts:39・58）と ngtsc の入口がどちらも `new Context(…)` を渡しているので、両方の呼び出しを同時に直します。

## 聞かれそうな質問

**Q. 出力の宣言が const になるか let になるかは、何で決まりますか。**

出力 AST の宣言に `StmtModifier.Final` があれば `const`、無ければ `let` です。`downlevelVariableDeclarations` が真ならいつも `var` です（translator.ts:104〜108）。

**Q. Context の isStatement は何に使われていますか。**

8576f161ae4 では読む行がありません。代入の節が式の中で括弧を付けるために使っていましたが、b1f3d2eab8e で代入の節ごと消えました（context.ts:17〜23）。

**Q. a?.b.c() の .c が普通のプロパティアクセスにならないのはなぜですか。**

`isSafeAccess` が受け手をさかのぼり、連なりのどこかに `?.` があれば連なりの版の factory を呼ぶからです（translator.ts:10〜19・176）。普通のアクセスだと TypeScript は `(a?.b).c()` と括弧で切ります。

**Q. 型が書かれない変数宣言は、どういうときに出ますか。**

出力 AST の型が無いとき（114 行目の `?.`）と、型が `INFERRED_TYPE` のとき（292〜293 行目で `null`）です。

**Q. テンプレートのどこから来たかの情報（ソースマップ）は、文にも付きますか。**

付きません。範囲を付けるのは名前・呼び出し・リテラルなどの式のメソッドだけで、元のファイルに url が無いときは `createRange` が捨てます（translator.ts:660〜668）。

## 読み終えて

- 訪問者は木を作らず、作る仕事を factory に、import を ImportGenerator に頼む。だから ngtsc と linker が同じクラスを使える。
- 文の 5 種類（変数・関数・式文・return・if）は、子を訳してから factory を 1 回呼び、最後にコメントを付ける同じ形。
- Context は運ばれているが、いまは出力を変えない。
- ?. の連なりは isSafeAccess で受け手をさかのぼって判定する。ソースマップの範囲は式にだけ付く。

---

← 前: [spec と issue を読む：TemplateTypeChecker と拡張診断を固めているもの](../tcx/12-tcx-tests-issues.md)  
次: [出力 AST を TypeScript に直す（2）：外部参照・演算子・関数・リテラル](02-trx-translator-expressions.md) →
