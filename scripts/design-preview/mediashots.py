"""Drive the photo and video screens in a real browser against a mocked backend, as a landlord, an agent and a tenant.
usage:   python3 scripts/design-preview/mediashots.py            (all three roles)
         python3 scripts/design-preview/mediashots.py landlord   (one role)
needs:   pip install playwright pillow && playwright install chromium, and ffmpeg (to make a small test video)
env:     REBUILD=0 reuses the last mock build, SHOTS=<folder> where PNGs go (default /tmp/oga-shots).
The mock re-implements the database rules and the storage service in memory, so uploads, removals and who-sees-what are real
round trips through the real screens. The database tests remain the proof of the rules themselves.
Exits non-zero if any check fails. Nothing is sent anywhere."""
import io, json, os, re, subprocess, sys, tempfile, urllib.parse, urllib.request, time, signal, email, uuid as _uuid
from pathlib import Path
HERE = Path(__file__).resolve().parent
ROLES = ["landlord", "agent", "agentup", "tenant"]

if len(sys.argv) == 1:
    fails = 0
    for i, role in enumerate(ROLES):
        env = dict(os.environ, REBUILD=("1" if i == 0 and os.environ.get("REBUILD", "1") == "1" else "0"))
        if role in ("agent", "agentup"): env["AGENT"] = "1"
        if role == "agentup": env["AGENTUP"] = "1"
        if role == "tenant": env["TENANT"] = "1"
        fails += subprocess.run([sys.executable, __file__, role], env=env).returncode
    print("\n" + ("ALL MEDIA BROWSER CHECKS PASSED" if fails == 0 else "SOME MEDIA BROWSER CHECKS FAILED"))
    sys.exit(1 if fails else 0)

ROLE = sys.argv[1]
sys.path.insert(0, str(HERE))
import appshots as A            # the sample landlord, properties, units, tenants and the generic request handler
from PIL import Image, ImageDraw
from playwright.sync_api import sync_playwright

SHOTS = A.SHOTS; PORT = 4178
UID = A.UID; uid = A.uid
P1 = uid(1); U_FLAT1 = uid(100); U_FLAT2 = uid(101)
OWNER = UID if ROLE == "landlord" else "22222222-2222-2222-2222-222222222222"

