/**
 * 社媒配圖。RunningHub 應用「Minimax H3 文生圖」。
 * 這個應用沒有存取密碼。提示詞節點來自 API 呼叫示例：node 38 的 value。
 */

const APP_ID = "2125024227286929409";
const PROMPT_NODE_ID = "38";
const PROMPT_FIELD = "value";
const RUN_URL = "https://www.runninghub.cn/task/openapi/ai-app/run";
const OUTPUTS_URL = "https://www.runninghub.cn/task/openapi/outputs";

export interface RunningHubImageBytes {
  bytes: Uint8Array;
  mimeType: string;
  width: number;
  height: number;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function readPngSize(bytes: Uint8Array): { width: number; height: number } | null {
  if (bytes.length < 24 || bytes[0] !== 0x89) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  return { width: view.getUint32(16), height: view.getUint32(20) };
}

function readJpegSize(bytes: Uint8Array): { width: number; height: number } | null {
  if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let offset = 2;
  while (offset + 8 < bytes.length) {
    if (bytes[offset] !== 0xff) return null;
    const marker = bytes[offset + 1];
    const size = view.getUint16(offset + 2);
    if (marker >= 0xc0 && marker <= 0xc2) {
      return { height: view.getUint16(offset + 5), width: view.getUint16(offset + 7) };
    }
    offset += 2 + size;
  }
  return null;
}

export class RunningHubBusyError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "RunningHubBusyError";
  }
}

function runningHubMustQueue(code: number | undefined, message: string | undefined): boolean {
  if (code === 421 || code === 804 || code === 814) return true;
  return /排队|隊列|队列|繁忙|并发|並發|queue|TASK_IS_RUNNING/i.test(message || "");
}

export async function generateRunningHubImage(prompt: string, timeoutMs = 140_000): Promise<RunningHubImageBytes> {
  const apiKey = (Deno.env.get("RUNNINGHUB_API_KEY") || "").trim();
  if (!apiKey) throw new Error("缺少 RunningHub 金鑰，無法生成圖片");

  const started = Date.now();
  const remaining = () => timeoutMs - (Date.now() - started);
  // 整體 timeout 必須包住「提交任務／輪詢／下載」所有 fetch；
  // 只靠 while 的 remaining 不夠，因為單一 fetch 可以一直 hang 到 Edge 150 秒上限。
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const runResponse = await fetch(RUN_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        webappId: APP_ID,
        apiKey,
        nodeInfoList: [
          { nodeId: PROMPT_NODE_ID, fieldName: PROMPT_FIELD, fieldValue: prompt },
        ],
      }),
      signal: controller.signal,
    });
    const created = await runResponse.json().catch(() => ({})) as {
      code?: number;
      msg?: string;
      data?: { taskId?: string };
    };
    const taskId = created.data?.taskId;
    if (runningHubMustQueue(created.code, created.msg)) {
      throw new RunningHubBusyError(created.msg || "RunningHub 需要排隊，無法立即生成");
    }
    if (!runResponse.ok || created.code !== 0 || !taskId) {
      throw new Error(created.msg || "RunningHub 沒有接受生圖任務");
    }

    while (remaining() > 0) {
      await sleep(Math.min(5000, remaining()));
      if (remaining() <= 0) break;
      const outputResponse = await fetch(OUTPUTS_URL, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ apiKey, taskId }),
        signal: controller.signal,
      });
      const output = await outputResponse.json().catch(() => ({})) as {
        code?: number;
        msg?: string;
        data?: Array<{ fileUrl?: string; fileType?: string }>;
      };
      if (output.code === 804 || output.code === 813) continue;
      if (output.code !== 0) throw new Error(output.msg || "RunningHub 生圖失敗");
      const file = (output.data ?? []).find((item) => item.fileUrl);
      if (!file?.fileUrl) throw new Error("RunningHub 沒有回傳圖片");
      const imageResponse = await fetch(file.fileUrl, { signal: controller.signal });
      if (!imageResponse.ok) throw new Error("下載生成圖片失敗");
      const bytes = new Uint8Array(await imageResponse.arrayBuffer());
      if (bytes.byteLength === 0) throw new Error("生成圖片是空檔");
      const mimeType = file.fileType === "jpg" || file.fileType === "jpeg" ? "image/jpeg" : "image/png";
      const size = mimeType === "image/jpeg" ? readJpegSize(bytes) : readPngSize(bytes);
      return {
        bytes,
        mimeType,
        width: size?.width || 640,
        height: size?.height || 832,
      };
    }
    throw new Error("RunningHub 生圖逾時");
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") {
      throw new Error("RunningHub 生圖逾時");
    }
    throw error;
  } finally {
    clearTimeout(timer);
  }
}
