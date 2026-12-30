import * as T from 'three'
import { filtered, noiseField, randomSequence } from './textures.js'

function skyDome(scene) {
  const n = noiseField(129), random = randomSequence(654)
  const canvas = document.createElement('canvas')
  canvas.width=2048; canvas.height=512
  const c = canvas.getContext('2d')
  const pixels = c.createImageData(2048,512)
  for(let y=0;y<512;y++) for(let x=0;x<2048;x++) {
    const u=x/2048,v=y/512
    const cloud=n(u,v,24,10)+.55*n(u,v,56,27)+.28*n(u,v,128,56)+.19*n(u,v,240,128)
    const p=(y*2048+x)*4
    pixels.data[p]=pixels.data[p+1]=pixels.data[p+2]=127+cloud*140
    pixels.data[p+3]=255
  }
  c.putImageData(pixels,0,0)
  for (let i=0;i<2500;i++) {
    c.fillStyle='rgba(255,0,0,'+random()+')'
    c.fillRect(random()*2048,random()*512,1,1)
  }
  const clouds = filtered(new T.CanvasTexture(canvas))
  clouds.wrapS=T.RepeatWrapping
  const sky = new T.Mesh(new T.SphereGeometry(240,32,24),new T.ShaderMaterial({
    side:T.BackSide, depthWrite:false, uniforms:{clouds:{value:clouds}, haze:{value:scene.fog.color}},
    vertexShader:`varying vec3 dir;
    void main(){dir=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
    fragmentShader:`uniform sampler2D clouds;
    uniform vec3 haze;
    varying vec3 dir;
    void main(){
      vec3 view=normalize(dir);
      vec3 moon=normalize(vec3(.12,.125,-1.));
      float d=length(moon-view);
      float h=max(0.,view.y);
      vec3 tex=texture2D(clouds,vec2(atan(view.x,-view.z)*.15915+.5,sqrt(h))).rgb;
      vec3 tint=vec3(.34,.59,1.);
      vec3 col=mix(haze,vec3(.002,.005,.018),smoothstep(0.,.65,h));
      col+=tint*(.05*tex.g*tex.g+.44*pow(max(0.,tex.r-tex.g),2.));
      col+=tint*(.003/(d+.014))*(.28+tex.g);
      col+=vec3(.69,.84,1.)*(1.-smoothstep(.019,.021,d))*(4.-tex.g*2.);
      gl_FragColor=vec4(mix(haze,col,smoothstep(.0,.11,h)),1.);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }`
  }))
  sky.renderOrder=10 // Shade only sky pixels left by the opaque geometry.
  scene.add(sky)
  return sky
}

function snowSprite() {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 64
  const ctx = canvas.getContext('2d')
  const alpha = ctx.createRadialGradient(32,32,0,32,32,32)
  alpha.addColorStop(0,'white')
  alpha.addColorStop(.35,'rgba(255,255,255,.75)')
  alpha.addColorStop(1,'rgba(255,255,255,0)')
  ctx.fillStyle = alpha
  ctx.fillRect(0,0,64,64)
  return filtered(new T.CanvasTexture(canvas))
}

function particles(scene,sprite,size,count) {
  const geo = new T.BufferGeometry()
  const attr = new T.BufferAttribute(new Float32Array(count*3),3).setUsage(T.DynamicDrawUsage)
  geo.setAttribute('position',attr)
  const light = new T.BufferAttribute(new Float32Array(count),1).setUsage(T.DynamicDrawUsage)
  geo.setAttribute('light',light)
  const points = new T.Points(geo,new T.ShaderMaterial({
    transparent:true, depthWrite:false,
    uniforms:{size:{value:size},sprite:{value:sprite}},
    vertexShader:`attribute float light; varying float opacity; uniform float size;
    void main(){
      vec4 p=modelViewMatrix*vec4(position,1.);
      gl_Position=projectionMatrix*p;
      opacity=light*smoothstep(.5,2.,-p.z);
      gl_PointSize=clamp(size/max(1.,-p.z),1.,size*.36);
    }`,
    fragmentShader:`varying float opacity; uniform sampler2D sprite;
    void main(){
      float alpha=texture2D(sprite,gl_PointCoord).a;
      gl_FragColor=vec4(.84,.91,1.,opacity*alpha);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }`
  }))
  points.frustumCulled=false
  scene.add(points)
  return {attr,light,count,geo}
}

export class Weather {
  constructor(scene,mobile) {
    scene.background = new T.Color('#04060a')
    scene.fog = new T.FogExp2('#04060a',.017)
    scene.add(new T.HemisphereLight(0xa4c7ff,0x46556d,.05))
    const moon = new T.DirectionalLight(0xaacfff,.095)
    moon.position.set(30,60,-40)
    scene.add(moon)
    this.sky=skyDome(scene)
    const sprite = snowSprite()
    this.flakes=particles(scene,sprite,42,mobile?2300:5100)
    this.powder=particles(scene,sprite,320,mobile?180:400)
    this.chunks=particles(scene,sprite,74,mobile?70:160)
    this.flows=[this.powder,this.chunks].map(group=>({
      group,cursor:0,pool:Array.from({length:group.count},()=>({v:new T.Vector3(),p:new T.Vector3(),life:0}))
    }))
    this.drift=Float32Array.from({length:this.flakes.count},(_,i)=>1.45+Math.sin(i))
    const a=this.flakes.attr
    for(let i=0;i<a.count;i++) a.setXYZ(i,Math.random()*58-29,Math.random()*15-4,Math.random()*58-29)
  }

  update(dt,car,vehicle,lights,camera) {
    camera.getWorldPosition(this.sky.position)
    const {attr:a,light} = this.flakes
    const pos=car.position
    const heading=new T.Vector3(0,0,-1).applyQuaternion(car.quaternion)
    for(let i=0;i<a.count;i++){
      let x=a.getX(i)-pos.x + dt*this.drift[i]
      let y=a.getY(i)-pos.y - dt*(1.35+i%7*.22)
      let z=a.getZ(i)-pos.z + dt*2.1
      if(x>29)x-=58
      if(x< -29)x+=58
      if(z>29)z-=58
      if(z< -29)z+=58
      if(y< -2)y+=15
      if(y>13)y-=15
      const along=heading.x*x+heading.z*z
      const spread = along*(lights===2 ? .34 : .5)
      const beam = lights && along>1 && Math.abs(y)<spread*.65+1 && Math.abs(x*heading.z-z*heading.x)<spread+1
      a.setXYZ(i,x+pos.x,y+pos.y,z+pos.z)
      light.setX(i,(beam ? .88:.31)*Math.max(0,1-(x*x+z*z)/855)*(1-i%5*.12))
    }
    a.needsUpdate=light.needsUpdate=true
    this.flows.forEach((flow,k)=>{
      const {pool,group} = flow
      for(const w of vehicle.wheels) {
        const count = w.spray*dt*(k?52:130)
        for(let i=Math.random(); i<count; i++) {
          const flake = pool[flow.cursor++%pool.length]
          // Eject powder at the visible surface, above the tyre contact patch.
          flake.p.copy(w.point)
          flake.p.y+=w.snowDepth
          flake.v.set(Math.random()*4-2,Math.random()*(k?5:2.2)+.6+w.snowDepth,Math.random()*4-2)
            .addScaledVector(heading,-Math.sign(w.omega)*Math.random()*(3+4*w.spray))
          flake.life=1
        }
      }
      let used=0
      for(const f of pool) {
        if(f.life<=0)continue
        f.life=Math.max(0,f.life-dt*(k?1.2:.92))
        f.p.addScaledVector(f.v,dt)
        f.v.y-=dt*(k?9.81:2.25)
        group.attr.setXYZ(used,f.p.x,f.p.y,f.p.z)
        group.light.setX(used++,f.life*(k ? .88:.28))
      }
      group.attr.needsUpdate=group.light.needsUpdate=true
      group.geo.setDrawRange(0,used)
    })
  }
}
