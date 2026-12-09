import { useEffect, useState } from "react";
import { inScope, type MediaRow } from "../lib/media";
import { loadMedia } from "../lib/mediaApi";
import { MediaGallery } from "../media/Gallery";

/** What the landlord has shared of this tenant's own home and of the building. The database decides what a tenant may see. */
export function TenantPictures({ propertyId, unitId, unitLabel, propertyName }: { propertyId: string; unitId: string; unitLabel: string; propertyName: string }) {
  const [rows, setRows] = useState<MediaRow[] | null>(null);
  useEffect(() => {
    let live = true;
    loadMedia(propertyId).then((r) => { if (live) setRows(r); }).catch(() => { if (live) setRows([]); });
    return () => { live = false; };
  }, [propertyId]);

  if (!rows) return null;
  const home = inScope(rows, unitId);
  const building = inScope(rows, null);
  if (home.length === 0 && building.length === 0) return null;
  return (
    <div className="card tpics">
      {home.length > 0 && (
        <div className="msec open">
          <div className="msec-head"><h2>Your home</h2><span className="muted">{unitLabel}</span></div>
          <MediaGallery items={home} place={`${propertyName}, ${unitLabel}`} />
        </div>
      )}
      {building.length > 0 && (
        <div className="msec open">
          <div className="msec-head"><h2>The building</h2><span className="muted">{propertyName}</span></div>
          <MediaGallery items={building} place={propertyName} />
        </div>
      )}
    </div>
  );
}
