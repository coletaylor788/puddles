import { execFileSync } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { closeSync, existsSync, fsyncSync, openSync, lstatSync, mkdirSync, readFileSync, readdirSync, realpathSync, renameSync, writeFileSync } from 'node:fs';
import { basename, dirname, isAbsolute, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
import { acquireFileLock } from 'openclaw/plugin-sdk/file-lock';

const python='/usr/bin/python3', launchctl='/bin/launchctl';
const receiptName='service-generation.json', plistName='service.plist', lockName='service-owner';
const uuid=/^[a-f\d]{8}-[a-f\d]{4}-[a-f\d]{4}-[a-f\d]{4}-[a-f\d]{12}$/i;
const command=(program,args,timeout=10_000)=>execFileSync(program,args,{encoding:'utf8',timeout,
  env:{PATH:'/usr/bin:/bin',LC_ALL:'C'},stdio:['ignore','pipe','pipe']});
const escape=value=>value.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
function identity(stateDir) {
  if(typeof stateDir!=='string'||!isAbsolute(stateDir)||resolve(stateDir)!==stateDir||stateDir==='/'||/[\0-\x1f]/.test(stateDir))
    throw new Error('Expected canonical absolute broker control directory');
  const label='puddles.native-sandbox.'+createHash('sha256').update(stateDir).digest('hex').slice(0,32);
  return {stateDir,label,domain:'gui/'+process.getuid()};
}
function canonicalAncestor(path) {
  if(lstatSync(path,{throwIfNoEntry:false})) {
    if(realpathSync(path)!==path)throw new Error('Broker state may not follow symlinks');
    return;
  }
  canonicalAncestor(dirname(path));
}
function checkState(path) {
  const stat=lstatSync(path);
  if(!stat.isDirectory()||stat.uid!==process.getuid()||(stat.mode & 0o077)!==0||realpathSync(path)!==path)
    throw new Error('Broker state must be private and owned by this service account');
}
function atomicFile(path,contents) {
  const temp=path+'.'+randomUUID()+'.tmp';
  const fd=openSync(temp,'wx',0o600);
  try {writeFileSync(fd,contents);fsyncSync(fd);} finally {closeSync(fd);}
  renameSync(temp,path);
  const parent=openSync(dirname(path),'r');
  try {fsyncSync(parent);} finally {closeSync(parent);}
}
function jobLoaded(job,run) {
  try {run(launchctl,['print',job.domain+'/'+job.label]);return true;}
  catch(error) {
    if(error.status===113 && /Could not find service/.test(String(error.stderr)))return false;
    throw error;
  }
}
function bootId(run) {
  const boot=run('/usr/sbin/sysctl',['-n','kern.bootsessionuuid']).trim();
  if(!uuid.test(boot))throw new Error('Missing boot identity');
  return boot;
}
function processStart(pid,run) {
  return run('/bin/ps',['-p',String(pid),'-o','lstart=']).trim();
}
function loadReceipt(job) {
  const path=join(job.stateDir,receiptName);
  if(!lstatSync(path,{throwIfNoEntry:false}))return;
  const stat=lstatSync(path);
  if(!stat.isFile()||stat.uid!==process.getuid()||(stat.mode&0o077)!==0||stat.size>4096)
    throw new Error('Invalid broker generation receipt');
  const row=JSON.parse(readFileSync(path,'utf8'));
  if(row.version!==1||row.label!==job.label||row.stateDir!==job.stateDir||row.domain!==job.domain||
     !uuid.test(row.generation)||!uuid.test(row.serviceId)||!['open','closed'].includes(row.admission)||!['starting','started','stopped'].includes(row.status)||
     !uuid.test(row.boot)||!Number.isSafeInteger(row.pid)||row.pid<1||!row.start)
    throw new Error('Invalid broker generation receipt');
  return row;
}
function persist(job,receipt,status) {
  atomicFile(join(job.stateDir,receiptName),JSON.stringify({...receipt,status})+'\n');
}
function control(job,row,op,run) {
  const args=['-I','-B','-S',job.helper,op,'--state-dir',job.stateDir,'--label',job.label,'--generation',row.generation];
  if(op==='stop')args.push('--domain',job.domain);
  run(python,args,op==='stop'?60_000:2000);
}
function plist(job,row) {
  const args=[python,'-I','-B','-S',job.helper,'serve','--state-dir',job.stateDir,'--label',job.label,'--generation',row.generation];
  return '<?xml version="1.0" encoding="UTF-8"?><plist version="1.0"><dict>'+
    '<key>Label</key><string>'+escape(job.label)+'</string><key>ProgramArguments</key><array>'+
    args.map(arg=>'<string>'+escape(arg)+'</string>').join('')+'</array>'+
    '<key>RunAtLoad</key><true/><key>KeepAlive</key><false/>'+
    '<key>Umask</key><integer>63</integer></dict></plist>';
}
function finish(job,row,run) {
  control(job,row,'stop',run);
  if(jobLoaded(job,run))throw new Error('Stopped broker launchd job is still registered');
  persist(job,row,'stopped');
}
function stillOwned(row,boot,run) {
  if(row.boot!==boot)return false;
  try {process.kill(row.pid,0);} catch(error) {if(error.code==='ESRCH')return false;throw error;}
  return processStart(row.pid,run)===row.start;
}
async function transition(stateDir,action,run=command,{expectedGeneration,serviceId,helpersDir=import.meta.dirname}={}) {
  const job={...identity(stateDir),helper:join(helpersDir,'broker.py')};
  canonicalAncestor(stateDir);
  if(!existsSync(stateDir)) {
    if(action==='retire'||action==='ensure')throw new Error('Missing broker generation ownership');
    if(action==='status')return jobLoaded(job,run);
    if(action==='stop') {
      if(jobLoaded(job,run))throw new Error('Registered broker has no control directory');
      return;
    }
    mkdirSync(stateDir,{recursive:true,mode:0o700});
  }
  checkState(stateDir);
  const lock=await acquireFileLock(join(stateDir,lockName),{stale:120000,
    retries:{retries:45,minTimeout:250,maxTimeout:1000,factor:1.5},staleRecovery:'remove-if-definitely-stale'});
  try {
    const row=loadReceipt(job);
    if(!row) {
      if(action==='retire'||action==='ensure')throw new Error('Missing broker generation ownership');
      // Only the owning process can have created this generation record. Any
      // other runtime state without it requires investigation before backup.
      if(jobLoaded(job,run)||readdirSync(stateDir).some(name=>name!==basename(lock.lockPath)))
        throw new Error('Unowned broker state cannot be adopted');
      if(action==='stop'||action==='status')return action==='status'?false:undefined;
    } else if(action==='status') {
      if(row.status!=='stopped'||jobLoaded(job,run))return true;
      control(job,row,'verify',run);
      return false;
    } else if(action==='stop'||action==='retire') {
      if(expectedGeneration && row.generation!==expectedGeneration) return false;
      if(serviceId && row.serviceId!==serviceId) return;
      const closing=action==='stop' ? {...row,admission:'closed'} : row;
      if(action==='stop')persist(job,closing,row.status);
      finish(job,closing,run);
      return action==='retire' && row.status!=='stopped';
    }
    const boot=bootId(run),start=processStart(process.pid,run);
    if(!start)throw new Error('Missing Gateway start identity');
    if(action==='ensure' && (row.pid!==process.pid || row.start!==start || row.boot!==boot || row.status==='starting' || row.admission!=='open'))
      throw new Error('Only the registered Gateway can reopen its retired broker');
    if(row) {
      if(row.status!=='stopped'&&stillOwned(row,boot,run)) {
        if(row.pid!==process.pid)throw new Error('Another Gateway owns this broker');
        if(row.status==='started' && row.admission==='open'){control(job,row,'probe',run);return row;}
      }
      finish(job,row,run);
    }
    const next={version:1,stateDir:job.stateDir,label:job.label,domain:job.domain,generation:randomUUID(),serviceId:action==='ensure'?row.serviceId:randomUUID(),
      admission:'open',boot,pid:process.pid,start};
    persist(job,next,'starting');
    try {
      const path=join(stateDir,plistName);
      atomicFile(path,plist(job,next));
      run(launchctl,['bootstrap',job.domain,path]);
      const deadline=Date.now()+10000;
      for(;;) {
        try { control(job,next,'probe',run); break; }
        catch(error) { if(Date.now()>deadline)throw error; await delay(100); }
      }
      persist(job,next,'started');
      return next;
    } catch (error) {
      try { finish(job,{...next,admission:'closed'},run); }
      catch (cleanup) { throw new AggregateError([error,cleanup],'Broker startup failed and closure could not be verified',{cause:error}); }
      throw error;
    }
  } finally {await lock.release();}
}
export function retireBrokerGeneration(stateDir, expectedGeneration, run, helpersDir) {
  if(typeof expectedGeneration!=='string'||!uuid.test(expectedGeneration))throw new Error('Expected broker generation');
  return transition(stateDir,'retire',run,{expectedGeneration,helpersDir});
}
export const workspaceBrokerRunning=(stateDir,run,helpersDir)=>transition(stateDir,'status',run,{helpersDir});
export const ensureWorkspaceBroker=async (stateDir,run,helpersDir)=>(await transition(stateDir,'ensure',run,{helpersDir})).generation;
export const stopWorkspaceBroker=(stateDir,run)=>transition(stateDir,'stop',run);
export function createBrokerService({brokerStateDir},run,helpersDir) {
  let started;
  return {id:'macos-workspace-broker',
    async start() { started=await transition(brokerStateDir,'start',run,{helpersDir}); },
    async stop() { if(started) await transition(brokerStateDir,'stop',run,{serviceId:started.serviceId,helpersDir}); started=undefined; },
  };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === realpathSync(process.argv[1])) {
  if (process.argv.length !== 4 || process.argv[2] !== 'stop') {
    console.error('Usage: broker-lifecycle.mjs stop ABSOLUTE_STATE_DIR');
    process.exitCode = 1;
  } else {
    stopWorkspaceBroker(process.argv[3]).catch(error => {
      console.error(error.message);
      process.exitCode = 1;
    });
  }
}
