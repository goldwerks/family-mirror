import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {isIPv4} from 'node:net';
import {randomBytes,randomInt,createHash,timingSafeEqual} from 'node:crypto';
import {createChangeEvents} from './change-events.mjs';

const SESSION_MS=90*86400000,PAIR_MS=5*60000;
const hash=value=>createHash('sha256').update(value).digest('hex');
const equal=(a,b)=>typeof a==='string'&&typeof b==='string'&&Buffer.byteLength(a)===Buffer.byteLength(b)&&timingSafeEqual(Buffer.from(a),Buffer.from(b));
const fail=(message,status=400)=>Object.assign(new Error(message),{status});
const privateIPv4=value=>isIPv4(value)&&(/^(10\.|192\.168\.)/.test(value)||(/^172\./.test(value)&&+value.split('.')[1]>=16&&+value.split('.')[1]<=31));

export function defaultPhoneHost() {
  if(process.env.MIRROR_PHONE_HOST==='off')return null;
  if(process.env.MIRROR_PHONE_HOST)return process.env.MIRROR_PHONE_HOST;
  return Object.entries(os.networkInterfaces()).sort(([a],[b])=>Number(/virtual|vmware|vethernet|wsl|docker|tailscale|vpn/i.test(a))-Number(/virtual|vmware|vethernet|wsl|docker|tailscale|vpn/i.test(b))).flatMap(([,values])=>values||[]).find(address=>!address.internal&&address.family==='IPv4'&&privateIPv4(address.address))?.address||null;
}

