# ham2knext-plugins

Ham2K Logger Next（ham2k/halo）用プラグイン（拡張）を、プラグイン名ごとのディレクトリにまとめています。

| プラグイン | 内容 |
| --- | --- |
| [jq1ucg-pota-upload](jq1ucg-pota-upload/) | POTA提出用ADIFを公園別×UTC日別に検証付きで生成し、pota.appアップロード画面まで案内 |
| [jq1ucg-tamagawa](jq1ucg-tamagawa/) | 多摩川コンテスト対応（50MHzのみ、セクションマルチチェック付き） |

## インストール

各ディレクトリの `.h2kext` をダウンロードし、Ham2K Logger の **Settings → Extensions & Features → Install from file…** から選んでください（要API 32）。詳細は各プラグインの README を参照。

## ビルド

各ディレクトリで:

```sh
npm install
npm run typecheck && npm run build && npm run pack
```

前提: `@ham2k/extension-sdk`（API 32）。ライセンスはリポジトリ直下の LICENSE に従います。
