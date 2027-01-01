import { and, asc, eq } from "drizzle-orm";
import { db, env } from "../config/db.js";
import { brokerRegistry } from "../events/index.js";
import { brokerAccounts } from "../models/brokerAccountModel.js";
import { brokerProviders } from "../models/brokerProviderModel.js";
import { AppError, NotFoundError } from "../utils/appError.js";
import { decryptJson, encryptJson, stableCredentialFingerprint } from "../utils/crypto.js";

export type SupportedBrokerCode = "kotak" | "dhan" | "zerodha" | "ashlar";

const BROKER_CATALOG: ReadonlyArray<{
  id: number;
  code: SupportedBrokerCode;
  internalBrokerId: number;
  brokerName: string;
  metadataFields: Record<string, string>;
}> = [
  {
    id: 1,
    code: "kotak",
    internalBrokerId: 1001,
    brokerName: "Kotak",
    metadataFields: { consumer_key: "", mobile_number: "", ucc: "" },
  },
  {
    id: 2,
    code: "dhan",
    internalBrokerId: 1002,
    brokerName: "Dhan",
    metadataFields: { client_id: "", access_token: "" },
  },
  {
    id: 3,
    code: "zerodha",
    internalBrokerId: 1003,
    brokerName: "Zerodha",
    metadataFields: { api_key: "", api_secret: "" },
  },
  {
    id: 4,
    code: "ashlar",
    internalBrokerId: 1004,
    brokerName: "Ashlar",
    metadataFields: {
      client_id: "",
      interactive_api_key: "",
      interactive_api_secret: "",
      market_api_key: "",
      market_api_secret: "",
    },
  },
];

const CATALOG_BY_CODE = new Map(BROKER_CATALOG.map((entry) => [entry.code, entry]));

export function resolveBrokerCode(nameOrCode: string): SupportedBrokerCode {
  const normalized = nameOrCode.trim().toLowerCase();
  if (normalized === "kotak" || normalized === "kotak neo") return "kotak";
  if (normalized === "dhan" || normalized === "dhanhq") return "dhan";
  if (normalized === "zerodha" || normalized === "zerodha kite") return "zerodha";
  if (normalized === "ashlar" || normalized === "ashlar securities") return "ashlar";
  throw new AppError(`Unsupported broker '${nameOrCode}'`, 422, "UNSUPPORTED_BROKER");
}

function toNumericId(value: bigint): number | string {
  const asNum = Number(value);
  return Number.isSafeInteger(asNum) ? asNum : value.toString();
}

function maskMobileNumber(raw: string): string {
  const trimmed = raw.trim();
  const digits = trimmed.replace(/\D/g, "");
  if (digits.length < 4) return "******";
  const last4 = digits.slice(-4);
  if (trimmed.startsWith("+")) {
    const ccLen = Math.max(0, digits.length - 10);
    const cc = ccLen > 0 ? digits.slice(0, ccLen) : "";
    return `+${cc}******${last4}`;
  }
  return `+91******${last4}`;
}

function buildPublicBrokerData(
  brokerCode: string,
  brokerClientId: string | null,
  credentialsEncrypted: string,
): Record<string, string> {
  const data: Record<string, string> = {
    broker_id: brokerClientId ?? "",
  };
  if (brokerCode.toLowerCase() === "kotak" && env.ENCRYPTION_KEY) {
    try {
      const creds = decryptJson<Record<string, unknown>>(credentialsEncrypted, env.ENCRYPTION_KEY);
      if (typeof creds.mobile_number === "string" && creds.mobile_number.trim()) {
        data.mobile_number = maskMobileNumber(creds.mobile_number);
      }
      if (!data.broker_id && typeof creds.ucc === "string" && creds.ucc.trim()) {
        data.broker_id = creds.ucc.trim();
      }
    } catch {
      // Do not fail listing if stored ciphertext cannot be decrypted
    }
  }
  return data;
}

export function listBrokerProviders() {
  return brokerRegistry.listMetadata();
}

