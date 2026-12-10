"""Move trusted supervisor stdio across the broker, giving guests only fresh pipes."""
import array
import json
import os
import socket
import sys
import threading

def pump(source, dest):
    try:
        while True:
            data = os.read(source, 65536)
            if not data:
                break
            while data:
                count = os.write(dest, data)
                data = data[count:]
    except (BrokenPipeError, OSError):
        pass
    finally:
        os.close(dest)

def main():
    directory, generation, token = sys.argv[1:]
    os.chdir(directory)
    with socket.socket(socket.AF_UNIX) as ctl:
        ctl.connect('control.sock')
        stdin, write_input = os.pipe()
        read_output, stdout = os.pipe()
        read_errors, stderr = os.pipe()
        req = {'op': 'attach', 'generation': generation, 'token': token}
        try:
            ctl.sendmsg([(json.dumps(req) + '\n').encode()],
                        [(socket.SOL_SOCKET, socket.SCM_RIGHTS, array.array('i', [stdin, stdout, stderr]))])
        finally:
            for fd in (stdin, stdout, stderr):
                os.close(fd)
        threads = [threading.Thread(target=pump, args=pair, daemon=True)
                   for pair in [(0, write_input), (read_output, os.dup(1)), (read_errors, os.dup(2))]]
        for thread in threads:
            thread.start()
        response = ctl.makefile('rb').readline(512).decode().strip()
        for thread in threads[1:]:
            thread.join()
        if not response.isdigit() or int(response) > 255:
            print(response or 'Broker disconnected before command exit', file=sys.stderr)
            return 125
        return int(response)

if __name__ == '__main__':
    sys.exit(main())
