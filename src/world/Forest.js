import * as T from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import RAPIER from '@dimforge/rapier3d-compat'
import { bankEdge } from './Track.js'
import { randomSequence } from './textures.js'

function frost(material) {
  material.emissiveIntensity=0
  material.roughness=.92
  material.metalness=0
  material.envMapIntensity=.2
  material.alphaTest=.45
  material.transparent=false
  material.depthWrite=true
  material.side=T.DoubleSide
  material.onBeforeCompile=shader=>{
    const varyings='varying vec3 vWorldNormal, branch;\n'
    shader.vertexShader=varyings+shader.vertexShader.replace('#include <defaultnormal_vertex>',`
      #include <defaultnormal_vertex>
      vWorldNormal = inverseTransformDirection(transformedNormal,viewMatrix);
      branch = (modelMatrix*instanceMatrix*vec4(position,1.)).xyz;
    `)
    shader.fragmentShader=varyings+shader.fragmentShader.replace('#include <alphatest_fragment>',`
      #include <alphatest_fragment>
      float noise = .5+.25*sin(dot(branch,vec3(4.,2.,6.)))+.25*sin(dot(branch,vec3(11.,9.,-14.)));
      // The two-sided needle cards have mixed winding. Keep the snow mask
      // fixed in world space when the driver sees the other side of a branch.
      float shelf = smoothstep(.08,.76,abs(vWorldNormal.y));
      float snow = shelf*smoothstep(.27,.79,noise+diffuseColor.g*.4);
      diffuseColor.rgb = mix(diffuseColor.rgb*vec3(.52,.71,.66),vec3(.58,.67,.78),snow*.78);
    `).replace('#include <lights_fragment_end>',`
      #include <lights_fragment_end>
      reflectedLight.directDiffuse *= .82+.15*snow;
      // Frost diffuses the beam even at point-blank range.
      reflectedLight.directDiffuse /= 1.+1.6*max3(reflectedLight.directDiffuse);
      reflectedLight.directSpecular *= .16;
    `)
  }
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
    if(!node.name.endsWith('Bark') && !treated.has(node.material)) {
      frost(node.material)
      treated.add(node.material)
    }
    add(node,node.name.slice(0,6))
  })
  if(crowns){
    const far=distantFir(crowns)
    treated.add(far.material)
    add(far,'Fir3L0')
  }
  thicket?.children.forEach((node,index)=>{
    if(!treated.has(node.material)){
      frost(node.material)
      treated.add(node.material)
    }
    add(node,'Fir'+(index+4)+'L0',48)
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
    this.rows=track.samples.map(({p,right,forward})=>{
      const row=[]
      for(const side of [-1,1]) {
        // Keep brush off the running surface and its seed independent of
        // the solid trees so visual additions cannot move collision bodies.
        if(assets?.thicket && scatter()<.19) {
          form.position.copy(p).addScaledVector(right,side*(bankEdge+.05+scatter()*1.3))
          form.position.y+=.24
          form.rotation.y=scatter()*6.28
          form.scale.setScalar(.68+scatter()*.83)
          form.updateMatrix()
          row.push({id:4+Math.floor(scatter()*3),matrix:form.matrix.clone(),depth:-1})
        }
        for(let depth=0;depth<7;depth++) {
          if(random()<(depth===0 ? .43:.52)) continue
          const distance=bankEdge+1+random()*1.2+depth*(2.55+random()*.9)
          const root=p.clone().addScaledVector(right,distance*side).addScaledVector(forward,random()*1.5-.75)
          const small=depth>0 && depth<=2 && random()<.24
          const scale=small ? .6+random()*.35 : (depth===0 ? .96:.72)+random()*.36
          const tree=(small?7:1)+(random()<.5?0:1)
          const id=assets?.crowns && depth>=3 ? 3 : tree
          form.position.copy(root)
          form.position.y+=.31
          form.rotation.y=random()*6.28
          const width=scale*(.7+random()*.38)
          form.scale.set(width,scale,width)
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
        material.alphaTest=msaa ? .32 : .45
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
