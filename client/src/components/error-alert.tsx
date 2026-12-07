import type { ReactNode } from "react";
import { Alert, AlertContent, AlertDescription, AlertIcon } from "@/components/motion/alert";

export function ErrorAlert({ children }: { children: ReactNode }) {
  return (
    <Alert variant="destructive">
      <AlertIcon />
      <AlertContent>
        <AlertDescription>{children}</AlertDescription>
      </AlertContent>
    </Alert>
  );
}
