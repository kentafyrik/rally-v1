import * as T from 'three'
import RAPIER from '@dimforge/rapier3d-compat'
import { Glow } from './Glow.js'
import { bankEdge } from './Track.js'

const up=new T.Vector3(0,1,0)
const lampOffset=bankEdge-.96
const impactThreshold=2.5
const amber=new T.Color(0xffab57)
const ice=new T.Color(0xc6e3ff)
const lampIntensity=760

function reflective(material,beams,marker=false) {
  material.customProgramCacheKey=()=>marker?'delineator':'bend-sign'
  material.side=T.DoubleSide
  material.metalness=0
  material.roughness=.75
  material.onBeforeCompile=shader=>{
    Object.assign(shader.uniforms,beams)
    shader.vertexShader='varying vec3 reflector, foilNormal; varying vec2 signPos;\n'+shader.vertexShader.replace('#include <begin_vertex>',`
      #include <begin_vertex>
      signPos=position.xy;
      foilNormal = normalize(mat3(modelMatrix*instanceMatrix)*normal);
      reflector = (modelMatrix*instanceMatrix*vec4(position,1.)).xyz;
    `)
    shader.fragmentShader=`
      varying vec3 reflector, foilNormal; varying vec2 signPos;
      uniform vec3 origin[2], aim[2];
      uniform float outerCone, innerCone, reach, strength;
    `+shader.fragmentShader.replace('#include <emissivemap_fragment>',`
      float beam=0.;
      for (int i=0;i<2;++i) {
        vec3 ray=reflector-origin[i];
        float cone=smoothstep(outerCone,innerCone,dot(normalize(ray),aim[i]));
        float facing=abs(dot(normalize(foilNormal),normalize(ray)));
        beam=max(beam,facing*cone*(1.-smoothstep(reach*.52,reach,length(ray))));
      }
      vec3 c=diffuseColor.rgb;
      float red=smoothstep(.1,.45,c.r-max(c.g,c.b));
      float white=smoothstep(.25,.75,min(c.r,min(c.g,c.b)));
      ${marker ? `
      // The original atlas only has a thin red diagonal. Use a full
      // retroreflective insert that remains visible further down the road.
      float h=signPos.y-.26*signPos.x;
      float aa=clamp(fwidth(h)*.6,.009,.12);
      float board=smoothstep(1.14-aa,1.14+aa,h);
      float surround=1.-smoothstep(.19-aa,.19+aa,abs(h-1.74));
      red=1.-smoothstep(.115-aa,.115+aa,abs(h-1.74));
      white=.53*board*(1.-surround);
      diffuseColor.rgb=mix(vec3(.026,.033,.037),vec3(.66,.70,.72),white);
      diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.72,.006,.002),red);
      ` : ''}
      vec3 foil=mix(white*vec3(.49,.52,.55),vec3(1.,.008,.003),red);
      // Restrict retroreflection to the painted foil, keeping the
      // rest of the post darker than the snow even at grazing angles.
      diffuseColor.rgb*=.56+.24*red;
      totalEmissiveRadiance=min(.78,strength*beam)*foil;
    `).replace('#include <opaque_fragment>',`
      // Direct light can still saturate a nearby post. Scale RGB together
      // to keep the paint hue and stay below the .92 bloom threshold.
      outgoingLight*=.79/max(.79,max3(outgoingLight));
      #include <opaque_fragment>
    `)
  }
  return material
}

function lampMaterial(glass) {
  const material=new T.MeshStandardMaterial({
    transparent:glass,opacity:glass ? .83:1,depthWrite:!glass,
    side:glass?T.DoubleSide:T.FrontSide,
    color:glass?0xffefd2:0x56606a,metalness:glass?0:.46,roughness:glass?.32:.67,
    emissive:glass?0xffffff:0,emissiveIntensity:glass?6.5:0
  })
  if(!glass) {
    // An upward-facing edge under the luminaire catches a sliver of
    // its own light. Unlit poles use a black instance colour.
    material.onBeforeCompile=shader=>{
      shader.fragmentShader=shader.fragmentShader.replace('#include <emissivemap_fragment>',`
        #ifdef USE_COLOR
          float edge=1.-abs(dot(normal,normalize(vViewPosition)));
          totalEmissiveRadiance=vColor.rgb*(.038+.17*edge*edge);
          diffuseColor.rgb=diffuse;
        #endif
      `)
    }
  }
  // Instance colour normally affects the albedo only, not the bulb filament.
  if(glass)material.onBeforeCompile=shader=>{
    shader.fragmentShader=shader.fragmentShader.replace('#include <emissivemap_fragment>',`
      #include <emissivemap_fragment>
      #ifdef USE_COLOR
        totalEmissiveRadiance*=vColor.rgb;
      #endif
    `)
  }
  return material
}

