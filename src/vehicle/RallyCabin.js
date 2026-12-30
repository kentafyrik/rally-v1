import * as T from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { part, group } from './model.js'

const {clamp}=T.MathUtils

// Use a separate, metric UV channel. The original texture atlas still
// supplies the switches, labels and trim. Blue stores roughness.
export function trim(mesh,assets,shade) {
  const mat=mesh.material
  const leather=/door_tex|seat_tex/.test(mat.name)
  if(!leather && !/BMWE36_dash_tex|^BMWE36_black$/.test(mat.name))return
  const geo=mesh.geometry,p=geo.attributes.position,uv=new Float32Array(p.count*2)
  for(let i=0;i<p.count;i++) {
    const x=p.getX(i),y=p.getY(i),z=p.getZ(i)
    uv[2*i]=(leather?z+.27*x:x+.26*z)*3.4
    uv[2*i+1]=(y+.74*z-.17*x)*3.4
  }
  geo.setAttribute('uv1',new T.BufferAttribute(uv,2))
  mat.normalMap=leather?assets.leather:assets.dash
  mat.normalMap.channel=1
  mat.normalScale.setScalar(leather?.53:.38)
  mat.onBeforeCompile=shader=>{
    shade(shader)
    shader.fragmentShader=shader.fragmentShader.replace('#include <roughnessmap_fragment>',`
      vec3 grain=texture2D(normalMap,vNormalMapUv).rgb;
      float roughnessFactor=clamp(.34+.58*grain.b,.42,.88);
    `).replace('#include <normal_fragment_maps>',`
      vec2 xy=(grain.xy*2.-1.)*normalScale;
      normal=normalize(tbn*vec3(xy,sqrt(max(.01,1.-dot(xy,xy)))));
    `)
  }
}

// Store the next entry into each continuous bend. Traversing a single
// circuit twice resolves the wrap at the start line.
export function paceNotes(track) {
  const notes=[]
  let next=null
  for(let i=track.count*2-1;i>=0;i--) {
    const {bend}=track.at(i)
    if(Math.abs(bend)>.11 && Math.abs(track.at(i-1).bend)<=.11)
      next={start:i,dir:Math.sign(bend)}
    if(i<track.count && next)notes[i]={distance:(next.start-i)*track.step,dir:next.dir}
  }
  return notes
}

export class RallyCabin {
  constructor(parent,shade) {
    const bars=[]
    const tube=(a,b,r=.022)=>{
      const start=new T.Vector3(...a),end=new T.Vector3(...b)
      const axis=end.clone().sub(start)
      const center=start.clone().lerp(end,.5)
      const rotation=new T.Quaternion().setFromUnitVectors(new T.Vector3(0,1,0),axis.normalize())
      bars.push(new T.CylinderGeometry(r,r,start.distanceTo(end)+.024,12,1,true)
        .applyQuaternion(rotation).translate(...center.toArray()))
    }
    for(const s of [-1,1]) {
      const foot=[s*.676,.358,-.495],top=[s*.578,.696,-.142]
      tube([s*.68,-.22,-.495],foot)
      tube(foot,top)
      tube(top,[s*.594,.716,.52])
      tube([s*.678,.075,-.48],[s*.69,.284,.62])
    }
    tube([-.578,.696,-.142],[.578,.696,-.142])
    const cage=new T.MeshStandardMaterial({color:0xffba19,metalness:.16,roughness:.4,emissive:0x171000})
    cage.onBeforeCompile=shade
    part(parent,mergeGeometries(bars),cage)
    for(const g of bars)g.dispose()

    const casing=new T.MeshStandardMaterial({color:0x101419,roughness:.67})
    casing.onBeforeCompile=shade
    const nav=group(parent,-.082,.439,-.543)
    nav.rotation.set(-.1,-.29,0)
    part(nav,new RoundedBoxGeometry(.18,.084,.042,2,.012),casing)
    const canvas=document.createElement('canvas')
    canvas.width=384;canvas.height=152
    this.ctx=canvas.getContext('2d')
    this.screen=new T.CanvasTexture(canvas)
    this.screen.colorSpace=T.SRGBColorSpace
    part(nav,new T.PlaneGeometry(.162,.064),new T.MeshBasicMaterial({map:this.screen}),0,0,.0212)

    // A small cut-out conifer on a string swings about the mirror stem.
    this.pivot=group(parent,-.014,.604,-.141)
    part(this.pivot,new T.CylinderGeometry(.00085,.00085,.055,5),casing,0,-.026,0)
    const outline=new T.Shape()
    outline.moveTo(0,0)
    for(const [x,y] of [[13,20],[8,19],[19,35],[13,33],[24,52],[5,50],[5,57],
      [-5,57],[-5,50],[-24,52],[-13,33],[-19,35],[-8,19],[-13,20]])
      outline.lineTo(x*.001,-y*.001)
    outline.closePath()
    const scent=new T.MeshStandardMaterial({color:0x184531,roughness:.87,side:T.DoubleSide})
    scent.onBeforeCompile=shade
    const tag=part(this.pivot,new T.ShapeGeometry(outline),scent,0,-.052,0)
    tag.rotation.y=-.54
    this.omega=0
    this.pitch=0
  }

  update(vehicle,dt) {
    const r=this.pivot.rotation
    // Substep to keep the damped pendulum stable on long frames.
    for(let t=dt;t>0;t-=1/90) {
      const h=Math.min(t,1/90)
      this.omega+=(-95*Math.sin(r.z)-9*vehicle.turnLoad-4.9*this.omega)*h
      this.pitch+=(-95*Math.sin(r.x)-6*vehicle.accel-5.8*this.pitch)*h
      r.z=clamp(r.z+h*this.omega,-1.12,1.12)
      r.x=clamp(r.x+h*this.pitch,-.7,.7)
    }
    this.notes??=paceNotes(vehicle.track)
    const note=this.notes[vehicle.index]
    if(!note)return
    const distance=Math.round(note.distance/5)*5
    const key=distance*note.dir
    if(this.key===key)return
    this.key=key
    const c=this.ctx
    c.fillStyle='#14191e'
    c.fillRect(0,0,384,152)
    c.save()
    c.translate(77,76)
    c.scale(note.dir,1)
    c.lineWidth=16
    c.lineCap='round';c.lineJoin='round'
    c.strokeStyle=distance<=40?'#ff5319':distance<=110?'#ffb132':'#e4f7ff'
    c.beginPath();c.moveTo(-31,45);c.lineTo(-31,9)
    c.quadraticCurveTo(-31,-27,5,-27);c.lineTo(42,-27)
    c.moveTo(19,-49);c.lineTo(42,-27);c.lineTo(19,-5)
    c.stroke();c.restore()
    c.fillStyle='#f1f8ff'
    c.font='bold 94px sans-serif'
    c.fillText(distance,158,110,165)
    c.font='bold 51px sans-serif'
    c.fillText('м',331,110)
    this.screen.needsUpdate=true
  }
}
