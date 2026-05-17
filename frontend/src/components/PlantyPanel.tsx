import { useState, useRef, useEffect, useCallback } from 'react';

// ── Quick action types + button row ─────────────────────────────────────────
type QuickActionKind =
  | 'fix-error'
  | 'explain'
  | 'improve'
  | 'professional'
  | 'to-mermaid'
  | 'from-mermaid'
  | 'from-code';

const QUICK_ACTIONS: Array<{ kind: QuickActionKind; icon: string; label: string; title: string; needsSource: boolean }> = [
  { kind: 'fix-error',    icon: '🩹', label: 'Fix error',     title: 'Ask Planty to fix the last render error',               needsSource: true  },
  { kind: 'explain',      icon: '💡', label: 'Explain',       title: 'Explain what this diagram does in plain language',      needsSource: true  },
  { kind: 'improve',      icon: '✨', label: 'Improve',       title: 'Improve the layout / readability',                       needsSource: true  },
  { kind: 'professional', icon: '👔', label: 'Professional',  title: 'Apply a corporate-style theme + clean up labels',       needsSource: true  },
  { kind: 'to-mermaid',   icon: '↪',  label: 'To Mermaid',    title: 'Convert this PlantUML to equivalent Mermaid syntax',    needsSource: true  },
  { kind: 'from-mermaid', icon: '↩',  label: 'From Mermaid',  title: 'Convert the current source (Mermaid) to PlantUML',      needsSource: true  },
  { kind: 'from-code',    icon: '🧬', label: 'From code',     title: 'Generate a class diagram from code in the editor',      needsSource: true  },
];

function PlantyQuickActions({
  hasSource, lastRenderError, streaming, onAction,
}: {
  hasSource: boolean;
  lastRenderError?: { error: string; line?: number } | null;
  streaming: boolean;
  onAction: (kind: QuickActionKind) => void;
}) {
  return (
    <div className="planty-quick-actions" role="toolbar" aria-label="Planty quick actions">
      {QUICK_ACTIONS.map(a => {
        // "Fix error" only useful when the renderer just complained; hide it otherwise.
        if (a.kind === 'fix-error' && !lastRenderError) return null;
        const disabled = streaming || (a.needsSource && !hasSource);
        return (
          <button
            key={a.kind}
            type="button"
            className="planty-quick-btn"
            disabled={disabled}
            title={a.title}
            onClick={() => onAction(a.kind)}
          >
            <span className="planty-quick-icon">{a.icon}</span>
            <span>{a.label}</span>
          </button>
        );
      })}
    </div>
  );
}
// ────────────────────────────────────────────────────────────────────────────

interface Props {
  source: string;
  onApplyDiagram: (newSource: string) => void;
  onClose: () => void;
  /** Most recent render error to optionally pass as context */
  lastRenderError?: { error: string; line?: number; details?: string } | null;
  mode?: 'sidebar' | 'floating';
  /** True if the current user has admin/planty_enabled — they get server providers. */
  hasServerAccess?: boolean;
}

interface Message {
  role: 'user' | 'assistant';
  content: string;
}

type Provider = 'ollama' | 'gemini' | 'groq' | 'openai';
interface ProviderInfo {
  id: Provider;
  label: string;
  available: boolean;
  default_model: string;
  byok_eligible?: boolean;
  server_configured?: boolean;
  free_key_url?: string;
}

