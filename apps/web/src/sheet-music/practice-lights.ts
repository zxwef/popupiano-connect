import { lightsOffFrames, practiceFrames, sendFinalFrames, sendFrames, type LightingOutput } from '../lighting';

interface LightRequest {
  output: LightingOutput;
  frames: number[][];
  practiceNotes?: string;
  signal?: AbortSignal;
}

export function createPracticeLights(showError: (message: string) => void) {
  const clearFrames = lightsOffFrames();
  const storageKey = 'popuconnect.practiceLightOutputs';
  let connectedOutputs = new Map<string, LightingOutput>();
  const possiblyLit = new Map<string, Set<number>>();
  try {
    const stored: unknown = JSON.parse(sessionStorage.getItem(storageKey) ?? '[]');
    if (Array.isArray(stored)) {
      for (const entry of stored) {
        // Older versions stored only the output ID and only lit the main piano.
        if (typeof entry === 'string') possiblyLit.set(entry, new Set([3]));
        else if (Array.isArray(entry) && typeof entry[0] === 'string' && Array.isArray(entry[1])) {
          const addresses = clearFrames.map(frame => frame[1]).filter(address => entry[1].includes(address));
          if (addresses.length) possiblyLit.set(entry[0], new Set(addresses));
        }
      }
    }
  } catch {
    // Keep tracking writes in memory when session storage is unavailable.
  }
  let requested: LightRequest | undefined;
  let sent: LightRequest | undefined;
  let sends = new AbortController();
  let pending = false;
  let sending = false;
  let flushed = Promise.resolve();

  function rememberLitOutputs(): void {
    try {
      const entries = Array.from(possiblyLit, ([id, addresses]) => [id, [...addresses]]);
      sessionStorage.setItem(storageKey, JSON.stringify(entries));
    } catch {
      // The page can still clear outputs while it is open.
    }
  }

  function obsoleteFrames(id: string): number[][] {
    if (connectedOutputs.get(id)?.state !== 'connected') return [];
    const addresses = possiblyLit.get(id);
    const wanted = requested?.output.id === id ? requested.frames : [];
    return clearFrames.filter(frame => addresses?.has(frame[1]) && !wanted.some(next => next[1] === frame[1]));
  }

  function needsClear(): boolean {
    return [...possiblyLit.keys()].some(id => obsoleteFrames(id).length > 0);
  }

  function forgetModules(id: string, frames: number[][]): void {
    const addresses = possiblyLit.get(id);
    if (!addresses) return;
    for (const frame of frames) addresses.delete(frame[1]);
    if (!addresses.size) possiblyLit.delete(id);
    rememberLitOutputs();
  }

  async function flush(): Promise<void> {
    sending = true;
    while (pending) {
      pending = false;
      const target = requested;
      const signal = sends.signal;
      showError('');
      for (const id of possiblyLit.keys()) {
        const obsolete = obsoleteFrames(id);
        if (!obsolete.length) continue;
        try {
          await sendFrames(connectedOutputs.get(id)!, obsolete, signal);
          if (signal.aborted) break;
          forgetModules(id, obsolete);
          if (sent?.output.id === id) sent = undefined;
        } catch {
          if (signal.aborted) break;
          showError('Could not clear the practice lights. Check the MIDI output.');
        }
      }
      if (!signal.aborted && target && target !== sent && target === requested && target.output.state === 'connected') {
        const id = target.output.id;
        const palettes = target.frames.filter(frame => frame[2] === 0x1e);
        if (palettes.length) {
          // A port can fail after it has already queued one half of the keyboard.
          const addresses = possiblyLit.get(id) ?? new Set<number>();
          for (const palette of palettes) addresses.add(palette[1]);
          possiblyLit.set(id, addresses);
          rememberLitOutputs();
        }
        try {
          const writeSignal = target.signal ? AbortSignal.any([signal, target.signal]) : signal;
          await sendFrames(target.output, target.frames, writeSignal);
          if (!writeSignal.aborted) {
            const cleared = target.frames.filter(frame => !palettes.some(palette => palette[1] === frame[1]));
            forgetModules(id, cleared);
            sent = target;
          }
        } catch {
          if (!signal.aborted && target.practiceNotes !== undefined) {
            showError('Could not send the practice lights. Check the MIDI output and SysEx permission.');
          }
        }
      }
    }
    sending = false;
  }

  window.addEventListener('pagehide', () => {
    sends.abort();
    sends = new AbortController();
    pending = false;
    requested = sent = undefined;
    for (const [id, addresses] of possiblyLit) {
      const output = connectedOutputs.get(id);
      if (!output || output.state !== 'connected') continue;
      void sendFinalFrames(output, clearFrames.filter(frame => addresses.has(frame[1]))).catch(() => {});
    }
    // Some browsers drop queued writes on unload. Retry on the next connection.
  });

  async function sync(): Promise<boolean> {
    if (requested !== sent || needsClear()) pending = true;
    if (!sending && pending) flushed = flush();
    await flushed;
    return !needsClear();
  }

  async function applyManualLights(output: LightingOutput, frames: number[][], signal: AbortSignal): Promise<boolean> {
    const target = { output, frames, signal };
    requested = target;
    return await sync() && sent === target;
  }

  function updateLights(output: LightingOutput | undefined, notes: readonly number[], keepManual: boolean,
    extended: boolean, outputs?: readonly LightingOutput[]): Promise<boolean> {
    if (outputs) connectedOutputs = new Map(outputs.map(port => [port.id, port]));
    if (keepManual && requested && requested.practiceNotes === undefined && output === requested.output) {
      if (!extended && requested.frames.some(frame => frame[1] === 4 && frame[2] === 0x1e)) {
        requested = { output, frames: requested.frames.filter(frame => frame[1] !== 4) };
      }
    } else {
      const key = notes.join(',');
      if (!output || !notes.length) requested = undefined;
      else if (output !== requested?.output || requested.practiceNotes !== key) {
        requested = { output, frames: practiceFrames(notes), practiceNotes: key };
      }
    }
    return sync();
  }

  return { updateLights, applyManualLights };
}
