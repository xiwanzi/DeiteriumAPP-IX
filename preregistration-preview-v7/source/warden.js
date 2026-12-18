// Main shaft viewer. The packed vertices are exported from the same Blender
// scene as the film. Nothing is fetched unless a player opens the dossier.
let wardenGeometry;
function unpackWarden(){
  if(wardenGeometry)return wardenGeometry;
  wardenGeometry=new Promise((resolve,reject)=>{
    const script=document.createElement('script');
    script.src='assets/warden-model.js';
    script.onerror=()=>reject(new Error('Model unavailable'));
    script.onload=async()=>{
      try{
        const {swatches,mesh}=window.IXWarden;
        const data=Uint8Array.from(atob(mesh),v=>v.charCodeAt(0));
        const stream=new Blob([data]).stream().pipeThrough(new DecompressionStream('gzip'));
        const bytes=await new Response(stream).arrayBuffer();
        if(bytes.byteLength%24!==0||!bytes.byteLength)throw new Error('Model incomplete');
        resolve({bytes,swatches});
      }catch(e){reject(e)}
      finally{delete window.IXWarden;script.remove()}
    };
    document.head.appendChild(script);
  });
  return wardenGeometry;
}
const wardenProjection=`
  // Transform from the model into a turntable camera looking along -Z.
  uniform vec4 shot;  // rotation, elevation, distance, focal length
  uniform vec2 size;
  uniform vec2 focus;
  uniform float time;
  uniform float scan;
  mat2 turn(float a){float c=cos(a),s=sin(a);return mat2(c,s,-s,c);}
  vec3 toView(vec3 v){
    v.yz-=focus;
    v.xz=turn(shot.x)*v.xz;
    v.yz=turn(shot.y)*v.yz;
    v.z-=shot.z;
    return v;
  }
  vec3 fromView(vec3 v){
    v.yz=turn(-shot.y)*v.yz;
    v.xz=turn(-shot.x)*v.xz;
    return v;
  }
`;
const wardenVS=`#version 300 es
precision highp float;
layout(location=0) in vec3 vertex;
layout(location=1) in vec2 indices;
uniform vec4 palette[24];
out vec3 xyz;
out vec3 localPoint;
out vec3 bary;
out float visibility;
flat out vec4 paint;
`+wardenProjection+`
void main(){
  int packedId=int(indices.y+.1);
  int bone=packedId&7;
  int edge=(packedId>>3)&7;
  int slot=int(indices.x+.1);
  float occlusion=float((slot>>5)+8*(packedId>>6))/31.;
  visibility=1.-smoothstep(.01,.88,occlusion)*.725;
  int corner=gl_VertexID%3;
  bary=vec3(float((edge&1)==0||corner==0),float((edge&2)==0||corner==1),float((edge&4)==0||corner==2));
  paint=palette[slot&31];
  xyz=localPoint=vertex/2048.;
  if(bone>0){
    if(bone==3)xyz.xy=turn(time*.215)*xyz.xy;
    if(bone==2)xyz.xy=turn(-time*.447)*xyz.xy;
    if(bone==4)xyz.z+=sin(time*2.7)*.062;
    xyz.xy=turn(.048*sin(time*.83))*xyz.xy;
    xyz.xz=turn(.08*cos(time*.61))*xyz.xz;
    xyz.yz=turn(.043*sin(time*.68)+.05)*xyz.yz;
    xyz.y+=.152*sin(time*1.23)+.08;
  }
  vec3 p=toView(xyz);
  gl_Position=vec4(p.xy*vec2(size.y/size.x,1.)*shot.w,-1.008*p.z-.74,-p.z);
}`;
const wardenFS=`#version 300 es
precision highp float;
in vec3 xyz;
in vec3 localPoint;
in vec3 bary;
in float visibility;
flat in vec4 paint;
out vec4 outColor;
`+wardenProjection+`
float noise(vec3 p){
  p=fract(p*.1031);
  p+=dot(p,p.yzx+33.33);
  return fract((p.x+p.y)*p.z);
}
vec3 lamp(vec3 N,vec3 E,vec3 L,vec3 tint,float rough){
  L=normalize(L);
  float d=max(0.,dot(L,N));
  vec3 H=normalize(E+L);
  float f=max(dot(N,H),0.);
  float power=pow(f,rough)*.74+pow(f,18.)*.19;
  return tint*(paint.rgb*d+power)*smoothstep(-.27,.17,dot(L,N));
}
void main(){
  vec3 n=normalize(cross(dFdx(xyz),dFdy(xyz)));
  vec3 eye=fromView(vec3(0,0,shot.z))+vec3(0,focus);
  vec3 v=normalize(eye-xyz);
  vec3 R=reflect(-v,n);
  float rim=pow(1.-abs(dot(n,v)),2.7);
  vec3 brush=floor(localPoint*vec3(49.,83.,55.));
  float wear=noise(brush)*.58+noise(floor(localPoint*12.))*.42;
  float polish=mix(42.,136.,wear);
  vec3 base=paint.rgb*vec3(.31,.35,.385)*(.6+max(n.y,.0)*.5);
  base+=lamp(n,v,vec3(-.53,.88,.58),vec3(.74,.89,1.06),polish);
  base+=lamp(n,v,vec3(1.01,.36,-.61),vec3(1.51,.57,.22),polish);
  base+=lamp(n,v,vec3(-.4,.21,-.921),vec3(.44,.94,1.32),polish*.73);
  base+=lamp(n,v,vec3(-.05,-.99,.234),vec3(.823,.254,.062),polish*.46);
  vec3 c=vec3(.2,.04,3.9)-xyz;
  float reactor=5.9/(1.1+dot(c,c));
  base+=lamp(n,v,c,vec3(1.,.215,.065),polish*.76)*reactor;
  base+=rim*mix(vec3(.125,.38,.52),vec3(.91,.228,.011),smoothstep(-4.,7.,xyz.x))*.79;
  base+=pow(max(0.,dot(R,normalize(vec3(-.3,1.,.13)))),9.)*vec3(.31,.42,.44);
  base*=visibility*mix(.876,1.119,wear)*mix(.629,1.,smoothstep(-7.,4.1,xyz.y));
  base=base/(.88+base*.49);
  float glow=paint.a>0.?.59+.41*min(1.,paint.a/30.):0.;
  if(paint.a>0.)base=paint.rgb*vec3(2.76,1.57,1.18)+vec3(.034,.013,.013)*paint.a;
  float sweep=abs(xyz.y+8.-mod(time*4.1,20.));
  float stripe=1.-smoothstep(.01,.116,sweep);
  vec3 d=bary/max(fwidth(bary),vec3(.00001));
  float edge=1.-smoothstep(.32,1.44,min(d.x,min(d.y,d.z)));
  vec3 holo=vec3(.069,.16,.203)*(.68+dot(n,vec3(-.21,.52,.62))*.53);
  holo+=vec3(.83,.914,1.01)*(rim*.36+edge*.62);
  holo*=.926+.074*cos(gl_FragCoord.y*2.098);
  holo+=vec3(.93,.84,.15)*(.81*glow+.32*stripe);
  float wipe=smoothstep(0.,.26,scan*1.34-(xyz.y+7.4)*.072);
  outColor=vec4(mix(base,holo,wipe),mix(glow,.067*edge+glow*.81+.21*stripe,wipe));
}`;
const skyQuad=`#version 300 es
precision highp float;
out vec2 uv;
void main(){
  vec2 p=vec2((gl_VertexID<<1)&2,gl_VertexID&2);
  uv=p;
  gl_Position=vec4(p*2.-1.,0.,1.);
}`;

