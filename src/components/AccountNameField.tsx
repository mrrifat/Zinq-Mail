/**
 * The full address a password belongs to, for password managers only.
 * Sign-up shows just the part before the @, and other forms show no address at
 * all, so without this the login would be saved with half a name or none.
 */
export function AccountNameField({ email }: { email: string }) {
  return (
    <input
      type="email"
      name="username"
      autoComplete="username"
      data-form-type="username"
      value={email}
      readOnly
      tabIndex={-1}
      aria-hidden="true"
      className="sr-only"
    />
  );
}
