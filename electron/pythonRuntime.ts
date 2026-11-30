import { execFile } from 'child_process';
import { createHash } from 'crypto';
import fs from 'fs/promises';
import path from 'path';
import { promisify } from 'util';

const run = promisify(execFile);
const release = '20251014';
const version = '3.11.14';
const builds: Record<string, [string, string]> = {
  'win32-x64': ['x86_64-pc-windows-msvc', 'c2a7b0bb86eb9f1cc094a01bdabef7ddc77f89f8e45161fa7819f2b4a7ba7bc1'],
  'darwin-x64': ['x86_64-apple-darwin', 'a1eb602d2bbbfdbba005c54334b33779de8e0f2225f1d5e03c7a1e3e95cb822e'],
  'darwin-arm64': ['aarch64-apple-darwin', 'cd54cc868a9b1056fbd4654509431f402f0365329618e2583b60c82f73da4e56']
};

export async function probePython(bin: string, args: string[] = []): Promise<string | null> {
  try {
    const code = 'import sys, venv, ensurepip; print(sys.executable if (3, 10) <= sys.version_info[:2] < (4, 0) else "")';
    const { stdout } = await run(bin, [...args, '-I', '-c', code], { timeout: 5000, windowsHide: true });
    const executable = stdout.trim();
    return path.isAbsolute(executable) ? executable : null;
  } catch {
    return null;
  }
}

export async function installPython(parent: string, log: (msg: string) => void): Promise<string> {
  const build = builds[`${process.platform}-${process.arch}`];
  if (!build) throw new Error('이 플랫폼에서는 Python 3.10 이상을 직접 설치해 주세요.');
  const [target, checksum] = build;
  const dest = path.join(parent, `cpython-${version}-${target}`);
  const executable = process.platform === 'win32' ? 'python.exe' : 'bin/python3';
  const installed = path.join(dest, executable);
  if (await probePython(installed)) return installed;

  await fs.mkdir(parent, { recursive: true });
  const temp = await fs.mkdtemp(path.join(parent, '.python-'));
  try {
    log(`앱 전용 Python ${version} 다운로드 중...`);
    const name = `cpython-${version}+${release}-${target}-install_only_stripped.tar.gz`;
    const response = await fetch(`https://github.com/astral-sh/python-build-standalone/releases/download/${release}/${encodeURIComponent(name)}`, {
      signal: AbortSignal.timeout(300000)
    });
    if (!response.ok) throw new Error(`Python 다운로드 실패 (HTTP ${response.status})`);
    const data = Buffer.from(await response.arrayBuffer());
    if (createHash('sha256').update(data).digest('hex') !== checksum) {
      throw new Error('Python 다운로드 파일의 무결성 검사에 실패했습니다. 다시 시도해 주세요.');
    }
    log('Python 압축 해제 중...');
    const archive = path.join(temp, 'python.tar.gz');
    await fs.writeFile(archive, data);
    await run('tar', ['-xzf', archive, '-C', temp], { timeout: 120000, windowsHide: true });
    const unpacked = path.join(temp, 'python');
    if (!await probePython(path.join(unpacked, executable))) throw new Error('다운로드한 Python을 실행할 수 없습니다.');
    try {
      await fs.rename(unpacked, dest);
    } catch (error) {
      if (!await probePython(installed)) throw error;
    }
    return installed;
  } finally {
    await fs.rm(temp, { recursive: true, force: true });
  }
}
