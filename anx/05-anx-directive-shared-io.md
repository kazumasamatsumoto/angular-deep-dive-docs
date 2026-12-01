[目次](../README.md) › [デコレーターの解析の読み残し：@Component・@Directive・@NgModule・@Injectable の handler を行で埋める](README.md) › 第 5 回 / 全 12 回

# @Directive の共通の解析（2）：inputs・outputs・クエリ・入力の変換

> directive/src/shared.ts の後半と input\_transforms：@Input の options（alias・required・transform）、inputs 配列の文字列、@Output、@ViewChild などのデコレーターのクエリ、継承したメンバー、transform の型の取り出し。

angular/angular · 読了 約 13 分 · 発展 · [サイトで読む（デモが動きます）](https://angular-deep-dive-cyan.vercel.app/chapter/anx-directive-shared-io)

---

この章では、`extractDirectiveMetadata`（directive/src/shared.ts）のうち、入力・出力・クエリを読む関数を 1 つずつ読みます。`@Input` の options（alias・required・transform）と `inputs` 配列の文字列・オブジェクト、`@Output` と `outputs` 配列、`@ViewChild` などのデコレーターのクエリと `queries`、transform の引数の型を .d.ts の `ngAcceptInputType_` にする行です。書き方を変えたときの ɵdir の `inputs`・.d.ts の型・診断を、本物の ngtsc の記録で確かめます。別名で import した `Input` がクエリとの組み合わせの検査をすり抜けることも記録で見ます。

読む対象は `packages/compiler-cli/src/ngtsc/annotations/directive/src/shared.ts` の 491〜881 行目・934〜2016 行目の一部と、`annotations/common/src/input_transforms.ts` です。2 つの入口（`parseInputsArray` と `parseInputFields`）を呼んで 1 つにまとめる行は[@Directive の handler の章](../ngtsc/09-ngtsc-directive-handler.md)の 3-2 節、`input()` などの関数で書く API は[第 6 回](06-anx-signal-apis.md)、クエリの出力（`ɵɵviewQuery`）は[クエリのコンパイルの章](../qry/02-qry-compile.md)、ɵdir の `inputs` の配列の形（`[2, "disabled", "disabled", booleanAttribute]` のフラグ）は[signal の入力のコンパイルの章](../signals/12-signals-input-compile.md)で読みました。

1. [1. @Component を読む](01-anx-component-analyze.md)
2. [2. コンポーネントを解決して書き出す](02-anx-component-resolve.md)
3. [3. templateUrl と styleUrls を読む](03-anx-component-resources.md)
4. [4. @Directive の共通の解析（1）](04-anx-directive-shared-host.md)
5. **5. @Directive の共通の解析（2）**（この章）
6. [6. 関数で書く API を見つける](06-anx-signal-apis.md)
7. [7. DirectiveDecoratorHandler の残り](07-anx-directive-handler-rest.md)
8. [8. @NgModule を読む](08-anx-ngmodule-analyze.md)
9. [9. NgModule を解決して書き出す](09-anx-ngmodule-resolve.md)
10. [10. @Injectable と @Pipe と @Service](10-anx-injectable-pipe.md)
11. [11. handler が共有する道具と診断](11-anx-common-tools.md)
12. [12. spec と issue](12-anx-tests-issues.md)

## 1. inputs 配列

📄 `angular/packages/compiler-cli/src/ngtsc/annotations/directive/src/shared.ts` L1176–1196 （▶ の行: 1180, 1184, 1194–1195）

```ts
1176 │ function parseMappingStringArray(values: string[]) {
1177 │   return values.reduce(
1178 │     (results, value) => {
1179 │       if (typeof value !== 'string') {
1180 ▶         throw new Error('Mapping value must be a string');
1181 │       }
1182 │ 
1183 │       const [bindingPropertyName, fieldName] = parseMappingString(value);
1184 ▶       results[fieldName] = bindingPropertyName;
1185 │       return results;
1186 │     },
1187 │     {} as {[field: string]: string},
1188 │   );
1189 │ }
1190 │ 
1191 │ function parseMappingString(value: string): [bindingPropertyName: string, fieldName: string] {
1192 │   // Either the value is 'field' or 'field: property'. In the first case, `property` will
1193 │   // be undefined, in which case the field name should also be used as the property name.
1194 ▶   const [fieldName, bindingPropertyName] = value.split(':', 2).map((str) => str.trim());
1195 ▶   return [bindingPropertyName ?? fieldName, fieldName];
1196 │ }
```

`'a'` と `'a: alias'` の文字列を分ける関数です。1194 行目、`:` の**左がクラスのフィールド、右がテンプレートで使う名前**で、`split(':', 2)` なので `'a: b: c'` の `c` は黙って捨てられます。前後の空白は落とします。

📄 `angular/packages/compiler-cli/src/ngtsc/annotations/directive/src/shared.ts` L1208–1238 （▶ の行: 1210, 1215, 1217, 1221, 1228, 1230, 1234, 1237）

```ts
1208 │   const inputsField = decoratorMetadata.get('inputs');
1209 │ 
1210 ▶   if (inputsField === undefined) {
1211 │     return {};
1212 │   }
1213 │ 
1214 │   const inputs = {} as Record<string, InputMapping>;
1215 ▶   const inputsArray = evaluator.evaluate(inputsField);
1216 │ 
1217 ▶   if (!Array.isArray(inputsArray)) {
1218 │     throw createValueHasWrongTypeError(
1219 │       inputsField,
1220 │       inputsArray,
1221 ▶       `Failed to resolve @Directive.inputs to an array`,
1222 │     );
1223 │   }
1224 │ 
1225 │   for (let i = 0; i < inputsArray.length; i++) {
1226 │     const value = inputsArray[i];
1227 │ 
1228 ▶     if (typeof value === 'string') {
1229 │       // If the value is a string, we treat it as a mapping string.
1230 ▶       const [bindingPropertyName, classPropertyName] = parseMappingString(value);
1231 │       inputs[classPropertyName] = {
1232 │         bindingPropertyName,
1233 │         classPropertyName,
1234 ▶         required: false,
1235 │         transform: null,
1236 │         // Note: Signal inputs are not allowed with the array form.
1237 ▶         isSignal: false,
1238 │       };
```

📄 `angular/packages/compiler-cli/src/ngtsc/annotations/directive/src/shared.ts` L1239–1265 （▶ の行: 1239, 1241–1243, 1246, 1250, 1254, 1257, 1265）

```ts
1239 ▶     } else if (value instanceof Map) {
1240 │       // If it's a map, we treat it as a config object.
1241 ▶       const name = value.get('name');
1242 ▶       const alias = value.get('alias');
1243 ▶       const required = value.get('required');
1244 │       let transform: DecoratorInputTransform | null = null;
1245 │ 
1246 ▶       if (typeof name !== 'string') {
1247 │         throw createValueHasWrongTypeError(
1248 │           inputsField,
1249 │           name,
1250 ▶           `Value at position ${i} of @Directive.inputs array must have a "name" property`,
1251 │         );
1252 │       }
1253 │ 
1254 ▶       if (value.has('transform')) {
1255 │         const transformValue = value.get('transform');
1256 │ 
1257 ▶         if (!(transformValue instanceof DynamicValue) && !(transformValue instanceof Reference)) {
1258 │           throw createValueHasWrongTypeError(
1259 │             inputsField,
1260 │             transformValue,
1261 │             `Transform of value at position ${i} of @Directive.inputs array must be a function`,
1262 │           );
1263 │         }
1264 │ 
1265 ▶         transform = parseDecoratorInputTransformFunction(
```

📄 `angular/packages/compiler-cli/src/ngtsc/annotations/directive/src/shared.ts` L1266–1293 （▶ の行: 1276, 1278–1279, 1281, 1284, 1288）

```ts
1266 │           clazz,
1267 │           name,
1268 │           transformValue,
1269 │           reflector,
1270 │           refEmitter,
1271 │           compilationMode,
1272 │           emitDeclarationOnly,
1273 │         );
1274 │       }
1275 │ 
1276 ▶       inputs[name] = {
1277 │         classPropertyName: name,
1278 ▶         bindingPropertyName: typeof alias === 'string' ? alias : name,
1279 ▶         required: required === true,
1280 │         // Note: Signal inputs are not allowed with the array form.
1281 ▶         isSignal: false,
1282 │         transform,
1283 │       };
1284 ▶     } else {
1285 │       throw createValueHasWrongTypeError(
1286 │         inputsField,
1287 │         value,
1288 ▶         `@Directive.inputs array can only contain strings or object literals`,
1289 │       );
1290 │     }
1291 │   }
1292 │ 
1293 │   return inputs;
```

1. **1215〜1223 行目：配列に評価する**

   定数やスプレッドで組んだ配列でもかまいません。
2. **1228〜1238 行目：文字列の要素**

   `required` も `transform` も付けられません。1236 行目、`isSignal` は常に `false`（関数の `input()` を配列に書くことはできない。[第 6 回](06-anx-signal-apis.md)）。
3. **1239〜1283 行目：オブジェクトの要素**

   `{name, alias, required, transform}` です。1246 行目、`name` が無ければエラー。1279 行目、`required` は `=== true` なので、`'yes'` のような値は黙って `false` です。1257 行目、`transform` は関数への参照（Reference）か評価できない式（DynamicValue）でなければエラーです。
4. **1284〜1290 行目：それ以外**

   数値などは「can only contain strings or object literals」です。

## 2. @Input のフィールド

`tryParseInputFieldMapping` の最初（1314〜1345 行目、[signal の入力のコンパイルの章](../signals/12-signals-input-compile.md)で引用）は、同じフィールドに `@Input` と `input()` を両方書いたときのエラーです。その続きのデコレーターの側です。

📄 `angular/packages/compiler-cli/src/ngtsc/annotations/directive/src/shared.ts` L1346–1380 （▶ の行: 1348–1349, 1352, 1357, 1359–1360, 1364, 1373–1376, 1379）

```ts
1346 │ 
1347 │   // Check `@Input` case.
1348 ▶   if (decorator !== null) {
1349 ▶     if (decorator.args !== null && decorator.args.length > 1) {
1350 │       throw new FatalDiagnosticError(
1351 │         ErrorCode.DECORATOR_ARITY_WRONG,
1352 ▶         decorator.node,
1353 │         `@${decorator.name} can have at most one argument, got ${decorator.args.length} argument(s)`,
1354 │       );
1355 │     }
1356 │ 
1357 ▶     const optionsNode =
1358 │       decorator.args !== null && decorator.args.length === 1 ? decorator.args[0] : undefined;
1359 ▶     const options = optionsNode !== undefined ? evaluator.evaluate(optionsNode) : null;
1360 ▶     const required = options instanceof Map ? options.get('required') === true : false;
1361 │ 
1362 │     // To preserve old behavior: Even though TypeScript types ensure proper options are
1363 │     // passed, we sanity check for unsupported values here again.
1364 ▶     if (options !== null && typeof options !== 'string' && !(options instanceof Map)) {
1365 │       throw createValueHasWrongTypeError(
1366 │         decorator.node,
1367 │         options,
1368 │         `@${decorator.name} decorator argument must resolve to a string or an object literal`,
1369 │       );
1370 │     }
1371 │ 
1372 │     let alias: string | null = null;
1373 ▶     if (typeof options === 'string') {
1374 ▶       alias = options;
1375 ▶     } else if (options instanceof Map && typeof options.get('alias') === 'string') {
1376 ▶       alias = options.get('alias') as string;
1377 │     }
1378 │ 
1379 ▶     const publicInputName = alias ?? classPropertyName;
1380 │ 
```

📄 `angular/packages/compiler-cli/src/ngtsc/annotations/directive/src/shared.ts` L1381–1411 （▶ の行: 1382, 1385, 1389, 1393, 1405, 1407–1409）

```ts
1381 │     let transform: DecoratorInputTransform | null = null;
1382 ▶     if (options instanceof Map && options.has('transform')) {
1383 │       const transformValue = options.get('transform');
1384 │ 
1385 ▶       if (!(transformValue instanceof DynamicValue) && !(transformValue instanceof Reference)) {
1386 │         throw createValueHasWrongTypeError(
1387 │           optionsNode!,
1388 │           transformValue,
1389 ▶           `Input transform must be a function`,
1390 │         );
1391 │       }
1392 │ 
1393 ▶       transform = parseDecoratorInputTransformFunction(
1394 │         clazz,
1395 │         classPropertyName,
1396 │         transformValue,
1397 │         reflector,
1398 │         refEmitter,
1399 │         compilationMode,
1400 │         emitDeclarationOnly,
1401 │       );
1402 │     }
1403 │ 
1404 │     return {
1405 ▶       isSignal: false,
1406 │       classPropertyName,
1407 ▶       bindingPropertyName: publicInputName,
1408 ▶       transform,
1409 ▶       required,
1410 │     };
1411 │   }
```

1357〜1359 行目、引数を評価して、文字列なら 1373〜1374 行目で別名、Map（`{alias, required, transform}`）ならその中を読みます。1364〜1370 行目は 1362〜1363 行目のコメントのとおり「型が正しければ来ないが、念のため」の検査です。1360 行目の `required` も `=== true` です。DEMO の「@Input の 4 つの書き方」で、ɵdir の `inputs` は `plain: "plain"`（別名なし・フラグなしは文字列だけ）、`aliased: [0, "aliasName", "aliased"]`、`needed: [0, "req", "needed"]`（required は JS に出ない）、`disabled: [2, "disabled", "disabled", booleanAttribute]`（2 は「transform あり」のフラグ）です。required は .d.ts の `"required": true` にだけ出ます。

📄 `angular/packages/compiler-cli/src/ngtsc/annotations/directive/src/shared.ts` L1439–1470 （▶ の行: 1442, 1444, 1455, 1459–1461, 1463, 1465–1466, 1469）

```ts
1439 │   const inputs = {} as Record<string, InputMapping>;
1440 │   const bindings = new Map<string, ClassMember>();
1441 │ 
1442 ▶   for (const member of members) {
1443 │     const classPropertyName = member.name;
1444 ▶     const inputMapping = tryParseInputFieldMapping(
1445 │       clazz,
1446 │       member,
1447 │       evaluator,
1448 │       reflector,
1449 │       importTracker,
1450 │       isCore,
1451 │       refEmitter,
1452 │       compilationMode,
1453 │       emitDeclarationOnly,
1454 │     );
1455 ▶     if (inputMapping === null) {
1456 │       continue;
1457 │     }
1458 │ 
1459 ▶     const bindingPropertyName = inputMapping.bindingPropertyName;
1460 ▶     if (bindings.has(bindingPropertyName)) {
1461 ▶       const firstMember = bindings.get(bindingPropertyName)!;
1462 │       throw new FatalDiagnosticError(
1463 ▶         ErrorCode.DUPLICATE_BINDING_NAME,
1464 │         member.node ?? clazz,
1465 ▶         `Input '${bindingPropertyName}' is bound to both '${firstMember.name}' and '${member.name}'.`,
1466 ▶         [makeRelatedInformation(firstMember.node ?? clazz, `The first binding is declared here.`)],
1467 │       );
1468 │     }
1469 ▶     bindings.set(bindingPropertyName, member);
1470 │ 
```

クラスのメンバーを全部回して入力を集めます。1460〜1468 行目、テンプレートでの名前（`bindingPropertyName`）が同じ入力が 2 つあれば NG1054（`DUPLICATE_BINDING_NAME`）です。2025-12-10 の 03db2aefaa8（#65844、BREAKING CHANGE）で入りました。それまでは片方が黙って勝っていました。続く 1471〜1477 行目が static のメンバーの NG1100、1479〜1486 行目が `input()` と `inputs` 配列の衝突です（signal の入力のコンパイルの章で引用）。

> [!NOTE]
> **ポイント**
>
> この重複の検査は**フィールドどうし**だけです。`inputs: ['x: fromArray']` と `@Input('fromField') x` のように配列とデコレーターに同じフィールドを書くと、222 行目の `{...inputsFromMeta, ...inputsFromFields}` で配列の側が黙って上書きされます（DEMO の「配列と @Input に同じフィールド」で ɵdir は `x: [0, "fromField", "x"]` だけ）。`input()` の側だけは 1480 行目でこの組み合わせを NG1051 にしています。

## 3. transform の引数の型を取り出す

`@Input({transform: f})` の `f` の第 1 引数の型が、テンプレートから渡せる値の型になります。それを .d.ts に書くために、ngtsc は関数の型を読みます。

📄 `angular/packages/compiler-cli/src/ngtsc/annotations/directive/src/shared.ts` L1581–1602 （▶ の行: 1584–1586, 1598–1600）

```ts
1581 │   // In local compilation mode we can skip type checking the function args. This is because usually
1582 │   // the type check is done in a separate build which runs in full compilation mode. So here we skip
1583 │   // all the diagnostics.
1584 ▶   if (compilationMode === CompilationMode.LOCAL) {
1585 ▶     const node =
1586 ▶       value instanceof Reference ? value.getIdentityIn(clazz.getSourceFile()) : value.node;
1587 │ 
1588 │     // This should never be null since we know the reference originates
1589 │     // from the same file, but we null check it just in case.
1590 │     if (node === null) {
1591 │       throw createValueHasWrongTypeError(
1592 │         value.node,
1593 │         value,
1594 │         'Input transform function could not be referenced',
1595 │       );
1596 │     }
1597 │ 
1598 ▶     return {
1599 ▶       node,
1600 ▶       type: new Reference(ts.factory.createKeywordTypeNode(ts.SyntaxKind.UnknownKeyword)),
1601 │     };
1602 │   }
```

ローカルのコンパイルでは型を読まず、1600 行目で `unknown` にします（1581〜1583 行目：型の検査は全体のビルドが別にする）。その前の 1514〜1580 行目は宣言だけを出す設定（`emitDeclarationOnly`）の道で、関数の式から引数の型の node を写すか、2282〜2291 行目の名前の形にして `Parameters<typeof f>[0]` の型を組み立てます。

📄 `angular/packages/compiler-cli/src/ngtsc/annotations/directive/src/shared.ts` L2282–2291 （▶ の行: 2283, 2286, 2288, 2290）

```ts
2282 │ function expressionToEntityName(expr: ts.Expression): ts.EntityName | null {
2283 ▶   if (ts.isIdentifier(expr)) {
2284 │     return expr;
2285 │   }
2286 ▶   if (ts.isPropertyAccessExpression(expr) && ts.isIdentifier(expr.name)) {
2287 │     const left = expressionToEntityName(expr.expression);
2288 ▶     return left === null ? null : ts.factory.createQualifiedName(left, expr.name);
2289 │   }
2290 ▶   return null;
2291 │ }
```

📄 `angular/packages/compiler-cli/src/ngtsc/annotations/directive/src/shared.ts` L1604–1640 （▶ の行: 1604, 1606, 1610, 1614, 1618, 1626, 1629, 1631, 1635, 1640）

```ts
1604 ▶   const definition = reflector.getDefinitionOfFunction(value.node);
1605 │ 
1606 ▶   if (definition === null) {
1607 │     throw createValueHasWrongTypeError(value.node, value, 'Input transform must be a function');
1608 │   }
1609 │ 
1610 ▶   if (definition.typeParameters !== null && definition.typeParameters.length > 0) {
1611 │     throw createValueHasWrongTypeError(
1612 │       value.node,
1613 │       value,
1614 ▶       'Input transform function cannot be generic',
1615 │     );
1616 │   }
1617 │ 
1618 ▶   if (definition.signatureCount > 1) {
1619 │     throw createValueHasWrongTypeError(
1620 │       value.node,
1621 │       value,
1622 │       'Input transform function cannot have multiple signatures',
1623 │     );
1624 │   }
1625 │ 
1626 ▶   const members = reflector.getMembersOfClass(clazz);
1627 │ 
1628 │   for (const member of members) {
1629 ▶     const conflictingName = `ngAcceptInputType_${classPropertyName}`;
1630 │ 
1631 ▶     if (member.name === conflictingName && member.isStatic) {
1632 │       throw new FatalDiagnosticError(
1633 │         ErrorCode.CONFLICTING_INPUT_TRANSFORM,
1634 │         value.node,
1635 ▶         `Class cannot have both a transform function on Input ${classPropertyName} and a static member called ${conflictingName}`,
1636 │       );
1637 │     }
1638 │   }
1639 │ 
1640 ▶   const node = value instanceof Reference ? value.getIdentityIn(clazz.getSourceFile()) : value.node;
```

📄 `angular/packages/compiler-cli/src/ngtsc/annotations/directive/src/shared.ts` L1652–1688 （▶ の行: 1655–1656, 1660, 1663, 1668, 1676, 1684, 1686–1687）

```ts
1652 │   // Skip over `this` parameters since they're typing the context, not the actual parameter.
1653 │   // `this` parameters are guaranteed to be first if they exist, and the only to distinguish them
1654 │   // is using the name, TS doesn't have a special AST for them.
1655 ▶   const firstParam =
1656 ▶     definition.parameters[0]?.name === 'this' ? definition.parameters[1] : definition.parameters[0];
1657 │ 
1658 │   // Treat functions with no arguments as `unknown` since returning
1659 │   // the same value from the transform function is valid.
1660 ▶   if (!firstParam) {
1661 │     return {
1662 │       node,
1663 ▶       type: new Reference(ts.factory.createKeywordTypeNode(ts.SyntaxKind.UnknownKeyword)),
1664 │     };
1665 │   }
1666 │ 
1667 │   // This should be caught by `noImplicitAny` already, but null check it just in case.
1668 ▶   if (!firstParam.type) {
1669 │     throw createValueHasWrongTypeError(
1670 │       value.node,
1671 │       value,
1672 │       'Input transform function first parameter must have a type',
1673 │     );
1674 │   }
1675 │ 
1676 ▶   if (firstParam.node.dotDotDotToken) {
1677 │     throw createValueHasWrongTypeError(
1678 │       value.node,
1679 │       value,
1680 │       'Input transform function first parameter cannot be a spread parameter',
1681 │     );
1682 │   }
1683 │ 
1684 ▶   assertEmittableInputType(firstParam.type, clazz.getSourceFile(), reflector, refEmitter);
1685 │ 
1686 ▶   const viaModule = value instanceof Reference ? value.bestGuessOwningModule : null;
1687 ▶   return {node, type: new Reference(firstParam.type, viaModule)};
1688 │ }
```

1. **1604〜1624 行目：関数の形を確かめる**

   reflector で関数の宣言を読み、総称の関数（`<T>(v: T) => T`）と、多重定義（シグネチャが 2 つ以上）を断ります。.d.ts に 1 つの型として書けないからです。DEMO の「transform が総称関数」は NG1010 です。
2. **1626〜1638 行目：手書きの ngAcceptInputType\_ と衝突**

   transform が導入される前の書き方（static な `ngAcceptInputType_x` を手で書く）と同居すると NG2020（`CONFLICTING_INPUT_TRANSFORM`）です。
3. **1655〜1665 行目：第 1 引数**

   `this` の型の引数は飛ばし、引数が無ければ `unknown`（何でも渡せる）です。
4. **1668〜1684 行目：型が書いてあり、このファイルから参照できるか**

   型の注釈が無い・`...rest` ならエラー。1684 行目でその型を .d.ts に書けるかを確かめます。

📄 `angular/packages/compiler-cli/src/ngtsc/annotations/directive/src/shared.ts` L1700–1735 （▶ の行: 1701–1702, 1708–1709, 1721–1722, 1724, 1726, 1733）

```ts
1700 │   (function walk(node: ts.Node) {
1701 ▶     if (ts.isTypeReferenceNode(node) && ts.isIdentifier(node.typeName)) {
1702 ▶       const declaration = reflector.getDeclarationOfIdentifier(node.typeName);
1703 │ 
1704 │       if (declaration !== null) {
1705 │         // If the type is declared in a different file, we have to check that it can be imported
1706 │         // into the context file. If they're in the same file, we need to verify that they're
1707 │         // exported, otherwise TS won't emit it to the .d.ts.
1708 ▶         if (declaration.node.getSourceFile() !== contextFile) {
1709 ▶           const emittedType = refEmitter.emit(
1710 │             new Reference(
1711 │               declaration.node,
1712 │               declaration.viaModule === AmbientImport ? AmbientImport : null,
1713 │             ),
1714 │             contextFile,
1715 │             ImportFlags.NoAliasing |
1716 │               ImportFlags.AllowTypeImports |
1717 │               ImportFlags.AllowRelativeDtsImports |
1718 │               ImportFlags.AllowAmbientReferences,
1719 │           );
1720 │ 
1721 ▶           assertSuccessfulReferenceEmit(emittedType, node, 'type');
1722 ▶         } else if (!reflector.isStaticallyExported(declaration.node)) {
1723 │           throw new FatalDiagnosticError(
1724 ▶             ErrorCode.SYMBOL_NOT_EXPORTED,
1725 │             type,
1726 ▶             `Symbol must be exported in order to be used as the type of an Input transform function`,
1727 │             [makeRelatedInformation(declaration.node, `The symbol is declared here.`)],
1728 │           );
1729 │         }
1730 │       }
1731 │     }
1732 │ 
1733 ▶     node.forEachChild(walk);
1734 │   })(type);
1735 │ }
```

型の中の名前を全部たどり（1733 行目）、ほかのファイルの型なら 1709 行目で import を作れるかを、同じファイルの型なら 1722 行目で export されているかを見ます。export されていない interface を使うと NG3001（`SYMBOL_NOT_EXPORTED`）で、DEMO の「transform の引数の型が export されていない」です。.d.ts に `ngAcceptInputType_value: Raw` と書くと、export されていない `Raw` を使う側が読めないからです。

📄 `angular/packages/compiler-cli/src/ngtsc/annotations/common/src/input_transforms.ts` L16–29 （▶ の行: 21, 24, 26–29）

```ts
16 │ export function compileInputTransformFields(
17 │   inputs: ClassPropertyMapping<InputMapping>,
18 │ ): CompileResult[] {
19 │   const extraFields: CompileResult[] = [];
20 │ 
21 ▶   for (const input of inputs) {
22 │     // Note: Signal inputs capture their transform `WriteT` as part of the `InputSignal`.
23 │     // Such inputs will not have a `transform` captured and not generate coercion members.
24 ▶     if (input.transform) {
25 │       extraFields.push({
26 ▶         name: `ngAcceptInputType_${input.classPropertyName}`,
27 ▶         type: input.transform.type.synthetic
28 ▶           ? new outputAst.ExpressionType(new outputAst.WrappedNodeExpr(input.transform.type.node))
29 ▶           : outputAst.transplantedType(input.transform.type),
```

compile のときにこの型を static なフィールドにするのが `compileInputTransformFields` です（3 つの compile のどれもが呼ぶ。[第 2 回](02-anx-component-resolve.md)）。26 行目の名前 `ngAcceptInputType_フィールド名` で、初期値が無いので JS には出ず .d.ts にだけ出ます。DEMO の `static ngAcceptInputType_disabled: unknown;` は、`booleanAttribute(value: unknown)` の引数の型です。

## 4. 出力

📄 `angular/packages/compiler-cli/src/ngtsc/annotations/directive/src/shared.ts` L1879–1886 （▶ の行: 1884–1885）

```ts
1879 │ /** Parses the `outputs` array of a directive/component. */
1880 │ function parseOutputsArray(
1881 │   directive: Map<string, ts.Expression>,
1882 │   evaluator: PartialEvaluator,
1883 │ ): Record<string, string> {
1884 ▶   const metaValues = parseFieldStringArrayValue(directive, 'outputs', evaluator);
1885 ▶   return metaValues ? parseMappingStringArray(metaValues) : EMPTY_OBJECT;
1886 │ }
```

📄 `angular/packages/compiler-cli/src/ngtsc/annotations/directive/src/shared.ts` L934–955 （▶ の行: 939, 945–946, 950）

```ts
934 │ export function parseFieldStringArrayValue(
935 │   directive: Map<string, ts.Expression>,
936 │   field: string,
937 │   evaluator: PartialEvaluator,
938 │ ): null | string[] {
939 ▶   if (!directive.has(field)) {
940 │     return null;
941 │   }
942 │ 
943 │   // Resolve the field of interest from the directive metadata to a string[].
944 │   const expression = directive.get(field)!;
945 ▶   const value = evaluator.evaluate(expression);
946 ▶   if (!isStringArrayOrDie(value, field, expression)) {
947 │     throw createValueHasWrongTypeError(
948 │       expression,
949 │       value,
950 ▶       `Failed to resolve @Directive.${field} to a string array`,
951 │     );
952 │   }
953 │ 
954 │   return value;
955 │ }
```

`outputs` 配列は文字列だけで（946 行目）、入力のようなオブジェクトの形はありません。`'done: finished'` は 1 節の関数で `{done: 'finished'}` になります。

📄 `angular/packages/compiler-cli/src/ngtsc/annotations/directive/src/shared.ts` L1888–1922 （▶ の行: 1903–1905, 1907, 1911, 1915, 1919）

```ts
1888 │ /** Parses the class members that are outputs. */
1889 │ function parseOutputFields(
1890 │   clazz: ClassDeclaration,
1891 │   classDecorator: Decorator,
1892 │   members: ClassMember[],
1893 │   isCore: boolean,
1894 │   reflector: ReflectionHost,
1895 │   importTracker: ImportedSymbolsTracker,
1896 │   evaluator: PartialEvaluator,
1897 │   outputsFromMeta: Record<string, string>,
1898 │ ): Record<string, string> {
1899 │   const outputs = {} as Record<string, string>;
1900 │   const bindings = new Map<string, ClassMember>();
1901 │ 
1902 │   for (const member of members) {
1903 ▶     const decoratorOutput = tryParseDecoratorOutput(member, evaluator, isCore);
1904 ▶     const initializerOutput = tryParseInitializerBasedOutput(member, reflector, importTracker);
1905 ▶     const modelMapping = tryParseSignalModelMapping(member, reflector, importTracker);
1906 │ 
1907 ▶     if (decoratorOutput !== null && initializerOutput !== null) {
1908 │       throw new FatalDiagnosticError(
1909 │         ErrorCode.INITIALIZER_API_WITH_DISALLOWED_DECORATOR,
1910 │         decoratorOutput.decorator.node,
1911 ▶         `Using "@Output" with "output()" is not allowed.`,
1912 │       );
1913 │     }
1914 │ 
1915 ▶     if (decoratorOutput !== null && modelMapping !== null) {
1916 │       throw new FatalDiagnosticError(
1917 │         ErrorCode.INITIALIZER_API_WITH_DISALLOWED_DECORATOR,
1918 │         decoratorOutput.decorator.node,
1919 ▶         `Using @Output with a model input is not allowed.`,
1920 │       );
1921 │     }
1922 │ 
```

📄 `angular/packages/compiler-cli/src/ngtsc/annotations/directive/src/shared.ts` L1923–1972 （▶ の行: 1925, 1929, 1935, 1937, 1939, 1942, 1945, 1950, 1958, 1960, 1965, 1969）

```ts
1923 │     const queryNode =
1924 │       decoratorOutput?.decorator.node ?? initializerOutput?.call ?? modelMapping?.call;
1925 ▶     if (queryNode !== undefined && member.isStatic) {
1926 │       throw new FatalDiagnosticError(
1927 │         ErrorCode.INCORRECTLY_DECLARED_ON_STATIC_MEMBER,
1928 │         queryNode,
1929 ▶         `Output is incorrectly declared on a static class member.`,
1930 │       );
1931 │     }
1932 │ 
1933 │     let bindingPropertyName: string;
1934 │ 
1935 ▶     if (decoratorOutput !== null) {
1936 │       bindingPropertyName = decoratorOutput.metadata.bindingPropertyName;
1937 ▶     } else if (initializerOutput !== null) {
1938 │       bindingPropertyName = initializerOutput.metadata.bindingPropertyName;
1939 ▶     } else if (modelMapping !== null) {
1940 │       bindingPropertyName = modelMapping.output.bindingPropertyName;
1941 │     } else {
1942 ▶       continue;
1943 │     }
1944 │ 
1945 ▶     if (bindings.has(bindingPropertyName)) {
1946 │       const firstMember = bindings.get(bindingPropertyName)!;
1947 │       throw new FatalDiagnosticError(
1948 │         ErrorCode.DUPLICATE_BINDING_NAME,
1949 │         member.node ?? clazz,
1950 ▶         `Output '${bindingPropertyName}' is bound to both '${firstMember.name}' and '${member.name}'.`,
1951 │         [makeRelatedInformation(firstMember.node ?? clazz, `The first binding is declared here.`)],
1952 │       );
1953 │     }
1954 │     bindings.set(bindingPropertyName, member);
1955 │ 
1956 │     // Validate that initializer-based outputs are not accidentally declared
1957 │     // in the `outputs` class metadata.
1958 ▶     if (
1959 │       (initializerOutput !== null || modelMapping !== null) &&
1960 ▶       Object.hasOwn(outputsFromMeta, member.name)
1961 │     ) {
1962 │       throw new FatalDiagnosticError(
1963 │         ErrorCode.INITIALIZER_API_DECORATOR_METADATA_COLLISION,
1964 │         member.node ?? clazz,
1965 ▶         `Output "${member.name}" is unexpectedly declared in @${classDecorator.name} as well.`,
1966 │       );
1967 │     }
1968 │ 
1969 ▶     outputs[member.name] = bindingPropertyName;
1970 │   }
1971 │ 
1972 │   return outputs;
```

📄 `angular/packages/compiler-cli/src/ngtsc/annotations/directive/src/shared.ts` L1976–2016 （▶ の行: 1981, 1985, 1989, 1996–1998, 2002, 2013）

```ts
1976 │ function tryParseDecoratorOutput(
1977 │   member: ClassMember,
1978 │   evaluator: PartialEvaluator,
1979 │   isCore: boolean,
1980 │ ): {decorator: Decorator; metadata: InputOrOutput} | null {
1981 ▶   const decorator = tryGetDecoratorOnMember(member, 'Output', isCore);
1982 │   if (decorator === null) {
1983 │     return null;
1984 │   }
1985 ▶   if (decorator.args !== null && decorator.args.length > 1) {
1986 │     throw new FatalDiagnosticError(
1987 │       ErrorCode.DECORATOR_ARITY_WRONG,
1988 │       decorator.node,
1989 ▶       `@Output can have at most one argument, got ${decorator.args.length} argument(s)`,
1990 │     );
1991 │   }
1992 │ 
1993 │   const classPropertyName = member.name;
1994 │ 
1995 │   let alias: string | null = null;
1996 ▶   if (decorator.args?.length === 1) {
1997 ▶     const resolvedAlias = evaluator.evaluate(decorator.args[0]);
1998 ▶     if (typeof resolvedAlias !== 'string') {
1999 │       throw createValueHasWrongTypeError(
2000 │         decorator.node,
2001 │         resolvedAlias,
2002 ▶         `@Output decorator argument must resolve to a string`,
2003 │       );
2004 │     }
2005 │     alias = resolvedAlias;
2006 │   }
2007 │ 
2008 │   return {
2009 │     decorator,
2010 │     metadata: {
2011 │       isSignal: false,
2012 │       classPropertyName,
2013 ▶       bindingPropertyName: alias ?? classPropertyName,
2014 │     },
2015 │   };
2016 │ }
```

- **1903〜1921 行目**：1 つのメンバーについて、`@Output`・`output()`・`model()` を全部試し、デコレーターと関数の組み合わせを断ります。
- **1923〜1931 行目**：static のメンバーはエラー（入力と同じ NG1100）。
- **1945〜1953 行目**：出力の名前の重複（NG1054）。`model()` は `名前Change` の出力も持つので、`value = model()` と `valueChange = output()` が衝突します（03db2aefaa8 の説明の例）。
- **1958〜1967 行目**：関数の出力（`output()`・`model()`）を `outputs` 配列にも書くとエラー。デコレーターの `@Output` と配列の重複は、入力と同じく黙って上書きです。
- **1996〜2006 行目**：`@Output('renamed')` の別名は評価して文字列でなければエラー。

DEMO の「@Output と outputs 配列」の ɵdir は `outputs: { done: "finished", changed: "changed", inner: "renamed" }` で、配列の分が先に並びます（222 行目と同じく、配列 → フィールドの順にスプレッドするため）。

## 5. デコレーターのクエリ

📄 `angular/packages/compiler-cli/src/ngtsc/annotations/directive/src/shared.ts` L1119–1148 （▶ の行: 1119, 1123–1124, 1127, 1135–1136, 1139, 1142, 1146）

```ts
1119 ▶   const queryDecorators = getAngularDecorators(decorators, queryDecoratorNames, isCore);
1120 │   if (queryDecorators.length === 0) {
1121 │     return null;
1122 │   }
1123 ▶   if (queryDecorators.length !== 1) {
1124 ▶     throw new FatalDiagnosticError(
1125 │       ErrorCode.DECORATOR_COLLISION,
1126 │       member.node ?? queryDecorators[0].node,
1127 ▶       'Cannot combine multiple query decorators.',
1128 │     );
1129 │   }
1130 │ 
1131 │   const decorator = queryDecorators[0];
1132 │   const node = member.node || decorator.node;
1133 │ 
1134 │   // Throw in case of `@Input() @ContentChild('foo') foo: any`, which is not supported in Ivy
1135 ▶   if (decorators.some((v) => v.name === 'Input')) {
1136 ▶     throw new FatalDiagnosticError(
1137 │       ErrorCode.DECORATOR_COLLISION,
1138 │       node,
1139 ▶       'Cannot combine @Input decorators with query decorators',
1140 │     );
1141 │   }
1142 ▶   if (!isPropertyTypeMember(member)) {
1143 │     throw new FatalDiagnosticError(
1144 │       ErrorCode.DECORATOR_UNEXPECTED,
1145 │       node,
1146 ▶       'Query decorator must go on a property-type member',
1147 │     );
1148 │   }
```

📄 `angular/packages/compiler-cli/src/ngtsc/annotations/directive/src/shared.ts` L1150–1166 （▶ の行: 1152, 1157, 1160–1161）

```ts
1150 │   // Either the decorator was aliased, or is referenced directly with
1151 │   // the proper query name.
1152 ▶   const name = (decorator.import?.name ?? decorator.name) as QueryDecoratorName;
1153 │ 
1154 │   return {
1155 │     name,
1156 │     decorator,
1157 ▶     metadata: extractDecoratorQueryMetadata(
1158 │       node,
1159 │       name,
1160 ▶       decorator.args || [],
1161 ▶       member.name,
1162 │       reflector,
1163 │       evaluator,
1164 │     ),
1165 │   };
1166 │ }
```

1119 行目、4 つのクエリのデコレーター（`@ViewChild`・`@ViewChildren`・`@ContentChild`・`@ContentChildren`）を import 元で探し、2 つ以上なら 1123〜1129 行目で NG1006（`DECORATOR_COLLISION`）。1142 行目、メソッドには付けられません。1152 行目、別名で import していても元の名前で種類を決めます。

> [!WARNING]
> **ハマりどころ**
>
> 1135 行目の「`@Input` とクエリを同じフィールドに付けてはいけない」の検査だけは、`v.name === 'Input'`、つまり**ソースに書いた名前**で比べています。1119 行目（クエリの側）と、入力を見つける 1327 行目の `tryGetDecoratorOnMember`（`isAngularDecorator` で import 元を見る）とは見方が違います。そのため `import {Input as In}` と書いて `@In() @ViewChild('ref')` とすると、この検査をすり抜け、フィールドが入力とクエリの両方になります。DEMO の「別名の Input と @ViewChild」は診断 0 件で、ɵdir に `viewQuery` と `inputs: { ref: "ref" }` が両方出ています。名前どおりの `@Input() @ViewChild('ref')` は「@Input と @ViewChild を同じフィールドに」の場面のとおり NG1006 です。../angular（8576f161ae4）と新しい本家（74961c66242）で同じ行です。

📄 `angular/packages/compiler-cli/src/ngtsc/annotations/directive/src/shared.ts` L491–505 （▶ の行: 491, 499–500, 503）

```ts
491 ▶ export function extractDecoratorQueryMetadata(
492 │   exprNode: ts.Node,
493 │   name: string,
494 │   args: ReadonlyArray<ts.Expression>,
495 │   propertyName: string,
496 │   reflector: ReflectionHost,
497 │   evaluator: PartialEvaluator,
498 │ ): R3QueryMetadata {
499 ▶   if (args.length === 0) {
500 ▶     throw new FatalDiagnosticError(
501 │       ErrorCode.DECORATOR_ARITY_WRONG,
502 │       exprNode,
503 ▶       `@${name} must have arguments`,
504 │     );
505 │   }
```

📄 `angular/packages/compiler-cli/src/ngtsc/annotations/directive/src/shared.ts` L546–575 （▶ の行: 546–547, 550, 552–553, 563, 566, 573）

```ts
546 ▶     if (options.has('read')) {
547 ▶       read = new WrappedNodeExpr(options.get('read')!);
548 │     }
549 │ 
550 ▶     if (options.has('descendants')) {
551 │       const descendantsExpr = options.get('descendants')!;
552 ▶       const descendantsValue = evaluator.evaluate(descendantsExpr);
553 ▶       if (typeof descendantsValue !== 'boolean') {
554 │         throw createValueHasWrongTypeError(
555 │           descendantsExpr,
556 │           descendantsValue,
557 │           `@${name} options.descendants must be a boolean`,
558 │         );
559 │       }
560 │       descendants = descendantsValue;
561 │     }
562 │ 
563 ▶     if (options.has('emitDistinctChangesOnly')) {
564 │       const emitDistinctChangesOnlyExpr = options.get('emitDistinctChangesOnly')!;
565 │       const emitDistinctChangesOnlyValue = evaluator.evaluate(emitDistinctChangesOnlyExpr);
566 ▶       if (typeof emitDistinctChangesOnlyValue !== 'boolean') {
567 │         throw createValueHasWrongTypeError(
568 │           emitDistinctChangesOnlyExpr,
569 │           emitDistinctChangesOnlyValue,
570 │           `@${name} options.emitDistinctChangesOnly must be a boolean`,
571 │         );
572 │       }
573 ▶       emitDistinctChangesOnly = emitDistinctChangesOnlyValue;
574 │     }
575 │ 
```

クエリの引数の読み取りの中ほどです（locator の読み取り 506〜545 行目と `static` の 576〜605 行目は[クエリのコンパイルの章](../qry/02-qry-compile.md)で引用）。546〜548 行目、`read` は評価せず式のまま出力に入れるので、ここでは検査しません（関数の `viewChild()` の側は [第 6 回](06-anx-signal-apis.md)で読むように、識別子の形しか許しません）。`descendants` と `emitDistinctChangesOnly` は評価して真偽値でなければエラーです。

📄 `angular/packages/compiler-cli/src/ngtsc/annotations/directive/src/shared.ts` L815–852 （▶ の行: 827, 831, 834–836, 843–844, 846）

```ts
815 │ function extractQueriesFromDecorator(
816 │   queryData: ts.Expression,
817 │   reflector: ReflectionHost,
818 │   evaluator: PartialEvaluator,
819 │   isCore: boolean,
820 │ ): {
821 │   content: {expr: ts.Expression; metadata: R3QueryMetadata}[];
822 │   view: {expr: ts.Expression; metadata: R3QueryMetadata}[];
823 │ } {
824 │   const content: {expr: ts.Expression; metadata: R3QueryMetadata}[] = [];
825 │   const view: {expr: ts.Expression; metadata: R3QueryMetadata}[] = [];
826 │ 
827 ▶   if (!ts.isObjectLiteralExpression(queryData)) {
828 │     throw new FatalDiagnosticError(
829 │       ErrorCode.VALUE_HAS_WRONG_TYPE,
830 │       queryData,
831 ▶       'Decorator queries metadata must be an object literal',
832 │     );
833 │   }
834 ▶   reflectObjectLiteral(queryData).forEach((queryExpr, propertyName) => {
835 ▶     queryExpr = unwrapExpression(queryExpr);
836 ▶     if (!ts.isNewExpression(queryExpr)) {
837 │       throw new FatalDiagnosticError(
838 │         ErrorCode.VALUE_HAS_WRONG_TYPE,
839 │         queryData,
840 │         'Decorator query metadata must be an instance of a query type',
841 │       );
842 │     }
843 ▶     const queryType = ts.isPropertyAccessExpression(queryExpr.expression)
844 ▶       ? queryExpr.expression.name
845 │       : queryExpr.expression;
846 ▶     if (!ts.isIdentifier(queryType)) {
847 │       throw new FatalDiagnosticError(
848 │         ErrorCode.VALUE_HAS_WRONG_TYPE,
849 │         queryData,
850 │         'Decorator query metadata must be an instance of a query type',
851 │       );
852 │     }
```

📄 `angular/packages/compiler-cli/src/ngtsc/annotations/directive/src/shared.ts` L853–881 （▶ の行: 853, 855–857, 866, 874–875, 877）

```ts
853 ▶     const type = reflector.getImportOfIdentifier(queryType);
854 │     if (
855 ▶       type === null ||
856 ▶       (!isCore && type.from !== '@angular/core') ||
857 ▶       !QUERY_TYPES.has(type.name)
858 │     ) {
859 │       throw new FatalDiagnosticError(
860 │         ErrorCode.VALUE_HAS_WRONG_TYPE,
861 │         queryData,
862 │         'Decorator query metadata must be an instance of a query type',
863 │       );
864 │     }
865 │ 
866 ▶     const query = extractDecoratorQueryMetadata(
867 │       queryExpr,
868 │       type.name,
869 │       queryExpr.arguments || [],
870 │       propertyName,
871 │       reflector,
872 │       evaluator,
873 │     );
874 ▶     if (type.name.startsWith('Content')) {
875 ▶       content.push({expr: queryExpr, metadata: query});
876 │     } else {
877 ▶       view.push({expr: queryExpr, metadata: query});
878 │     }
879 │   });
880 │   return {content, view};
881 │ }
```

デコレーターの `queries: {fromMeta: new ViewChild('meta')}` の読み取りです。値は評価せず、**構文**で見ます。836 行目、`new` の式でなければエラー、843〜845 行目、`new core.ViewChild(...)` の形なら右側の名前を取り、853〜857 行目でそれが @angular/core の 4 つのどれかかを import で確かめます。どの誤りも同じ文「must be an instance of a query type」で、位置は `queries` 全体の上です。ここで集めたものは、フィールドのクエリの**後ろ**に足されます（247〜273 行目、[@Directive の handler の章](../ngtsc/09-ngtsc-directive-handler.md)）。DEMO の「デコレーターのクエリと queries」の viewQuery で、`ref` の次に `fromMeta` が来ています。

## 6. DEMO：入力・出力・クエリの書き方を切り替える

> **🧪 DEMO — ɵdir と .d.ts と診断（記録）**
>
> これは記録です。npm の `@angular/compiler-cli` 22.2.7 の `NgtscProgram` で dir.ts を emit し（`declaration: true`）、出力の dir.js の `static ɵdir` と dir.d.ts を並べました。
>
> ▶ [このデモはサイトで動かせます](https://angular-deep-dive-cyan.vercel.app/chapter/anx-directive-shared-io)

- 「inputs 配列（文字列とオブジェクト）」で、オブジェクトの要素だけが `required` と `transform` を持てます（.d.ts の `"c": { "alias": "cAlias"; "required": true; }` と `ngAcceptInputType_c: unknown`）。
- 「親の @Input を継承」では、Dir の ɵdir の `inputs` は `own` だけで、`features: [i0.ɵɵInheritDefinitionFeature]` が実行時に親の入力を足します。.d.ts の型引数にも `own` しか無く、親の入力は型チェックが親の .d.ts をたどって集めます（[メタデータの登録の章](../ngtsc/10-ngtsc-metadata-registry.md)）。
- エラーの場面の .d.ts には `ɵdir` の型が無く、ただのクラスの宣言になります。

📄 `記録のスクリプト（rec-lib.mjs と rec-ch5.mjs）`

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

// ===== rec-ch5.mjs =====
// 第 5 回（anx-directive-shared-io）の記録。`node rec-ch5.mjs <出力の .data.ts>` で走らせる。
// @Input の options・inputs 配列・@Output・デコレーターのクエリ・継承・transform を切り替えて emit し、
// ɵdir（inputs / outputs / クエリ）・.d.ts の型・診断を記録する。
import { compileProject, pickStatic, writeDataTs, VERSION } from './rec-lib.mjs';

const SCENES = {
  inputOptions: {
    label: '@Input の 4 つの書き方',
    source: `import {Directive, Input, booleanAttribute} from '@angular/core';

@Directive({selector: '[dir]'})
export class Dir {
  @Input() plain = '';
  @Input('aliasName') aliased = '';
  @Input({alias: 'req', required: true}) needed!: string;
  @Input({transform: booleanAttribute}) disabled = false;
}
`,
  },
  inputsArray: {
    label: 'inputs 配列（文字列とオブジェクト）',
    source: `import {Directive, numberAttribute} from '@angular/core';

@Directive({
  selector: '[dir]',
  inputs: ['a', 'b: bAlias', {name: 'c', alias: 'cAlias', required: true, transform: numberAttribute}],
})
export class Dir {
  a = '';
  b = '';
  c = 0;
}
`,
  },
  inputsBoth: {
    label: '配列と @Input に同じフィールド',
    source: `import {Directive, Input} from '@angular/core';

@Directive({
  selector: '[dir]',
  inputs: ['x: fromArray'],
})
export class Dir {
  @Input('fromField') x = '';
}
`,
  },
  outputs: {
    label: '@Output と outputs 配列',
    source: `import {Directive, EventEmitter, Output} from '@angular/core';

@Directive({
  selector: '[dir]',
  outputs: ['done: finished'],
})
export class Dir {
  @Output() changed = new EventEmitter<string>();
  @Output('renamed') inner = new EventEmitter<void>();
  done = new EventEmitter<void>();
}
`,
  },
  duplicate: {
    label: '同じ名前の入力が 2 つ',
    source: `import {Directive, Input} from '@angular/core';

@Directive({selector: '[dir]'})
export class Dir {
  @Input('same') a = '';
  @Input('same') b = '';
}
`,
  },
  staticInput: {
    label: 'static のフィールドに @Input',
    source: `import {Directive, Input} from '@angular/core';

@Directive({selector: '[dir]'})
export class Dir {
  @Input() static shared = '';
}
`,
  },
  transformGeneric: {
    label: 'transform が総称関数',
    source: `import {Directive, Input} from '@angular/core';

function identity<T>(value: T): T { return value; }

@Directive({selector: '[dir]'})
export class Dir {
  @Input({transform: identity}) value = '';
}
`,
  },
  transformNotExported: {
    label: 'transform の引数の型が export されていない',
    source: `import {Directive, Input} from '@angular/core';

interface Raw { text: string; }

export function toText(value: Raw): string { return value.text; }

@Directive({selector: '[dir]'})
export class Dir {
  @Input({transform: toText}) value = '';
}
`,
  },
  queries: {
    label: 'デコレーターのクエリと queries',
    source: `import {ContentChildren, Directive, ElementRef, QueryList, ViewChild} from '@angular/core';

@Directive({
  selector: '[dir]',
  queries: {fromMeta: new ViewChild('meta')},
})
export class Dir {
  @ContentChildren('item', {descendants: true}) items!: QueryList<ElementRef>;
  @ViewChild('ref', {static: true}) ref!: ElementRef;
  fromMeta!: ElementRef;
}
`,
  },
  queryCollision: {
    label: '@Input と @ViewChild を同じフィールドに',
    source: `import {Directive, ElementRef, Input, ViewChild} from '@angular/core';

@Directive({selector: '[dir]'})
export class Dir {
  @Input() @ViewChild('ref') ref!: ElementRef;
}
`,
  },
  queryCollisionAliased: {
    label: '別名の Input と @ViewChild',
    source: `import {Directive, ElementRef, Input as In, ViewChild} from '@angular/core';

@Directive({selector: '[dir]'})
export class Dir {
  @In() @ViewChild('ref') ref!: ElementRef;
}
`,
  },
  inherited: {
    label: '親の @Input を継承',
    source: `import {Directive, Input} from '@angular/core';

@Directive()
export abstract class Base {
  @Input() fromBase = '';
}

@Directive({selector: '[dir]'})
export class Dir extends Base {
  @Input() own = '';
}
`,
  },
};

const out = { version: VERSION.full, scenes: {} };
for (const [key, scene] of Object.entries(SCENES)) {
  const r = await compileProject({ files: { 'dir.ts': scene.source } });
  const dts = r.outputs['dir.d.ts'] ?? '（出力なし）';
  out.scenes[key] = {
    label: scene.label,
    source: scene.source,
    diagnostics: r.diagnostics,
    dir: pickStatic(r.outputs['dir.js'] ?? '', ['ɵdir']) || '（ɵdir は出ていない）',
    dts,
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
| test/ngtsc/ngtsc\_spec.ts | it `should throw if decorator input is declared on static member`（3053 行目）、`should produce a diangostic if the transform function first parameter has no arguments`（3402）・`... is generic`（3422）、`should throw error if @Directive.queries field has wrong type`（3274）、describe `input transforms`（11190）の it 11 個（11191〜11514） | `//packages/compiler-cli/test/ngtsc:ngtsc` |
| annotations/directive/test/directive\_spec.ts | describe `DirectiveDecoratorHandler`（54）。[@Directive の handler の章](../ngtsc/09-ngtsc-directive-handler.md)で一覧 | `//packages/compiler-cli/src/ngtsc/annotations/directive/test:test`（92 件、PASSED） |

### 手元で走らせた結果

📄 `ターミナル（../angular で）`

```
cd ../angular
pnpm bazel test //packages/compiler-cli/test/ngtsc:ngtsc --nocache_test_results --test_output=all \
  '--test_arg=--filter=input transforms|decorator input is declared on static member|transform function is generic|transform function first parameter|Cannot combine|queries field has wrong type'
```

📄 `出力（2026-12-02 に実行。抜粋）`

```
Ran 16 of 6710 specs / 16 specs, 0 failures
Ran 15 of 6709 specs / 15 specs, 0 failures
Ran 15 of 6709 specs / 15 specs, 0 failures
Ran 14 of 6708 specs / 14 specs, 0 failures
//packages/compiler-cli/test/ngtsc:ngtsc                                 PASSED in 2.8s
```

4 つの shard の合計で 60 件がフィルタに合い、すべて通りました。directive/test:test は[第 1 回](01-anx-component-analyze.md)と同じ実行で 92 件 PASSED です。

NG1054（`DUPLICATE_BINDING_NAME`）を入れた 03db2aefaa8 は、test/ngtsc/template\_typecheck\_spec.ts の 2 つの it を `xit`（走らせない）に変えています（159 行目 `should produce diagnostics when mapping to multiple fields and bound types are incorrect`・246 行目 `should support one input property mapping to multiple fields`）。`grep -rn "is bound to both" packages/compiler-cli/test` は 0 件で、ngtsc の spec でこの診断の文を確かめているものはありません（言語サービスの packages/language-service/test/grp1/diagnostic\_spec.ts に 1 件）。

### 直すとしたら

- 別名の Input とクエリ（5 節）：shared.ts 1135 行目を、1327 行目と同じく `isAngularDecorator(v, 'Input', isCore)` で見る形にします。spec は ngtsc\_spec.ts の describe `error handling` に、`import {Input as In}` の入力を書いて NG1006 を期待する it です。
- 配列とデコレーターの重複（2 節の注）：shared.ts 222 行目のスプレッドの前に、`inputsFromMeta` と `inputsFromFields` のキーの重なりを見る行になります。これは今の動き（黙ってデコレーターが勝つ）を変えるので、BREAKING CHANGE の扱いの判断が要ります。

## 聞かれそうな質問

**Q. inputs: \['a: b'\] の a と b はどちらがテンプレートの名前ですか？**

b がテンプレートの名前、a がクラスのフィールドです。shared.ts 1194〜1195 行目で `[bindingPropertyName ?? fieldName, fieldName]` を返します。hostDirectives の inputs も同じ関数です。

**Q. required: true の入力は、実行時にも確かめられますか？**

ɵdir の `inputs` には出ません（DEMO の `needed: [0, "req", "needed"]`）。.d.ts の `"required": true` を読んだテンプレートの型チェックが、束縛の無い使い方をエラーにします。

**Q. transform の関数に総称を使えないのはなぜですか？**

引数の型を .d.ts の `ngAcceptInputType_x` という 1 つの型にして書く必要があり、型引数の決め方が無いからです。1610〜1616 行目で断ります（DEMO の NG1010）。

**Q. @Input と @ViewChild を同じフィールドに付けるとどうなりますか？**

名前どおりに書けば 1135〜1141 行目で NG1006 です。ただしこの検査は書いた名前で比べるので、`Input as In` の別名ではすり抜け、両方として出力されます（5 節の記録）。

## 読み終えて

- 入力は inputs 配列（文字列・オブジェクト）と @Input のフィールドの 2 か所から集め、フィールドの側が黙って勝つ。フィールドどうしの名前の重複は NG1054
- transform は関数の第 1 引数の型を読み、総称・多重定義・export されていない型を断って、.d.ts の ngAcceptInputType\_ にする
- 出力も同じ形で、model() は「名前Change」の出力を持つので重複の検査に入る
- デコレーターのクエリは import 元で見分けるが、@Input との組み合わせの検査だけは書いた名前で比べている

---

← 前: [@Directive の共通の解析（1）：host・@HostBinding・@HostListener・hostDirectives](04-anx-directive-shared-host.md)  
次: [関数で書く API を見つける：input()・model()・output()・viewChild()](06-anx-signal-apis.md) →
