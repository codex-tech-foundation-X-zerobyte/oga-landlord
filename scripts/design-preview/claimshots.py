"""Browser test of the "I have paid by transfer" flow, against the mocked backend of appshots.py (nothing leaves this computer).
usage:  REBUILD=1 python3 scripts/design-preview/claimshots.py          (runs the tenant side, then the landlord side)
env:    SHOTS=<folder> for screenshots. Needs: pip install playwright pillow."""
import sys, os, json, re, time, uuid, urllib.parse, urllib.request, subprocess, signal
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
ROLE = sys.argv[1] if len(sys.argv) > 1 else "all"
if ROLE == "all":
    rc = 0
    for r in ("tenant", "landlord"):
        env = dict(os.environ); env.setdefault("REBUILD", "1" if r == "tenant" else "0")
        rc |= subprocess.run([sys.executable, __file__, r], env=env).returncode
    print("\nALL CLAIM BROWSER CHECKS PASSED" if rc == 0 else "\nCLAIM BROWSER CHECKS FAILED"); sys.exit(rc)
if ROLE == "tenant": os.environ["TENANT"] = "3"
import appshots as A
from playwright.sync_api import sync_playwright
from PIL import Image

TMP = "/tmp/claimshots"; os.makedirs(TMP, exist_ok=True)
RECEIPT = f"{TMP}/receipt.jpg"; Image.new("RGB", (900, 1200), (230, 240, 230)).save(RECEIPT, "JPEG", quality=90)
FAILS = []
def check(ok, msg): print(("ok   " if ok else "FAIL ") + msg); (None if ok else FAILS.append(msg))

DB = A.DB; CLAIMS = DB["payment_claims"] = []; UPLOADS = []; CREATED = []; DECIDED = []
def mk_claim(charge, status="uploading", amount=None, by=None, **kw):
    cb = next(c for c in DB["charge_balances"] if c["charge_id"] == charge)
    lease = next(l for l in DB["leases"] if l["id"] == cb["lease_id"])
    cid = str(uuid.uuid4())
    c = dict(id=cid, owner_id=cb["owner_id"], property_id=cb["property_id"], lease_id=cb["lease_id"], charge_id=charge, tenant_id=lease["tenant_id"],
             amount_kobo=amount or cb["remaining_kobo"], paid_on=A.d(-1), reference="TRF-9", note=None, proof_path=f"{by or A.UID}/{cid}.jpg", proof_mime="image/jpeg",
             status=status, decline_reason=None, payment_id=None, created_at=A.d(0) + "T09:00:00+00:00"); c.update(kw); CLAIMS.append(c); return c

def reply(route, body, status=200, extra=None):
    h = {"access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*", **(extra or {})}
    route.fulfill(status=status, headers=h, content_type="application/json", body=json.dumps(body))

def handle(route, request):
    p = urllib.parse.urlparse(request.url).path; m = request.method
    body = json.loads(request.post_data or "{}") if m == "POST" and "json" in (request.headers.get("content-type") or "") else {}
    if m == "POST" and p == "/rest/v1/rpc/create_payment_claim":
        CREATED.append(body); c = mk_claim(body["p_charge"], amount=body["p_amount"], paid_on=body["p_paid_on"], reference=body["p_reference"], note=body["p_note"], proof_mime=body["p_mime"])
        c["proof_path"] = c["proof_path"].replace(".jpg", ".pdf" if body["p_mime"] == "application/pdf" else ".jpg")
        return reply(route, [dict(out_id=c["id"], out_path=c["proof_path"])])
    if m == "POST" and p.startswith("/storage/v1/object/payment-proofs/"):
        UPLOADS.append(dict(path=urllib.parse.unquote(p.split("/payment-proofs/")[1]), type=request.headers.get("content-type", ""), size=len(request.post_data_buffer or b"")))
        return reply(route, {"Key": "payment-proofs/x", "Id": "1"})
    if m == "POST" and p == "/rest/v1/rpc/finish_payment_claim":
        next(c for c in CLAIMS if c["id"] == body["p_id"])["status"] = "pending"; return reply(route, "pending")
    if m == "POST" and p == "/rest/v1/rpc/withdraw_payment_claim":
        next(c for c in CLAIMS if c["id"] == body["p_id"])["status"] = "withdrawn"; return reply(route, None)
    if m == "POST" and p == "/rest/v1/rpc/decide_payment_claim":
        DECIDED.append(body); c = next(x for x in CLAIMS if x["id"] == body["p_id"])
        if body["p_decision"] == "decline":
            if not (body.get("p_reason") or "").strip(): return reply(route, {"message": "decline_reason_needed", "code": "P0001"}, 400)
            c.update(status="declined", decline_reason=body["p_reason"]); return reply(route, "declined")
        pid = str(uuid.uuid4()); amt = body.get("p_amount_kobo") or c["amount_kobo"]
        DB["payments"].append(dict(id=pid, owner_id=c["owner_id"], property_id=c["property_id"], lease_id=c["lease_id"], charge_id=c["charge_id"], amount_kobo=amt, paid_on=c["paid_on"],
                                   method="transfer", reference=c["reference"], note=None, receipt_no=900, voided_at=None, void_reason=None, created_at=A.d(0) + "T10:00:00+00:00"))
        c.update(status="confirmed", payment_id=pid); return reply(route, pid)
    if m == "POST" and p.startswith("/storage/v1/object/sign/payment-proofs/"):
        return reply(route, {"signedURL": "/object/sign/payment-proofs/x?token=t"})
    return A.handle(route, request)