export async function getBrokersMetadata(userId: bigint) {
  const now = new Date();
  const rows = await db
    .select({
      brokerCode: brokerProviders.code,
      isDefault: brokerAccounts.isDefault,
      sessionExpiresAt: brokerAccounts.sessionExpiresAt,
      createdAt: brokerAccounts.createdAt,
      updatedAt: brokerAccounts.updatedAt,
    })
    .from(brokerAccounts)
    .innerJoin(brokerProviders, eq(brokerAccounts.brokerProviderId, brokerProviders.id))
    .where(eq(brokerAccounts.userId, userId));

  const numericUserId = toNumericId(userId);
  const brokers = BROKER_CATALOG.map((entry) => {
    const matching = rows.filter((row) => row.brokerCode.toLowerCase() === entry.code);
    const defaultRow = matching.find((row) => row.isDefault);
    const activeSession = matching.some(
      (row) => row.sessionExpiresAt !== null && row.sessionExpiresAt > now,
    );
    const sampleRow = defaultRow ?? matching[0] ?? null;

    return {
      id: entry.id,
      internal_broker_id: entry.internalBrokerId,
      broker_name: entry.brokerName,
      broker_logo_url: null,
      user_id: numericUserId,
      broker_data: { ...entry.metadataFields },
      is_session_active: activeSession,
      is_deleted: false,
      is_default_broker: Boolean(defaultRow),
      created_date: sampleRow ? sampleRow.createdAt.toISOString() : null,
      updated_date: sampleRow ? sampleRow.updatedAt.toISOString() : null,
      created_by: numericUserId,
      updated_by: numericUserId,
    };
  });

  return { brokers };
}

export async function getUserBrokersDetails(userId: bigint) {
  const now = new Date();
  const rows = await db
    .select({
      id: brokerAccounts.id,
      brokerCode: brokerProviders.code,
      brokerClientId: brokerAccounts.brokerClientId,
      credentialsEncrypted: brokerAccounts.credentialsEncrypted,
      isDefault: brokerAccounts.isDefault,
      sessionExpiresAt: brokerAccounts.sessionExpiresAt,
      createdAt: brokerAccounts.createdAt,
      updatedAt: brokerAccounts.updatedAt,
    })
    .from(brokerAccounts)
    .innerJoin(brokerProviders, eq(brokerAccounts.brokerProviderId, brokerProviders.id))
    .where(eq(brokerAccounts.userId, userId))
    .orderBy(asc(brokerAccounts.id));

  const numericUserId = toNumericId(userId);
  const brokers = rows.map((row) => {
    const code = row.brokerCode.toLowerCase() as SupportedBrokerCode;
    const catalog = CATALOG_BY_CODE.get(code);
    const isSessionActive = row.sessionExpiresAt !== null && row.sessionExpiresAt > now;
    const brokerStatus = isSessionActive
      ? "connected"
      : row.sessionExpiresAt !== null
        ? "expired"
        : "disconnected";

    return {
      id: toNumericId(row.id),
      internal_broker_id: catalog?.internalBrokerId ?? null,
      broker_name: catalog?.brokerName ?? row.brokerCode,
      broker_data: buildPublicBrokerData(code, row.brokerClientId, row.credentialsEncrypted),
      broker_status: brokerStatus,
      is_session_active: isSessionActive,
      is_default_broker: row.isDefault,
      market_data_status: "inactive",
      is_deleted: false,
      created_date: row.createdAt.toISOString(),
      updated_date: row.updatedAt.toISOString(),
      created_by: numericUserId,
      updated_by: numericUserId,
    };
  });

  return { brokers };
}

export async function createBrokerFromPayload(
  userId: bigint,
  input: {
    broker_name: string;
    broker_id?: string;
    account_name?: string;
    broker_data: Record<string, unknown>;
    is_default?: boolean;
  },
) {
  const brokerCode = resolveBrokerCode(input.broker_name);
  const catalog = CATALOG_BY_CODE.get(brokerCode)!;

  const fallbackClientId =
    input.broker_id ??
    (typeof input.broker_data.ucc === "string" && input.broker_data.ucc.trim()
      ? input.broker_data.ucc.trim()
      : typeof input.broker_data.client_id === "string" && input.broker_data.client_id.trim()
        ? input.broker_data.client_id.trim()
        : typeof input.broker_data.user_id === "string" && input.broker_data.user_id.trim()
          ? input.broker_data.user_id.trim()
          : undefined);

  const accountName =
    input.account_name?.trim() || `${catalog.brokerName} ${fallbackClientId ?? "Account"}`;

  const created = await createBrokerAccount(userId, {
    broker_code: brokerCode,
    account_name: accountName,
    broker_client_id: fallbackClientId,
    credentials: input.broker_data,
    set_default: input.is_default ?? false,
  });

  return {
    id: created.id,
    internal_broker_id: catalog.internalBrokerId,
    broker_name: catalog.brokerName,
    broker_id: created.broker_client_id ?? "",
    is_default: created.is_default,
    created_at: created.created_at,
  };
}

