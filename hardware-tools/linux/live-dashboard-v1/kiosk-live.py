#!/usr/bin/env python3
import io, json, os, re, signal, threading, time, uuid
from urllib.parse import urlsplit, parse_qsl, urlencode, urlunsplit
from live_common import run_directory, duration, atomic_write, validate_control, owner_token
RUN = run_directory()
LIMIT = duration()
OWNER = owner_token(RUN)
APP_URL = "http://127.0.0.1:8792/?display=1&nativeVideo=1"

from pathlib import Path
HERE = Path(__file__).resolve().parent
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
os.environ['GDK_BACKEND'] = 'wayland'
os.environ['GDK_GL'] = 'disable'
os.environ['MIRROR_GTK_OPAQUE_RUNTIME_MODE'] = 'disabled'
assert os.environ.get('WAYLAND_DISPLAY') == 'mirror-live-ui-v1'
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
import cairo
gi.require_version('Gtk', '3.0')
gi.require_version('WebKit2', '4.1')
from gi.repository import Gtk, GLib, Gdk, WebKit2
GLib.set_prgname("family-mirror-live-ui-v1")

ROOT = Path('/run/family-mirror-kiosk')
assert os.geteuid() == 1000 and os.environ.get('RUNTIME_DIRECTORY') == str(ROOT)
assert Path('/sys/firmware/devicetree/base/model').read_bytes().rstrip(b'\0') == b'lululemon Mirror V1.1'
# Parent launcher owns physical output setup; this client uses the UI-only socket.
os.environ['XDG_CACHE_HOME']=str(RUN/'webkit-cache')
os.environ['XDG_CONFIG_HOME']=str(RUN/'webkit-config')
Gtk.init([])
manager = WebKit2.WebsiteDataManager.new_ephemeral()
context = WebKit2.WebContext.new_with_website_data_manager(manager)
content = WebKit2.UserContentManager.new()
if not content.register_script_message_handler('nativeOcean'):
    raise RuntimeError('Native script message handler unavailable')
# WebKit UserContentURLPattern rejects ports. Bridge/navigation separately
# enforce exact origin8792; keep the injection pattern restricted to loopback.
allow = ['http://127.0.0.1/*']
content.add_style_sheet(WebKit2.UserStyleSheet.new((HERE/'native-ui.css').read_text(), WebKit2.UserContentInjectedFrames.TOP_FRAME, WebKit2.UserStyleLevel.USER, allow, None))
content.add_script(WebKit2.UserScript.new((HERE/'native-ui-bridge.js').read_text(), WebKit2.UserContentInjectedFrames.TOP_FRAME, WebKit2.UserScriptInjectionTime.START, allow, None))
rails = HERE/'ui'/'fui-rails.js'
if not rails.is_file(): raise RuntimeError('Private native-coordinate rails patch is missing')
content.add_script(WebKit2.UserScript.new(rails.read_text(), WebKit2.UserContentInjectedFrames.TOP_FRAME, WebKit2.UserScriptInjectionTime.END, allow, None))
view = WebKit2.WebView(web_context=context, user_content_manager=content)
settings = view.get_settings()
settings.set_hardware_acceleration_policy(WebKit2.HardwareAccelerationPolicy.NEVER)
transparent = Gdk.RGBA()
transparent.parse("rgba(0,0,0,0)")
view.set_background_color(transparent)
settings.set_property('media-playback-requires-user-gesture', False)
settings.set_property('enable-developer-extras', False)
def deny_permission(webview, request):
    request.deny()
    return True
view.connect('permission-request', deny_permission)
status = {'kind':'native-ocean-ui','engine':'WebKitGTK','version':'.'.join(map(str,[WebKit2.get_major_version(),WebKit2.get_minor_version(),WebKit2.get_micro_version()])), 'load':'starting','logical_width':1080,'logical_height':1920,'display_width':1080,'display_height':1920,'hardware_acceleration':'never','native_video':True}
sequence = 0
last_control = None
failed = False

def receive_control(manager, result):
    global sequence, last_control
    try:
        uri = urlsplit(view.get_uri() or '')
        if uri.scheme != 'http' or uri.netloc != '127.0.0.1:8792' or dict(parse_qsl(uri.query)).get('nativeVideo') != '1':
            raise ValueError('Bridge message from unexpected page')
        value = validate_control(json.loads(result.get_js_value().to_json(0)))
        if value == last_control: return
        sequence += 1
        atomic_write(RUN/'ui-control.json', {**value,'host_pid':os.getpid(),'owner':OWNER,'sequence':sequence})
        atomic_write(RUN/'ui-awake', '1\n' if value['awake'] and value['visible'] else '0\n')
        last_control = value
        status['native_control'] = value
    except Exception as error:
        fail_host('Invalid native bridge: ' + str(error))

content.connect('script-message-received::nativeOcean', receive_control)

def fail_host(detail):
    global failed
    failed = True
    status['error'] = detail[:1024]
    atomic_write(RUN/'ui-host-error.json', {'owner':OWNER,'error':status['error']})
    print(json.dumps({'event':'ui_host_failure','error':status['error']}), flush=True)
    GLib.idle_add(Gtk.main_quit)


