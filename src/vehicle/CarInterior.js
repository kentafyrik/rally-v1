import * as T from 'three'
import { Mirrors, mirrorLift } from './Mirrors.js'
import { Windshield } from './Windshield.js'
import { dialMaterial, hubs, sweep } from './Dials.js'
import { RallyCabin, trim } from './RallyCabin.js'
import { Driver } from './Driver.js'
import { box,group } from './model.js'

// The roof occludes overhead lights. Keep only window spill indoors,
// without rendering five shadow maps or dimming the local dash light.
const cabinLights=T.ShaderChunk.lights_fragment_begin.replace(
  'getSpotLightInfo( spotLight, geometryPosition, directLight );',
  '$&\n directLight.color *= .039;')
function cabinShade(shader) {
  shader.fragmentShader=shader.fragmentShader.replace('#include <lights_fragment_begin>',cabinLights)
}

// The cockpit mesh stops at the cowl. Continue the painted bodywork to
// the nose with a shallow crown and a pressed shoulder on either side.
function bonnet(parent,paint,lighting) {
  const geo=new T.PlaneGeometry(1,1,32,8)
  const p=geo.attributes.position
  for(let i=0;i<p.count;i++) {
    const x=p.getX(i)*2,t=p.getY(i)+.5
    const edge=T.MathUtils.smoothstep(Math.abs(x),.58,.82)
    const crown=.033*(1-x*x)+.014*edge-.042*x**8
    p.setXYZ(i,x*(.796-.068*t),.317-.083*t+crown,-.778-1.169*t+.091*x*x)
  }
  geo.computeVertexNormals()
  // Fade the clear coat highlights before lamps leave the nearest pair.
  // This avoids a visible jump when the lamp order changes mid-block.
  paint.onBeforeCompile=shader=>{
    Object.assign(shader.uniforms,lighting)
    shader.fragmentShader='uniform vec3 lampPosition[5],lampColor[5];\n'+shader.fragmentShader
      .replace('#include <opaque_fragment>',`
        vec3 viewDir=normalize(vViewPosition);
        vec3 r=reflect(-viewDir,normal);
        for(int i=0;i<2;i++){
          vec3 toLamp=(viewMatrix*vec4(lampPosition[i],1.)).xyz+vViewPosition;
          float highlight=max(dot(r,normalize(toLamp)),0.);
          float fade=1.-smoothstep(20.,36.,length(toLamp));
          outgoingLight+=lampColor[i]*pow(highlight,72.)*.46*fade;
        }
        float sky=smoothstep(-.32,.66,dot(r,viewMatrix[1].xyz));
        float edge=pow(clamp(1.-abs(dot(viewDir,normal)),0.,1.),3.);
        outgoingLight+=sky*vec3(.045,.075,.11)*(.15+.65*edge);
        #include <opaque_fragment>
      `)
  }
  parent.add(new T.Mesh(geo,paint))
}

