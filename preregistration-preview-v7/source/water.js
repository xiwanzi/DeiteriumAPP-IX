// The water under the selected outfit reflects the frame just drawn by the
// actual character renderer. Colour and depth-of-field come from the first
// exposure of the canal dolly. No scene advances while the scroll is parked.
const waterVS=`#version 300 es
out vec2 screen;
void main(){
  vec2 s=vec2(gl_VertexID==1?2.:0.,gl_VertexID==2?2.:0.);
  gl_Position=vec4(s*2.-1.,0.,1.);
  screen=vec2(s.x,1.-s.y);
}`;
const waterFS=`#version 300 es
precision highp float;
in vec2 screen;
out vec4 pixel;
uniform sampler2D canal;
uniform sampler2D reflection;
uniform vec4 dock;   // Feet and the projected width/height of the model canvas
uniform vec4 lens;   // Origin and size of the current dolly gate
uniform vec4 iris;   // Scroll, aspect, foot height on canvas, reflection gain
float rand(vec2 x){
  vec3 p=fract(x.xyx*vec3(.1031,.11369,.13787));
  p+=dot(p,p.yzx+19.19);
  return fract((p.x+p.y)*p.z);
}
float noise2(vec2 q){
  vec2 i=floor(q);
  vec2 f=fract(q); f=f*f*(3.-2.*f);
  return mix(mix(rand(i),rand(i+vec2(1,0)),f.x),mix(rand(i+vec2(0,1)),rand(i+1.),f.x),f.y);
}
void main(){
  float p=iris.x;
  float open=smoothstep(.19,.729,p);
  float focus=smoothstep(.53,.845,p);
  float surface=1.-smoothstep(.54,.83,p);
  vec2 aspect=vec2(iris.y,1.);
  vec2 d=(screen-dock.xy)*aspect;
  float waterline=d.y+.142+.38*smoothstep(.26,.71,p);
  float wet=smoothstep(-.172,.108,waterline);
  float perspective=max(.04,waterline+.416);
  vec2 pos=vec2(d.x/(.88+perspective*.37),2.-1./perspective);
  vec2 r0=pos*vec2(8.,46.);
  vec2 r1=pos*vec2(35.,237.);
  float wave=noise2(r0+vec2(p*2.5,p*.65));
  float detail=noise2(r1+vec2(-p*4.,p*2.));
  float r=length(vec2(d.x,d.y*2.74));
  float rings=0.;
  for(int i=0;i<3;i++){
    float dr=r-1.149*(p-.12-float(i)*.073)+.014*(wave-.5);
    dr*=1.+.074*sin(float(i)+1.1);
    rings+=cos(82.*dr)*exp(-abs(dr)*23.);
  }
  rings*=1.-.77*smoothstep(.31,.59,p);
  float slope=wave-.5+(detail-.5)*.78+rings*.49;
  vec2 ripple=vec2(.014*slope+.003*(detail-.5),slope*.023)*wet*surface;
  vec2 image=(screen-lens.xy)/lens.zw;
  // Rack from a view of the surface and its reflections to the float.
  vec2 under=vec2(.205+pos.x*.215,.864+.098*pos.y);
  under.x=abs(fract(under.x*.5)*2.-1.)*.296+.033;
  under.y=clamp(under.y,.724,.966);
  vec3 bed=textureLod(canal,under+ripple,2.42).rgb;
  vec3 hearth=textureLod(canal,vec2(.238+screen.x*.69,screen.y*.4)+.023*pos,5.53).rgb;
  vec3 dusk=mix(vec3(.029,.066,.107),hearth*.73+.028,open);
  vec3 lake=mix(vec3(.042,.14,.208),bed*.81+vec3(.044,.092,.078),open);
  vec3 c=mix(dusk,lake,wet);
  vec2 uv=vec2(.5,iris.z)+(vec2(d.x/iris.y,-d.y)+ripple*vec2(1.14,-1.04))/dock.zw;
  float mask=smoothstep(-.013,.029,d.y)*(1.-smoothstep(.44,.81,d.y))*iris.w;
  vec4 mirror=texture(reflection,clamp(uv,.001,.999));
  float sheen=clamp(.05+.28*open+1.78*(.457-detail)+.36*rings,0.,1.);
  c=mix(c,mirror.rgb*vec3(.68,.88,.94)+c*.119,mirror.a*mask*(.64+.157*sheen));
  float streak=exp(-abs(d.x+.225-.26*p)*3.27);
  c+=vec3(1.,.93,.74)*wet*(.048*slope+.054*rings+.401*smoothstep(.57,.93,slope)*streak)*(.55+.45*open);
  c*=1.-.24*exp(-abs(d.y)*35.-abs(d.x)*11.);
  vec3 shot=textureLod(canal,image+ripple,6.8*(1.-focus)).rgb;
  float pull=smoothstep(.536,.813,p);
  c=mix(c,shot,pull);
  c+=vec3(1.,.89,.72)*.25*exp(-abs(screen.y+.38*screen.x-1.37+1.44*(p-.28))*7.)*open*surface;
  pixel=vec4(c,1.);
}`;
const surfacePlane=document.createElement('canvas');
surfacePlane.className='canalReflection';
surfacePlane.setAttribute('aria-hidden','true');
cast.insertBefore(surfacePlane,$('.column',cast));
let waterPass,waterPending=false,waterBroken=false;
async function prepareWater(){
  if(waterPass||waterBroken||waterPending||reduce.matches||!cast.classList.contains('inStudio'))return;
  waterPending=true;
  try{
    const plate=new Image();
    plate.src=img('bobber');
    await plate.decode();
    const gl=surfacePlane.getContext('webgl2',{alpha:false,depth:false,antialias:false,powerPreference:'low-power'});
    if(!gl)throw Error('No water context');
    const prog=gl.createProgram(),ext=gl.getExtension('KHR_parallel_shader_compile');
    for(const [kind,s] of [[gl.VERTEX_SHADER,waterVS],[gl.FRAGMENT_SHADER,waterFS]]){
      const shader=gl.createShader(kind);
      gl.shaderSource(shader,s);gl.compileShader(shader);
      gl.attachShader(prog,shader);gl.deleteShader(shader);
    }
    gl.linkProgram(prog);
    if(ext){
      gl.flush();
      while(gl.getProgramParameter(prog,ext.COMPLETION_STATUS_KHR)===false){
        if(gl.isContextLost())throw Error('Water context lost');
        await new Promise(requestAnimationFrame);
      }
    }
    if(!gl.getProgramParameter(prog,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(prog));
    gl.useProgram(prog);
    const loc=name=>gl.getUniformLocation(prog,name);
    const T=gl.TEXTURE_2D;
    function sampler(i,source,levels){
      gl.activeTexture(gl.TEXTURE0+i);
      gl.bindTexture(T,gl.createTexture());
      for(const k of [gl.TEXTURE_WRAP_S,gl.TEXTURE_WRAP_T])gl.texParameteri(T,k,gl.CLAMP_TO_EDGE);
      gl.texParameteri(T,gl.TEXTURE_MIN_FILTER,levels?gl.LINEAR_MIPMAP_LINEAR:gl.LINEAR);
      gl.texParameteri(T,gl.TEXTURE_MAG_FILTER,gl.LINEAR);
      gl.texImage2D(T,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,source);
      if(levels)gl.generateMipmap(T);
    }
    sampler(0,plate,true);
    sampler(1,new ImageData(1,1),false);
    gl.uniform1i(loc('canal'),0);
    gl.uniform1i(loc('reflection'),1);
    const dock=loc('dock'),lens=loc('lens'),iris=loc('iris');
    let actor='',lastSample=0,state=null;
    function render(){
      if(!state||gl.isContextLost())return;
      const {p,w,h,x,y,fw,fh,foot,left,top,wide,tall}=state;
      const ratio=Math.min(1.33,devicePixelRatio||1,1728/Math.max(w,h));
      const width=Math.max(1,Math.round(w*ratio)),height=Math.max(1,Math.round(h*ratio));
      if(surfacePlane.width!==width||surfacePlane.height!==height){
        surfacePlane.width=width;surfacePlane.height=height;
        gl.viewport(0,0,width,height);
      }
      gl.uniform4f(dock,x/w,y/h,fw/w,fh/h);
      gl.uniform4f(lens,left/w,top/h,wide/w,tall/h);
      gl.uniform4f(iris,p,w/h,foot,actor&&actor===rigState.loaded?1:0);
      gl.drawArrays(gl.TRIANGLES,0,3);
    }
    waterPass={
      set(info){state=info;if(info)render()},
      reflect(t){
        if(!state||state.p<.064||state.p>.706||!rigState.loaded||rigState.full||gl.isContextLost())return;
        if(actor===rigState.loaded&&t-lastSample<100)return;
        lastSample=t;
        try{
          gl.texImage2D(T,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,figure);
          actor=rigState.loaded;
          render();
        }catch{actor=''}
      }
    };
    cuts.lastShore=null;requestPaint();
  }catch(error){
    waterBroken=true;
    if(location.search.includes('inspect'))console.warn('River',error.message);
  }finally{waterPending=false}
}
surfacePlane.addEventListener('webglcontextlost',e=>{
  e.preventDefault();waterPass=null;waterBroken=true;cuts.lastShore=null;requestPaint();
});
surfacePlane.addEventListener('webglcontextrestored',()=>{waterBroken=false;prepareWater()});
new IntersectionObserver(([entry])=>{if(entry.isIntersecting)prepareWater()},{rootMargin:'0px 0px 100% 0px'}).observe(castPage);
