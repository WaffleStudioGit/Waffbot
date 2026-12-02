import { flavorLocalReply } from "../persona.js";

export type ReminderCommand = {
  text: string;
  whenHint?: string;
};

export type ReminderToolResult = {
  ok: true;
  reminder: ReminderCommand;
  reply: string;
  stub: true;
};

/** In-memory stub store — replaced later by a real scheduler. */
const reminders: ReminderCommand[] = [];

export function listReminders(): readonly ReminderCommand[] {
  return reminders;
}

export function clearRemindersForTests(): void {
  reminders.length = 0;
}

export function parseReminderCommand(text: string): ReminderCommand | null {
  const trimmed = text.trim();
  const normalized = trimmed.toLowerCase();

  const remindMe = trimmed.match(/^remind\s+me\s+(?:to\s+)?(.+)$/i);
  if (remindMe?.[1]) {
    return splitWhen(remindMe[1]);
  }

  const setReminder = trimmed.match(/^set\s+(?:a\s+)?reminder\s+(?:to\s+)?(.+)$/i);
  if (setReminder?.[1]) {
    return splitWhen(setReminder[1]);
  }

  if (/\b(remind|reminder)\b/.test(normalized) && normalized.length < 200) {
    const cleaned = trimmed.replace(/^(please\s+)?(can\s+you\s+)?/i, "");
    const body = cleaned.replace(/^remind\s+me\s+(to\s+)?/i, "").replace(/^set\s+(a\s+)?reminder\s+(to\s+)?/i, "");
    if (body.length > 0 && body !== trimmed) {
      return splitWhen(body);
    }
  }

  return null;
}

function splitWhen(body: string): ReminderCommand {
  const whenMatch = body.match(/\b(in\s+\d+\s+(?:minute|minutes|hour|hours|day|days)|tomorrow|tonight|at\s+\d{1,2}(?::\d{2})?\s*(?:am|pm)?)\b/i);
  if (!whenMatch || whenMatch.index === undefined) {
    return { text: body.trim() };
  }
  const whenHint = whenMatch[0];
  const text = `${body.slice(0, whenMatch.index)} ${body.slice(whenMatch.index + whenMatch[0].length)}`
    .replace(/\s+/g, " ")
    .trim();
  return { text: text || body.trim(), whenHint };
}

export async function runReminderTool(command: ReminderCommand): Promise<ReminderToolResult> {
  reminders.push(command);
  const when = command.whenHint ? ` ${command.whenHint}` : "";
  const base = `Reminder set${when}: "${command.text}" (stub — not scheduled yet).`;
  return {
    ok: true,
    reminder: command,
    reply: flavorLocalReply(base),
    stub: true,
  };
}