const KEY_HINTS: Partial<Record<Provider, { placeholder: string; signup: string; steps: string[]; freeTier: string }>> = {
  groq: {
    placeholder: 'gsk_… your Groq key',
    signup: 'https://console.groq.com/keys',
    steps: [
      'Visit console.groq.com — sign in with Google (free).',
      'Click "Create API Key", name it anything.',
      'Copy the gsk_… key and paste it here.',
    ],
    freeTier: 'Free tier: ~14k requests/day, fastest tokens/sec of any provider.',
  },
  gemini: {
    placeholder: 'AIza… your Google AI Studio key',
    signup: 'https://aistudio.google.com/app/apikey',
    steps: [
      'Visit aistudio.google.com/app/apikey — sign in with Google.',
      'Click "Create API key" and pick a Google Cloud project (or let it make one).',
      'Copy the AIza… key and paste it here.',
    ],
    freeTier: 'Free tier: 1500 requests/day on Gemini 2.0 Flash, 2M token context.',
  },
  openai: {
    placeholder: 'sk-… your OpenAI key',
    signup: 'https://platform.openai.com/api-keys',
    steps: [
      'Visit platform.openai.com/api-keys — sign in.',
      'Click "Create new secret key", name it.',
      'Copy the sk-… key and paste it here.',
    ],
    freeTier: 'Pay-as-you-go (no free tier). gpt-4o-mini is cheapest.',
  },
};

function extractDiagram(text: string): string | null {
  const match = text.match(/(@startuml[\s\S]*?@enduml|@startmindmap[\s\S]*?@endmindmap|@startgantt[\s\S]*?@endgantt|@startjson[\s\S]*?@endjson)/);
  return match ? match[1] : null;
}

