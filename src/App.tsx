import { useState } from 'react'

function App() {
  const [photo, setPhoto] = useState<string | null>(null)

  const handlePhoto = (file?: File) => {
    if (file) setPhoto(URL.createObjectURL(file))
  }

  return (
    <main className="app-shell">
      <header><div className="brand-mark">●</div><div><p className="eyebrow">ON-DEVICE BILLIARDS</p><h1>Shot Finder</h1></div></header>
      <section className="hero"><p className="eyebrow">STEP 01</p><h2>卓上を撮影して、<br />次の一手を考える</h2><p className="muted">写真は端末内で処理します。まずは卓上の全体が写るように撮影してください。</p></section>
      <section className="capture-card">
        {photo ? <img className="preview" src={photo} alt="撮影した卓上" /> : <div className="placeholder"><span className="camera-icon">⌾</span><p>卓上写真を追加</p></div>}
        <label className="primary-button">{photo ? '写真を撮り直す' : 'カメラで撮影'}<input type="file" accept="image/*" capture="environment" onChange={(e) => handlePhoto(e.target.files?.[0])} /></label>
        <label className="secondary-button">端末から選択<input type="file" accept="image/*" onChange={(e) => handlePhoto(e.target.files?.[0])} /></label>
      </section>
      <section className="next-card"><div><p className="eyebrow">NEXT</p><h3>卓の四隅を指定</h3><p className="muted">写真を追加すると、卓の補正画面に進めます。</p></div><span className="arrow">→</span></section>
      <footer>写真や解析結果を外部サーバーへ送信しない設計です。</footer>
    </main>
  )
}

export default App
