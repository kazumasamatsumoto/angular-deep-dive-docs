[目次](../README.md) › [デコレーターの解析の読み残し：@Component・@Directive・@NgModule・@Injectable の handler を行で埋める](README.md) › 第 4 回 / 全 12 回

# @Directive の共通の解析（1）：host・@HostBinding・@HostListener・hostDirectives

> directive/src/shared.ts の extractHostBindings とその周り：host オブジェクトの評価と型チェックのための位置の記録、@HostBinding・@HostListener の引数の検査と同じキーの上書き（同じイベントが黙って 1 つになる）、壊れた host の式の診断の位置、hostDirectives の読み取りとローカルのコンパイルでの制限。

angular/angular · 読了 約 13 分 · 発展 · [サイトで読む（デモが動きます）](https://angular-deep-dive-cyan.vercel.app/chapter/anx-directive-shared-host)

---

この章では、`@Directive` と `@Component` が共通に通る `extractDirectiveMetadata`（directive/src/shared.ts）のうち、要素そのもの（host）に関わる部分を読みます。デコレーターの `host: {...}`・メンバーの `@HostBinding`・`@HostListener` が 1 つの `ParsedHostBindings` にまとまる行、型チェックのために元の位置を残す行、`hostDirectives` の読み取りを、本物の ngtsc の記録と並べて確かめます。同じイベントを 2 か所に書くと黙って 1 つになる、という動きも記録で確かめます。

読む対象は `packages/compiler-cli/src/ngtsc/annotations/directive/src/shared.ts`（2292 行）の `extractHostBindings`・`evaluateHostExpressionBindings` の前後・`extractHostDirectives` とその補助です。`extractDirectiveMetadata` の全体の流れ（selector・exportAs・providers・構造ディレクティブの判定・R3DirectiveMetadata の組み立て）は[@Directive の handler の章](../ngtsc/09-ngtsc-directive-handler.md)の 3 節で読みました。hostDirectives の検査と実行時は[host directives の章](../standalone/10-standalone-host-directives.md)、host の束縛の型チェックは[要素と DOM の型チェックの章](../typecheck/08-typecheck-elements-dom.md)です。

1. [1. @Component を読む](01-anx-component-analyze.md)
2. [2. コンポーネントを解決して書き出す](02-anx-component-resolve.md)
3. [3. templateUrl と styleUrls を読む](03-anx-component-resources.md)
4. **4. @Directive の共通の解析（1）**（この章）
5. [5. @Directive の共通の解析（2）](05-anx-directive-shared-io.md)
6. [6. 関数で書く API を見つける](06-anx-signal-apis.md)
7. [7. DirectiveDecoratorHandler の残り](07-anx-directive-handler-rest.md)
8. [8. @NgModule を読む](08-anx-ngmodule-analyze.md)
9. [9. NgModule を解決して書き出す](09-anx-ngmodule-resolve.md)
10. [10. @Injectable と @Pipe と @Service](10-anx-injectable-pipe.md)
11. [11. handler が共有する道具と診断](11-anx-common-tools.md)
12. [12. spec と issue](12-anx-tests-issues.md)

## 1. host オブジェクトを読む

`extractDirectiveMetadata` の 311〜318 行目（[@Directive の handler の章](../ngtsc/09-ngtsc-directive-handler.md)で引用）が、デコレーターの Map（`directive`）と、デコレーターの付いた static でないメンバー（`decoratedElements`）を渡して呼ぶ関数です。

📄 `angular/packages/compiler-cli/src/ngtsc/annotations/directive/src/shared.ts` L608–635 （▶ の行: 617, 619–621, 623, 625–628, 634）

```ts
608 │ function extractHostBindings(
609 │   members: ClassMember[],
610 │   evaluator: PartialEvaluator,
611 │   coreModule: string | undefined,
612 │   compilationMode: CompilationMode,
613 │   hostBindingNodes: HostBindingNodes,
614 │   metadata?: Map<string, ts.Expression>,
615 │ ): ParsedHostBindings {
616 │   let bindings: ParsedHostBindings;
617 ▶   if (metadata && metadata.has('host')) {
618 │     const hostExpression = metadata.get('host')!;
619 ▶     bindings = evaluateHostExpressionBindings(hostExpression, evaluator);
620 ▶     if (ts.isObjectLiteralExpression(hostExpression)) {
621 ▶       hostBindingNodes.rawNodes.push(hostExpression);
622 │ 
623 ▶       for (const prop of hostExpression.properties) {
624 │         if (ts.isPropertyAssignment(prop)) {
625 ▶           hostBindingNodes.hostObjectLiteralBindings.push({
626 ▶             key: sourceNodeFromTs(prop.name),
627 ▶             value: sourceNodeFromTs(prop.initializer),
628 ▶             sourceSpan: createSourceSpan(prop),
629 │           });
630 │         }
631 │       }
632 │     }
633 │   } else {
634 ▶     bindings = parseHostBindings({});
635 │   }
```

📄 `angular/packages/compiler-cli/src/ngtsc/annotations/directive/src/shared.ts` L2018–2029 （▶ の行: 2022–2024, 2027）

```ts
2018 │ function evaluateHostExpressionBindings(
2019 │   hostExpr: ts.Expression,
2020 │   evaluator: PartialEvaluator,
2021 │ ): ParsedHostBindings {
2022 ▶   const hostMetaMap = evaluator.evaluate(hostExpr);
2023 ▶   if (!(hostMetaMap instanceof Map)) {
2024 ▶     throw createValueHasWrongTypeError(
2025 │       hostExpr,
2026 │       hostMetaMap,
2027 ▶       `Decorator host metadata must be an object`,
2028 │     );
2029 │   }
```

1. **619 行目 → 2022 行目：host の式を評価する**

   オブジェクトのリテラルでなくても（定数・スプレッドで組んだもの）、評価して Map になればよい。2023〜2028 行目、Map にならなければ「Decorator host metadata must be an object」です。値が文字列か評価できない式かの振り分け（2030〜2056 行目）と、@angular/compiler の `parseHostBindings`・`verifyHostBindings` に渡す行は[@Directive の handler の章](../ngtsc/09-ngtsc-directive-handler.md)の 3-4 節で読みました。
2. **620〜632 行目：リテラルのときだけ、元の位置を残す**

   書かれたのがオブジェクトのリテラルなら、そのノードを `rawNodes` に、プロパティごとのキーと値の位置を `hostObjectLiteralBindings` に入れます。これは host の束縛の型チェック（`typeCheckHostBindings`）が「エラーをソースのどこに出すか」を知るためで、出力には使いません。
3. **634 行目：host が無ければ空の表**

   このあとメンバーのデコレーターが、この表に書き足していきます。

`parseHostBindings` は host のキーを 4 つに分けます。`'role'` のような普通のキーは `attributes`（静的な属性）、`'[x]'` は `properties`、`'(x)'` は `listeners`、`'class'` と `'style'` は `specialAttributes` にも入ります。DEMO の「host オブジェクト」で、ɵdir の `hostAttrs: ["role", "button", 1, "base"]`（`1` は「ここからクラス」の印）と `hostBindings` の関数になっています。

📄 `angular/packages/compiler-cli/src/ngtsc/annotations/directive/src/shared.ts` L2080–2104 （▶ の行: 2091–2092, 2094–2096, 2098, 2103）

```ts
2080 │ 
2081 │ /**
2082 │  * Attempts to match a parser error to the host binding expression that caused it.
2083 │  * @param error Error to match.
2084 │  * @param hostExpr Expression declaring the host bindings.
2085 │  */
2086 │ function getHostBindingErrorNode(error: ParseError, hostExpr: ts.Expression): ts.Node {
2087 │   // In the most common case the `host` object is an object literal with string values. We can
2088 │   // confidently match the error to its expression by looking at the string value that the parser
2089 │   // failed to parse and the initializers for each of the properties. If we fail to match, we fall
2090 │   // back to the old behavior where the error is reported on the entire `host` object.
2091 ▶   if (ts.isObjectLiteralExpression(hostExpr)) {
2092 ▶     for (const prop of hostExpr.properties) {
2093 │       if (
2094 ▶         ts.isPropertyAssignment(prop) &&
2095 ▶         ts.isStringLiteralLike(prop.initializer) &&
2096 ▶         error.msg.includes(`[${prop.initializer.text}]`)
2097 │       ) {
2098 ▶         return prop.initializer;
2099 │       }
2100 │     }
2101 │   }
2102 │ 
2103 ▶   return hostExpr;
2104 │ }
```

host の式が壊れていたときに、診断をどこに出すかを選ぶ関数です（2024-11-25 の 4e9244990a7、#58870）。@angular/compiler の誤りの文には `[active +]` のように式が角括弧で入るので、2096 行目でその文字列を値に持つプロパティを探し、見つかればその値の上に出します。見つからなければ 2103 行目で host 全体の上です。値に同じ文字列を持つプロパティが 2 つあれば、先に書いたほうが選ばれます。

## 2. @HostBinding

📄 `angular/packages/compiler-cli/src/ngtsc/annotations/directive/src/shared.ts` L637–673 （▶ の行: 637, 640–642, 645, 650, 653, 664, 668, 672）

```ts
637 ▶   filterToMembersWithDecorator(members, 'HostBinding', coreModule).forEach(
638 │     ({member, decorators}) => {
639 │       decorators.forEach((decorator) => {
640 ▶         let hostPropertyName: string = member.name;
641 ▶         if (decorator.args !== null && decorator.args.length > 0) {
642 ▶           if (decorator.args.length !== 1) {
643 │             throw new FatalDiagnosticError(
644 │               ErrorCode.DECORATOR_ARITY_WRONG,
645 ▶               decorator.node,
646 │               `@HostBinding can have at most one argument, got ${decorator.args.length} argument(s)`,
647 │             );
648 │           }
649 │ 
650 ▶           const resolved = evaluator.evaluate(decorator.args[0]);
651 │ 
652 │           // Specific error for local compilation mode if the argument cannot be resolved
653 ▶           assertLocalCompilationUnresolvedConst(
654 │             compilationMode,
655 │             resolved,
656 │             null,
657 │             "Unresolved identifier found for @HostBinding's argument! Did " +
658 │               'you import this identifier from a file outside of the compilation ' +
659 │               'unit? This is not allowed when Angular compiler runs in local mode. ' +
660 │               'Possible solutions: 1) Move the declaration into a file within ' +
661 │               'the compilation unit, 2) Inline the argument',
662 │           );
663 │ 
664 ▶           if (typeof resolved !== 'string') {
665 │             throw createValueHasWrongTypeError(
666 │               decorator.node,
667 │               resolved,
668 ▶               `@HostBinding's argument must be a string`,
669 │             );
670 │           }
671 │ 
672 ▶           hostPropertyName = resolved;
673 │         }
```

📄 `angular/packages/compiler-cli/src/ngtsc/annotations/directive/src/shared.ts` L675–702 （▶ の行: 675, 678, 680–681, 685, 699）

```ts
675 ▶         if (ts.isDecorator(decorator.node)) {
676 │           const member = decorator.node.parent;
677 │ 
678 ▶           hostBindingNodes.rawNodes.push(decorator.node.expression);
679 │ 
680 ▶           // TODO(crisbeto): this doesn't cover getters which is likely hiding some errors.
681 ▶           if (member && ts.isPropertyDeclaration(member) && member.name) {
682 │             const memberName = sourceNodeFromTs(member.name);
683 │ 
684 │             if (memberName.kind === 'string' || memberName.kind === 'identifier') {
685 ▶               hostBindingNodes.hostBindingDecorators.push({
686 │                 memberName,
687 │                 memberSpan: createSourceSpan(member),
688 │                 arguments: decorator.args === null ? [] : decorator.args.map(sourceNodeFromTs),
689 │                 decoratorSpan: createSourceSpan(decorator.node),
690 │               });
691 │             }
692 │           }
693 │         }
694 │ 
695 │         // Since this is a decorator, we know that the value is a class member. Always access it
696 │         // through `this` so that further down the line it can't be confused for a literal value
697 │         // (e.g. if there's a property called `true`). There is no size penalty, because all
698 │         // values (except literals) are converted to `ctx.propName` eventually.
699 ▶         bindings.properties[hostPropertyName] = getSafePropertyAccessString('this', member.name);
700 │       });
701 │     },
702 │   );
```

1. **637 行目：@angular/core の HostBinding が付いたメンバー**

   `filterToMembersWithDecorator` は、名前ではなく import 元で見分けます（`coreModule` は 196 行目、@angular/core 自身のコンパイルでは `undefined`）。
2. **640〜673 行目：束縛の名前**

   引数が無ければメンバーの名前（`@HostBinding() title` は `title` プロパティ）。2 つ以上なら 642〜648 行目で NG1002（`DECORATOR_ARITY_WRONG`）、評価して文字列でなければ 664〜670 行目でエラーです。
3. **675〜693 行目：型チェックのための位置**

   681 行目、メンバーがプロパティの宣言のときだけ `hostBindingDecorators` に入ります。680 行目の TODO のとおり、getter（`@HostBinding() get active()`）は入らず、その束縛の型の誤りは見落とされることがあります。
4. **699 行目：host の表に書き足す**

   値は `this.名前` の文字列です（696〜698 行目のコメント：`true` という名前のプロパティを真偽値と取り違えないため）。同じキー（例えば `class.on`）が host オブジェクトにもあれば、ここで上書きされます。

## 3. @HostListener と、同じイベントの上書き

📄 `angular/packages/compiler-cli/src/ngtsc/annotations/directive/src/shared.ts` L704–731 （▶ の行: 704, 707–708, 710–711, 714, 718）

```ts
704 ▶   filterToMembersWithDecorator(members, 'HostListener', coreModule).forEach(
705 │     ({member, decorators}) => {
706 │       decorators.forEach((decorator) => {
707 ▶         let eventName: string = member.name;
708 ▶         let args: string[] = [];
709 │         if (decorator.args !== null && decorator.args.length > 0) {
710 ▶           if (decorator.args.length > 2) {
711 ▶             throw new FatalDiagnosticError(
712 │               ErrorCode.DECORATOR_ARITY_WRONG,
713 │               decorator.args[2],
714 ▶               `@HostListener can have at most two arguments`,
715 │             );
716 │           }
717 │ 
718 ▶           const resolved = evaluator.evaluate(decorator.args[0]);
719 │ 
720 │           // Specific error for local compilation mode if the event name cannot be resolved
721 │           assertLocalCompilationUnresolvedConst(
722 │             compilationMode,
723 │             resolved,
724 │             null,
725 │             "Unresolved identifier found for @HostListener's event name " +
726 │               'argument! Did you import this identifier from a file outside of ' +
727 │               'the compilation unit? This is not allowed when Angular compiler ' +
728 │               'runs in local mode. Possible solutions: 1) Move the declaration ' +
729 │               'into a file within the compilation unit, 2) Inline the argument',
730 │           );
731 │ 
```

📄 `angular/packages/compiler-cli/src/ngtsc/annotations/directive/src/shared.ts` L732–755 （▶ の行: 732, 736, 740, 742, 744–745, 749, 752）

```ts
732 ▶           if (typeof resolved !== 'string') {
733 │             throw createValueHasWrongTypeError(
734 │               decorator.args[0],
735 │               resolved,
736 ▶               `@HostListener's event name argument must be a string`,
737 │             );
738 │           }
739 │ 
740 ▶           eventName = resolved;
741 │ 
742 ▶           if (decorator.args.length === 2) {
743 │             const expression = decorator.args[1];
744 ▶             const resolvedArgs = evaluator.evaluate(decorator.args[1]);
745 ▶             if (!isStringArrayOrDie(resolvedArgs, '@HostListener.args', expression)) {
746 │               throw createValueHasWrongTypeError(
747 │                 decorator.args[1],
748 │                 resolvedArgs,
749 ▶                 `@HostListener's second argument must be a string array`,
750 │               );
751 │             }
752 ▶             args = resolvedArgs;
753 │           }
754 │         }
755 │ 
```

📄 `angular/packages/compiler-cli/src/ngtsc/annotations/directive/src/shared.ts` L1091–1106 （▶ の行: 1092–1093, 1096–1098, 1101, 1105）

```ts
1091 │ function isStringArrayOrDie(value: any, name: string, node: ts.Expression): value is string[] {
1092 ▶   if (!Array.isArray(value)) {
1093 ▶     return false;
1094 │   }
1095 │ 
1096 ▶   for (let i = 0; i < value.length; i++) {
1097 ▶     if (typeof value[i] !== 'string') {
1098 ▶       throw createValueHasWrongTypeError(
1099 │         node,
1100 │         value[i],
1101 ▶         `Failed to resolve ${name} at position ${i} to a string`,
1102 │       );
1103 │     }
1104 │   }
1105 ▶   return true;
1106 │ }
```

707 行目、イベントの名前の既定はメソッドの名前です（`@HostListener() click()` は click）。引数は 3 つ以上で 710〜716 行目のエラー、第 1 引数が文字列でなければ 732〜738 行目のエラーです。第 2 引数（ハンドラに渡す式の配列）は 745 行目の `isStringArrayOrDie` を通ります。この関数は名前のとおり 2 通りの失敗があり、配列でなければ `false` を返して呼び出し側（746〜750 行目）が「must be a string array」を出し、配列の中に文字列でない要素があれば 1098〜1102 行目で自分で「at position i」のエラーを投げます。

📄 `angular/packages/compiler-cli/src/ngtsc/annotations/directive/src/shared.ts` L756–783 （▶ の行: 756, 760–761, 767–768, 770, 775）

```ts
756 ▶         if (ts.isDecorator(decorator.node)) {
757 │           const member = decorator.node.parent;
758 │           hostBindingNodes.rawNodes.push(decorator.node.expression);
759 │ 
760 ▶           if (member && ts.isMethodDeclaration(member) && member.name) {
761 ▶             const memberName = sourceNodeFromTs(member.name);
762 │ 
763 │             if (memberName.kind === 'string' || memberName.kind === 'identifier') {
764 │               let eventName: SourceNode | null = null;
765 │               let args: SourceNode[] | undefined;
766 │ 
767 ▶               if (decorator.args !== null && decorator.args.length > 0) {
768 ▶                 eventName = sourceNodeFromTs(decorator.args[0]);
769 │                 args =
770 ▶                   decorator.args.length > 1 && ts.isArrayLiteralExpression(decorator.args[1])
771 │                     ? decorator.args[1].elements.map(sourceNodeFromTs)
772 │                     : [];
773 │               }
774 │ 
775 ▶               hostBindingNodes.hostListenerDecorators.push({
776 │                 eventName,
777 │                 memberName,
778 │                 memberSpan: createSourceSpan(member),
779 │                 arguments: args ?? [],
780 │                 decoratorSpan: createSourceSpan(decorator.node),
781 │               });
782 │             }
783 │           }
```

📄 `angular/packages/compiler-cli/src/ngtsc/annotations/directive/src/shared.ts` L780–789 （▶ の行: 786）

```ts
780 │                 decoratorSpan: createSourceSpan(decorator.node),
781 │               });
782 │             }
783 │           }
784 │         }
785 │ 
786 ▶         bindings.listeners[eventName] = `${member.name}(${args.join(',')})`;
787 │       });
788 │     },
789 │   );
```

760 行目、型チェックのための位置はメソッドの宣言のときだけ残します。786 行目が host の表への書き込みで、`listeners` は**イベントの名前をキーにした 1 つのオブジェクト**です。同じイベントに 2 つ目の `@HostListener` があると、前の値を黙って上書きします。host オブジェクトの `'(click)'` も、634 行目までにこの表に入っているので同じく上書きされます。

> [!WARNING]
> **ハマりどころ**
>
> DEMO の「同じイベントを 2 か所で」は、host に `'(click)': 'fromHost()'`、メソッドに `@HostListener('click') first()` と `@HostListener('click') second()` を書いた記録です。診断は 0 件で、ɵdir の hostBindings には `ctx.second()` の 1 つだけが残り、`fromHost()` と `first()` は呼ばれません。
>
> 同じ動きは 2018 年の issue #26729「Multiple Methods with Same HostListener」で報告され、2021 年に「対応するか、コンパイル時にエラーか警告を出すべき」というコメントが付いたあと、2026-01-08 に「推奨の書き方（host オブジェクト）ではキーの重複を TypeScript が指摘するので」という理由で Not planned として閉じられています。記録のとおり、host オブジェクトと @HostListener を混ぜたとき・@HostListener どうしのときは、TypeScript も ngtsc も何も言いません。spec にも、この上書きを確かめる it は見当たりません（`grep -n "same event\|twice" test/ngtsc/ngtsc_spec.ts`）。

📄 `angular/packages/compiler-cli/src/ngtsc/annotations/directive/src/shared.ts` L793–813 （▶ の行: 796, 798–801, 805, 812）

```ts
793 │ function sourceNodeFromTs(node: ts.Node): SourceNode {
794 │   const sourceSpan = createSourceSpan(node);
795 │ 
796 ▶   if (ts.isStringLiteralLike(node) || ts.isIdentifier(node)) {
797 │     // Offset by one on both sides to skip over the quotes.
798 ▶     if (ts.isStringLiteralLike(node)) {
799 ▶       sourceSpan.fullStart = sourceSpan.fullStart.moveBy(1);
800 ▶       sourceSpan.start = sourceSpan.start.moveBy(1);
801 ▶       sourceSpan.end = sourceSpan.end.moveBy(-1);
802 │     }
803 │ 
804 │     return {
805 ▶       kind: ts.isIdentifier(node) ? 'identifier' : 'string',
806 │       sourceSpan,
807 │       source: node.getText(),
808 │       text: node.text,
809 │     };
810 │   }
811 │ 
812 ▶   return {kind: 'unspecified', sourceSpan};
813 │ }
```

位置の記録に使う `sourceNodeFromTs` です。文字列のリテラルなら 799〜801 行目で前後の引用符の分だけ範囲を縮めるので、型チェックの誤りは `'click'` の中の `click` の上に出ます。識別子と文字列以外は 812 行目で「位置だけ」です。この形（TypeScript の node を持たない `SourceNode`）は 2026-03-23 の 63ac1bd2fdb で、host の要素を作る処理を TypeScript から切り離したときに入りました。

## 4. hostDirectives

📄 `angular/packages/compiler-cli/src/ngtsc/annotations/directive/src/shared.ts` L2106–2126 （▶ の行: 2110, 2118–2119, 2123）

```ts
2106 │ /**
2107 │  * Extracts and prepares the host directives metadata from an array literal expression.
2108 │  * @param rawHostDirectives Expression that defined the `hostDirectives`.
2109 │  */
2110 ▶ function extractHostDirectives(
2111 │   rawHostDirectives: ts.Expression,
2112 │   evaluator: PartialEvaluator,
2113 │   reflector: ReflectionHost,
2114 │   compilationMode: CompilationMode,
2115 │   forwardRefResolver: ForeignFunctionResolver,
2116 │   emitDeclarationOnly: boolean,
2117 │ ): HostDirectiveMeta[] {
2118 ▶   const resolved = evaluator.evaluate(rawHostDirectives, forwardRefResolver);
2119 ▶   if (!Array.isArray(resolved)) {
2120 │     throw createValueHasWrongTypeError(
2121 │       rawHostDirectives,
2122 │       resolved,
2123 ▶       'hostDirectives must be an array',
2124 │     );
2125 │   }
2126 │ 
```

2118 行目、`forwardRef` を解く resolver を付けて評価します。配列でなければ 2119〜2125 行目のエラーです。そのあと要素ごとに、全体を見るコンパイルでは「Reference か」「クラスか」を調べます（2127〜2147 行目、[host directives の章](../standalone/10-standalone-host-directives.md)で引用）。DEMO の「hostDirectives に関数」は 2140〜2146 行目の「Host directive reference must be a class」（NG1010）です。

📄 `angular/packages/compiler-cli/src/ngtsc/annotations/directive/src/shared.ts` L2148–2170 （▶ の行: 2151, 2157–2159, 2161, 2165, 2167, 2170）

```ts
2148 │ 
2149 │     let directive: Reference<ClassDeclaration> | Expression | ExternalReference;
2150 │     let nameForErrors = (fieldName: string) => '@Directive.hostDirectives';
2151 ▶     if (compilationMode === CompilationMode.LOCAL && hostReference instanceof DynamicValue) {
2152 │       // At the moment in local compilation we only support simple array for host directives, i.e.,
2153 │       // an array consisting of the directive identifiers. We don't support forward refs or other
2154 │       // expressions applied on externally imported directives. The main reason is simplicity, and
2155 │       // that almost nobody wants to use host directives this way (e.g., what would be the point of
2156 │       // forward ref for imported symbols?!)
2157 ▶       if (
2158 ▶         !ts.isIdentifier(hostReference.node) &&
2159 ▶         !ts.isPropertyAccessExpression(hostReference.node)
2160 │       ) {
2161 ▶         const compilationModeName = emitDeclarationOnly
2162 │           ? 'experimental declaration-only emission'
2163 │           : 'local compilation';
2164 │         throw new FatalDiagnosticError(
2165 ▶           ErrorCode.LOCAL_COMPILATION_UNSUPPORTED_EXPRESSION,
2166 │           hostReference.node,
2167 ▶           `In ${compilationModeName} mode, host directive cannot be an expression. Use an identifier instead`,
2168 │         );
2169 │       }
2170 ▶       directive = new WrappedNodeExpr(hostReference.node);
```

ローカルのコンパイルでは、ほかのファイルから import したディレクティブは評価できず `DynamicValue` になります。その場合は 2157〜2169 行目で「識別子か `a.b` の形」だけを許し、2170 行目で式のまま出力に埋めます。`forwardRef(() => X)` のような式は NG のエラーです（2152〜2156 行目のコメント：外から import したものに forwardRef を使う意味がほぼ無いので、単純さを選んだ）。2161〜2163 行目、宣言だけを出す設定（`emitDeclarationOnly`）でも同じ道を通るので、文の中のモードの名前を変えています。

📄 `angular/packages/compiler-cli/src/ngtsc/annotations/directive/src/shared.ts` L2184–2200 （▶ の行: 2184–2185, 2187, 2190, 2193, 2198）

```ts
2184 ▶       inputs: parseHostDirectivesMapping(
2185 ▶         'inputs',
2186 │         value,
2187 ▶         nameForErrors('input'),
2188 │         rawHostDirectives,
2189 │       ),
2190 ▶       outputs: parseHostDirectivesMapping(
2191 │         'outputs',
2192 │         value,
2193 ▶         nameForErrors('output'),
2194 │         rawHostDirectives,
2195 │       ),
2196 │     };
2197 │ 
2198 ▶     return meta;
2199 │   });
2200 │ }
```

📄 `angular/packages/compiler-cli/src/ngtsc/annotations/directive/src/shared.ts` L2202–2224 （▶ の行: 2215–2216, 2218–2219, 2223）

```ts
2202 │ /**
2203 │  * Parses the expression that defines the `inputs` or `outputs` of a host directive.
2204 │  * @param field Name of the field that is being parsed.
2205 │  * @param resolvedValue Evaluated value of the expression that defined the field.
2206 │  * @param classReference Reference to the host directive class.
2207 │  * @param sourceExpression Expression that the host directive is referenced in.
2208 │  */
2209 │ function parseHostDirectivesMapping(
2210 │   field: 'inputs' | 'outputs',
2211 │   resolvedValue: ResolvedValue,
2212 │   nameForErrors: string,
2213 │   sourceExpression: ts.Expression,
2214 │ ): {[bindingPropertyName: string]: string} | null {
2215 ▶   if (resolvedValue instanceof Map && resolvedValue.has(field)) {
2216 ▶     const rawInputs = resolvedValue.get(field);
2217 │ 
2218 ▶     if (isStringArrayOrDie(rawInputs, nameForErrors, sourceExpression)) {
2219 ▶       return parseMappingStringArray(rawInputs);
2220 │     }
2221 │   }
2222 │ 
2223 ▶   return null;
2224 │ }
```

`inputs` と `outputs` は `{directive: X, inputs: ['text: tip']}` の形のときだけ読みます（2215 行目、要素がクラスそのものなら Map でないので `null`）。2218 行目、文字列の配列であることを確かめ、2219 行目の `parseMappingStringArray` が `'text: tip'` を `{text: 'tip'}`（host directive の入力の名前 → 外に見せる名前）にします。DEMO の「hostDirectives と providers」の meta の `"inputs": {"text": "tip"}` と、ɵdir の `ɵɵHostDirectivesFeature([{ directive: Tooltip, inputs: ["text", "tip"] ... }])` です。書いた名前が本当にその host directive の入力かは、ここではなく resolve の `validateHostDirectives` が調べます（[第 2 回](02-anx-component-resolve.md)の 2305〜2316 行目の呼び出し）。

📄 `angular/packages/compiler-cli/src/ngtsc/annotations/directive/src/shared.ts` L2226–2258 （▶ の行: 2233–2234, 2240–2241, 2245–2246, 2254）

```ts
2226 │ /** Converts the parsed host directive information into metadata. */
2227 │ function toHostDirectiveMetadata(
2228 │   hostDirective: HostDirectiveMeta,
2229 │   context: ts.SourceFile,
2230 │   refEmitter: ReferenceEmitter,
2231 │ ): R3HostDirectiveMetadata {
2232 │   let directive: R3Reference;
2233 ▶   if (hostDirective.directive instanceof Reference) {
2234 ▶     directive = toR3Reference(
2235 │       hostDirective.directive.node,
2236 │       hostDirective.directive,
2237 │       context,
2238 │       refEmitter,
2239 │     );
2240 ▶   } else if (hostDirective.directive instanceof ExternalReference) {
2241 ▶     directive = {
2242 │       value: new ExternalExpr(hostDirective.directive),
2243 │       type: new ExternalExpr(hostDirective.directive),
2244 │     };
2245 ▶   } else {
2246 ▶     directive = {
2247 │       value: hostDirective.directive,
2248 │       type: hostDirective.directive,
2249 │     };
2250 │   }
2251 │ 
2252 │   return {
2253 │     directive,
2254 ▶     isForwardReference: hostDirective.isForwardReference,
2255 │     inputs: hostDirective.inputs || null,
2256 │     outputs: hostDirective.outputs || null,
2257 │   };
2258 │ }
```

@angular/compiler に渡す形への変換です。2233〜2239 行目、Reference ならこのファイルから見た import の式を作り（[参照と import の章](../ngtsc/06-ngtsc-references-imports.md)の `refEmitter`）、2245〜2250 行目、ローカルのコンパイルの式はそのまま使います。2254 行目の `isForwardReference` が真だと、出力の hostDirectives の配列が関数で包まれます。

## 5. 残りの小さな部品

📄 `angular/packages/compiler-cli/src/ngtsc/annotations/directive/src/shared.ts` L399–408 （▶ の行: 401, 403–405, 407）

```ts
399 │   }
400 │   let isSignal = false;
401 ▶   if (directive.has('signals')) {
402 │     const expr = directive.get('signals')!;
403 ▶     const resolved = evaluator.evaluate(expr);
404 ▶     if (typeof resolved !== 'boolean') {
405 ▶       throw createValueHasWrongTypeError(expr, resolved, `signals flag must be a boolean`);
406 │     }
407 ▶     isSignal = resolved;
408 │   }
```

`signals: true` の欄です。評価して真偽値でなければ 404〜406 行目のエラーで、結果は R3DirectiveMetadata の `isSignal`（467 行目）に入ります。core の型定義では `@internal` の欄で（core/src/metadata/directives.ts 340〜345 行目）、2026-12-02 の ../angular の ngtsc の中でこれを読むのはこの行だけです。

📄 `angular/packages/compiler-cli/src/ngtsc/annotations/directive/src/shared.ts` L2272–2280 （▶ の行: 2275–2276）

```ts
2272 │ export function extractHostBindingResources(nodes: HostBindingNodes): ReadonlySet<Resource> {
2273 │   const result = new Set<Resource>();
2274 │ 
2275 ▶   for (const node of nodes.rawNodes) {
2276 ▶     result.add({path: null, node});
2277 │   }
2278 │ 
2279 │   return result;
2280 │ }
```

1〜3 節で `rawNodes` に入れた host のノードを、`Resource`（path が `null` のインラインの資源）の集合にします。コンポーネントの `resources.hostBindings`（[第 1 回](01-anx-component-analyze.md)の 1073 行目）になり、言語サービスが「この式はどの資源（テンプレート・スタイル・host）か」を引くのに使います（packages/language-service/src/definitions.ts 441〜442 行目）。

📄 `angular/packages/compiler-cli/src/ngtsc/annotations/directive/src/shared.ts` L473–489 （▶ の行: 474, 476, 480–483, 485–486）

```ts
473 │   return {
474 ▶     jitForced: false,
475 │     decorator: directive,
476 ▶     metadata,
477 │     inputs,
478 │     outputs,
479 │     isStructural,
480 ▶     hostDirectives,
481 ▶     rawHostDirectives,
482 ▶     hostBindingNodes,
483 ▶     diagnostics,
484 │     // Track inputs from class metadata. This is useful for migration efforts.
485 ▶     inputFieldNamesFromMetadataArray: new Set(
486 ▶       Object.values(inputsFromMeta).map((i) => i.classPropertyName),
487 │     ),
488 │   };
489 │ }
```

`extractDirectiveMetadata` の戻り値です。482 行目の `hostBindingNodes` は 1〜3 節で集めた位置の情報、483 行目の `diagnostics` は strictStandalone の誤りなど「止めずに返す」診断です。485〜487 行目の `inputFieldNamesFromMetadataArray` は、デコレーターの `inputs` 配列に書いた入力の名前の集合で、484 行目のコメントのとおり移行の道具（`@Input` を `input()` に書き換える migration）が使います。

### ここまでの呼び出し

- `extractDirectiveMetadata` — directive/src/shared.ts L131
  - `extractHostBindings` — shared.ts L608 — *host・@HostBinding・@HostListener → ParsedHostBindings*
    - `evaluateHostExpressionBindings` — shared.ts L2018 — *評価 → parseHostBindings → verifyHostBindings*
      - `getHostBindingErrorNode` — shared.ts L2086 — *壊れた式の位置*
    - `filterToMembersWithDecorator(..., 'HostBinding' / 'HostListener')` — common/src/util.ts
    - `sourceNodeFromTs` — shared.ts L793 — *型チェックのための位置*
  - `extractHostDirectives` — shared.ts L2110
    - `parseHostDirectivesMapping` — shared.ts L2209
  - `toHostDirectiveMetadata` — shared.ts L2227 — *R3HostDirectiveMetadata*

## 6. DEMO：host の書き方を切り替える

> **🧪 DEMO — host の書き方ごとの ɵdir と meta.host と診断（記録）**
>
> これは記録です。npm の `@angular/compiler-cli` 22.2.7 の `NgtscProgram` で dir.ts を emit しました。「meta」は、学習のために `traitCompiler.recordFor` で `Dir` の analysis を覗き、`extractDirectiveMetadata` が作った値の一部を取り出したものです。
>
> ▶ [このデモはサイトで動かせます](https://angular-deep-dive-cyan.vercel.app/chapter/anx-directive-shared-host)

- 「@HostBinding / @HostListener」の meta では、`host.properties` が `"class.on": "this.active"`・`"title": "this.title"`（699 行目）、`host.listeners` が `"keydown.enter": "onEnter($event.type)"`（786 行目、第 2 引数を `,` でつなぐ）です。
- 「host の値が文字列でない」「@HostBinding に引数 2 つ」「@HostListener の第 2 引数が配列でない」「selector: ''」「hostDirectives に関数」は、どれも `FatalDiagnosticError` なので analysis が無く、ɵdir も出ません。@HostBinding の引数の数は TypeScript も TS2554 で指摘します。
- 「exportAs: 'a, b'」は `["first", "second"]` です（356 行目のカンマでの分割。[@Directive の handler の章](../ngtsc/09-ngtsc-directive-handler.md)）。

📄 `記録のスクリプト（rec-lib.mjs と rec-ch4.mjs）`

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

// ===== rec-ch4.mjs =====
// 第 4 回（anx-directive-shared-host）の記録。`node rec-ch4.mjs <出力の .data.ts>` で走らせる。
// host・@HostBinding・@HostListener・selector・exportAs・hostDirectives の書き方を切り替えて emit し、
// ɵdir の hostAttrs / hostBindings、extractDirectiveMetadata が作った meta.host、診断を記録する。
import { compileProject, eachTrait, pickStatic, writeDataTs, VERSION } from './rec-lib.mjs';

const dir = (imports, decorator, body) => `import {${imports}} from '@angular/core';

