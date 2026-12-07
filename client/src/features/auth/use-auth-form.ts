import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { FormEvent } from "react";
import { ApiError } from "@/shared/api";
import { meQuery } from "./api";
import type { User } from "./api";

export function useAuthForm(submit: (form: FormData) => Promise<User>) {
  const queryClient = useQueryClient();
  const mutation = useMutation({
    mutationFn: submit,
    onSuccess: (user) => queryClient.setQueryData(meQuery.queryKey, user),
  });

  const fieldErrors = mutation.error instanceof ApiError ? mutation.error.fields : {};
  const formError =
    mutation.error && Object.keys(fieldErrors).length === 0 ? mutation.error.message : null;

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    mutation.mutate(new FormData(event.currentTarget));
  }

  return { onSubmit, isPending: mutation.isPending, fieldErrors, formError };
}

export function formValue(form: FormData, name: string): string {
  const value = form.get(name);
  return typeof value === "string" ? value : "";
}
