#!/usr/bin/env python3
import json
import os
import ssl
import time
import urllib.request
from urllib.error import HTTPError

API = os.environ.get('TCD_API', 'http://127.0.0.1:5011/api/v1').rstrip('/')
USER = os.environ['TCD_USER']
PASS = os.environ['TCD_PASS']
MARKER_EMAIL = 'tcd-phase4-test-%s@hryantra.invalid' % int(time.time())
ctx = ssl.create_default_context()


def call(method, path, token=None, body=None):
    h = {'Content-Type': 'application/json'}
    if token:
        h['Authorization'] = 'Bearer ' + token
    data = None if body is None else json.dumps(body).encode()
    req = urllib.request.Request(API + path, data=data, headers=h, method=method)
    t0 = time.perf_counter()
    try:
        with urllib.request.urlopen(req, context=ctx, timeout=60) as r:
            raw = r.read()
            return r.status, json.loads(raw.decode() or '{}'), (time.perf_counter() - t0) * 1000
    except HTTPError as e:
        raw = e.read().decode('utf-8', 'replace')
        try:
            parsed = json.loads(raw)
        except Exception:
            parsed = {'raw': raw[:400]}
        return e.code, parsed, (time.perf_counter() - t0) * 1000


st, body, _ = call('POST', '/auth/login', body={'loginId': USER, 'password': PASS, 'forceSessionTakeover': True})
data = body.get('data') or {}
token = data.get('accessToken') or data.get('token')
user = data.get('user') if isinstance(data.get('user'), dict) else {}
user_id = str(user.get('id') or data.get('id') or '')
if not token:
    raise SystemExit(json.dumps({'login': st, 'body_keys': list(body.keys())}))

payload = {
    'firstName': 'TCD',
    'lastName': 'Phase4Test',
    'email': MARKER_EMAIL,
    'experience': '1',
    'source': 'Manual',
    'assignedToId': user_id,
}
st, created, cms = call('POST', '/candidates', token=token, body=payload)
if st >= 400:
    st, created, cms = call('POST', '/candidates/create', token=token, body=payload)
new_id = ''
cdata = created.get('data') if isinstance(created, dict) else {}
if isinstance(cdata, dict):
    new_id = str(cdata.get('id') or '')
print('create_status', st, 'create_ms', round(cms, 1), 'id', new_id, 'msg', str(created.get('message') or '')[:200])

t0 = time.perf_counter()
appear = False
WINDOW_MS = int(os.environ.get('TCD_WINDOW_MS', '10000'))
appear_view = None
while (time.perf_counter() - t0) * 1000 <= WINDOW_MS:
    st_all, listed_all, _ = call('GET', '/candidates?page=1&limit=25', token=token)
    st_mine, listed_mine, _ = call('GET', '/candidates?page=1&limit=25&mine=true', token=token)
    blob_all = json.dumps(listed_all)
    blob_mine = json.dumps(listed_mine)
    hit_all = 'Phase4Test' in blob_all or (new_id and new_id in blob_all)
    hit_mine = 'Phase4Test' in blob_mine or (new_id and new_id in blob_mine)
    if hit_all or hit_mine:
        appear = True
        appear_view = 'all+mine' if hit_all and hit_mine else ('all' if hit_all else 'mine')
        break
    time.sleep(0.2)
print(
    'appear',
    appear,
    'view',
    appear_view,
    'ms',
    round((time.perf_counter() - t0) * 1000, 1),
    'window_ms',
    WINDOW_MS,
)
if new_id:
    dst, _, _ = call('DELETE', '/candidates/' + new_id, token=token)
    print('delete_status', dst, 'id', new_id)
