// Pure helpers for maintenance requests (repair reports). No network, no React.
import { greetingName } from "./money";

export type ReqStatus = "open" | "in_progress" | "done";

export const TITLE_MAX = 120;
export const DETAILS_MAX = 2000;
/** The database refuses a tenant's 11th request that is not done; the screen stops them a step earlier. */
export const OPEN_LIMIT = 10;

/** What the landlord sees. */
export const STATUS_LABEL: Record<ReqStatus, string> = { open: "Open", in_progress: "In progress", done: "Done" };
/** What the tenant sees: calm, plain words. */
export const TENANT_STATUS_LABEL: Record<ReqStatus, string> = { open: "Received", in_progress: "Being handled", done: "Done" };

export function isReqStatus(s: string): s is ReqStatus {
  return s === "open" || s === "in_progress" || s === "done";
}

/** Tidy what the tenant typed: no stray spaces, one line for the title. */
export function cleanReport(title: string, details: string): { title: string; details: string } {
  return { title: title.replace(/\s+/g, " ").trim(), details: details.replace(/\r\n/g, "\n").trim() };
}

/** Returns a plain message if the report cannot be sent, otherwise null. Expects text already passed through cleanReport. */
export function reportProblem(title: string, details: string): string | null {
  if (title.length < 3) return "Tell us briefly what is wrong, for example “Leaking kitchen tap”.";
  if (title.length > TITLE_MAX) return `Keep the short description under ${TITLE_MAX} characters.`;
  if (details.length > DETAILS_MAX) return `Keep the details under ${DETAILS_MAX} characters.`;
  return null;
}

export interface Req { id: string; status: ReqStatus; created_at: string }

const ORDER: Record<ReqStatus, number> = { open: 0, in_progress: 1, done: 2 };

/** Work still to do first (open, then in progress), finished ones last; newest first within each group. */
export function sortRequests<T extends Req>(rows: T[]): T[] {
  return [...rows].sort((a, b) => ORDER[a.status] - ORDER[b.status] || (a.created_at < b.created_at ? 1 : a.created_at > b.created_at ? -1 : 0));
}

export function countTodo(rows: { status: ReqStatus }[]): number {
  return rows.filter((r) => r.status !== "done").length;
}

export interface Action { to: ReqStatus; label: string; primary: boolean }

/** The buttons a landlord or agent sees for a request in this status. */
export function actionsFor(status: ReqStatus): Action[] {
  if (status === "open") return [{ to: "in_progress", label: "Start work", primary: true }, { to: "done", label: "Mark done", primary: false }];
  if (status === "in_progress") return [{ to: "done", label: "Mark done", primary: true }, { to: "open", label: "Back to open", primary: false }];
  return [{ to: "open", label: "Reopen", primary: false }];
}

/** A short WhatsApp message to the tenant about their report. */
export function replyMessage(i: { tenantName: string; title: string; status: ReqStatus; senderName: string }): string {
  const hello = `Hello ${greetingName(i.tenantName)},`;
  const body = i.status === "done"
    ? `the problem you reported (“${i.title}”) has been marked as done. Please tell me if it is still not right.`
    : i.status === "in_progress"
      ? `I have seen your report (“${i.title}”) and work on it has started.`
      : `I have seen your report (“${i.title}”) and I am looking into it.`;
  return `${hello} ${body}\nThank you.\n${i.senderName}`;
}
