#!/usr/bin/env python3
"""Local HTTP, Serial and UDP tester. Serial support uses the optional pyserial package."""
import argparse
from collections import deque
from copy import deepcopy
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import ipaddress
import json
import math
import os
from pathlib import Path
import re
import secrets
import threading
import time
import urllib.error
import urllib.request
from urllib.parse import urlsplit, parse_qs
import uuid
import webbrowser
from tester_transports import TransportHub, validate_profile
from tester_sensors import SensorEngine, validate_monitors, shortcut
from tester_launcher import publish_instance, clear_instance
from tester_presets import add_sensor_preset, add_vl53l0x_diagnostics
from tester_osc_routing import OscBridge, validate_osc
from tester_debug import DebugLog

BASE = Path(__file__).resolve().parent
KEY = re.compile(r"^[a-zA-Z0-9][a-zA-Z0-9_.:-]{0,119}$")
STATUS = {
    "transitioned": ("Scene changed", "The Player switched to the next scene."),
    "queued": ("Waiting for timeline point", "Received. The Player will switch at the next configured Timeline Branch point; no resend is needed."),
    "matched": ("Waiting for other triggers", "Received. Another AND condition still needs to fire."),
    "ignored": ("No matching condition", "Received. This scene does not use this Signal."),
    "cooldown": ("Cooldown", "Received. Wait for the Signal cooldown before sending again."),
    "unknown": ("Unknown Signal", "Add this key in Editor > Signals, then apply the .scene to the Player."),
    "stopped": ("Playback stopped", "Start playback and check Operating Hours in the Player."),
    "busy": ("Transition in progress", "The Player is switching scenes. Try again after the transition."),
    "unavailable": ("Player unavailable", "The receiver is running, but the Player did not respond."),
}


def uid():
    return uuid.uuid4().hex


def label(value, field, limit=80):
    if not isinstance(value, str) or not value.strip() or len(value.strip()) > limit:
        raise ValueError(f"{field} must contain 1–{limit} characters.")
    return value.strip()


def normalize_host(raw):
    host = label(raw, "IP / hostname", 253).strip("[]")
    try:
        return str(ipaddress.ip_address(host))
    except ValueError:
        if not re.fullmatch(r"[A-Za-z0-9](?:[A-Za-z0-9.-]*[A-Za-z0-9])?", host):
            raise ValueError("Enter an IP or hostname only, without http://, a path or a port.")
        if any(not part or len(part) > 63 or part.startswith('-') or part.endswith('-') for part in host.split('.')):
            raise ValueError("Enter a valid IP or hostname.")
        return host.lower()


def signal_key(raw):
    if not isinstance(raw, str) or not KEY.fullmatch(raw.strip()):
        raise ValueError("Key: use letters, numbers, dots, underscores, colons or hyphens (max 120).")
    return raw.strip().lower()


def validate_value(value):
    if value is not None and type(value) not in (str, int, float, bool):
        raise ValueError("Value must be text, a finite number, true / false, or null.")
    if type(value) in (int, float) and (abs(value) > 1.7976931348623157e308 or not math.isfinite(value)):
        raise ValueError("Value must be a finite number.")
    if len(json.dumps(value, ensure_ascii=False).encode('utf-8')) > 7000:
        raise ValueError("Value is too long (maximum 7 KB).")
    return value


def target(raw):
    if not isinstance(raw, dict):
        raise ValueError("Invalid target.")
    base = {'id': label(raw.get('id'), 'Target ID'), 'name': label(raw.get('name'), 'Target name')}
    return validate_profile(raw, base, normalize_host)


def signal(raw):
    if not isinstance(raw, dict):
        raise ValueError("Invalid Signal.")
    result = {'id': label(raw.get('id'), 'Signal ID'), 'name': label(raw.get('name'), 'Signal name'),
              'key': signal_key(raw.get('key')), 'value': validate_value(raw.get('value'))}
    cooldown = raw.get('cooldown', 3)
    if isinstance(cooldown, bool) or not isinstance(cooldown, (int, float)) or not math.isfinite(cooldown) or not 0 <= cooldown <= 3600:
        raise ValueError('Signal cooldown must be between 0 and 3600 seconds.')
    result['cooldown'] = cooldown
    binding = shortcut(raw.get('shortcut'))
    if binding:
        result['shortcut'] = binding
    return result


