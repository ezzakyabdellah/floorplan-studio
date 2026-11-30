/// <reference lib="webworker" />
// Runs ONNX inference off the main thread. The session is cached per model URL for the worker's lifetime.
import type { WorkerOutputs, WorkerRequest, WorkerResponse } from "./protocol";

type Ort = typeof import("onnxruntime-web");
type Session = Awaited<ReturnType<Ort["InferenceSession"]["create"]>>;

let ortPromise: Promise<Ort> | null = null;
const sessions = new Map<string, Promise<Session>>();

async function loadOrt(): Promise<Ort> {
  ortPromise ??= (async () => {
    const [ort, { default: wasmUrl }, { default: mjsUrl }] = await Promise.all([
      import("onnxruntime-web/wasm"),
      import("onnxruntime-web/ort-wasm-simd-threaded.wasm?url"),
      import("onnxruntime-web/ort-wasm-simd-threaded.mjs?url"),
    ]);
    ort.env.wasm.numThreads = 1;
    ort.env.wasm.proxy = false;
    ort.env.wasm.wasmPaths = { wasm: new URL(wasmUrl, self.location.href).href, mjs: new URL(mjsUrl, self.location.href).href };
    return ort;
  })();
  return ortPromise;
}

function loadSession(modelUrl: string): Promise<Session> {
  let session = sessions.get(modelUrl);
  if (!session) {
    session = loadOrt()
      .then((ort) => ort.InferenceSession.create(modelUrl, { executionProviders: ["wasm"], graphOptimizationLevel: "all" }))
      .catch((error) => {
        sessions.delete(modelUrl); // allow a retry after a failed load
        throw error;
      });
    sessions.set(modelUrl, session);
  }
  return session;
}

async function run(request: WorkerRequest): Promise<{ response: WorkerResponse; transfer: Transferable[] }> {
  try {
    const [ort, session] = await Promise.all([loadOrt(), loadSession(request.modelUrl)]);
    const inputName = session.inputNames[0];
    if (!inputName) throw new Error("The ONNX model does not expose an input tensor.");
    const results = await session.run({ [inputName]: new ort.Tensor("float32", request.input, request.dims) });
    const outputs: WorkerOutputs = {};
    const transfer: Transferable[] = [];
    for (const [name, tensor] of Object.entries(results)) {
      const data = tensor.data as Float32Array | Uint8Array;
      outputs[name] = { data, dims: [...tensor.dims] };
      transfer.push(data.buffer as ArrayBuffer);
    }
    return { response: { type: "result", id: request.id, inputName, outputs }, transfer };
  } catch (error) {
    return { response: { type: "error", id: request.id, message: error instanceof Error ? error.message : "Inference failed." }, transfer: [] };
  }
}

self.onmessage = (event: MessageEvent<WorkerRequest>) => {
  if (event.data.type !== "run") return;
  void run(event.data).then(({ response, transfer }) => self.postMessage(response, transfer));
};
