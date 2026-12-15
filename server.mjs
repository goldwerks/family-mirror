import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {randomBytes,createHash,timingSafeEqual} from 'node:crypto';
import {OAuth2Client} from 'google-auth-library';
import {Storage} from './storage.mjs';
import {createOura} from './oura.mjs';
import {createSurf} from './surf.mjs';
import {createPhoneServer,defaultPhoneHost} from './phone-server.mjs';
import {streamStaticFile} from './static-file.mjs';
import {createChangeEvents} from './change-events.mjs';
import {agendaRange,normalizeEvent,mergeEvents,newChore,updateChore,rollRecurring,updateDisplay,updateCalendarLabels} from './lib.mjs';

const ROOT=path.dirname(fileURLToPath(import.meta.url));
const SCOPES=['openid','email','https://www.googleapis.com/auth/calendar.calendarlist.readonly','https://www.googleapis.com/auth/calendar.events.readonly'];
const DEFAULTS={config:{timezone:'Europe/London',units:'celsius',location:{name:'London, United Kingdom',latitude:51.5074,longitude:-0.1278}},chores:[]};
const WEATHER_INTERVAL_MS=12*60*60*1000;
const WEATHER_RETRY_MS=30*60*1000;
const CALENDAR_INTERVAL_MS=5*60*1000;
const text=(v,max=150)=>typeof v==='string'?v.slice(0,max):'';
function safeEqual(a,b){return typeof a==='string'&&typeof b==='string'&&Buffer.byteLength(a)===Buffer.byteLength(b)&&timingSafeEqual(Buffer.from(a),Buffer.from(b));}
function publicError(error) {
  const data=error?.response?.data,errorCode=typeof data?.error==='string'?data.error:data?.error?.status;
  if(errorCode==='invalid_grant'||error?.response?.status===401)return {message:'Google access expired or was revoked. Reconnect this account.',reconnect:true};
  if(error?.response?.status===403)return {message:'Google denied calendar access. Check Calendar API is enabled and grant both read-only calendar permissions.',reconnect:false};
  if(error?.response?.status===429)return {message:'Google is temporarily limiting requests. Try again in a few minutes.',reconnect:false};
  return {message:'Could not reach Google Calendar. Check the internet connection and try Refresh.',reconnect:false};
}
export async function createMirror({port=8792,directory,store:providedStore,fetchImpl=fetch,choreClock=Date.now,weatherClock=Date.now,ouraClock=Date.now,calendarClock=Date.now,surfClock=Date.now,phone,phoneClock=Date.now}={}) {
  const store=providedStore||new Storage(directory);
  const data=store.read('settings.json',DEFAULTS);
  const vault=store.read('google.dat',{client:null,accounts:[]},true);
  const sessions=new Map(),pending=new Map(),clients=new Map(),eventCache=new Map();
  let sync={lastSuccess:null,lastAttempt:null,errors:[],partial:false},syncPromise=null,weatherPromise=null,origin='',phoneControl=null;
  const changeEvents=createChangeEvents();
  const publish=domains=>{changeEvents.publish(domains);phoneControl?.notify(domains);};
  const oura=createOura({store,fetchImpl,clock:ouraClock,getTimezone:()=>data.config.timezone,onChange:()=>publish(['oura'])});
  const surf=createSurf({store,fetchImpl,clock:surfClock,getTimezone:()=>data.config.timezone,getUnits:()=>data.config.units,getLocation:()=>data.config.location,onChange:()=>publish(['surf'])});
  let weatherRecord;
  try {weatherRecord=store.read('weather.json',null);}catch {weatherRecord=null;}
  if(!weatherRecord||typeof weatherRecord!=='object'||Array.isArray(weatherRecord))weatherRecord={cache:null,lastAttempt:null};
  const save=()=>store.write('settings.json',data);
  const previousDisplay=JSON.stringify(data.config.display);
  data.config.display=updateDisplay(null,data.config.display||{});
  if(previousDisplay!==JSON.stringify(data.config.display))save();
  const mutateDisplay=input=>{const next=updateDisplay(data.config.display,input);if(JSON.stringify(next)!==JSON.stringify(data.config.display)){data.config.display=next;save();publish(['display']);}return next;};
  const saveVault=()=>store.write('google.dat',vault,true);
  const normalizeChores=()=>{if(rollRecurring(data.chores,choreClock(),data.config.timezone)){save();publish(['chores']);}};
  function mutateChores(body) {
    normalizeChores();
    const before=JSON.stringify(data.chores);
    if(body.action==='add'){if(data.chores.length>=200)throw new Error('Remove finished chores before adding more.');data.chores.push(newChore(body));}
    else {
      const chore=data.chores.find(c=>c.id===body.id);if(!chore)throw new Error('Chore not found.');
      if(body.action==='delete')data.chores=data.chores.filter(c=>c.id!==body.id);
      else if(body.action==='update')data.chores[data.chores.indexOf(chore)]=updateChore(chore,body,choreClock(),data.config.timezone);
      else throw new Error('Unknown chore action.');
    }
    if(JSON.stringify(data.chores)!==before){save();publish(['chores']);}
  }
  function oauth(account,redirectUri=origin+'/oauth/callback') {
    if(!vault.client)throw new Error('Import your Google Desktop app credentials first.');
    if(account&&clients.has(account.id))return clients.get(account.id);
    const c=new OAuth2Client({clientId:vault.client.client_id,clientSecret:vault.client.client_secret,redirectUri});
    if(account){c.setCredentials(account.tokens);c.on('tokens',tokens=>{account.tokens={...account.tokens,...tokens};saveVault();});clients.set(account.id,c);}
    return c;
  }
  async function googlePages(account,endpoint,params) {
    const items=[];let pageToken;
    for(let page=0;page<20;page++) {
      const response=await oauth(account).request({url:'https://www.googleapis.com/calendar/v3/'+endpoint,method:'GET',params:{...params,...(pageToken?{pageToken}:{})},timeout:20000,retry:false});
      items.push(...(response.data.items||[]));pageToken=response.data.nextPageToken;
      if(!pageToken)return items;
    }
    throw new Error('Calendar response exceeded the local read limit.');
  }
  async function syncCalendars(force=false) {
    if(syncPromise)return syncPromise;
    if(!force&&sync.lastAttempt&&calendarClock()-Date.parse(sync.lastAttempt)<CALENDAR_INTERVAL_MS)return;
    if(force&&sync.lastAttempt&&calendarClock()-Date.parse(sync.lastAttempt)<15000)return;
    syncPromise=(async()=>{
      const revision=()=>JSON.stringify({accounts:vault.accounts.map(({tokens,...account})=>account),events:[...eventCache.values()].map(item=>item.events),errors:sync.errors,partial:sync.partial});
      const before=revision();
      sync.lastAttempt=new Date(calendarClock()).toISOString();const errors=[],active=new Set();
      const range=agendaRange(calendarClock(),data.config.timezone);
      for(const account of vault.accounts) {
        try {
          const calendars=await googlePages(account,'users/me/calendarList',{maxResults:250,minAccessRole:'reader',showHidden:false});
          const previous=new Map(account.calendars.map(c=>[c.id,c]));
          account.calendars=calendars.map(c=>({id:c.id,summary:c.summaryOverride||c.summary||'Calendar',color:c.backgroundColor||'#b4c6e0',timeZone:typeof c.timeZone==='string'?c.timeZone:undefined,accessRole:c.accessRole,primary:Boolean(c.primary),selected:previous.has(c.id)?previous.get(c.id).selected:Boolean(c.primary)}));
          account.calendarError=null;account.needsReconnect=false;
        } catch(e) {
          const problem=publicError(e);account.calendarError=problem.message;account.needsReconnect=problem.reconnect;
          errors.push({accountId:account.id,message:problem.message});
        }
        for(const calendar of account.calendars.filter(c=>c.selected)) {
          const key=account.id+'|'+calendar.id;active.add(key);
          if(account.needsReconnect)continue;
          try {
            const items=await googlePages(account,`calendars/${encodeURIComponent(calendar.id)}/events`,{timeMin:range.timeMin,timeMax:range.timeMax,maxResults:250,singleEvents:true,orderBy:'startTime',showDeleted:false,timeZone:data.config.timezone});
            eventCache.set(key,{events:items.map(e=>normalizeEvent(e,calendar,data.config.timezone)).filter(Boolean),updatedAt:new Date(calendarClock()).toISOString()});
          } catch(e) {
            const problem=publicError(e);if(problem.reconnect)account.needsReconnect=true;
            errors.push({accountId:account.id,calendarId:calendar.id,message:calendar.summary+': '+problem.message});
          }
        }
      }
      for(const key of eventCache.keys())if(!active.has(key))eventCache.delete(key);
      sync.errors=errors;sync.partial=errors.length>0;
      if(!errors.length&&vault.accounts.length)sync.lastSuccess=new Date(calendarClock()).toISOString();
      saveVault();
      if(revision()!==before)publish(['calendar']);
    })().finally(()=>{syncPromise=null;});
    return syncPromise;
  }
  function agenda() {
    const range=agendaRange(calendarClock(),data.config.timezone);
    const selected=new Set(vault.accounts.flatMap(a=>a.calendars.filter(c=>c.selected).map(c=>a.id+'|'+c.id)));
    const labels=new Map((data.config.calendarLabels||[]).map(value=>[value.accountId+'|'+value.calendarId,value.label]));
    // Apply aliases at read time so cached and shared events change immediately,
    // without a Google refresh or mutation of the original source metadata.
    const events=mergeEvents([...eventCache.entries()].filter(([key])=>selected.has(key)).map(([key,value])=>value.events.map(event=>({...event,calendarLabel:labels.get(key)||event.calendarName})))).filter(e=>e.allDay?e.end>range.from&&e.start<range.to:Date.parse(e.end)>Date.parse(range.timeMin)&&Date.parse(e.start)<Date.parse(range.timeMax));
    const attemptedAt=Date.parse(sync.lastAttempt);
    const nextRefreshAt=new Date((Number.isFinite(attemptedAt)?attemptedAt:calendarClock())+CALENDAR_INTERVAL_MS).toISOString();
    return {events,timezone:data.config.timezone,from:range.from,to:range.to,stale:sync.partial,errors:sync.errors,lastSuccess:sync.lastSuccess,nextRefreshAt};
  }
  const weatherKey=(config=data.config)=>JSON.stringify([config.location.latitude,config.location.longitude,config.units,config.timezone]);
  function weatherStatus() {
    const config=data.config,key=weatherKey(config),now=weatherClock();
    const cachedValue=weatherRecord.cache?.value;
    const cache=weatherRecord.cache?.key===key&&[cachedValue?.temperature,cachedValue?.code,cachedValue?.high,cachedValue?.low].every(Number.isFinite)?weatherRecord.cache:null;
    const fetchedAt=Date.parse(cache?.fetchedAt),attemptedAt=weatherRecord.lastAttempt?.key===key?Date.parse(weatherRecord.lastAttempt.at):NaN;
    const fresh=Number.isFinite(fetchedAt)&&now>=fetchedAt&&now-fetchedAt<WEATHER_INTERVAL_MS;
    const stale=Boolean(!fresh&&Number.isFinite(attemptedAt)&&(!Number.isFinite(fetchedAt)||attemptedAt>fetchedAt));
    return {stale,updatedAt:cache?.fetchedAt||null};
  }
  async function weather() {
    const config=structuredClone(data.config),loc=config.location,key=weatherKey(config),now=weatherClock();
    const cachedValue=weatherRecord.cache?.value;
    const cache=weatherRecord.cache?.key===key&&[cachedValue?.temperature,cachedValue?.code,cachedValue?.high,cachedValue?.low].every(Number.isFinite)?weatherRecord.cache:null;
    const fetchedAt=Date.parse(cache?.fetchedAt),attemptedAt=weatherRecord.lastAttempt?.key===key?Date.parse(weatherRecord.lastAttempt.at):NaN;
    const fresh=Number.isFinite(fetchedAt)&&now>=fetchedAt&&now-fetchedAt<WEATHER_INTERVAL_MS;
    const stale=(nextRefreshAt)=>({...((cache&&cache.value)||{temperature:null,code:null,high:null,low:null,updatedAt:null}),location:loc.name,units:config.units,stale:true,error:'Weather could not refresh. Check the internet connection.',nextRefreshAt:new Date(nextRefreshAt).toISOString()});
    if(fresh)return {...cache.value,location:loc.name,nextRefreshAt:new Date(fetchedAt+WEATHER_INTERVAL_MS).toISOString()};
    if(weatherPromise?.key===key)return weatherPromise.promise;
    if(Number.isFinite(attemptedAt)&&now>=attemptedAt&&now-attemptedAt<WEATHER_RETRY_MS)return stale(attemptedAt+WEATHER_RETRY_MS);
    // Persist attempts before connecting, so reloads, restarts and outages cannot
    // silently turn twice-daily weather into repeated background requests.
    weatherRecord.lastAttempt={key,at:new Date(now).toISOString()};
    store.write('weather.json',weatherRecord);
    const pending={key,promise:null};
    pending.promise=(async()=>{
      const url=new URL('https://api.open-meteo.com/v1/forecast');
      url.search=new URLSearchParams({latitude:String(loc.latitude),longitude:String(loc.longitude),current:'temperature_2m,weather_code',daily:'temperature_2m_max,temperature_2m_min',temperature_unit:config.units,timezone:config.timezone,forecast_days:'1'}).toString();
      try {
        const r=await fetchImpl(url,{signal:AbortSignal.timeout(15000)});if(!r.ok)throw new Error('weather');const w=await r.json();
        if(![w.current?.temperature_2m,w.current?.weather_code,w.daily?.temperature_2m_max?.[0],w.daily?.temperature_2m_min?.[0]].every(Number.isFinite))throw new Error('weather');
        const fetchedAt=new Date(weatherClock()).toISOString();
        const value={temperature:w.current.temperature_2m,code:w.current.weather_code,high:w.daily.temperature_2m_max[0],low:w.daily.temperature_2m_min[0],location:loc.name,units:config.units,updatedAt:fetchedAt,stale:false,error:null};
        if(weatherKey()===key){weatherRecord.cache={key,fetchedAt,value};store.write('weather.json',weatherRecord);publish(['weather']);}
        return {...value,nextRefreshAt:new Date(Date.parse(fetchedAt)+WEATHER_INTERVAL_MS).toISOString()};
      }catch {if(weatherKey()===key)publish(['weather']);return stale(now+WEATHER_RETRY_MS);}
    })().finally(()=>{if(weatherPromise===pending)weatherPromise=null;});
    weatherPromise=pending;return pending.promise;
  }
  function headers(res) {
    res.setHeader('Cache-Control','no-store');res.setHeader('X-Content-Type-Options','nosniff');res.setHeader('Referrer-Policy','no-referrer');res.setHeader('X-Frame-Options','DENY');
    res.setHeader('Content-Security-Policy',"default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'; object-src 'none'");
  }
  function send(res,status,value) {headers(res);res.writeHead(status,{'Content-Type':'application/json; charset=utf-8'});res.end(JSON.stringify(value));}
  function redirect(res,to) {headers(res);res.writeHead(303,{Location:to});res.end();}
  function session(req,res,create=false) {
    const id=/(?:^|;\s*)mirror_session=([a-f0-9]{48})(?:;|$)/.exec(req.headers.cookie||'')?.[1];
    let s=id&&sessions.get(id);
    if(s&&s.expires<Date.now()){sessions.delete(id);s=null;}
    if(!s&&create) {
      if(sessions.size>=128){const oldest=sessions.keys().next().value;sessions.delete(oldest);changeEvents.closeSession(oldest);}
      const next=randomBytes(24).toString('hex');s={id:next,csrf:randomBytes(24).toString('hex'),expires:Date.now()+7*86400000};sessions.set(next,s);
      res.setHeader('Set-Cookie',`mirror_session=${next}; HttpOnly; SameSite=Lax; Path=/; Max-Age=604800`);
    }
    return s;
  }
  async function jsonBody(req) {
    if(!req.headers['content-type']?.startsWith('application/json'))throw Object.assign(new Error('Send JSON.'),{status:415});
    let chunks=[],size=0;
    for await(const chunk of req){size+=chunk.length;if(size>65536)throw Object.assign(new Error('Request is too large.'),{status:413});chunks.push(chunk);}
    try{return JSON.parse(Buffer.concat(chunks).toString('utf8'));}catch{throw new Error('Invalid JSON.');}
  }
  async function handle(req,res) {
    const localPort=new URL(origin).port,localhostOrigin=`http://localhost:${localPort}`;
    if(![new URL(origin).host,new URL(localhostOrigin).host].includes(req.headers.host))return send(res,403,{error:'Use the local mirror address.'});
    const requestOrigin=req.headers.host===new URL(localhostOrigin).host?localhostOrigin:origin;
    const url=new URL(req.url,requestOrigin);
    if(url.pathname==='/health')return send(res,200,{ok:true,app:'FamilyMirror'});
    if(url.pathname==='/oauth/oura/callback'&&req.method==='GET') {
      const s=session(req,res);
      if(!s)return redirect(res,'/?oura=invalid');
      const result=await oura.callback({sessionId:s.id,state:url.searchParams.get('state'),code:url.searchParams.get('code'),error:url.searchParams.get('error'),redirectUri:requestOrigin+'/oauth/oura/callback'});
      const status=['connected','invalid','denied','scope','failed','limit'].includes(result.status)?result.status:'failed';
      return redirect(res,'/?oura='+status);
    }
    if(url.pathname==='/oauth/callback'&&req.method==='GET') {
      const state=url.searchParams.get('state'),p=pending.get(state),s=session(req,res);
      if(!p||p.expires<Date.now()||!s||p.sessionId!==s.id||p.redirectUri!==requestOrigin+'/oauth/callback')return redirect(res,'/?oauth=invalid');
      pending.delete(state);
      if(url.searchParams.has('error'))return redirect(res,'/?oauth=denied');
      const code=url.searchParams.get('code');if(!code||code.length>4096)return redirect(res,'/?oauth=invalid');
      try {
        const client=oauth(null,p.redirectUri),{tokens}=await client.getToken({code,codeVerifier:p.verifier,redirect_uri:p.redirectUri});
        if(!tokens.id_token)throw new Error('Missing identity.');
        const ticket=await client.verifyIdToken({idToken:tokens.id_token,audience:vault.client.client_id}),identity=ticket.getPayload();
        if(!identity?.sub||!identity.email_verified||identity.nonce!==p.nonce)throw new Error('Identity could not be verified.');
        const granted=new Set((tokens.scope||'').split(' '));
        if(!SCOPES.filter(x=>x.startsWith('https:')).every(x=>granted.has(x)))return redirect(res,'/?oauth=scope');
        let account=vault.accounts.find(x=>x.id===identity.sub);
        if(!tokens.refresh_token&&!account?.tokens?.refresh_token)return redirect(res,'/?oauth=refresh');
        if(!account){account={id:identity.sub,email:identity.email,tokens:{},calendars:[],needsReconnect:false,calendarError:null};vault.accounts.push(account);}
        account.tokens={...account.tokens,...tokens};account.email=identity.email;account.needsReconnect=false;clients.delete(account.id);saveVault();
        sync.lastAttempt=null;await syncCalendars(true);publish(['calendar']);return redirect(res,'/?oauth=connected');
      }catch{return redirect(res,'/?oauth=failed');}
    }
    if(url.pathname.startsWith('/api/')) {
      if(req.headers['sec-fetch-site']==='cross-site'||(req.headers.origin&&req.headers.origin!==requestOrigin))return send(res,403,{error:'Open this page directly on this computer.'});
      const s=session(req,res,req.method==='GET'&&url.pathname==='/api/state');
      if(!s)return send(res,401,{error:'Reload the page to reconnect to the local app.'});
      if(req.method==='GET') {
        if(url.pathname==='/api/events'){headers(res);return changeEvents.open(req,res,{key:s.id,authorized:()=>sessions.get(s.id)===s&&s.expires>Date.now()});}
        if(url.pathname==='/api/state') {
          normalizeChores();return send(res,200,{csrfToken:s.csrf,config:data.config,setup:{configured:Boolean(vault.client),projectId:vault.client?.project_id||null},accounts:vault.accounts.map(({tokens,...a})=>a),chores:data.chores,sync});
        }
        if(url.pathname==='/api/phone')return send(res,200,phoneControl?.info()||{enabled:false,url:null,pairedDevices:[]});
        if(url.pathname==='/api/oura')return send(res,200,{...oura.summary(),redirectUri:localhostOrigin+'/oauth/oura/callback',setupUrl:localhostOrigin+'/'});
        if(url.pathname==='/api/agenda'){await syncCalendars();return send(res,200,agenda());}
        if(url.pathname==='/api/weather')return send(res,200,await weather());
        if(url.pathname==='/api/surf')return send(res,200,await surf.get());
        if(url.pathname==='/api/locations') {
          const q=(url.searchParams.get('q')||'').trim();if(q.length<2||q.length>100)throw new Error('Enter a city name.');
          const u=new URL('https://geocoding-api.open-meteo.com/v1/search');u.search=new URLSearchParams({name:q,count:'6',language:'en',format:'json'}).toString();
          const r=await fetchImpl(u,{signal:AbortSignal.timeout(10000)});if(!r.ok)throw new Error('Could not search cities.');const found=await r.json();
          return send(res,200,{locations:(found.results||[]).map(c=>({name:[c.name,c.admin1,c.country].filter(Boolean).join(', '),latitude:c.latitude,longitude:c.longitude,timezone:c.timezone}))});
        }
      } else if(req.method==='POST') {
        if(req.headers.origin!==requestOrigin||!safeEqual(req.headers['x-csrf-token'],s.csrf))return send(res,403,{error:'Your session changed. Reload the page and try again.'});
        const body=await jsonBody(req);
        if(!body||Array.isArray(body)||typeof body!=='object')throw new Error('Invalid request.');
        if(url.pathname==='/api/oura/client')return send(res,200,await oura.configure(body));
        if(url.pathname==='/api/oura/connect') {
          if(requestOrigin!==localhostOrigin)return send(res,400,{error:'Open the mirror at '+localhostOrigin+' to connect Oura.'});
          return send(res,200,await oura.begin({sessionId:s.id,label:body.label,redirectUri:localhostOrigin+'/oauth/oura/callback'}));
        }
        if(url.pathname==='/api/oura/disconnect')return send(res,200,await oura.disconnect(body.accountId));
        if(url.pathname==='/api/oura/refresh')return send(res,200,await oura.refresh(true));
        if(url.pathname==='/api/phone/code'||url.pathname==='/api/phone/revoke') {
          if(!phoneControl)return send(res,503,{error:'Phone control is not available. Connect this computer to your home network and restart the mirror.'});
          return send(res,200,url.pathname==='/api/phone/code'?phoneControl.issueCode():phoneControl.revoke(body));
        }
        if(url.pathname==='/api/google/client') {
          const c=body.credential?.installed;
          if(!c||typeof c.client_id!=='string'||!c.client_id.endsWith('.apps.googleusercontent.com')||c.client_id.length>256||typeof c.client_secret!=='string'||c.client_secret.length>256)throw new Error('Choose the JSON downloaded for a Google Desktop app OAuth client.');
          if(vault.accounts.length&&vault.client?.client_id!==c.client_id)throw new Error('Disconnect existing accounts before changing the Google client.');
          const next={client_id:c.client_id,client_secret:c.client_secret,project_id:text(c.project_id,100)};
          if(JSON.stringify(next)!==JSON.stringify(vault.client)){vault.client=next;clients.clear();saveVault();publish(['settings']);}return send(res,200,{ok:true});
        }
        if(url.pathname==='/api/google/connect') {
          if(vault.accounts.length>=5)throw new Error('Up to five Google accounts are supported. Disconnect an unused account first.');
          for(const [key,p] of pending)if(p.expires<Date.now())pending.delete(key);
          const redirectUri=requestOrigin+'/oauth/callback',client=oauth(null,redirectUri),state=randomBytes(32).toString('hex'),nonce=randomBytes(24).toString('hex'),verifier=randomBytes(48).toString('base64url');
          pending.set(state,{sessionId:s.id,nonce,verifier,redirectUri,expires:Date.now()+600000});
          const authUrl=client.generateAuthUrl({access_type:'offline',scope:SCOPES,prompt:'consent select_account',state,nonce,code_challenge:createHash('sha256').update(verifier).digest('base64url'),code_challenge_method:'S256'});
          return send(res,200,{url:authUrl});
        }
        if(url.pathname==='/api/google/disconnect') {
          if(!vault.accounts.some(a=>a.id===body.accountId))throw new Error('Account not found.');
          vault.accounts=vault.accounts.filter(a=>a.id!==body.accountId);clients.delete(body.accountId);
          for(const key of eventCache.keys())if(key.startsWith(body.accountId+'|'))eventCache.delete(key);
          sync.errors=sync.errors.filter(e=>e.accountId!==body.accountId);sync.partial=sync.errors.length>0;saveVault();publish(['calendar']);return send(res,200,{ok:true});
        }
        if(url.pathname==='/api/calendars') {
          if(!Array.isArray(body.selections)||body.selections.length>1000)throw new Error('Choose calendars to display.');
          const updates=body.selections.map(x=>({choice:x,calendar:vault.accounts.find(a=>a.id===x.accountId)?.calendars.find(c=>c.id===x.calendarId)}));
          if(updates.some(x=>!x.calendar||typeof x.choice.selected!=='boolean'))throw new Error('A selected calendar is no longer available. Refresh the calendar list.');
          const changed=updates.some(x=>x.calendar.selected!==x.choice.selected);
          updates.forEach(x=>{x.calendar.selected=x.choice.selected;});saveVault();sync.lastAttempt=null;await syncCalendars(true);if(changed)publish(['calendar']);return send(res,200,{ok:true});
        }
        if(url.pathname==='/api/calendar-labels') {
          const labels=updateCalendarLabels(data.config.calendarLabels,body.labels,vault.accounts);
          if(JSON.stringify(labels)!==JSON.stringify(data.config.calendarLabels||[])){data.config.calendarLabels=labels;save();publish(['calendar']);}
          return send(res,200,{ok:true,labels});
        }
        if(url.pathname==='/api/refresh'){await syncCalendars(true);return send(res,200,agenda());}
        if(url.pathname==='/api/chores') {
          mutateChores(body);return send(res,200,{ok:true,chores:data.chores});
        }
        if(url.pathname==='/api/display')return send(res,200,{ok:true,display:mutateDisplay(body)});
        if(url.pathname==='/api/settings') {
          const config=structuredClone(data.config);
          if(body.timezone!==undefined){if(typeof body.timezone!=='string')throw new Error('Choose a valid time zone.');try{new Intl.DateTimeFormat('en-US',{timeZone:body.timezone});}catch{throw new Error('Choose a valid time zone.');}config.timezone=body.timezone;}
          if(body.units!==undefined){if(!['fahrenheit','celsius'].includes(body.units))throw new Error('Choose Fahrenheit or Celsius.');config.units=body.units;}
          if(body.location!==undefined){const l=body.location;if(!l||typeof l.name!=='string'||typeof l.latitude!=='number'||!Number.isFinite(l.latitude)||Math.abs(l.latitude)>90||typeof l.longitude!=='number'||!Number.isFinite(l.longitude)||Math.abs(l.longitude)>180)throw new Error('Choose a valid weather location.');config.location={name:l.name.slice(0,160),latitude:l.latitude,longitude:l.longitude};}
          if(JSON.stringify(config)!==JSON.stringify(data.config)){const zoneChanged=config.timezone!==data.config.timezone;data.config=config;sync.lastAttempt=null;save();publish(zoneChanged?['settings','chores']:['settings']);}return send(res,200,{ok:true});
        }
      }
      return send(res,404,{error:'Not found.'});
    }
    if(req.method!=='GET'&&req.method!=='HEAD')return send(res,405,{error:'Method not allowed.'});
    const files={'/':'index.html','/index.html':'index.html','/style.css':'style.css','/app.js':'app.js','/setup.html':'setup.html','/styles/controls.css':'styles/controls.css','/styles/controls.js':'styles/controls.js','/styles/fui-cyan.css':'styles/fui-cyan.css','/styles/fui-cinematic.css':'styles/fui-cinematic.css','/styles/fui-amber.css':'styles/fui-amber.css','/styles/ocean.css':'styles/ocean.css','/styles/ocean-phone.css':'styles/ocean-phone.css','/styles/fui-motion.css':'styles/fui-motion.css','/styles/fui-motion.js':'styles/fui-motion.js','/styles/fui-instruments.css':'styles/fui-instruments.css','/styles/fui-instruments.js':'styles/fui-instruments.js','/styles/fui-rails.css':'styles/fui-rails.css','/styles/fui-rails.js':'styles/fui-rails.js','/styles/fui-cyan-lively.css':'styles/fui-cyan-lively.css','/styles/fui-cinematic-lively.css':'styles/fui-cinematic-lively.css','/styles/fui-amber-lively.css':'styles/fui-amber-lively.css'};
    files['/styles/ocean-scene.js']='styles/ocean-scene.js';
    files['/styles/video-edge.css']='styles/video-edge.css';
    files['/oura.js']='oura.js';
    files['/oura.css']='oura.css';
    files['/surf.js']='surf.js';
    files['/surf.css']='surf.css';
    files['/styles/cyberpunk-retro.css']='styles/cyberpunk-retro.css';
    files['/styles/cyberpunk-retro-phone.css']='styles/cyberpunk-retro-phone.css';
    files['/styles/digital-rise.css']='styles/digital-rise.css';
    files['/styles/digital-rise-phone.css']='styles/digital-rise-phone.css';
    files['/styles/deep-sea.css']='styles/deep-sea.css';
    files['/styles/deep-sea-phone.css']='styles/deep-sea-phone.css';
    files['/styles/deep-sea-scene.js']='styles/deep-sea-scene.js';
    files['/media/deep-sea-loop.mp4']='media/deep-sea-loop.mp4';
    files['/media/deep-sea-poster.jpg']='media/deep-sea-poster.jpg';
    files['/styles/aquarium.css']='styles/aquarium.css';
    files['/styles/aquarium-phone.css']='styles/aquarium-phone.css';
    files['/styles/aquarium-scene.js']='styles/aquarium-scene.js';
    files['/media/aquarium-loop.mp4']='media/aquarium-loop.mp4';
    files['/media/aquarium-poster.jpg']='media/aquarium-poster.jpg';
    files['/styles/digital-rise-scene.js']='styles/digital-rise-scene.js';
    files['/media/digital-rise-loop.mp4']='media/digital-rise-loop.mp4';
    files['/media/digital-rise-poster.jpg']='media/digital-rise-poster.jpg';
    files['/styles/cyberpunk-scene.js']='styles/cyberpunk-scene.js';
    files['/media/cyberpunk-retro-loop.mp4']='media/cyberpunk-retro-loop.mp4';
    files['/media/cyberpunk-retro-poster.jpg']='media/cyberpunk-retro-poster.jpg';
    files['/media/ocean.mp4']='media/ocean.mp4';
    files['/media/ocean-tint-baked-half-blur25.mp4']='media/ocean-tint-baked-half-blur25.mp4';
    files['/media/ocean-poster.jpg']='media/ocean-poster.jpg';
    // Versioned full-resolution media; no wildcard file serving.
    for(const style of ['ocean','cyberpunk-retro','digital-rise','deep-sea','aquarium','aquarium-static']) {
      files['/media/fullres-v1/'+style+'-loop.mp4']='media/fullres-v1/'+style+'-loop.mp4';
      files['/media/fullres-v1/'+style+'-poster.jpg']='media/fullres-v1/'+style+'-poster.jpg';
    }
    const filename=files[url.pathname];if(!filename)return send(res,404,{error:'Not found.'});
    const file=path.join(ROOT,'public',filename);if(!fs.existsSync(file))return send(res,503,{error:'The local interface is being prepared.'});
    const contentType=filename.endsWith('.css')?'text/css; charset=utf-8':filename.endsWith('.js')?'text/javascript; charset=utf-8':filename.endsWith('.mp4')?'video/mp4':filename.endsWith('.jpg')?'image/jpeg':'text/html; charset=utf-8';
    headers(res);await streamStaticFile(req,res,file,contentType);
  }
  const server=http.createServer((req,res)=>{handle(req,res).catch(e=>{if(!res.headersSent)send(res,e.status||400,{error:e.response?'The external service could not complete this request.':text(e.message||'Request failed.',200)});else res.end();});});
  server.requestTimeout=120000;server.headersTimeout=15000;
  await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(port,'127.0.0.1',resolve);});
  origin=`http://127.0.0.1:${server.address().port}`;
  if(phone) {
    try {phoneControl=await createPhoneServer({...phone,store,publicDirectory:path.join(ROOT,'public'),clock:phoneClock,getChores:()=>{normalizeChores();return {timezone:data.config.timezone,chores:data.chores};},mutateChores,getDisplay:()=>data.config.display,mutateDisplay,getWeatherStatus:weatherStatus,getOura:()=>oura.summary(),refreshOura:()=>oura.refresh(true),onDevicesChanged:()=>publish(['phones'])});}
    catch(error){await new Promise(resolve=>{server.close(resolve);server.closeIdleConnections();});throw error;}
  }
  const timer=setInterval(()=>{normalizeChores();for(const [key,s] of sessions)if(s.expires<Date.now()){sessions.delete(key);changeEvents.closeSession(key);}},60000);timer.unref();
  const ouraTimer=setInterval(()=>{void oura.refresh(false).catch(()=>{});},15*60000);ouraTimer.unref();
  void oura.refresh(false).catch(()=>{});
  return {server,origin,phoneOrigin:phoneControl?.origin||null,close:async()=>{clearInterval(timer);clearInterval(ouraTimer);oura.close?.();changeEvents.shutdown();await Promise.all([new Promise(resolve=>{server.close(resolve);server.closeIdleConnections();}),phoneControl?.close()]);}};
}
if(process.argv[1]&&fileURLToPath(import.meta.url)===path.resolve(process.argv[1])) {
  try {
    const phoneHost=defaultPhoneHost();
    const app=await createMirror({port:Number(process.env.MIRROR_PORT||8792),...(phoneHost?{phone:{host:phoneHost,port:Number(process.env.MIRROR_PHONE_PORT||8793)}}:{})});
    console.log(`Family Mirror running at ${app.origin}`);
    console.log('Google setup and the mirror display stay local to this computer.');
    console.log(app.phoneOrigin?`Phone chores available at ${app.phoneOrigin}/phone. Pair a phone in mirror settings.`:'Phone control is unavailable until a home-network address is configured.');
    for(const sig of ['SIGINT','SIGTERM'])process.on(sig,async()=>{await app.close();process.exit(0);});
  }catch(error){console.error(error.code==='EADDRINUSE'?'The mirror is already running, or port 8792 is in use.':'The mirror could not start. Check Node.js and your private app-data folder permissions.');process.exit(1);}
}
