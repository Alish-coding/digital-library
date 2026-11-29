export async function serverIsHealthy(request: typeof fetch = fetch): Promise<boolean> {
  const response = await request("/api/v1/health", { cache: "no-store" });
  if (!response.ok) return false;

  const result = await response.json();
  return result?.data?.status === "ok";
}
