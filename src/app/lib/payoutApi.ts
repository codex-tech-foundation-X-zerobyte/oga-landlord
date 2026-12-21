import { isPaystackUrl } from "./billing";
import { friendlyError } from "./errors";
import type { PayoutAccount } from "./payout";
import { supabase } from "../supabase";

export interface Bank { name: string; code: string }
export interface AccountResult { bank_name: string; last4: string; account_name: string; status: "waiting" | "verified"; accept_online: boolean }

const PROBLEMS: Record<string, string> = {
  account_not_found: "Paystack could not find that account. Check the bank and the 10-digit number.",
  payment_unavailable: "Paystack is not answering right now. Please try again in a little while.",
  not_allowed: "Only landlords can set a payout account.",
  bad_request: "Please check the bank and account number.",
  password_needed: "Enter your password to save the account.",
  wrong_password: "That password is not right.",
  rate_limited: "Too many tries. Please wait an hour and try again.",
  online_not_available: "Your landlord has not switched online payment on yet.",
  plan_inactive: "Your landlord’s plan has ended, so payments can’t be started right now.",
  already_paid: "This charge has already been paid.",
  claim_amount_too_big: "That amount is not allowed for this charge.",
};

async function call<T>(fn: string, body: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.functions.invoke(fn, { body });
  if (error) {
    // the function answers with one plain word on a refusal; read it from the response when there is one
    let word = "";
    try { word = String(((await (error as { context?: Response }).context?.json?.()) as { error?: string } | undefined)?.error ?? ""); } catch { /* no body */ }
    throw new Error(PROBLEMS[word] ?? "That didn’t work. Please try again.");
  }
  return data as T;
}

export const loadBanks = async (): Promise<Bank[]> => (await call<{ banks: Bank[] }>("paystack-payout-account", { action: "banks" })).banks;
export const resolveAccount = async (bank_code: string, account_number: string): Promise<string> => (await call<{ account_name: string }>("paystack-payout-account", { action: "resolve", bank_code, account_number })).account_name;
export const saveAccount = async (bank_code: string, account_number: string, password: string): Promise<AccountResult> => (await call<{ account: AccountResult }>("paystack-payout-account", { action: "save", bank_code, account_number, password })).account;

export async function loadMyPayoutAccount(): Promise<PayoutAccount | null> {
  const { data, error } = await supabase.from("payout_accounts").select("owner_id, bank_code, bank_name, account_number, account_name, subaccount_code, accept_online, status").limit(1);
  if (error) throw new Error(friendlyError(error));
  return ((data ?? [])[0] as PayoutAccount | undefined) ?? null;
}

export async function setAcceptOnline(on: boolean): Promise<void> {
  const { error } = await supabase.rpc("set_accept_online", { p_on: on });
  if (error) throw new Error(friendlyError(error));
}

export async function tenantCanPayOnline(): Promise<boolean> {
  const { data, error } = await supabase.rpc("tenant_can_pay_online");
  return !error && data === true;
}

/** Starts a Paystack payment for a charge and sends the browser to Paystack's own page. */
export async function startRentPayment(chargeId: string, amountKobo: number): Promise<void> {
  const r = await call<{ url?: unknown }>("paystack-rent-checkout", { charge: chargeId, amount_kobo: amountKobo });
  if (!isPaystackUrl(r.url)) throw new Error("The payment page could not be opened. Please try again.");
  window.location.assign(r.url);
}