const chamberFS=`#version 300 es
precision highp float;
in vec2 uv;
out vec4 outColor;
`+wardenProjection+`
float hash(vec2 p){
  vec3 m=fract(p.xyx*vec3(.1031,.1030,.0973));
  m+=dot(m,m.yzx+27.13);
  return fract((m.x+m.y)*m.z);
}
float ring(vec2 p,float radius){
  float r=length(p);
  return 1.-smoothstep(.012,.023+fwidth(r),abs(r-radius));
}
void main(){
  vec2 coord=(uv*2.-1.)*vec2(size.x/size.y,1.);
  vec3 dir=normalize(fromView(vec3(coord,-shot.w)));
  vec3 origin=fromView(vec3(0.,0.,shot.z))+vec3(0,focus);
  float l=exp(-1.69*dot(coord,coord));
  vec3 air=mix(vec3(.168,.231,.26),vec3(.092,.203,.248),scan);
  vec3 bg=vec3(.028,.043,.061)+air*l;
  float t=(-7.12-origin.y)/min(-.0001,dir.y);
  vec2 ground=(origin+t*dir).xz;
  vec2 g=abs(fract(ground*.5+.5)-.5)/max(fwidth(ground*.5),vec2(.0001));
  float line=1.-smoothstep(.16,.84,min(g.x,g.y));
  float d=length(ground);
  float a=atan(ground.y,ground.x);
  float inner=ring(ground,9.01)*(.42+.51*step(0.,sin(a*18.)));
  float radius=ring(ground,11.58)*.52+ring(ground,11.72)*.14;
  float ticks=step(.67,sin(a*129.))*step(11.05,d)*step(d,11.41);
  float edge=min(1.,inner+radius+.37*ticks);
  vec3 floorColor=vec3(.045,.065,.088)+vec3(.046,.061,.074)*smoothstep(3.,14.,d);
  floorColor+=vec3(.199,.32,.375)*line*(.27+scan*.42);
  floorColor+=mix(vec3(.81,.288,.055),vec3(.921,.861,.26),scan)*edge;
  floorColor+=mix(vec3(.53,.117,.027),vec3(.14,.33,.44),scan)*exp(-.019*dot(ground,ground));
  float spot=exp(-.46*abs(ground.x))*exp(-.076*abs(ground.y-3.3));
  floorColor+=mix(vec3(.77,.213,.049),vec3(.56,.54,.23),scan)*spot;
  float dark=0.;
  for(int j=0;j<3;j++){
    float i=float(j);
    vec2 foot=vec2(7.01+.93*i,5.8-i*4.5);
    vec2 fp=vec2(abs(ground.x),ground.y);
    vec2 nearFoot=fp-foot;
    float contact=dot(nearFoot,nearFoot);
    dark+=exp(-contact*1.91)*.72+exp(-contact*.231)*.28;
    vec2 across=(fp-foot*1.08)*vec2(.66,1.);
    dark+=exp(-dot(across,across)*.134)*.31;
  }
  floorColor*=max(.069,1.-dark);
  floorColor+=vec3(.64,.079,.014)*spot*hash(vec2(floor(ground.y*21.),floor(ground.x*2.1)))*.24*(1.-scan);
  float under=smoothstep(.01,.19,-dir.y)*(1.-smoothstep(18.,35.,d));
  bg=mix(bg,floorColor,under);
  float grain=hash(gl_FragCoord.xy);
  for(int j=0;j<2;j++){
    float i=float(j);
    vec2 v=coord*vec2(7.,8.1)*(1.+i*.55)-vec2(.12,.48+i*.41)*time;
    vec2 cell=floor(v);
    float r=hash(cell);
    vec2 dotPos=fract(v)-vec2(.28+r*.49,.53+sin(r*11.2)*.21);
    bg+=vec3(.994,.596,.236)*step(.83,r)*(.49+.4*sin(time*2.+r*49.))*(1.-smoothstep(.0,.023,length(dotPos)));
  }
  bg+=.018*(grain-.5);
  outColor=vec4(bg,under*(spot*.15+edge*.113));
}`;
const haloFS=`#version 300 es
precision highp float;
in vec2 uv;
uniform sampler2D image;
uniform vec2 px;
uniform float source;
out vec4 outColor;
vec3 sampleLight(vec2 p){
  vec4 q=texture(image,p);
  return q.rgb*mix(1.,q.a,source);
}
void main(){
  vec3 sum=sampleLight(uv)*.25;
  sum+=(sampleLight(uv+px)+sampleLight(uv-px)+sampleLight(uv+px*vec2(-1.,1.))+sampleLight(uv+px*vec2(1.,-1.)))*.1875;
  outColor=vec4(sum,1.);
}`;
const finishFS=`#version 300 es
precision highp float;
in vec2 uv;
uniform sampler2D image, smallHalo, largeHalo;
uniform vec2 size;
uniform float scan;
out vec4 outColor;
void main(){
  vec4 mainScene=texture(image,uv);
  vec3 bloom=texture(smallHalo,uv).rgb*.77+texture(largeHalo,uv).rgb*1.77;
  vec3 warm=mix(vec3(1.34,.487,.172),vec3(.96,1.,.72),scan);
  vec3 result=mainScene.rgb+bloom*warm;
  vec2 e=(uv-.5)*vec2(.94,1.43);
  result*=1.-smoothstep(.29,.859,length(e))*.38;
  outColor=vec4(result,1.);
}`;
function renderWarden(canvas,model,bind){
  const gl=canvas.getContext('webgl2',{alpha:false,antialias:false,depth:true,stencil:false,preserveDrawingBuffer:false});
  if(!gl)throw new Error('WebGL unavailable');
  const release=[];
  function program(a,b){
    const prog=gl.createProgram();
    release.push(()=>gl.deleteProgram(prog));
    for(const [type,src] of [[gl.VERTEX_SHADER,a],[gl.FRAGMENT_SHADER,b]]){
      const s=gl.createShader(type);
      gl.shaderSource(s,src);
      gl.compileShader(s);
      if(!gl.getShaderParameter(s,gl.COMPILE_STATUS))throw new Error(gl.getShaderInfoLog(s));
      gl.attachShader(prog,s);
      gl.deleteShader(s);
    }
    gl.linkProgram(prog);
    if(!gl.getProgramParameter(prog,gl.LINK_STATUS))throw new Error(gl.getProgramInfoLog(prog));
    gl.useProgram(prog);
    const loc={};
    for(const name of ['palette[0]','size','shot','focus','time','scan','px','source','image','smallHalo','largeHalo'])
      loc[name]=gl.getUniformLocation(prog,name);
    return {use:()=>gl.useProgram(prog),...loc};
  }
  const shadow=program(skyQuad,chamberFS),star=program(wardenVS,wardenFS);
  gl.uniform4fv(star['palette[0]'],model.swatches);
  const blur=program(skyQuad,haloFS),composite=program(skyQuad,finishFS);
  gl.uniform1i(composite.image,0);gl.uniform1i(composite.smallHalo,1);gl.uniform1i(composite.largeHalo,2);
  const input=gl.createVertexArray(),stream=gl.createBuffer();
  gl.bindVertexArray(input);
  gl.bindBuffer(gl.ARRAY_BUFFER,stream);
  gl.bufferData(gl.ARRAY_BUFFER,model.bytes,gl.STATIC_DRAW);
  gl.vertexAttribPointer(0,3,gl.SHORT,false,8,0);
  gl.vertexAttribPointer(1,2,gl.UNSIGNED_BYTE,false,8,6);
  gl.enableVertexAttribArray(0);gl.enableVertexAttribArray(1);
  gl.bindVertexArray(null);
  release.push(()=>{gl.deleteBuffer(stream);gl.deleteVertexArray(input)});
  function surface(depth=false){
    const tex=gl.createTexture(),fbo=gl.createFramebuffer(),z=depth?gl.createRenderbuffer():null;
    gl.bindTexture(gl.TEXTURE_2D,tex);
    for(const flag of [gl.TEXTURE_MIN_FILTER,gl.TEXTURE_MAG_FILTER])gl.texParameteri(gl.TEXTURE_2D,flag,gl.LINEAR);
    for(const flag of [gl.TEXTURE_WRAP_S,gl.TEXTURE_WRAP_T])gl.texParameteri(gl.TEXTURE_2D,flag,gl.CLAMP_TO_EDGE);
    gl.bindFramebuffer(gl.FRAMEBUFFER,fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.TEXTURE_2D,tex,0);
    let width,height;
    release.push(()=>{gl.deleteTexture(tex);gl.deleteFramebuffer(fbo);if(z)gl.deleteRenderbuffer(z)});
    return {
      size(w,h){
        width=Math.max(1,Math.round(w));height=Math.max(1,Math.round(h));
        gl.bindTexture(gl.TEXTURE_2D,tex);
        gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA8,width,height,0,gl.RGBA,gl.UNSIGNED_BYTE,null);
        gl.bindFramebuffer(gl.FRAMEBUFFER,fbo);
        if(z){
          gl.bindRenderbuffer(gl.RENDERBUFFER,z);
          gl.renderbufferStorage(gl.RENDERBUFFER,gl.DEPTH_COMPONENT24,width,height);
          gl.framebufferRenderbuffer(gl.FRAMEBUFFER,gl.DEPTH_ATTACHMENT,gl.RENDERBUFFER,z);
        }
        if(gl.checkFramebufferStatus(gl.FRAMEBUFFER)!==gl.FRAMEBUFFER_COMPLETE)throw new Error('Framebuffer unavailable');
      },
      bind(){gl.bindFramebuffer(gl.FRAMEBUFFER,fbo);gl.viewport(0,0,width,height)},
      read(slot=0){gl.activeTexture(gl.TEXTURE0+slot);gl.bindTexture(gl.TEXTURE_2D,tex)}
    };
  }
  const screen=surface(true),layers=[surface(),surface(),surface(),surface()];
  let w=0,h=0,stopped=false,raf=0;
  function reshape(){
    const cssWidth=canvas.clientWidth||640,cssHeight=canvas.clientHeight||480;
    const density=Math.min(2,Math.max(devicePixelRatio,1.34),Math.sqrt(1960000/(cssWidth*cssHeight)));
    w=canvas.width=Math.round(cssWidth*density);
    h=canvas.height=Math.round(cssHeight*density);
    screen.size(w,h);
    layers.forEach((l,i)=>l.size(w/(2<<i),h/(2<<i)));
  }

  const angles=[
    [.31,.159,30.76,2.62,-.71,0],
    [-.43,-.19,14.3,2.716,.15,1.93],
    [-.9,1.03,27.2,2.64,-.34,0]
  ];
  const current=[...angles[0]],goal=current.slice();
  if(!reduce.matches){
    current[0]=-.53;current[2]=36.72;
  }
  const start=performance.now();
  let lastTime=start,elapsed=0,blue=0,wire=false,grip=null,moved=false;
  function display(t){
    if(stopped||gl.isContextLost())return;
    if(document.hidden){raf=0;return}
    const dt=Math.min(64,Math.max(0,t-lastTime))/1000;
    lastTime=t;
    if(!reduce.matches)elapsed+=dt;
    const approach=reduce.matches?1:1-Math.exp(-dt*(grip?28:5.7));
    for(let k=0;k<6;k++)current[k]=mix(current[k],goal[k],approach);
    blue=mix(blue,Number(wire),reduce.matches?1:1-Math.exp(-dt*6.5));
    const aspect=w/h;
    const [yaw,tilt,dist,fov,dy,dz]=current;
    const offset=moved?0:Math.sin(elapsed*.439)*.063;
    function rig(prog){
      prog.use();
      gl.uniform4f(prog.shot,yaw+offset,tilt,dist,fov*clamp(aspect/1.306));
      gl.uniform2f(prog.focus,dy,dz);
      gl.uniform2f(prog.size,w,h);
      gl.uniform1f(prog.time,elapsed);
      gl.uniform1f(prog.scan,blue);
    }
    screen.bind();
    gl.clear(gl.DEPTH_BUFFER_BIT);
    gl.disable(gl.DEPTH_TEST);
    rig(shadow);
    gl.drawArrays(gl.TRIANGLES,0,3);
    gl.enable(gl.DEPTH_TEST);
    rig(star);
    gl.bindVertexArray(input);
    gl.drawArrays(gl.TRIANGLES,0,model.bytes.byteLength/8);
    gl.bindVertexArray(null);
    gl.disable(gl.DEPTH_TEST);
    blur.use();
    layers.forEach((layer,i)=>{
      layer.bind();
      (i?layers[i-1]:screen).read();
      const radius=(1<<i)*(i===3?1.56:1.24);
      gl.uniform2f(blur.px,radius/w,radius/h);
      gl.uniform1f(blur.source,i?0:1);
      gl.drawArrays(gl.TRIANGLES,0,3);
    });
    gl.bindFramebuffer(gl.FRAMEBUFFER,null);
    gl.viewport(0,0,w,h);
    composite.use();
    screen.read(0);layers[1].read(1);layers[3].read(2);
    gl.uniform1f(composite.scan,blue);
    gl.drawArrays(gl.TRIANGLES,0,3);
    if(raf)raf=0;
    if(!reduce.matches)raf=requestAnimationFrame(display);
  }
  function dirty(){if(!stopped&&!raf)raf=requestAnimationFrame(display)}
  function pose(index){
    const preset=angles[index];
    for(let i=0;i<6;i++)goal[i]=preset[i];
    goal[0]+=Math.round((current[0]-goal[0])/(2*Math.PI))*2*Math.PI;
    moved=false;
    dirty();
  }
  function change(x,y){
    moved=true;
    goal[0]=x;
    goal[1]=Math.max(-.32,Math.min(1.269,y));
    dirty();
  }
  canvas.onpointerdown=e=>{
    if(!e.isPrimary||e.button!==0)return;
    grip=[e.clientX,e.clientY,current[0],current[1]];
    canvas.setPointerCapture(e.pointerId);
  };
  canvas.onpointermove=e=>{
    if(!grip||!canvas.hasPointerCapture(e.pointerId))return;
    change(grip[2]-(e.clientX-grip[0])*4.6/canvas.clientWidth,grip[3]+(e.clientY-grip[1])*1.955/canvas.clientHeight);
  };
  canvas.onlostpointercapture=()=>{grip=null};
  canvas.onkeydown=e=>{
    if(['ArrowLeft','ArrowRight','ArrowUp','ArrowDown','Home'].includes(e.key)){
      e.preventDefault();
      if(e.key==='Home'){bind.home();return}
      change(goal[0]+(e.key==='ArrowLeft'?.206:e.key==='ArrowRight'?-.206:0),
        goal[1]+(e.key==='ArrowUp'?.132:e.key==='ArrowDown'?-.132:0));
    }
  };
  function changeStyle(useWire){wire=useWire;dirty()}
  const resize=new ResizeObserver(()=>{reshape();dirty()});
  canvas.addEventListener('webglcontextlost',bind.lost);
  document.addEventListener('visibilitychange',dirty);
  reshape();
  display(start);
  resize.observe(canvas);
  return {
    pose, changeStyle,
    close(){
      stopped=true;
      resize.disconnect();
      cancelAnimationFrame(raf);
      document.removeEventListener('visibilitychange',dirty);
      canvas.removeEventListener('webglcontextlost',bind.lost);
      for(const free of release)free();
      gl.getExtension('WEBGL_lose_context')?.loseContext();
    }
  };
}
async function inspectWarden(){
  openPanel(
    '<div class="inspection"><div class="specimen">'+
      '<img class="cover" src="'+img('warden')+'" alt="地下主井中的镇闸机">'+
      '<canvas class="model" tabindex="0" role="img" aria-label="镇闸机模型，拖动或用方向键环视，按 Home 归位"></canvas>'+
      '<div class="modelLine"><span class="mono">WH　/　07-B</span><span class="mono statusLamp">主井连接中</span></div>'+
      '<div class="orbitGuide">'+icon('arr','prev')+'拖动环视'+arrow+'</div>'+
    '</div><div class="profile">'+
      heading('雾港七号闸　/　主井','镇闸机')+
      '<span class="micro bossAlias">THE WARDEN</span>'+
      '<p>主井未送电，镇闸机自行启动。</p>'+
      '<div class="pools"><b>首领生命池</b><span><i></i><i></i><i></i></span><strong>03</strong></div>'+
      '<div class="approachStats"><div><b>36</b> 任务节点</div><div><b>08</b> 遭遇波次</div><div><b>63</b> 沿途敌人</div></div>'+
      '<div class="poseControls" role="group" aria-label="观察视角"><button aria-pressed="true">全貌</button><button aria-pressed="false">近景</button><button aria-pressed="false">俯视</button></div>'+
      '<button class="simple wire" aria-pressed="false">'+icon('scan')+'切换扫描视图</button>'+
    '</div></div>','inspector'
  );
  const block=$('.inspection'),canvas=$('.model'),status=$('.statusLamp');
  const buttons=all('.poseControls button'),scanButton=$('.wire');
  let live=true,renderer=null;
  function choose(i){
    renderer?.pose(i);
    buttons.forEach((el,k)=>el.setAttribute('aria-pressed',String(i===k)));
  }
  function lost(){
    block.classList.remove('online');
    block.classList.add('noDevice');
    canvas.tabIndex=-1;
    status.textContent='主井　/　场景演绎';
    renderer?.close();
    renderer=null;
  }
  modalCleanup=()=>{live=false;renderer?.close()};
  try{
    if(!window.WebGL2RenderingContext||!window.DecompressionStream)throw new Error('Preview unsupported');
    const model=await unpackWarden();
    if(!live||!canvas.isConnected)return;
    renderer=renderWarden(canvas,model,{lost,home:()=>choose(0)});
    buttons.forEach((b,i)=>b.onclick=()=>choose(i));
    scanButton.onclick=()=>{
      const on=scanButton.getAttribute('aria-pressed')!=='true';
      scanButton.setAttribute('aria-pressed',String(on));
      renderer.changeStyle(on);
      scanButton.innerHTML=icon('scan')+(on?'还原场景材质':'切换扫描视图');
      status.textContent=on?'结构扫描':'三维演绎';
    };
    status.textContent='三维演绎';
    block.classList.add('online');
  }catch(e){
    if(live){lost();console.warn('Warden still preview:',e.message)}
  }
}
$('#inspectBoss').onclick=inspectWarden;
