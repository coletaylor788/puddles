"""Pin Darwin directory entries before invoking the portable guest mutation protocol."""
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

def open_pinned(parents, root, rel, directory, create_parents=False, inspect_only=False, allow_link=False):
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
            # O_SYMLINK (Darwin sys/fcntl.h) opens the link itself.
            flags = os.O_RDONLY | os.O_NONBLOCK | (0x00200000 if allow_link else os.O_NOFOLLOW)
            leaf = os.open(basename, flags, dir_fd=fd)
        except FileNotFoundError:
            pass
        if leaf is not None:
            parents.callback(os.close, leaf)
            verify(leaf, os.path.join(expected, basename))
            info = os.fstat(leaf)
            if not (stat.S_ISDIR(info.st_mode) or
                    (allow_link and stat.S_ISLNK(info.st_mode)) or
                    (stat.S_ISREG(info.st_mode) and info.st_nlink == 1)):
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
            allow_link = op in ('remove', 'rename') or (op == 'resolve' and opts.get('action') == 'remove')
            frames.append(open_pinned(parents, root, relative, directory, create, op == 'resolve', allow_link))
        if op == 'resolve':
            return
        if op == 'mkdirp':
            os.fsync(frames[0][0])
            return
        arguments = {
            'write': ['0'], 'create': ['0'], 'copy': ['0'], 'rename': ['0'],
            'remove': ['1' if opts.get('recursive') else '0', '1' if opts.get('force') else '0'],
        }
        check = [op]
        for fd, expected, basename, leaf in frames:
            verify(fd, expected)
            if leaf is not None:
                verify(leaf, os.path.join(expected, basename))
            info = os.fstat(fd)
            # Darwin's stable file-ID reference resolves the held directory inode.
            # Holding its fd prevents inode reuse across the guest's own open.
            root = '/.vol/%d/%d' % (info.st_dev, info.st_ino)
            identity = os.stat(root)
            if (identity.st_dev, identity.st_ino) != (info.st_dev, info.st_ino):
                raise OSError(errno.ESTALE, 'Pinned directory identity changed')
            check.extend([root, '.', basename])
        sys.argv = ['fs-safe-guest', *check, *arguments[op]]
        # Delegate final publication, same-volume replacement, cross-volume
        # copy/remove, and partial failure handling to the original guest code.
        exec(compile(GUEST_PROGRAM, '<fs-safe-guest>', 'exec'), {'__name__': '__main__'})

run_operation()
