"""Drive the /admin page in a real browser against a mocked backend, and save screenshots.
usage:   python3 scripts/design-preview/adminshots.py [prefix]
needs:   pip install playwright && playwright install chromium
env:     REBUILD=0 reuses the last mock build, SHOTS=<folder> where PNGs go (default /tmp/oga-shots).
The mock keeps its data in memory, so saving, publishing and withdrawing really change what the next screen shows.
It checks the main flows and exits non-zero if any check fails. Nothing is sent anywhere."""
import base64, datetime, json, os, re, signal, subprocess, sys, time, urllib.parse, urllib.request
from pathlib import Path
from playwright.sync_api import sync_playwright

PROJ = str(Path(__file__).resolve().parents[2])
OUT = os.environ.get("MOCK_DIST", "/tmp/oga-dist-mock")
SHOTS = os.environ.get("SHOTS", "/tmp/oga-shots"); os.makedirs(SHOTS, exist_ok=True)
PREFIX = sys.argv[1] if len(sys.argv) > 1 else "admin"
env = dict(os.environ, VITE_SUPABASE_URL="https://mock.supabase.co", VITE_SUPABASE_ANON_KEY="anon", VITE_TURNSTILE_SITE_KEY="x")
if os.environ.get("REBUILD", "1") == "1":
    subprocess.run(["npx", "vite", "build", "--outDir", OUT, "--emptyOutDir"], cwd=PROJ, env=env, check=True, capture_output=True)

UID = "22222222-2222-2222-2222-222222222222"
NOW = datetime.datetime.now(datetime.timezone.utc)
iso = lambda days=0: (NOW + datetime.timedelta(days=days)).isoformat()

# ---------- mock data ----------
KNOWN = "agreement_date landlord_name tenant_name tenant_phone property_name property_address unit_label state annual_rent annual_rent_words payment_frequency start_date end_date caution_amount caution_amount_words landlord_address tenant_address".split()
REQUIRED = "landlord_name tenant_name property_address annual_rent start_date end_date".split()
GOOD = "# 1. PARTIES\n\n{{landlord_name}} of {{landlord_address}} and {{tenant_name}}.\n\n# 2. PREMISES\n\n{{unit_label}} at {{property_address}}, {{state}} State.\n\n# 3. RENT\n\n{{annual_rent}} ({{annual_rent_words}}) a year from {{start_date}} to {{end_date}}."
NOTED = GOOD + "\n\n# 4. NOTICE\n\n[LAWYER TO CONFIRM: notice periods.]"

def problems(body):
    names = re.findall(r"\{\{\s*([A-Za-z0-9_]+)\s*\}\}", body)
    return (len(re.findall(r"\[\s*(?:LAWYER|TODO)", body, re.I)), sorted({n for n in names if n not in KNOWN}), sorted(r for r in REQUIRED if r not in names))

def tpl(state, version, body, title="Tenancy Agreement", reviewed=None, by=None, withdrawn=None, why=None):
    return dict(state=state, version=version, title=title, body=body, lawyer_reviewed_at=reviewed, reviewed_by=by, withdrawn_at=withdrawn, withdrawn_reason=why, updated_at=iso(-3))

TEMPLATES = [
    tpl("Enugu", 1, NOTED), tpl("Kogi", 1, GOOD),
    tpl("Lagos", 1, GOOD, reviewed=iso(-20), by="Barr. Ada Obi, Obi & Co"),
    tpl("Anambra", 1, GOOD, reviewed=iso(-40), by="Barr. Ada Obi, Obi & Co"), tpl("Anambra", 2, GOOD + "\n\n# 4. NOTICE\n\nThree months."),
    tpl("Ebonyi", 1, GOOD, reviewed=iso(-60), by="Barr. Kemi Ade", withdrawn=iso(-5), why="Clause 4 was wrong for this state"),
]
for st in ["Abia", "Adamawa", "Imo", "Kano"]: TEMPLATES.append(tpl(st, 1, NOTED))

