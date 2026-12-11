#!/usr/bin/env python3
import hashlib,json,lzma,os,re,subprocess,urllib.request
from pathlib import Path
base=Path('/home/mirror/family-mirror-browser-test/mesa-25.1.7')
for name in ('metadata','debs','prefix','logs'):(base/name).mkdir(exist_ok=True)
origin='https://snapshot.debian.org/archive/debian/20250805T000000Z/'
versions={'libegl-mesa0':'25.1.7-1','libgbm1':'25.1.7-1','libgl1-mesa-dri':'25.1.7-1','mesa-libgallium':'25.1.7-1','libllvm20':'1:20.1.6-1~exp1','libdrm2':'2.4.125-1','libdrm-amdgpu1':'2.4.125-1','libdrm-common':'2.4.125-1'}

def run(args,env=None):return subprocess.check_output(args,stderr=subprocess.STDOUT,text=True,env=env)
def digest(data):return hashlib.sha256(data).hexdigest()
def fetch(url,target,expected=None):
 if target.exists() and expected and digest(target.read_bytes())==expected:return target.read_bytes()
 data=urllib.request.urlopen(url,timeout=90).read()
 if expected and digest(data)!=expected:raise RuntimeError('SHA256 mismatch '+url)
 target.write_bytes(data)
 return data

def paragraphs(txt):
 for block in txt.split('\n\n'):
  out={};key=None
  for line in block.splitlines():
   if line.startswith((' ','\t')) and key:out[key]+='\n'+line[1:]
   elif ': ' in line:key,value=line.split(': ',1);out[key]=value
   elif line.endswith(':'):key=line[:-1];out[key]=''
  if out:yield out

before=run(['dpkg-query','-W','-f=${binary:Package}\t${Version}\n'])
(base/'logs/installed-before.txt').write_text(before)
(base/'logs/services-before.txt').write_text(run(['systemctl','list-units','--type=service','--all','--no-pager','--plain','family-mirror*']))
print('Fetching and verifying historical Debian InRelease',flush=True)
fetch(origin+'dists/experimental/InRelease',base/'metadata/InRelease')
release=base/'metadata/Release.verified'
if release.exists():release.unlink()
sig=run(['sqv','--keyring=/usr/share/keyrings/debian-archive-keyring.gpg','--output='+str(release),'--cleartext',str(base/'metadata/InRelease')])
(base/'logs/inrelease-signature.txt').write_text(sig)
print(sig.strip(),flush=True)
release_fields=next(paragraphs(release.read_text()))
index_path='main/binary-arm64/Packages.xz'
index_record=next(line.split() for line in release_fields['SHA256'].splitlines() if line.split() and line.split()[-1]==index_path)
compressed=fetch(origin+'dists/experimental/'+index_path,base/'metadata/Packages.xz',index_record[0])
if len(compressed)!=int(index_record[1]):raise RuntimeError('Index size mismatch')
packages={f['Package']:f for f in paragraphs(lzma.decompress(compressed).decode()) if f.get('Package') in versions}
assert set(packages)==set(versions)
installed={line.split('\t')[0].split(':')[0]:line.split('\t')[1] for line in before.splitlines()}
selected={name:packages[name]['Version'] for name in packages}
for name,wanted in versions.items():assert selected[name]==wanted,(name,selected[name],wanted)
checks=[]
for name,pkg in packages.items():
 for group in filter(None,(x.strip() for x in pkg.get('Depends','').split(','))):
  choices=[]
  for alt in group.split('|'):
   m=re.fullmatch(r'\s*([a-z0-9+.-]+)(?::[a-z0-9]+)?\s*(?:\((<<|<=|=|>=|>>)\s*([^)]*)\))?\s*',alt)
   if not m:raise RuntimeError('Unhandled dependency '+alt)
   dep,op,ver=m.groups();actual=selected.get(dep,installed.get(dep));ok=bool(actual)
   if ok and op:ok=subprocess.run(['dpkg','--compare-versions',actual,op,ver],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL).returncode==0
   choices.append({'name':dep,'actual':actual,'source':'prefix' if dep in selected else 'system','ok':ok})
  record={'package':name,'dependency':group,'satisfied':any(x['ok'] for x in choices),'choices':choices};checks.append(record)
  if not record['satisfied']:raise RuntimeError('Unsatisfied '+json.dumps(record))
