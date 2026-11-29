import { useState } from "react";
import Icon from "./Icons.jsx";

export function short(value, head = 12) {
  if (!value) return "";
  const s = String(value);
  return s.length > head + 8 ? `${s.slice(0, head)}…${s.slice(-6)}` : s;
}

// Copies `text` to the clipboard; shows "Copied" for 1.5s.
export default function CopyButton({ text, label = "Copy", className = "btn small" }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      className={className}
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text);
          setCopied(true);
          setTimeout(() => setCopied(false), 1500);
        } catch {
          setCopied(false);
        }
      }}
    >
      <Icon name="copy" size={12} /> {copied ? "Copied" : label}
    </button>
  );
}
