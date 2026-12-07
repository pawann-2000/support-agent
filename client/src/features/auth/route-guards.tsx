import { useQuery } from "@tanstack/react-query";
import { Navigate, Outlet } from "react-router";
import { Loader } from "@/components/motion/loader";
import { meQuery } from "./api";

export function ScreenLoader() {
  return (
    <div className="flex flex-1 items-center justify-center">
      <Loader label="Loading" />
    </div>
  );
}

export function RequireAuth() {
  const me = useQuery(meQuery);
  if (me.isPending) {
    return <ScreenLoader />;
  }
  return me.data ? <Outlet /> : <Navigate to="/login" replace />;
}

export function RedirectIfAuthenticated() {
  const me = useQuery(meQuery);
  if (me.isPending) {
    return <ScreenLoader />;
  }
  return me.data ? <Navigate to="/" replace /> : <Outlet />;
}
