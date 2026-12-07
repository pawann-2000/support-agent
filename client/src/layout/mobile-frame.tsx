import { Outlet } from "react-router";

export function MobileFrame() {
  return (
    <div className="min-h-dvh bg-neutral-100 sm:grid sm:place-items-center sm:p-6">
      <div className="relative mx-auto flex h-dvh w-full max-w-[430px] flex-col overflow-hidden bg-background sm:h-[min(880px,calc(100dvh-3rem))] sm:rounded-[2rem] sm:border sm:border-border sm:shadow-2xl">
        <Outlet />
      </div>
    </div>
  );
}
