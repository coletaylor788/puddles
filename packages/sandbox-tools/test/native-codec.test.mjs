import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const pack = fileURLToPath(new URL('../../native-sandbox-tools/pack-codec.py',import.meta.url));
test('standalone codec packaging preserves runtime files and licenses reproducibly without image inputs',t=>{
  const root=mkdtempSync(join(tmpdir(),'standalone-codec-'));
  t.after(()=>rmSync(root,{recursive:true,force:true}));
  const archive=name=>join(root,name+'.tar.gz');
  for(const name of ['first','second']){
    const source=join(root,name);
    mkdirSync(join(source,'lib'),{recursive:true});mkdirSync(join(source,'dist'));
    writeFileSync(join(source,'lib','cli.js'),'cli');
    writeFileSync(join(source,'dist','ffmpeg.wasm'),'wasm');
    writeFileSync(join(source,'dist','COPYING.LGPL'),'license text');
    writeFileSync(join(source,'LICENSE'),'wrapper license');
    writeFileSync(join(source,'package.json'),'{}');
    execFileSync('python3',[pack,source,archive(name)]);
  }
  assert.deepEqual(readFileSync(archive('first')),readFileSync(archive('second')));
  assert.equal(execFileSync('tar',['-xOf',archive('first'),'dist/COPYING.LGPL'],{encoding:'utf8'}),'license text');
  symlinkSync(join(root,'first/LICENSE'),join(root,'second/lib/foreign'));
  assert.throws(()=>execFileSync('python3',[pack,join(root,'second'),archive('linked')],{stdio:'pipe'}),/Unexpected codec entry/);
});