export class Roadside {
  constructor(scene,track,assets,beams,world) {
    this.sensors=new Map()
    this.falling=new Set()
    this.batches=[]
    const instance=(geometry,material,items,lit)=>{
      if (!items.length) return
      const mesh=new T.InstancedMesh(geometry,material,items.length)
      mesh.frustumCulled=false
      mesh.instanceMatrix.setUsage(T.DynamicDrawUsage)
      this.batches.push({mesh,items,lit})
      scene.add(mesh)
    }
    const posts=[],left=[],right=[]
    this.unlit=new T.Color(0)
    const form=new T.Object3D()
    function place(list,s,offset,angle,scale=1) {
      form.position.copy(s.p).addScaledVector(s.right,offset)
      form.rotation.y=Math.atan2(-s.right.z,s.right.x)+angle
      form.scale.setScalar(scale)
      form.updateMatrix()
      const item={matrix:form.matrix.clone()}
      list.push(item)
      return item
    }
    // The asset pipeline bakes the lamp hierarchy into local vertex positions.
    const glassGeometry=assets.lantern.children.find(node=>node.name.startsWith('Glass_')).geometry
    glassGeometry.computeBoundingBox()
    const head=glassGeometry.boundingBox.getCenter(new T.Vector3())
    this.lamps=[]
    // Fit an even number of lamps around the circuit. Otherwise two
    // sodium lights can overlap right across the start/finish seam.
    const lampPairs=Math.max(1,Math.round(track.samples.length/50))
    const spacing=track.samples.length/(lampPairs*2)
    let nextLamp=Math.round(spacing*.76)
    for(const s of track.samples) {
      if(s.i%10===0) for(const side of [-1,1]) place(posts,s,side*4.84,-side*.16,.695)
      if(s.i%5===0 && Math.abs(s.bend)>.46) {
        const turn=Math.sign(s.bend)
        place(turn>0?right:left,s,-turn*5.55,turn*.22,1.44)
      }
      if(s.i===nextLamp) {
        const side=this.lamps.length%2===0?1:-1
        nextLamp=Math.round(spacing*(1.76+this.lamps.length))
        const lamp=place(this.lamps,s,side*lampOffset,-side*Math.PI/2)
        lamp.color=this.lamps.length%2 ? ice : amber
        lamp.target=s.p.clone().addScaledVector(s.right,side*2.35)
        lamp.head=head.clone().applyMatrix4(lamp.matrix)
        lamp.lit=true
        if(world) {
          const {x,y,z}=form.position
          lamp.sensor=world.createCollider(RAPIER.ColliderDesc.cylinder(3,.16)
            .setTranslation(x,y+3,z).setSensor(true).setCollisionGroups(0x0004ffff))
          this.sensors.set(lamp.sensor.handle,lamp)
        }
      }
    }
    const marker=assets.signs.getObjectByName('Marker')
    const arrow=assets.signs.getObjectByName('Chevron')
    const foil=reflective(arrow.material.clone(),beams)
    instance(marker.geometry.clone().scale(.70,1,1),reflective(marker.material.clone(),beams,true),posts)
    instance(arrow.geometry,foil,left)
    // Mirroring changes winding. Preserve the painted face and normal on both sides.
    const mirrored=arrow.geometry.clone().scale(-1,1,1)
    const indices=mirrored.index.array
    for(let i=0;i<indices.length;i+=3) {
      const a=indices[i]
      indices[i]=indices[i+1]
      indices[i+1]=a
    }
    instance(mirrored,foil,right)
    assets.lantern.traverse(node=>{
      if(!node.isMesh)return
      const glass=node.name.startsWith('Glass_')
      if(glass) {
        instance(node.geometry,lampMaterial(true),this.lamps,true)
        const unlit=lampMaterial(true)
        unlit.emissiveIntensity=0
        instance(node.geometry,unlit,this.lamps,false)
      } else {
        instance(node.geometry,lampMaterial(false),this.lamps)
      }
    })
    this.halos=new Glow(this.lamps.length,0xffffff,.28)
    this.halos.instanceMatrix.setUsage(T.DynamicDrawUsage)
    scene.add(this.halos)
    this.pool=Array.from({length:5},()=>{
      const light=new T.SpotLight(amber,lampIntensity,24,1.24,.86,2)
      scene.add(light,light.target)
      return light
    })
    // The pool moves between lamps. Keep stable uniform references for fog and snow.
    this.lighting={
      lampPosition:{value:this.pool.map(light=>light.position)},
      lampColor:{value:this.pool.map(light=>light.color)}
    }
  }

