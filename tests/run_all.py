# Runs every test file one after another (they share a port): python3 tests/run_all.py [part] [of parts]
# A file that fails is run once more before it counts, so a slow machine does not stop a release. The output of a failure is printed.
import glob, os, subprocess, sys, time
here = os.path.dirname(os.path.abspath(__file__)); part, of = (int(sys.argv[1]), int(sys.argv[2])) if len(sys.argv) > 2 else (0, 1)
files = [f for f in sorted(glob.glob(here + '/*.py')) if os.path.basename(f) not in ('harness.py', 'run_all.py')][part::of]; bad = []
for f in files:
    name = os.path.basename(f)[:-3]
    for go in (1, 2):
        t = time.time()
        try: r = subprocess.run([sys.executable, f], capture_output=True, text=True, timeout=420); out, code = r.stdout + r.stderr, r.returncode
        except subprocess.TimeoutExpired as e: out, code = (e.stdout or b'').decode() if isinstance(e.stdout, bytes) else str(e.stdout or '') + '\ntimed out', 1
        if '\nFAIL ' in '\n' + out: code = code or 1
        print(('ok    ' if not code else 'FAIL  ') + name + ' %ds' % (time.time() - t) + ('' if go == 1 else ' (second try)'), flush=True)
        if not code: break
    if code: bad.append(name); print('\n'.join([l for l in out.split('\n') if not l.startswith('PASS')][-40:]), flush=True)
print('\n%d files, %d failed%s' % (len(files), len(bad), ': ' + ', '.join(bad) if bad else '')); sys.exit(1 if bad else 0)
