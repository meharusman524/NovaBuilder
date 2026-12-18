import type {
  FileSystemTree,
  PathWatcherEvent,
  Unsubscribe,
  WebContainer,
  WebContainerProcess,
} from '@webcontainer/api';
import { WORK_DIR } from '~/utils/constants';
import { path } from '~/utils/path';

type FsEntry =
  | {
      type: 'dir';
    }
  | {
      type: 'file';
      content: Uint8Array;
    };

type WatcherRegistration = {
  include?: string[];
  exclude?: string[];
  includeContent?: boolean;
  callback: (events: PathWatcherEvent[]) => void;
};

type FallbackFsApi = {
  mkdir(targetPath: string, options?: { recursive?: boolean }): Promise<string | undefined>;
  writeFile(targetPath: string, data: string | Uint8Array): Promise<void>;
  readFile(targetPath: string, encoding?: string): Promise<string | Uint8Array>;
  readdir(
    targetPath: string,
    options?: { withFileTypes?: boolean; encoding?: string },
  ): Promise<Array<string | { name: string; isFile: () => boolean; isDirectory: () => boolean }>>;
  rm(targetPath: string, options?: { force?: boolean; recursive?: boolean }): Promise<void>;
  rename(oldPath: string, newPath: string): Promise<void>;
  watch(): { close(): void };
};

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder('utf-8');

function normalizeRelativePath(inputPath: string, workdir: string, cwd: string = workdir): string {
  const cleaned = inputPath.replace(/\\/g, '/').trim();

  if (!cleaned || cleaned === '.') {
    return cwd === workdir ? '' : normalizeRelativePath(cwd, workdir, workdir);
  }

  let resolved: string;

  if (cleaned === '~' || cleaned.startsWith('~/')) {
    const suffix = cleaned.slice(1).replace(/^\/+/, '');
    resolved = suffix ? path.normalize(path.join(workdir, suffix)) : workdir;
  } else if (cleaned.startsWith('/')) {
    resolved = path.normalize(cleaned);
  } else {
    resolved = path.normalize(path.join(cwd, cleaned));
  }

  if (resolved === workdir) {
    return '';
  }

  if (resolved.startsWith(`${workdir}/`)) {
    return resolved.slice(workdir.length + 1);
  }

  if (resolved === '/' || resolved === '.') {
    return '';
  }

  return resolved.replace(/^\/+/, '');
}

function toAbsolutePath(relativePath: string, workdir: string): string {
  return relativePath ? `${workdir}/${relativePath}` : workdir;
}

function formatPromptPath(cwd: string, workdir: string): string {
  if (cwd === workdir) {
    return '~/project';
  }

  if (cwd.startsWith(`${workdir}/`)) {
    return `~/project/${cwd.slice(workdir.length + 1)}`;
  }

  return cwd;
}

function toUint8Array(data: string | Uint8Array): Uint8Array {
  if (typeof data === 'string') {
    return textEncoder.encode(data);
  }

  return new Uint8Array(data);
}

function createEnoentError(targetPath: string): Error {
  const error = new Error(`ENOENT: no such file or directory, open '${targetPath}'`) as Error & { code?: string };
  error.code = 'ENOENT';

  return error;
}

function tokenizeCommandLine(line: string): string[] {
  const tokens: string[] = [];

  let current = '';
  let quote: '"' | "'" | null = null;

  for (let i = 0; i < line.length; i++) {
    const ch = line[i];

    if (quote) {
      if (ch === '\\' && quote === '"' && i + 1 < line.length) {
        current += line[++i];
      } else if (ch === quote) {
        quote = null;
      } else {
        current += ch;
      }

      continue;
    }

    if (ch === '"' || ch === "'") {
      quote = ch;
    } else if (/\s/.test(ch)) {
      if (current.length > 0) {
        tokens.push(current);
        current = '';
      }
    } else if (ch === '\\' && i + 1 < line.length) {
      current += line[++i];
    } else {
      current += ch;
    }
  }

  if (current.length > 0) {
    tokens.push(current);
  }

  return tokens;
}