@Directive(${decorator})
export class Dir {
${body}
}
`;

const SCENES = {
  hostObject: {
    label: 'host オブジェクト',
    source: dir('Directive', `{
  selector: '[dir]',
  host: {
    'role': 'button',
    'class': 'base',
    '[class.on]': 'active',
    '[attr.aria-pressed]': 'active',
    '(click)': 'toggle($event)',
    '(window:resize)': 'onResize()',
  },
}`, `  active = false;
  toggle(e: Event) { this.active = !this.active; }
  onResize() {}`),
  },
  decorators: {
    label: '@HostBinding / @HostListener',
    source: dir('Directive, HostBinding, HostListener', `{selector: '[dir]'}`, `  @HostBinding('class.on') active = false;
  @HostBinding() title = 'tip';
  @HostListener('keydown.enter', ['$event.type']) onEnter(type: string) {}
  @HostListener('click') toggle() { this.active = !this.active; }`),
  },
  sameEvent: {
    label: '同じイベントを 2 か所で',
    source: dir('Directive, HostListener', `{
  selector: '[dir]',
  host: {'(click)': 'fromHost()'},
}`, `  fromHost() {}
  @HostListener('click') first() {}
  @HostListener('click') second() {}`),
  },
  hostNotString: {
    label: 'host の値が文字列でない',
    source: dir('Directive', `{
  selector: '[dir]',
  host: {'[attr.tabindex]': 0 as any},
}`, ''),
  },
  hostParseError: {
    label: 'host の式が壊れている',
    source: dir('Directive', `{
  selector: '[dir]',
  host: {'[class.on]': 'active +'},
}`, '  active = true;'),
  },
  hostBindingArity: {
    label: '@HostBinding に引数 2 つ',
    source: dir('Directive, HostBinding', `{selector: '[dir]'}`, `  @HostBinding('class.on', 'x' as any) active = false;`),
  },
  hostListenerArgs: {
    label: '@HostListener の第 2 引数が配列でない',
    source: dir('Directive, HostListener', `{selector: '[dir]'}`, `  @HostListener('click', '$event' as any) onClick(e: Event) {}`),
  },
  selectorEmpty: {
    label: "selector: ''",
    source: dir('Directive', `{selector: ''}`, ''),
  },
  exportAs: {
    label: "exportAs: 'a, b'",
    source: dir('Directive', `{selector: '[dir]', exportAs: 'first, second'}`, ''),
  },
  hostDirectives: {
    label: 'hostDirectives と providers',
    source: `import {Directive, input, output} from '@angular/core';

