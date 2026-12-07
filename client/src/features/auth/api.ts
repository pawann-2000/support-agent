import { queryOptions } from "@tanstack/react-query";
import { z } from "zod";
import { ApiError, api } from "@/shared/api";

const UserResponse = z.object({
  user: z.object({ id: z.string(), name: z.string(), email: z.string() }),
});
export type User = z.infer<typeof UserResponse>["user"];

export const meQuery = queryOptions({
  queryKey: ["me"],
  queryFn: async (): Promise<User | null> => {
    try {
      return (await api("GET", "/auth/me", UserResponse)).user;
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        return null;
      }
      throw error;
    }
  },
  staleTime: Number.POSITIVE_INFINITY,
});

export async function login(input: { email: string; password: string }): Promise<User> {
  return (await api("POST", "/auth/login", UserResponse, input)).user;
}

export async function signup(input: { name: string; email: string; password: string }) {
  return (await api("POST", "/auth/signup", UserResponse, input)).user;
}

export async function logout(): Promise<void> {
  await api("POST", "/auth/logout", z.null());
}
