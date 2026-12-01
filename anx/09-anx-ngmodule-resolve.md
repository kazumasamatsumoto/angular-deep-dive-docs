[目次](../README.md) › [デコレーターの解析の読み残し：@Component・@Directive・@NgModule・@Injectable の handler を行で埋める](README.md) › 第 9 回 / 全 12 回

# NgModule を解決して書き出す：resolve・compile と ModuleWithProviders

> ng\_module/src/handler.ts の resolve・compilePartial・compileLocal と module\_with\_providers.ts：スコープの診断と NG2005、ɵinj に書く imports を組ごとに選ぶ規則、selector の無い宣言（NG2004）、partial と local の ɵmod・ɵinj の違い、ModuleWithProviders の型の読み取り、emitDeclarationOnly の .d.ts。

angular/angular · 読了 約 12 分 · 発展 · [サイトで読む（デモが動きます）](https://angular-deep-dive-cyan.vercel.app/chapter/anx-ngmodule-resolve)

---

[第 8 回](08-anx-ngmodule-analyze.md)で作った `NgModuleAnalysis` が、resolve で何を確かめられ、compileFull・compilePartial・compileLocal でどんな ɵmod・ɵinj・ɵfac になるかを、まだ引かれていない行で読みます。ɵinj に書く imports を「組ごとに全部か一部か」で選ぶ後半、selector の無い宣言の検査、partial と local の書き出しの違い、`ModuleWithProviders` の型の読み取り（module\_with\_providers.ts）、実験的な `emitDeclarationOnly` の .d.ts の作り方です。

読む対象は `packages/compiler-cli/src/ngtsc/annotations/ng_module/src/handler.ts` と `module_with_providers.ts` です。引用は 8576f161ae4（22.2.0-next.7）、記録は npm の @angular/compiler-cli 22.2.7 です。タグ v22.2.7 では、remote scoping の関数（`appendRemoteScopingStatements` の `FunctionExpr`）に戻り値の型 `DYNAMIC_TYPE` が足されています（0ecaf8e7ab8）。.d.ts と型チェック用の出力にだけ効き、JS は同じです。

1. [1. @Component を読む](01-anx-component-analyze.md)
2. [2. コンポーネントを解決して書き出す](02-anx-component-resolve.md)
3. [3. templateUrl と styleUrls を読む](03-anx-component-resources.md)
4. [4. @Directive の共通の解析（1）](04-anx-directive-shared-host.md)
5. [5. @Directive の共通の解析（2）](05-anx-directive-shared-io.md)
6. [6. 関数で書く API を見つける](06-anx-signal-apis.md)
7. [7. DirectiveDecoratorHandler の残り](07-anx-directive-handler-rest.md)
8. [8. @NgModule を読む](08-anx-ngmodule-analyze.md)
9. **9. NgModule を解決して書き出す**（この章）
10. [10. @Injectable と @Pipe と @Service](10-anx-injectable-pipe.md)
11. [11. handler が共有する道具と診断](11-anx-common-tools.md)
12. [12. spec と issue](12-anx-tests-issues.md)

> [!TIP]
> **新卒エンジニアへ**
>
> register（スコープに登録する）・injectorImports の前半（ディレクティブを外す・standalone のコンポーネントが providers を持ち込むか）・compileFull・ `ɵɵsetNgModuleScope` の文は[NgModule の AOT 出力の章](../ngmodule/03-ngmodule-aot-output.md)、remote scoping の `setComponentScope` の作り方は[コンパイルスコープの章](../ngmodule/04-ngmodule-compilation-scope.md)の 6 節、`ModuleWithProviders` が実行時に何をするかは[ModuleWithProviders の章](../ngmodule/09-ngmodule-module-with-providers.md)で読みました。

## 1. symbol と resolve の入口

📄 `angular/packages/compiler-cli/src/ngtsc/annotations/ng_module/src/handler.ts` L746–754 （▶ の行: 751–752）

```ts
746 │         decorator: (decorator?.node as ts.Decorator | null) ?? null,
747 │       },
748 │     };
749 │   }
750 │ 
751 ▶   symbol(node: ClassDeclaration, analysis: NgModuleAnalysis): NgModuleSymbol {
752 ▶     return new NgModuleSymbol(node, analysis.providers !== null);
753 │   }
754 │ 
```

752 行目、意味のグラフの `NgModuleSymbol` は「providers を書いたか」だけを持って生まれます（中身は[意味のグラフの章](../ngtsc/15-ngtsc-semantic-graph.md)の 8 節）。

📄 `angular/packages/compiler-cli/src/ngtsc/annotations/ng_module/src/handler.ts` L778–803 （▶ の行: 783–784, 787, 790, 792, 795–796, 801）

```ts
778 │ 
779 │   resolve(
780 │     node: ClassDeclaration,
781 │     analysis: Readonly<NgModuleAnalysis>,
782 │   ): ResolveResult<NgModuleResolution> {
783 ▶     if (this.compilationMode === CompilationMode.LOCAL) {
784 ▶       return {};
785 │     }
786 │ 
787 ▶     const scope = this.scopeRegistry.getScopeOfModule(node);
788 │     const diagnostics: ts.Diagnostic[] = [];
789 │ 
790 ▶     const scopeDiagnostics = this.scopeRegistry.getDiagnosticsOfModule(node);
791 │     if (scopeDiagnostics !== null) {
792 ▶       diagnostics.push(...scopeDiagnostics);
793 │     }
794 │ 
795 ▶     if (analysis.providersRequiringFactory !== null) {
796 ▶       const providerDiagnostics = getProviderDiagnostics(
797 │         analysis.providersRequiringFactory,
798 │         analysis.providers!,
799 │         this.injectableRegistry,
800 │       );
801 ▶       diagnostics.push(...providerDiagnostics);
802 │     }
803 │ 
```

1. **783〜785 行目**

   local のコンパイルでは何もしません。だから local では NG6008（standalone の宣言）も NG2005 も出ず、ɵinj の imports は analyze で作った「書いた式をつなげたもの」のままです（デモの「3 つの mode」の experimental-local）。
2. **787〜793 行目**

   `LocalModuleScopeRegistry` にこのモジュールのスコープを作らせ、その途中で見つかった誤り（standalone のものを declarations に書いた NG6008、宣言の重複 NG6007、imports にモジュールでないもの NG6002 など）を受け取ります。作り方は[コンパイルスコープの章](../ngmodule/04-ngmodule-compilation-scope.md)です。
3. **795〜802 行目**

   analyze で集めた「ファクトリの要る providers」に、本当にファクトリがあるかを `injectableRegistry` に聞き、無ければ NG2005 です。[第 7 回](07-anx-directive-handler-rest.md)のディレクティブの resolve と同じ関数です。

## 2. ɵinj の imports を選ぶ（後半）

📄 `angular/packages/compiler-cli/src/ngtsc/annotations/ng_module/src/handler.ts` L817–825 （▶ の行: 817–821）

```ts
817 ▶       const refsToEmit: Reference<ClassDeclaration>[] = [];
818 ▶       let symbol: NgModuleSymbol | null = null;
819 ▶       if (this.semanticDepGraphUpdater !== null) {
820 ▶         const sym = this.semanticDepGraphUpdater.getSymbol(node) as NgModuleSymbol;
821 ▶         if (sym instanceof NgModuleSymbol) {
822 │           symbol = sym;
823 │         }
824 │       }
825 │ 
```

📄 `angular/packages/compiler-cli/src/ngtsc/annotations/ng_module/src/handler.ts` L853–877 （▶ の行: 854–855, 857, 860, 863, 866, 870–871, 873）

```ts
853 │ 
854 ▶         const pipeMeta = dirMeta === null ? this.metaReader.getPipeMetadata(ref) : null;
855 ▶         if (pipeMeta !== null) {
856 │           // Skip emit of pipes in imports - pipes can't carry providers.
857 ▶           continue;
858 │         }
859 │ 
860 ▶         refsToEmit.push(ref);
861 │       }
862 │ 
863 ▶       if (refsToEmit.length === topLevelImport.resolvedReferences.length) {
864 │         // All references within this top-level import should be emitted, so just use the user's
865 │         // expression.
866 ▶         data.injectorImports.push(new WrappedNodeExpr(topLevelImport.expression));
867 │       } else {
868 │         // Some references have been filtered out. Emit references to individual classes.
869 │         const context = node.getSourceFile();
870 ▶         for (const ref of refsToEmit) {
871 ▶           const emittedRef = this.refEmitter.emit(ref, context);
872 │           assertSuccessfulReferenceEmit(emittedRef, topLevelImport.expression, 'class');
873 ▶           data.injectorImports.push(emittedRef.expression);
874 │         }
875 │       }
876 │     }
877 │ 
```

[第 8 回](08-anx-ngmodule-analyze.md)の 4 節の組（書いた外の要素ごと）を 1 つずつ見ます。ModuleWithProviders を含む組は中を選べないので式のまま書きます（この前の行）。それ以外は参照ごとに、ɵinj に要るものだけを `refsToEmit` に入れます。

1. **818〜824 行目**

   意味のグラフの自分の記号を取ります。standalone のコンポーネントが providers を持ち込むかを調べるときに、たどった imports をこの記号に記録し、次のビルドでそれが変われば NgModule を作り直すためです（2023 年の 78c76cecf99 で入りました）。
2. **854〜858 行目**

   pipe は providers を持てないので外します（ディレクティブはこの前の行で外しています）。
3. **863〜866 行目**

   組の参照が 1 つも外れなければ、利用者が書いた式をそのまま書きます。
4. **867〜875 行目**

   1 つでも外れたら、残った参照を 1 つずつ、この NgModule のファイルから見た import で書きます。

デモの「ɵinj に書く imports の選び方」では、`imports: [[WithProviders, NoProviders], [D, P], OwnProviders, [WithProviders]]` が `ɵinj` の `imports: [WithProviders, [WithProviders]]` になりました。1 つ目の組は NoProviders が外れたので参照を 1 つずつ、4 つ目の組は全部残ったので書いた式 `[WithProviders]` のままです。`OwnProviders` はコンポーネント自身の `providers` を持っていますが、それは要素の injector の分なので、ɵinj には入りません。持ち込むかどうかは、そのコンポーネントの imports に providers を持つ NgModule があるかで決まります（WithProviders は ProvModule を imports しています）。

## 3. 宣言の selector と re-export

📄 `angular/packages/compiler-cli/src/ngtsc/annotations/ng_module/src/handler.ts` L889–926 （▶ の行: 889, 891, 895–897, 899, 908–909, 913–914, 916, 922）

```ts
889 ▶ 
890 │       for (const decl of analysis.declarations) {
891 ▶         const dirMeta = this.metaReader.getDirectiveMetadata(decl);
892 │         if (dirMeta !== null) {
893 │           const refType = dirMeta.isComponent ? 'Component' : 'Directive';
894 │ 
895 ▶           if (dirMeta.selector === null) {
896 ▶             throw new FatalDiagnosticError(
897 ▶               ErrorCode.DIRECTIVE_MISSING_SELECTOR,
898 │               decl.node,
899 ▶               `${refType} ${decl.node.name.text} has no selector, please add it!`,
900 │             );
901 │           }
902 │ 
903 │           continue;
904 │         }
905 │       }
906 │     }
907 │ 
908 ▶     if (diagnostics.length > 0) {
909 ▶       return {diagnostics};
910 │     }
911 │ 
912 │     if (
913 ▶       scope === null ||
914 ▶       scope.compilation.isPoisoned ||
915 │       scope.exported.isPoisoned ||
916 ▶       scope.reexports === null
917 │     ) {
918 │       return {data};
919 │     } else {
920 │       return {
921 │         data,
922 ▶         reexports: scope.reexports,
923 │       };
924 │     }
925 │   }
926 │ 
```

📄 `angular/packages/compiler-cli/src/ngtsc/annotations/ng_module/src/handler.ts` L1316–1324 （▶ の行: 1318–1319）

```ts
1316 │ }
1317 │ 
1318 ▶ function isNgModule(node: ClassDeclaration, compilation: ScopeData): boolean {
1319 ▶   return !compilation.dependencies.some((dep) => dep.ref.node === node);
1320 │ }
1321 │ 
1322 │ /**
1323 │  * Checks whether the given `ts.Expression` is the expression `module.id`.
1324 │  */
```

「スコープが壊れていなければ」の条件（この引用の直前の行）の中の後半です。exports のうち NgModule だけを ɵinj に足す前半（ここで使う `isNgModule` は 1318〜1320 行目で、「スコープの依存（ディレクティブと pipe）の中に無いもの」を NgModule とみなします）に続いて、890〜905 行目で宣言を見ます。895 行目、selector が `null`（抽象のディレクティブ）を NgModule で宣言していたら、896 行目で `DIRECTIVE_MISSING_SELECTOR`（NG2004）を**投げます**。selector の無いディレクティブは、テンプレートに置けないので宣言する意味がない、という検査です。

> [!WARNING]
> **ハマりどころ**
>
> ここは診断を配列に足さず、例外を投げます。投げると、それまでに 790〜802 行目で集めた `diagnostics` は返されずに捨てられます。22.2.7 で `declarations: [NoSel], providers: [Dep]`（Dep はファクトリの無いクラス）とすると NG2004 だけが出て、NG2005 は出ませんでした。`declarations: [Ok]` にすると NG2005 が出ます。また、宣言に standalone のコンポーネントも混ざっていると（NG6008）スコープが壊れたとみなされ、この検査を囲む条件で検査ごと飛ばされます。手元の記録は `t6.mjs` の 4 つの入力です。

912〜924 行目、re-export（ライブラリの .d.ts に「このモジュールが公開する宣言」を別名で並べる仕組み）が要るときだけ、結果に `reexports` を付けます。`scope.reexports` が `null` でないのは、`generateDeepReexports` のような option で別名の export を作る設定のときです。

## 4. compilePartial と compileLocal

📄 `angular/packages/compiler-cli/src/ngtsc/annotations/ng_module/src/handler.ts` L957–974 （▶ の行: 963–964, 966, 968–971）

```ts
957 │ 
958 │   compilePartial(
959 │     node: ClassDeclaration,
960 │     {inj, fac, mod, classMetadata}: Readonly<NgModuleAnalysis>,
961 │     {injectorImports}: Readonly<NgModuleResolution>,
962 │   ): CompileResult[] {
963 ▶     const factoryFn = compileDeclareFactory(fac);
964 ▶     const injectorDef = compileDeclareInjectorFromMetadata({
965 │       ...inj,
966 ▶       imports: injectorImports,
967 │     });
968 ▶     const ngModuleDef = compileDeclareNgModuleFromMetadata(mod);
969 ▶     const metadata = classMetadata !== null ? compileDeclareClassMetadata(classMetadata) : null;
970 ▶     this.insertMetadataStatement(ngModuleDef.statements, metadata);
971 ▶     // NOTE: no remote scoping required as this is banned in partial compilation.
972 │     return this.compileNgModule(factoryFn, injectorDef, ngModuleDef);
973 │   }
974 │ 
```

partial（ライブラリを npm に出す形）では、963〜968 行目で 3 つとも `ɵɵngDeclare*` を作ります。full との違いは ɵmod の中身で、`ɵɵngDeclareNgModule({declarations, imports, exports})` の中に参照を直接書きます。full のように `ɵɵsetNgModuleScope` の別の文を出さないのは、宣言の列を残すか消すかを、アプリのビルドのリンカーが決めるからです。971 行目のコメントのとおり、remote scoping は partial では使えません（循環を作る import があればエラーになる側の話で、[import の循環の章](../ngtsc/16-ngtsc-cycles.md)）。ɵinj の imports は 966 行目で resolve の答えを使うので、full と同じ選び方です。

📄 `angular/packages/compiler-cli/src/ngtsc/annotations/ng_module/src/handler.ts` L975–1003 （▶ の行: 984, 987–988, 990, 994）

```ts
 975 │   compileLocal(
 976 │     node: ClassDeclaration,
 977 │     {
 978 │       inj,
 979 │       mod,
 980 │       fac,
 981 │       classMetadata,
 982 │       declarations,
 983 │       remoteScopesMayRequireCycleProtection,
 984 ▶     }: Readonly<NgModuleAnalysis>,
 985 │   ): CompileResult[] {
 986 │     const factoryFn = compileNgFactoryDefField(fac);
 987 ▶     const ngInjectorDef = compileInjector({
 988 ▶       ...inj,
 989 │     });
 990 ▶     const ngModuleDef = compileNgModule(mod);
 991 │     const statements = ngModuleDef.statements;
 992 │     const metadata = classMetadata !== null ? compileClassMetadata(classMetadata) : null;
 993 │     this.insertMetadataStatement(statements, metadata);
 994 ▶     this.appendRemoteScopingStatements(
 995 │       statements,
 996 │       node,
 997 │       declarations,
 998 │       remoteScopesMayRequireCycleProtection,
 999 │     );
1000 │ 
1001 │     return this.compileNgModule(factoryFn, ngInjectorDef, ngModuleDef);
1002 │   }
1003 │ 
```

📄 `angular/packages/compiler-cli/src/ngtsc/annotations/ng_module/src/handler.ts` L1004–1029 （▶ の行: 1011–1012, 1027–1028）

```ts
1004 │   /**
1005 │    * Add class metadata statements, if provided, to the `ngModuleStatements`.
1006 │    */
1007 │   private insertMetadataStatement(
1008 │     ngModuleStatements: Statement[],
1009 │     metadata: Expression | null,
1010 │   ): void {
1011 ▶     if (metadata !== null) {
1012 ▶       ngModuleStatements.unshift(metadata.toStmt());
1013 │     }
1014 │   }
1015 │ 
1016 │   /**
1017 │    * Add remote scoping statements, as needed, to the `ngModuleStatements`.
1018 │    */
1019 │   private appendRemoteScopingStatements(
1020 │     ngModuleStatements: Statement[],
1021 │     node: ClassDeclaration,
1022 │     declarations: Reference<ClassDeclaration>[],
1023 │     remoteScopesMayRequireCycleProtection: boolean,
1024 │   ): void {
1025 │     // Local compilation mode generates its own runtimes to compute the dependencies. So there no
1026 │     // need to add remote scope statements (which also conflicts with local compilation runtimes)
1027 ▶     if (this.compilationMode === CompilationMode.LOCAL) {
1028 ▶       return;
1029 │     }
```

local では resolve の答えを受け取りません（984 行目の引数に無い）。987〜989 行目、ɵinj は analyze で作った `inj` をそのまま使い、その `imports` は第 8 回の 2 節で読んだ「書いた imports と exports の要素をつなげたもの」です。994 行目で remote scoping の文を足す関数を呼びますが、その関数は 1027〜1029 行目で local なら何もせずに戻るので、この呼び出しは何もしません。1011〜1012 行目、`ɵsetClassMetadata` の文は `unshift` で先頭に入れるので、出力では `ɵɵsetNgModuleScope` より前に並びます。

📄 `angular/packages/compiler-cli/src/ngtsc/annotations/ng_module/src/handler.ts` L1067–1094 （▶ の行: 1076, 1078, 1080, 1085, 1087）

```ts
1067 │     }
1068 │   }
1069 │ 
1070 │   private compileNgModule(
1071 │     factoryFn: CompileResult,
1072 │     injectorDef: R3CompiledExpression,
1073 │     ngModuleDef: R3CompiledExpression,
1074 │   ): CompileResult[] {
1075 │     const res: CompileResult[] = [
1076 ▶       factoryFn,
1077 │       {
1078 ▶         name: 'ɵmod',
1079 │         initializer: ngModuleDef.expression,
1080 ▶         statements: ngModuleDef.statements,
1081 │         type: ngModuleDef.type,
1082 │         deferrableImports: null,
1083 │       },
1084 │       {
1085 ▶         name: 'ɵinj',
1086 │         initializer: injectorDef.expression,
1087 ▶         statements: injectorDef.statements,
1088 │         type: injectorDef.type,
1089 │         deferrableImports: null,
1090 │       },
1091 │     ];
1092 │     return res;
1093 │   }
1094 │ 
```

どの mode でも、最後はこの 3 つの `CompileResult` です。1080 行目、ɵmod の `statements`（クラスの後ろに置く文）に、`ɵsetClassMetadata`・`ɵɵsetNgModuleScope`・remote scoping の `ɵɵsetComponentScope` が入っています。

## 5. ModuleWithProviders の型を読む

📄 `angular/packages/compiler-cli/src/ngtsc/annotations/ng_module/src/module_with_providers.ts` L22–57 （▶ の行: 30, 40, 45, 49, 51–52, 54）

```ts
22 │ /**
23 │  * Creates a foreign function resolver to detect a `ModuleWithProviders<T>` type in a return type
24 │  * position of a function or method declaration. A `SyntheticValue` is produced if such a return
25 │  * type is recognized.
26 │  *
27 │  * @param reflector The reflection host to use for analyzing the syntax.
28 │  * @param isCore Whether the @angular/core package is being compiled.
29 │  */
30 ▶ export function createModuleWithProvidersResolver(
31 │   reflector: ReflectionHost,
32 │   isCore: boolean,
33 │ ): ForeignFunctionResolver {
34 │   /**
35 │    * Retrieve an `NgModule` identifier (T) from the specified `type`, if it is of the form:
36 │    * `ModuleWithProviders<T>`
37 │    * @param type The type to reflect on.
38 │    * @returns the identifier of the NgModule type if found, or null otherwise.
39 │    */
40 ▶   function _reflectModuleFromTypeParam(
41 │     type: ts.TypeNode,
42 │     node: ts.FunctionDeclaration | ts.MethodDeclaration | ts.FunctionExpression,
43 │   ): ts.Expression | null {
44 │     // Examine the type of the function to see if it's a ModuleWithProviders reference.
45 ▶     if (!ts.isTypeReferenceNode(type)) {
46 │       return null;
47 │     }
48 │ 
49 ▶     const typeName =
50 │       (type &&
51 ▶         ((ts.isIdentifier(type.typeName) && type.typeName) ||
52 ▶           (ts.isQualifiedName(type.typeName) && type.typeName.right))) ||
53 │       null;
54 ▶     if (typeName === null) {
55 │       return null;
56 │     }
57 │ 
```

`Lib.forRoot()` の呼び出しを、関数の**戻り値の型**から解く「外の関数の解き方」です。評価器は本体を評価できない（.d.ts で本体が無い、または文が 2 つ以上）ときにだけこれを呼びます（[第 8 回](08-anx-ngmodule-analyze.md)の 4 節）。45 行目、型が型の参照（`X<...>` の形）でなければ諦め、49〜53 行目で名前（`i0.ModuleWithProviders` なら右側）を取ります。その名前が @angular/core の `ModuleWithProviders` か、型引数が 1 つあるかの検査と、型引数を値の式に戻す行は[ModuleWithProviders の章](../ngmodule/09-ngmodule-module-with-providers.md)の 5 節で引用しました。型引数が無ければ NG6005 です（デモの「型引数なし」）。

📄 `angular/packages/compiler-cli/src/ngtsc/annotations/ng_module/src/module_with_providers.ts` L91–129 （▶ の行: 93–94, 99, 102–103, 108, 115–118）

```ts
 91 │ 
 92 │   /**
 93 ▶    * Retrieve an `NgModule` identifier (T) from the specified `type`, if it is of the form:
 94 ▶    * `A|B|{ngModule: T}|C`.
 95 │    * @param type The type to reflect on.
 96 │    * @returns the identifier of the NgModule type if found, or null otherwise.
 97 │    */
 98 │   function _reflectModuleFromLiteralType(type: ts.TypeNode): ts.Expression | null {
 99 ▶     if (!ts.isIntersectionTypeNode(type)) {
100 │       return null;
101 │     }
102 ▶     for (const t of type.types) {
103 ▶       if (ts.isTypeLiteralNode(t)) {
104 │         for (const m of t.members) {
105 │           const ngModuleType =
106 │             (ts.isPropertySignature(m) &&
107 │               ts.isIdentifier(m.name) &&
108 ▶               m.name.text === 'ngModule' &&
109 │               m.type) ||
110 │             null;
111 │ 
112 │           let ngModuleExpression: ts.Expression | null = null;
113 │ 
114 │           // Handle `: typeof X` or `: X` cases.
115 ▶           if (ngModuleType !== null && ts.isTypeQueryNode(ngModuleType)) {
116 ▶             ngModuleExpression = entityNameToValue(ngModuleType.exprName);
117 ▶           } else if (ngModuleType !== null) {
118 ▶             ngModuleExpression = typeNodeToValueExpr(ngModuleType);
119 │           }
120 │ 
121 │           if (ngModuleExpression) {
122 │             return ngModuleExpression;
123 │           }
124 │         }
125 │       }
126 │     }
127 │     return null;
128 │   }
129 │ 
```

もう 1 つの形は、`ModuleWithProviders` を使わずに書いた型です。99 行目、型が交差型（`A & B`）のときだけ中を見て、103〜110 行目で `ngModule` というプロパティを持つ型のリテラルを探し、115〜119 行目で `typeof X` でも `X` でも値の式にします。

> [!WARNING]
> **ハマりどころ**
>
> 93〜94 行目のコメントは `A|B|{ngModule: T}|C`、つまり和集合型（union）を受け付けると書いていますが、99 行目が見ているのは交差型（`isIntersectionTypeNode`）です。22.2.7 で .d.ts の `forRoot()` の戻り値を `{ngModule: typeof LibModule} & {providers: any[]}` にすると解けて、`{ngModule: typeof LibModule; providers: any[]} | {ngModule: typeof LibModule}` にすると NG1010（Value could not be determined statically）になりました。このコメントと分岐は 2018 年の 4b70a4e905b から変わっていません。

📄 `angular/packages/compiler-cli/src/ngtsc/annotations/ng_module/src/module_with_providers.ts` L152–167 （▶ の行: 154–155, 164–165）

```ts
152 │ 
153 │ export interface ResolvedModuleWithProviders {
154 ▶   ngModule: Reference<ClassDeclaration>;
155 ▶   mwpCall: ts.CallExpression;
156 │ }
157 │ 
158 │ export function isResolvedModuleWithProviders(
159 │   sv: SyntheticValue<unknown>,
160 │ ): sv is SyntheticValue<ResolvedModuleWithProviders> {
161 │   return (
162 │     typeof sv.value === 'object' &&
163 │     sv.value != null &&
164 ▶     Object.hasOwn(sv.value, 'ngModule' as keyof ResolvedModuleWithProviders) &&
165 ▶     Object.hasOwn(sv.value, 'mwpCall' as keyof ResolvedModuleWithProviders)
166 │   );
167 │ }
```

解けた結果は `SyntheticValue` に包んだ `{ngModule, mwpCall}` です。164〜165 行目、`resolveTypeList` はこの 2 つのキーを自分で持っているかでこの形を見分け、`ngModule` を取り出して `hasModuleWithProviders` を立てます。

## 6. emitDeclarationOnly：.d.ts だけを作る（実験）

📄 `angular/packages/compiler-cli/src/ngtsc/annotations/ng_module/src/handler.ts` L1133–1161 （▶ の行: 1136, 1138–1139, 1148, 1159–1160）

```ts
1133 │     const type = wrapTypeReference(node);
1134 │ 
1135 │     const ngModuleMetadata: R3NgModuleMetadata = {
1136 ▶       kind: R3NgModuleMetadataKind.Isolated,
1137 │       type,
1138 ▶       importsExpression: rawImports
1139 ▶         ? transformToTypeTupleExpression(
1140 │             rawImports,
1141 │             this.evaluator,
1142 │             this.refEmitter,
1143 │             node.getSourceFile(),
1144 │             this.reflector,
1145 │             diagnostics,
1146 │           )
1147 │         : null,
1148 ▶       exportsExpression: rawExports
1149 │         ? transformToTypeTupleExpression(
1150 │             rawExports,
1151 │             this.evaluator,
1152 │             this.refEmitter,
1153 │             node.getSourceFile(),
1154 │             this.reflector,
1155 │             diagnostics,
1156 │           )
1157 │         : null,
1158 │       id,
1159 ▶       selectorScopeMode: R3SelectorScopeMode.Omit,
1160 ▶       schemas: [],
1161 │     };
```

`emitDeclarationOnly` と `_experimentalAllowEmitDeclarationOnly` を両方立てると、analyze は[第 8 回](08-anx-ngmodule-analyze.md)の 2 節の分かれ道からこの関数に来ます。1136 行目の `Isolated` は .d.ts だけのための形で、declarations を持たず（出力の ɵmod の 2 番目の型引数は `never`）、1138〜1157 行目で imports と exports を「値を評価した参照」ではなく「型の組（tuple）」の式にします。2026-05-22 の 06b004ec5c4（compiling NgModules under isolatedDeclarations）で入りました。

📄 `angular/packages/compiler-cli/src/ngtsc/annotations/ng_module/src/handler.ts` L1468–1498 （▶ の行: 1476, 1479–1480, 1483–1485, 1496）

```ts
1468 │ function transformToTypeTupleExpression(
1469 │   expr: ts.Expression,
1470 │   evaluator: PartialEvaluator,
1471 │   refEmitter: ReferenceEmitter,
1472 │   sourceFile: ts.SourceFile,
1473 │   reflector: ReflectionHost,
1474 │   diagnostics: ts.Diagnostic[],
1475 │ ): Expression | null {
1476 ▶   if (ts.isArrayLiteralExpression(expr)) {
1477 │     // An empty array is treated like an omitted slot (emitted as `never` by
1478 │     // `createNgModuleType`), matching the standard compilation path.
1479 ▶     if (expr.elements.length === 0) {
1480 ▶       return null;
1481 │     }
1482 │     return new LiteralArrayExpr(
1483 ▶       expr.elements.map((el) => {
1484 ▶         const resolved = evaluator.evaluate(el);
1485 ▶         return resolvedToTypeTupleElement(
1486 │           el,
1487 │           resolved,
1488 │           refEmitter,
1489 │           sourceFile,
1490 │           reflector,
1491 │           diagnostics,
1492 │         );
1493 │       }),
1494 │     );
1495 │   }
1496 ▶   const resolved = evaluator.evaluate(expr);
1497 │   return resolvedToTypeTupleElement(expr, resolved, refEmitter, sourceFile, reflector, diagnostics);
1498 │ }
```

📄 `angular/packages/compiler-cli/src/ngtsc/annotations/ng_module/src/handler.ts` L1430–1466 （▶ の行: 1438–1439, 1441, 1445, 1449, 1460, 1465）

```ts
1430 │ function resolvedToTypeTupleElement(
1431 │   originalEl: ts.Expression,
1432 │   resolved: ResolvedValue,
1433 │   refEmitter: ReferenceEmitter,
1434 │   sourceFile: ts.SourceFile,
1435 │   reflector: ReflectionHost,
1436 │   diagnostics: ts.Diagnostic[],
1437 │ ): Expression {
1438 ▶   if (resolved instanceof Reference) {
1439 ▶     const emitted = refEmitter.emit(resolved, sourceFile);
1440 │     if (emitted.kind === ReferenceEmitKind.Success) {
1441 ▶       return new TypeofExpr(emitted.expression);
1442 │     }
1443 │   }
1444 │ 
1445 ▶   if (Array.isArray(resolved)) {
1446 │     const elements: Expression[] = [];
1447 │     let allValid = true;
1448 │     for (const item of resolved) {
1449 ▶       if (item instanceof Reference) {
1450 │         const emitted = refEmitter.emit(item, sourceFile);
1451 │         if (emitted.kind === ReferenceEmitKind.Success) {
1452 │           elements.push(new TypeofExpr(emitted.expression));
1453 │           continue;
1454 │         }
1455 │       }
1456 │       allValid = false;
1457 │       break;
1458 │     }
1459 │     if (allValid && elements.length > 0) {
1460 ▶       return new LiteralArrayExpr(elements);
1461 │     }
1462 │   }
1463 │ 
1464 │   // Fallback to syntactic transform
1465 ▶   return transformToTypeTupleElement(originalEl, reflector, diagnostics);
1466 │ }
```

📄 `angular/packages/compiler-cli/src/ngtsc/annotations/ng_module/src/handler.ts` L1388–1402 （▶ の行: 1393, 1395–1396, 1399）

```ts
1388 │ function transformToTypeTupleElement(
1389 │   el: ts.Expression,
1390 │   reflector: ReflectionHost,
1391 │   diagnostics: ts.Diagnostic[],
1392 │ ): Expression {
1393 ▶   let current = unwrapExpression(el);
1394 │   while (true) {
1395 ▶     const unwrapped = tryUnwrapForwardRef(current, reflector);
1396 ▶     if (unwrapped === null) {
1397 │       break;
1398 │     }
1399 ▶     current = unwrapExpression(unwrapped);
1400 │   }
1401 │   el = current;
1402 │ 
```

📄 `angular/packages/compiler-cli/src/ngtsc/annotations/ng_module/src/handler.ts` L1403–1428 （▶ の行: 1406–1407, 1410–1411, 1417, 1419, 1424, 1427）

```ts
1403 │   // A call expression (e.g. `Foo.forRoot()` or a bare `fn()`) cannot be referenced with a
1404 │   // `typeof` query directly. Instead emit `ReturnType<typeof callee>` so that the `.d.ts`
1405 │   // reader can resolve the (potentially `ModuleWithProviders<T>`) return type later.
1406 ▶   if (ts.isCallExpression(el)) {
1407 ▶     const callee = expressionToEntityName(el.expression);
1408 │     if (callee !== null) {
1409 │       return new WrappedNodeExpr(
1410 ▶         ts.factory.createTypeReferenceNode(ts.factory.createIdentifier('ReturnType'), [
1411 ▶           ts.factory.createTypeQueryNode(callee),
1412 │         ]),
1413 │       );
1414 │     }
1415 │   }
1416 │ 
1417 ▶   if (expressionToEntityName(el) === null) {
1418 │     const diag = makeDiagnostic(
1419 ▶       ErrorCode.LOCAL_COMPILATION_UNSUPPORTED_EXPRESSION,
1420 │       el,
1421 │       `In experimental declaration-only emission mode, this expression is not supported in NgModule imports/exports as it cannot be referenced with 'typeof'. Use a direct reference or a supported call.`,
1422 │     );
1423 │     diagnostics.push(diag);
1424 ▶     return new WrappedNodeExpr(ts.factory.createKeywordTypeNode(ts.SyntaxKind.NeverKeyword));
1425 │   }
1426 │ 
1427 ▶   return new TypeofExpr(new WrappedNodeExpr(el));
1428 │ }
```

1. **1476〜1494 行目**

   配列のリテラルなら要素ごとに評価します（空の配列は 1479〜1481 行目で `null`、出力では `never`）。配列でなければ 1496 行目で式全体を評価します。
2. **1438〜1442 行目**

   評価がクラスへの参照になれば、`typeof i1.Lib` の型にします。
3. **1445〜1461 行目**

   評価が参照だけの配列（`imports: SHARED` で `SHARED = [Lib]`）なら、型の組 `[typeof i1.Lib]` にします。
4. **1465 行目 → 1393〜1400 行目**

   それ以外は字面に戻り、`forwardRef(() => X)` を何重でもはがします。
5. **1406〜1415 行目**

   呼び出し（`Lib.forRoot()`）は `ReturnType<typeof Lib.forRoot>` にし、ModuleWithProviders の型を読むのは .d.ts を読む側に任せます。
6. **1417〜1425 行目**

   名前（`A` か `A.b`）にできない式は NG11003 で、型は `never` です。

📄 `angular/packages/compiler-cli/src/ngtsc/annotations/ng_module/src/handler.ts` L1371–1386 （▶ の行: 1377–1378, 1381, 1385）

```ts
1371 │ /**
1372 │  * Converts a value expression that is an identifier or a chain of property accesses on identifiers
1373 │  * (e.g. `Foo` or `Foo.bar`) into the equivalent `ts.EntityName`, reusing the original identifier
1374 │  * nodes so that any imports they reference are preserved by TypeScript's declaration emitter.
1375 │  * Returns `null` for any other shape of expression.
1376 │  */
1377 ▶ function expressionToEntityName(expr: ts.Expression): ts.EntityName | null {
1378 ▶   if (ts.isIdentifier(expr)) {
1379 │     return expr;
1380 │   }
1381 ▶   if (ts.isPropertyAccessExpression(expr) && ts.isIdentifier(expr.name)) {
1382 │     const left = expressionToEntityName(expr.expression);
1383 │     return left === null ? null : ts.factory.createQualifiedName(left, expr.name);
1384 │   }
1385 ▶   return null;
1386 │ }
```

名前にできるかの判定はこの `expressionToEntityName` です。directive/src/shared.ts にも同じ名前・同じ中身の関数があり、host directives の .d.ts に使われています（[第 4 回](04-anx-directive-shared-host.md)の範囲）。

> [!WARNING]
> **ハマりどころ**
>
> スプレッドの要素はどの段でも扱われていません。1484 行目で `...SHARED` の要素（`SpreadElement`）を評価しても参照にはならず、1417 行目でも名前にできないので NG11003 になります。22.2.7 で試すと、`imports: SHARED` と `imports: [SHARED]` は通り、`imports: [...SHARED]` だけが NG11003 で、.d.ts の `AppModule` から ɵmod・ɵinj・ɵfac が消えました。通常の解析は[第 8 回](08-anx-ngmodule-analyze.md)の 4 節のとおりスプレッドを参照と同じに扱うので、この mode でだけ通らない書き方です。declaration\_only\_emission\_spec.ts にスプレッドを試す it はありません。

## 7. DEMO：mode・resolve の検査・ModuleWithProviders・declaration-only

> **🧪 記録：@angular/compiler-cli 22.2.7 の NgtscProgram で emit した結果**
>
> これは記録です。記録のスクリプト（下。共通部分は[第 7 回](07-anx-directive-handler-rest.md)）が場面ごとにファイルを書いて emit し、`TraitCompiler` の記録から analyze の組（`imports（top-level）`）と resolve の答え（`resolution.injectorImports`）を取り出しました。「.d.ts:」の場面は、npm のパッケージの代わりに手で書いた `lib.d.ts` を読ませています。
>
> コンパイラの option（既定に足したもの）: `{"compilationMode":"full"}`
>
> ▶ [このデモはサイトで動かせます](https://angular-deep-dive-cyan.vercel.app/chapter/anx-ngmodule-resolve)

- 「3 つの mode」：full の ɵmod は `ɵɵdefineNgModule({ type })` だけで、宣言の列は `ɵɵsetNgModuleScope` の文に出ます。partial は `ɵɵngDeclareNgModule` の中に、local は `ɵinj` の imports に `[Lib.forRoot(), A, Lib]`（書いた式をつなげたもの）が出ます。
- full と partial の ɵinj の imports は `[Lib.forRoot(), Lib]` で同じです。後ろの `Lib` は exports から来ています。
- 「同じパッケージ: 型なしで文が 2 つ」：本体を評価できず、型も無いので解き方に回っても諦め、NG1010 になります。文を 1 つにするか、戻り値の型 `ModuleWithProviders<Lib>` を書けば通ります（第 8 回のデモ）。
- 「.d.ts: ModuleWithProviders&lt;LibModule&gt;」：ɵinj には書いた式 `LibModule.forRoot()`、.d.ts の ɵmod の imports には `typeof i1.LibModule` が入ります。

📄 `記録のスクリプト ch9.mjs（場面の定義）`

```
// 第 9 回の記録。NgModuleDecoratorHandler の resolve・compileFull / compilePartial / compileLocal と、
// ModuleWithProviders の型の読み取り、emitDeclarationOnly の .d.ts を、場面を切り替えて残す。
import fs from 'node:fs';
import { runScenes, refName } from './scene-lib.mjs';
import { writeData } from './rec.mjs';

const PARTS = `import {Component, Directive, NgModule, Pipe} from '@angular/core';

@Component({selector: 'app-a', template: 'a', standalone: false})
export class A {}

@NgModule({providers: [{provide: 'p', useValue: 1}]})
export class ProvModule {}

// 自分の providers ではなく、imports した NgModule が providers を持ち込む standalone のコンポーネント
@Component({selector: 'app-s', template: 's', imports: [ProvModule]})
export class WithProviders {}

// コンポーネント自身の providers（要素の injector の分）だけを持つもの
@Component({selector: 'app-c', template: 'c', providers: [{provide: 'q', useValue: 2}]})
export class OwnProviders {}

@Component({selector: 'app-n', template: 'n'})
export class NoProviders {}

@Directive({selector: '[appD]'})
export class D {}

@Pipe({name: 'p'})
export class P {}
`;
const MODES_SRC = `import {NgModule} from '@angular/core';
import {A} from './parts';
import {Lib} from './lib';

@NgModule({
  declarations: [A],
  imports: [Lib.forRoot()],
  exports: [A, Lib],
  providers: [{provide: 'x', useValue: 1}],
})
export class AppModule {}
`;
const LIB_TS = `import {ModuleWithProviders, NgModule} from '@angular/core';

@NgModule({})
export class Lib {
  static forRoot(): ModuleWithProviders<Lib> {
    const providers = [{provide: 'y', useValue: 2}];
    return {ngModule: Lib, providers};
  }
}
`;
// .d.ts のライブラリ（npm から来たパッケージの代わり）
const dtsLib = (ret) => `import * as i0 from '@angular/core';
import {ModuleWithProviders} from '@angular/core';

export declare class LibModule {
  static forRoot(): ${ret};
  static ɵfac: i0.ɵɵFactoryDeclaration<LibModule, never>;
  static ɵmod: i0.ɵɵNgModuleDeclaration<LibModule, never, never, never>;
  static ɵinj: i0.ɵɵInjectorDeclaration<LibModule>;
}
`;
const USE_DTS = `import {NgModule} from '@angular/core';
import {LibModule} from './lib';

@NgModule({imports: [LibModule.forRoot()]})
export class AppModule {}
`;
const FILTER = `import {NgModule} from '@angular/core';
import {D, NoProviders, OwnProviders, P, WithProviders} from './parts';

@NgModule({imports: [[WithProviders, NoProviders], [D, P], OwnProviders, [WithProviders]]})
export class AppModule {}
`;
const NOSEL = `import {Directive, NgModule} from '@angular/core';

@Directive({standalone: false})
export class NoSel {}

@NgModule({declarations: [NoSel]})
export class AppModule {}
`;
const PROVIDERS = `import {NgModule} from '@angular/core';

export class Dep {
  constructor(name: string) {}
}

@NgModule({providers: [Dep]})
export class AppModule {}
`;
const DECL_ONLY = (imports) => `import {NgModule, forwardRef} from '@angular/core';
import {A} from './parts';
import {Lib, SHARED} from './lib2';

@NgModule({declarations: [A], imports: ${imports}, exports: [A]})
export class AppModule {}
`;
const LIB2 = `import {ModuleWithProviders, NgModule} from '@angular/core';

@NgModule({})
export class Lib {
  static forRoot(): ModuleWithProviders<Lib> { return {ngModule: Lib, providers: []}; }
}
export const SHARED = [Lib];
`;
const DO = { emitDeclarationOnly: true, _experimentalAllowEmitDeclarationOnly: true };

const defs = [
  { key: 'full', group: '3 つの mode', label: 'full', files: { 'demo.ts': MODES_SRC, 'lib.ts': LIB_TS, 'parts.ts': PARTS }, ng: { compilationMode: 'full' }, show: ['demo.js', 'demo.d.ts'] },
  { key: 'partial', group: '3 つの mode', label: 'partial', files: { 'demo.ts': MODES_SRC, 'lib.ts': LIB_TS, 'parts.ts': PARTS }, ng: { compilationMode: 'partial' }, show: ['demo.js'] },
  { key: 'local', group: '3 つの mode', label: 'experimental-local', files: { 'demo.ts': MODES_SRC, 'lib.ts': LIB_TS, 'parts.ts': PARTS }, ng: { compilationMode: 'experimental-local' }, show: ['demo.js'] },
  { key: 'filter', group: 'resolve', label: 'ɵinj に書く imports の選び方', files: { 'demo.ts': FILTER, 'parts.ts': PARTS }, show: ['demo.js'] },
  { key: 'nosel', group: 'resolve', label: 'selector の無いディレクティブを宣言', files: { 'demo.ts': NOSEL } },
  { key: 'providers', group: 'resolve', label: 'providers に @Injectable の無いクラス', files: { 'demo.ts': PROVIDERS } },
  { key: 'dtsTyped', group: 'ModuleWithProviders', label: '.d.ts: ModuleWithProviders<LibModule>', files: { 'demo.ts': USE_DTS, 'lib.d.ts': dtsLib('ModuleWithProviders<LibModule>') }, show: ['demo.js', 'demo.d.ts'] },
  { key: 'dtsNoGeneric', group: 'ModuleWithProviders', label: '.d.ts: ModuleWithProviders（型引数なし）', files: { 'demo.ts': USE_DTS, 'lib.d.ts': dtsLib('ModuleWithProviders<any>').replace('ModuleWithProviders<any>', 'ModuleWithProviders') } },
  { key: 'dtsIntersection', group: 'ModuleWithProviders', label: '.d.ts: {ngModule: typeof LibModule} & {...}', files: { 'demo.ts': USE_DTS, 'lib.d.ts': dtsLib('{ngModule: typeof LibModule} & {providers: any[]}') }, show: ['demo.js'] },
  { key: 'dtsUnion', group: 'ModuleWithProviders', label: '.d.ts: {ngModule: …} | {ngModule: …}（union）', files: { 'demo.ts': USE_DTS, 'lib.d.ts': dtsLib('{ngModule: typeof LibModule; providers: any[]} | {ngModule: typeof LibModule}') } },
  { key: 'localUntyped', group: 'ModuleWithProviders', label: '同じパッケージ: 型なしで文が 2 つ', files: { 'demo.ts': `import {NgModule} from '@angular/core';

@NgModule({})
export class Lib {
  static forRoot() {
    const providers = [{provide: 'y', useValue: 2}];
    return {ngModule: Lib, providers};
  }
}

@NgModule({imports: [Lib.forRoot()]})
export class AppModule {}
` } },
  { key: 'doPlain', group: 'declaration-only', label: '参照・forwardRef・forRoot()', files: { 'demo.ts': DECL_ONLY('[Lib, forwardRef(() => Lib), Lib.forRoot()]'), 'lib2.ts': LIB2, 'parts.ts': PARTS }, ng: DO, show: ['demo.d.ts'] },
  { key: 'doShared', group: 'declaration-only', label: 'imports: SHARED', files: { 'demo.ts': DECL_ONLY('SHARED'), 'lib2.ts': LIB2, 'parts.ts': PARTS }, ng: DO, show: ['demo.d.ts'] },
  { key: 'doSpread', group: 'declaration-only', label: 'imports: [...SHARED]', files: { 'demo.ts': DECL_ONLY('[...SHARED]'), 'lib2.ts': LIB2, 'parts.ts': PARTS }, ng: DO, show: ['demo.d.ts'] },
];

const scenes = runScenes(defs, (t) => {
  const a = t.analysis;
  if (!a || !a.mod) return {};
  const r = t.resolution;
  return {
    'mod.kind': ['Global', 'Local', 'Isolated'][a.mod.kind] ?? a.mod.kind,
    'imports（top-level）': a.imports.map((i) => ({ expression: i.expression.getText(), resolvedReferences: i.resolvedReferences.map(refName), hasModuleWithProviders: i.hasModuleWithProviders })),
    'resolution.injectorImports': r && r.injectorImports ? r.injectorImports.map((e) => (e.node ? e.node.getText() : e.value ? e.value.name ?? String(e.value) : e.constructor.name)) : null,
    providersRequiringFactory: a.providersRequiringFactory ? [...a.providersRequiringFactory].map(refName) : null,
  };
});

const script = fs.readFileSync(new URL(import.meta.url), 'utf8');
writeData(process.argv[2], { SCENES: scenes, RECORD_SCRIPT: script }, '第 9 回の記録（手元の記録のスクリプト ch9.mjs を走らせた出力。共通部分 rec.mjs・scene-lib.mjs は第 7 回に載せた）');
for (const s of scenes) console.log(s.key, s.diagnostics.map((d) => d.code + ' ' + d.text.slice(0, 100)).join(' | '));

```

## ここまでの呼び出し

- `NgModuleDecoratorHandler.symbol` — ng\_module/src/handler.ts L751 — *NgModuleSymbol（providers の有無）*
- `NgModuleDecoratorHandler.resolve` — L779 — *local なら何もしない（L783）*
  - `scopeRegistry.getScopeOfModule / getDiagnosticsOfModule` — L787・L790 — *NG6008・NG6007・NG6002 など*
  - `getProviderDiagnostics` — L796 — *NG2005*
  - `組ごとに refsToEmit を選ぶ` — L809〜L876 — *全部なら利用者の式、一部なら参照を 1 つずつ*
  - `exports の NgModule を足す・宣言の selector` — L878〜L906 — *NG2004 は throw*
- `compileFull / compilePartial / compileLocal` — L927 / L958 / L975 — *→ compileNgModule（L1070）で ɵfac・ɵmod・ɵinj*
- `createModuleWithProvidersResolver` — module\_with\_providers.ts L30 — *型引数か、交差型の ngModule*
- `analyzeForDeclarationOnly → transformToTypeTupleExpression` — L1113・L1468 — *typeof・ReturnType・never*

## テストと直し方

- 単体テスト：`annotations/ng_module/test/ng_module_spec.ts` は analyze と local の 6 つの it だけで、resolve と compile\* を直接呼ぶ it はありません（[第 8 回](08-anx-ngmodule-analyze.md)で走らせた 24 件）。
- 結合テスト：`test/ngtsc/ngtsc_spec.ts` の `it('should not allow directives with no selector that are in NgModules')`（:2797）と `it('should throw if ModuleWithProviders is missing its generic type argument')`（:4863）、`local_compilation_spec.ts` の `describe('ng module injector def')`（:554）、`standalone_spec.ts` の `describe('NgModule-side')`（:631）、`declaration_only_emission_spec.ts` の `describe('declaration-only emission')`（:29）。

📄 `ターミナル（../angular で実行）`

```
cd ../angular
pnpm bazel test //packages/compiler-cli/test/ngtsc:ngtsc \
  --nocache_test_results --test_output=all \
  '--test_arg=--filter=should not allow directives with no selector that are in NgModules|should throw if ModuleWithProviders is missing its generic type argument|ng module injector def|NgModule-side|declaration-only emission'
```

📄 `出力（抜粋。2026-12-02 に実行）`

```
==================== Test output for //packages/compiler-cli/test/ngtsc:ngtsc (shard 2 of 4):
Ran 53 of 6599 specs
53 specs, 0 failures
==================== Test output for //packages/compiler-cli/test/ngtsc:ngtsc (shard 4 of 4):
Ran 47 of 6593 specs
47 specs, 0 failures
==================== Test output for //packages/compiler-cli/test/ngtsc:ngtsc (shard 1 of 4):
Ran 55 of 6601 specs
55 specs, 0 failures
==================== Test output for //packages/compiler-cli/test/ngtsc:ngtsc (shard 3 of 4):
Ran 53 of 6599 specs
53 specs, 0 failures
//packages/compiler-cli/test/ngtsc:ngtsc                                 PASSED in 3.1s
```

4 つの shard の合計 208 件（52 個の it × 4 つのファイルシステム）がフィルタに合い、すべて通りました。外れた件数は 6546 件で、総数は 6754 件です。

1. **NG2004 で診断が消えるのを直すなら**

   handler.ts 896 行目の `throw` を、`diagnostics.push(makeDiagnostic(...))` に変えると、908 行目でほかの診断と一緒に返ります。ngtsc\_spec.ts の :2797 の it の隣に、`providers` にファクトリの無いクラスも書いて、NG2004 と NG2005 の両方が出ることを確かめる it を足します。
2. **union の ModuleWithProviders**

   module\_with\_providers.ts 99 行目に `ts.isUnionTypeNode` の分岐を足すか、93〜94 行目のコメントを交差型に直すかのどちらかです。ngtsc\_spec.ts の `describe('unwrapping ModuleWithProviders functions')`（:4782）に、.d.ts で交差型と union の戻り値を書く it を足すと、今の振る舞いを固められます。
3. **declaration-only のスプレッド**

   handler.ts の `transformToTypeTupleExpression`（1468 行目）で、`ts.isSpreadElement(el)` のときは `el.expression` を評価し、配列なら要素を広げます。declaration\_only\_emission\_spec.ts に `imports: [...SHARED]` の it を足します。

## 聞かれそうな質問

**Q. ɵinj の imports に、書いた imports が全部は入らないのはなぜですか？**

ɵinj が要るのは environment の providers を持ち込むものだけだからです。resolve は書いた外の要素ごとに、ディレクティブ・pipe・providers を持ち込まない standalone のコンポーネントを外し、863〜866 行目で全部残れば書いた式を、867〜875 行目で一部なら参照を 1 つずつ書きます。

**Q. partial でコンパイルした NgModule には、なぜ ɵɵsetNgModuleScope が無いのですか？**

968 行目の `compileDeclareNgModuleFromMetadata` が、宣言・imports・exports を `ɵɵngDeclareNgModule` の中に書くからです。それをどう full の形にするか（scope の文を出すか）は、アプリをビルドするときのリンカーが決めます。

**Q. forRoot() の戻り値の型を書かないとどうなりますか？**

同じパッケージで本体が `return` 1 つなら評価できるので動きます。本体の文が 2 つ以上で型も無いと、解き方（`createModuleWithProvidersResolver` が返す関数）に回っても型が無いので諦め、NG1010 になります（デモ）。.d.ts から使われる関数では本体が無いので、`ModuleWithProviders<T>` の型引数が必須で、無ければ NG6005 です。

**Q. experimental-local で NgModule の誤りが出ないのはなぜですか？**

resolve が 783〜785 行目で何もせずに返るからです。スコープを作らないので NG6008・NG2004 は出ず、providers の NG2005 も出ません。ɵinj の imports は書いた式をつなげたもので、何を持ち込むかの選別は実行時の `walkProviderTree` に任されます。

**Q. selector の無いディレクティブを NgModule で宣言すると、なぜエラーなのですか？**

テンプレートの要素に一致させる手段が無いからです。895〜901 行目で NG2004 を投げます。抽象のディレクティブは宣言せず、`extends` して使うか、host directive にします（[第 7 回](07-anx-directive-handler-rest.md)のデモ）。

## 読み終えて

- resolve はスコープの誤りと NG2005 を集め、ɵinj の imports を「書いた外の要素ごとに、全部なら式のまま・一部なら参照を 1 つずつ」で選ぶ
- selector の無い宣言の NG2004 は throw なので、それまでに集めた診断を捨てる
- partial は宣言の列を ɵɵngDeclareNgModule の中に書き、local は resolve を飛ばして書いた式をそのまま ɵinj に並べる
- ModuleWithProviders は型引数か交差型の ngModule から読む。コメントの union は実装されていない
- emitDeclarationOnly は imports と exports を typeof・ReturnType の型の組にする。スプレッドはこの mode でだけ NG11003

---

← 前: [@NgModule を読む：NgModuleDecoratorHandler.analyze](08-anx-ngmodule-analyze.md)  
次: [@Injectable と @Pipe と @Service：injectable.ts・pipe.ts・service.ts と DI の道具](10-anx-injectable-pipe.md) →
