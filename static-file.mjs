import {open} from 'node:fs/promises';
import {pipeline} from 'node:stream/promises';

// Only the server's explicit public-file allowlist calls this helper.
export async function streamStaticFile(req,res,filename,contentType) {
  const file=await open(filename,'r');
  try {
    const info=await file.stat();
    if(!info.isFile())throw new Error('The local interface is being prepared.');
    const size=info.size;
    res.setHeader('Content-Type',contentType);
    res.setHeader('Accept-Ranges','bytes');
    let range=null;
    // Range applies to GET only. Without validators an If-Range request gets
    // the complete representation; malformed/multiple ranges may be ignored.
    if(req.method==='GET'&&!req.headers['if-range']&&typeof req.headers.range==='string') {
      const match=/^bytes=(\d*)-(\d*)$/i.exec(req.headers.range.trim());
      if(match&&(match[1]||match[2])) {
        const total=BigInt(size),first=match[1]?BigInt(match[1]):null,last=match[2]?BigInt(match[2]):null;
        if(first===null) {
          range=last===0n||total===0n?false:{start:Number(last>=total?0n:total-last),end:size-1};
        } else if(last===null||last>=first) {
          range=first>=total?false:{start:Number(first),end:Number(last===null||last>=total?total-1n:last)};
        }
      }
    }
    if(range===false) {
      res.writeHead(416,{'Content-Range':`bytes */${size}`,'Content-Length':0});
      res.end();
      return;
    }
    const status=range?206:200;
    res.setHeader('Content-Length',range?range.end-range.start+1:size);
    if(range)res.setHeader('Content-Range',`bytes ${range.start}-${range.end}/${size}`);
    res.writeHead(status);
    if(req.method==='HEAD'||size===0) {res.end();return;}
    // The open file descriptor keeps length and streamed bytes consistent.
    // pipeline destroys the stream on client disconnect; finally closes it.
    await pipeline(file.createReadStream({...range,autoClose:false}),res);
  } finally {await file.close();}
}
