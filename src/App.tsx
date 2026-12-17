import { detectBalls, refineBallCenters } from './ballDetection'
import { cloth, findShots, pockets, tableSize, type Point } from './shots'
import { useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'

type BallType = 'cue' | 'solid' | 'stripe'
type Ball = { id: number; x: number; y: number; type: BallType; number?: number }

function solveHomography(from: Point[], to: Point[]) {
  const a: number[][] = []; const b: number[] = []
  from.forEach((p, i) => { const q = to[i]; a.push([p.x,p.y,1,0,0,0,-q.x*p.x,-q.x*p.y]); b.push(q.x); a.push([0,0,0,p.x,p.y,1,-q.y*p.x,-q.y*p.y]); b.push(q.y) })
  for (let i = 0; i < 8; i++) { let pivot = i; for (let j = i + 1; j < 8; j++) if (Math.abs(a[j][i]) > Math.abs(a[pivot][i])) pivot = j; [a[i],a[pivot]]=[a[pivot],a[i]]; [b[i],b[pivot]]=[b[pivot],b[i]]; const d=a[i][i]; for(let k=i;k<8;k++) a[i][k]/=d; b[i]/=d; for(let j=0;j<8;j++) if(j!==i){const f=a[j][i];for(let k=i;k<8;k++)a[j][k]-=f*a[i][k];b[j]-=f*b[i]}}
  return [...b, 1]
}

async function warpImage(source: string, corners: Point[]) {
  const image = new Image(); image.src = source; await image.decode()
  const canvas = document.createElement('canvas'); canvas.width = tableSize.width; canvas.height = tableSize.height
  const original = document.createElement('canvas')
  original.width = image.width
  original.height = image.height
  const originalContext = original.getContext('2d')!
  originalContext.drawImage(image, 0, 0)
  const input = originalContext.getImageData(0, 0, original.width, original.height)
  const context = canvas.getContext('2d')!; const output = context.createImageData(canvas.width, canvas.height)
  const sourceCorners = corners.map((p) => ({ x: p.x * image.width, y: p.y * image.height }))
  const h = solveHomography([{x:0,y:0},{x:tableSize.width,y:0},{x:tableSize.width,y:tableSize.height},{x:0,y:tableSize.height}], sourceCorners)
  for (let y=0;y<canvas.height;y++) for(let x=0;x<canvas.width;x++){const d=h[6]*x+h[7]*y+1;const sx=(h[0]*x+h[1]*y+h[2])/d;const sy=(h[3]*x+h[4]*y+h[5])/d;const ix=Math.max(0,Math.min(image.width-1,Math.round(sx)));const iy=Math.max(0,Math.min(image.height-1,Math.round(sy)));const si=(iy*image.width+ix)*4;const oi=(y*canvas.width+x)*4;output.data[oi]=input.data[si];output.data[oi+1]=input.data[si+1];output.data[oi+2]=input.data[si+2];output.data[oi+3]=255}
  context.putImageData(output,0,0); return canvas.toDataURL('image/jpeg', .88)
}

function TableCalibration({ photo, onComplete }: { photo: string; onComplete: (result: string) => void }) {
  const [corners, setCorners] = useState<Point[]>([{x:.08,y:.1},{x:.92,y:.1},{x:.92,y:.9},{x:.08,y:.9}]); const [working,setWorking]=useState(false)
  const move = (index:number, event: ReactPointerEvent<SVGCircleElement>) => { const svg=event.currentTarget.ownerSVGElement!; const rect=svg.getBoundingClientRect(); const update=(e:PointerEvent)=>setCorners(current=>current.map((p,i)=>i===index?{x:Math.max(0,Math.min(1,(e.clientX-rect.left)/rect.width)),y:Math.max(0,Math.min(1,(e.clientY-rect.top)/rect.height))}:p)); event.currentTarget.setPointerCapture(event.pointerId); window.addEventListener('pointermove',update); window.addEventListener('pointerup',()=>window.removeEventListener('pointermove',update),{once:true}) }
  const apply = async () => { setWorking(true); await onComplete(await warpImage(photo,corners)); setWorking(false) }
  return <section className="editor-card calibration"><p className="eyebrow">STEP 01</p><h3>卓の四隅を指定</h3><p className="muted editor-help">黄色い点をクッション内側の線が交わる四隅に合わせてください。画像の横方向が卓の長辺になるように指定します。</p><div style={{position:'relative',width:'100%',lineHeight:0}}><img style={{display:'block',width:'100%',borderRadius:16}} src={photo} alt="補正する卓上写真"/><svg style={{position:'absolute',inset:0,width:'100%',height:'100%',touchAction:'none'}} viewBox="0 0 1 1" preserveAspectRatio="none">{corners.map((p,i)=><circle key={i} cx={p.x} cy={p.y} r=".025" fill="#d9ed4a" stroke="#101820" strokeWidth=".008" onPointerDown={(e)=>move(i,e)}/>) }<polygon points={corners.map(p=>`${p.x},${p.y}`).join(' ')} fill="none" stroke="#d9ed4a" strokeWidth=".006"/></svg></div><button style={{width:'100%',marginTop:14,padding:14,border:0,borderRadius:14,background:'#d9ed4a',fontWeight:800}} onClick={apply} disabled={working}>{working?'画像を補正中…':'この範囲を卓として補正'}</button></section>
}

function BallEditor({ photo, onRecalibrate }: { photo: string; onRecalibrate: () => void }) {
  const [balls, setBalls] = useState<Ball[]>([])
  const [selectedId, setSelectedId] = useState(0)
  const [detecting, setDetecting] = useState(false)
  const [detected, setDetected] = useState(false)
  const nextId = useRef(1)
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

  const [diameterRatio, setDiameterRatio] = useState(2.25)
  const [includeBanks, setIncludeBanks] = useState(false)
  const [shotId, setShotId] = useState<string>()
  const [detectionError, setDetectionError] = useState(false)
  const radius = (cloth.right - cloth.left) * diameterRatio / 200
  const shots = findShots(balls, radius, includeBanks)
  const shot = shots.find(candidate => candidate.id === shotId) ?? shots[0]
  const cueCount = balls.filter(ball => ball.type === 'cue').length

  const autoDetect = async () => {
    setDetecting(true)
    setDetectionError(false)
    try {
      const image = new Image()
      image.src = photo
      await image.decode()
      const canvas = document.createElement('canvas')
      const readPixels = (width: number, height: number) => {
        canvas.width = width
        canvas.height = height
        const context = canvas.getContext('2d')
        if (!context) throw new Error('Canvas 2D unavailable')
        context.drawImage(image, 0, 0, width, height)
        return context.getImageData(0, 0, width, height)
      }
      const preview = readPixels(240, 120)
      const full = readPixels(tableSize.width, tableSize.height)
      const candidates = await new Promise<ReturnType<typeof detectBalls>>((resolve, reject) => {
        const worker = new Worker(new URL('./ballDetection.worker.ts', import.meta.url), { type: 'module' })
        worker.onmessage = (event: MessageEvent<ReturnType<typeof detectBalls>>) => {
          worker.terminate()
          resolve(event.data)
        }
        worker.onerror = () => {
          worker.terminate()
          reject(new Error('Ball detection worker failed'))
        }
        worker.postMessage({ preview, full })
      }).catch(() => refineBallCenters(full, detectBalls(preview.data, preview.width, preview.height)))

      const result: Ball[] = candidates.map((candidate, index) => ({
        id: index + 1,
        x: cloth.left + candidate.x * (cloth.right - cloth.left),
        y: cloth.top + candidate.y * (cloth.bottom - cloth.top),
        type: candidate.cue ? 'cue' : 'solid',
      }))
      setBalls(result)
      nextId.current = result.length + 1
      setSelectedId(result.find(ball => ball.type === 'cue')?.id ?? result[0]?.id ?? 0)
      setShotId(undefined)
      setDetected(true)
    } catch {
      setDetectionError(true)
    } finally {
      setDetecting(false)
    }
  }

  return <section className="editor-card">
    <div className="section-heading"><div><p className="eyebrow">STEP 02</p><h3>ボールを配置</h3></div><span className="ball-count">{balls.length} balls</span></div>
    <p className="muted editor-help">ボールをドラッグして実際の位置に合わせてください。白いボールが手球です。</p>
    <div className="table-wrap">
      <svg className="table" viewBox={`0 0 ${tableSize.width} ${tableSize.height}`} role="img" aria-label="ボール配置用ビリヤード台">
        <rect className="table-cloth" x={cloth.left} y={cloth.top} width={cloth.right - cloth.left} height={cloth.bottom - cloth.top} />
        <image href={photo} x={cloth.left} y={cloth.top} width={cloth.right - cloth.left} height={cloth.bottom - cloth.top} preserveAspectRatio="none" opacity=".65" />
        {pockets.map(pocket => <circle key={pocket.name} className="pocket" cx={pocket.x} cy={pocket.y} r={radius * 1.65} />)}
        {shot && <g className="shot-paths" pointerEvents="none">
          <polyline className="cue-path" points={shot.cuePath.map(p => `${p.x},${p.y}`).join(' ')} />
          <polyline className="object-path" points={shot.objectPath.map(p => `${p.x},${p.y}`).join(' ')} />
          <circle className="shot-contact" cx={shot.cuePath[1].x} cy={shot.cuePath[1].y} r={radius} />
          <circle className="shot-pocket" cx={shot.pocket.x} cy={shot.pocket.y} r={radius * 1.65} />
        </g>}
        {balls.map((ball) => <g key={ball.id} className={`ball ${ball.type} ${selectedId === ball.id ? 'selected' : ''}`} onClick={() => setSelectedId(ball.id)} onPointerDown={(event) => {
          event.currentTarget.setPointerCapture(event.pointerId)
          const svg = event.currentTarget.ownerSVGElement
          const move = (moveEvent: PointerEvent) => { const rect = svg?.getBoundingClientRect(); if (!rect) return; moveBall(ball.id, Math.max(cloth.left + radius, Math.min(cloth.right - radius, (moveEvent.clientX - rect.left) / rect.width * tableSize.width)), Math.max(cloth.top + radius, Math.min(cloth.bottom - radius, (moveEvent.clientY - rect.top) / rect.height * tableSize.height))) }
          const up = () => {
            window.removeEventListener('pointermove', move)
            window.removeEventListener('pointerup', up)
            window.removeEventListener('pointercancel', up)
          }
          window.addEventListener('pointermove', move); window.addEventListener('pointerup', up); window.addEventListener('pointercancel', up)
        }}><circle cx={ball.x} cy={ball.y} r={Math.max(15, radius)} className="ball-hit-area" /><circle cx={ball.x} cy={ball.y} r={radius} />{ball.type !== 'cue' && <text x={ball.x} y={ball.y + 4} textAnchor="middle">{ball.number}</text>}</g>)}
      </svg>
    </div>
    <button className="detect-button" style={{ width: '100%', marginTop: 14, padding: 14, border: 0, borderRadius: 14, background: '#d9ed4a', color: '#101820', fontWeight: 800 }} onClick={autoDetect} disabled={detecting}>{detecting ? '写真を解析中…' : detected ? 'もう一度自動検出' : '写真から球を自動検出'}</button>
    <div className="editor-actions"><button onClick={onRecalibrate} disabled={detecting}>四隅を指定し直す</button><button onClick={() => addBall('solid')}>＋ ソリッド</button><button onClick={() => addBall('stripe')}>＋ ストライプ</button><button onClick={() => addBall('cue')}>＋ 手球</button></div>
    {selected && <div className="ball-settings"><label>選択中 <select value={selected.type} onChange={(e) => updateSelected({ type: e.target.value as BallType })}><option value="cue">手球</option><option value="solid">ソリッド</option><option value="stripe">ストライプ</option></select></label>{selected.type !== 'cue' && <label>番号 <input type="number" min="1" max="15" value={selected.number ?? ''} onChange={(e) => updateSelected({ number: e.target.value ? Number(e.target.value) : undefined })} /></label>}<button className="delete-button" onClick={() => { setBalls((current) => current.filter((ball) => ball.id !== selectedId)); setSelectedId(balls.find((ball) => ball.id !== selectedId)?.id ?? 0) }}>削除</button></div>}
    {detectionError && <p role="status" className="editor-note">写真を解析できませんでした。再試行するか、球を手動で配置してください。</p>}
    <p className="editor-note">{detected && balls.length === 0 ? '球を検出できませんでした。球を手動で追加できます。' : '自動検出した球の種類と番号は手動で調整できます。'}</p>
    <div className="shot-controls">
      <h3>ショット候補</h3>
      <label>球の直径（卓の内側の長さに対する割合）
        <select value={diameterRatio} onChange={event => setDiameterRatio(Number(event.target.value))}>
          {[2.25, 3, 4, 5, 6].map(value => <option key={value} value={value}>{value}%</option>)}
        </select>
      </label>
      <label><input type="checkbox" checked={includeBanks} onChange={event => setIncludeBanks(event.target.checked)} />的球のクッション反射を含める</label>
      {shot ? <>
        <label>表示する候補
          <select value={shot.id} onChange={event => setShotId(event.target.value)}>
            {shots.map((candidate, index) => {
              const targetIndex = balls.findIndex(ball => ball.id === candidate.targetId)
              const number = balls[targetIndex]?.number
              const name = number ? `${number}番球` : `的球（配置順 ${targetIndex + 1}）`
              return <option key={candidate.id} value={candidate.id}>{index + 1}. {name} → {candidate.pocket.name}・{candidate.objectPath.length > 2 ? 'クッション1回' : '直入れ'}</option>
            })}
          </select>
        </label>
        <p className="editor-note">白の破線は手球、黄色の線は的球の軌道です。カット角 約{Math.round(shot.cut)}°</p>
      </> : <p className="editor-note">{cueCount !== 1 ? '手球を1個配置してください。' : 'この配置では通り道の空いた候補が見つかりません。'}</p>}
    </div>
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
      {correctedPhoto && <BallEditor photo={correctedPhoto} onRecalibrate={() => setCorrectedPhoto(null)} />}
      <footer>写真や解析結果を外部サーバーへ送信しない設計です。</footer>
    </main>
  )
}

export default App
