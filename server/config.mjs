import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const ROOT_DIR = path.resolve(__dirname, "..");

/**
 * Load key=value pairs from .env file without overriding existing process.env
 * (so Coolify / systemd environment variables always take precedence).
 */
export function loadLocalEnv(envPath = path.join(ROOT_DIR, ".env")) {
  if (!fs.existsSync(envPath)) return;
  try {
    const raw = fs.readFileSync(envPath, "utf8");
    for (const line of raw.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#") || !trimmed.includes("=")) continue;
      const eq = trimmed.indexOf("=");
      const key = trimmed.slice(0, eq).trim();
      let val = trimmed.slice(eq + 1).trim();
      if (
        (val.startsWith('"') && val.endsWith('"')) ||
        (val.startsWith("'") && val.endsWith("'"))
      ) {
        val = val.slice(1, -1);
      }
      if (key && !(key in process.env)) {
        process.env[key] = val;
      }
    }
  } catch (err) {
    console.warn("[Fathy] Failed to read local .env:", err instanceof Error ? err.message : err);
  }
}

loadLocalEnv();

function splitCsv(raw) {
  return String(raw || "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
}

const DEFAULT_AGY_MODELS = [
  "gemini-3.8-flash-medium",
  "gemini-4-hydrogen-medium",
  "gemini-3.8-flash-low",
  "gpt-oss-120b-medium",
];

/**
 * Normalize `agy-api` base URL so `https://agy.starbelt.com.eg`, `https://agy.starbelt.com.eg/`,
 * and `https://agy.starbelt.com.eg/v1` all resolve cleanly to `https://agy.starbelt.com.eg/v1`.
 */
export function normalizeAgyApiUrl(rawUrl) {
  const cleaned = String(rawUrl || "https://agy.starbelt.com.eg")
    .trim()
    .replace(/\/+$/, "");
  if (!cleaned) return "https://agy.starbelt.com.eg/v1";
  if (/\/v1$/i.test(cleaned)) return cleaned;
  return `${cleaned}/v1`;
}

/**
 * Build the prioritized AI route chain using the self-hosted `agy-api` service exclusively
 * (`POST <AGY_API_URL>/v1/chat/completions` with `AGY_API_KEY`).
 * All legacy AI providers (Groq, official Gemini API, Requesty, UnoRouter, Logfare, and local loopback gateway)
 * have been replaced by `agy-api`.
 */
export function buildProviderChain(env = process.env) {
  const chain = [];
  const seen = new Set();

  const pushRoute = (provider, baseUrl, apiKey, model, defaultCooldownSec) => {
    if (!apiKey || !baseUrl || !model) return;
    const key = `${provider}:${model}`;
    if (seen.has(key)) return;
    seen.add(key);
    chain.push({ provider, baseUrl, apiKey, model, defaultCooldownSec });
  };

  const agyApiKey = (
    env.AGY_API_KEY ||
    env.AGY_API_PASSWORD ||
    ""
  ).trim();
  const agyBaseUrl = normalizeAgyApiUrl(
    env.AGY_API_URL || "https://agy.starbelt.com.eg",
  );
  const configuredModels = splitCsv(env.AGY_MODELS || env.AGY_MODEL);
  const agyModels = configuredModels.length > 0 ? configuredModels : DEFAULT_AGY_MODELS;

  if (agyApiKey) {
    for (const model of agyModels) {
      pushRoute("agy-api", agyBaseUrl, agyApiKey, model, 15);
    }
  }

  return chain;
}

export function getConfig(env = process.env) {
  const port = Number.parseInt(env.PORT || "8000", 10) || 8000;
  const evolutionBaseUrl = (
    env.EVOLUTION_BASE_URL ||
    env.VITE_EVOLUTION_BASE_URL ||
    "https://wa.starbelt.com.eg"
  )
    .trim()
    .replace(/\/+$/, "");
  const evolutionApiKey = (
    env.STARBELT_API_KEY ||
    env.VITE_STARBELT_API_KEY ||
    env.EVOLUTION_API_KEY ||
    ""
  ).trim();
  const evolutionInstance = (
    env.STARBELT_INSTANCE ||
    env.VITE_STARBELT_INSTANCE ||
    "starbelt"
  ).trim();
  const ownerNumber = (env.FATHY_OWNER_NUMBER || env.STARBELT_SENDER || "201208840531")
    .trim()
    .replace(/^\+/, "");
  const publicBaseUrl = (
    env.APP_PUBLIC_URL ||
    env.COOLIFY_URL ||
    "https://maker.starbelt.com.eg"
  )
    .split(",")[0]
    .trim()
    .replace(/\/+$/, "");
  const webhookUrl = (
    env.FATHY_WEBHOOK_URL || `${publicBaseUrl}/api/fathy/webhook`
  ).trim();
  const autoRegisterWebhook = (env.FATHY_AUTO_WEBHOOK || "true").toLowerCase() !== "false";
  const sessionTtlMinutes = Number.parseFloat(env.FATHY_SESSION_TTL_MINUTES || "15") || 15;
  const maxHistoryMessages = Number.parseInt(env.FATHY_MAX_HISTORY_MESSAGES || "150", 10) || 150;
  const maxContextChars = Number.parseInt(env.FATHY_MAX_CONTEXT_CHARS || "60000", 10) || 60000;
  const supabaseUrl = (
    env.SUPABASE_URL ||
    env.VITE_SUPABASE_URL ||
    "https://xzbjxhuvjbiucbtjwpbv.supabase.co"
  )
    .trim()
    .replace(/\/+$/, "");
  const supabaseAnonKey = (
    env.SUPABASE_ANON_KEY ||
    env.VITE_SUPABASE_ANON_KEY ||
    "sb_publishable_QRmU1-08UfRJaAbmiAXCgw_Xvwmd86K"
  ).trim();

  // Speech-to-Text (ElevenLabs Scribe v3 bilingual Egyptian Arabic + English)
  const elevenLabsApiKey = (env.ELEVENLABS_API_KEY || env.XI_API_KEY || "").trim();
  const elevenLabsBaseUrl = (env.ELEVENLABS_BASE_URL || "https://api.elevenlabs.io")
    .trim()
    .replace(/\/+$/, "");
  const elevenLabsSttModel = (env.ELEVENLABS_STT_MODEL || "scribe_v3").trim();
  const elevenLabsUseKeyterms =
    (env.ELEVENLABS_USE_KEYTERMS || "true").toLowerCase() !== "false";
  const transcribeAudio = (env.FATHY_TRANSCRIBE_AUDIO || "true").toLowerCase() !== "false";
  const maxAudioSeconds = Number.parseInt(env.FATHY_MAX_AUDIO_SECONDS || "180", 10) || 180;

  return {
    port,
    evolutionBaseUrl,
    evolutionApiKey,
    evolutionInstance,
    ownerNumber,
    publicBaseUrl,
    webhookUrl,
    autoRegisterWebhook,
    sessionTtlMs: sessionTtlMinutes * 60 * 1000,
    maxHistoryMessages,
    maxContextChars,
    supabaseUrl,
    supabaseAnonKey,
    transcribeAudio,
    maxAudioSeconds,
    stt: {
      elevenLabsApiKey,
      elevenLabsBaseUrl,
      elevenLabsModel: elevenLabsSttModel,
      useKeyterms: elevenLabsUseKeyterms,
    },
    providers: buildProviderChain(env),
  };
}
