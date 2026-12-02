[目次](../README.md) › [テンプレート型チェックの読み残し：TemplateTypeChecker・記号・帯域外の診断・拡張診断を行で埋める](README.md) › 第 3 回 / 全 12 回

# スコープと import の候補：getPotentialTemplateDirectives から getPotentialImportsFor まで

> checker.ts の後半と api/scope.ts：テンプレートで使えるディレクティブとパイプの一覧、要素のタグと DOM のバインディングの候補、getOwningNgModule、getPotentialImportsFor（足すべき import の候補の作り方）、スコープのデータの組み立て。

angular/angular · 読了 約 13 分 · 発展 · [サイトで読む（デモが動きます）](https://angular-deep-dive-cyan.vercel.app/chapter/tcx-checker-scope)

---

この章では、言語サービスが「このテンプレートで使えるコンポーネントや pipe は何か」「まだ import していないものを足すなら、どの import を書くか」を尋ねる API を読みます。TemplateTypeChecker の後半にある `getPotentialTemplateDirectives`・`getPotentialPipes`・`getPotentialElementTags`・`getElementsInFileScope`・`getOwningNgModule`・`getPotentialImportsFor` と、その結果の形を決める api/scope.ts です。standalone のコンポーネントと NgModule に属するコンポーネントで同じ API を呼んだ記録と並べます。

読む対象は `packages/compiler-cli/src/ngtsc/typecheck/src/checker.ts` の 1162〜1782 行目と 1947 行目以降、`typecheck/api/scope.ts`（157 行）です。これらを呼ぶ側（要素と属性の補完、import を足すコード修正）は[要素と属性の補完の章](../ls/13-ls-attribute-completions.md)と[コード修正の章](../ls/18-ls-code-fixes.md)で、スコープそのもの（NgModule の compilation scope と standalone の imports）は[NgModule のスコープの章](../ngmodule/04-ngmodule-compilation-scope.md)で読みました。

1. [1. TemplateTypeCheckerImpl の状態](01-tcx-checker-state.md)
2. [2. 診断を集めて返す](02-tcx-checker-diagnostics.md)
3. **3. スコープと import の候補**（この章）
4. [4. テンプレートの中を記号に直す](04-tcx-symbols.md)
5. [5. 帯域外（OOB）の診断](05-tcx-oob.md)
6. [6. TCB をどこに書くか](06-tcx-context.md)
7. [7. 補完の候補を出す](07-tcx-completion.md)
8. [8. TCB の小道具](08-tcx-tcb-utils.md)
9. [9. 型チェックの設定と API](09-tcx-api.md)
10. [10. 拡張診断（1）](10-tcx-extended-signal-defer.md)
11. [11. 拡張診断（2）](11-tcx-extended-rest.md)
12. [12. spec と issue](12-tcx-tests-issues.md)

> [!NOTE]
> **ポイント**
>
> 引用は ../angular（8576f161ae4、22.2.0-next.7）の行です。DEMO の記録は npm の `@angular/compiler-cli` 22.2.7 を Node で動かしたものです。checker.ts の関数は 22.2.7 のバンドルと同じ中身でした（[第 1 回](01-tcx-checker-state.md)の DEMO の下に方法）。8576f161ae4 から新しい本家（74961c66242）までに checker.ts と api/scope.ts は変わっていません。

## 1. 結果の形と、スコープの中のディレクティブ

📄 `angular/packages/compiler-cli/src/ngtsc/typecheck/api/scope.ts` L67–105 （▶ の行: 70–71, 76, 81, 86, 91, 96, 104）

```ts
 67 │ /**
 68 │  * Metadata on a directive which is available in a template.
 69 │  */
 70 ▶ export interface PotentialDirective {
 71 ▶   ref: SymbolReference;
 72 │ 
 73 │   /**
 74 │    * The module which declares the directive.
 75 │    */
 76 ▶   ngModule: ClassDeclaration | null;
 77 │ 
 78 │   /**
 79 │    * The selector for the directive or component.
 80 │    */
 81 ▶   selector: string | null;
 82 │ 
 83 │   /**
 84 │    * `true` if this directive is a component.
 85 │    */
 86 ▶   isComponent: boolean;
 87 │ 
 88 │   /**
 89 │    * `true` if this directive is a structural directive.
 90 │    */
 91 ▶   isStructural: boolean;
 92 │ 
 93 │   /**
 94 │    * Whether or not this directive is in scope.
 95 │    */
 96 ▶   isInScope: boolean;
 97 │ 
 98 │   /**
 99 │    * The directive can be exported by multiple modules,
100 │    * collecting all the entry information here.
101 │    *
102 │    * Filter the appropriate entry information when using it to compute the module specifier.
103 │    */
104 ▶   tsCompletionEntryInfos: TsCompletionEntryInfo[] | null;
105 │ }
```

📄 `angular/packages/compiler-cli/src/ngtsc/typecheck/api/scope.ts` L34–65 （▶ の行: 34, 41, 48, 54, 58, 60–64）

```ts
34 ▶ export interface TsCompletionEntryInfo {
35 │   /**
36 │    * Sometimes, the location of the tsCompletionEntry symbol does not match the location of the Angular symbol.
37 │    *
38 │    * For example, the BarComponent is declared in `bar.ts` and exported from there. The `public_api.ts` also
39 │    * reexports the BarComponent from `bar.ts`, so the `tsCompletionEntrySymbolFileName` will be `public_api.ts`.
40 │    */
41 ▶   tsCompletionEntrySymbolFileName: string;
42 │   /**
43 │    * Sometime the component can be exported with a different name than the class name.
44 │    * For example, `export {BarComponent as NewBarComponent} from './bar.component';`
45 │    *
46 │    * Sometimes, the component is exported by the `NgModule`.
47 │    */
48 ▶   tsCompletionEntrySymbolName: string;
49 │ 
50 │   /**
51 │    * This data is from the tsLs completion entry, and
52 │    * will be used in the `ls.getCompletionEntryDetails`.
53 │    */
54 ▶   tsCompletionEntryData?: ts.CompletionEntryData;
55 │ }
56 │ 
57 │ /**
58 ▶  * A reference to a symbol in a source file, without holding heavy AST nodes.
59 │  */
60 ▶ export interface SymbolReference {
61 ▶   filePath: string;
62 ▶   position: number;
63 ▶   name: string;
64 ▶   moduleSpecifier?: string;
65 │ }
```

使えるディレクティブ 1 つは `PotentialDirective` です。71 行目の `ref` は 60〜65 行目の `SymbolReference`（ファイルのパス・名前の位置・名前・推測した module の名前）で、58 行目のコメントのとおり AST の節点を持たない軽い参照です。96 行目の `isInScope` は「もう imports（または NgModule）に入っていて、そのまま使える」か、104 行目の `tsCompletionEntryInfos` は TypeScript の自動 import の候補（34〜55 行目）を、どの名前でどのファイルから export されているかの組で持ちます。1 つのコンポーネントが、再 export や NgModule 経由で何通りにも import できるからです。

📄 `angular/packages/compiler-cli/src/ngtsc/typecheck/api/scope.ts` L107–145 （▶ の行: 110, 116, 121, 135, 137, 140–142, 144）

```ts
107 │ /**
108 │  * Metadata for a pipe which is available in a template.
109 │  */
110 ▶ export interface PotentialPipe {
111 │   ref: SymbolReference;
112 │ 
113 │   /**
114 │    * Name of the pipe.
115 │    */
116 ▶   name: string | null;
117 │ 
118 │   /**
119 │    * Whether or not this pipe is in scope.
120 │    */
121 ▶   isInScope: boolean;
122 │ 
123 │   /**
124 │    * The pipe can be exported by multiple modules,
125 │    * collecting all the entry information here.
126 │    *
127 │    * Filter the appropriate entry information when using it to compute the module specifier.
128 │    */
129 │   tsCompletionEntryInfos: TsCompletionEntryInfo[] | null;
130 │ }
131 │ 
132 │ /**
133 │  * Possible modes in which to look up a potential import.
134 │  */
135 ▶ export enum PotentialImportMode {
136 │   /** Whether an import is standalone is inferred based on its metadata. */
137 ▶   Normal,
138 │ 
139 │   /**
140 ▶    * An import is assumed to be standalone and is imported directly. This is useful for migrations
141 ▶    * where a declaration wasn't standalone when the program was created, but will become standalone
142 ▶    * as a part of the migration.
143 │    */
144 ▶   ForceDirect,
145 │ }
```

📄 `angular/packages/compiler-cli/src/ngtsc/typecheck/api/scope.ts` L14–33 （▶ の行: 18–23, 29–31）

```ts
14 │ /**
15 │  * A PotentialImport for some Angular trait has a TypeScript module specifier, which can be
16 │  * relative, as well as an identifier name.
17 │  */
18 ▶ export interface PotentialImport {
19 ▶   kind: PotentialImportKind;
20 ▶   // If no moduleSpecifier is present, the given symbol name is already in scope.
21 ▶   moduleSpecifier?: string;
22 ▶   symbolName: string;
23 ▶   isForwardReference: boolean;
24 │ }
25 │ 
26 │ /**
27 │  * Which kind of Angular Trait the import targets.
28 │  */
29 ▶ export enum PotentialImportKind {
30 ▶   NgModule,
31 ▶   Standalone,
32 │ }
33 │ 
```

📄 `angular/packages/compiler-cli/src/ngtsc/typecheck/api/scope.ts` L146–157 （▶ の行: 147–149, 152–153）

```ts
146 │ 
147 ▶ export interface DirectiveModuleExportDetails {
148 ▶   moduleSpecifier: string;
149 ▶   exportName: string;
150 │ }
151 │ 
152 ▶ export interface PotentialDirectiveModuleSpecifierResolver {
153 ▶   resolve(
154 │     toImport: Reference<ClassDeclaration>,
155 │     importOn: ts.Node | null,
156 │   ): DirectiveModuleExportDetails | null;
157 │ }
```

pipe は 110 行目の `PotentialPipe` で、pipe の名前（116 行目）を持ちます。足すべき import の 1 つは 18 行目の `PotentialImport` で、20〜21 行目のとおり `moduleSpecifier` が無ければ「その名前はもう見えている（import 文は要らない）」です。135 行目の `PotentialImportMode` の `ForceDirect` は、140〜142 行目のコメントのとおり、standalone への移行の schematics のように「今は standalone ではないが、これから standalone になる」ものを直接 import させるための印です。152〜157 行目の resolver は、言語サービスが TypeScript の自動 import の情報から「どの module からどの名前で」を決めて渡すための口です（5 節）。

### スコープの中のディレクティブ：getTemplateDirectiveInScope

📄 `angular/packages/compiler-cli/src/ngtsc/typecheck/src/checker.ts` L1162–1193 （▶ の行: 1163–1164, 1175, 1178–1179, 1183–1184, 1186–1187, 1190）

```ts
1162 │   private getRefKey(ref: Reference<ClassDeclaration> | SymbolReference): string {
1163 ▶     if ('filePath' in ref) {
1164 ▶       return `${ref.filePath}#${ref.position}`;
1165 │     } else {
1166 │       return `${ref.node.getSourceFile().fileName}#${ref.node.name!.getStart()}`;
1167 │     }
1168 │   }
1169 │ 
1170 │   getPotentialTemplateDirectives(
1171 │     component: ts.ClassDeclaration,
1172 │     tsLs: ts.LanguageService,
1173 │     options: GetPotentialAngularMetaOptions,
1174 │   ): PotentialDirective[] {
1175 ▶     const scope = this.getComponentScope(component);
1176 │ 
1177 │     // Don't resolve directives for selectorless components since they're already in the file.
1178 ▶     if (scope?.kind === ComponentScopeKind.Selectorless) {
1179 ▶       return [];
1180 │     }
1181 │ 
1182 │     const resultingDirectives = new Map<string, PotentialDirective>();
1183 ▶     const directivesInScope = this.getTemplateDirectiveInScope(component);
1184 ▶     const directiveInGlobal = this.getElementsInGlobal(component, tsLs, options);
1185 │     for (const directive of [...directivesInScope, ...directiveInGlobal]) {
1186 ▶       const key = this.getRefKey(directive.ref);
1187 ▶       if (resultingDirectives.has(key)) {
1188 │         continue;
1189 │       }
1190 ▶       resultingDirectives.set(key, directive);
1191 │     }
1192 │     return Array.from(resultingDirectives.values());
1193 │   }
```

`getPotentialTemplateDirectives` は 2 つの一覧をつなぎます。1183 行目のスコープの中（と同じファイル）のものと、1184 行目の「ほかのファイルから import できるもの」（3 節）です。1186〜1190 行目、同じものは `getRefKey`（1162〜1168 行目、「ファイルのパス#名前の位置」）で 1 つにし、先に入った方（スコープの中の方）を残します。1178 行目、selectorless のコンポーネント（selector を書かずにクラス名で使う新しい書き方）は、同じファイルのものを直接使うので空を返します。

📄 `angular/packages/compiler-cli/src/ngtsc/typecheck/src/checker.ts` L1245–1284 （▶ の行: 1247, 1254–1255, 1257–1258, 1263, 1265, 1268–1270, 1277–1278, 1280）

```ts
1245 │     const resultingDirectives = new Map<string, PotentialDirective>();
1246 │ 
1247 ▶     const scope = this.getComponentScope(component);
1248 │ 
1249 │     // Don't resolve directives for selectorless components since they're already in the file.
1250 │     if (scope?.kind === ComponentScopeKind.Selectorless) {
1251 │       return [];
1252 │     }
1253 │ 
1254 ▶     if (scope !== null) {
1255 ▶       const inScopeDirectives = this.getScopeData(component, scope)?.directives ?? [];
1256 │       // First, all in scope directives can be used.
1257 ▶       for (const d of inScopeDirectives) {
1258 ▶         resultingDirectives.set(this.getRefKey(d.ref), d);
1259 │       }
1260 │     }
1261 │ 
1262 │     const typeChecker = this.programDriver.getProgram().getTypeChecker();
1263 ▶     const currentComponentFileName = component.getSourceFile().fileName;
1264 │ 
1265 ▶     // Any additional directives found from the global registry can be used, only includes the directives includes in the current
1266 │     // component file.
1267 │     //
1268 ▶     // This means only the inputs in the decorator are needed to be updated, no need to update the import statement.
1269 ▶     for (const directiveClass of this.localMetaReader.getKnown(MetaKind.Directive)) {
1270 ▶       if (directiveClass.getSourceFile().fileName !== currentComponentFileName) {
1271 │         continue;
1272 │       }
1273 │       const ref = new Reference(directiveClass);
1274 │       const directiveMeta = this.metaReader.getDirectiveMetadata(ref);
1275 │       if (directiveMeta === null) continue;
1276 │       const key = this.getRefKey(ref);
1277 ▶       if (resultingDirectives.has(key)) continue;
1278 ▶       const withScope = this.scopeDataOfDirectiveMeta(typeChecker, directiveMeta);
1279 │       if (withScope === null) continue;
1280 ▶       resultingDirectives.set(key, {...withScope, isInScope: false});
1281 │     }
1282 │ 
1283 │     return Array.from(resultingDirectives.values());
1284 │   }
```

1. **1254〜1260 行目：スコープの依存を全部**

   `getScopeData`（2 節）が作った一覧をそのまま入れます。ここは `isInScope: true` です。
2. **1269〜1281 行目：同じファイルのディレクティブも**

   ファイルの中で見つかった全部のディレクティブ（`localMetaReader.getKnown`）のうち、1270 行目で同じファイルのものだけを、1280 行目で `isInScope: false` として足します。1265〜1268 行目のコメントのとおり、同じファイルなら import 文を足さずに `imports` の配列に名前を書くだけで使えるからです。DEMO の App では、同じファイルの `Local` がここから入ります。

## 2. スコープのデータ：getScopeData と scopeDataOf…Meta

📄 `angular/packages/compiler-cli/src/ngtsc/typecheck/src/checker.ts` L1681–1711 （▶ の行: 1684, 1686, 1688, 1691, 1695, 1699–1702, 1707–1710）

```ts
1681 │     return imports;
1682 │   }
1683 │ 
1684 ▶   private getComponentScope(component: ts.ClassDeclaration): ComponentScope | null {
1685 │     if (!isNamedClassDeclaration(component)) {
1686 ▶       throw new Error(`AssertionError: components must have names`);
1687 │     }
1688 ▶     return this.componentScopeReader.getScopeForComponent(component);
1689 │   }
1690 │ 
1691 ▶   private getScopeData(
1692 │     component: ts.ClassDeclaration,
1693 │     scope: LocalModuleScope | StandaloneScope,
1694 │   ): ScopeData | null {
1695 ▶     if (this.scopeCache.has(component)) {
1696 │       return this.scopeCache.get(component)!;
1697 │     }
1698 │ 
1699 ▶     const dependencies =
1700 ▶       scope.kind === ComponentScopeKind.NgModule
1701 ▶         ? scope.compilation.dependencies
1702 ▶         : scope.dependencies;
1703 │ 
1704 │     const data: ScopeData = {
1705 │       directives: [],
1706 │       pipes: [],
1707 ▶       isPoisoned:
1708 ▶         scope.kind === ComponentScopeKind.NgModule
1709 ▶           ? scope.compilation.isPoisoned
1710 ▶           : scope.isPoisoned,
1711 │     };
```

📄 `angular/packages/compiler-cli/src/ngtsc/typecheck/src/checker.ts` L1712–1728 （▶ の行: 1714–1716, 1718–1719, 1722, 1726）

```ts
1712 │ 
1713 │     const typeChecker = this.programDriver.getProgram().getTypeChecker();
1714 ▶     for (const dep of dependencies) {
1715 ▶       if (dep.kind === MetaKind.Directive) {
1716 ▶         const dirScope = this.scopeDataOfDirectiveMeta(typeChecker, dep);
1717 │         if (dirScope === null) continue;
1718 ▶         data.directives.push({...dirScope, isInScope: true});
1719 ▶       } else if (dep.kind === MetaKind.Pipe) {
1720 │         const pipeScope = this.scopeDataOfPipeMeta(typeChecker, dep);
1721 │         if (pipeScope === null) continue;
1722 ▶         data.pipes.push({...pipeScope, isInScope: true});
1723 │       }
1724 │     }
1725 │ 
1726 ▶     this.scopeCache.set(component, data);
1727 │     return data;
1728 │   }
```

1699〜1702 行目、NgModule に属するコンポーネントは NgModule の `compilation.dependencies`（declarations と imports した module の exports）、standalone は自分の `dependencies`（imports）が元です。どちらにも、そのコンポーネント自身が入ります（DEMO で App の一覧に App、Legacy の一覧に Legacy がある）。1707〜1710 行目の `isPoisoned` は、スコープの計算に失敗した（imports に誤りがある）印で、結果を覚えておくだけで、ここでは使いません。1726 行目でクラスごとに覚えます（[第 1 回](01-tcx-checker-state.md)の `scopeCache`）。

📄 `angular/packages/compiler-cli/src/ngtsc/typecheck/src/checker.ts` L1730–1762 （▶ の行: 1734, 1738–1739, 1744–1746, 1751–1754, 1760）

```ts
1730 │   private scopeDataOfDirectiveMeta(
1731 │     typeChecker: ts.TypeChecker,
1732 │     dep: DirectiveMeta,
1733 │   ): Omit<PotentialDirective, 'isInScope'> | null {
1734 ▶     if (dep.selector === null) {
1735 │       // Skip this directive, it can't be added to a template anyway.
1736 │       return null;
1737 │     }
1738 ▶     const tsSymbol = typeChecker.getSymbolAtLocation(dep.ref.node.name);
1739 ▶     if (!isSymbolWithValueDeclaration(tsSymbol)) {
1740 │       return null;
1741 │     }
1742 │ 
1743 │     let ngModule: ClassDeclaration | null = null;
1744 ▶     const moduleScopeOfDir = this.componentScopeReader.getScopeForComponent(dep.ref.node);
1745 ▶     if (moduleScopeOfDir !== null && moduleScopeOfDir.kind === ComponentScopeKind.NgModule) {
1746 ▶       ngModule = moduleScopeOfDir.ngModule;
1747 │     }
1748 │ 
1749 │     return {
1750 │       ref: {
1751 ▶         filePath: dep.ref.node.getSourceFile().fileName,
1752 ▶         position: dep.ref.node.name!.getStart(),
1753 ▶         name: dep.ref.node.name!.text,
1754 ▶         moduleSpecifier: dep.ref.bestGuessOwningModule?.specifier,
1755 │       },
1756 │       isComponent: dep.isComponent,
1757 │       isStructural: dep.isStructural,
1758 │       selector: dep.selector,
1759 │       ngModule,
1760 ▶       tsCompletionEntryInfos: null,
1761 │     };
1762 │   }
```

📄 `angular/packages/compiler-cli/src/ngtsc/typecheck/src/checker.ts` L1764–1782 （▶ の行: 1768, 1771, 1778–1779）

```ts
1764 │   private scopeDataOfPipeMeta(
1765 │     typeChecker: ts.TypeChecker,
1766 │     dep: PipeMeta,
1767 │   ): Omit<PotentialPipe, 'isInScope'> | null {
1768 ▶     if (!dep.ref.node.name) {
1769 │       return null;
1770 │     }
1771 ▶     return {
1772 │       ref: {
1773 │         filePath: dep.ref.node.getSourceFile().fileName,
1774 │         position: dep.ref.node.name!.getStart(),
1775 │         name: dep.ref.node.name!.text,
1776 │         moduleSpecifier: dep.ref.bestGuessOwningModule?.specifier,
1777 │       },
1778 ▶       name: dep.name,
1779 ▶       tsCompletionEntryInfos: null,
1780 │     };
1781 │   }
1782 │ }
```

1734 行目、selector の無いディレクティブ（抽象的な基底クラスなど）はテンプレートに書けないので除きます。1744〜1747 行目で、そのディレクティブ自身が属する NgModule を引きます。1751〜1754 行目が 1 節の `SymbolReference` で、`moduleSpecifier` は参照の `bestGuessOwningModule`（npm のパッケージから来たものなら、その名前）です。

📄 `angular/packages/compiler-cli/src/ngtsc/typecheck/src/checker.ts` L1195–1221 （▶ の行: 1199, 1206–1207, 1209, 1212, 1215, 1218）

```ts
1195 │   getPotentialPipes(component: ts.ClassDeclaration): PotentialPipe[] {
1196 │     const scope = this.getComponentScope(component);
1197 │ 
1198 │     // Don't resolve pipes for selectorless components since they're already in the file.
1199 ▶     if (scope?.kind === ComponentScopeKind.Selectorless) {
1200 │       return [];
1201 │     }
1202 │ 
1203 │     // Very similar to the above `getPotentialTemplateDirectives`, but on pipes.
1204 │     const typeChecker = this.programDriver.getProgram().getTypeChecker();
1205 │     const resultingPipes = new Map<string, PotentialPipe>();
1206 ▶     if (scope !== null) {
1207 ▶       const inScopePipes = this.getScopeData(component, scope)?.pipes ?? [];
1208 │       for (const p of inScopePipes) {
1209 ▶         resultingPipes.set(this.getRefKey(p.ref), p);
1210 │       }
1211 │     }
1212 ▶     for (const pipeClass of this.localMetaReader.getKnown(MetaKind.Pipe)) {
1213 │       const pipeMeta = this.metaReader.getPipeMetadata(new Reference(pipeClass));
1214 │       if (pipeMeta === null) continue;
1215 ▶       if (resultingPipes.has(this.getRefKey(new Reference(pipeClass)))) continue;
1216 │       const withScope = this.scopeDataOfPipeMeta(typeChecker, pipeMeta);
1217 │       if (withScope === null) continue;
1218 ▶       resultingPipes.set(this.getRefKey(withScope.ref), {...withScope, isInScope: false});
1219 │     }
1220 │     return Array.from(resultingPipes.values());
1221 │   }
```

pipe の一覧は形が似ていますが、1212 行目の「知っている全部の pipe」を、ディレクティブの 1270 行目のような同じファイルの絞り込みなしで足します。DEMO で、どちらのコンポーネントにも shared.ts の `ShoutPipe` が `isInScope: false` で出るのはこのためです。

## 3. ほかのファイルから import できるもの：getElementsInGlobal

📄 `angular/packages/compiler-cli/src/ngtsc/typecheck/src/checker.ts` L1341–1367 （▶ の行: 1346, 1350, 1352, 1356, 1360–1362, 1366）

```ts
1341 │   getElementsInGlobal(
1342 │     component: ts.ClassDeclaration,
1343 │     tsLs: ts.LanguageService,
1344 │     options: GetPotentialAngularMetaOptions,
1345 │   ): PotentialDirective[] {
1346 ▶     // Add the additional directives from the global registry, which are not in scope and in different file with the current
1347 │     // component file.
1348 │     //
1349 │     // This means the inputs and the import statement in the decorator are needed to be updated.
1350 ▶     const tsContext = this.getGlobalTsContext(component);
1351 │ 
1352 ▶     if (tsContext === null) {
1353 │       return [];
1354 │     }
1355 │ 
1356 ▶     if (!options.includeExternalModule) {
1357 │       return [];
1358 │     }
1359 │ 
1360 ▶     const entries = tsLs.getCompletionsAtPosition(tsContext.tcbPath, tsContext.positionInFile, {
1361 ▶       includeSymbol: true,
1362 ▶       includeCompletionsForModuleExports: true,
1363 │     })?.entries;
1364 │ 
1365 │     const typeChecker = this.programDriver.getProgram().getTypeChecker();
1366 ▶     const resultingDirectives = new Map<ClassDeclaration<DeclarationNode>, PotentialDirective>();
1367 │     const currentComponentFileName = component.getSourceFile().fileName;
```

📄 `angular/packages/compiler-cli/src/ngtsc/typecheck/src/checker.ts` L1368–1402 （▶ の行: 1369, 1375, 1379, 1391, 1393–1394, 1399–1400）

```ts
1368 │     for (const {symbol, data} of entries ?? []) {
1369 ▶       const symbolFileName = symbol?.declarations?.[0]?.getSourceFile().fileName;
1370 │       const symbolName = symbol?.name;
1371 │       if (symbolFileName === undefined || symbolName === undefined) {
1372 │         continue;
1373 │       }
1374 │ 
1375 ▶       if (symbolFileName === currentComponentFileName) {
1376 │         continue;
1377 │       }
1378 │ 
1379 ▶       const decl = getClassDeclFromSymbol(symbol, typeChecker);
1380 │ 
1381 │       if (decl === null) {
1382 │         continue;
1383 │       }
1384 │ 
1385 │       const directiveDecls: {
1386 │         meta: DirectiveMeta;
1387 │         ref: Reference<ClassDeclaration>;
1388 │       }[] = [];
1389 │ 
1390 │       const ref = new Reference(decl);
1391 ▶       const directiveMeta = this.metaReader.getDirectiveMetadata(ref);
1392 │ 
1393 ▶       if (directiveMeta?.isStandalone) {
1394 ▶         directiveDecls.push({
1395 │           meta: directiveMeta,
1396 │           ref,
1397 │         });
1398 │       } else {
1399 ▶         const directiveDeclsForNgModule = this.getDirectiveDeclsForNgModule(ref);
1400 ▶         directiveDecls.push(...directiveDeclsForNgModule);
1401 │       }
1402 │ 
```

📄 `angular/packages/compiler-cli/src/ngtsc/typecheck/src/checker.ts` L1403–1438 （▶ の行: 1404–1405, 1407, 1417, 1420, 1426, 1430, 1432–1433）

```ts
1403 │       for (const directiveDecl of directiveDecls) {
1404 ▶         const cachedCompletionEntryInfos =
1405 ▶           resultingDirectives.get(directiveDecl.ref.node)?.tsCompletionEntryInfos ?? [];
1406 │ 
1407 ▶         appendOrReplaceTsEntryInfo(
1408 │           cachedCompletionEntryInfos,
1409 │           {
1410 │             tsCompletionEntryData: data,
1411 │             tsCompletionEntrySymbolFileName: symbolFileName,
1412 │             tsCompletionEntrySymbolName: symbolName,
1413 │           },
1414 │           this.programDriver.getProgram(),
1415 │         );
1416 │ 
1417 ▶         if (resultingDirectives.has(directiveDecl.ref.node)) {
1418 │           const directiveInfo = resultingDirectives.get(directiveDecl.ref.node)!;
1419 │           resultingDirectives.set(directiveDecl.ref.node, {
1420 ▶             ...directiveInfo,
1421 │             tsCompletionEntryInfos: cachedCompletionEntryInfos,
1422 │           });
1423 │           continue;
1424 │         }
1425 │ 
1426 ▶         const withScope = this.scopeDataOfDirectiveMeta(typeChecker, directiveDecl.meta);
1427 │         if (withScope === null) {
1428 │           continue;
1429 │         }
1430 ▶         resultingDirectives.set(directiveDecl.ref.node, {
1431 │           ...withScope,
1432 ▶           isInScope: false,
1433 ▶           tsCompletionEntryInfos: cachedCompletionEntryInfos,
1434 │         });
1435 │       }
1436 │     }
1437 │     return Array.from(resultingDirectives.values());
1438 │   }
```

1. **1350〜1363 行目：TypeScript の自動 import の候補を借りる**

   TCB の `this.` の手前（`getGlobalTsContext`、[第 7 回](07-tcx-completion.md)）で TypeScript の言語サービスに補完を尋ね、`includeCompletionsForModuleExports` で「まだ import していない export」まで出させます。1356 行目、利用者の設定でこれが偽なら何もしません。
2. **1368〜1383 行目：クラスの宣言にたどる**

   同じファイルのものは 1 節で済んでいるので 1375 行目で飛ばし、1379 行目の `getClassDeclFromSymbol`（下）で、再 export や `export default` をたどってクラスの宣言を引きます。
3. **1391〜1401 行目：standalone か、NgModule か**

   standalone のディレクティブならそれ自身、そうでなければ候補を NgModule とみなして、その exports のディレクティブを全部（入れ子の module もたどって、下の 1440〜1475 行目）取り出します。
4. **1403〜1435 行目：同じディレクティブを 1 つにまとめる**

   同じディレクティブに別の自動 import の候補が来たら、1407 行目の `appendOrReplaceTsEntryInfo` で候補の組を足すか差し替え、1417〜1424 行目で記録を更新します。新しいものは 1430〜1434 行目で `isInScope: false` で入れます。

📄 `angular/packages/compiler-cli/src/ngtsc/typecheck/src/checker.ts` L1440–1475 （▶ の行: 1447, 1456–1457, 1459, 1464, 1469–1470）

```ts
1440 │   /**
1441 │    * If the NgModule exports a new module, we need to recursively get its directives.
1442 │    */
1443 │   private getDirectiveDeclsForNgModule(ref: Reference<ClassDeclaration>): {
1444 │     meta: DirectiveMeta;
1445 │     ref: Reference<ClassDeclaration>;
1446 │   }[] {
1447 ▶     const ngModuleMeta = this.metaReader.getNgModuleMetadata(ref);
1448 │     if (ngModuleMeta === null) {
1449 │       return [];
1450 │     }
1451 │     const directiveDecls: {
1452 │       meta: DirectiveMeta;
1453 │       ref: Reference<ClassDeclaration>;
1454 │     }[] = [];
1455 │ 
1456 ▶     for (const moduleExports of ngModuleMeta.exports) {
1457 ▶       const directiveMeta = this.metaReader.getDirectiveMetadata(moduleExports);
1458 │       if (directiveMeta !== null) {
1459 ▶         directiveDecls.push({
1460 │           meta: directiveMeta,
1461 │           ref: moduleExports,
1462 │         });
1463 │       } else {
1464 ▶         const ngModuleMeta = this.metaReader.getNgModuleMetadata(moduleExports);
1465 │         if (ngModuleMeta === null) {
1466 │           continue;
1467 │         }
1468 │         // If the export is an NgModule, we need to recursively get its directives.
1469 ▶         const nestedDirectiveDecls = this.getDirectiveDeclsForNgModule(moduleExports);
1470 ▶         directiveDecls.push(...nestedDirectiveDecls);
1471 │       }
1472 │     }
1473 │ 
1474 │     return directiveDecls;
1475 │   }
```

📄 `angular/packages/compiler-cli/src/ngtsc/typecheck/src/checker.ts` L1947–1983 （▶ の行: 1950, 1956, 1964, 1969–1970, 1974–1975, 1979）

```ts
1947 │ /**
1948 │  * Cached scope information for a component.
1949 │  */
1950 ▶ interface ScopeData {
1951 │   directives: PotentialDirective[];
1952 │   pipes: PotentialPipe[];
1953 │   isPoisoned: boolean;
1954 │ }
1955 │ 
1956 ▶ function getClassDeclFromSymbol(
1957 │   symbol: ts.Symbol | undefined,
1958 │   checker: ts.TypeChecker,
1959 │ ): ClassDeclaration | null {
1960 │   const tsDecl = symbol?.getDeclarations();
1961 │   if (tsDecl === undefined) {
1962 │     return null;
1963 │   }
1964 ▶   let decl = tsDecl.length > 0 ? tsDecl[0] : undefined;
1965 │   if (decl === undefined) {
1966 │     return null;
1967 │   }
1968 │ 
1969 ▶   if (ts.isExportAssignment(decl)) {
1970 ▶     const symbol = checker.getTypeAtLocation(decl.expression).getSymbol();
1971 │     return getClassDeclFromSymbol(symbol, checker);
1972 │   }
1973 │ 
1974 ▶   if (ts.isExportSpecifier(decl)) {
1975 ▶     const symbol = checker.getTypeAtLocation(decl).getSymbol();
1976 │     return getClassDeclFromSymbol(symbol, checker);
1977 │   }
1978 │ 
1979 ▶   if (isNamedClassDeclaration(decl)) {
1980 │     return decl;
1981 │   }
1982 │   return null;
1983 │ }
```

📄 `angular/packages/compiler-cli/src/ngtsc/typecheck/src/checker.ts` L2153–2186 （▶ の行: 2154, 2157–2158, 2167, 2173, 2178, 2181, 2183）

```ts
2153 │ /**
2154 ▶  * Append the ts completion entry into the array only when the new entry's directive
2155 │  * doesn't exist in the array.
2156 │  *
2157 ▶  * If the new entry's directive already exists, and the entry's symbol is the alias of
2158 ▶  * the existing entry, the new entry will replace the existing entry.
2159 │  *
2160 │  */
2161 │ function appendOrReplaceTsEntryInfo(
2162 │   tsEntryInfos: TsCompletionEntryInfo[],
2163 │   newTsEntryInfo: TsCompletionEntryInfo,
2164 │   program: ts.Program,
2165 │ ) {
2166 │   const typeChecker = program.getTypeChecker();
2167 ▶   const newTsEntryInfoSymbol = getSymbolFromTsEntryInfo(newTsEntryInfo, program);
2168 │   if (newTsEntryInfoSymbol === null) {
2169 │     return;
2170 │   }
2171 │ 
2172 │   // Find the index of the first entry that has a matching type.
2173 ▶   const matchedEntryIndex = tsEntryInfos.findIndex((currentTsEntryInfo) => {
2174 │     const currentTsEntrySymbol = getSymbolFromTsEntryInfo(currentTsEntryInfo, program);
2175 │     if (currentTsEntrySymbol === null) {
2176 │       return false;
2177 │     }
2178 ▶     return isSymbolTypeMatch(currentTsEntrySymbol, newTsEntryInfoSymbol, typeChecker);
2179 │   });
2180 │ 
2181 ▶   if (matchedEntryIndex === -1) {
2182 │     // No entry with a matching type was found, so append the new entry.
2183 ▶     tsEntryInfos.push(newTsEntryInfo);
2184 │     return;
2185 │   }
2186 │ 
```

📄 `angular/packages/compiler-cli/src/ngtsc/typecheck/src/checker.ts` L2187–2225 （▶ の行: 2196, 2198, 2205, 2208, 2213, 2217, 2223）

```ts
2187 │   // An entry with a matching type was found at matchedEntryIndex.
2188 │   const matchedEntry = tsEntryInfos[matchedEntryIndex];
2189 │   const matchedEntrySymbol = getSymbolFromTsEntryInfo(matchedEntry, program);
2190 │   if (matchedEntrySymbol === null) {
2191 │     // Should not happen based on the findIndex condition, but check defensively.
2192 │     return;
2193 │   }
2194 │ 
2195 │   // Check if the `matchedEntrySymbol` is an alias of the `newTsEntryInfoSymbol`.
2196 ▶   if (isSymbolAliasOf(matchedEntrySymbol, newTsEntryInfoSymbol, typeChecker)) {
2197 │     // The first type-matching entry is an alias, so replace it.
2198 ▶     tsEntryInfos[matchedEntryIndex] = newTsEntryInfo;
2199 │     return;
2200 │   }
2201 │ 
2202 │   // The new entry's symbol is an alias of the existing entry's symbol.
2203 │   // In this case, we prefer to keep the existing entry that was found first
2204 │   // and do not replace it.
2205 ▶   return;
2206 │ }
2207 │ 
2208 ▶ function getSymbolFromTsEntryInfo(
2209 │   tsInfo: TsCompletionEntryInfo,
2210 │   program: ts.Program,
2211 │ ): ts.Symbol | null {
2212 │   const typeChecker = program.getTypeChecker();
2213 ▶   const sf = program.getSourceFile(tsInfo.tsCompletionEntrySymbolFileName);
2214 │   if (sf === undefined) {
2215 │     return null;
2216 │   }
2217 ▶   const sfSymbol = typeChecker.getSymbolAtLocation(sf);
2218 │   if (sfSymbol === undefined) {
2219 │     return null;
2220 │   }
2221 │ 
2222 │   return (
2223 ▶     typeChecker.tryGetMemberInModuleExports(tsInfo.tsCompletionEntrySymbolName, sfSymbol) ?? null
2224 │   );
2225 │ }
```

📄 `angular/packages/compiler-cli/src/ngtsc/typecheck/src/checker.ts` L2226–2258 （▶ の行: 2231–2232, 2250, 2255–2257）

````ts
2226 │ 
2227 │ function getFirstTypeDeclarationOfSymbol(
2228 │   symbol: ts.Symbol,
2229 │   typeChecker: ts.TypeChecker,
2230 │ ): ts.Declaration | undefined {
2231 ▶   const type = typeChecker.getTypeOfSymbol(symbol);
2232 ▶   return type.getSymbol()?.declarations?.[0];
2233 │ }
2234 │ 
2235 │ /**
2236 │  * Check if the two symbols come from the same type node. For example:
2237 │  *
2238 │  * The `NewBarComponent`'s type node is the `BarComponent`.
2239 │  *
2240 │  * ```
2241 │  * // a.ts
2242 │  * export class BarComponent
2243 │  *
2244 │  * // b.ts
2245 │  * import {BarComponent} from "./a"
2246 │  * const NewBarComponent = BarComponent;
2247 │  * export {NewBarComponent}
2248 │  * ```
2249 │  */
2250 ▶ function isSymbolTypeMatch(
2251 │   first: ts.Symbol,
2252 │   last: ts.Symbol,
2253 │   typeChecker: ts.TypeChecker,
2254 │ ): boolean {
2255 ▶   const firstTypeNode = getFirstTypeDeclarationOfSymbol(first, typeChecker);
2256 ▶   const lastTypeNode = getFirstTypeDeclarationOfSymbol(last, typeChecker);
2257 ▶   return firstTypeNode === lastTypeNode && firstTypeNode !== undefined;
2258 │ }
````

`appendOrReplaceTsEntryInfo` の約束は 2154〜2158 行目のコメントです。同じクラスを指す候補がまだ無ければ足し（2181〜2184 行目）、あるなら、すでにある方が新しい方の別名（`const NewBar = Bar; export {NewBar}` のようなもの）なら 2198 行目で差し替え、そうでなければ先のものを残します（2205 行目）。「同じクラスか」は 2178 行目の `isSymbolTypeMatch`（2250〜2258 行目、型の宣言が同じか）で、候補の記号は 2208〜2225 行目で「そのファイルの export の中の、その名前」として引き直します。この仕組みは 2025-06 の cf55d1bdd42（#61122「Support importing the external module's export about the angular metadata」）・ac1d400306d（#62100）、2025-08 の eeeaadc7e99（#62585「Support to resolve the re-export component」）で順に入りました。

## 4. 要素のタグ・持ち主の NgModule・デコレーター

📄 `angular/packages/compiler-cli/src/ngtsc/typecheck/src/checker.ts` L1477–1512 （▶ の行: 1482–1483, 1488–1489, 1492, 1499–1500, 1506, 1510）

```ts
1477 │   getPotentialElementTags(
1478 │     component: ts.ClassDeclaration,
1479 │     tsLs: ts.LanguageService,
1480 │     options: GetPotentialAngularMetaOptions,
1481 │   ): Map<string, PotentialDirective | null> {
1482 ▶     if (this.elementTagCache.has(component)) {
1483 ▶       return this.elementTagCache.get(component)!;
1484 │     }
1485 │ 
1486 │     const tagMap = new Map<string, PotentialDirective | null>();
1487 │ 
1488 ▶     for (const tag of REGISTRY.allKnownElementNames()) {
1489 ▶       tagMap.set(tag, null);
1490 │     }
1491 │ 
1492 ▶     const potentialDirectives = this.getPotentialTemplateDirectives(component, tsLs, options);
1493 │ 
1494 │     for (const directive of potentialDirectives) {
1495 │       if (directive.selector === null) {
1496 │         continue;
1497 │       }
1498 │ 
1499 ▶       for (const selector of CssSelector.parse(directive.selector)) {
1500 ▶         if (selector.element === null || tagMap.has(selector.element)) {
1501 │           // Skip this directive if it doesn't match an element tag, or if another directive has
1502 │           // already been included with the same element name.
1503 │           continue;
1504 │         }
1505 │ 
1506 ▶         tagMap.set(selector.element, directive);
1507 │       }
1508 │     }
1509 │ 
1510 ▶     this.elementTagCache.set(component, tagMap);
1511 │     return tagMap;
1512 │   }
```

要素のタグの表は、1488〜1490 行目で DOM のスキーマが知っている全部のタグ（値は `null`）を先に入れ、1492 行目の一覧のディレクティブの selector から要素の名前を足します。1500 行目で、もうある名前は上書きしないので、DOM のタグと同じ名前の selector は表に出ません。1482〜1484 行目で、結果をコンポーネントごとに覚えます。ここで 1 つ食い違いがあります。覚える鍵はコンポーネントだけで、引数の `options.includeExternalModule` を見ていません。最初に偽で呼ばれれば外部の候補の無い表が、真で呼ばれれば外部の候補の入った表が、以後どちらの値で呼んでも返ります（DEMO の「キャッシュ」）。言語サービスでは、要素の補完の一覧（language-service/src/completions.ts:770〜772）が利用者の設定の値で、選んだ候補の詳細（同 903〜905 行目）が真で呼ぶので、設定が偽の利用者は詳細の側でも外部の候補を引けません。

📄 `angular/packages/compiler-cli/src/ngtsc/typecheck/src/checker.ts` L1317–1339 （▶ の行: 1320, 1323, 1327–1328, 1334）

```ts
1317 │   getElementsInFileScope(component: ts.ClassDeclaration): Map<string, PotentialDirective | null> {
1318 │     const tagMap = new Map<string, PotentialDirective | null>();
1319 │ 
1320 ▶     const potentialDirectives = this.getTemplateDirectiveInScope(component);
1321 │ 
1322 │     for (const directive of potentialDirectives) {
1323 ▶       if (directive.selector === null) {
1324 │         continue;
1325 │       }
1326 │ 
1327 ▶       for (const selector of CssSelector.parse(directive.selector)) {
1328 ▶         if (selector.element === null || tagMap.has(selector.element)) {
1329 │           // Skip this directive if it doesn't match an element tag, or if another directive has
1330 │           // already been included with the same element name.
1331 │           continue;
1332 │         }
1333 │ 
1334 ▶         tagMap.set(selector.element, directive);
1335 │       }
1336 │     }
1337 │ 
1338 │     return tagMap;
1339 │   }
```

`getElementsInFileScope` は、DOM のタグも外部の候補も含めない版で、1 節の一覧からタグの表を作ります。言語サービスは、import を足さずに使えるタグかを見分けるのに使います（completions.ts:836、semantic\_tokens.ts:96）。

📄 `angular/packages/compiler-cli/src/ngtsc/typecheck/src/checker.ts` L1526–1549 （▶ の行: 1527, 1532–1533, 1535, 1538, 1543）

```ts
1526 │   getPrimaryAngularDecorator(target: ts.ClassDeclaration): ts.Decorator | null {
1527 ▶     this.ensureAllShimsForOneFile(target.getSourceFile());
1528 │ 
1529 │     if (!isNamedClassDeclaration(target)) {
1530 │       return null;
1531 │     }
1532 ▶     const ref = new Reference(target);
1533 ▶     const dirMeta = this.metaReader.getDirectiveMetadata(ref);
1534 │     if (dirMeta !== null) {
1535 ▶       return dirMeta.decorator;
1536 │     }
1537 │ 
1538 ▶     const pipeMeta = this.metaReader.getPipeMetadata(ref);
1539 │     if (pipeMeta !== null) {
1540 │       return pipeMeta.decorator;
1541 │     }
1542 │ 
1543 ▶     const ngModuleMeta = this.metaReader.getNgModuleMetadata(ref);
1544 │     if (ngModuleMeta !== null) {
1545 │       return ngModuleMeta.decorator;
1546 │     }
1547 │ 
1548 │     return null;
1549 │   }
```

📄 `angular/packages/compiler-cli/src/ngtsc/typecheck/src/checker.ts` L1551–1571 （▶ の行: 1556–1558, 1561, 1564, 1570）

```ts
1551 │   getOwningNgModule(component: ts.ClassDeclaration): ts.ClassDeclaration | null {
1552 │     if (!isNamedClassDeclaration(component)) {
1553 │       return null;
1554 │     }
1555 │ 
1556 ▶     const dirMeta = this.metaReader.getDirectiveMetadata(new Reference(component));
1557 ▶     if (dirMeta !== null && dirMeta.isStandalone) {
1558 ▶       return null;
1559 │     }
1560 │ 
1561 ▶     const scope = this.componentScopeReader.getScopeForComponent(component);
1562 │     if (
1563 │       scope === null ||
1564 ▶       scope.kind !== ComponentScopeKind.NgModule ||
1565 │       !isNamedClassDeclaration(scope.ngModule)
1566 │     ) {
1567 │       return null;
1568 │     }
1569 │ 
1570 ▶     return scope.ngModule;
1571 │   }
```

`getPrimaryAngularDecorator` は、1527 行目でまずそのファイルの TCB をそろえ（メタデータを読める状態にするため）、ディレクティブ・pipe・NgModule の順にメタデータを引いてデコレーターを返します。`getOwningNgModule` は、1557 行目で standalone なら `null`、そうでなければ 1561〜1570 行目でスコープが NgModule のときの module を返します。DEMO で App は `null`、Legacy は `LegacyModule` です。

## 5. getPotentialImportsFor：足すべき import の候補

📄 `angular/packages/compiler-cli/src/ngtsc/typecheck/src/checker.ts` L1573–1601 （▶ の行: 1578–1579, 1583–1584, 1586, 1590, 1596–1597, 1601）

```ts
1573 │   private emit(
1574 │     kind: PotentialImportKind,
1575 │     refTo: Reference<ClassDeclaration>,
1576 │     inContext: ts.Node,
1577 │   ): PotentialImport | null {
1578 ▶     const emittedRef = this.refEmitter.emit(refTo, inContext.getSourceFile());
1579 ▶     if (emittedRef.kind === ReferenceEmitKind.Failed) {
1580 │       return null;
1581 │     }
1582 │     const emitted = emittedRef.expression;
1583 ▶     if (emitted instanceof WrappedNodeExpr) {
1584 ▶       if (refTo.node === inContext) {
1585 │         // Suppress self-imports since components do not have to import themselves.
1586 ▶         return null;
1587 │       }
1588 │ 
1589 │       let isForwardReference = false;
1590 ▶       if (emitted.node.getStart() > inContext.getStart()) {
1591 │         const declaration = this.programDriver
1592 │           .getProgram()
1593 │           .getTypeChecker()
1594 │           .getTypeAtLocation(emitted.node)
1595 │           .getSymbol()?.declarations?.[0];
1596 ▶         if (declaration && declaration.getSourceFile() === inContext.getSourceFile()) {
1597 ▶           isForwardReference = true;
1598 │         }
1599 │       }
1600 │       // An appropriate identifier is already in scope.
1601 ▶       return {kind, symbolName: emitted.node.text, isForwardReference};
```

📄 `angular/packages/compiler-cli/src/ngtsc/typecheck/src/checker.ts` L1602–1640 （▶ の行: 1603–1604, 1609–1610, 1625–1627, 1631, 1639）

```ts
1602 │     } else if (
1603 ▶       emitted instanceof ExternalExpr &&
1604 ▶       emitted.value.moduleName !== null &&
1605 │       emitted.value.name !== null
1606 │     ) {
1607 │       return {
1608 │         kind,
1609 ▶         moduleSpecifier: emitted.value.moduleName,
1610 ▶         symbolName: emitted.value.name,
1611 │         isForwardReference: false,
1612 │       };
1613 │     }
1614 │     return null;
1615 │   }
1616 │ 
1617 │   getPotentialImportsFor(
1618 │     toImport: Reference<ClassDeclaration>,
1619 │     inContext: ts.Node,
1620 │     importMode: PotentialImportMode,
1621 │     potentialDirectiveModuleSpecifierResolver?: PotentialDirectiveModuleSpecifierResolver,
1622 │   ): ReadonlyArray<PotentialImport> {
1623 │     const imports: PotentialImport[] = [];
1624 │ 
1625 ▶     const meta =
1626 ▶       this.metaReader.getDirectiveMetadata(toImport) ?? this.metaReader.getPipeMetadata(toImport);
1627 ▶     if (meta === null) {
1628 │       return imports;
1629 │     }
1630 │ 
1631 ▶     /**
1632 │      * When providing completion items, the Angular Language Service only supports displaying
1633 │      * one directive at a time. If a directive is exported by two different modules,
1634 │      * the Language Service will select the first module. To ensure the most appropriate directive
1635 │      * is shown, move the likely one to the top of the import list.
1636 │      *
1637 │      * When providing the code action for the directive. All the imports will show for the developer to choose.
1638 │      */
1639 ▶     let highestImportPriority = -1;
1640 │ 
```

📄 `angular/packages/compiler-cli/src/ngtsc/typecheck/src/checker.ts` L1641–1680 （▶ の行: 1648, 1650–1651, 1653–1654, 1658–1659, 1661, 1665, 1668, 1676–1678）

```ts
1641 │     const collectImports = (
1642 │       emit: PotentialImport | null,
1643 │       moduleSpecifierDetail: DirectiveModuleExportDetails | null,
1644 │     ) => {
1645 │       if (emit === null) {
1646 │         return;
1647 │       }
1648 ▶       imports.push({
1649 │         ...emit,
1650 ▶         moduleSpecifier: moduleSpecifierDetail?.moduleSpecifier ?? emit.moduleSpecifier,
1651 ▶         symbolName: moduleSpecifierDetail?.exportName ?? emit.symbolName,
1652 │       });
1653 ▶       if (moduleSpecifierDetail !== null && highestImportPriority === -1) {
1654 ▶         highestImportPriority = imports.length - 1;
1655 │       }
1656 │     };
1657 │ 
1658 ▶     if (meta.isStandalone || importMode === PotentialImportMode.ForceDirect) {
1659 ▶       const emitted = this.emit(PotentialImportKind.Standalone, toImport, inContext);
1660 │       const moduleSpecifierDetail =
1661 ▶         potentialDirectiveModuleSpecifierResolver?.resolve(toImport, inContext) ?? null;
1662 │       collectImports(emitted, moduleSpecifierDetail);
1663 │     }
1664 │ 
1665 ▶     const exportingNgModules = this.ngModuleIndex.getNgModulesExporting(meta.ref.node);
1666 │     if (exportingNgModules !== null) {
1667 │       for (const exporter of exportingNgModules) {
1668 ▶         const emittedRef = this.emit(PotentialImportKind.NgModule, exporter, inContext);
1669 │         const moduleSpecifierDetail =
1670 │           potentialDirectiveModuleSpecifierResolver?.resolve(exporter, inContext) ?? null;
1671 │         collectImports(emittedRef, moduleSpecifierDetail);
1672 │       }
1673 │     }
1674 │ 
1675 │     // move the import with module specifier from the tsLs to top in the imports array
1676 ▶     if (highestImportPriority > 0) {
1677 ▶       const highImport = imports.splice(highestImportPriority, 1)[0];
1678 ▶       imports.unshift(highImport);
1679 │     }
1680 │ 
```

1. **1578 行目：参照を「その場所から書ける式」にする**

   ngtsc の `ReferenceEmitter`（[参照と import の章](../ngtsc/06-ngtsc-references-imports.md)）に、import したいクラスを、使う側のファイルから書く式に直させます。
2. **1583〜1601 行目：もう見えている名前なら import 文は要らない**

   結果が識別子そのもの（`WrappedNodeExpr`）なら同じファイルにある名前です。1584〜1587 行目、自分自身なら候補にしません。1590〜1599 行目、その名前の宣言が使う側より後ろにあれば `isForwardReference` を立てます（`forwardRef` が要るかの手がかり）。2023-02 の 59c01066544（#48898）で入りました。
3. **1602〜1612 行目：ほかのファイルなら module と名前**

   `ExternalExpr` なら `moduleSpecifier` と名前を返します。
4. **1658〜1663 行目：standalone（か ForceDirect）なら、それ自身**
5. **1665〜1673 行目：それを export している NgModule をすべて**

   `ngModuleIndex.getNgModulesExporting` は、入れ子の再 export もたどって全部の module を返します。DEMO の `Card` は `WidgetsModule` と、それを export する `UiModule` の 2 つです。
6. **1641〜1656 行目と 1676〜1679 行目：resolver の答えを優先して先頭へ**

   言語サービスが渡す resolver が module と名前を決めたら（1650〜1651 行目）、最初のそれを 1676〜1679 行目で先頭に動かします。1631〜1638 行目のコメントのとおり、補完の一覧では先頭の 1 つしか見せないからです。2025-06 の ac1d400306d（#62100）で入りました。

## 6. DEMO：standalone と NgModule で API を呼ぶ

> **🧪 DEMO — スコープと import の候補の API（記録）**
>
> これは記録です。npm の `@angular/compiler-cli` 22.2.7 で、`enableTemplateTypeChecker` を真にした `NgCompiler` を作り、2 つのコンポーネントについて API を呼びました。`tsLs` は、型チェックのプログラムと同じ `ts.SourceFile` を使う `ts.LanguageService` です（違う `ts.SourceFile` にすると、3 節の 1391 行目でメタデータが引けず外部の候補が 0 件になったので、言語サービスと同じく共有させました）。
>
> ▶ [このデモはサイトで動かせます](https://angular-deep-dive-cyan.vercel.app/chapter/tcx-checker-scope)

記録から分かることです。

- App の一覧（外部なし）は App 自身・Badge（imports にある、isInScope: true）・Local（同じファイル、false）です。外部ありにすると、shared.ts の Card と CardTitle が `ngModule: WidgetsModule` で足され、自動 import の候補は `UiModule` と `WidgetsModule` の 2 組です（3 節の 1399 行目と 1407 行目）。
- Legacy の一覧（外部なし）は、LegacyModule のスコープの Card・CardTitle・Legacy で、どれも isInScope: true です。外部ありで、ほかのファイルの standalone の App・Badge・Local が false で足されます。
- 要素のタグは DOM の 232 個に加えて、属性の selector の CardTitle は出ません（1328 行目）。「キャッシュ」の記録では、true で先に作った表に `app-card`（外部の候補）が入り、そのあと false で呼んでも同じ Map が返り、`app-card` が残っています（4 節の食い違い）。
- App に Local を import する候補は、`moduleSpecifier` なし・前方参照（Local は App より後ろで宣言）です。App に App は空（1584 行目）、Legacy に App は `'./app'` からです。Card は Normal なら 2 つの NgModule、ForceDirect なら Card 自身が先頭に加わります。

📄 `記録のスクリプト（rec-lib.mjs と rec-ch3.mjs。手元の作業フォルダで node rec-ch3.mjs <出力>）`

```
// ===== rec-lib.mjs =====
// 「テンプレート型チェックの読み残し」の記録の共通部分。
// 本物の @angular/compiler-cli（npm の公開物）で NgtscProgram を作り、
// 言語サービスと同じく enableTemplateTypeChecker を真にした NgCompiler を作り直して、
// compiler.getTemplateTypeChecker() の各メソッドを呼ぶ。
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
export const ng = await load('@angular/compiler');
export const { NgtscProgram, NgCompiler, freshCompilationTicket, OptimizeFor, SymbolKind, VERSION } = cli;

/** 診断を { code, cat, where, text } にする（NG の番号は -99 を外したもの） */
export function toDiag(d) {
  const raw = String(d.code);
  const code = raw.startsWith('-99') ? 'NG' + raw.slice(3) : 'TS' + raw;
  let where = '';
  if (d.file && d.start !== undefined) {
    const { line, character } = d.file.getLineAndCharacterOfPosition(d.start);
    const text = d.file.text.slice(d.start, d.start + (d.length ?? 0));
    where = `${path.basename(d.file.fileName)}:${line + 1}:${character + 1}「${text}」`;
  }
  const cat = ['Warning', 'Error', 'Suggestion', 'Message'][d.category];
  return { code, cat, where, text: ts.flattenDiagnosticMessageText(d.messageText, '\n') };
}

/** 作業用のフォルダ（node_modules は共用の _pkg を指す）を作る */
export function makeDir() {
  const dir = fs.mkdtempSync(path.join(HERE, 'tmp-'));
  fs.symlinkSync(path.join(PKG, 'node_modules'), path.join(dir, 'node_modules'), 'dir');
  return dir;
}
export function writeFiles(dir, files) {
  for (const [name, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
    fs.writeFileSync(path.join(dir, name), text);
  }
}
export function removeDir(dir) {
  fs.rmSync(dir, { recursive: true, force: true });
}

export function tsOptions(dir, ngOptions = {}) {
  return {
    target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.ES2022,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    experimentalDecorators: true,
    strict: true,
    skipLibCheck: true,
    noEmit: true,
    rootDir: dir,
    strictTemplates: true,
    ...ngOptions,
  };
}

/**
 * 中身が同じなら同じ ts.SourceFile を返す host（言語サービスと同じく、変わらないファイルを
 * 前のプログラムと共有させるため）。cache は複数のビルドで共有する。
 */
export function cachingHost(options, cache) {
  const host = ts.createCompilerHost(options);
  const orig = host.getSourceFile.bind(host);
  host.getSourceFile = (fileName, lang, onError, fresh) => {
    const text = host.readFile(fileName);
    if (text === undefined) return orig(fileName, lang, onError, fresh);
    const hit = cache.get(fileName);
    if (hit && hit.text === text) return hit.sf;
    const sf = orig(fileName, lang, onError, fresh);
    cache.set(fileName, { text, sf });
    return sf;
  };
  return host;
}

/**
 * NgtscProgram を作り、compiler を「enableTemplateTypeChecker = true」の NgCompiler に差し替える。
 * oldNgp を渡すと、NgtscProgram の incremental の道（incrementalFromCompilerTicket）を通る。
 * 2 回目は oldNgp.compiler（差し替えたもの）から enableTemplateTypeChecker を引き継ぐ。
 */
export function makeProgram(dir, roots, options, cache, oldNgp) {
  const host = cachingHost(options, cache);
  const ngp = new NgtscProgram(roots.map((f) => path.join(dir, f)), options, host, oldNgp);
  if (!oldNgp) {
    const old = ngp.compiler;
    const ticket = freshCompilationTicket(
      ngp.getTsProgram(),
      options,
      ngp.incrementalStrategy,
      old.programDriver,
      null,
      /* enableTemplateTypeChecker */ true,
      /* usePoisonedData */ false,
    );
    ngp.compiler = NgCompiler.fromTicket(ticket, ngp.host);
  }
  return ngp;
}

/** 1 回だけのプロジェクトで checker を作る便利関数 */
export function withChecker(files, ngOptions, fn) {
  const dir = makeDir();
  try {
    writeFiles(dir, files);
    const options = tsOptions(dir, ngOptions);
    const roots = Object.keys(files).filter((f) => f.endsWith('.ts'));
    const ngp = makeProgram(dir, roots, options, new Map(), undefined);
    const compiler = ngp.compiler;
    const checker = compiler.getTemplateTypeChecker();
    const sf = (name) => compiler.getCurrentProgram().getSourceFile(path.join(dir, name)) ?? ngp.getTsProgram().getSourceFile(path.join(dir, name));
    const cls = (file, name) => {
      const s = ngp.getTsProgram().getSourceFile(path.join(dir, file));
      return s.statements.find((st) => ts.isClassDeclaration(st) && st.name?.text === name);
    };
    return scrub(fn({ dir, ngp, compiler, checker, sf, cls, options }), dir);
  } finally {
    removeDir(dir);
  }
}

/** 記録に手元のパスを残さない */
export function scrub(value, dir) {
  const s = JSON.stringify(value)
    .split(dir).join('<work>')
    .split(HERE).join('<work>')
    .replace(/\/private\/tmp\/[^"\s]*/g, '<work>')
    .replace(/\/Users\/[^"\s/]+/g, '~');
  return JSON.parse(s);
}

/** テンプレートの R3 AST を歩いて、条件に合う最初の節点を返す */
export function findTmpl(nodes, pred) {
  let found = null;
  const visit = (n) => {
    if (found || n === null || n === undefined) return;
    if (pred(n)) {
      found = n;
      return;
    }
    for (const key of ['children', 'attributes', 'inputs', 'outputs', 'references', 'variables', 'branches', 'cases', 'directives']) {
      const v = n[key];
      if (Array.isArray(v)) v.forEach(visit);
    }
    for (const key of ['empty', 'placeholder', 'loading', 'error', 'item', 'expression', 'value']) {
      if (n[key] && typeof n[key] === 'object' && !Array.isArray(n[key])) visit(n[key]);
    }
  };
  nodes.forEach(visit);
  return found;
}

/** TcbLocation を「ファイル名:位置 の前後の TCB の文字列」にする */
export function showLoc(compiler, loc, width = 28) {
  if (!loc) return null;
  const sf = compiler.getCurrentProgram().getSourceFile(loc.tcbPath);
  const text = sf ? sf.text : '';
  const p = loc.positionInFile;
  const end = loc.endInFile ?? p;
  const before = text.slice(Math.max(0, p - width), p).replace(/\s+/g, ' ');
  const at = (loc.endInFile !== undefined ? text.slice(p, end) : (text.slice(p).match(/^[\w$]+/)?.[0] ?? text.slice(p, p + 1))).replace(/\s+/g, ' ');
  return `${path.basename(loc.tcbPath)}:${p}${loc.endInFile !== undefined ? '-' + loc.endInFile : ''} …${before}⟦${at.slice(0, 40)}⟧`;
}

/** 名前付きで JSON を .data.ts に書く */
export function writeDataTs(file, header, exportsObj) {
  let text = `// 自動生成 — 手で編集しないこと。\n// ${header}\n\n`;
  for (const [name, value] of Object.entries(exportsObj)) {
    text += `export const ${name} = ${JSON.stringify(value, null, 2)} as const;\n\n`;
  }
  fs.writeFileSync(file, text);
}

/**
 * 型チェック用のプログラム（shim を含む）を土台にした ts.LanguageService を作る。
 * getSuggestionDiagnosticsForFile / ForComponent や getPotentialTemplateDirectives が tsLs を要る。
 */
export function makeTsLs(compiler, options) {
  const files = () => compiler.getCurrentProgram().getSourceFiles().filter((s) => !s.isDeclarationFile || !s.fileName.includes('node_modules')).map((s) => s.fileName);
  const host = {
    getCompilationSettings: () => options,
    getScriptFileNames: files,
    getScriptVersion: (f) => String(compiler.getCurrentProgram().getSourceFile(f)?.text.length ?? 0) + ':' + (compiler.getCurrentProgram().getSourceFile(f)?.text ?? '').slice(-40),
    getScriptSnapshot: (f) => {
      const sf = compiler.getCurrentProgram().getSourceFile(f);
      if (sf) return ts.ScriptSnapshot.fromString(sf.text);
      const text = ts.sys.readFile(f);
      return text === undefined ? undefined : ts.ScriptSnapshot.fromString(text);
    },
    getCurrentDirectory: () => options.rootDir,
    getDefaultLibFileName: (o) => ts.getDefaultLibFilePath(o),
    fileExists: (f) => compiler.getCurrentProgram().getSourceFile(f) !== undefined || ts.sys.fileExists(f),
    readFile: (f) => compiler.getCurrentProgram().getSourceFile(f)?.text ?? ts.sys.readFile(f),
    readDirectory: ts.sys.readDirectory,
    directoryExists: ts.sys.directoryExists,
    getDirectories: ts.sys.getDirectories,
  };
  // 言語サービスと同じく、ts.LanguageService のプログラムが checker のプログラムと同じ ts.SourceFile を
  // 使うようにする（ノードが同じでないと、補完の記号からメタデータを引けない）
  const base = ts.createDocumentRegistry();
  const pick = (fileName, args) => compiler.getCurrentProgram().getSourceFile(fileName) ?? base.acquireDocument(fileName, ...args);
  const registry = {
    ...base,
    acquireDocument: (fileName, ...args) => pick(fileName, args),
    acquireDocumentWithKey: (fileName, _path, ...args) => compiler.getCurrentProgram().getSourceFile(fileName) ?? base.acquireDocumentWithKey(fileName, _path, ...args),
    updateDocument: (fileName, ...args) => compiler.getCurrentProgram().getSourceFile(fileName) ?? base.updateDocument(fileName, ...args),
    updateDocumentWithKey: (fileName, _path, ...args) => compiler.getCurrentProgram().getSourceFile(fileName) ?? base.updateDocumentWithKey(fileName, _path, ...args),
    releaseDocument: () => {},
    releaseDocumentWithKey: () => {},
  };
  return ts.createLanguageService(host, registry);
}

/** 診断を詳しく（関連情報・TemplateDiagnostic の欄の有無も）写す */
export function toDiagFull(d) {
  const base = toDiag(d);
  return {
    ...base,
    file: d.file ? path.basename(d.file.fileName.replace(/ \((\w+) template\)$/, '')) + (/ \(\w+ template\)$/.test(d.file.fileName) ? d.file.fileName.match(/ \(\w+ template\)$/)[0] : '') : null,
    typeCheckId: d.typeCheckId ?? null,
    hasSourceFile: Object.hasOwn(d, 'sourceFile'),
    hasComponentFile: Object.hasOwn(d, 'componentFile'),
    reportsDeprecated: d.reportsDeprecated !== undefined,
    related: (d.relatedInformation ?? []).map((r) => {
      let where = '';
      if (r.file && r.start !== undefined) {
        const { line, character } = r.file.getLineAndCharacterOfPosition(r.start);
        where = `${path.basename(r.file.fileName)}:${line + 1}:${character + 1}`;
      }
      return { where, text: ts.flattenDiagnosticMessageText(r.messageText, '\n') };
    }),
  };
}

// ===== rec-ch3.mjs =====
// 第 3 回（tcx-checker-scope）の記録。`node rec-ch3.mjs <出力の .data.ts>`
// standalone のコンポーネントと NgModule のコンポーネントで、スコープと import の候補の API を呼ぶ。
import path from 'node:path';
import { withChecker, makeTsLs, cli, ts, VERSION, writeDataTs } from './rec-lib.mjs';

const FILES = {
  'shared.ts': `import {Component, Directive, NgModule, Pipe} from '@angular/core';

@Component({selector: 'app-badge', template: '<b>!</b>'})
export class Badge {}

@Pipe({name: 'shout'})
export class ShoutPipe {
  transform(v: string) {
    return v.toUpperCase();
  }
}

@Component({selector: 'app-card', standalone: false, template: '<ng-content />'})
export class Card {}

@Directive({selector: '[cardTitle]', standalone: false})
export class CardTitle {}

@NgModule({declarations: [Card, CardTitle], exports: [Card, CardTitle]})
export class WidgetsModule {}

@NgModule({exports: [WidgetsModule]})
export class UiModule {}
`,
  'app.ts': `import {Component, Directive} from '@angular/core';
import {Badge} from './shared';

@Component({
  selector: 'app-root',
  imports: [Badge],
  template: '<app-badge />',
})
export class App {}

@Directive({selector: 'app-local'})
export class Local {}
`,
  'legacy.ts': `import {Component, NgModule} from '@angular/core';
import {WidgetsModule} from './shared';

@Component({selector: 'app-legacy', standalone: false, template: '<app-card />'})
export class Legacy {}

@NgModule({declarations: [Legacy], imports: [WidgetsModule]})
export class LegacyModule {}
`,
};

const dirInfo = (d) => ({
  name: d.ref.name,
  file: path.basename(d.ref.filePath),
  selector: d.selector,
  isComponent: d.isComponent,
  isInScope: d.isInScope,
  ngModule: d.ngModule?.name?.text ?? null,
  tsEntries: d.tsCompletionEntryInfos?.map((e) => `${path.basename(e.tsCompletionEntrySymbolFileName)}#${e.tsCompletionEntrySymbolName}`) ?? null,
});
const pipeInfo = (p) => ({ name: p.ref.name, file: path.basename(p.ref.filePath), pipeName: p.name, isInScope: p.isInScope });
const imp = (i) => ({
  kind: i.kind === cli.PotentialImportKind.Standalone ? 'Standalone' : 'NgModule',
  symbolName: i.symbolName,
  moduleSpecifier: i.moduleSpecifier ?? null,
  isForwardReference: i.isForwardReference,
});

const RECORDED = withChecker(FILES, {}, ({ checker, cls, compiler, options }) => {
  const tsLs = makeTsLs(compiler, options);
  const targets = {
    App: cls('app.ts', 'App'),
    Legacy: cls('legacy.ts', 'Legacy'),
  };
  const candidates = {
    Badge: cls('shared.ts', 'Badge'),
    Card: cls('shared.ts', 'Card'),
    ShoutPipe: cls('shared.ts', 'ShoutPipe'),
    Local: cls('app.ts', 'Local'),
    App: cls('app.ts', 'App'),
  };
  const components = {};
  for (const [name, comp] of Object.entries(targets)) {
    // 先に TCB を作っておく（言語サービスもテンプレートを開いた時点で作っている）
    checker.getDiagnosticsForComponent(comp);
    const inScopeOnly = checker.getPotentialTemplateDirectives(comp, tsLs, { includeExternalModule: false }).map(dirInfo);
    const withExternal = checker.getPotentialTemplateDirectives(comp, tsLs, { includeExternalModule: true }).map(dirInfo);
    const pipes = checker.getPotentialPipes(comp).map(pipeInfo);
    const fileScope = [...checker.getElementsInFileScope(comp)].map(([tag, d]) => ({ tag, directive: d?.ref.name ?? null }));
    const tagsFalse = checker.getPotentialElementTags(comp, tsLs, { includeExternalModule: false });
    const tagsTrue = checker.getPotentialElementTags(comp, tsLs, { includeExternalModule: true });
    const ngTags = (m) => [...m].filter(([, d]) => d !== null).map(([tag, d]) => ({ tag, directive: d.ref.name, isInScope: d.isInScope }));
    const imports = {};
    for (const [cname, c] of Object.entries(candidates)) {
      const ref = new cli.Reference(c);
      imports[cname] = {
        normal: checker.getPotentialImportsFor(ref, comp, cli.PotentialImportMode.Normal).map(imp),
        forceDirect: checker.getPotentialImportsFor(ref, comp, cli.PotentialImportMode.ForceDirect).map(imp),
      };
    }
    components[name] = {
      owningNgModule: checker.getOwningNgModule(comp)?.name?.text ?? null,
      primaryDecorator: checker.getPrimaryAngularDecorator(comp)?.getText().split('\n')[0] ?? null,
      directives: { inScopeOnly, withExternal },
      pipes,
      fileScope,
      elementTags: {
        domTagCount: [...tagsFalse].filter(([, d]) => d === null).length,
        angularTagsFalseFirst: ngTags(tagsFalse),
        secondCallWithTrueIsSameMap: tagsTrue === tagsFalse,
      },
      imports,
    };
  }
  // キャッシュの順を逆にして、もう一度（別のプロジェクトで true を先に呼ぶ）
  return { components };
});

const REVERSED = withChecker(FILES, {}, ({ checker, cls, compiler, options }) => {
  const tsLs = makeTsLs(compiler, options);
  const comp = cls('app.ts', 'App');
  checker.getDiagnosticsForComponent(comp);
  const first = checker.getPotentialElementTags(comp, tsLs, { includeExternalModule: true });
  const second = checker.getPotentialElementTags(comp, tsLs, { includeExternalModule: false });
  const ngTags = (m) => [...m].filter(([, d]) => d !== null).map(([tag, d]) => ({ tag, directive: d.ref.name, isInScope: d.isInScope }));
  return { trueFirst: ngTags(first), thenFalse: ngTags(second), same: first === second };
});

writeDataTs(process.argv[2], `@angular/compiler-cli ${VERSION.full} の TemplateTypeChecker のスコープの API を Node で動かした記録（rec-ch3.mjs）`, {
  RECORDED: { version: VERSION.full, files: FILES, ...RECORDED, reversed: REVERSED },
});
console.log('wrote', process.argv[2]);

```

## テストと直し方

| spec | describe / it | bazel のターゲット |
| --- | --- | --- |
| test/ngtsc/ls\_typecheck\_helpers\_spec.ts | describe `full type checking`（28 行目）の `` supports `getPrimaryAngularDecorator()` ``（36）、`` supports `getOwningNgModule()` ``（101）、`` can retrieve candidate pipes` ``（194）の it `which are out of scope`（195） | `//packages/compiler-cli/test/ngtsc:ngtsc` |
| language-service/test/completions\_spec.ts・code\_fixes\_spec.ts | 言語サービスの補完と import を足すコード修正の側から、この章の API を間接に使う | `//packages/language-service/test:test` |

### 手元で走らせた結果

📄 `ターミナル（../angular で）`

```
cd ../angular
pnpm bazel test //packages/compiler-cli/test/ngtsc:ngtsc --nocache_test_results --test_output=all \
  '--test_arg=--filter=full type checking'
```

📄 `出力（2026-12-03 に実行。抜粋）`

```
//packages/compiler-cli/test/ngtsc:ngtsc（4 つの shard）
7 specs, 0 failures（4 つの shard のそれぞれ）
//packages/compiler-cli/test/ngtsc:ngtsc                                 PASSED in 4.0s
```

4 つの shard に 7 件ずつ、合計 28 件で、7 つの it が仮のファイルシステム 4 種類で走った数です。読んでいて気づいたことが 1 つあります。it `which are out of scope` は two.ts に `TwoCmp` を書いていますが、`getPotentialPipes` に渡すのは one.ts の pipe のクラス `OnePipe` です（ls\_typecheck\_helpers\_spec.ts:220〜222）。`OnePipe` にはコンポーネントのスコープが無いので、2 節の 1206 行目を飛ばして 1212 行目の全部の pipe から `foo-pipe` が入り、期待どおりに通ります。コンポーネントを渡したときにスコープの外の pipe が入ること（1212〜1219 行目）は、この it では確かめていません。DEMO の記録では、コンポーネント（App・Legacy）を渡しても 1212 行目の道で `ShoutPipe` が入っています。

### 直すとしたら

- 4 節の `elementTagCache` は、鍵に `includeExternalModule` を含める（コンポーネント → 真偽 → 表）か、外部の候補を足す前の表だけを覚えて外部の分は毎回足す形になります。固める spec は ls\_typecheck\_helpers\_spec.ts に、同じコンポーネントで false → true の順に呼んで、2 回目にほかのファイルのコンポーネントのタグが入ることを見る it です。ただしこの it は TypeScript の言語サービス（`tsLs`）を要るので、`env.driveTemplateTypeChecker()` の外で作る工夫が要ります。
- `getPotentialImportsFor` と `getPotentialTemplateDirectives` を直接呼ぶ spec は compiler-cli には見当たりません（`grep -rn getPotentialImportsFor packages --include='*spec.ts'` で 0 件）。DEMO の 4 つの場合（standalone・NgModule の入れ子・同じファイルの前方参照・自分自身）は、ls\_typecheck\_helpers\_spec.ts の describe に足せます。

## 聞かれそうな質問

**Q. isInScope が false の候補は、どこから来ますか？**

3 か所です。同じファイルのディレクティブ（1269〜1281 行目）、知っている全部の pipe のうちスコープに無いもの（1212〜1219 行目）、TypeScript の自動 import の候補からたどったほかのファイルのもの（1341〜1438 行目）。最後のものだけが `includeExternalModule` に左右されます。

**Q. NgModule に属するディレクティブを、standalone のコンポーネントで使いたいとき、何を import しろと言われますか？**

それを export している NgModule です。`getPotentialImportsFor` の 1665〜1673 行目が、入れ子の再 export も含めて全部の module を返します（DEMO の Card → WidgetsModule・UiModule）。`ForceDirect` ならディレクティブ自身も先頭に入ります。

**Q. import の候補に moduleSpecifier が無いのは、どういうときですか？**

参照がその場所からすでに名前で書けるとき（同じファイルにある、など）です。1583〜1601 行目で、名前だけを返します。後ろで宣言されていれば `isForwardReference` が真です。

**Q. 要素のタグの補完に、DOM と同じ名前の selector のコンポーネントが出ないのはなぜですか？**

1488〜1490 行目で DOM のタグを先に入れ、1500 行目でもうある名前を上書きしないからです。

**Q. includeExternalModule を変えて getPotentialElementTags を呼び直すと、結果は変わりますか？**

同じ checker のうちは変わりません。1482〜1484 行目がコンポーネントだけを鍵に最初の結果を返すからです（DEMO の「キャッシュ」）。`ts.Program` が変わって checker が作り直されれば、新しく計算されます。

## 読み終えて

- 使える候補は、スコープの依存（isInScope: true）・同じファイルのディレクティブ・全部の pipe・TypeScript の自動 import からたどったほかのファイルのもの、の 4 つから集まる
- 結果は AST を持たない `SymbolReference` と、どこからどの名前で import できるかの組（`tsCompletionEntryInfos`）で返る
- 要素のタグの表は DOM のタグが先で、コンポーネントごとに覚える。覚える鍵が `includeExternalModule` を含まないので、最初の呼び方の結果が残る
- `getPotentialImportsFor` は、standalone なら自身、そうでなければ export している全部の NgModule を、ReferenceEmitter で「書ける形」に直して返す。自分自身は除き、後ろの宣言には前方参照の印を付ける

---

← 前: [診断を集めて返す：getDiagnosticsForFile・ForComponent と非推奨の提案](02-tcx-checker-diagnostics.md)  
次: [テンプレートの中を記号に直す：SymbolBuilder と api/symbols.ts](04-tcx-symbols.md) →
