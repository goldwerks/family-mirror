"""Private prototype's small, bounded local-state contract."""
import json, os, re, stat, uuid
from pathlib import Path

BASE = Path('/home/mirror/family-mirror-browser-test/live-dashboard-v1')
NATIVE_BACKGROUNDS = {
    'ocean': '/home/mirror/family-mirror/public/media/fullres-v1/ocean-loop.mp4',
    'cyberpunk-retro': '/home/mirror/family-mirror/public/media/fullres-v1/cyberpunk-retro-loop.mp4',
    'digital-rise': '/home/mirror/family-mirror/public/media/fullres-v1/digital-rise-loop.mp4',
    'deep-sea': '/home/mirror/family-mirror/public/media/fullres-v1/deep-sea-loop.mp4',
    'aquarium': '/home/mirror/family-mirror/public/media/fullres-v1/aquarium-loop.mp4',
    'aquarium-static': '/home/mirror/family-mirror/public/media/fullres-v1/aquarium-static-loop.mp4',
}
STYLES = {'base-style-1', 'fui-cyan', 'fui-cinematic', 'fui-amber', *NATIVE_BACKGROUNDS}

def run_directory():
    path = Path(os.environ['MIRROR_LIVE_RUN_DIR']).resolve(strict=True)
    private = path.name == 'native' and path.parent.parent == BASE.resolve() and re.fullmatch(r'run-live-[a-f0-9]{32}', path.parent.name)
    production = os.environ.get('MIRROR_LIVE_PRODUCTION') == '1' and path.parent == Path('/run/family-mirror-kiosk/live') and re.fullmatch(r'run-[a-f0-9]{32}', path.name)
    if not (private or production):
        raise RuntimeError('Invalid private run directory')
    info = path.stat()
    if not stat.S_ISDIR(info.st_mode) or info.st_uid != os.getuid() or info.st_mode & 0o077:
        raise RuntimeError('Private run requires current-user ownership and0700 permissions')
    return path

def duration():
    seconds = int(os.environ.get('MIRROR_LIVE_MAX_SECONDS', '180'))
    if seconds == 0 and os.environ.get('MIRROR_LIVE_PRODUCTION') == '1':
        path = Path(os.environ['MIRROR_LIVE_RUN_DIR']).resolve(strict=True)
        if path.parent == Path('/run/family-mirror-kiosk/live'): return 0
    if not 30 <= seconds <= 600:
        raise RuntimeError('Prototype duration must be30..600seconds')
    return seconds

def owner_token(path):
    name = path.parent.name if path.name == 'native' else path.name
    token = name.rsplit('-',1)[-1]
    if not re.fullmatch('[a-f0-9]{32}',token): raise ValueError('Invalid run owner')
    return token

def atomic_write(path, value):
    data = value if isinstance(value, str) else json.dumps(value, separators=(',', ':')) + '\n'
    temporary = path.with_name('.' + path.name + '-' + uuid.uuid4().hex)
    descriptor = os.open(temporary, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
    try:
        with os.fdopen(descriptor, 'w', encoding='utf-8') as output:
            output.write(data)
        os.replace(temporary, path)
    finally:
        temporary.unlink(missing_ok=True)

def validate_control(value, require_owner=False):
    if not isinstance(value, dict) or value.get('version') != 1 or value.get('style') not in STYLES:
        raise ValueError('Invalid native UI state')
    booleans = ('motionEnabled','awake','visible','reduced','dialogOpen','active')
    if any(type(value.get(key)) is not bool for key in booleans):
        raise ValueError('Invalid native UI lifecycle flags')
    if value.get('motionLevel') not in ('subtle','lively'):
        raise ValueError('Invalid motion level')
    rate = .7 if value['motionLevel'] == 'subtle' else 1.0
    if type(value.get('rate')) not in (int, float) or value['rate'] != rate:
        raise ValueError('Invalid playback rate')
    allowed = value['style'] in NATIVE_BACKGROUNDS and value['motionEnabled'] and value['awake'] and value['visible'] and not value['reduced'] and not value['dialogOpen']
    if value['active'] and not allowed:
        raise ValueError('Active playback conflicts with lifecycle')
    if require_owner:
        if type(value.get('host_pid')) is not int or value['host_pid'] <= 1 or not re.fullmatch('[a-f0-9]{32}', value.get('owner','')):
            raise ValueError('Invalid host owner')
        if type(value.get('sequence')) is not int or value['sequence'] < 1:
            raise ValueError('Invalid host sequence')
    return value

def read_control(path):
    descriptor = os.open(path, os.O_RDONLY | os.O_NOFOLLOW)
    with os.fdopen(descriptor, 'rb') as source:
        info = os.fstat(source.fileno())
        if not stat.S_ISREG(info.st_mode) or info.st_uid != os.getuid() or info.st_mode & 0o077 or info.st_size > 4096:
            raise ValueError('Invalid UI state file')
        return validate_control(json.loads(source.read(4097)), True)