def validate_workspace(raw):
    if not isinstance(raw, dict) or not isinstance(raw.get('targets'), list) or not isinstance(raw.get('signals'), list):
        raise ValueError("Choose a Signal Tester workspace JSON file.")
    if len(raw['targets']) > 100 or len(raw['signals']) > 500:
        raise ValueError("A workspace supports up to 100 targets and 500 Signals.")
    if raw.get('version', 1) != 1:
        raise ValueError("This workspace version is not supported.")
    targets, signals = list(map(target, raw['targets'])), list(map(signal, raw['signals']))
    for items, key, name in [(targets, 'id', 'target IDs'), (signals, 'id', 'Signal IDs'), (signals, 'key', 'Signal keys')]:
        if len({item[key] for item in items}) != len(items):
            raise ValueError(f"Duplicate {name} are not allowed.")
    active = raw.get('activeTarget')
    if active not in {item['id'] for item in targets}:
        active = targets[0]['id'] if targets else None
    bindings = [s['shortcut'] for s in signals if s.get('shortcut')]
    if len(set(bindings)) != len(bindings):
        raise ValueError('This keyboard key is already assigned to another Signal.')
    result = {'version': 1, 'targets': targets, 'signals': signals, 'activeTarget': active}
    if 'sensors' in raw:
        result['sensors'] = validate_monitors(raw['sensors'], targets, signals)
    if 'osc' in raw:
        result['osc'] = validate_osc(raw['osc'], targets, signals)
    return result


def defaults():
    local = {'id': uid(), 'name': 'This PC', 'host': '127.0.0.1', 'port': 8420}
    return {'version': 1, 'targets': [local], 'activeTarget': local['id'], 'signals': [
        {'id': uid(), 'name': 'Person detected', 'key': 'person', 'value': None},
        {'id': uid(), 'name': 'Person left', 'key': 'person_far', 'value': None},
    ]}


def scene_signals(document):
    if not isinstance(document, dict):
        raise ValueError("Choose a valid .scene file.")
    project = document.get('project', document)
    if not isinstance(project, dict) or not isinstance(project.get('scenes'), list):
        raise ValueError("This file does not contain a scene project.")
    found = {}
    for item in project.get('signals', []):
        key = signal_key(item.get('key'))
        found[key] = {'id': uid(), 'name': label(item.get('name') or key, 'Signal name'), 'key': key, 'value': None}
    for scene in project['scenes']:
        for condition in scene.get('conditions', []):
            for trigger in condition.get('triggers', []):
                if trigger.get('type') == 'signal':
                    key = signal_key(trigger.get('key'))
                    found.setdefault(key, {'id': uid(), 'name': key, 'key': key, 'value': None})
    return list(found.values())


class WorkspaceConflict(ValueError):
    """A client tried to replace a workspace it has not read."""


class Store:
    def __init__(self, file):
        self.file, self.lock, self.warning = Path(file), threading.RLock(), ''
        self.data = validate_workspace(defaults())
        if self.file.exists():
            try:
                self.data = validate_workspace(json.loads(self.file.read_text(encoding='utf-8-sig')))
            except (OSError, ValueError, TypeError, KeyError, OverflowError) as error:
                self.warning = f"Saved workspace could not be loaded: {error}. Back up and repair or rename {self.file}, then restart. The original file has not been changed."
                self.load_failed = True
        self.load_failed = getattr(self, 'load_failed', False)
        self.last_signal_sends = {}
        self.revision = uid()
        self.events = deque(maxlen=500)
        self.sequence = 0
        self.generation = 0
        self.debug = DebugLog()

    def emit(self, event):
        with self.lock:
            self.sequence += 1
            event = {'id': uid(), 'time': time.time()*1000, **event, 'seq': self.sequence}
            event.setdefault('protocol', 'http')
            event.setdefault('direction', 'TX')
            event.setdefault('stage', 'response')
            event.setdefault('ok', event.get('received', False))
            event.setdefault('severity', 'error' if not event['ok'] else 'warning' if event['protocol']=='http' and event.get('status') not in ('transitioned', 'queued') else 'info')
            self.events.appendleft(event)
            self.debug.record(event)
            if getattr(self, "operations", None):
                self.operations.observe(event)
            return deepcopy(event)

    def activity(self, after=0):
        with self.lock:
            updates = [deepcopy(e) for e in self.events if e['seq'] > after]
            return {'events': updates[:200], 'cursor': self.sequence, 'generation': self.generation,
                    'skipped': max(0, self.sequence-after-len(updates[:200]))}

    def snapshot(self):
        with self.lock:
            return deepcopy(self.data)

    def save(self, raw, expected_revision=None):
        validated = validate_workspace(raw)
        with self.lock:
            if expected_revision is not None and expected_revision != self.revision:
                raise WorkspaceConflict('Workspace changed in another window. Review the latest settings and try again.')
            if self.load_failed:
                raise ValueError(self.warning)
            self.file.parent.mkdir(parents=True, exist_ok=True)
            temp = self.file.with_suffix('.tmp')
            temp.write_text(json.dumps(validated, ensure_ascii=False, indent=2, allow_nan=False), encoding='utf-8')
            os.replace(temp, self.file)
            self.data = validated
            self.revision = uid()
        return self.snapshot()

    def find_target(self, target_id):
        with self.lock:
            result = next((item for item in self.data['targets'] if item['id'] == target_id), None)
            if result is None:
                raise ValueError("Choose a saved target first.")
            return deepcopy(result)

    def import_scene(self, document):
        incoming = scene_signals(document)
        with self.lock:
            workspace = self.snapshot()
            known = {item['key'] for item in workspace['signals']}
            added = [item for item in incoming if item['key'] not in known]
            workspace['signals'].extend(added)
            self.save(workspace)
            return {'workspace': self.snapshot(), 'revision': self.revision, 'added': len(added), 'skipped': len(incoming)-len(added)}


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None


