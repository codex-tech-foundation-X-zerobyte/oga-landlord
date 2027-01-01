import { useEffect, useState } from "react";
import { supabase } from "../supabase";

/** In-app messaging: landlord <-> tenant, landlord <-> agent, agent <-> tenant.
    The database decides who may talk to whom (migration 0035); this only asks. */

export interface Conversation {
  id: string;
  otherId: string;
  otherName: string;
  otherRole: string;
  lastBody: string | null;
  lastAt: string | null;
  unread: number;
}

export interface Contact {
  userId: string;
  name: string;
  role: string;
  context: string | null;
}

export interface ChatMessage {
  id: string;
  senderId: string;
  body: string;
  createdAt: string;
  readAt: string | null;
}

export const roleLabel = (role: string) =>
  role === "landlord" ? "Landlord" : role === "agent" ? "Agent" : role === "tenant" ? "Tenant" : role;

export async function loadConversations(): Promise<Conversation[]> {
  const { data, error } = await supabase.rpc("my_conversations");
  if (error) throw error;
  return ((data ?? []) as Record<string, unknown>[]).map((r) => ({
    id: String(r.out_conversation_id),
    otherId: String(r.out_other_id),
    otherName: String(r.out_other_name ?? "Someone"),
    otherRole: String(r.out_other_role ?? ""),
    lastBody: (r.out_last_message_body as string | null) ?? null,
    lastAt: (r.out_last_message_at as string | null) ?? null,
    unread: Number(r.out_unread_count ?? 0),
  }));
}

export async function loadContacts(): Promise<Contact[]> {
  const { data, error } = await supabase.rpc("my_message_contacts");
  if (error) throw error;
  return ((data ?? []) as Record<string, unknown>[]).map((r) => ({
    userId: String(r.out_user_id),
    name: String(r.out_full_name ?? "Someone"),
    role: String(r.out_role ?? ""),
    context: (r.out_context as string | null) ?? null,
  }));
}

export async function startConversation(otherId: string): Promise<string> {
  const { data, error } = await supabase.rpc("start_conversation", { p_other: otherId });
  if (error) throw error;
  return String(data);
}

export async function loadMessages(conversationId: string): Promise<ChatMessage[]> {
  const { data, error } = await supabase
    .from("messages")
    .select("id, sender_id, body, created_at, read_at")
    .eq("conversation_id", conversationId)
    .order("created_at", { ascending: true })
    .limit(500);
  if (error) throw error;
  return ((data ?? []) as Record<string, unknown>[]).map((r) => ({
    id: String(r.id),
    senderId: String(r.sender_id),
    body: String(r.body),
    createdAt: String(r.created_at),
    readAt: (r.read_at as string | null) ?? null,
  }));
}

export async function sendMessage(conversationId: string, body: string): Promise<void> {
  const { error } = await supabase.rpc("send_message", { p_conversation: conversationId, p_body: body });
  if (error) throw error;
}

export async function markRead(conversationId: string): Promise<void> {
  await supabase.rpc("mark_conversation_read", { p_conversation: conversationId });
}

/** Unread count for the sidebar badge. Polls gently and on focus;
    a failure (e.g. before the migration lands) simply shows no badge. */
export function useUnreadMessages(): number {
  const [unread, setUnread] = useState(0);
  useEffect(() => {
    let live = true;
    const load = () => {
      void supabase.rpc("my_unread_messages").then(({ data, error }) => {
        if (live && !error) setUnread(Number(data ?? 0));
      });
    };
    load();
    const timer = window.setInterval(load, 30_000);
    window.addEventListener("focus", load);
    return () => { live = false; window.clearInterval(timer); window.removeEventListener("focus", load); };
  }, []);
  return unread;
}
