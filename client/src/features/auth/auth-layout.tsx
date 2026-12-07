import type { ReactNode } from "react";
import { Link } from "react-router";
import { BrandMark } from "@/components/brand";
import { ErrorAlert } from "@/components/error-alert";
import { Button } from "@/components/motion/button";
import type { useAuthForm } from "./use-auth-form";

interface AuthLayoutProps {
  title: string;
  description: string;
  form: ReturnType<typeof useAuthForm>;
  submitLabel: string;
  footer: ReactNode;
  children: ReactNode;
}

export function AuthLayout({
  title,
  description,
  form,
  submitLabel,
  footer,
  children,
}: AuthLayoutProps) {
  return (
    <main className="scrollbar-hide flex flex-1 flex-col overflow-y-auto px-6 pt-14 pb-8">
      <BrandMark className="size-11 rounded-2xl" />
      <h1 className="mt-8 text-[28px] leading-tight font-semibold tracking-tight">{title}</h1>
      <p className="mt-2 text-[15px] text-muted-foreground">{description}</p>
      <form onSubmit={form.onSubmit} noValidate className="mt-8 flex flex-col gap-4">
        {form.formError && <ErrorAlert>{form.formError}</ErrorAlert>}
        {children}
        <Button type="submit" size="lg" disabled={form.isPending} className="mt-2 w-full">
          {submitLabel}
        </Button>
      </form>
      <p className="mt-auto pt-10 text-center text-sm text-muted-foreground">{footer}</p>
    </main>
  );
}

export function AuthLink({ to, children }: { to: string; children: ReactNode }) {
  return (
    <Link
      to={to}
      className="font-medium text-foreground underline-offset-4 outline-none hover:underline focus-visible:underline"
    >
      {children}
    </Link>
  );
}
