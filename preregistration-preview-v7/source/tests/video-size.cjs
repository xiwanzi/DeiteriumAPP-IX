'use strict';
// Compare exports and decoder surfaces against the exact intended dimensions,
// including when running the tests against the original offline release.
const fs=require('node:fs'),path=require('node:path');
const root=path.resolve(__dirname,'../..');
const original=process.env.IX_ORIGINAL==='yes'||process.env.IX_BASE?.startsWith('file:')||
  !fs.existsSync(path.join(root,'dist/index.html'));
const profiles=original?Object.fromEntries(require('../../studio/production.json').map(t=>[t.name,t])):require('../web-video.cjs');
exports.media=path.join(root,original?'':'dist','assets');
exports.size=id=>{
  const {width,height}=profiles[id]||(original&&['prologue','ark'].includes(id)?{width:1920,height:1080}:null);
  return {width,height};
};
