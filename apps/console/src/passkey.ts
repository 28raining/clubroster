import { apiFetch } from "./api";

interface CredentialDescriptorJSON {
  id: string;
  type: "public-key";
  transports?: AuthenticatorTransport[];
}

interface CreationOptionsJSON {
  challenge: string;
  rp: { name: string; id?: string };
  user: { id: string; name: string; displayName: string };
  pubKeyCredParams: PublicKeyCredentialParameters[];
  timeout?: number;
  excludeCredentials?: CredentialDescriptorJSON[];
  authenticatorSelection?: AuthenticatorSelectionCriteria;
  attestation?: AttestationConveyancePreference;
}

interface RequestOptionsJSON {
  challenge: string;
  timeout?: number;
  rpId?: string;
  allowCredentials?: CredentialDescriptorJSON[];
  userVerification?: UserVerificationRequirement;
}

export function isPasskeySupported(): boolean {
  return (
    typeof window !== "undefined" &&
    typeof window.PublicKeyCredential !== "undefined" &&
    typeof navigator !== "undefined" &&
    Boolean(navigator.credentials) &&
    typeof navigator.credentials.create === "function" &&
    typeof navigator.credentials.get === "function"
  );
}

/**
 * Checks whether a real platform authenticator (Face ID / Touch ID / Windows Hello)
 * is available in this browser context, preventing hangs in embedded webviews.
 */
export async function isPlatformPasskeyAvailable(): Promise<boolean> {
  if (!isPasskeySupported()) return false;
  try {
    if (typeof window.PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable !== "function") {
      return false;
    }
    return await window.PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable();
  } catch {
    return false;
  }
}

function base64UrlToBuffer(base64url: string): ArrayBuffer {
  const padded = base64url.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (base64url.length % 4)) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(new ArrayBuffer(binary.length));
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes.buffer;
}

function bufferToBase64Url(input: ArrayBuffer | Uint8Array): string {
  const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
  let binary = "";
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

export async function loginWithPasskey(email?: string, signal?: AbortSignal): Promise<void> {
  if (!isPasskeySupported()) {
    throw new Error("Passkeys are not supported in this browser.");
  }

  const { challengeId, options } = await apiFetch<{
    challengeId: string;
    options: RequestOptionsJSON;
  }>("/api/v1/auth/passkeys/login/options", {
    method: "POST",
    body: JSON.stringify(email?.trim() ? { email: email.trim() } : {}),
  });

  let credential: Credential | null;
  try {
    credential = await navigator.credentials.get({
      publicKey: {
        challenge: base64UrlToBuffer(options.challenge),
        timeout: Math.min(options.timeout ?? 45000, 45000),
        rpId: options.rpId,
        userVerification: options.userVerification,
        allowCredentials: options.allowCredentials?.map((c) => ({
          id: base64UrlToBuffer(c.id),
          type: c.type,
          transports: c.transports,
        })),
      },
      ...(signal ? { signal } : {}),
    });
  } catch (err) {
    const domErr = err as DOMException;
    if (domErr?.name === "AbortError") {
      throw new Error("Passkey sign-in was canceled.");
    }
    if (domErr?.name === "NotAllowedError") {
      throw new Error(
        "Passkey sign-in was canceled or timed out. Try in Safari or Chrome, or sign in with an email link.",
      );
    }
    throw new Error(domErr?.message || "Could not sign in with passkey.");
  }

  if (!credential || credential.type !== "public-key") {
    throw new Error("No passkey was selected.");
  }

  const pkCred = credential as PublicKeyCredential;
  const resp = pkCred.response as AuthenticatorAssertionResponse;
  const attachment = (pkCred as PublicKeyCredential & { authenticatorAttachment?: string }).authenticatorAttachment;

  await apiFetch("/api/v1/auth/passkeys/login/verify", {
    method: "POST",
    body: JSON.stringify({
      challengeId,
      response: {
        id: pkCred.id,
        rawId: bufferToBase64Url(pkCred.rawId),
        type: pkCred.type,
        ...(attachment ? { authenticatorAttachment: attachment } : {}),
        clientExtensionResults: pkCred.getClientExtensionResults(),
        response: {
          clientDataJSON: bufferToBase64Url(resp.clientDataJSON),
          authenticatorData: bufferToBase64Url(resp.authenticatorData),
          signature: bufferToBase64Url(resp.signature),
          ...(resp.userHandle ? { userHandle: bufferToBase64Url(resp.userHandle) } : {}),
        },
      },
    }),
  });
}

export async function registerPasskey(signal?: AbortSignal): Promise<void> {
  if (!isPasskeySupported()) {
    throw new Error("Passkeys are not supported in this browser.");
  }

  const { challengeId, options } = await apiFetch<{
    challengeId: string;
    options: CreationOptionsJSON;
  }>("/api/v1/auth/passkeys/register/options", {
    method: "POST",
    body: JSON.stringify({}),
  });

  let credential: Credential | null;
  try {
    credential = await navigator.credentials.create({
      publicKey: {
        challenge: base64UrlToBuffer(options.challenge),
        rp: options.rp,
        user: {
          id: base64UrlToBuffer(options.user.id),
          name: options.user.name,
          displayName: options.user.displayName,
        },
        pubKeyCredParams: options.pubKeyCredParams,
        timeout: Math.min(options.timeout ?? 45000, 45000),
        authenticatorSelection: options.authenticatorSelection,
        attestation: options.attestation,
        excludeCredentials: options.excludeCredentials?.map((c) => ({
          id: base64UrlToBuffer(c.id),
          type: c.type,
          transports: c.transports,
        })),
      },
      ...(signal ? { signal } : {}),
    });
  } catch (err) {
    const domErr = err as DOMException;
    if (domErr?.name === "AbortError") {
      throw new Error("Passkey setup was canceled.");
    }
    if (domErr?.name === "NotAllowedError") {
      throw new Error(
        "Passkey setup was canceled or timed out. Try in Safari or Chrome if your current window doesn't support passkeys.",
      );
    }
    if (domErr?.name === "InvalidStateError") {
      throw new Error("This device already has a passkey saved for your account.");
    }
    throw new Error(domErr?.message || "Could not create passkey.");
  }

  if (!credential || credential.type !== "public-key") {
    throw new Error("No passkey was returned by this device.");
  }

  const pkCred = credential as PublicKeyCredential;
  const resp = pkCred.response as AuthenticatorAttestationResponse;
  const transports = typeof resp.getTransports === "function" ? resp.getTransports() : undefined;
  const attachment = (pkCred as PublicKeyCredential & { authenticatorAttachment?: string }).authenticatorAttachment;

  await apiFetch("/api/v1/auth/passkeys/register/verify", {
    method: "POST",
    body: JSON.stringify({
      challengeId,
      response: {
        id: pkCred.id,
        rawId: bufferToBase64Url(pkCred.rawId),
        type: pkCred.type,
        ...(attachment ? { authenticatorAttachment: attachment } : {}),
        clientExtensionResults: pkCred.getClientExtensionResults(),
        response: {
          clientDataJSON: bufferToBase64Url(resp.clientDataJSON),
          attestationObject: bufferToBase64Url(resp.attestationObject),
          ...(transports ? { transports } : {}),
        },
      },
    }),
  });
}
