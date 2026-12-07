import { ChevronLeft } from "lucide-react";
import type { ReactNode } from "react";
import { useLocation, useNavigate } from "react-router";
import { Button } from "@/components/motion/button";

interface ScreenHeaderProps {
  title: ReactNode;
  subtitle?: ReactNode;
  back?: string;
  leading?: ReactNode;
  actions?: ReactNode;
}

export function ScreenHeader({ title, subtitle, back, leading, actions }: ScreenHeaderProps) {
  const navigate = useNavigate();
  const location = useLocation();
  const goBack = (to: string) =>
    void (location.key === "default" ? navigate(to, { replace: true }) : navigate(-1));
  return (
    <header className="flex min-h-16 shrink-0 items-center gap-2 border-b border-border bg-background/90 px-2 backdrop-blur">
      {back && (
        <Button variant="ghost" size="icon" aria-label="Back" onClick={() => goBack(back)}>
          <ChevronLeft className="size-5" aria-hidden />
        </Button>
      )}
      {leading}
      <div className={back || leading ? "min-w-0 flex-1" : "min-w-0 flex-1 px-2"}>
        <h1 className="truncate text-base font-semibold tracking-tight">{title}</h1>
        {subtitle && <div className="truncate text-xs text-muted-foreground">{subtitle}</div>}
      </div>
      {actions}
    </header>
  );
}
