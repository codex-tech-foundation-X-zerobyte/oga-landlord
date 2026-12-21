"""Browser test of the Monthly / Yearly choice on Plan and billing (a year is paid for as 11 months), against the mocked backend of appshots.py (nothing leaves this computer).
usage:  REBUILD=1 python3 scripts/design-preview/billingshots.py          (runs the tenant side, then the landlord side)
env:    SHOTS=<folder> for screenshots. Needs: pip install playwright pillow."""
import sys, os, json, re, time, uuid, urllib.parse, urllib.request, subprocess, signal
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
ROLE = sys.argv[1] if len(sys.argv) > 1 else "all"
if ROLE == "all":
    rc = 0
    for r in ("new", "active"):
        env = dict(os.environ); env.setdefault("REBUILD", "1" if r == "tenant" else "0")
        rc |= subprocess.run([sys.executable, __file__, r], env=env).returncode
    print("\nALL CLAIM BROWSER CHECKS PASSED" if rc == 0 else "\nCLAIM BROWSER CHECKS FAILED"); sys.exit(rc)
os.environ["NOSUB"] = "1"
if ROLE == "new": os.environ["BETAUSER"] = "1"
import appshots as A
from playwright.sync_api import sync_playwright


for _p in A.DB["plans"]: _p["contact_admin"] = False      # open every plan so the upgrade card can be seen
FAILS = []
def check(ok, msg): print(("ok   " if ok else "FAIL ") + msg); (None if ok else FAILS.append(msg))
STARTED = []
def reply(route, body, status=200):
    route.fulfill(status=status, headers={"access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*"}, content_type="application/json", body=json.dumps(body))
def handle(route, request):
    p = urllib.parse.urlparse(request.url).path
    if request.method == "POST" and p == "/functions/v1/paystack-checkout":
        STARTED.append(json.loads(request.post_data or "{}")); return reply(route, {"url": "https://checkout.paystack.com/abc123"})
    return A.handle(route, request)

PORT = 4178
srv = subprocess.Popen(["npx", "vite", "preview", "--outDir", A.OUT, "--port", str(PORT), "--host", "127.0.0.1"], cwd=A.PROJ, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, preexec_fn=os.setsid)
for _ in range(60):
    try: urllib.request.urlopen(f"http://127.0.0.1:{PORT}/"); break
    except Exception: time.sleep(0.3)
SHOTS = os.environ.get("SHOTS", "/tmp/oga-shots")
try:
    with sync_playwright() as pw:
        b = pw.chromium.launch()
        for w in (1280, 390):
            tag = f"{ROLE}@{w}"; STARTED.clear()
            ctx = b.new_context(viewport={"width": w, "height": 860 if w > 600 else 844})
            ctx.add_init_script("localStorage.setItem('ol-app-auth', %s);" % json.dumps(json.dumps(A.SESSION)))
            ctx.route("https://mock.supabase.co/**", handle)
            ctx.route("https://checkout.paystack.com/**", lambda r, q: r.fulfill(status=200, content_type="text/html", body="<h1>Paystack</h1>"))
            pg = ctx.new_page(); errs = []; pg.on("pageerror", lambda e: errs.append(str(e)[:200]))
            def shot(n): pg.screenshot(path=f"{SHOTS}/billing_{ROLE}_{n}_{w}.png", full_page=True)
            def no_overflow(): return pg.evaluate("document.documentElement.scrollWidth <= window.innerWidth + 1")
            pg.goto(f"http://127.0.0.1:{PORT}/app/billing", wait_until="networkidle"); pg.wait_for_timeout(1000)
            t = pg.inner_text("main")
            check("a month" in t and "for 12 months" not in t, tag + ": monthly prices show first")
            check(pg.get_by_role("button", name="Monthly").get_attribute("aria-pressed") == "true", tag + ": Monthly is the starting choice")
            pg.get_by_role("button", name=re.compile("Yearly")).click(); pg.wait_for_timeout(900)
            t = pg.inner_text("main")
            check("₦165,000 for 12 months" in t and "₦110,000 for 12 months" in t, tag + ": yearly prices are 11 times the monthly price (Pro 15,000 -> 165,000; Basic 10,000 -> 110,000)")
            shot("yearly"); check(no_overflow(), tag + ": the page never scrolls sideways")
            if ROLE == "new":
                check("You pay for 11 months and get 12." in t, tag + ": a new yearly subscriber is told they pay for 11 months and get 12")
                pg.get_by_role("button", name="Subscribe for a year").nth(1).click(); pg.wait_for_url("https://checkout.paystack.com/**", timeout=8000)
                check(len(STARTED) == 1 and STARTED[0] == {"plan": "growth", "months": 12}, tag + ": the choice is sent as the plan and 12 months; the amount is the server's")
                pg.goto(f"http://127.0.0.1:{PORT}/app/billing", wait_until="networkidle"); pg.wait_for_timeout(800)
                pg.get_by_role("button", name="Subscribe", exact=True).first.click(); pg.wait_for_url("https://checkout.paystack.com/**", timeout=8000)
                check(STARTED[-1] == {"plan": "starter", "months": 1}, tag + ": a month is sent as 1 month")
            else:
                check("Add a year" in t and "12 months after" in t, tag + ": a current subscriber can add a year after the days left")
                check("₦165,000" in t or "165,000" in t, tag + ": and sees what the year costs")
                check("pay for 11" in t and "off for the time you have left" in t, tag + ": an upgrade says the credit and that a year is paid as 11 months")
                pg.get_by_role("button", name="Monthly").click(); pg.wait_for_timeout(900)
                t = pg.inner_text("main"); check("Add another month" in t and "for 12 months" not in t, tag + ": switching back to monthly restores monthly wording")
            check(not errs, tag + ": no script errors " + str(errs[:1])); ctx.close()
        b.close()
finally:
    os.killpg(os.getpgid(srv.pid), signal.SIGTERM)
print(("\nPASSED  (%s)" % ROLE) if not FAILS else ("\nFAILED  (%s): %s" % (ROLE, FAILS))); sys.exit(1 if FAILS else 0)
