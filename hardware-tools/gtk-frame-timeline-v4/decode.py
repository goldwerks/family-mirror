#!/usr/bin/env python3
"""Decode private little-endian ARM64 GTK timeline batch files; never touches GTK."""
import argparse,json,struct
from pathlib import Path
HEADER=struct.Struct('<8sIIQQQ');EVENT=struct.Struct('<QQQQQQQqqqqII')
NAMES={1:'gdk_cairo_draw_from_gl',2:'gdk_window_end_draw_frame',3:'gtk_widget_queue_draw',4:'g_source_add_unix_fd',5:'g_source_remove_unix_fd',6:'sync_file_query',7:'sync_fence_signal',8:'sync_fence_name',9:'fence_map_failure',10:'registration_sync_file_query',11:'registration_fence_component',12:'registration_fence_name',13:'registration_sync_file_name'}
def read(path):
 raw=Path(path).read_bytes();offset=0;events=[];batches=[]
 while offset<len(raw):
  if len(raw)-offset<HEADER.size:raise ValueError('truncated batch header')
  magic,size,count,pid,dropped,flushed=HEADER.unpack_from(raw,offset);offset+=HEADER.size
  if magic not in (b'MMGTK2\0\0',b'MMGTK3\0\0',b'MMGTK4\0\0') or size!=EVENT.size or count>4096:raise ValueError('invalid batch header')
  if len(raw)-offset<count*size:raise ValueError('truncated batch payload')
  batches.append(dict(pid=pid,count=count,dropped=dropped,flushed_ns=flushed))
  for _ in range(count):
   v=EVENT.unpack_from(raw,offset);offset+=size
   e=dict(zip(('ns','sequence','call','tid','object','aux0','aux1','a0','a1','a2','a3','kind','phase'),v));e['pid']=pid;events.append(e)
 events.sort(key=lambda x:(x['ns'],x['sequence']))
 return events,batches


def name32(raw):
 assert len(raw)==32
 stop=raw.find(b'\0')
 visible=raw if stop<0 else raw[:stop]
 return dict(text=visible.decode('utf-8',errors='replace'),hex=raw.hex(),
             nul_terminated=stop>=0,length=len(visible),
             potentially_truncated=stop<0 or stop>=31)

def payload_name(e):
 return name32(struct.pack('<Qqqq',e['aux1'],e['a0'],e['a1'],e['a2']))

def signed32(value):
 value &= 0xffffffff
 return value-(1<<32) if value&(1<<31) else value

def decorate(events):
 fences={};start=events[0]['ns'] if events else 0
 names={};files={};add_fds={}
 for v in events:
  if v['kind']==4:add_fds[(v['pid'],v['call'])]=v['a0']
  if v['kind'] in (8,12):
   stage='registration' if v['kind']==12 else 'removal'
   names[(v['pid'],v['call'],v['a3']>>32,v['a3']&0xffffffff,stage)]=payload_name(v)
  if v['kind']==13:
   fields=payload_name(v)
   fields.update(snapshot_ns=v['ns'],file_status=signed32(v['a3']>>32),
                 fence_count=v['a3']&0xffffffff)
   files[(v['pid'],v['call'])]=fields
 for raw in events:
  e=dict(raw);kind=e['kind'];phase=e['phase'];key=(e['pid'],e['object'],e['aux0'])
  stage='registration' if kind in (10,11,12,13) else 'removal'
  e['function']=NAMES.get(kind,str(kind));e['phase']={0:'entry',1:'exit',2:'sample'}.get(phase,str(phase))
  e['relative_ms']=(e['ns']-start)/1e6
  if kind==1:e.update(width=e['a0'],height=e['a1'],source=e['a2'],buffer_scale=e['a3'])
  if kind==4:
   e['fd']=e['a0'];e['condition']=e['a1']
   if phase==1:fences[key]=e['fd']
  if kind==5:
   e['fd']=fences.get(key)
   if phase==1:fences.pop(key,None)
  if kind in (6,10):
   e.update(fd=e['a0'],query_result=e['a1'],query_errno=e['a2'],query_ns=e['a3'],
            fence_count=e['aux1']&0xffffffff,file_status=signed32(e['aux1']>>32),
            query_stage=stage)
   if kind==10:e['initial_file_info']=files.get((e['pid'],e['call']))
  if kind in (7,11):
   obj=names.get((e['pid'],e['call'],e['a2'],0,stage))
   driver=names.get((e['pid'],e['call'],e['a2'],1,stage))
   e.update(fd=e['a0'],signal_ns=e['aux1'],fence_status=e['a1'],
            fence_index=e['a2'],file_status=e['a3'],query_stage=stage,
            obj_name=obj['text'] if obj else None,
            driver_name=driver['text'] if driver else None,
            obj_name32=obj,driver_name32=driver)
  if kind in (8,12):
   value=names.get((e['pid'],e['call'],e['a3']>>32,e['a3']&0xffffffff,stage))
   e.update(fence_index=e['a3']>>32,name_kind='driver_name' if e['a3']&0xffffffff else 'obj_name',
            name=value['text'] if value else None,name32=value,query_stage=stage)
  if kind==9:e.update(fd=e['a0'],mapping_error=e['a1'])
  if kind==13:
   value=files.get((e['pid'],e['call']))
   e.update(fd=add_fds.get((e['pid'],e['call'])),file_name=value['text'],
            file_name32=value,file_status=value['file_status'],
            fence_count=value['fence_count'],query_stage='registration')
  for k in ('object','aux0','aux1'):e[k]=hex(e[k])
  yield e

if __name__=='__main__':
 parser=argparse.ArgumentParser();parser.add_argument('files',nargs='+');args=parser.parse_args()
 for file in args.files:
  events,batches=read(file)
  print(json.dumps({'file':str(file),'batches':batches,'dropped_total':max((b['dropped'] for b in batches),default=0)}))
  for e in decorate(events):print(json.dumps(e))
