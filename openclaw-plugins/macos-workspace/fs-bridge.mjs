import { readFileSync } from 'node:fs';
import { relative } from 'node:path';
import {
  GUEST_FILESYSTEM_PYTHON, GUEST_FILESYSTEM_CREATE_EXISTS_EXIT_CODE,
  GUEST_FILESYSTEM_READ_NOT_FOUND_EXIT_CODE,
} from '@openclaw/fs-safe/guest';

const pinnedMutation = 'GUEST_PROGRAM = ' + JSON.stringify(GUEST_FILESYSTEM_PYTHON) + '\n' +
  readFileSync(new URL('./mutation.py', import.meta.url), 'utf8');
const script = 'exec "$@"';
// Python's dir_fd opens work on both APFS and case-sensitive volumes. The
// kernel profile still applies if a path changes while the child is running.
const readProgram = `
import errno, fcntl, json, os, stat, sys
action, root, rel, expected, limit = sys.argv[1:]
def opened_path(fd):
    return os.fsdecode(fcntl.fcntl(fd, fcntl.F_GETPATH, bytes(1024)).split(bytes(1), 1)[0])
flags = os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW
try:
    fd = os.open(root, flags)
    try:
        parts = [part for part in rel.split('/') if part]
        for index, part in enumerate(parts):
            last = index == len(parts) - 1
            if last:
                mode = os.stat(part, dir_fd=fd, follow_symlinks=False).st_mode
                if not stat.S_ISDIR(mode) and not stat.S_ISREG(mode):
                    raise OSError(errno.EPERM, 'Expected a regular file or directory')
            child = os.open(part, (os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK) if last else flags, dir_fd=fd)
            os.close(fd)
            fd = child
        actual = opened_path(fd)
        # Bind the bytes and provenance to the same opened descriptor. An APFS
        # comparison alias must go through its stored spelling before admission.
        if actual != expected:
            raise OSError(errno.EPERM, 'Path does not match the stored spelling')
        info = os.fstat(fd)
        if stat.S_ISREG(info.st_mode) and info.st_nlink != 1:
            raise OSError(errno.EPERM, 'Expected a singly-linked regular file')
        if action == 'readdir':
            if not stat.S_ISDIR(info.st_mode):
                raise OSError(errno.ENOTDIR, 'Expected a directory')
            with os.scandir(fd) as entries:
                print(json.dumps([{'name': item.name, 'isDirectory': item.is_dir(follow_symlinks=False),
                                   'isFile': item.is_file(follow_symlinks=False)} for item in entries]))
        elif action == 'stat':
            print(json.dumps({'type': 'directory' if stat.S_ISDIR(info.st_mode) else 'file',
                              'size': info.st_size, 'mtimeMs': info.st_mtime_ns / 1000000}))
        else:
            if not stat.S_ISREG(info.st_mode):
                raise OSError(errno.EPERM, 'Expected a regular file')
            remaining = int(limit)
            if info.st_size > remaining:
                raise OSError(errno.EFBIG, 'File exceeds the read limit')
            sys.stdout.buffer.write(os.fsencode(actual) + bytes(1))
            while True:
                data = os.read(fd, min(65536, remaining + 1))
                if not data:
                    break
                remaining -= len(data)
                if remaining < 0:
                    raise OSError(errno.EFBIG, 'File exceeds the read limit')
                sys.stdout.buffer.write(data)
    finally:
        os.close(fd)
except FileNotFoundError:
    sys.exit(2)
`;

