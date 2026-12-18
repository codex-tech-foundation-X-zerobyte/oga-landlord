interface Failure { message?: string; code?: string }

const KNOWN: Record<string, string> = {
  unit_limit_reached: "You’ve reached the unit limit on your plan. Upgrade to add more units.",
  agent_limit_reached: "Your plan allows a limited number of active agents. Upgrade or pause one.",
  plan_inactive: "Your subscription isn’t active. Renew to make changes.",
  no_active_plan: "Your subscription isn’t active. Renew to make changes.",
  lease_not_active: "Your tenancy is no longer active, so a new report can’t be sent. Please contact your landlord.",
  too_many_requests: "You already have 10 reports waiting. Please wait until some are done before sending more.",
  already_subscribed: "You already have a subscription. Use Manage billing to change it.",
  plan_unavailable: "That plan isn’t available right now.",
  already_joined: "This tenant has already joined the portal, so no new invite is needed.",
  plan_does_not_allow_portal: "Your plan doesn’t include the tenant portal. Upgrade to invite tenants.",
  cannot_connect: "We couldn’t send that request. Check the ID and try again.",
  rate_limited: "Too many attempts. Please try again later.",
  cooldown: "This request was declined recently. You can ask again in a few weeks.",
  already_pending: "You already have a request with this person.",
  already_connected: "You’re already connected with this person.",
  invalid_invite: "This link or code is no longer valid.",
  invalid_request: "This request is no longer valid.",
  unit_occupied: "This unit has an active tenant, so it can’t be listed.",
  unit_has_active_lease: "This unit already has an active lease. End that lease first.",
  only_landlord_can_list: "Only the landlord can list a unit.",
  payment_exceeds_charge: "That is more than what is still owed on this charge. Check the amount.",
  payment_already_voided: "This payment has already been voided.",
  void_needs_reason: "Please give a reason for voiding this payment.",
  not_allowed: "You don’t have permission to do that.",
  invalid_status: "That change isn’t allowed.",
  too_soon: "You can change your ID once a day.",
  already_generated: "The rent schedule for this lease has already been created.",
  media_limit_reached: "This property already has 60 photos and videos. Remove some to add more.",
  media_video_limit: "This property already has 6 videos. Remove one to add another.",
  media_quota: "The photo and video space on this plan is full. Remove some files, or move to a bigger plan, to add more.",
  media_too_big: "That file is too big. Photos can be up to 5 MB and videos up to 40 MB.",
  claim_already_open: "You already have a payment notice waiting for this charge. Wait for your landlord, or withdraw it first.",
  claim_amount_too_big: "That amount is more than what is still owed on this charge.",
  claim_bad_date: "Choose the date you paid. It can’t be in the future or more than 90 days ago.",
  claim_bad_type: "Please send a photo (JPG, PNG or WebP) or a PDF.",
  claim_too_big: "That file is too big. The limit is 5 MB.",
  claim_limit: "You have sent a lot of payment notices today. Please try again tomorrow.",
  claim_text_too_long: "That text is too long. Please shorten it.",
  proof_upload_missing: "Your receipt didn’t finish uploading. Please try again.",
  claim_not_found: "That payment notice is no longer open.",
  already_paid: "This charge has already been paid.",
  decline_reason_needed: "Please tell the tenant why, in a few words.",
  media_bad_type: "Only photos (JPEG, PNG, WebP) and videos (MP4, MOV, WebM) can be added.",
  media_caption_too_long: "Keep the caption to 140 letters or fewer.",
  media_not_found: "That file could not be found. Refresh and try again.",
  media_upload_missing: "The upload did not finish. Please try again.",
};

/** Turns a database error into a plain message. Never shows raw technical text. */
export function friendlyError(e: Failure | null | undefined): string {
  const msg = e?.message ?? "";
  for (const [key, text] of Object.entries(KNOWN)) if (msg.includes(key)) return text;
  if (e?.code === "42501" || /row-level security|permission denied/i.test(msg)) return "You don’t have permission to do that.";
  if (e?.code === "23505") return "That already exists.";
  if (e?.code === "23503") return "That can’t be removed because other records depend on it.";
  if (e?.code === "23514") return "Please check the values you entered.";
  return "Something went wrong. Please try again.";
}

/** Sign-in and sign-up errors. Deliberately vague where detail would help an attacker. */
export function authError(e: Failure | null | undefined): string {
  const msg = (e?.message ?? "").toLowerCase();
  if (msg.includes("invalid login")) return "Email or password is incorrect.";
  if (msg.includes("not confirmed")) return "Please confirm your email first. Check your inbox for the link.";
  if (msg.includes("signups not allowed") || msg.includes("signup is disabled")) return "Sign-ups are closed right now. Please try again a little later.";
  if (msg.includes("rate limit") || msg.includes("too many")) return "Too many attempts. Please wait a few minutes and try again.";
  if (msg.includes("password")) return "Choose a stronger password: at least 10 characters with letters and numbers.";
  return "Something went wrong. Please try again.";
}
