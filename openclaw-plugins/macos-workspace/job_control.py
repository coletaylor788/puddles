"""Signal one admitted shell and its tagged descendants within our verified coalition."""
import ctypes
import errno
import hashlib
import hmac
import os
import signal
import time

import coalition

KEY = os.urandom(32)
MARKER = 'PUDDLES_NATIVE_EXEC_ID'
ARG_MAX = os.sysconf('SC_ARG_MAX')


def marker(token):
    return hmac.new(KEY, token.encode('ascii'), hashlib.sha256).hexdigest()


def tagged(pid, expected):
    # KERN_PROCARGS2 begins with argc, the executable path and alignment zeros,
    # followed by argv[argc], environment entries, and a terminating empty entry.
    mib = (ctypes.c_int * 3)(1, 49, pid)
    size = ctypes.c_size_t(ARG_MAX)
    buf = ctypes.create_string_buffer(size.value)
    if coalition.lib.sysctl(mib, 3, buf, ctypes.byref(size), None, 0):
        error = ctypes.get_errno()
        if error in (errno.ESRCH, errno.EINVAL, errno.ENOENT):
            return False
        raise OSError(error, 'Cannot inspect command ownership')
    data = buf.raw[:size.value]
    argc = int.from_bytes(data[:4], 'little')
    skip = data.find(b'\x00', 4)
    if skip == -1:
        return False
    entries = data[skip:].lstrip(b'\x00').split(b'\x00')
    for entry in entries[argc:]:
        if not entry:
            break
        if entry == expected:
            return True
    return False


def command_members(group, token, session):
    expected = (MARKER + '=' + marker(token)).encode()
    for pid in coalition.members():
        if pid <= 1 or pid == os.getpid() or coalition.resource_group(pid) != group:
            continue
        version = coalition.version(pid)
        if version is None or coalition.resource_group(pid) != group:
            continue
        try:
            in_session = session is not None and os.getsid(pid) == session
        except ProcessLookupError:
            continue
        if in_session or tagged(pid, expected):
            # A zombie has already stopped writing. Its parent owns waitpid().
            info = coalition.proc_info(pid, 13, 64)
            if info is not None and int.from_bytes(info[12:16], 'little') != 5 and coalition.version(pid) == version:
                yield pid, version


def signal_command(group, token, session, terminate):
    sent = False
    deadline = time.monotonic() + 3
    previous_empty = False
    while True:
        targets = list(command_members(group, token, session))
        if not targets and (previous_empty or not terminate):
            return sent
        previous_empty = not targets
        for pid, version in targets:
            coalition.signal_process(pid, version, signal.SIGKILL if terminate else signal.SIGINT)
            sent = True
        if not terminate:
            return sent
        if time.monotonic() >= deadline:
            raise TimeoutError('Command termination could not be verified')
        time.sleep(0.04)
