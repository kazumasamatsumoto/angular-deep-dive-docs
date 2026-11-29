[目次](../README.md)

# ng new と ng generate の schematic を読む：@schematics/angular の作る側

> ng-new と workspace・application とその雛形・library・generate の小さな schematic（directive・pipe・service・guard・interceptor・resolver ほか）・module・server と ssr・app-shell・config と environments・tailwind と vitest-browser・web-worker と service-worker・ai-config・spec と issue

ng new を打つと最初のファイルが並び、ng generate を打つとコンポーネントやサービスのファイルが増えます。その中身は @schematics/angular の各 schematic で、schema.json の option を読み、files/ の雛形を template で埋め、ワークスペースの angular.json や app.config.ts を書き換えています。これまでのシリーズは schematic の道具（Tree・Change・ast-utils・standalone の書き換え）と移行を読み、component の schematic を 1 本読みましたが、ng-new・application・ssr・server・app-shell・library・config・ai-config など、ファイルを作る側の schematic の約 3300 行はまだ読まれていません。このシリーズでは、それぞれの schematic が option をどう解釈し、どの雛形を選び、何を書き換えるのかを、本物の @schematics/angular を Node で動かした Tree の記録と並べて読みます。最後に spec と issue を読みます。

全 12 章 · [サイトで読む](https://angular-deep-dive-cyan.vercel.app/series/sgen)

1. [ng new の schematic：ng-new と workspace](01-sgen-ng-new.md)  
   packages/schematics/angular/ng-new/\*・workspace/\*：ng new の option が workspace・application・ai-config の 3 つの schematic にどう分かれて渡り、empty() の上で重ねて move で動かすか、空のワークスペースの雛形（angular.json・package.json・.vscode）、パッケージマネージャの版を聞く execSync、git の初期化と npm install の task。
2. [アプリを作る schematic：application/index.ts](02-sgen-application.md)  
   application/index.ts・schema.json：プロジェクトの場所と名前、angular.json に足す build・serve・test の target、依存の追加、standalone と NgModule、zoneless、スタイルの形式、テストの runner の選び方。
3. [アプリの雛形：application/files を読む](03-sgen-application-files.md)  
   application/files/\*：common-files・module-files・standalone-files の雛形、template の変数と条件、app.config.ts・app.routes.ts・main.ts・app.ts が option でどう変わるか。
4. [ライブラリを作る schematic：library](04-sgen-library.md)  
   library/index.ts・files/\*：ng-packagr の設定、tsconfig の paths と references、public-api.ts、ワークスペースへの build と test の target の追加、最初のコンポーネント（NgModule なら module も）の生成。
5. [ng generate の小さな schematic：directive・pipe・service・guard ほか](05-sgen-small-generators.md)  
   directive・pipe・service・guard・interceptor・resolver・class・enum・interface：自分で名前を整えてから generateFromFiles を呼ぶ形と、generateFromFiles に任せるだけの形、関数型の guard・interceptor・resolver の雛形、型と接尾辞の付け方。
6. [NgModule の schematic：module](06-sgen-module.md)  
   module/index.ts・files/\*：routing の module、lazy な route の追加（--route）、宣言先の module を探して import を足す流れ。
7. [サーバーの入口を足す schematic：server](07-sgen-server.md)  
   server/index.ts・files/\*：main.server.ts と app.config.server.ts・app.routes.server.ts の雛形、application builder の server と outputMode: 'static' の option、古い builder のときの tsconfig.server.json と server の target、依存と provideClientHydration。
8. [SSR を足す schematic：ssr](08-sgen-ssr.md)  
   ssr/index.ts・tty.ts・files/\*：server.ts の雛形（@angular/ssr/node と CommonEngine）、outputMode・ssr.entry・allowedHosts の書き換え、outputPath の形と script、ssr の option と依存、builder の種類による分かれ道、使われていない tty.ts。
9. [app-shell の schematic](09-sgen-app-shell.md)  
   app-shell/index.ts：router-outlet の検査、server の呼び出し、provideServerRendering への withAppShell の差し込み、AppShell のコンポーネントの生成と 22.2.7 の type の修正、消えた appShell の option と app-shell の target。
10. [設定を足す schematic：config・environments・tailwind・vitest-browser](10-sgen-config.md)  
   config/index.ts・environments/index.ts・tailwind/index.ts・vitest-browser/index.ts：karma・browserslist・vitest の設定ファイル、fileReplacements の追加、tailwind の import と PostCSS の設定、Vitest のブラウザのプロバイダーの追加と 22.2.x の修正。
11. [web-worker・service-worker・ai-config の schematic](11-sgen-workers-ai.md)  
   web-worker/index.ts・service-worker/index.ts・ai-config/index.ts：worker のファイルと共有の tsconfig と隣のファイルへのコード、NgModule の ServiceWorkerModule と使われない target の option、AI のツールごとの指示のファイルと MCP サーバーの設定。
12. [spec と issue を読む：@schematics/angular の作る側を固めているもの](12-sgen-tests-issues.md)  
   各 schematic の index\_spec.ts が、このシリーズで読んだ約束をどこで固めているか、手元での走らせ方と結果、関係する issue の表と、このシリーズで見つけた食い違い。
