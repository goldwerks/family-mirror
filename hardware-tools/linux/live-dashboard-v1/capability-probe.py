"""Read actual sink/display caps without creating a window or rendering."""
import ctypes as C,json,sys
from pathlib import Path
g=C.CDLL('libgstreamer-1.0.so.0');gl=C.CDLL('libglib-2.0.so.0');obj=C.CDLL('libgobject-2.0.so.0')
def sig(n,args,ret):
 f=getattr(g,n);f.argtypes=args;f.restype=ret;return f
init=sig('gst_init',[C.c_void_p,C.c_void_p],None);make=sig('gst_element_factory_make',[C.c_char_p,C.c_char_p],C.c_void_p);state=sig('gst_element_set_state',[C.c_void_p,C.c_int],C.c_int);pad=sig('gst_element_get_static_pad',[C.c_void_p,C.c_char_p],C.c_void_p);query=sig('gst_pad_query_caps',[C.c_void_p,C.c_void_p],C.c_void_p);string=sig('gst_caps_to_string',[C.c_void_p],C.c_void_p);unref=sig('gst_object_unref',[C.c_void_p],None);capsunref=sig('gst_caps_unref',[C.c_void_p],None)
fromstr=sig('gst_caps_from_string',[C.c_char_p],C.c_void_p);intersects=sig('gst_caps_can_intersect',[C.c_void_p,C.c_void_p],C.c_int)
gl.g_free.argtypes=[C.c_void_p];gl.g_free.restype=None
obj.g_object_get.argtypes=[C.c_void_p,C.c_char_p];obj.g_object_get.restype=None
init(None,None);sink=make(b'waylandsink',b'capability_probe');assert sink
result={}
try:
 device=C.c_void_p();obj.g_object_get(sink,b'drm-device',C.byref(device),C.c_void_p());result['drm_device_is_null']=not bool(device.value)
 if device.value:gl.g_free(device)
 result['ready_return']=state(sink,2);assert result['ready_return']!=0
 sp=pad(sink,b'sink');caps=query(sp,None);cs=string(caps);result['actual_display_caps']=C.string_at(cs).decode();gl.g_free(cs)
 for name,value in [('nv12_dmabuf',b'video/x-raw(memory:DMABuf),format=DMA_DRM,drm-format=NV12'),('nv12_shm',b'video/x-raw,format=NV12')]:
  target=fromstr(value);result[name]=bool(intersects(caps,target));capsunref(target)
 capsunref(caps);unref(sp)
finally:state(sink,1);unref(sink)
Path(sys.argv[1]).write_text(json.dumps(result,indent=2));print(json.dumps(result))
if '--require-nv12' in sys.argv:assert result['nv12_dmabuf'] and not result['nv12_shm'] and result['drm_device_is_null'], 'Direct import/fallback gate rejected'
