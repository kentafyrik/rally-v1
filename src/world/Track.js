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
    const snowpack = powderDepth(bankEdge,1)
    const half = [.76,1.68,bankStart,4.81,4.98,5.15,5.33,5.52,5.74,5.96,6.2,bankCrest,6.8,7.15,bankEdge,9,12,extent]
    const symmetric = xs => [...xs.map(x=>-x).reverse(),0,...xs]
    const offsets = symmetric(half)
    const groundOffsets = symmetric([...road,extent])
    const positions = [], ground = [], uv = [], profile = [], colors = []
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
      // Move both ruts together on the racing line. The rigid base remains
      // beneath the thin layer of compressed snow and soft roadside berms.
      const j=s.i
      const centre=1.26*s.bend+.23*Math.sin(j*.187)+.09*Math.sin(j*.64)
      offsets.forEach(x=>{
        const side = Math.sign(x)
        const edge = Math.abs(x)
        const shoulder = T.MathUtils.smoothstep(edge,bankStart,bankCrest)
        // The plough pushes intermittent heaps onto the forest snowpack.
        // Taper the entire heap on both sides so its silhouette rises and
        // falls instead of ending in a raised, continuous shelf.
        const toe=T.MathUtils.smoothstep(edge,bankStart,6)
        const mound=toe*(1-T.MathUtils.smoothstep(edge,6,bankEdge))
        const pile=.27+.15*Math.sin(.49*j+1.22*side)+.12*Math.sin(.95*j-3.4*side)+.09*Math.cos(1.31*j+side)
        const debris=.025*Math.sin(j*2.4+x*5)+.017*Math.cos(j*1.55+x*8)
        const ripple=.022*Math.sin(j*.19+side)+.015*Math.sin(j*.73+x)
        const snow=shoulder*(snowpack+ripple)+mound*(pile+debris)
        const drift=.31*Math.sin(.14*j+side)+.22*Math.sin(.54*j+side*4)
        const lane=edge<bankStart ? centre : 0
        const shift=side*drift*T.MathUtils.smoothstep(edge,1.68,bankStart)*(1-shoulder)
        const across=x+lane+shift
        const cut=edge===.76 ? -.017-.011*Math.sin(.64*j+x) : 0
        const v=s.p.clone().addScaledVector(s.right,across)
        v.y+=snow+roadTexture(j,x)+cut
        positions.push(v.x,v.y,v.z)
        uv.push(.5+x/(2*bankStart),distance)
        profile.push(across,centre)
        const shade=1-.52*T.MathUtils.smoothstep(edge,6,10)
          -.08*(1-toe)*T.MathUtils.smoothstep(edge,3.96,bankStart)+.65*debris*mound
        colors.push(shade,shade,shade)
      })
      // Measure U along each bank face. A horizontal projection would smear
      // the scan precisely where the plough has cut the steepest ledges.
      for(const side of [-1,1]) {
        const mid=i*stride+half.length
        let arc=bankStart
        for(let j=4;j<=half.length;j++) {
          const k=mid+side*j
          arc+=Math.hypot(profile[2*k]-profile[2*(k-side)],positions[3*k+1]-positions[3*(k-side)+1])
          uv[2*k]=.5+side*arc/(2*bankStart)
        }
      }
    }
    const geo = new T.BufferGeometry()
    geo.setAttribute('position',new T.Float32BufferAttribute(positions,3))
    geo.setAttribute('color',new T.Float32BufferAttribute(colors,3))
    geo.setAttribute('profile',new T.Float32BufferAttribute(profile,2))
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
