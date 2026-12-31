import * as T from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import RAPIER from '@dimforge/rapier3d-compat'
import { bankEdge } from './Track.js'
import { randomSequence } from './textures.js'

// Shape all detail levels in tree space once. Neighbouring needle cards
// share the same sag under snow, even where their UVs and normals disagree.
function dressedBranches(source,shrub,billboard) {
  const geo=source.clone()
  const {position,normal}=geo.attributes
  const bough=new T.BufferAttribute(new Float32Array(position.count*2),2)
  const n=new T.Vector3()
  for(let i=0;i<position.count;i++) {
    const x=position.getX(i),y=position.getY(i),z=position.getZ(i)
    const r=Math.hypot(x,z)
    const wave=.13*Math.sin(2.5*x+1.8*z+.8*y)+.065*Math.sin(3.8*z-3*x-y)
    if(!billboard) {
      const sag=(shrub ? .09 : .14)*r*r*T.MathUtils.smoothstep(y,0,1.3)
      const sweep=1+.085*Math.sin(7*(y+wave+.15*r))
      position.setXYZ(i,x*sweep,y-sag,z*sweep)
    }
    // Light the whole spray as a rounded volume, not separate flat quads.
    n.set(x,.34+.42*r,z).normalize()
    normal.setXYZ(i,n.x,n.y,n.z)
    const outer=shrub ? .64+.24*y : T.MathUtils.smoothstep(r+.1*y,.48,1.98)
    bough.setXY(i,(shrub?12:7.1)*(y+.17*r+wave),billboard?-1:outer)
  }
  geo.setAttribute('bough',bough)
  return geo
}

function frost(map) {
  const material=new T.MeshLambertMaterial({map,alphaTest:.4,side:T.DoubleSide})
  material.onBeforeCompile=shader=>{
    const varyings='varying vec2 vBough;\n'
    shader.vertexShader='attribute vec2 bough;\n'+varyings+shader.vertexShader.replace('#include <begin_vertex>',`
      #include <begin_vertex>
      vBough=bough;
    `)
    shader.fragmentShader=varyings+shader.fragmentShader.replace('#include <alphatest_fragment>',`
      #include <alphatest_fragment>
      float cap=smoothstep(-.28,.76,sin(vBough.x));
      // Flat distant impostors have no branch depth. Use the light-facing
      // needles from the baked texture to avoid horizontal bands.
      float snow=vBough.y<0. ? .48*smoothstep(.027,.17,diffuseColor.g)
        : vBough.y*(.08+.82*cap);
      vec3 needles=diffuseColor.rgb*vec3(.28,.31,.43);
      diffuseColor.rgb=mix(needles,vec3(.46,.54,.62)*(.80+diffuseColor.g),snow);
    `).replace('#include <normal_fragment_begin>',`
      #include <normal_fragment_begin>
      normal*=faceDirection;
    `).replace('#include <lights_fragment_end>',`
      #include <lights_fragment_end>
      // Frost diffuses even a point-blank beam. Keep a cool moonlit rim.
      reflectedLight.directDiffuse /= 1.+2.4*max3(reflectedLight.directDiffuse);
      reflectedLight.indirectDiffuse += vec3(.0038,.0037,.0036)+vec3(.010,.010,.011)*snow;
    `)
  }
  return material
}

function distantFir(map) {
  // Intersect two vertical cards. Rotate the atlas selection per trunk, once
  // per vertex. Each pair remains fixed while the camera pans through a drift.
  const plane=new T.PlaneGeometry(7.4,14.8).translate(0,7.4,0)
  const geometry=mergeGeometries([plane,plane.clone().rotateY(Math.PI/2)])
  const material=new T.MeshLambertMaterial({map,alphaTest:.36,side:T.DoubleSide})
  material.onBeforeCompile=shader=>{
    shader.vertexShader=shader.vertexShader.replace('#include <uv_vertex>',`
      #include <uv_vertex>
      float tree=floor(3.*fract(dot(instanceMatrix[3].xz,vec2(.31,.19))));
      vMapUv.x=(vMapUv.x+tree)/3.;
    `)
  }
  return {geometry,material}
}

