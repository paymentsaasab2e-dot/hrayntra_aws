from pathlib import Path

p = Path('/home/ubuntu/tcd-indexer-logs/tcd-indexer.log')
lines = p.read_text(encoding='utf-8', errors='replace').splitlines()
keys = ('row_error', 'fatal', 'batch_errors')
hits = [ln for ln in lines if any(k in ln for k in keys)]
print('lines', len(lines))
print('error_lines', len(hits))
print('idle', sum(1 for ln in lines if '"event":"idle"' in ln))
print('batch', sum(1 for ln in lines if '"event":"batch"' in ln))
print('start', sum(1 for ln in lines if '"event":"start"' in ln))
print('TAIL')
print('\n'.join(lines[-15:]))
if hits:
    print('HITS')
    print('\n'.join(hits[-20:]))
