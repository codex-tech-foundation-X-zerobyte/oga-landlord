-- A DRAFT tenancy agreement for a lawyer to review and adapt, one copy per state. Run it once, by hand, as the project owner.
--
-- Nothing here is shown to anyone. A template is visible in the app only once `lawyer_reviewed_at` is set, and the app
-- refuses to make a document from any template that still contains a [LAWYER ...] note. So the work is:
--   1. A lawyer qualified in the state reviews that state's text, replaces every [LAWYER ...] note with the correct wording
--      (notice periods, deposit rules, governing law, stamping and registration where they apply), and removes anything that
--      does not fit local law.
--   2. In the admin page (Agreements tab) paste the lawyer's final text into the draft, save it, enter the lawyer's name and publish.
--      Publishing is refused while any [LAWYER ...] or [TODO ...] note is left, or a {{detail}} is unknown or missing (see migration 0014).
--   3. A published template can never be edited, even in the SQL editor. A later change to the wording is a NEW version
--      (the admin page's "Start version" button), and a wrong one can be withdrawn.
--
-- Formatting: a line starting with "# " is a heading, a blank line starts a new paragraph. Details in {{double braces}} are
-- filled from the lease. The ones the app knows: agreement_date, landlord_name, landlord_address, tenant_name, tenant_phone,
-- tenant_address, property_name, property_address, unit_label, state, annual_rent, annual_rent_words, payment_frequency,
-- start_date, end_date, caution_amount, caution_amount_words. Any other name stops the document from being made.

insert into public.agreement_templates (state, version, title, body)
select s.name, 1, 'Tenancy Agreement', $body$
This Tenancy Agreement is made on {{agreement_date}} in {{state}} State, Nigeria.

# 1. THE PARTIES

(1) {{landlord_name}} of {{landlord_address}} (the "Landlord"); and

(2) {{tenant_name}} of {{tenant_address}}, telephone {{tenant_phone}} (the "Tenant").

# 2. THE PREMISES

The Landlord lets to the Tenant {{unit_label}} at {{property_name}}, {{property_address}} (the "Premises").

# 3. THE TERM

The tenancy begins on {{start_date}} and ends on {{end_date}}, unless it ends earlier in line with this agreement or the law.

# 4. RENT

The Tenant shall pay rent of {{annual_rent}} ({{annual_rent_words}}) a year, payable {{payment_frequency}}. Payment is made to the account or in the way the Landlord gives in writing, and the Landlord shall give a receipt for every payment.

# 5. CAUTION FEE

The Tenant has paid or shall pay a caution fee of {{caution_amount}} ({{caution_amount_words}}). [LAWYER TO CONFIRM: how and when the caution fee is returned, what may be deducted, and any limit the law of the state places on it.]

# 6. USE OF THE PREMISES

The Tenant shall use the Premises only as a residence, shall not carry on any business there without the Landlord's written consent, and shall not cause nuisance or annoyance to neighbours.

# 7. CARE OF THE PREMISES

The Tenant shall keep the inside of the Premises clean and in good condition, shall tell the Landlord promptly of any damage or fault, and shall pay for damage caused by the Tenant or the Tenant's visitors, apart from fair wear and tear. The Landlord shall keep the structure, roof and shared parts in good repair.

# 8. UTILITIES AND CHARGES

The Tenant shall pay for electricity, water supply and refuse charges used at the Premises unless the Landlord has agreed in writing to pay them. [LAWYER TO CONFIRM: service charge or levy wording, if used in this state.]

# 9. SUBLETTING AND ASSIGNMENT

The Tenant shall not sublet, share or give up possession of any part of the Premises, or assign this agreement, without the Landlord's written consent.

# 10. ENTRY BY THE LANDLORD

The Landlord may enter the Premises to inspect or repair after giving the Tenant reasonable notice, except in an emergency.

# 11. ENDING THE TENANCY

[LAWYER TO CONFIRM: notice the Landlord must give and notice the Tenant must give to end this tenancy or to renew it, how notice is served, and the court procedure for recovering possession under the law of {{state}} State.] The Tenant shall give up the Premises in good condition at the end of the tenancy and return all keys.

# 12. GOVERNING LAW AND DISPUTES

[LAWYER TO CONFIRM: governing law, the court or process for disputes, and any stamping or registration the law of the state requires for this agreement.]

# 13. GENERAL

This agreement is the whole agreement between the parties about the Premises. A change to it is valid only if it is in writing and signed by both parties. Each party confirms that they have read and understood this agreement and have had the chance to take advice before signing it.
$body$
from public.states s
on conflict (state, version) do nothing;
