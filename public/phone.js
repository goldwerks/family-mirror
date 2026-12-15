(() => {
  'use strict';
  const $ = selector => document.querySelector(selector);
  let state = {paired:false,chores:[],timezone:'America/Los_Angeles'}, online = false, busy = false, refreshing = false;
  let filter = 'ready', editingId = null, editorSnapshot = null, suspendedEditor = false, lastList = '', deleteConfirmed = false, forgetConfirmed = false, toastTimer, mutationVersion = 0;
  let page='chores',lastBrightness=1;
  let liveSource=null,recoveryTimer=null,changeTimer=null,refreshQueued=false,pageActive=true,pairingKnown=false;
  const node = (tag, className, text) => {const element=document.createElement(tag);if(className)element.className=className;if(text!==undefined)element.textContent=text;return element;};
  const dateFormats=new Map();
  const choreLabels=new Map();
  let nextChoreReveal=Infinity;
  function dateFormat(options) {const key=JSON.stringify(options);if(!dateFormats.has(key)){if(dateFormats.size>=24)dateFormats.delete(dateFormats.keys().next().value);dateFormats.set(key,new Intl.DateTimeFormat('en-US',options));}return dateFormats.get(key);}
  function setText(selector,value) {const element=$(selector),text=String(value);if(element.textContent!==text)element.textContent=text;}
  const interval = chore => chore?.repeat === 'daily' ? 1 : chore?.repeat === 'weekly' ? 7 : chore?.repeat === 'interval' ? Number(chore.intervalDays) || 0 : 0;
  const waiting = chore => Boolean(chore.done && interval(chore) && chore.nextDueAt);
  const deferred = (chore,now) => waiting(chore) && Date.parse(chore.nextDueAt)-now>86400000;
  const category = chore => waiting(chore) ? 'timers' : chore.done ? 'finished' : 'ready';
  function day(value=new Date()) {const parts=Object.fromEntries(dateFormat({timeZone:state.timezone,year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date(value)).map(p=>[p.type,p.value]));return `${parts.year}-${parts.month}-${parts.day}`;}
  function dateLabel(key) {return dateFormat({timeZone:'UTC',month:'short',day:'numeric'}).format(new Date(`${key}T12:00:00Z`));}
  function duration(ms) {const minutes=Math.max(1,Math.ceil(Math.abs(ms)/60000));if(minutes>=2880)return `${Math.ceil(minutes/1440)} days`;if(minutes>=60){const hours=Math.floor(minutes/60),rest=minutes%60;return `${hours}h${rest?` ${rest}m`:''}`;}return `${minutes}m`;}
  function repeatLabel(chore) {const days=interval(chore);return !days?'':days===1?'Daily':days===7?'Weekly':days%7===0?`Every ${days/7} weeks`:`Every ${days} days`;}
  function dueLabel(chore) {
    const next=Date.parse(chore.nextDueAt);
    if(interval(chore)&&Number.isFinite(next)){const left=next-Date.now();return left>0?`Next in ${duration(left)}`:left>-60000?'Due now':`Overdue ${duration(left)}`;}
    if(chore.done)return 'Finished';
    if(!chore.due)return interval(chore)?'Ready now':'Any time';
    const today=day();return chore.due===today?'Due today':chore.due<today?`Overdue · ${dateLabel(chore.due)}`:`Due ${dateLabel(chore.due)}`;
  }
  function message(selector,text) {const element=$(selector);setText(selector,text);if(element.hidden!==!text)element.hidden=!text;}
  function toast(text) {message('#toast',text);clearTimeout(toastTimer);toastTimer=setTimeout(()=>message('#toast',''),4500);}
  function connection(connected,text) {
    online=connected;$('.connection-bar').dataset.online=String(connected);
    setText('#connection-status',text || (state.paired?'Connected to your mirror':'Ready to pair'));
    $('#retry-connection').hidden=connected;
    updateDisabled();
  }
  function updateDisabled() {
    const locked=busy||!online||!state.paired;
    $('#add-chore').disabled=locked;$('#forget-phone').disabled=locked;
    $('#editor-fields').disabled=busy;$('#save-chore').disabled=locked;$('#delete-chore').disabled=locked;$('#close-editor').disabled=busy;
    $('#pair-submit').disabled=busy;$('#pair-code').disabled=busy;
    $('#mirror-settings-fields').disabled=locked;
    $('#phone-chores').querySelectorAll('button,input').forEach(element=>{element.disabled=locked;});
    $('#chores-panel').setAttribute('aria-busy',String(busy));
  }
  function unpair() {
    stopLiveUpdates();
    if($('#chore-editor').open){suspendedEditor=true;$('#chore-editor').close();}
    state={...state,paired:false,csrfToken:null,chores:[]};lastList='';
    window.dispatchEvent(new CustomEvent('mirror-data-session',{detail:{paired:false}}));
    render();
  }
  async function request(path,body) {
    const options={credentials:'same-origin',cache:'no-store',signal:AbortSignal.timeout(12000)};
    if(body!==undefined){options.method='POST';options.headers={'Content-Type':'application/json',...(state.csrfToken?{'X-CSRF-Token':state.csrfToken}:{})};options.body=JSON.stringify(body);}
    let response;
    try {response=await fetch(path,options);} catch {connection(false,'Can’t reach the mirror. Check home Wi-Fi and mirror power.');throw new Error(body===undefined?'The mirror is unavailable.':'Couldn’t confirm that change. Reconnect and refresh before trying again.');}
    let result;try{result=await response.json();}catch{connection(false,'The connection was interrupted. Tap Retry.');throw new Error('The mirror sent an unexpected response. Try refreshing.');}
    if(!response.ok){if(response.status===401){unpair();connection(true,'Pair this phone again to continue.');}else if(response.status>=500)connection(false,'The mirror is temporarily unavailable.');const error=new Error(result.error||'Could not complete the request.');error.status=response.status;throw error;}
    return result;
  }
  function acceptState(result) {
    pairingKnown=true;
    if(!result.paired){unpair();connection(true,'Ready to pair');return;}
    state={...state,...result};connection(true);render();
    window.dispatchEvent(new CustomEvent('mirror-data-session',{detail:{csrfToken:state.csrfToken,paired:true,timezone:state.timezone}}));
    if(suspendedEditor){suspendedEditor=false;$('#chore-editor').showModal();message('#editor-error','Your draft is still here. Review it before saving.');}
    openLiveUpdates();
  }
  async function refresh() {
    if(refreshing||busy){queueRefresh();return false;}
    refreshing=true;const version=mutationVersion;
    try{const result=await request('/api/state');if(version===mutationVersion&&!busy){acceptState(result);return true;}queueRefresh();return false;}
    catch(error){if(error.status!==401&&version===mutationVersion)connection(false,'Can’t reach the mirror. Check home Wi-Fi and mirror power.');scheduleRecovery();return false;}
    finally{refreshing=false;}
  }
  const liveAllowed=()=>pageActive&&!document.hidden;
  function stopLiveUpdates() {
    liveSource?.close();liveSource=null;
    if(recoveryTimer!==null)clearTimeout(recoveryTimer);
    if(changeTimer!==null)clearTimeout(changeTimer);
    recoveryTimer=changeTimer=null;refreshQueued=false;
  }
  function scheduleRecovery() {
    if(!liveAllowed()||recoveryTimer!==null||pairingKnown&&!state.paired)return;
    recoveryTimer=setTimeout(recoverConnection,60000);
  }
  async function recoverConnection() {
    recoveryTimer=null;
    if(!liveAllowed())return;
    liveSource?.close();liveSource=null;
    await refresh();
    if(!liveSource)scheduleRecovery();
  }
  function queueRefresh() {
    refreshQueued=true;
    if(liveAllowed()&&changeTimer===null)changeTimer=setTimeout(drainRefresh,0);
  }
  async function drainRefresh() {
    changeTimer=null;
    if(!liveAllowed()||!refreshQueued)return;
    if(busy||refreshing){changeTimer=setTimeout(drainRefresh,250);return;}
    refreshQueued=false;
    await refresh();
  }
  function openLiveUpdates() {
    if(!liveAllowed()||!state.paired||liveSource||recoveryTimer!==null)return;
    if(typeof EventSource!=='function'){scheduleRecovery();return;}
    let source;
    try{source=new EventSource('/api/events');}catch{scheduleRecovery();return;}
    liveSource=source;
    source.addEventListener('ready',()=>{if(liveSource!==source)return;if(recoveryTimer!==null)clearTimeout(recoveryTimer);recoveryTimer=null;queueRefresh();window.dispatchEvent(new CustomEvent('mirror-oura-change'));});
    source.addEventListener('change',event=>{
      if(liveSource!==source)return;
      try{const change=JSON.parse(event.data);if(Array.isArray(change.domains)){if(change.domains.some(domain=>domain==='chores'||domain==='display'||domain==='weather'))queueRefresh();if(change.domains.includes('oura'))window.dispatchEvent(new CustomEvent('mirror-oura-change'));}}catch{/* Ignore malformed notices. */}
    });
    source.addEventListener('error',()=>{
      if(liveSource!==source)return;
      source.close();liveSource=null;scheduleRecovery();
      // A single read detects revocation immediately. Failed reconnect attempts
      // are throttled by the recovery timer, including expired sessions.
      queueRefresh();
    });
    scheduleRecovery();
  }
  async function resumeConnection() {
    if(!liveAllowed())return;
    await refresh();
  }
  function pencil() {const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');svg.setAttribute('viewBox','0 0 16 16');svg.setAttribute('aria-hidden','true');svg.setAttribute('class','edit-mark');const path=document.createElementNS(svg.namespaceURI,'path');path.setAttribute('d','m3 10 7-7 3 3-7 7-4 1z M9 4l3 3');path.setAttribute('fill','none');path.setAttribute('stroke','currentColor');path.setAttribute('stroke-width','1.3');svg.append(path);return svg;}
  function checkMark() {const span=node('span','check-mark');span.setAttribute('aria-hidden','true');const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');svg.setAttribute('viewBox','0 0 16 16');const path=document.createElementNS(svg.namespaceURI,'path');path.setAttribute('d','m3 8 3 3 7-7');path.setAttribute('fill','none');path.setAttribute('stroke','currentColor');path.setAttribute('stroke-width','2');path.setAttribute('stroke-linecap','round');path.setAttribute('stroke-linejoin','round');svg.append(path);span.append(svg);return span;}
  function updateChoreLabels() {
    const now=Date.now(),today=day();
    if(now>=nextChoreReveal){render();return;}
    for(const {chore,label} of choreLabels.values()) {
      const text=dueLabel(chore);if(label.textContent!==text)label.textContent=text;
      const overdue=Boolean(!chore.done&&(chore.nextDueAt?Date.parse(chore.nextDueAt)<now:chore.due&&chore.due<today));
      if(label.classList.contains('overdue')!==overdue)label.classList.toggle('overdue',overdue);
    }
  }
  function render() {
    $('#pair-panel').hidden=state.paired;$('#chores-panel').hidden=!state.paired||page!=='chores';$('#add-chore').hidden=!state.paired||page!=='chores';
    $('#phone-tabs').hidden=!state.paired;$('#mirror-settings-panel').hidden=!state.paired||page!=='settings';setText('#page-title',page==='settings'&&state.paired?'Mirror settings':'Chores');
    document.querySelectorAll('[data-page]').forEach(button=>button.setAttribute('aria-pressed',String(button.dataset.page===page)));
    if($('#weather-notice'))message('#weather-notice',state.paired&&state.weather?.stale?'Mirror weather is showing the last available forecast (retrying every 30 min).':'');
    if(!state.paired){if($('#phone-chores').childElementCount)$('#phone-chores').replaceChildren();choreLabels.clear();updateDisabled();return;}
    renderDisplay();
    const now=Date.now();
    const ready=state.chores.filter(chore=>!chore.done || waiting(chore)&&!deferred(chore,now));
    nextChoreReveal=state.chores.reduce((next,chore)=>deferred(chore,now)?Math.min(next,Date.parse(chore.nextDueAt)-86400000):next,Infinity);
    // Timers remains the complete management list. To do additionally shows
    // its approaching subset, without changing completion or timer storage.
    const counts={ready:0,timers:0,finished:0};state.chores.forEach(chore=>counts[category(chore)]++);counts.ready=ready.length;
    for(const key of Object.keys(counts))setText(`#count-${key}`,counts[key]);
    document.querySelectorAll('[data-filter]').forEach(button=>button.setAttribute('aria-pressed',String(button.dataset.filter===filter)));
    const signature=JSON.stringify([state.chores,filter,state.timezone,filter==='ready'?ready.map(chore=>chore.id):null]);
    if(signature!==lastList){
      lastList=signature;
      const focusKey=document.activeElement?.dataset.focusKey;
      const visible=(filter==='ready'?ready:state.chores.filter(chore=>category(chore)===filter)).sort((a,b)=>(a.nextDueAt||a.due||'9999').localeCompare(b.nextDueAt||b.due||'9999')||a.title.localeCompare(b.title));
      const list=$('#phone-chores');list.replaceChildren();choreLabels.clear();
      for(const chore of visible){
        const card=node('li',`chore-card ${waiting(chore)?'waiting':chore.done?'finished':''}`),head=node('div','chore-card-head');
        const edit=node('button','chore-edit');edit.type='button';edit.setAttribute('aria-label',`Edit ${chore.title}`);edit.dataset.focusKey=`edit:${chore.id}`;edit.append(node('span','chore-title',chore.title),pencil());edit.addEventListener('click',()=>openEditor(chore.id));
        const label=node('label','completion-control'),checkbox=node('input');checkbox.type='checkbox';checkbox.checked=Boolean(chore.done);checkbox.setAttribute('aria-label',`${chore.done?'Mark unfinished':'Complete'}: ${chore.title}`);checkbox.dataset.focusKey=`check:${chore.id}`;checkbox.addEventListener('change',()=>complete(chore,checkbox.checked));label.append(checkbox,checkMark());head.append(edit,label);
        const details=node('div','chore-details'),due=node('p','chore-due');details.append(due);choreLabels.set(chore.id,{chore,label:due});
        const secondary=[chore.assignee,repeatLabel(chore)].filter(Boolean).join(' · ');if(secondary)details.append(node('p','chore-secondary',secondary));
        card.append(head,details);list.append(card);
      }
      $('#empty-list').hidden=Boolean(visible.length);
      $('#empty-title').textContent=filter==='timers'?'No timers running':filter==='finished'?'Nothing finished yet':state.chores.length?'All caught up':'No chores yet';
      $('#empty-description').textContent=filter==='timers'?'Complete a repeating chore to start its countdown.':filter==='finished'?'Completed one-off chores appear here.':counts.timers?'Repeating chores appear here one day before they’re due.':'Add a chore whenever you need one.';
      message('#list-notice',filter==='timers'?'These also appear in To do one day before they’re due.':'');
      if(focusKey){const target=[...list.querySelectorAll('[data-focus-key]')].find(element=>element.dataset.focusKey===focusKey);target?.focus({preventScroll:true});}
    }
    updateChoreLabels();
    updateDisabled();
  }
  async function mutate(body) {
    if(busy||!online||!state.paired)return null;
    busy=true;mutationVersion++;updateDisabled();
    try{const result=await request('/api/chores',body);if(Array.isArray(result.chores))state.chores=result.chores;connection(true);render();return result;}
    finally{busy=false;updateDisabled();}
  }
  function renderDisplay() {
    const display=state.display;if(!display)return;
    const value=(id,next)=>{const element=$(id);if(document.activeElement!==element&&element.value!==String(next))element.value=next;};
    value('#mirror-style',display.style);value('#mirror-motion-level',display.motionLevel);value('#mirror-calendar-view',display.calendarView||'today');
    setText('#mirror-style-description',$('#mirror-style').selectedOptions[0]?.dataset.description||'');
    $('#mirror-motion').checked=display.motionEnabled;$('#mirror-wake').checked=display.wakeEnabled;
    $('#mirror-motion').disabled=display.style==='base-style-1';
    $('#mirror-motion-level').disabled=display.style==='base-style-1'||!display.motionEnabled;
    if(display.brightness>0)lastBrightness=display.brightness;
    value('#mirror-brightness',display.brightness||lastBrightness);
    if(document.activeElement!==$('#mirror-brightness'))setText('#mirror-brightness-value',display.brightness?`${display.brightness}%`:'Off');
    setText('#mirror-power',display.brightness?'Turn screen off':'Turn screen on');
    value('#mirror-sleep-minutes',display.wakeTimeoutSeconds/60);$('#mirror-sleep-minutes').disabled=!display.wakeEnabled;
  }
  async function saveDisplay(patch) {
    if(busy||!online||!state.paired)return;
    busy=true;mutationVersion++;updateDisabled();message('#mirror-settings-error','');message('#mirror-settings-status','Saving…');
    try{const result=await request('/api/display',patch);state.display=result.display;connection(true);message('#mirror-settings-status','Saved to your mirror.');}
    catch(error){message('#mirror-settings-error',error.message);message('#mirror-settings-status','');}
    finally{busy=false;render();}
  }
  async function complete(chore,done) {
    try{const result=await mutate({action:'update',id:chore.id,done});if(!result)return;const updated=state.chores.find(item=>item.id===chore.id);toast(done?(interval(chore)?`Completed. ${updated?dueLabel(updated):'Timer restarted'}.`:'Chore completed.'):'Marked unfinished.');}
    catch(error){lastList='';render();toast(error.message);}
  }
  function openEditor(id=null) {
    if(busy||!online)return;
    editingId=id;editorSnapshot=id?state.chores.find(chore=>chore.id===id):null;
    if(id&&!editorSnapshot){toast('This chore was removed on another device.');return;}
    const chore=editorSnapshot,days=interval(chore);
    $('#editor-title').textContent=chore?'Edit chore':'Add a chore';$('#save-chore').textContent=chore?'Save chore':'Add chore';
    $('#chore-name').value=chore?.title||'';$('#chore-assignee').value=chore?.assignee||'';$('#chore-due').value=chore?.due||'';
    $('#chore-type').value=days?'interval':'none';$('#chore-unit').value=days&&days%7===0?'weeks':'days';$('#chore-every').value=days?(days%7===0?days/7:days):1;
    deleteConfirmed=false;$('#delete-chore').hidden=!chore;$('#delete-chore').textContent='Delete';$('#delete-chore').dataset.confirm='false';message('#editor-error','');
    $('#assignee-list').replaceChildren(...[...new Set(state.chores.map(item=>item.assignee).filter(Boolean))].map(name=>{const option=node('option');option.value=name;return option;}));
    repeatFields();$('#chore-editor').showModal();$('#chore-name').focus();
  }
  function repeatFields() {
    const repeating=$('#chore-type').value==='interval',weekly=$('#chore-unit').value==='weeks';
    $('#repeat-fields').hidden=!repeating;$('#chore-every').required=repeating;$('#chore-every').disabled=!repeating;$('#chore-unit').disabled=!repeating;$('#chore-every').max=weekly?'52':'365';
    const running=Boolean(repeating&&editorSnapshot&&waiting(editorSnapshot));$('#chore-due').disabled=running;
    $('#due-caption').textContent=running?'Next due':repeating?'First due':'Due date';
    $('#repeat-help').textContent=repeating?'Each completion restarts the timer. Leave the first date blank to make it ready now.':'One-off chores stay finished when checked off.';
    const next=running?Date.parse(editorSnapshot.nextDueAt):NaN;
    message('#timer-note',Number.isFinite(next)?`Next due ${dateFormat({timeZone:state.timezone,month:'short',day:'numeric',hour:'numeric',minute:'2-digit'}).format(next)}. A new interval counts from the last completion.`:'');
  }
  $('#pair-form').addEventListener('submit',async event=>{
    event.preventDefault();if(busy)return;busy=true;mutationVersion++;updateDisabled();message('#pair-error','');
    try{const result=await request('/api/pair',{code:$('#pair-code').value.trim()});$('#pair-code').value='';acceptState(result);toast('Phone connected.');}
    catch(error){message('#pair-error',error.message);}
    finally{busy=false;updateDisabled();}
  });
  $('#pair-code').addEventListener('input',event=>{event.target.value=event.target.value.replace(/\D/g,'').slice(0,6);});
  $('#retry-connection').addEventListener('click',refresh);
  document.querySelectorAll('[data-page]').forEach(button=>button.addEventListener('click',()=>{page=button.dataset.page;render();}));
  $('#mirror-style').addEventListener('change',event=>saveDisplay({style:event.target.value}));
  $('#mirror-calendar-view').addEventListener('change',event=>saveDisplay({calendarView:event.target.value}));
  $('#mirror-motion').addEventListener('change',event=>saveDisplay({motionEnabled:event.target.checked}));
  $('#mirror-motion-level').addEventListener('change',event=>saveDisplay({motionLevel:event.target.value}));
  $('#mirror-brightness').addEventListener('input',event=>{$('#mirror-brightness-value').textContent=`${event.target.value}%`;});
  $('#mirror-brightness').addEventListener('change',event=>saveDisplay({brightness:Number(event.target.value)}));
  $('#mirror-power').addEventListener('click',()=>saveDisplay({brightness:state.display?.brightness?0:lastBrightness}));
  $('#mirror-wake').addEventListener('change',event=>saveDisplay({wakeEnabled:event.target.checked}));
  $('#mirror-sleep-minutes').addEventListener('change',event=>{if(event.target.reportValidity())saveDisplay({wakeTimeoutSeconds:Number(event.target.value)*60});});
  document.querySelectorAll('[data-filter]').forEach(button=>button.addEventListener('click',()=>{filter=button.dataset.filter;render();}));
  $('#add-chore').addEventListener('click',()=>openEditor());
  $('#chore-type').addEventListener('change',repeatFields);$('#chore-unit').addEventListener('change',repeatFields);
  $('#close-editor').addEventListener('click',()=>{if(!busy)$('#chore-editor').close();});
  $('#chore-editor').addEventListener('cancel',event=>{if(busy)event.preventDefault();});
  $('#chore-form').addEventListener('submit',async event=>{
    event.preventDefault();if(busy)return;message('#editor-error','');
    try{
      const repeat=$('#chore-type').value,body={action:editingId?'update':'add',title:$('#chore-name').value.trim(),assignee:$('#chore-assignee').value.trim(),repeat};
      if(editingId)body.id=editingId;if(!$('#chore-due').disabled)body.due=$('#chore-due').value;
      if(repeat==='interval'){const every=Number($('#chore-every').value),max=Number($('#chore-every').max);if(!Number.isInteger(every)||every<1||every>max)throw new Error(`Choose a whole number from 1 to ${max}.`);body.intervalDays=every*($('#chore-unit').value==='weeks'?7:1);}
      if(!body.title)throw new Error('Enter a chore name.');
      const result=await mutate(body);if(!result)return;$('#chore-editor').close();suspendedEditor=false;
      if(!editingId){filter='ready';render();}toast(editingId?'Chore saved.':'Chore added.');
    }catch(error){message('#editor-error',error.message);}
  });
  $('#delete-chore').addEventListener('click',async()=>{
    if(!editingId||busy)return;
    if(!deleteConfirmed){deleteConfirmed=true;$('#delete-chore').textContent='Confirm delete';$('#delete-chore').dataset.confirm='true';message('#editor-error','Delete this chore from every device? Tap Confirm delete, or close to cancel.');return;}
    try{const result=await mutate({action:'delete',id:editingId});if(!result)return;$('#chore-editor').close();suspendedEditor=false;toast('Chore deleted.');}
    catch(error){message('#editor-error',error.message);}
  });
  $('#forget-phone').addEventListener('click',async()=>{
    if(busy)return;
    if(!forgetConfirmed){forgetConfirmed=true;$('#forget-phone').textContent='Tap again to disconnect';$('#forget-phone').dataset.confirm='true';return;}
    busy=true;mutationVersion++;updateDisabled();
    try{await request('/api/logout',{});suspendedEditor=false;unpair();connection(true,'Phone disconnected.');forgetConfirmed=false;$('#forget-phone').textContent='Disconnect this phone';$('#forget-phone').dataset.confirm='false';}
    catch(error){toast(error.message);}finally{busy=false;updateDisabled();}
  });
  document.addEventListener('visibilitychange',()=>{if(document.hidden)stopLiveUpdates();else resumeConnection();});
  window.addEventListener('pagehide',()=>{pageActive=false;stopLiveUpdates();});
  window.addEventListener('pageshow',()=>{pageActive=true;resumeConnection();});
  window.addEventListener('online',resumeConnection);
  window.addEventListener('offline',()=>{stopLiveUpdates();connection(false,'You’re offline. Reconnect to home Wi-Fi to update chores.');scheduleRecovery();});
  setInterval(()=>{if(liveAllowed()&&state.paired){updateChoreLabels();window.dispatchEvent(new CustomEvent('mirror-data-minute'));}},60000);
  refresh();
})();
