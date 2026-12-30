import * as T from 'three'

// The three pieces of glass in the baked cabin share a material. Intersect
// a rear-facing ray with the local road plane, lit by the real lamp pool.
// Only fragments inside the mirrors pay for the reflection.
export class Mirrors extends T.ShaderMaterial {
  constructor(lighting,powder) {
    super({
      uniforms:{
        ...lighting,powder,roadCentre:{value:new T.Vector3()},roadRight:{value:new T.Vector3()},
        bend:{value:0},plume:{value:0},elapsed:{value:0}
      },
      vertexShader:`
        varying vec3 ground;
        varying vec2 pane;
        varying float depth;
        void main(){
          float side=abs(position.x)>.5 ? -sign(position.x):0.;
          // Mirror coordinates in the unrotated cabin mesh.
          pane=side==0. ? vec2(-position.x/.116,(position.y-1.167)/.027)
                         : vec2((-position.x-side*.829)/.065,(position.y-.951)/.044);
          depth=.18-.15*pane.y;
          vec3 ray=vec3(-.41*side-pane.x*.42,0.,-1.);
          ground=(modelMatrix*vec4(position,1.)).xyz;
          // Pass the homogeneous intersection through the triangle.
          ground=ground*depth+mat3(modelMatrix)*ray;
          gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
        }`,
      fragmentShader:`
        uniform vec3 lampPosition[5],lampColor[5],roadRight,roadCentre;
        uniform sampler2D powder;
        uniform float bend,plume,elapsed;
        varying vec3 ground;
        varying vec2 pane;
        varying float depth;
        void main(){
          vec3 p=ground/max(depth,.025);
          vec2 road=p.xz-roadCentre.xz;
          float x=dot(road,roadRight.xz)-bend*dot(road,road);
          float n=texture2D(powder,p.xz*.13).r;
          float bank=smoothstep(4.3,8.,abs(x)+n);
          float rut=1.-smoothstep(.03,.28,abs(abs(x)-.76)+.18*(n-.6));
          vec3 light=vec3(.038,.054,.082);
          for(int i=0;i<5;i++){
            vec2 d=p.xz-lampPosition[i].xz;
            light+=lampColor[i]*(.54/(1.+.016*dot(d,d)));
          }
          vec2 flow=pane*vec2(.4,.25)+vec2(elapsed*.13,-elapsed*.24);
          float cloud=texture2D(powder,flow).r;
          float spray=plume*smoothstep(.20,.93,cloud);
          float snow=(.53+.46*n)*(1.-.36*rut)*(1.-.93*bank);
          vec3 col=light*mix(snow,.91+cloud,spray);
          col+=vec3(.067,.073,.08)*spray;
          col*=1.-.16*dot(pane,pane);
          gl_FragColor=vec4(col,1.);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`
    })
  }

  update(vehicle,dt) {
    const s=vehicle.track.at(vehicle.index)
    const u=this.uniforms
    u.roadCentre.value.copy(s.p)
    u.roadRight.value.copy(s.right)
    u.bend.value=s.bend/76
    const spray=.5*(vehicle.rear[0].spray+vehicle.rear[1].spray)
    u.plume.value=T.MathUtils.damp(u.plume.value,spray,4,dt)
    u.elapsed.value+=dt
  }
}