export function PlantyPanel({ source, onApplyDiagram, onClose, lastRenderError, mode = 'sidebar', hasServerAccess = false }: Props) {
  const [input, setInput] = useState('');
  const [messages, setMessages] = useState<Message[]>([]);
  const [streaming, setStreaming] = useState(false);
  const [providers, setProviders] = useState<ProviderInfo[]>([]);
  // First-time default: BYOK guests start on Groq (fast + free), admins on Ollama
  // (typically self-hosted). The provider-load effect below will auto-switch if
  // the chosen one isn't actually usable by this user.
  const [provider, setProvider] = useState<Provider>(() => {
    const saved = localStorage.getItem('planty.provider') as Provider | null;
    if (saved) return saved;
    return hasServerAccess ? 'ollama' : 'groq';
  });
  const [models, setModels] = useState<string[]>([]);
  const [model, setModel] = useState<string>('');
  const [chatMode, setChatMode] = useState<'diagram' | 'qa'>('diagram');
  const [includeCurrent, setIncludeCurrent] = useState(true);
  const [includeError, setIncludeError] = useState(!!lastRenderError);
  // BYOK: per-provider user-supplied keys, stored only in localStorage.
  const [byokKeys, setByokKeys] = useState<Record<string, string>>(() => ({
    groq:   localStorage.getItem('planty.groq_key')   ?? '',
    gemini: localStorage.getItem('planty.gemini_key') ?? '',
    openai: localStorage.getItem('planty.openai_key') ?? '',
  }));
  const [showKey, setShowKey] = useState(false);
  const [showInstructions, setShowInstructions] = useState(false);
  const currentKey = byokKeys[provider] ?? '';
  function setCurrentKey(value: string) {
    setByokKeys(k => ({ ...k, [provider]: value }));
    localStorage.setItem(`planty.${provider}_key`, value);
  }
  const abortRef = useRef<AbortController | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);

  // Floating mode: drag from header + resize from corner.
  const [pos, setPos] = useState({ x: window.innerWidth - 400, y: window.innerHeight - 640 });
  const [size, setSize] = useState({ w: 380, h: 600 });
  const dragRef = useRef<{ x: number; y: number; ox: number; oy: number } | null>(null);
  const resizeRef = useRef<{ x: number; y: number; w: number; h: number } | null>(null);

  const onHeaderMouseDown = useCallback((e: React.MouseEvent) => {
    if (mode !== 'floating') return;
    if ((e.target as HTMLElement).closest('button, select, input')) return;
    dragRef.current = { x: e.clientX, y: e.clientY, ox: pos.x, oy: pos.y };
    const onMove = (ev: MouseEvent) => {
      if (!dragRef.current) return;
      setPos({
        x: Math.max(0, Math.min(window.innerWidth - 100, dragRef.current.ox + ev.clientX - dragRef.current.x)),
        y: Math.max(0, Math.min(window.innerHeight - 60, dragRef.current.oy + ev.clientY - dragRef.current.y)),
      });
    };
    const onUp = () => {
      dragRef.current = null;
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  }, [mode, pos.x, pos.y]);

  const onResizeMouseDown = useCallback((e: React.MouseEvent) => {
    if (mode !== 'floating') return;
    e.stopPropagation();
    resizeRef.current = { x: e.clientX, y: e.clientY, w: size.w, h: size.h };
    const onMove = (ev: MouseEvent) => {
      if (!resizeRef.current) return;
      setSize({
        w: Math.max(280, resizeRef.current.w + ev.clientX - resizeRef.current.x),
        h: Math.max(320, resizeRef.current.h + ev.clientY - resizeRef.current.y),
      });
    };
    const onUp = () => {
      resizeRef.current = null;
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  }, [mode, size.w, size.h]);

  // Persist provider choice.
  useEffect(() => { localStorage.setItem('planty.provider', provider); }, [provider]);

  // Load provider list once. Auto-switch off providers that this user
  // can't actually use (e.g. Ollama for a BYOK guest with no server access).
  useEffect(() => {
    fetch('/api/planty/providers')
      .then(r => r.ok ? r.json() : { providers: [] })
      .then(d => {
        const list: ProviderInfo[] = d.providers ?? [];
        setProviders(list);
        // What providers can the CURRENT user actually use?
        const usable = list.filter(p =>
          p.available && (hasServerAccess ? true : (p.id !== 'ollama' && p.byok_eligible)),
        );
        const current = usable.find(p => p.id === provider);
        if (!current) {
          // Prefer Groq for BYOK users (free + fast). Fall back to first usable.
          const preferred: Provider[] = ['groq', 'gemini', 'openai', 'ollama'];
          const pick = preferred.map(id => usable.find(p => p.id === id)).find(Boolean);
          if (pick) setProvider(pick.id);
          else if (usable.length) setProvider(usable[0].id);
        }
      })
      .catch(() => {});
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Load models for the active provider. Prefer per-provider defaults
  // (e.g. Groq → qwen3-32b) when the user hasn't saved a choice yet.
  useEffect(() => {
    fetch(`/api/planty/models?provider=${provider}`)
      .then(r => r.ok ? r.json() : { models: [] })
      .then(d => {
        const list: string[] = d.models ?? [];
        setModels(list);
        const saved = localStorage.getItem(`planty.model.${provider}`);
        if (saved && list.includes(saved)) {
          setModel(saved);
          return;
        }
        // Per-provider preferred default model. First match wins.
        const PREFERRED: Record<string, string[]> = {
          groq: ['qwen3-32b', 'qwen-3-32b', 'qwen/qwen3-32b'],
          gemini: ['gemini-2.0-flash', 'gemini-1.5-flash'],
          openai: ['gpt-4o-mini', 'gpt-4o'],
        };
        const preferred = PREFERRED[provider] ?? [];
        const exact = preferred.find(p => list.includes(p));
        if (exact) { setModel(exact); return; }
        const substringMatch = list.find(m => preferred.some(p => m.toLowerCase().includes(p.toLowerCase())));
        if (substringMatch) { setModel(substringMatch); return; }
        if (list.length) setModel(list[0]);
        else setModel('');
      })
      .catch(() => { setModels([]); setModel(''); });
  }, [provider]);

  useEffect(() => {
    if (model) localStorage.setItem(`planty.model.${provider}`, model);
  }, [provider, model]);

  useEffect(() => {
    if (scrollRef.current) scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
  }, [messages]);

  useEffect(() => {
    return () => { abortRef.current?.abort(); };
  }, []);

  async function handleSend() {
    return sendPrompt(input.trim(), { clearInput: true });
  }

  // Dispatch a quick-action button click to the right prompt template. All
  // actions force diagram mode so the model knows to emit a @startuml block
  // we can later apply via the "Apply" button.
  function runQuickAction(kind: QuickActionKind) {
    const promptMap: Record<QuickActionKind, string> = {
      'fix-error':    "Fix the PlantUML below. Explain what was wrong in one sentence, then output the corrected diagram in a @startuml block.",
      'explain':      "Explain in plain language what the PlantUML diagram below represents. Cover: diagram type, the actors/components involved, and the main flow. No code block.",
      'improve':      "Rewrite the PlantUML below for a cleaner, more readable Graphviz layout. Add `skinparam linetype ortho` if it helps. Keep the same semantics. Output the improved diagram in a @startuml block.",
      'professional': "Rewrite the PlantUML below in a corporate / report-ready style. Use a calm <style> block (modern CSS form, not skinparam). Improve label wording. Same semantics. Output a single @startuml block.",
      'to-mermaid':   "Convert the PlantUML diagram below to equivalent Mermaid syntax. Output ONLY the Mermaid code, no @startuml wrapper.",
      'from-mermaid': "The block below is Mermaid syntax. Convert it to equivalent PlantUML. Output a single @startuml...@enduml block.",
      'from-code':    "Given the code below, generate a class diagram capturing the main classes / interfaces and their relationships. Output a single @startuml...@enduml class diagram.",
    };
    const prompt = promptMap[kind];
    // For all actions the current source is the input. We force includeSource
    // so the model always sees it even if the user disabled the toggle.
    sendPrompt(prompt, { forceMode: 'diagram', includeSource: true });
  }

  // Shared send path so quick-action buttons can dispatch a prompt without
  // touching the input field. handleSend just calls this with the input value.
  // `overrides.mode` forces a specific chat mode (e.g. quick actions always
  // want 'diagram' regardless of the current toggle).
  async function sendPrompt(
    msg: string,
    overrides: { clearInput?: boolean; forceMode?: 'diagram' | 'chat'; includeSource?: boolean } = {},
  ) {
    if (!msg || streaming) return;
    if (overrides.clearInput) setInput('');
    const userMsg: Message = { role: 'user', content: msg };
    setMessages(m => [...m, userMsg, { role: 'assistant', content: '' }]);
    setStreaming(true);
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    const effectiveMode = overrides.forceMode ?? (chatMode === 'qa' ? 'chat' : 'diagram');
    const includeSourceFlag = overrides.includeSource ?? (includeCurrent && chatMode === 'diagram');
    try {
      const resp = await fetch('/api/planty/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: ctrl.signal,
        body: JSON.stringify({
          message: msg,
          context: includeSourceFlag ? source : undefined,
          error: includeError && lastRenderError ? `${lastRenderError.error}${lastRenderError.line ? ` (line ${lastRenderError.line})` : ''}` : undefined,
          history: messages,
          provider,
          model: model || undefined,
          mode: effectiveMode,
          api_key: provider !== 'ollama' && byokKeys[provider] ? byokKeys[provider] : undefined,
        }),
      });
      if (!resp.ok) {
        const text = await resp.text();
        setMessages(m => {
          const next = [...m];
          next[next.length - 1] = { role: 'assistant', content: `Error: ${text || resp.statusText}` };
          return next;
        });
        return;
      }
      const reader = resp.body?.getReader();
      if (!reader) return;
      const decoder = new TextDecoder();
      let buf = '';
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        buf += decoder.decode(value, { stream: true });
        const lines = buf.split('\n\n');
        buf = lines.pop() ?? '';
        for (const line of lines) {
          if (!line.startsWith('data: ')) continue;
          const data = line.slice(6).trim();
          if (data === '[DONE]') continue;
          try {
            const parsed = JSON.parse(data);
            if (parsed.token) {
              setMessages(m => {
                const next = [...m];
                next[next.length - 1] = { role: 'assistant', content: next[next.length - 1].content + parsed.token };
                return next;
              });
            } else if (parsed.error) {
              setMessages(m => {
                const next = [...m];
                next[next.length - 1] = { role: 'assistant', content: `Error: ${parsed.error}` };
                return next;
              });
            }
          } catch {
            // skip malformed
          }
        }
      }
    } catch (err) {
      if ((err as Error).name !== 'AbortError') {
        setMessages(m => {
          const next = [...m];
          next[next.length - 1] = { role: 'assistant', content: `Error: ${(err as Error).message}` };
          return next;
        });
      }
    } finally {
      setStreaming(false);
      abortRef.current = null;
    }
  }

  function handleApplyLastResponse() {
    const last = [...messages].reverse().find(m => m.role === 'assistant');
    if (!last) return;
    const diagram = extractDiagram(last.content);
    if (diagram) {
      onApplyDiagram(diagram);
    }
  }

  function handleStop() {
    abortRef.current?.abort();
  }

  function handleKeyDown(e: React.KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
      e.preventDefault();
      handleSend();
    }
  }

  const floatingStyle: React.CSSProperties | undefined = mode === 'floating'
    ? { left: pos.x, top: pos.y, width: size.w, height: size.h, right: 'auto', bottom: 'auto' }
    : undefined;

  return (
    <aside className={`planty-panel ${mode === 'floating' ? 'floating' : 'sidebar'}`} style={floatingStyle}>
      <div className="planty-header" onMouseDown={onHeaderMouseDown} style={mode === 'floating' ? { cursor: 'move' } : undefined}>
        <span className="planty-title">🌱 Planty</span>
        <div className="planty-mode-toggle">
          <button className={chatMode === 'diagram' ? 'active' : ''} onClick={() => setChatMode('diagram')} disabled={streaming}>Diagram</button>
          <button className={chatMode === 'qa' ? 'active' : ''} onClick={() => setChatMode('qa')} disabled={streaming}>Q&amp;A</button>
        </div>
        <button className="modal-close" onClick={onClose} title="Close Planty">×</button>
      </div>
      <div className="planty-subheader">
        <select
          className="planty-provider"
          value={provider}
          onChange={e => setProvider(e.target.value as Provider)}
          disabled={streaming}
          title="AI provider"
        >
          {providers.length === 0 && <option value={provider}>{provider}</option>}
          {providers
            // BYOK-only guests (no server access) don't see Ollama — it's local-only.
            // They also don't see providers that aren't BYOK-eligible.
            .filter(p => hasServerAccess ? true : (p.id !== 'ollama' && p.byok_eligible))
            .map(p => (
              <option key={p.id} value={p.id} disabled={!p.available}>
                {p.label}{p.available ? '' : ' (not configured)'}
              </option>
            ))}
        </select>
        <select
          className="planty-model"
          value={model}
          onChange={e => setModel(e.target.value)}
          disabled={streaming}
          title="Model"
        >
          {models.length === 0 && <option value="">default</option>}
          {models.map(m => <option key={m} value={m}>{m}</option>)}
        </select>
      </div>
      {provider !== 'ollama' && KEY_HINTS[provider] && (() => {
        const p = providers.find(x => x.id === provider);
        // Hide the BYOK row when the server has credentials AND the user has server access.
        // Otherwise (BYOK guest, or admin who explicitly picks a server-less provider like OpenAI) show it.
        if (hasServerAccess && p?.server_configured) return null;
        return (
        <>
          <div className="planty-byok-row">
            <input
              type={showKey ? 'text' : 'password'}
              className="planty-byok-input"
              placeholder={`${KEY_HINTS[provider]!.placeholder} (stays in this browser)`}
              value={currentKey}
              onChange={e => setCurrentKey(e.target.value)}
              spellCheck={false}
              autoComplete="off"
            />
            <button className="btn sm" onClick={() => setShowKey(s => !s)} title={showKey ? 'Hide' : 'Show'}>{showKey ? '🙈' : '👁'}</button>
            {currentKey && <button className="btn sm danger" onClick={() => setCurrentKey('')} title="Clear stored key">×</button>}
            <button className="btn sm" onClick={() => setShowInstructions(s => !s)} title="How to get a key">?</button>
          </div>
          {showInstructions && (
            <div className="planty-byok-instructions">
              <strong>How to get a {provider === 'gemini' ? 'Google AI Studio' : provider === 'groq' ? 'Groq' : 'OpenAI'} API key:</strong>
              <ol>
                {KEY_HINTS[provider]!.steps.map((s, i) => <li key={i}>{s}</li>)}
              </ol>
              <p className="planty-byok-free">💡 {KEY_HINTS[provider]!.freeTier}</p>
              <p>
                <a href={KEY_HINTS[provider]!.signup} target="_blank" rel="noopener noreferrer">
                  Open {provider === 'gemini' ? 'Google AI Studio' : provider === 'groq' ? 'Groq Console' : 'OpenAI dashboard'} ↗
                </a>
              </p>
              <small>Your key is saved only in this browser's localStorage. It's forwarded to {provider} via this server but not stored anywhere on the server.</small>
            </div>
          )}
        </>
        );
      })()}

      <div className="planty-messages" ref={scrollRef}>
        {messages.length === 0 && (
          <div className="planty-empty">
            <p>Hi! I'm Planty. I can generate or fix PlantUML diagrams for you.</p>
            <p style={{ fontSize: 12, color: 'var(--text-3)' }}>
              Try: <em>"Add a database to the sequence"</em> or <em>"Convert this to a class diagram"</em>.
            </p>
          </div>
        )}
        {messages.map((m, i) => (
          <div key={i} className={`planty-msg ${m.role}`}>
            <div className="planty-msg-role">{m.role === 'user' ? 'You' : 'Planty'}</div>
            <pre className="planty-msg-content">{m.content}{streaming && i === messages.length - 1 ? '▍' : ''}</pre>
            {m.role === 'assistant' && !streaming && extractDiagram(m.content) && (
              <button
                className="btn sm primary"
                onClick={() => onApplyDiagram(extractDiagram(m.content)!)}
              >
                Apply to editor
              </button>
            )}
          </div>
        ))}
      </div>

      <div className="planty-toolbar">
        <label className="planty-toggle">
          <input
            type="checkbox"
            checked={includeCurrent}
            onChange={e => setIncludeCurrent(e.target.checked)}
          />
          Include current diagram
        </label>
        {lastRenderError && (
          <label className="planty-toggle">
            <input
              type="checkbox"
              checked={includeError}
              onChange={e => setIncludeError(e.target.checked)}
            />
            Include render error
          </label>
        )}
      </div>

      {mode === 'floating' && (
        <div className="planty-resize-handle" onMouseDown={onResizeMouseDown} title="Drag to resize" />
      )}

      <PlantyQuickActions
        hasSource={!!source.trim()}
        lastRenderError={lastRenderError}
        streaming={streaming}
        onAction={runQuickAction}
      />

      <div className="planty-input-row">
        <textarea
          className="planty-input"
          placeholder="Ask Planty… (Cmd/Ctrl+Enter to send)"
          value={input}
          onChange={e => setInput(e.target.value)}
          onKeyDown={handleKeyDown}
          rows={3}
          disabled={streaming}
        />
        <div className="planty-actions">
          {streaming
            ? <button className="btn sm danger" onClick={handleStop}>Stop</button>
            : <button className="btn sm primary" onClick={handleSend} disabled={!input.trim()}>Send</button>}
          {messages.some(m => m.role === 'assistant' && extractDiagram(m.content)) && (
            <button className="btn sm" onClick={handleApplyLastResponse} disabled={streaming}>
              Apply last
            </button>
          )}
        </div>
      </div>
    </aside>
  );
}
