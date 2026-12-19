'use strict';

const fs = require('fs');
const path = require('path');
const { spawn, spawnSync } = require('child_process');
const { runSpark } = require('./spark');

const DEFAULT_TIMEOUT_MS = 15000;
const DEFAULT_MAX_OUTPUT_BYTES = 256 * 1024;

let cachedRunners = null;

function probe(command, args = ['--version']) {
  try {
    const result = spawnSync(command, args, { encoding: 'utf8', timeout: 5000 });
    if (result.error) return null;
    const text = `${result.stdout || ''}${result.stderr || ''}`.trim().split('\n')[0];
    return text || 'available';
  } catch {
    return null;
  }
}

/**
 * Detect which language runners are usable on this machine.
 * JavaScript always works (the server itself runs on Node). Python is
 * probed as python3, then python, then py. C# needs the .NET SDK.
 */
function detectRunners(force = false) {
  if (cachedRunners && !force) return cachedRunners;

  let python = null;
  for (const candidate of ['python3', 'python', 'py']) {
    const version = probe(candidate);
    if (version) {
      python = { available: true, command: candidate, version };
      break;
    }
  }
  if (!python) python = { available: false, command: null, version: null };

  const dotnetVersion = probe('dotnet');
  cachedRunners = {
    javascript: { available: true, command: process.execPath, version: process.version },
    python,
    csharp: {
      available: Boolean(dotnetVersion),
      command: dotnetVersion ? 'dotnet' : null,
      version: dotnetVersion,
    },
    spark: { available: true, command: 'built-in', version: 'Spark 2.0' },
  };
  return cachedRunners;
}

function spawnRunner(command, args, options) {
  const { cwd, timeoutMs, maxOutputBytes, env } = options;
  return new Promise((resolve) => {
    const started = Date.now();
    let stdout = '';
    let stderr = '';
    let stdoutBytes = 0;
    let stderrBytes = 0;
    let truncated = false;
    let timedOut = false;
    let settled = false;

    const child = spawn(command, args, {
      cwd,
      shell: false, // args are passed verbatim: no shell injection
      env: env || process.env,
      stdio: ['ignore', 'pipe', 'pipe'],
    });

    const timer = setTimeout(() => {
      timedOut = true;
      child.kill('SIGKILL');
    }, timeoutMs);

    const collect = (chunk, isStdout) => {
      const size = chunk.length;
      if (isStdout) {
        if (stdoutBytes >= maxOutputBytes) { truncated = true; return; }
        stdout += chunk.toString('utf8');
        stdoutBytes += size;
        if (stdoutBytes > maxOutputBytes) {
          stdout = stdout.slice(0, maxOutputBytes);
          truncated = true;
        }
      } else {
        if (stderrBytes >= maxOutputBytes) { truncated = true; return; }
        stderr += chunk.toString('utf8');
        stderrBytes += size;
        if (stderrBytes > maxOutputBytes) {
          stderr = stderr.slice(0, maxOutputBytes);
          truncated = true;
        }
      }
    };

    child.stdout.on('data', (chunk) => collect(chunk, true));
    child.stderr.on('data', (chunk) => collect(chunk, false));

    const finish = (result) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve({
        stdout,
        stderr,
        duration: Date.now() - started,
        timedOut,
        truncated,
        ...result,
      });
    };

    child.on('error', (err) => {
      finish({
        success: false,
        exitCode: -1,
        stderr: `${stderr}\n[Koder] Could not start runner "${command}": ${err.message}`,
      });
    });

    child.on('close', (code) => {
      if (timedOut) {
        finish({
          success: false,
          exitCode: -1,
          stderr: `${stderr}\n[Koder] Process execution timed out after ${Math.round(timeoutMs / 1000)} seconds.`,
        });
      } else {
        finish({ success: code === 0, exitCode: code === null ? -1 : code });
      }
    });
  });
}

/**
 * Run a workspace file with the runner matching its extension.
 * Always resolves with { success, stdout, stderr, exitCode, duration,
 * runner, timedOut, truncated } — it does not throw for user code errors.
 */
async function runFile(filePath, workspaceDir, options = {}) {
  const timeoutMs = options.timeoutMs || DEFAULT_TIMEOUT_MS;
  const maxOutputBytes = options.maxOutputBytes || DEFAULT_MAX_OUTPUT_BYTES;
  const ext = path.extname(filePath).toLowerCase();
  const runners = detectRunners();

  if (ext === '.spark') {
    const started = Date.now();
    try {
      const code = fs.readFileSync(filePath, 'utf8');
      const result = runSpark(code);
      return {
        success: true,
        stdout: result.output,
        stderr: '',
        exitCode: 0,
        duration: Date.now() - started,
        runner: 'spark',
        timedOut: false,
        truncated: false,
      };
    } catch (err) {
      return {
        success: false,
        stdout: '',
        stderr: err.message,
        exitCode: 1,
        duration: Date.now() - started,
        runner: 'spark',
        timedOut: false,
        truncated: false,
      };
    }
  }

  let command;
  let args;
  let runnerName;
  let env = process.env;

  if (ext === '.js' || ext === '.mjs' || ext === '.cjs') {
    command = process.execPath;
    args = [filePath];
    runnerName = 'javascript';
  } else if (ext === '.py') {
    runnerName = 'python';
    if (!runners.python.available) {
      return {
        success: false,
        stdout: '',
        stderr: '[Koder] Python runner unavailable: no python3, python or py interpreter found on PATH. Install Python 3 to run .py files.',
        exitCode: -1,
        duration: 0,
        runner: runnerName,
        timedOut: false,
        truncated: false,
      };
    }
    command = runners.python.command;
    args = [filePath];
    env = { ...process.env, PYTHONUNBUFFERED: '1' };
  } else if (ext === '.cs') {
    runnerName = 'csharp';
    if (!runners.csharp.available) {
      return {
        success: false,
        stdout: '',
        stderr: '[Koder] C# runner unavailable: the .NET SDK (dotnet) was not found on PATH. Install it from https://dotnet.microsoft.com/ to run .cs files.',
        exitCode: -1,
        duration: 0,
        runner: runnerName,
        timedOut: false,
        truncated: false,
      };
    }
    const projectFile = path.join(workspaceDir, 'KoderWorkspace.csproj');
    if (!fs.existsSync(projectFile)) {
      return {
        success: false,
        stdout: '',
        stderr: '[Koder] C# runner unavailable: workspace/KoderWorkspace.csproj is missing.',
        exitCode: -1,
        duration: 0,
        runner: runnerName,
        timedOut: false,
        truncated: false,
      };
    }
    command = 'dotnet';
    args = ['run', '--project', projectFile];
  } else {
    return {
      success: false,
      stdout: '',
      stderr: `[Koder] Unsupported file type "${ext || '(none)'}". Run a .js, .py, .cs or .spark file.`,
      exitCode: -1,
      duration: 0,
      runner: null,
      timedOut: false,
      truncated: false,
    };
  }

  const result = await spawnRunner(command, args, {
    cwd: workspaceDir,
    timeoutMs,
    maxOutputBytes,
    env,
  });
  if (result.truncated) {
    result.stderr += `\n[Koder] Output truncated at ${Math.round(maxOutputBytes / 1024)} KB.`;
  }
  return { ...result, runner: runnerName };
}

module.exports = {
  detectRunners,
  runFile,
  DEFAULT_TIMEOUT_MS,
  DEFAULT_MAX_OUTPUT_BYTES,
};
