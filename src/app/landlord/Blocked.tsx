import { useCallback, useEffect, useState } from "react";
import { friendlyError } from "../lib/errors";
import { formatDate } from "../lib/format";
import { supabase } from "../supabase";

interface BlockRow { connect_id: string; display_name: string; created_at: string }

/** People you have blocked, with a way to undo it. Renders nothing when the list is empty. */
export function BlockedList({ version, onChanged }: { version: number; onChanged: (message: string) => void }) {
  const [rows, setRows] = useState<BlockRow[]>([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const { data, error: err } = await supabase.rpc("list_my_blocks");
    if (err) return setError(friendlyError(err));
    setRows((data ?? []) as BlockRow[]);
  }, []);

  useEffect(() => {
    void load();
  }, [load, version]);

  async function unblock(r: BlockRow) {
    setBusy(true);
    const { error: err } = await supabase.rpc("unblock_connect_id", { p_connect_id: r.connect_id });
    setBusy(false);
    if (err) return setError(friendlyError(err));
    setError("");
    await load();
    onChanged(`${r.display_name} is unblocked. They can find you and send requests again.`);
  }

  if (rows.length === 0 && !error) return null;
  return (
    <>
      <h2>Blocked</h2>
      <p className="muted">Blocked people can’t find you or send you requests. They are not told.</p>
      {error && <p className="msg" role="alert">{error}</p>}
      {rows.map((r) => (
        <div key={r.connect_id} className="card">
          <div className="chead">
            <div className="grow"><strong>{r.display_name}</strong><p className="muted">{r.connect_id} · blocked {formatDate(r.created_at.slice(0, 10))}</p></div>
            <button className="bt mini" type="button" onClick={() => void unblock(r)} disabled={busy}>Unblock</button>
          </div>
        </div>
      ))}
    </>
  );
}
