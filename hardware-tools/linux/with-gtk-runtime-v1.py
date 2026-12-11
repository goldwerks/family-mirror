#!/usr/bin/python3
"""Pin the optional GTK optimization; fall back to the original kiosk command."""
import hashlib
import json
import os
from pathlib import Path
import re
import sys

ROOT=Path('/usr/local/lib/family-mirror')
LIBRARY=ROOT/'libmirror-gtk-opaque-page-runtime-v1.so'
MANIFEST=ROOT/'gtk-opaque-runtime-v1.json'
COMMAND=['/usr/bin/python3','-B',str(ROOT/'kiosk.py')]
RUNTIME='/run/family-mirror-kiosk'

def sha(path):
    with Path(path).open('rb') as stream:
        return hashlib.file_digest(stream,'sha256').hexdigest()

def prepare(command,environ,manifest_path=MANIFEST,library=LIBRARY):
    env=dict(environ)
    preloads=[p for p in re.split(r'[:\s]+',env.get('LD_PRELOAD','')) if p and p!=str(library)]
    if preloads:env['LD_PRELOAD']=':'.join(preloads)
    else:env.pop('LD_PRELOAD',None)
    requested=env.pop('MIRROR_GTK_OPAQUE_RUNTIME_MODE','enabled')
    env.pop('MIRROR_GTK_OPAQUE_RUNTIME_STATUS_DIR',None)
    reason=None
    if environ.get('MIRROR_GTK_OPAQUE_RUNTIME_DISABLE')=='1':reason='explicitly disabled'
    elif command!=COMMAND:reason='unexpected kiosk command'
    elif env.get('RUNTIME_DIRECTORY')!=RUNTIME:reason='unexpected private runtime directory'
    elif requested not in ('enabled','observe'):reason='unknown optimization mode'
    else:
        try:
            manifest=json.loads(Path(manifest_path).read_text())
            if not isinstance(manifest,dict):raise ValueError('manifest must be an object')
            if manifest.get('schema')!='mirror-gtk-opaque-runtime-v1':raise ValueError('manifest schema differs')
            if manifest.get('library_path')!=str(library):raise ValueError('library path differs')
            for key in ('library_sha256','gdk_sha256'):
                if not re.fullmatch('[0-9a-f]{64}',manifest.get(key,'')):raise ValueError('missing hash pin')
            if sha(library)!=manifest['library_sha256']:raise ValueError('runtime library hash differs')
            if sha(manifest['gdk_path'])!=manifest['gdk_sha256']:raise ValueError('GDK hash differs')
        except (OSError,ValueError,TypeError,KeyError) as error:
            reason=str(error)
    if reason:return env,{'enabled':False,'reason':reason}
    preloads.append(str(library))
    env['LD_PRELOAD']=':'.join(preloads)
    env['MIRROR_GTK_OPAQUE_RUNTIME_MODE']=requested
    env['MIRROR_GTK_OPAQUE_RUNTIME_STATUS_DIR']=RUNTIME
    return env,{'enabled':True,'mode':requested,'library':str(library)}

def main():
    check=sys.argv[1:]==['--check']
    command=COMMAND if check else sys.argv[1:]
    if not command:raise SystemExit('Expected the kiosk command')
    env,status=prepare(command,os.environ)
    if check:
        print(json.dumps(status));return
    print('GTK runtime startup: '+json.dumps(status),file=sys.stderr,flush=True)
    os.execvpe(command[0],command,env)

if __name__=='__main__':main()
