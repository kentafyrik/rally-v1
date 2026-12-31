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
      vec4 ground=texture2D(normalMap,m/${period(2.35)});
      vec4 dust=texture2D(looseSnow,m/${period(1.78)});
      float loose=smoothstep(1.55,4.92,edge+drift*1.4+grit*.62);
      vec4 surface=mix(ground,dust,.14+.86*loose);
      float rut=0.,glaze=0.;
      vec2 dx=dFdx(m),dy=dFdy(m);
      // A grazing footprint still resolves lateral detail.
      float fine=1.-smoothstep(.025,.13,min(length(dx),length(dy)));

      // The primary tracks follow the depressed vertices. A lighter previous
      // pass cuts across them at an independent angle on each sweep.
      float off=x*.256+.022*grit+.054*drift;
      float previous=(m.x+roadProfile.y*.74+.89+drift*.65)*-.244;
      vec2 a=vec2(.5+off,y/${period(10.75)});
      vec2 b=vec2(.5+previous,.31+y/${period(13.4)});
      vec2 ax=dFdx(a),ay=dFdy(a),bx=dFdx(b),by=dFdy(b);
      float weight=1.-smoothstep(.23,.46,abs(off)+grit*.045);
      // A dusting of fresh powder hides whole sections of tread. Use the
      // same cover for the ice, or the buried grooves still shine through.
      float cover=drift+.43*grit+.45*(ground.b-.45);
      float faded=(1.-smoothstep(.25,.44,abs(previous)))*(.23+.77*smoothstep(-.24,.18,cover));
      if(faded>0.){
        vec4 older=textureGrad(trackScan,b,bx,by);
        older.r=1.-older.r;
        surface=mix(surface,older,faded*.62);
        rut=faded*.49*(1.-smoothstep(.32,.52,older.a));
      }
      if(weight>0.){
        vec4 scan=textureGrad(trackScan,a,ax,ay);
        float exposed=weight*(1.-smoothstep(-.13,.25,cover));
        float wear=.09*weight+.58*exposed;
        surface=mix(surface,scan,wear);
        rut=max(rut*(1.-wear),exposed*(1.-smoothstep(.35,.57,scan.a+.10*grit)));
        // Polished strips inside each tyre print. Interrupt the reflection
        // wherever blown powder has collected over the ice.
        glaze=rut*(1.-smoothstep(.22,.37,scan.a+.21*grit+.12*drift));
        const float tile=${period(3.2)};
        vec4 glass=textureGrad(iceGrain,m/tile,dx/tile,dy/tile);
        surface.rg=mix(surface.rg,mix(vec2(.5),glass.rg,.42),rut*.67);
        surface.a=mix(surface.a,.23,glaze);
      }
      float shoulder=smoothstep(4.03,4.99,edge+grit*.49+drift*.44);
      // Signed arc length preserves handedness on the left shoulder.
      float bankU=vNormalMapUv.x;
      vec2 face=vec2(bankU*1.31+.38*drift,y/${period(2.05)}-.086*bankU+.16*drift);
      vec2 fx=dFdx(face),fy=dFdy(face);
      if(shoulder>0.){
        vec4 chunks=textureGrad(plough,face,fx,fy);
        chunks.b=clamp(chunks.b,.18,.93);
        float crust=clamp(.50-.51*drift-.30*grit,.12,.82);
        surface=mix(surface,chunks,shoulder*(1.-smoothstep(7.,10.,edge))*crust);
      }
      float snowLight=.61+1.08*(surface.b-.52)+.15*drift+.12*grit;
      snowLight=clamp(snowLight+.23*(ground.b-.45)*fine,.17,.95);
      diffuseColor.rgb*=mix(vec3(.97,.99,1.),vec3(.78,.86,.97),rut)*snowLight;
    `).replace('#include <roughnessmap_fragment>',`
      float roughnessFactor=clamp(surface.a+.06*(1.-fine),.16,.96);
    `).replace('#include <normal_fragment_maps>',`
      vec2 tilt=(surface.rg*2.-1.)*(.68+.49*fine-.23*shoulder);
      tilt+=fine*((dust.rg-.5)*.42+(ground.rg-.5)*.49)*(1.-glaze);
      // Re-orthogonalize against the road direction on skewed bank triangles.
      vec3 along=normalize(tbn[1]);
      normal=normalize(normal*sqrt(max(.24,1.-dot(tilt,tilt)))+cross(along,normal)*tilt.x+along*tilt.y);
    `).replace('#include <lights_fragment_begin>',T.ShaderChunk.lights_fragment_begin.replace(
      '#undef SPOT_LIGHT_MAP_INDEX',`
        // A shallow beam penetrates the top layer of powder. Approximate
        // the wrap of scattered light around grains on back-facing slopes.
        #if SPOT_LIGHT_MAP_INDEX < NUM_SPOT_LIGHT_MAPS
          reflectedLight.directDiffuse+=directLight.color*diffuseColor.rgb*RECIPROCAL_PI
            *smoothstep(-.37,.14,dot(normal,directLight.direction))*(.172+.104*smoothstep(13.,22.,vViewPosition.z)-.105*rut);
        #else
          // Overhead light falls mostly on the shoulders. Keep the
          // warm grazing beam visible on the packed centre of the road.
          directLight.color*=mix(.31,1.,smoothstep(1.2,4.55,edge));
        #endif
        #undef SPOT_LIGHT_MAP_INDEX
      `)).replace('#include <lights_fragment_end>',`
      #include <lights_fragment_end>
      // Limit glare by incident light so albedo survives in both beam pools.
      float nearField=smoothstep(2.,10.,vViewPosition.z);
      reflectedLight.directDiffuse*=mix(.14,1.52,nearField);
      float lit=max3(reflectedLight.directDiffuse);
      vec3 scatter=lit*vec3(.85,.90,1.);
      reflectedLight.directDiffuse=mix(reflectedLight.directDiffuse,scatter,.077);
      reflectedLight.directDiffuse/=1.+lit*(mix(.93,.37,nearField)+.18*shoulder)/snowLight;
      reflectedLight.directSpecular*=.47+3.1*rut;
      // Grazing reflection on glazed snow, modulated by incident light.
      float grazing=1.-clamp(dot(normal,normalize(vViewPosition)),0.,1.);
      reflectedLight.directSpecular+=glaze*grazing*grazing*(.018+1.04*lit/(snowLight+lit))*vec3(.81,.93,1.);
      reflectedLight.directSpecular/=1.+max3(reflectedLight.directSpecular)*mix(1.23,.66,nearField);
    `)
  }
  return material
}
