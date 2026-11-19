import { execFile } from 'node:child_process';
import { join } from 'node:path';

// Only the PID of our own dedicated child/group is passed by the caller.
export async function terminateJuryTree(pid: number) {
  if (!Number.isInteger(pid) || pid <= 0) throw new Error('INVALID_CHILD_PID');
  if (process.platform === 'win32') {
    await new Promise<void>((resolve, reject) => {
      execFile(
        join(
          process.env.SystemRoot ?? 'C:\\Windows',
          'System32',
          'taskkill.exe',
        ),
        ['/PID', String(pid), '/T', '/F'],
        { windowsHide: true, timeout: 5000 },
        (error) => {
          if (!error) return resolve();
          // A normal exit can race with cleanup. Never target other PIDs.
          try {
            process.kill(pid, 0);
            reject(new Error('CHILD_TERMINATION_FAILED'));
          } catch (probe) {
            if (
              probe instanceof Error &&
              'code' in probe &&
              probe.code === 'ESRCH'
            )
              resolve();
            else reject(new Error('CHILD_TERMINATION_FAILED'));
          }
        },
      );
    });
  } else {
    try {
      process.kill(-pid, 'SIGKILL');
    } catch (error) {
      if (!(
        error instanceof Error &&
        'code' in error &&
        error.code === 'ESRCH'
      ))
        throw error;
    }
  }
}
