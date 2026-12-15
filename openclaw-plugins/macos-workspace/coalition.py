"""Darwin process incarnations and launchd resource-coalition accounting."""
import ctypes
import errno
import os
import signal
import subprocess
import time
import uuid

lib = ctypes.CDLL(None, use_errno=True)
u64 = ctypes.c_uint64


def boot_id():
    return str(uuid.UUID(subprocess.check_output(
        ['/usr/sbin/sysctl', '-n', 'kern.bootsessionuuid'], text=True, timeout=3).strip()))


def proc_info(pid, flavor, length):
    data = ctypes.create_string_buffer(length)
    result = lib.proc_pidinfo(pid, flavor, 0, data, length)
    if result == length:
        return data.raw
    error = ctypes.get_errno()
    if result == 0 and error in (errno.ESRCH, errno.ENOENT, errno.EPERM, errno.EACCES):
        return None
    raise OSError(error, 'Cannot verify process information')


def version(pid):
    # proc_uniqidentifierinfo.p_idversion from XNU bsd/sys/proc_info_private.h.
    data = proc_info(pid, 17, 56)
    return int.from_bytes(data[32:36], 'little') if data is not None else None


def resource_group(pid):
    data = proc_info(pid, 20, 40)
    return int.from_bytes(data[:8], 'little') if data is not None else None


def population(group):
    fields = (u64 * 256)()
    if lib.coalition_info_resource_usage(u64(group), fields, ctypes.sizeof(fields)):
        error = ctypes.get_errno()
        if error == errno.ESRCH:
            return 0
        raise OSError(error, 'Cannot verify coalition population')
    started, exited = fields[:2]
    if exited > started:
        raise RuntimeError('Invalid kernel coalition accounting')
    return started - exited


def members():
    size = lib.proc_listallpids(None, 0)
    if size <= 0:
        raise OSError(ctypes.get_errno(), 'Cannot enumerate process identifiers')
    while True:
        pids = (ctypes.c_int * (size + 128))()
        count = lib.proc_listallpids(pids, ctypes.sizeof(pids))
        if count <= 0:
            raise OSError(ctypes.get_errno(), 'Cannot enumerate process identifiers')
        if count < len(pids):
            return pids[:count]
        size *= 2


def signal_process(pid, incarnation, signum):
    # XNU checks val[5] (pid) and val[7] (pidversion) under a proc reference.
    token = (ctypes.c_uint32 * 8)(0, 0, 0, 0, 0, pid, 0, incarnation)
    if lib.proc_signal_with_audittoken(token, signum):
        error = ctypes.get_errno()
        if error != errno.ESRCH:
            raise OSError(error, 'Cannot signal an identified native process')


def drain(group, *, keep_self=False, timeout=12):
    own = os.getpid()
    if not group or (resource_group(own) == group) != keep_self:
        raise RuntimeError('Refusing to retire a coalition without an independent owner')
    deadline = time.monotonic() + timeout
    while population(group) > int(keep_self):
        for pid in members():
            if pid <= 1 or pid == own:
                continue
            incarnation = version(pid)
            if incarnation is None or resource_group(pid) != group or version(pid) != incarnation:
                continue
            signal_process(pid, incarnation, signal.SIGKILL)
        if time.monotonic() >= deadline:
            raise TimeoutError('Kernel still reports live native workspace writers')
        time.sleep(0.05)
