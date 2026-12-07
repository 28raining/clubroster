export interface PublicKeyCredentialDescriptorJSON {
  id: string;
  type: "public-key";
  transports?: AuthenticatorTransport[];
}

export interface PasskeyCreationOptionsJSON {
  challenge: string;
  rp: { name: string; id?: string };
  user: { id: string; name: string; displayName: string };
  pubKeyCredParams: PublicKeyCredentialParameters[];
  timeout?: number;
  excludeCredentials?: PublicKeyCredentialDescriptorJSON[];
  authenticatorSelection?: AuthenticatorSelectionCriteria;
  attestation?: AttestationConveyancePreference;
}

export interface PasskeyRequestOptionsJSON {
  challenge: string;
  timeout?: number;
  rpId?: string;
  allowCredentials?: PublicKeyCredentialDescriptorJSON[];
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
 * Checks whether a real platform authenticator (Touch ID / Face ID / Windows Hello)
 * is available in the current browser context, avoiding hangs in embedded webviews.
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

export async function createPasskeyCredential(
  optionsJSON: PasskeyCreationOptionsJSON,
  signal?: AbortSignal,
): Promise<Record<string, unknown>> {
  if (!isPasskeySupported()) {
    throw new Error("Passkeys are not supported in this browser.");
  }

  const publicKey: PublicKeyCredentialCreationOptions = {
    challenge: base64UrlToBuffer(optionsJSON.challenge),
    rp: optionsJSON.rp,
    user: {
      id: base64UrlToBuffer(optionsJSON.user.id),
      name: optionsJSON.user.name,
      displayName: optionsJSON.user.displayName,
    },
    pubKeyCredParams: optionsJSON.pubKeyCredParams,
    timeout: Math.min(optionsJSON.timeout ?? 45000, 45000),
    authenticatorSelection: optionsJSON.authenticatorSelection,
    attestation: optionsJSON.attestation,
    excludeCredentials: optionsJSON.excludeCredentials?.map((c) => ({
      id: base64UrlToBuffer(c.id),
      type: c.type,
      transports: c.transports,
    })),
  };

  let credential: Credential | null;
  try {
    credential = await navigator.credentials.create({ publicKey, ...(signal ? { signal } : {}) });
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
    throw new Error(domErr?.message || "Could not create passkey on this device.");
  }

  if (!credential || credential.type !== "public-key") {
    throw new Error("No passkey was returned by this device.");
  }

  const pkCred = credential as PublicKeyCredential;
  const resp = pkCred.response as AuthenticatorAttestationResponse;
  const transports = typeof resp.getTransports === "function" ? resp.getTransports() : undefined;
  const attachment = (pkCred as PublicKeyCredential & { authenticatorAttachment?: string }).authenticatorAttachment;

  return {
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
  };
}

export async function getPasskeyAssertion(
  optionsJSON: PasskeyRequestOptionsJSON,
  signal?: AbortSignal,
): Promise<Record<string, unknown>> {
  if (!isPasskeySupported()) {
    throw new Error("Passkeys are not supported in this browser.");
  }

  const publicKey: PublicKeyCredentialRequestOptions = {
    challenge: base64UrlToBuffer(optionsJSON.challenge),
    timeout: Math.min(optionsJSON.timeout ?? 45000, 45000),
    rpId: optionsJSON.rpId,
    userVerification: optionsJSON.userVerification,
    allowCredentials: optionsJSON.allowCredentials?.map((c) => ({
      id: base64UrlToBuffer(c.id),
      type: c.type,
      transports: c.transports,
    })),
  };

  let credential: Credential | null;
  try {
    credential = await navigator.credentials.get({ publicKey, ...(signal ? { signal } : {}) });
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

  return {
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
  };
}