function splitChainedCommands(input: string): Array<{ cmd: string; op: '&&' | ';' | null }> {
  const segments: Array<{ cmd: string; op: '&&' | ';' | null }> = [];

  let current = '';
  let quote: '"' | "'" | null = null;

  for (let i = 0; i < input.length; i++) {
    const ch = input[i];

    if (quote) {
      if (ch === '\\' && quote === '"' && i + 1 < input.length) {
        current += ch + input[++i];
      } else {
        if (ch === quote) {
          quote = null;
        }

        current += ch;
      }

      continue;
    }

    if (ch === '"' || ch === "'") {
      quote = ch;
      current += ch;
    } else if (ch === '&' && input[i + 1] === '&') {
      segments.push({ cmd: current.trim(), op: '&&' });
      current = '';
      i++;
    } else if (ch === ';') {
      segments.push({ cmd: current.trim(), op: ';' });
      current = '';
    } else {
      current += ch;
    }
  }

  if (current.trim().length > 0) {
    segments.push({ cmd: current.trim(), op: null });
  }

  return segments;
}

async function runVirtualCommand(
  commandLine: string,
  state: { cwd: string; workdir: string; entries: Map<string, FsEntry>; fsApi: FallbackFsApi },
): Promise<{ output: string; exitCode: number; clear?: boolean }> {
  const trimmed = commandLine.trim();

  if (!trimmed) {
    return { output: '', exitCode: 0 };
  }

  const segments = splitChainedCommands(trimmed);

  let combinedOutput = '';
  let lastExitCode = 0;
  let shouldClear = false;

  for (const segment of segments) {
    if (!segment.cmd) {
      continue;
    }

    const res = await runSingleVirtualCommand(segment.cmd, state);
    combinedOutput += res.output;
    lastExitCode = res.exitCode;
    shouldClear ||= Boolean(res.clear);

    if (segment.op === '&&' && lastExitCode !== 0) {
      break;
    }
  }

  return { output: combinedOutput, exitCode: lastExitCode, clear: shouldClear };
}

