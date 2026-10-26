import { Fragment, type ReactNode } from "react";

// Render the report formats we request without interpreting HTML or arbitrary
// model-generated URLs. Record links stay inside Contract Management.
function inline(text: string): ReactNode[] {
  return text
    .split(/(\*\*[^*]+\*\*|`[^`]+`|\[[^\]]+\]\([^\s)]+\))/g)
    .map((part, index) => {
      if (part.startsWith("**") && part.endsWith("**"))
        return <strong key={index}>{part.slice(2, -2)}</strong>;
      if (part.startsWith("`") && part.endsWith("`"))
        return (
          <code key={index} className="rounded bg-muted px-1 text-xs">
            {part.slice(1, -1)}
          </code>
        );
      const link = part.match(
        /^\[([^\]]+)\]\((\/contracts\/\d+(?:\?srf=\d+)?)\)$/,
      );
      return link ? (
        <a
          key={index}
          href={link[2]}
          className="text-primary underline underline-offset-2"
        >
          {link[1]}
        </a>
      ) : (
        <Fragment key={index}>{part}</Fragment>
      );
    });
}

const cells = (line: string) =>
  line
    .trim()
    .replace(/^\|/, "")
    .replace(/\|$/, "")
    .split("|")
    .map((cell) => cell.trim());
const divider = (line: string) =>
  line.includes("|") && cells(line).every((cell) => /^:?-{3,}:?$/.test(cell));

export function AssistantReply({ content }: { content: string }) {
  const lines = content.split("\n");
  const blocks: ReactNode[] = [];
  for (let index = 0; index < lines.length; index++) {
    const line = lines[index];
    if (!line.trim()) continue;
    if (
      line.includes("|") &&
      index + 1 < lines.length &&
      divider(lines[index + 1])
    ) {
      const headers = cells(line);
      const rows: string[][] = [];
      index += 2;
      while (
        index < lines.length &&
        lines[index].includes("|") &&
        lines[index].trim()
      )
        rows.push(cells(lines[index++]));
      index--;
      blocks.push(
        <div
          key={index}
          className="overflow-x-auto rounded-md border border-border"
        >
          <table className="w-full text-left text-xs">
            <thead className="bg-muted">
              <tr>
                {headers.map((header, column) => (
                  <th key={column} className="px-3 py-2 font-semibold">
                    {inline(header)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((row, rowIndex) => (
                <tr key={rowIndex} className="border-t border-border">
                  {headers.map((_, column) => (
                    <td key={column} className="px-3 py-2 align-top">
                      {inline(row[column] ?? "")}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>,
      );
    } else if (/^#{1,6}\s/.test(line)) {
      blocks.push(
        <p key={index} className="font-semibold">
          {inline(line.replace(/^#{1,6}\s+/, ""))}
        </p>,
      );
    } else if (/^\s*(?:[-*]|\d+\.)\s/.test(line)) {
      const items: string[] = [];
      while (index < lines.length && /^\s*(?:[-*]|\d+\.)\s/.test(lines[index]))
        items.push(lines[index++].replace(/^\s*(?:[-*]|\d+\.)\s+/, ""));
      index--;
      blocks.push(
        <ul key={index} className="list-disc space-y-1 pl-5">
          {items.map((item, itemIndex) => (
            <li key={itemIndex}>{inline(item)}</li>
          ))}
        </ul>,
      );
    } else {
      const paragraph = [line];
      while (
        index + 1 < lines.length &&
        lines[index + 1].trim() &&
        !/^\s*(?:#{1,6}\s|[-*]\s|\d+\.\s)/.test(lines[index + 1]) &&
        !(lines[index + 1].includes("|") && divider(lines[index + 2] ?? ""))
      )
        paragraph.push(lines[++index]);
      blocks.push(
        <p key={index} className="whitespace-pre-wrap">
          {inline(paragraph.join("\n"))}
        </p>,
      );
    }
  }
  return <div className="space-y-3 break-words">{blocks}</div>;
}
