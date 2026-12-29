import * as T from 'three'
const $=id=>document.getElementById(id)
const two=n=>String(n).padStart(2,'0')
export class Hud {
  constructor(track) {
    this.track=track
    this.ctx=$('map').getContext('2d')
    this.rev=document.querySelector('#rev div')
    this.lap=1
    this.elapsed=this.distance=this.lastIndex=0
    this.moving=false
    this.start=0
  }

  toast(text) {
    $('toast').textContent=text
    $('toast').style.opacity=1
    clearTimeout(this.hide)
    this.hide=setTimeout(()=>$('toast').style.opacity=0,1700)
  }

  switches(state) {
    const set=(action,v)=>document.querySelector('[data-action="'+action+'"]').setAttribute('aria-pressed',v)
    set('light',state.lights>0)
    set('wipe',state.wipers)
    set('camera',!state.inside)
    set('sound',!state.audio.enabled)
    $('waves').setAttribute('d',state.audio.enabled?'M16 8q4 4 0 8m3-11q7 7 0 14':'m16 9 6 6m0-6-6 6')
    $('beam').setAttribute('d',state.lights===2?'M7 6H2m5 4H2m5 4H2m5 4H2':'m7 6-5 2m5 2-5 2m5 2-5 2m5 2-5 2')
  }

  step(vehicle,dt) {
    const count=this.track.count
    let delta=vehicle.index-this.lastIndex
    if(delta<-count/2)delta+=count
    if(delta>count/2)delta-=count
    this.distance+=delta
    this.lastIndex=vehicle.index
    if(vehicle.speed>1)this.moving=true
    if(this.moving)this.elapsed+=dt
    if(this.distance>=count) {
      this.toast('Круг '+this.lap+'  ·  '+$('time').textContent)
      this.distance-=count
      this.lap++
      this.elapsed=0
    }
  }

  update(vehicle,car) {
    const speed=Math.round(vehicle.speed*3.6)
    $('speed').textContent=speed
    $('gear').textContent=vehicle.gear===-1?'R':vehicle.gear
    this.rev.style.transform='scaleX('+vehicle.rpm/8000+')'
    this.rev.style.background=vehicle.rpm>6600?'#ff482e':''
    $('help').style.opacity=this.moving?0:1
    $('lap').textContent='КРУГ '+two(this.lap)
    $('distance').textContent=((this.track.count-Math.max(0,this.distance))*this.track.step/1000).toFixed(2)+' КМ'
    $('done').style.transform='scaleX('+Math.max(0,this.distance/this.track.count)+')'
    const t=this.elapsed
    $('time').firstChild.nodeValue=two(Math.floor(t/60))+':'+two(Math.floor(t%60))
    $('time').lastChild.textContent='.'+String(Math.floor(t*1000)%1000).padStart(3,'0')
    this.map(vehicle.index,car)
  }

  map(index,car) {
    const c=this.ctx
    c.clearRect(0,0,440,440)
    c.save()
    c.translate(220,220)
    const gradient=c.createRadialGradient(0,0,0,0,0,211)
    gradient.addColorStop(0,'#101e2de3');gradient.addColorStop(1,'#0b162296')
    c.fillStyle=gradient;c.strokeStyle='#cfdef951';c.lineWidth=2
    c.beginPath();c.arc(0,0,211,0,Math.PI*2);c.fill();c.stroke();c.clip()
    for(let i=0;i<60;i++) {
      c.rotate(Math.PI/30)
      c.fillStyle=i%5?'#ffffff42':'#ffffffa1'
      c.fillRect(-1.5,-205,3,i%5?6:13)
    }
    c.translate(0,86)
    const forward=new T.Vector3(0,0,-1).applyQuaternion(car.quaternion)
    c.save()
    c.rotate(-Math.atan2(forward.x,-forward.z))
    c.lineCap='round';c.lineJoin='round'
    for(const past of [true,false]) {
      c.beginPath()
      for(let k=0;k<=170;k+=2) {
        const s=this.track.at(index+(past?-k:k))
        c.lineTo((s.p.x-car.position.x)*2.12,(s.p.z-car.position.z)*2.12)
      }
      c.strokeStyle='#0d1825';c.lineWidth=26;c.stroke()
      c.strokeStyle=past?'#778798':'#eef4ff';c.lineWidth=14;c.stroke()
    }
    c.restore()
    c.beginPath()
    c.moveTo(0,-35);c.lineTo(23,19);c.lineTo(0,11);c.lineTo(-23,19);c.closePath()
    c.fillStyle='#ffb342';c.lineWidth=6;c.strokeStyle='#101925';c.stroke();c.fill()
    c.restore()
  }
}
