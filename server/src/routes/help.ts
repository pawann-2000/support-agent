import { Router } from "express";
import { HttpError } from "../http/errors.ts";
import { ARTICLES, ARTICLE_IDS } from "../store/help-center.ts";
import type { ArticleId } from "../store/help-center.ts";

const isArticleId = (id: string): id is ArticleId => ARTICLE_IDS.some((known) => known === id);

export function helpRouter(): Router {
  const router = Router();

  router.get("/articles", (_req, res) => {
    res.json({
      articles: ARTICLE_IDS.map((id) => ({
        id,
        title: ARTICLES[id].title,
        updated: ARTICLES[id].updated,
      })),
    });
  });

  router.get("/articles/:id", (req, res) => {
    const { id } = req.params;
    if (!isArticleId(id)) {
      throw new HttpError(404, "article_not_found", "That help article does not exist.");
    }
    res.json({ article: { id, ...ARTICLES[id] } });
  });

  return router;
}
