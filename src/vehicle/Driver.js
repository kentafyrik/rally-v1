import * as T from 'three'
import { group, part } from './model.js'

const V=T.Vector3,Q=T.Quaternion
const {clamp,smoothstep}=T.MathUtils
const radius=.159, grip=.49
const axis=new V(0,0,1)
const wristScale=.81
const origin=node=>node.getWorldPosition(new V())

// Taper from a ribbed cuff into a loose, subtly gathered jacket sleeve.
// The local Z axis runs from wrist to elbow.
function sleeve(parent,material) {
  const profile=[[.023,-.004],[.037,-.003],[.041,.001],[.042,.01],[.044,.016],[.042,.021],[.043,.026],
    [.052,.03],[.055,.04],[.053,.05],[.059,.061],[.061,.079],[.06,.09],[.065,.112],
    [.066,.15],[.068,.173],[.066,.194],[.071,.22],[.072,.257],[.074,.31],[.078,.42],[.079,.55]]
  const geo=new T.LatheGeometry(profile.map(([r,z])=>new T.Vector2(r*(.913-.12*smoothstep(z,.037,.18)),z)),24)
  const pos=geo.attributes.position
  for(let i=0;i<pos.count;i++) {
    const a=Math.atan2(pos.getX(i),pos.getZ(i)),y=pos.getY(i)
    const fold=Math.sin(y*101+2*Math.sin(a*2+y*17))
    const ripple=smoothstep(y,.008,.048)*(.004*Math.sin(a*6+y*29)+.003*Math.sin(a*3-y*34)+.004*fold)
    pos.setXYZ(i,pos.getX(i)+ripple*Math.sin(a),y+2*ripple,pos.getZ(i)+ripple*Math.cos(a))
  }
  geo.computeVertexNormals()
  geo.rotateX(Math.PI/2)
  return part(parent,geo,material)
}

// A single recessed horn button. Paint the alloy rim, screws and
// compass insignia once, so the entire face rotates with the steering shaft.
function hornButton(wheel,shade) {
  const canvas=document.createElement('canvas')
  canvas.width=canvas.height=256
  const c=canvas.getContext('2d')
  c.translate(128,128)
  const disc=(r,color)=>{
    c.fillStyle=color
    c.beginPath()
    c.arc(0,0,r,0,Math.PI*2)
    c.fill()
  }
  disc(128,'#76787a')
  disc(122,'#18191b')
  disc(83,'#08090b')
  disc(76,'#afb8bf')
  disc(71,'#283944')
  for(let i=0;i<6;i++) {
    c.rotate(Math.PI/3)
    c.save()
    c.translate(0,101)
    disc(12,'#08080a')
    disc(9,'#b9b8b4')
    disc(4,'#373331')
    c.restore()
  }
  for(let i=0;i<4;i++) {
    c.fillStyle=i===0?'#ff7315':'#cddae2'
    c.beginPath()
    c.moveTo(0,-64)
    c.lineTo(17,-4)
    c.lineTo(0,0)
    c.lineTo(-17,-4)
    c.fill()
    c.rotate(Math.PI/2)
  }
  const map=new T.CanvasTexture(canvas)
  map.colorSpace=T.SRGBColorSpace
  const mat=new T.MeshStandardMaterial({map,metalness:.28,roughness:.32,
    emissiveMap:map,emissiveIntensity:.09,emissive:0xf6e1c5})
  mat.onBeforeCompile=shade
  part(wheel,new T.CircleGeometry(.035,32),mat,0,0,-.048)
}

