import { Input } from "@/components/motion/input";
import { signup } from "./api";
import { AuthLayout, AuthLink } from "./auth-layout";
import { formValue, useAuthForm } from "./use-auth-form";

export function SignupPage() {
  const form = useAuthForm((data) =>
    signup({
      name: formValue(data, "name"),
      email: formValue(data, "email"),
      password: formValue(data, "password"),
    }),
  );

  return (
    <AuthLayout
      title="Create your account"
      description="Track orders, sort out returns and get answers in one place."
      form={form}
      submitLabel={form.isPending ? "Creating account…" : "Create account"}
      footer={
        <>
          Already have an account? <AuthLink to="/login">Sign in</AuthLink>
        </>
      }
    >
      <Input
        name="name"
        label="Name"
        autoComplete="name"
        maxLength={80}
        required
        autoFocus
        error={form.fieldErrors.name}
      />
      <Input
        name="email"
        type="email"
        label="Email"
        autoComplete="email"
        inputMode="email"
        required
        error={form.fieldErrors.email}
      />
      <Input
        name="password"
        type="password"
        label="Password"
        placeholder="At least 8 characters"
        autoComplete="new-password"
        required
        error={form.fieldErrors.password}
      />
    </AuthLayout>
  );
}
