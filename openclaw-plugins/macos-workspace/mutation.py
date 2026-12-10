"""Pin Darwin directory entries before invoking the portable guest mutation protocol."""
import ctypes
import errno
import fcntl
import json
import os
import stat
import sys
from contextlib import ExitStack

def descriptor_path(fd):
    return os.fsdecode(fcntl.fcntl(fd, fcntl.F_GETPATH, bytes(1024)).split(bytes(1), 1)[0])

def verify(fd, expected):
    if descriptor_path(fd) != expected:
        raise OSError(errno.EPERM, 'Path does not match the stored spelling', expected)

def open_pinned(parents, root, rel, directory, create_parents=False, inspect_only=False):
    flags = os.O_DIRECTORY | os.O_RDONLY | os.O_NOFOLLOW
    fd = os.open(root, flags)
    parents.callback(os.close, fd)
    expected = root
    parts = rel.split('/') if rel else []
    basename = parts[-1] if parts and not directory else None
    if basename is not None:
        parts.pop()
    for part in parts:
        verify(fd, expected)
        expected = os.path.join(expected, part)
        try:
            child = os.open(part, flags, dir_fd=fd)
        except FileNotFoundError:
            if inspect_only:
                return None
            if not create_parents:
                raise
            try:
                os.mkdir(part, 0o777, dir_fd=fd)
            except FileExistsError:
                pass
            child = os.open(part, flags, dir_fd=fd)
        parents.callback(os.close, child)
        fd = child
    verify(fd, expected)
    leaf = None
    if basename:
        try:
            leaf = os.open(basename, os.O_RDONLY | os.O_NONBLOCK | os.O_NOFOLLOW, dir_fd=fd)
        except FileNotFoundError:
            pass
        if leaf is not None:
            parents.callback(os.close, leaf)
            verify(leaf, os.path.join(expected, basename))
            info = os.fstat(leaf)
            if not stat.S_ISDIR(info.st_mode) and not (stat.S_ISREG(info.st_mode) and info.st_nlink == 1):
                raise OSError(errno.EPERM, 'Expected a regular file or directory')
    return fd, expected, basename, leaf

def run_operation():
    op = sys.argv[1]
    descriptors = json.loads(sys.argv[2])
    opts = json.loads(sys.argv[3])
    with ExitStack() as parents:
        frames = []
        for i, (root, relative) in enumerate(descriptors):
            directory = op == 'mkdirp' or (op == 'resolve' and opts.get('directory'))
            create = op == 'mkdirp' or (opts.get('mkdir') and i == len(descriptors) - 1)
            frames.append(open_pinned(parents, root, relative, directory, create, op == 'resolve'))
        if op == 'resolve':
            return
        if op == 'mkdirp':
            os.fsync(frames[0][0])
            return
        if op == 'rename':
            src, dst = frames
            if src[3] is None:
                raise FileNotFoundError(src[2])
            verify(src[0], src[1])
            verify(dst[0], dst[1])
            rename = ctypes.CDLL(None, use_errno=True).renameatx_np
            rename.argtypes = [ctypes.c_int, ctypes.c_char_p, ctypes.c_int, ctypes.c_char_p, ctypes.c_uint]
            if rename(src[0], os.fsencode(src[2]), dst[0], os.fsencode(dst[2]), 4) != 0:
                code = ctypes.get_errno()
                raise OSError(code, os.strerror(code))
            return
        dst = frames[-1]
        verify(dst[0], dst[1])
        os.fchdir(dst[0])
        if op == 'copy':
            leaf = frames[0][3]
            if leaf is None or not stat.S_ISREG(os.fstat(leaf).st_mode):
                raise OSError(errno.EINVAL, 'Expected a regular source file')
            os.dup2(leaf, 0)
            op = 'write'
        arguments = {
            'write': ['0'], 'create': ['0'],
            'remove': ['1' if opts.get('recursive') else '0', '1' if opts.get('force') else '0'],
        }
        check = [op, '.', '.', dst[2]] + arguments[op]
        verify(dst[0], dst[1])
        if dst[3] is not None:
            verify(dst[3], os.path.join(dst[1], dst[2]))
        sys.argv = ['fs-safe-guest', *check]
        # The guest receives an already-pinned cwd. It opens no mutable parent
        # path while it streams content or publishes the final directory entry.
        exec(compile(GUEST_PROGRAM, '<fs-safe-guest>', 'exec'), {'__name__': '__main__'})

run_operation()
