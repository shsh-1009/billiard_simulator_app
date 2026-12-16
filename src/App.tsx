import { useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'

type BallType = 'cue' | 'solid' | 'stripe'
type Ball = { id: number; x: number; y: number; type: BallType; number?: number }
type Point = { x: number; y: number }

const tableSize = { width: 720, height: 360 }

function solveHomography(from: Point[], to: Point[]) {
  const a: number[][] = []; const b: number[] = []
  from.forEach((p, i) => { const q = to[i]; a.push([p.x,p.y,1,0,0,0,-q.x*p.x,-q.x*p.y]); b.push(q.x); a.push([0,0,0,p.x,p.y,1,-q.y*p.x,-q.y*p.y]); b.push(q.y) })
  for (let i = 0; i < 8; i++) { let pivot = i; for (let j = i + 1; j < 8; j++) if (Math.abs(a[j][i]) > Math.abs(a[pivot][i])) pivot = j; [a[i],a[pivot]]=[a[pivot],a[i]]; [b[i],b[pivot]]=[b[pivot],b[i]]; const d=a[i][i]; for(let k=i;k<8;k++) a[i][k]/=d; b[i]/=d; for(let j=0;j<8;j++) if(j!==i){const f=a[j][i];for(let k=i;k<8;k++)a[j][k]-=f*a[i][k];b[j]-=f*b[i]}}
  return [...b, 1]
}

async function warpImage(source: string, corners: Point[]) {
  const image = new Image(); image.src = source; await new Promise<void>((resolve) => { image.onload = () => resolve() })
  const canvas = document.createElement('canvas'); canvas.width = tableSize.width; canvas.height = tableSize.height
  const context = canvas.getContext('2d')!; context.drawImage(image, 0, 0)
  const input = context.getImageData(0, 0, image.width, image.height); const output = context.createImageData(canvas.width, canvas.height)
  const sourceCorners = corners.map((p) => ({ x: p.x * image.width, y: p.y * image.height }))
  const h = solveHomography([{x:0,y:0},{x:tableSize.width,y:0},{x:tableSize.width,y:tableSize.height},{x:0,y:tableSize.height}], sourceCorners)
  for (let y=0;y<canvas.height;y++) for(let x=0;x<canvas.width;x++){const d=h[6]*x+h[7]*y+1;const sx=(h[0]*x+h[1]*y+h[2])/d;const sy=(h[3]*x+h[4]*y+h[5])/d;const ix=Math.max(0,Math.min(image.width-1,Math.round(sx)));const iy=Math.max(0,Math.min(image.height-1,Math.round(sy)));const si=(iy*image.width+ix)*4;const oi=(y*canvas.width+x)*4;output.data[oi]=input.data[si];output.data[oi+1]=input.data[si+1];output.data[oi+2]=input.data[si+2];output.data[oi+3]=255}
  context.putImageData(output,0,0); return canvas.toDataURL('image/jpeg', .88)
}

function TableCalibration({ photo, onComplete }: { photo: string; onComplete: (result: string) => void }) {
  const [corners, setCorners] = useState<Point[]>([{x:.08,y:.1},{x:.92,y:.1},{x:.92,y:.9},{x:.08,y:.9}]); const [working,setWorking]=useState(false)
  const move = (index:number, event: ReactPointerEvent<SVGCircleElement>) => { const svg=event.currentTarget.ownerSVGElement!; const rect=svg.getBoundingClientRect(); const update=(e:PointerEvent)=>setCorners(current=>current.map((p,i)=>i===index?{x:Math.max(0,Math.min(1,(e.clientX-rect.left)/rect.width)),y:Math.max(0,Math.min(1,(e.clientY-rect.top)/rect.height))}:p)); event.currentTarget.setPointerCapture(event.pointerId); window.addEventListener('pointermove',update); window.addEventListener('pointerup',()=>window.removeEventListener('pointermove',update),{once:true}) }
  const apply = async () => { setWorking(true); await onComplete(await warpImage(photo,corners)); setWorking(false) }
  return <section className="editor-card calibration"><p className="eyebrow">STEP 01</p><h3>卓の四隅を指定</h3><p className="muted editor-help">黄色い点を卓の角に合わせてください。補正後、球を自動検出します。</p><div style={{position:'relative',width:'100%',lineHeight:0}}><img style={{display:'block',width:'100%',borderRadius:16}} src={photo} alt="補正する卓上写真"/><svg style={{position:'absolute',inset:0,width:'100%',height:'100%',touchAction:'none'}} viewBox="0 0 1 1" preserveAspectRatio="none">{corners.map((p,i)=><circle key={i} cx={p.x} cy={p.y} r=".025" fill="#d9ed4a" stroke="#101820" strokeWidth=".008" onPointerDown={(e)=>move(i,e)}/>) }<polygon points={corners.map(p=>`${p.x},${p.y}`).join(' ')} fill="none" stroke="#d9ed4a" strokeWidth=".006"/></svg></div><button style={{width:'100%',marginTop:14,padding:14,border:0,borderRadius:14,background:'#d9ed4a',fontWeight:800}} onClick={apply} disabled={working}>{working?'画像を補正中…':'この範囲を卓として補正'}</button></section>
}

function BallEditor({ photo }: { photo: string }) {
  const [balls, setBalls] = useState<Ball[]>([
    { id: 1, x: 170, y: 180, type: 'cue' },
    { id: 2, x: 500, y: 180, type: 'solid', number: 1 }
  ])
  const [selectedId, setSelectedId] = useState(1)
  const [detecting, setDetecting] = useState(false)
  const [detected, setDetected] = useState(false)
  const nextId = useRef(3)
  const selected = balls.find((ball) => ball.id === selectedId)

  const moveBall = (id: number, x: number, y: number) => {
    setBalls((current) => current.map((ball) => ball.id === id ? { ...ball, x, y } : ball))
  }

  const addBall = (type: BallType) => {
    const id = nextId.current++
    setBalls((current) => [...current, { id, x: 360, y: 180, type, number: type === 'cue' ? undefined : 2 }])
    setSelectedId(id)
  }

  const updateSelected = (changes: Partial<Ball>) => {
    setBalls((current) => current.map((ball) => ball.id === selectedId ? { ...ball, ...changes } : ball))
  }

  const autoDetect = async () => {
    setDetecting(true)
    const image = new Image()
    image.src = photo
    await new Promise<void>((resolve) => { image.onload = () => resolve() })
    const canvas = document.createElement('canvas')
    const width = 240; const height = 120
    canvas.width = width; canvas.height = height
    const context = canvas.getContext('2d')
    if (!context) return
    context.drawImage(image, 0, 0, width, height)
    const pixels = context.getImageData(0, 0, width, height).data
    const candidates: { x: number; y: number; score: number; type: BallType }[] = []
    const luminance = (x: number, y: number) => { const i = (y * width + x) * 4; return (pixels[i] * 0.299 + pixels[i + 1] * 0.587 + pixels[i + 2] * 0.114) / 255 }
    for (let y = 7; y < height - 7; y += 4) for (let x = 7; x < width - 7; x += 4) {
      const i = (y * width + x) * 4
      const r = pixels[i] / 255; const g = pixels[i + 1] / 255; const b = pixels[i + 2] / 255
      const max = Math.max(r, g, b); const min = Math.min(r, g, b)
      const saturation = max === 0 ? 0 : (max - min) / max
      const center = luminance(x, y)
      const ring = (luminance(x - 6, y) + luminance(x + 6, y) + luminance(x, y - 6) + luminance(x, y + 6)) / 4
      const contrast = Math.abs(center - ring)
      const cue = saturation < .16 && center > .62 && contrast > .025
      const object = (saturation > .22 || center > .62) && contrast > .045 && !(g > r * 1.18 && g > b * 1.18)
      const score = contrast * 3 + saturation + center * .25
      if (cue || object) candidates.push({ x, y, score, type: cue ? 'cue' : 'solid' })
    }
    const selected = candidates.sort((a, b) => b.score - a.score).filter((candidate, index, all) => all.slice(0, index).every((other) => Math.hypot(other.x - candidate.x, other.y - candidate.y) > 15)).slice(0, 12)
    const cueIndex = selected.findIndex((candidate) => candidate.type === 'cue')
    const result: Ball[] = selected.map((candidate, index) => ({ id: index + 1, x: 40 + candidate.x / width * 640, y: 30 + candidate.y / height * 300, type: index === cueIndex ? 'cue' : 'solid', number: index === cueIndex ? undefined : (index % 15) + 1 }))
    setBalls(result.length ? result : [{ id: 1, x: 170, y: 180, type: 'cue' }, { id: 2, x: 500, y: 180, type: 'solid', number: 1 }])
    setSelectedId(1); setDetected(true); setDetecting(false)
  }

  return <section className="editor-card">
    <div className="section-heading"><div><p className="eyebrow">STEP 02</p><h3>ボールを配置</h3></div><span className="ball-count">{balls.length} balls</span></div>
    <p className="muted editor-help">ボールをドラッグして実際の位置に合わせてください。白いボールが手球です。</p>
    <div className="table-wrap">
      <svg className="table" viewBox={`0 0 ${tableSize.width} ${tableSize.height}`} role="img" aria-label="ボール配置用ビリヤード台">
        <rect className="table-cloth" x="12" y="12" width="696" height="336" rx="12" /><image href={photo} x="24" y="24" width="672" height="312" preserveAspectRatio="xMidYMid slice" opacity=".24" />
        {[{x:12,y:12},{x:360,y:12},{x:708,y:12},{x:12,y:348},{x:360,y:348},{x:708,y:348}].map((p, i) => <circle key={i} className="pocket" cx={p.x} cy={p.y} r="18" />)}
        {balls.map((ball) => <g key={ball.id} className={`ball ${ball.type} ${selectedId === ball.id ? 'selected' : ''}`} onClick={() => setSelectedId(ball.id)} onPointerDown={(event) => {
          event.currentTarget.setPointerCapture(event.pointerId)
          const move = (moveEvent: PointerEvent) => { const rect = event.currentTarget.ownerSVGElement?.getBoundingClientRect(); if (!rect) return; moveBall(ball.id, Math.max(30, Math.min(690, (moveEvent.clientX - rect.left) / rect.width * tableSize.width)), Math.max(30, Math.min(330, (moveEvent.clientY - rect.top) / rect.height * tableSize.height))) }
          const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up) }
          window.addEventListener('pointermove', move); window.addEventListener('pointerup', up)
        }}><circle cx={ball.x} cy={ball.y} r="15" />{ball.type !== 'cue' && <text x={ball.x} y={ball.y + 4} textAnchor="middle">{ball.number}</text>}</g>)}
      </svg>
    </div>
    <button className="detect-button" style={{ width: '100%', marginTop: 14, padding: 14, border: 0, borderRadius: 14, background: '#d9ed4a', color: '#101820', fontWeight: 800 }} onClick={autoDetect} disabled={detecting}>{detecting ? '写真を解析中…' : detected ? 'もう一度自動検出' : '写真から球を自動検出'}</button>
    <div className="editor-actions"><button onClick={() => addBall('solid')}>＋ ソリッド</button><button onClick={() => addBall('stripe')}>＋ ストライプ</button><button onClick={() => addBall('cue')}>＋ 手球</button></div>
    {selected && <div className="ball-settings"><label>選択中 <select value={selected.type} onChange={(e) => updateSelected({ type: e.target.value as BallType })}><option value="cue">手球</option><option value="solid">ソリッド</option><option value="stripe">ストライプ</option></select></label>{selected.type !== 'cue' && <label>番号 <input type="number" min="1" max="15" value={selected.number ?? 1} onChange={(e) => updateSelected({ number: Number(e.target.value) })} /></label>}<button className="delete-button" onClick={() => { setBalls((current) => current.filter((ball) => ball.id !== selectedId)); setSelectedId(balls.find((ball) => ball.id !== selectedId)?.id ?? 0) }}>削除</button></div>}
    <p className="editor-note">現在は練習用の仮想テーブルです。次の段階で撮影画像の補正結果を背景にします。</p>
  </section>
}

function App() {
  const [photo, setPhoto] = useState<string | null>(null)
  const [correctedPhoto, setCorrectedPhoto] = useState<string | null>(null)

  const handlePhoto = (file?: File) => {
    if (file) { setPhoto(URL.createObjectURL(file)); setCorrectedPhoto(null) }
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
      {photo && !correctedPhoto && <TableCalibration photo={photo} onComplete={setCorrectedPhoto} />}
      {correctedPhoto && <BallEditor photo={correctedPhoto} />}
      <footer>写真や解析結果を外部サーバーへ送信しない設計です。</footer>
    </main>
  )
}

export default App
