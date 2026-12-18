'use strict';
// The production homepage is the source of truth. Keep its markup, media
// queries and transitions together, without importing the site's page layout.
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const postcss = require(require.resolve('postcss', {paths:[path.resolve(__dirname,'../../web-app')]}));
const official = path.resolve(__dirname,'../../official-web');
const home = fs.readFileSync(path.join(official,'index.html'),'utf8');
const sheet = postcss.parse(fs.readFileSync(path.join(official,'style.css'),'utf8'));
const headline = home.match(/<div aria-label="DEUTERIUM IX" class="hero-wordmark".*?<\/div>\s*<h1>.*?<\/h1>/)?.[0];
const account = home.match(/<script type="module" src="\/account-auth\.js[^"]*"><\/script>/)?.[0];
assert.ok(account && headline && home.includes('class="action-primary hero-download" href="/reserve/"'));
const html = page => page.replace('<!-- official:headline -->',headline)
  .replace('<!-- official:account -->',account);

// These font files in the two buckets are byte-identical. The 1.6 kB IX
// glyph set is inlined, so opening the page never needs the homepage bucket.
const fonts = {
  'geist-latin.woff2':'assets/geist-latin.woff2',
  'HarmonyOS_Sans_SC_Regular.4e6868.woff2':'assets/HarmonyOS_Sans_SC_Regular.woff2',
  'HarmonyOS_Sans_SC_Medium.5bc901.woff2':'assets/harmony-medium.woff2',
  'HarmonyOS_Sans_SC_Bold.06d3d0.woff2':'assets/HarmonyOS_Sans_SC_Bold.woff2',
  'HarmonyOS-Brand-Bold.woff':'data:font/woff;base64,'+fs.readFileSync(path.join(official,'assets/fonts/HarmonyOS-Brand-Bold.woff')).toString('base64')
};
const variables = new Map();
const used = new Set();
function include(selector) {
  return selector.includes('.d9-auth') || /^\.hero-wordmark\b|^\.wordmark-dot\b|^\.hero(?:-copy)? h1\b/.test(selector)
    || selector.startsWith('.hero-copy > :is(.hero-label,.hero-wordmark,h1)')
    || selector.startsWith('.is-entering .hero-copy>');
}
function collect(from,to) {
  for (const item of from.nodes) {
    if (item.type==='rule') {
      if (item.selector===':root') {
        item.walkDecls(/^(--(?:ease|sans|brand-sans|industrial-yellow)|color-scheme)$/,d=>variables.set(d.prop,d.value));
      }
      const selectors=item.selectors.filter(include);
      if (selectors.length) to.append(item.clone({selectors}));
      if (item.selectors.includes('.hero-copy')) {
        item.walkDecls('zoom',decl=>to.append(postcss.rule({selector:'.hero-copy'}).append(decl.clone())));
      }
    } else if (item.type==='atrule') {
      if (item.name==='keyframes' && /^(?:d9-auth-|frame-rise$)/.test(item.params)) to.append(item.clone());
      if (item.name==='media' || item.name==='supports') {
        const group=item.clone({nodes:[]});
        collect(item,group);
        if(group.nodes.length)to.append(group);
      }
      if (item.name==='font-face') {
        const font=item.clone();
        font.walkDecls('src',d=>{
          const filename=d.value.match(/\/([^/']+)'\)/)?.[1];
          if(!Object.hasOwn(fonts,filename))return;
          d.value=d.value.replace(/url\([^)]+\)/,"url('"+fonts[filename]+"')");
          used.add(filename);
          to.append(font);
        });
      }
    }
  }
}
function styles() {
  const output=postcss.root();
  collect(sheet,output);
  assert.equal(used.size,Object.keys(fonts).length);
  assert.equal(variables.size,5);
  const scope=postcss.rule({selector:'.hero-copy,.d9-auth'});
  for(const [prop,value] of variables)scope.append({prop,value});
  output.prepend(scope);
  const result=output.toString();
  assert.ok(result.includes('.d9-auth::backdrop') && result.includes('@keyframes frame-rise') && result.includes('zoom:var(--desktop-ui-scale'));
  assert.ok(!result.includes('xiwanzi.cn-nb2.'));
  return result;
}
module.exports={html,styles};
