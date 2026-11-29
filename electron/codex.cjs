const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { execFile, spawn } = require("node:child_process");
const { claudePrompt } = require("./ai-prompt.cjs");
const { claudeChildPath } = require("./claude-path.cjs");

const name = "Codex CLI";
const isFile = file => { try { return fs.statSync(file).isFile(); } catch { return false; } };

function findCodex({ platform = process.platform, arch = process.arch, home = os.homedir(), env = process.env } = {}) {
  const windows = platform === "win32";
  const npm = env.APPDATA && path.join(env.APPDATA, "npm");
  const folders = [...new Set([
    path.join(home, ".local", "bin"),
    ...String(env.PATH ?? env.Path ?? "").split(path.delimiter).map(folder => folder.trim().replace(/^"|"$/g, "")),
    ...(windows ? [npm] : ["/opt/homebrew/bin", "/usr/local/bin"]),
  ].filter(folder => folder && path.isAbsolute(folder)))];
  for (const folder of folders) {
    const executable = path.join(folder, "codex" + (windows ? ".exe" : ""));
    if (isFile(executable)) return { executable, prefix: [] };
    if (!windows || !isFile(path.join(folder, "codex.cmd"))) continue;
    // Use official npm package entry points directly. A .cmd shim needs a shell.
    if (["x64", "arm64"].includes(arch)) {
      const root = path.join(folder, "node_modules", "@openai", "codex");
      const optional = path.join("@openai", `codex-win32-${arch}`, "vendor", `${arch === "x64" ? "x86_64" : "aarch64"}-pc-windows-msvc`, "bin", "codex.exe");
      const native = [path.join(root, "node_modules", optional), path.join(folder, "node_modules", optional)].find(isFile);
      if (native) return { executable: native, prefix: [] };
    }
  }
  return null;
}

const codexOptions = [
  "exec", "--json", "--ephemeral", "--ignore-user-config", "--skip-git-repo-check", "--sandbox", "read-only",
  "-c", 'approval_policy="never"', "-c", 'web_search="disabled"', "-c", "mcp_servers={}",
  // shell_tool gates both Codex shell implementations, including unified exec.
  "--disable", "shell_tool", "--disable", "multi_agent", "--disable", "multi_agent_v2",
  "--disable", "plugins", "--disable", "apps", "--disable", "hooks", "--disable", "skill_search",
  "--disable", "goals", "--disable", "memories",
  "--disable", "skill_mcp_dependency_install", "--enable", "skip_host_skill_discovery",
];
function cliEnvironment(executable) {
  const env = { ...process.env };
  delete env.ELECTRON_RUN_AS_NODE;
  delete env.NODE_OPTIONS;
  delete env.NODE_PATH;
  if (process.platform !== "win32") env.PATH = claudeChildPath(env.PATH, executable);
  return env;
}

function cliEvent(event) {
  if (event.type === "turn.completed") return { done: true };
  if (event.type === "turn.failed" || event.type === "error") return { failure: event.error?.message ?? event.message ?? "" };
  if (typeof event.type === "string" && event.type.startsWith("item.")) {
    const item = event.item;
    if (item?.type === "agent_message" && event.type === "item.completed") return { text: item.text };
    if (item?.type && !["agent_message", "reasoning", "todo_list", "error"].includes(item.type)) return { tool: true };
  }
  return {};
}

function answerError(details) {
  if (/sign(?:ed)?\s*(?:in|out)|login|log in|oauth|unauthorized|authenticat|credential|api[ _-]*key|401/i.test(details)) {
    return Object.assign(new Error("Run codex login in your terminal, then check again."), { code: "cli_auth" });
  }
  if (/quota|rate limit|429/i.test(details)) return new Error(`${name} reached its usage limit. Try again later.`);
  if (/unknown (?:argument|feature)|unexpected argument|unrecognized|invalid option/i.test(details)) {
    return new Error(`Update ${name} to use it with Folio.`);
  }
  return new Error(`${name} couldn’t complete the answer. Check that it works in your terminal and try again.`);
}