// The release uses +Z for the nose, with the floor origin below the physics body.
export class CarInterior {
  constructor(parent,bmw,anisotropy,lighting,powder,assets) {
    bmw.renderOrder=-1 // Occlude the expensive road and forest before lighting them.
    bmw.rotation.y=Math.PI
    bmw.position.set(0,-.54,.065)
    parent.add(bmw)
    // Close the cutaway below the dash for the wider eye position.
    const lining=new T.MeshBasicMaterial({color:0x090808})
    box(parent,lining,[1.63,.55,1.06],[0,-.22,-.38])
    // Fill the gap between the sun visors and the roof trim.
    box(parent,lining,[1.03,.088,.118],[0,.799,-.085])
    // Blend the instrument spill and reflected halogen into the existing fill.
    const fill=new T.Color(0xe9edff).lerp(new T.Color(0xff6a00),.09)
    const light=new T.PointLight(fill,.35,1.28,1.5)
    light.position.set(-.27,.48,.10)
    parent.add(light)
    this.fill=light
    this.baseFill=fill.clone()
    this.spillTint={value:new T.Color(0)}
    this.offset=new T.Vector3()
    this.lighting=lighting
    this.mirrors=new Mirrors(lighting,powder,assets.ruts)
    this.glass=new Windshield(parent,anisotropy,lighting)
    this.driver=new Driver(parent,assets,cabinShade)
    this.wheel=this.driver.wheel
    this.cockpit=new RallyCabin(parent,cabinShade)
    this.needles={}
    for(const mesh of [...bmw.children]) {
      if(!mesh.isMesh)continue
      const type=mesh.name.split('_')[0]
      const mat=mesh.material
      // Lift the headliner continuously into the top of the pillars.
      // Move the rear-view mirror as a rigid unit, including its housing.
      const pos=mesh.geometry.attributes.position
      for(let i=0;i<pos.count;i++) {
        const y=pos.getY(i)
        if(y<1.1)continue
        const mirror=Math.abs(pos.getX(i))<.16 && pos.getZ(i)>.15 && pos.getZ(i)<.34
        pos.setY(i,y+(mirror ? mirrorLift : .096*T.MathUtils.smoothstep(y,1.194,1.24)))
      }
      if(mat.name!=='BMWE36_paint')mat.onBeforeCompile=cabinShade
      if(type==='Wheel') {
        bmw.remove(mesh)
        mesh.geometry.dispose()
        continue
      }
      if(hubs[type]) {
        const needle=group(bmw,...hubs[type])
        needle.attach(mesh)
        this.needles[type]=needle
        mesh.material=new T.MeshBasicMaterial({color:0xff5212})
        continue
      }
      if(mat.name==='E36_gauges_alpina') {
        mesh.material=dialMaterial(mesh.geometry,anisotropy)
        continue
      }
      if(/obc_display|BMWE36_int$/.test(mat.name)) {
        mat.emissiveMap=mat.map
        mat.emissive.set('#ff6a00')
        mat.emissiveIntensity=1.3
      }
      if(mat.name==='mirror') {
        mesh.material=this.mirrors
        continue
      }
      if(mat.name.startsWith('BMWE36_black'))mat.roughness=.58
      if(mat.name==='BMWE36_black.008') {
        // Only the exterior mirror housing sees the open sky. Keep the
        // adjoining door seals matt even next to a bright street lamp.
        mat.onBeforeCompile=shader=>{
          cabinShade(shader)
          const vary='varying float housing;\n'
          shader.vertexShader=vary+shader.vertexShader.replace('#include <begin_vertex>',`
            #include <begin_vertex>
            housing=smoothstep(.747,.779,abs(position.x))*smoothstep(.858,.898,position.y)
              *smoothstep(.3,.34,position.z)*(1.-smoothstep(.46,.52,position.z))
              *(1.-smoothstep(1.01,1.05,position.y));
          `)
          shader.fragmentShader=vary+shader.fragmentShader.replace('#include <opaque_fragment>',`
            float rim=1.-abs(dot(normal,normalize(vViewPosition)));
            float sky=smoothstep(-.25,.75,dot(viewMatrix[1].xyz,normal));
            outgoingLight+=vec3(.11,.24,.39)*housing*(.032+.21*sky+.74*rim*rim);
            #include <opaque_fragment>
          `)
        }
      }
      if(mat.name==='BMWE36_dash_tex') {
        mat.emissive.set(0x16191c)
        mat.emissiveIntensity=.68
      }
      if(mat.name==='BMWE36_int') mat.emissiveIntensity=.075
      if(mat.name==='BMWE36_paint') {
        mat.color.set(0x26343f)
        mat.emissive.set(0x0e1419)
        mat.roughness=.38
        bonnet(parent,mat,lighting)
      }
      trim(mesh,assets,cabinShade,this.spillTint)
      mat.metalness=Math.min(mat.metalness,.18)
    }
  }

  update(vehicle,wipers,dt,angle,lights) {
    // Reuse the cabin light for snow bounce as the car passes a lamp.
    const {lampPosition,lampColor}=this.lighting
    const parent=this.fill.parent
    const offset=this.offset.copy(lampPosition.value[0])
    parent.worldToLocal(offset)
    // Light enters from the windscreen then moves to the side window.
    // Fade it before the pool switches to another lamp on the circuit.
    const distance=Math.hypot(offset.x,offset.z)
    const spill=(1-T.MathUtils.smoothstep(distance,5,18))*(1-T.MathUtils.smoothstep(offset.z,1,11))
    this.fill.position.set(-.346+.085*spill*T.MathUtils.clamp(offset.x/5,-1,1),
      .51+.107*spill,.096-.145*spill)
    this.fill.color.copy(this.baseFill).lerp(lampColor.value[0],spill*.56)
    this.spillTint.value.copy(this.fill.color).multiplyScalar(spill)
    this.fill.intensity=(lights ? .112 : .044)+.405*spill
    this.cockpit.update(vehicle,dt)
    this.mirrors.update(vehicle,dt)
    this.glass.update(dt,wipers,vehicle,lights)
    this.driver.update(vehicle.steer/.575*angle*Math.PI/360,dt)
    const {speedo,tacho,fuel,temp}=this.needles
    speedo.rotation.z=(2*T.MathUtils.clamp(vehicle.speed*3.6/280,0,1)-1)*sweep
    tacho.rotation.z=(2*T.MathUtils.clamp(vehicle.rpm/8000,0,1)-1)*sweep
    fuel.rotation.z=.53
    temp.rotation.z=-.09
  }
}
