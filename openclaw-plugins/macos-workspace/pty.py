"""Join OpenClaw's pipes to a private tty, then start the fixed sandbox launcher."""
import errno
import fcntl
import os
import pty
import select
import signal
import sys
import termios

# The broker has already made this helper the session leader. Acquire the tty
# here so the foreground shell and its supervisor share one identifiable session.
master, slave = pty.openpty()
fcntl.ioctl(slave, termios.TIOCSCTTY, 0)
pid = os.fork()
if pid == 0:
    for dest in (0, 1, 2):
        os.dup2(slave, dest)
    os.closerange(3, os.sysconf("SC_OPEN_MAX"))
    os.execv(sys.argv[1], sys.argv[1:])
os.close(slave)
signal.signal(signal.SIGHUP, signal.SIG_IGN)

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
        child, status = os.waitpid(pid, 0)
finally:
    os.close(master)
    if not child:
        try:
            os.kill(pid, signal.SIGKILL)
        except ProcessLookupError:
            pass
sys.exit(os.WEXITSTATUS(status) if os.WIFEXITED(status) else 128 + os.WTERMSIG(status))
