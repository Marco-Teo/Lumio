import { AuthForm } from '../auth-form';
export default async function Reset({
  searchParams,
}: {
  searchParams: Promise<{
    token?: string | string[];
    error?: string | string[];
  }>;
}) {
  const params = await searchParams;
  const token =
    !params.error && typeof params.token === 'string'
      ? params.token.trim()
      : undefined;
  return (
    <>
      <h1>Nuova password</h1>
      <AuthForm mode="reset" resetToken={token} />
    </>
  );
}