function batches(scene,source,{thicket,crowns}={}) {
  const groups=new Map()
  const bounds=new Map()
  const treated=new Set()
  const frosted=new Map()
  function dressed(node,shrub=false) {
    const map=node.material.map
    if(!frosted.has(map)){
      const material=frost(map)
      treated.add(material)
      frosted.set(map,material)
    }
    const geometry=dressedBranches(node.geometry,shrub,node.name.endsWith('Billboard'))
    return {geometry,material:frosted.get(map)}
  }
  function add(node,id,capacity=400){
    const tree=Number(id[3])
    if(!bounds.has(tree))bounds.set(tree,new T.Box3())
    node.geometry.computeBoundingBox()
    bounds.get(tree).union(node.geometry.boundingBox)
    const mesh=new T.InstancedMesh(node.geometry,node.material,capacity)
    mesh.frustumCulled=false
    mesh.instanceMatrix.setUsage(T.DynamicDrawUsage)
    mesh.count=0
    scene.add(mesh)
    if(!groups.has(id)) groups.set(id,[])
    groups.get(id).push(mesh)
  }
  source.traverse(node=>{
    if (!node.isMesh) return
    const bark=node.name.endsWith('Bark')
    if(bark)node.material.color.setScalar(.38)
    add(bark?node:dressed(node,node.name.startsWith('Fir7')||node.name.startsWith('Fir8')),node.name.slice(0,6))
  })
  if(crowns){
    const far=distantFir(crowns)
    treated.add(far.material)
    add(far,'Fir3L0')
  }
  thicket?.children.forEach((node,index)=>{
    add(dressed(node,true),'Fir'+(index+4)+'L0',48)
  })
  return {groups,bounds,foliage:treated}
}

export class Forest {
  constructor(scene,world,track,mobile,source,assets) {
    this.track=track
    this.mobile=mobile
    if(source)Object.assign(this,batches(scene,source,assets))
    const random=randomSequence(355),scatter=randomSequence(806)
    const form=new T.Object3D()
    this.rows=track.samples.map(({p,right,forward,i})=>{
      const row=[]
      for(const side of [-1,1]) {
        // Keep brush off the running surface and its seed independent of
        // the solid trees so visual additions cannot move collision bodies.
        if(assets?.thicket && scatter()<.31) {
          form.position.copy(p).addScaledVector(right,side*(bankEdge-.78+scatter()*1.12))
          form.position.y+=.33
          form.rotation.y=scatter()*6.28
          form.scale.setScalar(.75+scatter()*.71)
          form.updateMatrix()
          row.push({id:4+Math.floor(scatter()*3),matrix:form.matrix.clone(),depth:-1})
        }
        // Stagger low crowns behind the trunks. They share the distant
        // cutout batch and conceal the edge of the snow mesh on bends.
        if(assets?.crowns && (i+side)%3===0) {
          form.position.copy(p).addScaledVector(right,side*(16+Math.sin(i)))
          form.position.y-=5.35
          form.rotation.y=i*2.4
          form.scale.set(1.14,.8,1.14)
          form.updateMatrix()
          row.push({id:3,matrix:form.matrix.clone(),depth:4})
        }
        for(let depth=0;depth<7;depth++) {
          if(random()<(depth===0 ? .53:.52)) continue
          const distance=bankEdge+(depth===0 ? -.18+random()*1.5 : .6+random()*1.2+depth*(2.55+random()*.9))
          const root=p.clone().addScaledVector(right,distance*side).addScaledVector(forward,random()*1.5-.75)
          const small=depth>0 && depth<=2 && random()<.24
          const scale=small ? .6+random()*.35 : (depth===0 ? .96:.72)+random()*.36
          const tree=(small?7:1)+(random()<.5?0:1)
          const id=assets?.crowns && depth>=3 ? 3 : tree
          form.position.copy(root)
          // Hide the unmodelled forest floor behind low crowns beyond
          // the line of solid trunks.
          form.position.y+=id===3 ? (depth>3 ? -4.2 : -.48) : .31
          form.rotation.y=random()*6.28
          // A few tall open-trunk firs break up the low, full skirts of
          // the first row. Keep tips behind the driveable shoulder.
          const tall=depth===0 && id===2
          const width=scale*((tall ? .52 : .69)+random()*.31)
          const span=depth===0 ? Math.min(width,(distance-4.95)/3) : width
          form.scale.set(span,tall?scale*1.36:scale,span)
          form.updateMatrix()
          row.push({id,matrix:form.matrix.clone(),depth})
          if(!small && depth<4) world.createCollider(RAPIER.ColliderDesc.cylinder(3,.16*scale)
            .setRestitution(.4).setRestitutionCombineRule(RAPIER.CoefficientCombineRule.Max)
            .setFriction(.12).setFrictionCombineRule(RAPIER.CoefficientCombineRule.Min)
            .setTranslation(root.x,root.y+2.8,root.z).setCollisionGroups(0x0002ffff))
        }
      }
      return row
    })
    this.viewProjection=new T.Matrix4()
    this.frustum=new T.Frustum()
    this.box=new T.Box3()
    this.eye=new T.Vector3()
  }

