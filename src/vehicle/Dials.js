import * as T from 'three'
import { filtered } from '../world/textures.js'

// Coordinates in the baked E36 mesh, before the cabin is turned towards -Z.
export const hubs={speedo:[.4095,.884,.514],tacho:[.3035,.884,.514],fuel:[.4885,.855,.51],temp:[.2245,.855,.51]}
export const sweep=2.2

function dial(ctx,x,y,r,name) {
  const small=r<100, rpm=name==='tacho'
  const ticks=small?8:rpm?32:28
  const arc=small?1.04:sweep
  ctx.save()
  ctx.translate(x,y)
  ctx.scale(r/200,r/200)
  const face=ctx.createRadialGradient(0,-45,10,0,0,200)
  face.addColorStop(0,'#1e2027')
  face.addColorStop(1,'#080a12')
  ctx.fillStyle=face
  ctx.beginPath()
  ctx.arc(0,0,199,0,2*Math.PI)
  ctx.fill()
  ctx.strokeStyle='#534541'
  ctx.lineWidth=4
  ctx.stroke()
  ctx.fillStyle='#ffca93'
  ctx.font='bold 32px Arial, sans-serif'
  ctx.textAlign='center'
  ctx.textBaseline='middle'
  for(let i=0;i<=ticks;i++) {
    const angle=arc*(2*i/ticks-1)
    const major=i%4===0
    const red=(rpm && i>=26) || (name==='temp' && i>=7) || (name==='fuel' && i<=1)
    ctx.save()
    ctx.rotate(angle)
    ctx.fillStyle=red?'#ff3825':name==='temp' && i<=1?'#59bbff':'#ffbd7d'
    ctx.fillRect(major?-4:-2,-182,major?8:4,major||red?31:16)
    ctx.restore()
    if(major) {
      const label=small?(name==='fuel'?['E','½','F']:['C','','H'])[i/4]:rpm?i/4:i*10
      ctx.fillText(label,122*Math.sin(angle),-122*Math.cos(angle))
    }
  }
  if(!small) {
    ctx.font='bold 23px Arial, sans-serif'
    ctx.fillText(rpm?'×1000':'km/h',0,57)
  }
  ctx.restore()
}

// Draw once. The mesh and needles stay in 3D; only the scales get new UVs.
export function dialMaterial(geometry,anisotropy) {
  const canvas=document.createElement('canvas')
  canvas.width=1024
  canvas.height=512
  const ctx=canvas.getContext('2d')
  ctx.fillStyle='#070910'
  ctx.fillRect(0,0,canvas.width,canvas.height)
  const faces={
    speedo:[203,207,196],tacho:[606,207,196],
    fuel:[914,106,96],temp:[914,315,96]
  }
  for(const [name,[x,y,r]] of Object.entries(faces))dial(ctx,x,y,r,name)
  const {position,uv}=geometry.attributes
  for(let i=0;i<uv.count;i++) {
    const x=position.getX(i), y=position.getY(i)
    const name=x>.46?'fuel':x>.355?'speedo':x>.255?'tacho':'temp'
    const [cx,cy,r]=faces[name]
    const scale=r/(r<100 ? .025 : .045)
    const [hx,hy]=hubs[name]
    // The small gauges pivot below their centres. Unused trim samples black.
    const py=r<100 ? .865 : hy
    if(Math.hypot(hx-x,py-y)*scale>r*1.06)uv.setXY(i,0,0)
    else uv.setXY(i,(cx+(hx-x)*scale)/canvas.width,(cy+(py-y)*scale)/canvas.height)
  }
  uv.needsUpdate=true
  const map=filtered(new T.CanvasTexture(canvas),anisotropy)
  map.flipY=false
  map.colorSpace=T.SRGBColorSpace
  return new T.MeshBasicMaterial({map,color:new T.Color(1.85,1.46,1.12)})
}
