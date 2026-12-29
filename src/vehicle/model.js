import * as T from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'

export const paint = (color, metalness=0, roughness=.65) => new T.MeshStandardMaterial({color,metalness,roughness})
export const lit = color => new T.MeshBasicMaterial({color,toneMapped:false})
export function part(parent,geometry,material,x=0,y=0,z=0) {
  const mesh = new T.Mesh(geometry,material)
  mesh.position.set(x,y,z)
  parent.add(mesh)
  return mesh
}
export function box(parent,mat,dimensions,position,r=0) {
  const geo = r ? new RoundedBoxGeometry(...dimensions,2,r) : new T.BoxGeometry(...dimensions)
  return part(parent,geo,mat,...position)
}
export function bar(parent,mat,start,end,width,height=width) {
  const a=new T.Vector3(...start), b=new T.Vector3(...end)
  const mesh=box(parent,mat,[width,height,a.distanceTo(b)],a.clone().lerp(b,.5).toArray(),width*.22)
  mesh.lookAt(parent.localToWorld(b))
  return mesh
}
export function group(parent,x=0,y=0,z=0) {
  const node=new T.Group()
  node.position.set(x,y,z)
  parent.add(node)
  return node
}

export function exterior(car,mobile) {
  const body=group(car)
  const blue=paint(0x234b8e,.39,.23), black=paint(0x101318), glass=paint(0x142337,.5,.16)
  const rim=paint(0x888a91,.5), red=lit(0xe91423)
  box(body,blue,[1.83,.57,4.42],[0,.015,0],.15)
  box(body,blue,[1.74,.22,4.15],[0,.245,0],.11)
  box(body,glass,[1.61,.63,2.25],[0,.507,.17],.23)
  box(body,blue,[1.52,.11,1.78],[0,.816,.19],.055)
  box(body,black,[1.72,.11,4.35],[0,-.24,0],.052)
  box(body,blue,[1.81,.084,.29],[0,.61,2.01],.026)
  box(body,black,[1.67,.32,.11],[0,.135,2.18],.05)
  box(body,lit(0xe1e5df),[.46,.125,.02],[0,-.083,2.22])
  const wheels=[]
  for(const side of [-1,1]) {
    box(body,blue,[.13,.32,.2],[side*.68,.46,2],.04)
    box(body,blue,[.24,.135,.23],[side*.953,.411,-.65],.055)
    for(const x of [.426,.68]) {
      part(body,new T.TorusGeometry(x>.5 ? .096:.078,.021,8,32),red,x*side,.15,2.25)
    }
    part(body,new T.CylinderGeometry(.068,.068,.17,20),black,side*.66,-.194,2.19).rotation.x=Math.PI/2
  }
  for(const z of [-1.26,1.39]) for(const side of [-1,1]) {
    const wheel=group(body,side*.827,-.21,z)
    const tyre=group(wheel)
    tyre.rotation.z=Math.PI/2
    part(tyre,new T.CylinderGeometry(.337,.337,.235,32),black)
    part(tyre,new T.CylinderGeometry(.216,.216,.242,24),rim)
    for(let j=0;j<5;j++)box(tyre,black,[.36,.245,.028],[0,0,0]).rotation.y=j*Math.PI/5
    wheels.push(wheel)
  }
  // Hood remains visible from the driver's seat.
  const hood=box(car,blue,[1.76,.104,1.35],[0,.327,-1.5],.05)
  hood.rotation.x=-.057
  const lamps=[]
  for (const sign of [-1,1]) {
    const headlight = new T.SpotLight(0xfff1d6,250,90,.51,.62,1.55)
    headlight.position.set(.651*sign,.117,-2.26)
    headlight.target.position.set(sign*1.9,-1.06,-25)
    headlight.castShadow=true
    headlight.shadow.autoUpdate=!mobile
    headlight.shadow.mapSize.setScalar(mobile?256:512)
    headlight.shadow.bias=-.0004
    headlight.shadow.normalBias=.035
    headlight.shadow.camera.near=.35
    headlight.shadow.camera.far=75
    car.add(headlight,headlight.target)
    const lens=box(body,lit(0xfff1d6),[.446,.155,.06],[sign*.61,.139,-2.192],.025)
    lamps.push({headlight,lens})
  }
  let shadowFrame=0, lastMode
  return (vehicle,inside,mode)=>{
    body.visible=!inside
    red.color.set(vehicle.brake>.12?0xff534a:0xdc1021)
    wheels.forEach((m,i)=>{
      const w=vehicle.wheels[i]
      m.position.y=w.mount.y-w.length
      m.rotation.set(-w.spin,w.front?-vehicle.steer:0,0,'YXZ')
    })
    for (let i=0;i<lamps.length;i++) {
      const {headlight,lens}=lamps[i]
      // Alternate the two shadow maps on small GPUs. Refresh both on beam changes.
      headlight.shadow.needsUpdate=mode!==lastMode || (mode>0 && i===shadowFrame%2)
      headlight.intensity=[0,470,1280][mode]
      headlight.distance=mode===2?126:64
      headlight.angle=mode===2 ? .41:.54
      headlight.target.position.y=mode===2?-.31:-1.55
      lens.material.color.set(mode?0xfff1d6:0x465161)
    }
    lastMode=mode
    shadowFrame++
  }
}
