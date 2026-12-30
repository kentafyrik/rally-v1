import * as T from 'three'
import RAPIER from '@dimforge/rapier3d-compat'
import { snowMaterial } from './Surface.js'

const V = T.Vector3
const up = new V(0,1,0)
export const bankStart = 4.65, bankCrest = 6.45, bankEdge = 7.5

export function powderDepth(edge, shoulder) {
  return .65*shoulder - .21*T.MathUtils.smoothstep(edge,bankCrest,bankEdge)
}

function roadTexture(i,x) {
  return Math.sin(i*.89+x*.8)*.006 + .009*Math.cos(i*.38-x)
}

function stripIndices(count, stride) {
  const indices = new Uint32Array(count*(stride-1)*6)
  let k = 0
  for (let i=0; i<count; i++) for (let j=0; j<stride-1; j++) {
    const a = i*stride+j, b = a+stride
    indices.set([a,a+1,b, b,a+1,b+1],k)
    k += 6
  }
  return indices
}

// Lay out tangent straights and circular bends in metres before sampling the
// closed spline. Positive turns go right. Keep radii wider than the 19 m mesh.
function route() {
  const knots = []
  let x = 0, z = 0, heading = 0
  function advance(distance, turn = 0) {
    const steps = Math.ceil(distance/(turn ? 5 : 14))
    const delta = turn/steps
    const chord = turn ? 2*distance/turn*Math.sin(delta/2) : distance/steps
    for (let i=0; i<steps; i++) {
      const altitude = 7*Math.sin(x/245) + 4*Math.sin(z/170) + 2*Math.sin((x-z)/110)
      knots.push(new V(x,altitude,z))
      x += chord*Math.sin(heading+delta/2)
      z -= chord*Math.cos(heading+delta/2)
      heading += delta
    }
  }
  function bend(degrees,radius) {
    const turn = T.MathUtils.degToRad(degrees)
    advance(Math.abs(turn)*radius,turn)
  }

  advance(660)
  bend(90,47)
  advance(65)
  for (const angle of [-45,90,-90,90,-45]) bend(angle,65)
  advance(65)
  bend(180,26)
  advance(200)
  bend(-180,27)

  advance(540)
  bend(60,235)
  advance(105)
  bend(-60,235)
  advance(350)
  bend(90,51)
  advance(95)
  bend(90,38)
  advance(120)
  bend(-180,25)
  advance(185)
  bend(90,46)
  advance(105)
  bend(90,49)

  advance(600)
  for (const angle of [60,-120,120,-60]) bend(angle,57)
  advance(60)
  bend(-90,45)
  advance(96)
  bend(90,41)
  advance(x-220)
  bend(90,220)
  advance(z)
  return knots
}

export class Track {
  constructor(scene, world, assets) {
    this.curve = new T.CatmullRomCurve3(route(), true)
    this.curve.arcLengthDivisions = this.curve.points.length*40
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
    for (const s of this.samples) {
      const delta = this.at(s.i+5).forward.clone().sub(this.at(s.i-5).forward)
      s.bend = T.MathUtils.clamp(delta.dot(s.right)*38/(10*this.step),-1,1)
    }
    const road = [1.7,3.3,bankStart]
    const extent = 19
    const half = [...road,5,5.4,5.8,6.15,bankCrest,6.8,7.15,bankEdge,9,12,extent]
    const symmetric = xs => [...xs.map(x=>-x).reverse(),0,...xs]
    const offsets = symmetric(half)
    const groundOffsets = symmetric([...road,extent])
    const positions = [], ground = [], uv = [], bends = [], colors = []
    const stride = offsets.length
    let distance=0
    for (let i=0; i<=this.count; i++) {
      const s = this.at(i)
      if(i)distance+=s.p.distanceTo(this.samples[i-1].p)
      // One flat strip per shoulder, independent of the visible snow profile.
      for (const x of groundOffsets) {
        const y = s.p.y + (Math.abs(x)<bankStart ? roadTexture(s.i,x) : 0)
        ground.push(s.p.x+s.right.x*x,y,s.p.z+s.right.z*x)
      }
      offsets.forEach(x=>{
        const side = Math.sign(x)
        const edge = Math.abs(x)
        const shoulder = T.MathUtils.smoothstep(edge,bankStart,bankCrest)
        const back = T.MathUtils.smoothstep(edge,bankCrest,bankEdge)
        const ripple = Math.sin(s.i*.19+side)*.035 + Math.sin(s.i*.73+x)*.019
        const mound = powderDepth(edge,shoulder) + shoulder*ripple
        const v = s.p.clone().addScaledVector(s.right,x + (shoulder-back)*.1*Math.cos(s.i*.23+side))
        v.y += mound + roadTexture(s.i,x)
        positions.push(v.x,v.y,v.z)
        uv.push(.5+x/(2*bankStart),distance)
        bends.push(s.bend)
        const shade = 1 - .56*T.MathUtils.smoothstep(Math.abs(x),6,10) - shoulder*.8*Math.abs(ripple)
        colors.push(shade,shade,shade)
      })
    }
    const geo = new T.BufferGeometry()
    geo.setAttribute('position',new T.Float32BufferAttribute(positions,3))
    geo.setAttribute('color',new T.Float32BufferAttribute(colors,3))
    geo.setAttribute('bend',new T.Float32BufferAttribute(bends,1))
    geo.setAttribute('uv',new T.Float32BufferAttribute(uv,2))
    geo.setIndex(new T.BufferAttribute(stripIndices(this.count,stride),1))
    geo.computeVertexNormals()
    // The start/finish vertices share positions but have distinct V coordinates.
    const normals=geo.attributes.normal
    for(let j=0;j<stride;j++) {
      const end=this.count*stride+j
      const n=new V().fromBufferAttribute(normals,j).add(new V().fromBufferAttribute(normals,end)).normalize()
      normals.setXYZ(j,n.x,n.y,n.z)
      normals.setXYZ(end,n.x,n.y,n.z)
    }
    // Two ranges share the same GPU buffers when crossing the start/finish seam.
    this.segments = []
    this.indicesPerStep = (stride-1)*6
    const surface = new T.Mesh(geo,assets ? snowMaterial(assets,2*bankStart,distance) : undefined)
    surface.receiveShadow = true
    const wrapGeo = new T.BufferGeometry()
    for(const [name,attr] of Object.entries(geo.attributes)) wrapGeo.setAttribute(name,attr)
    wrapGeo.setIndex(geo.index)
    const wrap = new T.Mesh(wrapGeo,surface.material)
    wrap.receiveShadow = true
    this.segments.push(geo,wrapGeo)
    scene.add(surface,wrap)
    world.createCollider(RAPIER.ColliderDesc.trimesh(new Float32Array(ground), stripIndices(this.count,groundOffsets.length))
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
