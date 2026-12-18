import { useEffect, useState } from "react";
import { Icon } from "../../components/Icons";
import { propertyCoverPath, unitCoverPath, type CoverRow } from "../lib/media";
import { loadCoverRows, signedUrls } from "../lib/mediaApi";

/** Small cover pictures for cards. Loaded once for the whole list, so a screen costs two requests however many cards it has.
 *  A failure is silent on purpose: a card without a picture is fine, a card that shows an error is not. */
export function useCovers(refreshKey: string) {
  const [rows, setRows] = useState<CoverRow[]>([]);
  const [urls, setUrls] = useState<Record<string, string>>({});
  useEffect(() => {
    let live = true;
    loadCoverRows().then((r) => { if (live) setRows(r); }).catch(() => undefined);
    return () => { live = false; };
  }, [refreshKey]);
  useEffect(() => {
    let live = true;
    const paths = rows.map((r) => r.thumb_path).filter((p): p is string => !!p);
    if (paths.length === 0) return;
    signedUrls(paths).then((u) => { if (live) setUrls(u); }).catch(() => undefined);
    return () => { live = false; };
  }, [rows]);
  const url = (path: string | null) => (path ? urls[path] : undefined);
  return {
    forProperty: (propertyId: string) => url(propertyCoverPath(rows, propertyId)),
    forUnit: (propertyId: string, unitId: string) => url(unitCoverPath(rows, propertyId, unitId)),
  };
}

/** The picture on a card, or a plain tile with an icon when there is none. */
export function CoverImage({ url, label, big = false }: { url: string | undefined; label: string; big?: boolean }) {
  return url
    ? <img className={big ? "cover big" : "cover"} src={url} alt={label} loading="lazy" decoding="async" />
    : <span className={big ? "cover none big" : "cover none"} aria-hidden="true"><Icon name="building" size={big ? 28 : 22} /></span>;
}
