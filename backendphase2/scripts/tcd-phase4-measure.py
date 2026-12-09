#!/usr/bin/env python3
"""25 reused-connection GET /candidates timings + create-then-refresh."""
import json
import os
import ssl
import statistics
import time
import urllib.error
import urllib.request

API = os.environ.get('TCD_API', 'http://127.0.0.1:5011/api/v1').rstrip('/')
USER = os.environ.get('TCD_USER', '')
PASS = os.environ.get('TCD_PASS', '')
N = int(os.environ.get('TCD_N', '25'))
MARKER = 'tcd-phase4-test@hryantra.invalid'


def p95(xs):
    if not xs:
        return None
    s = sorted(xs)
    i = min(len(s) - 1, max(0, int(round(0.95 * (len(s) - 1)))))
    return s[i]


def call(method, path, token=None, body=None, headers=None, timeout=60):
    url = API + path
    h = {'Content-Type': 'application/json', 'Connection': 'keep-alive'}
    if token:
        h['Authorization'] = 'Bearer ' + token
    if headers:
        h.update(headers)
    data = None if body is None else json.dumps(body).encode()
    req = urllib.request.Request(url, data=data, headers=h, method=method)
    ctx = ssl.create_default_context()
    t0 = time.perf_counter()
    try:
        with urllib.request.urlopen(req, context=ctx, timeout=timeout) as resp:
            raw = resp.read()
            ms = (time.perf_counter() - t0) * 1000
            parsed = json.loads(raw.decode() or '{}')
            return resp.status, parsed, ms, dict(resp.headers)
    except urllib.error.HTTPError as e:
        ms = (time.perf_counter() - t0) * 1000
        raw = e.read().decode('utf-8', 'replace')
        try:
            parsed = json.loads(raw)
        except Exception:
            parsed = {'raw': raw[:400]}
        return e.code, parsed, ms, dict(e.headers)


def login():
    code, body, _, _ = call(
        'POST',
        '/auth/login',
        body={'loginId': USER, 'password': PASS, 'forceSessionTakeover': True},
    )
    data = body.get('data') if isinstance(body, dict) else {}
    token = None
    if isinstance(data, dict):
        token = data.get('accessToken') or data.get('token') or (data.get('tokens') or {}).get('accessToken')
    if not token:
        raise SystemExit(json.dumps({'login_failed': code, 'data_keys': list(data.keys()) if isinstance(data, dict) else None}))
    tenant = data.get('tenantDbName') or (data.get('user') or {}).get('tenantDbName')
    uid = (data.get('user') or {}).get('id')
    return token, tenant, uid


def list_ids(payload):
    data = payload.get('data')
    rows = data.get('data') if isinstance(data, dict) else data if isinstance(data, list) else []
    pag = (data.get('pagination') if isinstance(data, dict) else {}) or {}
    ids = [str(r.get('id') or '') for r in rows if isinstance(r, dict)]
    return ids, pag.get('total')


def main():
    token, tenant, uid = login()
    extra = {'x-tenant-db-name': str(tenant or 'tes01'), 'x-candidate-cache-bypass': '1'}
    times = []
    errors = 0
    last_ids = []
    last_total = None
    # warm
    call('GET', '/candidates?page=1&limit=25', token=token, headers=extra)
    for _ in range(N):
        st, payload, ms, _ = call('GET', '/candidates?page=1&limit=25', token=token, headers=extra)
        times.append(ms)
        if st != 200:
            errors += 1
        last_ids, last_total = list_ids(payload)
    times_sorted = sorted(times)

    # create-then-refresh
    call('DELETE', '/candidates/by-email-cleanup-noop', token=token, headers=extra)
    st, created, create_ms, _ = call(
        'POST',
        '/candidates/create',
        token=token,
        headers=extra,
        body={
            'firstName': 'TCD',
            'lastName': 'Phase4Test',
            'email': MARKER,
            'source': 'tcd-phase4-test',
        },
    )
    created_data = created.get('data') if isinstance(created, dict) else {}
    new_id = str((created_data or {}).get('id') or '')
    appear_ms = None
    appear_ok = False
    t0 = time.perf_counter()
    while (time.perf_counter() - t0) * 1000 <= 5000:
        st2, payload, _, _ = call('GET', '/candidates?page=1&limit=25', token=token, headers=extra)
        ids, _ = list_ids(payload)
        if new_id and new_id in ids:
            appear_ok = True
            appear_ms = (time.perf_counter() - t0) * 1000
            break
        if MARKER.lower() in json.dumps(payload).lower():
            appear_ok = True
            appear_ms = (time.perf_counter() - t0) * 1000
            break
        time.sleep(0.2)
    if not appear_ms:
        appear_ms = (time.perf_counter() - t0) * 1000

    # cleanup via delete if we have id
    leftover = None
    if new_id:
        call('DELETE', f'/candidates/{new_id}', token=token, headers=extra)
        time.sleep(0.5)
        st3, payload, _, _ = call('GET', '/candidates?page=1&limit=25&search=tcd-phase4-test', token=token, headers=extra)
        leftover_ids, leftover = list_ids(payload)

    out = {
        'tenantDbName': tenant,
        'userId': uid,
        'n': N,
        'errors': errors,
        'times_ms': [round(x, 1) for x in times],
        'min_ms': round(min(times), 1) if times else None,
        'median_ms': round(statistics.median(times), 1) if times else None,
        'p95_ms': round(p95(times), 1) if times else None,
        'max_ms': round(max(times), 1) if times else None,
        'all_n': len(last_ids),
        'all_total': last_total,
        'all_ids_head': last_ids[:8],
        'create_status': st,
        'create_id': new_id,
        'create_ms': round(create_ms, 1),
        'appear_ok': appear_ok,
        'appear_ms': round(appear_ms, 1) if appear_ms is not None else None,
        'leftover_search_total': leftover,
    }
    print(json.dumps(out))


if __name__ == '__main__':
    main()
