import type { GenerationReferenceInput } from "@/types/api";

export function workbenchReferenceKey(jobId: string, reference: GenerationReferenceInput) {
  return JSON.stringify([jobId, reference.mediaId, reference.roleKey, reference.roleLabel]);
}

export function mentionedWorkbenchRounds(text: string): number[] {
  const digits = "零一二三四五六七八九";
  const places: Record<string, number> = { 十: 10, 百: 100, 千: 1000, 万: 10000 };
  const rounds = new Set<number>();

  for (const [, token] of text.matchAll(/第\s*([0-9０-９]+|[零〇一二两三四五六七八九十百千万]+)\s*轮/g)) {
    const normalized = token.normalize("NFKC").replace(/[〇两]/g, (digit) => digit === "两" ? "二" : "零");
    let round = Number(normalized);
    if (Number.isNaN(round)) {
      let section = 0;
      let digit = 0;
      round = 0;
      for (const character of normalized) {
        if (character === "万") {
          round += (section + digit || 1) * places.万;
          section = 0;
          digit = 0;
        } else if (places[character]) {
          section += (digit || 1) * places[character];
          digit = 0;
        } else {
          digit = digits.indexOf(character);
        }
      }
      round += section + digit;
    }
    if (Number.isSafeInteger(round) && round > 0) rounds.add(round);
    if (rounds.size === 4) break;
  }

  return [...rounds];
}