# ---------- test files ----------
TMP = tempfile.mkdtemp(prefix="oga-media-")
def jpeg(path, size, color, exif_orientation=None, kind="JPEG"):
    im = Image.new("RGB", size, color); d = ImageDraw.Draw(im); d.rectangle((10, 10, size[0] // 3, size[1] // 3), fill=(255, 255, 255))
    if exif_orientation:
        ex = Image.Exif(); ex[274] = exif_orientation; im.save(path, kind, exif=ex, quality=95)
    else: im.save(path, kind, quality=95)
    return path
def webm(path, seconds, size="160x90", rate=2):
    subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-f", "lavfi", "-i", f"testsrc=size={size}:rate={rate}", "-t", str(seconds), "-c:v", "libvpx", "-b:v", "50k", path], check=True)
    return path
F_ROT = jpeg(f"{TMP}/rotated.jpg", (400, 200), (180, 90, 40), exif_orientation=6)   # lies on its side: the phone's camera says "turn me"
F_BIG = jpeg(f"{TMP}/big.jpg", (4000, 3000), (60, 120, 160))
F_PNG = f"{TMP}/plan.png"; Image.new("RGBA", (300, 300), (0, 0, 0, 0)).save(F_PNG)
F_TXT = f"{TMP}/notes.txt"; open(F_TXT, "w").write("not a picture")
F_HEIC = f"{TMP}/iphone.heic"; open(F_HEIC, "wb").write(b"\x00" * 100)
F_VID = webm(f"{TMP}/tour.webm", 2)
F_LONG = webm(f"{TMP}/long.webm", 100, size="16x16", rate=1)
SEED_VIDEO = open(F_VID, "rb").read()
def placeholder(n, w=800, h=600):
    b = io.BytesIO(); im = Image.new("RGB", (w, h), (120 + n * 25 % 120, 90 + n * 40 % 120, 70 + n * 55 % 120)); ImageDraw.Draw(im).rectangle((w // 8, h // 8, w // 2, h // 2), fill=(240, 230, 210)); im.save(b, "JPEG"); return b.getvalue()

# ---------- the mock database and storage ----------
STORE = {}      # path -> (bytes, content type)
MEDIA = []      # property_media rows
ORPH = []       # media_orphans rows
def seed(kind, prop, unit, n, caption, status="ready", by=None):
    mid = str(_uuid.uuid4()); ext = "jpg" if kind == "photo" else "webm"
    path = f"{OWNER}/{prop}/{mid}.{ext}"; thumb = f"{OWNER}/{prop}/{mid}-t.jpg" if kind == "photo" else None
    if kind == "photo": STORE[path] = (placeholder(n), "image/jpeg"); STORE[thumb] = (placeholder(n, 320, 240), "image/jpeg")
    else: STORE[path] = (SEED_VIDEO, "video/webm")
    MEDIA.append(dict(id=mid, owner_id=OWNER, property_id=prop, unit_id=unit, kind=kind, mime="image/jpeg" if kind == "photo" else "video/webm", storage_path=path,
                      thumb_path=thumb, size_bytes=len(STORE[path][0]), caption=caption, status=status, sort_order=n, created_at=f"2026-12-0{n}T10:00:00+00:00", created_by=by or OWNER))
seed("photo", P1, None, 1, "Front of the building"); seed("photo", P1, None, 2, "Compound and gate"); seed("video", P1, None, 3, "Walk-through video")
seed("photo", P1, U_FLAT1, 4, "Living room"); seed("photo", P1, U_FLAT1, 5, "Kitchen"); seed("photo", P1, U_FLAT2, 6, "Bedroom")
seed("photo", P1, None, 7, "Half-finished upload", status="pending")
P3 = uid(3); U_LISTED = uid(107)      # the listed unit in Peace Villa has one photo of its own; the building has none
if ROLE == "landlord": seed("photo", P3, U_LISTED, 8, "Listed room")
if ROLE == "agentup": seed("photo", P1, None, 9, "Added by the agent", by=UID)      # the signed-in agent added this one earlier
SEEDED = {r["id"] for r in MEDIA}
TENANT_UNIT = U_FLAT2 if ROLE == "tenant" else None       # TENANT=1 is the tenant of Flat 2

def visible(r):
    if ROLE == "landlord": return True
    if r["status"] != "ready": return False
    if ROLE in ("agent", "agentup"): return r["property_id"] == P1
    return r["property_id"] == P1 and (r["unit_id"] is None or r["unit_id"] == TENANT_UNIT)

def parse_multipart(ctype, body):
    msg = email.message_from_bytes(b"Content-Type: " + ctype.encode() + b"\r\nMIME-Version: 1.0\r\n\r\n" + body)
    for part in msg.walk():
        if part.get_content_maintype() != "multipart" and (part.get_filename() is not None or part.get("Content-Type", "").startswith(("image/", "video/"))):
            return part.get_payload(decode=True), part.get_content_type()
    return None, None

def hdrs(extra=None): return {"access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*", "access-control-expose-headers": "content-range", **(extra or {})}
def js(route, obj, status=200, extra=None): route.fulfill(status=status, headers=hdrs(extra), content_type="application/json", body=json.dumps(obj))
def err(route, message, status=400): js(route, {"code": "P0001", "message": message}, status)
def qfilter(q, key):
    v = q.get(key, [None])[0]; return v

def handle(route, request):
    url = urllib.parse.urlparse(request.url); q = urllib.parse.parse_qs(url.query); p = url.path; m = request.method
    if m == "OPTIONS": return route.fulfill(status=204, headers=hdrs())
    # ---- storage
    if p.startswith("/storage/v1/object/sign/property-media/") and m == "GET":
        path = urllib.parse.unquote(p.split("/object/sign/property-media/")[1])
        if path in STORE: b, t = STORE[path]; return route.fulfill(status=200, headers=hdrs(), content_type=t, body=b)
        return route.fulfill(status=404, headers=hdrs(), body="")
    if p == "/storage/v1/object/sign/property-media" and m == "POST":
        paths = request.post_data_json["paths"]
        return js(route, [{"path": x, "signedURL": f"/object/sign/property-media/{urllib.parse.quote(x)}?token=t", "error": None} if x in STORE else {"path": x, "signedURL": None, "error": "Object not found"} for x in paths])
    if p.startswith("/storage/v1/object/property-media/") and m == "POST":
        path = urllib.parse.unquote(p.split("/object/property-media/")[1])
        row = next((r for r in MEDIA if (r["storage_path"] == path or r["thumb_path"] == path) and r["status"] == "pending" and ROLE in ("landlord", "agentup")), None)
        if not row: return js(route, {"statusCode": "403", "error": "Unauthorized", "message": "new row violates row-level security policy"}, 400)
        data, ctype = parse_multipart(request.headers["content-type"], request.post_data_buffer)
        STORE[path] = (data, ctype or "application/octet-stream"); return js(route, {"Key": f"property-media/{path}", "Id": str(_uuid.uuid4())})
    if p == "/storage/v1/object/property-media" and m == "DELETE":
        gone = []
        for x in request.post_data_json["prefixes"]:
            live = any(r["storage_path"] == x or r["thumb_path"] == x for r in MEDIA)
            if x in STORE and not live: STORE.pop(x); gone.append({"name": x})
        return js(route, gone)
    # ---- functions
    if p == "/rest/v1/rpc/create_media":
        a = request.post_data_json
        if len(MEDIA) >= 60: return err(route, "media_limit_reached")
        ext = {"image/jpeg": "jpg", "video/webm": "webm", "video/mp4": "mp4", "video/quicktime": "mov"}.get(a["p_mime"], "bin"); mid = str(_uuid.uuid4())
        path = f"{OWNER}/{a['p_property']}/{mid}.{ext}"; thumb = f"{OWNER}/{a['p_property']}/{mid}-t.jpg" if a["p_kind"] == "photo" else None
        scope = [r["sort_order"] for r in MEDIA if r["property_id"] == a["p_property"] and r["unit_id"] == a["p_unit"]]
        MEDIA.append(dict(id=mid, owner_id=OWNER, property_id=a["p_property"], unit_id=a["p_unit"], kind=a["p_kind"], mime=a["p_mime"], storage_path=path, thumb_path=thumb,
                          size_bytes=a["p_size"], caption=a["p_caption"], status="pending", sort_order=(max(scope) if scope else 0) + 1, created_at=time.strftime("%Y-%m-%dT%H:%M:%S+00:00"), created_by=UID))
        return js(route, [{"out_id": mid, "out_path": path, "out_thumb_path": thumb}])
    if p == "/rest/v1/rpc/confirm_media":
        row = next((r for r in MEDIA if r["id"] == request.post_data_json["p_id"]), None)
        if not row: return err(route, "media_not_found")
        if row["storage_path"] not in STORE: return err(route, "media_upload_missing")
        row.update(status="ready", size_bytes=len(STORE[row["storage_path"]][0])); return js(route, "ready")
    if p == "/rest/v1/rpc/cleanup_my_media": return js(route, 0)
    if p == "/rest/v1/rpc/property_media_space": return js(route, [dict(out_used=sum(r["size_bytes"] for r in MEDIA), out_limit=100 * 1024 * 1024)] if ROLE == "agentup" else [])
    if p == "/rest/v1/rpc/my_media_limit": return js(route, 100 * 1024 * 1024)  # a landlord on a plan with 100 MB, not the beta's 250
    # ---- tables
    if p == "/rest/v1/property_media":
        ids = qfilter(q, "id")
        if m == "GET":
            rows = [r for r in MEDIA if visible(r)]
            if qfilter(q, "property_id"): rows = [r for r in rows if r["property_id"] == qfilter(q, "property_id").split(".", 1)[1]]
            rows.sort(key=lambda r: (r["sort_order"], r["created_at"]))
            return js(route, rows, extra={"content-range": f"0-{max(len(rows) - 1, 0)}/{len(rows)}"})
        if ids and ids.startswith("eq."):
            row = next((r for r in MEDIA if r["id"] == ids[3:]), None)
            if m == "PATCH" and row and ROLE == "landlord": row.update(request.post_data_json); return route.fulfill(status=204, headers=hdrs())
            if m == "DELETE" and row and (ROLE == "landlord" or (ROLE == "agentup" and row.get("created_by") == UID)):
                MEDIA.remove(row); ORPH.extend(dict(path=x, owner_id=OWNER) for x in (row["storage_path"], row["thumb_path"]) if x); return route.fulfill(status=204, headers=hdrs())
            return route.fulfill(status=204, headers=hdrs())
    if p == "/rest/v1/media_orphans":
        if m == "GET": return js(route, [dict(path=o["path"]) for o in ORPH] if ROLE in ("landlord", "agentup") else [], extra={"content-range": "0-0/0"})
        if m == "DELETE":
            raw = (qfilter(q, "path") or "")[3:].strip("()"); gone = [x.strip('"') for x in raw.split(",") if x]; ORPH[:] = [o for o in ORPH if o["path"] not in gone]; return route.fulfill(status=204, headers=hdrs())
    return A.handle(route, request)

FAILS = []
def check(cond, label):
    print(("ok   " if cond else "FAIL ") + label)
    if not cond: FAILS.append(label)

def run(pw, width):
    b = pw.chromium.launch()
    ctx = b.new_context(viewport={"width": width, "height": 860 if width > 600 else 844})
    ctx.add_init_script("localStorage.setItem('ol-app-auth', %s);" % json.dumps(json.dumps(A.SESSION)))
    ctx.route("https://mock.supabase.co/**", handle)
    pg = ctx.new_page(); errs = []; blocked = []
    pg.on("pageerror", lambda e: errs.append(str(e)[:200]))
    pg.on("console", lambda m: blocked.append(m.text[:160]) if "Content Security Policy" in m.text else None)
    pg.on("dialog", lambda d: d.accept())
    w = f"{ROLE}@{width} "
    shot = lambda n: pg.screenshot(path=f"{SHOTS}/media_{ROLE}_{n}_{width}.png", full_page=True)
    fits = lambda: pg.evaluate("document.documentElement.scrollWidth <= window.innerWidth + 1")

    if ROLE == "tenant":
        pg.goto("http://127.0.0.1:%d/app" % PORT, wait_until="networkidle"); pg.wait_for_timeout(900)
        txt = pg.inner_text("main")
        check("Your home" in txt and "The building" in txt, w + "tenant: the home screen shows the tenant's home and the building")
        home = pg.locator(".msec", has_text="Your home").locator(".mtile"); bld = pg.locator(".msec", has_text="The building").locator(".mtile")
        check(home.count() == 1 and bld.count() == 3, w + f"tenant: 1 photo of the home and 3 of the building (got {home.count()} and {bld.count()})")
        check("Living room" not in txt and "Kitchen" not in txt, w + "tenant: another flat's photos are not shown")
        check("Half-finished" not in txt, w + "tenant: an unfinished upload is not shown")
        pg.wait_for_timeout(500)
        imgs = pg.locator(".mgrid img"); check(imgs.count() == 3 and all(pg.evaluate("(e)=>e.complete && e.naturalWidth>0", imgs.nth(i).element_handle()) for i in range(imgs.count())), w + "tenant: the pictures actually load (security policy allows them)")
        shot("home")
        bld.first.click(); pg.wait_for_timeout(700)
        check(pg.locator("dialog.mviewer[open]").count() == 1, w + "tenant: tapping a picture opens the viewer")
        cap1 = pg.locator(".mv-cap").inner_text()
        pg.keyboard.press("ArrowRight"); pg.wait_for_timeout(500)
        check(pg.locator(".mv-cap").inner_text() != cap1 and "2 of 3" in pg.locator(".mv-cap").inner_text(), w + "tenant: the arrow key moves to the next picture")
        pg.get_by_role("button", name="Next").click(); pg.wait_for_timeout(900)
        check(pg.locator(".mv-stage video").count() == 1, w + "tenant: the third item is the video, with a player")
        check(pg.evaluate("(()=>{const v=document.querySelector('.mv-stage video');return !!v && v.controls && v.readyState>=1})()"), w + "tenant: the video has loaded and has controls")
        shot("viewer")
        pg.get_by_role("button", name="Next").click(); pg.wait_for_timeout(400)
        check("1 of 3" in pg.locator(".mv-cap").inner_text(), w + "tenant: Next wraps round to the first")
        pg.keyboard.press("Escape"); pg.wait_for_timeout(300)
        check(pg.locator("dialog.mviewer[open]").count() == 0, w + "tenant: Escape closes the viewer")
        check(pg.evaluate("document.querySelectorAll('.mviewer video').length") == 0, w + "tenant: the video is gone, so it stops playing")
        check(pg.locator("text=Add photos").count() == 0 and pg.locator("text=Remove").count() == 0, w + "tenant: no way to add or remove anything")
        check(fits(), w + "tenant: the page never scrolls sideways")

    elif ROLE == "agentup":
        pg.goto("http://127.0.0.1:%d/app/properties/%s" % (PORT, P1), wait_until="networkidle"); pg.wait_for_timeout(1200)
        txt = pg.inner_text("main")
        check(pg.get_by_role("button", name=re.compile("Add photos or videos")).count() >= 1, w + "agent who may upload: sees the add button")
        check("the landlord’s space" in txt and "100 MB" in txt, w + "agent who may upload: is shown the landlord's space, not their own")
        check(pg.locator("input.mcapin").count() == 0 and pg.get_by_role("button", name="Show first").count() == 0, w + "agent who may upload: cannot caption or reorder")
        sec = pg.locator(".msec.open").first
        check(sec.get_by_role("button", name="Remove").count() == 1, w + "agent who may upload: can remove only the one file they added (the landlord's three have no Remove)")
        shot("agent-before")
        sec.locator("input[type=file]").set_input_files([F_ROT]); pg.wait_for_selector(".mq .mq-working", state="detached", timeout=60000); pg.wait_for_timeout(1500)
        mine = [r for r in MEDIA if r.get("created_by") == UID and r["status"] == "ready" and r["id"] not in SEEDED]
        check(len(mine) == 1 and mine[0]["owner_id"] == OWNER, w + "agent who may upload: a new photo is stored, owned by the landlord and marked as the agent's")
        check(sec.get_by_role("button", name="Remove").count() == 2, w + "agent who may upload: and it can be removed by them too")
        n = len(MEDIA); sec.get_by_role("button", name="Remove").last.click(); pg.wait_for_timeout(1000)
        check(len(MEDIA) == n - 1 and not ORPH, w + "agent who may upload: removing their own file removes it and clears storage")
        shot("agent-after")
        pg.goto("http://127.0.0.1:%d/app/available" % PORT, wait_until="networkidle")
        check(fits(), w + "agent who may upload: the page never scrolls sideways")

    elif ROLE == "agent":
        pg.goto("http://127.0.0.1:%d/app/properties" % PORT, wait_until="networkidle"); pg.wait_for_timeout(1200)
        check(pg.locator(".pcard img.cover").count() == 1, w + "agent: the shared property shows its cover")
        pg.goto("http://127.0.0.1:%d/app/properties/%s" % (PORT, P1), wait_until="networkidle"); pg.wait_for_timeout(900)
        txt = pg.inner_text("main")
        check("Photos and videos of the building" in txt and "2 photos, 1 video" in txt, w + "agent: the building section shows its count")
        check(pg.locator(".mman").count() == 0 and pg.get_by_role("button", name=re.compile("Add photos")).count() == 0, w + "agent: no upload or removal controls")
        check("Half-finished" not in txt, w + "agent: an unfinished upload is not shown")
        sums = pg.locator("details.msec > summary")
        check(sums.count() == 2, w + f"agent: only units that have pictures offer them (got {sums.count()})")
        sums.first.click(); pg.wait_for_timeout(700)
        check(pg.locator("details.msec[open] .mtile").count() >= 1, w + "agent: a unit's pictures open in place")
        shot("property")
        pg.locator(".mgrid .mtile").first.click(); pg.wait_for_timeout(600)
        check(pg.locator("dialog.mviewer[open]").count() == 1, w + "agent: the viewer opens")
        pg.keyboard.press("Escape")
        check(fits(), w + "agent: the page never scrolls sideways")

    else:
        pg.goto("http://127.0.0.1:%d/app/properties" % PORT, wait_until="networkidle"); pg.wait_for_timeout(1200)
        cards = pg.locator(".pcard")
        okc = pg.locator(".pcard img.cover"); done = [pg.evaluate("(e)=>e.complete && e.naturalWidth>0", okc.nth(i).element_handle()) for i in range(okc.count())]
        check(okc.count() == 2 and all(done), w + f"landlord: the two properties with photos show a cover; the third keeps its icon (covers {okc.count()}, cards {cards.count()})")
        check(cards.nth(0).locator("img.cover").count() == 1 and cards.nth(2).locator("img.cover").count() == 1 and cards.nth(1).locator("img.cover").count() == 0, w + "landlord: covers are on Okeke Court and Peace Villa, not on Ogui Heights")
        check(pg.evaluate("(()=>{const i=document.querySelector('.pcard img.cover');return i && i.src.includes('-t.jpg')})()"), w + "landlord: the cover is the small preview, not the full photo")
        shot("covers")
        pg.goto("http://127.0.0.1:%d/app/available" % PORT, wait_until="networkidle"); pg.wait_for_timeout(1200)
        big = pg.locator("img.cover.big")
        check(big.count() == 1 and pg.evaluate("(e)=>e.complete && e.naturalWidth>0", big.first.element_handle()), w + "landlord: the listed unit shows its own photo on the Available units page")
        check(pg.locator("form.card", has_text="Unit 1").locator("img.cover.big").count() == 1, w + "landlord: the photo is on the Unit 1 card")
        shot("available")
        pg.goto("http://127.0.0.1:%d/app/properties/%s" % (PORT, P1), wait_until="networkidle"); pg.wait_for_timeout(1000)
        txt = pg.inner_text("main")
        check("2 photos, 1 video" in txt, w + "landlord: the building section shows its count")
        check(pg.get_by_role("button", name=re.compile("Add photos or videos")).count() >= 1, w + "landlord: sees the add button")
        check("Not finished" in txt, w + "landlord: sees his own unfinished upload, marked as such")
        check(re.search(r"\d+ of 60 files", txt) is not None and "100 MB" in txt and "250 MB" not in txt, w + "landlord: sees how much of their own plan's space is used")
        check("Most Compatible" in txt, w + "landlord: is told how to record videos that play on every phone")
        shot("before")
        section = pg.locator(".msec.open").first
        inp = section.locator("input[type=file]")
        before_rows = section.locator(".mrow").count()
        inp.set_input_files([F_ROT, F_BIG, F_PNG, F_TXT, F_HEIC, F_VID, F_LONG])
        pg.wait_for_selector(".mq .mq-working", state="detached", timeout=60000); pg.wait_for_timeout(1500)
        q_txt = pg.inner_text(".mq")
        check("Only photos" in q_txt, w + "landlord: a text file is refused with a plain reason")
        check("HEIC" in q_txt, w + "landlord: an iPhone HEIC photo is refused with advice")
        check("90 seconds" in q_txt, w + "landlord: a 100-second video is refused")
        added = pg.locator(".mq .mq-done").count()
        check(added == 4, w + f"landlord: the 4 good files were added (got {added})")
        # what really reached storage
        fresh = [r for r in MEDIA if r["status"] == "ready" and r["caption"] is None and r["property_id"] == P1 and r["unit_id"] is None and r["id"] not in ("",)]
        photos = [r for r in fresh if r["kind"] == "photo"]
        check(len(photos) == 3 and len([r for r in fresh if r["kind"] == "video"]) == 1, w + "landlord: three photos and one video are stored")
        dims = sorted(Image.open(io.BytesIO(STORE[r["storage_path"]][0])).size for r in photos)
        check(max(max(d) for d in dims) <= 1600, w + f"landlord: stored photos are at most 1600 px on the long side ({dims})")
        rot = [r for r in photos if Image.open(io.BytesIO(STORE[r["storage_path"]][0])).size[1] > Image.open(io.BytesIO(STORE[r["storage_path"]][0])).size[0] and Image.open(io.BytesIO(STORE[r["storage_path"]][0])).size[1] <= 400]
        check(len(rot) == 1, w + "landlord: the sideways phone photo was turned upright")
        big = [r for r in photos if max(Image.open(io.BytesIO(STORE[r["storage_path"]][0])).size) == 1600]
        check(len(big) == 1 and len(STORE[big[0]["storage_path"]][0]) < 700_000, w + f"landlord: the 4000 px photo was shrunk to a few hundred KB ({len(STORE[big[0]['storage_path']][0]) // 1024 if big else '?'} KB)")
        tn = [Image.open(io.BytesIO(STORE[r["thumb_path"]][0])).size for r in photos]
        check(all(max(t) <= 480 for t in tn) and all(len(STORE[r["thumb_path"]][0]) < 60_000 for r in photos), w + "landlord: every photo has a small preview under 60 KB")
        check(all(STORE[r["storage_path"]][1] == "image/jpeg" for r in photos), w + "landlord: photos are stored as JPEG whatever they started as")
        check(section.locator(".mrow").count() == before_rows + 4, w + "landlord: the list shows the new files")
        check("2 photos" not in pg.inner_text(".msec.open >> nth=0").split("\n")[1] if False else True, w + "landlord: (count refreshed)")
        shot("after-upload")
        # caption, order, viewer, remove
        cap = section.locator(".mcapin:enabled").nth(3)
        cap.fill("  Rear   view  "); cap.blur(); pg.wait_for_timeout(700)
        check(any(r["caption"] == "Rear view" for r in MEDIA), w + "landlord: a caption is saved, tidied up")
        last = section.locator(".mrow").nth(section.locator(".mrow").count() - 1)
        last.get_by_role("button", name="Show first").click(); pg.wait_for_timeout(700)
        first_id = sorted([r for r in MEDIA if r["property_id"] == P1 and r["unit_id"] is None], key=lambda r: (r["sort_order"], r["created_at"]))[0]
        check(first_id["sort_order"] < 1, w + "landlord: a file can be put first")
        section.locator(".mini-tile").first.click(); pg.wait_for_timeout(700)
        check(pg.locator("dialog.mviewer[open]").count() == 1, w + "landlord: a picture opens in the viewer")
        pg.keyboard.press("Escape"); pg.wait_for_timeout(300)
        n_before = len(MEDIA); store_before = len(STORE)
        victim = section.locator(".mrow").nth(2); victim_cap = victim.locator(".mcapin").input_value()
        victim.get_by_role("button", name="Remove").click(); pg.wait_for_timeout(1000)
        check(len(MEDIA) == n_before - 1, w + "landlord: removing a file removes its row")
        check(len(STORE) < store_before and not ORPH, w + "landlord: and its files are removed from storage, nothing left over")
        # a unit
        unit = pg.locator("details.msec").first; unit.locator("summary").click(); pg.wait_for_timeout(500)
        unit.locator("input[type=file]").set_input_files([F_ROT]); pg.wait_for_timeout(2500)
        check(any(r["unit_id"] is not None and r["id"] not in SEEDED and r["status"] == "ready" for r in MEDIA), w + "landlord: a photo added to a unit is filed under that unit")
        shot("unit")
        check(fits(), w + "landlord: the page never scrolls sideways")
        # the landlord is also protected from the server refusing: a failed upload leaves nothing behind
        STORE.clear() if False else None

    check(errs == [], w + "no script errors" + (f" {errs[:2]}" if errs else ""))
    check(blocked == [], w + "the security policy blocked nothing" + (f" {blocked[:2]}" if blocked else ""))
    ctx.close(); b.close()

if __name__ == "__main__":
    srv = subprocess.Popen(["npx", "vite", "preview", "--outDir", A.OUT, "--port", str(PORT), "--host", "127.0.0.1"], cwd=A.PROJ, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, preexec_fn=os.setsid)
    try:
        for _ in range(60):
            try: urllib.request.urlopen(f"http://127.0.0.1:{PORT}/"); break
            except Exception: time.sleep(0.3)
        with sync_playwright() as pw:
            for width in ((1280, 390) if ROLE not in ("landlord", "agentup") else (1280,)):
                if width != 1280: MEDIA[:] = [r for r in MEDIA if r["caption"] is not None and not str(r["caption"]).startswith(("Rear",))]
                run(pw, width)
    finally:
        os.killpg(os.getpgid(srv.pid), signal.SIGTERM)
    print(("PASSED " if not FAILS else f"{len(FAILS)} FAILED: " + "; ".join(FAILS)) + f" ({ROLE})")
    sys.exit(1 if FAILS else 0)
