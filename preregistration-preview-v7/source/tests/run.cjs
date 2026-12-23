// Launch an isolated loopback server for the packaged tests, or target IX_BASE.
const {spawn,spawnSync}=require('node:child_process');
const path=require('node:path'),{once}=require('node:events');
const root=path.resolve(__dirname,'../..');
const env={...process.env,IX_RUSH:'no'};
let server;
function execute(file,extra={}){
  const result=spawnSync(process.execPath,[file,...(Array.isArray(extra)?extra:[])],{cwd:root,env:Array.isArray(extra)?env:{...env,...extra},stdio:'inherit'});
  if(result.error)throw result.error;
  if(result.status!==0)throw Error('Failed '+file);
}
async function run(){
  execute('source/build.cjs',['--check']);
  execute('source/tests/integrity.cjs');
  if(require('node:fs').existsSync(path.join(root,'dist/index.html'))){
    execute('source/pack-web.cjs',['--check']);
    execute('source/tests/integrity.cjs',['--web']);
  }
  if(!env.IX_BASE){
    const args=['serve.mjs','0'];
    if(env.IX_ORIGINAL==='yes')args.push('--original');
    server=spawn(process.execPath,args,{cwd:root,windowsHide:true,stdio:['ignore','pipe','inherit']});
    const [url]=await Promise.race([
      once(server.stdout,'data'),
      once(server,'exit').then(()=>{throw Error('Preview server stopped')})
    ]);
    env.IX_BASE=url.toString().trim();
  }
  console.log('Testing',env.IX_BASE);
  if(env.IX_BASE.startsWith('http'))execute('source/tests/http.cjs');
  execute('source/tests/smoke.cjs');
  if(process.argv.includes('--quick'))return;
  execute('source/tests/cinematics.cjs');
  execute('source/tests/direction.cjs');
  execute('source/tests/orbit.cjs');
  execute('source/tests/arenaSound.cjs');
  execute('source/tests/frontline.cjs');
  execute('source/tests/edits.cjs');
  execute('source/tests/refresh.cjs');
  execute('source/tests/mobile.cjs');
  execute('source/tests/journey.cjs',{IX_TOUCH:'no'});
  execute('source/tests/journey.cjs',{IX_TOUCH:'yes'});
  execute('source/tests/motion.cjs');
  execute('source/tests/seams.cjs');
  if(env.IX_BASE.startsWith('http')){
    execute('source/tests/streaming.cjs');
    execute('source/tests/resilience.cjs');
  }
  for(const mode of ['no','yes'])execute('source/tests/ensemble.cjs',{IX_TOUCH:mode});
  for(const mode of ['no','yes'])execute('source/tests/matched.cjs',{IX_TOUCH:mode});
  for(const mode of ['no','yes'])execute('source/tests/squadCheck.cjs',{IX_TOUCH:mode});
  for(const mode of ['no','yes'])execute('source/tests/tourCheck.cjs',{IX_TOUCH:mode});
}
run().catch(e=>{console.error(e);process.exitCode=1}).finally(()=>{server?.kill()});