export async function setDefaultBroker(userId: bigint, accountId: bigint) {
  const updated = await db.transaction(async (tx) => {
    const [existing] = await tx
      .select({ id: brokerAccounts.id, brokerCode: brokerProviders.code })
      .from(brokerAccounts)
      .innerJoin(brokerProviders, eq(brokerAccounts.brokerProviderId, brokerProviders.id))
      .where(and(eq(brokerAccounts.id, accountId), eq(brokerAccounts.userId, userId)))
      .limit(1);

    if (!existing) throw new NotFoundError("Broker account not found");

    await tx
      .update(brokerAccounts)
      .set({ isDefault: false, updatedAt: new Date() })
      .where(and(eq(brokerAccounts.userId, userId), eq(brokerAccounts.isDefault, true)));

    const [row] = await tx
      .update(brokerAccounts)
      .set({ isDefault: true, updatedAt: new Date() })
      .where(and(eq(brokerAccounts.id, accountId), eq(brokerAccounts.userId, userId)))
      .returning({
        id: brokerAccounts.id,
        isDefault: brokerAccounts.isDefault,
      });

    const catalog = CATALOG_BY_CODE.get(existing.brokerCode.toLowerCase() as SupportedBrokerCode);
    return {
      brokerId: row!.id.toString(),
      broker_name: catalog?.brokerName ?? existing.brokerCode,
      is_default: row!.isDefault,
    };
  });

  return updated;
}

export async function deleteBroker(userId: bigint, accountId: bigint) {
  const deleted = await deleteBrokerAccount(userId, accountId);
  return { brokerId: deleted.id };
}

export async function updateBroker(
  userId: bigint,
  accountId: bigint,
  input: {
    broker_id?: string;
    account_name?: string;
    broker_data?: Record<string, unknown>;
    is_default?: boolean;
  },
) {
  if (input.broker_data && !env.ENCRYPTION_KEY) {
    throw new AppError("ENCRYPTION_KEY is not configured", 500, "ENCRYPTION_NOT_CONFIGURED");
  }

  const updated = await db.transaction(async (tx) => {
    const [existing] = await tx
      .select({
        id: brokerAccounts.id,
        brokerCode: brokerProviders.code,
        brokerClientId: brokerAccounts.brokerClientId,
        accountName: brokerAccounts.accountName,
        credentialsEncrypted: brokerAccounts.credentialsEncrypted,
        credentialVersion: brokerAccounts.credentialVersion,
        isDefault: brokerAccounts.isDefault,
      })
      .from(brokerAccounts)
      .innerJoin(brokerProviders, eq(brokerAccounts.brokerProviderId, brokerProviders.id))
      .where(and(eq(brokerAccounts.id, accountId), eq(brokerAccounts.userId, userId)))
      .limit(1);

    if (!existing) throw new NotFoundError("Broker account not found");

    const now = new Date();
    const updates: Partial<typeof brokerAccounts.$inferInsert> = {
      updatedAt: now,
    };

    if (input.account_name !== undefined) {
      updates.accountName = input.account_name.trim();
    }
    if (input.broker_id !== undefined) {
      updates.brokerClientId = input.broker_id.trim() || null;
    }
    if (input.broker_data) {
      const currentCreds = decryptJson<Record<string, unknown>>(
        existing.credentialsEncrypted,
        env.ENCRYPTION_KEY,
      );
      const merged = { ...currentCreds, ...input.broker_data };
      updates.credentialsEncrypted = encryptJson(merged, env.ENCRYPTION_KEY);
      updates.credentialFingerprint = stableCredentialFingerprint(merged);
      updates.credentialVersion = existing.credentialVersion + 1;
    }
    if (input.is_default === true) {
      await tx
        .update(brokerAccounts)
        .set({ isDefault: false, updatedAt: now })
        .where(and(eq(brokerAccounts.userId, userId), eq(brokerAccounts.isDefault, true)));
      updates.isDefault = true;
    } else if (input.is_default === false) {
      updates.isDefault = false;
    }

    const [row] = await tx
      .update(brokerAccounts)
      .set(updates)
      .where(and(eq(brokerAccounts.id, accountId), eq(brokerAccounts.userId, userId)))
      .returning({
        id: brokerAccounts.id,
        brokerClientId: brokerAccounts.brokerClientId,
        isDefault: brokerAccounts.isDefault,
        updatedAt: brokerAccounts.updatedAt,
      });

    const catalog = CATALOG_BY_CODE.get(existing.brokerCode.toLowerCase() as SupportedBrokerCode);
    return {
      brokerId: row!.id.toString(),
      internal_broker_id: catalog?.internalBrokerId ?? null,
      broker_name: catalog?.brokerName ?? existing.brokerCode,
      broker_id: row!.brokerClientId ?? "",
      is_default: row!.isDefault,
      updated_at: row!.updatedAt.toISOString(),
    };
  });

  return updated;
}

