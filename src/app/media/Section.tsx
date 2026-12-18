import { countLabel, inScope, type MediaRow } from "../lib/media";
import { MediaGallery } from "./Gallery";
import { MediaManager } from "./Manager";

/** Photos and videos for one place (the building, or one unit). Landlords manage them; agents and tenants only look. */
export function MediaSection({ title, place, propertyId, unitId, rows, canManage, ownerBytes, ownerLimit, onChanged, collapsible = false, agentId }: {
  title: string; place: string; propertyId: string; unitId: string | null; rows: MediaRow[]; canManage: boolean; ownerBytes: number; ownerLimit: number;
  onChanged: () => Promise<void>; collapsible?: boolean; agentId?: string;
}) {
  const ready = inScope(rows, unitId);
  if (!canManage && ready.length === 0) return null;
  const inner = canManage
    ? <MediaManager propertyId={propertyId} unitId={unitId} rows={rows} ownerBytes={ownerBytes} ownerLimit={ownerLimit} place={place} onChanged={onChanged} agentId={agentId} />
    : <MediaGallery items={ready} place={place} />;
  if (collapsible) {
    return (
      <details className="msec">
        <summary><span>{title}</span><span className="muted">{countLabel(ready)}</span></summary>
        {inner}
      </details>
    );
  }
  return (
    <div className="msec open">
      <div className="msec-head"><h2>{title}</h2><span className="muted">{countLabel(ready)}</span></div>
      {inner}
    </div>
  );
}
