"""Connection labels and ports are immutable event snapshots, independent of readings."""
import json
from pathlib import Path
import tempfile
import unittest
from tester_operations import Operations, connection_context

CONFIG = {'version': 1, 'endpoint': 'https://api.3dowon.com', 'deviceId': '12345678-1234-1234-1234-123456789abc',
          'source': 'signal-tester', 'contentId': 'SKZ', 'label': 'SKZ-01', 'token': 't'*48}
PROFILE = dict(id='fsr-serial', name='FSR 입구', type='serial', device='COM9', token='never-upload', payload='never-upload')
CONTEXT = dict(id='fsr-serial', name='FSR 입구', type='serial', port='COM9')

class ConnectionContextTests(unittest.TestCase):
    def test_first_port_open_and_reconnect_are_distinct(self):
        with tempfile.TemporaryDirectory() as folder:
            client=Operations(Path(folder)/'history.sqlite',cipher=lambda v, **_:v)
            try:
                client.configure({'connection':CONFIG,'enabled':True})
                event=dict(target=PROFILE,direction='SYSTEM',stage='open',status='open',ok=True)
                client.observe(event)
                client.observe(dict(event,status='error',ok=False))
                client.observe(event)
                rows=[json.loads(row[0]) for row in client.db.execute('SELECT body FROM events ORDER BY rowid')]
                self.assertEqual([e['kind'] for e in rows],['connection.open','error','recovered'])
                self.assertTrue(all(e['connection']==CONTEXT for e in rows))
            finally:
                client.db.close()

    def test_offline_snapshot_survives_profile_edit_restart_and_recovery(self):
        sent=[]
        def offline(*args): raise OSError('offline')
        def online(url, body, token):
            sent.extend(body['events'])
            return {'accepted':[e['id'] for e in body['events']]}
        with tempfile.TemporaryDirectory() as folder:
            path=Path(folder)/'operations.sqlite'
            client=Operations(path,cipher=lambda v, **_:v,transport=offline)
            client.configure({'connection':CONFIG,'enabled':True})
            profile=dict(PROFILE)
            event=dict(target=profile,direction='SYSTEM',stage='connect',status='error',ok=False,label='Device not found')
            client.observe(event)
            profile.update(name='renamed',device='COM10')
            client.close()
            client=Operations(path,cipher=lambda v, **_:v,transport=online)
            try:
                client.flush()
                client.observe({**event,'ok':True,'status':'open'})
                client.flush()
            finally: client.close()
        self.assertEqual(len(sent),2)
        self.assertEqual(sent[0]['connection'],CONTEXT)
        self.assertEqual(sent[1]['connection'],dict(CONTEXT,name='renamed',port='COM10'))
        self.assertEqual([e['target'] for e in sent],['fsr-serial']*2)
        self.assertEqual([e['kind'] for e in sent],['error','recovered'])
        self.assertNotIn('never-upload',json.dumps(sent))

    def test_sensor_issue_identifies_source_without_changing_monitor_key(self):
        sent=[]
        def online(url,body,token):
            sent.extend(body['events']);return {'accepted':[e['id'] for e in body['events']]}
        with tempfile.TemporaryDirectory() as folder:
            client=Operations(Path(folder)/'ops.sqlite',cipher=lambda v, **_:v,transport=online)
            try:
                # Connecting before reporting is enabled still remembers the actual port.
                client.observe(dict(target=PROFILE,direction='SYSTEM',stage='connect',status='open',ok=True))
                client.configure({'connection':CONFIG,'enabled':True})
                client.monitor(dict(armedSources=['fsr-serial'],monitors=[dict(id='pressure',sourceId='fsr-serial',status='Data timeout')]))
                client.flush()
            finally:client.close()
        self.assertEqual(sent[0]['target'],'pressure')
        self.assertEqual(sent[0]['connection'],CONTEXT)

    def test_only_public_identity_fields_are_copied(self):
        self.assertEqual(connection_context(PROFILE),CONTEXT)
        self.assertNotIn('port',connection_context(dict(id='udp',type='udp',device='COM9',url='https://private')))
        self.assertNotIn('port',connection_context(dict(PROFILE,device='/private/path')))
        self.assertEqual(len(connection_context(dict(PROFILE,name='x'*200))['name']),160)
