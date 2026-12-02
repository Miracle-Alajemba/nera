import type http from "node:http";
import { privateKeyToAccount } from "viem/accounts";

export interface TestAuthHeaders {
  ownerAddress: string;
  cookieHeader: string;
  csrfToken: string;
  headers: Record<string, string>;
}

export async function signInTestOwner(
  server: http.Server,
  privateKey: `0x${string}` = "0x1111111111111111111111111111111111111111111111111111111111111111",
): Promise<TestAuthHeaders> {
  const addr = server.address();
  if (!addr || typeof addr === "string") {
    throw new Error("Server is not listening");
  }
  const baseUrl = `http://127.0.0.1:${addr.port}`;
  const account = privateKeyToAccount(privateKey);

  const challengeRes = await fetch(`${baseUrl}/api/auth/challenge`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ownerAddress: account.address }),
  });
  const challengeJson = (await challengeRes.json()) as {
    ok: boolean;
    nonce: string;
    ownerAddress: string;
    message: string;
  };
  if (!challengeRes.ok || !challengeJson.ok) {
    throw new Error(`Failed to get auth challenge: ${JSON.stringify(challengeJson)}`);
  }

  const signature = await account.signMessage({ message: challengeJson.message });
  const verifyRes = await fetch(`${baseUrl}/api/auth/verify`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      ownerAddress: challengeJson.ownerAddress,
      nonce: challengeJson.nonce,
      signature,
    }),
  });
  const verifyJson = (await verifyRes.json()) as {
    ok: boolean;
    ownerAddress: string;
    csrfToken: string;
  };
  if (!verifyRes.ok || !verifyJson.ok) {
    throw new Error(`Failed to verify auth challenge: ${JSON.stringify(verifyJson)}`);
  }

  const setCookie = verifyRes.headers.get("set-cookie");
  if (!setCookie) {
    throw new Error("Expected Set-Cookie header from /api/auth/verify");
  }
  const cookieHeader = setCookie.split(";")[0]!;

  return {
    ownerAddress: verifyJson.ownerAddress,
    cookieHeader,
    csrfToken: verifyJson.csrfToken,
    headers: {
      "Content-Type": "application/json",
      Cookie: cookieHeader,
      "x-csrf-token": verifyJson.csrfToken,
    },
  };
}
