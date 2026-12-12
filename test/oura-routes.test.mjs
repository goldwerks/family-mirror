import test from 'node:test';
import assert from 'node:assert/strict';
import {createMirror} from '../server.mjs';

class MemoryStore {
  values={};
  read(name,fallback){return structuredClone(this.values[name]??fallback);}
  write(name,value){this.values[name]=structuredClone(value);}
}

test('Oura setup is local and CSRF protected; paired phones receive only summaries',async()=>{
  const store=new MemoryStore();
  const app=await createMirror({port:0,store,phone:{host:'127.0.0.1',port:0},fetchImpl:async()=>{throw new Error('No external request expected');}});
  try {
    const localOrigin=app.origin.replace('127.0.0.1','localhost');
    const response=await fetch(localOrigin+'/api/state');
    const cookie=response.headers.get('set-cookie').split(';')[0],state=await response.json();
    const get=p=>fetch(localOrigin+p,{headers:{Cookie:cookie}});
    const post=(p,body,extra={})=>fetch(localOrigin+p,{method:'POST',headers:{Cookie:cookie,Origin:localOrigin,'Content-Type':'application/json','X-CSRF-Token':state.csrfToken,...extra},body:JSON.stringify(body)});
    assert.equal((await fetch(app.origin+'/api/oura')).status,401);
    assert.equal((await fetch(app.phoneOrigin+'/api/oura')).status,401);
    assert.equal((await post('/api/oura/client',{clientId:'test-client',clientSecret:'very-private-test-secret'},{'X-CSRF-Token':'wrong'})).status,403);
    const configured=await post('/api/oura/client',{clientId:'test-client',clientSecret:'very-private-test-secret'});
    assert.equal(configured.status,200);
    const publicState=await (await get('/api/oura')).text();
    assert.equal(JSON.parse(publicState).configured,true);
    assert.doesNotMatch(publicState,/test-client|very-private-test-secret|clientSecret|refresh_token/);
    const start=await post('/api/oura/connect',{label:'Person A'});
    assert.equal(start.status,200);
    const auth=new URL((await start.json()).url);
    assert.equal(auth.origin,'https://cloud.ouraring.com');
    assert.equal(auth.searchParams.get('redirect_uri'),localOrigin+'/oauth/oura/callback');
    assert.equal(auth.searchParams.get('scope'),'daily');
    assert.equal(auth.searchParams.get('code_challenge_method'),'S256');
    const badCallback=await fetch(localOrigin+'/oauth/oura/callback?state=wrong&code=invalid',{redirect:'manual',headers:{Cookie:cookie}});
    assert.equal(badCallback.status,303);assert.equal(badCallback.headers.get('location'),'/?oura=invalid');
    assert.equal((await post('/api/google/client',{credential:{installed:{client_id:'test.apps.googleusercontent.com',client_secret:'fake-google-secret'}}})).status,200);
    const google=new URL((await (await post('/api/google/connect',{})).json()).url);
    assert.equal(google.searchParams.get('redirect_uri'),localOrigin+'/oauth/callback');
    const code=(await (await post('/api/phone/code',{})).json()).code;
    const pair=await fetch(app.phoneOrigin+'/api/pair',{method:'POST',headers:{Origin:app.phoneOrigin,'Content-Type':'application/json'},body:JSON.stringify({code,name:'Test phone'})});
    const phoneCookie=pair.headers.get('set-cookie').split(';')[0],phoneState=await pair.json();
    const paired=await fetch(app.phoneOrigin+'/api/oura',{headers:{Cookie:phoneCookie}});
    assert.equal(paired.status,200);assert.doesNotMatch(await paired.text(),/very-private-test-secret|test-client|refresh_token/);
    for(const p of ['/api/oura/client','/api/oura/connect','/api/oura/disconnect','/oauth/oura/callback','/oura.dat']) {
      assert.equal((await fetch(app.phoneOrigin+p,{headers:{Cookie:phoneCookie}})).status,404,p);
    }
    const denied=await fetch(app.phoneOrigin+'/api/oura/refresh',{method:'POST',headers:{Cookie:phoneCookie,Origin:app.phoneOrigin,'Content-Type':'application/json'},body:'{}'});
    assert.equal(denied.status,403);
    const refresh=await fetch(app.phoneOrigin+'/api/oura/refresh',{method:'POST',headers:{Cookie:phoneCookie,Origin:app.phoneOrigin,'Content-Type':'application/json','X-CSRF-Token':phoneState.csrfToken},body:'{}'});
    assert.equal(refresh.status,200);
    assert.equal((await fetch(app.phoneOrigin+'/api/oura',{headers:{Cookie:phoneCookie,Origin:'https://outside.example'}})).status,403);
  } finally {await app.close();}
});