@Directive({selector: '[tooltip]'})
export class Tooltip {
  text = input('');
  shown = output<void>();
}

@Directive({
  selector: '[dir]',
  hostDirectives: [{directive: Tooltip, inputs: ['text: tip'], outputs: ['shown']}],
  providers: [{provide: 'TOKEN', useValue: 1}],
})
export class Dir {}
`,
  },
  hostDirectiveNotClass: {
    label: 'hostDirectives に関数',
    source: `import {Directive} from '@angular/core';

function notADirective() {}

@Directive({
  selector: '[dir]',
  hostDirectives: [notADirective as any],
})
export class Dir {}
`,
  },
};

function peek(compilation, sfs) {
  return eachTrait(compilation, sfs, (trait) => {
    const a = trait.analysis;
    if (!a || trait.handler.name !== 'DirectiveDecoratorHandler') return {};
    const h = a.meta.host;
    const expr = (v) => (typeof v === 'string' ? v : v?.node?.getText?.() ?? (v && 'value' in v ? v.value : String(v)));
    return {
      meta: {
        selector: a.meta.selector,
        exportAs: a.meta.exportAs,
        'host.attributes': Object.fromEntries(Object.entries(h.attributes).map(([k, v]) => [k, expr(v)])),
        'host.properties': h.properties,
        'host.listeners': h.listeners,
        'host.specialAttributes': Object.fromEntries(Object.entries(h.specialAttributes).map(([k, v]) => [k, expr(v)])),
        providers: a.meta.providers === null ? null : a.meta.providers.node.getText(),
        hostDirectives: a.hostDirectives?.map((d) => ({ directive: d.directive.debugName, inputs: d.inputs, outputs: d.outputs })) ?? null,
      },
    };
  });
}

const out = { version: VERSION.full, scenes: {} };
for (const [key, scene] of Object.entries(SCENES)) {
  const r = await compileProject({ files: { 'dir.ts': scene.source }, peek });
  out.scenes[key] = {
    label: scene.label,
    source: scene.source,
    diagnostics: r.diagnostics,
    dir: pickStatic(r.outputs['dir.js'] ?? '', ['ɵdir']) || '（ɵdir は出ていない）',
    meta: (r.peeked ?? []).filter((t) => t.meta && t.class === 'Dir').map((t) => t.meta)[0] ?? null,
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
| test/ngtsc/ngtsc\_spec.ts | describe `error handling`（2841 行目）の it `should throw error if @${decorator} decorator has too many arguments`（3143）・`@HostBinding decorator argument has unsupported type`（3167）・`@HostBinding decorator has too many arguments`（3190）・`@Directive.host field has wrong type`（3213）・`... values that have wrong types`（3234）・`should report a diagnostic instead of crashing when a host property binding has a non-static value`（3255）、it `should generate host bindings for directives`（5578） | `//packages/compiler-cli/test/ngtsc:ngtsc` |
| test/ngtsc/host\_directives\_spec.ts | it `should generate a hostDirectives definition that has aliased inputs and outputs`（117）、`should produce a diagnostic if a host directive is not a reference to a class`（887） |   |

