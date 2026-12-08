#!/usr/bin/env python3
"""Snapshot GET /candidates page 1 for All / Mine / search / filter. Auth via env."""
import json
import os
import ssl
import sys
import urllib.error
import urllib.request

API = os.environ.get('TCD_API', 'http://127.0.0.1:5011/api/v1').rstrip('/')
USER = os.environ.get('TCD_USER', '')
PASS = os.environ.get('TCD_PASS', '')
OUT = os.environ.get('TCD_OUT', '/tmp/tcd-phase4-legacy-snapshot.json')
LABEL = os.environ.get('TCD_LABEL', 'legacy')


def req(method, path, token=None, body=None, extra_headers=None):
    url = API + path
    data = None
    headers = {'Content-Type': 'application/json'}
    if token:
        headers['Authorization'] = 'Bearer ' + token
    if extra_headers:
        headers.update(extra_headers)
    if body is not None:
        data = json.dumps(body).encode('utf-8')
    r = urllib.request.Request(url, data=data, headers=headers, method=method)
    ctx = ssl.create_default_context()
    try:
        with urllib.request.urlopen(r, context=ctx, timeout=60) as resp:
            raw = resp.read()
            return resp.status, json.loads(raw.decode() or '{}'), dict(resp.headers)
    except urllib.error.HTTPError as e:
        raw = e.read().decode('utf-8', 'replace')
        try:
            parsed = json.loads(raw)
        except Exception:
            parsed = {'raw': raw[:500]}
        return e.code, parsed, dict(e.headers)


def ids_of(payload):
    data = payload.get('data')
    if isinstance(data, dict) and isinstance(data.get('data'), list):
        rows = data['data']
        pag = data.get('pagination') or {}
    elif isinstance(data, list):
        rows = data
        pag = payload.get('pagination') or {}
    else:
        rows = []
        pag = {}
    ids = []
    for row in rows:
        if isinstance(row, dict):
            ids.append(str(row.get('id') or row.get('sourceId') or ''))
    return ids, pag.get('total'), len(rows)


def main():
    if not USER or not PASS:
        print('need TCD_USER TCD_PASS', file=sys.stderr)
        sys.exit(1)
    code, body, _ = req(
        'POST',
        '/auth/login',
        body={'loginId': USER, 'password': PASS, 'forceSessionTakeover': True},
    )
    if code == 200 and body.get('data', {}).get('duplicateSession'):
        code, body, _ = req(
            'POST',
            '/auth/login',
            body={'loginId': USER, 'password': PASS, 'forceSessionTakeover': True},
        )
    token = None
    data = body.get('data') if isinstance(body, dict) else None
    if isinstance(data, dict):
        token = data.get('accessToken') or data.get('token') or (data.get('tokens') or {}).get('accessToken')
        if not token and isinstance(data.get('user'), dict):
            token = data['user'].get('accessToken')
    if not token:
        print(json.dumps({'login_status': code, 'keys': list(body.keys()) if isinstance(body, dict) else None, 'data_keys': list(data.keys()) if isinstance(data, dict) else None}))
        sys.exit(2)

    queries = {
        'all': '/candidates?page=1&limit=25',
        'mine': '/candidates?page=1&limit=25&mine=true',
        'search': '/candidates?page=1&limit=25&search=test',
        'filter_stage': '/candidates?page=1&limit=25&stage=NEW',
    }
    out = {'label': LABEL, 'login_status': code, 'queries': {}}
    tenant = None
    if isinstance(data, dict):
        tenant = data.get('tenantDbName') or (data.get('user') or {}).get('tenantDbName')
        out['tenantDbName'] = tenant
    extra = {'x-candidate-cache-bypass': '1'}
    if tenant:
        extra['x-tenant-db-name'] = str(tenant)
    for name, path in queries.items():
        st, payload, hdrs = req('GET', path, token=token, extra_headers=extra)
        ids, total, n = ids_of(payload)
        out['queries'][name] = {
            'status': st,
            'n': n,
            'total': total,
            'ids': ids,
            'storage': ((payload.get('data') or {}) if isinstance(payload.get('data'), dict) else {}).get('storage'),
        }
    with open(OUT, 'w', encoding='utf-8') as f:
        json.dump(out, f, indent=2)
    print(json.dumps({k: ({'status': v['status'], 'n': v['n'], 'total': v['total'], 'ids': v['ids'][:5]} if isinstance(v, dict) else v) for k, v in out['queries'].items()} | {'tenantDbName': out.get('tenantDbName'), 'label': LABEL, 'out': OUT}))


if __name__ == '__main__':
    main()
