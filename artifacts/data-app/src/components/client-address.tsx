/**
 * The client's name and address as printed on the Quotation, Invoice and CWC.
 *
 * All three used to hard-code PC Methanol's name and address; both now come
 * from the master contract's own Client and Client Address fields, keyed in
 * on the Edit Contract page. The DEFAULT_ constants are exactly what these
 * documents printed before, and are used whenever the contract has nothing
 * filled in — so an existing contract's documents are unchanged until
 * someone edits the field.
 *
 * Both are reproduced verbatim, never re-cased or reformatted: what someone
 * typed into the contract is what the client sees on the paper.
 */
export const DEFAULT_CLIENT_ADDRESS = [
  "Kawasan Perindustrian Rancha-Rancha,",
  "P.O. Box 80079,",
  "87010, Federal Territory Labuan",
].join("\n");

export const DEFAULT_CLIENT_NAME = "PETRONAS CHEMICALS METHANOL SDN BHD";

/** The client name to print — the contract's, or the default if it has none. */
export function clientNameText(client: string | null | undefined): string {
  return client?.trim() ? client.trim() : DEFAULT_CLIENT_NAME;
}

/** The bold client line that sits above the address block. */
export function ClientName({ client }: { client?: string | null }) {
  return <p className="font-bold">{clientNameText(client)}</p>;
}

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