// Paired phones receive chores, display controls and safe Oura summaries, never credentials or Google data.
export async function createPhoneServer({host,port=8793,store,publicDirectory,getChores,mutateChores,getDisplay,mutateDisplay,getWeatherStatus=()=>({stale:false,updatedAt:null}),getOura=()=>({configured:false,accounts:[]}),refreshOura=async()=>getOura(),onDevicesChanged=()=>{},clock=Date.now}) {
  if(!isIPv4(host)||host==='0.0.0.0')throw fail('Choose the computer\'s home-network IPv4 address.');
  if(!Number.isInteger(port)||port<0||port>65535)throw fail('Choose a valid phone control port.');
  const saved=store.read('phone.dat',{devices:[]},true);
  let devices=Array.isArray(saved.devices)?saved.devices:[],pairing=null,origin='';
  const changeEvents=createChangeEvents();
  const attempts=new Map();let globalAttempts={start:clock(),count:0};
  const persist=()=>store.write('phone.dat',{devices},true);
  function prune() {
    for(const device of devices)if(device.expiresAt<=clock())changeEvents.closeSession(device.id);
    const before=devices.length;devices=devices.filter(device=>device.expiresAt>clock());
    if(before!==devices.length){persist();onDevicesChanged();}
  }
  prune();
  function headers(res) {
    res.setHeader('Cache-Control','no-store');res.setHeader('X-Content-Type-Options','nosniff');res.setHeader('Referrer-Policy','no-referrer');res.setHeader('X-Frame-Options','DENY');
    res.setHeader('Content-Security-Policy',"default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'; object-src 'none'");
  }
  function send(res,status,value) {headers(res);res.writeHead(status,{'Content-Type':'application/json; charset=utf-8'});res.end(JSON.stringify(value));}
  function setCookie(res,token='') {res.setHeader('Set-Cookie',`mirror_phone=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${token?SESSION_MS/1000:0}`);}
  function session(req) {
    const token=/(?:^|;\s*)mirror_phone=([a-f0-9]{64})(?:;|$)/.exec(req.headers.cookie||'')?.[1];
    if(!token)return null;
    const tokenHash=hash(token),device=devices.find(item=>equal(item.tokenHash,tokenHash));
    if(!device||device.expiresAt<=clock())return null;
    if(clock()-Date.parse(device.lastSeenAt)>=3600000){device.lastSeenAt=new Date(clock()).toISOString();persist();}
    return device;
  }
  function state(device) {return device?{paired:true,csrfToken:device.csrf,...getChores(),display:getDisplay(),weather:getWeatherStatus()}:{paired:false};}
  async function body(req) {
    if(!req.headers['content-type']?.startsWith('application/json'))throw fail('Send JSON.',415);
    let size=0;const chunks=[];
    for await(const chunk of req){size+=chunk.length;if(size>16384)throw fail('Request is too large.',413);chunks.push(chunk);}
    let value;try{value=JSON.parse(Buffer.concat(chunks).toString('utf8'));}catch{throw fail('Invalid JSON.');}
    if(!value||typeof value!=='object'||Array.isArray(value))throw fail('Invalid request.');return value;
  }
  function limitPairing(req,res) {
    const now=clock();
    for(const [key,value] of attempts)if(now-value.start>=60000)attempts.delete(key);
    if(now-globalAttempts.start>=60000)globalAttempts={start:now,count:0};
    const ip=req.socket.remoteAddress||'unknown',attempt=attempts.get(ip)||{start:now,count:0};
    if(attempt.count>=5||globalAttempts.count>=30){res.setHeader('Retry-After','60');throw fail('Too many pairing attempts. Wait a minute and try again.',429);}
    attempt.count++;globalAttempts.count++;attempts.set(ip,attempt);
  }
  function deviceName(req,input) {
    if(typeof input.name==='string'&&input.name.trim())return input.name.trim().slice(0,60);
    const ua=req.headers['user-agent']||'';return /iPad/i.test(ua)?'iPad':/iPhone/i.test(ua)?'iPhone':/Android/i.test(ua)?'Android phone':'Phone';
  }
  async function handle(req,res) {
    if(req.headers.host!==new URL(origin).host)return send(res,403,{error:'Use the phone control address shown on the mirror.'});
    const url=new URL(req.url,origin);
    if(url.pathname==='/health'&&req.method==='GET')return send(res,200,{ok:true,app:'FamilyMirrorPhone'});
    if(url.pathname.startsWith('/api/')) {
      if(req.headers['sec-fetch-site']==='cross-site'||(req.headers.origin&&req.headers.origin!==origin))return send(res,403,{error:'Open the phone control page directly.'});
      if(!['/api/state','/api/events','/api/pair','/api/chores','/api/display','/api/logout','/api/oura','/api/oura/refresh'].includes(url.pathname))return send(res,404,{error:'Not found.'});
      const device=session(req);
      if(req.method==='GET'&&url.pathname==='/api/state')return send(res,200,state(device));
      if(req.method==='GET'&&url.pathname==='/api/oura') {
        if(!device)return send(res,401,{error:'Pair this phone with the mirror to continue.'});
        return send(res,200,getOura());
      }
      if(req.method==='GET'&&url.pathname==='/api/events'){
        if(!device)return send(res,401,{error:'Pair this phone with the mirror to continue.'});
        headers(res);return changeEvents.open(req,res,{key:device.id,authorized:()=>devices.some(item=>item.id===device.id&&item.expiresAt>clock())});
      }
      if(req.method!=='POST')return send(res,405,{error:'Method not allowed.'});
      if(req.headers.origin!==origin)return send(res,403,{error:'Open the phone control page directly.'});
      if(url.pathname==='/api/pair') {
        limitPairing(req,res);const input=await body(req);
        if(!pairing||pairing.expiresAt<=clock()||typeof input.code!=='string'||!/^\d{6}$/.test(input.code)||!equal(hash(input.code),pairing.hash))return send(res,401,{error:'That code is incorrect or expired. Generate a new code on the mirror.'});
        prune();if(devices.length>=20)return send(res,409,{error:'Remove an old paired phone in mirror settings before adding another.'});
        const token=randomBytes(32).toString('hex'),now=new Date(clock()).toISOString();
        const next={id:randomBytes(12).toString('hex'),name:deviceName(req,input),tokenHash:hash(token),csrf:randomBytes(24).toString('hex'),createdAt:now,lastSeenAt:now,expiresAt:clock()+SESSION_MS};
        pairing=null;devices.push(next);persist();onDevicesChanged();setCookie(res,token);return send(res,200,state(next));
      }
      if(!device)return send(res,401,{error:'Pair this phone with the mirror to continue.'});
      if(!equal(req.headers['x-csrf-token'],device.csrf))return send(res,403,{error:'Your session changed. Reload this page and try again.'});
      const input=await body(req);
      if(url.pathname==='/api/oura/refresh')return send(res,200,await refreshOura());
      if(url.pathname==='/api/chores'){mutateChores(input);return send(res,200,{ok:true,...getChores()});}
      if(url.pathname==='/api/display')return send(res,200,{ok:true,display:mutateDisplay(input)});
      if(url.pathname==='/api/logout'){devices=devices.filter(item=>item.id!==device.id);persist();changeEvents.closeSession(device.id);onDevicesChanged();setCookie(res);return send(res,200,{ok:true,paired:false});}
      return send(res,404,{error:'Not found.'});
    }
    if(req.method!=='GET'&&req.method!=='HEAD')return send(res,405,{error:'Method not allowed.'});
    if(url.pathname==='/'){headers(res);res.writeHead(303,{Location:'/phone'});return res.end();}
    const files={'/phone':'phone.html','/phone/':'phone.html','/phone.css':'phone.css','/phone.js':'phone.js','/styles/controls.css':'styles/controls.css','/styles/controls.js':'styles/controls.js','/styles/fui-cyan.css':'styles/fui-cyan.css','/styles/fui-cinematic.css':'styles/fui-cinematic.css','/styles/fui-amber.css':'styles/fui-amber.css','/styles/ocean.css':'styles/ocean.css','/styles/ocean-phone.css':'styles/ocean-phone.css'};
    files['/styles/cyberpunk-retro.css']='styles/cyberpunk-retro.css';
    files['/oura.js']='oura.js';
    files['/oura.css']='oura.css';
    files['/styles/cyberpunk-retro-phone.css']='styles/cyberpunk-retro-phone.css';
    files['/styles/digital-rise.css']='styles/digital-rise.css';
    files['/styles/digital-rise-phone.css']='styles/digital-rise-phone.css';
    files['/styles/deep-sea.css']='styles/deep-sea.css';
    files['/styles/deep-sea-phone.css']='styles/deep-sea-phone.css';
    files['/styles/aquarium.css']='styles/aquarium.css';
    files['/styles/aquarium-phone.css']='styles/aquarium-phone.css';
    const name=files[url.pathname];if(!name)return send(res,404,{error:'Not found.'});
    const file=path.join(publicDirectory,name);if(!fs.existsSync(file))return send(res,503,{error:'The phone interface is being prepared.'});
    headers(res);res.setHeader('Content-Type',name.endsWith('.css')?'text/css; charset=utf-8':name.endsWith('.js')?'text/javascript; charset=utf-8':'text/html; charset=utf-8');
    res.writeHead(200);res.end(req.method==='HEAD'?undefined:fs.readFileSync(file));
  }
  const server=http.createServer((req,res)=>{handle(req,res).catch(error=>{if(!res.headersSent)send(res,error.status||400,{error:typeof error.message==='string'?error.message.slice(0,200):'Request failed.'});else res.end();});});
  server.requestTimeout=15000;server.headersTimeout=10000;server.maxHeadersCount=40;
  await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(port,host,resolve);});
  origin=`http://${host}:${server.address().port}`;
  return {
    server,origin,
    notify(domains){changeEvents.publish(domains.filter(domain=>domain==='chores'||domain==='display'||domain==='oura'||domain==='weather'));},
    info(){prune();return {enabled:true,url:origin+'/phone',pairedDevices:devices.map(({id,name,createdAt,lastSeenAt})=>({id,name,createdAt,lastSeenAt}))};},
    issueCode(){const code=String(randomInt(1000000)).padStart(6,'0'),expiresAt=clock()+PAIR_MS;pairing={hash:hash(code),expiresAt};return {code,expiresAt:new Date(expiresAt).toISOString(),url:origin+'/phone'};},
    revoke(input){
      if(input.all===true){devices=[];pairing=null;changeEvents.disconnectAll();}
      else {if(typeof input.id!=='string'||!devices.some(item=>item.id===input.id))throw fail('Paired phone not found.');devices=devices.filter(item=>item.id!==input.id);changeEvents.closeSession(input.id);}
      persist();onDevicesChanged();return {ok:true};
    },
    close:()=>new Promise(resolve=>{changeEvents.shutdown();server.close(resolve);server.closeIdleConnections();})
  };
}
