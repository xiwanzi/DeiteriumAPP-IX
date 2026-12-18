// A film key is the pose of the *same rig* in that camera at native 60 Hz. Ease
// local quaternions and local offsets back to the looping idle instead of
// dissolving one picture into another. Only the three leads need this data.
function strideSampler(rig,bytes){
  const src=rig.stride;
  if(!src)return null;
  const {frames,parent,binding,offsets,reach}=src;
  const keys=new Int16Array(bytes(src.values).buffer);
  const matrices=new Float64Array(parent.length*12);
  const rows=new Float32Array(rig.parts*12);
  const walking=new Float64Array(10),idle=new Float64Array(10),next=new Float64Array(10);
  const local=new Float64Array(12);
  function read(j,frame,out){
    for(let k=0;k<10;k++){
      const at=offsets[j*10+k];
      out[k]=keys[at<0?~at:at+frame];
    }
  }
  function interpolate(v,w,f){
    // Pick the short arc before normalizing the interpolated quaternion.
    const sign=v[3]*w[3]+v[4]*w[4]+v[5]*w[5]+v[6]*w[6]<0?-1:1;
    for(let i=0;i<10;i++)v[i]+=(w[i]*(i>=3&&i<=6?sign:1)-v[i])*f;
  }
  function compose(j,v){
    const t=j?512:8192,k=j?16384:262144;
    const x=v[3],y=v[4],z=v[5],w=v[6],r=2/(x*x+y*y+z*z+w*w);
    const sx=v[7]/k,sy=v[8]/k,sz=v[9]/k;
    const m=local;
    m[0]=(1-(y*y+z*z)*r)*sx;m[1]=(x*y-z*w)*r*sy;m[2]=(x*z+y*w)*r*sz;m[3]=v[0]/t;
    m[4]=(x*y+z*w)*r*sx;m[5]=(1-(x*x+z*z)*r)*sy;m[6]=(y*z-x*w)*r*sz;m[7]=v[1]/t;
    m[8]=(x*z-y*w)*r*sx;m[9]=(y*z+x*w)*r*sy;m[10]=(1-(x*x+y*y)*r)*sz;m[11]=v[2]/t;
    if(!j){matrices.set(m,0);return}
    for(let i=0;i<12;i+=4){
      const a=parent[j]*12+i,d=j*12+i;
      const u=matrices[a],v=matrices[a+1],w=matrices[a+2];
      matrices[d]=u*m[0]+v*m[4]+w*m[8];
      matrices[d+1]=u*m[1]+v*m[5]+w*m[9];
      matrices[d+2]=u*m[2]+v*m[6]+w*m[10];
      matrices[d+3]=u*m[3]+v*m[7]+w*m[11]+matrices[a+3];
    }
  }
  function sample(frame,beat,relax,settle){
    const k=Math.floor(beat)%rig.idle;
    for(let j=0;j<parent.length;j++){
      read(j,frame,walking);
      const blend=settle&&reach?.[j]?settle[reach[j]-1]:relax;
      if(blend>0){
        read(j,frames+k,idle);
        read(j,frames+(k+1)%rig.idle,next);
        interpolate(idle,next,beat%1);
        interpolate(walking,idle,blend);
      }
      compose(j,walking);
    }
    for(let p=0;p<binding.length;p++){
      const start=binding[p]*12;
      for(let c=0;c<12;c++)rows[p*12+c]=matrices[start+c]*(c%4===3?8192:100000);
    }
    return rows;
  }
  return sample;
}
