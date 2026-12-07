# Tamagawa Contest（jq1ucg-tamagawa）v0.6.0

Ham2K Logger Next（ham2k/halo）用・多摩川コンテスト対応拡張。マルチチェック付き。

## 規約（2026-12-07 ユーザー指定。旧N1MM+ UDCと異なる点は本指定が優先）
- バンドは 50MHz（6m）のみ。他バンドは0点＋警告
- 得点：CW 3点、SSB／AM／FM 各1点（旧UDCのSSB・FM 2点から変更）。他モードは0点＋警告
- 交換：RST＋セクションコード（全23コード：OO SE HA AK TA OU FU CH HI KU FS KO TM IN AN HM OK KA SA NA TT TK X）。入力時にパターン検証
- マルチプライヤ：セクション数をコンテスト通算でカウント（バンド別ではない）。総得点＝得点合計×マルチ数
- 重複：同一局の再交信はモードを問わず重複扱い。有効になるのは先に交信したほう（2026-12-07 ユーザー確認済み）

## マルチチェックの動き
- 新セクションの局を記録した時点でマルチに加算され、サマリ（QSO数・得点・マルチ・総得点）が即時更新される
- セクション未入力／リスト外コードのQSOは「incomplete（section不足）」表示で0点・マルチなし
- セットアップで自局セクションコードを登録（送信用）

## インストール
Ham2K Logger で Settings → Extensions & Features → Install from file… から `jq1ucg-tamagawa-0.6.0.h2kext` を選ぶ。要API 31。運用に Tamagawa Contest を追加すると交換欄（Section）が出る。

## 未対応・注意
- Cabrillo書き出しフックは未実装（アプリ標準のエクスポートは使用可）
- 実機（実アプリ）での動作確認は未実施。typecheck / build / pack 通過（pack時のactivation-checkはツール側の既知の問題でスキップ）
- ソース: `~/workspace/ham2k-tamagawa-work/`（src/index.ts）

## v0.6.0 の追加（画面）
- パネル「TAMAGAWA Mult Check」を追加：スコア（QSO／得点／マルチ／総得点）、23セクションの取得済・未取得一覧、直近5交信の判定（新マルチ／重複／セクション不足など）を表示。レイアウト編集で運用画面に配置する
- Section入力欄は、運用に Tamagawa Contest を追加した時だけ交信欄に出る（Generic運用のままでは出ない）

## v0.6.0 の変更
- マルチチェックパネルを scene 化：スコアヘッダ、色付きセクションチップス（取得済＝青／未取得＝輪郭）、交信リスト（時刻・コール・モード・セクション・得点・判定を色分け）を1画面に表示

## v0.6.0 の変更
- マルチチェックパネルを scene から HTML に変更（描画の高速化）。表形式で、獲得セクション＝薄緑、未獲得＝薄オレンジ、画面背景はさらに薄いオレンジ

## v0.6.0 の変更
- マルチチェックパネルを HTML から SVG に変更：HTML版は端末の WebView で読み込みエラー（data URL）になったため。SVG はアプリ自身がベクター画像として描くので WebView 不要。レイアウトと色は v0.5.0 と同一
