#!/usr/bin/env python3
"""Render the existing Ocean tint only, offscreen, with the installed WebKitGTK.

No navigation of the kiosk, video decoding, services, system settings or visible
windows. The output is a separate transparent PNG and a provenance report.
"""
import argparse
import collections
import hashlib
import json
import os
from pathlib import Path
import re
import struct
import sys


def prepare(css_path, output_dir):
    css_bytes = css_path.read_bytes()
    css = css_bytes.decode('utf-8')
    matches = re.findall(r'body\[data-style="ocean"\] \.ocean-scene::after\s*\{([^}]+)\}', css)
    if len(matches) != 1:
        raise ValueError('Expected exactly one original Ocean ::after rule')
    block = re.sub(r'/\*.*?\*/', '', matches[0], flags=re.S)
    backgrounds = re.findall(r'(?:^|;)\s*background\s*:\s*([^;]+);', block)
    if len(backgrounds) != 1 or backgrounds[0].count('gradient(') != 4:
        raise ValueError('Expected the existing four-gradient tint background')
    background = backgrounds[0].strip()
    html = '''<!doctype html><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<style>
html,body { margin:0; width:1080px; height:1920px; overflow:hidden; background:transparent; }
#tint { position:absolute; inset:0; width:1080px; height:1920px; background:''' + background + '''; }
</style><div id="tint" aria-hidden="true"></div>
'''
    output_dir.mkdir(parents=True, exist_ok=True)
    html_path = output_dir/'tint.html'
    html_path.write_text(html, encoding='utf-8')
    return html_path, {'css_sha256':hashlib.sha256(css_bytes).hexdigest(),
        'css_selector':'body[data-style="ocean"] .ocean-scene::after',
        'background_source':background,'html_sha256':hashlib.sha256(html.encode()).hexdigest(),
        'requested_size':[1080,1920], 'alpha_encoding':'PNG straight/unassociated',
        'renderer':'WebKitGTK static CSS snapshot in Gtk.OffscreenWindow',
        'acceleration_policy':'NEVER for this static offscreen snapshot only',
        'production_changes':False}