(base/'dependency-checks.json').write_text(json.dumps(checks,indent=2)+'\n')
print('Dependencies satisfied:',len(checks),flush=True)
manifest=[]
for name in sorted(packages):
 pkg=packages[name];url=origin+pkg['Filename'];target=base/'debs'/Path(pkg['Filename']).name
 print('Downloading',name,pkg['Version'],pkg['Size'],'bytes',flush=True)
 data=fetch(url,target,pkg['SHA256'])
 if len(data)!=int(pkg['Size']):raise RuntimeError('Package size mismatch '+name)
 control=run(['dpkg-deb','-f',str(target),'Package','Version','Architecture'])
 (base/'logs'/(name+'-control.txt')).write_text(control)
 subprocess.run(['dpkg-deb','-x',str(target),str(base/'prefix')],check=True)
 manifest.append({'package':name,'version':pkg['Version'],'architecture':pkg['Architecture'],'url':url,'filename':target.name,'size':len(data),'sha256':digest(data),'installedSizeKiB':int(pkg['Installed-Size']),'depends':pkg.get('Depends','')})
lib=base/'prefix/usr/lib/aarch64-linux-gnu'
env=dict(os.environ,LD_LIBRARY_PATH=str(lib))
lddfiles=['libEGL_mesa.so.0','libgbm.so.1','libgallium-25.1.7-1.so','libLLVM.so.20.1','libdrm.so.2','libdrm_amdgpu.so.1']
lddresult={}
for name in lddfiles:
 path=lib/name
 if not path.exists():raise RuntimeError('Expected ELF missing '+str(path))
 output=run(['ldd',str(path)],env)
 if 'not found' in output:raise RuntimeError('Unresolved dependency '+output)
 (base/'logs'/(name+'-ldd.txt')).write_text(output);lddresult[name]='all dependencies resolved'

def helper(prefix):
 p=str(prefix);l=p+'/usr/lib/aarch64-linux-gnu'
 return '#!/bin/sh\nset -eu\nexport LD_LIBRARY_PATH='+l+'${LD_LIBRARY_PATH:+:$LD_LIBRARY_PATH}\nexport LIBGL_DRIVERS_PATH='+l+'/dri\nexport GBM_BACKENDS_PATH='+l+'/gbm\nexport __EGL_VENDOR_LIBRARY_FILENAMES='+p+'/egl-vendor.json\nexec "$@"\n'
private='/usr/local/lib/family-mirror/mesa-25.1.7'
(base/'with-mesa-25.1.7.sh').write_text(helper(private))
(base/'egl-vendor.json').write_text(json.dumps({'file_format_version':'1.0.0','ICD':{'library_path':private+'/usr/lib/aarch64-linux-gnu/libEGL_mesa.so.0'}},indent=2)+'\n')
(base/'with-mesa-25.1.7.sh').chmod(0o755)
after=run(['dpkg-query','-W','-f=${binary:Package}\t${Version}\n'])
(base/'logs/installed-after.txt').write_text(after)
assert before==after,'Installed package inventory changed concurrently; review'
services_after=run(['systemctl','list-units','--type=service','--all','--no-pager','--plain','family-mirror*'])
(base/'logs/services-after.txt').write_text(services_after)
result={'purpose':'Isolated Mesa25.1.7 FDO compatibility candidate; not activated','source':origin,'suite':'experimental','historicalSnapshotFreshness':'Intentional historical snapshot; cryptographic signature and SHA256 chain verified, current Release freshness not asserted','inReleaseSHA256':digest((base/'metadata/InRelease').read_bytes()),'indexSHA256':index_record[0],'signatureVerification':sig.strip(),'packages':manifest,'downloadBytes':sum(x['size'] for x in manifest),'installedSizeKiB':sum(x['installedSizeKiB'] for x in manifest),'dependencyExpressionsSatisfied':len(checks),'ldd':lddresult,'installedPackageInventoryUnchanged':before==after,'privateRuntimePrefix':private,'activation':'not activated; helper only prepared'}
(base/'manifest.json').write_text(json.dumps(result,indent=2)+'\n')
print(json.dumps({k:v for k,v in result.items() if k!='packages'}),flush=True)
print('READY_FOR_PRIVATE_STAGE',flush=True)
