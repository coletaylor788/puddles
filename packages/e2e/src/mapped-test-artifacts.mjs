import assert from 'node:assert/strict';
import { lstatSync, readFileSync, realpathSync, unlinkSync } from 'node:fs';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { inspectDatabaseCopy } from './native-sqlite-inspection.mjs';

const target = 'extensions/copilot/src/attempt.test.ts';
const suffixes = ['', '-wal', '-shm', '-journal'];
function identities(path) {
  return suffixes.map(suffix => {
    const file = path + suffix, stat = lstatSync(file, { bigint: true, throwIfNoEntry: false });
    if (!stat) return null;
    assert.ok(stat.isFile() && stat.nlink === 1n, 'Mapped test database must be an ordinary unlinked file');
    assert.notEqual(suffix, '-journal', 'Preserve a test database that needs journal recovery');
    return { suffix, identity: [stat.dev, stat.ino, stat.size, stat.mtimeNs, stat.ctimeNs].map(String),
      sha256: createHash('sha256').update(readFileSync(file)).digest('hex') };
  });
}
export function assertEmptyMappedDatabase(db, startedAt) {
  const plain = rows => rows.map(row => ({ ...row }));
  const meta = plain(db.prepare('SELECT * FROM schema_meta').all());
  assert.equal(meta.length, 1);
  assert.equal(meta[0].meta_key, 'primary'); assert.equal(meta[0].role, 'agent'); assert.equal(meta[0].agent_id, 'main');
  assert.ok(Number.isSafeInteger(meta[0].schema_version) && meta[0].schema_version > 0);
  assert.ok(meta[0].created_at >= startedAt && meta[0].created_at <= Date.now());
  assert.equal(meta[0].updated_at, meta[0].created_at);
  assert.deepEqual(plain(db.prepare('SELECT * FROM session_key_contract').all()), [{ id: 1, main_key: 'main', canonical_ready: null, updated_at: 0 }]);
  assert.deepEqual(plain(db.prepare('SELECT * FROM memory_index_state').all()), [{ id: 1, revision: 0 }]);
  const metadata = new Set(['schema_meta', 'session_key_contract', 'memory_index_state']);
  const tables = db.prepare('PRAGMA table_list').all().filter(table => table.schema === 'main' && !table.name.startsWith('sqlite_'));
  // FTS shadow tables contain indexing metadata even when their virtual table is empty.
  for (const table of tables.filter(table => table.type !== 'shadow' && !metadata.has(table.name))) {
    const name = '"' + table.name.replaceAll('"', '""') + '"';
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM ' + name).get().n, 0, 'Preserve nonempty mapped test database');
  }
}
// The native Copilot fixture uses a relative store path. Keep that unchanged
// test's disposable database out of the authored-source fingerprint. The runner
// must join successful test processes before returning. Failed runs retain evidence.
export async function withMappedTestArtifacts(source, files, run, inspect = inspectDatabaseCopy) {
  if (!files.includes(target)) return run();
  const path = join(realpathSync(source), 'openclaw-agent.sqlite');
  assert.ok(suffixes.every(suffix => !lstatSync(path + suffix, { throwIfNoEntry: false })), 'Preexisting mapped test database requires owned recovery');
  const startedAt = Date.now();
  const result = await run();
  const before = identities(path);
  if (before.every(value => value === null)) return result;
  assert.ok(before[0], 'Mapped test database is missing but sidecars remain');
  inspect(path, db => assertEmptyMappedDatabase(db, startedAt), 'Mapped test');
  assert.deepEqual(identities(path), before, 'Mapped test database changed after process closure');
  for (const entry of [...before.slice(1), before[0]].filter(Boolean)) unlinkSync(path + entry.suffix);
  return result;
}
