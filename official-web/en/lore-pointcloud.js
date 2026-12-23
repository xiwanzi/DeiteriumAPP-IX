// Deuterium models and an original WebGL renderer, informed by the Endfield cover.
const TAU=Math.PI*2;
// Endfield advances its target .005 radians per frame, then eases by .1.
// Matching that rule also matches its speed on high-refresh-rate displays.
const ORBIT_STEP=.005,DRAG_STEP=.01,ORBIT_EASE=.1;
// Hold the dense stellar ring instead of continuing into the sparse fadeout.
const AFTERMATH=6.0,RING_BIRTH=5.0,RING_READY=5.8;
const clamp=(value,low=0,high=1)=>Math.max(low,Math.min(high,value));
const ease=value=>{value=clamp(value);return value<.5?2*value*value:1-2*(1-value)*(1-value)};
function random(seed){return()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296}}

function planetPoints(){
  const count=120000,positions=[],normals=[],weights=[],rng=random(2901),golden=Math.PI*(3-Math.sqrt(5));
  for(let i=0;i<count;i++){
    // Small stratified offsets break the visible spiral bands without leaving
    // large random holes in the surface.
    const y=clamp(1-2*(i+.5)/count+(rng()-.5)*.0024,-.999999,.999999),r=Math.sqrt(1-y*y),theta=i*golden+(rng()-.5)*.008;
    const x=r*Math.cos(theta),z=r*Math.sin(theta);
    const wx=x+.12*Math.sin(z*7+y*3),wz=z+.11*Math.sin(y*8-x*4);
    const terrain=Math.sin(wx*3.1+wz*1.7)*Math.cos(wz*3.7-y*2.1)+.38*Math.sin(wx*8.2+y*5.1+wz*3.3)+.15*Math.cos(wz*17-y*11+wx*7);
    const land=clamp((terrain-.1)*7+.5),coast=Math.exp(-Math.abs(terrain-.1)*32),radius=780+land*(3+4*Math.sin(theta*.07)**2);
    positions.push(x*radius,y*radius,z*radius);normals.push(x,y,z);weights.push(.13+land*.88+coast*.17);
    const cloud=Math.sin(x*13+y*7+z*11)+.6*Math.cos(z*17-y*10);
    if(i%4===0&&cloud>1.05){const altitude=806+rng()*7;positions.push(x*altitude,y*altitude,z*altitude);normals.push(x,y,z);weights.push(.23)}
  }
  return {positions:new Float32Array(positions),normals:new Float32Array(normals),weights:new Float32Array(weights)};
}

function voidPoints(planet){
  const points=Array.from(planet.positions),normals=Array.from(planet.normals),weights=Array.from(planet.weights),coreCount=planet.positions.length/3,kinds=Array(coreCount).fill(0),rng=random(2828);
  const fracture=new Float32Array((coreCount+54000)*4),seeds=[],golden=Math.PI*(3-Math.sqrt(5)),fractureRandom=random(3030);
  for(let i=0;i<76;i++){
    const y=clamp(1-2*(i+.5)/76+(fractureRandom()-.5)*.13,-.98,.98),r=Math.sqrt(1-y*y),a=i*golden+(fractureRandom()-.5)*.65;
    seeds.push({x:r*Math.cos(a),y,z:r*Math.sin(a),bias:fractureRandom()*.035,onset:.12+fractureRandom()*1.55});
  }
  for(let i=0;i<coreCount;i++){
    const x=planet.normals[i*3],y=planet.normals[i*3+1],z=planet.normals[i*3+2];
    // Domain-warped, weighted spherical Voronoi cells: curved irregular joins
    // and differently sized plates, without latitude/longitude tiling.
    const wx=x+.038*Math.sin(y*19+z*11),wy=y+.034*Math.sin(z*17-x*9),wz=z+.04*Math.sin(x*23+y*7);
    let best=-Infinity,second=-Infinity,chosen;
    for(const seed of seeds){const score=wx*seed.x+wy*seed.y+wz*seed.z-seed.bias;if(score>best){second=best;best=score;chosen=seed}else if(score>second)second=score}
    fracture.set([chosen.x*780,chosen.y*780,chosen.z*780,chosen.onset],i*4);
    // Core kinds stay below .5; their fractional part carries irregular seam
    // distance. It has no effect while the complete planet is displayed.
    kinds[i]=clamp((best-second)*55)*.4;
  }
  for(let i=0;i<54000;i++){
    const theta=rng()*TAU,z=rng()*2-1,r=Math.sqrt(1-z*z);
    if(i<24000){
      // A shock front seen obliquely; it is separate from the page reticle.
      const radius=700+38*Math.sin(theta*7)+23*Math.cos(theta*13)+(rng()-.5)*75,flat=(rng()-.5)*40+Math.sin(theta*5)*26;
      const x=radius*Math.cos(theta),y=radius*Math.sin(theta);
      points.push(x,y*.48-flat*.87,y*.87+flat*.48);
      kinds.push(1);weights.push(.8);
    }else{
      const radius=600+Math.pow(rng(),.7)*450;
      points.push(radius*r*Math.cos(theta),radius*z,radius*r*Math.sin(theta));
      kinds.push(2);weights.push(.7+rng()*.2);
    }
    const end=points.length,n=Math.hypot(points[end-3],points[end-2],points[end-1]);normals.push(points[end-3]/n,points[end-2]/n,points[end-1]/n);
  }
  // Both entries include identical hidden auxiliary particles, so switching
  // labels does not replace the surface, its lighting, or its occlusion.
  return {positions:new Float32Array(points),normals:new Float32Array(normals),weights:new Float32Array(weights),kinds:new Float32Array(kinds),fracture,coreCount};
}

async function binaryPoints(asset){
  const response=await fetch(new URL(asset,import.meta.url));
  if(!response.ok)throw Error(`${asset}: HTTP ${response.status}`);
  const data=await response.arrayBuffer();
  if(!data.byteLength||data.byteLength%12)throw Error(`Invalid XYZ data: ${asset}`);
  return new Float32Array(data);
}
async function binaryModel(stem){
  const [positions,normals]=await Promise.all([binaryPoints(`https://xiwanzi.cn-nb2.rains3.com/deuterium-official/r82-e455d305512e/assets/lore-models/${stem}.xyz.bin`),binaryPoints(`https://xiwanzi.cn-nb2.rains3.com/deuterium-official/r82-e455d305512e/assets/lore-models/${stem}.normals.bin`)]);
  if(normals.length!==positions.length)throw Error(`Mismatched normals: ${stem}`);
  return {positions,normals};
}

