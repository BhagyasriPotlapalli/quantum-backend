import { and, eq } from "drizzle-orm";
import { db, env } from "../config/db.js";
import { brokerRegistry } from "../events/index.js";
import { brokerAccounts } from "../models/brokerAccountModel.js";
import { brokerProviders } from "../models/brokerProviderModel.js";
import { AppError, NotFoundError } from "../utils/appError.js";
import { encryptJson, stableCredentialFingerprint } from "../utils/crypto.js";

export function listBrokerProviders() {
  return brokerRegistry.listMetadata();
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
