import { useQuery } from "@tanstack/react-query";
import { ChevronRight, Search } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router";
import { Input } from "@/components/motion/input";
import { ScreenLoader } from "@/features/auth/route-guards";
import { ScreenHeader } from "@/layout/screen-header";
import { articlesQuery } from "./api";

export function HelpPage() {
  const articles = useQuery(articlesQuery);
  const [search, setSearch] = useState("");
  const term = search.trim().toLowerCase();
  const shown = articles.data?.filter((article) => article.title.toLowerCase().includes(term));

  return (
    <div className="flex min-h-full flex-col">
      <ScreenHeader title="Help" />
      <div className="px-4 pt-4">
        <Input
          type="search"
          aria-label="Search for help"
          placeholder="Search for help"
          value={search}
          onChange={setSearch}
          leftIcon={<Search className="size-4" aria-hidden />}
        />
      </div>
      {articles.isPending && <ScreenLoader />}
      {articles.isError && (
        <p className="px-4 py-6 text-sm text-muted-foreground">{articles.error.message}</p>
      )}
      {shown?.length === 0 && (
        <p className="px-4 py-6 text-sm text-muted-foreground">No articles match “{search}”.</p>
      )}
      <ul className="mt-2 divide-y divide-border">
        {shown?.map((article) => (
          <li key={article.id}>
            <Link
              to={`/help/${article.id}`}
              className="flex min-h-14 items-center gap-3 px-4 py-3 text-sm font-medium outline-none hover:bg-muted/60 focus-visible:bg-muted"
            >
              <span className="flex-1">{article.title}</span>
              <ChevronRight className="size-4 text-muted-foreground" aria-hidden />
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
