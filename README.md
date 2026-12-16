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

## 方針

- 画像と解析結果は端末内で扱う
- 重い画像処理・物理計算はWeb Worker / WebAssemblyへ移行する
- 最初は写真追加、次に卓の四隅指定、ボール配置、軌道計算を実装する
