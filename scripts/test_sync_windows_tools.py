import hashlib
import json
import runpy
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

module = runpy.run_path(str(Path(__file__).with_name('sync-windows-tools.py')))
sync = module['sync']
env = sync.__globals__


def asset(name, n):
    return dict(name=name, id=n, state='uploaded', size=42, created_at='2026-12-19',
                label=name[:-4]+' 1.0.'+str(n), digest='sha256:'+hashlib.sha256(str(n).encode()).hexdigest())


class MirrorTest(unittest.TestCase):
    def setUp(self):
        self.files = {name:asset(name,n) for n,name in enumerate(sorted(env['REQUIRED']))}
        self.index = dict(assets=list(self.files.values()),notes={})
        self.writes = []
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.tmp = Path(tmp.name)

    def storage(self, action, key, path):
        if action=='get':
            path.write_text(json.dumps(self.index))
        else:
            self.writes.append(key)
            if key=='index.json':
                self.index=json.loads(path.read_bytes())

    def run_sync(self, changed=False):
        reads=iter([self.files, {} if changed else self.files])
        def fetch(a,dest):
            dest.write_text('{}')
        with patch.dict(env, metadata=lambda path:dict(private=True,full_name=env['REPO']),
                        read_release=lambda:next(reads),storage=self.storage,fetch=fetch):
            sync(self.tmp)

    def test_no_change(self):
        self.run_sync()
        self.assertEqual(self.writes,[])

    def test_mousecast_is_optional_and_has_history(self):
        name = 'MouseCast.exe'
        self.assertNotIn(name, env['REQUIRED'])
        self.assertIn(name, env['CURRENT'])
        self.assertTrue(env['ARCHIVE'].fullmatch('MouseCast-1.0.0.exe'))
        self.files[name] = asset(name, 35)
        self.run_sync()
        self.assertEqual(len(self.writes), 2)
        self.assertIn(name, [a['name'] for a in self.index['assets']])

    def test_wallpaper_is_optional_and_has_history(self):
        name = 'VoiceOrbWallpaper.exe'
        self.assertNotIn(name, env['REQUIRED'])
        self.assertIn(name, env['CURRENT'])
        self.assertTrue(env['ARCHIVE'].fullmatch('VoiceOrbWallpaper-1.0.0.exe'))
        self.files[name] = asset(name, 35)
        self.run_sync()
        self.assertEqual(len(self.writes), 2)
        self.assertIn(name, [a['name'] for a in self.index['assets']])

    def test_optional_setups(self):
        for i, name in enumerate(sorted(env['SETUPS']), 20):
            self.files[name+'.exe']=asset(name+'.exe',i)
        self.run_sync()
        self.assertEqual(len(self.writes),6)
        self.assertEqual(self.writes[-1],'index.json')
        self.writes.clear()
        self.run_sync()
        self.assertEqual(self.writes,[])

    def test_replace_and_backfill(self):
        name='Signal-Tester.exe'
        old=self.files[name]
        self.files[name]=asset(name,9)
        archive='Signal-Tester-1.0.7.exe'
        self.files[archive]=asset(archive,7)
        self.run_sync()
        self.assertEqual(len(self.writes),3)
        self.assertEqual(self.writes[-1],'index.json')
        self.assertIn(dict(old,name='Signal-Tester-1.0.'+str(old['id'])+'.exe'),self.index['assets'])
        self.writes.clear()
        self.run_sync()
        self.assertEqual(self.writes,[])

    def test_changed_release_keeps_index(self):
        self.files['C1-Studio.exe']=asset('C1-Studio.exe',10)
        with self.assertRaises(RuntimeError):
            self.run_sync(True)
        self.assertNotIn('index.json',self.writes)

    def test_paginated_release(self):
        pages=iter([dict(draft=False,prerelease=False,tag_name='windows-tools',id=1),
                    [asset('irrelevant.txt',1)]*100,list(self.files.values())])
        with patch.dict(env,metadata=lambda path:next(pages)):
            self.assertEqual(module['read_release'](),self.files)

    def test_checksum_failure(self):
        import io
        with patch.dict('os.environ',RELEASE_READ_TOKEN='test'), patch('urllib.request.build_opener') as opener:
            opener.return_value.open.return_value=io.BytesIO(b'bad')
            with self.assertRaisesRegex(RuntimeError,'integrity'):
                module['fetch'](asset('a.exe',1),self.tmp/'test.exe')


if __name__=='__main__':
    unittest.main()
