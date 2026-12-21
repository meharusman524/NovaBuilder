import type { WebContainer, WebContainerProcess } from '@webcontainer/api';
import { atom, type WritableAtom } from 'nanostores';
import type { ITerminal } from '~/types/terminal';
import { newBoltShellProcess, newShellProcess } from '~/utils/shell';
import { coloredText } from '~/utils/terminal';

export class TerminalStore {
  #webcontainer: Promise<WebContainer>;
  #terminals: Array<{ terminal: ITerminal; process: WebContainerProcess }> = [];
  #boltTerminal = newBoltShellProcess();
  #pendingBoltOutput = '';
  #boltOutputReady = false;

  showTerminal: WritableAtom<boolean> = import.meta.hot?.data.showTerminal ?? atom(true);

  constructor(webcontainerPromise: Promise<WebContainer>) {
    this.#webcontainer = webcontainerPromise;

    if (import.meta.hot) {
      import.meta.hot.data.showTerminal = this.showTerminal;
    }
  }
  get boltTerminal() {
    return this.#boltTerminal;
  }

  toggleTerminal(value?: boolean) {
    this.showTerminal.set(value !== undefined ? value : !this.showTerminal.get());
  }

  writeToBoltTerminal(data: string) {
    const terminal = this.#boltTerminal.terminal;

    if (terminal && this.#boltOutputReady) {
      terminal.write(data);
    } else {
      // Tools can start before the workbench mounts its terminal.
      this.#pendingBoltOutput = (this.#pendingBoltOutput + data).slice(-64_000);
    }
  }

  async attachBoltTerminal(terminal: ITerminal) {
    this.#boltOutputReady = false;

    try {
      const wc = await this.#webcontainer;
      await this.#boltTerminal.init(wc, terminal);

      if (this.#pendingBoltOutput) {
        terminal.write(this.#pendingBoltOutput);
        this.#pendingBoltOutput = '';
      }

      this.#boltOutputReady = true;
    } catch (error: any) {
      terminal.write(coloredText.red('Failed to spawn NovaBuilder shell\n\n') + error.message);
      return;
    }
  }

  async attachTerminal(terminal: ITerminal, terminalName = 'Terminal') {
    try {
      const shellProcess = await newShellProcess(await this.#webcontainer, terminal, terminalName);
      this.#terminals.push({ terminal, process: shellProcess });
    } catch (error: any) {
      terminal.write(coloredText.red('Failed to spawn shell\n\n') + error.message);
      return;
    }
  }

  onTerminalResize(cols: number, rows: number) {
    if (!Number.isFinite(cols) || !Number.isFinite(rows) || cols <= 0 || rows <= 0) {
      return;
    }

    for (const { process } of this.#terminals) {
      try {
        process.resize({ cols, rows });
      } catch {
        // Ignore resize calls targeting a process that has already exited.
      }
    }
  }

  async detachTerminal(terminal: ITerminal) {
    const terminalIndex = this.#terminals.findIndex((t) => t.terminal === terminal);

    if (terminalIndex !== -1) {
      const { process } = this.#terminals[terminalIndex];

      try {
        process.kill();
      } catch (error) {
        console.warn('Failed to kill terminal process:', error);
      }
      this.#terminals.splice(terminalIndex, 1);
    }
  }
}
