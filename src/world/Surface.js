import * as T from 'three'

// UVs are signed lateral offset and arc length in metres. Alpha stores roughness.
export function snowMaterial(assets) {
  const { Snow010A:snow, aerial_beach_03:tracks, Ice003:ice, Ground103:dirt, snow_02:bank } = assets
  const material = new T.MeshStandardMaterial({map:snow.color,normalMap:snow.normal,vertexColors:true})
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
      vec2 m = vMapUv;
      vec2 snowUV = m / 3.0;
      vec4 surface = texture2D(normalMap,snowUV);
      vec3 albedo = texture2D(map,snowUV).rgb;
      float grain = surface.g - 0.5;
      float center = 1.95*curve + .12*sin(m.y*.19) + .055*sin(m.y*.53);
      float x = m.x-center;
      float lane = abs(x) + grain*.46;
      float wheel = abs(abs(x)-.755);
      float packedLane = 1.-smoothstep(.93,1.62,lane);
      float rut = (1.-smoothstep(.09,.31,wheel+grain*.25)) * (.96+.04*sin(m.y*1.5+x));

      // The photographed tyre lines run horizontally in the source.
      vec2 trailUV = vec2(m.y,-x)/4.3;
      vec4 trail = texture2D(tracksnormal,trailUV);
      trail.xy = vec2(1.-trail.y,trail.x);
      vec3 compacted = vec3(.78,.89,1.)*(.26+texture2D(trackscolor,trailUV).r*1.45);
      surface = mix(surface,trail,packedLane);
      albedo = mix(albedo,compacted,packedLane);

      vec2 iceUV = m/2.45;
      vec4 polish = texture2D(icenormal,iceUV);
      polish.a = clamp(.055+.35*polish.a,.065,.19);
      surface = mix(surface,polish,rut);
      albedo = mix(albedo,vec3(.11,.16,.22)+texture2D(icecolor,iceUV).rgb,rut);

      float apex = smoothstep(.31,.8,abs(curve)) *
        (1.-smoothstep(.4,1.95,abs(m.x-2.5*sign(curve))));
      vec2 gravelUV = m/2.8;
      vec4 gravel = texture2D(dirtnormal,gravelUV);
      float crumbs = smoothstep(.32,.92,apex+grain*1.4+gravel.r*.4-.2)*apex;
      gravel.a = .86+.1*gravel.a;
      surface = mix(surface,gravel,crumbs);
      albedo = mix(albedo,texture2D(dirtcolor,gravelUV).rgb,crumbs);

      float shoulder = smoothstep(4.15,4.83,abs(m.x)+grain*.42);
      vec2 bankUV = m/2.6;
      surface = mix(surface,texture2D(banknormal,bankUV),shoulder);
      albedo = mix(albedo,texture2D(bankcolor,bankUV).rgb*1.45,shoulder);
      diffuseColor.rgb *= albedo;
    `).replace('#include <roughnessmap_fragment>','float roughnessFactor = surface.a;')
      .replace('#include <normal_fragment_maps>',`
        vec3 bump = surface.xyz*2.-1.;
        bump.xy *= .62;
        normal = normalize(tbn*bump);
      `)
  }
  return material
}
