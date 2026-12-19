"""Mirror verified private GitHub assets to the dashboard's private Software Center."""
import hashlib
import json
import shutil
import subprocess
import sys
import tempfile
import urllib.request
from pathlib import Path
from urllib.parse import urlparse

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT.parent / 'Dfesta-Japan' / 'Tool' / 'releases'))
import publish

PREFIX = 'dowon-dashboard-transfers/software/dfesta-japan/windows-tools/'
WRANGLER = ['node', str(ROOT / 'node_modules/wrangler/bin/wrangler.js'), 'r2', 'object']

class AssetRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        url = urlparse(newurl)
        if url.scheme != 'https' or not (url.hostname or '').endswith('.githubusercontent.com'):
            raise RuntimeError('Unexpected download host')
        return urllib.request.Request(newurl)

def fetch(api, asset, dest):
    url = 'https://api.github.com/repos/threedowon/dfesta-japan/releases/assets/' + str(asset['id'])
    req = urllib.request.Request(url, headers={'Authorization': 'Bearer '+api.token, 'Accept':'application/octet-stream'})
    with urllib.request.build_opener(AssetRedirect()).open(req,timeout=150) as r, dest.open('wb') as out:
        shutil.copyfileobj(r, out)
    with dest.open('rb') as f:
        digest = 'sha256:' + hashlib.file_digest(f, 'sha256').hexdigest()
    if digest != asset['digest'] or dest.stat().st_size != asset['size']:
        raise RuntimeError('Release integrity check failed')

def put(key, path):
    subprocess.run(WRANGLER+['put',PREFIX+key,'--remote','--file',str(path)],cwd=ROOT,check=True)

def sync(tmp):
    api = publish.GitHub()
    repo = api.request('GET','')
    if not repo['private'] or repo['full_name'].lower()!='threedowon/dfesta-japan':
        raise RuntimeError('Unexpected repository')
    def read():
        r = api.request('GET','/releases/tags/windows-tools')
        if r['draft'] or r['prerelease']:
            raise RuntimeError('Unpublished release')
        return {a['name']:a for a in r['assets'] if a['state']=='uploaded'}
    assets = read()
    names = [app+'.exe' for app in publish.APPS]
    if not all(n in assets for n in names):
        raise RuntimeError('Missing current EXE, retry after publishing')
    index = tmp/'index.json'
    previous = subprocess.run(WRANGLER+['get',PREFIX+'index.json','--remote','--file',str(index)],cwd=ROOT,capture_output=True)
    if previous.returncode and '--initialize' not in sys.argv:
        raise RuntimeError('Cannot read existing index. Use --initialize only for first setup.')
    catalog = json.loads(index.read_bytes()) if not previous.returncode else {'assets':[], 'notes':{}}
    for name in names:
        a = assets[name]
        old = next((o for o in catalog['assets'] if o['name']==name),None)
        if old and old['id']==a['id'] and old['digest']==a['digest']:
            old['label']=a['label']
            continue
        print('Verifying',name,a['label'],flush=True)
        dest=tmp/name
        fetch(api,a,dest)
        put(a['digest'][7:],dest)
        if old:
            if old['digest']==a['digest']:
                catalog['assets'].remove(old)
            else:
                version=old['label'].split()[1]
                old['name']=name[:-4]+'-'+version+'.exe'
        catalog['assets'].append({k:a[k] for k in ('id','name','state','size','created_at','digest','label')})
    manifest=assets.get('software-center.json')
    if manifest and manifest['size']<512000:
        fetch(api,manifest,tmp/'notes.json')
        catalog['notes'].update(json.loads((tmp/'notes.json').read_bytes()))
    latest=read()
    if any(latest[n]['id']!=assets[n]['id'] for n in names):
        raise RuntimeError('Release changed during sync. Retry.')
    index.write_text(json.dumps(catalog),encoding='utf8')
    put('index.json',index)

if __name__=='__main__':
    with tempfile.TemporaryDirectory() as directory:
        sync(Path(directory))
