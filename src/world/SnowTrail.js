import * as T from 'three'
import { filtered, noiseField, randomSequence } from './textures.js'

function powderMap() {
  const n=noiseField(923), size=128
  const data=new Uint8Array(size*size)
  for(let i=0;i<data.length;i++) {
    const u=i%size/size, v=Math.floor(i/size)/size
    const density=.62+n(u,v,5)*.65+n(u,v,12)*.4+n(u,v,29)*.25+n(u,v,70)*.16
    data[i]=255*T.MathUtils.clamp(density,0,1)
  }
  const map=new T.DataTexture(data,size,size,T.RedFormat)
  map.wrapS=map.wrapT=T.RepeatWrapping
  return filtered(map)
}

// World-space centres survive the car leaving the cloud. Billboards have
// no hardware point-size limit and remain visible at the edge of the screen.
export class SnowTrail extends T.Mesh {
  constructor(mobile,beams,lighting) {
    const clouds=mobile?64:128
    const chunks=mobile?64:144
    const geometry=new T.InstancedBufferGeometry()
    const plane=new T.PlaneGeometry()
    geometry.index=plane.index
    geometry.setAttribute('position',plane.attributes.position)
    for(const name of ['centre','shape']) {
      const attr=new T.InstancedBufferAttribute(new Float32Array(3*(clouds+chunks+24)),3)
      geometry.setAttribute(name,attr.setUsage(T.DynamicDrawUsage))
    }
    geometry.instanceCount=0
    const material=new T.ShaderMaterial({
      transparent:true,depthWrite:false,
      uniforms:{...beams,...lighting,powder:{value:powderMap()}},
      vertexShader:`
        attribute vec3 centre, shape;
        uniform vec3 origin[2],aim[2],beamColor,lampPosition[5],lampColor[5];
        uniform float strength,outerCone,innerCone,reach;
        varying vec2 coord;
        varying vec4 tint;
        varying float isChunk;
        void main(){
          vec4 p=viewMatrix*vec4(centre,1.);
          isChunk=step(shape.x,0.);
          bool ground=shape.z<0.;
          float angle=abs(shape.z);
          vec2 r=vec2(cos(angle),sin(angle));
          coord=mat2(r,vec2(-r.y,r.x))*position.xy*2.;
          p.xy+=position.xy*abs(shape.x)*(ground?vec2(1.7,.12):vec2(1.32,1.));
          gl_Position=projectionMatrix*p;
          vec3 color=vec3(.10,.15,.23);
          for(int i=0;i<5;i++){
            vec3 d=centre-lampPosition[i];
            color+=lampColor[i]*(1.-smoothstep(9.,235.,dot(d,d)))*.91;
          }
          float beam=0.;
          for(int i=0;i<2;i++){
            vec3 d=centre-origin[i];
            float cone=smoothstep(outerCone,innerCone,dot(normalize(d),aim[i]));
            beam=max(beam,cone*(1.-smoothstep(3.,reach*.54,length(d))));
          }
          color+=strength*beam*beamColor*.77;
          float fade=smoothstep(.48,1.65,-p.z)*(1.-smoothstep(32.,66.,-p.z));
          tint=vec4(color*(1.+isChunk),fade*shape.y);
        }`,
      fragmentShader:`
        uniform sampler2D powder;
        varying vec2 coord;
        varying vec4 tint;
        varying float isChunk;
        void main(){
          float edge=1.-smoothstep(.04,1.,dot(coord,coord));
          float alpha=mix(texture2D(powder,coord*.5+.5).r,1.,isChunk);
          gl_FragColor=vec4(tint.rgb,edge*alpha*tint.a);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`
    })
    super(geometry,material)
    this.frustumCulled=false
    this.renderOrder=2
    this.random=randomSequence(394)
    this.forward=new T.Vector3()
    this.right=new T.Vector3()
    this.rate=mobile ? .57:1
    this.streams=[clouds,chunks].map(count=>({
      cursor:0,carry:[0,0,0,0],
      pool:Array.from({length:count},()=>({p:new T.Vector3(),v:new T.Vector3(),life:0}))
    }))
  }

