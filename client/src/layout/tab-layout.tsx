import { CircleHelp, House, MessagesSquare } from "lucide-react";
import { NavLink, Outlet } from "react-router";
import { cn } from "@/lib/utils";

const TABS = [
  { to: "/", label: "Home", Icon: House },
  { to: "/messages", label: "Messages", Icon: MessagesSquare },
  { to: "/help", label: "Help", Icon: CircleHelp },
];

export function TabLayout() {
  return (
    <>
      <div className="scrollbar-hide min-h-0 flex-1 overflow-y-auto">
        <Outlet />
      </div>
      <nav
        aria-label="Main"
        className="grid shrink-0 grid-cols-3 border-t border-border bg-background/90 pb-[env(safe-area-inset-bottom)] backdrop-blur"
      >
        {TABS.map(({ to, label, Icon }) => (
          <NavLink
            key={to}
            to={to}
            end={to === "/"}
            className={({ isActive }) =>
              cn(
                "press flex min-h-14 flex-col items-center justify-center gap-1 text-[11px] font-medium outline-none focus-visible:bg-muted",
                isActive ? "text-foreground" : "text-muted-foreground",
              )
            }
          >
            {({ isActive }) => (
              <>
                <Icon className="size-5" strokeWidth={isActive ? 2.4 : 1.8} aria-hidden />
                {label}
              </>
            )}
          </NavLink>
        ))}
      </nav>
    </>
  );
}
