# POTA Upload（jq1ucg-pota-upload）v0.2.2

Ham2K Logger Next（ham2k/halo）用拡張。pota.appへのアクティベーションログ提出を「ほぼワンタッチ」にする。

## できること
- Exportsパネルに、公園別×UTC日別でPOTA提出用ADIFを提示（ファイル名はPOTA指定形式 `CALL@PARK-YYYYMMDD.adi`、コンパクト名設定時）
- 生成前に必須項目（コールサイン・UTC時刻・バンド・モード）を検証し、不足があればオプション上に警告表示＆生成を中止（pota.appで弾かれるファイルを出さない）
- 各オプションの説明に pota.app アップロード画面へのリンク付き → ファイル保存後、リンク1タップで「My Log Uploads」を開いてドロップするだけ
- パネルで公園・日ごとのQSO数、10QSOアクティベーション達成状況、要修正項目、生成ファイル名を一覧表示
- ADIFの中身は公式POTA拡張（mainHandler "pota"）のフィールド生成に委譲するので、MY_SIG/MY_SIG_INFO等の仕様追従は公式側に任せられる

## できないこと（仕様上の限界）
- pota.appの最終Submitボタンは押せない。POTAにはログ提出APIが無く、アップロード画面は本人のログインセッションで動くため。提出の代替路はWebアップロードかヘルプデスクへのメール添付のみで、本拡張は前者の直前までを自動化する。

## インストール
Ham2K Logger で Settings → Extensions & Features → Install from file… から `jq1ucg-pota-upload-0.2.2.h2kext` を選ぶ。要API 31。公式POTA拡張が有効で、運用に `potaActivation` リファレンス（公園）が付いていることが前提。

## 注意
- 実機（実アプリ）での動作確認は未実施。typecheck / build / pack は通過（pack時のactivation-checkはツール側の既知の問題でスキップされたため、初回は Developer Mode で読み込み確認推奨）
- 複数公園（n-fer）はセグメントに応じてQSOを公園ごとに振り分ける。UTC日をまたぐ運用は日別に自動分割される
- ソース: `~/workspace/ham2k-pota-upload-work/`（src/index.ts）
