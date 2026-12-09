"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Book, ArrowLeft, Menu, X } from "lucide-react";
import { GameLayout } from "../GameLayout";
import { WikiSidebar } from "./WikiSidebar";
import { WikiArticlePage } from "./WikiArticlePage";
import { WikiSearchResults } from "./WikiSearchResults";
import { buildSearchIndex, searchWiki, type SearchIndex } from "./wikiSearch";
import type { WikiArticle, WikiCategory, WikiView } from "./wikiTypes";
import { WIKI_CATEGORIES } from "@/data/wiki/categories";
import { ALL_ARTICLES, CATEGORY_BY_SLUG } from "@/data/wiki";
import { IS_YOUTH_EARLY_ACCESS } from "@/lib/demo";
import { cycleDialogTab } from "@/lib/a11y/dialogFocus";
import {
  YOUTH_EARLY_ACCESS_HIDDEN_WIKI_CATEGORY_SLUGS,
  YOUTH_EARLY_ACCESS_SEARCH_TEXT_OVERRIDES,
  isWikiArticleAvailableForBuild,
} from "./wikiScope";

const CHAPTER_TO_SLUG: Record<string, string> = {
  "getting-started": "the-game-loop",
  activities: "scouting-activities",
  "scouting-reports": "perception-model",
  "match-observation": "match-phases",
  career: "career-tiers",
  specializations: "youth-scout-spec",
  equipment: "equipment-overview",
  contacts: "contact-types",
  youth: "unsigned-youth",
  tips: "choosing-the-right-lens",
  scheduling: "scheduling-your-week",
  "career-progression": "career-tiers",
  finances: "income-sources",
  fatigue: "fatigue",
  reports: "perception-model",
  networking: "contact-types",
};

let navigateToArticleRef: ((slug: string) => void) | null = null;

export function navigateToWikiArticle(slugOrChapterId: string): void {
  const slug = CHAPTER_TO_SLUG[slugOrChapterId] ?? slugOrChapterId;
  if (navigateToArticleRef) {
    navigateToArticleRef(slug);
  }
}

export function scrollToChapter(chapterId: string): void {
  navigateToWikiArticle(chapterId);
}

export const HANDBOOK_CHAPTERS = Object.keys(CHAPTER_TO_SLUG);

function buildArticlesByCategory(articles: WikiArticle[]): Map<string, WikiArticle[]> {
  const map = new Map<string, WikiArticle[]>();
  for (const article of articles) {
    const list = map.get(article.category) ?? [];
    list.push(article);
    map.set(article.category, list);
  }
  for (const [, list] of map) {
    list.sort((a, b) => a.order - b.order);
  }
  return map;
}

function ScopeNotice({
  title,
  body,
}: {
  title: string;
  body: string;
}) {
  return (
    <div className="border-l-2 border-[var(--signal-moment)] py-2 pl-4">
      <p className="text-sm font-semibold text-amber-200">{title}</p>
      <p className="mt-1 text-xs leading-relaxed text-zinc-300">{body}</p>
    </div>
  );
}

