import { readFile } from "node:fs/promises";
import { join } from "node:path";
import type { Metadata } from "next";

export const metadata: Metadata = { title: "Privacy policy · Talent Scout" };

// Keep the published page and the source reviewed for the store identical.
function policyText(text: string) {
  return text.split(/(\[[^\]]+\]\((?:https:\/\/|mailto:)[^)]+\))/g).map((part, index) => {
    const link = /^\[([^\]]+)\]\(((?:https:\/\/|mailto:)[^)]+)\)$/.exec(part);
    return link ? <a className="underline" key={index} href={link[2]}>{link[1]}</a> : part;
  });
}

export default async function PrivacyPage() {
  const policy = await readFile(join(process.cwd(), "PRIVACY_POLICY.md"), "utf8");
  return (
    <main className="mx-auto max-w-3xl px-6 py-12 leading-relaxed">
      {policy.trim().split(/\r?\n\s*\r?\n/).map((block, index) => {
        if (block.startsWith("# ")) return <h1 className="font-editorial text-4xl" key={index}>{block.slice(2)}</h1>;
        if (block.startsWith("## ")) return <h2 className="mt-8 text-2xl" key={index}>{block.slice(3)}</h2>;
        return <p className="mt-4" key={index}>{policyText(block)}</p>;
      })}
    </main>
  );
}

