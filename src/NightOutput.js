import * as T from 'three'
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js'
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js'

const depthShader=`
  uniform highp sampler2D sceneDepth;
  uniform vec2 clipRange;
  float linearDepth(float z) {
    return clipRange.x*clipRange.y/mix(clipRange.y,clipRange.x,z);
  }
  float viewDepth(vec2 uv) {
    return linearDepth(texture2D(sceneDepth,uv).x);
  }`

// Project the camera ray into each local volume. Integrate a parabolic
// density profile up to the first opaque surface, without marching or jitter.
function scattering(camera,lights,depth) {
  return new T.ShaderMaterial({
    name:'Snow mist',depthTest:false,depthWrite:false,
    uniforms:{
      ...lights,...depth,eyeMatrix:{value:camera.matrixWorld},
      sceneColor:{value:null},softRadius:{value:new T.Vector2()},
      inverseProjection:{value:camera.projectionMatrixInverse}
    },
    vertexShader:`
      uniform mat4 eyeMatrix, inverseProjection;
      uniform vec3 origin[2], aim[2];
      varying vec2 screen;
      varying vec3 ray, beamRay, beamEye;
      void main(){
        screen=uv;
        gl_Position=vec4(position.xy,0.,1.);
        ray=mat3(eyeMatrix)*(inverseProjection*vec4(position.xy,1.,1.)).xyz;
        vec3 side=normalize(origin[1]-origin[0]);
        vec3 forward=normalize(aim[0]+aim[1]);
        mat3 basis=mat3(side,cross(side,forward),forward);
        beamRay=ray*basis;
        beamEye=(eyeMatrix[3].xyz-.5*(origin[0]+origin[1]))*basis;
      }`,
    fragmentShader:`
      ${depthShader}
      uniform mat4 eyeMatrix;
      uniform sampler2D sceneColor;
      uniform vec2 softRadius;
      uniform vec3 lampPosition[5], lampColor[5], beamColor;
      uniform float strength;
      varying vec2 screen;
      varying vec3 ray, beamRay, beamEye;

      float volume(vec3 eye,vec3 direction,vec3 radius,float depth) {
        vec3 o=eye/radius, d=direction/radius;
        float len=length(d);
        d/=len;
        float t=-dot(o,d);
        vec3 closest=o+t*d;
        float h2=1.-dot(closest,closest);
        if(h2<=0.)return 0.;
        float h=sqrt(h2);
        float segment=smoothstep(t-h,t+h,depth*len)-smoothstep(t-h,t+h,0.);
        return h2*h*segment;
      }

      void main(){
        float depth=viewDepth(screen);
        if(depth<1.5){gl_FragColor=vec4(0.);return;}
        vec3 fog=vec3(0.);
        for(int i=0;i<5;i++){
          vec3 offset=eyeMatrix[3].xyz-lampPosition[i];
          float fade=1.-smoothstep(20.,95.,length(offset));
          if(fade>0.){
            float shaft=volume(offset+vec3(0.,2.4,0.),ray,vec3(6.,7.,6.),depth);
            float veil=volume(offset+vec3(0.,4.8,0.),ray,vec3(16.,5.6,16.),depth);
            fog+=lampColor[i]*fade*(.16*shaft+.064*veil);
          }
        }
        if(strength>0.){
          float high=smoothstep(1.,1.55,strength);
          float nearBeam=volume(beamEye-vec3(0.,0.,10.),beamRay,vec3(4.8,1.35,9.),depth);
          float farBeam=volume(beamEye-vec3(0.,.25,21.+high*9.),beamRay,vec3(7.,2.1,18.+high*7.),depth);
          fog+=beamColor*strength*(.115*nearBeam+.21*farBeam);
        }
        // Low-frequency spill from lit snow and branches shares the fog
        // target. Limit isolated highlights before they can form bright blocks.
        vec2 a=softRadius, b=vec2(a.x,-a.y);
        vec3 scatter=min(vec3(1.2),texture2D(sceneColor,screen+a).rgb)
                    +min(vec3(1.2),texture2D(sceneColor,screen-a).rgb)
                    +min(vec3(1.2),texture2D(sceneColor,screen+b).rgb)
                    +min(vec3(1.2),texture2D(sceneColor,screen-b).rgb);
        gl_FragColor=vec4(fog+.036*scatter,1.);
      }`
  })
}

