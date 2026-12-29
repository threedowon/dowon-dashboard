"""Mirror verified private GitHub assets to the dashboard's private Software Center."""
import hashlib
import functools
import uuid
import json
import shutil
import subprocess
import os
import re
import tempfile
import urllib.request
from pathlib import Path
from urllib.parse import urlparse

ROOT = Path(__file__).resolve().parents[1]
REPO = 'threedowon/dfesta-japan'
APPS = ('SceneCast-Editor', 'SceneCast-Player', 'Signal-Tester', 'C1-Studio')
REQUIRED = {app+'.exe' for app in APPS}
SETUPS = tuple(app+'-Setup' for app in APPS) + ('SceneCast-Setup',)
STANDALONE = ('VoiceOrbWallpaper', 'MouseCast')
CURRENT = REQUIRED | {app+'.exe' for app in SETUPS + STANDALONE}
ARCHIVE = re.compile(r'(?:'+'|'.join(map(re.escape, APPS + SETUPS + STANDALONE))+r')-\d{1,9}(?:\.\d{1,9}){1,3}\.exe')
MANIFEST = 'software-center.json'
FIELDS = ('id','name','state','size','created_at','digest','label')

PREFIX = 'dowon-dashboard-transfers/software/dfesta-japan/windows-tools/'
WRANGLER = ['node', str(ROOT / 'node_modules/wrangler/bin/wrangler.js'), 'r2', 'object']

class AssetRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        url = urlparse(newurl)
        if url.scheme != 'https' or not (url.hostname or '').endswith('.githubusercontent.com'):
            raise RuntimeError('Unexpected download host')
        return urllib.request.Request(newurl)

def metadata(path):
    req = urllib.request.Request('https://api.github.com/repos/'+REPO+path,
        headers={'Authorization':'Bearer '+os.environ['RELEASE_READ_TOKEN'],
                 'Accept':'application/vnd.github+json'})
    with urllib.request.build_opener(AssetRedirect()).open(req,timeout=30) as response:
        return json.load(response)

def read_release():
    release = metadata('/releases/tags/windows-tools')
    if release['draft'] or release['prerelease'] or release['tag_name']!='windows-tools':
        raise RuntimeError('Unexpected release')
    assets = {}
    page = 1
    while True:
        rows = metadata(f"/releases/{release['id']}/assets?per_page=100&page={page}")
        for a in rows:
            name = a['name']
            if name.endswith(('.pending','.previous')):
                raise RuntimeError('Release replacement in progress')
            if name not in CURRENT and name!=MANIFEST and not ARCHIVE.fullmatch(name):
                continue
            if (a['state']!='uploaded' or not re.fullmatch(r'sha256:[0-9a-f]{64}',a.get('digest') or '')
                    or a['size']<=0 or name in assets):
                raise RuntimeError('Invalid or incomplete asset')
            if name in CURRENT and not re.fullmatch(re.escape(name[:-4])+r' \d{1,9}(?:\.\d{1,9}){1,3}(?: UTC)?',a.get('label') or ''):
                raise RuntimeError('Missing release version')
            assets[name]={key:a[key] for key in FIELDS}
        if len(rows)<100:
            break
        page+=1
    if not REQUIRED.issubset(assets):
        raise RuntimeError('Missing current EXE')
    return assets

def fetch(asset, dest):
    url = 'https://api.github.com/repos/threedowon/dfesta-japan/releases/assets/' + str(asset['id'])
    req = urllib.request.Request(url, headers={'Authorization': 'Bearer '+os.environ['RELEASE_READ_TOKEN'], 'Accept':'application/octet-stream'})
    with urllib.request.build_opener(AssetRedirect()).open(req,timeout=150) as r, dest.open('wb') as out:
        shutil.copyfileobj(r, out)
    with dest.open('rb') as f:
        digest = 'sha256:' + hashlib.file_digest(f, 'sha256').hexdigest()
    if digest != asset['digest'] or dest.stat().st_size != asset['size']:
        raise RuntimeError('Release integrity check failed')

@functools.cache
def r2_credentials():
    account=os.environ['CLOUDFLARE_ACCOUNT_ID']
    if not re.fullmatch('[a-f0-9]{32}',account):
        raise RuntimeError('Invalid account ID')
    token=os.environ['CLOUDFLARE_API_TOKEN']
    request=urllib.request.Request(f'https://api.cloudflare.com/client/v4/accounts/{account}/tokens/verify',
        headers={'Authorization':'Bearer '+token})
    with urllib.request.build_opener(AssetRedirect()).open(request,timeout=30) as response:
        info=json.load(response)['result']
    if info['status']!='active':
        raise RuntimeError('Inactive R2 account token')
    # https://developers.cloudflare.com/r2/api/tokens/
    return account,info['id'],hashlib.sha256(token.encode()).hexdigest()

