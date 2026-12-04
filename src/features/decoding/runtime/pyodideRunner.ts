import { createWorkerClient } from "../../../shared/worker/createWorkerClient.ts";

const client = createWorkerClient(
  () => new Worker(new URL("./pyodide.worker.ts", import.meta.url), { type: "module" }),
);

export type DecodeRunOptions = {

  preamble?: string;

  call?: string;

  useCodeData?: boolean;

  captureStdout?: boolean;
  timeoutMs?: number;
};

export type DecodeRunWithStdout = {
  result: unknown;
  stdout: string;
};

export async function runDecode(
  code: string,
  data: unknown,
  options: DecodeRunOptions = {},
): Promise<unknown> {
  const payload = await client.run<{ result: unknown }>(
    {
      code,
      data,
      preamble: options.preamble,
      call: options.call,
      useCodeData: options.useCodeData,
      captureStdout: options.captureStdout,
    },
    options.timeoutMs,
  );
  return payload.result;
}

export async function runDecodeWithStdout(
  code: string,
  data: unknown,
  options: Omit<DecodeRunOptions, "captureStdout"> = {},
): Promise<DecodeRunWithStdout> {
  const payload = await client.run<{ result: unknown }>(
    {
      code,
      data,
      preamble: options.preamble,
      call: options.call,
      useCodeData: options.useCodeData,
      captureStdout: true,
    },
    options.timeoutMs,
  );
  const envelope = payload.result;
  if (!envelope || typeof envelope !== "object") {
    throw new Error("Python 运行结果缺少 stdout 信封，请重新运行。");
  }
  const stdout = (envelope as { stdout?: unknown }).stdout;
  if (typeof stdout !== "string") {
    throw new Error("Python 运行结果缺少 stdout 文本，请重新运行。");
  }
  return { result: (envelope as { result?: unknown }).result, stdout };
}

export const BMP_HELPER = `def decode_bmp(data):
    width = data[18] + data[19] * 256 + data[20] * 65536 + data[21] * 16777216
    height = data[22] + data[23] * 256 + data[24] * 65536 + data[25] * 16777216
    if height >= 2147483648:
        height -= 4294967296
    top_down = height < 0
    height = abs(height)
    stride = (width * 3 + 3) // 4 * 4
    offset = data[10] + data[11] * 256 + data[12] * 65536 + data[13] * 16777216
    pixels = []
    for y in range(height):
        row = []
        for x in range(width):
            i = offset + y * stride + x * 3
            b, g, r = data[i], data[i + 1], data[i + 2]
            row.append([r, g, b])
        pixels.append(row)
    if not top_down:
        pixels.reverse()
    return pixels
`;

export const REPAIR_HELPER = `def read_int(data, start, signed=False):
    value = (
        data[start]
        + data[start + 1] * 256
        + data[start + 2] * 65536
        + data[start + 3] * 16777216
    )
    if signed and value >= 2147483648:
        value -= 4294967296
    return value
`;
