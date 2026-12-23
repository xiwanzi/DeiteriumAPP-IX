// 预约预览仅绑定回环地址。开发源码和制作工程不经过 HTTP 提供。
import {createServer,request} from 'node:http';
import {createReadStream,readFileSync,statSync} from 'node:fs';
import {extname} from 'node:path';

const manifest=new URL('./source/manifest.json',import.meta.url);
const media=new Set(JSON.parse(readFileSync(manifest,'utf8')).media);
// Prefer the fully built distribution. Do not mix source and delivery files.
const dist=new URL('./dist/',import.meta.url);
const useDist=!process.argv.includes('--original')&&statSync(new URL('index.html',dist),{throwIfNoEntry:false})?.isFile();
const site=useDist?dist:import.meta.url;
if(useDist){
  for(const name of media)if(name.endsWith('-offline.js'))media.delete(name);
  for(const file of ['app.js','style.css',...Array.from(media,n=>'assets/'+n)]){
    if(!statSync(new URL(file,site),{throwIfNoEntry:false})?.size)throw Error('Incomplete dist, run npm run build:web: '+file);
  }
}
const types={
  '.html':'text/html; charset=utf-8',
  '.js':'text/javascript; charset=utf-8',
  '.css':'text/css; charset=utf-8',
  '.jpg':'image/jpeg','.webp':'image/webp','.png':'image/png','.svg':'image/svg+xml',
  '.woff2':'font/woff2','.mp3':'audio/mpeg','.mp4':'video/mp4'
};
function getRange(header,size){
  const match=/^bytes=(\d*)-(\d*)$/.exec(header.trim());
  if(!match||!(match[1]||match[2]))return null;
  const suffix=match[1]==='';
  const start=suffix?Math.max(0,size-Number(match[2])):Number(match[1]);
  const end=suffix||!match[2]?size-1:Math.min(Number(match[2]),size-1);
  return start>end?null:{start,end};
}
const localPort=Number(process.env.IX_RESERVATION_PORT||0);
if(!Number.isInteger(localPort)||localPort<0||localPort>65535)throw Error('Invalid local API port');
const server=createServer((req,res)=>{
  const file=req.url.split('?')[0].slice(1)||'index.html';
  const fail=status=>{res.writeHead(status);res.end()};
  res.setHeader('X-Content-Type-Options','nosniff');
  res.setHeader('Referrer-Policy','no-referrer');
  if(file.startsWith('api/')){
    if(!/^api\/v1\/(?:reservation\/[a-z]+|web\/(?:session|register)|account\/(?:registration-code|password-reset-code|password-reset))$/.test(file))return fail(404);
    if(!localPort){
      res.writeHead(503,{'Content-Type':'application/json','Cache-Control':'no-store'});
      return res.end(JSON.stringify({error:{code:'API_OFFLINE',message:'当前预览未连接预约服务。'}}));
    }
    const headers={};
    for(const key of ['origin','cookie','content-type','x-csrf-token','sec-fetch-site','accept']){
      if(req.headers[key])headers[key]=req.headers[key];
    }
    const proxy=request({hostname:'127.0.0.1',port:localPort,path:req.url,method:req.method,headers,timeout:16000},reply=>{
      res.writeHead(reply.statusCode,reply.headers);
      reply.on('error',()=>res.destroy());reply.pipe(res);
    });
    proxy.on('timeout',()=>proxy.destroy());
    proxy.on('error',()=>res.headersSent?res.destroy():fail(502));
    res.on('close',()=>proxy.destroy());
    req.pipe(proxy);return;
  }
  if(!['GET','HEAD'].includes(req.method)){
    res.setHeader('Allow','GET, HEAD');
    return fail(405);
  }
  const official=file==='account-auth.js'||file==='account-session.js';
  if(!official&&!/^(?:index\.html|style\.css|app\.js|assets\/[\w.-]+)$/.test(file))return fail(404);
  if(file.startsWith('assets/')&&!media.has(file.slice('assets/'.length)))return fail(404);
  const type=types[extname(file)];
  if(!type)return fail(404);
  const source=official?new URL('../official-web/'+file,import.meta.url):new URL(file,site);
  const stat=statSync(source,{throwIfNoEntry:false});
  if(!stat?.isFile()||!stat.size)return fail(404);
  const {size,mtimeMs}=stat;
  const etag='"'+size.toString(16)+'-'+Math.trunc(mtimeMs).toString(16)+'"';
  res.setHeader('Cache-Control','no-cache');
  res.setHeader('ETag',etag);
  res.setHeader('Accept-Ranges','bytes');
  if(req.headers['if-none-match']===etag)return fail(304);
  const partial=req.headers.range&&(!req.headers['if-range']||req.headers['if-range']===etag);
  const range=partial?getRange(req.headers.range,size):{start:0,end:size-1};
  if(!range){
    res.setHeader('Content-Range','bytes */'+size);
    return fail(416);
  }
  const {start,end}=range;
  if(partial)res.setHeader('Content-Range','bytes '+start+'-'+end+'/'+size);
  res.writeHead(partial?206:200,{'Content-Type':type,'Content-Length':end-start+1});
  if(req.method==='HEAD')return res.end();
  const stream=createReadStream(source,{start,end});
  res.on('close',()=>stream.destroy());
  stream.on('error',()=>res.destroy());
  stream.pipe(res);
});
const port=Number(process.argv.slice(2).find(arg=>!arg.startsWith('--'))??4320);
server.on('error',e=>{
  console.error(e.code==='EADDRINUSE'?'端口已占用。可先查看 http://127.0.0.1:'+port+'/ 或改用 node serve.mjs '+(port+1):e.message);
  process.exitCode=1;
});
server.listen(port,'127.0.0.1',()=>console.log('http://127.0.0.1:'+server.address().port+'/'));
