import { ai } from "@workspace/integrations-gemini-ai";
import { logger } from "./logger";

// Parses a final-score screenshot from Standoff 2 with Gemini vision.
// Returns per-player stats matched to the given nicknames, or null when the
// model is not confident enough (match then goes to manual admin review).

export type ParsedPlayerStats = {
  nickname: string;
  kills: number;
  deaths: number;
  assists: number;
  mvp: boolean;
  damage: number;
};

export type ParsedResult = {
  confident: boolean;
  winnerNickname: string;
  score: string;
  players: ParsedPlayerStats[];
};

export async function parseResultScreenshot(
  imageDataUrl: string,
  expectedNicknames: string[],
): Promise<ParsedResult | null> {
  const m = /^data:(image\/[a-z+.-]+);base64,(.+)$/i.exec(imageDataUrl);
  if (!m) return null;
  const [, mimeType, data] = m;
  const prompt = [
    "Это финальный скриншот счёта матча Standoff 2 (или похожего шутера).",
    `Ожидаемые ники игроков: ${expectedNicknames.join(", ")}.`,
    "Определи победителя, итоговый счёт и статистику каждого ожидаемого игрока (kills, deaths, assists, mvp, damage).",
    "Сопоставляй ники нечётко (регистр/похожие символы). Если скриншот не является экраном результатов, ники не найдены или данные не читаются — confident=false.",
    'Ответь строго JSON: {"confident":boolean,"winnerNickname":string,"score":string,"players":[{"nickname":string,"kills":number,"deaths":number,"assists":number,"mvp":boolean,"damage":number}]}',
    "winnerNickname должен быть ровно одним из ожидаемых ников (тем, кто победил). В players включай только ожидаемых игроков, с их точными ожидаемыми никами.",
  ].join("\n");
  try {
    const resp = await ai.models.generateContent({
      model: "gemini-2.5-flash",
      contents: [
        {
          role: "user",
          parts: [
            { inlineData: { mimeType: mimeType!, data: data! } },
            { text: prompt },
          ],
        },
      ],
      config: { responseMimeType: "application/json", maxOutputTokens: 8192 },
    });
    const parsed = JSON.parse(resp.text ?? "") as ParsedResult;
    if (
      typeof parsed?.confident !== "boolean" ||
      typeof parsed?.winnerNickname !== "string" ||
      !Array.isArray(parsed?.players)
    )
      return null;
    return parsed;
  } catch (err) {
    logger.warn({ err }, "result screenshot parsing failed");
    return null;
  }
}

// Validates an anticheat screenshot: 'ss' must look like a game screenshot,
// 'ms' must look like a process manager / task manager. Fail-open: returns
// valid=true when the model is unavailable or unsure (admins can re-check).
export async function validateCheckScreenshot(
  kind: "ss" | "ms",
  imageDataUrl: string,
): Promise<{ valid: boolean; reason: string }> {
  const m = /^data:(image\/[a-z+.-]+);base64,(.+)$/i.exec(imageDataUrl);
  if (!m) return { valid: true, reason: "" };
  const [, mimeType, data] = m;
  const expectation =
    kind === "ss"
      ? "скриншотом из игры Standoff 2 (игровой процесс, лобби или меню игры)"
      : "скриншотом менеджера процессов / диспетчера задач (список запущенных приложений или процессов на телефоне или ПК)";
  const prompt = [
    `Проверь: является ли это изображение ${expectation}?`,
    "Если это явно НЕ то (случайное фото, мем, пустой экран, другая игра/приложение) — valid=false и короткая причина по-русски.",
    "Если сомневаешься или изображение похоже на требуемое — valid=true.",
    'Ответь строго JSON: {"valid":boolean,"reason":string}',
  ].join("\n");
  try {
    const resp = await ai.models.generateContent({
      model: "gemini-2.5-flash",
      contents: [
        {
          role: "user",
          parts: [
            { inlineData: { mimeType: mimeType!, data: data! } },
            { text: prompt },
          ],
        },
      ],
      config: { responseMimeType: "application/json", maxOutputTokens: 1024 },
    });
    const parsed = JSON.parse(resp.text ?? "") as {
      valid?: boolean;
      reason?: string;
    };
    if (typeof parsed?.valid !== "boolean") return { valid: true, reason: "" };
    return { valid: parsed.valid, reason: parsed.reason ?? "" };
  } catch (err) {
    logger.warn({ err }, "check screenshot validation failed (fail-open)");
    return { valid: true, reason: "" };
  }
}