PLANS = [
    dict(media_mb=250, code="beta", name="Free beta", price_kobo=0, max_units=50, max_agents=5, tenant_portal=True, active=True),
    dict(media_mb=250, code="starter", name="Starter", price_kobo=750000, max_units=10, max_agents=1, tenant_portal=False, active=True),
    dict(media_mb=250, code="growth", name="Growth", price_kobo=1500000, max_units=30, max_agents=5, tenant_portal=True, active=True),
    dict(media_mb=250, code="portfolio", name="Portfolio", price_kobo=2500000, max_units=None, max_agents=None, tenant_portal=True, active=True),
]
SUBS = [
    ("Adaeze Okafor", "+2348031110001", "beta", "trialing", 3, 1, False), ("Bode Adeyemi", "+2348031110002", "starter", "active", 8, 1, False),
    ("Chinedu Okeke", "+2348031110003", "starter", "past_due", 14, 2, False), ("Dupe Alabi", None, "growth", "active", 22, 3, True),
    ("Emeka Eze", "+2348031110005", "beta", "cancelled", 0, 0, False),
] + [(f"Landlord {i:02d} Test", f"+23480311200{i:02d}", "beta", "trialing", i % 7, i % 3, False) for i in range(1, 58)]
# ---------- mock records for the mirrored admin (migration 0020) ----------
PROPS = [
    dict(id="p1", name="Adaeze Court", address="12 Okpara Avenue, Enugu", state="Enugu", owner_name="Adaeze Okafor"),
    dict(id="p2", name="Bode House", address="8 Allen Avenue, Ikeja", state="Lagos", owner_name="Bode Adeyemi"),
    dict(id="p3", name="Chinedu Court", address="3 Garki Road, Abuja", state="FCT", owner_name="Chinedu Okeke"),
]
UNITS = [
    dict(id="u1", property_id="p1", property_name="Adaeze Court", label="Flat 1", rent_kobo=120000000, rent_cycle="annual", owner_name="Adaeze Okafor"),
    dict(id="u2", property_id="p1", property_name="Adaeze Court", label="Flat 2", rent_kobo=90000000, rent_cycle="annual", owner_name="Adaeze Okafor"),
    dict(id="u3", property_id="p2", property_name="Bode House", label="Shop 1", rent_kobo=60000000, rent_cycle="monthly", owner_name="Bode Adeyemi"),
    dict(id="u4", property_id="p3", property_name="Chinedu Court", label="Flat 1", rent_kobo=150000000, rent_cycle="annual", owner_name="Chinedu Okeke"),
]
TENANTS = [
    dict(id="t1", name="Tenant One", phone="+2348031110011", property_name="Adaeze Court", unit_label="Flat 1", lease="Flat 1 · Adaeze Court", lease_status="active", portal=True),
    dict(id="t2", name="Tenant Two", phone="+2348031110012", property_name="Bode House", unit_label="Shop 1", lease="Shop 1 · Bode House", lease_status="active", portal=False),
    dict(id="t3", name="Tenant Three", phone="+2348031110013", property_name="Chinedu Court", unit_label="Flat 1", lease="Flat 1 · Chinedu Court", lease_status="ended", portal=True),
]
LEASES = [
    dict(id="l1", property_name="Adaeze Court", unit_label="Flat 1", tenant_name="Tenant One", tenant_phone="+2348031110011", start_date=iso(-200)[:10], end_date=iso(165)[:10], rent_kobo=120000000, rent_cycle="annual", status="active"),
    dict(id="l2", property_name="Bode House", unit_label="Shop 1", tenant_name="Tenant Two", tenant_phone="+2348031110012", start_date=iso(-90)[:10], end_date=iso(275)[:10], rent_kobo=60000000, rent_cycle="monthly", status="active"),
    dict(id="l3", property_name="Chinedu Court", unit_label="Flat 1", tenant_name="Tenant Three", tenant_phone="+2348031110013", start_date=iso(-400)[:10], end_date=iso(-35)[:10], rent_kobo=150000000, rent_cycle="annual", status="ended"),
]
CHARGES = [
    dict(id="c1", property_name="Adaeze Court", unit_label="Flat 1", tenant_name="Tenant One", kind="rent", description="February rent", due_date=iso(-8)[:10], amount_kobo=120000000, paid_kobo=0, status="overdue"),
    dict(id="c2", property_name="Adaeze Court", unit_label="Flat 1", tenant_name="Tenant One", kind="rent", description="January rent", due_date=iso(-38)[:10], amount_kobo=120000000, paid_kobo=120000000, status="paid"),
    dict(id="c3", property_name="Adaeze Court", unit_label="Flat 1", tenant_name="Tenant One", kind="caution", description="Caution fee", due_date=iso(20)[:10], amount_kobo=10000000, paid_kobo=0, status="unpaid"),
]
PAYMENTS = [
    dict(id="m1", tenant_name="Tenant One", phone="+2348031110011", lease="Flat 1 · Adaeze Court", property_name="Adaeze Court", amount_kobo=120000000, method="transfer", paid_on=iso(-38)[:10], status="recorded", reference="PAY-JAN"),
    dict(id="m2", tenant_name="Tenant One", phone="+2348031110011", lease="Flat 1 · Adaeze Court", property_name="Adaeze Court", amount_kobo=100000, method="cash", paid_on=iso(-2)[:10], status="voided", reference="PAY-VOID"),
    dict(id="m3", tenant_name="Tenant Two", phone="+2348031110012", lease="Shop 1 · Bode House", property_name="Bode House", amount_kobo=60000000, method="transfer", paid_on=iso(-5)[:10], status="recorded", reference="PAY-SHOP"),
]
REPAIRS = [
    dict(id="r1", property_name="Adaeze Court", tenant_name="Tenant One", title="Leaking tap", status="open", owner_name="Adaeze Okafor"),
    dict(id="r2", property_name="Bode House", tenant_name="Tenant Two", title="Broken door", status="done", owner_name="Bode Adeyemi"),
]
FEEDBACK = [
    dict(id="f1", name="Adaeze Okafor", email="adaeze@example.com", category="feature", severity="high", message="Let me add a caretaker who can collect rent.", status="open", response=None),
    dict(id="f2", name="Bode Adeyemi", email="bode@example.com", category="bug", severity="normal", message="The reminder text shows the wrong flat.", status="resolved", response="Fixed — the reminder now names the right flat."),
]
ADMINS = [dict(user_id=UID, email="admin@example.com", created_at=iso(-90))]
ACTIONS = []
def log(action, target, detail):
    ACTIONS.insert(0, dict(id=len(ACTIONS) + 1, action=action, target=target, detail=detail, created_at=iso(0)))

def status_of(t): return "withdrawn" if t["withdrawn_at"] else "published" if t["lawyer_reviewed_at"] else "draft"

def overview():
    rows = []
    for p in PLANS:
        subs = [s for s in SUBS if s[2] == p["code"] and s[3] in ("trialing", "active", "past_due")]
        rows.append(dict(out_code=p["code"], out_name=p["name"], out_price_kobo=p["price_kobo"], out_max_units=p["max_units"], out_max_agents=p["max_agents"],
                         out_tenant_portal=p["tenant_portal"], out_active=p["active"], out_subscribers=len(subs),
                         out_over_units=len([s for s in subs if p["max_units"] is not None and s[4] > p["max_units"]]),
                         out_over_agents=len([s for s in subs if p["max_agents"] is not None and s[5] > p["max_agents"]])))
    return rows

