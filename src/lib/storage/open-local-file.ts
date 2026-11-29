import { open } from "node:fs/promises";

export async function openLocalFile(filePath: string, signal?: AbortSignal) {
  signal?.throwIfAborted();
  const file = await open(filePath, "r");
  try {
    const stat = await file.stat();
    if (!stat.isFile()) throw new Error("媒体路径指向的资源不是文件");
    signal?.throwIfAborted();
    return { stream: file.createReadStream({ signal }), sizeBytes: stat.size };
  } catch (err) {
    await file.close();
    throw err;
  }
}
