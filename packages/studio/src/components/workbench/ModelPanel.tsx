import { CheckCircle, Sparkle } from "@phosphor-icons/react";
import { useState } from "react";
import { Button, cn } from "../ui";
import { fieldClass, Panel } from "./parts";
import { messageOf, wbPost, type ModelStatus, type Notice } from "./workbenchApi";

/** Optional: without a model every page still works, with the request copied to WorkBuddy instead. */
export function ModelPanel({
  model,
  onRefresh,
  onNotice,
}: {
  model: ModelStatus;
  onRefresh: () => Promise<void>;
  onNotice: Notice;
}) {
  const [baseUrl, setBaseUrl] = useState(model.baseUrl);
  const [name, setName] = useState(model.model);
  const [apiKey, setApiKey] = useState("");
  const [saving, setSaving] = useState(false);

  const send = async (body: Record<string, unknown>, done: string) => {
    setSaving(true);
    try {
      await wbPost("/model", body);
      setApiKey("");
      await onRefresh();
      onNotice(done, "success");
    } catch (err) {
      onNotice(messageOf(err), "error");
    } finally {
      setSaving(false);
    }
  };
  return (
    <Panel title="大模型" icon={Sparkle} className="shrink-0">
      <form
        className="space-y-3 p-4"
        onSubmit={(e) => {
          e.preventDefault();
          void send({ baseUrl, model: name, apiKey }, "已经连上大模型");
        }}
      >
        <p className="text-step-12 leading-relaxed text-text-muted">
          用来检查字幕错别字、写发布资料和画面说明。使用时，字幕、文稿和素材画面会发给下面填写的服务。
        </p>
        <ModelField label="接口地址" value={baseUrl} onChange={setBaseUrl} />
        <ModelField label="模型名称" value={name} onChange={setName} />
        <ModelField
          label="密钥"
          type="password"
          value={apiKey}
          placeholder={model.configured ? "已经保存在本机，不修改就留空" : "在模型服务的网站上创建"}
          onChange={setApiKey}
        />
        <div className="flex items-center gap-2">
          <Button type="submit" variant="primary" loading={saving}>
            {saving ? "正在连接" : "保存"}
          </Button>
          {model.configured && (
            <>
              <Button
                type="button"
                variant="ghost"
                disabled={saving}
                onClick={() => void send({ forget: true }, "已经删除本机保存的密钥")}
              >
                删除密钥
              </Button>
              <span className="ml-auto flex items-center gap-1 text-step-12 text-accent-ink">
                <CheckCircle size={14} weight="fill" aria-hidden /> 已填好
              </span>
            </>
          )}
        </div>
      </form>
    </Panel>
  );
}

function ModelField({
  label,
  value,
  type = "text",
  placeholder,
  onChange,
}: {
  label: string;
  value: string;
  type?: "text" | "password";
  placeholder?: string;
  onChange: (value: string) => void;
}) {
  return (
    <label className="block space-y-1 text-step-12 font-medium text-text-2">
      <span className="block">{label}</span>
      <input
        type={type}
        autoComplete="off"
        value={value}
        placeholder={placeholder}
        onChange={(e) => onChange(e.target.value)}
        className={cn(fieldClass, "h-ctl font-normal")}
      />
    </label>
  );
}
