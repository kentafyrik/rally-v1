import * as T from 'three'
import { filtered, noiseField, snowSprite } from '../world/textures.js'
import { group, part, box, paint } from './model.js'

const width=1.41, height=.797
const pivots=[-.607,-.014]
const px=640
const cycle=3.8, sweep=1.32, park=.018, travel=1.588
const inner=.148, outer=.63

function canvas2D(w,h) {
  const canvas=document.createElement('canvas')
  canvas.width=w
  canvas.height=h
  return canvas.getContext('2d')
}

// Only the unswept corners retain a permanent crust. Bake it once.
function frost() {
  const c=canvas2D(448,256), field=noiseField(564)
  const data=c.createImageData(448,256)
  for(let y=0;y<256;y++)for(let x=0;x<448;x++) {
    const u=x/448,v=y/256
    const edge=Math.min(u*width,(1-u)*width,v*height,(1-v)*height)
    if(edge>.115)continue
    const grain=field(u,v,112,64)
    const ice=1-T.MathUtils.smoothstep(edge+.055*field(u,v,17,12)+.036*grain,0,.085)
    const p=4*(y*448+x)
    data.data.set([180,203,218,ice*(48+81*grain)],p)
  }
  c.putImageData(data,0,0)
  c.translate(224,(height-.012)*256/height)
  c.scale(448/width,-256/height)
  c.globalCompositeOperation='destination-out'
  c.lineWidth=outer-inner
  for(const x of pivots) {
    c.beginPath()
    c.arc(x,0,(inner+outer)/2,park,park+travel)
    c.stroke()
  }
  return c.canvas
}

function waterBead() {
  const c=canvas2D(32,32)
  const rim=c.createRadialGradient(16,16,0,16,16,16)
  rim.addColorStop(0,'rgba(175,186,195,.14)')
  rim.addColorStop(.7,'rgba(135,157,172,.13)')
  rim.addColorStop(.82,'rgba(201,224,244,.37)')
  rim.addColorStop(1,'rgba(255,255,255,0)')
  c.fillStyle=rim
  c.fillRect(0,0,32,32)
  c.fillStyle='white'
  c.beginPath()
  c.ellipse(11,9,5,2.5,-.55,0,Math.PI*2)
  c.fill()
  return c.canvas
}

function wetGlass(map,lighting) {
  return new T.ShaderMaterial({
    transparent:true,depthWrite:false,
    uniforms:{...lighting,film:{value:map}},
    vertexShader:`
      varying vec2 st;
      varying vec3 wetLight;
      uniform vec3 lampPosition[5],lampColor[5];
      void main(){
        st=uv;
        vec3 dir=normalize((modelMatrix*vec4(position,1.)).xyz-cameraPosition);
        wetLight=vec3(.45,.55,.64);
        for(int i=0;i<5;i++){
          vec3 d=lampPosition[i]-cameraPosition;
          float facing=max(dot(dir,normalize(d)),0.);
          float glow=.36*pow(facing,3.)+1.85*pow(facing,50.);
          wetLight+=lampColor[i]*glow*(1.-smoothstep(6.,46.,length(d)));
        }
        gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
      }`,
    fragmentShader:`
      uniform sampler2D film;
      varying vec2 st;
      varying vec3 wetLight;
      void main(){
        vec4 drop=texture2D(film,st);
        // The E36 pillars converge towards the roof. Fade the film inside
        // those pillars so a sideways glance never reveals the plane's edge.
        float edge=min(st.x,1.-st.x)-.085*st.y;
        drop.a*=smoothstep(0.,.03,edge)*smoothstep(0.,.07,st.y)*(1.-smoothstep(.95,1.,st.y));
        gl_FragColor=vec4(drop.rgb*wetLight,drop.a);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`
  })
}

