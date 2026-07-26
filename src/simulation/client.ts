import {
  executeAnalysis,
  type AnalysisRequest,
  type AnalysisRequestInit,
  type AnalysisResponse,
} from './protocol';

export interface SimulationClient {
  run(request: AnalysisRequestInit): Promise<AnalysisResponse>;
  /** Abandons any in-flight run. Results already queued are discarded. */
  cancel(): void;
  dispose(): void;
}

let nextRequestId = 1;

/**
 * Creates a client backed by a Web Worker, falling back to running inline.
 *
 * The fallback matters in two places: test environments without worker
 * support, and browsers where a strict content policy blocks module workers.
 * In both cases ElectroLab should still simulate — just on the main thread.
 */
export function createSimulationClient(): SimulationClient {
  const worker = tryCreateWorker();
  return worker ? workerClient(worker) : inlineClient();
}

function tryCreateWorker(): Worker | null {
  if (typeof Worker === 'undefined') return null;
  try {
    return new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
  } catch {
    return null;
  }
}

function workerClient(worker: Worker): SimulationClient {
  const pending = new Map<number, (response: AnalysisResponse) => void>();

  worker.onmessage = (event: MessageEvent<AnalysisResponse>) => {
    const resolve = pending.get(event.data.id);
    if (!resolve) return; // Superseded by a newer request.
    pending.delete(event.data.id);
    resolve(event.data);
  };

  worker.onerror = (event) => {
    // Fail every outstanding request rather than leaving promises hanging.
    for (const [id, resolve] of pending) {
      resolve({
        id,
        ok: false,
        problems: [
          {
            code: 'NO_CONVERGENCE',
            message: `The simulation worker stopped unexpectedly: ${event.message}`,
          },
        ],
      });
    }
    pending.clear();
  };

  return {
    run(request) {
      const id = nextRequestId++;
      return new Promise<AnalysisResponse>((resolve) => {
        pending.set(id, resolve);
        worker.postMessage({ ...request, id } as AnalysisRequest);
      });
    },
    cancel() {
      pending.clear();
    },
    dispose() {
      pending.clear();
      worker.terminate();
    },
  };
}

function inlineClient(): SimulationClient {
  let cancelled = false;

  return {
    async run(request) {
      cancelled = false;
      const id = nextRequestId++;
      // Yield once so callers observe the same asynchrony as the worker path.
      await Promise.resolve();
      const response = executeAnalysis({ ...request, id } as AnalysisRequest);
      if (cancelled) {
        return { id, ok: false, problems: [{ code: 'NO_CONVERGENCE', message: 'Cancelled.' }] };
      }
      return response;
    },
    cancel() {
      cancelled = true;
    },
    dispose() {
      cancelled = true;
    },
  };
}