### 手元で走らせた結果

📄 `ターミナル（../angular で）`

```
cd ../angular
pnpm bazel test //packages/compiler-cli/test/ngtsc:ngtsc --nocache_test_results --test_output=all \
  '--test_arg=--filter=decorator has too many arguments|decorator argument has unsupported type|@Directive.host field|host property binding has a non-static value|should generate host bindings for directives|hostDirectives definition|host directive is not a reference'
```

📄 `出力（2026-12-02 に実行。抜粋）`

```
Ran 20 of 6682 specs / 20 specs, 0 failures
Ran 25 of 6687 specs / 25 specs, 0 failures
Ran 25 of 6687 specs / 25 specs, 0 failures
Ran 22 of 6684 specs / 22 specs, 0 failures
//packages/compiler-cli/test/ngtsc:ngtsc                                 PASSED in 4.7s
```

4 つの shard の合計で 92 件がフィルタに合い、すべて通りました。

### 直すとしたら

- 同じイベントの上書き（3 節）：shared.ts 786 行目（と 699 行目の @HostBinding）です。書き込む前に `bindings.listeners[eventName]` が既にあるかを見れば、診断にできます。ただし #26729 は Not planned で閉じられているので、本家の方針は「host オブジェクトを使う」です。固める spec を書くなら、ngtsc\_spec.ts の describe `error handling` に、2 つの `@HostListener('click')` を書いて `env.driveDiagnostics()` の数を見る it になります。
- getter の @HostBinding が型チェックの位置に入らない（2 節、680 行目の TODO）：shared.ts 681 行目の `ts.isPropertyDeclaration` の条件です。spec は test/ngtsc/host\_bindings\_type\_check\_spec.ts に並びます。

