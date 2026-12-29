// Focused installed proof. Both inputs are explicit trusted host prerequisites.
import assert from 'node:assert/strict';
import { mkdtempSync, realpathSync, mkdirSync, writeFileSync, symlinkSync, rmSync } from 'node:fs';
import { join, isAbsolute } from 'node:path';
import { createServer } from 'node:net';
import { execFileSync } from 'node:child_process';
import { prepareAgentBrowser } from '../build.mjs';
import { qualifyNative } from '../qualify-native.mjs';
import { verifySeparateControllers } from './separate-controllers.mjs';
const [chrome, sdkRoot] = process.argv.slice(2);
assert.ok(chrome && sdkRoot && [chrome,sdkRoot].every(isAbsolute), 'Usage: qualify-host-attach.mjs CHROME OPENCLAW_PACKAGE');
const scratch = realpathSync(mkdtempSync(join(process.env.TMPDIR, 'host-attach-')));
const runtime = join(scratch,'runtime');
const paths=[];let passed=false;console.log('Owned fixture:',scratch);
try {
  await prepareAgentBrowser(runtime);
  mkdirSync(join(runtime,'node_modules')); symlinkSync(sdkRoot,join(runtime,'node_modules/openclaw'));
  for (const name of ['first','second']) {
    const stateDir=join(scratch,name);mkdirSync(stateDir);
    const server=createServer();await new Promise(ok=>server.listen(0,'127.0.0.1',ok));
    const cdpPort=server.address().port;await new Promise(ok=>server.close(ok));
    const spec={version:3,stateDir,executable:chrome,profile:join(stateDir,'native-profile'),
      downloads:join(stateDir,'downloads'),headless:true,timezone:'America/Los_Angeles',cdpPort,downloadPdfs:true};
    const path=join(stateDir,'config.json');paths.push(path);
    writeFileSync(path,JSON.stringify(spec),{mode:0o600});
  }
  const spec=JSON.parse((await import('node:fs')).readFileSync(paths[0]));
  spec.additionalStopSpecs=[paths[1]];writeFileSync(paths[0],JSON.stringify(spec),{mode:0o600});
  await qualifyNative(runtime,paths[0]);
  await verifySeparateControllers(runtime,paths);
  passed=true;console.log('PASS host-launched Chrome, stock CDP control, login, persistence, network policy, sandbox and separate ownership');
} finally {
  for(const path of paths)execFileSync(process.execPath,[join(runtime,'launch.mjs'),'stop',path],{timeout:30000,stdio:'pipe'});
  if(passed)rmSync(scratch,{recursive:true,force:true});
}