class Grip {
  constructor(rig,side,shell) {
    this.side=side
    this.shell=shell
    this.angle=grip
    this.lift=0
    this.elapsed=1
    const bone=name=>rig.getObjectsByProperty('isBone',true)
      .find(node=>node.name.startsWith(name+'_'+(side<0?'l':'r')+'_'))
    const arm=bone('lowerarm'),wrist=origin(bone('hand'))
    // Recover palm direction and knuckle line from the original bind pose.
    const forward=origin(bone('middle_01')).sub(wrist).normalize()
    const up=origin(bone('index_01')).sub(origin(bone('pinky_01'))).normalize()
    const right=new V().crossVectors(forward,up).normalize()
    up.crossVectors(right,forward)
    const align=new Q().setFromRotationMatrix(new T.Matrix4().makeBasis(right,up,forward.negate())).invert()
    this.frame=group(rig)
    const anchor=group(this.frame)
    anchor.attach(arm)
    anchor.quaternion.copy(align)
    anchor.position.copy(wrist).applyQuaternion(align).negate()
    this.frame.scale.setScalar(wristScale)
    this.frame.updateMatrixWorld(true)

    // Fit all fifteen phalanges to the thickness of the physical rim. Store
    // local open/closed rotations so the fingers can uncurl during a regrip.
    this.fingers=[]
    const aim=(joint,from,to)=>{
      const open=joint.quaternion.clone()
      const delta=new Q().setFromUnitVectors(from.normalize(),to.normalize())
      const rotation=joint.parent.getWorldQuaternion(new Q())
      joint.quaternion.premultiply(rotation.clone().invert().multiply(delta).multiply(rotation))
      this.fingers.push({joint,open,closed:joint.quaternion.clone()})
    }
    for(const digit of ['index','middle','ring','pinky','thumb']) {
      const joints=['01','02','03'].map(suffix=>bone(digit+'_'+suffix))
      const thumb=digit==='thumb'
      const directions=thumb ? [[.84,.42,-.36],[.22,.48,-.86],[-.49,.32,-.82]]
        : [[.57,.02,-.82],[.9,.03,.44],[-.25,.13,.97]]
      joints.forEach((j,i)=>{
        const from=i<2?origin(joints[i+1]).sub(origin(j))
          :new V(-side,0,0).applyQuaternion(j.getWorldQuaternion(new Q()))
        const [x,y,z]=directions[i]
        aim(j,from,new V(-side*x,y,z))
      })
    }
    this.offset=new V(side*.023,-.009,.083)
    this.tilt=new Q().setFromEuler(new T.Euler(.91,side*.055,0,'YXZ'))
    this.elbow=new V(side*.233,-.398,.265)
  }

  // Turn with the shaft while the elbow can follow. At the end of a stroke
  // unload one hand, reach across the rim, then close on the next grip.
  reach(delta,dt,angle,busy) {
    const step=-this.side*delta
    if(this.elapsed<1) {
      this.elapsed=Math.min(1,this.elapsed+dt/.225)
      const t=this.elapsed
      this.angle=T.MathUtils.lerp(this.start,this.end,t*t*(3-2*t))
      this.lift=Math.sin(t*Math.PI)**2
    } else {
      this.angle=clamp(this.angle+step,-.74,1.84)
      this.lift=0
      if(!busy && ((this.angle<-.63 && step<0) || (this.angle>1.69 && step>0))) {
        this.start=this.angle
        this.end=step>0 ? -.22 : 1.2
        this.elapsed=0
      } else if(Math.abs(angle)<.75) {
        this.angle=T.MathUtils.damp(this.angle,grip-angle*this.side,12,dt)
      }
    }
  }

  pose() {
    const {side,lift,frame,shell}=this
    frame.quaternion.setFromAxisAngle(axis,this.angle*side)
    frame.quaternion.multiply(this.tilt)
    frame.position.copy(this.offset)
    frame.position.x+=lift*side*.034
    frame.position.z+=lift*.046
    frame.position.applyQuaternion(frame.quaternion)
    frame.position.x+=side*radius*Math.cos(this.angle)
    frame.position.y+=radius*Math.sin(this.angle)
    shell.position.copy(frame.position)
    shell.quaternion.setFromUnitVectors(axis,this.direction.copy(this.elbow).sub(shell.position).normalize())
    for(const {joint,closed,open} of this.fingers)joint.quaternion.copy(closed).slerp(open,lift*.8)
  }
  direction=new V()
}

export class Driver {
  constructor(parent,{driver,wheel},shade) {
    const column=group(parent,-.381,.3534,-.227)
    column.rotation.x=-.296
    this.wheel=wheel
    this.previous=0
    const jacket=new T.MeshStandardMaterial({color:0x30353a,roughness:.83})
    jacket.onBeforeCompile=shade
    const shells=[sleeve(column,jacket),sleeve(column,jacket)]
    // Attach while the rig is still at identity so all joint positions are
    // measured in the driver's local frame, independent of the car's spawn.
    driver.updateMatrixWorld(true)
    this.hands=[new Grip(driver,-1,shells[0]),new Grip(driver,1,shells[1])]
    for(const model of [driver,wheel])model.traverse(node=>{
      if(!node.isMesh)return
      node.material.onBeforeCompile=shade
      if(node.isSkinnedMesh)node.frustumCulled=false
    })
    hornButton(wheel,shade)
    column.add(driver,wheel)
    this.update(0,0)
  }
  update(angle,dt) {
    this.wheel.rotation.z=-angle
    const delta=clamp(angle-this.previous,-dt*10,dt*10)
    this.previous=angle
    for(let i=0;i<2;i++) {
      this.hands[i].reach(delta,dt,angle,this.hands[1-i].elapsed<1)
      this.hands[i].pose()
    }
  }
}
