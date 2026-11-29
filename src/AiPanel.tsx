import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { Icon } from "./icons";
import { copyText } from "./clipboard";
import type { PDFDocumentProxy } from "./pdf";
import { getAiHistory, saveAiHistory } from "./recent";
import { ContextError, MAX_QUESTION, planContext, queryStrategy, type EvidenceReference, type EvidenceRegistry, type SelectedPassage } from "./lib/ai-context/planner";
import { AGY_URL, CLAUDE_CODE_URL, CODEX_URL, savedGeminiMode, savedProvider, saveAiPreference, signInChatGPT, subscribeAiPreferences, USAGE_URL } from "./ai";
import { Modal } from "./Dialogs";
import { AiProviderSelect } from "./AiProviderSelect";
import { AiSources } from "./AiSources";
import { AiThinking, AI_THINKING_DONE_MS, type AiThinkingPhase } from "./AiThinking";
import { useAiWidth } from "./useAiWidth";
import { readSetting } from "./preferences";

const AiMarkdown = lazy(() => import("./AiMarkdown").then((module) => ({ default: module.AiMarkdown })));

export interface AiContext {
  text: string;
  page: number;
  passages?: SelectedPassage[];
}

interface Message extends AiMessage {
  context?: AiContext;
  evidence?: EvidenceRegistry;
  notice?: string;
  scopePage?: number;
  error?: { message: string; code?: string; link?: string };
}

const CLAUDE_MODELS = [
  { id: "", name: "Default model" },
  { id: "sonnet", name: "Sonnet" },
  { id: "opus", name: "Opus" },
  { id: "haiku", name: "Haiku" },
];

// Keep partial replies and provider errors when the panel closes. Protected documents are session-only.
const conversations = new Map<string, { messages: Message[]; generation: number; persist: boolean }>();
let lastChatClear = 0;
export function forgetClearedChats(generation: number) {
  lastChatClear = Math.max(lastChatClear, generation);
  for (const [id, chat] of conversations) {
    if (chat.persist && chat.generation < generation) conversations.delete(id);
  }
}

function rememberChat(id: string, persist: boolean, messages: Message[], generation: number) {
  if (!persist || generation >= lastChatClear) conversations.set(id, { messages, generation, persist });
}

function CopyResponse({ text }: { text: string }) {
  const [label, setLabel] = useState("Copy response");
  useEffect(() => {
    if (label === "Copy response") return;
    const timer = window.setTimeout(() => setLabel("Copy response"), 2200);
    return () => window.clearTimeout(timer);
  }, [label]);

  return (
    <button className="link small copy-response" title="Copy response as Markdown"
      onClick={async () => setLabel(await copyText(text) ? "Copied" : "Copy failed")}>
      <Icon name={label === "Copied" ? "check" : "copy"} size={13} />
      <span aria-live="polite">{label}</span>
    </button>
  );
}

// Failed and empty answers aren't kept.
const storedMessages = (messages: Message[]) =>
  messages.filter((m) => !m.error && m.content).map(({ error: _error, ...message }) => message);

function NewConversationDialog({ onCancel, onConfirm }: { onCancel: () => void; onConfirm: () => void }) {
  return <div onMouseDownCapture={event => {
    // The backdrop closes on mousedown; its default action must not blur the restored button.
    if (event.target === event.currentTarget.querySelector(".modal-backdrop")) event.preventDefault();
  }} onKeyDown={event => {
    event.stopPropagation();
    if (event.key === "Escape") { event.preventDefault(); onCancel(); }
    if (event.key !== "Tab") return;
    const buttons = event.currentTarget.querySelectorAll<HTMLButtonElement>("button");
    const first = buttons[0], last = buttons[buttons.length - 1];
    if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
    else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
  }}>
    <Modal title="Start a new conversation?" onClose={onCancel}>
      <div className="password-form">
        <p>The current conversation for this document will be deleted. This cannot be undone.</p>
        <div className="form-actions">
          <button className="btn ghost" autoFocus onClick={onCancel}>Cancel</button>
          <button className="btn primary" onClick={onConfirm}>Delete conversation</button>
        </div>
      </div>
    </Modal>
  </div>;
}

interface Props {
  pdf: PDFDocumentProxy;
  docId: string;
  revision: string;
  currentPage: number;
  /** Save the conversation with the document (off for password-protected documents). */
  persist: boolean;
  docName: string;
  context: AiContext | null;
  onClearContext: () => void;
  onGoToPage: (n: number) => void;
  onGoToSource: (source: EvidenceReference) => Promise<boolean>;
  onSettings: () => void;
  onClose: () => void;
}

