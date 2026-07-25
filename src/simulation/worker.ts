/// <reference lib="webworker" />
import { executeAnalysis, type AnalysisRequest } from './protocol';

/**
 * Runs analyses off the main thread.
 *
 * A transient run over a hundred thousand steps takes long enough to drop
 * frames, and the editor must stay responsive while it happens — a student
 * should be able to keep drawing while the previous run finishes.
 */
self.onmessage = (event: MessageEvent<AnalysisRequest>) => {
  const response = executeAnalysis(event.data);
  (self as unknown as Worker).postMessage(response);
};
