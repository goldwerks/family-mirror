#!/usr/bin/env python3
import io, json, os, re, subprocess, threading, time
from pathlib import Path
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
os.environ.setdefault('GDK_BACKEND', 'wayland')
# Keep the verified GL video sink; remove the obsolete disabled-sink workaround.
os.environ.pop('WEBKIT_GST_DISABLE_GL_SINK', None)
# The GTK helper is already loaded in this Python process. Keep it out of
# WebKit, wlr-randr, and other children, preserving all unrelated preloads.
_gtk_runtime = '/usr/local/lib/family-mirror/libmirror-gtk-opaque-page-runtime-v1.so'
_child_preloads = [item for item in re.split(r'[:\s]+', os.environ.get('LD_PRELOAD', '')) if item and item != _gtk_runtime]
if _child_preloads:
    os.environ['LD_PRELOAD'] = ':'.join(_child_preloads)
else:
    os.environ.pop('LD_PRELOAD', None)
import gi
gi.require_version('Gtk', '3.0')
gi.require_version('WebKit2', '4.1')
from gi.repository import Gtk, GLib, WebKit2

ROOT = Path('/run/family-mirror-kiosk')
assert os.geteuid() == 1000 and os.environ.get('RUNTIME_DIRECTORY') == str(ROOT)
assert Path('/sys/firmware/devicetree/base/model').read_bytes().rstrip(b'\0') == b'lululemon Mirror V1.1'
subprocess.run(['/usr/bin/wlr-randr','--output','LVDS-1','--transform','90','--scale','1','--pos','0,0'],check=True,timeout=15)
os.environ['XDG_CACHE_HOME']=str(ROOT/'webkit-cache')
os.environ['XDG_CONFIG_HOME']=str(ROOT/'webkit-config')
Gtk.init([])
manager = WebKit2.WebsiteDataManager.new_ephemeral()
context = WebKit2.WebContext.new_with_website_data_manager(manager)
view = WebKit2.WebView.new_with_context(context)
settings = view.get_settings()
settings.set_hardware_acceleration_policy(WebKit2.HardwareAccelerationPolicy.ALWAYS)
settings.set_property('media-playback-requires-user-gesture', False)
settings.set_property('enable-developer-extras', False)
def deny_permission(webview, request):
    request.deny()
    return True
view.connect('permission-request', deny_permission)
status = {'engine':'WebKitGTK', 'version':'.'.join(map(str,[WebKit2.get_major_version(),WebKit2.get_minor_version(),WebKit2.get_micro_version()])), 'load':'starting'}
def sync_display_power(force=False):
    try:
        awake = int(Path('/sys/class/backlight/backlight/actual_brightness').read_text()) > 0
    except (OSError, ValueError):
        awake = True
    if force or status.get('display_awake') != awake:
        script = 'window.dispatchEvent(new CustomEvent("mirror-display-power",{detail:{awake:' + ('true' if awake else 'false') + '}}));'
        try:
            view.evaluate_javascript(script,-1,None,None,None,None,None)
        except Exception:
            return True
        status['display_awake'] = awake
    return True

def loaded(webview,event):
    status['load']=event.value_nick
    status['url']=webview.get_uri()
    if event == WebKit2.LoadEvent.FINISHED: sync_display_power(True)
    print(json.dumps(status),flush=True)
view.connect('load-changed',loaded)
def recover(*args):
    print('Reloading kiosk after page failure',flush=True)
    GLib.timeout_add_seconds(5,lambda: (view.load_uri('http://127.0.0.1:8792/?display=1'),False)[1])
    return True
view.connect('web-process-terminated',recover)
view.connect('load-failed',recover)
window=Gtk.Window()
window.set_title('Family Mirror')
window.set_decorated(False)
window.add(view)
window.connect('destroy',Gtk.main_quit)
window.fullscreen()
window.show_all()

def gui_job(kind,payload):
    done=threading.Event()
    result={}
    def finish(value=None,error=None):
        result['value']=value
        result['error']=error
        done.set()
    def callback_js(webview,res,user_data=None):
        try:
            value=webview.evaluate_javascript_finish(res)
            text=value.to_json(0)
            finish(json.loads(text) if text else None)
        except Exception as e:
            finish(error=str(e))
    def callback_snapshot(webview,res,user_data=None):
        try:
            surface=webview.get_snapshot_finish(res)
            buf=io.BytesIO()
            surface.write_to_png(buf)
            finish(buf.getvalue())
        except Exception as e:
            finish(error=str(e))
    def start():
        try:
            if kind=='evaluate':
                view.evaluate_javascript(payload['script'],-1,None,None,None,callback_js,None)
            elif kind=='snapshot':
                view.get_snapshot(WebKit2.SnapshotRegion.VISIBLE,WebKit2.SnapshotOptions.NONE,None,callback_snapshot,None)
            elif kind=='navigate':
                url=payload['url']
                if not (url.startswith('http://127.0.0.1:8792/') or url in ('webkit://gpu','webkit://gpu/stdout')):
                    raise ValueError('Only the mirror app and GPU diagnostics are allowed')
                view.load_uri(url)
                finish({'requested':url})
            else:
                finish({**status,'url':view.get_uri(),'title':view.get_title(),'width':view.get_allocated_width(),'height':view.get_allocated_height(),'frame_counter':window.get_frame_clock().get_frame_counter(),'frame_time':window.get_frame_clock().get_frame_time()})
        except Exception as e:
            finish(error=str(e))
        return False
    GLib.idle_add(start)
    if not done.wait(30):
        raise TimeoutError('Browser did not answer')
    if result['error']:
        raise RuntimeError(result['error'])
    return result['value']

class Control(BaseHTTPRequestHandler):
    def log_message(self,*args):
        pass
    def reply(self,value,content_type='application/json'):
        data=value if isinstance(value,bytes) else json.dumps(value).encode()
        self.send_response(200)
        self.send_header('Content-Type',content_type)
        self.send_header('Content-Length',str(len(data)))
        self.send_header('Cache-Control','no-store')
        self.end_headers()
        self.wfile.write(data)
    def do_GET(self):
        if self.headers.get('Host') not in ('127.0.0.1:9222','127.0.0.1:9223'): self.send_error(403); return
        try:
            if self.path=='/snapshot':
                self.reply(gui_job('snapshot',{}),'image/png')
            elif self.path=='/state':
                self.reply(gui_job('state',{}))
            else:
                self.send_error(404)
        except Exception as e:
            self.reply({'error':str(e)})
    def do_POST(self):
        if self.headers.get('Host') not in ('127.0.0.1:9222','127.0.0.1:9223') or self.headers.get('Origin') or self.headers.get('Content-Type')!='application/json': self.send_error(403); return
        try:
            size=int(self.headers.get('Content-Length','0'))
            if not 0 < size <= 65536:
                raise ValueError('Invalid request size')
            data=json.loads(self.rfile.read(size))
            if self.path not in ('/evaluate','/navigate'):
                self.send_error(404)
                return
            self.reply(gui_job(self.path[1:],data))
        except Exception as e:
            self.reply({'error':str(e)})

server=ThreadingHTTPServer(('127.0.0.1',9222),Control)
threading.Thread(target=server.serve_forever,daemon=True).start()
GLib.timeout_add_seconds(2,sync_display_power)
view.load_uri('http://127.0.0.1:8792/?display=1')
print(json.dumps({'control':'127.0.0.1:9222','ephemeral':True,'sandbox_disabled':False}),flush=True)
Gtk.main()
server.shutdown()
