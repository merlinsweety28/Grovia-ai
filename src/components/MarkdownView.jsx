import { useState } from "react";

/**
 * Lightweight, safe Markdown renderer for Grovia AI responses.
 * Renders headings, bold, inline code, bullet/numbered lists, blockquotes, and tables as React elements (no innerHTML).
 */
function PaginatedMarkdownTable({ headers, rows }) {
  const [visibleCount, setVisibleCount] = useState(5);
  const total = rows.length;
  const shown = Math.min(visibleCount, total);

  return (
    <div className="md-table-wrap">
      <table className="md-table">
        <thead>
          <tr>{headers.map((h, idx) => <th key={idx}>{renderInline(h)}</th>)}</tr>
        </thead>
        <tbody>
          {rows.slice(0, visibleCount).map((r, rIdx) => (
            <tr key={rIdx}>
              {headers.map((_, cIdx) => <td key={cIdx}>{renderInline(r[cIdx] || "")}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
      {total > 5 && (
        <div className="chat-prod-controls" style={{ display: "flex", alignItems: "center", gap: "10px", marginTop: "8px", padding: "0 4px", fontSize: "12px" }}>
          <span className="muted-sm">Showing {shown} of {total} products</span>
          {shown < total && (
            <button
              type="button"
              className="catalog-btn-sm"
              onClick={() => setVisibleCount((c) => Math.min(c + 5, total))}
            >
              View More
            </button>
          )}
          {visibleCount > 5 && (
            <button
              type="button"
              className="catalog-btn-sm"
              onClick={() => setVisibleCount(5)}
            >
              Show Less
            </button>
          )}
        </div>
      )}
    </div>
  );
}
function renderInline(text) {
  const parts = [];
  const regex = /(\*\*[^*]+\*\*|`[^`]+`|₹[\d,]+(?:\.\d{1,2})?)/g;
  let lastIndex = 0;
  let match;
  let key = 0;

  while ((match = regex.exec(text)) !== null) {
    if (match.index > lastIndex) {
      parts.push(text.slice(lastIndex, match.index));
    }
    const token = match[0];
    if (token.startsWith("**") && token.endsWith("**")) {
      parts.push(<strong key={key++}>{token.slice(2, -2)}</strong>);
    } else if (token.startsWith("`") && token.endsWith("`")) {
      parts.push(<code key={key++} className="md-code">{token.slice(1, -1)}</code>);
    } else if (token.startsWith("₹")) {
      parts.push(<span key={key++} className="md-price">{token}</span>);
    }
    lastIndex = regex.lastIndex;
  }
  if (lastIndex < text.length) {
    parts.push(text.slice(lastIndex));
  }
  return parts;
}

export default function MarkdownView({ content }) {
  if (!content) return null;
  const lines = String(content).replace(/\r\n/g, "\n").split("\n");
  const blocks = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i].trimEnd();

    if (!line.trim()) {
      i++;
      continue;
    }

    // Table
    if (line.trim().startsWith("|") && i + 1 < lines.length && lines[i + 1].includes("---")) {
      const headers = line.split("|").map((c) => c.trim()).filter(Boolean);
      i += 2;
      const rows = [];
      while (i < lines.length && lines[i].trim().startsWith("|")) {
        rows.push(lines[i].split("|").map((c) => c.trim()).filter(Boolean));
        i++;
      }
      blocks.push(
        <PaginatedMarkdownTable key={`tbl-${i}`} headers={headers} rows={rows} />
      );
      continue;
    }

    // Headings
    const hMatch = line.match(/^(#{1,4})\s+(.+)$/);
    if (hMatch) {
      const level = hMatch[1].length;
      const Tag = level <= 2 ? "h3" : "h4";
      blocks.push(<Tag key={`h-${i}`} className="md-heading">{renderInline(hMatch[2])}</Tag>);
      i++;
      continue;
    }

    // Blockquote
    if (line.trim().startsWith("> ")) {
      blocks.push(<blockquote key={`q-${i}`} className="md-quote">{renderInline(line.trim().slice(2))}</blockquote>);
      i++;
      continue;
    }

    // Bullet list
    if (/^\s*[-*]\s+/.test(line)) {
      const items = [];
      while (i < lines.length && /^\s*[-*]\s+/.test(lines[i])) {
        items.push(lines[i].replace(/^\s*[-*]\s+/, ""));
        i++;
      }
      blocks.push(
        <ul key={`ul-${i}`} className="md-list">
          {items.map((item, idx) => <li key={idx}>{renderInline(item)}</li>)}
        </ul>
      );
      continue;
    }

    // Numbered list
    if (/^\s*\d+\.\s+/.test(line)) {
      const items = [];
      while (i < lines.length && /^\s*\d+\.\s+/.test(lines[i])) {
        items.push(lines[i].replace(/^\s*\d+\.\s+/, ""));
        i++;
      }
      blocks.push(
        <ol key={`ol-${i}`} className="md-list">
          {items.map((item, idx) => <li key={idx}>{renderInline(item)}</li>)}
        </ol>
      );
      continue;
    }

    blocks.push(<p key={`p-${i}`} className="md-para">{renderInline(line)}</p>);
    i++;
  }

  return <div className="md-root">{blocks}</div>;
}
