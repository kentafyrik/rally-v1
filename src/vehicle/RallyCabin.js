import * as T from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { part, group } from './model.js'
import { mirrorLift } from './Mirrors.js'
import { installConsole } from './Dials.js'

const {clamp}=T.MathUtils

// Use a separate, metric UV channel. The original texture atlas still
// supplies the switches, labels and trim. Blue stores roughness.
export function trim(mesh,assets,shade,spillTint) {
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
    shader.uniforms.spillTint=spillTint
    shader.fragmentShader='uniform vec3 spillTint;\n'+shader.fragmentShader
      .replace('#include <opaque_fragment>',`
      // The top of the dash and door padding see the sky through the glass.
      // Break up the reflection with the same grain as the leather and vinyl.
      float up=dot(normal,viewMatrix[1].xyz);
      float grazing=1.-abs(dot(normal,normalize(vViewPosition)));
      float sheen=(.16+.84*smoothstep(-.24,.84,up))*(.36+.85*grazing);
      outgoingLight+=(vec3(.005,.006,.007)+.063*spillTint)*sheen*(1.55-1.1*grain.b);
      #include <opaque_fragment>
    `).replace('#include <roughnessmap_fragment>',`
      vec3 grain=texture2D(normalMap,vNormalMapUv).rgb;
      float roughnessFactor=clamp(.39+.49*grain.b,.5,.86);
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

function pineTag() {
  const canvas=document.createElement('canvas')
  canvas.width=canvas.height=128
  const c=canvas.getContext('2d')
  c.fillStyle='#24604c'
  c.fillRect(0,0,128,128)
  c.fillStyle='#18412e'
  for(let y=4;y<128;y+=24) {
    c.beginPath();c.moveTo(0,y+27);c.lineTo(64,y);c.lineTo(128,y+27)
    c.lineTo(128,y+37);c.lineTo(64,y+10);c.lineTo(0,y+37);c.fill()
  }
  c.translate(64,73)
  c.strokeStyle='#ffdb90';c.lineWidth=4
  for(let i=0;i<6;i++) {
    c.rotate(Math.PI/3)
    c.beginPath();c.moveTo(0,0);c.lineTo(0,22)
    c.moveTo(-7,13);c.lineTo(0,18);c.lineTo(7,13);c.stroke()
  }
  const map=new T.CanvasTexture(canvas)
  map.colorSpace=T.SRGBColorSpace
  return map
}

export class RallyCabin {
  constructor(parent,shade) {
    const bars=[]
    const tube=(a,b,r=.014)=>{
      const start=new T.Vector3(...a),end=new T.Vector3(...b)
      const axis=end.clone().sub(start)
      const center=start.clone().lerp(end,.5)
      const rotation=new T.Quaternion().setFromUnitVectors(new T.Vector3(0,1,0),axis.normalize())
      bars.push(new T.CylinderGeometry(r,r,start.distanceTo(end)+.004,16,1,true)
        .applyQuaternion(rotation).translate(...center.toArray()))
    }
    for(const s of [-1,1]) {
      const foot=[s*.622,.341,-.238],top=[s*.511,.756,.005]
      for(const joint of [foot,top])bars.push(new T.SphereGeometry(.015,16,10).translate(...joint))
      tube([s*.646,-.45,-.238],foot)
      tube(foot,top)
      tube(top,[s*.609,.78,.52])
      tube(foot,[s*.686,.093,.62])
    }
    tube([-.511,.756,.005],[.511,.756,.005])
    const cage=new T.MeshStandardMaterial({color:0x997b15,metalness:.12,roughness:.68,emissive:0x281f02})
    cage.onBeforeCompile=shader=>{
      shade(shader)
      shader.fragmentShader=shader.fragmentShader.replace('#include <opaque_fragment>',`
        float rim=1.-abs(dot(normal,normalize(vViewPosition)));
        outgoingLight+=vec3(.092,.064,.006)*rim*rim*rim;
        outgoingLight/=1.+1.9*max3(outgoingLight);
        #include <opaque_fragment>
      `)
    }
    part(parent,mergeGeometries(bars),cage)
    for(const g of bars)g.dispose()

    const casing=new T.MeshStandardMaterial({color:0x101419,roughness:.67})
    casing.onBeforeCompile=shade
    this.updateConsole=installConsole(parent,casing)
    const nav=group(parent,.118,.455,-.543)
    nav.rotation.set(-.15,-.36,0)
    part(nav,mergeGeometries([
      new RoundedBoxGeometry(.206,.092,.038,2,.011),
      new RoundedBoxGeometry(.07,.06,.027,1,.005).translate(0,-.071,0)
    ]),casing)
    const canvas=document.createElement('canvas')
    canvas.width=384;canvas.height=152
    this.ctx=canvas.getContext('2d')
    this.screen=new T.CanvasTexture(canvas)
    this.screen.colorSpace=T.SRGBColorSpace
    this.screen.anisotropy=4
    part(nav,new T.PlaneGeometry(.188,.074),new T.MeshBasicMaterial({map:this.screen}),0,0,.0193)

    // A small cut-out conifer on a string swings about the mirror stem.
    this.pivot=group(parent,-.014,.604+mirrorLift,-.141)
    part(this.pivot,new T.CylinderGeometry(.00085,.00085,.055,5),casing,0,-.026,0)
    const outline=new T.Shape()
    outline.moveTo(0,0)
    for(const [x,y] of [[13,20],[8,19],[19,35],[13,33],[24,52],[5,50],[5,57],
      [-5,57],[-5,50],[-24,52],[-13,33],[-19,35],[-8,19],[-13,20]])
      outline.lineTo(x*.001,-y*.001)
    outline.closePath()
    const map=pineTag(),geo=new T.ShapeGeometry(outline)
    const uv=geo.attributes.uv
    for(let i=0;i<uv.count;i++)uv.setXY(i,.5+uv.getX(i)/.048,1+uv.getY(i)/.057)
    const scent=new T.MeshStandardMaterial({map,emissiveMap:map,emissive:0x232423,roughness:.87,side:T.DoubleSide})
    scent.onBeforeCompile=shade
    const tag=part(this.pivot,geo,scent,0,-.052,0)
    tag.rotation.y=-.54
    this.omega=0
    this.pitch=0
  }

  update(vehicle,dt) {
    this.updateConsole(vehicle)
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
    const accent=distance<=40?'#ff5319':distance<=110?'#ffb132':'#c1e6ff'
    c.fillStyle='#0a1018'
    c.fillRect(0,0,384,152)
    c.fillStyle='#283843'
    c.fillRect(136,18,3,116)
    for(let i=0;i<10;i++) {
      c.fillStyle=i<Math.ceil(distance/50)?'#345061':accent
      c.fillRect(158+i*22,125,17,6)
    }
    c.save()
    c.translate(64,76)
    c.scale(note.dir,1)
    c.lineWidth=17
    c.lineCap='round';c.lineJoin='round'
    c.strokeStyle=accent
    c.beginPath();c.moveTo(-31,45);c.lineTo(-31,9)
    c.quadraticCurveTo(-31,-27,5,-27);c.lineTo(42,-27)
    c.moveTo(19,-49);c.lineTo(42,-27);c.lineTo(19,-5)
    c.stroke();c.restore()
    c.fillStyle='#f1f8ff'
    c.textAlign='right'
    c.font='bold 96px Arial, sans-serif'
    c.fillText(distance,320,103,163)
    c.font='bold 48px Arial, sans-serif'
    c.fillStyle=accent
    c.fillText('м',373,103)
    this.screen.needsUpdate=true
  }
}
