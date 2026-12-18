'use strict';
// Build a self-contained HTTP tree. Never write into the source assets.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const {execFileSync} = require('node:child_process');
const assert = require('node:assert/strict');
const root = path.resolve(__dirname, '..');
const out = path.join(root, 'dist');
const profiles = require('./web-video.cjs');
const media = require('./manifest.json').media.filter(f => !f.endsWith('-offline.js'));
// The preview server uses index.html to detect a complete first build.
const files = [...media.map(f => 'assets/' + f),'style.css','app.js','index.html'];
const check = process.argv.includes('--check');
const cache = path.join(root, '.web-video.json');
const state = fs.existsSync(cache) ? JSON.parse(fs.readFileSync(cache, 'utf8')) : {};
const digest = file => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const ffmpeg = process.env.FFMPEG || 'ffmpeg';
assert.deepEqual(media.filter(f => f.endsWith('.mp4')).sort(), Object.keys(profiles).map(id => id+'.mp4').sort());
if (!check) fs.mkdirSync(path.join(out,'assets'), {recursive:true});

function deliverVideo(name, src, dest) {
  const {width,height,gop,quality,bframes,zones} = profiles[name];
  const args = ['-map','0:v:0','-map','0:a?','-c:a','copy',
    '-vf','scale='+width+':'+height+':flags=lanczos,setsar=1',
    '-c:v','libx264','-preset','slow','-threads','8','-crf',String(quality),
    '-pix_fmt','yuv420p','-color_range','tv','-colorspace','bt709','-color_primaries','bt709','-color_trc','bt709',
    '-g',String(gop),'-keyint_min',String(gop),'-sc_threshold','0','-bf',String(bframes),
    ...(zones ? ['-x264-params','zones='+zones] : []),'-movflags','+faststart'];
  const input = digest(src);
  const recipe = crypto.createHash('sha256').update(JSON.stringify(args)).digest('hex');
  const prior = state[name];
  if (prior?.input === input && prior.recipe === recipe && fs.existsSync(dest) && prior.output === digest(dest)) return;
  if (check) throw Error('Stale delivery video: '+name);
  const temp = dest+'.'+process.pid+'.part.mp4';
  try {
    execFileSync(ffmpeg, ['-nostdin','-hide_banner','-loglevel','error','-n','-threads','4','-i',src,...args,temp],
      {windowsHide:true,stdio:'inherit'});
    const size = fs.statSync(temp).size;
    assert.ok(size>0 && size<fs.statSync(src).size, 'Unexpected size for '+name);
    const output = digest(temp);
    fs.renameSync(temp,dest);
    state[name]={input,recipe,output};
    fs.writeFileSync(cache,JSON.stringify(state,null,2)+'\n');
    console.log(name,width+'x'+height, size, 'bytes');
  } finally {
    fs.rmSync(temp,{force:true});
  }
}
let bytes=0, movies=0;
for (const file of files) {
  assert.match(file,/^(?:index\.html|app\.js|style\.css|assets\/[\w.-]+)$/);
  const src=path.join(root,file), dest=path.join(out,file);
  if (file.endsWith('.mp4')) {
    deliverVideo(path.basename(file,'.mp4'),src,dest);
    movies+=fs.statSync(dest).size;
  } else if (!fs.existsSync(dest)||digest(src)!==digest(dest)) {
    if (check) throw Error('Stale delivery file: '+file);
    fs.copyFileSync(src,dest);
  }
  bytes+=fs.statSync(dest).size;
}
assert.deepEqual(fs.readdirSync(out).sort(),['app.js','assets','index.html','style.css']);
assert.deepEqual(fs.readdirSync(path.join(out,'assets')).sort(),media.slice().sort(),'Unexpected files in dist/assets');
console.log('dist:', files.length, 'files,',bytes,'bytes,',movies,'video bytes');
