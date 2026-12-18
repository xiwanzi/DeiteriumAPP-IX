'use strict';
// Build the four same-origin files for /reserve/. The separate OSS bucket
// contains only versioned, read-only static assets. No account data goes there.
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'..'),dist=path.join(root,'dist');
const target=path.resolve(process.argv[2]||path.join(root,'release-reserve'));
const oss='https://guanwangyuyue.cn-nb2.rains3.com/openbeta-20261216/assets/';
const read=name=>fs.readFileSync(path.join(dist,name),'utf8');
fs.mkdirSync(target,{recursive:true});
const save=(file,text)=>{
  if(file.endsWith('.js'))new vm.Script(text,{filename:file});
  fs.writeFileSync(path.join(target,file),text);
};
const toOss=text=>text.replaceAll('assets/',oss);
const injectCors=text=>text.replace(/<(img|video|audio)(?=\s)/g,'<$1 crossorigin="anonymous"');
let html=injectCors(toOss(read('index.html'))).replace('as="image" fetchpriority','as="image" crossorigin="anonymous" fetchpriority');
const css=toOss(read('style.css'));
const sri={};
for(const file of fs.readdirSync(path.join(dist,'assets')).filter(n=>n.endsWith('.js')&&n!=='reel.js')){
  sri[oss+file]='sha384-'+crypto.createHash('sha384').update(fs.readFileSync(path.join(dist,'assets',file))).digest('base64');
}
assert.equal(Object.keys(sri).length,9);
let app=read('app.js').replace("new Worker('assets/reel.js')","new Worker('reel.js')");
app=injectCors(toOss(app)).replaceAll('new Image();','Object.assign(new Image(),{crossOrigin:"anonymous"});');
app='const ixModelIntegrity='+JSON.stringify(sri)+';\n'+app;
for(const name of ['loader','script']){
  const ref='document.head.'+(name==='loader'?'append':'appendChild')+'('+name+');';
  app=app.replaceAll(ref,'if(ixModelIntegrity['+name+'.src]){'+name+'.crossOrigin="anonymous";'+name+'.integrity=ixModelIntegrity['+name+'.src]}\n  '+ref);
}
assert.match(app,/new Worker\('reel.js'\)/);
assert.ok(app.includes('loader.integrity=')&&app.includes('script.integrity='));
assert.match(html,/src="\/account-auth\.js\?v=[^"]+"/);
assert.doesNotMatch(html,/<video controls|id="(?:wallpapers|real)"|class="dispatch"/);
assert.ok(app.includes("base='/api/v1/reservation/'"));
// Same-origin worker, immutable cross-origin MP4s. A bounded single Range
// is CORS-safelisted. Validate the entity tag on every response instead of
// requiring a separate If-Range preflight for each small seek.
const worker=read('assets/reel.js')
 .replace("if(version)headers['If-Range']=version;","if(!source.startsWith('"+oss+"'))throw Error('Unknown film origin');")
 .replace("mode:'same-origin'","mode:'cors'");
assert.ok(worker.includes("mode:'cors'")&&worker.includes('Unknown film origin')&&worker.includes('tag!==version'));
save('reel.js',worker);
save('app.js',app);save('style.css',css);save('index.html',html);
console.log('Campaign files ready at',target);