const descriptions=[
  {key:'future',code:'FUTURE',name:'Future',label:'Future: 3D planet point cloud',description:"Emerging from countless points of light is our former home in Future: a world still whole, still capable of sustaining life.",subtitle:'PLANET / WORLD ARCHIVE',coverage:1.22,rotationSpeed:.72,origin:[0,0,0]},
  {key:'void',code:'VOIDBURST',name:'Voidburst',label:'Voidburst: surface annihilation, fragmentation, and dispersing stardust',description:"Matter escapes from the planet\'s surface. The boundaries of land and ocean fade as the world tears apart and breaks into fragments. Only the dust left in orbit bears witness to the celestial body that once existed here: the End.",subtitle:'EROSION / FRAGMENTATION',coverage:1.1,effect:true,origin:[0,0,0]},
  {key:'helena',code:'HELENA',name:'Helena\'s Nail',label:'EOSlab Helena\'s Nail weapon point cloud',description:"We have arrived in the world of the Past... but its energy field is so different from Future that magic cannot function here. Until we find an efficient way to convert that energy, we must make the most of primitive weapons like firearms. To stand against those things...",subtitle:'EOS / DAWN GODDESS LAB',coverage:1.26},
  {key:'echo',code:'AFTERIMAGE',name:'Echo',label:'Echo: Ignis, the Cataclysm boss, in 3D point-cloud form',description:"Species known only from archaeological discoveries... Most carry primitive weapons, yet they can draw on this world\'s energy to amplify their strength. They do not seem pleased to welcome us into this era.",subtitle:'IGNIS / CATACLYSM',coverage:1.19},
  {key:'leviathan',code:'LEVIATHAN',name:'Leviathan',label:'Cataclysm Leviathan in 3D point-cloud form',description:"An ancient creature? No—there is no record of anything like it. What is this thing? How did it find its way here...",subtitle:'ABYSS / CATACLYSM',coverage:1.24},
];

const projection=`
uniform vec2 u_resolution;
uniform vec2 u_raster;
uniform float u_angle;
uniform float u_scale;
uniform vec3 u_offset;
uniform float u_camera;
uniform vec2 u_anchor;
vec4 projectPoint(vec3 point){
  float c=cos(u_angle),s=sin(u_angle);
  vec3 p=vec3(point.x*c+point.z*s,point.y,-point.x*s+point.z*c)*u_scale+u_offset;
  float pitch=-atan(300.0/u_camera),cp=cos(pitch),sp=sin(pitch);
  float y=p.y-300.0,z=p.z-u_camera;
  vec3 view=vec3(p.x,y*cp+z*sp,-y*sp+z*cp);
  float focal=1.303225;
  vec4 clip=vec4(view.x*focal/(u_resolution.x/u_resolution.y),view.y*focal,-1.002225*view.z-40.0445,-view.z);
  // Project the shared orbit origin to the SVG ring's exact center. This lens
  // shift preserves perspective and does not move the pivot during a drag.
  float oy=u_offset.y-300.0,oz=u_offset.z-u_camera;
  float ow=oy*sp-oz*cp;
  vec2 origin=vec2(u_offset.x*focal/(u_resolution.x/u_resolution.y),(oy*cp+oz*sp)*focal)/ow;
  clip.xy+=(u_anchor-origin)*clip.w;
  // Map the original logical viewport into the shared, taller scene surface.
  // Perspective, model scale and the rotation pivot remain in that viewport.
  clip.y=clip.y*u_raster.x+u_raster.y*clip.w;
  return clip;
}
uniform vec3 u_scan;
float scanFor(float layer){return layer<1.5?u_scan.x:layer<2.5?u_scan.y:u_scan.z;}
`;
const vertex=`
precision highp float;
attribute vec3 a_position;
attribute vec3 a_normal;
attribute vec4 a_traits;
attribute float a_kind;
attribute vec4 a_fracture;
uniform float u_mode;
uniform float u_density;
uniform float u_pixelRatio;
uniform float u_fade;
uniform float u_effect;
uniform float u_clock;
uniform float u_reform;
uniform float u_opacity;
uniform float u_planet;
uniform float u_flow;
varying float v_alpha;
varying vec3 v_color;
varying float v_kind;
${projection}
void main(){
  vec3 p=a_position;v_kind=a_kind;
  float energy=0.0,effectAlpha=1.0;
  float effectAmount=u_effect*(1.0-u_reform);
  float t=min(u_clock,6.0),seed=a_traits.z*.013;
  if(u_effect>.5){
    vec3 direction=normalize(p+vec3(.01));
    if(a_kind<.5){
      vec3 center=a_fracture.xyz,axis=normalize(center);
      float onset=a_fracture.w;
      float patch=fract(sin(dot(axis,vec3(127.1,311.7,74.7)))*43758.5);
      float susceptibility=.08+.12*(sin(seed*8.0)*.5+.5);
      float radius=distance(normalize(a_position),axis)*1.5;
      float front=smoothstep(onset,onset+1.65,t);
      float attack=clamp((front-radius*.74-susceptibility)*4.2,0.0,1.0);
      float edgeLight=exp(-pow((front-radius*.74-susceptibility)/.065,2.0))*smoothstep(onset,onset+.18,t);
      float breaking=smoothstep(1.55+onset*.3,4.3+onset*.4,t);
      float seam=mix(1.0,smoothstep(breaking*.25,breaking*.25+.065,a_kind/.4),breaking);
      effectAlpha=(1.0-.83*attack)*seam;
      effectAlpha*=mix(1.0,.14,smoothstep(4.6,7.6,t));
      energy=edgeLight*.85;
      vec3 local=p-center;
      vec3 spinAxis=normalize(vec3(axis.y+.31,axis.z-.47,axis.x+.22));
      float rotation=breaking*(patch-.5)*2.8;
      local=local*cos(rotation)+cross(spinAxis,local)*sin(rotation)+spinAxis*dot(spinAxis,local)*(1.0-cos(rotation));
      local*=1.0-.35*attack*breaking;
      vec3 tangent=normalize(cross(axis,vec3(.31,.82,.47)));
      vec3 velocity=axis*(100.0+patch*145.0)+tangent*(patch-.5)*190.0;
      p=mix(a_position,center+local+velocity*pow(max(0.0,t-1.7-onset*.25),1.16)*breaking,breaking);
    }else{
      float onset=.85+.7*(sin(seed*4.0)*.5+.5),travel=max(0.0,t-onset);
      vec3 tangent=normalize(cross(direction,vec3(.28,.86,.42)));
      p+=direction*travel*(a_kind<1.5?95.0:135.0)+tangent*travel*(55.0+seed*25.0);
      p.y+=sin(seed*9.0)*travel*travel*8.0;
      effectAlpha=smoothstep(onset,onset+.4,t)*mix(1.0,a_kind<1.5?.12:.5,smoothstep(3.4,7.6,t));
      // The physical stellar ring is formed from already dispersed matter.
      // It must not be visible while the planet's surface is still breaking.
      if(a_kind<1.5)effectAlpha*=smoothstep(5.0,5.8,t);
      energy=exp(-travel*1.8)*.4;
    }
    // The settled matter stays dispersed, while turbulent motion continues.
    float drift=smoothstep(3.0,7.6,t);
    p+=vec3(sin(u_flow*.8+seed*8.0),cos(u_flow*.62+seed*11.0),sin(u_flow*.54+seed*5.0))*drift*(12.0+18.0*abs(seed));
  }
  p=mix(a_position,p,effectAmount);
  effectAlpha=mix(1.0,effectAlpha,effectAmount);
  if(a_kind>.5)effectAlpha*=effectAmount;
  energy*=effectAmount;
  float delta=scanFor(a_traits.y)-a_traits.z-p.y,alpha=1.0;
  if(u_mode>.5)alpha=smoothstep(-100.0,0.0,delta);
  if(u_mode>.5){float forming=1.0-smoothstep(-100.0,100.0,delta);p+=vec3(sin(seed*7.0)*25.0,0.0,80.0+abs(seed)*65.0)*forming;}
  if(u_mode<-.5){alpha=1.0-smoothstep(0.0,100.0,delta);p.y-=.045*pow(max(0.0,delta),2.0);}
  gl_Position=projectPoint(p);
  float distanceFade=1.0-clamp((gl_Position.w-500.0*u_fade)/(3000.0*u_fade),0.0,1.0);
  float c=cos(u_angle),s=sin(u_angle);
  vec3 normal=normalize(vec3(a_normal.x*c+a_normal.z*s,a_normal.y,-a_normal.x*s+a_normal.z*c));
  float sunlight=dot(normal,normalize(vec3(-.35,.8,.55)));
  float lighting=u_planet>.5?.22+.94*max(0.0,sunlight)+.14*pow(1.0-abs(normal.z),3.0):.43+.67*abs(sunlight);
  lighting=mix(lighting,1.0,effectAmount*smoothstep(0.0,3.0,t));
  v_alpha=alpha*effectAlpha*distanceFade*1.25*(1.15-.15*a_traits.y)*a_traits.w*lighting*u_opacity;
  float lit=u_mode==0.0?0.0:1.0-smoothstep(9.0,23.0,abs(delta));
  v_color=mix(vec3(.92,.95,1.0),vec3(1.0,.92,.34),max(lit,energy*.8));
  gl_PointSize=clamp((a_traits.x*distanceFade+2.4)*u_density,3.4*u_pixelRatio,16.0);
}
`;
const fragment=`
precision mediump float;
uniform float u_depthPass;
varying float v_alpha;
varying vec3 v_color;
varying float v_kind;
void main(){
  float radius=length(gl_PointCoord-.5);
  if(radius>.5||v_alpha<.001)discard;
  if(u_depthPass>.5&&(radius>.26||v_kind>.5))discard;
  float core=1.0-smoothstep(.16,.29,radius),feather=exp(-radius*radius*52.0);
  // A bright small nucleus, with little halo. Tone compression happens after
  // accumulation, preserving variation even where many particles overlap.
  gl_FragColor=vec4(v_color,v_alpha*(core*.95+feather*.04));
}
`;
const compositeVertex=`
attribute vec2 a_position;varying vec2 v_uv;
void main(){v_uv=a_position*.5+.5;gl_Position=vec4(a_position,0.0,1.0);}
`;
const compositeFragment=`
precision highp float;
uniform sampler2D u_cloud;
varying vec2 v_uv;
void main(){
  vec4 cloud=texture2D(u_cloud,v_uv);
  vec3 color=clamp(cloud.rgb/(vec3(1.0)+cloud.rgb)*2.0,0.0,.96);
  float alpha=max(1.0-exp(-cloud.a),max(color.r,max(color.g,color.b)));
  // Canvas is premultiplied; RGB is already the accumulated light, not a
  // straight-color value to be multiplied by opacity a second time.
  gl_FragColor=vec4(color,alpha);
}
`;
const rayVertex=`
precision highp float;
attribute vec3 a_position;
attribute vec4 a_traits;
uniform float u_mode;
uniform float u_time;
varying float v_alpha;
${projection}
void main(){
  gl_Position=projectPoint(a_position);
  float distanceToScan=abs(scanFor(a_traits.y)-a_traits.x);
  float flicker=.65+.35*sin(u_time*19.0+a_traits.z*16.0);
  v_alpha=u_mode>.5?exp(-distanceToScan/75.0)*a_traits.w*flicker*.16:0.0;
}
`;
const rayFragment=`
precision mediump float;
varying float v_alpha;
void main(){if(v_alpha<.004)discard;gl_FragColor=vec4(.85,.9,1.0,v_alpha);}
`;

