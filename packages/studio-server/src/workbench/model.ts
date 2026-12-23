import { existsSync } from "node:fs";
import { chmod, mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import type { ModelStatus } from "./types.js";

interface ModelConfig {
  baseUrl: string;
  model: string;
  apiKey: string;
}

export type MessagePart =
  | { type: "text"; text: string }
  | { type: "image_url"; image_url: { url: string } };

const DEFAULTS: ModelConfig = {
  baseUrl: "https://api.deepseek.com",
  model: "deepseek-flash",
  apiKey: "",
};
const TIMEOUT_MS = 90_000;

/** In the user's own settings folder, so the key can never be shared along with the videos. */
function configFile(): string {
  return (
    process.env.OMW_MODEL_CONFIG || join(homedir(), ".config", "open-media-workbench", "model.json")
  );
}

async function readConfig(): Promise<ModelConfig> {
  if (!existsSync(configFile())) return DEFAULTS;
  try {
    const raw = JSON.parse(await readFile(configFile(), "utf8")) as Partial<ModelConfig>;
    return {
      baseUrl: raw.baseUrl || DEFAULTS.baseUrl,
      model: raw.model || DEFAULTS.model,
      apiKey: raw.apiKey || "",
    };
  } catch {
    return DEFAULTS;
  }
}

/** Everything about the model except the key, which never leaves this file. */
export async function modelStatus(): Promise<ModelStatus> {
  const { baseUrl, model, apiKey } = await readConfig();
  return { configured: Boolean(apiKey), baseUrl, model };
}

/** Saves the settings once the service has answered with them. An empty key keeps the saved one. */
export async function saveModelConfig(input: Partial<ModelConfig>): Promise<ModelStatus> {
  const current = await readConfig();
  const baseUrl = (input.baseUrl?.trim() || current.baseUrl).replace(/\/+$/, "");
  if (!/^https?:\/\//.test(baseUrl)) throw new Error("接口地址要以 https:// 开头");
  const typedKey = input.apiKey?.trim() ?? "";
  // Otherwise changing the address alone would send the saved key to another service.
  if (!typedKey && baseUrl !== current.baseUrl) throw new Error("换了接口地址，要重新填写密钥");
  const next: ModelConfig = {
    baseUrl,
    model: input.model?.trim() || current.model,
    apiKey: typedKey || current.apiKey,
  };
  if (!next.apiKey) throw new Error("还没有填写密钥");
  await request(next, [{ type: "text", text: '返回 JSON：{"ok":true}' }]);
  await writeConfig(next);
  return modelStatus();
}

export async function forgetModelKey(): Promise<ModelStatus> {
  await writeConfig({ ...(await readConfig()), apiKey: "" });
  return modelStatus();
}

async function writeConfig(config: ModelConfig): Promise<void> {
  const file = configFile();
  await mkdir(dirname(file), { recursive: true, mode: 0o700 });
  const tmp = `${file}.${process.pid}.tmp`;
  await writeFile(tmp, `${JSON.stringify(config, null, 2)}\n`, { encoding: "utf8", mode: 0o600 });
  await chmod(tmp, 0o600);
  await rename(tmp, file);
}

function explain(status: number): string {
  if (status === 401 || status === 403) return "密钥不正确，或者没有权限使用这个模型";
  if (status === 402) return "模型服务的账户余额不足";
  if (status === 404) return "接口地址或模型名称不正确";
  if (status === 429) return "请求太频繁，过一会儿再试";
  return `模型服务暂时不能用（${status}）`;
}

async function request(config: ModelConfig, content: MessagePart[]): Promise<unknown> {
  const res = await fetch(`${config.baseUrl}/chat/completions`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${config.apiKey}` },
    body: JSON.stringify({
      model: config.model,
      messages: [{ role: "user", content }],
      response_format: { type: "json_object" },
    }),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  }).catch(() => {
    throw new Error("连不上模型服务，检查接口地址和网络");
  });
  if (!res.ok) throw new Error(explain(res.status));
  const body = (await res.json().catch(() => null)) as {
    choices?: Array<{ message?: { content?: string } }>;
  } | null;
  const text = body?.choices?.[0]?.message?.content ?? "";
  try {
    return JSON.parse(text.replace(/^\s*```(?:json)?|```\s*$/g, ""));
  } catch {
    throw new Error("模型返回的内容不完整，再试一次");
  }
}

/** Asks for one JSON answer. The caller checks its shape: a model can return anything. */
export async function askModel(content: MessagePart[]): Promise<unknown> {
  const config = await readConfig();
  if (!config.apiKey) throw new Error("还没有填写大模型的密钥，先到设置里填写");
  return request(config, content);
}
