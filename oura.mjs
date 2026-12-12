import {createHash,randomBytes,randomUUID} from 'node:crypto';

// Oura OAuth and API v2: https://cloud.ouraring.com/docs/authentication
// https://cloud.ouraring.com/v2/docs . Required daily summaries plus optional sleep/stress.
export const OURA_REDIRECT_URI='http://localhost:8792/oauth/oura/callback';
const AUTHORIZE='https://cloud.ouraring.com/oauth/authorize';
const TOKEN='https://api.ouraring.com/oauth/token';
const API='https://api.ouraring.com/v2/usercollection/';
const USER_AGENT='FamilyMirror/1.0 (Oura daily dashboard)';
const CACHE_MS=15*60_000,FORCE_MS=60_000,PENDING_MS=10*60_000,MAX_ACCOUNTS=2;
const WAKEUPS_POLICY='graph-5min-v1';
const ERRORS={unavailable:'Oura is temporarily unavailable.',reconnect:'Reconnect this Oura account.',scope:'Allow daily summaries when connecting Oura.',forbidden:'Oura daily data is unavailable. Check account access and membership.',rate_limited:'Oura asked us to wait before refreshing.',storage:'Oura credentials could not be saved. Reconnect this account.'};
const plain=value=>value!==null&&typeof value==='object'&&!Array.isArray(value);
const text=(value,max)=>typeof value==='string'&&value.length>0&&value.length<=max&&!/[\x00-\x1f\x7f]/.test(value);
const instant=value=>Number.isFinite(value)&&value>=0?value:null;
const iso=value=>value===null?null:new Date(value).toISOString();
const day=value=>typeof value==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(value)&&Number.isFinite(Date.parse(value))&&new Date(value+'T00:00:00Z').toISOString().slice(0,10)===value;
const addDays=(value,days)=>new Date(Date.parse(value+'T00:00:00Z')+days*86400_000).toISOString().slice(0,10);
const failure=code=>Object.assign(new Error(ERRORS[code]||ERRORS.unavailable),{code:Object.hasOwn(ERRORS,code)?code:'unavailable'});
const inputError=message=>Object.assign(new Error(message),{code:'invalid_input'});
const labelKey=value=>value.toLocaleLowerCase('en-US');
function validRedirect(value) {
  if(typeof value!=='string')return false;
  try {const u=new URL(value);return u.protocol==='http:'&&u.hostname==='localhost'&&!u.username&&!u.password&&u.pathname==='/oauth/oura/callback'&&!u.search&&!u.hash&&!!u.port&&u.href===value;}catch{return false;}
}

