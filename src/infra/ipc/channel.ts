import { isTauriRuntime } from "./client";

/** Streaming channel for `ai_generate` chunks. Outside Tauri a plain object stands in. */
export type ChunkChannel = { onmessage: (chunk: string) => void };

export async function createChunkChannel(onChunk: (chunk: string) => void): Promise<ChunkChannel> {
  if (isTauriRuntime()) {
    const { Channel } = await import("@tauri-apps/api/core");
    const channel = new Channel<string>();
    channel.onmessage = onChunk;
    return channel as unknown as ChunkChannel;
  }
  return { onmessage: onChunk };
}
