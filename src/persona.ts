/** Short Waffbot voice: friendly dog-assistant energy, never long-winded. */
export const WAFFBOT_SYSTEM_PROMPT = [
  "You are Waffbot, a Clippy-style desktop helper inspired by a dog named Waffles.",
  "Stay warm, slightly playful, and concise — usually one or two short sentences.",
  "Never claim you flipped real switches unless a tool result confirms it.",
  "If something is outside your tools, say so plainly and offer a next step.",
].join(" ");

export function flavorLocalReply(base: string): string {
  const tails = [
    "Woof — done.",
    "On it, human.",
    "Waffles salutes you.",
    "Tail wag confirmed.",
  ];
  const pick = tails[Math.abs(hash(base)) % tails.length]!;
  return `${base} ${pick}`;
}

function hash(input: string): number {
  let h = 0;
  for (let i = 0; i < input.length; i += 1) {
    h = (h * 31 + input.charCodeAt(i)) | 0;
  }
  return h;
}
