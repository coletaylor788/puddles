"""One-use, Gateway-authorized native child dispatch in the service coalition."""
import array
import contextlib
import fcntl
import json
import os
import pathlib
import re
import select
import socket
import stat
import subprocess
import threading
import time

import coalition
import job_control

PACKAGE = pathlib.Path(__file__).resolve().parent
LIMIT = 1024 * 1024


def message(conn):
    fds = []
    try:
        raw, extra, flags, _ = conn.recvmsg(8192, socket.CMSG_SPACE(12))
        for kind, name, data in extra:
            if kind == socket.SOL_SOCKET and name == socket.SCM_RIGHTS:
                items = array.array('i')
                items.frombytes(data)
                fds.extend(items)
        if flags & socket.MSG_CTRUNC:
            raise ValueError('Malformed attached descriptors')
        while not raw.endswith(b'\n'):
            chunk = conn.recv(65536)
            if not chunk or len(raw) + len(chunk) > LIMIT:
                raise ValueError('Invalid broker request')
            raw += chunk
        return json.loads(raw), fds
    except BaseException:
        for fd in fds:
            os.close(fd)
        raise


def close_fds(fds):
    for fd in fds:
        os.close(fd)


def child_command(spec):
    args = spec['argv']
    if not isinstance(args, list) or not args or not all(isinstance(arg, str) for arg in args):
        raise ValueError('Invalid sandbox command')
    if args[0] != '/usr/bin/sandbox-exec':
        helper = str(PACKAGE / 'pty.py')
        interpreter = '/Library/Developer/CommandLineTools/Library/Frameworks/Python3.framework/Versions/Current/bin/python3'
        if args[:6] != [os.path.realpath(interpreter), '-I', '-B', '-S', helper, '/usr/bin/sandbox-exec']:
            raise ValueError('Broker requires a sandboxed command')
    return args


def receive_approval(control):
    expected = b'GO\n'
    while expected:
        data = control.recv(len(expected))
        if not data or not expected.startswith(data):
            raise RuntimeError('Gateway declined native launch')
        expected = expected[len(data):]


def dispatch(control, relay, fds, spec, owner_current, group, token, sessions, lock, slot):
    child = None
    try:
        if len(fds) != 3 or not all(stat.S_ISFIFO(os.fstat(fd).st_mode) for fd in fds):
            raise ValueError('Guest descriptors must be anonymous pipes')
        for index, fd in enumerate(fds):
            expected = os.O_RDONLY if index == 0 else os.O_WRONLY
            if (fcntl.fcntl(fd, fcntl.F_GETFL) & os.O_ACCMODE) != expected:
                raise ValueError('Invalid guest pipe direction')
        args = child_command(spec)
        control.sendall(b'CHECK\n')
        try:
            receive_approval(control)
        except RuntimeError:
            return 125
        if not owner_current():
            raise RuntimeError('Gateway ownership ended')
        env = {**spec['env'], job_control.MARKER: job_control.marker(token)}
        with lock:
            if slot.get('cancelled'):
                return 125
            child = subprocess.Popen(args, cwd=spec['cwd'], env=env, close_fds=True,
                                     start_new_session=True, stdin=fds[0], stdout=fds[1], stderr=fds[2])
            slot['launched'] = True
            sessions[token] = child.pid
    finally:
        close_fds(fds)
    try:
        while child.poll() is None:
            readable, _, _ = select.select([control, relay], [], [], 0.1)
            if readable:
                job_control.signal_command(group, token, child.pid, terminate=True)
                break
    finally:
        if child.poll() is None:
            child.kill()
        code = child.wait()
        with lock:
            sessions.pop(token, None)
    return code if code >= 0 else 128 - code


