import contractorStamp from "@/assets/contractor-stamp.png";
import { SIGNATORY_SIGNATURE } from "@/lib/document-signatory";

/**
 * The signatory's signature with the company stamp struck over it, the way
 * a signed-and-stamped paper document reads.
 *
 * One component rather than the same two <img> tags in four documents: the
 * signature already had to be re-aligned in each of them separately once,
 * and adding the stamp would have repeated that.
 *
 * Both PNGs already have transparent backgrounds, so the marks sit over the
 * page without punching a box out of it. `mix-blend-multiply` is on top of
 * that: it makes the ink behave like ink, darkening whatever it crosses
 * rather than hiding it — so the stamp and the signature both stay readable
 * where they overlap each other, and so does any wording they land on.
 *
 * Nothing here occupies layout space: the caller positions the mark
 * absolutely and it is expected to overhang the text around it, the way a
 * stamp pressed onto a printed form does. Pass the placement classes
 * (absolute, edge, translate) as `className`.
 */
export function SignatureMark({ className }: { className?: string }) {
  return (
    <span className={`relative z-10 inline-block ${className ?? ""}`}>
      <img
        src={SIGNATORY_SIGNATURE}
        alt="Signature"
        className="block h-14 object-contain mix-blend-multiply"
      />
      <img
        src={contractorStamp}
        alt=""
        aria-hidden="true"
        className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 h-12 object-contain mix-blend-multiply pointer-events-none"
      />
    </span>
  );
}