  update(index,camera,levelOfDetail=2,msaa=false) {
    if(this.msaa!==msaa) {
      this.msaa=msaa
      for(const material of this.foliage) {
        material.alphaToCoverage=msaa
        material.alphaTest=msaa ? .26 : .40
        material.needsUpdate=true
      }
    }
    const p=camera.getWorldPosition(this.eye)
    this.viewProjection.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse)
    this.frustum.setFromProjectionMatrix(this.viewProjection)
    for(const group of this.groups.values()) for(const m of group) m.count=0
    const economy=levelOfDetail===0
    const distance=economy?68:this.mobile?84:111
    const closest=levelOfDetail>=4?18:levelOfDetail>=2?12:0
    const range=Math.ceil(distance/this.track.step)
    for(let k=-range;k<=range;k++) {
      for(const {id,matrix,depth} of this.rows[this.track.at(index+k).i]) {
        const e=matrix.elements,x=e[12]-p.x,z=e[14]-p.z
        const d2=x*x+z*z
        if (d2>distance*distance || (depth<0 && d2>(economy?26:48)**2)) continue
        if (depth>2 && d2>(this.mobile?28:49)**2 && depth%2) continue
        if (economy ? depth>3 : this.mobile && depth>4) continue
        // Three only culls the batch as a whole. Test each tree, including its
        // crown and all LODs, before uploading its instance matrix.
        this.box.copy(this.bounds.get(id)).applyMatrix4(matrix)
        if(!this.frustum.intersectsBox(this.box))continue
        // Reserve costly close geometry for the illuminated first row.
        let level
        if(depth<0 || id===3)level=0
        else if(this.mobile) {
          const detailed=depth===0 ? (economy?16:23) : (economy?10:13)
          const billboard=depth===0 ? (economy?30:40) : (economy?17:26)
          level=depth===0 && id<7 && d2<closest*closest ? 0 :
            d2<detailed*detailed ? 1:2
          if(id<7 && d2>billboard*billboard)level=3
        } else {
          level=!economy && d2<28**2 ? 0 : d2<55**2 ? 1:2
        }
        for (const mesh of this.groups.get('Fir'+id+'L'+level)) {
          if (mesh.count<mesh.instanceMatrix.count) mesh.setMatrixAt(mesh.count++,matrix)
        }
      }
    }
    for(const group of this.groups.values()) for(const m of group) {
      if(!m.count)continue
      m.instanceMatrix.clearUpdateRanges()
      m.instanceMatrix.addUpdateRange(0,m.count*16)
      m.instanceMatrix.needsUpdate=true
    }
  }
}