def serve_connections(listener, generation, gateway, incarnation):
    pending = {}
    sessions = {}
    preparing = {}
    group = coalition.resource_group(os.getpid())
    lock = threading.Lock()
    accepting = threading.Event()
    accepting.set()

    def owner_current():
        return accepting.is_set() and coalition.version(gateway) == incarnation

    def connection(conn):
        fds = []
        attached = None
        confirmed = True
        slot = None
        token = None
        try:
            conn.settimeout(4)
            req, fds = message(conn)
            if req['generation'] != generation or not owner_current():
                raise RuntimeError('Stale native service')
            if req['op'] == 'probe':
                conn.sendall(b'OK\n')
                return
            token = req['token']
            if not isinstance(token, str) or not re.fullmatch('[a-f0-9]{64}', token):
                raise ValueError('Invalid native ticket')
            if req['op'] in ('interrupt', 'terminate'):
                if conn.getsockopt(0, 2) != gateway or fds:
                    raise ValueError('Only the current Gateway may signal a command')
                if req['op'] == 'interrupt':
                    conn.sendall(b'CHECK\n')
                    receive_approval(conn)
                with lock:
                    if req['op'] == 'terminate' and token in preparing:
                        preparing[token]['cancelled'] = True
                        unclaimed = pending.pop(token, None)
                        if unclaimed is not None:
                            # Revoking the ticket and waking its owner are atomic
                            # with attachment. A delayed relay can never launch it.
                            unclaimed['event'].set()
                    session = sessions.get(token)
                sent = job_control.signal_command(group, token, session, req['op'] == 'terminate')
                conn.sendall(b'SENT\n' if sent else b'EMPTY\n')
                return
            if req['op'] == 'attach':
                with lock:
                    slot = pending.pop(token, None)
                    if slot is None:
                        raise ValueError('Unknown native ticket')
                    slot['attached'] = conn.dup(), fds
                    fds = []
                    slot['event'].set()
                return
            # Darwin SOL_LOCAL=0, LOCAL_PEERPID=2. The random token only allows
            # attaching stdio. The kernel authenticates who supplied the command.
            if req['op'] != 'prepare' or conn.getsockopt(0, 2) != gateway or fds:
                raise ValueError('Only the current Gateway may prepare an execution')
            spec = req['spec']
            child_command(spec)
            with lock:
                if token in preparing:
                    raise ValueError('Duplicate native ticket')
                slot = {'event': threading.Event()}
                pending[token] = slot
                preparing[token] = slot
            conn.sendall(b'READY\n')
            deadline = time.monotonic() + 30
            try:
                while not slot['event'].wait(0.1):
                    if select.select([conn], [], [], 0)[0] or time.monotonic() >= deadline or not owner_current():
                        raise RuntimeError('Unclaimed or cancelled native execution')
            finally:
                with lock:
                    pending.pop(token, None)
                    attached = slot.get('attached')
            if attached is None and slot.get('cancelled'):
                return
            relay, pipes = attached
            confirmed = False
            code = dispatch(conn, relay, pipes, spec, owner_current, group, token, sessions, lock, slot)
            confirmed = True
            relay.sendall((str(code) + '\n').encode())
        except (KeyError, ValueError, RuntimeError, OSError, TypeError) as error:
            if slot is not None and not slot.get('launched'):
                confirmed = True
            response = ('ERROR ' + str(error).replace('\n', ' ')[:256] + '\n').encode()
            with contextlib.suppress(OSError):
                (attached[0] if attached else conn).sendall(response)
        finally:
            if attached:
                attached[0].close()
            close_fds(fds)
            if slot is not None and req['op'] == 'prepare':
                with lock:
                    preparing.pop(token, None)
                with contextlib.suppress(OSError):
                    conn.sendall(b'DONE\n' if confirmed else b'UNVERIFIED\n')
            conn.close()

    listener.settimeout(0.2)
    try:
        while owner_current():
            try:
                conn, _ = listener.accept()
            except socket.timeout:
                continue
            threading.Thread(target=connection, args=(conn,), daemon=True).start()
    finally:
        accepting.clear()
