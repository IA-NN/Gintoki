import ReactMarkdown from "react-markdown";

/** Render markdown dari agen. HTML mentah tidak dirender (aman dari XSS). */
export function Markdown({ children }: { children: string }) {
  return (
    <div className="prose-avo">
      <ReactMarkdown>{children}</ReactMarkdown>
    </div>
  );
}