def endpoint(item, route):
    host = f"[{item['host']}]" if ':' in item['host'] else item['host']
    return f"http://{host}:{item['port']}/{route}"


def request_receiver(item, route, payload=None):
    trace = payload.get('traceId') if route == 'signal' and payload else None
    if trace:
        payload = {k: v for k, v in payload.items() if k != 'traceId'}
    encoded = None if payload is None else json.dumps(payload, ensure_ascii=False, allow_nan=False).encode('utf-8')
    req = urllib.request.Request(endpoint(item, route), data=encoded, headers={'Content-Type': 'application/json', **({'X-Operations-Trace': trace} if trace else {})})
    opener = urllib.request.build_opener(urllib.request.ProxyHandler({}), NoRedirect())
    with opener.open(req, timeout=3 if route == 'health' else 5) as res:
        if res.headers.get_content_type() != 'application/json':
            raise ValueError("The target returned something other than a Signal receiver response.")
        body = res.read(65537)
        if len(body) > 65536:
            raise ValueError("Receiver response is too large.")
        data = json.loads(body)
        if not isinstance(data, dict) or data.get('ok') is not True:
            raise ValueError("The receiver did not acknowledge this request.")
        if route == 'health' and data.get('service') != 'SceneCast Signal':
            raise ValueError("This port is responding, but it is not a Player Signal receiver.")
        if route == 'signal' and (not isinstance(data.get('status'), str) or data['status'] not in STATUS):
            raise ValueError(f"The receiver returned an unrecognized Signal result: {str(data.get('status'))[:120]}. Check Player and Tester versions.")
        return data


def failure(error):
    if isinstance(error, urllib.error.HTTPError):
        try:
            detail = json.loads(error.read(8192)).get('error', '')
        except (ValueError, AttributeError):
            detail = str(error.reason)
        return 'http_error', f"HTTP {error.code}", str(detail)[:500]
    reason = getattr(error, 'reason', error)
    if isinstance(reason, TimeoutError):
        return 'timeout', 'Request timed out', 'Check the target address and receiver. No automatic retry was sent.'
    if isinstance(error, (urllib.error.URLError, OSError)):
        return 'connection_error', 'Cannot reach receiver', 'Open Player > Signals, enable the receiver and check the IP and port.'
    return 'invalid_response', 'Unexpected response', str(error)[:500]


def perform_send(store, body, target_snapshot=None):
    item = deepcopy(target_snapshot) if target_snapshot is not None else store.find_target(body.get('targetId'))
    if item.get('type', 'http') != 'http':
        raise ValueError('Select an HTTP Signal target, or use the Serial / UDP data sender.')
    key, value = signal_key(body.get('key')), validate_value(body.get('value'))
    started = time.monotonic()
    result = {'id': uid(), 'time': time.time()*1000, 'target': item, 'key': key, 'value': value, 'received': False}
    result.update(traceId=str(uuid.uuid4()), traceAt=time.time())
    if body.get('origin'):
        result['origin'] = label(body['origin'], 'Send origin', 160)
    with store.lock:
        definition = next((s for s in store.data['signals'] if s['key'] == key), None)
        cooldown = definition.get('cooldown', 3) if definition else 3
        now = time.monotonic()
        remaining = cooldown - (now - store.last_signal_sends.get(key, float('-inf')))
        if remaining > 0:
            result.update(status='cooldown', label='Signal cooldown', detail=f'Not sent. Try again in {remaining:.1f}s.',
                          stage='cooldown', severity='warning', remaining=remaining, elapsed=0)
            return store.emit(result)
        # Reserve before network I/O so simultaneous sources share one limit.
        store.last_signal_sends[key] = now
    try:
        response = request_receiver(item, 'signal', {'key': key, 'value': value, 'traceId': result['traceId']})
        result.update(status=response['status'], received=True, response=response)
        result['label'], result['detail'] = STATUS[response['status']]
    except (urllib.error.URLError, OSError, ValueError) as error:
        result['status'], result['label'], result['detail'] = failure(error)
    result['elapsed'] = round((time.monotonic()-started)*1000)
    return store.emit(result)


DASHBOARD_ORIGIN = 'https://dashboard.3dowon.com'


