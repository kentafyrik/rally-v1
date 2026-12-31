import * as T from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { filtered } from '../world/textures.js'
import { part } from './model.js'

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
  ctx.fillStyle='#ff9e50'
  ctx.font='bold 32px Arial, sans-serif'
  ctx.textAlign='center'
  ctx.textBaseline='middle'
  for(let i=0;i<=ticks;i++) {
    const angle=arc*(2*i/ticks-1)
    const major=i%4===0
    const red=(rpm && i>=26) || (name==='temp' && i>=7) || (name==='fuel' && i<=1)
    ctx.save()
    ctx.rotate(angle)
    ctx.fillStyle=red?'#ff2514':name==='temp' && i<=1?'#59bbff':'#ff923e'
    ctx.fillRect(major?-5:-2.5,-182,major?10:5,major||red?32:17)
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
  return new T.MeshBasicMaterial({map,color:new T.Color(2.25,1.14,.84)})
}

function disc(c,x,y,r,color) {
  c.fillStyle=color
  c.beginPath()
  c.arc(x,y,r,0,2*Math.PI)
  c.fill()
}

function scaleFace(c,x,title,labels) {
  c.save()
  c.translate(x,128)
  const rim=c.createLinearGradient(0,-120,0,120)
  rim.addColorStop(0,'#76665c')
  rim.addColorStop(.25,'#2e2a28')
  rim.addColorStop(.72,'#0a0908')
  rim.addColorStop(1,'#43342d')
  disc(c,0,0,119,rim)
  disc(c,0,0,113,'#070506')
  const glass=c.createRadialGradient(-20,-50,5,0,0,111)
  glass.addColorStop(0,'#252023')
  glass.addColorStop(.74,'#0b0809')
  glass.addColorStop(1,'#3b1206')
  disc(c,0,0,105,glass)
  c.font='bold 21px Arial, sans-serif'
  for(let i=0;i<=20;i++) {
    const a=sweep*(i/10-1),major=i%5===0
    c.save()
    c.rotate(a)
    c.fillStyle=i>=18?'#ff2410':'#ff9d42'
    c.fillRect(major?-4:-2.5,-99,major?8:5,major?21:12)
    c.restore()
    if(major) {
      c.fillStyle='#ff9c44'
      c.fillText(labels[i/5],60*Math.sin(a),-60*Math.cos(a))
    }
  }
  c.font='bold 18px Arial, sans-serif'
  c.fillStyle='#ff6327'
  c.fillText(title,0,58)
  disc(c,0,0,15,'#53301e')
  disc(c,0,0,11,'#100d09')
  c.restore()
}

// One static atlas for the vent pod, radio and heater controls.
function consoleMap() {
  const canvas=document.createElement('canvas')
  canvas.width=canvas.height=768
  const c=canvas.getContext('2d')
  c.textAlign='center'
  c.textBaseline='middle'
  c.fillStyle='#0c0c0e'
  c.fillRect(0,0,768,768)
  scaleFace(c,135,'OIL BAR',[0,2,4,6,8])
  scaleFace(c,384,'BOOST',[-1,0,1,2,3])
  scaleFace(c,633,'VOLTS',[8,10,12,14,16])
  c.fillStyle='#38302b'
  c.fillRect(0,260,768,5)
  c.fillRect(0,473,768,5)
  // Backlit encoder and single-line fluorescent tuner display.
  disc(c,114,364,85,'#581604')
  disc(c,114,364,71,'#ff5512')
  disc(c,114,364,62,'#1f1614')
  disc(c,114,364,49,'#080808')
  c.fillStyle='#ff9f4b'
  c.fillRect(78,320,10,23)
  c.fillStyle='#141c22'
  c.fillRect(225,292,458,94)
  c.fillStyle='#a5cee1'
  c.font='bold 52px monospace'
  c.fillText('FM  98.6',423,343)
  for(let i=0;i<5;i++)c.fillRect(585+15*i,355-9*i,10,12+i*9)
  for(let i=0;i<8;i++) {
    c.fillStyle='#2d201c'
    c.fillRect(224+i*64,400,54,47)
    c.fillStyle=i===2?'#ffd184':'#f64a0d'
    c.fillRect(230+i*64,406,42,8)
    c.font='bold 20px sans-serif'
    c.fillText(i+1,251+i*64,432)
  }
  for(let i=0;i<3;i++) {
    c.save()
    c.translate(135+i*249,591)
    disc(c,0,0,75,'#352a24')
    disc(c,0,0,69,'#131013')
    for(let j=0;j<=12;j++) {
      c.save()
      c.rotate((j-6)*.38)
      c.fillStyle=i===0 && j<4?'#75c8fa':i===0 && j>8?'#ff2911':'#ff812a'
      c.fillRect(-5,-98,10,j%3===0?20:11)
      c.restore()
    }
    c.rotate([.76,-.38,1.14][i])
    c.fillStyle='#ffac67'
    c.fillRect(-5,-66,10,27)
    c.restore()
    c.fillStyle='#211d1c'
    c.fillRect(51+i*249,700,168,58)
    c.fillStyle='#ff802c'
    c.font='bold 30px sans-serif'
    c.fillText(['A/C','REAR','DEF'][i],122+i*249,731)
    disc(c,193+i*249,729,8,i===2?'#7fe397':'#62240b')
  }
  const texture=new T.CanvasTexture(canvas)
  texture.colorSpace=T.SRGBColorSpace
  texture.anisotropy=4
  return texture
}

