"""Own a workspace writer service and close its launchd generation before backup."""
import argparse
import contextlib
import fcntl
import json
import os
import pathlib
import re
import socket
import stat
import subprocess
import sys
import tempfile
import uuid

# -I -S excludes the working directory. Load only siblings of this installed entrypoint.
sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
import coalition
from broker_server import serve_connections

LEDGER = 'coalition-receipt.json'
OWNER = 'service-generation.json'
SOCKET = 'control.sock'


def validate_state(path):
    resolved = pathlib.Path(path).resolve(strict=True)
    metadata = resolved.stat()
    if (str(resolved) != path or path == '/' or not stat.S_ISDIR(metadata.st_mode)
            or metadata.st_uid != os.getuid() or metadata.st_mode & 0o077):
        raise ValueError('Expected a private canonical control directory')
    os.chdir(resolved)


def read_row(path):
    try:
        fd = os.open(path, os.O_RDONLY | os.O_NOFOLLOW)
    except FileNotFoundError:
        return None
    with os.fdopen(fd) as data:
        info = os.fstat(fd)
        if not stat.S_ISREG(info.st_mode) or info.st_uid != os.getuid() or info.st_mode & 0o077 or info.st_size > 8192:
            raise ValueError('Invalid native service receipt')
        return json.load(data)


def persist(row):
    with tempfile.NamedTemporaryFile(dir='.', mode='w', delete=False) as out:
        json.dump(row, out)
        out.flush()
        os.fsync(out.fileno())
    os.replace(out.name, LEDGER)
    fd = os.open('.', os.O_RDONLY)
    try:
        os.fsync(fd)
    finally:
        os.close(fd)


@contextlib.contextmanager
def lifecycle_lock(existing_only=False):
    flags = os.O_RDONLY if existing_only else (os.O_RDWR | os.O_CREAT)
    fd = os.open('coalition.lock', flags | os.O_NOFOLLOW, 0o600)
    try:
        fcntl.flock(fd, fcntl.LOCK_EX)
        yield
    finally:
        os.close(fd)


def launch(operation, target):
    return subprocess.run(['/bin/launchctl', operation, target], capture_output=True,
                          text=True, timeout=8, env={'PATH': '/usr/bin:/bin', 'LC_ALL': 'C'})


def loaded(target):
    result = launch('print', target)
    if result.returncode == 113 and 'Could not find service' in result.stderr:
        return None
    result.check_returncode()
    return result.stdout


def owner(args):
    row = read_row(OWNER)
    if not row or (row['stateDir'], row['label'], row['generation']) != (args.state_dir, args.label, args.generation):
        raise ValueError('Unrecognized service owner or generation')
    if row['domain'] not in ('gui/' + str(os.getuid()), 'user/' + str(os.getuid())):
        raise ValueError('Domain must belong to this user')
    return row


def verified_receipt(label):
    row = read_row(LEDGER)
    if row is not None:
        if (row['label'] != label or row['status'] not in ('active', 'stopped')
                or type(row['coalition']) is not int or row['coalition'] < 0
                or (row['status'] == 'active' and not row['coalition'])):
            raise ValueError('Invalid coalition receipt')
        uuid.UUID(row['generation'])
        uuid.UUID(row['boot'])
    return row