def create_server(store, port=0, io_factory=TransportHub, instance_id=None, dashboard=False, cloud=None, desktop=False, updater=None, web_dev=False, web_restart=None, hosted_ui=False, operations=None):
    token = secrets.token_urlsafe(32)
    store.operations = operations
    sensors = SensorEngine(store.emit, lambda body: perform_send(store, body, body.get('_target')))
    sensors.configure(store.snapshot())
    def io_event(event):
        sensors.connection_event(event)
        return store.emit(event)
    hub = io_factory(io_event)
    hub.on_data = sensors.feed
    osc = OscBridge(lambda body, target: perform_send(store, body, target))
    osc_enabled = False
    def configure_osc(workspace):
        effective = deepcopy(workspace)
        if effective.get('osc'):
            effective['osc']['enabled'] = osc_enabled and effective['osc']['enabled']
        osc.configure(effective)
    operation_lock = threading.RLock()
    stopping = threading.Event()

    class Handler(BaseHTTPRequestHandler):
        def setup(self):
            super().setup()
            self.connection.settimeout(8)

        def log_message(self, *_):
            pass

        def reply(self, code, data, content_type='application/json; charset=utf-8'):
            payload = json.dumps(data, ensure_ascii=False, allow_nan=False).encode('utf-8') if not isinstance(data, bytes) else data
            self.send_response(code)
            self.send_header('Content-Type', content_type)
            self.send_header('Content-Length', str(len(payload)))
            self.send_header('Cache-Control', 'no-store')
            self.send_header('X-Content-Type-Options', 'nosniff')
            if dashboard and self.headers.get('Origin') == DASHBOARD_ORIGIN:
                self.send_header('Access-Control-Allow-Origin', DASHBOARD_ORIGIN)
                self.send_header('Vary', 'Origin')
                self.send_header('Access-Control-Allow-Methods', 'GET, POST')
                self.send_header('Access-Control-Allow-Headers', 'Content-Type, X-Tester-Token')
                self.send_header('Access-Control-Allow-Private-Network', 'true')
            self.send_header('Content-Security-Policy', "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; frame-ancestors 'none'; base-uri 'none'")
            self.end_headers()
            try:
                self.wfile.write(payload)
            except (BrokenPipeError, ConnectionResetError):
                pass

        def allowed(self, api=False):
            host = self.headers.get('Host', '')
            allowed = {f'127.0.0.1:{self.server.server_port}', f'localhost:{self.server.server_port}'}
            origin = self.headers.get('Origin')
            trusted = not origin or origin == 'http://'+host or (api and dashboard and origin == DASHBOARD_ORIGIN)
            return (host in allowed and trusted
                    and (not api or secrets.compare_digest(self.headers.get('X-Tester-Token', ''), token)))

        def do_OPTIONS(self):
            host = self.headers.get('Host', '')
            headers = {h.strip().lower() for h in self.headers.get('Access-Control-Request-Headers', '').split(',') if h.strip()}
            if (not dashboard or self.headers.get('Origin') != DASHBOARD_ORIGIN
                    or host not in {f'127.0.0.1:{self.server.server_port}', f'localhost:{self.server.server_port}'}
                    or not self.path.startswith('/api/')
                    or self.headers.get('Access-Control-Request-Method') not in ('GET', 'POST')
                    or not headers.issubset({'content-type', 'x-tester-token'})):
                return self.reply(403, {'error': 'Origin or request denied.'})
            self.reply(204, b'')

        def do_GET(self):
            if not self.allowed(self.path.startswith('/api/')):
                return self.reply(403, {'error': 'Open this tester from its local launch address.'})
            route = urlsplit(self.path)
            if route.path == "/api/operations/status":
                return self.reply(200, operations.status() if operations else {"enabled": False, "error": "운영 기록 저장소를 사용할 수 없습니다."})
            if route.path == '/api/osc-routing':
                with store.lock:
                    return self.reply(200, {'osc': osc.snapshot(), 'workspace': store.snapshot(), 'revision': store.revision})
            if route.path == '/pair' and dashboard:
                page = ('<!doctype html><html lang="ko"><head><meta charset="utf-8">'
                        '<meta name="tester-token" content="'+token+'">'
                        '<title>Signal Tester 연결 확인</title><script src="pair.js" defer></script></head>'
                        '<body><h1>대시보드 연결을 허용할까요?</h1><p>https://dashboard.3dowon.com에서 이 PC의 센서와 규칙을 제어합니다.</p>'
                        '<button id="allowPair">연결 허용</button><p id="pairStatus"></p></body></html>')
                return self.reply(200, page.encode(), 'text/html; charset=utf-8')
            if route.path == '/api/update/status':
                from tester_version import VERSION
                return self.reply(200, {**(updater.status() if updater else {'enabled': False, 'current': VERSION}),
                                        'ready': self.server.ui_ready})
            if route.path == '/cloud/callback' and cloud:
                query = parse_qs(route.query)
                try:
                    cloud.finish_login(query.get('code', [''])[0], query.get('state', [''])[0])
                    return self.reply(200, '<!doctype html><meta charset="utf-8"><title>Signal Tester 연결 완료</title><h1>연결 완료</h1><p>Signal Tester로 돌아가세요. 이 탭은 닫아도 됩니다.</p>'.encode(), 'text/html; charset=utf-8')
                except (OSError, ValueError):
                    return self.reply(400, {'error': '로그인을 완료하지 못했습니다. Signal Tester에서 다시 연결하세요.'})
            if route.path == '/api/cloud/status':
                return self.reply(200, {'desktop': desktop, 'webDev': web_dev, 'hostedUI': hosted_ui, 'webRestart': web_dev and web_restart is not None, 'cloud': cloud.status() if cloud else None})
            if route.path == '/api/cloud/backups' and cloud:
                try:
                    return self.reply(200, cloud.backups())
                except (OSError, ValueError) as error:
                    return self.reply(400, {'error': str(error)})
            if route.path == '/api/state':
                with store.lock:
                    data = {'workspace': store.snapshot(), 'events': list(store.events), 'warning': store.warning,
                            'cursor': store.sequence, 'generation': store.generation, 'revision': store.revision, 'bridgeApiVersion': 1,
                            'features': ['dmx', 'osc-routing', 'graph-overlay', 'vl53-diagnostics']}
                data.update(connections=hub.snapshot(data['workspace']['targets']), serial=hub.port_state(), sensors=sensors.snapshot())
                return self.reply(200, data)
            if route.path == '/api/debug':
                with store.lock:
                    data = {**store.debug.snapshot(), 'generation': store.generation,
                            'targets': deepcopy(store.data['targets']), 'sensors': deepcopy(store.data.get('sensors', []))}
                data['runtime'] = sensors.snapshot(selected='__debug_no_graph__')
                data['connections'] = hub.snapshot(data['targets'])
                return self.reply(200, data)
            if route.path == '/api/fields':
                query = parse_qs(route.query)
                key = query.get('field', [''])[0]
                if len(key) > 4096:
                    return self.reply(400, {'error': 'Field path is too long.'})
                return self.reply(200, hub.field_detail(query.get('target', [''])[0], key))
            if route.path == '/api/osc':
                query = parse_qs(route.query)
                try:
                    argument = int(query.get('argument', ['0'])[0])
                    if not 0 <= argument < 64:
                        raise ValueError()
                except ValueError:
                    return self.reply(400, {'error': 'OSC argument must be 0–63.'})
                return self.reply(200, hub.osc_detail(query.get('target', [''])[0], query.get('address', [''])[0], argument))
            if route.path == '/api/live':
                try:
                    after = max(0, int(parse_qs(route.query).get('after', ['0'])[0]))
                except ValueError:
                    return self.reply(400, {'error': 'Invalid log cursor.'})
                data = store.activity(after)
                query = parse_qs(route.query)
                data.update(connections=hub.snapshot(store.snapshot()['targets']), serial=hub.port_state(), sensors=sensors.snapshot(query.get('monitor', [None])[0], query.get('graph', [])[:32]))
                return self.reply(200, data)
            assets = {'/operations.js': ('operations.js', 'text/javascript; charset=utf-8'), '/fields.js': ('fields.js', 'text/javascript; charset=utf-8'), '/workbench.js': ('workbench.js', 'text/javascript; charset=utf-8'), '/workbench.css': ('workbench.css', 'text/css; charset=utf-8'), '/debug.html': ('debug.html', 'text/html; charset=utf-8'), '/debug.js': ('debug.js', 'text/javascript; charset=utf-8'), '/debug.css': ('debug.css', 'text/css; charset=utf-8'), '/debug-open.js': ('debug-open.js', 'text/javascript; charset=utf-8'), '/code-guide.js': ('code-guide.js', 'text/javascript; charset=utf-8'), '/code-guide.json': ('code-guide.json', 'application/json; charset=utf-8'), '/updates.js': ('updates.js', 'text/javascript; charset=utf-8'), '/desktop.js': ('desktop.js', 'text/javascript; charset=utf-8'), '/sensors.js': ('sensors.js', 'text/javascript; charset=utf-8'), '/keyboard.js': ('keyboard.js', 'text/javascript; charset=utf-8'), '/': ('index.html', 'text/html; charset=utf-8'), '/app.js': ('app.js', 'text/javascript; charset=utf-8'), '/io.js': ('io.js', 'text/javascript; charset=utf-8'), '/style.css': ('style.css', 'text/css; charset=utf-8')}
            assets.update({path: (path[1:], 'text/javascript; charset=utf-8') for path in ('/pair.js', '/bridge.js', '/osc-routing.js')})
            if self.path not in assets:
                return self.reply(404, {'error': 'Not found.'})
            name, mime = assets[self.path]
            data = (BASE/'signal_tester_ui'/name).read_bytes()
            if name in ('index.html', 'debug.html'):
                data = data.replace(b'__TESTER_TOKEN__', token.encode('ascii'))
            self.reply(200, data, mime)

        def do_POST(self):
            nonlocal osc_enabled
            if not self.allowed(True):
                return self.reply(403, {'error': 'Open this tester from its local launch address.'})
            if stopping.is_set():
                return self.reply(503, {'error': 'Tester is restarting. Use the newly opened page.'})
            try:
                if self.headers.get('Content-Type', '').split(';')[0] != 'application/json':
                    raise ValueError('Send JSON.')
                length = int(self.headers.get('Content-Length', 0))
                if not 0 < length <= 5_000_000:
                    raise ValueError('Request must be smaller than 5 MB.')
                self.connection.settimeout(8)
                body = json.loads(self.rfile.read(length))
                if not isinstance(body, dict):
                    raise ValueError('Expected a JSON object.')
                if stopping.is_set():
                    return self.reply(503, {'error': 'Tester is restarting. Use the newly opened page.'})
                if self.path == "/api/operations/configure":
                    if not operations:
                        raise ValueError("운영 기록 저장소를 사용할 수 없습니다.")
                    return self.reply(200, operations.configure(body))
                if self.path == '/api/update/check' and updater:
                    return self.reply(200, updater.start_check())
                if self.path == '/api/update/install' and updater:
                    return self.reply(200, updater.install(body.get('version')))
                if self.path == '/api/web/restart' and web_dev and web_restart:
                    with operation_lock:
                        if self.server.web_restart_pending:
                            return self.reply(409, {'error': 'Web restart is already in progress.'})
                        web_restart(store.file, self.server.server_port)
                        self.server.web_restart_pending = True
                    return self.reply(200, {'ok': True})
                if self.path == '/api/exit' and desktop:
                    with operation_lock:
                        stopping.set()
                        sensors.arm(False)
                    self.reply(200, {'ok': True})
                    threading.Thread(target=self.server.shutdown, daemon=True).start()
                    return
                if self.path.startswith('/api/cloud/') and cloud:
                    action = self.path.rsplit('/', 1)[1]
                    if action == 'connect':
                        return self.reply(200, cloud.connect(self.server.server_port, body.get('name', '')))
                    if action == 'disconnect':
                        return self.reply(200, cloud.disconnect())
                    if action == 'sync':
                        return self.reply(200, cloud.sync(force=body.get('force') is True))
                    if action == 'restore':
                        data = validate_workspace(cloud.download(body.get('id')))
                        with operation_lock, store.lock:
                            if not isinstance(body.get('revision'), str) or body['revision'] != store.revision:
                                raise WorkspaceConflict('설정이 변경되었습니다. 최신 화면에서 다시 불러오세요.')
                            recovery = store.file.with_name(store.file.stem+'.before-restore-'+uid()+'.json')
                            recovery.parent.mkdir(parents=True, exist_ok=True)
                            recovery.write_text(json.dumps(store.snapshot(), ensure_ascii=False, indent=2), encoding='utf-8')
                            saved = store.save(data, expected_revision=body['revision'])
                            sensors.arm(False)
                            hub.reconcile([])
                            sensors.configure(saved)
                            osc_enabled = False
                            configure_osc(saved)
                            return self.reply(200, {'workspace': saved, 'revision': store.revision, 'recovery': str(recovery),
                                'connections': hub.snapshot(saved['targets']), 'sensors': sensors.snapshot()})
                if self.path == '/api/shutdown':
                    if not instance_id or body.get('instance') != instance_id:
                        return self.reply(403, {'error': 'Only this Tester launcher can request a restart.'})
                    with operation_lock:
                        stopping.set()
                        sensors.arm(False)
                    self.reply(200, {'ok': True})
                    threading.Thread(target=self.server.shutdown, daemon=True, name='tester-shutdown').start()
                    return
                if self.path == '/api/osc-routing':
                    with operation_lock:
                        if body.get('revision') != store.revision:
                            raise WorkspaceConflict('설정이 변경되었습니다. 다시 불러온 후 저장하세요.')
                        updated = store.snapshot()
                        updated['osc'] = body.get('config')
                        saved = store.save(updated, expected_revision=body['revision'])
                        osc_enabled = saved['osc']['enabled']
                        configure_osc(saved)
                        return self.reply(200, {'workspace': saved, 'revision': store.revision, 'osc': osc.snapshot()})
                if self.path == '/api/workspace':
                    with operation_lock:
                        if not isinstance(body.get('revision'), str):
                            raise WorkspaceConflict('Workspace version is missing. Reload the latest settings and try again.')
                        saved = store.save(body, expected_revision=body['revision'])
                        sensors.configure(saved)
                        configure_osc(saved)
                        hub.reconcile(saved['targets'])
                        return self.reply(200, {'workspace': saved, 'revision': store.revision,
                            'connections': hub.snapshot(saved['targets']), 'sensors': sensors.snapshot()})
                if self.path == '/api/sensors/arm':
                    with operation_lock:
                        sensors.arm(body.get('enabled'))
                    return self.reply(200, {'sensors': sensors.snapshot()})
                if self.path == '/api/sensors/preset':
                    with operation_lock:
                        with store.lock:
                            if body.get('preset') == 'vl53l0x-diagnostic':
                                merged, added = add_vl53l0x_diagnostics(store.snapshot(), body.get('sourceId'))
                            else:
                                merged, added = add_sensor_preset(store.snapshot(), body.get('preset'))
                            saved = store.save(merged)
                        # Even an idempotent preset action leaves automation paused.
                        sensors.arm(False)
                        sensors.configure(saved)
                        configure_osc(saved)
                        hub.reconcile(saved['targets'])
                        return self.reply(200, {'workspace': saved, 'revision': store.revision, 'added': added,
                            'connections': hub.snapshot(saved['targets']), 'sensors': sensors.snapshot()})
                if self.path == '/api/import-scene':
                    with operation_lock:
                        result = store.import_scene(body)
                        sensors.configure(result['workspace'])
                        configure_osc(result['workspace'])
                    return self.reply(200, result)
                if self.path == '/api/send':
                    return self.reply(200, perform_send(store, body))
                if self.path == '/api/ports':
                    return self.reply(200, hub.scan())
                if self.path in ('/api/io/open', '/api/io/close', '/api/io/send'):
                    with operation_lock:
                        item = store.find_target(body.get('targetId'))
                        if item.get('type', 'http') == 'http':
                            raise ValueError('Choose a Serial or UDP connection.')
                        if self.path == '/api/io/open':
                            hub.open(item)
                        elif self.path == '/api/io/close':
                            hub.disconnect(item['id'])
                        else:
                            return self.reply(200, hub.send(item, body))
                    return self.reply(200, {'connections': hub.snapshot(store.snapshot()['targets'])})
                if self.path == '/api/health':
                    item = store.find_target(body.get('targetId'))
                    if item.get('type', 'http') != 'http':
                        raise ValueError('Health checks apply to HTTP Signal receivers. Open Serial / UDP to check their local connection.')
                    started = time.monotonic()
                    try:
                        response = request_receiver(item, 'health')
                        return self.reply(200, {'targetId': item['id'], 'online': True, 'elapsed': round((time.monotonic()-started)*1000), 'detail': 'Signal receiver is ready.'})
                    except (urllib.error.URLError, OSError, ValueError) as error:
                        _, title, detail = failure(error)
                        return self.reply(200, {'targetId': item['id'], 'online': False, 'detail': title+'. '+detail})
                if self.path == '/api/clear':
                    with store.lock:
                        store.events.clear()
                        store.debug.clear()
                        store.generation += 1
                        cleared = {'ok': True, 'generation': store.generation, 'cursor': store.sequence}
                    return self.reply(200, cleared)
                self.reply(404, {'error': 'Not found.'})
            except WorkspaceConflict as error:
                self.reply(409, {'error': str(error)})
            except (ValueError, TypeError, KeyError, AttributeError, OverflowError) as error:
                self.reply(400, {'error': str(error) or 'Invalid request.'})
            except OSError:
                self.reply(500, {'error': 'Could not save the workspace. Check file permissions and free disk space.'})

    class TesterServer(ThreadingHTTPServer):
        def server_close(self):
            stopping.set()
            store.operations = None
            if operations:
                operations.stop.set()
                operations.wake.set()
            osc.close()
            sensors.arm(False)
            if updater:
                updater.close()
            super().server_close()
            if operations:
                operations.close()
            # An in-flight request may have opened a port or armed rules. Clean up
            # after all handlers finish so none can reopen them during shutdown.
            sensors.arm(False)
            hub.close()
            sensors.close()
            osc.close()
            if cloud:
                cloud.close()

    server = TesterServer(('127.0.0.1', port), Handler)
    # Wait for in-flight requests before releasing the instance to the next launcher.
    # Handler sockets time out, so an idle browser cannot hold restart indefinitely.
    server.daemon_threads = False
    server.token = token
    server.config = str(store.file.resolve())
    server.hub = hub
    server.sensors = sensors
    server.osc = osc
    configure_osc(store.snapshot())
    server.ui_ready = True
    server.web_restart_pending = False
    if updater:
        def update_shutdown():
            with operation_lock:
                stopping.set()
                sensors.arm(False)
            server.shutdown()
        updater.shutdown = update_shutdown
    hub.start()
    if operations:
        operations.start(sensors)
    return server


