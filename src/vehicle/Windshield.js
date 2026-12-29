import * as T from 'three'
import { filtered } from '../world/textures.js'
import { group, part, box, paint } from './model.js'

const width=1.96, height=1.08
const pivots=[-.855,-.014]
const px=640
const cycle=3.8, sweep=1.32, park=.018

export class Windshield {
  constructor(parent) {
    const frame=group(parent,0,.394,-.958)
    frame.rotation.x=.89
    const canvas=document.createElement('canvas')
    canvas.width=Math.round(width*px)
    canvas.height=Math.round(height*px)
    this.ctx=canvas.getContext('2d')
    this.map=filtered(new T.CanvasTexture(canvas))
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
    this.elapsed=cycle
    this.angle=park
    this.tick=0
    this.streaks=[]
  }

  update(dt,enabled,speed,visible,lights) {
    // Start immediately, then park between full out-and-back sweeps.
    this.elapsed+=dt
    if(enabled) this.elapsed%=cycle
    else if(this.elapsed>=sweep) this.elapsed=cycle
    const phase=Math.min(1,this.elapsed/sweep)*Math.PI*2
    const angle=park+.794*(1-Math.cos(phase))
    this.arms.forEach(arm=>arm.rotation.z=angle)
    this.velocity=this.elapsed<sweep ? Math.abs(Math.sin(phase)) : 0
    if(!visible) {
      this.drops.length=this.streaks.length=0
      this.angle=angle
      return
    }
    this.tick+=dt
    if(this.tick<1/35) return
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
    const brightness=[.48,.88,1][lights]
    for(let n=Math.random();n<delta*(76+speed*4.5);n++) {
      this.drops.push({x:(Math.random()-.5)*width,y:Math.random()*height,age:0,
        r:.0035+Math.random()*.005,stick:.13+Math.random()*.21})
    }
    this.drops=this.drops.filter(d=>{
      d.age+=delta
      if(d.age>3 || d.y<0)return false
      if(hi>lo && pivots.some(x=>{
        const a=Math.atan2(d.y,d.x-x),r=Math.hypot(d.x-x,d.y)
        return a>=lo-.036 && a<=hi+.036 && r>.205 && r<.875
      }))return false
      const ice=1-T.MathUtils.smoothstep(d.age,d.stick,d.stick+.36)
      const r=d.r*(.45+.55*ice)
      d.y-=delta*(.008+.015*speed/50)*(1-ice)
      const alpha=brightness*(1-T.MathUtils.smoothstep(d.age,1,3))
      if(ice>0) {
        // A bright irregular crystal contracts into a bead of meltwater.
        c.fillStyle='#eff9ff'
        c.beginPath()
        for(let i=0;i<12;i++) {
          const a=d.x*40+i*Math.PI/6
          const size=r*(i%2 ? .56 : 1)
          c.lineTo(d.x+size*Math.cos(a),d.y+size*Math.sin(a))
        }
        c.globalAlpha=alpha*ice
        c.fill()
      }
      if(ice<1) {
        c.globalAlpha=alpha*(1-ice)
        c.fillStyle='rgba(146,183,216,.33)'
        c.beginPath();c.ellipse(d.x,d.y,r,r*1.2,0,0,Math.PI*2);c.fill()
        c.lineWidth=.0017
        c.strokeStyle='rgba(225,244,255,.73)'
        c.beginPath();c.arc(d.x,d.y,r,.8,2.8);c.stroke()
      }
      return true
    })
    this.angle=angle
    c.restore()
    this.map.needsUpdate=true
  }
}
