import * as T from 'three'
import { Glow } from '../world/Glow.js'

const halogen=0xffbc47

// Project a soft dipped cutoff and a long central hotspot. Both headlights
// share a single precomputed cookie for each mode, without shadow cameras rendering.
function beamMap(high) {
  const size=128
  const data=new Uint8Array(size*size*4)
  for(let y=0;y<size;y++)for(let x=0;x<size;x++) {
    const u=(x+.5)*2/size-1, v=(y+.5)*2/size-1
    const spread=Math.exp(-.91*u*u-4.3*v*v)
    const hotspot=Math.exp(-5.5*u*u-43*(v+.025)**2)
    const cutoff=high ? 1 : 1-.94*T.MathUtils.smoothstep(v,.02,.16)
    const power=cutoff*(.08+.56*spread+.36*hotspot)
    const offset=(y*size+x)*4
    data.fill(Math.round(power*255),offset,offset+3)
    data[offset+3]=255
  }
  const map=new T.DataTexture(data,size,size)
  map.minFilter=map.magFilter=T.LinearFilter
  map.needsUpdate=true
  return map
}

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
    this.low=beamMap(false)
    this.high=beamMap(true)
    this.haze=new Glow(4,halogen,0)
    car.add(this.haze)
    this.lights=[-1,1].map(sign=>{
      const lamp=new T.SpotLight(halogen,0,55,.78,.81,2)
      lamp.position.set(.64*sign,.15,-2.12)
      lamp.target.position.set(sign*1.9,-.78,-25)
      car.add(lamp,lamp.target)
      this.haze.addHalo(.87*sign,.08,-6.4,5.8,2.5)
      this.haze.addHalo(1.4*sign,.04,-16,12,4.2)
      return lamp
    })
    const pair=()=>({value:[new T.Vector3(),new T.Vector3()]})
    this.beams={origin:pair(),aim:pair(),outerCone:{value:0},innerCone:{value:0},reach:{value:0},
      strength:{value:0},beamColor:{value:this.lights[0].color}}
  }

  update(mode,volumetric=false) {
    const b=this.beams
    this.haze.visible=mode!==0 && !volumetric
    this.haze.material.uniforms.gain.value=mode===2 ? .014 : .008
    this.lights.forEach((lamp,i)=>{
      lamp.map=mode===2?this.high:this.low
      lamp.intensity=[0,785,1250][mode]
      lamp.distance=mode===2?115:55
      lamp.angle=mode===2 ? .54 : .78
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