def main(argv=None, native=False):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--config', type=Path)
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument('--dashboard', action='store_true', help='Allow the Dowon dashboard to connect with a per-run pairing code.')
    mode.add_argument('--web-dev', action='store_true', help='Open the source UI in a browser using the EXE workspace and backup account.')
    parser.add_argument('--desktop', action='store_true', help=argparse.SUPPRESS)
    parser.add_argument('--web-ui', action='store_true', help='Use the hosted dashboard UI with explicit local pairing approval.')
    parser.add_argument('--ui-port', type=int, help='Local web UI port (web development defaults to 6699; 0 chooses a free port).')
    parser.add_argument('--port', type=int, help='Add/select a receiver port.')
    parser.add_argument('--host', help='Add/select a receiver IP / hostname.')
    parser.add_argument('--key', help='Add a Signal key.')
    parser.add_argument('--scene', type=Path, help='Import Signals from this .scene.')
    parser.add_argument('--no-browser', action='store_true')
    args = parser.parse_args(argv)
    config = args.config or Path(os.getenv('LOCALAPPDATA') or Path.home()/'.config')/'SignalTester'/('dashboard-workspace.json' if args.dashboard or args.desktop or args.web_dev or args.web_ui else 'workspace.json')
    if args.web_dev:
        if native:
            parser.error('Run --web-dev from the Python source checkout, not the packaged EXE.')
        from tester_web_dev import check_workspace_in_use
        check_workspace_in_use(config)
    store = Store(config)
    if args.host or args.port:
        data = store.snapshot()
        host, port = normalize_host(args.host or '127.0.0.1'), args.port or 8420
        item = next((t for t in data['targets'] if t.get('type', 'http')=='http' and t['host']==host and t['port']==port), None)
        if item is None:
            item = target({'id': uid(), 'name': 'Player '+str(port), 'host': host, 'port': port})
            data['targets'].append(item)
        data['activeTarget'] = item['id']; store.save(data)
    if args.key:
        data = store.snapshot(); key = signal_key(args.key)
        if not any(s['key'] == key for s in data['signals']):
            data['signals'].append({'id': uid(), 'name': key, 'key': key, 'value': None}); store.save(data)
    if args.scene:
        store.import_scene(json.loads(args.scene.read_text(encoding='utf-8-sig')))
    cloud, updater = None, None
    if native or args.web_dev and os.name == 'nt':
        from tester_cloud import CloudSync
        if not store.file.exists():
            store.save(store.snapshot())
        cloud = CloudSync(store)
    if native:
        import sys
        from tester_update import Updater
        restart_args = ['--config', str(config.resolve())]
        if args.web_ui:
            restart_args.append('--web-ui')
        if args.no_browser:
            restart_args.append('--no-browser')
        if args.dashboard:
            restart_args.append('--dashboard')
        updater = Updater(sys.executable if getattr(sys, 'frozen', False) else None, restart_args)
        updater.cleanup()
    ui_port = args.ui_port if args.ui_port is not None else (6699 if args.web_dev or args.web_ui else 0)
    web_restart = None
    if args.web_dev and os.name == 'nt':
        from tester_web_dev import restart_web
        web_restart = restart_web
    from tester_operations import Operations
    operations = None
    try:
        operations = Operations(config.with_suffix(".operations.sqlite"))
    except Exception:
        print("운영 기록 저장소를 열지 못했습니다. 센서 기능은 계속 실행합니다.", flush=True)
    server = create_server(store, ui_port, instance_id=os.environ.get('SIGNAL_TESTER_INSTANCE_ID'), dashboard=args.dashboard or args.web_ui, cloud=cloud, desktop=native or args.web_dev, updater=updater, web_dev=args.web_dev, web_restart=web_restart, hosted_ui=args.web_ui, operations=operations)
    url = f'http://127.0.0.1:{server.server_port}/'
    try:
        publish_instance(server)
        if cloud:
            cloud.start()
        if updater and (not args.no_browser or args.web_ui):
            updater.start_check()
        print(f'Signal Tester: {url}\nWorkspace: {store.file}\nKeep this window open. Ctrl+C stops the tester.', flush=True)
        if args.web_dev:
            print('Web development: edit signal_tester_ui files, then refresh the browser. Restart this launcher after Python changes. Closing a browser tab does not stop communication.', flush=True)
        if args.dashboard:
            print(f'\nDashboard pairing code (paste into Signal Tester):\n{server.server_port}:{server.token}\n', flush=True)
        if native and not args.no_browser and not args.dashboard and not args.web_ui:
            from tester_window import run_window
            run_window(server, url)
        else:
            if not args.no_browser:
                webbrowser.open(DASHBOARD_ORIGIN+'/signal-tester/signal_tester_ui/index.html' if args.web_ui else DASHBOARD_ORIGIN+'/#signaltester' if args.dashboard else url)
            server.serve_forever(poll_interval=.2)
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()
        clear_instance()


if __name__ == '__main__':
    main()