export function WikiScreen() {
  const [history, setHistory] = useState<WikiView[]>([{ mode: "index" }]);
  const [searchQuery, setSearchQuery] = useState("");
  const [debouncedQuery, setDebouncedQuery] = useState("");
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);
  const debounceRef = useRef<ReturnType<typeof setTimeout>>(undefined);
  const mainRef = useRef<HTMLDivElement>(null);
  const topicsRef = useRef<HTMLDialogElement>(null);
  const topicsTrigger = useRef<HTMLButtonElement>(null);
  const topicsClose = useRef<HTMLButtonElement>(null);
  const focusHeading = useRef(false);

  const visibleArticles = useMemo(
    () =>
      IS_YOUTH_EARLY_ACCESS
        ? ALL_ARTICLES.filter((article) =>
            isWikiArticleAvailableForBuild(article.slug, article.category),
          ).map((article) => ({
            ...article,
            searchText:
              YOUTH_EARLY_ACCESS_SEARCH_TEXT_OVERRIDES[article.slug] ??
              article.searchText,
          }))
        : ALL_ARTICLES,
    [],
  );

  const visibleCategories = useMemo<WikiCategory[]>(
    () =>
      WIKI_CATEGORIES.filter((category) =>
        visibleArticles.some((article) => article.category === category.slug),
      ),
    [visibleArticles],
  );

  const comingLaterCategories = useMemo(
    () =>
      IS_YOUTH_EARLY_ACCESS
        ? WIKI_CATEGORIES.filter((category) =>
            YOUTH_EARLY_ACCESS_HIDDEN_WIKI_CATEGORY_SLUGS.has(category.slug),
          )
        : [],
    [],
  );

  const visibleArticlesByCategory = useMemo(
    () => buildArticlesByCategory(visibleArticles),
    [visibleArticles],
  );

  const visibleArticleSlugs = useMemo(
    () => new Set(visibleArticles.map((article) => article.slug)),
    [visibleArticles],
  );

  const currentView = history[history.length - 1];

  const searchIndex = useMemo<SearchIndex>(
    () => buildSearchIndex(visibleArticles),
    [visibleArticles],
  );

  const handleSearchChange = useCallback((query: string) => {
    setSearchQuery(query);
    if (debounceRef.current) clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(() => {
      debounceRef.current = undefined;
      setDebouncedQuery(query.trim());
    }, 300);
  }, []);

  useEffect(() => () => clearTimeout(debounceRef.current), []);

  const closeTopics = useCallback(() => setMobileDrawerOpen(false), []);

  useEffect(() => {
    const dialog = topicsRef.current;
    const trigger = topicsTrigger.current;
    if (!mobileDrawerOpen || !dialog) return;
    const desktop = window.matchMedia("(min-width: 64rem)");
    if (desktop.matches) {
      closeTopics();
      return;
    }
    dialog.showModal();
    topicsClose.current?.focus();
    desktop.addEventListener("change", closeTopics);
    return () => {
      desktop.removeEventListener("change", closeTopics);
      dialog.close();
      if (!focusHeading.current && !desktop.matches && trigger?.isConnected) trigger.focus();
    };
  }, [closeTopics, mobileDrawerOpen]);

  const searchResults = useMemo(
    () =>
      debouncedQuery
        ? searchWiki(searchIndex, visibleArticles, debouncedQuery)
        : [],
    [debouncedQuery, searchIndex, visibleArticles],
  );

  const navigate = useCallback((view: WikiView) => {
    clearTimeout(debounceRef.current);
    debounceRef.current = undefined;
    setSearchQuery("");
    setDebouncedQuery("");
    focusHeading.current = true;
    setHistory((prev) => [...prev, view]);
    setMobileDrawerOpen(false);
  }, []);

  useEffect(() => {
    navigateToArticleRef = (slug: string) => {
      navigate({ mode: "article", slug });
    };
    return () => {
      navigateToArticleRef = null;
    };
  }, [navigate]);

  const goBack = useCallback(() => {
    focusHeading.current = true;
    setHistory((prev) => (prev.length > 1 ? prev.slice(0, -1) : prev));
  }, []);

  useEffect(() => {
    if (!focusHeading.current) return;
    focusHeading.current = false;
    // The document owns scrolling on narrow layouts.
    window.scrollTo({ top: 0, left: 0, behavior: "auto" });
    mainRef.current?.closest("main")?.scrollTo({ top: 0, left: 0, behavior: "auto" });
    mainRef.current?.scrollTo({ top: 0, left: 0, behavior: "auto" });
    mainRef.current?.querySelector("h1")?.focus({ preventScroll: true });
  }, [currentView]);

  const effectiveView: WikiView = debouncedQuery
    ? { mode: "search", query: debouncedQuery }
    : currentView;

  const isVisibleArticle =
    effectiveView.mode === "article" &&
    visibleArticleSlugs.has(effectiveView.slug);

  return (
    <GameLayout>
      <div className="flex h-full">
        <div className="hidden lg:block">
          <WikiSidebar
            currentView={effectiveView}
            onNavigate={navigate}
            searchQuery={searchQuery}
            onSearchChange={handleSearchChange}
            categories={visibleCategories}
            articlesByCategory={visibleArticlesByCategory}
            comingLaterCategories={comingLaterCategories}
          />
        </div>

        <dialog
          ref={topicsRef}
          id="handbook-topics"
          role="dialog"
          aria-labelledby="handbook-topics-title"
          aria-modal={mobileDrawerOpen || undefined}
          onCancel={(event) => {
            event.preventDefault();
            closeTopics();
          }}
          onClick={(event) => {
            if (event.target === event.currentTarget) closeTopics();
          }}
          onKeyDown={(event) => cycleDialogTab(event.nativeEvent, event.currentTarget)}
          className="fixed inset-y-0 left-0 right-auto m-0 h-dvh max-h-dvh w-72 max-w-full overflow-hidden border-r border-[var(--border)] bg-[var(--surface)] p-0 text-[var(--foreground)] backdrop:bg-black/60"
        >
          {mobileDrawerOpen && (
            <div className="flex h-full min-h-0 flex-col">
              <div className="flex shrink-0 items-center justify-between gap-2 border-b border-[var(--border)] px-3 pt-[env(safe-area-inset-top)]">
                <h2 id="handbook-topics-title" className="text-base font-semibold">Handbook topics</h2>
                <button ref={topicsClose} type="button" onClick={closeTopics} aria-label="Close handbook topics" className="grid size-11 shrink-0 place-items-center rounded-sm hover:bg-[var(--surface-interactive)]">
                  <X size={18} aria-hidden="true" />
                </button>
              </div>
              <WikiSidebar
                currentView={effectiveView}
                onNavigate={navigate}
                searchQuery={searchQuery}
                onSearchChange={handleSearchChange}
                categories={visibleCategories}
                articlesByCategory={visibleArticlesByCategory}
                comingLaterCategories={comingLaterCategories}
                showSearch={false}
              />
            </div>
          )}
        </dialog>

        <div ref={mainRef} className="min-w-0 flex-1 overflow-y-auto bg-[var(--background)]">
          <div className="p-4 sm:p-6">
            <div className="mb-4 flex items-center gap-3 lg:hidden">
              <button
                ref={topicsTrigger}
                type="button"
                onClick={() => setMobileDrawerOpen(true)}
                className="flex min-h-11 items-center justify-center gap-2 rounded-sm border border-zinc-800 px-3 text-sm text-zinc-300 transition hover:bg-zinc-800"
                aria-label="Open handbook navigation"
                aria-haspopup="dialog"
                aria-controls="handbook-topics"
                aria-expanded={mobileDrawerOpen}
              >
                <Menu size={16} aria-hidden="true" /><span>Topics</span>
              </button>
              <div className="relative min-w-0 flex-1">
                <input
                  type="search"
                  placeholder="Search handbook..."
                  value={searchQuery}
                  onChange={(e) => handleSearchChange(e.target.value)}
                  aria-label="Search handbook"
                  className="min-h-11 w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm text-[var(--foreground)] placeholder:text-[var(--muted-foreground)] focus-visible:outline-2 focus-visible:outline-[var(--ring)]"
                />
              </div>
            </div>

            {effectiveView.mode !== "index" && effectiveView.mode !== "search" && (
              <button
                onClick={goBack}
                className="mb-4 flex min-h-11 items-center gap-1.5 text-sm text-zinc-400 transition hover:text-zinc-200"
              >
                <ArrowLeft size={14} />
                Back
              </button>
            )}

            {effectiveView.mode === "search" ? (
              <>
                <ScopeNotice
                  title="Youth Scout Early Access scope"
                  body="Search results are filtered to systems available in this build so the handbook stays actionable."
                />
                <div className="mt-4">
                  <WikiSearchResults
                    query={effectiveView.query}
                    results={searchResults}
                    onNavigate={navigate}
                  />
                </div>
              </>
            ) : effectiveView.mode === "article" ? (
              <div className="space-y-4">
                {!isVisibleArticle ? (
                  <ScopeNotice
                    title="Full-game reference"
                    body="This article is preserved for a later build. Its systems are not available in Youth Scout Early Access, so the content is quarantined from browse, search, and direct links."
                  />
                ) : (
                  <WikiArticlePage slug={effectiveView.slug} onNavigate={navigate} />
                )}
              </div>
            ) : effectiveView.mode === "category" ? (
              <CategoryPage
                categorySlug={effectiveView.category}
                onNavigate={navigate}
                visibleArticlesByCategory={visibleArticlesByCategory}
              />
            ) : (
              <IndexPage
                onNavigate={navigate}
                categories={visibleCategories}
                visibleArticlesByCategory={visibleArticlesByCategory}
                comingLaterCategories={comingLaterCategories}
              />
            )}
          </div>
        </div>
      </div>
    </GameLayout>
  );
}

