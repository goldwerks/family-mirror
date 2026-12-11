
import json,os,subprocess,tempfile
from pathlib import Path
from decode import read,decorate
p=Path(__file__).resolve().parent
with tempfile.TemporaryDirectory(prefix='test-sync-',dir=p) as d:
 env=dict(os.environ,LD_PRELOAD=str(p/'libmirror-gtk-timeline-v4.so'),MIRROR_GTK_TIMELINE_DIR=d)
 r=subprocess.run([str(p/'test_sync')],env=env,check=True,capture_output=True,text=True)
 files=list(Path(d).glob('timeline-*.bin'));assert len(files)==1
 raw,batches=read(files[0]);assert max(b['dropped'] for b in batches)==0
 events=list(decorate(raw))
 q=[e for e in events if e['kind']==6];sig=[e for e in events if e['kind']==7]
 rq=[e for e in events if e['kind']==10];rs=[e for e in events if e['kind']==11]
 fn=[e for e in events if e['kind']==13]
 assert len(q)==10 and len(sig)==13 and len(rq)==9 and len(rs)==13 and len(fn)==8
 expected={42:(0,0,1),43:(-1,9,0),44:(-2,0,9),45:(-1,5,1),46:(0,0,0),47:(-5,0,2),48:(0,0,3),49:(0,0,8),-1:(-3,0,0)}
 for e in q+rq:
  assert (e['query_result'],e['query_errno'],e['fence_count'])==expected[e['fd']]
  assert e['query_ns']>=0
  kind=5 if e['kind']==6 else 4
  start=next(x for x in events if x['call']==e['call'] and x['kind']==kind and x['phase']=='entry')
  end=next(x for x in events if x['call']==e['call'] and x['kind']==kind and x['phase']=='exit')
  if kind==5:assert start['ns']<=e['ns']<=end['ns']
  else:
   assert start['ns']<=end['ns']<=e['ns']
   initial=e['initial_file_info']
   if e['fd']==43:assert initial is None
   else:
    assert end['ns']<=initial['snapshot_ns']<=e['ns']
    assert initial['file_status']==0
    if e['fd']==49:
     assert initial['text']=='0123456789abcdefghijklmnopqrstuv'
     assert initial['hex']==b'0123456789abcdefghijklmnopqrstuv'.hex()
     assert not initial['nul_terminated'] and initial['potentially_truncated']
    else:
     assert initial['text']=='drm_sched-mock4711-12345'
     assert initial['nul_terminated'] and not initial['potentially_truncated']
    if e['fd']==42:assert e['file_status']==1 # simulated signal between ioctls
 for e in sig+rs:
  assert e['obj_name']=='mock-gpu-timeline' and e['driver_name']=='mock-etnaviv'
  assert len(e['obj_name32']['hex'])==64 and len(e['driver_name32']['hex'])==64
  if e['fd']==42:
   assert e['signal_ns']==(999 if e['kind']==11 else 111222333444)
   assert e['fence_status']==1
 assert [(e['fence_status'],e['signal_ns']) for e in sig if e['fd']==48]==[(1,111),(0,0),(-5,222)]
 assert [e['signal_ns'] for e in sig if e['fd']==49]==list(range(1000,1008))
 assert all(e['fence_status']==0 and e['signal_ns']==0 for e in rs if e['fd']!=42)
 assert not any(e.get('fd')==50 for e in events)
 failed=[e for e in events if e['kind']==4 and e['fd']==51]
 assert len(failed)==2 and failed[-1]['aux0']=='0x0'
 assert not any(e['kind']>=10 and e['call']==failed[0]['call'] for e in events)
 result={'stdout':r.stdout.strip(),'events':len(events),'removal_queries':len(q),'removal_rows':len(sig),'registration_queries':len(rq),'registration_rows':len(rs),'registration_names':len(fn),'batches':batches,
 'checks':['exact forwarding and errno','named-source filter','null tag skips query','count-first max8','first and second ioctl failure','zero and oversized counts','detail count growth rejected','active names preserved across signal race','exact non-NUL32byte name retained','registration query after ADD exit','v3 removal timing unchanged','tag reuse']}
 (p/'test-result.json').write_text(json.dumps(result,indent=2)+'\n');print(json.dumps(result,indent=2))
 print('focused v4 registration and unchanged v3 removal checks passed')