export async function listBrokerAccounts(userId: bigint) {
  const rows = await db
    .select({
      id: brokerAccounts.id,
      accountName: brokerAccounts.accountName,
      brokerCode: brokerProviders.code,
      brokerName: brokerProviders.name,
      brokerClientId: brokerAccounts.brokerClientId,
      isDefault: brokerAccounts.isDefault,
      sessionExpiresAt: brokerAccounts.sessionExpiresAt,
      lastConnectedAt: brokerAccounts.lastConnectedAt,
      lastDisconnectedAt: brokerAccounts.lastDisconnectedAt,
      createdAt: brokerAccounts.createdAt,
    })
    .from(brokerAccounts)
    .innerJoin(brokerProviders, eq(brokerAccounts.brokerProviderId, brokerProviders.id))
    .where(eq(brokerAccounts.userId, userId));

  return rows.map((row) => ({
    id: row.id.toString(),
    account_name: row.accountName,
    broker_code: row.brokerCode,
    broker_name: row.brokerName,
    broker_client_id: row.brokerClientId,
    is_default: row.isDefault,
    session_expires_at: row.sessionExpiresAt?.toISOString() ?? null,
    last_connected_at: row.lastConnectedAt?.toISOString() ?? null,
    last_disconnected_at: row.lastDisconnectedAt?.toISOString() ?? null,
    created_at: row.createdAt.toISOString(),
  }));
}

export async function createBrokerAccount(
  userId: bigint,
  input: {
    broker_code: "kotak" | "dhan" | "zerodha" | "ashlar";
    account_name: string;
    broker_client_id?: string;
    credentials: Record<string, unknown>;
    set_default: boolean;
  },
) {
  if (!env.ENCRYPTION_KEY) {
    throw new AppError("ENCRYPTION_KEY is not configured", 500, "ENCRYPTION_NOT_CONFIGURED");
  }

  const [provider] = await db
    .select()
    .from(brokerProviders)
    .where(eq(brokerProviders.code, input.broker_code))
    .limit(1);

  if (!provider || !provider.isEnabled) {
    throw new NotFoundError(`Broker provider '${input.broker_code}' is not available`);
  }

  const encrypted = encryptJson(input.credentials, env.ENCRYPTION_KEY);
  const fingerprint = stableCredentialFingerprint(input.credentials);

  const account = await db.transaction(async (tx) => {
    if (input.set_default) {
      await tx
        .update(brokerAccounts)
        .set({ isDefault: false, updatedAt: new Date() })
        .where(and(eq(brokerAccounts.userId, userId), eq(brokerAccounts.isDefault, true)));
    }

    const [inserted] = await tx
      .insert(brokerAccounts)
      .values({
        userId,
        brokerProviderId: provider.id,
        accountName: input.account_name,
        brokerClientId: input.broker_client_id ?? null,
        credentialFingerprint: fingerprint,
        credentialsEncrypted: encrypted,
        isDefault: input.set_default,
      })
      .returning({
        id: brokerAccounts.id,
        accountName: brokerAccounts.accountName,
        brokerClientId: brokerAccounts.brokerClientId,
        isDefault: brokerAccounts.isDefault,
        createdAt: brokerAccounts.createdAt,
      });

    return inserted!;
  });

  return {
    id: account.id.toString(),
    broker_code: provider.code,
    account_name: account.accountName,
    broker_client_id: account.brokerClientId,
    is_default: account.isDefault,
    created_at: account.createdAt.toISOString(),
  };
}

export async function setDefaultBrokerAccount(userId: bigint, accountId: bigint) {
  const updated = await db.transaction(async (tx) => {
    const [existing] = await tx
      .select({ id: brokerAccounts.id })
      .from(brokerAccounts)
      .where(and(eq(brokerAccounts.id, accountId), eq(brokerAccounts.userId, userId)))
      .limit(1);

    if (!existing) throw new NotFoundError("Broker account not found");

    await tx
      .update(brokerAccounts)
      .set({ isDefault: false, updatedAt: new Date() })
      .where(and(eq(brokerAccounts.userId, userId), eq(brokerAccounts.isDefault, true)));

    const [row] = await tx
      .update(brokerAccounts)
      .set({ isDefault: true, updatedAt: new Date() })
      .where(and(eq(brokerAccounts.id, accountId), eq(brokerAccounts.userId, userId)))
      .returning({
        id: brokerAccounts.id,
        accountName: brokerAccounts.accountName,
        isDefault: brokerAccounts.isDefault,
      });

    return row!;
  });

  return {
    id: updated.id.toString(),
    account_name: updated.accountName,
    is_default: updated.isDefault,
  };
}

export async function deleteBrokerAccount(userId: bigint, accountId: bigint) {
  const [deleted] = await db
    .delete(brokerAccounts)
    .where(and(eq(brokerAccounts.id, accountId), eq(brokerAccounts.userId, userId)))
    .returning({ id: brokerAccounts.id });

  if (!deleted) throw new NotFoundError("Broker account not found");
  return { id: deleted.id.toString() };
}
