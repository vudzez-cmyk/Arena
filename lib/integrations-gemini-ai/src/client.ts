import { GoogleGenAI } from "@google/genai";

// Supports two modes:
// 1. Replit AI Integrations proxy: AI_INTEGRATIONS_GEMINI_BASE_URL + AI_INTEGRATIONS_GEMINI_API_KEY
// 2. Direct Google API key: GEMINI_API_KEY
// If neither is configured, ai is null and callers should fail-open.

function createClient(): GoogleGenAI | null {
  const proxyBase = process.env["AI_INTEGRATIONS_GEMINI_BASE_URL"];
  const proxyKey = process.env["AI_INTEGRATIONS_GEMINI_API_KEY"];
  const directKey = process.env["GEMINI_API_KEY"];

  if (proxyBase && proxyKey) {
    return new GoogleGenAI({
      apiKey: proxyKey,
      httpOptions: { apiVersion: "", baseUrl: proxyBase },
    });
  }

  if (directKey) {
    return new GoogleGenAI({ apiKey: directKey });
  }

  console.warn(
    "[integrations-gemini-ai] No Gemini credentials found — AI features will be disabled (fail-open).",
  );
  return null;
}

export const ai: GoogleGenAI | null = createClient();
