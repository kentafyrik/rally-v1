import * as T from 'three'

// U spans the road (banks extend outside 0..1), V is cumulative length in metres.
export function snowMaterial(assets,width,length) {
  const { Snow010A:snow, aerial_beach_03:tracks, Ice003:ice, Ground103:dirt, snow_02:bank } = assets
  const material = new T.MeshStandardMaterial({map:snow.color,normalMap:snow.normal,vertexColors:true})
  // Restore metric derivatives for Three's tangent frame. Fit whole tiles per lap.
  snow.normal.repeat.x=width
  material.normalScale.set(.85,.85)
  const period=metres=>(length/Math.round(length/metres)).toFixed(8)
  material.onBeforeCompile = shader=>{
    shader.vertexShader = 'attribute float bend; varying float curve;\n'+shader.vertexShader
      .replace('#include <uv_vertex>','#include <uv_vertex>\ncurve=bend;')
    const layers={tracks,ice,dirt,bank}
    let header = 'varying float curve;\n'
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
      float wheel = abs(offset+grain*.17);
      float rut = 1.-smoothstep(.09,.26,wheel);
      float ridge = smoothstep(.11,.21,wheel)*(1.-smoothstep(.21,.34,wheel));
      float lane = 1.-smoothstep(1.05,1.74,abs(x)+grain*.46);

      // Rotate both the horizontal tracks and their tangent-space normals.
      // The two chevron bands are at V=.405 and .220 after texture flipY.
      vec2 trailUV = vec2(m.y/${period(4.5)},.3125-x*(.185/1.51));
      vec4 trail = texture2D(tracksnormal,trailUV);
      trail.xy = .5+vec2(.5-trail.y,trail.x-.5);
      float wear = (.16+.49*lane+.31*ridge)*(1.-smoothstep(3.6,4.55,abs(m.x)));
      vec3 packedSnow = vec3(.79,.88,1.)*(.18+texture2D(trackscolor,trailUV).r*1.75);
      surface = mix(surface,trail,wear);
      albedo = mix(albedo,packedSnow,wear)+ridge*.12;

      // Fade tread grooves before they shrink to a pixel. Keep the pitch
      // periodic across the lap seam, even when the road bends.
      float tread = m.y/${period(.145)}-abs(offset)*3.6;
      float footprint = fwidth(tread);
      float groove = 1.-smoothstep(.08,.18+footprint,abs(fract(tread)-.5));
      groove *= (1.-smoothstep(.16,.48,footprint))*(1.-smoothstep(.09,.145,wheel));
      if(rut>0.) {
        const float tile = ${period(2.45)};
        vec4 polish = textureGrad(icenormal,m/tile,dx/tile,dy/tile);
        polish.a = clamp(.15+.42*polish.a,.15,.3);
        surface.rgb = mix(surface.rgb,polish.rgb,.78*rut);
        surface.a = mix(surface.a,polish.a,rut);
        albedo = mix(albedo,vec3(.09,.135,.19)+textureGrad(icecolor,m/tile,dx/tile,dy/tile).rgb,rut);
        albedo *= 1.-.29*groove;
        surface.a += .16*groove;
      }
      // Reuse the snow normal at a finer scale for nearby snow crystals.
      float detail = 1.-smoothstep(.014,.045,max(length(dx),length(dy)));
      if(detail>0.) {
        const float tile = ${period(.85)};
        vec2 grains = textureGrad(normalMap,m/tile,dx/tile,dy/tile).xy-.5;
        surface.xy += grains*.24*detail;
        albedo *= 1.+grains.x*.65*detail;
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
        albedo = mix(albedo,textureGrad(bankcolor,m/tile,dx/tile,dy/tile).rgb*1.45,shoulder);
      }
      diffuseColor.rgb *= albedo;
    `).replace('#include <roughnessmap_fragment>','float roughnessFactor = surface.a;')
      .replace('#include <normal_fragment_maps>',`
        vec3 bump = surface.xyz*2.-1.;
        // Reduce grazing highlights when a pixel spans several tread blocks.
        bump.xy *= normalScale*(1.-.45*smoothstep(.5,2.,footprint));
        normal = normalize(tbn*bump);
      `)
  }
  return material
}