def rpc(name, a):
    if name == "is_admin": return True
    if name == "admin_summary":
        c = lambda st: len([s for s in SUBS if s[3] == st])
        return [dict(out_landlords=len(SUBS), out_agents=9, out_tenants=140, out_trialing=c("trialing"), out_active=c("active"), out_past_due=c("past_due"), out_cancelled=c("cancelled"), out_paying=2)]
    if name == "admin_plan_overview": return overview()
    if name == "admin_update_plan":
        p = next(x for x in PLANS if x["code"] == a["p_code"])
        before = {k: p[k] for k in ("name", "max_units", "max_agents", "tenant_portal", "active")}
        p.update(name=a["p_name"], max_units=a["p_max_units"], max_agents=a["p_max_agents"], tenant_portal=a["p_tenant_portal"], active=a["p_active"])
        after = {k: p[k] for k in before}
        log("plan_updated", p["code"], dict(before=before, after=after))
        o = next(r for r in overview() if r["out_code"] == p["code"])
        return [dict(out_over_units=o["out_over_units"], out_over_agents=o["out_over_agents"])]
    if name == "admin_update_plan_price":
        p = next((x for x in PLANS if x["code"] == a["p_code"]), None)
        if not p: return ("err", "plan_unknown")
        if p["code"] == "beta": return ("err", "free_plan_no_price")
        if a["p_price_kobo"] is None or a["p_price_kobo"] < 10000 or a["p_price_kobo"] > 1000000000: return ("err", "plan_price_invalid")
        log("plan_price_set", p["code"], dict(before_kobo=p["price_kobo"], after_kobo=a["p_price_kobo"])); p["price_kobo"] = a["p_price_kobo"]
        return None
    if name == "admin_list_subscribers":
        s = (a.get("p_search") or "").lower()
        rows = [x for x in SUBS if (not a.get("p_status") or x[3] == a["p_status"]) and (not a.get("p_plan") or x[2] == a["p_plan"]) and (not s or s in x[0].lower() or s in (x[1] or ""))]
        out = [dict(out_owner_id=f"00000000-0000-0000-0000-{SUBS.index(x):012d}", out_full_name=x[0], out_phone=x[1], out_plan_code=x[2], out_status=x[3], out_current_period_end=iso(20) if x[3] == "active" else None,
                    out_cancels_at_period_end=x[6], out_paystack_linked=x[3] == "active", out_units=x[4], out_agents=x[5], out_joined=iso(-i), out_total=len(rows)) for i, x in enumerate(rows)]
        o = a.get("p_offset") or 0
        return out[o:o + (a.get("p_limit") or 50)]
    if name == "admin_set_subscription":
        idx = int(a["p_owner"].split("-")[-1]); x = SUBS[idx]
        plan = next((q for q in PLANS if q["code"] == a["p_plan_code"]), None)
        if not plan: return ("err", "plan_unknown")
        if a["p_status"] not in ("trialing", "active", "past_due", "cancelled"): return ("err", "invalid_status")
        if len((a["p_reason"] or "").strip()) < 5: return ("err", "reason_needed")
        if x[3] == "active": return ("err", "paystack_subscription_live")  # the mock treats every active landlord as paying through Paystack
        paused = max(0, x[5] - plan["max_agents"]) if plan["max_agents"] is not None and a["p_status"] != "cancelled" else (x[5] if a["p_status"] == "cancelled" else 0)
        before = dict(plan=x[2], status=x[3], period_end=None)
        SUBS[idx] = (x[0], x[1], a["p_plan_code"], a["p_status"], x[4], x[5] - paused, False)
        log("subscription_set", a["p_owner"], dict(reason=a["p_reason"].strip(), before=before, after=dict(plan=a["p_plan_code"], status=a["p_status"], period_end=a["p_period_end"]), agents_paused=paused))
        return [dict(out_agents_paused=paused)]
    if name == "admin_set_plan_media":
        pl = next((q for q in PLANS if q["code"] == a["p_code"]), None)
        if not pl: return ("err", "plan_unknown")
        if a["p_mb"] is None or a["p_mb"] < 50 or a["p_mb"] > 20000: return ("err", "media_limit_invalid")
        log("plan_media_set", pl["code"], dict(before_mb=pl["media_mb"], after_mb=a["p_mb"])); pl["media_mb"] = a["p_mb"]
        return [dict(out_over=0)]
    if name == "admin_list_templates":
        out = []
        for t in sorted(TEMPLATES, key=lambda t: (t["state"], -t["version"])):
            n, u, m = problems(t["body"])
            out.append(dict(out_state=t["state"], out_version=t["version"], out_title=t["title"], out_status=status_of(t), out_reviewed_at=t["lawyer_reviewed_at"], out_reviewed_by=t["reviewed_by"],
                            out_withdrawn_at=t["withdrawn_at"], out_withdrawn_reason=t["withdrawn_reason"], out_notes=n, out_unknown=u, out_missing=m, out_chars=len(t["body"]), out_updated_at=t["updated_at"]))
        return out
    f = lambda: next((t for t in TEMPLATES if t["state"] == a.get("p_state") and t["version"] == a.get("p_version")), None)
    if name == "admin_get_template": return [f()] if f() else []
    if name == "admin_save_template":
        t = f()
        if status_of(t) != "draft": return ("err", "template_is_final")
        t.update(title=a["p_title"], body=a["p_body"]); log("template_saved", f"{t['state']} v{t['version']}", dict(chars=len(a["p_body"]))); return None
    if name == "admin_publish_template":
        t = f(); n, u, m = problems(t["body"])
        if status_of(t) != "draft": return ("err", "template_is_final")
        if n: return ("err", "template_has_notes")
        if u: return ("err", "template_unknown_details")
        if m: return ("err", "template_missing_details")
        t.update(lawyer_reviewed_at=iso(0), reviewed_by=a["p_reviewed_by"]); log("template_published", f"{t['state']} v{t['version']}", dict(reviewed_by=a["p_reviewed_by"])); return None
    if name == "admin_withdraw_template":
        t = f()
        if status_of(t) != "published": return ("err", "template_not_published")
        t.update(withdrawn_at=iso(0), withdrawn_reason=a["p_reason"]); log("template_withdrawn", f"{t['state']} v{t['version']}", dict(reason=a["p_reason"])); return None
    if name == "admin_new_template_version":
        last = max((t for t in TEMPLATES if t["state"] == a["p_state"]), key=lambda t: t["version"])
        if any(not t["lawyer_reviewed_at"] for t in TEMPLATES if t["state"] == a["p_state"]): return ("err", "draft_exists")
        TEMPLATES.append(tpl(a["p_state"], last["version"] + 1, last["body"], last["title"])); log("template_version_started", f"{a['p_state']} v{last['version'] + 1}", dict(copied_from=last["version"])); return last["version"] + 1
    # --- mirrored admin (migration 0020) ---
    if name == "admin_overview":
        c = lambda st: len([s for s in SUBS if s[3] == st])
        return [dict(out_landlords=len(SUBS), out_agents=9, out_tenants=140, out_properties=len(PROPS), out_units=len(UNITS),
                     out_active_leases=2, out_trialing=c("trialing"), out_active=c("active"), out_past_due=c("past_due"),
                     out_cancelled=c("cancelled"), out_paying=2, out_open_maintenance=1, out_signups_7d=3, out_signups_30d=9,
                     out_rent_collected_30d_kobo=240000000, out_checkouts_30d_kobo=1500000)]
    if name == "admin_get_analytics":
        days = max(1, min(a.get("p_period_days") or 30, 365))
        dates = [(NOW + datetime.timedelta(days=-(days - 1 - i))).date().isoformat() for i in range(days)]
        plans = {}
        for s in SUBS:
            if s[3] in ("trialing", "active", "past_due"): plans[s[2]] = plans.get(s[2], 0) + 1
        return dict(signups=dict(series=[dict(date=d, count=1 if i % 4 == 0 else 0) for i, d in enumerate(dates)]),
                    payments=dict(series=[dict(date=d, kobo=120000000 if i == days - 1 else 0) for i, d in enumerate(dates)]),
                    checkouts=dict(series=[dict(date=d, kobo=750000 if i == days - 1 else 0) for i, d in enumerate(dates)]),
                    plans=[dict(plan=k, landlords=v) for k, v in sorted(plans.items())],
                    top_landlords=[dict(name="Tenant One", rent_kobo=120000000), dict(name="Tenant Two", rent_kobo=60000000)])
    if name == "admin_get_revenue_overview":
        days = max(1, min(a.get("p_period_days") or 30, 365))
        dates = [(NOW + datetime.timedelta(days=-(days - 1 - i))).date().isoformat() for i in range(days)]
        return dict(platform=dict(total_kobo=2250000, today_kobo=750000, week_kobo=750000, month_kobo=1500000,
                                  by_plan=[dict(plan="starter", kobo=1500000), dict(plan="growth", kobo=750000)],
                                  daily=[dict(date=d, kobo=750000 if i == days - 1 else 0) for i, d in enumerate(dates)],
                                  recent=[dict(reference="CHK-1", email="bode@example.com", plan="starter", kobo=750000, created_at=iso(0))]),
                    rent_recorded=dict(total_kobo=180000000, daily=[dict(date=d, kobo=120000000 if i == days - 1 else 0) for i, d in enumerate(dates)]))
    if name == "admin_get_health_center":
        return dict(subscriptions=dict(trialing=58, active=2, past_due=1, trials_ending_48h=0, cancelled_30d=0),
                    billing=dict(pending_stuck_1h=0, successful_24h=1, failed_24h=0, webhook_errors_24h=0),
                    integrity=dict(leases_without_charges=1, charges_unpaid_past_due=1, voided_payments_30d=1),
                    capacity=dict(landlords=62, properties=3, units=4, tenants=3, leases=3, media_files=0, property_media_bytes=0, landlords_over_media=0,
                                  media_vs_plan="all landlords within their plan allowance"),
                    customers=dict(landlords_without_properties=57, landlords_no_payments_30d=60, silent_30d=0),
                    security=dict(admins=len(ADMINS), admins_without_mfa=0))
    if name == "admin_list_records":
        res = a.get("p_resource"); s = (a.get("p_search") or "").lower(); st = a.get("p_status") or ""
        table = {"properties": PROPS, "units": UNITS, "tenants": TENANTS, "leases": LEASES, "charges": CHARGES, "payments": PAYMENTS, "maintenance": REPAIRS}.get(res)
        if table is None: return ("err", "resource_unknown")
        if res in ("properties", "units") and st: return ("err", "invalid_status")
        if res == "tenants" and st and st not in ("portal", "no_portal"): return ("err", "invalid_status")
        if res == "leases" and st and st not in ("active", "ended"): return ("err", "invalid_status")
        if res == "charges" and st and st not in ("paid", "unpaid", "overdue"): return ("err", "invalid_status")
        if res == "payments" and st and st not in ("voided", "recorded"): return ("err", "invalid_status")
        if res == "maintenance" and st and st not in ("open", "in_progress", "done"): return ("err", "invalid_status")
        def keep(r):
            if res == "tenants" and st: return (st == "portal") == bool(r.get("portal"))
            if st: return str(r.get("status", "")) == st
            return True
        rows = [dict(r, created_at=iso(-1)) for r in table if keep(r) and (not s or s in " ".join(str(v) for v in r.values()).lower())]
        rows = [{k: v for k, v in r.items() if k != "portal"} for r in rows]
        o = a.get("p_offset") or 0; lim = a.get("p_limit") or 50
        return [dict(out_total=len(rows), out_row=r) for r in rows[o:o + lim]]
    if name == "admin_list_admins":
        return [dict(out_user_id=x["user_id"], out_email=x["email"], out_created_at=x["created_at"]) for x in ADMINS]
    if name == "admin_grant_admin":
        email = (a.get("p_email") or "").strip().lower()
        if email != "admin@example.com" and email != "newadmin@example.com": return ("err", "admin_unknown")
        if any(x["email"] == email for x in ADMINS): return ("err", "admin_exists")
        ADMINS.append(dict(user_id="33333333-3333-3333-3333-333333333333", email=email, created_at=iso(0)))
        log("admin_granted", email, dict(email=email)); return None
    if name == "admin_remove_admin":
        if len(ADMINS) <= 1: return ("err", "admin_last_admin")
        ADMINS[:] = [x for x in ADMINS if x["user_id"] != a.get("p_user_id")]
        log("admin_removed", a.get("p_user_id") or "", dict()); return None
    if name == "admin_list_feedback":
        return [dict(out_id=f["id"], out_name=f["name"], out_email=f["email"], out_category=f["category"], out_severity=f["severity"],
                     out_message=f["message"], out_status=f["status"], out_response=f["response"], out_created_at=iso(-2)) for f in FEEDBACK]
    if name == "admin_update_feedback":
        f = next((x for x in FEEDBACK if x["id"] == a.get("p_id")), None)
        if not f: return ("err", "feedback_unknown")
        if a.get("p_status") not in ("open", "in_progress", "resolved", "closed"): return ("err", "invalid_status")
        f.update(status=a["p_status"], response=a.get("p_response")); log("feedback_updated", f["id"], dict(status=a["p_status"])); return None
    return None

