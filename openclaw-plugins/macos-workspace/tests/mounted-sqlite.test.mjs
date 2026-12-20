import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { createWorkspacePolicy } from '../policy.mjs';

// Processes open physical paths. File tools and workdir can use mount aliases.
// Keep the database outside the workspace, including SQLite's WAL sidecars.
test('mounted SQLite survives separate commands and stays unavailable to an unmounted role',
  { skip: process.platform !== 'darwin' }, t => {
    const root = mkdtempSync(join(realpathSync(process.cwd()), '.mounted-sqlite-test-'));
    t.after(() => rmSync(root, { recursive: true, force: true }));
    const workspace = join(root, 'workspace');
    const storage = join(root, 'nested', 'local data');
    mkdirSync(workspace);
    mkdirSync(storage, { recursive: true });
    const params = { workspaceDir: workspace, agentWorkspaceDir: workspace,
      cfg: { workspaceAccess: 'rw', docker: { binds: [storage + ':/local:rw'] } } };
    const pythonRoot = '/Library/Developer/CommandLineTools/Library/Frameworks/Python3.framework';
    const python = join(pythonRoot, 'Versions/Current/bin/python3');
    const policy = createWorkspacePolicy(params, [], [pythonRoot]);
    function run(selected, program, ...args) {
      const spec = selected.shellSpec(python + ' -I -c "$1" "$2" "$3"', undefined, [program, ...args]);
      spec.assertCurrent();
      const result = spawnSync(spec.argv[0], spec.argv.slice(1), {
        env: spec.env, cwd: spec.cwd, encoding: 'utf8', timeout: 5000,
      });
      assert.ifError(result.error);
      return result;
    }
    const mapped = `import json, os, sqlite3, sys
from pathlib import Path
root = Path(json.loads(os.environ["OPENCLAW_MOUNTS_JSON"])["/local"])
path = root / "fixture.db"
if sys.argv[1] == "write":
    db = sqlite3.connect(path)
    assert db.execute("PRAGMA journal_mode=WAL").fetchone()[0] == "wal"
    db.execute("CREATE TABLE IF NOT EXISTS samples(value TEXT)")
    db.execute("INSERT INTO samples VALUES (?)", (sys.argv[2],))
    db.commit()
    assert path.with_name(path.name + "-wal").exists()
    assert path.with_name(path.name + "-shm").exists()
else:
    db = sqlite3.connect(path.as_uri() + "?mode=ro", uri=True)
    print(",".join(row[0] for row in db.execute("SELECT value FROM samples ORDER BY rowid")))
db.close()
`;
    for (const value of ['first', 'second']) {
      const written = run(policy, mapped, 'write', value);
      assert.equal(written.status, 0, written.stderr);
    }
    const read = run(policy, mapped, 'read', '');
    assert.equal(read.status, 0, read.stderr);
    assert.equal(read.stdout.trim(), 'first,second');
    assert.equal(policy.fileTarget('/local/fixture.db').host, join(storage, 'fixture.db'));
    assert.equal(existsSync(join(workspace, 'fixture.db')), false);
    // Reproduce the pre-migration command: a virtual absolute path is not a mount in a native process.
    const old = run(policy, 'import sqlite3; sqlite3.connect("file:/local/fixture.db?mode=ro", uri=True)', '', '');
    assert.notEqual(old.status, 0);
    assert.match(old.stderr, /unable to open database/);
    const unmounted = createWorkspacePolicy({ ...params,
      cfg: { ...params.cfg, docker: { binds: [] } } }, [], [pythonRoot]);
    const missing = run(unmounted, mapped, 'read', '');
    assert.notEqual(missing.status, 0);
    assert.match(missing.stderr, /KeyError/);
    const denied = run(unmounted,
      'import sqlite3,sys; sqlite3.connect(sys.argv[1], uri=True)',
      'file:' + join(storage, 'fixture.db') + '?mode=ro', '');
    assert.notEqual(denied.status, 0);
    assert.match(denied.stderr, /unable to open database|authorization denied/);
    const unchanged = run(policy, mapped, 'read', '');
    assert.equal(unchanged.status, 0, unchanged.stderr);
    assert.equal(unchanged.stdout.trim(), 'first,second');
  });
