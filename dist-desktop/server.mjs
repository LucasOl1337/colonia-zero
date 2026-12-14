import { mkdtempSync, existsSync, promises, createWriteStream, accessSync, constants, realpathSync, createReadStream } from "node:fs";
import { createServer } from "node:http";
import { join, resolve, delimiter, normalize, sep, extname } from "node:path";
import { spawn, spawnSync } from "node:child_process";
import { tmpdir, homedir } from "node:os";
const AI_FAMILY_DEFAULT_MODEL = {
  codex: "cx/gpt-6-luna",
  claude: "cc/claude-haiku-5-5",
  gemini: "agy/gemini-4-hydrogen-low",
  grok: "grok/grok-4.7-build-fast"
};
function channelOfModel(id) {
  if (id.startsWith("agy/")) return "agy";
  if (id.startsWith("grok/")) return "grok";
  return "router";
}
function familyOfModel(id) {
  const lower = id.toLowerCase();
  if (lower.startsWith("grok/") || lower.startsWith("xai/") || lower.includes("grok")) return "grok";
  if (lower.startsWith("cc/") || lower.includes("claude")) return "claude";
  if (lower.startsWith("gemini/") || lower.includes("gemini") || lower.includes("gemma")) return "gemini";
  if (lower.startsWith("cx/") || lower.includes("gpt") || lower.includes("codex")) return "codex";
  return "outros";
}
const NARRATION_STYLES = {
  documentario: { label: "Documentário", hint: "tom calmo e analítico, 3 a 6 min", minSec: 180, maxSec: 360 },
  empolgado: { label: "Empolgado", hint: "narração de torcida, 3 a 6 min", minSec: 180, maxSec: 360 },
  curto: { label: "Curto (Shorts)", hint: "45 a 90 s, direto ao ponto", minSec: 45, maxSec: 90 }
};
function isNarrationStyle(v) {
  return v === "documentario" || v === "empolgado" || v === "curto";
}
function narrationTiming(digest, style, requestedSpg) {
  const span = Math.max(1, digest.lastGeneration - digest.firstGeneration);
  const { minSec, maxSec } = NARRATION_STYLES[style];
  let spg = Number.isFinite(requestedSpg) && requestedSpg > 0 ? requestedSpg : 1.85;
  if (span * spg < minSec) spg = minSec / span;
  else if (span * spg > maxSec) spg = maxSec / span;
  spg = Math.round(spg * 1e3) / 1e3;
  return { spg, duration: Math.round(span * spg) };
}
const STYLE_GUIDE = {
  documentario: "Tom de documentário de divulgação científica: calmo, claro, curioso. Explique o que cada estratégia faz e por que o resultado importa. Frases completas, sem gírias.",
  empolgado: "Tom de narrador esportivo empolgado: ritmo rápido, suspense antes das viradas, comemora os momentos decisivos. Pode usar exclamações, mas sem exagerar nos fatos.",
  curto: "Formato YouTube Shorts: gancho forte no primeiro segundo, frases curtas, só os 2 ou 3 momentos mais fortes e o resultado. Termine com uma pergunta ao público."
};
function fmtNum(v) {
  return Number.isInteger(v) ? String(v) : v.toFixed(2);
}
function buildNarrationPrompt(digest, style, requestedSpg) {
  const { spg, duration } = narrationTiming(digest, style, requestedSpg);
  const g0 = digest.firstGeneration;
  const at = (g) => Math.max(0, Math.round((g - g0) * spg));
  const tl = digest.timeLabel.toLowerCase();
  const info = NARRATION_STYLES[style];
  const target = style === "curto" ? `${info.minSec} a ${info.maxSec} segundos` : `${info.minSec / 60} a ${info.maxSec / 60} minutos`;
  const segCount = style === "curto" ? "6 a 12" : "14 a 30";
  const system = [
    "Você é roteirista e narrador de um canal brasileiro no YouTube que mostra simulações de populações (teoria dos jogos, economia, política, debates, agentes de IA).",
    "Escreva sempre em português do Brasil.",
    "Regra principal: seja fiel aos dados. Use só os fatos, números, nomes e falas que aparecem nos dados da run. Nunca invente eventos, viradas, mortes, números ou falas. Se algo não está nos dados, não afirme.",
    "Você pode interpretar e explicar (por que uma estratégia funcionou), desde que a explicação não contradiga os dados.",
    "Não use ferramentas, não faça perguntas e não escreva nada fora do JSON pedido."
  ].join("\n");
  const lines = [];
  lines.push(`# Run: ${digest.title}`);
  lines.push(`Cenário: ${digest.scenarioLabel}. ${digest.scenarioSummary}`);
  lines.push(`Duração da run: ${tl} ${digest.firstGeneration} a ${digest.lastGeneration}${digest.finished ? " (run terminou)" : " (run parada antes de terminar)"}.`);
  if (digest.rules.length) lines.push(`Regras: ${digest.rules.join("; ")}.`);
  lines.push(
    digest.aiEnabled && digest.aiModels.length ? `Agentes de IA de verdade decidiram nesta run, com os modelos: ${digest.aiModels.join(", ")}.` : "Nesta run as decisões seguiram regras locais (sem modelo de IA chamado)."
  );
  lines.push("");
  lines.push(`## ${digest.groupLabelPlural} (início → fim; ${digest.metric.label} final)`);
  for (const g of digest.groups) {
    const bits = [`${g.name}: ${g.behavior}`];
    if (g.model) bits.push(`modelo ${g.model}`);
    bits.push(`${g.initialCount} → ${g.finalCount} membros`);
    if (digest.metric.unit !== "membros" && digest.metric.unit !== "vivos") bits.push(`${digest.metric.label.toLowerCase()} final ${fmtNum(g.finalValue)}`);
    let line = `- ${bits.join(", ")}`;
    if (g.desc) line += `. ${g.desc}`;
    if (g.stance) line += ` Posição: ${g.stance}`;
    if (g.platform) line += ` Plataforma: ${g.platform}`;
    lines.push(line);
  }
  lines.push("");
  lines.push(`## ${digest.metric.label} ao longo do vídeo (amostras; t = segundo do vídeo)`);
  for (const p of digest.series) {
    const vals = Object.entries(p.values).map(([k, v]) => `${k} ${fmtNum(v)}`).join(", ");
    lines.push(`- t=${at(p.g)}s (${tl} ${p.g}): ${vals}`);
  }
  if (digest.secondary && digest.secondary.points.length) {
    lines.push(`${digest.secondary.label}: ${digest.secondary.points.map((p) => `t=${at(p.g)}s ${p.v.toFixed(2)}`).join(", ")}`);
  }
  lines.push("");
  lines.push("## Marcos (os únicos eventos que aconteceram de fato)");
  if (digest.milestones.length === 0) lines.push("- nenhum evento marcante; a história está na evolução dos números.");
  for (const m of digest.milestones) lines.push(`- t=${at(m.g)}s (${tl} ${m.g}) [${m.kind}] ${m.text}`);
  if (digest.quotes.length) {
    lines.push("");
    lines.push("## Falas reais dos agentes de IA (pode citar literalmente, dizendo quem falou)");
    for (const q of digest.quotes) lines.push(`- t=${at(q.g)}s ${q.group} (${q.model}, ${q.choice}): "${q.text}"`);
  }
  lines.push("");
  lines.push("## Resultado final");
  lines.push(digest.summary);
  const fin = digest.final;
  const finBits = [`vivos ${fin.alive}`, `Gini ${fin.gini.toFixed(2)}`];
  if (fin.avgConviction !== void 0) finBits.push(`convicção média ${fin.avgConviction.toFixed(2)}`);
  if (fin.approval !== void 0) finBits.push(`aprovação do governo ${Math.round(fin.approval * 100)}%`);
  if (fin.leader) finBits.push(`líder: ${fin.leader}`);
  if (fin.dominant) finBits.push(`dominante: ${fin.dominant}`);
  lines.push(finBits.join("; ") + ".");
  lines.push("");
  lines.push("# Tarefa");
  lines.push(`Escreva o roteiro de narração (voz em off) do vídeo desta run. Estilo: ${info.label}. ${STYLE_GUIDE[style]}`);
  lines.push(
    `O vídeo mostra a run do começo ao fim: cada ${tl} dura ${spg} s, então o vídeo tem cerca de ${duration} s. A narração deve durar ${target} no total.`
  );
  lines.push(
    `Divida em ${segCount} segmentos. "t" é o segundo do vídeo em que o segmento começa: comece em 0 com o gancho, siga em ordem crescente e, quando falar de um marco, use um t próximo do t dele (pode antecipar 1 a 3 s). O último segmento fala do resultado, perto do fim do vídeo.`
  );
  lines.push("Ritmo de fala: cerca de 2,5 palavras por segundo. O texto de cada segmento precisa caber no intervalo até o próximo t.");
  lines.push("Use os nomes dos grupos como estão. Números citados devem bater com os dados.");
  lines.push(
    'Campos: "title" = título do vídeo para o YouTube (até 90 caracteres, sem clickbait mentiroso); "hook" = a frase de abertura; "segments" = a narração; "description" = descrição para o YouTube em 2 a 4 parágrafos curtos, sem capítulos; "tags" = 8 a 15 tags em português.'
  );
  lines.push("Responda APENAS com um objeto JSON neste formato:");
  lines.push('{"title":"...","hook":"...","segments":[{"t":0,"text":"..."},{"t":7,"text":"..."}],"description":"...","tags":["...","..."]}');
  return { system, user: lines.join("\n"), spg, duration };
}
function toSeconds(v) {
  if (typeof v === "number" && Number.isFinite(v)) return Math.max(0, v);
  if (typeof v === "string") {
    const s = v.trim().replace(/s$/i, "");
    const mmss = /^(\d+):(\d{1,2})(?:[.,](\d+))?$/.exec(s);
    if (mmss) return Number(mmss[1]) * 60 + Number(mmss[2]);
    const n = Number(s.replace(",", "."));
    if (Number.isFinite(n)) return Math.max(0, n);
  }
  return null;
}
function cleanText(v, max) {
  return String(v ?? "").replace(/\s+/g, " ").trim().slice(0, max);
}
function normalizeScript(obj) {
  const rawSegs = Array.isArray(obj.segments) ? obj.segments : Array.isArray(obj.roteiro) ? obj.roteiro : [];
  const segments = [];
  for (const s of rawSegs) {
    if (!s || typeof s !== "object") continue;
    const r = s;
    const t = toSeconds(r.t ?? r.time ?? r.start);
    const text = cleanText(r.text ?? r.texto ?? r.fala, 1200);
    if (t === null || !text) continue;
    segments.push({ t: Math.round(t * 10) / 10, text });
  }
  segments.sort((a, b) => a.t - b.t);
  const tagsRaw = obj.tags;
  const tags = (Array.isArray(tagsRaw) ? tagsRaw.map((t) => String(t)) : typeof tagsRaw === "string" ? tagsRaw.split(",") : []).map((t) => t.replace(/^#/, "").trim()).filter((t, i, arr) => t && arr.findIndex((x) => x.toLowerCase() === t.toLowerCase()) === i).slice(0, 20);
  const hook = cleanText(obj.hook, 400) || segments[0]?.text || "";
  return {
    title: cleanText(obj.title, 100),
    hook,
    segments,
    description: String(obj.description ?? "").trim().slice(0, 4800),
    tags
  };
}
function salvage(text) {
  const str = (key) => {
    const m = new RegExp(`"${key}"\\s*:\\s*"((?:[^"\\\\]|\\\\.)*)"`).exec(text);
    if (!m) return void 0;
    try {
      return JSON.parse(`"${m[1]}"`);
    } catch {
      return m[1];
    }
  };
  const segments = [];
  for (const m of text.matchAll(/\{\s*"t"\s*:\s*("?[\d.:]+"?)\s*,\s*"text"\s*:\s*"((?:[^"\\]|\\.)*)"\s*\}/g)) {
    try {
      segments.push({ t: JSON.parse(m[1]), text: JSON.parse(`"${m[2]}"`) });
    } catch {
    }
  }
  const tagsMatch = /"tags"\s*:\s*\[([^\]]*)\]/.exec(text);
  const tags = tagsMatch ? [...tagsMatch[1].matchAll(/"((?:[^"\\]|\\.)*)"/g)].map((m) => m[1]) : [];
  return { title: str("title"), hook: str("hook"), description: str("description"), segments, tags };
}
function parseNarrationScript(raw) {
  const cleaned = raw.replace(/```(?:json)?/gi, "").trim();
  const start = cleaned.indexOf("{");
  const end = cleaned.lastIndexOf("}");
  let obj = null;
  if (start >= 0 && end > start) {
    const body = cleaned.slice(start, end + 1);
    for (const candidate of [body, body.replace(/,\s*([}\]])/g, "$1")]) {
      try {
        const parsed = JSON.parse(candidate);
        if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
          obj = parsed;
          break;
        }
      } catch {
      }
    }
  }
  let script = obj ? normalizeScript(obj) : null;
  if (!script || script.segments.length === 0) {
    const rescued = normalizeScript(salvage(start >= 0 ? cleaned.slice(start) : cleaned));
    if (rescued.segments.length >= 2) script = rescued;
  }
  if (!script || script.segments.length === 0) {
    const snippet = raw.replace(/\s+/g, " ").trim().slice(0, 160);
    throw new Error(`o modelo não devolveu um roteiro em JSON legível${snippet ? ` (início da resposta: "${snippet}")` : " (resposta vazia)"}`);
  }
  if (!script.title) script.title = script.hook.slice(0, 90);
  return script;
}
class AcpProcess {
  constructor(launch) {
    this.launch = launch;
  }
  models = [];
  lastError = "";
  child = null;
  starting = null;
  buffer = "";
  stderrTail = "";
  nextId = 1;
  pending = /* @__PURE__ */ new Map();
  textBySession = /* @__PURE__ */ new Map();
  get alive() {
    return this.child !== null;
  }
  start() {
    if (this.child && this.starting) return this.starting;
    this.starting = this.spawnAndInit().catch((err) => {
      this.lastError = err instanceof Error ? err.message : String(err);
      this.stop();
      throw err;
    });
    return this.starting;
  }
  stop() {
    const child = this.child;
    this.child = null;
    this.starting = null;
    this.textBySession.clear();
    this.failAll(new Error("sessão ACP encerrada"));
    if (child && !child.killed) child.kill("SIGTERM");
  }
  /** Abre uma sessão e, se pedido, fixa o modelo dela. */
  async newSession(modelId) {
    await this.start();
    const result = await this.request("session/new", { cwd: this.launch.cwd, mcpServers: [] }, 3e4);
    const sessionId = result.sessionId;
    if (!sessionId) throw new Error("ACP não devolveu sessionId");
    const available = result.models?.availableModels;
    if (Array.isArray(available) && available.length > 0) {
      this.models = available.filter((m) => typeof m.modelId === "string").map((m) => ({ modelId: m.modelId, name: m.name || m.modelId }));
    }
    if (modelId) {
      await this.request("session/set_model", { sessionId, modelId }, 15e3);
    }
    return sessionId;
  }
  /** Manda um prompt de texto e devolve a resposta completa do agente. */
  async prompt(sessionId, text, timeoutMs) {
    await this.start();
    this.textBySession.set(sessionId, "");
    try {
      await this.request("session/prompt", { sessionId, prompt: [{ type: "text", text }] }, timeoutMs);
    } catch (err) {
      this.notify("session/cancel", { sessionId });
      throw err;
    }
    const answer = this.textBySession.get(sessionId) ?? "";
    this.textBySession.delete(sessionId);
    return answer;
  }
  async spawnAndInit() {
    const child = spawn(this.launch.command, this.launch.args, {
      cwd: this.launch.cwd,
      env: this.launch.env ?? process.env,
      stdio: ["pipe", "pipe", "pipe"]
    });
    this.child = child;
    this.buffer = "";
    this.stderrTail = "";
    child.stdout.setEncoding("utf8");
    child.stdout.on("data", (chunk) => this.onStdout(chunk));
    child.stderr.setEncoding("utf8");
    child.stderr.on("data", (chunk) => {
      this.stderrTail = (this.stderrTail + chunk).slice(-600);
    });
    child.on("error", (err) => this.onExit(child, `não foi possível iniciar: ${err.message}`));
    child.on("exit", (code) => {
      const detail = this.stderrTail.trim().split("\n").pop() || "";
      this.onExit(child, `processo ACP saiu (código ${code ?? "?"})${detail ? `: ${detail}` : ""}`);
    });
    child.stdin.on("error", () => void 0);
    await this.request(
      "initialize",
      {
        protocolVersion: 1,
        clientCapabilities: { fs: { readTextFile: false, writeTextFile: false }, terminal: false },
        clientInfo: { name: "colonia-zero", version: "0.2.0" }
      },
      3e4
    );
    this.lastError = "";
  }
  onExit(child, reason) {
    if (this.child !== child) return;
    this.lastError = reason;
    this.child = null;
    this.starting = null;
    this.textBySession.clear();
    this.failAll(new Error(reason));
  }
  failAll(err) {
    for (const [, p] of this.pending) {
      clearTimeout(p.timer);
      p.reject(err);
    }
    this.pending.clear();
  }
  write(message) {
    const child = this.child;
    if (!child || !child.stdin.writable) throw new Error("processo ACP não está rodando");
    child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", ...message })}
`);
  }
  notify(method, params) {
    try {
      this.write({ method, params });
    } catch {
    }
  }
  request(method, params, timeoutMs) {
    return new Promise((resolve2, reject) => {
      const id = this.nextId++;
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`ACP sem resposta em ${Math.round(timeoutMs / 1e3)}s (${method})`));
      }, timeoutMs);
      this.pending.set(id, { resolve: resolve2, reject, timer });
      try {
        this.write({ id, method, params });
      } catch (err) {
        clearTimeout(timer);
        this.pending.delete(id);
        reject(err instanceof Error ? err : new Error(String(err)));
      }
    });
  }
  onStdout(chunk) {
    this.buffer += chunk;
    let idx = this.buffer.indexOf("\n");
    while (idx >= 0) {
      const line = this.buffer.slice(0, idx).trim();
      this.buffer = this.buffer.slice(idx + 1);
      if (line) this.onLine(line);
      idx = this.buffer.indexOf("\n");
    }
  }
  onLine(line) {
    let msg;
    try {
      msg = JSON.parse(line);
    } catch {
      return;
    }
    if (msg.method === void 0 && typeof msg.id === "number") {
      const p = this.pending.get(msg.id);
      if (!p) return;
      this.pending.delete(msg.id);
      clearTimeout(p.timer);
      if (msg.error) p.reject(new Error(msg.error.message || `erro ACP ${msg.error.code ?? ""}`));
      else p.resolve(msg.result);
      return;
    }
    if (msg.method === "session/update") {
      const sessionId = msg.params?.sessionId;
      const update = msg.params?.update;
      if (typeof sessionId === "string" && update?.sessionUpdate === "agent_message_chunk") {
        const text = update.content?.text;
        if (typeof text === "string" && this.textBySession.has(sessionId)) {
          this.textBySession.set(sessionId, (this.textBySession.get(sessionId) ?? "") + text);
        }
      }
      return;
    }
    if (msg.method && msg.id !== void 0) {
      try {
        if (msg.method === "session/request_permission") {
          this.write({ id: msg.id, result: { outcome: { outcome: "cancelled" } } });
        } else {
          this.write({ id: msg.id, error: { code: -32601, message: "não suportado pelo Colônia Zero" } });
        }
      } catch {
      }
    }
  }
}
function reasoningParams(model, opts) {
  if (!opts.noThinking) return {};
  const lower = model.toLowerCase();
  if (lower.startsWith("cc/") || lower.includes("claude")) return { thinking: { type: "disabled" } };
  if (lower.startsWith("cx/") || lower.includes("gpt")) return { reasoning_effort: "low" };
  return {};
}
function listRouters() {
  const routers = [];
  const hostingerUrl = process.env.NINEROUTER_HOSTINGER_BASE_URL;
  const hostingerKey = process.env.NINEROUTER_HOSTINGER_API_KEY;
  if (hostingerUrl && hostingerKey) {
    routers.push({
      id: "hostinger",
      name: "9Router Hostinger",
      baseUrl: hostingerUrl.replace(/\/+$/, ""),
      apiKey: hostingerKey
    });
  }
  const railwayUrl = process.env.NINE_ROUTER_BASE_URL || (process.env.NINEROUTER_URL ? `${process.env.NINEROUTER_URL.replace(/\/+$/, "")}/v1` : "");
  const railwayKey = process.env.NINEROUTER_API_KEY || process.env.NINEROUTER_KEY || "";
  if (railwayUrl) {
    routers.push({
      id: "railway",
      name: "9Router Railway",
      baseUrl: railwayUrl.replace(/\/+$/, ""),
      apiKey: railwayKey
    });
  }
  return routers;
}
function pickRouter(preferredId) {
  const routers = listRouters();
  return routers.find((r) => r.id === preferredId) ?? routers[0] ?? null;
}
function errorText$1(err) {
  if (err instanceof Error) {
    if (err.name === "AbortError") return "tempo esgotado";
    return err.message;
  }
  return String(err);
}
function extractCompletionContent(rawBody) {
  const trimmed = rawBody.trim();
  if (trimmed.startsWith("data:")) {
    const parts = [];
    for (const line of trimmed.split(/\r?\n/)) {
      const l = line.trim();
      if (!l.startsWith("data:")) continue;
      const payload = l.slice(5).trim();
      if (!payload || payload === "[DONE]") continue;
      try {
        const chunk = JSON.parse(payload);
        const piece = chunk.choices?.[0]?.delta?.content ?? chunk.choices?.[0]?.message?.content ?? "";
        if (piece) parts.push(piece);
      } catch {
      }
    }
    return parts.join("");
  }
  const data = JSON.parse(trimmed);
  return data.choices?.[0]?.message?.content || "";
}
const routerModelCache = /* @__PURE__ */ new Map();
async function fetchRouterModels(router) {
  const cached = routerModelCache.get(router.id);
  if (cached && Date.now() - cached.at < 6e4) return cached.ids;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 6e3);
  try {
    const resp = await fetch(`${router.baseUrl}/models`, {
      headers: router.apiKey ? { Authorization: `Bearer ${router.apiKey}` } : {},
      signal: controller.signal
    });
    if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
    const json = await resp.json();
    const ids = (json.data || []).map((m) => m.id).filter((id) => !id.includes("[1m]") && !id.includes("review"));
    routerModelCache.set(router.id, { at: Date.now(), ids });
    return ids;
  } finally {
    clearTimeout(timeout);
  }
}
async function askRouter(router, model, opts) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), opts.timeoutMs ?? 4e4);
  try {
    const resp = await fetch(`${router.baseUrl}/chat/completions`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...router.apiKey ? { Authorization: `Bearer ${router.apiKey}` } : {}
      },
      body: JSON.stringify({
        model,
        stream: false,
        temperature: opts.temperature,
        max_tokens: opts.maxTokens,
        ...reasoningParams(model, opts),
        messages: [
          { role: "system", content: opts.system },
          { role: "user", content: opts.user }
        ]
      }),
      signal: controller.signal
    });
    const rawBody = await resp.text();
    if (!resp.ok) {
      let detail = "";
      try {
        const parsed = JSON.parse(rawBody);
        detail = typeof parsed.error === "string" ? parsed.error : parsed.error?.message || "";
      } catch {
        detail = rawBody.slice(0, 120);
      }
      throw new Error(`HTTP ${resp.status}${detail ? `: ${detail.slice(0, 140)}` : ""}`);
    }
    const content = extractCompletionContent(rawBody);
    if (!content.trim()) throw new Error("o modelo devolveu resposta vazia");
    return content;
  } finally {
    clearTimeout(timeout);
  }
}
const AGY_STATIC_MODELS = [
  { modelId: "gemini-4-hydrogen-low", name: "Gemini 4 Hydrogen (low)" },
  { modelId: "gemini-4-hydrogen-medium", name: "Gemini 4 Hydrogen (medium)" },
  { modelId: "gemini-4-neon-low", name: "Gemini 4 Neon (low)" },
  { modelId: "gemini-4-neon-high", name: "Gemini 4 Neon (high)" },
  { modelId: "gemini-4-carbon-low", name: "Gemini 4 Carbon (low)" }
];
const AGY_SESSION_MAX_PROMPTS = 10;
const AGY_IDLE_MS = 4 * 6e4;
class AgyChannel {
  proc = null;
  sessions = /* @__PURE__ */ new Map();
  queues = /* @__PURE__ */ new Map();
  idleTimer = null;
  warmup = null;
  root = process.cwd();
  checked = false;
  error = "";
  configure(root) {
    this.root = root;
  }
  get installed() {
    return Boolean(process.env.COLONIA_AGY_CMD) || hasBinary("agy");
  }
  get models() {
    const live = this.proc?.models ?? [];
    return live.length > 0 ? live : AGY_STATIC_MODELS;
  }
  /** Abre o processo e uma sessão só para confirmar login e ler a lista real de modelos. */
  warm() {
    if (!this.warmup) {
      this.warmup = (async () => {
        try {
          const proc = this.ensureProcess();
          await proc.newSession();
          this.error = "";
        } catch (err) {
          this.error = errorText$1(err);
        } finally {
          this.checked = true;
          this.touch();
        }
      })();
      setTimeout(() => {
        this.warmup = null;
      }, 9e4).unref();
    }
    return this.warmup;
  }
  ask(model, opts) {
    const key = `${opts.sessionKey}|${model}`;
    const previous = this.queues.get(key) ?? Promise.resolve();
    const next = previous.catch(() => void 0).then(() => this.askOnce(key, model, opts, true));
    this.queues.set(key, next);
    return next;
  }
  shutdown() {
    if (this.idleTimer) clearTimeout(this.idleTimer);
    this.idleTimer = null;
    this.sessions.clear();
    this.proc?.stop();
    this.proc = null;
  }
  ensureProcess() {
    if (this.proc?.alive) return this.proc;
    this.sessions.clear();
    const cwd = mkdtempSync(join(tmpdir(), "colonia-zero-acp-"));
    const custom = process.env.COLONIA_AGY_CMD?.trim();
    if (custom) {
      const [command, ...args] = custom.split(/\s+/);
      this.proc = new AcpProcess({ command, args, cwd });
    } else {
      const launcher = resolve(this.root, "server/agy-acp-conta.py");
      this.proc = existsSync(launcher) ? new AcpProcess({ command: "python3", args: ["-I", launcher], cwd }) : new AcpProcess({ command: "agy", args: ["acp"], cwd });
    }
    return this.proc;
  }
  touch() {
    if (this.idleTimer) clearTimeout(this.idleTimer);
    this.idleTimer = setTimeout(() => this.shutdown(), AGY_IDLE_MS);
    this.idleTimer.unref();
  }
  async askOnce(key, model, opts, mayRetry) {
    this.touch();
    const proc = this.ensureProcess();
    try {
      let session = this.sessions.get(key);
      if (!session || session.uses >= AGY_SESSION_MAX_PROMPTS) {
        session = { id: await proc.newSession(model), uses: 0 };
        this.sessions.set(key, session);
      }
      session.uses += 1;
      const text = await proc.prompt(session.id, `${opts.system}

${opts.user}`, opts.timeoutMs ?? 6e4);
      if (!text.trim()) throw new Error("o modelo devolveu resposta vazia");
      this.error = "";
      this.checked = true;
      return text;
    } catch (err) {
      this.sessions.delete(key);
      if (mayRetry && !proc.alive) {
        return this.askOnce(key, model, opts, false);
      }
      this.error = errorText$1(err);
      throw err;
    } finally {
      this.touch();
    }
  }
}
const GROK_STATIC_MODELS = ["grok-4.7-build-fast", "grok-4.7", "grok-4.6", "grok-4.5"];
const GROK_MAX_PARALLEL = 2;
class GrokChannel {
  active = 0;
  waiting = [];
  cwd = null;
  error = "";
  get installed() {
    return hasBinary("grok");
  }
  async ask(model, opts) {
    await this.acquire();
    try {
      const text = await this.run(model, opts);
      this.error = "";
      return text;
    } catch (err) {
      this.error = errorText$1(err);
      throw err;
    } finally {
      this.release();
    }
  }
  acquire() {
    if (this.active < GROK_MAX_PARALLEL) {
      this.active += 1;
      return Promise.resolve();
    }
    return new Promise((res) => {
      this.waiting.push(() => {
        this.active += 1;
        res();
      });
    });
  }
  release() {
    this.active -= 1;
    this.waiting.shift()?.();
  }
  run(model, opts) {
    this.cwd ??= mkdtempSync(join(tmpdir(), "colonia-zero-grok-"));
    const cwd = this.cwd;
    return new Promise((resolvePromise, reject) => {
      const child = spawn(
        "grok",
        [
          "-p",
          opts.user,
          "--output-format",
          "json",
          "--no-memory",
          "--disable-web-search",
          "--no-subagents",
          "--no-plan",
          "--max-turns",
          "1",
          "--tools",
          "",
          "--system-prompt-override",
          opts.system,
          "-m",
          model,
          "--reasoning-effort",
          "low"
        ],
        { cwd, stdio: ["ignore", "pipe", "pipe"] }
      );
      let out = "";
      let errOut = "";
      const timer = setTimeout(() => {
        child.kill("SIGKILL");
        reject(new Error("tempo esgotado"));
      }, opts.timeoutMs ?? 75e3);
      child.stdout.setEncoding("utf8");
      child.stdout.on("data", (chunk) => {
        out += chunk;
      });
      child.stderr.setEncoding("utf8");
      child.stderr.on("data", (chunk) => {
        errOut = (errOut + chunk).slice(-400);
      });
      child.on("error", (err) => {
        clearTimeout(timer);
        reject(new Error(`não foi possível iniciar a CLI do Grok: ${err.message}`));
      });
      child.on("close", (code) => {
        clearTimeout(timer);
        const trimmed = out.trim();
        let text = "";
        try {
          const parsed = JSON.parse(trimmed);
          text = typeof parsed.text === "string" ? parsed.text : "";
          if (!text && parsed.error) {
            const msg = typeof parsed.error === "string" ? parsed.error : parsed.error.message || "";
            reject(new Error(`Grok: ${msg.slice(0, 160)}`));
            return;
          }
        } catch {
          text = "";
        }
        if (!text.trim()) {
          const detail = (errOut.trim().split("\n").pop() || trimmed.slice(0, 160) || "").slice(0, 160);
          reject(new Error(`CLI do Grok sem resposta (código ${code ?? "?"})${detail ? `: ${detail}` : ""}`));
          return;
        }
        resolvePromise(text);
      });
    });
  }
}
const binaryCache = /* @__PURE__ */ new Map();
function hasBinary(name) {
  const cached = binaryCache.get(name);
  if (cached !== void 0) return cached;
  const found = spawnSync("which", [name], { stdio: "ignore" }).status === 0;
  binaryCache.set(name, found);
  return found;
}
const agyChannel = new AgyChannel();
const grokChannel = new GrokChannel();
function shutdownChannels() {
  agyChannel.shutdown();
}
async function askModel(modelId, router, opts) {
  const channel = channelOfModel(modelId);
  if (channel === "agy") {
    if (!agyChannel.installed) throw new Error("agy não está instalado nesta máquina");
    return agyChannel.ask(modelId.slice("agy/".length), opts);
  }
  if (channel === "grok") {
    if (!grokChannel.installed) throw new Error("a CLI do Grok não está instalada nesta máquina");
    return grokChannel.ask(modelId.slice("grok/".length), opts);
  }
  if (!router) throw new Error("9Router não configurado no ambiente");
  return askRouter(router, modelId, opts);
}
const FAMILY_RANK = { codex: 0, claude: 1, gemini: 2, grok: 3, outros: 4 };
function prettyAgyName(model) {
  return model.name && model.name !== model.modelId ? model.name : model.modelId;
}
function buildCatalog(routerModels, routerName) {
  const catalog = [];
  for (const id of routerModels) {
    const family = familyOfModel(id);
    const info = { id, label: id, family, channel: "router" };
    if (family === "codex" || family === "claude") info.recommended = true;
    if (family === "gemini" && agyChannel.installed) info.note = `via ${routerName}; a rota indicada é o agy`;
    if (family === "grok" && grokChannel.installed) info.note = `via ${routerName}; a rota indicada é a CLI do Grok`;
    catalog.push(info);
  }
  if (agyChannel.installed) {
    for (const m of agyChannel.models) {
      if (/orchestrator/i.test(m.modelId)) continue;
      const family = familyOfModel(m.modelId);
      catalog.push({
        id: `agy/${m.modelId}`,
        label: `${prettyAgyName(m)} · agy`,
        family,
        channel: "agy",
        recommended: family === "gemini"
      });
    }
  }
  if (grokChannel.installed) {
    for (const m of GROK_STATIC_MODELS) {
      catalog.push({ id: `grok/${m}`, label: `${m} · CLI`, family: "grok", channel: "grok", recommended: true });
    }
  }
  const defaults = new Set(Object.values(AI_FAMILY_DEFAULT_MODEL));
  return catalog.sort(
    (a, b) => FAMILY_RANK[a.family] - FAMILY_RANK[b.family] || Number(defaults.has(b.id)) - Number(defaults.has(a.id)) || Number(Boolean(b.recommended)) - Number(Boolean(a.recommended))
  );
}
const CHUNK_SIZE = 6;
const PARALLEL = { router: 4, agy: 3, grok: 2 };
const FAMILIES = ["codex", "claude", "gemini", "grok"];
function readJsonBody(req) {
  return new Promise((resolve2, reject) => {
    const chunks = [];
    req.on("data", (chunk) => chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)));
    req.on("end", () => {
      try {
        const raw = Buffer.concat(chunks).toString("utf8");
        resolve2(raw ? JSON.parse(raw) : {});
      } catch (err) {
        reject(err);
      }
    });
    req.on("error", reject);
  });
}
function sendJson$1(res, status, payload) {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.end(JSON.stringify(payload));
}
function hostOf(url) {
  try {
    return new URL(url).host;
  } catch {
    return "";
  }
}
async function loadCatalog(routerId, waitForAgy) {
  const router = pickRouter(routerId);
  let routerModels = [];
  let routerError = "";
  if (router) {
    try {
      routerModels = await fetchRouterModels(router);
    } catch (err) {
      routerError = errorText$1(err);
    }
  } else {
    routerError = "variáveis do 9Router ausentes no ambiente";
  }
  if (agyChannel.installed && !agyChannel.checked) {
    const warm = agyChannel.warm();
    if (waitForAgy) {
      await Promise.race([warm, new Promise((r) => setTimeout(r, 8e3))]);
    }
  }
  const models = buildCatalog(routerModels, router?.name ?? "9Router");
  const ids = new Set(models.map((m) => m.id));
  const familyDefaults = {};
  for (const family of FAMILIES) {
    const preferred = AI_FAMILY_DEFAULT_MODEL[family];
    const ofFamily = models.filter((m) => m.family === family);
    const pick = ids.has(preferred) ? preferred : (ofFamily.find((m) => m.recommended) ?? ofFamily[0])?.id;
    if (pick) familyDefaults[family] = pick;
  }
  const defaultModel = FAMILIES.map((f) => familyDefaults[f]).find(Boolean) ?? models[0]?.id ?? "";
  return { router, routerError, models, familyDefaults, defaultModel };
}
function buildStatus(catalog) {
  const { router, routerError, models } = catalog;
  const routerCount = models.filter((m) => m.channel === "router").length;
  const agyCount = models.filter((m) => m.channel === "agy").length;
  const channels = [
    {
      id: "router",
      label: router?.name ?? "9Router",
      ok: Boolean(router) && !routerError,
      detail: routerError ? `sem conexão (${routerError})` : `${hostOf(router?.baseUrl ?? "")} · ${routerCount} modelos (Codex e Claude)`
    },
    {
      id: "agy",
      label: "agy (ACP)",
      ok: agyChannel.installed && !agyChannel.error,
      detail: !agyChannel.installed ? "agy não está instalado" : agyChannel.error ? `falhou: ${agyChannel.error}` : agyChannel.checked ? `sessão aberta · ${agyCount} modelos (Gemini)` : "abrindo a primeira sessão…"
    },
    {
      id: "grok",
      label: "Grok (CLI)",
      ok: grokChannel.installed && !grokChannel.error,
      detail: !grokChannel.installed ? "CLI do Grok não está instalada" : grokChannel.error ? `falhou: ${grokChannel.error}` : "CLI instalada; use Testar para confirmar o login"
    }
  ];
  return {
    ok: channels.some((c) => c.ok),
    routerId: router?.id ?? "",
    routers: listRouters().map((r) => ({ id: r.id, name: r.name, host: hostOf(r.baseUrl) })),
    channels,
    models,
    defaultModel: catalog.defaultModel,
    familyDefaults: catalog.familyDefaults,
    error: channels.some((c) => c.ok) ? void 0 : "nenhuma rota de IA disponível"
  };
}
function resolveModelId(requested, catalog) {
  const wanted = requested || catalog.defaultModel;
  if (!wanted) return "";
  if (channelOfModel(wanted) !== "router") return wanted;
  if (catalog.models.length === 0 || catalog.models.some((m) => m.id === wanted)) return wanted;
  return catalog.familyDefaults[familyOfModel(wanted)] ?? wanted;
}
const FORMAT_RULES = "Você participa de uma simulação e decide por conta própria, como o personagem descrito. Não use ferramentas, não peça esclarecimentos e não escreva nada fora do JSON pedido.";
function sayInstruction(item) {
  if (item.scenario === "debate" && item.kind === "move") {
    return 'Em "say", escreva o seu argumento sobre o tema em uma frase (até 28 palavras).';
  }
  if (item.kind === "vote") return 'Em "say", diga em uma frase curta por que vota assim.';
  if (item.kind === "policy") return 'Em "say", diga em uma frase curta o que pretende com essa plataforma.';
  return 'Em "say", dê o motivo em uma frase curta (até 16 palavras).';
}
function buildBatchPrompt(units) {
  const rep = units[0].rep;
  const system = `${String(rep.systemPrompt ?? "").trim()}

${FORMAT_RULES}`;
  const blocks = units.map((unit, i) => {
    const item = unit.rep;
    const options = item.options.map((o) => `"${o.id}" = ${o.label}`).join(" | ");
    const lines = [`### Situação ${i + 1}`, item.situation, `Opções: ${options}`, sayInstruction(item)];
    if (item.askPersuaded) {
      lines.push('Informe também "persuaded": de 0 a 10, o quanto o último argumento do outro abalou a sua posição.');
    }
    return lines.join("\n");
  });
  const example = units.some((u) => u.rep.askPersuaded) ? '[{"n":1,"choice":"<id da opção>","say":"<frase em pt-BR>","persuaded":3}]' : '[{"n":1,"choice":"<id da opção>","say":"<frase em pt-BR>"}]';
  const intro = units.length === 1 ? "Decida a situação abaixo escolhendo UMA opção pelo id." : `Há ${units.length} situações independentes abaixo. Decida cada uma escolhendo UMA opção pelo id.`;
  const user = [
    intro,
    "",
    blocks.join("\n\n"),
    "",
    `Responda APENAS com um array JSON com ${units.length} objeto(s), na ordem das situações:`,
    example
  ].join("\n");
  return { system, user };
}
function matchChoice(raw, options) {
  const text = String(raw ?? "").trim().toLowerCase();
  if (!text) return null;
  const exact = options.find((o) => o.id.toLowerCase() === text);
  if (exact) return exact.id;
  const byLabel = options.find((o) => o.label.toLowerCase() === text);
  if (byLabel) return byLabel.id;
  const contains = options.filter((o) => text.includes(o.id.toLowerCase()) || text.includes(o.label.toLowerCase()));
  if (contains.length === 1) return contains[0].id;
  if (options.some((o) => o.id === "cooperate") && options.some((o) => o.id === "defect")) {
    if (/defect|trair|tomar|atacar|sonegar|vantagem/.test(text)) return "defect";
    if (/coop|dividir|tratado|dialog|contribu|justo/.test(text)) return "cooperate";
  }
  return null;
}
function extractObjects(rawText) {
  const cleaned = rawText.replace(/```(?:json)?/gi, "").trim();
  const start = cleaned.indexOf("[");
  const end = cleaned.lastIndexOf("]");
  if (start >= 0 && end > start) {
    try {
      const arr = JSON.parse(cleaned.slice(start, end + 1));
      if (Array.isArray(arr)) {
        return arr.filter((x) => typeof x === "object" && x !== null);
      }
    } catch {
    }
  }
  const objects = [];
  for (const match of cleaned.matchAll(/\{[^{}]*\}/g)) {
    try {
      const obj = JSON.parse(match[0]);
      if (typeof obj === "object" && obj !== null) objects.push(obj);
    } catch {
    }
  }
  return objects;
}
function parseBatchAnswer(rawText, units) {
  const answers = /* @__PURE__ */ new Map();
  const objects = extractObjects(rawText);
  objects.forEach((obj, position) => {
    const n = Number(obj.n);
    const index = Number.isInteger(n) && n >= 1 && n <= units.length ? n - 1 : position;
    if (index >= units.length || answers.has(index)) return;
    const choice = matchChoice(obj.choice ?? obj.action ?? obj.vote, units[index].rep.options);
    if (!choice) return;
    const persuadedRaw = Number(obj.persuaded);
    answers.set(index, {
      choice,
      say: String(obj.say ?? obj.thought ?? "").trim().slice(0, 220),
      persuaded: Number.isFinite(persuadedRaw) ? Math.max(0, Math.min(10, persuadedRaw)) : void 0
    });
  });
  return answers;
}
async function runLimited(tasks, limit) {
  let next = 0;
  const worker = async () => {
    while (next < tasks.length) {
      const current = next++;
      await tasks[current]();
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, tasks.length) }, worker));
}
async function decideItems(items, catalog, fallbackModel) {
  const startedAt = Date.now();
  const units = /* @__PURE__ */ new Map();
  for (const item of items) {
    const model = resolveModelId(item.model || fallbackModel, catalog);
    const key = `${model}|${item.speciesId}|${item.dedupKey}`;
    const unit = units.get(key);
    if (unit) unit.items.push(item);
    else units.set(key, { model, rep: item, items: [item] });
  }
  const groups = /* @__PURE__ */ new Map();
  for (const unit of units.values()) {
    const key = `${unit.model}|${unit.rep.speciesId}`;
    const list = groups.get(key);
    if (list) list.push(unit);
    else groups.set(key, [unit]);
  }
  const results = [];
  const tasks = { router: [], agy: [], grok: [] };
  let calls = 0;
  let failed = 0;
  const fail = (unit, reason) => {
    failed += unit.items.length;
    for (const item of unit.items) {
      results.push({
        requestId: item.requestId,
        thought: `Sem resposta do modelo (${reason}); decidiu pela regra local.`,
        model: unit.model || "sem modelo",
        usedFallback: true,
        error: reason
      });
    }
  };
  for (const list of groups.values()) {
    for (let i = 0; i < list.length; i += CHUNK_SIZE) {
      const chunk = list.slice(i, i + CHUNK_SIZE);
      const model = chunk[0].model;
      if (!model) {
        for (const unit of chunk) fail(unit, "nenhum modelo disponível");
        continue;
      }
      tasks[channelOfModel(model)].push(async () => {
        calls += 1;
        const { system, user } = buildBatchPrompt(chunk);
        let answers;
        try {
          const raw = await askModel(model, catalog.router, {
            system,
            user,
            temperature: chunk[0].rep.temperature ?? 0.4,
            // Modelos que raciocinam gastam tokens antes do texto: o limite precisa de folga
            maxTokens: 700 + 180 * chunk.length,
            sessionKey: chunk[0].rep.speciesId
          });
          answers = parseBatchAnswer(raw, chunk);
          if (answers.size === 0) {
            console.warn(`[colonia-zero] ${model} respondeu fora do formato: ${raw.replace(/\s+/g, " ").slice(0, 400)}`);
            throw new Error("resposta fora do formato");
          }
        } catch (err) {
          const reason = errorText$1(err);
          console.warn(`[colonia-zero] ${model} falhou em ${chunk.length} situação(ões): ${reason}`);
          for (const unit of chunk) fail(unit, reason);
          return;
        }
        chunk.forEach((unit, index) => {
          const answer = answers.get(index);
          if (!answer) {
            console.warn(`[colonia-zero] ${model} deixou a situação ${index + 1} de ${chunk.length} sem resposta`);
            fail(unit, "resposta incompleta");
            return;
          }
          const action = answer.choice === "cooperate" || answer.choice === "defect" ? answer.choice : void 0;
          for (const item of unit.items) {
            results.push({
              requestId: item.requestId,
              choice: answer.choice,
              action,
              thought: answer.say || "Decisão tomada.",
              persuaded: answer.persuaded,
              model,
              usedFallback: false
            });
          }
        });
      });
    }
  }
  await Promise.all([
    runLimited(tasks.router, PARALLEL.router),
    runLimited(tasks.agy, PARALLEL.agy),
    runLimited(tasks.grok, PARALLEL.grok)
  ]);
  return {
    results,
    meta: { situations: items.length, unique: units.size, calls, failed, ms: Date.now() - startedAt }
  };
}
async function testModel(modelId, catalog) {
  const model = resolveModelId(modelId, catalog);
  const startedAt = Date.now();
  try {
    const raw = await askModel(model, catalog.router, {
      system: `Você é um agente de teste de conexão.

${FORMAT_RULES}`,
      user: [
        "Decida a situação abaixo escolhendo UMA opção pelo id.",
        "",
        "### Situação 1",
        "Teste de conexão do simulador.",
        'Opções: "ok" = Estou respondendo',
        'Em "say", diga em até 10 palavras qual modelo você é.',
        "",
        "Responda APENAS com um array JSON com 1 objeto(s), na ordem das situações:",
        '[{"n":1,"choice":"<id da opção>","say":"<frase em pt-BR>"}]'
      ].join("\n"),
      temperature: 0.2,
      maxTokens: 700,
      sessionKey: "teste-de-conexao"
    });
    const objects = extractObjects(raw);
    const say = String(objects[0]?.say ?? "").trim() || raw.trim().slice(0, 120);
    return { ok: true, model, ms: Date.now() - startedAt, say: say.slice(0, 160) };
  } catch (err) {
    return { ok: false, model, ms: Date.now() - startedAt, error: errorText$1(err) };
  }
}
const NARRATE_TIMEOUT_MS = 9e4;
async function narrateRun(body, catalog) {
  const startedAt = Date.now();
  const requested = body.model || catalog.familyDefaults.claude || AI_FAMILY_DEFAULT_MODEL.claude;
  const model = resolveModelId(requested, catalog);
  const run = body.run;
  if (!run || typeof run !== "object" || !Array.isArray(run.groups) || !Array.isArray(run.series)) {
    return { ok: false, model, ms: 0, error: "resumo da run ausente ou incompleto" };
  }
  const style = isNarrationStyle(body.style) ? body.style : "documentario";
  const { system, user, spg } = buildNarrationPrompt(run, style, Number(body.secondsPerGeneration));
  let timer;
  try {
    const raw = await Promise.race([
      askModel(model, catalog.router, {
        system,
        user,
        temperature: style === "empolgado" ? 0.8 : 0.6,
        maxTokens: 2500,
        sessionKey: "roteiro-narrado",
        timeoutMs: NARRATE_TIMEOUT_MS,
        noThinking: true
      }),
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error("tempo esgotado (90 s)")), NARRATE_TIMEOUT_MS + 2e3);
      })
    ]);
    try {
      const script = parseNarrationScript(raw);
      return { ok: true, model, ms: Date.now() - startedAt, script, secondsPerGeneration: spg };
    } catch (err) {
      console.warn(`[colonia-zero] roteiro de ${model} fora do formato: ${raw.replace(/\s+/g, " ").slice(0, 400)}`);
      throw err;
    }
  } catch (err) {
    return { ok: false, model, ms: Date.now() - startedAt, secondsPerGeneration: spg, error: errorText$1(err) };
  } finally {
    if (timer) clearTimeout(timer);
  }
}
function attachMiddleware(middlewares) {
  middlewares.use(async (req, res, next) => {
    const url = req.url || "";
    if (!url.startsWith("/api/ai/")) {
      next();
      return;
    }
    const query = new URL(url, "http://localhost").searchParams;
    try {
      if (url.startsWith("/api/ai/status") && req.method === "GET") {
        const catalog = await loadCatalog(query.get("router") || void 0, true);
        sendJson$1(res, 200, buildStatus(catalog));
        return;
      }
      if (url.startsWith("/api/ai/decide") && req.method === "POST") {
        const body = await readJsonBody(req);
        const items = Array.isArray(body.items) ? body.items : [];
        if (items.length === 0) {
          sendJson$1(res, 200, { results: [], meta: { situations: 0, unique: 0, calls: 0, failed: 0, ms: 0 } });
          return;
        }
        const catalog = await loadCatalog(body.router, false);
        sendJson$1(res, 200, await decideItems(items, catalog, body.defaultModel || catalog.defaultModel));
        return;
      }
      if (url.startsWith("/api/ai/narrate") && req.method === "POST") {
        const body = await readJsonBody(req);
        const catalog = await loadCatalog(body.router, false);
        sendJson$1(res, 200, await narrateRun(body, catalog));
        return;
      }
      if (url.startsWith("/api/ai/test") && req.method === "POST") {
        const body = await readJsonBody(req);
        const catalog = await loadCatalog(body.router, false);
        sendJson$1(res, 200, await testModel(body.model || catalog.defaultModel, catalog));
        return;
      }
    } catch (err) {
      sendJson$1(res, 500, { error: errorText$1(err) });
      return;
    }
    next();
  });
}
function aiProxyPlugin() {
  return {
    name: "colonia-zero-ai-proxy",
    configureServer(server) {
      agyChannel.configure(server.config.root);
      attachMiddleware(server.middlewares);
      server.httpServer?.once("close", shutdownChannels);
    },
    configurePreviewServer(server) {
      agyChannel.configure(server.config.root);
      attachMiddleware(server.middlewares);
      server.httpServer?.once("close", shutdownChannels);
    }
  };
}
const MAX_BYTES = 2 * 1024 * 1024 * 1024;
const MAX_IMAGE_BYTES = 25 * 1024 * 1024;
const FOLDER_NAME = "Colonia Zero";
function videoFolder() {
  const home = homedir();
  const pt = join(home, "Vídeos");
  const base = existsSync(pt) ? pt : join(home, "Videos");
  return join(base, FOLDER_NAME);
}
function slugify(raw) {
  const slug = raw.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/\.(mp4|webm|mkv|mov|png)$/i, "").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60).replace(/-+$/g, "");
  return slug || "colonia-zero";
}
function timestamp(d = /* @__PURE__ */ new Date()) {
  const p = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}_${p(d.getHours())}-${p(d.getMinutes())}-${p(d.getSeconds())}`;
}
function extensionFor(contentType, filename) {
  const ct = contentType.toLowerCase();
  if (ct.includes("image/png") || !ct && /\.png$/i.test(filename)) return "png";
  if (ct.includes("mp4")) return "mp4";
  if (ct.includes("webm")) return "webm";
  return /\.mp4$/i.test(filename) ? "mp4" : "webm";
}
let ffmpegCache;
function findFfmpeg() {
  if (ffmpegCache !== void 0) return ffmpegCache;
  ffmpegCache = null;
  for (const dir of (process.env.PATH ?? "").split(delimiter)) {
    if (!dir) continue;
    const candidate = join(dir, "ffmpeg");
    try {
      accessSync(candidate, constants.X_OK);
      ffmpegCache = candidate;
      break;
    } catch {
    }
  }
  return ffmpegCache;
}
const converting = /* @__PURE__ */ new Set();
function convertToMp4(ffmpeg, input, output) {
  const partial = `${output}.part`;
  converting.add(output);
  let child;
  try {
    child = spawn(
      ffmpeg,
      [
        "-hide_banner",
        "-loglevel",
        "error",
        "-y",
        "-i",
        input,
        "-c:v",
        "libx264",
        "-preset",
        "veryfast",
        "-crf",
        "20",
        "-pix_fmt",
        "yuv420p",
        "-c:a",
        "aac",
        "-movflags",
        "+faststart",
        "-f",
        "mp4",
        partial
      ],
      { stdio: ["ignore", "ignore", "pipe"] }
    );
  } catch (err) {
    converting.delete(output);
    console.warn("[video] ffmpeg não iniciou:", err);
    return;
  }
  let stderr = "";
  child.stderr?.on("data", (chunk) => {
    if (stderr.length < 4e3) stderr += chunk.toString("utf8");
  });
  child.on("error", (err) => {
    converting.delete(output);
    console.warn("[video] ffmpeg falhou:", err.message);
  });
  child.on("close", (code) => {
    void (async () => {
      try {
        if (code === 0) {
          await promises.rename(partial, output);
          console.log(`[video] mp4 pronto: ${output}`);
        } else {
          await promises.rm(partial, { force: true });
          console.warn(`[video] ffmpeg saiu com código ${code}: ${stderr.trim()}`);
        }
      } catch (err) {
        console.warn("[video] erro ao finalizar mp4:", err);
      } finally {
        converting.delete(output);
      }
    })();
  });
}
function sendJson(res, status, payload) {
  if (res.headersSent || res.writableEnded) return;
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.end(JSON.stringify(payload));
}
function errorText(err) {
  return err instanceof Error ? err.message : String(err);
}
async function handleSave(req, res) {
  let rawName = "";
  const header = req.headers["x-filename"];
  const headerValue = Array.isArray(header) ? header[0] : header;
  if (headerValue) {
    try {
      rawName = decodeURIComponent(headerValue);
    } catch {
      rawName = headerValue;
    }
  }
  const contentType = String(req.headers["content-type"] ?? "");
  const ext = extensionFor(contentType, rawName);
  const isImage = ext === "png";
  const limit = isImage ? MAX_IMAGE_BYTES : MAX_BYTES;
  const tooBig = isImage ? "Imagem maior que 25 MB." : "Vídeo maior que 2 GB.";
  const declared = Number(req.headers["content-length"] ?? "0");
  if (Number.isFinite(declared) && declared > limit) {
    req.resume();
    sendJson(res, 413, { ok: false, error: tooBig });
    return;
  }
  const dir = videoFolder();
  await promises.mkdir(dir, { recursive: true });
  const base = `${slugify(rawName)}_${timestamp()}`;
  let finalPath = join(dir, `${base}.${ext}`);
  for (let i = 2; existsSync(finalPath); i += 1) finalPath = join(dir, `${base}-${i}.${ext}`);
  const partPath = `${finalPath}.part`;
  const written = await new Promise((resolve2, reject) => {
    const out = createWriteStream(partPath);
    let bytes = 0;
    let failed = false;
    const fail = (err) => {
      if (failed) return;
      failed = true;
      req.unpipe(out);
      req.resume();
      out.destroy();
      reject(err);
    };
    req.on("data", (chunk) => {
      bytes += chunk.length;
      if (bytes > limit) fail(new Error(tooBig));
    });
    req.on("aborted", () => fail(new Error("Envio interrompido pelo navegador.")));
    req.on("error", (err) => fail(err));
    out.on("error", (err) => fail(err));
    out.on("finish", () => {
      if (!failed) resolve2(bytes);
    });
    req.pipe(out);
  }).catch(async (err) => {
    await promises.rm(partPath, { force: true }).catch(() => void 0);
    throw err;
  });
  if (written === 0) {
    await promises.rm(partPath, { force: true });
    sendJson(res, 400, { ok: false, error: isImage ? "Corpo vazio: nenhuma imagem recebida." : "Corpo vazio: nenhum vídeo recebido." });
    return;
  }
  await promises.rename(partPath, finalPath);
  let mp4Path;
  if (ext === "webm") {
    const ffmpeg = findFfmpeg();
    if (ffmpeg) {
      mp4Path = finalPath.replace(/\.webm$/i, ".mp4");
      convertToMp4(ffmpeg, finalPath, mp4Path);
    }
  }
  sendJson(res, 200, { ok: true, path: finalPath, size: written, ...mp4Path ? { mp4Path, mp4Pending: true } : {} });
}
async function handleList(res) {
  const dir = videoFolder();
  let names = [];
  try {
    names = await promises.readdir(dir);
  } catch {
    sendJson(res, 200, { ok: true, dir, files: [] });
    return;
  }
  const files = [];
  for (const name of names) {
    if (name.startsWith(".") || name.endsWith(".part")) continue;
    try {
      const st = await promises.stat(join(dir, name));
      if (!st.isFile()) continue;
      const path = join(dir, name);
      files.push({ name, path, size: st.size, mtime: st.mtimeMs });
    } catch {
    }
  }
  for (const pending of converting) {
    const name = pending.slice(dir.length + 1);
    if (!files.some((f) => f.path === pending)) files.push({ name, path: pending, size: 0, mtime: Date.now(), converting: true });
  }
  files.sort((a, b) => b.mtime - a.mtime);
  sendJson(res, 200, { ok: true, dir, files });
}
function attach(middlewares) {
  middlewares.use((req, res, next) => {
    const url = (req.url ?? "").split("?")[0];
    if (!url.startsWith("/api/video/")) {
      next();
      return;
    }
    let task = null;
    if (url === "/api/video/save" && req.method === "POST") task = handleSave(req, res);
    else if (url === "/api/video/list" && req.method === "GET") task = handleList(res);
    if (!task) {
      next();
      return;
    }
    task.catch((err) => {
      console.warn("[video] erro:", errorText(err));
      sendJson(res, 500, { ok: false, error: errorText(err) });
    });
  });
}
function videoServerPlugin() {
  return {
    name: "colonia-zero-video-server",
    configureServer(server) {
      attach(server.middlewares);
    },
    configurePreviewServer(server) {
      attach(server.middlewares);
    }
  };
}
const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".ttf": "font/ttf",
  ".txt": "text/plain; charset=utf-8",
  ".mp4": "video/mp4",
  ".webm": "video/webm",
  ".wasm": "application/wasm"
};
function sendText(res, status, text) {
  if (res.headersSent) {
    res.end();
    return;
  }
  res.statusCode = status;
  res.setHeader("Content-Type", "text/plain; charset=utf-8");
  res.end(text);
}
async function serveStatic(distDir, req, res) {
  if (req.method !== "GET" && req.method !== "HEAD") {
    sendText(res, 405, "Método não permitido");
    return;
  }
  const rawPath = decodeURIComponent((req.url ?? "/").split("?")[0].split("#")[0]);
  if (rawPath.startsWith("/api/")) {
    sendText(res, 404, "Rota não encontrada");
    return;
  }
  const safe = normalize(rawPath).replace(/^([/\\])+/, "");
  let file = resolve(distDir, safe);
  if (file !== distDir && !file.startsWith(distDir + sep)) {
    sendText(res, 403, "Proibido");
    return;
  }
  let stat = await promises.stat(file).catch(() => null);
  if (stat?.isDirectory()) {
    file = join(file, "index.html");
    stat = await promises.stat(file).catch(() => null);
  }
  if (!stat || !stat.isFile()) {
    if (extname(rawPath) && rawPath.startsWith("/assets/")) {
      sendText(res, 404, "Arquivo não encontrado");
      return;
    }
    file = join(distDir, "index.html");
    stat = await promises.stat(file).catch(() => null);
    if (!stat) {
      sendText(res, 500, "Build do jogo ausente: rode o instalador do app de novo.");
      return;
    }
  }
  const ext = extname(file).toLowerCase();
  res.statusCode = 200;
  res.setHeader("Content-Type", MIME[ext] ?? "application/octet-stream");
  res.setHeader("Content-Length", String(stat.size));
  res.setHeader(
    "Cache-Control",
    file.includes(`${sep}assets${sep}`) ? "public, max-age=31536000, immutable" : "no-cache"
  );
  if (req.method === "HEAD") {
    res.end();
    return;
  }
  await new Promise((done) => {
    const stream = createReadStream(file);
    stream.on("error", () => {
      res.destroy();
      done();
    });
    stream.on("end", () => done());
    stream.pipe(res);
  });
}
function listenOn(server, port, host) {
  return new Promise((ok, fail) => {
    const onError = (err) => {
      server.off("listening", onListening);
      fail(err);
    };
    const onListening = () => {
      server.off("error", onError);
      const addr = server.address();
      ok(typeof addr === "object" && addr ? addr.port : port);
    };
    server.once("error", onError);
    server.once("listening", onListening);
    server.listen(port, host);
  });
}
async function startDesktopServer(opts) {
  const host = opts.host ?? "127.0.0.1";
  const distDir = realpathSync(opts.dist);
  const stack = [];
  const server = createServer((req, res) => {
    let i = 0;
    const next = (err) => {
      if (err) {
        sendText(res, 500, err instanceof Error ? err.message : String(err));
        return;
      }
      const handler = stack[i++];
      if (!handler) {
        serveStatic(distDir, req, res).catch((e) => sendText(res, 500, String(e)));
        return;
      }
      try {
        const out = handler(req, res, next);
        if (out && typeof out.catch === "function") {
          out.catch((e) => sendText(res, 500, String(e)));
        }
      } catch (e) {
        sendText(res, 500, String(e));
      }
    };
    next();
  });
  server.requestTimeout = 0;
  const fakePreview = {
    middlewares: { use: (fn) => void stack.push(fn) },
    config: { root: opts.root },
    httpServer: server
  };
  for (const plugin of [aiProxyPlugin(), videoServerPlugin()]) {
    const hook = plugin.configurePreviewServer;
    const fn = typeof hook === "function" ? hook : hook?.handler;
    await fn?.call({}, fakePreview);
  }
  const preferred = opts.port ?? 47178;
  let port = preferred;
  for (let attempt = 0; ; attempt++) {
    try {
      port = await listenOn(server, preferred + attempt, host);
      break;
    } catch (err) {
      const code = err.code;
      if (code !== "EADDRINUSE" || attempt >= 9) throw err;
    }
  }
  return {
    url: `http://${host}:${port}/`,
    port,
    close: () => new Promise((done) => {
      server.closeAllConnections?.();
      server.close(() => done());
    })
  };
}
export {
  startDesktopServer
};