export class Windshield {
  constructor(parent,anisotropy,lighting) {
    const frame=group(parent,0,.324,-.791)
    frame.rotation.x=.90
    this.ctx=canvas2D(Math.round(width*px),Math.round(height*px))
    this.frost=frost()
    this.bead=waterBead()
    this.flake=snowSprite()
    this.map=filtered(new T.CanvasTexture(this.ctx.canvas),anisotropy)
    this.map.colorSpace=T.SRGBColorSpace
    const glass=part(frame,new T.PlaneGeometry(width,height,32,16),
      wetGlass(this.map,lighting),0,height/2,0)
    glass.renderOrder=8
    const rubber=paint(0x090b0e), steel=paint(0x39414c,.4)
    this.arms=pivots.map((x,i)=>{
      const pivot=group(frame,x,.012,-.012-i*.011)
      pivot.scale.setScalar(.72)
      box(pivot,steel,[.57,.014,.016],[.28,0,0])
      box(pivot,rubber,[.654,.024,.018],[.536,.022,0])
      box(pivot,steel,[.125,.031,.023],[.53,.018,0])
      return pivot
    })
    this.drops=[]
    this.elapsed=cycle
    this.angle=park
    this.tick=1/35
    this.streaks=[]
  }

  update(dt,enabled,vehicle,lights) {
    // Start immediately, then park between full out-and-back sweeps.
    this.elapsed+=dt
    if(enabled) this.elapsed%=cycle
    else if(this.elapsed>=sweep) this.elapsed=cycle
    const phase=Math.min(1,this.elapsed/sweep)*Math.PI*2
    const angle=park+.5*travel*(1-Math.cos(phase))
    this.arms.forEach(arm=>arm.rotation.z=angle)
    this.velocity=this.elapsed<sweep ? Math.abs(Math.sin(phase)) : 0
    this.tick+=dt
    if(this.tick<1/35) return
    const delta=Math.min(this.tick,.1)
    this.tick=0
    const c=this.ctx
    c.clearRect(0,0,c.canvas.width,c.canvas.height)
    c.drawImage(this.frost,0,0,c.canvas.width,c.canvas.height)
    c.setTransform(1,0,0,1,0,0)
    c.save()
    c.translate(width*px/2,(height-.012)*px)
    c.scale(px,-px)
    const lo=Math.min(this.angle,angle), hi=Math.max(this.angle,angle)
    if(hi-lo>.001) this.streaks.push({lo,hi,life:1})
    this.streaks=this.streaks.filter(s=>{
      s.life-=delta*2.15
      if(s.life<=0)return false
      for(const x of pivots) {
        c.strokeStyle='rgba(208,228,255,'+(.047*s.life)+')'
        c.lineWidth=.46
        c.beginPath(); c.arc(x,0,.387,s.lo,s.hi); c.stroke()
        c.lineWidth=.002
        c.strokeStyle='rgba(208,228,255,'+(.13*s.life)+')'
        for(const r of [.20,.49,.61]) {c.beginPath();c.arc(x,0,r,s.lo,s.hi);c.stroke()}
      }
      return true
    })
    const {speed,slip,bank}=vehicle
    const brightness=[.67,.94,1][lights]
    const crosswind=Math.sin(slip)*speed
    const splash=bank*T.MathUtils.smoothstep(speed,2,13)
    const rate=128+speed*7.8+splash*360
    for(let n=Math.random();n<delta*rate && this.drops.length<800;n++) {
      this.drops.push({x:(Math.random()-.5)*width,y:Math.random()*height,age:0,
        r:(.003+Math.random()*.0034)*(1+.5*splash),stick:.31+Math.random()*.49})
    }
    this.drops=this.drops.filter(d=>{
      d.age+=delta
      if(d.age>3 || d.y<0 || d.y>height || Math.abs(d.x)>width/2)return false
      if(hi>lo && pivots.some(x=>{
        const a=Math.atan2(d.y,d.x-x),r=Math.hypot(d.x-x,d.y)
        return a>=lo-.036 && a<=hi+.036 && r>inner && r<outer
      }))return false
      const ice=1-T.MathUtils.smoothstep(d.age,d.stick,d.stick+.36)
      const r=d.r*(.62+.38*ice)
      const flow=delta*(1-ice)*(d.r/.006)
      d.x-=flow*.002*crosswind
      d.y+=flow*(.00004*speed*speed-.019)
      const alpha=brightness*(1-T.MathUtils.smoothstep(d.age,1,3))
      if(ice>0) {
        c.globalAlpha=.64*alpha*ice
        c.drawImage(this.flake,d.x-r,d.y-r,2*r,2*r)
      }
      if(ice<1) {
        c.globalAlpha=alpha*(1-ice)
        c.drawImage(this.bead,d.x-r,d.y-r*1.25,2*r,2.5*r)
      }
      return true
    })
    this.angle=angle
    c.restore()
    this.map.needsUpdate=true
  }
}
