import * as T from 'three'
import RAPIER from '@dimforge/rapier3d-compat'
import { snowMaterial } from './textures.js'

const V = T.Vector3
const up = new V(0,1,0)
// x, altitude, z in metres. Short knots at the apex keep tight bends round.
const route = [
  [0,0,0],[2,0,-39],[18,1,-79],[75,4,-136],[126,7,-211],
  [143,10,-314],[117,12,-451],[119,10,-522],[181,6,-611],
  [286,2,-644],[492,-4,-644],[753,-10,-629],[909,-12,-611],
  [1008,-8,-550],[1053,-5,-427],[1035,1,-334],[978,4,-283],
  [948,6,-277],[921,7,-293],[916,8,-318],[940,9,-356],
  [944,11,-408],[890,14,-456],[799,15,-458],[730,11,-396],
  [697,6,-264],[640,3,-192],[582,-1,-167],[526,-2,-180],
  [466,1,-241],[393,4,-260],[332,8,-222],[322,10,-164],
  [361,12,-105],[496,15,-28],[690,13,36],[888,7,60],[1004,4,118],
  [1068,0,235],[1060,-6,363],[973,-8,463],[794,-7,496],
  [608,-3,491],[509,0,454],[465,5,385],[466,8,317],[509,9,268],
  [520,11,230],[501,12,205],[472,12,201],[423,10,241],
  [341,5,367],[259,2,418],[128,0,410],[39,-3,347],[1,-3,240],[0,0,75]
]

export class Track {
  constructor(scene, world, mobile) {
    this.curve = new T.CatmullRomCurve3(route.map(p=>new V(...p)), true)
    this.curve.arcLengthDivisions = 12000
    this.length = this.curve.getLength()
    this.count = Math.ceil(this.length/1.6)
    this.step = this.length/this.count
    this.samples = this.curve.getSpacedPoints(this.count).slice(0,-1).map((p,i,all)=>{
      const forward = all[(i+1)%this.count].clone().sub(all[(i+this.count-1)%this.count]).normalize()
      const right = new V().crossVectors(forward, up).normalize()
      const rotation = new T.Quaternion().setFromRotationMatrix(new T.Matrix4().makeBasis(
        right, new V().crossVectors(right,forward), forward.clone().negate()))
      return {p, forward, right, rotation, i}
    })
    const offsets = [-19,-11,-8,-7,-6.5,-5.85,-5.25,-4.7,-3.3,-1.7,0,1.7,3.3,4.7,5.25,5.85,6.5,7,8,11,19]
    const positions = [], uv = [], indices = [], colors = []
    const stride = offsets.length
    for (let i=0; i<=this.count; i++) {
      const s = this.at(i)
      const distance = i*this.step
      offsets.forEach((x,j)=>{
        const side = Math.sign(x)
        const shoulder = T.MathUtils.smoothstep(Math.abs(x),4.65,6.75)
        const ripple = Math.sin(s.i*.39+side)*.08 + Math.sin(s.i*1.9+x)*.046
        const mound = shoulder*(.35+ripple+.1*Math.cos(x*1.91))
        const v = s.p.clone().addScaledVector(s.right,x + shoulder*.24*Math.cos(s.i*.36+x))
        v.y += mound + Math.sin(s.i*.89+x*.8)*.006 + .009*Math.cos(s.i*.38-x)
        positions.push(v.x,v.y,v.z)
        uv.push(.5+T.MathUtils.clamp(x,-7,7)/14 + Math.max(0,Math.abs(x)-7)*side*.007, distance/22)
        const shade = 1 - .56*T.MathUtils.smoothstep(Math.abs(x),6,10) - shoulder*.8*Math.abs(ripple)
        colors.push(shade,shade,shade)
        if (i<this.count && j<stride-1) {
          const a = i*stride+j, b = a+stride
          indices.push(a,a+1,b, b,a+1,b+1)
        }
      })
    }
    const geo = new T.BufferGeometry()
    geo.setAttribute('position',new T.Float32BufferAttribute(positions,3))
    geo.setAttribute('color',new T.Float32BufferAttribute(colors,3))
    geo.setAttribute('uv',new T.Float32BufferAttribute(uv,2))
    geo.setIndex(indices)
    geo.computeVertexNormals()
    // Two ranges share the same GPU buffers when crossing the start/finish seam.
    this.segments = []
    this.indicesPerStep = (stride-1)*6
    const surface = new T.Mesh(geo,snowMaterial(mobile))
    surface.receiveShadow = true
    const wrapGeo = new T.BufferGeometry()
    for(const [name,attr] of Object.entries(geo.attributes)) wrapGeo.setAttribute(name,attr)
    wrapGeo.setIndex(geo.index)
    const wrap = new T.Mesh(wrapGeo,surface.material)
    wrap.receiveShadow = true
    this.segments.push(geo,wrapGeo)
    scene.add(surface,wrap)
    world.createCollider(RAPIER.ColliderDesc.trimesh(geo.attributes.position.array, new Uint32Array(indices))
      .setFriction(.4).setCollisionGroups(0x0001ffff))
  }

  update(index) {
    const first = this.at(index-115).i
    const length = Math.min(230,this.count-first)
    const n = this.indicesPerStep
    this.segments[0].setDrawRange(first*n,length*n)
    this.segments[1].setDrawRange(0,(230-length)*n)
  }

  at(i) {
    return this.samples[((i%this.count)+this.count)%this.count]
  }

  nearest(point, index) {
    let best = Infinity, match
    for (let i=index-10; i<=index+10; i++) {
      const sample = this.at(i)
      const d = sample.p.distanceToSquared(point)
      if (d<best) { match=sample; best=d }
    }
    return match
  }
}