export function createFsBridge(policy, interpreter, run) {
  function target(p) {
    const t = policy.fileTarget(p.filePath, p.cwd);
    if (p.expectedPolicyPath !== undefined && p.expectedPolicyPath !== t.host) throw new Error('File read policy path changed');
    if (p.pinnedPath !== undefined && p.pinnedPath !== t.host) throw new Error('File mutation target changed');
    return t;
  }
  function writable(t, subtree = false) {
    if (t.mount.readOnly || !t.withinMount || (subtree && policy.mounts.some(m => m.path.startsWith(t.host + '/')))) {
      throw new Error('Cannot modify the mounted directory or a read-only resource');
    }
    return t;
  }
  const mutation = (p, op, targets, extra = {}) => run({
    script, args: [interpreter, '-I', '-B', '-c', pinnedMutation, op,
      JSON.stringify(targets.map(t => [t.mount.path, t.withinMount])),
      JSON.stringify({ mkdir: p.mkdir !== false, recursive: p.recursive, force: p.force !== false, action: p.action, directory: p.action === 'mkdir' })],
    filesystemMutation: op !== 'resolve', signal: p.signal, ...extra,
  });
  async function write(p, exclusive) {
    const t = writable(target(p));
    const input = Buffer.isBuffer(p.data) ? p.data : Buffer.from(p.data, p.encoding ?? 'utf8');
    const result = await mutation(p, exclusive ? 'create' : 'write', [t], { stdin: input, allowFailure: exclusive });
    if (exclusive && result.code === GUEST_FILESYSTEM_CREATE_EXISTS_EXIT_CODE) return 'exists';
    if (result.code !== 0) throw new Error('Sandbox write failed: ' + result.stderr.toString().trim());
    if (exclusive) return 'created';
  }
  async function read(p) {
    const t = target(p);
    if (p.maxBytes !== undefined && (!Number.isSafeInteger(p.maxBytes) || p.maxBytes < 0)) throw new Error('Invalid read byte limit');
    const result = await inspect(p, t, 'read');
    if (result === null) throw Object.assign(new Error('File not found'), { code: 'ENOENT' });
    const separator = result.indexOf(0);
    if (separator <= 0) throw new Error('Missing opened file provenance');
    const canonicalPath = result.subarray(0, separator).toString('utf8');
    return {
      data: result.subarray(separator + 1), canonicalPath,
      ...(canonicalPath.startsWith(policy.workspace + '/') ? { workspaceRelativePath: relative(policy.workspace, canonicalPath) } : {}),
    };
  }
  async function inspect(p, t, action) {
    const limit = p.maxBytes ?? 100 * 1024 * 1024;
    const result = await run({
      script, args: [interpreter, '-I', '-B', '-c', readProgram, action, t.mount.path, t.withinMount, t.host, String(limit)],
      allowFailure: true, signal: p.signal,
    });
    if (result.code === GUEST_FILESYSTEM_READ_NOT_FOUND_EXIT_CODE) return null;
    if (result.code !== 0) throw new Error('Sandbox file inspection failed: ' + result.stderr.toString().trim());
    return result.stdout;
  }
  return {
    pathMappings: policy.mounts.flatMap(m => [...new Set([m.path, m.alias])].map(containerRoot => ({ hostRoot: m.path, containerRoot }))),
    resolvePath(p) {
      const t = target(p);
      return { hostPath: t.host, containerPath: t.host, relativePath: t.host.startsWith(policy.workspace + '/') ? relative(policy.workspace, t.host) : t.host };
    },
    resolveReadPolicyPath: p => target(p).host,
    async resolvePinnedMutationTarget(p) {
      const t = writable(target(p));
      await mutation(p, 'resolve', [t]);
      return { policyPath: t.host, pinnedPath: t.host };
    },
    readFileWithSource: read,
    readFile: async p => (await read(p)).data,
    writeFile: p => write(p, false),
    createFileExclusive: p => write(p, true),
    async readDirectory(p) {
      const t = target(p);
      const result = await inspect(p, t, 'readdir');
      if (result === null) throw Object.assign(new Error('Directory not found'), { code: 'ENOENT' });
      return JSON.parse(result);
    },
    async mkdirp(p) {
      const t = target(p);
      if (!t.withinMount) return;
      writable(t);
      await mutation(p, 'mkdirp', [t]);
    },
    async remove(p) {
      const t = writable(target(p), true);
      await mutation({ ...p, mkdir: false }, 'remove', [t]);
    },
    async rename(p) {
      const from = writable(target({ filePath: p.from, cwd: p.cwd }), true);
      const to = writable(target({ filePath: p.to, cwd: p.cwd }), true);
      await mutation(p, 'rename', [from, to]);
    },
    async copyFile(p) {
      const from = target({ filePath: p.sourcePath, cwd: p.cwd });
      const to = writable(target({ ...p, filePath: p.destinationPath }));
      await mutation(p, 'copy', [from, to]);
    },
    async stat(p) {
      const t = target(p);
      const result = await inspect(p, t, 'stat');
      return result === null ? null : JSON.parse(result);
    },
  };
}
