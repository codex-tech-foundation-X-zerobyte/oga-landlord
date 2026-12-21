import datetime
"""See the app without a Supabase project: screenshots of the signed-in app against a mocked backend.
usage:   python3 scripts/design-preview/appshots.py <prefix> </app,/app/money,...> [width ...]
needs:   pip install playwright && playwright install chromium   (already present in some sandboxes)
env:     NOAUTH=1 skips the fake session (for /login and /signup), REBUILD=0 reuses the last build,
         SHOTS=<folder> where PNGs go (default /tmp/oga-shots).
The sample data (Nigerian names, rents, overdue charges) lives in this file; edit it to try other situations.
Builds the app against a fake https://mock.supabase.co and serves it from a temporary folder. Nothing is sent anywhere."""
import json, subprocess, sys, time, datetime, re, os, base64, urllib.parse, signal
from playwright.sync_api import sync_playwright

from pathlib import Path
PROJ = str(Path(__file__).resolve().parents[2])
OUT = os.environ.get("MOCK_DIST", "/tmp/oga-dist-mock")
SHOTS = os.environ.get("SHOTS", "/tmp/oga-shots")
os.makedirs(SHOTS, exist_ok=True)
env = dict(os.environ, VITE_SUPABASE_URL="https://mock.supabase.co", VITE_SUPABASE_ANON_KEY="anon", VITE_TURNSTILE_SITE_KEY="x")
if os.environ.get("REBUILD", "1") == "1":
    subprocess.run(["npx", "vite", "build", "--outDir", OUT, "--emptyOutDir"], cwd=PROJ, env=env, check=True, capture_output=True)

today = datetime.date.today()
d = lambda n: (today + datetime.timedelta(days=n)).isoformat()
UID = "11111111-1111-1111-1111-111111111111"
def uid(n): return f"00000000-0000-0000-0000-{n:012d}"

DB = {}
DB["profiles"] = [dict(user_id=UID, role="landlord", full_name="Chinedu Okeke", phone="+2348031234567", connect_id="OGA-L-K7M2PQ9R")]
DB["properties"] = [
  dict(id=uid(1), owner_id=UID, name="Okeke Court", address="14 Zik Avenue, GRA", state="Enugu", pay_bank_name="GTBank", pay_account_name="Okeke Properties", pay_account_number="0123456789", pay_note=None),
  dict(id=uid(2), owner_id=UID, name="Ogui Heights", address="3 Ogui Road", state="Enugu", pay_bank_name=None, pay_account_name=None, pay_account_number=None, pay_note=None),
  dict(id=uid(3), owner_id=UID, name="Peace Villa", address="9 Independence Layout", state="Enugu", pay_bank_name=None, pay_account_name=None, pay_account_number=None, pay_note=None),
]
units = [("Flat 1",1,60000000,"annual"),("Flat 2",1,55000000,"annual"),("Flat 3",1,45000000,"biannual"),("Flat 4",1,45000000,"annual"),
         ("Room A",2,36000000,"monthly"),("Room B",2,36000000,"monthly"),("Room C",2,42000000,"monthly"),("Unit 1",3,80000000,"annual"),("Unit 2",3,80000000,"annual")]
DB["units"] = [dict(id=uid(100+i), owner_id=UID, property_id=uid(p), label=l, rent_kobo=r, rent_cycle=c, is_available=(i==7), asking_rent_kobo=(85000000 if i==7 else None),
                    available_from=(d(14) if i==7 else None), listing_note=("Self-contained, tiled, prepaid meter" if i==7 else None)) for i,(l,p,r,c) in enumerate(units)]
names = [("Mrs. Ada Okafor","+2348031110001"),("Mr. Emeka Eze","+2348031110002"),("Miss Ngozi Bello","+2348031110003"),("Mr. Tunde Bello","+2348031110004"),
         ("Mrs. Chioma Nnaji","+2348031110005"),("Mr. Ifeanyi Obi","+2348031110006"),("Dr. Amaka Dike","+2348031110007")]
