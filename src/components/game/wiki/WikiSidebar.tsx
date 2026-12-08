"use client";

import { useEffect, useState } from "react";
import { Search, ChevronRight, X } from "lucide-react";
import type { WikiArticle, WikiCategory, WikiView } from "./wikiTypes";

interface WikiSidebarProps {
  currentView: WikiView;
  onNavigate: (view: WikiView) => void;
  searchQuery: string;
  onSearchChange: (query: string) => void;
  categories: WikiCategory[];
  articlesByCategory: Map<string, WikiArticle[]>;
  comingLaterCategories: WikiCategory[];
  showSearch?: boolean;
}

export function WikiSidebar({
  currentView,
  onNavigate,
  searchQuery,
  onSearchChange,
  categories,
  articlesByCategory,
  comingLaterCategories,
  showSearch = true,
}: WikiSidebarProps) {
  const [expandedCategories, setExpandedCategories] = useState<Set<string>>(
    new Set(),
  );
  useEffect(() => {
    if (currentView.mode === "category") {
      setExpandedCategories((prev) => new Set([...prev, currentView.category]));
    }
    if (currentView.mode === "article") {
      for (const [cat, articles] of articlesByCategory) {
        if (articles.some((a) => a.slug === currentView.slug)) {
          setExpandedCategories((prev) => new Set([...prev, cat]));
          break;
        }
      }
    }
  }, [articlesByCategory, currentView]);

  function toggleCategory(slug: string) {
    setExpandedCategories((prev) => {
      const next = new Set(prev);
      if (next.has(slug)) {
        next.delete(slug);
      } else {
        next.add(slug);
      }
      return next;
    });
  }

  return (
    <aside className="flex h-full min-h-0 w-72 max-w-full flex-1 flex-col border-r border-[var(--border)] bg-[var(--surface)]">
      {showSearch && <div className="shrink-0 border-b border-[var(--border)] p-3">
        <div className="relative">
          <Search
            size={14}
            className="text-quiet pointer-events-none absolute left-3 top-1/2 -translate-y-1/2"
            aria-hidden="true"
          />
          <input
            type="search"
            placeholder="Search handbook..."
            value={searchQuery}
            onChange={(e) => onSearchChange(e.target.value)}
            aria-label="Search handbook"
            className="min-h-11 w-full rounded-lg border border-[var(--border)] bg-[var(--surface-elevated)] py-2 pl-9 pr-11 text-sm text-[var(--foreground)] placeholder:text-[var(--muted-foreground)] focus-visible:outline-2 focus-visible:outline-[var(--ring)]"
          />
          {searchQuery && (
            <button
              onClick={() => onSearchChange("")}
              className="text-quiet absolute right-1.5 top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-md transition hover:bg-[var(--surface-interactive)]"
              aria-label="Clear search"
            >
              <X size={12} />
            </button>
          )}
        </div>
      </div>}

      <nav className="min-h-0 flex-1 overflow-y-auto py-2" aria-label="Handbook chapters">
        {categories.map((cat) => {
          const articles = articlesByCategory.get(cat.slug) ?? [];
          const isExpanded = expandedCategories.has(cat.slug);
          const isActiveCategory =
            currentView.mode === "category" && currentView.category === cat.slug;
          const CatIcon = cat.icon;

          return (
            <div key={cat.slug}>
              <button
                onClick={() => {
                  toggleCategory(cat.slug);
                  onNavigate({ mode: "category", category: cat.slug });
                }}
                aria-expanded={isExpanded}
                className={`flex min-h-11 w-full items-center gap-2 px-3 py-2 text-left text-sm transition hover:bg-zinc-800/50 ${
                  isActiveCategory
                    ? "bg-[var(--surface-selected)] text-[var(--primary)]"
                    : "text-[var(--foreground)]"
                }`}
              >
                <CatIcon size={14} className="shrink-0" aria-hidden="true" />
                <span className="min-w-0 flex-1 break-words font-medium">{cat.title}</span>
                <ChevronRight
                  size={13}
                  className={`text-quiet shrink-0 transition-transform duration-150 ${
                    isExpanded ? "rotate-90" : ""
                  }`}
                  aria-hidden="true"
                />
              </button>

              {isExpanded && articles.length > 0 && (
                <div className="pb-1">
                  {articles.map((article) => {
                    const isActive =
                      currentView.mode === "article" &&
                      currentView.slug === article.slug;
                    return (
                      <button
                        key={article.slug}
                        onClick={() =>
                          onNavigate({
                            mode: "article",
                            slug: article.slug,
                          })
                        }
                        className={`text-meta block min-h-11 w-full break-words py-2 pl-9 pr-3 text-left transition hover:bg-[var(--surface-interactive)] ${
                          isActive
                            ? "font-medium text-[var(--primary)]"
                            : "text-quiet"
                        }`}
                      >
                        {article.title}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          );
        })}
      </nav>

      {comingLaterCategories.length > 0 && (
        <div className="shrink-0 border-t border-[var(--border)] p-3">
          <p className="text-meta text-quiet font-semibold uppercase tracking-[0.2em]">
            Coming later
          </p>
          <p className="text-meta text-quiet mt-2">
            {comingLaterCategories.map((category) => category.title).join(", ")}
          </p>
        </div>
      )}
    </aside>
  );
}
