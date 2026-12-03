export const TUITION_NAIRA = 70_000;
// Paystack amounts are in kobo. Keep this in sync with TUITION_KOBO in
// scripts/bootcamp-registration/Code.gs, which rejects any other amount.
export const TUITION_KOBO = TUITION_NAIRA * 100;

// The public key is meant for the browser. The secret key lives only in the
// Apps Script project's Script Properties.
export const PAYSTACK_PUBLIC_KEY =
  import.meta.env.VITE_PAYSTACK_PUBLIC_KEY?.trim();

export type CheckoutResult =
  | { status: "success"; reference: string }
  | { status: "cancelled" };

interface CheckoutDetails {
  applicationId: string;
  email: string;
  fullName: string;
  track: string;
}

// Unique per attempt, so an abandoned attempt never blocks a retry. Paystack
// allows only letters, numbers, "-", "." and "=".
function createPaymentReference() {
  const random =
    typeof crypto !== "undefined" && "randomUUID" in crypto
      ? crypto.randomUUID().replaceAll("-", "").slice(0, 16)
      : Math.random().toString(36).slice(2, 18);
  return `MAKA-${Date.now().toString(36)}-${random}`;
}

// Opens Paystack's checkout. The library is imported on demand because it
// touches `document`, which does not exist while the page is prerendered.
export async function openPaystackCheckout(
  details: CheckoutDetails
): Promise<CheckoutResult> {
  if (!PAYSTACK_PUBLIC_KEY) throw new Error("Paystack is not configured");

  const { default: PaystackPop } = await import("@paystack/inline-js");

  return new Promise((resolve, reject) => {
    new PaystackPop().newTransaction({
      key: PAYSTACK_PUBLIC_KEY,
      email: details.email,
      amount: TUITION_KOBO,
      currency: "NGN",
      reference: createPaymentReference(),
      // Paystack returns the metadata when the payment is verified, which is
      // how the server ties a payment back to one application.
      metadata: {
        applicationId: details.applicationId,
        custom_fields: [
          {
            display_name: "Full name",
            variable_name: "full_name",
            value: details.fullName,
          },
          {
            display_name: "Track",
            variable_name: "track",
            value: details.track,
          },
        ],
      },
      onSuccess: (transaction) =>
        resolve({ status: "success", reference: transaction.reference }),
      onCancel: () => resolve({ status: "cancelled" }),
      onError: (error) => reject(new Error(error.message)),
    });
  });
}