function metric(value,key,max) {
  if(!plain(value)||!day(value.day))return null;
  const number=value[key];
  if(number!==null&&(!Number.isInteger(number)||number<0||number>max))return null;
  return {day:value.day,[key]:number};
}
const seconds=value=>Number.isInteger(value)&&value>=0&&value<=86400?value:null;
function sleepMetric(value) {
  if(!plain(value)||!day(value.day))return null;
  const valid=value.wakeupsPolicy===WAKEUPS_POLICY&&Number.isInteger(value.wakeups)&&value.wakeups>=0&&value.wakeups<=1440&&value.epochSeconds===300;
  return {day:value.day,wakeups:valid?value.wakeups:null,epochSeconds:valid?value.epochSeconds:null,totalSleepSeconds:seconds(value.totalSleepSeconds),wakeupsPolicy:WAKEUPS_POLICY};
}
function stressMetric(value) {
  if(!plain(value)||!day(value.day))return null;
  let stressSeconds=seconds(value.stressSeconds),recoverySeconds=seconds(value.recoverySeconds);
  if(stressSeconds!==null&&recoverySeconds!==null&&stressSeconds+recoverySeconds>86400)stressSeconds=recoverySeconds=null;
  return {day:value.day,stressSeconds,recoverySeconds,summary:['restored','normal','stressful'].includes(value.summary)?value.summary:null};
}
function sleepPeriod(row,at) {
  if(!plain(row)||row.type!=='long_sleep'||!day(row.day))return null;
  const timestamp=value=>typeof value==='string'&&value.length<=64&&/T.*(?:Z|[+-]\d{2}:\d{2})$/.test(value)?Date.parse(value):NaN;
  const start=timestamp(row.bedtime_start),end=timestamp(row.bedtime_end),duration=(end-start)/1000;
  if(!Number.isFinite(duration)||duration<=10800||duration>86400||end>at)return null;
  return {row,end,duration};
}
function sleepEstimate(period) {
  const row=period.row;
  // Count graph-scale wake segments, not 30-second micro-awakenings. The app-aligned
  // five-minute field is transitional; use regular five-minute stages if absent/invalid.
  // PublicModifiedSleepModel: 1 deep, 2 light, 3 REM, 4 awake.
  // https://cloud.ouraring.com/v2/static/json/openapi-1.43.json
  let wakeups=null,epochSeconds=null;
  for(const [field,epoch]of [['app_sleep_phase_5_min',300],['sleep_phase_5_min',300]]) {
    const phases=row[field];
    if(typeof phases!=='string'||!phases.length||phases.length>86400/epoch||!/^[1-4]+$/.test(phases)||!/[1-3]/.test(phases))continue;
    const first=phases.search(/[1-3]/),last=phases.search(/[1-3]4*$/);
    wakeups=(phases.slice(first,last+1).match(/4+/g)||[]).length;epochSeconds=epoch;break;
  }
  const duration=seconds(row.total_sleep_duration);
  return {day:row.day,wakeups,epochSeconds,totalSleepSeconds:duration!==null&&duration<=period.duration?duration:null,wakeupsPolicy:WAKEUPS_POLICY};
}
function tokens(value,now) {
  if(!plain(value)||!text(value.access_token,8192)||!text(value.refresh_token,8192)||String(value.token_type).toLowerCase()!=='bearer'||!Number.isFinite(value.expires_in)||value.expires_in<=0||value.expires_in>366*86400)throw failure('unavailable');
  // Oura also returns extapi:daily; keep the request scope daily and match exact grants.
  // Compatibility report: https://github.com/davidmosiah/oura-mcp/blob/main/CHANGELOG.md
  if(value.scope!==undefined&&(typeof value.scope!=='string'||value.scope.length>1024||!value.scope.split(/\s+/).some(scope=>scope==='daily'||scope==='extapi:daily')))throw failure('scope');
  return {accessToken:value.access_token,refreshToken:value.refresh_token,expiresAt:now+value.expires_in*1000};
}

