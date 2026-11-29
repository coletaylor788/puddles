import { afterEach, expect, it } from 'vitest';
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
// @ts-expect-error executable module
import { withMappedTestArtifacts } from '../src/mapped-test-artifacts.mjs';
// @ts-expect-error executable module
import { inspectDatabaseCopy } from '../src/native-sqlite-inspection.mjs';
// @ts-expect-error executable module
import { runMappedTests } from '../src/application-suite.mjs';
const target = 'extensions/copilot/src/attempt.test.ts';
const roots: string[] = [];
const fixture = () => { const root = mkdtempSync(join(tmpdir(), 'mapped-artifacts-')); roots.push(root); return { root, path: join(root, 'openclaw-agent.sqlite') }; };
afterEach(() => { for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true }); });
function database(path: string, nonempty = false) {
  const db = new DatabaseSync(path);
  db.exec(`CREATE TABLE schema_meta(meta_key TEXT, role TEXT, schema_version INTEGER, agent_id TEXT, app_version TEXT, created_at INTEGER, updated_at INTEGER);
    CREATE TABLE session_key_contract(id INTEGER, main_key TEXT, canonical_ready INTEGER, updated_at INTEGER);
    INSERT INTO session_key_contract VALUES (1,'main',NULL,0);
    CREATE TABLE memory_index_state(id INTEGER, revision INTEGER); INSERT INTO memory_index_state VALUES (1,0);
    CREATE TABLE session_nodes(value TEXT); CREATE VIRTUAL TABLE fixture_fts USING fts5(content);`);
  const now = Date.now(); db.prepare('INSERT INTO schema_meta VALUES (?,?,?,?,?,?,?)').run('primary','agent',38,'main','synthetic',now,now);
  if (nonempty) db.exec("INSERT INTO session_nodes VALUES ('preserve')");
  db.close();
}
it('removes only the empty database created by the successful mapped run', async () => {
  const f = fixture();
  expect(await withMappedTestArtifacts(f.root, [target], async () => { database(f.path); return 'passed'; })).toBe('passed');
  expect(existsSync(f.path)).toBe(false);
});
it('does not adopt preexisting databases or sidecars, including symlinks', async () => {
  for (const kind of ['database','wal','link']) {
    const f = fixture(); let ran = false;
    const path = f.path + (kind === 'wal' ? '-wal' : '');
    if (kind === 'link') symlinkSync(join(f.root,'missing'),path); else writeFileSync(path,'existing');
    await expect(withMappedTestArtifacts(f.root,[target],async () => { ran=true; })).rejects.toThrow('Preexisting');
    expect(ran).toBe(false);
  }
});
it('preserves nonempty databases and artifacts from failed tests', async () => {
  const nonempty = fixture();
  await expect(withMappedTestArtifacts(nonempty.root,[target],async () => database(nonempty.path,true))).rejects.toThrow('nonempty');
  expect(existsSync(nonempty.path)).toBe(true);
  const failed = fixture();
  await expect(withMappedTestArtifacts(failed.root,[target],async () => { database(failed.path); throw Error('test failed'); })).rejects.toThrow('test failed');
  expect(existsSync(failed.path)).toBe(true);
});
it('preserves replaced or changing files and rollback journals', async () => {
  const drift = fixture();
  await expect(withMappedTestArtifacts(drift.root,[target],async () => database(drift.path),
    (path: string, inspect: (db: DatabaseSync) => void, label: string) => { inspectDatabaseCopy(path,inspect,label); appendFileSync(path,'changed'); })).rejects.toThrow('changed after');
  expect(existsSync(drift.path)).toBe(true);
  for(const kind of ['link','journal']) {
    const f=fixture();
    await expect(withMappedTestArtifacts(f.root,[target],async () => {
      if(kind==='link') { database(join(f.root,'other'));symlinkSync(join(f.root,'other'),f.path); }
      else { database(f.path);writeFileSync(f.path+'-journal','pending'); }
    })).rejects.toThrow();
    expect(existsSync(f.path)).toBe(true);
  }
});
it('wraps the selected native project and leaves unrelated runs untouched', async () => {
  const f=fixture();mkdirSync(join(f.root,'extensions/copilot/src'),{recursive:true});writeFileSync(join(f.root,target),'');
  await runMappedTests(f.root,[{tests:[target],testProjects:{[target]:'extensions'}}],async (_: string,args: string[]) => {
    if(args[1]==='run')database(f.path);return target;
  });
  expect(existsSync(f.path)).toBe(false);
  await withMappedTestArtifacts(f.root,['unrelated.test.ts'],async()=>database(f.path));expect(existsSync(f.path)).toBe(true);
});
