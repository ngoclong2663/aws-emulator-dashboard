import Link from "next/link";
import Markdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";

import { CodeBlock, TryIt } from "./TryIt";

type THastText = { type: "text"; value: string };
type THastElement = { type: "element"; tagName: string; properties?: { className?: string[] }; children?: (THastElement | THastText)[] };

const textOf = (node: THastElement | THastText | undefined): string =>
  !node ? "" : node.type === "text" ? node.value : (node.children ?? []).map((c) => textOf(c)).join("");

// Prose at most about 75 characters a line (readable); tables use the article's full width.
const COMPONENTS: Components = {
  h2: ({ children }) => <h2 className="mt-7 mb-2 text-xl leading-7 font-bold">{children}</h2>,
  h3: ({ children }) => <h3 className="mt-5 mb-1.5 text-base font-bold">{children}</h3>,
  p: ({ children }) => <p className="my-3 max-w-[65ch] leading-6">{children}</p>,
  ul: ({ children }) => <ul className="my-3 flex max-w-[65ch] list-disc flex-col gap-1.5 pl-6 leading-6">{children}</ul>,
  ol: ({ children }) => <ol className="my-3 flex max-w-[65ch] list-decimal flex-col gap-1.5 pl-6 leading-6">{children}</ol>,
  blockquote: ({ children }) => <blockquote className="my-4 rounded-lg bg-raised px-4 py-1 [&_p]:my-2">{children}</blockquote>,
  a: ({ href = "", children }) =>
    href.startsWith("/") ? (
      <Link href={href} className="text-link hover:text-link-hover hover:underline">
        {children}
      </Link>
    ) : (
      <a href={href} target="_blank" rel="noreferrer" className="text-link hover:text-link-hover hover:underline">
        {children}
      </a>
    ),
  table: ({ children }) => (
    <div className="my-4 overflow-x-auto">
      <table className="w-full border-collapse text-left">{children}</table>
    </div>
  ),
  th: ({ children }) => <th className="border-b border-border px-3 py-2 align-bottom font-bold">{children}</th>,
  td: ({ children }) => <td className="border-b border-rule px-3 py-2 align-top leading-6">{children}</td>,
  code: ({ children }) => <code className="rounded bg-raised px-1 py-px font-mono text-[13px]">{children}</code>,
  pre: ({ node }) => {
    const code = (node as THastElement | undefined)?.children?.[0] as THastElement | undefined;
    const language = code?.properties?.className?.find((c) => c.startsWith("language-"))?.slice("language-".length);
    const text = textOf(code).replace(/\n$/u, "");
    if (language === "tryit") return <TryIt source={text} />;
    return (
      <div className="my-4">
        <CodeBlock code={text} label={language === "bash" ? "Commands" : "Code"} />
      </div>
    );
  },
};

/** A lesson's Markdown (GitHub flavour), rendered on the server. A ```tryit block becomes a Try it box. */
export function LessonMarkdown({ source }: { source: string }) {
  return (
    <Markdown remarkPlugins={[remarkGfm]} components={COMPONENTS}>
      {source}
    </Markdown>
  );
}