  update(dt,car,vehicle,air) {
    const random=this.random
    const forward=this.forward.set(0,0,-1).applyQuaternion(car.quaternion)
    const right=this.right.set(1,0,0).applyQuaternion(car.quaternion)
    const {centre,shape}=this.geometry.attributes
    let used=0
    for(let k=0;k<2;k++) {
      const {pool,carry}=this.streams[k]
      for(let i=0;i<vehicle.wheels.length;i++) {
        const w=vehicle.wheels[i]
        const depth=T.MathUtils.smoothstep(w.snowDepth,.02,.55)
        const spray=w.spray*(.72+.28*depth)
        const plough=w.front ? depth*T.MathUtils.smoothstep(vehicle.forwardSpeed,3,12):0
        carry[i]+=dt*this.rate*spray*(k?52:15)*(1+plough)
        while(carry[i]>=1) {
          carry[i]--
          const f=pool[this.streams[k].cursor++%pool.length]
          f.p.copy(w.point)
          f.p.y+=w.snowDepth+.09
          const lift=(k?4.6:1.65)*random()+.7+depth*1.8
          const side=Math.sign(w.mount.x)*(1+random()*2)-w.slipAngle*2
          const kick=-Math.sign(w.omega)*random()*(2+3*spray)
          f.v.set(0,lift,0).addScaledVector(right,side)
            .addScaledVector(forward,kick+vehicle.forwardSpeed*(k ? .24:.12))
          // The leading tyres push a bow wave over a deep bank. The airborne
          // powder then slows under drag and the car drives through it.
          if(plough>0 && random()<.7*plough) {
            f.v.addScaledVector(forward,vehicle.forwardSpeed+3+random()*4)
            f.v.y+=1.7*plough
          }
          f.life=1
          f.decay=k?1.32:.39+.18*random()
          f.size=k?-.025-random()*.065:(1.4+random()+depth)*(.65+spray)
          f.angle=random()*Math.PI*2
          f.opacity=k ? .70:.16+.36*spray
        }
      }
      const drag=Math.exp(-dt*1.8)
      for(const f of pool) {
        if(f.life<=0)continue
        f.life-=dt*f.decay
        if(f.life<=0)continue
        f.p.addScaledVector(f.v,dt)
        if(k)f.v.y-=9.81*dt
        else {
          // Turbulent powder slows and drifts with the same wind as the snowfall.
          f.v.multiplyScalar(drag)
          f.v.x+=(2.3+(air?.y??0))*(1-drag)
          f.v.z+=1.45*(1-drag)
          f.angle+=dt*.26
        }
        const size=k?f.size:f.size*(1.-.92*f.life*f.life)
        centre.setXYZ(used,f.p.x,f.p.y,f.p.z)
        shape.setXYZ(used++,size,f.opacity*f.life*f.life,f.angle)
      }
    }
    // Low drifting powder shares the existing instanced cloud pass.
    // World-anchored strips follow the road grade through corners.
    if(air && vehicle.track) {
      this.sweep=(this.sweep??0)+dt*(2.3+air.y)
      const track=vehicle.track
      for(let i=-6;i<18;i++) {
        const row=track.at(3*(Math.floor(vehicle.index/3)+i))
        const phase=T.MathUtils.euclideanModulo(this.sweep*.058+row.i*.3741,1)
        const cross=(phase-.5)*14
        const alpha=(.024+.18*air.z)*Math.sin(phase*Math.PI)**2
        centre.setXYZ(used,row.p.x+row.right.x*cross,row.p.y+.22,row.p.z+row.right.z*cross)
        shape.setXYZ(used++,3.6+.98*Math.sin(row.i),alpha,-.32-.27*phase)
      }
    }
    this.geometry.instanceCount=used
    if(used)centre.needsUpdate=shape.needsUpdate=true
  }
}
