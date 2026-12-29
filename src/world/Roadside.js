import * as T from 'three'

function reflective(material,beams) {
  material.onBeforeCompile=shader=>{
    Object.assign(shader.uniforms,beams)
    shader.vertexShader='varying vec3 reflector;\n'+shader.vertexShader.replace('#include <begin_vertex>',`
      #include <begin_vertex>
      reflector = (modelMatrix*instanceMatrix*vec4(position,1.)).xyz;
    `)
    shader.fragmentShader=`
      varying vec3 reflector;
      uniform vec3 origin[2], aim[2];
      uniform float outerCone, innerCone, reach, strength;
    `+shader.fragmentShader.replace('#include <emissivemap_fragment>',`
      float beam=0.;
      for (int i=0;i<2;++i) {
        vec3 ray=reflector-origin[i];
        float cone=smoothstep(outerCone,innerCone,dot(normalize(ray),aim[i]));
        beam=max(beam,cone*(1.-smoothstep(reach*.52,reach,length(ray))));
      }
      vec3 c=diffuseColor.rgb;
      float red=smoothstep(.1,.45,c.r-max(c.g,c.b));
      totalEmissiveRadiance+=strength*beam*(red*vec3(4.,.008,.002)+.23*c);
    `)
  }
  return material
}

function lampMaterial(a,glass) {
  const prefix=glass?'Glass_':'Flashlight_'
  return new T.MeshStandardMaterial({
    map:a[prefix+'BaseColor'],roughnessMap:a[prefix+'Roughness'],
    metalnessMap:a[prefix+'Metallic'],metalness:1,
    normalMap:glass?null:a.Flashlight_Normal,
    emissive:glass?0xffb36b:0,emissiveMap:glass?a.Glass_Emissive:null,
    emissiveIntensity:glass?8:0
  })
}

export class Roadside {
  constructor(scene,track,assets,beams) {
    this.batches=[]
    const instance=(geometry,material,matrices)=>{
      if (!matrices.length) return
      const mesh=new T.InstancedMesh(geometry,material,matrices.length)
      mesh.frustumCulled=false
      mesh.instanceMatrix.setUsage(T.DynamicDrawUsage)
      this.batches.push({mesh,matrices})
      scene.add(mesh)
    }
    const posts=[],left=[],right=[],lamps=[]
    const form=new T.Object3D()
    function place(list,s,offset,angle,scale=1) {
      form.position.copy(s.p).addScaledVector(s.right,offset)
      form.rotation.y=Math.atan2(-s.right.z,s.right.x)+angle
      form.scale.setScalar(scale)
      form.updateMatrix()
      list.push(form.matrix.clone())
    }
    this.lamps=[]
    for(const s of track.samples) {
      if(s.i%10===0) for(const side of [-1,1]) place(posts,s,side*4.84,0,.695)
      if(s.i%5===0 && Math.abs(s.bend)>.46) {
        const turn=Math.sign(s.bend)
        place(turn>0?right:left,s,-turn*5.55,turn*.22,1.44)
      }
      if(s.i%25===17) {
        const side=s.i%50===17?1:-1
        place(lamps,s,side*5.85,-side*Math.PI/2)
        this.lamps.push({head:new T.Vector3(0,5.94,1.31).applyMatrix4(form.matrix),target:s.p})
      }
    }
    const marker=assets.signs.getObjectByName('Marker')
    const arrow=assets.signs.getObjectByName('Chevron')
    const foil=reflective(arrow.material,beams)
    instance(marker.geometry.clone().scale(.65,1,1),foil,posts)
    instance(arrow.geometry,foil,left)
    instance(arrow.geometry.clone().scale(-1,1,1),foil,right)
    assets.lantern.traverse(node=>{
      if(node.isMesh) instance(node.geometry,lampMaterial(assets,node.name.startsWith('Glass')),lamps)
    })
    this.pool=Array.from({length:5},()=>{
      const light=new T.SpotLight(0xffb876,560,19,.85,.85,2)
      scene.add(light,light.target)
      return light
    })
  }

  update(position) {
    for (const {mesh,matrices} of this.batches) {
      mesh.count=0
      for(const matrix of matrices) {
        const e=matrix.elements
        if ((position.x-e[12])**2+(position.z-e[14])**2<145**2) mesh.setMatrixAt(mesh.count++,matrix)
      }
      mesh.instanceMatrix.needsUpdate=true
    }
    for(const lamp of this.lamps) lamp.distance=lamp.head.distanceToSquared(position)
    this.lamps.sort((a,b)=>a.distance-b.distance)
    this.pool.forEach((light,i)=>{
      light.position.copy(this.lamps[i].head)
      light.target.position.copy(this.lamps[i].target)
    })
  }
}
