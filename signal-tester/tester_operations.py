"""Independent, durable operations outbox. No readings or experience counts uploaded."""
import base64
import json
from pathlib import Path
import sqlite3
import threading
import time
import urllib.request
import urllib.error
import uuid
from datetime import datetime, timezone

from tester_version import VERSION

API = 'https://api.3dowon.com'


def connection_context(profile):
    """Copy only public connection identity; never packets, URLs or credentials."""
    import re
    if not isinstance(profile, dict):
        return None
    result = {key: str(profile.get(key) or '')[:limit] for key, limit in (('id', 100), ('name', 160))}
    kind = profile.get('type')
    if kind in ('serial', 'enttec', 'udp', 'http'):
        result['type'] = kind
    port = str(profile.get('device', profile.get('port', ''))).strip().upper()
    if kind in ('serial', 'enttec') and re.fullmatch(r'COM[1-9][0-9]{0,8}', port):
        result['port'] = port
    return result if result['id'] else None


def stamp(now):
    return datetime.fromtimestamp(now, timezone.utc).isoformat(timespec='milliseconds').replace('+00:00', 'Z')


def enrollment(value):
    import re
    if (not isinstance(value, dict) or value.get('version') != 1 or value.get('source') != 'signal-tester'
            or 'contentId' not in value or (value['contentId'] is not None and (not isinstance(value['contentId'], str) or not re.fullmatch(r'[A-Za-z0-9_-]{1,80}', value['contentId'])))
            or not isinstance(value.get('projectId', 'dfesta-japan'), str)
            or not re.fullmatch(r'[A-Za-z0-9_-]{1,80}', value.get('projectId', 'dfesta-japan'))
            or ('projectId' not in value and value['contentId'] != 'SKZ') or value.get('endpoint') != API
            or not re.fullmatch(r'[a-f0-9-]{36}', value.get('deviceId', ''))
            or not re.fullmatch(r'[A-Za-z0-9_-]{40,100}', value.get('token', ''))):
        raise ValueError('Signal Tester용 프로젝트 연결 설정 파일을 선택하세요.')
    return {key: value[key] for key in ('endpoint', 'deviceId', 'contentId', 'source', 'token')} | {'label': str(value.get('label', value['contentId']))[:80], 'projectId': value.get('projectId', 'dfesta-japan'), 'projectName': str(value.get('projectName', 'Dfesta-Japan' if 'projectId' not in value else '프로젝트'))[:80], 'contentName': str(value.get('contentName') or value['contentId'] or '')[:80]}


