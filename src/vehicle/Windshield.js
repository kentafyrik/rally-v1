import * as T from 'three'
import { group, part, box, paint } from './model.js'

const width=1.96, height=1.08
const pivots=[-.855,-.014]
const px=560

export class Windshield {
  constructor(parent) {
    const frame=group(parent,0,.403,-.925)
    frame.rotation.x=.91
    const canvas=document.createElement('canvas')
    canvas.width=Math.round(width*px)
    canvas.height=Math.round(height*px)
    this.ctx=canvas.getContext('2d')
    this.map=new T.CanvasTexture(canvas)
    this.map.generateMipmaps=false
    this.map.minFilter=T.LinearFilter
    this.map.colorSpace=T.SRGBColorSpace
    const glass=part(frame,new T.PlaneGeometry(width,height),
      new T.MeshBasicMaterial({map:this.map,transparent:true,depthWrite:false,toneMapped:false}),0,height/2,0)
    glass.renderOrder=8
    const rubber=paint(0x090b0e), steel=paint(0x39414c,.4)
    this.arms=pivots.map((x,i)=>{
      const pivot=group(frame,x,.012,-.018-i*.017)
      box(pivot,steel,[.57,.014,.016],[.28,0,0])
      box(pivot,rubber,[.654,.024,.018],[.536,.022,0])
      box(pivot,steel,[.125,.031,.023],[.53,.018,0])
      return pivot
    })
    this.drops=[]
    this.phase=this.angle=this.tick=0
    this.streaks=[]
  }

  update(dt,enabled,speed,visible) {
    if(enabled || this.phase!==0) {
      this.phase+=dt*4.56
      if(this.phase>=Math.PI*2) this.phase=enabled?this.phase%(2*Math.PI):0
    }
    const angle=.018+.794*(1-Math.cos(this.phase))
    this.arms.forEach(arm=>arm.rotation.z=angle)
    this.velocity=Math.abs(Math.sin(this.phase))*Number(this.phase>0)
    this.tick+=dt
    if(!visible || this.tick<1/35) return
    const delta=Math.min(this.tick,.1)
    this.tick=0
    const c=this.ctx
    c.clearRect(0,0,c.canvas.width,c.canvas.height)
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
        c.lineWidth=.64
        c.beginPath(); c.arc(x,0,.537,s.lo,s.hi); c.stroke()
        c.lineWidth=.002
        c.strokeStyle='rgba(208,228,255,'+(.13*s.life)+')'
        for(const r of [.28,.68,.85]) {c.beginPath();c.arc(x,0,r,s.lo,s.hi);c.stroke()}
      }
      return true
    })
    for(let n=Math.random();n<delta*(25+speed*3.5);n++)
      this.drops.push({x:(Math.random()-.5)*width,y:Math.random()*height,age:0,r:.0014+Math.random()*.004})
    this.drops=this.drops.filter(d=>{
      d.age+=delta
      if(d.age>5)return false
      if(hi>lo && pivots.some(x=>{
        const a=Math.atan2(d.y,d.x-x),r=Math.hypot(d.x-x,d.y)
        return a>=lo-.036 && a<=hi+.036 && r>.205 && r<.875
      }))return false
      const ice=Math.max(0,1-d.age*1.32)
      const r=d.r*(.54+.65*ice)
      d.y-=delta*.005*(1-ice)
      c.fillStyle='rgba(231,245,255,'+(.06+.68*ice)+')'
      c.beginPath();c.arc(d.x,d.y,r,0,6.29);c.fill()
      if(!ice) {
        c.lineWidth=.00115
        c.strokeStyle='rgba(212,234,255,'+(.42*(1-d.age/5))+')'
        c.beginPath();c.arc(d.x,d.y,r,1,3.28);c.stroke()
      }
      return true
    })
    this.angle=angle
    c.restore()
    this.map.needsUpdate=true
  }
}