def render(html_path, output_dir, report):
    # These are private process settings; no persistent environment is changed.
    os.environ.setdefault('GDK_BACKEND','wayland')
    os.environ.setdefault('GDK_SCALE','1')
    import gi
    gi.require_version('Gtk','3.0')
    gi.require_version('WebKit2','4.1')
    from gi.repository import Gtk, Gdk, GLib, WebKit2
    import cairo
    Gtk.init([])
    version = '.'.join(map(str,(WebKit2.get_major_version(),WebKit2.get_minor_version(),WebKit2.get_micro_version())))
    report['webkit_version'] = version
    if version != '2.54.3':
        raise RuntimeError('Expected the mirror WebKitGTK 2.54.3, got '+version)
    manager = WebKit2.WebsiteDataManager.new_ephemeral()
    context = WebKit2.WebContext.new_with_website_data_manager(manager)
    view = WebKit2.WebView.new_with_context(context)
    view.get_settings().set_hardware_acceleration_policy(WebKit2.HardwareAccelerationPolicy.NEVER)
    view.set_background_color(Gdk.RGBA(0,0,0,0))
    view.set_size_request(1080,1920)
    view.connect('permission-request',lambda web,request:(request.deny(),True)[1])
    window = Gtk.OffscreenWindow()
    window.set_default_size(1080,1920)
    window.add(view)
    finished = False

    def finish(error=None):
        nonlocal finished
        if finished:return False
        finished = True
        if error:report['error']=str(error)
        report['valid']=not report.get('error')
        (output_dir/'render-report.json').write_text(json.dumps(report,indent=2)+'\n')
        print(json.dumps(report),flush=True)
        Gtk.main_quit()
        return False

    def snapshot_done(web,res,user_data=None):
        try:
            surface=web.get_snapshot_finish(res)
            surface.flush()
            width,height=surface.get_width(),surface.get_height()
            if (width,height)!=(1080,1920):raise RuntimeError('Snapshot size mismatch')
            if surface.get_format()!=cairo.FORMAT_ARGB32:raise RuntimeError('Snapshot is not ARGB32 with alpha')
            stride=surface.get_stride();raw=bytes(surface.get_data())
            alpha_offset=3 if sys.byteorder=='little' else 0
            histogram=collections.Counter()
            for row in range(height):
                histogram.update(raw[row*stride+alpha_offset:row*stride+4*width:4])
            if not histogram or max(histogram)<=0 or max(histogram)>=255:
                raise RuntimeError('Tint must contain nonzero alpha without an opaque background')
            output=output_dir/'ocean-tint.png'
            surface.write_to_png(str(output))
            png=output.read_bytes()
            if png[:8]!=b'\x89PNG\r\n\x1a\n':raise RuntimeError('PNG signature mismatch')
            png_width,png_height,depth,color_type=struct.unpack('>IIBB',png[16:26])
            if (png_width,png_height,depth,color_type)!=(1080,1920,8,6):
                raise RuntimeError('Expected full-size 8-bit RGBA PNG')
            report.update({'png_sha256':hashlib.sha256(png).hexdigest(),
                'png_size':[png_width,png_height],'png_bit_depth':depth,'png_color_type':color_type,
                'alpha_min':min(histogram),'alpha_max':max(histogram),
                'alpha_histogram':dict(sorted(histogram.items())),
                'gtk_view_size':[view.get_allocated_width(),view.get_allocated_height()],
                'gtk_scale_factor':view.get_scale_factor()})
            if report['gtk_scale_factor']!=1:raise RuntimeError('Unexpected GTK scale factor')
            finish()
        except Exception as e:finish(e)

    def audit_done(web,res,user_data=None):
        try:
            value=web.evaluate_javascript_finish(res)
            audit=json.loads(value.to_json(0));report['page_audit']=audit
            if [audit['width'],audit['height'],audit['dpr']]!=[1080,1920,1]:
                raise RuntimeError('Unexpected viewport or device-pixel ratio')
            if audit['bounds']!={'x':0,'y':0,'width':1080,'height':1920}:
                raise RuntimeError('Unexpected tint geometry')
            if audit['bodyBackground']!='rgba(0, 0, 0, 0)':
                raise RuntimeError('Body is not transparent')
            web.get_snapshot(WebKit2.SnapshotRegion.VISIBLE,WebKit2.SnapshotOptions.TRANSPARENT_BACKGROUND,None,snapshot_done,None)
        except Exception as e:finish(e)

    def audit():
        script='''(()=>{const e=document.getElementById('tint'),r=e.getBoundingClientRect(),s=getComputedStyle(e);return {width:innerWidth,height:innerHeight,dpr:devicePixelRatio,bounds:{x:r.x,y:r.y,width:r.width,height:r.height},background:s.backgroundImage,opacity:s.opacity,bodyBackground:getComputedStyle(document.body).backgroundColor};})()'''
        view.evaluate_javascript(script,-1,None,None,None,audit_done,None)
        return False

    def loaded(web,event):
        if event==WebKit2.LoadEvent.FINISHED:GLib.timeout_add(150,audit)

    view.connect('load-changed',loaded)
    view.connect('load-failed',lambda web,event,url,error:(finish(error),True)[1])
    view.connect('web-process-terminated',lambda web,reason:finish('WebProcess terminated: '+str(reason)))
    GLib.timeout_add_seconds(30,lambda:finish('Offscreen render timed out'))
    window.show_all()  # Gtk.OffscreenWindow does not create a visible top-level.
    view.load_html(html_path.read_text(),html_path.parent.as_uri()+'/')
    Gtk.main()
    window.destroy()
    return report.get('valid',False)


if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--css',required=True,type=Path)
    parser.add_argument('--out',required=True,type=Path)
    parser.add_argument('--prepare-only',action='store_true')
    args=parser.parse_args()
    html,report=prepare(args.css.resolve(),args.out.resolve())
    if args.prepare_only:
        (args.out/'prepare-report.json').write_text(json.dumps(report,indent=2)+'\n')
        print(json.dumps(report));sys.exit(0)
    try:
        ok=render(html,args.out.resolve(),report)
    except Exception as e:
        report.update({'valid':False,'error':str(e)})
        (args.out/'render-report.json').write_text(json.dumps(report,indent=2)+'\n')
        print(json.dumps(report));ok=False
    sys.exit(0 if ok else 1)
