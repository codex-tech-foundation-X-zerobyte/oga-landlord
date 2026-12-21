"""Browser test of optional agreement clauses: the landlord ticks clauses, the saved copy keeps them, the tenant reads them, against the mocked backend of appshots.py (nothing leaves this computer).
usage:  REBUILD=1 python3 scripts/design-preview/clauseshots.py          (runs the tenant side, then the landlord side)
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
if ROLE == "tenant": os.environ["TENANT"] = "0"
import appshots as A
from playwright.sync_api import sync_playwright


FAILS = []
def check(ok, msg): print(("ok   " if ok else "FAIL ") + msg); (None if ok else FAILS.append(msg))
DB = A.DB; SAVES = []
CLAUSES = [dict(id="no-pets", title="No pets", body="The Tenant shall not keep any animal in the Premises without the Landlord's written consent."),
           dict(id="quiet-hours", title="Quiet hours", body="The Tenant shall keep noise down between ten at night and six in the morning each day.")]
DB["agreement_templates"][0]["optional_clauses"] = CLAUSES
for c in DB["lease_agreements"]: c["included_clauses"] = [CLAUSES[0]] if ROLE == "tenant" else []
LEASE = DB["leases"][0]["id"]

def reply(route, body, status=200):
    route.fulfill(status=status, headers={"access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*"}, content_type="application/json", body=json.dumps(body))
def handle(route, request):
    p = urllib.parse.urlparse(request.url).path; m = request.method
    if m == "POST" and p == "/rest/v1/rpc/save_lease_agreement":
        body = json.loads(request.post_data or "{}"); SAVES.append(body)
        chosen = [c for c in CLAUSES if c["id"] in (body.get("p_clause_ids") or [])]
        t = DB["agreement_templates"][0]
        DB["lease_agreements"].insert(0, dict(id=str(uuid.uuid4()), owner_id=A.UID, lease_id=body["p_lease"], version=len(DB["lease_agreements"]) + 1, template_state=t["state"], template_version=1, template_title=t["title"],
            template_body=t["body"], reviewed_on="2026-12-03", created_at=A.d(0) + "T10:00:00+00:00", filled_values=body["p_values"], included_clauses=chosen))
        return reply(route, str(uuid.uuid4()))
    return A.handle(route, request)

PORT = 4177
srv = subprocess.Popen(["npx", "vite", "preview", "--outDir", A.OUT, "--port", str(PORT), "--host", "127.0.0.1"], cwd=A.PROJ, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, preexec_fn=os.setsid)
for _ in range(60):
    try: urllib.request.urlopen(f"http://127.0.0.1:{PORT}/"); break
    except Exception: time.sleep(0.3)
SHOTS = os.environ.get("SHOTS", "/tmp/oga-shots")
try:
    with sync_playwright() as pw:
        b = pw.chromium.launch()
        for w in ((1280, 390) if ROLE == "tenant" else (1280,)):
            tag = f"{ROLE}@{w}"
            ctx = b.new_context(viewport={"width": w, "height": 860 if w > 600 else 844}, accept_downloads=True)
            ctx.add_init_script("localStorage.setItem('ol-app-auth', %s);" % json.dumps(json.dumps(A.SESSION)))
            ctx.route("https://mock.supabase.co/**", handle)
            pg = ctx.new_page(); errs = []; pg.on("pageerror", lambda e: errs.append(str(e)[:200]))
            def shot(n): pg.screenshot(path=f"{SHOTS}/clauses_{ROLE}_{n}_{w}.png", full_page=True)
            def no_overflow(): return pg.evaluate("document.documentElement.scrollWidth <= window.innerWidth + 1")
            if ROLE == "landlord":
                pg.goto(f"http://127.0.0.1:{PORT}/app/agreement/{LEASE}", wait_until="networkidle"); pg.wait_for_timeout(1000)
                check(pg.get_by_role("heading", name="Optional clauses").count() == 1 and pg.get_by_label(re.compile("No pets")).count() == 1 and pg.get_by_label(re.compile("Quiet hours")).count() == 1, tag + ": the landlord is offered the template's optional clauses")
                prev = pg.get_by_label("Agreement preview")
                check("ADDITIONAL TERMS" not in prev.inner_text(), tag + ": with none ticked the agreement has no additional terms")
                pg.get_by_label(re.compile("Quiet hours")).check(); pg.get_by_label(re.compile("No pets")).check(); pg.wait_for_timeout(300)
                t = prev.inner_text()
                check("ADDITIONAL TERMS AGREED BY BOTH PARTIES" in t and t.index("A. No pets") < t.index("B. Quiet hours"), tag + ": ticked clauses appear as additional terms, lettered in the template's order, whatever order they were ticked")
                check("Landlord's written consent" in t, tag + ": the clause wording is the template's own")
                check(t.index("13. GENERAL") < t.index("ADDITIONAL TERMS"), tag + ": the additional terms come after the numbered clauses")
                shot("ticked"); check(no_overflow(), tag + ": the page never scrolls sideways")
                pg.get_by_label(re.compile("Landlord.s address")).fill("5 Market Road, Enugu"); pg.get_by_label(re.compile("Tenant.s address")).fill("Flat 1, Okeke Court"); pg.wait_for_timeout(200)
                with pg.expect_download() as dl: pg.get_by_role("button", name="Download PDF").click()
                pg.wait_for_timeout(900)
                check(len(SAVES) == 1 and SAVES[0]["p_clause_ids"] == ["no-pets", "quiet-hours"] and SAVES[0]["p_lease"] == LEASE, tag + ": saving sends only the ids of the ticked clauses, in template order")
                check("2 optional clauses" in pg.inner_text("main"), tag + ": the saved copy says how many clauses it has")
                pg.get_by_label(re.compile("Quiet hours")).uncheck(); pg.wait_for_timeout(200)
                check("B. Quiet hours" not in prev.inner_text() and "A. No pets" in prev.inner_text(), tag + ": unticking removes a clause and the lettering closes up")
                with pg.expect_download(): pg.get_by_role("button", name="Download PDF").click()
                pg.wait_for_timeout(900)
                check(SAVES[-1]["p_clause_ids"] == ["no-pets"], tag + ": a different choice is saved as a different copy")
            else:
                pg.goto(f"http://127.0.0.1:{PORT}/app/agreement", wait_until="networkidle"); pg.wait_for_timeout(1000)
                t = pg.inner_text("main")
                check("ADDITIONAL TERMS AGREED BY BOTH PARTIES" in t and "A. No pets" in t and "Quiet hours" not in t, tag + ": the tenant reads the saved copy with exactly the clauses that were ticked")
                shot("tenant"); check(no_overflow(), tag + ": the page never scrolls sideways")
            check(not errs, tag + ": no script errors " + str(errs[:1])); ctx.close()
        b.close()
finally:
    os.killpg(os.getpgid(srv.pid), signal.SIGTERM)
print(("\nPASSED  (%s)" % ROLE) if not FAILS else ("\nFAILED  (%s): %s" % (ROLE, FAILS))); sys.exit(1 if FAILS else 0)
