// A stream carries invalidation hints only. Its heartbeat never fetches application data.
const DOMAINS=new Set(['chores','display','calendar','weather','settings','phones','oura','surf']);
export function createChangeEvents({heartbeatMs=25000}={}) {
  const clients=new Set();let timer=null,closed=false;
  function remove(client) {
    clients.delete(client);
    if(!clients.size&&timer){clearInterval(timer);timer=null;}
  }
  function end(client) {remove(client);client.res.end();}
  function write(client,frame) {
    if(client.res.destroyed||!client.authorized()){end(client);return;}
    if(!client.res.write(frame)){remove(client);client.res.destroy();}
  }
  function heartbeat() {for(const client of clients)write(client,': keep-alive\n\n');}
  return {
    open(req,res,{key,authorized}) {
      if(closed)throw Object.assign(new Error('The mirror is restarting.'),{status:503});
      if(clients.size>=64||[...clients].filter(client=>client.key===key).length>=4)throw Object.assign(new Error('Too many live connections. Close another mirror tab.'),{status:429});
      if(!authorized())throw Object.assign(new Error('Reconnect to the mirror.'),{status:401});
      res.writeHead(200,{'Content-Type':'text/event-stream; charset=utf-8','Cache-Control':'no-store','Connection':'keep-alive','X-Accel-Buffering':'no'});
      res.flushHeaders();res.setTimeout(0);req.socket.setKeepAlive(true);
      const client={key,res,authorized};clients.add(client);
      res.once('close',()=>remove(client));res.once('error',()=>remove(client));
      if(!timer){timer=setInterval(heartbeat,heartbeatMs);timer.unref();}
      write(client,'retry: 3000\nevent: ready\ndata: {}\n\n');
    },
    publish(domains) {
      const allowed=[...new Set(domains)].filter(domain=>DOMAINS.has(domain));
      if(!allowed.length)return;
      const frame=`event: change\ndata: ${JSON.stringify({domains:allowed})}\n\n`;
      for(const client of clients)write(client,frame);
    },
    closeSession(key) {for(const client of clients)if(client.key===key)end(client);},
    disconnectAll() {for(const client of clients)end(client);},
    shutdown() {closed=true;for(const client of clients)end(client);}
  };
}
