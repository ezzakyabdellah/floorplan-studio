/** Messages between the main thread and the ONNX inference worker. Tensors travel as transferred buffers. */
export type WorkerRequest = {
  type: "run";
  id: number;
  modelUrl: string;
  /** Model input, NCHW float32. */
  input: Float32Array;
  dims: number[];
};

export type WorkerOutputs = Record<string, { data: Float32Array | Uint8Array; dims: number[] }>;

export type WorkerResponse =
  | { type: "result"; id: number; inputName: string; outputs: WorkerOutputs }
  | { type: "error"; id: number; message: string };

/** The slice of the Web Worker API the client uses; lets tests substitute a fake. */
export type WorkerLike = {
  postMessage(message: WorkerRequest, transfer?: Transferable[]): void;
  terminate(): void;
  onmessage: ((event: { data: WorkerResponse }) => void) | null;
  onerror: ((event: { message?: string }) => void) | null;
};
