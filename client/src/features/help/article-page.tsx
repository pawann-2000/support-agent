import { useQuery } from "@tanstack/react-query";
import { useNavigate, useParams } from "react-router";
import { Button } from "@/components/motion/button";
import { Card, CardContent, CardDescription, CardTitle } from "@/components/motion/card";
import { ScreenLoader } from "@/features/auth/route-guards";
import { Markdown } from "@/features/chat/markdown";
import { ScreenHeader } from "@/layout/screen-header";
import { shortDate } from "@/shared/format";
import { articleQuery } from "./api";

export function ArticlePage() {
  const { articleId = "" } = useParams();
  const navigate = useNavigate();
  const article = useQuery(articleQuery(articleId));

  return (
    <>
      <ScreenHeader title="Help" back="/help" />
      <main className="scrollbar-hide min-h-0 flex-1 overflow-y-auto px-5 pt-6 pb-10">
        {article.isPending && <ScreenLoader />}
        {article.isError && (
          <p className="text-sm text-muted-foreground">{article.error.message}</p>
        )}
        {article.data && (
          <article>
            <h1 className="text-2xl leading-tight font-semibold tracking-tight">
              {article.data.title}
            </h1>
            <p className="mt-2 text-xs text-muted-foreground">
              Updated {shortDate(article.data.updated)}
            </p>
            <div className="mt-6 text-[15px] leading-7 [&_p+p]:mt-4">
              <Markdown content={article.data.body} />
            </div>
          </article>
        )}
        <Card variant="muted" size="compact" className="mt-10 gap-3">
          <CardContent>
            <CardTitle as="h2" className="text-sm">
              Still need help?
            </CardTitle>
            <CardDescription className="mt-1 text-sm">
              The AI Agent can look at your orders, and the team can help too.
            </CardDescription>
            <Button className="mt-4 w-full" onClick={() => void navigate("/messages/new")}>
              Ask a question
            </Button>
          </CardContent>
        </Card>
      </main>
    </>
  );
}
