import { describe, expect, it } from "vitest";
import { createInferenceClient } from "./inferenceClient";
import type { WorkerLike, WorkerRequest, WorkerResponse } from "./protocol";

class FakeWorker implements WorkerLike {
  onmessage: WorkerLike["onmessage"] = null;
  onerror: WorkerLike["onerror"] = null;
  terminated = false;
  requests: WorkerRequest[] = [];
  transfers: Transferable[][] = [];
  postMessage(message: WorkerRequest, transfer: Transferable[] = []) {
    this.requests.push(message);
    this.transfers.push(transfer);
  }
  terminate() {
    this.terminated = true;
  }
  reply(response: WorkerResponse) {
    this.onmessage?.({ data: response });
  }
}

function setup() {
  const workers: FakeWorker[] = [];
  const client = createInferenceClient(() => {
    const w = new FakeWorker();
    workers.push(w);
    return w;
  });
  return { client, workers };
}

const input = () => new Float32Array([1, 2, 3, 4]);
const outputs = { out: { data: new Float32Array([9]), dims: [1] } };

describe("inference client", () => {
  it("creates the worker lazily, transfers the input buffer, and resolves with the outputs", async () => {
    const { client, workers } = setup();
    expect(workers).toHaveLength(0);
    const data = input();
    const pending = client.run("/m.onnx", data, [1, 4]);
    expect(workers).toHaveLength(1);
    const [request] = workers[0].requests;
    expect(request).toMatchObject({ type: "run", modelUrl: "/m.onnx", dims: [1, 4] });
    expect(workers[0].transfers[0]).toEqual([data.buffer]);
    workers[0].reply({ type: "result", id: request.id, inputName: "images", outputs });
    await expect(pending).resolves.toEqual({ inputName: "images", outputs });
  });

  it("reuses one worker (and so its cached session) across runs", async () => {
    const { client, workers } = setup();
    for (let i = 0; i < 2; i += 1) {
      const p = client.run("/m.onnx", input(), [1, 4]);
      workers[0].reply({ type: "result", id: workers[0].requests.at(-1)!.id, inputName: "i", outputs });
      await p;
    }
    expect(workers).toHaveLength(1);
    expect(workers[0].requests.map((r) => r.id)).toEqual([0, 1]);
  });

  it("rejects with the worker's error message", async () => {
    const { client, workers } = setup();
    const p = client.run("/m.onnx", input(), [1, 4]);
    workers[0].reply({ type: "error", id: workers[0].requests[0].id, message: "bad model" });
    await expect(p).rejects.toThrow("bad model");
  });

  it("cancelling terminates the worker and rejects with AbortError; the next run gets a fresh worker", async () => {
    const { client, workers } = setup();
    const controller = new AbortController();
    const p = client.run("/m.onnx", input(), [1, 4], controller.signal);
    controller.abort();
    await expect(p).rejects.toMatchObject({ name: "AbortError" });
    expect(workers[0].terminated).toBe(true);

    const next = client.run("/m.onnx", input(), [1, 4]);
    expect(workers).toHaveLength(2);
    workers[1].reply({ type: "result", id: workers[1].requests[0].id, inputName: "i", outputs });
    await expect(next).resolves.toBeDefined();
  });

  it("an already-aborted signal rejects without starting a worker", async () => {
    const { client, workers } = setup();
    const controller = new AbortController();
    controller.abort();
    await expect(client.run("/m.onnx", input(), [1, 4], controller.signal)).rejects.toMatchObject({ name: "AbortError" });
    expect(workers).toHaveLength(0);
  });

  it("a worker crash rejects the pending run and recovers on the next one", async () => {
    const { client, workers } = setup();
    const p = client.run("/m.onnx", input(), [1, 4]);
    workers[0].onerror?.({ message: "out of memory" });
    await expect(p).rejects.toThrow("out of memory");
    expect(workers[0].terminated).toBe(true);
    void client.run("/m.onnx", input(), [1, 4]);
    expect(workers).toHaveLength(2);
  });

  it("ignores a late reply from a request that was already settled", async () => {
    const { client, workers } = setup();
    const controller = new AbortController();
    const p = client.run("/m.onnx", input(), [1, 4], controller.signal);
    controller.abort();
    await p.catch(() => undefined);
    expect(() => workers[0].reply({ type: "result", id: 0, inputName: "i", outputs })).not.toThrow();
  });

  it("dispose terminates the worker and rejects anything in flight", async () => {
    const { client, workers } = setup();
    const p = client.run("/m.onnx", input(), [1, 4]);
    client.dispose();
    await expect(p).rejects.toThrow("disposed");
    expect(workers[0].terminated).toBe(true);
  });
});
