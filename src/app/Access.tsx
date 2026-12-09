import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { useAuth } from "./AuthProvider";
import { agentCan, anyAgentCan, senderName, type Conn, type Perm } from "./lib/access";
import { supabase } from "./supabase";

interface Access {
  isAgent: boolean;
  loaded: boolean;
  conns: Conn[];
  /** May the signed-in person do this on this landlord's property? A landlord always may on their own. */
  can: (ownerId: string, propertyId: string, perm: Perm) => boolean;
  /** Does at least one connection give all of these permissions? Landlords always yes. */
  canAny: (...perms: Perm[]) => boolean;
  /** The name to sign a receipt or reminder with. */
  sender: (ownerId: string) => string;
}

const Ctx = createContext<Access | null>(null);

export function AccessProvider({ children }: { children: ReactNode }) {
  const { profile } = useAuth();
  const isAgent = profile?.role === "agent";
  const [conns, setConns] = useState<Conn[]>([]);
  const [loaded, setLoaded] = useState(!isAgent);

  useEffect(() => {
    if (!isAgent) { setLoaded(true); return; }
    let active = true;
    void supabase.rpc("list_my_connections").then(({ data }) => {
      if (!active) return;
      setConns(((data ?? []) as Conn[]).filter((c) => c.my_role === "agent"));
      setLoaded(true);
    });
    return () => {
      active = false;
    };
  }, [isAgent]);

  const value = useMemo<Access>(() => ({
    isAgent, loaded, conns,
    can: (ownerId, propertyId, perm) => (isAgent ? agentCan(conns, ownerId, propertyId, perm) : ownerId === profile?.user_id),
    canAny: (...perms) => (isAgent ? anyAgentCan(conns, ...perms) : true),
    sender: (ownerId) => senderName(profile?.full_name ?? "", isAgent, conns, ownerId),
  }), [isAgent, loaded, conns, profile]);

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useAccess(): Access {
  const v = useContext(Ctx);
  if (!v) throw new Error("useAccess must be used inside AccessProvider");
  return v;
}
