import * as T from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js'
import { filtered } from '../world/textures.js'
import { Windshield } from './Windshield.js'
import { group, paint, lit, part, box, bar } from './model.js'

function instrument(parent,x,y,r,max,step,units) {
  const base=group(parent,x,y,-.52)
  base.rotation.x=-.19
  const canvas=document.createElement('canvas')
  canvas.width=canvas.height=512
  const c=canvas.getContext('2d')
  c.translate(256,256)
  const bg=c.createRadialGradient(0,0,0,0,0,255)
  bg.addColorStop(0,'#17212e');bg.addColorStop(.83,'#080e14');bg.addColorStop(1,'#26323d')
  c.fillStyle=bg;c.fillRect(-256,-256,512,512)
  c.textAlign='center';c.textBaseline='middle'
  const angle=value=>Math.PI*(.78+1.44*value/max)
  for(let i=0;i<=max/step*5;i++) {
    const num=i/5*step, a=angle(num)
    const color=max===9 && num>=7?'#ff4e30':'#edfaff'
    c.save();c.rotate(a)
    c.fillStyle=color
    c.shadowColor=color;c.shadowBlur=8
    c.fillRect(i%5?209:191,-(i%5?1.4:3),i%5?13:34,i%5?2.8:6)
    c.restore()
    if(i%5===0){
      c.fillStyle=color;c.font='italic bold 34px sans-serif'
      c.fillText(num,Math.cos(a)*155,Math.sin(a)*155)
    }
  }
  c.fillStyle='#b1c4d9';c.font='bold 23px sans-serif';c.fillText(units,0,83)
  c.fillStyle='#ffac55';c.font='italic bold 21px sans-serif';c.fillText(max===9?'TWIN TURBO':max===280?'RWD':'●',0,127)
  const tex=filtered(new T.CanvasTexture(canvas))
  tex.colorSpace=T.SRGBColorSpace
  part(base,new T.TorusGeometry(r,.004,7,64),paint(0x777d89,.6),0,0,0)
  part(base,new T.CircleGeometry(r,64),new T.MeshBasicMaterial({map:tex,toneMapped:false}))
  const needle=group(base,0,0,.002)
  box(needle,lit(0xff542e),[r*1.08,.0028,.001],[r*.348,0,0])
  part(base,new T.CircleGeometry(r*.128,24),lit(0x27303a),0,0,.004)
  return value=>needle.rotation.z=-angle(Math.min(value,max))
}

function makeWheel(root,leather,trim) {
  const wheel=group(root,-.36,.285,-.402)
  const rack=group(wheel)
  wheel.rotation.x=-.32
  const radius=.201
  const rim=new T.TorusGeometry(radius,.021,16,96)
  part(rack,rim,leather)
  const stitch=paint(0xad4521)
  part(rack,new T.TorusGeometry(radius-.012,.00085,5,100),stitch,0,0,.0175)
  const marker=part(rack,new T.TorusGeometry(radius,.0216,14,8,.091),lit(0xffad39))
  marker.rotation.z=Math.PI/2-.0455
  for(const side of [-1,1]) {
    bar(rack,trim,[side*.047,.002,0],[side*.19,.03,0],.028,.049)
    box(rack,leather,[.05,.07,.036],[side*.089,.012,.009],.01)
    for(let i=0;i<3;i++)box(rack,paint(0x495461),[.024,.009,.01],[side*.094,.03-.016*i,.027],.003)
    box(root,trim,[.033,.112,.012],[-.36+side*.145,.31,-.475],.005)
    bar(root,leather,[-.36+side*.052,.26,-.56],[-.36+side*.229,.31,-.586],.019)
  }
  box(rack,trim,[.052,.15,.031],[0,-.119,0],.012)
  box(rack,leather,[.162,.13,.06],[0,0,.013],.028)
  for(let i=0;i<3;i++) box(rack,lit(i===2?0xff962d:0xe3eaf5),[.009,.024,.002],[(i-1)*.013,0,.044]).rotation.z=-.38
  return rack
}

