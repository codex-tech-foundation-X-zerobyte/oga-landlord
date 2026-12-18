// Where a landlord's rent is paid out, and what we tell them about when. Pure, so it can be checked without a browser.

export interface PayoutAccount {
  owner_id: string; bank_code: string; bank_name: string; account_number: string; account_name: string; subaccount_code: string;
  accept_online: boolean; status: "waiting" | "verified";
}

/** The sentence about timing, shown wherever a landlord is told how online rent reaches them. */
export const PAYOUT_TIMING = "Paystack pays rent into your bank account on the next working day (Monday to Friday, not public holidays). The tenant pays Paystack's fee on top of the rent, so you receive the full rent amount.";

/** Paystack's Nigerian fee on a charge total: 1.5% + ₦100, the ₦100 waived under ₦2,500, capped at ₦2,000. Mirrors app.paystack_fee_kobo. */
export function paystackFeeKobo(totalKobo: number): number {
  return Math.min(200000, Math.ceil((totalKobo * 15) / 1000) + (totalKobo < 250000 ? 0 : 10000));
}

/** What the tenant is charged for a rent payment: rent + Paystack's fee on top, so the landlord receives the full rent. Mirrors app.rent_total_kobo. */
export function rentTotalKobo(rentKobo: number): number {
  let total = Math.ceil((rentKobo * 1000) / 985);
  if (total >= 250000) {
    total = Math.ceil(((rentKobo + 10000) * 1000) / 985);
    if (paystackFeeKobo(total) >= 200000) total = rentKobo + 200000;
  }
  while (total - paystackFeeKobo(total) < rentKobo) total += 1;
  return total;
}

export const isAccountNumber = (v: string) => /^[0-9]{10}$/.test(v.trim());

/** Everything the landlord reads about their account's state. */
export function payoutStatus(a: Pick<PayoutAccount, "status" | "accept_online"> | null): { headline: string; detail: string; tone: "none" | "wait" | "good" } {
  if (!a) return { headline: "No payout account yet", detail: "Add the bank account where you want rent paid. Tenants can then pay you online.", tone: "none" };
  if (a.status === "waiting") {
    return {
      headline: "Waiting for verification",
      detail: "Before your very first payout, Paystack holds the money until your account has been verified with them. We do this as soon as we can. Tenants can already pay once you switch online payment on; Paystack keeps the money until your account is verified. " + PAYOUT_TIMING,
      tone: "wait",
    };
  }
  return { headline: a.accept_online ? "Tenants can pay you online" : "Verified, online payment is off", detail: PAYOUT_TIMING, tone: "good" };
}

/** "GTBank ····6789" */
export const maskedAccount = (a: Pick<PayoutAccount, "bank_name" | "account_number">) => `${a.bank_name} ····${a.account_number.slice(-4)}`;

/** Whether the "Pay online" amount a tenant typed can be sent: whole kobo, at least 100 naira (or all that is left), at most what is owed. */
export function onlineAmountProblem(amountKobo: number | null, remainingKobo: number): string | null {
  if (amountKobo === null || !Number.isSafeInteger(amountKobo) || amountKobo <= 0) return "Enter the amount you want to pay as a number, for example 50000.";
  if (amountKobo > remainingKobo) return "That is more than what is still owed on this charge.";
  if (amountKobo < Math.min(10000, remainingKobo)) return "The smallest online payment is ₦100.";
  return null;
}
