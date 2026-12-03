// @paystack/inline-js ships no type definitions. This covers only the part of
// its API the bootcamp payment uses.
declare module "@paystack/inline-js" {
  export interface PaystackTransaction {
    id: number;
    reference: string;
    message: string;
  }

  export interface PaystackOptions {
    /** Paystack public key (pk_test_… or pk_live_…). */
    key: string;
    email: string;
    /** In the currency's lowest unit, so kobo for NGN. */
    amount: number;
    currency?: string;
    /** Unique, case sensitive. Only alphanumerics, "-", "." and "=". */
    reference?: string;
    metadata?: Record<string, unknown>;
    onSuccess?: (transaction: PaystackTransaction) => void;
    onCancel?: () => void;
    onError?: (error: { message: string }) => void;
  }

  export default class PaystackPop {
    newTransaction(options: PaystackOptions): unknown;
  }
}
