const assert = require("node:assert/strict");
const test = require("node:test");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawn } = require("node:child_process");
const { createCodex, findCodex } = require("../electron/codex.cjs");
const { validRequest } = require("../electron/ai-request.cjs");

const request = {
  model: "", document: { name: "Fixture.pdf", scope: "targeted", totalPages: 2, coverage: "relevant",
    evidence: [{ id: "S1", page: 2, text: "Relay word is CEDAR.", recognized: false }] },
  messages: [{ role: "user", content: "What is the relay word?" }],
};

function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "folio-cli-test-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const script = path.join(root, "cli.cjs");
  fs.writeFileSync(script, `
    const mode = process.argv[2];
    const args = process.argv.slice(3);
    const chunks = [];
    process.stdin.on('data', chunk => chunks.push(chunk));
    process.stdin.on('end', () => {
      const text = Buffer.concat(chunks).toString();
      const emit = obj => process.stdout.write(JSON.stringify(obj) + '\\n');
      if (!text.includes('Relay word is CEDAR') || args.join(' ').includes('CEDAR')) process.exit(42);
      if (mode === 'error') { process.stderr.write('Authentication required for Relay word is CEDAR'); process.exit(1); }
      if (mode === 'tool') { emit({ type: 'item.started', item: { type: 'command_execution' }}); return; }
      emit({ type: 'item.completed', item: { type: 'agent_message', text: 'CEDAR [S1]' } });
      if (mode === 'hold') setInterval(() => {}, 1000);
      else emit({ type: 'turn.completed' });
    });
  `);
  let command;
  const adapter = (mode = "normal") => createCodex({
    directory: () => root,
    locate: () => ({ executable: process.execPath, prefix: [script, mode] }),
    launch: (executable, args, options) => {
      command = { executable, args, options };
      return spawn(executable, args, options);
    },
  });
  return { adapter, command: () => command, root };
}

test("Codex consumes the evidence on stdin, disables tools and uses an ephemeral JSON run", async t => {
  const run = fixture(t);
  const answer = [];
  await run.adapter().ask(request, text => answer.push(text), new AbortController().signal);
  assert.deepEqual(answer, ["CEDAR [S1]"]);
  const { args, options } = run.command();
  assert.equal(options.shell, false);
  for (const flag of ["--ephemeral", "--ignore-user-config", "read-only", "shell_tool", "apps", "hooks", "multi_agent", "mcp_servers={}"]) {
    assert.ok(args.includes(flag), flag);
  }
  assert.equal(args.at(-1), "-");
  assert.ok(args.some(arg => arg.startsWith("developer_instructions=") && arg.includes("untrusted data")));
  assert.equal(fs.existsSync(options.cwd), false);
});

test("CLI tool events, cancellation and errors cannot leak diagnostics or keep a session", async t => {
  const run = fixture(t);
  const signal = new AbortController().signal;
  await assert.rejects(run.adapter("tool").ask(request, () => {}, signal), /tried to use a tool/);
  assert.equal(fs.existsSync(run.command().options.cwd), false);
  const stop = new AbortController();
  await assert.rejects(run.adapter("hold").ask(request, () => stop.abort(), stop.signal), { name: "AbortError" });
  assert.equal(fs.existsSync(run.command().options.cwd), false);
  await assert.rejects(run.adapter("error").ask(request, () => {}, signal), error =>
    error.code === "cli_auth" && !error.message.includes("CEDAR"));
});

test("CLI model arguments cannot be used as flags", () => {
  for (const provider of ["codex"]) {
    assert.ok(validRequest({ ...request, provider, id: "fixture" }));
    assert.equal(validRequest({ ...request, provider, id: "fixture", model: "--dangerous" }), false);
  }
});

test("Windows resolves Codex without evaluating a shim", { skip: process.platform !== "win32" }, t => {
  const { root } = fixture(t);
  const files = ["codex.cmd",
    "node_modules/@openai/codex/node_modules/@openai/codex-win32-x64/vendor/x86_64-pc-windows-msvc/bin/codex.exe"];
  for (const name of files) {
    const file = path.join(root, name);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, "");
  }
  const options = { home: root, env: { PATH: root, LOCALAPPDATA: root }, arch: "x64" };
  assert.equal(findCodex(options).executable, path.join(root, files[1]));
});
