'use strict';
// Reuse the sibling web-app's locked PostCSS for the official site styles.
const officialUI=require('./official-ui.cjs');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const root=path.dirname(__dirname);
const read=file=>fs.readFileSync(path.join(__dirname,file),'utf8').replace(/^\uFEFF/,'').trim();
const manifest=JSON.parse(read('manifest.json'));
const checking=process.argv.includes('--check');
let ok=true;
const emit=(dest,text)=>{
  const output=path.join(root,dest);
  if(!checking){
    fs.writeFileSync(output,text);
    return;
  }
  if(!fs.existsSync(output)||fs.readFileSync(output,'utf8')!==text){
    console.error('Stale output:',dest);
    ok=false;
  }
};
const bundles=Object.entries(manifest.bundles).map(([name,parts])=>{
  let payload=parts.map(read).join('\n\n')+'\n';
  if(name==='index.html')payload=officialUI.html(payload);
  if(name==='style.css')payload+=officialUI.styles()+'\n';
  if(name.endsWith('.js')) new vm.Script(payload,{filename:name});
  return [name,payload];
});
for(const file of manifest.media){
  if(file==='pass-offline.js'||file==='prints-offline.js'||file==='squad-offline.js'||Object.hasOwn(manifest.bundles,'assets/'+file))continue;
  const filepath=path.join(root,'assets',file);
  if(!fs.existsSync(filepath)||fs.statSync(filepath).size<1)throw new Error('Missing media: '+file);
}
const art={};
for(const id of manifest.offline){
  art[id]=fs.readFileSync(path.join(root,'assets',id+'.webp')).toString('base64');
}
bundles.push(['assets/pass-offline.js','window.IXPassArt='+JSON.stringify(art)+';\n']);
const large={};
for(const file of manifest.media.filter(n=>/^(?:phone-|wall-).+\.webp$/.test(n)).sort()){
  large[file.slice(0,-5)]=fs.readFileSync(path.join(root,'assets',file)).toString('base64');
}
bundles.push(['assets/prints-offline.js','window.IXPrints='+JSON.stringify(large)+';\n']);
const squad={};
for(const file of manifest.media.filter(n=>/^seat-.+\.webp$/.test(n)).sort()){
  squad[file.slice(0,-5)]=fs.readFileSync(path.join(root,'assets',file)).toString('base64');
}
bundles.push(['assets/squad-offline.js','window.IXSquad='+JSON.stringify(squad)+';\n']);
for(const [file,text] of bundles)emit(file,text);
if(!ok)process.exitCode=1;
else console.log(checking?'Checked':'Assembled',bundles.length,'outputs and',manifest.media.length,'media files.');