## 聞かれそうな質問

**Q. host: {} と @HostListener で同じイベントを書くと、両方呼ばれますか？**

呼ばれません。shared.ts 786 行目で `listeners` のオブジェクトにイベントの名前をキーに書き込むので、後から読んだ @HostListener が残ります（DEMO の「同じイベントを 2 か所で」で `second()` だけ）。診断も出ません。

**Q. @HostBinding() に引数を書かないと、何に束縛されますか？**

メンバーの名前のプロパティです（640 行目）。`@HostBinding() title` は要素の `title` プロパティになり、ɵdir では `ɵɵdomProperty("title", ctx.title)` です（DEMO）。

**Q. host の式が壊れているとき、エラーはどこに出ますか？**

host がオブジェクトのリテラルで、壊れた式が文字列のリテラルで書かれていれば、その値の上です（2091〜2100 行目）。定数で書いた host などでは host 全体の上です（2103 行目）。

**Q. hostDirectives の inputs: \['a: b'\] はどちらが外の名前ですか？**

右が外の名前です。2219 行目の `parseMappingStringArray` が `{a: 'b'}` にし、テンプレートからは `[b]` で host directive の入力 `a` に渡ります（DEMO の `'text: tip'`）。

## 読み終えて

- host オブジェクト・@HostBinding・@HostListener は 1 つの ParsedHostBindings に書き足され、キーが同じなら後のものが黙って勝つ
- 出力に使う表とは別に、型チェックのための元の位置（rawNodes・hostObjectLiteralBindings・SourceNode）を残す
- デコレーターの引数の数と型は FatalDiagnosticError で、そのクラスは解析の結果ごと無くなる
- hostDirectives は forwardRef を解いて評価し、ローカルのコンパイルでは識別子の形だけを許して式のまま出す

---

← 前: [templateUrl と styleUrls を読む：resources.ts とコンポーネントの小道具](03-anx-component-resources.md)  
次: [@Directive の共通の解析（2）：inputs・outputs・クエリ・入力の変換](05-anx-directive-shared-io.md) →