def handle(route, request):
    url = urllib.parse.urlparse(request.url); q = urllib.parse.parse_qs(url.query)
    hdr = {"access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*", "access-control-expose-headers": "content-range"}
    if request.method == "OPTIONS": return route.fulfill(status=204, headers=hdr)
    p = url.path
    if p.startswith("/auth/v1/"): return route.fulfill(status=200, headers=hdr, content_type="application/json", body=json.dumps({"id": UID, "email": "admin@example.com", "aud": "authenticated"}))
    if p.startswith("/rest/v1/rpc/"):
        body = request.post_data_json or {}
        res = rpc(p.split("/")[-1], body)
        if isinstance(res, tuple): return route.fulfill(status=400, headers=hdr, content_type="application/json", body=json.dumps({"code": "P0001", "message": res[1]}))
        return route.fulfill(status=200, headers=hdr, content_type="application/json", body=json.dumps(res))
    if p == "/rest/v1/plans":
        rows = [dict(code=q["code"], media_mb=q["media_mb"]) for q in PLANS]
        return route.fulfill(status=200, headers={**hdr, "content-range": f"0-{len(rows) - 1}/{len(rows)}"}, content_type="application/json", body=json.dumps(rows))
    if p == "/rest/v1/admin_actions":
        rows = list(ACTIONS)
        for raw in q.get("action", []):
            if raw.startswith("eq."): rows = [r for r in rows if r["action"] == raw[3:]]
        for raw in q.get("created_at", []):
            if raw.startswith("gte."): rows = [r for r in rows if r["created_at"] >= raw[4:]]
            if raw.startswith("lt."): rows = [r for r in rows if r["created_at"] < raw[3:]]
        off = int(q.get("offset", ["0"])[0]); lim = int(q.get("limit", ["200"])[0])
        rows = rows[off:off + lim]
        return route.fulfill(status=200, headers={**hdr, "content-range": f"{off}-{off + max(len(rows) - 1, 0)}/{len(ACTIONS)}"}, content_type="application/json", body=json.dumps(rows))
    if p == "/rest/v1/waitlist":
        rows = [dict(id="w1", name="Old Signup", phone="+2348000000001", email="old@example.com", role="landlord", created_at=iso(-90), contacted_at=None)]
        return route.fulfill(status=200, headers={**hdr, "content-range": "0-0/1"}, content_type="application/json", body=json.dumps(rows))
    if p == "/storage/v1/bucket":
        return route.fulfill(status=200, headers=hdr, content_type="application/json", body=json.dumps([dict(id="property-media", name="property-media")]))
    if p.startswith("/functions/v1/"):
        return route.fulfill(status=401, headers=hdr, content_type="application/json", body=json.dumps({"error": "invalid_signature"}))
    route.fulfill(status=404, headers=hdr, body="")

