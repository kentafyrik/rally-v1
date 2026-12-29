import * as T from 'three'
import RAPIER from '@dimforge/rapier3d-compat'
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

function chevron(direction) {
  const canvas = document.createElement('canvas')
  canvas.width = 512
  canvas.height = 256
  const c = canvas.getContext('2d')
  c.fillStyle='#e9efed'
  c.fillRect(0,0,512,256)
  if (direction<0) { c.translate(512,0); c.scale(-1,1) }
  for(let x=14;x<510;x+=166) {
    c.fillStyle='#ea321d'
    c.beginPath()
    c.moveTo(x,7); c.lineTo(x+84,7); c.lineTo(x+152,128)
    c.lineTo(x+84,249); c.lineTo(x,249); c.lineTo(x+68,128); c.fill()
  }
  const map = new T.CanvasTexture(canvas)
  map.colorSpace = T.SRGBColorSpace
  return new T.MeshStandardMaterial({map,emissiveMap:map,emissive:0x999999,roughness:.52})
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
    const box = (x,y,z,color,glow=0)=>add(new T.BoxGeometry(x,y,z),
      new T.MeshStandardMaterial({color,emissive:glow}),160)
    const poles = box(.085,1.9,.085,0xfafcff)
    const stripes = box(.094,.34,.094,0xc82c18,0x520600)
    const reflector = box(.102,.14,.102,0xffc676,0xff6a12)
    const signs = [add(new T.PlaneGeometry(2.3,1.15),chevron(-1),50),
      add(new T.PlaneGeometry(2.3,1.15),chevron(1),50)]
    this.rows = track.samples.map(({i,p,right,forward})=>{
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
          const distance = 7.5+random()+depth*(2.55+random()*.9)
          const root = p.clone().addScaledVector(right,distance*side).addScaledVector(forward,random()*1.5-.75)
          const scale = .56+random()*.84
          place(this.near[random()<.5?0:1],root,random()*6.28,scale*(.7+random()*.38),scale)
          if(depth<4) world.createCollider(RAPIER.ColliderDesc.cylinder(3,.16*scale)
            .setTranslation(root.x,root.y+2.8,root.z).setCollisionGroups(0x0002ffff))
        }
        if (i%9===5) {
          const edge = p.clone().addScaledVector(right,5.55*side)
          edge.y+=.92
          place(poles,edge,0)
          edge.y+=.35
          place(stripes,edge,0)
          edge.y+=.46
          place(stripes,edge,0)
          edge.y+=.09
          place(reflector,edge,0)
        }
        const bend = track.at(i+9).forward.dot(right)-track.at(i-9).forward.dot(right)
        if (i%12===0 && bend*side<-.25) {
          const edge = p.clone().addScaledVector(right,6.48*side)
          const yaw = Math.atan2(-forward.x,-forward.z)-side*.32
          edge.y+=1
          place(poles,edge,yaw)
          edge.y+=.84
          place(signs[side<0?1:0],edge,yaw)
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
        if (this.near.includes(mesh)) {
          const e=item.matrix.elements, p=this.track.at(index).p
          const d2=(p.x-e[12])**2+(p.z-e[14])**2
          if (d2>range*range*this.track.step**2) continue
          if (d2>(this.mobile?22:33)**2) mesh=this.far
        }
        if (mesh.count<mesh.instanceMatrix.count) mesh.setMatrixAt(mesh.count++,item.matrix)
      }
    }
    this.batches.forEach(m=>{m.instanceMatrix.needsUpdate=true})
  }
}
