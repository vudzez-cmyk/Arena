import { createWorker } from "tesseract.js";
import { logger } from "./logger";

// ---------------------------------------------------------------------------
// OCR-based match result parsing — replaces Gemini Vision.
//
// Strategy:
//   1. Run Tesseract OCR on the result screenshot (RUS + ENG).
//   2. Find K/D or K/D/A number triplets scattered across lines.
//   3. Match each triplet to the nearest expected nickname.
//   4. Winner = higher kills (fewer deaths on tie).
//   5. If fewer than 2 clear stat groups are found → manual admin review.
// ---------------------------------------------------------------------------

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

/** Run Tesseract on the image and extract text. */
async function ocrText(imageDataUrl: string): Promise<string> {
  const worker = await createWorker(["rus", "eng"], 1, {
    // suppress verbose progress logs
    logger: () => undefined,
  });
  try {
    const {
      data: { text },
    } = await worker.recognize(imageDataUrl);
    return text;
  } finally {
    await worker.terminate();
  }
}

/** Index of the line that best matches a nickname (case-insensitive, partial). */
function findNickLine(lines: string[], nick: string): number {
  const low = nick.toLowerCase();
  for (let i = 0; i < lines.length; i++) {
    if (lines[i].toLowerCase().includes(low)) return i;
  }
  // Try longest word in nickname (handles OCR misreads of shorter parts)
  const word = low
    .split(/\W+/)
    .sort((a, b) => b.length - a.length)[0];
  if (word && word.length >= 3) {
    for (let i = 0; i < lines.length; i++) {
      if (lines[i].toLowerCase().includes(word)) return i;
    }
  }
  return -1;
}

interface KDA {
  kills: number;
  deaths: number;
  assists: number;
  lineIdx: number;
}

/** Extract all plausible K/D/A triples from OCR text. */
function extractKDA(lines: string[]): KDA[] {
  // Match things like "12/3/5", "12 / 3 / 5", "12-3-5", "12 3 5"
  const sep = "[\\s/\\\\|\\-:]+";
  const re = new RegExp(`\\b(\\d{1,3})${sep}(\\d{1,3})${sep}(\\d{1,3})\\b`, "g");

  const results: KDA[] = [];
  for (let i = 0; i < lines.length; i++) {
    let m: RegExpExecArray | null;
    re.lastIndex = 0;
    while ((m = re.exec(lines[i])) !== null) {
      const k = parseInt(m[1]!);
      const d = parseInt(m[2]!);
      const a = parseInt(m[3]!);
      // Filter clearly impossible values
      if (k <= 99 && d <= 99 && a <= 99) {
        results.push({ kills: k, deaths: d, assists: a, lineIdx: i });
      }
    }
  }
  return results;
}

/** Parse K/D/A result from a Standoff 2 scoreboard screenshot. */
export async function parseResultScreenshot(
  imageDataUrl: string,
  expectedNicknames: string[],
): Promise<ParsedResult | null> {
  try {
    const raw = await ocrText(imageDataUrl);
    const lines = raw
      .split("\n")
      .map((l) => l.trim())
      .filter((l) => l.length > 0);

    const kdaGroups = extractKDA(lines);

    if (kdaGroups.length < 2) {
      logger.warn(
        { found: kdaGroups.length },
        "OCR found fewer than 2 K/D/A groups — sending to manual review",
      );
      return { confident: false, winnerNickname: "", score: "", players: [] };
    }

    // Assign each expected nickname the KDA group closest to its mention.
    const players: ParsedPlayerStats[] = [];
    const usedGroupIdx = new Set<number>();

    for (const nick of expectedNicknames) {
      const nickLine = findNickLine(lines, nick);
      let bestIdx = -1;
      let bestDist = Infinity;

      for (let gi = 0; gi < kdaGroups.length; gi++) {
        if (usedGroupIdx.has(gi)) continue;
        const dist =
          nickLine >= 0
            ? Math.abs(kdaGroups[gi]!.lineIdx - nickLine)
            : gi; // fallback: assign in order
        if (dist < bestDist) {
          bestDist = dist;
          bestIdx = gi;
        }
      }

      if (bestIdx < 0) continue;
      usedGroupIdx.add(bestIdx);
      const g = kdaGroups[bestIdx]!;
      players.push({
        nickname: nick,
        kills: g.kills,
        deaths: g.deaths,
        assists: g.assists,
        mvp: false,
        damage: 0,
      });
    }

    if (players.length < 2) {
      return { confident: false, winnerNickname: "", score: "", players };
    }

    // Winner: more kills; on tie, fewer deaths.
    const winner = players.reduce((best, p) =>
      p.kills > best.kills || (p.kills === best.kills && p.deaths < best.deaths)
        ? p
        : best,
    );

    const score = players
      .map((p) => `${p.kills}/${p.deaths}/${p.assists}`)
      .join(" vs ");

    logger.info(
      { winner: winner.nickname, score },
      "OCR parsed match result",
    );

    return {
      confident: true,
      winnerNickname: winner.nickname,
      score,
      players,
    };
  } catch (err) {
    logger.warn({ err }, "OCR result parsing failed");
    return null;
  }
}

/** Anticheat screenshot validation — fail-open (admins review manually). */
export async function validateCheckScreenshot(
  _kind: "ss" | "ms",
  _imageDataUrl: string,
): Promise<{ valid: boolean; reason: string }> {
  return { valid: true, reason: "" };
}
