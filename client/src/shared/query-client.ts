import { MutationCache, QueryCache, QueryClient } from "@tanstack/react-query";
import { meQuery } from "@/features/auth/api";
import { ApiError } from "./api";

export function createQueryClient(): QueryClient {
  const client: QueryClient = new QueryClient({
    queryCache: new QueryCache({ onError: clearSessionOn401 }),
    mutationCache: new MutationCache({ onError: clearSessionOn401 }),
    defaultOptions: {
      queries: {
        retry: (count, error) => !(error instanceof ApiError && error.status < 500) && count < 2,
        refetchOnWindowFocus: false,
      },
    },
  });

  function clearSessionOn401(error: Error) {
    if (error instanceof ApiError && error.status === 401) {
      clearSession(client);
    }
  }

  return client;
}

export function clearSession(client: QueryClient): void {
  client.setQueryData(meQuery.queryKey, null);
  client.removeQueries({ predicate: (query) => query.queryKey[0] !== meQuery.queryKey[0] });
}
