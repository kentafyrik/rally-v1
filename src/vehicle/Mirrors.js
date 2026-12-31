import * as T from 'three'

// The rear glass, shell and hanger move together with the raised headliner.
export const mirrorLift=.072

// The three pieces of glass in the baked cabin share a material. Intersect
// a rear-facing ray with the local road plane, lit by the real lamp pool.
// Only fragments inside the mirrors pay for the reflection.
export class Mirrors extends T.ShaderMaterial {
  constructor(lighting,powder,ruts) {
    super({
      uniforms:{
        ...lighting,powder,ruts:{value:ruts},along:{value:0},stop:{value:0},
        roadCentre:{value:new T.Vector3()},roadRight:{value:new T.Vector3()},
        bend:{value:0},plume:{value:0},elapsed:{value:0}
      },
      vertexShader:`
        varying vec3 ground;
        varying vec2 pane;
        varying float depth;
        void main(){
          float side=abs(position.x)>.5 ? -sign(position.x):0.;
          // Mirror coordinates in the unrotated cabin mesh.
          pane=side==0. ? vec2(-position.x/.116,(position.y-${1.167+mirrorLift})/.027)
                         : vec2((-position.x-side*.829)/.065,(position.y-.951)/.044);
          depth=.158-.137*pane.y;
          vec3 ray=vec3(-.41*side-pane.x*.42,0.,-1.);
          ground=(modelMatrix*vec4(position,1.)).xyz;
          // Pass the homogeneous intersection through the triangle.
          ground=ground*depth+mat3(modelMatrix)*ray;
          gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
        }`,
      fragmentShader:`
        uniform vec3 lampPosition[5],lampColor[5],roadRight,roadCentre;
        uniform sampler2D powder, ruts;
        uniform float bend,plume,elapsed,along,stop;
        varying vec3 ground;
        varying vec2 pane;
        varying float depth;
        void main(){
          vec3 p=ground/max(depth,.025);
          vec2 road=p.xz-roadCentre.xz;
          float x=dot(road,roadRight.xz)-bend*dot(road,road);
          float n=texture2D(powder,p.xz*.13).r;
          float bank=smoothstep(4.3,8.,abs(x)+n);
          // Use the actual compressed snow in the reflection. Project in
          // track coordinates so the road scrolls continuously past the car.
          float dist=dot(road,vec2(roadRight.z,-roadRight.x));
          float y=along+dist;
          float offset=x-1.26*bend*76.-.23*sin(y*.117)-.09*sin(y*.4);
          vec2 tile=vec2(.5+offset*.256,y/10.75);
          vec4 surface=texture2D(ruts,tile);
          float lane=1.-smoothstep(1.15,1.88,abs(offset));
          float sheen=1.-smoothstep(.24,.52,surface.a);
          float slush=mix(.59,.74*surface.b+.085,lane);
          float pits=texture2D(powder,p.xz*.84).r;
          slush*=.71+.30*n+.19*pits;
          slush+=.14*sheen*lane*smoothstep(6.,21.,abs(dist));
          vec3 light=vec3(.038,.054,.082);
          for(int i=0;i<5;i++){
            vec2 d=p.xz-lampPosition[i].xz;
            light+=lampColor[i]*(.63/(1.+.024*dot(d,d)));
          }
          vec2 flow=pane*vec2(.4,.25)+vec2(elapsed*.13,-elapsed*.24);
          float cloud=texture2D(powder,flow).r;
          float spray=plume*smoothstep(.24,.97,cloud)*(.5+.32*pits);
          float snow=slush*(1.-.94*bank);
          float brakeGlow=(.032+.29*stop)*(1.-smoothstep(2.,9.,abs(dist)));
          light+=vec3(1.,.031,.005)*brakeGlow;
          vec3 col=light*mix(snow,.91+cloud,spray);
          col+=vec3(.067,.073,.08)*spray;
          // A sparse layer of icy specks fixed to the mirror surface.
          float frost=texture2D(powder,pane*vec2(1.37,.64)).r;
          col+=vec3(.17,.21,.25)*smoothstep(.96,1.,frost)*.43;
          col*=1.-.22*dot(pane,pane);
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
    u.along.value=vehicle.index*(vehicle.track.step??1.6)
    u.stop.value=T.MathUtils.damp(u.stop.value,vehicle.brake??0,12,dt)
    const spray=.5*(vehicle.rear[0].spray+vehicle.rear[1].spray)
    u.plume.value=T.MathUtils.damp(u.plume.value,spray,4,dt)
    u.elapsed.value+=dt
  }
}
