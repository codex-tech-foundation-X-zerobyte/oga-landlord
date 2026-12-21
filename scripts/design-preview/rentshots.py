"""Browser test of paying rent online with Paystack: the landlord sets a payout account, the tenant pays online, against the mocked backend of appshots.py (nothing leaves this computer).
usage:  REBUILD=1 python3 scripts/design-preview/rentshots.py          (runs the tenant side, then the landlord side)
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


FAILS = []
def check(ok, msg): print(("ok   " if ok else "FAIL ") + msg); (None if ok else FAILS.append(msg))
DB = A.DB; ACCOUNTS = DB["payout_accounts"] = []; CALLS = []; STARTED = []; MODE = {"refuse": False, "online": True}

def reply(route, body, status=200):
    route.fulfill(status=status, headers={"access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*"}, content_type="application/json", body=json.dumps(body))

def handle(route, request):
    p = urllib.parse.urlparse(request.url).path; m = request.method
    body = json.loads(request.post_data or "{}") if m == "POST" and "json" in (request.headers.get("content-type") or "") else {}
    if m == "POST" and p == "/functions/v1/paystack-payout-account":
        CALLS.append(body); act = body.get("action")
        if act == "banks": return reply(route, {"banks": [{"name": "GTBank", "code": "058"}, {"name": "Access Bank", "code": "044"}]})
        if body.get("account_number") == "0000000000": return reply(route, {"error": "account_not_found"}, 404)
        if act == "resolve": return reply(route, {"account_name": "OKEKE CHINEDU"})
        if act == "save":
            ACCOUNTS.clear(); ACCOUNTS.append(dict(owner_id=A.UID, bank_code=body["bank_code"], bank_name="GTBank" if body["bank_code"] == "058" else "Access Bank", account_number=body["account_number"],
                account_name="OKEKE CHINEDU", subaccount_code="ACCT_abc123xyz", accept_online=False, status="waiting"))
            return reply(route, {"account": {}})
    if m == "POST" and p == "/rest/v1/rpc/set_accept_online":
        ACCOUNTS[0]["accept_online"] = bool(body.get("p_on")); return reply(route, None)
    if m == "POST" and p == "/rest/v1/rpc/tenant_can_pay_online": return reply(route, MODE["online"])
    if m == "POST" and p == "/functions/v1/paystack-rent-checkout":
        STARTED.append(body)
        if MODE["refuse"]: return reply(route, {"error": "online_not_available"}, 400)
        return reply(route, {"url": "https://checkout.paystack.com/abc123"})
    return A.handle(route, request)

PORT = 4176
srv = subprocess.Popen(["npx", "vite", "preview", "--outDir", A.OUT, "--port", str(PORT), "--host", "127.0.0.1"], cwd=A.PROJ, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, preexec_fn=os.setsid)
for _ in range(60):
    try: urllib.request.urlopen(f"http://127.0.0.1:{PORT}/"); break
    except Exception: time.sleep(0.3)
SHOTS = os.environ.get("SHOTS", "/tmp/oga-shots")
try:
    with sync_playwright() as pw:
        b = pw.chromium.launch()
        for w in ((1280, 390) if ROLE == "tenant" else (1280,)):
            tag = f"{ROLE}@{w}"; ACCOUNTS.clear(); CALLS.clear(); STARTED.clear(); MODE.update(refuse=False, online=True)
            ctx = b.new_context(viewport={"width": w, "height": 860 if w > 600 else 844})
            ctx.add_init_script("localStorage.setItem('ol-app-auth', %s);" % json.dumps(json.dumps(A.SESSION)))
            ctx.route("https://mock.supabase.co/**", handle)
            ctx.route("https://checkout.paystack.com/**", lambda r, q: r.fulfill(status=200, content_type="text/html", body="<h1>Paystack</h1>"))
            pg = ctx.new_page(); errs = []; pg.on("pageerror", lambda e: errs.append(str(e)[:200]))
            def shot(n): pg.screenshot(path=f"{SHOTS}/rent_{ROLE}_{n}_{w}.png", full_page=True)
            def no_overflow(): return pg.evaluate("document.documentElement.scrollWidth <= window.innerWidth + 1")
            if ROLE == "landlord":
                pg.goto(f"http://127.0.0.1:{PORT}/app/settings", wait_until="networkidle"); pg.wait_for_timeout(900)
                txt = pg.inner_text("main")
                check("Online rent payments" in txt and "No payout account yet" in txt and "takes nothing" in txt, tag + ": settings offers online rent payments and says Oga Landlord takes nothing")
                pg.get_by_role("button", name="Add payout account").click(); pg.wait_for_timeout(500)
                check(pg.get_by_role("button", name="Save account").is_disabled(), tag + ": the account cannot be saved before its name is checked")
                pg.get_by_label("Bank").select_option("058")
                pg.get_by_label("Account number").fill("12ab34"); check(pg.get_by_label("Account number").input_value() == "1234", tag + ": only digits are accepted in the account number")
                pg.get_by_label("Account number").fill("0000000000"); pg.get_by_role("button", name="Check account name").click(); pg.wait_for_timeout(700)
                check("could not find that account" in pg.inner_text("main"), tag + ": an account Paystack cannot find is explained in plain words")
                pg.get_by_label("Account number").fill("0123456789"); pg.get_by_role("button", name="Check account name").click(); pg.wait_for_timeout(700)
                check("OKEKE CHINEDU" in pg.inner_text("main") and pg.get_by_role("button", name="Save account").is_enabled(), tag + ": the account name Paystack found is shown, then saving is allowed")
                shot("form"); check(no_overflow(), tag + ": the page never scrolls sideways")
                pg.get_by_label("Account number").fill("0123456780"); check(pg.get_by_role("button", name="Save account").is_disabled(), tag + ": changing the number asks for a new name check")
                pg.get_by_label("Account number").fill("0123456789"); pg.get_by_role("button", name="Check account name").click(); pg.wait_for_timeout(600)
                pg.get_by_label("Your password").fill("x-password-123"); pg.get_by_role("button", name="Save account").click(); pg.wait_for_timeout(1200)
                txt = pg.inner_text("main")
                saves = [c for c in CALLS if c.get("action") == "save"]
                check(len(saves) == 1 and saves[0] == {"action": "save", "bank_code": "058", "account_number": "0123456789", "password": "x-password-123"}, tag + ": the browser sends only the bank and the number, never a name")
                check("Waiting for verification" in txt and "····6789" in txt and "first payout" in txt and "next working day" in txt, tag + ": the landlord is told it waits for verification and when payouts come")
                check("0123456789" not in txt, tag + ": the full account number is not shown after saving")
                check(pg.get_by_label("Let tenants pay rent online").count() == 0, tag + ": no switch while the account waits for verification")
                ACCOUNTS[0]["status"] = "verified"; pg.reload(wait_until="networkidle"); pg.wait_for_timeout(900)
                box = pg.get_by_label("Let tenants pay rent online"); check(box.count() == 1 and not box.is_checked(), tag + ": online payment starts off")
                box.click(); pg.wait_for_timeout(1000)
                check(ACCOUNTS[0]["accept_online"] is True and "can now pay rent online" in pg.inner_text("main"), tag + ": switching it on works and says so")
                shot("saved"); check(no_overflow(), tag + ": still no sideways scroll")
            else:
                pg.goto(f"http://127.0.0.1:{PORT}/app", wait_until="networkidle"); pg.wait_for_timeout(1000)
                btn = pg.get_by_role("button", name="Pay online", exact=True); check(btn.count() == 1, tag + ": the portal offers Pay online when the landlord accepts it")
                btn.click(); pg.wait_for_timeout(300)
                txt = pg.inner_text("body"); check("next working day" in txt, tag + ": the tenant is told the landlord receives it the next working day")
                shot("form"); check(no_overflow(), tag + ": the page never scrolls sideways")
                owed = next(c for c in DB["charge_balances"] if c["remaining_kobo"] > 0)
                amt = pg.get_by_label("Amount (₦)"); amt.fill("99999999999"); pg.get_by_role("button", name="Continue to Paystack").click(); pg.wait_for_timeout(300)
                check("more than what is still owed" in pg.inner_text("body") and len(STARTED) == 0, tag + ": too much is stopped before anything is sent")
                amt.fill("50"); pg.get_by_role("button", name="Continue to Paystack").click(); pg.wait_for_timeout(300)
                check("₦100" in pg.inner_text("body") and len(STARTED) == 0, tag + ": less than 100 naira is stopped")
                MODE["refuse"] = True; amt.fill("1000"); pg.get_by_role("button", name="Continue to Paystack").click(); pg.wait_for_timeout(700)
                check("has not switched online payment on" in pg.inner_text("body") and pg.get_by_role("button", name="Continue to Paystack").is_enabled(), tag + ": a refusal is explained in plain words and the form stays usable")
                MODE["refuse"] = False; STARTED.clear()
                amt.fill("1000"); pg.get_by_role("button", name="Continue to Paystack").click(); pg.wait_for_url("https://checkout.paystack.com/**", timeout=8000)
                check(len(STARTED) == 1 and STARTED[0] == {"charge": owed["charge_id"], "amount_kobo": 100000}, tag + ": the charge and the amount in kobo are sent, and the browser goes to Paystack")
                MODE["online"] = False; pg.goto(f"http://127.0.0.1:{PORT}/app", wait_until="networkidle"); pg.wait_for_timeout(800)
                check(pg.get_by_role("button", name="Pay online", exact=True).count() == 0, tag + ": with online payment off, there is no Pay online button")
            check(not errs, tag + ": no script errors " + str(errs[:1])); ctx.close()
        b.close()
finally:
    os.killpg(os.getpgid(srv.pid), signal.SIGTERM)
print(("\nPASSED  (%s)" % ROLE) if not FAILS else ("\nFAILED  (%s): %s" % (ROLE, FAILS))); sys.exit(1 if FAILS else 0)