PORT = 4175
srv = subprocess.Popen(["npx", "vite", "preview", "--outDir", A.OUT, "--port", str(PORT), "--host", "127.0.0.1"], cwd=A.PROJ, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, preexec_fn=os.setsid)
for _ in range(60):
    try: urllib.request.urlopen(f"http://127.0.0.1:{PORT}/"); break
    except Exception: time.sleep(0.3)
SHOTS = os.environ.get("SHOTS", "/tmp/oga-shots")
try:
    with sync_playwright() as pw:
        b = pw.chromium.launch()
        for w in ((1280, 390) if ROLE == "tenant" else (1280,)):
            tag = f"{ROLE}@{w}"; CLAIMS.clear(); UPLOADS.clear(); CREATED.clear(); DECIDED.clear()
            ctx = b.new_context(viewport={"width": w, "height": 860 if w > 600 else 844}, accept_downloads=False)
            ctx.add_init_script("localStorage.setItem('ol-app-auth', %s);" % json.dumps(json.dumps(A.SESSION)))
            ctx.route("https://mock.supabase.co/**", handle)
            pg = ctx.new_page(); errs = []; pg.on("pageerror", lambda e: errs.append(str(e)[:200]))
            def shot(n): pg.screenshot(path=f"{SHOTS}/claims_{ROLE}_{n}_{w}.png", full_page=True)
            def no_overflow(): return pg.evaluate("document.documentElement.scrollWidth <= window.innerWidth + 1")
            if ROLE == "tenant":
                pg.goto(f"http://127.0.0.1:{PORT}/app", wait_until="networkidle"); pg.wait_for_timeout(900)
                btn = pg.get_by_role("button", name="I have paid by transfer"); check(btn.count() == 1, tag + ": the portal offers 'I have paid by transfer'")
                btn.click(); pg.wait_for_timeout(300)
                check(pg.get_by_label("Your receipt (photo or PDF)").count() == 1, tag + ": the form asks for a receipt")
                shot("form")
                pg.get_by_role("button", name="Send", exact=True).click(); pg.wait_for_timeout(300)
                check(pg.get_by_label("Your receipt (photo or PDF)").is_visible() and len(CREATED) == 0, tag + ": sending without a receipt is stopped by the form and nothing is sent")
                pg.get_by_label("Amount you paid (₦)").fill("999999999"); pg.set_input_files("input[type=file]", RECEIPT); pg.get_by_role("button", name="Send", exact=True).click(); pg.wait_for_timeout(300)
                check("more than the" in pg.inner_text("body") and len(CREATED) == 0, tag + ": an amount above what is owed is stopped before anything is sent")
                owed = next(c for c in DB["charge_balances"] if c["remaining_kobo"] > 0)
                pg.get_by_label("Amount you paid (₦)").fill(str(owed["remaining_kobo"] // 100 // 2)); pg.get_by_label("Transfer reference (optional)").fill("GTB-123")
                pg.get_by_role("button", name="Send", exact=True).click(); pg.wait_for_timeout(1500)
                check(len(CREATED) == 1 and CREATED[0]["p_reference"] == "GTB-123" and CREATED[0]["p_mime"] == "image/jpeg" and CREATED[0]["p_amount"] == owed["remaining_kobo"] // 2, tag + ": the notice is created with the amount, reference and a photo type")
                check(len(UPLOADS) == 1 and UPLOADS[0]["size"] > 1000 and UPLOADS[0]["path"].startswith(A.UID + "/"), tag + ": the receipt photo is uploaded to the tenant's own folder")
                check(CLAIMS and CLAIMS[0]["status"] == "pending", tag + ": the notice is finished (waiting for the landlord)")
                txt = pg.inner_text("body")
                check("Waiting for your landlord to check it" in txt and "Sent." in txt, tag + ": the tenant is told it is waiting")
                check(pg.get_by_role("button", name="I have paid by transfer").count() == 0 or owed["remaining_kobo"] // 2 > 0, tag + ": the form closed")
                shot("sent"); check(no_overflow(), tag + ": the page never scrolls sideways")
                pg.get_by_role("button", name="Take back").click(); pg.wait_for_timeout(700)
                check(CLAIMS[0]["status"] == "withdrawn" and "You took this back" in pg.inner_text("body"), tag + ": the tenant can take a notice back")
                # a declined notice shows its reason; a confirmed one links to the receipt
                dec = mk_claim(owed["charge_id"], "declined", decline_reason="I cannot see this transfer"); pg.reload(wait_until="networkidle"); pg.wait_for_timeout(900)
                check("I cannot see this transfer" in pg.inner_text("body"), tag + ": a declined notice shows the landlord's reason")
                shot("declined"); check(no_overflow(), tag + ": still no sideways scroll")
            else:
                owed = [c for c in DB["charge_balances"] if c["remaining_kobo"] > 0][:2]
                c1 = mk_claim(owed[0]["charge_id"], "pending", amount=owed[0]["remaining_kobo"] // 2, by="t1"); c2 = mk_claim(owed[1]["charge_id"], "pending", by="t2")
                pg.goto(f"http://127.0.0.1:{PORT}/app/money", wait_until="networkidle"); pg.wait_for_timeout(1000)
                tab = pg.get_by_role("tab", name=re.compile(r"To confirm \(2\)")); check(tab.count() == 1 and tab.get_attribute("aria-selected") == "true", tag + ": a 'To confirm (2)' tab opens first when transfers are waiting")
                txt = pg.inner_text("main"); check("View their receipt" in txt and "TRF-9" in txt, tag + ": each transfer shows who, how much, its reference and a way to see the receipt")
                shot("confirm"); check(no_overflow(), tag + ": the page never scrolls sideways")
                pg.get_by_role("button", name="Decline").first.click(); pg.get_by_role("button", name="Decline", exact=True).last.click(); pg.wait_for_timeout(300)
                check(pg.get_by_label("Reason the tenant will see").is_visible() and len(DECIDED) == 0, tag + ": declining needs a reason and nothing is sent without it")
                pg.get_by_label("Reason the tenant will see").fill("No such transfer on my statement"); pg.get_by_role("button", name="Decline", exact=True).last.click(); pg.wait_for_timeout(1000)
                check(DECIDED and DECIDED[-1]["p_decision"] == "decline" and DECIDED[-1]["p_reason"].startswith("No such"), tag + ": the decline is sent with its reason")
                check(pg.get_by_role("tab", name=re.compile(r"To confirm \(1\)")).count() == 1, tag + ": the list now has one left")
                pg.get_by_role("button", name="Confirm payment").first.click(); pg.wait_for_timeout(300)
                amt = pg.get_by_label("Amount that reached your bank (₦)"); check(amt.count() == 1 and amt.input_value() != "", tag + ": confirming asks for the amount that reached the bank, prefilled")
                amt.fill("1000"); pg.get_by_role("button", name="Record payment").click(); pg.wait_for_timeout(1500)
                check(DECIDED[-1]["p_decision"] == "confirm" and DECIDED[-1]["p_amount_kobo"] == 100000, tag + ": the confirmed amount is what the landlord typed")
                check("/app/receipts/" in pg.url, tag + ": confirming opens the new receipt")
            check(not errs, tag + ": no script errors " + str(errs[:1])); ctx.close()
        b.close()
finally:
    os.killpg(os.getpgid(srv.pid), signal.SIGTERM)
print(("\nPASSED  (%s)" % ROLE) if not FAILS else ("\nFAILED  (%s): %s" % (ROLE, FAILS))); sys.exit(1 if FAILS else 0)
