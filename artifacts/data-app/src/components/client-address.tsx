/**
 * The client's address as printed on the Quotation, Invoice and CWC.
 *
 * All three used to hard-code the PC Methanol address; it now comes from the
 * master contract's Client Address field. DEFAULT_CLIENT_ADDRESS is exactly
 * what they printed before, and is used whenever the contract has nothing
 * filled in — so an existing contract's documents are unchanged until
 * someone edits the field.
 */
export const DEFAULT_CLIENT_ADDRESS = [
  "Kawasan Perindustrian Rancha-Rancha,",
  "P.O. Box 80079,",
  "87010, Federal Territory Labuan",
].join("\n");

/** Address lines to print — the contract's, or the default if it has none. */
export function clientAddressLines(
  clientAddress: string | null | undefined,
): string[] {
  const source = clientAddress?.trim() ? clientAddress : DEFAULT_CLIENT_ADDRESS;
  return source.split("\n").map((l) => l.trim()).filter(Boolean);
}

/** One <p> per address line, matching the surrounding document's type. */
export function ClientAddress({
  clientAddress,
}: {
  clientAddress?: string | null;
}) {
  return (
    <>
      {clientAddressLines(clientAddress).map((line, i) => (
        <p key={i}>{line}</p>
      ))}
    </>
  );
}
