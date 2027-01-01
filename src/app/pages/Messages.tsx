import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { Icon } from "../../components/Icons";
import { useAuth } from "../AuthProvider";
import { friendlyError } from "../lib/errors";
import {
  loadContacts, loadConversations, loadMessages, markRead, roleLabel,
  sendMessage, startConversation,
  type ChatMessage, type Contact, type Conversation,
} from "../lib/messages";
import { initials } from "../ui";

function when(iso: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  const today = new Date();
  const sameDay = d.toDateString() === today.toDateString();
  return sameDay
    ? d.toLocaleTimeString("en-NG", { hour: "numeric", minute: "2-digit" })
    : d.toLocaleDateString("en-NG", { day: "numeric", month: "short" });
}

const roleClass = (role: string) =>
  role === "agent" ? "cl-role-agent" : role === "landlord" ? "cl-role-landlord" : "cl-role-tenant";

/** Messages: conversations with the people you have a real relationship with —
    landlord and tenant, landlord and agent, agent and tenant. */
export function Messages() {
  const { profile } = useAuth();
  const [convs, setConvs] = useState<Conversation[] | null>(null);
  const [contacts, setContacts] = useState<Contact[]>([]);
  const [active, setActive] = useState<Conversation | null>(null);
  const [thread, setThread] = useState<ChatMessage[]>([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [starting, setStarting] = useState(false);
  const bodyRef = useRef<HTMLDivElement>(null);

  const refreshList = useCallback(async () => {
    const [c, p] = await Promise.all([loadConversations(), loadContacts()]);
    setConvs(c);
    setContacts(p);
    return c;
  }, []);

  useEffect(() => {
    let live = true;
    refreshList().catch((e: { message?: string; code?: string }) => live && setError(friendlyError(e)));
    const timer = window.setInterval(() => { void refreshList().catch(() => undefined); }, 30_000);
    return () => { live = false; window.clearInterval(timer); };
  }, [refreshList]);

  const openThread = useCallback(async (conv: Conversation) => {
    setActive(conv);
    setStarting(false);
    try {
      const msgs = await loadMessages(conv.id);
      setThread(msgs);
      await markRead(conv.id);
      setConvs((prev) => (prev ?? []).map((c) => (c.id === conv.id ? { ...c, unread: 0 } : c)));
    } catch (e) {
      setError(friendlyError(e as { message?: string; code?: string }));
    }
  }, []);

  // Gentle polling while a thread is open, so replies appear without refresh.
  useEffect(() => {
    if (!active) return;
    const timer = window.setInterval(() => {
      void loadMessages(active.id).then(async (msgs) => {
        setThread((prev) => (msgs.length === prev.length ? prev : msgs));
        await markRead(active.id);
      }).catch(() => undefined);
    }, 15_000);
    return () => window.clearInterval(timer);
  }, [active]);

  useEffect(() => {
    const el = bodyRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [thread, active]);

  async function startWith(contact: Contact) {
    setBusy(true);
    setError("");
    try {
      const id = await startConversation(contact.userId);
      const list = await refreshList();
      const conv = list.find((c) => c.id === id) ?? {
        id, otherId: contact.userId, otherName: contact.name, otherRole: contact.role,
        lastBody: null, lastAt: null, unread: 0,
      };
      await openThread(conv);
    } catch (e) {
      setError(friendlyError(e as { message?: string; code?: string }));
    } finally {
      setBusy(false);
    }
  }

  async function send(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!active || busy) return;
    const form = e.currentTarget;
    const body = String(new FormData(form).get("body") ?? "").trim();
    if (!body) return;
    setBusy(true);
    setError("");
    try {
      await sendMessage(active.id, body);
      form.reset();
      setThread(await loadMessages(active.id));
      void refreshList().catch(() => undefined);
    } catch (err) {
      setError(friendlyError(err as { message?: string; code?: string }));
    } finally {
      setBusy(false);
    }
  }

  const newContacts = contacts.filter((c) => !(convs ?? []).some((v) => v.otherId === c.userId));

  return (
    <section className="cl-page cl-page-fill">
      <div className="cl-head-row">
        <div>
          <h1 className="cl-page-h">Messages</h1>
          <p className="cl-page-sub">Landlord, agent and tenant conversations — kept with the rent records.</p>
        </div>
        <span className="cl-grow" />
        <button className="cl-btn cl-btn-primary cl-btn-sm" type="button" onClick={() => setStarting((v) => !v)}>
          {starting ? "Cancel" : <><Icon name="plus" size={16} />New message</>}
        </button>
      </div>

      {error && <p className="cl-msg" role="alert">{error}</p>}

      <div className={`cl-msg-wrap${active ? " open" : ""}`}>
        <div className="cl-card cl-conv-list" role="listbox" aria-label="Conversations">
          {starting ? (
            <>
              <h2 className="cl-panel-h cl-conv-h">Start a conversation</h2>
              {contacts.length === 0 && (
                <p className="cl-hint cl-conv-pad">
                  {profile?.role === "tenant"
                    ? "Your landlord will appear here once your portal is set up."
                    : profile?.role === "agent"
                      ? "Connect with a landlord first, and their tenants will appear here."
                      : "Invite a tenant to the portal or connect an agent, and they will appear here."}
                </p>
              )}
              {(newContacts.length ? newContacts : contacts).map((c) => (
                <button key={c.userId} type="button" className="cl-conv" disabled={busy} onClick={() => void startWith(c)}>
                  <span className="cl-avatar" aria-hidden="true">{initials(c.name)}</span>
                  <span className="cl-grow">
                    <b>{c.name}</b>
                    <span className={`cl-role-chip ${roleClass(c.role)}`}>
                      {roleLabel(c.role)}{c.context ? ` · ${c.context}` : ""}
                    </span>
                  </span>
                  <Icon name="arrow" size={18} />
                </button>
              ))}
            </>
          ) : (
            <>
              {convs === null && !error && <p className="cl-muted cl-conv-pad">Loading…</p>}
              {convs !== null && convs.length === 0 && (
                <div className="cl-empty cl-conv-empty">
                  <span className="cl-emptyic"><Icon name="chat" size={20} /></span>
                  <h2 className="cl-panel-h">No conversations yet</h2>
                  <p className="cl-muted">Start one with the New message button.</p>
                </div>
              )}
              {(convs ?? []).map((c) => (
                <button
                  key={c.id}
                  type="button"
                  className={`cl-conv${active?.id === c.id ? " on" : ""}`}
                  aria-selected={active?.id === c.id}
                  onClick={() => void openThread(c)}
                >
                  <span className="cl-avatar" aria-hidden="true">{initials(c.otherName)}</span>
                  <span className="cl-grow">
                    <b>{c.otherName}</b>
                    <small>{c.lastBody ?? "Say hello"}</small>
                    <span className={`cl-role-chip ${roleClass(c.otherRole)}`}>{roleLabel(c.otherRole)}</span>
                  </span>
                  <span className="cl-when">{when(c.lastAt)}</span>
                  {c.unread > 0 && <span className="cl-unread" aria-label={`${c.unread} unread`} />}
                </button>
              ))}
              {(convs?.length ?? 0) > 0 && (
                <p className="cl-hint cl-conv-pad">
                  Tenants and agents see their own side of these conversations in their accounts, with the same role labels.
                </p>
              )}
            </>
          )}
        </div>

        <div className="cl-card cl-thread">
          {!active ? (
            <div className="cl-empty cl-thread-empty">
              <span className="cl-emptyic"><Icon name="chat" size={20} /></span>
              <h2 className="cl-panel-h">Pick a conversation</h2>
              <p className="cl-muted">Your messages stay private between the two of you.</p>
            </div>
          ) : (
            <>
              <div className="cl-thread-head">
                <button type="button" className="cl-btn cl-btn-ghost cl-btn-sm cl-thread-back" onClick={() => setActive(null)} aria-label="Back to conversations">
                  <Icon name="prev" size={16} />Back
                </button>
                <span className="cl-avatar" aria-hidden="true">{initials(active.otherName)}</span>
                <span className="cl-grow">
                  <b>{active.otherName}</b>
                  <small>{roleLabel(active.otherRole)}</small>
                </span>
                <span className={`cl-role-chip ${roleClass(active.otherRole)}`}>{roleLabel(active.otherRole)}</span>
              </div>
              <div className="cl-thread-body" ref={bodyRef}>
                {thread.length === 0 && <p className="cl-sys-msg">No messages yet. Say hello.</p>}
                {thread.map((m) => {
                  const mine = m.senderId === profile?.user_id;
                  return (
                    <div key={m.id} className={`cl-bubble ${mine ? "me" : "them"}`}>
                      {!mine && <span className="cl-who-line">{roleLabel(active.otherRole)}</span>}
                      {m.body}
                      <small>{when(m.createdAt)}{mine && m.readAt ? " · Read" : ""}</small>
                    </div>
                  );
                })}
              </div>
              <form className="cl-composer" onSubmit={send}>
                <label className="cl-sr-only" htmlFor="msg-body">Write a message</label>
                <input
                  id="msg-body"
                  name="body"
                  type="text"
                  maxLength={2000}
                  placeholder={`Message ${active.otherName.split(" ")[0]}…`}
                  autoComplete="off"
                  required
                />
                <button className="cl-btn cl-btn-primary cl-btn-sm cl-send" type="submit" disabled={busy}>
                  <Icon name="send" size={16} />{busy ? "Sending…" : "Send"}
                </button>
              </form>
            </>
          )}
        </div>
      </div>
    </section>
  );
}
