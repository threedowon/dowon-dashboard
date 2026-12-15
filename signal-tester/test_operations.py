import json
from pathlib import Path
import tempfile
import unittest
import threading
import urllib.request
import urllib.error
from http.server import BaseHTTPRequestHandler, HTTPServer
from tester_operations import Operations
from signal_tester import Store, create_server

CONNECTION = {'version': 1, 'endpoint': 'https://api.3dowon.com', 'deviceId': '12345678-1234-1234-1234-123456789abc',
              'source': 'signal-tester', 'contentId': 'SKZ', 'label': 'SKZ-01', 'token': 't'*48}


class OperationsTests(unittest.TestCase):
    def test_native_transport_identifies_the_application_and_refuses_redirects(self):
        requests = []
        class Handler(BaseHTTPRequestHandler):
            def log_message(self, *_args):
                pass
            def do_POST(self):
                requests.append((self.path, self.headers.get('User-Agent'), self.headers.get('Authorization')))
                self.rfile.read(int(self.headers['Content-Length']))
                if self.path == '/redirect':
                    self.send_response(307)
                    self.send_header('Location', '/unexpected')
                    self.end_headers()
                else:
                    self.send_response(200)
                    self.end_headers()
                    self.wfile.write(b'{"accepted":[]}')
        server = HTTPServer(('127.0.0.1', 0), Handler)
        thread = threading.Thread(target=server.serve_forever, daemon=True)
        thread.start()
        base = 'http://127.0.0.1:' + str(server.server_port)
        try:
            self.assertEqual(Operations.http(base+'/events', {'events': []}, 'test-key'), {'accepted': []})
            self.assertTrue(requests[0][1].startswith('SignalTester/'))
            self.assertEqual(requests[0][2], 'Bearer test-key')
            with self.assertRaises(urllib.error.HTTPError) as caught:
                Operations.http(base+'/redirect', {}, 'test-key')
            caught.exception.close()
            self.assertEqual([r[0] for r in requests], ['/events', '/redirect'])
        finally:
            server.shutdown()
            server.server_close()
            thread.join(3)

    def test_project_enrollment_and_records_preserve_project_and_content(self):
        with tempfile.TemporaryDirectory() as folder:
            client = Operations(Path(folder)/'operations.sqlite', cipher=lambda v, **_: v)
            try:
                connection = {**CONNECTION, 'projectId': 'other-project', 'projectName': 'Other Project', 'contentId': 'entrance', 'contentName': 'Entrance'}
                client.configure({'connection': connection, 'enabled': True})
                client.incident('connection', 'sensor', 'disconnected')
                if hasattr(client, 'persist_pending'):
                    client.persist_pending()
                event = json.loads(client.db.execute('SELECT body FROM events').fetchone()[0])
                self.assertEqual(event['projectId'], 'other-project')
                self.assertEqual(event['contentId'], 'entrance')
                self.assertEqual(client.status()['projectName'], 'Other Project')
                with self.assertRaises(ValueError):
                    client.configure({'connection': {**connection, 'projectId': 'invalid project'}, 'enabled': True})
            finally:
                client.close()

    def test_project_direct_connection_preserves_null_content(self):
        with tempfile.TemporaryDirectory() as folder:
            client = Operations(Path(folder)/'operations.sqlite', cipher=lambda v, **_: v)
            try:
                connection = {**CONNECTION, 'projectId': 'lighting', 'projectName': 'Lighting', 'contentId': None, 'contentName': None}
                client.configure({'connection': connection, 'enabled': True})
                client.incident('connection', 'sensor', 'disconnected')
                if hasattr(client, 'persist_pending'):
                    client.persist_pending()
                event = json.loads(client.db.execute('SELECT body FROM events').fetchone()[0])
                self.assertIsNone(event['contentId'])
                self.assertEqual(client.status()['contentName'], '')
            finally:
                client.close()

    def test_durable_retry_acks_and_no_experience_events(self):
        with tempfile.TemporaryDirectory() as folder:
            file = Path(folder)/'operations.sqlite'
            now = [1000000000]
            sent = []
            def offline(*_):
                raise OSError('offline')
            client = Operations(file, cipher=lambda v, **_: v, transport=offline, clock=lambda: now[0])
            client.configure({'connection': CONNECTION, 'enabled': True})
            client.observe({'ok': False, 'direction': 'TX', 'stage': 'send', 'label': '실패', 'target': {'id': 'sensor'}})
            client.observe({'ok': False, 'direction': 'TX', 'stage': 'send', 'label': '실패', 'target': {'id': 'sensor'}})
            client.observe({'ok': False, 'stage': 'cooldown', 'target': {'id': 'sensor'}})
            self.assertEqual(client.status()['pending'], 1)
            client.flush()
            original = client.db.execute('SELECT id FROM events').fetchone()[0]
            client.close()
            def online(url, body, token):
                sent.extend(body['events'])
                return {'accepted': [e['id'] for e in body['events']]}
            client = Operations(file, cipher=lambda v, **_: v, transport=online, clock=lambda: now[0])
            client.observe({'ok': True, 'direction': 'TX', 'stage': 'send', 'target': {'id': 'sensor'}})
            client.flush()
            self.assertEqual(client.status()['pending'], 0)
            self.assertEqual(sent[0]['id'], original)
            self.assertEqual([e['kind'] for e in sent], ['error', 'recovered'])
            self.assertNotIn(CONNECTION['token'], json.dumps(client.status()))
            client.close()

    def test_partial_ack_and_wrong_program_enrollment_do_not_discard_records(self):
        with tempfile.TemporaryDirectory() as folder:
            client = Operations(Path(folder)/'operations.sqlite', cipher=lambda v, **_: v, transport=lambda *_: {'accepted': []})
            with self.assertRaises(ValueError):
                client.configure({'connection': {**CONNECTION, 'source': 'player'}, 'enabled': True})
            client.configure({'connection': CONNECTION, 'enabled': True})
            client.incident('connection', 'one', 'disconnected')
            client.flush()
            self.assertEqual(client.status()['pending'], 1)
            with self.assertRaises(ValueError):
                client.configure({'connection': {**CONNECTION, 'deviceId': '22345678-1234-1234-1234-123456789abc'}, 'enabled': True})
            client.close()

    def test_armed_sensor_timeout_and_recovery_only(self):
        with tempfile.TemporaryDirectory() as folder:
            client = Operations(Path(folder)/'operations.sqlite', cipher=lambda v, **_: v)
            client.configure({'connection': CONNECTION, 'enabled': True})
            monitor = {'id': 'sensor', 'sourceId': 'serial', 'status': 'Data timeout', 'live': False}
            client.monitor({'armedSources': ['other'], 'monitors': [monitor]})
            self.assertEqual(client.status()['pending'], 0)
            client.monitor({'armedSources': ['serial'], 'monitors': [monitor]})
            client.monitor({'armedSources': ['serial'], 'monitors': [{**monitor, 'status': 'Receiving', 'live': True}]})
            self.assertEqual(client.status()['pending'], 2)
            client.close()

    def test_store_hook_keeps_credentials_out_of_workspace_and_sensor_failures_nonfatal(self):
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)
            store = Store(root/'workspace.json')
            client = Operations(root/'operations.sqlite', cipher=lambda v, **_: v)
            client.configure({'connection': CONNECTION, 'enabled': True})
            store.operations = client
            store.emit({'ok': False, 'direction': 'SYSTEM', 'stage': 'open', 'status': 'error', 'label': 'USB disconnected'})
            self.assertEqual(client.status()['pending'], 1)
            self.assertNotIn('token', json.dumps(store.snapshot()))
            client.close()
            # A failed telemetry disk must not prevent local event delivery.
            result = store.emit({'ok': False, 'direction': 'SYSTEM', 'stage': 'open', 'status': 'error'})
            self.assertIn('id', result)

    def test_local_api_requires_pairing_token_and_saves_configuration_without_workspace_secrets(self):
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)
            client = Operations(root/'operations.sqlite', cipher=lambda v, **_: v, transport=lambda _url, body, _token: {'accepted': [e['id'] for e in body['events']]})
            store = Store(root/'workspace.json')
            server = create_server(store, operations=client)
            thread = threading.Thread(target=server.serve_forever, daemon=True)
            thread.start()
            base = 'http://127.0.0.1:' + str(server.server_port)
            def configure(token):
                request = urllib.request.Request(base+'/api/operations/configure',
                    data=json.dumps({'connection': CONNECTION, 'enabled': False}).encode(),
                    headers={'Content-Type': 'application/json', 'X-Tester-Token': token})
                with urllib.request.urlopen(request, timeout=3) as response:
                    return json.load(response)
            try:
                with self.assertRaises(urllib.error.HTTPError) as caught:
                    configure('wrong')
                self.assertEqual(caught.exception.code, 403)
                caught.exception.close()
                result = configure(server.token)
                self.assertTrue(result['connected'])
                self.assertNotIn('secret', result)
                self.assertNotIn('token', json.dumps(store.snapshot()))
                with urllib.request.urlopen(base+'/operations.js') as response:
                    self.assertIn(b'operations/configure', response.read())
            finally:
                server.shutdown()
                server.server_close()
                thread.join(3)


if __name__ == '__main__':
    unittest.main()