export function AiPanel({ pdf, docId, revision, currentPage, persist, docName, context, onClearContext, onGoToPage, onGoToSource, onSettings, onClose }: Props) {
  const ai = window.folioDesktop?.ai;
  const [status, setStatus] = useState<AiStatus | null>(null);
  const provider = useSyncExternalStore(subscribeAiPreferences, savedProvider);
  const geminiMode = useSyncExternalStore(subscribeAiPreferences, savedGeminiMode);
  const askProvider = provider === "gemini" && geminiMode === "agy" ? "agy" : provider;
  const keyRevision = useSyncExternalStore(subscribeAiPreferences, () => readSetting("folio:ai-key-revision"));
  const [models, setModels] = useState<{ id: string; name: string }[]>([]);
  const agyModels = useMemo(() => [{ id: "", name: "Default model" }, ...(status?.agy?.models ?? [])], [status?.agy?.models]);
  const modelKey = `folio:ai-model:${askProvider}`;
  const savedModel = useSyncExternalStore(subscribeAiPreferences, () => readSetting(modelKey) ?? "");
  const model = askProvider === "chatgpt" && models.length && !models.some(m => m.id === savedModel) ? models[0].id
    : askProvider === "agy" && savedModel && !agyModels.some(m => m.id === savedModel) ? "" : savedModel;
  const [messages, setMessages] = useState<Message[]>(() => conversations.get(docId)?.messages ?? []);
  const [input, setInput] = useState("");
  const [pageOnly, setPageOnly] = useState(false);
  const [showLatest, setShowLatest] = useState(false);
  const [completed, setCompleted] = useState(false);
  const [activeSource, setActiveSource] = useState<{ turn: number; id: string; status: string }>();
  const sourceRequest = useRef(0);
  const width = useAiWidth();
  const follow = useRef(true);
  const conversation = useRef<HTMLDivElement>(null);
  const stopping = useRef(false);
  const lastAttempt = useRef("");
  const [busy, setBusy] = useState<string | null>(null);
  const [signingIn, setSigningIn] = useState(false);
  const [setupError, setSetupError] = useState<string | null>(null);
  const [confirmNew, setConfirmNew] = useState(false);
  const busyRef = useRef<string | null>(null);
  const preparing = useRef<AbortController | null>(null);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const newConversationRef = useRef<HTMLButtonElement>(null);
  const cancelNew = () => { setConfirmNew(false); newConversationRef.current?.focus(); };

  // Each panel is mounted for one PDF revision.
  const [generation, setGeneration] = useState<number | null>(() => conversations.get(docId)?.generation ?? (persist ? null : 0));
  const loaded = generation !== null;
  useEffect(() => {
    if (loaded) return;
    let cancelled = false;
    void getAiHistory(docId).then(({ messages, generation }) => {
      if (cancelled) return;
      setMessages(messages);
      setGeneration(generation);
    });
    return () => { cancelled = true; };
  }, [docId, loaded]);
  useEffect(() => {
    if (generation === null) return;
    rememberChat(docId, persist, messages, generation);
    // Save once an answer has finished (not on every streamed word).
    if (persist && !busy) void saveAiHistory(docId, storedMessages(messages), generation);
  }, [docId, messages, busy, generation, persist]);
  useEffect(() => {
    let current = true;
    void ai?.status().then(value => { if (current) setStatus(value); }).catch(() => { if (current) setSetupError("Couldn't check AI connections."); });
    return () => { current = false; };
  }, [ai, keyRevision]);
  useEffect(() => { if (context) inputRef.current?.focus(); }, [context]);

  // ChatGPT's model list depends on the signed-in account.
  const chatgptConnected = !!status?.chatgpt.connected;
  useEffect(() => {
    setSetupError(null);
    if (!ai || provider !== "chatgpt" || !chatgptConnected) return;
    let current = true;
    void ai.chatgptModels().then((result) => {
      if (!current) return;
      if (!result.ok) {
        if (result.code === "signed_out") void ai.status().then(setStatus);
        setSetupError(result.error ?? null);
        return;
      }
      setModels(result.models ?? []);
    });
    return () => { current = false; };
  }, [ai, provider, chatgptConnected]);

  // Stream answers into the last assistant message.
  useEffect(() => {
    if (!ai) return;
    return ai.onEvent((event) => {
      if (event.id !== busyRef.current) return;
      setMessages((list) => {
        const next = list.slice();
        const last = next[next.length - 1];
        if (!last || last.role !== "assistant") return list;
        if (event.type === "delta") next[next.length - 1] = { ...last, content: last.content + (event.text ?? "") };
        if (event.type === "error") next[next.length - 1] = { ...last, error: { message: event.message ?? "Something went wrong.", code: event.code, link: event.link } };
        return next;
      });
      if (event.type !== "delta") {
        busyRef.current = null;
        setBusy(null);
        if (event.type === "error") setInput(draft => draft || lastAttempt.current);
        if (event.type === "done" && !stopping.current) setCompleted(true);
        if (event.code === "cli_auth") void ai.status().then(setStatus);
        if (event.code === "signed_out") void ai.status().then(setStatus);
      }
    });
  }, [ai]);

  const jumpToLatest = useCallback(() => {
    const list = listRef.current;
    if (list) list.scrollTop = list.scrollHeight;
    follow.current = true;
    setShowLatest(false);
  }, []);
  useEffect(() => {
    const content = conversation.current;
    if (!content) return;
    const observer = new ResizeObserver(() => {
      const list = listRef.current;
      if (!list) return;
      if (follow.current) jumpToLatest();
      else setShowLatest(list.scrollHeight - list.scrollTop - list.clientHeight > 50);
    });
    observer.observe(content);
    return () => observer.disconnect();
  }, [jumpToLatest]);

  useEffect(() => {
    if (!completed) return;
    const timer = window.setTimeout(() => setCompleted(false), AI_THINKING_DONE_MS);
    return () => window.clearTimeout(timer);
  }, [completed]);

  const openSource = async (source: EvidenceReference, turn: number) => {
    follow.current = false;
    const request = ++sourceRequest.current;
    setActiveSource({ turn, id: source.id, status: "Opening page " + source.page + "…" });
    const found = await onGoToSource(source);
    if (request === sourceRequest.current) {
      setActiveSource({ turn, id: source.id, status: found ? "Passage highlighted on page " + source.page
        : "Opened page " + source.page + ". Exact passage location unavailable." });
    }
  };

  const connected = {
    chatgpt: chatgptConnected,
    codex: !!status?.codex?.ready,
    claude: !!status?.claude.installed && status.claude.loggedIn,
    agy: !!status?.agy?.installed && !!status.agy.loggedIn,
    gemini: !!status?.gemini?.configured && !!model,
    openrouter: !!status?.openrouter?.configured && !!model,
    custom: !!status?.custom?.configured && !!model,
  };
  const ready = loaded && connected[askProvider];

  // Closing the panel, entering focus mode, or opening another document ends an answer in progress the way Stop does.
  // Otherwise it keeps running unseen, holds one of the two answers allowed at a time, and comes back never finishing.
  const messagesRef = useRef(messages);
  messagesRef.current = messages;
  useEffect(() => () => {
    preparing.current?.abort();
    preparing.current = null;
    const id = busyRef.current;
    if (!id) return;
    busyRef.current = null;
    void ai?.cancel(id);
    const list = messagesRef.current;
    const last = list[list.length - 1];
    const kept = last?.role === "assistant" && !last.content && !last.error ? list.slice(0, -1) : list;
    if (generation !== null) {
      rememberChat(docId, persist, kept, generation);
      if (persist) void saveAiHistory(docId, storedMessages(kept), generation);
    }
  }, [ai, docId, persist, generation]);
  const stop = () => {
    if (!busy) return;
    stopping.current = true;
    if (!preparing.current) { void ai?.cancel(busy); return; }
    preparing.current.abort();
    preparing.current = null;
    setProgress(null);
    busyRef.current = null;
    setBusy(null);
    setMessages(list => list.slice(0, -1));
  };

  const send = useCallback(async (question: string, previous?: number) => {
    const earlier = previous === undefined ? undefined : messages[previous - 1];
    const selection = earlier ? earlier.context : context ?? undefined;
    const scopePage = earlier ? earlier.scopePage : pageOnly && !selection ? currentPage : undefined;
    const localCount = queryStrategy(question, selection, scopePage).scope === "count";
    if (!ai || !loaded || !question.trim() || busyRef.current || (!ready && !localCount)) return;
    const turn: Message = { role: "user", content: question.trim(), ...(selection ? { context: selection } : {}),
      ...(scopePage ? { scopePage } : {}) };
    const previousTurns = previous === undefined ? messages : messages.slice(0, previous - 1);
    const history = previousTurns.filter(m => !m.error && m.content);
    const id = crypto.randomUUID();
    const controller = new AbortController();
    preparing.current = controller;
    busyRef.current = id;
    stopping.current = false;
    lastAttempt.current = turn.content;
    sourceRequest.current++;
    setActiveSource(undefined);
    setCompleted(false);
    setBusy(id);
    follow.current = true;
    setMessages([...previousTurns, turn, { role: "assistant", content: "" }]);
    if (previous === undefined) {
      setInput("");
      onClearContext();
    } else {
      setInput(draft => draft === question ? "" : draft);
    }
    try {
      if (!selection) setProgress({ done: 0, total: scopePage ? 1 : pdf.numPages });
      const plan = await planContext({ pdf, name: docName, provider: askProvider, question: turn.content, history,
        selection, currentPage: scopePage, signal: controller.signal, progress: (done, total) => setProgress({ done, total }) });
      if (busyRef.current !== id || controller.signal.aborted) return;
      preparing.current = null;
      setProgress(null);
      if ("answer" in plan) {
        setMessages(list => [...list.slice(0, -1), { role: "assistant", content: plan.answer, notice: plan.notice }]);
        busyRef.current = null;
        setBusy(null);
        setCompleted(true);
        return;
      }
      setMessages(list => [...list.slice(0, -1), { role: "assistant", content: "",
        evidence: { revision, sources: plan.document.evidence }, notice: plan.notice }]);
      await ai.ask({ id, provider: askProvider, model, document: plan.document, messages: plan.messages });
    } catch (error) {
      if (busyRef.current !== id) return;
      preparing.current = null;
      busyRef.current = null;
      setBusy(null);
      setProgress(null);
      setInput(draft => draft || turn.content);
      setMessages(list => [...list.slice(0, -1), { role: "assistant", content: "", error: {
        message: error instanceof ContextError ? error.message : "Folio couldn't send that question.",
      } }]);
    }
  }, [ai, pdf, context, currentPage, pageOnly, messages, askProvider, model, docName, revision, onClearContext, ready, loaded]);

  const signIn = async () => {
    if (!ai) return;
    setSigningIn(true);
    setSetupError(null);
    const result = await signInChatGPT(ai);
    setSigningIn(false);
    setSetupError(result.error);
    setStatus(result.status);
  };

  const canAsk = ready || queryStrategy(input, context, pageOnly ? currentPage : undefined).scope === "count";
  const placeholder = context ? "Ask about the selected passage…" : pageOnly ? "Ask about this page…"
    : ready ? "Ask about this document…" : "Connect a provider or count a quoted term…";
  const hasReply = !!messages.at(-1)?.content.trim();
  const phase: AiThinkingPhase = busy ? progress ? "reading" : preparing.current ? "preparing" : hasReply ? "writing" : "waiting"
    : completed && hasReply ? "done" : "idle";

  return (
    <aside className="ai-panel" aria-label="Ask AI" style={width.style}>
      <div className="ai-resize" {...width.handle} />
      <header className="ai-head">
        <h2 className="ai-title">Ask AI</h2>
        <div className="ai-head-actions">
          {messages.length > 2 && <button className="pill-btn" aria-label="Earlier messages" title="Earlier messages" onClick={() => {
            const list = listRef.current;
            if (list) { follow.current = false; list.scrollTop = 0; setShowLatest(true); }
          }}><Icon name="history" size={15} /></button>}
          <button ref={newConversationRef} className="pill-btn" title="New conversation" aria-label="New conversation" disabled={!messages.length || !!busy} onClick={() => setConfirmNew(true)}>
            <Icon name="plus" size={15} />
          </button>
          <button className="pill-btn" title="Close" aria-label="Close Ask AI" onClick={onClose}>
            <Icon name="close" size={15} />
          </button>
        </div>
      </header>

      {ai && <div className="ai-toolbar">
        <AiProviderSelect label="AI provider" value={provider} disabled={!!busy} onChange={next => saveAiPreference("folio:ai-provider", next)} />
        <span className="ai-connection">{!status ? "Checking…" : connected[askProvider] ? "Connected" : "Setup needed"}</span>
        <button type="button" className="pill-btn" aria-label="Ask AI settings" title="Ask AI settings" onClick={onSettings}>
          <Icon name="settings" size={15} />
        </button>
      </div>}

        {ready && (
          <div className="ai-meta">
            {askProvider === "codex" ? null : askProvider === "gemini" || askProvider === "openrouter" || askProvider === "custom" ? <button className="link small router-model-link" title={model} onClick={onSettings}>{model}</button> :
            <select value={model} onChange={(e) => saveAiPreference(modelKey, e.target.value)} aria-label="Model">
              {(askProvider === "chatgpt" ? models : askProvider === "agy" ? agyModels : CLAUDE_MODELS).map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
            </select>}
            {askProvider === "chatgpt" ? (
              <span>Using ChatGPT plan · <a href={USAGE_URL} target="_blank" rel="noreferrer">Manage usage</a></span>
            ) : askProvider === "codex" ? <span>Using terminal sign-in</span> : askProvider === "agy" ? <span>Using Antigravity</span> : askProvider === "gemini" ? <span>Billed by Google</span> : askProvider === "openrouter" ? <span>Billed by OpenRouter</span> : askProvider === "custom" ? (
              <span title={status?.custom.baseUrl}>Sent to {status?.custom.configured ? new URL(status.custom.baseUrl).host : "your endpoint"}</span>
            ) : (
              <span>{status?.claude.subscription ? "Using your Claude subscription via Claude Code" : "Using Claude Code"}</span>
            )}
          </div>
        )}

      <div className="ai-thread">
        <div className="ai-body" ref={listRef} onScroll={event => {
          const list = event.currentTarget;
          follow.current = list.scrollHeight - list.scrollTop - list.clientHeight <= 50;
          setShowLatest(!follow.current);
        }}>
          <div className="ai-conversation" ref={conversation}>
        {!ai ? (
          <div className="ai-card"><p>Ask AI is available in the Folio desktop app.</p></div>
        ) : !status ? (
          <p className="ai-checking">Checking connections…</p>
        ) : provider === "chatgpt" && !chatgptConnected ? (
          <div className="ai-card">
            <h3>Use your ChatGPT plan</h3>
            <p>Sign in with ChatGPT to ask questions using your existing ChatGPT plan (Go, Plus, or Pro). No API key needed.</p>
            {/* Stays clickable while waiting: a closed browser tab is opened again. */}
            <button className="btn primary chatgpt-btn" onClick={signIn}>
              {signingIn ? "Open the sign-in page again" : "Continue with ChatGPT"}
            </button>
            {signingIn && <p className="fine">Finish signing in in your browser, then come back here.</p>}
            <p className="fine">When you ask, Folio sends your question and the document's text to OpenAI. Nothing is sent otherwise.</p>
          </div>
        ) : provider === "codex" && !connected.codex ? (
          <div className="ai-card">
            <h3>Use Codex CLI</h3>
            <p>{status.codex?.installed ? "Run codex login in your terminal, then check again." : "Install Codex CLI and sign in once in your terminal."}</p>
            <div className="ai-card-actions">
              <a className="btn ghost" href={CODEX_URL} target="_blank" rel="noreferrer">Setup guide</a>
              <button className="btn primary" onClick={async () => setStatus({ ...status, codex: await ai.recheckCodex() })}>Check again</button>
            </div>
          </div>
        ) : provider === "claude" && !(status.claude.installed && status.claude.loggedIn) ? (
          <div className="ai-card">
            <h3>Use your Claude subscription</h3>
            {!status.claude.installed ? (
              <p>Folio uses Claude Code, Anthropic's official app, signed in with your own Claude Pro or Max account. Install Claude Code, sign in once, then check again.</p>
            ) : (
              <p>Claude Code is installed but not signed in. Open a terminal, run <code>claude</code>, and sign in with your Claude account.</p>
            )}
            <div className="ai-card-actions">
              {!status.claude.installed && <a className="btn ghost" href={CLAUDE_CODE_URL} target="_blank" rel="noreferrer">Get Claude Code</a>}
              <button className="btn primary" onClick={async () => setStatus({ ...status, claude: await ai.recheckClaude() })}>Check again</button>
            </div>
            <p className="fine">Folio never sees your Claude password or tokens. When you ask, it sends your question and the document's text to Anthropic through Claude Code.</p>
          </div>
        ) : askProvider === "agy" && !connected.agy ? (
          <div className="ai-card">
            <h3>Use your Antigravity subscription</h3>
            {!status.agy?.installed ? (
              <p>Folio uses the Antigravity CLI (<code>agy</code>), signed in with your Google AI or Antigravity subscription. Install it, sign in once, then check again.</p>
            ) : (
              <p>Antigravity CLI is installed but not signed in. Open a terminal, run <code>agy</code>, and sign in with your Google account.</p>
            )}
            <div className="ai-card-actions">
              {!status.agy?.installed && <a className="btn ghost" href={AGY_URL} target="_blank" rel="noreferrer">Get Antigravity</a>}
              <button className="btn primary" onClick={async () => setStatus({ ...status, agy: await ai.recheckAgy() })}>Check again</button>
            </div>
            <button className="link small" onClick={() => { saveAiPreference("folio:ai-gemini-mode", "api"); onSettings(); }}>Or use a Gemini API key</button>
            <p className="fine">Folio never sees your Google password or tokens. When you ask, it sends your question and the document's text through the Antigravity CLI with tools blocked.</p>
          </div>
        ) : askProvider === "gemini" && !connected.gemini ? (
          <div className="ai-card">
            <h3>Connect Gemini API</h3>
            <p>{status.gemini?.configured ? "Choose a model for your questions." : "Use your own Gemini API key and choose a model in Settings."}</p>
            <div className="ai-card-actions">
              <button className="btn primary" onClick={onSettings}>Open Ask AI settings</button>
            </div>
            <button className="link small" onClick={() => saveAiPreference("folio:ai-gemini-mode", "agy")}>Or use your Antigravity subscription</button>
          </div>
        ) : provider === "openrouter" && !connected.openrouter ? (
          <div className="ai-card">
            <h3>Connect OpenRouter</h3>
            <p>{status.openrouter?.configured ? "Choose a model for your questions." : "Use your own API key and choose a model in Settings."}</p>
            <button className="btn primary" onClick={onSettings}>Open Ask AI settings</button>
          </div>
        ) : provider === "custom" && !connected.custom ? (
          <div className="ai-card">
            <h3>Connect an endpoint</h3>
            <p>{status.custom?.configured ? "Choose a model for your questions." : "Enter your server's address, an optional key, and a model in Settings."}</p>
            <button className="btn primary" onClick={onSettings}>Open Ask AI settings</button>
          </div>
        ) : (
          <>
            {provider === "chatgpt" && !status.chatgpt.welcomeSeen && (
              <div className="ai-card ai-welcome">
                <p><strong>You're connected{status.chatgpt.email ? ` as ${status.chatgpt.email}` : ""}.</strong> Questions you ask in Folio use your ChatGPT plan. You can manage usage in ChatGPT settings.</p>
                <div className="ai-card-actions">
                  <a className="btn ghost" href={USAGE_URL} target="_blank" rel="noreferrer">Manage usage</a>
                  <button className="btn primary" onClick={async () => { await ai.chatgptWelcomeSeen(); setStatus(await ai.status()); }}>Got it</button>
                </div>
              </div>
            )}
            {messages.length === 0 && (
              <div className="ai-empty">
                <p>Ask anything about <strong>{docName.replace(/\.pdf$/i, "")}</strong>, or select text in the document and choose <em>Ask AI</em>.</p>
                <div className="suggestions">
                  {(context ? ["Explain this in simple terms", "Why does this matter?", "Summarize this passage"]
                    : ["Summarize this document", "What are the key takeaways?", "What questions does this leave open?"]).map((q) => (
                    <button key={q} className="suggestion" onClick={() => void send(q)}>{q}</button>
                  ))}
                </div>
              </div>
            )}
          </>
        )}
        {messages.map((m, i) => {
          const sources = m.evidence && (m.evidence.revision === revision ? m.evidence.sources : []);
          const last = i === messages.length - 1;
          const retry = last && !busy && ready && messages[i - 1]?.role === "user";
          if (m.role === "assistant" && !m.notice && !m.content && !m.error) return null;
          return (
            <div key={i} className={`msg ${m.role}`}>
              {m.notice && <p className="ai-checking ai-notice" role="status">{m.notice}</p>}
              {m.role === "user" ? (
                <>
                  {m.context && <blockquote>Selected text · p. {m.context.page}: {m.context.text.slice(0, 220)}{m.context.text.length > 220 ? "…" : ""}</blockquote>}
                  {m.scopePage && <small className="ai-connection">Page {m.scopePage}</small>}
                  <p>{m.content}</p>
                </>
              ) : m.error ? (
                <div className="msg-error">
                  <p>{m.error.message}</p>
                  {m.error.code === "usage_limit" && provider === "chatgpt" && (
                    <a className="btn primary" href={m.error.link || USAGE_URL} target="_blank" rel="noreferrer">Manage usage</a>
                  )}
                  {m.error.code === "signed_out" && provider === "chatgpt" && (
                    <button className="btn primary" onClick={signIn}>Continue with ChatGPT</button>
                  )}
                  {retry && <button className="link small" onClick={() => void send(messages[i - 1].content, i)}>Try again</button>}
                </div>
              ) : m.content ? (
                <>
                  <div className="ai-answer" data-streaming={last && phase === "writing" || undefined}>
                    <Suspense fallback={<p style={{ whiteSpace: "pre-wrap" }}>{m.content}</p>}>
                      <AiMarkdown text={m.content} onPage={onGoToPage} onSource={source => void openSource(source, i)}
                        pages={pdf.numPages} sources={sources} />
                    </Suspense>
                  </div>
                  {!!sources?.length && <AiSources sources={sources} active={activeSource?.turn === i ? activeSource.id : undefined}
                    onBrowse={() => { follow.current = false; }} onSource={source => void openSource(source, i)} />}
                  {(!busy || !last) && <div className="ai-response-actions">
                    <CopyResponse text={m.content} />
                    {retry && <button className="link small" title="Regenerate response" aria-label="Regenerate response"
                      onClick={() => void send(messages[i - 1].content, i)}><Icon name="redo" size={15} /></button>}
                  </div>}
                  {activeSource?.turn === i && <p className="ai-checking" role="status">{activeSource.status}</p>}
                </>
              ) : null}
            </div>
          );
        })}
        <AiThinking phase={phase} />
        {setupError && <div className="msg-error"><p>{setupError}</p></div>}
          </div>
        </div>
        {showLatest && <button className="ai-jump" type="button" onClick={jumpToLatest}>
          <Icon name="chevronDown" size={14} /> Jump to latest
        </button>}
      </div>

      <footer className="ai-foot">
        {progress && <p className="ai-checking" role="progressbar" aria-label="Searching document text"
          aria-valuemin={0} aria-valuenow={progress.done} aria-valuemax={progress.total}>
          Searching document text · {progress.done} / {progress.total} pages
        </p>}
        <div className="ai-scope-row">
          <span className="ai-document-name" title={docName}><Icon name="file" size={14} /> <span>{docName}</span></span>
          {!context && <button type="button" className="ai-scope-toggle" aria-pressed={pageOnly} disabled={!!busy}
            onClick={() => setPageOnly(!pageOnly)} title="Ask about this page only">
            {pageOnly ? "Page " + currentPage : "Whole document"}
          </button>}
        </div>
        {context && (
          <div className="context-chip">
            <span>p. {context.page}: “{context.text.length > 90 ? context.text.slice(0, 90) + "…" : context.text}”</span>
            <button onClick={onClearContext} aria-label="Ask about the whole document instead" title="Ask about the whole document instead">
              <Icon name="close" size={12} />
            </button>
          </div>
        )}
        <form
          className="composer"
          onSubmit={(e) => {
            e.preventDefault();
            void send(input);
          }}
        >
          <textarea
            ref={inputRef}
            value={input}
            rows={1}
            aria-label="Question"
            maxLength={MAX_QUESTION}
            disabled={!ai || !loaded}
            placeholder={placeholder}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault();
                void send(input);
              }
            }}
          />
          {busy ? (
            <button type="button" className="send-btn" onClick={stop} title="Stop" aria-label="Stop">
              <Icon name="stop" size={15} />
            </button>
          ) : (
            <button type="submit" className="send-btn" disabled={!canAsk || !input.trim()} title="Send (Enter)" aria-label="Send">
              <Icon name="send" size={16} />
            </button>
          )}
        </form>

      </footer>
      {confirmNew && createPortal(<NewConversationDialog onCancel={cancelNew} onConfirm={() => {
        setConfirmNew(false);
        setMessages([]);
        setActiveSource(undefined);
        jumpToLatest();
        inputRef.current?.focus();
      }} />, document.body)}
    </aside>
  );
}
