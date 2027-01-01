import { useEffect } from 'react';

// React StrictMode mounts twice in development. The short wait lets it drop the first mount
// before the script changes the page.
export function useBehavior(start: (signal: AbortSignal) => void) {
  useEffect(() => {
    const controller = new AbortController();
    const timer = setTimeout(() => start(controller.signal));
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [start]);
}

export const timersUntil = (signal: AbortSignal) => ({
  setTimeout: (callback: (...args: unknown[]) => void, delay?: number, ...args: unknown[]) =>
    window.setTimeout(() => signal.aborted || callback(...args), delay),
  requestAnimationFrame: (callback: FrameRequestCallback) =>
    window.requestAnimationFrame((time) => signal.aborted || callback(time)),
  setInterval(callback: (...args: unknown[]) => void, delay?: number, ...args: unknown[]) {
    const id = window.setInterval(callback, delay, ...args);
    signal.addEventListener('abort', () => clearInterval(id));
    return id;
  },
});
