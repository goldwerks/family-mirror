"""Offline ownership/state/API fixtures. No Gst libraries or device calls."""
import ast, ctypes as C, importlib.util, json, pathlib, re
from live_common import validate_control, owner_token, NATIVE_BACKGROUNDS

ROOT = pathlib.Path(__file__).resolve().parent
spec = importlib.util.spec_from_file_location('native_player',ROOT/'native-player.py')
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)

def control(**changes):
    return {'version':1,'style':'ocean','motionEnabled':True,'motionLevel':'lively',
            'awake':True,'visible':True,'reduced':False,'dialogOpen':False,'active':True,'rate':1,**changes}

class Fake:
    def __init__(self): self.states=[];self.seeks=[];self.accept=True
    def position(self,pipeline,format,position):
        assert pipeline == 11 and format == 3
        position._obj.value = 4_000_000_000
        return 1
    def seek_full(self,*arguments): self.seeks.append(arguments);return self.accept
    def state(self,*arguments): self.states.append(arguments);return 1

checks=[]
expected_media = {
    'ocean':'/home/mirror/family-mirror/public/media/fullres-v1/ocean-loop.mp4',
    'cyberpunk-retro':'/home/mirror/family-mirror/public/media/fullres-v1/cyberpunk-retro-loop.mp4',
    'digital-rise':'/home/mirror/family-mirror/public/media/fullres-v1/digital-rise-loop.mp4',
    'deep-sea':'/home/mirror/family-mirror/public/media/fullres-v1/deep-sea-loop.mp4',
    'aquarium':'/home/mirror/family-mirror/public/media/fullres-v1/aquarium-loop.mp4',
    'aquarium-static':'/home/mirror/family-mirror/public/media/fullres-v1/aquarium-static-loop.mp4',
}
assert NATIVE_BACKGROUNDS == expected_media
suffix = (' ! qtdemux ! h264parse ! v4l2slh264dec '
          '! video/x-raw(memory:DMABuf),format=DMA_DRM,drm-format=NV12 '
          '! waylandsink name=direct_sink fullscreen=true sync=true')
for style, media in expected_media.items():
    assert module.pipeline_for(style) == 'filesrc location=' + media + suffix
    fake=Fake();published=[];player=module.Player(fake,11,published.append)
    active = control(style=style)
    validate_control(active)
    player.apply(active)
    assert fake.states == [(11,4)] and not fake.seeks
    player.apply(control(style=style,motionLevel='subtle',rate=.7))
    assert fake.seeks[-1] == (11,.7,3,5,1,4_000_000_000,0,-1)
    player.eos(20)
    assert fake.seeks[-1] == (11,.7,3,5,1,0,0,-1) and player.loops == 1
    player.apply(control(style=style,motionLevel='subtle',rate=.7,awake=False,active=False))
    assert fake.states[-1] == (11,3)
    player.apply(control(style=style,motionLevel='subtle',rate=.7))
    assert fake.states[-1] == (11,4) and len(fake.seeks) == 2
    try: player.eos(20.2)
    except RuntimeError: pass
    else: raise AssertionError('Immediate EOS accepted')
    fake.accept=False
    try: player.eos(22)
    except RuntimeError: pass
    else: raise AssertionError('Failed seek accepted')
    checks.append(style + ': fixed media, lively/subtle, position-preserving rate, EOS rate, same-pipeline pause/resume and seek failure guards')
    for changed in [{'awake':False},{'visible':False},{'reduced':True},{'dialogOpen':True},{'motionEnabled':False}]:
        try: validate_control(control(style=style,**changed))
        except ValueError: pass
        else: raise AssertionError('Invalid active state accepted: '+repr(changed))
        validate_control(control(style=style,**changed,active=False))
    checks.append(style + ': all lifecycle gates fail closed while permitting deliberate pause')