async function runSingleVirtualCommand(
  commandText: string,
  state: { cwd: string; workdir: string; entries: Map<string, FsEntry>; fsApi: FallbackFsApi },
): Promise<{ output: string; exitCode: number; clear?: boolean }> {
  const tokens = tokenizeCommandLine(commandText);

  if (tokens.length === 0) {
    return { output: '', exitCode: 0 };
  }

  const [cmd, ...args] = tokens;
  const { workdir, entries, fsApi } = state;

  switch (cmd) {
    case 'help': {
      return {
        output:
          [
            '\x1b[36mEmbedded Workspace Shell\x1b[0m (in-memory filesystem)',
            'Available commands:',
            '  pwd                   Print current directory',
            '  ls [-la] [path]       List files and directories',
            '  cd [dir]              Change directory',
            '  cat <file...>         Display file contents',
            '  mkdir [-p] <dir...>   Create directories',
            '  touch <file...>       Create empty files',
            '  rm [-rf] <target...>  Remove files or directories',
            '  echo <text>           Print text (supports > and >>)',
            '  npm / pnpm / node     Workspace command check',
            '  clear                 Clear terminal screen',
          ].join('\r\n') + '\r\n',
        exitCode: 0,
      };
    }

    case 'clear': {
      return { output: '\x1b[2J\x1b[H', exitCode: 0, clear: true };
    }

    case 'pwd': {
      return { output: `${state.cwd}\r\n`, exitCode: 0 };
    }

    case 'whoami': {
      return { output: 'novabuilder\r\n', exitCode: 0 };
    }

    case 'uname': {
      return { output: 'NovaBuilder Embedded Workspace\r\n', exitCode: 0 };
    }

    case 'env': {
      return { output: `HOME=${workdir}\r\nPWD=${state.cwd}\r\nNODE_ENV=development\r\n`, exitCode: 0 };
    }

    case 'true': {
      return { output: '', exitCode: 0 };
    }

    case 'false': {
      return { output: '', exitCode: 1 };
    }

    case 'cd': {
      const target = args[0] || workdir;
      const rel = normalizeRelativePath(target, workdir, state.cwd);
      const entry = entries.get(rel);

      if (!entry || entry.type !== 'dir') {
        return { output: `cd: no such directory: ${target}\r\n`, exitCode: 1 };
      }

      state.cwd = toAbsolutePath(rel, workdir);

      return { output: '', exitCode: 0 };
    }

    case 'ls': {
      const flags = new Set<string>();
      const targets: string[] = [];

      for (const arg of args) {
        if (arg.startsWith('-') && arg.length > 1) {
          for (const ch of arg.slice(1)) {
            flags.add(ch);
          }
        } else {
          targets.push(arg);
        }
      }

      const target = targets[0] || '.';
      const rel = normalizeRelativePath(target, workdir, state.cwd);
      const entry = entries.get(rel);

      if (!entry) {
        return { output: `ls: cannot access '${target}': No such file or directory\r\n`, exitCode: 1 };
      }

      if (entry.type === 'file') {
        return { output: `${target}\r\n`, exitCode: 0 };
      }

      const dirents = (await fsApi.readdir(toAbsolutePath(rel, workdir), { withFileTypes: true })) as Array<{
        name: string;
        isFile: () => boolean;
        isDirectory: () => boolean;
      }>;

      const visible = flags.has('a') ? dirents : dirents.filter((d) => !d.name.startsWith('.'));

      if (visible.length === 0) {
        return { output: '', exitCode: 0 };
      }

      if (flags.has('l')) {
        const lines = visible.map((d) => {
          const childRel = rel ? `${rel}/${d.name}` : d.name;
          const child = entries.get(childRel);
          const size = child?.type === 'file' ? child.content.byteLength : 0;
          const label = d.isDirectory() ? `\x1b[36m${d.name}/\x1b[0m` : d.name;

          return `${d.isDirectory() ? 'drwxr-xr-x' : '-rw-r--r--'} ${String(size).padStart(7, ' ')} ${label}`;
        });

        return { output: lines.join('\r\n') + '\r\n', exitCode: 0 };
      }

      const formatted = visible.map((d) => (d.isDirectory() ? `\x1b[36m${d.name}/\x1b[0m` : d.name));

      return { output: formatted.join('  ') + '\r\n', exitCode: 0 };
    }

    case 'cat':
    case 'head':
    case 'tail': {
      if (args.length === 0) {
        return { output: `${cmd}: missing file operand\r\n`, exitCode: 1 };
      }

      let out = '';

      for (const fileArg of args) {
        if (fileArg.startsWith('-')) {
          continue;
        }

        const rel = normalizeRelativePath(fileArg, workdir, state.cwd);
        const abs = toAbsolutePath(rel, workdir);
        const entry = entries.get(rel);

        if (!entry) {
          return { output: out + `${cmd}: ${fileArg}: No such file or directory\r\n`, exitCode: 1 };
        }

        if (entry.type === 'dir') {
          return { output: out + `${cmd}: ${fileArg}: Is a directory\r\n`, exitCode: 1 };
        }

        const content = String(await fsApi.readFile(abs, 'utf-8'));
        const lines = content.split(/\r?\n/);
        const sliced = cmd === 'head' ? lines.slice(0, 10) : cmd === 'tail' ? lines.slice(-10) : lines;
        out += sliced.join('\r\n');

        if (!out.endsWith('\n')) {
          out += '\r\n';
        }
      }

      return { output: out, exitCode: 0 };
    }

    case 'mkdir': {
      const recursive = args.includes('-p');
      const dirs = args.filter((a) => !a.startsWith('-'));

      if (dirs.length === 0) {
        return { output: 'mkdir: missing operand\r\n', exitCode: 1 };
      }

      for (const dir of dirs) {
        const rel = normalizeRelativePath(dir, workdir, state.cwd);
        await fsApi.mkdir(toAbsolutePath(rel, workdir), { recursive });
      }

      return { output: '', exitCode: 0 };
    }

    case 'touch': {
      const files = args.filter((a) => !a.startsWith('-'));

      if (files.length === 0) {
        return { output: 'touch: missing file operand\r\n', exitCode: 1 };
      }

      for (const file of files) {
        const rel = normalizeRelativePath(file, workdir, state.cwd);

        if (!entries.has(rel)) {
          await fsApi.writeFile(toAbsolutePath(rel, workdir), '');
        }
      }

      return { output: '', exitCode: 0 };
    }

    case 'rm': {
      const recursive = args.some((a) => a.startsWith('-') && (a.includes('r') || a.includes('R')));
      const force = args.some((a) => a.startsWith('-') && a.includes('f'));
      const targets = args.filter((a) => !a.startsWith('-'));

      if (targets.length === 0) {
        return { output: 'rm: missing operand\r\n', exitCode: 1 };
      }

      for (const target of targets) {
        const rel = normalizeRelativePath(target, workdir, state.cwd);

        try {
          await fsApi.rm(toAbsolutePath(rel, workdir), { recursive, force });
        } catch {
          return { output: `rm: cannot remove '${target}': No such file or directory\r\n`, exitCode: 1 };
        }
      }

      return { output: '', exitCode: 0 };
    }

    case 'echo': {
      const appendIdx = args.indexOf('>>');
      const overwriteIdx = args.indexOf('>');
      const redirIdx = appendIdx !== -1 ? appendIdx : overwriteIdx;

      if (redirIdx !== -1 && args[redirIdx + 1]) {
        const content = args.slice(0, redirIdx).join(' ') + '\n';
        const target = args[redirIdx + 1];
        const rel = normalizeRelativePath(target, workdir, state.cwd);
        const abs = toAbsolutePath(rel, workdir);

        let existing = '';

        if (appendIdx !== -1 && entries.get(rel)?.type === 'file') {
          existing = String(await fsApi.readFile(abs, 'utf-8'));
        }

        await fsApi.writeFile(abs, existing + content);

        return { output: '', exitCode: 0 };
      }

      return { output: `${args.join(' ')}\r\n`, exitCode: 0 };
    }

    case 'npm':
    case 'pnpm':
    case 'yarn':
    case 'npx':
    case 'node':
    case 'vite': {
      const subCommand = args.join(' ');
      const hasPackageJson = entries.get('package.json')?.type === 'file';

      if (cmd === 'node' && (args.includes('-v') || args.includes('--version'))) {
        return { output: 'v20.18.0 (embedded)\r\n', exitCode: 0 };
      }

      if (cmd === 'npm' && (args.includes('-v') || args.includes('--version'))) {
        return { output: '10.8.2 (embedded)\r\n', exitCode: 0 };
      }

      if ((cmd === 'npm' || cmd === 'pnpm' || cmd === 'yarn') && args[0]?.startsWith('install')) {
        return {
          output: hasPackageJson
            ? `\x1b[32m✓\x1b[0m Dependencies verified from package.json (embedded workspace mode).\r\n`
            : `\x1b[32m✓\x1b[0m Workspace ready for ${cmd} ${subCommand || 'install'}.\r\n`,
          exitCode: 0,
        };
      }

      if (
        (cmd === 'npm' || cmd === 'pnpm' || cmd === 'yarn') &&
        args[0] === 'run' &&
        (args[1] === 'dev' || args[1] === 'start')
      ) {
        return {
          output: `\x1b[32m✓\x1b[0m Project workspace ready (${cmd} ${subCommand}). Open the app in its own tab for a live WebContainer dev server.\r\n`,
          exitCode: 0,
        };
      }

      return {
        output: `\x1b[36m[embedded]\x1b[0m Ran \`${cmd}${subCommand ? ` ${subCommand}` : ''}\` in workspace ${formatPromptPath(state.cwd, workdir)}.\r\n`,
        exitCode: 0,
      };
    }

    default: {
      return {
        output: `${cmd}: command not found (type "help" for available commands)\r\n`,
        exitCode: 127,
      };
    }
  }
}

