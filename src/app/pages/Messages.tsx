import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { Icon } from "../../components/Icons";
import { useAuth } from "../AuthProvider";
import { friendlyError } from "../lib/errors";
import {
  loadContacts, loadConversations, loadMessages, markRead, roleLabel,
  sendMessage, startConversation,
  type ChatMessage, type Contact, type Conversation,
} from "../lib/messages";
import { Avatar } from "../ui";

function when(iso: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  const today = new Date();
  const sameDay = d.toDateString() === today.toDateString();
  return sameDay
    ? d.toLocaleTimeString("en-NG", { hour: "numeric", minute: "2-digit" })
    : d.toLocaleDateString("en-NG", { day: "numeric", month: "short" });
}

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
    <section className="page">
      <div className="head">
        <div>
          <h1>Messages</h1>
          <p className="muted">
            {profile?.role === "tenant"
              ? "Write to your landlord, and to the agent who manages your home."
              : profile?.role === "agent"
                ? "Write to your landlords and to the tenants on the properties you manage."
                : "Write to your tenants and your agents, right inside Oga Landlord."}
          </p>
        </div>
        <button className="bt dark" type="button" onClick={() => setStarting((v) => !v)}>
          {starting ? "Cancel" : <><Icon name="plus" size={18} />New message</>}
        </button>
      </div>
      {error && <p className="msg" role="alert">{error}</p>}

      <div className={`msgwrap${active ? " open" : ""}`}>
        <div className="card listcard">
          {starting && (
            <>
              <h2 className="nomt">Start a conversation</h2>
              {contacts.length === 0 && (
                <p className="muted">
                  {profile?.role === "tenant"
                    ? "Your landlord will appear here once your portal is set up."
                    : profile?.role === "agent"
                      ? "Connect with a landlord first, and their tenants will appear here."
                      : "Invite a tenant to the portal or connect an agent, and they will appear here."}
                </p>
              )}
              <div className="convlist">
                {(newContacts.length ? newContacts : contacts).map((c) => (
                  <button key={c.userId} type="button" className="convitem" disabled={busy} onClick={() => void startWith(c)}>
                    <Avatar name={c.name} />
                    <span className="who2">
                      <strong>{c.name}</strong>
                      <span><span className="rolelabel">{roleLabel(c.role)}</span>{c.context ? ` · ${c.context}` : ""}</span>
                    </span>
                    <Icon name="arrow" size={18} />
                  </button>
                ))}
              </div>
            </>
          )}
          {!starting && (
            <>
              {convs === null && !error && <p className="muted">Loading…</p>}
              {convs !== null && convs.length === 0 && (
                <div className="empty">
                  <span className="sic gold"><Icon name="chat" size={20} /></span>
                  <h2>No conversations yet</h2>
                  <p className="muted">Start one with the New message button.</p>
                </div>
              )}
              <div className="convlist">
                {(convs ?? []).map((c) => (
                  <button key={c.id} type="button" className={`convitem${active?.id === c.id ? " on" : ""}`} onClick={() => void openThread(c)}>
                    <Avatar name={c.otherName} />
                    <span className="who2">
                      <strong>{c.otherName}</strong>
                      <span><span className="rolelabel">{roleLabel(c.otherRole)}</span>{c.lastBody ? ` · ${c.lastBody}` : " · Say hello"}</span>
                    </span>
                    <span className="who2 convmeta">
                      <span>{when(c.lastAt)}</span>
                      {c.unread > 0 && <span className="navbadge">{c.unread > 99 ? "99+" : c.unread}</span>}
                    </span>
                  </button>
                ))}
              </div>
            </>
          )}
        </div>

        <div className="card threadcard">
          {!active ? (
            <div className="empty">
              <span className="sic gold"><Icon name="chat" size={20} /></span>
              <h2>Pick a conversation</h2>
              <p className="muted">Your messages stay private between the two of you.</p>
            </div>
          ) : (
            <div className="thread">
              <div className="threadhead">
                <button type="button" className="bt mini" onClick={() => setActive(null)} aria-label="Back to conversations">
                  <Icon name="prev" size={16} />Back
                </button>
                <Avatar name={active.otherName} />
                <span className="who2">
                  <strong>{active.otherName}</strong>
                  <span className="rolelabel">{roleLabel(active.otherRole)}</span>
                </span>
              </div>
              <div className="threadbody" ref={bodyRef}>
                {thread.length === 0 && <p className="muted">No messages yet. Say hello.</p>}
                {thread.map((m) => (
                  <div key={m.id} className={`msgbubble ${m.senderId === profile?.user_id ? "me" : "them"}`}>
                    {m.body}
                    <small>{when(m.createdAt)}{m.senderId === profile?.user_id && m.readAt ? " · Read" : ""}</small>
                  </div>
                ))}
              </div>
              <form className="composer" onSubmit={send}>
                <label className="sr-only" htmlFor="msg-body">Write a message</label>
                <textarea id="msg-body" name="body" maxLength={2000} rows={2} placeholder={`Message ${active.otherName}…`} required />
                <button className="bt dark" type="submit" disabled={busy}>
                  <Icon name="send" size={18} />{busy ? "Sending…" : "Send"}
                </button>
              </form>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