DB["tenants"] = [dict(id=uid(200+i), owner_id=UID, full_name=n, phone=ph, email=(f"t{i}@mail.com" if i%2==0 else None)) for i,(n,ph) in enumerate(names)]
DB["leases"] = []; DB["charge_balances"] = []; DB["payments"] = []; DB["reminders"] = []
rno = 0
lease_units = [0,1,2,3,4,5,8]
for i,ui in enumerate(lease_units):
    u = DB["units"][ui]; lid = uid(300+i)
    start = d(-200 + i*20)
    DB["leases"].append(dict(id=lid, owner_id=UID, property_id=u["property_id"], unit_id=u["id"], tenant_id=uid(200+i), start_date=start, end_date=d(165+i*20), rent_kobo=u["rent_kobo"], rent_cycle=u["rent_cycle"], caution_kobo=5000000, status="active"))
    months = {"annual":12,"biannual":6,"monthly":1}[u["rent_cycle"]]
    amt = round(u["rent_kobo"]*months/12)
    n_ch = 2 if u["rent_cycle"]=="biannual" else (4 if u["rent_cycle"]=="monthly" else 1)
    for k in range(n_ch):
        due = d(-200 + i*20 + (k*months*30 if u["rent_cycle"]!="annual" else 0))
        if u["rent_cycle"]=="monthly": due = d(-95 + k*30 + i)
        paid = amt if (k==0 and i not in (3,)) else (amt//2 if (i==1 and k==1) else 0)
        if i==4 and k==1: paid = amt
        DB["charge_balances"].append(dict(charge_id=uid(1000+i*10+k), owner_id=UID, property_id=u["property_id"], lease_id=lid, kind="rent", description=None, due_date=due, amount_kobo=amt, paid_kobo=paid, remaining_kobo=amt-paid))
        if paid:
            rno += 1
            DB["payments"].append(dict(id=uid(2000+rno), owner_id=UID, property_id=u["property_id"], lease_id=lid, charge_id=uid(1000+i*10+k), amount_kobo=paid, paid_on=d(-3*rno), method=["transfer","cash","pos"][rno%3], reference=None, note=None, receipt_no=rno, voided_at=None, void_reason=None, created_at=d(-3*rno)))
    DB["charge_balances"].append(dict(charge_id=uid(1500+i), owner_id=UID, property_id=u["property_id"], lease_id=lid, kind="caution", description="Caution fee", due_date=start, amount_kobo=5000000, paid_kobo=5000000, remaining_kobo=0))
DB["charges"] = []
for t in DB["tenants"]: t.update(user_id=None, portal_access=False)
DB["tenants"][0].update(user_id=uid(500), portal_access=True)   # one tenant has already joined the portal
DB["tenant_invites"] = []
DB["plans"] = [dict(code="beta", name="Beta", price_kobo=0, max_units=50, max_agents=5, tenant_portal=True, active=True),
               dict(code="starter", name="Basic", price_kobo=1000000, max_units=10, max_agents=1, tenant_portal=False, active=True, media_mb=250),
               dict(code="growth", name="Pro", price_kobo=1500000, max_units=30, max_agents=5, tenant_portal=True, active=True, media_mb=1000),
               dict(code="portfolio", name="Business", price_kobo=2500000, max_units=100, max_agents=20, tenant_portal=True, active=True, media_mb=5000, contact_admin=True)]
DB["subscriptions"] = [dict(owner_id=UID, plan_code="beta" if os.environ.get("BETAUSER") else "growth", status="trialing" if os.environ.get("BETAUSER") else "active", current_period_end="2027-02-12T00:00:00+00:00", paystack_subscription_code=None if os.environ.get("NOSUB") else "SUB_abc123", cancels_at_period_end=False)]
DB["agent_assignments"] = DB.get("agent_assignments", [])
DB["billing_checkouts"] = []
DB["agreement_templates"] = [dict(state="Enugu", version=1, title="Tenancy Agreement", lawyer_reviewed_at="2026-12-03T10:00:00+00:00", body='This Tenancy Agreement is made on {{agreement_date}} in {{state}} State, Nigeria.\n\n# 1. THE PARTIES\n\n(1) {{landlord_name}} of {{landlord_address}} (the "Landlord"); and\n\n(2) {{tenant_name}} of {{tenant_address}}, telephone {{tenant_phone}} (the "Tenant").\n\n# 2. THE PREMISES\n\nThe Landlord lets to the Tenant {{unit_label}} at {{property_name}}, {{property_address}} (the "Premises").\n\n# 3. THE TERM\n\nThe tenancy begins on {{start_date}} and ends on {{end_date}}, unless it ends earlier in line with this agreement or the law.\n\n# 4. RENT\n\nThe Tenant shall pay rent of {{annual_rent}} ({{annual_rent_words}}) a year, payable {{payment_frequency}}. Payment is made to the account or in the way the Landlord gives in writing, and the Landlord shall give a receipt for every payment.\n\n# 5. CAUTION FEE\n\nThe Tenant has paid or shall pay a caution fee of {{caution_amount}} ({{caution_amount_words}}). Reviewed wording goes here.\n\n# 6. USE OF THE PREMISES\n\nThe Tenant shall use the Premises only as a residence, shall not carry on any business there without the Landlord\'s written consent, and shall not cause nuisance or annoyance to neighbours.\n\n# 7. CARE OF THE PREMISES\n\nThe Tenant shall keep the inside of the Premises clean and in good condition, shall tell the Landlord promptly of any damage or fault, and shall pay for damage caused by the Tenant or the Tenant\'s visitors, apart from fair wear and tear. The Landlord shall keep the structure, roof and shared parts in good repair.\n\n# 8. UTILITIES AND CHARGES\n\nThe Tenant shall pay for electricity, water supply and refuse charges used at the Premises unless the Landlord has agreed in writing to pay them. Reviewed wording goes here.\n\n# 9. SUBLETTING AND ASSIGNMENT\n\nThe Tenant shall not sublet, share or give up possession of any part of the Premises, or assign this agreement, without the Landlord\'s written consent.\n\n# 10. ENTRY BY THE LANDLORD\n\nThe Landlord may enter the Premises to inspect or repair after giving the Tenant reasonable notice, except in an emergency.\n\n# 11. ENDING THE TENANCY\n\nReviewed wording goes here. The Tenant shall give up the Premises in good condition at the end of the tenancy and return all keys.\n\n# 12. GOVERNING LAW AND DISPUTES\n\nReviewed wording goes here.\n\n# 13. GENERAL\n\nThis agreement is the whole agreement between the parties about the Premises. A change to it is valid only if it is in writing and signed by both parties. Each party confirms that they have read and understood this agreement and have had the chance to take advice before signing it.')]
_t = DB["agreement_templates"][0]; _l0 = DB["leases"][0]
DB["lease_agreements"] = ([] if os.environ.get("NOCOPY") else [dict(id=uid(800), owner_id=UID, lease_id=_l0["id"], version=1, template_state="Enugu", template_version=1, template_title=_t["title"], template_body=_t["body"], reviewed_on="2026-12-03",
    created_at=d(-2)+"T10:00:00+00:00",
    filled_values=dict(agreement_date="12 December 2026", state="Enugu", landlord_name="Chinedu Okeke", landlord_address="5 Market Road, Enugu", tenant_name="Mrs. Ada Okafor", tenant_address="Flat 1, Okeke Court", tenant_phone="+2348031110001",
      unit_label="Flat 1", property_name="Okeke Court", property_address="14 Zik Avenue, GRA", start_date="1 June 2026", end_date="31 May 2027", annual_rent="N600,000.00", annual_rent_words="Six Hundred Thousand Naira",
      payment_frequency="once a year", caution_amount="N50,000.00", caution_amount_words="Fifty Thousand Naira"))])
def _req(n, tenant_i, title, details, status, days_ago):
    t = DB["tenants"][tenant_i]; l = [x for x in DB["leases"] if x["tenant_id"] == t["id"]][0]
    ts = (datetime.date.today() - datetime.timedelta(days=days_ago)).isoformat() + "T09:30:00+00:00"
    return dict(id=uid(700 + n), owner_id=t["owner_id"], property_id=l["property_id"], lease_id=l["id"], tenant_id=t["id"], title=title, details=details, status=status, created_at=ts, updated_at=ts)
DB["maintenance_requests"] = [
    _req(1, 2, "Leaking kitchen tap", "It drips all night and the sink is wet in the morning.", "open", 2),
    _req(2, 2, "Security light not working", None, "in_progress", 6),
    _req(3, 1, "Gate lock is broken", "The back gate does not lock since Sunday.", "open", 1),
    _req(4, 2, "Cracked window glass", None, "done", 20),
]
DB["landlord_settings"] = []
DB["lease_balances"] = []
RPC = {"create_tenant_invite": "ABCD1234EF567890", "list_my_blocks": [dict(connect_id="OGA-A-Q8W4ZK7P", display_name="Emeka N.", created_at=d(-9)+"T10:00:00Z")], "list_connection_requests": [dict(id=uid(900), direction="incoming", status="pending", other_name="Ifeanyi Obi", other_connect_id="OGA-A-H4T8WXN2", other_role="agent", property_id=None, property_name=None, can_record_payments=True, can_manage_tenants=True, can_edit_rent=False, message="I manage flats in GRA and would like to help collect rent.", created_at=d(-1)+"T09:00:00Z", expires_at=d(6)+"T09:00:00Z")],
       "list_my_connections": [dict(id=uid(901), my_role="landlord", status="active", other_name="Amaka Dike", other_connect_id="OGA-A-M3R5PQ7K", other_role="agent", property_id=uid(1), property_name="Okeke Court", can_record_payments=True, can_manage_tenants=True, can_edit_rent=False, created_at=d(-30)+"T09:00:00Z")]}

if os.environ.get("AGENT"):
    # The same landlord data, as an agent sees it: one shared property, permission to record payments only.
    SHARED = uid(1)
    DB["profiles"] = [dict(user_id=UID, role="agent", full_name="Ifeanyi Obi", phone="+2348039990000", connect_id="OGA-A-H4T8WXN2")]
    DB["properties"] = [p for p in DB["properties"] if p["id"] == SHARED]
    for t in ("units", "leases", "charge_balances", "payments"):
        DB[t] = [r for r in DB[t] if r.get("property_id") == SHARED]
    keep = {l["tenant_id"] for l in DB["leases"]}
    DB["tenants"] = [t for t in DB["tenants"] if t["id"] in keep]
    RPC["list_my_connections"] = [dict(id=uid(901), owner_id="22222222-2222-2222-2222-222222222222", agent_id=UID, my_role="agent", status="active", other_name="Chinedu Okeke", other_connect_id="OGA-L-K7M2PQ9R", other_role="landlord",
        property_id=SHARED, property_name="Okeke Court", can_record_payments=True, can_manage_tenants=False, can_edit_rent=False, can_upload_media=bool(os.environ.get("AGENTUP")), created_at=d(-30)+"T09:00:00Z")]
    RPC["list_connection_requests"] = [dict(id=uid(902), direction="incoming", status="pending", other_name="Amaka Dike", other_connect_id="OGA-L-M3R5PQ7K", other_role="landlord", property_id=None, property_name=None,
        can_record_payments=True, can_manage_tenants=True, can_edit_rent=False, message="Please help me collect rent at Peace Villa.", created_at=d(-1)+"T09:00:00Z", expires_at=d(6)+"T09:00:00Z")]
    for r in DB["properties"] + DB["units"] + DB["leases"] + DB["charge_balances"] + DB["payments"]: r["owner_id"] = "22222222-2222-2222-2222-222222222222"

if os.environ.get("TENANT"):
    # The same data as one tenant sees it. TENANT=2 has a paid half-year and an upcoming one; TENANT=3 has rent awaiting payment.
    LANDLORD = UID; i = int(os.environ["TENANT"]); tid = uid(200 + i)
    me = [t for t in DB["tenants"] if t["id"] == tid]
    DB["tenants"] = me
    DB["leases"] = [l for l in DB["leases"] if l["tenant_id"] == tid]
    lids = {l["id"] for l in DB["leases"]}
    DB["charge_balances"] = [c for c in DB["charge_balances"] if c["lease_id"] in lids]
    DB["payments"] = [x for x in DB["payments"] if x["lease_id"] in lids]
    DB["maintenance_requests"] = [x for x in DB["maintenance_requests"] if x["tenant_id"] == tid]
    pids = {l["property_id"] for l in DB["leases"]}; uids = {l["unit_id"] for l in DB["leases"]}
    DB["properties"] = [x for x in DB["properties"] if x["id"] in pids]
    DB["units"] = [x for x in DB["units"] if x["id"] in uids]
    DB["profiles"] = [dict(user_id=UID, role="tenant", full_name=me[0]["full_name"], phone=me[0]["phone"], connect_id=None),
                      dict(user_id="22222222-2222-2222-2222-222222222222", role="landlord", full_name="Chinedu Okeke", phone="+2348031234567", connect_id="OGA-L-K7M2PQ9R")]
    me[0]["owner_id"] = "22222222-2222-2222-2222-222222222222"
    if os.environ.get("TENANT_OFF"): DB["tenants"] = []

def cmp(rowv, op, val):
    if op == "eq": return str(rowv).lower() == val.lower() if isinstance(rowv, (str,bool)) or rowv is None else str(rowv) == val
    if op == "neq": return str(rowv) != val
    if op == "gt": return rowv is not None and float(rowv) > float(val) if re.match(r"^-?[\d.]+$", str(rowv)) else str(rowv) > val
    if op == "gte": return str(rowv) >= val
    if op == "lte": return str(rowv) <= val
    if op == "lt": return str(rowv) < val
    if op == "is": return (rowv is None) if val == "null" else (rowv is not None)
    if op == "in": return str(rowv) in [x.strip('"') for x in val.strip("()").split(",")]
    return True

def handle(route, request):
    url = urllib.parse.urlparse(request.url); q = urllib.parse.parse_qs(url.query)
    hdr = {"access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*", "access-control-expose-headers": "content-range"}
    if request.method == "OPTIONS": return route.fulfill(status=204, headers=hdr)
    p = url.path
    if p.startswith("/auth/v1/"):
        return route.fulfill(status=200, headers=hdr, content_type="application/json", body=json.dumps({"id": UID, "email": "chinedu@example.com", "aud": "authenticated"}))
    if p == "/rest/v1/rpc/public_settings":
        return route.fulfill(status=200, headers=hdr, content_type="application/json", body=json.dumps(dict(beta_mode=not os.environ.get("BETAOFF"), admin_contact="WhatsApp 0803 000 0000")))
    if p == "/rest/v1/rpc/billing_quote":
        qb = json.loads(request.post_data or "{}"); plan = qb.get("p_plan"); mult = 11 if qb.get("p_months") == 12 else 1      # Growth with 60 days left: a month's credit is the full 15,000
        quote = dict(starter=dict(out_kind="downgrade", out_price_kobo=750000, out_credit_kobo=0, out_amount_kobo=750000),
                     growth=dict(out_kind="renew", out_price_kobo=1500000, out_credit_kobo=0, out_amount_kobo=1500000 * mult),
                     portfolio=dict(out_kind="upgrade", out_price_kobo=2500000, out_credit_kobo=1500000, out_amount_kobo=2500000 * mult - 1500000)).get(plan)
        return route.fulfill(status=200, headers=hdr, content_type="application/json", body=json.dumps([dict(out_plan_code=plan, out_ends_at="2027-03-14T00:00:00+00:00", **quote)] if quote else []))
    if p.startswith("/rest/v1/rpc/"):
        return route.fulfill(status=200, headers=hdr, content_type="application/json", body=json.dumps(RPC.get(p.split("/")[-1], [])))
    if p.startswith("/rest/v1/"):
        table = p.split("/")[-1]; rows = list(DB.get(table, []))
        for k, vs in q.items():
            if k in ("select","order","limit","offset","on_conflict","columns"): continue
            m = re.match(r"^(\w+)\.(.*)$", vs[0])
            if m: rows = [r for r in rows if cmp(r.get(k), m.group(1), m.group(2))]
        if "order" in q:
            col, _, dirn = q["order"][0].split(",")[0].partition(".")
            rows.sort(key=lambda r: (r.get(col) is None, r.get(col)), reverse=(dirn == "desc"))
        if "limit" in q: rows = rows[: int(q["limit"][0])]
        if request.method == "HEAD":
            return route.fulfill(status=200, headers={**hdr, "content-range": f"*/{len(rows)}"})
        if "pgrst.object" in (request.headers.get("accept") or ""):
            if not rows: return route.fulfill(status=406, headers=hdr, content_type="application/json", body=json.dumps({"code": "PGRST116", "message": "no rows"}))
            return route.fulfill(status=200, headers=hdr, content_type="application/json", body=json.dumps(rows[0]))
        return route.fulfill(status=200, headers={**hdr, "content-range": f"0-{max(len(rows)-1,0)}/{len(rows)}"}, content_type="application/json", body=json.dumps(rows))
    route.fulfill(status=404, headers=hdr, body="")

def fake_jwt():
    b = lambda o: base64.urlsafe_b64encode(json.dumps(o).encode()).rstrip(b"=").decode()
    return f"{b({'alg':'HS256','typ':'JWT'})}.{b({'sub':UID,'role':'authenticated','exp':4102444800})}.sig"
SESSION = {"access_token": fake_jwt(), "refresh_token": "r", "token_type": "bearer", "expires_in": 3600, "expires_at": 4102444800,
           "user": {"id": UID, "aud": "authenticated", "role": "authenticated", "email": "chinedu@example.com", "app_metadata": {}, "user_metadata": {"role": os.environ.get("AGENT") and "agent" or "landlord", "full_name": "Ifeanyi Obi" if os.environ.get("AGENT") else "Chinedu Okeke"}, "created_at": "2026-01-01T00:00:00Z"}}

if __name__ == "__main__":
    prefix = sys.argv[1]; paths = sys.argv[2].split(","); widths = [int(x) for x in sys.argv[3:]] or [1280]
    srv = subprocess.Popen(["npx", "vite", "preview", "--outDir", OUT, "--port", "4174", "--host", "127.0.0.1"], cwd=PROJ, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, preexec_fn=os.setsid)
    try:
        for _ in range(40):
            try: urllib.request.urlopen("http://127.0.0.1:4174/"); break
            except Exception: time.sleep(0.3)
    except NameError: pass
    import urllib.request
    for _ in range(40):
        try: urllib.request.urlopen("http://127.0.0.1:4174/"); break
        except Exception: time.sleep(0.3)
    try:
        with sync_playwright() as pw:
            b = pw.chromium.launch()
            for w in widths:
                ctx = b.new_context(viewport={"width": w, "height": 860 if w > 600 else 844}, device_scale_factor=1, color_scheme=os.environ.get("SCHEME", "light"))
                if os.environ.get("INIT"): ctx.add_init_script(os.environ["INIT"])
                if not os.environ.get("NOAUTH"): ctx.add_init_script("localStorage.setItem('ol-app-auth', %s);" % json.dumps(json.dumps(SESSION)))
                ctx.route("https://mock.supabase.co/**", handle)
                for path in paths:
                    pg = ctx.new_page(); errs = []
                    pg.on("pageerror", lambda e: errs.append(str(e)[:160]))
                    pg.goto("http://127.0.0.1:4174" + path, wait_until="networkidle"); pg.wait_for_timeout(900)
                    name = f"{prefix}_{path.strip('/').replace('/','-') or 'root'}_{w}"
                    pg.screenshot(path=f"{SHOTS}/{name}.png", full_page=not os.environ.get("VIEW"))
                    if os.environ.get("CONTRAST"):
                        bad = pg.evaluate(open(os.path.join(os.path.dirname(__file__), "contrast.js")).read())
                        if bad: print("LOWCONTRAST", name, bad)
                    print("saved", name, "errors:", [e for e in errs][:2]); pg.close()
                ctx.close()
            b.close()
    finally:
        os.killpg(os.getpgid(srv.pid), signal.SIGTERM)
