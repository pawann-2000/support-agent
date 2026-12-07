import { queryOptions } from "@tanstack/react-query";
import { z } from "zod";
import { api } from "@/shared/api";

const ArticleSummary = z.object({ id: z.string(), title: z.string(), updated: z.string() });
const Article = ArticleSummary.extend({ body: z.string() });

export const articlesQuery = queryOptions({
  queryKey: ["help"],
  queryFn: async () =>
    (await api("GET", "/help/articles", z.object({ articles: z.array(ArticleSummary) }))).articles,
  staleTime: Number.POSITIVE_INFINITY,
});

export function articleQuery(id: string) {
  return queryOptions({
    queryKey: ["help", id],
    queryFn: async () =>
      (await api("GET", `/help/articles/${encodeURIComponent(id)}`, z.object({ article: Article })))
        .article,
    staleTime: Number.POSITIVE_INFINITY,
  });
}