function dashboard(root) {
  const leather=paint(0x20242b,0,.82),trim=paint(0x636b78,.38,.34),dark=paint(0x0c1015)
  box(root,leather,[1.96,.285,.418],[0,.237,-.765],.061)
  box(root,dark,[1.94,.043,.317],[0,.382,-.776],.018)
  box(root,trim,[1.81,.009,.016],[0,.205,-.552],.003)
  box(root,leather,[.63,.29,.242],[-.36,.297,-.753],.058)
  box(root,dark,[.56,.238,.041],[-.36,.302,-.568],.02)
  box(root,leather,[.61,.026,.25],[-.36,.435,-.64],.012)
  const tach=instrument(root,-.456,.327,.094,9,1,'×1000 r/min')
  const speed=instrument(root,-.264,.327,.094,280,40,'km/h')
  const boost=instrument(root,-.594,.309,.042,2,.5,'bar')
  const fuel=instrument(root,-.126,.309,.042,100,25,'FUEL')
  const rack=makeWheel(root,leather,trim)
  // Twin rectangular vents, centre console and auxiliary gauges.
  const consoleGroup=group(root,.155,.231,-.55)
  consoleGroup.rotation.y=-.16
  box(consoleGroup,leather,[.39,.35,.102],[0,-.028,0],.018)
  for(const sign of [-1,1]) {
    box(consoleGroup,dark,[.146,.083,.024],[sign*.092,.078,.047],.009)
    for(let i=0;i<6;i++)box(consoleGroup,trim,[.135,.004,.018],[sign*.092,.048+i*.012,.057])
    box(consoleGroup,leather,[.038,.016,.02],[sign*.092,.08,.066],.003)
    part(consoleGroup,new T.CylinderGeometry(.031,.031,.03,24),trim,sign*.13,-.035,.06).rotation.x=Math.PI/2
  }
  box(consoleGroup,lit(0xa62919),[.021,.038,.015],[0,.078,.054],.005)
  box(consoleGroup,dark,[.17,.068,.012],[0,-.032,.058])
  for(let i=0;i<14;i++)box(consoleGroup,lit(i<11?0xffac47:0x544136),[.007,.018,.004],[-.067+i*.01,-.031,.065])
  for(const side of [-1,1]) {
    bar(root,leather,[side*.94,.308,-.959],[side*.77,.955,-.092],.103,.095)
    bar(root,dark,[side*.874,.358,-.992],[side*.738,.96,-.11],.029,.06)
    box(root,leather,[.15,.43,1.78],[side*.935,.13,-.016],.046)
    box(root,trim,[.013,.012,1.45],[side*.856,.25,.026])
    const mirror=group(root,side*.999,.429,-.562)
    mirror.rotation.y=-side*.49
    box(mirror,dark,[.235,.127,.089],[0,0,0],.036)
    box(mirror,paint(0x6385a4,.21),[.209,.1,.016],[0,0,.04],.008)
  }
  box(root,dark,[1.72,.07,1.4],[0,1.023,.114],.025)
  return (car,angle)=>{
    rack.rotation.z=-car.steer/.575*angle*Math.PI/360
    speed(car.speed*3.6)
    tach(car.rpm/1000)
    boost(car.throttle*car.rpm/4300)
    fuel(80)
  }
}

export class CarInterior {
  constructor(parent) {
    this.root=group(parent)
    const illumination=new T.PointLight(0xc8deff,1.95,1.36,1.5)
    illumination.position.set(-.26,.72,.065)
    this.root.add(illumination)
    this.procedural=group(this.root)
    this.dials=dashboard(this.procedural)
    this.glass=new Windshield(this.root)
  }

  async load(url) {
    const draco=new DRACOLoader().setDecoderPath(import.meta.env.BASE_URL+'draco/')
    try {
      const {scene}=await new GLTFLoader().setDRACOLoader(draco).loadAsync(url)
      this.root.add(scene)
      this.procedural.visible=false
      this.customWheel=scene.getObjectByName('SteeringWheel')
    } finally { draco.dispose() }
  }

  update(vehicle,inside,wipers,dt,angle,lights) {
    this.root.visible=inside
    this.glass.update(dt,wipers,vehicle.speed,inside,lights)
    if(!inside)return
    this.dials(vehicle,angle)
    if(this.customWheel)this.customWheel.rotation.z=-vehicle.steer/.575*angle*Math.PI/360
  }
}
