// Interactive YSM turntable. Geometry, occlusion and animated joint transforms
// come from the same studio rigs as the cinematics. No remote model viewer.
const rigVS=`#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
layout(location=0) in vec3 point;
layout(location=1) in vec2 texCoord;
layout(location=2) in vec3 face;
layout(location=3) in vec2 info;
layout(location=4) in float part;
uniform sampler2D bones;
uniform vec3 beat;
uniform vec4 greeting;
uniform vec4 camera;
uniform vec4 shot;
uniform float centre;
uniform int pass;
out vec2 uv;
out vec3 n;
out vec3 stage;
out vec3 shadowCoord;
out float visibleSky;
flat out int kind;
const vec3 lamp=vec3(-.48,-.72,.57);
vec4 animation(int i){
  int x=int(part)*3+i;
  vec4 row=mix(texelFetch(bones,ivec2(x,int(beat.x)),0),texelFetch(bones,ivec2(x,int(beat.y)),0),beat.z);
  if(greeting.w>0.){
    vec4 wave=mix(texelFetch(bones,ivec2(x,int(greeting.x)),0),texelFetch(bones,ivec2(x,int(greeting.y)),0),greeting.z);
    row=mix(row,wave,greeting.w);
  }
  return row*vec4(.00001,.00001,.00001,.0001220703125);
}
void main(){
  mat3x4 joint=mat3x4(animation(0),animation(1),animation(2));
  vec3 pos=vec4(point/256.,1.)*joint;
  vec3 normal=normalize(vec4(face,0.)*joint);
  float c=cos(camera.x),s=sin(camera.x);
  mat3 turn=mat3(c,s,0.,-s,c,0.,0.,0.,1.);
  stage=turn*pos;
  n=turn*normal;
  uv=texCoord;
  kind=int(info.x);
  visibleSky=info.y/255.;
  vec3 l=normalize(lamp);
  vec3 right=normalize(cross(vec3(0.,0.,1.),l));
  vec3 up=cross(l,right);
  vec3 obj=stage-vec3(0.,0.,1.19);
  shadowCoord=vec3(dot(obj,right),dot(obj,up),-dot(obj,l))*.57;
  if(pass==1){gl_Position=vec4(shadowCoord,1.);return;}
  vec3 p=stage;
  if(pass==2){p.xy+=p.z*vec2(.25,.329);p.z=-.025;}
  p.z-=centre;
  float zd=p.z*cos(camera.y)+p.y*sin(camera.y);
  float yd=p.y*cos(camera.y)-p.z*sin(camera.y);
  gl_Position=vec4(vec2(p.x*camera.z,zd)*camera.w,yd*.26,1.+yd*.139);
  if(shot.w>0.){
    // Projection about the on-screen eyes. Keep the actual optical axis:
    // the actor in the movie is rarely in the middle of the camera gate.
    float w=1.+p.y*shot.z;
    vec2 ray=vec2(p.x,stage.z-1.7)-p.y*shot.xy;
    vec2 clip=ray*vec2(camera.z,1.)*camera.w+vec2(0.,.36*w);
    gl_Position=mix(gl_Position,vec4(clip,p.y*.26,w),shot.w);
  }
  shadowCoord=shadowCoord*.5+.5;
}
`;
const rigFS=`#version 300 es
precision highp float;
precision highp int;
in vec2 uv;
in vec3 n;
in vec3 stage;
in vec3 shadowCoord;
in float visibleSky;
flat in int kind;
uniform sampler2D atlas;
uniform sampler2D depthMap;
uniform int pass;
uniform vec3 edge;
uniform float closeup;
out vec4 pixel;
float shadow(float fall){
  vec2 p=shadowCoord.xy;
  float z=shadowCoord.z-.00143-.00272*(1.-fall);
  float value=0.;
  for(int i=0;i<9;++i){
    float t=float(i)*2.39996;
    vec2 ring=vec2(cos(t),sin(t))*sqrt(float(i))*.00116;
    value+=step(z,texture(depthMap,p+ring).x);
  }
  return value/9.;
}
void main(){
  vec4 im=texture(atlas,uv);
  if(im.a<.42)discard;
  if(pass==1){pixel=vec4(0.);return;}
  if(pass==2){
    float opacity=.3*(1.-smoothstep(.06,1.9,stage.z))*(1.-closeup);
    pixel=vec4(.02,.035,.08,opacity);
    return;
  }
  vec3 normal=normalize(gl_FrontFacing?n:-n);
  vec3 eye=normalize(vec3(-stage.x,-6.38,2.16-stage.z));
  vec3 base=pow(im.rgb,vec3(2.15));
  vec3 lamp=normalize(vec3(-.48,-.72,.57));
  vec3 fill=normalize(vec3(.966,-.39,.1));
  float ao=mix(.39,1.,visibleSky);
  float faceLight=max(0.,dot(normal,lamp));
  float lit=shadow(faceLight);
  float rim=pow(max(0.,1.-abs(dot(normal,eye))),3.);
  float cold=dot(normal,normalize(vec3(-.871,.59,.28)));
  float gold=dot(normal,normalize(vec3(.67,.63,.48)));
  vec3 irrad=vec3(.389,.425,.602)+vec3(.157,.151,.207)*normal.z;
  irrad+=vec3(.29,.332,.4)*max(0.,dot(normal,fill));
  irrad*=ao;
  irrad+=vec3(1.184,1.012,.841)*faceLight*(.138+.862*lit);
  float glow=kind==4?3.4:kind==3?.384:kind==1?.24:kind==2?.082:.033;
  vec3 color=base*(irrad+vec3(glow));
  color+=pow(max(0.,dot(normal,normalize(eye+lamp))),28.)*(kind==3?.21:.056)*lit;
  color+=mix(vec3(.319,.7,1.),edge,.24)*pow(max(0.,cold),2.)*(.32+rim*.716)*ao;
  color+=edge*pow(max(0.,gold),2.)*(.434+rim*.743)*ao;
  color+=rim*mix(vec3(.473,.8,1.),edge,smoothstep(-.71,.65,normal.x))*.203*ao;
  color+=vec3(.166,.101,.049)*max(0.,-normal.z)*ao*(.3+.7*visibleSky);
  color=color/(1.+color*.268);
  pixel=vec4(pow(max(color,vec3(0.)),vec3(.4545)),1.);
}
`;
async function rigRenderer(canvas){
  const gl=canvas.getContext('webgl2',{antialias:true,alpha:true,depth:true,premultipliedAlpha:false,powerPreference:'low-power'});
  if(!gl)throw Error('No WebGL 2');
  const parallel=gl.getExtension('KHR_parallel_shader_compile');
  const prog=gl.createProgram();
  for(const [kind,source] of [[gl.VERTEX_SHADER,rigVS],[gl.FRAGMENT_SHADER,rigFS]]){
    const shader=gl.createShader(kind);
    gl.shaderSource(shader,source);
    gl.compileShader(shader);
    gl.attachShader(prog,shader);
    gl.deleteShader(shader);
  }
  gl.linkProgram(prog);
  // Avoid waiting for the driver in the scroll handler. Check the linked
  // program once both shaders are ready, including the synchronous fallback.
  if(parallel){
    gl.flush();
    while(gl.getProgramParameter(prog,parallel.COMPLETION_STATUS_KHR)===false){
      if(gl.isContextLost())throw Error('Model context lost');
      await new Promise(requestAnimationFrame);
    }
  }
  if(!gl.getProgramParameter(prog,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(prog));
  gl.useProgram(prog);
  const U=Object.fromEntries('pass atlas bones depthMap camera centre edge beat greeting closeup shot'.split(' ').map(k=>[k,gl.getUniformLocation(prog,k)]));
  const V=gl.createBuffer(),I=gl.createBuffer(),T=gl.TEXTURE_2D;
  gl.bindBuffer(gl.ARRAY_BUFFER,V);
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,I);
  const format=[[3,gl.SHORT,false,0],[2,gl.UNSIGNED_SHORT,true,6],[3,gl.BYTE,true,10],[2,gl.UNSIGNED_BYTE,false,13],[1,gl.UNSIGNED_SHORT,false,16]];
  format.forEach(([size,type,unit,start],j)=>{
    gl.enableVertexAttribArray(j);
    gl.vertexAttribPointer(j,size,type,unit,20,start);
  });
  function texture(unit,tex=gl.createTexture()){
    gl.activeTexture(gl.TEXTURE0+unit);
    gl.bindTexture(T,tex);
    gl.texParameteri(T,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);
    gl.texParameteri(T,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
    gl.texParameteri(T,gl.TEXTURE_MAG_FILTER,gl.NEAREST);
    gl.texParameteri(T,gl.TEXTURE_MIN_FILTER,gl.NEAREST);
    return tex;
  }
  const skin=texture(0),matrix=texture(1),map=texture(2);
  const depthSize=narrow.matches?512:768;
  gl.texImage2D(T,0,gl.DEPTH_COMPONENT24,depthSize,depthSize,0,gl.DEPTH_COMPONENT,gl.UNSIGNED_INT,null);
  const target=gl.createFramebuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER,target);
  gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.DEPTH_ATTACHMENT,T,map,0);
  gl.drawBuffers([gl.NONE]);
  gl.readBuffer(gl.NONE);
  if(gl.checkFramebufferStatus(gl.FRAMEBUFFER)!==gl.FRAMEBUFFER_COMPLETE)throw Error('Missing shadow framebuffer');
  gl.bindFramebuffer(gl.FRAMEBUFFER,null);
  gl.uniform1i(U.atlas,0);
  gl.uniform1i(U.bones,1);
  gl.uniform1i(U.depthMap,2);
  gl.enable(gl.DEPTH_TEST);
  gl.depthFunc(gl.LEQUAL);
  gl.clearColor(0,0,0,0);
  let rig,stride;
  function bind(data,image,rim){
    rig=data;
    const bytes=encoded=>Uint8Array.from(atob(encoded),c=>c.charCodeAt(0));
    gl.bufferData(gl.ARRAY_BUFFER,bytes(data.vertices),gl.STATIC_DRAW);
    const indices=new Uint16Array(data.quads*6);
    for(let i=0;i<data.quads;i++){
      const n=i*4;
      indices.set([n,n+1,n+2,n,n+2,n+3],6*i);
    }
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER,indices,gl.STATIC_DRAW);
    texture(0,skin);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL,true);
    gl.texImage2D(T,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,image);
    gl.generateMipmap(T);
    gl.texParameteri(T,gl.TEXTURE_MIN_FILTER,gl.NEAREST_MIPMAP_LINEAR);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL,false);
    texture(1,matrix);
    stride=strideSampler(data,bytes);
    const table=new Float32Array((data.idle+data.greet+(stride?1:0))*data.parts*12);
    table.set(new Int16Array(bytes(data.motion).buffer));
    gl.texImage2D(T,0,gl.RGBA32F,data.parts*3,data.idle+data.greet+(stride?1:0),0,gl.RGBA,gl.FLOAT,table);
    gl.uniform3fv(U.edge,rim);
  }
  function pass(i){
    gl.uniform1i(U.pass,i);
    gl.drawElements(gl.TRIANGLES,rig.quads*6,gl.UNSIGNED_SHORT,0);
  }
  function draw({yaw,pitch,detail,beat,wave,bias,shot}){
    if(!rig||gl.isContextLost())return;
    const a=beat*rig.idle,b=wave*(rig.greet-1);
    const running=stride&&shot?.code===rig.code&&shot.relax<1;
    if(running){
      const row=rig.idle+rig.greet;
      const joints=stride(shot.frame,a,shot.relax,shot.settle);
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(T,matrix);
      gl.texSubImage2D(T,0,0,row,rig.parts*3,1,gl.RGBA,gl.FLOAT,joints);
      gl.uniform3f(U.beat,row,row,0);
      gl.uniform4f(U.shot,shot.x,shot.y,shot.inverse,1-shot.relax);
    }else{
      gl.uniform3f(U.beat,Math.floor(a)%rig.idle,(Math.floor(a)+1)%rig.idle,a%1);
      gl.uniform4f(U.shot,0,0,0,0);
    }
    gl.uniform4f(U.greeting,rig.idle+Math.floor(b),rig.idle+Math.ceil(b),b%1,
      running?0:span(wave,0,.124)*(1-span(wave,.84,1)));
    const aspect=canvas.height/canvas.width;
    const fit=rig.code==='21'?Math.min(.924,.982/aspect):Math.min(1,1.38/aspect);
    gl.uniform4f(U.camera,yaw,pitch,aspect,.719*fit*mix(1,1.707,detail)*bias);
    gl.uniform1f(U.centre,(rig.code==='21'?1.288:1.193)+.514*detail);
    gl.uniform1f(U.closeup,running?1-span(shot.relax,.76,.991):detail);
    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(T,skin);
    gl.bindFramebuffer(gl.FRAMEBUFFER,target);
    gl.viewport(0,0,depthSize,depthSize);
    gl.clear(gl.DEPTH_BUFFER_BIT);
    pass(1);
    gl.bindFramebuffer(gl.FRAMEBUFFER,null);
    gl.bindTexture(T,map);
    gl.viewport(0,0,canvas.width,canvas.height);
    gl.clear(gl.DEPTH_BUFFER_BIT|gl.COLOR_BUFFER_BIT);
    if(detail<.997){pass(2);gl.clear(gl.DEPTH_BUFFER_BIT)}
    pass(0);
  }
  return {bind,draw};
}