export function createOura({store,fetchImpl=globalThis.fetch,clock=()=>Date.now(),getTimezone=()=> 'America/Los_Angeles',onChange=()=>{}}={}) {
  if(!store||typeof store.read!=='function'||typeof store.write!=='function')throw inputError('Private storage is required.');
  let saved=store.read('oura.dat',{version:1,client:null,accounts:[]},true);
  let client=plain(saved?.client)&&text(saved.client.clientId,512)&&text(saved.client.clientSecret,2048)?{clientId:saved.client.clientId,clientSecret:saved.client.clientSecret}:null;
  let accounts=[];
  for(const candidate of (Array.isArray(saved?.accounts)?saved.accounts:[]).slice(0,MAX_ACCOUNTS)) {
    if(!plain(candidate)||!text(candidate.id,128)||!text(candidate.label,40)||accounts.some(a=>a.id===candidate.id||labelKey(a.label)===labelKey(candidate.label)))continue;
    const t=candidate.tokens;
    const validTokens=plain(t)&&text(t.accessToken,8192)&&text(t.refreshToken,8192)&&instant(t.expiresAt)!==null;
    // Suppress old-resolution counts immediately, but retain duration and all other
    // metrics. The first serialized refresh persists this marker even on failure.
    const migrateWakeups=plain(candidate.sleep)&&day(candidate.sleep.day)&&candidate.sleep.wakeupsPolicy!==WAKEUPS_POLICY;
    accounts.push({id:candidate.id,label:candidate.label,tokens:validTokens?{accessToken:t.accessToken,refreshToken:t.refreshToken,expiresAt:t.expiresAt}:null,
      readiness:metric(candidate.readiness,'score',100),activity:metric(candidate.activity,'steps',10_000_000),lastSync:instant(candidate.lastSync),
      sleep:sleepMetric(candidate.sleep),sleepScore:metric(candidate.sleepScore,'score',100),stress:stressMetric(candidate.stress),
      ...Object.fromEntries(['sleep','sleepScore','stress'].flatMap(key=>[[key+'LastSync',instant(candidate[key+'LastSync'])],[key+'ErrorCode',Object.hasOwn(ERRORS,candidate[key+'ErrorCode'])?candidate[key+'ErrorCode']:null]])),
      lastAttempt:migrateWakeups?null:instant(candidate.lastAttempt),needsReconnect:!validTokens||candidate.needsReconnect===true,
      errorCode:Object.hasOwn(ERRORS,candidate.errorCode)?candidate.errorCode:null,revision:0});
  }
  saved=null;
  let closed=false,epoch=0,refreshing=null,lastForce=null;
  const pending=new Map(),controllers=new Set();
  const now=()=>Number(clock());
  const assertOpen=()=>{if(closed)throw inputError('Oura is closed.');};
  const zone=()=>{try {const z=getTimezone();new Intl.DateTimeFormat('en-CA',{timeZone:z}).format(new Date(0));return z;}catch{return 'America/Los_Angeles';}};
  const today=()=>new Intl.DateTimeFormat('en-CA',{timeZone:zone(),year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(now()));
  function persist() {
    try {store.write('oura.dat',{version:1,client,accounts:accounts.map(({revision,...account})=>account)},true);}
    catch {throw failure('storage');}
  }
  function changed() {try {onChange();}catch {/* A subscriber must not interrupt token persistence. */}}
  function summary() {
    const date=today(),at=now();
    const freshness=(item,synced,error)=>({day:item?.day??null,current:item?.day===date,stale:!!item&&(item.day!==date||error!==null||synced===null||at-synced>CACHE_MS*2)});
    const project=(account,key,field)=>({[field]:account[key]?.[field]??null,...freshness(account[key],account.lastSync,account.errorCode)});
    const optional=(account,key,fields)=>({...Object.fromEntries(fields.map(field=>[field,account[key]?.[field]??null])),...freshness(account[key],account[key+'LastSync'],account[key+'ErrorCode']??account.errorCode)});
    const optionalError=(account,key)=>account[key+'ErrorCode']?(key==='stress'?'Daytime stress data is unavailable. Check Oura access and try again.':'Sleep data is temporarily unavailable.'):null;
    const due=accounts.filter(a=>!a.needsReconnect).map(a=>a.lastAttempt===null?at:Math.max(at,a.lastAttempt+CACHE_MS));
    return {configured:!!client,timezone:zone(),today:date,accounts:accounts.map(a=>({id:a.id,label:a.label,needsReconnect:a.needsReconnect,error:a.errorCode?ERRORS[a.errorCode]:null,errorCode:a.errorCode,lastSync:iso(a.lastSync),readiness:project(a,'readiness','score'),activity:project(a,'activity','steps'),sleep:optional(a,'sleep',['wakeups','epochSeconds','totalSleepSeconds']),sleepScore:optional(a,'sleepScore',['score']),stress:optional(a,'stress',['stressSeconds','recoverySeconds','summary']),sleepError:optionalError(a,'sleep'),sleepScoreError:optionalError(a,'sleepScore'),stressError:optionalError(a,'stress')})),nextRefreshAt:due.length?iso(Math.min(...due)):null};
  }
  async function request(url,options={}) {
    if(closed)throw failure('unavailable');
    const controller=new AbortController();controllers.add(controller);
    const timeout=setTimeout(()=>controller.abort(),20_000);timeout.unref?.();
    try {
      const response=await fetchImpl(url,{...options,redirect:'error',signal:controller.signal,headers:{'User-Agent':USER_AGENT,Accept:'application/json',...options.headers}});
      if(!response.ok){
        if(response.status===401)throw failure('reconnect');
        if(response.status===403)throw failure('forbidden');
        if(response.status===429)throw failure('rate_limited');
        if(url===TOKEN&&response.status===400)throw failure('reconnect');
        throw failure('unavailable');
      }
      if(Number(response.headers.get('content-length'))>1_048_576)throw failure('unavailable');
      const reader=response.body?.getReader();let contents='';
      if(reader){
        let size=0;const decoder=new TextDecoder();
        try {for(;;){const {value,done}=await reader.read();if(done)break;size+=value.byteLength;if(size>1_048_576){await reader.cancel();throw failure('unavailable');}contents+=decoder.decode(value,{stream:true});}contents+=decoder.decode();}
        finally {reader.releaseLock();}
      } else contents=await response.text();
      if(contents.length>1_048_576)throw failure('unavailable');
      const value=JSON.parse(contents);if(!plain(value))throw failure('unavailable');return value;
    }catch(error){throw failure(error?.code);}
    finally {clearTimeout(timeout);controllers.delete(controller);}
  }
  function tokenRequest(parameters,credentials) {
    return request(TOKEN,{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams({...parameters,client_id:credentials.clientId,client_secret:credentials.clientSecret}).toString()}).then(value=>tokens(value,now()));
  }
  async function daily(accessToken,kind,date) {
    const key=kind==='daily_readiness'?'score':'steps',max=key==='score'?100:10_000_000;
    let cursor=null,best=null;const seen=new Set();
    for(let page=0;page<4;page++) {
      const url=new URL(API+kind);url.searchParams.set('start_date',addDays(date,-7));url.searchParams.set('end_date',addDays(date,1));url.searchParams.set('fields','day,'+key);
      if(cursor)url.searchParams.set('next_token',cursor);
      const body=await request(url.toString(),{headers:{Authorization:'Bearer '+accessToken}});
      if(!Array.isArray(body.data)||body.data.length>1000)throw failure('unavailable');
      for(const row of body.data){const item=metric(row,key,max);if(item&&item.day<=date&&item.day>=addDays(date,-7)&&(!best||item.day>best.day))best=item;}
      if(body.next_token===null||body.next_token===undefined||body.next_token==='')return best;
      if(!text(body.next_token,2048)||seen.has(body.next_token))throw failure('unavailable');
      cursor=body.next_token;seen.add(cursor);
    }
    throw failure('unavailable');
  }
  async function extraDaily(accessToken,kind,date) {
    const fields=kind==='sleep'?'day,type,bedtime_start,bedtime_end,total_sleep_duration,app_sleep_phase_5_min,sleep_phase_5_min':kind==='daily_sleep'?'day,score':'day,stress_high,recovery_high,day_summary';
    const from=addDays(date,-7),at=now();let cursor=null,best=null;const seen=new Set();
    for(let page=0;page<4;page++) {
      const url=new URL(API+kind);url.searchParams.set('start_date',from);url.searchParams.set('end_date',addDays(date,1));url.searchParams.set('fields',fields);
      if(cursor)url.searchParams.set('next_token',cursor);
      const body=await request(url.toString(),{headers:{Authorization:'Bearer '+accessToken}});
      if(!Array.isArray(body.data)||body.data.length>1000)throw failure('unavailable');
      for(const row of body.data) {
        if(!plain(row)||!day(row.day)||row.day<from||row.day>date)continue;
        if(kind==='sleep') {
          const period=sleepPeriod(row,at);if(!period)continue;
          if(!best||row.day>best.row.day||row.day===best.row.day&&(period.duration>best.duration||period.duration===best.duration&&period.end>best.end))best=period;
        } else {
          const item=kind==='daily_sleep'?metric(row,'score',100):stressMetric({day:row.day,stressSeconds:row.stress_high,recoverySeconds:row.recovery_high,summary:row.day_summary});
          if(item&&(!best||item.day>best.day))best=item;
        }
      }
      if(body.next_token===null||body.next_token===undefined||body.next_token==='')return kind==='sleep'?(best?sleepEstimate(best):null):best;
      if(!text(body.next_token,2048)||seen.has(body.next_token))throw failure('unavailable');
      cursor=body.next_token;seen.add(cursor);
    }
    throw failure('unavailable');
  }
  async function readings(accessToken,date) {
    // Sequential requests make disconnect/close cancellation predictable and keep load small.
    const readiness=await daily(accessToken,'daily_readiness',date);
    const activity=await daily(accessToken,'daily_activity',date);
    const optional=await Promise.all([['sleep','sleep'],['sleepScore','daily_sleep'],['stress','daily_stress']].map(async([key,kind])=>{
      try{return {key,value:await extraDaily(accessToken,kind,date),errorCode:null};}
      catch(error){return {key,value:null,errorCode:Object.hasOwn(ERRORS,error.code)?error.code:'unavailable'};}
    }));
    return {readiness,activity,optional};
  }
  function applyOptional(account,results) {
    for(const {key,value,errorCode}of results) {
      account[key+'ErrorCode']=errorCode;
      if(errorCode===null){account[key]=value;account[key+'LastSync']=now();}
      else {account[key]??=null;account[key+'LastSync']??=null;}
    }
  }
  const live=(account,revision,version)=>!closed&&epoch===version&&accounts.includes(account)&&account.revision===revision;
  function configure(value) {
    assertOpen();
    if(!plain(value)||Object.keys(value).some(k=>!['clientId','clientSecret'].includes(k))||!text(value.clientId,512)||!text(value.clientSecret,2048))throw inputError('Enter a valid Oura client ID and client secret.');
    const next={clientId:value.clientId.trim(),clientSecret:value.clientSecret.trim()};
    if(!next.clientId||!next.clientSecret)throw inputError('Enter a valid Oura client ID and client secret.');
    if(client&&client.clientId===next.clientId&&client.clientSecret===next.clientSecret)return summary();
    if(accounts.length)throw inputError('Disconnect Oura accounts before changing the application credentials.');
    const old=client;client=next;try{persist();}catch(error){client=old;throw error;}
    epoch++;pending.clear();changed();return summary();
  }
  function begin({sessionId,label,redirectUri}={}) {
    assertOpen();if(!client)throw inputError('Configure the Oura application first.');
    if(!text(sessionId,512)||!text(label,40)||!label.trim()||!validRedirect(redirectUri))throw inputError('Use a valid label and the configured localhost callback address.');
    for(const [state,p] of pending)if(p.expiresAt<=now())pending.delete(state);
    if(pending.size>=20)throw inputError('Too many pending Oura connections. Try again later.');
    label=label.trim();const existing=accounts.find(a=>labelKey(a.label)===labelKey(label));
    if(!existing&&accounts.length>=MAX_ACCOUNTS)throw inputError('At most two Oura accounts can be connected.');
    const state=randomBytes(32).toString('base64url'),verifier=randomBytes(48).toString('base64url'),expiresAt=now()+PENDING_MS;
    pending.set(state,{sessionId,label,redirectUri,verifier,expiresAt,epoch,existingId:existing?.id??null,revision:existing?.revision??null});
    const url=new URL(AUTHORIZE);for(const [key,value]of Object.entries({response_type:'code',client_id:client.clientId,redirect_uri:redirectUri,scope:'daily',state,code_challenge:createHash('sha256').update(verifier).digest('base64url'),code_challenge_method:'S256'}))url.searchParams.set(key,value);
    return {url:url.toString(),expiresAt:iso(expiresAt)};
  }
  async function callback({sessionId,state,code,error,redirectUri}={}) {
    if(closed||!text(state,128)||!text(sessionId,512))return {status:'invalid'};
    const p=pending.get(state);
    if(!p||p.sessionId!==sessionId||p.redirectUri!==redirectUri)return {status:'invalid'};
    pending.delete(state);
    if(p.expiresAt<=now()||p.epoch!==epoch)return {status:'invalid'};
    if(error!==undefined&&error!==null)return {status:error==='access_denied'?'denied':'failed'};
    if(!text(code,4096))return {status:'invalid'};
    const version=epoch,credentials={...client};
    try {
      const authorized=await tokenRequest({grant_type:'authorization_code',code,redirect_uri:p.redirectUri,code_verifier:p.verifier},credentials);
      const result=await readings(authorized.accessToken,today());
      if(closed||version!==epoch)return {status:'invalid'};
      const existing=accounts.find(a=>a.id===p.existingId);
      if(p.existingId&&(!existing||existing.revision!==p.revision))return {status:'invalid'};
      if(!existing&&accounts.some(a=>labelKey(a.label)===labelKey(p.label)))return {status:'invalid'};
      if(!existing&&accounts.length>=MAX_ACCOUNTS)return {status:'limit'};
      const account={id:existing?.id??randomUUID(),label:p.label,tokens:authorized,readiness:result.readiness,activity:result.activity,lastSync:now(),lastAttempt:now(),needsReconnect:false,errorCode:null,revision:(existing?.revision??0)+1};
      applyOptional(account,result.optional);
      const old=accounts;accounts=existing?accounts.map(a=>a===existing?account:a):[...accounts,account];
      try{persist();}catch(e){accounts=old;throw e;}
      changed();return {status:'connected',accountId:account.id};
    }catch(e){return {status:e.code==='scope'?'scope':'failed'};}
  }
  async function refreshAccount(account) {
    const version=epoch,revision=account.revision,credentials={...client};
    if(!live(account,revision,version)||account.needsReconnect)return;
    account.lastAttempt=now();let refreshed=false;
    async function rotate() {
      // Mark the single-use token consumed before sending it. A crash/timeout must
      // never replay it after restart; success replaces this state immediately.
      const previous=account.tokens.refreshToken;
      account.needsReconnect=true;account.errorCode='reconnect';persist();
      const next=await tokenRequest({grant_type:'refresh_token',refresh_token:previous},credentials);
      if(!live(account,revision,version))return false;
      account.tokens=next;account.needsReconnect=false;account.errorCode=null;
      try{persist();}catch(e){account.needsReconnect=true;account.errorCode='storage';throw e;}
      refreshed=true;return true;
    }
    try {
      if(!account.tokens||account.tokens.expiresAt<=now()+60_000){if(!await rotate())return;}
      let data;
      try {data=await readings(account.tokens.accessToken,today());}
      catch(e){if(e.code!=='reconnect'||refreshed)throw e;if(!await rotate())return;data=await readings(account.tokens.accessToken,today());}
      if(!live(account,revision,version))return;
      account.readiness=data.readiness;account.activity=data.activity;account.lastSync=now();account.errorCode=null;account.needsReconnect=false;applyOptional(account,data.optional);persist();return true;
    }catch(e){
      if(!live(account,revision,version))return;
      account.errorCode=Object.hasOwn(ERRORS,e.code)?e.code:'unavailable';
      if(['reconnect','scope','storage'].includes(account.errorCode))account.needsReconnect=true;
      try{persist();}catch{account.errorCode='storage';account.needsReconnect=true;}
      return true;
    }
  }
  function refresh(force=false) {
    assertOpen();if(refreshing)return refreshing;
    if(!client||!accounts.length)return Promise.resolve(summary());
    if(force&&lastForce!==null&&now()-lastForce<FORCE_MS)return Promise.resolve(summary());
    const eligible=accounts.filter(a=>!a.needsReconnect&&(force||a.lastAttempt===null||now()-a.lastAttempt>=CACHE_MS));
    if(!eligible.length)return Promise.resolve(summary());
    if(force)lastForce=now();
    refreshing=(async()=>{
      const updated=[];
      for(const account of eligible){if(closed)break;if(await refreshAccount(account))updated.push(account);}
      // Persist each account (and token rotation) immediately, but publish one
      // complete batch so clients do not fetch and render an intermediate pair.
      // Removed/replaced accounts and a closed service have nothing left to publish.
      if(!closed&&updated.some(account=>accounts.includes(account)))changed();
      return summary();
    })().finally(()=>{refreshing=null;});
    return refreshing;
  }
  function disconnect(id) {
    assertOpen();if(!text(id,128))throw inputError('Choose an Oura account.');
    const account=accounts.find(a=>a.id===id);if(!account)return summary();
    const old=accounts;accounts=accounts.filter(a=>a!==account);try{persist();}catch(e){accounts=old;throw e;}
    account.revision++;for(const [state,p]of pending)if(p.existingId===id||labelKey(p.label)===labelKey(account.label))pending.delete(state);
    changed();return summary();
  }
  function close(){closed=true;epoch++;pending.clear();for(const controller of controllers)controller.abort();}
  return {configure,begin,callback,summary,refresh,disconnect,close};
}