class Operations:
    def __init__(self, file, cipher=None, transport=None, clock=time.time):
        if cipher is None:
            from tester_cloud import protect
            cipher = protect
        file = Path(file)
        file.parent.mkdir(parents=True, exist_ok=True)
        self.db = sqlite3.connect(file, check_same_thread=False)
        self.db.executescript('''PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL;
            CREATE TABLE IF NOT EXISTS meta(key TEXT PRIMARY KEY,value TEXT NOT NULL);
            CREATE TABLE IF NOT EXISTS events(id TEXT PRIMARY KEY,at TEXT NOT NULL,body TEXT NOT NULL,sent INTEGER NOT NULL DEFAULT 0);''')
        self.lock, self.network = threading.RLock(), threading.Lock()
        self.cipher, self.transport, self.clock = cipher, transport or self.http, clock
        self.boot_id = str(uuid.uuid4())
        self.heartbeat_sequence = 0
        self.error, self.last_sent, self.failures, self.next_try = '', None, 0, 0
        self.config, self.token = self.get('config') or {'enabled': False}, ''
        self.connection_contexts = {}
        self.incidents = {key: json.loads(value) for key, value in self.db.execute("SELECT key,value FROM meta WHERE key LIKE 'incident:%'")}
        try:
            if self.config.get('secret'):
                self.token = cipher(base64.b64decode(self.config['secret']), decrypt=True).decode()
        except (OSError, ValueError):
            self.error = '연결 키를 읽지 못했습니다. 설정 파일을 다시 가져오세요.'
        self.stop, self.wake = threading.Event(), threading.Event()
        self.thread = None

    def get(self, key):
        row = self.db.execute('SELECT value FROM meta WHERE key=?', (key,)).fetchone()
        return json.loads(row[0]) if row else None

    def put(self, key, value):
        self.db.execute('INSERT INTO meta VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value', (key, json.dumps(value)))

    def status(self):
        with self.lock:
            return {**{k: v for k, v in self.config.items() if k != 'secret'}, 'connected': bool(self.token),
                    'pending': self.db.execute('SELECT count(*) FROM events WHERE sent=0').fetchone()[0],
                    'lastSent': self.last_sent, 'error': self.error}

    def configure(self, options):
        with self.lock:
            config, token = dict(self.config), self.token
            if options.get('connection'):
                incoming = enrollment(options['connection'])
                if config.get('deviceId') and config['deviceId'] != incoming['deviceId'] and self.status()['pending']:
                    raise ValueError('미전송 기록을 기존 장치 연결로 전송한 뒤 변경하세요.')
                token = incoming.pop('token')
                config.update(incoming, secret=base64.b64encode(self.cipher(token.encode())).decode())
            if not isinstance(options.get('enabled'), bool):
                raise ValueError('기록 사용 여부를 확인하세요.')
            if options['enabled'] and not token:
                raise ValueError('대시보드에서 Signal Tester 연결 설정을 가져오세요.')
            config['enabled'] = options['enabled']
            with self.db:
                self.put('config', config)
            self.config, self.token, self.error, self.next_try = config, token, '', 0
            self.wake.set()
            return self.status()

    def incident(self, code, target, message, recovered=False, connection=None, opened=False):
        with self.lock:
            if not self.config.get('enabled'):
                return
            connection = connection_context(connection)
            key, now = 'incident:' + code + ':' + target, self.clock()
            previous = self.incidents.get(key)
            kind = 'recovered' if recovered else 'error'
            if recovered and (not previous or previous['kind'] != 'error'):
                if not opened or not connection:
                    return
                kind, message = 'connection.open', '장비 연결됨'
            if kind != 'connection.open' and previous and previous['kind'] == kind and now - previous['at'] < 300:
                return
            event = {'id': str(uuid.uuid4()), 'at': stamp(now), 'bootId': self.boot_id,
                     'deviceId': self.config['deviceId'], 'projectId': self.config.get('projectId', 'dfesta-japan'), 'contentId': self.config.get('contentId', 'SKZ'), 'source': 'signal-tester',
                     'kind': kind, 'code': code, 'target': target[:100], 'message': message[:500]}
            if connection:
                event['connection'] = dict(connection)
            with self.db:
                self.db.execute('INSERT INTO events(id,at,body) VALUES(?,?,?)', (event['id'], event['at'], json.dumps(event, ensure_ascii=False)))
                self.put(key, {'kind': kind, 'at': now})
            self.incidents[key] = {'kind': kind, 'at': now}
            self.wake.set()

    def live(self, trace, stage, target, message, at=None):
        cfg = self.config
        if not cfg.get('enabled'):
            return
        event = dict(id=str(uuid.uuid4()), traceId=trace, at=stamp(at if at is not None else self.clock()),
                     bootId=self.boot_id, projectId=cfg.get('projectId', 'dfesta-japan'), deviceId=cfg['deviceId'],
                     contentId=cfg.get('contentId', 'SKZ'), source='signal-tester', kind='live.step',
                     code=stage, target=str(target)[:100], message=str(message)[:240])
        with self.lock, self.db:
            self.db.execute('INSERT INTO events(id,at,body) VALUES(?,?,?)', (event['id'], event['at'], json.dumps(event, ensure_ascii=False)))
        self.wake.set()

    def observe_live(self, event):
        trace = event.get('traceId')
        target = (event.get('target') or {}).get('name') or 'Signal Tester'
        if trace:
            key = event.get('key') or 'Signal'
            if event.get('stage') == 'cooldown':
                self.live(trace, 'video.blocked', key, '쿨다운 중 · 전송하지 않음')
                return
            self.live(trace, 'video.request', key, str(event.get('origin') or '수동 전송')+' → '+target, event.get('traceAt'))
            if event.get('received') and isinstance(event.get('response'), dict):
                self.live(trace, 'video.ack', key, 'Player 응답 · '+str(event.get('status')))
            else:
                self.live(trace, 'video.unconfirmed', key, '수신 응답 없음 · '+str(event.get('status')))
        address = event.get('oscAddress')
        if address and event.get('direction') == 'TX':
            self.live(str(uuid.uuid4()), 'osc.sent' if event.get('ok') else 'osc.failed', address,
                      str(event.get('origin') or '수동 전송')+' → '+target)
        lighting = event.get('lighting')
        if lighting:
            levels = [lighting['brightness'] if enabled else 0 for enabled in lighting['on']]
            message = ' · '.join('등 '+str(i+1)+' '+str(level)+'%' for i,level in enumerate(levels))
            self.live(str(uuid.uuid4()), 'light.command' if event.get('ok') else 'light.failed',
                      target, str(event.get('origin') or '수동 조작')+' · '+message)

    def observe(self, event):
        """Called from Store.emit; failures must never stop sensor delivery."""
        context = connection_context(event.get('target'))
        if context:
            self.connection_contexts[context['id']] = context
        if not self.config.get('enabled'):
            return
        try:
            self.observe_live(event)
            status, stage = event.get('status'), event.get('stage')
            if stage == 'cooldown' or status in ('busy', 'ignored', 'matched', 'queued', 'stopped', 'closed'):
                return
            connection = connection_context(event.get('target'))
            target = str((event.get('target') or {}).get('id') or event.get('monitorId') or event.get('targetId') or 'default')
            direction = event.get('direction')
            code = 'connection' if direction == 'SYSTEM' and stage != 'send' else 'transmit' if direction == 'TX' else 'receive'
            if event.get('ok') is False:
                self.incident(code, target, str(event.get('label') or '통신 오류') + ' · ' + str(event.get('detail') or '')[:350], connection=connection)
            elif event.get('ok') is True:
                self.incident(code, target, '연결 복구' if code == 'connection' else '통신 복구', recovered=True, connection=connection, opened=code == 'connection' and status == 'open')
        except Exception:
            self.error = '운영 기록 저장 실패 · 디스크 상태를 확인하세요.'

    def monitor(self, snapshot, profiles=None):
        if not self.config.get('enabled') or not snapshot.get('armedSources'):
            return
        for monitor in snapshot.get('monitors', []):
            if monitor.get('sourceId') not in snapshot['armedSources']:
                continue
            source = monitor.get('sourceId')
            connection = self.connection_contexts.get(source) or connection_context((profiles or {}).get(source, {'id': source}))
            if monitor.get('status') in ('Data timeout', 'Parse error'):
                self.incident('sensor-data', monitor['id'], '센서 데이터 수신 중단' if monitor['status'] == 'Data timeout' else '센서 데이터 해석 실패', connection=connection)
            elif monitor.get('live'):
                self.incident('sensor-data', monitor['id'], '센서 데이터 수신 복구', recovered=True, connection=connection)

    @staticmethod
    def http(url, body, token):
        class NoRedirect(urllib.request.HTTPRedirectHandler):
            def redirect_request(self, *_args, **_kwargs):
                return None
        request = urllib.request.Request(url, data=json.dumps(body).encode(), headers={
            'Content-Type': 'application/json', 'Authorization': 'Bearer ' + token,
            'User-Agent': f'SignalTester/{VERSION} (+https://github.com/threedowon/dowon-dashboard)'})
        with urllib.request.build_opener(NoRedirect()).open(request, timeout=2 if body.get('heartbeat', {}).get('state') == 'stopped' else 8) as response:
            return json.loads(response.read(65536))

    def flush(self, state='running'):
        if not self.network.acquire(blocking=False):
            return
        try:
            with self.lock:
                if not self.config.get('enabled') or not self.token or (self.clock() < self.next_try and state != 'stopped'):
                    return
                rows = self.db.execute('SELECT id,body FROM events WHERE sent=0 ORDER BY rowid LIMIT 40').fetchall()
                config, token = dict(self.config), self.token
            self.heartbeat_sequence += 1
            data = self.transport(config['endpoint'] + '/native/operations/events',
                                  {'events': [json.loads(r[1]) for r in rows], 'heartbeat': {'bootId': self.boot_id, 'mode': state, 'state': state, 'sequence': self.heartbeat_sequence}}, token)
            if not isinstance(data.get('accepted'), list) or any(row[0] not in data['accepted'] for row in rows):
                raise ValueError('서버 저장 확인을 받지 못했습니다.')
            with self.lock, self.db:
                self.db.executemany('UPDATE events SET sent=1 WHERE id=?', [(r[0],) for r in rows])
                self.db.execute('DELETE FROM events WHERE sent=1 AND at<?', (stamp(self.clock() - 30*86400),))
                self.last_sent, self.error, self.failures, self.next_try = stamp(self.clock()), '', 0, 0
        except Exception:
            self.error = '전송 실패 · PC에 보관 중, 자동 재시도합니다.'
            self.next_try = self.clock() + min(300, 5 * 2 ** min(self.failures, 6))
            self.failures += 1
        finally:
            self.network.release()

    def start(self, sensors):
        def run():
            while not self.stop.is_set():
                try:
                    with sensors.lock:
                        snapshot = sensors.snapshot(selected='__operations_no_graph__')
                        profiles = {key: connection_context(profile) for key, profile in sensors.targets.items()}
                    self.monitor(snapshot, profiles)
                    self.flush()
                except Exception:
                    self.error = '운영 기록 저장 실패 · 디스크 상태를 확인하세요.'
                self.wake.wait(10)
                self.wake.clear()
        self.thread = threading.Thread(target=run, name='operations', daemon=True)
        self.thread.start()

    def close(self):
        self.stop.set()
        self.wake.set()
        if self.thread:
            self.thread.join(9)
        if not self.thread or not self.thread.is_alive():
            self.flush(state='stopped')
            with self.lock:
                self.db.close()
