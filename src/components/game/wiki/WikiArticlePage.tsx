"use client";

import { ChevronRight } from "lucide-react";
import { ARTICLE_BY_SLUG, CATEGORY_BY_SLUG, ARTICLES_BY_CATEGORY } from "@/data/wiki";
import type { WikiView } from "./wikiTypes";

interface WikiArticlePageProps {
  slug: string;
  onNavigate: (view: WikiView) => void;
}

export function WikiArticlePage({ slug, onNavigate }: WikiArticlePageProps) {
  const article = ARTICLE_BY_SLUG.get(slug);
  if (!article) {
    return (
      <div className="text-quiet py-16 text-center text-sm">
        Article not found.
      </div>
    );
  }

  const category = CATEGORY_BY_SLUG.get(article.category);
  const relatedArticles = article.related
    .map((r) => ARTICLE_BY_SLUG.get(r))
    .filter(Boolean);

  return (
    <div className="mx-auto max-w-3xl">
      {/* Breadcrumb */}
      <nav
        className="text-meta text-quiet mb-4 flex flex-wrap items-center gap-x-1.5"
        aria-label="Breadcrumb"
      >
        <button
          onClick={() => onNavigate({ mode: "index" })}
          className="transition hover:text-[var(--foreground)]"
        >
          Handbook
        </button>
        <ChevronRight size={10} aria-hidden="true" />
        {category && (
          <>
            <button
              onClick={() =>
                onNavigate({ mode: "category", category: article.category })
              }
              className="transition hover:text-[var(--foreground)]"
            >
              {category.title}
            </button>
            <ChevronRight size={10} aria-hidden="true" />
          </>
        )}
        <span className="text-[var(--foreground)]" aria-current="page">{article.title}</span>
      </nav>

      {/* Title */}
      <h1 tabIndex={-1} className="mb-1 text-xl font-bold text-[var(--foreground)]">{article.title}</h1>
      <p className="text-quiet mb-6 text-sm leading-relaxed">{article.summary}</p>

      {/* Content */}
      <div className="wiki-article-content">{article.content}</div>

      {/* Related articles */}
      {relatedArticles.length > 0 && (
        <div className="mt-8 border-t border-zinc-800 pt-6">
          <h2 className="text-meta text-quiet mb-3 font-semibold uppercase tracking-wider">
            Related Articles
          </h2>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {relatedArticles.map((related) => {
              if (!related) return null;
              const relCat = CATEGORY_BY_SLUG.get(related.category);
              return (
                <button
                  key={related.slug}
                  onClick={() =>
                    onNavigate({ mode: "article", slug: related.slug })
                  }
                  className="rounded-lg border border-zinc-800 bg-zinc-900/50 p-3 text-left transition hover:border-zinc-700 hover:bg-zinc-800/50"
                >
                  <p className="text-sm font-semibold text-[var(--foreground)]">
                    {related.title}
                  </p>
                  {relCat && (
                    <p className="text-meta text-quiet mt-0.5">
                      {relCat.title}
                    </p>
                  )}
                  <p className="text-meta text-quiet mt-1">
                    {related.summary}
                  </p>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Prev/Next within category */}
      <CategoryNavigation
        currentSlug={slug}
        category={article.category}
        onNavigate={onNavigate}
      />
    </div>
  );
}

// ─── Prev/Next nav within a category ─────────────────────────────────────────

function CategoryNavigation({
  currentSlug,
  category,
  onNavigate,
}: {
  currentSlug: string;
  category: string;
  onNavigate: (view: WikiView) => void;
}) {
  const articles = ARTICLES_BY_CATEGORY.get(category) ?? [];
  const currentIndex = articles.findIndex((a) => a.slug === currentSlug);
  if (currentIndex === -1) return null;

  const prev = currentIndex > 0 ? articles[currentIndex - 1] : null;
  const next =
    currentIndex < articles.length - 1 ? articles[currentIndex + 1] : null;

  if (!prev && !next) return null;

  return (
    <div className="mt-6 flex flex-wrap items-center justify-between gap-3 border-t border-[var(--border)] pt-4">
      {prev ? (
        <button
          onClick={() => onNavigate({ mode: "article", slug: prev.slug })}
          className="text-meta text-quiet min-h-11 text-left transition hover:text-[var(--primary)]"
        >
          &larr; {prev.title}
        </button>
      ) : (
        <span />
      )}
      {next ? (
        <button
          onClick={() => onNavigate({ mode: "article", slug: next.slug })}
          className="text-meta text-quiet min-h-11 text-left transition hover:text-[var(--primary)]"
        >
          {next.title} &rarr;
        </button>
      ) : (
        <span />
      )}
    </div>
  );
}
