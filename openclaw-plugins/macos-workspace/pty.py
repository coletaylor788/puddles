"""Join OpenClaw's pipes to a private tty, then start the fixed sandbox launcher."""
import errno
import os
import pty
import select
import signal
import sys

pid, master = pty.fork()
if pid == 0:
    os.closerange(3, os.sysconf("SC_OPEN_MAX"))
    os.execv(sys.argv[1], sys.argv[1:])

def stop_group(signum):
    try:
        os.killpg(pid, signum)
    except ProcessLookupError:
        pass

def stop(signum, frame):
    stop_group(signal.SIGKILL)
    raise SystemExit(128 + signum)

for signum in (signal.SIGTERM, signal.SIGHUP, signal.SIGINT):
    signal.signal(signum, stop)

sources = [master, 0]
child = 0
try:
    while master in sources:
        available, _, _ = select.select(sources, [], [], 0.1)
        if master in available:
            try:
                data = os.read(master, 16384)
            except OSError as error:
                if error.errno != errno.EIO:
                    raise
                data = b""
            if data:
                sys.stdout.buffer.write(data)
                sys.stdout.buffer.flush()
            else:
                break
        if 0 in available:
            data = os.read(0, 16384)
            if not data:
                sources.remove(0)
                data = b"\x04"
            while data:
                data = data[os.write(master, data):]
        if not available:
            child, status = os.waitpid(pid, os.WNOHANG)
            if child:
                break
    if not child:
        _, status = os.waitpid(pid, 0)
finally:
    os.close(master)
    stop_group(signal.SIGKILL)
sys.exit(os.WEXITSTATUS(status) if os.WIFEXITED(status) else 128 + os.WTERMSIG(status))
