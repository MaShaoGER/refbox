import { request } from "node:http";
import { z } from "zod";

export const updateSelection = z.object({
  from: z.string().regex(/^[a-f0-9]{40}$/),
  commit: z.string().regex(/^[a-f0-9]{40}$/),
  image: z.string().regex(/^ghcr\.io\/[a-z0-9._-]+\/[a-z0-9._-]+@sha256:[a-f0-9]{64}$/),
});

export type UpdateSelection = z.infer<typeof updateSelection>;
export type UpdateStatus = {
  enabled: boolean;
  current: string | null;
  candidate: (UpdateSelection & { notes: string; publishedAt: string; blocked: string | null }) | null;
  notice: string | null;
  history: Array<{
    id: string;
    actor: string;
    from: string;
    target: string;
    current: string | null;
    status: "queued" | "running" | "succeeded" | "failed" | "rolled_back" | "attention";
    phase: string;
    detail: string | null;
    backup: boolean;
    startedAt: string;
    finishedAt: string | null;
  }>;
};

export const updateSocket = () => process.env.REFBOX_UPDATE_SOCKET;

export function callUpdateService(socketPath: string, payload?: UpdateSelection & { actor: string }) {
  return new Promise<{ status: number; body: unknown }>((resolve, reject) => {
    const data = payload ? JSON.stringify(payload) : undefined;
    const req = request({
      socketPath,
      path: "/updates",
      method: data ? "POST" : "GET",
      headers: data ? { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(data) } : undefined,
    }, (response) => {
      response.setEncoding("utf8");
      let body = "";
      response.on("data", (chunk: string) => {
        body += chunk;
        if (body.length > 262144) req.destroy(new Error("Update response too large"));
      });
      response.on("error", reject);
      response.on("end", () => {
        try {
          resolve({ status: response.statusCode ?? 502, body: JSON.parse(body) });
        } catch (error) {
          reject(error);
        }
      });
    });
    req.setTimeout(24000, () => req.destroy(new Error("Update service timeout")));
    req.on("error", reject);
    req.end(data);
  });
}