def native_url(url):
    parsed = urlsplit(url)
    if parsed.scheme != 'http' or parsed.netloc != '127.0.0.1:8792':
        raise ValueError('Only the local mirror app is allowed in native UI mode')
    query = dict(parse_qsl(parsed.query))
    query.update(display='1', nativeVideo='1')
    return urlunsplit((parsed.scheme,parsed.netloc,parsed.path or '/',urlencode(query),''))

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
    # Root's supervisor selects the ordinary kiosk after a prototype failure.
    # Do not hide a failing native UI behind repeated reload attempts.
    fail_host('WebKit page load/process failure')
    return True
view.connect('web-process-terminated',recover)
view.connect('load-failed',recover)
window=Gtk.Window()
window.set_title('Family Mirror Native UI')
visual = window.get_screen().get_rgba_visual()
if visual is None: raise RuntimeError('RGBA visual unavailable')
window.set_visual(visual)
window.set_app_paintable(True)
def clear_window(widget, drawing):
    # Respect the damage clip; old alpha pixels must not accumulate on redraw.
    drawing.save()
    drawing.set_operator(cairo.OPERATOR_SOURCE)
    drawing.set_source_rgba(0,0,0,0)
    drawing.paint()
    drawing.restore()
    return False
window.connect('draw',clear_window)
provider = Gtk.CssProvider()
provider.load_from_data(b'window {background-color:transparent;background-image:none;}')
Gtk.StyleContext.add_provider_for_screen(window.get_screen(), provider, Gtk.STYLE_PROVIDER_PRIORITY_APPLICATION)
window.set_decorated(False)
window.add(view)
window.connect('destroy',Gtk.main_quit)
window.set_default_size(1920,1080)
window.resize(1920,1080)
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
                view.get_snapshot(WebKit2.SnapshotRegion.VISIBLE,WebKit2.SnapshotOptions.TRANSPARENT_BACKGROUND,None,callback_snapshot,None)
            elif kind=='navigate':
                url=payload['url']
                url = native_url(url)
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
atomic_write(RUN/'ui-awake','0\n')
threading.Thread(target=server.serve_forever,daemon=True).start()
GLib.timeout_add_seconds(2,sync_display_power)
# The filter blocks the original background scripts. The native scene owns video;
# the isolated corrected rails script above replaces the original rails module.
filter_store = WebKit2.UserContentFilterStore.new(str(RUN/'content-filter'))
rules = [
    {'trigger':{'url-filter':r'^http://127\.0\.0\.1:8792/styles/cyberpunk-scene\.js([?].*)?$','resource-type':['script']},'action':{'type':'block'}},
    {'trigger':{'url-filter':r'^http://127\.0\.0\.1:8792/styles/digital-rise-scene\.js([?].*)?$','resource-type':['script']},'action':{'type':'block'}},
    {'trigger':{'url-filter':r'^http://127\.0\.0\.1:8792/styles/deep-sea-scene\.js([?].*)?$','resource-type':['script']},'action':{'type':'block'}},
    {'trigger':{'url-filter':r'^http://127\.0\.0\.1:8792/styles/aquarium-scene\.js([?].*)?$','resource-type':['script']},'action':{'type':'block'}},
    {'trigger':{'url-filter':r'^http://127\.0\.0\.1:8792/styles/ocean-scene\.js([?].*)?$','resource-type':['script']},'action':{'type':'block'}},
    {'trigger':{'url-filter':r'^http://127\.0\.0\.1:8792/styles/fui-rails\.js([?].*)?$','resource-type':['script']},'action':{'type':'block'}}
]
def filter_ready(store, result, data=None):
    try:
        content.add_filter(store.save_finish(result))
        status['original_video_script_blocked'] = True
        view.load_uri(APP_URL)
    except Exception as error:
        fail_host('Content filter failed: ' + str(error))
filter_store.save('native-ocean-v1', GLib.Bytes.new(json.dumps(rules).encode()), None, filter_ready, None)

def startup_deadline():
    if status.get('load') != 'finished' or last_control is None:
        fail_host('Native UI startup exceeded25seconds')
    return False
GLib.timeout_add_seconds(25, startup_deadline)
watchdog = None
if LIMIT:
    GLib.timeout_add_seconds(LIMIT, lambda: (Gtk.main_quit(),False)[1])
    watchdog = threading.Timer(LIMIT + 10, lambda: os._exit(124))
    watchdog.daemon = True
    watchdog.start()
for signum in (signal.SIGTERM,signal.SIGINT,signal.SIGHUP):
    GLib.unix_signal_add(GLib.PRIORITY_DEFAULT,signum,lambda: (Gtk.main_quit(),False)[1])
print(json.dumps({'control':'127.0.0.1:9222','kind':'native-ocean-ui','ephemeral':True,'sandbox_disabled':False,'max_seconds':LIMIT}),flush=True)
try:
    Gtk.main()
finally:
    atomic_write(RUN/'ui-awake','0\n')
    if last_control is not None:
        sequence += 1
        atomic_write(RUN/'ui-control.json',{**last_control,'active':False,'visible':False,'host_pid':os.getpid(),'owner':OWNER,'sequence':sequence})
    server.shutdown()
    if watchdog: watchdog.cancel()
raise SystemExit(1 if failed else 0)