def serve(args):
    with lifecycle_lock():
        job = owner(args)
        pid = os.getpid()
        if job['status'] != 'starting' or os.getppid() != 1:
            raise RuntimeError('Broker needs a new, directly launchd-owned generation')
        status = loaded(job['domain'] + '/' + args.label)
        if not status or not re.search(r'^\s*pid = ' + str(pid) + r'\s*$', status, re.M):
            raise RuntimeError('Current process is not the selected launchd job')
        boot = coalition.boot_id()
        gateway = job['pid']
        gateway_version = coalition.version(gateway)
        start = subprocess.check_output(['/bin/ps', '-p', str(gateway), '-o', 'lstart='], text=True, timeout=3).strip()
        if (job['boot'].lower() != boot or start != job['start'] or gateway_version is None
                or coalition.version(gateway) != gateway_version):
            raise RuntimeError('Gateway ownership changed')
        group = coalition.resource_group(pid)
        if not group or group in (coalition.resource_group(gateway), coalition.resource_group(1)) or coalition.population(group) < 1:
            raise RuntimeError('No independent launchd resource coalition')
        previous = verified_receipt(args.label)
        if previous and (previous['status'] != 'stopped' or previous['generation'] == args.generation):
            raise RuntimeError('Prior broker generation has not retired')
        persist(dict(label=args.label, generation=args.generation, boot=boot, coalition=group, status='active'))
        with contextlib.suppress(FileNotFoundError):
            os.unlink(SOCKET)
        listener = socket.socket(socket.AF_UNIX)
        listener.bind(SOCKET)
        os.chmod(SOCKET, 0o600)
        listener.listen(64)
    with listener:
        serve_connections(listener, args.generation, gateway, gateway_version)
    # Includes descendants that moved into other POSIX sessions after Gateway loss.
    coalition.drain(group, keep_self=True)


def probe(args):
    with lifecycle_lock(), socket.socket(socket.AF_UNIX) as ctl:
        job = owner(args)
        row = verified_receipt(args.label)
        if (job['status'] not in ('starting', 'started') or not row or row['generation'] != args.generation
                or row['status'] != 'active' or row['boot'] != coalition.boot_id()):
            raise RuntimeError('No current native broker')
        ctl.settimeout(1)
        ctl.connect(SOCKET)
        ctl.sendall((json.dumps({'op': 'probe', 'generation': args.generation}) + '\n').encode())
        if ctl.makefile('rb').readline(128) != b'OK\n':
            raise RuntimeError('Broker is not accepting this generation')


def verify(args):
    with lifecycle_lock(existing_only=True):
        job = owner(args)
        row = verified_receipt(args.label)
        if (job['status'] != 'stopped' or not row or row['generation'] != args.generation
                or row['status'] != 'stopped' or loaded(job['domain'] + '/' + args.label) is not None):
            raise RuntimeError('No verified stopped service generation')
        if row['boot'] == coalition.boot_id() and row['coalition'] and coalition.population(row['coalition']):
            raise RuntimeError('Stopped service still has a live process')


def stop(args):
    with lifecycle_lock():
        job = owner(args)
        if job['domain'] != args.domain:
            raise ValueError('Stop domain differs from recorded service')
        row = verified_receipt(args.label)
        matches = row and row['generation'] == args.generation
        if not matches and (job['status'] != 'starting' or (row and row['status'] != 'stopped')):
            raise RuntimeError('Missing or conflicting coalition receipt. Writer retirement cannot be verified')
        target = args.domain + '/' + args.label
        registration = loaded(target)
        if registration is not None:
            if not re.search(r'^\s*' + re.escape(args.generation) + r'\s*$', registration, re.M):
                raise RuntimeError('Launchd label belongs to another generation')
            result = launch('bootout', target)
            if result.returncode and loaded(target) is not None:
                result.check_returncode()
        if loaded(target) is not None:
            raise RuntimeError('Broker still registered')
        boot = coalition.boot_id()
        group = row['coalition'] if matches and row['boot'] == boot else 0
        if group:
            coalition.drain(group)
        with contextlib.suppress(FileNotFoundError):
            os.unlink(SOCKET)
        persist(dict(label=args.label, generation=args.generation, boot=boot, coalition=group, status='stopped'))


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('op', choices=['serve', 'probe', 'stop', 'verify'])
    parser.add_argument('--state-dir', required=True)
    parser.add_argument('--label', required=True)
    parser.add_argument('--generation', required=True, type=lambda s: str(uuid.UUID(s)))
    parser.add_argument('--domain')
    args = parser.parse_args()
    if not re.fullmatch(r'[A-Za-z0-9._-]{1,180}', args.label):
        raise ValueError('Invalid service label')
    os.umask(0o077)
    validate_state(args.state_dir)
    {'serve': serve, 'probe': probe, 'stop': stop, 'verify': verify}[args.op](args)


if __name__ == '__main__':
    main()
