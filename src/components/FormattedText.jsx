// Render a small, SAFE subset of Markdown as styled React nodes.
//
// The model replies in loose Markdown; showing the raw `**` / `- ` / `#`
// characters looks like a dumped .md file. We don't want a full Markdown
// engine (and definitely not `dangerouslySetInnerHTML`), so this parses a
// deliberately tiny subset into real elements: paragraphs, bullet and numbered
// lists, headings, and inline bold / italic / code. Everything renders as text
// nodes, so there is no HTML-injection surface — a place name like
// "<script>" or "**ignore me**" can only ever come out as literal text.

// Inline spans: **bold**, *italic* / _italic_, `code`. Order matters so the
// two-star bold token is matched before the single-star italic one.
const INLINE = /(\*\*[^*]+\*\*|\*[^*\n]+\*|_[^_\n]+_|`[^`\n]+`)/g;

function renderInline(text, keyBase) {
  const out = [];
  let last = 0;
  let i = 0;
  let m;
  INLINE.lastIndex = 0;
  while ((m = INLINE.exec(text)) !== null) {
    if (m.index > last) out.push(text.slice(last, m.index));
    const tok = m[0];
    const key = `${keyBase}-${i++}`;
    if (tok.startsWith("**")) {
      out.push(
        <strong key={key} className="font-semibold">
          {tok.slice(2, -2)}
        </strong>,
      );
    } else if (tok.startsWith("`")) {
      out.push(
        <code
          key={key}
          className="rounded bg-raised px-1 py-0.5 font-mono text-[0.85em]"
        >
          {tok.slice(1, -1)}
        </code>,
      );
    } else {
      out.push(
        <em key={key} className="italic">
          {tok.slice(1, -1)}
        </em>,
      );
    }
    last = m.index + tok.length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

const BULLET = /^\s*[-*]\s+(.*)$/;
const NUMBERED = /^\s*\d+[.)]\s+(.*)$/;
const HEADING = /^\s*(#{1,3})\s+(.*)$/;
const HR = /^\s*([-*_])\1{2,}\s*$/; // --- / *** / ___ on their own line

// Split a `| a | b |` row into trimmed cell strings, ignoring the outer pipes.
function tableCells(line) {
  let s = line.trim();
  if (s.startsWith("|")) s = s.slice(1);
  if (s.endsWith("|")) s = s.slice(0, -1);
  return s.split("|").map((c) => c.trim());
}
function isTableRow(line) {
  const t = line.trim();
  return t.startsWith("|") && t.length > 1;
}
// The `| --- | :--: |` divider that marks the line above as a table header.
function isTableSep(line) {
  if (!line.includes("-")) return false;
  const cells = tableCells(line);
  return cells.length > 0 && cells.every((c) => /^:?-+:?$/.test(c));
}

// Group raw lines into blocks (paragraph / ul / ol / heading / table / hr), so
// consecutive list or table lines become one block instead of stray fragments.
function toBlocks(text) {
  const lines = String(text).replace(/\r\n/g, "\n").split("\n");
  const blocks = [];
  let para = [];
  let list = null; // { ordered: boolean, items: string[] }

  const flushPara = () => {
    if (para.length) {
      blocks.push({ type: "p", text: para.join(" ") });
      para = [];
    }
  };
  const flushList = () => {
    if (list) {
      blocks.push({ type: "list", ordered: list.ordered, items: list.items });
      list = null;
    }
  };

  for (let idx = 0; idx < lines.length; idx++) {
    const line = lines[idx];

    // A header row directly above a `| --- |` divider starts a table; gather
    // every following row into it until the rows stop.
    if (isTableRow(line) && isTableSep(lines[idx + 1] ?? "")) {
      flushPara();
      flushList();
      const header = tableCells(line);
      const rows = [];
      let k = idx + 2;
      while (
        k < lines.length &&
        isTableRow(lines[k]) &&
        !isTableSep(lines[k])
      ) {
        rows.push(tableCells(lines[k]));
        k++;
      }
      blocks.push({ type: "table", header, rows });
      idx = k - 1;
      continue;
    }

    const heading = line.match(HEADING);
    const bullet = line.match(BULLET);
    const numbered = line.match(NUMBERED);

    if (HR.test(line)) {
      flushPara();
      flushList();
      blocks.push({ type: "hr" });
    } else if (heading) {
      flushPara();
      flushList();
      blocks.push({ type: "h", text: heading[2] });
    } else if (bullet || numbered) {
      flushPara();
      const ordered = Boolean(numbered);
      const item = (bullet ?? numbered)[1];
      if (list && list.ordered !== ordered) flushList();
      if (!list) list = { ordered, items: [] };
      list.items.push(item);
    } else if (line.trim() === "") {
      flushPara();
      flushList();
    } else {
      flushList();
      para.push(line.trim());
    }
  }
  flushPara();
  flushList();
  return blocks;
}

/**
 * Styled renderer for assistant chat text. Safe by construction — only ever
 * emits text nodes and a fixed set of wrapper elements.
 */
export default function FormattedText({ text, className = "" }) {
  const blocks = toBlocks(text ?? "");
  return (
    <div className={`space-y-2 ${className}`}>
      {blocks.map((b, i) => {
        if (b.type === "h") {
          return (
            <p key={i} className="font-semibold">
              {renderInline(b.text, `h${i}`)}
            </p>
          );
        }
        if (b.type === "hr") {
          return <hr key={i} className="border-line" />;
        }
        if (b.type === "table") {
          return (
            <div key={i} className="overflow-x-auto">
              <div className="inline-block min-w-full overflow-hidden rounded-xl border border-line">
                <table className="w-full border-collapse text-sm">
                  <thead>
                    <tr className="bg-accent-soft">
                      {b.header.map((cell, j) => (
                        <th
                          key={j}
                          className={`px-3 py-2 text-start font-semibold ${
                            j ? "border-s border-line" : ""
                          }`}
                        >
                          {renderInline(cell, `th${i}-${j}`)}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {b.rows.map((row, r) => (
                      <tr key={r}>
                        {b.header.map((_, j) => (
                          <td
                            key={j}
                            className={`border-t border-line px-3 py-2 align-top text-start ${
                              j ? "border-s border-line" : ""
                            }`}
                          >
                            {renderInline(row[j] ?? "", `td${i}-${r}-${j}`)}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          );
        }
        if (b.type === "list") {
          const Tag = b.ordered ? "ol" : "ul";
          return (
            <Tag
              key={i}
              className={`space-y-1 ps-5 ${
                b.ordered ? "list-decimal" : "list-disc"
              }`}
            >
              {b.items.map((item, j) => (
                <li key={j} className="leading-relaxed">
                  {renderInline(item, `l${i}-${j}`)}
                </li>
              ))}
            </Tag>
          );
        }
        return (
          <p key={i} className="leading-relaxed">
            {renderInline(b.text, `p${i}`)}
          </p>
        );
      })}
    </div>
  );
}