function createCodex({ directory, locate = findCodex, launch = spawn, probe = execFile }) {
  let codexStatus;
  const status = async (fresh = false) => {
    const command = locate();
    if (!command) return { installed: false, ready: false };
    if (!fresh && codexStatus?.executable === command.executable && Date.now() < codexStatus.until) {
      return { installed: true, ready: await codexStatus.result };
    }
    const result = new Promise(resolve => {
      probe(command.executable, [...command.prefix, "login", "status"], {
        timeout: 4000, windowsHide: true, cwd: os.tmpdir(), env: cliEnvironment(command.executable), maxBuffer: 32_768,
      }, error => resolve(!error));
    });
    codexStatus = { executable: command.executable, result, until: Date.now() + 30_000 };
    return { installed: true, ready: await result };
  };

  async function ask({ model, document, messages }, emit, signal) {
    const command = locate();
    if (!command) throw new Error(`Install ${name}, then check again in Ask AI.`);
    signal.throwIfAborted();
    fs.mkdirSync(directory(), { recursive: true, mode: 0o700 });
    const cwd = fs.mkdtempSync(path.join(directory(), "codex-answer-"));
    try {
      const env = cliEnvironment(command.executable);
      const prompt = claudePrompt(document, messages);
      const instructions = prompt.system + "\nAnswer using the supplied evidence. Do not use tools.";
      const options = [...codexOptions, "-c", "developer_instructions=" + JSON.stringify(instructions)];
      if (model) options.push("--model", model);
      options.push("-");
      signal.throwIfAborted();
      await new Promise((resolve, reject) => {
        const child = launch(command.executable, [...command.prefix, ...options], {
          cwd, env, shell: false, windowsHide: true, stdio: ["pipe", "pipe", "pipe"],
        });
        let pending = "", diagnostics = "", size = 0, answered = false, done = false, failure;
        const terminate = () => child.kill("SIGKILL");
        const stop = error => {
          if (failure) return;
          failure = error;
          terminate();
        };
        const abort = () => stop(signal.reason);
        const timer = setTimeout(() => stop(new Error(`${name} took too long to answer.`)), 5 * 60_000);
        signal.addEventListener("abort", abort, { once: true });
        const consume = line => {
          if (!line.trim() || failure || done) return;
          if (line.length > 1_000_000) return stop(new Error(`${name} returned an oversized event.`));
          let parsed;
          try { parsed = JSON.parse(line); } catch { return; }
          if (!parsed || typeof parsed !== "object") return;
          const event = cliEvent(parsed);
          if (event.tool) return stop(new Error(`${name} tried to use a tool. Ask AI stopped the answer.`));
          if (typeof event.failure === "string") diagnostics = (diagnostics + " " + event.failure).slice(-4000);
          const text = event.text;
          if (typeof text === "string" && text) {
            size += text.length;
            if (size > 250_000) return stop(new Error(`${name} returned an oversized answer.`));
            answered = true;
            emit(text);
          }
          if (event.done) done = true;
        };
        child.stdout.setEncoding("utf8").on("data", chunk => {
          pending += chunk;
          let end;
          while ((end = pending.indexOf("\n")) >= 0) {
            consume(pending.slice(0, end));
            pending = pending.slice(end + 1);
          }
          if (pending.length > 1_000_000) stop(new Error(`${name} returned an oversized event.`));
        });
        child.stderr.setEncoding("utf8").on("data", chunk => { diagnostics = (diagnostics + chunk).slice(-4000); });
        child.stdin.on("error", () => {});
        child.on("error", () => { failure ??= new Error(`Couldn’t start ${name}.`); });
        child.on("close", code => {
          clearTimeout(timer);
          signal.removeEventListener("abort", abort);
          consume(pending);
          if (failure) return reject(failure);
          if (code === 0 && done && answered) return resolve();
          reject(answerError(diagnostics));
        });
        if (signal.aborted) abort();
        else child.stdin.end(prompt.input);
      });
    } finally {
      try { await fs.promises.rm(cwd, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); } catch {}
    }
  }

  function cleanStale() {
    try {
      for (const entry of fs.readdirSync(directory(), { withFileTypes: true })) {
        if (!entry.isDirectory() || !/^codex-answer-[a-z0-9]{6}$/i.test(entry.name)) continue;
        fs.rmSync(path.join(directory(), entry.name), { recursive: true, force: true });
      }
    } catch {}
  }

  return { status, ask, cleanStale };
}

module.exports = { createCodex, findCodex };
