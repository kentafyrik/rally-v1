import * as T from 'three'

// Billboard in view space. Each instance stores centre, width and height in metres.
// The radial profile has a compact core and a long, soft scattering tail.
export class Glow extends T.InstancedMesh {
  constructor(capacity,color,opacity) {
    super(new T.PlaneGeometry(),new T.ShaderMaterial({
      transparent:true,depthTest:true,depthWrite:false,blending:T.AdditiveBlending,
      uniforms:{tint:{value:new T.Color(color)},gain:{value:opacity}},
      vertexShader:`
        varying vec2 radial;
        varying float fade;
        void main() {
          vec4 center=modelViewMatrix*instanceMatrix[3];
          center.xy+=position.xy*vec2(instanceMatrix[0].x,instanceMatrix[1].y);
          radial=uv*2.-1.;
          fade=1.-smoothstep(32.,128.,-center.z);
          gl_Position=projectionMatrix*center;
        }`,
      fragmentShader:`
        uniform vec3 tint;
        uniform float gain;
        varying vec2 radial;
        varying float fade;
        void main() {
          float r2=dot(radial,radial);
          float core=exp2(-180.*r2);
          float mist=exp2(-6.*r2)*(1.-smoothstep(.5,1.,r2));
          gl_FragColor=vec4(tint,gain*fade*mix(mist,core,.55));
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`
    }),capacity)
    this.frustumCulled=false
    this.count=0
    this.renderOrder=2
    this.transform=new T.Matrix4()
  }

  addHalo(x,y,z,width,height) {
    this.transform.makeScale(width,height,1).setPosition(x,y,z)
    this.setMatrixAt(this.count++,this.transform)
  }
}
