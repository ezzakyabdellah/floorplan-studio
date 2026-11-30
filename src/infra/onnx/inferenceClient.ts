import type { WorkerLike, WorkerOutputs, WorkerResponse } from "./protocol";

export type InferenceResult = { inputName: string; outputs: WorkerOutputs };

export type InferenceClient = {
  run(modelUrl: string, input: Float32Array, dims: number[], signal?: AbortSignal): Promise<InferenceResult>;
  dispose(): void;
};

export const abortError = () => new DOMException("Vision extraction was cancelled.", "AbortError");

/**
 * Talks to one lazily created worker. Cancelling terminates the worker (the only way to stop a running
 * WASM inference); the next run starts a fresh worker and reloads the cached session.
 */
export function createInferenceClient(createWorker: () => WorkerLike): InferenceClient {
  let worker: WorkerLike | null = null;
  let nextId = 0;
  const pending = new Map<number, { resolve: (r: InferenceResult) => void; reject: (e: Error) => void }>();

  const discard = (error: Error) => {
    worker?.terminate();
    worker = null;
    for (const p of pending.values()) p.reject(error);
    pending.clear();
  };

  const ensure = (): WorkerLike => {
    if (worker) return worker;
    const w = createWorker();
    w.onmessage = ({ data }: { data: WorkerResponse }) => {
      const entry = pending.get(data.id);
      if (!entry) return;
      pending.delete(data.id);
      if (data.type === "result") entry.resolve({ inputName: data.inputName, outputs: data.outputs });
      else entry.reject(new Error(data.message));
    };
    w.onerror = (event) => discard(new Error(event.message || "The vision worker crashed."));
    worker = w;
    return w;
  };

  return {
    run(modelUrl, input, dims, signal) {
      if (signal?.aborted) return Promise.reject(abortError());
      const id = nextId++;
      const w = ensure();
      return new Promise<InferenceResult>((resolve, reject) => {
        const onAbort = () => discard(abortError());
        signal?.addEventListener("abort", onAbort, { once: true });
        const settle =
          <T,>(fn: (v: T) => void) =>
          (v: T) => {
            signal?.removeEventListener("abort", onAbort);
            fn(v);
          };
        pending.set(id, { resolve: settle(resolve), reject: settle(reject) });
        w.postMessage({ type: "run", id, modelUrl, input, dims }, [input.buffer]);
      });
    },
    dispose() {
      discard(new Error("The vision worker was disposed."));
    },
  };
}

/** The production client: a module worker bundled by Vite. */
export function createBrowserInferenceClient(): InferenceClient {
  return createInferenceClient(
    () => new Worker(new URL("./inference.worker.ts", import.meta.url), { type: "module" }) as unknown as WorkerLike,
  );
}