def jwt():
    b = lambda o: base64.urlsafe_b64encode(json.dumps(o).encode()).rstrip(b"=").decode()
    return f"{b({'alg': 'HS256', 'typ': 'JWT'})}.{b({'sub': UID, 'role': 'authenticated', 'aal': 'aal2', 'amr': [{'method': 'totp', 'timestamp': 1}], 'exp': 4102444800})}.sig"
SESSION = {"access_token": jwt(), "refresh_token": "r", "token_type": "bearer", "expires_in": 3600, "expires_at": 4102444800,
           "user": {"id": UID, "aud": "authenticated", "role": "authenticated", "email": "admin@example.com", "app_metadata": {}, "user_metadata": {}, "created_at": "2026-01-01T00:00:00Z"}}

FAILS = []
def check(cond, label):
    print(("ok   " if cond else "FAIL ") + label)
    if not cond: FAILS.append(label)

def run(pw, width):
    b = pw.chromium.launch()
    ctx = b.new_context(viewport={"width": width, "height": 860 if width > 600 else 844})
    ctx.add_init_script("sessionStorage.setItem('ol-admin-auth', %s);" % json.dumps(json.dumps(SESSION)))
    ctx.route("https://mock.supabase.co/**", handle)
    pg = ctx.new_page(); errs = []
    pg.on("pageerror", lambda e: errs.append(str(e)[:200]))
    pg.on("dialog", lambda d: d.accept())
    shot = lambda n: pg.screenshot(path=f"{SHOTS}/{PREFIX}_{n}_{width}.png", full_page=True)
    # The new console navigates by sidebar buttons and deep links (/admin/<slug>);
    # drive it by URL so the same helper works at desktop and mobile widths.
    nav = lambda slug: (pg.goto(f"http://127.0.0.1:4175/admin/{slug}", wait_until="networkidle"), pg.wait_for_timeout(700))
    w = f"@{width} "
    def no_overflow(where): check(pg.evaluate("document.documentElement.scrollWidth <= window.innerWidth + 1"), w + f"{where}: the page never scrolls sideways")

    pg.goto("http://127.0.0.1:4175/admin", wait_until="networkidle"); pg.wait_for_timeout(800)
    check("Today at a glance" in pg.inner_text("body"), w + "an admin with two-step sign-in lands on Overview")
    check(pg.locator(".ol-akpi").count() == 9, w + "overview: nine KPI tiles")
    check("62" in pg.locator(".ol-kpi-grid").inner_text() and "Adaeze Court" not in pg.locator(".ol-kpi-grid").inner_text(), w + "overview: landlord count from the platform")
    shot("overview"); no_overflow("overview")

    # --- sidebar navigation + command palette (desktop widths; the sidebar is a drawer on mobile)
    if width > 600:
        pg.locator(".ol-nav button", has_text="Revenue").click(); pg.wait_for_timeout(700)
        check("/admin/revenue" in pg.url and "Plan payments" in pg.inner_text("body"), w + "sidebar: clicking Revenue opens it and updates the address")
        pg.keyboard.press("Control+k"); pg.wait_for_timeout(400)
        check(pg.get_by_placeholder("Jump to a section…").is_visible(), w + "palette: Ctrl+K opens it")
        pg.keyboard.type("health"); pg.wait_for_timeout(300)
        pg.keyboard.press("Enter"); pg.wait_for_timeout(700)
        check("/admin/health-center" in pg.url and "Health center" in pg.inner_text("body"), w + "palette: typing health and pressing Enter opens Health center")
        nav("overview")

    # --- analytics
    nav("analytics")
    check("Sign-ups" in pg.inner_text("body") and "Rent recorded" in pg.inner_text("body") and "Top landlords by rent collected" in pg.inner_text("body"), w + "analytics: sign-ups, rent recorded and top landlords render")
    check("Tenant One" in pg.inner_text("body"), w + "analytics: the top landlord is named")
    shot("analytics"); no_overflow("analytics")

    # --- revenue: platform money and rent money are never mixed
    nav("revenue")
    check("Plan payments" in pg.inner_text("body") and "Rent landlords recorded" in pg.inner_text("body"), w + "revenue: plan payments and rent recorded are separate sections")
    check("₦22,500" in pg.inner_text("body") and "₦1,800,000" in pg.inner_text("body"), w + "revenue: platform total and rent total are shown separately")
    check("CHK-1" in pg.inner_text("body") and "bode@example.com" in pg.inner_text("body"), w + "revenue: a recent plan payment is listed")
    shot("revenue"); no_overflow("revenue")

    # --- health center
    nav("health-center")
    check("Health center" in pg.inner_text("body") and "Leases with no charges" in pg.inner_text("body"), w + "health: the data-checks panel names leases with no charges")
    check("1 landlord past due" in pg.inner_text("body"), w + "health: the attention banner flags the past-due landlord")
    check("1 payment voided in 30 days" in pg.inner_text("body"), w + "health: the attention banner flags the voided payment")
    shot("health"); no_overflow("health")

    # --- monitoring
    nav("monitoring")
    pg.wait_for_timeout(1500)
    check("All up" in pg.inner_text("body") or "Every service answered" in pg.inner_text("body"), w + "monitoring: every probe answers in the mock")
    check("Paystack checkout" in pg.inner_text("body") and "Paystack webhook" in pg.inner_text("body"), w + "monitoring: the three Paystack functions are probed")
    shot("monitoring"); no_overflow("monitoring")

    # --- landlords
    nav("landlords")
    check(pg.locator("tbody tr").count() == 50, w + "landlords: first page has 50 rows")
    check("1–50 of 62" in pg.locator(".adm-pager").inner_text(), w + "landlords: pager says 1–50 of 62")
    pg.get_by_role("button", name="Next").click(); pg.wait_for_timeout(500)
    check(pg.locator("tbody tr").count() == 12, w + "landlords: second page has the rest")
    pg.get_by_role("button", name="Previous").click(); pg.wait_for_timeout(400)
    pg.get_by_label("Search landlords").fill("adaeze"); pg.get_by_role("button", name="Search", exact=True).click(); pg.wait_for_timeout(500)
    check(pg.locator("tbody tr").count() == 1 and "Adaeze" in pg.locator("tbody").inner_text(), w + "landlords: search by name")
    pg.get_by_label("Search landlords").fill(""); pg.get_by_role("button", name="Search", exact=True).click()
    pg.get_by_label("Filter by status").select_option("past_due"); pg.wait_for_timeout(500)
    check(pg.locator("tbody tr").count() == 1 and "payment due" in pg.locator("tbody").inner_text().lower() and "over" in pg.locator("tbody").inner_text().lower(), w + "landlords: past-due filter shows the Over tag (14 units on a 10-unit plan)")
    pg.get_by_label("Filter by status").select_option("")
    check(pg.get_by_label("Search landlords").input_value() == "", w + "landlords: search box cleared")
    pg.wait_for_timeout(400); shot("landlords"); no_overflow("landlords")

    # --- changing one landlord's plan by hand
    pg.get_by_label("Search landlords").fill("bode"); pg.get_by_role("button", name="Search", exact=True).click(); pg.wait_for_timeout(500)
    check(pg.get_by_role("button", name="Change plan").count() == 0 and "Paying through Paystack" in pg.locator("tbody").inner_text(), w + "override: a landlord paying through Paystack has no Change plan button")
    pg.get_by_label("Search landlords").fill("chinedu"); pg.get_by_role("button", name="Search", exact=True).click(); pg.wait_for_timeout(500)
    pg.get_by_role("button", name="Change plan").click(); pg.wait_for_timeout(300)
    form = pg.locator("form.adm-card", has_text="Change plan: Chinedu Okeke")
    check(form.is_visible() and form.get_by_label("Plan").input_value() == "starter" and form.get_by_label("Status").input_value() == "past_due", w + "override: the form opens with the landlord's current plan and status")
    shot("override_form")
    form.get_by_label("Status").select_option("active"); form.get_by_label(re.compile("^Reason")).fill("abc")
    form.get_by_role("button", name="Save change").click(); pg.wait_for_timeout(300)
    check("at least 5 characters" in form.inner_text() and "Saved for" not in pg.inner_text("body"), w + "override: a short reason is refused with a plain message and nothing is sent")
    form.get_by_label(re.compile("^Reason")).fill("Paid by bank transfer"); form.get_by_label(re.compile("^Ends on")).fill("2027-03-31")
    form.get_by_role("button", name="Save change").click(); pg.wait_for_timeout(700)
    check("Saved for Chinedu Okeke" in pg.inner_text("body") and "1 agent was paused" in pg.inner_text("body"), w + "override: saving says it worked and how many agents were paused")
    check(pg.locator("form.adm-card", has_text="Change plan:").count() == 0, w + "override: the form closes after saving")
    check("active" in pg.locator("tbody").inner_text().lower() and "payment due" not in pg.locator("tbody").inner_text().lower(), w + "override: the list shows the new status")
    shot("override"); no_overflow("override")
    pg.get_by_label("Search landlords").fill(""); pg.get_by_role("button", name="Search", exact=True).click(); pg.wait_for_timeout(400)

    # --- plans
    nav("plans")
    check(pg.locator(".adm-card").count() == 4, w + "plans: four plan cards")
    card = pg.locator(".adm-card", has_text="Starter").first
    check("on sale" in card.inner_text().lower() and "not on sale" not in card.inner_text().lower(), w + "plans: a paid plan that is active is on sale")
    check("on sale" in pg.locator(".adm-card", has_text="Growth").first.inner_text().lower() and "not on sale" not in pg.locator(".adm-card", has_text="Growth").first.inner_text().lower(), w + "plans: no Paystack code is needed for a plan to be on sale")
    check(card.get_by_role("button", name="Save changes").is_disabled(), w + "plans: nothing to save until something changes")
    units = card.get_by_label("Units allowed"); units.fill("abc")
    card.get_by_role("button", name="Save changes").click(); pg.wait_for_timeout(300)
    check("whole number" in card.inner_text(), w + "plans: junk in a limit gets a plain message and nothing is sent")
    units.fill("5"); card.get_by_role("button", name="Save changes").click(); pg.wait_for_timeout(600)
    check("Saved." in card.inner_text() and "above the unit limit" in card.inner_text(), w + "plans: lowering a limit saves and reports who is over it")
    check("nobody has been cut off" in card.inner_text().lower() or "Nobody has been cut off" in card.inner_text(), w + "plans: says nobody was cut off")
    g = pg.locator(".adm-card", has_text="Growth").first
    g.get_by_label("Price a month (₦)").fill("abc"); g.get_by_role("button", name="Update price").click(); pg.wait_for_timeout(300)
    check("from ₦100 to ₦10,000,000" in g.inner_text(), w + "plans: junk in the price gets a plain message and nothing is sent")
    g.get_by_label("Price a month (₦)").fill("10000"); g.get_by_role("button", name="Update price").click(); pg.wait_for_timeout(700)
    g = pg.locator(".adm-card", has_text="Growth").first
    check("Price saved." in g.inner_text() and "₦10,000 a month" in g.inner_text(), w + "plans: a new price is saved and shown")
    check(pg.locator(".adm-card", has_text="Free beta").get_by_label("Price a month (₦)").count() == 0, w + "plans: the free plan has no price box")
    fb = pg.locator(".adm-card", has_text="Free beta").first
    check(fb.get_by_label(re.compile("^Photo and video space")).input_value() == "250", w + "plans: the photo space starts at 250 MB")
    fb.get_by_label(re.compile("^Photo and video space")).fill("49"); fb.get_by_role("button", name="Save changes").click(); pg.wait_for_timeout(300)
    check("from 50 to 20000" in fb.inner_text(), w + "plans: a photo space under 50 MB gets a plain message and nothing is sent")
    fb.get_by_label(re.compile("^Photo and video space")).fill("300"); fb.get_by_role("button", name="Save changes").click(); pg.wait_for_timeout(700)
    fb = pg.locator(".adm-card", has_text="Free beta").first
    check("Saved." in fb.inner_text() and "300 MB of photos and videos" in fb.inner_text(), w + "plans: the new photo space is saved and shown")
    shot("plans"); no_overflow("plans")

    # --- agreements
    nav("agreements")
    check("2 of 9 states have an agreement in use" in pg.locator(".adm-note").first.inner_text(), w + "agreements: a count of states in use (Lagos and Anambra)")
    rows = pg.locator("tbody tr")
    check(rows.count() == 9, w + "agreements: one row per state")
    check("Ready to publish" in pg.locator("tr", has_text="Kogi").inner_text(), w + "agreements: a clean draft says ready to publish")
    check("1 reviewer note left" in pg.locator("tr", has_text="Enugu").inner_text(), w + "agreements: a noted draft says what is left")
    check("Withdrawn: start a new version" in pg.locator("tr", has_text="Ebonyi").inner_text(), w + "agreements: a withdrawn one says what to do")
    pg.get_by_label("Filter states").select_option("ready"); pg.wait_for_timeout(200)
    check(pg.locator("tbody tr").count() == 2, w + "agreements: filter to ready to publish (Kogi and the Anambra v2 draft)")
    pg.get_by_label("Filter states").select_option("all")
    shot("agreements"); no_overflow("agreements")

    # a draft with a note can never be published
    pg.locator("tr", has_text="Enugu").get_by_role("button", name="Open").click(); pg.wait_for_timeout(500)
    check("reviewer note" in pg.locator(".adm-checks").inner_text(), w + "editor: the note shows as a problem while typing")
    pg.get_by_label("Name of the reviewing lawyer").fill("Barr. Ada Obi"); pg.get_by_label(re.compile("A lawyer has reviewed")).check()
    check(pg.get_by_role("button", name="Publish for Enugu").is_disabled(), w + "editor: Publish stays off while a note is left, even with name and tick")
    body = pg.get_by_label("Agreement text")
    body.fill(GOOD)
    check("No reviewer notes left" in pg.locator(".adm-checks").inner_text(), w + "editor: clearing the note turns the check green")
    check(pg.get_by_role("button", name="Publish for Enugu").is_disabled(), w + "editor: still off until the draft is saved")
    pg.get_by_role("button", name="Save draft").click(); pg.wait_for_timeout(600)
    check("Draft saved." in pg.locator(".msg").last.inner_text(), w + "editor: save draft")
    body.fill(GOOD + "\n\n{{tenant_nickname}}")
    check("Unknown details: tenant_nickname" in pg.locator(".adm-checks").inner_text(), w + "editor: an unknown detail is named")
    body.fill(GOOD)
    pg.get_by_role("button", name="Preview with sample details").click(); pg.wait_for_timeout(200)
    pv = pg.locator(".adm-preview").inner_text()
    check("Sample Landlord" in pv and "{{" not in pv and "missing" not in pv, w + "editor: preview fills sample details and nothing is left unfilled")
    shot("editor"); no_overflow("editor")
    check(pg.get_by_label(re.compile("A lawyer has reviewed")).is_checked() is False, w + "editor: the tick is cleared after saving, so it always refers to the saved text")
    check(pg.get_by_role("button", name="Publish for Enugu").is_disabled(), w + "editor: so Publish is off until it is ticked again")
    pg.get_by_label(re.compile("A lawyer has reviewed")).check()
    check(pg.get_by_role("button", name="Publish for Enugu").is_enabled(), w + "editor: with a clean saved draft, a name and the tick, Publish is on")
    pg.get_by_role("button", name="Publish for Enugu").click(); pg.wait_for_timeout(700)
    check("Published." in pg.locator(".msg").last.inner_text(), w + "editor: published")
    check(pg.get_by_label("Agreement text").is_disabled() and "This text is final" in pg.inner_text("body"), w + "editor: a published template is read-only and says it is final")
    check("Barr. Ada Obi" in pg.inner_text("body"), w + "editor: the reviewer is on record")
    # withdraw
    pg.get_by_label("Reason").fill("bad"); check(pg.get_by_role("button", name="Withdraw this version").is_disabled(), w + "editor: a withdrawal needs a real reason")
    pg.get_by_label("Reason").fill("Clause 7 is wrong for Enugu"); pg.get_by_role("button", name="Withdraw this version").click(); pg.wait_for_timeout(700)
    check("Withdrawn." in pg.locator(".msg").last.inner_text(), w + "editor: withdrawn")
    pg.get_by_role("button", name="Start version 2").click(); pg.wait_for_timeout(700)
    check("New draft version started." in pg.locator(".msg").last.inner_text() and not pg.get_by_label("Agreement text").is_disabled(), w + "editor: a new version starts as an editable draft")
    check(pg.get_by_role("button", name=re.compile("Start version")).count() == 0, w + "editor: no second new version while a draft is open")
    pg.get_by_role("button", name="← All states").click(); pg.wait_for_timeout(400)
    check("v2" in pg.locator("tr", has_text="Enugu").inner_text(), w + "agreements: the list now shows version 2")

    # --- activity
    nav("activity")
    txt = pg.inner_text("tbody")
    check("Template published" in txt and "Template withdrawn" in txt and "Plan changed" in txt, w + "activity: the changes just made are logged")
    check("unit limit: 10 → 5" in txt, w + "activity: a plan change says what it changed")
    check("Landlord's plan changed" in txt and "status: Payment due → Active" in txt and "1 agent paused" in txt and "reason: Paid by bank transfer" in txt, w + "activity: a hand-made plan change says who, what, how many agents and why")
    check("Photo space changed" in txt and "250 MB → 300 MB" in txt, w + "activity: a photo space change says from and to")
    check("Price changed" in txt and "₦15,000 → ₦10,000" in txt, w + "activity: a price change says from and to")
    check("Reviewed by Barr. Ada Obi" in txt, w + "activity: a publication names the reviewer")
    shot("activity"); no_overflow("activity")

    # --- properties: every column the screen promises is filled
    nav("properties")
    check("Adaeze Court" in pg.inner_text("body"), w + "properties: property rows render")
    check("Adaeze Okafor" in pg.inner_text("body"), w + "properties: the landlord column is filled, not blank")
    pg.get_by_role("tab", name="Units", exact=True).click(); pg.wait_for_timeout(500)
    check("Flat 1" in pg.inner_text("body") and "Adaeze Court" in pg.inner_text("body") and "Adaeze Okafor" in pg.inner_text("body"), w + "properties: unit rows render with property and landlord")
    pg.get_by_role("tab", name="Leases", exact=True).click(); pg.wait_for_timeout(500)
    check("Tenant One" in pg.inner_text("body") and "annual" in pg.inner_text("body").lower(), w + "properties: the leases tab shows tenant and rent cycle")
    pg.get_by_role("tab", name="Payments", exact=True).click(); pg.wait_for_timeout(500)
    check("₦1,200,000" in pg.inner_text("body") and "Tenant One" not in pg.locator("tbody").inner_text(), w + "properties: payments show landlord-level amounts only, no tenant names")
    shot("properties"); no_overflow("properties")

    # --- tenants
    nav("tenants")
    check("Tenant One" in pg.inner_text("body") and "Adaeze Court" in pg.inner_text("body") and "Flat 1" in pg.inner_text("body"), w + "tenants: name, property and unit columns are filled")
    check("active" in pg.locator("tbody").inner_text().lower(), w + "tenants: the lease status column is filled")
    shot("tenants"); no_overflow("tenants")

    # --- maintenance
    nav("maintenance")
    check("Leaking tap" in pg.inner_text("body") and "Adaeze Okafor" in pg.inner_text("body"), w + "maintenance: request and landlord columns are filled")
    pg.get_by_label("Filter by status").select_option("done"); pg.wait_for_timeout(500)
    check("Broken door" in pg.inner_text("body") and "Leaking tap" not in pg.inner_text("body"), w + "maintenance: the status filter works")
    pg.get_by_label("Filter by status").select_option("")
    shot("maintenance"); no_overflow("maintenance")

    # --- feedback: answer with the statuses the database allows
    nav("feedback")
    check("Let me add a caretaker" in pg.inner_text("body"), w + "feedback: the open request is listed")
    pg.get_by_label("Status for feedback from Adaeze Okafor").select_option("in_progress"); pg.wait_for_timeout(700)
    check("Saved." in pg.inner_text("body"), w + "feedback: changing the status to In progress saves")
    shot("feedback"); no_overflow("feedback")

    # --- admins: grant needs a real account, remove needs more than one admin
    nav("admins")
    check("admin@example.com" in pg.inner_text("body") and "You" in pg.inner_text("body"), w + "admins: the current admin is listed")
    pg.get_by_placeholder("person@example.com").fill("nobody@example.com")
    pg.get_by_role("button", name="Grant access").click(); pg.wait_for_timeout(700)
    check("No account exists with that email" in pg.inner_text("body"), w + "admins: granting an unknown email is refused in plain words")
    pg.get_by_placeholder("person@example.com").fill("newadmin@example.com")
    pg.get_by_role("button", name="Grant access").click(); pg.wait_for_timeout(700)
    check("newadmin@example.com" in pg.inner_text("body"), w + "admins: granting a known account adds it to the list")
    shot("admins"); no_overflow("admins")

    # --- profile + settings
    nav("profile")
    check("admin@example.com" in pg.inner_text("body") and "Admin" in pg.inner_text("body"), w + "profile: email and role are shown")
    nav("settings")
    check("Start page" in pg.inner_text("body") and "Appearance" in pg.inner_text("body") and "Password" in pg.inner_text("body"), w + "settings: start page, appearance and password sections render")
    check("Connection" in pg.inner_text("body"), w + "settings: the connection check section renders")
    shot("settings"); no_overflow("settings")

    # --- waitlist
    nav("waitlist")
    check("Old Signup" in pg.inner_text("tbody"), w + "waitlist: the old list still works")
    no_overflow("waitlist")

    check(errs == [], w + "no script errors" + (f" {errs[:2]}" if errs else ""))
    ctx.close(); b.close()

if __name__ == "__main__":
    srv = subprocess.Popen(["npx", "vite", "preview", "--outDir", OUT, "--port", "4175", "--host", "127.0.0.1"], cwd=PROJ, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, preexec_fn=os.setsid)
    try:
        for _ in range(60):
            try: urllib.request.urlopen("http://127.0.0.1:4175/"); break
            except Exception: time.sleep(0.3)
        import copy
        with sync_playwright() as pw:
            snapshot = copy.deepcopy((TEMPLATES, PLANS, SUBS))
            for width in (1280, 390):
                TEMPLATES[:], PLANS[:], SUBS[:] = copy.deepcopy(snapshot[0]), copy.deepcopy(snapshot[1]), copy.deepcopy(snapshot[2]); ACTIONS.clear()
                run(pw, width)
    finally:
        os.killpg(os.getpgid(srv.pid), signal.SIGTERM)
    print("\n" + ("ALL ADMIN BROWSER CHECKS PASSED" if not FAILS else f"{len(FAILS)} FAILED: " + "; ".join(FAILS)))
    sys.exit(1 if FAILS else 0)