// Composite in linear light before ACES. Full-resolution depth keeps the
// softened mist off the dashboard even where the low-res samples cross it.
export class NightOutput extends OutputPass {
  constructor(camera,lights,type,motion,mobile) {
    super()
    this.needsSwap=false
    this.camera=camera
    this.motion=motion
    const depth={
      sceneDepth:{value:null},
      clipRange:{value:new T.Vector2(camera.near,camera.far)}
    }
    this.mist=new T.WebGLRenderTarget(1,1,{type,depthBuffer:false})
    this.quad=new FullScreenQuad(scattering(camera,lights,depth))
    Object.assign(this.uniforms,depth,{mistMap:{value:this.mist.texture},useMist:{value:false},
      toPrevious:{value:new T.Matrix4()},shutter:{value:0}})
    this.material.fragmentShader=this.material.fragmentShader
      .replace('void main() {',`
        ${depthShader}
        uniform sampler2D mistMap;
        uniform bool useMist;
        uniform mat4 toPrevious;
        uniform float shutter;
        vec3 exposure(vec3 color,float depth,float field){
          if(shutter<=0. || field<=0.)return color;
          vec4 previous=toPrevious*vec4(vUv*2.-1.,depth*2.-1.,1.);
          vec2 motion=(previous.xy/max(.001,previous.w)-(vUv*2.-1.))*.5*shutter*field;
          // Symmetric shutter. Cap fast spins and stop the taps at pillars.
          float span=length(motion);
          if(span<.0008)return color;
          vec2 d=motion*min(.25,.006/max(span,.0001));
          vec2 a=d*step(1.5,viewDepth(vUv+2.*d));
          vec2 b=d*step(1.5,viewDepth(vUv-2.*d));
          ${mobile ? `
          vec3 taps=texture2D(tDiffuse,vUv+1.35*a).rgb+texture2D(tDiffuse,vUv-1.35*b).rgb;
          return .4*color+.3*taps;` : `
          vec3 inner=texture2D(tDiffuse,vUv+a).rgb+texture2D(tDiffuse,vUv-b).rgb;
          vec3 outer=texture2D(tDiffuse,vUv+2.*a).rgb+texture2D(tDiffuse,vUv-2.*b).rgb;
          return .26*color+.22*inner+.15*outer;`}
        }
        void main() {`)
      .replace('// tone mapping',`
        if(useMist){
          float depth=texture2D(sceneDepth,vUv).r;
          float world=smoothstep(1.5,2.8,linearDepth(depth));
          if(world>0.){
            vec2 offset=vUv-vec2(.5,.61);
            float edge=smoothstep(.005,.19,dot(offset,offset));
            vec3 outside=exposure(gl_FragColor.rgb,depth,world*edge);
            vec4 haze=texture2D(mistMap,vUv);
            gl_FragColor.rgb=mix(gl_FragColor.rgb,.89*outside+haze.rgb/max(.25,haze.a),world);
          }
        }
        vec3 col=gl_FragColor.rgb;
        float luma=dot(col,vec3(.2126,.7152,.0722));
        col*=mix(vec3(.99,1.,1.05),vec3(1.06,1.,.94),smoothstep(.012,.21,luma));
        col=mix(col,vec3(luma),.08+.13*smoothstep(.5,2.,luma));
        col/=1.+.11*max(0.,luma-.32);
        vec2 lens=vUv-.5;
        gl_FragColor.rgb=col*(1.06-.52*dot(lens,lens));`)
  }

  setSize(width,height) {
    this.mist.setSize(Math.ceil(width/4),Math.ceil(height/4))
    this.quad.material.uniforms.softRadius.value.set(1.6/width,1.6/height)
  }

  render(renderer,writeBuffer,readBuffer,dt,mask) {
    this.uniforms.sceneDepth.value=readBuffer.depthTexture
    this.uniforms.useMist.value=!!readBuffer.depthTexture
    if(readBuffer.depthTexture) {
      this.quad.material.uniforms.sceneColor.value=readBuffer.texture
      const seconds=this.motion?.frameTime.value
      this.uniforms.shutter.value=seconds>0 ? .017/seconds:0
      if(seconds>0) {
        const camera=this.camera
        this.uniforms.toPrevious.value.copy(camera.projectionMatrix)
          .multiply(this.motion.lastView.value).multiply(camera.matrixWorld)
          .multiply(camera.projectionMatrixInverse)
      }
      renderer.setRenderTarget(this.mist)
      this.quad.render(renderer)
    }
    super.render(renderer,writeBuffer,readBuffer,dt,mask)
  }

  dispose() {
    this.quad.material.dispose()
    this.quad.dispose()
    this.mist.dispose()
    super.dispose()
  }
}