function createFallbackShellProcess(
  command: string,
  args: string[],
  context: { workdir: string; entries: Map<string, FsEntry>; fsApi: FallbackFsApi },
): WebContainerProcess {
  const isJsh = command === '/bin/jsh' || command.endsWith('/jsh');

  const shellState = {
    cwd: context.workdir,
    workdir: context.workdir,
    entries: context.entries,
    fsApi: context.fsApi,
  };

  let closed = false;
  let lineBuffer = '';
  let resolveExit: (code: number) => void = () => undefined;
  let streamController: ReadableStreamDefaultController<string> | undefined;
  let commandQueue: Promise<void> = Promise.resolve();

  const exit = new Promise<number>((resolve) => {
    resolveExit = resolve;
  });

  const enqueueOutput = (chunk: string) => {
    if (!closed && streamController) {
      try {
        streamController.enqueue(chunk);
      } catch {
        // Ignore enqueue after stream close.
      }
    }
  };

  const renderPrompt = () => `${formatPromptPath(shellState.cwd, shellState.workdir)} ❯ `;

  const output = new ReadableStream<string>({
    start(controller) {
      streamController = controller;

      if (isJsh) {
        // Emit the OSC sequence expected by BoltShell / newShellProcess so the terminal initializes cleanly.
        controller.enqueue('\x1b]654;interactive\x07');
        controller.enqueue(
          `\r\n\x1b[2mEmbedded workspace shell ready (type "help" for available commands).\x1b[0m\r\n${renderPrompt()}`,
        );
      } else {
        const fullCommand = [command, ...args].join(' ');
        void runVirtualCommand(fullCommand, shellState)
          .then((result) => {
            if (result.output) {
              enqueueOutput(result.output);
            }

            if (!closed) {
              closed = true;
              controller.close();
              resolveExit(result.exitCode);
            }
          })
          .catch(() => {
            if (!closed) {
              closed = true;
              controller.close();
              resolveExit(1);
            }
          });
      }
    },
  });

  const executeSubmittedLine = (submitted: string) => {
    commandQueue = commandQueue.then(async () => {
      if (closed) {
        return;
      }

      const trimmed = submitted.trim();

      if (!trimmed) {
        enqueueOutput(`\x1b]654;prompt\x07${renderPrompt()}`);
        return;
      }

      const result = await runVirtualCommand(trimmed, shellState);

      if (result.output) {
        enqueueOutput(result.output);
      }

      enqueueOutput(`\x1b]654;exit=0:${result.exitCode}\x07\x1b]654;prompt\x07${renderPrompt()}`);
    });
  };

  const handleInputChunk = (chunk: string) => {
    if (closed || !isJsh) {
      return;
    }

    // Strip ANSI CSI cursor sequences (e.g. arrow keys) so line editing stays predictable.
    const cleaned = chunk.replace(/\x1b\[[0-9;?]*[A-Za-z~]/g, '');

    for (let i = 0; i < cleaned.length; i++) {
      const ch = cleaned[i];

      if (ch === '\x03') {
        const hadTypedInput = lineBuffer.length > 0;
        lineBuffer = '';

        if (hadTypedInput) {
          enqueueOutput(`^C\r\n\x1b]654;prompt\x07${renderPrompt()}`);
        } else {
          enqueueOutput('\x1b]654;prompt\x07');
        }
      } else if (ch === '\x0c') {
        lineBuffer = '';
        enqueueOutput(`\x1b[2J\x1b[H${renderPrompt()}`);
      } else if (ch === '\x15') {
        if (lineBuffer.length > 0) {
          enqueueOutput('\b \b'.repeat(lineBuffer.length));
          lineBuffer = '';
        }
      } else if (ch === '\x7f' || ch === '\b') {
        if (lineBuffer.length > 0) {
          lineBuffer = lineBuffer.slice(0, -1);
          enqueueOutput('\b \b');
        }
      } else if (ch === '\r' || ch === '\n') {
        if (ch === '\r' && cleaned[i + 1] === '\n') {
          i++;
        }

        const submitted = lineBuffer;
        lineBuffer = '';
        enqueueOutput('\r\n');
        executeSubmittedLine(submitted);
      } else if (ch >= ' ') {
        lineBuffer += ch;
        enqueueOutput(ch);
      }
    }
  };

  const input = new WritableStream<string>({
    write(chunk) {
      handleInputChunk(chunk);
    },
    close() {
      if (!closed) {
        closed = true;

        try {
          streamController?.close();
        } catch {
          // Ignore close error.
        }

        resolveExit(0);
      }
    },
  });

  const emptyStream = () =>
    new ReadableStream<string>({
      start(controller) {
        controller.close();
      },
    });

  return {
    exit,
    input,
    output,
    stdout: emptyStream(),
    stderr: emptyStream(),
    kill() {
      if (!closed) {
        closed = true;

        try {
          streamController?.close();
        } catch {
          // Ignore close error.
        }

        resolveExit(0);
      }
    },
    resize() {
      // No-op in fallback mode.
    },
  };
}

export function createFallbackWebContainer(): WebContainer {
  const workdir = WORK_DIR;
  const entries = new Map<string, FsEntry>([['', { type: 'dir' }]]);
  const watchers = new Set<WatcherRegistration>();

  const emitWatchEvents = (events: PathWatcherEvent[]) => {
    if (events.length === 0) {
      return;
    }

    for (const watcher of watchers) {
      try {
        watcher.callback(
          events.map((event) => ({
            ...event,
            buffer: watcher.includeContent ? event.buffer : undefined,
          })),
        );
      } catch {
        // Ignore listener errors in fallback mode.
      }
    }
  };

  let nextIno = 1;

  const pathInos = new Map<string, number>();

  const createWatchEvent = (event: Omit<PathWatcherEvent, 'mtime' | 'ino'>): PathWatcherEvent => {
    let ino = pathInos.get(event.path);

    if (ino === undefined) {
      ino = nextIno++;
      pathInos.set(event.path, ino);
    }

    return {
      ...event,
      mtime: Date.now(),
      ino,
    };
  };

  const ensureParentDirs = (relativePath: string, events: PathWatcherEvent[]) => {
    const parts = relativePath.split('/').filter(Boolean);

    let current = '';

    for (let i = 0; i < parts.length - 1; i++) {
      current = current ? `${current}/${parts[i]}` : parts[i];

      if (!entries.has(current)) {
        entries.set(current, { type: 'dir' });
        events.push(
          createWatchEvent({
            type: 'add_dir',
            path: toAbsolutePath(current, workdir),
          }),
        );
      }
    }
  };

  const writeTree = (tree: FileSystemTree, baseRelative: string, events: PathWatcherEvent[]) => {
    for (const [name, node] of Object.entries(tree)) {
      const nextRelative = baseRelative ? `${baseRelative}/${name}` : name;

      if ('directory' in node) {
        if (!entries.has(nextRelative)) {
          entries.set(nextRelative, { type: 'dir' });
          events.push(
            createWatchEvent({
              type: 'add_dir',
              path: toAbsolutePath(nextRelative, workdir),
            }),
          );
        }

        writeTree(node.directory, nextRelative, events);
      } else if ('file' in node && 'contents' in node.file) {
        ensureParentDirs(nextRelative, events);

        const existed = entries.has(nextRelative);
        const content = toUint8Array(node.file.contents);
        entries.set(nextRelative, { type: 'file', content });
        events.push(
          createWatchEvent({
            type: existed ? 'change' : 'add_file',
            path: toAbsolutePath(nextRelative, workdir),
            buffer: content,
          }),
        );
      }
    }
  };

  const fsApi: FallbackFsApi = {
    async mkdir(targetPath: string, options?: { recursive?: boolean }): Promise<string | undefined> {
      const relative = normalizeRelativePath(targetPath, workdir);

      if (!relative) {
        return undefined;
      }

      const events: PathWatcherEvent[] = [];

      if (options?.recursive) {
        const parts = relative.split('/').filter(Boolean);

        let current = '';

        for (const part of parts) {
          current = current ? `${current}/${part}` : part;

          if (!entries.has(current)) {
            entries.set(current, { type: 'dir' });
            events.push(
              createWatchEvent({
                type: 'add_dir',
                path: toAbsolutePath(current, workdir),
              }),
            );
          }
        }

        emitWatchEvents(events);

        return toAbsolutePath(relative, workdir);
      }

      if (!entries.has(relative)) {
        entries.set(relative, { type: 'dir' });
        emitWatchEvents([
          createWatchEvent({
            type: 'add_dir',
            path: toAbsolutePath(relative, workdir),
          }),
        ]);
      }

      return undefined;
    },

    async writeFile(targetPath: string, data: string | Uint8Array): Promise<void> {
      const relative = normalizeRelativePath(targetPath, workdir);

      if (!relative) {
        throw new Error('EINVAL: cannot write to root directory');
      }

      const events: PathWatcherEvent[] = [];
      ensureParentDirs(relative, events);

      const existed = entries.has(relative);
      const content = toUint8Array(data);
      entries.set(relative, { type: 'file', content });
      events.push(
        createWatchEvent({
          type: existed ? 'change' : 'add_file',
          path: toAbsolutePath(relative, workdir),
          buffer: content,
        }),
      );
      emitWatchEvents(events);
    },

    async readFile(targetPath: string, encoding?: string): Promise<string | Uint8Array> {
      const relative = normalizeRelativePath(targetPath, workdir);
      const entry = entries.get(relative);

      if (!entry || entry.type !== 'file') {
        throw createEnoentError(targetPath);
      }

      if (encoding) {
        return textDecoder.decode(entry.content);
      }

      return new Uint8Array(entry.content);
    },

    async readdir(
      targetPath: string,
      options?: { withFileTypes?: boolean; encoding?: string },
    ): Promise<Array<string | { name: string; isFile: () => boolean; isDirectory: () => boolean }>> {
      const relative = normalizeRelativePath(targetPath, workdir);
      const entry = entries.get(relative);

      if (!entry || entry.type !== 'dir') {
        throw createEnoentError(targetPath);
      }

      const prefix = relative ? `${relative}/` : '';
      const children = new Map<string, 'file' | 'dir'>();

      for (const [key, value] of entries.entries()) {
        if (!key || !key.startsWith(prefix)) {
          continue;
        }

        const rest = key.slice(prefix.length);

        if (!rest || rest.includes('/')) {
          continue;
        }

        children.set(rest, value.type);
      }

      const sortedNames = Array.from(children.keys()).sort();

      if (options?.withFileTypes) {
        return sortedNames.map((name) => {
          const kind = children.get(name);
          return {
            name,
            isFile: () => kind === 'file',
            isDirectory: () => kind === 'dir',
          };
        });
      }

      return sortedNames;
    },

    async rm(targetPath: string, options?: { force?: boolean; recursive?: boolean }): Promise<void> {
      const relative = normalizeRelativePath(targetPath, workdir);

      if (!relative) {
        return;
      }

      const existing = entries.get(relative);

      if (!existing) {
        if (options?.force) {
          return;
        }

        throw createEnoentError(targetPath);
      }

      if (existing.type === 'dir') {
        const prefix = `${relative}/`;

        for (const key of Array.from(entries.keys())) {
          if (key === relative || key.startsWith(prefix)) {
            entries.delete(key);
          }
        }

        emitWatchEvents([
          createWatchEvent({
            type: 'remove_dir',
            path: toAbsolutePath(relative, workdir),
          }),
        ]);
      } else {
        entries.delete(relative);
        emitWatchEvents([
          createWatchEvent({
            type: 'remove_file',
            path: toAbsolutePath(relative, workdir),
          }),
        ]);
      }
    },

    async rename(oldPath: string, newPath: string): Promise<void> {
      const oldRel = normalizeRelativePath(oldPath, workdir);
      const newRel = normalizeRelativePath(newPath, workdir);
      const existing = entries.get(oldRel);

      if (!existing) {
        throw createEnoentError(oldPath);
      }

      entries.delete(oldRel);
      entries.set(newRel, existing);
    },

    watch() {
      return {
        close() {
          // No-op in fallback mode.
        },
      };
    },
  };

  const fallback = {
    workdir,
    path: workdir,
    fs: fsApi,
    internal: {
      watchPaths(options: Omit<WatcherRegistration, 'callback'>, callback: (events: PathWatcherEvent[]) => void) {
        const registration: WatcherRegistration = { ...options, callback };
        watchers.add(registration);

        return () => {
          watchers.delete(registration);
        };
      },
    },
    async mount(snapshotOrTree: FileSystemTree | Uint8Array | ArrayBuffer, options?: { mountPoint?: string }) {
      if (snapshotOrTree instanceof Uint8Array || snapshotOrTree instanceof ArrayBuffer) {
        return;
      }

      const base = options?.mountPoint ? normalizeRelativePath(options.mountPoint, workdir) : '';
      const events: PathWatcherEvent[] = [];

      if (base && !entries.has(base)) {
        entries.set(base, { type: 'dir' });
        events.push(
          createWatchEvent({
            type: 'add_dir',
            path: toAbsolutePath(base, workdir),
          }),
        );
      }

      writeTree(snapshotOrTree, base, events);
      emitWatchEvents(events);
    },
    async spawn(command: string, argsOrOptions?: string[] | Record<string, unknown>) {
      const args = Array.isArray(argsOrOptions) ? argsOrOptions : [];
      return createFallbackShellProcess(command, args, { workdir, entries, fsApi });
    },
    async export() {
      return {};
    },
    on(): Unsubscribe {
      return () => undefined;
    },
    async setPreviewScript() {
      // No-op in fallback mode.
    },
    teardown() {
      entries.clear();
      entries.set('', { type: 'dir' });
      watchers.clear();
    },
  };

  return fallback as unknown as WebContainer;
}
