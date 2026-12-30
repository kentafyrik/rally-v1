import * as T from 'three'
import { filtered, noiseField, randomSequence, snowSprite } from './textures.js'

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
      float h=max(0.,view.y);
      vec3 tex=texture2D(clouds,vec2(atan(view.x,-view.z)*.15915+.5,sqrt(h))).rgb;
      vec3 tint=vec3(.34,.59,1.);
      vec3 col=mix(haze,vec3(.002,.005,.018),smoothstep(0.,.65,h));
      col+=tint*(.05*tex.g*tex.g+.44*pow(max(0.,tex.r-tex.g),2.));
      gl_FragColor=vec4(mix(haze,col,smoothstep(.0,.11,h)),1.);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }`
  }))
  sky.renderOrder=10 // Shade only sky pixels left by the opaque geometry.
  scene.add(sky)
  return sky
}

// Draw all three depth bands together. World-space wind plus camera motion gives
// parallax at driving speed without streaming thousands of positions every frame.
function snowfall(scene,mobile,sprite,beams,lighting) {
  const random=randomSequence(731)
  const seeds=[],layers=[]
  function layer(count,near,far,size,alpha) {
    for(let i=0;i<count;i++) {
      seeds.push(random(),random(),random())
      layers.push(near,far,size*(.64+.72*random()),alpha*(.55+.45*random()))
    }
  }
  layer(mobile?2200:4700,14,62,.086,.15) // dust
  layer(mobile?950:2000,2.8,23,.072,.23) // falling snow
  layer(mobile?64:108,.9,5.8,.09,.12) // defocused foreground
  const geo=new T.BufferGeometry()
  geo.setAttribute('position',new T.Float32BufferAttribute(seeds,3))
  geo.setAttribute('band',new T.Float32BufferAttribute(layers,4))
  const uniforms={...beams,...lighting,sprite:{value:sprite},elapsed:{value:0},pixels:{value:1}}
  const snow=new T.Points(geo,new T.ShaderMaterial({
    transparent:true,depthTest:true,depthWrite:false,uniforms,
    vertexShader:`
      attribute vec4 band;
      uniform float elapsed, pixels;
      uniform vec3 origin[2], aim[2];
      uniform vec3 beamColor, lampPosition[5], lampColor[5];
      uniform float outerCone, innerCone, reach, strength;
      varying vec4 flake;
      void main(){
        float range=band.y;
        vec3 volume=vec3(1.7*range,min(18.,range*.56),1.7*range);
        vec3 forward=-vec3(viewMatrix[0].z,viewMatrix[1].z,viewMatrix[2].z);
        vec3 center=cameraPosition+forward*range*.36;
        vec3 wind=vec3(1.5+position.y*1.8,-1.1-position.z*1.5,1.+position.x);
        vec3 local=fract(position+(wind*elapsed-center)/volume+.5)-.5;
        vec3 world=center+volume*local;
        vec4 p=viewMatrix*vec4(world,1.);
        float depth=-p.z;
        float fade=smoothstep(band.x,band.x*1.65,depth)*(1.-smoothstep(.7*range,range,depth));
        vec3 edge=abs(local);
        fade*=1.-smoothstep(.40,.50,max(max(edge.x,edge.z),edge.y));
        float beam=0.;
        for(int i=0;i<2;i++){
          vec3 ray=world-origin[i];
          float cone=smoothstep(outerCone,innerCone,dot(normalize(ray),aim[i]));
          beam=max(beam,cone*(1.-smoothstep(.35*reach,reach,length(ray))));
        }
        beam=min(1.,beam*strength);
        vec3 light=vec3(.28,.38,.55)+beam*beamColor;
        for(int i=0;i<5;i++){
          vec3 d=world-lampPosition[i];
          float pool=1.-smoothstep(4.,190.,dot(d,d));
          light+=1.5*lampColor[i]*pool*(1.-smoothstep(0.,3.,d.y));
        }
        flake=vec4(light,band.w*fade*(1.+beam*.55));
        gl_Position=projectionMatrix*p;
        gl_PointSize=clamp(pixels*band.z/max(1.,depth),2.,max(2.,pixels*.035));
      }`,
    fragmentShader:`
      uniform sampler2D sprite;
      varying vec4 flake;
      void main(){
        float a=flake.a*texture2D(sprite,gl_PointCoord).a;
        #ifdef TONE_MAPPING
          a=min(.48,a*2.6);
        #endif
        gl_FragColor=vec4(flake.rgb,a);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`
  }))
  snow.frustumCulled=false
  snow.renderOrder=3
  snow.onBeforeRender=renderer=>{uniforms.pixels.value=renderer.domElement.height}
  scene.add(snow)
  return uniforms.elapsed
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
  constructor(scene,mobile,beams,lighting) {
    scene.background = new T.Color('#101a29')
    scene.fog = new T.FogExp2('#101a29',.019)
    scene.add(new T.HemisphereLight(0xb0d6ff,0x46556d,.16))
    const moon = new T.DirectionalLight(0xb2d5ff,.12)
    moon.position.set(30,60,-40)
    scene.add(moon)
    this.sky=skyDome(scene)
    const sprite = filtered(new T.CanvasTexture(snowSprite()))
    this.elapsed=snowfall(scene,mobile,sprite,beams,lighting)
    this.powder=particles(scene,sprite,320,mobile?180:400)
    this.chunks=particles(scene,sprite,74,mobile?70:160)
    this.flows=[this.powder,this.chunks].map(group=>({
      group,cursor:0,pool:Array.from({length:group.count},()=>({v:new T.Vector3(),p:new T.Vector3(),life:0}))
    }))
    this.heading=new T.Vector3()
  }

  update(dt,car,vehicle,camera) {
    camera.getWorldPosition(this.sky.position)
    this.elapsed.value+=dt
    const heading=this.heading.set(0,0,-1).applyQuaternion(car.quaternion)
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
