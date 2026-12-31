import * as T from 'three'
import { filtered, noiseField, randomSequence } from './textures.js'
import { SnowTrail } from './SnowTrail.js'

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
      vec3 tint=vec3(.53,.64,.82);
      vec3 col=mix(haze,vec3(.003,.005,.008),smoothstep(0.,.65,h));
      col+=tint*(.028*tex.g*tex.g+.12*pow(max(0.,tex.r-tex.g),2.));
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
function snowfall(scene,mobile,beams,lighting,motion) {
  const random=randomSequence(731)
  const seeds=[],layers=[]
  function layer(count,near,far,size,alpha) {
    for(let i=0;i<count;i++) {
      seeds.push(random(),random(),random())
      layers.push(near,far,size*(.64+.72*random()),alpha*(.55+.45*random()))
    }
  }
  layer(mobile?4600:7600,7,48,.072,.31) // dust
  layer(mobile?2950:4200,1.7,17,.031,.24) // falling snow
  layer(mobile?85:132,1.05,5.8,.055,.115) // defocused foreground
  const geo=new T.BufferGeometry()
  geo.setAttribute('position',new T.Float32BufferAttribute(seeds,3))
  geo.setAttribute('band',new T.Float32BufferAttribute(layers,4))
  const uniforms={...beams,...lighting,...motion,elapsed:{value:0},pixels:{value:1},gust:{value:new T.Vector3()}}
  const snow=new T.Points(geo,new T.ShaderMaterial({
    transparent:true,depthTest:true,depthWrite:false,uniforms,
    vertexShader:`
      attribute vec4 band;
      uniform float elapsed, pixels, frameTime;
      uniform vec3 gust;
      uniform mat4 lastView;
      varying vec3 streak;
      uniform vec3 origin[2], aim[2];
      uniform vec3 beamColor, lampPosition[5], lampColor[5];
      uniform float outerCone, innerCone, reach, strength;
      varying vec4 flake;
      void main(){
        float range=band.y;
        vec3 volume=vec3(1.7*range,min(11.,range*.48),1.55*range);
        vec3 forward=-vec3(viewMatrix[0].z,viewMatrix[1].z,viewMatrix[2].z);
        vec3 center=cameraPosition+forward*range*.36;
        vec3 wind=vec3(1.5+position.y*1.8,-1.1-position.z*1.5,1.+position.x);
        // Integrated wind keeps existing flakes continuous through a squall.
        vec3 advection=wind*elapsed+vec3(gust.x,0.,0.);
        wind.x+=gust.y;
        vec3 local=fract(position+(advection-center)/volume+.5)-.5;
        vec3 world=center+volume*local;
        vec4 p=viewMatrix*vec4(world,1.);
        float depth=-p.z;
        float fade=smoothstep(band.x,band.x*1.65,depth)*(1.-smoothstep(.7*range,range,depth));
        vec3 edge=abs(local);
        fade*=1.-smoothstep(.40,.50,max(max(edge.x,edge.z),edge.y));
        if(fade<=0.){
          gl_Position=vec4(2.,2.,2.,1.);
          gl_PointSize=1.;
          return;
        }
        float beam=0.;
        for(int i=0;i<2;i++){
          vec3 ray=world-origin[i];
          float cone=smoothstep(outerCone,innerCone,dot(normalize(ray),aim[i]));
          beam=max(beam,cone*(1.-smoothstep(.35*reach,reach,length(ray))));
        }
        beam=min(1.,beam*strength);
        vec3 light=vec3(.32,.37,.44)+beam*beamColor*.82;
        for(int i=0;i<5;i++){
          vec3 d=world-lampPosition[i];
          float pool=1.-smoothstep(4.,190.,dot(d,d));
          light+=1.5*lampColor[i]*pool*(1.-smoothstep(0.,3.,d.y));
        }
        flake=vec4(light,band.w*fade*(.95+gust.z*.42)*(1.+beam*.42));
        gl_Position=projectionMatrix*p;
        float width=clamp(pixels*band.z/depth,2.,max(2.,pixels*.031));
        // Reproject the same flake, including wind and head rotation. A fixed
        // shutter interval keeps streak length independent of frame rate.
        vec3 old=(lastView*vec4(world-wind*frameTime,1.)).xyz;
        vec2 motion=p.xy/depth-old.xy/max(.1,-old.z);
        float dist=length(motion);
        float trail=frameTime>0. ? dist*.5*pixels*projectionMatrix[1][1]*.0042/frameTime : 0.;
        trail=min(trail,min(pixels*.018,width*1.8));
        gl_PointSize=width+trail;
        streak=vec3(dist>.00001?motion/dist:vec2(1.,0.),gl_PointSize/width);
        flake.a*=inversesqrt(1.+.34*trail/width);
      }`,
    fragmentShader:`
      varying vec4 flake;
      varying vec3 streak;
      void main(){
        vec2 q=(gl_PointCoord-.5)*vec2(2.,-2.)*streak.z;
        vec2 uv=vec2(dot(q,streak.xy),dot(q,vec2(-streak.y,streak.x)));
        uv.x-=clamp(uv.x,1.-streak.z,streak.z-1.);
        // Analytic falloff stays round even when a flake is only two
        // pixels wide and a sprite's coarsest mip would fill the whole quad.
        float edge=max(0.,1.-dot(uv,uv));
        float a=flake.a*edge*edge*(.82+.18*edge);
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
  return uniforms
}

export class Weather {
  constructor(scene,mobile,beams,lighting) {
    scene.background = new T.Color('#101a29')
    scene.fog = new T.FogExp2('#181e26',.018)
    scene.add(new T.HemisphereLight(0xe3e9f1,0x787778,.205))
    const moon = new T.DirectionalLight(0xcbd8ec,.11)
    moon.position.set(30,60,-40)
    scene.add(moon)
    this.sky=skyDome(scene)
    this.motion={lastView:{value:new T.Matrix4()},frameTime:{value:0}}
    this.snow=snowfall(scene,mobile,beams,lighting,this.motion)
    this.trail=new SnowTrail(mobile,beams,lighting)
    scene.add(this.trail)
    this.previousView=new T.Matrix4()
    this.previousEye=new T.Vector3()
    this.hasHistory=false
  }

  update(dt,car,vehicle,camera) {
    camera.getWorldPosition(this.sky.position)
    const time=this.snow.elapsed.value+=dt
    const squall=T.MathUtils.smoothstep(.68*Math.sin(time*.81)+.32*Math.sin(time*1.73),-.28,.84)
    const air=this.snow.gust?.value
    if(air) {
      air.y=squall*4.8-1
      air.x+=air.y*dt
      air.z=squall
    }
    // Suppress camera streaks across a reset or a respawn.
    const continuous=this.hasHistory && dt>0 && this.sky.position.distanceToSquared(this.previousEye)<64
    this.hasHistory=true
    this.motion.frameTime.value=continuous?dt:0
    this.motion.lastView.value.copy(continuous?this.previousView:camera.matrixWorldInverse)
    this.previousEye.copy(this.sky.position)
    this.previousView.copy(camera.matrixWorldInverse)
    this.trail.update(dt,car,vehicle,air)
  }
}
