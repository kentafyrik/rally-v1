import * as T from 'three'

export const paint = (color, metalness=0, roughness=.65) => new T.MeshStandardMaterial({color,metalness,roughness})
export function part(parent,geometry,material,x=0,y=0,z=0) {
  const mesh = new T.Mesh(geometry,material)
  mesh.position.set(x,y,z)
  parent.add(mesh)
  return mesh
}
export function box(parent,mat,dimensions,position) {
  return part(parent,new T.BoxGeometry(...dimensions),mat,...position)
}
export function group(parent,x=0,y=0,z=0) {
  const node=new T.Group()
  node.position.set(x,y,z)
  parent.add(node)
  return node
}

export class Headlights {
  constructor(car) {
    this.lights=[-1,1].map(sign=>{
      const lamp=new T.SpotLight(0xfff6e7,0,55,.48,.78,.62)
      lamp.position.set(.64*sign,.15,-2.12)
      lamp.target.position.set(sign*1.9,-.78,-25)
      car.add(lamp,lamp.target)
      return lamp
    })
    const pair=()=>({value:[new T.Vector3(),new T.Vector3()]})
    this.beams={origin:pair(),aim:pair(),outerCone:{value:0},innerCone:{value:0},reach:{value:0},strength:{value:0}}
  }

  update(mode) {
    const b=this.beams
    this.lights.forEach((lamp,i)=>{
      lamp.intensity=[0,32,71][mode]
      lamp.distance=mode===2?115:55
      lamp.angle=mode===2 ? .34 : .5
      lamp.target.position.y=mode===2?-.16:-.78
      lamp.getWorldPosition(b.origin.value[i])
      lamp.target.getWorldPosition(b.aim.value[i]).sub(b.origin.value[i]).normalize()
    })
    const lamp=this.lights[0]
    b.outerCone.value=Math.cos(lamp.angle)
    b.innerCone.value=Math.cos(lamp.angle*(1-lamp.penumbra))
    b.reach.value=lamp.distance
    b.strength.value=[0,1,1.55][mode]
  }
}
