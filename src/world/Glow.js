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
        varying vec3 lightColor;
        uniform vec3 tint;
        void main() {
          lightColor=tint;
          #ifdef USE_INSTANCING_COLOR
            lightColor*=instanceColor;
          #endif
          vec4 center=modelViewMatrix*instanceMatrix[3];
          // Draw the scattering layer just in front of its housing.
          // Preserve its screen centre and let the cabin and trees occlude it.
          center.xyz*=1.-min(.06,.36/max(1.,-center.z));
          center.xy+=position.xy*vec2(instanceMatrix[0].x,instanceMatrix[1].y);
          radial=uv*2.-1.;
          fade=1.-smoothstep(32.,128.,-center.z);
          gl_Position=projectionMatrix*center;
        }`,
      fragmentShader:`
        varying vec3 lightColor;
        uniform float gain;
        varying vec2 radial;
        varying float fade;
        void main() {
          float r2=dot(radial,radial);
          float core=exp2(-340.*r2);
          float mist=exp2(-6.*r2)*(1.-smoothstep(.5,1.,r2));
          float alpha=gain*fade*(.54*mist+1.17*core+.57*exp2(-31.*r2));
          // The direct canvas clamps blend factors to one. Put the energy
          // in RGB before tone mapping so the core keeps its falloff.
          #ifdef TONE_MAPPING
            gl_FragColor=vec4(lightColor*(alpha+.17*sqrt(alpha)),1.);
          #else
            gl_FragColor=vec4(lightColor,alpha);
          #endif
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`
    }),capacity)
    this.frustumCulled=false
    this.count=0
    this.renderOrder=2
    this.transform=new T.Matrix4()
  }

  addHalo(x,y,z,width,height,color) {
    this.transform.makeScale(width,height,1).setPosition(x,y,z)
    if(color)this.setColorAt(this.count,color)
    this.setMatrixAt(this.count++,this.transform)
  }
}