for style in ['base-style-1','fui-cyan','fui-cinematic','fui-amber']:
    try: validate_control(control(style=style))
    except ValueError: pass
    else: raise AssertionError('Non-native style allowed active video')
    validate_control(control(style=style,active=False))
checks.append('all non-native styles require paused video')
for unknown in ['https://example.test/video.mp4','file:///tmp/video.mp4','../ocean','ocean ! fakesink','cyberpunk-retro;echo test','../digital-rise','digital-rise ! fakesink','../deep-sea','deep-sea ! fakesink','../aquarium','aquarium ! fakesink','',None,[]]:
    try: module.pipeline_for(unknown)
    except (KeyError,TypeError): pass
    else: raise AssertionError('Unapproved media selector accepted: '+repr(unknown))
checks.append('unknown, URI, path and pipeline-injection selectors rejected before parse')
for value in [True,0,2,float('nan')]:
    try: validate_control(control(rate=value))
    except ValueError: pass
    else: raise AssertionError('Invalid rate accepted')
checks.append('rate whitelist rejects bool and nonfinite data')
owned=control(host_pid=123,owner='a'*32,sequence=1)
validate_control(owned,True)
for changed in [{'host_pid':True},{'owner':'wrong'},{'sequence':0}]:
    try: validate_control({**owned,**changed},True)
    except ValueError: pass
    else: raise AssertionError('Invalid owner accepted')
assert owner_token(pathlib.Path('/private/run-live-'+('a'*32)+'/native')) == 'a'*32
checks.append('owner and sequence gates')
for path in ROOT.glob('*.py'): ast.parse(path.read_text())
host=ast.parse((ROOT/'kiosk-live.py').read_text())
allow=next(ast.literal_eval(n.value) for n in host.body if isinstance(n,ast.Assign) and any(isinstance(t,ast.Name) and t.id=='allow' for t in n.targets))
assert allow == ['http://127.0.0.1/*'], 'WebKit UserContentURLPattern forbids port in host'
checks.append('injection pattern is valid portless loopback; bridge retains exact-origin gate')
rules=next(ast.literal_eval(n.value) for n in host.body if isinstance(n,ast.Assign) and any(isinstance(t,ast.Name) and t.id=='rules' for t in n.targets))
assert len(rules) == 6
assert all('|' not in rule['trigger']['url-filter'] for rule in rules)
patterns=[re.compile(rule['trigger']['url-filter']) for rule in rules]
for leaf in ['ocean-scene.js','cyberpunk-scene.js','digital-rise-scene.js','deep-sea-scene.js','aquarium-scene.js','fui-rails.js']:
    for query in ['', '?v=2']:
        assert sum(bool(pattern.fullmatch('http://127.0.0.1:8792/styles/'+leaf+query)) for pattern in patterns) == 1
for url in ['http://127.0.0.1:8792/app.js','http://127.0.0.1:8792/styles/controls.js','http://example.test/styles/ocean-scene.js','http://127.0.0.1:8793/styles/cyberpunk-scene.js','http://127.0.0.1:8792/styles/cyberpunk-scene.js.evil']:
    assert not any(pattern.fullmatch(url) for pattern in patterns)
for leaf in ['digital-rise-scene.js','deep-sea-scene.js','aquarium-scene.js']:
    for url in ['http://127.0.0.1:8793/styles/'+leaf,
                'https://127.0.0.1:8792/styles/'+leaf,
                'http://localhost:8792/styles/'+leaf,
                'http://example.test/styles/'+leaf,
                'http://127.0.0.1:8792/styles/'+leaf+'.evil',
                'http://127.0.0.1:8792/other/'+leaf]:
        assert not any(pattern.fullmatch(url) for pattern in patterns)
assert all(rule['action']['type']=='block' and rule['trigger']['resource-type']==['script'] for rule in rules)
checks.append('private content filter blocks all five duplicate browser background decoders and original rails, exact local origin only')
print(json.dumps({'passed':len(checks),'checks':checks},indent=2))
