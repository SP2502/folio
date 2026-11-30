import { PROVIDERS, type AiProvider } from "./ai";
import { Icon } from "./icons";

const groups = [
  { label: "ChatGPT", options: ["chatgpt", "codex"] },
  { label: "Providers", options: ["gemini", "claude"] },
  { label: "API connections", options: ["openrouter", "custom"] },
] as const;

export function AiProviderSelect({ label, value, availability, disabled, onChange }: {
  label: string; value: AiProvider; availability?: Partial<Record<AiProvider, string>>; disabled?: boolean; onChange: (provider: AiProvider) => void;
}) {
  return (
    <span className="ai-provider-picker">
      <select className="ai-provider" aria-label={label} value={value} disabled={disabled}
        onChange={event => onChange(event.target.value as AiProvider)}>
        {groups.map(group => <optgroup key={group.label} label={group.label}>
          {group.options.map(id => <option key={id} value={id}>
            {id !== value && availability?.[id] ? PROVIDERS[id] + " · " + availability[id] : PROVIDERS[id]}
          </option>)}
        </optgroup>)}
      </select>
      <Icon name="chevronDown" size={14} />
    </span>
  );
}
