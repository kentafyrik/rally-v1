import * as T from 'three'
import { filtered, noiseField } from './textures.js'

// Periodic wind-scour mask. Mips filter out subpixel detail.
function rutNoise(anisotropy) {
  const noise=noiseField(280)
  const size=128
  const data=Uint8Array.from({length:size*size},(_,i)=>{
    const u=i%size/size,v=Math.floor(i/size)/size
    return T.MathUtils.clamp(128+160*noise(u,v,9,6)+90*noise(u,v,32,24),0,255)
  })
  const map=new T.DataTexture(data,size,size,T.RedFormat)
  map.wrapS=map.wrapT=T.RepeatWrapping
  return filtered(map,anisotropy)
}

// Each scan stores normal XY, reflectance and roughness in one linear RGBA tile.
// UV.y is cumulative distance. Fit whole repeats to the lap including the seam.
export function snowMaterial({powder,packed,banks,ruts,Ice003},width,length) {
  const material=new T.MeshStandardMaterial({normalMap:packed,vertexColors:true})
  const period=m=>(length/Math.round(length/m)).toFixed(8)
  const maps={looseSnow:powder,plough:banks,trackScan:ruts,iceGrain:Ice003.normal,
    edgeNoise:rutNoise(packed.anisotropy)}
  material.onBeforeCompile=shader=>{
    const vary='varying vec2 roadProfile;\n'
    shader.vertexShader=vary+'attribute vec2 profile;\n'+shader.vertexShader
      // Convert U to metres before Three derives its tangent frame. Otherwise
      // lateral microrelief is attenuated by the full road width.
      .replace('#include <uv_vertex>',`
        #include <uv_vertex>
        vNormalMapUv.x=(vNormalMapUv.x-.5)*${width.toFixed(3)};
        roadProfile=profile;
      `)
    for(const [key,value] of Object.entries(maps))shader.uniforms[key]={value}
    const samplers=Object.keys(maps).map(k=>'uniform sampler2D '+k+';').join('\n')
    shader.fragmentShader=vary+samplers+'\n'+shader.fragmentShader
    shader.fragmentShader=shader.fragmentShader.replace('#include <map_fragment>',`
      float y=vNormalMapUv.y;
      vec2 m=vec2(roadProfile.x,y);
      float edge=abs(vNormalMapUv.x);
      float x=m.x-roadProfile.y;
      float drift=texture2D(edgeNoise,vec2(m.x*.075,y/${period(54)})).r-.5;
      float grit=texture2D(edgeNoise,vec2(m.x*.37,y/${period(6)})).r-.5;
      vec4 ground=texture2D(normalMap,m/${period(2.1)});
      vec4 dust=texture2D(looseSnow,m/${period(1.6)});
      float loose=smoothstep(1.35,4.6,edge+drift*1.4+grit*.62);
      vec4 surface=mix(ground,dust,.28+.72*loose);
      float rut=0.;
      vec2 dx=dFdx(m),dy=dFdy(m);
      float fine=1.-smoothstep(.02,.14,max(length(dx),length(dy)));

      // The primary tracks follow the depressed vertices. A lighter previous
      // pass cuts across them at an independent angle on each sweep.
      float off=x*.256;
      float previous=(m.x+roadProfile.y*.74-.75-drift*1.25)*-.236;
      vec2 a=vec2(.5+off,y/${period(10.75)});
      vec2 b=vec2(.5+previous,.31+y/${period(13.4)});
      vec2 ax=dFdx(a),ay=dFdy(a),bx=dFdx(b),by=dFdy(b);
      float weight=1.-smoothstep(.30,.48,abs(off)+grit*.045);
      float faded=(1.-smoothstep(.26,.46,abs(previous)))*smoothstep(-.32,.26,.08-drift+grit*.38);
      if(faded>0.){
        vec4 older=textureGrad(trackScan,b,bx,by);
        older.r=1.-older.r;
        surface=mix(surface,older,faded*.52);
      }
      if(weight>0.){
        vec4 scan=textureGrad(trackScan,a,ax,ay);
        float wear=weight*clamp(.88-.64*drift-.28*grit,.38,1.);
        surface=mix(surface,scan,wear);
        rut=wear*(1.-smoothstep(.27,.60,scan.a+.13*grit));
        const float tile=${period(3.2)};
        vec4 glass=textureGrad(iceGrain,m/tile,dx/tile,dy/tile);
        surface.rg=mix(surface.rg,glass.rg,rut*.57);
        surface.a=mix(surface.a,.18+.13*glass.a,rut);
      }
      float shoulder=smoothstep(4.12,5.28,edge+grit*.47+drift*.42);
      vec2 face=vec2(.48+(edge-5.86)*.19+.11*drift,y/${period(3.45)}+step(0.,m.x)*.37);
      vec2 fx=dFdx(face),fy=dFdy(face);
      if(shoulder>0.){
        vec4 chunks=textureGrad(plough,face,fx,fy);
        chunks.b=clamp(chunks.b,.26,.80);
        float ridge=smoothstep(.04,.19,face.x)*(1.-smoothstep(.68,.86,face.x));
        surface=mix(surface,chunks,shoulder*ridge*(.81+drift*.35));
      }
      float snowLight=clamp(surface.b*(1.+.29*drift+.15*grit),.14,.84);
      diffuseColor.rgb*=mix(vec3(.91,.97,1.),vec3(.67,.78,.89),rut)*snowLight;
    `).replace('#include <roughnessmap_fragment>',`
      float roughnessFactor=clamp(surface.a+.06*(1.-fine),.16,.96);
    `).replace('#include <normal_fragment_maps>',`
      vec2 tilt=(surface.rg*2.-1.)*(.40+.53*fine+.22*shoulder);
      tilt+=fine*(dust.rg-.5)*.34;
      normal=normalize(tbn*vec3(tilt,sqrt(max(.22,1.-dot(tilt,tilt)))));
    `).replace('#include <lights_fragment_end>',`
      #include <lights_fragment_end>
      // Limit glare by incident light so albedo survives in both beam pools.
      float nearField=smoothstep(2.,10.,vViewPosition.z);
      reflectedLight.directDiffuse*=mix(.11,1.,nearField);
      reflectedLight.directDiffuse/=1.+max3(reflectedLight.directDiffuse)*mix(.93,.56,nearField)/snowLight;
      reflectedLight.directSpecular*=.54+2.4*rut;
      reflectedLight.directSpecular/=1.+max3(reflectedLight.directSpecular)*mix(1.55,.88,nearField);
    `)
  }
  return material
}