function program(gl,vs,fs){
  const shader=(type,source)=>{const shader=gl.createShader(type);gl.shaderSource(shader,source);gl.compileShader(shader);if(!gl.getShaderParameter(shader,gl.COMPILE_STATUS))throw Error(gl.getShaderInfoLog(shader));return shader};
  const handle=gl.createProgram(),v=shader(gl.VERTEX_SHADER,vs),f=shader(gl.FRAGMENT_SHADER,fs);
  gl.attachShader(handle,v);gl.attachShader(handle,f);gl.linkProgram(handle);gl.deleteShader(v);gl.deleteShader(f);
  if(!gl.getProgramParameter(handle,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(handle));
  const uniforms={};for(const name of ['resolution','raster','angle','scale','offset','camera','anchor','scan','mode','density','pixelRatio','fade','time','effect','clock','cloud','depthPass','opacity','reform','planet','flow'])uniforms[name]=gl.getUniformLocation(handle,'u_'+name);
  return {handle,uniforms,position:gl.getAttribLocation(handle,'a_position'),traits:gl.getAttribLocation(handle,'a_traits'),normal:gl.getAttribLocation(handle,'a_normal'),kind:gl.getAttribLocation(handle,'a_kind'),fracture:gl.getAttribLocation(handle,'a_fracture')};
}

function prepare(gl,data,descriptor,index){
  const raw=data.positions||data;
  const min=[Infinity,Infinity,Infinity],max=[-Infinity,-Infinity,-Infinity];
  for(let i=0;i<raw.length;i++){const axis=i%3;min[axis]=Math.min(min[axis],raw[i]);max[axis]=Math.max(max[axis],raw[i])}
  const center=descriptor.origin||min.map((value,i)=>(value+max[i])/2),extent=data.coreCount?1625:Math.max(...max.map((value,i)=>value-min[i])),unit=1900/extent;
  const positions=new Float32Array(raw.length),count=raw.length/3,traits=new Float32Array(count*4),rng=random(data.coreCount?725:725+index);
  const normals=data.normals||new Float32Array(raw.length);
  for(let i=0;i<count;i++){
    for(let axis=0;axis<3;axis++)positions[i*3+axis]=(raw[i*3+axis]-center[axis])*unit;
    if(!data.normals){const length=Math.hypot(raw[i*3],raw[i*3+1],raw[i*3+2])||1;for(let axis=0;axis<3;axis++)normals[i*3+axis]=raw[i*3+axis]/length}
    const edge=descriptor.edgesFrom!==undefined&&i>=descriptor.edgesFrom;
    const weight=data.weights?data.weights[i]:edge?1.15:descriptor.effect?.9:.7+rng()*.2;
    const layer=1+Math.floor(rng()*3);
    traits.set([edge?2.8:2.8+rng()*1.8,layer,(rng()-.5)*200,weight],i*4);
  }
  const beams=360,rayPositions=new Float32Array(beams*6),rayTraits=new Float32Array(beams*8);
  for(let i=0;i<beams;i++){
    const point=Math.floor(rng()*count),x=positions[point*3],y=positions[point*3+1],z=positions[point*3+2];
    rayPositions.set([x,2200,z,x,y,z],i*6);
    const values=[y,traits[point*4+1],rng(),.25+rng()*.75];rayTraits.set(values,i*8);rayTraits.set(values,i*8+4);
  }
  const buffer=data=>{const buffer=gl.createBuffer();gl.bindBuffer(gl.ARRAY_BUFFER,buffer);gl.bufferData(gl.ARRAY_BUFFER,data,gl.STATIC_DRAW);return buffer};
  const fracture=new Float32Array(count*4);
  if(data.fracture)for(let i=0;i<count;i++){for(let axis=0;axis<3;axis++)fracture[i*4+axis]=data.fracture[i*4+axis]*unit;fracture[i*4+3]=data.fracture[i*4+3]}
  const scanMin=(min[1]-center[1])*unit-250,scanMax=(max[1]-center[1])*unit+250;
  return {...descriptor,unit,coreCount:data.coreCount||0,scanMin,scanMax,scale:1,offset:[0,0,-120],count,bounds:{min,max},positions,position:buffer(positions),normal:buffer(normals),kind:buffer(data.kinds||new Float32Array(count)),fracture:buffer(fracture),traits:buffer(traits),rayPosition:buffer(rayPositions),rayTraits:buffer(rayTraits),rayCount:beams*2};
}

function createDust(canvas){
  const context=canvas.getContext('2d'),rng=random(2929);
  const particles=Array.from({length:1800},()=>({x:rng(),y:rng(),depth:.25+rng()*.75,seed:rng()*TAU,delay:rng()*.65}));
  const wisps=Array.from({length:640},()=>({x:rng(),offset:rng()-.5,band:rng()<.5?-1:1,depth:.25+rng()*.75,seed:rng()*TAU}));
  let occupied=false,width=0,height=0,ratio=1;
  return {resize(w,h,dpr){width=w;height=h;ratio=dpr;canvas.width=Math.round(w*dpr);canvas.height=Math.round(h*dpr);occupied=false},paint({origin,age,time,opacity,reduced}){
    const w=canvas.width,h=canvas.height;
    const arrival=ease((age-1.3)/2.2),strength=arrival*opacity;
    if(strength<.001){if(occupied){context.clearRect(0,0,w,h);occupied=false}return}
    context.clearRect(0,0,w,h);context.fillStyle='#d6e4f0';
    const motion=reduced?0:time;
    for(const point of particles){
      const spread=ease((age-1.35-point.delay)/2.45);
      const rotation=motion*.055*(.35+point.depth)*spread,c=Math.cos(rotation),s=Math.sin(rotation);
      const dx=(point.x*width-origin[0])*spread,dy=(point.y*height-origin[1])*spread;
      const x=origin[0]+dx*c-dy*s+Math.sin(motion*.4+point.seed)*14*point.depth*spread;
      const y=origin[1]+dx*s+dy*c+Math.cos(motion*.3+point.seed)*12*point.depth*spread;
      const size=(.6+point.depth*.75)*ratio;
      const alpha=(.09+point.depth*.22)*strength*(.86+.14*Math.sin(motion*.4+point.seed)),neighbors=ease((spread-.75)/.25);
      // Rotating one finite rectangle leaves empty wedges at its corners.
      // Neighboring cells make the moving field continuous across those edges.
      for(let row=-1;row<=1;row++)for(let column=-1;column<=1;column++){
        const extra=row!==0||column!==0;if(extra&&neighbors<.001)continue;
        const px=x+(column*width*c-row*height*s)*spread,py=y+(column*width*s+row*height*c)*spread;
        if(px<0||py<0||px>=width||py>=height)continue;
        context.globalAlpha=alpha*(extra?neighbors:1);context.fillRect(px*ratio,py*ratio,size,size);
      }
    }
    // Let a little of the settled dust escape past the main model's mask.
    // The two loose streams stay behind the archive text and controls.
    const escape=ease((age-4.5)/1.5)*opacity;
    for(const point of wisps){
      const distance=.36+point.x*.72;
      const x=origin[0]+(width-origin[0])*distance+Math.sin(motion*.19+point.seed)*10*point.depth;
      const y=origin[1]+height*(point.band*(.18+.15*point.x)+Math.sin(point.x*6+motion*.16)*.055+point.offset*(.08+.36*point.x));
      const fade=ease(point.x/.15)*(1-ease((point.x-.86)/.14));
      const size=(.55+point.depth*.65)*ratio;
      context.globalAlpha=(.15+point.depth*.2)*escape*fade;
      context.fillRect(x*ratio,y*ratio,size,size);
    }
    context.globalAlpha=1;occupied=true;
  }};
}

export function createLorePointcloud({stage,reduced,isActive}){
  const viewport=stage.querySelector('.lore-viewport'),canvas=stage.querySelector('.lore-cloud'),status=stage.querySelector('.lore-render-status');
  const controls=[...stage.querySelectorAll('.lore-selector button,.lore-pagination button')];
  const rotor=stage.querySelector('.lore-reticle');
  const reticle=stage.querySelector('.lore-reticle-frame');
  const reveal=stage.querySelector('.lore-reticle-reveal'),dustCanvas=stage.querySelector('.lore-ambient-dust'),dust=createDust(dustCanvas);
  const scene=stage.querySelector('.lore-cloud-layer'),field=stage.closest('#flow-world').querySelector('.world-cover-atmosphere');
  // Both particle surfaces sit behind the actual clipped paper panels. Their
  // rectangular boundaries no longer coincide with the lore section edges.
  field.append(dustCanvas,canvas);
  const gl=canvas.getContext('webgl',{alpha:true,antialias:false,preserveDrawingBuffer:true,premultipliedAlpha:true});
  if(!gl){stage.dataset.pointState='error';status.textContent='This browser cannot display the 3D point cloud.';return {draw(){},freeze(){}}}
  const maxSurfaceSize=Math.min(gl.getParameter(gl.MAX_TEXTURE_SIZE),gl.getParameter(gl.MAX_RENDERBUFFER_SIZE));
  const dots=program(gl,vertex,fragment),rays=program(gl,rayVertex,rayFragment),composite=program(gl,compositeVertex,compositeFragment);
  const half=gl.getExtension('OES_texture_half_float'),halfColor=gl.getExtension('EXT_color_buffer_half_float');
  const float=gl.getExtension('OES_texture_float'),floatColor=gl.getExtension('WEBGL_color_buffer_float'),floatBlend=gl.getExtension('EXT_float_blend');
  let targetType=half&&halfColor?half.HALF_FLOAT_OES:float&&floatColor&&floatBlend?gl.FLOAT:gl.UNSIGNED_BYTE;
  const target=gl.createFramebuffer(),texture=gl.createTexture(),depth=gl.createRenderbuffer(),quad=gl.createBuffer();
  gl.bindTexture(gl.TEXTURE_2D,texture);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.NEAREST);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
  gl.bindBuffer(gl.ARRAY_BUFFER,quad);gl.bufferData(gl.ARRAY_BUFFER,new Float32Array([-1,-1,1,-1,-1,1,1,1]),gl.STATIC_DRAW);
  gl.enable(gl.BLEND);gl.blendFuncSeparate(gl.SRC_ALPHA,gl.ONE,gl.ONE,gl.ONE);gl.depthFunc(gl.LEQUAL);gl.clearDepth(1);
  let models=[],index=0,requested=0,transition=null,angle=-.3,targetAngle=angle;
  let frame=0,last=0,visible=false,fieldVisible=false,drag=null,frameCount=0,uiAnimations=[],effectClock=0,effectFlowClock=0,sceneClock=0;
  const userPaused=false;
  const introduction={started:false,complete:false,age:0,duration:2600,playCount:0};
  let rotationFrames=0,frameInterval=16,hiddenAt=0;
  let ringProgress=0,ringTween=null;
  let anchor=[0,0],anchorDirty=true,dustOrigin=[0,0];
  let logicalResolution=[0,0],raster=[1,0],sceneAlpha=-1;
  const replay=stage.querySelector('.lore-replay'),effectState=stage.querySelector('.lore-effect-state');
  function camera(){return viewport.clientWidth<761?4200:3600}
  function fit(model,diameter){
    const desired=diameter*(viewport.clientWidth<761?Math.min(model.coverage,1.15):model.coverage);
    const distance=camera(),pitch=-Math.atan(300/distance),cp=Math.cos(pitch),sp=Math.sin(pitch),cos=Math.cos(-.3),sin=Math.sin(-.3),focal=viewport.clientHeight*.6516125;
    const extent=scale=>{
      let minX=Infinity,maxX=-Infinity,minY=Infinity,maxY=-Infinity;
      const count=model.coreCount||model.count;
      for(let i=0;i<count*3;i+=Math.max(3,Math.floor(count/900)*3)){
        const x=(model.positions[i]*cos+model.positions[i+2]*sin)*scale,y=model.positions[i+1]*scale-300,z=(-model.positions[i]*sin+model.positions[i+2]*cos)*scale-120-distance;
        const w=y*sp-z*cp;if(w<100)return Infinity;
        const px=x*focal/w,py=(y*cp+z*sp)*focal/w;
        minX=Math.min(minX,px);maxX=Math.max(maxX,px);minY=Math.min(minY,py);maxY=Math.max(maxY,py);
      }
      return Math.max(maxX-minX,maxY-minY);
    };
    let low=.01,high=4;for(let i=0;i<17;i++){const middle=(low+high)/2;if(extent(middle)>desired)high=middle;else low=middle}
    model.scale=(low+high)/2;
  }
  function size(){
    const width=viewport.clientWidth,height=viewport.clientHeight;if(!width||!height)return false;
    const area=canvas.getBoundingClientRect(),view=viewport.getBoundingClientRect();if(!area.width||!area.height)return false;
    const ratio=Math.min(devicePixelRatio||1,2,maxSurfaceSize/area.width,maxSurfaceSize/area.height),w=Math.round(area.width*ratio),h=Math.round(area.height*ratio);
    logicalResolution=[Math.round(width*ratio),Math.round(height*ratio)];
    raster=[logicalResolution[1]/h,1-(2*Math.round((view.top-area.top)*ratio)+logicalResolution[1])/h];
    const alpha=Number(getComputedStyle(scene).opacity);if(alpha!==sceneAlpha){sceneAlpha=alpha;canvas.style.opacity=String(alpha);dustCanvas.style.opacity=String(alpha)}
    if(canvas.width!==w||canvas.height!==h){
      canvas.width=w;canvas.height=h;gl.viewport(0,0,w,h);anchorDirty=true;
      gl.bindTexture(gl.TEXTURE_2D,texture);gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,w,h,0,gl.RGBA,targetType,null);
      gl.bindFramebuffer(gl.FRAMEBUFFER,target);gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.TEXTURE_2D,texture,0);
      gl.bindRenderbuffer(gl.RENDERBUFFER,depth);gl.renderbufferStorage(gl.RENDERBUFFER,gl.DEPTH_COMPONENT16,w,h);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER,gl.DEPTH_ATTACHMENT,gl.RENDERBUFFER,depth);
      if(gl.checkFramebufferStatus(gl.FRAMEBUFFER)!==gl.FRAMEBUFFER_COMPLETE){targetType=gl.UNSIGNED_BYTE;gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,w,h,0,gl.RGBA,targetType,null)}
      gl.bindFramebuffer(gl.FRAMEBUFFER,null);
    }
    if(anchorDirty){
      const ring=reticle.getBoundingClientRect();
      anchor=[((ring.left+ring.width/2-view.left)/view.width)*2-1,1-((ring.top+ring.height/2-view.top)/view.height)*2];anchorDirty=false;
      dust.resize(area.width,area.height,ratio);
      models.forEach(model=>{if(model.effect)model.scale=models[0].scale*models[0].unit/model.unit;else fit(model,ring.width)});
    }
    dustOrigin=[view.left-area.left+(anchor[0]+1)*width/2,view.top-area.top+(1-anchor[1])*height/2];
    return true;
  }
  function scans(age,entering,model,building=false){
    return [0,1,2].map(layer=>{
      const delay=building?layer*480:entering?2000*Math.log(layer+1):0,duration=building?1700-layer*160:entering?3000/(layer+1):2000;
      const bottom=building?model.scanMin:-1150,top=building?model.scanMax:1150;
      return bottom+(top-bottom)*ease((age-delay)/duration);
    });
  }
  function attributes(p,position,traits,normal,kind,fracture){
    gl.bindBuffer(gl.ARRAY_BUFFER,position);gl.enableVertexAttribArray(p.position);gl.vertexAttribPointer(p.position,3,gl.FLOAT,false,0,0);
    gl.bindBuffer(gl.ARRAY_BUFFER,traits);gl.enableVertexAttribArray(p.traits);gl.vertexAttribPointer(p.traits,4,gl.FLOAT,false,0,0);
    if(p.normal>=0){gl.bindBuffer(gl.ARRAY_BUFFER,normal);gl.enableVertexAttribArray(p.normal);gl.vertexAttribPointer(p.normal,3,gl.FLOAT,false,0,0)}
    if(p.kind>=0){gl.bindBuffer(gl.ARRAY_BUFFER,kind);gl.enableVertexAttribArray(p.kind);gl.vertexAttribPointer(p.kind,1,gl.FLOAT,false,0,0)}
    if(p.fracture>=0){gl.bindBuffer(gl.ARRAY_BUFFER,fracture);gl.enableVertexAttribArray(p.fracture);gl.vertexAttribPointer(p.fracture,4,gl.FLOAT,false,0,0)}
  }
  function uniforms(p,model,mode,scan,opacity=1,reform=0){
    const u=p.uniforms,distance=camera();
    gl.uniform2fv(u.resolution,logicalResolution);gl.uniform2fv(u.raster,raster);gl.uniform1f(u.angle,angle);
    gl.uniform1f(u.scale,model.scale);gl.uniform3fv(u.offset,model.offset);
    gl.uniform1f(u.camera,distance);gl.uniform2fv(u.anchor,anchor);
    gl.uniform3fv(u.scan,scan);gl.uniform1f(u.mode,mode);
    gl.uniform1f(u.density,logicalResolution[1]/1080);gl.uniform1f(u.pixelRatio,logicalResolution[0]/viewport.clientWidth);gl.uniform1f(u.fade,distance/2000);
    gl.uniform1f(u.time,transition?transition.age/1000:!introduction.complete?introduction.age/1000:0);
    const clock=reduced()?AFTERMATH:effectClock/1000;
    gl.uniform1f(u.effect,model.effect?1:0);gl.uniform1f(u.clock,clock);
    gl.uniform1f(u.opacity,opacity);gl.uniform1f(u.reform,reform);gl.uniform1f(u.planet,model.coreCount?1:0);
    gl.uniform1f(u.flow,reduced()?AFTERMATH:effectFlowClock/1000);
  }
  function actor(model,mode,scan,opacity=1,reform=0){
    gl.useProgram(dots.handle);uniforms(dots,model,mode,scan,opacity,reform);attributes(dots,model.position,model.traits,model.normal,model.kind,model.fracture);
    // Only solid particle nuclei participate in occlusion. The sparse outer
    // feathers still reveal depth, while hidden cores cannot bleach the front.
    if(!model.effect||model.coreCount){
      gl.enable(gl.DEPTH_TEST);gl.depthMask(true);gl.colorMask(false,false,false,false);gl.uniform1f(dots.uniforms.depthPass,1);
      gl.drawArrays(gl.POINTS,0,model.count);gl.colorMask(true,true,true,true);
    }else gl.disable(gl.DEPTH_TEST);
    gl.depthMask(false);gl.uniform1f(dots.uniforms.depthPass,0);gl.drawArrays(gl.POINTS,0,model.count);
    if(mode>0){gl.useProgram(rays.handle);uniforms(rays,model,mode,scan);attributes(rays,model.rayPosition,model.rayTraits);gl.drawArrays(gl.LINES,0,model.rayCount)}
  }
  function paint(){
    if(!models.length||!size())return;
    gl.bindFramebuffer(gl.FRAMEBUFFER,target);gl.enable(gl.BLEND);
    gl.depthMask(true);gl.clearColor(0,0,0,0);gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);
    let dustOpacity=index===1?1:0;
    if(transition){
      const progress=ease(transition.age/transition.duration);
      if(transition.kind==='reform'){actor(models[1],0,[1150,1150,1150],1,progress);dustOpacity=1-progress}
      else if(transition.kind==='fade'){
        actor(models[transition.from],0,[1150,1150,1150],1-progress);
        gl.depthMask(true);gl.clear(gl.DEPTH_BUFFER_BIT);
        actor(models[transition.to],0,[1150,1150,1150],progress);
        dustOpacity=transition.from===1?1-progress:transition.to===1?progress:0;
      }else if(transition.kind==='build'){
        actor(models[transition.from],0,[1150,1150,1150],1-ease(transition.age/850));
        gl.depthMask(true);gl.clear(gl.DEPTH_BUFFER_BIT);
        actor(models[transition.to],1,scans(transition.age,true,models[transition.to],true));
        dustOpacity=transition.from===1?1-ease(transition.age/1100):0;
      }else{actor(models[transition.from],-1,scans(transition.age,false));actor(models[transition.to],1,scans(transition.age,true))}
    }
    else if(introduction.started){
      if(index===0&&!introduction.complete)actor(models[0],1,scans(introduction.age,true,models[0],true));
      else actor(models[index],0,[1150,1150,1150]);
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER,null);gl.disable(gl.BLEND);gl.disable(gl.DEPTH_TEST);gl.useProgram(composite.handle);
    gl.bindBuffer(gl.ARRAY_BUFFER,quad);gl.enableVertexAttribArray(composite.position);gl.vertexAttribPointer(composite.position,2,gl.FLOAT,false,0,0);
    gl.activeTexture(gl.TEXTURE0);gl.bindTexture(gl.TEXTURE_2D,texture);gl.uniform1i(composite.uniforms.cloud,0);gl.drawArrays(gl.TRIANGLE_STRIP,0,4);
    rotor.style.transform=`rotate(${angle}rad)`;
    reticle.style.opacity=String(ringProgress);reticle.style.visibility=ringProgress<.001&&!ringTween?'hidden':'visible';
    reveal.style.transform=`scale(${.84+.16*ringProgress})`;
    const sweep=ringProgress*360,feather=Math.min(10,sweep,360-sweep);
    reveal.style.maskImage=ringProgress>.999?'none':`conic-gradient(from -90deg,#000 ${Math.max(0,sweep-feather)}deg,transparent ${sweep}deg)`;
    dust.paint({origin:dustOrigin,age:reduced()?AFTERMATH:effectClock/1000,time:sceneClock/1000,opacity:dustOpacity,reduced:reduced()});
    if(models[requested]?.effect){
      const time=reduced()?AFTERMATH:effectClock/1000;
      const label=time<1.6?'Surface · Annihilation':time<RING_BIRTH?'Fracture · Fragmentation':'Orbital Ring · Dust';
      if(effectState.textContent!==label)effectState.textContent=label;
    }
    frameCount++;
    updateNavigation();
  }
  function metadata(selected,animate=true){
    const model=models[selected];stage.dataset.loreIndex=String(selected);canvas.setAttribute('aria-label',model.label);
    stage.querySelector('.lore-codename').textContent=model.code;stage.querySelector('.lore-name').textContent=model.name;
    stage.querySelector('.lore-detail-heading small').textContent=model.subtitle||'DEUTERIUM IX';
    replay.hidden=!model.effect;effectState.hidden=!model.effect;
    stage.querySelector('.lore-counter').textContent=`${selected+1} / ${models.length}`;stage.querySelector('.lore-description').textContent=model.description;
    stage.querySelectorAll('[data-lore-index]').forEach(button=>button.setAttribute('aria-pressed',String(Number(button.dataset.loreIndex)===selected)));
    uiAnimations.forEach(animation=>animation.cancel());uiAnimations=[];
    if(animate&&!reduced()&&!userPaused)for(const element of stage.querySelectorAll('.lore-detail-heading,.lore-name,.lore-description')){
      uiAnimations.push(element.animate([{opacity:0,transform:'translateY(8px)'},{opacity:1,transform:'translateY(0)'}],{duration:440,delay:130,easing:'cubic-bezier(.22,.61,.36,1)',fill:'backwards'}));
    }
  }
  function setRing(selected){
    const target=selected>=2?1:0;
    if(reduced()){ringProgress=target;ringTween=null;return}
    if(Math.abs(ringProgress-target)<.001){ringProgress=target;ringTween=null;return}
    ringTween={from:ringProgress,to:target,age:0,duration:820};
  }
  function navigationLocked(){return !models.length||!introduction.complete||!!transition||!!ringTween||(!reduced()&&index===1&&effectClock<AFTERMATH*1000)}
  function updateNavigation(){
    const locked=navigationLocked();
    // The guard blocks actions without changing their appearance or cursor.
    // aria-disabled communicates the lock; native disabled is deliberately not
    // used, so the original hover and focus treatment remain available.
    for(const button of [...controls,replay]){
      if(button.disabled)button.disabled=false;
      if(button.getAttribute('aria-disabled')!==String(locked))button.setAttribute('aria-disabled',String(locked));
    }
    const value=locked?'busy':'ready';
    if(stage.dataset.loreNavigation!==value){stage.dataset.loreNavigation=value;stage.querySelector('.lore-selector').setAttribute('aria-busy',String(locked))}
  }
  function finish(){
    if(transition)index=transition.to;transition=null;stage.dataset.loreSwitching='false';
  }
  function rotationSpeed(modelIndex){
    const settled=modelIndex===1?ease((effectClock/1000-RING_BIRTH)/(AFTERMATH-RING_BIRTH)):0;
    return (models[modelIndex].rotationSpeed||1)*(1-.15*settled);
  }
  function startIntroduction(){
    if(introduction.started||!models.length||!visible||!isActive()||stage.dataset.loreInterfaceReady!=='true'||!stage.loreInterfaceComplete?.())return;
    introduction.started=true;introduction.playCount++;
    if(reduced()){introduction.age=introduction.duration;introduction.complete=true;paint()}
    stage.dataset.loreIntroduction=introduction.complete?'complete':'building';updateNavigation();
  }
  function advance(time){
    frame=0;if(!introduction.started||document.hidden){last=0;return}
    const delta=last?Math.min(60,time-last):16;last=time;
    frameInterval+=(delta-frameInterval)*.025;
    if(!reduced()&&!userPaused){
      rotationFrames++;
      if(!introduction.complete){introduction.age=Math.min(introduction.duration,introduction.age+delta);if(introduction.age>=introduction.duration){introduction.complete=true;stage.dataset.loreIntroduction='complete'}}
      const age=transition?transition.age:0;
      const burst=transition?.kind==='build'?1+1.5*Math.sin(Math.PI*clamp(age/transition.duration)):transition?.kind!=='scan'?1:age<400?1+19*ease(age/400):age<1200?20:age<2000?20-19*ease((age-1200)/800):1;
      const progress=transition?ease(age/transition.duration):0;
      const rotation=transition?rotationSpeed(transition.from)*(1-progress)+rotationSpeed(transition.to)*progress:rotationSpeed(index);
      if(!drag)targetAngle+=ORBIT_STEP*burst*rotation;
      angle+=(targetAngle-angle)*ORBIT_EASE;
      sceneClock+=delta;
      if(index===1&&!transition){effectClock=Math.min(AFTERMATH*1000,effectClock+delta);effectFlowClock+=delta}
      if(transition){transition.age+=delta;if(transition.age>=transition.duration)finish()}
    }
    if(ringTween&&!reduced()){
      ringTween.age+=delta;ringProgress=ringTween.from+(ringTween.to-ringTween.from)*ease(ringTween.age/ringTween.duration);
      if(ringTween.age>=ringTween.duration){ringProgress=ringTween.to;ringTween=null}
    }
    if((visible||fieldVisible)&&isActive())paint();else updateNavigation();sync();
  }
  function sync(){
    startIntroduction();
    const active=introduction.started&&!document.hidden&&models.length;
    const moving=active&&!reduced()&&(!userPaused||ringTween);
    stage.dataset.loreMotion=moving?'playing':'paused';
    if(moving&&!frame)frame=requestAnimationFrame(advance);
    if(!moving&&frame){cancelAnimationFrame(frame);frame=0;last=0}
  }
  function draw(){paint();sync()}
  function select(selected){
    // Reject busy input before mutating the request, ring, or effect clocks.
    // No pending target is kept for clicks, keys, or programmatic requests.
    if(navigationLocked())return false;
    selected=(selected+models.length)%models.length;
    if(index===selected)return false;
    requested=selected;
    setRing(selected);
    if(models[selected].effect){
      if(index>=2){effectClock=AFTERMATH*1000;effectFlowClock=Math.max(effectFlowClock,effectClock)}
      else{effectClock=0;effectFlowClock=0}
    }
    if(reduced()||userPaused){transition=null;index=selected;if(index===1){effectClock=AFTERMATH*1000;effectFlowClock=effectClock}metadata(selected,false);stage.dataset.loreSwitching='false';draw();return true}
    // Future and Voidburst are one visual story. Start the catastrophe on the
    // same planet, rather than scanning a second unrelated model over it.
    if(index===0&&selected===1){index=selected;metadata(selected);stage.dataset.loreSwitching='false';draw();return true}
    const kind=index===1&&selected===2?'build':index===1&&selected===0?'reform':index<2||selected<2?'fade':'scan';
    transition={from:index,to:selected,age:0,kind,duration:kind==='build'?2500:kind==='scan'?3200:1100};metadata(selected);stage.dataset.loreSwitching='true';draw();return true;
  }
  stage.querySelector('.lore-previous').addEventListener('click',()=>select(requested-1));
  stage.querySelector('.lore-next').addEventListener('click',()=>select(requested+1));
  stage.querySelectorAll('[data-lore-index]').forEach(button=>button.addEventListener('click',()=>select(Number(button.dataset.loreIndex))));
  stage.querySelector('.lore-detail').addEventListener('keydown',event=>{
    if(!['ArrowLeft','ArrowRight','Home','End'].includes(event.key))return;
    event.preventDefault();select(event.key==='Home'?0:event.key==='End'?models.length-1:requested+(event.key==='ArrowRight'?1:-1));
  });
  replay.addEventListener('click',()=>{
    if(navigationLocked()||index!==1)return;
    effectClock=0;effectFlowClock=0;draw();
  });
  viewport.addEventListener('pointerdown',event=>{
    if(event.button>0||!models.length||drag)return;
    targetAngle=angle;drag={id:event.pointerId,x:event.clientX,y:event.clientY,angle,horizontal:false};
    viewport.setPointerCapture(event.pointerId);viewport.classList.add('dragging');
  });
  viewport.addEventListener('pointermove',event=>{
    if(!drag||event.pointerId!==drag.id)return;const x=event.clientX-drag.x,y=event.clientY-drag.y;
    if(!drag.horizontal){if(Math.abs(y)>Math.abs(x)&&Math.abs(y)>7){release();return}if(Math.abs(x)<7)return;drag.horizontal=true}
    if(event.cancelable)event.preventDefault();targetAngle=drag.angle+x*DRAG_STEP;
    if(userPaused||reduced())angle=targetAngle;paint();
  });
  const release=()=>{
    const id=drag?.id;drag=null;viewport.classList.remove('dragging');
    if(id!==undefined&&viewport.hasPointerCapture(id))viewport.releasePointerCapture(id);
    last=0;
  };
  viewport.addEventListener('pointerup',release);viewport.addEventListener('pointercancel',release);viewport.addEventListener('lostpointercapture',release);
  window.addEventListener('blur',release);
  new IntersectionObserver(entries=>{visible=entries[0].isIntersecting&&entries[0].intersectionRatio>.001;draw()},{threshold:[0,.001,.01]}).observe(viewport);
  new IntersectionObserver(entries=>{fieldVisible=entries[0].isIntersecting;draw()}).observe(field);
  const resize=new ResizeObserver(()=>{anchorDirty=true;draw()});resize.observe(viewport);resize.observe(reticle);resize.observe(field);
  new MutationObserver(sync).observe(document.documentElement,{attributes:true,attributeFilter:['class','data-page','data-routing','data-menu-state']});
  document.addEventListener('visibilitychange',()=>{
    if(document.hidden)hiddenAt=performance.now();
    else if(hiddenAt&&introduction.started&&!reduced()&&!userPaused){
      const elapsed=performance.now()-hiddenAt,turn=ORBIT_STEP*rotationSpeed(index)*elapsed/Math.max(4,frameInterval);
      targetAngle+=turn;angle+=turn;sceneClock+=elapsed;
      if(!introduction.complete){introduction.age=Math.min(introduction.duration,introduction.age+elapsed);introduction.complete=introduction.age>=introduction.duration;if(introduction.complete)stage.dataset.loreIntroduction='complete'}
      if(index===1&&!transition){effectClock=Math.min(AFTERMATH*1000,effectClock+elapsed);effectFlowClock+=elapsed}
      if(transition){transition.age+=elapsed;if(transition.age>=transition.duration)finish()}
      if(ringTween){ringProgress=ringTween.to;ringTween=null}
    }
    if(!document.hidden)hiddenAt=0;last=0;draw();
  });
  const preference=matchMedia('(prefers-reduced-motion: reduce)');preference.addEventListener('change',()=>{
    if(reduced()&&introduction.started){introduction.age=introduction.duration;introduction.complete=true;stage.dataset.loreIntroduction='complete'}
    if(reduced()){targetAngle=angle;ringProgress=requested>=2?1:0;ringTween=null}
    if(reduced()&&transition){index=requested;transition=null;metadata(index,false);stage.dataset.loreSwitching='false'}
    if(reduced()&&index===1){effectClock=AFTERMATH*1000;effectFlowClock=effectClock}draw();
  });
  const planet=planetPoints();
  const planetScene=voidPoints(planet);
  Promise.all([Promise.resolve(planetScene),Promise.resolve(planetScene),binaryModel('eos-helena'),binaryModel('cataclysm-ignis'),binaryModel('cataclysm-leviathan')]).then(data=>{
    models=data.map((points,i)=>prepare(gl,points,descriptions[i],i));stage.dataset.pointState='ready';stage.dataset.loreSwitching='false';status.hidden=true;
    anchorDirty=true;metadata(0,false);draw();
  }).catch(error=>{stage.dataset.pointState='error';status.textContent='Point-cloud loading failed';console.error(error)});
  const controller={draw,select,freeze(){uiAnimations.forEach(animation=>animation.cancel());uiAnimations=[];paint()},getState(){const reveal=clamp((Math.min(effectClock/1000,AFTERMATH)-RING_BIRTH)/(RING_READY-RING_BIRTH));return {interfaceReady:stage.dataset.loreInterfaceReady==='true',introduction:{...introduction},rotationFrames,visible,rotating:introduction.started&&!userPaused&&!reduced()&&!document.hidden,index,requested,canSwitch:!navigationLocked(),angle,targetAngle,ringAngle:angle,ringProgress,ringTween:!!ringTween,orbitStep:ORBIT_STEP,dragStep:DRAG_STEP,orbitEase:ORBIT_EASE,anchor:[...anchor],dragging:!!drag,frameCount,effectClock,effectFlowClock,sceneClock,stellarRingReveal:reveal*reveal*(3-2*reveal),effectPhase:effectState.textContent,transition:transition?{...transition}:null,models:models.map(model=>({key:model.key,count:model.count,coreCount:model.coreCount,bounds:model.bounds,scale:model.scale,coverage:model.coverage,rotationSpeed:model.rotationSpeed||1})),renderer:'webgl',quality:targetType===gl.UNSIGNED_BYTE?'tone-mapped':'hdr-tone-mapped',active:visible&&isActive(),paused:userPaused||reduced()}}};
  stage.lorePointcloud=controller;return controller;
}
