// Browser device APIs can stay pending after the hardware disappears.
export async function waitForBrowser<T>(
  request: Promise<T>,
  { timeout, signal }: { timeout?: number; signal?: AbortSignal },
): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let cancel: (() => void) | undefined;
  const interrupted = new Promise<never>((_, reject) => {
    if (timeout !== undefined) {
      timer = setTimeout(() => reject(new DOMException('The device did not respond in time.', 'TimeoutError')), timeout);
    }
    if (signal) {
      cancel = () => reject(signal.reason);
      if (signal.aborted) cancel();
      else signal.addEventListener('abort', cancel, { once: true });
    }
  });
  try {
    return await Promise.race([request, interrupted]);
  } finally {
    clearTimeout(timer);
    if (cancel) signal?.removeEventListener('abort', cancel);
  }
}
