# Billiard Shot Finder

スマートフォン単体で、卓上写真からビリヤードの打ち手を考えるPWAです。

## 開発

```bash
npm install
npm run dev
```

## GitHub Pagesで公開

`main`へpushすると、`.github/workflows/deploy.yml` が `dist/` をGitHub Pagesへデプロイします。
リポジトリ設定の **Pages > Build and deployment > Source** は **GitHub Actions** を選択してください。

公開URLをスマートフォンで開き、Safariの「ホーム画面に追加」からPWAとしてインストールできます。

## ソースコード構成

| 場所 | 内容 |
| --- | --- |
| `src/App.tsx` | 写真の取り込みと画面の切り替え |
| `src/calibration/` | 四隅の指定、写真の透視補正、Rust WebAssemblyの呼び出し |
| `src/detection/` | 球の画像検出、YOLOv8のONNX推論、番号OCR |
| `src/editor/` | 球の配置・修正、軌道表示、修正結果の保存 |
| `src/shots.ts` | 卓の座標とショットの計算 |
| `rust/homography.rs` | 射影行列を求めるRustのソース |

## 無料で取得できる7色モデルを試す

[7色版YOLOv8の best.onnx](https://github.com/danilwithonei/billiard_balls_detection/blob/main/with_yolov8/best.onnx) を取得し、球配置画面の「ONNXファイル」で選んで「ONNXモデルで検出」を押します。元写真から球の位置と色を検出し、色に対応する番号候補を表示します。番号の確定は手動です。モデルはブラウザで実行します。モデル自体の利用・再配布条件は未確認です。

## BallNetで球の候補を分類する

[ballnet.onnx](https://github.com/phnam05/billiard-ball-tracking/blob/main/billiards/models/ballnet.onnx) を球配置画面の「ONNXファイル」で選び、「ONNXモデルで検出」を押します。アプリの画像処理で球の位置候補を作り、BallNetが元写真の切り出し画像から球かどうか、色、ソリッド・ストライプを推定します。`best.onnx` の読み込みは不要です。

## Cologneモデルでの球検出

球配置画面で Cologne Billiard Balls v9 の学習済み ONNX ファイルを選び、「ONNXモデルで検出」を押します。YOLOv8の16クラスの検出モデルを、NMSなしでエクスポートしたファイルが必要です。クラス順はCologne v9の公開クラス一覧を参照します。元写真とモデルは端末内で処理されます。

[Cologne Billiard Balls v9](https://universe.roboflow.com/cologne/billiard-balls-kjqyt) はRoboflow Universe上で試せます。公開モデルページから直接取得できるONNXファイルは確認できていません。

対象プロジェクトにアクセスできる場合は、Roboflowのモデル画面の **Download Weights** またはPython SDKでの取得を確認してください。アクセスできない場合は、公開者のCologneに v9 のONNXまたは元のYOLOv8 `.pt` とクラス順、利用・再配布条件を問い合わせてください。[Roboflowの重み取得手順](https://docs.roboflow.com/models/model-weights/download-roboflow-model-weights)

## 画像LLMで球を確認

四隅の確認画面で「補正して画像LLMで球を推定」を押すと、球の位置候補の検出から画像LLMによる推定まで続けて実行します。球配置画面で「画像LLMで全球を一括確認」を押すと、SmolVLM-256Mが各球の種類と写っている番号を推定します。「LLM候補を一括反映」で手動確認済みの球以外に反映します。初回はモデルのダウンロードが必要です。画像はブラウザ内で処理し、WebGPUが使えない場合はWebAssemblyで試します。卓全体の位置検出には、上記の専用モデルを使います。

## RustのWebAssemblyを更新

四隅の射影変換は `src/calibration/homography.wasm` を使用します。Rustのソースを変更した場合は、次のコマンドでバイナリを更新します。通常のViteビルドにはコンパイル済みバイナリを使います。

```bash
rustup target add wasm32-unknown-unknown
rustc --target wasm32-unknown-unknown --crate-type cdylib -C opt-level=s -C strip=symbols -C panic=abort rust/homography.rs -o src/calibration/homography.wasm
```