function IndexPage({
  onNavigate,
  categories,
  visibleArticlesByCategory,
  comingLaterCategories,
}: {
  onNavigate: (view: WikiView) => void;
  categories: WikiCategory[];
  visibleArticlesByCategory: Map<string, WikiArticle[]>;
  comingLaterCategories: WikiCategory[];
}) {
  return (
    <div className="space-y-6">
      <div className="flex items-center gap-3">
        <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-500/10">
          <Book size={18} className="text-emerald-400" aria-hidden="true" />
        </div>
        <div>
          <h1 tabIndex={-1} className="font-editorial text-3xl text-zinc-100">Scout Handbook</h1>
          <p className="text-sm text-zinc-400">
            Youth Scout Early Access reference for the systems you can use right now.
          </p>
        </div>
      </div>

      <details className="border-b border-[var(--border)] pb-3"><summary className="min-h-11 cursor-pointer py-3 text-sm text-zinc-300">What this handbook covers</summary><p className="text-sm leading-6 text-zinc-400">Youth scouting, reports, travel, relationships, equipment, training and agency growth. Other specializations, first-team match control and transfer negotiations are planned for later.</p></details>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {categories.map((category) => {
          const CategoryIcon = category.icon;
          const articleCount = visibleArticlesByCategory.get(category.slug)?.length ?? 0;
          return (
            <button
              key={category.slug}
              onClick={() => onNavigate({ mode: "category", category: category.slug })}
              className="rounded-sm border-b border-zinc-800 bg-[var(--surface)] p-4 text-left transition hover:border-zinc-700 hover:bg-zinc-800/50"
            >
              <div className="mb-2 flex items-center gap-2">
                <CategoryIcon
                  size={15}
                  className="text-emerald-400"
                  aria-hidden="true"
                />
                <span className="text-sm font-semibold text-zinc-100">
                  {category.title}
                </span>
              </div>
              <p className="mb-2 text-xs leading-relaxed text-zinc-400">
                {category.description}
              </p>
              <p className="text-meta text-quiet">
                {articleCount} article{articleCount === 1 ? "" : "s"}
              </p>
            </button>
          );
        })}
      </div>

      {comingLaterCategories.length > 0 && (
        <div className="rounded-2xl border border-zinc-800 bg-zinc-900/40 p-4">
          <p className="text-meta text-quiet font-semibold uppercase tracking-[0.2em]">
            Coming later
          </p>
          <div className="mt-3 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            {comingLaterCategories.map((category) => (
              <div
                key={category.slug}
                className="rounded-xl border border-zinc-800 bg-[var(--background)]/50 p-3"
              >
                <p className="text-sm font-semibold text-zinc-200">
                  {category.title}
                </p>
                <p className="text-meta text-quiet mt-1">
                  {category.description}
                </p>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

function CategoryPage({
  categorySlug,
  onNavigate,
  visibleArticlesByCategory,
}: {
  categorySlug: string;
  onNavigate: (view: WikiView) => void;
  visibleArticlesByCategory: Map<string, WikiArticle[]>;
}) {
  const category = CATEGORY_BY_SLUG.get(categorySlug);
  const articles = visibleArticlesByCategory.get(categorySlug) ?? [];

  if (!category) {
    return <div className="py-16 text-center text-sm text-quiet">Category not found.</div>;
  }

  if (articles.length === 0) {
    return (
      <div className="space-y-4">
        <ScopeNotice
          title="Held for a later build"
          body={`${category.title} is preserved for the full game, but its systems are not available in the current Youth Scout Early Access flow.`}
        />
      </div>
    );
  }

  const CategoryIcon = category.icon;

  return (
    <div>
      <div className="mb-6 flex items-center gap-3">
        <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-emerald-500/10">
          <CategoryIcon
            size={18}
            className="text-emerald-400"
            aria-hidden="true"
          />
        </div>
        <div>
          <h1 tabIndex={-1} className="text-xl font-bold text-zinc-100">{category.title}</h1>
          <p className="text-meta text-quiet">{category.description}</p>
        </div>
      </div>

      <div className="space-y-2">
        {articles.map((article, index) => (
          <button
            key={article.slug}
            onClick={() => onNavigate({ mode: "article", slug: article.slug })}
            className="block w-full rounded-xl border border-zinc-800 bg-zinc-900/50 p-3 text-left transition hover:border-zinc-700 hover:bg-zinc-800/50"
          >
            <div className="flex items-center gap-3">
              <span className="text-meta text-quiet flex h-7 w-7 shrink-0 items-center justify-center rounded bg-[var(--surface-elevated)] font-medium">
                {index + 1}
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold text-zinc-200">
                  {article.title}
                </p>
                <p className="text-meta text-quiet mt-0.5">
                  {article.summary}
                </p>
              </div>
            </div>
          </button>
        ))}
      </div>
    </div>
  );
}