  // Query after each Rapier step so a short overlap survives slow frames.
  step(vehicle,dt) {
    let hit
    vehicle.world.intersectionPairsWith(vehicle.chassis,other=>{
      if(this.sensors.has(other.handle))hit=this.sensors.get(other.handle)
    })
    if(hit) {
      const body=vehicle.body
      const v=new T.Vector3().copy(body.linvel())
      v.y=0
      const speed=v.length()
      if(speed>=impactThreshold) {
        this.sensors.delete(hit.sensor.handle)
        hit.sensor.setEnabled(false)
        hit.axis=new T.Vector3().crossVectors(up,v).normalize()
        hit.base=hit.matrix.clone()
        hit.elapsed=0
        hit.rate=Math.min(1.8,.7+speed*.05)
        hit.lit=false
        this.falling.add(hit)
        // Brake through the COM. A sideswipe also bleeds a little lateral speed.
        const forward=new T.Vector3(0,0,-1).applyQuaternion(body.rotation())
        forward.y=0
        forward.normalize()
        const drag=v.clone().multiplyScalar(-.08).addScaledVector(forward,-.2*v.dot(forward))
        body.applyImpulse(drag.multiplyScalar(body.mass()),true)
      }
    }
    for(const lamp of this.falling) {
      lamp.elapsed+=dt
      const t=lamp.elapsed
      const tilt=Math.min(Math.PI/2,lamp.rate*t+1.65*t*t)
      const matrix=lamp.matrix
      matrix.makeRotationAxis(lamp.axis,tilt).multiply(lamp.base)
      matrix.copyPosition(lamp.base)
      matrix.multiply(new T.Matrix4().makeRotationY(.16*tilt))
      matrix.elements[13]-=2.7*T.MathUtils.smoothstep(t,.55,1.65)
      if(t>=1.65) {
        lamp.sunken=true
        this.falling.delete(lamp)
      }
    }
  }

  update(position) {
    for (const {mesh,items,lit} of this.batches) {
      mesh.count=0
      for(const item of items) {
        if(item.sunken || (lit!==undefined && lit!==item.lit))continue
        const matrix=item.matrix
        const e=matrix.elements
        if ((position.x-e[12])**2+(position.z-e[14])**2>=145**2)continue
        if(item.color)mesh.setColorAt(mesh.count,item.lit?item.color:this.unlit)
        mesh.setMatrixAt(mesh.count++,matrix)
      }
      if(!mesh.count)continue
      mesh.instanceMatrix.clearUpdateRanges()
      mesh.instanceMatrix.addUpdateRange(0,mesh.count*16)
      mesh.instanceMatrix.needsUpdate=true
      if(mesh.instanceColor)mesh.instanceColor.needsUpdate=true
    }
    for(const lamp of this.lamps) lamp.distance=lamp.lit?lamp.head.distanceToSquared(position):Infinity
    const halos=this.halos
    halos.count=0
    for(const {head,distance,color} of this.lamps) {
      if(distance<130**2)halos.addHalo(head.x,head.y,head.z,15,10,color)
    }
    halos.instanceMatrix.clearUpdateRanges()
    halos.instanceMatrix.addUpdateRange(0,halos.count*16)
    halos.instanceMatrix.needsUpdate=true
    if(halos.count)halos.instanceColor.needsUpdate=true
    this.lamps.sort((a,b)=>a.distance-b.distance)
    this.pool.forEach((light,i)=>{
      const lamp=this.lamps[i]
      light.intensity=lamp?.lit ? lampIntensity:0
      if(!light.intensity) {
        light.color.set(0)
        return
      }
      light.color.copy(lamp.color)
      light.position.copy(lamp.head)
      light.target.position.copy(lamp.target)
    })
  }
}
