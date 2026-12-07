import { Input } from "@/components/motion/input";
import { login } from "./api";
import { AuthLayout, AuthLink } from "./auth-layout";
import { formValue, useAuthForm } from "./use-auth-form";

export function LoginPage() {
  const form = useAuthForm((data) =>
    login({ email: formValue(data, "email"), password: formValue(data, "password") }),
  );

  return (
    <AuthLayout
      title="Welcome back"
      description="Sign in to get help with your orders."
      form={form}
      submitLabel={form.isPending ? "Signing in…" : "Sign in"}
      footer={
        <>
          New here? <AuthLink to="/signup">Create an account</AuthLink>
        </>
      }
    >
      <Input
        name="email"
        type="email"
        label="Email"
        autoComplete="email"
        inputMode="email"
        required
        autoFocus
        error={form.fieldErrors.email}
      />
      <Input
        name="password"
        type="password"
        label="Password"
        autoComplete="current-password"
        required
        error={form.fieldErrors.password}
      />
    </AuthLayout>
  );
}