// Cabin-space front faces follow the two slopes of the original centre stack.
export function installConsole(parent,casing) {
  const shells=[],faces=[]
  const panel=(x,y,z,pitch,w,h,d,v,span)=>{
    const pose=new T.Matrix4().makeRotationFromEuler(new T.Euler(pitch,-.25,0,'YXZ'))
    pose.setPosition(x,y,z)
    // The passenger side of the dash recedes behind the right-hand dial.
    const shell=new RoundedBoxGeometry(w+.012,h+.012,d,2,.005).translate(0,0,-d/2-.0005)
    const vertices=shell.attributes.position
    for(let i=0;i<vertices.count;i++) {
      if(vertices.getZ(i)<-d/2)vertices.setZ(i,vertices.getZ(i)-.15*(.5+vertices.getX(i)/w))
    }
    shells.push(shell.applyMatrix4(pose))
    const face=new T.PlaneGeometry(w,h),uv=face.attributes.uv
    for(let i=0;i<4;i++)uv.setY(i,(v+uv.getY(i)*span)/768)
    faces.push(face.applyMatrix4(pose))
    return pose
  }
  const pod=panel(.051,.339,-.314,-.28,.192,.064,.064,512,256)
  panel(.051,.231,-.293,0,.177,.118,.06,0,512)
  part(parent,mergeGeometries(shells),casing)
  part(parent,mergeGeometries(faces),new T.MeshBasicMaterial({
    map:consoleMap(),color:new T.Color(2.05,1.14,.85)
  }))
  for(const g of [...faces,...shells])g.dispose()

  // Twelve vertices move with the gauges. No per-frame canvas uploads.
  const needles=new T.BufferGeometry()
  const p=new T.BufferAttribute(new Float32Array(36),3).setUsage(T.DynamicDrawUsage)
  needles.setAttribute('position',p)
  needles.setIndex([0,1,2,2,1,3,4,5,6,6,5,7,8,9,10,10,9,11])
  needles.boundingSphere=new T.Sphere(new T.Vector3(),.1)
  part(parent,needles,new T.MeshBasicMaterial({color:new T.Color(3,.24,.018)})).applyMatrix4(pod)
  const point=(i,value)=>{
    const a=sweep*(2*T.MathUtils.clamp(value,0,1)-1)
    const dx=Math.sin(a),dy=Math.cos(a),x=(i-1)*.06225
    for(let j=0;j<4;j++) {
      const along=j<2?.002:.024,across=(j%2?1:-1)*(j<2?.0016:.0008)
      p.setXYZ(i*4+j,x+dx*along+dy*across,dy*along-dx*across,.0006)
    }
  }
  return vehicle=>{
    const load=T.MathUtils.smoothstep(vehicle.rpm,950,6200)
    point(0,.23+.47*load)
    point(1,.09+vehicle.throttle*(.21+.48*load))
    point(2,.71+.08*T.MathUtils.smoothstep(vehicle.rpm,900,1750))
    p.needsUpdate=true
  }
}