def storage(action,key,path):
    env={k:v for k,v in os.environ.items() if k not in ('RELEASE_READ_TOKEN','CLOUDFLARE_API_TOKEN')}
    if os.environ.get('CLOUDFLARE_API_TOKEN'):
        account,access,secret=r2_credentials()
        env.update(AWS_ACCESS_KEY_ID=access,AWS_SECRET_ACCESS_KEY=secret,AWS_DEFAULT_REGION='auto',
                   AWS_REQUEST_CHECKSUM_CALCULATION='when_required',AWS_RESPONSE_CHECKSUM_VALIDATION='when_required')
        bucket,prefix=PREFIX.split('/',1)
        args=['aws','--endpoint-url','https://'+account+'.r2.cloudflarestorage.com',
              's3api',action+'-object','--bucket',bucket,'--key',prefix+key]
        if action=='put':
            args+=['--body',str(path)]
        elif action=='get':
            args.append(str(path))
    else:
        args=WRANGLER+[action,PREFIX+key,'--remote','--file',str(path)]
    result=subprocess.run(args,cwd=ROOT,capture_output=True,env=env)
    if result.returncode:
        code=re.search(rb'error \(([A-Za-z0-9]+)\)',result.stderr)
        raise RuntimeError('Private R2 '+action+' failed: '+(code[1].decode() if code else 'check credentials and index'))

def verify_write(tmp):
    key='checks/'+uuid.uuid4().hex
    sample=tmp/'probe'
    sample.write_text(key,encoding='utf8')
    storage('put',key,sample)
    try:
        storage('get',key,tmp/'check')
        if sample.read_bytes()!=(tmp/'check').read_bytes():
            raise RuntimeError('R2 round trip mismatch')
    finally:
        storage('delete',key,None)
    print('Private R2 write, read and cleanup verified.')

def sync(tmp):
    repo=metadata('')
    if not repo['private'] or repo['full_name'].lower()!=REPO:
        raise RuntimeError('Unexpected repository')
    assets=read_release()
    index=tmp/'index.json'
    storage('get','index.json',index)
    previous=json.loads(index.read_bytes())
    files={a['name']:a for a in previous['assets']}
    stored={a['digest'] for a in files.values()}
    notes=previous['notes'].copy()
    # Preserve the last known binary even when the publisher only replaces a fixed filename.
    for name in sorted(CURRENT.intersection(assets)):
        old=files.get(name)
        if old and old['digest']!=assets[name]['digest']:
            version=old['label'].split()[1]
            archive=name[:-4]+'-'+version+'.exe'
            if archive in files and files[archive]['digest']!=old['digest']:
                raise RuntimeError('Version conflict in archive')
            files[archive]={**old,'name':archive}
    for name,a in sorted(assets.items()):
        if name==MANIFEST:
            if a['size']>=512000:
                raise RuntimeError('Manifest too large')
            dest=tmp/'notes.json'
            fetch(a,dest)
            changes=json.loads(dest.read_bytes())
            if not isinstance(changes,dict) or not all(re.fullmatch(r'sha256:[0-9a-f]{64}',k)
                    and isinstance(v,str) and len(v)<=4000 for k,v in changes.items()):
                raise RuntimeError('Invalid change notes')
            notes.update(changes)
            continue
        if name not in CURRENT and name in files and files[name]['digest']!=a['digest']:
            raise RuntimeError('Archive digest changed')
        if a['digest'] not in stored:
            dest=tmp/'binary.exe'
            fetch(a,dest)
            storage('put',a['digest'][7:],dest)
            stored.add(a['digest'])
        files[name]=a
    catalog={'assets':list(files.values()),'notes':notes}
    if catalog==previous:
        print('Software Center is current.')
        return
    if read_release()!=assets:
        raise RuntimeError('Release changed during sync. Retry.')
    index.write_text(json.dumps(catalog),encoding='utf8')
    storage('put','index.json',index)
    print('Software Center updated.')

if __name__=='__main__':
    with tempfile.TemporaryDirectory() as directory:
        if os.environ.get('VERIFY_R2_WRITE')=='true':
            verify_write(Path(directory))
        sync(Path(directory))
