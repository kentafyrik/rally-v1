import * as T from 'three'
import { filtered, noiseField } from './textures.js'

// Bake periodic two-dimensional noise once. Mips filter out subpixel edge detail.
function rutNoise(anisotropy) {
  const noise=noiseField(280)
  const size=128
  const data=Uint8Array.from({length:size*size},(_,i)=>{
    const u=i%size/size,v=Math.floor(i/size)/size
    return 128+160*noise(u,v,9,6)+90*noise(u,v,32,24)
  })
  const map=new T.DataTexture(data,size,size,T.RedFormat)
  map.wrapS=map.wrapT=T.RepeatWrapping
  return filtered(map,anisotropy)
}

// U spans the road (banks extend outside 0..1), V is cumulative length in metres.
export function snowMaterial(assets,width,length) {
  const { Snow010A:snow, aerial_beach_03:tracks, Ice003:ice, Ground103:dirt, snow_02:bank } = assets
  const material = new T.MeshStandardMaterial({map:snow.color,normalMap:snow.normal,vertexColors:true})
  // Restore metric derivatives for Three's tangent frame. Fit whole tiles per lap.
  snow.normal.repeat.x=width
  material.normalScale.set(.43,.43)
  const period=metres=>(length/Math.round(length/metres)).toFixed(8)
  const noise=rutNoise(snow.color.anisotropy)
  material.onBeforeCompile = shader=>{
    shader.vertexShader = 'attribute float bend; varying float curve;\n'+shader.vertexShader
      .replace('#include <uv_vertex>','#include <uv_vertex>\ncurve=bend;')
    const layers={tracks,ice,dirt,bank}
    shader.uniforms.edgeNoise={value:noise}
    let header = 'uniform sampler2D edgeNoise; varying float curve;\n'
    for (const [name,layer] of Object.entries(layers)) {
      for (const key of ['color','normal']) {
        header+='uniform sampler2D '+name+key+';\n'
        shader.uniforms[name+key]={value:layer[key]}
      }
    }
    shader.fragmentShader = header+shader.fragmentShader
    shader.fragmentShader = shader.fragmentShader.replace('#include <map_fragment>',`
      vec2 m = vec2((vMapUv.x-.5)*${width.toFixed(3)},vMapUv.y);
      vec2 dx=dFdx(m), dy=dFdy(m);
      vec2 snowUV = m / ${period(3)};
      vec4 surface = texture2D(normalMap,snowUV);
      vec3 albedo = texture2D(map,snowUV).rgb;
      float grain = surface.g - .5;
      float center = 1.85*curve + .12*sin(m.y*(6.2831853/${period(33)}))
                              + .05*sin(m.y*(6.2831853/${period(12)}));
      float x = m.x-center;
      float offset = abs(x)-.755;
      float drift = texture2D(edgeNoise,vec2(m.x*.46,m.y/${period(4.8)})).r-.5;
      // Wind redistributes powder in long patches along the road. Sample
      // the same periodic field on a second scale so the lap seam stays closed.
      float powder = texture2D(edgeNoise,vec2(m.x*.09,m.y/${period(48)})).r-.5;
      albedo *= 1.+.32*powder;
      float aa = min(.18,.5*fwidth(x));
      float wheel = abs(offset)+drift*.19+grain*.08+powder*.14;
      float rut = 1.-smoothstep(.045-aa,.31+aa,wheel);
      float wear = 1.-smoothstep(.09-aa,.55+aa,wheel+drift*.14);

      // Rotate both the horizontal tracks and their tangent-space normals.
      // The two chevron bands are at V=.405 and .220 after texture flipY.
      vec2 trailUV = vec2(m.y/${period(4.5)},.3125-x*(.185/1.51));
      vec2 trailDx = dFdx(trailUV), trailDy = dFdy(trailUV);
      if(wear>0.) {
        vec4 trail = textureGrad(tracksnormal,trailUV,trailDx,trailDy);
        trail.xy = .5+vec2(.5-trail.y,trail.x-.5);
        float trackGrain = textureGrad(trackscolor,trailUV,trailDx,trailDy).r;
        vec3 packedSnow = vec3(.79,.88,1.)*(.53+trackGrain*1.35);
        surface = mix(surface,trail,.46*wear);
        albedo = mix(albedo,packedSnow,.65*wear);
      }

      // Fade tread grooves before they shrink to a pixel. Keep the pitch
      // periodic across the lap seam, even when the road bends.
      float tread = m.y/${period(.145)}-abs(offset)*3.6;
      float footprint = fwidth(tread);
      float groove = 1.-smoothstep(.08,.18+footprint,abs(fract(tread)-.5));
      groove *= (1.-smoothstep(.16,.48,footprint))*(1.-smoothstep(.09,.145,wheel));
      if(rut>0.) {
        const float tile = ${period(2.45)};
        vec4 polish = textureGrad(icenormal,m/tile,dx/tile,dy/tile);
        polish.a = clamp(.18+.30*polish.a+.018*groove+.26*powder,.16,.38);
        surface.rgb = mix(surface.rgb,polish.rgb,.78*rut);
        surface.a = mix(surface.a,polish.a,rut);
        vec3 iceTint = textureGrad(icecolor,m/tile,dx/tile,dy/tile).rgb;
        albedo = mix(albedo,vec3(.18,.24,.31)+iceTint,.53*rut);
        albedo *= 1.-.10*groove;
      }
      // Reuse the snow normal at a finer scale for nearby snow crystals.
      float detail = 1.-smoothstep(.014,.045,max(length(dx),length(dy)));
      if(detail>0.) {
        const float tile = ${period(.85)};
        vec2 grains = textureGrad(normalMap,m/tile,dx/tile,dy/tile).xy-.5;
        surface.xy += grains*.18*detail;
        albedo *= 1.+grains.x*.42*detail;
      }

      float apex = smoothstep(.31,.8,abs(curve)) *
        (1.-smoothstep(.4,1.95,abs(m.x-2.5*sign(curve))));
      float edge = smoothstep(3.25,4.42,abs(m.x)+grain*.6);
      if(edge+apex>0.) {
        const float tile = ${period(2.8)};
        vec4 gravel = textureGrad(dirtnormal,m/tile,dx/tile,dy/tile);
        float crumbs = max(edge,.68*apex)*smoothstep(.12,.79,gravel.r+grain*2.+edge*.42)*(1.-rut);
        gravel.a = .86+.08*gravel.a;
        surface = mix(surface,gravel,crumbs);
        albedo = mix(albedo,textureGrad(dirtcolor,m/tile,dx/tile,dy/tile).rgb+.13,crumbs);
      }

      float shoulder = smoothstep(4.24,5.05,abs(m.x)+grain*.54);
      if(shoulder>0.) {
        const float tile = ${period(2.6)};
        surface = mix(surface,textureGrad(banknormal,m/tile,dx/tile,dy/tile),shoulder);
        albedo = mix(albedo,textureGrad(bankcolor,m/tile,dx/tile,dy/tile).rgb*(1.62+.74*powder),shoulder);
      }
      diffuseColor.rgb *= albedo;
    `).replace('#include <roughnessmap_fragment>','float roughnessFactor = surface.a;')
      .replace('#include <normal_fragment_maps>',`
        vec3 bump = surface.xyz*2.-1.;
        // Reduce grazing highlights when a pixel spans several tread blocks.
        bump.xy *= normalScale*(1.-.24*shoulder)*(1.-.48*smoothstep(.5,2.,footprint));
        normal = normalize(tbn*bump);
      `).replace('#include <lights_fragment_end>',`
        #include <lights_fragment_end>
        // Compress diffuse glare on the near snow before bloom. Let narrow
        // specular glints through but limit outliers from grazing ice normals.
        float nearField = smoothstep(2.,10.,vViewPosition.z);
        reflectedLight.directDiffuse *= mix(.114,1.,nearField);
        reflectedLight.directDiffuse /= 1.+max3(reflectedLight.directDiffuse)*mix(1.55,1.12,nearField);
        float grazing = 1.-saturate(dot(normal,geometryViewDir));
        reflectedLight.directSpecular *= 1.+1.8*rut*grazing*grazing;
        reflectedLight.directSpecular /= 1.+max3(reflectedLight.directSpecular)*mix(1.4,.83,nearField);
      `)
  }
  return material
}
