'use strict';
// Rebuild the deployed four-file site from reviewed source and the pinned, public web assets.
const fs = require('node:fs'), path = require('node:path'), crypto = require('node:crypto');
const {execFileSync} = require('node:child_process');
const root = path.resolve(__dirname,'..'), src = path.resolve(process.argv[2] || '.');
const assets = require('./release-assets.json');
if (!process.argv[2] || !process.argv[3]) throw Error('Usage: node source/build-existing.cjs <web assets parent> <empty output folder>');
const output = path.resolve(process.argv[3]);
if (fs.existsSync(output) && fs.readdirSync(output).length) throw Error('Choose an empty output folder');
for (const [name, digest] of Object.entries(assets)) {
  if (!/^assets\/[\w.-]+$/.test(name)) throw Error('Unexpected asset path');
  if (crypto.createHash('sha256').update(fs.readFileSync(path.join(src,name))).digest('hex') !== digest)
    throw Error('Check published asset ' + name);
}
function copy(name, base, target) {
  const dest = path.join(target,name);
  fs.mkdirSync(path.dirname(dest), {recursive:true});
  if (fs.existsSync(dest)) {
    if (!fs.readFileSync(dest).equals(fs.readFileSync(path.join(base,name)))) throw Error('Existing file differs. Use a clean checkout: ' + name);
    return;
  }
  fs.copyFileSync(path.join(base,name), dest, fs.constants.COPYFILE_EXCL);
}
for (const name of Object.keys(assets)) copy(name, src, root);
const run = (...args) => execFileSync(process.execPath, args, {cwd:root,stdio:'inherit',windowsHide:true});
run('source/build.cjs');
for (const name of [...Object.keys(assets),'index.html','app.js','style.css']) copy(name, root, path.join(root,'dist'));
run('source/pack-live.cjs', output);
