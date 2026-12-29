import * as T from 'three'
import RAPIER from '@dimforge/rapier3d-compat'
import { bankEdge } from './Track.js'
import { randomSequence } from './textures.js'

const V = T.Vector3
function conifer(seed, detail, mobile) {
  const random = randomSequence(seed)
  const pos = [], rgb = []
  function triangle(a,b,c,color,value) {
    const tint = new T.Color(color).multiplyScalar(value)
    for (const v of [a,b,c]) {
      pos.push(...v)
      rgb.push(tint.r,tint.g,tint.b)
    }
  }
  const point = (a,y,r) => [Math.sin(a)*r,y,Math.cos(a)*r]
  for(let j=0;j<7;j++) {
    const a = j*2*Math.PI/7, b = (j+1)*2*Math.PI/7
    triangle(point(a,-.6,.18),point(b,-.6,.18),point(b,8,.075),0x403839,.82)
    triangle(point(a,-.6,.18),point(b,8,.075),point(a,8,.075),0x504746,.82)
  }
  const layers = detail ? (mobile?11:16) : (mobile?6:8)
  for(let i=0; i<layers; i++) {
    const t = i/layers, y = .95+9.1*t
    const span = (1-t)**.72*1.68+.08
    const count = detail ? (mobile?9:13) : 6
    const phase = random()*6
    for(let j=0;j<count;j++) {
      const a = (j+random()*.24)*Math.PI*2/count + phase
      const r = span*(.68+.44*random())
      const h = y + (random()-.5)*span*.31
      const l = point(a-3.9/count,h-.12,r*.64)
      const b = point(a+3.9/count,h+.06,r*.74)
      const end = point(a,h-.26,r)
      const top = [0,y+(detail?1.46:1.86),0]
      const light = .52 + .38*random() + t*.11
      triangle(top,l,end,0x183338,light)
      triangle(top,end,b,0x203638,light)
      const cap = point(a,h+.025,r*.9)
      const mid = point(a,h+.4,r*.61)
      triangle(top,l,mid,0x9aafbd,light)
      triangle(top,mid,b,0xe2eaf0,light)
      triangle(mid,l,cap,0xb6c4ce,light)
      triangle(mid,cap,b,0xf1f7ff,light)
      if (detail && !mobile) {
        for(let k=0;k<4;k++) {
          const angle = a+(k-1.5)*.107
          const tip = point(angle,h-.29-random()*.31,r*(.79+random()*.25))
          triangle(mid,point(angle-.091,h-.13,r*.76),tip,0x1a3032,light)
          triangle(cap,mid,point(angle,h-.07,r*.97),0xb2c1ca,light)
        }
      }
    }
  }
  const geo = new T.BufferGeometry()
  geo.setAttribute('position',new T.Float32BufferAttribute(pos,3))
  geo.setAttribute('color',new T.Float32BufferAttribute(rgb,3))
  geo.computeVertexNormals()
  return geo
}

function instance(scene,geo,material,capacity) {
  const mesh = new T.InstancedMesh(geo,material,capacity)
  mesh.frustumCulled = false
  mesh.count = 0
  mesh.instanceMatrix.setUsage(T.DynamicDrawUsage)
  scene.add(mesh)
  return mesh
}

export class Forest {
  constructor(scene,world,track,mobile) {
    this.track = track
    this.mobile = mobile
    const random = randomSequence(355)
    const form = new T.Object3D()
    const batches = this.batches = []
    const add = (...args)=>{const mesh = instance(scene,...args); batches.push(mesh); return mesh}
    const treeMat = new T.MeshLambertMaterial({vertexColors:true,side:T.DoubleSide})
    treeMat.shadowSide = T.DoubleSide
    this.near = [add(conifer(35,true,mobile),treeMat,250),add(conifer(291,true,mobile),treeMat,250)]
    this.far = add(conifer(80,false,mobile),treeMat,1800)
    this.near.forEach(m=>{m.castShadow=true; m.receiveShadow=true})
    this.rows = track.samples.map(({p,right,forward})=>{
      const row = []
      function place(mesh,point,yaw,sx=1,sy=sx) {
        form.position.copy(point)
        form.rotation.y = yaw
        form.scale.set(sx,sy,sx)
        form.updateMatrix()
        row.push({mesh,matrix:form.matrix.clone()})
      }
      for(const side of [-1,1]) {
        for(let depth=0; depth<7; depth++) {
          if(random()<(depth===0 ? .43:.52)) continue
          const distance = bankEdge+1+random()*1.2+depth*(2.55+random()*.9)
          const root = p.clone().addScaledVector(right,distance*side).addScaledVector(forward,random()*1.5-.75)
          const scale = .56+random()*.84
          place(this.near[random()<.5?0:1],root,random()*6.28,scale*(.7+random()*.38),scale)
          if(depth<4) world.createCollider(RAPIER.ColliderDesc.cylinder(3,.16*scale)
            .setRestitution(.4).setRestitutionCombineRule(RAPIER.CoefficientCombineRule.Max)
            .setFriction(.12).setFrictionCombineRule(RAPIER.CoefficientCombineRule.Min)
            .setTranslation(root.x,root.y+2.8,root.z).setCollisionGroups(0x0002ffff))
        }
      }
      return row
    })
  }

  update(index) {
    if (this.last!==undefined && Math.abs(index-this.last)<3) return
    this.last = index
    this.batches.forEach(m=>m.count=0)
    const range = this.mobile ? 82 : 104
    for(let k=-range;k<=range;k++) {
      const row = this.rows[this.track.at(index+k).i]
      for (const item of row) {
        let mesh = item.mesh
        const e=item.matrix.elements, p=this.track.at(index).p
        const d2=(p.x-e[12])**2+(p.z-e[14])**2
        if (d2>range*range*this.track.step**2) continue
        if (d2>(this.mobile?22:33)**2) mesh=this.far
        if (mesh.count<mesh.instanceMatrix.count) mesh.setMatrixAt(mesh.count++,item.matrix)
      }
    }
    this.batches.forEach(m=>{m.instanceMatrix.needsUpdate=true})
  }
}
